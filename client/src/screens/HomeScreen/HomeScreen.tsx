import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AppVersionCaption } from "../../components/AppVersionCaption/AppVersionCaption";
import {
  BotDifficultyModal,
  type BotDifficulty,
  type BotPlayerColor,
  type BotStartPositionMode,
} from "../../components/BotDifficultyModal/BotDifficultyModal";
import { RoomTimeModal } from "../../components/RoomTimeModal/RoomTimeModal";
import { useCreateRoom } from "../../hooks/useCreateRoom";
import { useQuickPlayEntry } from "../../hooks/useQuickPlayEntry";
import { getRoomTimeSettingsFromStorage, setRoomTimeSettingsToStorage } from "../../utils/roomTimeStorage";

const initialRoomTime = getRoomTimeSettingsFromStorage();
const BOT_CUSTOM_FEN_STORAGE_KEY = "botCustomFEN";
const FRIEND_CUSTOM_FEN_STORAGE_KEY = "friendCustomFEN";

function getStorageValue(key: string) {
  if (typeof window === "undefined") {
    return "";
  }

  return localStorage.getItem(key) || "";
}

export const HomeScreen = () => <HomeDashboard />;

export const HomeDashboard = () => {
  const { t } = useTranslation();
  const { createRoom, isCreating } = useCreateRoom();
  const { quickPlayLabel, opponentWaiting, openQuickPlay } = useQuickPlayEntry();
  const [isBotModalOpen, setIsBotModalOpen] = useState(false);
  const [isTimeModalOpen, setIsTimeModalOpen] = useState(false);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("medium");
  const [botPlayerColor, setBotPlayerColor] = useState<BotPlayerColor>("white");
  const [botStartPositionMode, setBotStartPositionMode] = useState<BotStartPositionMode>("default");
  const [botCustomFEN, setBotCustomFEN] = useState(() => getStorageValue(BOT_CUSTOM_FEN_STORAGE_KEY));
  const [timeMinutes, setTimeMinutes] = useState(initialRoomTime.timeMinutes);
  const [incrementSeconds, setIncrementSeconds] = useState(initialRoomTime.incrementSeconds);
  const [friendStartPositionMode, setFriendStartPositionMode] = useState<"default" | "custom">("default");
  const [friendCustomFEN, setFriendCustomFEN] = useState(() => getStorageValue(FRIEND_CUSTOM_FEN_STORAGE_KEY));
  const [withAIhints, setWithAIhints] = useState(false);

  useEffect(() => {
    setRoomTimeSettingsToStorage(timeMinutes, incrementSeconds);
  }, [timeMinutes, incrementSeconds]);

  useEffect(() => {
    if (botCustomFEN.trim().length > 0) {
      localStorage.setItem(BOT_CUSTOM_FEN_STORAGE_KEY, botCustomFEN);
      return;
    }

    localStorage.removeItem(BOT_CUSTOM_FEN_STORAGE_KEY);
  }, [botCustomFEN]);

  useEffect(() => {
    if (friendCustomFEN.trim().length > 0) {
      localStorage.setItem(FRIEND_CUSTOM_FEN_STORAGE_KEY, friendCustomFEN);
      return;
    }

    localStorage.removeItem(FRIEND_CUSTOM_FEN_STORAGE_KEY);
  }, [friendCustomFEN]);

  const handleCreateBotRoom = () => {
    const trimmedFen = botCustomFEN.trim();
    createRoom({
      timeMinutes: 30,
      incrementSeconds: 0,
      vsBot: true,
      botDifficulty,
      botMoveTimeMs: 800,
      color: botPlayerColor,
      currentFEN: botStartPositionMode === "custom" && trimmedFen.length > 0 ? trimmedFen : undefined,
    });
  };

  const handleCreateFriendRoom = () => {
    const trimmedFen = friendCustomFEN.trim();
    createRoom({
      timeMinutes,
      incrementSeconds,
      withAIhints,
      currentFEN: friendStartPositionMode === "custom" && trimmedFen.length > 0 ? trimmedFen : undefined,
    });
  };

  return (
    <main className="min-h-[calc(100vh-77px)] bg-[#050507] text-white">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-6 py-8">
        <div className="grid gap-5 min-[900px]:grid-cols-2">
          <HomePrimaryCard
            title={t("home.playWithFriend")}
            subtitle={t("home.friendSubtitle")}
            icon={<FriendsIcon />}
            badges={[t("home.roomFeature.time")]}
            tone="purple"
            actionLabel={t("home.createInvite")}
            onClick={() => setIsTimeModalOpen(true)}
            disabled={isCreating}
          />
          <HomePrimaryCard
            title={t("home.playWithBot")}
            subtitle={t("home.botSubtitle")}
            tone="rose"
            icon={<BotIcon />}
            badges={[t("home.botFeature.difficulty")]}
            actionLabel={t("home.chooseBot")}
            onClick={() => setIsBotModalOpen(true)}
            disabled={isCreating}
          />
        </div>

        <div className="grid gap-5 min-[900px]:grid-cols-3">
          <HomeModeCard
            title={t("puzzles.puzzles")}
            tone="green"
            icon={<PuzzleIcon />}
            features={[t("puzzles.findTheBestMove")]}
            badges={[t("puzzles.hints")]}
            to="/puzzles"
          />
          <HomeModeCard
            title={t("room.quickPlay")}
            tone="blue"
            icon={<LightningIcon />}
            features={[t(opponentWaiting ? "room.opponentWaiting" : "room.randomOpponent")]}
            opponentWaiting={opponentWaiting}
            badges={[quickPlayLabel]}
            onClick={openQuickPlay}
          />
          <HomeModeCard
            title={t("tournament.createOnline")}
            tone="yellow"
            icon={<TrophyIcon />}
            features={[
              t("home.tournamentFeature.swiss"),
              t("home.tournamentFeature.pairings"),
              t("home.tournamentFeature.table"),
            ]}
            badges={[t("tournament.defaultTitle")]}
            to="/tournaments/new"
          />
        </div>

        <AppVersionCaption />
      </div>

      <BotDifficultyModal
        isOpen={isBotModalOpen}
        isCreating={isCreating}
        difficulty={botDifficulty}
        playerColor={botPlayerColor}
        startPositionMode={botStartPositionMode}
        customFEN={botCustomFEN}
        onChangeDifficulty={setBotDifficulty}
        onChangePlayerColor={setBotPlayerColor}
        onChangeStartPositionMode={setBotStartPositionMode}
        onChangeCustomFEN={setBotCustomFEN}
        onClose={() => setIsBotModalOpen(false)}
        onConfirm={handleCreateBotRoom}
      />

      <RoomTimeModal
        // confirmLabel={t("home.createInvite")}
        isOpen={isTimeModalOpen}
        isCreating={isCreating}
        timeMinutes={timeMinutes}
        incrementSeconds={incrementSeconds}
        withAIhints={withAIhints}
        startPositionMode={friendStartPositionMode}
        customFEN={friendCustomFEN}
        onChangeTimeMinutes={setTimeMinutes}
        onChangeIncrementSeconds={setIncrementSeconds}
        onChangeWithAIhints={setWithAIhints}
        onChangeStartPositionMode={setFriendStartPositionMode}
        onChangeCustomFEN={setFriendCustomFEN}
        onClose={() => setIsTimeModalOpen(false)}
        onConfirm={handleCreateFriendRoom}
      />

    </main>
  );
};

type Tone = "purple" | "green" | "blue" | "yellow" | "rose";

function HomePrimaryCard({
  title,
  subtitle,
  icon,
  badges,
  tone = "purple",
  onClick,
  to,
  actionLabel,
  disabled,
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

  return <button type="button" onClick={onClick} disabled={disabled} className={`cursor-pointer ${className}`} data-tone={tone}>{content}</button>;
}

function HomeModeCard({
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
      {featuredBadge ? (
        <span className="labs-new-badge absolute right-4 top-4 rounded-full border border-fuchsia-300/50 bg-fuchsia-500 px-3 py-1 text-xs font-black uppercase tracking-[0.12em] text-white shadow-[0_0_24px_rgba(217,70,239,0.65)]">
          {featuredBadge}
        </span>
      ) : null}
      <HomeIconBadge>{icon}</HomeIconBadge>
      <h2 className="mt-7 text-2xl font-bold text-white">{title}</h2>
      <div className="mt-6 flex flex-col gap-3" aria-live={opponentWaiting !== undefined ? "polite" : undefined}>
        {features.map((feature) => (
          <div key={feature} className={`flex items-center gap-3 text-base ${opponentWaiting ? "font-semibold text-emerald-200" : "text-white/75"}`}>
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

function LightningIcon() {
  return (
    <svg className="h-9 w-9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 2 4 14h6.6L9.6 22 20 9h-6.9L13.5 2Z" />
    </svg>
  );
}

function BotIcon() {
  return (
    <svg className="h-10 w-10" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 10h10a3 3 0 0 1 3 3v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3a3 3 0 0 1 3-3Z" stroke="currentColor" strokeWidth="2" />
      <path d="M12 10V6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 15h.01M15 15h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M8 6h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function FriendsIcon() {
  return (
    <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM15.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" stroke="currentColor" strokeWidth="2" />
      <path d="M3.5 19a5 5 0 0 1 10 0M10.5 19a5 5 0 0 1 10 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 4h8v4a4 4 0 0 1-8 0V4Z" stroke="currentColor" strokeWidth="2" />
      <path d="M8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 12v4M9 20h6M10 16h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PuzzleIcon() {
  return (
    <svg className="h-9 w-9" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 0 1-.657.643 48.39 48.39 0 0 1-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 0 1-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 0 0-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 0 1-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 0 0 .657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 0 1-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 0 0 5.427-.63 48.05 48.05 0 0 0 .582-4.717.532.532 0 0 0-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 0 0 .658-.663 48.422 48.422 0 0 0-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 0 1-.61-.58v0Z"
      />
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
