import { AccountStories } from "../../components/AccountStories";
import { InvitationToast } from "../../friends/FriendTools";
import { useLocation } from "react-router-dom";
import { useHotPuzzleStreak } from "../ProfileScreen/profileData";
import { InstallAppButton, deferInstallReminder } from '../../components/InstallApp';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ClockIcon, OfflineHome } from '../../clock/OfflineHome';
import { useTranslation } from 'react-i18next';
import { useQuickPlayEntry } from '../../hooks/useQuickPlayEntry';
import { useRestoreGame } from '../../hooks/useRestoreGame';
import { useCreateRoom } from '../../hooks/useCreateRoom';
import { getRoomTimeSettingsFromStorage, setRoomTimeSettingsToStorage } from '../../utils/roomTimeStorage';
import { AppVersionCaption } from '../../components/AppVersionCaption/AppVersionCaption';
import { AppTopBar } from '../../components/AppTopBar/AppTopBar';
import { BotDifficultyModal, type BotDifficulty } from '../../components/BotDifficultyModal/BotDifficultyModal';
import { RoomTimeModal } from '../../components/RoomTimeModal/RoomTimeModal';
import { BotIcon, FriendsIcon, LightningIcon, MobilePrimaryFeatureButton, PuzzleIcon, TrophyIcon } from '../../components/MobileHomeCards/MobileHomeCards';

const initialRoomTime = getRoomTimeSettingsFromStorage();

function subscribeConnection(check: () => void) {
  window.addEventListener('online', check);
  window.addEventListener('offline', check);
  window.addEventListener('pageshow', check);
  return () => {
    window.removeEventListener('online', check);
    window.removeEventListener('offline', check);
    window.removeEventListener('pageshow', check);
  };
}

function HomeScreen() {
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => true);
  return online ? <OnlineHome /> : <OfflineHome />;
}

const OnlineHome: React.FC = () => {
  useRestoreGame();
  const { t } = useTranslation();
  // HomeRedirect only renders the dashboard at "/" for guests.
  const { pathname } = useLocation();
  const hotStreak = useHotPuzzleStreak(pathname !== "/");
  const puzzleBadges = [t("puzzles.hints"), t("puzzles.moveHistory")];
  if (hotStreak) puzzleBadges.push(t("puzzles.streakBadge", { count: hotStreak }));
  const { createRoom, isCreating } = useCreateRoom();
  const { invitation, quickPlayLabel, opponentWaiting, openQuickPlay } = useQuickPlayEntry();
  const [clockReady, setClockReady] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const check = () => setClockReady(navigator.serviceWorker.controller?.scriptURL === location.origin + '/clock-sw.js');
    check();
    navigator.serviceWorker.addEventListener('controllerchange', check);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', check);
  }, []);
  const [isBotModalOpen, setIsBotModalOpen] = useState(false);
  const [isTimeModalOpen, setIsTimeModalOpen] = useState(false);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [timeMinutes, setTimeMinutes] = useState(initialRoomTime.timeMinutes);
  const [incrementSeconds, setIncrementSeconds] = useState(initialRoomTime.incrementSeconds);
  const [withAIhints, setWithAIhints] = useState(false);

  useEffect(() => { setRoomTimeSettingsToStorage(timeMinutes, incrementSeconds); }, [timeMinutes, incrementSeconds]);

  const handleCreateBotRoom = () => createRoom({ timeMinutes: 30, incrementSeconds: 0, vsBot: true, botDifficulty, botMoveTimeMs: 800 }, () => setIsBotModalOpen(false));
  const handleCreateFriendRoom = () => createRoom({ timeMinutes, incrementSeconds, withAIhints }, () => setIsTimeModalOpen(false));

  return (
    <div data-idle-home={!isCreating && !isBotModalOpen && !isTimeModalOpen ? "" : undefined} className="relative min-h-full w-full overflow-y-auto bg-[#050507] text-white" style={{ height: window.innerHeight }}>
      {!isCreating && !isBotModalOpen && !isTimeModalOpen && <AccountStories mobile onShow={deferInstallReminder} />}
      {invitation && !isCreating && !isBotModalOpen && !isTimeModalOpen && <InvitationToast key={invitation.id} notice={invitation} />}
      <div className="fixed top-0 left-0 right-0 z-1"><AppTopBar /></div>
      <div className="mx-auto flex w-full max-w-[432px] flex-col gap-4 px-4 pb-8 pt-[74px]">
        <div className="grid auto-rows-fr gap-4">
          <MobilePrimaryFeatureButton title={t('home.playWithFriend')} subtitle={t('home.createInvite')} badges={[t('home.roomFeature.time')]} tone="purple" icon={<FriendsIcon />} onClick={() => setIsTimeModalOpen(true)} disabled={isCreating} />
          <MobilePrimaryFeatureButton title={t('home.playWithBot')} subtitle={t('home.chooseBot')} badges={[t('home.botFeature.difficulty')]} tone="rose" icon={<BotIcon />} onClick={() => setIsBotModalOpen(true)} disabled={isCreating} />
          <MobilePrimaryFeatureButton title={t('puzzles.puzzles')} subtitle={t('puzzles.findTheBestMove')} badges={puzzleBadges} tone={hotStreak ? "fire" : "green"} icon={<PuzzleIcon />} to="/puzzles" />
          <MobilePrimaryFeatureButton
            title={t('room.quickPlay')}
            subtitle={t(opponentWaiting ? 'room.opponentWaiting' : 'room.randomOpponent')}
            opponentWaiting={opponentWaiting}
            badges={[quickPlayLabel]}
            tone="blue"
            icon={<LightningIcon />}
            onClick={openQuickPlay}
          />
          <MobilePrimaryFeatureButton
            title={t('clock.title')}
            subtitle={t('clock.description')}
            badges={[t(clockReady ? 'clock.offline' : 'clock.players')]}
            tone="purple"
            icon={<ClockIcon />}
            onClick={() => window.location.assign('/clock/')}
          />
          <MobilePrimaryFeatureButton title={t('tournament.createOnline')} subtitle={t('home.tournamentFeature.swiss')} badges={[t('tournament.defaultTitle')]} tone="yellow" icon={<TrophyIcon />} to="/tournaments/new" />
        </div>
        <InstallAppButton />
        <AppVersionCaption />
      </div>
      <BotDifficultyModal isOpen={isBotModalOpen} isCreating={isCreating} difficulty={botDifficulty} onChangeDifficulty={setBotDifficulty} onClose={() => setIsBotModalOpen(false)} onConfirm={handleCreateBotRoom} />
      <RoomTimeModal isOpen={isTimeModalOpen} isCreating={isCreating} timeMinutes={timeMinutes} incrementSeconds={incrementSeconds} withAIhints={withAIhints} onChangeTimeMinutes={setTimeMinutes} onChangeIncrementSeconds={setIncrementSeconds} onChangeWithAIhints={setWithAIhints} onClose={() => setIsTimeModalOpen(false)} onConfirm={handleCreateFriendRoom} />
    </div>
  );
};

export default HomeScreen;
