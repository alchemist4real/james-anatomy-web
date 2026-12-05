interface ApiReq {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?(event: string, cb: (chunk: Buffer) => void): void;
}

interface ApiRes {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(chunk?: string | Buffer): void;
}

interface CustomCardRecord {
  id: string;
  [key: string]: unknown;
}

interface UploadImagePayload {
  filename: string;
  mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  base64: string;
}

const DEFAULT_STORAGE_REPO = 'alchemist4real/james-anatomy-storage';
const DEFAULT_PASSCODE = 'jsr2026';

function sendJson(res: ApiRes, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: ApiReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  if (!req.on) return {};
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    req.on!('data', (c: Buffer) => chunks.push(c));
    req.on!('end', () => resolve());
    req.on!('error', (err: unknown) => reject(err));
  });
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function getEnv(name: string, fallback = ''): string {
  return ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name] || fallback).trim();
}

function getRepoConfig() {
  return {
    token: getEnv('GITHUB_TOKEN'),
    repo: getEnv('GITHUB_STORAGE_REPO', DEFAULT_STORAGE_REPO),
    branch: getEnv('GITHUB_STORAGE_BRANCH', 'main'),
    passcode: getEnv('ADD_CARD_PASSCODE', DEFAULT_PASSCODE),
  };
}

async function ghFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'james-anatomy-web',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (init.body) {
    headers['Content-Type'] = 'application/json';
  }
  return fetch(url, { ...init, headers });
}

async function readCardsFile(repo: string, branch: string, token: string): Promise<{ cards: CustomCardRecord[]; sha: string | null }> {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/cards_custom.json?ref=${encodeURIComponent(branch)}`;
  const res = await ghFetch(apiUrl, token);
  if (res.status === 404) {
    return { cards: [], sha: null };
  }
  if (!res.ok) {
    // Fallback to raw URL for unauthenticated public reads
    const rawRes = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/cards_custom.json`, {
      cache: 'no-store',
    });
    if (rawRes.ok) {
      const txt = (await rawRes.text()).replace(/^\uFEFF/, '').trim() || '[]';
      const parsed = JSON.parse(txt) as CustomCardRecord[];
      return { cards: Array.isArray(parsed) ? parsed : [], sha: null };
    }
    throw new Error(`Failed reading storage repo (${res.status})`);
  }
  const data = (await res.json()) as { content?: string; sha?: string };
  const decoded = data.content
    ? Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8').replace(/^\uFEFF/, '').trim() || '[]'
    : '[]';
  const cards = JSON.parse(decoded) as CustomCardRecord[];
  return { cards: Array.isArray(cards) ? cards : [], sha: data.sha ?? null };
}

async function putRepoFile(
  repo: string,
  branch: string,
  token: string,
  filePath: string,
  base64Content: string,
  message: string,
  sha?: string | null,
): Promise<void> {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  const body: Record<string, unknown> = {
    message,
    content: base64Content,
    branch,
  };
  if (sha) body.sha = sha;
  const res = await ghFetch(apiUrl, token, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errTxt = await res.text();
    throw new Error(`GitHub write failed (${res.status}): ${errTxt.slice(0, 200)}`);
  }
}

export default async function handler(req: ApiReq, res: ApiRes): Promise<void> {
  const { token, repo, branch, passcode } = getRepoConfig();
  const method = (req.method || 'GET').toUpperCase();
  const reqUrl = new URL(req.url || '/api/repo-cards', 'http://localhost');

  if (method === 'GET') {
    const assetName = reqUrl.searchParams.get('asset');
    if (assetName) {
      const safeName = assetName.replace(/[^A-Za-z0-9_.-]/g, '');
      const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/plates/${encodeURIComponent(safeName)}`;
      const upstream = await fetch(rawUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!upstream.ok) {
        sendJson(res, 404, { error: `Asset ${safeName} not found` });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.end(buf);
      return;
    }

    try {
      const { cards } = await readCardsFile(repo, branch, token);
      sendJson(res, 200, { cards, repo });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Storage read failed' });
    }
    return;
  }

  // Verify passcode for write operations
  const body = await readJsonBody(req);
  const headerPass = req.headers['x-card-passcode'];
  const providedPass =
    (typeof headerPass === 'string' ? headerPass : '') ||
    (typeof body.passcode === 'string' ? body.passcode : '');

  if (providedPass !== passcode) {
    sendJson(res, 403, { error: 'Invalid passcode' });
    return;
  }

  if (method === 'HEAD' || body.action === 'verify') {
    sendJson(res, 200, { ok: true, repo });
    return;
  }

  if (!token) {
    sendJson(res, 500, {
      error: 'GITHUB_TOKEN is not configured on the server environment.',
    });
    return;
  }

  try {
    if (method === 'POST') {
      const card = body.card as CustomCardRecord | undefined;
      if (!card || typeof card.id !== 'string') {
        sendJson(res, 400, { error: 'Missing card payload' });
        return;
      }

      const uploads = Array.isArray(body.uploads) ? (body.uploads as UploadImagePayload[]) : [];
      for (const up of uploads) {
        const safeFilename = up.filename.replace(/[^A-Za-z0-9_.-]/g, '');
        const cleanB64 = up.base64.replace(/^data:[^;]+;base64,/, '');
        await putRepoFile(
          repo,
          branch,
          token,
          `plates/${safeFilename}`,
          cleanB64,
          `feat: upload plate ${safeFilename} for ${card.id}`,
        );
      }

      // Rewrite newly uploaded blob images to point to API asset proxy
      const uploadedNames = new Set(uploads.map((u) => u.filename.replace(/[^A-Za-z0-9_.-]/g, '')));
      const frontObj = card.front as { images?: Array<Record<string, unknown>> } | undefined;
      if (frontObj && Array.isArray(frontObj.images)) {
        frontObj.images = frontObj.images.map((im) => {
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

      const { cards, sha } = await readCardsFile(repo, branch, token);
      const idx = cards.findIndex((c) => c.id === card.id);
      if (idx >= 0) cards[idx] = card;
      else cards.push(card);

      const nextB64 = Buffer.from(JSON.stringify(cards, null, 2), 'utf8').toString('base64');
      await putRepoFile(
        repo,
        branch,
        token,
        'cards_custom.json',
        nextB64,
        `feat: upsert card ${card.id} in storage repo`,
        sha,
      );

      sendJson(res, 200, { ok: true, card, totalRepoCards: cards.length });
      return;
    }

    if (method === 'DELETE') {
      const cardId = typeof body.cardId === 'string' ? body.cardId : reqUrl.searchParams.get('cardId');
      if (!cardId) {
        sendJson(res, 400, { error: 'Missing cardId' });
        return;
      }
      const { cards, sha } = await readCardsFile(repo, branch, token);
      const nextCards = cards.filter((c) => c.id !== cardId);
      const nextB64 = Buffer.from(JSON.stringify(nextCards, null, 2), 'utf8').toString('base64');
      await putRepoFile(
        repo,
        branch,
        token,
        'cards_custom.json',
        nextB64,
        `chore: remove card ${cardId} from storage repo`,
        sha,
      );
      sendJson(res, 200, { ok: true, cardId, totalRepoCards: nextCards.length });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Repo write failed' });
  }
}
