import { StreakFire } from "../StreakFire";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

type Tone = "purple" | "green" | "blue" | "yellow" | "rose" | "fire";

export function HomePrimaryCard({
  title,
  subtitle,
  icon,
  badges,
  tone = "purple",
  onClick,
  to,
  actionLabel,
  disabled,
  hasPopup,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  badges: string[];
  tone?: Tone;
  onClick?: () => void;
  to?: string;
  actionLabel: string;
  disabled?: boolean;
  hasPopup?: "dialog";
}) {
  const content = (
    <>
      <div className="relative flex h-full flex-col justify-between gap-6">
        <div className="flex items-start gap-5">
          <HomeIconBadge>{icon}</HomeIconBadge>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold leading-tight text-white min-[1180px]:text-3xl">{title}</h2>
            <p className="mt-3 text-base text-white/75">{subtitle}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              {badges.map((badge) => (
                <HomeBadge key={badge}>{badge}</HomeBadge>
              ))}
            </div>
          </div>
        </div>
        <span className="flex items-center justify-between gap-4 font-semibold">
          {actionLabel}<ArrowIcon className="h-6 w-6 shrink-0 text-white/85 motion-safe:transition motion-safe:group-hover:translate-x-1" />
        </span>
      </div>
    </>
  );

  const className = "winter-card group min-h-[230px] p-6 text-left motion-safe:transition motion-safe:active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-60";

  if (to) {
    return <Link to={to} className={className} data-tone={tone}>{content}</Link>;
  }

  return <button type="button" onClick={onClick} disabled={disabled} aria-haspopup={hasPopup} className={`cursor-pointer ${className}`} data-tone={tone}>{content}</button>;
}

export function HomeModeCard({
  title,
  icon,
  features,
  badges,
  featuredBadge,
  opponentWaiting,
  tone,
  onClick,
  to,
  disabled,
}: {
  title: string;
  icon: ReactNode;
  features: string[];
  badges: string[];
  featuredBadge?: string;
  opponentWaiting?: boolean;
  tone: Tone;
  onClick?: () => void;
  to?: string;
  disabled?: boolean;
}) {
  const content = (
    <>
      {tone === "fire" && <StreakFire compact />}
      {featuredBadge ? (
        <span className="labs-new-badge absolute right-4 top-4 rounded-full border border-fuchsia-300/50 bg-fuchsia-500 px-3 py-1 text-xs font-black uppercase tracking-[0.12em] text-white shadow-[0_0_24px_rgba(217,70,239,0.65)]">
          {featuredBadge}
        </span>
      ) : null}
      <HomeIconBadge>{icon}</HomeIconBadge>
      <h2 className="mt-7 text-2xl font-bold text-white">{title}</h2>
      <div className="mt-6 flex flex-col gap-3" aria-live={opponentWaiting !== undefined ? "polite" : undefined}>
        {features.map((feature) => (
          <div key={feature} className={`flex items-center gap-3 text-base ${opponentWaiting ? "font-semibold text-emerald-200" : tone === "fire" ? "text-white" : "text-white/75"}`}>
            <span className="winter-card-dot h-1.5 w-1.5 shrink-0 rounded-full" aria-hidden="true" />
            <span>{feature}</span>
          </div>
        ))}
      </div>
      <div className="mt-auto flex items-end justify-between gap-4 pt-8">
        <div className="flex flex-wrap gap-2">
          {badges.map((badge) => (
            <HomeBadge key={badge}>
              {badge}
            </HomeBadge>
          ))}
        </div>
        <ArrowIcon className="h-7 w-7 shrink-0 text-white/85 motion-safe:transition motion-safe:group-hover:translate-x-1" />
      </div>
    </>
  );

  const className = `winter-card group flex min-h-[300px] flex-col p-7 text-left motion-safe:transition motion-safe:active:scale-[0.995] min-[900px]:min-h-[340px] ${featuredBadge ? "labs-featured-card" : ""} ${
    disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
  }`;

  if (to) {
    return (
      <Link to={to} className={className} data-tone={tone}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" onClick={onClick} disabled={disabled} className={className} data-tone={tone} data-opponent-waiting={opponentWaiting}>
      {content}
    </button>
  );
}

function HomeIconBadge({ children }: { children: ReactNode }) {
  return (
    <div className="winter-card-icon flex h-16 w-16 shrink-0 items-center justify-center rounded-full">
      {children}
    </div>
  );
}

function HomeBadge({ children }: { children: ReactNode }) {
  return (
    <span className="winter-card-badge rounded-lg px-4 py-2 text-sm font-semibold">
      {children}
    </span>
  );
}

function ArrowIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
