// The few things that differ between the browser and the Android app.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';

export const isNative = Capacitor.isNativePlatform();
let lock: WakeLockSentinel | null = null;

/** Keep the screen on while music plays. Failure is harmless: the screen just dims as usual. */
export async function keepAwake(on: boolean) {
  try {
    if (isNative) return on ? await KeepAwake.keepAwake() : await KeepAwake.allowSleep();
    if (on) lock ??= (await navigator.wakeLock?.request('screen')) ?? null;
    else {
      await lock?.release();
      lock = null;
    }
  } catch { /* not supported here */ }
}

export interface NowPlaying { playing: boolean; title: string; subtitle: string; position: number; duration: number; speed: number }
export type MediaAction = 'play' | 'pause' | 'next' | 'previous' | 'seek';
interface MediaControls {
  update(o: NowPlaying): Promise<void>;
  clear(): Promise<void>;
}
/** Lock screen, notification and headset buttons, in our own Android code (PlaybackService.java). It also keeps music going with the screen off. */
const controls = isNative ? registerPlugin<MediaControls>('MediaControls') : null;
export const showPlaying = (o: NowPlaying | null) => void (o ? controls?.update(o) : controls?.clear())?.catch(() => {});
export const onMediaAction = (fn: (action: MediaAction, position: number) => void) => window.addEventListener('media-action', (e) => { const x = e as Event & { action: MediaAction; position: number }; fn(x.action, x.position); });

/** Hand a file to the user: a download in the browser, the share sheet on Android. */
export async function saveFile(name: string, data: string | Blob) {
  if (isNative) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    let uri: string;
    if (typeof data === 'string') ({ uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache, encoding: Encoding.UTF8 }));
    else { // big files cross to Android in pieces, as base64
      const CHUNK = 3 * 256 * 1024;
      ({ uri } = await Filesystem.writeFile({ path: name, data: await base64(data.slice(0, CHUNK)), directory: Directory.Cache }));
      for (let at = CHUNK; at < data.size; at += CHUNK) await Filesystem.appendFile({ path: name, data: await base64(data.slice(at, at + CHUNK)), directory: Directory.Cache });
    }
    await Share.share({ title: name, files: [uri] }).catch(() => {}); // closing the sheet also rejects
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type: 'application/json' }) : data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function base64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
