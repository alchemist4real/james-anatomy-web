import { createHash, randomBytes } from 'node:crypto';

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

export type MasteryBox = 1 | 2 | 3;
export type UnsoedBlokId =
  | 'blok_1_2'
  | 'blok_1_3'
  | 'blok_1_4'
  | 'blok_2_1'
  | 'blok_2_2'
  | 'blok_2_3'
  | 'blok_3_1';
export type ReviewStatus =
  | 'VERIFIED'
  | 'FLAGGED_AMBIGUOUS'
  | 'FLAGGED_NON_TA2'
  | 'FLAGGED_EPONYM';
export type CoverageStatus =
  | 'BOTH_NETTER_AND_DAFSTRUK'
  | 'NETTER_ONLY'
  | 'DAFSTRUK_ONLY';
export type CardOrigin = 'builtin' | 'custom' | 'private';

export interface CardImageRef {
  assetId: string;
  storageType: 'static_path' | 'blob';
  staticPath?: string;
  filename: string;
  mountId?: string;
  mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  order: number;
  orientationCaption?: string;
}

export interface LabelAnswer {
  key: string;
  sourceTextEn: string;
  ta2LatinDisplay: string;
  ta2Id?: number | null;
  reviewStatus: ReviewStatus;
}

export interface DafstrukSampleRef {
  entryId: string;
  blokId: UnsoedBlokId;
  praktikum?: string | null;
  stase?: string | null;
  struktur: string;
  ta2Latin?: string | null;
}

export interface LeitnerState {
  box: MasteryBox;
  nextReviewAt: number;
  lastReviewedAt: number | null;
  streak: number;
  lapses: number;
  totalReviews: number;
  easeFactor?: number;
  intervalDays?: number;
}

export interface Card {
  id: string;
  netterCode?: string;
  origin: CardOrigin;
  isModified: boolean;
  deletedAt: number | null;
  topographyNodeId: string;
  topographyAncestry: string[];
  unsoedBlokIds: UnsoedBlokId[];
  dafstrukBlokRefs?: string[];
  dafstrukEntryCount?: number;
  dafstrukSamples?: DafstrukSampleRef[];
  coverageStatus?: CoverageStatus;
  atlasPlateRef?: string | null;
  tags: string[];
  front: {
    images: CardImageRef[];
    textPrompt?: string;
  };
  back: {
    titleSourceEn: string;
    titleTa2Converted: string;
    titleTa2Id?: number | null;
    labelAnswers: LabelAnswer[];
    structuredAttributes: Record<string, string> | null;
    commentBlock: string | null;
    clinicalBlock: string | null;
  };
  leitner: LeitnerState;
  createdAt: number;
  updatedAt: number;
}

export type ThemePaletteId = 'crimson' | 'obsidian' | 'navy' | 'forest' | 'editorial_light';
export type FontFamilyId = 'sans' | 'serif' | 'mono' | 'rounded';
export type FontScaleId = 'compact' | 'normal' | 'large' | 'xlarge';
export type FlipDisplayMode = 'side-by-side' | 'single-side';
export type StudyCardMode = 'image_occlusion' | 'basic';
export type IoRevealMode = 'hide_all_guess_one' | 'hide_one_guess_one';
export type UserRole = 'user' | 'admin';

export interface UserPreferences {
  palette: ThemePaletteId;
  fontFamily: FontFamilyId;
  fontScale: FontScaleId;
  flipMode: FlipDisplayMode;
  studyMode?: StudyCardMode;
  ioRevealMode?: IoRevealMode;
}

export interface DailyActivityRecord {
  studySeconds: number;
  cardsReviewed: number;
  masteredCount: number;
  partialCount: number;
  againCount: number;
}

export interface UserAccountRecord {
  uid: string;
  credentialCode: string;
  username: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  preferences: UserPreferences;
  dailyActivity: Record<string, DailyActivityRecord>;
  progress: Record<string, LeitnerState>;
  privateCards: Card[];
  deletedBuiltInIds?: string[];
}

export interface AdminUserSummary {
  uid: string;
  username: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  totalStudySeconds: number;
  todayStudySeconds: number;
  todayReviewed: number;
  totalReviewed: number;
  masteredCount: number;
  partialCount: number;
  privateCardCount: number;
  dailyActivity: Record<string, DailyActivityRecord>;
}

interface AccountRepoConfig {
  repo: string;
  branch: string;
  token: string;
  passcode: string;
}

interface GitHubDirItem {
  name: string;
  path: string;
  type: string;
}

class GitHubConflictError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DEFAULT_ACCOUNTS_REPO = 'alchemist4real/james-anatomy-accounts';
const DEFAULT_PASSCODE = 'jsr2026';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_SYNC_RETRIES = 3;
const ADMIN_BATCH_SIZE = 8;

const DEFAULT_PREFERENCES: UserPreferences = {
  palette: 'crimson',
  fontFamily: 'sans',
  fontScale: 'normal',
  flipMode: 'side-by-side',
  studyMode: 'image_occlusion',
  ioRevealMode: 'hide_all_guess_one',
};

const PALETTES = new Set<ThemePaletteId>(['crimson', 'obsidian', 'navy', 'forest', 'editorial_light']);
const FONT_FAMILIES = new Set<FontFamilyId>(['sans', 'serif', 'mono', 'rounded']);
const FONT_SCALES = new Set<FontScaleId>(['compact', 'normal', 'large', 'xlarge']);
const FLIP_MODES = new Set<FlipDisplayMode>(['side-by-side', 'single-side']);
const STUDY_MODES = new Set<StudyCardMode>(['image_occlusion', 'basic']);
const IO_REVEAL_MODES = new Set<IoRevealMode>(['hide_all_guess_one', 'hide_one_guess_one']);

function getConfig(): AccountRepoConfig {
  return {
    repo: process.env.GITHUB_ACCOUNTS_REPO?.trim() || DEFAULT_ACCOUNTS_REPO,
    branch: process.env.GITHUB_ACCOUNTS_BRANCH?.trim() || 'main',
    token: process.env.GITHUB_TOKEN?.trim() || '',
    passcode: process.env.ADD_CARD_PASSCODE?.trim() || DEFAULT_PASSCODE,
  };
}

function sendJson(res: ApiRes, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: ApiReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    const trimmed = req.body.trim();
    if (!trimmed) return {};
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  }
  if (!req.on) return {};
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    req.on!('data', (c: Buffer) => chunks.push(c));
    req.on!('end', () => resolve());
    req.on!('error', (err: unknown) => reject(err));
  });
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function normalizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').toUpperCase();
}

function uidFromCode(normalizedCode: string): string {
  const digest = createHash('sha256').update(normalizedCode, 'utf8').digest('hex');
  return `u_${digest.slice(0, 16)}`;
}

function generateCredentialCode(): string {
  const bytes = randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += CODE_ALPHABET[bytes[i] & 31];
  }
  return `JSA-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function utcDateKey(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function resolveDateKey(raw: unknown, fallbackTs = Date.now()): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  return utcDateKey(fallbackTs);
}

function clampNonNegInt(raw: unknown, max: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.round(num));
}

function sanitizeLeitnerState(raw: unknown): LeitnerState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const box: MasteryBox = obj.box === 1 || obj.box === 2 || obj.box === 3 ? obj.box : 1;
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
}

function mergePreferences(current: UserPreferences | undefined, patch: unknown): UserPreferences {
  const base: UserPreferences = {
    palette: current && PALETTES.has(current.palette) ? current.palette : DEFAULT_PREFERENCES.palette,
    fontFamily:
      current && FONT_FAMILIES.has(current.fontFamily)
        ? current.fontFamily
        : DEFAULT_PREFERENCES.fontFamily,
    fontScale:
      current && FONT_SCALES.has(current.fontScale) ? current.fontScale : DEFAULT_PREFERENCES.fontScale,
    flipMode:
      current && FLIP_MODES.has(current.flipMode) ? current.flipMode : DEFAULT_PREFERENCES.flipMode,
    studyMode:
      current?.studyMode && STUDY_MODES.has(current.studyMode)
        ? current.studyMode
        : DEFAULT_PREFERENCES.studyMode,
    ioRevealMode:
      current?.ioRevealMode && IO_REVEAL_MODES.has(current.ioRevealMode)
        ? current.ioRevealMode
        : DEFAULT_PREFERENCES.ioRevealMode,
  };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return base;
  }
  const p = patch as Record<string, unknown>;
  if (typeof p.palette === 'string' && PALETTES.has(p.palette as ThemePaletteId)) {
    base.palette = p.palette as ThemePaletteId;
  }
  if (typeof p.fontFamily === 'string' && FONT_FAMILIES.has(p.fontFamily as FontFamilyId)) {
    base.fontFamily = p.fontFamily as FontFamilyId;
  }
  if (typeof p.fontScale === 'string' && FONT_SCALES.has(p.fontScale as FontScaleId)) {
    base.fontScale = p.fontScale as FontScaleId;
  }
  if (typeof p.flipMode === 'string' && FLIP_MODES.has(p.flipMode as FlipDisplayMode)) {
    base.flipMode = p.flipMode as FlipDisplayMode;
  }
  if (typeof p.studyMode === 'string' && STUDY_MODES.has(p.studyMode as StudyCardMode)) {
    base.studyMode = p.studyMode as StudyCardMode;
  }
  if (typeof p.ioRevealMode === 'string' && IO_REVEAL_MODES.has(p.ioRevealMode as IoRevealMode)) {
    base.ioRevealMode = p.ioRevealMode as IoRevealMode;
  }
  return base;
}

function cloneAccount(account: UserAccountRecord): UserAccountRecord {
  const dailyActivity: Record<string, DailyActivityRecord> = {};
  if (account.dailyActivity && typeof account.dailyActivity === 'object') {
    for (const [k, v] of Object.entries(account.dailyActivity)) {
      if (v && typeof v === 'object') {
        dailyActivity[k] = {
          studySeconds: Number(v.studySeconds) || 0,
          cardsReviewed: Number(v.cardsReviewed) || 0,
          masteredCount: Number(v.masteredCount) || 0,
          partialCount: Number(v.partialCount) || 0,
          againCount: Number(v.againCount) || 0,
        };
      }
    }
  }

  const progress: Record<string, LeitnerState> = {};
  if (account.progress && typeof account.progress === 'object') {
    for (const [k, v] of Object.entries(account.progress)) {
      const clean = sanitizeLeitnerState(v);
      if (clean) progress[k] = clean;
    }
  }

  return {
    ...account,
    preferences: mergePreferences(account.preferences, null),
    dailyActivity,
    progress,
    privateCards: Array.isArray(account.privateCards) ? [...account.privateCards] : [],
    deletedBuiltInIds: Array.isArray(account.deletedBuiltInIds)
      ? [...account.deletedBuiltInIds]
      : [],
  };
}

function sanitizeDailyActivityMap(raw: unknown): Record<string, DailyActivityRecord> {
  const result: Record<string, DailyActivityRecord> = {};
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
}

function sanitizeProgressMap(raw: unknown): Record<string, LeitnerState> {
  const result: Record<string, LeitnerState> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [cardId, rawState] of Object.entries(raw as Record<string, unknown>)) {
    const clean = sanitizeLeitnerState(rawState);
    if (cardId && clean) result[cardId] = clean;
  }
  return result;
}

function sanitizeCardArray(raw: unknown): Card[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is Card =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item) && typeof (item as Card).id === 'string' && (item as Card).id.trim().length > 0),
  );
}

function mergeProgressEntries(
  target: Record<string, LeitnerState>,
  incomingMap: unknown,
  forceIds: Set<string>,
): void {
  if (!incomingMap || typeof incomingMap !== 'object' || Array.isArray(incomingMap)) return;
  for (const [cardId, rawIncoming] of Object.entries(incomingMap as Record<string, unknown>)) {
    if (!cardId) continue;
    const incoming = sanitizeLeitnerState(rawIncoming);
    if (!incoming) continue;
    const existing = target[cardId];
    const incomingTs = incoming.lastReviewedAt ?? 0;
    const existingTs = existing?.lastReviewedAt ?? -1;
    if (forceIds.has(cardId) || incomingTs >= existingTs) {
      target[cardId] = incoming;
    }
  }
}

function upsertPrivateCards(existingCards: Card[], incomingCards: unknown): Card[] {
  if (!Array.isArray(incomingCards) || incomingCards.length === 0) return existingCards;
  const cardMap = new Map<string, Card>();
  for (const existing of existingCards) {
    if (existing && typeof existing.id === 'string' && existing.id) {
      cardMap.set(existing.id, existing);
    }
  }
  for (const rawCard of incomingCards) {
    if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) continue;
    const candidate = rawCard as Card;
    if (typeof candidate.id !== 'string' || !candidate.id.trim()) continue;
    const existing = cardMap.get(candidate.id);
    if (!existing || (candidate.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
      cardMap.set(candidate.id, candidate);
    }
  }
  return Array.from(cardMap.values());
}

function applySyncPayload(
  source: UserAccountRecord,
  body: Record<string, unknown>,
  now: number,
): UserAccountRecord {
  const next = cloneAccount(source);

  if (body.dailyActivity && typeof body.dailyActivity === 'object' && !Array.isArray(body.dailyActivity)) {
    const incomingDaily = sanitizeDailyActivityMap(body.dailyActivity);
    for (const [dateKey, inc] of Object.entries(incomingDaily)) {
      const prev = next.dailyActivity[dateKey];
      next.dailyActivity[dateKey] = prev
        ? {
            studySeconds: Math.max(prev.studySeconds, inc.studySeconds),
            cardsReviewed: Math.max(prev.cardsReviewed, inc.cardsReviewed),
            masteredCount: Math.max(prev.masteredCount, inc.masteredCount),
            partialCount: Math.max(prev.partialCount, inc.partialCount),
            againCount: Math.max(prev.againCount, inc.againCount),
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
    const prev = next.dailyActivity[key] ?? {
      studySeconds: 0,
      cardsReviewed: 0,
      masteredCount: 0,
      partialCount: 0,
      againCount: 0,
    };
    next.dailyActivity[key] = {
      studySeconds: prev.studySeconds + deltaSeconds,
      cardsReviewed: prev.cardsReviewed + cardsReviewedDelta,
      masteredCount: prev.masteredCount + masteredDelta,
      partialCount: prev.partialCount + partialDelta,
      againCount: prev.againCount + againDelta,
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
    next.progress = sanitizeProgressMap(body.replacedProgress);
  } else if (body.progress && typeof body.progress === 'object' && !Array.isArray(body.progress)) {
    mergeProgressEntries(next.progress, body.progress, forceIds);
  }

  mergeProgressEntries(next.progress, body.progressPatch, forceIds);

  if (Array.isArray(body.privateCards)) {
    next.privateCards = upsertPrivateCards(next.privateCards, body.privateCards);
  }
  if (Array.isArray(body.privateCardsPatch)) {
    next.privateCards = upsertPrivateCards(next.privateCards, body.privateCardsPatch);
  }

  if (Array.isArray(body.removedPrivateCardIds) && body.removedPrivateCardIds.length > 0) {
    const removedSet = new Set(
      body.removedPrivateCardIds.filter((id): id is string => typeof id === 'string' && id.length > 0),
    );
    if (removedSet.size > 0) {
      next.privateCards = next.privateCards.filter((card) => !removedSet.has(card.id));
    }
  }

  if (typeof body.username === 'string') {
    const trimmed = body.username.trim();
    if (trimmed.length >= 1 && trimmed.length <= 40) {
      next.username = trimmed;
    }
  }

  if (body.preferences && typeof body.preferences === 'object' && !Array.isArray(body.preferences)) {
    next.preferences = mergePreferences(next.preferences, body.preferences);
  }

  if (Array.isArray(body.deletedBuiltInIds)) {
    next.deletedBuiltInIds = Array.from(
      new Set(
        body.deletedBuiltInIds.filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
  }

  next.updatedAt = now;
  next.lastActiveAt = now;
  return next;
}

function buildAdminUserSummary(account: UserAccountRecord, todayKey: string): AdminUserSummary {
  const dailyActivity =
    account.dailyActivity && typeof account.dailyActivity === 'object' ? account.dailyActivity : {};
  const progress =
    account.progress && typeof account.progress === 'object' ? account.progress : {};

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
  for (const state of Object.values(progress)) {
    if (!state) continue;
    if (state.box === 3) masteredCount += 1;
    else if (state.box === 2) partialCount += 1;
    totalReviewedFromProgress += Number(state.totalReviews) || 0;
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
  return fetch(url, { ...init, cache: 'no-store', headers });
}

async function readAccountByPath(
  repo: string,
  branch: string,
  token: string,
  filePath: string,
): Promise<{ account: UserAccountRecord | null; sha: string | null }> {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
  const res = await ghFetch(apiUrl, token);
  if (res.status === 404) {
    return { account: null, sha: null };
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub read failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { content?: string; sha?: string };
  let decoded = '';
  if (data.content) {
    decoded = Buffer.from(data.content.replace(/\n/g, ''), 'base64')
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .trim();
  } else if (data.sha) {
    // Contents API omits inline content for files > 1 MB; fetch blob directly.
    const blobRes = await ghFetch(
      `https://api.github.com/repos/${repo}/git/blobs/${encodeURIComponent(data.sha)}`,
      token,
    );
    if (!blobRes.ok) {
      throw new Error(`GitHub blob read failed (${blobRes.status})`);
    }
    const blobData = (await blobRes.json()) as { content?: string };
    decoded = blobData.content
      ? Buffer.from(blobData.content.replace(/\n/g, ''), 'base64')
          .toString('utf8')
          .replace(/^\uFEFF/, '')
          .trim()
      : '';
  }

  if (!decoded) {
    return { account: null, sha: data.sha ?? null };
  }
  const parsed = JSON.parse(decoded) as UserAccountRecord;
  return { account: parsed, sha: data.sha ?? null };
}

async function readAccountFile(
  repo: string,
  branch: string,
  token: string,
  uid: string,
): Promise<{ account: UserAccountRecord | null; sha: string | null }> {
  return readAccountByPath(repo, branch, token, `users/${uid}.json`);
}

async function putAccountFile(
  repo: string,
  branch: string,
  token: string,
  uid: string,
  account: UserAccountRecord,
  message: string,
  sha?: string | null,
): Promise<void> {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/users/${uid}.json`;
  const payload: Record<string, unknown> = {
    message,
    content: Buffer.from(JSON.stringify(account, null, 2), 'utf8').toString('base64'),
    branch,
  };
  if (sha) payload.sha = sha;

  const res = await ghFetch(apiUrl, token, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (res.status === 409 || res.status === 422) {
    const errText = await res.text();
    throw new GitHubConflictError(res.status, `GitHub SHA conflict (${res.status}): ${errText.slice(0, 200)}`);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub write failed (${res.status}): ${errText.slice(0, 200)}`);
  }
}

async function listUserFiles(repo: string, branch: string, token: string): Promise<GitHubDirItem[]> {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/users?ref=${encodeURIComponent(branch)}`;
  const res = await ghFetch(apiUrl, token);
  if (res.status === 404) return [];
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub list failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const items = (await res.json()) as unknown;
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is GitHubDirItem => {
    if (!item || typeof item !== 'object') return false;
    const candidate = item as GitHubDirItem;
    return (
      candidate.type === 'file' &&
      typeof candidate.name === 'string' &&
      candidate.name !== '.gitkeep' &&
      candidate.name.endsWith('.json') &&
      typeof candidate.path === 'string'
    );
  });
}

async function mutateAccountWithRetry(
  config: AccountRepoConfig,
  uid: string,
  normalizedCode: string,
  commitMessage: string,
  mutator: (current: UserAccountRecord) => UserAccountRecord,
): Promise<{ account: UserAccountRecord } | { errorStatus: number; errorMessage: string }> {
  for (let attempt = 0; attempt < MAX_SYNC_RETRIES; attempt += 1) {
    const { account, sha } = await readAccountFile(config.repo, config.branch, config.token, uid);
    if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
      return { errorStatus: 401, errorMessage: 'Invalid credential code' };
    }
    const next = mutator(account);
    try {
      await putAccountFile(config.repo, config.branch, config.token, uid, next, commitMessage, sha);
      return { account: next };
    } catch (err) {
      if (err instanceof GitHubConflictError && attempt < MAX_SYNC_RETRIES - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 40 + attempt * 60));
        continue;
      }
      if (err instanceof GitHubConflictError) {
        return { errorStatus: 409, errorMessage: 'Concurrent update conflict; please retry' };
      }
      throw err;
    }
  }
  return { errorStatus: 409, errorMessage: 'Concurrent update conflict; please retry' };
}

async function executeAdminList(
  req: ApiReq,
  res: ApiRes,
  config: AccountRepoConfig,
  rawCodeParam: unknown,
  rawPassParam: unknown,
  rawDateKey: unknown,
): Promise<void> {
  const headerPass = typeof req.headers['x-card-passcode'] === 'string' ? req.headers['x-card-passcode'] : '';
  const bodyPass = typeof rawPassParam === 'string' ? rawPassParam : '';
  const hasPasscodeAuth = headerPass === config.passcode || bodyPass === config.passcode;
  const adminCode = normalizeCode(rawCodeParam);

  if (!hasPasscodeAuth && !adminCode) {
    sendJson(res, 403, { error: 'Admin authorization required' });
    return;
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  if (!hasPasscodeAuth) {
    const adminUid = uidFromCode(adminCode);
    const { account } = await readAccountFile(config.repo, config.branch, config.token, adminUid);
    if (!account || normalizeCode(account.credentialCode) !== adminCode || account.role !== 'admin') {
      sendJson(res, 403, { error: 'Admin authorization required' });
      return;
    }
  }

  const todayKey = resolveDateKey(rawDateKey);
  const files = await listUserFiles(config.repo, config.branch, config.token);
  const summaries: AdminUserSummary[] = [];

  for (let i = 0; i < files.length; i += ADMIN_BATCH_SIZE) {
    const batch = files.slice(i, i + ADMIN_BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (item) => {
        try {
          const { account } = await readAccountByPath(config.repo, config.branch, config.token, item.path);
          return account ? buildAdminUserSummary(account, todayKey) : null;
        } catch {
          return null;
        }
      }),
    );
    for (const summary of results) {
      if (summary) summaries.push(summary);
    }
  }

  summaries.sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
  sendJson(res, 200, { ok: true, users: summaries });
}

async function handleGet(
  req: ApiReq,
  res: ApiRes,
  reqUrl: URL,
  config: AccountRepoConfig,
): Promise<void> {
  const action = reqUrl.searchParams.get('action');
  if (action === 'admin_list' || action === 'admin_users') {
    await executeAdminList(
      req,
      res,
      config,
      reqUrl.searchParams.get('code') ?? reqUrl.searchParams.get('credentialCode'),
      undefined,
      reqUrl.searchParams.get('dateKey'),
    );
    return;
  }

  const normalizedCode = normalizeCode(
    reqUrl.searchParams.get('code') ?? reqUrl.searchParams.get('credentialCode'),
  );
  if (!normalizedCode) {
    sendJson(res, 400, { error: 'Missing code parameter' });
    return;
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  const uid = uidFromCode(normalizedCode);
  const { account } = await readAccountFile(config.repo, config.branch, config.token, uid);
  if (!account || normalizeCode(account.credentialCode) !== normalizedCode) {
    sendJson(res, 401, { error: 'Account not found or invalid code' });
    return;
  }

  const sinceRaw = reqUrl.searchParams.get('since');
  const sinceNum = sinceRaw !== null && sinceRaw.trim() !== '' ? Number(sinceRaw) : NaN;
  if (Number.isFinite(sinceNum) && sinceNum >= 0 && account.updatedAt <= sinceNum) {
    sendJson(res, 200, { ok: true, unchanged: true, updatedAt: account.updatedAt, serverTime: Date.now() });
    return;
  }

  sendJson(res, 200, { ok: true, account, serverTime: Date.now() });
}

async function handleCreate(
  res: ApiRes,
  body: Record<string, unknown>,
  config: AccountRepoConfig,
): Promise<void> {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (username.length < 1 || username.length > 40) {
    sendJson(res, 400, { error: 'Username must be 1 to 40 characters' });
    return;
  }

  const rawAdminPass = body.adminPasscode;
  const hasAdminPass = rawAdminPass !== undefined && rawAdminPass !== null && rawAdminPass !== '';
  let role: UserRole = 'user';
  if (hasAdminPass) {
    if (rawAdminPass !== config.passcode) {
      sendJson(res, 403, { error: 'Invalid admin passcode' });
      return;
    }
    role = 'admin';
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  const initialPrefs = mergePreferences(DEFAULT_PREFERENCES, body.preferences);
  const initialDaily = sanitizeDailyActivityMap(body.dailyActivity);
  const initialProgress = sanitizeProgressMap(body.progress);
  const initialPrivateCards = sanitizeCardArray(body.privateCards);
  const initialDeletedBuiltInIds = Array.isArray(body.deletedBuiltInIds)
    ? Array.from(
        new Set(
          body.deletedBuiltInIds.filter((id): id is string => typeof id === 'string' && id.length > 0),
        ),
      )
    : [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const credentialCode = generateCredentialCode();
    const uid = uidFromCode(credentialCode);
    const now = Date.now();
    const account: UserAccountRecord = {
      uid,
      credentialCode,
      username,
      role,
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
      preferences: initialPrefs,
      dailyActivity: initialDaily,
      progress: initialProgress,
      privateCards: initialPrivateCards,
      deletedBuiltInIds: initialDeletedBuiltInIds,
    };
    try {
      await putAccountFile(
        config.repo,
        config.branch,
        config.token,
        uid,
        account,
        `feat: create account ${uid}`,
      );
      sendJson(res, 200, { ok: true, account });
      return;
    } catch (err) {
      if (err instanceof GitHubConflictError && attempt === 0) {
        continue;
      }
      throw err;
    }
  }
}

async function handleLogin(
  res: ApiRes,
  body: Record<string, unknown>,
  config: AccountRepoConfig,
): Promise<void> {
  const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
  if (!normalizedCode) {
    sendJson(res, 401, { error: 'Invalid credential code' });
    return;
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  const uid = uidFromCode(normalizedCode);
  const result = await mutateAccountWithRetry(
    config,
    uid,
    normalizedCode,
    `chore: login activity ${uid}`,
    (current) => ({
      ...cloneAccount(current),
      lastActiveAt: Date.now(),
    }),
  );

  if ('errorStatus' in result) {
    sendJson(res, result.errorStatus, { error: result.errorMessage });
    return;
  }
  sendJson(res, 200, { ok: true, account: result.account });
}

async function handleElevate(
  res: ApiRes,
  body: Record<string, unknown>,
  config: AccountRepoConfig,
): Promise<void> {
  const providedPass = body.adminPasscode ?? body.passcode;
  if (providedPass !== config.passcode) {
    sendJson(res, 403, { error: 'Invalid admin passcode' });
    return;
  }

  const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
  if (!normalizedCode) {
    sendJson(res, 400, { error: 'Missing credential code' });
    return;
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  const uid = uidFromCode(normalizedCode);
  const result = await mutateAccountWithRetry(
    config,
    uid,
    normalizedCode,
    `feat: elevate account ${uid} to admin`,
    (current) => {
      const now = Date.now();
      return {
        ...cloneAccount(current),
        role: 'admin',
        updatedAt: now,
        lastActiveAt: now,
      };
    },
  );

  if ('errorStatus' in result) {
    sendJson(res, result.errorStatus, { error: result.errorMessage });
    return;
  }
  sendJson(res, 200, { ok: true, account: result.account });
}

async function handleSync(
  res: ApiRes,
  body: Record<string, unknown>,
  config: AccountRepoConfig,
): Promise<void> {
  const normalizedCode = normalizeCode(body.code ?? body.credentialCode);
  if (!normalizedCode) {
    sendJson(res, 400, { error: 'Missing credential code' });
    return;
  }

  if (!config.token) {
    sendJson(res, 500, { error: 'GITHUB_TOKEN is not configured on the server environment.' });
    return;
  }

  const uid = uidFromCode(normalizedCode);
  const result = await mutateAccountWithRetry(
    config,
    uid,
    normalizedCode,
    `sync: update account ${uid}`,
    (current) => applySyncPayload(current, body, Date.now()),
  );

  if ('errorStatus' in result) {
    sendJson(res, result.errorStatus, { error: result.errorMessage });
    return;
  }
  sendJson(res, 200, { ok: true, account: result.account });
}

export default async function handler(req: ApiReq, res: ApiRes): Promise<void> {
  const config = getConfig();
  const method = (req.method || 'GET').toUpperCase();
  const reqUrl = new URL(req.url || '/api/account', 'http://localhost');

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    if (method === 'GET') {
      await handleGet(req, res, reqUrl, config);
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
      await handleCreate(res, body, config);
      return;
    }
    if (action === 'login') {
      await handleLogin(res, body, config);
      return;
    }
    if (action === 'elevate') {
      await handleElevate(res, body, config);
      return;
    }
    if (action === 'sync') {
      await handleSync(res, body, config);
      return;
    }
    if (action === 'admin_users' || action === 'admin_list') {
      await executeAdminList(
        req,
        res,
        config,
        body.code ?? body.credentialCode,
        body.adminPasscode ?? body.passcode,
        body.dateKey,
      );
      return;
    }

    sendJson(res, 400, { error: 'Unsupported action' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Account API error' });
  }
}
