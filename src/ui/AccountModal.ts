import type { DailyActivityRecord, UserAccountRecord } from '../types';
import { escapeHtml, showToast, trapFocus } from '../core/dom';
import {
  buildCredentialLoginUrl,
  decodeCredentialQr,
  encodeCredentialQr,
  formatStudyDuration,
  getLocalDateKey,
} from '../core/accountClient';
import { UI_ICONS } from './icons';

export interface AccountModalOptions {
  account: UserAccountRecord | null;
  syncState: 'offline' | 'syncing' | 'live';
  onCreateAccount: (username: string, adminPasscode?: string) => Promise<UserAccountRecord>;
  onLoginWithCode: (code: string) => Promise<UserAccountRecord>;
  onUpdateUsername: (username: string) => Promise<void>;
  onElevateAdmin: (passcode: string) => Promise<UserAccountRecord>;
  onLogout: () => void;
  onOpenQrProgressBackup: () => void;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}

function ensureAccountModalStyles(): void {
  if (document.getElementById('ja-account-modal-css')) return;
  const style = document.createElement('style');
  style.id = 'ja-account-modal-css';
  style.textContent = `
    .ja-acc-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 14px;
      border-radius: var(--radius-md);
      background: var(--cream);
      border: 1px solid var(--border);
      margin-bottom: 14px;
    }
    .ja-acc-ident {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1 1 200px;
    }
    .ja-acc-avatar {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: var(--crimson);
      color: var(--cream-bright);
      font-weight: 700;
      font-size: 15px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      text-transform: uppercase;
    }
    .ja-acc-name-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .ja-acc-name {
      font-size: 15px;
      font-weight: 700;
      color: var(--ink);
      word-break: break-word;
    }
    .ja-acc-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ja-sync-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 10px;
      border-radius: var(--radius-pill);
      font-size: 10.5px;
      font-weight: 700;
      border: 1px solid var(--border);
      background: var(--cream-bright);
      color: var(--ink-secondary);
      white-space: nowrap;
    }
    .ja-sync-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--ink-muted);
    }
    .ja-sync-pill.is-live {
      background: rgba(25, 105, 58, 0.11);
      color: #155A31;
      border-color: rgba(25, 105, 58, 0.25);
    }
    .ja-sync-pill.is-live .ja-sync-dot {
      background: #2A9D5C;
    }
    .ja-sync-pill.is-syncing {
      background: rgba(184, 107, 0, 0.12);
      color: #874E00;
      border-color: rgba(184, 107, 0, 0.28);
    }
    .ja-sync-pill.is-syncing .ja-sync-dot {
      background: #D98A1C;
    }
    .ja-acc-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 12px;
    }
    .ja-acc-card {
      padding: 14px;
      border-radius: var(--radius-md);
      background: var(--cream);
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .ja-acc-card-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink-muted);
      margin: 0;
    }
    .ja-code-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--cream-bright);
      border: 1px solid var(--border-crimson);
    }
    .ja-code-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.5px;
      font-weight: 700;
      color: var(--crimson);
      letter-spacing: 0.03em;
      word-break: break-all;
    }
    .ja-btn-sm {
      height: 30px !important;
      padding: 0 11px !important;
      font-size: 11.5px !important;
      flex-shrink: 0;
    }
    .ja-stat-pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .ja-stat-box {
      padding: 10px;
      border-radius: var(--radius-sm);
      background: var(--cream-bright);
      border: 1px solid var(--border);
    }
    .ja-stat-val {
      font-size: 17px;
      font-weight: 700;
      color: var(--crimson);
      line-height: 1.2;
    }
    .ja-stat-lbl {
      font-size: 10.5px;
      font-weight: 600;
      color: var(--ink-muted);
      margin-top: 2px;
    }
    .ja-bars-wrap {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
      align-items: end;
      height: 82px;
      padding: 10px 8px 6px;
      border-radius: var(--radius-sm);
      background: var(--cream-bright);
      border: 1px solid var(--border);
    }
    .ja-bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      height: 100%;
    }
    .ja-bar-track {
      width: 100%;
      max-width: 18px;
      flex: 1;
      display: flex;
      align-items: flex-end;
      border-radius: 999px;
      background: rgba(28, 10, 14, 0.06);
      overflow: hidden;
    }
    .ja-bar-fill {
      width: 100%;
      border-radius: 999px;
      background: rgba(180, 0, 35, 0.42);
      transition: height 240ms var(--ease-fashion);
    }
    .ja-bar-col.is-today .ja-bar-fill {
      background: var(--crimson);
    }
    .ja-bar-day {
      font-size: 9.5px;
      font-weight: 700;
      color: var(--ink-muted);
      line-height: 1;
    }
    .ja-bar-col.is-today .ja-bar-day {
      color: var(--crimson);
    }
    .ja-acc-inline-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ja-acc-inline-row input {
      flex: 1 1 160px;
      min-width: 0;
      border: 1px solid var(--border-strong);
      background: var(--cream-bright);
      color: var(--ink);
      border-radius: var(--radius-sm);
      padding: 8px 12px;
      font-size: 13px;
    }
    .ja-acc-error {
      padding: 9px 12px;
      border-radius: var(--radius-sm);
      background: rgba(180, 0, 35, 0.10);
      border: 1px solid var(--border-crimson);
      color: var(--crimson);
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 10px;
      word-break: break-word;
    }
    .ja-acc-footer {
      justify-content: space-between !important;
      align-items: center;
    }
    .ja-acc-footer-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    @media (max-width: 639px) {
      .ja-acc-grid {
        grid-template-columns: 1fr;
      }
      .ja-acc-footer {
        justify-content: flex-end !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getRecentSevenDays(todayKey: string): Array<{ key: string; shortDay: string; isToday: boolean }> {
  const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const base = new Date();
  const days: Array<{ key: string; shortDay: string; isToday: boolean }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
    const key = offset === 0 ? todayKey : toLocalDateKey(dt);
    days.push({
      key,
      shortDay: weekdays[dt.getDay()],
      isToday: offset === 0,
    });
  }
  return days;
}

const EMPTY_ACTIVITY: DailyActivityRecord = {
  studySeconds: 0,
  cardsReviewed: 0,
  masteredCount: 0,
  partialCount: 0,
  againCount: 0,
};

export function openAccountModal(opts: AccountModalOptions): () => void {
  ensureAccountModalStyles();

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const cardEl = document.createElement('div');
  cardEl.className = 'modal-card';
  cardEl.style.maxWidth = '640px';
  backdrop.appendChild(cardEl);
  document.body.appendChild(backdrop);

  let currentAccount: UserAccountRecord | null = opts.account;
  let activeTab: 'create' | 'login' = 'create';
  let useAdminPasscode = false;
  let draftUsername = '';
  let draftAdminPasscode = '';
  let draftLoginCode = '';
  let errorMsg = '';
  let isBusy = false;
  let isRenaming = false;
  let draftRename = '';
  let showScanner = false;

  let mediaStream: MediaStream | null = null;
  let scanRaf: number | null = null;
  let isScanning = false;
  let releaseFocus: (() => void) | null = null;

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

  const renderDeviceLinkQr = async () => {
    if (!currentAccount) return;
    const canvas = cardEl.querySelector<HTMLCanvasElement>('#acc-link-qr-canvas');
    if (!canvas) return;
    try {
      const QRCode = await import('qrcode');
      const payload = encodeCredentialQr(currentAccount.credentialCode);
      await QRCode.toCanvas(canvas, payload, {
        width: 176,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#1C0A0E',
          light: '#FFFDF7',
        },
      });
    } catch {
      // QR preview fails silently if canvas detached
    }
  };

  const handleLoginAttempt = async (rawCode: string, statusEl?: HTMLElement | null) => {
    if (isBusy) return;
    const trimmed = rawCode.trim();
    if (!trimmed) {
      errorMsg = 'Enter or scan a credential code first.';
      render();
      return;
    }
    const decoded = decodeCredentialQr(trimmed);
    const codeToUse = decoded || trimmed.toUpperCase();

    isBusy = true;
    errorMsg = '';
    if (statusEl) statusEl.textContent = 'Signing in...';
    render();
    try {
      const acc = await opts.onLoginWithCode(codeToUse);
      stopCamera();
      currentAccount = acc;
      isBusy = false;
      showToast(`Signed in as ${acc.username}.`);
      render();
    } catch (err) {
      isBusy = false;
      errorMsg = err instanceof Error ? err.message : 'Invalid or unreachable credential code.';
      render();
    }
  };

  const handleQrFound = async (rawText: string, statusEl: HTMLElement | null) => {
    const code = decodeCredentialQr(rawText);
    if (!code) {
      if (statusEl) statusEl.textContent = 'Not a valid credential QR code.';
      return;
    }
    stopCamera();
    draftLoginCode = code;
    await handleLoginAttempt(code, statusEl);
  };

  const startCameraScan = async () => {
    stopCamera();
    const video = cardEl.querySelector<HTMLVideoElement>('#acc-qr-video');
    const statusEl = cardEl.querySelector<HTMLElement>('#acc-scan-status');
    const startBtn = cardEl.querySelector<HTMLButtonElement>('#acc-btn-start-scan');
    const stopBtn = cardEl.querySelector<HTMLButtonElement>('#acc-btn-stop-scan');
    if (!video) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      if (statusEl) statusEl.textContent = 'Camera unavailable. Upload a QR screenshot or paste code.';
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
      if (statusEl) statusEl.textContent = 'Point camera at credential QR...';

      const [{ default: jsQR }] = await Promise.all([import('jsqr')]);
      const BD = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;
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
            await handleQrFound(found, statusEl);
            if (!isScanning) return;
          }
        }
        scanRaf = requestAnimationFrame((t) => void tick(t));
      };

      scanRaf = requestAnimationFrame((t) => void tick(t));
    } catch {
      if (statusEl) {
        statusEl.textContent = 'Camera denied. Upload QR image or paste code above.';
      }
      stopCamera();
    }
  };

  const renderLoggedOut = (): string => `
    <div class="modal-header">
      <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.user}<span>Account &amp; Live Sync</span></h2>
      <button type="button" class="modal-close" id="acc-close">Close</button>
    </div>
    <div class="modal-body">
      <div class="qr-tabs" role="tablist">
        <button type="button" class="qr-tab ${activeTab === 'create' ? 'active' : ''}" id="acc-tab-create">Generate Credential</button>
        <button type="button" class="qr-tab ${activeTab === 'login' ? 'active' : ''}" id="acc-tab-login">Login (Code / Scan QR)</button>
      </div>

      ${errorMsg ? `<div class="ja-acc-error" role="alert">${escapeHtml(errorMsg)}</div>` : ''}

      ${
        activeTab === 'create'
          ? `<form id="acc-create-form" class="form-grid">
              <div class="form-field">
                <label for="acc-create-username">Username</label>
                <input id="acc-create-username" type="text" value="${escapeHtml(draftUsername)}" placeholder="e.g. Dr. Nadia" maxlength="40" autocomplete="nickname" />
              </div>

              <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;color:var(--ink);cursor:pointer;">
                <input type="checkbox" id="acc-admin-toggle" ${useAdminPasscode ? 'checked' : ''} style="width:auto;" />
                <span>I have Admin Passcode</span>
              </label>

              ${
                useAdminPasscode
                  ? `<div class="form-field">
                      <label for="acc-create-passcode">Admin Passcode</label>
                      <input id="acc-create-passcode" type="password" value="${escapeHtml(draftAdminPasscode)}" placeholder="Enter admin passcode..." autocomplete="current-password" />
                    </div>`
                  : ''
              }

              <div style="padding:11px 13px;border-radius:var(--radius-sm);background:var(--cream);border:1px solid var(--border);font-size:12px;color:var(--ink-secondary);">
                Creates a unique <code>JSA-XXXX-XXXX-XXXX</code> code and links a live QR to sync Leitner progress and private cards across devices.
              </div>

              <div>
                <button type="submit" class="btn btn-primary" id="acc-create-btn" ${isBusy ? 'disabled' : ''}>
                  ${isBusy ? 'Creating Account...' : 'Create Account'}
                </button>
              </div>
            </form>`
          : `<div class="form-grid">
              <form id="acc-login-form" class="form-field">
                <label for="acc-login-code">Credential Code or Login Link</label>
                <div class="ja-acc-inline-row">
                  <input id="acc-login-code" type="text" value="${escapeHtml(draftLoginCode)}" placeholder="JSA-XXXX-XXXX-XXXX or JACRED1:..." autocomplete="off" />
                  <button type="submit" class="btn btn-primary" id="acc-login-btn" ${isBusy ? 'disabled' : ''}>
                    ${isBusy ? 'Signing in...' : 'Login'}
                  </button>
                </div>
              </form>

              <div class="qr-stage">
                ${
                  showScanner
                    ? `<div class="scanner-box">
                        <video id="acc-qr-video" playsinline muted></video>
                        <div class="scanner-reticle"></div>
                      </div>`
                    : ''
                }
                <div id="acc-scan-status" style="font-size:12px;font-weight:600;color:var(--crimson);">
                  ${showScanner ? 'Ready to scan credential QR.' : 'Scan QR from another logged-in device or upload a screenshot.'}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
                  <button type="button" class="btn btn-primary ${isScanning ? 'hidden' : ''}" id="acc-btn-start-scan" ${isBusy ? 'disabled' : ''}>
                    ${UI_ICONS.camera}<span>${showScanner ? 'Start Camera' : 'Scan QR'}</span>
                  </button>
                  <button type="button" class="btn ${isScanning ? '' : 'hidden'}" id="acc-btn-stop-scan">Stop Camera</button>
                  <label class="btn" style="cursor:pointer;">
                    <span>Upload QR Image</span>
                    <input type="file" id="acc-qr-file" accept="image/*" style="display:none;" />
                  </label>
                </div>
              </div>
            </div>`
      }
    </div>
    <div class="modal-footer ja-acc-footer">
      <button type="button" class="btn" id="acc-open-qr-backup">${UI_ICONS.qr}<span>Offline QR Backup</span></button>
      <button type="button" class="btn" id="acc-footer-close">Close</button>
    </div>
  `;

  const renderLoggedIn = (acc: UserAccountRecord): string => {
    const todayKey = getLocalDateKey();
    const todayRec = acc.dailyActivity[todayKey] ?? EMPTY_ACTIVITY;
    const recentDays = getRecentSevenDays(todayKey);
    const maxVal = Math.max(
      1,
      ...recentDays.map((d) => {
        const rec = acc.dailyActivity[d.key] ?? EMPTY_ACTIVITY;
        return rec.studySeconds > 0 ? rec.studySeconds : rec.cardsReviewed * 45;
      }),
    );

    const syncLabel =
      opts.syncState === 'live'
        ? 'Synced Live'
        : opts.syncState === 'syncing'
          ? 'Syncing...'
          : 'Offline';

    return `
      <div class="modal-header">
        <h2 style="display:inline-flex;align-items:center;gap:8px;">${UI_ICONS.user}<span>My Account</span></h2>
        <button type="button" class="modal-close" id="acc-close">Close</button>
      </div>
      <div class="modal-body">
        ${errorMsg ? `<div class="ja-acc-error" role="alert">${escapeHtml(errorMsg)}</div>` : ''}

        <div class="ja-acc-banner">
          <div class="ja-acc-ident">
            <div class="ja-acc-avatar">${escapeHtml((acc.username || 'U').slice(0, 1))}</div>
            <div style="min-width:0;flex:1;">
              ${
                isRenaming
                  ? `<form id="acc-rename-form" class="ja-acc-inline-row">
                      <input id="acc-rename-input" type="text" value="${escapeHtml(draftRename)}" maxlength="40" />
                      <button type="submit" class="btn btn-primary ja-btn-sm" ${isBusy ? 'disabled' : ''}>Save</button>
                      <button type="button" class="btn ja-btn-sm" id="acc-rename-cancel">Cancel</button>
                    </form>`
                  : `<div class="ja-acc-name-row">
                      <span class="ja-acc-name">${escapeHtml(acc.username)}</span>
                      <button type="button" class="btn ja-btn-sm" id="acc-rename-btn" title="Rename">
                        ${UI_ICONS.edit}<span>Rename</span>
                      </button>
                    </div>`
              }
            </div>
          </div>

          <div class="ja-acc-badges">
            <span class="badge ${acc.role === 'admin' ? 'badge-crimson' : 'badge-muted'}" style="gap:4px;">
              ${acc.role === 'admin' ? UI_ICONS.shield : UI_ICONS.user}
              <span>${acc.role === 'admin' ? 'Admin' : 'Student'}</span>
            </span>
            <span class="ja-sync-pill is-${opts.syncState}">
              <span class="ja-sync-dot"></span>
              <span>${syncLabel}</span>
            </span>
          </div>
        </div>

        <div class="ja-acc-grid">
          <div class="ja-acc-card">
            <h3 class="ja-acc-card-title">Link Another Device</h3>
            <div class="ja-code-row">
              <code class="ja-code-chip tabular" id="acc-cred-code">${escapeHtml(acc.credentialCode)}</code>
              <button type="button" class="btn ja-btn-sm" id="acc-copy-code">Copy</button>
            </div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:8px;">
              <div class="qr-canvas-wrap" style="padding:8px;">
                <canvas id="acc-link-qr-canvas"></canvas>
              </div>
              <button type="button" class="btn ja-btn-sm" id="acc-copy-link" style="width:100%;">
                ${UI_ICONS.qr}<span>Copy Instant Login Link</span>
              </button>
            </div>
          </div>

          <div class="ja-acc-card">
            <h3 class="ja-acc-card-title">Today &amp; 7-Day Activity</h3>
            <div class="ja-stat-pair">
              <div class="ja-stat-box">
                <div class="ja-stat-val tabular">${escapeHtml(formatStudyDuration(todayRec.studySeconds))}</div>
                <div class="ja-stat-lbl">Study Today</div>
              </div>
              <div class="ja-stat-box">
                <div class="ja-stat-val tabular">${todayRec.cardsReviewed}</div>
                <div class="ja-stat-lbl">Reviews Today</div>
              </div>
            </div>

            <div class="ja-bars-wrap" aria-label="7 day study activity">
              ${recentDays
                .map((d) => {
                  const rec = acc.dailyActivity[d.key] ?? EMPTY_ACTIVITY;
                  const val = rec.studySeconds > 0 ? rec.studySeconds : rec.cardsReviewed * 45;
                  const pct = val > 0 ? Math.max(12, Math.round((val / maxVal) * 100)) : 6;
                  const tip = `${d.key}: ${formatStudyDuration(rec.studySeconds)} · ${rec.cardsReviewed} rev`;
                  return `
                    <div class="ja-bar-col ${d.isToday ? 'is-today' : ''}" title="${escapeHtml(tip)}">
                      <div class="ja-bar-track">
                        <div class="ja-bar-fill" style="height:${pct}%;"></div>
                      </div>
                      <span class="ja-bar-day">${d.shortDay}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>

            <div style="font-size:11px;color:var(--ink-muted);display:flex;justify-content:space-between;gap:6px;">
              <span>Private cards: <strong class="tabular">${acc.privateCards.length}</strong></span>
              <span>Mastered today: <strong class="tabular">${todayRec.masteredCount}</strong></span>
            </div>
          </div>
        </div>

        ${
          acc.role !== 'admin'
            ? `<div class="ja-acc-card" style="gap:8px;">
                <h3 class="ja-acc-card-title" style="display:inline-flex;align-items:center;gap:5px;">
                  ${UI_ICONS.lock}<span>Upgrade to Admin</span>
                </h3>
                <form id="acc-elevate-form" class="ja-acc-inline-row">
                  <input id="acc-elevate-passcode" type="password" placeholder="Enter admin passcode..." autocomplete="current-password" />
                  <button type="submit" class="btn btn-primary ja-btn-sm" id="acc-elevate-btn" ${isBusy ? 'disabled' : ''}>
                    ${isBusy ? 'Verifying...' : 'Unlock Admin'}
                  </button>
                </form>
              </div>`
            : ''
        }
      </div>
      <div class="modal-footer ja-acc-footer">
        <div class="ja-acc-footer-group">
          <button type="button" class="btn" id="acc-open-qr-backup">${UI_ICONS.qr}<span>Offline QR Backup</span></button>
          <button type="button" class="btn" id="acc-logout-btn">Logout</button>
        </div>
        <button type="button" class="btn btn-primary" id="acc-footer-close">Done</button>
      </div>
    `;
  };

  const render = () => {
    cardEl.innerHTML = currentAccount ? renderLoggedIn(currentAccount) : renderLoggedOut();

    cardEl.querySelector('#acc-close')?.addEventListener('click', close);
    cardEl.querySelector('#acc-footer-close')?.addEventListener('click', close);
    cardEl.querySelector('#acc-open-qr-backup')?.addEventListener('click', () => {
      close();
      opts.onOpenQrProgressBackup();
    });

    if (!currentAccount) {
      const userInp = cardEl.querySelector<HTMLInputElement>('#acc-create-username');
      const passInp = cardEl.querySelector<HTMLInputElement>('#acc-create-passcode');
      const loginInp = cardEl.querySelector<HTMLInputElement>('#acc-login-code');

      userInp?.addEventListener('input', () => {
        draftUsername = userInp.value;
      });
      passInp?.addEventListener('input', () => {
        draftAdminPasscode = passInp.value;
      });
      loginInp?.addEventListener('input', () => {
        draftLoginCode = loginInp.value;
      });

      cardEl.querySelector('#acc-tab-create')?.addEventListener('click', () => {
        stopCamera();
        showScanner = false;
        errorMsg = '';
        activeTab = 'create';
        render();
      });

      cardEl.querySelector('#acc-tab-login')?.addEventListener('click', () => {
        errorMsg = '';
        activeTab = 'login';
        render();
      });

      cardEl.querySelector<HTMLInputElement>('#acc-admin-toggle')?.addEventListener('change', (ev) => {
        useAdminPasscode = (ev.target as HTMLInputElement).checked;
        render();
      });

      cardEl.querySelector<HTMLFormElement>('#acc-create-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (isBusy) return;
        const username = (userInp?.value ?? draftUsername).trim();
        const passcode = useAdminPasscode ? (passInp?.value ?? draftAdminPasscode).trim() : undefined;
        if (username.length < 2) {
          errorMsg = 'Username must be at least 2 characters.';
          render();
          return;
        }
        if (useAdminPasscode && !passcode) {
          errorMsg = 'Enter the admin passcode or uncheck Admin mode.';
          render();
          return;
        }
        isBusy = true;
        errorMsg = '';
        render();
        try {
          const created = await opts.onCreateAccount(username, passcode);
          currentAccount = created;
          isBusy = false;
          showToast(`Welcome, ${created.username}!`);
          render();
        } catch (err) {
          isBusy = false;
          errorMsg = err instanceof Error ? err.message : 'Failed to create account.';
          render();
        }
      });

      cardEl.querySelector<HTMLFormElement>('#acc-login-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const val = loginInp?.value ?? draftLoginCode;
        void handleLoginAttempt(val);
      });

      cardEl.querySelector('#acc-btn-start-scan')?.addEventListener('click', () => {
        if (!showScanner) {
          showScanner = true;
          render();
        }
        void startCameraScan();
      });

      cardEl.querySelector('#acc-btn-stop-scan')?.addEventListener('click', () => {
        stopCamera();
        cardEl.querySelector('#acc-btn-start-scan')?.classList.remove('hidden');
        cardEl.querySelector('#acc-btn-stop-scan')?.classList.add('hidden');
        const st = cardEl.querySelector<HTMLElement>('#acc-scan-status');
        if (st) st.textContent = 'Camera stopped.';
      });

      cardEl.querySelector<HTMLInputElement>('#acc-qr-file')?.addEventListener('change', async (ev) => {
        const file = (ev.target as HTMLInputElement).files?.[0];
        if (!file) return;
        const st = cardEl.querySelector<HTMLElement>('#acc-scan-status');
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
            if (st) st.textContent = 'No QR code detected in image.';
            return;
          }
          await handleQrFound(decoded.data, st);
        } catch (err) {
          if (st) st.textContent = err instanceof Error ? err.message : 'Failed to read QR image.';
        }
      });
    } else {
      const acc = currentAccount;

      cardEl.querySelector('#acc-rename-btn')?.addEventListener('click', () => {
        isRenaming = true;
        draftRename = acc.username;
        errorMsg = '';
        render();
        cardEl.querySelector<HTMLInputElement>('#acc-rename-input')?.focus();
      });

      cardEl.querySelector('#acc-rename-cancel')?.addEventListener('click', () => {
        isRenaming = false;
        render();
      });

      cardEl.querySelector<HTMLFormElement>('#acc-rename-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (isBusy) return;
        const nextName =
          cardEl.querySelector<HTMLInputElement>('#acc-rename-input')?.value.trim() ?? '';
        if (nextName.length < 2) {
          errorMsg = 'Username must be at least 2 characters.';
          render();
          return;
        }
        isBusy = true;
        errorMsg = '';
        render();
        try {
          await opts.onUpdateUsername(nextName);
          currentAccount = { ...acc, username: nextName };
          isRenaming = false;
          isBusy = false;
          showToast('Username updated.');
          render();
        } catch (err) {
          isBusy = false;
          errorMsg = err instanceof Error ? err.message : 'Failed to update username.';
          render();
        }
      });

      cardEl.querySelector('#acc-copy-code')?.addEventListener('click', async () => {
        await navigator.clipboard.writeText(acc.credentialCode);
        showToast('Credential code copied.');
      });

      cardEl.querySelector('#acc-copy-link')?.addEventListener('click', async () => {
        const link = buildCredentialLoginUrl(acc.credentialCode);
        await navigator.clipboard.writeText(link);
        showToast('Instant login link copied.');
      });

      cardEl.querySelector<HTMLFormElement>('#acc-elevate-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (isBusy) return;
        const pass =
          cardEl.querySelector<HTMLInputElement>('#acc-elevate-passcode')?.value.trim() ?? '';
        if (!pass) {
          errorMsg = 'Enter admin passcode.';
          render();
          return;
        }
        isBusy = true;
        errorMsg = '';
        render();
        try {
          const elevated = await opts.onElevateAdmin(pass);
          currentAccount = elevated;
          isBusy = false;
          showToast('Upgraded to Admin.');
          render();
        } catch (err) {
          isBusy = false;
          errorMsg = err instanceof Error ? err.message : 'Invalid admin passcode.';
          render();
        }
      });

      cardEl.querySelector('#acc-logout-btn')?.addEventListener('click', () => {
        opts.onLogout();
        close();
      });

      void renderDeviceLinkQr();
    }

    releaseFocus?.();
    releaseFocus = trapFocus(cardEl);
  };

  const close = () => {
    stopCamera();
    releaseFocus?.();
    backdrop.remove();
    opts.onClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  render();
  return close;
}
