export type MasteryBox = 1 | 2 | 3; // 1 = Belum, 2 = Setengah, 3 = Hafal

export type UnsoedBlokId =
  | 'blok_1_2'
  | 'blok_1_3'
  | 'blok_1_4'
  | 'blok_2_1'
  | 'blok_2_2'
  | 'blok_2_3'
  | 'blok_3_1';

export type ReviewStatus =
  | 'VERIFIED'
  | 'FLAGGED_AMBIGUOUS'
  | 'FLAGGED_NON_TA2'
  | 'FLAGGED_EPONYM';

export type CoverageStatus =
  | 'BOTH_NETTER_AND_DAFSTRUK'
  | 'NETTER_ONLY'
  | 'DAFSTRUK_ONLY';

export interface CardImageRef {
  assetId: string;
  storageType: 'static_path' | 'blob';
  staticPath?: string;
  filename: string;
  mountId?: string;
  mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  order: number;
  orientationCaption?: string;
}

export interface LabelAnswer {
  key: string;
  sourceTextEn: string;
  ta2LatinDisplay: string;
  ta2Id?: number | null;
  reviewStatus: ReviewStatus;
}

export interface DafstrukSampleRef {
  entryId: string;
  blokId: UnsoedBlokId;
  praktikum?: string | null;
  stase?: string | null;
  struktur: string;
  ta2Latin?: string | null;
}

export interface LeitnerState {
  box: MasteryBox;
  nextReviewAt: number;
  lastReviewedAt: number | null;
  streak: number;
  lapses: number;
  totalReviews: number;
  easeFactor?: number;
  intervalDays?: number;
}

export interface OcclusionMask {
  id: string;
  imageIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  labelKey?: string;
  groupId?: string;
  answerText?: string;
}

export interface StudyUnitRef {
  unitId: string;
  cardId: string;
  maskIds: string[];
  labelKeys: string[];
  groupKey?: string;
}

export type CardOrigin = 'builtin' | 'custom' | 'private';

export interface Card {
  id: string;
  netterCode?: string;
  origin: CardOrigin;
  isModified: boolean;
  deletedAt: number | null;
  topographyNodeId: string;
  topographyAncestry: string[];
  unsoedBlokIds: UnsoedBlokId[];
  dafstrukBlokRefs?: string[];
  dafstrukEntryCount?: number;
  dafstrukSamples?: DafstrukSampleRef[];
  coverageStatus?: CoverageStatus;
  atlasPlateRef?: string | null;
  tags: string[];
  front: {
    images: CardImageRef[];
    textPrompt?: string; // Used for complementary DAFSTRUK_ONLY active-recall cards without images
  };
  back: {
    titleSourceEn: string;
    titleTa2Converted: string;
    titleTa2Id?: number | null;
    labelAnswers: LabelAnswer[];
    structuredAttributes: Record<string, string> | null;
    commentBlock: string | null;
    clinicalBlock: string | null;
  };
  occlusionMasks?: OcclusionMask[];
  ioRevealMode?: IoRevealMode;
  leitner: LeitnerState;
  createdAt: number;
  updatedAt: number;
}

export interface TopographyNode {
  id: string;
  code: string;
  title: string;
  range: string;
  cardCount: number;
  subtopics: string[];
}

export interface BlokMeta {
  id: UnsoedBlokId;
  code: string;
  title: string;
  description: string;
  netterCardCount: number;
  dafstrukEntryCount: number;
  dafstrukOnlyCount: number;
}

export interface TaxonomyData {
  version: string;
  source: string;
  topography: TopographyNode[];
  unsoedBloks: BlokMeta[];
}

export interface DafstrukEntry {
  id: string;
  praktikum: string | null;
  stase: string | null;
  topik: string | null;
  kategori: string | null;
  subtopik: string | null;
  struktur: string;
  isLeaf: boolean;
  ta2Id: number | null;
  ta2Latin: string | null;
  ta2English: string | null;
  matchStatus: string | null;
  correctionNote: string | null;
  extractedTerms: Array<{ ta2_id: number; ta2_latin_term: string }>;
  netterRefs: string[];
  coverageStatus: CoverageStatus;
}

export interface DafstrukBlokData {
  blokId: UnsoedBlokId;
  sourceFile: string;
  totalEntries: number;
  bothCount: number;
  dafstrukOnlyCount: number;
  entries: DafstrukEntry[];
}

export interface DafstrukDataset {
  bloks: Record<string, DafstrukBlokData>;
}

export interface MountConfig {
  mode: 'local-first' | 'mounted-cdn' | 'auto';
  localBasePath: string;
  mounts: Record<
    string,
    {
      label: string;
      fileCount: number;
      sizeBytes: number;
      cdnBaseUrl: string;
      exampleJsDelivr: string;
    }
  >;
  fileToMount?: Record<string, string>;
}

export type CatalogAxis = 'topography' | 'blok';
export type AppView = 'catalog' | 'study';
export type StudyFace = 'front' | 'back';

export interface FilterState {
  axis: CatalogAxis;
  selectedTopographyIds: string[];
  selectedBlokIds: UnsoedBlokId[];
  boxFilter: MasteryBox | 'all';
  belumHafalOnly: boolean;
  coverageFilter: 'all' | 'both' | 'netter_only' | 'has_dafstruk';
  searchQuery: string;
}

export interface SessionStats {
  belum: number;
  setengah: number;
  hafal: number;
  reviewedIds: string[];
  failedCardIds: string[];
}

export interface UndoSnapshot {
  cardId: string;
  actionType: 'grade' | 'manual_move';
  previousLeitner: LeitnerState;
  previousSessionStats: SessionStats;
  previousQueue: string[];
  previousQueueIndex: number;
  previousSessionAgainCounts?: Record<string, number>;
  timestamp: number;
}

export type ThemePaletteId = 'crimson' | 'obsidian' | 'navy' | 'forest' | 'editorial_light';
export type FontFamilyId = 'sans' | 'serif' | 'mono' | 'rounded';
export type FontScaleId = 'compact' | 'normal' | 'large' | 'xlarge';
export type FlipDisplayMode = 'side-by-side' | 'single-side';
export type StudyCardMode = 'image_occlusion' | 'basic';
export type IoRevealMode = 'hide_all_guess_one' | 'hide_one_guess_one';
export type UserRole = 'user' | 'admin';

export interface UserPreferences {
  palette: ThemePaletteId;
  fontFamily: FontFamilyId;
  fontScale: FontScaleId;
  flipMode: FlipDisplayMode;
  studyMode?: StudyCardMode;
  ioRevealMode?: IoRevealMode;
}

export interface DailyActivityRecord {
  studySeconds: number;
  cardsReviewed: number;
  masteredCount: number;
  partialCount: number;
  againCount: number;
}

export interface UserAccountRecord {
  uid: string;
  credentialCode: string;
  username: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  preferences: UserPreferences;
  dailyActivity: Record<string, DailyActivityRecord>;
  progress: Record<string, LeitnerState>;
  privateCards: Card[];
  deletedBuiltInIds?: string[];
}

export interface AdminUserSummary {
  uid: string;
  username: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  totalStudySeconds: number;
  todayStudySeconds: number;
  todayReviewed: number;
  totalReviewed: number;
  masteredCount: number;
  partialCount: number;
  privateCardCount: number;
  dailyActivity: Record<string, DailyActivityRecord>;
}
