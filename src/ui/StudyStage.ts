import type {
  Card,
  FlipDisplayMode,
  IoRevealMode,
  LeitnerState,
  MasteryBox,
  OcclusionMask,
  StudyCardMode,
  StudyFace,
  StudyUnitRef,
  TaxonomyData,
} from '../types';
import { escapeHtml } from '../core/dom';
import { previewGradeIntervals } from '../core/leitner';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { UI_ICONS } from './icons';

export interface StudyStageProps {
  card: Card | null;
  studyUnit: StudyUnitRef | null;
  unitLeitner?: LeitnerState;
  face: StudyFace;
  flipMode?: FlipDisplayMode;
  studyMode?: StudyCardMode;
  ioRevealMode?: IoRevealMode;
  ioMasksHiddenOnBack?: boolean;
  boxCounts?: { box1: number; box2: number; box3: number; total: number };
  queueIndex: number;
  queueLength: number;
  canUndo: boolean;
  taxonomy: TaxonomyData;
  imageIndex: number;
  zoom: number;
  panX: number;
  panY: number;
  mobilePeeking: boolean;
  onImageIndexChange: (idx: number) => void;
  onZoomChange: (zoom: number, panX: number, panY: number) => void;
  onToggleMobilePeek: () => void;
  onToggleIoMasksOnBack?: () => void;
  onFlip: () => void;
  onStudyModeChange?: (mode: StudyCardMode) => void;
  onIoRevealModeChange?: (mode: IoRevealMode) => void;
  onEditMasks?: (card: Card) => void;
  onGrade: (box: MasteryBox, fromGesture?: boolean) => void;
  onManualMove: (box: MasteryBox) => void;
  onUndo: () => void;
  onMoveDeck: (card: Card) => void;
  onEditCard: (card: Card) => void;
  onDeleteCard: (card: Card) => void;
  onResetFilters: () => void;
  onAddCard: () => void;
  onOpenDafstruk: () => void;
}

const SWIPE_COMMIT_PX = 72;
const SWIPE_STAMP_PX = 24;

let lastRenderedUnitId: string | null = null;
let lastRenderedFace: StudyFace | null = null;

export function renderStudyStage(container: HTMLElement, props: StudyStageProps): void {
  const { card } = props;
  if (!card) {
    lastRenderedUnitId = null;
    lastRenderedFace = null;
    container.innerHTML = `
      <main class="study-stage ja-view-enter" style="justify-content:center;align-items:center;">
        <div class="text-front-card">
          <span class="badge badge-crimson">Empty Queue</span>
          <h2>No cards match this filter</h2>
          <p style="color:var(--ink-muted);margin-bottom:16px;">
            All cards here are done or excluded by active filters.
          </p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="btn-empty-reset">Reset Filter</button>
            <button type="button" class="btn" id="btn-empty-dafstruk">Dafstruk</button>
            <button type="button" class="btn" id="btn-empty-add">+ Card</button>
          </div>
        </div>
      </main>
    `;
    container.querySelector('#btn-empty-reset')?.addEventListener('click', props.onResetFilters);
    container.querySelector('#btn-empty-dafstruk')?.addEventListener('click', props.onOpenDafstruk);
    container.querySelector('#btn-empty-add')?.addEventListener('click', props.onAddCard);
    return;
  }

  const flipMode: FlipDisplayMode =
    props.flipMode ??
    (document.documentElement.getAttribute('data-flip') === 'single-side'
      ? 'single-side'
      : 'side-by-side');
  const studyMode: StudyCardMode =
    props.studyMode ??
    (document.documentElement.getAttribute('data-study-mode') === 'basic'
      ? 'basic'
      : 'image_occlusion');
  const ioRevealMode: IoRevealMode =
    card.ioRevealMode ??
    props.ioRevealMode ??
    (document.documentElement.getAttribute('data-io-reveal') === 'hide_one_guess_one'
      ? 'hide_one_guess_one'
      : 'hide_all_guess_one');

  const allMasks: OcclusionMask[] = card.occlusionMasks ?? [];
  const targetMaskSet = new Set(props.studyUnit?.maskIds ?? []);
  const targetLabelSet = new Set(props.studyUnit?.labelKeys ?? []);
  const isIoActive = studyMode === 'image_occlusion' && allMasks.length > 0 && targetMaskSet.size > 0;
  const activeUnitLeitner = props.unitLeitner ?? card.leitner;
  const activeUnitId = props.studyUnit?.unitId ?? card.id;

  const gradePreviews = previewGradeIntervals(activeUnitLeitner);

  const isFreshStudyMount = !container.querySelector('.study-stage');
  const isFlipTransition = lastRenderedUnitId === activeUnitId && lastRenderedFace !== props.face;
  const isCardChange = lastRenderedUnitId !== activeUnitId;
  lastRenderedUnitId = activeUnitId;
  lastRenderedFace = props.face;

  const surfaceClasses = [
    'card-surface',
    props.face === 'back' ? 'is-flipped' : '',
    flipMode === 'single-side' ? 'is-single-side' : '',
    isFlipTransition ? 'card-anim-flip' : isCardChange ? 'card-anim-enter' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const faceSwapClass = isFlipTransition || isCardChange ? 'face-anim-swap' : '';

  const secTitle =
    props.taxonomy.topography.find((t) => t.id === card.topographyNodeId)?.title ??
    card.topographyNodeId;
  const blokBadges = card.unsoedBlokIds
    .map((b) => b.replace('blok_', 'Blok ').replace('_', '.'))
    .join(', ');
  const covLabel =
    card.coverageStatus === 'BOTH_NETTER_AND_DAFSTRUK'
      ? 'Netter + Dafstruk'
      : card.coverageStatus === 'DAFSTRUK_ONLY'
        ? 'Dafstruk Recall'
        : 'Netter Only';

  const hasImages = card.front.images.length > 0;
  const activeImageIndex = hasImages
    ? Math.min(props.imageIndex, card.front.images.length - 1)
    : 0;
  const activeImg = hasImages ? card.front.images[activeImageIndex] : null;
  const masksOnImage = allMasks.filter((m) => m.imageIndex === activeImageIndex);

  const resolveMaskDisplayText = (mask: OcclusionMask): string => {
    if (mask.answerText?.trim()) return mask.answerText.trim();
    if (mask.labelKey) {
      const matched = card.back.labelAnswers.find((l) => l.key === mask.labelKey);
      if (matched) return matched.ta2LatinDisplay || matched.sourceTextEn || `#${mask.labelKey}`;
      return `#${mask.labelKey}`;
    }
    return '';
  };

  const renderMaskOverlays = () => {
    if (!isIoActive || masksOnImage.length === 0) return '';

    return masksOnImage
      .map((mask) => {
        const isTarget = targetMaskSet.has(mask.id);
        const maskX = mask.x;
        const maskY = mask.y;
        const maskW = mask.w;
        const maskH = mask.h;
        const centerX = maskX + maskW / 2;
        const centerY = maskY + maskH / 2;
        const baseStyle = `left:${(maskX * 100).toFixed(3)}%;top:${(maskY * 100).toFixed(3)}%;width:${(maskW * 100).toFixed(3)}%;height:${(maskH * 100).toFixed(3)}%;`;

        if (props.face === 'front') {
          if (isTarget) {
            // Pure opaque Anki crimson box hiding underlying Netter numbers cleanly
            const cls =
              ioRevealMode === 'hide_one_guess_one'
                ? 'is-target is-occluded'
                : 'is-target is-ha-target';
            return `<div class="io-mask ${cls}" style="${baseStyle}" data-mask-id="${escapeHtml(mask.id)}"></div>`;
          }
          if (ioRevealMode === 'hide_all_guess_one') {
            return `<div class="io-mask is-occluded" style="${baseStyle}" data-mask-id="${escapeHtml(mask.id)}"></div>`;
          }
          // HO-G1: non-target masks stay completely uncovered
          return '';
        }

        // Back face: reveal structure name text directly in-place on the diagram
        if (isTarget) {
          const text = resolveMaskDisplayText(mask);
          if (!text) {
            return `<div class="io-mask is-revealed" style="${baseStyle}" data-mask-id="${escapeHtml(mask.id)}"></div>`;
          }

          let anchorClass = 'anchor-center';
          let pillStyle = `left:${(centerX * 100).toFixed(3)}%;top:${(centerY * 100).toFixed(3)}%;min-width:${(maskW * 100).toFixed(3)}%;min-height:${(maskH * 100).toFixed(3)}%;max-width:74%;`;
          if (centerX >= 0.6) {
            anchorClass = 'anchor-right';
            const rightPct = Math.max(1, (1 - (maskX + maskW)) * 100);
            const maxW = Math.min(82, (maskX + maskW) * 94);
            pillStyle = `right:${rightPct.toFixed(3)}%;top:${(centerY * 100).toFixed(3)}%;min-width:${(maskW * 100).toFixed(3)}%;min-height:${(maskH * 100).toFixed(3)}%;max-width:${maxW.toFixed(1)}%;`;
          } else if (centerX <= 0.4) {
            anchorClass = 'anchor-left';
            const leftPct = Math.max(1, maskX * 100);
            const maxW = Math.min(82, (1 - maskX) * 94);
            pillStyle = `left:${leftPct.toFixed(3)}%;top:${(centerY * 100).toFixed(3)}%;min-width:${(maskW * 100).toFixed(3)}%;min-height:${(maskH * 100).toFixed(3)}%;max-width:${maxW.toFixed(1)}%;`;
          }

          return `
            <div class="io-mask is-revealed is-text-reveal ${anchorClass}" style="${pillStyle}" data-mask-id="${escapeHtml(mask.id)}" title="${escapeHtml(text)}">
              <span class="io-reveal-text">${escapeHtml(text)}</span>
            </div>
          `;
        }

        if (!props.ioMasksHiddenOnBack && ioRevealMode === 'hide_all_guess_one') {
          return `<div class="io-mask is-occluded is-back-dim" style="${baseStyle}" data-mask-id="${escapeHtml(mask.id)}"></div>`;
        }
        return '';
      })
      .join('');
  };

  const renderImagePane = (paneId: string, extraClass = '') => {
    if (!activeImg) {
      return `
        <div class="${extraClass}" id="${paneId}">
          ${paneId === 'back-pane' ? `<button type="button" class="btn mobile-close-peek" data-stop-flip="true" id="btn-close-peek">← Answers</button>` : ''}
          <div class="text-front-card">
            <span class="badge badge-ochre">${escapeHtml(covLabel)}</span>
            <h2>${escapeHtml(card.front.textPrompt || card.back.titleSourceEn)}</h2>
            <p style="color:var(--ink-muted);">
              Text recall card without image. Tap <strong>Edit</strong> to attach an image, or tap card to flip.
            </p>
          </div>
        </div>
      `;
    }

    return `
      <div class="${extraClass}" id="${paneId}">
        ${paneId === 'back-pane' ? `<button type="button" class="btn mobile-close-peek" data-stop-flip="true" id="btn-close-peek">← Answers</button>` : ''}
        <div class="plate-toolbar" data-stop-flip="true">
          ${
            isIoActive && props.face === 'back' && ioRevealMode === 'hide_all_guess_one'
              ? `<button type="button" class="btn" id="btn-toggle-io-masks" title="Toggle Occlusion Masks on Diagram">${props.ioMasksHiddenOnBack ? 'Hide Others' : 'Toggle Masks'}</button>`
              : ''
          }
          <button type="button" class="btn" id="${paneId}-zoom-out" title="Zoom Out" aria-label="Zoom Out">${UI_ICONS.minus}</button>
          <button type="button" class="btn tabular" id="${paneId}-zoom-reset" title="Reset Zoom (Esc)">${Math.round(props.zoom * 100)}%</button>
          <button type="button" class="btn" id="${paneId}-zoom-in" title="Zoom In" aria-label="Zoom In">${UI_ICONS.plus}</button>
        </div>

        <div
          id="${paneId}-canvas-wrap"
          class="plate-canvas-wrap"
          style="transform:translate(${props.panX}px, ${props.panY}px) scale(${props.zoom});"
        >
          <img
            id="${paneId}-img"
            class="plate-img"
            alt="${escapeHtml(card.back.titleTa2Converted)}"
            draggable="false"
          />
          <div id="${paneId}-masks" class="io-mask-layer" aria-hidden="true">
            ${renderMaskOverlays()}
          </div>
        </div>

        <div id="${paneId}-err" class="img-error-box hidden">
          <p style="margin:0 0 8px;font-weight:700;">Failed to load image (${escapeHtml(activeImg.filename)})</p>
          <button type="button" class="btn" data-stop-flip="true" id="${paneId}-retry">Retry</button>
        </div>

        ${
          card.front.images.length > 1
            ? `<div class="plate-nav" data-stop-flip="true">
                <button type="button" class="btn" id="${paneId}-prev-img" aria-label="Prev Image">${UI_ICONS.chevLeft}</button>
                <span class="tabular">${activeImageIndex + 1} / ${card.front.images.length}</span>
                <button type="button" class="btn" id="${paneId}-next-img" aria-label="Next Image">${UI_ICONS.chevRight}</button>
              </div>`
            : ''
        }
      </div>
    `;
  };

  const renderTargetSpotlight = () => {
    if (!isIoActive) return '';
    const targetMasks = allMasks.filter((m) => targetMaskSet.has(m.id));
    const matchedLabels = card.back.labelAnswers.filter((l) => targetLabelSet.has(l.key));
    const customAnswers = targetMasks
      .map((m) => ({
        key: m.labelKey ?? '',
        text: m.answerText?.trim() ?? '',
      }))
      .filter((x) => x.text.length > 0);

    if (matchedLabels.length === 0 && customAnswers.length === 0) {
      return `
        <div class="io-target-spotlight">
          <div class="io-target-eyebrow">Target Structure (${ioRevealMode === 'hide_all_guess_one' ? 'Hide All, Guess One' : 'Hide One, Guess One'})</div>
          <div class="io-target-main">Region highlighted in green on the plate</div>
        </div>
      `;
    }

    const itemsHtml =
      matchedLabels.length > 0
        ? matchedLabels
            .map(
              (l) => `
                <div class="io-target-item">
                  <span class="label-badge tabular">${escapeHtml(l.key)}</span>
                  <div>
                    <div class="io-target-main">${escapeHtml(l.ta2LatinDisplay)}</div>
                    <div class="label-en-sub">
                      <span>${escapeHtml(l.sourceTextEn)}</span>
                      ${l.ta2Id ? `<span class="badge badge-muted tabular">TA2 #${l.ta2Id}</span>` : ''}
                    </div>
                  </div>
                </div>
              `,
            )
            .join('')
        : customAnswers
            .map(
              (c, idx) => `
                <div class="io-target-item">
                  <span class="label-badge tabular">${escapeHtml(c.key || String(idx + 1))}</span>
                  <div class="io-target-main">${escapeHtml(c.text)}</div>
                </div>
              `,
            )
            .join('');

    return `
      <div class="io-target-spotlight">
        <div class="io-target-eyebrow">
          Target Structure · ${ioRevealMode === 'hide_all_guess_one' ? 'Hide All, Guess One' : 'Hide One, Guess One'}
        </div>
        ${itemsHtml}
      </div>
    `;
  };

  const renderBackAnswers = () => {
    const labelsHtml = card.back.labelAnswers
      .map((l) => {
        const isTargetRow = isIoActive && targetLabelSet.has(l.key);
        const flagBadge =
          l.reviewStatus !== 'VERIFIED'
            ? `<span class="badge badge-ochre">${escapeHtml(l.reviewStatus.replace('FLAGGED_', ''))}</span>`
            : '';
        return `
          <li class="label-row ${isTargetRow ? 'is-io-target-row' : ''}">
            <span class="label-badge tabular">${escapeHtml(l.key)}</span>
            <div>
              <div class="label-ta2">${escapeHtml(l.ta2LatinDisplay)}</div>
              <div class="label-en-sub">
                <span>${escapeHtml(l.sourceTextEn)}</span>
                ${l.ta2Id ? `<span class="badge badge-muted tabular">TA2 #${l.ta2Id}</span>` : ''}
                ${flagBadge}
              </div>
            </div>
          </li>
        `;
      })
      .join('');

    const ma = card.back.structuredAttributes;
    const muscleHtml =
      ma && Object.keys(ma).length > 0
        ? `<div class="attr-block">
            <h4>Muscle Attributes</h4>
            <div class="attr-grid">
              ${Object.entries(ma)
                .map(([k, v]) => `<div class="attr-row"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</div>`)
                .join('')}
            </div>
          </div>`
        : '';

    const commentHtml = card.back.commentBlock
      ? `<div class="attr-block"><h4>Comment</h4><div>${escapeHtml(card.back.commentBlock)}</div></div>`
      : '';

    const clinicalHtml = card.back.clinicalBlock
      ? `<div class="attr-block"><h4>Clinical</h4><div>${escapeHtml(card.back.clinicalBlock)}</div></div>`
      : '';

    const dafSamples = card.dafstrukSamples ?? [];
    const dafHtml =
      dafSamples.length > 0
        ? `<div class="attr-block">
            <h4>Dafstruk Links (${card.dafstrukEntryCount ?? dafSamples.length} items)</h4>
            <div style="display:grid;gap:4px;font-size:calc(12px * var(--font-scale));">
              ${dafSamples
                .map(
                  (d) =>
                    `<div><span class="badge badge-muted">${escapeHtml(d.blokId.replace('blok_', 'Blok ').replace('_', '.'))}</span> <strong>${escapeHtml(d.ta2Latin || d.struktur)}</strong> <span style="color:var(--ink-muted);">(${escapeHtml(d.struktur)}${d.stase ? ` · St ${escapeHtml(d.stase)}` : ''})</span></div>`,
                )
                .join('')}
            </div>
          </div>`
        : '';

    const peekBarClasses = [
      'mobile-peek-bar',
      flipMode === 'single-side' ? 'single-side-peek-bar' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return `
      <div class="back-answer-pane" id="ja-back-answers">
        ${
          hasImages
            ? `<div class="${peekBarClasses}" data-stop-flip="true">
                <button type="button" class="btn" id="btn-mobile-peek">
                  ${UI_ICONS.eye}<span>${props.mobilePeeking ? 'Hide Plate' : 'Peek Plate'}</span>
                </button>
              </div>`
            : ''
        }
        ${renderTargetSpotlight()}
        <h2 class="back-title-ta2">${escapeHtml(card.back.titleTa2Converted)}</h2>
        <p class="back-title-en">
          Netter: ${escapeHtml(card.back.titleSourceEn)}
          ${card.back.titleTa2Id ? ` · TA2 #${card.back.titleTa2Id}` : ''}
          ${card.atlasPlateRef ? ` · ${escapeHtml(card.atlasPlateRef)}` : ''}
        </p>
        ${isIoActive ? `<div class="io-all-labels-hdr">All Plate Labels (${card.back.labelAnswers.length})</div>` : ''}
        <ul class="label-list">${labelsHtml}</ul>
        ${muscleHtml}
        ${commentHtml}
        ${clinicalHtml}
        ${dafHtml}
      </div>
    `;
  };

  const targetHintLabel =
    isIoActive
      ? ioRevealMode === 'hide_all_guess_one'
        ? 'Guess the crimson box (HA-G1) · Tap card to reveal label'
        : 'Guess the covered label (HO-G1) · Tap card to reveal label'
      : 'Tap card to flip · Swipe → Mastered · ← Partial · ↑ Again';

  const unitLabelChip =
    isIoActive && props.face === 'back' && props.studyUnit?.labelKeys.length
      ? `<span class="badge badge-crimson tabular">#${escapeHtml(props.studyUnit.labelKeys.join('+'))}</span>`
      : '';

  container.innerHTML = `
    <div class="study-micro-header">
      <div class="micro-left">
        <span class="breadcrumb" title="${escapeHtml(`${secTitle} · ${blokBadges || 'General'} · ${card.netterCode || card.id}`)}">
          ${escapeHtml(secTitle)} · ${escapeHtml(blokBadges || 'General')} · ${escapeHtml(card.netterCode || card.id)}
        </span>
        <span class="queue-pos tabular">${props.queueIndex + 1} / ${props.queueLength}</span>
        ${unitLabelChip}
        <span class="badge ${card.coverageStatus === 'BOTH_NETTER_AND_DAFSTRUK' ? 'badge-green' : 'badge-muted'}">${escapeHtml(covLabel)}</span>
      </div>

      <div class="micro-right">
        <div class="study-mode-pill" role="group" aria-label="Study Mode">
          <button type="button" class="mode-toggle-btn ${studyMode === 'image_occlusion' ? 'active' : ''}" data-set-study-mode="image_occlusion" title="Image Occlusion (Per-mask HA-G1 / HO-G1)">IO</button>
          <button type="button" class="mode-toggle-btn ${studyMode === 'basic' ? 'active' : ''}" data-set-study-mode="basic" title="Basic Card (Full plate Front → Answers Back)">Basic</button>
        </div>
        ${
          studyMode === 'image_occlusion'
            ? `<div class="study-mode-pill io-submode-pill" role="group" aria-label="Occlusion Mode">
                <button type="button" class="mode-toggle-btn ${ioRevealMode === 'hide_all_guess_one' ? 'active' : ''}" data-set-io-reveal="hide_all_guess_one" title="Hide All, Guess One (HA-G1)">HA</button>
                <button type="button" class="mode-toggle-btn ${ioRevealMode === 'hide_one_guess_one' ? 'active' : ''}" data-set-io-reveal="hide_one_guess_one" title="Hide One, Guess One (HO-G1)">HO</button>
              </div>`
            : ''
        }
        <div class="manual-move-pill" role="group" aria-label="Mastery Boxes (Tap to move card)">
          <button
            type="button"
            class="move-btn ${activeUnitLeitner.box === 1 ? 'active' : ''}"
            data-move-box="1"
            title="Box 1 · Unseen (${props.boxCounts?.box1 ?? 0} remaining) · Tap to move here"
            aria-label="Move to Box 1 Unseen (${props.boxCounts?.box1 ?? 0} remaining)"
          ><span class="dot dot-1"></span><span class="move-count tabular">${props.boxCounts?.box1 ?? 0}</span></button>
          <button
            type="button"
            class="move-btn ${activeUnitLeitner.box === 2 ? 'active' : ''}"
            data-move-box="2"
            title="Box 2 · Partial (${props.boxCounts?.box2 ?? 0} remaining) · Tap to move here"
            aria-label="Move to Box 2 Partial (${props.boxCounts?.box2 ?? 0} remaining)"
          ><span class="dot dot-2"></span><span class="move-count tabular">${props.boxCounts?.box2 ?? 0}</span></button>
          <button
            type="button"
            class="move-btn ${activeUnitLeitner.box === 3 ? 'active' : ''}"
            data-move-box="3"
            title="Box 3 · Mastered (${props.boxCounts?.box3 ?? 0} remaining) · Tap to move here"
            aria-label="Move to Box 3 Mastered (${props.boxCounts?.box3 ?? 0} remaining)"
          ><span class="dot dot-3"></span><span class="move-count tabular">${props.boxCounts?.box3 ?? 0}</span></button>
        </div>
        ${
          hasImages
            ? `<button type="button" class="icon-btn" id="btn-edit-masks" title="Edit IO Masks (${allMasks.length})" aria-label="Edit IO Masks">${UI_ICONS.layers}</button>`
            : ''
        }
        <button type="button" class="icon-btn" id="btn-move-deck" title="Move Card to Another Deck" aria-label="Move Deck">${UI_ICONS.folderMove}</button>
        <button type="button" class="icon-btn" id="btn-edit-card" title="Edit Card" aria-label="Edit Card">${UI_ICONS.edit}</button>
        <button type="button" class="icon-btn" id="btn-delete-card" title="Delete Card" aria-label="Delete Card">${UI_ICONS.trash}</button>
      </div>
    </div>

    <main class="study-stage ${isFreshStudyMount ? 'ja-view-enter' : ''}">
      <div class="${surfaceClasses}" id="ja-card-surface" data-flip="${flipMode}" data-study-mode="${studyMode}" title="${props.face === 'front' ? 'Tap card to flip · Swipe → Mastered / ← Partial / ↑ Again' : 'Tap card to flip back · Swipe → Mastered / ← Partial / ↑ Again'}">
        <div id="ja-swipe-stamp" class="swipe-stamp" aria-hidden="true"></div>
        ${
          props.face === 'front'
            ? renderImagePane('front-pane', ['front-viewer', faceSwapClass].filter(Boolean).join(' '))
            : `<div class="${['back-layout', faceSwapClass].filter(Boolean).join(' ')}">
                ${renderImagePane('back-pane', `back-image-pane ${props.mobilePeeking ? 'mobile-peeking' : ''}`)}
                ${renderBackAnswers()}
              </div>`
        }
      </div>
    </main>

    <footer class="study-dock">
      <button type="button" class="dock-btn dock-icon-only" id="btn-undo" ${props.canUndo ? '' : 'disabled'} title="Undo (B)" aria-label="Undo">
        ${UI_ICONS.undo}
      </button>
      ${
        props.face === 'front'
          ? `<span class="dock-hint-pill" id="ja-dock-hint">${escapeHtml(targetHintLabel)}</span>`
          : `<button type="button" class="dock-btn grade-2" data-grade="2" title="Partial · Next review in ${gradePreviews[2]} (2 / Swipe Left)">${UI_ICONS.arrowLeft}<span>Partial</span><span class="dock-int tabular">${gradePreviews[2]}</span></button>
             <button type="button" class="dock-btn grade-1" data-grade="1" title="Again · Repeat in session & ${gradePreviews[1]} (1 / Swipe Up)">${UI_ICONS.arrowUp}<span>Again</span><span class="dock-int tabular">${gradePreviews[1]}</span></button>
             <button type="button" class="dock-btn grade-3" data-grade="3" title="Mastered · Next review in ${gradePreviews[3]} (3 / Swipe Right)"><span>Mastered</span><span class="dock-int tabular">${gradePreviews[3]}</span>${UI_ICONS.arrowRight}</button>`
      }
    </footer>
  `;

  const paneId = props.face === 'front' ? 'front-pane' : 'back-pane';
  const paneEl = container.querySelector<HTMLElement>(`#${paneId}`);
  const canvasWrapEl = container.querySelector<HTMLElement>(`#${paneId}-canvas-wrap`);
  const imgEl = container.querySelector<HTMLImageElement>(`#${paneId}-img`);
  const maskLayerEl = container.querySelector<HTMLElement>(`#${paneId}-masks`);
  const errEl = container.querySelector<HTMLElement>(`#${paneId}-err`);
  const cardSurfaceEl = container.querySelector<HTMLElement>('#ja-card-surface');
  const stampEl = container.querySelector<HTMLElement>('#ja-swipe-stamp');
  const answersEl = container.querySelector<HTMLElement>('#ja-back-answers');

  const syncMaskLayerToImg = () => {
    if (!imgEl || !maskLayerEl) return;
    const w = imgEl.clientWidth;
    const h = imgEl.clientHeight;
    if (w > 0 && h > 0) {
      maskLayerEl.style.left = `${imgEl.offsetLeft}px`;
      maskLayerEl.style.top = `${imgEl.offsetTop}px`;
      maskLayerEl.style.width = `${w}px`;
      maskLayerEl.style.height = `${h}px`;
    }
  };

  if (activeImg && imgEl) {
    let ro: ResizeObserver | null = null;
    const loadImg = async () => {
      errEl?.classList.add('hidden');
      imgEl.classList.remove('hidden');
      try {
        const src = await resolveCardImageSrc(activeImg);
        if (!imgEl.isConnected) return;
        imgEl.onload = () => syncMaskLayerToImg();
        imgEl.src = src;
        if (imgEl.complete) syncMaskLayerToImg();
      } catch {
        if (!imgEl.isConnected) return;
        imgEl.classList.add('hidden');
        errEl?.classList.remove('hidden');
      }
    };
    imgEl.onerror = () => {
      const fb = resolveMountFallbackUrl(activeImg);
      if (fb && imgEl.src !== fb) {
        imgEl.src = fb;
        return;
      }
      imgEl.classList.add('hidden');
      errEl?.classList.remove('hidden');
    };
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (!imgEl.isConnected) {
          ro?.disconnect();
          return;
        }
        syncMaskLayerToImg();
      });
      ro.observe(imgEl);
      if (canvasWrapEl) ro.observe(canvasWrapEl);
    }
    void loadImg();
    container.querySelector(`#${paneId}-retry`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      void loadImg();
    });
  }

  // Shared pointer state between zoom/pan on image pane and card swipe/tap-to-flip
  const activePointers = new Map<number, PointerEvent>();
  let liveZoom = props.zoom;
  let wasMultiTouch = false;

  if (paneEl) {
    paneEl.querySelector(`#${paneId}-zoom-in`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      props.onZoomChange(Math.min(4, +(props.zoom + 0.5).toFixed(2)), props.panX, props.panY);
    });
    paneEl.querySelector(`#${paneId}-zoom-out`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      const nz = Math.max(1, +(props.zoom - 0.5).toFixed(2));
      props.onZoomChange(nz, nz === 1 ? 0 : props.panX, nz === 1 ? 0 : props.panY);
    });
    paneEl.querySelector(`#${paneId}-zoom-reset`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      props.onZoomChange(1, 0, 0);
    });
    paneEl.querySelector(`#${paneId}-prev-img`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      props.onImageIndexChange((activeImageIndex - 1 + card.front.images.length) % card.front.images.length);
    });
    paneEl.querySelector(`#${paneId}-next-img`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      props.onImageIndexChange((activeImageIndex + 1) % card.front.images.length);
    });
    paneEl.querySelector('#btn-toggle-io-masks')?.addEventListener('click', (e) => {
      e.stopPropagation();
      props.onToggleIoMasksOnBack?.();
    });

    paneEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        const nz = Math.min(4, Math.max(1, +(props.zoom + delta).toFixed(2)));
        props.onZoomChange(nz, nz === 1 ? 0 : props.panX, nz === 1 ? 0 : props.panY);
      },
      { passive: false },
    );

    let panStartX = 0;
    let panStartY = 0;
    let basePanX = props.panX;
    let basePanY = props.panY;
    let pinchBaseDist = 0;
    let pinchBaseZoom = props.zoom;
    let panningZoomed = false;

    const getPinchDist = (): number => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].clientX - pts[1].clientX, pts[0].clientY - pts[1].clientY);
    };

    paneEl.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-stop-flip]')) return;
      activePointers.set(e.pointerId, e);

      if (activePointers.size === 1) {
        wasMultiTouch = false;
        if (props.zoom > 1) {
          panningZoomed = true;
          panStartX = e.clientX;
          panStartY = e.clientY;
          basePanX = props.panX;
          basePanY = props.panY;
          liveZoom = props.zoom;
          paneEl.setPointerCapture(e.pointerId);
          paneEl.classList.add('is-panning');
        }
      } else if (activePointers.size === 2) {
        panningZoomed = false;
        wasMultiTouch = true;
        pinchBaseDist = getPinchDist();
        pinchBaseZoom = liveZoom;
      }
    });

    paneEl.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, e);

      if (activePointers.size === 2 && pinchBaseDist > 0) {
        const dist = getPinchDist();
        liveZoom = Math.min(4, Math.max(1, +(pinchBaseZoom * (dist / pinchBaseDist)).toFixed(2)));
        if (canvasWrapEl) {
          canvasWrapEl.style.transform = `translate(${liveZoom === 1 ? 0 : basePanX}px, ${liveZoom === 1 ? 0 : basePanY}px) scale(${liveZoom})`;
        }
        return;
      }

      if (panningZoomed && liveZoom > 1) {
        const dx = e.clientX - panStartX;
        const dy = e.clientY - panStartY;
        if (canvasWrapEl) {
          canvasWrapEl.style.transform = `translate(${basePanX + dx}px, ${basePanY + dy}px) scale(${liveZoom})`;
        }
      }
    });

    const handlePaneEnd = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);

      if (wasMultiTouch) {
        if (activePointers.size === 0) {
          panningZoomed = false;
          paneEl.classList.remove('is-panning');
          props.onZoomChange(liveZoom, liveZoom === 1 ? 0 : basePanX, liveZoom === 1 ? 0 : basePanY);
        }
        return;
      }

      if (!panningZoomed) return;
      panningZoomed = false;
      paneEl.classList.remove('is-panning');
      const dist = Math.hypot(e.clientX - panStartX, e.clientY - panStartY);
      if (liveZoom > 1 && dist >= 5) {
        props.onZoomChange(liveZoom, basePanX + (e.clientX - panStartX), basePanY + (e.clientY - panStartY));
      } else if (dist < 5) {
        props.onFlip();
      }
    };

    paneEl.addEventListener('pointerup', handlePaneEnd);
    paneEl.addEventListener('pointercancel', handlePaneEnd);
  }

  // Unified Tap-to-Flip & Swipe Grading (Right=Mastered, Left=Partial, Up=Again) when zoom === 1
  if (cardSurfaceEl && stampEl) {
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startedInAnswers = false;
    let decided = false;
    let swiping = false;
    let cancelled = false;
    let swipeDir: 'right' | 'left' | 'up' | null = null;

    const resetSwipeVisuals = (animate = true) => {
      stampEl.className = 'swipe-stamp';
      stampEl.textContent = '';
      cardSurfaceEl.style.userSelect = '';
      cardSurfaceEl.style.transition = animate ? 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      cardSurfaceEl.style.transform = '';
    };

    const detachWindowListeners = () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinEnd);
      window.removeEventListener('pointercancel', onWinCancel);
    };

    const onWinMove = (e: PointerEvent) => {
      if (!cardSurfaceEl.isConnected) {
        detachWindowListeners();
        return;
      }
      if (e.pointerId !== pointerId || cancelled || props.zoom > 1 || activePointers.size >= 2) {
        if (activePointers.size >= 2 && !cancelled) {
          cancelled = true;
          swiping = false;
          resetSwipeVisuals(true);
        }
        return;
      }

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!decided && Math.hypot(dx, dy) > 10) {
        decided = true;
        if (startedInAnswers) {
          const isScrollable =
            answersEl !== null && answersEl.scrollHeight > answersEl.clientHeight + 4;
          if (absX > absY * 1.15) {
            swiping = true;
          } else if (
            dy < 0 &&
            absY > absX * 1.15 &&
            (e.pointerType === 'mouse' || !isScrollable)
          ) {
            swiping = true;
          } else {
            cancelled = true;
            return;
          }
        } else {
          if (absX >= absY || dy < 0) {
            swiping = true;
          } else {
            cancelled = true;
            return;
          }
        }
      }

      if (!swiping) return;

      cardSurfaceEl.style.userSelect = 'none';
      cardSurfaceEl.style.transition = 'none';

      if (absX >= absY * 1.05) {
        const clampedY = Math.max(-24, Math.min(24, dy * 0.2));
        const rot = Math.max(-7, Math.min(7, dx * 0.032));
        cardSurfaceEl.style.transform = `translate(${dx * 0.55}px, ${clampedY}px) rotate(${rot}deg)`;

        if (dx >= SWIPE_STAMP_PX) {
          swipeDir = 'right';
          stampEl.className = 'swipe-stamp visible stamp-mastered';
          stampEl.textContent = 'MASTERED';
        } else if (dx <= -SWIPE_STAMP_PX) {
          swipeDir = 'left';
          stampEl.className = 'swipe-stamp visible stamp-partial';
          stampEl.textContent = 'PARTIAL';
        } else {
          swipeDir = null;
          stampEl.className = 'swipe-stamp';
          stampEl.textContent = '';
        }
      } else if (dy < 0) {
        cardSurfaceEl.style.transform = `translate(${dx * 0.18}px, ${dy * 0.52}px)`;
        if (dy <= -SWIPE_STAMP_PX) {
          swipeDir = 'up';
          stampEl.className = 'swipe-stamp visible stamp-again';
          stampEl.textContent = 'AGAIN';
        } else {
          swipeDir = null;
          stampEl.className = 'swipe-stamp';
          stampEl.textContent = '';
        }
      }
    };

    const onWinEnd = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      detachWindowListeners();
      pointerId = null;

      if (!cardSurfaceEl.isConnected || cancelled || wasMultiTouch || props.zoom > 1) {
        resetSwipeVisuals(true);
        return;
      }

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const dist = Math.hypot(dx, dy);

      if (swiping) {
        if (swipeDir === 'right' && dx >= SWIPE_COMMIT_PX) {
          props.onGrade(3, true);
          return;
        }
        if (swipeDir === 'left' && dx <= -SWIPE_COMMIT_PX) {
          props.onGrade(2, true);
          return;
        }
        if (swipeDir === 'up' && dy <= -SWIPE_COMMIT_PX) {
          props.onGrade(1, true);
          return;
        }
        resetSwipeVisuals(true);
        return;
      }

      if (dist < 8) {
        const selText = window.getSelection()?.toString()?.trim();
        if (startedInAnswers && selText) return;
        props.onFlip();
      }
    };

    const onWinCancel = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      detachWindowListeners();
      pointerId = null;
      resetSwipeVisuals(true);
    };

    cardSurfaceEl.addEventListener('pointerdown', (e) => {
      if (props.zoom > 1 || e.button > 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('[data-stop-flip], button, a, input, select, textarea')) return;

      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startedInAnswers = Boolean(target.closest('.back-answer-pane'));
      decided = false;
      swiping = false;
      cancelled = false;
      swipeDir = null;

      window.addEventListener('pointermove', onWinMove);
      window.addEventListener('pointerup', onWinEnd);
      window.addEventListener('pointercancel', onWinCancel);
    });
  }

  container.querySelector('#btn-mobile-peek')?.addEventListener('click', (e) => {
    e.stopPropagation();
    props.onToggleMobilePeek();
  });
  container.querySelector('#btn-close-peek')?.addEventListener('click', (e) => {
    e.stopPropagation();
    props.onToggleMobilePeek();
  });
  container.querySelector('#btn-undo')?.addEventListener('click', props.onUndo);
  container.querySelector('#btn-edit-masks')?.addEventListener('click', () => props.onEditMasks?.(card));
  container.querySelector('#btn-move-deck')?.addEventListener('click', () => props.onMoveDeck(card));
  container.querySelector('#btn-edit-card')?.addEventListener('click', () => props.onEditCard(card));
  container.querySelector('#btn-delete-card')?.addEventListener('click', () => props.onDeleteCard(card));

  container.querySelectorAll<HTMLButtonElement>('[data-move-box]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onManualMove(Number(btn.dataset.moveBox) as MasteryBox);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-set-study-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onStudyModeChange?.(btn.dataset.setStudyMode as StudyCardMode);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-set-io-reveal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onIoRevealModeChange?.(btn.dataset.setIoReveal as IoRevealMode);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-grade]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onGrade(Number(btn.dataset.grade) as MasteryBox);
    });
  });
}

export function nudgeFlipHint(): void {
  const hint =
    document.querySelector<HTMLElement>('#ja-dock-hint') ??
    document.querySelector<HTMLElement>('#ja-card-surface');
  if (!hint) return;
  hint.classList.remove('nudge');
  void hint.offsetWidth;
  hint.classList.add('nudge');
}
