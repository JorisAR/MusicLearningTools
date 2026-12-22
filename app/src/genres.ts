// Genres and the feels inside them. A feel is a pool to draw from, not a finished band: bands.ts picks a
// tempo, groove, bass line, line-up, chords and form, and stores what it picked as a BackingPlan.
//
// Parts are written "instrument rhythm voicing volume". A line-up is the first chord part plus any extras.

import type { Color } from './harmony';
import type { Family } from './fx';

export interface Feel {
  id: string; label: string;
  meter?: [number, number][]; // 4/4 unless given
  bpm: [number, number];
  swing?: [number, number];
  kit?: string[];
  drums: string[];
  bass: string[]; // "instrument style"
  lineups: string[][];
  chords: string[]; // progressions that suit it
  modes: string[]; // scales to write new chords in
  color: Color;
  made?: number; // how often chords are written fresh, 0–1
  forms?: string[]; // sections of one round: A, B and C, the bridge
  lift?: number[]; // semitones up that a B part or bridge likes to go
  busy?: number[];
}
export interface Genre { id: string; label: string; about: string; keys: string; feels: Feel[] }

const GTR = 'E A D G C';
const FLAT = 'Bb F Eb C Ab G Db';

export const GENRES: Genre[] = [
  {
    id: 'blues', label: 'Blues', about: 'Shuffles, slow blues, jump, rumba', keys: 'A E G C D Bb F',
    feels: [
      { id: 'texas', label: 'Texas shuffle', bpm: [104, 138], swing: [0.3, 0.36], drums: ['shuffle'], bass: ['fingerBass boogie'], chords: ['blues', 'blues', 'quickblues', 'eightbar'], modes: ['mixolydian'], color: 'dom', made: 0.08,
        lineups: [['crunchGuitar stabs shell .5'], ['cleanGuitar stabs guitar .55', 'organ sustain rh .3'], ['crunchGuitar chop shell .5', 'piano stabs rh .4'], ['organ stabs rh .4', 'cleanGuitar chop shell .4']] },
      { id: 'slow', label: 'Slow blues', meter: [[12, 8]], bpm: [66, 96], drums: ['shuffle'], bass: ['fingerBass root5', 'bass root5', 'fingerBass roots'], chords: ['blues', 'quickblues', 'minorblues', 'jazzblues', 'stormy'], modes: ['mixolydian', 'minor'], color: 'dom', made: 0.05,
        lineups: [['piano beats rh .5', 'organ sustain rh .3'], ['cleanGuitar beats shell .5', 'organ sustain rh .32'], ['wurli beats rh .55'], ['cleanGuitar arpUpDown guitar .45', 'brass sustain rh .22']] },
      { id: 'bluesrock', label: 'Blues rock', bpm: [92, 132], drums: ['rock', 'halftime', 'hardrock'], bass: ['fingerBass riff8', 'fingerBass drive', 'fingerBass vamp'], chords: ['blues', 'one7', 'mixo', 'minorblues', 'bluesriff'], modes: ['mixolydian', 'dorian'], color: 'dom', made: 0.25,
        lineups: [['crunchGuitar power power .5'], ['driveGuitar made power .42', 'organ sustain rh .28'], ['crunchGuitar tresillo guitar .45', 'crunchGuitar power power .4'], ['driveGuitar stabs power .45']] },
      { id: 'jump', label: 'Jump blues', bpm: [144, 192], swing: [0.26, 0.34], drums: ['swing', 'shuffle'], bass: ['bass walking', 'bass boogie'], chords: ['blues', 'quickblues', 'jazzblues', 'rhythm'], modes: ['mixolydian'], color: 'dom', made: 0.08,
        lineups: [['piano jazz rh .55', 'brass stabs rh .32'], ['jazzGuitar beats shell .5', 'piano jazz rh .45'], ['organ jazz rh .4', 'brass charleston rh .3']] },
      { id: 'funkyblues', label: 'Funky blues', bpm: [88, 112], drums: ['funk', 'soul', 'secondline'], bass: ['fingerBass funk', 'fingerBass riff16'], chords: ['blues', 'one7', 'minorblues', 'funkblues'], modes: ['mixolydian', 'dorian'], color: 'dom', made: 0.15,
        lineups: [['clav clav shell .42', 'cleanGuitar chop shell .4'], ['cleanGuitar funk shell .42', 'organ sustain rh .28'], ['wurli soul rh .55', 'brass stabs rh .3']] },
      { id: 'minorslow', label: 'Minor blues', bpm: [62, 104], swing: [0.12, 0.3], drums: ['brushes', 'soul', 'bossa'], bass: ['bass walking', 'fingerBass soul', 'bass ballad'], chords: ['minorblues', 'minorblues', 'thrill', 'minorturn'], modes: ['minor'], color: 'seventh', made: 0.15,
        lineups: [['epiano soul piano .6', 'cleanGuitar chop shell .3'], ['organ sustain rh .36', 'cleanGuitar stabs shell .4'], ['piano ballad rh .55', 'strings sustain rh .2']] },
      { id: 'rumba', label: 'Blues rumba', bpm: [108, 136], drums: ['chacha', 'secondline', 'bolero'], bass: ['fingerBass tumbao', 'bass tumbao'], chords: ['blues', 'minorblues', 'quickblues'], modes: ['mixolydian', 'minor'], color: 'dom', made: 0.05,
        lineups: [['piano tresillo rh .5', 'cleanGuitar chop shell .4'], ['piano montuno rh .45'], ['cleanGuitar tresillo guitar .45', 'organ sustain rh .26']] },
      { id: 'porch', label: 'Porch blues', bpm: [84, 126], swing: [0.24, 0.36], drums: ['country', 'shuffle', 'train'], bass: ['bass twobeat', 'bass boogie'], chords: ['blues', 'eightbar', 'one7', 'bluesriff'], modes: ['mixolydian'], color: 'dom', made: 0.1,
        lineups: [['steel eighths guitar .5', 'harmonica swells shell .22'], ['steel arpMade guitar .55'], ['steel strum guitar .5', 'piano stabs rh .35']] },
    ],
  },
  {
    id: 'rock', label: 'Rock', about: 'Classic, hard, indie, punk, metal', keys: 'E A D G C B F# Bb',
    feels: [
      { id: 'classic', label: 'Classic rock', bpm: [98, 138], drums: ['rock', 'rock', 'hardrock'], bass: ['fingerBass drive', 'fingerBass riff8', 'fingerBass roots'], chords: ['mixo', 'one45', 'minorrock', 'pop', 'andalusian', 'four4'], modes: ['mixolydian', 'major', 'minor'], color: 'triad', made: 0.4, forms: ['A', 'AABB', 'AB'],
        lineups: [['crunchGuitar strum guitar .4', 'crunchGuitar power power .4'], ['crunchGuitar tresillo guitar .42', 'organ sustain rh .3'], ['driveGuitar power power .42', 'piano eighths rh .3'], ['crunchGuitar made power .46', 'cleanGuitar arpUpDown guitar .35']] },
      { id: 'hard', label: 'Hard rock', bpm: [96, 148], drums: ['hardrock', 'halftime', 'rock'], bass: ['fingerBass drive', 'fingerBass riff8'], chords: ['minorrock', 'powerfour', 'one', 'phrygianrock', 'mixo'], modes: ['minor', 'dorian', 'mixolydian'], color: 'triad', made: 0.5, forms: ['A', 'AB', 'AAB'],
        lineups: [['driveGuitar made power .45', 'driveGuitar power power .4'], ['driveGuitar chug power .45'], ['driveGuitar power power .45', 'organ sustain rh .24']] },
      { id: 'indie', label: 'Indie', bpm: [108, 164], drums: ['rock', 'disco', 'halftime', 'motown'], bass: ['fingerBass drive', 'fingerBass octaves8', 'fingerBass riff8'], chords: ['pop', 'minorpop', 'sixfour', 'royal', 'four4', 'dreamy'], modes: ['major', 'minor'], color: 'add', made: 0.5, forms: ['A', 'AB', 'AABB'],
        lineups: [['cleanGuitar strum16 guitar .42', 'cleanGuitar arpMade guitar .36'], ['cleanGuitar arpUpDown guitar .45', 'crunchGuitar strum guitar .34'], ['crunchGuitar eighths shell .4', 'synthLead arpMade rh .14'], ['cleanGuitar made shell .42', 'pad sustain rh .24']] },
      { id: 'punk', label: 'Punk', bpm: [162, 208], drums: ['punk'], bass: ['fingerBass drive'], chords: ['pop', 'one45', 'sixfour', 'minorrock', 'fifties'], modes: ['major', 'minor'], color: 'triad', made: 0.45, forms: ['A', 'AB'],
        lineups: [['driveGuitar eighths power .42'], ['driveGuitar eighths power .4', 'crunchGuitar power power .36'], ['crunchGuitar strum guitar .45']] },
      { id: 'metal', label: 'Metal', bpm: [112, 176], drums: ['metal', 'halftime', 'punk'], bass: ['fingerBass gallop', 'fingerBass drive'], chords: ['minorrock', 'phrygianrock', 'powerfour', 'one', 'epic'], modes: ['minor', 'phrygian', 'harmonicMinor'], color: 'triad', made: 0.5, forms: ['A', 'AB', 'AAB'], busy: [1, 2],
        lineups: [['driveGuitar gallop power .45', 'driveGuitar gallop power .4'], ['driveGuitar chug power .45', 'driveGuitar power power .36'], ['driveGuitar made power .45', 'strings sustain rh .22']] },
      { id: 'anthem', label: 'Half-time anthem', bpm: [66, 88], drums: ['halftime', 'rock'], bass: ['fingerBass drive', 'fingerBass sub'], chords: ['sixfour', 'pop', 'epic', 'four4', 'minorpop'], modes: ['major', 'minor'], color: 'add', made: 0.45, forms: ['A', 'AB'],
        lineups: [['driveGuitar power power .4', 'cleanGuitar arpMade guitar .4'], ['piano eighths piano .42', 'driveGuitar power power .3'], ['cleanGuitar arpUpDown guitar .42', 'strings sustain rh .26']] },
      { id: 'southern', label: 'Southern rock', bpm: [92, 128], swing: [0, 0.14], drums: ['rock', 'shuffle', 'halftime'], bass: ['fingerBass boogie', 'fingerBass riff8', 'fingerBass motown'], chords: ['mixo', 'one45', 'one7', 'bluesriff'], modes: ['mixolydian', 'major'], color: 'triad', made: 0.35, forms: ['A', 'AB'],
        lineups: [['crunchGuitar strum guitar .42', 'piano stabs rh .4'], ['steel strum guitar .42', 'crunchGuitar made shell .4'], ['crunchGuitar tresillo guitar .42', 'organ sustain rh .3']] },
      { id: 'six8', label: 'Rock ballad in 6/8', meter: [[6, 8], [12, 8]], bpm: [84, 126], drums: ['halftime', 'popballad', 'rock'], bass: ['fingerBass roots', 'fingerBass root5'], chords: ['fifties', 'sixfour', 'andalusian', 'minorpop', 'epic'], modes: ['major', 'minor'], color: 'add', made: 0.4, forms: ['A', 'AB'],
        lineups: [['cleanGuitar arpUpDown guitar .45', 'organ sustain rh .28'], ['piano arpUpDown piano .45', 'driveGuitar power power .28'], ['crunchGuitar beats guitar .42', 'strings sustain rh .24']] },
    ],
  },
  {
    id: 'pop', label: 'Pop', about: 'Piano, acoustic, synth and dance pop', keys: 'C G D A E F Bb Eb Ab',
    feels: [
      { id: 'pianopop', label: 'Piano pop', bpm: [84, 126], drums: ['rock', 'popballad', 'motown'], bass: ['fingerBass roots', 'fingerBass drive', 'fingerBass motown'], chords: ['pop', 'sixfour', 'fifties', 'royal', 'four4', 'canon', 'minorfour'], modes: ['major'], color: 'add', made: 0.45, forms: ['A', 'AABB', 'AB'],
        lineups: [['piano eighths rh .45', 'strings sustain rh .22'], ['piano made rh .5', 'cleanGuitar chop shell .3'], ['piano beats piano .45', 'steel strum guitar .3']] },
      { id: 'acoustic', label: 'Acoustic', bpm: [76, 124], swing: [0, 0.1], drums: ['popballad', 'train', 'country', 'rock'], bass: ['bass roots', 'fingerBass root5', 'bass twobeat'], chords: ['pop', 'four4', 'canon', 'fifties', 'minorfour', 'sixfour', 'folk'], modes: ['major', 'mixolydian'], color: 'add', made: 0.45, forms: ['A', 'AABB', 'AB'],
        lineups: [['steel strum guitar .5'], ['steel slap guitar .45', 'piano ballad rh .32'], ['nylon arpMade guitar .6', 'strings swells rh .22'], ['steel arpMade guitar .55', 'steel strum guitar .3']] },
      { id: 'synthpop', label: 'Synth pop', bpm: [102, 128], kit: ['drumsElectro'], drums: ['synthwave', 'disco', 'house'], bass: ['synthBass octaves8', 'synthBass drive', 'synthBass offbeats'], chords: ['sixfour', 'royal', 'minorpop', 'pop', 'dreamy'], modes: ['major', 'minor'], color: 'add', made: 0.5, forms: ['A', 'AB', 'AABB'],
        lineups: [['epiano2 made rh .45', 'synthLead arpMade rh .16'], ['pad sustain piano .4', 'epiano2 arpMade rh .4'], ['synthLead house rh .18', 'pad sustain rh .32']] },
      { id: 'dance', label: 'Dance pop', bpm: [112, 128], kit: ['drums', 'drumsElectro'], drums: ['disco', 'house'], bass: ['fingerBass octaves8', 'synthBass riff16', 'fingerBass funk'], chords: ['sixfour', 'minorpop', 'royal', 'disco4', 'andalusian'], modes: ['minor', 'major'], color: 'seventh', made: 0.45, forms: ['A', 'AB'],
        lineups: [['piano house rh .45', 'strings sustain rh .22'], ['cleanGuitar funk shell .42', 'epiano2 house rh .4'], ['cleanGuitar strum16 shell .4', 'brass stabs rh .28']] },
      { id: 'slowdance', label: 'Slow dance in 12/8', meter: [[12, 8]], bpm: [88, 120], drums: ['popballad', 'motown'], bass: ['bass root5', 'fingerBass roots'], chords: ['fifties', 'fifties', 'minorfour', 'canon', 'pop'], modes: ['major'], color: 'triad', made: 0.3, forms: ['A', 'AABA'],
        lineups: [['piano arpUpDown rh .5', 'strings sustain rh .2'], ['cleanGuitar arpUpDown guitar .45', 'organ sustain rh .24'], ['piano beats rh .45', 'choir sustain rh .22']] },
    ],
  },
  {
    id: 'funk', label: 'Funk', about: 'One-chord grooves, clav, New Orleans, afrobeat', keys: 'E D A G C F Bb Eb',
    feels: [
      { id: 'tight', label: 'Tight funk', bpm: [94, 116], drums: ['funk'], bass: ['fingerBass funk', 'fingerBass riff16', 'slapBass funk'], chords: ['one7', 'one', 'dorian', 'funkblues', 'halfup'], modes: ['mixolydian', 'dorian'], color: 'ninth', made: 0.4, forms: ['A', 'AAB', 'AB'], busy: [1, 1, 2],
        lineups: [['cleanGuitar funk shell .45', 'brass stabs rh .3'], ['cleanGuitar scratch shell .45', 'muteGuitar funk shell .4'], ['clav clav shell .42', 'cleanGuitar upstroke shell .36'], ['organ stabs rh .38', 'cleanGuitar funk shell .42']] },
      { id: 'clavjam', label: 'Clav jam', bpm: [84, 106], drums: ['funk', 'soul', 'hiphop'], bass: ['fingerBass riff16', 'synthBass funk', 'fingerBass funk'], chords: ['one', 'dorian', 'dorianup', 'one7'], modes: ['dorian', 'minor'], color: 'ninth', made: 0.4, forms: ['A', 'AAB'],
        lineups: [['clav clav rh .42', 'epiano sustain rh .34'], ['clav made shell .44', 'organ sustain rh .24'], ['clav clav shell .42', 'muteGuitar made shell .4']] },
      { id: 'discofunk', label: 'Disco funk', bpm: [106, 124], drums: ['disco'], bass: ['fingerBass octaves8', 'slapBass riff16', 'fingerBass funk'], chords: ['disco4', 'dorian', 'neosoul', 'minorpop', 'gtr251'], modes: ['minor', 'dorian', 'major'], color: 'ninth', made: 0.45, forms: ['A', 'AB', 'AABB'],
        lineups: [['cleanGuitar strum16 shell .42', 'strings swells rh .24'], ['cleanGuitar funk shell .42', 'epiano house rh .42'], ['epiano made rh .5', 'cleanGuitar funk shell .36']] },
      { id: 'nola', label: 'New Orleans', bpm: [88, 116], swing: [0.08, 0.2], drums: ['secondline'], bass: ['fingerBass tumbao', 'fingerBass riff16', 'bass funk'], chords: ['one7', 'blues', 'eightbar', 'mixo'], modes: ['mixolydian'], color: 'dom', made: 0.25, forms: ['A', 'AAB'],
        lineups: [['piano tresillo rh .5', 'brass stabs rh .3'], ['piano montuno piano .45'], ['organ made rh .38', 'brass made rh .28']] },
      { id: 'slowjam', label: 'Slow thick funk', bpm: [70, 92], drums: ['funk', 'hiphop', 'soul'], bass: ['slapBass riff16', 'synthBass funk', 'fingerBass vamp'], chords: ['one', 'one7', 'dorian', 'halfup'], modes: ['dorian', 'mixolydian'], color: 'ninth', made: 0.4, forms: ['A', 'AAB'],
        lineups: [['epiano soul piano .55', 'clav made shell .34'], ['wurli made rh .52', 'cleanGuitar chop shell .34'], ['organ sustain rh .32', 'cleanGuitar made shell .42']] },
      { id: 'afrobeat', label: 'Afrobeat', bpm: [98, 124], drums: ['afrobeat'], bass: ['fingerBass riff16', 'fingerBass riff8', 'fingerBass vamp'], chords: ['one', 'dorian', 'one7', 'minorfour2'], modes: ['dorian', 'minor'], color: 'seventh', made: 0.3, forms: ['A', 'AAB'],
        lineups: [['muteGuitar made shell .45', 'cleanGuitar made shell .36', 'brass stabs rh .26'], ['cleanGuitar arpMade shell .42', 'organ sustain rh .28'], ['wurli made rh .5', 'muteGuitar arpMade shell .42']] },
    ],
  },
  {
    id: 'soul', label: 'Soul and R&B', about: 'Neo-soul, Motown, gospel, smooth', keys: 'Eb Ab Db Bb F C G E',
    feels: [
      { id: 'neosoul', label: 'Neo-soul', bpm: [66, 92], swing: [0, 0.18], drums: ['soul', 'hiphop'], bass: ['fingerBass soul', 'fingerBass riff16', 'synthBass sub'], chords: ['neosoul', 'dorianup', 'gospel', 'gtr251', 'chrommed', 'dorian'], modes: ['major', 'dorian', 'minor'], color: 'ninth', made: 0.55, forms: ['A', 'A', 'AB'],
        lineups: [['epiano soul piano .62', 'cleanGuitar chop shell .3'], ['wurli lazy piano .6', 'cleanGuitar arpMade shell .3'], ['epiano made rh .6', 'pad sustain rh .2'], ['cleanGuitar soul shell .48', 'epiano sustain rh .36']] },
      { id: 'motor', label: 'Motown stomp', bpm: [104, 132], swing: [0, 0.14], drums: ['motown'], bass: ['fingerBass motown'], chords: ['pop', 'fifties', 'mixo', 'soul4', 'descend', 'minorpop'], modes: ['major', 'mixolydian'], color: 'triad', made: 0.45, forms: ['A', 'AABA', 'AB'],
        lineups: [['piano eighths rh .45', 'cleanGuitar chop shell .4'], ['cleanGuitar chop shell .46', 'brass stabs rh .3', 'vibes swells rh .24'], ['organ sustain rh .32', 'cleanGuitar upstroke shell .38']] },
      { id: 'southsoul', label: 'Southern soul', bpm: [84, 116], swing: [0, 0.1], drums: ['rock', 'soul', 'motown'], bass: ['fingerBass motown', 'fingerBass soul', 'fingerBass riff8'], chords: ['soul4', 'mixo', 'one45', 'descend', 'gospel'], modes: ['major', 'mixolydian'], color: 'triad', made: 0.45, forms: ['A', 'AB', 'AAB'],
        lineups: [['cleanGuitar chop shell .44', 'organ sustain rh .32', 'brass stabs rh .28'], ['wurli soul rh .55', 'cleanGuitar arpMade shell .32'], ['piano made rh .48', 'organ sustain rh .3']] },
      { id: 'gospel', label: 'Gospel in 6/8', meter: [[6, 8], [12, 8]], bpm: [92, 132], drums: ['soul', 'popballad', 'motown'], bass: ['fingerBass root5', 'fingerBass roots'], chords: ['gospel', 'fifties', 'descend', 'soul4', 'minorfour'], modes: ['major'], color: 'seventh', made: 0.4, forms: ['A', 'AABA', 'AB'],
        lineups: [['organ sustain rh .38', 'piano beats rh .45'], ['piano arpUpDown piano .48', 'choir sustain rh .24'], ['wurli beats rh .52', 'organ sustain rh .28']] },
      { id: 'smooth', label: 'Smooth R&B', bpm: [60, 100], kit: ['drums', 'drumsElectro', 'drumsLofi'], drums: ['soul', 'trap', 'hiphop', 'popballad'], bass: ['synthBass sub', 'fingerBass soul', 'fingerBass ballad'], chords: ['neosoul', 'royal', 'chrommed', 'gtr251', 'circle'], modes: ['major', 'minor'], color: 'ninth', made: 0.55, forms: ['A', 'AB', 'AABB'],
        lineups: [['epiano2 ballad piano .5', 'nylon arpMade shell .4'], ['epiano lazy piano .6', 'strings swells rh .2'], ['nylon arpMade guitar .6', 'pad sustain rh .24']] },
    ],
  },
  {
    id: 'jazz', label: 'Jazz', about: 'Swing, ballads, waltzes, modal, organ trio', keys: FLAT,
    feels: [
      { id: 'medium', label: 'Medium swing', bpm: [112, 168], swing: [0.26, 0.34], drums: ['swing'], bass: ['bass walking', 'bass walking', 'bass twobeat'], chords: ['251', 'jazzblues', 'circle', 'turnaround', 'rhythm', 'minor251', 'autumn', 'ladybird', 'iiVs'], modes: ['major', 'major', 'minor'], color: 'jazz', made: 0.45, forms: ['A', 'AABA', 'AB', 'AAB'],
        lineups: [['piano jazz rh .6'], ['jazzGuitar jazz shell .6'], ['piano jazz piano .52', 'vibes swells shell .22'], ['jazzGuitar beats shell .5', 'piano jazz rh .42']] },
      { id: 'up', label: 'Up-tempo', bpm: [184, 256], swing: [0.14, 0.24], drums: ['swing'], bass: ['bass walking'], chords: ['rhythm', '251', 'giant', 'circle', 'jazzblues', 'minor251', 'iiVs'], modes: ['major', 'minor'], color: 'jazz', made: 0.35, forms: ['A', 'AABA'],
        lineups: [['piano jazz rh .55'], ['jazzGuitar jazz shell .55'], ['piano charleston rh .52', 'brass stabs shell .22']] },
      { id: 'ballad', label: 'Ballad', bpm: [54, 76], swing: [0.18, 0.3], drums: ['brushes'], bass: ['bass ballad', 'bass twobeat'], chords: ['circle', 'turnaround', '251', 'minor251', 'ladybird', 'autumn', 'chrommed', 'minorfour'], modes: ['major', 'minor'], color: 'jazz', made: 0.5, forms: ['A', 'AABA', 'AB'],
        lineups: [['epiano ballad piano .6'], ['piano ballad piano .55', 'strings swells rh .2'], ['jazzGuitar ballad guitar .6'], ['jazzGuitar lazy shell .55', 'vibes swells rh .28']] },
      { id: 'waltz', label: 'Jazz waltz', meter: [[3, 4]], bpm: [126, 186], swing: [0.24, 0.32], drums: ['swing', 'brushes'], bass: ['bass root5', 'bass walking'], chords: ['circle', '251', 'minor251', 'dorian', 'autumn', 'favorite'], modes: ['major', 'minor', 'dorian'], color: 'jazz', made: 0.45, forms: ['A', 'AABA', 'AB'],
        lineups: [['piano charleston rh .55'], ['jazzGuitar charleston shell .55', 'vibes swells rh .25'], ['epiano jazz rh .56']] },
      { id: 'organ', label: 'Organ trio', bpm: [108, 150], swing: [0.22, 0.33], drums: ['shuffle', 'swing', 'soul'], bass: ['synthBass walking', 'fingerBass walking', 'fingerBass boogie'], chords: ['jazzblues', 'blues', 'one7', 'minorblues', 'dorian', 'turnaround'], modes: ['mixolydian', 'dorian'], color: 'ninth', made: 0.3, forms: ['A', 'AAB'],
        lineups: [['organ jazz rh .4', 'jazzGuitar chop shell .42'], ['organ sustain rh .34', 'jazzGuitar jazz shell .5'], ['organ stabs rh .4']] },
      { id: 'modal', label: 'Modal', bpm: [108, 176], swing: [0.18, 0.3], drums: ['swing', 'fusion'], bass: ['bass walking', 'bass vamp'], chords: ['modal', 'one', 'dorian', 'lydian', 'maiden', 'phrygian'], modes: ['dorian', 'lydian', 'phrygian'], color: 'seventh', made: 0.35, forms: ['A', 'AABA', 'AB'],
        lineups: [['piano jazz shell .55'], ['piano charleston piano .5', 'brass swells shell .2'], ['epiano made shell .56'], ['jazzGuitar jazz shell .55', 'vibes swells rh .28']] },
      { id: 'pompe', label: 'Hot club', bpm: [148, 224], swing: [0.08, 0.2], drums: ['brushes', 'country'], bass: ['bass twobeat', 'bass walking'], chords: ['minorturn', 'rhythm', 'minorblues', 'circle', 'sixes', 'minor251'], modes: ['minor', 'major'], color: 'seventh', made: 0.35, forms: ['A', 'AABA'],
        lineups: [['steel beats guitar .48', 'steel beats shell .3'], ['steel beats guitar .5', 'accordion swells rh .2'], ['steel beats guitar .48', 'violin swells shell .18']] },
      { id: 'five', label: 'Swing in 5', meter: [[5, 4]], bpm: [132, 178], swing: [0.2, 0.3], drums: ['swing'], bass: ['bass root5', 'bass vamp'], chords: ['one', 'dorian', 'minor251', 'minorfour2'], modes: ['minor', 'dorian'], color: 'seventh', made: 0.35, forms: ['A', 'AB'],
        lineups: [['piano charleston rh .55'], ['jazzGuitar charleston shell .55', 'piano jazz rh .4']] },
    ],
  },
  {
    id: 'latin', label: 'Latin', about: 'Bossa, samba, cha-cha, salsa, bolero', keys: 'C F G D A Bb E',
    feels: [
      { id: 'bossa', label: 'Bossa nova', bpm: [112, 148], drums: ['bossa'], bass: ['bass bossa'], chords: ['circle', '251', 'turnaround', 'minor251', 'ipanema', 'autumn', 'minorfour'], modes: ['major', 'minor'], color: 'jazz', made: 0.5, forms: ['A', 'AABA', 'AB'],
        lineups: [['nylon bossa guitar .75', 'epiano sustain rh .22'], ['nylon bossa guitar .75'], ['epiano bossa rh .52', 'nylon arpMade guitar .45'], ['nylon tresillo guitar .7', 'strings swells rh .18']] },
      { id: 'samba', label: 'Samba', bpm: [92, 116], drums: ['samba'], bass: ['bass samba', 'fingerBass samba'], chords: ['circle', '251', 'turnaround', 'ipanema', 'minor251'], modes: ['major', 'minor'], color: 'jazz', made: 0.5, forms: ['A', 'AABA', 'AB'],
        lineups: [['nylon made guitar .72', 'flute swells shell .14'], ['nylon tresillo guitar .7', 'epiano made rh .4'], ['piano montuno rh .42', 'nylon bossa guitar .55']] },
      { id: 'chacha', label: 'Cha-cha', bpm: [108, 128], drums: ['chacha'], bass: ['bass tumbao', 'fingerBass tumbao'], chords: ['dorian', 'minor251', 'andalusian', 'one7', 'mixo'], modes: ['minor', 'dorian', 'mixolydian'], color: 'seventh', made: 0.4, forms: ['A', 'AAB'],
        lineups: [['piano montuno rh .5'], ['organ montuno rh .38', 'cleanGuitar chop shell .36'], ['piano tresillo rh .5', 'brass stabs rh .28']] },
      { id: 'salsa', label: 'Salsa', bpm: [88, 106], drums: ['salsa'], bass: ['bass tumbao', 'fingerBass tumbao'], chords: ['one45', 'minor251', 'andalusian', 'dorian', 'minorpop', 'mixo'], modes: ['minor', 'major'], color: 'seventh', made: 0.4, forms: ['A', 'AAB', 'AB'], busy: [1, 2],
        lineups: [['piano montuno piano .5', 'brass stabs rh .3'], ['piano montuno rh .5'], ['piano montuno rh .48', 'vibes tresillo shell .28']] },
      { id: 'bolero', label: 'Bolero', bpm: [80, 108], drums: ['bolero'], bass: ['bass ballad', 'bass bossa'], chords: ['minor251', 'circle', 'andalusian', 'minorturn', 'minorfour'], modes: ['minor', 'major'], color: 'seventh', made: 0.45, forms: ['A', 'AABA', 'AB'],
        lineups: [['nylon arpMade guitar .7', 'strings swells rh .2'], ['nylon arpUpDown guitar .7', 'piano ballad rh .34'], ['piano arpMade rh .46', 'nylon ballad guitar .5']] },
      { id: 'six', label: 'Afro-Cuban 6/8', meter: [[12, 8]], bpm: [138, 190], drums: ['chacha', 'fusion'], bass: ['bass root5', 'bass synco'], chords: ['one', 'minorblues', 'dorian', 'modal'], modes: ['minor', 'dorian'], color: 'seventh', made: 0.3, forms: ['A', 'AB'],
        lineups: [['piano charleston rh .52'], ['epiano offbeat rh .5', 'vibes swells rh .26']] },
    ],
  },
  {
    id: 'reggae', label: 'Reggae and ska', about: 'One drop, rockers, dub, ska', keys: 'G A D C E F Bb',
    feels: [
      { id: 'onedrop', label: 'One drop', bpm: [66, 84], swing: [0.12, 0.26], drums: ['reggae'], bass: ['fingerBass reggae'], chords: ['minorpop', 'mixo', 'dorian', 'pop', 'one45', 'minorfour2', 'two'], modes: ['major', 'minor', 'dorian'], color: 'triad', made: 0.45, forms: ['A', 'AB', 'AABB'],
        lineups: [['cleanGuitar offbeat shell .5', 'organ bubble rh .35'], ['piano offbeat rh .45', 'organ bubble rh .32', 'muteGuitar arpMade shell .32'], ['cleanGuitar upstroke shell .5', 'clav made shell .26']] },
      { id: 'rockers', label: 'Rockers', bpm: [70, 92], swing: [0, 0.16], drums: ['rockers'], bass: ['fingerBass rockers', 'fingerBass reggae'], chords: ['dorian', 'minorpop', 'one', 'minorfour2', 'two'], modes: ['minor', 'dorian'], color: 'triad', made: 0.4, forms: ['A', 'AB'],
        lineups: [['cleanGuitar offbeat shell .5', 'organ bubble rh .35', 'brass stabs rh .2'], ['wurli offbeat rh .5', 'muteGuitar made shell .36'], ['piano offbeat rh .45', 'organ bubble rh .34']] },
      { id: 'dub', label: 'Dub', bpm: [62, 78], swing: [0.08, 0.2], kit: ['drums', 'drumsLofi'], drums: ['reggae', 'rockers', 'halftime'], bass: ['synthBass reggae', 'fingerBass reggae', 'synthBass sub'], chords: ['one', 'two', 'minorfour2', 'dorian'], modes: ['minor', 'dorian'], color: 'triad', made: 0.3, forms: ['A'],
        lineups: [['cleanGuitar chop shell .4'], ['organ bubble rh .34', 'pad sustain rh .22'], ['epiano upstroke rh .45', 'accordion swells shell .2']] },
      { id: 'ska', label: 'Ska', bpm: [132, 176], drums: ['ska'], bass: ['fingerBass ska', 'bass walking'], chords: ['one45', 'fifties', 'pop', 'minorpop', 'blues'], modes: ['major', 'minor'], color: 'triad', made: 0.4, forms: ['A', 'AABA', 'AB'],
        lineups: [['cleanGuitar offbeat shell .5', 'brass stabs rh .3'], ['piano offbeat rh .45', 'organ bubble rh .3', 'brass made rh .24'], ['crunchGuitar offbeat shell .42', 'organ sustain rh .24']] },
    ],
  },
  {
    id: 'country', label: 'Country and folk', about: 'Train beats, honky-tonk, bluegrass, folk', keys: 'G D A C E F',
    feels: [
      { id: 'train', label: 'Train beat', bpm: [96, 132], drums: ['train'], bass: ['bass twobeat', 'fingerBass twobeat'], chords: ['one45', 'four4', 'folk', 'countryturn', 'mixo'], modes: ['major', 'mixolydian'], color: 'triad', made: 0.45, forms: ['A', 'AABA', 'AB'],
        lineups: [['steel boomchuck guitar .45', 'cleanGuitar arpMade shell .36'], ['muteGuitar arpMade power .45', 'steel boomchuck guitar .38'], ['steel boomchuck guitar .45', 'piano stabs rh .34']] },
      { id: 'honky', label: 'Honky-tonk', bpm: [104, 148], swing: [0.2, 0.33], drums: ['country', 'shuffle'], bass: ['bass twobeat', 'bass walking'], chords: ['one45', 'countryturn', 'fifties', 'folk', 'sixes'], modes: ['major'], color: 'triad', made: 0.4, forms: ['A', 'AABA', 'AB'],
        lineups: [['piano stabs rh .48', 'steel boomchuck guitar .42'], ['cleanGuitar chop shell .44', 'piano made rh .4'], ['steel chop guitar .45', 'violin swells shell .16']] },
      { id: 'bluegrass', label: 'Bluegrass', bpm: [96, 138], drums: ['train', 'country'], bass: ['bass twobeat'], chords: ['one45', 'folk', 'mixo', 'four4'], modes: ['major', 'mixolydian'], color: 'triad', made: 0.4, forms: ['AABB', 'A', 'AB'],
        lineups: [['banjo arpMade guitar .5', 'steel boomchuck guitar .4'], ['banjo arpUpDown guitar .46', 'steel boomchuck guitar .42'], ['steel strum16 guitar .42', 'violin swells shell .16']] },
      { id: 'cwaltz', label: 'Country waltz', meter: [[3, 4]], bpm: [92, 146], drums: ['country', 'popballad'], bass: ['bass root5', 'bass roots'], chords: ['one45', 'fifties', 'countryturn', 'folk', 'canon'], modes: ['major'], color: 'triad', made: 0.4, forms: ['A', 'AABA', 'AB'],
        lineups: [['steel beats guitar .45', 'violin swells shell .16'], ['steel arpUpDown guitar .5', 'accordion swells rh .22'], ['piano beats rh .44', 'steel arpMade guitar .38']] },
      { id: 'folk', label: 'Fingerpicked folk', bpm: [72, 112], drums: ['popballad', 'country', 'train'], bass: ['bass roots', 'bass twobeat'], chords: ['folk', 'four4', 'canon', 'andalusian', 'minorpop', 'dreamy'], modes: ['major', 'minor', 'dorian'], color: 'add', made: 0.5, forms: ['A', 'AB', 'AABB'],
        lineups: [['steel arpMade guitar .6'], ['nylon arpMade guitar .7', 'cello swells shell .2'], ['steel arpUpDown guitar .55', 'accordion swells rh .18']] },
    ],
  },
  {
    id: 'jfusion', label: 'Jazz fusion', about: 'Bright Japanese fusion, high-speed fusion, open skies, kart races', keys: 'E A D G C F Bb Eb Ab B',
    feels: [
      { id: 'sunny', label: 'Bright Japanese fusion', bpm: [118, 146], drums: ['citysixteens', 'citysixteens', 'racing'], bass: ['slapBass slappop', 'fingerBass pushing', 'slapBass pushing', 'fingerBass octaves8'], chords: ['sunny', 'sunny', 'royal', 'liftoff', 'climbing', 'horizon', 'gtr251'], modes: ['major', 'major', 'lydian'], color: 'ninth', made: 0.25, forms: ['ABC', 'AABC', 'ABABCB', 'AB'], lift: [3, 8, 1, 5], busy: [1, 1, 2],
        lineups: [['epiano2 pushes rh .46', 'cleanGuitar funk shell .32', 'brass hits rh .24'], ['epiano2 made piano .46', 'synthLead swells shell .1', 'cleanGuitar arpMade shell .3'], ['piano pushes rh .46', 'cleanGuitar funk shell .32', 'pad sustain rh .16'], ['cleanGuitar strum16 shell .4', 'epiano2 sustain rh .32', 'brass hits rh .22']] },
      { id: 'highspeed', label: 'High-speed fusion', bpm: [138, 172], drums: ['racing', 'fusion', 'citysixteens'], bass: ['fingerBass riff16', 'slapBass slappop', 'fingerBass pushing'], chords: ['chase', 'nightdrive', 'dorianup', 'minorrock', 'halfup'], modes: ['minor', 'dorian', 'dorian'], color: 'ninth', made: 0.55, forms: ['ABC', 'AABC', 'ABABCB', 'AAB'], lift: [3, 1, 2, 5], busy: [2, 2, 1],
        lineups: [['driveGuitar made shell .36', 'epiano2 pushes rh .4', 'brass hits rh .22'], ['crunchGuitar made power .4', 'organ sustain rh .26', 'synthLead arpMade shell .1'], ['epiano pushes rh .5', 'driveGuitar hits power .34', 'brass hits shell .22'], ['piano made rh .46', 'crunchGuitar chug power .34']] },
      { id: 'nightdrive', label: 'Night drive', bpm: [98, 120], drums: ['citysixteens', 'disco', 'funk'], bass: ['slapBass pushing', 'fingerBass octaves8', 'fingerBass pushing', 'slapBass slappop'], chords: ['citynight', 'citynight', 'nightdrive', 'sunny', 'chrommed', 'chase'], modes: ['major', 'minor'], color: 'ninth', made: 0.25, forms: ['AB', 'ABC', 'ABABCB', 'AABC'], lift: [1, 3, 2],
        lineups: [['epiano soul piano .5', 'cleanGuitar funk shell .34', 'strings swells rh .18'], ['epiano2 pushes rh .46', 'cleanGuitar strum16 shell .34', 'brass hits rh .2'], ['epiano charleston rh .52', 'muteGuitar arpMade shell .36', 'pad sustain rh .16']] },
      { id: 'openroad', label: 'Open skies', bpm: [126, 168], drums: ['openride', 'openride', 'samba'], bass: ['fingerBass open', 'bass open', 'fingerBass samba'], chords: ['horizon', 'pedal', 'liftoff', 'lydian', 'descend', 'maiden'], modes: ['major', 'lydian', 'major'], color: 'ninth', made: 0.45, forms: ['AAB', 'AABC', 'AABACA', 'ABC'], lift: [3, 8, 10, 5], busy: [1, 1, 0],
        lineups: [['piano floating piano .5', 'steel strum guitar .36', 'choir swells rh .16'], ['jazzGuitar floating shell .54', 'piano arpMade rh .36', 'pad sustain rh .2'], ['steel strum16 guitar .44', 'piano floating rh .44', 'pad sustain rh .18'], ['piano floating rh .5', 'strings sustain rh .16', 'jazzGuitar arpMade shell .36']] },
      { id: 'openwaltz', label: 'Open skies in 3 and 6', meter: [[3, 4], [6, 8], [6, 4]], bpm: [132, 172], drums: ['openride'], bass: ['fingerBass open', 'bass open', 'bass root5'], chords: ['horizon', 'pedal', 'liftoff', 'lydian', 'dreamy'], modes: ['major', 'lydian'], color: 'ninth', made: 0.5, forms: ['AAB', 'AABC', 'ABC'], lift: [3, 8, 5],
        lineups: [['piano floating piano .5', 'nylon arpMade guitar .5'], ['jazzGuitar floating shell .54', 'choir swells rh .16'], ['steel arpMade guitar .48', 'piano floating rh .42', 'pad sustain rh .16']] },
      { id: 'kart', label: 'Kart race', bpm: [148, 182], drums: ['racing', 'racing', 'citysixteens'], bass: ['slapBass slappop', 'slapBass octaves8', 'fingerBass pushing', 'slapBass riff8'], chords: ['homestretch', 'homestretch', 'sunny', 'mixo', 'liftoff', 'royal'], modes: ['major', 'mixolydian', 'major'], color: 'seventh', made: 0.2, forms: ['ABC', 'ABABCB', 'AABC', 'AABB'], lift: [1, 2, 3, 5], busy: [2, 1, 2],
        lineups: [['organ pushes rh .34', 'brass hits rh .28', 'cleanGuitar funk shell .32'], ['piano pushes rh .46', 'brass hits rh .28', 'crunchGuitar eighths power .3'], ['epiano2 made rh .46', 'synthLead arpMade shell .11', 'brass hits rh .26'], ['clav clav rh .4', 'brass hits rh .28', 'organ sustain rh .24']] },
      { id: 'kartbeach', label: 'Kart race by the sea', bpm: [122, 156], drums: ['samba', 'salsa', 'racing', 'ska'], bass: ['fingerBass samba', 'slapBass tumbao', 'fingerBass pushing'], chords: ['sunny', 'royal', 'homestretch', 'one45', 'dreamy', 'four4'], modes: ['major', 'mixolydian'], color: 'seventh', made: 0.35, forms: ['AB', 'ABC', 'AABC', 'ABABCB'], lift: [2, 5, 3], busy: [1, 2],
        lineups: [['marimba made rh .5', 'steel slap guitar .38', 'brass hits rh .22'], ['piano montuno rh .44', 'brass hits rh .26', 'marimba arpMade rh .34'], ['steel upstroke guitar .44', 'organ bubble rh .3', 'marimba arpMade rh .36'], ['accordion pushes rh .32', 'steel strum guitar .4']] },
      { id: 'kartnight', label: 'Kart race at midnight', bpm: [136, 170], kit: ['drums', 'drumsElectro'], drums: ['racing', 'dnb', 'house'], bass: ['synthBass riff16', 'slapBass slappop', 'synthBass octaves8'], chords: ['chase', 'minorpop', 'nightdrive', 'powerfour', 'epic'], modes: ['minor', 'dorian'], color: 'seventh', made: 0.45, forms: ['ABC', 'ABABCB', 'AABC'], lift: [3, 1, 2], busy: [1, 2],
        lineups: [['epiano2 pushes rh .46', 'synthLead arpMade shell .12', 'pad sustain rh .18'], ['organ pushes rh .32', 'driveGuitar hits power .34', 'synthLead arpUpDown shell .1'], ['piano house rh .44', 'pad sustain rh .2', 'brass hits rh .22']] },
      { id: 'sixteen', label: 'Sixteenth fusion', bpm: [96, 124], drums: ['fusion', 'funk'], bass: ['slapBass riff16', 'fingerBass funk', 'fingerBass riff16'], chords: ['dorianup', 'one7', 'chrommed', 'lydian', 'giant', 'halfup'], modes: ['dorian', 'lydian', 'mixolydian'], color: 'ninth', made: 0.6, forms: ['A', 'AB', 'AABB'], busy: [1, 2],
        lineups: [['epiano made piano .56', 'cleanGuitar funk shell .32'], ['epiano2 clav rh .46', 'synthLead swells shell .12'], ['crunchGuitar made shell .4', 'epiano soul rh .44']] },
      { id: 'latinfusion', label: 'Latin fusion', bpm: [104, 132], drums: ['samba', 'salsa', 'fusion'], bass: ['fingerBass samba', 'slapBass tumbao', 'fingerBass tumbao'], chords: ['dorianup', 'dorian', 'andalusian', 'minor251', 'chrommed'], modes: ['minor', 'dorian'], color: 'ninth', made: 0.5, forms: ['A', 'AB', 'AAB'],
        lineups: [['epiano montuno rh .5', 'cleanGuitar arpMade shell .3'], ['piano montuno rh .46', 'pad sustain rh .2'], ['nylon made guitar .68', 'epiano2 sustain rh .3']] },
    ],
  },
  {
    id: 'fusion', label: 'Prog and odd meters', about: 'Sevens, fives and longer', keys: 'E D A C G F# Bb',
    feels: [
      { id: 'seven', label: 'Fusion in 7', meter: [[7, 8], [7, 4]], bpm: [116, 164], drums: ['fusion', 'rock', 'funk'], bass: ['fingerBass synco', 'fingerBass riff8', 'fingerBass vamp'], chords: ['one', 'dorian', 'minorrock', 'lydian', 'dorianup', 'minorfour2'], modes: ['dorian', 'lydian', 'minor'], color: 'ninth', made: 0.5, forms: ['A', 'AB', 'AAB'],
        lineups: [['epiano charleston piano .58', 'cleanGuitar arpMade shell .34'], ['crunchGuitar made shell .42', 'epiano sustain rh .36'], ['cleanGuitar arpUpDown guitar .42', 'synthLead swells shell .12']] },
      { id: 'fivefour', label: 'Prog in 5', meter: [[5, 4], [5, 8], [10, 8]], bpm: [104, 156], drums: ['rock', 'fusion', 'halftime'], bass: ['fingerBass riff8', 'fingerBass synco', 'fingerBass drive'], chords: ['minorrock', 'epic', 'lydian', 'one', 'phrygianrock'], modes: ['minor', 'dorian', 'lydian'], color: 'add', made: 0.55, forms: ['A', 'AB', 'AAB'],
        lineups: [['crunchGuitar made power .44', 'organ sustain rh .28'], ['cleanGuitar arpMade guitar .44', 'driveGuitar power power .3'], ['epiano arpMade rh .5', 'strings sustain rh .22']] },
      { id: 'odd', label: 'Long odd meters', meter: [[9, 8], [11, 8], [13, 8], [15, 8]], bpm: [132, 188], drums: ['fusion', 'rock', 'afrobeat'], bass: ['fingerBass synco', 'fingerBass roots', 'fingerBass riff8'], chords: ['one', 'two', 'lydian', 'dorian', 'phrygianrock'], modes: ['dorian', 'minor', 'phrygian', 'lydian'], color: 'add', made: 0.5, forms: ['A', 'AB'],
        lineups: [['cleanGuitar arpMade guitar .44', 'epiano charleston rh .42'], ['crunchGuitar beats power .44', 'cleanGuitar arpUpDown shell .34'], ['marimba arpMade rh .55', 'pad sustain rh .24']] },
    ],
  },
  {
    id: 'hiphop', label: 'Lo-fi and hip-hop', about: 'Dusty loops, boom bap, trap', keys: 'C D F Eb Ab G A Bb',
    feels: [
      { id: 'lofi', label: 'Lo-fi', bpm: [66, 88], swing: [0.1, 0.26], kit: ['drumsLofi'], drums: ['hiphop', 'soul'], bass: ['fingerBass sub', 'bass ballad', 'synthBass sub'], chords: ['neosoul', '251', 'chrommed', 'gtr251', 'turnaround', 'minor251', 'dreamy'], modes: ['major', 'minor', 'dorian'], color: 'ninth', made: 0.6, forms: ['A', 'A', 'AB'],
        lineups: [['epiano lazy piano .58', 'jazzGuitar arpMade shell .36'], ['jazzGuitar lazy shell .56'], ['piano lazy piano .5', 'vibes swells shell .26'], ['nylon arpMade guitar .6', 'epiano swells rh .34']] },
      { id: 'boombap', label: 'Boom bap', bpm: [84, 98], swing: [0.06, 0.2], kit: ['drums', 'drumsLofi'], drums: ['hiphop'], bass: ['bass riff8', 'fingerBass sub', 'bass vamp'], chords: ['one', 'two', 'minor251', 'dorian', 'minorfour2', 'dorianup'], modes: ['minor', 'dorian'], color: 'seventh', made: 0.5, forms: ['A', 'AB'],
        lineups: [['piano made rh .5'], ['epiano stabs rh .55', 'brass stabs shell .2'], ['vibes made shell .45', 'jazzGuitar chop shell .4'], ['jazzGuitar made shell .55', 'strings swells rh .18']] },
      { id: 'trap', label: 'Trap', bpm: [66, 80], kit: ['drumsElectro'], drums: ['trap'], bass: ['synthBass sub', 'synthBass riff8'], chords: ['minorpop', 'andalusian', 'two', 'phrygian', 'epic', 'minorfour2'], modes: ['minor', 'harmonicMinor', 'phrygian'], color: 'triad', made: 0.55, forms: ['A', 'AB'], busy: [1, 2],
        lineups: [['piano arpMade rh .48', 'pad sustain rh .24'], ['nylon arpMade guitar .62', 'choir sustain rh .2'], ['vibes arpMade rh .44', 'strings sustain rh .2']] },
      { id: 'jazzhop', label: 'Jazz hop', bpm: [80, 100], swing: [0.12, 0.26], kit: ['drums', 'drumsLofi'], drums: ['hiphop', 'soul'], bass: ['bass walking', 'bass soul', 'bass riff8'], chords: ['251', 'minor251', 'turnaround', 'circle', 'dorian', 'ladybird'], modes: ['major', 'minor'], color: 'jazz', made: 0.5, forms: ['A', 'AABA', 'AB'],
        lineups: [['epiano jazz rh .56'], ['piano jazz rh .5', 'brass swells shell .16'], ['jazzGuitar jazz shell .55', 'epiano sustain rh .28']] },
    ],
  },
  {
    id: 'electronic', label: 'Electronic', about: 'House, synthwave, drum and bass', keys: 'A C D E F G Bb F#',
    feels: [
      { id: 'house', label: 'House', bpm: [118, 128], kit: ['drumsElectro'], drums: ['house'], bass: ['synthBass offbeats', 'synthBass riff16', 'synthBass octaves8'], chords: ['disco4', 'minorpop', 'dorian', 'sixfour', 'gtr251', 'two'], modes: ['minor', 'dorian'], color: 'ninth', made: 0.55, forms: ['A', 'AB'],
        lineups: [['piano house rh .46', 'pad sustain rh .22'], ['organ house rh .36', 'epiano2 swells rh .26'], ['epiano house rh .55', 'synthLead arpMade shell .12']] },
      { id: 'synthwave', label: 'Synthwave', bpm: [84, 118], kit: ['drumsElectro'], drums: ['synthwave'], bass: ['synthBass roll', 'synthBass drive', 'synthBass octaves8'], chords: ['minorpop', 'epic', 'sixfour', 'andalusian', 'minorrock', 'royal'], modes: ['minor', 'major', 'dorian'], color: 'add', made: 0.55, forms: ['A', 'AB', 'AABB'],
        lineups: [['pad sustain piano .42', 'synthLead arpMade rh .16'], ['epiano2 arpMade rh .45', 'pad sustain rh .3'], ['pad sustain rh .38', 'driveGuitar power power .22']] },
      { id: 'dnb', label: 'Drum and bass', bpm: [160, 176], kit: ['drums', 'drumsElectro'], drums: ['dnb'], bass: ['synthBass sub', 'synthBass riff8'], chords: ['minorpop', 'dreamy', 'dorian', 'two', 'neosoul'], modes: ['minor', 'dorian', 'major'], color: 'ninth', made: 0.55, forms: ['A', 'AB'],
        lineups: [['epiano swells piano .5', 'pad sustain rh .2'], ['pad sustain piano .36', 'vibes arpMade shell .32'], ['piano made rh .45', 'strings swells rh .2']] },
      { id: 'downtempo', label: 'Downtempo', bpm: [82, 106], kit: ['drumsElectro', 'drumsLofi'], drums: ['hiphop', 'house', 'soul', 'trap'], bass: ['synthBass sub', 'synthBass riff8', 'fingerBass vamp'], chords: ['two', 'dreamy', 'one', 'lydian', 'dorianup', 'minorfour2'], modes: ['minor', 'dorian', 'lydian'], color: 'ninth', made: 0.6, forms: ['A', 'AB'],
        lineups: [['marimba arpMade rh .5', 'pad sustain rh .3'], ['epiano made piano .52', 'pad sustain rh .22'], ['cleanGuitar arpMade guitar .42', 'choir sustain rh .2']] },
    ],
  },
  {
    id: 'open', label: 'Open and cinematic', about: 'Drones, modes, slow builds', keys: `${GTR} F Bb`,
    feels: [
      { id: 'drone', label: 'Modal drone', bpm: [70, 116], drums: ['fusion', 'afrobeat', 'halftime', 'soul'], bass: ['fingerBass vamp', 'fingerBass sub', 'bass vamp'], chords: ['one', 'lydian', 'phrygian', 'dorian', 'two', 'maiden', 'one7'], modes: ['dorian', 'lydian', 'phrygian', 'mixolydian', 'minor'], color: 'add', made: 0.45, forms: ['A', 'AB'],
        lineups: [['epiano soul piano .52', 'pad sustain rh .28'], ['pad sustain piano .4', 'cleanGuitar arpMade guitar .36'], ['nylon arpMade guitar .62', 'strings sustain rh .22']] },
      { id: 'cinematic', label: 'Cinematic', meter: [[4, 4], [6, 8]], bpm: [64, 112], drums: ['halftime', 'popballad'], bass: ['fingerBass sub', 'synthBass sub', 'fingerBass roots'], chords: ['epic', 'sixfour', 'andalusian', 'dreamy', 'minorpop', 'lydian'], modes: ['minor', 'lydian', 'major'], color: 'add', made: 0.6, forms: ['A', 'AB', 'AABB'],
        lineups: [['strings sustain piano .36', 'piano arpMade rh .44'], ['piano arpUpDown piano .46', 'choir sustain rh .26', 'cello swells shell .24'], ['cleanGuitar arpMade guitar .42', 'strings sustain rh .28']] },
      { id: 'spanish', label: 'Spanish', meter: [[4, 4], [3, 4], [12, 8]], bpm: [84, 138], drums: ['bolero', 'bossa', 'samba'], bass: ['bass roots', 'bass tumbao', 'bass root5'], chords: ['andalusian', 'phrygian', 'spanish', 'minorturn'], modes: ['phrygian', 'phrygianDominant', 'harmonicMinor'], color: 'triad', made: 0.4, forms: ['A', 'AB', 'AAB'],
        lineups: [['nylon strum16 guitar .6'], ['nylon arpMade guitar .7', 'nylon strum guitar .42'], ['nylon tresillo guitar .65', 'strings swells rh .18']] },
    ],
  },
];

/** Which ready-made effects (fx.ts) suit a genre or feel, per kind of instrument. An empty one is none. A feel's list replaces its genre's. */
export const SOUND: Record<string, Partial<Record<Family, string[]>>> = {
  blues: { heavy: ['blues', 'blues', 'rock'], clean: ['blues', 'blues', 'surf'], organ: ['rotary', 'rockorgan'], keys: ['pulse', ''], drums: ['', 'bigroom'] },
  bluesrock: { heavy: ['rock', 'fuzz', 'blues'], drums: ['bigroom'], bass: ['growl', 'punch'], organ: ['rockorgan'] },
  rock: { heavy: ['rock', 'wall'], clean: ['jangle', 'eighties', 'dream'], organ: ['rockorgan'], synth: ['bigsynth'], drums: ['bigroom', 'bigroom', 'arena'], bass: ['growl', 'punch'] },
  classic: { heavy: ['rock', 'rock', 'fuzz'], drums: ['bigroom'] },
  hard: { heavy: ['wall', 'wall', 'rock'], bass: ['growl', 'grind'], drums: ['arena', 'bigroom'] },
  indie: { heavy: ['rock', 'fuzz', 'blues'], clean: ['jangle', 'dream', 'eighties'] },
  punk: { heavy: ['punk'], bass: ['growl', 'grind'], drums: ['bigroom', 'crushed'] },
  metal: { heavy: ['metal'], bass: ['grind'], drums: ['arena', 'bigroom'] },
  anthem: { heavy: ['wall', 'rock'], clean: ['dream', 'eighties'], drums: ['arena', 'gated'] },
  southern: { heavy: ['rock', 'blues'], bass: ['punch'] },
  pop: { heavy: ['rock', 'wall'], clean: ['jangle', 'eighties'], keys: ['', 'swirl'], synth: ['bigsynth'], drums: ['', 'bigroom'], bass: ['punch'] },
  synthpop: { clean: ['eighties'], keys: ['bigsynth'], synth: ['bigsynth'], drums: ['gated'], bass: ['punch'] },
  funk: { heavy: ['rock', 'fuzz'], clean: ['wahwah', 'phase', ''], keys: ['swirl', 'pulse', ''], organ: ['rotary'], drums: ['', 'bigroom'], bass: ['punch', 'rubber'] },
  afrobeat: { clean: ['', 'dub'] },
  soul: { heavy: ['blues'], clean: ['surf', '', 'phase'], keys: ['swirl', 'pulse'], organ: ['rotary'], drums: ['', 'bigroom'], bass: ['punch'] },
  jazz: { organ: ['rotary'], keys: ['', 'pulse'] },
  latin: { keys: ['', 'swirl'], organ: ['rotary'] },
  reggae: { heavy: ['blues'], clean: ['surf', 'dub', ''], keys: ['dub', ''], organ: ['rotary', 'dub'], drums: ['', 'dubkit'], bass: ['punch'] },
  dub: { clean: ['dub'], keys: ['dub'], organ: ['dub'], drums: ['dubkit'] },
  country: { heavy: ['blues', 'rock'], clean: ['slap', 'slap', 'surf'], organ: ['rotary'], drums: ['', 'bigroom'] },
  jfusion: { heavy: ['solo', 'rock'], clean: ['eighties', 'eighties', 'phase'], keys: ['bigsynth', 'swirl', ''], organ: ['rockorgan', 'rotary'], synth: ['bigsynth'], drums: ['bigroom', 'gated', ''], bass: ['punch'] },
  openroad: { clean: ['dream', 'eighties'], synth: ['space', 'bigsynth'], drums: ['', 'bigroom'], bass: ['punch', ''] },
  openwaltz: { clean: ['dream'], synth: ['space'], drums: ['', 'bigroom'], bass: [''] },
  fusion: { heavy: ['solo', 'rock'], clean: ['eighties', 'phase', 'dream'], keys: ['swirl', 'bigsynth'], organ: ['rockorgan'], synth: ['bigsynth'], drums: ['bigroom'], bass: ['punch', 'rubber'] },
  hiphop: { clean: ['phase', 'dream', ''], keys: ['pulse', 'swirl', ''], synth: ['space', 'bigsynth'], drums: ['crushed', ''], bass: ['punch'] },
  electronic: { heavy: ['wall'], clean: ['eighties', 'dream'], keys: ['bigsynth', 'swirl'], organ: ['bigsynth'], synth: ['bigsynth', 'space'], bass: ['punch'] },
  synthwave: { heavy: ['solo'], drums: ['gated'], synth: ['bigsynth'] },
  open: { heavy: ['solo', 'fuzz'], clean: ['dream'], keys: ['space', 'swirl'], synth: ['space', 'bigsynth'], drums: ['arena', 'bigroom'] },
};
