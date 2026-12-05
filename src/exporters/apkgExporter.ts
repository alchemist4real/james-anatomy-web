import type { Card, TaxonomyData } from '../types';
import { escapeHtml } from '../core/dom';
import { prefetchImagesConcurrent } from '../core/assetResolver';

const MODEL_ID = 1764800123456;

function hashStrToInt(input: string, mod = 2147000000): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % mod) + 1000;
}

async function computeAnkiChecksum(plainText: string): Promise<number> {
  const normalized = plainText.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-1', data);
    const bytes = new Uint8Array(digest);
    const hex = Array.from(bytes.slice(0, 4))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return parseInt(hex, 16);
  }
  return hashStrToInt(normalized, 0x7fffffff);
}

export function buildCardBackHtml(card: Card): string {
  const labels = (card.back.labelAnswers ?? [])
    .map(
      (l) =>
        `<li><span class="badge">${escapeHtml(l.key)}</span> <strong>${escapeHtml(l.ta2LatinDisplay)}</strong> <span class="sub">(${escapeHtml(l.sourceTextEn)})</span></li>`,
    )
    .join('');

  const attrs =
    card.back.structuredAttributes && Object.keys(card.back.structuredAttributes).length > 0
      ? `<div class="block"><h4>Attributes</h4>${Object.entries(card.back.structuredAttributes)
          .map(([k, v]) => `<div><b>${escapeHtml(k)}:</b> ${escapeHtml(v)}</div>`)
          .join('')}</div>`
      : '';

  const comment = card.back.commentBlock
    ? `<div class="block"><h4>Comment</h4><div>${escapeHtml(card.back.commentBlock)}</div></div>`
    : '';
  const clinical = card.back.clinicalBlock
    ? `<div class="block"><h4>Clinical</h4><div>${escapeHtml(card.back.clinicalBlock)}</div></div>`
    : '';

  return `<div class="ja-back"><h2>${escapeHtml(card.back.titleTa2Converted)}</h2><div class="en-sub">${escapeHtml(card.back.titleSourceEn)}</div><ol class="ja-list">${labels}</ol>${attrs}${comment}${clinical}</div>`;
}

export function buildCardFrontHtml(card: Card): string {
  const images = card.front.images ?? [];
  if (images.length > 0) {
    return images.map((im) => `<img src="${escapeHtml(im.filename)}">`).join('<br>');
  }
  return `<div class="ja-prompt">${escapeHtml(card.front.textPrompt || card.back.titleTa2Converted)}</div>`;
}

export function getCardDeckName(
  card: Card,
  taxonomy: TaxonomyData,
  deckPrefix?: string,
): string {
  if (deckPrefix) {
    return deckPrefix;
  }
  const sec = taxonomy.topography.find((t) => t.id === card.topographyNodeId)?.title ?? 'General';
  return `James's Anatomy::${sec}`;
}

export async function exportApkg(
  cards: Card[],
  taxonomy: TaxonomyData,
  onProgress: (msg: string) => void,
  deckPrefix?: string,
): Promise<Blob> {
  if (cards.length === 0) {
    throw new Error('No cards selected for export.');
  }
  onProgress('Loading SQLite WASM & JSZip...');
  const [{ default: initSqlJs }, { default: JSZip }] = await Promise.all([
    import('sql.js'),
    import('jszip'),
  ]);

  const baseUrl = import.meta.env?.BASE_URL || '/';
  const wasmUrl = `${baseUrl.replace(/\/+$/, '')}/wasm/sql-wasm.wasm`;
  const [SQL, mediaPrefetch] = await Promise.all([
    initSqlJs({ locateFile: () => wasmUrl }),
    prefetchImagesConcurrent(cards, onProgress, 12),
  ]);

  const db = new SQL.Database();
  const nowDate = new Date();
  nowDate.setHours(0, 0, 0, 0);
  const crtSec = Math.floor(nowDate.getTime() / 1000);
  const nowSec = Math.floor(Date.now() / 1000);
  const nowMs = Date.now();

  db.run(`
    CREATE TABLE col (
      id integer primary key,
      crt integer not null,
      mod integer not null,
      scm integer not null,
      ver integer not null,
      dty integer not null,
      usn integer not null,
      ls integer not null,
      conf text not null,
      models text not null,
      decks text not null,
      dconf text not null,
      tags text not null
    );
    CREATE TABLE notes (
      id integer primary key,
      guid text not null,
      mid integer not null,
      mod integer not null,
      usn integer not null,
      tags text not null,
      flds text not null,
      sfld integer not null,
      csum integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE cards (
      id integer primary key,
      nid integer not null,
      did integer not null,
      ord integer not null,
      mod integer not null,
      usn integer not null,
      type integer not null,
      queue integer not null,
      due integer not null,
      ivl integer not null,
      factor integer not null,
      reps integer not null,
      lapses integer not null,
      left integer not null,
      odue integer not null,
      odid integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE revlog (
      id integer primary key,
      cid integer not null,
      usn integer not null,
      ease integer not null,
      ivl integer not null,
      lastIvl integer not null,
      factor integer not null,
      time integer not null,
      type integer not null
    );
    CREATE TABLE graves (
      usn integer not null,
      oid integer not null,
      type integer not null
    );
    CREATE INDEX ix_notes_usn on notes (usn);
    CREATE INDEX ix_cards_usn on cards (usn);
    CREATE INDEX ix_revlog_usn on revlog (usn);
    CREATE INDEX ix_cards_nid on cards (nid);
    CREATE INDEX ix_cards_sched on cards (did, queue, due);
    CREATE INDEX ix_revlog_cid on revlog (cid);
    CREATE INDEX ix_notes_csum on notes (csum);
  `);

  const decks: Record<string, unknown> = {
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: 0,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: '',
      dyn: 0,
      conf: 1,
      extendNew: 10,
      extendRev: 50,
    },
  };

  const deckIdMap = new Map<string, number>();
  for (const c of cards) {
    const dName = getCardDeckName(c, taxonomy, deckPrefix);
    if (!deckIdMap.has(dName)) {
      const did = hashStrToInt(dName);
      deckIdMap.set(dName, did);
      decks[String(did)] = {
        id: did,
        mod: nowSec,
        name: dName,
        usn: 0,
        lrnToday: [0, 0],
        revToday: [0, 0],
        newToday: [0, 0],
        timeToday: [0, 0],
        collapsed: false,
        browserCollapsed: false,
        desc: "JAMES'S ANATOMY FLASH CARD (Netter 4th Ed x TA2 2019 x Dafstruk FK Unsoed)",
        dyn: 0,
        conf: 1,
        extendNew: 10,
        extendRev: 50,
      };
    }
  }

  const models = {
    [String(MODEL_ID)]: {
      id: MODEL_ID,
      name: 'James Anatomy TA2',
      type: 0,
      mod: nowSec,
      usn: 0,
      sortf: 1,
      did: 1,
      tmpls: [
        {
          name: 'TA2 Plate Card',
          ord: 0,
          qfmt: '<div class="ja-front">{{Front}}</div>',
          afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
          bqfmt: '',
          bafmt: '',
          did: null,
          bfont: '',
          bsize: 0,
        },
      ],
      flds: [
        { name: 'Front', ord: 0, sticky: false, rtl: false, font: 'Helvetica', size: 18, media: [] },
        { name: 'Back', ord: 1, sticky: false, rtl: false, font: 'Helvetica', size: 16, media: [] },
      ],
      css: `
        .card { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; background: #FCF0D6; color: #1C0A0E; text-align: left; padding: 14px; }
        .ja-front { text-align: center; }
        .ja-front img { max-width: 100%; height: auto; border: 1px solid rgba(180,0,35,0.25); }
        h2 { color: #B40023; margin: 0 0 4px; font-size: 19px; }
        .en-sub { color: #7A545C; font-size: 13px; margin-bottom: 10px; }
        .ja-list { list-style: none; padding: 0; margin: 0; }
        .ja-list li { padding: 4px 0; border-bottom: 1px solid rgba(180,0,35,0.18); font-size: 15px; }
        .badge { display: inline-block; min-width: 22px; text-align: center; background: #B40023; color: #FCF0D6; font-weight: 700; font-size: 12px; padding: 1px 5px; border-radius: 999px; margin-right: 6px; }
        .sub { color: #7A545C; font-size: 12px; }
        .block { margin-top: 10px; padding: 8px 10px; background: #FFFDF7; border-left: 3px solid #B40023; font-size: 13px; }
        .block h4 { margin: 0 0 4px; color: #B40023; font-size: 11px; text-transform: uppercase; }
      `,
      latexPre: '',
      latexPost: '',
      latexsvg: false,
      req: [[0, 'any', [0]]],
    },
  };

  const dconf = {
    '1': {
      id: 1,
      mod: 0,
      name: 'Default',
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
      rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
      lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
    },
  };

  const conf = {
    activeDecks: [1],
    curDeck: 1,
    newSpread: 0,
    collapseTime: 1200,
    timeLim: 0,
    estTimes: true,
    dueCounts: true,
    curModel: MODEL_ID,
    nextPos: 1,
    sortType: 'noteFld',
    sortBackwards: false,
    addToCur: true,
  };

  db.run(
    'INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, "{}")',
    [crtSec, nowSec, nowMs, JSON.stringify(conf), JSON.stringify(models), JSON.stringify(decks), JSON.stringify(dconf)],
  );

  const insertNote = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, "")');
  const insertCard = db.prepare('INSERT INTO cards VALUES (?, ?, ?, 0, ?, 0, 0, 0, ?, 0, 2500, ?, ?, 0, 0, 0, 0, "")');

  const zip = new JSZip();
  const mediaMap: Record<string, string> = {};
  const addedFilenames = new Map<string, string>();
  let mediaIdx = 0;

  let sqliteBytes: Uint8Array;
  try {
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (i % 15 === 0 || i === cards.length - 1) {
        onProgress(`Packing card ${i + 1} / ${cards.length}...`);
      }
      if (i > 0 && i % 40 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }

      const frontHtml = buildCardFrontHtml(c);
      const backHtml = buildCardBackHtml(c);
      const flds = `${frontHtml}\x1f${backHtml}`;
      const sfld = c.back.titleTa2Converted;
      const csum = await computeAnkiChecksum(sfld);
      const nid = nowMs + i * 2;
      const cid = nid + 1;
      const did = deckIdMap.get(getCardDeckName(c, taxonomy, deckPrefix)) ?? 1;
      const statusTag = c.leitner.box === 3 ? 'status::mastered' : c.leitner.box === 2 ? 'status::partial' : 'status::unseen';
      const tagsStr = ` ${[...(c.tags ?? []), statusTag].join(' ')} `;

      insertNote.run([nid, `JA-${c.id}`, MODEL_ID, nowSec, tagsStr, flds, sfld, csum]);
      insertCard.run([cid, nid, did, nowSec, i + 1, c.leitner.totalReviews, c.leitner.lapses]);

      for (const img of c.front.images ?? []) {
        if (!img.filename || addedFilenames.has(img.filename)) continue;
        const blob = mediaPrefetch.blobs.get(img.filename);
        if (!blob) continue;
        const buf = await blob.arrayBuffer();
        const key = String(mediaIdx++);
        mediaMap[key] = img.filename;
        addedFilenames.set(img.filename, key);
        zip.file(key, buf, { compression: 'STORE' });
      }
    }

    insertNote.free();
    insertCard.free();

    onProgress(
      mediaPrefetch.failedCount > 0
        ? `Generating .apkg archive (${mediaPrefetch.failedCount} missing media skipped)...`
        : 'Generating .apkg archive...',
    );
    sqliteBytes = db.export();
  } finally {
    db.close();
  }

  if (!sqliteBytes || sqliteBytes.byteLength === 0) {
    throw new Error('Generated SQLite collection.anki2 database is empty.');
  }

  zip.file('collection.anki2', sqliteBytes, { compression: 'DEFLATE' });
  zip.file('media', JSON.stringify(mediaMap), { compression: 'DEFLATE' });

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
