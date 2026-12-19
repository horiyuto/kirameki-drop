/* きらめきドロップ - 効果音とBGM。効果音とメニュー・ボスなどの曲は Web Audio で合成し、
   プレイ中の曲は tools/bgm で合成・ミックスした音源（assets/bgm-kirameki.mp3）を鳴らす。 */
(function (root) {
  'use strict';

  const AU = { ctx: null, muted: false, mode: 'menu', key: null };
  // プレイ中の曲。ファイルの前後0.5秒は曲の終わりと頭の折り返しなので、その内側をループする。
  // 読み込めないあいだや失敗したときは、モードごとの合成曲（SONGS）を代わりに鳴らす。
  const TRACK = { url: 'assets/bgm-kirameki.mp3', start: 0.5, end: 102.9, gain: 1.2, modes: ['battle', 'puzzle', 'daily'] };
  const mtof = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };

  function init() {
    if (!AU.ctx) {
      const C = root.AudioContext || root.webkitAudioContext;
      if (!C) return null;
      const c = new C();
      const master = c.createGain();
      master.gain.value = AU.muted ? 0 : 0.9;
      const comp = c.createDynamicsCompressor();
      master.connect(comp).connect(c.destination);
      setup(c, master);
      setMusic(AU.mode);
      setInterval(() => { if (c.state === 'running') schedule(); }, 60);
      preload();
    }
    // iOS では着信などのあとに 'interrupted' になるので、running 以外は再開を試す。
    if (AU.ctx.state !== 'running' && AU.ctx.state !== 'closed' && !document.hidden) {
      const p = AU.ctx.resume();
      if (p && p.catch) p.catch(function () {});
    }
    return AU.ctx;
  }

  function setup(c, master) {
    AU.ctx = c;
    AU.master = master;
    AU.track = null;
    AU.key = null;
    AU.src = null;
    AU.sfx = c.createGain();
    AU.sfx.gain.value = 0.8;
    AU.sfx.connect(master);
    const len = c.sampleRate * 0.5, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    AU.noise = b;
    initMusic(c);
  }

  function tone(f, t, dur, o) {
    o = o || {};
    const c = AU.ctx;
    if (!c) return;
    const os = c.createOscillator(), g = c.createGain();
    os.type = o.type || 'sine';
    os.frequency.setValueAtTime(f, t);
    if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const v = o.vol == null ? 0.2 : o.vol;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + (o.a || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(g).connect(o.bus || AU.sfx);
    os.start(t);
    os.stop(t + dur + 0.05);
  }

  function noise(t, dur, vol, freq, bus, q, type) {
    const c = AU.ctx;
    if (!c) return;
    const s = c.createBufferSource();
    s.buffer = AU.noise;
    const f = c.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.value = freq || 2000;
    f.Q.value = q || 1;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus || AU.sfx);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  const PENTA = [0, 2, 4, 7, 9];
  let lastSwap = 0;
  const on = function () { return !!AU.ctx; };
  const now = function () { return AU.ctx.currentTime; };
  const SE = {
    pick: function () { if (on()) tone(880, now(), 0.08, { type: 'triangle', vol: 0.12, to: 1320 }); },
    swap: function () {
      if (!on()) return;
      const n = performance.now();
      if (n - lastSwap < 35) return;
      lastSwap = n;
      tone(1500 + Math.random() * 200, now(), 0.04, { type: 'square', vol: 0.035 });
    },
    combo: function (i) {
      if (!on()) return;
      const t = now(), k = Math.min(i - 1, 14), m = 72 + Math.floor(k / 5) * 12 + PENTA[k % 5];
      tone(mtof(m), t, 0.28, { type: 'triangle', vol: 0.22 });
      tone(mtof(m + 12), t + 0.02, 0.22, { type: 'sine', vol: 0.1 });
      noise(t, 0.08, 0.06, 6000, null, 2);
    },
    shape: function () {
      if (!on()) return;
      const t = now();
      [79, 83, 86, 91, 95].forEach(function (m, i) { tone(mtof(m), t + i * 0.04, 0.3, { type: 'square', vol: 0.05 }); });
      noise(t, 0.4, 0.05, 9000, null, 4);
    },
    hit: function (color, big) {
      if (!on()) return;
      const t = now(), base = { fire: 180, water: 260, wood: 220, light: 420, dark: 140 }[color] || 200;
      noise(t, big ? 0.25 : 0.14, big ? 0.35 : 0.22, base * 6, null, 0.8);
      tone(base * 2, t, 0.18, { type: 'sawtooth', vol: 0.08, to: base });
    },
    guard: function () { if (!on()) return; const t = now(); tone(1800, t, 0.12, { type: 'square', vol: 0.05, to: 1200 }); tone(900, t, 0.15, { type: 'square', vol: 0.04 }); },
    heal: function () { if (!on()) return; const t = now(); [76, 81, 84, 88].forEach(function (m, i) { tone(mtof(m), t + i * 0.06, 0.3, { vol: 0.09 }); }); },
    enemy: function () { if (!on()) return; const t = now(); tone(120, t, 0.35, { type: 'sawtooth', vol: 0.18, to: 50 }); noise(t, 0.3, 0.3, 300, null, 0.7); },
    jam: function () { if (!on()) return; const t = now(); for (let i = 0; i < 4; i++) tone(300 - i * 40, t + i * 0.05, 0.12, { type: 'square', vol: 0.05 }); },
    chain: function () { if (!on()) return; const t = now(); [0, 0.07, 0.14].forEach(function (d, i) { tone(2400 - i * 300, t + d, 0.09, { type: 'square', vol: 0.04 }); tone(3100 - i * 200, t + d, 0.05, { type: 'triangle', vol: 0.05 }); }); },
    unchain: function () { if (!on()) return; const t = now(); [1800, 2400, 3000].forEach(function (f, i) { tone(f, t + i * 0.05, 0.12, { type: 'triangle', vol: 0.06 }); }); },
    bombSet: function () { if (!on()) return; const t = now(); noise(t, 0.25, 0.12, 4000, null, 6); tone(500, t, 0.15, { type: 'square', vol: 0.04, to: 900 }); },
    boom: function () { if (!on()) return; const t = now(); noise(t, 0.6, 0.6, 180, null, 0.5, 'lowpass'); tone(90, t, 0.5, { type: 'sine', vol: 0.4, to: 35 }); },
    locked: function () { if (!on()) return; tone(220, now(), 0.08, { type: 'square', vol: 0.06, to: 160 }); },
    skill: function () { if (!on()) return; const t = now(); [72, 76, 79, 84, 88].forEach(function (m, i) { tone(mtof(m), t + i * 0.045, 0.35, { type: 'triangle', vol: 0.12 }); }); noise(t, 0.5, 0.05, 8000, null, 3); },
    wave: function () { if (!on()) return; const t = now(); [67, 72, 76].forEach(function (m, i) { tone(mtof(m), t + i * 0.1, 0.4, { type: 'triangle', vol: 0.14 }); }); },
    defeat: function () { if (!on()) return; const t = now(); tone(600, t, 0.5, { type: 'sawtooth', vol: 0.08, to: 80 }); noise(t, 0.4, 0.2, 900); },
    score: function () { if (!on()) return; const t = now(); tone(mtof(84), t, 0.07, { type: 'square', vol: 0.05 }); tone(mtof(91), t + 0.06, 0.12, { type: 'square', vol: 0.05 }); },
    clear: function () {
      if (!on()) return;
      const t = now();
      [72, 76, 79, 84, 79, 84, 88].forEach(function (m, i) { tone(mtof(m), t + i * 0.12, 0.45, { type: 'triangle', vol: 0.16 }); });
      [60, 64, 67].forEach(function (m) { tone(mtof(m), t + 0.72, 1.2, { vol: 0.09 }); });
    },
    miss: function () { if (!on()) return; const t = now(); [72, 69, 65].forEach(function (m, i) { tone(mtof(m), t + i * 0.13, 0.3, { type: 'triangle', vol: 0.1 }); }); },
    lose: function () { if (!on()) return; const t = now(); [67, 63, 60, 55].forEach(function (m, i) { tone(mtof(m), t + i * 0.22, 0.5, { type: 'triangle', vol: 0.13 }); }); },
    tick: function () { if (on()) tone(2000, now(), 0.03, { type: 'square', vol: 0.03 }); }
  };

  /* ---------- BGM（音名:長さ、1ステップは16分音符） ---------- */
  // ベースのルートと、パッドの転回形（MIDI ノート番号）
  const CHORDS = {
    Am: [45, 57, 60, 64], F: [41, 57, 60, 65], C: [36, 55, 60, 64], G: [43, 55, 59, 62],
    E: [40, 56, 59, 64], Em: [40, 55, 59, 64], Dm: [38, 57, 62, 65], Esus4: [40, 57, 59, 64],
    Bb: [46, 58, 62, 65], A: [45, 57, 61, 64], Gm: [43, 55, 58, 62]
  };
  const fastArp = [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 5, 4, 3, 2];
  const SONGS = {
    menu: compose({
      bpm: 96, chords: 'Am F C G  Am F C G  F G Em Am  Dm G Esus4 E',
      lead: [
        'E5:4 A5:4 G5:2 E5:2 C5:4', 'D5:2 C5:2 A4:4 C5:8',
        'E5:4 G5:4 E5:2 D5:2 C5:4', 'D5:6 B4:2 G4:8',
        'E5:4 A5:4 B5:2 C6:2 B5:4', 'A5:4 G5:2 F5:2 E5:4 C5:4',
        'D5:2 E5:2 G5:6 A5:2 G5:4', 'G5:4 F5:2 E5:2 D5:8',
        'C6:6 A5:2 F5:4 A5:4', 'B5:6 G5:2 D5:4 G5:4',
        'G5:6 E5:2 B4:4 E5:4', 'A5:4 E5:4 C5:2 B4:2 A4:4',
        'F5:4 A5:4 D6:4 C6:4', 'B5:6 A5:2 G5:4 F5:4',
        'E5:4 A5:4 B5:8', 'G#5:8 r:4 B4:4'
      ],
      bass: [[0, 6, 0], [6, 2, 0], [8, 4, 12], [12, 4, 7]], arp: [0, 1, 2, 3, 2, 1, 0, 1], up: 12
    }),
    battle: compose({
      bpm: 132, chords: 'Am F G E  Am F G E  F G Em Am  F G E E  Dm Em F G  Dm Em F E',
      lead: [
        'A4:2 C5:2 E5:4 D5:2 E5:2 A5:4', 'G5:2 F5:2 E5:2 D5:2 C5:4 A4:4',
        'B4:2 D5:2 G5:4 F5:2 G5:2 B5:4', 'G#5:6 E5:2 B4:4 G#4:4',
        'A4:2 C5:2 E5:4 D5:2 E5:2 A5:2 B5:2', 'C6:4 B5:2 A5:2 G5:2 F5:2 E5:2 F5:2',
        'G5:4 D5:2 G5:2 B5:4 A5:2 G5:2', 'E5:4 G#5:4 B5:8',
        'C6:8 A5:4 F5:4', 'D6:8 B5:4 G5:4',
        'B5:8 G5:4 E5:4', 'C6:6 B5:2 A5:8',
        'A5:4 G5:2 F5:2 E5:4 F5:4', 'G5:4 F5:2 E5:2 D5:4 B4:4',
        'E5:2 F5:2 G#5:4 B5:4 D6:4', 'G#5:4 B5:4 E6:8',
        'D5:2 F5:2 A5:2 F5:2 D6:4 A5:4', 'E5:2 G5:2 B5:2 G5:2 E6:4 B5:4',
        'F5:2 A5:2 C6:2 A5:2 C6:4 A5:2 F5:2', 'G5:2 B5:2 D6:2 B5:2 G5:4 D5:4',
        'D5:2 F5:2 A5:2 F5:2 D6:4 A5:4', 'E5:2 G5:2 B5:2 G5:2 E6:4 B5:4',
        'C6:4 A5:4 F5:2 G5:2 A5:4', 'G#5:4 E5:4 B4:4 G#4:4'
      ],
      bass: [0, 0, 12, 0, 0, 12, 0, 12].map((off, i) => [i * 2, 2, off]), arp: fastArp, drums: 'battle'
    }),
    boss: compose({
      bpm: 150, chords: 'Dm Bb C A  Dm Bb C A  Gm Dm A Dm  Gm Bb A A  Bb C Dm Dm  Bb C A A',
      lead: [
        'D5:4 A5:4 F5:2 E5:2 D5:4', 'F5:4 D5:2 F5:2 Bb5:8',
        'A5:2 G5:2 E5:4 G5:4 C6:4', 'C#6:6 A5:2 E5:4 C#5:4',
        'D6:4 A5:4 F5:2 G5:2 A5:4', 'Bb5:4 A5:2 G5:2 F5:4 D5:4',
        'E5:2 F5:2 G5:4 C6:4 Bb5:2 G5:2', 'A5:6 G5:2 E5:4 C#5:4',
        'G5:8 Bb5:4 D6:4', 'A5:8 F5:4 D5:4',
        'E5:4 A5:4 C#6:8', 'D6:8 A5:4 F5:4',
        'Bb5:6 A5:2 G5:4 D5:4', 'F5:6 G5:2 Bb5:4 D6:4',
        'C#6:4 B5:2 A5:2 G5:2 F5:2 E5:4', 'E5:2 F5:2 G5:2 A5:2 C#6:8',
        'D6:4 C6:2 Bb5:2 F5:8', 'E5:4 G5:4 C6:8',
        'A5:2 G5:2 F5:2 E5:2 D5:4 A5:4', 'D6:8 C6:4 A5:4',
        'Bb5:4 A5:4 F5:4 D5:4', 'E5:4 G5:4 C6:4 E6:4',
        'C#6:8 A5:4 E5:4', 'C#5:4 E5:4 A5:4 C#5:4'
      ],
      bass: [0, 4, 8, 12].flatMap(i => [[i, 2, i === 12 ? 12 : 0], [i + 2, 1, 0], [i + 3, 1, 0]]), arp: fastArp, drums: 'boss'
    }),
    puzzle: { bpm: 84, drums: false, prog: [[53, 57, 60, 64], [55, 59, 62], [52, 55, 59], [57, 60, 64]], mel: [81, null, null, 79, 76, null, 74, null, 76, null, null, null, 72, null, 74, null, 77, null, null, 76, 74, null, 72, null, 71, null, 72, null, 74, null, null, null] },
    daily: { bpm: 120, drums: true, prog: [[48, 52, 55], [57, 60, 64], [53, 57, 60], [55, 59, 62]], mel: [72, 76, 79, 76, 81, null, 79, null, 76, 77, 79, null, 74, null, null, null, 72, 76, 79, 84, 83, null, 81, 79, 77, null, 76, 74, 76, null, null, null] }
  };

  function compose({ bpm, chords, lead, bass, arp, up = 0, drums }) {
    const steps = Array.from({ length: lead.length * 16 }, () => []);
    const pitch = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    chords.split(/\s+/).forEach((sym, bar) => {
      const [rootNote, ...pad] = CHORDS[sym], start = bar * 16;
      let pos = start;
      for (const token of lead[bar].split(' ')) {
        const [name, len] = token.split(':');
        if (name !== 'r') {
          const note = 12 * (Number(name.slice(-1)) + 1) + pitch[name[0]] + (name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0);
          steps[pos].push(['lead', note, +len, 100]);
        }
        pos += Number(len);
      }
      steps[start].push(['pad', pad, 16, 80]);
      for (const [s, len, off] of bass) steps[start + s].push(['bass', rootNote + off, len, s % 4 ? 92 : 105]);
      const stride = 16 / arp.length;
      arp.forEach((k, i) => steps[start + i * stride].push(['arp', pad[k % 3] + up + (k >= 3 ? 12 : 0), stride, i % 4 ? 78 : 96]));
      if (!drums) return;
      const boss = drums === 'boss', fill = bar % 8 === 7;
      for (let s = 0; s < 16; s++) {
        const hit = (n, v) => steps[start + s].push(['drums', n, 1, v]);
        if (boss ? s % 4 === 0 : s % 8 === 0 || (s === 10 && bar % 2)) hit(36, boss ? 112 : 110);
        if (s === 4 || s === 12) hit(38, 100);
        else if (fill && s >= (boss ? 13 : 14)) hit(38, boss ? 72 : 70);
        if (boss) hit(42, s % 2 ? 72 : 48);
        else if (s % 2 === 0) hit(42, s % 4 ? 70 : 45);
        if (s === 0 && bar % 8 === 0) hit(49, 90);
      }
    });
    return { bpm, steps };
  }

  const VOICES = {
    lead: { a: 0.01, d: 0.25, s: 0.75, r: 0.18, dark: 1500, bright: 5200, fa: 0.005, fd: 0.3, gain: 0.20 },
    pad: { a: 0.35, d: 1, s: 0.8, r: 0.6, dark: 900, bright: 2200, fa: 0.6, fd: 1.2, gain: 0.075 * 0.55 },
    bass: { a: 0.004, d: 0.18, s: 0.55, r: 0.08, dark: 260, bright: 1800, fa: 0.002, fd: 0.12, gain: 0.30 },
    arp: { a: 0.003, d: 0.16, s: 0.2, r: 0.12, dark: 900, bright: 4200, fa: 0.002, fd: 0.1, gain: 0.085 }
  };

  function initMusic(c) {
    AU.music = c.createGain();
    AU.music.gain.value = 0.32;
    AU.music.connect(AU.master);
    // デューティ比32%のパルス波（直流成分を除いたフーリエ係数）
    const real = new Float32Array(64);
    for (let i = 1; i < real.length; i++) real[i] = 4 * Math.sin(Math.PI * i * 0.32) / (Math.PI * i);
    AU.pulse = c.createPeriodicWave(real, new Float32Array(real.length), { disableNormalization: true });

    // 打楽器は初回だけ合成し、音量を変えて再利用する。
    const rate = c.sampleRate;
    function drum(seconds, hp, level, decay, snare = false) {
      const buf = c.createBuffer(1, Math.ceil(rate * seconds), rate), data = buf.getChannelData(0);
      const a = Math.exp(-2 * Math.PI * hp / rate);
      let low = 0, phase = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        let x;
        if (!hp) {
          phase += 2 * Math.PI * (45 + 110 * Math.exp(-t / 0.035)) / rate;
          x = Math.sin(phase);
        } else {
          x = (Math.random() * 2 - 1) * Math.sqrt(3);
          low = a * low + (1 - a) * x;
          x -= low;
        }
        let y = x * level * Math.exp(-t / decay);
        if (snare) y += 0.18 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.05);
        data[i] = y * Math.min(1, (seconds - t) / 0.005);
      }
      return buf;
    }
    AU.drums = { 36: drum(0.35, 0, 0.55, 0.16), 38: drum(0.22, 1200, 0.22, 0.07, true), 42: drum(0.06, 7000, 0.12, 0.018), 49: drum(1.4, 5000, 0.10, 0.45) };

    const ir = c.createBuffer(2, Math.ceil(rate * 1.6), rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let energy = 0;
      for (let i = Math.ceil(0.012 * rate); i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-6.9 * i / data.length);
        energy += data[i] * data[i];
      }
      const scale = 0.48 / Math.sqrt(energy);
      for (let i = 0; i < data.length; i++) data[i] *= scale;
    }
    const reverb = c.createConvolver();
    reverb.normalize = false;
    reverb.buffer = ir;
    AU.mix = c.createGain();
    AU.mix.connect(AU.music);
    AU.mix.connect(reverb).connect(AU.music);
  }

  function playNote(t, dur, part, note, velocity) {
    const c = AU.ctx;
    if (part === 'drums') {
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = AU.drums[note];
      g.gain.value = velocity / 127;
      src.connect(g).connect(AU.track);
      src.start(t);
      return;
    }
    const v = VOICES[part], gate = t + dur * (part === 'pad' ? 0.99 : 0.88), end = gate + 5 * v.r;
    const filter = c.createBiquadFilter(), amp = c.createGain();
    filter.Q.value = -6;
    function envelope(param, base, peak, a, d, s) {
      param.setValueAtTime(base, t);
      param.linearRampToValueAtTime(peak, t + a);
      param.setTargetAtTime(base + (peak - base) * s, t + a, d);
      param.setTargetAtTime(base, gate, v.r);
    }
    envelope(filter.frequency, v.dark, v.bright, v.fa, v.fd, 0.15);
    envelope(amp.gain, 0, v.gain * velocity / 100, v.a, v.d, v.s);
    amp.gain.setValueAtTime(0, end);
    filter.connect(amp).connect(AU.outputs[part]);
    function osc(n, type, dest, detune = 0) {
      const o = c.createOscillator();
      if (type === 'pulse') o.setPeriodicWave(AU.pulse);
      else o.type = type;
      o.frequency.value = mtof(n);
      o.detune.value = detune;
      o.connect(dest);
      o.start(t);
      o.stop(end);
      return o;
    }
    if (part === 'pad') {
      // 和音全体でフィルターと音量エンベロープを共有する。
      for (const side of [-1, 1]) {
        const pan = c.createStereoPanner();
        pan.pan.value = side * 0.7;
        pan.connect(filter);
        for (const n of note) osc(n, 'sawtooth', pan, side * 9);
      }
    } else if (part === 'lead') {
      const lead = osc(note, 'pulse', filter), vib = c.createOscillator(), depth = c.createGain();
      vib.frequency.value = 5.2;
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(6, t + 0.4);
      vib.connect(depth).connect(lead.detune);
      vib.start(t);
      vib.stop(end);
    } else if (part === 'bass') {
      const sub = c.createGain();
      sub.gain.value = 0.45;
      sub.connect(filter);
      osc(note, 'sawtooth', filter);
      osc(note - 12, 'square', sub);
    } else osc(note, 'square', filter);
  }

  // 詰めパズルと今日の盤面は8分音符のシンプルなループ。
  function playPattern(song, i, t, st) {
    const s = i % 8, ch = song.prog[Math.floor(i / 8)];
    if (s === 0 || s === 3 || s === 6) tone(mtof(ch[0] - 24), t, st * 2.2, { type: 'triangle', vol: 0.32, bus: AU.track });
    tone(mtof(ch[s % ch.length] + 12), t, st * 0.9, { type: 'sine', vol: 0.06, bus: AU.track });
    const m = song.mel[i];
    if (m) tone(mtof(m), t, st * 1.7, { type: 'square', vol: 0.045, bus: AU.track, a: 0.01 });
    if (song.drums) {
      if (s % 2 === 1) noise(t, 0.04, 0.05, 9000, AU.track, 4);
      if (s === 0 || s === 4) tone(110, t, 0.12, { type: 'sine', vol: 0.35, to: 40, bus: AU.track });
    }
  }

  function schedule(until = AU.ctx.currentTime + 0.35) {
    const song = SONGS[AU.key];
    if (!song) return;   // 音源の曲を鳴らしているあいだは何もしない
    const now = AU.ctx.currentTime;
    const st = 60 / song.bpm / (song.steps ? 4 : 2);
    const length = (song.steps || song.mel).length;
    if (AU.next < now) AU.next = now + 0.02;
    while (AU.next < until) {
      if (song.steps) {
        for (const [part, n, len, vel] of song.steps[AU.step]) playNote(AU.next, len * st, part, n, vel);
      } else playPattern(song, AU.step, AU.next, st);
      AU.step = (AU.step + 1) % length;
      AU.next += st;
    }
  }

  function setMusic(mode) {
    if (AU.mode === mode && AU.track) return;
    AU.mode = mode;
    if (AU.ctx) play(mode, 0.05);
  }

  // 同じ曲のままならそのまま流し続ける（リトライやモード移動で頭から重ねて鳴らさない）。
  function play(mode, fadeIn) {
    const c = AU.ctx, file = AU.buffer && TRACK.modes.indexOf(mode) >= 0, key = file ? 'file' : mode;
    if (AU.key === key && AU.track) return;
    const t = c.currentTime;
    // 先読み済みの旧曲だけをフェードし、残響は切らない。
    if (AU.track) {
      const g = AU.track.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(0, t, AU.src ? 0.12 : 0.04);
    }
    if (AU.src) AU.src.stop(t + 0.8);
    AU.src = null;
    AU.key = key;
    AU.track = c.createGain();
    if (file) {
      const src = c.createBufferSource();
      src.buffer = AU.buffer;
      src.loop = true;
      src.loopStart = TRACK.start;
      src.loopEnd = TRACK.end;
      AU.track.gain.setValueAtTime(0, t);
      AU.track.gain.linearRampToValueAtTime(TRACK.gain, t + fadeIn);
      src.connect(AU.track).connect(AU.music);
      src.start(t, TRACK.start);
      AU.src = src;
      return;
    }
    AU.track.connect(SONGS[mode].steps ? AU.mix : AU.music);
    function pan(p) {
      const node = c.createStereoPanner();
      node.pan.value = p;
      node.connect(AU.track);
      return node;
    }
    AU.outputs = { lead: pan(0.15), arp: pan(-0.3), bass: pan(0), pad: AU.track };
    AU.step = 0;
    AU.next = t + 0.04;
    schedule();
  }

  // 音を出す設定なら、プレイ中の曲を読み込んでおく（file:// で開いたときは合成曲のまま）。
  function preload() {
    if (!AU.file && !AU.muted && root.fetch && !(root.location && root.location.protocol === 'file:')) {
      AU.file = root.fetch(TRACK.url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      });
      AU.file.catch(function () { AU.failed = true; });
    }
    return AU.ctx ? decode(AU.ctx) : Promise.resolve(null);
  }

  function decode(c) {
    if (!AU.file) return Promise.resolve(null);
    if (AU.decoded && AU.decodedFor === c) return AU.decoded;
    AU.decodedFor = c;
    AU.decoded = AU.file.then(function (data) {
      return new Promise(function (ok, fail) {
        // 古い Safari はコールバック形式だけに対応している。
        const p = c.decodeAudioData(data.slice(0), ok, fail);
        if (p && p.catch) p.catch(fail);
      });
    }).then(function (buffer) {
      AU.buffer = buffer;
      // 読み込みが遅れてプレイ中なら、合成曲から音源の曲へゆっくり切り替える。
      if (AU.ctx === c && AU.track && TRACK.modes.indexOf(AU.mode) >= 0) play(AU.mode, 1.2);
      return buffer;
    }, function () {
      AU.failed = true;
      return null;
    });
    return AU.decoded;
  }

  function setMuted(m) {
    AU.muted = !!m;
    if (AU.master) AU.master.gain.setTargetAtTime(AU.muted ? 0 : 0.9, AU.ctx.currentTime, 0.03);
    if (!AU.muted) preload();
  }

  function suspend() { if (AU.ctx) AU.ctx.suspend(); }
  function resume() {
    if (!AU.ctx) return;
    const p = AU.ctx.resume();
    if (p && p.catch) p.catch(function () {});
  }

  root.KAudio = { init, setup, SE, SONGS, TRACK, setMusic, schedule, setMuted, suspend, resume, preload, state: AU };
})(typeof self !== 'undefined' ? self : this);
