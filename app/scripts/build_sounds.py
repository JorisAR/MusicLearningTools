"""Build the bundled sounds: python scripts/build_sounds.py <cache folder>   (needs ffmpeg, curl, numpy)

Downloads only the recordings we use from open sample libraries, mixes the drum microphones, evens out
levels, checks each note's pitch, and writes public/sounds/*.mp3 plus src/sounds.json.
Sources and licenses: public/sounds/CREDITS.md
"""
import functools, json, os, re, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import numpy as np

CACHE = os.path.abspath(sys.argv[1])
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(APP, 'public', 'sounds')
SR = 44100
SFZ = 'https://raw.githubusercontent.com/sfzinstruments/'
GM = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/'
FLATS = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b']
SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
name = lambda m, octave=-1, names=FLATS: f'{names[m % 12]}{m // 12 + octave}'

KITS = ('kit', 'kitLofi')
jobs = []  # (instrument, file, note, velocity up to, take, urls with gains, seconds, stereo, kbps)
def add(inst, note, vel, take, urls, secs, stereo=False, kbps=64):
    jobs.append(dict(inst=inst, note=note, vel=vel, take=take, urls=urls, secs=secs, stereo=stereo, kbps=kbps,
                     file=f'{inst}/{note}-{vel}-{take}.mp3'))

# Drums: Virtuosity Drums (CC0), our own mix of its microphones.
V = SFZ + 'virtuosity_drums/{b}/Samples/'
def drum(voice, vel, take, piece, sample, secs, mix):
    add('kit', voice, vel, take, [(V + f'{mic}/{piece}/{mic}_{sample}.flac', g) for mic, g in mix], secs, True, 112)
SKIN = [('oh', .8), ('room', .25)]
for i, vel in enumerate([50, 80, 105, 127]):
    for rr in (1, 2): drum('kick', vel, rr, 'kick', f'kick_snoff_vl{i+1}_rr{rr}', .8, [('kickmic', 1), ('oh', .5), ('room', .15)])
for vel, takes in [(45, (6, 7, 8)), (75, (14, 15, 16)), (100, (23, 24, 25)), (127, (32, 33, 34))]:
    for k, n in enumerate(takes): drum('snare', vel, k + 1, 'snare', f'snare_center_vl{n}', .9, [('snaremic', .8)] + SKIN)
for k, n in enumerate((3, 4, 5)): drum('ghost', 127, k + 1, 'snare', f'snare_center_vl{n}', .5, [('snaremic', .8)] + SKIN)
for vel, takes in [(80, (6, 7)), (127, (12, 13))]:
    for k, n in enumerate(takes): drum('rim', vel, k + 1, 'snare', f'snare_crossstick_vl{n}', .5, [('snaremic', .8)] + SKIN)
for v, piece in (('tomLow', 'ltom'), ('tomHigh', 'htom')):
    for vel, n in [(70, 6), (100, 11), (127, 15)]: drum(v, vel, 1, piece, f'{piece}_center_vl{n}', 1.1, [('mid', .6), ('oh', .8), ('room', .2)])
BRASS = [('oh', 1), ('mid', .4)]
for i, vel in enumerate([40, 65, 95, 127]):
    for rr in (1, 2, 3): drum('hat', vel, rr, 'hh', f'hh_closed_vl{i+1}_rr{rr}', .35, BRASS)
for i, vel in enumerate([70, 127]):
    for rr in (1, 2): drum('hatOpen', vel, rr, 'hh', f'hh_open_vl{i*2+1}_rr{rr}', 1.4, BRASS)
for rr in (1, 2): drum('pedal', 127, rr, 'hh', f'hh_pedal_vl2_rr{rr}', .5, BRASS)
for i, vel in enumerate([50, 85, 127]):
    for rr in (1, 2): drum('ride', vel, rr, 'ride', f'ride_ride_vl{i+1}_rr{rr}', 2.6, BRASS)
for rr in (1, 2): drum('bell', 127, rr, 'ride', f'ride_bell_vl2_rr{rr}', 2.2, BRASS)
for i, vel in enumerate([80, 127]): drum('crash', vel, 1, 'crash', f'crash_crash_vl{i+2}_rr1', 3.2, [('oh', 1), ('room', .3)])
for d, vel in (('U', 60), ('D', 127)):
    for rr in (1, 2, 3): add('kit', 'shaker', vel, rr, [(V + f'perc/oh/shaker/LShaker_Shake1{d}_rr{rr}_Overhead.wav', 1)], .4, True, 96)

# Basses
B = SFZ + 'karoryfer.black-and-blue-basses/{b}/Samples/darkblack/reg/darkblack_'
for m in range(28, 65, 3):
    for lay, vel in (('p', 65), ('mf', 98), ('f', 127)):
        for rr in (1, 2): add('ebass', m, vel, rr, [(B + f'{name(m, 0)}_{lay}_rr{rr}.wav', 1)], 3)
D = SFZ + 'dsmolken.double-bass/{b}/pizz/pizz_'
for n, m in dict(c1=24, eb1=27, g1=31, bb1=34, d2=38, f2=41, a2=45, c3=48, e3=52, g3=55).items():
    for lay, vel in (('p', 65), ('m', 98), ('f', 127)):
        for rr, x in enumerate('ab'): add('dbass', m, vel, rr + 1, [(D + f'{n}_{lay}{x}.wav', 1)], 2.6)
# Hand percussion, played as part of any kit
O = V + 'perc/oh/'
for voice, vel, path, takes, secs in [
    ('congaHigh', 70, 'conga/Conga_22_HitN_1_50', 2, .7), ('congaHigh', 105, 'conga/Conga_22_HitN_51_100', 2, .7), ('congaHigh', 127, 'conga/Conga_22_HitN_101_127', 2, .7),
    ('congaLow', 70, 'tumba/Tumba_24_HitN_1_40', 2, .9), ('congaLow', 105, 'tumba/Tumba_24_HitN_71_100', 2, .9), ('congaLow', 127, 'tumba/Tumba_24_HitN_101_127', 2, .9),
    ('cowbell', 90, 'cowbell/Cowbell1_Normal_v2', 2, .5), ('cowbell', 127, 'cowbell/Cowbell1_Normal_v3', 2, .5),
    ('claves', 127, 'claves/Claves1_Hit_v2', 2, .4), ('tambourine', 127, 'tambourine/Tamb1_Shake', 3, .4), ('agogo', 90, 'agogo/Agogo_Low_v2', 2, .6), ('agogo', 127, 'agogo/Agogo_High_v2', 2, .6)]:
    for rr in range(1, takes + 1): add('kit', voice, vel, rr, [(O + f'{path}_rr{rr}_Overhead.wav', 1)], secs, True, 96)
# The same drummer through a worn tape machine
def lofi(voice, vel, take, path, secs): add('kitLofi', voice, vel, take, [(V + f'lofi/{path}.flac', 1)], secs, True, 96)
for rr in (1, 2):
    lofi('kick', 90, rr, f'kick/lofi_kick_snoff_vl3_rr{rr}', .7)
    lofi('kick', 127, rr, f'kick/lofi_kick_snoff_vl4_rr{rr}', .7)
    lofi('hatOpen', 127, rr, f'hh/lofi_hh_open_vl3_rr{rr}', 1)
for rr in (1, 2, 3): lofi('hat', 127, rr, f'hh/lofi_hh_closed_vl3_rr{rr}', .35)
for vel, n in ((55, 6), (100, 20), (127, 30)): lofi('snare', vel, 1, f'snare/lofi_snare_center_vl{n}', .8)
lofi('ghost', 127, 1, 'snare/lofi_snare_center_vl6', .4)
lofi('rim', 127, 1, 'snare/lofi_snare_crossstick_vl10', .5)

# Electric guitars: plain pickup recordings. The app adds the amplifier (src/amp.ts).
G = SFZ + 'karoryfer.shinyguitar/{b}/Samples/electric/' # an archtop: jazz and clean sounds
STRINGS = (37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84)
for m in STRINGS:
    for lay, vel in ((2, 70), (3, 102), (4, 127)):
        for rr in (1, 2): add('archtop', m, vel, rr, [(G + f'{name(m)}_vl{lay}_rr{rr}_2.wav', 1)], 4, kbps=80)
G = SFZ + 'karoryfer.emilyguitar/{b}/notes/' # a solid body, for driving the amp
for m in STRINGS + (86,):
    for lay, vel in (('mf', 95), ('f', 127)):
        for rr in (1, 2): add('solidbody', m, vel, rr, [(G + f'{name(m)}_{lay}_rr{rr}.wav', 1)], 4.1, kbps=80)
G = SFZ + 'karoryfer.black-and-green-guitars/{b}/Samples/black/stac/staccato_' # muted with the palm
for m in range(40, 87, 3):
    for rr in (1, 2, 3): add('mutes', m, 127, rr, [(G + f'{name(m, 0)}_rr{rr}.wav', 1)], .5, kbps=80)
# Wurlitzer
W = SFZ + 'GregSullivan.E-Pianos/{b}/Wurlitzer EP200/Samples/'
for vel, lay, notes in ((62, 'mp', 'a1 e2 a2 eb3 ab3 db4 gb4 b4 db5 g5 db6 ab6'), (100, 'f', 'a1 c2 f2 b2 e3 ab3 db4 ab4 db5 g5 db6 ab6'), (127, 'ff', 'a1 c2 f2 b2 e3 ab3 db4 e4 g4 db5 g5')):
    for n in notes.split(): add('wurli', FLATS.index(n[:-1]) + 12 * (int(n[-1]) + 1), vel, 1, [(W + f'{n}{lay}.flac', 1)], 4)
# Rhodes
R = SFZ + 'jlearman.jRhodes3d/{b}/jRhodes3d-mono/A_'
for m in (29, 35, 40, 45, 50, 55, 59, 62, 65, 71, 76, 81, 86, 91, 96):
    for lay, vel in ((2, 62), (4, 98), (5, 127)):
        add('rhodes', m, vel, 1, [(R + f'{m:03d}__{name(m, -1, SHARPS)}_{lay}.flac', 1)], 5)
# Grand piano
P = SFZ + 'SplendidGrandPiano/{b}/Samples/'
def piano(m, lay):
    n = name(m, -2, SHARPS)
    if lay == 'MF': return f'{lay if f"MF {n}.flac" in PIANO else "Mf"} {n}.flac'
    return f'{lay} {n}.flac'
listing = os.path.join(CACHE, 'piano.txt')
if not os.path.exists(listing):
    os.makedirs(CACHE, exist_ok=True)
    t = subprocess.run(['curl', '-sfL', 'https://api.github.com/repos/sfzinstruments/SplendidGrandPiano/git/trees/master?recursive=1'], capture_output=True, check=True).stdout
    open(listing, 'w').write('\n'.join(os.path.basename(x['path']) for x in json.loads(t)['tree']))
PIANO = set(open(listing).read().split('\n'))
for m in range(28, 101, 4):
    for lay, vel in (('PP', 55), ('MF', 90), ('FF', 127)):
        near = next((x for x in (m, m + 1, m - 1, m + 2, m - 2) if piano(x, lay) in PIANO), None)
        if near: add('grand', near, vel, 1, [(P + piano(near, lay), 1)], 4.5)
# Alto sax: 33 chromatic notes from concert Db3
X = SFZ + 'MTG.SoloSax/{b}/MTG Solo Saxophones/Samples/alt_'
for i in range(1, 34, 2):
    for lay, vel in (('p', 75), ('f', 127)): add('alto', 48 + i, vel, 1, [(X + f'{lay}_{i:02d}.flac', 1)], 5)
# The rest: FluidR3 GM (MIT), one take per note
GMSET = dict(nylon='acoustic_guitar_nylon:40:86', steel='acoustic_guitar_steel:40:86', 
  slapBass='slap_bass_1:28:64', synthBass='synth_bass_1:28:64', epiano2='electric_piano_2:33:96', organ='drawbar_organ:36:96', vibes='vibraphone:48:90',
  tenorSax='tenor_sax:44:80', trumpet='trumpet:52:88', flute='flute:58:96', clarinet='clarinet:50:92', violin='violin:55:100', cello='cello:36:76',
  strings='string_ensemble_1:36:90', pad='pad_2_warm:36:90', choir='choir_aahs:43:84', synthLead='lead_2_sawtooth:48:96', clav='clavinet:36:84', brass='brass_section:43:84', harmonica='harmonica:55:88',
  accordion='accordion:48:84', marimba='marimba:45:90', banjo='banjo:48:84')
for inst, spec in GMSET.items():
    f, lo, hi = spec.split(':')
    for m in range(int(lo), int(hi) + 1, 3): add(inst, m, 127, 1, [(GM + f'{f}-mp3/{name(m).capitalize()}.mp3', 1)], 4)

def electro():
    """An electronic kit, made here from sines and noise."""
    rng = np.random.default_rng(8)
    t = np.arange(int(1.2 * SR)) / SR
    noise = lambda: rng.standard_normal(len(t))
    def band(x, lo, hi):
        X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
        return np.fft.irfft(X / np.sqrt(1 + (lo / np.maximum(f, 1)) ** 6) / np.sqrt(1 + (f / hi) ** 6), len(x))
    env = lambda k: np.exp(-t * k)
    sweep = lambda lo, hi, k: np.sin(2 * np.pi * np.cumsum(lo + (hi - lo) * np.exp(-t * k)) / SR)
    metal = sum(np.sign(np.sin(2 * np.pi * f * t + i)) for i, f in enumerate((2050, 3040, 3700, 5230, 5410, 8100))) / 6
    claps = sum(np.where(t >= d, np.exp(-(t - d) * k), 0) for d, k in ((0, 160), (.011, 160), (.023, 24)))
    yield 'kick', .55, np.tanh(1.6 * sweep(47, 190, 38) * env(7.5)) + .25 * band(noise(), 1500, 6000) * env(300)
    yield 'snare', .4, .6 * sweep(182, 300, 60) * env(22) + .8 * band(noise(), 1300, 9000) * env(17)
    yield 'ghost', .15, .3 * sweep(182, 260, 60) * env(40) + .6 * band(noise(), 1800, 8000) * env(45)
    yield 'clap', .4, band(noise(), 900, 5500) * claps
    yield 'rim', .1, (np.sin(2 * np.pi * 1700 * t) + .6 * np.sin(2 * np.pi * 820 * t)) * env(75)
    yield 'hat', .12, band(metal + .5 * noise(), 7500, 15000) * env(55)
    yield 'pedal', .1, band(metal + .5 * noise(), 6500, 13000) * env(75)
    yield 'hatOpen', .6, band(metal + .5 * noise(), 7000, 15000) * env(8)
    yield 'tomLow', .6, sweep(82, 150, 18) * env(7)
    yield 'tomHigh', .5, sweep(135, 230, 18) * env(8)
    yield 'cowbell', .35, band(np.sign(np.sin(2 * np.pi * 540 * t)) + np.sign(np.sin(2 * np.pi * 800 * t)), 600, 5000) * env(12)
    yield 'shaker', .1, band(noise(), 5500, 12000) * np.minimum(1, t / .012) * env(45)
def write_electro():
    rows = []
    for voice, secs, x in electro():
        x = x[:int(secs * SR)]
        x[-400:] *= np.linspace(1, 0, 400)
        x = np.repeat((x * .7 / np.abs(x).max())[:, None], 2, 1)
        os.makedirs(os.path.join(OUT, 'kitElectro'), exist_ok=True)
        save(x, os.path.join(OUT, 'kitElectro', f'{voice}-127-1.mp3'), 96)
        rows.append([voice, 127, 1])
    return rows
def save(y, out, kbps):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(y.shape[1]), '-i', '-', '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', out], input=y.astype(np.float32).tobytes(), check=True)

BRANCH = {'virtuosity_drums': None, 'karoryfer.black-and-blue-basses': 'main', 'karoryfer.black-and-green-guitars': 'main'}
def fetch(url):
    path = os.path.join(CACHE, re.sub(r'[^\w.#-]+', '_', url.split('://')[1]))
    if os.path.exists(path): return path
    repo = re.search(r'sfzinstruments/([^/]+)/', url)
    tries = [BRANCH.get(repo[1])] if repo and BRANCH.get(repo[1]) else ['master', 'main'] if repo else ['']
    for b in tries:
        full = url.replace('{b}', b)
        head, tail = full.split('://')
        r = subprocess.run(['curl', '-sfL', '--retry', '4', '-o', path + '.part', head + '://' + urllib.parse.quote(tail)])
        if r.returncode == 0:
            os.replace(path + '.part', path)
            return path
    raise RuntimeError('not found: ' + url)

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)

def f0(x, near):
    """Pitch by autocorrelation, searched within three semitones of three octaves around the expected note."""
    a = int(.12 * SR)
    y = x[a:a + 16384]
    if len(y) < 8192: return None
    y = (y - y.mean()) * np.hanning(len(y))
    ac = np.fft.irfft(np.abs(np.fft.rfft(y, 65536)) ** 2)
    best = None
    for o in (-12, 0, 12):
        hz = 440 * 2 ** ((near + o - 69) / 12)
        lo, hi = int(SR / hz / 2 ** .25), int(SR / hz * 2 ** .25) + 2
        k = lo + int(np.argmax(ac[lo:hi]))
        score = ac[k] / ac[0] - (0.0 if o == 0 else .08)
        if best is None or score > best[0]: best = (score, k)
    k = best[1]
    p = ac[k-1:k+2]
    k += .5 * (p[0] - p[2]) / (p[0] - 2 * p[1] + p[2])
    return 69 + 12 * np.log2(SR / k / 440)

def f0_short(x, near):
    """For notes too short for that: where the first harmonics peak, within a semitone."""
    y = x[1000:9192]
    S = np.abs(np.fft.rfft(y * np.hanning(len(y)), 1 << 18))
    f = np.fft.rfftfreq(1 << 18, 1 / SR)
    hz = 440 * 2 ** ((near - 69) / 12)
    off = []
    for h in (1, 2, 3):
        m = (f > hz * h * .945) & (f < hz * h * 1.058)
        off.append(12 * np.log2(f[m][S[m].argmax()] / hz / h))
    return near + float(np.median(off))

# These guitars have dull wound strings and bright plain ones. Tilt each note towards one even tone,
# by the same amount for all its takes, so soft notes stay softer in tone.
EVEN = {'archtop': lambda m: 620 + 20 * (m - 40), 'solidbody': lambda m: 700 + 22 * (m - 40)}
def tilted(x, db):
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = 10 ** (db * np.log2(np.clip(f, 150, 5000) / 600) / 20) / (1 + (f / 9000) ** 4)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * g[:, None], len(x), axis=0)
@functools.lru_cache(None)
def tilt(inst, note):
    best = max((j for j in jobs if j['inst'] == inst and j['note'] == note and j['take'] == 1), key=lambda j: j['vel'])
    x = decode(fetch(best['urls'][0][0])).mean(1, keepdims=True)
    a = int(np.argmax(np.abs(x) > np.abs(x).max() * .05))
    x = x[a:a + int(.8 * SR)]
    f = np.fft.rfftfreq(len(x), 1 / SR)
    lo, hi = -9., 9.
    for _ in range(12):
        mid = (lo + hi) / 2
        S = np.abs(np.fft.rfft(tilted(x, mid)[:, 0])) ** 2
        lo, hi = (mid, hi) if (f * S).sum() / S.sum() < EVEN[inst](note) else (lo, mid)
    return lo

def make(j):
    mix = None
    for url, g in j['urls']:
        x = decode(fetch(url)) * g
        if mix is None: mix = x
        else:
            n = max(len(mix), len(x))
            mix = np.pad(mix, ((0, n - len(mix)), (0, 0))) + np.pad(x, ((0, n - len(x)), (0, 0)))
    loud = np.abs(mix).max(1)
    start = max(0, int(np.argmax(loud > loud.max() * (.02 if j['inst'] in KITS else .03))) - 60)
    x = mix[start:start + int(j['secs'] * SR)].copy()
    if not j['stereo']: x[:] = x.mean(1, keepdims=True)
    if j['inst'] in EVEN: x = tilted(x, tilt(j['inst'], j['note']))
    x[:20] *= np.linspace(0, 1, 20)[:, None]
    n = min(len(x), int(.12 * j['secs'] * SR) + 200)
    x[-n:] *= np.linspace(1, 0, n)[:, None] ** 2
    # Same loudness for every take; the player adds the dynamics.
    w = x[:int(.35 * SR)]
    rms = np.sqrt((w ** 2).mean()) + 1e-9
    peak = np.abs(x).max() + 1e-9
    x *= min(.12 / rms, .89 / peak) if j['inst'] not in KITS else .7 / peak
    out = os.path.join(OUT, j['file'])
    if peak < 1e-4 or (j['inst'] not in KITS and np.abs(mix[int(.12 * SR):]).max() < 1e-3): # an empty recording: its neighbours cover the note
        if os.path.exists(out): os.remove(out)
        return None
    os.makedirs(os.path.dirname(out), exist_ok=True)
    y = x if j['stereo'] else x[:, :1]
    save(y, out, j['kbps'])
    tune = None
    if j['inst'] not in KITS: tune = (f0_short if j['inst'] == 'mutes' else f0)(x[:, 0], j['note'])
    if len(x) < .3 * SR and j['inst'] not in KITS: print('short', j['file'], round(len(x) / SR, 2))
    if j['inst'] not in KITS and tune is None: print('no pitch', j['file'], len(x) / SR)
    return j, tune

if __name__ == '__main__':
    done, bad = [], []
    with ThreadPoolExecutor(12) as ex:
        for f in [ex.submit(make, j) for j in jobs]:
            try:
                r = f.result()
                if r: done.append(r)
            except Exception as e: bad.append(str(e)[:160])
    table = {'kitElectro': write_electro()}
    for j, tune in done:
        off = 0 if tune is None else tune - j['note']
        if abs(off) > .55 and j['inst'] not in KITS + ('organ',): print('check', j['file'], f'{off:+.2f}')
        table.setdefault(j['inst'], []).append([j['note'], j['vel'], j['take']] + ([round(off, 2)] if .03 < abs(off) <= .55 else []))
    for inst in os.listdir(OUT): # folders and takes that are no longer used
        d = os.path.join(OUT, inst)
        if not os.path.isdir(d): continue
        used = {f'{r[0]}-{r[1]}-{r[2]}.mp3' for r in table.get(inst, [])}
        for f in os.listdir(d):
            if f.endswith('.mp3') and f not in used: os.remove(os.path.join(d, f))
        if not os.listdir(d): os.rmdir(d)
    with open(os.path.join(APP, 'src', 'sounds.json'), 'w', newline='\n') as fh: json.dump(table, fh, separators=(',', ':'))
    for inst in EVEN: print(inst, 'tilt per octave', {m: round(tilt(inst, m), 1) for m in STRINGS})
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
    print(len(done), 'files', round(size / 1e6, 1), 'MB;', len(bad), 'failed')
    print('\n'.join(bad[:15]))
