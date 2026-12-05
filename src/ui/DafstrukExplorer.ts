import type {
  Card,
  DafstrukDataset,
  DafstrukEntry,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { escapeHtml, trapFocus } from '../core/dom';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { UI_ICONS } from './icons';

export interface DafstrukExplorerProps {
  dataset: DafstrukDataset;
  taxonomy: TaxonomyData;
  existingCards: Card[];
  initialBlokId?: UnsoedBlokId;
  onJumpToNetterCard: (cardId: string) => void;
  onCreateCardFromEntry: (blokId: UnsoedBlokId, entry?: DafstrukEntry) => void;
  onClose: () => void;
}

const BOX_LABEL: Record<number, string> = {
  1: 'Unseen',
  2: 'Partial',
  3: 'Mastered',
};

export function openDafstrukExplorerModal(props: DafstrukExplorerProps): () => void {
  const blokKeys = Object.keys(props.dataset.bloks);
  let activeBlok: UnsoedBlokId =
    props.initialBlokId && props.dataset.bloks[props.initialBlokId]
      ? props.initialBlokId
      : (blokKeys[0] as UnsoedBlokId);
  let activePraktikum = 'ALL';
  let coverageMode: 'all' | 'dafstruk_only' | 'both' = 'all';
  let query = '';
  let selectedEntryId: string | null = null;
  let mobileDetailOpen = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `<div class="modal-card wide" id="daf-modal-card"></div>`;
  document.body.appendChild(backdrop);

  const cardEl = backdrop.querySelector<HTMLElement>('#daf-modal-card')!;
  let releaseFocus: (() => void) | null = null;

  const activeCardMap = () => {
    const map = new Map<string, Card>();
    for (const c of props.existingCards) {
      if (c.deletedAt === null) map.set(c.id, c);
    }
    return map;
  };

  const getFilteredEntries = () => {
    const blokData = props.dataset.bloks[activeBlok];
    const q = query.trim().toLowerCase();
    const leafEntries = blokData.entries.filter((e) => e.isLeaf);
    return leafEntries.filter((e) => {
      if (activePraktikum !== 'ALL' && (e.praktikum || '') !== activePraktikum) return false;
      if (coverageMode === 'dafstruk_only' && e.coverageStatus !== 'DAFSTRUK_ONLY') return false;
      if (coverageMode === 'both' && e.coverageStatus !== 'BOTH_NETTER_AND_DAFSTRUK') return false;
      if (!q) return true;
      return `${e.struktur} ${e.ta2Latin ?? ''} ${e.ta2English ?? ''} ${e.topik ?? ''} ${e.praktikum ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  };

  const findRelatedCards = (entry: DafstrukEntry, cardMap: Map<string, Card>): Card[] => {
    const seen = new Set<string>();
    const results: Card[] = [];

    const pushIfFound = (cid: string) => {
      if (seen.has(cid)) return;
      const c = cardMap.get(cid);
      if (c) {
        seen.add(cid);
        results.push(c);
      }
    };

    for (const cid of entry.netterRefs) pushIfFound(cid);
    pushIfFound(`DAF-${entry.id}`);

    // Also include custom/repo cards matching term name
    const ta2Needle = (entry.ta2Latin || '').trim().toLowerCase();
    const origNeedle = entry.struktur.trim().toLowerCase();
    for (const c of cardMap.values()) {
      if (seen.has(c.id) || c.origin !== 'custom') continue;
      const hay = `${c.back.titleTa2Converted} ${c.back.titleSourceEn} ${c.back.commentBlock ?? ''}`.toLowerCase();
      if ((ta2Needle.length >= 4 && hay.includes(ta2Needle)) || (origNeedle.length >= 4 && hay.includes(origNeedle))) {
        seen.add(c.id);
        results.push(c);
      }
    }
    return results;
  };

  const findNearestBlokCards = (entry: DafstrukEntry, cardMap: Map<string, Card>): Card[] => {
    const words = `${entry.ta2Latin || ''} ${entry.ta2English || ''} ${entry.topik || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const pool = Array.from(cardMap.values()).filter((c) => c.unsoedBlokIds.includes(activeBlok));
    if (words.length === 0) return pool.slice(0, 4);

    const scored = pool
      .map((c) => {
        const hay = `${c.back.titleTa2Converted} ${c.back.titleSourceEn} ${c.back.labelAnswers
          .map((l) => `${l.ta2LatinDisplay} ${l.sourceTextEn}`)
          .join(' ')}`.toLowerCase();
        let score = 0;
        for (const w of words) {
          if (hay.includes(w)) score++;
        }
        return { c, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    return (scored.length > 0 ? scored.map((s) => s.c) : pool).slice(0, 4);
  };

  const hydrateThumbs = (container: HTMLElement, cards: Card[]) => {
    const byId = new Map(cards.map((c) => [c.id, c]));
    container.querySelectorAll<HTMLImageElement>('img[data-thumb-cid]').forEach((imgEl) => {
      const cid = imgEl.dataset.thumbCid!;
      const card = byId.get(cid);
      const ref = card?.front.images[0];
      if (!ref) return;
      imgEl.onerror = () => {
        const fb = resolveMountFallbackUrl(ref);
        if (fb && imgEl.src !== fb) imgEl.src = fb;
      };
      void resolveCardImageSrc(ref)
        .then((src) => {
          if (imgEl.isConnected) imgEl.src = src;
        })
        .catch(() => {});
    });
  };

  const renderCardPreviewList = (cards: Card[]) =>
    cards
      .map((c) => {
        const thumbRef = c.front.images[0];
        const sec = props.taxonomy.topography.find((t) => t.id === c.topographyNodeId)?.code ?? c.topographyNodeId;
        const box = c.leitner.box;
        return `
          <div class="related-card-item">
            ${
              thumbRef
                ? `<img class="related-card-thumb" data-thumb-cid="${escapeHtml(c.id)}" alt="${escapeHtml(c.back.titleTa2Converted)}" loading="lazy" />`
                : `<div class="related-card-thumb" style="display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:var(--crimson);">TEXT</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:13px;color:var(--ink);word-break:break-word;">
                ${escapeHtml(c.back.titleTa2Converted)}
              </div>
              <div style="font-size:11.5px;color:var(--ink-muted);margin-top:2px;word-break:break-word;">
                ${escapeHtml(c.back.titleSourceEn)} · ${escapeHtml(c.id)} · ${escapeHtml(sec)}
              </div>
              <div style="margin-top:5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge badge-muted" style="gap:5px;">
                  <span class="dot dot-${box}"></span>${BOX_LABEL[box]}
                </span>
                ${c.origin === 'custom' ? `<span class="badge badge-crimson">Custom</span>` : ''}
              </div>
            </div>
            <button type="button" class="btn btn-primary" style="height:32px;padding:0 12px;font-size:12px;flex-shrink:0;" data-jump-card="${escapeHtml(c.id)}">
              Study ${UI_ICONS.arrowRight}
            </button>
          </div>
        `;
      })
      .join('');

  const renderDetailPane = (filtered: DafstrukEntry[], cardMap: Map<string, Card>) => {
    const layoutEl = cardEl.querySelector<HTMLElement>('#daf-glossary-layout');
    const detailPane = cardEl.querySelector<HTMLElement>('#daf-detail-pane');
    if (!layoutEl || !detailPane) return;

    layoutEl.classList.toggle('detail-open', mobileDetailOpen);

    const entry = filtered.find((e) => e.id === selectedEntryId) ?? null;
    if (!entry) {
      detailPane.innerHTML = `
        <div style="margin:auto;text-align:center;color:var(--ink-muted);padding:20px;">
          <div style="font-weight:700;color:var(--ink);margin-bottom:6px;">Select a Term</div>
          <div style="font-size:12.5px;">Tap any structure from the glossary list to inspect TA2 Latin notes and related flashcards.</div>
        </div>
      `;
      return;
    }

    const relatedCards = findRelatedCards(entry, cardMap);
    const nearestCards = relatedCards.length === 0 ? findNearestBlokCards(entry, cardMap) : [];
    const shownCards = [...relatedCards, ...nearestCards];

    detailPane.innerHTML = `
      <button type="button" class="btn glossary-mobile-back" id="daf-mobile-back">
        ${UI_ICONS.back}<span>Back to Terms</span>
      </button>

      <div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          ${entry.ta2Id ? `<span class="badge badge-crimson tabular">TA2 #${entry.ta2Id}</span>` : ''}
          ${entry.stase ? `<span class="badge badge-muted">Station ${escapeHtml(entry.stase)}</span>` : ''}
          <span class="badge ${relatedCards.length > 0 ? 'badge-green' : 'badge-ochre'}">
            ${relatedCards.length > 0 ? `${relatedCards.length} Linked Card${relatedCards.length > 1 ? 's' : ''}` : 'Syllabus Only'}
          </span>
        </div>

        <h3 style="margin:0;font-size:18px;line-height:1.25;color:var(--crimson);">
          ${escapeHtml(entry.ta2Latin || entry.struktur)}
        </h3>
        ${
          entry.ta2Latin && entry.ta2Latin !== entry.struktur
            ? `<div style="font-size:12.5px;color:var(--ink);margin-top:4px;"><strong>Dafstruk:</strong> ${escapeHtml(entry.struktur)}</div>`
            : ''
        }
        ${
          entry.ta2English
            ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">English: ${escapeHtml(entry.ta2English)}</div>`
            : ''
        }
        <div style="font-size:11.5px;color:var(--ink-muted);margin-top:6px;">
          ${escapeHtml(entry.praktikum || 'Lab')}${entry.topik ? ` · ${escapeHtml(entry.topik)}` : ''}${entry.subtopik ? ` · ${escapeHtml(entry.subtopik)}` : ''}
        </div>
        ${
          entry.correctionNote
            ? `<div style="margin-top:8px;padding:7px 10px;border-radius:var(--radius-sm);background:var(--cream-bright);border:1px solid var(--border-crimson);font-size:11.5px;color:var(--crimson);">
                <strong>TA2 Note:</strong> ${escapeHtml(entry.correctionNote)}
              </div>`
            : ''
        }
      </div>

      <div style="border-top:1px solid var(--border-crimson);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink);">
            ${relatedCards.length > 0 ? 'Related Flashcards' : 'Nearest Cards in Blok'}
          </strong>
          <button type="button" class="btn" id="daf-create-for-term" style="height:30px;padding:0 10px;font-size:11.5px;">
            ${UI_ICONS.plus}<span>Add Card to Repo</span>
          </button>
        </div>

        ${
          shownCards.length > 0
            ? `<div style="display:flex;flex-direction:column;gap:8px;">${renderCardPreviewList(shownCards)}</div>`
            : `<div style="font-size:12.5px;color:var(--ink-muted);padding:10px 0;">No cards linked yet. Click <strong>Add Card to Repo</strong> above to create a repo flashcard for this structure.</div>`
        }
      </div>
    `;

    hydrateThumbs(detailPane, shownCards);

    detailPane.querySelector('#daf-mobile-back')?.addEventListener('click', () => {
      mobileDetailOpen = false;
      layoutEl.classList.remove('detail-open');
    });

    detailPane.querySelectorAll<HTMLButtonElement>('[data-jump-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.jumpCard!;
        close();
        props.onJumpToNetterCard(cid);
      });
    });

    detailPane.querySelector('#daf-create-for-term')?.addEventListener('click', () => {
      const targetEntry = entry;
      close();
      props.onCreateCardFromEntry(activeBlok, targetEntry);
    });
  };

  const updateGlossary = () => {
    const listPane = cardEl.querySelector<HTMLElement>('#daf-list-pane');
    const countEl = cardEl.querySelector<HTMLElement>('#daf-count');
    if (!listPane || !countEl) return;

    const filtered = getFilteredEntries();
    const cardMap = activeCardMap();

    countEl.innerHTML = `<strong>${filtered.length}</strong> terms · TA2`;

    if (!selectedEntryId || !filtered.some((e) => e.id === selectedEntryId)) {
      selectedEntryId = window.innerWidth > 820 && filtered.length > 0 ? filtered[0].id : null;
      if (!selectedEntryId) mobileDetailOpen = false;
    }

    if (filtered.length === 0) {
      listPane.innerHTML = `
        <div style="padding:28px 16px;text-align:center;color:var(--ink-muted);font-size:13px;">
          No terms match this search or filter.
        </div>
      `;
      renderDetailPane(filtered, cardMap);
      return;
    }

    // Group chronologically by Lab / Topic for readable index browsing
    const capped = filtered.slice(0, 350);
    const groups = new Map<string, DafstrukEntry[]>();
    for (const e of capped) {
      const gKey = [e.praktikum || 'General', e.topik || ''].filter(Boolean).join(' · ');
      const arr = groups.get(gKey) ?? [];
      arr.push(e);
      groups.set(gKey, arr);
    }

    let html = '';
    for (const [gTitle, items] of groups.entries()) {
      html += `<div class="glossary-group-hdr">${escapeHtml(gTitle)} (${items.length})</div>`;
      html += items
        .map((e) => {
          const relCount = findRelatedCards(e, cardMap).length;
          const active = e.id === selectedEntryId;
          const origDiff = e.ta2Latin && e.ta2Latin !== e.struktur;
          return `
            <button type="button" class="glossary-item ${active ? 'active' : ''}" data-entry-id="${escapeHtml(e.id)}">
              <div style="min-width:0;flex:1;">
                <div class="glossary-term-ta2">${escapeHtml(e.ta2Latin || e.struktur)}</div>
                <div class="glossary-term-orig">
                  ${origDiff ? `${escapeHtml(e.struktur)} · ` : ''}Station ${escapeHtml(e.stase || '-')}
                  ${e.ta2Id ? ` · TA2 #${e.ta2Id}` : ''}
                </div>
              </div>
              <span class="badge ${relCount > 0 ? 'badge-green' : 'badge-ochre'}" style="flex-shrink:0;">
                ${relCount > 0 ? `${relCount} card${relCount > 1 ? 's' : ''}` : 'Syllabus'}
              </span>
            </button>
          `;
        })
        .join('');
    }

    if (filtered.length > 350) {
      html += `<div style="padding:10px 12px;font-size:11px;color:var(--ink-muted);">Showing first 350 of ${filtered.length} terms. Type to narrow search.</div>`;
    }

    listPane.innerHTML = html;

    listPane.querySelectorAll<HTMLButtonElement>('[data-entry-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedEntryId = btn.dataset.entryId!;
        mobileDetailOpen = true;
        listPane.querySelectorAll('.glossary-item.active').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        renderDetailPane(filtered, cardMap);
      });
    });

    renderDetailPane(filtered, cardMap);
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
        <h2>Dafstruk Glossary × TA2 2019</h2>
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
                    ${escapeHtml(meta?.code ?? bk)} · ${escapeHtml(meta?.title ?? '')} (${bd.bothCount} linked)
                  </option>`;
                })
                .join('')}
            </select>

            <select id="daf-prak-select">
              <option value="ALL">All Labs / Sub-Bloks (${praktikums.length})</option>
              ${praktikums
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p)}" ${p === activePraktikum ? 'selected' : ''}>${escapeHtml(p)}</option>`,
                )
                .join('')}
            </select>

            <select id="daf-cov-select">
              <option value="all" ${coverageMode === 'all' ? 'selected' : ''}>All Terms</option>
              <option value="both" ${coverageMode === 'both' ? 'selected' : ''}>With Cards</option>
              <option value="dafstruk_only" ${coverageMode === 'dafstruk_only' ? 'selected' : ''}>Syllabus Only</option>
            </select>
          </div>

          <div class="daf-toolbar-line-2">
            <input type="search" id="daf-search" class="search-input" placeholder="Search anatomical term, TA2 Latin, or topic..." value="${escapeHtml(query)}" />
            <div id="daf-count" class="tabular"></div>
            <button type="button" class="btn btn-primary" id="daf-add-card-blok">${UI_ICONS.plus}<span>+ Card</span></button>
          </div>
        </div>

        <div class="glossary-layout" id="daf-glossary-layout">
          <div class="glossary-list-pane" id="daf-list-pane"></div>
          <div class="glossary-detail-pane" id="daf-detail-pane"></div>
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
      selectedEntryId = null;
      mobileDetailOpen = false;
      renderShell();
    });

    cardEl.querySelector<HTMLSelectElement>('#daf-prak-select')?.addEventListener('change', (ev) => {
      activePraktikum = (ev.target as HTMLSelectElement).value;
      selectedEntryId = null;
      mobileDetailOpen = false;
      updateGlossary();
    });

    cardEl.querySelector<HTMLSelectElement>('#daf-cov-select')?.addEventListener('change', (ev) => {
      coverageMode = (ev.target as HTMLSelectElement).value as typeof coverageMode;
      selectedEntryId = null;
      mobileDetailOpen = false;
      updateGlossary();
    });

    const searchEl = cardEl.querySelector<HTMLInputElement>('#daf-search');
    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      updateGlossary();
    });

    cardEl.querySelector('#daf-add-card-blok')?.addEventListener('click', () => {
      const selected = getFilteredEntries().find((e) => e.id === selectedEntryId);
      close();
      props.onCreateCardFromEntry(activeBlok, selected);
    });

    updateGlossary();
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
