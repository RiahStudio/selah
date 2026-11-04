#!/usr/bin/env node
/**
 * render-audio.js — turn a verse into an actual audio file, with a beat under it.
 *
 * WHY THIS EXISTS. The launch asset is a video: the same Bible verse over a trap beat, an EDM
 * beat, a sacred pad. The idea: *"I'm not going to play the verse, pick the instrument,
 * run the beat. I'm not skilled enough for that."* Correct — and neither plan should have needed
 * him to be. So nothing here is performed. Every sound is synthesised from the note data the MIDI
 * packs already contain.
 *
 * WHY NOT A SOUNDFONT OR A DAW. There is no fluidsynth, timidity or .sf2 on this machine, and
 * pulling one in adds a licence question for a commercial video. These verses are a single
 * melodic line — a synthesised voice is honest, deterministic, royalty-free by construction, and
 * sounds like the thing the product actually is.
 *
 * WHAT COMES OUT. 16-bit stereo WAV. FFmpeg (already installed) turns that into mp3/mp4.
 *
 *   node bin/render-audio.js --book Exodus --ch 15 --verse 1 --style trap
 *   node bin/render-audio.js --book Exodus --ch 15 --verse 1 --style all
 *
 * Styles: trap · edm · sacred · lofi · dry (melody only, no beat)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { loadEngine } = require('./lib/extract-engine.js');

const ROOT = path.join(__dirname, '..');
const TANACH = path.join(ROOT, 'tanach');
const OUT = path.join(ROOT, 'dist', 'audio');
const SR = 44100;

function fail(m) { console.error('render-audio: ' + m); process.exit(1); }

// ---------------------------------------------------------------- synthesis

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** Simple ADSR, returns gain 0..1 at time t within a note of length dur. */
function env(t, dur, a = 0.012, d = 0.09, s = 0.72, r = 0.16) {
  if (t < a) return t / a;
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d);
  if (t < dur - r) return s;
  const x = (dur - t) / r;
  return Math.max(0, s * x);
}

/** A voice with a bit of body: detuned saws + a sine an octave down. */
function voice(buf, startS, durS, hz, gain) {
  const i0 = Math.floor(startS * SR), n = Math.floor(durS * SR);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = env(t, durS);
    if (e <= 0) continue;
    const saw = (f, det) => {
      const p = ((t * f * det) % 1);
      return 2 * p - 1;
    };
    let s = 0.34 * saw(hz, 1.0) + 0.26 * saw(hz, 1.004) + 0.26 * saw(hz, 0.996);
    s += 0.30 * Math.sin(2 * Math.PI * (hz / 2) * t);            // sub
    s += 0.10 * Math.sin(2 * Math.PI * hz * 2 * t);              // shimmer
    lp += (s - lp) * 0.22;                                        // gentle lowpass
    const v = lp * e * gain;
    const j = (i0 + i) * 2;
    if (j + 1 < buf.length) { buf[j] += v; buf[j + 1] += v; }
  }
}

function noiseHit(buf, atS, durS, gain, tone) {
  const i0 = Math.floor(atS * SR), n = Math.floor(durS * SR);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = Math.exp(-t * (1 / Math.max(0.008, durS)) * 3.2);
    let s = Math.random() * 2 - 1;
    lp += (s - lp) * tone;
    const v = (tone < 0.6 ? lp : s - lp) * e * gain;
    const j = (i0 + i) * 2;
    if (j + 1 < buf.length) { buf[j] += v; buf[j + 1] += v; }
  }
}

function kick(buf, atS, gain) {
  const dur = 0.42, i0 = Math.floor(atS * SR), n = Math.floor(dur * SR);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 118 * Math.exp(-t * 26) + 44;                        // pitch drop
    const e = Math.exp(-t * 6.5);
    const v = Math.sin(2 * Math.PI * f * t) * e * gain;
    const j = (i0 + i) * 2;
    if (j + 1 < buf.length) { buf[j] += v; buf[j + 1] += v; }
  }
}

// ---------------------------------------------------------------- styles

const STYLES = {
  dry:    { bpm: 84,  melGain: 0.50, beat: null },
  trap:   { bpm: 140, melGain: 0.34, beat: 'trap' },
  edm:    { bpm: 128, melGain: 0.32, beat: 'edm' },
  lofi:   { bpm: 82,  melGain: 0.36, beat: 'lofi' },
  sacred: { bpm: 66,  melGain: 0.42, beat: 'pad' },
};

function layBeat(buf, kind, bpm, lengthS) {
  const beat = 60 / bpm, bar = beat * 4;
  for (let t = 0; t < lengthS; t += bar) {
    if (kind === 'trap') {
      kick(buf, t, 0.85); kick(buf, t + beat * 2.5, 0.7);
      noiseHit(buf, t + beat * 2, 0.16, 0.30, 0.75);               // snare
      for (let h = 0; h < 8; h++) noiseHit(buf, t + h * (beat / 2), 0.035, 0.10, 0.92);
      for (let h = 0; h < 3; h++) noiseHit(buf, t + beat * 3 + h * 0.075, 0.03, 0.09, 0.94);
    } else if (kind === 'edm') {
      for (let b = 0; b < 4; b++) kick(buf, t + b * beat, 0.8);
      for (let h = 0; h < 4; h++) noiseHit(buf, t + h * beat + beat / 2, 0.05, 0.12, 0.9);
      noiseHit(buf, t + beat * 2, 0.14, 0.24, 0.7);
    } else if (kind === 'lofi') {
      kick(buf, t, 0.6); kick(buf, t + beat * 2.5, 0.45);
      noiseHit(buf, t + beat * 2, 0.19, 0.20, 0.55);
      for (let h = 0; h < 4; h++) noiseHit(buf, t + h * beat + beat * 0.75, 0.04, 0.05, 0.88);
    }
    // 'pad' lays no percussion — the pad is written under the melody instead.
  }
}

function layPad(buf, rootMidi, lengthS) {
  const hz = midiToHz(rootMidi - 12);
  for (let i = 0; i < buf.length / 2; i++) {
    const t = i / SR;
    const fade = Math.min(1, t / 1.6) * Math.min(1, (lengthS - t) / 2.0);
    if (fade <= 0) continue;
    const s = (Math.sin(2 * Math.PI * hz * t) * 0.5
             + Math.sin(2 * Math.PI * hz * 1.5 * t) * 0.28
             + Math.sin(2 * Math.PI * hz * 2 * t) * 0.16) * 0.11 * fade;
    buf[i * 2] += s; buf[i * 2 + 1] += s;
  }
}

// ---------------------------------------------------------------- wav

function writeWav(file, buf) {
  const n = buf.length;
  const data = Buffer.alloc(n * 2);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
  const norm = peak > 0 ? Math.min(1, 0.89 / peak) : 1;            // normalise, leave headroom
  for (let i = 0; i < n; i++) {
    let v = buf[i] * norm;
    v = Math.tanh(v * 1.06);                                       // soft clip
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28);
  h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([h, data]));
  return 44 + data.length;
}

// ---------------------------------------------------------------- main

function main() {
  const a = process.argv.slice(2);
  const arg = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const bookName = arg('--book', 'Exodus');
  const ch = Number(arg('--ch', 15)), vs = Number(arg('--verse', 1));
  const styleArg = arg('--style', 'all');
  const key = Number(arg('--key', 60));
  const mode = arg('--mode', 'freygish');

  const engine = loadEngine();
  const index = JSON.parse(fs.readFileSync(path.join(TANACH, 'index.json'), 'utf8'));
  const meta = index.books.find(b => b.book.toLowerCase() === bookName.toLowerCase());
  if (!meta) fail('no such book: ' + bookName);
  const data = JSON.parse(fs.readFileSync(path.join(TANACH, meta.file), 'utf8'));
  const text = (data.chapters[ch - 1] || [])[vs - 1];
  if (!text) fail(`${bookName} ${ch}:${vs} not found`);

  const parsed = engine.parseText(text);
  if (!parsed.events.length) fail('no playable marks in that verse');
  const intervals = engine.MODES[mode].intervals;

  /**
   * TRIMMING, and why it is safe to do.
   *
   * A verse is not an undifferentiated string of notes — the te'amim mark where it breaks. The
   * DISJUNCTIVE marks (type 'D') are phrase endings, and the biggest of them, ETNAHTA, is the
   * verse's own halfway pause. So cutting a clip short is only musical if you cut ON one of
   * those; stopping anywhere else lands mid-phrase and sounds like the file was truncated.
   *
   *   --marks N     end after N marks (must land on a disjunctive, or it warns)
   *   --half        end at the etnahta, the verse's own midpoint
   */
  let events = parsed.events;
  if (a.includes('--half')) {
    const i = events.findIndex(e => e.teamCode === 0x0591);
    if (i === -1) fail('no etnahta in this verse — nothing to halve at');
    events = events.slice(0, i + 1);
    console.log('  cut at the etnahta — the verse\'s own midpoint (' + events.length + ' marks)');
  } else if (a.includes('--marks')) {
    const n = Number(arg('--marks', 0));
    if (!(n > 0 && n <= events.length)) fail('--marks must be 1..' + events.length);
    const last = events[n - 1];
    if (last.motif.type !== 'D' && last.teamCode !== 0x05C3) {
      console.log('  NOTE: mark ' + n + ' (' + last.motif.name + ') is a connector, not a phrase '
        + 'ending — this clip will stop mid-phrase.');
    } else {
      console.log('  cut after ' + last.motif.name + ' — a real phrase ending (' + n + ' marks)');
    }
    events = events.slice(0, n);
  }

  const styles = styleArg === 'all' ? Object.keys(STYLES) : [styleArg];
  for (const s of styles) {
    const cfg = STYLES[s];
    if (!cfg) fail('unknown style: ' + s + ' (try ' + Object.keys(STYLES).join(', ') + ')');

    const beatS = 60 / cfg.bpm;
    // Motif durations are in quarter notes; give the melody room to breathe.
    let total = 0;
    events.forEach(e => e.motif.notes.forEach(([, d]) => { total += d * beatS; }));
    const lengthS = total + 3.0;
    const buf = new Float64Array(Math.ceil(lengthS * SR) * 2);

    if (cfg.beat === 'pad') layPad(buf, key, lengthS);
    else if (cfg.beat) layBeat(buf, cfg.beat, cfg.bpm, lengthS);

    let t = 0.9;                                                   // small run-in
    for (const ev of events) {
      for (const [deg, dur] of ev.motif.notes) {
        const midi = engine.degreeToMidi(deg, key, intervals);
        const d = dur * beatS;
        voice(buf, t, d * 0.96, midiToHz(midi), cfg.melGain);
        t += d;
      }
    }

    const tag = a.includes('--half') ? '-half' : (a.includes('--marks') ? '-m' + arg('--marks','') : '');
    const name = `${meta.book.replace(/\s+/g, '-')}-${ch}-${vs}${tag}-${s}.wav`;
    const bytes = writeWav(path.join(OUT, name), buf);
    console.log('  ' + name.padEnd(34) + (bytes / 1024).toFixed(0).padStart(6) + ' kb  '
      + lengthS.toFixed(1) + 's  ' + cfg.bpm + ' BPM');
  }

  console.log('');
  console.log('  ' + meta.book + ' ' + ch + ':' + vs + ' · ' + events.length + ' marks · '
    + mode + ' · -> ' + path.relative(ROOT, OUT));
}

main();
