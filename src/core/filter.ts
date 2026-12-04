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

/**
 * Dual-Axis Filter:
 * - OR within Topography axis
 * - OR within Unsoed Blok axis
 * - AND across axes (Topography AND Blok AND Box AND BelumHafal AND Coverage AND Search)
 */
export function filterCards(cards: Card[], filter: FilterState): Card[] {
  const q = filter.searchQuery.trim().toLowerCase();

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

    if (q) {
      const haystack = [
        card.id,
        card.netterCode ?? '',
        card.back.titleSourceEn,
        card.back.titleTa2Converted,
        ...card.back.labelAnswers.map((l) => `${l.ta2LatinDisplay} ${l.sourceTextEn}`),
        ...(card.dafstrukSamples?.map((d) => `${d.struktur} ${d.ta2Latin ?? ''}`) ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}
