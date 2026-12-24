import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { watchForInstall } from './lib/installs';
import { connectPhone } from './lib/phone';
import { keepOffline } from './lib/updates';
import './styles.css';

connectPhone();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter useTransitions={false}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

if (import.meta.env.PROD) keepOffline();
watchForInstall();
