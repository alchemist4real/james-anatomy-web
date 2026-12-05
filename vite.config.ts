import { createHash, randomBytes } from 'node:crypto';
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

type IoRevealMode = 'hide_all_guess_one' | 'hide_one_guess_one';

interface LocalPreferences {
  palette: 'crimson' | 'obsidian' | 'navy' | 'forest' | 'editorial_light';
  fontFamily: 'sans' | 'serif' | 'mono' | 'rounded';
  fontScale: 'compact' | 'normal' | 'large' | 'xlarge';
  flipMode: 'side-by-side' | 'single-side';
  studyMode?: 'image_occlusion' | 'basic';
  ioRevealMode?: IoRevealMode;
}

interface LocalDailyActivity {
  studySeconds: number;
  cardsReviewed: number;
  masteredCount: number;
  partialCount: number;
  againCount: number;
}

interface LocalLeitnerState {
  box: 1 | 2 | 3;
  nextReviewAt: number;
  lastReviewedAt: number | null;
  streak: number;
  lapses: number;
  totalReviews: number;
  easeFactor?: number;
  intervalDays?: number;
}

interface LocalPrivateCard {
  id: string;
  deletedAt: number | null;
  updatedAt: number;
  [key: string]: unknown;
}

interface LocalUserAccount {
  uid: string;
  credentialCode: string;
  username: string;
  role: 'user' | 'admin';
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  preferences: LocalPreferences;
  dailyActivity: Record<string, LocalDailyActivity>;
  progress: Record<string, LocalLeitnerState>;
  privateCards: LocalPrivateCard[];
  deletedBuiltInIds?: string[];
}

/**
 * Mirrors Vercel's /api/account endpoint during local dev and preview
 * under .local-accounts-sim/users/<uid>.json.
 */
function localAccountsPlugin(): Plugin {
  const simUsersDir = path.resolve('.local-accounts-sim', 'users');
  const PASSCODE = (process.env.ADD_CARD_PASSCODE || 'jsr2026').trim();
  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const DEFAULT_PREFS: LocalPreferences = {
    palette: 'crimson',
    fontFamily: 'sans',
    fontScale: 'normal',
    flipMode: 'side-by-side',
    studyMode: 'image_occlusion',
    ioRevealMode: 'hide_all_guess_one',
  };
  const PALETTES = new Set<LocalPreferences['palette']>(['crimson', 'obsidian', 'navy', 'forest', 'editorial_light']);
  const FONT_FAMILIES = new Set<LocalPreferences['fontFamily']>(['sans', 'serif', 'mono', 'rounded']);
  const FONT_SCALES = new Set<LocalPreferences['fontScale']>(['compact', 'normal', 'large', 'xlarge']);
  const FLIP_MODES = new Set<LocalPreferences['flipMode']>(['side-by-side', 'single-side']);
  const STUDY_MODES = new Set<NonNullable<LocalPreferences['studyMode']>>(['image_occlusion', 'basic']);
  const IO_REVEAL_MODES = new Set<IoRevealMode>(['hide_all_guess_one', 'hide_one_guess_one']);

  const ensureSim = () => {
    fs.mkdirSync(simUsersDir, { recursive: true });
  };

  const sendJson = (res: ServerResponse, status: number, data: unknown) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.end(JSON.stringify(data));
  };

  const normalizeCode = (raw: unknown): string =>
    typeof raw === 'string' ? raw.replace(/\s+/g, '').toUpperCase() : '';

  const uidFromCode = (normalizedCode: string): string =>
    `u_${createHash('sha256').update(normalizedCode, 'utf8').digest('hex').slice(0, 16)}`;

  const generateCode = (): string => {
    const bytes = randomBytes(12);
    let chars = '';
    for (let i = 0; i < 12; i += 1) {
      chars += CODE_ALPHABET[bytes[i] & 31];
    }
    return `JSA-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
  };

  const resolveDateKey = (raw: unknown, fallbackTs = Date.now()): string => {
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    }
    return new Date(fallbackTs).toISOString().slice(0, 10);
  };

  const clampNonNegInt = (raw: unknown, max: number): number => {
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(max, Math.round(num));
  };

  const sanitizeLeitner = (raw: unknown): LocalLeitnerState | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const box: 1 | 2 | 3 = obj.box === 1 || obj.box === 2 || obj.box === 3 ? obj.box : 1;
    const nextReviewAt =
      typeof obj.nextReviewAt === 'number' && Number.isFinite(obj.nextReviewAt)
        ? obj.nextReviewAt
        : Date.now();
    const lastReviewedAt =
      typeof obj.lastReviewedAt === 'number' && Number.isFinite(obj.lastReviewedAt)
        ? obj.lastReviewedAt
        : null;
    const easeFactor =
      typeof obj.easeFactor === 'number' && Number.isFinite(obj.easeFactor)
        ? Math.min(3.5, Math.max(1.3, +obj.easeFactor.toFixed(2)))
        : undefined;
    const intervalDays =
      typeof obj.intervalDays === 'number' && Number.isFinite(obj.intervalDays) && obj.intervalDays >= 1
        ? Math.min(365, Math.round(obj.intervalDays))
        : undefined;
    return {
      box,
      nextReviewAt,
      lastReviewedAt,
      streak: clampNonNegInt(obj.streak, 100000),
      lapses: clampNonNegInt(obj.lapses, 100000),
      totalReviews: clampNonNegInt(obj.totalReviews, 1000000),
      ...(easeFactor !== undefined ? { easeFactor } : {}),
      ...(intervalDays !== undefined ? { intervalDays } : {}),
    };
  };

  const mergePrefs = (current: LocalPreferences | undefined, patch: unknown): LocalPreferences => {
    const base: LocalPreferences = {
      palette: current && PALETTES.has(current.palette) ? current.palette : DEFAULT_PREFS.palette,
      fontFamily:
        current && FONT_FAMILIES.has(current.fontFamily)
          ? current.fontFamily
          : DEFAULT_PREFS.fontFamily,
      fontScale:
        current && FONT_SCALES.has(current.fontScale) ? current.fontScale : DEFAULT_PREFS.fontScale,
      flipMode:
        current && FLIP_MODES.has(current.flipMode) ? current.flipMode : DEFAULT_PREFS.flipMode,
      studyMode:
        current?.studyMode && STUDY_MODES.has(current.studyMode)
          ? current.studyMode
          : DEFAULT_PREFS.studyMode,
      ioRevealMode:
        current?.ioRevealMode && IO_REVEAL_MODES.has(current.ioRevealMode)
          ? current.ioRevealMode
          : DEFAULT_PREFS.ioRevealMode,
    };
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
    const p = patch as Record<string, unknown>;
    if (typeof p.palette === 'string' && PALETTES.has(p.palette as LocalPreferences['palette'])) {
      base.palette = p.palette as LocalPreferences['palette'];
    }
    if (
      typeof p.fontFamily === 'string' &&
      FONT_FAMILIES.has(p.fontFamily as LocalPreferences['fontFamily'])
    ) {
      base.fontFamily = p.fontFamily as LocalPreferences['fontFamily'];
    }
    if (
      typeof p.fontScale === 'string' &&
      FONT_SCALES.has(p.fontScale as LocalPreferences['fontScale'])
    ) {
      base.fontScale = p.fontScale as LocalPreferences['fontScale'];
    }
    if (typeof p.flipMode === 'string' && FLIP_MODES.has(p.flipMode as LocalPreferences['flipMode'])) {
      base.flipMode = p.flipMode as LocalPreferences['flipMode'];
    }
    if (
      typeof p.studyMode === 'string' &&
      STUDY_MODES.has(p.studyMode as NonNullable<LocalPreferences['studyMode']>)
    ) {
      base.studyMode = p.studyMode as NonNullable<LocalPreferences['studyMode']>;
    }
    if (
      typeof p.ioRevealMode === 'string' &&
      IO_REVEAL_MODES.has(p.ioRevealMode as IoRevealMode)
    ) {
      base.ioRevealMode = p.ioRevealMode as IoRevealMode;
    }
    return base;
  };

  const readUser = (uid: string): LocalUserAccount | null => {
    const fp = path.join(simUsersDir, `${uid}.json`);
    if (!fs.existsSync(fp)) return null;
    try {
      const txt = fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, '').trim();
      return txt ? (JSON.parse(txt) as LocalUserAccount) : null;
    } catch {
      return null;
    }
  };

  const writeUser = (account: LocalUserAccount) => {
    ensureSim();
    const fp = path.join(simUsersDir, `${account.uid}.json`);
    fs.writeFileSync(fp, JSON.stringify(account, null, 2), 'utf8');
  };

  const readJsonBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => resolve());
      req.on('error', (err) => reject(err));
    });
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  };

  const sanitizeDailyMap = (raw: unknown): Record<string, LocalDailyActivity> => {
    const result: Record<string, LocalDailyActivity> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
    for (const [dateKey, entry] of Object.entries(raw as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue;
      }
      const obj = entry as Record<string, unknown>;
      result[dateKey] = {
        studySeconds: clampNonNegInt(obj.studySeconds, 86400 * 365),
        cardsReviewed: clampNonNegInt(obj.cardsReviewed, 1000000),
        masteredCount: clampNonNegInt(obj.masteredCount, 1000000),
        partialCount: clampNonNegInt(obj.partialCount, 1000000),
        againCount: clampNonNegInt(obj.againCount, 1000000),
      };
    }
    return result;
  };

  const sanitizeProgressMap = (raw: unknown): Record<string, LocalLeitnerState> => {
    const result: Record<string, LocalLeitnerState> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
    for (const [cardId, rawState] of Object.entries(raw as Record<string, unknown>)) {
      const clean = sanitizeLeitner(rawState);
      if (cardId && clean) result[cardId] = clean;
    }
    return result;
  };

  const sanitizeCardArray = (raw: unknown): LocalPrivateCard[] => {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is LocalPrivateCard =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item) && typeof (item as LocalPrivateCard).id === 'string' && (item as LocalPrivateCard).id.trim().length > 0),
    );
  };

  const mergeProgressEntries = (
    target: Record<string, LocalLeitnerState>,
    incomingMap: unknown,
    forceIds: Set<string>,
  ) => {
    if (!incomingMap || typeof incomingMap !== 'object' || Array.isArray(incomingMap)) return;
    for (const [cardId, rawIncoming] of Object.entries(incomingMap as Record<string, unknown>)) {
      if (!cardId) continue;
      const incoming = sanitizeLeitner(rawIncoming);
      if (!incoming) continue;
      const existing = target[cardId];
      const incomingTs = incoming.lastReviewedAt ?? 0;
      const existingTs = existing?.lastReviewedAt ?? -1;
      if (forceIds.has(cardId) || incomingTs >= existingTs) {
        target[cardId] = incoming;
      }
    }
  };

  const upsertPrivateCards = (
    existingCards: LocalPrivateCard[],
    incomingCards: unknown,
  ): LocalPrivateCard[] => {
    if (!Array.isArray(incomingCards) || incomingCards.length === 0) return existingCards;
    const cardMap = new Map<string, LocalPrivateCard>();
    for (const existing of existingCards) {
      if (existing && typeof existing.id === 'string' && existing.id) {
        cardMap.set(existing.id, existing);
      }
    }
    for (const rawCard of incomingCards) {
      if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) continue;
      const candidate = rawCard as LocalPrivateCard;
      if (typeof candidate.id !== 'string' || !candidate.id.trim()) continue;
      const existing = cardMap.get(candidate.id);
      if (!existing || (candidate.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
        cardMap.set(candidate.id, candidate);
      }
    }
    return Array.from(cardMap.values());
  };

  const applySync = (
    account: LocalUserAccount,
    body: Record<string, unknown>,
    now: number,
  ): LocalUserAccount => {
    const dailyActivity: Record<string, LocalDailyActivity> = { ...(account.dailyActivity || {}) };
    const progress: Record<string, LocalLeitnerState> = { ...(account.progress || {}) };
    let privateCards: LocalPrivateCard[] = Array.isArray(account.privateCards)
      ? [...account.privateCards]
      : [];

    if (body.dailyActivity && typeof body.dailyActivity === 'object' && !Array.isArray(body.dailyActivity)) {
      const incomingDaily = sanitizeDailyMap(body.dailyActivity);
      for (const [dateKey, inc] of Object.entries(incomingDaily)) {
        const prev = dailyActivity[dateKey];
        dailyActivity[dateKey] = prev
          ? {
              studySeconds: Math.max(Number(prev.studySeconds) || 0, inc.studySeconds),
              cardsReviewed: Math.max(Number(prev.cardsReviewed) || 0, inc.cardsReviewed),
              masteredCount: Math.max(Number(prev.masteredCount) || 0, inc.masteredCount),
              partialCount: Math.max(Number(prev.partialCount) || 0, inc.partialCount),
              againCount: Math.max(Number(prev.againCount) || 0, inc.againCount),
            }
          : inc;
      }
    }

    const deltaSeconds = clampNonNegInt(body.deltaSeconds, 3600);
    const cardsReviewedDelta = clampNonNegInt(body.cardsReviewedDelta, 100000);
    const masteredDelta = clampNonNegInt(body.masteredDelta, 100000);
    const partialDelta = clampNonNegInt(body.partialDelta, 100000);
    const againDelta = clampNonNegInt(body.againDelta, 100000);
    const hasExplicitDateKey =
      typeof body.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateKey.trim());

    if (
      hasExplicitDateKey ||
      deltaSeconds > 0 ||
      cardsReviewedDelta > 0 ||
      masteredDelta > 0 ||
      partialDelta > 0 ||
      againDelta > 0
    ) {
      const key = resolveDateKey(body.dateKey, now);
      const prev = dailyActivity[key] ?? {
        studySeconds: 0,
        cardsReviewed: 0,
        masteredCount: 0,
        partialCount: 0,
        againCount: 0,
      };
      dailyActivity[key] = {
        studySeconds: (Number(prev.studySeconds) || 0) + deltaSeconds,
        cardsReviewed: (Number(prev.cardsReviewed) || 0) + cardsReviewedDelta,
        masteredCount: (Number(prev.masteredCount) || 0) + masteredDelta,
        partialCount: (Number(prev.partialCount) || 0) + partialDelta,
        againCount: (Number(prev.againCount) || 0) + againDelta,
      };
    }

    const forceIds = new Set<string>(
      Array.isArray(body.forceProgressIds)
        ? body.forceProgressIds.filter((id): id is string => typeof id === 'string')
        : [],
    );

    if (
      body.replacedProgress !== undefined &&
      body.replacedProgress !== null &&
      typeof body.replacedProgress === 'object' &&
      !Array.isArray(body.replacedProgress)
    ) {
      for (const key of Object.keys(progress)) delete progress[key];
      Object.assign(progress, sanitizeProgressMap(body.replacedProgress));
    } else if (body.progress && typeof body.progress === 'object' && !Array.isArray(body.progress)) {
      mergeProgressEntries(progress, body.progress, forceIds);
    }

    mergeProgressEntries(progress, body.progressPatch, forceIds);

    if (Array.isArray(body.privateCards)) {
      privateCards = upsertPrivateCards(privateCards, body.privateCards);
    }
    if (Array.isArray(body.privateCardsPatch)) {
      privateCards = upsertPrivateCards(privateCards, body.privateCardsPatch);
    }

    if (Array.isArray(body.removedPrivateCardIds) && body.removedPrivateCardIds.length > 0) {
      const removedSet = new Set(
        body.removedPrivateCardIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      );
      if (removedSet.size > 0) {
        privateCards = privateCards.filter((card) => !removedSet.has(card.id));
      }
    }

    let username = account.username;
    if (typeof body.username === 'string') {
      const trimmed = body.username.trim();
      if (trimmed.length >= 1 && trimmed.length <= 40) {
        username = trimmed;
      }
    }

    const preferences =
      body.preferences && typeof body.preferences === 'object' && !Array.isArray(body.preferences)
        ? mergePrefs(account.preferences, body.preferences)
        : mergePrefs(account.preferences, null);

    const deletedBuiltInIds = Array.isArray(body.deletedBuiltInIds)
      ? Array.from(
          new Set(
            body.deletedBuiltInIds.filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            ),
          ),
        )
      : Array.isArray(account.deletedBuiltInIds)
        ? [...account.deletedBuiltInIds]
        : [];

    return {
      ...account,
      username,
      preferences,
      dailyActivity,
      progress,
      privateCards,
      deletedBuiltInIds,
      updatedAt: now,
      lastActiveAt: now,
    };
  };

  const buildSummary = (account: LocalUserAccount, todayKey: string) => {
    const dailyActivity = account.dailyActivity || {};
    const progress = account.progress || {};
    let totalStudySeconds = 0;
    let totalReviewedFromDaily = 0;
    for (const day of Object.values(dailyActivity)) {
      if (!day) continue;
      totalStudySeconds += Number(day.studySeconds) || 0;
      totalReviewedFromDaily += Number(day.cardsReviewed) || 0;
    }
    let masteredCount = 0;
    let partialCount = 0;
    let totalReviewedFromProgress = 0;
    for (const st of Object.values(progress)) {
      if (!st) continue;
      if (st.box === 3) masteredCount += 1;
      else if (st.box === 2) partialCount += 1;
      totalReviewedFromProgress += Number(st.totalReviews) || 0;
    }
    const todayEntry = dailyActivity[todayKey];
    const privateCardCount = Array.isArray(account.privateCards)
      ? account.privateCards.filter((card) => card && card.deletedAt == null).length
      : 0;

    return {
      uid: account.uid,
      username: account.username,
      role: account.role === 'admin' ? 'admin' : 'user',
      createdAt: Number(account.createdAt) || 0,
      updatedAt: Number(account.updatedAt) || 0,
      lastActiveAt: Number(account.lastActiveAt) || 0,
      totalStudySeconds,
      todayStudySeconds: Number(todayEntry?.studySeconds) || 0,
      todayReviewed: Number(todayEntry?.cardsReviewed) || 0,
      totalReviewed: Math.max(totalReviewedFromDaily, totalReviewedFromProgress),
      masteredCount,
      partialCount,
      privateCardCount,
      dailyActivity,
    };
  };

  const handleLocalAdminList = (
    req: IncomingMessage,
    res: ServerResponse,
    rawCodeParam: unknown,
    rawPassParam: unknown,
    rawDateKey: unknown,
  ) => {
    const headerPass =
      typeof req.headers['x-card-passcode'] === 'string' ? req.headers['x-card-passcode'] : '';
    const bodyPass = typeof rawPassParam === 'string' ? rawPassParam : '';
    const hasPasscodeAuth = headerPass === PASSCODE || bodyPass === PASSCODE;
    const adminCode = normalizeCode(rawCodeParam);
    if (!hasPasscodeAuth) {
      if (!adminCode) {
        sendJson(res, 403, { error: 'Admin authorization required' });
        return;
      }
      const adminUser = readUser(uidFromCode(adminCode));
      if (
        !adminUser ||
        normalizeCode(adminUser.credentialCode) !== adminCode ||
        adminUser.role !== 'admin'
      ) {
        sendJson(res, 403, { error: 'Admin authorization required' });
        return;
      }
    }

    const todayKey = resolveDateKey(rawDateKey);
    const files = fs
      .readdirSync(simUsersDir)
      .filter((name) => name !== '.gitkeep' && name.endsWith('.json'));
    const users = files
      .map((name) => {
        try {
          const raw = fs
            .readFileSync(path.join(simUsersDir, name), 'utf8')
            .replace(/^\uFEFF/, '')
            .trim();
          if (!raw) return null;
          return buildSummary(JSON.parse(raw) as LocalUserAccount, todayKey);
        } catch {
          return null;
        }
      })
      .filter((u): u is ReturnType<typeof buildSummary> => u !== null)
      .sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));

    sendJson(res, 200, { ok: true, users });
  };

  const attachMiddleware = (middlewares: {
    use: (
      route: string,
      fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
    ) => void;
  }) => {
    middlewares.use('/api/account', async (req, res) => {
      ensureSim();
      const method = (req.method || 'GET').toUpperCase();
      const url = new URL(req.url || '/', 'http://localhost');

      if (method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      if (method === 'GET') {
        const action = url.searchParams.get('action');
        if (action === 'admin_list' || action === 'admin_users') {
          handleLocalAdminList(
            req,
            res,
            url.searchParams.get('code') ?? url.searchParams.get('credentialCode'),
            undefined,
            url.searchParams.get('dateKey'),
          );
          return;
        }

        const normalizedCode = normalizeCode(
          url.searchParams.get('code') ?? url.searchParams.get('credentialCode'),
        );
        if (!normalizedCode) {
          sendJson(res, 400, { error: 'Missing code parameter' });
          return;
        }
        const account = readUser(uidFromCode(normalizedCode));
        if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
          sendJson(res, 401, { error: 'Account not found or invalid code' });
          return;
        }
        const sinceRaw = url.searchParams.get('since');
        const sinceNum = sinceRaw !== null && sinceRaw.trim() !== '' ? Number(sinceRaw) : NaN;
        if (Number.isFinite(sinceNum) && sinceNum >= 0 && account.updatedAt <= sinceNum) {
          sendJson(res, 200, { ok: true, unchanged: true, updatedAt: account.updatedAt, serverTime: Date.now() });
          return;
        }
        sendJson(res, 200, { ok: true, account, serverTime: Date.now() });
        return;
      }

      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON payload' });
        return;
      }

      const action = typeof body.action === 'string' ? body.action.trim() : '';

      if (action === 'create') {
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        if (username.length < 1 || username.length > 40) {
          sendJson(res, 400, { error: 'Username must be 1 to 40 characters' });
          return;
        }
        const rawAdminPass = body.adminPasscode;
        const hasAdminPass =
          rawAdminPass !== undefined && rawAdminPass !== null && rawAdminPass !== '';
        let role: 'user' | 'admin' = 'user';
        if (hasAdminPass) {
          if (rawAdminPass !== PASSCODE) {
            sendJson(res, 403, { error: 'Invalid admin passcode' });
            return;
          }
          role = 'admin';
        }
        const credentialCode = generateCode();
        const uid = uidFromCode(credentialCode);
        const now = Date.now();
        const account: LocalUserAccount = {
          uid,
          credentialCode,
          username,
          role,
          createdAt: now,
          updatedAt: now,
          lastActiveAt: now,
          preferences: mergePrefs(DEFAULT_PREFS, body.preferences),
          dailyActivity: sanitizeDailyMap(body.dailyActivity),
          progress: sanitizeProgressMap(body.progress),
          privateCards: sanitizeCardArray(body.privateCards),
          deletedBuiltInIds: Array.isArray(body.deletedBuiltInIds)
            ? Array.from(
                new Set(
                  body.deletedBuiltInIds.filter(
                    (id): id is string => typeof id === 'string' && id.length > 0,
                  ),
                ),
              )
            : [],
        };
        writeUser(account);
        sendJson(res, 200, { ok: true, account });
        return;
      }

      if (action === 'login') {
        const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
        if (!normalizedCode) {
          sendJson(res, 401, { error: 'Invalid credential code' });
          return;
        }
        const account = readUser(uidFromCode(normalizedCode));
        if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
          sendJson(res, 401, { error: 'Invalid credential code' });
          return;
        }
        const updated: LocalUserAccount = {
          ...account,
          lastActiveAt: Date.now(),
        };
        writeUser(updated);
        sendJson(res, 200, { ok: true, account: updated });
        return;
      }

      if (action === 'elevate') {
        const providedPass = body.adminPasscode ?? body.passcode;
        if (providedPass !== PASSCODE) {
          sendJson(res, 403, { error: 'Invalid admin passcode' });
          return;
        }
        const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
        if (!normalizedCode) {
          sendJson(res, 400, { error: 'Missing credential code' });
          return;
        }
        const account = readUser(uidFromCode(normalizedCode));
        if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
          sendJson(res, 401, { error: 'Invalid credential code' });
          return;
        }
        const now = Date.now();
        const updated: LocalUserAccount = {
          ...account,
          role: 'admin',
          updatedAt: now,
          lastActiveAt: now,
        };
        writeUser(updated);
        sendJson(res, 200, { ok: true, account: updated });
        return;
      }

      if (action === 'sync') {
        const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
        if (!normalizedCode) {
          sendJson(res, 400, { error: 'Missing credential code' });
          return;
        }
        const account = readUser(uidFromCode(normalizedCode));
        if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
          sendJson(res, 401, { error: 'Invalid credential code' });
          return;
        }
        const updated = applySync(account, body, Date.now());
        writeUser(updated);
        sendJson(res, 200, { ok: true, account: updated });
        return;
      }

      if (action === 'admin_users' || action === 'admin_list') {
        handleLocalAdminList(
          req,
          res,
          body.code ?? body.credentialCode,
          body.adminPasscode ?? body.passcode,
          body.dateKey,
        );
        return;
      }

      sendJson(res, 400, { error: 'Unsupported action' });
    });
  };

  return {
    name: 'local-accounts',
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
  plugins: [localRepoCardsPlugin(), localAccountsPlugin()],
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
