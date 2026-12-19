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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.mp3': 'audio/mpeg' };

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
  page.on('requestfailed', (r) => errors.push(`${label} requestfailed: ${r.url()} (${r.resourceType()}, ${r.failure()?.errorText})`));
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

// 3手以内の縦横の動きで、そろうなぞり方を盤面から探す（くさりは通らない。試したあとは元にもどす）
function findPath(page) {
  return page.evaluate(() => {
    const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    let best = null;
    const free = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] && !board[r][c].chain;
    const sw = (a, b) => { const t = board[a[0]][a[1]]; board[a[0]][a[1]] = board[b[0]][b[1]]; board[b[0]][b[1]] = t; };
    function dfs(cells) {
      if (cells.length > 1 && findCombos().length) { best = cells.map((x) => x.slice()); return; }
      if (cells.length > 3) return;
      const [r, c] = cells[cells.length - 1];
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (!free(nr, nc)) continue;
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
    for (let r = 0; r < ROWS && !best; r++) for (let c = 0; c < COLS && !best; c++) if (free(r, c)) dfs([[r, c]]);
    return best;
  });
}

// 方向の文字列（u/d/l/r）をマスの列にする
function cellsOf(r, c, dirs) {
  const D = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] };
  const out = [[r, c]];
  for (const k of dirs) { r += D[k][0]; c += D[k][1]; out.push([r, c]); }
  return out;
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

const openStages = (page) => page.evaluate(() => [...document.querySelectorAll('#tabBody .stage')].filter((b) => !b.disabled).length);
const settle = (page) => waitFor(page, () => board.every((row) => row.every((o) => !o || Math.abs(o.dy) < 0.5)), 5000);

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });

/* ---------- BGM（合成曲のループと曲の切り替え） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'music');
  await page.goto(BASE);
  await page.waitForSelector('#tabBody .stage');
  const levels = await page.evaluate(async () => {
    const { state: AU, SONGS, setup, setMusic, schedule } = KAudio;
    // 音源の曲を読み込めなかったときに鳴らす合成曲も含めて確かめる。
    AU.buffer = null;
    const modes = ['menu', 'battle', 'boss', 'puzzle', 'daily'];
    const rate = 44100, seconds = 4;
    const ctx = new OfflineAudioContext(2, rate * seconds * modes.length, rate);
    setup(ctx, ctx.destination);
    let rendering;
    for (const [i, mode] of modes.entries()) {
      const end = (i + 1) * seconds;
      setMusic(mode);
      // 冒頭の先読み後、最終小節へ飛ばして次の周回まで鳴らす。
      const song = SONGS[mode];
      AU.step = song.steps ? song.steps.length - 16 : song.mel.length - 8;
      schedule(end + 0.35);
      if (AU.step >= (song.steps ? 32 : 16)) throw new Error(`${mode}: did not loop`);
      const pause = i < modes.length - 1 ? ctx.suspend(end) : null;
      if (!rendering) rendering = ctx.startRendering();
      else await ctx.resume();
      if (pause) await pause;
    }
    const buffer = await rendering;
    return modes.map((mode, i) => {
      // 詰めパズルと今日の盤面は音の短い8分音符で、音と音の間に休みがある。
      const windowMs = SONGS[mode].steps ? 100 : 500;
      const chunk = rate * windowMs / 1000;
      let peak = 0, minRms = Infinity;
      for (let ch = 0; ch < 2; ch++) {
        const samples = buffer.getChannelData(ch);
        for (let start = i * rate * seconds; start < (i + 1) * rate * seconds; start += chunk) {
          let energy = 0;
          for (let j = start; j < start + chunk; j++) {
            peak = Math.max(peak, Math.abs(samples[j]));
            energy += samples[j] ** 2;
          }
          minRms = Math.min(minRms, Math.sqrt(energy / chunk));
        }
      }
      return { mode, peak, minRms, windowMs };
    });
  });
  for (const { mode, peak, minRms, windowMs } of levels) {
    check(peak < 1 && minRms > 0.001, `${mode}: no clipping or silent ${windowMs} ms windows on either channel`);
  }
  await page.close();
}

/* ---------- プレイ中の曲（音源の読み込み・ループの境目・同じ曲を重ねないこと・切り替え） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'track');
  await page.goto(BASE);
  await page.waitForSelector('#tabBody .stage');
  const r = await page.evaluate(async () => {
    const { state: AU, TRACK, setup, setMusic, preload } = KAudio;
    const loop = TRACK.end - TRACK.start;
    // 48kHz の音源を 44.1kHz に変換して鳴らしても、周期が曲の長さとちょうど同じになること。
    const rate = 44100;
    const ctx = new OfflineAudioContext(2, Math.round(rate * (loop + 3)), rate);
    setup(ctx, ctx.destination);
    const buffer = await preload();
    if (!buffer) return { decoded: false };
    const starts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { if (this.buffer === buffer) starts.push(args); return start.apply(this, args); };
    for (const mode of ['battle', 'battle', 'puzzle', 'daily']) setMusic(mode);
    AudioBufferSourceNode.prototype.start = start;
    const kept = starts.length === 1 && AU.key === 'file' && AU.src.loop && AU.src.loopStart === TRACK.start && AU.src.loopEnd === TRACK.end;
    const out = await ctx.startRendering();
    const L = Math.round(loop * rate), win = rate / 10;
    let peak = 0, minRms = Infinity, maxErr = 0, ref = 0, seam = 0, typical = 0;
    for (let ch = 0; ch < 2; ch++) {
      const y = out.getChannelData(ch);
      for (let s = win; s + win <= y.length; s += win) {
        let e = 0;
        for (let j = s; j < s + win; j++) { peak = Math.max(peak, Math.abs(y[j])); e += y[j] ** 2; }
        minRms = Math.min(minRms, Math.sqrt(e / win));
      }
      // 2周目の頭は1周目の頭と同じ音になる。
      for (let j = rate; j < rate * 2.5; j++) { maxErr = Math.max(maxErr, Math.abs(y[j + L] - y[j])); ref = Math.max(ref, Math.abs(y[j])); }
      // 境目の前後で、曲中の普段の発音より大きな段差がないこと。
      for (let j = L - 2000; j < L + 2000; j++) seam = Math.max(seam, Math.abs(y[j + 1] - y[j]));
      for (let j = rate; j < rate * 30; j++) typical = Math.max(typical, Math.abs(y[j + 1] - y[j]));
    }
    return { decoded: true, duration: buffer.duration, kept, peak, minRms, maxErr, ref, seam, typical };
  });
  check(r.decoded && r.duration > 103.3, `play track decodes (${r.duration?.toFixed(3)} s)`);
  if (r.decoded) {
    check(r.kept, 'battle, puzzle and daily keep one looping source of the play track instead of restarting it');
    check(r.peak < 1 && r.minRms > 0.001, `play track: no clipping or silent 100 ms windows over a full loop (peak ${r.peak.toFixed(3)}, min RMS ${r.minRms.toFixed(4)})`);
    check(r.maxErr < 1e-3 * r.ref, `second loop repeats the first sample for sample (max diff ${r.maxErr.toExponential(1)})`);
    check(r.seam <= r.typical, `no step at the loop boundary (${r.seam.toFixed(3)} vs ${r.typical.toFixed(3)} in the song)`);
  }
  const sw = await page.evaluate(() => {
    const { state: AU, setup, setMusic } = KAudio;
    const ctx = new OfflineAudioContext(2, 44100, 44100);
    setup(ctx, ctx.destination);
    let started = 0, stopped = 0;
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer === AU.buffer) started++; return start.apply(this, a); };
    AudioBufferSourceNode.prototype.stop = function (...a) { if (this.buffer === AU.buffer) stopped++; return stop.apply(this, a); };
    const keys = ['battle', 'boss', 'battle', 'menu', 'daily', 'daily', 'puzzle'].map((m) => { setMusic(m); return AU.key; });
    Object.assign(AudioBufferSourceNode.prototype, { start, stop });
    return { keys: keys.join(), started, stopped };
  });
  check(sw.keys === 'file,boss,file,menu,file,file,file' && sw.started === 3 && sw.stopped === 2,
    `menu and boss switch to their own songs and back without stacking the play track (${sw.keys}; started ${sw.started}, stopped ${sw.stopped})`);
  await page.close();
}

// 音源を読み込めなくても、合成曲で遊べること。
{
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', (req) => (req.url().endsWith('.mp3') ? req.abort() : req.continue()));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#tabBody .stage');
  await page.tap('#tabBody .stage');
  await sleep(300);
  await page.tap('#go');
  check(await waitFor(page, () => KAudio.state.failed === true, 5000), 'a failed track download is noticed');
  check(await page.evaluate(() => phase === 'idle' && KAudio.state.key === 'battle' && !KAudio.state.src), 'without the track, the battle plays the synthesized song');
  await playMove(page, true, 'no track');
  check(pageErrors.length === 0, `no script errors when the track cannot load${pageErrors.length ? ': ' + pageErrors.join(' / ') : ''}`);
  await page.close();
}

/* ---------- スマホ縦（タッチ） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'mobile');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => localStorage.clear());
  await page.goto(BASE, { waitUntil: 'load' });
  await waitFor(page, () => document.querySelectorAll('#tabBody .stage').length > 0, 5000);

  check(await page.evaluate(() => KArt.FILES.length === 42 && KArt.FILES.every((n) => KArt.img(n))), 'all 42 pixel-art images load under the Pages subpath');
  // 模様と縁取りも含めた絵全体で、色相に頼らず区別できる明るさの差を保つ。
  const luma = await page.evaluate(() => E.BASE.map((t) => {
    const { data } = pic(KArt.drop(t), 32, 32).getContext('2d').getImageData(0, 0, 32, 32);
    let sum = 0, pixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      pixels++;
    }
    return sum / pixels;
  }).sort((a, b) => a - b));
  check(luma.every((v, i) => !i || v - luma[i - 1] >= 10), 'six drop sprites differ by at least 10/255 in mean luma');
  check(await page.evaluate(() => document.getElementById('titleImg').naturalWidth === 192 && document.getElementById('titleImg').alt === 'きらめきドロップ'), 'menu shows the title picture with alt text');
  check(await page.evaluate(() => document.querySelectorAll('#tabs .tab').length === 3), 'menu has battle, puzzle and daily tabs');
  check(await page.evaluate(() => document.querySelectorAll('#tabBody .stage').length === STAGES.length && STAGES.length === 12), 'battle tab lists all 12 stages');
  check(await openStages(page) === 1, 'only stage 1 is open on a fresh save');
  check(await page.evaluate(() => {
    const r = document.getElementById('board').getBoundingClientRect();
    return r.width >= 300 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1;
  }), 'board fits the portrait phone screen');
  await page.screenshot({ path: `${OUT}/01-menu-mobile.png` });

  await page.tap('#tabBody .stage');
  await sleep(300);
  check(await page.evaluate(() => !document.getElementById('intro').hidden && phase === 'intro' && !document.querySelector('#team')), 'stage intro is shown without a team');
  await page.screenshot({ path: `${OUT}/02-intro-mobile.png` });
  await page.tap('#go');
  await sleep(300);
  check(await page.evaluate(() => phase === 'idle' && mode === 'battle' && !document.getElementById('hint').hidden), 'battle starts with the first-move hint');
  check(await waitFor(page, () => KAudio.state.key === 'file' && KAudio.state.ctx.state === 'running', 8000), 'battle plays the play track after the first taps');
  // 画面を離れると止まり、もどると同じ曲が続きから鳴る（頭から重ねない）。
  await page.evaluate(() => { window.__src = KAudio.state.src; });
  const setHidden = (hidden) => page.evaluate((h) => {
    if (h) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  check(await waitFor(page, () => KAudio.state.ctx.state === 'suspended', 3000), 'leaving the page pauses the music');
  await setHidden(false);
  check(await waitFor(page, () => KAudio.state.ctx.state === 'running', 3000) && await page.evaluate(() => KAudio.state.src === window.__src),
    'coming back resumes the same track without restarting it');
  check(await page.evaluate(() => document.querySelectorAll('#tools .tool').length === S.assists.length && S.assists.length >= 1), 'assist buttons replace the team row');

  await playMove(page, true, 'touch');
  check(await page.evaluate(() => document.getElementById('hint').hidden), 'hint hides after the first touch');
  await page.screenshot({ path: `${OUT}/03-battle-mobile.png` });

  // おたすけ：時間+3秒は1回だけ。ターンは進まない
  if (await page.evaluate(() => phase === 'idle')) {
    const turns = await page.evaluate(() => S.turns);
    await page.tap('#tools .tool');
    await sleep(200);
    check(await page.evaluate(() => !document.getElementById('sheet').hidden && !!document.getElementById('useAssist')), 'tapping an assist opens its sheet');
    await page.tap('#useAssist');
    await sleep(200);
    check(await page.evaluate((t) => S.assists[0].left === 0 && S.timeBonus === 3 && S.turns === t && document.querySelector('#tools .tool').disabled, turns), 'assist is used once without using a turn');
  }

  // 敵のHPを1にして、残りは実際の操作でクリアまで進める
  let won = await page.evaluate(() => phase === 'over' && S.life > 0);
  for (let k = 0; k < 10 && !won; k++) {
    await page.evaluate(() => S.enemies.forEach((e) => { if (e.hp > 0) e.hp = 1; }));
    if (!(await playMove(page, true, `touch #${k + 2}`))) break;
    won = await page.evaluate(() => phase === 'over' && S.life > 0);
  }
  check(won, 'stage 1 can be cleared by dragging');
  check(await waitFor(page, () => !document.getElementById('result').hidden, 6000), 'result screen is shown');
  check(await page.evaluate((key) => ((JSON.parse(localStorage.getItem(key) || '{}').stars || {})[1] || 0) >= 1, SAVE_KEY), 'clear record is saved to localStorage');
  await page.screenshot({ path: `${OUT}/04-result-mobile.png` });

  // 詰めパズル：解答どおりになぞるとクリア
  await page.tap('#rMenu');
  await sleep(200);
  await page.tap('#tabs .tab[data-tab="puzzle"]');
  await sleep(200);
  check(await page.evaluate(() => document.querySelectorAll('#tabBody .stage').length === PUZZLES.length), 'puzzle tab lists every puzzle');
  await page.screenshot({ path: `${OUT}/05-puzzles-mobile.png` });
  await page.tap('#tabBody .stage');
  await sleep(200);
  check(await page.evaluate(() => mode === 'puzzle' && phase === 'idle' && P.p.id === 'p1' && document.querySelectorAll('#panel .goals li').length === 1), 'first puzzle starts with its goal panel');
  await settle(page);
  await page.screenshot({ path: `${OUT}/06-puzzle-mobile.png` });

  // 1問目の水を右隣の闇との境目まで動かし、両方の絵の中央を横切る画素列を比較する。
  const [water, dark] = await centers(page, [[1, 2], [1, 3]]);
  const dropPixels = () => page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const sz = size * dpr;
    return g.getImageData(Math.round(2 * sz), Math.round(1.5 * sz), Math.round(2 * sz), 1).data.join();
  });
  const atRest = await dropPixels();
  await page.touchscreen.touchStart(water.x, water.y);
  await page.touchscreen.touchMove((water.x + dark.x) / 2, water.y);
  check(await dropPixels() === atRest, 'held drop keeps its colors and does not cover its neighbor at the boundary');
  check(await page.evaluate(() => {
    const badge = document.querySelector('#tools .held');
    const rect = badge?.getBoundingClientRect();
    return rect?.height > 0 && rect.bottom <= cv.getBoundingClientRect().top && badge.querySelector('canvas') && badge.textContent.includes('水');
  }), 'the held drop and its name are visible above the board');
  await page.screenshot({ path: `${OUT}/06-holding-mobile.png` });
  await page.touchscreen.touchEnd();
  check(await page.evaluate(() => phase === 'idle' && getComputedStyle(document.getElementById('pRetry')).visibility === 'visible'), 'releasing without a swap restores the controls without using the move');

  await dragPath(page, cellsOf(4, 0, 'uuuu'), true);
  check(await waitFor(page, () => !document.getElementById('result').hidden, 12000), 'puzzle result is shown');
  check(await page.evaluate(() => /クリア/.test(document.querySelector('#result .headline').textContent) && P.met.every(Boolean)), 'the solution clears the puzzle');
  check(await page.evaluate((key) => !!(JSON.parse(localStorage.getItem(key) || '{}').puzzles || {}).p1, SAVE_KEY), 'puzzle clear is saved');
  await page.screenshot({ path: `${OUT}/07-puzzle-clear-mobile.png` });

  // くさりドロップはつかめず、なぞる道にもできない
  await page.evaluate(() => startPuzzle(PUZZLES.findIndex((p) => p.id === 'p7')));
  await settle(page);
  const chainBefore = await page.evaluate(() => E.boardText(board).join('/'));
  await dragPath(page, [[0, 0], [0, 1]], true);
  await sleep(200);
  check(await page.evaluate((b) => phase === 'idle' && E.boardText(board).join('/') === b && /くさり/.test(document.getElementById('hint').textContent), chainBefore), 'a chained drop cannot be picked up');
  await dragPath(page, [[1, 1], [1, 2]], true);
  await sleep(200);
  check(await page.evaluate((b) => phase === 'idle' && E.boardText(board).join('/') === b, chainBefore), 'a held drop cannot pass through a chained drop');
  await page.screenshot({ path: `${OUT}/08-chain-puzzle-mobile.png` });

  // 今日の盤面：10手のスコアアタック
  await page.tap('#menuBtn');
  await sleep(200);
  await page.tap('#tabs .tab[data-tab="daily"]');
  await sleep(200);
  await page.screenshot({ path: `${OUT}/09-daily-menu-mobile.png` });
  await page.tap('#dailyGo');
  await sleep(300);
  check(await page.evaluate(() => mode === 'daily' && phase === 'idle' && D.left === 10 && D.score === 0), 'daily board starts with 10 moves');
  const dailyBoard = await page.evaluate(() => E.boardText(board).join('/'));
  check(await page.evaluate((b) => E.boardText(E.dailySetup(todayKey()).board).join('/') === b, dailyBoard), 'daily board comes from the date seed');
  const cells = await findPath(page);
  if (cells) {
    await dragPath(page, cells, true);
    check(await idle(page), 'daily move resolves');
    check(await page.evaluate(() => D.left === 9 && D.score >= 30), 'daily move scores points and uses one move');
  }
  await page.screenshot({ path: `${OUT}/10-daily-mobile.png` });
  await page.evaluate(() => { D.left = 1; });
  const last = await findPath(page);
  if (last) await dragPath(page, last, true);
  check(await waitFor(page, () => !document.getElementById('result').hidden, 12000), 'daily result is shown after the last move');
  check(await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key) || '{}');
    return (s.daily || {})[todayKey()] === D.score && s.dailyBest >= D.score && D.score > 0;
  }, SAVE_KEY), 'daily score is saved for today');
  await page.screenshot({ path: `${OUT}/11-daily-result-mobile.png` });

  // 10手目の終了演出中にメニューから同じ日付の盤面を開き直す。
  await page.tap('#rRetry');
  await page.waitForFunction(() => phase === 'idle' && D.left === 10);
  await settle(page);
  const roundTrip = await page.evaluate(() => {
    for (let r = 0; r < ROWS; r++) for (let c = 1; c < COLS; c++) {
      if (!board[r][c - 1].chain && !board[r][c].chain) return [[r, c - 1], [r, c], [r, c - 1]];
    }
  });
  for (let i = 0; i < 10; i++) await dragPath(page, roundTrip, true);
  check(await page.evaluate(() => phase === 'over' && D.left === 0 && document.getElementById('result').hidden), 'daily finish animation starts after ten drags');
  await page.click('#menuBtn');
  await page.click('#dailyGo');
  await sleep(1400);
  check(await page.evaluate(() => phase === 'idle' && D.left === 10 && D.score === 0 && document.getElementById('result').hidden), 'previous daily result does not cover the restarted board');
  await dragPath(page, roundTrip, true);
  check(await page.evaluate(() => phase === 'idle' && D.left === 9), 'the restarted daily board accepts the next drag');

  // くさり・爆弾・光るマスの見た目
  await page.evaluate(() => { save.stars[7] = 1; startStage(9); });
  await page.tap('#go');
  await page.evaluate(() => {
    board[1][1].chain = 3; board[2][4].chain = 99; board[3][2].bomb = 2; board[3][2].bombDmg = 1000; board[4][5].bomb = 1; board[4][5].bombDmg = 1000;
  });
  await settle(page);
  await sleep(200);
  await page.screenshot({ path: `${OUT}/12-gimmicks-mobile.png` });
  await page.evaluate(() => startStage(11));
  await page.tap('#go');
  await settle(page);
  await sleep(200);
  check(await page.evaluate(() => glow.size === 6 && S.stage.id === 11), 'the glow stage marks six glowing cells');
  await page.screenshot({ path: `${OUT}/13-glow-mobile.png` });
  await page.close();
}

/* ---------- PC（マウス） ---------- */
{
  const page = await browser.newPage();
  watch(page, 'desktop');
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await waitFor(page, () => document.querySelectorAll('#tabBody .stage').length > 0, 5000);

  check(await page.evaluate(() => save.stars[1] >= 1 && KSave.stageOpen(save, STAGES, 1)), 'saved clear unlocks stage 2 after reload');
  check(await page.evaluate(() => {
    const r = document.getElementById('app').getBoundingClientRect();
    return r.width <= 480 && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2;
  }), 'PC layout is a centered portrait column');
  await page.evaluate(() => { localStorage.setItem('kirameki-drop-save-v1', JSON.stringify({ stars: { 1: 3 }, muted: false })); });
  await page.reload({ waitUntil: 'load' });
  await waitFor(page, () => document.querySelectorAll('#tabBody .stage').length > 0, 5000);
  check(await openStages(page) === 2, 'an old save with stage 1 cleared opens stage 2');
  await page.screenshot({ path: `${OUT}/14-menu-desktop.png` });

  await page.click('#tabBody .stage:nth-child(2)');
  await sleep(300);
  await page.click('#go');
  await sleep(300);
  check(await page.evaluate(() => phase === 'idle' && S.stage.id === 2), 'stage 2 starts');

  const pressed = await page.evaluate(() => document.getElementById('soundBtn').getAttribute('aria-pressed'));
  await page.click('#soundBtn');
  check(await page.evaluate((p) => document.getElementById('soundBtn').getAttribute('aria-pressed') !== p, pressed), 'sound button toggles');
  await page.click('#soundBtn');

  await playMove(page, false, 'mouse');
  await page.screenshot({ path: `${OUT}/15-battle-desktop.png` });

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

// 短い画面でも開始案内を読み切れ、各WAVEの敵と盤面が収まること。
{
  const page = await browser.newPage();
  watch(page, 'layout');
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [1280, 720], [1280, 650], [1024, 600]]) {
    await page.setViewport({ width, height, isMobile: width < 480, hasTouch: width < 480 });
    // isMobile の切り替え時は setViewport が自動で再読み込みする。
    if (page.url() !== BASE) await page.goto(BASE);
    await page.waitForSelector('#tabBody .stage');
    await page.waitForFunction(() => Math.abs(size * COLS - cv.clientWidth) < 1);
    const issues = await page.evaluate(() => {
      const issues = new Set();
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      for (const st of STAGES) {
        startStage(st.id);
        const intro = document.getElementById('intro');
        if (rect('#intro h2').top < 0) issues.add('intro heading');
        intro.scrollTop = intro.scrollHeight;
        if (rect('#go').bottom > innerHeight) issues.add('start button');
        document.getElementById('go').click();
        const b = rect('#board');
        if (b.bottom > innerHeight || b.width / 6 < 48 || Math.abs(b.width / 6 - b.height / 5) > 1 || Math.abs(size * 6 - b.width) > 1) issues.add('board size');
        if (st.hint && (document.getElementById('hint').hidden || rect('#hint').bottom > b.top)) issues.add('hint overlaps board');
        if ([...document.querySelectorAll('#stageName, .tool .lb')].some((el) => el.scrollWidth > el.clientWidth)) issues.add('clipped labels');
        do {
          if (S.wave) loadWaveUI();
          const field = rect('#field');
          for (const canvas of document.querySelectorAll('.enemy canvas')) {
            const enemy = canvas.getBoundingClientRect();
            if (enemy.top < field.top || enemy.height < 48 || enemy.bottom > field.bottom) issues.add('enemy ' + st.name);
          }
        } while (E.nextWave(S));
        if (st.hint) {
          document.getElementById('hint').hidden = true;
          if (rect('#board').top !== b.top || rect('#board').width !== b.width) issues.add('board moved when hint closed');
        }
      }
      return [...issues];
    });
    check(!issues.length, `${width}x${height}: stage intros, enemies, controls and board fit${issues.length ? ': ' + issues.join(', ') : ''}`);
  }
  await page.close();
}

await browser.close();
server.close();
check(errors.length === 0, 'no page errors, console errors or failed requests');
if (errors.length) console.log(errors.join('\n'));
process.exit(failed ? 1 : 0);
