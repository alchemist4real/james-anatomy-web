import type {
  Card,
  DafstrukDataset,
  DafstrukEntry,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { escapeHtml, trapFocus } from '../core/dom';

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
    countEl.innerHTML = `Menampilkan <strong>${filtered.length}</strong> struktur daun. Istilah dinormalisasi ke <strong>TA2 2019</strong>.`;
    batchBtn.textContent = `+ Jadikan Kartu Semua Dafstruk-Only (${dafOnlyEntries.length})`;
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
            : `<span class="badge badge-ochre">Eksklusif Dafstruk</span>`;

        return `
          <tr>
            <td>
              <div style="font-weight:700;">${escapeHtml(e.praktikum || '-')}</div>
              <div style="font-size:11px;color:var(--ink-muted);">Stase ${escapeHtml(e.stase || '-')} · ${escapeHtml(e.topik || '')}</div>
            </td>
            <td>${escapeHtml(e.struktur)}</td>
            <td>
              <strong>${escapeHtml(e.ta2Latin || e.struktur)}</strong>
              ${e.ta2Id ? `<span class="badge badge-muted tabular">TA2 #${e.ta2Id}</span>` : ''}
              ${e.correctionNote ? `<div style="font-size:11px;color:var(--crimson);margin-top:2px;">Koreksi: ${escapeHtml(e.correctionNote)}</div>` : ''}
            </td>
            <td>${refsHtml}</td>
            <td>
              ${
                isPromoted
                  ? `<button type="button" class="btn" style="padding:3px 7px;font-size:11px;" data-jump-card="DAF-${escapeHtml(e.id)}">Buka Kartu</button>`
                  : `<button type="button" class="btn" style="padding:3px 7px;font-size:11px;" data-promote-id="${escapeHtml(e.id)}">+ Kartu</button>`
              }
            </td>
          </tr>
        `;
      })
      .join('');

    if (noteEl) {
      noteEl.textContent =
        filtered.length > 250
          ? `Menampilkan 250 baris pertama dari ${filtered.length} hasil. Gunakan pencarian untuk menyaring lebih spesifik.`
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
        <h2>Dafstruk FK Unsoed × TA2 2019 — Pelengkap Netter</h2>
        <button type="button" class="modal-close" id="daf-close">Tutup (Esc)</button>
      </div>
      <div class="modal-body">
        <div class="daf-explorer-toolbar">
          <select id="daf-blok-select" style="border:1px solid var(--border-strong);background:#fff9eb;padding:6px 9px;border-radius:3px;font-size:12px;font-weight:700;">
            ${blokKeys
              .map((bk) => {
                const meta = props.taxonomy.unsoedBloks.find((b) => b.id === bk);
                const bd = props.dataset.bloks[bk];
                return `<option value="${escapeHtml(bk)}" ${bk === activeBlok ? 'selected' : ''}>
                  ${escapeHtml(meta?.code ?? bk)} · ${escapeHtml(meta?.title ?? '')} (${bd.bothCount} Netter / ${bd.dafstrukOnlyCount} Eksklusif)
                </option>`;
              })
              .join('')}
          </select>

          <select id="daf-prak-select" style="border:1px solid var(--border-strong);background:#fff9eb;padding:6px 9px;border-radius:3px;font-size:12px;">
            <option value="ALL">Semua Sub-Blok / Praktikum (${praktikums.length})</option>
            ${praktikums
              .map(
                (p) =>
                  `<option value="${escapeHtml(p)}" ${p === activePraktikum ? 'selected' : ''}>${escapeHtml(p)}</option>`,
              )
              .join('')}
          </select>

          <select id="daf-cov-select" style="border:1px solid var(--border-strong);background:#fff9eb;padding:6px 9px;border-radius:3px;font-size:12px;">
            <option value="all" ${coverageMode === 'all' ? 'selected' : ''}>Semua Struktur</option>
            <option value="dafstruk_only" ${coverageMode === 'dafstruk_only' ? 'selected' : ''}>Hanya di Dafstruk / Belum di Netter</option>
            <option value="both" ${coverageMode === 'both' ? 'selected' : ''}>Ada di Netter & Dafstruk</option>
          </select>

          <input type="search" id="daf-search" class="search-input" placeholder="Cari struktur, TA2, atau stase..." value="${escapeHtml(query)}" />
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap;">
          <div id="daf-count" style="font-size:12px;color:var(--ink-muted);"></div>
          <button type="button" class="btn btn-primary" id="daf-batch-promote"></button>
        </div>

        <div class="daf-table-wrap">
          <table class="daf-table">
            <thead>
              <tr>
                <th>Praktikum / Stase</th>
                <th>Dafstruk Asli</th>
                <th>Terminologia Anatomica (TA2 2019)</th>
                <th>Status & Referensi Netter</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody id="daf-tbody"></tbody>
          </table>
          <div id="daf-trunc-note" style="padding:6px 10px;font-size:11px;color:var(--ink-muted);"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="daf-footer-close">Selesai</button>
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
