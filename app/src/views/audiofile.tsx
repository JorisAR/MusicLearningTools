// Save a song as a WAV file, to practice with in another app or with the screen off.
import { useState } from 'preact/hooks';
import { Field, Seg, Select, Sheet } from '../ui/bits';
import { compiled, loop, playing, song, speed as liveSpeed, togglePlay } from '../state';
import { compile, type Compiled } from '../compile';
import { renderSong, toWav } from '../render';
import { saveFile } from '../native';
import type { Song } from '../model';

const SPEEDS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** For the open song, the loop and speed you're practicing with are offered. */
export function SaveAudio({ s, onClose }: { s: Song; onClose: () => void }) {
  const open = s.id === song.value.id;
  const c: Compiled = open ? compiled.value : compile(s);
  const lp = open ? loop.value : null;
  const [part, setPart] = useState<'song' | 'loop'>(lp ? 'loop' : 'song');
  const [times, setTimes] = useState(lp ? 8 : 1);
  const [speed, setSpeed] = useState(open ? liveSpeed.value : 1);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState('');
  const range = part === 'loop' && lp ? { from: c.tickToSec(lp.a), to: c.tickToSec(lp.b) } : { from: 0, to: c.lengthSec };
  const n = part === 'loop' ? times : 1;
  const secs = ((range.to - range.from) / speed) * n;
  const muted = s.tracks.filter((t) => t.mute).map((t) => t.name);
  const save = async () => {
    if (open && playing.value) togglePlay();
    setError('');
    setDone(0);
    try {
      const wav = toWav(await renderSong(c, { ...range, times: n, speed, progress: setDone }));
      const name = `${s.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'song'}${speed !== 1 ? ` ${Math.round(speed * 100)}%` : ''}.wav`;
      await saveFile(name, wav);
      onClose();
    } catch (err) {
      console.error(err);
      setError(secs > 900 ? 'That was too long to make on this device. Try fewer times through, or a shorter stretch.' : 'The file could not be made. Try again, or a shorter stretch.');
    } finally { setDone(null); }
  };
  return (
    <Sheet title="Save as audio" onClose={() => done == null && onClose()}>
      <p class="hint">A WAV file you can play in any app. It uses the same sounds and effects as playing here.</p>
      {lp && <Field label="What"><Seg label="What to save" value={part} options={[['song', 'Whole song'], ['loop', 'The loop']]} onChange={setPart} /></Field>}
      {part === 'loop' && (
        <Field label="Times through"><Select label="Times through the loop" value={String(times)} options={[1, 2, 4, 8, 12, 16, 24, 32].map((x) => [String(x), `${x}×`])} onChange={(v) => setTimes(+v)} /></Field>
      )}
      <Field label="Speed"><Select label="Speed" value={String(speed)} options={[...new Set([...SPEEDS, speed])].sort((a, b) => a - b).map((x) => [String(x), `${Math.round(x * 100)}%`])} onChange={(v) => setSpeed(+v)} /></Field>
      <p class="hint">
        {clock(secs)} long, about {Math.max(1, Math.round((secs * 176400) / 1e6))} MB.
        {muted.length > 0 && <> Muted tracks are left out, so you can play them yourself: {muted.join(', ')}.</>}
      </p>
      {done != null && <div class="progress" role="progressbar" aria-valuenow={Math.round(done * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.round(done * 100)}%` }} /></div>}
      {error && <p class="bad">{error}</p>}
      <div class="row">
        <button type="button" class="btn main" disabled={done != null || secs < 0.5} onClick={save}>{done == null ? 'Save as audio' : `Making it… ${Math.round(done * 100)}%`}</button>
      </div>
    </Sheet>
  );
}
