import type { RematchControls } from "../../types";
import { type FC, useEffect, useState, useRef } from "react";
import { API_PREFIX } from "../../constants/api";
import styles from "./ResultsActions.module.css";
import { ChessButton } from "../ChessButton/ChessButton";
import { useTranslation } from "react-i18next";

type ResultsActionsProps = {
    rematch?: RematchControls;
    message?: string;
    onClose: () => void;
    tournamentId?: string;
    tournamentGameRoomId?: string;
    roomId?: string;
    showAnalysis?: boolean;
}

export const ResultsActions: FC<ResultsActionsProps> = ({ 
    rematch,
    message,
    onClose,
    tournamentId,
    tournamentGameRoomId,
    roomId,
    showAnalysis = true
}) => {
    const { t } = useTranslation();
    const [isClosing, setIsClosing] = useState(false);
    const [shouldRender, setShouldRender] = useState<boolean>(false);
    const [isDismissed, setIsDismissed] = useState<boolean>(false);
    const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
    const previousMessageRef = useRef<string | undefined>(undefined);

    // Проверяем авторизацию при показе модального окна
    useEffect(() => {
        if (message && !isDismissed) {
            const checkAuth = async () => {
                try {
                    const response = await fetch(`${API_PREFIX}/auth/me`, {
                        credentials: "include",
                    });
                    const data = await response.json();
                    setIsAuthenticated(data.success && data.user);
                } catch (err) {
                    setIsAuthenticated(false);
                }
            };
            checkAuth();
        }
    }, [message, isDismissed]);

    useEffect(() => {
        if (message && !isDismissed) {
            setIsClosing(false);
            setShouldRender(true);
        } else if (shouldRender && (!message || isDismissed)) {
            setIsClosing(true);
            const timer = setTimeout(() => {
                setShouldRender(false);
                // Не сбрасываем isDismissed здесь - он будет сброшен только при новом сообщении
            }, 300); // Длительность анимации
            return () => clearTimeout(timer);
        }
    }, [message, shouldRender, isDismissed]);

    // Сбрасываем isDismissed только когда приходит новое сообщение (отличающееся от предыдущего) или когда message становится undefined
    useEffect(() => {
        if (message === undefined) {
            // Если сообщение стало undefined, сбрасываем isDismissed
            setIsDismissed(false);
            previousMessageRef.current = undefined;
        } else if (message !== previousMessageRef.current) {
            // Если пришло новое сообщение (отличающееся от предыдущего), сбрасываем isDismissed
            setIsDismissed(false);
            previousMessageRef.current = message;
        }
    }, [message]);

    useEffect(() => {
        if (rematch?.status === "received" || rematch?.status === "declined") setIsDismissed(false);
    }, [rematch?.status, rematch?.offerId]);

    const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) {
            setIsDismissed(true);
        }
    };

    const handleModalClick = (e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
    };

    const handleCloseButton = () => {
        onClose();
        if (tournamentId) {
            if (tournamentGameRoomId) {
                localStorage.setItem("tournamentCompletedGame", `${tournamentId}:${tournamentGameRoomId}`);
            }
            localStorage.removeItem("tournamentGameProfile");
            window.location.href = `/tournaments/${tournamentId}`;
            return;
        }

        const url = isAuthenticated ? '/main' : '/';
        window.location.href = url;
    };

    const handleAnalyzeGame = () => {
        if (!roomId) return;
        onClose();
        window.location.href = `/analyze/${roomId}`;
    };

    if (!shouldRender) {
        if (!isDismissed || !message || !rematch) return null;
        return (
            <button type="button" onClick={() => setIsDismissed(false)}
                className="fixed top-3 left-1/2 z-50 min-h-11 -translate-x-1/2 cursor-pointer rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white">
                {t("results.title")}
            </button>
        );
    }

    return (
        <div 
            className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm ${isClosing ? styles.overlayClosing : styles.overlay}`}
            onClick={handleOverlayClick}
        >
            <div 
                className={`w-[334px] max-w-[94vw] max-h-[92dvh] overflow-y-auto bg-black/80 backdrop-blur-xl rounded-2xl p-8 border border-[#364153] flex flex-col items-center gap-4 ${isClosing ? styles.modalClosing : styles.modal}`}
                onClick={handleModalClick}
            >
                <h2 className="text-white text-xl font-semibold mb-2">
                    {t("results.title")}
                </h2>
                <p className="text-gray-300 text-[16px] mb-4 text-center">
                    {message || t("results.gameOver")}
                </p>

                <div className="w-full flex flex-col gap-3">
                    {rematch && <RematchActions controls={rematch} />}
                    {roomId && showAnalysis && (
                        <ChessButton
                            className={`w-full rounded-md text-sm font-semibold px-4 py-3 text-white cursor-pointer transition-all duration-300 active:scale-95 focus:outline-none ${styles.analysisButton}`}
                            onClick={handleAnalyzeGame}
                        >
                            {t("results.analyzeGame")}
                        </ChessButton>
                    )}
                    <ChessButton 
                        className="w-full rounded-md text-sm font-semibold px-4 py-2 bg-[#4F39F6] text-white cursor-pointer transition-all duration-300 active:scale-95 focus:outline-none"
                        onClick={handleCloseButton}
                    >
                        {tournamentId ? t("tournament.returnToRoom") : isAuthenticated === false ? t("results.continueWithoutRegistration") : t("results.returnToMain")}
                    </ChessButton>
                </div>
            </div>
        </div>
    );
};

function RematchActions({ controls: { status, send } }: { controls: RematchControls }) {
    const { t } = useTranslation();
    const button = "min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold cursor-pointer transition active:scale-95";
    const primary = button + " bg-emerald-300 text-emerald-950 hover:bg-emerald-200";
    const secondary = button + " border border-white/20 bg-white/10 text-white hover:bg-white/15";

    return <div aria-live="polite" className="flex flex-col gap-2 text-center text-sm text-white">
        {status === "ready" && (
            <button type="button" className={primary} onClick={() => send("offer")}>{t("rematch.offer")}</button>
        )}
        {status === "sent" && <>
            <p className="text-emerald-200">{t("rematch.waiting")}</p>
            <button type="button" className={secondary} onClick={() => send("cancel")}>{t("rematch.cancel")}</button>
        </>}
        {status === "received" && <>
            <p className="font-semibold">{t("rematch.incoming")}</p>
            <div className="flex gap-2">
                <button type="button" className={primary} onClick={() => send("accept")}>{t("rematch.accept")}</button>
                <button type="button" className={secondary} onClick={() => send("decline")}>{t("rematch.decline")}</button>
            </div>
        </>}
        {status === "declined" && <p className="text-amber-200">{t("rematch.declined")}</p>}
    </div>;
}
