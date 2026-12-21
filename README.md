# MusicJar

Practice music over backing tracks you make in seconds. Songs, a pattern arranger and a falling-notes player, with tools (metronome, tuner, chords, scales) and small training games. Runs in the browser and on Android.

**Open it:** https://jorisar.github.io/MusicJar/ · **Android:** [MusicJar.apk](https://github.com/JorisAR/MusicJar/releases/download/android/MusicJar.apk) (install it again to update; your songs stay)

**Disclaimer:** this is 100% vibe coded, made to explore what's possible and to practice music.

## Develop

```bash
cd app
npm install
npm run dev      # http://localhost:5174
npm test
```

`app/` is the app (TypeScript, Vite, Preact; Capacitor for Android). `js/` holds the music theory, voicing, generator and MIDI code the app imports as `@engine`; `npm test` at the root tests it. Design notes: [docs/design.md](docs/design.md).

## Publish

`npm run publish` in `app/` tests, builds and pushes to `main`. GitHub Actions then updates the site and replaces the APK in the one `android` release. The APK is signed with a key made once by `npm run signing-key`; keep a copy of `~/.musicjar`.

Sounds and their licenses: [app/public/sounds/CREDITS.md](app/public/sounds/CREDITS.md).
