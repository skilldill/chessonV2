import { useId, type CSSProperties } from "react";
import "./StreakFire.css";

export function Flame() {
  const id = useId();
  return <svg className="streak-flame" viewBox="0 0 96 114" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <defs>
      <linearGradient id={id + "-outer"} x2=".28" y2="1">
        <stop stopColor="var(--flame-tip)" />
        <stop offset=".54" stopColor="var(--flame-mid)" />
        <stop offset="1" stopColor="var(--flame-base)" />
      </linearGradient>
      <linearGradient id={id + "-core"} x2="0" y2="1">
        <stop stopColor="white" />
        <stop offset="1" stopColor="var(--flame-tip)" />
      </linearGradient>
    </defs>
    <path fill={"url(#" + id + "-outer)"} d="M47 111C19 111 5 92 6 69c1-12 8-24 18-34-1 10 2 17 7 19C26 32 51 24 48 2c18 11 29 33 23 54 7-4 9-11 9-16 20 29 10 71-33 71Z" />
    <path fill="var(--flame-tip)" d="M48 110C26 110 17 94 18 80c1-7 4-13 9-18 0 7 3 12 7 14-2-19 19-28 20-48 12 16 13 30 9 44 6-2 10-7 12-13 10 27-4 51-27 51Z"/>
    <path fill={"url(#" + id + "-core)"} d="M48 110C31 110 27 94 34 83c1 5 3 7 6 8-2-13 9-19 12-30 3 16 14 19 14 31 0 10-8 18-18 18Z"/>
  </svg>;
}

export function StreakFire({ compact = false }: { compact?: boolean }) {
  return <>
    {compact ? <Flame /> : (
      <div className="streak-fires" aria-hidden="true">
        <Flame />
        <Flame />
        <Flame />
      </div>
    )}
    <div className="streak-embers" aria-hidden="true">
      {Array.from({ length: compact ? 12 : 14 }, (_, i) => <i key={i} style={{
        left: (i * 37 % 100) + "%",
        animationDelay: -(i * .39) + "s",
        animationDuration: (1.7 + i % 5 * .32) + "s",
        "--drift": ((i * 17 % 45) - 22) + "px",
      } as CSSProperties} />)}
    </div>
  </>;
}
