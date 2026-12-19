"""score.py の譜面を、外部の音素材を使わずに合成・ミックスし、切れ目なくループする MP3 にする。

    python tools/bgm/render.py                      # assets/bgm-kirameki.mp3 を書き出す
    python tools/bgm/render.py --wav out.wav         # 確認用の WAV も書き出す

音はすべてここで合成する（帯域制限したパルス波・三角波・のこぎり波のウェーブテーブル、FM のベル、
ノイズと正弦波から作る打楽器）。残響と遅延の尾は曲の頭に折り返して足し、コンプレッサーとリミッターも
曲の終わりから頭へつながる形で通すので、ループの境目で音が途切れたり段差ができたりしない。

書き出すファイルは [曲の最後の0.5秒][曲全体 102.4秒][曲の最初の0.5秒] の並び。ゲーム側は
loopStart=0.5秒・loopEnd=102.9秒でループする。MP3 のエンコーダー遅延（数十ミリ秒）がデコード時に
残っても、境目の前後は同じ音なのでループはずれない。
"""
import argparse
import math
import sys
import time
from pathlib import Path

import numba as nb
import numpy as np
import soundfile as sf
from scipy import signal

sys.path.insert(0, str(Path(__file__).resolve().parent))
import score as S  # noqa: E402

SR = 48000
STEP = 60 / S.BPM / 4
STEP_N = int(round(STEP * SR))
LOOP = S.STEPS * STEP_N            # 4,915,200 サンプル = 102.4 秒
TAIL = 6 * SR
N = LOOP + TAIL
PAD = SR // 2                      # ファイルの前後に付ける折り返し（0.5秒）
TABLE = 8192
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets' / 'bgm-kirameki.mp3'

rng = np.random.default_rng(20261220)


def mtof(m):
    return 440.0 * 2.0 ** ((np.asarray(m, float) - 69) / 12)


# ---------------- 発振器（帯域制限ウェーブテーブル） ----------------
_tables = {}


def _harmonics(f_max):
    return int(max(1, min(1000, 0.45 * SR / f_max)))


def saw_table(f_max):
    h_max = _harmonics(f_max)
    key = ('saw', h_max)
    if key not in _tables:
        spec = np.zeros(TABLE // 2 + 1, complex)
        h = np.arange(1, h_max + 1)
        spec[1:h_max + 1] = 1j * (2 / np.pi) / h * TABLE / 2
        _tables[key] = np.fft.irfft(spec, TABLE)
    return _tables[key]


def tri_table(f_max):
    """ファミコン風の32段の三角波を、折り返しが出ない倍音までに制限したもの。"""
    h_max = _harmonics(f_max)
    key = ('tri', h_max)
    if key not in _tables:
        levels = np.concatenate([np.arange(15, -1, -1), np.arange(0, 16)]).astype(float)
        naive = (np.repeat(levels, TABLE // 32) - 7.5) / 7.5
        spec = np.fft.rfft(naive)
        spec[0] = 0
        spec[h_max + 1:] = 0
        _tables[key] = np.fft.irfft(spec, TABLE)
    return _tables[key]


@nb.njit(cache=True, fastmath=True)
def _read(t, pos):
    size = t.shape[0]
    j = int(pos)
    f = pos - j
    y0 = t[(j + size - 1) % size]
    y1 = t[j % size]
    y2 = t[(j + 1) % size]
    y3 = t[(j + 2) % size]
    c1 = 0.5 * (y2 - y0)
    c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3
    c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2)
    return ((c3 * f + c2) * f + c1) * f + y1


@nb.njit(cache=True, fastmath=True)
def _osc(t, freq, phase, duty):
    """duty が正ならのこぎり波2つの差でパルス波（パルス幅変調可）、負ならテーブルそのまま。"""
    n = freq.shape[0]
    size = t.shape[0]
    out = np.empty(n)
    for i in range(n):
        v = _read(t, phase * size)
        if duty[i] > 0.0:
            q = phase + duty[i]
            q -= math.floor(q)
            v -= _read(t, q * size)
        out[i] = v
        phase += freq[i] / 48000.0
        phase -= math.floor(phase)
    return out


def osc(table, freq, phase=0.0, duty=None):
    freq = np.asarray(freq, float)
    if duty is None:
        duty = np.full(freq.shape[0], -1.0)
    elif np.isscalar(duty):
        duty = np.full(freq.shape[0], float(duty))
    return _osc(table, freq, float(phase), np.asarray(duty, float))


# ---------------- フィルターとエンベロープ ----------------
@nb.njit(cache=True, fastmath=True)
def _svf(x, cutoff, q, mode):
    n = x.shape[0]
    out = np.empty(n)
    ic1 = 0.0
    ic2 = 0.0
    k = 1.0 / q
    for i in range(n):
        fc = min(cutoff[i], 0.45 * 48000.0)
        g = math.tan(math.pi * fc / 48000.0)
        a1 = 1.0 / (1.0 + g * (g + k))
        a2 = g * a1
        a3 = g * a2
        v3 = x[i] - ic2
        v1 = a1 * ic1 + a2 * v3
        v2 = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2.0 * v1 - ic1
        ic2 = 2.0 * v2 - ic2
        if mode == 0:
            out[i] = v2
        elif mode == 1:
            out[i] = k * v1
        else:
            out[i] = x[i] - k * v1 - v2
    return out


def svf(x, cutoff, q=0.707, mode='lp'):
    cutoff = np.broadcast_to(np.asarray(cutoff, float), x.shape).copy()
    return _svf(np.asarray(x, float), cutoff, float(q), {'lp': 0, 'bp': 1, 'hp': 2}[mode])


@nb.njit(cache=True)
def _adsr(n, gate, a, d, s, r):
    out = np.empty(n)
    an = max(1, int(a * 48000.0))
    dc = math.exp(-1.0 / max(1.0, d * 48000.0))
    rc = math.exp(-1.0 / max(1.0, r * 48000.0))
    lvl = 0.0
    for i in range(n):
        if i < gate:
            if i < an:
                lvl = max(lvl, (i + 1.0) / an)
            else:
                lvl = s + (lvl - s) * dc
        else:
            lvl *= rc
        out[i] = lvl
    m = min(n, 96)
    for i in range(m):
        out[n - m + i] *= (m - 1.0 - i) / m
    return out


def adsr(n, gate, a, d, s, r):
    return _adsr(int(n), int(gate), float(a), float(d), float(s), float(r))


def sos(kind, freq, order=2):
    return signal.butter(order, freq, kind, fs=SR, output='sos')


def peaking(f0, gain_db, q):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f0 / SR
    alpha = np.sin(w) / (2 * q)
    b = [1 + alpha * a, -2 * np.cos(w), 1 - alpha * a]
    den = [1 + alpha / a, -2 * np.cos(w), 1 - alpha / a]
    return signal.tf2sos(np.array(b) / den[0], np.array(den) / den[0])


def shelf(f0, gain_db, high=True):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f0 / SR
    alpha = np.sin(w) / 2 * np.sqrt(2)
    cw = np.cos(w)
    sa = 2 * np.sqrt(a) * alpha
    if high:
        b = [a * ((a + 1) + (a - 1) * cw + sa), -2 * a * ((a - 1) + (a + 1) * cw), a * ((a + 1) + (a - 1) * cw - sa)]
        den = [(a + 1) - (a - 1) * cw + sa, 2 * ((a - 1) - (a + 1) * cw), (a + 1) - (a - 1) * cw - sa]
    else:
        b = [a * ((a + 1) - (a - 1) * cw + sa), 2 * a * ((a - 1) - (a + 1) * cw), a * ((a + 1) - (a - 1) * cw - sa)]
        den = [(a + 1) + (a - 1) * cw + sa, -2 * ((a - 1) + (a + 1) * cw), (a + 1) + (a - 1) * cw - sa]
    return signal.tf2sos(np.array(b) / den[0], np.array(den) / den[0])


def white(n):
    return rng.standard_normal(n)


def pan_gains(p):
    a = (p + 1) * np.pi / 4
    return math.cos(a), math.sin(a)


# ---------------- ミックスのバス ----------------
class Bus:
    def __init__(self, name, target):
        self.name = name
        self.target = target       # 調整後のラウドネス（LUFS）
        self.x = np.zeros((2, N), np.float32)
        self.rev = np.zeros(N, np.float32)
        self.dly = np.zeros(N, np.float32)

    def add(self, start, left, right=None, pan=0.0, rev=0.0, dly=0.0):
        if right is None:
            gl, gr = pan_gains(pan)
            right = left * gr
            left = left * gl
        else:
            if pan:
                gl, gr = pan_gains(pan)
                left, right = left * gl * math.sqrt(2), right * gr * math.sqrt(2)
        n = min(len(left), N - start)
        if n <= 0:
            return
        self.x[0, start:start + n] += left[:n]
        self.x[1, start:start + n] += right[:n]
        mono = (left[:n] + right[:n]) * 0.5
        if rev:
            self.rev[start:start + n] += mono * rev
        if dly:
            self.dly[start:start + n] += mono * dly

    def scale(self, g):
        self.x *= g
        self.rev *= g
        self.dly *= g


BUSES = {name: Bus(name, target) for name, target in [
    ('kick', -16.0), ('snare', -18.5), ('hats', -24.0), ('cymbal', -25.0), ('toms', -22.0),
    ('bass', -16.5), ('lead', -16.5), ('resp', -21.0), ('solo', -18.5), ('bell', -18.0),
    ('sparkle', -24.5), ('pluck', -23.5), ('chip', -27.5), ('pad', -21.0), ('fx', -25.0), ('glitter', -30.0),
]}


def at(step):
    return int(round(step * STEP_N))


def style(step):
    return S.STYLE[S.section(step // S.BAR + 1)]


# ---------------- 音色 ----------------
def pulse_voice(m, length, vel, duty, cut, detune=4.0, vib=True, gate_ratio=None, dec=0.16, sus=0.72, rel=0.07,
                scoop=-22.0, bright=2200.0):
    gate = length * STEP * (gate_ratio or (0.92 if length >= 2 else 0.8))
    ng = int(gate * SR)
    n = ng + int(rel * 7 * SR)
    t = np.arange(n) / SR
    cents = scoop * np.exp(-t / 0.018)
    if vib and length >= 3:
        ramp = np.clip((t - 0.16) / 0.2, 0, 1)
        cents = cents + 16 * ramp * np.sin(2 * np.pi * 5.6 * t)
    f = mtof(m) * 2 ** (cents / 1200)
    d = duty * (1 + 0.12 * np.sin(2 * np.pi * 0.7 * t + rng.uniform(0, 2 * np.pi)))
    tab = saw_table(f.max() * 1.01)
    a = osc(tab, f * 2 ** (detune / 1200), rng.random(), d)
    b = osc(tab, f * 2 ** (-detune / 1200), rng.random(), d * 0.96)
    c = cut + bright * np.exp(-t / 0.07)
    a = svf(a, c, 0.8)
    b = svf(b, c, 0.8)
    env = adsr(n, ng, 0.004, dec, sus, rel) * vel
    return (0.62 * a + 0.38 * b) * env, (0.38 * a + 0.62 * b) * env


def bell_voice(m, length, vel):
    gate = length * STEP
    ng = int(gate * SR)
    n = ng + int(0.35 * 7 * SR)
    t = np.arange(n) / SR
    f = float(mtof(m))
    index = 1.9 * np.exp(-t / 0.22) + 0.3
    env = adsr(n, ng, 0.002, 1.1, 0.0, 0.35) * vel
    out = []
    for cents in (-2.0, 2.0):
        fc = f * 2 ** (cents / 1200)
        car = np.sin(2 * np.pi * fc * t + index * np.sin(2 * np.pi * fc * 3.5 * t))
        hi = 0.22 * np.sin(2 * np.pi * 2 * fc * t + 0.8 * np.exp(-t / 0.12) * np.sin(2 * np.pi * fc * 7 * t))
        warm = 0.35 * np.sin(2 * np.pi * fc * t) * np.exp(-t / 0.6)
        out.append((car + hi + warm) * env)
    return out


def sparkle_voice(m, vel):
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    f = float(mtof(m))
    sq = osc(saw_table(f * 1.01), np.full(n, f), rng.random(), 0.5)
    s = 0.5 * sq + 0.45 * np.sin(2 * np.pi * 2 * f * t)
    s = svf(s, 7500, 0.7)
    env = np.exp(-t / 0.11) * (1 - np.exp(-t / 0.0015)) * vel
    env[-96:] *= np.linspace(1, 0, 96)
    return s * env


def pluck_voice(notes, vel):
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for m in notes:
        f = float(mtof(m))
        s += osc(saw_table(f * 1.01), np.full(n, f * 2 ** (rng.uniform(-3, 3) / 1200)), rng.random(), 0.5)
    s = svf(s, 650 + 3000 * np.exp(-t / 0.05), 0.9)
    env = np.exp(-t / 0.085) * (1 - np.exp(-t / 0.001)) * vel
    env[-96:] *= np.linspace(1, 0, 96)
    return s * env


def chip_voice(tones, length, vel):
    ng = int(length * STEP * 0.95 * SR)
    n = ng + int(0.04 * 7 * SR)
    t = np.arange(n) / SR
    idx = (t * 30).astype(int) % len(tones)
    f = mtof(tones)[idx]
    s = osc(saw_table(f.max() * 1.01), f, rng.random(), 0.25)
    s = svf(s, 4200, 0.7)
    return s * adsr(n, ng, 0.003, 0.25, 0.55, 0.04) * vel


def bass_voice(m, length, vel):
    gate = length * STEP * (0.82 if length >= 2 else 0.62)
    ng = int(gate * SR)
    n = ng + int(0.03 * 7 * SR)
    t = np.arange(n) / SR
    f = mtof(m) * 2 ** (30 * np.exp(-t / 0.01) / 1200)
    tri = osc(tri_table(f.max()), f, 0.25)
    pul = osc(saw_table(f.max()), f, 0.0, 0.25)
    pul = svf(pul, 900 + 2600 * np.exp(-t / 0.04), 0.9)
    sig = tri + 0.5 * pul
    sig = np.tanh(1.8 * sig) / np.tanh(1.8)
    return sig * adsr(n, ng, 0.002, 0.1, 0.75, 0.03) * vel


def pad_voice(notes, length, level):
    ng = int(length * STEP * SR)
    n = ng + int(0.45 * 7 * SR)
    t = np.arange(n) / SR
    left = np.zeros(n)
    right = np.zeros(n)
    for m in notes:
        f0 = float(mtof(m))
        tab = saw_table(f0 * 1.02)
        for det, side in ((-12, left), (5, left), (12, right), (-5, right)):
            side += osc(tab, np.full(n, f0 * 2 ** (det / 1200)), rng.random())
    cut = 1250 + 650 * (1 - np.exp(-t / 0.25)) * np.exp(-t / 1.4)
    left = svf(svf(left, cut, 0.6), cut, 0.6)
    right = svf(svf(right, cut, 0.6), cut, 0.6)
    env = adsr(n, ng, 0.12, 0.8, 0.8, 0.45) * level / len(notes)
    return left * env, right * env


# ---------------- 打楽器 ----------------
def fade_tail(x, ms=20):
    m = int(ms / 1000 * SR)
    x[..., -m:] *= np.linspace(1, 0, m)
    return x


def kick():
    n = int(0.55 * SR)
    t = np.arange(n) / SR
    f = 50 + 115 * np.exp(-t / 0.03) + 260 * np.exp(-t / 0.004)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.17) * (1 - np.exp(-t / 0.0008))
    click = signal.sosfilt(sos('highpass', 1500), white(n)) * np.exp(-t / 0.0025) * 0.35
    knock = np.sin(2 * np.pi * 1200 * t) * np.exp(-t / 0.006) * 0.12
    k = np.tanh(1.8 * (body + click + knock)) / np.tanh(1.8)
    return fade_tail(signal.sosfilt(sos('highpass', 32), k), 60)


def snare():
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    tone = (np.sin(2 * np.pi * 196 * t + 0.6 * np.exp(-t / 0.01)) * np.exp(-t / 0.07) * 0.55
            + np.sin(2 * np.pi * 329.6 * t) * np.exp(-t / 0.045) * 0.3)
    out = []
    lfsr = chip_noise(n, 2200)
    for _ in range(2):
        nz = white(n)
        bright = svf(nz, 4200, 0.6, 'bp') * np.exp(-t / 0.14) * 0.9
        air = signal.sosfilt(sos('highpass', 8000), nz) * np.exp(-t / 0.07) * 0.35
        s = tone + bright + air + lfsr * np.exp(-t / 0.05) * 0.12
        out.append(fade_tail(np.tanh(1.5 * s) / np.tanh(1.5), 40))
    return out


def chip_noise(n, rate):
    """ファミコンの短周期ノイズ（15ビットLFSRの93段モード）を rate Hz で鳴らしたもの。"""
    reg, seq = 1, []
    for _ in range(93):
        bit = (reg ^ (reg >> 6)) & 1
        reg = (reg >> 1) | (bit << 14)
        seq.append(1.0 if reg & 1 else -1.0)
    idx = (np.arange(n) * rate / SR).astype(int) % len(seq)
    return svf(np.array(seq)[idx], 9000, 0.7)


def clap():
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    env = np.zeros(n)
    for t0 in (0.0, 0.008, 0.017, 0.026):
        env += np.where(t >= t0, np.exp(-np.maximum(t - t0, 0) / 0.004), 0)
    env += np.where(t >= 0.026, 0.6 * np.exp(-np.maximum(t - 0.026, 0) / 0.11), 0)
    out = []
    for _ in range(2):
        nz = white(n)
        s = svf(nz, 1300, 1.2, 'bp') + 0.5 * signal.sosfilt(sos('highpass', 3000), nz)
        out.append(fade_tail(s * env * 0.8, 40))
    return out


METAL = np.array([205.3, 304.4, 369.6, 522.7, 540.0, 800.0]) * 1.6


def metal(n):
    s = np.zeros(n)
    for f in METAL:
        s += osc(saw_table(f), np.full(n, f), rng.random(), 0.5)
    return s


def hat(decay, level=1.0):
    n = int(min(0.6, decay * 7) * SR)
    t = np.arange(n) / SR
    out = []
    for _ in range(2):
        s = 0.5 * svf(metal(n), 9000, 0.8, 'bp') + 0.6 * signal.sosfilt(sos('highpass', 7500), white(n))
        s = signal.sosfilt(sos('highpass', 6000), s)
        out.append(fade_tail(s * np.exp(-t / decay) * (1 - np.exp(-t / 0.0005)) * level, 10))
    return out


def shaker():
    n = int(0.18 * SR)
    t = np.arange(n) / SR
    env = (1 - np.exp(-t / 0.006)) * np.exp(-t / 0.045)
    return [fade_tail(svf(white(n), 6500, 1.2, 'bp') * env, 10) for _ in range(2)]


def crash():
    n = int(2.8 * SR)
    t = np.arange(n) / SR
    env = np.exp(-t / 0.9) * (1 + 1.5 * np.exp(-t / 0.03)) * (1 - np.exp(-t / 0.0008))
    out = []
    for _ in range(2):
        s = signal.sosfilt(sos('highpass', 4500), white(n)) * 0.8 + 0.4 * svf(metal(n) + metal(n), 6000, 0.6, 'bp')
        out.append(fade_tail(s * env, 200))
    return out


def tom(f0):
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    f = f0 * (1 + 0.5 * np.exp(-t / 0.02))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.2) * (1 - np.exp(-t / 0.001))
    stick = svf(white(n), 2500, 0.8, 'bp') * np.exp(-t / 0.01) * 0.3
    return fade_tail(np.tanh(1.3 * (body + stick)), 50)


def variants(fn, count=4):
    return [fn() for _ in range(count)]


# ---------------- 演奏 ----------------
def render_notes():
    lead, resp, solo, bell = BUSES['lead'], BUSES['resp'], BUSES['solo'], BUSES['bell']
    for step, length, m, vel in S.LEAD:
        st = style(step)
        sec = S.section(step // S.BAR + 1)
        duty = st['lead_duty']
        cut = st['lead_cut'] if sec != 'D' else 2200
        left, right = pulse_voice(m, length, vel * (0.8 if sec == 'D' else 1.0), duty, cut)
        lead.add(at(step), left, right, pan=-0.06, rev=0.16, dly=st['lead_delay'])
    for step, length, m, vel in S.RESPONSE:
        left, right = pulse_voice(m, length, vel, 0.125, 3800, detune=2.5, bright=1600)
        resp.add(at(step), left, right, pan=0.32, rev=0.2, dly=0.08)
    for step, length, m, vel in S.HARMONY:
        left, right = pulse_voice(m, length, vel, 0.125, 3400, detune=2.5, bright=1400)
        resp.add(at(step), left, right, pan=0.38, rev=0.22, dly=0.06)
    for step, length, m, vel in S.SOLO:
        left, right = pulse_voice(m, length, vel, 0.125, 5200, detune=3, vib=False, gate_ratio=0.75,
                                  dec=0.08, sus=0.45, scoop=0.0, bright=3000)
        solo.add(at(step), left, right, pan=0.22 if (step // 2) % 2 else -0.22, rev=0.18, dly=0.14)
    for step, length, m, vel in S.BELL:
        left, right = bell_voice(m, length, vel)
        bell.add(at(step), left, right, pan=-0.2, rev=0.38, dly=0.2)

    for step, length, m, vel in S.BASS:
        BUSES['bass'].add(at(step), bass_voice(m, length, vel))

    for step, length, notes in S.PAD:
        level = style(step)['pad']
        left, right = pad_voice(notes, length, level)
        BUSES['pad'].add(at(step), left, right, rev=0.28)

    for i, (step, length, m, vel) in enumerate(S.SPARKLE):
        BUSES['sparkle'].add(at(step), sparkle_voice(m, vel), pan=0.55 if i % 2 else -0.55, rev=0.32, dly=0.25)
    for i, (step, length, notes, vel) in enumerate(S.PLUCK):
        BUSES['pluck'].add(at(step), pluck_voice(notes, vel), pan=-0.35 if i % 2 else 0.35, rev=0.2, dly=0.05)
    for step, length, tones, vel in S.CHIP:
        BUSES['chip'].add(at(step), chip_voice(tones, length, vel), pan=-0.42, rev=0.3, dly=0.12)

    glitter_rng = np.random.default_rng(7)
    for bar in S.GLITTER_BARS:
        for s in sorted(glitter_rng.choice(16, 3, replace=False)):
            step = (bar - 1) * S.BAR + int(s)
            tones = [n for n in range(88, 101) if n % 12 in S.chord_at(step)['tones']]
            m = int(glitter_rng.choice(tones))
            n = int(1.2 * SR)
            t = np.arange(n) / SR
            f = float(mtof(m))
            x = (np.sin(2 * np.pi * f * t) + 0.15 * np.sin(2 * np.pi * 3 * f * t)) * np.exp(-t / 0.35)
            x *= (1 - np.exp(-t / 0.002)) * glitter_rng.uniform(0.6, 1.0)
            BUSES['glitter'].add(at(step), fade_tail(x, 30), pan=glitter_rng.uniform(-0.8, 0.8), rev=0.6, dly=0.3)


def render_drums():
    kits = {
        'kick': [kick() for _ in range(2)],
        'snare': variants(snare),
        'clap': variants(clap, 3),
        'hat': [hat(0.035) for _ in range(6)],
        'ohat': [hat(0.26, 0.8) for _ in range(3)],
        'shaker': variants(shaker, 6),
        'crash': variants(crash, 2),
        'tom_hi': [tom(196)], 'tom_lo': [tom(131)],
    }
    target = {'kick': 'kick', 'snare': 'snare', 'clap': 'snare', 'hat': 'hats', 'ohat': 'hats', 'shaker': 'hats',
              'crash': 'cymbal', 'tom_hi': 'toms', 'tom_lo': 'toms'}
    send = {'kick': 0.02, 'snare': 0.16, 'clap': 0.2, 'hat': 0.04, 'ohat': 0.06, 'shaker': 0.05,
            'crash': 0.1, 'tom_hi': 0.2, 'tom_lo': 0.2}
    pans = {'hat': 0.22, 'ohat': 0.22, 'shaker': -0.3, 'tom_hi': -0.3, 'tom_lo': 0.25}
    counter = {}
    kicks = []
    hat_steps = sorted(s for s, nm, _ in S.DRUMS if nm == 'hat')
    for step, name, vel in S.DRUMS:
        i = counter.get(name, 0)
        counter[name] = i + 1
        sample = kits[name][i % len(kits[name])]
        pos = at(step)
        vel = vel * style(step)['drums']
        if name == 'kick':
            kicks.append(pos)
        if name == 'ohat':
            # 次の閉じたハイハットでオープンハイハットを止める
            nxt = next((at(s) for s in hat_steps if s > step), None)
            length = nxt - pos if nxt is not None and nxt - pos < len(sample[0]) else len(sample[0])
            sample = [fade_tail(ch[:length].copy(), 5) for ch in sample]
        if isinstance(sample, list):
            left, right = sample[0] * vel, sample[1] * vel
            BUSES[target[name]].add(pos, left, right, pan=pans.get(name, 0.0), rev=send[name])
        else:
            BUSES[target[name]].add(pos, sample * vel, pan=pans.get(name, 0.0), rev=send[name])
    # 盛り上げのノイズと、サビ・ループ頭の逆再生シンバル
    for start, length in S.RISERS:
        n = at(length)
        t = np.arange(n) / SR
        frac = t / t[-1]
        fc = 300 * (9000 / 300) ** (frac ** 1.4)
        chans = [svf(white(n), fc, 2.0, 'bp') * frac ** 2 for _ in range(2)]
        BUSES['fx'].add(at(start), fade_tail(chans[0], 15), fade_tail(chans[1], 15), rev=0.25)
    rev_crash = [ch[:int(1.6 * SR)][::-1].copy() for ch in kits['crash'][0]]
    for bar in (33, 65):
        end = at((bar - 1) * S.BAR)
        BUSES['fx'].add(end - len(rev_crash[0]), rev_crash[0] * 0.5, rev_crash[1] * 0.5, rev=0.15)
    return kicks


# ---------------- 効果 ----------------
@nb.njit(cache=True)
def _pingpong(x, d, fb, lpc):
    n = x.shape[0]
    out_l = np.zeros(n)
    out_r = np.zeros(n)
    buf_l = np.zeros(d)
    buf_r = np.zeros(d)
    idx = 0
    lp_l = 0.0
    lp_r = 0.0
    for i in range(n):
        lp_l += lpc * (buf_l[idx] - lp_l)
        lp_r += lpc * (buf_r[idx] - lp_r)
        out_l[i] = lp_l
        out_r[i] = lp_r
        buf_l[idx] = x[i] + fb * lp_r
        buf_r[idx] = fb * lp_l
        idx += 1
        if idx == d:
            idx = 0
    return out_l, out_r


@nb.njit(cache=True)
def _chorus(x, base, depth, rate, phase):
    n = x.shape[0]
    out = np.zeros(n)
    for i in range(n):
        d = base + depth * math.sin(2 * math.pi * rate * i / 48000.0 + phase)
        p = i - d
        j = int(math.floor(p))
        f = p - j
        if j >= 0 and j + 1 < n:
            out[i] = x[j] * (1 - f) + x[j + 1] * f
    return out


def loop_rate(hz):
    """ループの長さにちょうど整数周期が入る周波数にする（境目で揺れの位相がそろう）。"""
    seconds = LOOP / SR
    return max(1, round(hz * seconds)) / seconds


def reverb_ir(seconds=2.6, predelay=0.018):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    out = []
    for _ in range(2):
        nz = white(n)
        low = signal.sosfilt(sos('lowpass', 500), nz)
        high = signal.sosfilt(sos('highpass', 4000), nz)
        mid = nz - low - high
        x = low * 10 ** (-3 * t / 1.3) * 0.6 + mid * 10 ** (-3 * t / 1.7) + high * 10 ** (-3 * t / 0.75) * 0.7
        x[:int(predelay * SR)] = 0
        for tap, g in ((0.011, 0.5), (0.019, 0.35), (0.027, 0.3), (0.041, 0.22)):
            j = int((predelay + tap * rng.uniform(0.85, 1.15)) * SR)
            x[j] += g * rng.choice([-1, 1]) * 8
        x = signal.sosfilt(sos('highpass', 220), x)
        x = signal.sosfilt(sos('lowpass', 9000), x)
        out.append(x)
    ir = np.array(out)
    return ir / np.sqrt((ir ** 2).sum(axis=1).mean()) * 0.9


def duck_curve(kicks, depth, release=0.15):
    g = np.ones(N, np.float32)
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    shape = (1 - depth * np.minimum(1, t / 0.004) * np.exp(-np.maximum(t - 0.004, 0) / release)).astype(np.float32)
    for k in kicks + [k + LOOP for k in kicks if k < TAIL]:
        m = min(n, N - k)
        g[k:k + m] = np.minimum(g[k:k + m], shape[:m])
    return g


# ---------------- 計測 ----------------
K_SOS = signal.tf2sos([1.53512485958697, -2.69169618940638, 1.19839281085285],
                      [1.0, -1.69065929318241, 0.73248077421585])
K_SOS = np.vstack([K_SOS, signal.tf2sos([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])])


def block_loudness(x, block=0.4, hop=0.1):
    y = signal.sosfilt(K_SOS, x, axis=-1)
    p = (y ** 2).sum(axis=0) if y.ndim == 2 else y ** 2
    c = np.concatenate([[0], np.cumsum(p)])
    b, h = int(block * SR), int(hop * SR)
    starts = np.arange(0, len(p) - b + 1, h)
    return (c[starts + b] - c[starts]) / b


def lufs(x):
    z = block_loudness(np.asarray(x, float))
    z = z[z > 0]
    lk = -0.691 + 10 * np.log10(z)
    z = z[lk > -70]
    if not len(z):
        return -99.0
    rel = -0.691 + 10 * np.log10(z.mean()) - 10
    z = z[-0.691 + 10 * np.log10(z) > rel]
    return float(-0.691 + 10 * np.log10(z.mean()))


def true_peak(x):
    up = signal.resample_poly(x, 4, 1, axis=-1)
    return float(20 * np.log10(np.abs(up).max() + 1e-12))


# ---------------- 2回目以降の周回とつながる処理 ----------------
def circular(fn, x, pre=4 * SR, post=SR):
    ext = np.concatenate([x[:, -pre:], x, x[:, :post]], axis=1)
    return fn(ext)[:, pre:pre + x.shape[1]]


def fold(x):
    y = x[:, :LOOP].astype(np.float64)
    y[:, :TAIL] += x[:, LOOP:LOOP + TAIL]
    return y


@nb.njit(cache=True)
def _compress(x, thr, ratio, att, rel, knee):
    n = x.shape[1]
    out = np.empty_like(x)
    ga = math.exp(-1.0 / (att * 48000.0))
    gr = math.exp(-1.0 / (rel * 48000.0))
    env = 0.0
    for i in range(n):
        lvl = max(abs(x[0, i]), abs(x[1, i]))
        over = 20.0 * math.log10(lvl + 1e-9) - thr
        if 2 * over < -knee:
            red = 0.0
        elif 2 * abs(over) <= knee:
            red = (1.0 / ratio - 1.0) * (over + knee / 2) ** 2 / (2 * knee)
        else:
            red = (1.0 / ratio - 1.0) * over
        if red < env:
            env = ga * env + (1 - ga) * red
        else:
            env = gr * env + (1 - gr) * red
        g = 10.0 ** (env / 20.0)
        out[0, i] = x[0, i] * g
        out[1, i] = x[1, i] * g
    return out


@nb.njit(cache=True)
def _limit_gain(need, w, rel):
    n = need.shape[0]
    # 先読みの最小値（過去 w サンプル）→ 長さ w の移動平均 → リリース
    mins = np.empty(n)
    dq = np.empty(n, np.int64)
    head = 0
    tail = 0
    for i in range(n):
        while tail > head and need[dq[tail - 1]] >= need[i]:
            tail -= 1
        dq[tail] = i
        tail += 1
        if dq[head] <= i - w - 1:
            head += 1
        mins[i] = need[dq[head]]
    out = np.empty(n)
    acc = 0.0
    rc = math.exp(-1.0 / (rel * 48000.0))
    g = 1.0
    for i in range(n):
        acc += mins[i]
        if i >= w:
            acc -= mins[i - w]
        avg = acc / min(i + 1, w)
        if avg < g:
            g = avg
        else:
            g = avg + (g - avg) * rc
        out[i] = g
    return out


def limiter(x, ceiling_db=-1.3, look=0.003, rel=0.06):
    ceiling = 10 ** (ceiling_db / 20)
    up = np.abs(signal.resample_poly(x, 4, 1, axis=1))
    peak = up.reshape(2, -1, 4).max(axis=2).max(axis=0)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
    w = int(look * SR)
    g = _limit_gain(need, w, rel)
    # g[n] は x[n - w] 用に計算しているので、先へずらして遅延なしで掛ける
    return x * np.concatenate([g[w:], np.full(w, g[-1])])


def master_chain(x, gain_db):
    def run(y):
        y = signal.sosfilt(sos('highpass', 28), y, axis=1)
        y = signal.sosfilt(peaking(2700, -1.5, 0.9), y, axis=1)
        y = signal.sosfilt(shelf(11000, 1.5), y, axis=1)
        rms = 20 * np.log10(np.sqrt(np.mean(y ** 2)) + 1e-12)
        y = _compress(y, rms + 4.0, 1.7, 0.012, 0.18, 6.0)
        y = y * 10 ** (gain_db / 20)
        return limiter(y)
    return circular(run, x)


# ---------------- 全体 ----------------
def mix(target_lufs=-15.0, stems=None):
    t0 = time.time()
    render_notes()
    kicks = render_drums()
    print(f'rendered voices in {time.time() - t0:.1f}s')

    report = {}
    for bus in BUSES.values():
        level = lufs(bus.x[:, :LOOP])
        g = 10 ** ((bus.target - level) / 20) if level > -90 else 1.0
        bus.scale(g)
        report[bus.name] = (level, bus.target)

    for name, depth in (('bass', 0.38), ('pad', 0.5), ('sparkle', 0.22), ('pluck', 0.2), ('chip', 0.3), ('resp', 0.12)):
        d = duck_curve(kicks, depth)
        BUSES[name].x *= d
    pad = BUSES['pad'].x
    rate = loop_rate(0.37)
    for ch, ph in ((0, 0.0), (1, np.pi / 2)):
        pad[ch] = pad[ch] + 0.55 * _chorus(pad[ch].astype(float), 0.012 * SR, 0.0035 * SR, rate, ph)

    rev_in = sum(b.rev.astype(float) for b in BUSES.values())
    dly_in = sum(b.dly.astype(float) for b in BUSES.values())
    ir = reverb_ir()
    rev = np.array([signal.oaconvolve(rev_in, ir[ch])[:N] for ch in range(2)])
    rev *= duck_curve(kicks, 0.3, 0.2)
    dl, dr = _pingpong(dly_in, 3 * STEP_N, 0.36, 1 - math.exp(-2 * math.pi * 3800 / SR))
    dly = signal.sosfilt(sos('highpass', 300), np.array([dl, dr]), axis=1)

    drum_names = ('kick', 'snare', 'hats', 'cymbal', 'toms')
    drums = fold(sum(BUSES[n].x.astype(float) for n in drum_names))
    thr = 20 * np.log10(np.percentile(np.abs(drums), 99.9)) - 4
    drums = circular(lambda y: _compress(y, thr, 2.5, 0.008, 0.09, 4.0), drums)
    music = fold(sum(b.x.astype(float) for n, b in BUSES.items() if n not in drum_names))
    mixed = drums + music + fold(rev) * 0.55 + fold(dly) * 0.5
    if stems:
        stems.mkdir(parents=True, exist_ok=True)
        for name, bus in BUSES.items():
            sf.write(stems / f'{name}.flac', fold(bus.x).T.astype(np.float32) * 0.5, SR, subtype='PCM_24')
        sf.write(stems / 'reverb.flac', (fold(rev) * 0.55).T.astype(np.float32) * 0.5, SR, subtype='PCM_24')
        sf.write(stems / 'delay.flac', (fold(dly) * 0.5).T.astype(np.float32) * 0.5, SR, subtype='PCM_24')

    pre = lufs(mixed)
    out = master_chain(mixed, target_lufs - pre + 0.6)
    final = lufs(out)
    out = master_chain(mixed, target_lufs - pre + 0.6 + (target_lufs - final))
    print(f'mixed in {time.time() - t0:.1f}s')
    return out, report


def analyse(y, label):
    seconds = y.shape[1] / SR
    print(f'{label}: {seconds:.3f}s, {lufs(y):.2f} LUFS, true peak {true_peak(y):.2f} dBTP, '
          f'L/R correlation {np.corrcoef(y[0], y[1])[0, 1]:.3f}')
    for name, a, b in S.SECTIONS:
        seg = y[:, (a - 1) * S.BAR * STEP_N:b * S.BAR * STEP_N]
        print(f'  section {name:2s} bars {a:2d}-{b:2d}: {lufs(seg):6.2f} LUFS')
    spec = np.abs(np.fft.rfft(y.mean(axis=0) * np.hanning(y.shape[1]))) ** 2
    freqs = np.fft.rfftfreq(y.shape[1], 1 / SR)
    bands = [(20, 60), (60, 120), (120, 250), (250, 500), (500, 1000), (1000, 2000), (2000, 4000), (4000, 8000),
             (8000, 16000)]
    total = spec.sum()
    print('  spectrum: ' + ', '.join(f'{a}-{b}Hz {10 * np.log10(spec[(freqs >= a) & (freqs < b)].sum() / total):.1f}dB'
                                    for a, b in bands))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--wav', type=Path)
    ap.add_argument('--stems', type=Path, help='folder for the per-bus stems (for checking the mix)')
    ap.add_argument('--out', type=Path, default=OUT)
    ap.add_argument('--bitrate', type=float, default=0.4, help='libsndfile MP3 compression level (0=best)')
    args = ap.parse_args()

    problems = S.check()
    if problems:
        print('score problems:', *problems, sep='\n  ')
        sys.exit(1)
    y, report = mix(stems=args.stems)
    for name, (level, target) in report.items():
        print(f'  {name:8s} {level:7.2f} LUFS -> {target:6.1f}')
    analyse(y, 'loop')
    full = np.concatenate([y[:, -PAD:], y, y[:, :PAD]], axis=1).astype(np.float32)
    if args.wav:
        sf.write(args.wav, full.T, SR, subtype='FLOAT')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    sf.write(args.out, full.T, SR, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='CONSTANT',
             compression_level=args.bitrate)
    size = args.out.stat().st_size
    print(f'wrote {args.out} ({size / 1e6:.2f} MB, {size * 8 / (full.shape[1] / SR) / 1000:.0f} kbps), '
          f'loopStart {PAD / SR}s loopEnd {(PAD + LOOP) / SR}s')
    dec, rate = sf.read(args.out, always_2d=True)
    analyse(dec.T, 'decoded mp3')


if __name__ == '__main__':
    main()
