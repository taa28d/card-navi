// カード券面のイラスト。実物の画像やロゴは使わず、色・模様・配置を似せて描いている。
// ロゴや文字は描かない。文字があった場所に、同じ大きさの図形（語ごとの帯など）を置く。図形は実物の文字の位置から
// 大きくずらさない（2026-12 ユーザーの指示）。券面は公式サイトで見て作成（2026年11月、主な5枚は12月に見直し）。
// 一覧では券面に名前を重ねないので、ロゴの位置と色で見分けられるようにする。
// ink は文字色、d:1 は「地が明るいカード」の印。光沢・縁の光・粒子は index.html 側で全部の券面に重ねる。
const FACES = (() => {
  const lin = (id, x2, y2, ...cols) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">` +
    cols.map((c, i) => `<stop offset="${i / (cols.length - 1)}" stop-color="${c}"/>`).join('') + '</linearGradient>';
  const base = (id, c1, c2, x2 = 1, y2 = 1) => `<defs>${lin(id, x2, y2, c1, c2)}</defs><rect width="320" height="202" fill="url(#${id})"/>`;
  const poly = (pts, col, o = 1) => `<polygon points="${pts}" fill="${col}" opacity="${o}"/>`;
  const circle = (x, y, r, col, o = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity="${o}"/>`;
  // ICチップ：金属の地に、接点の区切り線と中央の四角（実物の比率に合わせる）
  const chip = (gold, x = 28, y = 82) => `<g transform="translate(${x} ${y})"><rect width="38" height="29" rx="5.4" fill="url(#${gold ? 'chipG' : 'chipS'})"/>` +
    `<g fill="none" stroke="${gold ? '#7a5c1e' : '#5d636b'}" stroke-opacity=".5" stroke-width=".75"><path d="M0 9.7H11.8M0 19.3H11.8M26.2 9.7H38M26.2 19.3H38M11.8 0V7M26.2 0V7M11.8 22V29M26.2 22V29"/><rect x="11.8" y="7" width="14.4" height="15" rx="3.2"/></g>` +
    `<rect width="38" height="29" rx="5.4" fill="none" stroke="#000" stroke-opacity=".22" stroke-width=".7"/></g>`;
  // タッチ決済のマーク（細い弧を3本）
  const wave = (col, x = 270, y = 122) => `<g fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round" opacity=".9" transform="translate(${x} ${y})"><path d="M1-4.5q3 4.5 0 9"/><path d="M6-8.5q5.8 8.5 0 17"/><path d="M11-12.5q8.4 12.5 0 25"/></g>`;
  // 文字の代わりの図形。語ごとに1本の帯にする（一文字ずつ切った四角は、伏せ字のように見えるのでやめた）。
  // 帯の位置と長さは、元の文字の場所のまま。大きな文字は、上下を少し詰めて太い帯にする
  const word = (x, y, widths, h, col, o = 1) => {
    const end = x + widths.reduce((s, w) => s + w, 0) + 3 * (widths.length - 1);
    const t = h < 14 ? .8 : .58, r = h < 14 ? Math.min(h * .2, 2.2) : h * .14;
    return `<rect x="${x}" y="${(y + h * (1 - t) / 2).toFixed(1)}" width="${end - x}" height="${(h * t).toFixed(1)}" rx="${r.toFixed(1)}" fill="${col}" opacity="${o}"/>`;
  };
  // 右下の国際ブランドの位置に置く図形。斜めの帯を1本（太い四角を並べると伏せ字のように重く見えたのでやめた）
  const slant = (col, o = 1) => `<g transform="translate(252 167) skewX(-14)" fill="${col}" opacity="${o}"><rect width="45" height="10" rx="1.8"/></g>`;
  // 主な5枚で使う、文字の形に合わせた図形：大文字・背の高い小文字・ふつうの小文字の幅と高さだけを使い、文字は描かない。
  // str は形を決めるためだけに使う（画面には出ない）。語ごとに1本の帯で、背の高い文字のところだけ上に出す
  const CLS = c => /[MW]/.test(c) ? [.92, 'u'] : /[A-Z0-9]/.test(c) ? [.7, 'u'] : /[iljtfr]/.test(c) ? [.34, /[lt]/.test(c) ? 'a' : 'x'] : /[bdhk]/.test(c) ? [.58, 'a'] : /[mw]/.test(c) ? [.86, 'x'] : /[a-z]/.test(c) ? [.56, 'x'] : c === '/' ? [.36, 'u'] : [.3, ' '];
  function glyphs(str, x, base, size, col, { anchor = 'start', italic = 0, gap = .09, bold = 1, split = false } = {}) {
    const items = [...str].map(CLS), g = size * gap, H = { u: size * .72, a: size * .74, x: size * .53 };
    const total = items.reduce((s, [w]) => s + w * size * bold, 0) + g * (items.length - 1);
    const rect = (x0, x1, h, r) => `<rect x="${x0.toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${h.toFixed(1)}" rx="${r.toFixed(1)}"/>`;
    let cx = anchor === 'end' ? x - total : anchor === 'middle' ? x - total / 2 : x, s = '', run = [];
    const flush = () => {
      if (!run.length) return;
      const low = Math.min(...run.map(r => H[r.k]));
      s += rect(run[0].x0, run.at(-1).x1, low, Math.min(low * .22, 2.2));
      for (const r of run) if (H[r.k] > low + .5) s += rect(r.x0, r.x1, H[r.k], Math.min((r.x1 - r.x0) * .3, 2));
      run = [];
    };
    for (const [w, k] of items) {
      const ww = w * size * bold;
      if (split && k !== ' ') s += rect(cx, cx + ww - g * .3, H[k], H[k] * .07);
      else if (k === ' ') flush(); else run.push({ x0: cx, x1: cx + ww, k });
      cx += ww + g;
    }
    flush();
    return `<g fill="${col}"${italic ? ` transform="translate(${(base * Math.tan(italic * Math.PI / 180)).toFixed(1)} 0) skewX(-${italic})"` : ''}>${s}</g>`;
  }
  // 国際ブランド（Visa の位置）の図形。右端と文字の下端を指定する。実物の文字の幅で、斜めの帯を1本
  const visa = (x, y, col, size = 30) => {
    const w = size * 2.3, h = size * .4, k = Math.tan(14 * Math.PI / 180);
    return `<g fill="${col}" transform="translate(${(y * k).toFixed(1)} 0) skewX(-14)"><rect x="${(x - w).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(h * .18).toFixed(1)}"/></g>`;
  };
  const trio = (kind, col = '#fff') => {
    const fills = kind === 'color' ? ['#2161b3', '#d5273d', '#1f9a4c'] : [col, col, col];
    return fills.map((f, i) => `<rect x="${248 + i * 18}" y="150" width="15" height="31" rx="5" ${kind === 'line' ? `fill="none" stroke="${f}" stroke-width="1.6"` : `fill="${f}"`}/>`).join('');
  };
  const duo = () => circle(262, 168, 14, '#d9432f', .9) + circle(282, 168, 14, '#f1a52e', .88);
  const lines = (col, o, step = 4) => { let s = ''; for (let y = 3; y < 202; y += step) s += `M0 ${y}H320`; return `<path d="${s}" stroke="${col}" stroke-opacity="${o}" stroke-width="1" fill="none"/>`; };

  // 三井住友カード系：右寄りの一点から光の筋が広がる柄
  const rays = (id, c1, c2, w, beam) => base(id, c1, c2) +
    poly('120,0 215,0 198,97', w[0], .55) + poly('215,0 320,0 320,58 198,97', w[1], .7) +
    poly('320,68 320,99 198,97', beam) + poly('320,99 320,150 198,97', w[2], .8) +
    poly('320,150 320,202 236,202 198,97', w[3], .6) + poly('236,202 120,202 198,97', w[4], .75) + poly('0,202 0,128 198,97', w[0], .22);
  // イオンカード系：中央に白い文字、左下に犬のマーク
  const aeon = (id, c1, c2, extra) => base(id, c1, c2) + word(98, 92, [14, 13, 15, 15], 10, '#fff') + word(172, 92, [14, 13, 13, 14], 10, '#fff') + extra +
    circle(34, 168, 11, '#fff') + '<ellipse cx="27" cy="160" rx="4" ry="6" fill="#222"/><ellipse cx="41" cy="160" rx="4" ry="6" fill="#222"/>' + chip(true) + trio('fill');
  const dcard = (id, c1, c2, a, b, c, ink, mark) => base(id, c1, c2) + circle(236, 160, 128, a, .5) + circle(262, 46, 88, b, .33) + circle(96, 214, 104, c, .45) +
    '<rect x="196" y="14" width="24" height="15" rx="3" fill="#f4c21f"/>' + circle(234, 21, 8.5, '#d7002e') + word(28, 150, [10, 30], 9, ink, .8) + chip(false) + slant(mark);
  const eneos = (id, letter) => base(id, '#f57a1e', '#de2418') +
    '<g fill="none" stroke="#ffd35a" stroke-opacity=".28" stroke-width="18"><circle cx="100" cy="150" r="70"/><circle cx="100" cy="150" r="118"/><circle cx="100" cy="150" r="166"/><circle cx="100" cy="150" r="214"/></g>' +
    word(92, 86, [16, 16, 16, 16, 16], 16, '#fff') + word(116, 110, [9, 9, 9, 9], 9, '#fff') +
    // 右の1文字（S・P）の位置。文字は描かず、カードごとに形を変えた小さな図形にする
    (letter === 'S' ? '<rect x="170" y="109" width="10" height="11" rx="5" fill="#fff"/>' : '<rect x="170" y="109" width="10" height="11" rx="1.5" fill="#fff"/>') + chip(true) + slant('#fff', .9);
  const amazon = (id, c1, c2, lineCol, lineO, ink) => base(id, c1, c2) + lines(lineCol, lineO) + word(226, 56, [9, 12, 9, 8, 9, 9], 10, ink) +
    `<path d="M224 76q32 14 64 0M282 72l8 3-5 6" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>` + chip(true) + wave(ink, 270, 118) + duo();
  // スマホ決済：赤やオレンジの地に、白いマークを中央に置く
  const tile = (id, c1, c2, mark) => base(id, c1, c2) + poly('0,0 150,0 70,202 0,202', '#fff', .06) + mark;

  return {
    // 2026-12 に公式の券面で見直し：左上に3行の社名、左にチップ、右上にタッチ決済、右下に国際ブランド。右寄りの一点から光の筋
    'smbc-nl': { ink: '#fff', art: `<defs>${lin('f1', 1, 1, '#155c44', '#0a3a2b', '#04190f')}${lin('f1w', 1, 0, '#ffffff', '#dfeee7')}${lin('f1f', 1, 1, '#3b8a6c', '#0d4433')}</defs>` +
      '<rect width="320" height="202" fill="url(#f1)"/>' +
      poly('128,0 214,0 210,108', 'url(#f1f)', .45) + poly('214,0 320,0 320,70 210,108', '#0b3a2b', .7) + poly('320,84 320,106 210,108', 'url(#f1w)') +
      poly('320,106 320,160 210,108', '#1d6b51', .55) + poly('320,160 320,202 250,202 210,108', '#062218', .7) + poly('250,202 132,202 210,108', '#2a7c5f', .35) + poly('0,202 0,126 210,108', '#2f8566', .18) +
      '<path d="M24 13h7l-7 5z" fill="#fff"/>' + glyphs('MITSUI', 24, 31, 9, '#fff', { gap: .16 }) + glyphs('SUMITOMO', 24, 42, 9, '#fff', { gap: .16 }) + glyphs('CARD', 24, 53, 9, '#fff', { gap: .16 }) +
      chip(false, 32, 78) + wave('#fff', 280, 28) + visa(296, 186, '#fff', 30) },
    'smbc-gold-nl': { ink: '#1f4a3b', d: 1, art: rays('f2', '#f0dc9c', '#c39d3f', ['#f8ebbd', '#d7b95f', '#b98f2f', '#e8cf84', '#c7a244'], '#0f4b39') + chip(true) + slant('#9a7418') },
    'smbc-pp': { ink: '#fff', art: rays('f3', '#302e2f', '#0a0909', ['#474445', '#1c1a1b', '#000', '#363334', '#151314'], '#5d5a5b') + word(206, 118, [42, 54], 3, '#fff', .7) + chip(false) + slant('#fff') },
    olive: { ink: '#fff', art: `<defs>${lin('f4r', 1, 0, '#d9e25c', '#6fc7a0', '#8f63d2')}</defs>` + rays('f4', '#696c6e', '#2b2c2e', ['#7d8082', '#4a4c4e', '#232425', '#56585a', '#333436'], 'url(#f4r)') + chip(false) + slant('#fff') },
    // 2026-12 見直し：シャンパンゴールドの地に斜めの光の帯と虹色の細い筋。左にチップ、右上にタッチ決済、右下に国際ブランドと小さな語
    'olive-gold': { ink: '#6b5320', d: 1, art: `<defs>${lin('f32', 1, 1, '#f6e8bd', '#e2c886', '#c7a45c')}${lin('f32r', 1, 0, '#bfe7dc', '#f4e9c2', '#e9cfe9')}</defs>` +
      '<rect width="320" height="202" fill="url(#f32)"/>' + lines('#fff', .08) +
      poly('0,150 320,62 320,92 0,184', '#fff', .28) + poly('196,100 320,66 320,82 214,102', 'url(#f32r)', .9) +
      chip(true, 32, 82) + wave('#8a6a2a', 282, 26) + visa(296, 178, '#94702a', 26) + glyphs('Gold', 294, 189, 8, '#94702a', { anchor: 'end' }) },
    // 2026-12 見直し：銀の地。左上に赤い社名、右上に赤い四角のマークと小さな語、左にチップとタッチ決済、右下に型押しの国際ブランド
    rakuten: { ink: '#bf0000', d: 1, art: `<defs>${lin('f5', 1, 1, '#fafafa', '#dedfe2', '#c4c6ca', '#e9eaec')}</defs><rect width="320" height="202" fill="url(#f5)"/>` +
      poly('120,0 200,0 110,202 30,202', '#fff', .35) + glyphs('Rakuten', 22, 38, 21, '#bf0000', { bold: 1.08, gap: .05 }) +
      '<rect x="270" y="16" width="30" height="30" rx="6" fill="#bf0000"/><rect x="280" y="23" width="11" height="16" rx="2.5" fill="#fff"/>' +
      glyphs('POINT', 285, 56, 6.5, '#bf0000', { anchor: 'middle', gap: .2 }) + chip(true, 32, 84) + wave('#8f9297', 86, 98) +
      visa(297, 185, '#fff', 26) + visa(296, 184, '#a6a9ae', 26) },
    // 2026-12 見直し：左上の銀から右下の紺へのグラデーション。右上に小さな語の列、左にチップ、右下にタッチ決済と縁取りの3つの枠
    'jcb-w': { ink: '#fff', art: `<defs>${lin('f6', 1, 1, '#d4d7e2', '#7c82a0', '#262c52', '#0b0e24')}<radialGradient id="f6r" cx=".2" cy=".1" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
      '<rect width="320" height="202" fill="url(#f6)"/><rect width="320" height="202" fill="url(#f6r)"/>' +
      glyphs('JCB ORIGINAL SERIES / W', 298, 24, 7.5, '#eef0f7', { anchor: 'end', gap: .3 }) + '<path d="M18 18h6l-6 4z" fill="#fff" opacity=".9"/>' +
      chip(false, 32, 76) + wave('#fff', 280, 128) +
      `<g fill="none" stroke="#fff" stroke-width="1.3">${[0, 1, 2].map(i => `<rect x="${246 + i * 17.5}" y="148" width="15" height="31" rx="5"/>`).join('')}</g>` +
      `<g fill="#fff">${[0, 1, 2].map(i => `<rect x="${250 + i * 17.5}" y="159" width="7" height="9" rx="1.6"/>`).join('')}</g>` },
    'jcb-s': { ink: '#5b4f43', d: 1, art: base('f7', '#d5c8b8', '#9a8a79', 0, 1) + '<rect x="16" y="95" width="288" height="2.5" fill="#f1eadf" opacity=".9"/><rect x="16" y="97.5" width="288" height="1" fill="#6f6254" opacity=".35"/>' + chip(true) + wave('#f3ede4', 270, 124) + trio('line', '#f6f0e6') },
    dcard: { ink: '#5a5d64', d: 1, art: dcard('f8', '#fbfbfb', '#d3d5da', '#fff', '#c9ccd3', '#dfe1e6', '#8b8e95', '#9da0a7') },
    'dcard-gold': { ink: '#4b3508', d: 1, art: dcard('f9', '#dfc17c', '#a57c2c', '#f0d79b', '#b78d38', '#e6c985', '#fff', '#f6e7bd') },
    'aupay-card': { ink: '#5a5148', d: 1, art: `<defs>${lin('f10a', 1, 0, '#f59a23', '#e96aa8', '#4aa3f0')}</defs>` + base('f10', '#e2dbd3', '#b1a79c') +
      '<path d="M-10 172Q170 152 330 46" fill="none" stroke="url(#f10a)" stroke-width="1.8"/><path d="M-10 188Q180 172 330 72" fill="none" stroke="#fff" stroke-opacity=".5"/>' + chip(false) + slant('#fff') },
    // 2026-12 見直し：つや消しの黒に、左に大きく少し明るい形。右上に国際ブランド、右にチップとタッチ決済
    'paypay-card': { ink: '#fff', art: `<defs>${lin('f11', 1, 1, '#2a2a2e', '#141416', '#050506')}${lin('f11p', 1, 1, '#3a3a40', '#1b1b1f')}</defs><rect width="320" height="202" fill="url(#f11)"/>` +
      '<path d="M64 214V58h62a40 40 0 0 1 0 80H64" fill="none" stroke="url(#f11p)" stroke-width="30" stroke-linejoin="round"/>' +
      visa(296, 40, '#fff', 24) + chip(true, 238, 88) + wave('#d6d6da', 252, 142) },
    'aeon-select': { ink: '#fff', art: aeon('f12', '#5b6dca', '#33449c', word(134, 110, [7, 7, 7, 7, 7, 7], 5, '#fff', .9)) },
    'aeon-waon': { ink: '#fff', art: aeon('f13', '#4f66cf', '#2a3d99', '<rect x="128" y="108" width="64" height="17" rx="8.5" fill="none" stroke="#fff" stroke-width="1.6"/>' + word(140, 113, [8, 8, 8, 8], 7, '#fff')) },
    'welcia-card': { ink: '#fff', art: base('f14', '#e5e6e9', '#b4b6ba') + '<rect width="148" height="202" fill="#17276d"/><rect x="196" y="76" width="98" height="26" rx="13" fill="#1f86d9"/>' +
      word(212, 84, [10, 10, 8, 10, 8, 10], 10, '#fff') + word(206, 110, [34, 22], 4, '#1f86d9') + circle(34, 168, 11, '#fff') +
      '<ellipse cx="27" cy="160" rx="4" ry="6" fill="#222"/><ellipse cx="41" cy="160" rx="4" ry="6" fill="#222"/>' + chip(true) + trio('color') },
    'saison-pearl': { ink: '#3d5f96', d: 1, art: base('f15', '#f7f7f5', '#cbcdd0') + lines('#aeb2b8', .35, 6) +
      '<ellipse cx="150" cy="118" rx="44" ry="52" fill="#eceded" stroke="#9ea3aa" stroke-width="1.5"/><path d="M116 160q36-34 70 0v8h-70z" fill="#b4b9c0"/>' + circle(152, 106, 19, '#b4b9c0') +
      '<path d="M134 98q18-26 40-4" fill="none" stroke="#8d939b" stroke-width="5" stroke-linecap="round"/>' +
      word(226, 50, [9, 9, 9, 9, 9, 9, 9], 7, '#2f6fb5') + word(238, 61, [9, 9, 9, 9, 9, 9], 7, '#2f6fb5') + '<rect x="268" y="74" width="34" height="13" rx="2" fill="#1c9a6b"/>' +
      chip(false, 28, 88) + word(28, 176, [42, 28], 4, '#8f949b') },
    'saison-intl': { ink: '#fff', art: base('f16', '#f2f2f4', '#cfd1d6', 0, 1) + '<rect width="320" height="58" fill="#1d52a5"/><rect y="58" width="320" height="8" fill="#17a35a"/>' +
      [0, 1, 2, 3].map(g => word(74 + g * 58, 132, [10, 10, 10, 10], 13, '#bfc2c9')).join('') + chip(true, 28, 84) + slant('#b3b6bd') },
    recruit: { ink: '#1b62bd', d: 1, art: `<defs>${lin('f17b', 1, 1, '#3aa0ec', '#1b62bd')}</defs>` + base('f17', '#f3f5f8', '#c2c8d1') +
      poly('196,202 320,92 320,150 262,202', 'url(#f17b)') + poly('150,202 320,50 320,68 172,202', '#2f8fe0', .35) + chip(false) + slant('#fff') },
    mufg: { ink: '#fff', art: base('f18', '#d8222f', '#770912') + poly('0,0 110,0 30,202 0,202', '#fff', .07) +
      '<path d="M-20 192Q160 152 340 52" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="46"/><path d="M-20 168Q160 128 340 28" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="1.5"/>' + chip(false) + slant('#fff') },
    'amazon-prime-mc': { ink: '#fff', art: amazon('f19', '#323234', '#0e0e10', '#fff', .04, '#e6e6e8') },
    'amazon-mc': { ink: '#5b6067', d: 1, art: amazon('f20', '#eeeff1', '#b5b7bb', '#fff', .28, '#7b7f85') },
    'seven-plus': { ink: '#fff', art: '<defs><pattern id="f21p" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H9M0 0V9" stroke="#fff" stroke-opacity=".08"/></pattern></defs>' +
      base('f21', '#1f3579', '#0b173f') + '<rect width="320" height="202" fill="url(#f21p)"/><path d="M110 202Q250 192 320 56V118Q266 202 196 202z" fill="#fff" opacity=".16"/>' +
      word(102, 92, [12, 11, 12, 11, 12], 10, '#fff') + word(176, 92, [12, 11, 11, 12], 10, '#fff') + word(148, 110, [6, 6, 6, 6], 5, '#fff', .85) +
      ['#e94e77', '#f6a623', '#f4dd1e', '#7ed321', '#4a90e2', '#9b59b6'].map((c, i) => `<rect x="${264 + i * 6}" y="52" width="6" height="14" fill="${c}"/>`).join('') + chip(true) + trio('fill') },
    epos: { ink: '#77776f', d: 1, art: base('f22', '#f6f6f4', '#cdcdca') + poly('120,0 210,0 130,202 40,202', '#fff', .35) + word(100, 88, [24, 24, 28, 24], 32, '#b9b9b3', .45) + chip(false, 28, 60) + slant('#b0b0aa') },
    'famima-card': { ink: '#3e4b5c', d: 1, art: base('f23', '#f1f2f4', '#c3c6cb') + poly('130,0 220,0 140,202 50,202', '#fff', .3) + '<rect width="6" height="202" fill="#00a041"/><rect x="6" width="6" height="202" fill="#0b62b6"/>' + chip(false, 32, 82) + wave('#8d9299', 82, 96) + trio('line', '#8d9299') },
    'lawson-ponta': { ink: '#fff', art: base('f24', '#14213f', '#050914') + '<rect x="7" y="7" width="306" height="188" rx="10" fill="none" stroke="#2f73d8" stroke-width="1.2"/>' +
      '<g fill="none" stroke="#fff" stroke-width="4"><ellipse cx="248" cy="106" rx="14" ry="11"/><ellipse cx="276" cy="106" rx="14" ry="11"/></g>' + chip(true) + duo() },
    'bic-suica': { ink: '#1d6b2a', d: 1, art: base('f25', '#c6e44d', '#58ad30') + '<rect width="320" height="40" fill="#fff" opacity=".93"/>' + word(96, 76, [16, 9, 16, 8, 16, 16, 16, 14, 16], 8, '#1f6f2c', .8) +
      word(96, 92, [20, 18, 10, 18, 18], 26, '#1f6f2c', .9) + circle(266, 104, 19, '#1d1d1f') + '<ellipse cx="266" cy="110" rx="10" ry="12" fill="#fff"/><path d="M262 100h8l-4 5z" fill="#f2a31b"/>' +
      '<rect x="242" y="144" width="62" height="42" rx="6" fill="#fff"/>' + chip(true) + trio('color') },
    'view-std': { ink: '#fff', art: base('f26', '#2f77d2', '#15479a') + '<g fill="none" stroke="#fff" stroke-opacity=".15" stroke-width="14"><path d="M-10 150C60 110 120 190 200 140S300 110 330 130"/><path d="M-10 190C60 150 120 230 200 180S300 150 330 170"/><path d="M-10 110C60 70 120 150 200 100S300 70 330 90"/></g>' + chip(true) + trio('fill') },
    'jal-suica-gold': { ink: '#fff', art: `<defs>${lin('f33h', 1, 1, '#ece6d8', '#9ea6b2', '#f8f1e0')}</defs>` + base('f33', '#b38c1e', '#6a5007') +
      poly('64,202 244,0 262,0 82,202', '#fff', .08) + poly('148,202 320,44 320,64 168,202', '#fff', .07) +
      '<circle cx="168" cy="90" r="27" fill="none" stroke="#f2d47c" stroke-width="2.4"/>' +
      '<path d="M151 98q8-22 31-25q-9 7-9 14q11-2 15 4q-13 0-23 15z" fill="#f2d47c"/>' + word(156, 103, [6, 6, 6], 6, '#f2d47c') +
      '<rect x="224" y="70" width="56" height="34" rx="4" fill="url(#f33h)" opacity=".9"/>' +
      word(24, 140, [9, 9, 9, 9, 4, 9, 9, 9, 9, 4, 8, 8, 8, 8], 9, '#3a2902', .6) + word(24, 157, [7, 7, 7, 7, 7, 4, 7, 7, 7, 7], 6, '#3a2902', .5) +
      '<rect x="196" y="160" width="42" height="18" rx="9" fill="#1b8f4b"/>' + word(204, 166, [5, 5, 5, 5], 6, '#fff') + chip(true, 28, 72) + trio('line', '#f2d47c') },
    mercard: { ink: '#55585e', d: 1, art: `<defs>${lin('f27m', 1, 1, '#ff8fa3', '#8fb8ff', '#9ff0c8')}</defs>` + base('f27', '#fbfbfb', '#dcdde0') +
      '<rect x="264" y="52" width="30" height="30" rx="7" fill="url(#f27m)"/><rect x="271" y="64" width="16" height="6" rx="3" fill="#fff"/>' + chip(false) + wave('#a0a3a9', 82, 96) },
    orico: { ink: '#fff', art: base('f28', '#2e2826', '#0c0a09') + chip(true) + wave('#bdb9b6', 270, 112) + duo() },
    'eneos-s': { ink: '#fff', art: eneos('f29', 'S') },
    'eneos-p': { ink: '#fff', art: eneos('f30', 'P') },
    'apollo-card': { ink: '#666b73', d: 1, art: base('f31', '#f5f6f7', '#b4b8be') + poly('110,0 200,0 120,202 30,202', '#fff', .35) +
      '<g transform="translate(46 112) skewX(-24)" fill="#7b8087"><rect width="18" height="5"/><rect y="8" width="18" height="5"/><rect y="16" width="14" height="5"/></g>' +
      word(72, 112, [10, 10, 10, 5, 5, 10, 9, 7, 10, 7, 5, 10, 10], 14, '#7b8087') + chip(false, 28, 58) + '<rect x="268" y="150" width="34" height="32" rx="3" fill="#2f6fb5" opacity=".85"/>' },

    'rakuten-pay': { ink: '#fff', art: tile('p1', '#c80000', '#860000', '<rect x="112" y="90" width="96" height="54" rx="27" fill="#fff"/>' + word(132, 108, [14, 10, 14, 10], 18, '#bf0000')) },
    paypay: { ink: '#fff', art: tile('p2', '#ff1f49', '#d4002a', '<rect x="128" y="84" width="64" height="64" rx="15" fill="#fff"/><circle cx="160" cy="116" r="13" fill="#ff0033"/>') },
    dbarai: { ink: '#fff', art: tile('p3', '#d6003b', '#9a0026', circle(160, 116, 31, '#fff') + '<rect x="143" y="111" width="34" height="10" rx="5" fill="#cc0033"/>') },
    aupay: { ink: '#fff', art: tile('p4', '#ff7d1f', '#e04c00', word(104, 102, [20, 20], 26, '#fff') + word(158, 102, [18, 18, 18], 26, '#fff')) },
    'aeon-pay': { ink: '#fff', art: tile('p5', '#c6007f', '#6a1493', '<rect x="128" y="84" width="64" height="64" rx="15" fill="#fff"/><path d="M146 126a16 16 0 1 1 28 0" fill="none" stroke="#b5007f" stroke-width="7" stroke-linecap="round"/>') },
    famipay: { ink: '#0b62b6', d: 1, art: base('p6', '#fff', '#e6eaee') + '<rect y="150" width="320" height="26" fill="#00a041"/><rect y="176" width="320" height="26" fill="#0b62b6"/>' + word(108, 92, [16, 14, 18, 8], 20, '#00a041') + word(176, 92, [14, 14, 14], 20, '#0b62b6') },
    suica: { ink: '#fff', art: tile('p7', '#38c45d', '#0c8a39', '<ellipse cx="160" cy="120" rx="104" ry="46" fill="#eef2f3" opacity=".94"/>' + word(84, 108, [18, 16, 9, 16, 16], 24, '#1c8b3a') +
      circle(226, 116, 21, '#1d1d1f') + '<ellipse cx="226" cy="123" rx="11" ry="13" fill="#fff"/><path d="M222 111h8l-4 5z" fill="#f2a31b"/>') },

    // 自分で追加したカード用：色だけを差し替える
    custom: (c1, c2) => ({ ink: '#fff', art: base('fc' + c1.slice(1), c1, c2) + poly('0,0 150,0 70,202 0,202', '#fff', .08) + chip(true) + wave('#fff', 270, 122) }),
  };
})();
