import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

// Placeholder shell so the server has a build to serve. The real client is phase 6.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main className="p-6 text-lg">Krikbuzz Live</main>
  </StrictMode>,
);
