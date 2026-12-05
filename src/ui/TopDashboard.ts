import type { AppView, FilterState, MasteryBox, SessionStats, UserRole } from '../types';
import { escapeHtml } from '../core/dom';
import { computeSessionAccuracy } from '../core/leitner';
import { UI_ICONS } from './icons';

export interface TopDashboardAccountSummary {
  username: string;
  role: UserRole;
  liveStatus: 'offline' | 'syncing' | 'live';
  todaySeconds: number;
}

export interface TopDashboardProps {
  view: AppView;
  boxCounts: { box1: number; box2: number; box3: number; total: number };
  filter: FilterState;
  sessionStats: SessionStats;
  account?: TopDashboardAccountSummary | null;
  onGoCatalog: () => void;
  onToggleBoxFilter: (box: MasteryBox) => void;
  onToggleBelumHafal: () => void;
  onOpenDafstruk: () => void;
  onOpenQrSync: () => void;
  onOpenAddCard: () => void;
  onOpenExport: () => void;
  onOpenReset: () => void;
  onOpenAccount?: () => void;
  onOpenPrefs?: () => void;
  onOpenAdmin?: () => void;
  onStartTour?: () => void;
}

let cleanupMoreMenu: (() => void) | null = null;

function formatTodayMinutes(seconds: number): string {
  const mins = Math.max(0, Math.floor(seconds / 60));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  }
  return `${mins}m`;
}

export function renderTopDashboard(container: HTMLElement, props: TopDashboardProps): void {
  cleanupMoreMenu?.();
  cleanupMoreMenu = null;

  const acc = computeSessionAccuracy(props.sessionStats);
  const reviewedCount =
    props.sessionStats.belum + props.sessionStats.setengah + props.sessionStats.hafal;

  const account = props.account ?? null;
  const isAdmin = account?.role === 'admin';
  const accountInitial = account?.username?.trim().charAt(0).toUpperCase() || 'U';
  const accountTitle = account
    ? `${account.username} · Today ${formatTodayMinutes(account.todaySeconds)}`
    : 'Sign in or manage account';

  const liveStatus = account?.liveStatus ?? 'offline';
  const liveText = liveStatus === 'live' ? 'Live' : liveStatus === 'syncing' ? 'Sync' : 'Offline';
  const liveTitle =
    liveStatus === 'live'
      ? `Synced · Today ${formatTodayMinutes(account?.todaySeconds ?? 0)}`
      : liveStatus === 'syncing'
        ? 'Syncing progress...'
        : 'Offline mode';

  container.innerHTML = `
    <header class="topbar" role="banner">
      <div class="topbar-left">
        <button type="button" class="brand-btn ${props.view === 'catalog' ? 'brand-btn-logo' : ''}" id="btn-go-catalog" title="${props.view === 'study' ? 'Back to Catalog' : "JAMES'S ANATOMY"}" aria-label="${props.view === 'study' ? 'Back to Catalog' : "JAMES'S ANATOMY"}">
          ${props.view === 'study' ? `${UI_ICONS.back}<span>Catalog</span>` : UI_ICONS.brandJ}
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
        ${
          account
            ? `<span class="live-sync-dot is-${liveStatus}" title="${escapeHtml(liveTitle)}" aria-label="${escapeHtml(liveTitle)}">
                <span class="live-dot"></span>
                <span class="live-txt">${liveText}</span>
              </span>`
            : ''
        }
      </div>

      <div class="topbar-right">
        <button type="button" class="account-pill ${account ? '' : 'is-guest'}" id="btn-account" title="${escapeHtml(accountTitle)}" aria-label="${escapeHtml(accountTitle)}">
          ${
            account
              ? `<span class="account-avatar" aria-hidden="true">${escapeHtml(accountInitial)}</span><span class="account-name">${escapeHtml(account.username)}</span>`
              : `${UI_ICONS.user}<span class="account-name">Account</span>`
          }
        </button>
        <button type="button" class="icon-btn" id="btn-prefs" title="Theme & Display" aria-label="Theme & Display">
          ${UI_ICONS.sliders}
        </button>
        <button type="button" class="icon-btn" id="btn-open-dafstruk" title="Dafstruk Syllabus x TA2" aria-label="Dafstruk">
          ${UI_ICONS.book}
        </button>
        <button type="button" class="icon-btn" id="btn-add-card" title="Add Card" aria-label="Add Card">
          ${UI_ICONS.plus}
        </button>
        <button type="button" class="icon-btn" id="btn-export" title="Export Anki (.apkg / .tsv)" aria-label="Export">
          ${UI_ICONS.download}
        </button>
        <div class="topbar-more-wrap" id="topbar-more-wrap">
          <button type="button" class="icon-btn topbar-more-btn" id="btn-more-menu" title="More Actions" aria-label="More Actions" aria-haspopup="menu" aria-expanded="false">
            ${UI_ICONS.more}
          </button>
          <div class="topbar-more-menu" id="topbar-more-menu" role="menu">
            <button type="button" class="icon-btn topbar-more-item ${props.filter.belumHafalOnly ? 'active' : ''}" id="btn-belum-hafal" role="menuitem" title="Not Mastered Only (Box 1 + 2)" aria-label="Not Mastered">
              ${UI_ICONS.filter}<span class="more-item-label">Not Mastered</span>
            </button>
            <button type="button" class="icon-btn topbar-more-item" id="btn-qr-sync" role="menuitem" title="QR Progress Sync" aria-label="QR Sync">
              ${UI_ICONS.qr}<span class="more-item-label">QR Sync</span>
            </button>
            <button type="button" class="icon-btn topbar-more-item" id="btn-reset" role="menuitem" title="Reset Progress" aria-label="Reset">
              ${UI_ICONS.reset}<span class="more-item-label">Reset</span>
            </button>
            <button type="button" class="icon-btn topbar-more-item" id="btn-tour" role="menuitem" title="Guided Feature Tour" aria-label="Tour">
              ${UI_ICONS.help}<span class="more-item-label">Guided Tour</span>
            </button>
            ${
              isAdmin
                ? `<button type="button" class="icon-btn topbar-more-item" id="btn-admin" role="menuitem" title="Admin Dashboard" aria-label="Admin">
                    ${UI_ICONS.shield}<span class="more-item-label">Admin</span>
                  </button>`
                : ''
            }
          </div>
        </div>
      </div>
    </header>
  `;

  const moreWrap = container.querySelector<HTMLElement>('#topbar-more-wrap');
  const moreBtn = container.querySelector<HTMLButtonElement>('#btn-more-menu');

  const closeMoreMenu = () => {
    moreWrap?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  };

  if (moreWrap && moreBtn) {
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !moreWrap.classList.contains('open');
      moreWrap.classList.toggle('open', willOpen);
      moreBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    const onDocClick = (e: MouseEvent) => {
      if (!moreWrap.isConnected) {
        cleanupMoreMenu?.();
        cleanupMoreMenu = null;
        return;
      }
      if (!moreWrap.contains(e.target as Node)) {
        closeMoreMenu();
      }
    };

    const onDocKey = (e: KeyboardEvent) => {
      if (!moreWrap.isConnected) {
        cleanupMoreMenu?.();
        cleanupMoreMenu = null;
        return;
      }
      if (e.key === 'Escape') {
        closeMoreMenu();
      }
    };

    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKey);
    cleanupMoreMenu = () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
    };
  }

  container.querySelector('#btn-go-catalog')?.addEventListener('click', props.onGoCatalog);
  container.querySelectorAll<HTMLButtonElement>('[data-box-pill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = Number(btn.dataset.boxPill) as MasteryBox;
      props.onToggleBoxFilter(box);
    });
  });

  container.querySelector('#btn-account')?.addEventListener('click', () => props.onOpenAccount?.());
  container.querySelector('#btn-prefs')?.addEventListener('click', () => props.onOpenPrefs?.());
  container.querySelector('#btn-open-dafstruk')?.addEventListener('click', props.onOpenDafstruk);
  container.querySelector('#btn-add-card')?.addEventListener('click', props.onOpenAddCard);
  container.querySelector('#btn-export')?.addEventListener('click', props.onOpenExport);

  container.querySelector('#btn-belum-hafal')?.addEventListener('click', () => {
    closeMoreMenu();
    props.onToggleBelumHafal();
  });
  container.querySelector('#btn-qr-sync')?.addEventListener('click', () => {
    closeMoreMenu();
    props.onOpenQrSync();
  });
  container.querySelector('#btn-reset')?.addEventListener('click', () => {
    closeMoreMenu();
    props.onOpenReset();
  });
  container.querySelector('#btn-admin')?.addEventListener('click', () => {
    closeMoreMenu();
    props.onOpenAdmin?.();
  });
  container.querySelector('#btn-tour')?.addEventListener('click', () => {
    closeMoreMenu();
    props.onStartTour?.();
  });
}
