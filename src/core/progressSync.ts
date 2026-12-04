import type { Card, DafstrukDataset, LeitnerState, MasteryBox, TaxonomyData, UnsoedBlokId } from '../types';
import { createInitialLeitner } from './leitner';

const EPOCH_MS = Date.UTC(2026, 0, 1);
const DAY_MS = 24 * 60 * 60 * 1000;
const QR_CHUNK_SIZE = 950;

// Tuple: [compactId, box, streak, lapses, totalReviews, nextRevDayOffset, lastRevDayOffset, deletedFlag]
type CompactProgressTuple = [string, MasteryBox, number, number, number, number, number, 0 | 1];

export interface DecodedProgressPayload {
  v: 1;
  ts: number;
  items: CompactProgressTuple[];
  custom?: Card[];
}

function toCompactId(id: string): string {
  if (id.startsWith('N4E-')) return id.slice(4);
  if (id.startsWith('DAF-')) return `D:${id.slice(4)}`;
  return `C:${id}`;
}

function fromCompactId(cid: string): string {
  if (cid.startsWith('D:')) return `DAF-${cid.slice(2)}`;
  if (cid.startsWith('C:')) return cid.slice(2);
  return `N4E-${cid}`;
}

function toDayOffset(ts: number | null): number {
  if (!ts) return 0;
  return Math.round((ts - EPOCH_MS) / DAY_MS);
}

function fromDayOffset(offset: number): number {
  if (!offset) return 0;
  return EPOCH_MS + offset * DAY_MS;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function compressString(text: string): Promise<{ prefix: 'JA1Z:' | 'JA1U:'; encoded: string }> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const bufPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      await writer.write(raw);
      await writer.close();
      const buf = await bufPromise;
      const compressed = new Uint8Array(buf);
      if (compressed.length < raw.length) {
        return { prefix: 'JA1Z:', encoded: toBase64Url(compressed) };
      }
    } catch {
      // Fallback to uncompressed encoding
    }
  }
  return { prefix: 'JA1U:', encoded: toBase64Url(raw) };
}

async function decompressPayload(code: string): Promise<string> {
  const trimmed = code.trim();
  if (trimmed.startsWith('JA1Z:')) {
    const bytes = fromBase64Url(trimmed.slice(5));
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot decompress deflate QR payloads.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const bufPromise = new Response(ds.readable).arrayBuffer();
    const writer = ds.writable.getWriter();
    await writer.write(new Uint8Array(bytes));
    await writer.close();
    const buf = await bufPromise;
    return new TextDecoder().decode(buf);
  }
  if (trimmed.startsWith('JA1U:')) {
    const bytes = fromBase64Url(trimmed.slice(5));
    return new TextDecoder().decode(bytes);
  }
  return trimmed;
}

export async function encodeProgressSyncCode(
  cards: Card[],
  includeCustomCards = false,
): Promise<{ code: string; chunks: string[]; trackedCount: number; byteLength: number }> {
  const items: CompactProgressTuple[] = [];
  const custom: Card[] = [];

  for (const c of cards) {
    const isModifiedProgress =
      c.leitner.box !== 1 ||
      c.leitner.totalReviews > 0 ||
      c.leitner.streak > 0 ||
      c.leitner.lapses > 0 ||
      c.deletedAt !== null ||
      c.id.startsWith('DAF-');

    if (isModifiedProgress) {
      items.push([
        toCompactId(c.id),
        c.leitner.box,
        c.leitner.streak,
        c.leitner.lapses,
        c.leitner.totalReviews,
        toDayOffset(c.leitner.nextReviewAt),
        toDayOffset(c.leitner.lastReviewedAt),
        c.deletedAt !== null ? 1 : 0,
      ]);
    }
    if (includeCustomCards && c.origin === 'custom' && !c.id.startsWith('DAF-') && c.deletedAt === null) {
      // Strip binary blob images to keep QR payload compact
      custom.push({
        ...c,
        front: {
          ...c.front,
          images: c.front.images.filter((im) => im.storageType === 'static_path'),
        },
      });
    }
  }

  const payload: DecodedProgressPayload = {
    v: 1,
    ts: Date.now(),
    items,
    ...(custom.length > 0 ? { custom } : {}),
  };

  const json = JSON.stringify(payload);
  const { prefix, encoded } = await compressString(json);
  const fullCode = `${prefix}${encoded}`;

  const chunks: string[] = [];
  if (fullCode.length <= QR_CHUNK_SIZE) {
    chunks.push(fullCode);
  } else {
    const total = Math.ceil(fullCode.length / QR_CHUNK_SIZE);
    for (let i = 0; i < total; i++) {
      const part = fullCode.slice(i * QR_CHUNK_SIZE, (i + 1) * QR_CHUNK_SIZE);
      chunks.push(`JA1C:${i + 1}/${total}:${part}`);
    }
  }

  return {
    code: fullCode,
    chunks,
    trackedCount: items.length,
    byteLength: fullCode.length,
  };
}

export async function decodeProgressSyncCode(raw: string): Promise<DecodedProgressPayload> {
  const jsonStr = await decompressPayload(raw);
  const parsed = JSON.parse(jsonStr) as DecodedProgressPayload;
  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.items)) {
    throw new Error('Invalid James Anatomy progress sync code.');
  }
  return parsed;
}

export function buildCardFromDafEntry(
  blokId: UnsoedBlokId,
  entryId: string,
  dafstruk: DafstrukDataset | null,
  taxonomy: TaxonomyData,
): Card | null {
  const entry = dafstruk?.bloks[blokId]?.entries.find((e) => e.id === entryId);
  if (!entry) return null;

  const ta2Title = entry.ta2Latin || entry.struktur;
  const topoMap: Record<string, string> = {
    blok_1_3: 'sec_01',
    blok_2_1: 'sec_03',
    blok_2_2: 'sec_04',
    blok_2_3: 'sec_05',
    blok_1_4: 'sec_06',
  };
  const topoId = topoMap[blokId] ?? 'sec_01';
  const topoTitle = taxonomy.topography.find((t) => t.id === topoId)?.title ?? topoId;
  const now = Date.now();

  return {
    id: `DAF-${entry.id}`,
    origin: 'custom',
    isModified: false,
    deletedAt: null,
    topographyNodeId: topoId,
    topographyAncestry: [topoId, topoTitle, entry.praktikum ?? ''],
    unsoedBlokIds: [blokId],
    coverageStatus: 'DAFSTRUK_ONLY',
    tags: [
      'origin::dafstruk_complementary',
      `blok::${blokId.replace('blok_', '').replace('_', '.')}`,
    ],
    front: {
      images: [],
      textPrompt: `${ta2Title}${entry.topik ? ` — ${entry.topik}` : ''}`,
    },
    back: {
      titleSourceEn: entry.struktur,
      titleTa2Converted: ta2Title,
      titleTa2Id: entry.ta2Id,
      labelAnswers: [
        {
          key: '1',
          sourceTextEn: entry.struktur,
          ta2LatinDisplay: ta2Title,
          ta2Id: entry.ta2Id,
          reviewStatus: entry.ta2Id ? 'VERIFIED' : 'FLAGGED_NON_TA2',
        },
      ],
      structuredAttributes: null,
      commentBlock: `${entry.praktikum ?? ''} · Station ${entry.stase ?? '-'}${entry.correctionNote ? ` · ${entry.correctionNote}` : ''}`,
      clinicalBlock: null,
    },
    leitner: createInitialLeitner(),
    createdAt: now,
    updatedAt: now,
  };
}

export function applyProgressSync(
  currentCards: Card[],
  payload: DecodedProgressPayload,
  mode: 'merge' | 'overwrite',
  dafstruk: DafstrukDataset | null,
  taxonomy: TaxonomyData,
): {
  nextCards: Card[];
  changedCards: Card[];
  updatedCount: number;
  createdCount: number;
} {
  const nextCards = currentCards.map((c) => structuredClone(c));
  const cardMap = new Map(nextCards.map((c) => [c.id, c]));
  const changedSet = new Map<string, Card>();
  let updatedCount = 0;
  let createdCount = 0;

  if (mode === 'overwrite') {
    for (const c of nextCards) {
      c.leitner = createInitialLeitner();
      if (c.origin === 'builtin') c.deletedAt = null;
      changedSet.set(c.id, c);
    }
  }

  if (Array.isArray(payload.custom)) {
    for (const customCard of payload.custom) {
      if (!cardMap.has(customCard.id)) {
        nextCards.push(customCard);
        cardMap.set(customCard.id, customCard);
        changedSet.set(customCard.id, customCard);
        createdCount++;
      }
    }
  }

  for (const tuple of payload.items) {
    const [cid, box, streak, lapses, totalReviews, nextOff, lastOff, delFlag] = tuple;
    const fullId = fromCompactId(cid);
    const incomingLeitner: LeitnerState = {
      box,
      streak,
      lapses,
      totalReviews,
      nextReviewAt: fromDayOffset(nextOff),
      lastReviewedAt: lastOff ? fromDayOffset(lastOff) : null,
    };

    let target = cardMap.get(fullId);
    if (!target && fullId.startsWith('DAF-') && dafstruk) {
      const entryId = fullId.slice(4);
      for (const bid of Object.keys(dafstruk.bloks) as UnsoedBlokId[]) {
        const rebuilt = buildCardFromDafEntry(bid, entryId, dafstruk, taxonomy);
        if (rebuilt) {
          target = rebuilt;
          nextCards.push(rebuilt);
          cardMap.set(rebuilt.id, rebuilt);
          createdCount++;
          break;
        }
      }
    }

    if (!target) continue;

    if (mode === 'overwrite') {
      target.leitner = incomingLeitner;
      target.deletedAt = delFlag === 1 ? Date.now() : null;
      target.updatedAt = Date.now();
      changedSet.set(target.id, target);
      updatedCount++;
    } else {
      const curLast = target.leitner.lastReviewedAt ?? 0;
      const incLast = incomingLeitner.lastReviewedAt ?? 0;
      const shouldTakeIncoming =
        incLast > curLast ||
        (incLast === curLast &&
          (incomingLeitner.totalReviews > target.leitner.totalReviews ||
            incomingLeitner.box > target.leitner.box));

      if (shouldTakeIncoming) {
        target.leitner = incomingLeitner;
        if (delFlag === 1) target.deletedAt = Date.now();
        target.updatedAt = Date.now();
        changedSet.set(target.id, target);
        updatedCount++;
      }
    }
  }

  return {
    nextCards,
    changedCards: Array.from(changedSet.values()),
    updatedCount,
    createdCount,
  };
}
