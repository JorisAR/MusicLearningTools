# MusicJar: design

> Started 2026-12-21 as "Studio" next to the original site, which it replaced on 2026-12-22 (tag `classic-site`).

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

**Publishing**: `npm run publish` in `app/` tests, builds and pushes to `main`. `.github/workflows/deploy.yml` then puts the app on GitHub Pages and replaces `MusicJar.apk` in the one release tagged `android`. The release was made once, by the Actions bot, and is only edited after that, so followers aren't notified. `npm run signing-key` made the key that signs the APK (in `~/.musicjar` and the repository secrets). Losing it means future versions can't install over older ones.

## Round four: effects, related keys, updates

**Effects belong to a track**: `track.fx` is an ordered list of `{type, on, p}`, plus an optional `track.pan` (missing means automatic). `src/fx.ts` is plain data: the effects, their settings and the ready-made chains (`RIGS`). `src/effects.ts` builds the Web Audio nodes, `src/views/effects.tsx` is the panel. Distortion, compressor and wah go before a guitar's amp, the rest after it. Reverb is fed after the fader, so volume and mute apply to it. Turning an effect on should change the sound, not the loudness: measure when you add or change one.

**Genres pick chains** through `SOUND` in `src/genres.ts`, per kind of instrument. A plan stores the chain's id (`rig`); the song stores the effects themselves, so they can be changed. Two distorted guitars go left and right instead of each being doubled.

**Related keys and chords** are in `src/related.ts`: transpose, relative, parallel, same notes, and what alto, tenor and trumpet read.

**Updates**: the build writes `version.json` with its build number. The Android app compares that with its own at startup and offers the download. The pages are deployed after the APK, and without `version.json` when no APK was made.

**Lead guide** (`src/views/guide.tsx`) is a Play lane: the scale over the chord at the playhead, and the 3rd and 7th of the next chord to land on (`targets()` in `src/related.ts`). For alto and B♭ instruments everything is shown as written.

**Save as audio** (`src/render.ts`) plays the song into an `OfflineAudioContext` through the same channels and effects: `inContext()` in `audio.ts` makes everything built inside it go there, and sounds take their context from the node they play into. Muted tracks are left out. On Android the WAV crosses to the share sheet in base64 pieces.

**When something breaks**, `src/ui/safety.tsx` shows a page with a way back instead of a blank screen, and saves first. Errors outside drawing get a short notice.

**Backup**: Settings saves every song in one file; Import on the Songs page reads it. A song that is already there is only replaced by a newer version of itself.

## Round five: loops, rests, layouts, sections in backing tracks

**Chord text**: one bar between each `|`. In an empty bar the chords rest and the bass carries on; `_` does the same inside a bar. `.` holds the chord, `%` repeats the bar, and `-` (no chord) stops the bass too. A resting bar shows no chord name.

**Loops are drawn as they sound** (`src/passes.ts`). While a loop is on, falling notes and tab draw it over and over, so the first bar follows the last. Anything that looks ahead ("next chord", the lead guide) uses `comingUp` in `state.ts`.

**Audio buffering** is a setting. Steady is the default on phones: it asks for a 0.1 second buffer. Pass a number as `latencyHint`, because the word `playback` changes nothing on Android. Muted tracks get no input, so their effects rest. Convolution reverb is the most expensive thing we do, so keep rooms short.

**Scale layouts** (`perString()` in `js/lib/guitar.js`): shapes, three notes per string (two for pentatonics), and one string.

**A backing plan has sections and an order.** `plan.sections` lists them, each with a name, chords and optionally its own key (`up`, in semitones over the song's) and scale. `plan.form` is the order of one round, by section id, such as `ABABCB`; C is the bridge. A round then repeats, in the same key or another. A section that changes key usually ends on the chord that leads home. A feel's `lift` in `genres.ts` lists the keys its later sections like to go to.

**Jazz fusion** takes its feel from grooves, chord colors, key changes and sounds. Everything is written fresh; nothing is copied from existing songs or games.

## Round six: screens, the lock screen, live playing

**What scrolls says so.** Rows that may be too wide go in `Scroller` (`src/ui/bits.tsx`): it fades the edge and shows an arrow. Titles and close buttons of sheets stay in view.

**Play keeps still.** The chord bar has a fixed height and fixed columns, so a long chord name can't move the notes. Under it is one row that always fits a 360 px screen: what you see, the parts, and display options. Anything more goes in a sheet, not in the row.

**Android media controls** are our own code: `PlaybackService.java` keeps the app alive with the screen off, shows the controls and handles calls and unplugged headphones; `MediaControlsPlugin.java` connects it to the page. Button presses arrive as window events, not through Capacitor listeners: Capacitor drops those whenever the `#address` changes.

**Live mode is an arranger keyboard** (`src/live.ts`, `src/views/live.tsx`). It uses the band of the current backing plan. A section plays as an ordinary eight-bar song on one chord, and a new chord only replaces the chord pattern. `swapNow()` cuts what was lined up for every part but the drums, so the band changes at once. Sections change at the next bar line. Letting go doesn't change the chord unless you turn "Hold the last chord" off.

**A take is a plan.** What you play is kept as chords and sections, on the nearest beat. "Keep as a song" turns that into a plan (`takeToPlan`) and then into an ordinary song.

**MIDI input** (`src/midi.ts`) is Web MIDI in the browser and `MidiInputPlugin.java` on Android. Both feed `readMidi()`.

## Round seven: games and imports

**Games** (`src/games.ts` asks and marks, `src/views/train.tsx` shows). Seven of them, each with its own best streak. Where you play notes, the keys on screen and a MIDI keyboard both work. "Tap the rhythm" takes the delay that all taps share out before marking, because Bluetooth headphones add a fifth of a second or more.

**Imports** live in `src/import/`. MIDI, MusicXML (also zipped, `.mxl`) and iReal Pro.

- `unroll.ts` turns repeats, endings, D.C. and D.S. into the bars in playing order. Songs have no repeat signs, so both formats go through it.
- MusicXML for a transposing instrument is moved to the pitch you hear: notes, chord symbols and key.
- An iReal Pro chart is only chords, so it becomes a backing plan and `makeBacking()` gives it a band. The chart's style picks the feel, unless you pick one. A chart that changes meter gets one long chord pattern instead of one per section, because a plan has one meter.
- We ship no charts: they are the user's own.

## Round eight: an arranger you can steer, guitars that strum

**Live** (`src/live.ts` decides, `src/views/live.tsx` shows).

- The band is a ring of eight bars. A `Show` lists what each bar plays (`Slot`: section, level, fill, intro, ending). Bar n sits at n % 8, so playing always starts at tick 0.
- A button is a `Cue`. `cue()` changes the coming bars, and asking twice takes it back. In the last quarter of a bar it is too late for that bar.
- Only a new chord or another band is heard at once. The rest replaces the song without cutting notes.
- A `Take` holds bars, chords and your melody, all counted in bars, so tapping a new tempo doesn't break it. `takeSong()` turns it into a normal song: the band stays recipes, your melody becomes a notes track.
- Any key, pad or button on a MIDI keyboard can be a Live button (`onControl` in `src/midi.ts`). It then no longer plays a note there. Channel 10 is ignored for chords and melody.
- Beat patterns have `only` (`time`, `fill`, `hit`) for intros, fills and endings, and `open` for no crash and fill at the edges.

**Guitars** (`playChords` in `src/compile.ts`)

- Strummed parts use `strumOptions()`: open and barre chords over as many strings as they go. Jazz, nylon and picked parts keep the smaller shapes.
- The hand goes down on the beat and up in between, in eighths or sixteenths depending on the bar. An up stroke catches the top strings only and is lighter. A loud strum crosses the strings faster than a soft one.
- Every string rings until it is played again, the hand stops it or the chord changes.
- Rhythms can hold `x` (a scratch on muted strings, left out on other instruments) and `B`/`b` (one bass string). "Strumming with a slap", "Funk scratches" and "Bass and strum" use them.
- `playNote` gives guitars a duller tone when played softly, a slightly different pitch each time, and takes turns between neighbouring recordings.

## Round nine: backing tracks that sound like a band

- **Levels.** A clip has a `level`: 0 holds back, 2 goes all out. A quiet drummer stays on the closed hi-hat, a quiet chord player leaves out the light strums (`thinned`), and everyone plays softer. The pattern stays the same, so a section's chords have one place to change them. `levelsOf()` in `bands.ts` gives verses, choruses and bridges theirs. Live uses the same levels.
- **Intro and ending** (`plan.ends`): two or four bars in, one bar out on the home chord. Charts from iReal Pro don't get them.
- **Timing.** `song.pocket` names a row of `POCKETS` in `players.ts`: how far behind each player sits, in milliseconds, and how much they wander. It only moves `sec` and `endSec`, so on the page notes stay on the beat. Nobody plays early, because a loop would miss a note that starts before it.
- **Bass and kick.** A bass pattern with `lock` moves its notes onto that drum track's kick. Walking, latin and reggae lines keep their own rhythm.
- **Room for each other.** A second part in the same range goes up an octave. With `gaps` it plays where the first one doesn't.
- **Playable parts.** `players.ts` has every instrument's range and how many notes it can play at once. Guitar chords always lie on six strings within a hand's reach, a banjo has its own grips, winds and solo strings play one line, and a drummer has two hands. This covers everything the app writes, also in old songs. Notes you wrote yourself are never changed.
- **Guitar recordings.** Steel is the Shiny Guitar through a microphone. Nylon is cut from the scales of the University of Iowa set (`build_sounds.py nylon` rebuilds just that).
- **More recordings.** Tenor sax, cello, violin, trumpet and brass have soft and loud ones. For each brass note the build script moves players from neighbouring notes to it, so no two are the same. No slap bass we may use has more than one loudness, so ours has every note, takes turns between neighbours and dulls soft notes.
- **Phrases.** With `phrases`, a one-note instrument leads from each long note into the next with `leadIn()`, or breathes. Those notes have `slur`: the sampler skips the attack and crossfades.
- **Distorted guitars.** They use the black guitar (`electric`), because flatwound strings leave an amp nothing to bite on. The heavy amps have two stages and a closed 4x12 speaker, tuned by measuring octave bands on a held power chord: 125 to 500 Hz level, 1 and 2 kHz about 3 dB down, almost nothing above 6 kHz. Strings of a distorted chord aren't detuned from each other. In `chug` and `gallop`, the light notes carry `palm` and play the `mutes` recordings through the same amp.
- **Power chords by name.** `E5` is a root and a fifth. A guitar plays it as a power chord on any voicing, and the key picks its scale. Chord detection never names one: two notes in a melody are too little to go on.
- **Peaks.** A soft clipper after the main compressor rounds off anything above 0.8, so the output never reaches 1.

Old songs have no `phrases`, `level`, `pocket`, `lock` or `gaps`, so they keep their arrangement and timing.

## Next

1. **Imports**: sheet music from a picture or PDF, a chord chart from a recording.
2. Live mode: chords from a microphone.

## Ideas for later

Not started. Roughly in order of how useful they look:

1. **Call and response**: the app plays a phrase, then leaves room to answer.
2. **Record yourself**: one simple practice take over a backing track. Not a multitrack recorder.
3. **Listening feedback**: pitch detection shows whether you hit the target notes.
4. **Lick library**: save a lick and practice it in all 12 keys.
