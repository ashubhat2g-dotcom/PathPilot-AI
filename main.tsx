import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './file';
import './styles.css';

declare global {
  interface Window {
    __PATHPILOT_SUPABASE__?: { url?: string; anonKey?: string };
  }
}

// These are public browser values. Private keys belong in Supabase function secrets.
window.__PATHPILOT_SUPABASE__ = {
  url: import.meta.env.VITE_SUPABASE_URL || window.__PATHPILOT_SUPABASE__?.url,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || window.__PATHPILOT_SUPABASE__?.anonKey,
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
