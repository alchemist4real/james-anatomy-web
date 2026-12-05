import type { Card, CardImageRef, IoRevealMode, OcclusionMask } from '../types';
import { escapeHtml, showToast, trapFocus } from '../core/dom';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { createCustomSelect, type CustomSelectHandle, type CustomSelectOption } from './CustomSelect';
import { UI_ICONS } from './icons';

export interface MaskEditorResult {
  masks: OcclusionMask[];
  ioRevealMode: IoRevealMode;
}

export interface MaskEditorModalOptions {
  card: Card;
  imageIndex?: number;
  initialMasks: OcclusionMask[];
  initialIoRevealMode: IoRevealMode;
  onSave: (result: MaskEditorResult) => Promise<void> | void;
  onClose: () => void;
}

const MIN_MASK_SIZE = 0.015;
const STYLE_ELEMENT_ID = 'ja-mask-editor-css';

let maskIdSeq = 0;
let groupIdSeq = 0;

function ensureMaskEditorStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    .modal-card.ja-io-modal {
      width: min(1120px, 100%);
      max-height: 92dvh;
    }

    .ja-io-header-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }

    .ja-io-body {
      padding: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 330px;
      min-height: 0;
      flex: 1 1 auto;
      overflow: hidden;
    }

    .ja-io-stage-col {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      background: var(--cream-plate);
      border-right: 1px solid var(--border);
    }

    .ja-io-stage-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 10px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--cream);
    }

    .ja-io-stage-hint {
      font-size: 11.5px;
      color: var(--ink-secondary);
      font-weight: 500;
      line-height: 1.35;
    }

    .ja-io-stage-controls {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .ja-io-pill-btn {
      height: 30px;
      padding: 0 11px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-strong);
      background: var(--cream-bright);
      color: var(--ink);
      font-size: 11.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }

    .ja-io-pill-btn:hover:not(:disabled) {
      border-color: var(--crimson);
      background: var(--cream);
    }

    .ja-io-pill-btn.active {
      background: var(--crimson);
      color: var(--cream-bright);
      border-color: var(--crimson);
    }

    .ja-io-pill-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .ja-io-viewport {
      flex: 1 1 auto;
      min-height: 280px;
      padding: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: auto;
      position: relative;
      user-select: none;
      -webkit-user-select: none;
    }

    .ja-io-canvas-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      max-width: 100%;
      line-height: 0;
      border-radius: 6px;
      box-shadow: var(--shadow-soft);
      background: var(--cream-bright);
      overflow: hidden;
    }

    .ja-io-img {
      display: block;
      max-width: 100%;
      max-height: 58dvh;
      width: auto;
      height: auto;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }

    .ja-io-overlay {
      position: absolute;
      inset: 0;
      cursor: crosshair;
      touch-action: none;
      z-index: 2;
    }

    .ja-io-mask {
      position: absolute;
      box-sizing: border-box;
      border: 2px solid #9A5B00;
      background: rgba(245, 176, 65, 0.72);
      border-radius: 4px;
      cursor: move;
      touch-action: none;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: box-shadow 120ms ease, border-color 120ms ease, background-color 120ms ease;
      min-width: 6px;
      min-height: 6px;
    }

    .ja-io-overlay.is-peek .ja-io-mask {
      background: rgba(245, 176, 65, 0.34);
    }

    .ja-io-mask:hover {
      border-color: var(--crimson);
      box-shadow: 0 0 0 2px rgba(180, 0, 35, 0.22);
    }

    .ja-io-mask.is-grouped {
      border-style: dashed;
    }

    .ja-io-mask.is-selected {
      border: 2px solid var(--crimson);
      background: rgba(180, 0, 35, 0.32);
      box-shadow: 0 0 0 2px var(--cream-bright), 0 0 0 4px var(--crimson);
      z-index: 4;
    }

    .ja-io-overlay.is-peek .ja-io-mask.is-selected {
      background: rgba(180, 0, 35, 0.20);
    }

    .ja-io-mask-tag {
      pointer-events: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 6px;
      border-radius: var(--radius-pill);
      background: rgba(28, 10, 14, 0.84);
      color: var(--cream-bright);
      font-size: 10px;
      font-weight: 800;
      line-height: 1.3;
      max-width: calc(100% - 6px);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      letter-spacing: 0.02em;
    }

    .ja-io-mask.is-selected .ja-io-mask-tag {
      background: var(--crimson);
      color: var(--cream-bright);
    }

    .ja-io-group-pip {
      padding: 0 4px;
      border-radius: 4px;
      background: var(--status-setengah);
      color: #1C0A0E;
      font-size: 9px;
      font-weight: 800;
    }

    .ja-io-resize-handle {
      position: absolute;
      right: -7px;
      bottom: -7px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--crimson);
      border: 2px solid var(--cream-bright);
      box-shadow: 0 2px 6px rgba(28, 10, 14, 0.36);
      cursor: nwse-resize;
      touch-action: none;
      z-index: 6;
    }

    .ja-io-resize-handle::after {
      content: '';
      position: absolute;
      inset: -7px;
    }

    .ja-io-draw-preview {
      position: absolute;
      box-sizing: border-box;
      border: 2px dashed var(--crimson);
      background: rgba(180, 0, 35, 0.22);
      border-radius: 4px;
      pointer-events: none;
      z-index: 8;
    }

    .ja-io-empty-stage {
      padding: 32px 20px;
      text-align: center;
      max-width: 360px;
      color: var(--ink-secondary);
      font-size: 13px;
      line-height: 1.5;
    }

    .ja-io-inspector {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 14px 16px;
      background: var(--cream-bright);
      overflow-y: auto;
      min-height: 0;
    }

    .ja-io-section {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .ja-io-section-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink-muted);
      margin: 0;
    }

    .ja-io-seg {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px;
      padding: 4px;
      background: var(--cream);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }

    .ja-io-seg-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink-secondary);
      border-radius: 9px;
      padding: 7px 8px;
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1.25;
      text-align: center;
      cursor: pointer;
      transition: background-color 150ms var(--ease-fashion), color 150ms ease, border-color 150ms ease;
    }

    .ja-io-seg-btn:hover:not(.active) {
      background: rgba(28, 10, 14, 0.05);
      color: var(--ink);
    }

    .ja-io-seg-btn.active {
      background: var(--crimson);
      color: var(--cream-bright);
      border-color: var(--crimson);
    }

    .ja-io-help-note {
      font-size: 11px;
      color: var(--ink-muted);
      line-height: 1.4;
      margin: 0;
    }

    .ja-io-inspector-card {
      padding: 11px 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--cream);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .ja-io-inspector-title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      font-weight: 700;
      color: var(--ink);
    }

    .ja-io-action-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
    }

    .ja-io-btn-sm {
      height: 34px;
      padding: 0 10px;
      font-size: 12px;
      border-radius: var(--radius-sm);
      justify-content: center;
    }

    .ja-io-btn-danger {
      color: var(--crimson) !important;
      border-color: var(--border-crimson) !important;
    }

    .ja-io-btn-danger:hover:not(:disabled) {
      background: rgba(180, 0, 35, 0.10) !important;
      border-color: var(--crimson) !important;
    }

    .ja-io-mask-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 185px;
      overflow-y: auto;
      padding-right: 2px;
    }

    .ja-io-mask-item {
      width: 100%;
      border: 1px solid var(--border-strong);
      background: var(--cream);
      color: var(--ink);
      border-radius: 10px;
      padding: 6px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
      font-size: 12px;
      cursor: pointer;
      transition: border-color 130ms ease, background-color 130ms ease;
    }

    .ja-io-mask-item:hover {
      border-color: var(--crimson);
    }

    .ja-io-mask-item.is-selected {
      border-color: var(--crimson);
      background: rgba(180, 0, 35, 0.09);
      font-weight: 700;
    }

    .ja-io-mask-item-main {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ja-io-error-banner {
      padding: 8px 11px;
      border-radius: var(--radius-sm);
      background: rgba(180, 0, 35, 0.10);
      border: 1px solid var(--border-crimson);
      color: var(--crimson);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.35;
    }

    .ja-io-footer {
      justify-content: space-between;
      align-items: center;
    }

    .ja-io-footer-stats {
      font-size: 12px;
      color: var(--ink-secondary);
      font-weight: 600;
    }

    .ja-io-footer-actions {
      display: inline-flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    @media (max-width: 840px) {
      .modal-card.ja-io-modal {
        max-height: 95dvh;
      }

      .ja-io-body {
        grid-template-columns: 1fr;
        overflow-y: auto;
      }

      .ja-io-stage-col {
        border-right: none;
        border-bottom: 1px solid var(--border);
      }

      .ja-io-viewport {
        min-height: 220px;
        padding: 10px;
      }

      .ja-io-img {
        max-height: 44dvh;
      }

      .ja-io-inspector {
        overflow-y: visible;
      }
    }
  `;
  document.head.appendChild(style);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clampMaskRect(x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const cw = round4(Math.max(MIN_MASK_SIZE, Math.min(1, w)));
  const ch = round4(Math.max(MIN_MASK_SIZE, Math.min(1, h)));
  const cx = round4(Math.max(0, Math.min(1 - cw, x)));
  const cy = round4(Math.max(0, Math.min(1 - ch, y)));
  return { x: cx, y: cy, w: cw, h: ch };
}

function createMaskId(): string {
  maskIdSeq += 1;
  return `m_${Date.now()}_${maskIdSeq}`;
}

function createGroupId(): string {
  groupIdSeq += 1;
  return `g_${Date.now()}_${groupIdSeq}`;
}

function buildGroupNumbers(masks: OcclusionMask[]): Map<string, number> {
  const map = new Map<string, number>();
  let seq = 1;
  for (const m of masks) {
    if (m.groupId && !map.has(m.groupId)) {
      map.set(m.groupId, seq++);
    }
  }
  return map;
}

function cleanupOrphanGroups(masks: OcclusionMask[]): void {
  const counts = new Map<string, number>();
  for (const m of masks) {
    if (m.groupId) {
      counts.set(m.groupId, (counts.get(m.groupId) ?? 0) + 1);
    }
  }
  for (const m of masks) {
    if (m.groupId && (counts.get(m.groupId) ?? 0) < 2) {
      delete m.groupId;
    }
  }
}

export function openMaskEditorModal(opts: MaskEditorModalOptions): () => void {
  ensureMaskEditorStyles();

  const images: CardImageRef[] = opts.card.front.images ?? [];
  const labelAnswers = opts.card.back.labelAnswers ?? [];

  let activeImageIndex =
    images.length > 0 ? Math.max(0, Math.min(images.length - 1, opts.imageIndex ?? 0)) : 0;
  let ioRevealMode: IoRevealMode = opts.initialIoRevealMode || 'hide_all_guess_one';
  let masks: OcclusionMask[] = opts.initialMasks.map((m) => ({
    ...m,
    imageIndex: m.imageIndex ?? 0,
    ...clampMaskRect(m.x, m.y, m.w, m.h),
  }));

  const selectedIds = new Set<string>();
  let multiSelectMode = false;
  let peekMode = false;
  let isSaving = false;
  let saveError: string | null = null;
  let imageLoadToken = 0;

  let labelSelectHandle: CustomSelectHandle | null = null;
  let releaseFocus: (() => void) | null = null;
  let isClosed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Image Occlusion Mask Editor');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card wide ja-io-modal';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  const getActiveImage = (): CardImageRef | undefined => images[activeImageIndex];

  const getCurrentImageMasks = (): OcclusionMask[] =>
    masks.filter((m) => (m.imageIndex ?? 0) === activeImageIndex);

  const getNextAutoLabelKey = (): string | undefined => {
    if (labelAnswers.length === 0) return undefined;
    const usedAll = new Set(masks.map((m) => m.labelKey).filter((k): k is string => Boolean(k)));
    const unusedCardWide = labelAnswers.find((l) => !usedAll.has(l.key));
    if (unusedCardWide) return unusedCardWide.key;

    const usedCurrentImg = new Set(
      getCurrentImageMasks()
        .map((m) => m.labelKey)
        .filter((k): k is string => Boolean(k)),
    );
    const unusedCurrent = labelAnswers.find((l) => !usedCurrentImg.has(l.key));
    return unusedCurrent?.key;
  };

  const getLabelSummary = (labelKey?: string): string => {
    if (!labelKey) return '';
    const match = labelAnswers.find((l) => l.key === labelKey);
    if (!match) return `#${labelKey}`;
    const name = match.ta2LatinDisplay || match.sourceTextEn;
    return name ? `${match.key} · ${name}` : `#${match.key}`;
  };

  const destroySelect = (): void => {
    labelSelectHandle?.destroy();
    labelSelectHandle = null;
  };

  const close = (): void => {
    if (isClosed) return;
    isClosed = true;
    destroySelect();
    document.removeEventListener('keydown', onKeyDown, true);
    releaseFocus?.();
    releaseFocus = null;
    backdrop.remove();
    opts.onClose();
  };

  const formatMaskBadgeText = (mask: OcclusionMask, idxInImage: number): string => {
    if (mask.labelKey) return `#${mask.labelKey}`;
    if (mask.answerText?.trim()) return mask.answerText.trim();
    return `M${idxInImage + 1}`;
  };

  const getSelectedMasks = (): OcclusionMask[] =>
    getCurrentImageMasks().filter((m) => selectedIds.has(m.id));

  const renderMasksLayer = (): void => {
    const overlay = cardEl.querySelector<HTMLElement>('#ja-io-overlay');
    if (!overlay) return;

    overlay.classList.toggle('is-peek', peekMode);
    const imgMasks = getCurrentImageMasks();
    const groupNumbers = buildGroupNumbers(masks);

    overlay.innerHTML = imgMasks
      .map((m, idx) => {
        const isSelected = selectedIds.has(m.id);
        const groupNum = m.groupId ? groupNumbers.get(m.groupId) : undefined;
        const badgeText = formatMaskBadgeText(m, idx);
        return `
          <div
            class="ja-io-mask ${isSelected ? 'is-selected' : ''} ${m.groupId ? 'is-grouped' : ''}"
            data-mask-id="${escapeHtml(m.id)}"
            style="left:${(m.x * 100).toFixed(3)}%;top:${(m.y * 100).toFixed(3)}%;width:${(m.w * 100).toFixed(3)}%;height:${(m.h * 100).toFixed(3)}%;"
            title="${escapeHtml(badgeText)}"
          >
            <span class="ja-io-mask-tag">
              ${groupNum ? `<span class="ja-io-group-pip">G${groupNum}</span>` : ''}
              <span>${escapeHtml(badgeText)}</span>
            </span>
            ${
              isSelected && selectedIds.size === 1
                ? `<div class="ja-io-resize-handle" data-resize-mask="${escapeHtml(m.id)}" aria-label="Resize mask"></div>`
                : ''
            }
          </div>
        `;
      })
      .join('');
  };

  const renderFooterStats = (): void => {
    const statsEl = cardEl.querySelector<HTMLElement>('#ja-io-footer-stats');
    if (!statsEl) return;
    const curCount = getCurrentImageMasks().length;
    const totalCount = masks.length;
    statsEl.textContent =
      images.length > 1
        ? `Image ${activeImageIndex + 1}: ${curCount} mask${curCount === 1 ? '' : 's'} · Total: ${totalCount}`
        : `${totalCount} occlusion mask${totalCount === 1 ? '' : 's'}`;
  };

  const renderInspector = (): void => {
    const inspectorEl = cardEl.querySelector<HTMLElement>('#ja-io-inspector');
    if (!inspectorEl) return;

    destroySelect();

    const imgMasks = getCurrentImageMasks();
    const selected = getSelectedMasks();
    const singleSelected = selected.length === 1 ? selected[0] : null;
    const canGroup = selected.length >= 2;
    const canUngroup = selected.some((m) => Boolean(m.groupId));
    const groupNumbers = buildGroupNumbers(masks);

    const modeHint =
      ioRevealMode === 'hide_all_guess_one'
        ? 'All masks stay hidden while guessing one target mask (classic Anki IO).'
        : 'Only the target mask is hidden; surrounding labels remain visible as context.';

    inspectorEl.innerHTML = `
      ${saveError ? `<div class="ja-io-error-banner">${escapeHtml(saveError)}</div>` : ''}

      <div class="ja-io-section">
        <p class="ja-io-section-label">Reveal Mode</p>
        <div class="ja-io-seg" role="group" aria-label="IO Reveal Mode">
          <button
            type="button"
            class="ja-io-seg-btn ${ioRevealMode === 'hide_all_guess_one' ? 'active' : ''}"
            data-io-mode="hide_all_guess_one"
          >Hide All, Guess One</button>
          <button
            type="button"
            class="ja-io-seg-btn ${ioRevealMode === 'hide_one_guess_one' ? 'active' : ''}"
            data-io-mode="hide_one_guess_one"
          >Hide One, Guess One</button>
        </div>
        <p class="ja-io-help-note">${escapeHtml(modeHint)}</p>
      </div>

      <div class="ja-io-section">
        <p class="ja-io-section-label">Selected Mask</p>
        ${
          singleSelected
            ? `
              <div class="ja-io-inspector-card">
                <div class="ja-io-inspector-title">
                  <span>Mask ${escapeHtml(formatMaskBadgeText(singleSelected, imgMasks.indexOf(singleSelected)))}</span>
                  ${
                    singleSelected.groupId
                      ? `<span class="badge badge-ochre">Group G${groupNumbers.get(singleSelected.groupId) ?? 1}</span>`
                      : `<span class="badge badge-muted tabular">${Math.round(singleSelected.w * 100)}×${Math.round(singleSelected.h * 100)}%</span>`
                  }
                </div>

                <div class="form-field">
                  <label for="ja-io-label-select">Linked Label Key</label>
                  <div data-select-slot="ja-io-label-select"></div>
                </div>

                <div class="form-field">
                  <label for="ja-io-answer-input">Custom Answer Text</label>
                  <input
                    id="ja-io-answer-input"
                    type="text"
                    value="${escapeHtml(singleSelected.answerText ?? '')}"
                    placeholder="${
                      singleSelected.labelKey
                        ? `Override (${escapeHtml(getLabelSummary(singleSelected.labelKey))})`
                        : 'Type structure name / answer...'
                    }"
                  />
                  ${
                    singleSelected.labelKey
                      ? `<p class="ja-io-help-note" style="margin-top:4px;">Linked: ${escapeHtml(getLabelSummary(singleSelected.labelKey))}</p>`
                      : ''
                  }
                </div>
              </div>
            `
            : selected.length >= 2
              ? `
                <div class="ja-io-inspector-card">
                  <div class="ja-io-inspector-title">
                    <span>${selected.length} Masks Selected</span>
                    <span class="badge badge-crimson">Multi</span>
                  </div>
                  <p class="ja-io-help-note">
                    Group selected masks to reveal them together on 1 Image Occlusion sub-card, or drag any selected mask to move them together.
                  </p>
                </div>
              `
              : `
                <div class="ja-io-inspector-card">
                  <p class="ja-io-help-note">
                    Drag on the image to draw a new mask. Click a mask to edit its label or answer. Hold <strong>Shift+Click</strong> (or toggle <strong>Multi</strong>) to select multiple masks for grouping.
                  </p>
                </div>
              `
        }
      </div>

      <div class="ja-io-section">
        <p class="ja-io-section-label">Group &amp; Cleanup</p>
        <div class="ja-io-action-grid">
          <button
            type="button"
            class="btn ja-io-btn-sm"
            id="ja-io-group-btn"
            ${canGroup ? '' : 'disabled'}
            title="Assign shared groupId so 2+ masks reveal together"
          >Group Selected</button>
          <button
            type="button"
            class="btn ja-io-btn-sm"
            id="ja-io-ungroup-btn"
            ${canUngroup ? '' : 'disabled'}
            title="Remove selected masks from their group"
          >Ungroup</button>
          <button
            type="button"
            class="btn ja-io-btn-sm ja-io-btn-danger"
            id="ja-io-delete-btn"
            ${selected.length > 0 ? '' : 'disabled'}
          >${UI_ICONS.trash}<span>${selected.length > 1 ? `Delete (${selected.length})` : 'Delete Mask'}</span></button>
          <button
            type="button"
            class="btn ja-io-btn-sm ja-io-btn-danger"
            id="ja-io-clear-btn"
            ${imgMasks.length > 0 ? '' : 'disabled'}
          >Clear Image Masks</button>
        </div>
      </div>

      <div class="ja-io-section">
        <p class="ja-io-section-label">Masks on Image (${imgMasks.length})</p>
        ${
          imgMasks.length === 0
            ? `<p class="ja-io-help-note">No masks on this image yet.</p>`
            : `<div class="ja-io-mask-list">
                ${imgMasks
                  .map((m, idx) => {
                    const isSel = selectedIds.has(m.id);
                    const grp = m.groupId ? groupNumbers.get(m.groupId) : undefined;
                    const primaryText = m.answerText?.trim()
                      ? m.answerText.trim()
                      : m.labelKey
                        ? getLabelSummary(m.labelKey)
                        : `Mask ${idx + 1}`;
                    return `
                      <button
                        type="button"
                        class="ja-io-mask-item ${isSel ? 'is-selected' : ''}"
                        data-list-mask-id="${escapeHtml(m.id)}"
                      >
                        <span class="ja-io-mask-item-main">${escapeHtml(primaryText)}</span>
                        ${grp ? `<span class="badge badge-ochre">G${grp}</span>` : ''}
                        ${m.labelKey ? `<span class="badge badge-muted">#${escapeHtml(m.labelKey)}</span>` : ''}
                      </button>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;

    // Reveal mode toggle listeners
    inspectorEl.querySelectorAll<HTMLButtonElement>('[data-io-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.ioMode as IoRevealMode;
        if (nextMode === ioRevealMode) return;
        ioRevealMode = nextMode;
        renderInspector();
      });
    });

    // Mount CustomSelect for single selected mask's labelKey (zero native <select>)
    if (singleSelected) {
      const slot = inspectorEl.querySelector('[data-select-slot="ja-io-label-select"]');
      if (slot) {
        const selectOptions: CustomSelectOption[] = [
          {
            value: '',
            label: labelAnswers.length > 0 ? 'None (Custom answer only)' : 'No preset card labels',
          },
          ...labelAnswers.map((l) => ({
            value: l.key,
            label: l.ta2LatinDisplay || l.sourceTextEn || `Label ${l.key}`,
            badge: `#${l.key}`,
          })),
        ];

        // If mask currently holds a labelKey not in labelAnswers, include it cleanly
        if (
          singleSelected.labelKey &&
          !labelAnswers.some((l) => l.key === singleSelected.labelKey)
        ) {
          selectOptions.push({
            value: singleSelected.labelKey,
            label: `Custom Key #${singleSelected.labelKey}`,
            badge: `#${singleSelected.labelKey}`,
          });
        }

        labelSelectHandle = createCustomSelect({
          id: 'ja-io-label-select',
          value: singleSelected.labelKey ?? '',
          options: selectOptions,
          ariaLabel: 'Linked Label Key',
          onChange: (val) => {
            if (val) {
              singleSelected.labelKey = val;
            } else {
              delete singleSelected.labelKey;
            }
            renderMasksLayer();
            renderInspector();
          },
        });
        slot.replaceWith(labelSelectHandle.root);
      }

      const answerInput = inspectorEl.querySelector<HTMLInputElement>('#ja-io-answer-input');
      answerInput?.addEventListener('input', () => {
        const val = answerInput.value;
        if (val.trim()) {
          singleSelected.answerText = val;
        } else {
          delete singleSelected.answerText;
        }
        renderMasksLayer();
        // Update mask list item text live without stealing input focus
        const listBtn = inspectorEl.querySelector<HTMLElement>(
          `[data-list-mask-id="${CSS.escape(singleSelected.id)}"] .ja-io-mask-item-main`,
        );
        if (listBtn) {
          const idx = imgMasks.indexOf(singleSelected);
          listBtn.textContent = val.trim()
            ? val.trim()
            : singleSelected.labelKey
              ? getLabelSummary(singleSelected.labelKey)
              : `Mask ${idx + 1}`;
        }
      });
    }

    inspectorEl.querySelector('#ja-io-group-btn')?.addEventListener('click', () => {
      if (selected.length < 2) return;
      const newGroupId = createGroupId();
      for (const m of selected) {
        m.groupId = newGroupId;
      }
      cleanupOrphanGroups(masks);
      renderMasksLayer();
      renderInspector();
      showToast(`Grouped ${selected.length} masks (reveal together).`);
    });

    inspectorEl.querySelector('#ja-io-ungroup-btn')?.addEventListener('click', () => {
      let changed = false;
      for (const m of selected) {
        if (m.groupId) {
          delete m.groupId;
          changed = true;
        }
      }
      if (!changed) return;
      cleanupOrphanGroups(masks);
      renderMasksLayer();
      renderInspector();
      showToast('Ungrouped selected mask(s).');
    });

    inspectorEl.querySelector('#ja-io-delete-btn')?.addEventListener('click', () => {
      deleteSelectedMasks();
    });

    inspectorEl.querySelector('#ja-io-clear-btn')?.addEventListener('click', () => {
      const count = getCurrentImageMasks().length;
      if (count === 0) return;
      masks = masks.filter((m) => (m.imageIndex ?? 0) !== activeImageIndex);
      selectedIds.clear();
      cleanupOrphanGroups(masks);
      renderMasksLayer();
      renderInspector();
      renderFooterStats();
      showToast(`Cleared ${count} mask${count === 1 ? '' : 's'} from image ${activeImageIndex + 1}.`);
    });

    inspectorEl.querySelectorAll<HTMLButtonElement>('[data-list-mask-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const maskId = btn.dataset.listMaskId;
        if (!maskId) return;
        if (e.shiftKey || multiSelectMode) {
          if (selectedIds.has(maskId)) selectedIds.delete(maskId);
          else selectedIds.add(maskId);
        } else {
          selectedIds.clear();
          selectedIds.add(maskId);
        }
        renderMasksLayer();
        renderInspector();
      });
    });
  };

  const deleteSelectedMasks = (): void => {
    if (selectedIds.size === 0) return;
    const removedCount = selectedIds.size;
    masks = masks.filter((m) => !selectedIds.has(m.id));
    selectedIds.clear();
    cleanupOrphanGroups(masks);
    renderMasksLayer();
    renderInspector();
    renderFooterStats();
    showToast(`Deleted ${removedCount} mask${removedCount === 1 ? '' : 's'}.`);
  };

  const loadActiveImage = async (): Promise<void> => {
    const activeImg = getActiveImage();
    const imgEl = cardEl.querySelector<HTMLImageElement>('#ja-io-img');
    const errEl = cardEl.querySelector<HTMLElement>('#ja-io-img-err');
    const canvasWrap = cardEl.querySelector<HTMLElement>('#ja-io-canvas-wrap');
    if (!activeImg || !imgEl || !canvasWrap) return;

    const token = ++imageLoadToken;
    errEl?.classList.add('hidden');
    canvasWrap.classList.remove('hidden');

    imgEl.onerror = () => {
      if (token !== imageLoadToken || !imgEl.isConnected) return;
      const fb = resolveMountFallbackUrl(activeImg);
      if (fb && imgEl.src !== fb) {
        imgEl.src = fb;
        return;
      }
      canvasWrap.classList.add('hidden');
      errEl?.classList.remove('hidden');
    };

    try {
      const src = await resolveCardImageSrc(activeImg);
      if (token !== imageLoadToken || !imgEl.isConnected) return;
      imgEl.src = src;
    } catch {
      if (token !== imageLoadToken || !imgEl.isConnected) return;
      canvasWrap.classList.add('hidden');
      errEl?.classList.remove('hidden');
    }
  };

  const attachOverlayInteractions = (): void => {
    const overlay = cardEl.querySelector<HTMLElement>('#ja-io-overlay');
    if (!overlay) return;

    type InteractionState =
      | {
          kind: 'draw';
          pointerId: number;
          startNormX: number;
          startNormY: number;
          startClientX: number;
          startClientY: number;
          rect: DOMRect;
          previewEl: HTMLDivElement;
          moved: boolean;
        }
      | {
          kind: 'move';
          pointerId: number;
          targetMaskId: string;
          startClientX: number;
          startClientY: number;
          rect: DOMRect;
          moved: boolean;
          shiftOrMulti: boolean;
          origins: Array<{ id: string; x: number; y: number; w: number; h: number }>;
        }
      | {
          kind: 'resize';
          pointerId: number;
          targetMaskId: string;
          startClientX: number;
          startClientY: number;
          rect: DOMRect;
          origX: number;
          origY: number;
          origW: number;
          origH: number;
        };

    let interaction: InteractionState | null = null;

    const getClientCoords = (e: PointerEvent): { x: number; y: number } => ({
      x: e.clientX,
      y: e.clientY,
    });

    const onPointerDown = (e: PointerEvent): void => {
      if (e.button > 0 || interaction) return;
      const rect = overlay.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const target = e.target as HTMLElement;
      const resizeTarget = target.closest<HTMLElement>('[data-resize-mask]');
      const maskTarget = target.closest<HTMLElement>('[data-mask-id]');

      if (resizeTarget) {
        const maskId = resizeTarget.dataset.resizeMask;
        const mask = masks.find((m) => m.id === maskId);
        if (!mask) return;
        e.preventDefault();
        e.stopPropagation();
        overlay.setPointerCapture(e.pointerId);
        interaction = {
          kind: 'resize',
          pointerId: e.pointerId,
          targetMaskId: mask.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          rect,
          origX: mask.x,
          origY: mask.y,
          origW: mask.w,
          origH: mask.h,
        };
        return;
      }

      if (maskTarget) {
        const maskId = maskTarget.dataset.maskId;
        const mask = masks.find((m) => m.id === maskId);
        if (!mask) return;
        e.preventDefault();
        e.stopPropagation();

        const shiftOrMulti = e.shiftKey || multiSelectMode;
        if (!shiftOrMulti && !selectedIds.has(mask.id)) {
          selectedIds.clear();
          selectedIds.add(mask.id);
          // Update selection styling immediately without recreating DOM
          overlay.querySelectorAll<HTMLElement>('.ja-io-mask').forEach((el) => {
            el.classList.toggle('is-selected', el.dataset.maskId === mask.id);
          });
        }

        const moveIds = selectedIds.has(mask.id) ? Array.from(selectedIds) : [mask.id];
        const origins = masks
          .filter((m) => moveIds.includes(m.id))
          .map((m) => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h }));

        overlay.setPointerCapture(e.pointerId);
        interaction = {
          kind: 'move',
          pointerId: e.pointerId,
          targetMaskId: mask.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          rect,
          moved: false,
          shiftOrMulti,
          origins,
        };
        return;
      }

      // Pointerdown on empty canvas area -> draw new mask
      e.preventDefault();
      const { x, y } = getClientCoords(e);
      const startNormX = clamp01((x - rect.left) / rect.width);
      const startNormY = clamp01((y - rect.top) / rect.height);

      const previewEl = document.createElement('div');
      previewEl.className = 'ja-io-draw-preview';
      previewEl.style.left = `${(startNormX * 100).toFixed(3)}%`;
      previewEl.style.top = `${(startNormY * 100).toFixed(3)}%`;
      previewEl.style.width = '0%';
      previewEl.style.height = '0%';
      overlay.appendChild(previewEl);

      overlay.setPointerCapture(e.pointerId);
      interaction = {
        kind: 'draw',
        pointerId: e.pointerId,
        startNormX,
        startNormY,
        startClientX: x,
        startClientY: y,
        rect,
        previewEl,
        moved: false,
      };
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!interaction || e.pointerId !== interaction.pointerId) return;

      if (interaction.kind === 'draw') {
        const dist = Math.hypot(e.clientX - interaction.startClientX, e.clientY - interaction.startClientY);
        if (dist >= 4) interaction.moved = true;

        const curX = clamp01((e.clientX - interaction.rect.left) / interaction.rect.width);
        const curY = clamp01((e.clientY - interaction.rect.top) / interaction.rect.height);
        const left = Math.min(interaction.startNormX, curX);
        const top = Math.min(interaction.startNormY, curY);
        const width = Math.abs(curX - interaction.startNormX);
        const height = Math.abs(curY - interaction.startNormY);

        interaction.previewEl.style.left = `${(left * 100).toFixed(3)}%`;
        interaction.previewEl.style.top = `${(top * 100).toFixed(3)}%`;
        interaction.previewEl.style.width = `${(width * 100).toFixed(3)}%`;
        interaction.previewEl.style.height = `${(height * 100).toFixed(3)}%`;
        return;
      }

      if (interaction.kind === 'move') {
        const dxPx = e.clientX - interaction.startClientX;
        const dyPx = e.clientY - interaction.startClientY;
        if (!interaction.moved && Math.hypot(dxPx, dyPx) < 4) return;
        interaction.moved = true;

        const dxNorm = dxPx / interaction.rect.width;
        const dyNorm = dyPx / interaction.rect.height;

        for (const orig of interaction.origins) {
          const m = masks.find((item) => item.id === orig.id);
          if (!m) continue;
          m.x = round4(Math.max(0, Math.min(1 - orig.w, orig.x + dxNorm)));
          m.y = round4(Math.max(0, Math.min(1 - orig.h, orig.y + dyNorm)));
          const maskEl = overlay.querySelector<HTMLElement>(`[data-mask-id="${CSS.escape(m.id)}"]`);
          if (maskEl) {
            maskEl.style.left = `${(m.x * 100).toFixed(3)}%`;
            maskEl.style.top = `${(m.y * 100).toFixed(3)}%`;
          }
        }
        return;
      }

      if (interaction.kind === 'resize') {
        const { targetMaskId, origX, origY, origW, origH, startClientX, startClientY, rect } = interaction;
        const dxNorm = (e.clientX - startClientX) / rect.width;
        const dyNorm = (e.clientY - startClientY) / rect.height;
        const m = masks.find((item) => item.id === targetMaskId);
        if (!m) return;

        m.w = round4(Math.max(MIN_MASK_SIZE, Math.min(1 - origX, origW + dxNorm)));
        m.h = round4(Math.max(MIN_MASK_SIZE, Math.min(1 - origY, origH + dyNorm)));

        const maskEl = overlay.querySelector<HTMLElement>(`[data-mask-id="${CSS.escape(m.id)}"]`);
        if (maskEl) {
          maskEl.style.width = `${(m.w * 100).toFixed(3)}%`;
          maskEl.style.height = `${(m.h * 100).toFixed(3)}%`;
        }
      }
    };

    const finishInteraction = (e: PointerEvent, cancelled: boolean): void => {
      if (!interaction || e.pointerId !== interaction.pointerId) return;
      const active = interaction;
      interaction = null;

      if (overlay.hasPointerCapture(e.pointerId)) {
        overlay.releasePointerCapture(e.pointerId);
      }

      if (active.kind === 'draw') {
        active.previewEl.remove();
        if (cancelled) return;

        const curX = clamp01((e.clientX - active.rect.left) / active.rect.width);
        const curY = clamp01((e.clientY - active.rect.top) / active.rect.height);
        const rawX = Math.min(active.startNormX, curX);
        const rawY = Math.min(active.startNormY, curY);
        const rawW = Math.abs(curX - active.startNormX);
        const rawH = Math.abs(curY - active.startNormY);

        if (!active.moved || (rawW < MIN_MASK_SIZE * 0.5 && rawH < MIN_MASK_SIZE * 0.5)) {
          // Plain tap on empty image deselects
          if (selectedIds.size > 0) {
            selectedIds.clear();
            renderMasksLayer();
            renderInspector();
          }
          return;
        }

        const clamped = clampMaskRect(rawX, rawY, rawW, rawH);
        const autoLabelKey = getNextAutoLabelKey();
        const newMask: OcclusionMask = {
          id: createMaskId(),
          imageIndex: activeImageIndex,
          ...clamped,
          ...(autoLabelKey ? { labelKey: autoLabelKey } : {}),
        };

        masks.push(newMask);
        selectedIds.clear();
        selectedIds.add(newMask.id);
        renderMasksLayer();
        renderInspector();
        renderFooterStats();
        return;
      }

      if (active.kind === 'move') {
        if (!active.moved) {
          if (active.shiftOrMulti) {
            if (selectedIds.has(active.targetMaskId)) {
              selectedIds.delete(active.targetMaskId);
            } else {
              selectedIds.add(active.targetMaskId);
            }
          } else {
            selectedIds.clear();
            selectedIds.add(active.targetMaskId);
          }
        }
        renderMasksLayer();
        renderInspector();
        return;
      }

      if (active.kind === 'resize') {
        renderMasksLayer();
        renderInspector();
      }
    };

    overlay.addEventListener('pointerdown', onPointerDown);
    overlay.addEventListener('pointermove', onPointerMove);
    overlay.addEventListener('pointerup', (e) => finishInteraction(e, false));
    overlay.addEventListener('pointercancel', (e) => finishInteraction(e, true));
  };

  const renderShell = (): void => {
    destroySelect();
    releaseFocus?.();
    releaseFocus = null;

    const activeImg = getActiveImage();
    const titleLabel = opts.card.back.titleTa2Converted || opts.card.back.titleSourceEn || opts.card.id;

    cardEl.innerHTML = `
      <div class="modal-header">
        <div class="ja-io-header-meta">
          <h2>Image Occlusion Editor</h2>
          <span class="badge badge-muted">${escapeHtml(titleLabel)}</span>
        </div>
        <button type="button" class="modal-close" id="ja-io-close">Close</button>
      </div>

      <div class="modal-body ja-io-body">
        <div class="ja-io-stage-col">
          <div class="ja-io-stage-bar">
            <span class="ja-io-stage-hint">
              Drag on image to create mask · Drag mask to move · Shift+Click to multi-select
            </span>
            <div class="ja-io-stage-controls">
              ${
                images.length > 1
                  ? `
                    <button type="button" class="ja-io-pill-btn" id="ja-io-prev-img" aria-label="Previous image">
                      ${UI_ICONS.chevLeft}<span>Prev</span>
                    </button>
                    <span class="badge badge-crimson tabular" id="ja-io-img-counter">
                      Image ${activeImageIndex + 1} / ${images.length}
                    </span>
                    <button type="button" class="ja-io-pill-btn" id="ja-io-next-img" aria-label="Next image">
                      <span>Next</span>${UI_ICONS.chevRight}
                    </button>
                  `
                  : ''
              }
              <button
                type="button"
                class="ja-io-pill-btn ${multiSelectMode ? 'active' : ''}"
                id="ja-io-multi-toggle"
                aria-pressed="${multiSelectMode ? 'true' : 'false'}"
                title="Toggle touch-friendly multi-select mode"
              >Multi-Select</button>
              <button
                type="button"
                class="ja-io-pill-btn ${peekMode ? 'active' : ''}"
                id="ja-io-peek-toggle"
                aria-pressed="${peekMode ? 'true' : 'false'}"
                title="Lower mask opacity to inspect labels underneath"
              >${UI_ICONS.eye}<span>Peek</span></button>
            </div>
          </div>

          <div class="ja-io-viewport">
            ${
              activeImg
                ? `
                  <div class="ja-io-canvas-wrap" id="ja-io-canvas-wrap">
                    <img
                      id="ja-io-img"
                      class="ja-io-img"
                      alt="${escapeHtml(activeImg.orientationCaption || titleLabel)}"
                      draggable="false"
                    />
                    <div class="ja-io-overlay ${peekMode ? 'is-peek' : ''}" id="ja-io-overlay"></div>
                  </div>
                  <div class="ja-io-empty-stage hidden" id="ja-io-img-err">
                    <p style="margin:0 0 10px;font-weight:700;">Failed to load image (${escapeHtml(activeImg.filename)})</p>
                    <button type="button" class="btn" id="ja-io-retry-img">Retry Image</button>
                  </div>
                `
                : `
                  <div class="ja-io-empty-stage">
                    <p style="margin:0;font-weight:700;">This card has no attached images.</p>
                    <p style="margin:6px 0 0;">Upload or attach an anatomy plate in Card Editor first before creating Image Occlusion masks.</p>
                  </div>
                `
            }
          </div>
        </div>

        <aside class="ja-io-inspector" id="ja-io-inspector" aria-label="Mask Inspector"></aside>
      </div>

      <div class="modal-footer ja-io-footer">
        <span class="ja-io-footer-stats tabular" id="ja-io-footer-stats"></span>
        <div class="ja-io-footer-actions">
          <button type="button" class="btn" id="ja-io-cancel">Cancel</button>
          <button type="button" class="btn btn-primary" id="ja-io-save">Save Masks</button>
        </div>
      </div>
    `;

    cardEl.querySelector('#ja-io-close')?.addEventListener('click', close);
    cardEl.querySelector('#ja-io-cancel')?.addEventListener('click', close);

    cardEl.querySelector('#ja-io-prev-img')?.addEventListener('click', () => {
      if (images.length <= 1) return;
      activeImageIndex = (activeImageIndex - 1 + images.length) % images.length;
      selectedIds.clear();
      renderShell();
    });

    cardEl.querySelector('#ja-io-next-img')?.addEventListener('click', () => {
      if (images.length <= 1) return;
      activeImageIndex = (activeImageIndex + 1) % images.length;
      selectedIds.clear();
      renderShell();
    });

    cardEl.querySelector('#ja-io-multi-toggle')?.addEventListener('click', (e) => {
      multiSelectMode = !multiSelectMode;
      const btn = e.currentTarget as HTMLButtonElement;
      btn.classList.toggle('active', multiSelectMode);
      btn.setAttribute('aria-pressed', multiSelectMode ? 'true' : 'false');
    });

    cardEl.querySelector('#ja-io-peek-toggle')?.addEventListener('click', (e) => {
      peekMode = !peekMode;
      const btn = e.currentTarget as HTMLButtonElement;
      btn.classList.toggle('active', peekMode);
      btn.setAttribute('aria-pressed', peekMode ? 'true' : 'false');
      cardEl.querySelector('#ja-io-overlay')?.classList.toggle('is-peek', peekMode);
    });

    cardEl.querySelector('#ja-io-retry-img')?.addEventListener('click', () => {
      void loadActiveImage();
    });

    cardEl.querySelector('#ja-io-save')?.addEventListener('click', async () => {
      if (isSaving) return;
      isSaving = true;
      saveError = null;

      const saveBtn = cardEl.querySelector<HTMLButtonElement>('#ja-io-save');
      const cancelBtn = cardEl.querySelector<HTMLButtonElement>('#ja-io-cancel');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
      }
      if (cancelBtn) cancelBtn.disabled = true;

      try {
        cleanupOrphanGroups(masks);
        await opts.onSave({
          masks: masks.map((m) => ({ ...m })),
          ioRevealMode,
        });
        close();
      } catch (err) {
        isSaving = false;
        saveError = err instanceof Error ? err.message : 'Failed to save occlusion masks.';
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Masks';
        }
        if (cancelBtn) cancelBtn.disabled = false;
        renderInspector();
        showToast(saveError);
      }
    });

    attachOverlayInteractions();
    renderMasksLayer();
    renderInspector();
    renderFooterStats();
    void loadActiveImage();
    releaseFocus = trapFocus(cardEl);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isClosed) return;
    if (e.key === 'Escape') {
      // Allow an open CustomSelect dropdown to consume Escape first
      if (document.querySelector('.ja-select-menu')) return;
      e.preventDefault();
      close();
      return;
    }

    const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
      e.preventDefault();
      deleteSelectedMasks();
      return;
    }

    if (
      selectedIds.size > 0 &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 0.02 : 0.005;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      for (const m of getSelectedMasks()) {
        m.x = round4(Math.max(0, Math.min(1 - m.w, m.x + dx)));
        m.y = round4(Math.max(0, Math.min(1 - m.h, m.y + dy)));
      }
      renderMasksLayer();
    }
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && !isSaving) {
      close();
    }
  });

  document.addEventListener('keydown', onKeyDown, true);
  renderShell();

  return close;
}
