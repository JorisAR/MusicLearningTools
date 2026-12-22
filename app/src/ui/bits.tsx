// Small shared controls.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const PATHS: Record<string, string> = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  back: 'M18 5v14l-9-7zM6 5h2.4v14H6z',
  fwd: 'M6 5v14l9-7zM15.6 5H18v14h-2.4z',
  loop: 'M7 7h9.5l-2-2L16 3.500l4.500 4.500-4.500 4.500-1.500-1.500 2-2H7a3 3 0 0 0-3 3v1H2v-1a5 5 0 0 1 5-5zm10 10H7.500l2 2L8 20.500 3.500 16 8 11.500 9.500 13l-2 2H17a3 3 0 0 0 3-3v-1h2v1a5 5 0 0 1-5 5z',
  left: 'M15 4.500 7.500 12l7.500 7.500 1.800-1.800L11.100 12l5.700-5.700z',
  check: 'm9.500 18.500-6-6L5 11l4.500 4.500L19 6l1.500 1.500z',
  plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  minus: 'M4 11h16v2H4z',
  x: 'm6.400 5 5.600 5.600L17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400-5.600-5.600L6.400 19 5 17.600l5.600-5.600L5 6.400z',
  tools: 'M20.700 6.300 17 10l-3-3 3.700-3.700A6 6 0 0 0 9.900 10.700L3.500 17a2.500 2.500 0 0 0 3.500 3.500l6.300-6.400a6 6 0 0 0 7.400-7.800z',
  gear: 'M10.300 2h3.400l.5 2.600 1.900.8L18.300 4l2.400 2.400-1.500 2.100.8 1.900 2.600.5v3.400l-2.600.5-.8 1.900 1.500 2.100-2.400 2.400-2.200-1.500-1.900.8-.5 2.600h-3.400l-.5-2.600-1.900-.8-2.200 1.500-2.400-2.400 1.500-2.200-.8-1.800L1.400 14v-3.400l2.600-.5.8-1.900L3.300 6.100l2.400-2.400 2.200 1.500 1.900-.8zM12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
  undo: 'M9 5 3 10.500 9 16v-3.500h5.500a3.500 3.500 0 0 1 0 7H9v2h5.500a5.500 5.500 0 0 0 0-11H9z',
  redo: 'm15 5 6 5.500-6 5.500v-3.500H9.500a3.500 3.500 0 0 0 0 7H15v2H9.500a5.500 5.500 0 0 1 0-11H15z',
  trash: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z',
  copy: 'M8 3h12v13h-3v5H4V8h4zm2 2v3h7v6h1V5z',
  pen: 'm15 4 5 5L9 20H4v-5zM5.900 15.800v2.300h2.300l6-6-2.300-2.300z',
  dots: 'M5 10.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zm7 0a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zm7 0a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600z',
  songs: 'M9 4v11.200A3.500 3.500 0 1 0 11 18V8h7V4z',
  train: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 3.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zm0 2.800a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400z',
  click: 'M9 3h6l4 18H5zm1.600 2-2.500 11h3l4.200-7-.9-4zM13.400 16h2.500l-.6-3z',
  up: 'm12 7 8 8-1.500 1.500L12 10l-6.500 6.500L4 15z',
  down: 'm12 17-8-8 1.500-1.500L12 14l6.500-6.500L20 9z',
  dice: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm2 3.200a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm8 0a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm-4 4a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm-4 4a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm8 0a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z',
  eye: 'M12 5c5 0 8.800 3.300 10.500 7-1.700 3.700-5.500 7-10.500 7S3.200 15.700 1.500 12C3.200 8.300 7 5 12 5zm0 2c-3.700 0-6.700 2.200-8.300 5 1.600 2.800 4.600 5 8.300 5s6.700-2.200 8.300-5C18.700 9.200 15.700 7 12 7zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  mixer: 'M5 3h2v8H5zm-1.500 9h5v3h-5zM5 16h2v5H5zM11 3h2v3h-2zM9.500 7h5v3h-5zM11 11h2v10h-2zM17 3h2v10h-2zm-1.500 11h5v3h-5zM17 18h2v3h-2z',
  lock: 'M12 2.500a4.500 4.500 0 0 1 4.500 4.500v3H18a1.500 1.500 0 0 1 1.500 1.500v8A1.500 1.500 0 0 1 18 21H6a1.500 1.500 0 0 1-1.500-1.500v-8A1.500 1.500 0 0 1 6 10h1.500V7A4.500 4.500 0 0 1 12 2.500zm0 2A2.500 2.500 0 0 0 9.500 7v3h5V7A2.500 2.500 0 0 0 12 4.500z',
  unlock: 'M12 2.500a4.500 4.500 0 0 1 4.400 3.500l-2 .5A2.500 2.500 0 0 0 9.500 7v3H18a1.500 1.500 0 0 1 1.500 1.500v8A1.500 1.500 0 0 1 18 21H6a1.500 1.500 0 0 1-1.500-1.500v-8A1.500 1.500 0 0 1 6 10h1.500V7A4.500 4.500 0 0 1 12 2.500zM6.500 12v7h11v-7z',
  link: 'M5 4h2v9a3 3 0 0 0 3 3h5v-3.500l6 4.500-6 4.500V18h-5a5 5 0 0 1-5-5z',
};
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} fill-rule="evenodd" /></svg>;
}

export function IconButton({ icon, label, onClick, on, disabled, class: c = '' }: { icon: string; label: string; onClick: () => void; on?: boolean; disabled?: boolean; class?: string }) {
  return (
    <button type="button" class={`ib ${on ? 'on' : ''} ${c}`} aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

/** Try another one. */
export const Dice = ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => <IconButton icon="dice" label={label} disabled={disabled} onClick={onClick} />;

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} class={v === value ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export type Options = [string, string][] | { group: string; items: [string, string][] }[];
export function Select({ value, options, onChange, label }: { value: string; options: Options; onChange: (v: string) => void; label?: string }) {
  const opt = ([v, t]: [string, string]) => <option key={v} value={v} selected={v === value}>{t}</option>;
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      {options.map((o) => (Array.isArray(o) ? opt(o) : <optgroup key={o.group} label={o.group}>{o.items.map(opt)}</optgroup>))}
    </select>
  );
}

export function Field({ label, children, hint }: { label: string; children: ComponentChildren; hint?: ComponentChildren }) {
  return <div class="field"><span class="field-label">{label}</span><div class="field-body">{children}</div>{hint && <p class="hint">{hint}</p>}</div>;
}

export function Stepper({ value, min, max, by = 1, onChange, label, format }: { value: number; min: number; max: number; by?: number; onChange: (v: number) => void; label: string; format?: (v: number) => string }) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div class="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label}: less`} disabled={value <= min} onClick={() => set(value - by)}><Icon name="minus" size={14} /></button>
      {format ? <output>{format(value)}</output> : (
        <input type="number" inputMode="decimal" aria-label={label} min={min} max={max} value={value} onChange={(e) => { const v = +e.currentTarget.value; if (Number.isFinite(v) && v) set(v); else e.currentTarget.value = String(value); }} />
      )}
      <button type="button" aria-label={`${label}: more`} disabled={value >= max} onClick={() => set(value + by)}><Icon name="plus" size={14} /></button>
    </div>
  );
}

export function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ComponentChildren }) {
  return <button type="button" class={`toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(!on)}>{children}</button>;
}

/** Text input that commits on Enter or blur, so typing doesn't fill the undo history. */
export function TextInput({ value, onCommit, label, class: c }: { value: string; onCommit: (v: string) => void; label: string; class?: string }) {
  return (
    <input type="text" class={c} aria-label={label} value={value} spellcheck={false}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = value; e.currentTarget.blur(); } }}
      onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== value) onCommit(v); else e.currentTarget.value = value; }} />
  );
}

/** A row that may be wider than the screen. Where there is more, it fades out and shows an arrow. */
export function Scroller({ class: c = '', label, children }: { class?: string; label?: string; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ l: false, r: false });
  const look = () => {
    const el = ref.current;
    if (!el) return;
    const l = el.scrollLeft > 4, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) => (m.l === l && m.r === r ? m : { l, r }));
  };
  useEffect(() => {
    const ro = new ResizeObserver(look);
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(look); // the contents may have changed
  const go = (by: number) => ref.current!.scrollBy({ left: by * ref.current!.clientWidth * 0.7, behavior: 'smooth' });
  const arrow = (side: 'l' | 'r') => more[side] && <button type="button" class={`more ${side}`} aria-label={side === 'l' ? 'Scroll back' : 'Scroll for more'} onClick={() => go(side === 'l' ? -1 : 1)}><Icon name="left" size={18} /></button>;
  return <div class="scroller"><div ref={ref} class={`${c} scroll-row`} role={label ? 'group' : undefined} aria-label={label} onScroll={look}>{children}</div>{arrow('l')}{arrow('r')}</div>;
}

/** Dialog on large screens, bottom sheet on phones. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class={`sheet ${wide ? 'wide' : ''}`} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div class="sheet-in">
        <header class="sheet-head"><h2>{title}</h2><IconButton icon="x" label="Close" onClick={() => ref.current?.close()} /></header>
        {children}
      </div>
    </dialog>
  );
}
