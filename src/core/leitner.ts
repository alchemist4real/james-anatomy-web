import type { Card, LeitnerState, MasteryBox, SessionStats } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOGICAL_DAY_START_HOUR = 4; // 04:00 local time (Anki convention)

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
  };
}

export function gradeLeitner(prev: LeitnerState, box: MasteryBox, now = Date.now()): LeitnerState {
  if (box === 1) {
    return {
      box: 1,
      nextReviewAt: addLogicalDays(1, now),
      lastReviewedAt: now,
      streak: 0,
      lapses: prev.lapses + 1,
      totalReviews: prev.totalReviews + 1,
    };
  }
  if (box === 2) {
    return {
      box: 2,
      nextReviewAt: addLogicalDays(3, now),
      lastReviewedAt: now,
      streak: prev.streak,
      lapses: prev.lapses,
      totalReviews: prev.totalReviews + 1,
    };
  }
  const nextStreak = prev.streak + 1;
  const intervalDays = nextStreak >= 2 ? 14 : 7;
  return {
    box: 3,
    nextReviewAt: addLogicalDays(intervalDays, now),
    lastReviewedAt: now,
    streak: nextStreak,
    lapses: prev.lapses,
    totalReviews: prev.totalReviews + 1,
  };
}

export function manualMoveLeitner(prev: LeitnerState, box: MasteryBox, now = Date.now()): LeitnerState {
  const intervalDays = box === 1 ? 1 : box === 2 ? 3 : prev.streak >= 2 ? 14 : 7;
  return {
    ...prev,
    box,
    nextReviewAt: addLogicalDays(intervalDays, now),
    lastReviewedAt: now,
  };
}

/**
 * Weighted session accuracy: Hafal = 1.0, Setengah = 0.5, Belum = 0.0
 */
export function computeSessionAccuracy(stats: SessionStats): number {
  const total = stats.belum + stats.setengah + stats.hafal;
  if (total === 0) return 0;
  const weighted = stats.hafal * 1.0 + stats.setengah * 0.5;
  return Math.round((weighted / total) * 100);
}

/**
 * Re-queues a Box 1 ("Belum") card 3-5 positions ahead in the active session queue (or at the end).
 */
export function requeueCardInSession(queue: string[], currentIndex: number, cardId: string): string[] {
  const next = [...queue];
  const remaining = next.length - (currentIndex + 1);
  if (remaining <= 0) {
    next.push(cardId);
    return next;
  }
  const offset = Math.min(remaining, 4);
  next.splice(currentIndex + 1 + offset, 0, cardId);
  return next;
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
