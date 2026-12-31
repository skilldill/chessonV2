import { createRoot } from 'react-dom/client';
import App from './App';
import { InstallProvider } from './components/InstallApp';
import './styles/index.css';
import './i18n';

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(<InstallProvider><App /></InstallProvider>);
