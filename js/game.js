/* きらめきドロップ - 画面と操作 */
'use strict';
const $ = (s) => document.querySelector(s);
const E = KEngine;
const ROWS = E.ROWS, COLS = E.COLS;
const T = KArt.T;
const STAGES = KData.STAGES;
const PUZZLES = KData.PUZZLES;
const SE = KAudio.SE;

function storage() { try { return window.localStorage; } catch (e) { return null; } }
let save = KSave.load(storage());
function store() { KSave.store(storage(), save); }

// テストからも見える状態
let mode = 'battle';   // 'battle' | 'puzzle' | 'daily'
let phase = 'menu';    // 'menu' | 'intro' | 'idle' | 'drag' | 'resolve' | 'over'
let screenVersion = 0;
let board = [];
let S = null;          // バトルの状態
let P = null;          // 詰めパズルの状態
let D = null;          // 今日の盤面の状態
let glow = new Set();
let tab = 'battle';
let size = 60, dpr = 1;
let held = null, moved = false, moveStart = 0, moveLimit = 0;
let particles = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function findCombos() { return E.findCombos(board); }

const cv = $('#board'), g = cv.getContext('2d');
const field = $('#field'), enemiesEl = $('#enemies'), panel = $('#panel'), tools = $('#tools');

/* ---------- 音 ---------- */
function audio() { const c = KAudio.init(); KAudio.setMuted(save.muted); return c; }
function applyMute() {
  const b = $('#soundBtn');
  b.textContent = save.muted ? '×' : '♪';
  b.setAttribute('aria-pressed', String(!save.muted));
  KAudio.setMuted(save.muted);
}
// スマホでは指をはなしたときに音の再生が許可されるので、押したときとはなしたときの両方で音を準備・再開する。
for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) {
  document.addEventListener(type, () => audio(), { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { KAudio.suspend(); if (phase === 'drag') endDrag(); } else KAudio.resume();
});

/* ---------- 文字 ---------- */
const NAMES = E.NAMES;
function effectText(f) {
  if (!f) return 'なし';
  if (f.type === 'combo') return `${f.n}コンボ以上で攻撃${f.mul}倍`;
  if (f.type === 'colors') return `${f.n}色以上（花も含む）を同時に消すと攻撃${f.mul}倍`;
  if (f.type === 'cells') return `${NAMES[f.color]}ドロップを${f.n}個以上消すと攻撃${f.mul}倍`;
  if (f.type === 'shape') return `形消しをしたターンは攻撃${f.mul}倍`;
  return '';
}
function assistLabel(a) {
  switch (a.type) {
    case 'convert': return [].concat(a.from).map((t) => NAMES[t]).join('') + '→' + NAMES[a.to];
    case 'time': return `時間+${a.s}`;
    case 'boost': return `${NAMES[a.color]}×${a.mul}`;
    case 'delay': return `足どめ${a.n}`;
    case 'heal': return `回復${Math.round(a.pct * 100)}%`;
    case 'cleanse': return 'くもり→花';
    case 'unchain': return 'しかけ外し';
    case 'gravity': return `HP-${Math.round(a.pct * 100)}%`;
    case 'refresh': return '入れかえ';
    default: return '';
  }
}
function ruleText(e) {
  const r = [];
  if (e.minCombo) r.push(`${e.minCombo}コンボ以上で被ダメ`);
  if (e.needColors) r.push(`${e.needColors}色以上で被ダメ`);
  if (e.needShape) r.push('形消しで被ダメ');
  if (e.def) r.push(`防御${e.def}`);
  if (e.jam) r.push(`くもり${e.jam}`);
  if (e.chain) r.push(`くさり${e.chain}`);
  if (e.bomb) r.push(`爆弾${e.bomb}`);
  if (e.timeCut) r.push(`時間-${e.timeCut}秒`);
  return r;
}
function starHtml(n) { return '★'.repeat(n) + `<span class="off">${'★'.repeat(3 - n)}</span>`; }

/* ---------- 小さな絵 ---------- */
function pic(source, w, h, css) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(source, 0, 0, w, h);
  if (css) c.className = css;
  return c;
}
function drawBg(key) {
  const c = $('#bg'), x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(KArt.bg(key), 0, 0, c.width, c.height);
}

/* ---------- 盤面の大きさ ---------- */
function resize() {
  const w = cv.clientWidth || 300;
  dpr = Math.min(3, window.devicePixelRatio || 1);
  size = w / COLS;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(size * ROWS * dpr);
}
window.addEventListener('resize', resize);

function setBoard(b, drop) {
  board = b;
  if (drop) board.forEach((row, r) => row.forEach((o) => { if (o) { o.dy = -(ROWS + 2) * size * (1 + r * 0.08); o.vy = 0; } }));
}

function spawnRandom() {
  const pool = (S && S.stage.pool) || E.BASE;
  return E.makeOrb(pool[Math.floor(Math.random() * pool.length)]);
}
function spawnDaily() { return E.makeOrb(E.BASE[Math.floor(D.rng() * E.BASE.length)]); }

/* ---------- 消す演出 ---------- */
function burst(r, c, t, n) {
  const col = (T[t] || T.jam).c1;
  for (let i = 0; i < (n || 5); i++) {
    const a = Math.random() * Math.PI * 2, v = size * (2 + Math.random() * 3);
    particles.push({ x: (c + 0.5) * size, y: (r + 0.5) * size, vx: Math.cos(a) * v, vy: Math.sin(a) * v - size, life: 0.5 + Math.random() * 0.3, col: Math.random() < 0.3 ? '#ffffff' : col });
  }
}
function settled() { return board.every((row) => row.every((o) => !o || Math.abs(o.dy) < 0.5)); }
async function waitFall() { let n = 0; while (!settled() && n < 200) { await wait(16); n++; } }
const SHAPE_SHORT = { square: '四角！', cross: '十字！', L: 'L字！', row: '横一列！', col: '縦一列！' };
async function resolveBoard(spawn) {
  const all = [];
  for (;;) {
    const groups = E.findCombos(board);
    if (!groups.length) break;
    for (const gp of groups) {
      all.push(gp);
      gp.cells.forEach(([r, c]) => { board[r][c].pop = 0.001; burst(r, c, gp.t); });
      SE.combo(all.length);
      showCombo(all.length);
      const shapes = E.shapeList(gp);
      if (shapes.length) {
        SE.shape();
        const cy = gp.cells.reduce((a, p) => a + p[0], 0) / gp.cells.length, cx = gp.cells.reduce((a, p) => a + p[1], 0) / gp.cells.length;
        floatAt($('#boardwrap'), shapes.map((k) => SHAPE_SHORT[k]).join(' '), T[gp.t].c1, (cx + 0.5) * size + 7, (cy + 0.5) * size, 22);
      }
      await wait(230);
      gp.cells.forEach(([r, c]) => { board[r][c] = null; });
    }
    await wait(60);
    const res = E.gravity(board, spawn);
    res.falls.forEach((f) => { f.o.dy -= (f.to - f.from) * size; });
    res.spawns.forEach((s) => { s.o.dy = -s.depth * size - size * 0.3; s.o.vy = 0; });
    await waitFall();
    await wait(60);
  }
  return all;
}
function showCombo(n) {
  const el = $('#combo');
  el.textContent = n + ' コンボ';
  el.classList.add('on');
  clearTimeout(showCombo.t);
  showCombo.t = setTimeout(() => el.classList.remove('on'), 1100);
}

/* ---------- 描画 ---------- */
let lastFrame = performance.now();
function drawOrb(o, x, y, s, alpha) {
  const pad = s * 0.03;
  g.globalAlpha = alpha;
  g.drawImage(KArt.drop(o.t), x + pad, y + pad, s - 2 * pad, s - 2 * pad);
  if (o.flash > 0) {
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha * o.flash * 0.8;
    g.drawImage(KArt.drop(o.t), x + pad, y + pad, s - 2 * pad, s - 2 * pad);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = alpha;
  }
  const unit = s / 32;
  if (o.chain) {
    g.drawImage(KArt.overlay('chain'), x, y, s, s);
    if (o.chain < 99) KArt.digits(g, o.chain, Math.round(x + 2 * unit), Math.round(y + 2 * unit), Math.max(1, Math.round(unit * 1.5)), '#ffffff', '#1a0d38');
  }
  if (o.bomb) {
    g.drawImage(KArt.overlay('bomb'), x, y, s, s);
    KArt.digits(g, o.bomb, Math.round(x + 22 * unit), Math.round(y + 21 * unit), Math.max(1, Math.round(unit * 2)), '#ffffff', o.bomb <= 1 ? '#d0203c' : '#1a0d38');
  }
  g.globalAlpha = 1;
}
function drawHeld(sz, dot) {
  // 指がマスの境目やくさりの上にあっても、離したときに置かれるマスを示す。
  const x = held.c * sz, y = held.r * sz;
  for (const i of [0, 1]) for (const j of [0, 1]) {
    const cx = Math.round(x + i * sz), cy = Math.round(y + j * sz);
    const dx = i ? -dot : dot, dy = j ? -dot : dot;
    g.fillStyle = '#1a0d38';
    g.fillRect(cx, cy, 5 * dx, 2 * dy);
    g.fillRect(cx, cy, 2 * dx, 5 * dy);
    g.fillStyle = '#fff';
    g.fillRect(cx, cy, 4 * dx, dy);
    g.fillRect(cx, cy, dx, 4 * dy);
  }
  drawOrb(held.orb, x, y, sz, 1);
}
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const W = cv.width, H = cv.height, sz = size * dpr;
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, W, H);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = Math.round(c * sz), y = Math.round(r * sz), w = Math.round((c + 1) * sz) - x, h = Math.round((r + 1) * sz) - y;
    g.fillStyle = (r + c) % 2 ? '#2c1c62' : '#382674';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,.06)';
    g.fillRect(x, y, w, Math.max(1, Math.round(sz / 32)));
  }
  if (glow.size) {
    g.globalAlpha = 0.8 + 0.2 * Math.sin(now / 260);
    glow.forEach((k) => { const r = Math.floor(k / COLS), c = k % COLS; g.drawImage(KArt.overlay('glow'), c * sz, r * sz, sz, sz); });
    g.globalAlpha = 1;
  }
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const o = board[r] && board[r][c];
    if (!o) continue;
    if (o.dy < 0) { o.vy += size * 40 * dt; o.dy = Math.min(0, o.dy + o.vy * dt); } else { o.dy = 0; o.vy = 0; }
    const decay = Math.pow(0.0005, dt * (o.chain ? 1 : 3));
    o.ox *= decay; o.oy *= decay;
    if (Math.abs(o.ox) < 0.3) o.ox = 0;
    if (Math.abs(o.oy) < 0.3) o.oy = 0;
    if (o.flash > 0) o.flash = Math.max(0, o.flash - dt * 2);
    if (held && held.orb === o) continue;
    let sc = 1, al = 1;
    if (o.pop > 0) { o.pop = Math.min(1, o.pop + dt * 5); sc = 1 + o.pop * 0.35; al = 1 - o.pop; }
    const x = (c * size + o.ox) * dpr, y = (r * size + o.dy + o.oy) * dpr;
    if (y + sz < 0) continue;
    drawOrb(o, x + sz * (1 - sc) / 2, y + sz * (1 - sc) / 2, sz * sc, al);
  }
  const dot = Math.max(2, Math.round(sz / 16));
  if (held) drawHeld(sz, dot);
  particles = particles.filter((p) => (p.life -= dt) > 0);
  particles.forEach((p) => {
    p.vy += size * 10 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    g.fillStyle = p.col;
    g.globalAlpha = Math.min(1, p.life * 3);
    g.fillRect(Math.round(p.x * dpr / dot) * dot, Math.round(p.y * dpr / dot) * dot, dot, dot);
  });
  g.globalAlpha = 1;
  if (phase === 'drag' && moved) {
    const left = Math.max(0, moveLimit - (now - moveStart));
    $('#timer i').style.width = (left / moveLimit * 100) + '%';
    if (left <= 0) endDrag();
  }
  requestAnimationFrame(frame);
}

/* ---------- 操作 ---------- */
function local(e) {
  const b = cv.getBoundingClientRect();
  return { x: Math.max(1, Math.min(b.width - 1, e.clientX - b.left)), y: Math.max(1, Math.min(b.height - 1, e.clientY - b.top)) };
}
cv.addEventListener('pointerdown', (e) => {
  if (phase !== 'idle') return;
  e.preventDefault();
  closeSheet();
  const p = local(e), c = Math.floor(p.x / size), r = Math.floor(p.y / size);
  const o = board[r] && board[r][c];
  if (!o) return;
  if (o.chain) {
    SE.locked();
    o.flash = 0.8;
    o.ox = size * 0.12;
    showHint('くさりドロップは動かせません', 1600);
    return;
  }
  const badge = document.createElement('div');
  badge.className = 'held px';
  badge.style.color = T[o.t].c1;
  badge.append(pic(KArt.drop(o.t), 32, 32), `${NAMES[o.t]}ドロップ`);
  if (o.bomb) badge.append(`（爆弾 ${o.bomb}）`);
  tools.prepend(badge);
  held = { c, r, orb: o, badge };
  moved = false;
  phase = 'drag';
  $('#hint').hidden = true;
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
  SE.pick();
});
cv.addEventListener('pointermove', (e) => {
  if (phase !== 'drag' || !held) return;
  e.preventDefault();
  const p = local(e);
  const fc = p.x / size - 0.5, fr = p.y / size - 0.5, tc = Math.round(fc), tr = Math.round(fr);
  if (Math.abs(fc - tc) > 0.38 || Math.abs(fr - tr) > 0.38) return;
  let guard = 0;
  while ((held.c !== tc || held.r !== tr) && guard++ < 12) {
    const nc = held.c + Math.sign(tc - held.c), nr = held.r + Math.sign(tr - held.r);
    const other = board[nr] && board[nr][nc];
    if (!other || other.chain) break;
    board[nr][nc] = held.orb;
    board[held.r][held.c] = other;
    // 入れ替わった側の模様が、つかんだドロップの下に隠れない距離から滑らせる。
    other.ox = (nc - held.c) * size * 0.35;
    other.oy = (nr - held.r) * size * 0.35;
    held.c = nc;
    held.r = nr;
    SE.swap();
    if (!moved) {
      moved = true;
      moveStart = performance.now();
      moveLimit = moveSeconds() * 1000;
      if (S) S.timeBonus = 0;
    }
  }
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => cv.addEventListener(n, () => { if (phase === 'drag') endDrag(); }));
function moveSeconds() {
  if (mode === 'battle') return E.moveTime(S);
  if (mode === 'puzzle') return P.p.time;
  return D.time;
}
function endDrag() {
  if (phase !== 'drag') return;
  held.badge.remove();
  held = null;
  $('#timer i').style.width = '100%';
  if (!moved) { phase = 'idle'; return; }
  phase = 'resolve';
  if (mode === 'battle') battleTurn();
  else if (mode === 'puzzle') puzzleMove();
  else dailyMove();
}

/* ---------- 共通の表示 ---------- */
function floatAt(parent, text, color, x, y, px) {
  const f = document.createElement('span');
  f.className = 'float';
  f.textContent = text;
  f.style.color = color || '#fff';
  if (px) f.style.fontSize = px + 'px';
  if (x != null) { f.style.left = x + 'px'; f.style.top = (y - 14) + 'px'; }
  parent.append(f);
  setTimeout(() => f.remove(), 950);
}
const floatText = (parent, text, color, px) => floatAt(parent, text, color, null, null, px);
function banner(text) { const b = $('#banner'); b.textContent = text; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
function shake(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
function showHint(text, ms) {
  const h = $('#hint');
  h.textContent = text;
  h.hidden = false;
  clearTimeout(showHint.t);
  if (ms) showHint.t = setTimeout(() => { h.hidden = true; }, ms);
}
function setHeader(title, a, b) {
  $('#stageName').textContent = title;
  $('#chipA').textContent = a || '';
  $('#chipB').textContent = b || '';
  $('#chipA').hidden = !a;
  $('#chipB').hidden = !b;
}
function hideOverlays() {
  screenVersion++;
  ['#menu', '#how', '#intro', '#result'].forEach((s) => { $(s).hidden = true; });
  $('#banner').classList.remove('show');
  $('#combo').classList.remove('on');
  closeSheet();
}
async function waitForResult(ms) {
  const version = screenVersion;
  await wait(ms);
  return version === screenVersion;
}
function closeSheet() { $('#sheet').hidden = true; }
function setLayout(m) {
  mode = m;
  enemiesEl.hidden = m !== 'battle';
  panel.hidden = m === 'battle';
  $('#life').hidden = m !== 'battle';
  $('#hint').hidden = true;
  particles = [];
}

/* ---------- バトル ---------- */
function startStage(id) {
  const st = STAGES.find((s) => s.id === id);
  P = null; D = null;
  S = E.newBattle(st, Math.random);
  glow = S.glow;
  setLayout('battle');
  hideOverlays();
  drawBg(st.bg);
  setBoard(E.randomBoard(Math.random, st.pool || E.BASE), true);
  loadWaveUI();
  buildTools();
  updateLife();
  updateBattleHeader();
  phase = 'intro';
  showIntro(st);
}
function stageNo(st) { return STAGES.indexOf(st) + 1; }
function updateBattleHeader() { setHeader(`${stageNo(S.stage)}. ${S.stage.name}`, `WAVE ${S.wave + 1}/${S.stage.waves.length}`, `${S.turns}ターン`); }
function loadWaveUI() {
  enemiesEl.innerHTML = '';
  S.enemies.forEach((e, i) => {
    const el = document.createElement('button');
    el.className = 'enemy' + (e.boss ? ' boss' : '');
    el.setAttribute('aria-label', e.name + 'をねらう');
    el.innerHTML = `<span class="tgt">▼ねらう</span><span class="name" style="color:${T[e.color].c1}">${e.name}</span><div class="bar"><i style="background-color:${T[e.color].c2}"></i></div><div class="meta"><span class="cnt"></span></div>`;
    el.insertBefore(pic(KArt.enemy(e.kind, e.color), 64, 64), el.querySelector('.name'));
    ruleText(e).forEach((t) => { const s = document.createElement('span'); s.className = 'rule'; s.textContent = t; el.querySelector('.meta').append(s); });
    el.onclick = () => { if (e.hp > 0 && phase === 'idle') { S.target = i; updateEnemies(); } };
    e.el = el;
    enemiesEl.append(el);
  });
  const last = S.wave === S.stage.waves.length - 1 && S.stage.waves.length > 1;
  KAudio.setMusic(last || S.enemies.some((e) => e.boss) ? 'boss' : 'battle');
  updateEnemies();
  updateBattleHeader();
}
function setBar(e, hp) { e.el.querySelector('.bar i').style.width = Math.max(0, hp / e.maxHp * 100) + '%'; }
function updateEnemies() {
  if (!S) return;
  S.target = Math.max(0, E.targetIndex(S));
  const multi = S.enemies.filter((e) => e.hp > 0).length > 1;
  S.enemies.forEach((e, i) => {
    e.el.classList.toggle('dead', e.hp <= 0);
    e.el.classList.toggle('target', multi && i === S.target);
    setBar(e, e.hp);
    const c = e.el.querySelector('.cnt');
    c.textContent = 'あと' + e.counter;
    c.classList.toggle('soon', e.counter <= 1);
  });
}
function updateLife(v) {
  const life = v == null ? S.life : v;
  $('#life .bar i').style.width = Math.max(0, life / S.maxLife * 100) + '%';
  $('#lifeText').textContent = Math.max(0, Math.round(life)) + ' / ' + S.maxLife;
  $('#life').classList.toggle('low', life < S.maxLife * 0.3);
}
function buildTools() {
  tools.innerHTML = '';
  S.assists.forEach((a, i) => {
    const b = document.createElement('button');
    b.className = 'tool px';
    b.dataset.i = i;
    b.setAttribute('aria-label', 'おたすけ：' + E.assistText(a));
    b.append(pic(KArt.help(a.type), 16, 16));
    b.insertAdjacentHTML('beforeend', `<span class="lb">${assistLabel(a)}</span><span class="n"></span>`);
    b.onclick = () => openAssist(i);
    a.el = b;
    tools.append(b);
  });
  updateTools();
}
function updateTools() {
  S.assists.forEach((a) => {
    a.el.disabled = a.left <= 0;
    a.el.querySelector('.n').textContent = '×' + a.left;
  });
}
function openAssist(i) {
  if (!S || (phase !== 'idle' && phase !== 'intro')) return;
  const a = S.assists[i], sh = $('#sheet');
  sh.innerHTML = `<div class="head"></div><div>${E.assistText(a)}</div><div class="muted">のこり${a.left}回　・　使ってもターンは進みません</div>
    <div class="row"><button class="btn sub" id="closeSheet">とじる</button>${a.left > 0 && phase === 'idle' ? '<button class="btn" id="useAssist">使う</button>' : ''}</div>`;
  sh.querySelector('.head').append(pic(KArt.help(a.type), 16, 16), document.createTextNode('おたすけ：' + assistLabel(a)));
  sh.hidden = false;
  $('#closeSheet').onclick = closeSheet;
  if ($('#useAssist')) $('#useAssist').onclick = () => { closeSheet(); useAssistUI(i); };
}
function useAssistUI(i) {
  if (phase !== 'idle' || !S) return;
  const a = S.assists[i];
  const res = E.useAssist(S, board, i);
  if (!res) return;
  SE.skill();
  floatText(field, assistLabel(a) + '！', '#fff3a6', 20);
  res.changed.forEach((o) => { o.flash = 1; });
  if (res.heal) { updateLife(); floatText($('#life'), '+' + res.heal, '#7dffb0', 16); SE.heal(); }
  if (a.type === 'delay') floatText(enemiesEl, `行動が${a.n}ターンおそくなった`, '#c8b4ff', 15);
  if (a.type === 'time') floatText($('#timer'), `次の操作 +${a.s}秒`, '#ffe36a', 15);
  if (a.type === 'boost') floatText(enemiesEl, `次の攻撃 ${NAMES[a.color]}×${a.mul}`, T[a.color].c1, 16);
  if (a.type === 'unchain') SE.unchain();
  if (a.type === 'gravity') res.damage.forEach((d) => { const e = S.enemies[d.enemy]; floatText(e.el, d.damage.toLocaleString(), '#e2b6ff', 20); shake(e.el.querySelector('canvas')); });
  if (res.refresh) board.forEach((row, r) => row.forEach((o) => { o.dy = -(ROWS + 1) * size * (1 + r * 0.06); o.vy = 0; }));
  updateTools();
  updateEnemies();
}
async function showAttack(res) {
  if (!res.sum.combos) return;
  if (res.effectMul > 1) floatText(field, `ステージ効果 ×${res.effectMul}`, '#ffd45a', 17);
  if (res.heal > 0) { updateLife(); floatText($('#life'), '+' + res.heal, '#7dffb0', 16); SE.heal(); await wait(250); }
  for (const h of res.hits) {
    const e = S.enemies[h.enemy], img = e.el.querySelector('canvas');
    if (h.blocked) { SE.guard(); floatText(e.el, h.blocked + 'で無効', '#c8b4ff', 13); }
    else {
      SE.hit(h.color, h.damage > 5000);
      shake(img);
      img.classList.remove('hitflash'); void img.offsetWidth; img.classList.add('hitflash');
      floatText(e.el, (h.mass ? '全体 ' : '') + h.damage.toLocaleString(), T[h.color].c1, h.damage > 5000 || h.strong ? 26 : 20);
      setBar(e, h.hp);
    }
    await wait(200);
    if (h.hp <= 0 && !e.gone) { e.gone = true; e.el.classList.add('dead'); SE.defeat(); await wait(200); }
  }
  if (res.delayed) floatText(enemiesEl, `十字！ 行動が${res.delayed}ターンおそく`, '#c8b4ff', 15);
  updateEnemies();
}
async function battleTurn() {
  S.turns++;
  updateBattleHeader();
  const groups = await resolveBoard(spawnRandom);
  const res = E.playerAttack(S, groups);
  await showAttack(res);
  if (E.allDead(S)) {
    await wait(450);
    if (E.nextWave(S)) {
      loadWaveUI();
      banner(`WAVE ${S.wave + 1}`);
      SE.wave();
      await wait(900);
      phase = 'idle';
      return;
    }
    return win();
  }
  const tick = E.tickBoard(S, board);
  if (tick.unchained.length) { tick.unchained.forEach((o) => { o.flash = 1; }); SE.unchain(); }
  if (tick.exploded.length) {
    SE.boom();
    shake($('#app'));
    board.forEach((row, r) => row.forEach((o, c) => { if (o && tick.exploded.includes(o)) { o.flash = 1; burst(r, c, 'fire', 10); } }));
    floatText($('#life'), 'ばくはつ -' + tick.damage, '#ff8080', 18);
    updateLife();
    await wait(500);
  }
  if (S.life <= 0) return lose();
  const acts = E.enemyActs(S, board);
  for (const a of acts) {
    const e = S.enemies[a.enemy];
    await wait(250);
    SE.enemy();
    shake($('#app'));
    updateLife(a.life);
    floatText($('#life'), '-' + a.damage, '#ff8080', 18);
    if (a.jam.length) { a.jam.forEach((o) => { o.flash = 1; }); SE.jam(); floatText(e.el, 'くもりドロップ！', '#d8dae4', 13); }
    if (a.chain.length) { a.chain.forEach((o) => { o.flash = 1; }); SE.chain(); floatText(e.el, 'くさり！', '#d8dae4', 14); }
    if (a.bomb.length) { a.bomb.forEach((o) => { o.flash = 1; }); SE.bombSet(); floatText(e.el, 'ばくだん！', '#ff9a5c', 14); }
    await wait(350);
  }
  updateEnemies();
  updateLife();
  if (S.life <= 0) return lose();
  phase = 'idle';
}
function showIntro(st) {
  const el = $('#intro');
  const foes = st.waves.map((w, i) => `<div class="mini"><span>WAVE ${i + 1}</span>${w.map((e, k) => `<span data-w="${i}" data-k="${k}">${e.name}${ruleText(e).length ? '（' + ruleText(e).join('・') + '）' : ''}</span>`).join('')}</div>`).join('');
  el.innerHTML = `<div class="card px"><h2>${stageNo(st)}. ${st.name}</h2><p>${st.desc}</p>
    <h3>敵</h3>${foes}
    <h3>ステージ効果</h3><p>${effectText(st.effect)}</p>
    <h3>おたすけ</h3><div class="aslist">${st.assists.map((a, i) => `<div data-a="${i}"><span>${E.assistText(a)}（${a.uses}回）</span></div>`).join('')}</div>
    <h3>ルール</h3><p>動かせる時間 ${st.time}秒　/　ライフ ${st.life}　/　★3の目安 ${st.par}ターン以内</p></div>
    <div class="row"><button class="btn sub" id="back">もどる</button><button class="btn" id="go">バトル開始</button></div>`;
  el.querySelectorAll('[data-w]').forEach((s) => { const e = st.waves[s.dataset.w][s.dataset.k]; s.prepend(pic(KArt.enemy(e.kind, e.color), 64, 64)); });
  el.querySelectorAll('[data-a]').forEach((d) => { d.prepend(pic(KArt.help(st.assists[d.dataset.a].type), 16, 16)); });
  el.hidden = false;
  el.scrollTop = 0;
  $('#go').onclick = () => {
    el.hidden = true;
    audio();
    phase = 'idle';
    if (st.hint) showHint(st.hint);
  };
  $('#back').onclick = () => { el.hidden = true; showMenu('battle'); };
}
async function win() {
  phase = 'over';
  SE.clear();
  KAudio.setMusic('menu');
  banner('CLEAR!');
  const stars = KSave.starsFor(S.turns, S.stage.par);
  const rec = KSave.recordStage(save, S.stage.id, stars);
  store();
  if (!(await waitForResult(1200))) return;
  const i = STAGES.indexOf(S.stage), next = STAGES[i + 1];
  const r = $('#result');
  r.innerHTML = `<div class="headline">ステージクリア！</div><div class="big stars">${starHtml(stars)}</div>
    <div class="card px"><p><b>${S.stage.name}</b>を ${S.turns}ターンでクリア。</p><p class="muted">${S.stage.par}ターン以内で★3、${S.stage.par + 3}ターン以内で★2。</p>${rec.improved && rec.prev ? '<p style="color:var(--gold)">ベスト更新！</p>' : ''}</div>
    <div class="row">${next ? '<button class="btn" id="rNext">次のステージへ</button>' : ''}<button class="btn sub" id="rRetry">もう一度</button><button class="btn sub" id="rMenu">ステージ選択</button></div>`;
  r.hidden = false;
  if (next) $('#rNext').onclick = () => startStage(next.id);
  $('#rRetry').onclick = () => startStage(S.stage.id);
  $('#rMenu').onclick = () => showMenu('battle');
}
async function lose() {
  phase = 'over';
  SE.lose();
  KAudio.setMusic('menu');
  banner('GAME OVER');
  if (!(await waitForResult(1200))) return;
  const r = $('#result');
  r.innerHTML = `<div class="headline">ざんねん…</div><div class="card px"><p>${S.stage.name}で力つきました。</p><p class="muted">ヒント：${S.stage.desc}</p><p class="muted">おたすけは回数限定。使いどころを変えてみよう。</p></div>
    <div class="row"><button class="btn" id="rRetry">もう一度</button><button class="btn sub" id="rMenu">ステージ選択</button></div>`;
  r.hidden = false;
  $('#rRetry').onclick = () => startStage(S.stage.id);
  $('#rMenu').onclick = () => showMenu('battle');
}

/* ---------- 詰めパズル ---------- */
function startPuzzle(i) {
  const p = PUZZLES[i];
  const tries = P && P.index === i ? P.tries : 0;
  S = null; D = null;
  P = { p, index: i, tries, start: null, met: null };
  glow = E.glowSet(p.glow);
  setLayout('puzzle');
  hideOverlays();
  drawBg('rainbow');
  setBoard(E.parseBoard(p.board), true);
  P.start = E.countTypes(board);
  setHeader(p.name, `${i + 1}/${PUZZLES.length}`, `${p.time}秒`);
  tools.innerHTML = '<button class="tool wide px" id="pRetry">↺ やり直す</button><button class="tool wide px" id="pHint">？ ヒント</button>';
  $('#pRetry').onclick = () => { if (phase === 'idle') startPuzzle(i); };
  $('#pHint').onclick = () => { if (phase === 'idle') showHint('ヒント：' + p.hint, 4000); };
  puzzlePanel();
  KAudio.setMusic('puzzle');
  phase = 'idle';
  if (!tries) showHint('ドロップを1回だけ動かして、目標を全部クリアしよう', 3500);
}
function puzzlePanel() {
  const p = P.p;
  panel.innerHTML = `<h3>目標（1回の操作で）</h3><ul class="goals">${p.goals.map((goal, k) => `<li class="${P.met ? (P.met[k] ? 'ok' : 'ng') : ''}"><span class="box"></span>${E.goalText(goal)}</li>`).join('')}</ul>
    <p class="muted" style="margin-top:6px">上から新しいドロップは落ちてきません。${p.glow ? '光るマスの上で消すとカウントされます。' : ''}${save.puzzles[p.id] ? '<br><span style="color:var(--mint)">✓ クリア済み</span>' : ''}</p>`;
}
async function puzzleMove() {
  const groups = await resolveBoard(null);
  P.met = E.checkGoals(P.p.goals, groups, P.start, glow);
  P.tries++;
  const ok = P.met.every(Boolean);
  if (ok) KSave.recordPuzzle(save, P.p.id);
  store();
  puzzlePanel();
  phase = 'over';
  if (ok) { SE.clear(); banner('クリア！'); } else { SE.miss(); banner('おしい！'); }
  if (!(await waitForResult(1100))) return;
  const sum = E.summarize(groups, glow);
  const next = PUZZLES[P.index + 1];
  const r = $('#result');
  r.innerHTML = `<div class="headline">${ok ? 'パズルクリア！' : 'おしい…'}</div>
    <div class="card px"><p><b>${P.p.name}</b></p><ul class="goals" style="margin-top:6px">${P.p.goals.map((goal, k) => `<li class="${P.met[k] ? 'ok' : 'ng'}"><span class="box"></span>${E.goalText(goal)}</li>`).join('')}</ul>
    <p class="muted" style="margin-top:6px">今回：${sum.combos}コンボ・${sum.total}個消し${sum.shapes.length ? '・' + sum.shapes.map((s) => E.SHAPES[s.shape].name).join('・') : ''}</p>
    ${!ok && P.tries >= 2 ? `<p style="margin-top:6px">ヒント：${P.p.hint}</p>` : ''}</div>
    <div class="row">${ok && next ? '<button class="btn" id="rNext">次のパズルへ</button>' : ''}<button class="btn${ok ? ' sub' : ''}" id="rRetry">もう一度</button><button class="btn sub" id="rMenu">パズル一覧</button></div>`;
  r.hidden = false;
  if (ok && next) $('#rNext').onclick = () => startPuzzle(P.index + 1);
  $('#rRetry').onclick = () => startPuzzle(P.index);
  $('#rMenu').onclick = () => showMenu('puzzle');
}

/* ---------- 今日の盤面 ---------- */
function todayKey() { return E.dateKey(new Date()); }
function startDaily() {
  S = null; P = null;
  D = E.dailySetup(todayKey());
  D.left = D.moves;
  D.score = 0;
  glow = E.glowSet(D.glow);
  setLayout('daily');
  hideOverlays();
  drawBg('star');
  setBoard(D.board, true);
  tools.innerHTML = '<button class="tool wide px" id="dRetry">↺ 最初から</button>';
  $('#dRetry').onclick = () => { if (phase === 'idle') startDaily(); };
  updateDaily();
  KAudio.setMusic('daily');
  phase = 'idle';
  showHint(`10手のスコアアタック。ルール：${D.rule.name}`, 3000);
}
function updateDaily() {
  setHeader('今日の盤面', D.rule.name, `のこり${D.left}手`);
  panel.innerHTML = `<h3>${D.key} の盤面</h3><div class="score" id="dailyScore">${D.score.toLocaleString()}</div>
    <p class="muted">今日のベスト ${(save.daily[D.key] || 0).toLocaleString()}　/　これまでのベスト ${(save.dailyBest || 0).toLocaleString()}</p>
    <p class="muted">${D.rule.text}</p>`;
}
async function dailyMove() {
  D.left--;
  updateDaily();
  const groups = await resolveBoard(spawnDaily);
  const sc = E.scoreTurn(groups, glow);
  D.score += sc.score;
  updateDaily();
  if (sc.score) {
    SE.score();
    floatText(panel, '+' + sc.score.toLocaleString(), '#ffd45a', 22);
    if (sc.bonus) floatAt(panel, '形ボーナス +' + sc.bonus, '#7fe0ff', panel.clientWidth / 2, 20, 16);
  }
  if (D.left > 0) { phase = 'idle'; return; }
  phase = 'over';
  const rec = KSave.recordDaily(save, D.key, D.score);
  store();
  SE.clear();
  banner('しゅうりょう！');
  if (!(await waitForResult(1200))) return;
  const r = $('#result');
  r.innerHTML = `<div class="headline">今日の盤面</div><div class="score">${D.score.toLocaleString()}</div>
    <div class="card px"><p>${D.key}（ルール：${D.rule.name}）</p><p>今日のベスト：<b>${rec.best.toLocaleString()}</b>${rec.newBest && rec.prev ? ' <span style="color:var(--gold)">更新！</span>' : ''}</p>
    <p>これまでのベスト：<b>${Math.max(save.dailyBest, D.score).toLocaleString()}</b></p><p class="muted">盤面は同じなので、何度でも挑戦できます。日付が変わると新しい盤面になります。</p></div>
    <div class="row"><button class="btn" id="rRetry">もう一度</button><button class="btn sub" id="rCopy">結果をコピー</button><button class="btn sub" id="rMenu">メニュー</button></div>`;
  r.hidden = false;
  $('#rRetry').onclick = startDaily;
  $('#rMenu').onclick = () => showMenu('daily');
  $('#rCopy').onclick = async () => {
    const text = `きらめきドロップ 今日の盤面 ${D.key}（${D.rule.name}）${D.score.toLocaleString()}点`;
    try { await navigator.clipboard.writeText(text); $('#rCopy').textContent = 'コピーしました'; } catch (e) { $('#rCopy').textContent = 'コピーできませんでした'; }
  };
}

/* ---------- メニュー ---------- */
function showMenu(t) {
  phase = 'menu';
  if (t) tab = t;
  hideOverlays();
  held = null;
  $('#menu').hidden = false;
  KAudio.setMusic('menu');
  renderTab();
}
function renderTab() {
  document.querySelectorAll('#tabs .tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  const body = $('#tabBody');
  body.innerHTML = '';
  if (tab === 'battle') {
    STAGES.forEach((st, i) => {
      const open = KSave.stageOpen(save, STAGES, i), stars = save.stars[st.id] || 0;
      const b = document.createElement('button');
      b.className = 'stage px';
      b.disabled = !open;
      b.innerHTML = `<span class="no">${open ? i + 1 : '🔒'}</span><span class="tx"><b>${st.name}</b><small>${open ? st.desc : 'ひとつ前のステージをクリアすると挑戦できます'}</small></span><span class="stars">${starHtml(stars)}</span>`;
      const boss = st.waves[st.waves.length - 1][0];
      if (open) b.insertBefore(pic(KArt.enemy(boss.kind, boss.color), 64, 64), b.querySelector('.tx'));
      b.onclick = () => { audio(); startStage(st.id); };
      body.append(b);
    });
  } else if (tab === 'puzzle') {
    const n = PUZZLES.filter((p) => save.puzzles[p.id]).length;
    body.insertAdjacentHTML('beforeend', `<p class="muted" style="margin:0;text-align:center">1回の操作で目標をクリアする詰めパズル　クリア ${n} / ${PUZZLES.length}</p>`);
    PUZZLES.forEach((p, i) => {
      const b = document.createElement('button');
      b.className = 'stage px';
      b.innerHTML = `<span class="no">${i + 1}</span><span class="tx"><b>${p.name}</b><small>${p.goals.map(E.goalText).join('、')}</small></span><span class="done">${save.puzzles[p.id] ? '✓クリア' : ''}</span>`;
      b.onclick = () => { audio(); startPuzzle(i); };
      body.append(b);
    });
  } else {
    const key = todayKey(), d = E.dailySetup(key);
    body.insertAdjacentHTML('beforeend', `<div class="card px"><h2>今日の盤面 ${key}</h2>
      <p>毎日かわる盤面で、<b>10手</b>のスコアアタック。今日はだれでも同じ盤面です。</p>
      <h3>今日のルール：${d.rule.name}</h3><p>${d.rule.text}</p>
      <h3>スコア</h3><p>消したドロップ1個10点（光るマスは2倍）× コンボ倍率。形消しでボーナス（四角+600・十字+300・横一列+300・L字+200・縦一列+200）。1手 ${d.time}秒。</p>
      <p style="margin-top:6px">今日のベスト：<b>${(save.daily[key] || 0).toLocaleString()}</b>　これまでのベスト：<b>${(save.dailyBest || 0).toLocaleString()}</b></p>
      <div class="row"><button class="btn" id="dailyGo">挑戦する</button></div></div>`);
    $('#dailyGo').onclick = () => { audio(); startDaily(); };
  }
}
document.querySelectorAll('#tabs .tab').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; renderTab(); }; });
$('#menuBtn').onclick = () => {
  if (phase === 'drag' || phase === 'resolve') return;
  const playing = phase === 'idle' && ((mode === 'battle' && S && S.turns > 0) || (mode === 'daily' && D && D.left < D.moves));
  if (playing && !confirm('やめてメニューにもどりますか？')) return;
  showMenu(mode);
};
$('#soundBtn').onclick = () => { audio(); save.muted = !save.muted; store(); applyMute(); };
$('#howBtn').onclick = () => { $('#how').hidden = false; };
$('#howClose').onclick = () => { $('#how').hidden = true; };
$('#titleImg').onerror = function () { this.replaceWith(Object.assign(document.createElement('span'), { textContent: 'きらめきドロップ', className: 'headline' })); };

/* ---------- 開始 ---------- */
$('#app').style.setProperty('--stars', `url(${KArt.starTile()})`);
resize();
setBoard(E.randomBoard(Math.random, E.BASE), false);
KArt.load('assets/').then(() => {
  applyMute();
  showMenu('battle');
  requestAnimationFrame(frame);
});
