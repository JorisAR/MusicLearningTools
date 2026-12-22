// Piano keys and guitar neck, used by the tools and the games.
import { useEffect, useRef } from 'preact/hooks';
import { isBlack } from './surface';

export interface Mark { label?: string; color?: string; ink?: string; faint?: boolean }

export function Keys({ from = 48, to = 72, mark, onTap }: { from?: number; to?: number; mark: (midi: number) => Mark | null; onTap?: (midi: number) => void }) {
  const whites: number[] = [];
  for (let m = from; m <= to; m++) if (!isBlack(m)) whites.push(m);
  const W = 24;
  const x = (m: number) => (isBlack(m) ? whites.indexOf(m + 1) * W - 7.5 : whites.indexOf(m) * W);
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i).sort((a, b) => +isBlack(a) - +isBlack(b));
  return (
    <svg class="keys" viewBox={`0 0 ${whites.length * W} 92`} role="img" aria-label="Piano keys">
      {all.map((m) => {
        const b = isBlack(m);
        const k = mark(m);
        const w = b ? 15 : W;
        const h = b ? 56 : 90;
        return (
          <g key={m} onPointerDown={onTap && (() => onTap(m))} style={{ cursor: onTap ? 'pointer' : undefined }}>
            <rect x={x(m) + 0.5} y="0" width={w - 1} height={h} rx="3" fill={b ? '#1b2628' : '#f3f1ea'} stroke="#0a0f10" stroke-width="0.8" />
            {k && <><circle cx={x(m) + w / 2} cy={h - (b ? 11 : 13)} r={b ? 6.5 : 9} fill={k.color ?? 'var(--cool)'} opacity={k.faint ? 0.45 : 1} />
              <text x={x(m) + w / 2} y={h - (b ? 8.500 : 9.500)} text-anchor="middle" font-size={b ? 7 : 9} font-weight="650" fill={k.ink ?? 'var(--on-accent)'}>{k.label}</text></>}
          </g>
        );
      })}
    </svg>
  );
}

export const FRETS = 15;
const TUNE = [40, 45, 50, 55, 59, 64];
export function Neck({ frets = FRETS, focus, mark, onTap }: { frets?: number; focus?: number; mark: (string: number, fret: number, midi: number) => Mark | null; onTap?: (string: number, fret: number, midi: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { // on a narrow screen, bring the shape into view
    const el = wrap.current;
    if (el && focus != null) el.scrollTo({ left: (Math.max(0, focus - 1.5) / frets) * el.scrollWidth, behavior: 'smooth' });
  }, [focus, frets]);
  const L = 34;
  const FW = 56;
  const SH = 27;
  const fx = (f: number) => (f === 0 ? 15 : L + (f - 0.5) * FW);
  const sy = (s: number) => 18 + (5 - s) * SH;
  return (
    <div class="neck-wrap" ref={wrap}>
      <svg class="neck" viewBox={`0 0 ${L + frets * FW + 6} ${SH * 5 + 54}`} role="img" aria-label="Guitar neck">
        {[3, 5, 7, 9, 15, 17, 19, 21].filter((f) => f <= frets).map((f) => <circle key={f} cx={fx(f)} cy={sy(2.5)} r="6" fill="var(--line)" />)}
        {[1, 4].map((s) => <circle key={s} cx={fx(12)} cy={sy(s - 0.5 + (s === 1 ? 0 : 0))} r="6" fill="var(--line)" />)}
        {Array.from({ length: frets + 1 }, (_, f) => <line key={f} x1={L + f * FW} x2={L + f * FW} y1={sy(5)} y2={sy(0)} stroke={f ? 'var(--line)' : 'var(--text)'} stroke-width={f ? 2 : 5} />)}
        {TUNE.map((_, s) => <line key={s} x1={L} x2={L + frets * FW} y1={sy(s)} y2={sy(s)} stroke="var(--dim)" stroke-width={2.4 - s * 0.28} opacity="0.7" />)}
        {[3, 5, 7, 9, 12, 15, 17, 19, 21].filter((f) => f <= frets).map((f) => <text key={f} x={fx(f)} y={SH * 5 + 46} text-anchor="middle" font-size="12" fill="var(--dim)">{f}</text>)}
        {TUNE.flatMap((open, s) => Array.from({ length: frets + 1 }, (_, f) => {
          const k = mark(s, f, open + f);
          if (!k && !onTap) return null;
          return (
            <g key={`${s}-${f}`} onPointerDown={onTap && (() => onTap(s, f, open + f))} style={{ cursor: onTap ? 'pointer' : undefined }}>
              {onTap && <rect x={f ? L + (f - 1) * FW : 0} y={sy(s) - SH / 2} width={f ? FW : L} height={SH} fill="transparent" />}
              {k && <><circle cx={fx(f)} cy={sy(s)} r="11.500" fill={k.color ?? 'var(--cool)'} opacity={k.faint ? 0.28 : 1} />
                <text x={fx(f)} y={sy(s) + 4} text-anchor="middle" font-size="11.500" font-weight="650" fill={k.ink ?? 'var(--on-accent)'} opacity={k.faint ? 0.6 : 1}>{k.label}</text></>}
            </g>
          );
        }))}
      </svg>
    </div>
  );
}
