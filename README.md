# JAMES'S ANATOMY FLASH CARD

Offline-first anatomy flashcard & active-recall PWA combining **Netter's Anatomy Flash Cards (4th Ed)**, **Terminologia Anatomica 2nd Ed (2019 / TA2)**, and **Dafstruk FK Unsoed (Blok 1.2–3.1)**, powered by **Leitner 3-Box** spaced repetition and live cross-device account sync.

## Live Production
- **Web App**: https://james-anatomy-web.vercel.app

## Key Features
- **Modular Editorial Architecture**: Vite + Vanilla TypeScript + Native CSS with 5 customizable color palettes (`Crimson`, `Obsidian`, `Navy`, `Forest`, `Editorial Light`), 4 font families (`Sans`, `Serif`, `Mono`, `Rounded`), and anti-overflow text scaling (`Compact` to `XL`).
- **Flat Swiss Catalog (Shelf & 1:1 Grid Views)**:
  - Dual-axis switcher: **Topography** (7 Netter Sections) & **Unsoed Bloks** (7 Bloks: `1.2`, `1.3`, `1.4`, `2.1`, `2.2`, `2.3`, `3.1`).
  - Toggle between flat grounded book spines and `1:1` topic-tinted specimen tiles with anatomical SVG glyphs.
  - Zero-scroll single-viewport desktop layout and clean 2-row stacked mobile layout.
- **Instant Realtime Search**: Pre-indexed, diacritic-insensitive multi-token search across TA2 Latin, Netter English, numbered labels, and Dafstruk structures—with live quick-jump popover.
- **100dvh Study Stage**:
  - Two card flip layouts: **Side-by-Side** split view or **Single-Side** physical flashcard flip with plate peek.
  - Scroll & 2-finger pinch zoom (`1x–4x`), drag-to-pan, `< 5px` tap-to-flip guard, TA2 numbered labels, muscle attributes, Netter clinical notes, and Dafstruk links.
- **Leitner 3-Box, Full CRUD & Undo**:
  - **Box 1 (`Again` / Unseen)**: `+1d` logical day (`04:00` local cutoff) + in-session re-queue.
  - **Box 2 (`Partial`)**: `+3d` review interval.
  - **Box 3 (`Mastered`)**: `+7d` / `+14d` streak-based interval.
  - Manual box switching, LIFO `UndoStack` (`B`), create/edit/delete cards with WebP compression, and `Reset Progress` with automatic `pre_reset_backup`.
- **Modular Account System & Live Realtime Sync**:
  - Generate a unique `JSA-XXXX-XXXX-XXXX` credential stored as a single modular JSON file per user (`users/<uid>.json`) in a private GitHub repository.
  - Automatic daily study-time & review telemetry, private user cards, and **WhatsApp-Web style QR login/export** (`?login=...` + live camera `jsQR` scanner).
  - Entering the admin passcode elevates the account to `admin` and unlocks the **Admin Analytics Dashboard** (per-user study hours, daily breakdown, and Leitner mastery distribution).
- **Dafstruk Syllabus Explorer**: Cross-Blok glossary mapped to TA2 2019 with instant search, Netter plate linking, and 1-click promotion of `Dafstruk Only` items into active-recall cards.
- **Native Anki Export**: Lazy-loaded `.apkg` (`sql.js` WASM + `JSZip`), `.tsv`, and Media `.zip` exports by Active Filter, Leitner Box, Book Section/Subtopic, Blok, or Sub-Blok/Lab.
- **Interactive Guided Tour**: Powered by `driver.js`, automatically greets first-time users and can be replayed anytime from the **More (`•••`)** menu.

## Repository Structure
```text
james-anatomy-web/
├── api/
│   ├── account.ts          # Serverless account, live sync, & admin analytics API
│   └── repo-cards.ts       # Serverless shared custom card & WebP plate storage API
├── public/
│   ├── assets/data/        # taxonomy.json, cards_base.json, dafstruk.json, mounts.json
│   └── favicon.svg         # Modular Letter J SVG mark
├── src/
│   ├── core/               # Account client, preferences, Leitner, search filter, asset resolver, DB
│   ├── exporters/          # .apkg (sql.js + JSZip) and .tsv exporters
│   ├── styles/             # tokens.css, shelf.css, study.css
│   └── ui/                 # Catalog, StudyStage, Modals, Account, Preferences, Admin, GuidedTour
└── vite.config.ts          # Local dev/preview middleware mirroring /api/account & /api/repo-cards
```

## Development & Deployment
```bash
npm install
npm run dev           # Local dev server (with local /api/* simulation)
npm run build         # TypeScript check + production build
npm run build:mounted # Lightweight mounted production build
```
For GitHub multi-repo asset mounting and Vercel environment variables (`GITHUB_TOKEN`, `GITHUB_STORAGE_REPO`, `GITHUB_ACCOUNTS_REPO`, `ADD_CARD_PASSCODE`), see [DEPLOY_GITHUB_VERCEL.md](./DEPLOY_GITHUB_VERCEL.md).

## Credits
- **Vision**: James
- **Architecture & Engineering**: alchemist4real
