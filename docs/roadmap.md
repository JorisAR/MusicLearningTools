# Roadmap & TODO

Working list, newest round on top. Check items off as they land; move finished rounds to the bottom.

## Next ideas

- [ ] OMR: read rests, dots, ties, accidentals in the music, and multiple voices; bass clef auto-detect; let the user correct detections on the preview before importing.
- [ ] Audio: detect the meter (3/4 vs 4/4), the key, and bass notes for slash chords; play the original recording in sync with the sketch.
- [ ] Notation: triplets (currently rounded to 16ths), dotted-rest grouping by beat, page/print layout, click a note to seek.
- [ ] Chords on any 8th/16th (not only on meter-group starts).
- [ ] Wait-for-me practice mode with MIDI input; practice stats.
- [ ] Load chords for a known song from an online source (parked: the "in-browser only" decision rules out the services that have this data).

## Round 3 (2026-10-09) ✅

### Fixes & polish
- [x] Progression text: one token per chord slot (`Dm9 . G13 . | Cmaj9 . . .`); `-` = N.C. bar, `%` repeats.
- [x] Bars without a chord: no comping (N.C.); bass keeps the last harmony.
- [x] Dropdowns flickered while playing: fewer re-renders + string-valued selects.
- [x] Falling notes follow the loop (look-ahead wraps at the loop end).
- [x] Sax lens: larger fingering diagrams.

### Features
- [x] Comping layers: song-wide instruments (guitar, piano, e-pianos, organ, vibes, pad, strings) with voicing + rhythm; per-section on/off and rhythm overrides.
- [x] Scale explorer: 3NPS patterns, pentatonic boxes, one-string view, arpeggios.
- [x] Tuner (microphone, YIN) + metronome (odd meters, subdivisions, tap tempo, speed trainer).
- [x] Import a melody from a MIDI file into a section.
- [x] Sheet music view: lead sheet, lead + TAB, grand staff, transposed sax part (VexFlow, on demand).
- [x] MusicXML import (.musicxml / .xml / .mxl).
- [x] Song from audio / humming: tempo, beats, chords (+ melody for solo lines), in the browser.
- [x] Read sheet music from an image / PDF (experimental, in the browser).

## Done earlier
- Phase 1: song model, sketch & practice views, playback (`7e57b3e`)
- Phase 2: melody, editable backing, sax, MIDI, new transport (`f3fcf6e`)
