'use strict';
/**
 * extract-engine.js — lift Selah's note engine out of index.html so it can run in Node.
 *
 * WHY NOT HAND-PORT IT. The motif table is the heart of the product and it is hand-tuned.
 * A copy would drift from the app the first time someone edits one and not the other, and the
 * drift would be silent — the packs would quietly stop matching what the instrument plays.
 * So the app stays the ONE source of truth and this slices the engine out of it at build time.
 *
 * It works by brace-matching from a named declaration, so it survives the code moving around
 * inside the file. If a name is ever renamed the extractor fails loudly rather than emitting a
 * half-engine.
 *
 * The port is then PROVEN, not assumed: bin/build-midi-packs.js --verify compares bytes against
 * output captured from the real browser app.
 */

const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', '..', 'index.html');

/** Slice a balanced `{...}` or `(...)` block starting at the declaration named `decl`. */
function sliceBlock(src, decl) {
  const start = src.indexOf(decl);
  if (start === -1) throw new Error('engine piece not found in index.html: ' + decl);
  let i = src.indexOf('{', start);
  if (i === -1) throw new Error('no opening brace after: ' + decl);
  let depth = 0, inStr = null, inCmt = null;
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (inCmt === 'line') { if (c === '\n') inCmt = null; continue; }
    if (inCmt === 'block') { if (c === '*' && n === '/') { inCmt = null; i++; } continue; }
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && n === '/') { inCmt = 'line'; i++; continue; }
    if (c === '/' && n === '*') { inCmt = 'block'; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('unbalanced braces while slicing: ' + decl);
}

/** The pieces the MIDI writer actually needs. Order matters — later ones reference earlier. */
const PIECES = [
  'const MODES =',
  'const TEAMIM =',
  // Sof passuq — the verse-end cadence. It sits at U+05C3, OUTSIDE the te'amim block
  // isTeam() guards, which is why it is a separate constant and why it is easy to miss.
  'const SOF_PASSUQ =',
  'function isTeam(',
  'function isMark(',
  'function parseText(',
  'function vlq(',
  'function degreeToMidi(',
];

function buildEngineSource() {
  const html = fs.readFileSync(APP, 'utf8');
  if (html.indexOf('window.SELAH') === -1) throw new Error('index.html looks wrong — no window.SELAH');

  const parts = [];
  for (const decl of PIECES) {
    let block;
    try { block = sliceBlock(html, decl); }
    catch (e) {
      // degreeToMidi may be an arrow const; try that shape before giving up.
      if (decl.startsWith('function ')) {
        const name = decl.slice(9).replace('(', '');
        try { block = sliceBlock(html, 'const ' + name + ' ='); }
        catch (_) { throw e; }
      } else throw e;
    }
    parts.push(block.trim().replace(/;$/, '') + ';');
  }
  return parts.join('\n\n');
}

/**
 * Returns { MODES, TEAMIM, parseText, vlq, degreeToMidi } evaluated in this process.
 * No DOM is touched — every piece above is pure.
 */
function loadEngine() {
  const src = buildEngineSource();
  const factory = new Function(src + '\nreturn { MODES, TEAMIM, isTeam, parseText, vlq, degreeToMidi };');
  return factory();
}

module.exports = { loadEngine, buildEngineSource };
