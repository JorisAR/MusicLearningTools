// MusicXML import. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseXml, musicXmlToSong } from '../js/song/musicxml.js';

const note = (step, octave, dur, extra = '') => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration>${extra}</note>`;
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Test &amp; Tune</work-title></work>
  <part-list><score-part id="P1"><part-name>Alto Sax</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <direction><sound tempo="120"/></direction>
      <harmony><root><root-step>D</root-step></root><kind>minor-seventh</kind><degree><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree></harmony>
      ${note('D', 5, 2)}${note('F', 5, 2)}<note><rest/><duration>2</duration></note>${note('A', 5, 2, '<tie type="start"/>')}
    </measure>
    <measure number="2">
      <harmony><root><root-step>G</root-step></root><kind>dominant</kind><bass><bass-step>B</bass-step></bass></harmony>
      ${note('A', 5, 4, '<tie type="stop"/>')}${note('B', 4, 4)}<note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration></note>
    </measure>
  </part>
</score-partwise>`;

test('parseXml handles declarations, entities and self-closing tags', () => {
  const doc = parseXml(XML);
  const score = doc.children.find((c) => c.name === 'score-partwise');
  assert.equal(score.attrs.version, '4.0');
  const title = score.children.find((c) => c.name === 'work').children[0].children[0];
  assert.equal(title, 'Test & Tune');
});

test('MusicXML → song: notes, ties, chords, harmony, tempo', () => {
  const song = musicXmlToSong(XML);
  assert.equal(song.title, 'Test & Tune');
  assert.equal(song.tempo, 120);
  const sec = song.sections[0];
  assert.deepEqual(
    sec.chords.map((c) => [c.at, c.sym]),
    [
      [0, 'Dm7add9'],
      [1920, 'G7/B'],
    ],
  );
  // D5 F5 (rest) A5~A5 tied into one long note, then B4+D5 as a chord.
  const mel = [...sec.melody].sort((a, b) => a.at - b.at || a.pitch - b.pitch);
  assert.deepEqual(
    mel.map((n) => [n.at, n.pitch, n.dur]),
    [
      [0, 74, 480],
      [480, 77, 480],
      [1440, 81, 1440],
      [2880, 71, 960],
      [2880, 74, 960],
    ],
  );
});

test('a pickup bar ends on the first bar line', () => {
  const xml = XML.replace('<measure number="1">', '<measure number="0" implicit="yes">')
    .replace(`${note('D', 5, 2)}${note('F', 5, 2)}<note><rest/><duration>2</duration></note>${note('A', 5, 2, '<tie type="start"/>')}`, note('A', 5, 2))
    .replace(note('A', 5, 4, '<tie type="stop"/>'), note('A', 5, 4));
  const song = musicXmlToSong(xml);
  const first = [...song.sections[0].melody].sort((a, b) => a.at - b.at)[0];
  assert.equal(first.at, 1440); // last beat of bar 1 (3 beats of rest before it)
});
