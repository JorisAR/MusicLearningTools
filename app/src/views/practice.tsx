// Practice helpers that work on any song: get faster each time round, and bars where the band stops.
import { Field, Select, Stepper, Toggle } from '../ui/bits';
import { compiled, gaps, loop, ramp, speed } from '../state';

const RESTS: [string, string][] = [['', 'Never'], ['3-1', 'Every fourth bar'], ['2-2', '2 bars on, 2 off'], ['4-4', '4 bars on, 4 off'], ['8-8', '8 bars on, 8 off']];
const STEPS: [string, string][] = [['', 'Stays the same'], ['0.02', '2% faster'], ['0.05', '5% faster'], ['0.1', '10% faster']];

export function Practice() {
  const r = ramp.value;
  const g = gaps.value;
  return (
    <>
      <Field label="Speed each time the loop starts over" hint={r ? `Now at ${Math.round(speed.value * 100)}%.` : undefined}>
        <Select label="Speed each time the loop starts over" value={r ? String(r.by) : ''} options={STEPS} onChange={(v) => {
          if (!v) return void (ramp.value = null);
          loop.value ??= { a: 0, b: compiled.value.length };
          ramp.value = { by: +v, to: r?.to ?? (speed.value < 1 ? 1 : Math.min(2, Math.round((speed.value + 0.3) * 20) / 20)) };
        }} />
        {r && <><span class="hint">up to</span><Stepper label="Fastest speed" min={25} max={200} by={5} value={Math.round(r.to * 100)} onChange={(v) => (ramp.value = { ...r, to: v / 100 })} format={(v) => `${v}%`} /></>}
      </Field>
      <Field label="The band stops" hint={g ? 'Keep playing through the gap and see if you land with them.' : undefined}>
        <Select label="The band stops" value={g ? `${g.play}-${g.rest}` : ''} options={RESTS} onChange={(v) => {
          const [play, rest] = v.split('-').map(Number);
          gaps.value = v ? { play, rest, keepDrums: g?.keepDrums ?? true } : null;
        }} />
        {g && <Toggle on={g.keepDrums} onChange={(keepDrums) => (gaps.value = { ...g, keepDrums })}>Drums keep going</Toggle>}
      </Field>
    </>
  );
}
