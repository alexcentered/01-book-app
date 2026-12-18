# Dog-Ear

A cozy, offline-first reading app for one very serious reader. It installs on an iPhone home screen as a web app (PWA). No account, no App Store, no tracking.

It brings together what the popular book apps do (Goodreads, StoryGraph, Fable, Bookly) and links the parts they leave separate: **books ↔ authors ↔ events ↔ her own copies, formats, sessions and pre-orders**.

| | |
|---|---|
| ![Book](screenshots/book-detail-light.png) | ![Event](screenshots/event-detail-light.png) |
| ![Home (dark)](screenshots/home-dark.png) | ![Connections](screenshots/map-light.png) |

## Features

- **Library**: shelves (Reading, Up next, TBR, Undecided with notes, Paused, Read, DNF), custom tags, tropes, moods, content warnings, grid or list, filters for owned / not owned / borrowed / pre-ordered, format, source and spice.
- **Add books** by search (Google Books + Open Library), **ISBN barcode scan**, or manual entry, including upcoming releases.
- **Covers**: automatic, or pick another edition, paste a link, or take a photo of her own copy.
- **Copies**: paperback, hardcover, ebook and audiobook, from her home library, a public library, Libby, Hoopla, Kindle, Kindle Unlimited, Apple Books, Kobo, Audible, Spotify, Libro.fm, Everand and more. Also tracks signed copies, special editions (sprayed edges), shelf location and loan due dates.
- **Reading sessions**: a timer with start/stop, or logged after the fact, and every field is editable later. Each session is **paper, digital, audio or immersive (audio + text)**, and progress, time and pages are broken down per mode.
- **Reads**: re-reads, quarter-star ratings, a 0–5 spice rating, reviews, and quotes and notes.
- **Pre-orders**: who, where, when, price, edition, signed or personalized, order number, status, and pickup at an event. Release countdowns appear on Home.
- **Authors**: follow, links, notes, and books grouped by *pre-ordered / reading / read / own-not-read / want / don't own*. Duplicate authors can be merged.
- **Events**: full create/edit/delete, a TBD-date state, status (interested, going, attended), the author lineup, and **books to bring or buy**, which automatically suggests books she owns by the lineup authors. Also a month calendar, `.ics` export to her calendar, `.ics` import, and paste-a-link capture.
- **Stats and recap**: a yearly goal, reading streak, time per reading mode, books per month, ratings, formats, sources, top authors, tropes and moods, plus a shareable year recap.
- **Connections map**: a force graph of books, authors and events.
- **Import**: Goodreads CSV, StoryGraph CSV, Libby timeline (CSV or JSON), Dog-Ear backups, or any CSV through a column mapper (Hardcover, Fable, Bookly, Libib, spreadsheets). A merge preview shows new, updated and conflicting books before anything is written, and the last import can be undone.
- **Export**: a full backup (JSON, including custom covers), Goodreads-format CSV (importable by StoryGraph, Hardcover, Fable and others), StoryGraph-format CSV, and events as `.ics`.
- Auto light/dark theme, works offline, and data stays on the device.

### Events and Beventi

Beventi's Terms of Service (§13) prohibit scraping and automated extraction, so Dog-Ear does **not** pull data from Beventi. Instead she pastes an event link (the name is pre-filled and the link saved, with no fetch), imports an `.ics` file she downloaded herself, or adds the event by hand. The four starter events are seeded with **TBD / unverified** dates for her to update.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share** → **Add to Home Screen**.
3. Launch it from the home screen. It runs full-screen and offline, and iOS won't clear its storage.

Back up now and then: **Me → Import & export → Save full backup**, and save the file to Files or iCloud Drive.

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (importers, merge/undo, exports, progress math, ICS)
npm run build && npm run e2e   # iPhone-profile end-to-end tests
```

Stack: Vite, React, TypeScript, Tailwind, Dexie (IndexedDB), vite-plugin-pwa, PapaParse, ZXing, d3-force, date-fns.

Deploys to GitHub Pages on every push to `main` (`.github/workflows/deploy.yml`). In the repo settings, set **Settings → Pages → Source** to **GitHub Actions**.
