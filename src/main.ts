import './styles/tokens.css';
import './styles/shelf.css';
import './styles/study.css';

import type {
  AppView,
  Card,
  CatalogAxis,
  DafstrukDataset,
  DafstrukEntry,
  FilterState,
  MasteryBox,
  MountConfig,
  SessionStats,
  StudyFace,
  TaxonomyData,
  UnsoedBlokId,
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
import { UndoStack } from './core/undo';
import { createDefaultFilter, filterCards } from './core/filter';
import { attachKeyboardShortcuts } from './core/shortcuts';
import {
  prefetchUpcomingCards,
  revokeCachedUrl,
  setMountConfig,
} from './core/assetResolver';
import { showToast, slugify } from './core/dom';
import { renderTopDashboard } from './ui/TopDashboard';
import { renderBookShelfCatalog } from './ui/BookShelfCatalog';
import { nudgeFlipButton, renderStudyStage } from './ui/StudyStage';
import {
  openCardEditorModal,
  openDeleteConfirmModal,
  openExportModal,
  openResetModal,
  type ExportQuery,
  type ResolvedExportSelection,
} from './ui/Modals';
import { openDafstrukExplorerModal } from './ui/DafstrukExplorer';
import { openProgressSyncModal } from './ui/ProgressSyncModal';

const DATASET_VERSION = '2026.2';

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

  private filter: FilterState = createDefaultFilter();
  private queue: string[] = [];
  private queueIndex = 0;

  private imageIndex = 0;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private mobilePeeking = false;

  private lastGradedTs = 0;
  private undoStack = new UndoStack();
  private sessionStats: SessionStats = {
    belum: 0,
    setengah: 0,
    hafal: 0,
    reviewedIds: [],
    failedCardIds: [],
  };

  private closeOverlayFn: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  async init(): Promise<void> {
    this.root.innerHTML = `
      <div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;font-weight:700;color:#FCF0D6;letter-spacing:0.06em;">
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

    const [storedVer, dbCards, dbTax] = await Promise.all([
      getMeta<string>('datasetVersion'),
      getAllCardsFromDb(),
      getTaxonomyFromDb(),
    ]);

    if (dbCards.length > 0 && dbTax && storedVer === DATASET_VERSION) {
      this.cards = dbCards;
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
          back: prev.isModified ? prev.back : sc.back,
          front: prev.isModified ? prev.front : sc.front,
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
      onBlockedGrade: () => nudgeFlipButton(),
    });

    this.rebuildQueue();
    this.render();
    this.registerServiceWorker();
  }

  private registerServiceWorker(): void {
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  private async ensureDafstrukLoaded(): Promise<DafstrukDataset> {
    if (this.dafstruk) return this.dafstruk;
    const res = await fetch('/assets/data/dafstruk.json');
    if (!res.ok) throw new Error('Failed to load dafstruk.json');
    this.dafstruk = (await res.json()) as DafstrukDataset;
    return this.dafstruk;
  }

  private getCurrentCard(): Card | null {
    const id = this.queue[this.queueIndex];
    if (!id) return null;
    return this.cards.find((c) => c.id === id && c.deletedAt === null) ?? null;
  }

  private rebuildQueue(preserveCardId?: string): void {
    const matching = filterCards(this.cards, this.filter);
    matching.sort((a, b) => a.leitner.box - b.leitner.box);
    this.queue = matching.map((c) => c.id);
    if (preserveCardId) {
      const idx = this.queue.indexOf(preserveCardId);
      this.queueIndex = idx >= 0 ? idx : 0;
    } else {
      this.queueIndex = 0;
    }
    this.resetCardViewState();
    this.prefetchNext();
  }

  private resetCardViewState(): void {
    this.face = 'front';
    this.imageIndex = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.mobilePeeking = false;
  }

  private prefetchNext(): void {
    const upcoming: Card[] = [];
    for (let i = this.queueIndex + 1; i < Math.min(this.queue.length, this.queueIndex + 3); i++) {
      const c = this.cards.find((x) => x.id === this.queue[i]);
      if (c) upcoming.push(c);
    }
    prefetchUpcomingCards(upcoming);
  }

  private flipCard(): void {
    if (!this.getCurrentCard()) return;
    this.face = this.face === 'front' ? 'back' : 'front';
    this.mobilePeeking = false;
    this.render();
  }

  private async gradeCurrentCard(box: MasteryBox): Promise<void> {
    const now = Date.now();
    if (now - this.lastGradedTs < 150) return;
    this.lastGradedTs = now;

    const card = this.getCurrentCard();
    if (!card || this.face !== 'back') return;

    this.undoStack.push({
      cardId: card.id,
      actionType: 'grade',
      previousLeitner: structuredClone(card.leitner),
      previousSessionStats: structuredClone(this.sessionStats),
      previousQueue: [...this.queue],
      previousQueueIndex: this.queueIndex,
      timestamp: now,
    });

    card.leitner = gradeLeitner(card.leitner, box, now);
    card.updatedAt = now;
    await saveCardToDb(card);

    this.sessionStats.reviewedIds.push(card.id);
    if (box === 1) {
      this.sessionStats.belum++;
      if (!this.sessionStats.failedCardIds.includes(card.id)) {
        this.sessionStats.failedCardIds.push(card.id);
      }
      this.queue = requeueCardInSession(this.queue, this.queueIndex, card.id);
    } else if (box === 2) {
      this.sessionStats.setengah++;
    } else {
      this.sessionStats.hafal++;
    }

    this.queueIndex++;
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
    const card = this.getCurrentCard();
    if (!card || card.leitner.box === box) return;
    const now = Date.now();

    this.undoStack.push({
      cardId: card.id,
      actionType: 'manual_move',
      previousLeitner: structuredClone(card.leitner),
      previousSessionStats: structuredClone(this.sessionStats),
      previousQueue: [...this.queue],
      previousQueueIndex: this.queueIndex,
      timestamp: now,
    });

    card.leitner = manualMoveLeitner(card.leitner, box, now);
    card.updatedAt = now;
    await saveCardToDb(card);
    this.render();
  }

  private async undoLastAction(): Promise<void> {
    const snap = this.undoStack.pop();
    if (!snap) return;

    const card = this.cards.find((c) => c.id === snap.cardId);
    if (card) {
      card.leitner = structuredClone(snap.previousLeitner);
      await saveCardToDb(card);
    }

    this.sessionStats = structuredClone(snap.previousSessionStats);
    this.queue = [...snap.previousQueue];
    this.queueIndex = snap.previousQueueIndex;
    this.face = 'back';
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.mobilePeeking = false;
    this.render();
  }

  private openOverlay(opener: (onClose: () => void) => () => void): void {
    this.closeOverlayFn?.();
    const close = opener(() => {
      this.closeOverlayFn = null;
    });
    this.closeOverlayFn = close;
  }

  private openAddOrEditModal(card?: Card, defaultTopo?: string, defaultBlok?: UnsoedBlokId): void {
    this.openOverlay((onClose) =>
      openCardEditorModal({
        mode: card ? 'edit' : 'create',
        card,
        taxonomy: this.taxonomy,
        defaultTopographyId: defaultTopo,
        defaultBlokId: defaultBlok,
        onSave: async (saved) => {
          const idx = this.cards.findIndex((c) => c.id === saved.id);
          if (idx >= 0) {
            this.cards[idx] = saved;
          } else {
            this.cards.push(saved);
          }
          await saveCardToDb(saved);
          this.rebuildQueue(this.view === 'study' ? saved.id : undefined);
          showToast(card ? `Updated ${saved.id}.` : `Added ${saved.id}.`);
          this.render();
        },
        onClose,
      }),
    );
  }

  private openDeleteModal(card: Card): void {
    this.openOverlay((onClose) =>
      openDeleteConfirmModal(
        card,
        async () => {
          await deleteCardFromDb(card.id);
          for (const img of card.front.images) {
            if (img.storageType === 'blob') {
              revokeCachedUrl(img.assetId);
              await deleteImageBlob(img.assetId).catch(() => {});
            }
          }
          this.cards = this.cards.filter((c) => c.id !== card.id);
          this.undoStack.removeCardSnapshots(card.id);
          this.queue = this.queue.filter((id) => id !== card.id);
          if (this.queueIndex >= this.queue.length) {
            this.queueIndex = Math.max(0, this.queue.length - 1);
          }
          this.resetCardViewState();
          showToast(`Deleted ${card.id}.`);
          this.render();
        },
        onClose,
      ),
    );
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
              modified.push(c);
            }
          }
          await saveManyCardsToDb(modified);
          this.undoStack.clear();
          this.sessionStats = {
            belum: 0,
            setengah: 0,
            hafal: 0,
            reviewedIds: [],
            failedCardIds: [],
          };
          this.rebuildQueue();
          showToast(`Reset ${modified.length} cards to Box 1. Backup saved.`);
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
          if (changedCards.length > 0) {
            await saveManyCardsToDb(changedCards);
          }
          this.undoStack.clear();
          this.rebuildQueue();
          this.render();
        },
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
          onPromoteEntryToCard: (blokId, entry) => {
            void this.promoteDafstrukEntries(blokId, [entry]);
          },
          onBatchPromoteBlokOnly: async (blokId, entries) => {
            await this.promoteDafstrukEntries(blokId, entries);
          },
          onClose,
        }),
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open Dafstruk.');
    }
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

  private async promoteDafstrukEntries(blokId: UnsoedBlokId, entries: DafstrukEntry[]): Promise<void> {
    const now = Date.now();
    const created: Card[] = [];
    const existingIds = new Set(this.cards.map((c) => c.id));

    for (const e of entries) {
      const id = `DAF-${e.id}`;
      if (existingIds.has(id)) continue;
      const ta2Title = e.ta2Latin || e.struktur;
      const topoId = this.inferTopoForBlok(blokId);
      const topoTitle = this.taxonomy.topography.find((t) => t.id === topoId)?.title ?? topoId;

      const card: Card = {
        id,
        origin: 'custom',
        isModified: false,
        deletedAt: null,
        topographyNodeId: topoId,
        topographyAncestry: [topoId, topoTitle, e.praktikum ?? ''],
        unsoedBlokIds: [blokId],
        coverageStatus: 'DAFSTRUK_ONLY',
        tags: [
          'origin::dafstruk_complementary',
          `blok::${blokId.replace('blok_', '').replace('_', '.')}`,
        ],
        front: {
          images: [],
          textPrompt: `${ta2Title}${e.topik ? ` — ${e.topik}` : ''}`,
        },
        back: {
          titleSourceEn: e.struktur,
          titleTa2Converted: ta2Title,
          titleTa2Id: e.ta2Id,
          labelAnswers: [
            {
              key: '1',
              sourceTextEn: e.struktur,
              ta2LatinDisplay: ta2Title,
              ta2Id: e.ta2Id,
              reviewStatus: e.ta2Id ? 'VERIFIED' : 'FLAGGED_NON_TA2',
            },
          ],
          structuredAttributes: null,
          commentBlock: `${e.praktikum ?? ''} · Station ${e.stase ?? '-'}${e.correctionNote ? ` · ${e.correctionNote}` : ''}`,
          clinicalBlock: null,
        },
        leitner: createInitialLeitner(),
        createdAt: now,
        updatedAt: now,
      };
      this.cards.push(card);
      created.push(card);
      existingIds.add(id);
    }

    if (created.length > 0) {
      await saveManyCardsToDb(created);
      this.rebuildQueue();
      showToast(`Added ${created.length} Dafstruk TA2 cards.`);
      this.render();
    }
  }

  private render(): void {
    const activeCards = this.cards.filter((c) => c.deletedAt === null);
    const boxCounts = countBoxes(activeCards);

    this.root.className = this.view === 'study' ? 'study-shell' : '';

    renderTopDashboard(this.topbarEl, {
      view: this.view,
      boxCounts,
      filter: this.filter,
      sessionStats: this.sessionStats,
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
    });

    if (this.view === 'catalog') {
      renderBookShelfCatalog(this.mainEl, {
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
          this.filter = { ...this.filter, ...patch };
          this.rebuildQueue();
          this.render();
          if (patch.searchQuery !== undefined) {
            const inp = this.mainEl.querySelector<HTMLInputElement>('#catalog-search');
            if (inp) {
              inp.focus();
              inp.setSelectionRange(patch.searchQuery.length, patch.searchQuery.length);
            }
          }
        },
        onStartStudy: () => {
          this.view = 'study';
          this.rebuildQueue();
          this.render();
        },
      });
    } else {
      renderStudyStage(this.mainEl, {
        card: this.getCurrentCard(),
        face: this.face,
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
        onFlip: () => this.flipCard(),
        onGrade: (box) => void this.gradeCurrentCard(box),
        onManualMove: (box) => void this.manualMoveCurrentCard(box),
        onUndo: () => void this.undoLastAction(),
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
