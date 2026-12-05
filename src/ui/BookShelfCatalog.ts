import type {
  Card,
  CatalogAxis,
  FilterState,
  TaxonomyData,
} from '../types';
import { escapeHtml } from '../core/dom';
import {
  filterCards,
  findMatchedLabelHint,
  normalizeSearchText,
  rankCardSearchMatches,
} from '../core/filter';
import { createCustomSelect } from './CustomSelect';
import { TOPIC_ICONS, UI_ICONS } from './icons';

const TOPIC_ACCENT: Record<string, string> = {
  sec_01: '#9E1B32',
  sec_02: '#8B4F24',
  sec_03: '#B40023',
  sec_04: '#A66218',
  sec_05: '#752348',
  sec_06: '#285866',
  sec_07: '#355E44',
  blok_1_2: '#8B4F24',
  blok_1_3: '#6C2B57',
  blok_1_4: '#9E1B32',
  blok_2_1: '#B40023',
  blok_2_2: '#A66218',
  blok_2_3: '#802C4D',
  blok_3_1: '#2C4A68',
};

export interface BookShelfProps {
  cards: Card[];
  taxonomy: TaxonomyData;
  filter: FilterState;
  compactMode: boolean;
  onChangeAxis: (axis: CatalogAxis) => void;
  onToggleCompactMode: () => void;
  onSelectBook: (id: string, multi: boolean) => void;
  onSelectAllBooks: () => void;
  onFilterChange: (patch: Partial<FilterState>) => void;
  onQuickJumpCard?: (cardId: string, clearBookScope: boolean) => void;
  onStartStudy: () => void;
}

const SPINE_THEMES = ['theme-crimson', 'theme-cream', 'theme-ink', 'theme-muted'] as const;

const COVERAGE_LABELS: Record<FilterState['coverageFilter'], string> = {
  all: 'All Sources',
  both: 'Netter + Dafstruk',
  netter_only: 'Netter Only',
  has_dafstruk: 'Has Dafstruk',
};

let coverageSelectHandle: ReturnType<typeof createCustomSelect> | null = null;
let searchPopoverEl: HTMLElement | null = null;
let detachPopoverListeners: (() => void) | null = null;

export function closeCatalogSearchPopover(): void {
  detachPopoverListeners?.();
  detachPopoverListeners = null;
  if (searchPopoverEl) {
    searchPopoverEl.remove();
    searchPopoverEl = null;
  }
}

function positionSearchPopover(anchor: HTMLElement, pop: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const width = Math.min(Math.max(rect.width, 320), vw - 16);
  let left = rect.left;
  if (left + width > vw - 8) left = Math.max(8, vw - 8 - width);
  if (left < 8) left = 8;
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(rect.bottom + 6)}px`;
  pop.style.width = `${Math.round(width)}px`;
}

function syncSearchPopoverAndHighlights(
  container: HTMLElement,
  props: BookShelfProps,
  openPopover: boolean,
): void {
  const { cards, taxonomy, filter } = props;
  const activeCards = cards.filter((c) => c.deletedAt === null);
  const matchingCards = filterCards(activeCards, filter);
  const query = filter.searchQuery;
  const normQ = normalizeSearchText(query);

  // Update summary count & Start Study button cleanly in-place
  const countEl = container.querySelector<HTMLElement>('.summary-count');
  if (countEl) {
    countEl.textContent = `${matchingCards.length} cards`;
  }
  const startBtn = container.querySelector<HTMLButtonElement>('#btn-start-study');
  if (startBtn) {
    startBtn.disabled = matchingCards.length === 0;
  }

  // Update clear button visibility
  const clearBtn = container.querySelector<HTMLButtonElement>('#catalog-search-clear');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', query.length === 0);
  }

  // Highlight matching book spines / cards cleanly without rebuilding DOM
  const bookEls = container.querySelectorAll<HTMLElement>('[data-book-id]');
  if (!normQ) {
    bookEls.forEach((el) => {
      el.classList.remove('search-dim', 'search-hit');
    });
    closeCatalogSearchPopover();
    return;
  }

  const globalMatches = filterCards(activeCards, {
    ...filter,
    selectedTopographyIds: [],
    selectedBlokIds: [],
  });
  const matchingTopoIds = new Set(globalMatches.map((c) => c.topographyNodeId));
  const matchingBlokIds = new Set<string>();
  for (const c of globalMatches) {
    for (const b of c.unsoedBlokIds) matchingBlokIds.add(b);
  }

  bookEls.forEach((el) => {
    const bid = el.dataset.bookId!;
    const hit = filter.axis === 'topography' ? matchingTopoIds.has(bid) : matchingBlokIds.has(bid);
    el.classList.toggle('search-hit', hit);
    el.classList.toggle('search-dim', !hit);
  });

  if (!openPopover) return;

  const anchorWrap = container.querySelector<HTMLElement>('.search-pill-wrap');
  if (!anchorWrap) return;

  const scopeFilteredOut = matchingCards.length === 0 && globalMatches.length > 0;
  const poolToShow = scopeFilteredOut ? globalMatches : matchingCards;
  const ranked = rankCardSearchMatches(poolToShow, query, 10);

  if (!searchPopoverEl) {
    searchPopoverEl = document.createElement('div');
    searchPopoverEl.id = 'catalog-search-popover';
    searchPopoverEl.className = 'catalog-search-popover';
    document.body.appendChild(searchPopoverEl);

    const onOutside = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && (searchPopoverEl?.contains(t) || anchorWrap.contains(t))) return;
      closeCatalogSearchPopover();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCatalogSearchPopover();
    };
    const onResize = () => {
      if (searchPopoverEl && anchorWrap.isConnected) {
        positionSearchPopover(anchorWrap, searchPopoverEl);
      } else {
        closeCatalogSearchPopover();
      }
    };

    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize, { passive: true });
    detachPopoverListeners = () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }

  positionSearchPopover(anchorWrap, searchPopoverEl);

  const headTitle = scopeFilteredOut
    ? `${globalMatches.length} matches in other books`
    : `${poolToShow.length} match${poolToShow.length === 1 ? '' : 'es'}`;

  searchPopoverEl.innerHTML = `
    <div class="catalog-search-head">
      <span>${escapeHtml(headTitle)}</span>
      ${
        scopeFilteredOut && props.onQuickJumpCard
          ? `<button type="button" class="btn" id="cs-study-global" style="height:24px;padding:0 10px;font-size:11px;">Study All</button>`
          : ''
      }
    </div>
    <div class="catalog-search-list">
      ${
        ranked.length === 0
          ? `<div style="padding:14px 10px;font-size:12.5px;color:var(--ink-muted);text-align:center;">No cards match "${escapeHtml(query.trim())}".</div>`
          : ranked
              .map((c) => {
                const sec = taxonomy.topography.find((t) => t.id === c.topographyNodeId)?.code ?? c.topographyNodeId;
                const lblHint = findMatchedLabelHint(c, query);
                const subLine = lblHint
                  ? `Match: ${lblHint} · ${c.back.titleSourceEn}`
                  : `${c.back.titleSourceEn}${c.netterCode ? ` · ${c.netterCode}` : ''}`;
                return `
                  <button type="button" class="catalog-search-hit" data-quick-card="${escapeHtml(c.id)}">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:13px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${escapeHtml(c.back.titleTa2Converted)}
                      </div>
                      <div style="font-size:11px;color:var(--ink-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${escapeHtml(subLine)}
                      </div>
                    </div>
                    <span class="badge badge-muted" style="gap:4px;flex-shrink:0;">
                      <span class="dot dot-${c.leitner.box}"></span>${escapeHtml(sec)}
                    </span>
                  </button>
                `;
              })
              .join('')
      }
    </div>
  `;

  searchPopoverEl.querySelectorAll<HTMLButtonElement>('[data-quick-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.quickCard!;
      closeCatalogSearchPopover();
      if (props.onQuickJumpCard) {
        props.onQuickJumpCard(cid, scopeFilteredOut);
      } else {
        props.onStartStudy();
      }
    });
  });

  searchPopoverEl.querySelector('#cs-study-global')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    if (ranked[0] && props.onQuickJumpCard) {
      props.onQuickJumpCard(ranked[0].id, true);
    }
  });
}

export function updateCatalogSearchInPlace(container: HTMLElement, props: BookShelfProps): void {
  syncSearchPopoverAndHighlights(container, props, props.filter.searchQuery.trim().length > 0);
}

export function renderBookShelfCatalog(container: HTMLElement, props: BookShelfProps): void {
  coverageSelectHandle?.destroy();
  coverageSelectHandle = null;

  const isFreshMount = !container.querySelector('.catalog-shell');
  const { cards, taxonomy, filter } = props;
  const activeCards = cards.filter((c) => c.deletedAt === null);
  const matchingCards = filterCards(activeCards, filter);

  const isTopography = filter.axis === 'topography';
  const books = isTopography
    ? taxonomy.topography.map((sec, idx) => {
        const subset = activeCards.filter((c) => c.topographyNodeId === sec.id);
        return {
          id: sec.id,
          code: sec.code,
          title: sec.title,
          subtitle: `Plates ${sec.range}`,
          dafCount: 0,
          cards: subset,
          selected: filter.selectedTopographyIds.includes(sec.id),
          theme: SPINE_THEMES[idx % SPINE_THEMES.length],
        };
      })
    : taxonomy.unsoedBloks.map((blok, idx) => {
        const subset = activeCards.filter((c) => c.unsoedBlokIds.includes(blok.id));
        return {
          id: blok.id,
          code: blok.code,
          title: blok.title,
          subtitle: blok.description,
          dafCount: blok.dafstrukEntryCount,
          cards: subset,
          selected: filter.selectedBlokIds.includes(blok.id),
          theme: SPINE_THEMES[idx % SPINE_THEMES.length],
        };
      });

  const selectedLabels = books.filter((b) => b.selected).map((b) => `${b.code} (${b.title})`);

  const activeChips: Array<{ label: string; key: string; val?: string }> = [];
  for (const tid of filter.selectedTopographyIds) {
    const t = taxonomy.topography.find((x) => x.id === tid);
    activeChips.push({ label: `Region: ${t?.code ?? tid}`, key: 'rm-topo', val: tid });
  }
  for (const bid of filter.selectedBlokIds) {
    const b = taxonomy.unsoedBloks.find((x) => x.id === bid);
    activeChips.push({ label: `Blok: ${b?.code ?? bid}`, key: 'rm-blok', val: bid });
  }
  if (filter.boxFilter !== 'all') {
    const bLabel = filter.boxFilter === 1 ? 'Unseen' : filter.boxFilter === 2 ? 'Partial' : 'Mastered';
    activeChips.push({ label: `Box: ${bLabel}`, key: 'rm-box' });
  }
  if (filter.belumHafalOnly) {
    activeChips.push({ label: 'Not Mastered', key: 'rm-belum-hafal' });
  }
  if (filter.coverageFilter !== 'all') {
    activeChips.push({ label: `Source: ${COVERAGE_LABELS[filter.coverageFilter]}`, key: 'rm-cov' });
  }

  const renderBookHtml = (b: (typeof books)[number]) => {
    const total = b.cards.length;
    const c1 = b.cards.filter((c) => c.leitner.box === 1).length;
    const c2 = b.cards.filter((c) => c.leitner.box === 2).length;
    const c3 = b.cards.filter((c) => c.leitner.box === 3).length;
    const p1 = total ? (c1 / total) * 100 : 0;
    const p2 = total ? (c2 / total) * 100 : 0;
    const p3 = total ? (c3 / total) * 100 : 0;
    const accent = TOPIC_ACCENT[b.id] ?? '#B40023';
    const iconSvg = TOPIC_ICONS[b.id] ?? UI_ICONS.book;

    if (props.compactMode) {
      return `
        <div
          class="compact-book-card ${b.selected ? 'selected' : ''}"
          style="--tile-accent:${accent};"
          data-book-id="${escapeHtml(b.id)}"
          role="button"
          tabindex="0"
          title="${escapeHtml(b.code)} — ${escapeHtml(b.title)} (${total} cards)"
        >
          <div class="tile-top-row">
            <span class="tile-code">${escapeHtml(b.code)}</span>
            <input
              type="checkbox"
              class="tile-check"
              data-spine-check="${escapeHtml(b.id)}"
              ${b.selected ? 'checked' : ''}
              aria-label="Select ${escapeHtml(b.title)}"
            />
          </div>

          <div class="tile-icon-mark" aria-hidden="true">${iconSvg}</div>

          <div class="tile-bottom">
            <div class="tile-title">${escapeHtml(b.title)}</div>
            <div class="tile-stats tabular">
              <span>${c3}/${total}</span>
              ${b.dafCount > 0 ? `<span class="tile-daf-tag">Daf ${b.dafCount}</span>` : ''}
            </div>
          </div>

          <div class="tile-progress-edge">
            <span class="microbar-seg-1" style="width:${p1}%"></span>
            <span class="microbar-seg-2" style="width:${p2}%"></span>
            <span class="microbar-seg-3" style="width:${p3}%"></span>
          </div>
        </div>
      `;
    }

    const w = Math.min(82, Math.max(58, 54 + Math.round(total / 8)));
    const h = Math.min(294, Math.max(222, 216 + Math.round(total / 3)));

    return `
      <div
        class="book-spine ${b.theme} ${b.selected ? 'selected' : ''}"
        style="--spine-w:${w}px;--spine-h:${h}px;--tile-accent:${accent};"
        data-book-id="${escapeHtml(b.id)}"
        role="button"
        tabindex="0"
        title="${escapeHtml(b.code)} — ${escapeHtml(b.title)} (${total} cards). Click to select, Shift+Click or check box to combine."
      >
        <input
          type="checkbox"
          class="spine-check"
          data-spine-check="${escapeHtml(b.id)}"
          ${b.selected ? 'checked' : ''}
          aria-label="Select ${escapeHtml(b.title)}"
        />
        <div class="spine-code">${escapeHtml(b.code)}</div>
        <div class="spine-title">${escapeHtml(b.title)}</div>
        <div class="spine-footer">
          <div class="spine-ratio tabular">${c3}/${total}</div>
          ${b.dafCount > 0 ? `<div class="spine-daf-pill tabular">Daf ${b.dafCount}</div>` : ''}
          <div class="spine-microbar">
            <span class="microbar-seg-1" style="width:${p1}%"></span>
            <span class="microbar-seg-2" style="width:${p2}%"></span>
            <span class="microbar-seg-3" style="width:${p3}%"></span>
          </div>
        </div>
      </div>
    `;
  };

  container.innerHTML = `
    <main class="catalog-shell${isFreshMount ? ' ja-view-enter' : ''}">
      <section class="catalog-header">
        <div class="catalog-title-wrap">
          <h1>JAMES'S ANATOMY FLASH CARD</h1>
          <p class="catalog-subtitle">
            Netter 4th Ed · TA2 2019 · FK Unsoed · ${activeCards.length} Cards
          </p>
        </div>

        <div class="catalog-toolbar">
          <div class="axis-switcher" role="tablist" aria-label="Catalog Axis">
            <button type="button" class="axis-btn ${isTopography ? 'active' : ''}" id="axis-topography">Topography</button>
            <button type="button" class="axis-btn ${!isTopography ? 'active' : ''}" id="axis-blok">Unsoed Bloks</button>
          </div>

          <div class="search-pill-wrap">
            ${UI_ICONS.search}
            <input
              type="search"
              class="search-input"
              id="catalog-search"
              placeholder="Search TA2, Netter, Dafstruk..."
              value="${escapeHtml(filter.searchQuery)}"
              autocomplete="off"
              spellcheck="false"
            />
            <button
              type="button"
              id="catalog-search-clear"
              class="search-clear-btn ${filter.searchQuery ? '' : 'hidden'}"
              aria-label="Clear search"
              title="Clear search"
            >${UI_ICONS.x}</button>
          </div>

          <div id="coverage-filter-slot" class="coverage-filter-slot"></div>

          <button type="button" class="icon-btn" id="btn-all-cards" title="All Cards" aria-label="All Cards">
            ${UI_ICONS.layers}
          </button>
          <button type="button" class="icon-btn" id="btn-toggle-compact" title="${props.compactMode ? 'Shelf View' : 'Grid View'}" aria-label="Toggle View">
            ${props.compactMode ? UI_ICONS.shelf : UI_ICONS.grid}
          </button>
        </div>
      </section>

      ${
        activeChips.length > 0
          ? `<div class="active-filter-chips">
              ${activeChips
                .map(
                  (c) =>
                    `<button type="button" class="filter-chip-btn" data-chip-key="${c.key}" data-chip-val="${escapeHtml(c.val ?? '')}"><span>${escapeHtml(c.label)}</span>${UI_ICONS.x}</button>`,
                )
                .join('')}
            </div>`
          : ''
      }

      <section class="shelf-stage">
        <div class="${props.compactMode ? 'bookshelf-compact' : 'bookshelf-row'}" id="bookshelf-list">
          ${books.map(renderBookHtml).join('')}
        </div>

        <div class="shelf-summary-bar">
          <div class="summary-meta">
            <h3>${selectedLabels.length > 0 ? escapeHtml(selectedLabels.join(' + ')) : 'All Active Decks'}</h3>
            <span class="summary-count tabular">${matchingCards.length} cards</span>
          </div>

          <div class="summary-actions">
            <button type="button" class="btn btn-primary" id="btn-start-study" ${matchingCards.length === 0 ? 'disabled' : ''}>
              <span>Start Study</span>
              ${UI_ICONS.arrowRight}
            </button>
          </div>
        </div>
      </section>

      <footer class="catalog-footer">
        Born from the vision of James — architected &amp; crafted with precision by alchemist4real
      </footer>
    </main>
  `;

  const covSlot = container.querySelector<HTMLElement>('#coverage-filter-slot');
  if (covSlot) {
    coverageSelectHandle = createCustomSelect({
      id: 'coverage-filter',
      value: filter.coverageFilter,
      ariaLabel: 'Filter Source Coverage',
      compact: true,
      className: 'coverage-custom-select',
      options: [
        { value: 'all', label: COVERAGE_LABELS.all },
        { value: 'both', label: COVERAGE_LABELS.both },
        { value: 'netter_only', label: COVERAGE_LABELS.netter_only },
        { value: 'has_dafstruk', label: COVERAGE_LABELS.has_dafstruk },
      ],
      onChange: (val: string) => {
        closeCatalogSearchPopover();
        props.onFilterChange({
          coverageFilter: val as FilterState['coverageFilter'],
        });
      },
    });
    covSlot.appendChild(coverageSelectHandle.root);
  }

  container.querySelector('#axis-topography')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    props.onChangeAxis('topography');
  });
  container.querySelector('#axis-blok')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    props.onChangeAxis('blok');
  });
  container.querySelector('#btn-all-cards')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    props.onSelectAllBooks();
  });
  container.querySelector('#btn-toggle-compact')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    props.onToggleCompactMode();
  });

  const searchInput = container.querySelector<HTMLInputElement>('#catalog-search');
  const clearBtn = container.querySelector<HTMLButtonElement>('#catalog-search-clear');

  searchInput?.addEventListener('input', () => {
    props.onFilterChange({ searchQuery: searchInput.value });
  });
  searchInput?.addEventListener('focus', () => {
    if (searchInput.value.trim().length > 0) {
      syncSearchPopoverAndHighlights(container, { ...props, filter: { ...props.filter, searchQuery: searchInput.value } }, true);
    }
  });
  searchInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (searchPopoverEl) {
        closeCatalogSearchPopover();
      } else if (searchInput.value) {
        searchInput.value = '';
        props.onFilterChange({ searchQuery: '' });
      }
    } else if (ev.key === 'Enter' && searchInput.value.trim()) {
      ev.preventDefault();
      closeCatalogSearchPopover();
      props.onStartStudy();
    }
  });

  clearBtn?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    searchInput.focus();
    closeCatalogSearchPopover();
    props.onFilterChange({ searchQuery: '' });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-chip-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeCatalogSearchPopover();
      const key = btn.dataset.chipKey;
      const val = btn.dataset.chipVal;
      if (key === 'rm-topo' && val) {
        props.onFilterChange({
          selectedTopographyIds: filter.selectedTopographyIds.filter((x) => x !== val),
        });
      } else if (key === 'rm-blok' && val) {
        props.onFilterChange({
          selectedBlokIds: filter.selectedBlokIds.filter((x) => x !== val),
        });
      } else if (key === 'rm-box') {
        props.onFilterChange({ boxFilter: 'all' });
      } else if (key === 'rm-belum-hafal') {
        props.onFilterChange({ belumHafalOnly: false });
      } else if (key === 'rm-cov') {
        props.onFilterChange({ coverageFilter: 'all' });
      }
    });
  });

  container.querySelectorAll<HTMLElement>('[data-book-id]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.matches('[data-spine-check]')) return;
      closeCatalogSearchPopover();
      const id = el.dataset.bookId!;
      props.onSelectBook(id, (e as MouseEvent).shiftKey);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        closeCatalogSearchPopover();
        props.onSelectBook(el.dataset.bookId!, e.shiftKey);
      }
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-spine-check]').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      closeCatalogSearchPopover();
      props.onSelectBook(cb.dataset.spineCheck!, true);
    });
  });

  container.querySelector('#btn-start-study')?.addEventListener('click', () => {
    closeCatalogSearchPopover();
    props.onStartStudy();
  });

  // Sync live highlights (do not pop menu unprompted unless search focused)
  syncSearchPopoverAndHighlights(
    container,
    props,
    document.activeElement === searchInput && filter.searchQuery.trim().length > 0,
  );
}
