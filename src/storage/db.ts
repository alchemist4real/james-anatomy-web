import { openDB, type IDBPDatabase } from 'idb';
import type { Card, TaxonomyData } from '../types';

const DB_NAME = 'JamesAnatomyDB';
const DB_VERSION = 1;

interface JamesDBSchema {
  cards: { key: string; value: Card };
  taxonomy: { key: string; value: TaxonomyData };
  image_blobs: { key: string; value: Blob };
  backups: { key: string; value: { id: string; createdAt: number; cards: Card[] } };
  meta: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<JamesDBSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<JamesDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<JamesDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('cards')) {
          db.createObjectStore('cards', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('taxonomy')) {
          db.createObjectStore('taxonomy');
        }
        if (!db.objectStoreNames.contains('image_blobs')) {
          db.createObjectStore('image_blobs');
        }
        if (!db.objectStoreNames.contains('backups')) {
          db.createObjectStore('backups', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllCardsFromDb(): Promise<Card[]> {
  const db = await getDb();
  return db.getAll('cards');
}

export async function saveCardToDb(card: Card): Promise<void> {
  try {
    const db = await getDb();
    await db.put('cards', card);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new Error('Kuota penyimpanan browser penuh (QuotaExceededError). Segera ekspor .apkg sebagai cadangan.');
    }
    throw err;
  }
}

export async function saveManyCardsToDb(cards: Card[]): Promise<void> {
  try {
    const db = await getDb();
    const tx = db.transaction('cards', 'readwrite');
    await Promise.all([...cards.map((c) => tx.store.put(c)), tx.done]);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new Error('Kuota penyimpanan browser penuh (QuotaExceededError). Segera ekspor .apkg sebagai cadangan.');
    }
    throw err;
  }
}

export async function deleteCardFromDb(cardId: string): Promise<void> {
  const db = await getDb();
  await db.delete('cards', cardId);
}

export async function saveImageBlob(assetId: string, blob: Blob): Promise<void> {
  try {
    const db = await getDb();
    await db.put('image_blobs', blob, assetId);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new Error('Kuota penyimpanan gambar penuh (QuotaExceededError). Hapus gambar tak terpakai atau ekspor .apkg.');
    }
    throw err;
  }
}

export async function getImageBlob(assetId: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get('image_blobs', assetId);
}

export async function deleteImageBlob(assetId: string): Promise<void> {
  const db = await getDb();
  await db.delete('image_blobs', assetId);
}

export async function saveTaxonomyToDb(taxonomy: TaxonomyData): Promise<void> {
  const db = await getDb();
  await db.put('taxonomy', taxonomy, 'main');
}

export async function getTaxonomyFromDb(): Promise<TaxonomyData | undefined> {
  const db = await getDb();
  return db.get('taxonomy', 'main');
}

export async function savePreResetBackup(cards: Card[]): Promise<void> {
  const db = await getDb();
  await db.put('backups', {
    id: 'pre_reset_backup',
    createdAt: Date.now(),
    cards: structuredClone(cards),
  });
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await getDb();
  return db.get('meta', key) as Promise<T | undefined>;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.put('meta', value, key);
}

/**
 * Compresses custom user-uploaded image via OffscreenCanvas (<= 1600px, WebP quality 0.82).
 */
export async function compressImageToWebP(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1600;
  let { width, height } = bitmap;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Gagal inisialisasi OffscreenCanvas');
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
    return { blob, width, height };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Gagal inisialisasi Canvas');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/webp', 0.82);
  });
  return { blob, width, height };
}
