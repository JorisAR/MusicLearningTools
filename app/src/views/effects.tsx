// The effects of one track: pick a ready-made chain, or stack and turn them yourself.
import { Dice, Field, IconButton, Select, Toggle } from '../ui/bits';
import { edit, endGesture, playing, song, togglePlay } from '../state';
import { FX, FX_TYPES, newFx, randomFx, rigFx, rigOf, rigOptions, type Fx, type FxType } from '../fx';
import { isBass, isKit, preview } from '../audio';

export function Effects({ id }: { id: string }) {
  const track = song.value.tracks.find((t) => t.id === id)!;
  const fx = track.fx ?? [];
  const change = (fn: (list: Fx[]) => void, key = '') => edit((s) => {
    const t = s.tracks.find((x) => x.id === id)!;
    fn((t.fx ??= []));
    if (!t.fx.length) delete t.fx;
  }, key && `fx${id}${key}`);
  /** Swap the whole chain, and let it be heard if the song isn't playing. */
  const load = (list: Fx[]) => { change((l) => l.splice(0, l.length, ...list)); hear(list); };
  const hear = (list = fx) => {
    if (playing.value) return;
    const i = track.instrument;
    preview(i, isKit(i) ? [36, 38, 42] : isBass(i) ? [33] : /crunch|drive/.test(i) ? [40, 47, 52] : [57, 60, 64], 1.4, isKit(i) ? 0.25 : 0.015, list, song.value.tempos[0].bpm);
  };
  const rig = rigOf(fx);
  return (
    <div class="stack effects" style={{ gap: '10px' }}>
      <Field label="Effects">
        <Select label="Ready-made effects" value={rig} options={[...(rig ? [] : [{ group: 'Now', items: [['', fx.length ? 'Your own' : 'No effects']] as [string, string][] }]), ...rigOptions(track.instrument)]} onChange={(v) => v && load(rigFx(v))} />
        <Dice label="Random effects" onClick={() => load(randomFx(track.instrument))} />
        <button type="button" class="btn small" onClick={() => (playing.value ? togglePlay() : hear())}>{playing.value ? 'Pause' : 'Hear it'}</button>
      </Field>
      {fx.map((f, i) => (
        <section key={`${i}${f.type}`} class={`fx ${f.on ? '' : 'off'}`}>
          <header>
            <b>{FX[f.type].label}</b>
            <Toggle on={f.on} onChange={(on) => change((l) => { l[i].on = on; })}>{f.on ? 'On' : 'Off'}</Toggle>
            <IconButton icon="up" label={`Move ${FX[f.type].label} earlier`} disabled={i === 0} onClick={() => change((l) => { l.splice(i - 1, 0, l.splice(i, 1)[0]); })} />
            <IconButton icon="down" label={`Move ${FX[f.type].label} later`} disabled={i === fx.length - 1} onClick={() => change((l) => { l.splice(i + 1, 0, l.splice(i, 1)[0]); })} />
            <IconButton icon="trash" label={`Remove ${FX[f.type].label}`} onClick={() => change((l) => { l.splice(i, 1); })} />
          </header>
          {f.on && <div class="knobs">
            {Object.entries(FX[f.type].params).map(([k, x]) => (
              <label key={k} class="slide">
                <span class="hint">{x.label}</span>
                {x.kind === 'pick'
                  ? <Select label={`${FX[f.type].label}: ${x.label}`} value={String(f.p[k])} options={x.options} onChange={(v) => { change((l) => { l[i].p[k] = v; }); hear(fx.map((y, n) => (n === i ? { ...y, p: { ...y.p, [k]: v } } : y))); }} />
                  : <input type="range" aria-label={`${FX[f.type].label}: ${x.label}`} min={x.kind === 'db' ? -12 : 0} max={x.kind === 'db' ? 12 : 1} step={x.kind === 'db' ? 0.5 : 0.01} value={f.p[k]}
                      onInput={(e) => { const v = +e.currentTarget.value; change((l) => { l[i].p[k] = v; }, `${i}${k}`); }} onChange={() => { endGesture(); hear(); }} />}
                {x.kind !== 'pick' && <output class="hint">{x.kind === 'db' ? `${+f.p[k] > 0 ? '+' : ''}${f.p[k]} dB` : Math.round(+f.p[k] * 100)}</output>}
              </label>
            ))}
          </div>}
        </section>
      ))}
      <div class="row">
        <Select label="Add an effect" value="" options={[['', 'Add an effect…'], ...FX_TYPES.map((t) => [t, `${FX[t].label}: ${FX[t].about.toLowerCase()}`] as [string, string])]} onChange={(v) => { if (v) { const f = newFx(v as FxType); change((l) => { l.push(f); }); hear([...fx, f]); } }} />
        {fx.length > 0 && <button type="button" class="btn small quiet" onClick={() => change((l) => { l.length = 0; })}>Remove all</button>}
      </div>
    </div>
  );
}
