import { createBrowserRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { usePageAnalytics } from './hooks/usePageAnalytics'
import { HomeScreen } from './screens/HomeScreen'
import { GameScreen } from './screens/GameScreen'
import { EntryScreen } from './screens/EntryScreen'
import './App.css'
import { Snowfall } from './components/Snowfall/Snowfall'

function GameRoute() { const { roomId } = useParams(); return <GameScreen key={roomId} /> }
function AnalyticsLayout() { usePageAnalytics(); return <Outlet /> }
const router = createBrowserRouter([
  { element: <AnalyticsLayout />, children: [
  { path: '/', element: <HomeScreen /> },
  { path: '/main', element: <HomeScreen /> },
  { path: '/create-room', element: <EntryScreen /> },
  { path: '/game/:roomId', element: <GameRoute /> },
  { path: '*', element: <HomeScreen /> },
  ] },
])
export default function App() { 
  return (
    <>
      <Snowfall />
      <RouterProvider router={router} />
    </>
  ) 
}
