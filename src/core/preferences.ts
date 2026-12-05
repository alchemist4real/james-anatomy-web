import type {
  FlipDisplayMode,
  FontFamilyId,
  FontScaleId,
  IoRevealMode,
  StudyCardMode,
  ThemePaletteId,
  UserPreferences,
} from '../types';

const PREFS_STORAGE_KEY = 'ja_user_prefs_v1';

export interface PaletteOption {
  id: ThemePaletteId;
  label: string;
  bgHex: string;
  surfaceHex: string;
  accentHex: string;
}

export interface FontOption {
  id: FontFamilyId;
  label: string;
  sample: string;
}

export interface ScaleOption {
  id: FontScaleId;
  label: string;
  ratio: string;
}

export interface FlipModeOption {
  id: FlipDisplayMode;
  label: string;
  hint: string;
}

export interface StudyModeOption {
  id: StudyCardMode;
  label: string;
  hint: string;
}

export interface IoRevealOption {
  id: IoRevealMode;
  label: string;
  hint: string;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  palette: 'crimson',
  fontFamily: 'sans',
  fontScale: 'normal',
  flipMode: 'side-by-side',
  studyMode: 'image_occlusion',
  ioRevealMode: 'hide_all_guess_one',
};

export const PALETTE_OPTIONS: ReadonlyArray<PaletteOption> = [
  {
    id: 'crimson',
    label: 'Netter Crimson',
    bgHex: '#B40023',
    surfaceHex: '#FCF0D6',
    accentHex: '#FFFDF7',
  },
  {
    id: 'obsidian',
    label: 'Obsidian Dark',
    bgHex: '#131418',
    surfaceHex: '#1D1F26',
    accentHex: '#E5485D',
  },
  {
    id: 'navy',
    label: 'Midnight Navy',
    bgHex: '#0F1C33',
    surfaceHex: '#172744',
    accentHex: '#F3D299',
  },
  {
    id: 'forest',
    label: 'Deep Forest',
    bgHex: '#0E2922',
    surfaceHex: '#15382F',
    accentHex: '#DDEEE4',
  },
  {
    id: 'editorial_light',
    label: 'Editorial Light',
    bgHex: '#F5EFE2',
    surfaceHex: '#FFFFFF',
    accentHex: '#A60D2A',
  },
];

export const FONT_OPTIONS: ReadonlyArray<FontOption> = [
  { id: 'sans', label: 'Helvetica Sans', sample: 'Aa' },
  { id: 'serif', label: 'Editorial Serif', sample: 'Aa' },
  { id: 'mono', label: 'Clinical Mono', sample: 'Aa' },
  { id: 'rounded', label: 'Soft Rounded', sample: 'Aa' },
];

export const SCALE_OPTIONS: ReadonlyArray<ScaleOption> = [
  { id: 'compact', label: 'Compact', ratio: '90%' },
  { id: 'normal', label: 'Normal', ratio: '100%' },
  { id: 'large', label: 'Large', ratio: '112%' },
  { id: 'xlarge', label: 'Extra Large', ratio: '124%' },
];

export const FLIP_MODE_OPTIONS: ReadonlyArray<FlipModeOption> = [
  { id: 'side-by-side', label: 'Side by Side', hint: 'Plate beside labels' },
  { id: 'single-side', label: 'Single Side', hint: 'Flip card in place' },
];

export const STUDY_MODE_OPTIONS: ReadonlyArray<StudyModeOption> = [
  { id: 'image_occlusion', label: 'Image Occlusion', hint: 'Plate first, identify numbers' },
  { id: 'basic', label: 'Basic Card', hint: 'Prompt first, plate & answers on back' },
];

export const IO_REVEAL_OPTIONS: ReadonlyArray<IoRevealOption> = [
  { id: 'hide_all_guess_one', label: 'Hide All, Guess One', hint: 'Hide all masks, highlight active target' },
  { id: 'hide_one_guess_one', label: 'Hide One, Guess One', hint: 'Hide only the active target mask' },
];

const VALID_PALETTES = new Set<ThemePaletteId>(PALETTE_OPTIONS.map((o) => o.id));
const VALID_FONTS = new Set<FontFamilyId>(FONT_OPTIONS.map((o) => o.id));
const VALID_SCALES = new Set<FontScaleId>(SCALE_OPTIONS.map((o) => o.id));
const VALID_FLIPS = new Set<FlipDisplayMode>(FLIP_MODE_OPTIONS.map((o) => o.id));
const VALID_STUDY_MODES = new Set<StudyCardMode>(STUDY_MODE_OPTIONS.map((o) => o.id));
const VALID_IO_REVEAL_MODES = new Set<IoRevealMode>(IO_REVEAL_OPTIONS.map((o) => o.id));

export function normalizePreferences(raw?: Partial<UserPreferences> | null): UserPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PREFERENCES };
  }
  return {
    palette: raw.palette && VALID_PALETTES.has(raw.palette) ? raw.palette : DEFAULT_PREFERENCES.palette,
    fontFamily:
      raw.fontFamily && VALID_FONTS.has(raw.fontFamily) ? raw.fontFamily : DEFAULT_PREFERENCES.fontFamily,
    fontScale:
      raw.fontScale && VALID_SCALES.has(raw.fontScale) ? raw.fontScale : DEFAULT_PREFERENCES.fontScale,
    flipMode:
      raw.flipMode && VALID_FLIPS.has(raw.flipMode) ? raw.flipMode : DEFAULT_PREFERENCES.flipMode,
    studyMode:
      raw.studyMode && VALID_STUDY_MODES.has(raw.studyMode)
        ? raw.studyMode
        : DEFAULT_PREFERENCES.studyMode,
    ioRevealMode:
      raw.ioRevealMode && VALID_IO_REVEAL_MODES.has(raw.ioRevealMode)
        ? raw.ioRevealMode
        : DEFAULT_PREFERENCES.ioRevealMode,
  };
}

export function loadLocalPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return normalizePreferences(parsed);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveLocalPreferences(prefs: UserPreferences): UserPreferences {
  const normalized = normalizePreferences(prefs);
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
  return normalized;
}

export function applyPreferencesToDom(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizePreferences(prefs);
  const root = document.documentElement;

  root.dataset.theme = normalized.palette;
  root.dataset.font = normalized.fontFamily;
  root.dataset.scale = normalized.fontScale;
  root.dataset.flip = normalized.flipMode;
  root.dataset.studyMode = normalized.studyMode ?? 'image_occlusion';
  root.dataset.ioReveal = normalized.ioRevealMode ?? 'hide_all_guess_one';

  const paletteMeta = PALETTE_OPTIONS.find((p) => p.id === normalized.palette);
  if (paletteMeta) {
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.content = paletteMeta.bgHex;
    }
  }
}
