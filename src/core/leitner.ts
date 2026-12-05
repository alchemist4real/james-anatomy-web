import type { Card, LeitnerState, MasteryBox, SessionStats } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOGICAL_DAY_START_HOUR = 4; // 04:00 local time (Anki convention)

const DEFAULT_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 3.2;
const MAX_INTERVAL_DAYS = 180;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function getEffectiveEase(state: LeitnerState): number {
  if (typeof state.easeFactor === 'number' && Number.isFinite(state.easeFactor)) {
    return clamp(state.easeFactor, MIN_EASE, MAX_EASE);
  }
  return clamp(DEFAULT_EASE - state.lapses * 0.18, MIN_EASE, MAX_EASE);
}

function getEffectiveIntervalDays(state: LeitnerState): number {
  if (typeof state.intervalDays === 'number' && Number.isFinite(state.intervalDays) && state.intervalDays >= 1) {
    return state.intervalDays;
  }
  if (state.box === 3) return state.streak >= 2 ? 14 : 7;
  if (state.box === 2) return 3;
  return 1;
}

/**
 * Returns the timestamp for the start of the current logical day (04:00 local time).
 */
export function getLogicalDayStart(now = Date.now()): number {
  const d = new Date(now);
  if (d.getHours() < LOGICAL_DAY_START_HOUR) {
    d.setDate(d.getDate() - 1);
  }
  d.setHours(LOGICAL_DAY_START_HOUR, 0, 0, 0);
  return d.getTime();
}

export function addLogicalDays(days: number, now = Date.now()): number {
  const base = getLogicalDayStart(now);
  return base + days * DAY_MS;
}

export function createInitialLeitner(): LeitnerState {
  return {
    box: 1,
    nextReviewAt: 0,
    lastReviewedAt: null,
    streak: 0,
    lapses: 0,
    totalReviews: 0,
    easeFactor: DEFAULT_EASE,
    intervalDays: 1,
  };
}

/**
 * Adaptive SM-2 / FSRS-inspired Leitner 3-Box scheduler:
 * - Box 1 (Again): resets streak, logs lapse, lowers ease (-0.20, floor 1.3), schedules 1d.
 * - Box 2 (Partial): learning/hard recall; scales gently (2d -> 3..10d), halving Box 3 interval on partial slip.
 * - Box 3 (Mastered): graduates 4d (or 6-8d from Partial) then grows exponentially by easeFactor (up to 180d).
 */
export function gradeLeitner(prev: LeitnerState, box: MasteryBox, now = Date.now()): LeitnerState {
  const prevEase = getEffectiveEase(prev);
  const prevInterval = getEffectiveIntervalDays(prev);

  if (box === 1) {
    const nextEase = +clamp(prevEase - 0.2, MIN_EASE, MAX_EASE).toFixed(2);
    return {
      box: 1,
      nextReviewAt: addLogicalDays(1, now),
      lastReviewedAt: now,
      streak: 0,
      lapses: prev.lapses + 1,
      totalReviews: prev.totalReviews + 1,
      easeFactor: nextEase,
      intervalDays: 1,
    };
  }

  if (box === 2) {
    let intervalDays: number;
    let nextStreak: number;
    let nextEase: number;

    if (prev.box === 3) {
      // Soft slip from Mastered -> halve previous interval (min 2d) and reduce ease slightly
      intervalDays = Math.max(2, Math.round(prevInterval * 0.5));
      nextStreak = Math.max(0, prev.streak - 1);
      nextEase = +clamp(prevEase - 0.08, MIN_EASE, MAX_EASE).toFixed(2);
    } else if (prev.box === 2 && prev.lastReviewedAt !== null) {
      // Repeated Partial -> gradual conservative progression up to 10d
      intervalDays = Math.min(10, Math.max(prevInterval + 1, Math.round(prevInterval * 1.35)));
      nextStreak = Math.max(1, prev.streak);
      nextEase = +clamp(prevEase - 0.02, MIN_EASE, MAX_EASE).toFixed(2);
    } else {
      // First Partial from Unseen/Again -> 2 days
      intervalDays = 2;
      nextStreak = 1;
      nextEase = +prevEase.toFixed(2);
    }

    return {
      box: 2,
      nextReviewAt: addLogicalDays(intervalDays, now),
      lastReviewedAt: now,
      streak: nextStreak,
      lapses: prev.lapses,
      totalReviews: prev.totalReviews + 1,
      easeFactor: nextEase,
      intervalDays,
    };
  }

  // Box 3 (Mastered)
  const nextStreak = prev.streak + 1;
  const easeBonus = prev.box === 3 ? 0.12 : 0.06;
  const nextEase = +clamp(prevEase + easeBonus, MIN_EASE, MAX_EASE).toFixed(2);

  let intervalDays: number;
  if (prev.lastReviewedAt === null || prev.box === 1) {
    // Immediate mastery of unseen/reset card starts at 4-5d based on current ease
    intervalDays = Math.max(4, Math.round(4 * (nextEase / DEFAULT_EASE)));
  } else if (prev.box === 2) {
    // Graduating Partial -> Mastered
    intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(6, Math.round(prevInterval * nextEase * 0.9)));
  } else {
    // Ongoing Mastered streak: exponential growth scaled by easeFactor
    intervalDays = Math.min(
      MAX_INTERVAL_DAYS,
      Math.max(prevInterval + 2, Math.round(prevInterval * nextEase)),
    );
  }

  return {
    box: 3,
    nextReviewAt: addLogicalDays(intervalDays, now),
    lastReviewedAt: now,
    streak: nextStreak,
    lapses: prev.lapses,
    totalReviews: prev.totalReviews + 1,
    easeFactor: nextEase,
    intervalDays,
  };
}

/**
 * Computes human-readable interval previews (e.g. "2d", "6d") for Again / Partial / Mastered buttons.
 */
export function previewGradeIntervals(
  prev: LeitnerState,
  now = Date.now(),
): Record<MasteryBox, string> {
  const fmt = (days: number): string => (days === 1 ? '1d' : `${days}d`);
  return {
    1: fmt(gradeLeitner(prev, 1, now).intervalDays ?? 1),
    2: fmt(gradeLeitner(prev, 2, now).intervalDays ?? 2),
    3: fmt(gradeLeitner(prev, 3, now).intervalDays ?? 4),
  };
}

export function manualMoveLeitner(prev: LeitnerState, box: MasteryBox, now = Date.now()): LeitnerState {
  const intervalDays = box === 1 ? 1 : box === 2 ? 2 : prev.streak >= 2 ? getEffectiveIntervalDays(prev) : 4;
  return {
    ...prev,
    box,
    nextReviewAt: addLogicalDays(intervalDays, now),
    lastReviewedAt: now,
    easeFactor: getEffectiveEase(prev),
    intervalDays,
  };
}

function parseCardSortTuple(card: Card): [number, number, string] {
  const code = card.netterCode ?? card.id.replace(/^N4E-/, '');
  const m = /^(\d+)-(\d+)/.exec(code);
  if (m) return [Number(m[1]), Number(m[2]), card.id];
  return [999, card.createdAt || 0, card.id];
}

export function compareCardsBookOrder(a: Card, b: Card): number {
  const [aSec, aNum, aId] = parseCardSortTuple(a);
  const [bSec, bNum, bId] = parseCardSortTuple(b);
  if (aSec !== bSec) return aSec - bSec;
  if (aNum !== bNum) return aNum - bNum;
  return aId.localeCompare(bId);
}

/**
 * Sorts study queue intelligently:
 * 1) Overdue / lapsed reviews due now (hardest first)
 * 2) Unseen Box 1 cards in natural Netter book order (1-1 -> 7-72)
 * 3) Box 2 scheduled cards not yet due
 * 4) Box 3 mastered cards (soonest review first)
 */
export function sortCardsForStudyQueue(cards: Card[], now = Date.now()): Card[] {
  const getTier = (c: Card): number => {
    const l = c.leitner;
    const isDue = l.lastReviewedAt !== null && l.nextReviewAt > 0 && l.nextReviewAt <= now;
    if (isDue) return 0;
    if (l.box === 1 && l.lastReviewedAt === null) return 1;
    if (l.box === 1) return 1;
    if (l.box === 2) return 2;
    return 3;
  };

  return [...cards].sort((a, b) => {
    const ta = getTier(a);
    const tb = getTier(b);
    if (ta !== tb) return ta - tb;

    if (ta === 0) {
      if (a.leitner.box !== b.leitner.box) return a.leitner.box - b.leitner.box;
      if (a.leitner.lapses !== b.leitner.lapses) return b.leitner.lapses - a.leitner.lapses;
      if (a.leitner.nextReviewAt !== b.leitner.nextReviewAt) {
        return a.leitner.nextReviewAt - b.leitner.nextReviewAt;
      }
    } else if (ta === 2 || ta === 3) {
      if (a.leitner.nextReviewAt !== b.leitner.nextReviewAt) {
        return a.leitner.nextReviewAt - b.leitner.nextReviewAt;
      }
    }
    return compareCardsBookOrder(a, b);
  });
}

/**
 * Weighted session accuracy: Mastered = 1.0, Partial = 0.5, Again = 0.0
 */
export function computeSessionAccuracy(stats: SessionStats): number {
  const total = stats.belum + stats.setengah + stats.hafal;
  if (total === 0) return 0;
  const weighted = stats.hafal * 1.0 + stats.setengah * 0.5;
  return Math.round((weighted / total) * 100);
}

/**
 * Moves a failed card forward in the active session queue WITHOUT duplicating entries
 * (prevents queue.length inflation like 324 -> 326).
 * Returns null when there are no remaining cards ahead to interleave.
 */
export function requeueCardInSession(
  queue: string[],
  currentIndex: number,
  cardId: string,
  stepAhead = 4,
): string[] | null {
  if (currentIndex < 0 || currentIndex >= queue.length) return null;
  const afterCurrent = queue.length - 1 - currentIndex;
  if (afterCurrent <= 0) return null;

  // Strip the current slot and any accidental duplicates of cardId in remaining slots
  const prefix = queue.slice(0, currentIndex);
  const suffix = queue.slice(currentIndex + 1).filter((id) => id !== cardId);
  if (suffix.length === 0) return null;

  const insertOffset = Math.min(suffix.length, Math.max(1, stepAhead));
  const nextSuffix = [...suffix];
  nextSuffix.splice(insertOffset, 0, cardId);
  return [...prefix, ...nextSuffix];
}

export function countBoxes(cards: Card[]): { box1: number; box2: number; box3: number; total: number } {
  let box1 = 0;
  let box2 = 0;
  let box3 = 0;
  for (const c of cards) {
    if (c.deletedAt !== null) continue;
    if (c.leitner.box === 1) box1++;
    else if (c.leitner.box === 2) box2++;
    else box3++;
  }
  return { box1, box2, box3, total: box1 + box2 + box3 };
}
