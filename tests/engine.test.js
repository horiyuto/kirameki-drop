'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const { STAGES, PUZZLES } = require('../js/data.js');
const Save = require('../js/save.js');

// 詰めパズルの解答（開始位置 [行, 列] と なぞる方向 u/d/l/r、ななめは q/e/z/c）
const SOLUTIONS = {
  p1: [4, 0, 'uuuu'],
  p2: [2, 5, 'llluu'],
  p3: [4, 5, 'lllluu'],
  p4: [0, 2, 'dddd'],
  p5: [2, 1, 'rrrdl'],
  p6: [3, 2, 'lldr'],
  p7: [0, 4, 'ddlu'],
  p8: [0, 5, 'lllll'],
  p9: [0, 2, 'ddddrrr'],
  p10: [0, 0, 'dddd'],
  p11: [2, 3, 'ddluld'],
  p12: [3, 5, 'luuldllddr']
};

function boardOf(rows) { return E.parseBoard(rows); }
function cells(list) { return list.map(function (s) { return s.split(',').map(Number); }); }

test('shapes: cross, L, rows, columns and the 3x3 square', function () {
  assert.ok(E.shapeOf(cells(['1,2', '2,1', '2,2', '2,3', '3,2'])).cross);
  for (const pts of [
    ['0,0', '1,0', '2,0', '2,1', '2,2'],
    ['0,2', '1,2', '2,2', '2,1', '2,0'],
    ['0,0', '0,1', '0,2', '1,0', '2,0'],
    ['0,0', '0,1', '0,2', '1,2', '2,2']
  ]) assert.ok(E.shapeOf(cells(pts)).L, pts.join(' '));
  assert.ok(!E.shapeOf(cells(['0,0', '0,1', '0,2', '0,3', '1,1'])).L, 'T-like line is not an L');
  assert.ok(E.shapeOf(cells(['4,0', '4,1', '4,2', '4,3', '4,4', '4,5'])).row);
  assert.ok(E.shapeOf(cells(['0,3', '1,3', '2,3', '3,3', '4,3'])).col);
  const sq = [];
  for (let r = 1; r < 4; r++) for (let c = 2; c < 5; c++) sq.push([r, c]);
  assert.ok(E.shapeOf(sq).square);
  const g = E.findCombos(boardOf(['JJJGBR', 'RGBYPH', 'GBYPHR', 'BYPHRG', 'YPHRGB']));
  assert.equal(g.length, 1);
  assert.deepEqual(E.shapeList(g[0]), [], 'くもりの形には効果がない');
});

test('findCombos merges touching lines of one color and lists lower groups first', function () {
  const b = boardOf(['RRRBGY', 'RGBYPH', 'RBYPHG', 'GYPHGB', 'BBBPYH']);
  const g = E.findCombos(b);
  assert.equal(g.length, 2);
  assert.equal(g[0].t, 'water');
  assert.equal(g[1].t, 'fire');
  assert.equal(g[1].size, 5);
  assert.ok(g[1].shape.L);
});

test('gravity without spawning keeps holes at the top', function () {
  const b = boardOf(['RGBYPH', 'GBYPHR', 'BYPHRG', 'YPHRGB', 'PHRGBY']);
  b[4][0] = null;
  b[3][0] = null;
  const res = E.gravity(b, null);
  assert.equal(b[0][0], null);
  assert.equal(b[1][0], null);
  assert.equal(b[4][0].t, 'water');
  assert.equal(res.spawns.length, 0);
  assert.equal(res.falls.length, 3);
});

test('chained drops cannot be held or passed through', function () {
  const b = boardOf(['rGBYPH', 'GbYPHR', 'BYPHRG', 'YPHRGB', 'PHRGBY']);
  assert.throws(function () { E.applyPath(b, 0, 0, 'r'); });
  assert.throws(function () { E.applyPath(b, 1, 0, 'r'); });
  assert.deepEqual(E.applyPath(b, 2, 0, 'u'), [1, 0]);
});

test('every puzzle starts without matches and its solution clears all goals', function () {
  assert.equal(PUZZLES.length, 12);
  const ids = new Set();
  for (const p of PUZZLES) {
    assert.ok(!ids.has(p.id), 'unique id ' + p.id);
    ids.add(p.id);
    const b = E.parseBoard(p.board);
    assert.equal(E.findCombos(b).length, 0, p.id + ' has a match at the start');
    p.goals.forEach(function (g) { assert.ok(E.goalText(g), p.id + ' goal text'); });
    const sol = SOLUTIONS[p.id];
    assert.ok(sol, 'solution for ' + p.id);
    const res = E.solvePuzzle(p, sol[0], sol[1], sol[2]);
    assert.ok(res.ok, p.id + ' solution fails: ' + res.met.join(','));
  }
});

test('puzzles cannot be solved with a single swap', function () {
  for (const p of PUZZLES) {
    for (let r = 0; r < E.ROWS; r++) {
      for (let c = 0; c < E.COLS; c++) {
        for (const d of Object.keys(E.DIRS)) {
          let res = null;
          try { res = E.solvePuzzle(p, r, c, d); } catch (e) { continue; }
          assert.ok(!res.ok, p.id + ' is solved by ' + r + ',' + c + ' ' + d);
        }
      }
    }
  }
});

function stageOf(extra) {
  return Object.assign({
    id: 99, name: 'test', time: 7, par: 3, power: 100, life: 1000, rcv: 50,
    waves: [[{ kind: 'blob', name: 'a', color: 'wood', hp: 100000, atk: 100, cd: 2 }]]
  }, extra);
}

test('attack uses combos, attributes, stage effect and boosts', function () {
  const S = E.newBattle(stageOf({ effect: { type: 'combo', n: 2, mul: 2 } }), E.createRng(1));
  S.boost.fire = 2;
  const b = boardOf(['RRRBBB', 'GYPHGY', 'YPHGYP', 'PHGYPH', 'HGYPHG']);
  const res = E.playerAttack(S, E.findCombos(b));
  // 炎: 100 × 1 × コンボ1.25 × 効果2 × 強化2 × 葉に2倍 = 1000、水: 100 × 1.25 × 2 × 葉に0.5倍 = 125
  assert.deepEqual(res.hits.map(function (h) { return [h.color, h.damage]; }), [['fire', 1000], ['water', 125]]);
  assert.equal(S.enemies[0].hp, 100000 - 1125);
  assert.deepEqual(S.boost, {});
});

test('defense, minimum combos and shape-only enemies', function () {
  const b = () => boardOf(['RRRBGY', 'GYPHBP', 'YPHGYH', 'PHGYPG', 'HGYPHB']);
  const S1 = E.newBattle(stageOf({ waves: [[{ kind: 'golem', name: 'g', color: 'dark', hp: 9999, atk: 1, cd: 2, def: 50 }]] }));
  assert.equal(E.playerAttack(S1, E.findCombos(b())).hits[0].damage, 50);
  const S2 = E.newBattle(stageOf({ waves: [[{ kind: 'shell', name: 's', color: 'dark', hp: 9999, atk: 1, cd: 2, minCombo: 2 }]] }));
  assert.equal(E.playerAttack(S2, E.findCombos(b())).hits[0].blocked, '2コンボ未満');
  const S3 = E.newBattle(stageOf({ waves: [[{ kind: 'shell', name: 's', color: 'dark', hp: 9999, atk: 1, cd: 2, needShape: true }]] }));
  assert.equal(E.playerAttack(S3, E.findCombos(b())).hits[0].damage, 0);
  const S4 = E.newBattle(stageOf({ waves: [[{ kind: 'shell', name: 's', color: 'dark', hp: 9999, atk: 1, cd: 2, needShape: true }]] }));
  const row = boardOf(['RRRRRR', 'GYPHBP', 'YPHGYH', 'PHGYPG', 'HGYPHB']);
  const hit = E.playerAttack(S4, E.findCombos(row)).hits[0];
  // 横一列: 100 × (1 + 3×0.25) × 1.5
  assert.equal(hit.damage, 263);
  assert.ok(hit.strong);
});

test('shape bonuses: L hits every enemy, cross delays, column heals, glow doubles', function () {
  const two = [{ kind: 'blob', name: 'a', color: 'dark', hp: 9999, atk: 1, cd: 2 }, { kind: 'blob', name: 'b', color: 'dark', hp: 9999, atk: 1, cd: 2 }];
  const S = E.newBattle(stageOf({ waves: [two] }));
  const L = boardOf(['RBGYPH', 'RGYPHB', 'RRRHBG', 'GYPBGY', 'YPHGYP']);
  const res = E.playerAttack(S, E.findCombos(L));
  assert.equal(res.hits.length, 2);
  assert.ok(res.hits.every(function (h) { return h.mass && h.damage === 150; }));

  const S2 = E.newBattle(stageOf({ waves: [two] }));
  const cross = boardOf(['GRBYPH', 'RRRPHB', 'YRGBYG', 'PHYGBP', 'HGPYHB']);
  const res2 = E.playerAttack(S2, E.findCombos(cross));
  assert.equal(res2.delayed, 1);
  assert.deepEqual(S2.enemies.map(function (e) { return e.counter; }), [3, 3]);

  const S3 = E.newBattle(stageOf({}));
  S3.life = 100;
  const col = boardOf(['HRBYPG', 'HGYPBY', 'HBPGYP', 'HYGBPG', 'HPBYGB']);
  const res3 = E.playerAttack(S3, E.findCombos(col));
  // 花5個: 50 × 1.5 = 75、縦一列で最大ライフの10% = 100
  assert.equal(res3.heal, 175);

  const S4 = E.newBattle(stageOf({ glow: [[0, 1]] }));
  const glowHit = E.playerAttack(S4, E.findCombos(boardOf(['RRRBGY', 'GYPHBP', 'YPHGYH', 'PHGYPG', 'HGYPHB']))).hits[0];
  assert.equal(glowHit.damage, 400);
});

test('enemies chain and bomb drops, and bombs explode after their count', function () {
  const S = E.newBattle(stageOf({ waves: [[{ kind: 'lock', name: 'l', color: 'wood', hp: 9999, atk: 100, cd: 1, chain: 3, bomb: 2, bombDmg: 300, jam: 1 }]] }), E.createRng(7));
  const b = E.randomBoard(E.createRng(3), E.BASE);
  const acts = E.enemyActs(S, b);
  assert.equal(acts.length, 1);
  assert.equal(acts[0].chain.length, 3);
  assert.equal(acts[0].bomb.length, 2);
  assert.equal(acts[0].jam.length, 1);
  assert.equal(S.life, 900);
  assert.equal(S.enemies[0].counter, 1);
  let res;
  for (let i = 0; i < E.BOMB_TURNS; i++) res = E.tickBoard(S, b);
  assert.equal(res.exploded.length, 2);
  assert.equal(res.damage, 600);
  assert.equal(S.life, 300);
  assert.ok(acts[0].chain.every(function (o) { return o.chain === 0; }), 'くさりは3ターンで外れる');
});

test('assists have limited uses and change the battle', function () {
  const st = stageOf({
    assists: [
      { type: 'convert', from: ['wood', 'jam'], to: 'fire', uses: 1 },
      { type: 'unchain', uses: 1 },
      { type: 'cleanse', pct: 0.25, uses: 1 },
      { type: 'time', s: 3, uses: 2 },
      { type: 'delay', n: 2, uses: 1 },
      { type: 'gravity', pct: 0.25, uses: 1 }
    ]
  });
  const S = E.newBattle(st);
  const b = boardOf(['GGJbRR', 'RbYPHB', 'YPHGYP', 'PHGYPG', 'HGYPHB']);
  E.useAssist(S, b, 0);
  assert.equal(E.countTypes(b).wood || 0, 0);
  assert.equal(E.countTypes(b).jam || 0, 0);
  assert.equal(E.useAssist(S, b, 0), null, '使い切ったら使えない');
  E.useAssist(S, b, 1);
  assert.equal(E.boardText(b)[0], 'RRRBRR');
  S.life = 500;
  b[2][2].t = 'jam';
  const c = E.useAssist(S, b, 2);
  assert.equal(b[2][2].t, 'heart');
  assert.equal(c.heal, 250);
  E.useAssist(S, b, 3);
  E.useAssist(S, b, 3);
  assert.equal(E.moveTime(S), 13);
  E.useAssist(S, b, 4);
  assert.equal(S.enemies[0].counter, 4);
  E.useAssist(S, b, 5);
  assert.equal(S.enemies[0].hp, 75000);
  st.assists.forEach(function (a) { assert.ok(E.assistText(a)); });
});

test('time cut from living enemies shortens the move time', function () {
  const S = E.newBattle(stageOf({ waves: [[{ kind: 'clock', name: 'c', color: 'light', hp: 10, atk: 1, cd: 2, timeCut: 3 }]] }));
  assert.equal(E.moveTime(S), 4);
  S.enemies[0].hp = 0;
  assert.equal(E.moveTime(S), 7);
});

test('daily board is the same for everyone on a date and differs by date', function () {
  const a = E.dailySetup('2026-12-18');
  const b = E.dailySetup('2026-12-18');
  const c = E.dailySetup('2026-12-19');
  assert.deepEqual(E.boardText(a.board), E.boardText(b.board));
  assert.notDeepEqual(E.boardText(a.board), E.boardText(c.board));
  assert.equal(a.rng(), b.rng());
  assert.equal(E.findCombos(a.board).length, 0);
  const rules = new Set();
  for (let d = 1; d <= 28; d++) {
    const s = E.dailySetup('2027-02-' + (d < 10 ? '0' : '') + d);
    rules.add(s.rule.id);
    if (s.rule.id === 'glow') assert.equal(s.glow.length, 6);
    if (s.rule.id === 'chain') assert.equal(E.boardText(s.board).join('').replace(/[A-Z]/g, '').length, 6);
  }
  assert.deepEqual([...rules].sort(), ['chain', 'glow', 'normal']);
  assert.equal(E.dateKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('daily score counts drops, combos, glow and shapes', function () {
  const g = E.findCombos(boardOf(['RRRRRR', 'GYPHBP', 'YPHGYH', 'PHGYPG', 'BBBPHB']));
  // 水3個 = 30点、炎6個 = 60点 → (30 + 60×2) × 1.25 + 横一列300
  const s = E.scoreTurn(g, E.glowSet([[0, 0]]));
  assert.equal(s.score, Math.round(150 * 1.25) + 300);
});

test('stage data is consistent', function () {
  const ids = new Set();
  const kinds = new Set(['blob', 'bird', 'shell', 'golem', 'fog', 'clock', 'king', 'lock', 'bomb']);
  const assists = new Set(['convert', 'time', 'boost', 'delay', 'heal', 'cleanse', 'unchain', 'gravity', 'refresh']);
  assert.equal(STAGES.length, 12);
  for (const st of STAGES) {
    assert.ok(!ids.has(st.id));
    ids.add(st.id);
    assert.ok(st.power > 0 && st.life > 0 && st.rcv > 0 && st.time > 0 && st.par > 0, st.name);
    assert.ok(st.assists.length >= 1 && st.assists.length <= 5, st.name);
    st.assists.forEach(function (a) { assert.ok(assists.has(a.type) && a.uses > 0, st.name + ' ' + a.type); });
    (st.glow || []).forEach(function (p) { assert.ok(p[0] >= 0 && p[0] < E.ROWS && p[1] >= 0 && p[1] < E.COLS); });
    st.waves.forEach(function (w) {
      assert.ok(w.length >= 1 && w.length <= 3);
      w.forEach(function (e) { assert.ok(kinds.has(e.kind) && E.COLORS.includes(e.color) && e.hp > 0 && e.cd > 0, e.name); });
    });
  }
  // 元からあったステージ1〜8の保存データがそのまま使える
  [1, 2, 3, 4, 5, 6, 7, 8].forEach(function (id) { assert.ok(ids.has(id)); });
});

test('save data keeps old progress and records new modes', function () {
  const old = Save.normalize({ stars: { 1: 3, 2: 2, 8: 1, x: 9 }, muted: true });
  assert.deepEqual(old.stars, { 1: 3, 2: 2, 8: 1 });
  assert.equal(old.muted, true);
  assert.deepEqual(old.puzzles, {});
  assert.deepEqual(Save.normalize('broken'), Save.blank());
  const s = Save.blank();
  assert.equal(Save.recordPuzzle(s, 'p1'), true);
  assert.equal(Save.recordPuzzle(s, 'p1'), false);
  assert.deepEqual(Save.recordDaily(s, '2026-12-18', 500), { prev: 0, best: 500, newBest: true, newAll: true });
  assert.deepEqual(Save.recordDaily(s, '2026-12-18', 300), { prev: 500, best: 500, newBest: false, newAll: false });
  assert.equal(Save.starsFor(5, 5), 3);
  assert.equal(Save.starsFor(8, 5), 2);
  assert.equal(Save.starsFor(9, 5), 1);
  const mem = { data: {}, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = v; } };
  Save.store(mem, s);
  assert.deepEqual(Save.load(mem), s);
  assert.ok(Save.stageOpen(old, STAGES, 2));
  assert.ok(!Save.stageOpen(old, STAGES, 3));
  assert.ok(Save.stageOpen(old, STAGES, STAGES.findIndex(function (st) { return st.id === 8; })), 'クリア済みのステージは開いたまま');
});
