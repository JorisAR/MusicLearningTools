# Roadmap & TODO

Working list, newest round on top. Check items off as they land; move finished rounds to the bottom.

## Round 3 (2026-10-09)

### Fixes & polish
- [ ] Progression text: one token per chord slot (`Dm9 . G13 . | Cmaj9 . . .`), so multi-chord bars survive a round trip; input stays forgiving.
- [ ] Bars without a chord: no comping there (N.C.); bass/drums keep going on the last harmony.
- [ ] Dropdowns flicker while playing: stop re-rendering controls on every playhead tick.
- [ ] Falling notes follow the loop: the look-ahead wraps at the loop end and shows what actually comes next.
- [ ] Sax lens: larger fingering diagrams.

### Features
- [ ] Chord comping layers: several instruments per section (guitar, piano, e-piano, pad…) each with a rhythm pattern.
- [ ] Scale explorer: 3-notes-per-string patterns (and other fretboard systems).
- [ ] Tuner (microphone pitch detection) + standalone metronome.
- [ ] Import a melody from a MIDI file into a section.
- [ ] Sheet music view (Phase 3).
- [ ] Sheet music → song from an image/PDF.

### Advanced / research
- [ ] Extract song data (tempo, chords, melody) from audio.
- [ ] Load chords for a known song from an online source.

## Done
- Phase 1: song model, sketch & practice views, playback (`7e57b3e`)
- Phase 2: melody, editable backing, sax, MIDI, new transport (`f3fcf6e`)
