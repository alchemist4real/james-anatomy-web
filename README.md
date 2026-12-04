# JAMES'S ANATOMY FLASH CARD

Offline-first static PWA for gross anatomy active recall and **Leitner 3-Box** spaced repetition, integrating **Netter's Anatomy Flash Cards (4th Ed)** × **Terminologia Anatomica 2nd Ed (2019 / TA2)** × **Dafstruk FK Unsoed (Blok 1.2–3.1)**.

## Key Features
- **Zero-Framework Core**: Vite + Vanilla TypeScript + Native CSS (`#B40023` × `#FCF0D6`, Helvetica Only).
- **Editorial Bookshelf Catalog**: Dual-axis switcher (*Topography 7 Sections* × *FK Unsoed 8 Bloks excl. 2.4*), multi-book selection, 3-color progress bars, and compact mobile grid view.
- **100dvh Study Stage**: Scroll & 2-finger pinch zoom (`1x–4x`), drag-to-pan, `< 5px` tap-to-flip guard, split-view back layout + mobile plate peek, TA2 numbered labels, muscle attributes, Netter clinical notes, and Dafstruk links.
- **Dafstruk Syllabus Explorer**: Filter by Blok / Lab / Coverage (`Dafstruk Only` vs `Netter + Dafstruk`), jump to Netter plates, or promote `Dafstruk Only` items into active-recall TA2 cards.
- **Leitner 3-Box, Full CRUD & Undo**: `Again` (re-queue), `Partial`, `Mastered`, `04:00` logical day cutoff, manual box switch, LIFO `UndoStack` (`B`), create/edit/delete cards with WebP compression, and `Reset Progress` with `pre_reset_backup`.
- **Cross-Device QR Progress Sync**: Lazy-loaded QR generator & live in-web camera scanner (`BarcodeDetector` + `jsQR` + QR image upload + paste code) with deflate compression and chunked multi-QR support.
- **Native Anki Export**: Lazy-loaded `.apkg` (`sql.js` WASM + `JSZip`) & `.tsv` + Media `.zip` exports by Active Filter, Leitner Box, Book Section/Subtopic, Blok, or Sub-Blok/Lab.
- **Multi-Repo Asset Mounting (< 500 files/repo & < 50 MB CDN)**: See [DEPLOY_GITHUB_VERCEL.md](./DEPLOY_GITHUB_VERCEL.md).

## Scripts
```bash
npm install
npm run dev           # Local dev server
npm run build         # Typecheck + production build
npm run build:mounted # Lightweight mounted production build
```

## Credits
- **Idea**: James
- **Developer**: alchemist4real
