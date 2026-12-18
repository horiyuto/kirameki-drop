/* きらめきドロップ - 盤面・コンボ・形消し・バトル計算（DOM非依存。Node.jsでテストできる） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COLS = 6, ROWS = 5;
  const COLORS = ['fire', 'water', 'wood', 'light', 'dark'];
  const BASE = COLORS.concat('heart');
  const KEYS = { R: 'fire', B: 'water', G: 'wood', Y: 'light', P: 'dark', H: 'heart', J: 'jam' };
  const NAMES = { fire: '炎', water: '水', wood: '葉', light: '光', dark: '闇', heart: '花', jam: 'くもり' };
  const ADV = { fire: 'wood', wood: 'water', water: 'fire', light: 'dark', dark: 'light' };
  // u:上 d:下 l:左 r:右 q:左上 e:右上 z:左下 c:右下
  const DIRS = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1], q: [-1, -1], e: [-1, 1], z: [1, -1], c: [1, 1] };
  const SHAPES = {
    square: { name: '3×3の四角', effect: 'その色の攻撃3倍', score: 600 },
    cross: { name: '十字', effect: '敵の行動を1ターン遅らせる', score: 300 },
    L: { name: 'L字', effect: 'その色の攻撃が敵全体へ', score: 200 },
    row: { name: '横一列', effect: 'その色の攻撃1.5倍', score: 300 },
    col: { name: '縦一列', effect: 'ライフを10%回復', score: 200 }
  };
  const SHAPE_ORDER = ['square', 'cross', 'L', 'row', 'col'];
  const CHAIN_TURNS = 3;
  const BOMB_TURNS = 3;

  function attrMul(a, d) {
    if (ADV[a] === d) return 2;
    if (ADV[d] === a && a !== 'light' && a !== 'dark') return 0.5;
    return 1;
  }

  /* ---------- 乱数 ---------- */
  function createRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }

  function pickFrom(rng, list) { return list[Math.floor(rng() * list.length)]; }

  function pickSome(list, rng, n) {
    const copy = list.slice(), out = [];
    while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
    return out;
  }

  /* ---------- ドロップと盤面 ---------- */
  let nextId = 1;
  // 描画用のアニメーション値も持たせておく（ロジックが見るのは t / chain / bomb だけ）
  function makeOrb(t) {
    return { t: t, id: nextId++, chain: 0, bomb: 0, bombDmg: 0, dy: 0, vy: 0, ox: 0, oy: 0, pop: 0, flash: 0 };
  }

  // 大文字はふつうのドロップ、小文字はくさりつき
  function parseBoard(rows) {
    if (!Array.isArray(rows) || rows.length !== ROWS) throw new Error('board needs ' + ROWS + ' rows');
    return rows.map(function (line, r) {
      if (line.length !== COLS) throw new Error('board row ' + r + ' needs ' + COLS + ' drops');
      return line.split('').map(function (ch) {
        const t = KEYS[ch.toUpperCase()];
        if (!t) throw new Error('unknown drop: ' + ch);
        const o = makeOrb(t);
        if (ch !== ch.toUpperCase()) o.chain = 99;
        return o;
      });
    });
  }

  function boardText(board) {
    const back = {};
    Object.keys(KEYS).forEach(function (k) { back[KEYS[k]] = k; });
    return board.map(function (row) {
      return row.map(function (o) {
        if (!o) return '.';
        const k = back[o.t];
        return o.chain ? k.toLowerCase() : k;
      }).join('');
    });
  }

  function randomBoard(rng, pool) {
    const b = [];
    for (let r = 0; r < ROWS; r++) {
      b.push([]);
      for (let c = 0; c < COLS; c++) {
        let t, tries = 0;
        do { t = pickFrom(rng, pool); tries++; }
        while (tries < 30 && ((c >= 2 && b[r][c - 1].t === t && b[r][c - 2].t === t) || (r >= 2 && b[r - 1][c].t === t && b[r - 2][c].t === t)));
        b[r].push(makeOrb(t));
      }
    }
    return b;
  }

  function countTypes(board) {
    const n = {};
    board.forEach(function (row) { row.forEach(function (o) { if (o) n[o.t] = (n[o.t] || 0) + 1; }); });
    return n;
  }

  function eachOrb(board, fn) {
    board.forEach(function (row, r) { row.forEach(function (o, c) { if (o) fn(o, r, c); }); });
  }

  function cloneBoard(board) {
    return board.map(function (row) { return row.map(function (o) { return o ? Object.assign({}, o) : null; }); });
  }

  /* ---------- そろい判定と形 ---------- */
  function shapeOf(cells) {
    const set = new Set(cells.map(function (p) { return p[0] * COLS + p[1]; }));
    const has = function (r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS && set.has(r * COLS + c); };
    const n = cells.length;
    const s = { row: false, col: false, cross: false, L: false, square: false };
    for (let r = 0; r < ROWS; r++) {
      let all = true;
      for (let c = 0; c < COLS; c++) if (!has(r, c)) { all = false; break; }
      if (all) s.row = true;
    }
    for (let c = 0; c < COLS; c++) {
      let all = true;
      for (let r = 0; r < ROWS; r++) if (!has(r, c)) { all = false; break; }
      if (all) s.col = true;
    }
    if (n === 5) {
      cells.forEach(function (p) {
        const r = p[0], c = p[1];
        if (has(r - 1, c) && has(r + 1, c) && has(r, c - 1) && has(r, c + 1)) s.cross = true;
        [-1, 1].forEach(function (dv) {
          [-1, 1].forEach(function (dh) {
            if (has(r + dv, c) && has(r + 2 * dv, c) && has(r, c + dh) && has(r, c + 2 * dh)) s.L = true;
          });
        });
      });
    }
    if (n === 9) {
      const r0 = Math.min.apply(null, cells.map(function (p) { return p[0]; }));
      const c0 = Math.min.apply(null, cells.map(function (p) { return p[1]; }));
      s.square = true;
      for (let r = r0; r < r0 + 3; r++) for (let c = c0; c < c0 + 3; c++) if (!has(r, c)) s.square = false;
    }
    return s;
  }

  function shapeList(g) {
    if (g.t === 'jam') return [];
    return SHAPE_ORDER.filter(function (k) { return g.shape[k]; });
  }

  function findCombos(board) {
    const tAt = function (r, c) { const o = board[r][c]; return o ? o.t : null; };
    const m = [];
    for (let r = 0; r < ROWS; r++) m.push(new Array(COLS).fill(false));
    for (let r = 0; r < ROWS; r++) {
      let c = 0;
      while (c < COLS) {
        const t = tAt(r, c);
        let e = c + 1;
        while (t && e < COLS && tAt(r, e) === t) e++;
        if (t && e - c >= 3) for (let k = c; k < e; k++) m[r][k] = true;
        c = e;
      }
    }
    for (let c = 0; c < COLS; c++) {
      let r = 0;
      while (r < ROWS) {
        const t = tAt(r, c);
        let e = r + 1;
        while (t && e < ROWS && tAt(e, c) === t) e++;
        if (t && e - r >= 3) for (let k = r; k < e; k++) m[k][c] = true;
        r = e;
      }
    }
    // そろった同じ色がとなり合っていれば1つのまとまり（1コンボ）
    const seen = m.map(function (row) { return row.map(function () { return false; }); });
    const out = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!m[r][c] || seen[r][c]) continue;
        const t = tAt(r, c);
        const cells = [];
        const q = [[r, c]];
        seen[r][c] = true;
        while (q.length) {
          const p = q.pop();
          cells.push(p);
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            const y = p[0] + d[0], x = p[1] + d[1];
            if (y >= 0 && y < ROWS && x >= 0 && x < COLS && m[y][x] && !seen[y][x] && tAt(y, x) === t) {
              seen[y][x] = true;
              q.push([y, x]);
            }
          });
        }
        cells.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
        const bottom = Math.max.apply(null, cells.map(function (p) { return p[0]; }));
        out.push({ t: t, cells: cells, size: cells.length, shape: shapeOf(cells), bottom: bottom });
      }
    }
    out.sort(function (a, b) { return b.bottom - a.bottom; });
    return out;
  }

  // 下へ詰めて、spawn(r, c) が返したドロップで空きを埋める（null なら空けたまま）
  function gravity(board, spawn) {
    const falls = [], spawns = [];
    for (let c = 0; c < COLS; c++) {
      let w = ROWS - 1;
      for (let r = ROWS - 1; r >= 0; r--) {
        const o = board[r][c];
        if (!o) continue;
        if (r !== w) {
          board[w][c] = o;
          board[r][c] = null;
          falls.push({ o: o, c: c, from: r, to: w });
        }
        w--;
      }
      const depth = w + 1;
      for (let r = w; r >= 0; r--) {
        const o = spawn ? spawn(r, c) : null;
        if (o) {
          board[r][c] = o;
          spawns.push({ o: o, r: r, c: c, depth: depth });
        }
      }
    }
    return { falls: falls, spawns: spawns };
  }

  function clearGroups(board, groups) {
    groups.forEach(function (g) { g.cells.forEach(function (p) { board[p[0]][p[1]] = null; }); });
  }

  // 落ちコンまで全部消して、消したまとまりを返す
  function resolveAll(board, spawn) {
    const all = [];
    for (;;) {
      const groups = findCombos(board);
      if (!groups.length) break;
      groups.forEach(function (g) { all.push(g); });
      clearGroups(board, groups);
      gravity(board, spawn);
    }
    return all;
  }

  function canEnter(board, r, c) {
    return r >= 0 && r < ROWS && c >= 0 && c < COLS && !!board[r][c] && !board[r][c].chain;
  }

  // (r, c) のドロップをつかんで path の方向へ動かす。最後の位置を返す。
  function applyPath(board, r, c, path) {
    if (!canEnter(board, r, c)) throw new Error('cannot hold the drop at ' + r + ',' + c);
    for (let i = 0; i < path.length; i++) {
      const d = DIRS[path[i]];
      if (!d) throw new Error('bad direction: ' + path[i]);
      const nr = r + d[0], nc = c + d[1];
      if (!canEnter(board, nr, nc)) throw new Error('path is blocked at step ' + i);
      const t = board[r][c];
      board[r][c] = board[nr][nc];
      board[nr][nc] = t;
      r = nr;
      c = nc;
    }
    return [r, c];
  }

  /* ---------- ターンのまとめ ---------- */
  function glowSet(cells) {
    return new Set((cells || []).map(function (p) { return p[0] * COLS + p[1]; }));
  }

  function summarize(groups, glow) {
    const n = groups.length;
    const sum = {
      combos: n, comboMul: n ? 1 + (n - 1) * 0.25 : 0, cleared: {}, colors: 0, per: {},
      crosses: 0, cols: 0, shapeCount: 0, shapes: [], biggest: 0, total: 0, glowGroups: 0
    };
    const colorSet = {};
    groups.forEach(function (g) {
      const size = g.cells.length;
      sum.cleared[g.t] = (sum.cleared[g.t] || 0) + size;
      sum.total += size;
      sum.biggest = Math.max(sum.biggest, size);
      if (g.t !== 'jam') colorSet[g.t] = true;
      g.glow = !!glow && g.t !== 'jam' && g.cells.some(function (p) { return glow.has(p[0] * COLS + p[1]); });
      if (g.glow) sum.glowGroups++;
      const p = sum.per[g.t] || (sum.per[g.t] = { power: 0, mul: 1, mass: false });
      p.power += (1 + (size - 3) * 0.25) * (g.glow ? 2 : 1);
      const list = shapeList(g);
      if (list.length) sum.shapeCount++;
      list.forEach(function (k) {
        sum.shapes.push({ shape: k, t: g.t });
        if (k === 'row') p.mul *= 1.5;
        if (k === 'square') p.mul *= 3;
        if (k === 'L') p.mass = true;
        if (k === 'cross') sum.crosses++;
        if (k === 'col') sum.cols++;
      });
    });
    sum.colors = Object.keys(colorSet).length;
    return sum;
  }

  /* ---------- バトル ---------- */
  function effectMul(effect, sum) {
    if (!effect || !sum.combos) return 1;
    if (effect.type === 'combo') return sum.combos >= effect.n ? effect.mul : 1;
    if (effect.type === 'colors') return sum.colors >= effect.n ? effect.mul : 1;
    if (effect.type === 'cells') return (sum.cleared[effect.color] || 0) >= effect.n ? effect.mul : 1;
    if (effect.type === 'shape') return sum.shapeCount ? effect.mul : 1;
    return 1;
  }

  function newBattle(stage, rng) {
    const S = {
      stage: stage, rng: rng || Math.random, life: stage.life, maxLife: stage.life, wave: 0, turns: 0, target: 0,
      boost: {}, timeBonus: 0, enemies: [], glow: glowSet(stage.glow),
      assists: (stage.assists || []).map(function (a) { return Object.assign({}, a, { left: a.uses }); })
    };
    loadWave(S);
    return S;
  }

  function loadWave(S) {
    S.enemies = S.stage.waves[S.wave].map(function (e) { return Object.assign({}, e, { maxHp: e.hp, counter: e.cd }); });
    S.target = 0;
  }

  function nextWave(S) {
    if (S.wave >= S.stage.waves.length - 1) return false;
    S.wave++;
    loadWave(S);
    return true;
  }

  function allDead(S) { return S.enemies.every(function (e) { return e.hp <= 0; }); }

  function targetIndex(S) {
    const t = S.enemies[S.target];
    if (t && t.hp > 0) return S.target;
    return S.enemies.findIndex(function (e) { return e.hp > 0; });
  }

  function moveTime(S) {
    const cut = S.enemies.filter(function (e) { return e.hp > 0; }).reduce(function (a, e) { return Math.max(a, e.timeCut || 0); }, 0);
    return Math.max(2, S.stage.time - cut + S.timeBonus);
  }

  function blockOf(e, sum) {
    if (e.minCombo && sum.combos < e.minCombo) return e.minCombo + 'コンボ未満';
    if (e.needColors && sum.colors < e.needColors) return e.needColors + '色未満';
    if (e.needShape && !sum.shapeCount) return '形消しなし';
    return '';
  }

  // 回復と攻撃を計算して敵のHPを減らす。演出用に結果を返す。
  function playerAttack(S, groups) {
    const st = S.stage;
    const sum = summarize(groups, S.glow);
    const em = effectMul(st.effect, sum);
    const res = { sum: sum, effectMul: em, heal: 0, hits: [], delayed: 0 };
    if (!sum.combos) { S.boost = {}; return res; }
    const h = sum.per.heart;
    let heal = h ? Math.round(st.rcv * h.power * h.mul * sum.comboMul) : 0;
    heal += Math.round(S.maxLife * 0.1 * sum.cols);
    const before = S.life;
    S.life = Math.min(S.maxLife, S.life + heal);
    res.heal = S.life - before;
    COLORS.forEach(function (color) {
      const p = sum.per[color];
      if (!p || !p.power) return;
      const base = st.power * p.power * p.mul * sum.comboMul * em * (S.boost[color] || 1);
      const targets = [];
      if (p.mass) S.enemies.forEach(function (e, i) { if (e.hp > 0) targets.push(i); });
      else targets.push(targetIndex(S));
      targets.forEach(function (i) {
        const e = S.enemies[i];
        if (!e || e.hp <= 0) return;
        let d = Math.round(base * attrMul(color, e.color));
        const blocked = blockOf(e, sum);
        if (blocked) d = 0;
        else if (e.def) d = d > e.def ? d - e.def : 1;
        e.hp = Math.max(0, e.hp - d);
        res.hits.push({ color: color, enemy: i, damage: d, blocked: blocked, mass: p.mass, strong: p.mul > 1, hp: e.hp });
      });
    });
    if (sum.crosses) {
      S.enemies.forEach(function (e) { if (e.hp > 0) e.counter += sum.crosses; });
      res.delayed = sum.crosses;
    }
    S.boost = {};
    return res;
  }

  function pickOrbs(board, rng, n, ok) {
    const list = [];
    eachOrb(board, function (o) { if (ok(o)) list.push(o); });
    return pickSome(list, rng, n);
  }

  // くさりと爆弾のカウントを1つ進める。爆発した分のダメージをライフから引く。
  function tickBoard(S, board) {
    const res = { unchained: [], exploded: [], damage: 0 };
    eachOrb(board, function (o) {
      if (o.chain > 0) { o.chain--; if (!o.chain) res.unchained.push(o); }
      if (o.bomb > 0) {
        o.bomb--;
        if (!o.bomb) { res.exploded.push(o); res.damage += o.bombDmg; o.bombDmg = 0; }
      }
    });
    if (S && res.damage) S.life = Math.max(0, S.life - res.damage);
    return res;
  }

  // 敵の行動。攻撃とドロップへの妨害を行い、演出用の一覧を返す。
  function enemyActs(S, board) {
    const out = [];
    for (let i = 0; i < S.enemies.length; i++) {
      const e = S.enemies[i];
      if (e.hp <= 0) continue;
      e.counter--;
      if (e.counter > 0) continue;
      e.counter = e.cd;
      S.life = Math.max(0, S.life - e.atk);
      const act = { enemy: i, damage: e.atk, life: S.life, jam: [], chain: [], bomb: [] };
      if (e.jam) act.jam = pickOrbs(board, S.rng, e.jam, function (o) { return o.t !== 'jam' && !o.bomb; });
      act.jam.forEach(function (o) { o.t = 'jam'; });
      if (e.chain) act.chain = pickOrbs(board, S.rng, e.chain, function (o) { return !o.chain; });
      act.chain.forEach(function (o) { o.chain = CHAIN_TURNS; });
      if (e.bomb) act.bomb = pickOrbs(board, S.rng, e.bomb, function (o) { return !o.bomb && o.t !== 'jam'; });
      act.bomb.forEach(function (o) { o.bomb = BOMB_TURNS; o.bombDmg = e.bombDmg || 1000; });
      out.push(act);
      if (S.life <= 0) break;
    }
    return out;
  }

  /* ---------- おたすけ ---------- */
  function useAssist(S, board, i) {
    const a = S.assists[i];
    if (!a || a.left <= 0) return null;
    a.left--;
    const res = { type: a.type, changed: [], heal: 0, damage: [] };
    if (a.type === 'convert') {
      const from = [].concat(a.from);
      eachOrb(board, function (o) { if (from.indexOf(o.t) >= 0) { o.t = a.to; res.changed.push(o); } });
    } else if (a.type === 'cleanse') {
      eachOrb(board, function (o) { if (o.t === 'jam') { o.t = 'heart'; res.changed.push(o); } });
      const before = S.life;
      S.life = Math.min(S.maxLife, S.life + Math.round(S.maxLife * (a.pct || 0)));
      res.heal = S.life - before;
    } else if (a.type === 'unchain') {
      eachOrb(board, function (o) {
        if (o.chain || o.bomb) { o.chain = 0; o.bomb = 0; o.bombDmg = 0; res.changed.push(o); }
      });
    } else if (a.type === 'time') {
      S.timeBonus += a.s;
    } else if (a.type === 'boost') {
      S.boost[a.color] = a.mul;
    } else if (a.type === 'delay') {
      S.enemies.forEach(function (e) { if (e.hp > 0) e.counter += a.n; });
    } else if (a.type === 'heal') {
      const before = S.life;
      S.life = Math.min(S.maxLife, S.life + Math.round(S.maxLife * a.pct));
      res.heal = S.life - before;
    } else if (a.type === 'gravity') {
      S.enemies.forEach(function (e, k) {
        if (e.hp <= 0) return;
        const d = Math.floor(e.hp * a.pct);
        e.hp -= d;
        res.damage.push({ enemy: k, damage: d });
      });
    } else if (a.type === 'refresh') {
      const fresh = randomBoard(S.rng, S.stage.pool || BASE);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) board[r][c] = fresh[r][c];
      res.refresh = true;
    }
    return res;
  }

  function assistText(a) {
    switch (a.type) {
      case 'convert': return [].concat(a.from).map(function (t) { return NAMES[t]; }).join('・') + 'ドロップを' + NAMES[a.to] + 'ドロップに変える';
      case 'cleanse': return 'くもりドロップを花ドロップに変え、ライフを' + Math.round((a.pct || 0) * 100) + '%回復';
      case 'unchain': return 'くさりと爆弾をすべて外す';
      case 'time': return '次の1回だけ、動かせる時間が' + a.s + '秒のびる';
      case 'boost': return '次の攻撃で' + NAMES[a.color] + 'の攻撃が' + a.mul + '倍';
      case 'delay': return '敵の行動を' + a.n + 'ターン遅らせる';
      case 'heal': return 'ライフを' + Math.round(a.pct * 100) + '%回復';
      case 'gravity': return '敵全体の残りHPを' + Math.round(a.pct * 100) + '%減らす';
      case 'refresh': return '盤面のドロップをすべて入れ替える';
      default: return '';
    }
  }

  /* ---------- 詰めパズル ---------- */
  function goalMet(g, groups, start, sum) {
    switch (g.type) {
      case 'combo': return sum.combos >= g.n;
      case 'colors': return sum.colors >= g.n;
      case 'clearAll': return (start[g.color] || 0) > 0 && (sum.cleared[g.color] || 0) >= start[g.color];
      case 'erase': return (sum.cleared[g.color] || 0) >= g.n;
      case 'total': return sum.total >= g.n;
      case 'big': return sum.biggest >= g.n;
      case 'shape': return groups.some(function (x) { return x.t !== 'jam' && x.shape[g.shape]; });
      case 'glow': return sum.glowGroups >= g.n;
      default: return false;
    }
  }

  function checkGoals(goals, groups, start, glow) {
    const sum = summarize(groups, glow);
    return goals.map(function (g) { return goalMet(g, groups, start, sum); });
  }

  function goalText(g) {
    switch (g.type) {
      case 'combo': return g.n + 'コンボ以上';
      case 'colors': return g.n + '色以上を同時に消す';
      case 'clearAll': return NAMES[g.color] + 'ドロップを全部消す';
      case 'erase': return NAMES[g.color] + 'ドロップを' + g.n + '個以上消す';
      case 'total': return 'ドロップを' + g.n + '個以上消す';
      case 'big': return g.n + '個以上つなげて消す';
      case 'shape': return SHAPES[g.shape].name + 'の形で消す';
      case 'glow': return '光るマスの上で' + g.n + 'コンボ以上';
      default: return '';
    }
  }

  // 詰めパズルを1回の操作で解く（テスト用）。落ちてくるドロップはない。
  function solvePuzzle(puzzle, r, c, path) {
    const board = parseBoard(puzzle.board);
    const start = countTypes(board);
    applyPath(board, r, c, path);
    const groups = resolveAll(board, null);
    const met = checkGoals(puzzle.goals, groups, start, glowSet(puzzle.glow));
    return { groups: groups, met: met, ok: met.every(Boolean) };
  }

  /* ---------- 今日の盤面 ---------- */
  const DAILY_RULES = [
    { id: 'normal', name: 'ノーマル', text: '10回の操作で、コンボと形消しでスコアをかせごう。' },
    { id: 'glow', name: '光るマス', text: '光るマスの上で消すと、そのまとまりの点が2倍。' },
    { id: 'chain', name: 'くさり', text: 'くさりドロップが6つ。くさりは動かせず、そろえて消すと外れる。' }
  ];

  function dateKey(d) {
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function dailySetup(key) {
    const seed = hashString('kirameki-drop:' + key);
    const rng = createRng(seed);
    const rule = DAILY_RULES[seed % DAILY_RULES.length];
    const board = randomBoard(rng, BASE);
    let glow = [];
    if (rule.id === 'glow') {
      const cells = [];
      for (let i = 0; i < ROWS * COLS; i++) cells.push(i);
      glow = pickSome(cells, rng, 6).map(function (i) { return [Math.floor(i / COLS), i % COLS]; });
    }
    if (rule.id === 'chain') pickOrbs(board, rng, 6, function () { return true; }).forEach(function (o) { o.chain = 99; });
    return { key: key, seed: seed, rng: rng, rule: rule, board: board, glow: glow, moves: 10, time: 6 };
  }

  function scoreTurn(groups, glow) {
    const sum = summarize(groups, glow);
    let base = 0;
    groups.forEach(function (g) { base += g.cells.length * 10 * (g.glow ? 2 : 1); });
    let bonus = 0;
    sum.shapes.forEach(function (s) { bonus += SHAPES[s.shape].score; });
    return { sum: sum, base: base, bonus: bonus, score: Math.round(base * sum.comboMul) + bonus };
  }

  return {
    COLS: COLS, ROWS: ROWS, COLORS: COLORS, BASE: BASE, KEYS: KEYS, NAMES: NAMES, DIRS: DIRS,
    SHAPES: SHAPES, SHAPE_ORDER: SHAPE_ORDER, CHAIN_TURNS: CHAIN_TURNS, BOMB_TURNS: BOMB_TURNS, DAILY_RULES: DAILY_RULES,
    attrMul: attrMul, createRng: createRng, hashString: hashString, makeOrb: makeOrb,
    parseBoard: parseBoard, boardText: boardText, randomBoard: randomBoard, countTypes: countTypes, cloneBoard: cloneBoard,
    shapeOf: shapeOf, shapeList: shapeList, findCombos: findCombos, gravity: gravity, clearGroups: clearGroups,
    resolveAll: resolveAll, canEnter: canEnter, applyPath: applyPath, glowSet: glowSet, summarize: summarize,
    effectMul: effectMul, newBattle: newBattle, nextWave: nextWave, allDead: allDead, targetIndex: targetIndex,
    moveTime: moveTime, blockOf: blockOf, playerAttack: playerAttack, tickBoard: tickBoard, enemyActs: enemyActs,
    useAssist: useAssist, assistText: assistText, goalMet: goalMet, checkGoals: checkGoals, goalText: goalText,
    solvePuzzle: solvePuzzle, dateKey: dateKey, dailySetup: dailySetup, scoreTurn: scoreTurn
  };
});
