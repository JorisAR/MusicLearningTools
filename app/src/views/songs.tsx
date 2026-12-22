// Songs: your songs and the built-in library.
import { saveFile } from '../native';
import { useEffect, useRef, useState } from 'preact/hooks';
import { IconButton, Sheet } from '../ui/bits';
import { ink } from '../ui/surface';
import { compile } from '../compile';
import { newSong, newId, normalizeSong, TRACK_COLORS, type Song } from '../model';
import { listSongs, saveSong, deleteSong, restore } from '../storage';
import { midiToSong } from '../import/midi';
import { toText, unzip, xmlToSong } from '../import/musicxml';
import { readCharts, type Chart } from '../import/ireal';
import { Importing, isPage } from './importing';
import { SaveAudio } from './audiofile';
import { LIBRARY } from '../library';
import { openSong, say, theme, flush } from '../state';

/** Open a song in the view that suits it: Arrange for a new one, Play for anything with music in it. */
export function go(s: Song) {
  openSong(s);
  location.hash = `#/song/${s.id}/${s.tracks.length ? 'play' : 'arrange'}`;
}

export function Songs() {
  const [audio, setAudio] = useState<Song | null>(null);
  const [mine, setMine] = useState<Song[] | null>(null);
  const [menu, setMenu] = useState<Song | null>(null);
  const [error, setError] = useState('');
  const [charts, setCharts] = useState<Chart[] | null>(null); // the Import sheet is open, with these charts to pick from
  const refresh = async () => {
    try { await flush(); setMine(await listSongs()); } catch { setMine([]); setError('This browser is blocking storage, so songs can’t be saved here.'); }
  };
  useEffect(() => { refresh(); }, []);

  async function importFiles(files: Iterable<File>) {
    setError('');
    setCharts(null);
    const done: Song[] = [];
    const found: Chart[] = [];
    const bad: string[] = [];
    let restored = false;
    for (const f of files) {
      try {
        const buf = await f.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const title = f.name.replace(/\.[^.]+$/, '');
        const head = String.fromCharCode(...bytes.slice(0, 4));
        let s: Song;
        if (head === 'MThd') s = midiToSong(buf, title);
        else if (head.startsWith('PK')) s = xmlToSong(await unzip(buf), title);
        else {
          const text = toText(bytes);
          if (isPage(text)) { found.push(...readCharts(text)); continue; }
          if (/^\s*</.test(text)) s = xmlToSong(text, title);
          else {
            const json = JSON.parse(text);
            if (json?.backup && Array.isArray(json.songs)) {
              const n = await restore(json);
              say(`${n.added} ${n.added === 1 ? 'song' : 'songs'} restored.${n.kept ? ` ${n.kept} already here.` : ''}${n.bad ? ` ${n.bad} couldn’t be read.` : ''}`);
              restored = true;
              continue;
            }
            s = { ...normalizeSong(json), id: newId(), library: undefined };
          }
        }
        await saveSong(s);
        done.push(s);
      } catch (err) {
        bad.push(`${f.name}: ${err instanceof SyntaxError ? 'this is not a kind of file the app can read.' : (err as Error).message}`);
      }
    }
    setError(bad.join(' '));
    if (found.length) { setCharts(found); if (done.length || restored) refresh(); }
    else if (done.length === 1 && !restored) go(done[0]);
    else if (done.length || restored) refresh();
  }
  async function addSongs(songs: Song[], bad: string[]) {
    setCharts(null);
    setError(bad.join(' '));
    try { for (const s of songs) await saveSong(s); } catch { return setError('This browser is blocking storage, so songs can’t be saved here.'); }
    if (songs.length === 1) go(songs[0]);
    else if (songs.length) { say(`${songs.length} songs added.`); refresh(); }
  }

  return (
    <div class="page" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer?.files.length) importFiles(e.dataTransfer.files); }}>
      <div class="page-in">
        <section class="stack">
          <div class="songs-head">
            <h1>Songs</h1>
            <div class="row">
              <button type="button" class="btn" onClick={() => setCharts([])}>Import</button>
              <button type="button" class="btn" onClick={async () => { const s = newSong({ title: 'New song' }); await saveSong(s).catch(() => {}); go(s); }}>New song</button>
              <a class="btn" href="#/backing">Backing tracks</a>
              <a class="btn" href="#/live">Live</a>
            </div>
          </div>
          {error && <p class="bad" role="alert">{error}</p>}
          {mine?.length === 0 && <p class="empty">Nothing here yet. Start a new song, or import MIDI, sheet music or iReal Pro charts to play along with. Your songs are kept on this device.</p>}
          {!!mine?.length && <div class="song-list">{mine.map((s) => <Card key={s.id} s={s} onMenu={() => setMenu(s)} />)}</div>}
        </section>
        <section class="stack">
          <h2>Library</h2>
          <div class="song-list">{LIBRARY.map((s) => <Card key={s.id} s={s} />)}</div>
        </section>
      </div>
      {charts && <Importing key={charts.length} charts={charts} onFiles={importFiles} onSongs={addSongs} onClose={() => setCharts(null)} />}
      {audio && <SaveAudio s={audio} onClose={() => setAudio(null)} />}
      {menu && (
        <Sheet title={menu.title} onClose={() => setMenu(null)}>
          <div class="menu">
            <button type="button" onClick={async () => { await saveSong({ ...menu, id: newId(), title: `${menu.title} copy`, updated: Date.now() }); setMenu(null); refresh(); }}><b>Duplicate</b></button>
            <button type="button" onClick={() => { exportSong(menu); setMenu(null); }}><b>Save as a file</b><span>To back it up or open it on another device</span></button>
            <button type="button" onClick={() => { setAudio(menu); setMenu(null); }}><b>Save as audio</b><span>A WAV file to practice with in any app</span></button>
            <button type="button" onClick={async () => {
              const gone = menu;
              setMenu(null);
              if (!confirm(`Delete “${gone.title}”? This can’t be undone.`)) return;
              await deleteSong(gone.id);
              say(`Deleted ${gone.title}.`);
              refresh();
            }}><b class="bad">Delete</b></button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export function exportSong(s: Song) {
  const name = `${s.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'song'}.song.json`;
  saveFile(name, JSON.stringify({ ...s, library: undefined })).catch(() => say('The file could not be saved.'));
}

function Card({ s, onMenu }: { s: Song; onMenu?: () => void }) {
  const m = s.meters[0].meter;
  return (
    <div class="song-wrap">
      <button type="button" class="song-card" onClick={() => go(s)}>
        <Thumb s={s} />
        <span><b>{s.title}</b><span class="hint">{s.credit ?? `${s.tracks.length} ${s.tracks.length === 1 ? 'track' : 'tracks'}`} · {m.num}/{m.den} · {Math.round(s.tempos[0].bpm)} bpm</span></span>
      </button>
      {onMenu && <IconButton icon="dots" label={`More for ${s.title}`} onClick={onMenu} />}
    </div>
  );
}

/** The whole song at a glance: every note, in track colors. */
function Thumb({ s }: { s: Song }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const w = (cv.width = cv.clientWidth * 2);
    const h = (cv.height = cv.clientHeight * 2);
    const g = cv.getContext('2d')!;
    const c = compile(s);
    const notes = c.byTrack.flatMap((l, i) => (s.tracks[i].kind === 'drums' ? [] : l));
    if (!notes.length) {
      g.fillStyle = ink().line;
      c.bars.forEach((b) => g.fillRect((b.tick / c.length) * w, h * 0.25, 2, h * 0.5));
      return;
    }
    const lo = notes.reduce((a, n) => Math.min(a, n.pitch), 127) - 2;
    const hi = notes.reduce((a, n) => Math.max(a, n.pitch), 0) + 3;
    const nh = Math.max(3, h / (hi - lo));
    for (const n of notes) {
      g.fillStyle = TRACK_COLORS[s.tracks[n.track].color];
      g.fillRect((n.tick / c.length) * w, h - ((n.pitch - lo) / (hi - lo)) * h, Math.max(2, (n.dur / c.length) * w - 1), nh);
    }
  }, [s, theme.value]);
  return <canvas ref={ref} aria-hidden="true" />;
}
