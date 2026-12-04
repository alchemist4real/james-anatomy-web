import type { AppView, FilterState, MasteryBox, SessionStats } from '../types';
import { computeSessionAccuracy } from '../core/leitner';
import { UI_ICONS } from './icons';

export interface TopDashboardProps {
  view: AppView;
  boxCounts: { box1: number; box2: number; box3: number; total: number };
  filter: FilterState;
  sessionStats: SessionStats;
  onGoCatalog: () => void;
  onToggleBoxFilter: (box: MasteryBox) => void;
  onToggleBelumHafal: () => void;
  onOpenDafstruk: () => void;
  onOpenQrSync: () => void;
  onOpenAddCard: () => void;
  onOpenExport: () => void;
  onOpenReset: () => void;
}

export function renderTopDashboard(container: HTMLElement, props: TopDashboardProps): void {
  const acc = computeSessionAccuracy(props.sessionStats);
  const reviewedCount =
    props.sessionStats.belum + props.sessionStats.setengah + props.sessionStats.hafal;

  container.innerHTML = `
    <header class="topbar" role="banner">
      <div class="topbar-left">
        <button type="button" class="brand-btn" id="btn-go-catalog" title="${props.view === 'study' ? 'Back to Catalog' : "JAMES'S ANATOMY"}">
          ${props.view === 'study' ? `${UI_ICONS.back}<span>Catalog</span>` : '<span>JA · ATLAS</span>'}
        </button>
      </div>

      <div class="topbar-center">
        <div class="box-pills" role="group" aria-label="Leitner Box Filter">
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 1 ? 'active' : ''}" data-box-pill="1" title="Box 1 · Unseen (${props.boxCounts.box1})">
            <span class="dot dot-1"></span> ${props.boxCounts.box1}
          </button>
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 2 ? 'active' : ''}" data-box-pill="2" title="Box 2 · Partial (${props.boxCounts.box2})">
            <span class="dot dot-2"></span> ${props.boxCounts.box2}
          </button>
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 3 ? 'active' : ''}" data-box-pill="3" title="Box 3 · Mastered (${props.boxCounts.box3})">
            <span class="dot dot-3"></span> ${props.boxCounts.box3}
          </button>
        </div>
        <span class="accuracy-chip tabular" title="Session accuracy${reviewedCount > 0 ? ` (${reviewedCount} cards)` : ''}">
          ${UI_ICONS.target} ${reviewedCount > 0 ? `${acc}%` : '—'}
        </span>
      </div>

      <div class="topbar-right">
        <button type="button" class="icon-btn ${props.filter.belumHafalOnly ? 'active' : ''}" id="btn-belum-hafal" title="Not Mastered Only (Box 1 + 2)" aria-label="Not Mastered">
          ${UI_ICONS.filter}
        </button>
        <button type="button" class="icon-btn" id="btn-open-dafstruk" title="Dafstruk Syllabus x TA2" aria-label="Dafstruk">
          ${UI_ICONS.book}
        </button>
        <button type="button" class="icon-btn" id="btn-qr-sync" title="QR Progress Sync" aria-label="QR Sync">
          ${UI_ICONS.qr}
        </button>
        <button type="button" class="icon-btn" id="btn-add-card" title="Add Card" aria-label="Add Card">
          ${UI_ICONS.plus}
        </button>
        <button type="button" class="icon-btn" id="btn-export" title="Export Anki (.apkg / .tsv)" aria-label="Export">
          ${UI_ICONS.download}
        </button>
        <button type="button" class="icon-btn" id="btn-reset" title="Reset Progress" aria-label="Reset">
          ${UI_ICONS.reset}
        </button>
      </div>
    </header>
  `;

  container.querySelector('#btn-go-catalog')?.addEventListener('click', props.onGoCatalog);
  container.querySelectorAll<HTMLButtonElement>('[data-box-pill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = Number(btn.dataset.boxPill) as MasteryBox;
      props.onToggleBoxFilter(box);
    });
  });
  container.querySelector('#btn-belum-hafal')?.addEventListener('click', props.onToggleBelumHafal);
  container.querySelector('#btn-open-dafstruk')?.addEventListener('click', props.onOpenDafstruk);
  container.querySelector('#btn-qr-sync')?.addEventListener('click', props.onOpenQrSync);
  container.querySelector('#btn-add-card')?.addEventListener('click', props.onOpenAddCard);
  container.querySelector('#btn-export')?.addEventListener('click', props.onOpenExport);
  container.querySelector('#btn-reset')?.addEventListener('click', props.onOpenReset);
}
