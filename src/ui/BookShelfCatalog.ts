import type {
  Card,
  CatalogAxis,
  FilterState,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { escapeHtml } from '../core/dom';
import { filterCards } from '../core/filter';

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
  onOpenDafstrukForBlok: (blokId?: UnsoedBlokId) => void;
  onAddCardInCategory: (topographyId?: string, blokId?: UnsoedBlokId) => void;
}

const SPINE_THEMES = ['theme-crimson', 'theme-cream', 'theme-ink', 'theme-muted'] as const;

export function renderBookShelfCatalog(container: HTMLElement, props: BookShelfProps): void {
  const { cards, taxonomy, filter } = props;
  const activeCards = cards.filter((c) => c.deletedAt === null);
  const matchingCards = filterCards(activeCards, filter);

  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  for (const c of matchingCards) {
    if (c.leitner.box === 1) b1++;
    else if (c.leitner.box === 2) b2++;
    else b3++;
  }

  const isTopography = filter.axis === 'topography';
  const books = isTopography
    ? taxonomy.topography.map((sec, idx) => {
        const subset = activeCards.filter((c) => c.topographyNodeId === sec.id);
        return {
          id: sec.id,
          code: sec.code,
          title: sec.title,
          subtitle: `Plat ${sec.range}`,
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
  const singleSelectedBlok =
    !isTopography && filter.selectedBlokIds.length === 1 ? filter.selectedBlokIds[0] : undefined;
  const singleSelectedTopo =
    isTopography && filter.selectedTopographyIds.length === 1
      ? filter.selectedTopographyIds[0]
      : undefined;

  // Build active filter chips so cross-axis or box filters are always transparent
  const activeChips: Array<{ label: string; key: string; val?: string }> = [];
  for (const tid of filter.selectedTopographyIds) {
    const t = taxonomy.topography.find((x) => x.id === tid);
    activeChips.push({ label: `Topografi: ${t?.code ?? tid}`, key: 'rm-topo', val: tid });
  }
  for (const bid of filter.selectedBlokIds) {
    const b = taxonomy.unsoedBloks.find((x) => x.id === bid);
    activeChips.push({ label: `Blok: ${b?.code ?? bid}`, key: 'rm-blok', val: bid });
  }
  if (filter.boxFilter !== 'all') {
    const bLabel = filter.boxFilter === 1 ? 'Belum' : filter.boxFilter === 2 ? 'Setengah' : 'Hafal';
    activeChips.push({ label: `Box: ${bLabel}`, key: 'rm-box' });
  }
  if (filter.belumHafalOnly) {
    activeChips.push({ label: 'Belum Hafal Only', key: 'rm-belum-hafal' });
  }
  if (filter.coverageFilter !== 'all') {
    activeChips.push({ label: `Cakupan: ${filter.coverageFilter}`, key: 'rm-cov' });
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
            <span class="tabular" style="font-size:12px;font-weight:700;">${c3}/${total} Hafal</span>
          </div>
          <div style="font-weight:700;font-size:15px;">${escapeHtml(b.title)}</div>
          <div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(b.subtitle)}</div>
          ${b.dafCount > 0 ? `<div style="font-size:11px;font-weight:700;color:var(--crimson);">Dafstruk: ${b.dafCount} struktur</div>` : ''}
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
        title="${escapeHtml(b.code)} — ${escapeHtml(b.title)} (${total} kartu). Klik untuk pilih, Shift+Klik atau centang untuk multi-buku."
      >
        <input
          type="checkbox"
          class="spine-check"
          data-spine-check="${escapeHtml(b.id)}"
          ${b.selected ? 'checked' : ''}
          aria-label="Pilih ${escapeHtml(b.title)}"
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
            Netter's 4th Ed × Terminologia Anatomica 2019 (TA2) × Dafstruk FK Unsoed · ${activeCards.length} Kartu Aktif
          </p>
        </div>

        <div class="catalog-controls">
          <div class="axis-switcher" role="tablist" aria-label="Sumbu Katalog">
            <button type="button" class="axis-btn ${isTopography ? 'active' : ''}" id="axis-topography">
              Topografi (Head-to-Toe)
            </button>
            <button type="button" class="axis-btn ${!isTopography ? 'active' : ''}" id="axis-blok">
              Sistem Blok (FK Unsoed)
            </button>
          </div>
          <button type="button" class="btn" id="btn-all-cards">Semua Kartu</button>
          <button type="button" class="btn" id="btn-toggle-compact">
            ${props.compactMode ? 'Tampilan Rak' : 'Daftar Kompak'}
          </button>
        </div>
      </section>

      <section class="catalog-filter-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;">
          <input
            type="search"
            class="search-input"
            id="catalog-search"
            placeholder="Cari istilah TA2, Netter, atau Dafstruk..."
            value="${escapeHtml(filter.searchQuery)}"
          />
          <select id="coverage-filter" style="border:1px solid var(--border-strong);background:#fff9eb;padding:6px 8px;border-radius:3px;font-size:12px;">
            <option value="all" ${filter.coverageFilter === 'all' ? 'selected' : ''}>Semua Cakupan</option>
            <option value="both" ${filter.coverageFilter === 'both' ? 'selected' : ''}>Irisan Netter + Dafstruk</option>
            <option value="netter_only" ${filter.coverageFilter === 'netter_only' ? 'selected' : ''}>Eksklusif Netter</option>
            <option value="has_dafstruk" ${filter.coverageFilter === 'has_dafstruk' ? 'selected' : ''}>Punya Referensi Dafstruk</option>
          </select>
        </div>
        <div style="font-size:12px;color:var(--ink-muted);font-weight:600;">
          Klik buku untuk pilih · <kbd>Shift+Klik</kbd> atau centang kotak untuk multi-buku
        </div>
      </section>

      ${
        activeChips.length > 0
          ? `<div class="active-filter-chips">
              <span style="font-size:11px;font-weight:700;color:var(--ink-muted);">Filter Aktif:</span>
              ${activeChips
                .map(
                  (c) =>
                    `<button type="button" class="filter-chip-btn" data-chip-key="${c.key}" data-chip-val="${escapeHtml(c.val ?? '')}">${escapeHtml(c.label)} ×</button>`,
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
            <h3>${selectedLabels.length > 0 ? escapeHtml(selectedLabels.join(' + ')) : 'Semua Dek Aktif'}</h3>
            <div class="summary-stats tabular">
              <span><strong>${matchingCards.length}</strong> kartu siap dipelajari</span>
              <span>·</span>
              <span><span class="dot dot-1"></span> Belum: <strong>${b1}</strong></span>
              <span><span class="dot dot-2"></span> Setengah: <strong>${b2}</strong></span>
              <span><span class="dot dot-3"></span> Hafal: <strong>${b3}</strong></span>
            </div>
          </div>

          <div class="summary-actions">
            <button type="button" class="btn" id="btn-shelf-add-card">
              + Tambah Kartu
            </button>
            <button type="button" class="btn" id="btn-shelf-dafstruk">
              Jelajahi Dafstruk ${singleSelectedBlok ? singleSelectedBlok.replace('blok_', 'Blok ').replace('_', '.') : ''}
            </button>
            <button type="button" class="btn btn-primary" id="btn-start-study" ${matchingCards.length === 0 ? 'disabled' : ''}>
              Mulai Belajar (${matchingCards.length}) →
            </button>
          </div>
        </div>
      </section>

      <footer style="padding:10px 20px 14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--ink-muted);">
        <span><strong>JAMES'S ANATOMY FLASH CARD</strong> · Netter's 4th Ed × TA2 2019 × Dafstruk FK Unsoed</span>
        <span>Ide oleh <strong>James</strong> · Developed by <strong>alchemist4real</strong></span>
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
  container.querySelector('#btn-shelf-dafstruk')?.addEventListener('click', () => {
    props.onOpenDafstrukForBlok(singleSelectedBlok);
  });
  container.querySelector('#btn-shelf-add-card')?.addEventListener('click', () => {
    props.onAddCardInCategory(singleSelectedTopo, singleSelectedBlok);
  });
}
