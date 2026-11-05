# Selah

![Selah: an open scroll whose cantillation marks rise as glowing MIDI notes](art/cover.png)

**The Hebrew Bible, read out of its own cantillation marks and written as MIDI.**

Every verse of the Hebrew Bible carries a second layer of marks (the te'amim, roughly one per
word) that the Masoretes fixed in writing over a thousand years ago. Selah parses them and writes
each verse out as a Standard MIDI File: 23,206 verses, key of C, 120 BPM, no instrument attached.

It is free and open source. Two parts:

- **The instrument**: `index.html`, a single self-contained page that plays the verses in your
  browser and can send MIDI to whatever you make music with.
- **The pack builder**: Node scripts in `bin/` that write one `.mid` file per verse.

## Run the instrument

Open `index.html` in a browser. There is no build step.

Over `file://` the browser blocks loading the Tanach files, so you get three starter verses. For
the full text, serve the folder over HTTP:

```bash
npx serve .
# or
python -m http.server 8000
```

then open the address it prints.

## Build the MIDI

Node 18 or newer. No dependencies, nothing to install.

```bash
node bin/build-midi-packs.js                  # every book, into dist/midi/
node bin/build-midi-packs.js --book Ruth      # one book
```

Files land in `dist/midi/<Book>/<Book>-CCC-VVV.mid`, with a README per book. Options:
`--book <Name>`, `--bpm`, `--key`, `--mode`, `--verify`.

To check the output, run `node bin/verify-packs.js`. It parses every file and fails if any is not
a valid Standard MIDI File with no instrument (no program-change events) and at least one note.

## The tuning pack

MIDI assumes a tuning, and nobody asked which one. This writes a set of Scala tuning files
(`.scl`) as clearly-labelled alternatives:

```bash
node bin/build-tuning-pack.js
node bin/build-tuning-pack.js --verify
```

## Notes on the music

- The marks **do not encode pitch**. The pitches are our reading; the claim is structural.
- Psalms, Proverbs and Job use a different (poetic) set of marks whose sung tradition was lost
  centuries ago. Selah's output for those three is a best guess, and says so.
- `docs/THE-MUSICOLOGY.md` has the sources and what is established, contested or speculative.
- `bin/fetch-tanach.js` re-fetches the Hebrew text from Sefaria into `tanach/`.

## Layout

```
index.html                the instrument, single file
bin/build-midi-packs.js   writes the .mid files
bin/verify-packs.js       checks them
bin/build-tuning-pack.js  Scala tuning files
bin/fetch-tanach.js       fetches the Hebrew text
bin/lib/extract-engine.js lifts the engine out of index.html so MIDI and app cannot drift
tanach/                   the Hebrew text (CC BY-SA, see NOTICE.md)
vendor/                   Tone.js (MIT)
docs/                     the musicology notes
```

## License

The code is MIT, Copyright (c) 2026 Riah Harris / Riah Studio. See `LICENSE`.

The Hebrew text in `tanach/` is *Miqra according to the Masorah*, via Sefaria, under
**CC BY-SA**, and `vendor/` holds Tone.js under its own MIT licence. Both keep their own terms;
see `NOTICE.md`.
