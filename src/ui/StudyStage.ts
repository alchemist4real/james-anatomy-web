import type { Card, FlipDisplayMode, MasteryBox, StudyCardMode, StudyFace, TaxonomyData } from '../types';
import { escapeHtml } from '../core/dom';
import { previewGradeIntervals } from '../core/leitner';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { UI_ICONS } from './icons';

export interface StudyStageProps {
  card: Card | null;
  face: StudyFace;
  flipMode?: FlipDisplayMode;
  studyMode?: StudyCardMode;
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
  onFlip: () => void;
  onStudyModeChange?: (mode: StudyCardMode) => void;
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

let lastRenderedCardId: string | null = null;
let lastRenderedFace: StudyFace | null = null;

export function renderStudyStage(container: HTMLElement, props: StudyStageProps): void {
  const { card } = props;
  if (!card) {
    lastRenderedCardId = null;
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

  const gradePreviews = previewGradeIntervals(card.leitner);

  const isFreshStudyMount = !container.querySelector('.study-stage');
  const isFlipTransition = lastRenderedCardId === card.id && lastRenderedFace !== props.face;
  const isCardChange = lastRenderedCardId !== card.id;
  lastRenderedCardId = card.id;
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
  const activeImg = hasImages
    ? card.front.images[Math.min(props.imageIndex, card.front.images.length - 1)]
    : null;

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
          <button type="button" class="btn" id="${paneId}-zoom-out" title="Zoom Out" aria-label="Zoom Out">${UI_ICONS.minus}</button>
          <button type="button" class="btn tabular" id="${paneId}-zoom-reset" title="Reset Zoom (Esc)">${Math.round(props.zoom * 100)}%</button>
          <button type="button" class="btn" id="${paneId}-zoom-in" title="Zoom In" aria-label="Zoom In">${UI_ICONS.plus}</button>
        </div>

        <img
          id="${paneId}-img"
          class="plate-img"
          alt="${escapeHtml(card.back.titleTa2Converted)}"
          style="transform:translate(${props.panX}px, ${props.panY}px) scale(${props.zoom});"
          draggable="false"
        />

        <div id="${paneId}-err" class="img-error-box hidden">
          <p style="margin:0 0 8px;font-weight:700;">Failed to load image (${escapeHtml(activeImg.filename)})</p>
          <button type="button" class="btn" data-stop-flip="true" id="${paneId}-retry">Retry</button>
        </div>

        ${
          card.front.images.length > 1
            ? `<div class="plate-nav" data-stop-flip="true">
                <button type="button" class="btn" id="${paneId}-prev-img" aria-label="Prev Image">${UI_ICONS.chevLeft}</button>
                <span class="tabular">${props.imageIndex + 1} / ${card.front.images.length}</span>
                <button type="button" class="btn" id="${paneId}-next-img" aria-label="Next Image">${UI_ICONS.chevRight}</button>
              </div>`
            : ''
        }
      </div>
    `;
  };

  const renderBackAnswers = () => {
    const labelsHtml = card.back.labelAnswers
      .map((l) => {
        const flagBadge =
          l.reviewStatus !== 'VERIFIED'
            ? `<span class="badge badge-ochre">${escapeHtml(l.reviewStatus.replace('FLAGGED_', ''))}</span>`
            : '';
        return `
          <li class="label-row">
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
        <h2 class="back-title-ta2">${escapeHtml(card.back.titleTa2Converted)}</h2>
        <p class="back-title-en">
          Netter: ${escapeHtml(card.back.titleSourceEn)}
          ${card.back.titleTa2Id ? ` · TA2 #${card.back.titleTa2Id}` : ''}
          ${card.atlasPlateRef ? ` · ${escapeHtml(card.atlasPlateRef)}` : ''}
        </p>
        <ul class="label-list">${labelsHtml}</ul>
        ${muscleHtml}
        ${commentHtml}
        ${clinicalHtml}
        ${dafHtml}
      </div>
    `;
  };

  const renderFrontBasic = () => {
    const labelCount = card.back.labelAnswers.length;
    const cuesHtml =
      labelCount > 0
        ? `<div class="basic-cues-row">
            ${card.back.labelAnswers
              .slice(0, 12)
              .map(
                (l) =>
                  `<span class="badge badge-muted tabular">#${escapeHtml(l.key)}</span>`,
              )
              .join('')}
            ${labelCount > 12 ? `<span class="badge badge-muted tabular">+${labelCount - 12} more</span>` : ''}
          </div>`
        : '';

    return `
      <div class="front-viewer ${faceSwapClass}" id="front-basic-pane">
        <div class="text-front-card basic-front-card">
          <div style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <span class="badge badge-crimson">Basic Card</span>
            <span class="badge badge-ochre">${escapeHtml(covLabel)}</span>
            ${card.atlasPlateRef ? `<span class="badge badge-muted">${escapeHtml(card.atlasPlateRef)}</span>` : ''}
          </div>
          <h2>${escapeHtml(card.back.titleTa2Converted)}</h2>
          <p class="basic-front-sub">${escapeHtml(card.front.textPrompt || card.back.titleSourceEn)}</p>
          ${
            labelCount > 0
              ? `<p class="basic-front-prompt">Recall <strong>${labelCount} numbered anatomical structures</strong> for this topic, then tap to reveal the Netter plate and TA2 answers.</p>`
              : `<p class="basic-front-prompt">Recall key TA2 landmarks, relations, and clinical notes, then tap to flip.</p>`
          }
          ${cuesHtml}
        </div>
      </div>
    `;
  };

  container.innerHTML = `
    <div class="study-micro-header">
      <div class="micro-left">
        <span class="breadcrumb" title="${escapeHtml(`${secTitle} · ${blokBadges || 'General'} · ${card.netterCode || card.id}`)}">
          ${escapeHtml(secTitle)} · ${escapeHtml(blokBadges || 'General')} · ${escapeHtml(card.netterCode || card.id)}
        </span>
        <span class="queue-pos tabular">${props.queueIndex + 1} / ${props.queueLength}</span>
        <span class="badge ${card.coverageStatus === 'BOTH_NETTER_AND_DAFSTRUK' ? 'badge-green' : 'badge-muted'}">${escapeHtml(covLabel)}</span>
      </div>

      <div class="micro-right">
        <div class="study-mode-pill" role="group" aria-label="Study Mode">
          <button type="button" class="mode-toggle-btn ${studyMode === 'image_occlusion' ? 'active' : ''}" data-set-study-mode="image_occlusion" title="Image Occlusion Mode (Plate on Front)">IO</button>
          <button type="button" class="mode-toggle-btn ${studyMode === 'basic' ? 'active' : ''}" data-set-study-mode="basic" title="Basic Flashcard Mode (Text Prompt on Front)">Basic</button>
        </div>
        <div class="manual-move-pill" role="group" aria-label="Move Mastery Box">
          <button type="button" class="move-btn ${card.leitner.box === 1 ? 'active' : ''}" data-move-box="1" title="Move to Box 1 · Unseen" aria-label="Move to Box 1 Unseen"><span class="dot dot-1"></span><span class="move-txt-full">Unseen</span><span class="move-txt-short">1</span></button>
          <button type="button" class="move-btn ${card.leitner.box === 2 ? 'active' : ''}" data-move-box="2" title="Move to Box 2 · Partial" aria-label="Move to Box 2 Partial"><span class="dot dot-2"></span><span class="move-txt-full">Partial</span><span class="move-txt-short">2</span></button>
          <button type="button" class="move-btn ${card.leitner.box === 3 ? 'active' : ''}" data-move-box="3" title="Move to Box 3 · Mastered" aria-label="Move to Box 3 Mastered"><span class="dot dot-3"></span><span class="move-txt-full">Mastered</span><span class="move-txt-short">3</span></button>
        </div>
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
            ? studyMode === 'basic'
              ? renderFrontBasic()
              : renderImagePane('front-pane', ['front-viewer', faceSwapClass].filter(Boolean).join(' '))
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
          ? `<span class="dock-hint-pill" id="ja-dock-hint">Tap card to flip · Swipe → Mastered · ← Partial · ↑ Again</span>`
          : `<button type="button" class="dock-btn grade-2" data-grade="2" title="Partial · Next review in ${gradePreviews[2]} (2 / Swipe Left)">${UI_ICONS.arrowLeft}<span>Partial</span><span class="dock-int tabular">${gradePreviews[2]}</span></button>
             <button type="button" class="dock-btn grade-1" data-grade="1" title="Again · Repeat in session & ${gradePreviews[1]} (1 / Swipe Up)">${UI_ICONS.arrowUp}<span>Again</span><span class="dock-int tabular">${gradePreviews[1]}</span></button>
             <button type="button" class="dock-btn grade-3" data-grade="3" title="Mastered · Next review in ${gradePreviews[3]} (3 / Swipe Right)"><span>Mastered</span><span class="dock-int tabular">${gradePreviews[3]}</span>${UI_ICONS.arrowRight}</button>`
      }
    </footer>
  `;

  const paneId = props.face === 'front' ? 'front-pane' : 'back-pane';
  const paneEl = container.querySelector<HTMLElement>(`#${paneId}`);
  const imgEl = container.querySelector<HTMLImageElement>(`#${paneId}-img`);
  const errEl = container.querySelector<HTMLElement>(`#${paneId}-err`);
  const cardSurfaceEl = container.querySelector<HTMLElement>('#ja-card-surface');
  const stampEl = container.querySelector<HTMLElement>('#ja-swipe-stamp');
  const answersEl = container.querySelector<HTMLElement>('#ja-back-answers');

  if (activeImg && imgEl) {
    const loadImg = async () => {
      errEl?.classList.add('hidden');
      imgEl.classList.remove('hidden');
      try {
        const src = await resolveCardImageSrc(activeImg);
        if (!imgEl.isConnected) return;
        imgEl.src = src;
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
      const len = card.front.images.length;
      props.onImageIndexChange((props.imageIndex - 1 + len) % len);
    });
    paneEl.querySelector(`#${paneId}-next-img`)?.addEventListener('click', (e) => {
      e.stopPropagation();
      const len = card.front.images.length;
      props.onImageIndexChange((props.imageIndex + 1) % len);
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
        if (imgEl) {
          imgEl.style.transform = `translate(${liveZoom === 1 ? 0 : basePanX}px, ${liveZoom === 1 ? 0 : basePanY}px) scale(${liveZoom})`;
        }
        return;
      }

      if (panningZoomed && liveZoom > 1) {
        const dx = e.clientX - panStartX;
        const dy = e.clientY - panStartY;
        if (imgEl) {
          imgEl.style.transform = `translate(${basePanX + dx}px, ${basePanY + dy}px) scale(${liveZoom})`;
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
          if (absX > absY * 1.05 || (dy < 0 && absY > absX * 1.05)) {
            swiping = true;
          } else if (dy > 14) {
            cancelled = true;
            return;
          }
        }
        if (swiping) {
          cardSurfaceEl.classList.remove('card-anim-flip', 'card-anim-enter');
          cardSurfaceEl.style.userSelect = 'none';
          window.getSelection()?.removeAllRanges();
        }
      }

      if (!swiping) return;

      let tx = dx;
      let ty = dy * 0.18;
      let rot = Math.max(-14, Math.min(14, dx / 22));

      if (dy < -SWIPE_STAMP_PX && absY > absX * 1.15) {
        swipeDir = 'up';
        tx = dx * 0.22;
        ty = dy;
        rot = 0;
        stampEl.className = 'swipe-stamp stamp-again visible';
        stampEl.textContent = '↑ AGAIN';
      } else if (dx > SWIPE_STAMP_PX && absX >= absY) {
        swipeDir = 'right';
        stampEl.className = 'swipe-stamp stamp-mastered visible';
        stampEl.textContent = 'MASTERED →';
      } else if (dx < -SWIPE_STAMP_PX && absX >= absY) {
        swipeDir = 'left';
        stampEl.className = 'swipe-stamp stamp-partial visible';
        stampEl.textContent = '← PARTIAL';
      } else {
        swipeDir = null;
        stampEl.className = 'swipe-stamp';
        stampEl.textContent = '';
      }

      cardSurfaceEl.style.transition = 'none';
      cardSurfaceEl.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)`;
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

      // Tap anywhere on card to flip Front <-> Back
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
