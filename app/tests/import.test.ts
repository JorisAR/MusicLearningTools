import { describe, it, expect, vi } from 'vitest';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { readJump, unroll } from '../src/import/unroll';
import { chartToSong, chordFrom, feelFor, readCharts, readMusic, unmix } from '../src/import/ireal';
import { toText, unzip, xmlToSong } from '../src/import/musicxml';
import { chordOf, compile } from '../src/compile';
import { GENRES } from '../src/genres';
import { meter, normalizeSong } from '../src/model';

describe('the order bars are played in', () => {
  it('repeats, with and without endings', () => {
    expect(unroll([{ start: true }, { end: 2 }, {}])).toEqual([0, 1, 0, 1, 2]);
    expect(unroll([{}, { end: 3 }])).toEqual([0, 1, 0, 1, 0, 1]);
    expect(unroll([{}, { start: true }, { endings: [1], end: 2 }, { endings: [2] }, {}])).toEqual([0, 1, 2, 1, 3, 4]);
    expect(unroll([{}, { endings: [1, 2], end: 2 }, { endings: [3] }])).toEqual([0, 1, 0, 1, 0, 2]);
    expect(unroll([{ end: 2 }, {}, { end: 2 }])).toEqual([0, 0, 1, 2, 1, 2]);
    expect(unroll([{ start: true }, { endings: [1], end: 2 }, { endings: [2] }, { start: true }, { end: 2 }])).toEqual([0, 1, 0, 2, 3, 4, 3, 4]);
  });
  it('jumps back, without the repeats', () => {
    expect(unroll([{ end: 2 }, { fine: true }, { jump: { to: 'start', until: 'fine' } }])).toEqual([0, 0, 1, 2, 0, 1]);
    expect(unroll([{}, { segno: true }, { toCoda: 'after' }, { jump: { to: 'segno', until: 'coda' } }, { coda: true }, {}])).toEqual([0, 1, 2, 3, 1, 2, 4, 5]);
    expect(unroll([{}, { toCoda: 'before' }, { jump: { to: 'start', until: 'coda' } }, { coda: true }])).toEqual([0, 1, 2, 0, 3]);
    expect(unroll([{ start: true }, { endings: [1], end: 2 }, { endings: [2] }, { jump: { to: 'start', until: 2 } }])).toEqual([0, 1, 0, 2, 3, 0, 2]);
  });
  it('reads the words, and never goes on forever', () => {
    expect(readJump('D.C. al Coda')).toEqual({ to: 'start', until: 'coda' });
    expect(readJump('D.S. al Fine')).toEqual({ to: 'segno', until: 'fine' });
    expect(readJump('D.C. al 2nd End.')).toEqual({ to: 'start', until: 2 });
    expect(readJump('Medium swing')).toBeNull();
    expect(unroll(Array(50).fill({ start: true, end: 9999 })).length).toBeLessThanOrEqual(3000);
  });
});

// Made up for these tests.
const TUNE = '[*AT44C^7   |A-7   |{D-7   |N1G7   } |N2G7sus C6 ][*BE-7,A7, |D-7(Ab7)   | x  |  r|   ]Z';
describe('iReal Pro', () => {
  const link = `irealbook://Test Tune=Nobody Ann=Bossa Nova=C=n=${TUNE}`;
  const mixed = `irealb://${encodeURIComponent(`Test Tune=Nobody Ann==Bossa Nova=D-==1r34LbKcu7${unmix(TUNE.replace(/ \|/g, 'LZ').replace(/   /g, 'XyQ'))}==Jazz-Bossa Nova=140=3===Another=Nobody Ann==Medium Swing=F==1r34LbKcu7T34F^7XyQ|C7XyQZ==0=0===My list`)}`;
  const bars = (m: string) => readMusic(m).map((b) => b.chords.map((c) => `${c.sym}@${c.beat}`).join(' '));
  it('finds charts in a link or a page', () => {
    expect(readCharts(link)).toMatchObject([{ title: 'Test Tune', composer: 'Nobody Ann', style: 'Bossa Nova', key: 'C', scale: 'major', bpm: 0 }]);
    const two = readCharts(`<html><a href="${mixed}">tunes</a></html>`);
    expect(two.map((c) => [c.title, c.key, c.scale, c.bpm])).toEqual([['Test Tune', 'D', 'minor', 140], ['Another', 'F', 'major', 0]]);
    expect(bars(two[0].music)).toEqual(bars(TUNE));
    expect(readCharts('nothing here')).toEqual([]);
  });
  it('puts chords on the right beat', () => {
    expect(bars('[T44C D- |E-7,A7, |F,G|C  G|A7,p,p,D7|C E F G A B C D |n   Z')).toEqual(['C@0 Dm@2', 'Em7@0 A7@1', 'F@0 G@2', 'C@0 G@3', 'A7@0 D7@3', 'C@0 E@0.5 F@1 G@1.5 A@2 B@2.5 C@3 D@3.5', 'N.C.@0']);
    expect(bars('T34C  |F G |T24A-,D7Z')).toEqual(['C@0', 'F@0 G@2', 'Am@0 D7@1']);
    expect(bars('C   |W/B   |F^7/A   Z')).toEqual(['C@0', 'C/B@0', 'Fmaj7/A@0']);
  });
  it('copies repeated bars', () => { expect(bars(TUNE)).toEqual(['Cmaj7@0', 'Am7@0', 'Dm7@0', 'G7@0', 'G7sus4@0 C6@2', 'Em7@0 A7@1', 'Dm7@0', 'Dm7@0', 'Dm7@0', 'Dm7@0']); });
  it('knows every chord quality', () => {
    for (const q of ['', '^', '-', '+', 'o', 'h', 'sus', '5', '2', '6', '-6', '69', '-69', '^7', '-7', '7', '7sus', 'h7', 'o7', '^9', '^13', '^7#11', '^9#11', '^7#5', '-9', '-11', '-7b5', '-^7', '-^9', '-b6', '-#5', '9', '7b9', '7#9', '7#11', '7b5', '7#5', '9#11', '9b5', '9#5', '7b13', '7#9#5', '7#9b5', '7#9#11', '7b9#11', '7b9b5', '7b9#5', '7b9#9', '7b9b13', '7alt', '13', '13#11', '13b9', '13#9', '7b9sus', '7susadd3', '9sus', '13sus', '7b13sus', '11', 'add9', '-add9', 'h9']) {
      const sym = chordFrom('Bb', q);
      expect(chordOf(sym), q).toBeTruthy();
      if (q !== '' && q !== '^') expect(sym, q).not.toBe('Bb');
    }
    expect(chordFrom('C', '-7')).toBe('Cm7');
    expect(chordFrom('F#', 'h7', 'E')).toBe('F#m7b5/E');
  });
  it('names a band that exists', () => {
    for (const s of ['Medium Swing', 'Up Tempo Swing', 'Ballad', 'Bossa Nova', 'Samba', 'Latin', 'Funk', 'Rock', 'Pop', 'RnB', 'Even 8ths', 'Slow Blues', 'Gypsy Jazz', 'Reggae', 'Country', 'Bluegrass', 'Afro 12/8', 'Something'])
      for (const m of [meter(4, 4), meter(3, 4), meter(5, 4), meter(7, 4), meter(12, 8)]) { const [g, f] = feelFor(s, m); expect(GENRES.find((x) => x.id === g)?.feels.some((x) => x.id === f), `${g} ${f}`).toBe(true); }
  });
  it('becomes a song with a band', () => {
    const s = chartToSong(readCharts(link)[0], '', () => 0.4);
    const c = compile(s);
    expect([s.title, s.credit, s.tracks.length > 2, c.broken.size]).toEqual(['Test Tune', 'Nobody Ann', true, 0]);
    expect(c.bars.length % 11).toBe(0);
    expect(c.sections[0].name).toMatch(/A/);
    expect(c.chords.slice(0, 5).map((x) => x.sym)).toEqual(['Cmaj7', 'Am7', 'Dm7', 'G7', 'Dm7']);
    expect(() => normalizeSong(JSON.parse(JSON.stringify(s)))).not.toThrow();
  });
  it('follows a chart that changes meter', () => {
    const s = chartToSong({ title: 'x', composer: '', style: 'Rock', key: 'C', scale: 'major', bpm: 100, music: '[*AT44C   |F   |T34G  |T44C   Z' }, '', () => 0.4);
    const c = compile(s);
    expect(c.bars.map((b) => b.meter.num)).toEqual([4, 4, 3, 4]);
    expect(c.chords.map((x) => [x.sym, x.tick])).toEqual([['C', 0], ['F', 1920], ['G', 3840], ['C', 5280]]);
    expect(c.length).toBe(7200);
  });
});

const n = (step: string, oct: number, dur: number, more = '') => `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration>${more}</note>`;
const score = (measures: string, info = '<part-name>Alto Sax</part-name>') => `<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "a" "b"><score-partwise version="4.0"><work><work-title>Tom &amp; Ann</work-title></work><part-list><score-part id="P1">${info}</score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
const START = '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const notesOf = (s: ReturnType<typeof xmlToSong>, track = -1) => { const t = s.tracks.at(track)!; const p = s.patterns[t.clips[0].pattern]; return p.type === 'notes' ? p.notes.map((x) => [x.at, x.pitch, x.dur]) : []; };

describe('MusicXML', () => {
  it('reads notes, ties, chords, tempo and chord symbols', () => {
    const s = xmlToSong(score(`<measure number="1">${START}<direction><sound tempo="120"/></direction><harmony><root><root-step>D</root-step></root><kind>minor-seventh</kind></harmony>${n('D', 5, 2)}${n('F', 5, 2)}<note><rest/><duration>2</duration></note>${n('A', 5, 2, '<tie type="start"/>')}</measure>
      <measure number="2"><harmony><root><root-step>G</root-step></root><kind>dominant</kind><bass><bass-step>B</bass-step></bass></harmony>${n('A', 5, 4, '<tie type="stop"/>')}${n('B', 4, 4)}<note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration></note></measure>`), 'file');
    expect([s.title, s.tempos[0].bpm, s.bars, s.tracks.map((t) => [t.name, t.instrument, t.mute])]).toEqual(['Tom & Ann', 120, 2, [['Chords', 'piano', false], ['Alto Sax', 'altoSax', false]]]);
    expect(notesOf(s)).toEqual([[0, 74, 480], [480, 77, 480], [1440, 81, 1440], [2880, 71, 960], [2880, 74, 960]]);
    expect(compile(s).chords.map((c) => c.sym)).toEqual(['Dm7', 'G7/B']);
  });
  it('sounds an alto saxophone where you hear it', () => {
    const s = xmlToSong(score(`<measure number="1">${START.replace('<fifths>0', '<fifths>2').replace('</attributes>', '<transpose><chromatic>-9</chromatic></transpose></attributes>')}<harmony><root><root-step>G</root-step></root><kind>major</kind></harmony>${n('D', 5, 8)}</measure>`), 'file');
    expect(notesOf(s)[0][1]).toBe(65);
    expect([s.key, s.scale]).toEqual(['F', 'major']);
    expect(compile(s).chords[0].sym).toBe('Bb');
  });
  it('puts a pickup before the first bar line, and plays repeats', () => {
    const s = xmlToSong(score(`<measure number="0" implicit="yes">${START}${n('G', 4, 2)}</measure><measure number="1"><barline location="left"><repeat direction="forward"/></barline>${n('C', 5, 8)}</measure>
      <measure number="2"><barline location="left"><ending number="1" type="start"/></barline>${n('D', 5, 8)}<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>
      <measure number="3"><barline location="left"><ending number="2" type="start"/></barline>${n('E', 5, 8)}<barline location="right"><ending number="2" type="stop"/></barline></measure>`), 'file');
    expect(notesOf(s).map(([at, p]) => [at / 1920, p])).toEqual([[0.75, 67], [1, 72], [2, 74], [3, 72], [4, 76]]);
    expect(s.bars).toBe(5);
  });
  it('keeps the bars whole when a repeat goes back to a pickup', () => {
    const s = xmlToSong(score(`<measure number="0" implicit="yes">${START}${n('G', 4, 2)}</measure><measure number="1">${n('C', 5, 8)}</measure><measure number="2" implicit="yes">${n('D', 5, 6)}<barline location="right"><repeat direction="backward"/></barline></measure>`), 'file');
    expect(notesOf(s).map(([at, p]) => [at / 1920, p])).toEqual([[0.75, 67], [1, 72], [2, 74], [2.75, 67], [3, 72], [4, 74]]);
  });
  it('reads two staves, drums and a change of meter', () => {
    const drum = '<note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>2</duration><instrument id="I36"/></note>';
    const d = xmlToSong(score(`<measure number="1">${START}${drum.repeat(4)}</measure>`, '<part-name>Drumset</part-name><score-instrument id="I36"/><midi-instrument id="I36"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument>'), 'f');
    expect([d.tracks[0].kind, notesOf(d)[0][1]]).toEqual(['drums', 36]);
    const p = xmlToSong(score(`<measure number="1">${START}${n('C', 5, 8, '<staff>1</staff>')}<backup><duration>8</duration></backup>${n('C', 3, 8, '<staff>2</staff>')}</measure><measure number="2"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${n('D', 5, 6, '<staff>1</staff>')}</measure>`, '<part-name>Piano</part-name>'), 'f');
    expect(p.tracks.map((t) => t.name)).toEqual(['Piano', 'Piano 2']);
    expect(p.meters.map((m) => [m.bar, m.meter.num])).toEqual([[0, 4], [1, 3]]);
  });
  it('says what is wrong with other files', () => {
    expect(() => xmlToSong('<html></html>', 'x')).toThrow(/not sheet music/);
    expect(() => xmlToSong('<score-timewise></score-timewise>', 'x')).toThrow(/partwise/);
  });
  it('opens a zipped score', async () => {
    // Node versions before 20.12 can't do this themselves. Browsers can.
    try { new DecompressionStream('deflate-raw' as never); } catch {
      vi.stubGlobal('DecompressionStream', class extends TransformStream { constructor() { super({ transform: (x, c) => c.enqueue(inflateRawSync(x)) }); } });
    }
    const xml = score(`<measure number="1">${START}${n('C', 4, 8)}</measure>`);
    const files: [string, string][] = [['META-INF/container.xml', '<container><rootfiles><rootfile full-path="a/score.xml"/></rootfiles></container>'], ['a/score.xml', xml]];
    const local: Buffer[] = [], central: Buffer[] = [];
    let at = 0;
    for (const [name, body] of files) {
      const data = deflateRawSync(Buffer.from(body));
      const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt16LE(name.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
      local.push(l, Buffer.from(name), data); central.push(c, Buffer.from(name));
      at += 30 + name.length + data.length;
    }
    const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(2, 10); e.writeUInt32LE(at, 16);
    const zip = new Uint8Array(Buffer.concat([...local, ...central, e]));
    expect(await unzip(zip.buffer)).toBe(xml);
    expect(toText(new Uint8Array([0xff, 0xfe, 60, 0, 97, 0]))).toBe('<a');
  });
});
