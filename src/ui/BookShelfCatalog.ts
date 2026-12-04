import type {
  Card,
  CatalogAxis,
  FilterState,
  TaxonomyData,
} from '../types';
import { escapeHtml } from '../core/dom';
import { filterCards } from '../core/filter';
import { UI_ICONS } from './icons';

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
  onStartStudy: () => void;
}

const SPINE_THEMES = ['theme-crimson', 'theme-cream', 'theme-ink', 'theme-muted'] as const;

export function renderBookShelfCatalog(container: HTMLElement, props: BookShelfProps): void {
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
    activeChips.push({ label: `Source: ${filter.coverageFilter}`, key: 'rm-cov' });
  }

  const renderBookHtml = (b: (typeof books)[number]) => {
    const total = b.cards.length;
    const c1 = b.cards.filter((c) => c.leitner.box === 1).length;
    const c2 = b.cards.filter((c) => c.leitner.box === 2).length;
    const c3 = b.cards.filter((c) => c.leitner.box === 3).length;
    const p1 = total ? (c1 / total) * 100 : 0;
    const p2 = total ? (c2 / total) * 100 : 0;
    const p3 = total ? (c3 / total) * 100 : 0;

    if (props.compactMode) {
      return `
        <div class="compact-book-card ${b.selected ? 'selected' : ''}" data-book-id="${escapeHtml(b.id)}" role="button" tabindex="0">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong class="badge badge-crimson">${escapeHtml(b.code)}</strong>
            <span class="tabular" style="font-size:12px;font-weight:700;">${c3}/${total} Mastered</span>
          </div>
          <div style="font-weight:700;font-size:15px;">${escapeHtml(b.title)}</div>
          <div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(b.subtitle)}</div>
          ${b.dafCount > 0 ? `<div style="font-size:11px;font-weight:700;color:var(--crimson);">Dafstruk: ${b.dafCount} items</div>` : ''}
          <div class="spine-microbar">
            <span class="microbar-seg-1" style="width:${p1}%"></span>
            <span class="microbar-seg-2" style="width:${p2}%"></span>
            <span class="microbar-seg-3" style="width:${p3}%"></span>
          </div>
        </div>
      `;
    }

    const w = Math.min(88, Math.max(60, 56 + Math.round(total / 7)));
    const h = Math.min(350, Math.max(275, 270 + Math.round(total / 3)));

    return `
      <div
        class="book-spine ${b.theme} ${b.selected ? 'selected' : ''}"
        style="--spine-w:${w}px;--spine-h:${h}px;"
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
    <main class="catalog-shell">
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
            />
          </div>

          <select id="coverage-filter" title="Filter Source Coverage">
            <option value="all" ${filter.coverageFilter === 'all' ? 'selected' : ''}>All Sources</option>
            <option value="both" ${filter.coverageFilter === 'both' ? 'selected' : ''}>Netter + Dafstruk</option>
            <option value="netter_only" ${filter.coverageFilter === 'netter_only' ? 'selected' : ''}>Netter Only</option>
            <option value="has_dafstruk" ${filter.coverageFilter === 'has_dafstruk' ? 'selected' : ''}>Has Dafstruk</option>
          </select>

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
        Idea by James · Developed by alchemist4real
      </footer>
    </main>
  `;

  container.querySelector('#axis-topography')?.addEventListener('click', () => props.onChangeAxis('topography'));
  container.querySelector('#axis-blok')?.addEventListener('click', () => props.onChangeAxis('blok'));
  container.querySelector('#btn-all-cards')?.addEventListener('click', props.onSelectAllBooks);
  container.querySelector('#btn-toggle-compact')?.addEventListener('click', props.onToggleCompactMode);

  const searchInput = container.querySelector<HTMLInputElement>('#catalog-search');
  searchInput?.addEventListener('input', () => {
    props.onFilterChange({ searchQuery: searchInput.value });
  });

  const covSelect = container.querySelector<HTMLSelectElement>('#coverage-filter');
  covSelect?.addEventListener('change', () => {
    props.onFilterChange({ coverageFilter: covSelect.value as FilterState['coverageFilter'] });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-chip-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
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
      const id = el.dataset.bookId!;
      props.onSelectBook(id, (e as MouseEvent).shiftKey);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        props.onSelectBook(el.dataset.bookId!, e.shiftKey);
      }
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-spine-check]').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      props.onSelectBook(cb.dataset.spineCheck!, true);
    });
  });

  container.querySelector('#btn-start-study')?.addEventListener('click', props.onStartStudy);
}
