// 国家試験過去問対策アプリ（2年生用・一歩ずつはその機能の1つ）の共通部品：Firebase・ログイン・記録の集計。
// 中身（回のページ・過去問・解説）と記録は Firebase RTDB の ippo/ にある＝このリポジトリには画面の殻だけを置く。
// 決まり＝../database.rules.json の ippo（参加を許された学生と先生だけが読める・記録は本人が足すだけ）
const firebaseConfig = {
  apiKey: "AIzaSyB8iFqfh0LV9iJEY4l3BbP92hVKxNNvWko",
  authDomain: "moshi-bunseki.firebaseapp.com",
  databaseURL: "https://moshi-bunseki-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "moshi-bunseki",
  storageBucket: "moshi-bunseki.firebasestorage.app",
  messagingSenderId: "324983246776",
  appId: "1:324983246776:web:d9fa55f11950ec1f90494d"
};
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.database();
const TS = firebase.database.ServerValue.TIMESTAMP;

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STU_RE = /^(OE|oe)[^@]*@(oky\.)?asahi\.ac\.jp$/;
const pad = n => String(n).padStart(2, '0');
const day = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const md = ts => { const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate(); };
const pct = (a, b) => b ? Math.round(a * 100 / b) : 0;
const mins = sec => Math.round((sec || 0) / 60);
const hm = sec => { const m = mins(sec); return m < 60 ? m + '分' : Math.floor(m / 60) + '時間' + (m % 60 ? (m % 60) + '分' : ''); };

async function get(path) { const s = await db.ref(path).once('value'); return s.val(); }

function signIn() {
  const p = new firebase.auth.GoogleAuthProvider();
  p.setCustomParameters({ hd: 'asahi.ac.jp' });
  auth.signInWithPopup(p).catch(e => alert('ログインに失敗しました: ' + e.message));
}
function signOut() { if (confirm('ログアウトしますか？')) auth.signOut(); }

// LINE・Teams などアプリの中のブラウザではGoogleログインが終わらないことがある＝外のブラウザで開く案内（marksheet_firebase.html と同じ）
function inAppNote(box) {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua), android = /Android/.test(ua);
  const line = /\bLine\//i.test(ua);
  const inApp = line || /FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|KAKAOTALK|Teams\/|; wv\)/i.test(ua) || (ios && !/Safari\//.test(ua));
  if (!inApp || !box) return;
  const url = location.href;
  let act = '';
  if (line) act = `<a class="btn" href="${url + (url.includes('?') ? '&' : '?')}openExternalBrowser=1">ブラウザで開き直す</a>`;
  else if (android) act = `<a class="btn" href="intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end">Chromeで開く</a>`;
  box.innerHTML = '<b>アプリの中のブラウザで開いています</b><br>'
    + `ここではGoogleのログインが終わらないことがあります。${ios ? 'Safari' : 'Chrome'}で開いてください。<br>`
    + `${act} <button class="btn sub" id="inappCopy">URLをコピー</button>`;
  box.hidden = false;
  $('#inappCopy').onclick = e => {
    const done = () => { e.target.textContent = 'コピーしました'; };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt('このURLをコピーして、ブラウザに貼ってください', url));
    else prompt('このURLをコピーして、ブラウザに貼ってください', url);
  };
}

// ===== 一覧（ippo/index）から回の表を作る =====
// META.P[回] = {id, title, lskey, yama, subj, sname, steps:['1-1',...], past:['25-167',...], total}
// META.S[科目key] = {key, name, kq:[過去問の科目], mock:[模試の科目], pages:[...], total}
function buildMeta(index) {
  const P = {}, S = {}, order = [];
  index.forEach(s => {
    let tot = 0;
    s.pages.forEach(p => {
      const steps = [], past = [];
      p.yama.forEach(y => { for (let i = 1; i <= y.steps; i++) steps.push(y.no + '-' + i); (y.past || []).forEach(q => past.push(q)); });
      P[p.id] = Object.assign({}, p, { subj: s.key, sname: s.name, steps, past, total: steps.length + past.length });
      tot += steps.length + past.length;
      order.push(p.id);
    });
    S[s.key] = Object.assign({}, s, { total: tot });
  });
  return { P, S, order, list: index.map(s => s.key) };
}

// ===== 記録の集計 =====
// 記録1件＝{ev, page, yama, step, ok, ch, qid, sec, at}
//   ev: open（回を開いた）／time（見えていて手を動かしていた秒）／step（歩か回の中の過去問に答えた）／unsure（わからないの印）
//       exit_hit・exit_miss（回の終わりの過去問の結果）／kq（過去問の画面で答えた・paper:1＝紙で解いて入れた・on＝解いた日）／quiz（小テスト）
// 同じ歩に何度答えても「初め」と「最後」を持つ（正答率は初めの答えで数える）
//
// ===== 時間の数え方（12/01）=====
// 2026-12-01 まで、学生の画面の時計は1つの画面で5分たまると止まる不具合があり、time の記録は実際の2割ほどしか残っていない。
// そこで時間は「記録された time」と「答えた記録の間隔」の大きい方で数える（先生と学生で同じ数え方）。
//  ・30分あいたら別のまとまり。まとまりの中で、答えた記録と次の記録の間隔を1つ3分までで足す（考えていた時間の目安）
//  ・置き場（基礎学習の回ごと／過去問／小テスト／ほか）ごとに、記録された time・間隔の和・（過去問は）問題を解くの時計 のいちばん大きい値を取る
//  ・紙で解いて入れた分は解いた時間が分からないので、時間には入れない（数には入れる）
const GAP_MAX = 180, SESS_GAP = 30 * 60e3;
const tBucket = l => {
  const e = l.ev;
  if ((e === 'step' || e === 'unsure' || e === 'exit_hit' || e === 'exit_miss') && l.page) return 'p:' + l.page;
  if (e === 'kq') return l.paper ? null : 'kq';
  if (e === 'drill') return 'kq';
  if (e === 'quiz') return 'quiz';
  return null;  // open・exit・ask・kqmark など＝答えていない記録
};
const tPageB = p => (!p ? 'etc' : p === 'kq' || p === 'drill' ? 'kq' : p === 'quiz' ? 'quiz' : p === 'paper' ? 'etc' : 'p:' + p);
const tKind = b => b.indexOf('p:') === 0 ? 'ippo' : b === 'kq' ? 'kq' : 'etc';
// arr＝時刻順の記録。R に time（秒・推定込み）・timeRec（記録された秒）・tEst（推定で増えた）・tIppo・tKq・days[日]・tday[日]={ippo,kq}・cday[日]={ippo,kq}・pages[回].time を入れる
function timeEst(arr, R) {
  R.time = 0; R.timeRec = 0; R.tEst = false; R.tIppo = 0; R.tKq = 0; R.tday = {}; R.cday = {}; R.sess = [];
  const td = d => R.tday[d] || (R.tday[d] = { ippo: 0, kq: 0 }), cd = d => R.cday[d] || (R.cday[d] = { ippo: 0, kq: 0 });
  let S = null;
  const close = () => {
    if (!S) return;
    let tot = 0;
    const by = {};
    Object.keys(S.b).forEach(b => {
      const o = S.b[b], v = Math.max(o.rec, o.gap, o.dr);
      if (v > o.rec + 30) R.tEst = true;
      by[b] = v; tot += v; R.timeRec += o.rec;
      const k = tKind(b), d = day(S.start);
      if (k === 'ippo') { R.tIppo += v; td(d).ippo += v; if (R.pages) { const p = R.pages[b.slice(2)]; if (p) p.time += v; } }
      else if (k === 'kq') { R.tKq += v; td(d).kq += v; }
      R.days[d] = (R.days[d] || 0) + v;
    });
    R.time += tot;
    R.sess.push({ start: S.start, end: S.end, sec: tot, rec: S.rec, by });
    S = null;
  };
  let prev = null;
  for (const l of arr) {
    if (!S || l.at - S.end > SESS_GAP) { close(); S = { start: l.at, end: l.at, b: {}, rec: 0 }; prev = null; }
    S.end = l.at;
    const ob = b => S.b[b] || (S.b[b] = { rec: 0, gap: 0, dr: 0 });
    if (l.ev === 'time') { const s = Math.min(+l.sec || 0, 1800); ob(tPageB(l.page)).rec += s; S.rec += s; continue; }
    const b = tBucket(l);
    if (l.ev === 'drill') ob('kq').dr += Math.min(+l.sec || 0, 7200);
    if (prev) { const bb = b || tBucket(prev); if (bb) ob(bb).gap += Math.min((l.at - prev.at) / 1000, GAP_MAX); }
    prev = l;
    // 数（日ごと）：基礎学習＝答えた歩と回の中の過去問・過去問＝答えた問題（紙は解いた日）
    if (l.ev === 'step') cd(day(l.at)).ippo++;
    else if (l.ev === 'kq') cd(l.paper && l.on ? l.on : day(l.at)).kq++;
  }
  close();
  return R;
}
// 学生が自分の合計を ippo/sum/<uid> に書く（名前・メールは入れない）。読めるのは先生だけ（12/25 権限）
// all＝これまで全部・d＝日ごと（今日を入れて8日分・値のある日だけ）。時間は秒・数は個。7日は読む側が今日から数え直す
function sumVals(logs, META, now) {
  now = now || Date.now();
  const f = R => ({ it: Math.round(R.tIppo || 0), is: R.nStep || 0, kt: Math.round(R.tKq || 0), kn: R.nKq || 0 });
  const d = {};
  dayList(8, now).forEach(k => { const t0 = new Date(k + 'T00:00:00').getTime(), v = f(summarize(logs, META, t0, t0 + 864e5)); if (v.it || v.is || v.kt || v.kn) d[k] = v; });
  return { at: now, all: f(summarize(logs, META, 0, now + 1)), d };
}
// sum 1人分から、期間（d7＝今日を入れて7日・all）の値を出す。時間は分に丸める
function sumPick(s, per, now) {
  const o = { it: 0, is: 0, kt: 0, kn: 0 };
  if (!s) return o;
  if (per === 'all') Object.keys(o).forEach(k => { o[k] = +((s.all || {})[k]) || 0; });
  else { const ds = new Set(dayList(7, now || Date.now())); Object.entries(s.d || {}).forEach(([k, v]) => { if (ds.has(k)) Object.keys(o).forEach(x => { o[x] += +(v || {})[x] || 0; }); }); }
  o.it = Math.round(o.it / 60); o.kt = Math.round(o.kt / 60);
  return o;
}
const RANK_KEYS = { it: '基礎学習の時間', is: '基礎学習で答えた歩', kt: '過去問の時間', kn: '過去問で解いた問題' };
// 12/25 運営者「学生は絶対に他人の個人データは見れないように」＝学生に渡すのは「区切りごとの人数」だけ。1人ずつの値は置かない
// ippo/rank＝{v:2, at, n, d7:{it:{w,c}…}, all:{…}}。w＝区切りの幅（きりのよい数）・c＝8区切りの人数（最後はそれ以上も入る）。10人未満は n だけ
// 同じ式が D:/st-school/_道具/scripts/ippo_rank.py にもある（PCの定期）＝直すときは両方
const RANK_MIN = 10, RANK_K = 8, RANK_W = { t: [5, 10, 15, 30, 60, 120, 180, 300, 600, 1200, 3000, 6000], n: [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000] };
const rankBin = (x, w) => Math.min(RANK_K - 1, Math.floor(x / w));
function rankBins(vals, k) {
  const mx = Math.max(0, ...vals), W = RANK_W[k[1] === 't' ? 't' : 'n'], w = W.find(x => x * RANK_K > mx) || W[W.length - 1], c = Array(RANK_K).fill(0);
  vals.forEach(x => c[rankBin(x, w)]++);
  return { w, c };
}
function rankMake(sums, now) {
  const S = sums.filter(s => s && s.all), o = { v: 2, at: now, n: S.length };
  if (S.length >= RANK_MIN) ['d7', 'all'].forEach(p => { const V = S.map(s => sumPick(s, p, now)); o[p] = {}; Object.keys(RANK_KEYS).forEach(k => { o[p][k] = rankBins(V.map(v => v[k]), k); }); });
  return o;
}
// 自分の値 v が入る区切りから「上位何割」（同じ区切りの人は全部自分より上と数える＝良く言いすぎない）
function rankOf(v, b, n) {
  const i = rankBin(v, b.w), up = b.c.slice(i + 1).reduce((a, x) => a + x, 0) + Math.max(1, b.c[i] || 0);
  return { i, wari: Math.min(10, Math.ceil(up * 10 / n)) };
}
// 分布の図（区切りごとの人数の柱・自分の所に印）
function distSvg(b, i, unit) {
  const w = 320, h = 70, bw = w / RANK_K, cm = Math.max(1, ...b.c), mx = b.w * RANK_K;
  let s = `<svg class="rkdist" viewBox="0 0 ${w} ${h + 30}" role="img" aria-label="みんなの分布と自分の位置">`;
  b.c.forEach((c, j) => { const bh = c ? Math.max(3, c * h / cm) : 0; s += `<rect x="${j * bw + 2}" y="${h - bh}" width="${bw - 4}" height="${bh}" class="${j === i ? 'me' : ''}"/>`; });
  s += `<line x1="0" y1="${h}" x2="${w}" y2="${h}" class="ax"/><text x="0" y="${h + 14}">0</text><text x="${w}" y="${h + 14}" text-anchor="end">${unit === '分' ? hm(mx * 60) : mx + unit}</text>`;
  return s + `<text x="${Math.min(w - 26, Math.max(26, i * bw + bw / 2))}" y="${h + 27}" text-anchor="middle" class="me">▲ あなた</text></svg>`;
}
// 日ごとの積み上げ棒（基礎学習＝濃い色・過去問＝明るい色）。vals(d)→{ippo,kq}・unit＝'sec'（時間）か ''（数）
function dayList(N, end) { const t = new Date(day(end || Date.now()) + 'T00:00:00').getTime(); return Array.from({ length: N }, (_, i) => day(t - (N - 1 - i) * 864e5)); }
function gbars(ds, vals, unit, mini) {
  const V = ds.map(d => vals(d) || { ippo: 0, kq: 0 }), mx = Math.max(1, ...V.map(o => (o.ippo || 0) + (o.kq || 0)));
  const f = x => unit === 'sec' ? hm(x) : Math.round(x) + '';
  const cols = V.map((o, i) => { const a = o.ippo || 0, b = o.kq || 0;
    return `<div title="${md(new Date(ds[i] + 'T00:00:00'))}　基礎学習 ${f(a)}・過去問 ${f(b)}">${b ? `<i class="gk" style="height:${b * 100 / mx}%"></i>` : ''}${a ? `<i class="gi" style="height:${a * 100 / mx}%"></i>` : ''}</div>`; }).join('');
  if (mini) return `<span class="gbars mini">${cols}</span>`;
  const top = unit === 'sec' ? hm(mx) : mx;
  const step = ds.length > 14 ? 7 : ds.length > 7 ? 2 : 1;
  const lab = ds.map((d, i) => `<span>${(ds.length - 1 - i) % step === 0 ? md(new Date(d + 'T00:00:00')) : ''}</span>`).join('');
  return `<div class="gbw"><span class="gmax">${top}</span><div class="gbars">${cols}</div><div class="glab">${lab}</div></div>`;
}
const gleg = () => '<span class="gleg"><i class="gi"></i>基礎学習<i class="gk"></i>過去問</span>';
function summarize(logs, META, from, to) {
  from = from || 0; to = to || Infinity;
  const R = { time: 0, days: {}, last: 0, first: 0, pages: {}, kq: {}, quiz: {}, ev: 0, lastPage: null, lastOpen: 0, nPaper: 0 };
  const arr = Object.values(logs || {}).filter(l => l && l.at >= from && l.at < to).sort((a, b) => a.at - b.at);
  const pg = id => R.pages[id] || (R.pages[id] = { s: {}, p: {}, u: {}, exit: null, time: 0, opened: 0, last: 0 });
  const addK = (q, l, src) => {
    if (!q) return;
    const k = R.kq[q] || (R.kq[q] = { first: !!l.ok, n: 0, at: l.at, src });
    k.n++; k.ok = !!l.ok; k.ch = l.ch; k.last = l.at; if (l.s) k.s = l.s; if (l.page && l.page !== 'kq') k.page = l.page;
  };
  for (const l of arr) {
    R.ev++;
    if (!R.first) R.first = l.at;
    R.last = l.at;
    const d = day(l.at);
    if (R.days[d] == null) R.days[d] = 0;
    if (l.ev === 'time') continue;  // 時間はあとで timeEst がまとめて数える
    if (l.ev === 'open' && l.page) { const p = pg(l.page); p.opened++; p.last = l.at; R.lastPage = l.page; R.lastOpen = l.at; continue; }
    if (l.ev === 'step' && l.page) {
      const p = pg(l.page), st = String(l.step);
      p.last = l.at;
      if (st.indexOf('past_') === 0) {
        const q = st.slice(5);
        if (!p.p[q]) p.p[q] = { first: !!l.ok };
        p.p[q].ok = !!l.ok; p.p[q].ch = l.ch;
        addK(q, l, 'ippo');
      } else {
        const k = l.yama + '-' + st;
        if (!p.s[k]) p.s[k] = { first: !!l.ok };
        p.s[k].ok = !!l.ok; p.s[k].ch = l.ch;
      }
      continue;
    }
    if (l.ev === 'unsure' && l.page) {
      const st = String(l.step);
      pg(l.page).u[st.indexOf('past_') === 0 ? 'p' + st.slice(5) : l.yama + '-' + st] = 1;
      continue;
    }
    if ((l.ev === 'exit_hit' || l.ev === 'exit_miss') && l.page) { pg(l.page).exit = { hit: l.ev === 'exit_hit', ok: l.ok, n: l.n }; continue; }
    if (l.ev === 'kq') { addK(l.qid, l, l.paper ? 'paper' : 'kq'); if (l.paper) R.nPaper++; continue; }
    if (l.ev === 'quiz' && l.qid) { const q = R.quiz[l.qid] || (R.quiz[l.qid] = { first: !!l.ok, n: 0 }); q.n++; q.ok = !!l.ok; }
  }
  timeEst(arr, R);
  // 回ごと・科目ごとの数
  R.nStep = 0; R.okStep = 0; R.done = 0; R.pagesDone = 0; R.subj = {};
  if (META) {
    Object.keys(META.S).forEach(k => { R.subj[k] = { done: 0, total: META.S[k].total, ok: 0, n: 0, pages: 0, pagesDone: 0, time: 0 }; });
    Object.keys(R.pages).forEach(id => {
      const m = META.P[id], p = R.pages[id];
      if (!m) return;
      let d = 0, ok = 0, n = 0;
      m.steps.forEach(k => { if (p.s[k]) { d++; n++; if (p.s[k].first) ok++; } });
      m.past.forEach(q => { if (p.p[q]) { d++; } });
      p.done = d; p.total = m.total; p.complete = d >= m.total; p.n = n; p.ok = ok;
      R.nStep += n; R.okStep += ok; R.done += d;
      if (p.complete) R.pagesDone++;
      const s = R.subj[m.subj];
      s.done += d; s.ok += ok; s.n += n; s.time += p.time; if (d) s.pages++; if (p.complete) s.pagesDone++;
    });
  }
  R.nKq = 0; R.okKq = 0;
  Object.values(R.kq).forEach(k => { R.nKq++; if (k.first) R.okKq++; });
  R.nDays = Object.keys(R.days).length;
  return R;
}

// 正答の判定（kakomon_print.js と同じ：'0'＝全員正解・2桁以上＝どれも正解）
const kqOk = (a, n) => a === '0' || String(a).split('').map(Number).indexOf(Number(n)) >= 0;
// 解説の **太字** を太字で出す（ほかは文字のまま）
const kxFmt = x => esc(x).replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
const kqStem = q => (q.t || (q.raw || '').split('\n')[0] || '').trim();

// 過去問（ippo/kq/y<回>・ippo/kx/y<回>・ippo/kimg/<回-問>）の読み込み
const KQ = { years: null, q: {}, x: {}, img: {} };
// 学生に見せる過去問は新しい5年分だけ（運営者 11/27）。古い回のデータは残す＝基礎学習の中の過去問の解説が使う
const KQ_SPAN = 5;
async function kqYears() { if (!KQ.years) { const m = await get('ippo/kqmeta'); KQ.allYears = (m && m.years) || []; KQ.years = KQ.allYears.slice(-KQ_SPAN); } return KQ.years; }
async function kqYear(y) {
  if (!KQ.q[y]) { const s = await get('ippo/kq/y' + y); KQ.q[y] = s ? (typeof s === 'string' ? JSON.parse(s) : s) : []; }
  return KQ.q[y];
}
async function kqAll() { const ys = await kqYears(); await Promise.all(ys.map(kqYear)); return ys; }
// 解くときは全部の回から出せる（11/27運営者「問題を解くときは全問題に」）＝地図・一覧・やりきるは5年のまま
async function kqEvery() { await kqYears(); await Promise.all(KQ.allYears.map(kqYear).concat([secLoad()])); return KQ.allYears; }
// ===== 科目→章→節（サイトのノートの見出し・11/27 運営者「科目→章→節をちゃんと使って」）=====
// ippo/kqsec＝{subj:[{id,name,ch:[{n,t,sec:[[節,名前]]}]}], map:{'回-問':[[科目id,章,節]]}}（_道具/kakomon_print/dump_sec.py）
const SEC = { ready: false, S: [], by: {}, map: {}, ord: {} };
async function secLoad() {
  if (SEC.ready) return SEC;
  let d = null; try { const s = await get('ippo/kqsec'); d = s ? (typeof s === 'string' ? JSON.parse(s) : s) : null; } catch (e) { d = null; }
  if (!d) return SEC;
  SEC.S = d.subj || []; SEC.map = d.map || {}; let o = 0;
  SEC.S.forEach(s => { SEC.by[s.id] = s; s.C = {}; s.ch.forEach(c => { s.C[c.n] = c; c.T = {}; c.sec.forEach(([n, t]) => { c.T[n] = t; SEC.ord[s.id + '|' + c.n + '|' + n] = o++; }); }); });
  SEC.ready = true; return SEC;
}
// 問題 → {科目id・科目名・章・章名・節・節名}（紐づけが2つある問題は先の方）
function secOf(id) {
  const m = (SEC.map[id] || [])[0]; if (!m) return null;
  const s = SEC.by[m[0]]; if (!s) return null; const c = s.C[m[1]] || { t: '', T: {} };
  return { sid: m[0], sn: s.name, ch: m[1], cht: c.t, sec: m[2], sect: c.T[m[2]] || '', k: m[0] + '|' + m[1] + '|' + m[2] };
}
const secPath = (id, sep) => { const x = secOf(id); return x ? [x.sn, `${x.ch}章 ${x.cht}`, `${x.ch}-${x.sec} ${x.sect}`].join(sep || ' › ') : ''; };
const secRank = id => { const x = secOf(id); return x ? SEC.ord[x.k] : 1e9; };
const secSort = ids => ids.slice().sort((a, b) => secRank(a) - secRank(b) || (a < b ? -1 : 1));
// 分かり具合の目安：初めの正解の割合（解いた問題の中）＋×のまま
function secLv(o) {
  if (!o.n) return { c: 'l0', t: 'まだ' };
  const r = o.f / o.n;
  if (r >= 0.8 && !o.x && o.n >= 3) return { c: 'l4', t: '◎ 身についた' };  // 1〜2問だけでは◎にしない
  if (r >= 0.6) return { c: 'l3', t: '○ だいたい' };
  if (r >= 0.4) return { c: 'l2', t: '△ あやしい' };
  return { c: 'l1', t: '× 弱い' };
}
// 学生1人の記録（summarize の R.kq）を科目→章→節に積む。all＝全部の回（false＝新しい5年分）
function secStats(R, all) {
  const yrs = all ? null : (KQ.years || []).map(String);
  const T = {}, nd = k => T[k] || (T[k] = { N: 0, n: 0, f: 0, ok: 0, x: 0, rs: 0, rn: 0, ids: [] });
  Object.keys(SEC.map).forEach(id => {
    if (yrs && yrs.indexOf(id.split('-')[0]) < 0) return;
    const x = secOf(id); if (!x) return;
    const k = R.kq[id], [y, n] = id.split('-'), q = (KQ.q[y] || []).find(z => String(z.n) === n);
    [x.sid, x.sid + '|' + x.ch, x.k].forEach(key => {
      const o = nd(key); o.N++; o.ids.push(id);
      if (q && q.r != null) { o.rs += q.r; o.rn++; }
      if (k) { o.n++; if (k.first) o.f++; if (k.ok) o.ok++; else o.x++; }
    });
  });
  return T;
}
const SECV = { all: false };
// 分析の表：上に「見直す節」・下に科目→章→節（押すと開く）。問題の丸を押すと onq(id)
function secTreeHtml(R) {
  if (!SEC.ready) return '<p class="mut">科目→章→節の表を読み込めませんでした。</p>';
  const T = secStats(R, SECV.all), pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
  const cell = o => { const lv = secLv(o); return `<td class="n">${o.n} / ${o.N}</td><td class="n">${o.n ? pc(o.f, o.n) + '%' : '—'}</td><td class="n">${o.x || ''}</td><td class="n mut">${o.rn ? Math.round(o.rs / o.rn) + '%' : ''}</td><td><span class="lv ${lv.c}">${lv.t}</span></td>`; };
  const bar = o => `<i class="sbar" title="解いた ${o.n} / ${o.N}"><i class="ok" style="width:${pc(o.f, o.N)}%"></i><i class="ng" style="width:${pc(o.n - o.f, o.N)}%"></i></i>`;
  const chip = id => { const k = R.kq[id], [y, n] = id.split('-'); return `<i class="qc ${k ? (k.ok ? 's1' : 's2') : ''}" data-sq="${id}" title="第${y}回 問${n}${k ? (k.first ? '　初めから正解' : k.ok ? '　初めは×・今は○' : '　×のまま') : '　まだ'}">${y}-${n}</i>`; };
  const head = t => `<tr><th>${t}</th><th class="n">解いた</th><th class="n">初めの正解</th><th class="n">×のまま</th><th class="n">みんなの正答率</th><th>分かり具合</th></tr>`;
  let h = `<div class="secv"><div class="row"><span class="seg" id="secAll"><button data-a="0" class="${SECV.all ? '' : 'on'}">過去5年分</button><button data-a="1" class="${SECV.all ? 'on' : ''}">全部の回</button></span>
    <span class="mut">分け方＝国試ノートの 科目 → 章 → 節。「初めの正解」＝初めて解いたときに正解だった割合。「みんなの正答率」＝受験生が初めて解いたときの正答率。</span></div>`;
  // 見直す節：解いた2問以上で、初めの正解が6割未満か×が残っている。初めの正解の低い順（同じなら、みんなの正答率が高い＝落とせない順）
  const av = o => o.rn ? o.rs / o.rn : 0;
  const weak = Object.entries(T).filter(([k, o]) => k.split('|').length === 3 && o.n >= 2 && (o.f / o.n < 0.6 || o.x))
    .sort((a, b) => a[1].f / a[1].n - b[1].f / b[1].n || av(b[1]) - av(a[1])).slice(0, 12);
  h += '<h3>見直す節（解いた2問以上で、初めの正解が6割未満か×が残っている所・低い順に12まで）</h3>';
  h += weak.length ? '<table class="sect">' + head('科目 › 章 › 節') + weak.map(([k, o]) => { const [sid, c, n] = k.split('|'), s = SEC.by[sid], ch = s.C[c]; return `<tr><td>${esc(s.name)} › ${c}章 ${esc(ch.t)} › <b>${c}-${n} ${esc(ch.T[n])}</b><div class="qcs">${o.ids.map(chip).join('')}</div></td>${cell(o)}</tr>`; }).join('') + '</table>'
    : '<p class="mut">いまは当てはまる節はありません（解いた数が増えると出ます）。</p>';
  h += '<h3>科目 → 章 → 節（科目を押すと章と節が開く）</h3><div class="stree">';
  SEC.S.forEach(s => {
    const o = T[s.id]; if (!o) return;
    const lv = secLv(o);
    h += `<details class="ss"><summary><b>${esc(s.name)}</b>${bar(o)}<span class="num">解いた ${o.n} / ${o.N}</span><span class="num">${o.n ? '初めの正解 ' + pc(o.f, o.n) + '%' : ''}</span><span class="lv ${lv.c}">${lv.t}</span>${o.x ? `<span class="xn">×のまま ${o.x}</span>` : ''}</summary>`;
    h += '<table class="sect">' + head('章 › 節');
    s.ch.forEach(c => {
      const oc = T[s.id + '|' + c.n]; if (!oc) return;
      h += `<tr class="chr"><td><b>${c.n}章 ${esc(c.t)}</b></td>${cell(oc)}</tr>`;
      c.sec.forEach(([n, t]) => { const os = T[s.id + '|' + c.n + '|' + n]; if (!os) return;
        h += `<tr><td class="sn">${c.n}-${n} ${esc(t)}<div class="qcs">${os.ids.map(chip).join('')}</div></td>${cell(os)}</tr>`; });
    });
    h += '</table></details>';
  });
  return h + '</div><p class="mut">丸＝問題（緑＝今は正解・赤＝×のまま・白＝まだ）。押すとその問題が開きます。分かり具合＝◎ 3問以上解いて初めの正解8割以上・×なし・○ 6割以上・△ 4割以上・× 4割未満。</p></div>';
}
function secTreeBind(box, redraw, onq) {
  const a = box.querySelector('#secAll'); if (a) a.onclick = e => { const b = e.target.closest('[data-a]'); if (b) { SECV.all = b.dataset.a === '1'; redraw(); } };
  box.querySelectorAll('[data-sq]').forEach(c => c.onclick = e => { e.preventDefault(); e.stopPropagation(); onq(c.dataset.sq); });
}
const kqIn5 = id => !!KQ.years && KQ.years.map(String).indexOf(String(id).split('-')[0]) >= 0;
// 過去問の中の切り替え（解く／地図・一覧）
// 絵（SVG・線画）。絵文字は端末によって化けるので使わない（11/27）
const IC = {
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  check: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 3h6v3H9z"/><path d="M8 13l3 3 5-6"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  book: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 21V5"/>',
  scan: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><circle cx="12" cy="12" r="3.2"/>',
  quiz: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 9l2 2 4-4M8 16h8"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  map: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M7 14h10v7H7z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M9 20h6M12 16v4"/>',
  redo: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  trend: '<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
};
// ページの頭（11/27 運営者「ほかのページもホームと同じように」）＝印・小見出し・題・説明・右に輪
const ringHtml = (p, top, bot) => `<div class="pring"><span class="ring" style="--p:${p}"><b class="num">${p}<small>%</small></b></span><span>${top}${bot ? '<br>' + bot : ''}</span></div>`;
const phead = (icon, kick, title, lead, side, slim) => `<header class="phero${slim ? ' slim' : ''}"><span class="pic">${ic(icon)}</span><div class="ptx">${kick ? `<span class="kick">${kick}</span>` : ''}<h1>${title}</h1>${lead ? `<p>${lead}</p>` : ''}</div>${side || ''}</header>`;
const ic = (k, c) => `<svg class="ic${c ? ' ' + c : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;
// ===== 配布資料（12-25運営者「配布資料とかすべてを掲示していける場所」）=====
// 一覧＝ippo/docs/<id> {t 題, note, name ファイル名, size, at}・中身＝ippo/docfile/<id>（PDFの base64）。
// 模試の結果なども入るので、この公開リポジトリにはPDFを置かない。読めるのは参加者と先生だけ・中身は開いた時だけ読む
const DOCURL = {};
const docSort = D => Object.entries(D || {}).map(([id, d]) => Object.assign({ id }, d)).sort((a, b) => (b.at || 0) - (a.at || 0));
const docSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round((n || 0) / 1024)) + 'KB';
async function docUrl(id) {
  if (DOCURL[id]) return DOCURL[id];
  const s = await get('ippo/docfile/' + id);
  if (!s) throw new Error('資料が見つかりません');
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return DOCURL[id] = URL.createObjectURL(new Blob([u], { type: 'application/pdf' }));
}
const docRow = (d, extra) => `<div class="card docr"><span class="dic">${ic('file')}</span><div class="dtx"><b>${esc(d.t)}</b>${d.note ? `<span>${esc(d.note)}</span>` : ''}<span class="mut">${md(d.at)} 掲示・PDF ${docSize(d.size)}</span><span class="derr" hidden></span></div><div class="dbt"><button class="btn sm" data-dopen="${d.id}">開く</button><button class="btn sub sm" data-ddl="${d.id}">保存</button>${extra || ''}</div></div>`;
// 開く＝新しい窓を押した瞬間に開けておく（読み込んだ後だとスマホが窓を止める）
async function docClick(e, D) {
  const b = e.target.closest('[data-dopen],[data-ddl]'); if (!b) return;
  const id = b.dataset.dopen || b.dataset.ddl, d = D[id], er = b.closest('.docr').querySelector('.derr'), tx = b.textContent;
  const w = b.dataset.dopen ? window.open('', '_blank') : null;
  if (w) w.document.write('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:20px">読み込み中…</p>');
  b.disabled = true; b.textContent = '読み込み中'; er.hidden = true;
  try {
    const u = await docUrl(id);
    if (w) w.location.replace(u);
    else { const a = document.createElement('a'); a.href = u; a.download = d.name || d.t + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (x) { if (w) w.close(); er.textContent = '開けませんでした。電波のよい所でもう一度押してください。'; er.hidden = false; }
  b.disabled = false; b.textContent = tx;
}
const kqSwitch = cur => `<div class="ksw"><a href="#drill" class="${cur === 'drill' ? 'on' : ''}">${ic('pen')}問題を解く</a><a href="#kq" class="${cur === 'kq' ? 'on' : ''}">${ic('quiz')}一覧から選ぶ（過去5年）</a></div>`;
async function kqGet(id) { const [y, n] = id.split('-'); const qs = await kqYear(y); return qs.find(q => String(q.n) === String(n)) || null; }
// 過去問の解説：はじめの全体の解説（ippo/kxs）だけ出す。選択肢ごとの解説（ippo/kx の全文）は先生が公開するまで出さない
// （11/27 運営者「各設問枝の解答まではださず、さいしょの全体の解説だけ」）＝ippo/config/kxOpen。DBのルールでも止めてある
const kxOpen = () => typeof CONFIG !== 'undefined' && !!(CONFIG && CONFIG.kxOpen);
const KX_LOCK = '<div class="kxlock"><b>選択肢ごとの解説は、まだ公開していません</b><span>ほかの選択肢がなぜ違うのかは、教科書・ノートで自分で調べてみよう。先生が時期を見て公開します。</span></div>';
const kxBox = x => (x ? kxFmt(x) : '解説はまだありません。') + (kxOpen() ? '' : KX_LOCK);
async function kxGet(id) {
  const [y, n] = id.split('-'), full = kxOpen(), k = (full ? '' : 's') + y;
  if (!KQ.x[k]) { const s = await get((full ? 'ippo/kx/y' : 'ippo/kxs/y') + y); KQ.x[k] = s ? (typeof s === 'string' ? JSON.parse(s) : s) : {}; }
  return KQ.x[k][n] || '';
}
async function kimgGet(id) { if (!(id in KQ.img)) KQ.img[id] = (await get('ippo/kimg/' + id)) || ''; return KQ.img[id]; }

// 問題1問のHTML（問題文・図・a〜e・選択肢）。choices=true で選択肢をボタンにする
async function kqHtml(id, q, buttons) {
  let h = `<div class="kq-src">第${esc(id.split('-')[0])}回 問${esc(id.split('-')[1])}　${esc(q.s || '')}${q.r != null ? `　<span class="mut">受験生の初回正答率 ${q.r}%</span>` : ''}</div>`;
  h += `<p class="kq-t">${esc(q.t || q.raw || '')}</p>`;
  if (q.im) { const src = await kimgGet(id); if (src) h += `<img class="kq-img" src="${src}" alt="図">`; }
  if (q.st) h += '<ol class="kq-st">' + q.st.map((s, i) => `<li><i>${'abcde'[i]}.</i> ${esc(s)}</li>`).join('') + '</ol>';
  const cs = q.c && q.c.length ? q.c : ['', '', '', '', ''];
  h += '<div class="kq-ch">' + cs.map((c, i) => buttons
    ? `<button class="ch" data-n="${i + 1}"><i>${i + 1}</i><span>${esc(c)}</span></button>`
    : `<div class="ch"><i>${i + 1}</i><span>${esc(c)}</span></div>`).join('') + '</div>';
  return h;
}

// 小さな窓
function modal(html, onclose) {
  let bg = $('#modal');
  if (!bg) { bg = document.createElement('div'); bg.id = 'modal'; document.body.appendChild(bg); }
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal"><button class="modal-x" aria-label="閉じる">×</button><div class="modal-body">${html}</div></div>`;
  bg.hidden = false;
  const close = () => { bg.hidden = true; bg.innerHTML = ''; if (onclose) onclose(); };
  bg.querySelector('.modal-x').onclick = close;
  bg.onclick = e => { if (e.target === bg) close(); };
  return bg.querySelector('.modal-body');
}

async function showKx(id) {
  const body = modal('<p class="mut">読み込み中…</p>');
  try {
    const q = await kqGet(id), x = await kxGet(id);
    if (!q) { body.innerHTML = '<p>この問題は見つかりませんでした。</p>'; return; }
    body.innerHTML = (await kqHtml(id, q, false)) + `<p class="kq-ans">正答：${esc(q.a === '0' ? '全員正解' : q.a.split('').join('・'))}</p>`
      + (x ? `<div class="kx">${kxFmt(x)}</div>` : '<p class="mut">解説はまだありません。</p>') + (kxOpen() ? '' : KX_LOCK) + askBtn(id);
  } catch (e) { body.innerHTML = '<p>読み込めませんでした：' + esc(e.message) + '</p>'; }
}

// ===== 先生に質問（11/27 運営者「質問したい問題があれば押せるボタン・教員側のホームに表示・補講や個別対応に」）=====
// 学生：ippo/ask/<uid>/<id> = {qid, note, at}。先生が対応したら ippo/askdone/<uid>/<id> = {by, at, memo}
let ASK = null;  // {q:{id:{qid,note,at}}, d:{id:{at}}}。学生の画面で入った時だけ student.js が作る
const askMd = t => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
function askOf(qid) {
  const L = Object.entries((ASK && ASK.q) || {}).filter(([, a]) => a && a.qid === qid).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  return L.length ? Object.assign({ id: L[L.length - 1][0], done: ASK.d[L[L.length - 1][0]] || null }, L[L.length - 1][1]) : null;
}
function askInner(qid) {
  const a = askOf(qid);
  if (a && !a.done) return `<span class="askst">質問済み（${askMd(a.at)}）・先生の対応を待っています${a.note ? '<br><span class="mut">「' + esc(a.note) + '」</span>' : ''}</span><button class="btn sub sm" data-ask-act="del" data-ask-id="${a.id}">取り消す</button>`;
  return (a ? `<span class="askst ok">先生が対応しました（${askMd(a.done.at)}）</span>` : '')
    + `<button class="btn sub sm" data-ask-act="open">${ic('pen')}<span>${a ? 'もう一度先生に質問する' : 'この問題を先生に質問する'}</span></button>`;
}
function askBtn(qid) { return ASK ? `<div class="askw" data-askw="${esc(qid)}">${askInner(qid)}</div>` : ''; }
function askRefresh() { $$('[data-askw]').forEach(el => { if (!el.querySelector('textarea')) el.innerHTML = askInner(el.dataset.askw); }); }
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-ask-act]'); if (!b || !ASK) return;
  const w = b.closest('[data-askw]'), qid = w.dataset.askw, act = b.dataset.askAct;
  if (act === 'open') {
    w.innerHTML = `<div class="askf"><label>どこが分からないか（書かなくても送れます）<textarea maxlength="300" rows="3" placeholder="例：選択肢3がなぜ違うのか分からない"></textarea></label>
      <div class="row"><button class="btn sm" data-ask-act="send">先生に送る</button><button class="btn sub sm" data-ask-act="close">やめる</button></div></div>`;
    w.querySelector('textarea').focus();
  } else if (act === 'close') { w.innerHTML = askInner(qid); }
  else if (act === 'send') {
    const note = w.querySelector('textarea').value.trim().slice(0, 300);
    b.disabled = true;
    const o = { qid, at: TS }; if (note) o.note = note;
    try {
      await db.ref('ippo/ask/' + UID).push().set(o);
      log({ ev: 'ask', qid });
      w.innerHTML = askInner(qid);
    } catch (er) { b.disabled = false; alert('送れませんでした：' + er.message); }
  } else if (act === 'del') {
    if (!confirm('この質問を取り消しますか？')) return;
    await db.ref('ippo/ask/' + UID + '/' + b.dataset.askId).remove().catch(er => alert('取り消せませんでした：' + er.message));
  }
});

// ===== 作業報告の課題（ippo/config/sets・学生と先生で同じ数え方・2026-12-25） =====
// {id,title,from,due,days:[{d,t,ids}]} か {id,title,y:26}（その回の200問を20問ずつ）
function setList(cfg) {
  return Object.values((cfg && cfg.sets) || {}).filter(s => s && s.id).map(s => {
    const days = s.y ? Array.from({ length: 10 }, (_, i) => ({ t: (i * 20 + 1) + '〜' + (i * 20 + 20), ids: Array.from({ length: 20 }, (_, j) => s.y + '-' + (i * 20 + j + 1)) })) : Object.values(s.days || {});
    return Object.assign({}, s, { days, ids: days.reduce((a, d) => a.concat(d.ids), []) });
  });
}
// 1問ずつの今：{ok,e,w,at}。○×は、始める日より後の過去問の記録（アプリで解いた分・紙・作業報告）のいちばん新しい物。first＝最初の○×
function setProg(S, logs) {
  const q = {}, tk = {}, st = S.from ? +new Date(S.from + 'T00:00:00') : 0, has = new Set(S.ids);
  Object.values(logs || {}).filter(l => l && has.has(l.qid) && (l.st === S.id || l.at >= st)).sort((a, b) => a.at - b.at).forEach(l => {
    if (l.ev === 'kq') q[l.qid] = Object.assign(q[l.qid] || { first: l.ok ? 1 : 0, e: 0, w: 0 }, { ok: l.ok ? 1 : 0, at: l.at });
    else if (l.ev === 'tk') tk[l.qid] = l;
  });
  Object.keys(tk).forEach(id => { if (q[id]) { q[id].e = tk[id].e ? 1 : 0; q[id].w = tk[id].w ? 1 : 0; } });
  const v = Object.values(q), c = f => v.filter(f).length;
  return { q, n: v.length, ok: c(x => x.first), e: c(x => x.e), w: c(x => x.w), days: S.days.filter(d => d.ids.every(id => q[id])).length };
}

// ===== 課題の進み（学生と先生で同じ数え方・2026-12-25 共通に移した） =====
// 課題の形：pages＝基礎学習の回／kqn・kqs＝過去問の数／ids＝問題の一覧／book＝テキストに書き込む（set で adone の記録とつなぐ）／from＝始める日
function asgProg(a, R, logs) {
  const pages = a.pages || [], ids = a.ids || [];
  const st = a.from ? +new Date(a.from + 'T00:00:00') : (a.at || 0);
  const pd = pages.filter(id => R.pages[id] && META.P[id] && R.pages[id].done >= META.P[id].total).length;
  let kqd = 0;
  if (a.kqn) kqd = Object.keys(R.kq).filter(q => R.kq[q].last >= st && (!a.kqs || kqIn(R.kq[q], a.kqs))).length;
  const did = ids.filter(q => R.kq[q] && R.kq[q].last >= st), idd = did.length, idok = did.filter(q => R.kq[q].ok).length;
  const bk = a.book && a.set ? Object.values(logs || {}).filter(l => l && l.ev === 'adone' && l.aid === a.set).sort((x, y) => y.at - x.at)[0] || null : null;
  const tot = pages.length + (a.kqn ? 1 : 0) + (ids.length ? 1 : 0) + (a.book ? 1 : 0);
  const dn = pd + (a.kqn && kqd >= a.kqn ? 1 : 0) + (ids.length && idd >= ids.length ? 1 : 0) + (bk ? 1 : 0);
  return { pd, kqd, idd, idok, left: ids.filter(q => did.indexOf(q) < 0), bk, wait: !!a.from && a.from > day(Date.now()), any: pd + kqd + idd > 0 || !!bk, done: tot > 0 && dn >= tot };
}
function kqIn(k, list) {
  if (k.s) return list.indexOf(k.s) >= 0;
  const m = k.page && META.P[k.page];
  return !!m && META.S[m.subj].kq.some(s => list.indexOf(s) >= 0);
}
