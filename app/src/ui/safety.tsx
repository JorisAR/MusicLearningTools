// When something breaks: say so, keep the songs, and offer a way back instead of a blank screen.
import { Component, type ComponentChildren } from 'preact';
import { flush, say } from '../state';

declare const __BUILD__: number;
const details = (e: unknown) => `Music Studio build ${__BUILD__ || 'dev'}, ${navigator.userAgent}\n${location.hash}\n${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`;

export class Safety extends Component<{ children: ComponentChildren }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown) { console.error(error); flush(); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div class="page"><div class="page-in safety" role="alert">
        <h2>Something went wrong on this page</h2>
        <p>Your songs are saved. Try again, or go back to your songs.</p>
        <div class="row">
          <button type="button" class="btn main" onClick={() => this.setState({ error: null })}>Try again</button>
          <a class="btn" href="#/songs" onClick={() => this.setState({ error: null })}>Songs</a>
          <button type="button" class="btn" onClick={() => location.reload()}>Restart the app</button>
          <button type="button" class="btn quiet" onClick={() => navigator.clipboard?.writeText(details(error)).then(() => say('Copied. Paste it in a bug report.'), () => {})}>Copy what went wrong</button>
        </div>
        <pre class="hint">{error instanceof Error ? error.message : String(error)}</pre>
      </div></div>
    );
  }
}

/** Errors outside drawing (a tap, a timer) don't break the page, but they shouldn't pass silently either. */
let last = 0;
export function watchErrors() {
  const report = (e: unknown) => {
    const text = e instanceof Error ? e.message : String((e as any)?.message ?? e);
    if (/ResizeObserver|resume|play\(\) request|AbortError|NotAllowedError/i.test(text)) return; // harmless, the browser's own
    console.error(e);
    flush();
    if (Date.now() - last < 10000) return;
    last = Date.now();
    say('Something went wrong, but your work is saved.');
  };
  window.addEventListener('error', (e) => report(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => report(e.reason));
}
