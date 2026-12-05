import type { Card, CardImageRef, MountConfig } from '../types';
import { getImageBlob } from '../storage/db';

const MAX_LRU_URLS = 30;
const FETCH_TIMEOUT_MS = 25000;
const MAX_FETCH_RETRIES = 2;
const objectUrlCache = new Map<string, string>();
let mountConfig: MountConfig | null = null;

function isDataUrl(value?: string): value is string {
  return typeof value === 'string' && value.startsWith('data:');
}

function isDirectUrl(value?: string): value is string {
  return (
    typeof value === 'string' &&
    (value.startsWith('data:') ||
      value.startsWith('blob:') ||
      value.startsWith('/api/') ||
      /^https?:\/\//i.test(value))
  );
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid data URL for image asset.');
  }
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeType = header.split(';')[0] || 'application/octet-stream';
  if (/;base64/i.test(header)) {
    const clean = payload.replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }
  return new Blob([decodeURIComponent(payload)], { type: mimeType });
}

function appendQueryParam(url: string, key: string, value: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  init: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Image fetch timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function setMountConfig(cfg: MountConfig): void {
  mountConfig = cfg;
}

export function getMountConfig(): MountConfig | null {
  return mountConfig;
}

function getLocalUrl(img: CardImageRef): string {
  if (img.staticPath) return img.staticPath;
  const localBase = mountConfig?.localBasePath || '/assets/plates/';
  return `${localBase.replace(/\/+$/, '')}/${encodeURIComponent(img.filename)}`;
}

function getCdnUrl(img: CardImageRef): string | null {
  if (!mountConfig) return null;
  const mountId = img.mountId || mountConfig.fileToMount?.[img.filename];
  if (!mountId) return null;
  const cdn = mountConfig.mounts[mountId]?.cdnBaseUrl;
  if (!cdn) return null;
  return `${cdn.replace(/\/+$/, '')}/${encodeURIComponent(img.filename)}`;
}

function toGitHubRawUrl(cdnUrl: string | null): string | null {
  if (!cdnUrl) return null;
  const m = /^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/.exec(cdnUrl);
  if (!m) return null;
  return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
}

/**
 * Resolves primary plate URL (env override > mounted-cdn > local static path).
 */
export function resolveStaticPlateUrl(img: CardImageRef): string {
  if (isDirectUrl(img.staticPath)) {
    return img.staticPath;
  }

  const filename = img.filename;
  const envBase = import.meta.env?.VITE_PLATES_BASE_URL;
  if (envBase) {
    return `${envBase.replace(/\/+$/, '')}/${encodeURIComponent(filename)}`;
  }

  if (mountConfig && mountConfig.mode === 'mounted-cdn') {
    const cdn = getCdnUrl(img);
    if (cdn) return cdn;
  }

  return getLocalUrl(img);
}

/**
 * Bidirectional fallback URL: if mounted-cdn failed, try local; if local failed, try CDN.
 */
export function resolveMountFallbackUrl(img: CardImageRef): string | null {
  if (mountConfig?.mode === 'mounted-cdn') {
    return getLocalUrl(img);
  }
  return getCdnUrl(img);
}

function touchLru(assetId: string, url: string): string {
  if (objectUrlCache.has(assetId)) {
    objectUrlCache.delete(assetId);
  }
  objectUrlCache.set(assetId, url);
  if (objectUrlCache.size > MAX_LRU_URLS) {
    const oldestKey = objectUrlCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = objectUrlCache.get(oldestKey);
      objectUrlCache.delete(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
    }
  }
  return url;
}

export function revokeCachedUrl(assetId: string): void {
  const existing = objectUrlCache.get(assetId);
  if (existing) {
    URL.revokeObjectURL(existing);
    objectUrlCache.delete(assetId);
  }
}

export async function resolveCardImageSrc(img: CardImageRef): Promise<string> {
  if (isDataUrl(img.staticPath)) {
    return img.staticPath;
  }
  if (img.storageType === 'blob') {
    const cached = objectUrlCache.get(img.assetId);
    if (cached) {
      return touchLru(img.assetId, cached);
    }
    const blob = await getImageBlob(img.assetId);
    if (!blob) {
      if (img.staticPath) {
        return resolveStaticPlateUrl(img);
      }
      throw new Error(`Image blob not found in IndexedDB: ${img.assetId}`);
    }
    const url = URL.createObjectURL(blob);
    return touchLru(img.assetId, url);
  }
  return resolveStaticPlateUrl(img);
}

async function fetchValidImageBlob(url: string, init: RequestInit = {}): Promise<Blob> {
  const res = await fetchWithTimeout(url, FETCH_TIMEOUT_MS, init);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) {
    throw new Error(`Invalid image content-type (${ct}) for ${url}`);
  }
  const blob = await res.blob();
  if (blob.size === 0) {
    throw new Error(`Empty image blob returned from ${url}`);
  }
  return blob;
}

/**
 * Fetch image binary Blob for Anki .apkg/.tsv media export with 12s timeout & 2 retries.
 */
export async function fetchImageBlob(img: CardImageRef): Promise<Blob> {
  if (isDataUrl(img.staticPath)) {
    return dataUrlToBlob(img.staticPath);
  }

  if (img.storageType === 'blob') {
    const blob = await getImageBlob(img.assetId);
    if (blob) return blob;
    if (!img.staticPath) {
      throw new Error(`Missing blob ${img.assetId}`);
    }
  }

  const primary = resolveStaticPlateUrl(img);
  if (isDataUrl(primary)) {
    return dataUrlToBlob(primary);
  }

  const fallback = resolveMountFallbackUrl(img);
  const rawMirror = toGitHubRawUrl(getCdnUrl(img));
  const hasFallback = Boolean(fallback && fallback !== primary);
  const primaryIsHttp = /^https?:\/\//i.test(primary);

  const candidates: Array<{ url: string; init: RequestInit }> = [
    { url: primary, init: primaryIsHttp ? { mode: 'cors' } : {} },
  ];

  if (primaryIsHttp) {
    // Bypass potentially poisoned opaque SW cache entries or failover to GitHub Raw mirror / local static fallback
    candidates.push({
      url: rawMirror ?? appendQueryParam(primary, 'ja_dl', '1'),
      init: { mode: 'cors', cache: 'no-store' },
    });
    candidates.push({
      url: hasFallback ? fallback! : appendQueryParam(primary, 'ja_dl', '2'),
      init: { cache: 'no-store' },
    });
  } else {
    candidates.push({
      url: hasFallback ? fallback! : primary,
      init: hasFallback && /^https?:\/\//i.test(fallback!) ? { mode: 'cors', cache: 'no-store' } : { cache: 'no-store' },
    });
    candidates.push({
      url: rawMirror ?? (hasFallback && /^https?:\/\//i.test(fallback!) ? appendQueryParam(fallback!, 'ja_dl', '1') : primary),
      init: { cache: 'no-store' },
    });
  }

  let lastError: unknown = null;
  const maxAttempts = MAX_FETCH_RETRIES + 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const target = candidates[Math.min(attempt, candidates.length - 1)];
    if (attempt > 0) {
      await sleep(180 * attempt);
    }
    try {
      return await fetchValidImageBlob(target.url, target.init);
    } catch (err) {
      lastError = err;
    }
  }

  const detail = lastError instanceof Error ? lastError.message : 'network error';
  throw new Error(`Failed to fetch image asset ${img.filename}: ${detail}`);
}

/**
 * Concurrently prefetches unique images across cards without letting single missing plates crash export.
 */
export async function prefetchImagesConcurrent(
  cards: Card[],
  onProgress?: (msg: string) => void,
  concurrency = 12,
): Promise<{ blobs: Map<string, Blob>; failedCount: number }> {
  const uniqueImages = new Map<string, CardImageRef>();
  for (const card of cards) {
    for (const img of card.front?.images ?? []) {
      if (img.filename && !uniqueImages.has(img.filename)) {
        uniqueImages.set(img.filename, img);
      }
    }
  }

  const entries = Array.from(uniqueImages.entries());
  const total = entries.length;
  const blobs = new Map<string, Blob>();
  let failedCount = 0;

  if (total === 0) {
    return { blobs, failedCount: 0 };
  }

  let cursor = 0;
  let completed = 0;
  const workerCount = Math.max(1, Math.min(concurrency, total));
  onProgress?.(`Fetching media 0 / ${total}...`);

  const runWorker = async (): Promise<void> => {
    while (cursor < total) {
      const idx = cursor++;
      const [filename, img] = entries[idx];
      try {
        const blob = await fetchImageBlob(img);
        blobs.set(filename, blob);
      } catch {
        failedCount++;
      } finally {
        completed++;
        onProgress?.(`Fetching media ${completed} / ${total}...`);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return { blobs, failedCount };
}

const prefetchedUrls = new Set<string>();

/**
 * Prefetch images for the next 2 cards in the queue.
 */
export function prefetchUpcomingCards(cards: Card[]): void {
  for (const card of cards.slice(0, 2)) {
    for (const img of card.front.images) {
      if (img.storageType === 'static_path') {
        const url = resolveStaticPlateUrl(img);
        if (!prefetchedUrls.has(url)) {
          prefetchedUrls.add(url);
          const link = new Image();
          link.decoding = 'async';
          link.src = url;
        }
      } else {
        void resolveCardImageSrc(img).catch(() => {});
      }
    }
  }
}
