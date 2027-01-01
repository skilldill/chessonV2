import { useTranslation } from "react-i18next";
import { useCallback, useState, type FC, useEffect, type ReactNode } from "react";
import { PlasmaButton } from "../PlasmaButton/PlasmaButton"

import cn from "classnames";
import styles from "./GameScreenControls.module.css";
import { useScreenSize } from "../../hooks/useScreenSize";

type RoundedControlButtonProps = {
    children: ReactNode;
    disabled?: boolean;
    className?: string;
    iconSize?: number;
    tooltip?: string;
    onClick: () => void;

    // TODO: deprecated
    active?: boolean;
    onActiveClick?: () => void;
}

const RoundedControlButton = ({ children, disabled, onClick, className = '', tooltip }: RoundedControlButtonProps) => {
    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        if (disabled) return;
        onClick();
    }

    return (
        <div className="relative">
            <button
                type="button"
                disabled={disabled}
                className={cn(
                    'min-w-[64px] min-h-[64px] rounded-full bg-black/60 backdrop-blur-xl flex items-center justify-center cursor-pointer border border-[#364153] transition-all duration-300 hover:scale-105 active:scale-95',
                    { 'opacity-60 cursor-not-allowed hover:scale-100 active:scale-100': disabled },
                    className,
                )}
                onClick={handleClick}
            >
                {children}
            </button>
            <div className="absolute flex justify-center items-center w-full pt-[4px]">
                <span className="text-xs text-center text-white/50">
                    {tooltip}
                </span>
            </div>
        </div>
    )
}

type ControlProps = {
    content: ReactNode;
    onClick?: () => void;
    tooltip?: string;
    withoutApprove?: boolean;
    approveText?: string;
}

type GameScreenControlsProps = {
    isNotActive?: boolean;
    keepButtonsOpen?: boolean;
    loading?: boolean;
    notify?: { text: string };

    controls: ControlProps[];
    highlightsControls: ControlProps[];
    notActiveControls: ControlProps[];

    offeredDraw?: boolean;
    onClaimAbsence?: (outcome: 'win' | 'draw') => void;
    onAcceptDraw: () => void;
    onDeclineDraw: () => void;
}

export const GameScreenControls: FC<GameScreenControlsProps> = ({
    isNotActive,
    keepButtonsOpen = false,
    loading = false,
    notify,

    controls,
    highlightsControls,
    notActiveControls,

    offeredDraw,
    onClaimAbsence,
    onAcceptDraw,
    onDeclineDraw,
}) => {
    const screenSize = useScreenSize();
    const [showButtons, setShowButtons] = useState(false);
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [showNotify, setShowNotify] = useState(false);

    const [activeAction, setActiveAction] = useState<ControlProps>();
    const [showConfirm, setShowConfirm] = useState(false);
    const { t } = useTranslation();
    const showDecision = !isNotActive && Boolean(offeredDraw || onClaimAbsence);

    const handleClickPlasmaButton = (event?: React.MouseEvent<HTMLButtonElement>) => {
        if (keepButtonsOpen) {
            setShowButtons(true);
            event?.stopPropagation();
            return;
        }

        if (showOnboarding) {
            setShowOnboarding(false);
        };

        if (showConfirm) {
            setShowConfirm(false);
            event?.stopPropagation();
            return;
        }

        if (showDecision) {
            if (!onClaimAbsence) onDeclineDraw();
            event?.stopPropagation();
            return;
        }

        setShowButtons(!showButtons);
        event?.stopPropagation()
    }

    const hideButtons = useCallback(() => {
        if (keepButtonsOpen) {
            return;
        }

        setShowButtons(false);
    }, [keepButtonsOpen]);

    const handleClick = (control: ControlProps) => {
        if (control.withoutApprove) {
            control.onClick?.();
            hideButtons();
            return;
        }

        setActiveAction(control);
        setShowConfirm(true);
        hideButtons();
    }

    const handleCancel = () => {
        setShowConfirm(false);
    }

    useEffect(() => {
        window.addEventListener("click", hideButtons);
        return () => {
            window.removeEventListener("click", hideButtons);
        };
    }, [hideButtons]);

    useEffect(() => {
        if (keepButtonsOpen) {
            setShowButtons(true);
            setShowConfirm(false);
        }
    }, [keepButtonsOpen])

    useEffect(() => {
        if (isNotActive) return;
        const start = setTimeout(() => setShowOnboarding(true), 1000);
        const end = setTimeout(() => setShowOnboarding(false), 3000);
        return () => {
            clearTimeout(start);
            clearTimeout(end);
        };
    }, [isNotActive])

    useEffect(() => {
        if (!notify?.text) return;
        setShowOnboarding(false);
        setShowButtons(false);
        setShowConfirm(false);
        setShowNotify(true);
        const timer = setTimeout(() => setShowNotify(false), 3000);
        return () => clearTimeout(timer);
    }, [notify])

    useEffect(() => {
        if (!showDecision) return;
        setShowOnboarding(false);
        setShowButtons(false);
        setShowConfirm(false);
        setActiveAction(undefined);
    }, [showDecision])

    return (
        <div className="w-full flex justify-center relative">
            {showNotify && notify && !showDecision && !showConfirm && !showButtons && (
                <div role="status" className={cn(styles.popup, "pointer-events-none w-max max-w-[calc(100vw-32px)] rounded-full px-5 py-3 text-sm font-semibold")}>
                    {notify.text}
                </div>
            )}

            <div className={cn("absolute top-0 w-full z-10 flex items-center justify-center gap-[28px] scale-0 transition-all duration-300", {
                "scale-120": showConfirm,
                "top-[-154px]": showConfirm,
                [styles.bounce]: showConfirm,
            })}>
                <div
                    className={cn(
                        'min-h-[52px] py-[12px] px-[12px] whitespace-nowrap rounded-[26px] bg-black/60 backdrop-blur-xl flex flex-col items-center justify-center gap-[20px] cursor-pointer border border-[#364153] transition-all duration-200 hover:scale-105 active:scale-100',
                    )}
                >
                    <span className="text-sm">
                        {activeAction && activeAction?.approveText}
                    </span>
                    <div className="flex gap-4">
                        <div
                            className="rounded-full text-xs font-semibold px-2 py-2 bg-[#4F39F6] text-center text-white min-w-[120px] cursor-pointer transition-all duration-300 active:scale-95 focus:outline-none"
                            onClick={() => activeAction?.onClick?.()}
                        >
                            Ок
                        </div>
                        <div
                            className="rounded-full text-xs font-semibold px-2 py-2 bg-gray-800 text-center text-white min-w-[120px] cursor-pointer transition-all duration-300 active:scale-95 focus:outline-none"
                            onClick={handleCancel}
                        >
                            Cancel
                        </div>
                    </div>
                </div>
            </div>

            {showDecision && (
                <div role="dialog" aria-labelledby="game-decision-title" aria-describedby="game-decision-text"
                    className={cn(styles.popup, "w-[min(328px,calc(100vw-32px))] rounded-[26px] p-4")}>
                    <h2 id="game-decision-title" className="text-lg font-semibold">
                        {t(onClaimAbsence ? 'game.opponentLeft' : 'game.drawTitle')}
                    </h2>
                    <p id="game-decision-text" className="mt-1 mb-4 text-sm text-gray-300">
                        {t(onClaimAbsence ? 'game.absenceQuestion' : 'game.drawQuestion')}
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                        <button type="button" className="min-h-11 rounded-full bg-[#4F39F6] px-2 text-sm font-semibold cursor-pointer active:scale-95"
                            onClick={onClaimAbsence ? () => onClaimAbsence('win') : onAcceptDraw}>
                            {t(onClaimAbsence ? 'game.claimWin' : 'game.acceptDraw')}
                        </button>
                        <button type="button" className="min-h-11 rounded-full bg-gray-800 px-2 text-sm font-semibold cursor-pointer active:scale-95"
                            onClick={onClaimAbsence ? () => onClaimAbsence('draw') : onDeclineDraw}>
                            {t(onClaimAbsence ? 'game.claimDraw' : 'game.declineDraw')}
                        </button>
                    </div>
                </div>
            )}

            <div className={cn("absolute top-0 w-full z-10 flex items-center justify-center gap-[36px] scale-0 transition-all duration-300", {
                "scale-120": showOnboarding && !showDecision && !showNotify,
                "top-[-110px]": showOnboarding,
                [styles.bounce]: showOnboarding,
            })}>
                {highlightsControls.map(({ content, tooltip }, i) =>
                    <RoundedControlButton
                        key={`highlightControls_${i}`}
                        onClick={() => { }}
                        onActiveClick={() => { }}
                        disabled={loading}
                        tooltip={tooltip}
                    >{content}</RoundedControlButton>
                )}
            </div>

            <div className={cn("absolute top-0 w-full z-10 flex items-center justify-center gap-[36px] scale-0 transition-all duration-300", {
                "scale-110": showButtons,
                [keepButtonsOpen && screenSize === "S" ? "top-[-82px]" : "top-[-100px]"]: showButtons,
                [styles.bounce]: showButtons,
            })}>
                {isNotActive && notActiveControls.map((control, i) =>
                    <RoundedControlButton
                        key={`notActoveControl_${i}`}
                        onClick={() => handleClick(control)}
                        tooltip={control.tooltip}
                    >{control.content}</RoundedControlButton>
                )}

                {!isNotActive && controls.map((control, i) =>
                    <RoundedControlButton
                        key={`control_${i}`}
                        onClick={() => handleClick(control)}
                        tooltip={control.tooltip}
                    >{control.content}</RoundedControlButton>
                )}
            </div>
            <PlasmaButton loading={loading} active={!isNotActive} onClick={handleClickPlasmaButton} />
        </div>
    )
}
