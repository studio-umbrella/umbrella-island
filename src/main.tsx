import React from 'react';
import ReactDOM from 'react-dom/client';
import { initTauriBridgeIfPresent } from './utils/tauriBridge';
import { App } from './App';
import './styles/island.css';

initTauriBridgeIfPresent();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
