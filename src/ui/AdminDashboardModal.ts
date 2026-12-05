import type { AdminUserSummary, DailyActivityRecord } from '../types';
import { escapeHtml, trapFocus } from '../core/dom';
import { formatStudyDuration, getLocalDateKey } from '../core/accountClient';
import { createCustomSelect } from './CustomSelect';
import { UI_ICONS } from './icons';

export interface AdminDashboardModalOptions {
  loadUsers: () => Promise<AdminUserSummary[]>;
  currentUid: string;
  onClose: () => void;
}

type CustomSelectHandle = ReturnType<typeof createCustomSelect>;
type AdminFilterMode = 'all' | 'admins' | 'active_today';

const BASE_DECK_CARD_COUNT = 324;

function ensureAdminModalStyles(): void {
  if (document.getElementById('ja-admin-modal-css')) return;
  const style = document.createElement('style');
  style.id = 'ja-admin-modal-css';
  style.textContent = `
    .ja-adm-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .ja-adm-kpi {
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--cream);
      border: 1px solid var(--border);
      min-width: 0;
    }
    .ja-adm-kpi-val {
      font-size: 18px;
      font-weight: 700;
      color: var(--crimson);
      line-height: 1.15;
    }
    .ja-adm-kpi-lbl {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--ink-muted);
      margin-top: 3px;
    }
    .ja-adm-toolbar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(160px, 210px) auto;
      gap: 8px;
      align-items: center;
      margin-bottom: 12px;
    }
    .ja-adm-search {
      border: 1px solid var(--border-strong);
      background: var(--cream-bright);
      color: var(--ink);
      border-radius: var(--radius-pill);
      height: 38px;
      padding: 0 14px;
      font-size: 13px;
      width: 100%;
      min-width: 0;
    }
    .ja-adm-search:focus {
      outline: none;
      border-color: var(--crimson);
      box-shadow: 0 0 0 3px rgba(180, 0, 35, 0.14);
    }
    .ja-adm-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: min(54dvh, 480px);
      overflow-y: auto;
      overflow-x: hidden;
      padding-right: 2px;
    }
    .ja-adm-user-card {
      border: 1px solid var(--border-strong);
      background: var(--cream);
      border-radius: var(--radius-md);
      overflow: hidden;
      transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    .ja-adm-user-card.is-expanded {
      border-color: var(--crimson);
      background: var(--cream-bright);
      box-shadow: 0 6px 18px -10px rgba(28, 10, 14, 0.28);
    }
    .ja-adm-user-btn {
      width: 100%;
      border: none;
      background: transparent;
      color: inherit;
      padding: 11px 14px;
      text-align: left;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ja-adm-user-btn:hover {
      background: rgba(28, 10, 14, 0.025);
    }
    .ja-adm-user-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ja-adm-user-title {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .ja-adm-username {
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
      word-break: break-word;
    }
    .ja-adm-metrics {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
      font-size: 11.5px;
      color: var(--ink-secondary);
    }
    .ja-adm-metric {
      background: var(--cream-bright);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 5px 8px;
      min-width: 0;
    }
    .ja-adm-metric strong {
      display: block;
      color: var(--ink);
      font-size: 12px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ja-adm-metric span {
      display: block;
      font-size: 10px;
      color: var(--ink-muted);
    }
    .ja-adm-prog-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ja-adm-prog-bar {
      width: 100%;
      height: 7px;
      border-radius: var(--radius-pill);
      background: rgba(28, 10, 14, 0.08);
      overflow: hidden;
      display: flex;
    }
    .ja-adm-prog-legend {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 10.5px;
      font-weight: 600;
      color: var(--ink-muted);
    }
    .ja-adm-history {
      border-top: 1px solid var(--border);
      background: var(--cream);
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ja-adm-hist-row {
      display: grid;
      grid-template-columns: 92px 1fr auto;
      gap: 8px;
      align-items: center;
      font-size: 11.5px;
      padding: 6px 9px;
      border-radius: 8px;
      background: var(--cream-bright);
      border: 1px solid var(--border);
    }
    @media (max-width: 720px) {
      .ja-adm-kpis {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .ja-adm-toolbar {
        grid-template-columns: 1fr;
      }
      .ja-adm-metrics {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 480px) {
      .ja-adm-hist-row {
        grid-template-columns: 1fr;
        gap: 4px;
      }
    }
  `;
  document.head.appendChild(style);
}

function formatLastActive(ts: number): string {
  if (!ts) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function isUserActiveToday(user: AdminUserSummary, todayKey: string): boolean {
  if (user.todayReviewed > 0 || user.todayStudySeconds > 0) return true;
  const rec = user.dailyActivity[todayKey];
  return Boolean(rec && (rec.cardsReviewed > 0 || rec.studySeconds > 0));
}

function computeProgressPercentages(user: AdminUserSummary): {
  masteredPct: number;
  partialPct: number;
  unseenPct: number;
  unseenCount: number;
} {
  const total = Math.max(
    BASE_DECK_CARD_COUNT + user.privateCardCount,
    user.masteredCount + user.partialCount,
    1,
  );
  const unseenCount = Math.max(0, total - user.masteredCount - user.partialCount);
  const masteredPct = Math.round((user.masteredCount / total) * 100);
  const partialPct = Math.round((user.partialCount / total) * 100);
  const unseenPct = Math.max(0, 100 - masteredPct - partialPct);
  return { masteredPct, partialPct, unseenPct, unseenCount };
}

function sortDailyHistory(
  dailyActivity: Record<string, DailyActivityRecord>,
): Array<[string, DailyActivityRecord]> {
  return Object.entries(dailyActivity)
    .filter(([, rec]) => rec.cardsReviewed > 0 || rec.studySeconds > 0)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 14);
}

export function openAdminDashboardModal(opts: AdminDashboardModalOptions): () => void {
  ensureAdminModalStyles();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card wide';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  let users: AdminUserSummary[] = [];
  let isLoading = true;
  let loadError = '';
  let filterMode: AdminFilterMode = 'all';
  let searchQuery = '';
  const expandedUids = new Set<string>();
  const selectHandles: CustomSelectHandle[] = [];

  const destroySelects = () => {
    for (const h of selectHandles) h.destroy();
    selectHandles.length = 0;
  };

  cardEl.innerHTML = `
    <div class="modal-header">
      <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.shield}<span>Admin Analytics</span></h2>
      <button type="button" class="modal-close" id="adm-close">Close</button>
    </div>
    <div class="modal-body">
      <div class="ja-adm-kpis" id="adm-kpis"></div>
      <div class="ja-adm-toolbar">
        <input type="search" id="adm-search" class="ja-adm-search" placeholder="Search username..." />
        <div data-select-slot="adm-filter"></div>
        <button type="button" class="btn" id="adm-refresh" style="height:38px;padding:0 14px;">
          ${UI_ICONS.refresh}<span>Refresh</span>
        </button>
      </div>
      <div class="ja-adm-list" id="adm-user-list"></div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn" id="adm-done">Close</button>
    </div>
  `;

  const filterSelect = createCustomSelect({
    id: 'adm-filter',
    value: filterMode,
    ariaLabel: 'Filter Users',
    compact: true,
    options: [
      { value: 'all', label: 'All Users' },
      { value: 'admins', label: 'Admins' },
      { value: 'active_today', label: 'Active Today' },
    ],
    onChange: (val) => {
      filterMode = val as AdminFilterMode;
      renderUserList();
    },
  });
  cardEl.querySelector('[data-select-slot="adm-filter"]')?.replaceWith(filterSelect.root);
  selectHandles.push(filterSelect);

  const renderKpis = () => {
    const kpiEl = cardEl.querySelector<HTMLElement>('#adm-kpis');
    if (!kpiEl) return;
    const todayKey = getLocalDateKey();
    const activeToday = users.filter((u) => isUserActiveToday(u, todayKey)).length;
    const totalSecs = users.reduce((sum, u) => sum + u.totalStudySeconds, 0);
    const totalReviews = users.reduce((sum, u) => sum + u.totalReviewed, 0);

    kpiEl.innerHTML = `
      <div class="ja-adm-kpi">
        <div class="ja-adm-kpi-val tabular">${isLoading ? '—' : users.length}</div>
        <div class="ja-adm-kpi-lbl">Total Users</div>
      </div>
      <div class="ja-adm-kpi">
        <div class="ja-adm-kpi-val tabular">${isLoading ? '—' : activeToday}</div>
        <div class="ja-adm-kpi-lbl">Active Today</div>
      </div>
      <div class="ja-adm-kpi">
        <div class="ja-adm-kpi-val tabular">${isLoading ? '—' : escapeHtml(formatStudyDuration(totalSecs))}</div>
        <div class="ja-adm-kpi-lbl">Total Study</div>
      </div>
      <div class="ja-adm-kpi">
        <div class="ja-adm-kpi-val tabular">${isLoading ? '—' : totalReviews.toLocaleString()}</div>
        <div class="ja-adm-kpi-lbl">Total Reviews</div>
      </div>
    `;
  };

  const renderUserList = () => {
    const listEl = cardEl.querySelector<HTMLElement>('#adm-user-list');
    if (!listEl) return;

    if (isLoading) {
      listEl.innerHTML = `
        <div style="padding:28px 16px;text-align:center;color:var(--ink-muted);font-size:13px;font-weight:600;">
          Loading user analytics...
        </div>
      `;
      return;
    }

    if (loadError) {
      listEl.innerHTML = `
        <div style="padding:14px;border-radius:var(--radius-sm);background:rgba(180,0,35,0.10);border:1px solid var(--border-crimson);color:var(--crimson);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span style="font-size:12.5px;font-weight:700;">${escapeHtml(loadError)}</span>
          <button type="button" class="btn btn-primary" id="adm-retry" style="height:32px;padding:0 14px;font-size:12px;">Retry</button>
        </div>
      `;
      listEl.querySelector('#adm-retry')?.addEventListener('click', () => void fetchUsers());
      return;
    }

    const todayKey = getLocalDateKey();
    const q = searchQuery.trim().toLowerCase();
    const filtered = users
      .filter((u) => {
        if (filterMode === 'admins' && u.role !== 'admin') return false;
        if (filterMode === 'active_today' && !isUserActiveToday(u, todayKey)) return false;
        if (q && !u.username.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div style="padding:28px 16px;text-align:center;color:var(--ink-muted);font-size:13px;">
          No users match this filter.
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((u) => {
        const expanded = expandedUids.has(u.uid);
        const prog = computeProgressPercentages(u);
        const history = expanded ? sortDailyHistory(u.dailyActivity) : [];
        const isCurrent = u.uid === opts.currentUid;

        return `
          <div class="ja-adm-user-card ${expanded ? 'is-expanded' : ''}">
            <button type="button" class="ja-adm-user-btn" data-adm-toggle="${escapeHtml(u.uid)}" aria-expanded="${expanded}">
              <div class="ja-adm-user-top">
                <div class="ja-adm-user-title">
                  <span class="ja-adm-username">${escapeHtml(u.username)}</span>
                  ${isCurrent ? `<span class="badge badge-ochre">You</span>` : ''}
                  <span class="badge ${u.role === 'admin' ? 'badge-crimson' : 'badge-muted'}">
                    ${u.role === 'admin' ? 'Admin' : 'Student'}
                  </span>
                </div>
                <span style="font-size:11px;font-weight:600;color:var(--ink-muted);display:inline-flex;align-items:center;gap:4px;">
                  ${UI_ICONS.clock}
                  <span>${escapeHtml(formatLastActive(u.lastActiveAt))}</span>
                  ${UI_ICONS.chevronDown}
                </span>
              </div>

              <div class="ja-adm-metrics">
                <div class="ja-adm-metric">
                  <strong class="tabular">${escapeHtml(formatStudyDuration(u.todayStudySeconds))} · ${u.todayReviewed} rev</strong>
                  <span>Today</span>
                </div>
                <div class="ja-adm-metric">
                  <strong class="tabular">${escapeHtml(formatStudyDuration(u.totalStudySeconds))}</strong>
                  <span>Total Study</span>
                </div>
                <div class="ja-adm-metric">
                  <strong class="tabular">${u.totalReviewed.toLocaleString()}</strong>
                  <span>Total Reviews</span>
                </div>
                <div class="ja-adm-metric">
                  <strong class="tabular">${u.privateCardCount}</strong>
                  <span>Private Cards</span>
                </div>
              </div>

              <div class="ja-adm-prog-wrap">
                <div class="ja-adm-prog-bar" aria-label="Leitner mastery distribution">
                  <span class="microbar-seg-3" style="width:${prog.masteredPct}%;"></span>
                  <span class="microbar-seg-2" style="width:${prog.partialPct}%;"></span>
                  <span class="microbar-seg-1" style="width:${prog.unseenPct}%;"></span>
                </div>
                <div class="ja-adm-prog-legend tabular">
                  <span>Mastered ${prog.masteredPct}% (${u.masteredCount})</span>
                  <span>Partial ${prog.partialPct}% (${u.partialCount})</span>
                  <span>Unseen ${prog.unseenPct}% (${prog.unseenCount})</span>
                </div>
              </div>
            </button>

            ${
              expanded
                ? `<div class="ja-adm-history">
                    <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--ink-muted);">
                      Daily Activity Breakdown
                    </div>
                    ${
                      history.length === 0
                        ? `<div style="font-size:12px;color:var(--ink-muted);">No daily activity recorded yet.</div>`
                        : history
                            .map(
                              ([dateKey, rec]) => `
                              <div class="ja-adm-hist-row">
                                <strong class="tabular" style="color:var(--crimson);">${escapeHtml(dateKey)}</strong>
                                <span class="tabular" style="color:var(--ink);">
                                  ${escapeHtml(formatStudyDuration(rec.studySeconds))} · ${rec.cardsReviewed} reviews
                                </span>
                                <span class="tabular" style="color:var(--ink-muted);font-size:11px;">
                                  Mastered ${rec.masteredCount} · Partial ${rec.partialCount} · Again ${rec.againCount}
                                </span>
                              </div>
                            `,
                            )
                            .join('')
                    }
                  </div>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-adm-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.admToggle!;
        if (expandedUids.has(uid)) expandedUids.delete(uid);
        else expandedUids.add(uid);
        renderUserList();
      });
    });
  };

  const fetchUsers = async () => {
    const refreshBtn = cardEl.querySelector<HTMLButtonElement>('#adm-refresh');
    isLoading = true;
    loadError = '';
    if (refreshBtn) refreshBtn.disabled = true;
    renderKpis();
    renderUserList();
    try {
      users = await opts.loadUsers();
      isLoading = false;
    } catch (err) {
      isLoading = false;
      loadError = err instanceof Error ? err.message : 'Failed to load user analytics.';
    } finally {
      if (refreshBtn && refreshBtn.isConnected) refreshBtn.disabled = false;
      renderKpis();
      renderUserList();
    }
  };

  const searchEl = cardEl.querySelector<HTMLInputElement>('#adm-search');
  searchEl?.addEventListener('input', () => {
    searchQuery = searchEl.value;
    renderUserList();
  });

  cardEl.querySelector('#adm-refresh')?.addEventListener('click', () => {
    void fetchUsers();
  });

  const releaseFocus = trapFocus(cardEl);

  const close = () => {
    destroySelects();
    releaseFocus();
    backdrop.remove();
    opts.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  cardEl.querySelector('#adm-close')?.addEventListener('click', close);
  cardEl.querySelector('#adm-done')?.addEventListener('click', close);

  void fetchUsers();
  return close;
}
