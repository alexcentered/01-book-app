import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/600.css';
import '@fontsource/nunito-sans/400.css';
import '@fontsource/nunito-sans/600.css';
import '@fontsource/nunito-sans/700.css';
import './index.css';
import App from './App';
import { loadBundledCatalog } from './db/catalog';
import { backfillPreorderShelves } from './db/preorderShelves';
import { refreshSeedEvents, seedIfEmpty } from './db/seed';

// Ask the browser to keep her library even under storage pressure (Safari honors this for home-screen apps).
navigator.storage?.persist?.().catch(() => {});
seedIfEmpty()
  .then(refreshSeedEvents)
  .then(() => loadBundledCatalog())
  .catch(console.error)
  // Separate from the catalog, so an offline first launch still catches up her pre-order shelves.
  .then(() => backfillPreorderShelves())
  .catch(console.error);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
