import { useHistory } from "react-router-dom";

export const useQuickPlayEntry = () => {
  const history = useHistory();
  const openQuickPlay = () => {
    localStorage.removeItem("gameData");
    localStorage.removeItem("wsClientId");
    localStorage.removeItem("quickPlayRoomId");
    localStorage.removeItem("quickPlayGuestNickname");
    sessionStorage.removeItem("quickPlayAttempt");
    history.push("/quick-play?timeMinutes=10&incrementSeconds=0");
  };

  return { quickPlayLabel: "10 min + 0 sec", openQuickPlay };
};
