import type {
  FlipDisplayMode,
  FontFamilyId,
  FontScaleId,
  IoRevealMode,
  StudyCardMode,
  ThemePaletteId,
  UserPreferences,
} from '../types';
import { escapeHtml, trapFocus } from '../core/dom';
import {
  DEFAULT_PREFERENCES,
  FLIP_MODE_OPTIONS,
  FONT_OPTIONS,
  IO_REVEAL_OPTIONS,
  PALETTE_OPTIONS,
  SCALE_OPTIONS,
  STUDY_MODE_OPTIONS,
} from '../core/preferences';
import { UI_ICONS } from './icons';

export interface PreferencesModalOptions {
  preferences: UserPreferences;
  onChange: (next: UserPreferences) => void;
  onClose: () => void;
}

const PALETTE_LABELS: Record<ThemePaletteId, string> = {
  crimson: 'Crimson Classic',
  obsidian: 'Obsidian Velvet',
  navy: 'Midnight Navy',
  forest: 'Forest Sage',
  editorial_light: 'Editorial Light',
};

const FONT_VISUALS: Record<FontFamilyId, { label: string; css: string }> = {
  sans: { label: 'Sans', css: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", Times, serif' },
  mono: { label: 'Mono', css: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  rounded: {
    label: 'Rounded',
    css: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, sans-serif',
  },
};

const SCALE_VISUALS: Record<FontScaleId, { label: string; px: number }> = {
  compact: { label: 'Compact', px: 12 },
  normal: { label: 'Standard', px: 13.5 },
  large: { label: 'Large', px: 15 },
  xlarge: { label: 'XL', px: 16.5 },
};

const FLIP_LABELS: Record<FlipDisplayMode, string> = {
  'side-by-side': 'Side-by-Side Split',
  'single-side': 'Single-Side Physical Card',
};

const STUDY_MODE_VISUALS: Record<StudyCardMode, { label: string; hint: string }> = {
  image_occlusion: {
    label: 'Image Occlusion',
    hint: 'Per-label occlusion masks HA-G1 / HO-G1',
  },
  basic: {
    label: 'Basic Card',
    hint: 'Whole card Front -> Back',
  },
};

function ensurePreferencesModalStyles(): void {
  if (document.getElementById('ja-prefs-modal-css')) return;
  const style = document.createElement('style');
  style.id = 'ja-prefs-modal-css';
  style.textContent = `
    .ja-pref-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ja-pref-section-lbl {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink-muted);
      margin-bottom: 6px;
    }
    .ja-palette-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 7px;
    }
    .ja-swatch-card {
      border: 1.5px solid var(--border-strong);
      background: var(--cream);
      color: var(--ink);
      border-radius: var(--radius-sm);
      padding: 7px 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
      text-align: center;
      transition: transform 140ms var(--ease-fashion), border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
    }
    .ja-swatch-card:hover {
      transform: translateY(-1px);
      border-color: var(--crimson);
    }
    .ja-swatch-card.active {
      border-color: var(--crimson);
      background: var(--cream-bright);
      box-shadow: 0 0 0 2px var(--crimson);
    }
    .ja-swatch-bar {
      width: 100%;
      height: 22px;
      border-radius: 7px;
      border: 1px solid rgba(28, 10, 14, 0.14);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 3px;
      gap: 3px;
      overflow: hidden;
    }
    .ja-swatch-chip {
      width: 14px;
      height: 14px;
      border-radius: 4px;
      border: 1px solid rgba(0, 0, 0, 0.12);
    }
    .ja-swatch-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      border: 1px solid rgba(0, 0, 0, 0.12);
    }
    .ja-swatch-name {
      font-size: 10.5px;
      font-weight: 700;
      line-height: 1.2;
      color: var(--ink);
      word-break: break-word;
    }
    .ja-pref-two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .ja-pill-group {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 4px;
      padding: 3px;
      border-radius: var(--radius-sm);
      background: var(--cream);
      border: 1px solid var(--border-strong);
    }
    .ja-pill-opt {
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink-secondary);
      border-radius: 8px;
      height: 32px;
      padding: 0 6px;
      font-size: 11.5px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: background-color 150ms var(--ease-fashion), color 150ms ease, box-shadow 150ms ease;
    }
    .ja-pill-opt:hover:not(.active) {
      background: rgba(28, 10, 14, 0.05);
      color: var(--ink);
    }
    .ja-pill-opt.active {
      background: var(--crimson);
      color: var(--cream-bright);
      box-shadow: 0 2px 6px -1px rgba(180, 0, 35, 0.34);
    }
    .ja-preview-strip {
      padding: 9px 12px;
      border-radius: var(--radius-sm);
      background: var(--cream);
      border: 1px solid var(--border-crimson);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .ja-preview-text {
      color: var(--ink);
      font-weight: 700;
      line-height: 1.3;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      transition: font-size 160ms var(--ease-fashion);
    }
    .ja-flip-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .ja-flip-card {
      border: 1.5px solid var(--border-strong);
      background: var(--cream);
      color: var(--ink);
      border-radius: var(--radius-sm);
      padding: 9px 11px;
      display: flex;
      align-items: center;
      gap: 10px;
      text-align: left;
      transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
    }
    .ja-flip-card:hover {
      border-color: var(--crimson);
    }
    .ja-flip-card.active {
      background: var(--cream-bright);
      border-color: var(--crimson);
      box-shadow: 0 0 0 2px var(--crimson);
    }
    .ja-flip-wire {
      width: 34px;
      height: 24px;
      border-radius: 5px;
      border: 1.5px solid var(--crimson);
      padding: 2px;
      display: flex;
      gap: 2px;
      flex-shrink: 0;
      background: var(--cream-bright);
    }
    .ja-flip-wire span {
      flex: 1;
      border-radius: 2px;
      background: rgba(180, 0, 35, 0.22);
    }
    .ja-flip-wire.is-single span:last-child {
      display: none;
    }
    .ja-flip-wire.is-single span:first-child {
      background: rgba(180, 0, 35, 0.35);
    }
    @media (max-width: 639px) {
      .ja-palette-grid {
        grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
      }
      .ja-pref-two-col,
      .ja-flip-grid {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

export function openPreferencesModal(opts: PreferencesModalOptions): () => void {
  ensurePreferencesModalStyles();

  let current: UserPreferences = { ...opts.preferences };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  cardEl.style.maxWidth = '640px';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  cardEl.innerHTML = `
    <div class="modal-header">
      <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.sliders}<span>Display Preferences</span></h2>
      <button type="button" class="modal-close" id="pref-close">Close</button>
    </div>
    <div class="modal-body" style="padding:14px 18px;">
      <div class="ja-pref-stack">
        <div>
          <span class="ja-pref-section-lbl">Color Palette</span>
          <div class="ja-palette-grid" role="radiogroup" aria-label="Color Palette">
            ${PALETTE_OPTIONS.map((p) => {
              const title = PALETTE_LABELS[p.id] ?? p.label;
              return `
                <button
                  type="button"
                  class="ja-swatch-card ${current.palette === p.id ? 'active' : ''}"
                  data-pref-palette="${escapeHtml(p.id)}"
                  aria-pressed="${current.palette === p.id}"
                >
                  <span class="ja-swatch-bar" style="background:${escapeHtml(p.bgHex)};">
                    <span class="ja-swatch-chip" style="background:${escapeHtml(p.surfaceHex)};"></span>
                    <span class="ja-swatch-dot" style="background:${escapeHtml(p.accentHex)};"></span>
                  </span>
                  <span class="ja-swatch-name">${escapeHtml(title)}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="ja-pref-two-col">
          <div>
            <span class="ja-pref-section-lbl">Font Family</span>
            <div class="ja-pill-group" role="radiogroup" aria-label="Font Family">
              ${FONT_OPTIONS.map((f) => {
                const vis = FONT_VISUALS[f.id];
                return `
                  <button
                    type="button"
                    class="ja-pill-opt ${current.fontFamily === f.id ? 'active' : ''}"
                    data-pref-font="${escapeHtml(f.id)}"
                    title="${escapeHtml(f.label)}"
                    style="font-family:${escapeHtml(vis.css)};"
                  >${escapeHtml(vis.label)}</button>
                `;
              }).join('')}
            </div>
          </div>

          <div>
            <span class="ja-pref-section-lbl">Text Size</span>
            <div class="ja-pill-group" role="radiogroup" aria-label="Text Size">
              ${SCALE_OPTIONS.map((s) => {
                const vis = SCALE_VISUALS[s.id];
                return `
                  <button
                    type="button"
                    class="ja-pill-opt ${current.fontScale === s.id ? 'active' : ''}"
                    data-pref-scale="${escapeHtml(s.id)}"
                    title="${escapeHtml(s.ratio)}"
                  >${escapeHtml(vis.label)}</button>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="ja-preview-strip">
          <span class="ja-preview-text" id="pref-preview-sample">Os frontale · Frontal bone (TA2 2019)</span>
          <span class="badge badge-crimson" id="pref-preview-meta">Preview</span>
        </div>

        <div>
          <span class="ja-pref-section-lbl">Card Flip Layout</span>
          <div class="ja-flip-grid" role="radiogroup" aria-label="Card Flip Layout">
            ${FLIP_MODE_OPTIONS.map((m) => {
              const title = FLIP_LABELS[m.id] ?? m.label;
              return `
                <button
                  type="button"
                  class="ja-flip-card ${current.flipMode === m.id ? 'active' : ''}"
                  data-pref-flip="${escapeHtml(m.id)}"
                >
                  <span class="ja-flip-wire ${m.id === 'single-side' ? 'is-single' : ''}" aria-hidden="true">
                    <span></span><span></span>
                  </span>
                  <span style="min-width:0;">
                    <span style="display:block;font-size:12px;font-weight:700;color:var(--ink);">${escapeHtml(title)}</span>
                    <span style="display:block;font-size:10.5px;color:var(--ink-muted);">${escapeHtml(m.hint)}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div>
          <span class="ja-pref-section-lbl">Study Question Mode</span>
          <div class="ja-flip-grid" role="radiogroup" aria-label="Study Question Mode">
            ${STUDY_MODE_OPTIONS.map((m) => {
              const active = (current.studyMode ?? 'image_occlusion') === m.id;
              const vis = STUDY_MODE_VISUALS[m.id] ?? m;
              return `
                <button
                  type="button"
                  class="ja-flip-card ${active ? 'active' : ''}"
                  data-pref-study-mode="${escapeHtml(m.id)}"
                  aria-pressed="${active}"
                >
                  <span style="min-width:0;">
                    <span style="display:block;font-size:12px;font-weight:700;color:var(--ink);">${escapeHtml(vis.label)}</span>
                    <span style="display:block;font-size:10.5px;color:var(--ink-muted);">${escapeHtml(vis.hint)}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div>
          <span class="ja-pref-section-lbl">IO Occlusion Mode</span>
          <div class="ja-flip-grid" role="radiogroup" aria-label="IO Occlusion Mode">
            ${IO_REVEAL_OPTIONS.map((m) => {
              const active = (current.ioRevealMode ?? 'hide_all_guess_one') === m.id;
              return `
                <button
                  type="button"
                  class="ja-flip-card ${active ? 'active' : ''}"
                  data-pref-io-reveal="${escapeHtml(m.id)}"
                  aria-pressed="${active}"
                >
                  <span style="min-width:0;">
                    <span style="display:block;font-size:12px;font-weight:700;color:var(--ink);">${escapeHtml(m.label)}</span>
                    <span style="display:block;font-size:10.5px;color:var(--ink-muted);">${escapeHtml(m.hint)}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
    <div class="modal-footer" style="justify-content:space-between;">
      <button type="button" class="btn" id="pref-reset">Reset Default</button>
      <button type="button" class="btn btn-primary" id="pref-done">Done</button>
    </div>
  `;

  const syncSelectionUi = () => {
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-palette]').forEach((btn) => {
      const on = btn.dataset.prefPalette === current.palette;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-font]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.prefFont === current.fontFamily);
    });
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-scale]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.prefScale === current.fontScale);
    });
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-flip]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.prefFlip === current.flipMode);
    });
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-study-mode]').forEach((btn) => {
      const on = btn.dataset.prefStudyMode === (current.studyMode ?? 'image_occlusion');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-io-reveal]').forEach((btn) => {
      const on = btn.dataset.prefIoReveal === (current.ioRevealMode ?? 'hide_all_guess_one');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    const previewEl = cardEl.querySelector<HTMLElement>('#pref-preview-sample');
    const metaEl = cardEl.querySelector<HTMLElement>('#pref-preview-meta');
    const fontVis = FONT_VISUALS[current.fontFamily] ?? FONT_VISUALS.sans;
    const scaleVis = SCALE_VISUALS[current.fontScale] ?? SCALE_VISUALS.normal;
    const scaleOpt = SCALE_OPTIONS.find((s) => s.id === current.fontScale);
    if (previewEl) {
      previewEl.style.fontFamily = fontVis.css;
      previewEl.style.fontSize = `${scaleVis.px}px`;
    }
    if (metaEl) {
      metaEl.textContent = `${fontVis.label} · ${scaleVis.label} (${scaleOpt?.ratio ?? '100%'})`;
    }
  };

  const applyPatch = (patch: Partial<UserPreferences>) => {
    current = { ...current, ...patch };
    syncSelectionUi();
    opts.onChange({ ...current });
  };

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-palette]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ palette: btn.dataset.prefPalette as ThemePaletteId });
    });
  });

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ fontFamily: btn.dataset.prefFont as FontFamilyId });
    });
  });

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ fontScale: btn.dataset.prefScale as FontScaleId });
    });
  });

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-flip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ flipMode: btn.dataset.prefFlip as FlipDisplayMode });
    });
  });

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-study-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ studyMode: btn.dataset.prefStudyMode as StudyCardMode });
    });
  });

  cardEl.querySelectorAll<HTMLButtonElement>('[data-pref-io-reveal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPatch({ ioRevealMode: btn.dataset.prefIoReveal as IoRevealMode });
    });
  });

  cardEl.querySelector('#pref-reset')?.addEventListener('click', () => {
    applyPatch({ ...DEFAULT_PREFERENCES });
  });

  const releaseFocus = trapFocus(cardEl);

  const close = () => {
    releaseFocus();
    backdrop.remove();
    opts.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  cardEl.querySelector('#pref-close')?.addEventListener('click', close);
  cardEl.querySelector('#pref-done')?.addEventListener('click', close);

  syncSelectionUi();
  return close;
}
