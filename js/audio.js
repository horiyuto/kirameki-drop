/* きらめきドロップ - Web Audio で作る効果音とBGM（外部の音素材は使わない） */
(function (root) {
  'use strict';

  const AU = { ctx: null, muted: false, mode: 'menu' };
  const mtof = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };

  function init() {
    if (!AU.ctx) {
      const C = root.AudioContext || root.webkitAudioContext;
      if (!C) return null;
      const c = AU.ctx = new C();
      AU.master = c.createGain();
      AU.master.gain.value = AU.muted ? 0 : 0.9;
      const comp = c.createDynamicsCompressor();
      AU.master.connect(comp).connect(c.destination);
      AU.music = c.createGain();
      AU.music.gain.value = 0.32;
      AU.music.connect(AU.master);
      AU.sfx = c.createGain();
      AU.sfx.gain.value = 0.8;
      AU.sfx.connect(AU.master);
      const len = c.sampleRate * 0.5, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      AU.noise = b;
      AU.step = 0;
      AU.next = c.currentTime + 0.15;
      setInterval(schedule, 60);
    }
    if (AU.ctx.state === 'suspended' && !document.hidden) AU.ctx.resume();
    return AU.ctx;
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

  const SONGS = {
    menu: { bpm: 96, drums: false, prog: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], mel: [76, null, 79, null, 77, 76, 74, null, 72, null, 74, 76, null, null, 72, null, 69, null, 72, null, 74, null, 76, null, 74, null, 72, null, 71, null, null, null] },
    battle: { bpm: 132, drums: true, prog: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59]], mel: [69, 72, 76, null, 74, 72, 74, 76, 77, null, 76, 74, 72, null, 69, null, 72, 74, 76, null, 79, null, 77, 76, 74, null, 71, null, 68, 71, 74, null] },
    boss: { bpm: 150, drums: true, prog: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [49, 52, 57]], mel: [74, null, 77, 74, 81, null, 79, 77, 76, null, 74, 72, 74, null, null, null, 77, null, 79, 81, 82, null, 81, 79, 77, null, 76, null, 73, null, 76, null] },
    puzzle: { bpm: 84, drums: false, prog: [[53, 57, 60, 64], [55, 59, 62], [52, 55, 59], [57, 60, 64]], mel: [81, null, null, 79, 76, null, 74, null, 76, null, null, null, 72, null, 74, null, 77, null, null, 76, 74, null, 72, null, 71, null, 72, null, 74, null, null, null] },
    daily: { bpm: 120, drums: true, prog: [[48, 52, 55], [57, 60, 64], [53, 57, 60], [55, 59, 62]], mel: [72, 76, 79, 76, 81, null, 79, null, 76, 77, 79, null, 74, null, null, null, 72, 76, 79, 84, 83, null, 81, 79, 77, null, 76, 74, 76, null, null, null] }
  };

  function schedule() {
    const c = AU.ctx;
    if (!c || c.state !== 'running') return;
    const song = SONGS[AU.mode];
    if (!song) { AU.next = c.currentTime + 0.1; return; }
    const st = 60 / song.bpm / 2;
    if (AU.next < c.currentTime - 0.2) AU.next = c.currentTime + 0.05;
    while (AU.next < c.currentTime + 0.25) {
      const i = AU.step, t = AU.next, s = i % 8, ch = song.prog[Math.floor(i / 8) % 4];
      if (s === 0 || s === 3 || s === 6) tone(mtof(ch[0] - 24), t, st * 2.2, { type: 'triangle', vol: 0.32, bus: AU.music });
      tone(mtof(ch[s % ch.length] + 12), t, st * 0.9, { type: 'sine', vol: 0.06, bus: AU.music });
      const m = song.mel[i % 32];
      if (m) tone(mtof(m), t, st * 1.7, { type: 'square', vol: 0.045, bus: AU.music, a: 0.01 });
      if (song.drums) {
        if (s % 2 === 1) noise(t, 0.04, 0.05, 9000, AU.music, 4);
        if (s === 0 || s === 4) tone(110, t, 0.12, { type: 'sine', vol: 0.35, to: 40, bus: AU.music });
      }
      AU.step++;
      AU.next += st;
    }
  }

  function setMusic(mode) { if (AU.mode !== mode) { AU.mode = mode; AU.step = 0; } }

  function setMuted(m) {
    AU.muted = !!m;
    if (AU.master) AU.master.gain.setTargetAtTime(AU.muted ? 0 : 0.9, AU.ctx.currentTime, 0.03);
  }

  function suspend() { if (AU.ctx) AU.ctx.suspend(); }
  function resume() { if (AU.ctx) AU.ctx.resume(); }

  root.KAudio = { init: init, SE: SE, SONGS: SONGS, setMusic: setMusic, setMuted: setMuted, suspend: suspend, resume: resume, state: AU };
})(typeof self !== 'undefined' ? self : this);
