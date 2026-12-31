import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/style.css';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app root element — see index.html.');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
