import type { Card, MasteryBox, StudyFace, TaxonomyData } from '../types';
import { escapeHtml } from '../core/dom';
import { resolveCardImageSrc, resolveMountFallbackUrl } from '../core/assetResolver';
import { UI_ICONS } from './icons';

export interface StudyStageProps {
  card: Card | null;
  face: StudyFace;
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
  onGrade: (box: MasteryBox) => void;
  onManualMove: (box: MasteryBox) => void;
  onUndo: () => void;
  onEditCard: (card: Card) => void;
  onDeleteCard: (card: Card) => void;
  onResetFilters: () => void;
  onAddCard: () => void;
  onOpenDafstruk: () => void;
}

export function renderStudyStage(container: HTMLElement, props: StudyStageProps): void {
  const { card } = props;
  if (!card) {
    container.innerHTML = `
      <main class="study-stage" style="justify-content:center;align-items:center;">
        <div class="text-front-card">
          <span class="badge badge-crimson">Empty Queue</span>
          <h2>No cards match this filter</h2>
          <p style="font-size:13px;color:var(--ink-muted);margin-bottom:16px;">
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
        <div class="${extraClass}" style="display:flex;align-items:center;justify-content:center;padding:24px;background:var(--cream-plate);">
          ${paneId === 'back-pane' ? `<button type="button" class="btn mobile-close-peek" id="btn-close-peek">← Answers</button>` : ''}
          <div class="text-front-card">
            <span class="badge badge-ochre">${escapeHtml(covLabel)}</span>
            <h2>${escapeHtml(card.front.textPrompt || card.back.titleSourceEn)}</h2>
            <p style="font-size:13px;color:var(--ink-muted);">
              Text recall card without image. Tap <strong>Edit</strong> to attach an image.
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
            <div style="display:grid;gap:4px;font-size:12px;">
              ${dafSamples
                .map(
                  (d) =>
                    `<div><span class="badge badge-muted">${escapeHtml(d.blokId.replace('blok_', 'Blok ').replace('_', '.'))}</span> <strong>${escapeHtml(d.ta2Latin || d.struktur)}</strong> <span style="color:var(--ink-muted);">(${escapeHtml(d.struktur)}${d.stase ? ` · St ${escapeHtml(d.stase)}` : ''})</span></div>`,
                )
                .join('')}
            </div>
          </div>`
        : '';

    return `
      <div class="back-answer-pane">
        ${
          hasImages
            ? `<div class="mobile-peek-bar">
                <button type="button" class="btn" id="btn-mobile-peek">
                  ${UI_ICONS.eye}<span>Peek Plate</span>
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
        <div class="manual-move-pill" role="group" aria-label="Move Box">
          <button type="button" class="move-btn ${card.leitner.box === 1 ? 'active' : ''}" data-move-box="1" title="Move to Box 1 · Unseen" aria-label="Box 1 Unseen"><span class="dot dot-1"></span></button>
          <button type="button" class="move-btn ${card.leitner.box === 2 ? 'active' : ''}" data-move-box="2" title="Move to Box 2 · Partial" aria-label="Box 2 Partial"><span class="dot dot-2"></span></button>
          <button type="button" class="move-btn ${card.leitner.box === 3 ? 'active' : ''}" data-move-box="3" title="Move to Box 3 · Mastered" aria-label="Box 3 Mastered"><span class="dot dot-3"></span></button>
        </div>
        <button type="button" class="icon-btn" id="btn-edit-card" title="Edit Card" aria-label="Edit Card">${UI_ICONS.edit}</button>
        <button type="button" class="icon-btn" id="btn-delete-card" title="Delete Card" aria-label="Delete Card">${UI_ICONS.trash}</button>
      </div>
    </div>

    <main class="study-stage">
      <div class="card-surface">
        ${
          props.face === 'front'
            ? renderImagePane('front-pane', 'front-viewer')
            : `<div class="back-layout">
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
          ? `<button type="button" class="dock-btn flip-primary" id="btn-flip" title="Flip Card (Space)">
              ${UI_ICONS.flip}<span>Flip Card</span>
            </button>`
          : `<button type="button" class="dock-btn dock-icon-only" id="btn-flip" title="Front (Space)" aria-label="Front">${UI_ICONS.flip}</button>
             <button type="button" class="dock-btn grade-1" data-grade="1" title="Again (1 / Left Arrow)">${UI_ICONS.x}<span>Again</span></button>
             <button type="button" class="dock-btn grade-2" data-grade="2" title="Partial (2 / Down Arrow)">${UI_ICONS.minus}<span>Partial</span></button>
             <button type="button" class="dock-btn grade-3" data-grade="3" title="Mastered (3 / Right Arrow)">${UI_ICONS.check}<span>Mastered</span></button>`
      }
    </footer>
  `;

  const paneId = props.face === 'front' ? 'front-pane' : 'back-pane';
  const paneEl = container.querySelector<HTMLElement>(`#${paneId}`);
  const imgEl = container.querySelector<HTMLImageElement>(`#${paneId}-img`);
  const errEl = container.querySelector<HTMLElement>(`#${paneId}-err`);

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

    const activePointers = new Map<number, PointerEvent>();
    let startX = 0;
    let startY = 0;
    let basePanX = props.panX;
    let basePanY = props.panY;
    let liveZoom = props.zoom;
    let pinchBaseDist = 0;
    let pinchBaseZoom = props.zoom;
    let wasMultiTouch = false;
    let dragging = false;

    const getPinchDist = (): number => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].clientX - pts[1].clientX, pts[0].clientY - pts[1].clientY);
    };

    paneEl.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-stop-flip]')) return;
      activePointers.set(e.pointerId, e);
      paneEl.setPointerCapture(e.pointerId);

      if (activePointers.size === 1) {
        dragging = true;
        wasMultiTouch = false;
        startX = e.clientX;
        startY = e.clientY;
        basePanX = props.panX;
        basePanY = props.panY;
        liveZoom = props.zoom;
        paneEl.classList.add('is-panning');
      } else if (activePointers.size === 2) {
        dragging = false;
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

      if (dragging && liveZoom > 1) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (imgEl) {
          imgEl.style.transform = `translate(${basePanX + dx}px, ${basePanY + dy}px) scale(${liveZoom})`;
        }
      }
    });

    const handlePointerEnd = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);

      if (wasMultiTouch) {
        if (activePointers.size === 0) {
          dragging = false;
          paneEl.classList.remove('is-panning');
          props.onZoomChange(liveZoom, liveZoom === 1 ? 0 : basePanX, liveZoom === 1 ? 0 : basePanY);
        }
        return;
      }

      if (!dragging) return;
      dragging = false;
      paneEl.classList.remove('is-panning');
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (liveZoom > 1 && dist >= 5) {
        props.onZoomChange(liveZoom, basePanX + (e.clientX - startX), basePanY + (e.clientY - startY));
      } else if (dist < 5 && props.face === 'front') {
        props.onFlip();
      }
    };

    paneEl.addEventListener('pointerup', handlePointerEnd);
    paneEl.addEventListener('pointercancel', handlePointerEnd);
  }

  container.querySelector('#btn-mobile-peek')?.addEventListener('click', props.onToggleMobilePeek);
  container.querySelector('#btn-close-peek')?.addEventListener('click', (e) => {
    e.stopPropagation();
    props.onToggleMobilePeek();
  });
  container.querySelector('#btn-flip')?.addEventListener('click', props.onFlip);
  container.querySelector('#btn-undo')?.addEventListener('click', props.onUndo);
  container.querySelector('#btn-edit-card')?.addEventListener('click', () => props.onEditCard(card));
  container.querySelector('#btn-delete-card')?.addEventListener('click', () => props.onDeleteCard(card));

  container.querySelectorAll<HTMLButtonElement>('[data-move-box]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onManualMove(Number(btn.dataset.moveBox) as MasteryBox);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-grade]').forEach((btn) => {
    btn.addEventListener('click', () => {
      props.onGrade(Number(btn.dataset.grade) as MasteryBox);
    });
  });
}

export function nudgeFlipButton(): void {
  const btn = document.querySelector<HTMLElement>('#btn-flip');
  if (!btn) return;
  btn.classList.remove('nudge');
  void btn.offsetWidth;
  btn.classList.add('nudge');
}
