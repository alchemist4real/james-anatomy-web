import type { Card, DafstrukDataset, TaxonomyData } from '../types';
import { showToast, trapFocus } from '../core/dom';
import {
  applyProgressSync,
  decodeProgressSyncCode,
  encodeProgressSyncCode,
} from '../core/progressSync';
import { UI_ICONS } from './icons';
import { createCustomSelect } from './CustomSelect';

type CustomSelectHandle = ReturnType<typeof createCustomSelect>;

export interface ProgressSyncModalProps {
  cards: Card[];
  dafstruk: DafstrukDataset | null;
  taxonomy: TaxonomyData;
  onApplyImportedCards: (
    nextCards: Card[],
    changedCards: Card[],
    mode: 'merge' | 'overwrite',
    summary: { updatedCount: number; createdCount: number },
  ) => Promise<void>;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}

export function openProgressSyncModal(props: ProgressSyncModalProps): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  cardEl.style.maxWidth = '580px';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  let activeTab: 'export' | 'import' = 'export';
  let importMode: 'merge' | 'overwrite' = 'merge';
  let includeCustom = false;
  let chunks: string[] = [];
  let fullCode = '';
  let trackedCount = 0;
  let activeChunkIdx = 0;

  let mediaStream: MediaStream | null = null;
  let scanRaf: number | null = null;
  let isScanning = false;
  const collectedChunks = new Map<number, { total: number; data: string }>();
  let releaseFocus: (() => void) | null = null;
  let modeSelectHandle: CustomSelectHandle | null = null;

  const stopCamera = () => {
    isScanning = false;
    if (scanRaf !== null) {
      cancelAnimationFrame(scanRaf);
      scanRaf = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  };

  const renderQrCanvas = async () => {
    const canvas = cardEl.querySelector<HTMLCanvasElement>('#qr-export-canvas');
    if (!canvas || chunks.length === 0) return;
    try {
      const QRCode = await import('qrcode');
      const value = chunks[Math.min(activeChunkIdx, chunks.length - 1)];
      await QRCode.toCanvas(canvas, value, {
        width: 248,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#1C0A0E',
          light: '#FFFDF7',
        },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to render QR code.');
    }
  };

  const refreshExportPayload = async () => {
    const res = await encodeProgressSyncCode(props.cards, includeCustom);
    chunks = res.chunks;
    fullCode = res.code;
    trackedCount = res.trackedCount;
    activeChunkIdx = 0;
  };

  const handleScannedText = async (rawText: string, statusEl: HTMLElement | null) => {
    const text = rawText.trim();
    if (!text) return;

    if (text.startsWith('JA1C:')) {
      const match = /^JA1C:(\d+)\/(\d+):([\s\S]+)$/.exec(text);
      if (!match) {
        if (statusEl) statusEl.textContent = 'Invalid QR chunk format.';
        return;
      }
      const idx = Number(match[1]);
      const total = Number(match[2]);
      collectedChunks.set(idx, { total, data: match[3] });
      if (statusEl) {
        statusEl.textContent = `Scanned part ${collectedChunks.size} of ${total}...`;
      }
      if (collectedChunks.size >= total) {
        const joined = Array.from({ length: total }, (_, i) => collectedChunks.get(i + 1)?.data ?? '').join('');
        stopCamera();
        await applyRawCode(joined, statusEl);
      }
      return;
    }

    stopCamera();
    await applyRawCode(text, statusEl);
  };

  const applyRawCode = async (rawCode: string, statusEl: HTMLElement | null) => {
    try {
      const decoded = await decodeProgressSyncCode(rawCode);
      const result = applyProgressSync(
        props.cards,
        decoded,
        importMode,
        props.dafstruk,
        props.taxonomy,
      );
      await props.onApplyImportedCards(
        result.nextCards,
        result.changedCards,
        importMode,
        { updatedCount: result.updatedCount, createdCount: result.createdCount },
      );
      showToast(`Progress synced: ${result.updatedCount} updated, ${result.createdCount} added.`);
      close();
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = err instanceof Error ? err.message : 'Invalid QR / sync code.';
      }
    }
  };

  const startCameraScan = async () => {
    stopCamera();
    const video = cardEl.querySelector<HTMLVideoElement>('#qr-video');
    const statusEl = cardEl.querySelector<HTMLElement>('#qr-scan-status');
    const startBtn = cardEl.querySelector<HTMLButtonElement>('#btn-start-scan');
    const stopBtn = cardEl.querySelector<HTMLButtonElement>('#btn-stop-scan');
    if (!video) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      if (statusEl) statusEl.textContent = 'Camera unavailable. Upload a QR image or paste code below.';
      return;
    }

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      video.srcObject = mediaStream;
      await video.play();
      isScanning = true;
      startBtn?.classList.add('hidden');
      stopBtn?.classList.remove('hidden');
      if (statusEl) statusEl.textContent = 'Point camera at QR code...';

      const [{ default: jsQR }] = await Promise.all([import('jsqr')]);
      const BD = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
      const detector = BD ? new BD({ formats: ['qr_code'] }) : null;

      const workCanvas = document.createElement('canvas');
      const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
      let lastCheck = 0;

      const tick = async (ts: number) => {
        if (!isScanning || !video.isConnected) return;
        if (ts - lastCheck >= 130 && video.readyState >= 2 && video.videoWidth > 0 && ctx) {
          lastCheck = ts;
          workCanvas.width = video.videoWidth;
          workCanvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, workCanvas.width, workCanvas.height);

          let found: string | null = null;
          if (detector) {
            try {
              const hits = await detector.detect(workCanvas);
              if (hits[0]?.rawValue) found = hits[0].rawValue;
            } catch {
              // Fallback to jsQR
            }
          }
          if (!found) {
            const imgData = ctx.getImageData(0, 0, workCanvas.width, workCanvas.height);
            const qr = jsQR(imgData.data, workCanvas.width, workCanvas.height);
            if (qr?.data) found = qr.data;
          }
          if (found) {
            await handleScannedText(found, statusEl);
            if (!isScanning) return;
          }
        }
        scanRaf = requestAnimationFrame((t) => void tick(t));
      };

      scanRaf = requestAnimationFrame((t) => void tick(t));
    } catch {
      if (statusEl) {
        statusEl.textContent = 'Camera permission denied or unavailable. Upload QR image or paste sync code.';
      }
      stopCamera();
    }
  };

  const render = () => {
    modeSelectHandle?.destroy();
    modeSelectHandle = null;

    cardEl.innerHTML = `
      <div class="modal-header">
        <h2>QR Progress Sync</h2>
        <button type="button" class="modal-close" id="qr-close">Close</button>
      </div>
      <div class="modal-body">
        <div class="qr-tabs" role="tablist">
          <button type="button" class="qr-tab ${activeTab === 'export' ? 'active' : ''}" id="tab-qr-export">Export QR</button>
          <button type="button" class="qr-tab ${activeTab === 'import' ? 'active' : ''}" id="tab-qr-import">Scan / Import</button>
        </div>

        ${
          activeTab === 'export'
            ? `<div class="qr-stage">
                <div class="qr-canvas-wrap">
                  <canvas id="qr-export-canvas"></canvas>
                </div>
                <div style="font-size:12.5px;color:var(--ink-secondary);">
                  <strong class="tabular">${trackedCount}</strong> modified / reviewed cards · <strong class="tabular">${fullCode.length}</strong> chars
                  ${chunks.length > 1 ? ` · Part <strong class="tabular">${activeChunkIdx + 1}/${chunks.length}</strong>` : ''}
                </div>
                ${
                  chunks.length > 1
                    ? `<div style="display:flex;gap:8px;align-items:center;">
                        <button type="button" class="btn" id="qr-prev-chunk">Prev Part</button>
                        <button type="button" class="btn" id="qr-next-chunk">Next Part</button>
                      </div>`
                    : ''
                }
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-secondary);cursor:pointer;">
                  <input type="checkbox" id="qr-include-custom" ${includeCustom ? 'checked' : ''} style="width:auto;" />
                  Include custom text cards
                </label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
                  <button type="button" class="btn btn-primary" id="qr-copy-code">Copy Sync Code</button>
                  <button type="button" class="btn" id="qr-download-json">Save JSON</button>
                </div>
              </div>`
            : `<div class="form-grid">
                <div class="form-field">
                  <label for="qr-import-mode">Import Mode</label>
                  <div id="qr-import-mode-slot"></div>
                </div>

                <div class="qr-stage">
                  <div class="scanner-box">
                    <video id="qr-video" playsinline muted></video>
                    <div class="scanner-reticle"></div>
                  </div>
                  <div id="qr-scan-status" style="font-size:12px;font-weight:600;color:var(--crimson);">
                    Start camera or upload a QR screenshot.
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
                    <button type="button" class="btn btn-primary" id="btn-start-scan">${UI_ICONS.camera}<span>Start Scanner</span></button>
                    <button type="button" class="btn hidden" id="btn-stop-scan">Stop Camera</button>
                    <label class="btn" style="cursor:pointer;">
                      <span>Upload QR Image</span>
                      <input type="file" id="qr-file-input" accept="image/*" style="display:none;" />
                    </label>
                  </div>
                </div>

                <div class="form-field">
                  <label for="qr-paste-code">Or Paste Sync Code / JSON</label>
                  <textarea id="qr-paste-code" placeholder="Paste JA1Z:... sync code here"></textarea>
                  <button type="button" class="btn btn-primary" id="qr-apply-paste" style="margin-top:8px;">Apply Sync Code</button>
                </div>
              </div>`
        }
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="qr-done">Done</button>
      </div>
    `;

    cardEl.querySelector('#qr-close')?.addEventListener('click', close);
    cardEl.querySelector('#qr-done')?.addEventListener('click', close);

    cardEl.querySelector('#tab-qr-export')?.addEventListener('click', () => {
      stopCamera();
      activeTab = 'export';
      render();
      void renderQrCanvas();
    });
    cardEl.querySelector('#tab-qr-import')?.addEventListener('click', () => {
      activeTab = 'import';
      collectedChunks.clear();
      render();
    });

    if (activeTab === 'export') {
      cardEl.querySelector('#qr-prev-chunk')?.addEventListener('click', () => {
        activeChunkIdx = (activeChunkIdx - 1 + chunks.length) % chunks.length;
        render();
        void renderQrCanvas();
      });
      cardEl.querySelector('#qr-next-chunk')?.addEventListener('click', () => {
        activeChunkIdx = (activeChunkIdx + 1) % chunks.length;
        render();
        void renderQrCanvas();
      });
      cardEl.querySelector<HTMLInputElement>('#qr-include-custom')?.addEventListener('change', async (ev) => {
        includeCustom = (ev.target as HTMLInputElement).checked;
        await refreshExportPayload();
        render();
        void renderQrCanvas();
      });
      cardEl.querySelector('#qr-copy-code')?.addEventListener('click', async () => {
        await navigator.clipboard.writeText(fullCode);
        showToast('Sync code copied to clipboard.');
      });
      cardEl.querySelector('#qr-download-json')?.addEventListener('click', async () => {
        const decoded = await decodeProgressSyncCode(fullCode);
        const blob = new Blob([JSON.stringify(decoded, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `james-anatomy-progress-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      });
      void renderQrCanvas();
    } else {
      const statusEl = cardEl.querySelector<HTMLElement>('#qr-scan-status');
      const modeSlot = cardEl.querySelector('#qr-import-mode-slot');
      if (modeSlot) {
        modeSelectHandle = createCustomSelect({
          id: 'qr-import-mode',
          ariaLabel: 'Import Mode',
          value: importMode,
          options: [
            { value: 'merge', label: 'Smart Merge (Keep Latest Progress)' },
            { value: 'overwrite', label: 'Overwrite All Progress' },
          ],
          onChange: (val) => {
            importMode = val as 'merge' | 'overwrite';
          },
        });
        modeSlot.replaceWith(modeSelectHandle.root);
      }
      cardEl.querySelector('#btn-start-scan')?.addEventListener('click', () => void startCameraScan());
      cardEl.querySelector('#btn-stop-scan')?.addEventListener('click', () => {
        stopCamera();
        cardEl.querySelector('#btn-start-scan')?.classList.remove('hidden');
        cardEl.querySelector('#btn-stop-scan')?.classList.add('hidden');
        if (statusEl) statusEl.textContent = 'Camera stopped.';
      });
      cardEl.querySelector<HTMLInputElement>('#qr-file-input')?.addEventListener('change', async (ev) => {
        const file = (ev.target as HTMLInputElement).files?.[0];
        if (!file) return;
        try {
          const [{ default: jsQR }, bitmap] = await Promise.all([
            import('jsqr'),
            createImageBitmap(file),
          ]);
          const cvs = document.createElement('canvas');
          cvs.width = bitmap.width;
          cvs.height = bitmap.height;
          const ctx = cvs.getContext('2d');
          if (!ctx) throw new Error('Canvas unavailable');
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          const imgData = ctx.getImageData(0, 0, cvs.width, cvs.height);
          const decoded = jsQR(imgData.data, cvs.width, cvs.height);
          if (!decoded?.data) {
            if (statusEl) statusEl.textContent = 'No QR code detected in this image.';
            return;
          }
          await handleScannedText(decoded.data, statusEl);
        } catch (err) {
          if (statusEl) statusEl.textContent = err instanceof Error ? err.message : 'Failed to decode QR image.';
        }
      });
      cardEl.querySelector('#qr-apply-paste')?.addEventListener('click', () => {
        const val = cardEl.querySelector<HTMLTextAreaElement>('#qr-paste-code')?.value.trim() || '';
        if (!val) {
          if (statusEl) statusEl.textContent = 'Paste a sync code or JSON first.';
          return;
        }
        void handleScannedText(val, statusEl);
      });
    }

    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    modeSelectHandle?.destroy();
    modeSelectHandle = null;
    stopCamera();
    releaseFocus?.();
    backdrop.remove();
    props.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  void refreshExportPayload()
    .then(() => render())
    .catch((err) => {
      showToast(err instanceof Error ? err.message : 'Failed to prepare QR sync payload.');
      render();
    });
  return close;
}
