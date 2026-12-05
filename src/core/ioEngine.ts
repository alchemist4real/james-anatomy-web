import type {
  Card,
  LeitnerState,
  OcclusionMask,
  StudyCardMode,
  StudyUnitRef,
} from '../types';
import { compareCardsBookOrder, createInitialLeitner } from './leitner';

let cachedIoMasksMap: Record<string, OcclusionMask[]> | null = null;
let pendingIoMasksPromise: Promise<Record<string, OcclusionMask[]>> | null = null;

function parseNumericLabelTuple(key?: string): [number, string] {
  const trimmed = (key ?? '').trim();
  if (!trimmed) return [Number.MAX_SAFE_INTEGER, ''];
  const m = /^(\d+)(.*)$/.exec(trimmed);
  if (m) {
    return [Number(m[1]), m[2].trim().toLowerCase()];
  }
  return [Number.MAX_SAFE_INTEGER, trimmed.toLowerCase()];
}

export function compareLabelKeys(a?: string, b?: string): number {
  const [aNum, aSuffix] = parseNumericLabelTuple(a);
  const [bNum, bSuffix] = parseNumericLabelTuple(b);
  if (aNum !== bNum) return aNum - bNum;
  return aSuffix.localeCompare(bSuffix, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Fetches and caches `/assets/data/io_masks.json` keyed by card ID.
 * Returns `{}` on network, HTTP, or parse errors.
 */
export async function loadIoMasksDataset(): Promise<Record<string, OcclusionMask[]>> {
  if (cachedIoMasksMap) return cachedIoMasksMap;
  if (pendingIoMasksPromise) return pendingIoMasksPromise;

  pendingIoMasksPromise = (async () => {
    try {
      const res = await fetch('/assets/data/io_masks.json');
      if (!res.ok) {
        cachedIoMasksMap = {};
        return cachedIoMasksMap;
      }
      const raw = (await res.json()) as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        cachedIoMasksMap = {};
        return cachedIoMasksMap;
      }

      const obj = raw as Record<string, unknown>;
      const values = Object.values(obj);
      const sourceObj =
        obj.cards &&
        typeof obj.cards === 'object' &&
        !Array.isArray(obj.cards) &&
        values.every((v) => !Array.isArray(v))
          ? (obj.cards as Record<string, unknown>)
          : obj;

      const normalized: Record<string, OcclusionMask[]> = {};
      for (const [cardId, entry] of Object.entries(sourceObj)) {
        if (Array.isArray(entry)) {
          normalized[cardId] = entry as OcclusionMask[];
        }
      }
      cachedIoMasksMap = normalized;
      return cachedIoMasksMap;
    } catch {
      cachedIoMasksMap = {};
      return cachedIoMasksMap;
    } finally {
      pendingIoMasksPromise = null;
    }
  })();

  return pendingIoMasksPromise;
}

/**
 * Populates `card.occlusionMasks` from the precomputed masks dataset when
 * the card does not already carry its own customized/overridden mask list.
 */
export function mergeIoMasksIntoCards(
  cards: Card[],
  masksMap: Record<string, OcclusionMask[]>,
): void {
  for (const card of cards) {
    if (card.occlusionMasks !== undefined) continue;
    const masks = masksMap[card.id];
    if (Array.isArray(masks) && masks.length > 0) {
      card.occlusionMasks = masks.map((m) => ({ ...m }));
    }
  }
}

export function getEffectiveCardMasks(card: Card): OcclusionMask[] {
  return card.occlusionMasks ?? [];
}

/**
 * Expands a card into 1 study unit (Basic mode or maskless cards) or
 * 1 unit per occlusion group/label (Image Occlusion mode, preserving numeric label order).
 */
export function buildStudyUnitsForCard(
  card: Card,
  studyMode: StudyCardMode,
): StudyUnitRef[] {
  const masks = getEffectiveCardMasks(card);
  if (studyMode === 'basic' || masks.length === 0) {
    return [
      {
        unitId: card.id,
        cardId: card.id,
        maskIds: [],
        labelKeys: [],
      },
    ];
  }

  const groups = new Map<string, OcclusionMask[]>();
  for (const mask of masks) {
    const groupKey = mask.groupId || mask.labelKey || mask.id;
    const bucket = groups.get(groupKey);
    if (bucket) {
      bucket.push(mask);
    } else {
      groups.set(groupKey, [mask]);
    }
  }

  const units: StudyUnitRef[] = [];
  for (const [groupKey, groupMasks] of groups.entries()) {
    const sortedMasks = [...groupMasks].sort((a, b) => {
      const labelCmp = compareLabelKeys(a.labelKey, b.labelKey);
      if (labelCmp !== 0) return labelCmp;
      if (a.imageIndex !== b.imageIndex) return a.imageIndex - b.imageIndex;
      return a.id.localeCompare(b.id);
    });

    const labelSet = new Set<string>();
    for (const m of sortedMasks) {
      const lk = m.labelKey?.trim();
      if (lk) labelSet.add(lk);
    }
    const labelKeys = [...labelSet].sort(compareLabelKeys);

    units.push({
      unitId: `${card.id}::${groupKey}`,
      cardId: card.id,
      maskIds: sortedMasks.map((m) => m.id),
      labelKeys,
      groupKey,
    });
  }

  units.sort((a, b) => {
    const labelCmp = compareLabelKeys(
      a.labelKeys[0] ?? a.groupKey,
      b.labelKeys[0] ?? b.groupKey,
    );
    if (labelCmp !== 0) return labelCmp;
    return compareLabelKeys(a.groupKey ?? a.unitId, b.groupKey ?? b.unitId);
  });

  return units;
}

export function getUnitLeitner(
  card: Card,
  unitId: string,
  unitProgress: Record<string, LeitnerState>,
): LeitnerState {
  const saved = unitProgress[unitId];
  if (saved) return saved;
  if (unitId === card.id) return card.leitner ?? createInitialLeitner();
  return createInitialLeitner();
}

function getLeitnerTier(l: LeitnerState, now: number): number {
  const isDue = l.lastReviewedAt !== null && l.nextReviewAt > 0 && l.nextReviewAt <= now;
  if (isDue) return 0;
  if (l.box === 1) return 1;
  if (l.box === 2) return 2;
  return 3;
}

/**
 * Sorts study units using Due-first + Natural Book Order + ascending numeric mask labelKey.
 */
export function sortStudyUnitsForQueue(
  units: StudyUnitRef[],
  cardsById: Map<string, Card>,
  unitProgress: Record<string, LeitnerState>,
  now = Date.now(),
): StudyUnitRef[] {
  const resolveLeitner = (unit: StudyUnitRef): LeitnerState => {
    const card = cardsById.get(unit.cardId);
    if (card) return getUnitLeitner(card, unit.unitId, unitProgress);
    return unitProgress[unit.unitId] ?? createInitialLeitner();
  };

  return [...units].sort((a, b) => {
    const la = resolveLeitner(a);
    const lb = resolveLeitner(b);
    const ta = getLeitnerTier(la, now);
    const tb = getLeitnerTier(lb, now);
    if (ta !== tb) return ta - tb;

    if (ta === 0) {
      if (la.box !== lb.box) return la.box - lb.box;
      if (la.lapses !== lb.lapses) return lb.lapses - la.lapses;
      if (la.nextReviewAt !== lb.nextReviewAt) {
        return la.nextReviewAt - lb.nextReviewAt;
      }
    } else if (ta === 2 || ta === 3) {
      if (la.nextReviewAt !== lb.nextReviewAt) {
        return la.nextReviewAt - lb.nextReviewAt;
      }
    }

    const cardA = cardsById.get(a.cardId);
    const cardB = cardsById.get(b.cardId);
    if (cardA && cardB) {
      if (cardA.id !== cardB.id) {
        const bookCmp = compareCardsBookOrder(cardA, cardB);
        if (bookCmp !== 0) return bookCmp;
      }
    } else if (a.cardId !== b.cardId) {
      return a.cardId.localeCompare(b.cardId);
    }

    const labelCmp = compareLabelKeys(
      a.labelKeys[0] ?? a.groupKey,
      b.labelKeys[0] ?? b.groupKey,
    );
    if (labelCmp !== 0) return labelCmp;
    return compareLabelKeys(a.groupKey ?? a.unitId, b.groupKey ?? b.unitId);
  });
}
