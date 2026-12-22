import '@fontsource-variable/instrument-sans';
import './styles.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { Icon, IconButton, Seg, Sheet, Field, TextInput } from './ui/bits';
import { Songs } from './views/songs';
import { Backing } from './views/backing';
import { Live } from './views/live';
import { Play } from './views/play';
import { Arrange } from './views/arrange';
import { Edit } from './views/edit';
import { Train } from './views/train';
import { Transport } from './views/transport';
import { Metronome } from './tools/metronome';
import { Tuner } from './tools/tuner';
import { Chords, Scales } from './tools/harmony';
import { installKeys, ACTIONS, custom, capturing, keyFor, prettyKey, type Action } from './keys';
import { song, compiled, tick, speed, skip, seekTick, jumps, openSong, edit, undo, redo, canUndo, canRedo, theme, toast, toolPanel, playing, togglePlay, say, flush, buffering, type View } from './state';
import { backup, loadSong } from './storage';
import { LIBRARY } from './library';
import { isNative, keepAwake, onMediaAction, saveFile, showPlaying } from './native';
import { Safety, watchErrors } from './ui/safety';

// Also in public/sounds/CREDITS.md, with licenses.
const CREDITS = [
  ['Drums', 'Virtuosity Drums by Versilian Studios and Karoryfer Samples (CC0)', 'https://github.com/sfzinstruments/virtuosity_drums'],
  ['Upright bass', 'D. Smolken (CC0)', 'https://github.com/sfzinstruments/dsmolken.double-bass'],
  ['Electric bass', 'Karoryfer Samples (CC0)', 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses'],
  ['Steel, jazz and clean guitar', 'Shiny Guitar by Karoryfer Samples (CC0)', 'https://github.com/sfzinstruments/karoryfer.shinyguitar'],
  ['Nylon guitar', 'University of Iowa Electronic Music Studios (free for any use)', 'https://theremin.music.uiowa.edu/MISguitar.html'],
  ['Muted, crunch and overdriven guitar', 'Black and Green Guitars by Karoryfer Samples (CC0), through our own amps', 'https://github.com/sfzinstruments/karoryfer.black-and-green-guitars'],
  ['Wurlitzer', 'E-Pianos by Greg Sullivan (CC BY 3.0), trimmed and leveled', 'https://github.com/sfzinstruments/GregSullivan.E-Pianos'],
  ['Electric piano', 'jRhodes3d by Jeffrey Learman (CC BY 4.0), trimmed and leveled', 'https://github.com/sfzinstruments/jlearman.jRhodes3d'],
  ['Alto and tenor sax', 'MTG Solo Saxophones, prepared by kinwie (CC BY 4.0), trimmed and leveled', 'https://github.com/sfzinstruments/MTG.SoloSax'],
  ['Cello', 'Karoryfer x bigcat cello, played by Kamila Borowiak (CC0)', 'https://github.com/sfzinstruments/karoryfer-bigcat.cello'],
  ['Violin, trumpet and brass', 'VSCO 2 Community Edition by Versilian Studios (CC0)', 'https://github.com/sgossner/VSCO-2-CE'],
  ['Piano', 'Splendid Grand Piano by AKAI (public domain)', 'https://github.com/sfzinstruments/SplendidGrandPiano'],
  ['Everything else', 'FluidR3 GM by Frank Wen (MIT)', 'https://github.com/gleitz/midi-js-soundfonts'],
];
declare const __BUILD__: number; // 0 when not published
declare const __BUILT__: string;
const REPO = 'https://github.com/JorisAR/MusicJar';
const APK = `${REPO}/releases/download/android/MusicJar.apk`;
const TOOLS = { metronome: 'Metronome', tuner: 'Tuner', chords: 'Chords', scales: 'Scales' };
type Tool = keyof typeof TOOLS;

type Route = { page: 'songs' | 'tools' | 'train' | 'backing' | 'live' } | { page: 'song'; id: string; view: View };
function parse(): Route {
  const [page, a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'song' && a) return { page, id: a, view: (['arrange', 'edit', 'play'].includes(b) ? b : 'play') as View };
  return { page: page === 'tools' || page === 'train' || page === 'backing' || page === 'live' ? page : 'songs' };
}

effect(() => {
  document.documentElement.dataset.theme = theme.value;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.value === 'dark' ? '#172326' : '#f6f9f8');
});
effect(() => { keepAwake(playing.value); });
// Tell the lock screen what plays. Android counts the time by itself, so only starts, stops and jumps are reported.
let soonReport: ReturnType<typeof setTimeout>;
const report = () => {
  const c = compiled.peek();
  const pace = speed.peek();
  showPlaying({ playing: playing.peek(), title: song.peek().title, subtitle: 'MusicJar', position: c.tickToSec(tick.peek()) / pace, duration: c.lengthSec / pace, speed: 1 });
};
effect(() => { playing.value; speed.value; song.value.title; compiled.value.lengthSec; jumps.value; clearTimeout(soonReport); soonReport = setTimeout(report, 80); });
onMediaAction((action, position) => {
  if (action === 'play' ? !playing.value : action === 'pause' && playing.value) togglePlay();
  if (action === 'next') skip(1, 'section');
  if (action === 'previous') skip(-1, 'section');
  if (action === 'seek') seekTick(compiled.value.secToTick(position * speed.value));
});
installKeys(() => parse().page === 'song');
watchErrors();
window.addEventListener('song-forked', () => {
  const r = parse();
  if (r.page === 'song') history.replaceState(null, '', `#/song/${song.value.id}/${r.view}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
});
window.addEventListener('pagehide', () => void flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

function App() {
  const [route, setRoute] = useState(parse);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => { if (route.page !== 'song' && playing.value) togglePlay(); if (!/song$|backing|live/.test(route.page)) setTimeout(() => showPlaying(null), 200); }, [route.page]);

  return (
    <div class="app">
      {route.page === 'song' ? <SongPage key="song" id={route.id} view={route.view} onSettings={() => setSettings(true)} /> : (
        <>
          <header class="top">
            <span class="brand"><img src="./icon.svg" alt="" />MusicJar</span>
            <nav class="nav tabbar" aria-label="Main">
              {([['songs', 'Songs', 'songs'], ['tools', 'Tools', 'tools'], ['train', 'Train', 'train']] as const).map(([p, name, icon]) => (
                <a key={p} href={`#/${p}`} class={route.page === p || (p === 'songs' && /backing|live/.test(route.page)) ? 'on' : ''} aria-current={route.page === p ? 'page' : undefined}><Icon name={icon} />{name}</a>
              ))}
            </nav>
            <IconButton icon="gear" label="Settings" onClick={() => setSettings(true)} />
          </header>
          {newer.value && (
            <div class="notice update"><span>There’s a new version. Install it over this one; your songs stay.</span>
              <a class="btn small main" href={APK} target="_blank" rel="noreferrer">Download</a><IconButton icon="x" label="Later" onClick={() => (newer.value = false)} /></div>
          )}
          <Safety key={route.page}>
            {route.page === 'songs' && <Songs />}
            {route.page === 'backing' && <Backing />}
            {route.page === 'live' && <Live />}
            {route.page === 'tools' && <div class="page"><div class="page-in" style={{ maxWidth: '620px' }}><ToolBox /></div></div>}
            {route.page === 'train' && <Train />}
          </Safety>
        </>
      )}
      {settings && <Settings onClose={() => { capturing.value = null; setSettings(false); }} />}
      {toast.value && <div class="toast" role="status">{toast.value}</div>}
    </div>
  );
}

/** The Android app can't update itself, so it asks the site what the newest build is. */
const newer = signal(false);
if (isNative && __BUILD__) fetch('https://jorisar.github.io/MusicJar/version.json', { cache: 'no-store' }).then((r) => r.json()).then((v) => { newer.value = v.build > __BUILD__; }).catch(() => {}); // offline is fine

let lastTool: Tool = 'metronome';
function ToolBox({ inSong }: { inSong?: boolean }) {
  const [own, setOwn] = useState<Tool>(lastTool);
  const tool = inSong ? (toolPanel.value as Tool) : own;
  const pick = (t: Tool) => { lastTool = t; if (inSong) toolPanel.value = t; else setOwn(t); };
  return (
    <div>
      <div class="tool-tabs">
        <Seg label="Tool" value={tool} options={Object.entries(TOOLS) as [Tool, string][]} onChange={pick} />
        {inSong && <IconButton icon="x" label="Close tools" onClick={() => (toolPanel.value = null)} />}
      </div>
      {tool === 'metronome' && <Metronome inSong={inSong} />}
      {tool === 'tuner' && <Tuner />}
      {tool === 'chords' && <Chords inSong={inSong} />}
      {tool === 'scales' && <Scales inSong={inSong} />}
    </div>
  );
}

function SongPage({ id, view, onSettings }: { id: string; view: View; onSettings: () => void }) {
  const [ready, setReady] = useState(song.value.id === id);
  useEffect(() => {
    if (song.value.id === id) return setReady(true);
    let live = true;
    setReady(false);
    const own = LIBRARY.find((s) => s.id === id);
    Promise.resolve(own ?? loadSong(id)).catch(() => null).then((s) => {
      if (!live) return;
      if (!s) { say('That song isn’t on this device.'); location.hash = '#/songs'; return; }
      openSong(s);
      setReady(true);
    });
    return () => { live = false; };
  }, [id]);
  const go = (v: View) => { location.hash = `#/song/${song.value.id}/${v}`; };
  if (!ready) return <div class="page" />;
  return (
    <>
      <header class="top song-top">
        <a class="ib" href="#/songs" aria-label="All songs" title="All songs"><Icon name="left" /></a>
        <div class="title"><TextInput key={song.value.title} label="Song title" value={song.value.title} onCommit={(t) => edit((s) => { s.title = t; })} /></div>
        <Seg label="View" value={view} options={[['arrange', 'Arrange'], ['edit', 'Edit'], ['play', 'Play']]} onChange={go} />
        <IconButton icon="undo" label="Undo" disabled={!canUndo.value} onClick={undo} />
        <IconButton icon="redo" label="Redo" disabled={!canRedo.value} onClick={redo} />
        <IconButton icon="tools" label="Tools" on={!!toolPanel.value} onClick={() => (toolPanel.value = toolPanel.value ? null : lastTool)} />
        <IconButton icon="gear" label="Settings" onClick={onSettings} />
      </header>
      <main class="work">
        <Safety key={view}>{view === 'arrange' ? <Arrange goEdit={() => go('edit')} /> : view === 'edit' ? <Edit /> : <Play />}</Safety>
        {toolPanel.value && <aside class="side tool-panel" aria-label="Tools"><Safety><ToolBox inSong /></Safety></aside>}
      </main>
      <Transport />
    </>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Settings" onClose={onClose}>
      <Field label="Appearance"><Seg label="Appearance" value={theme.value} options={[['dark', 'Dark'], ['light', 'Light']]} onChange={(v) => (theme.value = v)} /></Field>
      <Field label="Sound" hint="Steady playback prevents crackling. Quick response plays taps and previews a little sooner. A change counts from the next time you open MusicJar."><Seg label="Sound" value={buffering.value} options={[['steady', 'Steady playback'], ['quick', 'Quick response']]} onChange={(v) => (buffering.value = v)} /></Field>
      <Field label="Hotkeys" hint="Page Up and Page Down also skip, so Bluetooth page-turn pedals work.">
        <div class="stack" style={{ gap: '4px', width: '100%' }}>
          {(Object.keys(ACTIONS) as Action[]).map((a) => (
            <div class="row" key={a} style={{ justifyContent: 'space-between' }}>
              <span>{ACTIONS[a][0]}</span>
              <button type="button" class="btn small quiet num" style={{ minWidth: '110px' }} onClick={(e) => { e.currentTarget.blur(); capturing.value = capturing.value === a ? null : a; }}>{capturing.value === a ? 'Press a key…' : prettyKey(keyFor(a)) || 'None'}</button>
            </div>
          ))}
        </div>
        <button type="button" class="btn small" onClick={() => (custom.value = {})}>Reset hotkeys</button>
      </Field>
      {!isNative && <Field label="Android app" hint="Always the newest version. Installing it again updates it and keeps your songs."><a class="btn small" href={APK}>Download for Android</a></Field>}
      {__BUILD__ > 0 && <Field label="Version"><span>Build {__BUILD__}, {__BUILT__}{isNative && !newer.value ? '. This is the newest one we know of.' : ''}</span>{newer.value && <a class="btn small main" href={APK} target="_blank" rel="noreferrer">Download the new version</a>}</Field>}
      <Field label="Your songs" hint="Puts every song in one file. Open it with Import on the Songs page, on this device or another."><button type="button" class="btn small" onClick={async () => { try { await flush(); await saveFile(`musicjar-backup-${new Date().toISOString().slice(0, 10)}.json`, await backup()); } catch { say('The backup could not be saved.'); } }}>Back up all songs</button></Field>
      <Field label="Sounds">
        <div class="credits">{CREDITS.map(([what, who, url]) => <p class="hint" key={what}>{what}: <a href={url} target="_blank" rel="noreferrer">{who}</a></p>)}</div>
      </Field>
    </Sheet>
  );
}

render(<App />, document.getElementById('app')!);
