// ブラウザでの動作確認（GitHub Pages と同じ /kirameki-drop/ サブパスで配信して遊ぶ）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = '/kirameki-drop/';
const OUT = path.join(ROOT, 'artifacts');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (!url.startsWith(PREFIX)) { res.writeHead(404); res.end('outside base path'); return; }
  const rel = url.slice(PREFIX.length) || 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}${PREFIX}`;
const SAVE_KEY = 'kirameki-drop-save-v1';

const errors = [];
let failed = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(cond, msg) {
  console.log((cond ? 'ok   ' : 'FAIL ') + msg);
  if (!cond) {
    failed = true;
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${msg}`);
  }
}

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label} console: ${m.text()}`); });
  page.on('requestfailed', (r) => errors.push(`${label} requestfailed: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${label} HTTP ${r.status()}: ${r.url()}`); });
}

async function waitFor(page, fn, timeout = 15000, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  return false;
}

// 盤面の処理・攻撃・敵の行動がすべて終わるまで待つ
const idle = (page) => waitFor(page, () => phase === 'idle' || phase === 'over', 20000);

const boardOk = (page) => page.evaluate(() =>
  board.length === ROWS && board.every((row) => row.length === COLS && row.every((o) => o && typeof o.t === 'string' && T[o.t])));

// 3手以内の縦横の動きで、そろうなぞり方を盤面から探す（試したあとは元にもどす）
function findPath(page) {
  return page.evaluate(() => {
    const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    let best = null;
    const sw = (a, b) => { const t = board[a[0]][a[1]]; board[a[0]][a[1]] = board[b[0]][b[1]]; board[b[0]][b[1]] = t; };
    function dfs(cells) {
      if (cells.length > 1 && findCombos().length) { best = cells.map((x) => x.slice()); return; }
      if (cells.length > 3) return;
      const [r, c] = cells[cells.length - 1];
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
        if (cells.length > 1) {
          const [pr, pc] = cells[cells.length - 2];
          if (pr === nr && pc === nc) continue;
        }
        sw([r, c], [nr, nc]);
        cells.push([nr, nc]);
        dfs(cells);
        cells.pop();
        sw([r, c], [nr, nc]);
        if (best) return;
      }
    }
    for (let r = 0; r < ROWS && !best; r++) for (let c = 0; c < COLS && !best; c++) dfs([[r, c]]);
    return best;
  });
}

function centers(page, cells) {
  return page.evaluate((cells) => {
    const b = document.getElementById('board').getBoundingClientRect();
    return cells.map(([r, c]) => ({ x: b.left + (c + 0.5) * size, y: b.top + (r + 0.5) * size }));
  }, cells);
}

async function dragPath(page, cells, touch) {
  const pts = await centers(page, cells);
  if (touch) {
    await page.touchscreen.touchStart(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      for (let s = 1; s <= 4; s++) await page.touchscreen.touchMove(a.x + (b.x - a.x) * s / 4, a.y + (b.y - a.y) * s / 4);
    }
    await page.touchscreen.touchEnd();
  } else {
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i].x, pts[i].y, { steps: 4 });
    await page.mouse.up();
  }
}

async function playMove(page, touch, label) {
  const cells = await findPath(page);
  check(!!cells, `${label}: found a move that makes a match`);
  if (!cells) return false;
  const before = await page.evaluate(() => S.turns);
  await dragPath(page, cells, touch);
  await sleep(150);
  check(await idle(page), `${label}: turn resolved`);
  check(await page.evaluate((b) => S.turns === b + 1, before), `${label}: the move used exactly one turn`);
  check(await boardOk(page), `${label}: board is full after drops fall`);
  return true;
}

const openStages = (page) => page.evaluate(() => [...document.querySelectorAll('#stageList .stage')].filter((b) => !b.disabled).length);

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });

/* ---------- BGM（ループと曲の切り替え） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'music');
  await page.goto(BASE);
  const levels = await page.evaluate(async () => {
    const modes = ['menu', 'battle', 'boss'];
    const rate = 44100, seconds = 4;
    const ctx = AU.ctx = new OfflineAudioContext(2, rate * seconds * modes.length, rate);
    AU.master = ctx.destination;
    initMusic(ctx);
    let rendering;
    for (const [i, mode] of modes.entries()) {
      const end = (i + 1) * seconds;
      setMusic(mode);
      // 冒頭の先読み後、最終小節へ飛ばして次の周回まで鳴らす。
      AU.step = SONGS[mode].steps.length - 16;
      schedule(end + 0.35);
      if (AU.step >= 32) throw new Error(`${mode}: did not loop`);
      const pause = i < modes.length - 1 ? ctx.suspend(end) : null;
      if (!rendering) rendering = ctx.startRendering();
      else await ctx.resume();
      if (pause) await pause;
    }
    const buffer = await rendering;
    return modes.map((mode, i) => {
      let peak = 0, minRms = Infinity;
      for (let ch = 0; ch < 2; ch++) {
        const samples = buffer.getChannelData(ch);
        for (let start = i * rate * seconds; start < (i + 1) * rate * seconds; start += rate / 10) {
          let energy = 0;
          for (let j = start; j < start + rate / 10; j++) {
            peak = Math.max(peak, Math.abs(samples[j]));
            energy += samples[j] ** 2;
          }
          minRms = Math.min(minRms, Math.sqrt(energy / (rate / 10)));
        }
      }
      return { mode, peak, minRms };
    });
  });
  for (const { mode, peak, minRms } of levels) {
    check(peak < 1 && minRms > 0.001, `${mode}: no clipping or silent 100 ms windows on either channel`);
  }
  await page.close();
}

/* ---------- スマホ縦（タッチ） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'mobile');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await sleep(400);

  check(await page.evaluate(() => !document.getElementById('menu').hidden && document.querySelectorAll('#stageList .stage').length === STAGES.length), 'menu lists every stage under the Pages subpath');
  check(await openStages(page) === 1, 'only stage 1 is open on a fresh save');
  check(await page.evaluate(() => {
    const r = document.getElementById('board').getBoundingClientRect();
    return r.width >= 300 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1;
  }), 'board fits the portrait phone screen');
  await page.screenshot({ path: `${OUT}/01-menu-mobile.png` });

  await page.tap('#stageList .stage');
  await sleep(300);
  check(await page.evaluate(() => !document.getElementById('intro').hidden && phase === 'intro'), 'stage intro is shown');
  await page.screenshot({ path: `${OUT}/02-intro-mobile.png` });
  await page.tap('#go');
  await sleep(300);
  check(await page.evaluate(() => phase === 'idle' && !document.getElementById('hint').hidden), 'battle starts with the first-move hint');

  await playMove(page, true, 'touch');
  check(await page.evaluate(() => document.getElementById('hint').hidden), 'hint hides after the first touch');
  await page.screenshot({ path: `${OUT}/03-battle-mobile.png` });

  // 敵のHPを1にして、残りは実際の操作でクリアまで進める
  let won = await page.evaluate(() => phase === 'over' && S.hp > 0);
  for (let k = 0; k < 10 && !won; k++) {
    await page.evaluate(() => S.enemies.forEach((e) => { if (e.hp > 0) e.hp = 1; }));
    if (!(await playMove(page, true, `touch #${k + 2}`))) break;
    won = await page.evaluate(() => phase === 'over' && S.hp > 0);
  }
  check(won, 'stage 1 can be cleared by dragging');
  check(await waitFor(page, () => !document.getElementById('result').hidden, 6000), 'result screen is shown');
  check(await page.evaluate((key) => ((JSON.parse(localStorage.getItem(key) || '{}').stars || {})[1] || 0) >= 1, SAVE_KEY), 'clear record is saved to localStorage');
  await page.screenshot({ path: `${OUT}/04-result-mobile.png` });
  await page.close();
}

/* ---------- PC（マウス） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'desktop');
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(BASE, { waitUntil: 'load' });
  await sleep(400);

  check(await openStages(page) === 2, 'saved clear unlocks stage 2 after reload');
  check(await page.evaluate(() => {
    const r = document.getElementById('app').getBoundingClientRect();
    return r.width <= 480 && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2;
  }), 'PC layout is a centered portrait column');
  await page.screenshot({ path: `${OUT}/05-menu-desktop.png` });

  await page.click('#stageList .stage:nth-child(2)');
  await sleep(300);
  await page.click('#go');
  await sleep(300);
  check(await page.evaluate(() => phase === 'idle' && S.st.id === 2), 'stage 2 starts');

  const pressed = await page.evaluate(() => document.getElementById('soundBtn').getAttribute('aria-pressed'));
  await page.click('#soundBtn');
  check(await page.evaluate((p) => document.getElementById('soundBtn').getAttribute('aria-pressed') !== p, pressed), 'sound button toggles');
  await page.click('#soundBtn');

  await playMove(page, false, 'mouse');
  await page.screenshot({ path: `${OUT}/06-battle-desktop.png` });

  // 動かしたまま待つと、制限時間で自動的に手がはなれる
  if (await page.evaluate(() => phase === 'idle')) {
    const before = await page.evaluate(() => S.turns);
    const [a, b] = await centers(page, [[2, 2], [2, 3]]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    check(await waitFor(page, () => phase === 'drag', 1000), 'holding a drop starts a move');
    check(await waitFor(page, () => phase !== 'drag', 12000), 'the time limit ends the move without releasing');
    await page.mouse.up();
    check(await idle(page), 'timed-out move resolves');
    check(await page.evaluate((t) => S.turns === t + 1, before), 'timed-out move uses one turn');
    check(await boardOk(page), 'board is full after the timed-out move');
  }
  await page.close();
}

await browser.close();
server.close();
check(errors.length === 0, 'no page errors, console errors or failed requests');
if (errors.length) console.log(errors.join('\n'));
process.exit(failed ? 1 : 0);
