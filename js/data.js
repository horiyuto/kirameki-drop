/* きらめきドロップ - ステージ・詰めパズルのデータ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // id は保存データのキー。表示番号は配列の順番。
  const STAGES = [
    {
      id: 1, name: 'はじまりの泉', bg: 'spring', tint: '#3b6fd855', time: 8, par: 2,
      desc: 'まずは動かしてみよう。同じ色を3つそろえると攻撃します。',
      hint: 'ドロップを1つつかんで、離さずになぞって動かそう',
      power: 450, life: 6000, rcv: 400, effect: { type: 'combo', n: 3, mul: 1.5 },
      assists: [{ type: 'time', s: 3, uses: 1 }],
      waves: [[{ kind: 'blob', name: 'ぷるる', color: 'water', hp: 3000, atk: 300, cd: 3 }]]
    },
    {
      id: 2, name: 'ざわめく葉の森', bg: 'forest', tint: '#2f9a3a55', time: 7, par: 4,
      desc: '葉の敵には炎が2倍。最後は炎の鳥が待ちかまえます。',
      power: 450, life: 6000, rcv: 400, effect: { type: 'combo', n: 4, mul: 2 },
      assists: [{ type: 'convert', from: 'wood', to: 'fire', uses: 1 }, { type: 'boost', color: 'fire', mul: 2, uses: 1 }],
      waves: [
        [{ kind: 'blob', name: 'もりぷる', color: 'wood', hp: 2600, atk: 400, cd: 2 }, { kind: 'blob', name: 'もりぷる', color: 'wood', hp: 2600, atk: 400, cd: 3 }],
        [{ kind: 'bird', name: 'ほむら鳥', color: 'fire', hp: 6500, atk: 700, cd: 2 }]
      ]
    },
    {
      id: 3, name: 'まもりの甲羅', bg: 'sea', tint: '#1d63d055', time: 7, par: 5,
      desc: '甲羅の主は5コンボ以上でないとダメージを受けません。',
      power: 500, life: 6000, rcv: 400, effect: { type: 'combo', n: 5, mul: 2 },
      assists: [{ type: 'delay', n: 2, uses: 1 }, { type: 'time', s: 3, uses: 1 }],
      waves: [
        [{ kind: 'blob', name: 'しおぷる', color: 'water', hp: 4000, atk: 450, cd: 2 }],
        [{ kind: 'shell', name: '甲羅の主', color: 'water', hp: 12000, atk: 900, cd: 3, minCombo: 5 }]
      ]
    },
    {
      id: 4, name: '七色の試練', bg: 'rainbow', tint: '#e1a11444', time: 8, par: 4,
      desc: '虹の番人には、5色以上を同時に消さないとダメージが通りません。',
      power: 450, life: 6000, rcv: 400, effect: { type: 'colors', n: 5, mul: 3 },
      assists: [{ type: 'refresh', uses: 2 }, { type: 'time', s: 3, uses: 1 }],
      waves: [[{ kind: 'golem', name: '虹の番人', color: 'light', hp: 15000, atk: 1100, cd: 3, needColors: 5 }]]
    },
    {
      id: 5, name: '霧の迷い道', bg: 'fog', tint: '#7330c055', time: 7, par: 5,
      desc: '霧の魔物はくもりドロップをまき散らします。消せますが攻撃にはなりません。',
      power: 450, life: 6000, rcv: 400, effect: { type: 'combo', n: 4, mul: 2.5 },
      assists: [{ type: 'cleanse', pct: 0.25, uses: 2 }, { type: 'gravity', pct: 0.25, uses: 1 }],
      waves: [
        [{ kind: 'fog', name: 'もやもや', color: 'dark', hp: 6000, atk: 300, cd: 1, jam: 3 }],
        [{ kind: 'fog', name: '霧の王', color: 'dark', hp: 15000, atk: 800, cd: 2, jam: 5 }]
      ]
    },
    {
      id: 6, name: 'せかす時計塔', bg: 'tower', tint: '#f2d35a44', time: 7, par: 5,
      desc: '時計の番人がいる間は、動かせる時間が3秒短くなります。',
      power: 450, life: 6000, rcv: 400, effect: { type: 'combo', n: 4, mul: 2.5 },
      assists: [{ type: 'time', s: 3, uses: 3 }],
      waves: [[{ kind: 'clock', name: 'チクタク番人', color: 'light', hp: 16000, atk: 1000, cd: 2, timeCut: 3 }]]
    },
    {
      id: 7, name: 'かたい鎧', bg: 'forge', tint: '#d6361c44', time: 8, par: 5,
      desc: '鎧の巨人は1回の攻撃で2000までのダメージを防ぎます。炎を8つ以上消して一気に！',
      power: 600, life: 6000, rcv: 400, effect: { type: 'cells', color: 'fire', n: 8, mul: 4 },
      assists: [
        { type: 'convert', from: 'light', to: 'fire', uses: 1 },
        { type: 'convert', from: 'dark', to: 'fire', uses: 1 }
      ],
      waves: [[{ kind: 'golem', name: '鎧の巨人', color: 'light', hp: 20000, atk: 900, cd: 3, def: 2000 }]]
    },
    {
      id: 9, name: 'くさりの谷', bg: 'valley', tint: '#2f9a3a44', time: 7, par: 6,
      desc: 'じゃらりんはドロップにくさりをかけます。くさりドロップは動かせませんが、そろえて消すと外れます。',
      hint: 'くさりドロップはつかめず、なぞる道にもできません',
      power: 500, life: 6000, rcv: 400, effect: { type: 'combo', n: 4, mul: 2 },
      assists: [{ type: 'unchain', uses: 2 }, { type: 'time', s: 3, uses: 1 }],
      waves: [
        [{ kind: 'lock', name: 'じゃらりん', color: 'wood', hp: 4000, atk: 400, cd: 2, chain: 3 }, { kind: 'lock', name: 'じゃらりん', color: 'wood', hp: 4000, atk: 400, cd: 3, chain: 3 }],
        [{ kind: 'lock', name: 'じゃらりん親分', color: 'wood', hp: 14000, atk: 900, cd: 2, chain: 5, boss: true }]
      ]
    },
    {
      id: 10, name: 'ばくだん工房', bg: 'forge', tint: '#ff8a3a44', time: 7, par: 5,
      desc: 'ぱちぱちはドロップに爆弾をしかけます。3ターン以内に消さないと爆発してライフが減ります。',
      hint: '爆弾のついたドロップは、数字が0になる前にそろえて消そう',
      power: 500, life: 6000, rcv: 400, effect: { type: 'colors', n: 4, mul: 2.5 },
      assists: [{ type: 'unchain', uses: 1 }, { type: 'heal', pct: 0.3, uses: 1 }, { type: 'convert', from: 'dark', to: 'water', uses: 1 }],
      waves: [
        [{ kind: 'bomb', name: 'ぱちぱち', color: 'fire', hp: 5000, atk: 300, cd: 2, bomb: 2, bombDmg: 1000 }],
        [{ kind: 'bomb', name: 'ドッカン親方', color: 'fire', hp: 15000, atk: 800, cd: 2, bomb: 3, bombDmg: 1500, boss: true }]
      ]
    },
    {
      id: 11, name: 'ひかりの舞台', bg: 'stage', tint: '#ffd76a44', time: 7, par: 6,
      desc: '光るマスの上で消したドロップは威力2倍。かげの一座は守りがかたいので、光るマスをねらおう。',
      hint: '光るマスにドロップを重ねて消すと、そのまとまりの威力が2倍',
      glow: [[1, 1], [1, 4], [2, 2], [2, 3], [3, 1], [3, 4]],
      power: 450, life: 6000, rcv: 400, effect: { type: 'combo', n: 4, mul: 2 },
      assists: [{ type: 'convert', from: 'heart', to: 'light', uses: 1 }, { type: 'time', s: 3, uses: 1 }],
      waves: [
        [{ kind: 'fog', name: 'かげぼうし', color: 'dark', hp: 6000, atk: 500, cd: 2, def: 600 }, { kind: 'fog', name: 'かげぼうし', color: 'dark', hp: 6000, atk: 500, cd: 3, def: 600 }],
        [{ kind: 'fog', name: 'かげの座長', color: 'dark', hp: 15000, atk: 1000, cd: 2, def: 1500, boss: true }]
      ]
    },
    {
      id: 12, name: 'かたちの門', bg: 'sea', tint: '#3fb6d455', time: 8, par: 6,
      desc: '門の甲羅は、形消し（十字・L字・横一列・縦一列・3×3の四角）をしたターンしかダメージを受けません。',
      hint: '5個で十字やL字、横に6個、縦に5個、9個で四角。形で消すと特別な効果も',
      power: 500, life: 6000, rcv: 400, effect: { type: 'shape', mul: 2 },
      assists: [{ type: 'time', s: 3, uses: 2 }, { type: 'refresh', uses: 1 }],
      waves: [
        [{ kind: 'blob', name: 'しおぷる', color: 'water', hp: 5000, atk: 450, cd: 2 }],
        [{ kind: 'shell', name: '門の甲羅', color: 'water', hp: 10000, atk: 900, cd: 3, needShape: true }]
      ]
    },
    {
      id: 8, name: '星降る王の間', bg: 'star', tint: '#ffd76a33', time: 7, par: 8,
      desc: '3連戦。くさりと爆弾も飛んできます。最後は星降る王。ここまでのすべてを使って挑もう。',
      power: 550, life: 6500, rcv: 450, effect: { type: 'combo', n: 5, mul: 3 },
      assists: [
        { type: 'time', s: 3, uses: 1 },
        { type: 'delay', n: 2, uses: 1 },
        { type: 'unchain', uses: 1 },
        { type: 'convert', from: 'light', to: 'dark', uses: 1 },
        { type: 'gravity', pct: 0.25, uses: 1 }
      ],
      waves: [
        [{ kind: 'bird', name: '夜鳴き鳥', color: 'dark', hp: 8000, atk: 700, cd: 2, chain: 2 }],
        [{ kind: 'shell', name: '星の甲羅', color: 'light', hp: 12000, atk: 900, cd: 2, minCombo: 4 }],
        [{ kind: 'king', name: '星降る王', color: 'light', hp: 30000, atk: 1500, cd: 2, def: 500, bomb: 1, bombDmg: 800, boss: true }]
      ]
    }
  ];

  // 盤面は R=炎 B=水 G=葉 Y=光 P=闇 H=花 J=くもり。小文字はくさりつき。解答は tests にある。
  const PUZZLES = [
    {
      id: 'p1', name: 'はじめの3コンボ', time: 10,
      board: ['BRRYPG', 'GBBPYH', 'YGGHRP', 'PYHBGR', 'RHPGBY'],
      goals: [{ type: 'combo', n: 3 }],
      hint: '左はしの列を、下から上へ動かしてみよう'
    },
    {
      id: 'p2', name: '水をぜんぶ', time: 10,
      board: ['BBRGYP', 'GYBRPH', 'RPGYHB', 'YGBHRG', 'PRBGYR'],
      goals: [{ type: 'clearAll', color: 'water' }],
      hint: '右はしの水ドロップを運んで、2つのまとまりを作ろう'
    },
    {
      id: 'p3', name: '4色いっしょに', time: 10,
      board: ['GYPHBG', 'YHGBPR', 'HPRRGY', 'PBHYGY', 'RBBGYR'],
      goals: [{ type: 'colors', n: 4 }],
      hint: 'いちばん下の段を横に動かすと、上の段の並びも変わる'
    },
    {
      id: 'p4', name: '5つつなげて', time: 10,
      board: ['PHBGYR', 'GGYHPB', 'HYGBRP', 'YHPRRG', 'BBRBBH'],
      goals: [{ type: 'big', n: 5 }, { type: 'combo', n: 3 }],
      hint: 'いちばん下の水ドロップ4つのすき間をうめよう'
    },
    {
      id: 'p5', name: '十字を作ろう', time: 10,
      board: ['PPRHHP', 'RGBYPH', 'BYHYYB', 'GHGGYG', 'GBRBPG'],
      goals: [{ type: 'shape', shape: 'cross' }],
      hint: '光ドロップ5つで十字の形。まん中にくるドロップがかぎ'
    },
    {
      id: 'p6', name: 'L字を作ろう', time: 10,
      board: ['HYHYPP', 'RYBRPB', 'PGHPRP', 'GYGPYH', 'BRGGRR'],
      goals: [{ type: 'shape', shape: 'L' }],
      hint: '葉ドロップ5つで、たて3つ・よこ3つのL字'
    },
    {
      id: 'p7', name: 'くさりのすき間', time: 10,
      board: ['pGPPBR', 'YBbRPG', 'YHRBPY', 'PGRGbY', 'PhGRBH'],
      goals: [{ type: 'clearAll', color: 'water' }],
      hint: 'くさりドロップは動かせない。まわりをそろえてくさりごと消そう'
    },
    {
      id: 'p8', name: '6コンボ', time: 10,
      board: ['BGYPHR', 'RBGYPH', 'RBGYPH', 'YPHRBG', 'PHRBGY'],
      goals: [{ type: 'combo', n: 6 }],
      hint: 'いちばん上の段を、はしからはしまでなぞると…？'
    },
    {
      id: 'p9', name: '光るマスをねらえ', time: 10,
      board: ['GBHBGB', 'PPBGBG', 'HYPGBH', 'GBBYGH', 'BRYRRB'],
      glow: [[1, 1], [3, 5], [4, 2]],
      goals: [{ type: 'glow', n: 3 }],
      hint: '3つの光るマスそれぞれで、ちがう色をそろえよう'
    },
    {
      id: 'p10', name: '落ちコンで5コンボ', time: 10,
      board: ['RGPYRB', 'HHYBHG', 'YRGPPR', 'PBBYYH', 'BRRGGY'],
      goals: [{ type: 'combo', n: 5 }],
      hint: '消えたあとに落ちてそろう分も数えられる。左上からまっすぐ'
    },
    {
      id: 'p11', name: '横一列', time: 12,
      board: ['BPYGYG', 'YPYGRH', 'YHGRYH', 'RPRPHY', 'RGRHRR'],
      goals: [{ type: 'shape', shape: 'row' }],
      hint: 'いちばん下の段を炎ドロップ6つでうめよう'
    },
    {
      id: 'p12', name: '3×3の四角', time: 14,
      board: ['YPGPGY', 'HHGHBR', 'YBBHBR', 'HHBBPB', 'HYPBBG'],
      goals: [{ type: 'shape', shape: 'square' }],
      hint: '下のまん中に水ドロップ9つの四角。長い道のりなので、時間に気をつけて'
    }
  ];

  return { STAGES: STAGES, PUZZLES: PUZZLES };
});
