import type {
  Card,
  CardImageRef,
  DafstrukDataset,
  IoRevealMode,
  LabelAnswer,
  OcclusionMask,
  TaxonomyData,
  UnsoedBlokId,
} from '../types';
import { openMaskEditorModal } from './MaskEditorModal';
import { escapeHtml, showToast, slugify, trapFocus } from '../core/dom';
import { createInitialLeitner } from '../core/leitner';
import { compressImageToWebP } from '../storage/db';
import { getMountConfig } from '../core/assetResolver';
import { createCustomSelect } from './CustomSelect';
import { UI_ICONS } from './icons';

type CustomSelectHandle = ReturnType<typeof createCustomSelect>;

function ensureModalExtraStyles(): void {
  if (document.getElementById('ja-modals-extra-css')) return;
  const style = document.createElement('style');
  style.id = 'ja-modals-extra-css';
  style.textContent = `
    .ja-seg-toggle {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px;
      background: var(--cream);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    .ja-seg-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink-secondary);
      border-radius: 9px;
      padding: 8px 10px;
      font-size: 12px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-width: 0;
      transition: background-color 160ms var(--ease-fashion), color 160ms ease, border-color 160ms ease, transform 120ms ease;
    }
    .ja-seg-btn:hover:not(.active) {
      background: rgba(28, 10, 14, 0.05);
      color: var(--ink);
    }
    .ja-seg-btn.active {
      background: var(--crimson);
      color: var(--cream-bright);
      border-color: var(--crimson);
      box-shadow: 0 2px 8px -2px rgba(180, 0, 35, 0.36);
    }
    .ja-error-banner {
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: rgba(180, 0, 35, 0.10);
      border: 1px solid var(--border-crimson);
      color: var(--crimson);
      font-size: 12px;
      font-weight: 700;
      line-height: 1.4;
      word-break: break-word;
    }
    @media (max-width: 480px) {
      .ja-seg-toggle {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

function destroySelectHandles(handles: CustomSelectHandle[]): void {
  for (const h of handles) h.destroy();
  handles.length = 0;
}

function mountSelectSlot(
  root: HTMLElement,
  slotId: string,
  handle: CustomSelectHandle,
  handles: CustomSelectHandle[],
): void {
  const slot = root.querySelector(`[data-select-slot="${slotId}"]`);
  if (slot) slot.replaceWith(handle.root);
  handles.push(handle);
}

export interface CardModalOptions {
  mode: 'create' | 'edit';
  card?: Card;
  taxonomy: TaxonomyData;
  defaultTopographyId?: string;
  defaultBlokId?: UnsoedBlokId;
  prefill?: {
    titleTa2?: string;
    titleEn?: string;
    comment?: string;
    clinical?: string;
  };
  isLoggedIn?: boolean;
  isAdmin?: boolean;
  defaultSaveTarget?: 'private' | 'repo';
  onSave: (
    card: Card,
    pendingBlobs: Map<string, Blob>,
    saveTarget: 'private' | 'repo',
  ) => Promise<void>;
  onClose: () => void;
}

export function openCardEditorModal(opts: CardModalOptions): () => void {
  ensureModalExtraStyles();
  const existing = opts.card;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  let saveTarget: 'private' | 'repo' =
    opts.defaultSaveTarget ??
    (existing?.origin === 'private'
      ? 'private'
      : existing?.origin === 'custom'
        ? 'repo'
        : opts.isLoggedIn && !opts.isAdmin
          ? 'private'
          : 'repo');

  const formState = {
    titleTa2: existing?.back.titleTa2Converted ?? opts.prefill?.titleTa2 ?? '',
    titleEn: existing?.back.titleSourceEn ?? opts.prefill?.titleEn ?? '',
    topoId:
      existing?.topographyNodeId ||
      opts.defaultTopographyId ||
      opts.taxonomy.topography[0]?.id ||
      'sec_01',
    selectedBloks: new Set<UnsoedBlokId>(
      existing?.unsoedBlokIds ?? (opts.defaultBlokId ? [opts.defaultBlokId] : ['blok_1_2']),
    ),
    comment: existing?.back.commentBlock ?? opts.prefill?.comment ?? '',
    clinical: existing?.back.clinicalBlock ?? opts.prefill?.clinical ?? '',
  };

  const pendingBlobs = new Map<string, Blob>();
  let isSaving = false;
  let workingImages: CardImageRef[] = existing ? structuredClone(existing.front.images) : [];
  let workingMasks: OcclusionMask[] = existing?.occlusionMasks ? structuredClone(existing.occlusionMasks) : [];
  let workingIoRevealMode: IoRevealMode = existing?.ioRevealMode ?? 'hide_all_guess_one';
  let labels: LabelAnswer[] = existing
    ? structuredClone(existing.back.labelAnswers)
    : [{ key: '1', sourceTextEn: '', ta2LatinDisplay: '', ta2Id: null, reviewStatus: 'VERIFIED' }];

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  const selectHandles: CustomSelectHandle[] = [];
  let topoSelectHandle: CustomSelectHandle | null = null;

  const syncInputsToMemory = () => {
    const tTa2 = cardEl.querySelector<HTMLInputElement>('#ce-title-ta2');
    const tEn = cardEl.querySelector<HTMLInputElement>('#ce-title-en');
    const com = cardEl.querySelector<HTMLTextAreaElement>('#ce-comment');
    const clin = cardEl.querySelector<HTMLTextAreaElement>('#ce-clinical');
    if (tTa2) formState.titleTa2 = tTa2.value;
    if (tEn) formState.titleEn = tEn.value;
    if (topoSelectHandle) formState.topoId = topoSelectHandle.getValue();
    if (com) formState.comment = com.value;
    if (clin) formState.clinical = clin.value;

    const checkedBloks = cardEl.querySelectorAll<HTMLInputElement>('[data-ce-blok]');
    if (checkedBloks.length > 0) {
      formState.selectedBloks = new Set(
        Array.from(checkedBloks)
          .filter((el) => el.checked)
          .map((el) => el.dataset.ceBlok as UnsoedBlokId),
      );
    }

    labels = labels.map((l, idx) => ({
      ...l,
      key: cardEl.querySelector<HTMLInputElement>(`[data-lbl-key="${idx}"]`)?.value.trim() || String(idx + 1),
      ta2LatinDisplay:
        cardEl.querySelector<HTMLInputElement>(`[data-lbl-ta2="${idx}"]`)?.value.trim() || '',
      sourceTextEn:
        cardEl.querySelector<HTMLInputElement>(`[data-lbl-en="${idx}"]`)?.value.trim() || '',
    }));
  };

  let releaseFocus: (() => void) | null = null;

  const render = () => {
    destroySelectHandles(selectHandles);
    topoSelectHandle = null;

    cardEl.innerHTML = `
      <div class="modal-header">
        <h2>${opts.mode === 'create' ? '+ New Card' : `Edit · ${escapeHtml(existing?.id ?? '')}`}</h2>
        <button type="button" class="modal-close" id="ce-close">Close</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          ${
            opts.isLoggedIn
              ? `<div class="form-field">
                  <label>Save Destination</label>
                  <div class="ja-seg-toggle" role="group" aria-label="Save Destination">
                    <button type="button" class="ja-seg-btn ${saveTarget === 'private' ? 'active' : ''}" data-save-target="private">
                      ${UI_ICONS.user}<span>Private (My Account)</span>
                    </button>
                    <button type="button" class="ja-seg-btn ${saveTarget === 'repo' ? 'active' : ''}" data-save-target="repo">
                      ${UI_ICONS.shield}<span>Shared Atlas Repo (Admin)</span>
                    </button>
                  </div>
                  <div style="margin-top:5px;font-size:11px;color:var(--ink-muted);">
                    ${
                      saveTarget === 'private'
                        ? 'Saved to your account and synced across your devices.'
                        : opts.isAdmin
                          ? 'Published to shared Atlas Repo (Admin).'
                          : 'Published to shared Atlas Repo (requires Admin or repo passcode).'
                    }
                  </div>
                </div>`
              : ''
          }

          <div class="form-field">
            <label for="ce-title-ta2">Official TA2 Latin Title *</label>
            <input id="ce-title-ta2" type="text" value="${escapeHtml(formState.titleTa2)}" placeholder="e.g. Os frontale / Musculus biceps brachii" />
          </div>

          <div class="form-field">
            <label for="ce-title-en">English / Source Title</label>
            <input id="ce-title-en" type="text" value="${escapeHtml(formState.titleEn)}" placeholder="e.g. Frontal bone" />
          </div>

          <div class="form-field">
            <label for="ce-topo">Axis 1 · Topography</label>
            <div data-select-slot="ce-topo"></div>
          </div>

          <div class="form-field">
            <label>Axis 2 · Unsoed Bloks</label>
            <div style="display:flex;flex-wrap:wrap;gap:8px;padding:4px 0;">
              ${opts.taxonomy.unsoedBloks
                .map(
                  (b) => `
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;text-transform:none;color:var(--ink);font-weight:600;cursor:pointer;">
                    <input type="checkbox" data-ce-blok="${escapeHtml(b.id)}" ${formState.selectedBloks.has(b.id) ? 'checked' : ''} style="width:auto;" />
                    ${escapeHtml(b.code)}
                  </label>
                `,
                )
                .join('')}
            </div>
          </div>

          <div class="form-field">
            <label for="ce-img-upload">Upload Images (Auto WebP &le; 1600px)</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <input id="ce-img-upload" type="file" accept="image/*" multiple style="flex:1;min-width:180px;" />
              ${
                workingImages.length > 0
                  ? `<button type="button" class="btn ja-btn-sm" id="ce-edit-io-masks">Edit IO Masks (${workingMasks.length})</button>`
                  : ''
              }
            </div>
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">
              ${
                workingImages.length > 0
                  ? workingImages
                      .map(
                        (im, i) => `
                        <span class="badge badge-muted">
                          ${escapeHtml(im.filename)} (${im.width}×${im.height})
                          <button type="button" data-rm-img="${i}" style="border:none;background:transparent;color:var(--crimson);font-weight:700;margin-left:4px;">×</button>
                        </span>
                      `,
                      )
                      .join('')
                  : `<span style="font-size:11px;color:var(--ink-muted);">${
                      saveTarget === 'private'
                        ? 'No images yet (text recall card). Saved with your account.'
                        : 'No images yet (text recall card). Uploads sync directly to repo storage.'
                    }</span>`
              }
            </div>
          </div>

          <div class="form-field">
            <label>Numbered Labels (TA2 Latin & Source)</label>
            <div id="ce-labels-list" style="display:grid;gap:6px;">
              ${labels
                .map(
                  (l, idx) => `
                  <div class="label-editor-row">
                    <input type="text" data-lbl-key="${idx}" value="${escapeHtml(l.key)}" placeholder="#" />
                    <input type="text" data-lbl-ta2="${idx}" value="${escapeHtml(l.ta2LatinDisplay)}" placeholder="TA2 Latin" />
                    <input type="text" data-lbl-en="${idx}" value="${escapeHtml(l.sourceTextEn)}" placeholder="English / Note" />
                    <button type="button" class="btn" style="padding:0 8px;height:36px;" data-rm-lbl="${idx}">×</button>
                  </div>
                `,
                )
                .join('')}
            </div>
            <button type="button" class="btn" id="ce-add-lbl" style="margin-top:6px;">+ Add Label</button>
          </div>

          <div class="form-field">
            <label for="ce-comment">Comment (Optional)</label>
            <textarea id="ce-comment">${escapeHtml(formState.comment)}</textarea>
          </div>

          <div class="form-field">
            <label for="ce-clinical">Clinical (Optional)</label>
            <textarea id="ce-clinical">${escapeHtml(formState.clinical)}</textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="ce-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="ce-save">Save Card</button>
      </div>
    `;

    topoSelectHandle = createCustomSelect({
      id: 'ce-topo',
      value: formState.topoId,
      ariaLabel: 'Axis 1 Topography',
      options: opts.taxonomy.topography.map((t) => ({
        value: t.id,
        label: `${t.code} — ${t.title}`,
        badge: `${t.cardCount}`,
      })),
      onChange: (val) => {
        formState.topoId = val;
      },
    });
    mountSelectSlot(cardEl, 'ce-topo', topoSelectHandle, selectHandles);

    cardEl.querySelectorAll<HTMLButtonElement>('[data-save-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncInputsToMemory();
        saveTarget = btn.dataset.saveTarget === 'private' ? 'private' : 'repo';
        render();
      });
    });

    cardEl.querySelector('#ce-close')?.addEventListener('click', close);
    cardEl.querySelector('#ce-cancel')?.addEventListener('click', close);

    cardEl.querySelector('#ce-edit-io-masks')?.addEventListener('click', () => {
      syncInputsToMemory();
      const tempCard: Card = {
        id: existing?.id ?? `TEMP-${Date.now()}`,
        origin: existing?.origin ?? (saveTarget === 'private' ? 'private' : 'custom'),
        isModified: true,
        deletedAt: null,
        topographyNodeId: formState.topoId,
        topographyAncestry: [formState.topoId],
        unsoedBlokIds: Array.from(formState.selectedBloks),
        tags: [],
        front: { images: workingImages },
        back: {
          titleSourceEn: formState.titleEn || formState.titleTa2 || 'Untitled',
          titleTa2Converted: formState.titleTa2 || formState.titleEn || 'Untitled',
          labelAnswers: labels,
          structuredAttributes: null,
          commentBlock: formState.comment || null,
          clinicalBlock: formState.clinical || null,
        },
        occlusionMasks: workingMasks,
        ioRevealMode: workingIoRevealMode,
        leitner: existing?.leitner ?? createInitialLeitner(),
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      openMaskEditorModal({
        card: tempCard,
        initialMasks: workingMasks,
        initialIoRevealMode: workingIoRevealMode,
        onSave: (res) => {
          workingMasks = res.masks;
          workingIoRevealMode = res.ioRevealMode;
          render();
        },
        onClose: () => {},
      });
    });

    cardEl.querySelector('#ce-add-lbl')?.addEventListener('click', () => {
      syncInputsToMemory();
      labels.push({
        key: String(labels.length + 1),
        ta2LatinDisplay: '',
        sourceTextEn: '',
        ta2Id: null,
        reviewStatus: 'VERIFIED',
      });
      render();
    });

    cardEl.querySelectorAll<HTMLButtonElement>('[data-rm-lbl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncInputsToMemory();
        labels.splice(Number(btn.dataset.rmLbl), 1);
        render();
      });
    });

    cardEl.querySelectorAll<HTMLButtonElement>('[data-rm-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncInputsToMemory();
        const removed = workingImages.splice(Number(btn.dataset.rmImg), 1)[0];
        if (removed) pendingBlobs.delete(removed.assetId);
        render();
      });
    });

    cardEl.querySelector<HTMLInputElement>('#ce-img-upload')?.addEventListener('change', async (ev) => {
      syncInputsToMemory();
      const files = Array.from((ev.target as HTMLInputElement).files ?? []);
      for (const file of files) {
        try {
          const { blob, width, height } = await compressImageToWebP(file);
          const assetId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          pendingBlobs.set(assetId, blob);
          workingImages.push({
            assetId,
            storageType: 'blob',
            filename: `${assetId}.webp`,
            mimeType: 'image/webp',
            width,
            height,
            order: workingImages.length + 1,
          });
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Failed to process image');
        }
      }
      render();
    });

    cardEl.querySelector<HTMLButtonElement>('#ce-save')?.addEventListener('click', async () => {
      if (isSaving) return;
      syncInputsToMemory();
      const titleTa2 = formState.titleTa2.trim();
      const titleEn = formState.titleEn.trim() || titleTa2;
      if (!titleTa2) {
        showToast('TA2 Latin Title is required.');
        return;
      }

      const topoId = formState.topoId;
      const selectedBloks = Array.from(formState.selectedBloks);
      const commentVal = formState.comment.trim() || null;
      const clinicalVal = formState.clinical.trim() || null;
      const now = Date.now();
      const cleanedLabels = labels.filter((l) => l.ta2LatinDisplay || l.sourceTextEn);
      const topoTitle = opts.taxonomy.topography.find((t) => t.id === topoId)?.title ?? topoId;
      const preservedSub =
        existing && existing.topographyNodeId === topoId && existing.topographyAncestry[2]
          ? [existing.topographyAncestry[2]]
          : [];

      const nextOrigin =
        existing?.origin === 'builtin'
          ? 'builtin'
          : saveTarget === 'private'
            ? 'private'
            : 'custom';

      const nextTags = [
        `topografi::${slugify(topoTitle)}`,
        ...selectedBloks.map((b) => `blok::${b.replace('blok_', '').replace('_', '.')}`),
        ...(nextOrigin === 'custom' ? ['origin::custom'] : nextOrigin === 'private' ? ['origin::private'] : []),
      ];

      const nextCard: Card = existing
        ? {
            ...existing,
            origin: nextOrigin,
            isModified: true,
            topographyNodeId: topoId,
            topographyAncestry: [topoId, topoTitle, ...preservedSub],
            unsoedBlokIds: selectedBloks,
            tags: nextTags,
            front: {
              ...existing.front,
              images: workingImages,
              textPrompt: workingImages.length === 0 ? titleTa2 : undefined,
            },
            occlusionMasks: workingMasks.length > 0 ? workingMasks : existing.occlusionMasks,
            ioRevealMode: workingIoRevealMode,
            back: {
              ...existing.back,
              titleTa2Converted: titleTa2,
              titleSourceEn: titleEn,
              labelAnswers: cleanedLabels,
              commentBlock: commentVal,
              clinicalBlock: clinicalVal,
            },
            updatedAt: now,
          }
        : {
            id: saveTarget === 'private' ? `PRIV-${now}` : `CUSTOM-${now}`,
            origin: nextOrigin,
            isModified: false,
            deletedAt: null,
            topographyNodeId: topoId,
            topographyAncestry: [topoId, topoTitle],
            unsoedBlokIds: selectedBloks,
            coverageStatus: 'NETTER_ONLY',
            tags: nextTags,
            front: {
              images: workingImages,
              textPrompt: workingImages.length === 0 ? titleTa2 : undefined,
            },
            ...(workingMasks.length > 0 ? { occlusionMasks: workingMasks, ioRevealMode: workingIoRevealMode } : {}),
            back: {
              titleSourceEn: titleEn,
              titleTa2Converted: titleTa2,
              titleTa2Id: null,
              labelAnswers: cleanedLabels,
              structuredAttributes: null,
              commentBlock: commentVal,
              clinicalBlock: clinicalVal,
            },
            leitner: createInitialLeitner(),
            createdAt: now,
            updatedAt: now,
          };

      const saveBtn = cardEl.querySelector<HTMLButtonElement>('#ce-save');
      isSaving = true;
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = saveTarget === 'private' ? 'Saving to account...' : 'Saving to repo...';
      }
      try {
        await opts.onSave(nextCard, pendingBlobs, saveTarget);
        isSaving = false;
        close();
      } catch (err) {
        isSaving = false;
        if (saveBtn && saveBtn.isConnected) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Card';
        }
        showToast(err instanceof Error ? err.message : 'Failed to save card.');
      }
    });

    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    if (isSaving) return;
    destroySelectHandles(selectHandles);
    releaseFocus?.();
    backdrop.remove();
    opts.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  render();
  return close;
}

export function openDeleteConfirmModal(
  card: Card,
  onConfirm: () => Promise<void>,
  onClose: () => void,
): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `
    <div class="modal-card" style="max-width:460px;">
      <div class="modal-header">
        <h2>Delete Card?</h2>
        <button type="button" class="modal-close" id="del-close">Close</button>
      </div>
      <div class="modal-body">
        <p style="margin-top:0;">Delete <strong>${escapeHtml(card.back.titleTa2Converted)}</strong> (${escapeHtml(card.id)}) from IndexedDB, queue, and undo history?</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="del-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="del-confirm">Delete Card</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  const cardEl = backdrop.querySelector<HTMLElement>('.modal-card')!;
  const releaseFocus = trapFocus(cardEl);

  const close = () => {
    releaseFocus();
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#del-close')?.addEventListener('click', close);
  backdrop.querySelector('#del-cancel')?.addEventListener('click', close);
  backdrop.querySelector('#del-confirm')?.addEventListener('click', async () => {
    await onConfirm();
    close();
  });

  return close;
}

export function openResetModal(
  filteredCount: number,
  totalCount: number,
  onConfirmReset: (scope: 'all' | 'filtered') => Promise<void>,
  onClose: () => void,
): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `
    <div class="modal-card" style="max-width:500px;">
      <div class="modal-header">
        <h2>Reset Progress</h2>
        <button type="button" class="modal-close" id="rst-close">Close</button>
      </div>
      <div class="modal-body">
        <p style="margin-top:0;font-size:13px;">
          Selected cards will return to <strong>Box 1 (Unseen)</strong>. Custom cards and edits stay safe, and an automatic <code>pre_reset_backup</code> is saved.
        </p>
        <div class="form-grid">
          <div class="form-field">
            <label for="rst-scope">Reset Scope</label>
            <div data-select-slot="rst-scope"></div>
          </div>
          <div class="form-field">
            <label for="rst-confirm-input">Type "RESET" to confirm</label>
            <input id="rst-confirm-input" type="text" placeholder="RESET" autocomplete="off" />
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="rst-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="rst-confirm" disabled>Reset Progress</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  const cardEl = backdrop.querySelector<HTMLElement>('.modal-card')!;

  const input = backdrop.querySelector<HTMLInputElement>('#rst-confirm-input')!;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#rst-confirm')!;
  const scopeHandles: CustomSelectHandle[] = [];
  const scopeSelect = createCustomSelect({
    id: 'rst-scope',
    value: 'filtered',
    ariaLabel: 'Reset Scope',
    options: [
      { value: 'filtered', label: `Active Filter (${filteredCount} cards)` },
      { value: 'all', label: `All Cards (${totalCount} cards)` },
    ],
    onChange: () => {},
  });
  mountSelectSlot(backdrop, 'rst-scope', scopeSelect, scopeHandles);

  const releaseFocus = trapFocus(cardEl);

  input.addEventListener('input', () => {
    confirmBtn.disabled = input.value.trim() !== 'RESET';
  });

  const close = () => {
    destroySelectHandles(scopeHandles);
    releaseFocus();
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#rst-close')?.addEventListener('click', close);
  backdrop.querySelector('#rst-cancel')?.addEventListener('click', close);
  confirmBtn.addEventListener('click', async () => {
    await onConfirmReset(scopeSelect.getValue() as 'all' | 'filtered');
    close();
  });

  return close;
}

export interface ExportQuery {
  kind: 'filtered' | 'box1' | 'belum_setengah' | 'box2' | 'box3' | 'all' | 'section' | 'blok' | 'subblok';
  sectionId?: string;
  subtopic?: string;
  blokId?: UnsoedBlokId;
  praktikum?: string;
  masteryFilter?: 'all' | 'box1' | 'belum_setengah' | 'box3';
}

export interface ResolvedExportSelection {
  cards: Card[];
  deckPrefix?: string;
  filenameSlug: string;
  description: string;
}

export function openExportModal(
  taxonomy: TaxonomyData,
  dafstruk: DafstrukDataset | null,
  resolveQuery: (query: ExportQuery) => ResolvedExportSelection,
  handlers: {
    onExportApkg: (query: ExportQuery, onProgress: (msg: string) => void) => Promise<void>;
    onExportTsv: (query: ExportQuery) => Promise<void>;
    onCopyTsv: (query: ExportQuery) => Promise<void>;
    onExportMediaZip: (query: ExportQuery, onProgress: (msg: string) => void) => Promise<void>;
    onClose: () => void;
  },
): () => void {
  ensureModalExtraStyles();
  const mountCfg = getMountConfig();
  const mountSummary = mountCfg
    ? Object.entries(mountCfg.mounts)
        .map(
          ([id, m]) =>
            `<li><code>${escapeHtml(id)}</code>: ${m.fileCount} plates (${(m.sizeBytes / (1024 * 1024)).toFixed(1)} MB) — ${m.cdnBaseUrl ? 'CDN Mounted' : 'Local'}</li>`,
        )
        .join('')
    : '';

  const blokWithPrak = taxonomy.unsoedBloks.filter(
    (b) => (dafstruk?.bloks[b.id]?.entries.length ?? 0) > 0,
  );

  const queryState: ExportQuery = {
    kind: 'filtered',
    sectionId: taxonomy.topography[0]?.id ?? 'sec_01',
    subtopic: 'ALL',
    blokId: taxonomy.unsoedBloks[0]?.id ?? 'blok_1_2',
    praktikum: 'ALL',
    masteryFilter: 'all',
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  cardEl.style.maxWidth = '600px';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  const selectHandles: CustomSelectHandle[] = [];
  let releaseFocus: (() => void) | null = null;
  let isBusy = false;
  let statusMsg = '';
  let statusTone: 'info' | 'success' | 'error' = 'info';

  const getPraktikumsForBlok = (bid: UnsoedBlokId): string[] => {
    const entries = dafstruk?.bloks[bid]?.entries ?? [];
    return Array.from(new Set(entries.map((e) => e.praktikum).filter((p): p is string => Boolean(p))));
  };

  const renderStatusBlock = (empty: boolean): string => {
    if (statusTone === 'error' && statusMsg) {
      return `<div id="exp-status" class="ja-error-banner" role="alert">${escapeHtml(statusMsg)}</div>`;
    }
    if (empty) {
      return `<div id="exp-status" style="font-size:12px;color:var(--crimson);font-weight:700;min-height:18px;">No cards in this scope.</div>`;
    }
    if (statusMsg) {
      const color = statusTone === 'success' ? '#155A31' : 'var(--crimson)';
      return `<div id="exp-status" style="font-size:12px;color:${color};font-weight:700;min-height:18px;">${escapeHtml(statusMsg)}</div>`;
    }
    return `<div id="exp-status" style="font-size:12px;color:var(--crimson);font-weight:700;min-height:18px;"></div>`;
  };

  const setLiveStatus = (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    statusMsg = msg;
    statusTone = tone;
    const statusEl = cardEl.querySelector<HTMLElement>('#exp-status');
    if (!statusEl) return;
    if (tone === 'error' && msg) {
      statusEl.className = 'ja-error-banner';
      statusEl.setAttribute('role', 'alert');
      statusEl.removeAttribute('style');
    } else {
      statusEl.className = '';
      statusEl.removeAttribute('role');
      statusEl.setAttribute(
        'style',
        `font-size:12px;color:${tone === 'success' ? '#155A31' : 'var(--crimson)'};font-weight:700;min-height:18px;`,
      );
    }
    statusEl.textContent = msg;
  };

  const render = () => {
    destroySelectHandles(selectHandles);

    const secNode = taxonomy.topography.find((t) => t.id === queryState.sectionId) ?? taxonomy.topography[0];
    const praktikums = queryState.blokId ? getPraktikumsForBlok(queryState.blokId) : [];
    if (
      queryState.kind === 'subblok' &&
      queryState.praktikum &&
      queryState.praktikum !== 'ALL' &&
      !praktikums.includes(queryState.praktikum)
    ) {
      queryState.praktikum = 'ALL';
    }

    const resolved = resolveQuery(queryState);
    const totalImages = resolved.cards.reduce((acc, c) => acc + c.front.images.length, 0);
    const empty = resolved.cards.length === 0;

    cardEl.innerHTML = `
      <div class="modal-header">
        <h2>Export Anki (.apkg) & TSV</h2>
        <button type="button" class="modal-close" id="exp-close">Close</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field">
            <label for="exp-kind">Export Scope</label>
            <div data-select-slot="exp-kind"></div>
          </div>

          ${
            queryState.kind === 'section'
              ? `<div class="export-two-col">
                  <div class="form-field">
                    <label for="exp-sec">Book Section</label>
                    <div data-select-slot="exp-sec"></div>
                  </div>
                  <div class="form-field">
                    <label for="exp-subtopic">Subtopic</label>
                    <div data-select-slot="exp-subtopic"></div>
                  </div>
                </div>`
              : ''
          }

          ${
            queryState.kind === 'blok' || queryState.kind === 'subblok'
              ? `<div class="${queryState.kind === 'subblok' ? 'export-two-col' : ''}">
                  <div class="form-field">
                    <label for="exp-blok">Unsoed Blok</label>
                    <div data-select-slot="exp-blok"></div>
                  </div>
                  ${
                    queryState.kind === 'subblok'
                      ? `<div class="form-field">
                          <label for="exp-prak">Sub-Blok / Lab</label>
                          <div data-select-slot="exp-prak"></div>
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }

          ${
            queryState.kind === 'section' || queryState.kind === 'blok' || queryState.kind === 'subblok'
              ? `<div class="form-field">
                  <label for="exp-mastery">Leitner Filter (Optional)</label>
                  <div data-select-slot="exp-mastery"></div>
                </div>`
              : ''
          }

          <div style="padding:12px 14px;background:var(--cream);border:1px solid var(--border-crimson);border-radius:var(--radius-sm);font-size:12px;">
            <div><strong>Summary:</strong> ${escapeHtml(resolved.description)}</div>
            <div class="tabular" style="margin-top:4px;color:var(--crimson);font-weight:700;">
              ${resolved.cards.length} cards · ${totalImages} WebP plates
              ${resolved.deckPrefix ? `· Deck: ${escapeHtml(resolved.deckPrefix)}` : ''}
            </div>
          </div>

          ${renderStatusBlock(empty)}

          <div style="display:grid;gap:8px;">
            <button type="button" class="btn btn-primary" id="exp-apkg" ${empty || isBusy ? 'disabled' : ''}>
              Download Native Anki (.apkg)
            </button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn" id="exp-tsv" ${empty || isBusy ? 'disabled' : ''}>Download .tsv</button>
              <button type="button" class="btn" id="exp-copy-tsv" ${empty || isBusy ? 'disabled' : ''}>Copy TSV</button>
              <button type="button" class="btn" id="exp-media-zip" ${totalImages === 0 || isBusy ? 'disabled' : ''}>Media .zip (${totalImages})</button>
            </div>
          </div>

          ${
            mountSummary
              ? `<div style="padding:10px 12px;background:var(--cream);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:11px;">
                  <strong>Asset Mounts (Multi-Repo &lt; 500 files/repo):</strong>
                  <ul style="margin:6px 0 0;padding-left:18px;">${mountSummary}</ul>
                </div>`
              : ''
          }
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="exp-done">Close</button>
      </div>
    `;

    mountSelectSlot(
      cardEl,
      'exp-kind',
      createCustomSelect({
        id: 'exp-kind',
        value: queryState.kind,
        ariaLabel: 'Export Scope',
        options: [
          {
            value: 'filtered',
            label: 'Active Filter',
            badge: `${resolveQuery({ kind: 'filtered' }).cards.length}`,
          },
          { value: 'section', label: 'By Book Section / Subtopic' },
          { value: 'blok', label: 'By Unsoed Blok (1.2 – 3.1)' },
          {
            value: 'subblok',
            label: 'By Sub-Blok / Lab (Dafstruk)',
            disabled: blokWithPrak.length === 0,
          },
          {
            value: 'box1',
            label: 'Unseen · Box 1',
            badge: `${resolveQuery({ kind: 'box1' }).cards.length}`,
          },
          {
            value: 'belum_setengah',
            label: 'Not Mastered · Box 1 & 2',
            badge: `${resolveQuery({ kind: 'belum_setengah' }).cards.length}`,
          },
          {
            value: 'box2',
            label: 'Partial · Box 2',
            badge: `${resolveQuery({ kind: 'box2' }).cards.length}`,
          },
          {
            value: 'box3',
            label: 'Mastered · Box 3',
            badge: `${resolveQuery({ kind: 'box3' }).cards.length}`,
          },
          {
            value: 'all',
            label: 'All Active Cards',
            badge: `${resolveQuery({ kind: 'all' }).cards.length}`,
          },
        ],
        onChange: (val) => {
          queryState.kind = val as ExportQuery['kind'];
          queryState.subtopic = 'ALL';
          queryState.praktikum = 'ALL';
          statusMsg = '';
          statusTone = 'info';
          render();
        },
      }),
      selectHandles,
    );

    if (queryState.kind === 'section') {
      mountSelectSlot(
        cardEl,
        'exp-sec',
        createCustomSelect({
          id: 'exp-sec',
          value: queryState.sectionId ?? taxonomy.topography[0]?.id ?? 'sec_01',
          ariaLabel: 'Book Section',
          options: taxonomy.topography.map((t) => ({
            value: t.id,
            label: `${t.code} — ${t.title}`,
            badge: `${t.cardCount}`,
          })),
          onChange: (val) => {
            queryState.sectionId = val;
            queryState.subtopic = 'ALL';
            statusMsg = '';
            statusTone = 'info';
            render();
          },
        }),
        selectHandles,
      );

      mountSelectSlot(
        cardEl,
        'exp-subtopic',
        createCustomSelect({
          id: 'exp-subtopic',
          value: queryState.subtopic ?? 'ALL',
          ariaLabel: 'Subtopic',
          options: [
            { value: 'ALL', label: 'All Subtopics' },
            ...(secNode?.subtopics ?? []).map((s) => ({ value: s, label: s })),
          ],
          onChange: (val) => {
            queryState.subtopic = val;
            statusMsg = '';
            statusTone = 'info';
            render();
          },
        }),
        selectHandles,
      );
    }

    if (queryState.kind === 'blok' || queryState.kind === 'subblok') {
      const blokList = queryState.kind === 'subblok' ? blokWithPrak : taxonomy.unsoedBloks;
      mountSelectSlot(
        cardEl,
        'exp-blok',
        createCustomSelect({
          id: 'exp-blok',
          value: queryState.blokId ?? blokList[0]?.id ?? 'blok_1_2',
          ariaLabel: 'Unsoed Blok',
          options: blokList.map((b) => ({
            value: b.id,
            label: `${b.code} — ${b.title}`,
            badge: `${b.netterCardCount} Netter`,
          })),
          onChange: (val) => {
            queryState.blokId = val as UnsoedBlokId;
            queryState.praktikum = 'ALL';
            statusMsg = '';
            statusTone = 'info';
            render();
          },
        }),
        selectHandles,
      );

      if (queryState.kind === 'subblok') {
        mountSelectSlot(
          cardEl,
          'exp-prak',
          createCustomSelect({
            id: 'exp-prak',
            value: queryState.praktikum ?? 'ALL',
            ariaLabel: 'Sub-Blok or Lab',
            options: [
              { value: 'ALL', label: 'All Labs' },
              ...praktikums.map((p) => ({ value: p, label: p })),
            ],
            onChange: (val) => {
              queryState.praktikum = val;
              statusMsg = '';
              statusTone = 'info';
              render();
            },
          }),
          selectHandles,
        );
      }
    }

    if (queryState.kind === 'section' || queryState.kind === 'blok' || queryState.kind === 'subblok') {
      mountSelectSlot(
        cardEl,
        'exp-mastery',
        createCustomSelect({
          id: 'exp-mastery',
          value: queryState.masteryFilter ?? 'all',
          ariaLabel: 'Leitner Filter',
          options: [
            { value: 'all', label: 'All Boxes' },
            { value: 'belum_setengah', label: 'Not Mastered (Box 1 + 2)' },
            { value: 'box1', label: 'Unseen Only (Box 1)' },
            { value: 'box3', label: 'Mastered Only (Box 3)' },
          ],
          onChange: (val) => {
            queryState.masteryFilter = val as ExportQuery['masteryFilter'];
            statusMsg = '';
            statusTone = 'info';
            render();
          },
        }),
        selectHandles,
      );
    }

    const runAction = async (fn: () => Promise<void>) => {
      isBusy = true;
      statusMsg = '';
      statusTone = 'info';
      const btns = Array.from(cardEl.querySelectorAll<HTMLButtonElement>('button'));
      btns.forEach((b) => (b.disabled = true));
      try {
        await fn();
      } catch (err) {
        setLiveStatus(err instanceof Error ? err.message : 'Export failed.', 'error');
      } finally {
        isBusy = false;
        render();
      }
    };

    cardEl.querySelector('#exp-apkg')?.addEventListener('click', () => {
      void runAction(async () => {
        setLiveStatus('Loading SQLite WASM & JSZip...', 'info');
        await handlers.onExportApkg({ ...queryState }, (msg) => {
          setLiveStatus(msg, 'info');
        });
        setLiveStatus('.apkg downloaded.', 'success');
        showToast('.apkg downloaded.');
      });
    });

    cardEl.querySelector('#exp-tsv')?.addEventListener('click', () => {
      void runAction(async () => {
        await handlers.onExportTsv({ ...queryState });
        setLiveStatus('.tsv downloaded.', 'success');
        showToast('.tsv downloaded.');
      });
    });

    cardEl.querySelector('#exp-copy-tsv')?.addEventListener('click', () => {
      void runAction(async () => {
        await handlers.onCopyTsv({ ...queryState });
        setLiveStatus('TSV copied to clipboard.', 'success');
        showToast('TSV copied.');
      });
    });

    cardEl.querySelector('#exp-media-zip')?.addEventListener('click', () => {
      void runAction(async () => {
        setLiveStatus('Packing media ZIP...', 'info');
        await handlers.onExportMediaZip({ ...queryState }, (msg) => {
          setLiveStatus(msg, 'info');
        });
        setLiveStatus('Media .zip downloaded.', 'success');
        showToast('Media .zip downloaded.');
      });
    });

    cardEl.querySelector('#exp-close')?.addEventListener('click', close);
    cardEl.querySelector('#exp-done')?.addEventListener('click', close);

    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    if (isBusy) return;
    destroySelectHandles(selectHandles);
    releaseFocus?.();
    backdrop.remove();
    handlers.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  render();
  return close;
}

export function openPasscodeModal(
  verifyFn: (code: string) => Promise<boolean>,
  onUnlocked: (code: string) => void,
  onClose: () => void,
  purpose = 'add or save cards to repo storage',
): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `
    <div class="modal-card" style="max-width:420px;">
      <div class="modal-header">
        <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.lock}<span>Passcode Required</span></h2>
        <button type="button" class="modal-close" id="pc-close">Close</button>
      </div>
      <div class="modal-body">
        <p style="margin-top:0;font-size:13px;color:var(--ink-muted);">
          Enter the admin passcode to ${escapeHtml(purpose)}.
        </p>
        <form id="pc-form" class="form-grid">
          <div class="form-field">
            <label for="pc-input">Passcode</label>
            <input id="pc-input" type="password" autocomplete="current-password" placeholder="Enter passcode..." autofocus />
          </div>
          <div id="pc-error" style="min-height:18px;font-size:12px;font-weight:700;color:var(--crimson);"></div>
        </form>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="pc-cancel">Cancel</button>
        <button type="submit" form="pc-form" class="btn btn-primary" id="pc-submit">Unlock</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  const cardEl = backdrop.querySelector<HTMLElement>('.modal-card')!;
  const releaseFocus = trapFocus(cardEl);
  const input = backdrop.querySelector<HTMLInputElement>('#pc-input')!;
  const errEl = backdrop.querySelector<HTMLElement>('#pc-error')!;
  const submitBtn = backdrop.querySelector<HTMLButtonElement>('#pc-submit')!;

  let busy = false;
  const close = () => {
    if (busy) return;
    releaseFocus();
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#pc-close')?.addEventListener('click', close);
  backdrop.querySelector('#pc-cancel')?.addEventListener('click', close);

  backdrop.querySelector<HTMLFormElement>('#pc-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    const code = input.value.trim();
    if (!code) {
      errEl.textContent = 'Please enter the passcode.';
      input.focus();
      return;
    }
    busy = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying...';
    errEl.textContent = '';
    try {
      const ok = await verifyFn(code);
      if (!ok) {
        busy = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Unlock';
        errEl.textContent = 'Invalid passcode.';
        input.select();
        return;
      }
      busy = false;
      releaseFocus();
      backdrop.remove();
      onClose();
      onUnlocked(code);
    } catch (err) {
      busy = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Unlock';
      errEl.textContent = err instanceof Error ? err.message : 'Verification failed.';
    }
  });

  window.setTimeout(() => input.focus(), 20);
  return close;
}

export function openMoveDeckModal(
  card: Card,
  taxonomy: TaxonomyData,
  onMove: (patch: {
    topographyNodeId: string;
    topographyAncestry: string[];
    unsoedBlokIds: UnsoedBlokId[];
  }) => Promise<void>,
  onClose: () => void,
): () => void {
  const state = {
    topoId: card.topographyNodeId || taxonomy.topography[0]?.id || 'sec_01',
    subtopic: card.topographyAncestry[2] || '',
    bloks: new Set<UnsoedBlokId>(card.unsoedBlokIds),
  };
  let busy = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  cardEl.style.maxWidth = '500px';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  const selectHandles: CustomSelectHandle[] = [];
  let subSelectHandle: CustomSelectHandle | null = null;
  let releaseFocus: (() => void) | null = null;

  const render = () => {
    destroySelectHandles(selectHandles);
    subSelectHandle = null;

    const sec = taxonomy.topography.find((t) => t.id === state.topoId) ?? taxonomy.topography[0];
    const subtopics = Array.from(
      new Set([...(sec?.subtopics ?? []), ...(state.subtopic ? [state.subtopic] : [])]),
    );

    cardEl.innerHTML = `
      <div class="modal-header">
        <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.folderMove}<span>Move Deck · ${escapeHtml(card.id)}</span></h2>
        <button type="button" class="modal-close" id="md-close">Close</button>
      </div>
      <div class="modal-body">
        <p style="margin-top:0;font-size:13px;color:var(--ink-muted);">
          Reassign <strong>${escapeHtml(card.back.titleTa2Converted)}</strong> to another Book Section or Unsoed Blok deck.
        </p>
        <div class="form-grid">
          <div class="form-field">
            <label for="md-topo">Axis 1 · Book Section</label>
            <div data-select-slot="md-topo"></div>
          </div>

          <div class="form-field">
            <label for="md-sub">Subtopic (Optional)</label>
            <div data-select-slot="md-sub"></div>
          </div>

          <div class="form-field">
            <label>Axis 2 · Unsoed Bloks</label>
            <div style="display:flex;flex-wrap:wrap;gap:10px;padding:4px 0;">
              ${taxonomy.unsoedBloks
                .map(
                  (b) => `
                  <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;text-transform:none;color:var(--ink);font-weight:600;cursor:pointer;">
                    <input type="checkbox" data-md-blok="${escapeHtml(b.id)}" ${state.bloks.has(b.id) ? 'checked' : ''} style="width:auto;" />
                    ${escapeHtml(b.code)}
                  </label>
                `,
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="md-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="md-save" ${busy ? 'disabled' : ''}>${busy ? 'Moving...' : 'Move Card'}</button>
      </div>
    `;

    cardEl.querySelector('#md-close')?.addEventListener('click', close);
    cardEl.querySelector('#md-cancel')?.addEventListener('click', close);

    mountSelectSlot(
      cardEl,
      'md-topo',
      createCustomSelect({
        id: 'md-topo',
        value: state.topoId,
        ariaLabel: 'Axis 1 Book Section',
        options: taxonomy.topography.map((t) => ({
          value: t.id,
          label: `${t.code} — ${t.title}`,
          badge: `${t.cardCount}`,
        })),
        onChange: (val) => {
          state.topoId = val;
          const nextSec = taxonomy.topography.find((t) => t.id === state.topoId);
          if (state.subtopic && !(nextSec?.subtopics ?? []).includes(state.subtopic)) {
            state.subtopic = '';
          }
          render();
        },
      }),
      selectHandles,
    );

    subSelectHandle = createCustomSelect({
      id: 'md-sub',
      value: state.subtopic,
      ariaLabel: 'Subtopic',
      options: [
        { value: '', label: 'General / Unspecified' },
        ...subtopics.map((s) => ({ value: s, label: s })),
      ],
      onChange: (val) => {
        state.subtopic = val;
      },
    });
    mountSelectSlot(cardEl, 'md-sub', subSelectHandle, selectHandles);

    cardEl.querySelectorAll<HTMLInputElement>('[data-md-blok]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const bid = cb.dataset.mdBlok as UnsoedBlokId;
        if (cb.checked) state.bloks.add(bid);
        else state.bloks.delete(bid);
      });
    });

    cardEl.querySelector('#md-save')?.addEventListener('click', async () => {
      if (busy) return;
      const topoTitle = taxonomy.topography.find((t) => t.id === state.topoId)?.title ?? state.topoId;
      const subVal = subSelectHandle ? subSelectHandle.getValue() : state.subtopic;
      const ancestry = subVal ? [state.topoId, topoTitle, subVal] : [state.topoId, topoTitle];

      busy = true;
      const saveBtn = cardEl.querySelector<HTMLButtonElement>('#md-save');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Moving...';
      }
      try {
        await onMove({
          topographyNodeId: state.topoId,
          topographyAncestry: ancestry,
          unsoedBlokIds: Array.from(state.bloks),
        });
        busy = false;
        close();
      } catch (err) {
        busy = false;
        if (saveBtn && saveBtn.isConnected) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Move Card';
        }
        showToast(err instanceof Error ? err.message : 'Failed to move deck.');
      }
    });

    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    if (busy) return;
    destroySelectHandles(selectHandles);
    releaseFocus?.();
    backdrop.remove();
    onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  render();
  return close;
}
