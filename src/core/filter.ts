import type { Card, FilterState } from '../types';

export function createDefaultFilter(): FilterState {
  return {
    axis: 'topography',
    selectedTopographyIds: [],
    selectedBlokIds: [],
    boxFilter: 'all',
    belumHafalOnly: false,
    coverageFilter: 'all',
    searchQuery: '',
  };
}

export function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface SearchIndexEntry {
  updatedAt: number;
  labelCount: number;
  blob: string;
  titleNorm: string;
  codeNorm: string;
  labelsNorm: Array<{ display: string; norm: string }>;
}

const searchIndexCache = new WeakMap<Card, SearchIndexEntry>();

function getCardSearchEntry(card: Card): SearchIndexEntry {
  const cached = searchIndexCache.get(card);
  const labelCount = card.back.labelAnswers.length;
  if (cached && cached.updatedAt === card.updatedAt && cached.labelCount === labelCount) {
    return cached;
  }

  const labelsNorm = card.back.labelAnswers.map((l) => ({
    display: l.ta2LatinDisplay || l.sourceTextEn,
    norm: normalizeSearchText(`${l.ta2LatinDisplay} ${l.sourceTextEn}`),
  }));

  const rawParts = [
    card.id,
    card.netterCode ?? '',
    card.atlasPlateRef ?? '',
    card.topographyAncestry.join(' '),
    card.unsoedBlokIds.map((b) => b.replace('blok_', 'blok ').replace('_', '.')).join(' '),
    card.tags.join(' '),
    card.front.textPrompt ?? '',
    card.back.titleSourceEn,
    card.back.titleTa2Converted,
    card.back.titleTa2Id ? `ta2 ${card.back.titleTa2Id}` : '',
    card.back.commentBlock ?? '',
    card.back.clinicalBlock ?? '',
    ...labelsNorm.map((x) => x.norm),
    ...(card.dafstrukSamples?.map(
      (d) => `${d.struktur} ${d.ta2Latin ?? ''} ${d.praktikum ?? ''}`,
    ) ?? []),
  ];

  // Note: dafstrukSamples may omit topik in older objects; cast-safe string assembly above stays clean
  const entry: SearchIndexEntry = {
    updatedAt: card.updatedAt,
    labelCount,
    blob: normalizeSearchText(rawParts.join(' ')),
    titleNorm: normalizeSearchText(`${card.back.titleTa2Converted} ${card.back.titleSourceEn}`),
    codeNorm: normalizeSearchText(`${card.id} ${card.netterCode ?? ''}`),
    labelsNorm,
  };
  searchIndexCache.set(card, entry);
  return entry;
}

export function cardMatchesTokens(card: Card, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const entry = getCardSearchEntry(card);
  for (let i = 0; i < tokens.length; i++) {
    if (!entry.blob.includes(tokens[i])) return false;
  }
  return true;
}

export function findMatchedLabelHint(card: Card, query: string): string | null {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const entry = getCardSearchEntry(card);
  if (tokens.every((t) => entry.titleNorm.includes(t))) return null;
  for (const l of entry.labelsNorm) {
    if (tokens.every((t) => l.norm.includes(t))) {
      return l.display;
    }
  }
  return null;
}

export function rankCardSearchMatches(cards: Card[], query: string, limit = 10): Card[] {
  const norm = normalizeSearchText(query);
  const tokens = norm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return cards.slice(0, limit);

  const scored: Array<{ card: Card; score: number }> = [];
  for (const card of cards) {
    if (card.deletedAt !== null) continue;
    const idx = getCardSearchEntry(card);
    if (!tokens.every((t) => idx.blob.includes(t))) continue;

    let score = 1;
    if (idx.codeNorm === norm || idx.codeNorm.includes(norm)) score += 60;
    if (idx.titleNorm.startsWith(norm)) score += 45;
    else if (tokens.every((t) => idx.titleNorm.includes(t))) score += 25;
    if (idx.labelsNorm.some((l) => tokens.every((t) => l.norm.includes(t)))) score += 10;

    scored.push({ card, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.card);
}

/**
 * Dual-Axis Filter (indexed for sub-millisecond keystroke updates):
 * - OR within Topography axis
 * - OR within Unsoed Blok axis
 * - AND across axes (Topography AND Blok AND Box AND BelumHafal AND Coverage AND Search Tokens)
 */
export function filterCards(cards: Card[], filter: FilterState): Card[] {
  const tokens = normalizeSearchText(filter.searchQuery).split(/\s+/).filter(Boolean);

  return cards.filter((card) => {
    if (card.deletedAt !== null) return false;

    if (filter.selectedTopographyIds.length > 0) {
      if (!filter.selectedTopographyIds.includes(card.topographyNodeId)) {
        return false;
      }
    }

    if (filter.selectedBlokIds.length > 0) {
      const hasAnyBlok = filter.selectedBlokIds.some((b) => card.unsoedBlokIds.includes(b));
      if (!hasAnyBlok) return false;
    }

    if (filter.boxFilter !== 'all') {
      if (card.leitner.box !== filter.boxFilter) return false;
    }

    if (filter.belumHafalOnly) {
      if (card.leitner.box === 3) return false;
    }

    if (filter.coverageFilter === 'both') {
      if (card.coverageStatus !== 'BOTH_NETTER_AND_DAFSTRUK') return false;
    } else if (filter.coverageFilter === 'netter_only') {
      if (card.coverageStatus !== 'NETTER_ONLY') return false;
    } else if (filter.coverageFilter === 'has_dafstruk') {
      if ((card.dafstrukEntryCount ?? 0) === 0 && card.coverageStatus !== 'DAFSTRUK_ONLY') return false;
    }

    if (tokens.length > 0 && !cardMatchesTokens(card, tokens)) {
      return false;
    }

    return true;
  });
}
