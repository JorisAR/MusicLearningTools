// The Import sheet: choose files, or paste iReal Pro links. A playlist lets you pick the charts you want.
import { useMemo, useRef, useState } from 'preact/hooks';
import { Field, Icon, Select, Sheet } from '../ui/bits';
import { GENRES } from '../genres';
import { chartToSong, feelLabel, readCharts, type Chart } from '../import/ireal';
import { isNative } from '../native';
import type { Song } from '../model';

export const isPage = (text: string) => /ireal(b|book):\/\//.test(text);
const SHOWN = 60;

export function Importing({ charts: given, onFiles, onSongs, onClose }: { charts: Chart[]; onFiles: (files: File[]) => void; onSongs: (songs: Song[], bad: string[]) => void; onClose: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [charts, setCharts] = useState(given);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<Set<Chart>>(() => new Set(given.length === 1 ? given : []));
  const [feel, setFeel] = useState('');
  const read = () => {
    const list = readCharts(text);
    if (!list.length) return setError('There is no iReal Pro link in that text. In iReal Pro, share a song and copy the link.');
    setCharts(list);
    setPicked(new Set(list.length === 1 ? list : []));
  };
  const hits = useMemo(() => { const f = find.trim().toLowerCase(); return charts.filter((c) => !f || `${c.title} ${c.composer} ${c.style}`.toLowerCase().includes(f)); }, [charts, find]);
  const flip = (c: Chart) => { const s = new Set(picked); if (!s.delete(c)) s.add(c); setPicked(s); };
  const add = () => {
    const songs: Song[] = [];
    const bad: string[] = [];
    for (const c of picked) try { songs.push(chartToSong(c, feel)); } catch (err) { bad.push(`${c.title}: ${(err as Error).message}`); }
    onSongs(songs, bad);
  };

  if (!charts.length) return (
    <Sheet title="Import" onClose={onClose}>
      <button type="button" class="btn main" onClick={() => file.current?.click()}>Choose files</button>
      <p class="hint">MIDI, sheet music from a notation program (MusicXML), iReal Pro pages, and songs or backups from this app.</p>
      {/* Android greys out file types it doesn't know, like .musicxml, so there it shows everything. */}
      <input ref={file} type="file" hidden multiple accept={isNative ? undefined : '.mid,.midi,.json,.musicxml,.xml,.mxl,.html,.htm,.txt,audio/midi,application/json'} onChange={(e) => { onFiles([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
      <Field label="Or paste an iReal Pro link">
        <textarea rows={4} aria-label="iReal Pro link" spellcheck={false} placeholder="irealb://…" value={text} onInput={(e) => { setText(e.currentTarget.value); setError(''); }} />
      </Field>
      {error && <p class="bad" role="alert">{error}</p>}
      <div class="row"><button type="button" class="btn" disabled={!text.trim()} onClick={read}>Read the link</button></div>
    </Sheet>
  );
  return (
    <Sheet title={charts.length === 1 ? charts[0].title : `${charts.length} charts`} onClose={onClose}>
      {charts.length === 1 ? <p class="hint">{[charts[0].composer, charts[0].style].filter(Boolean).join(', ')}</p> : <>
        <input type="search" aria-label="Find a chart" placeholder="Find by title, composer or style" value={find} onInput={(e) => setFind(e.currentTarget.value)} />
        <div class="chart-list">
          {hits.slice(0, SHOWN).map((c) => (
            <button type="button" key={charts.indexOf(c)} class={picked.has(c) ? 'on' : ''} aria-pressed={picked.has(c)} onClick={() => flip(c)}>
              <span><b>{c.title}</b><i>{[c.composer, c.style].filter(Boolean).join(', ')}</i></span>{picked.has(c) && <Icon name="check" size={18} />}
            </button>
          ))}
        </div>
        {hits.length > SHOWN && <p class="hint">{hits.length - SHOWN} more. Type to find them.</p>}
        {!hits.length && <p class="hint">No chart matches that.</p>}
      </>}
      <Field label="Band">
        <Select label="Band" value={feel} options={[{ group: 'From the chart', items: [['', charts.length === 1 ? `What the chart asks for: ${feelLabel(charts[0]).toLowerCase()}` : 'What each chart asks for']] }, ...GENRES.map((g) => ({ group: g.label, items: g.feels.map((f) => [`${g.id} ${f.id}`, f.label] as [string, string]) }))]} onChange={setFeel} />
      </Field>
      <div class="row"><button type="button" class="btn main" disabled={!picked.size} onClick={add}>{picked.size > 1 ? `Add ${picked.size} songs` : 'Add song'}</button></div>
    </Sheet>
  );
}
