import { type FC, useMemo } from 'react';
import { getClockTime } from '../../utils/getClockTime';
import cn from 'classnames';

interface ChessTimerProps {
    initSeconds: number;
    seconds: number;
    timeLineBottom?: boolean;
    expiredAction?: { label: string; onClick: () => void };
    active?: boolean;
}

export const ChessTimer: FC<ChessTimerProps> = (props) => {
    const { seconds, initSeconds, expiredAction, timeLineBottom = false, active } = props;

    const [minutesStr, secondsStr] = useMemo(
        () => getClockTime(seconds),
        [seconds]
    );

    const timeInPercent = useMemo(
        () => seconds / (initSeconds / 100),
        [seconds, initSeconds]
    );
    const timerSize = "w-[144px] h-[80px]";

    if (seconds === 0 && expiredAction) {
        return (
            <button type="button" onClick={expiredAction.onClick}
                className={cn(timerSize, "flex cursor-pointer flex-col items-center justify-center rounded-lg border border-red-500/60 bg-red-950 hover:bg-red-900")}>
                <span className="text-[30px] font-semibold leading-tight text-red-300 tabular-nums">{minutesStr}:{secondsStr}</span>
                <span className="text-sm font-semibold text-red-100">{expiredAction.label} <span aria-hidden="true">→</span></span>
            </button>
        );
    }

    return (
        <div className={cn(timerSize, "bg-back-secondary flex items-center justify-center rounded-lg overflow-hidden relative transition-all duration-200 active:scale-95 cursor-pointer", { 'opacity-50': !active })}>
            <div className={cn('absolute right-0 left-0 h-[6px] bg-indigo-400/20', {
                'bottom-0': timeLineBottom,
                'top-0': !timeLineBottom,
            })}>
                <div className="w-full h-full bg-gradient-to-r from-[#4F39F6] to-[#57C3FF] rounded-r-full transition delay-150 duration-300 ease-in-out" style={{ width: `${timeInPercent}%` }} />
            </div>
            <div className="font-semibold text-[30px] text-white">
                <span>{minutesStr}</span>
                <span>:</span>
                <span>{secondsStr}</span>
            </div>
        </div>
    );
};