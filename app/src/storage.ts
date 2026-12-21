// Songs live in IndexedDB on this device.
import { normalizeSong, type Song } from './model';

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('musicjar', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { db = null; reject(r.error); };
  }));
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('songs', mode);
    const r = fn(tx.objectStore('songs'));
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const saveSong = (s: Song) => run('readwrite', (st) => st.put(s));
export const deleteSong = (id: string) => run('readwrite', (st) => st.delete(id));
export async function listSongs(): Promise<Song[]> {
  const all = await run<any[]>('readonly', (st) => st.getAll());
  const out: Song[] = [];
  for (const s of all) {
    try { out.push(normalizeSong(s)); } catch { /* skip a damaged entry */ }
  }
  return out.sort((a, b) => b.updated - a.updated);
}
/** All songs in one file, and back. A song that is already here is only replaced by a newer version of itself. */
export async function backup(): Promise<string> { return JSON.stringify({ backup: 1, songs: await listSongs() }); }
export async function restore(raw: { songs: unknown[] }): Promise<{ added: number; kept: number; bad: number }> {
  const here = new Map((await listSongs()).map((s) => [s.id, s.updated]));
  const n = { added: 0, kept: 0, bad: 0 };
  for (const x of raw.songs) {
    let s: Song;
    try { s = normalizeSong(x); } catch { n.bad++; continue; }
    if ((here.get(s.id) ?? -1) >= s.updated) { n.kept++; continue; }
    await saveSong({ ...s, library: undefined });
    n.added++;
  }
  return n;
}
export async function loadSong(id: string): Promise<Song | null> {
  const s = await run<any>('readonly', (st) => st.get(id));
  return s ? normalizeSong(s) : null;
}
