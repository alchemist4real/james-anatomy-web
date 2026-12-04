import type { Card, TaxonomyData } from '../types';
import { buildCardBackHtml, buildCardFrontHtml, getCardDeckName } from './apkgExporter';
import { fetchImageBlob } from '../core/assetResolver';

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
    const tags = sanitizeTsvCell([...c.tags, statusTag].join(' '));
    const deck = sanitizeTsvCell(getCardDeckName(c, taxonomy, deckPrefix));
    lines.push(`${front}\t${back}\t${tags}\t${deck}`);
  }

  return lines.join('\n');
}

export async function buildMediaZip(
  cards: Card[],
  onProgress: (msg: string) => void,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const seen = new Set<string>();
  let count = 0;

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (i % 10 === 0) onProgress(`Fetching media ${i + 1} / ${cards.length}...`);
    for (const img of c.front.images) {
      if (seen.has(img.filename)) continue;
      seen.add(img.filename);
      const blob = await fetchImageBlob(img);
      zip.file(img.filename, await blob.arrayBuffer());
      count++;
    }
  }
  if (count === 0) {
    throw new Error('Selected cards have no media files.');
  }
  onProgress(`Compressing ${count} media files...`);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
