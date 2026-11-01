import { useLocation } from 'react-router-dom';
import { isFriendGameEntry } from '../../utils/friendGameEntry';
import { isBotGameEntry } from '../../utils/botGameEntry';
import { GameEntryScreen } from '../GameEntryScreen/GameEntryScreen';
import HomeScreen from '../HomeScreen/HomeScreen';

const CreateRoomEntry = () => {
  const location = useLocation();
  if (isBotGameEntry(location.search)) return <GameEntryScreen key="bot" mode="bot" />;
  return isFriendGameEntry(location.search) ? <GameEntryScreen key="friend" /> : <HomeScreen />;
};

export default CreateRoomEntry;
