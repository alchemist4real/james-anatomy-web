import type {
  Card,
  DafstrukDataset,
  DafstrukEntry,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { escapeHtml, trapFocus } from '../core/dom';
import { UI_ICONS } from './icons';

export interface DafstrukExplorerProps {
  dataset: DafstrukDataset;
  taxonomy: TaxonomyData;
  existingCards: Card[];
  initialBlokId?: UnsoedBlokId;
  onJumpToNetterCard: (cardId: string) => void;
  onPromoteEntryToCard: (blokId: UnsoedBlokId, entry: DafstrukEntry) => void;
  onBatchPromoteBlokOnly: (blokId: UnsoedBlokId, entries: DafstrukEntry[]) => Promise<void>;
  onClose: () => void;
}

export function openDafstrukExplorerModal(props: DafstrukExplorerProps): () => void {
  const blokKeys = Object.keys(props.dataset.bloks);
  let activeBlok: UnsoedBlokId =
    props.initialBlokId && props.dataset.bloks[props.initialBlokId]
      ? props.initialBlokId
      : (blokKeys[0] as UnsoedBlokId);
  let activePraktikum = 'ALL';
  let coverageMode: 'all' | 'dafstruk_only' | 'both' = 'all';
  let query = '';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `<div class="modal-card wide" id="daf-modal-card"></div>`;
  document.body.appendChild(backdrop);

  const cardEl = backdrop.querySelector<HTMLElement>('#daf-modal-card')!;
  let releaseFocus: (() => void) | null = null;

  const existingIds = () =>
    new Set(props.existingCards.filter((c) => c.deletedAt === null).map((c) => c.id));

  const getFilteredRows = () => {
    const blokData = props.dataset.bloks[activeBlok];
    const q = query.trim().toLowerCase();
    const leafEntries = blokData.entries.filter((e) => e.isLeaf);
    const filtered = leafEntries.filter((e) => {
      if (activePraktikum !== 'ALL' && (e.praktikum || '') !== activePraktikum) return false;
      if (coverageMode === 'dafstruk_only' && e.coverageStatus !== 'DAFSTRUK_ONLY') return false;
      if (coverageMode === 'both' && e.coverageStatus !== 'BOTH_NETTER_AND_DAFSTRUK') return false;
      if (!q) return true;
      return `${e.struktur} ${e.ta2Latin ?? ''} ${e.topik ?? ''} ${e.praktikum ?? ''}`
        .toLowerCase()
        .includes(q);
    });
    const promotedSet = existingIds();
    const dafOnlyEntries = filtered.filter(
      (e) => e.coverageStatus === 'DAFSTRUK_ONLY' && !promotedSet.has(`DAF-${e.id}`),
    );
    return { leafEntries, filtered, promotedSet, dafOnlyEntries };
  };

  const updateTableRows = () => {
    const tbody = cardEl.querySelector<HTMLElement>('#daf-tbody');
    const countEl = cardEl.querySelector<HTMLElement>('#daf-count');
    const noteEl = cardEl.querySelector<HTMLElement>('#daf-trunc-note');
    const batchBtn = cardEl.querySelector<HTMLButtonElement>('#daf-batch-promote');
    if (!tbody || !countEl || !batchBtn) return;

    const { filtered, promotedSet, dafOnlyEntries } = getFilteredRows();
    countEl.innerHTML = `<strong>${filtered.length}</strong> items · TA2`;
    batchBtn.innerHTML = `${UI_ICONS.plus}<span>Create Cards (${dafOnlyEntries.length})</span>`;
    batchBtn.disabled = dafOnlyEntries.length === 0;

    tbody.innerHTML = filtered
      .slice(0, 250)
      .map((e) => {
        const isPromoted = promotedSet.has(`DAF-${e.id}`);
        const refsHtml =
          e.netterRefs.length > 0
            ? e.netterRefs
                .slice(0, 4)
                .map(
                  (cid) =>
                    `<button type="button" class="badge badge-green" data-jump-card="${escapeHtml(cid)}" style="cursor:pointer;margin:1px;">${escapeHtml(cid)}</button>`,
                )
                .join(' ')
            : `<span class="badge badge-ochre">Dafstruk Only</span>`;

        return `
          <tr>
            <td>
              <div style="font-weight:700;">${escapeHtml(e.praktikum || '-')}</div>
              <div style="font-size:11px;color:var(--ink-muted);">Station ${escapeHtml(e.stase || '-')} · ${escapeHtml(e.topik || '')}</div>
            </td>
            <td>${escapeHtml(e.struktur)}</td>
            <td>
              <strong>${escapeHtml(e.ta2Latin || e.struktur)}</strong>
              ${e.ta2Id ? `<span class="badge badge-muted tabular">TA2 #${e.ta2Id}</span>` : ''}
              ${e.correctionNote ? `<div style="font-size:11px;color:var(--crimson);margin-top:2px;">Fix: ${escapeHtml(e.correctionNote)}</div>` : ''}
            </td>
            <td>${refsHtml}</td>
            <td>
              ${
                isPromoted
                  ? `<button type="button" class="btn" style="height:30px;padding:0 10px;font-size:11px;" data-jump-card="DAF-${escapeHtml(e.id)}">Open</button>`
                  : `<button type="button" class="btn" style="height:30px;padding:0 10px;font-size:11px;" data-promote-id="${escapeHtml(e.id)}">+ Card</button>`
              }
            </td>
          </tr>
        `;
      })
      .join('');

    if (noteEl) {
      noteEl.textContent =
        filtered.length > 250
          ? `Showing first 250 of ${filtered.length} rows. Refine search to narrow results.`
          : '';
    }

    tbody.querySelectorAll<HTMLButtonElement>('[data-jump-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.jumpCard!;
        close();
        props.onJumpToNetterCard(cid);
      });
    });

    tbody.querySelectorAll<HTMLButtonElement>('[data-promote-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eid = btn.dataset.promoteId!;
        const entry = props.dataset.bloks[activeBlok].entries.find((x) => x.id === eid);
        if (entry) {
          props.onPromoteEntryToCard(activeBlok, entry);
          updateTableRows();
        }
      });
    });
  };

  const renderShell = () => {
    const blokData = props.dataset.bloks[activeBlok];
    const praktikums = Array.from(
      new Set(blokData.entries.map((e) => e.praktikum).filter((p): p is string => Boolean(p))),
    );
    if (activePraktikum !== 'ALL' && !praktikums.includes(activePraktikum)) {
      activePraktikum = 'ALL';
    }

    cardEl.innerHTML = `
      <div class="modal-header">
        <h2>Dafstruk Syllabus × TA2 2019</h2>
        <button type="button" class="modal-close" id="daf-close">Close</button>
      </div>
      <div class="modal-body">
        <div class="daf-explorer-toolbar">
          <div class="daf-toolbar-line">
            <select id="daf-blok-select" style="font-weight:700;">
              ${blokKeys
                .map((bk) => {
                  const meta = props.taxonomy.unsoedBloks.find((b) => b.id === bk);
                  const bd = props.dataset.bloks[bk];
                  return `<option value="${escapeHtml(bk)}" ${bk === activeBlok ? 'selected' : ''}>
                    ${escapeHtml(meta?.code ?? bk)} · ${escapeHtml(meta?.title ?? '')} (${bd.bothCount} Netter / ${bd.dafstrukOnlyCount} Only)
                  </option>`;
                })
                .join('')}
            </select>

            <select id="daf-prak-select">
              <option value="ALL">All Sub-Bloks / Labs (${praktikums.length})</option>
              ${praktikums
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p)}" ${p === activePraktikum ? 'selected' : ''}>${escapeHtml(p)}</option>`,
                )
                .join('')}
            </select>

            <select id="daf-cov-select">
              <option value="all" ${coverageMode === 'all' ? 'selected' : ''}>All Items</option>
              <option value="dafstruk_only" ${coverageMode === 'dafstruk_only' ? 'selected' : ''}>Dafstruk Only</option>
              <option value="both" ${coverageMode === 'both' ? 'selected' : ''}>Netter + Dafstruk</option>
            </select>
          </div>

          <div class="daf-toolbar-line-2">
            <input type="search" id="daf-search" class="search-input" placeholder="Search structure, TA2, or station..." value="${escapeHtml(query)}" />
            <div id="daf-count" class="tabular"></div>
            <button type="button" class="btn btn-primary" id="daf-batch-promote"></button>
          </div>
        </div>

        <div class="daf-table-wrap">
          <table class="daf-table">
            <thead>
              <tr>
                <th>Lab / Station</th>
                <th>Original Term</th>
                <th>TA2 2019 Latin</th>
                <th>Netter Refs</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="daf-tbody"></tbody>
          </table>
          <div id="daf-trunc-note" style="padding:6px 10px;font-size:11px;color:var(--ink-muted);"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="daf-footer-close">Done</button>
      </div>
    `;

    cardEl.querySelector('#daf-close')?.addEventListener('click', close);
    cardEl.querySelector('#daf-footer-close')?.addEventListener('click', close);

    cardEl.querySelector<HTMLSelectElement>('#daf-blok-select')?.addEventListener('change', (ev) => {
      activeBlok = (ev.target as HTMLSelectElement).value as UnsoedBlokId;
      activePraktikum = 'ALL';
      renderShell();
    });

    cardEl.querySelector<HTMLSelectElement>('#daf-prak-select')?.addEventListener('change', (ev) => {
      activePraktikum = (ev.target as HTMLSelectElement).value;
      updateTableRows();
    });

    cardEl.querySelector<HTMLSelectElement>('#daf-cov-select')?.addEventListener('change', (ev) => {
      coverageMode = (ev.target as HTMLSelectElement).value as typeof coverageMode;
      updateTableRows();
    });

    const searchEl = cardEl.querySelector<HTMLInputElement>('#daf-search');
    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      updateTableRows();
    });

    cardEl.querySelector('#daf-batch-promote')?.addEventListener('click', async () => {
      const { dafOnlyEntries } = getFilteredRows();
      await props.onBatchPromoteBlokOnly(activeBlok, dafOnlyEntries);
      updateTableRows();
    });

    updateTableRows();
    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    releaseFocus?.();
    backdrop.remove();
    props.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  renderShell();
  return close;
}
