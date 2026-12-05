import type { Card } from '../types';

const PASSCODE_SESSION_KEY = 'ja_repo_passcode_v1';

export function getSessionPasscode(): string | null {
  try {
    return sessionStorage.getItem(PASSCODE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function setSessionPasscode(code: string): void {
  try {
    sessionStorage.setItem(PASSCODE_SESSION_KEY, code);
  } catch {
    // ignore storage restriction
  }
}

export function clearSessionPasscode(): void {
  try {
    sessionStorage.removeItem(PASSCODE_SESSION_KEY);
  } catch {
    // ignore
  }
}

export async function verifyRepoPasscode(passcode: string): Promise<boolean> {
  const res = await fetch('/api/repo-cards', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-card-passcode': passcode,
    },
    body: JSON.stringify({ action: 'verify', passcode }),
  });
  if (res.status === 403) {
    return false;
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Passcode check failed (${res.status})`);
  }
  return true;
}

export async function tryFetchRepoCards(): Promise<Card[] | null> {
  try {
    const res = await fetch('/api/repo-cards', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { cards?: Card[] };
    return Array.isArray(data.cards) ? data.cards : [];
  } catch {
    return null;
  }
}

export async function fetchRepoCards(): Promise<Card[]> {
  return (await tryFetchRepoCards()) ?? [];
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function saveCardToRepoStorage(
  card: Card,
  pendingBlobs: Map<string, Blob>,
  passcode: string,
): Promise<Card> {
  const uploads: Array<{
    filename: string;
    mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
    width: number;
    height: number;
    base64: string;
  }> = [];

  for (const img of card.front.images) {
    const blob = pendingBlobs.get(img.assetId);
    if (blob) {
      uploads.push({
        filename: img.filename,
        mimeType: img.mimeType,
        width: img.width,
        height: img.height,
        base64: await blobToBase64(blob),
      });
    }
  }

  const res = await fetch('/api/repo-cards', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-card-passcode': passcode,
    },
    body: JSON.stringify({ passcode, card, uploads }),
  });

  if (res.status === 403) {
    clearSessionPasscode();
    throw new Error('Invalid passcode.');
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Failed writing card to repo storage (${res.status})`);
  }
  const data = (await res.json()) as { card?: Card };
  return data.card ?? card;
}

export async function deleteCardFromRepoStorage(cardId: string, passcode: string): Promise<void> {
  const res = await fetch('/api/repo-cards', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'x-card-passcode': passcode,
    },
    body: JSON.stringify({ passcode, cardId }),
  });
  if (res.status === 403) {
    clearSessionPasscode();
    throw new Error('Invalid passcode.');
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Failed deleting card from repo (${res.status})`);
  }
}
