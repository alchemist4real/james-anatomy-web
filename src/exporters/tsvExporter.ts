import type { Card, TaxonomyData } from '../types';
import { buildCardBackHtml, buildCardFrontHtml, getCardDeckName } from './apkgExporter';
import { prefetchImagesConcurrent } from '../core/assetResolver';

function sanitizeTsvCell(raw: string): string {
  const cleaned = raw.replace(/\r\n|\r|\n/g, '<br>').replace(/\t/g, '    ');
  if (/[",\n\r\t]/.test(cleaned)) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

export function buildTsvContent(
  cards: Card[],
  taxonomy: TaxonomyData,
  deckPrefix?: string,
): string {
  if (cards.length === 0) {
    throw new Error('No cards selected for export.');
  }

  const lines = [
    '#separator:tab',
    '#html:true',
    '#columns:Front\tBack\tTags\tDeck',
    '#tags column:3',
    '#deck column:4',
  ];

  for (const c of cards) {
    const front = sanitizeTsvCell(buildCardFrontHtml(c));
    const back = sanitizeTsvCell(buildCardBackHtml(c));
    const statusTag =
      c.leitner.box === 3 ? 'status::mastered' : c.leitner.box === 2 ? 'status::partial' : 'status::unseen';
    const tags = sanitizeTsvCell([...(c.tags ?? []), statusTag].join(' '));
    const deck = sanitizeTsvCell(getCardDeckName(c, taxonomy, deckPrefix));
    lines.push(`${front}\t${back}\t${tags}\t${deck}`);
  }

  return lines.join('\n');
}

export async function buildMediaZip(
  cards: Card[],
  onProgress: (msg: string) => void,
): Promise<Blob> {
  if (cards.length === 0) {
    throw new Error('No cards selected for export.');
  }

  const uniqueFilenames = new Set<string>();
  for (const c of cards) {
    for (const img of c.front.images ?? []) {
      if (img.filename) uniqueFilenames.add(img.filename);
    }
  }
  if (uniqueFilenames.size === 0) {
    throw new Error('Selected cards have no media files.');
  }

  onProgress('Loading JSZip & fetching media...');
  const [{ default: JSZip }, { blobs, failedCount }] = await Promise.all([
    import('jszip'),
    prefetchImagesConcurrent(cards, onProgress, 8),
  ]);

  if (blobs.size === 0) {
    throw new Error('Failed to fetch any media files for selected cards.');
  }

  const zip = new JSZip();
  let count = 0;
  for (const [filename, blob] of blobs.entries()) {
    zip.file(filename, await blob.arrayBuffer(), { compression: 'STORE' });
    count++;
    if (count % 40 === 0) {
      onProgress(`Packing media ${count} / ${blobs.size}...`);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  onProgress(
    failedCount > 0
      ? `Compressing ${count} media files (${failedCount} skipped)...`
      : `Compressing ${count} media files...`,
  );
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
