# Studio: design of the new app

> Started 2026-12-21 on branch `studio`. Replaces the Song Sketchpad design if it works out.

## Structure

- **Songs**: projects, imported MIDI files and the built-in library. Opening one gives **Arrange · Edit · Play**.
- **Tools**: metronome, tuner, chords, scales. Standalone pages, and also a panel inside every song view.
- **Train**: games. Separate, because games have their own goals and scores.

Library songs and MIDI imports open in Play; new songs open in Arrange. This is the same on every device. Editing a library song creates your own copy.

## Decisions

| Topic | Decision |
| --- | --- |
| Play vs. Create | Views of the same song, not separate apps |
| Phone | Full feature parity, including Arrange. Only layout and input adapt |
| Followers | Follow a **track**, not a pattern, so one bass pattern adapts to every section |
| Follower inputs | Harmony from one track; rhythm from a style or from another track |
| Pattern length | Independent of the bar. Shorter patterns loop inside their clip, which gives polymeter |
| MIDI import | One long clip per track. Splitting is a manual action |
| Chord names | Exact where a chord pattern plays, detected elsewhere |
| Storage | On the device (IndexedDB), export and import as files. No accounts for now |
| Content | Public-domain or generated pieces in the repo. Users' MIDI files stay on their device |
| Platforms | One web codebase; Capacitor wraps it for Android. The Mac uses the browser for now |

## Song format (v2)

Time is in ticks, 480 per quarter note. Types are in `app/src/model.ts`.

- `meters`: meter changes by **bar index**, so editing an early meter keeps later ones aligned.
- `tempos`: tempo changes by tick, so expressive MIDI files play correctly.
- `sections`: named bar positions, used for skipping and looping.
- `tracks[].clips[]`: `{ at, dur, pattern }`. Several clips can share one pattern.
- `patterns`: one of
  - `notes`: written, recorded or imported notes. Drum tracks use General MIDI drum pitches.
  - `chords`: chord symbols, a voicing and a playing style.
  - `beat`: a drum style, optionally with its own meter.
  - `follow`: a source track for harmony, an optional source track for rhythm, a role and a style.

`compile(song)` turns this into bars, notes per track, chords and a time map. Every view and the player read only that result. A follower that would follow itself, directly or through others, plays nothing and is flagged.

## Metronome model

A list of layers, shared by the standalone metronome and the song's click:

- **Main**: the meter's beats, with accents from its grouping.
- **Polyrhythm**: *n* even hits across one bar.
- **Polymeter**: the same pulse, but its accent cycle is *k* pulses long.

## Roadmap

1. Shell, song format, Play, Arrange, Edit, metronome, tuner, chords, scales, two small games, APK. *(first version, built 2026-12-21)*
2. Recording from MIDI and computer keyboards, multi-select in the note editor, MIDI export, MusicXML import, sax and fretboard views in Play.
3. Wait-for-me mode, more games, more library pieces.
4. Sync between devices.

Android questions to settle on a real phone: MIDI keyboard input (the WebView may need a plugin) and keeping the metronome running with the screen off (may need a native service).

Known limits of the first version: sheet music rounds to 16th notes and draws one voice per staff. Older Android WebViews lack newer CSS such as `dvh`, so give those a fallback.

## Round two: sections, sound, backing tracks

**Sections own their bars.** `song.keys: {bar, key, scale}[]` holds key changes; `key` and `scale` apply from bar 0. Compiled bars carry their own `key` and `scale`: use those, never `song.key`, for anything at a position in the song. `src/sections.ts` cuts the song into slices, changes them and rebuilds it (`reshape`). Clips that cross a section are cut and rejoined. A key change either moves the notes or only changes the scale hints.

**Sounds ship with the app** in `public/sounds` (about 26 MB), listed in `src/sounds.json`. Both are made by `scripts/build_sounds.py`; don't edit them by hand. Sources and licenses are in `public/sounds/CREDITS.md`. The CC BY ones must stay credited in Settings. `src/sampler.ts` plays them; `src/audio.ts` holds each instrument's level, stereo place and reverb amount, which are fixed on purpose. Anything you can change is a track effect (round four).

**Grooves** (`src/groove.ts`) are sixteenth-note steps over four beats, mapped onto the groups of any meter. Variation comes from the bar number, so a song sounds the same every time. Beat patterns store `fills` (every so many bars, 0 is off) and `busy` (0 to 2).

**Backing tracks** (`src/bands.ts`) turn a plan into an ordinary song. Practice options (faster each loop, bars where the band stops) belong to the session and aren't saved in the song.

## Round three: guitars, genres, dice, publishing

**Electric guitars** are clean pickup recordings played through our own amps (`src/amp.ts`: tone, tube-style distortion, speaker). Each instrument's amp is fixed, like its level.

**A genre is a pool, not a band.** `src/genres.ts` lists, per feel, which drum styles, basses, line-ups, progressions, scales, tempos and forms suit it. `rollPlan()` draws from those into a `BackingPlan`; `makeBacking(plan)` turns that into a song. The same plan always gives the same song. To make a genre richer, add to its pools. `src/playbook.ts` holds the written drum, bass and chord rhythms, `src/harmony.ts` the common progressions and the writer that makes new ones.

**Dice store seeds.** Beat, chord and follower patterns have an optional `seed`. The same style with another seed is played another way; no seed is the style as written. So generated parts stay generated, and undo works. Only melodies and riffs (`src/ideas.ts`) are written out as notes. Random choices happen in the click, never in `compile()`.

**Publishing**: `npm run publish` in `app/` tests, builds and pushes the branch to `main`. `.github/workflows/deploy.yml` then puts the original site at the root of GitHub Pages and the app under `/studio/`, and replaces the APK in one release tagged `android`. The release is made once, by the Actions bot, and only edited after that, so followers aren't notified. `npm run signing-key` (once) makes the key that signs the APK. Losing that key means future versions can't install over older ones.

## Round four: effects, related keys, updates

**Effects belong to a track**: `track.fx` is an ordered list of `{type, on, p}`, plus an optional `track.pan` (missing means automatic). `src/fx.ts` is plain data: the effects, their settings and the ready-made chains (`RIGS`). `src/effects.ts` builds the Web Audio nodes, `src/views/effects.tsx` is the panel. Distortion, compressor and wah go before a guitar's amp, the rest after it. Reverb is fed after the fader, so volume and mute apply to it. Turning an effect on should change the sound, not the loudness: measure when you add or change one.

**Genres pick chains** through `SOUND` in `src/genres.ts`, per kind of instrument. A plan stores the chain's id (`rig`); the song stores the effects themselves, so they can be changed. Two distorted guitars go left and right instead of each being doubled.

**Related keys and chords** are in `src/related.ts`: transpose, relative, parallel, same notes, and what alto, tenor and trumpet read.

**Updates**: the build writes `version.json` with its build number. The Android app compares that with its own at startup and offers the download. The pages are deployed after the APK, and without `version.json` when no APK was made.

**Lead guide** (`src/views/guide.tsx`) is a Play lane: the scale over the chord at the playhead, and the 3rd and 7th of the next chord to land on (`targets()` in `src/related.ts`). For alto and B♭ instruments everything is shown as written.

**Save as audio** (`src/render.ts`) plays the song into an `OfflineAudioContext` through the same channels and effects: `inContext()` in `audio.ts` makes everything built inside it go there, and sounds take their context from the node they play into. Muted tracks are left out. On Android the WAV crosses to the share sheet in base64 pieces.

**When something breaks**, `src/ui/safety.tsx` shows a page with a way back instead of a blank screen, and saves first. Errors outside drawing get a short notice.

**Backup**: Settings saves every song in one file; Import on the Songs page reads it. A song that is already there is only replaced by a newer version of itself.

## Ideas for later

Not started. Roughly in order of how useful they look:

1. **Call and response**: the app plays a phrase, then leaves room to answer.
2. **Record yourself**: one simple practice take over a backing track. Not a multitrack recorder.
3. **Listening feedback**: pitch detection shows whether you hit the target notes.
4. **Lick library**: save a lick and practice it in all 12 keys.
