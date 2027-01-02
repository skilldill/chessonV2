import { StreakFire } from "../StreakFire";
import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';

export type MobileHomeTone = "purple" | "green" | "blue" | "yellow" | "rose" | "fire";

type MobilePrimaryFeatureButtonProps = {
  title: string;
  subtitle: string;
  badges: string[];
  tone: MobileHomeTone;
  icon: ReactNode;
  onClick?: () => void;
  to?: string;
  disabled?: boolean;
  hasPopup?: "dialog";
  featuredBadge?: string;
  opponentWaiting?: boolean;
  actionLabel?: string;
};

export function MobilePrimaryFeatureButton({ title, subtitle, badges, tone, icon, onClick, to, disabled, hasPopup, featuredBadge, opponentWaiting, actionLabel }: MobilePrimaryFeatureButtonProps) {
  const className = `winter-card group flex h-full min-h-[128px] w-full flex-col p-4 text-left text-white motion-safe:transition motion-safe:active:scale-[0.98] ${featuredBadge ? "labs-featured-card" : ""} ${
    disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
  }`;
  const content = (
    <>
      {tone === "fire" && <StreakFire compact />}
      {featuredBadge ? (
        <span className="labs-new-badge absolute right-3 top-3 rounded-full border border-fuchsia-300/50 bg-fuchsia-500 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-white shadow-[0_0_20px_rgba(217,70,239,0.65)]">
          {featuredBadge}
        </span>
      ) : null}
      <div className="winter-card-content relative flex flex-1 items-start justify-between gap-3">
        <div className="winter-card-details flex min-w-0 items-start gap-3">
          <HomeIconBadge>{icon}</HomeIconBadge>
          <div className="min-w-0">
            <p className="m-0 p-0 text-left text-xl font-bold leading-tight">{title}</p>
            <p aria-live={opponentWaiting !== undefined ? "polite" : undefined}
              className={`m-0 mt-1.5 text-left text-sm ${opponentWaiting ? "font-semibold text-emerald-200" : tone === "fire" ? "text-white" : "text-white/75"}`}>
              {subtitle}
            </p>
            <div className="winter-card-badges mt-3 flex flex-wrap gap-2">
              {badges.map((badge) => (
                <HomeBadge key={badge}>{badge}</HomeBadge>
              ))}
            </div>
          </div>
        </div>
        <ArrowIcon className="mt-auto h-7 w-7 shrink-0 text-white/85 motion-safe:transition motion-safe:group-hover:translate-x-1" />
      </div>
      {actionLabel && <span className="relative mt-4 block text-sm font-semibold">{actionLabel}</span>}
    </>
  );

  if (to) {
    return <Link to={to} className={className} data-tone={tone}>{content}</Link>;
  }

  return <button type="button" onClick={onClick} disabled={disabled} aria-haspopup={hasPopup} className={className} data-tone={tone} data-opponent-waiting={opponentWaiting}>{content}</button>;
}

export function MobileModeCard({
  title,
  icon,
  features,
  badges,
  tone,
  onClick,
  to,
  disabled,
}: {
  title: string;
  icon: ReactNode;
  features: string[];
  badges: string[];
  tone: MobileHomeTone;
  onClick?: () => void;
  to?: string;
  disabled?: boolean;
}) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <HomeIconBadge>{icon}</HomeIconBadge>
          <div>
            <h2 className="m-0 text-[21px] font-bold leading-tight text-white">{title}</h2>
            <div className="mt-3 flex flex-col gap-2">
              {features.map((feature) => (
                <div key={feature} className="flex items-center gap-2.5 text-sm text-white/75">
                  <span className="winter-card-dot h-1.5 w-1.5 shrink-0 rounded-full" aria-hidden="true" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <ArrowIcon className="mt-auto h-6 w-6 shrink-0 text-white/85 motion-safe:transition motion-safe:group-hover:translate-x-1" />
      </div>
      <div className="relative mt-4 flex flex-wrap gap-2 pl-[56px]">
        {badges.map((badge) => (
          <HomeBadge key={badge}>{badge}</HomeBadge>
        ))}
      </div>
    </>
  );
  const className = `winter-card group w-full p-4 text-left motion-safe:transition motion-safe:active:scale-[0.98] ${
    disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
  }`;

  if (to) {
    return <Link to={to} className={className} data-tone={tone}>{content}</Link>;
  }

  return <button type="button" onClick={onClick} disabled={disabled} className={className} data-tone={tone}>{content}</button>;
}

function HomeIconBadge({ children }: { children: ReactNode }) {
  return (
    <div className="winter-card-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
      {children}
    </div>
  );
}

function HomeBadge({ children }: { children: ReactNode }) {
  return (
    <span className="winter-card-badge rounded-lg px-3 py-1.5 text-xs font-semibold">
      {children}
    </span>
  );
}

export function LightningIcon() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 2 4 14h6.6L9.6 22 20 9h-6.9L13.5 2Z" />
    </svg>
  );
}

export function BotIcon() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 10h10a3 3 0 0 1 3 3v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3a3 3 0 0 1 3-3Z" stroke="currentColor" strokeWidth="2" />
      <path d="M12 10V6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 15h.01M15 15h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M8 6h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function FriendsIcon() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM15.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" stroke="currentColor" strokeWidth="2" />
      <path d="M3.5 19a5 5 0 0 1 10 0M10.5 19a5 5 0 0 1 10 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function TrophyIcon() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 4h8v4a4 4 0 0 1-8 0V4Z" stroke="currentColor" strokeWidth="2" />
      <path d="M8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 12v4M9 20h6M10 16h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function PuzzleIcon() {
  return (
    <svg className="h-7 w-7" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 0 1-.657.643 48.39 48.39 0 0 1-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 0 1-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 0 0-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 0 1-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 0 0 .657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 0 1-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 0 0 5.427-.63 48.05 48.05 0 0 0 .582-4.717.532.532 0 0 0-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 0 0 .658-.663 48.422 48.422 0 0 0-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 0 1-.61-.58v0Z"
      />
    </svg>
  );
}

export function LabsIcon() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 3h4M10.5 3v5.3L5.8 17a2.6 2.6 0 0 0 2.3 3.8h7.8a2.6 2.6 0 0 0 2.3-3.8l-4.7-8.7V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.2 15.2h7.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function ArrowIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
