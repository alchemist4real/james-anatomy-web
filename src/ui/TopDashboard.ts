import type { AppView, FilterState, MasteryBox, SessionStats } from '../types';
import { computeSessionAccuracy } from '../core/leitner';

export interface TopDashboardProps {
  view: AppView;
  boxCounts: { box1: number; box2: number; box3: number; total: number };
  filter: FilterState;
  sessionStats: SessionStats;
  onGoCatalog: () => void;
  onToggleBoxFilter: (box: MasteryBox) => void;
  onToggleBelumHafal: () => void;
  onOpenDafstruk: () => void;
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
        <button type="button" class="brand-btn" id="btn-go-catalog" title="Kembali ke Katalog Rak Buku">
          <span>JAMES'S ANATOMY</span>
          ${props.view === 'study' ? '<span>· Katalog</span>' : ''}
        </button>
      </div>

      <div class="topbar-center">
        <div class="box-pills" role="group" aria-label="Filter Box Leitner">
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 1 ? 'active' : ''}" data-box-pill="1" title="Filter Box 1: Belum">
            <span class="dot dot-1"></span> Belum: ${props.boxCounts.box1}
          </button>
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 2 ? 'active' : ''}" data-box-pill="2" title="Filter Box 2: Setengah">
            <span class="dot dot-2"></span> Setengah: ${props.boxCounts.box2}
          </button>
          <button type="button" class="box-pill tabular ${props.filter.boxFilter === 3 ? 'active' : ''}" data-box-pill="3" title="Filter Box 3: Hafal">
            <span class="dot dot-3"></span> Hafal: ${props.boxCounts.box3}
          </button>
        </div>
        <span class="accuracy-chip tabular" title="Akurasi berbobot sesi aktif">
          Akurasi: ${reviewedCount > 0 ? `${acc}% (${reviewedCount})` : '—'}
        </span>
      </div>

      <div class="topbar-right">
        <button type="button" class="btn-top ${props.filter.belumHafalOnly ? 'active' : ''}" id="btn-belum-hafal" title="Hanya Box 1 + Box 2">
          Belum Hafal
        </button>
        <button type="button" class="btn-top" id="btn-open-dafstruk" title="Jelajahi Dafstruk FK Unsoed x TA2">
          Dafstruk
        </button>
        <button type="button" class="btn-top" id="btn-add-card">+ Kartu</button>
        <button type="button" class="btn-top" id="btn-export">Ekspor</button>
        <button type="button" class="btn-top" id="btn-reset">Reset</button>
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
  container.querySelector('#btn-add-card')?.addEventListener('click', props.onOpenAddCard);
  container.querySelector('#btn-export')?.addEventListener('click', props.onOpenExport);
  container.querySelector('#btn-reset')?.addEventListener('click', props.onOpenReset);
}
