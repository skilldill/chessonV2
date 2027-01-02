import { WatchGame } from "./WatchGame";
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useRoomWS } from '../../hooks/useRoomWS';
import { useUserData } from '../../hooks/useUserData';
import SetProfileScreen from '../SetProfileScreen/SetProfileScreen';
import GameScreen from '../GameScreen/GameScreen';
import WaitingScreen from '../WaitingScreen/WaitingScreen';
import { useGameStorage } from '../../hooks/useGameStorage';
import { useAutoConnect } from '../../hooks/useAutoConnect';
import { useTranslation } from 'react-i18next';

const QUICK_PLAY_ROOM_ID_KEY = "quickPlayRoomId";
const LEAVE_DELAY_MS = 3000;

function ConnectingToGameOverlay({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();
  const [showLeaveOption, setShowLeaveOption] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowLeaveOption(true), LEAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const handleLeave = () => {
    onLeave();
    window.location.href = "/main";
  };

  return (
    <div className="flex flex-col justify-center items-center h-full gap-6 px-4">
      <div className="flex flex-col items-center gap-4">
        {/* Spinner here  */}
        <p className="text-white/85 text-sm">{t("app.connectingToGame")}</p>
      </div>
      {showLeaveOption && (
        <div className="w-full max-w-sm flex flex-col items-center gap-3">
          <p className="text-white/70 text-sm text-center">
            {t("app.connectionSlow")}
          </p>
          <button
            type="button"
            onClick={handleLeave}
            className="btn-client w-full rounded-xl px-6 py-4 bg-white/10 border border-white/15 text-white font-semibold active:bg-white/15 transition-all duration-200 active:scale-[0.98] touch-manipulation -webkit-tap-highlight-color: transparent"
          >
            {t("common.leave")}
          </button>
        </div>
      )}
    </div>
  );
}

const AppScreen: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const watchOnly = new URLSearchParams(useLocation().search).get("watch") === "1";
  return <RoomSession key={roomId + String(watchOnly)} roomId={roomId} watchOnly={watchOnly} />;
};

function RoomSession({ roomId, watchOnly }: { roomId: string; watchOnly: boolean }) {
  const isQuickPlayRoom = useMemo(
    () => !!roomId && localStorage.getItem(QUICK_PLAY_ROOM_ID_KEY) === roomId,
    [roomId]
  );

  const {
    gameState,
    watchUnavailable,
    isConnected,
    userColor,
    lastMove,
    movesHistory,
    timer,
    resultMessage,
    offeredDraw,
    drawDeclines,
    rematch,
    claimAbsence,
    connectionLost,

    connectToRoom,
    sendMove,
    sendDrawOffer,
    sendRollbackPlayerMove,
    sendCursorPosition,
    sendResignation,
    sendGameResult,
    sendAIHintRequest,
    disconnect,
    aiHintArrow,
  } = useRoomWS(roomId, watchOnly);
  const { userName, setUserName } = useUserData();
  const { saveGameData, storageGameData } = useGameStorage();

  const { checkingAuth, handleSetUserName } = useAutoConnect({
    roomId,
    userName,
    storageGameData,
    connectToRoom,
    setUserName,
    saveGameData,
    watchOnly,
    hasSeat: Boolean(userColor),
  });

  if (watchOnly || gameState.isSpectator) {
    return <WatchGame game={gameState} unavailable={watchUnavailable} connected={isConnected} failed={connectionLost} />;
  }

  // Показываем загрузку пока проверяем авторизацию
  if (checkingAuth) {
    return (
      <div className="flex justify-center items-center h-full">
        {/* Spinner here  */}
      </div>
    );
  }

  // Если пользователь еще не ввел имя, показываем форму
  if (!userName) {
    return <SetProfileScreen onSetUserName={handleSetUserName} />;
  }

  // Если игра началась, показываем игровой экран
  if (userColor && gameState.gameStarted) {
    if (isQuickPlayRoom) {
      localStorage.removeItem(QUICK_PLAY_ROOM_ID_KEY);
    }
    return (
      <GameScreen
        gameState={gameState}
        movesHistory={movesHistory}
        playerColor={userColor}
        onMove={sendMove}
        currentMove={lastMove}
        timer={timer}
        onSendCursorPosition={sendCursorPosition}
        onSendResignation={sendResignation}
        onSendGameResult={sendGameResult}
        onSendAIHintRequest={sendAIHintRequest}
        onSendRollbackPlayerMove={sendRollbackPlayerMove}
        aiHintArrow={aiHintArrow}
        resultMessage={resultMessage}
        onSendDrawOffer={sendDrawOffer}
        offeredDraw={offeredDraw}
        drawDeclines={drawDeclines}
        rematch={rematch}
        onClaimAbsence={claimAbsence}
        connectionLost={connectionLost}
        roomId={roomId}
      />
    );
  }

  if (isQuickPlayRoom && userName) {
    return (
      <ConnectingToGameOverlay onLeave={() => {
        localStorage.removeItem(QUICK_PLAY_ROOM_ID_KEY);
        localStorage.removeItem("quickPlayProfile");
        localStorage.removeItem("gameData");
        localStorage.removeItem("wsClientId");
      }} />
    );
  }

  return (
    <WaitingScreen
      onLeave={() => {
        disconnect();
        localStorage.removeItem("gameData");
        localStorage.removeItem("wsClientId");
      }}
    />
  );
};

export default AppScreen;
