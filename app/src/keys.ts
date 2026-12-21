// Hotkeys. Every action can be remapped in Settings.
import { signal } from '@preact/signals';
import { pref, skip, togglePlay, seekTick, setSpeed, speed, toggleLoop, setLoopEdge, clickOn, step, STEPS, undo, redo, say, selectedNote, type Step } from './state';

export const ACTIONS = {
  play: ['Play or pause', 'Space'],
  back: ['Skip back', 'ArrowLeft'],
  fwd: ['Skip forward', 'ArrowRight'],
  backBeat: ['Back one beat', 'Ctrl+ArrowLeft'],
  fwdBeat: ['Forward one beat', 'Ctrl+ArrowRight'],
  backSection: ['Back one section', 'Shift+ArrowLeft'],
  fwdSection: ['Forward one section', 'Shift+ArrowRight'],
  step: ['Change skip size', 'S'],
  start: ['Go to the start', 'Home'],
  loop: ['Loop on or off', 'L'],
  loopA: ['Loop from here', '['],
  loopB: ['Loop to here', ']'],
  slower: ['Slower', '-'],
  faster: ['Faster', '='],
  click: ['Click on or off', 'K'],
  arrange: ['Arrange view', '1'],
  edit: ['Edit view', '2'],
  playView: ['Play view', '3'],
} as const;
export type Action = keyof typeof ACTIONS;

export const custom = pref<Partial<Record<Action, string>>>('keys', {});
export const keyFor = (a: Action) => custom.value[a] ?? ACTIONS[a][1];
/** Set while Settings waits for a key press. */
export const capturing = signal<Action | null>(null);

export function keyName(e: KeyboardEvent): string {
  const k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  // Shift already shows in symbols like "+", so only name it for letters and named keys.
  const shift = e.shiftKey && (k.length > 1 || /[A-Z]/.test(k));
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${k}`;
}
export const prettyKey = (k: string) => k.replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓');

const RUN: Record<Action, () => void> = {
  play: togglePlay,
  back: () => skip(-1), fwd: () => skip(1),
  backBeat: () => skip(-1, 'beat'), fwdBeat: () => skip(1, 'beat'),
  backSection: () => skip(-1, 'section'), fwdSection: () => skip(1, 'section'),
  step: () => {
    const all = Object.keys(STEPS) as Step[];
    step.value = all[(all.indexOf(step.value) + 1) % all.length];
    say(`Skip size: ${STEPS[step.value]}`);
  },
  start: () => seekTick(0),
  loop: toggleLoop, loopA: () => setLoopEdge('a'), loopB: () => setLoopEdge('b'),
  slower: () => setSpeed(speed.value - 0.05), faster: () => setSpeed(speed.value + 0.05),
  click: () => { clickOn.value = !clickOn.value; },
  arrange: () => goView('arrange'), edit: () => goView('edit'), playView: () => goView('play'),
};
const goView = (v: string) => { location.hash = location.hash.replace(/\/(arrange|edit|play)$/, `/${v}`); };

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches('input:not([type=range]), textarea, select') || t.isContentEditable);

export function installKeys(inSong: () => boolean) {
  window.addEventListener('keydown', (e) => {
    if (capturing.value) {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape') {
        const name = keyName(e);
        const next = { ...custom.value };
        // A key does one thing: take it away from whatever had it.
        for (const a of Object.keys(ACTIONS) as Action[]) if (a !== capturing.value && keyFor(a) === name) next[a] = '';
        next[capturing.value] = name;
        custom.value = next;
      }
      capturing.value = null;
      return;
    }
    if (e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open]') || !inSong()) return;
    // In Edit, a selected note gets the arrow keys first.
    if (selectedNote.value != null && location.hash.endsWith('/edit') && !e.ctrlKey && /^(Arrow|Delete|Backspace|Escape)/.test(e.key)) return;
    const name = keyName(e);
    if (name === 'Ctrl+Z') return e.preventDefault(), undo();
    if (name === 'Ctrl+Shift+Z' || name === 'Ctrl+Y') return e.preventDefault(), redo();
    // Bluetooth page-turn pedals send Page Up / Page Down.
    if (name === 'PageDown') return e.preventDefault(), skip(1);
    if (name === 'PageUp') return e.preventDefault(), skip(-1);
    const action = (Object.keys(ACTIONS) as Action[]).find((a) => keyFor(a) === name);
    if (!action) return;
    if (name === 'Space' && e.target instanceof HTMLButtonElement) e.target.blur(); // Space always means play
    e.preventDefault();
    RUN[action]();
  }, true);
  // Buttons fire on Space keyup; swallow it so play doesn't also press the last button.
  window.addEventListener('keyup', (e) => { if (e.key === ' ' && inSong() && !typing(e.target) && !document.querySelector('dialog[open]')) e.preventDefault(); }, true);
}
