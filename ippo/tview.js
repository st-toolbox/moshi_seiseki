// 先生の画面の「全体」「学生ごと」「課題」（2026-12-25 作り直し）。
// 流れ＝気づく（きょう声をかける）→ 話す（面談メモ）→ 課題を決める → 確かめる。
// 過去問（ippo/log）と模試（responses）は、同じ節の鍵（科目|章|節）でつなぐ。模試の点は今の正答で数え直し、「解なし」と計算に入れない模試は除く。
// 数の約束：記録なしと0点を分ける・10問未満は正解率にしない・難しさは「同じ問題を解いた受験生の正答率」と比べて見る。

const OV = { view: 'list', sort: 'last', dir: -1, per: 14, unit: 'sec', more: false, wmore: false };
const SV = { per: 14, more: false };
const DAY = 864e5, NMIN = 10;
const MX = { L: [], ready: false, v: 0 };
const PMC = { key: '', m: {} };
const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v));
const ymd = t => day(t), jmd = s => { const [, m, d] = String(s).split('-'); return +m + '/' + +d; };
const mid = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), i = b.length >> 1; return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2; };

// ===== 問題と節 =====
let QIX = null, SIDS = null;
function qOf(id) {
  if (!QIX) { QIX = {}; Object.entries(KQ.q).forEach(([y, L]) => (L || []).forEach(q => { QIX[y + '-' + q.n] = q; })); }
  return QIX[id];
}
// 節 → 問題（新しい回から）・科目 → 新しい5年分の問題数
function secIds() {
  if (SIDS) return SIDS;
  const y5 = new Set((KQ.years || []).map(String)), S = { k: {}, s: {}, n5: {}, y5 };
  Object.keys(SEC.map).forEach(id => { const x = secOf(id); if (!x) return; (S.k[x.k] = S.k[x.k] || []).push(id); (S.s[x.sid] = S.s[x.sid] || []).push(id); if (y5.has(id.split('-')[0])) S.n5[x.sid] = (S.n5[x.sid] || 0) + 1; });
  Object.values(S.k).concat(Object.values(S.s)).forEach(a => a.sort((a, b) => { const [y, n] = a.split('-'), [z, m] = b.split('-'); return z - y || n - m; }));
  return (SIDS = S);
}
const secT = k => { const [s, c, t] = k.split('|'), S = SEC.by[s]; return S ? ((S.C[c] || { T: {} }).T[t] || S.name) : k; };
const secS = k => { const S = SEC.by[k.split('|')[0]]; return S ? S.name : k.split('|')[0]; };
// 過去問の記録を科目・節に積む。rf/rn/rs＝受験生の正答率がある問題だけの、正解・数・正答率の合計
function kst(R) {
  const T = {}, y5 = secIds().y5;
  Object.entries(R.kq).forEach(([id, k]) => {
    const x = secOf(id); if (!x) return; const q = qOf(id);
    ['*', x.sid, x.k].forEach(key => {
      const o = T[key] || (T[key] = { n: 0, f: 0, x: 0, n5: 0, rf: 0, rn: 0, rs: 0, ids: [] });
      o.n++; if (k.first) o.f++; if (!k.ok) o.x++; if (y5.has(id.split('-')[0])) o.n5++;
      if (q && q.r != null) { o.rn++; o.rs += +q.r; if (k.first) o.rf++; }
      o.ids.push(id);
    });
  });
  return T;
}
const dif = o => o && o.rn ? (o.rf * 100 - o.rs) / o.rn : null;

// ===== 模試 =====
const scorable = a => !!a && a !== '解なし';
const hit = (a, u) => { u = String(u == null ? '' : u); return !!u && (String(a).includes(',') ? String(a).split(',').map(x => x.trim()).includes(u) : u === String(a)); };
async function loadMock() {
  const all = examList(); let L = all.filter(e => EXAMS[e.k].thisYear); if (!L.length) L = all;
  L = L.filter(e => e.date).sort((a, b) => a.date < b.date ? -1 : 1).slice(-12);
  await Promise.all(L.map(async e => {
    const g = p => get(p).catch(() => null);
    const [, am, pm, nat] = await Promise.all([resp(e.k).catch(() => null), g('secret/' + e.k + '/AM/answers'), g('secret/' + e.k + '/PM/answers'), g('ref/national/' + e.k)]);
    e.ans = Object.assign({}, am, pm); e.nat = typeof nat === 'string' ? JSON.parse(nat) : nat; e.sec = EXAMS[e.k].sections || {}; e.by = {};
    Object.keys(RESP[e.k] || {}).forEach(u => { if (!STU[u]) return; const s = mkOne(e, u); if (s) e.by[u] = s; });
    // 全員が午前だけなど、そろっていない回は「多い方の出し方」の人どうしで比べる
    const c = {}; Object.values(e.by).forEach(s => { c[s.pt] = (c[s.pt] || 0) + 1; });
    e.pt = Object.keys(c).sort((a, b) => c[b] - c[a] || b.length - a.length)[0] || '';
  }));
  MX.L = L.filter(e => Object.keys(e.by).length); MX.ready = true; MX.v++;
  if (cur() !== 'cfg' && cur() !== 'mem') cur() === 'task' ? renderTask() : redraw();
}
function mkOne(e, u) {
  const r = RESP[e.k][u], o = { c: 0, t: 0, pt: '', sec: {}, q: {} };
  ['AM', 'PM'].forEach(p => {
    const x = r && r[p]; if (!x || x.status !== 'submitted') return; o.pt += p;
    const a = x.answers || {};
    for (let i = p === 'AM' ? 1 : 101, z = i + 100; i < z; i++) {
      if (!scorable(e.ans[i])) continue;
      const ok = hit(e.ans[i], a[i]); o.t++; if (ok) o.c++; o.q[i] = ok;
      const k = e.sec[i]; if (k) [k, k.split('|')[0]].forEach(z => { const s = o.sec[z] || (o.sec[z] = { c: 0, t: 0 }); s.t++; if (ok) s.c++; });
    }
  });
  if (!o.pt) return null;
  if (!o.t) { const s = score(e.k, u); if (!s) return null; o.c = s.c; o.t = s.t; }
  o.full = o.pt === 'AMPM'; o.p = o.c * 100 / o.t;
  o.T = o.full && e.nat && e.nat.sd ? 50 + 10 * (o.c - e.nat.mean) / e.nat.sd : null;
  return o;
}
const clsOf = (e, us) => { const a = us.map(u => e.by[u]).filter(s => s && s.pt === e.pt); return a.length ? { n: a.length, avg: avg(a.map(s => s.c)), v: a.map(s => s.c), t: a[0].t } : null; };

// ===== 学生 =====
// 出すのは参加している学生だけ（2026-12-25 運営者「3年生は使わない」）。学年の数字は決め打ちしない＝4月に学年が上がっても消えない
const people = () => memUids();
// クラス＝参加者にいちばん多い学年。模試のクラスの平均は、その学年で受けた全員（参加していない人は点だけ・名前は出さない）
function mainG() { const c = {}; memUids().forEach(u => { const g = gk(u); if (g) c[g] = (c[g] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ''; }
const clsUs = e => { const g = mainG(); return Object.keys(e.by).filter(u => MEM[u] || (g && gk(u) === g)); };
const mocks = () => MX.L.filter(e => clsUs(e).length);
// 過去問3年分（新しい3回）：解いた数・いま○の数
let Y3 = null;
function y3() { if (!Y3) { const ys = (KQ.allYears || []).slice(-3).map(String); Y3 = { ys, n: ys.reduce((a, y) => a + (KQ.q[y] || []).length, 0) }; } return Y3; }
function prog3(R) { const s = new Set(y3().ys); let n = 0, ok = 0; Object.entries(R.kq).forEach(([id, k]) => { if (s.has(id.split('-')[0])) { n++; if (k.ok) ok++; } }); return { n, ok }; }
const left331 = () => { const d = new Date(), e = new Date(d.getFullYear() + (d.getMonth() > 2 ? 1 : 0), 2, 31, 23, 59); return Math.max(1, Math.ceil((e - d) / DAY)); };
function pm(u) {
  const key = LOAD_AT + '|' + MX.v; if (PMC.key !== key) { PMC.key = key; PMC.m = {}; }
  if (PMC.m[u]) return PMC.m[u];
  const now = Date.now(), L = LOGALL[u], R = summarize(L, META), W = summarize(L, META, now - 7 * DAY), P = summarize(L, META, now - 14 * DAY, now - 7 * DAY);
  const mk = MX.L.filter(e => e.by[u]).map(e => ({ e, s: e.by[u] }));
  // 模試の節ごとの落とし（今年度の合計）
  const ms = {}; mk.forEach(({ s }) => Object.entries(s.sec).forEach(([k, o]) => { const z = ms[k] || (ms[k] = { c: 0, t: 0 }); z.c += o.c; z.t += o.t; }));
  return (PMC.m[u] = { u, R, W, P, T: kst(R), mk, ms, idle: R.last ? Math.floor((now - R.last) / DAY) : null });
}
// 模試の、クラスの平均との差（点）。同じ出し方の人どうし
function mkDiff(x) { const c = clsOf(x.e, clsUs(x.e)); return c && x.s.pt === x.e.pt ? x.s.c - c.avg : null; }
const mkD = (m, x) => mkDiff({ e: x.e, s: x.s, u: m.u });
const notes = u => Object.entries(TNOTE[u] || {}).map(([id, n]) => Object.assign({ id }, n)).sort((a, b) => (b.at || 0) - (a.at || 0));

// ===== きょう声をかける =====
// しきい値は仮（2026-12-25・相談して決めた物）。責める言い方をしない＝いつもの本人と比べる。記録が元々ない人を「止まった」にしない
function flags(m) {
  const { u, R, W, P, T } = m, F = [], now = Date.now(), today = ymd(now), L = LOGALL[u];
  const add = (k, pr, t, a) => F.push({ k, pr, t, a });
  const aq = askList().filter(x => x.u === u && !x.done);
  if (aq.length) { const d = Math.floor((now - Math.min(...aq.map(a => a.at || now))) / DAY); add('ask', 1, `質問が${aq.length}件${d ? '・' + d + '日前から' : ''}`, '質問に答える'); }
  notes(u).filter(n => n.next && !n.nd && n.next <= today).slice(0, 1).forEach(n => add('next', 2, `${jmd(n.next)}に確かめる約束${n.memo ? '：' + n.memo.slice(0, 24) : ''}`, '約束を確かめる'));
  const over = Object.values(ASG[u] || {}).filter(a => a.due && a.due < today && !asgProg(a, R, L).done);
  if (over.length) add('task', 3, `課題の期限が過ぎた：${over[0].title}`, '困っている所を聞く');
  const before = Object.keys(R.days).filter(d => R.last && d >= ymd(R.last - 27 * DAY)).length;
  if (m.idle != null && m.idle >= 5 && before >= 4) add('idle', 5, `${m.idle}日あいている（その前は4週で${before}日）`, '様子を聞く');
  else if (P.time >= 3600 && W.time <= P.time / 2) add('less', 7, `先週${hm(P.time)} → 今週${W.time ? hm(W.time) : '0分'}`, '様子を聞く');
  const rep = {}; Object.entries(R.kq).forEach(([id, k]) => { if (k.n >= 2 && !k.ok) { const x = secOf(id); if (x) (rep[x.k] = rep[x.k] || []).push(id); } });
  const rk = Object.keys(rep).filter(k => rep[k].length >= 3).sort((a, b) => rep[b].length - rep[a].length)[0];
  if (rk) add('rep', 4, `${secS(rk)}「${secT(rk)}」で${rep[rk].length}問、解き直しても×`, '一緒に解く');
  const fl = m.mk.filter(x => x.s.full && x.e.pt === 'AMPM'), a = fl[fl.length - 2], b = fl[fl.length - 1];
  if (a && b && now - new Date(b.e.date) < 45 * DAY) { const p = mkD(m, a), q = mkD(m, b); if (p != null && q != null && q - p <= -10) add('mock', 4, `模試：クラスの平均との差が ${sgn(p)}点 → ${sgn(q)}点`, '答案を一緒に見る'); }
  if (!R.ev && MEM[u] && now - (MEM[u].at || now) > 7 * DAY) add('none', 8, '登録してからまだ使っていない', '始め方を見せる');
  // 声をかけた理由は7日のあいだ出さない（質問と約束は、済むまで出す）
  const quiet = new Set(); notes(u).filter(n => now - (n.at || 0) < 7 * DAY).forEach(n => (n.why || []).forEach(k => quiet.add(k)));
  return F.filter(f => f.k === 'ask' || f.k === 'next' || !quiet.has(f.k)).sort((x, y) => x.pr - y.pr);
}

// ===== 次にすること =====
// 節ごとに、過去問で×のまま・模試で落とした・まだ解いていない、を重ねて選ぶ。科目が重ならないように3つ
function nextSteps(m) {
  const { R, T, ms } = m, C = [], ids = secIds();
  new Set(Object.keys(T).concat(Object.keys(ms)).filter(k => k.split('|').length === 3)).forEach(k => {
    const o = T[k], z = ms[k], lost = z ? z.t - z.c : 0, all = ids.k[k] || []; if (!all.length) return;
    const left = all.filter(id => !R.kq[id]), bad = (o ? o.ids : []).filter(id => !R.kq[id].ok), again = bad.filter(id => R.kq[id].n >= 2);
    const D = { k, bad, left, lost, all };
    if (bad.length >= 2) C.push(Object.assign(D, { ty: 'book', v: bad.length + again.length * 1.5 + lost * 1.2, t: `×の${bad.length}問を解き直して、テキストに書き込む`, why: `×のまま ${bad.length}問${again.length ? `（うち${again.length}問は2回以上）` : ''}${lost ? `・模試でも${lost}問落とした` : ''}` }));
    else if (lost >= 2 && (!o || o.n < 3)) C.push(Object.assign(D, { ty: 'solve', v: lost * 1.6, t: `過去問を${Math.min(10, left.length || all.length)}問解く`, why: `模試で${z.t}問中${lost}問落とした・過去問は${o ? o.n + '問だけ' : 'まだ'}` }));
    else if (lost >= 2 && o && o.f / o.n >= .7) C.push(Object.assign(D, { ty: 'check', v: lost * 1.1, t: '答案を見て、読みまちがいか知識か確かめる', why: `過去問は${o.n}問中${o.f}問できた・模試では${lost}問落とした` }));
  });
  C.sort((a, b) => b.v - a.v); const S = {}, out = [];
  C.forEach(c => { const s = c.k.split('|')[0]; if (out.length < 3 && !S[s]) { S[s] = 1; out.push(c); } });
  if (out.length < 3 && R.nKq) {   // 広げる：新しい5年分でよく出るのに、ほとんど解いていない科目
    Object.entries(ids.n5).filter(([s, n]) => !S[s] && n >= 15 && ((T[s] || { n5: 0 }).n5) / n < .1).sort((a, b) => b[1] - a[1]).slice(0, 3 - out.length).forEach(([s, n]) => {
      const k = Object.keys(ids.k).filter(k => k.split('|')[0] === s).sort((a, b) => ids.k[b].length - ids.k[a].length)[0], all = ids.k[k];
      out.push({ k, ty: 'solve', bad: [], left: all.filter(id => !R.kq[id]), all, lost: 0, t: `過去問を${Math.min(10, all.length)}問解く`, why: `5年で${n}問出る科目・解いたのは${(T[s] || { n5: 0 }).n5}問`, wide: true });
    });
  }
  return out;
}
const kName = k => k.includes('|') ? `${secS(k)}「${secT(k)}」` : secS(k);
const stepName = c => kName(c.k);

// ===== 小さな図 =====
// 点の列：クラスの全員を点、この学生を藍の丸、真ん中を縦の線
function strip(vals, me, fmt, lab, lo, hi) {
  const a = vals.filter(v => v != null); if (lo == null) { lo = Math.min(...a, me == null ? Infinity : me); hi = Math.max(...a, me == null ? -Infinity : me); }
  const x = v => hi > lo ? 3 + (v - lo) / (hi - lo) * 94 : 50, md0 = mid(a);
  return `<div class="stp"><span class="l">${lab}</span><span class="b">${a.map(v => `<i style="left:${x(v)}%"></i>`).join('')}${md0 != null ? `<u style="left:${x(md0)}%"></u>` : ''}${me != null ? `<b style="left:${x(me)}%"></b>` : ''}</span><span class="v">${me == null ? '記録なし' : fmt(me)}</span><span class="m">${md0 == null ? '' : '真ん中 ' + fmt(md0)}</span></div>`;
}
const bar = (p, c) => `<span class="pbar"><i class="${c || ''}" style="width:${Math.max(0, Math.min(100, p))}%"></i></span>`;
// 正解率：10問未満は「3/5問」のまま
const rate = (f, n) => !n ? '<span class="mut">まだ</span>' : n < NMIN ? `<span class="mut">${f}/${n}問</span>` : Math.round(f * 100 / n) + '%';
const difH = o => { const d = dif(o); return !o || o.rn < NMIN || d == null ? '' : `<span class="${d <= -10 ? 'dn' : d >= 5 ? 'up' : 'eq'}">${sgn(d)}</span>`; };
const mkPt = (e, s) => `${s.c}<small>/${s.t}</small>${s.full ? '' : `<small>（${s.pt === 'AM' ? '午前' : '午後'}だけ）</small>`}`;
const DIFN = '受験生との差＝本人が解いた同じ問題の、一般の受験生の正答率と比べた差（ポイント）。';

// ===== 全体 =====
const SORT = {
  name: r => nm(r.u), last: r => r.R.last || 0, w7: r => r.W.time, kq: r => r.R.nKq, kp: r => r.T['*'] && r.T['*'].n >= NMIN ? r.T['*'].f / r.T['*'].n : -1,
  y3: r => prog3(r.R).n, mock: r => { const x = r.mk[r.mk.length - 1]; return x ? x.s.p : -1; }, task: r => { const a = assignStat(r.u, r.R); return a.n ? a.done / a.n : -1; },
};
function renderAll() {
  if (!META) return;
  const us = people(), box = $('#tab-all');
  let h = `<div class="tbar"><h1>全体</h1>
    <span class="r no-print"><button class="btn sub sm" id="oRl">最新にする</button><button class="btn sub sm" id="oCsv">CSV</button><button class="btn sub sm" id="oPr">${ic('print')}印刷</button></span></div>`;
  if (!us.length) { box.innerHTML = h + '<p class="mut">参加している学生はまだいません。「登録した学生」で申し込みを許可してください。</p>' + askBoxHtml(); askBind(); return; }
  const M = us.map(pm);
  // 1 きょう声をかける
  const FL = M.map(m => ({ m, f: flags(m) })).filter(x => x.f.length).sort((a, b) => a.f[0].pr - b.f[0].pr || b.f.length - a.f.length);
  const shown = OV.more ? FL : FL.slice(0, 6);
  h += `<section class="blk call"><h2>きょう声をかける<span>${FL.length ? FL.length + '人' : ''}</span></h2>`;
  const apN = Object.keys(APP).filter(u => !MEM[u]).length;
  if (apN) h += `<p><a href="#mem">申し込み待ちが${apN}人います</a></p>`;
  h += FL.length ? '<ul class="calls">' + shown.map(({ m, f }) => `<li><a class="nm" href="#stu/${m.u}">${esc(nmx(m.u))}</a><span class="wh">${f.slice(0, 2).map(x => `<span>${esc(x.t)}</span>`).join('')}</span>${f[0].k === 'ask' ? `<button class="lnk nx" data-aq>${esc(f[0].a)}</button>` : `<span class="nx">${esc(f[0].a)}</span>`}${f.every(x => x.k === 'ask') ? '<span></span>' : `<button class="btn sub sm no-print" data-talk="${m.u}" data-why="${f.map(x => x.k).join(',')}">声をかけた</button>`}</li>`).join('') + '</ul>'
    + (FL.length > 6 ? `<button class="lnk no-print" id="oMore">${OV.more ? '6人までにする' : `ほか ${FL.length - 6}人も見る`}</button>` : '')
    : apN ? '' : '<p class="mut">きょう気になる学生はいません。</p>';
  h += '</section>';
  if (askList().length) h += `<details class="dmore" id="askD"${window._ask ? ' open' : ''}><summary>学生からの質問${askOpenN() ? '（対応待ち ' + askOpenN() + '件）' : ''}</summary>${askBoxHtml()}</details>`;
  // 2 いまの課題の進み
  h += setBlk(us);
  // 3 学生の一覧
  const hasM = M.some(m => m.mk.length), hasP = M.some(m => m.R.nStep), hasT = us.some(u => ASG[u]);
  const V = [['list', '一覧'], ['subj', '科目ごと']].concat(hasP ? [['grid', '基礎学習']] : []);
  h += `<section class="blk"><h2>学生<span>${us.length}人</span><span class="sgm no-print" id="oView">${V.map(([k, t]) => `<button data-v="${k}" class="${OV.view === k ? 'on' : ''}">${t}</button>`).join('')}</span></h2>`;
  if (OV.view === 'list') { const Y = y3(), k = mid(M.map(m => prog3(m.R).n)), d = left331(); if (Y.n) h += `<p class="y3">過去問3年分（第${Y.ys[0]}〜${Y.ys[2]}回）　真ん中の人で <b>${Math.round(k)}</b>/${Y.n}問。3/31まであと${d}日＝1日 <b>${Math.ceil((Y.n - k) / d)}</b>問</p>`; }
  h += OV.view === 'subj' ? subjGrid(M) : OV.view === 'grid' && hasP ? gridHtml(M.slice().sort((a, b) => b.R.done - a.R.done).map(m => m.u), true) : listHtml(M, hasM, hasT);
  h += '</section>';
  // 4 補講の候補・5 模試
  h += weakHtml(M) + mockHtml();
  // 6 くわしく
  const ds = dayList(OV.per), sum = {};
  M.forEach(({ R }) => ds.forEach(d => { const o = OV.unit === 'sec' ? R.tday[d] : R.cday[d]; if (!o) return; const s = sum[d] || (sum[d] = { ippo: 0, kq: 0 }); s.ippo += o.ippo; s.kq += o.kq; }));
  const tot = Object.values(sum).reduce((a, o) => a + o.ippo + o.kq, 0);
  h += `<details class="dmore no-print" id="dayD"${window._dopen ? ' open' : ''}><summary>日ごとの学習量</summary><div class="row">${gleg()}<span class="sgm" id="oPer">${[7, 14, 30].map(n => `<button data-n="${n}" class="${OV.per === n ? 'on' : ''}">${n}日</button>`).join('')}</span><span class="sgm" id="oUnit"><button data-u="sec" class="${OV.unit === 'sec' ? 'on' : ''}">時間</button><button data-u="n" class="${OV.unit === 'n' ? 'on' : ''}">問題数</button></span><span class="mut">合計 ${OV.unit === 'sec' ? hm(tot) : tot}</span></div>${gbars(ds, d => sum[d], OV.unit === 'sec' ? 'sec' : '')}<p class="mut">${TIME_NOTE}</p></details>`;
  box.innerHTML = h;
  askBind(); weakBind(us); setBind(renderAll);
  const aD = $('#askD'); if (aD) { aD.ontoggle = () => { window._ask = aD.open; }; $$('#tab-all [data-aq]').forEach(b => b.onclick = () => { aD.open = true; aD.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }
  const seg = (id, fn) => { const s = $(id); if (s) s.onclick = e => { const b = e.target.closest('button'); if (b) { fn(b.dataset); renderAll(); } }; };
  seg('#oView', d => { OV.view = d.v; }); seg('#oPer', d => { OV.per = +d.n; }); seg('#oUnit', d => { OV.unit = d.u; });
  if ($('#oMore')) $('#oMore').onclick = () => { OV.more = !OV.more; renderAll(); };
  $('#oRl').onclick = async () => { await reloadLogs(); renderAll(); renderFacts(); };
  $('#oPr').onclick = () => window.print();
  $('#oCsv').onclick = () => allCsv(M);
  $$('#tab-all [data-talk]').forEach(b => b.onclick = () => talkModal(b.dataset.talk, b.dataset.why.split(',')));
  $$('#tab-all th.srt').forEach(t => t.onclick = () => { const k = t.dataset.k; if (OV.sort === k) OV.dir = -OV.dir; else { OV.sort = k; OV.dir = k === 'name' ? 1 : -1; } renderAll(); });
  $$('#tab-all tr.click, #tab-all td.nm[data-u]').forEach(el => el.onclick = () => { location.hash = 'stu/' + el.dataset.u; });
  $('#dayD').ontoggle = () => { window._dopen = $('#dayD').open; };
}
// 弱い科目：受験生より10ポイント以上低い中で一番低い科目（10問以上）。過去問が足りなければ模試の科目（合わせて10問以上）
function weakSubj(m) {
  const a = Object.entries(m.T).filter(([k, o]) => k !== '*' && !k.includes('|') && o.rn >= NMIN && dif(o) <= -10).sort((x, y) => dif(x[1]) - dif(y[1]))[0];
  if (a) return SEC.by[a[0]].name;
  const b = Object.entries(m.ms).filter(([k, o]) => !k.includes('|') && o.t >= NMIN && o.c / o.t < .5 && SEC.by[k]).sort((x, y) => x[1].c / x[1].t - y[1].c / y[1].t)[0];
  return b ? SEC.by[b[0]].name : '';
}
function listHtml(M, hasM, hasT) {
  const f = SORT[OV.sort] || SORT.last, ce = {}; M.forEach(m => { const x = m.mk[m.mk.length - 1]; if (x) ce[x.e.k] = (ce[x.e.k] || 0) + 1; });
  const E = MX.L.find(e => e.k === Object.keys(ce).sort((a, b) => ce[b] - ce[a])[0]);  // みんなが受けた一番新しい模試＝見出しに日付を書く
  const rows = M.slice().sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * OV.dir || (nm(a.u) < nm(b.u) ? -1 : 1); });
  const th = (k, t, c) => `<th class="${c === undefined ? 'n' : c} srt${OV.sort === k ? ' on' : ''}" data-k="${k}">${t}${OV.sort === k ? (OV.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`;
  let h = `<div class="tw"><table class="lst"><thead><tr>${th('name', '学生', '')}${th('last', '最後')}${th('w7', 'この7日')}<th>14日の波</th>${y3().n ? th('y3', '3年分', '') : ''}${th('kq', '過去問ぜんぶ')}${th('kp', '正解')}<th class="n">受験生との差</th>${hasM ? th('mock', '模試' + (E ? ' ' + jmd(E.date) + (E.pt === 'AMPM' ? '' : E.pt === 'AM' ? '（午前だけ）' : '（午後だけ）') : '')) : ''}<th>弱い科目</th>${hasT ? th('task', '課題') : ''}</tr></thead><tbody>`;
  rows.forEach(m => {
    const { R, W, P, T } = m, o = T['*'], x = m.mk[m.mk.length - 1], a = assignStat(m.u, R), dw = W.time - P.time;
    const dt = x ? mkD(m, x) : null;
    h += `<tr class="click" data-u="${m.u}"><td class="nm">${esc(nmx(m.u))}</td><td class="n">${R.last ? md(R.last) : '<span class="mut">—</span>'}</td>`
      + `<td class="n">${W.time ? hm(W.time) : '<span class="mut">—</span>'}${P.time >= 600 ? ` <small class="${dw < 0 ? 'mut' : 'up'}">${dw < 0 ? '↓' : '↑'}</small>` : ''}</td><td class="mb">${R.ev ? gbars(dayList(14), d => R.tday[d], 'sec', true) : ''}</td>`
      + (y3().n ? (z => `<td class="nw"><span class="rgp"><i style="width:${pct(z.n, y3().n)}%"></i></span><b class="num">${z.n}</b><small class="mut">問</small></td>`)(prog3(R)) : '')
      + `<td class="n">${R.nKq || '<span class="mut">—</span>'}</td><td class="n">${o ? rate(o.f, o.n) : ''}</td><td class="n">${difH(o)}</td>`
      + (hasM ? `<td class="n">${x ? (x.e === E && x.s.pt === E.pt ? `${x.s.c}<small>/${x.s.t}</small>` : `<small>${jmd(x.e.date)}の回</small> ` + mkPt(x.e, x.s)) + (dt == null ? '' : ` <small class="mut">平均${sgn(dt)}</small>`) : '<span class="mut">記録なし</span>'}</td>` : '')
      + `<td class="ws">${esc(weakSubj(m))}</td>${hasT ? `<td class="n">${a.n ? a.done + '/' + a.n : ''}</td>` : ''}</tr>`;
  });
  return h + `</tbody></table></div><p class="mut">${DIFN}10問未満は正解率を出さず「正解/解いた数」で出します。↑↓＝前の7日と比べて。</p>`;
}
// 学生×科目：色は受験生との差（過去問）。過去問が無く模試がある学生は模試の正解率を数字だけで
function subjGrid(M) {
  const ss = SEC.S.filter(s => M.some(m => m.T[s.id] || m.ms[s.id]));
  if (!ss.length) return '<p class="mut">まだ記録がありません。</p>';
  const cell = m => s => {
    const o = m.T[s.id], z = m.ms[s.id];
    if (o && o.n) { const d = dif(o); if (o.n < NMIN || d == null) return `<td class="q0" title="${esc(s.name)} ${o.f}/${o.n}問">${o.f}/${o.n}</td>`; return `<td class="${d <= -20 ? 'q1' : d <= -10 ? 'q2' : d < 10 ? 'q3' : 'q4'}" title="${esc(s.name)} ${o.n}問・受験生との差 ${sgn(d)}">${pct(o.f, o.n)}</td>`; }
    if (z && z.t) return `<td class="qm" title="${esc(s.name)} 模試 ${z.c}/${z.t}問">${z.t < NMIN ? z.c + '/' + z.t : pct(z.c, z.t)}</td>`;
    return '<td></td>';
  };
  return `<div class="tw"><table class="sgr"><thead><tr><th></th>${ss.map(s => `<th><span>${esc(s.name)}</span></th>`).join('')}</tr></thead><tbody>${M.map(m => `<tr><td class="nm" data-u="${m.u}">${esc(nmx(m.u))}</td>${ss.map(cell(m)).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="sgl"><span><i class="q1"></i>受験生より20以上低い</span><span><i class="q2"></i>10以上低い</span><span><i class="q3"></i>同じくらい</span><span><i class="q4"></i>10以上高い</span><span class="mut">数字＝正解率（%）・3/5＝10問未満・斜体＝模試だけの記録</span></p>`;
}
// 補講の候補：節ごとに、受験生（模試は全国）なら取れたはずの正解をいくつ落としているか
function weakRows(M) {
  const A = {}, nd = k => A[k] || (A[k] = { k, who: new Set(), n: 0, f: 0, rs: 0, mw: new Set(), mn: 0, mc: 0, ns: 0, nn: 0, nc: 0, q: {} });
  M.forEach(m => {
    Object.entries(m.R.kq).forEach(([id, k]) => { const x = secOf(id), q = qOf(id); if (!x || !q || q.r == null) return; const o = nd(x.k); o.who.add(m.u); o.n++; if (k.first) o.f++; o.rs += +q.r; const z = o.q[id] || (o.q[id] = { n: 0, f: 0, r: +q.r, x: [] }); z.n++; if (k.first) z.f++; if (!k.ok) z.x.push(m.u); });
    m.mk.forEach(({ e, s }) => Object.entries(s.q).forEach(([i, ok]) => { const k = e.sec[i]; if (!k) return; const o = nd(k), r = e.nat && e.nat.q ? e.nat.q[i] : null; o.mw.add(m.u); o.mn++; if (ok) o.mc++; if (r != null && r !== '') { o.nn++; o.ns += +r; if (ok) o.nc++; } }));
  });
  const L = Object.values(A).filter(o => (o.who.size >= 3 && o.n >= 8) || (o.mw.size >= 3 && o.mn >= 8));
  L.forEach(o => { const a = o.who.size >= 3 && o.n >= 8 ? o.rs / 100 - o.f : 0, b = o.nn ? o.ns / 100 - o.nc : o.mn ? o.mn * .55 - o.mc : 0; o.v = Math.max(0, a) + Math.max(0, b); });
  return L.filter(o => o.v > 1).sort((a, b) => b.v - a.v);
}
function weakHtml(M) {
  const L = weakRows(M), hasK = L.some(o => o.n), hasM = L.some(o => o.mn), show = L.slice(0, OV.wmore ? 20 : 6);
  if (!L.length) return '';
  const two = (p, r, n) => `<td class="n"><b class="${r != null && p - r <= -10 ? 'dn' : ''}">${Math.round(p)}%</b></td><td class="n">${r == null ? '<span class="mut">—</span>' : Math.round(r) + '%'}</td><td class="n mut">${n}人</td>`;
  const none = '<td colspan="3" class="n mut">記録なし</td>';
  return `<section class="blk"><h2>補講の候補<span>クラスで取りこぼしが多い節</span></h2><div class="tw"><table class="wk"><thead><tr><th rowspan="2">科目</th><th rowspan="2">節</th>${hasK ? '<th colspan="3" class="grp">過去問</th>' : ''}${hasM ? '<th colspan="3" class="grp">模試</th>' : ''}<th rowspan="2" class="no-print"></th></tr><tr>${hasK ? '<th class="n">クラス</th><th class="n">受験生</th><th class="n">解いた</th>' : ''}${hasM ? '<th class="n">クラス</th><th class="n">全国</th><th class="n">受けた</th>' : ''}</tr></thead><tbody>`
    + show.map(o => `<tr><td class="nw">${esc(secS(o.k))}</td><td>${esc(secT(o.k))}</td>${hasK ? (o.n ? two(o.f * 100 / o.n, o.rs / o.n, o.who.size) : none) : ''}${hasM ? (o.mn ? two(o.mc * 100 / o.mn, o.nn >= o.mn * .5 ? o.ns / o.nn : null, o.mw.size) : none) : ''}<td class="nw no-print"><button class="btn sub sm" data-wq="${esc(o.k)}">問題を見る</button> <button class="btn sub sm" data-wt="${esc(o.k)}">課題にする</button></td></tr>`).join('')
    + `</tbody></table></div>${L.length > 6 ? `<button class="lnk no-print" id="wMore">${OV.wmore ? '少なくする' : 'もっと見る'}</button>` : ''}</section>`;
}
function weakBind(us) {
  if ($('#wMore')) $('#wMore').onclick = () => { OV.wmore = !OV.wmore; renderAll(); };
  $$('#tab-all [data-wt]').forEach(b => b.onclick = () => taskModal(us.filter(u => MEM[u]), { k: b.dataset.wt }));
  $$('#tab-all [data-wq]').forEach(b => b.onclick = () => {
    const o = weakRows(us.map(pm)).find(x => x.k === b.dataset.wq), L = Object.entries(o.q).sort((a, b) => (a[1].f / a[1].n - a[1].r / 100) - (b[1].f / b[1].n - b[1].r / 100));
    const d = modal(`<h2>${esc(secS(o.k))}「${esc(secT(o.k))}」</h2>` + (L.length ? `<div class="tw"><table><tr><th>過去問</th><th class="n">正解した人</th><th class="n">受験生</th><th>×のままの学生</th></tr>${L.map(([id, z]) => `<tr><td class="nw"><button class="lnk" data-kx="${esc(id)}">${esc(qn(id))}</button></td><td class="n">${z.f}/${z.n}人</td><td class="n">${Math.round(z.r)}%</td><td>${z.x.map(u => esc(nmx(u))).join('、')}</td></tr>`).join('')}</table></div>` : '<p class="mut">過去問はまだ誰も解いていません。</p>'));
    d.querySelectorAll('[data-kx]').forEach(x => x.onclick = () => showKx(x.dataset.kx));
  });
}
// 模試：学生1人＝1点。藍の線＝クラスの平均・灰の線＝全国の平均
function mockHtml() {
  const L = MX.L.map(e => ({ e, c: clsOf(e, clsUs(e)) })).filter(x => x.c); if (!L.length) return '';
  let pr = null;
  return `<section class="blk"><h2>模試<span>${L.length}回</span></h2><div class="tw"><table class="mkt"><thead><tr><th>日付</th><th>模試</th><th class="n">受けた</th><th class="n">クラスの平均</th><th class="n">全国の平均</th><th class="n">差</th><th class="sc"><span>0</span><span>満点</span></th></tr></thead><tbody>${L.map(({ e, c }) => {
    const nat = e.pt === 'AMPM' && e.nat ? e.nat.mean : null, d = nat == null ? null : c.avg - nat, x = v => v * 100 / c.t;
    return `<tr><td class="nw">${jmd(e.date)}</td><td>${esc(e.k)}${e.pt !== 'AMPM' ? `<small class="mut">（${e.pt === 'AM' ? '午前' : '午後'}だけ）</small>` : ''}</td><td class="n">${c.n}人</td><td class="n"><b>${f1(c.avg)}</b><small>/${c.t}</small></td><td class="n">${nat == null ? '<span class="mut">まだ</span>' : f1(nat)}</td><td class="n">${d == null ? '' : `<b class="${d < 0 ? 'dn' : 'up'}">${sg(d)}</b>`}</td><td class="sc"><div class="dots">${c.v.map(v => `<i style="left:${x(v)}%"></i>`).join('')}<u style="left:${x(c.avg)}%"></u>${nat == null ? '' : `<s style="left:${x(nat)}%"></s>`}</div></td></tr>`;
  }).join('')}</tbody></table></div><p class="sgl"><span><i class="d"></i>学生1人</span><span><i class="ln"></i>クラスの平均</span><span><i class="ln g"></i>全国の平均</span><span class="mut">難しさは回ごとに違うので、点そのものでなく全国との差で伸びを見ます。</span></p></section>`;
}
function allCsv(M) {
  const eL = mocks(), Y = y3();
  csv([['学籍番号', '名前', '最後に来た日', '直近7日の分', '前の7日の分', 'これまでの分', '3年分 解いた', '3年分 いま○', '過去問ぜんぶ', '初めの正解%', '受験生との差', '基礎学習 終わった回', '課題（済/出した）', '弱い科目'].concat(eL.map(e => e.date + ' ' + e.k))]
    .concat(M.map(m => { const o = m.T['*'], a = assignStat(m.u, m.R); return [nm(m.u), dispName(m.u), m.R.last ? ymd(m.R.last) : '', mins(m.W.time), mins(m.P.time), mins(m.R.time), prog3(m.R).n, prog3(m.R).ok, m.R.nKq, o && o.n >= NMIN ? pct(o.f, o.n) : '', o && o.rn >= NMIN ? Math.round(dif(o)) : '', m.R.pagesDone, a.n ? a.done + '/' + a.n : '', weakSubj(m)].concat(eL.map(e => e.by[m.u] ? e.by[m.u].c + '/' + e.by[m.u].t : '')); })), '学生の一覧_' + ymd(Date.now()) + '.csv');
}

// ===== 名前・面談メモ =====
function nameModal(u) {
  const c = consOf(u), d = modal(`<h2>名前を変える</h2><p class="mut">学籍番号 ${esc(nm(u))}${c && c.name ? '・学生が入れた名前 ' + esc(c.name) : ''}</p><input id="nmI" class="tin" maxlength="40" value="${esc(TNAME[u] ? TNAME[u].name : c && c.name || '')}" placeholder="名前"><p class="mut">先生の画面だけで使います。学生には見えません。空にして保存すると元に戻ります。</p><div class="row"><button class="btn" id="nmS">保存</button></div>`);
  const i = d.querySelector('#nmI'); i.focus(); i.select();
  const save = async () => {
    const v = i.value.trim();
    try { if (v) { await db.ref('ippo/tname/' + u).set({ name: v, at: TS, by: ME.email }); TNAME[u] = { name: v }; } else { await db.ref('ippo/tname/' + u).remove(); delete TNAME[u]; } } catch (e) { alert('保存できませんでした：' + e.message); return; }
    closeModal(d); cur() === 'mem' ? renderMem() : redraw();
  };
  d.querySelector('#nmS').onclick = save; i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) save(); };
}
const closeModal = d => { const x = d.parentNode.querySelector('.modal-x'); if (x) x.click(); };
const plus = n => ymd(Date.now() + n * DAY);
const talkForm = () => `<textarea id="tkM" class="tin" rows="3" maxlength="600" placeholder="話したこと・約束（先生だけが見られます）"></textarea><div class="row"><label>次に確かめる日 <input type="date" id="tkD" min="${plus(0)}"></label><button class="btn sub sm" data-pd="7">1週間後</button><button class="btn sub sm" data-pd="14">2週間後</button></div>`;
const talkFormBind = d => d.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => { d.querySelector('#tkD').value = plus(+b.dataset.pd); });
async function talkSave(u, d, why) {
  const memo = d.querySelector('#tkM').value.trim(), next = d.querySelector('#tkD').value, o = { at: TS, by: ME.email, why }; if (memo) o.memo = memo; if (next) o.next = next;
  const up = {}, id = db.ref('ippo/tnote/' + u).push().key; up['ippo/tnote/' + u + '/' + id] = o;
  notes(u).filter(n => n.next && !n.nd && n.next <= ymd(Date.now())).forEach(n => { up['ippo/tnote/' + u + '/' + n.id + '/nd'] = true; });
  try { await db.ref().update(up); TNOTE = (await get('ippo/tnote')) || {}; return true; } catch (e) { alert('保存できませんでした：' + e.message); return false; }
}
function talkModal(u, why) {
  const d = modal(`<h2>${esc(nmx(u))} に声をかけた</h2><p class="mut">この理由は7日のあいだ出なくなります。メモは無くてもかまいません。</p>${talkForm()}<div class="row"><button class="btn" id="tkS">記録する</button></div>`);
  talkFormBind(d); d.querySelector('#tkS').onclick = async () => { if (await talkSave(u, d, why)) { closeModal(d); redraw(); } };
}

// ===== 学生ごと =====
function summaryLines(m, G) {
  const { R, W, P, T } = m, o = T['*'], L = [];
  if (R.ev) {
    const d7 = Object.keys(W.days).length;
    L.push(['量', W.time ? `この7日で${d7}日・${hm(W.time)}` + (P.time >= 600 ? `（前の7日は${hm(P.time)}）` : '') : `この7日は記録なし（最後は${md(R.last)}）`]);
  } else L.push(['量', '過去問対策の記録はまだない']);
  if (o && o.rn >= NMIN) {
    const S = Object.entries(T).filter(([k, z]) => k !== '*' && !k.includes('|') && z.rn >= NMIN), g = S.slice().sort((a, b) => dif(b[1]) - dif(a[1]))[0], w = weakSubj(m);
    L.push(['過去問', `${o.n}問で正解${pct(o.f, o.n)}%・受験生との差${sgn(dif(o))}` + (g && dif(g[1]) >= 5 ? `。強いのは${SEC.by[g[0]].name}` : '') + (w ? `。弱いのは${w}` : '')]);
  } else if (R.nKq) L.push(['過去問', `${R.nKq}問だけなので、まだ判断しない`]);
  if (y3().n) { const z = prog3(R); L.push(['3年分', `${z.n}/${y3().n}問解いた・いま○ ${z.ok}問`]); }
  const SL = setList(CFG)[0]; if (SL) { const z = setProg(SL, LOGALL[m.u]); L.push(['課題', `${SL.title} ${z.n}/${SL.ids.length}問`]); }
  const x = m.mk[m.mk.length - 1];
  if (x) { const d = mkD(m, x); L.push(['模試', `${jmd(x.e.date)} ${x.s.c}/${x.s.t}点${x.s.full ? '' : `（${x.s.pt === 'AM' ? '午前' : '午後'}だけ）`}` + (d == null ? '' : `・クラスの平均との差${sgn(d)}点`) + (x.s.T != null ? `・全国の偏差値${Math.round(x.s.T)}` : '')]); }
  return L;
}
function renderStu() {
  if (!META) return;
  const box = $('#tab-stu'), all = people(); let u = hashU(); if (u && !MEM[u] && !LOGALL[u] && all.indexOf(u) < 0) u = '';
  const ms = all, i = ms.indexOf(u);
  const opt = all.concat(u && all.indexOf(u) < 0 ? [u] : []).map(x => `<option value="${x}"${x === u ? ' selected' : ''}>${esc(nmx(x))}</option>`).join('');
  let h = `<div class="tbar">${u ? `<h1>${esc(dispName(u) || nm(u))}</h1><span class="mut">${esc(dispName(u) ? nm(u) : '')}</span><button class="btn sub sm no-print" id="sNm">名前を変える</button>` : '<h1>学生ごと</h1>'}
    <span class="r no-print"><select id="sU" aria-label="学生"><option value="">学生を選ぶ</option>${opt}</select>${u ? `<button class="btn sub sm" id="sPrev"${i > 0 ? '' : ' disabled'}>← 前</button><button class="btn sub sm" id="sNext"${i >= 0 && i < ms.length - 1 ? '' : ' disabled'}>次 →</button><button class="btn sub sm" id="sPr">${ic('print')}面談の紙</button>` : ''}</span></div>`;
  if (!u) { box.innerHTML = h + '<p class="mut">上の欄か「全体」の一覧で学生を選んでください。</p>'; $('#sU').onchange = e => { location.hash = 'stu/' + e.target.value; }; return; }
  const m = pm(u), { R, W, T } = m, G = ms.map(pm), FL = flags(m), act = G.filter(x => x.R.ev);
  // 1 いま・クラスの中で
  const o = T['*'], last = m.mk[m.mk.length - 1], N5 = Object.values(secIds().n5).reduce((a, b) => a + b, 0);
  const st = [];
  if (R.ev || act.length >= 3) {
    st.push(strip(act.map(x => mins(x.W.time)), R.ev ? mins(W.time) : null, v => hm(v * 60), 'この7日の時間'));
    st.push(strip(act.map(x => x.R.nKq), R.ev ? R.nKq : null, v => Math.round(v) + '問', '解いた過去問'));
    st.push(strip(act.filter(x => x.T['*'] && x.T['*'].rn >= NMIN).map(x => dif(x.T['*'])), o && o.rn >= NMIN ? dif(o) : null, sgn, '受験生との差'));
  }
  if (last && last.s.pt === last.e.pt) { const c = clsOf(last.e, clsUs(last.e)); if (c) st.push(strip(c.v, last.s.c, v => Math.round(v) + '点', '新しい模試')); }
  h += `<div class="two"><section class="blk now"><h2>いま</h2>${FL.length ? `<ul class="fl">${FL.slice(0, 3).map(f => `<li>${esc(f.t)}</li>`).join('')}</ul>` : ''}<dl>${summaryLines(m, G).map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl></section>
    <section class="blk"><h2>クラスの中で</h2>${st.join('') || '<p class="mut">くらべる記録がまだありません。</p>'}</section></div>`;
  // 2 次にすること・面談メモ
  const NS = nextSteps(m), nt = notes(u);
  h += `<section class="blk"><h2>次にすること</h2>${NS.length ? `<ol class="nxt">${NS.map((c, j) => `<li><div><b>${esc(stepName(c))}</b><span>${esc(c.t)}</span><small>${esc(c.why)}</small></div>${MEM[u] ? `<button class="btn sub sm no-print" data-nx="${j}">課題にする</button>` : ''}</li>`).join('')}</ol>${MEM[u] ? '' : '<p class="mut">この学生は過去問対策アプリに参加していないので、課題はまだ送れません。</p>'}` : `<p class="mut">${R.ev || m.mk.length ? '決め手になる記録がまだ少ないです。まず過去問を30問ほど解いてもらうと出ます。' : '記録がまだありません。'}</p>`}</section>`;
  const asg = Object.entries(ASG[u] || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  h += `<div class="two"><section class="blk${asg.length ? '' : ' no-print'}"><h2>出した課題</h2>${asg.length ? asgTable(asg.slice(0, 6).map(([k, a]) => ({ u, k, a })), true) : '<p class="mut">まだありません。</p>'}</section>
    <section class="blk memo"><h2>面談メモ</h2><div class="no-print">${talkForm()}<div class="row"><button class="btn sm" id="tkS">保存</button></div></div>${nt.length ? `<ul class="nts">${nt.slice(0, 5).map(n => `<li><span>${n.at ? md(n.at) : ''}</span><div>${n.memo ? esc(n.memo) : '<span class="mut">声をかけた</span>'}${n.next ? `<small>${jmd(n.next)}に確かめる${n.nd ? '（済み）' : ''}</small>` : ''}</div><button class="lnk no-print" data-nd="${n.id}">消す</button></li>`).join('')}</ul>` : ''}<div class="pr-only"><i></i><i></i><i></i><i></i></div></section></div>`;
  // 3 量：8週
  if (R.ev) h += weeksHtml(m, act);
  // 4 科目
  h += subjHtml(m);
  // 5 模試
  h += stuMock(m);
  // 6 くり返し×
  const rep = Object.entries(R.kq).filter(([, k]) => k.n >= 2 && !k.ok).sort((a, b) => b[1].n - a[1].n);
  if (rep.length) h += `<section class="blk no-print"><h2>解き直しても×の問題<span>${rep.length}問</span></h2><ul class="rep">${rep.slice(0, SV.more ? 60 : 8).map(([id, k]) => { const q = qOf(id); return `<li><button class="lnk" data-kx="${esc(id)}">${esc(qn(id))}</button><span>${esc(q ? q.t : '')}</span><small>${esc((secOf(id) || {}).sn || '')}・${k.n}回</small></li>`; }).join('')}</ul>${rep.length > 8 ? `<button class="lnk no-print" id="rMore">${SV.more ? '少なくする' : `ほか ${rep.length - 8}問`}</button>` : ''}</section>`;
  // 7 くわしく
  if (askList().some(a => a.u === u)) h += `<div class="no-print">${askBoxHtml(u)}</div>`;
  if (R.ev) {
    const ds = dayList(SV.per);
    h += `<div class="no-print"><details class="dmore" id="sDay"${window._sd ? ' open' : ''}><summary>日ごとの学習量</summary><div class="row">${gleg()}<span class="sgm" id="sPer">${[7, 14, 30].map(n => `<button data-n="${n}" class="${SV.per === n ? 'on' : ''}">${n}日</button>`).join('')}</span></div><div class="grid2 stug"><div><h3>時間</h3>${gbars(ds, d => R.tday[d], 'sec')}</div><div><h3>数</h3>${gbars(ds, d => R.cday[d], '')}</div></div></details>`;
    h += `<details class="dmore" id="sLog"${window._sl ? ' open' : ''}><summary>学習記録（いつ何をしたか）</summary><div class="lgw">${studyLogHtml(u)}</div><p class="mut">${TIME_NOTE}</p></details>`;
    h += `<details class="dmore" id="sSec"${window._sopen ? ' open' : ''}><summary>過去問：科目 → 章 → 節</summary>${secTreeHtml(R)}</details>`;
    if (R.nStep) h += `<details class="dmore" id="sPg"${window._sp ? ' open' : ''}><summary>基礎学習の進み</summary>${gridHtml([u], false)}</details>`;
    h += '</div>';
  }
  box.innerHTML = h;
  $('#sU').onchange = e => { location.hash = 'stu/' + e.target.value; };
  $('#sPrev').onclick = () => { if (i > 0) location.hash = 'stu/' + ms[i - 1]; };
  $('#sNext').onclick = () => { if (i < ms.length - 1) location.hash = 'stu/' + ms[i + 1]; };
  $('#sPr').onclick = () => window.print();
  $('#sNm').onclick = () => nameModal(u);
  $$('#tab-stu [data-nx]').forEach(b => b.onclick = () => taskModal([u], NS[+b.dataset.nx]));
  const mb = box.querySelector('.memo'); talkFormBind(mb); $('#tkS').onclick = async () => { if (!$('#tkM').value.trim() && !$('#tkD').value) return $('#tkM').focus(); if (await talkSave(u, mb, FL.map(f => f.k))) renderStu(); };
  $$('#tab-stu [data-nd]').forEach(b => b.onclick = async () => { if (!confirm('このメモを消しますか？')) return; await db.ref('ippo/tnote/' + u + '/' + b.dataset.nd).remove(); delete TNOTE[u][b.dataset.nd]; renderStu(); });
  asgBind(box); askBind();
  box.querySelectorAll('.rep [data-kx]').forEach(b => b.onclick = () => showKx(b.dataset.kx));
  if ($('#sbMore')) $('#sbMore').onclick = () => { SV.sub = !SV.sub; renderStu(); };
  if ($('#rMore')) $('#rMore').onclick = () => { SV.more = !SV.more; renderStu(); };
  if (R.ev) {
    $('#sPer').onclick = e => { const b = e.target.closest('[data-n]'); if (b) { SV.per = +b.dataset.n; renderStu(); } };
    studyLogBind(u); secTreeBind(box, renderStu, id => showKx(id));
    [['#sDay', '_sd'], ['#sLog', '_sl'], ['#sSec', '_sopen'], ['#sPg', '_sp']].forEach(([a, b]) => { const d = $(a); if (d) d.ontoggle = () => { window[b] = d.open; }; });
  }
}
// 8週の量。横の短い線＝その週に記録のあるクラスの真ん中
function weeksHtml(m, act) {
  const now = Date.now(), W = [];
  for (let i = 7; i >= 0; i--) { const a = now - (i + 1) * 7 * DAY, b = now - i * 7 * DAY, t = x => { let s = 0; Object.entries(x.R.tday).forEach(([d, o]) => { const z = +new Date(d + 'T12:00:00'); if (z >= a && z < b) s += o.ippo + o.kq; }); return s; }; W.push({ a, b, v: t(m), k: mid(act.map(t).filter(Boolean)) }); }
  while (W.length > 4 && !W[0].v) W.shift();
  const mx = Math.max(...W.map(w => Math.max(w.v, w.k || 0)), 600);
  return `<section class="blk"><h2>週ごとの時間</h2><div class="wks">${W.map((w, i) => `<div><em>${w.v ? hm(w.v) : ''}</em><span><i class="${i === W.length - 1 ? 'on' : ''}" style="height:${w.v * 100 / mx}%"></i>${w.k ? `<u style="bottom:${w.k * 100 / mx}%"></u>` : ''}</span><small>${i === W.length - 1 ? 'この7日' : md(w.a + DAY) + '〜'}</small></div>`).join('')}</div><p class="sgl"><span><i class="ln h"></i>クラスの真ん中（その週に使った人）</span></p></section>`;
}
function judge(o, cov) {
  if (!o || !o.n) return ['', '']; if (o.rn < NMIN) return ['', ''];
  const d = Math.round(dif(o)), p = o.f * 100 / o.n;
  if (d <= -10 && p < 80) return ['復習する', 'dn'];
  return cov < .3 ? ['範囲を広げる', ''] : ['できている', 'up'];
}
function subjHtml(m) {
  const { T, ms } = m, n5 = secIds().n5, A = SEC.S.filter(s => T[s.id] || ms[s.id]), big = s => (T[s.id] && T[s.id].n >= NMIN) || (ms[s.id] && ms[s.id].t >= NMIN), S = A.filter(big), few = A.filter(s => !big(s)), no = SEC.S.filter(s => !T[s.id] && !ms[s.id] && n5[s.id]);
  if (!A.length) return '';
  const fw = few.length ? `<p class="few"><b>まだ10問未満の科目</b>${few.map(s => { const o = T[s.id], z = ms[s.id]; return `<span>${esc(s.name)} <i>${o ? o.f + '/' + o.n : ''}${z ? (o ? '・' : '') + '模試' + z.c + '/' + z.t : ''}</i></span>`; }).join('')}</p>` : '';
  if (!S.length) return `<section class="blk"><h2>科目ごと</h2>${fw}</section>`;
  const hasM = S.some(s => ms[s.id]), hasK = S.some(s => T[s.id]), ord = s => { const o = T[s.id], z = ms[s.id]; return o && o.rn >= NMIN ? dif(o) : z && z.t >= NMIN ? 500 + z.c / z.t * 100 : 900 - (o ? o.n : 0); };
  S.sort((a, b) => ord(a) - ord(b));
  return `<section class="blk"><h2>科目ごと<span>弱い順</span></h2><div class="tw"><table class="sbj${SV.sub ? ' all' : ''}"><thead><tr><th>科目</th>${hasK ? '<th>解いた割合（5年分）</th><th class="n">解いた</th><th class="n">正解</th><th class="n">受験生との差</th>' : ''}${hasM ? '<th class="n">模試（今年度）</th>' : ''}${hasK ? '<th>見立て</th>' : ''}</tr></thead><tbody>${S.map((s, i) => {
    const o = T[s.id], z = ms[s.id], cov = o && n5[s.id] ? o.n5 / n5[s.id] : 0, j = judge(o, cov);
    return `<tr${i > 11 ? ' class="ex"' : ''}><td class="nw">${esc(s.name)}</td>${hasK ? `<td class="cv">${bar(cov * 100)}<small>${Math.round(cov * 100)}%</small></td><td class="n">${o ? o.n : ''}</td><td class="n">${o ? rate(o.f, o.n) : '<span class="mut">まだ</span>'}</td><td class="n">${difH(o)}</td>` : ''}${hasM ? `<td class="n">${z ? (z.t < NMIN ? `<span class="mut">${z.c}/${z.t}問</span>` : `${pct(z.c, z.t)}% <small class="mut">${z.c}/${z.t}</small>`) : ''}</td>` : ''}${hasK ? `<td class="nw ${j[1]}">${j[0]}</td>` : ''}</tr>`;
  }).join('')}</tbody></table></div>${S.length > 12 ? `<button class="lnk no-print" id="sbMore">${SV.sub ? '12科目までにする' : `ほか ${S.length - 12}科目も見る`}</button>` : ''}${fw}${no.length && hasK ? `<p class="few"><b>まだ手をつけていない科目</b>${no.map(s => `<span>${esc(s.name)}</span>`).join('')}</p>` : ''}</section>`;
}
function stuMock(m) {
  if (!m.mk.length) return MX.ready ? '' : '<p class="mut">模試を読み込んでいます…</p>';
  let h = `<section class="blk"><h2>模試</h2><div class="tw"><table class="mkt"><thead><tr><th>日付</th><th>模試</th><th class="n">点</th><th class="n">クラスの平均との差</th><th class="n">全国の偏差値</th><th class="sc"><span>0</span><span>満点</span></th></tr></thead><tbody>${m.mk.slice().reverse().map(x => {
    const d = mkD(m, x), c = clsOf(x.e, clsUs(x.e)), t = x.s.t;
    return `<tr><td class="nw">${jmd(x.e.date)}</td><td>${esc(x.e.k)}</td><td class="n"><b>${x.s.c}</b><small>/${t}${x.s.full ? '' : `・${x.s.pt === 'AM' ? '午前' : '午後'}だけ`}</small></td><td class="n">${d == null ? '' : `<span class="${d <= -10 ? 'dn' : d >= 10 ? 'up' : 'eq'}">${sgn(d)}</span>`}</td><td class="n">${x.s.T == null ? '<span class="mut">—</span>' : Math.round(x.s.T)}</td><td class="sc"><div class="dots">${c && c.t === t ? c.v.map(v => `<i style="left:${v * 100 / t}%"></i>`).join('') + `<u style="left:${c.avg * 100 / t}%"></u>` : ''}<b style="left:${x.s.c * 100 / t}%"></b></div></td></tr>`;
  }).join('')}</tbody></table></div>`;
  const L = Object.entries(m.ms).filter(([k, z]) => k.split('|').length === 3 && z.t - z.c >= 2 && SEC.by[k.split('|')[0]]).sort((a, b) => (b[1].t - b[1].c) - (a[1].t - a[1].c) || a[1].c / a[1].t - b[1].c / b[1].t).slice(0, 8);
  if (L.length) h += `<h3>模試で落とした節と、その過去問</h3><div class="tw"><table class="lst2"><thead><tr><th>科目</th><th>節</th><th class="n">模試で落とした</th><th>過去問では</th></tr></thead><tbody>${L.map(([k, z]) => { const o = m.T[k]; return `<tr><td class="nw">${esc(secS(k))}</td><td>${esc(secT(k))}</td><td class="n">${z.t}問中 <b>${z.t - z.c}</b>問</td><td class="nw">${!o ? 'まだ解いていない' : o.x ? `<span class="dn">×のまま ${o.x}問</span>（${o.n}問中）` : `できた（${o.n}問）`}</td></tr>`; }).join('')}</tbody></table></div>`;
  return h + '</section>';
}

// ===== 課題 =====
// 3つの型を1回で出す：①過去問を解く ②間違えた所だけ言語聴覚士テキストに書き込む ③1週間後に同じ節の別の問題で確かめる
function pickIds(us, k, N) {
  N = N || 10;
  const all = secIds()[k.includes('|') ? 'k' : 's'][k] || [], R = us.length === 1 ? pm(us[0]).R : null;
  if (!R) return { a: all.slice(0, N), b: all.slice(N, N + 5) };
  const bad = all.filter(id => R.kq[id] && !R.kq[id].ok), left = all.filter(id => !R.kq[id]);
  const a = bad.concat(left).slice(0, N), rest = left.filter(id => a.indexOf(id) < 0);
  if (rest.length < 5 && left.length >= 6) { const b = left.slice(-5); return { a: bad.concat(left).filter(id => b.indexOf(id) < 0).slice(0, N), b }; }
  return { a: a.length ? a : all.slice(0, N), b: rest.slice(0, 5) };
}
function secSelect(k) {
  return `<select id="tmK" class="tin">${SEC.S.map(s => `<optgroup label="${esc(s.name)}">${(secIds().s[s.id] || []).length ? `<option value="${s.id}"${s.id === k ? ' selected' : ''}>${esc(s.name)} ぜんぶから（${secIds().s[s.id].length}問）</option>` : ''}${s.ch.map(c => c.sec.map(([n, t]) => { const x = s.id + '|' + c.n + '|' + n, z = (secIds().k[x] || []).length; return z ? `<option value="${x}"${x === k ? ' selected' : ''}>${esc(t)}（${z}問）</option>` : ''; }).join('')).join('')}</optgroup>`).join('')}</select>`;
}
function taskModal(us, c) {
  if (!us.length) return alert('参加している学生がいません。');
  const who = us.length === 1 ? nmx(us[0]) : us.length + '人';
  const d = modal(`<h2>課題を出す<small class="mut">　${esc(who)}</small></h2><div class="tmf"><label>範囲</label><div>${secSelect(c && c.k)}</div>
    <label>問題の数</label><div><span class="sgm" id="tmQ">${[5, 10, 20, 30].map(n => `<button data-n="${n}"${n === 10 ? ' class="on"' : ''}>${n}問</button>`).join('')}</span></div>
    <label>やること</label><div><label class="chk"><input type="checkbox" id="tmA" checked> <span id="tmAt"></span></label><label class="chk"><input type="checkbox" id="tmB" checked> 間違えた所だけ、言語聴覚士テキストに書き込む</label><label class="chk"><input type="checkbox" id="tmC" checked> <span id="tmCt"></span></label></div>
    <label>期限</label><div><input type="date" id="tmD" value="${plus(5)}" min="${plus(0)}"></div>
    <label>ひとこと</label><div><textarea id="tmN" class="tin" rows="2" maxlength="300" placeholder="なくてもよい"></textarea></div></div><div class="row"><button class="btn" id="tmGo">${esc(who)}に送る</button></div>`);
  const q = s => d.querySelector(s); let P, N = 10;
  const upd = () => { P = pickIds(us, q('#tmK').value, N); q('#tmAt').textContent = `過去問を${P.a.length}問解く` + (us.length === 1 ? '（×とまだの問題から）' : ''); q('#tmCt').textContent = P.b.length ? `1週間後に、同じ範囲の別の${P.b.length}問で確かめる` : `1週間後に、同じ${Math.min(5, P.a.length)}問をもう一度解いて確かめる`; };
  q('#tmK').onchange = upd; upd();
  q('#tmQ').onclick = e => { const b = e.target.closest('button'); if (!b) return; N = +b.dataset.n; q('#tmQ').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); upd(); };
  q('#tmGo').onclick = async () => {
    const A = q('#tmA').checked, B = q('#tmB').checked, C = q('#tmC').checked, k = q('#tmK').value, due = q('#tmD').value, note = q('#tmN').value.trim(); if (!A && !B && !C) return alert('やることを1つ選んでください');
    const up = {}, nmK = kName(k), set = Date.now().toString(36);
    us.forEach(u => {
      const put = o => { o.at = TS; o.by = ME.email; o.secs = [k]; o.set = set; Object.keys(o).forEach(z => (o[z] == null || o[z] === '') && delete o[z]); up['ippo/assign/' + u + '/' + db.ref('ippo/assign/' + u).push().key] = o; };
      if (A || B) put({ title: nmK, ids: A ? P.a : null, book: B || null, due, note });
      if (C) put({ title: nmK + 'を確かめる', ids: P.b.length ? P.b : P.a.slice(0, 5), chk: true, from: plus(7), due: plus(10) });
    });
    q('#tmGo').disabled = true;
    try { await db.ref().update(up); ASG = (await get('ippo/assign')) || {}; } catch (e) { q('#tmGo').disabled = false; return alert('送れませんでした：' + e.message); }
    closeModal(d); route();
  };
}
const asgSt = (a, p) => p.wait ? ['これから', 'mut'] : p.done ? ['終わった', 'up'] : a.due && a.due < ymd(Date.now()) ? ['期限が過ぎた', 'dn'] : p.any ? ['途中', ''] : ['まだ', 'mut'];
function asgTable(L, one) {
  return `<div class="tw"><table class="asg"><thead><tr>${one ? '' : '<th>学生</th>'}<th>課題</th><th>期限</th><th>進み</th><th>様子</th><th class="no-print"></th></tr></thead><tbody>${L.map(({ u, k, a }) => {
    const p = asgProg(a, pm(u).R, LOGALL[u]), s = asgSt(a, p), t = [];
    if ((a.ids || []).length) t.push(`過去問 ${p.idd}/${a.ids.length}` + (p.idd ? `・正解${p.idok}` : '')); if ((a.pages || []).length) t.push(`回 ${p.pd}/${a.pages.length}`); if (a.kqn) t.push(`過去問 ${Math.min(p.kqd, a.kqn)}/${a.kqn}`); if (a.book) t.push(p.bk ? 'テキスト 書いた' + (p.bk.bp ? '（' + esc(p.bk.bp) + 'ページ）' : '') : 'テキスト まだ');
    return `<tr>${one ? '' : `<td class="nm"><a href="#stu/${u}">${esc(nmx(u))}</a></td>`}<td>${esc(a.title)}</td><td class="nw">${p.wait ? jmd(a.from) + 'から' : a.due ? jmd(a.due) : ''}</td><td>${t.join('<br>')}</td><td class="nw ${s[1]}">${s[0]}</td><td class="nw no-print"><button class="lnk" data-ad="${u}/${k}">消す</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function asgBind(box) {
  box.querySelectorAll('[data-ad]').forEach(b => b.onclick = async () => { if (!confirm('この課題を消しますか？')) return; const [u, k] = b.dataset.ad.split('/'); await db.ref('ippo/assign/' + u + '/' + k).remove(); delete ASG[u][k]; cur() === 'task' ? renderTask() : renderStu(); });
}
// 作業報告の進み（1人1行）。登録のない人は人数だけ
function setBlk(ms) {
  const SL = setList(CFG); if (!SL.length) return '';
  const S = SL.find(s => s.id === window._ts) || SL[0], A = ms.map(u => ({ u, p: setProg(S, LOGALL[u]) })), D = A.filter(x => x.p.n).sort((a, b) => b.p.n - a.p.n), N = S.ids.length, nd = S.days.length;
  const bad = S.ids.map((id, i) => ({ id, no: S.y ? id.split('-')[1] : i + 1, d: S.days.find(d => d.ids.includes(id)).t, x: D.filter(z => z.p.q[id] && !z.p.q[id].first).length, n: D.filter(z => z.p.q[id]).length })).filter(z => z.x).sort((a, b) => b.x - a.x).slice(0, 10);
  return `<section class="blk"><h2>作業報告${SL.length > 1 ? `<span class="sgm" id="tSet">${SL.map(s => `<button data-s="${esc(s.id)}" class="${s.id === S.id ? 'on' : ''}">${esc(s.title)}</button>`).join('')}</span>` : `<small>${esc(S.title)}</small>`}</h2>
    ${D.length ? `<table class="rgt"><tr><th>学生</th><th>解いた</th><th class="n">最初に○</th><th class="n">余裕</th><th class="n">書いた</th><th class="n">終わった${S.y ? '束' : '日'}</th></tr>${D.map(({ u, p }) => `<tr><td><a href="#stu/${u}">${esc(nmx(u))}</a></td><td><span class="rgp"><i style="width:${pct(p.n, N)}%"></i></span><b class="num">${p.n}</b>/${N}</td><td class="n">${p.ok}</td><td class="n">${p.e}</td><td class="n">${p.w}</td><td class="n">${p.days}/${nd}</td></tr>`).join('')}</table>` : ''}
    <p class="mut">まだ登録なし ${A.length - D.length}人</p>
    ${bad.length ? `<details class="dmore" id="rgBad"${window._rgb ? ' open' : ''}><summary>×の多い問題</summary><table class="rgx"><tr><th class="n">番号</th><th>過去問</th><th>範囲</th><th class="n">×の人</th></tr>${bad.map(z => `<tr><td class="n">${z.no}</td><td>第${z.id.replace('-', '回 問')}</td><td>${esc(z.d)}</td><td class="n">${z.x} / ${z.n}人</td></tr>`).join('')}</table></details>` : ''}</section>`;
}
const setBind = f => { if ($('#tSet')) $('#tSet').onclick = e => { const b = e.target.closest('button'); if (b) { window._ts = b.dataset.s; f(); } }; const d = $('#rgBad'); if (d) d.ontoggle = () => { window._rgb = d.open; }; };
function renderTask() {
  if (!META) return;
  const ms = memUids(), F = window._tf || 'open', A = [];
  ms.forEach(u => Object.entries(ASG[u] || {}).forEach(([k, a]) => A.push({ u, k, a, p: asgProg(a, pm(u).R, LOGALL[u]) })));
  const late = x => !x.p.done && !x.p.wait && x.a.due && x.a.due < ymd(Date.now()), S = { open: ['進行中', x => !x.p.done], late: ['期限が過ぎた', late], done: ['終わった', x => x.p.done] };
  const L = A.filter(S[F][1]).sort((x, y) => String(x.a.from || x.a.due || '9') < String(y.a.from || y.a.due || '9') ? -1 : 1), dr = Object.keys(DRAFT).filter(u => MEM[u]).length;
  $('#tab-task').innerHTML = `<div class="tbar"><h1>課題</h1><span class="r"><button class="btn sub sm" id="tRl">最新にする</button></span></div>
    <section class="blk"><h2>課題を出す</h2><div class="row"><select id="nU" class="tin sh"><option value="_all">参加者全員</option>${ms.map(u => `<option value="${u}">${esc(nmx(u))}</option>`).join('')}</select><button class="btn" id="nGo">範囲を選ぶ</button></div><p class="mut">1人を選ぶと、その学生の弱い節が最初に入ります。</p></section>
    <section class="blk"><h2>出した課題<span class="sgm" id="tF">${Object.entries(S).map(([k, [t, f]]) => `<button data-f="${k}" class="${k === F ? 'on' : ''}">${t}<small>${A.filter(f).length}</small></button>`).join('')}</span></h2>${L.length ? asgTable(L) : '<p class="mut">ありません。</p>'}</section>
    <details class="dmore" id="tOld"${window._to ? ' open' : ''}><summary>基礎学習の回で出す・AIの下書き${dr ? '（' + dr + '件）' : ''}</summary><div class="row"><label>学生 <select id="tU"><option value="">選ぶ</option><option value="_all">参加者全員に同じ課題</option>${ms.map(u => `<option value="${u}"${u === window._tu ? ' selected' : ''}>${esc(nmx(u))}</option>`).join('')}</select></label></div><div id="tBody"></div></details>`;
  asgBind($('#tab-task'));
  $('#tRl').onclick = async () => { await reloadLogs(); renderTask(); };
  $('#tF').onclick = e => { const b = e.target.closest('button'); if (b) { window._tf = b.dataset.f; renderTask(); } };
  $('#nGo').onclick = () => { const v = $('#nU').value, us = v === '_all' ? ms : [v]; taskModal(us, us.length === 1 ? nextSteps(pm(us[0]))[0] : weakRows(us.map(pm))[0]); };
  $('#tOld').ontoggle = () => { window._to = $('#tOld').open; };
  $('#tU').onchange = () => { window._tu = $('#tU').value; drawTask(); };
  if (window._to && window._tu) { $('#tU').value = window._tu; drawTask(); }
}
