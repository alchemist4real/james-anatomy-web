import './styles/tokens.css';
import './styles/shelf.css';
import './styles/study.css';

import type {
  AppView,
  Card,
  CatalogAxis,
  DafstrukDataset,
  FilterState,
  IoRevealMode,
  LeitnerState,
  MasteryBox,
  MountConfig,
  OcclusionMask,
  SessionStats,
  StudyCardMode,
  StudyFace,
  StudyUnitRef,
  TaxonomyData,
  UnsoedBlokId,
  UserAccountRecord,
  UserPreferences,
} from './types';
import {
  deleteCardFromDb,
  deleteImageBlob,
  getAllCardsFromDb,
  getMeta,
  getTaxonomyFromDb,
  saveCardToDb,
  saveManyCardsToDb,
  savePreResetBackup,
  saveTaxonomyToDb,
  setMeta,
} from './storage/db';
import {
  countBoxes,
  createInitialLeitner,
  gradeLeitner,
  manualMoveLeitner,
  requeueCardInSession,
} from './core/leitner';
import {
  buildStudyUnitsForCard,
  getEffectiveCardMasks,
  getUnitLeitner,
  loadIoMasksDataset,
  mergeIoMasksIntoCards,
  sortStudyUnitsForQueue,
} from './core/ioEngine';
import { UndoStack } from './core/undo';
import { createDefaultFilter, filterCards } from './core/filter';
import { attachKeyboardShortcuts } from './core/shortcuts';
import {
  prefetchUpcomingCards,
  revokeCachedUrl,
  setMountConfig,
} from './core/assetResolver';
import { showToast, slugify } from './core/dom';
import {
  deleteCardFromRepoStorage,
  getSessionPasscode,
  saveCardToRepoStorage,
  setSessionPasscode,
  tryFetchRepoCards,
  verifyRepoPasscode,
} from './core/repoStorage';
import {
  applyPreferencesToDom,
  loadLocalPreferences,
  normalizePreferences,
  saveLocalPreferences,
} from './core/preferences';
import {
  clearStoredAccount,
  consumeLoginUrlParam,
  createAccountApi,
  elevateAccountApi,
  fetchAdminUsersApi,
  formatStudyDuration,
  getCachedAccount,
  getLocalDateKey,
  getStoredAccountCode,
  loginAccountApi,
  pollAccountUpdatesApi,
  syncAccountApi,
} from './core/accountClient';
import { renderTopDashboard } from './ui/TopDashboard';
import {
  closeCatalogSearchPopover,
  renderBookShelfCatalog,
  updateCatalogSearchInPlace,
  type BookShelfProps,
} from './ui/BookShelfCatalog';
import { nudgeFlipHint, renderStudyStage } from './ui/StudyStage';
import {
  openCardEditorModal,
  openDeleteConfirmModal,
  openExportModal,
  openMoveDeckModal,
  openPasscodeModal,
  openResetModal,
  type CardModalOptions,
  type ExportQuery,
  type ResolvedExportSelection,
} from './ui/Modals';
import { openDafstrukExplorerModal } from './ui/DafstrukExplorer';
import { openProgressSyncModal } from './ui/ProgressSyncModal';
import { openAccountModal } from './ui/AccountModal';
import { startGuidedTour } from './ui/GuidedTour';
import { openPreferencesModal } from './ui/PreferencesModal';
import { openAdminDashboardModal } from './ui/AdminDashboardModal';
import { openMaskEditorModal } from './ui/MaskEditorModal';

const DATASET_VERSION = '2026.4';

const BOX_NAMES: Record<MasteryBox, string> = {
  1: 'Unseen (Box 1)',
  2: 'Partial (Box 2)',
  3: 'Mastered (Box 3)',
};

function isRepoStoredCustomCard(card: Card): boolean {
  return card.origin === 'custom' && !card.id.startsWith('DAF-');
}

function isPrivateCard(card: Card): boolean {
  return card.origin === 'private';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image data'));
    };
    reader.onerror = () => reject(new Error('Failed to encode private image'));
    reader.readAsDataURL(blob);
  });
}

class JamesAnatomyApp {
  private root: HTMLElement;
  private topbarEl!: HTMLElement;
  private mainEl!: HTMLElement;

  private cards: Card[] = [];
  private taxonomy!: TaxonomyData;
  private dafstruk: DafstrukDataset | null = null;

  private view: AppView = 'catalog';
  private face: StudyFace = 'front';
  private compactMode = window.innerWidth < 640;
  private preferences: UserPreferences = loadLocalPreferences();

  private filter: FilterState = createDefaultFilter();
  private queue: string[] = [];
  private unitsById = new Map<string, StudyUnitRef>();
  private unitProgress: Record<string, LeitnerState> = {};
  private ioMasksDataset: Record<string, OcclusionMask[]> = {};
  private queueIndex = 0;

  private imageIndex = 0;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private mobilePeeking = false;
  private ioMasksHiddenOnBack = false;

  private lastGradedTs = 0;
  private undoStack = new UndoStack();
  private sessionAgainCounts = new Map<string, number>();
  private static readonly MAX_SESSION_RETRIES = 2;
  private sessionStats: SessionStats = {
    belum: 0,
    setengah: 0,
    hafal: 0,
    reviewedIds: [],
    failedCardIds: [],
  };

  // Account & live telemetry state
  private account: UserAccountRecord | null = null;
  private syncState: 'offline' | 'syncing' | 'live' = 'offline';
  private lastActivityTs = Date.now();
  private pendingDeltaSeconds = 0;
  private pendingReviewsDelta = { total: 0, mastered: 0, partial: 0, again: 0 };
  private pendingProgressPatch = new Map<string, LeitnerState>();
  private pendingForceProgressIds = new Set<string>();
  private pendingReplacedProgress: Record<string, LeitnerState> | null = null;
  private pendingPrivateCards = new Map<string, Card>();
  private pendingRemovedPrivateIds = new Set<string>();
  private pendingDeletedBuiltInIds = false;
  private pendingPrefsSync: UserPreferences | null = null;
  private syncFlushTimer: number | null = null;
  private syncInFlight = false;
  private syncRescheduled = false;

  private closeOverlayFn: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    applyPreferencesToDom(this.preferences);
  }

  async init(): Promise<void> {
    this.root.innerHTML = `
      <div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--cream);letter-spacing:0.06em;">
        LOADING JAMES'S ANATOMY...
      </div>
    `;

    try {
      const mRes = await fetch('/assets/mounts.json');
      if (mRes.ok) {
        const mCfg = (await mRes.json()) as MountConfig;
        setMountConfig(mCfg);
      }
    } catch {
      // Fallback to local /assets/plates/
    }

    const urlLoginCode = consumeLoginUrlParam();
    const initialCred = urlLoginCode ?? getStoredAccountCode();
    const cachedAcct = !urlLoginCode ? getCachedAccount() : null;

    if (cachedAcct && (!initialCred || cachedAcct.credentialCode === initialCred)) {
      this.account = cachedAcct;
      this.syncState = 'live';
      this.preferences = normalizePreferences(cachedAcct.preferences);
      saveLocalPreferences(this.preferences);
      applyPreferencesToDom(this.preferences);
    }

    const [storedVer, dbCards, dbTax, remoteRepoCards, masksDataset, savedUnitProgress] = await Promise.all([
      getMeta<string>('datasetVersion'),
      getAllCardsFromDb(),
      getTaxonomyFromDb(),
      tryFetchRepoCards(),
      loadIoMasksDataset(),
      getMeta<Record<string, LeitnerState>>('ja_unit_progress_v1'),
    ]);
    this.ioMasksDataset = masksDataset;
    if (savedUnitProgress && typeof savedUnitProgress === 'object') {
      this.unitProgress = { ...savedUnitProgress };
    }

    if (dbCards.length > 0 && dbTax && storedVer === DATASET_VERSION) {
      this.cards = dbCards.filter((c) => !isPrivateCard(c));
      this.taxonomy = dbTax;
    } else {
      const [cardsRes, taxRes] = await Promise.all([
        fetch('/assets/data/cards.json'),
        fetch('/assets/data/taxonomy.json'),
      ]);
      if (!cardsRes.ok || !taxRes.ok) {
        throw new Error('Failed to load cards.json / taxonomy.json');
      }
      const seededCards = (await cardsRes.json()) as Card[];
      const seededTax = (await taxRes.json()) as TaxonomyData;

      const existingMap = new Map(dbCards.map((c) => [c.id, c]));
      const merged: Card[] = seededCards.map((sc) => {
        const prev = existingMap.get(sc.id);
        if (!prev) return sc;
        return {
          ...sc,
          leitner: prev.leitner,
          deletedAt: prev.deletedAt,
          isModified: prev.isModified,
          topographyNodeId: prev.isModified ? prev.topographyNodeId : sc.topographyNodeId,
          topographyAncestry: prev.isModified ? prev.topographyAncestry : sc.topographyAncestry,
          unsoedBlokIds: prev.isModified ? prev.unsoedBlokIds : sc.unsoedBlokIds,
          tags: prev.isModified ? prev.tags : sc.tags,
          back: prev.isModified ? prev.back : sc.back,
          front: prev.isModified ? prev.front : sc.front,
          updatedAt: prev.isModified ? prev.updatedAt : sc.updatedAt,
        };
      });
      for (const prev of dbCards) {
        if (prev.origin === 'custom' && !merged.some((m) => m.id === prev.id)) {
          merged.push(prev);
        }
      }

      this.cards = merged;
      this.taxonomy = seededTax;
      await Promise.all([
        saveManyCardsToDb(merged),
        saveTaxonomyToDb(seededTax),
        setMeta('datasetVersion', DATASET_VERSION),
      ]);
    }

    // Merge remote shared storage repo cards when online
    if (remoteRepoCards !== null) {
      const prevById = new Map(this.cards.map((c) => [c.id, c]));
      const remoteIds = new Set(remoteRepoCards.map((c) => c.id));
      const baseCards = this.cards.filter((c) => !isRepoStoredCustomCard(c) || remoteIds.has(c.id));
      const staleIds = this.cards
        .filter((c) => isRepoStoredCustomCard(c) && !remoteIds.has(c.id))
        .map((c) => c.id);

      for (const sid of staleIds) {
        await deleteCardFromDb(sid).catch(() => {});
      }

      for (const rc of remoteRepoCards) {
        const existing = prevById.get(rc.id);
        const mergedCard: Card = existing
          ? {
              ...rc,
              leitner: existing.leitner,
              deletedAt: existing.deletedAt,
            }
          : rc;
        const idx = baseCards.findIndex((c) => c.id === rc.id);
        if (idx >= 0) baseCards[idx] = mergedCard;
        else baseCards.push(mergedCard);
      }

      this.cards = baseCards;
    }

    mergeIoMasksIntoCards(this.cards, this.ioMasksDataset);

    // Hydrate from cached account before optional network login refresh
    if (this.account) {
      this.applyAccountStateToMemory(this.account, { overwriteUnlistedBuiltIns: false });
    }

    // Attempt live login / refresh if credential URL param or stored session exists
    if (initialCred) {
      try {
        const liveAcct = await loginAccountApi(initialCred);
        await this.handleAccountLoaded(liveAcct, urlLoginCode ? 'url_login' : 'startup_refresh', false);
        if (urlLoginCode) {
          showToast(`Signed in as ${liveAcct.username}${liveAcct.role === 'admin' ? ' (Admin)' : ''}`);
        }
      } catch (err) {
        if (urlLoginCode) {
          showToast(err instanceof Error ? err.message : 'QR login failed.');
        } else if (this.account) {
          this.syncState = 'offline';
        }
      }
    }

    void this.ensureDafstrukLoaded().catch(() => {});

    this.root.innerHTML = `<div id="ja-topbar"></div><div id="ja-main"></div>`;
    this.topbarEl = this.root.querySelector('#ja-topbar')!;
    this.mainEl = this.root.querySelector('#ja-main')!;

    attachKeyboardShortcuts({
      getState: () => ({
        view: this.view,
        face: this.face,
        overlayActive: this.closeOverlayFn !== null,
        isZoomed: this.zoom > 1,
      }),
      onFlip: () => this.flipCard(),
      onGrade: (box) => void this.gradeCurrentCard(box),
      onUndo: () => void this.undoLastAction(),
      onResetZoom: () => {
        this.zoom = 1;
        this.panX = 0;
        this.panY = 0;
        this.render();
      },
      onCloseOverlay: () => {
        this.closeOverlayFn?.();
      },
      onBlockedGrade: () => nudgeFlipHint(),
    });

    this.setupRealtimeTelemetry();
    this.rebuildQueue();
    this.render();
    this.registerServiceWorker();
    if (this.view === 'catalog' && this.closeOverlayFn === null) {
      window.setTimeout(() => {
        if (this.view === 'catalog' && this.closeOverlayFn === null) {
          startGuidedTour();
        }
      }, 650);
    }
  }

  private registerServiceWorker(): void {
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  private setupRealtimeTelemetry(): void {
    const touchActivity = () => {
      this.lastActivityTs = Date.now();
    };
    window.addEventListener('pointerdown', touchActivity, { passive: true });
    window.addEventListener('keydown', touchActivity, { passive: true });
    window.addEventListener('touchstart', touchActivity, { passive: true });

    // Count active time every second while visible & recently active
    window.setInterval(() => {
      if (!this.account) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - this.lastActivityTs > 120_000) return;
      this.pendingDeltaSeconds += 1;
      if (this.pendingDeltaSeconds >= 12) {
        this.scheduleAccountSync(0);
      }
    }, 1000);

    // Realtime cross-device polling every 8s when visible
    window.setInterval(() => {
      void this.pollRemoteAccount();
    }, 8000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        touchActivity();
        void this.pollRemoteAccount();
      } else if (this.account && this.hasDirtyAccountChanges()) {
        this.flushWithKeepalive();
      }
    });

    window.addEventListener('focus', () => {
      touchActivity();
      void this.pollRemoteAccount();
    });

    window.addEventListener('pagehide', () => {
      if (this.account && this.hasDirtyAccountChanges()) {
        this.flushWithKeepalive();
      }
    });
  }

  private hasDirtyContentChanges(): boolean {
    return (
      this.pendingReviewsDelta.total > 0 ||
      this.pendingProgressPatch.size > 0 ||
      this.pendingReplacedProgress !== null ||
      this.pendingPrivateCards.size > 0 ||
      this.pendingRemovedPrivateIds.size > 0 ||
      this.pendingDeletedBuiltInIds ||
      this.pendingPrefsSync !== null
    );
  }

  private hasDirtyAccountChanges(): boolean {
    return this.pendingDeltaSeconds > 0 || this.hasDirtyContentChanges();
  }

  private flushWithKeepalive(): void {
    if (!this.account) return;
    const progressPatch: Record<string, LeitnerState> = {};
    for (const [id, st] of this.pendingProgressPatch.entries()) progressPatch[id] = st;
    const privateCardsPatch = Array.from(this.pendingPrivateCards.values());
    const removedPrivateCardIds = Array.from(this.pendingRemovedPrivateIds);
    const forceProgressIds = Array.from(this.pendingForceProgressIds);
    const payload: Record<string, unknown> = {
      action: 'sync',
      credentialCode: this.account.credentialCode,
      dateKey: getLocalDateKey(),
      deltaSeconds: this.pendingDeltaSeconds,
      cardsReviewedDelta: this.pendingReviewsDelta.total,
      masteredDelta: this.pendingReviewsDelta.mastered,
      partialDelta: this.pendingReviewsDelta.partial,
      againDelta: this.pendingReviewsDelta.again,
      lastActiveAt: Date.now(),
    };
    if (Object.keys(progressPatch).length > 0) payload.progressPatch = progressPatch;
    if (forceProgressIds.length > 0) payload.forceProgressIds = forceProgressIds;
    if (this.pendingReplacedProgress !== null) payload.replacedProgress = this.pendingReplacedProgress;
    if (privateCardsPatch.length > 0) payload.privateCardsPatch = privateCardsPatch;
    if (removedPrivateCardIds.length > 0) payload.removedPrivateCardIds = removedPrivateCardIds;
    if (this.pendingDeletedBuiltInIds) {
      payload.deletedBuiltInIds = this.cards
        .filter((c) => !isPrivateCard(c) && c.deletedAt !== null)
        .map((c) => c.id);
    }
    if (this.pendingPrefsSync) payload.preferences = this.pendingPrefsSync;

    try {
      void fetch('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      });
    } catch {
      // ignore keepalive failure on unload
    }
  }

  private scheduleAccountSync(delayMs = 250): void {
    if (!this.account) return;
    if (this.syncFlushTimer !== null) {
      window.clearTimeout(this.syncFlushTimer);
      this.syncFlushTimer = null;
    }
    if (delayMs === 0) {
      void this.flushAccountSync();
      return;
    }
    this.syncFlushTimer = window.setTimeout(() => {
      this.syncFlushTimer = null;
      void this.flushAccountSync();
    }, delayMs);
  }

  private async flushAccountSync(): Promise<void> {
    if (!this.account) return;
    if (this.syncInFlight) {
      this.syncRescheduled = true;
      return;
    }

    if (!this.hasDirtyAccountChanges()) return;

    this.syncInFlight = true;
    this.syncState = 'syncing';
    this.updateTopbarStatusBadgeDom();

    const sentDeltaSec = this.pendingDeltaSeconds;
    const sentRev = { ...this.pendingReviewsDelta };
    const sentProgress = new Map(this.pendingProgressPatch);
    const sentForceIds = new Set(this.pendingForceProgressIds);
    const sentReplaced = this.pendingReplacedProgress;
    const sentPrivPatch = new Map(this.pendingPrivateCards);
    const sentPrivRemoved = new Set(this.pendingRemovedPrivateIds);
    const sentDeletedBuiltIn = this.pendingDeletedBuiltInIds;
    const sentPrefs = this.pendingPrefsSync;

    this.pendingDeltaSeconds = 0;
    this.pendingReviewsDelta = { total: 0, mastered: 0, partial: 0, again: 0 };
    this.pendingProgressPatch.clear();
    this.pendingForceProgressIds.clear();
    this.pendingReplacedProgress = null;
    this.pendingPrivateCards.clear();
    this.pendingRemovedPrivateIds.clear();
    this.pendingDeletedBuiltInIds = false;
    this.pendingPrefsSync = null;

    const progressPatchObj: Record<string, LeitnerState> = {};
    for (const [id, st] of sentProgress.entries()) progressPatchObj[id] = st;

    try {
      const updatedAcct = await syncAccountApi({
        credentialCode: this.account.credentialCode,
        dateKey: getLocalDateKey(),
        deltaSeconds: sentDeltaSec,
        cardsReviewedDelta: sentRev.total,
        masteredDelta: sentRev.mastered,
        partialDelta: sentRev.partial,
        againDelta: sentRev.again,
        ...(Object.keys(progressPatchObj).length > 0 ? { progressPatch: progressPatchObj } : {}),
        ...(sentForceIds.size > 0 ? { forceProgressIds: Array.from(sentForceIds) } : {}),
        ...(sentReplaced !== null ? { replacedProgress: sentReplaced } : {}),
        ...(sentPrivPatch.size > 0 ? { privateCardsPatch: Array.from(sentPrivPatch.values()) } : {}),
        ...(sentPrivRemoved.size > 0 ? { removedPrivateCardIds: Array.from(sentPrivRemoved) } : {}),
        ...(sentDeletedBuiltIn
          ? {
              deletedBuiltInIds: this.cards
                .filter((c) => !isPrivateCard(c) && c.deletedAt !== null)
                .map((c) => c.id),
            }
          : {}),
        ...(sentPrefs ? { preferences: sentPrefs } : {}),
        lastActiveAt: Date.now(),
      });

      this.account = updatedAcct;
      this.syncState = 'live';
      if (!this.hasDirtyContentChanges()) {
        const changedDeck = this.mergeRemoteAccountIntoApp(updatedAcct);
        const activeTag = document.activeElement?.tagName;
        const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
        if (changedDeck && !typing && this.closeOverlayFn === null) {
          this.render();
        }
      }
    } catch {
      // Re-queue unsent deltas cleanly for next sync
      this.pendingDeltaSeconds += sentDeltaSec;
      this.pendingReviewsDelta.total += sentRev.total;
      this.pendingReviewsDelta.mastered += sentRev.mastered;
      this.pendingReviewsDelta.partial += sentRev.partial;
      this.pendingReviewsDelta.again += sentRev.again;
      for (const [id, st] of sentProgress.entries()) {
        if (!this.pendingProgressPatch.has(id)) this.pendingProgressPatch.set(id, st);
      }
      for (const fid of sentForceIds) this.pendingForceProgressIds.add(fid);
      if (sentReplaced !== null && this.pendingReplacedProgress === null) {
        this.pendingReplacedProgress = sentReplaced;
      }
      for (const [id, card] of sentPrivPatch.entries()) {
        if (!this.pendingPrivateCards.has(id)) this.pendingPrivateCards.set(id, card);
      }
      for (const rid of sentPrivRemoved) this.pendingRemovedPrivateIds.add(rid);
      if (sentDeletedBuiltIn) this.pendingDeletedBuiltInIds = true;
      if (sentPrefs && !this.pendingPrefsSync) this.pendingPrefsSync = sentPrefs;
      this.syncState = 'offline';
    } finally {
      this.syncInFlight = false;
      this.updateTopbarStatusBadgeDom();
      if (this.syncRescheduled) {
        this.syncRescheduled = false;
        this.scheduleAccountSync(250);
      }
    }
  }

  private mergeRemoteAccountIntoApp(remoteAcct: UserAccountRecord): boolean {
    const prevQueueIds = new Set(this.queue);
    const prevUnitId = this.getCurrentUnit()?.unitId;
    const prevFace = this.face;
    const prevPeeking = this.mobilePeeking;

    const changedDeck = this.applyAccountStateToMemory(remoteAcct, {
      overwriteUnlistedBuiltIns: false,
    });
    this.account = remoteAcct;
    this.applyLivePreferencesFromAccount(remoteAcct.preferences);

    if (changedDeck) {
      const modifiedPublic = this.cards.filter((c) => !isPrivateCard(c) && remoteAcct.progress[c.id]);
      if (modifiedPublic.length > 0) {
        void saveManyCardsToDb(modifiedPublic).catch(() => {});
      }
      const nextUnits = this.expandAndSortUnits(this.getMatchingCardsForQueue());
      const unitSetChanged =
        nextUnits.length !== prevQueueIds.size ||
        nextUnits.some((u) => !prevQueueIds.has(u.unitId));
      if (unitSetChanged) {
        const currentCardId = this.getCurrentCard()?.id;
        this.rebuildQueue(this.view === 'study' ? (prevUnitId ?? currentCardId) : undefined);
        if (this.view === 'study' && prevUnitId && this.getCurrentUnit()?.unitId === prevUnitId) {
          this.face = prevFace;
          this.mobilePeeking = prevPeeking;
        }
      }
    }
    return changedDeck;
  }

  private async pollRemoteAccount(): Promise<void> {
    if (!this.account) return;
    if (document.visibilityState !== 'visible') return;
    if (this.syncInFlight || this.hasDirtyContentChanges()) return;

    try {
      const res = await pollAccountUpdatesApi(this.account.credentialCode, this.account.updatedAt);
      this.syncState = 'live';
      if (!res.changed || !res.account) {
        this.updateTopbarStatusBadgeDom();
        return;
      }

      const changedDeck = this.mergeRemoteAccountIntoApp(res.account);

      const activeTag = document.activeElement?.tagName;
      const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      if (!typing && this.closeOverlayFn === null && changedDeck) {
        this.render();
      } else {
        this.updateTopbarStatusBadgeDom();
      }
    } catch {
      this.syncState = 'offline';
      this.updateTopbarStatusBadgeDom();
    }
  }

  private updateTopbarStatusBadgeDom(): void {
    const badge = this.topbarEl?.querySelector<HTMLElement>('.live-sync-dot');
    const accBtn = this.topbarEl?.querySelector<HTMLElement>('#btn-account');
    if (badge) {
      badge.className = `live-sync-dot is-${this.syncState}`;
      const txt = badge.querySelector<HTMLElement>('.live-txt');
      if (txt) {
        txt.textContent =
          this.syncState === 'live' ? 'Live' : this.syncState === 'syncing' ? 'Sync' : 'Offline';
      }
    }
    if (accBtn && this.account) {
      const todayTotal =
        (this.account.dailyActivity[getLocalDateKey()]?.studySeconds ?? 0) +
        this.pendingDeltaSeconds;
      accBtn.title = `${this.account.username} · Today ${formatStudyDuration(todayTotal)}`;
    }
  }

  private applyAndPersistPreferences(next: UserPreferences): void {
    const clean = normalizePreferences(next);
    this.preferences = clean;
    saveLocalPreferences(clean);
    applyPreferencesToDom(clean);
    if (this.account) {
      this.pendingPrefsSync = clean;
      this.scheduleAccountSync(350);
    }
    this.render();
  }

  private applyLivePreferencesFromAccount(prefs: UserPreferences): void {
    const clean = normalizePreferences(prefs);
    if (
      clean.palette === this.preferences.palette &&
      clean.fontFamily === this.preferences.fontFamily &&
      clean.fontScale === this.preferences.fontScale &&
      clean.flipMode === this.preferences.flipMode &&
      clean.studyMode === this.preferences.studyMode &&
      clean.ioRevealMode === this.preferences.ioRevealMode
    ) {
      return;
    }
    this.preferences = clean;
    saveLocalPreferences(clean);
    applyPreferencesToDom(clean);
  }

  private applyAccountStateToMemory(
    acct: UserAccountRecord,
    opts: { overwriteUnlistedBuiltIns: boolean },
  ): boolean {
    let structureChanged = false;
    const deletedSet = new Set(acct.deletedBuiltInIds ?? []);

    // Keep shared cards + reset/apply progress
    const baseCards = this.cards.filter((c) => !isPrivateCard(c));
    for (const c of baseCards) {
      c.deletedAt = deletedSet.has(c.id) ? (c.deletedAt ?? acct.updatedAt) : null;
      const remoteLeitner = acct.progress[c.id];
      if (remoteLeitner) {
        const localTs = c.leitner.lastReviewedAt ?? 0;
        const remoteTs = remoteLeitner.lastReviewedAt ?? 0;
        if (opts.overwriteUnlistedBuiltIns || remoteTs > localTs || c.leitner.box !== remoteLeitner.box) {
          c.leitner = structuredClone(remoteLeitner);
          structureChanged = true;
        }
      } else if (opts.overwriteUnlistedBuiltIns) {
        c.leitner = createInitialLeitner();
        structureChanged = true;
      }
    }

    // Merge user's private cards exclusively for active account
    const prevPrivIds = new Set(this.cards.filter(isPrivateCard).map((c) => c.id));
    const nextPrivCards: Card[] = (acct.privateCards ?? []).map((pc) => ({
      ...structuredClone(pc),
      origin: 'private',
      leitner: acct.progress[pc.id] ? structuredClone(acct.progress[pc.id]) : structuredClone(pc.leitner),
    }));
    const nextPrivIds = new Set(nextPrivCards.map((c) => c.id));
    if (prevPrivIds.size !== nextPrivIds.size || [...prevPrivIds].some((id) => !nextPrivIds.has(id))) {
      structureChanged = true;
    }

    this.cards = [...baseCards, ...nextPrivCards];
    mergeIoMasksIntoCards(this.cards, this.ioMasksDataset);

    // Sync per-unit (IO mask/group) progress stored inside account.progress
    for (const [uid, remoteSt] of Object.entries(acct.progress ?? {})) {
      if (!uid.includes('::') || !remoteSt) continue;
      const localSt = this.unitProgress[uid];
      const remoteTs = remoteSt.lastReviewedAt ?? 0;
      const localTs = localSt?.lastReviewedAt ?? 0;
      if (opts.overwriteUnlistedBuiltIns || !localSt || remoteTs > localTs || localSt.box !== remoteSt.box) {
        this.unitProgress[uid] = structuredClone(remoteSt);
        structureChanged = true;
      }
    }
    if (opts.overwriteUnlistedBuiltIns) {
      for (const uid of Object.keys(this.unitProgress)) {
        if (uid.includes('::') && !acct.progress[uid]) {
          delete this.unitProgress[uid];
          structureChanged = true;
        }
      }
    }
    void setMeta('ja_unit_progress_v1', this.unitProgress).catch(() => {});
    return structureChanged;
  }

  private async handleAccountLoaded(
    acct: UserAccountRecord,
    source: 'create' | 'login' | 'url_login' | 'startup_refresh',
    shouldRender = true,
  ): Promise<void> {
    this.account = acct;
    this.syncState = 'live';
    this.pendingDeltaSeconds = 0;
    this.pendingReviewsDelta = { total: 0, mastered: 0, partial: 0, again: 0 };
    this.pendingProgressPatch.clear();
    this.pendingForceProgressIds.clear();
    this.pendingReplacedProgress = null;
    this.pendingPrivateCards.clear();
    this.pendingRemovedPrivateIds.clear();
    this.pendingDeletedBuiltInIds = false;
    this.pendingPrefsSync = null;

    if (source === 'login' || source === 'url_login') {
      this.applyLivePreferencesFromAccount(acct.preferences);
      this.applyAccountStateToMemory(acct, { overwriteUnlistedBuiltIns: true });
      this.undoStack.clear();
      const nonPrivate = this.cards.filter((c) => !isPrivateCard(c));
      await saveManyCardsToDb(nonPrivate).catch(() => {});
      this.rebuildQueue();
    } else if (source === 'startup_refresh') {
      this.applyLivePreferencesFromAccount(acct.preferences);
      this.applyAccountStateToMemory(acct, { overwriteUnlistedBuiltIns: true });
      this.rebuildQueue();
    }

    if (shouldRender) this.render();
  }

  private collectCurrentNonDefaultProgress(): Record<string, LeitnerState> {
    const map: Record<string, LeitnerState> = {};
    for (const c of this.cards) {
      if (c.leitner.box !== 1 || c.leitner.totalReviews > 0 || c.leitner.lapses > 0 || isPrivateCard(c)) {
        map[c.id] = structuredClone(c.leitner);
      }
    }
    return map;
  }

  private logoutActiveAccount(): void {
    clearStoredAccount();
    this.account = null;
    this.syncState = 'offline';
    this.pendingDeltaSeconds = 0;
    this.pendingProgressPatch.clear();
    this.pendingPrivateCards.clear();
    this.cards = this.cards.filter((c) => !isPrivateCard(c));
    this.undoStack.clear();
    this.rebuildQueue();
    showToast('Signed out of account.');
    this.render();
  }

  private async ensureDafstrukLoaded(): Promise<DafstrukDataset> {
    if (this.dafstruk) return this.dafstruk;
    const res = await fetch('/assets/data/dafstruk.json');
    if (!res.ok) throw new Error('Failed to load dafstruk.json');
    this.dafstruk = (await res.json()) as DafstrukDataset;
    return this.dafstruk;
  }

  private getCurrentUnit(): StudyUnitRef | null {
    const unitId = this.queue[this.queueIndex];
    if (!unitId) return null;
    return this.unitsById.get(unitId) ?? null;
  }

  private getCurrentCard(): Card | null {
    const unit = this.getCurrentUnit();
    if (!unit) return null;
    return this.cards.find((c) => c.id === unit.cardId && c.deletedAt === null) ?? null;
  }

  private getEffectiveStudyMode(): StudyCardMode {
    return this.preferences.studyMode ?? 'image_occlusion';
  }

  private expandAndSortUnits(matchingCards: Card[]): StudyUnitRef[] {
    const studyMode = this.getEffectiveStudyMode();
    const cardsById = new Map(matchingCards.map((c) => [c.id, c]));
    let allUnits: StudyUnitRef[] = [];
    for (const card of matchingCards) {
      allUnits.push(...buildStudyUnitsForCard(card, studyMode));
    }
    if (studyMode === 'image_occlusion' && (this.filter.boxFilter !== 'all' || this.filter.belumHafalOnly)) {
      allUnits = allUnits.filter((u) => {
        const card = cardsById.get(u.cardId);
        if (!card) return false;
        const st = getUnitLeitner(card, u.unitId, this.unitProgress);
        if (this.filter.boxFilter !== 'all' && st.box !== this.filter.boxFilter) return false;
        if (this.filter.belumHafalOnly && st.box === 3) return false;
        return true;
      });
    }
    return sortStudyUnitsForQueue(allUnits, cardsById, this.unitProgress);
  }

  private getCardsInActiveDeckScope(): Card[] {
    return filterCards(this.cards, {
      ...this.filter,
      boxFilter: 'all',
      belumHafalOnly: false,
    });
  }

  private computeActiveBoxCounts(activeCards: Card[]): { box1: number; box2: number; box3: number; total: number } {
    const studyMode = this.getEffectiveStudyMode();
    if (studyMode !== 'image_occlusion') {
      return countBoxes(activeCards);
    }
    let box1 = 0;
    let box2 = 0;
    let box3 = 0;
    for (const card of activeCards) {
      const units = buildStudyUnitsForCard(card, 'image_occlusion');
      for (const u of units) {
        const st = getUnitLeitner(card, u.unitId, this.unitProgress);
        if (st.box === 1) box1 += 1;
        else if (st.box === 2) box2 += 1;
        else box3 += 1;
      }
    }
    return { box1, box2, box3, total: box1 + box2 + box3 };
  }

  private getMatchingCardsForQueue(): Card[] {
    const studyMode = this.getEffectiveStudyMode();
    const effectiveCardFilter =
      studyMode === 'image_occlusion'
        ? { ...this.filter, boxFilter: 'all' as const, belumHafalOnly: false }
        : this.filter;
    return filterCards(this.cards, effectiveCardFilter);
  }

  private rebuildQueue(preserveCardOrUnitId?: string): void {
    const matching = this.getMatchingCardsForQueue();
    const sortedUnits = this.expandAndSortUnits(matching);
    this.unitsById = new Map(sortedUnits.map((u) => [u.unitId, u]));
    this.queue = sortedUnits.map((u) => u.unitId);
    this.sessionAgainCounts.clear();
    if (preserveCardOrUnitId) {
      let idx = this.queue.indexOf(preserveCardOrUnitId);
      if (idx < 0) {
        idx = sortedUnits.findIndex((u) => u.cardId === preserveCardOrUnitId);
      }
      this.queueIndex = idx >= 0 ? idx : 0;
    } else {
      this.queueIndex = 0;
    }
    this.resetCardViewState();
    this.prefetchNext();
  }

  private syncQueueAfterCardUpdate(updatedCard: Card, keepFace = true): boolean {
    const currentUnitId = this.getCurrentUnit()?.unitId;
    const stillMatches = filterCards([updatedCard], this.filter).length > 0;
    const prevIdx = currentUnitId ? this.queue.indexOf(currentUnitId) : -1;

    if (stillMatches) {
      const unitsForCard = buildStudyUnitsForCard(updatedCard, this.getEffectiveStudyMode());
      for (const u of unitsForCard) this.unitsById.set(u.unitId, u);

      if (prevIdx >= 0 && unitsForCard.some((u) => u.unitId === currentUnitId)) {
        this.queueIndex = prevIdx;
        if (!keepFace) this.resetCardViewState();
      } else {
        const targetId = unitsForCard[0]?.unitId ?? updatedCard.id;
        if (!this.queue.includes(targetId)) {
          this.queue.splice(Math.min(this.queueIndex, this.queue.length), 0, targetId);
        }
        this.queueIndex = this.queue.indexOf(targetId);
        this.resetCardViewState();
      }
      this.prefetchNext();
      return true;
    }

    if (prevIdx >= 0) {
      this.queue.splice(prevIdx, 1);
      if (this.queueIndex >= this.queue.length) {
        this.queueIndex = Math.max(0, this.queue.length - 1);
      }
    }
    this.resetCardViewState();
    this.prefetchNext();
    return false;
  }

  private resetCardViewState(): void {
    this.face = 'front';
    const unit = this.getCurrentUnit();
    const card = unit ? this.cards.find((c) => c.id === unit.cardId) : null;
    let targetImgIdx = 0;
    if (unit && card && unit.maskIds.length > 0) {
      const mask = getEffectiveCardMasks(card).find((m) => m.id === unit.maskIds[0]);
      if (mask) targetImgIdx = mask.imageIndex;
    }
    this.imageIndex = targetImgIdx;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.mobilePeeking = false;
    this.ioMasksHiddenOnBack = false;
  }

  private prefetchNext(): void {
    const upcoming: Card[] = [];
    const seenCardIds = new Set<string>();
    for (let i = this.queueIndex + 1; i < Math.min(this.queue.length, this.queueIndex + 5); i++) {
      const u = this.unitsById.get(this.queue[i]);
      const cid = u?.cardId ?? this.queue[i];
      if (seenCardIds.has(cid)) continue;
      seenCardIds.add(cid);
      const c = this.cards.find((x) => x.id === cid);
      if (c) upcoming.push(c);
    }
    prefetchUpcomingCards(upcoming);
  }

  private flipCard(): void {
    if (!this.getCurrentCard()) return;
    this.lastActivityTs = Date.now();
    this.face = this.face === 'front' ? 'back' : 'front';
    this.mobilePeeking = false;
    this.render();
  }

  private syncAggregateCardBox(card: Card, now: number): void {
    const ioUnits = buildStudyUnitsForCard(card, 'image_occlusion');
    if (ioUnits.length <= 1 && ioUnits[0]?.unitId === card.id) return;
    const boxes = ioUnits.map((u) => getUnitLeitner(card, u.unitId, this.unitProgress).box);
    const allMastered = boxes.length > 0 && boxes.every((b) => b === 3);
    const anyProgressed = boxes.some((b) => b >= 2);
    const aggBox: MasteryBox = allMastered ? 3 : anyProgressed ? 2 : 1;
    card.leitner = {
      ...card.leitner,
      box: aggBox,
      lastReviewedAt: now,
    };
  }

  private async gradeCurrentCard(box: MasteryBox, fromGesture = false): Promise<void> {
    const now = Date.now();
    if (now - this.lastGradedTs < 150) return;
    this.lastGradedTs = now;
    this.lastActivityTs = now;

    const unit = this.getCurrentUnit();
    const card = this.getCurrentCard();
    if (!unit || !card || (!fromGesture && this.face !== 'back')) return;

    const currentUnitLeitner = getUnitLeitner(card, unit.unitId, this.unitProgress);

    this.undoStack.push({
      cardId: unit.unitId,
      actionType: 'grade',
      previousLeitner: structuredClone(currentUnitLeitner),
      previousSessionStats: structuredClone(this.sessionStats),
      previousQueue: [...this.queue],
      previousQueueIndex: this.queueIndex,
      previousSessionAgainCounts: Object.fromEntries(this.sessionAgainCounts),
      timestamp: now,
    });

    const nextUnitLeitner = gradeLeitner(currentUnitLeitner, box, now);
    this.unitProgress[unit.unitId] = nextUnitLeitner;
    void setMeta('ja_unit_progress_v1', this.unitProgress).catch(() => {});

    if (unit.unitId === card.id) {
      card.leitner = nextUnitLeitner;
    } else {
      this.syncAggregateCardBox(card, now);
    }
    card.updatedAt = now;
    if (!isPrivateCard(card)) {
      await saveCardToDb(card);
    } else if (this.account) {
      this.pendingPrivateCards.set(card.id, structuredClone(card));
    }

    if (this.account) {
      this.pendingProgressPatch.set(unit.unitId, structuredClone(nextUnitLeitner));
      if (unit.unitId !== card.id) {
        this.pendingProgressPatch.set(card.id, structuredClone(card.leitner));
      }
      this.pendingReviewsDelta.total += 1;
      if (box === 3) this.pendingReviewsDelta.mastered += 1;
      else if (box === 2) this.pendingReviewsDelta.partial += 1;
      else this.pendingReviewsDelta.again += 1;
      this.scheduleAccountSync(300);
    }

    this.sessionStats.reviewedIds.push(unit.unitId);
    let advancedByMove = false;
    if (box === 1) {
      this.sessionStats.belum++;
      if (!this.sessionStats.failedCardIds.includes(unit.unitId)) {
        this.sessionStats.failedCardIds.push(unit.unitId);
      }
      const nextRetries = (this.sessionAgainCounts.get(unit.unitId) ?? 0) + 1;
      this.sessionAgainCounts.set(unit.unitId, nextRetries);
      if (nextRetries <= JamesAnatomyApp.MAX_SESSION_RETRIES) {
        const movedQueue = requeueCardInSession(
          this.queue,
          this.queueIndex,
          unit.unitId,
          nextRetries === 1 ? 4 : 8,
        );
        if (movedQueue) {
          this.queue = movedQueue;
          advancedByMove = true;
        }
      } else {
        showToast('Kept in Box 1 · max session retries reached.');
      }
    } else if (box === 2) {
      this.sessionStats.setengah++;
    } else {
      this.sessionStats.hafal++;
    }

    if (!advancedByMove) {
      this.queueIndex++;
    }
    if (this.queueIndex >= this.queue.length) {
      showToast('Session complete! Restarting active queue.');
      this.rebuildQueue();
    } else {
      this.resetCardViewState();
      this.prefetchNext();
    }
    this.render();
  }

  private async manualMoveCurrentCard(box: MasteryBox): Promise<void> {
    const unit = this.getCurrentUnit();
    const card = this.getCurrentCard();
    if (!unit || !card) return;
    const prevUnitLeitner = getUnitLeitner(card, unit.unitId, this.unitProgress);
    if (prevUnitLeitner.box === box) {
      showToast(`Already in ${BOX_NAMES[box]}.`);
      return;
    }
    const now = Date.now();
    this.lastActivityTs = now;

    this.undoStack.push({
      cardId: unit.unitId,
      actionType: 'manual_move',
      previousLeitner: structuredClone(prevUnitLeitner),
      previousSessionStats: structuredClone(this.sessionStats),
      previousQueue: [...this.queue],
      previousQueueIndex: this.queueIndex,
      timestamp: now,
    });

    const nextUnitLeitner = manualMoveLeitner(prevUnitLeitner, box, now);
    this.unitProgress[unit.unitId] = nextUnitLeitner;
    void setMeta('ja_unit_progress_v1', this.unitProgress).catch(() => {});

    if (unit.unitId === card.id) {
      card.leitner = nextUnitLeitner;
    } else {
      this.syncAggregateCardBox(card, now);
    }
    card.updatedAt = now;
    if (!isPrivateCard(card)) {
      await saveCardToDb(card);
    } else if (this.account) {
      this.pendingPrivateCards.set(card.id, structuredClone(card));
    }

    if (this.account) {
      this.pendingProgressPatch.set(unit.unitId, structuredClone(nextUnitLeitner));
      this.pendingForceProgressIds.add(unit.unitId);
      if (unit.unitId !== card.id) {
        this.pendingProgressPatch.set(card.id, structuredClone(card.leitner));
        this.pendingForceProgressIds.add(card.id);
      }
      this.scheduleAccountSync(250);
    }

    const stillInQueue = this.syncQueueAfterCardUpdate(card, true);
    showToast(stillInQueue ? `Moved to ${BOX_NAMES[box]}.` : `Moved to ${BOX_NAMES[box]} (removed from filter).`);
    this.render();
  }

  private async undoLastAction(): Promise<void> {
    const snap = this.undoStack.pop();
    if (!snap) return;

    const unitId = snap.cardId;
    const unit = this.unitsById.get(unitId);
    const parentCardId = unit?.cardId ?? unitId.split('::')[0];
    const card = this.cards.find((c) => c.id === parentCardId);

    this.unitProgress[unitId] = structuredClone(snap.previousLeitner);
    void setMeta('ja_unit_progress_v1', this.unitProgress).catch(() => {});

    if (card) {
      if (unitId === card.id) {
        card.leitner = structuredClone(snap.previousLeitner);
      } else {
        this.syncAggregateCardBox(card, Date.now());
      }
      if (!isPrivateCard(card)) {
        await saveCardToDb(card);
      } else if (this.account) {
        this.pendingPrivateCards.set(card.id, structuredClone(card));
      }
      if (this.account) {
        this.pendingProgressPatch.set(unitId, structuredClone(snap.previousLeitner));
        this.pendingForceProgressIds.add(unitId);
        this.scheduleAccountSync(250);
      }
    }

    this.sessionStats = structuredClone(snap.previousSessionStats);
    this.queue = [...snap.previousQueue];
    this.queueIndex = snap.previousQueueIndex;
    if (snap.previousSessionAgainCounts) {
      this.sessionAgainCounts = new Map(Object.entries(snap.previousSessionAgainCounts));
    }
    this.face = 'back';
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.mobilePeeking = false;
    showToast('Undid last action.');
    this.render();
  }

  private openOverlay(opener: (onClose: () => void) => () => void): void {
    closeCatalogSearchPopover();
    this.closeOverlayFn?.();
    const close = opener(() => {
      this.closeOverlayFn = null;
    });
    this.closeOverlayFn = close;
  }

  private requestPasscodeAsync(purpose: string): Promise<string | null> {
    const cached = getSessionPasscode();
    if (cached) return Promise.resolve(cached);

    return new Promise((resolve) => {
      let resolved = false;
      openPasscodeModal(
        async (code) => {
          const ok = await verifyRepoPasscode(code);
          if (ok) {
            setSessionPasscode(code);
            await this.maybeElevateCurrentAccountWithPasscode(code);
          }
          return ok;
        },
        (code) => {
          resolved = true;
          resolve(code);
        },
        () => {
          if (!resolved) resolve(null);
        },
        purpose,
      );
    });
  }

  private async maybeElevateCurrentAccountWithPasscode(passcode: string): Promise<void> {
    if (!this.account || this.account.role === 'admin') return;
    try {
      const elevated = await elevateAccountApi(this.account.credentialCode, passcode);
      this.account = elevated;
      showToast('Account elevated to Admin! Admin Dashboard unlocked.');
      this.render();
    } catch {
      // ignore background elevation failure
    }
  }

  private withPasscode(purpose: string, onAuthorized: (passcode: string) => void): void {
    const cached = getSessionPasscode();
    if (cached) {
      onAuthorized(cached);
      return;
    }
    this.openOverlay((onClose) =>
      openPasscodeModal(
        async (code) => {
          const ok = await verifyRepoPasscode(code);
          if (ok) {
            setSessionPasscode(code);
            await this.maybeElevateCurrentAccountWithPasscode(code);
          }
          return ok;
        },
        (code) => onAuthorized(code),
        onClose,
        purpose,
      ),
    );
  }

  private async encodePrivateCardBlobs(
    card: Card,
    pendingBlobs: Map<string, Blob>,
  ): Promise<Card> {
    if (pendingBlobs.size === 0 || card.front.images.length === 0) {
      return card;
    }
    const nextImages = await Promise.all(
      card.front.images.map(async (im) => {
        const blob = pendingBlobs.get(im.assetId);
        if (!blob) return im;
        const dataUrl = await blobToDataUrl(blob);
        return {
          ...im,
          storageType: 'static_path' as const,
          staticPath: dataUrl,
        };
      }),
    );
    return {
      ...card,
      front: {
        ...card.front,
        images: nextImages,
      },
    };
  }

  private openAddOrEditModal(
    card?: Card,
    defaultTopo?: string,
    defaultBlok?: UnsoedBlokId,
    prefill?: CardModalOptions['prefill'],
  ): void {
    const launchEditor = (presetPasscode?: string) => {
      const isLoggedIn = this.account !== null;
      const isAdmin = this.account?.role === 'admin';
      const defaultSaveTarget: 'private' | 'repo' =
        card?.origin === 'private'
          ? 'private'
          : card?.origin === 'custom'
            ? 'repo'
            : isLoggedIn && !isAdmin
              ? 'private'
              : 'repo';

      this.openOverlay((onClose) =>
        openCardEditorModal({
          mode: card ? 'edit' : 'create',
          card,
          taxonomy: this.taxonomy,
          defaultTopographyId: defaultTopo,
          defaultBlokId: defaultBlok,
          prefill,
          isLoggedIn,
          isAdmin,
          defaultSaveTarget,
          onSave: async (saved, pendingBlobs, saveTarget) => {
            let finalCard = saved;
            const isBuiltinEdit = card?.origin === 'builtin';

            if (!isBuiltinEdit && saveTarget === 'private') {
              if (!this.account) {
                throw new Error('Sign in to an account to save private cards.');
              }
              finalCard = {
                ...(await this.encodePrivateCardBlobs(saved, pendingBlobs)),
                origin: 'private',
              };
              const idx = this.cards.findIndex((c) => c.id === finalCard.id);
              if (idx >= 0) this.cards[idx] = finalCard;
              else this.cards.push(finalCard);

              this.pendingPrivateCards.set(finalCard.id, structuredClone(finalCard));
              this.pendingProgressPatch.set(finalCard.id, structuredClone(finalCard.leitner));
              await this.flushAccountSync();
            } else if (!isBuiltinEdit) {
              const code =
                presetPasscode ||
                getSessionPasscode() ||
                (await this.requestPasscodeAsync('publish cards to the shared storage repo'));
              if (!code) {
                throw new Error('Passcode cancelled.');
              }
              finalCard = await saveCardToRepoStorage(
                { ...saved, origin: 'custom' },
                pendingBlobs,
                code,
              );
              const idx = this.cards.findIndex((c) => c.id === finalCard.id);
              if (idx >= 0) this.cards[idx] = finalCard;
              else this.cards.push(finalCard);
            } else {
              // Modified builtin card
              const idx = this.cards.findIndex((c) => c.id === finalCard.id);
              if (idx >= 0) this.cards[idx] = finalCard;
              else this.cards.push(finalCard);
              await saveCardToDb(finalCard);
            }

            if (this.view === 'study') {
              const stayed = this.syncQueueAfterCardUpdate(finalCard, true);
              showToast(
                saveTarget === 'private'
                  ? `Saved ${finalCard.id} to private account.`
                  : card
                    ? stayed
                      ? `Updated ${finalCard.id}.`
                      : `Updated ${finalCard.id} (moved out of filter).`
                    : `Saved ${finalCard.id} to repo storage.`,
              );
            } else {
              this.rebuildQueue();
              showToast(
                saveTarget === 'private'
                  ? `Saved ${finalCard.id} to private account.`
                  : card
                    ? `Updated ${finalCard.id}.`
                    : `Saved ${finalCard.id} to repo storage.`,
              );
            }
            this.render();
          },
          onClose,
        }),
      );
    };

    // Require passcode immediately only when unauthenticated guest creates/edits a repo card
    const needsEarlyPasscode =
      (!card && !this.account) || (card !== undefined && isRepoStoredCustomCard(card));

    if (needsEarlyPasscode) {
      this.withPasscode(
        card ? 'update this shared repo card' : 'add new cards to shared repo storage',
        (code) => launchEditor(code),
      );
      return;
    }

    launchEditor();
  }

  private openMaskEditorForCard(card: Card): void {
    const saveMaskEdits = async (
      masks: OcclusionMask[],
      ioRevealMode: IoRevealMode,
      passcode?: string,
    ) => {
      const updated: Card = {
        ...card,
        isModified: true,
        occlusionMasks: masks,
        ioRevealMode,
        updatedAt: Date.now(),
      };
      if (isRepoStoredCustomCard(updated)) {
        const code = passcode || getSessionPasscode();
        if (!code) throw new Error('Passcode required to update shared repo card.');
        await saveCardToRepoStorage(updated, new Map(), code);
      } else if (isPrivateCard(updated) && this.account) {
        this.pendingPrivateCards.set(updated.id, structuredClone(updated));
        await this.flushAccountSync();
      } else {
        await saveCardToDb(updated);
      }
      const idx = this.cards.findIndex((c) => c.id === updated.id);
      if (idx >= 0) this.cards[idx] = updated;
      this.rebuildQueue(updated.id);
      showToast(`Saved ${masks.length} IO masks.`);
      this.render();
    };

    const launchMaskModal = (passcode?: string) => {
      this.openOverlay((onClose) =>
        openMaskEditorModal({
          card,
          imageIndex: this.imageIndex,
          initialMasks: getEffectiveCardMasks(card),
          initialIoRevealMode: card.ioRevealMode ?? this.preferences.ioRevealMode ?? 'hide_all_guess_one',
          onSave: async (res) => saveMaskEdits(res.masks, res.ioRevealMode, passcode),
          onClose,
        }),
      );
    };

    if (isRepoStoredCustomCard(card)) {
      this.withPasscode('edit masks on this shared repo card', (code) => launchMaskModal(code));
      return;
    }
    launchMaskModal();
  }

  private openMoveDeckForCard(card: Card): void {
    const launchMove = (passcode?: string) => {
      this.openOverlay((onClose) =>
        openMoveDeckModal(
          card,
          this.taxonomy,
          async (patch) => {
            const now = Date.now();
            const topoTitle =
              this.taxonomy.topography.find((t) => t.id === patch.topographyNodeId)?.title ??
              patch.topographyNodeId;
            const originTag = isRepoStoredCustomCard(card)
              ? ['origin::custom']
              : isPrivateCard(card)
                ? ['origin::private']
                : [];
            const nextTags = [
              `topografi::${slugify(topoTitle)}`,
              ...patch.unsoedBlokIds.map((b) => `blok::${b.replace('blok_', '').replace('_', '.')}`),
              ...originTag,
            ];

            let updated: Card = {
              ...card,
              isModified: true,
              topographyNodeId: patch.topographyNodeId,
              topographyAncestry: patch.topographyAncestry,
              unsoedBlokIds: patch.unsoedBlokIds,
              tags: nextTags,
              updatedAt: now,
            };

            if (isRepoStoredCustomCard(updated)) {
              const code = passcode || getSessionPasscode();
              if (!code) throw new Error('Passcode required to update shared repo card.');
              updated = await saveCardToRepoStorage(updated, new Map(), code);
            }

            const idx = this.cards.findIndex((c) => c.id === updated.id);
            if (idx >= 0) this.cards[idx] = updated;

            if (isPrivateCard(updated)) {
              if (this.account) {
                this.pendingPrivateCards.set(updated.id, structuredClone(updated));
                await this.flushAccountSync();
              }
            } else if (!isRepoStoredCustomCard(updated)) {
              await saveCardToDb(updated);
            }

            const secCode =
              this.taxonomy.topography.find((t) => t.id === updated.topographyNodeId)?.code ??
              updated.topographyNodeId;
            if (this.view === 'study') {
              const stayed = this.syncQueueAfterCardUpdate(updated, true);
              showToast(
                stayed
                  ? `Moved ${updated.id} → ${secCode}.`
                  : `Moved ${updated.id} → ${secCode} (next card loaded).`,
              );
            } else {
              this.rebuildQueue();
              showToast(`Moved ${updated.id} → ${secCode}.`);
            }
            this.render();
          },
          onClose,
        ),
      );
    };

    if (isRepoStoredCustomCard(card)) {
      this.withPasscode('move this shared repo card to another deck', (code) => launchMove(code));
      return;
    }

    launchMove();
  }

  private openDeleteModal(card: Card): void {
    const launchDelete = (passcode?: string) => {
      this.openOverlay((onClose) =>
        openDeleteConfirmModal(
          card,
          async () => {
            if (isRepoStoredCustomCard(card)) {
              const code = passcode || getSessionPasscode();
              if (!code) throw new Error('Passcode required to delete repo card.');
              await deleteCardFromRepoStorage(card.id, code);
            } else if (isPrivateCard(card)) {
              if (this.account) {
                this.pendingPrivateCards.delete(card.id);
                this.pendingRemovedPrivateIds.add(card.id);
                await this.flushAccountSync();
              }
            } else {
              await deleteCardFromDb(card.id);
              for (const img of card.front.images) {
                if (img.storageType === 'blob') {
                  revokeCachedUrl(img.assetId);
                  await deleteImageBlob(img.assetId).catch(() => {});
                }
              }
            }

            this.cards = this.cards.filter((c) => c.id !== card.id);
            this.undoStack.removeCardSnapshots(card.id);
            this.queue = this.queue.filter((id) => id !== card.id);
            if (this.queueIndex >= this.queue.length) {
              this.queueIndex = Math.max(0, this.queue.length - 1);
            }
            this.resetCardViewState();
            showToast(
              isRepoStoredCustomCard(card)
                ? `Deleted ${card.id} from shared repo.`
                : isPrivateCard(card)
                  ? `Deleted private card ${card.id}.`
                  : `Deleted ${card.id}.`,
            );
            this.render();
          },
          onClose,
        ),
      );
    };

    if (isRepoStoredCustomCard(card)) {
      this.withPasscode('delete this card from shared repo storage', (code) => launchDelete(code));
      return;
    }

    launchDelete();
  }

  private openResetProgressModal(): void {
    const filtered = filterCards(this.cards, this.filter);
    const activeTotal = this.cards.filter((c) => c.deletedAt === null).length;

    this.openOverlay((onClose) =>
      openResetModal(
        filtered.length,
        activeTotal,
        async (scope) => {
          await savePreResetBackup(this.cards);
          const targetIds = new Set(
            (scope === 'filtered' ? filtered : this.cards.filter((c) => c.deletedAt === null)).map(
              (c) => c.id,
            ),
          );
          const modified: Card[] = [];
          for (const c of this.cards) {
            if (targetIds.has(c.id)) {
              c.leitner = createInitialLeitner();
              c.updatedAt = Date.now();
              if (!isPrivateCard(c)) modified.push(c);
              if (this.account && scope === 'filtered') {
                this.pendingProgressPatch.set(c.id, structuredClone(c.leitner));
                this.pendingForceProgressIds.add(c.id);
              }
            }
          }
          if (modified.length > 0) await saveManyCardsToDb(modified);

          if (this.account) {
            if (scope === 'all') {
              this.pendingReplacedProgress = {};
              this.pendingProgressPatch.clear();
              this.pendingForceProgressIds.clear();
            }
            await this.flushAccountSync();
          }

          this.undoStack.clear();
          this.sessionStats = {
            belum: 0,
            setengah: 0,
            hafal: 0,
            reviewedIds: [],
            failedCardIds: [],
          };
          this.rebuildQueue();
          showToast(`Reset ${targetIds.size} cards to Box 1. Backup saved.`);
          this.render();
        },
        onClose,
      ),
    );
  }

  private async openQrSyncDialog(): Promise<void> {
    try {
      await this.ensureDafstrukLoaded();
    } catch {
      // Allow sync even without dafstruk loaded
    }

    this.openOverlay((onClose) =>
      openProgressSyncModal({
        cards: this.cards,
        dafstruk: this.dafstruk,
        taxonomy: this.taxonomy,
        onApplyImportedCards: async (nextCards, changedCards, mode) => {
          if (mode === 'overwrite') {
            await savePreResetBackup(this.cards);
          }
          this.cards = nextCards;
          const nonPrivateChanged = changedCards.filter((c) => !isPrivateCard(c));
          if (nonPrivateChanged.length > 0) {
            await saveManyCardsToDb(nonPrivateChanged);
          }
          if (this.account) {
            if (mode === 'overwrite') {
              this.pendingReplacedProgress = this.collectCurrentNonDefaultProgress();
            } else {
              for (const ch of changedCards) {
                this.pendingProgressPatch.set(ch.id, structuredClone(ch.leitner));
                this.pendingForceProgressIds.add(ch.id);
              }
            }
            await this.flushAccountSync();
          }
          this.undoStack.clear();
          this.rebuildQueue();
          this.render();
        },
        onClose,
      }),
    );
  }

  private openAccountDialog(): void {
    this.openOverlay((onClose) =>
      openAccountModal({
        account: this.account,
        syncState: this.syncState,
        onCreateAccount: async (username, adminPasscode) => {
          const acct = await createAccountApi(username, {
            ...(adminPasscode ? { adminPasscode } : {}),
            preferences: this.preferences,
            progress: this.collectCurrentNonDefaultProgress(),
            ...(adminPasscode ? {} : {}),
          });
          if (adminPasscode && acct.role === 'admin') {
            setSessionPasscode(adminPasscode);
          }
          await this.handleAccountLoaded(acct, 'create');
          showToast(`Account created (${acct.role === 'admin' ? 'Admin' : 'Student'})!`);
          return acct;
        },
        onLoginWithCode: async (code) => {
          const acct = await loginAccountApi(code);
          await this.handleAccountLoaded(acct, 'login');
          showToast(`Signed in as ${acct.username}`);
          return acct;
        },
        onUpdateUsername: async (username) => {
          if (!this.account) return;
          const updated = await syncAccountApi({
            credentialCode: this.account.credentialCode,
            username,
          });
          this.account = updated;
          showToast(`Username updated to ${updated.username}.`);
          this.render();
        },
        onElevateAdmin: async (passcode) => {
          if (!this.account) throw new Error('Sign in first.');
          const elevated = await elevateAccountApi(this.account.credentialCode, passcode);
          setSessionPasscode(passcode);
          this.account = elevated;
          showToast('Unlocked Admin privileges!');
          this.render();
          return elevated;
        },
        onLogout: () => {
          this.logoutActiveAccount();
        },
        onOpenQrProgressBackup: () => {
          void this.openQrSyncDialog();
        },
        onClose,
      }),
    );
  }

  private openPreferencesDialog(): void {
    this.openOverlay((onClose) =>
      openPreferencesModal({
        preferences: this.preferences,
        onChange: (next) => {
          this.applyAndPersistPreferences(next);
        },
        onClose,
      }),
    );
  }

  private openAdminDialog(): void {
    if (!this.account || this.account.role !== 'admin') {
      showToast('Admin credential required.');
      return;
    }
    const adminCred = this.account.credentialCode;
    const currentUid = this.account.uid;
    const pass = getSessionPasscode() ?? undefined;

    this.openOverlay((onClose) =>
      openAdminDashboardModal({
        loadUsers: () => fetchAdminUsersApi(adminCred, pass),
        currentUid,
        onClose,
      }),
    );
  }

  private applyMasteryFilter(cards: Card[], mf?: ExportQuery['masteryFilter']): Card[] {
    if (!mf || mf === 'all') return cards;
    if (mf === 'box1') return cards.filter((c) => c.leitner.box === 1);
    if (mf === 'belum_setengah') return cards.filter((c) => c.leitner.box === 1 || c.leitner.box === 2);
    return cards.filter((c) => c.leitner.box === 3);
  }

  private resolveExportQuery(query: ExportQuery): ResolvedExportSelection {
    const active = this.cards.filter((c) => c.deletedAt === null);

    switch (query.kind) {
      case 'filtered':
        return {
          cards: filterCards(active, this.filter),
          filenameSlug: 'active-filter',
          description: 'Cards matching active filters',
        };
      case 'box1':
        return {
          cards: active.filter((c) => c.leitner.box === 1),
          filenameSlug: 'box1-unseen',
          description: 'All cards in Box 1 (Unseen)',
        };
      case 'belum_setengah':
        return {
          cards: active.filter((c) => c.leitner.box === 1 || c.leitner.box === 2),
          filenameSlug: 'not-mastered',
          description: 'All cards in Box 1 & 2 (Not Mastered)',
        };
      case 'box2':
        return {
          cards: active.filter((c) => c.leitner.box === 2),
          filenameSlug: 'box2-partial',
          description: 'All cards in Box 2 (Partial)',
        };
      case 'box3':
        return {
          cards: active.filter((c) => c.leitner.box === 3),
          filenameSlug: 'box3-mastered',
          description: 'All cards in Box 3 (Mastered)',
        };
      case 'all':
        return {
          cards: active,
          filenameSlug: 'all',
          description: 'All active cards',
        };
      case 'section': {
        const sec = this.taxonomy.topography.find((t) => t.id === query.sectionId);
        let subset = active.filter((c) => c.topographyNodeId === query.sectionId);
        const sub = query.subtopic && query.subtopic !== 'ALL' ? query.subtopic : null;
        if (sub) {
          subset = subset.filter((c) => (c.topographyAncestry[2] || '') === sub);
        }
        subset = this.applyMasteryFilter(subset, query.masteryFilter);
        const deckPrefix = sub
          ? `James's Anatomy::${sec?.code ?? query.sectionId} ${sec?.title ?? ''}::${sub}`
          : `James's Anatomy::${sec?.code ?? query.sectionId} ${sec?.title ?? ''}`;
        return {
          cards: subset,
          deckPrefix,
          filenameSlug: slugify(`${query.sectionId}_${sub ?? 'all'}`),
          description: `${sec?.code ?? ''} ${sec?.title ?? ''}${sub ? ` — ${sub}` : ''}`,
        };
      }
      case 'blok': {
        const blok = this.taxonomy.unsoedBloks.find((b) => b.id === query.blokId);
        let subset = active.filter((c) => query.blokId && c.unsoedBlokIds.includes(query.blokId));
        subset = this.applyMasteryFilter(subset, query.masteryFilter);
        const deckPrefix = `James's Anatomy::${blok?.code ?? query.blokId} ${blok?.title ?? ''}`;
        return {
          cards: subset,
          deckPrefix,
          filenameSlug: slugify(`${query.blokId}`),
          description: `${blok?.code ?? ''} — ${blok?.title ?? ''}`,
        };
      }
      case 'subblok': {
        const bid = query.blokId ?? 'blok_1_2';
        const blok = this.taxonomy.unsoedBloks.find((b) => b.id === bid);
        const prak = query.praktikum && query.praktikum !== 'ALL' ? query.praktikum : null;
        const entries = this.dafstruk?.bloks[bid]?.entries ?? [];
        const matchedEntries = prak ? entries.filter((e) => e.praktikum === prak) : entries;
        const cardIds = new Set<string>();
        for (const e of matchedEntries) {
          for (const cid of e.netterRefs) cardIds.add(cid);
          cardIds.add(`DAF-${e.id}`);
        }
        let subset = active.filter((c) => cardIds.has(c.id));
        subset = this.applyMasteryFilter(subset, query.masteryFilter);
        const deckPrefix = prak
          ? `James's Anatomy::${blok?.code ?? bid}::${prak}`
          : `James's Anatomy::${blok?.code ?? bid}`;
        return {
          cards: subset,
          deckPrefix,
          filenameSlug: slugify(`${bid}_${prak ?? 'all'}`),
          description: `${blok?.code ?? bid} · ${prak ?? 'All Labs'}`,
        };
      }
    }
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  private async openExportModalDialog(): Promise<void> {
    try {
      await this.ensureDafstrukLoaded();
    } catch {
      // Allow export without dafstruk
    }

    this.openOverlay((onClose) =>
      openExportModal(
        this.taxonomy,
        this.dafstruk,
        (q) => this.resolveExportQuery(q),
        {
          onExportApkg: async (q, onProgress) => {
            const sel = this.resolveExportQuery(q);
            const { exportApkg } = await import('./exporters/apkgExporter');
            const blob = await exportApkg(sel.cards, this.taxonomy, onProgress, sel.deckPrefix);
            this.triggerDownload(blob, `james-anatomy-${sel.filenameSlug}.apkg`);
          },
          onExportTsv: async (q) => {
            const sel = this.resolveExportQuery(q);
            const { buildTsvContent } = await import('./exporters/tsvExporter');
            const tsv = buildTsvContent(sel.cards, this.taxonomy, sel.deckPrefix);
            this.triggerDownload(
              new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' }),
              `james-anatomy-${sel.filenameSlug}.tsv`,
            );
          },
          onCopyTsv: async (q) => {
            const sel = this.resolveExportQuery(q);
            const { buildTsvContent } = await import('./exporters/tsvExporter');
            const tsv = buildTsvContent(sel.cards, this.taxonomy, sel.deckPrefix);
            await navigator.clipboard.writeText(tsv);
          },
          onExportMediaZip: async (q, onProgress) => {
            const sel = this.resolveExportQuery(q);
            const { buildMediaZip } = await import('./exporters/tsvExporter');
            const blob = await buildMediaZip(sel.cards, onProgress);
            this.triggerDownload(blob, `james-anatomy-media-${sel.filenameSlug}.zip`);
          },
          onClose,
        },
      ),
    );
  }

  private inferTopoForBlok(blokId: UnsoedBlokId): string {
    switch (blokId) {
      case 'blok_1_3':
        return 'sec_01';
      case 'blok_2_1':
        return 'sec_03';
      case 'blok_2_2':
        return 'sec_04';
      case 'blok_2_3':
        return 'sec_05';
      case 'blok_1_4':
        return 'sec_06';
      default:
        return 'sec_01';
    }
  }

  private async openDafstrukModal(initialBlokId?: UnsoedBlokId): Promise<void> {
    try {
      const ds = await this.ensureDafstrukLoaded();
      this.openOverlay((onClose) =>
        openDafstrukExplorerModal({
          dataset: ds,
          taxonomy: this.taxonomy,
          existingCards: this.cards,
          initialBlokId,
          onJumpToNetterCard: (cardId) => {
            const exists = this.cards.some((c) => c.id === cardId && c.deletedAt === null);
            if (!exists) {
              showToast(`Card ${cardId} not found.`);
              return;
            }
            this.filter = createDefaultFilter();
            this.view = 'study';
            this.rebuildQueue(cardId);
            this.render();
          },
          onCreateCardFromEntry: (blokId, entry) => {
            const topoId = this.inferTopoForBlok(blokId);
            const prefill = entry
              ? {
                  titleTa2: entry.ta2Latin || entry.struktur,
                  titleEn: entry.ta2English || entry.struktur,
                  comment: [
                    entry.praktikum,
                    entry.topik,
                    entry.stase ? `Station ${entry.stase}` : null,
                    entry.correctionNote,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                }
              : undefined;
            this.openAddOrEditModal(undefined, topoId, blokId, prefill);
          },
          onClose,
        }),
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open Dafstruk.');
    }
  }

  private render(): void {
    const activeCards = this.cards.filter((c) => c.deletedAt === null);
    const boxCounts = this.computeActiveBoxCounts(activeCards);

    this.root.className = this.view === 'study' ? 'study-shell' : '';

    const todaySec = this.account
      ? (this.account.dailyActivity[getLocalDateKey()]?.studySeconds ?? 0) + this.pendingDeltaSeconds
      : 0;

    renderTopDashboard(this.topbarEl, {
      view: this.view,
      boxCounts,
      filter: this.filter,
      sessionStats: this.sessionStats,
      account: this.account
        ? {
            username: this.account.username,
            role: this.account.role,
            liveStatus: this.syncState,
            todaySeconds: todaySec,
          }
        : null,
      onGoCatalog: () => {
        this.view = 'catalog';
        this.render();
      },
      onToggleBoxFilter: (box) => {
        this.filter.boxFilter = this.filter.boxFilter === box ? 'all' : box;
        this.rebuildQueue();
        this.render();
      },
      onToggleBelumHafal: () => {
        this.filter.belumHafalOnly = !this.filter.belumHafalOnly;
        this.rebuildQueue();
        this.render();
      },
      onOpenDafstruk: () => void this.openDafstrukModal(),
      onOpenQrSync: () => void this.openQrSyncDialog(),
      onOpenAddCard: () => this.openAddOrEditModal(),
      onOpenExport: () => void this.openExportModalDialog(),
      onOpenReset: () => this.openResetProgressModal(),
      onOpenAccount: () => this.openAccountDialog(),
      onOpenPrefs: () => this.openPreferencesDialog(),
      onOpenAdmin: () => this.openAdminDialog(),
      onStartTour: () => {
        if (this.view !== 'catalog') {
          this.view = 'catalog';
          this.render();
        }
        window.setTimeout(() => startGuidedTour({ force: true }), 120);
      },
    });

    if (this.view === 'catalog') {
      const buildCatalogProps = (): BookShelfProps => ({
        cards: this.cards,
        taxonomy: this.taxonomy,
        filter: this.filter,
        compactMode: this.compactMode,
        onChangeAxis: (axis: CatalogAxis) => {
          this.filter.axis = axis;
          this.render();
        },
        onToggleCompactMode: () => {
          this.compactMode = !this.compactMode;
          this.render();
        },
        onSelectBook: (id, multi) => {
          if (this.filter.axis === 'topography') {
            if (multi) {
              const set = new Set(this.filter.selectedTopographyIds);
              if (set.has(id)) set.delete(id);
              else set.add(id);
              this.filter.selectedTopographyIds = Array.from(set);
            } else {
              this.filter.selectedTopographyIds =
                this.filter.selectedTopographyIds.length === 1 &&
                this.filter.selectedTopographyIds[0] === id
                  ? []
                  : [id];
            }
          } else {
            const bid = id as UnsoedBlokId;
            if (multi) {
              const set = new Set(this.filter.selectedBlokIds);
              if (set.has(bid)) set.delete(bid);
              else set.add(bid);
              this.filter.selectedBlokIds = Array.from(set);
            } else {
              this.filter.selectedBlokIds =
                this.filter.selectedBlokIds.length === 1 &&
                this.filter.selectedBlokIds[0] === bid
                  ? []
                  : [bid];
            }
          }
          this.rebuildQueue();
          this.render();
        },
        onSelectAllBooks: () => {
          const prevAxis = this.filter.axis;
          this.filter = { ...createDefaultFilter(), axis: prevAxis };
          this.rebuildQueue();
          this.render();
        },
        onFilterChange: (patch) => {
          const isSearchOnly =
            patch.searchQuery !== undefined && Object.keys(patch).length === 1;
          this.filter = { ...this.filter, ...patch };
          if (isSearchOnly) {
            const matching = filterCards(this.cards, this.filter);
            const sortedUnits = this.expandAndSortUnits(matching);
            this.unitsById = new Map(sortedUnits.map((u) => [u.unitId, u]));
            this.queue = sortedUnits.map((u) => u.unitId);
            this.queueIndex = 0;
            this.sessionAgainCounts.clear();
            updateCatalogSearchInPlace(this.mainEl, buildCatalogProps());
            return;
          }
          this.rebuildQueue();
          this.render();
        },
        onQuickJumpCard: (cardId, clearBookScope) => {
          if (clearBookScope) {
            this.filter.selectedTopographyIds = [];
            this.filter.selectedBlokIds = [];
          }
          this.view = 'study';
          this.rebuildQueue(cardId);
          this.render();
        },
        onStartStudy: () => {
          closeCatalogSearchPopover();
          this.view = 'study';
          this.rebuildQueue();
          this.render();
        },
      });
      renderBookShelfCatalog(this.mainEl, buildCatalogProps());
    } else {
      closeCatalogSearchPopover();
      const activeUnit = this.getCurrentUnit();
      const activeCard = this.getCurrentCard();
      renderStudyStage(this.mainEl, {
        card: activeCard,
        studyUnit: activeUnit,
        unitLeitner:
          activeCard && activeUnit
            ? getUnitLeitner(activeCard, activeUnit.unitId, this.unitProgress)
            : activeCard?.leitner,
        face: this.face,
        flipMode: this.preferences.flipMode,
        studyMode: this.getEffectiveStudyMode(),
        ioRevealMode: this.preferences.ioRevealMode ?? 'hide_all_guess_one',
        ioMasksHiddenOnBack: this.ioMasksHiddenOnBack,
        boxCounts: this.computeActiveBoxCounts(this.getCardsInActiveDeckScope()),
        queueIndex: this.queueIndex,
        queueLength: this.queue.length,
        canUndo: !this.undoStack.isEmpty(),
        taxonomy: this.taxonomy,
        imageIndex: this.imageIndex,
        zoom: this.zoom,
        panX: this.panX,
        panY: this.panY,
        mobilePeeking: this.mobilePeeking,
        onImageIndexChange: (idx) => {
          this.imageIndex = idx;
          this.zoom = 1;
          this.panX = 0;
          this.panY = 0;
          this.render();
        },
        onZoomChange: (z, px, py) => {
          this.zoom = z;
          this.panX = px;
          this.panY = py;
          this.render();
        },
        onToggleMobilePeek: () => {
          this.mobilePeeking = !this.mobilePeeking;
          this.render();
        },
        onToggleIoMasksOnBack: () => {
          this.ioMasksHiddenOnBack = !this.ioMasksHiddenOnBack;
          this.render();
        },
        onFlip: () => this.flipCard(),
        onStudyModeChange: (mode: StudyCardMode) => {
          const prevCardId = this.getCurrentCard()?.id;
          this.applyAndPersistPreferences({ ...this.preferences, studyMode: mode });
          this.rebuildQueue(prevCardId);
          this.render();
        },
        onIoRevealModeChange: (ioMode: IoRevealMode) => {
          this.applyAndPersistPreferences({ ...this.preferences, ioRevealMode: ioMode });
        },
        onEditMasks: (c) => this.openMaskEditorForCard(c),
        onGrade: (box, fromGesture) => void this.gradeCurrentCard(box, fromGesture),
        onManualMove: (box) => void this.manualMoveCurrentCard(box),
        onUndo: () => void this.undoLastAction(),
        onMoveDeck: (c) => this.openMoveDeckForCard(c),
        onEditCard: (c) => this.openAddOrEditModal(c),
        onDeleteCard: (c) => this.openDeleteModal(c),
        onResetFilters: () => {
          const prevAxis = this.filter.axis;
          this.filter = { ...createDefaultFilter(), axis: prevAxis };
          this.rebuildQueue();
          this.render();
        },
        onAddCard: () => this.openAddOrEditModal(),
        onOpenDafstruk: () => void this.openDafstrukModal(),
      });
    }
  }
}

const appRoot = document.querySelector<HTMLElement>('#app');
if (appRoot) {
  const app = new JamesAnatomyApp(appRoot);
  void app.init().catch((err) => {
    appRoot.innerHTML = `<div style="padding:24px;color:#FCF0D6;font-family:Helvetica,Arial,sans-serif;">
      <h2>Failed to Load App</h2>
      <pre>${err instanceof Error ? err.message : String(err)}</pre>
    </div>`;
  });
}
