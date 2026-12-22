// Volume, mute and solo of every track, in Play and Live.
import { Sheet, Toggle } from '../ui/bits';
import { song, tweak } from '../state';
import { TRACK_COLORS, type Track } from '../model';

const setTrack = (i: number, patch: Partial<Track>) => tweak({ tracks: song.value.tracks.map((t, k) => (k === i ? { ...t, ...patch } : t)) });

export function Parts({ onClose }: { onClose: () => void }) {
  const s = song.value;
  const off = s.tracks.filter((t) => t.mute).length;
  return (
    <Sheet title="Parts" onClose={onClose}>
      <p class="hint">Turn off the part you want to play yourself. Its notes stay visible.</p>
      <div class="parts">
        {s.tracks.map((t, i) => (
          <div class={`part-row ${t.mute ? 'off' : ''}`} key={t.id} style={{ '--tc': TRACK_COLORS[t.color] }}>
            <button type="button" class="part-on" role="switch" aria-checked={!t.mute} aria-label={`Play ${t.name}`} onClick={() => setTrack(i, { mute: !t.mute })}><i /><b>{t.name}</b><span>{t.mute ? 'Off' : 'On'}</span></button>
            <input type="range" min={0} max={1} step={0.01} aria-label={`Volume of ${t.name}`} value={t.volume} onInput={(e) => setTrack(i, { volume: +e.currentTarget.value })} />
            <Toggle on={!!t.solo} onChange={(solo) => setTrack(i, { solo })}>Solo</Toggle>
          </div>
        ))}
      </div>
      {off > 0 && <button type="button" class="btn small" onClick={() => tweak({ tracks: s.tracks.map((t) => ({ ...t, mute: false })) })}>Turn all on</button>}
    </Sheet>
  );
}
