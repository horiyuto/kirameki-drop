/* きらめきドロップ - ドット絵素材の読み込みと、素材がないときの代わりの絵 */
(function (root) {
  'use strict';

  // assets/ に置いてあるファイル（拡張子 .png なし）。ここにない素材は読み込まない。
  const FILES = [
    'bomb', 'chain', 'glow', 'title',
    'bg-fog', 'bg-forest', 'bg-forge', 'bg-rainbow', 'bg-sea', 'bg-spring', 'bg-stage', 'bg-star', 'bg-tower', 'bg-valley',
    'drop-dark', 'drop-fire', 'drop-heart', 'drop-jam', 'drop-light', 'drop-water', 'drop-wood',
    'enemy-bird-dark', 'enemy-bird-fire', 'enemy-blob-water', 'enemy-blob-wood', 'enemy-bomb-fire',
    'enemy-clock-light', 'enemy-fog-dark', 'enemy-golem-light', 'enemy-king-light', 'enemy-lock-wood',
    'enemy-shell-light', 'enemy-shell-water',
    'help-boost', 'help-cleanse', 'help-convert', 'help-delay', 'help-gravity', 'help-heal',
    'help-refresh', 'help-time', 'help-unchain'
  ];

  const T = {
    fire: { name: '炎', c1: '#ffb07a', c2: '#e0402a', c3: '#7a1420' },
    water: { name: '水', c1: '#9fe2ff', c2: '#2a78e0', c3: '#173a7a' },
    wood: { name: '葉', c1: '#b8f58c', c2: '#2fa040', c3: '#165024' },
    light: { name: '光', c1: '#fff3a0', c2: '#f0a820', c3: '#8a4a10' },
    dark: { name: '闇', c1: '#e0b8ff', c2: '#7a3ad0', c3: '#34186a' },
    heart: { name: '花', c1: '#ffd2e8', c2: '#ec4a98', c3: '#7a1a4a' },
    jam: { name: 'くもり', c1: '#d8dae4', c2: '#7a7e90', c3: '#363848' }
  };

  const images = {};
  const cache = {};

  function load(base) {
    base = base || 'assets/';
    return Promise.all(FILES.map(function (name) {
      return new Promise(function (resolve) {
        const img = new Image();
        img.onload = function () { images[name] = img; resolve(); };
        img.onerror = function () { resolve(); };
        img.src = base + name + '.png';
      });
    }));
  }

  function img(name) { return images[name] || null; }

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // 1ドットずつ塗る小さな描画ヘルパー
  function px(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(x, y, w || 1, h || 1); }

  /* ---------- 代わりの絵（素材が読めなかったとき用。すべてドット単位で描く） ---------- */
  function fallbackDrop(type) {
    const d = T[type] || T.jam;
    const c = canvas(32, 32), g = c.getContext('2d');
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const dx = x - 15.5, dy = y - 15.5;
        const r = type === 'jam' ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.sqrt(dx * dx + dy * dy);
        if (r > 14) continue;
        let col = r > 12.6 ? '#1a0d38' : (dx + dy < -8 ? d.c1 : (dx + dy > 10 ? d.c3 : d.c2));
        if (r <= 12.6 && dx > -9 && dx < -4 && dy > -10 && dy < -6) col = '#ffffff';
        px(g, x, y, 1, 1, col);
      }
    }
    px(g, 13, 13, 6, 6, 'rgba(255,255,255,.85)');
    return c;
  }

  function fallbackEnemy(color) {
    const d = T[color] || T.jam;
    const c = canvas(64, 64), g = c.getContext('2d');
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const dx = (x - 31.5) / 26, dy = (y - 38) / 22;
        const r = dx * dx + dy * dy;
        if (y > 58 || r > 1) continue;
        px(g, x, y, 1, 1, r > 0.86 ? '#1a0d38' : (dy < -0.4 ? d.c1 : d.c2));
      }
    }
    [[21, 34], [37, 34]].forEach(function (p) { px(g, p[0], p[1], 6, 8, '#ffffff'); px(g, p[0] + 2, p[1] + 3, 3, 4, '#1a0d38'); });
    px(g, 15, 44, 5, 3, '#ff9ec0');
    px(g, 44, 44, 5, 3, '#ff9ec0');
    return c;
  }

  function fallbackOverlay(name) {
    const c = canvas(32, 32), g = c.getContext('2d');
    if (name === 'glow') {
      px(g, 0, 0, 32, 32, 'rgba(255,215,106,.25)');
      ['#ffd76a', '#fff3b0'].forEach(function (col, i) {
        px(g, i, i, 32 - 2 * i, 1, col); px(g, i, 31 - i, 32 - 2 * i, 1, col);
        px(g, i, i, 1, 32 - 2 * i, col); px(g, 31 - i, i, 1, 32 - 2 * i, col);
      });
    } else if (name === 'chain') {
      for (let i = 0; i < 6; i++) {
        const x = 1 + i * 5, y = 14 + (i % 2 ? 2 : 0);
        px(g, x, y, 6, 1, '#1a0d38'); px(g, x, y + 3, 6, 1, '#1a0d38');
        px(g, x, y + 1, 6, 2, '#c8cad8');
      }
      px(g, 12, 16, 8, 8, '#1a0d38'); px(g, 13, 17, 6, 6, '#ffcf3a'); px(g, 15, 19, 2, 3, '#1a0d38');
    } else if (name === 'bomb') {
      for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
        const dx = x - 6.5, dy = y - 6.5, r = Math.sqrt(dx * dx + dy * dy);
        if (r <= 6.5) px(g, x + 1, y + 3, 1, 1, r > 5.4 ? '#fff3b0' : '#2a1a3a');
      }
      px(g, 11, 1, 2, 3, '#ff8a3a'); px(g, 13, 0, 2, 2, '#ffe36a');
    }
    return c;
  }

  function fallbackHelp() {
    const c = canvas(16, 16), g = c.getContext('2d');
    px(g, 3, 3, 10, 10, '#1a0d38'); px(g, 4, 4, 8, 8, '#ffd76a'); px(g, 5, 5, 3, 2, '#fff3b0');
    return c;
  }

  function cached(key, make) { return cache[key] || (cache[key] = make()); }

  function drop(type) { return img('drop-' + type) || cached('drop-' + type, function () { return fallbackDrop(type); }); }
  function enemy(kind, color) { return img('enemy-' + kind + '-' + color) || cached('enemy-' + kind + '-' + color, function () { return fallbackEnemy(color); }); }
  function overlay(name) { return img(name) || cached('ov-' + name, function () { return fallbackOverlay(name); }); }
  function help(type) { return img('help-' + type) || cached('help', fallbackHelp); }

  /* ---------- 背景（192×128）。素材がなければ夕空のドット絵を作る ---------- */
  const GROUND = {
    spring: ['#3d6fd8', '#5ad0ff'], forest: ['#1f6a34', '#46b058'], sea: ['#1d4fa8', '#3fb6d4'],
    rainbow: ['#7a3ad0', '#ffb84d'], fog: ['#3a2a6a', '#8c7ab8'], tower: ['#5a3a1a', '#f2d35a'],
    forge: ['#5a1a1a', '#ff6a3a'], valley: ['#2a5a3a', '#7ac07a'], stage: ['#4a2a6a', '#ffd76a'],
    star: ['#1a1450', '#ffd76a'], puzzle: ['#2a3a7a', '#8ad8ff'], daily: ['#5a2a7a', '#ff9ec0']
  };

  function seeded(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }

  function bg(key) {
    const file = img('bg-' + key);
    if (file) return file;
    return cached('bg-' + key, function () {
      const c = canvas(192, 128), g = c.getContext('2d');
      const tone = GROUND[key] || GROUND.spring;
      const sky = ['#1c1240', '#2a1a5a', '#3d2272', '#5a2c86', '#7a3a96', '#a04c9e', '#c8649e'];
      const band = 96 / sky.length;
      sky.forEach(function (col, i) {
        px(g, 0, Math.floor(i * band), 192, Math.ceil(band) + 1, col);
        // 色の境目を市松にしてドットらしいグラデーションにする
        if (i > 0) for (let x = 0; x < 192; x += 2) px(g, x + (i % 2), Math.floor(i * band) - 1, 1, 1, col);
      });
      const rnd = seeded(key);
      for (let i = 0; i < 40; i++) {
        const x = Math.floor(rnd() * 192), y = Math.floor(rnd() * 70);
        px(g, x, y, 1, 1, rnd() < 0.3 ? '#fff3b0' : '#ffffff');
        if (rnd() < 0.15) { px(g, x - 1, y, 3, 1, '#ffffffaa'); px(g, x, y - 1, 1, 3, '#ffffffaa'); }
      }
      for (let k = 0; k < 3; k++) {
        const cx = Math.floor(rnd() * 192), cy = 60 + Math.floor(rnd() * 24), w = 30 + Math.floor(rnd() * 30);
        px(g, cx - w / 2, cy, w, 4, '#ffb3d966');
        px(g, cx - w / 3, cy - 3, w * 2 / 3, 3, '#ffd2e866');
      }
      for (let x = 0; x < 192; x++) {
        const h = 96 + Math.round(Math.sin(x / 17 + rnd() * 0.2) * 4 + Math.sin(x / 7) * 2);
        px(g, x, h, 1, 128 - h, tone[0]);
        px(g, x, h, 1, 2, tone[1]);
      }
      return c;
    });
  }

  /* ---------- 3×5ドットの数字（爆弾のカウントなどに使う） ---------- */
  const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
    '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];

  function digits(ctx, n, x, y, scale, color, outline) {
    const s = String(n);
    const draw = function (ox, oy, col) {
      ctx.fillStyle = col;
      for (let k = 0; k < s.length; k++) {
        const bits = DIGITS[+s[k]];
        if (!bits) continue;
        for (let i = 0; i < 15; i++) if (bits[i] === '1') ctx.fillRect(x + ox + (k * 4 + (i % 3)) * scale, y + oy + Math.floor(i / 3) * scale, scale, scale);
      }
    };
    if (outline) [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]].forEach(function (d) { draw(d[0] * scale, d[1] * scale, outline); });
    draw(0, 0, color);
  }

  // 画面全体に敷く小さな星のタイル
  function starTile() {
    const c = canvas(48, 48), g = c.getContext('2d');
    [[5, 7, '#ffffff55'], [30, 4, '#fff3b044'], [19, 22, '#ffffff33'], [41, 30, '#ffd2e855'], [9, 39, '#ffffff44'], [33, 43, '#fff3b033']].forEach(function (p) { px(g, p[0], p[1], 1, 1, p[2]); });
    px(g, 19, 21, 1, 3, '#ffffff22'); px(g, 18, 22, 3, 1, '#ffffff22');
    return c.toDataURL();
  }

  root.KArt = { FILES: FILES, T: T, load: load, img: img, drop: drop, enemy: enemy, overlay: overlay, help: help, bg: bg, digits: digits, starTile: starTile };
})(typeof self !== 'undefined' ? self : this);
