import type {
  Card,
  DafstrukDataset,
  DafstrukEntry,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { escapeHtml, trapFocus } from '../core/dom';
import { normalizeSearchText } from '../core/filter';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { createCustomSelect } from './CustomSelect';
import { UI_ICONS } from './icons';

type CustomSelectHandle = ReturnType<typeof createCustomSelect>;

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

interface IndexedTerm {
  blokId: UnsoedBlokId;
  blokCode: string;
  entry: DafstrukEntry;
  searchBlob: string;
  titleNorm: string;
  relatedCards: Card[];
}

export function openDafstrukExplorerModal(props: DafstrukExplorerProps): () => void {
  const blokKeys = Object.keys(props.dataset.bloks) as UnsoedBlokId[];
  let activeBlok: UnsoedBlokId | 'ALL' =
    props.initialBlokId && props.dataset.bloks[props.initialBlokId]
      ? props.initialBlokId
      : 'ALL';
  let activePraktikum = 'ALL';
  let coverageMode: 'all' | 'dafstruk_only' | 'both' = 'all';
  let query = '';
  let selectedEntryId: string | null = null;
  let mobileDetailOpen = false;
  let rafHandle: number | null = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `<div class="modal-card wide" id="daf-modal-card"></div>`;
  document.body.appendChild(backdrop);

  const cardEl = backdrop.querySelector<HTMLElement>('#daf-modal-card')!;
  const selectHandles: CustomSelectHandle[] = [];
  let releaseFocus: (() => void) | null = null;

  const destroySelects = () => {
    for (const h of selectHandles) h.destroy();
    selectHandles.length = 0;
  };

  // Pre-build search index and related card lookup ONCE when opening modal (< 3ms total)
  const cardMap = new Map<string, Card>();
  const customCards: Card[] = [];
  for (const c of props.existingCards) {
    if (c.deletedAt !== null) continue;
    cardMap.set(c.id, c);
    if (c.origin === 'custom' || c.origin === 'private') {
      customCards.push(c);
    }
  }

  const indexedTerms: IndexedTerm[] = [];
  const totalBothCount = blokKeys.reduce(
    (sum, bk) => sum + (props.dataset.bloks[bk]?.bothCount ?? 0),
    0,
  );

  for (const bk of blokKeys) {
    const blokMeta = props.taxonomy.unsoedBloks.find((b) => b.id === bk);
    const blokCode = blokMeta?.code ?? bk;
    const entries = props.dataset.bloks[bk]?.entries ?? [];

    for (const entry of entries) {
      if (!entry.isLeaf) continue;

      const seen = new Set<string>();
      const relatedCards: Card[] = [];
      const pushIf = (cid: string) => {
        if (seen.has(cid)) return;
        const card = cardMap.get(cid);
        if (card) {
          seen.add(cid);
          relatedCards.push(card);
        }
      };

      for (const cid of entry.netterRefs) pushIf(cid);
      pushIf(`DAF-${entry.id}`);

      const ta2Needle = (entry.ta2Latin || '').trim().toLowerCase();
      const origNeedle = entry.struktur.trim().toLowerCase();
      if (ta2Needle.length >= 4 || origNeedle.length >= 4) {
        for (const c of customCards) {
          if (seen.has(c.id)) continue;
          const hay = `${c.back.titleTa2Converted} ${c.back.titleSourceEn} ${c.back.commentBlock ?? ''}`.toLowerCase();
          if (
            (ta2Needle.length >= 4 && hay.includes(ta2Needle)) ||
            (origNeedle.length >= 4 && hay.includes(origNeedle))
          ) {
            seen.add(c.id);
            relatedCards.push(c);
          }
        }
      }

      const titleRaw = `${entry.ta2Latin ?? ''} ${entry.struktur}`;
      const blobRaw = [
        titleRaw,
        entry.ta2English ?? '',
        entry.topik ?? '',
        entry.subtopik ?? '',
        entry.praktikum ?? '',
        entry.kategori ?? '',
        entry.stase ? `station ${entry.stase}` : '',
        entry.ta2Id ? `ta2 ${entry.ta2Id}` : '',
        blokCode,
        ...relatedCards.map((c) => `${c.back.titleTa2Converted} ${c.back.titleSourceEn} ${c.netterCode ?? ''}`),
      ].join(' ');

      indexedTerms.push({
        blokId: bk,
        blokCode,
        entry,
        searchBlob: normalizeSearchText(blobRaw),
        titleNorm: normalizeSearchText(titleRaw),
        relatedCards,
      });
    }
  }

  const getFilteredItems = (ignoreBlokFilter = false): IndexedTerm[] => {
    const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
    const matches: IndexedTerm[] = [];

    for (let i = 0; i < indexedTerms.length; i++) {
      const item = indexedTerms[i];
      if (!ignoreBlokFilter && activeBlok !== 'ALL' && item.blokId !== activeBlok) continue;
      if (!ignoreBlokFilter && activePraktikum !== 'ALL' && (item.entry.praktikum || '') !== activePraktikum) {
        continue;
      }
      if (coverageMode === 'dafstruk_only' && item.entry.coverageStatus !== 'DAFSTRUK_ONLY') continue;
      if (coverageMode === 'both' && item.entry.coverageStatus !== 'BOTH_NETTER_AND_DAFSTRUK') continue;

      if (tokens.length > 0) {
        let allHit = true;
        for (let k = 0; k < tokens.length; k++) {
          if (!item.searchBlob.includes(tokens[k])) {
            allHit = false;
            break;
          }
        }
        if (!allHit) continue;
      }
      matches.push(item);
    }

    if (tokens.length > 0 && matches.length > 1) {
      const joined = tokens.join(' ');
      matches.sort((a, b) => {
        const aExact = a.titleNorm.startsWith(joined) ? 2 : tokens.every((t) => a.titleNorm.includes(t)) ? 1 : 0;
        const bExact = b.titleNorm.startsWith(joined) ? 2 : tokens.every((t) => b.titleNorm.includes(t)) ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        return b.relatedCards.length - a.relatedCards.length;
      });
    }

    return matches;
  };

  const findNearestBlokCards = (item: IndexedTerm): Card[] => {
    const words = `${item.entry.ta2Latin || ''} ${item.entry.ta2English || ''} ${item.entry.topik || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const pool = Array.from(cardMap.values()).filter((c) => c.unsoedBlokIds.includes(item.blokId));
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
                ${c.origin === 'custom' ? `<span class="badge badge-crimson">Custom</span>` : c.origin === 'private' ? `<span class="badge badge-ochre">Private</span>` : ''}
              </div>
            </div>
            <button type="button" class="btn btn-primary" style="height:32px;padding:0 12px;font-size:12px;flex-shrink:0;" data-jump-card="${escapeHtml(c.id)}">
              Study ${UI_ICONS.arrowRight}
            </button>
          </div>
        `;
      })
      .join('');

  const renderDetailPane = (filtered: IndexedTerm[]) => {
    const layoutEl = cardEl.querySelector<HTMLElement>('#daf-glossary-layout');
    const detailPane = cardEl.querySelector<HTMLElement>('#daf-detail-pane');
    if (!layoutEl || !detailPane) return;

    layoutEl.classList.toggle('detail-open', mobileDetailOpen);

    const item = filtered.find((it) => it.entry.id === selectedEntryId) ?? null;
    if (!item) {
      detailPane.innerHTML = `
        <div style="margin:auto;text-align:center;color:var(--ink-muted);padding:20px;">
          <div style="font-weight:700;color:var(--ink);margin-bottom:6px;">Select a Term</div>
          <div style="font-size:12.5px;">Tap any structure from the glossary list to inspect TA2 Latin notes and related flashcards.</div>
        </div>
      `;
      return;
    }

    const entry = item.entry;
    const relatedCards = item.relatedCards;
    const nearestCards = relatedCards.length === 0 ? findNearestBlokCards(item) : [];
    const shownCards = [...relatedCards, ...nearestCards];

    detailPane.innerHTML = `
      <button type="button" class="btn glossary-mobile-back" id="daf-mobile-back">
        ${UI_ICONS.back}<span>Back to Terms</span>
      </button>

      <div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          <span class="badge badge-muted">${escapeHtml(item.blokCode)}</span>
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
            ${UI_ICONS.plus}<span>Add Card</span>
          </button>
        </div>

        ${
          shownCards.length > 0
            ? `<div style="display:flex;flex-direction:column;gap:8px;">${renderCardPreviewList(shownCards)}</div>`
            : `<div style="font-size:12.5px;color:var(--ink-muted);padding:10px 0;">No cards linked yet. Click <strong>Add Card</strong> above to create a flashcard for this structure.</div>`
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
      close();
      props.onCreateCardFromEntry(item.blokId, entry);
    });
  };

  const updateGlossary = () => {
    const listPane = cardEl.querySelector<HTMLElement>('#daf-list-pane');
    const countEl = cardEl.querySelector<HTMLElement>('#daf-count');
    const clearBtn = cardEl.querySelector<HTMLButtonElement>('#daf-search-clear');
    if (!listPane || !countEl) return;

    if (clearBtn) clearBtn.classList.toggle('hidden', query.length === 0);

    const filtered = getFilteredItems(false);
    countEl.innerHTML = `<strong>${filtered.length}</strong> terms · TA2`;

    if (!selectedEntryId || !filtered.some((it) => it.entry.id === selectedEntryId)) {
      selectedEntryId = window.innerWidth > 820 && filtered.length > 0 ? filtered[0].entry.id : null;
      if (!selectedEntryId) mobileDetailOpen = false;
    }

    if (filtered.length === 0) {
      const globalHits = activeBlok !== 'ALL' && query.trim() ? getFilteredItems(true) : [];
      listPane.innerHTML = `
        <div style="padding:28px 16px;text-align:center;color:var(--ink-muted);font-size:13px;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div>No terms match "${escapeHtml(query.trim())}" in this scope.</div>
          ${
            globalHits.length > 0
              ? `<button type="button" class="btn btn-primary" id="daf-search-all-bloks" style="height:34px;padding:0 14px;font-size:12px;">
                  Found ${globalHits.length} in All Bloks → Show All
                </button>`
              : ''
          }
        </div>
      `;
      listPane.querySelector('#daf-search-all-bloks')?.addEventListener('click', () => {
        activeBlok = 'ALL';
        activePraktikum = 'ALL';
        renderShell();
      });
      renderDetailPane(filtered);
      return;
    }

    const capped = filtered.slice(0, 150);
    const groups = new Map<string, IndexedTerm[]>();
    for (const item of capped) {
      const prefix = activeBlok === 'ALL' ? item.blokCode : '';
      const gKey = [prefix, item.entry.praktikum || 'General', item.entry.topik || '']
        .filter(Boolean)
        .join(' · ');
      const arr = groups.get(gKey) ?? [];
      arr.push(item);
      groups.set(gKey, arr);
    }

    let html = '';
    for (const [gTitle, items] of groups.entries()) {
      html += `<div class="glossary-group-hdr">${escapeHtml(gTitle)} (${items.length})</div>`;
      html += items
        .map((item) => {
          const e = item.entry;
          const relCount = item.relatedCards.length;
          const active = e.id === selectedEntryId;
          const origDiff = e.ta2Latin && e.ta2Latin !== e.struktur;
          return `
            <button type="button" class="glossary-item ${active ? 'active' : ''}" data-entry-id="${escapeHtml(e.id)}">
              <div style="min-width:0;flex:1;">
                <div class="glossary-term-ta2">${escapeHtml(e.ta2Latin || e.struktur)}</div>
                <div class="glossary-term-orig">
                  ${origDiff ? `${escapeHtml(e.struktur)} · ` : ''}${activeBlok === 'ALL' ? `${escapeHtml(item.blokCode)} · ` : ''}Station ${escapeHtml(e.stase || '-')}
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

    if (filtered.length > 150) {
      html += `<div style="padding:10px 12px;font-size:11px;color:var(--ink-muted);">Showing top 150 of ${filtered.length} terms. Type to narrow search.</div>`;
    }

    listPane.innerHTML = html;

    listPane.querySelectorAll<HTMLButtonElement>('[data-entry-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedEntryId = btn.dataset.entryId!;
        mobileDetailOpen = true;
        listPane.querySelectorAll('.glossary-item.active').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        renderDetailPane(filtered);
      });
    });

    renderDetailPane(filtered);
  };

  const scheduleGlossaryUpdate = () => {
    if (rafHandle !== null) cancelAnimationFrame(rafHandle);
    rafHandle = requestAnimationFrame(() => {
      rafHandle = null;
      updateGlossary();
    });
  };

  const renderShell = () => {
    destroySelects();

    const prakSourceEntries =
      activeBlok === 'ALL'
        ? blokKeys.flatMap((bk) => props.dataset.bloks[bk]?.entries ?? [])
        : props.dataset.bloks[activeBlok]?.entries ?? [];
    const praktikums = Array.from(
      new Set(prakSourceEntries.map((e) => e.praktikum).filter((p): p is string => Boolean(p))),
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
            <div data-select-slot="daf-blok-select"></div>
            <div data-select-slot="daf-prak-select"></div>
            <div data-select-slot="daf-cov-select"></div>
          </div>

          <div class="daf-toolbar-line-2">
            <div style="position:relative;flex:1 1 200px;min-width:150px;display:flex;align-items:center;">
              <input type="search" id="daf-search" class="search-input" style="padding:0 32px 0 14px;" placeholder="Search any term, TA2 Latin, topic across Bloks..." value="${escapeHtml(query)}" autocomplete="off" spellcheck="false" />
              <button type="button" id="daf-search-clear" class="search-clear-btn ${query ? '' : 'hidden'}" aria-label="Clear search" title="Clear">${UI_ICONS.x}</button>
            </div>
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

    const mountSelect = (slotId: string, handle: CustomSelectHandle) => {
      cardEl.querySelector(`[data-select-slot="${slotId}"]`)?.replaceWith(handle.root);
      selectHandles.push(handle);
    };

    mountSelect(
      'daf-blok-select',
      createCustomSelect({
        id: 'daf-blok-select',
        value: activeBlok,
        ariaLabel: 'Select Unsoed Blok',
        compact: true,
        options: [
          {
            value: 'ALL',
            label: 'All Bloks (1.2 – 3.1)',
            badge: `${totalBothCount} linked`,
          },
          ...blokKeys.map((bk) => {
            const meta = props.taxonomy.unsoedBloks.find((b) => b.id === bk);
            const bd = props.dataset.bloks[bk];
            return {
              value: bk,
              label: `${meta?.code ?? bk} · ${meta?.title ?? ''}`,
              badge: `${bd.bothCount} linked`,
            };
          }),
        ],
        onChange: (val) => {
          activeBlok = val as UnsoedBlokId | 'ALL';
          activePraktikum = 'ALL';
          selectedEntryId = null;
          mobileDetailOpen = false;
          renderShell();
        },
      }),
    );

    mountSelect(
      'daf-prak-select',
      createCustomSelect({
        id: 'daf-prak-select',
        value: activePraktikum,
        ariaLabel: 'Select Sub-Blok or Lab',
        compact: true,
        options: [
          { value: 'ALL', label: `All Labs / Sub-Bloks (${praktikums.length})` },
          ...praktikums.map((p) => ({ value: p, label: p })),
        ],
        onChange: (val) => {
          activePraktikum = val;
          selectedEntryId = null;
          mobileDetailOpen = false;
          updateGlossary();
        },
      }),
    );

    mountSelect(
      'daf-cov-select',
      createCustomSelect({
        id: 'daf-cov-select',
        value: coverageMode,
        ariaLabel: 'Filter Term Coverage',
        compact: true,
        options: [
          { value: 'all', label: 'All Terms' },
          { value: 'both', label: 'With Cards' },
          { value: 'dafstruk_only', label: 'Syllabus Only' },
        ],
        onChange: (val) => {
          coverageMode = val as typeof coverageMode;
          selectedEntryId = null;
          mobileDetailOpen = false;
          updateGlossary();
        },
      }),
    );

    const searchEl = cardEl.querySelector<HTMLInputElement>('#daf-search');
    const clearEl = cardEl.querySelector<HTMLButtonElement>('#daf-search-clear');

    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      scheduleGlossaryUpdate();
    });

    clearEl?.addEventListener('click', () => {
      if (!searchEl) return;
      searchEl.value = '';
      query = '';
      updateGlossary();
      searchEl.focus();
    });

    cardEl.querySelector('#daf-add-card-blok')?.addEventListener('click', () => {
      const selected = getFilteredItems(false).find((it) => it.entry.id === selectedEntryId);
      const targetBlok = selected?.blokId ?? (activeBlok === 'ALL' ? blokKeys[0] : activeBlok);
      close();
      props.onCreateCardFromEntry(targetBlok, selected?.entry);
    });

    updateGlossary();
    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    if (rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
    destroySelects();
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
