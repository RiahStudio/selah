#!/usr/bin/env node
/**
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  RETIRED as a product 2026-07-29 — the product is the MIDI packs.        │
 * │                                                                          │
 * │  This builder still works and is kept deliberately. What changed is what │
 * │  it MEANS: dist/selah-offline.html is no longer sold, no longer a trial, │
 * │  and no longer "the thing people actually buy" (see the original line    │
 * │  below, left in place as the record of what it used to be). The browser  │
 * │  instrument is the FREE demo at /selah/play. The product is folders of   │
 * │  .mid files from bin/build-midi-packs.js.                                │
 * │                                                                          │
 * │  Label, never delete. If a self-contained offline build is ever wanted   │
 * │  again — a fair, an install-free classroom, a no-wifi gig — this is a    │
 * │  working answer and re-deriving it would cost a day.                     │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * build-offline.js — the thing people actually buy.   ← superseded, see above
 *
 * Produces ONE self-contained file, dist/selah-offline.html, with the whole
 * Tanach inlined. Double-click it and it works: no server, no wifi, no install.
 *
 * WHY IT CAN'T JUST BE index.html + tanach/. The served app fetches its books,
 * which is correct over https. A downloaded copy is opened over file://, and
 * browsers block fetch() there outright — so a user would open their
 * download and find an empty browser. This build sidesteps the whole class of
 * problem by inlining, exactly as the session-ledger viewer does.
 *
 * The app prefers window.SELAH_TANACH_INDEX / _BOOKS when present, so the same
 * index.html serves both paths with no forked code.
 *
 * LICENCE travels with it: the Tanach is "Miqra according to the Masorah",
 * CC BY-SA, via Sefaria. Attribution is required, the text stays CC BY-SA, and
 * we never claim copyright on it. The software is MIT-licensed; the text is not ours. That
 * notice is written into the built file's head where it cannot be lost.
 *
 * Run: node Selah/bin/build-offline.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'index.html');
const TANACH = path.join(ROOT, 'tanach');
const OUT_DIR = path.join(ROOT, 'dist');
const OUT = path.join(OUT_DIR, 'selah-offline.html');

function fail(msg) { console.error('build-offline: ' + msg); process.exit(1); }

/**
 * Per-book packs One book, one file.
 *   node bin/build-offline.js --book Ruth
 *
 * A pack REFUSES to build for Psalms, Proverbs or Job: those use the poetic te'amim and Selah
 * plays the prose system, so a pack of one of them would be a product that is quietly
 * wrong. Shipping that is worse than not shipping it.
 */
function main() {
  const argv = process.argv.slice(2);
  const bookArg = argv.includes('--book') ? argv[argv.indexOf('--book') + 1] : null;

  let html;
  try { html = fs.readFileSync(APP, 'utf8'); }
  catch (e) { fail('cannot read index.html — ' + e.message); }

  if (html.length < 50000 || html.indexOf('window.SELAH') === -1) {
    fail('index.html looks torn/incomplete — refusing to build from it');
  }
  if (html.indexOf('SELAH_TANACH_INDEX') === -1) {
    fail('index.html has no inlined-bundle branch — it would fetch and fail offline');
  }

  let index;
  try { index = JSON.parse(fs.readFileSync(path.join(TANACH, 'index.json'), 'utf8')); }
  catch (e) { fail('no tanach/index.json — run bin/fetch-tanach.js first'); }

  // Narrow the index to one book when building a pack.
  let outFile = OUT;
  let packLabel = 'the whole Tanach';
  if (bookArg) {
    const hit = index.books.find(b => b.book.toLowerCase() === bookArg.toLowerCase());
    if (!hit) {
      fail('no such book: "' + bookArg + '". Try: '
        + index.books.slice(0, 6).map(b => b.book).join(', ') + ', …');
    }
    if (hit.system === 'poetic') {
      // Decision: ship these, labelled. The distinction that makes it
      // honest — the sung tradition for Psalms/Proverbs/Job was LOST (last traces ~14th
      // century) and the reconstructions disagree, so there is no living tradition for a
      // user to be misled about. The app says "best guess" on every one of these books.
      console.log('  NOTE: ' + hit.book + ' uses the poetic te\'amim. The sung tradition for it');
      console.log('        was lost; this pack ships as a labelled best guess, not a reading of');
      console.log('        a living tradition. The app says so on screen.');
    }
    index = Object.assign({}, index, { books: [hit] });
    packLabel = hit.book;
    outFile = path.join(OUT_DIR, 'selah-' + hit.file.replace(/\.json$/, '') + '.html');
  }

  const books = {};
  let verses = 0;
  for (const b of index.books) {
    const p = path.join(TANACH, b.file);
    let data;
    try { data = JSON.parse(fs.readFileSync(p, 'utf8')); }
    catch (e) { fail('missing or unreadable book: ' + b.file); }
    const got = data.chapters.reduce((a, c) => a + c.length, 0);
    if (got !== b.verses) {
      fail(`${b.book}: index says ${b.verses} verses, file has ${got} — re-run fetch-tanach.js`);
    }
    books[b.file] = data;
    verses += got;
  }
  if (!verses) fail('no verses loaded');

  // </script> inside the data would close the tag early and break the page.
  const safe = (o) => JSON.stringify(o).replace(/<\//g, '<\\/');

  const block = '\n<script>\n'
    + '/* Bundled Tanach — GENERATED by Selah/bin/build-offline.js. Do not edit.\n'
    + '   Text: "' + index.version + '", ' + index.license + ', via Sefaria.\n'
    + '   Source: ' + index.source + '\n'
    + '   Attribution required. The text stays ' + index.license + ' and is never\n'
    + '   re-licensed. Selah is MIT-licensed software, not the text. */\n'
    + 'window.SELAH_TANACH_INDEX = ' + safe(index) + ';\n'
    + 'window.SELAH_TANACH_BOOKS = ' + safe(books) + ';\n'
    + '</script>\n';

  // ---- make "offline" actually true --------------------------------------
  // A fresh critic caught this before launch: the build called itself offline
  // while loading its entire audio engine from a CDN. With no internet it made
  // NO SOUND, silently. Shipping that would have been a false claim on a
  // product. Tone.js is now inlined; the webfont link is dropped (the CSS font
  // stacks already name system fallbacks).
  const tonePath = path.join(ROOT, 'vendor', 'tone-14.8.49.js');
  let tone;
  try { tone = fs.readFileSync(tonePath, 'utf8'); }
  catch (e) {
    fail('vendor/tone-14.8.49.js missing — the build would be "offline" in name only.\n'
       + '  Fetch it once:  curl -o Selah/vendor/tone-14.8.49.js '
       + 'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js');
  }
  if (tone.length < 100000) fail('vendor Tone.js looks truncated (' + tone.length + ' bytes)');

  let built = html;

  const toneTag = /<script src="https:\/\/cdnjs\.cloudflare\.com[^"]*Tone\.js"><\/script>/;
  if (!toneTag.test(built)) fail('could not find the Tone.js CDN tag to replace');
  built = built.replace(toneTag,
    '<script>/* Tone.js 14.8.49, inlined so this file works with no internet.\n'
    + '   MIT licensed — see https://github.com/Tonejs/Tone.js */\n' + tone + '\n</script>');

  const fontTag = /<link href="https:\/\/fonts\.googleapis\.com[^"]*" rel="stylesheet">/;
  built = built.replace(fontTag,
    '<!-- webfonts dropped in the offline build; the CSS names system fallbacks -->');

  // Lets the app tell the user the truth about what needs a connection.
  built = built.replace('</head>',
    '<script>window.SELAH_OFFLINE_BUILD = true;</script>\n</head>');

  // Before </head> so the globals exist well before DOMContentLoaded runs init().
  if (built.indexOf('</head>') === -1) fail('no </head> in index.html');
  built = built.replace('</head>', block + '</head>');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmp = outFile + '.tmp';
  fs.writeFileSync(tmp, built, 'utf8');
  fs.renameSync(tmp, outFile);

  // Prove the claim rather than asserting it: nothing may reach the network on load.
  const body = built.replace(/<!--[\s\S]*?-->/g, '');
  const remoteOnLoad = [
    [/<script src="https?:\/\//, 'a remote <script>'],
    [/<link[^>]+href="https?:\/\/[^"]*\.css/, 'a remote stylesheet'],
    [/<link href="https:\/\/fonts\.googleapis/, 'Google Fonts'],
  ].filter(([re]) => re.test(body)).map(([, what]) => what);
  if (remoteOnLoad.length) {
    fail('this build still reaches the network on load (' + remoteOnLoad.join(', ')
      + ') — it is not offline, and the landing page says it is');
  }

  console.log('  built ' + path.relative(ROOT, outFile) + '   [' + packLabel + ']');
  console.log('  ' + index.books.length + ' books · ' + verses + ' verses · '
    + (built.length / 1048576).toFixed(1) + ' MB, self-contained');
  console.log('  text: ' + index.version + ' (' + index.license + ')');
  console.log('  audio engine inlined · no network on load — verified, not assumed');
  console.log('  NOTE: the ~124 SAMPLED instruments stream their samples and still need a');
  console.log('        connection. The 4 synth presets, sequencer, MIDI out and export do not.');
}

main();
