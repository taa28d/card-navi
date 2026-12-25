'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = n => String(Math.round(n * 100) / 100);
const jpDate = iso => { const [y, m, d] = iso.split('-').map(Number); return `${y}年${m}月${d}日`; };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let clock = () => new Date();   // 日付や時間帯で変わる還元率の判定に使う「いま」
const ago = iso => {   // データを確かめた日が、今日から何日前か
  const [y, m, d] = iso.split('-').map(Number), t = clock();
  const n = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(y, m - 1, d)) / 864e5);
  return n <= 0 ? '今日' : n === 1 ? '昨日' : `${n}日前`;
};
// 券面に敷く印刷の細かい粒。128px のノイズ画像を一度だけ作って、CSS の --grain に入れる
try {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), im = g.createImageData(128, 128);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.random() * 255 | 0; im.data[i + 3] = 26; }
  g.putImageData(im, 0, 0);
  document.documentElement.style.setProperty('--grain', `url(${cv.toDataURL()})`);
} catch {}

// ---- 動き：Apple の「Designing Fluid Interfaces」の考え方 ----
// ばねは damping（1 で行き過ぎなし、小さいほど弾む）と response（目標に近づく速さ、秒）で決める。
// 長さを決めず、いまの位置と速さから動き出すので、動いている途中でつかんでも、向きを変えても途切れない
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function springStep(s, to, dt, damping, response) {   // s = { x: 位置, v: 速さ } を dt 秒だけ進める
  const k = (2 * Math.PI / response) ** 2, c = 4 * Math.PI * damping / response;
  for (let i = 0, n = Math.ceil(dt / 0.004), h = dt / n; i < n; i++) { s.v += (-k * (s.x - to) - c * s.v) * h; s.x += s.v * h; }
}
function spring({ from, to, velocity = 0, damping = 1, response = 0.35, onUpdate, onDone }) {
  const s = { x: from, v: velocity };
  let last = 0, id = 0;
  const tick = now => {
    springStep(s, to, last ? Math.min(0.05, (now - last) / 1000) : 1 / 60, damping, response);
    last = now;
    if (Math.abs(s.x - to) < 0.5 && Math.abs(s.v) < 10) { s.x = to; s.v = 0; id = 0; onUpdate(to); onDone?.(); return; }
    onUpdate(s.x);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return { stop() { cancelAnimationFrame(id); id = 0; }, get v() { return s.v; }, get running() { return !!id; } };
}
// 端より先へ引くと、引くほど重くなる（ぴたっと止めず、これ以上ないことを伝える）
const rubberband = (over, dim, c = 0.55) => over * dim * c / (dim + c * Math.abs(over));
// 指を離したときの速さから、止まる位置までの距離を見積もる（スクロールの減速と同じ式）
const project = (v, rate = 0.998) => v / 1000 * rate / (1 - rate);
function velocityOf(hist) {   // 最後の 0.1 秒の指の動きから、速さ（px/秒）を出す。止めてから離したら 0
  const last = hist.at(-1);
  if (!last || performance.now() - last.t > 100) return 0;
  const first = hist.find(p => last.t - p.t <= 100);
  return last.t > first.t ? (last.y - first.y) / (last.t - first.t) * 1000 : 0;
}
const buzz = ms => {   // Android だけ震える（iPhone のブラウザは非対応）。まだ一度も触れていないページでは呼ばない
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate?.(ms); } catch {}
};
document.addEventListener('touchstart', () => {}, { passive: true });   // iPhone で、押した瞬間の :active を効かせる

document.documentElement.lang = 'ja';

// ---- 保存データ（カード番号などは扱わない） ----
// claude.ai で開いたときは、その人だけが読める保存先（data/users/<id>/）に置き、iPhoneとPCで同じ内容になる。
//   prefs … 登録カード・並び順・お気に入り・条件 / img-<カードID> … 券面に使う画像（1枚1件）
// ブラウザの localStorage は、すぐ表示するための控え。保存先を使えないとき（ログインしていない、
// ローカルで確認しているとき）は、ここだけに保存する。
const KEY = 'card-navi-v1';
const state = Object.assign({ owned: [], favs: [], custom: [], images: {}, opts: {} }, loadLocal());
function loadLocal() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }
function save() { saveLocal(); queuePrefs(); }   // 画像以外を変えたときに呼ぶ

let remote = null;        // { prefs, col }：保存先につながったら入る
let sync = 'local';       // local（保存先なし）/ loading / ok / stale（応答なし）/ off（使えない）/ error（書き込み失敗）
const SYNC_TEXT = {
  off: '登録したカードは、このブラウザの中だけに保存されます（claude.aiの保存先を使えないため）。',
  stale: '保存先に接続できていません。表示が古いかもしれません。',
  error: '保存先に書き込めませんでした。次に操作したときに、もう一度保存します。',
};
function renderSync() { const el = $('syncNote'); el.textContent = SYNC_TEXT[sync] || ''; el.hidden = !SYNC_TEXT[sync]; }

async function tryTwice(fn) {   // 一時的な不調（unavailable）のときだけ、少し待って1回やり直す
  try { return await fn(); } catch (e) {
    if (e?.code !== 'unavailable') throw e;
    await new Promise(r => setTimeout(r, 400 + Math.random() * 800));
    return fn();
  }
}
function syncFailed(e) {
  // リンクで開いた別の人など、保存先に書けない人（invalid_argument）は、このブラウザだけに保存する
  if (e?.code === 'invalid_argument' || e?.code === 'revoked') { remote = null; dirty = false; sync = 'off'; renderSync(); return; }
  sync = 'error';
  if (e?.code === 'quota_exceeded') SYNC_TEXT.error = '保存先の容量がいっぱいです。カードの画像を外すと空きができます。';
  renderSync();
}

// 続けて操作したときは、止まってから0.5秒後に1回だけ書く。書き込み中の次の書き込みは、終わってから
let writeTimer = 0, writing = null, dirty = false;
const writeBusy = () => !!(writeTimer || writing || dirty);
function queuePrefs() {
  if (!remote) return;
  dirty = true;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(flushPrefs, 500);
}
function flushPrefs() {
  clearTimeout(writeTimer); writeTimer = 0;
  if (!remote || writing || !dirty) return;
  dirty = false;
  const body = JSON.parse(JSON.stringify({ owned: state.owned, favs: state.favs, custom: state.custom, opts: state.opts }));
  writing = tryTwice(() => remote.prefs.set(body))
    .then(() => { if (sync === 'error') { sync = 'ok'; renderSync(); } })
    .catch(syncFailed)
    .finally(() => { writing = null; if (dirty) flushPrefs(); });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPrefs(); });

// 画像は1枚ずつ別の件にする（1件256KBまで）
async function pushImage(id) {
  if (!remote) return true;
  try { await tryTwice(() => remote.col.doc('img-' + id).set({ src: state.images[id] })); return true; }
  catch (e) { syncFailed(e); return sync === 'off'; }   // 書けない人なら、このブラウザに残して続ける
}
function dropImage(id) {
  if (remote) tryTwice(() => remote.col.doc('img-' + id).delete()).catch(syncFailed);
}

// 保存先から届いた内容を画面に反映する。自分の書き込みが済む前は、登録内容を上書きしない
function applyRemote(snap) {
  let prefs = null;
  const images = {};
  for (const d of snap.docs) {
    const v = d.data() || {};
    if (d.id === 'prefs') prefs = v;
    else if (d.id.startsWith('img-') && typeof v.src === 'string') images[d.id.slice(4)] = v.src;
  }
  let changed = false;
  if (prefs && !writeBusy()) {
    const next = JSON.stringify({ owned: prefs.owned || [], favs: prefs.favs || [], custom: prefs.custom || [], opts: prefs.opts || {} });
    if (next !== JSON.stringify({ owned: state.owned, favs: state.favs, custom: state.custom, opts: state.opts })) {
      Object.assign(state, JSON.parse(next));
      changed = true;
    }
  }
  if (!snap.metadata.fromCache && JSON.stringify(images) !== JSON.stringify(state.images)) {
    state.images = images;
    changed = true;
  }
  return changed;
}
async function connect() {
  if (!window.claude?.use) return;   // ローカルで開いたときは localStorage だけ
  sync = 'loading';
  renderWallet();
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  const uid = user ? await user.id() : null;
  if (!db || !uid) { sync = 'off'; renderSync(); renderWallet(); return; }
  const col = db.collection('data/users/' + uid);
  remote = { col, prefs: col.doc('prefs') };
  const timer = setTimeout(() => { if (sync === 'loading') { sync = 'stale'; renderSync(); renderWallet(); } }, 10000);
  col.onSnapshot(snap => {
    const first = sync === 'loading' || sync === 'stale';
    if (!snap.metadata.fromCache) { clearTimeout(timer); if (sync !== 'error') sync = 'ok'; }
    const changed = applyRemote(snap);
    if (changed) saveLocal();
    renderSync();
    if ((changed || first) && !drag) { renderWallet(); renderShops(); }
  }, () => { clearTimeout(timer); remote = null; sync = 'off'; renderSync(); renderWallet(); });
}

const CUSTOM_COLORS = [['#5b6cff', '#27308f'], ['#ff6b8b', '#a3264a'], ['#22b8a0', '#0d5f55'], ['#f2a93b', '#a4610c'], ['#8d5bff', '#44249a'], ['#3a3d4a', '#0f1016']];
const allCards = () => CARDS.concat(state.custom.map(c => ({
  id: c.id, kind: 'card', custom: true, name: c.name, issuer: '自分で追加したカード',
  colors: CUSTOM_COLORS[c.color] || CUSTOM_COLORS[0], base: c.base, rules: [],
})));
const cardById = id => allCards().find(c => c.id === id);
const ownedCards = () => state.owned.map(cardById).filter(Boolean);
const storeById = id => STORES.find(s => s.id === id);
const catById = id => CATEGORIES.find(c => c.id === id);

// ---- 還元率の計算 ----
const optOf = (card, id) => (card.opts || []).find(o => o.id === id);
function optOn(card, id) {   // その人の条件。カードの画面で切り替えていなければ、データの初期値を使う
  const saved = state.opts[card.id];
  if (saved && id in saved) return saved[id];
  return !!optOf(card, id)?.on;
}
const baseOf = (card, day) => card.baseNext && day >= card.baseNext.from ? card.baseNext.rate : card.base;
// カードの右上に出す「ふだんの還元率」。その人の条件でどのお店でも上がる分（PayPayステップなど）を含める
function usualRate(card) {
  const d = clock(), day = isoDay(d);
  const anywhere = (card.rules || []).filter(r => r.where && !r.need && ruleLive(card, r, d, day)).map(r => r.rate);
  return pct(Math.max(baseOf(card, day), ...anywhere)) + '%' + (card.baseOff ? 'OFF' : '');
}
function ruleLive(card, r, d, day) {   // 期間・その人の条件・日付・時間帯をすべて満たしているか
  if (r.until && day > r.until) return false;
  if (r.if && ![].concat(r.if).every(id => optOn(card, id))) return false;
  if (r.days && !r.days.includes(d.getDate())) return false;
  if (r.hours && !(d.getHours() >= r.hours[0] && d.getHours() < r.hours[1])) return false;
  return true;
}
const ruleHits = (r, store) => r.where === 'all' || (r.where === 'offline' ? store.cat !== 'online' : (r.stores || []).includes(store.id));
function canUse(card, store) {
  if (card.only && !card.only.includes(store.id)) return false;
  if (card.kind === 'pay' && store.cat === 'online') return !!card.online?.includes(store.id);
  return true;
}
// その支払い手段が使えると、公式の加盟店一覧で確かめられているか
const accepted = (need, store) => !need || store.cat === 'online' || ACCEPT[need].includes(store.id);
const whenText = r => [r.days ? `毎月${r.days.join('日・')}日` : '', r.hours ? `${r.hours[0]}時〜${r.hours[1]}時` : ''].filter(Boolean).join(' ');
const rateText = o => o.label || pct(o.rate) + '%' + (o.off ? 'OFF' : '');

// そのお店でいま使える払い方を、還元率の高い順に並べる
function options(card, store) {
  if (!canUse(card, store)) return [];
  const d = clock(), day = isoDay(d);
  const out = [{ rate: baseOf(card, day), method: card.baseMethod || 'card', note: '', off: card.baseOff, need: card.need, sure: accepted(card.need, store) }];
  for (const r of card.rules || []) {
    if (!ruleHits(r, store) || !ruleLive(card, r, d, day)) continue;
    const need = r.need || card.need;
    out.push({ rate: r.rate, method: r.method, note: r.note || '', label: r.label, off: r.off, when: whenText(r), need, sure: accepted(need, store) });
  }
  return out.sort((a, b) => b.rate - a.rate);
}
// 登録したカードを順位づけする。best は「使えると確認できている中でいちばん高い払い方」、
// maybe は「そのお店で使えれば、もっと高くなる払い方」
function ranking(store) {
  const rows = ownedCards().map(card => {
    const opts = options(card, store);
    const best = opts.find(o => o.sure) || null;
    const seen = new Set();
    const maybe = opts.filter(o => !o.sure && (!best || o.rate > best.rate) && !seen.has(o.method) && seen.add(o.method));
    return { card, opts, best, maybe };
  });
  const score = r => r.best ? r.best.rate : -1;
  return rows.sort((a, b) => score(b) - score(a) || (b.maybe[0]?.rate ?? -1) - (a.maybe[0]?.rate ?? -1));
}

// ---- カードの見た目 ----
const faceOf = card => card.custom ? FACES.custom(card.colors[0], card.colors[1]) : FACES[card.id] || FACES.custom('#39508f', '#16234d');
let faceSeq = 0;
function faceSVG(f) {   // 同じ絵を何枚も描くので、グラデーションのIDに通し番号を付けて重ならないようにする
  const n = ++faceSeq;
  const art = f.art.replace(/(id="|url\(#)([\w-]+)/g, (m, a, id) => id.startsWith('chip') ? m : `${a}${id}_${n}`);
  return `<svg class="face" viewBox="0 0 320 202" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${art}</svg>`;
}
function cardHTML(card, tag = 'div', attrs = '') {
  const f = faceOf(card), img = state.images[card.id];
  return `<${tag} class="card ${f.d ? 'lt' : ''} ${img ? 'photo' : ''} ${card.custom || card.kind === 'pay' ? 'named' : ''}" style="--ink:${f.ink};${img ? `background-image:url(${img})` : ''}" ${attrs} aria-label="${esc(card.name)}">
    ${img ? '' : faceSVG(f)}<span class="nm">${esc(card.name)}</span><span class="rt">${usualRate(card)}</span></${tag}>`;
}
function swatch(card, w = 46) {
  const img = state.images[card.id];
  return `<span class="sw" style="width:${w}px;${img ? `background-image:url(${img})` : ''}">${img ? '' : faceSVG(faceOf(card))}</span>`;
}

// ---- カード一覧 ----
function renderWallet() {
  const cards = ownedCards();
  $('walletSub').textContent = cards.length > 1 ? `${cards.length}枚を登録中・長押しで並べ替え` : cards.length ? '1枚を登録中' : 'カード番号の入力はいりません';
  $('wallet').innerHTML = cards.length
    ? `<div class="stack">${cards.map(c => cardHTML(c, 'button', `data-card="${esc(c.id)}"`)).join('')}</div>`
    : sync === 'loading' ? '<div class="none">登録したカードを読み込んでいます…</div>'
    : `<div class="empty glass"><b>まずは手持ちのカードを登録</b>
       <p>持っているクレジットカードやスマホ決済を選ぶだけ。<br>カード番号や名前の入力はいりません。</p>
       <button class="pill solid" data-add>＋ カードを選ぶ</button></div>`;
  // 空のときは、一覧の中に「前のデータを引き継ぐ」を出すので、下のリンクは隠す
  $('wallet').querySelector('.empty')?.insertAdjacentHTML('beforeend', '<p class="wfoot"><button class="link" data-transfer>前のアプリのデータを引き継ぐ</button></p>');
  document.querySelector('#v-wallet > .wfoot').hidden = !cards.length;
}

// ---- カードの並べ替え：長押ししてから上下に動かす（Walletと同じ操作）。マウスはそのままドラッグ ----
let drag = null, clickBlockedUntil = 0;
const pointY = e => (e.touches ? e.touches[0] : e).clientY;
function dragStart(e) {
  if (e.type === 'mousedown' && e.button !== 0) return;
  const el = e.target.closest('.stack .card');
  if (!el) return;
  const cards = [...el.parentNode.children];
  if (cards.length < 2) return;
  dragStop(); settleStop();
  const y = pointY(e), from = cards.indexOf(el);
  drag = { el, cards, from, to: from, y0: y, y, s0: $('v-wallet').scrollTop, on: false, mouse: e.type === 'mousedown',
    step: cards[1].offsetTop - cards[0].offsetTop, hist: [] };
  if (!drag.mouse) drag.timer = setTimeout(dragOn, 280);
}
function dragOn() {
  if (!drag || drag.on) return;
  drag.on = true;
  buzz(12);   // 持ち上がったことを、Android では振動でも伝える
  drag.el.classList.add('lift');
  drag.el.parentNode.classList.add('sorting');
  dragApply();
  drag.raf = requestAnimationFrame(dragFrame);
}
function dragMove(e) {
  if (!drag) return;
  drag.y = pointY(e);
  if (!drag.on) {
    const moved = Math.abs(drag.y - drag.y0);
    if (drag.mouse) { if (moved > 5) dragOn(); }
    else if (moved > 8) dragStop();   // 長押しの前に指が動いたら、ふつうのスクロールとして扱う
    return;
  }
  if (e.cancelable) e.preventDefault();
  drag.hist.push({ y: drag.y, t: performance.now() });
  if (drag.hist.length > 10) drag.hist.shift();
  dragApply();
}
function dragApply() {   // 持ち上げたカードを指に合わせて動かし、通り過ぎたカードを1枚分ずらす
  const dy = drag.y - drag.y0 + $('v-wallet').scrollTop - drag.s0;
  drag.to = Math.max(0, Math.min(drag.cards.length - 1, Math.round(drag.from + dy / drag.step)));
  drag.cards.forEach((c, i) => {
    if (c === drag.el) { c.style.transform = `translateY(${dy}px) scale(1.03)`; return; }
    const shift = i > drag.from && i <= drag.to ? -drag.step : i < drag.from && i >= drag.to ? drag.step : 0;
    c.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}
function dragFrame() {   // 指が画面の上下の端に近いあいだ、一覧を自動で送る
  if (!drag || !drag.on) return;
  const view = $('v-wallet'), before = view.scrollTop;
  if (drag.y < 110) view.scrollTop -= 9; else if (drag.y > innerHeight - 150) view.scrollTop += 9;
  if (view.scrollTop !== before) dragApply();
  drag.raf = requestAnimationFrame(dragFrame);
}
function dragEnd() {
  if (!drag) return;
  const d = drag;
  dragStop();
  if (!d.on) return;
  clickBlockedUntil = Date.now() + 400;   // 並べ替えの直後は、カードを開く操作として扱わない
  if (d.to !== d.from) {
    const order = d.cards.map(c => c.dataset.card);
    order.splice(d.to, 0, order.splice(d.from, 1)[0]);
    state.owned = order.concat(state.owned.filter(id => !order.includes(id)));
    save();
  }
  // 離した瞬間の見た目の位置を覚えてから並べ直し、そこから新しい場所へばねで収める
  const was = new Map(d.cards.map(c => [c.dataset.card, c.getBoundingClientRect().top]));
  const v = velocityOf(d.hist), liftId = d.el.dataset.card;
  renderWallet();
  buzz(8);
  if (reduceMotion.matches) return;
  for (const el of document.querySelectorAll('.stack .card')) {
    const id = el.dataset.card, dy = (was.get(id) ?? 0) - el.getBoundingClientRect().top;
    const lifted = id === liftId;
    if (!lifted && Math.abs(dy) < 1) continue;
    // 持ち上げていたカードは、指の速さを引き継いで収まり、少しずつ元の大きさ（1.03 → 1）に戻る
    const cur = { y: dy, s: lifted ? 1030 : 1000 };
    const paint = () => { el.style.transform = `translateY(${cur.y}px) scale(${cur.s / 1000})`; };
    let left = lifted ? 2 : 1;
    const end = () => { if (--left) return; el.style.transform = ''; el.style.transition = ''; el.classList.remove('lift'); };
    el.style.transition = 'box-shadow .3s ease';   // 位置は毎フレーム JS で決めるので、CSS の補間は切る
    if (lifted) {
      el.classList.add('lift');
      settling.push(spring({ from: 1030, to: 1000, response: 0.3, onUpdate: s => { cur.s = s; paint(); }, onDone: end }));
    }
    paint();
    settling.push(spring({ from: dy, to: 0, velocity: lifted ? v : 0, damping: lifted ? 0.85 : 1, response: 0.32,
      onUpdate: y => { cur.y = y; paint(); }, onDone: end }));
  }
}
let settling = [];
function settleStop() {
  settling.forEach(s => s.stop()); settling = [];
  document.querySelectorAll('.stack .card').forEach(el => { el.style.transform = ''; el.style.transition = ''; el.classList.remove('lift'); });
}
function dragStop() {
  if (!drag) return;
  clearTimeout(drag.timer);
  cancelAnimationFrame(drag.raf);
  drag.cards.forEach(c => { c.style.transform = ''; });
  drag.el.classList.remove('lift');
  drag.el.parentNode.classList.remove('sorting');
  drag = null;
}

// ---- お店検索 ----
let cat = 'all', editFavs = false;
const kana = s => s.toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s\-‐－・]/g, '');
function storeRow(s, i, n) {
  const fav = state.favs.includes(s.id);
  const top = ranking(s).find(r => r.best)?.best;
  const c = catById(s.cat);
  if (editFavs && n) {
    return `<div class="row"><span class="ico">${c.icon}</span><span class="t"><b>${esc(s.name)}</b></span>
      <button class="mv" data-mv="-1" data-id="${s.id}" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button>
      <button class="mv" data-mv="1" data-id="${s.id}" ${i === n - 1 ? 'disabled' : ''} aria-label="下へ">▼</button>
      <button class="star on" data-fav="${s.id}" aria-label="お気に入りから外す">★</button></div>`;
  }
  return `<div class="row" data-store="${s.id}" role="button" tabindex="0"><span class="ico">${c.icon}</span>
    <span class="t"><b>${esc(s.name)}</b><span>${c.name}</span></span>
    ${top ? `<span class="best">${rateText(top)}</span>` : ''}
    <button class="star ${fav ? 'on' : ''}" data-fav="${s.id}" aria-label="${fav ? 'お気に入りから外す' : 'お気に入りに追加'}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button></div>`;
}
function renderShops() {
  $('shopSub').textContent = `${jpDate(DATA_UPDATED)}時点のデータ（${ago(DATA_UPDATED)}）`;
  $('cats').innerHTML = [{ id: 'all', name: 'すべて', icon: '' }].concat(CATEGORIES)
    .map(c => `<button class="chipb ${cat === c.id ? 'on' : ''}" data-cat="${c.id}">${c.icon} ${c.name}</button>`).join('');
  const q = kana($('q').value.trim());
  const favs = state.favs.map(storeById).filter(Boolean);
  if (!favs.length) editFavs = false;
  let html = '';
  if (!q && cat === 'all' && favs.length) {
    html += `<div class="sec"><span>★ お気に入り</span><button data-edit>${editFavs ? '完了' : '並べ替え'}</button></div>
      <div class="list glass">${favs.map((s, i) => storeRow(s, i, favs.length)).join('')}</div>`;
  }
  const found = STORES.filter(s => (cat === 'all' || s.cat === cat) && (!q || kana(s.name + s.k).includes(q)));
  if (!editFavs || q || cat !== 'all') {
    html += `<div class="sec"><span>${q ? '検索結果' : cat === 'all' ? 'すべてのお店' : catById(cat).name}</span></div>`;
    html += found.length ? `<div class="list glass">${found.map(s => storeRow(s)).join('')}</div>`
      : `<div class="none">「${esc($('q').value.trim())}」は見つかりませんでした</div>`;
  }
  $('shops').innerHTML = html;
  $('foot').textContent = `還元率は${jpDate(DATA_UPDATED)}に各社の公式サイトで確認した内容です。改定やキャンペーン、利用条件によって変わるため、正確な内容は各社の公式サイトでご確認ください。個人が作った非公式のアプリです。カードの絵はイメージで、カード会社やお店などの各社とは関係ありません。`;
}

// ---- シート ----
// 位置 sheetY は、開いた位置が 0、閉じた位置がシートの高さ。ばねで動かすので、動いている途中でも
// つかめるし、開く途中で閉じても、閉じる途中で開き直しても、その場の位置と速さから向きを変える
let lastFocus = null, sheetY = null, sheetAnim = null;
const sheet = $('sheet'), scrim = $('scrim');
const isOpen = () => document.body.classList.contains('open');
function placeSheet(y) {
  sheetY = y;
  sheet.style.transform = `translate(-50%, ${y}px)`;
  scrim.style.opacity = Math.max(0, Math.min(1, 1 - y / sheet.offsetHeight));
}
function sheetTo(open, velocity = 0) {
  sheetAnim?.stop();
  const closed = sheet.offsetHeight;
  const done = () => { sheetAnim = null; if (!open) sheet.classList.remove('shown'); };
  if (reduceMotion.matches) {   // 動きを減らす設定：すべらせず、その場で薄く出し入れする
    placeSheet(0);
    const from = Number(sheet.style.opacity || (open ? 0 : 1)) * 100;
    sheetAnim = spring({ from, to: open ? 100 : 0, response: 0.25,
      onUpdate: v => { sheet.style.opacity = v / 100; scrim.style.opacity = v / 100; }, onDone: done });
    return;
  }
  sheet.style.opacity = '';
  if (sheetY == null || !sheet.classList.contains('shown')) placeSheet(closed);
  // 指で投げて戻したときだけ少し弾ませる（勢いのない開け閉めは行き過ぎない）
  sheetAnim = spring({ from: sheetY, to: open ? 0 : closed, velocity, damping: open && velocity < -300 ? 0.8 : 1,
    response: open ? 0.36 : 0.3, onUpdate: placeSheet, onDone: done });
}
function openSheet(title, body, act = '', keepScroll = false) {
  const wasOpen = isOpen();
  if (!wasOpen) lastFocus = document.activeElement;
  const top = keepScroll ? $('sheetBody').scrollTop : 0;
  $('sheetTitle').textContent = title;
  $('sheetAct').innerHTML = act;
  $('sheetBody').innerHTML = body;
  $('sheetBody').scrollTop = top;
  if (wasOpen) return;
  document.body.classList.add('open');
  const v = sheetAnim?.v || 0;   // 閉じる途中なら、その速さを引き継いで戻る
  sheet.classList.add('shown');
  sheetTo(true, v);
}
function closeSheet(velocity) {
  if (!isOpen()) return;
  document.body.classList.remove('open');
  sheetTo(false, typeof velocity === 'number' ? velocity : sheetAnim?.v || 0);
  lastFocus?.focus?.();
  renderWallet(); renderShops();
}

// 下へ引いて閉じる。つまみと見出しはいつでも、中身はいちばん上までスクロールしてあるときだけ
let sd = null;
function sheetGrab(y, target) {
  if (!isOpen() || target.closest('input, textarea, select, a')) return;
  const inBody = !!target.closest('#sheetBody');
  if (inBody && $('sheetBody').scrollTop > 0) return;
  sd = { y0: y, inBody, on: false, hist: [{ y, t: performance.now() }] };
  if (sheetAnim?.running && !reduceMotion.matches) { sheetAnim.stop(); sd.on = true; sd.start = sheetY; }   // 動いている途中でつかんだ
}
function sheetDrag(y, e) {
  if (!sd) return;
  if (!sd.on) {
    const dy = y - sd.y0;
    if (Math.abs(dy) < 10) return;   // 10px 動くまでは、スクロールかどうか決めない
    if (sd.inBody && (dy < 0 || $('sheetBody').scrollTop > 0)) { sd = null; return; }
    if (reduceMotion.matches) { sd = null; return; }
    sd.on = true; sd.y0 = y; sd.start = sheetY || 0;
  }
  if (e.cancelable) e.preventDefault();
  sd.hist.push({ y, t: performance.now() });
  if (sd.hist.length > 10) sd.hist.shift();
  const raw = sd.start + y - sd.y0;
  placeSheet(raw < 0 ? rubberband(raw, 56) : raw);   // 上へは、はみ出させた 64px の中で重くなる
}
function sheetRelease() {
  if (!sd) return;
  const d = sd; sd = null;
  if (!d.on) return;
  clickBlockedUntil = Date.now() + 300;
  const v = velocityOf(d.hist);
  // 離した速さで、止まる位置を見積もる。半分より下まで行くなら閉じる
  if (sheetY + project(v) > sheet.offsetHeight * 0.5) closeSheet(v); else sheetTo(true, v);
}
sheet.addEventListener('touchstart', e => { if (e.touches.length === 1) sheetGrab(e.touches[0].clientY, e.target); else sd = null; }, { passive: true });
sheet.addEventListener('touchmove', e => sheetDrag(e.touches[0].clientY, e), { passive: false });
sheet.addEventListener('touchend', sheetRelease);
sheet.addEventListener('touchcancel', sheetRelease);
sheet.addEventListener('mousedown', e => { if (e.button === 0 && e.target.closest('.grab, .bar') && !e.target.closest('button')) sheetGrab(e.clientY, e.target); });
document.addEventListener('mousemove', e => { if (sd) sheetDrag(e.clientY, e); });
document.addEventListener('mouseup', sheetRelease);

// ---- 下に出る知らせ ----
let toastTimer = 0, undoFn = null;
function toast(msg, undo) {
  $('toastMsg').textContent = msg;
  undoFn = undo || null;
  document.querySelector('[data-undo]').hidden = !undo;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 6000 : 3000);
}
function hideToast() { $('toast').classList.remove('on'); undoFn = null; }
const tag = (text, cond) => `<span class="m ${cond ? 'c' : ''}">${esc(text)}</span>`;

// お店を選んだときの結果
function showStore(id) {
  const s = storeById(id);
  const rows = ranking(s);
  if (!rows.length) {
    return openSheet(s.name, `<div class="empty"><b>カードがまだありません</b><p>手持ちのカードを登録すると、ここに還元率の高い順で並びます。</p>
      <button class="pill solid" data-add>＋ カードを選ぶ</button></div>`);
  }
  const ranked = rows.filter(r => r.best), unsure = rows.filter(r => !r.best && r.opts.length), unusable = rows.filter(r => !r.opts.length);
  let html = `<p class="asof">${jpDate(DATA_UPDATED)}時点の還元率（${ago(DATA_UPDATED)}に各社の公式サイトで確認）</p>`;
  if (ranked.length) {
    const { card, best: o } = ranked[0];
    html += `<div class="hero"><div class="lab">ここで使う1枚</div><div class="main">${cardHTML(card)}
      <div class="nm2">${esc(card.name)}<small>${METHODS[o.method]}${o.when ? `（${o.when}）` : ''}</small></div>
      <div class="big ${o.label ? 'txt' : ''}">${o.label ? esc(o.label) : `${pct(o.rate)}<span>%${o.off ? 'OFF' : ''}</span>`}</div></div>${o.note ? `<div class="note">${esc(o.note)}</div>` : ''}</div>`;
    html += `<div class="list glass">${ranked.map(({ card, opts, best, maybe }, i) => {
      const more = maybe.map(o => `${ACCEPT_NAMES[o.need]}が使えるお店なら${rateText(o)}`);
      const seen = new Set([best.method]);
      for (const o of opts) if (o.sure && !seen.has(o.method)) { seen.add(o.method); more.push(`${METHODS[o.method]}は${rateText(o)}`); }
      const note = [best.note, ...more].filter(Boolean).join(' ／ ');
      return `<div class="rk"><span class="no">${i + 1}</span>${swatch(card)}<span class="t"><b>${esc(card.name)}</b>
        <div class="tags">${tag(METHODS[best.method])}${best.when ? tag(best.when, true) : ''}</div>${note ? `<div class="note">${esc(note)}</div>` : ''}</span>
        <span class="pc">${rateText(best)}</span></div>`;
    }).join('')}</div>`;
  }
  if (unsure.length) {
    html += `<div class="sec"><span>使えるかはお店で確認</span></div><div class="list glass">${unsure.map(({ card, opts }) => {
      const o = opts[0];
      return `<div class="rk"><span class="no">?</span>${swatch(card)}<span class="t"><b>${esc(card.name)}</b>
        <div class="tags">${tag(METHODS[o.method])}${o.when ? tag(o.when, true) : ''}</div>
        <div class="note">${ACCEPT_NAMES[o.need]}の公式の加盟店一覧で、このお店を確認できませんでした${o.note ? ' ／ ' + esc(o.note) : ''}</div></span>
        <span class="pc">${rateText(o)}</span></div>`;
    }).join('')}</div>`;
  }
  if (unusable.length) {
    html += `<div class="sec"><span>このお店では対象外</span></div><div class="list glass">${unusable.map(({ card }) =>
      `<div class="rk off"><span class="no">–</span>${swatch(card)}<span class="t"><b>${esc(card.name)}</b></span></div>`).join('')}</div>`;
  }
  html += `<p class="foot">日付や時間帯で変わる特典は、いまの時刻で計算しています。改定やキャンペーンで変わるため、正確な内容は各社の公式サイトでご確認ください。</p>`;
  const fav = state.favs.includes(id);
  openSheet(s.name, html, `<button class="star ${fav ? 'on' : ''}" data-fav="${id}" data-in-sheet aria-label="お気に入り" aria-pressed="${fav}">${fav ? '★' : '☆'}</button>`);
}

// カードを選ぶ画面
let pickQuery = '';
function pickerRows() {
  const q = pickQuery.trim().toLowerCase();
  const row = c => `<button class="row pick ${state.owned.includes(c.id) ? 'on' : ''}" data-pick="${esc(c.id)}" aria-pressed="${state.owned.includes(c.id)}">
    ${swatch(c, 52)}<span class="t"><b>${esc(c.name)}</b><span>${usualRate(c)}・${esc(c.issuer)}</span></span><span class="tick">✓</span></button>`;
  const cards = allCards().filter(c => !q || (c.name + c.issuer).toLowerCase().includes(q));
  const group = (title, list) => list.length ? `<div class="sec"><span>${title}</span></div><div class="list glass">${list.map(row).join('')}</div>` : '';
  return group('クレジットカード', cards.filter(c => c.kind === 'card' && !c.custom)) +
    group('スマホ決済', cards.filter(c => c.kind === 'pay')) +
    group('自分で追加したカード', cards.filter(c => c.custom)) ||
    `<div class="none">「${esc(pickQuery.trim())}」は見つかりませんでした</div>`;
}
function showPicker() {
  pickQuery = '';
  openSheet('カードを選ぶ',
    `<input class="inp" id="pickQ" type="search" placeholder="カードの名前で探す" autocomplete="off" aria-label="カードの名前で探す">
     <div id="pickList">${pickerRows()}</div>
     <div class="acts"><button class="pill glass" data-custom>＋ 一覧にないカードを追加</button></div>`,
    `<button class="pill sm solid" data-close>完了</button>`);
}

function showCustomForm() {
  openSheet('カードを追加', `<div class="form">
    <label for="cName">カードの名前</label><input id="cName" type="text" maxlength="24" placeholder="例：○○カード">
    <label for="cRate">基本の還元率（%）</label><input id="cRate" type="number" inputmode="decimal" min="0" max="30" step="0.1" placeholder="例：1.0">
    <label>カードの色</label><div class="cols" id="cCols">${CUSTOM_COLORS.map((c, i) =>
      `<button class="${i ? '' : 'on'}" data-col="${i}" style="--c1:${c[0]};--c2:${c[1]}" aria-label="色${i + 1}"></button>`).join('')}</div>
    <p class="err" id="cErr" role="alert"></p>
    <div class="acts"><button class="pill solid" data-custom-save>追加する</button><button class="pill glass" data-picker>戻る</button></div></div>`);
}

// カードを開いた画面。還元率は、お店のカテゴリごとに1店ずつ行を分けて並べる
function showCard(id, keepScroll) {
  const c = cardById(id);
  if (!c) return;
  const day = isoDay(clock());
  const live = (c.rules || []).filter(r => !(r.until && day > r.until));
  const tags = r => tag(METHODS[r.method]) + [].concat(r.if || []).map(k => tag(optOf(c, k).short, true)).join('') +
    (whenText(r) ? tag(whenText(r), true) : '') + (r.until ? tag(`${jpDate(r.until)}まで`, true) : '');
  const line = (name, r, note) => `<div class="ln"><div class="l">${name ? `<b>${esc(name)}</b>` : ''}<div class="tags">${tags(r)}</div>${note ? `<div class="note">${esc(note)}</div>` : ''}</div><span class="pc">${rateText(r)}</span></div>`;

  let html = cardHTML(c);
  if (c.checked) html += `<p class="asof" style="margin-top:12px">${jpDate(c.checked)}時点の内容・${ago(c.checked)}に公式サイトで確認${c.src ? `　<a href="${esc(c.src)}" target="_blank" rel="noopener">公式サイト</a>` : ''}</p>`;
  if (c.opts) {
    html += `<div class="sec"><span>あなたの条件</span></div><div class="list glass">${c.opts.map(o =>
      `<button class="tg" role="switch" aria-checked="${optOn(c, o.id)}" data-opt="${esc(c.id)}:${o.id}"><span>${esc(o.label)}</span><i></i></button>`).join('')}</div>
      <p class="fn">オンにした条件で、お店ごとの順位を計算します。</p>`;
  }

  const anywhere = live.filter(r => r.where).sort((a, b) => b.rate - a.rate);
  const baseRow = { rate: baseOf(c, day), method: c.baseMethod || 'card', off: c.baseOff };
  html += `<div class="sec"><span>どのお店でも</span></div><div class="list glass"><div class="st">${line('基本の還元率', baseRow,
    c.baseNext && day < c.baseNext.from ? `${jpDate(c.baseNext.from)}の利用分から${pct(c.baseNext.rate)}%` : '')}</div>${anywhere.map(r =>
    `<div class="st">${line(r.need ? `${ACCEPT_NAMES[r.need]}が使えるお店` : '条件を満たしたとき', r, r.note)}</div>`).join('')}</div>`;

  for (const cat of CATEGORIES) {
    const stores = STORES.filter(s => s.cat === cat.id)
      .map(s => ({ s, rs: live.filter(r => r.stores?.includes(s.id)).sort((a, b) => b.rate - a.rate) })).filter(x => x.rs.length);
    if (!stores.length) continue;
    // 2店以上に共通する注意書きは、まとめてカテゴリの下に出す
    const uses = {};
    for (const { rs } of stores) for (const n of new Set(rs.map(r => r.note).filter(Boolean))) uses[n] = (uses[n] || 0) + 1;
    const shared = Object.keys(uses).filter(n => uses[n] >= 2);
    html += `<div class="sec"><span>${cat.icon} ${cat.name}</span></div><div class="list glass">${stores.map(({ s, rs }) =>
      `<div class="st">${rs.map((r, i) => line(i ? '' : s.name, r, shared.includes(r.note) ? '' : r.note)).join('')}</div>`).join('')}</div>` +
      (shared.length ? `<p class="fn">${shared.map(n => '※ ' + esc(n)).join('<br>')}</p>` : '');
  }

  if (c.checked) {
    html += `<div class="sec"><span>このデータについて</span></div>
      <p class="fn">確認日：${jpDate(c.checked)}${c.src ? `　<a href="${esc(c.src)}" target="_blank" rel="noopener">公式サイトで見る</a>` : ''}${c.memo ? `<br>${esc(c.memo)}` : ''}</p>`;
  }
  html += `<div class="sec"><span>カードの見た目</span></div>
    <div class="acts" style="margin-top:0">
      <label class="pill sm glass" style="cursor:pointer">画像を選ぶ<input type="file" accept="image/*" data-img="${esc(id)}" hidden></label>
      ${state.images[id] ? `<button class="pill sm glass" data-img-clear="${esc(id)}">画像を外す</button>` : ''}
    </div>
    <p class="fn">券面はイラストです。手持ちのカードの写真を表面として使うこともできます（画像はこの端末の中だけに保存。カード番号が写らないものをおすすめします）。</p>
    <p class="err" id="imgErr" role="alert"></p>
    <div class="acts"><button class="pill glass danger" data-remove="${esc(id)}">${c.custom ? 'このカードを削除' : 'カード一覧から外す'}</button></div>`;
  openSheet(c.name, html, '', keepScroll);
}

// 選んだ画像をカードの比率に切り抜いて小さくし、保存できる大きさ（1件180KB以下）にする
function setImage(id, file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = async () => {
    let data = '';
    for (const [W, q] of [[640, .82], [640, .65], [480, .7], [400, .6]]) {
      const H = Math.round(W / 1.586), cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const scale = Math.max(W / img.width, H / img.height);
      const w = img.width * scale, h = img.height * scale;
      cv.getContext('2d').drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      data = cv.toDataURL('image/jpeg', q);
      if (data.length < 180000) break;
    }
    URL.revokeObjectURL(url);
    state.images[id] = data;
    saveLocal();
    showCard(id, true);
    if (!(await pushImage(id))) {
      delete state.images[id]; saveLocal(); showCard(id, true);
      $('imgErr').textContent = 'この画像は保存できませんでした。別の画像をお試しください。';
    }
  };
  img.onerror = () => { URL.revokeObjectURL(url); $('imgErr').textContent = 'この画像は読み込めませんでした。別の画像をお試しください。'; };
  img.src = url;
}

function toggleFav(id) {
  const i = state.favs.indexOf(id);
  if (i < 0) state.favs.push(id); else state.favs.splice(i, 1);
  save();
}
function setTab(tab) {
  $('tabs').dataset.tab = tab;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('v-wallet').classList.toggle('on', tab === 'wallet');
  $('v-shops').classList.toggle('on', tab === 'shops');
  if (tab === 'shops') renderShops();   // 時間帯で変わる還元率を、開いたときの時刻に合わせる
}

// ---- 操作 ----
document.addEventListener('click', e => {
  const t = e.target.closest('button, [data-store], label');
  if (!t) return;
  const d = t.dataset;
  if ('undo' in d) { const f = undoFn; hideToast(); return f?.(); }
  if (d.tab) return setTab(d.tab);
  if (t.id === 'addBtn' || 'add' in d || 'picker' in d) return showPicker();
  if (t.id === 'closeBtn' || 'close' in d) return closeSheet();
  if ('transfer' in d) return showTransfer();
  if ('reinstall' in d) return showReinstall();
  if ('noticeClose' in d) { noticeClosed = true; return measureGap(); }
  if ('copyCode' in d) return copyCode();
  if ('pasteCode' in d) return pasteCode();
  if ('loadCode' in d) return loadCode(t);
  if (d.fav) {
    toggleFav(d.fav);
    return 'inSheet' in d ? showStore(d.fav) : renderShops();
  }
  if (d.mv) {
    const i = state.favs.indexOf(d.id), j = i + Number(d.mv);
    if (j >= 0 && j < state.favs.length) { [state.favs[i], state.favs[j]] = [state.favs[j], state.favs[i]]; save(); renderShops(); }
    return;
  }
  if ('edit' in d) { editFavs = !editFavs; return renderShops(); }
  if (d.cat) { cat = d.cat; editFavs = false; return renderShops(); }
  if (d.store) return showStore(d.store);
  if (d.card) { if (Date.now() > clickBlockedUntil) showCard(d.card); return; }
  if (d.opt) {   // その場で切り替える（スイッチが動いて見えるよう、シートは描き直さない）
    const [cardId, optId] = d.opt.split(':');
    const on = t.getAttribute('aria-checked') !== 'true';
    (state.opts[cardId] ||= {})[optId] = on;
    save();
    t.setAttribute('aria-checked', on);
    const rt = $('sheetBody').querySelector('.card .rt');
    if (rt) rt.textContent = usualRate(cardById(cardId));
    return;
  }
  if (d.pick) {
    const i = state.owned.indexOf(d.pick);
    if (i < 0) state.owned.push(d.pick); else state.owned.splice(i, 1);
    save();
    const on = i < 0;
    t.classList.toggle('on', on); t.setAttribute('aria-pressed', on);
    return;
  }
  if ('custom' in d) return showCustomForm();
  if (d.col) { document.querySelectorAll('#cCols button').forEach(b => b.classList.toggle('on', b === t)); return; }
  if ('customSave' in d) {
    const name = $('cName').value.trim(), rate = parseFloat($('cRate').value);
    if (!name) { $('cErr').textContent = 'カードの名前を入力してください。'; return $('cName').focus(); }
    if (!(rate >= 0 && rate <= 30)) { $('cErr').textContent = '還元率は0〜30の数字で入力してください。'; return $('cRate').focus(); }
    const id = 'custom-' + Date.now();
    state.custom.push({ id, name, base: rate, color: Number(document.querySelector('#cCols .on').dataset.col) });
    state.owned.push(id); save();
    return showPicker();
  }
  if (d.imgClear) { delete state.images[d.imgClear]; saveLocal(); dropImage(d.imgClear); return showCard(d.imgClear, true); }
  if (d.remove) {   // 確認は出さずにすぐ外し、しばらく「元に戻す」を出す
    const id = d.remove, c = cardById(id);
    const snap = { at: state.owned.indexOf(id), custom: state.custom.find(x => x.id === id), opt: state.opts[id], img: state.images[id] };
    state.owned = state.owned.filter(x => x !== id);
    state.custom = state.custom.filter(x => x.id !== id);
    if (snap.img) { delete state.images[id]; dropImage(id); }
    delete state.opts[id];
    save(); closeSheet();
    return toast(`${c.name}を外しました`, () => {
      if (!state.owned.includes(id)) state.owned.splice(Math.max(0, Math.min(snap.at, state.owned.length)), 0, id);
      if (snap.custom && !state.custom.some(x => x.id === id)) state.custom.push(snap.custom);
      if (snap.opt) state.opts[id] = snap.opt;
      if (snap.img) { state.images[id] = snap.img; saveLocal(); pushImage(id); }
      save(); renderWallet(); renderShops();
    });
  }
});
document.addEventListener('change', e => {
  const id = e.target.dataset?.img;
  if (id && e.target.files[0]) setImage(id, e.target.files[0]);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') renderShops();
  if (e.target.id === 'pickQ') { pickQuery = e.target.value; $('pickList').innerHTML = pickerRows(); }
  if (e.target.id === 'codeIn') {   // 貼り直したら、置き換えの確認をやり直す
    const b = document.querySelector('[data-load-code]');
    b.dataset.loadCode = ''; b.textContent = '読み込む';
    $('loadMsg').textContent = '';
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.body.classList.contains('open')) closeSheet();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-store]')) { e.preventDefault(); showStore(e.target.dataset.store); }
});
$('scrim').addEventListener('click', closeSheet);
// 並べ替え。指の動きは押し始めたカードに届き続けるので、タッチはカード一覧の中だけで受ける
const wallet = $('wallet');
wallet.addEventListener('touchstart', dragStart, { passive: true });
wallet.addEventListener('touchmove', dragMove, { passive: false });
wallet.addEventListener('touchend', dragEnd);
wallet.addEventListener('touchcancel', dragEnd);
wallet.addEventListener('mousedown', dragStart);
wallet.addEventListener('contextmenu', e => { if (e.target.closest('.stack')) e.preventDefault(); });
document.addEventListener('mousemove', dragMove);
document.addEventListener('mouseup', dragEnd);
wallet.addEventListener('keydown', e => {   // キーボードでは Alt＋上下キーで並べ替える
  const el = e.target.closest('.stack .card');
  if (!el || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const i = state.owned.indexOf(el.dataset.card), j = i + (e.key === 'ArrowUp' ? -1 : 1);
  if (i < 0 || j < 0 || j >= state.owned.length) return;
  e.preventDefault();
  [state.owned[i], state.owned[j]] = [state.owned[j], state.owned[i]];
  save(); renderWallet();
  document.querySelector(`.stack [data-card="${CSS.escape(el.dataset.card)}"]`)?.focus();
});

// ---- iOS 26 の不具合：以前の設定で追加したホーム画面アプリでは、下に描けない帯ができる ----
// ステータスバーを透過（black-translucent）にして追加したアプリは、ステータスバーの裏から描くのに、
// 表示域がステータスバーの分だけ短い（440×956の画面で innerHeight 894）。下の帯はアプリの外で、何を置いても映らない。
// 今は黒い帯のステータスバーにしてあるが、この設定はホーム画面に追加したときに決まるので、追加し直すまで直らない。
// 帯があるときは、帯がホームバーを覆うぶんタブを下げ（--vgap）、追加し直しを案内する。
let vgap = 0, noticeClosed = false;
function measureGap() {
  const top = parseFloat(getComputedStyle($('saProbe')).paddingTop) || 0;
  const portrait = innerHeight >= innerWidth;
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const gap = Math.round(screenH - innerHeight);
  const homeApp = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  document.documentElement.classList.toggle('home-app', homeApp);
  // Android などのホーム画面アプリで、上下のバーをブラウザが塗っている（ページが裏まで届かない）とき
  const bottom = parseFloat(getComputedStyle($('saProbe')).paddingBottom) || 0;
  document.documentElement.classList.toggle('bars-themed',
    homeApp && navigator.standalone !== true && bottom === 0 && matchMedia('(pointer: coarse)').matches);
  vgap = homeApp && navigator.standalone === true && top > 0 && gap >= 20 && gap <= 100 ? gap : 0;
  document.documentElement.style.setProperty('--vgap', vgap + 'px');
  $('notice').hidden = !vgap || noticeClosed;
}
measureGap();
setTimeout(measureGap, 600);   // 開いた直後は、iOSが高さを後から変えることがある
addEventListener('resize', measureGap);
addEventListener('pageshow', measureGap);
document.addEventListener('visibilitychange', () => { if (!document.hidden) measureGap(); });

function showReinstall() {
  const addr = location.host + location.pathname.replace(/index\.html$/, '');
  openSheet('追加し直す手順', `<p class="lead">以前の設定のまま追加したホーム画面アプリは、iOS 26 では画面の下に何も表示できません。アプリの中からは直せないため、ホーム画面に追加し直してください。</p>
    <ol class="steps">
      <li>下の<b>「引き継ぎコードをコピー」</b>を押す。念のため、メモ帳にも貼り付けておくと安心です。</li>
      <li>ホーム画面のカードナビのアイコンを長押しして、削除する。</li>
      <li>Safariで <b>${esc(addr)}</b> を開き、共有メニューから「ホーム画面に追加」を選ぶ。</li>
      <li>新しいアイコンから開き、カード一覧の<b>「前のアプリのデータを引き継ぐ」</b>で、コードを貼り付けて読み込む。</li>
    </ol>${exportHTML()}`);
}

// ---- データの引き継ぎ ----
// ホーム画面のアプリは、それぞれ別の保存場所を持つ。追加し直すと空になるので、登録内容を1つのコードにして移す。
const CODE_HEAD = 'CARDNAVI1:';
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function exportCode() {
  const { owned, favs, custom, images, opts } = state;
  const bytes = new TextEncoder().encode(JSON.stringify({ owned, favs, custom, images, opts }));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return CODE_HEAD + btoa(bin);
}
// 貼り付けられた文字は信用しない。形を確かめ、知っているカード・お店・画像の形式だけを取り込む
function parseCode(text) {
  const s = String(text).replace(/\s+/g, '');
  if (!s.startsWith(CODE_HEAD)) return null;
  let data;
  try {
    const bin = atob(s.slice(CODE_HEAD.length));
    data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
  } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const list = v => Array.isArray(v) ? v : [];
  const dict = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const custom = list(data.custom)
    .filter(c => c && typeof c.id === 'string' && /^custom-\d+$/.test(c.id) && typeof c.name === 'string' && c.name.trim())
    .map(c => ({ id: c.id, name: c.name.trim().slice(0, 24), base: Math.min(30, Math.max(0, Number(c.base) || 0)),
      color: Number.isInteger(c.color) && CUSTOM_COLORS[c.color] ? c.color : 0 }));
  const cardIds = new Set(CARDS.map(c => c.id).concat(custom.map(c => c.id)));
  const storeIds = new Set(STORES.map(s => s.id));
  const images = {}, opts = {};
  for (const [id, src] of Object.entries(dict(data.images))) if (cardIds.has(id) && typeof src === 'string' && IMG_RE.test(src)) images[id] = src;
  for (const [id, v] of Object.entries(dict(data.opts))) {
    if (!cardIds.has(id)) continue;
    const o = {};
    for (const [k, on] of Object.entries(dict(v))) if (typeof on === 'boolean') o[k] = on;
    opts[id] = o;
  }
  return {
    owned: [...new Set(list(data.owned).filter(id => cardIds.has(id)))],
    favs: [...new Set(list(data.favs).filter(id => storeIds.has(id)))],
    custom, images, opts,
  };
}
function exportHTML() {
  if (!state.owned.length) return '<p class="lead">このアプリには、まだカードが登録されていません。</p>';
  return `<textarea class="code" id="codeOut" readonly hidden aria-label="引き継ぎコード"></textarea>
    <button class="pill solid" data-copy-code>引き継ぎコードをコピー</button>
    <p class="err" id="codeMsg" role="status"></p>`;
}
function showTransfer() {
  openSheet('データの引き継ぎ', `<div class="sec"><span>このアプリから移す</span></div>
    <p class="lead">登録したカード・並び順・お気に入り・条件・券面の写真を、1つのコードにまとめてコピーします。カード番号などの情報は入っていません。</p>
    ${exportHTML()}
    <div class="sec"><span>コードを読み込む</span></div>
    <p class="lead">前のアプリでコピーしたコードを貼り付けて、「読み込む」を押してください。</p>
    <textarea class="code" id="codeIn" placeholder="ここに貼り付け（CARDNAVI1:で始まる文字）" aria-label="引き継ぎコードを貼り付け" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
    <div class="acts">${navigator.clipboard?.readText ? '<button class="pill glass" data-paste-code>貼り付け</button>' : ''}<button class="pill solid" data-load-code>読み込む</button></div>
    <p class="err" id="loadMsg" role="status"></p>`);
}
function copyCode() {
  const code = exportCode(), msg = $('codeMsg');
  const fallback = () => {   // 自動でコピーできないときは、コードを見せて自分で選んでもらう
    const box = $('codeOut');
    box.hidden = false; box.value = code; box.focus(); box.setSelectionRange(0, code.length);
    msg.className = 'err';
    msg.textContent = '自動でコピーできませんでした。上の欄を長押しして「すべてを選択」→「コピー」を選んでください。';
  };
  if (!navigator.clipboard?.writeText) return fallback();
  navigator.clipboard.writeText(code).then(() => {
    msg.className = 'err ok';
    msg.textContent = `コピーしました（カード${ownedCards().length}枚）。念のため、メモ帳などにも貼り付けておくと安心です。`;
  }, fallback);
}
async function pasteCode() {
  try {
    $('codeIn').value = await navigator.clipboard.readText();
    $('codeIn').dispatchEvent(new Event('input', { bubbles: true }));
  } catch {
    $('loadMsg').className = 'err';
    $('loadMsg').textContent = '貼り付けられませんでした。上の欄を長押しして「ペースト」を選んでください。';
  }
}
function loadCode(btn) {
  const msg = $('loadMsg'), data = parseCode($('codeIn').value);
  msg.className = 'err';
  if (!data) { msg.textContent = 'コードを読み取れませんでした。「CARDNAVI1:」から最後まで、全部を貼り付けてください。'; return; }
  if (!data.owned.length) { msg.textContent = 'このコードには、登録したカードが入っていません。'; return; }
  const now = ownedCards().length;
  if (now && btn.dataset.loadCode !== 'sure') {   // 今の登録を消すので、もう一度押してもらう
    btn.dataset.loadCode = 'sure'; btn.textContent = '置き換える';
    msg.textContent = `いま登録している${now}枚は消えて、コードの${data.owned.length}枚に置き換わります。よければ「置き換える」を押してください。`;
    return;
  }
  const oldImages = Object.keys(state.images);
  Object.assign(state, data);
  save();
  oldImages.filter(id => !data.images[id]).forEach(dropImage);
  Object.keys(data.images).forEach(pushImage);
  closeSheet();
  $('v-wallet').scrollTop = 0;
}

// ---- 画面の大きさの確認用：iPhone上の実際の数値と、表示域の外枠（赤）を出す ----
// アドレスの末尾に #debug を付けて開くか、ホーム画面から開いたときは見出し「カード」を2秒以内に5回タップする
function showDebug() {
  if ($('dbg')) return;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  const inset = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map(k => parseFloat(getComputedStyle(probe)[k])).join(' / ');
  probe.remove();
  const tabs = $('tabs').getBoundingClientRect();
  const lines = [
    `画面 ${screen.width}×${screen.height}`,
    `表示域 ${innerWidth}×${innerHeight}（html ${document.documentElement.clientHeight}）`,
    `visualViewport ${window.visualViewport ? Math.round(visualViewport.height) : '-'}`,
    `ホーム画面から ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'はい' : 'いいえ'}`,
    `端の余白 上/右/下/左 ${inset}`,
    `ステータスバー ${parseFloat(inset) > 0 ? '透過（裏まで描く）' : '黒い帯'}`,
    `下の描けない帯 ${vgap ? vgap + '（追加し直すと直る）' : 'なし'}`,
    `下のバー ${document.documentElement.classList.contains('bars-themed') ? 'ブラウザが塗る（色をなじませる）' : 'アプリが描く'}`,
    `タブの下端 ${Math.round(tabs.bottom)}`,
  ];
  const box = document.createElement('div');
  box.id = 'dbg';
  box.style.cssText = 'position:fixed;inset:0;z-index:99;border:3px solid #ff3b30;pointer-events:none';
  box.innerHTML = `<pre style="pointer-events:auto;margin:60px 12px 0;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.85);color:#fff;font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap">${esc(lines.join('\n'))}\n（タップで閉じる）</pre>`;
  box.querySelector('pre').addEventListener('click', () => box.remove());
  document.body.appendChild(box);
}
if (location.hash === '#debug') showDebug();
window.addEventListener('hashchange', () => { if (location.hash === '#debug') showDebug(); });
let debugTaps = [];
document.querySelector('#v-wallet h1').addEventListener('click', () => {
  const now = Date.now();
  debugTaps = debugTaps.filter(t => now - t < 2000).concat(now);
  if (debugTaps.length >= 5) { debugTaps = []; showDebug(); }
});

renderWallet(); renderShops();
connect();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
