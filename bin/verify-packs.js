#!/usr/bin/env node
/**
 * verify-packs.js — read-only pre-sale check on the built MIDI packs.
 *
 * Route A packaging turns Selah into files a stranger downloads and opens in a DAW we will never
 * see. `build-midi-packs.js` self-checks as it writes; this re-checks the artifacts that are
 * actually on disk, so a half-finished or stale build can't quietly reach a user. It writes
 * nothing and touches no zip.
 *
 *   node bin/verify-packs.js            # every book
 *   node bin/verify-packs.js --book Ruth
 *   node bin/verify-packs.js --quick    # sample 25 files per book instead of all of them
 *
 * What it asserts, per file:
 *   - a real Standard MIDI File header: "MThd", 6-byte header chunk, format 0, 1 track, 480 TPQ
 *   - one "MTrk" chunk whose declared length matches the bytes that follow it exactly
 *   - ends with the End-of-Track meta event (FF 2F 00)
 *   - carries a tempo meta event (FF 51) and a track-name meta event (FF 03)
 *   - contains NO program change (0xC0-0xCF). "No instrument" is the design promise — the sound
 *     is the user's choice — so this is a claim, not a preference, and it gets tested.
 *   - contains at least one note-on, i.e. the verse is not silent
 * And per book: the file count matches the verse count in tanach/index.json.
 *
 * Exit 0 = every claim held. Exit 1 = something a user would have found.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIDI = path.join(ROOT, 'dist', 'midi');
const TPQ = 480;                 // must match build-midi-packs.js and index.html

const argv = process.argv.slice(2);
const only = argv.includes('--book') ? argv[argv.indexOf('--book') + 1] : null;
const quick = argv.includes('--quick');
const SAMPLE = 25;

const problems = [];
function bad(file, msg) { problems.push(`${file}: ${msg}`); }

/** Parse one .mid far enough to prove the claims above. Returns a summary or throws. */
function inspect(buf, label) {
  if (buf.length < 22) return bad(label, 'too short to be a MIDI file');
  if (buf.toString('ascii', 0, 4) !== 'MThd') return bad(label, 'missing MThd header');
  if (buf.readUInt32BE(4) !== 6) return bad(label, 'header chunk is not 6 bytes');

  const format = buf.readUInt16BE(8);
  const ntracks = buf.readUInt16BE(10);
  const division = buf.readUInt16BE(12);
  if (format !== 0) return bad(label, `format ${format}, expected 0`);
  if (ntracks !== 1) return bad(label, `${ntracks} tracks, expected 1`);
  if (division !== TPQ) return bad(label, `division ${division}, expected ${TPQ}`);

  if (buf.toString('ascii', 14, 18) !== 'MTrk') return bad(label, 'missing MTrk chunk');
  const trackLen = buf.readUInt32BE(18);
  if (18 + 4 + trackLen !== buf.length) {
    return bad(label, `MTrk declares ${trackLen} bytes but ${buf.length - 22} follow`);
  }

  // Walk the event stream. Anything unparseable is a real defect, not a tolerated quirk.
  let p = 22;
  const end = buf.length;
  let running = 0, noteOns = 0, sawTempo = false, sawName = false, sawEOT = false, programs = 0;

  const vlq = () => {
    let v = 0, b;
    do {
      if (p >= end) throw new Error('truncated variable-length quantity');
      b = buf[p++];
      v = (v << 7) | (b & 0x7f);
    } while (b & 0x80);
    return v;
  };

  try {
    while (p < end) {
      vlq();                                     // delta time
      let status = buf[p];
      if (status & 0x80) { p++; running = status; } else { status = running; }
      if (!status) throw new Error('event with no status byte and no running status');

      if (status === 0xff) {                     // meta
        const type = buf[p++];
        const len = vlq();
        if (type === 0x51) sawTempo = true;
        if (type === 0x03) sawName = true;
        if (type === 0x2f) { sawEOT = true; if (p + len !== end) throw new Error('data after end-of-track'); }
        p += len;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vlq();
      } else {
        const hi = status & 0xf0;
        if (hi === 0xc0 || hi === 0xd0) { programs += hi === 0xc0 ? 1 : 0; p += 1; }
        else {
          if (hi === 0x90 && buf[p + 1] > 0) noteOns++;
          p += 2;
        }
      }
    }
  } catch (e) {
    return bad(label, `unparseable event stream — ${e.message}`);
  }

  if (!sawEOT) bad(label, 'no end-of-track meta event');
  if (!sawTempo) bad(label, 'no tempo meta event');
  if (!sawName) bad(label, 'no track-name meta event');
  if (programs) bad(label, `${programs} program-change event(s) — the packs must ship with NO instrument`);
  if (!noteOns) bad(label, 'no notes — silent verse');
  return { noteOns };
}

function main() {
  if (!fs.existsSync(MIDI)) {
    console.error('verify-packs: dist/midi does not exist — run bin/build-midi-packs.js first.');
    process.exit(1);
  }
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'tanach', 'index.json'), 'utf8'));
  const books = index.books.filter(b => !only || b.book === only);
  if (!books.length) { console.error(`verify-packs: no book named "${only}".`); process.exit(1); }

  let checkedFiles = 0, totalFiles = 0, totalNotes = 0;
  const missingBooks = [];

  for (const b of books) {
    const dir = path.join(MIDI, b.book.replace(/\s+/g, '-'));
    if (!fs.existsSync(dir)) { missingBooks.push(b.book); continue; }

    const files = fs.readdirSync(dir).filter(f => f.endsWith('.mid')).sort();
    totalFiles += files.length;
    if (files.length !== b.verses) {
      problems.push(`${b.book}: ${files.length} .mid files but tanach/index.json says ${b.verses} verses`);
    }
    for (const doc of ['README.md', 'LICENSE.md']) {
      if (!fs.existsSync(path.join(dir, doc))) problems.push(`${b.book}: missing ${doc} — users get a folder with no explanation`);
    }

    const pick = quick && files.length > SAMPLE
      ? Array.from({ length: SAMPLE }, (_, i) => files[Math.floor(i * files.length / SAMPLE)])
      : files;

    for (const f of pick) {
      const r = inspect(fs.readFileSync(path.join(dir, f)), `${b.book}/${f}`);
      checkedFiles++;
      if (r) totalNotes += r.noteOns;
    }
    process.stdout.write(`  ${b.book.padEnd(16)} ${String(files.length).padStart(5)} files\r`);
  }

  if (missingBooks.length) problems.push(`missing book folders: ${missingBooks.join(', ')}`);

  const poetic = books.filter(b => b.system === 'poetic').map(b => b.book);
  process.stdout.write(' '.repeat(40) + '\r');
  console.log(`verify-packs — ${books.length} books · ${totalFiles} files on disk · ${checkedFiles} parsed${quick ? ' (--quick sample)' : ''} · ${totalNotes} notes`);
  if (poetic.length) {
    console.log(`  note: ${poetic.join(', ')} use the poetic te'amim system, which Selah does not implement.`);
    console.log('        Their READMEs must say so. That is a copy check, not a file check.');
  }

  if (problems.length) {
    console.error(`\nFAIL — ${problems.length} problem(s):`);
    for (const p of problems.slice(0, 40)) console.error('  - ' + p);
    if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
    process.exit(1);
  }
  console.log('PASS ✓  every file is a valid instrument-free Standard MIDI File.');
}

main();
