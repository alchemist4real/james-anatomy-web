import type { Card, CardImageRef, MountConfig } from '../types';
import { getImageBlob } from '../storage/db';

const MAX_LRU_URLS = 30;
const objectUrlCache = new Map<string, string>();
let mountConfig: MountConfig | null = null;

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

/**
 * Resolves primary plate URL (env override > mounted-cdn > local static path).
 */
export function resolveStaticPlateUrl(img: CardImageRef): string {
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
  if (img.storageType === 'blob') {
    const cached = objectUrlCache.get(img.assetId);
    if (cached) {
      return touchLru(img.assetId, cached);
    }
    const blob = await getImageBlob(img.assetId);
    if (!blob) {
      throw new Error(`Blob gambar tidak ditemukan di IndexedDB: ${img.assetId}`);
    }
    const url = URL.createObjectURL(blob);
    return touchLru(img.assetId, url);
  }
  return resolveStaticPlateUrl(img);
}

/**
 * Fetch image binary Blob for Anki .apkg/.tsv media export.
 */
export async function fetchImageBlob(img: CardImageRef): Promise<Blob> {
  if (img.storageType === 'blob') {
    const blob = await getImageBlob(img.assetId);
    if (!blob) throw new Error(`Missing blob ${img.assetId}`);
    return blob;
  }
  const primary = resolveStaticPlateUrl(img);
  let res = await fetch(primary);
  if (!res.ok) {
    const fb = resolveMountFallbackUrl(img);
    if (fb && fb !== primary) {
      res = await fetch(fb);
    }
  }
  if (!res.ok) {
    throw new Error(`Gagal memuat aset gambar ${img.filename} (${res.status})`);
  }
  return res.blob();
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
