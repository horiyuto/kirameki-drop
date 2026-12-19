"""きらめきドロップのプレイ中BGM「きらきらチップポップ」の譜面（このゲームのための書き下ろし）。

150 BPM・4/4拍子・ハ長調・64小節（102.4秒）で、最後の小節から最初の小節へ切れ目なく戻る。
1ステップは16分音符（0.1秒）。音名は "E5:2" のように「音名:長さ（ステップ数）」、休符は "r"。
効果音のコンボ音（ハ長調のペンタトニック、C5〜E7）とぶつからないよう、ほとんどの小節をハ長調の和音にしている。
"""
import itertools
import re

BPM = 150
BAR = 16
BARS = 64
STEPS = BARS * BAR

# 区間: (名前, 最初の小節, 最後の小節)。小節番号は1から。
SECTIONS = [
    ('A', 1, 8),     # テーマ（メロディーと返し）
    ('A2', 9, 16),   # テーマ2回目（ハモりとエコーで厚く）
    ('B', 17, 24),   # 掛け合い（メロディーと返しが2小節ずつ）
    ('B2', 25, 32),  # サビ前の盛り上げ
    ('C', 33, 40),   # サビ
    ('C2', 41, 48),  # サビ2回目と締め
    ('D', 49, 56),   # 間奏（ハーフタイム、ベルの旋律）
    ('E', 57, 64),   # アルペジオのソロからテーマへ戻る
]


def section(bar):
    for name, a, b in SECTIONS:
        if a <= bar <= b:
            return name
    raise ValueError(bar)


CHORDS = (
    'C G/B Am Em/G F C/E Dm7 G7 '
    'C G/B Am Em/G F C/E Dm7|G7 C '
    'Am F G C Am F G C '
    'Dm7 Em7 F G Dm7 Em7 Fmaj7 G '
    'F G E7 Am Dm7 G7 C C7 '
    'F G E7 Am Dm7 G7 Dm7|G7 C '
    'Am Em F C Dm Am Bb G '
    'F G Em Am Dm7 G Ab Bb'
).split()
assert len(CHORDS) == BARS

PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
QUALITY = {'': (0, 4, 7), 'm': (0, 3, 7), '7': (0, 4, 7, 10), 'maj7': (0, 4, 7, 11), 'm7': (0, 3, 7, 10),
           'sus4': (0, 5, 7)}
MAJOR = (0, 2, 4, 5, 7, 9, 11)


def pitch_class(name):
    pc = PC[name[0]]
    for ch in name[1:]:
        pc += 1 if ch == '#' else -1 if ch == 'b' else 0
    return pc % 12


def parse_chord(sym):
    m = re.fullmatch(r'([A-G][#b]?)(maj7|m7|m|7|sus4)?(?:/([A-G][#b]?))?', sym)
    root = pitch_class(m.group(1))
    tones = tuple((root + i) % 12 for i in QUALITY[m.group(2) or ''])
    bass = pitch_class(m.group(3)) if m.group(3) else root
    if sym == 'E7':
        scale = (9, 11, 0, 2, 4, 5, 8)          # イ短調の和声的短音階
    elif sym in ('Ab', 'Bb'):
        scale = (0, 2, 3, 5, 7, 8, 10)          # ハ短調からの借用
    else:
        scale = MAJOR
    return {'sym': sym, 'root': root, 'tones': tones, 'bass': bass, 'scale': scale}


def chord_at(step):
    bar, s = divmod(step, BAR)
    parts = CHORDS[bar].split('|')
    return parse_chord(parts[min(len(parts) - 1, s * len(parts) // BAR)])


def midi(name):
    m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', name)
    acc = {'#': 1, 'b': -1, '': 0}[m.group(2)]
    return 12 * (int(m.group(3)) + 1) + PC[m.group(1)] + acc


def beat_velocity(step):
    s = step % BAR
    return 1.0 if s == 0 else 0.93 if s % 4 == 0 else 0.86 if s % 2 == 0 else 0.8


def line(bars):
    """{小節: "音名:長さ ..."} を (開始ステップ, 長さ, MIDI, 強さ) の列にする。"""
    notes = []
    for bar, text in sorted(bars.items()):
        pos = (bar - 1) * BAR
        for token in text.split():
            name, length = token.split(':')
            length = int(length)
            if name != 'r':
                notes.append((pos, length, midi(name), beat_velocity(pos)))
            pos += length
        assert pos == bar * BAR, f'bar {bar} has {pos - (bar - 1) * BAR} steps'
    return notes


# ---------------- メロディー（パルス波） ----------------
LEAD = line({
    1: 'E5:2 G5:2 C6:3 B5:1 C6:2 G5:2 E5:2 G5:2',
    2: 'A5:3 G5:1 D5:4 r:8',
    3: 'C5:2 E5:2 A5:3 G5:1 A5:2 E5:2 C5:2 E5:2',
    4: 'G5:3 F5:1 E5:4 r:8',
    5: 'F5:2 A5:2 C6:3 B5:1 C6:2 A5:2 F5:2 A5:2',
    6: 'G5:3 F5:1 E5:4 r:8',
    7: 'F5:2 E5:2 D5:2 F5:2 A5:2 G5:2 F5:2 A5:2',
    8: 'B5:3 A5:1 G5:2 F5:2 D5:4 r:4',
    9: 'E5:2 G5:2 C6:3 B5:1 C6:2 G5:2 E5:2 G5:2',
    10: 'A5:3 G5:1 D5:4 r:8',
    11: 'C5:2 E5:2 A5:3 G5:1 A5:2 E5:2 C5:2 E5:2',
    12: 'G5:3 F5:1 E5:4 r:8',
    13: 'F5:2 A5:2 C6:3 B5:1 C6:2 E6:2 D6:2 C6:2',
    14: 'D6:3 C6:1 G5:4 r:8',
    15: 'F5:2 A5:2 D6:2 C6:2 B5:2 G5:2 D6:2 B5:2',
    16: 'C6:4 G5:2 E5:2 C5:4 r:4',
    17: 'r:2 C5:1 D5:1 E5:2 A5:2 r:1 G5:2 E5:1 D5:2 C5:2',
    18: 'E5:3 F5:1 r:2 A5:2 G5:4 r:4',
    21: 'r:2 C5:1 D5:1 E5:2 A5:2 r:1 B5:2 C6:1 B5:2 A5:2',
    22: 'G5:3 A5:1 r:2 C6:2 A5:4 r:4',
    23: 'B5:2 A5:2 G5:2 D5:2 G5:2 A5:2 B5:2 D6:2',
    24: 'C6:4 G5:2 E5:2 G5:4 r:4',
    25: 'F5:4 E5:2 F5:2 A5:6 r:2',
    26: 'G5:4 A5:2 G5:2 B5:6 r:2',
    27: 'A5:4 G5:2 A5:2 C6:6 r:2',
    28: 'B5:4 A5:2 B5:2 D6:6 r:2',
    29: 'A5:2 G5:2 F5:2 A5:2 D6:4 C6:4',
    30: 'B5:2 A5:2 G5:2 B5:2 E6:4 D6:4',
    31: 'C6:2 B5:2 A5:2 C6:2 E6:4 C6:4',
    32: 'D6:6 B5:2 G5:2 r:2 C5:1 D5:1 E5:1 G5:1',
    33: 'A5:3 C6:3 A5:2 G5:2 A5:2 C6:4',
    34: 'B5:3 D6:3 B5:2 A5:2 G5:2 D5:4',
    35: 'G#5:3 B5:3 E6:2 D6:2 B5:2 G#5:4',
    36: 'A5:4 E5:2 A5:2 C6:4 B5:4',
    37: 'D6:3 C6:3 A5:2 F5:2 A5:2 C6:4',
    38: 'B5:3 A5:3 G5:2 F5:2 G5:2 B5:4',
    39: 'C6:4 E6:4 D6:2 C6:2 G5:4',
    40: 'r:4 E6:2 D6:2 C6:2 Bb5:2 G5:2 E5:2',
    41: 'A5:3 C6:3 A5:2 G5:2 A5:2 C6:4',
    42: 'B5:3 D6:3 B5:2 A5:2 G5:2 D6:4',
    43: 'E6:3 D6:3 B5:2 G#5:2 B5:2 D6:4',
    44: 'C6:4 B5:2 A5:2 E5:4 A5:4',
    45: 'A5:3 D6:3 C6:2 A5:2 F5:2 A5:4',
    46: 'B5:3 D6:3 C6:2 B5:2 A5:2 G5:4',
    47: 'F5:2 A5:2 D6:4 B5:2 D6:2 G5:4',
    48: 'C6:12 r:4',
    # 間奏の後半はベルの旋律を1オクターブ下で重ねる
    53: 'F4:4 A4:4 D5:6 C5:2',
    54: 'C5:8 E5:4 A4:4',
    55: 'D5:4 Bb4:4 F4:4 Bb4:4',
    56: 'B4:6 A4:2 G4:8',
    61: 'F5:4 A5:4 C6:4 D6:4',
    62: 'B5:4 D6:4 G5:4 B5:4',
    63: 'C6:4 Ab5:4 Eb5:4 Ab5:4',
    64: 'D6:4 C6:2 Bb5:2 F5:4 r:4',
})

# ---------------- 返し（細いパルス波） ----------------
RESPONSE = line({
    2: 'r:8 B4:2 D5:1 G5:1 F5:2 D5:2',
    4: 'r:8 B4:2 E5:1 G5:1 B5:2 G5:2',
    6: 'r:8 C5:2 E5:1 G5:1 C6:2 A5:2',
    8: 'r:12 G4:1 A4:1 B4:1 D5:1',
    10: 'r:8 D5:2 G5:1 B5:1 D6:2 B5:2',
    12: 'r:8 E5:2 G5:1 B5:1 D6:2 B5:2',
    14: 'r:8 C5:2 E5:1 G5:1 C6:2 A5:2',
    16: 'r:12 E5:1 D5:1 C5:1 B4:1',
    19: 'r:2 B4:1 C5:1 D5:2 G5:2 r:1 F5:2 D5:1 C5:2 B4:2',
    20: 'D5:3 E5:1 r:2 G5:2 E5:4 r:4',
    25: 'C5:8 D5:8',
    26: 'E5:8 D5:8',
    27: 'F5:8 E5:8',
    28: 'D5:8 G5:8',
    40: 'E5:2 G5:2 r:12',
    48: 'E5:8 G5:4 E5:1 D5:1 C5:1 B4:1',
})

# ---------------- 間奏のベル ----------------
BELL = line({
    49: 'E5:4 A5:4 C6:6 B5:2',
    50: 'B5:8 G5:4 E5:4',
    51: 'A5:4 C6:4 E6:6 D6:2',
    52: 'C6:8 G5:4 E5:4',
    53: 'F5:4 A5:4 D6:6 C6:2',
    54: 'C6:8 E6:4 A5:4',
    55: 'D6:4 Bb5:4 F5:4 Bb5:4',
    56: 'B5:6 A5:2 G5:8',
})


def avoid(pc, ch):
    """和音の構成音の半音上（短9度）になる音。"""
    return any((pc - t) % 12 == 1 for t in ch['tones'])


def harmonize(notes, bars):
    """メロディーの下に、和音の構成音（なければ音階の3度下）でハモりを付ける。"""
    out = []
    for step, length, note, vel in notes:
        if (step // BAR) + 1 not in bars:
            continue
        ch = chord_at(step)
        cands = [n for n in range(note - 9, note - 2) if n % 12 in ch['tones']]
        scale = [n for n in range(note - 4, note - 2) if n % 12 in ch['scale'] and not avoid(n % 12, ch)]
        if note % 12 in ch['tones'] and cands:
            h = max(cands)
        elif scale:
            h = scale[-1]
        else:
            h = max(n for n in range(note - 7, note - 2) if n % 12 in ch['tones'])
        out.append((step, length, h, vel * 0.8))
    return out


HARMONY = harmonize(LEAD, set(range(9, 16, 2)) | {23, 24} | set(range(29, 33)) | set(range(33, 40)) | set(range(41, 48)))
HARMONY = [n for n in HARMONY if not (31 * BAR + 12 <= n[0] < 32 * BAR)]  # サビ直前の駆け上がりは単音


def ladder(ch, low=64, high=92):
    return [n for n in range(low, high + 1) if n % 12 in ch['tones']]


SOLO_PATTERNS = {
    57: [0, 1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 3],
    58: [1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6, 5, 4, 3, 4],
    59: [2, 3, 4, 5, 6, 5, 4, 3, 4, 5, 6, 5, 4, 3, 2, 1],
    60: [6, 5, 4, 3, 4, 3, 2, 1, 2, 1, 0, 1, 2, 3, 4, 5],
    61: [0, 1, 2, 1, 0, 1, 2, 3, 0, 1, 2, 1, 0, 1, 2, 3],
    62: [0, 1, 2, 1, 0, 1, 2, 3, 1, 2, 3, 2, 1, 2, 3, 4],
}


def solo():
    out = []
    for bar, pat in SOLO_PATTERNS.items():
        for s, k in enumerate(pat):
            step = (bar - 1) * BAR + s
            lad = ladder(chord_at(step))
            soft = 0.62 if bar >= 61 else 1.0
            out.append((step, 1, lad[k], (0.95 if s % 4 == 0 else 0.78) * soft))
    return out


SOLO = solo()

# ---------------- ベース ----------------
BASS_PATTERNS = {
    # (ステップ, 長さ, 'R'根音 / 'O'オクターブ上 / 'F'5度上, 強さ)
    'light': [(0, 2, 'R', 1.0), (3, 1, 'O', .72), (4, 2, 'R', .9), (6, 2, 'O', .82),
              (8, 2, 'R', .95), (11, 1, 'O', .72), (12, 2, 'R', .9), (14, 2, 'O', .82)],
    'bounce': [(0, 2, 'R', 1.0), (2, 1, 'O', .8), (3, 1, 'R', .66), (4, 2, 'R', .9), (6, 1, 'O', .8), (7, 1, 'R', .62),
               (8, 2, 'R', .95), (10, 1, 'O', .8), (11, 1, 'R', .66), (12, 2, 'R', .9), (14, 1, 'O', .84), (15, 1, 'F', .7)],
    'sync': [(0, 3, 'R', 1.0), (3, 3, 'R', .85), (6, 2, 'O', .85), (8, 3, 'R', .95), (11, 3, 'R', .82), (14, 2, 'F', .8)],
    'drive': [(s, 2, 'O' if s % 8 == 6 else 'R', .95 if s % 4 == 0 else .8) for s in range(0, 16, 2)],
    'long': [(0, 10, 'R', .9), (10, 2, 'R', .7), (12, 4, 'O', .78)],
    'long2': [(0, 3, 'R', .95), (3, 3, 'R', .8), (6, 2, 'O', .82), (8, 8, 'R', .88)],
    'stop': [(0, 8, 'R', 1.0)],
}


def bass_pattern(bar):
    sec = section(bar)
    if bar == 48:
        return 'stop'
    return {'A': 'light', 'B': 'sync', 'B2': 'drive'}.get(sec) or (
        ('long' if bar <= 52 else 'long2') if sec == 'D' else 'bounce')


def bass_note(ch):
    n = 36 + ch['bass']
    return n + 12 if n < 38 else n   # D2〜C#3の範囲


def bass():
    out = []
    for bar in range(1, BARS + 1):
        for s, length, kind, vel in BASS_PATTERNS[bass_pattern(bar)]:
            step = (bar - 1) * BAR + s
            if bar == 32 and s >= 12:
                continue   # サビ前の一瞬の空白
            note = bass_note(chord_at(step)) + {'R': 0, 'O': 12, 'F': 7}[kind]
            out.append((step, length, note, vel))
    return out


BASS = bass()


def voicings():
    """和音の各区間を、前の和音から動きの少ない4声（E3〜D5）にする。"""
    out, prev = [], [55, 60, 64, 67]
    for bar in range(1, BARS + 1):
        parts = CHORDS[bar - 1].split('|')
        for i, sym in enumerate(parts):
            ch = parse_chord(sym)
            pool = [n for n in range(52, 75) if n % 12 in ch['tones']]
            best = None
            for combo in itertools.combinations(pool, 4):
                if {n % 12 for n in combo} != set(ch['tones']):
                    continue
                if any(b - a < 3 for a, b in zip(combo, combo[1:])):
                    continue
                cost = sum(abs(a - b) for a, b in zip(combo, prev))
                if best is None or cost < best[0]:
                    best = (cost, combo)
            prev = list(best[1])
            length = BAR // len(parts)
            out.append(((bar - 1) * BAR + i * length, length, prev))
    return out


PAD = voicings()


def sparkle():
    """きらきらしたアルペジオ（区間ごとに動きを変える）。"""
    out = []
    for bar in range(1, BARS + 1):
        sec = section(bar)
        for s in range(16):
            step = (bar - 1) * BAR + s
            lad = ladder(chord_at(step), 76, 100)
            if bar == 48:
                if s >= 8 or s % 2:
                    continue
                k, v = 4 - s // 2, 0.7
            elif sec == 'A':
                if s % 2:
                    continue
                k, v = [0, 1, 2, 3, 1, 2, 3, 4][s // 2], 0.75
            elif sec in ('A2', 'C', 'C2'):
                k, v = [0, 2, 1, 3, 2, 4, 3, 5][s % 8], 0.8 if s % 2 == 0 else 0.6
            elif sec == 'B2':
                if bar <= 28 and s % 2:
                    continue
                k, v = (s // 2 if bar <= 28 else s // 2 + (s % 2) * 2), 0.55 + 0.4 * (bar - 25) / 7
            elif sec == 'D':
                if s % 2:
                    continue
                k, v = [0, 1, 2, 1, 3, 2, 1, 2][s // 2], 0.55
            elif sec == 'E' and bar >= 63:
                k, v = s // 2 + s % 2, 0.6 + 0.3 * s / 15
            else:
                continue
            out.append((step, 1, lad[min(k, len(lad) - 1)], v))
    return out


SPARKLE = sparkle()


def pad_at(step):
    return next(v for st, ln, v in PAD if st <= step < st + ln)


def plucks():
    """掛け合い区間の裏拍の和音（チップ風の短いカッティング）。"""
    out = []
    for bar in range(17, 25):
        for s in (2, 6, 10, 14):
            step = (bar - 1) * BAR + s
            out.append((step, 1, [n + 12 for n in pad_at(step)[1:]], 0.85 if s in (6, 14) else 0.72))
    return out


PLUCK = plucks()


def chip_arps():
    """サビで鳴らす、1音ずつ高速に切り替えるファミコン風の和音。"""
    out = []
    for bar in range(33, 48):
        for half in (0, 8):
            step = (bar - 1) * BAR + half
            ch = chord_at(step)
            root = 60 + ch['root'] if ch['root'] < 8 else 48 + ch['root']
            tones = sorted({root + ((t - ch['root']) % 12) for t in ch['tones']})
            out.append((step, 6, tones + [root + 12], 0.8))
    return out


CHIP = chip_arps()


# ---------------- ドラム ----------------
def drums():
    hits = []

    def add(bar, steps, name, vel):
        for s in steps:
            hits.append(((bar - 1) * BAR + s, name, vel(s) if callable(vel) else vel))

    eighths = range(0, 16, 2)
    for bar in range(1, BARS + 1):
        sec = section(bar)
        if sec == 'A':
            add(bar, [0, 8] + ([10] if bar % 2 == 0 else []), 'kick', 1.0)
            add(bar, [4, 12], 'snare', 0.9)
            add(bar, eighths, 'hat', lambda s: 0.8 if s % 4 == 0 else 0.6)
            if bar == 8:
                add(bar, [13, 14, 15], 'snare', lambda s: 0.45 + 0.15 * (s - 13))
        elif sec == 'A2':
            add(bar, [0, 6, 8] + ([11] if bar % 2 == 0 else []), 'kick', 1.0)
            add(bar, [4, 12], 'snare', 1.0)
            add(bar, range(16), 'hat', lambda s: 0.85 if s % 4 == 0 else 0.65 if s % 2 == 0 else 0.42)
            add(bar, [14], 'ohat', 0.6)
            add(bar, range(1, 16, 2), 'shaker', 0.5)
            if bar == 16:
                add(bar, [8, 10, 12], 'tom_hi', 0.85)
                add(bar, [13, 14, 15], 'tom_lo', lambda s: 0.75 + 0.08 * (s - 13))
        elif sec == 'B':
            add(bar, [0, 6, 10], 'kick', 0.95)
            add(bar, [4, 12], 'clap', 0.9)
            add(bar, [2, 6, 10, 14], 'ohat', 0.38)
            add(bar, [0, 4, 8, 12], 'hat', 0.5)
            add(bar, range(16), 'shaker', lambda s: 0.45 if s % 2 else 0.3)
            if bar == 24:
                add(bar, [12, 14, 15], 'snare', lambda s: 0.6 + 0.12 * (s - 12))
        elif sec == 'B2':
            if bar <= 28:
                add(bar, [0, 8], 'kick', 0.95)
                add(bar, [4, 12], 'snare', 0.9)
                add(bar, eighths, 'hat', lambda s: 0.75 if s % 4 == 0 else 0.55)
            elif bar <= 30:
                add(bar, [0, 4, 8, 12], 'kick', 0.95)
                add(bar, [4, 12], 'snare', 0.95)
                add(bar, range(16), 'hat', lambda s: 0.8 if s % 4 == 0 else 0.6 if s % 2 == 0 else 0.4)
            elif bar == 31:
                add(bar, [0, 4, 8, 12], 'kick', 0.95)
                add(bar, eighths, 'snare', lambda s: 0.5 + 0.03 * s)
                add(bar, range(16), 'hat', 0.45)
            else:
                add(bar, [0], 'kick', 1.0)
                add(bar, range(12), 'snare', lambda s: 0.55 + 0.04 * s)
        elif sec in ('C', 'C2'):
            if bar == 48:
                add(bar, [0], 'kick', 1.0)
                add(bar, [0], 'crash', 0.9)
                continue
            add(bar, [0, 4, 8, 12], 'kick', 1.0)
            add(bar, [4, 12], 'snare', 1.0)
            add(bar, [4, 12], 'clap', 0.75)
            add(bar, [2, 6, 10, 14], 'ohat', 0.62)
            add(bar, [1, 3, 5, 7, 9, 11, 13, 15], 'hat', 0.45)
            add(bar, range(16), 'shaker', lambda s: 0.5 if s % 2 else 0.32)
            if bar in (40, 47):
                add(bar, [13, 14, 15], 'snare', lambda s: 0.6 + 0.12 * (s - 13))
                add(bar, [10, 11], 'tom_hi', 0.8)
        elif sec == 'D':
            add(bar, [0] + ([10] if bar >= 53 else []), 'kick', 0.85)
            add(bar, [8], 'clap', 0.75 if bar <= 52 else 0.85)
            add(bar, eighths, 'hat', lambda s: 0.45 if s % 4 == 0 else 0.32)
            if bar >= 53:
                add(bar, range(1, 16, 2), 'shaker', 0.4)
            if bar == 56:
                add(bar, range(8, 16), 'snare', lambda s: 0.4 + 0.07 * (s - 8))
                add(bar, [12, 14], 'tom_hi', 0.7)
                add(bar, [13, 15], 'tom_lo', 0.75)
        elif sec == 'E':
            if bar <= 63:
                add(bar, [0, 4, 8, 12], 'kick', 0.95)
                add(bar, [4, 12], 'snare', 0.95)
                add(bar, range(16), 'hat', lambda s: 0.75 if s % 4 == 0 else 0.55 if s % 2 == 0 else 0.38)
                if bar >= 61:
                    add(bar, [2, 6, 10, 14], 'ohat', 0.5)
                    add(bar, [4, 12], 'clap', 0.7)
                if bar == 63:
                    add(bar, [14, 15], 'tom_hi', 0.75)
            else:
                add(bar, [0, 8], 'kick', 1.0)
                add(bar, [0, 2, 4, 6], 'snare', 0.6)
                add(bar, range(8, 16), 'snare', lambda s: 0.55 + 0.06 * (s - 8))
                add(bar, [8, 10], 'tom_hi', 0.8)
                add(bar, [12, 14], 'tom_lo', 0.85)
    for bar in (1, 9, 33, 41, 57):
        hits.append(((bar - 1) * BAR, 'crash', 0.85))
    hits.append(((25 - 1) * BAR, 'crash', 0.55))
    return sorted(hits)


DRUMS = drums()

# 盛り上げのノイズ（開始ステップ, 長さ）
RISERS = [((31 - 1) * BAR, 2 * BAR - 4), ((63 - 1) * BAR, 2 * BAR)]
# 間奏のきらめき（音の高い単音）を入れる小節
GLITTER_BARS = range(49, 57)

# 区間ごとの音色
STYLE = {
    'A': dict(lead_duty=0.25, lead_cut=4200, lead_delay=0.10, pad=0.7, drums=0.82),
    'A2': dict(lead_duty=0.25, lead_cut=4600, lead_delay=0.16, pad=0.85, drums=0.95),
    'B': dict(lead_duty=0.5, lead_cut=3000, lead_delay=0.08, pad=0.8, drums=0.82),
    'B2': dict(lead_duty=0.25, lead_cut=4400, lead_delay=0.12, pad=0.95, drums=0.92),
    'C': dict(lead_duty=0.25, lead_cut=5200, lead_delay=0.18, pad=1.0, drums=1.0),
    'C2': dict(lead_duty=0.25, lead_cut=5200, lead_delay=0.18, pad=1.0, drums=1.0),
    'D': dict(lead_duty=0.5, lead_cut=2600, lead_delay=0.22, pad=1.15, drums=0.88),
    'E': dict(lead_duty=0.25, lead_cut=4800, lead_delay=0.15, pad=0.9, drums=0.95),
}


def check():
    """旋律の音が和音の音階から外れていないか、強拍で和音と半音でぶつからないかを確かめる。"""
    problems = []
    for label, notes in (('lead', LEAD), ('response', RESPONSE), ('bell', BELL), ('harmony', HARMONY), ('solo', SOLO)):
        for step, length, note, vel in notes:
            ch = chord_at(step)
            pc = note % 12
            if pc in ch['tones']:
                continue
            if pc not in ch['scale']:
                problems.append((label, step // BAR + 1, step % BAR, note, ch['sym'], 'out of scale'))
            elif label == 'harmony' and length >= 2 and avoid(pc, ch):
                problems.append((label, step // BAR + 1, step % BAR, note, ch['sym'], 'harmony on a minor 9th'))
            elif length >= 3 and step % 4 == 0 and avoid(pc, ch):
                problems.append((label, step // BAR + 1, step % BAR, note, ch['sym'], 'minor 2nd above chord tone'))
    # 同時に鳴る旋律どうしの半音・長7度のぶつかり（2ステップ以上重なるもの）
    voices = {'lead': LEAD, 'response': RESPONSE, 'harmony': HARMONY, 'bell': BELL}
    for (a, na), (b, nb) in itertools.combinations(voices.items(), 2):
        for s1, l1, m1, _ in na:
            for s2, l2, m2, _ in nb:
                overlap = min(s1 + l1, s2 + l2) - max(s1, s2)
                if overlap >= 2 and abs(m1 - m2) % 12 in (1, 11):
                    problems.append((a, b, s1 // BAR + 1, s1 % BAR, m1, m2, 'clash'))
    return problems


if __name__ == '__main__':
    for p in check():
        print(p)
    print(len(LEAD), 'lead,', len(RESPONSE), 'response,', len(HARMONY), 'harmony,', len(BASS), 'bass,',
          len(SPARKLE), 'sparkle,', len(DRUMS), 'drum hits')
