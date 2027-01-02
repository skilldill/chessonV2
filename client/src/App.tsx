import { FriendsScreen } from "./friends/FriendsScreen";
import { AppUpdate } from "./components/AppUpdate";

import { AppScreen } from "./screens/AppScreen/AppScreen";
import { VerifyEmailScreen } from "./screens/VerifyEmailScreen/VerifyEmailScreen";
import { LoginScreen } from "./screens/LoginScreen/LoginScreen";
import { SignupScreen } from "./screens/SignupScreen/SignupScreen";
import { SignupSuccessScreen } from "./screens/SignupSuccessScreen/SignupSuccessScreen";
import { ProfileScreen } from "./screens/ProfileScreen/ProfileScreen";
import { ForgotPasswordScreen } from "./screens/ForgotPasswordScreen/ForgotPasswordScreen";
import { ResetPasswordScreen } from "./screens/ResetPasswordScreen/ResetPasswordScreen";
import { CreateRoomScreen } from "./screens/CreateRoomScreen/CreateRoomScreen";
import { QuickPlayWaitingScreen } from "./screens/QuickPlayWaitingScreen/QuickPlayWaitingScreen";
import { HomeRedirect } from "./components/HomeRedirect/HomeRedirect";
import { MainAuthGuard } from "./components/HomeRedirect/MainAuthGuard";
import { BrowserRouter as Router, Switch, Route, Redirect, useLocation } from "react-router-dom";
import 'react-chessboard-ui/dist/index.css';

import { useRestoreGame } from "./hooks/useRestoreGame";
import { useUserAppearancePreload, ProfileContext } from "./hooks/useUserAppearancePreload";
import { CreateCustomFenRoomScreen } from "./screens/CreateCustomFenRoomScreen/CreateCustomFenRoomScreen";
import { CreateTournamentScreen, TournamentRoomScreen } from "./screens/TournamentScreen/TournamentScreen";
import { GameAnalysisScreen } from "./screens/GameAnalysisScreen/GameAnalysisScreen";
import { AppTopBar } from "./components/AppTopBar/AppTopBar";
import { Snowfall } from "./components/Snowfall/Snowfall";
import { PuzzleListScreen } from "./screens/PuzzleListScreen/PuzzleListScreen";
import { ChallengeScreen, TimedPuzzleScreen } from "./screens/TimedPuzzleScreen/TimedPuzzleScreen";
import { PuzzleScreen } from "./screens/PuzzleScreen/PuzzleScreen";
import "./styles/winter.css";

function AppRoutes() {
  useRestoreGame();
  const location = useLocation();
  const hideAppTopBar = location.pathname === "/quick-play" || location.pathname.startsWith("/game/") || location.pathname.startsWith("/puzzles/") || location.pathname.startsWith("/challenge/");

  return (
    <>
      {!hideAppTopBar && <AppTopBar />}
      <Switch>
        <Route exact path="/" component={HomeRedirect} />
        <Route exact path="/main" component={MainAuthGuard} />
        <Route exact path="/quick-play" component={QuickPlayWaitingScreen} />
        <Route exact path="/create-room" component={CreateRoomScreen} />
        <Route exact path="/tournaments/new" component={CreateTournamentScreen} />
        <Route exact path="/tournaments/:tournamentId" component={TournamentRoomScreen} />
        <Route path="/game/:roomId" component={AppScreen} />
        <Route exact path="/analyze/:gameId" component={GameAnalysisScreen} />
        <Route exact path="/puzzles" component={PuzzleListScreen} />
        <Route exact path="/challenge/:challengeId" component={ChallengeScreen} />
        <Route exact path="/puzzles/timed/:seconds" component={TimedPuzzleScreen} />
        <Route exact path="/puzzles/:puzzleId" component={PuzzleScreen} />
        <Route
          exact
          path="/analize/:gameId"
          render={({ match }: any) => <Redirect to={`/analyze/${match.params.gameId}`} />}
        />
        <Route exact path="/custom/room" component={CreateCustomFenRoomScreen} />
        <Route exact path="/verify-email" component={VerifyEmailScreen} />
        <Route exact path="/login" component={LoginScreen} />
        <Route exact path="/signup" component={SignupScreen} />
        <Route exact path="/signup-success" component={SignupSuccessScreen} />
        <Route exact path="/forgot-password" component={ForgotPasswordScreen} />
        <Route exact path="/reset-password" component={ResetPasswordScreen} />
        <Route exact path="/friends" component={FriendsScreen} />
        <Route exact path="/profile" component={ProfileScreen} />
      </Switch>
      <AppUpdate />
    </>
  );
}

function App() {
  // Предзагрузка темы доски в localStorage при заходе в приложение
  const profile = useUserAppearancePreload();

  return (
    <Router>
      <ProfileContext.Provider value={profile}>
      <AppRoutes />
      <Snowfall />
      </ProfileContext.Provider>
    </Router>
  );
}

export default App
