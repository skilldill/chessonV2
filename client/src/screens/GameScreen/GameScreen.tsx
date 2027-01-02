import type { RematchControls } from "../../types";
import { WatchLink } from "./WatchLink";
import { ChessBoard, JSChessEngine, type GameResult } from "react-chessboard-ui";
import type { ChessColor, GameState, MoveData, TimerState, CursorPosition } from "../../types";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChessboardWrap } from "../../components/ChessboardWrap/ChessboardWrap";
import { GameScreenControls } from "../../components/GameScreenControls/GameScreenControls";
import { CapturedPieces } from "../../components/CapturedPieces/CapturedPieces";
import { ChessTimer } from "../../components/ChessTimer/ChessTimer";
import { HistoryMoves } from "../../components/HistoryMoves/HistoryMoves";
import { INITIAL_FEN } from "../../constants/chess";
import { useTimers } from "../../hooks/useTimers";
import { debounce } from "../../utils/debounce";
import { GameCursorProfile } from "../../components/GameCursorProfile/GameCursorProfile";
import { ResultsActions } from "../../components/ResultsActions/ResultsActions";
import { ConnectionNotification } from "../../components/ConnectionNotification/ConnectionNotification";
import { useScreenSize } from "../../hooks/useScreenSize";
import { useGameStorage } from "../../hooks/useGameStorage";
import { useScreenHeightForChessboard } from "../../hooks/useScreenHeightForChessboard";
import { getChessboardConfig } from "../../components/ChessBoardConfigs/ChessBoardConfigs";
import { useAppearance } from "../../hooks/useAppearance";
import { useTranslation } from "react-i18next";

import WhiteFlagPNG from "../../assets/white-flag.png";
import CrossMarkRedPNG from "../../assets/cross-mark.png";
import HandShakePNG from "../../assets/handshake.png";
import AiIconPNG from "../../assets/ai-icon.png";
import DoubleChevronesLeft from '../../assets/double-chevrones-left.svg';

const AnalyzeIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" height={18} width={18} aria-hidden="true">
        <path d="M18.375 2.25c-1.035 0-1.875.84-1.875 1.875v15.75c0 1.035.84 1.875 1.875 1.875h.75c1.035 0 1.875-.84 1.875-1.875V4.125c0-1.036-.84-1.875-1.875-1.875h-.75ZM9.75 8.625c0-1.036.84-1.875 1.875-1.875h.75c1.036 0 1.875.84 1.875 1.875v11.25c0 1.035-.84 1.875-1.875 1.875h-.75a1.875 1.875 0 0 1-1.875-1.875V8.625ZM3 13.125c0-1.036.84-1.875 1.875-1.875h.75c1.036 0 1.875.84 1.875 1.875v6.75c0 1.035-.84 1.875-1.875 1.875h-.75A1.875 1.875 0 0 1 3 19.875v-6.75Z" />
    </svg>
);

type GameScreenProps = {
    gameState: GameState;
    playerColor: ChessColor;
    movesHistory: MoveData[];
    currentMove?: MoveData;
    timer?: TimerState;
    opponentCursor?: CursorPosition;
    onMove: (moveData: MoveData) => void;
    onSendCursorPosition: (position: CursorPosition) => void;
    onSendResignation: (leave?: boolean) => void;
    onSendGameResult: (gameResult: GameResult) => void;
    onSendDrawOffer: (action: 'offer' | 'accept' | 'decline') => void;
    onSendAIHintRequest: () => void;
    onSendRollbackPlayerMove: () => void;
    aiHintArrow: { from: [number, number]; to: [number, number] } | null;

    rematch?: RematchControls;
    resultMessage?: string;
    offeredDraw?: boolean;
    drawDeclines: number;
    onClaimAbsence?: (outcome: 'win' | 'draw') => void;
    connectionLost?: boolean;
    roomId?: string;
}

export const GameScreen: React.FC<GameScreenProps> = memo(({
    playerColor,
    gameState,
    currentMove,
    movesHistory,
    timer,
    opponentCursor,
    onMove,
    onSendCursorPosition,
    onSendDrawOffer,
    onSendResignation,
    onSendGameResult,
    onSendAIHintRequest,
    onSendRollbackPlayerMove,
    aiHintArrow,

    rematch,
    resultMessage,
    offeredDraw,
    drawDeclines,
    onClaimAbsence,
    connectionLost = false,
    roomId,
}) => {
    const { t } = useTranslation();
    const screenSize = useScreenSize();
    const { removeGameData } = useGameStorage();
    const { chessboardTheme } = useAppearance();
    const chessboardConfig = getChessboardConfig(chessboardTheme);
    const gridColsClass = useScreenHeightForChessboard();

    const [initialFEN, setInitialFEN] = useState(INITIAL_FEN);
    const [boardResetVersion, setBoardResetVersion] = useState(0);
    const [isHistoryMode, setIsHistoryMode] = useState(false);
    const [selectedHistroyMove, setSelectedHistoryMove] = useState<MoveData>();
    const [waitAIhint, setWaitAIhint] = useState(false);
    const [gameControlsNotify, setGameControlsNotify] = useState<{ text: string }>();
    const [externalChangeMove, setExternalChangeMove] = useState<any>(undefined);
    const previousMovesCountRef = useRef<number>(movesHistory.length);

    const reversed = useMemo(() => playerColor === "black", [playerColor]);
    const {
        opponentTime,
        playerTime,
        initialOpponentTime,
        initialPlayerTime,
    } = useTimers({ timer, playerColor, gameState });
    const gameIsFinished = Boolean(resultMessage) || gameState.gameEnded;
    const result = gameState.gameResult;
    const won = result?.winColor === playerColor;
    let visibleResultMessage = resultMessage || (gameState.gameEnded ? t("results.gameOver") : undefined);
    if (result?.reason === "leave" && won) {
        visibleResultMessage = t("game.opponentLeftVoluntarily");
    } else if (result?.reason === "disconnect") {
        visibleResultMessage = result.resultType === "draw"
            ? t("game.absenceDraw")
            : t(won ? "game.absenceWin" : "game.absenceLoss");
    }

    useEffect(() => {
        if (drawDeclines) setGameControlsNotify({ text: t("game.drawDeclined") });
    }, [drawDeclines, t]);
    const isAnalysisExcluded = gameState.excludedFromAnalysis === true || gameState.gameMode === "twoQueens" || gameState.gameType === "twoQueens";

    // Отслеживаем позицию курсора
    useEffect(() => {
        const sendPosition = debounce(onSendCursorPosition, 500);

        const handleMouseMove = (event: MouseEvent) => {
            sendPosition({ x: event.clientX, y: event.clientY })
        };

        document.addEventListener('mousemove', handleMouseMove);

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
        };
    }, []);



    const handleMove = (moveData: MoveData) => {
        const move = reversed ? JSChessEngine.reverseMove(moveData) : moveData;
        onMove(move as MoveData);
    }

    const handleQuitGame = () => {
        if (!gameIsFinished) onSendResignation(true);
        removeGameData();
        window.location.href = '/';
    };

    const handleReturnToTournamentRoom = () => {
        removeGameData();

        if (gameState.tournamentId && roomId) {
            localStorage.setItem("tournamentCompletedGame", `${gameState.tournamentId}:${roomId}`);
        }

        localStorage.removeItem("tournamentGameProfile");
        window.location.href = gameState.tournamentId ? `/tournaments/${gameState.tournamentId}` : '/';
    };

    useEffect(() => {
        setInitialFEN(gameState.currentFEN);
    }, [])

    // Контролируем внешние ходы
    // через useEffect, так как 
    // если сделать откат хода
    // То старый внешний ход + обновленное состояние
    // вызывают pat на доске
    useEffect(() => {
        if (!currentMove) {
            setExternalChangeMove(undefined);
            return;
        };

        setExternalChangeMove({
            move: currentMove,
            withTransition: true
        });
    }, [currentMove])

    useEffect(() => {
        const previousCount = previousMovesCountRef.current;
        const nextCount = movesHistory.length;

        if (nextCount < previousCount) {
            setExternalChangeMove(undefined);
            setInitialFEN(gameState.currentFEN);
            setBoardResetVersion((prev) => prev + 1);
            setIsHistoryMode(false);
            setSelectedHistoryMove(undefined);
        }

        previousMovesCountRef.current = nextCount;
    }, [movesHistory.length, gameState.currentFEN]);

    const handleCloseResults = () => {
        removeGameData();
    };

    const handleSelectHistoryMove = (historyMoveData: { moveData: MoveData, isLastMove: boolean }) => {
        setIsHistoryMode(!historyMoveData.isLastMove);
        setSelectedHistoryMove(historyMoveData.moveData);
    }

    const handleAIhints = () => {
        if (waitAIhint) return;

        console.log(playerColor, gameState.currentColor);

        if (playerColor !== gameState.currentColor) {
            setGameControlsNotify({ text: t('game.onlyYourTurn') });
            return;
        }

        setWaitAIhint(true);
        onSendAIHintRequest();
    }

    const handleAnalyzeGame = () => {
        if (!roomId) return;
        removeGameData();
        window.location.href = `/analyze/${roomId}`;
    }

    useEffect(() => {
        if (aiHintArrow) {
            setWaitAIhint(false);
        }
    }, [aiHintArrow]);

    useEffect(() => {
        if (!waitAIhint) {
            return;
        }

        const timeout = window.setTimeout(() => {
            setWaitAIhint(false);
        }, 10_000);

        return () => {
            window.clearTimeout(timeout);
        };
    }, [waitAIhint]);

    const mappedHintArrow = useMemo(() => {
        if (!aiHintArrow || isHistoryMode) {
            return [];
        }

        if (playerColor !== "black") {
            return [{ start: aiHintArrow.from, end: aiHintArrow.to }];
        }

        const reverseCoords = (coords: [number, number]): [number, number] => [7 - coords[0], 7 - coords[1]];
        return [{ start: reverseCoords(aiHintArrow.from), end: reverseCoords(aiHintArrow.to) }];
    }, [aiHintArrow, playerColor, isHistoryMode]);

    const resignControl = {
        content: <img src={WhiteFlagPNG} alt={t('game.controls.resign')} height={18} width={18} />,
        onClick: onSendResignation,
        tooltip: t('game.controls.resign'),
        approveText: t('game.confirm.resign'),
    };

    const magicButtonControls = [
        {
            content: <img src={HandShakePNG} alt={t('game.controls.offerDraw')} height={18} width={18} />,
            onClick: () => onSendDrawOffer('offer'),
            tooltip: t('game.controls.offerDraw'),
            withoutApprove: true,
        },
        resignControl,
        {
            content: <img src={CrossMarkRedPNG} alt={t('game.controls.quitGame')} height={18} width={18} />,
            onClick: () => handleQuitGame(),
            tooltip: t('game.controls.leave'),
            approveText: t('game.confirm.leave'),
        },
    ];

    const forBotGameMagicButtonControls = [
        {
            content: <img src={AiIconPNG} alt={t('game.controls.aiHint')} height={18} width={18} />,
            onClick: () => handleAIhints(),
            tooltip: t('game.controls.aiHint'),
            withoutApprove: true,
        },
        {
            content: <img src={DoubleChevronesLeft} alt={t('game.controls.rollbackMove')} height={18} width={18} />,
            onClick: () => onSendRollbackPlayerMove(),
            tooltip: t('game.controls.rollbackAction'),
            withoutApprove: true,
        },
        resignControl,
        {
            content: <img src={CrossMarkRedPNG} alt={t('game.controls.quitGame')} height={18} width={18} />,
            onClick: () => handleQuitGame(),
            tooltip: t('game.controls.leave'),
            approveText: t('game.confirm.leave'),
        },
    ];

    const withAIhintsMagicButtonControls = [
        {
            content: <img src={AiIconPNG} alt={t('game.controls.aiHint')} height={18} width={18} />,
            onClick: () => handleAIhints(),
            tooltip: t('game.controls.aiHint'),
            withoutApprove: true,
        },
        {
            content: <img src={HandShakePNG} alt={t('game.controls.offerDraw')} height={18} width={18} />,
            onClick: () => onSendDrawOffer('offer'),
            tooltip: t('game.controls.offerDraw'),
            withoutApprove: true,
        },
        resignControl,
        {
            content: <img src={CrossMarkRedPNG} alt={t('game.controls.quitGame')} height={18} width={18} />,
            onClick: () => handleQuitGame(),
            tooltip: t('game.controls.leave'),
            approveText: t('game.confirm.leave'),
        },
    ];

    const tournamentMagicButtonControls = [
        {
            content: <img src={HandShakePNG} alt={t('game.controls.offerDraw')} height={18} width={18} />,
            onClick: () => onSendDrawOffer('offer'),
            tooltip: t('game.controls.offerDraw'),
            withoutApprove: true,
        },
        resignControl,
    ];

    const notActiveMagicButtonControls = [
        {
            content: <AnalyzeIcon />,
            onClick: () => handleAnalyzeGame(),
            tooltip: t('results.analyzeGame'),
            withoutApprove: true,
        },
        {
            content: <img src={CrossMarkRedPNG} alt={t('game.controls.quitGame')} height={18} width={18} />,
            onClick: () => handleQuitGame(),
            tooltip: t('game.controls.leave'),
            withoutApprove: true,
        },
    ];

    const tournamentNotActiveMagicButtonControls = [
        {
            content: <img src={DoubleChevronesLeft} alt={t("tournament.returnToRoom")} height={18} width={18} />,
            onClick: () => handleReturnToTournamentRoom(),
            tooltip: t("tournament.backToTournament"),
            withoutApprove: true,
        },
    ];

    const actualMagicButtonControls = () => {
        if (gameState.gameType === "tournament") return tournamentMagicButtonControls;
        if (gameState.manualBotRoom) return forBotGameMagicButtonControls;
        if (gameState.withAIhints) return withAIhintsMagicButtonControls;
        return magicButtonControls;
    }

    const actualNotActiveMagicButtonControls = () => {
        const controls = isAnalysisExcluded
            ? notActiveMagicButtonControls.filter((control) => control.tooltip !== t('results.analyzeGame'))
            : notActiveMagicButtonControls;
        if (gameState.gameType === "tournament") return tournamentNotActiveMagicButtonControls;
        return controls;
    }

    return (
        <div
            className={`bg-back-primary grid h-screen items-center relative ${gridColsClass}`}
        >
            {roomId && !gameIsFinished && (
                <div className="fixed left-3 top-3 z-30">
                    <WatchLink roomId={roomId} />
                </div>
            )}
            <ResultsActions
                rematch={rematch}
                message={visibleResultMessage}
                onClose={handleCloseResults}
                tournamentId={gameState.gameType === "tournament" ? gameState.tournamentId : undefined}
                tournamentGameRoomId={gameState.gameType === "tournament" ? roomId : undefined}
                roomId={roomId}
                showAnalysis={!isAnalysisExcluded}
            />
            <ConnectionNotification
                message={t('game.connectionLost')}
                show={connectionLost}
            />
            {!gameIsFinished && (
                <GameCursorProfile
                    opponentCursor={opponentCursor}
                    playerColor={playerColor}
                    gameState={gameState}
                />
            )}
            <div className={`flex justify-end ${screenSize === "L" ? "p-[28px]" : "p-[16px]"}`}>
                <div className="flex flex-col gap-y-[8px] scale-on-small-height">
                    <CapturedPieces
                        FEN={movesHistory.length > 0 ? movesHistory[movesHistory.length - 1].FEN : initialFEN}
                        color={playerColor === "white" ? "black" : "white"}
                        figure={{
                            type: "pawn",
                            color: playerColor === "white" ? "black" : "white",
                        }}
                    />
                    <CapturedPieces
                        FEN={movesHistory.length > 0 ? movesHistory[movesHistory.length - 1].FEN : initialFEN}
                        color={playerColor}
                        figure={{
                            type: "pawn",
                            color: playerColor,
                        }}
                        listInBottom={true}
                    />
                </div>
            </div>
            <div className="relative">
                <ChessboardWrap
                    reverse={playerColor === "black"}
                    renderChessboard={(wrapWidth) => (
                        <div style={{ position: 'relative' }}>
                            {isHistoryMode && (
                                <div style={{ position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
                                    <ChessBoard
                                        key="historyBoard"
                                        FEN={selectedHistroyMove?.FEN || initialFEN}
                                        onChange={() => { }}
                                        onEndGame={() => { }}
                                        reversed={playerColor === "black"}
                                        viewOnly={true}
                                        config={{
                                            squareSize: wrapWidth / 8,
                                            ...chessboardConfig,
                                        }}
                                        moveHighlight={selectedHistroyMove ?
                                            // TODO: Небольшой костыль по переворачиванию хода для правильной подсветки
                                            (playerColor === "black" ? [
                                                JSChessEngine.reverseMove(selectedHistroyMove).from,
                                                JSChessEngine.reverseMove(selectedHistroyMove).to
                                            ] : [
                                                selectedHistroyMove.from,
                                                selectedHistroyMove.to
                                            ]) :
                                            undefined
                                        }
                                    />
                                </div>
                            )}
                            <div style={{ opacity: isHistoryMode ? 0 : 1 }}>
                                <ChessBoard
                                    key={`gameBoard-${boardResetVersion}`}
                                    FEN={initialFEN}
                                    onChange={(moveData) => handleMove(moveData as MoveData)}
                                    onEndGame={onSendGameResult}
                                    reversed={playerColor === "black"}
                                    change={externalChangeMove}
                                    playerColor={playerColor}
                                    moveArrows={mappedHintArrow}
                                    config={{
                                        squareSize: wrapWidth / 8,
                                        ...chessboardConfig,
                                    }}
                                />
                            </div>
                        </div>
                    )}
                />
                <div className={`absolute ${screenSize === "L" ? "bottom-[-100px]" : "bottom-[-86px]"} left-0 right-0 flex justify-center`}>
                    <GameScreenControls
                        key={visibleResultMessage}
                        isNotActive={gameIsFinished}
                        loading={waitAIhint}
                        notify={gameIsFinished ? undefined : gameControlsNotify}
                        controls={actualMagicButtonControls()}
                        notActiveControls={actualNotActiveMagicButtonControls()}
                        highlightsControls={actualMagicButtonControls()}

                        offeredDraw={offeredDraw}
                        onClaimAbsence={onClaimAbsence}
                        onAcceptDraw={() => onSendDrawOffer('accept')}
                        onDeclineDraw={() => onSendDrawOffer('decline')}
                    />
                </div>
            </div>
            <div className={`flex justify-start ${screenSize === "L" ? "p-[28px]" : "p-[16px]"}`}>
                <div className="fixed top-[40px] right-[40px] z-40 scale-on-small-height">
                    <HistoryMoves moves={movesHistory} onSelectMove={handleSelectHistoryMove} />
                </div>
                <div className="flex flex-col gap-y-[8px] scale-on-small-height">
                    {/* Таймер соперника (верхний) */}
                    <ChessTimer
                        initSeconds={initialOpponentTime}
                        seconds={opponentTime}
                        active={gameState.currentColor === gameState.opponent?.color}
                    />
                    {/* Таймер игрока (нижний) */}
                    <ChessTimer
                        initSeconds={initialPlayerTime}
                        seconds={playerTime}
                        timeLineBottom={true}
                        active={gameState.currentColor === gameState.player?.color}
                    />
                </div>
            </div>
        </div>
    )
});
