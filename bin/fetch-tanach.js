#!/usr/bin/env node
/**
 * fetch-tanach.js — pull the whole Tanach with cantillation into Selah/tanach/.
 *
 * WHY THIS EXISTS. Until 2026-07-28 Selah fetched each verse from Sefaria live, and the user
 * typed references by hand. That is fine for a personal rig and wrong for a product: an offline
 * instrument that needs wifi to load a verse is a website, typing "Genesis 1:1-5" is a developer
 * interface where producers expect a browser, and someone else's API is a single point of failure
 * for everyone who uses it.
 *
 * SOURCE AND LICENCE — load-bearing, do not change without reading:
 *   "Miqra according to the Masorah" (MAM), CC BY-SA, via Sefaria, from Hebrew Wikisource.
 *   Verified against the live API 2026-07-28.
 *   Conditions are NOT optional: attribute it, leave the text under CC BY-SA, never claim
 *   copyright on it. The software is MIT-licensed; the text belongs to everyone. The licence string is
 *   written into every file this script produces so it cannot get separated from the text.
 *
 * SCOPE. Tanach only — 24 books. Te'amim are a Hebrew Bible notation. The Aramaic passages in
 * Daniel and Ezra sit inside the Tanach and carry them, so they come along; there are no
 * cantillation marks in the Greek New Testament, so there would be nothing to play.
 *
 * Run: node Selah/bin/fetch-tanach.js  [--only "Genesis"]  [--out <dir>]
 * Re-runnable and idempotent. Existing files are overwritten only on a good fetch.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const OUT_DEFAULT = path.join(__dirname, '..', 'tanach');
const VERSION = 'Miqra according to the Masorah';
const LICENSE = 'CC-BY-SA';
const SOURCE = 'https://he.wikisource.org/wiki/Miqra_according_to_the_Masorah';
const VIA = 'https://www.sefaria.org/';

/**
 * THE TWO CANTILLATION SYSTEMS — the thing that makes this list more than a table of contents.
 *
 * Psalms, Proverbs and Job (the Sifrei Emet / אמ״ת) use a **completely different** te'amim system
 * from the rest of the Tanach. Same Unicode block, different grammar and different melodies: a
 * mark that is a connector in prose can be a pause in poetry. Selah's motif table implements the
 * PROSE system, so those three books do not error — they play the wrong tune, silently, which is
 * worse. Every book is tagged so the app can refuse to pretend.
 *
 * Do not "fix" this by mapping the poetic marks onto the prose motifs. Getting it right is a
 * scholarship job, not a code job.
 */
const POETIC = new Set(['Psalms', 'Proverbs', 'Job']);

/** The 24 books, in the traditional order, with the section they belong to. */
const BOOKS = [
  ['Genesis', 'בראשית', 'Torah'], ['Exodus', 'שמות', 'Torah'], ['Leviticus', 'ויקרא', 'Torah'],
  ['Numbers', 'במדבר', 'Torah'], ['Deuteronomy', 'דברים', 'Torah'],
  ['Joshua', 'יהושע', 'Prophets'], ['Judges', 'שופטים', 'Prophets'],
  ['I Samuel', 'שמואל א', 'Prophets'], ['II Samuel', 'שמואל ב', 'Prophets'],
  ['I Kings', 'מלכים א', 'Prophets'], ['II Kings', 'מלכים ב', 'Prophets'],
  ['Isaiah', 'ישעיהו', 'Prophets'], ['Jeremiah', 'ירמיהו', 'Prophets'],
  ['Ezekiel', 'יחזקאל', 'Prophets'], ['Hosea', 'הושע', 'Prophets'], ['Joel', 'יואל', 'Prophets'],
  ['Amos', 'עמוס', 'Prophets'], ['Obadiah', 'עובדיה', 'Prophets'], ['Jonah', 'יונה', 'Prophets'],
  ['Micah', 'מיכה', 'Prophets'], ['Nahum', 'נחום', 'Prophets'], ['Habakkuk', 'חבקוק', 'Prophets'],
  ['Zephaniah', 'צפניה', 'Prophets'], ['Haggai', 'חגי', 'Prophets'],
  ['Zechariah', 'זכריה', 'Prophets'], ['Malachi', 'מלאכי', 'Prophets'],
  ['Psalms', 'תהילים', 'Writings'], ['Proverbs', 'משלי', 'Writings'], ['Job', 'איוב', 'Writings'],
  ['Song of Songs', 'שיר השירים', 'Writings'], ['Ruth', 'רות', 'Writings'],
  ['Lamentations', 'איכה', 'Writings'], ['Ecclesiastes', 'קהלת', 'Writings'],
  ['Esther', 'אסתר', 'Writings'], ['Daniel', 'דניאל', 'Writings'], ['Ezra', 'עזרא', 'Writings'],
  ['Nehemiah', 'נחמיה', 'Writings'],
  ['I Chronicles', 'דברי הימים א', 'Writings'], ['II Chronicles', 'דברי הימים ב', 'Writings'],
];

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Sefaria returns display HTML. Strip it; keep every Hebrew codepoint including the te'amim. */
function clean(s) {
  if (typeof s !== 'string') return '';
  return s
    .replace(/<[^>]*>/g, '')      // <big>, <small>, footnote spans
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Flatten Sefaria's nested text (chapters -> verses), tolerating either depth. */
function toChapters(text) {
  if (!Array.isArray(text)) return [];
  if (text.length && Array.isArray(text[0])) {
    return text.map((ch) => (Array.isArray(ch) ? ch.map(clean).filter(Boolean) : []));
  }
  return [text.map(clean).filter(Boolean)];   // single-chapter book
}

/**
 * PLACEHOLDER VERSES, and why the fallback exists.
 *
 * A handful of verses are present in some Masoretic manuscripts and absent from others. Joshua
 * 21:36-37 is the classic case. MAM follows the Aleppo tradition, which omits them, and is honest
 * about it — it prints an em dash "—" rather than silently closing the gap.
 *
 * That is good scholarship and useless to us: a dash has no cantillation, so those verses produced
 * no music and got skipped. "Tanach with Ta'amei Hamikra" (PUBLIC DOMAIN) does carry them, fully
 * accented. So: when the primary text is a placeholder, fall back to that edition for that verse
 * only, and record which verses came from where so the provenance is never lost.
 */
const FALLBACK_VERSION = "Tanach with Ta'amei Hamikra";
const FALLBACK_LICENSE = 'Public Domain';
const PLACEHOLDER = /^[\s—–-]*$/;

async function fetchVerseFallback(ref) {
  const url = 'https://www.sefaria.org/api/v3/texts/' + encodeURIComponent(ref)
            + '?version=hebrew|' + encodeURIComponent(FALLBACK_VERSION);
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) return null;
  const data = await res.json();
  const v = (data.versions || [])[0];
  if (!v) return null;
  const t = Array.isArray(v.text) ? v.text[0] : v.text;
  const cleaned = clean(t);
  return PLACEHOLDER.test(cleaned) ? null : cleaned;
}

async function fetchBook(name) {
  const url = 'https://www.sefaria.org/api/v3/texts/' + encodeURIComponent(name)
            + '?version=hebrew|' + encodeURIComponent(VERSION);
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  const v = (data.versions || [])[0];
  if (!v) throw new Error('no version returned');
  if (v.versionTitle !== VERSION) throw new Error('got "' + v.versionTitle + '" not "' + VERSION + '"');
  if (v.license !== LICENSE) throw new Error('licence changed: "' + v.license + '" — STOP and re-read');
  const chapters = toChapters(v.text);
  if (!chapters.length || !chapters[0].length) throw new Error('empty text');

  // Patch any placeholder verse from the public-domain edition that carries it.
  const patched = [];
  for (let ci = 0; ci < chapters.length; ci++) {
    for (let vi = 0; vi < chapters[ci].length; vi++) {
      if (!PLACEHOLDER.test(chapters[ci][vi])) continue;
      const ref = `${name} ${ci + 1}:${vi + 1}`;
      const text = await fetchVerseFallback(ref);
      if (text) {
        chapters[ci][vi] = text;
        patched.push(`${ci + 1}:${vi + 1}`);
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return { chapters, patched };
}

const TEAMIM = /[֑-֮]/;

async function main() {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : OUT_DEFAULT;
  const list = only ? BOOKS.filter((b) => b[0] === only) : BOOKS;
  if (!list.length) { console.error('no such book: ' + only); process.exit(1); }

  fs.mkdirSync(outDir, { recursive: true });
  const index = [];
  let failed = 0, totalVerses = 0, totalBytes = 0;

  for (const [name, he, section] of list) {
    process.stdout.write('  ' + name.padEnd(16));
    try {
      const { chapters, patched } = await fetchBook(name);
      const verses = chapters.reduce((a, c) => a + c.length, 0);

      // A book with no cantillation marks means we pulled the wrong version.
      const sample = chapters[0][0] || '';
      if (!TEAMIM.test(sample)) throw new Error('no te\'amim in first verse — wrong version?');

      const file = slug(name) + '.json';
      const payload = {
        book: name, he, section,
        system: POETIC.has(name) ? 'poetic' : 'prose',
        version: VERSION, license: LICENSE, source: SOURCE, via: VIA,
        patchedVerses: patched.length ? patched : undefined,
        patchedFrom: patched.length ? { version: FALLBACK_VERSION, license: FALLBACK_LICENSE } : undefined,
        chapters,
      };
      const json = JSON.stringify(payload);
      fs.writeFileSync(path.join(outDir, file), json, 'utf8');

      index.push({
        book: name, he, section, file,
        system: POETIC.has(name) ? 'poetic' : 'prose',
        chapters: chapters.length, verses,
        patchedVerses: patched.length ? patched : undefined,
      });
      totalVerses += verses; totalBytes += json.length;
      console.log('ok  ' + String(chapters.length).padStart(3) + ' ch  '
        + String(verses).padStart(5) + ' vv  ' + Math.round(json.length / 1024) + 'kb'
        + (patched.length ? '   [patched ' + patched.join(', ') + ' from the PD edition]' : ''));
    } catch (e) {
      console.log('FAILED — ' + e.message);
      failed++;
    }
    await new Promise((r) => setTimeout(r, 350));   // be a good citizen
  }

  if (!only) {
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({
      generated: new Date().toISOString().slice(0, 10),
      version: VERSION, license: LICENSE, source: SOURCE, via: VIA,
      note: 'Tanach only — te\'amim are a Hebrew Bible notation. Attribution required; the text '
          + 'stays CC BY-SA and is never re-licensed. The software is MIT-licensed; the text is not ours.',
      books: index,
    }, null, 1), 'utf8');
  }

  console.log('');
  console.log('  ' + index.length + '/' + list.length + ' books · ' + totalVerses
    + ' verses · ' + (totalBytes / 1048576).toFixed(1) + ' MB');
  if (failed) { console.log('  ' + failed + ' FAILED — index not trustworthy, re-run'); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
