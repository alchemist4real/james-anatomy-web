# JAMES'S ANATOMY FLASH CARD

Aplikasi web statis (Offline-First PWA) untuk belajar anatomi makroskopik kedokteran berbasis **Active Recall** & **Leitner 3-Box**, memadukan **Netter's Anatomy Flash Cards (4th Ed)** × **Terminologia Anatomica 2nd Ed (2019 / TA2)** × **Dafstruk FK Unsoed (Blok 1.2–3.1)**.

## Fitur Utama
- **Zero-Framework Core**: Vite + Vanilla TypeScript + Native CSS (`#B40023` × `#FCF0D6`, Helvetica Only).
- **Katalog Punggung Buku Vertikal**: Switcher 2 sumbu (*Topografi Head-to-Toe* 7 Section × *Sistem Blok FK Unsoed* 8 Blok tanpa 2.4), multi-seleksi buku, progres 3-warna, mode kompak mobile.
- **Stage Belajar `100dvh`**: Zoom/Pan `1x–4x`, klik `< 5px` untuk flip, split-view sisi BACK, badge nomor TA2 2019, atribut otot & catatan klinis verbatim Netter, serta panel **Dafstruk Terkait**.
- **Integrasi Pelengkap Dafstruk ↔ Netter**: Penjelajah Dafstruk (`DAFSTRUK_ONLY` vs `BOTH`) untuk menjembatani struktur yang hanya ada di Dafstruk ke kartu recall TA2 maupun lompat langsung ke plat Netter terkait.
- **Leitner 3-Box & Undo**: `Belum` (re-queue), `Setengah`, `Hafal`, batas hari logis `04:00`, pindah box manual, LIFO `UndoStack` (`B`), dan `Reset Progress` dengan `pre_reset_backup`.
- **Ekspor Native Anki `.apkg` & `.tsv`**: *Lazy-loaded* `sql.js` (WASM) + `JSZip`, GUID deterministik, gambar tertanam langsung.
- **Multi-Repo Mounting (< 500 File/Repo GitHub & Vercel Ready)**: Lihat [DEPLOY_GITHUB_VERCEL.md](./DEPLOY_GITHUB_VERCEL.md).

## Kredit
- **Ide**: James
- **Developer**: alchemist4real

## Skrip Pengembangan
```bash
npm install
npm run dev          # Jalankan dev server lokal (memakai public/assets/plates/)
npm run build        # Typecheck + build produksi
npm run build:mounted # Build produksi tanpa menyalin plates lokal (mode CDN mount)
```
