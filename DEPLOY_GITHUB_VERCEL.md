# Panduan Deploy GitHub + Vercel (Multi-Repo Mounting < 500 File/Repo & < 50 MB CDN)

Arsitektur aset **JAMES'S ANATOMY FLASH CARD** memisahkan aplikasi utama dari 324 plat WebP (85,04 MB) ke dalam 5 repositori terpisah agar setiap repo **jauh di bawah batas 500 file/repo GitHub** dan setiap shard aset **di bawah batas 50 MB jsDelivr CDN**:

| Repositori | Isi | Jumlah File | Ukuran |
|---|---|---:|---:|
| `james-anatomy-web` | Aplikasi Vite + TypeScript + `cards.json` + `dafstruk.json` + `taxonomy.json` + WASM | ~42 file | ~2,6 MB |
| `james-anatomy-plates-mount-1` | Plat SEC 01–02 (`asset-mounts/plates-mount-1/`) | 106 file | 16,73 MB |
| `james-anatomy-plates-mount-2` | Plat SEC 03–05 (`asset-mounts/plates-mount-2/`) | 82 file | 14,14 MB |
| `james-anatomy-plates-mount-3` | Plat SEC 06 (`asset-mounts/plates-mount-3/`) | 67 file | 26,65 MB |
| `james-anatomy-plates-mount-4` | Plat SEC 07 (`asset-mounts/plates-mount-4/`) | 73 file | 27,52 MB |

## Langkah Setup Multi-Repo Mounting
1. Push 4 repo aset plat ke GitHub (`james-anatomy-plates-mount-1` s.d. `-4`).
2. Jalankan `node scripts/configure_mounts.mjs <USERNAME> main` untuk mengatur `public/assets/mounts.json` ke `"mode": "mounted-cdn"`.
3. Push `james-anatomy-web` ke GitHub (`.gitignore` otomatis mengabaikan `public/assets/plates/`) lalu hubungkan/deploy ke Vercel (`.vercelignore` juga mengabaikan `public/assets/plates/`).

## Kredit
- **Ide**: James
- **Developer**: alchemist4real
