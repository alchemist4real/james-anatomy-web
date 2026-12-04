# GitHub + Vercel Deployment Guide (Multi-Repo Mounting < 500 Files/Repo & < 50 MB CDN)

**JAMES'S ANATOMY FLASH CARD** splits the core web app from the 324 WebP plates (85.04 MB) across 5 independent repositories so every GitHub repo stays **well below the 500-file repo limit** and every CDN mount stays **under jsDelivr's 50 MB limit**:

| Repository | Contents | File Count | Size |
|---|---|---:|---:|
| `james-anatomy-web` | Vite + TypeScript app + `cards.json` + `dafstruk.json` + `taxonomy.json` + WASM | ~44 files | ~2.7 MB |
| `james-anatomy-plates-mount-1` | SEC 01–02 WebP plates (`asset-mounts/plates-mount-1/`) | 106 files | 16.73 MB |
| `james-anatomy-plates-mount-2` | SEC 03–05 WebP plates (`asset-mounts/plates-mount-2/`) | 82 files | 14.14 MB |
| `james-anatomy-plates-mount-3` | SEC 06 WebP plates (`asset-mounts/plates-mount-3/`) | 67 files | 26.65 MB |
| `james-anatomy-plates-mount-4` | SEC 07 WebP plates (`asset-mounts/plates-mount-4/`) | 73 files | 27.52 MB |

## Setup Steps
1. Push the 4 plate mount repositories (`james-anatomy-plates-mount-1` through `-4`) to GitHub.
2. Run `node scripts/configure_mounts.mjs <GITHUB_USERNAME> main` to set `public/assets/mounts.json` to `"mode": "mounted-cdn"`.
3. Push `james-anatomy-web` to GitHub (`.gitignore` excludes `public/assets/plates/`) and deploy to Vercel (`.vercelignore` excludes `public/assets/plates/`).

## Credits
- **Idea**: James
- **Developer**: alchemist4real
