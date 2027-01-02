import { useHistory } from "react-router-dom";
import { useRef, useState, useEffect } from "react";
import type { 
    RematchControls,
    WSServerMessage, 
    WSClientMessage, 
    GameState, 
    ChessColor, 
    MoveData, 
    CursorPosition,
    ChatMessage,
    TimerState
} from "../types";
import { getOpponentCursorPosition } from "../utils/getOpponentCursorPosition";
import type { FigureColor } from "react-chessboard-ui";
import { WS_URL, API_PREFIX } from "../constants/api";

// В режиме разработки используем прокси Vite, в production - прямой URL

const INITIAL_GAME_STATE: GameState = {
    gameType: undefined,
    gameMode: "standard",
    excludedFromAnalysis: false,
    excludedFromPuzzles: false,
    tournamentId: undefined,
    isSpectator: false,
    spectatorsCount: 0,
    currentFEN: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moveHistory: [],
    currentPlayer: "white" as ChessColor,
    currentColor: "white" as ChessColor,
    withAIhints: false,
    manualBotRoom: false,
    gameStarted: false,
    gameEnded: false,
    gameResult: undefined,
    drawOffer: undefined,
    drawOfferCount: {},
    timer: {
        whiteTime: 600, // 10 minут по умолчанию
        blackTime: 600, // 10 minут по умолчанию
        whiteIncrement: 0, // без добавки времени
        blackIncrement: 0,  // без добавки времени
        initialWhiteTime: 600,
        initialBlackTime: 600
    }
}

const WS_CLIENT_ID_STORAGE_KEY = "wsClientId";
const WS_CONNECT_TIMEOUT_MS = 3000;

function getOrCreateWsClientId() {
    const existingId = localStorage.getItem(WS_CLIENT_ID_STORAGE_KEY);
    if (existingId) return existingId;

    const newId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID().replace(/-/g, "")
            : `${Date.now()}_${Math.random().toString(36).slice(2)}`;

    localStorage.setItem(WS_CLIENT_ID_STORAGE_KEY, newId);
    return newId;
}

function getPlayerWuid(clientId: string) {
    try {
        const existingId = localStorage.getItem("wuid");
        if (existingId) return existingId;

        // Keep a separate copy for statistics, including when a legacy ID is available.
        localStorage.setItem("wuid", clientId);
    } catch {
        // Storage failures must not affect gameplay.
    }
    return clientId;
}

function getResultMessageFromGameState(gameState: GameState) {
    if (!gameState.gameEnded) return undefined;

    const gameResult = gameState.gameResult;
    if (!gameResult) return "Game over";

    if (gameState.gameMode === "twoQueens" || gameState.gameType === "twoQueens") {
        if (gameResult.winColor) {
            return `2 Queens: ${gameResult.winColor === "white" ? "White" : "Black"} wins!`;
        }
        return "2 Queens: Game over";
    }

    if (gameResult.resultType === "mat") {
        return `Checkmate! ${gameResult.winColor === "white" ? "White" : "Black"} wins!`;
    }
    if (gameResult.resultType === "pat") {
        return "Stalemate! Draw!";
    }
    if (gameResult.resultType === "draw") {
        return "Draw!";
    }
    if (gameResult.resultType === "resignation") {
        return `Resignation! ${gameResult.winColor === "white" ? "White" : "Black"} wins!`;
    }

    return "Game over";
}

export const useRoomWS = (roomId: string, watchOnly = false) => {
    const history = useHistory();
    const watching = useRef(watchOnly);
    const watchSuspended = useRef(false);
    const [watchUnavailable, setWatchUnavailable] = useState(false);
    const disposed = useRef(false);
    const refWS = useRef<WebSocket | null>(null);
    const reconnectAttemptsRef = useRef<number>(0);
    const reconnectTimeoutRef = useRef<number | null>(null);
    const connectTimeoutRef = useRef<number | null>(null);
    const pingIntervalRef = useRef<number | null>(null);
    const lastPongTimeRef = useRef<number>(Date.now());
    const userCredentialsRef = useRef<{ userName: string; avatar: string } | null>(null);
    const connectionCheckIntervalRef = useRef<number | null>(null);
    const isReconnectingRef = useRef<boolean>(false);
    const authTokenRef = useRef<string | null>(null);
    const clientIdRef = useRef<string>(watchOnly ? "" : getOrCreateWsClientId());
    
    const [gameState, setGameState] = useState<GameState>(INITIAL_GAME_STATE);
    const [currentColorMove, setCurrentColorMove] = useState<FigureColor>();
    const [isConnected, setIsConnected] = useState<boolean>(false);
    const [userColor, setUserColor] = useState<ChessColor>();
    const [opponentColor, setOpponentColor] = useState<ChessColor>();
    const [opponentName, setOpponentName] = useState<string>();
    const [opponentCursor, setOpponentCursor] = useState<CursorPosition>();
    const [systemMessages, setSystemMessages] = useState<string[]>([]);
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [lastMove, setLastMove] = useState<MoveData>();
    const [timer, setTimer] = useState<TimerState | undefined>(INITIAL_GAME_STATE.timer);
    const [movesHistory, setMovesHistory] = useState<MoveData[]>([]);
    const [aiHintArrow, setAiHintArrow] = useState<{ from: [number, number]; to: [number, number] } | null>(null);
    
    const [resultMessage, setResultMessage] = useState<string>();
    const [offeredDraw, setOfferedDraw] = useState(false);
    const [drawDeclines, setDrawDeclines] = useState(0);
    const [claimableSince, setClaimableSince] = useState<number>();
    const [connectionLost, setConnectionLost] = useState<boolean>(false);

    // Синхронизируем currentColorMove с gameState.currentColor
    useEffect(() => {
        if (gameState.currentColor) {
            setCurrentColorMove(gameState.currentColor as FigureColor);
        }
    }, [gameState.currentColor]);

    const applyGameState = (nextGameState: GameState) => {
        if (nextGameState.isSpectator) {
            watching.current = true;
            // A spectator is live only once the server has supplied the current board.
            watchSuspended.current = document.hidden;
            setIsConnected(!watchSuspended.current);
            if (nextGameState.gameEnded) {
                disconnect();
            } else if (watchSuspended.current || nextGameState.spectatorPaused) {
                // A disconnected player pauses the room clock and its heartbeat.
                clearConnectionCheck();
            } else {
                startConnectionCheck();
            }
        }
        if (nextGameState.gameEnded) {
            setClaimableSince(undefined);
            // The server stops timer ticks after the result. Silence is normal while deciding on a rematch.
            clearConnectionCheck();
        }
        const offer = nextGameState.drawOffer;
        setOfferedDraw(!nextGameState.gameEnded && offer?.status === 'pending' && offer.to === nextGameState.player?.userId);
        setGameState(nextGameState);
        setMovesHistory(nextGameState.moveHistory);
        setCurrentColorMove(nextGameState.currentColor as FigureColor);
        setResultMessage(getResultMessageFromGameState(nextGameState));
    };

    const handleMessage = (data: WSServerMessage) => {
        // Обновляем время последнего pong при получении любого сообщения
        lastPongTimeRef.current = Date.now();
        
        // Обработка системных сообщений
        if (data.system) {
            if (data.message) {
                setSystemMessages(prev => [...prev, data.message!]);
            }
        }

        // Обработка различных типов сообщений
        switch (data.type) {
            case 'connection':
            case 'reconnection':
                setClaimableSince(undefined);
                if (data.userColor) {
                    setUserColor(data.userColor);
                }
                if (data.gameState) {
                    if (data.gameState.isSpectator) {
                        setUserColor(undefined);
                    }
                    applyGameState(data.gameState);
                }
                break;

            case 'roomExpired':
                if (watching.current) {
                    setWatchUnavailable(true);
                    disconnect();
                }
                break;

            case 'gameStart':
                if (data.gameState) {
                    applyGameState(data.gameState);
                }
                break;

            case 'rematchUpdate':
                setGameState(prev => ({ ...prev, rematch: data.rematch }));
                break;

            case 'rematchStart': {
                const profile = userCredentialsRef.current;
                if (!data.roomId || !profile || watching.current) break;
                localStorage.setItem('gameData', JSON.stringify({
                    gameId: data.roomId, playerName: profile.userName, avatar: profile.avatar,
                }));
                disconnect();
                history.replace('/game/' + encodeURIComponent(data.roomId));
                break;
            }

            case 'gameEnd':
                setResultMessage(data.message);
                break;

            case 'message':
                if (data.from && data.message && data.userId && data.time) {
                    setChatMessages(prev => [...prev, {
                        from: data.from!,
                        message: data.message!,
                        userId: data.userId!,
                        time: data.time!
                    }]);
                }
                break;

            case 'move':
                if (data.gameState) {
                    applyGameState(data.gameState);
                    setLastMove(data.moveData);
                    setAiHintArrow(null);
                }
                break;

            case 'cursor':
                if (data.position && data.screenSize && data.from !== undefined) {
                    const { x, y } = getOpponentCursorPosition(
                        data.position,
                        data.screenSize,
                    )
                    setOpponentCursor({ x, y });
                }
                break;

            case 'gameResult':
                if (data.gameState) {
                    applyGameState(data.gameState);
                }
                break;

            case 'drawDeclined':
                setDrawDeclines(count => count + 1);
                break;

            case 'opponentReturned':
            case 'claimUnavailable':
                setClaimableSince(undefined);
                break;

            case 'drawOffer':
                setOfferedDraw(true);
                break;
            
            case 'hintAI':
                if (data.hint) {
                    const hintArrowFrom = data.hint.from;
                    const hintArrowTo = data.hint.to;

                    // Минимальная задержка ответа
                    // чтобы показать визульаный эффект
                    const aiHintTimeout = setTimeout(() => {
                        setAiHintArrow({
                            from: hintArrowFrom,
                            to: hintArrowTo,
                        });
                        clearTimeout(aiHintTimeout);
                    }, 3000)
                }
                break;

            case 'timerTick':
                setClaimableSince(data.claimableSince);
                if (data.timer) {
                    setTimer(data.timer);
                    // Обновляем таймер в gameState тоже
                    setGameState(prev => {
                        const updated = {
                            ...prev,
                            timer: data.timer
                        };
                        // Обновляем currentColorMove если изменился currentColor
                        if (prev.currentColor !== updated.currentColor) {
                            setCurrentColorMove(updated.currentColor as FigureColor);
                        }
                        return updated;
                    });
                }
                break;

            default:
                // Обработка сообщений о подключении оппонента
                if (data.opponentColor && data.from) {
                    setOpponentColor(data.opponentColor);
                    setOpponentName(data.from);
                }
                break;
        }
    };

    const clearConnectionCheck = () => {
        if (pingIntervalRef.current) {
            clearInterval(pingIntervalRef.current);
            pingIntervalRef.current = null;
        }
        if (connectionCheckIntervalRef.current) {
            clearInterval(connectionCheckIntervalRef.current);
            connectionCheckIntervalRef.current = null;
        }
        if (connectTimeoutRef.current) {
            clearTimeout(connectTimeoutRef.current);
            connectTimeoutRef.current = null;
        }
    };

    const startConnectionCheck = () => {
        clearConnectionCheck();
        
        // Проверяем соединение каждые 5 secунд
        connectionCheckIntervalRef.current = window.setInterval(() => {
            const ws = refWS.current;
            const now = Date.now();
            const timeSinceLastPong = now - lastPongTimeRef.current;
            
            // Если прошло больше 10 секунд с последнего сообщения и соединение открыто,
            // считаем что соединение потеряно
            if (ws && ws.readyState === WebSocket.OPEN) {
                if (timeSinceLastPong > 10000) {
                    console.warn('Connection appears to be lost, attempting reconnection...');
                    handleReconnection();
                }
            } else if (ws && ws.readyState !== WebSocket.CONNECTING && ws.readyState !== WebSocket.OPEN) {
                // Если соединение закрыто или в состоянии ошибки, пытаемся переподключиться
                handleReconnection();
            }
        }, 5000);
    };

    const closeSocket = () => {
        const socket = refWS.current;
        if (!socket) return;
        // Queued events from the old stream must not overwrite the next snapshot.
        refWS.current = null;
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
        socket.close(1000);
    };

    const handleReconnection = () => {
        if (watchSuspended.current) return;
        // Предотвращаем множественные одновременные попытки переподключения
        if (isReconnectingRef.current) {
            return;
        }

        if (!userCredentialsRef.current) {
            console.error('Cannot reconnect: no user credentials stored');
            return;
        }

        console.log(reconnectAttemptsRef.current)
        if (reconnectAttemptsRef.current >= 4) {
            console.error('Max reconnection attempts reached');
            setConnectionLost(true);
            setIsConnected(false);
            clearConnectionCheck();
            isReconnectingRef.current = false;
            return;
        }

        if (watching.current) setIsConnected(false);
        isReconnectingRef.current = true;
        reconnectAttemptsRef.current += 1;
        console.log(`Reconnection attempt ${reconnectAttemptsRef.current}/5`);

        closeSocket();

        // Пытаемся переподключиться через экспоненциальную задержку
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current - 1), 10000);
        
        reconnectTimeoutRef.current = window.setTimeout(async () => {
            isReconnectingRef.current = false;
            if (watchSuspended.current || !userCredentialsRef.current) return;
            await connectToRoom(userCredentialsRef.current, true);
        }, delay);
    };

    const connectToRoom = async ({ userName, avatar }: { userName: string, avatar: string }, isReconnect = false) => {
        if (disposed.current) return;
        // Сохраняем учетные данные для переподключения
        userCredentialsRef.current = { userName, avatar };
        
        closeSocket();

        let wsUrl: string;
        if (watching.current) {
            const url = new URL("/ws/watch", WS_URL);
            url.searchParams.set("roomId", roomId);
            wsUrl = url.href;
        } else {
            // Получаем токен для авторизованных пользователей
            wsUrl = `${WS_URL}?roomId=${encodeURIComponent(roomId)}&userName=${encodeURIComponent(userName)}&avatar=${encodeURIComponent(avatar)}&clientId=${encodeURIComponent(clientIdRef.current)}`;
            wsUrl += `&wuid=${encodeURIComponent(getPlayerWuid(clientIdRef.current))}`;

            // Если токен еще не получен или это не переподключение, пытаемся получить токен
            if (!authTokenRef.current && !isReconnect) {
                try {
                    const response = await fetch(`${API_PREFIX}/auth/ws-token`, {
                        credentials: "include",
                    });
                    const data = await response.json();
                    if (data.success && data.token) {
                        authTokenRef.current = data.token;
                    }
                } catch (err) {
                    // Игнорируем ошибки, пользователь может играть без авторизации
                    console.log('Failed to get WS token, playing without auth:', err);
                }
            }

            // Добавляем токен в URL если он есть
            if (authTokenRef.current) {
                wsUrl += `&authToken=${encodeURIComponent(authTokenRef.current)}`;
            }
        }
        if (!userCredentialsRef.current) return;
        refWS.current = new WebSocket(wsUrl);

        connectTimeoutRef.current = window.setTimeout(() => {
            const ws = refWS.current;
            if (!ws) return;

            if (ws.readyState === WebSocket.CONNECTING) {
                console.warn(`WebSocket connect timeout after ${WS_CONNECT_TIMEOUT_MS}ms, reconnecting...`);
                try {
                    ws.close();
                } catch (error) {
                    console.error("Failed to close timed out socket:", error);
                }
                handleReconnection();
            }
        }, WS_CONNECT_TIMEOUT_MS);
        
        refWS.current.onopen = () => {
            if (connectTimeoutRef.current) {
                clearTimeout(connectTimeoutRef.current);
                connectTimeoutRef.current = null;
            }
            if (!watching.current) setIsConnected(true);
            setConnectionLost(false);
            reconnectAttemptsRef.current = 0; // Сбрасываем счетчик попыток при успешном подключении
            isReconnectingRef.current = false; // Сбрасываем флаг переподключения
            lastPongTimeRef.current = Date.now(); // Обновляем время последнего pong
            console.log(isReconnect ? 'Reconnected to room:' : 'Connected to room:', roomId);
            startConnectionCheck();
        };

        refWS.current.onclose = (event) => {
            if (connectTimeoutRef.current) {
                clearTimeout(connectTimeoutRef.current);
                connectTimeoutRef.current = null;
            }
            setIsConnected(false);
            setGameState(prev => ({ ...prev, rematch: undefined }));
            setClaimableSince(undefined);
            console.log('Disconnected from room', event.code, event.reason);
            clearConnectionCheck();
            
            // Если это не было намеренное закрытие (код 1000), пытаемся переподключиться
            if ((watching.current || event.code !== 1000) && userCredentialsRef.current && reconnectAttemptsRef.current < 5) {
                handleReconnection();
            }
        };

        refWS.current.onerror = (error) => {
            if (connectTimeoutRef.current) {
                clearTimeout(connectTimeoutRef.current);
                connectTimeoutRef.current = null;
            }
            console.error('WebSocket error:', error);
            clearConnectionCheck();
        };

        refWS.current.onmessage = (event) => {
            try {
                const data: WSServerMessage = JSON.parse(event.data);
                if (watchSuspended.current && !data.gameState?.gameEnded && data.type !== "roomExpired") return;
                handleMessage(data);
            } catch (error) {
                console.error('Error parsing message:', error);
            }
        };
    };

    const disconnect = () => {
        clearConnectionCheck();
        if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
        }
        reconnectAttemptsRef.current = 0;
        isReconnectingRef.current = false;
        userCredentialsRef.current = null;
        closeSocket();
        setIsConnected(false);
    };

    useEffect(() => {
        disposed.current = false;

        // A locked phone can keep the socket open while suspending rendering and timers.
        // On return, use a fresh spectator stream even if nobody has made another move.
        const suspendWatch = () => {
            if (!watching.current || !userCredentialsRef.current) return;
            watchSuspended.current = true;
            setIsConnected(false);
            clearConnectionCheck();
        };
        const resumeWatch = () => {
            if (document.hidden || !watching.current || !userCredentialsRef.current) return;
            watchSuspended.current = false;
            disconnect();
            setConnectionLost(false);
            void connectToRoom({ userName: "", avatar: "" }, true);
        };
        const onVisibility = () => {
            if (document.hidden) suspendWatch();
            else if (watchSuspended.current) resumeWatch();
        };
        const onOnline = () => {
            if (!refWS.current || refWS.current.readyState >= WebSocket.CLOSING) resumeWatch();
        };
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", suspendWatch);
        window.addEventListener("pageshow", onVisibility);
        window.addEventListener("online", onOnline);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", suspendWatch);
            window.removeEventListener("pageshow", onVisibility);
            window.removeEventListener("online", onOnline);
            disposed.current = true;
            disconnect();
        };
    }, []);

    const sendMessage = (message: WSClientMessage) => {
        if (watching.current) return;
        if (refWS.current?.readyState === WebSocket.OPEN) {
            refWS.current.send(JSON.stringify(message));
        } else {
            console.error('WebSocket is not connected');
        }
    };

    // Вспомогательные функции для отправки различных типов сообщений
    const sendChatMessage = (message: string) => {
        sendMessage({ type: 'message', message });
    };

    const sendMove =(moveData: MoveData) => {
        setMovesHistory((moves) => [...moves, moveData]);
        setAiHintArrow(null);
        // Обновляем currentColorMove сразу после отправки хода
        // Ход переходит к оппоненту, поэтому меняем цвет на противоположный текущему
        setGameState((prev) => {
            const nextColor = prev.currentColor === "white" ? "black" : "white";
            setCurrentColorMove(nextColor as FigureColor);
            return {
                ...prev,
                currentColor: nextColor,
                currentPlayer: nextColor
            };
        });
        sendMessage({ type: 'move', moveData });
    };

    const sendCursorPosition = (position: CursorPosition) => {
        sendMessage({ 
            type: 'cursor',
            position,
            screenSize: { width: window.innerWidth, height: window.innerHeight }
        });
    };

    // TODO: fix type
    const sendGameResult = (gameResult: any) => {
        console.log('sendGameResult', gameResult);
        sendMessage({ type: 'gameResult', gameResult });
    };

    const sendDrawOffer = (action: 'offer' | 'accept' | 'decline') => {
        if (action === 'accept' || action === 'decline') setOfferedDraw(false);
        sendMessage({ type: 'drawOffer', action });
    };

    const sendResignation = (leave = false) => {
        sendMessage({ type: 'resign', leave });
    };

    const rematch: RematchControls | undefined = isConnected && gameState.gameEnded && gameState.rematch
        ? {
            ...gameState.rematch,
            send: action => sendMessage({ type: 'rematch', action, offerId: gameState.rematch?.offerId }),
        } : undefined;

    const claimAbsence = isConnected && !gameState.gameEnded && claimableSince !== undefined
        ? (outcome: 'win' | 'draw') => sendMessage({ type: 'absenceClaim', since: claimableSince, outcome })
        : undefined;

    const sendAIHintRequest = () => {
        sendMessage({ type: 'hintAI' });
    };

    const sendRollbackPlayerMove = () => {
        sendMessage({ type: 'rollback', steps: 2 });
    };

    return {
        // Состояние
        isConnected,
        watchUnavailable,
        connectionLost,
        gameState,
        currentColorMove,
        userColor,
        opponentColor,
        opponentName,
        systemMessages,
        chatMessages,
        opponentCursor,
        timer,

        offeredDraw,
        drawDeclines,
        rematch,
        claimAbsence,
        resultMessage,

        // Функции подключения
        connectToRoom,
        disconnect,
        lastMove,

        // Функции отправки сообщений
        sendChatMessage,
        sendMove,
        sendCursorPosition,
        sendGameResult,
        sendDrawOffer,
        sendResignation,
        sendAIHintRequest,
        sendRollbackPlayerMove,
        
        // Общая функция отправки
        sendMessage,

        // Преобразованные данные
        movesHistory,
        aiHintArrow,
    };
};
