#!/usr/bin/env node
/**
 * SELAH — build the tuning pack (Scala .scl files).
 *
 * WHY THIS EXISTS
 * ---------------
 * Selah's MIDI is written in 12-tone equal temperament because that is what a DAW
 * consumes. That is a *translation loss*, and until 2026-07-30 it was an undisclosed
 * one: the README said "key of C, 120 BPM" and never mentioned that the 12-note
 * grid is a specific, recent, Western solution to a tuning problem that the music this
 * notation belongs to never used.
 *
 * A musician (Nathan) put it plainly: MIDI presupposes a
 * tuning, and nobody asked which one. He was right, and the research that followed
 * (docs/THE-MUSICOLOGY.md) turned up something better than a fix — it turned up the
 * reason a fix is impossible, which is more interesting and more honest:
 *
 *   Arab theory notates the in-between notes in 24 equal steps. Turkish theory uses 53
 *   Holdrian commas. They disagree with each other about the same notes. And measured
 *   performance matches NEITHER. There is no single grid to retune to.
 *
 * So this does not ship "the correct tuning." It ships a set of clearly-labelled,
 * well-sourced alternatives and lets the user choose — which is the only honest move
 * available, and happens to be far more useful to a producer than a hidden default.
 *
 * WHY SCALA FILES AND NOT MICROTONAL MIDI
 * ---------------------------------------
 * MIDI *can* carry arbitrary tuning — the MIDI Tuning Standard has done per-key
 * frequency at 0.0061-cent resolution since January 1992. But almost none of it
 * survives distribution inside a .mid: Ableton has no SysEx in MIDI clips at all,
 * FL Studio has none in the piano roll, and plugin-side MTS reception is rare even
 * where the DAW cooperates. Worst of all, it fails SILENTLY — you get 12-TET and no
 * warning. A .scl file is a separate, inspectable artifact that actually works, in
 * Surge XT, Pianoteq, Kontakt, u-he instruments and the MTS-ESP ecosystem.
 *
 * Read-only with respect to the MIDI packs. This never touches dist/midi.
 *
 *   node bin/build-tuning-pack.js            build into dist/tuning/
 *   node bin/build-tuning-pack.js --verify   re-parse every file and check the maths
 */
'use strict';

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'dist', 'tuning');
const CENTS = (r) => 1200 * Math.log2(r);

/* ════════════════════════════════════════════════════════════════════════
 *  THE TUNINGS
 *
 *  `pitches` entries are either an exact ratio string ("81/64") or a cents
 *  number. Ratios are used wherever the source gives a ratio, because a
 *  ratio is exact and a rounded cents value is not. Cents are used where
 *  the source value IS a cents convention (the 24-TET maqam notation).
 *
 *  The 1/1 is implicit in the Scala format and is NOT listed. Every scale
 *  ends on its period (2/1 for all of these).
 *
 *  `confidence` is carried into the file header so the label travels with
 *  the artifact and cannot be separated from it by a copy-paste.
 * ════════════════════════════════════════════════════════════════════════ */
const TUNINGS = [
  {
    file: '00-12-TET.scl',
    name: 'Twelve-tone equal temperament (what the MIDI already assumes)',
    confidence: 'BASELINE — not historical, included for A/B comparison',
    note: 'The grid every Selah .mid is written on. Load this to hear the unmodified '
      + 'product, then swap to any other file to hear what the grid costs.',
    pitches: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, '2/1'],
  },
  {
    file: '01-pythagorean-12.scl',
    name: 'Pythagorean chromatic (3-limit, pure fifths)',
    confidence: 'ESTABLISHED as ancient/medieval theory — NOT evidence of Hebrew practice',
    note: 'Built entirely from pure 3/2 fifths, the tuning system actually attested in '
      + 'ancient Greek and medieval Near Eastern theory. The wolf falls between G# and Eb. '
      + 'No Israelite tuning text survives, so this is the tuning of the surrounding '
      + 'theoretical world, not a reconstruction of Hebrew practice.',
    pitches: ['256/243', '9/8', '32/27', '81/64', '4/3', '729/512',
      '3/2', '128/81', '27/16', '16/9', '243/128', '2/1'],
  },
  {
    file: '02-ahavah-rabbah-pythagorean.scl',
    name: 'Ahavah Rabbah / freygish in Pythagorean tuning (the mode the Selah packs are '
      + 'written in, re-tuned)',
    confidence: 'AESTHETIC - the mode is 19th-century theory, the tuning is ancient',
    note: 'The mode the Selah packs are written in (1 b2 3 4 5 b6 b7) - a named Ashkenazi '
      + 'prayer mode, called after a blessing in the daily liturgy - tuned from pure fifths '
      + 'instead of equal temperament. The augmented second between b2 and 3 opens from '
      + '300 cents to 317.6, audibly wider, which makes this the most interesting file '
      + 'here. That is a Pythagorean augmented second (19683/16384, nine pure fifths up), '
      + 'landing within a schisma of a just minor third 6/5. Note it WIDENS the interval, '
      + 'while Arabic Hijaz practice tends to narrow it below 300 - this file follows the '
      + 'Ashkenazi mode as notated, not Arabic performance practice. Caveat that matters: '
      + 'the shtayger system is documented no earlier than the last third of the 19th '
      + 'century. This is not an ancient mode in ancient tuning; it is a modern mode heard '
      + 'through an old tuning.',
    pitches: ['256/243', '81/64', '4/3', '3/2', '128/81', '16/9', '2/1'],
  },
  {
    file: '03-maqam-rast-24tet.scl',
    name: 'Maqam Rast (modern Arab 24-tone notational convention)',
    confidence: 'ESTABLISHED as notation — explicitly NOT a claim about intonation',
    note: 'Jins Rast + jins Rast on the fifth. The neutral third at 350 cents is the '
      + 'characteristic sound. Marcus (1993): the 24-tone system is a notational and '
      + 'pedagogical convention that does not describe how the notes are actually sounded. '
      + 'Real intonation varies by region and performer.',
    pitches: [200, 350, 500, 700, 900, 1050, '2/1'],
  },
  {
    file: '04-maqam-bayati-24tet.scl',
    name: 'Maqam Bayati (modern Arab 24-tone notational convention)',
    confidence: 'ESTABLISHED as notation - Nahawand branch on the 4th degree',
    note: 'Jins Bayati (0-150-300-500) with jins Nahawand on the 4th degree, which is '
      + "Bayati's ghammaz: G-A-Bb-C = 500-700-800-1000. This is the most commonly cited "
      + 'realisation. Bayati can instead take jins Rast on that same 4th degree '
      + '(G-A-B half-flat-C-D), which raises the SIXTH from Bb 800 to a neutral sixth at '
      + '850 and leaves the b7 at 1000 unchanged. (Separately, and on weaker ground than '
      + 'the tuning arithmetic: Idelsohn identified the Ashkenazi Magen Avot mode with the '
      + 'Bayat family, though more recent comparison runs to Nahawand instead.)',
    pitches: [150, 300, 500, 700, 800, 1000, '2/1'],
  },
  {
    file: '05-maqam-sikah-24tet.scl',
    name: 'Maqam Sikah (tonic itself is a half-flat)',
    confidence: 'ESTABLISHED as notation - the Syrian weekly-maqam Torah reading',
    note: 'Middle Eastern Sephardi and Mizrahi practice - specifically the Syrian '
      + 'weekly-maqam tradition - reads the Torah in Sigah almost invariably. This is NOT '
      + 'all Sephardim: Spanish-Portuguese and most Moroccan communities do otherwise. Its '
      + 'TONIC does not exist on a 12-tone keyboard. Jins Sikah (0-150-350) with jins Rast '
      + 'above the third. The fifth degree sits an exact 700 cents above the tonic - a '
      + 'plain perfect fifth - because tonic and fifth are both half-flats and their '
      + 'offsets cancel. The note itself (B half-flat) is still off the keyboard; it is the '
      + 'interval, not the pitch, that lands on the 12-tone grid.',
    pitches: [150, 350, 550, 700, 850, 1050, '2/1'],
  },
  {
    file: '06-maqam-saba-24tet.scl',
    name: 'Maqam Saba (Ajam branch above the sixth)',
    confidence: 'ESTABLISHED as notation - Ajam branch above the sixth',
    note: 'Jins Saba (0-150-300-400) gives Saba its distinctive narrowed fourth: 400 cents '
      + 'where a perfect fourth would be 500. Above it sits jins Hijaz on the 3rd degree, '
      + 'then a documented choice on the 6th. Jins Ajam is taken here and reaches the '
      + 'octave; jins Nikriz is the other standard option and puts the 8th degree at 1100 '
      + '(Db), not closing the octave (Farraj & Abu Shumays). Ajam is taken because a .scl '
      + 'repeats at its last interval, so a file ending at 1100 would flatten every octave '
      + "on the keyboard. Saba's famous flat 8th is a melodic move - play it, do not tune "
      + 'it. The 150s are the 24-tone notational convention, not measured intonation: '
      + "maqamworld calls jins Saba's size ambiguous, and sung accounts put the 2nd degree "
      + 'nearer 140 and the 4th between 385 and 405.',
    pitches: [150, 300, 400, 700, 800, 1000, '2/1'],
  },
  {
    file: '07-maqam-rast-zalzal.scl',
    name: "Maqam Rast on al-Farabi's Zalzalian tetrachord",
    confidence: 'The INTERVAL is established medieval theory. The octave scale is a modern '
      + 'construction built from it.',
    note: 'Al-Farabi (10th c.) places the wusta Zalzal fret at 27/22 (354.5 cents), and his '
      + 'tetrachord 9:8 - 12:11 - 88:81 gives 1/1 - 9/8 - 27/22 - 4/3 exactly. That lower '
      + 'tetrachord is his. The rest is ours: we complete the octave in the standard Rast '
      + 'way, repeating the tetrachord on the 5th degree, which puts the neutral 7th at '
      + '3/2 x 27/22 = 81/44 (1056.5 cents), inside a Pythagorean frame. Al-Farabi never '
      + 'wrote "maqam Rast" - the maqam names come centuries later, from al-Urmawi (13th '
      + 'c.) onward. So this is his interval in a later mode, not his scale. Ibn Sina '
      + '(Avicenna, 11th c.) puts the same fret at 39/32 (342.5 cents); modern 24-TET '
      + 'notation writes it 350. Three answers, none of them wrong; Arab players today '
      + 'land roughly 340-360. There was never one answer. Ascending form only - real Rast '
      + 'descends with a minor 7th, which a 7-tone Scala file cannot express.',
    // Exact ratios rather than decimals so the provenance lives in the data, not the comments.
    pitches: ['9/8', '27/22', '4/3', '3/2', '27/16', '81/44', '2/1'],
  },
  {
    file: '08-greek-enharmonic-archytas.scl',
    name: 'Greek enharmonic genus, Archytas\'s division (fl. c. 400 BCE)',
    confidence: 'ESTABLISHED as transmitted theory — via Ptolemy, who disputes it',
    note: 'Two disjunct tetrachords of 28:27 x 36:35 x 5:4. The two microtonal steps at the '
      + 'bottom of each tetrachord (~63 and ~49 cents) are the pyknon — finer distinctions '
      + 'than modern Western tonality recognises, which is why "ancient music had fewer '
      + 'notes" is backwards. Note this is NOT quarter-tones: the equal 50+50+400 scheme is '
      + 'Aristoxenus\'s idealisation, and the ratio tradition gives unequal steps. We have '
      + 'Archytas only because Ptolemy quotes him while arguing with him.',
    pitches: ['28/27', '16/15', '4/3', '3/2', '14/9', '8/5', '2/1'],
  },
  {
    file: '09-holdrian-53.scl',
    name: 'Holdrian comma grid — 53 equal divisions (Turkish measuring system)',
    confidence: 'ESTABLISHED as 20th-century Turkish theory — openly disputed in Turkey',
    note: 'Not a scale to play so much as the grid Turkish art music measures with. One '
      + 'comma = 22.6415 cents; bakiye = 4 (90.6), kucuk mucennep = 5 (113.2), buyuk '
      + 'mucennep = 8 (181.1), tanini = 9 (203.9). This is Arel-Ezgi-Uzdilek theory, '
      + 'codified in the 1930s-50s -- Republican-era, not Ottoman -- and measured '
      + 'performance departs from it (Bozkurt et al. 2009 put Ussak\'s second degree at '
      + '130-142 cents, where AEU predicts 181).',
    pitches: Array.from({ length: 52 }, (_, i) => +(1200 * (i + 1) / 53).toFixed(4)).concat(['2/1']),
  },
];

/* ── Scala .scl writer ──────────────────────────────────────────────────
 * Format: comment lines start with '!', then a description line, then the
 * DEGREE COUNT (excluding the implicit 1/1), then one pitch per line.
 * Cents values must carry a decimal point or Scala reads them as ratios —
 * that is the classic way to silently produce a wrong scale, so `fmt`
 * forces one.
 */
function fmt(p) {
  if (typeof p === 'string') return p;              // exact ratio, leave alone
  return p.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0');
}

/* Scala files are consumed by a long tail of old parsers that assume ASCII.
 * Typographic dashes and curly quotes are the kind of thing that turns into
 * mojibake in a synth's tuning browser, so flatten them at the door. */
function ascii(s) {
  return s
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E]/g, '');
}

function scl(t) {
  const L = [];
  L.push('! ' + t.file);
  L.push('!');
  L.push('! ' + t.name);
  L.push('!');
  L.push('! CONFIDENCE: ' + t.confidence);
  L.push('!');
  for (const line of wrap(t.note, 74)) L.push('! ' + line);
  L.push('!');
  L.push('! Selah - https://github.com/RiahStudio/riah-selah - see docs/THE-MUSICOLOGY.md');
  L.push('! This is a tuning, not a reconstruction. Read the README before believing it.');
  L.push('!');
  L.push(t.name);
  L.push(' ' + t.pitches.length);
  L.push('!');
  for (const p of t.pitches) L.push(' ' + fmt(p));
  return L.map(ascii).join('\n') + '\n';
}

function wrap(s, n) {
  const words = s.split(/\s+/), out = [];
  let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; }
    else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) out.push(cur);
  return out;
}

/* ── verify: re-read what we wrote and check the maths ───────────────── */
function parseScl(text) {
  const lines = text.split('\n').filter((l) => !l.trim().startsWith('!'));
  const desc = lines[0];
  const count = parseInt(lines[1].trim(), 10);
  const pitches = lines.slice(2, 2 + count).map((l) => l.trim()).filter(Boolean);
  return { desc, count, pitches };
}

function toCents(p) {
  if (p.includes('/')) {
    const [a, b] = p.split('/').map(Number);
    return CENTS(a / b);
  }
  return parseFloat(p);
}

function verify() {
  let bad = 0, checked = 0;
  for (const t of TUNINGS) {
    const file = path.join(OUT, t.file);
    if (!fs.existsSync(file)) { console.log('  MISSING ' + t.file); bad++; continue; }
    const p = parseScl(fs.readFileSync(file, 'utf8'));

    if (p.count !== t.pitches.length) {
      console.log(`  ${t.file}: declared ${p.count} degrees, found ${t.pitches.length}`); bad++;
    }
    if (p.pitches.length !== p.count) {
      console.log(`  ${t.file}: declared ${p.count} but ${p.pitches.length} pitch lines`); bad++;
    }

    const cents = p.pitches.map(toCents);

    // Must be strictly ascending — a scale that goes backwards is silently wrong.
    for (let i = 1; i < cents.length; i++) {
      if (cents[i] <= cents[i - 1]) {
        console.log(`  ${t.file}: degree ${i + 1} (${cents[i].toFixed(1)}c) not above `
          + `degree ${i} (${cents[i - 1].toFixed(1)}c)`);
        bad++;
      }
    }
    // Must close on the octave.
    const last = cents[cents.length - 1];
    if (Math.abs(last - 1200) > 0.01) {
      console.log(`  ${t.file}: period is ${last.toFixed(3)}c, expected 1200`); bad++;
    }
    checked += cents.length;
  }

  // Spot-check the two values quoted in the docs and the sales copy, since those
  // are the ones a musician will actually test us on.
  const augSecond = CENTS(81 / 64) - CENTS(256 / 243);
  if (Math.abs(augSecond - 317.595) > 0.01) {
    console.log(`  Pythagorean augmented 2nd is ${augSecond.toFixed(3)}c, docs claim 317.6`);
    bad++;
  }
  const comma = 1200 / 53;
  if (Math.abs(comma - 22.6415) > 0.001) {
    console.log(`  Holdrian comma is ${comma.toFixed(4)}c, docs claim 22.6415`); bad++;
  }

  console.log(bad
    ? `\n  FAIL — ${bad} problem(s)`
    : `\n  PASS - ${TUNINGS.length} scales, ${checked} degrees, all ascending, `
      + `all closing on 2/1, quoted cent values correct`);
  return bad === 0;
}

/* ── README ─────────────────────────────────────────────────────────── */
function readme() {
  const rows = TUNINGS.map((t) =>
    `| \`${t.file}\` | ${t.name} | ${t.confidence.split(' — ')[0]} |`).join('\n');

  return `# Selah — the tuning pack

**Ten alternative tunings for the Selah MIDI packs, as Scala \`.scl\` files.**

Free with any Selah pack. Nothing here changes the notes — it changes the *pitches those
notes are played at*, which turns out to be the more interesting half.

---

## Why this exists

Selah's MIDI is written in 12-tone equal temperament, because that is what a DAW eats.
It is worth being honest about what that costs.

The 12-note equal-tempered grid is a specific, recent, Western solution to a tuning
problem. The Sephardi and Mizrahi communities who chant this text sing it in the maqam
system shared across the Arab and Ottoman world, which uses intervals that **do not exist
on a piano**. Maqam Sigah — read almost invariably for the Torah in the Syrian
weekly-maqam tradition — has a *tonic* that has no key on a keyboard.

So the 12-tone version you bought is a translation. These files let you hear it off that
grid — not on the original one, which nobody has, but on grids closer to how these
traditions are actually tuned.

## The thing we are NOT claiming

There is no "correct" tuning here and we are not going to pretend otherwise.

- Arab theory notates the in-between notes as 24 equal steps.
- Turkish theory uses 53 Holdrian commas.
- **The two disagree with each other about the same notes.** Arab Rast's third is written
  at 350 cents; Turkish theory puts the equivalent near 385.
- **And measured performance matches neither.** The 24-tone system is a notational and
  pedagogical convention, not a description of intonation (Marcus, 1993).

There is no single grid to retune to. Every file here is a labelled choice of a specific
tradition, region and era — never a reconstruction of how anyone actually chants.

## The files

| File | Tuning | Status |
|---|---|---|
${rows}

Every file carries its own confidence label in its header comments, so the label cannot
get separated from the data.

## How to use them

Most synths that accept Scala files want the \`.scl\` alone — no keyboard mapping needed
for the seven-note scales, which map their degrees to successive white keys.

**Confirmed to read \`.scl\`:** Surge XT (free), Pianoteq, Kontakt, u-he instruments
(Diva, Zebra, Hive), and anything in the MTS-ESP ecosystem.

1. Drop a Selah \`.mid\` on a track.
2. Point it at one of those instruments.
3. Load a \`.scl\` from this pack into the instrument's tuning/microtuning slot.
4. Start with \`00-12-TET.scl\` to hear the unmodified product, then switch to
   \`02-ahavah-rabbah-pythagorean.scl\`. Same notes, same file, noticeably different music.

**Where to start if you only try one:** \`05-maqam-sikah-24tet.scl\`. It is tuned to the
maqam the Syrian weekly-maqam tradition uses for Torah reading, and its tonic does not
exist in 12-TET at all. The melody is still ours — only the tuning moves — but it is the
clearest way to hear what the 12-note grid leaves out.

### Why not just ship microtonal MIDI?

Because it does not survive the trip. MIDI *can* carry arbitrary tuning — the MIDI Tuning
Standard has done per-key frequency at 0.0061-cent resolution since 1992. But Ableton
strips SysEx from MIDI clips entirely, FL Studio has none in the piano roll, and
plugin-side reception is rare even where the DAW cooperates. Worst of all it fails
*silently*: you would get plain 12-TET and no warning that anything was lost.

A \`.scl\` file is separate, inspectable, and actually works.

## Where the numbers come from

\`docs/THE-MUSICOLOGY.md\` in the Selah project, which carries the sources and marks every
claim as ESTABLISHED, CONTESTED or SPECULATIVE. Short version of the sources used here:
Marcus (1993) on 24-TET as convention; Bozkurt et al. (2009) on measured Turkish
intonation; al-Farabi and Avicenna on the Zalzalian third; Archytas via Ptolemy for the
enharmonic; Arel-Ezgi-Uzdilek for the 53-comma system; Tarsi on the dating of the
Ashkenazi modes.

## If we got something wrong

Please tell us — that is not a courtesy, it is the most useful thing anyone can do for
this project. Corrections from people who know these traditions go into the project as a
dated note and, if you want the credit, with your name on it.

---

*The Hebrew text these melodies were read from is Miqra according to the Masorah (MAM),
CC BY-SA, via Sefaria. No Hebrew text is contained in the MIDI or in these tuning files.*
`;
}

/* ── main ───────────────────────────────────────────────────────────── */
const args = process.argv.slice(2);

if (args.includes('--verify')) {
  process.exit(verify() ? 0 : 1);
}

fs.mkdirSync(OUT, { recursive: true });
let bytes = 0;
for (const t of TUNINGS) {
  const text = scl(t);
  fs.writeFileSync(path.join(OUT, t.file), text, 'utf8');
  bytes += text.length;
  console.log(`  ${t.file.padEnd(36)} ${String(t.pitches.length).padStart(2)} degrees`);
}
fs.writeFileSync(path.join(OUT, 'README.md'), readme(), 'utf8');
console.log(`\n  ${TUNINGS.length} scales + README -> dist/tuning (${(bytes / 1024).toFixed(1)} KB)`);
console.log('  verifying...');
process.exit(verify() ? 0 : 1);
