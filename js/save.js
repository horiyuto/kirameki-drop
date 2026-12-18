/* きらめきドロップ - 進行状況の保存（localStorage） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KSave = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KEY = 'kirameki-drop-save-v1';

  function blank() { return { stars: {}, muted: false, puzzles: {}, daily: {}, dailyBest: 0 }; }

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  function normalize(raw) {
    const s = blank();
    if (!isObj(raw)) return s;
    if (isObj(raw.stars)) Object.keys(raw.stars).forEach(function (k) {
      const n = Number(raw.stars[k]);
      if (n >= 1 && n <= 3) s.stars[k] = Math.floor(n);
    });
    s.muted = raw.muted === true;
    if (isObj(raw.puzzles)) Object.keys(raw.puzzles).forEach(function (k) { if (raw.puzzles[k]) s.puzzles[k] = true; });
    if (isObj(raw.daily)) Object.keys(raw.daily).forEach(function (k) {
      const n = Number(raw.daily[k]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && n >= 0 && isFinite(n)) s.daily[k] = Math.floor(n);
    });
    const best = Number(raw.dailyBest);
    s.dailyBest = best >= 0 && isFinite(best) ? Math.floor(best) : 0;
    // 古い日付の記録はたまりすぎないように新しい60日分だけ残す
    const keys = Object.keys(s.daily).sort();
    keys.slice(0, Math.max(0, keys.length - 60)).forEach(function (k) { delete s.daily[k]; });
    return s;
  }

  function load(storage) {
    try { return normalize(JSON.parse(storage.getItem(KEY) || 'null')); } catch (e) { return blank(); }
  }

  function store(storage, save) {
    try { storage.setItem(KEY, JSON.stringify(save)); return true; } catch (e) { return false; }
  }

  function starsFor(turns, par) { return turns <= par ? 3 : turns <= par + 3 ? 2 : 1; }

  function recordStage(save, id, stars) {
    const prev = save.stars[id] || 0;
    if (stars > prev) save.stars[id] = stars;
    return { prev: prev, best: Math.max(prev, stars), improved: stars > prev };
  }

  function recordPuzzle(save, id) {
    const first = !save.puzzles[id];
    save.puzzles[id] = true;
    return first;
  }

  function recordDaily(save, key, score) {
    const prev = save.daily[key] || 0;
    const prevAll = save.dailyBest || 0;
    if (score > prev) save.daily[key] = score;
    if (score > prevAll) save.dailyBest = score;
    return { prev: prev, best: Math.max(prev, score), newBest: score > prev, newAll: score > prevAll };
  }

  // 前のステージをクリアしているか、そのステージ自体をクリアしていれば遊べる
  function stageOpen(save, stages, i) {
    return i === 0 || !!save.stars[stages[i - 1].id] || !!save.stars[stages[i].id];
  }

  return {
    KEY: KEY, blank: blank, normalize: normalize, load: load, store: store, starsFor: starsFor,
    recordStage: recordStage, recordPuzzle: recordPuzzle, recordDaily: recordDaily, stageOpen: stageOpen
  };
});
