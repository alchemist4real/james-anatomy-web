import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

/**
 * Mirrors Vercel's /api/repo-cards endpoint during local dev and preview
 * so repo-write passcode (jsr2026) and asset persistence work identically locally.
 */
function localRepoCardsPlugin(): Plugin {
  const simDir = path.resolve('.local-repo-sim');
  const cardsFile = path.join(simDir, 'cards_custom.json');
  const platesDir = path.join(simDir, 'plates');
  const PASSCODE = process.env.ADD_CARD_PASSCODE || 'jsr2026';

  const ensureSim = () => {
    fs.mkdirSync(platesDir, { recursive: true });
    if (!fs.existsSync(cardsFile)) fs.writeFileSync(cardsFile, '[]', 'utf8');
  };

  const attachMiddleware = (middlewares: { use: (route: string, fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use('/api/repo-cards', async (req, res) => {
      ensureSim();
      const method = (req.method || 'GET').toUpperCase();
      const url = new URL(req.url || '/', 'http://localhost');

      if (method === 'GET') {
        const asset = url.searchParams.get('asset');
        if (asset) {
          const safe = asset.replace(/[^A-Za-z0-9_.-]/g, '');
          const fp = path.join(platesDir, safe);
          if (!fs.existsSync(fp)) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Not found' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'image/webp');
          res.end(fs.readFileSync(fp));
          return;
        }
        const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ cards, repo: 'local-sim' }));
        return;
      }

      const chunks: Buffer[] = [];
      await new Promise<void>((resolve) => {
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => resolve());
      });
      const bodyRaw = Buffer.concat(chunks).toString('utf8');
      const body = bodyRaw ? (JSON.parse(bodyRaw) as Record<string, unknown>) : {};
      const pass =
        (typeof req.headers['x-card-passcode'] === 'string' ? req.headers['x-card-passcode'] : '') ||
        (typeof body.passcode === 'string' ? body.passcode : '');

      if (pass !== PASSCODE) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid passcode' }));
        return;
      }

      if (body.action === 'verify') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8')) as Array<Record<string, unknown>>;

      if (method === 'POST') {
        const card = body.card as Record<string, unknown>;
        const uploads = Array.isArray(body.uploads)
          ? (body.uploads as Array<{ filename: string; base64: string }>)
          : [];
        for (const up of uploads) {
          const safe = up.filename.replace(/[^A-Za-z0-9_.-]/g, '');
          const b64 = up.base64.replace(/^data:[^;]+;base64,/, '');
          fs.writeFileSync(path.join(platesDir, safe), Buffer.from(b64, 'base64'));
        }
        const uploadedNames = new Set(uploads.map((u) => u.filename.replace(/[^A-Za-z0-9_.-]/g, '')));
        const front = card.front as { images?: Array<Record<string, unknown>> } | undefined;
        if (front && Array.isArray(front.images)) {
          front.images = front.images.map((im) => {
            const fn = String(im.filename || '').replace(/[^A-Za-z0-9_.-]/g, '');
            if (uploadedNames.has(fn) || im.storageType === 'blob') {
              return {
                ...im,
                storageType: 'static_path',
                staticPath: `/api/repo-cards?asset=${encodeURIComponent(fn)}`,
              };
            }
            return im;
          });
        }
        const idx = cards.findIndex((c) => c.id === card.id);
        if (idx >= 0) cards[idx] = card;
        else cards.push(card);
        fs.writeFileSync(cardsFile, JSON.stringify(cards, null, 2), 'utf8');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, card }));
        return;
      }

      if (method === 'DELETE') {
        const cardId = typeof body.cardId === 'string' ? body.cardId : url.searchParams.get('cardId');
        const next = cards.filter((c) => c.id !== cardId);
        fs.writeFileSync(cardsFile, JSON.stringify(next, null, 2), 'utf8');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, cardId }));
        return;
      }

      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method not allowed' }));
    });
  };

  return {
    name: 'local-repo-cards',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [localRepoCardsPlugin()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('jszip') || id.includes('sql.js')) {
            return 'anki-export';
          }
          if (id.includes('qrcode') || id.includes('jsqr')) {
            return 'qr-sync';
          }
          return undefined;
        },
      },
    },
  },
});
