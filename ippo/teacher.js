// 国家試験過去問対策アプリ（2年生用）先生の画面。全体（学年の様子・一覧／ます目・模試の前後の分析）・学生ごと・課題・登録した学生・設定。
// 形は学生の画面と同じ（左の目次・上の帯）。
// 読むのは ippo/ 全部と students・exams・responses（先生だけが読める）。学生の名前は students の name（学籍番号）で出す。
let ME = null, META = null, STU = {}, MEM = {}, APP = {}, LOGALL = {}, ASG = {}, DRAFT = {}, CFG = {}, EXAMS = {};
const RESP = {};

inAppNote($('#inappNote'));
auth.onAuthStateChanged(async user => {
  if (!user) { $('#scrLogin').classList.remove('hidden'); $('#scrMain').classList.add('hidden'); return; }
  const t = await db.ref('teachers/' + user.uid).once('value').catch(() => null);
  if (!t || !t.exists()) { await auth.signOut(); alert('先生のリストに入っているアカウントだけが使えます'); return; }
  ME = user;
  $('#scrLogin').classList.add('hidden'); $('#scrMain').classList.remove('hidden');
  $('#who').textContent = user.email;
  $('#tab-all').innerHTML = '<p class="mut">読み込み中…</p>';
  try { await loadAll(); } catch (e) { $('#tab-all').innerHTML = '<p>読み込めませんでした：' + esc(e.message) + '</p>'; return; }
  // 参加者・申し込み・同意は開いた後に届く＝届いたら今のページを描き直す（11/27 運営者「登録している学生いるのに地図が空」）
  db.ref('ippo/members').on('value', s => { MEM = s.val() || {}; writeRank(); renderFacts(); redraw(); });
  db.ref('ippo/apply').on('value', s => { APP = s.val() || {}; renderFacts(); if (cur() === 'mem') renderMem(); });
  db.ref('ippo/consent').on('value', s => { CONS = s.val() || {}; redraw(); });
  db.ref('ippo/ask').on('value', s => { ASKALL = s.val() || {}; renderFacts(); if (cur() !== 'task' && cur() !== 'cfg') redraw(); });
  db.ref('ippo/askdone').on('value', s => { ASKDONE = s.val() || {}; renderFacts(); if (cur() !== 'task' && cur() !== 'cfg') redraw(); });
  loadMock();
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) location.hash = b.dataset.t; });
  window.addEventListener('hashchange', route);
  route();
});

// 同意（AI分析）：学生ごとの最新の1件。画像（ippo/consentimg）は「証拠」を押したときだけ読む
let CONS = {};
function consOf(u) { const L = Object.entries(CONS[u] || {}).map(([id, c]) => Object.assign({ id }, c)).sort((a, b) => (a.at || 0) - (b.at || 0)); return L.length ? Object.assign(L[L.length - 1], { n: L.length }) : null; }
function consCell(u) {
  const c = consOf(u); if (!c) return '<td class="mut">未回答</td><td></td>';
  return `<td>${c.ai ? '<b>同意</b>' : '同意しない'}${c.n > 1 ? ' <span class="mut">（' + c.n + '回目）</span>' : ''}<br><span class="mut">${esc(c.name || '')}・${md(c.at)}</span></td><td><button class="btn sub sm" data-cimg="${u}/${c.id}">証拠</button></td>`;
}
async function consImg(path) {
  const w = window.open('', '_blank'); if (!w) return alert('新しい窓を開けませんでした');
  w.document.write('<p style="font-family:sans-serif">読み込み中…</p>');
  const img = await get('ippo/consentimg/' + path).catch(() => null);
  w.document.open(); w.document.write(img ? `<!doctype html><meta charset="utf-8"><title>同意の証拠</title><body style="margin:0;background:#888"><img src="${img}" style="display:block;max-width:100%;margin:10px auto;background:#fff"></body>` : '<p>画像がありません</p>'); w.document.close();
}

async function loadAll() {
  LOAD_AT = Date.now();
  const [idx, stu, lg, asg, dr, cfg, ex] = await Promise.all(['ippo/index', 'students', 'ippo/log', 'ippo/assign', 'ippo/draft', 'ippo/config', 'exams'].map(p => get(p).catch(() => null)));
  META = buildMeta(typeof idx === 'string' ? JSON.parse(idx) : idx);
  STU = stu || {}; LOGALL = lg || {}; ASG = asg || {}; DRAFT = dr || {}; CFG = cfg || {}; EXAMS = ex || {};
  await kqEvery().catch(() => null);
}
// 過去問の科目（11/27 運営者「「ほか」ってなに？」＝基礎学習の回の中で解いた過去問は記録に科目が無かった）
function kSubj(id, k) {
  if (k && k.s) return k.s;
  const [y, n] = String(id).split('-'); const q = (KQ.q[y] || []).find(x => String(x.n) === n);
  if (q && q.s) return q.s;
  return (k && k.page && META && META.P[k.page]) ? META.P[k.page].sname : '科目不明';
}
// 先生の画面に出す名前＝同意で学生が入れた名前（学籍番号）。名前は先生だけが読める所にあり、AIの下書きには渡さない（ippo2_ai_draft.py が止める）
const nmx = uid => { const c = consOf(uid); return c && c.name ? c.name + '（' + nm(uid) + '）' : nm(uid); };
async function reloadLogs() { const t = Date.now(); LOGALL = (await get('ippo/log')) || {}; LOAD_AT = t; ASG = (await get('ippo/assign')) || {}; DRAFT = (await get('ippo/draft')) || {}; writeRank(); }

// 12/01 運営者「一目で全体を把握するもの」と「1人を詳しく見るもの」の2つに＝全体・学生ごと＋課題・登録した学生・設定。
// 古い入口（全体の地図 map・取り組み act・伸び gain）のハッシュで来たら全体へ。
const TT = ['all', 'stu', 'task', 'mem', 'cfg'];
const cur = () => { const t = location.hash.replace('#', '').split('/')[0]; return TT.indexOf(t) >= 0 ? t : 'all'; };
const hashU = () => location.hash.replace('#', '').split('/')[1] || '';
// 課題と設定は書きかけを消さないよう描き直さない
function redraw() {
  const t = cur();
  if (t === 'all') renderAll(); else if (t === 'stu') renderStu(); else if (t === 'mem') renderMem();
}
function route() {
  const t = cur();
  if (location.hash && location.hash.replace('#', '').split('/')[0] !== t) { history.replaceState(null, '', '#' + t); }
  TT.forEach(k => $('#tab-' + k).classList.toggle('hidden', k !== t));
  ({ all: renderAll, stu: renderStu, task: renderTask, mem: renderMem, cfg: renderCfg })[t]();
  renderFacts();
  $('#main').scrollTop = 0;
}

// ===== 順位のもと（12/01）=====
// 先生の画面で記録を読み込んだら、参加者全員の値を「名前なし・大きい順に並べ替えた配列」で ippo/rank に置く。学生は自分の値を同じ時点・同じ式で出して比べる。
// at は読み込みを始めた時刻の5分前（書き込みが届くまでの遅れの分をよける）
let LOAD_AT = 0, RANK_DONE = 0;
function writeRank() {
  if (!META || !LOAD_AT || RANK_DONE === LOAD_AT) return;
  const ms = memUids(); if (!ms.length) return;
  RANK_DONE = LOAD_AT;
  const at = LOAD_AT - 5 * 60e3, o = { at, n: ms.length, d7: {}, all: {} };
  const V = ms.map(u => rankVals(LOGALL[u], META, at));
  ['d7', 'all'].forEach(p => Object.keys(RANK_KEYS).forEach(k => { o[p][k] = V.map(v => v[p][k]).sort((a, b) => b - a); }));
  db.ref('ippo/rank').set(o).catch(e => console.warn('順位のもとを書けませんでした', e.message));
}

// 上の帯と左の目次の数
function renderFacts() {
  if (!META) return;
  const wk = Date.now() - 7 * 864e5, ms = memUids();
  let act = 0, kq = 0, paper = 0;
  ms.forEach(u => { const R = summarize(LOGALL[u], META, wk); if (R.ev) act++; kq += R.nKq; paper += R.nPaper; });
  const ap = Object.keys(APP).filter(u => !MEM[u]).length, dr = Object.keys(DRAFT).filter(u => MEM[u]).length;
  const tg = CFG.target, dl = tg && tg.date ? Math.ceil((new Date(tg.date + 'T00:00:00') - new Date(day(Date.now()) + 'T00:00:00')) / 864e5) : null;
  const aq = askOpenN();
  $('#facts').innerHTML = (aq ? `<span class="hot">質問の対応待ち<b>${aq}</b>件</span>` : '') + `<span>参加<b>${ms.length}</b>人</span><span>この1週間に動いた<b>${act}</b>人</span><span>この1週間の過去問<b>${kq}</b>問（紙 ${paper}）</span>`
    + (ap ? `<span class="hot">申し込み待ち<b>${ap}</b>人</span>` : '') + (dl != null && dl >= 0 ? `<span>${esc(tg.name || '目標')}まで<b>${dl}</b>日</span>` : '');
  const t = cur();
  const v = (k, label, em, cls, icn) => `<button class="v top1${t === k ? ' on' : ''}" data-t="${k}">${ic(icn)}<span>${label}</span>${em ? `<em class="${cls || ''}">${em}</em>` : ''}</button>`;
  $('#tabs').innerHTML = '<h3>学生を見る</h3>' + v('all', '全体', aq ? '質問' + aq : (ms.length ? ms.length + '人' : ''), aq ? 'hot' : '', 'map') + v('stu', '学生ごと', act ? act + '人' : '', '', 'chart')
    + '<h3>動かす</h3>' + v('mem', '登録した学生', ap ? '待ち' + ap : (ms.length ? ms.length + '人' : ''), ap ? 'hot' : '', 'users') + v('task', '課題', dr ? 'AI' + dr : '', '', 'target') + v('cfg', '設定', '', '', 'gear')
    + (dl != null && dl >= 0 ? `<div class="count"><div class="lab">${esc(tg.name || '目標')}（${esc(tg.date)}）まで</div><div class="d">あと ${dl} 日</div></div>` : '');
}

// ===== 全体の地図（学生×一歩ずつの回） =====
// ます目＝回。薄い緑＝開いた・緑＝半分より先・濃い緑＝終わった。右に過去問（解いた・初めの正解・紙）と最後の日。
// ===== 学生からの質問（11/27 運営者「教員側のアプリのホームに表示されて、各先生方が補講とか個別対応できるように」）=====
let ASKALL = {}, ASKDONE = {};
function askList() {
  const L = [];
  Object.entries(ASKALL).forEach(([u, o]) => Object.entries(o || {}).forEach(([id, a]) => { if (a && a.qid) L.push(Object.assign({ u, id, done: (ASKDONE[u] || {})[id] || null }, a)); }));
  return L.sort((a, b) => (b.at || 0) - (a.at || 0));
}
const askOpenN = () => askList().filter(a => !a.done).length;
function askBoxHtml(u) {
  const L = askList().filter(a => !u || a.u === u), op = L.filter(a => !a.done), dn = L.filter(a => a.done).sort((a, b) => b.done.at - a.done.at);
  let h = `<div class="askbox${op.length ? ' hot' : ''}"><h2>学生からの質問　<span>${op.length ? '対応待ち ' + op.length + '件' : '対応待ちはありません'}</span></h2>`;
  if (!L.length) return h + '<p class="mut">学生が過去問の解説の下の「この問題を先生に質問する」を押すと、ここに出ます。</p></div>';
  const by = {}; op.forEach(a => (by[a.qid] = by[a.qid] || new Set()).add(a.u));
  const many = Object.entries(by).filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size);
  if (many.length) h += '<p class="askmany">同じ問題に複数の質問（補講の候補）：' + many.map(([q, s]) => `<button class="lnk" data-kx="${esc(q)}">${esc(qn(q))}</button>（${s.size}人）`).join('　') + '</p>';
  const row = (a, done) => `<tr><td>${esc(nmx(a.u))}</td><td class="nw"><button class="lnk" data-kx="${esc(a.qid)}">${esc(qn(a.qid))}</button><br><span class="mut">${esc(kSubj(a.qid))}</span></td><td>${a.note ? esc(a.note) : '<span class="mut">（書いていない）</span>'}</td><td class="nw">${askMd(a.at)}</td>`
    + (done ? `<td>${esc((a.done.by || '').split('@')[0])} ${askMd(a.done.at)}${a.done.memo ? '<br>' + esc(a.done.memo) : ''}</td><td class="nw"><button class="btn sub sm" data-askundo="${a.u}/${a.id}">戻す</button></td>`
      : `<td class="nw"><button class="btn sm" data-askdone="${a.u}/${a.id}">対応した</button></td>`) + '</tr>';
  if (op.length) h += '<div class="tw"><table><tr><th>学生</th><th>問題</th><th>分からない所</th><th>送った日</th><th></th></tr>' + op.map(a => row(a, false)).join('') + '</table></div>';
  if (dn.length) h += `<details><summary>対応した質問（${dn.length}件${dn.length > 20 ? '・新しい20件を表示' : ''}）</summary><div class="tw"><table><tr><th>学生</th><th>問題</th><th>分からない所</th><th>送った日</th><th>対応</th><th></th></tr>` + dn.slice(0, 20).map(a => row(a, true)).join('') + '</table></div></details>';
  return h + '<p class="mut">問題を押すと問題と解説が出ます。「対応した」を押すと学生の画面に「先生が対応しました」と出ます（メモは学生にも見えます）。</p></div>';
}
function askBind() {
  $$('.askbox [data-kx]').forEach(b => b.onclick = () => showKx(b.dataset.kx));
  $$('.askbox [data-askdone]').forEach(b => b.onclick = async () => {
    const memo = prompt('メモ（なくてもよい・学生にも見えます）例：12/3の補講で説明', ''); if (memo === null) return;
    const o = { by: ME.email, at: TS }; if (memo.trim()) o.memo = memo.trim().slice(0, 200);
    await db.ref('ippo/askdone/' + b.dataset.askdone).set(o).catch(e => alert('書けませんでした：' + e.message));
  });
  $$('.askbox [data-askundo]').forEach(b => b.onclick = async () => {
    if (!confirm('「対応した」を取り消しますか？')) return;
    await db.ref('ippo/askdone/' + b.dataset.askundo).remove().catch(e => alert('消せませんでした：' + e.message));
  });
}
// ===== 全体（12/01 運営者「一目で学生の状況を全体把握できるもの」）=====
// 上＝学年の日ごとの棒（基礎学習と過去問の色分け・7/14/30日）・1人1行の一覧（並べ替え・止まっている学生に色・14日のミニ棒）。
// 一覧とます目（学生×基礎学習の回）は切り替え。下に過去問の科目ごと・模試の前後の分析（畳む）。
const OV = { per: 14, unit: 'sec', view: 'list', sort: 'last', dir: -1 };
let MOCK = null;  // {list:[古い模試, 新しい模試]}＝日付のある模試の新しい2つ
async function loadMock() {
  const el = examList().filter(e => e.date).slice(0, 2).reverse();
  await Promise.all(el.map(e => resp(e.k))).catch(() => null);
  MOCK = { list: el };
  if (cur() === 'all' || cur() === 'stu') redraw();
}
function mockOf(u) {
  if (!MOCK || !MOCK.list.length) return null;
  const s = MOCK.list.map(e => score(e.k, u));
  return s.some(Boolean) ? s : null;
}
function ovRow(u, now) {
  const R = summarize(LOGALL[u], META), W = summarize(LOGALL[u], META, now - 7 * 864e5), a = assignStat(u, R);
  const mk = mockOf(u), aq = askList().filter(x => x.u === u && !x.done).length;
  const idle = R.last ? Math.floor((now - R.last) / 864e5) : 9999;
  return { u, R, W, a, aq, mk, idle, sp: R.nStep ? pct(R.okStep, R.nStep) : -1, kp: R.nKq ? pct(R.okKq, R.nKq) : -1,
    gain: mk && mk[0] && mk[1] ? mk[1].p - mk[0].p : null };
}
const OV_SORT = {
  name: r => nm(r.u), last: r => r.R.last || 0, w7: r => r.W.time, pages: r => r.R.pagesDone, step: r => r.R.nStep, sp: r => r.sp,
  kq: r => r.R.nKq, kp: r => r.kp, task: r => r.a.n ? r.a.done / r.a.n : -1, mock: r => r.gain == null ? -999 : r.gain, ask: r => r.aq,
};
const lowP = (p, n) => n >= 10 && p >= 0 && p < 50;
// 学生×基礎学習の回のます目（uids の行だけ）
function gridHtml(uids, link) {
  let h = '<div class="tw"><table class="hm"><tr><th></th>';
  META.list.forEach((k, i) => { h += (i ? '<th></th>' : '') + `<th colspan="${META.S[k].pages.length}" title="${esc(META.S[k].name)}">${esc(META.S[k].name.slice(0, Math.max(2, META.S[k].pages.length)))}</th>`; });
  h += '<th class="k">終わった回</th><th class="k">過去問</th><th class="k">初めの正解</th><th class="k">紙</th><th class="k">時間</th><th class="k">最後</th></tr>';
  uids.forEach(u => {
    const R = summarize(LOGALL[u], META);
    h += `<tr><td class="nm"${link ? ` data-u="${u}"` : ''}>${esc(nmx(u))}</td>`;
    META.list.forEach((k, i) => {
      if (i) h += '<td class="gap"></td>';
      META.S[k].pages.forEach(pg => {
        const p = R.pages[pg.id], m = META.P[pg.id];
        const c = !p || !(p.done || p.opened) ? '' : p.complete ? 'p3' : p.done * 2 >= m.total ? 'p2' : 'p1';
        h += `<td class="c"><i class="${c}" title="${esc(m.sname)} 第${m.no}回 ${esc(m.title)}${p ? '　' + (p.done || 0) + '/' + m.total : ''}"></i></td>`;
      });
    });
    h += `<td class="k">${R.pagesDone}</td><td class="k">${R.nKq}</td><td class="k">${R.nKq ? pct(R.okKq, R.nKq) + '%' : '—'}</td><td class="k">${R.nPaper || ''}</td><td class="k">${R.time ? hm(R.time) : ''}</td><td class="k">${R.last ? md(R.last) : '—'}</td></tr>`;
  });
  return h + '</table></div><p class="hmlg"><span><i class="p1"></i>開いた</span><span><i class="p2"></i>半分より先</span><span><i class="p3"></i>終わった</span></p>';
}
const TIME_NOTE = '時間＝画面で手を動かしていた時間と、答えた記録の間隔（1つ3分まで・30分あいたら別のまとまり）の大きい方。2026年12月1日より前は学生の画面の時計の不具合（1つの画面で5分たまると止まる）で時間が残りにくかったため、記録の間隔から見積もった分を含みます（目安）。';
function renderAll() {
  if (!META) return;
  const ms = memUids(), now = Date.now();
  let h = phead('map', '学生を見る', '全体', '学年の様子を1画面で。名前を押すと「学生ごと」で詳しく出ます。名前はAI分析の同意で学生が入れたもの（未回答の学生は学籍番号）。', '');
  h += askBoxHtml();
  if (!ms.length) { $('#tab-all').innerHTML = h + '<p class="mut">参加している学生はまだいません。「登録した学生」で申し込みを許可してください。</p>'; askBind(); return; }
  const rows = ms.map(u => ovRow(u, now));
  // 学年の日ごとの棒
  const ds = dayList(OV.per), sum = {};
  rows.forEach(({ R }) => ds.forEach(d => { const o = OV.unit === 'sec' ? R.tday[d] : R.cday[d]; if (!o) return; const s = sum[d] || (sum[d] = { ippo: 0, kq: 0 }); s.ippo += o.ippo; s.kq += o.kq; }));
  const act = ds.map(d => rows.filter(({ R }) => (R.tday[d] && R.tday[d].ippo + R.tday[d].kq) || (R.cday[d] && R.cday[d].ippo + R.cday[d].kq)).length);
  const tot = Object.values(sum).reduce((a, o) => a + o.ippo + o.kq, 0);
  h += `<section class="card ovchart"><div class="row" style="margin-top:0"><b>学年の日ごと</b>${gleg()}
    <span class="seg" id="oPer">${[7, 14, 30].map(n => `<button data-n="${n}" class="${OV.per === n ? 'on' : ''}">${n}日</button>`).join('')}</span>
    <span class="seg" id="oUnit"><button data-u="sec" class="${OV.unit === 'sec' ? 'on' : ''}">時間</button><button data-u="n" class="${OV.unit === 'n' ? 'on' : ''}">数</button></span>
    <span class="mut">${OV.per}日の合計 ${OV.unit === 'sec' ? hm(tot) : tot + '（歩と問題）'}・動いた人 のべ ${act.reduce((a, b) => a + b, 0)}</span></div>`
    + gbars(ds, d => sum[d], OV.unit === 'sec' ? 'sec' : '') + `<p class="mut">${OV.unit === 'sec' ? '1日の時間の合計（参加者全員）。' : '数＝基礎学習で答えた歩と回の中の過去問・過去問で答えた問題（紙は解いた日）。'}</p></section>`;
  h += `<div class="row ovbar"><span class="seg" id="oView"><button data-v="list" class="${OV.view === 'list' ? 'on' : ''}">一覧</button><button data-v="grid" class="${OV.view === 'grid' ? 'on' : ''}">ます目（学生×基礎学習の回）</button></span>
    <button class="btn sub sm" id="oRl">最新にする</button><button class="btn sub sm" id="oCsv">CSV</button><button class="btn sub sm" id="oPr">${ic('print')}印刷</button></div>`;
  if (OV.view === 'grid') {
    const g = rows.slice().sort((a, b) => b.R.done + b.R.nKq - (a.R.done + a.R.nKq)).map(r => r.u);
    h += gridHtml(g, true) + '<p class="mut">並びは取り組んだ量（歩と過去問）の多い順。「紙」＝紙で解いて学生が入れた過去問の数（過去問の数に含む）。</p>';
  } else {
    const f = OV_SORT[OV.sort] || OV_SORT.last;
    rows.sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * OV.dir || (nm(a.u) < nm(b.u) ? -1 : 1); });
    const th = (k, t, cls, rs) => `<th${rs ? ' rowspan="2"' : ''} class="${cls || 'n'} srt${OV.sort === k ? ' on' : ''}" data-k="${k}">${t}${OV.sort === k ? (OV.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`;
    const mkH = MOCK && MOCK.list.length === 2 ? `模試<br><span class="mut">${esc(MOCK.list[0].k)}→${esc(MOCK.list[1].k)}</span>` : '模試';
    h += `<div class="tw ovw"><table class="ovt"><thead><tr><th rowspan="2" class="srt${OV.sort === 'name' ? ' on' : ''}" data-k="name">学生</th>${th('last', '最後に<br>来た日', '', 1)}<th colspan="2" class="grp">直近</th><th colspan="3" class="grp">基礎学習</th><th colspan="2" class="grp">過去問</th>${th('task', '課題<br>済/出した', '', 1)}${th('mock', mkH, '', 1)}${th('ask', '質問', '', 1)}</tr>
      <tr>${th('w7', '7日の時間')}<th>14日の波</th>${th('pages', '終わった回')}${th('step', '歩')}${th('sp', '初めの正解')}${th('kq', '数')}${th('kp', '初めの正解')}</tr></thead><tbody>`;
    rows.forEach(r => {
      const { R, W, a, mk } = r, st = r.idle >= 7;
      const mkC = !mk ? '<span class="mut">—</span>' : MOCK.list.length === 2 && mk[0] && mk[1] ? `${f1(mk[0].p)}→${f1(mk[1].p)}% <b class="${r.gain >= 0 ? 'up' : 'dn'}">${sg(r.gain)}</b>` : mk.map(s => s ? f1(s.p) + '%' : '—').join('→');
      h += `<tr class="click${st ? ' stuck' : ''}" data-u="${r.u}"><td class="nm">${esc(nmx(r.u))}${gk(r.u) ? ` <span class="mut">${esc(gk(r.u))}</span>` : ''}</td>`
        + `<td class="n${st ? ' warnc' : ''}">${R.last ? md(R.last) + (st ? `<br><span class="sm">${r.idle}日来ていない</span>` : '') : '<span class="sm">まだ来ていない</span>'}</td>`
        + `<td class="n">${W.time ? hm(W.time) : '—'}</td><td class="mb">${gbars(dayList(14), d => R.tday[d], 'sec', true)}</td>`
        + `<td class="n">${R.pagesDone} / ${META.order.length}</td><td class="n">${R.nStep}</td><td class="n${lowP(r.sp, R.nStep) ? ' low' : ''}">${R.nStep ? r.sp + '%' : '—'}</td>`
        + `<td class="n">${R.nKq}${R.nPaper ? `<span class="mut">（紙${R.nPaper}）</span>` : ''}</td><td class="n${lowP(r.kp, R.nKq) ? ' low' : ''}">${R.nKq ? r.kp + '%' : '—'}</td>`
        + `<td class="n">${a.n ? a.done + ' / ' + a.n : '—'}</td><td class="n">${mkC}</td><td class="n">${r.aq ? `<b class="hotc">${r.aq}</b>` : ''}</td></tr>`;
    });
    const nSt = rows.filter(r => r.idle >= 7).length, nLow = rows.filter(r => lowP(r.sp, r.R.nStep) || lowP(r.kp, r.R.nKq)).length;
    h += `</tbody></table></div><p class="mut">見出しを押すと並べ替え（もう一度押すと逆順）。<span class="stuckk">色の行</span>＝7日以上来ていない（${nSt}人）・<span class="lowk">赤い数字</span>＝初めの正解が5割未満（10以上答えた中・${nLow}人）。`
      + `14日の波＝1日の時間（濃い＝基礎学習・明るい＝過去問）。模試＝日付のある新しい2つの模試の点（正答数÷問題数）。${TIME_NOTE}</p>`;
  }
  // 過去問の科目ごと（参加者全体）
  const ks = {};
  rows.forEach(({ u, R }) => Object.entries(R.kq).forEach(([id, k]) => { const s = kSubj(id, k); const o = ks[s] || (ks[s] = { n: 0, f: 0, who: new Set() }); o.n++; if (k.first) o.f++; o.who.add(u); }));
  const kl = Object.entries(ks).sort((a, b) => pct(a[1].f, a[1].n) - pct(b[1].f, b[1].n));
  if (kl.length) h += '<div class="no-print"><h2>過去問：科目ごと（参加者全体・初めの正解の低い順）</h2><table><tr><th>科目</th><th class="n">解いた（のべ）</th><th class="n">解いた人</th><th class="n">初めの正解</th></tr>' + kl.map(([s, o]) => `<tr><td>${esc(s)}</td><td class="n">${o.n}</td><td class="n">${o.who.size}</td><td class="n">${pct(o.f, o.n)}%</td></tr>`).join('') + '</table></div>';
  h += `<details class="dmore no-print" id="gainD"${window._gopen ? ' open' : ''}><summary>模試の前後と取り組みの分析（学年全体・散布図と相関）</summary><div id="gainBox"></div></details>`;
  $('#tab-all').innerHTML = h;
  askBind();
  const seg = (id, fn) => { const s = $(id); if (s) s.onclick = e => { const b = e.target.closest('button'); if (b) { fn(b.dataset); renderAll(); } }; };
  seg('#oPer', d => { OV.per = +d.n; }); seg('#oUnit', d => { OV.unit = d.u; }); seg('#oView', d => { OV.view = d.v; });
  $('#oRl').onclick = async () => { await reloadLogs(); renderAll(); renderFacts(); };
  $('#oPr').onclick = () => window.print();
  $('#oCsv').onclick = () => csv([['学籍番号', '学年', '最後に来た日', '来ていない日数', '直近7日の分', 'これまでの分', '基礎学習 終わった回', '歩', '歩の初めの正解%', '過去問', 'うち紙', '過去問の初めの正解%', '課題（済/出した）', '模試 前%', '模試 後%', '質問（対応待ち）']]
    .concat(rows.map(r => [nm(r.u), gk(r.u), r.R.last ? day(r.R.last) : '', r.R.last ? r.idle : '', mins(r.W.time), mins(r.R.time), r.R.pagesDone, r.R.nStep, r.R.nStep ? r.sp : '', r.R.nKq, r.R.nPaper, r.R.nKq ? r.kp : '', r.a.n ? r.a.done + '/' + r.a.n : '', r.mk && r.mk[0] ? f1(r.mk[0].p) : '', r.mk && r.mk[1] ? f1(r.mk[1].p) : '', r.aq])), '過去問対策_全体_' + day(now) + '.csv');
  $$('#tab-all th.srt').forEach(t => t.onclick = () => { const k = t.dataset.k; if (OV.sort === k) OV.dir = -OV.dir; else { OV.sort = k; OV.dir = k === 'name' ? 1 : -1; } renderAll(); });
  $$('#tab-all tr.click, #tab-all td.nm[data-u]').forEach(el => el.onclick = () => { location.hash = 'stu/' + el.dataset.u; });
  const gd = $('#gainD');
  gd.ontoggle = () => { window._gopen = gd.open; if (gd.open && !$('#gainBox').innerHTML) renderGain(); };
  if (gd.open) renderGain();
}

const nm = uid => (STU[uid] && STU[uid].name) || (MEM[uid] && MEM[uid].email || '').split('@')[0] || (APP[uid] && APP[uid].name) || uid.slice(0, 6);
const gk = uid => (STU[uid] && STU[uid].gakunen) || '';
const memUids = () => Object.keys(MEM).sort((a, b) => nm(a) < nm(b) ? -1 : 1);
function csv(rows, name) {
  const s = '﻿' + rows.map(r => r.map(v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([s], { type: 'text/csv' })); a.download = name; a.click();
}

// ===== 登録した学生（11/27 運営者「学生の登録がリストで見えるように」）=====
// 申し込み待ちと参加中を1つの表に。AI分析の同意（入れた名前・日・証拠の画像）も同じ行に出す。名前と画像は先生だけが見られる
function renderMem() {
  const gakus = Array.from(new Set(Object.values(STU).map(s => s.gakunen).filter(Boolean).concat(['1年', '2年', '3年']))).sort();
  const gsel = (uid) => `<select data-g="${uid}"><option value="">学年はそのまま${gk(uid) ? '（' + esc(gk(uid)) + '）' : ''}</option>${gakus.map(g => `<option ${g === '2年' && !gk(uid) ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>`;
  const ap = Object.keys(APP).filter(u => !MEM[u]), ms = memUids();
  const all = ap.concat(ms).map(u => { const c = consOf(u), R = META ? summarize(LOGALL[u], META) : {}; return { u, wait: !MEM[u], at: MEM[u] ? MEM[u].at : APP[u].at, c, last: R.last || 0 }; });
  const nAi = all.filter(r => r.c && r.c.ai).length, nNo = all.length - nAi;
  const F = window._mf || 'all';
  const FL = { all: ['全部', all.length], wait: ['申し込み待ち', ap.length], mem: ['参加中', ms.length], noai: ['同意なし・未回答', nNo] };
  const rows = all.filter(r => F === 'all' || (F === 'wait' ? r.wait : F === 'mem' ? !r.wait : !(r.c && r.c.ai)))
    .sort((x, y) => (y.wait - x.wait) || (nm(x.u) < nm(y.u) ? -1 : 1));
  let h = phead('users', '動かす', '登録した学生', '申し込んだ学生と参加している学生の一覧。申し込みは「許可」で参加になります。AI分析の同意は、学生が最初に選んだもの（最新の1件）です。', '');
  h += `<div class="stats">
    <div class="card"><div class="lab">登録</div><div class="big">${all.length}<small>人</small></div></div>
    <div class="card"><div class="lab">参加中</div><div class="big">${ms.length}<small>人</small></div></div>
    <div class="card${ap.length ? ' hot' : ''}"><div class="lab">申し込み待ち</div><div class="big">${ap.length}<small>人</small></div></div>
    <div class="card"><div class="lab">AI分析に同意</div><div class="big">${nAi}<small>人</small></div><span class="mut">同意なし・未回答 ${nNo}人</span></div></div>`;
  h += `<div class="mrow"><div class="seg" id="mF">${Object.entries(FL).map(([k, [t, n]]) => `<button data-f="${k}" class="${k === F ? 'on' : ''}">${t} ${n}</button>`).join('')}</div><button class="btn sub sm" id="mCsv">CSV</button></div>`;
  const st = r => r.wait ? '<span class="chip wait">申し込み待ち</span>' : '<span class="chip on">参加中</span>';
  const ai = r => !r.c ? '<span class="mut">未回答</span>' : (r.c.ai ? '<b>同意</b>' : '同意しない') + (r.c.n > 1 ? ` <span class="mut">${r.c.n}回目</span>` : '');
  h += rows.length ? `<div class="tw"><table class="mlist"><tr><th>学籍番号</th><th>状態</th><th>申し込み・許可</th><th>AI分析</th><th>同意で入れた名前</th><th>最後に使った日</th><th>学年</th><th></th></tr>`
    + rows.map(r => `<tr><td class="mn">${esc(nm(r.u))}</td><td>${st(r)}</td><td class="n">${r.at ? md(r.at) : ''}</td><td>${ai(r)}</td><td>${r.c ? esc(r.c.name || '') + ` <button class="btn sub sm" data-cimg="${r.u}/${r.c.id}">証拠</button>` : ''}</td><td class="n">${r.last ? md(r.last) : '—'}</td>`
      + (r.wait ? `<td>${gsel(r.u)}</td><td class="nw"><button class="btn sm" data-ok="${r.u}">許可</button> <button class="btn ng sm" data-no="${r.u}">見送り</button></td>`
        : `<td>${esc(gk(r.u))}</td><td class="nw"><button class="btn sub sm" data-see="${r.u}">取り組み</button> <button class="btn ng sm" data-rm="${r.u}">外す</button></td>`) + '</tr>').join('') + '</table></div>'
    : `<p class="mut">${all.length ? 'この条件の学生はいません。' : 'まだ誰も登録していません。下のURLを学生に伝えてください。'}</p>`;
  h += `<div class="card murl"><b>学生に伝えるURL</b> <a href="index.html" id="stuUrl"></a> <button class="btn sub sm" id="cpUrl">URLをコピー</button></div>`;
  const others = Object.keys(STU).filter(u => !MEM[u] && !APP[u] && /^(OE|oe)/.test(STU[u].email || '')).sort((a, b) => nm(a) < nm(b) ? -1 : 1);
  h += `<details class="dmore"><summary>申し込みなしで足す</summary><p class="mut">成績分析アプリに一度ログインした学生から選べます。名簿に無い学生は、学生の画面に一度ログインしてもらうと出ます。</p>
    <div class="row"><select id="addU"><option value="">学生を選ぶ</option>${others.map(u => `<option value="${u}">${esc(nm(u))}　${esc(gk(u))}</option>`).join('')}</select>${gsel('_add')}<button class="btn sm" id="addGo">足す</button></div></details>`;
  h += '<p class="mut">課題の下書きでAIに渡すのは「同意」の学生の集計だけ（学籍番号・名前は渡さない）。同意で入れた名前と証拠の画像は先生だけが見られます。「外す」は参加を止めるだけで、記録は残ります。</p>';
  $('#tab-mem').innerHTML = h;
  const url = location.href.replace(/teacher\.html.*$/, 'index.html');
  $('#stuUrl').textContent = url; $('#stuUrl').href = url;
  $('#cpUrl').onclick = () => navigator.clipboard && navigator.clipboard.writeText(url).then(() => { $('#cpUrl').textContent = 'コピーしました'; });
  $$('#mF button').forEach(b => b.onclick = () => { window._mf = b.dataset.f; renderMem(); });
  $('#mCsv').onclick = () => csv([['学籍番号', '状態', '申し込み・許可', 'AI分析', '最後に使った日', '学年']].concat(rows.map(r => [nm(r.u), r.wait ? '申し込み待ち' : '参加中', r.at ? day(r.at) : '', !r.c ? '未回答' : r.c.ai ? '同意' : '同意しない', r.last ? day(r.last) : '', gk(r.u)])), '過去問対策_登録_' + day(Date.now()) + '.csv');
  const admit = async (u, g) => {
    const up = {};
    up['ippo/members/' + u] = { email: (STU[u] && STU[u].email) || (APP[u] && APP[u].email) || '', at: TS, by: ME.email };
    up['ippo/apply/' + u] = null;
    if (g) { up['students/' + u + '/gakunen'] = g; if (!(STU[u] && STU[u].nendo)) up['students/' + u + '/nendo'] = String(new Date().getMonth() < 3 ? new Date().getFullYear() - 1 : new Date().getFullYear()); }
    await db.ref().update(up);
    if (g) { STU[u] = STU[u] || {}; STU[u].gakunen = g; }
  };
  $$('[data-ok]').forEach(b => b.onclick = () => admit(b.dataset.ok, $(`[data-g="${b.dataset.ok}"]`).value).catch(e => alert(e.message)));
  $$('[data-no]').forEach(b => b.onclick = () => confirm(nmx(b.dataset.no) + ' の申し込みを見送りますか？') && db.ref('ippo/apply/' + b.dataset.no).remove());
  $$('[data-cimg]').forEach(b => b.onclick = () => consImg(b.dataset.cimg));
  $$('[data-see]').forEach(b => b.onclick = () => { location.hash = 'stu/' + b.dataset.see; });
  $$('[data-rm]').forEach(b => b.onclick = () => confirm(nmx(b.dataset.rm) + ' を外しますか？（記録は残ります）') && db.ref('ippo/members/' + b.dataset.rm).remove());
  $('#addGo').onclick = () => { const u = $('#addU').value; if (!u) return; admit(u, $('[data-g="_add"]').value).catch(e => alert(e.message)); };
}

// ===== 取り組み =====
function assignStat(uid, R) {
  const as = Object.values(ASG[uid] || {});
  let done = 0;
  as.forEach(a => {
    const pages = a.pages || [];
    const pd = pages.filter(id => R.pages[id] && R.pages[id].complete).length;
    const kq = a.kqn ? Object.values(R.kq).filter(k => k.last >= (a.at || 0) && (!a.kqs || (k.s ? a.kqs.indexOf(k.s) >= 0 : (k.page && META.P[k.page] && META.S[META.P[k.page].subj].kq.some(s => a.kqs.indexOf(s) >= 0))))).length : 0;
    if (pd >= pages.length && (!a.kqn || kq >= a.kqn)) done++;
  });
  return { n: as.length, done };
}
// ===== 学習記録（11/27 運営者「何をいつどれぐらいやっているのかの記録が欲しい・詳細に学生の学習記録をつけていく」）=====
// 学生の記録（ippo/log）を、30分以上あいたら別の「まとまり」に分けて、まとまりごとに 何時から何時・何分・何をどれだけ・結果 を並べる
const SETN = { all5: '過去5年分', rnd: '全科目ランダム', subj: '科目別', year: '回ごと', miss: '間違えたまま', mark: '★印', surv: 'サバイバル', again: 'もう一度', custom: '自分で設定' };
const WD = '日月火水木金土';
const tm = t => { const d = new Date(t); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
const qn = id => { const [y, n] = String(id || '').split('-'); return n ? `第${y}回問${n}` : '番号なし'; };
function sessionsOf(u, from) {
  const arr = Object.values(LOGALL[u] || {}).filter(l => l && l.at >= from).sort((a, b) => a.at - b.at);
  const S = []; let c = null;
  for (const l of arr) {
    if (!c || l.at - c.end > SESS_GAP) { c = { start: l.at, end: l.at, L: [] }; S.push(c); }
    c.end = l.at; c.L.push(l);
  }
  // 時間は学生の画面・全体と同じ数え方（common.js の timeEst）。est＝記録された time より見積もりのほうが大きい
  return S.map(c => { const r = timeEst(c.L, { days: {} }), by = (r.sess[0] || {}).by || {};
    return Object.assign(c, { sec: r.time, rec: r.timeRec, est: r.time > r.timeRec + 30, items: sessItems(c.L, by) }); });
}
function sessItems(L, by) {
  by = by || {};
  const pg = {}, kq = {}, pp = {}, qz = { n: 0, ok: 0 }, out = [];
  let mark = 0;
  L.forEach(l => {
    if (l.page && META.P[l.page] && ['open', 'step', 'unsure', 'exit_hit', 'exit_miss', 'time'].indexOf(l.ev) >= 0) {
      const o = pg[l.page] || (pg[l.page] = { st: 0, sok: 0, pq: 0, pok: 0, px: [], un: 0, exit: null, sec: 0, open: 0 });
      if (l.ev === 'open') o.open++;
      else if (l.ev === 'time') o.sec += Math.min(+l.sec || 0, 1800);
      else if (l.ev === 'unsure') o.un++;
      else if (l.ev === 'exit_hit' || l.ev === 'exit_miss') o.exit = l;
      else if (String(l.step).indexOf('past_') === 0) { o.pq++; if (l.ok) o.pok++; else o.px.push(String(l.step).slice(5)); }
      else { o.st++; if (l.ok) o.sok++; }
    } else if (l.ev === 'kq' && l.paper) {
      const k = (l.on || '') + '|' + String(l.qid).split('-')[0]; const o = pp[k] || (pp[k] = { n: 0, ok: 0 }); o.n++; if (l.ok) o.ok++;
    } else if (l.ev === 'kq') {
      const k = l.set || 'one'; const o = kq[k] || (kq[k] = { n: 0, ok: 0, x: [], subj: {} }); o.n++; if (l.ok) o.ok++; else o.x.push(l.qid);
      const sj = kSubj(l.qid, l); o.subj[sj] = (o.subj[sj] || 0) + 1;
    } else if (l.ev === 'ask' && l.qid) out.push({ k: '質問', t: `${qn(l.qid)} を先生に質問した` });
    else if (l.ev === 'quiz') { qz.n++; if (l.ok) qz.ok++; }
    else if (l.ev === 'kqmark' && l.on) mark++;
    else if (l.ev === 'pset') out.push({ k: '印刷', t: `過去問を印刷「${l.t || ''}」${l.n || ''}問` });
  });
  const xs = x => (x = x.filter(Boolean)).length ? `　×：${x.slice(0, 8).map(qn).join('・')}${x.length > 8 ? ' ほか' + (x.length - 8) + '問' : ''}` : '';
  Object.entries(pg).forEach(([id, o]) => {
    const m = META.P[id]; let t = `${m.sname} 第${m.no}回「${m.title}」`;
    const r = [];
    if (o.st) r.push(`歩 ${o.st}（○${o.sok}）`);
    if (o.pq) r.push(`回の中の過去問 ${o.pq}問（○${o.pok}）`);
    if (o.un) r.push(`わからない ${o.un}`);
    if (o.exit) r.push(`終わりの過去問 ${o.exit.ok} / ${o.exit.n}`);
    if (!r.length) r.push(o.open ? '開いただけ' : '読んでいた');
    out.push({ k: '基礎学習', t: t + '　' + r.join('・') + ((by['p:' + id] || o.sec) >= 60 ? `　${Math.round((by['p:' + id] || o.sec) / 60)}分` : '') + xs(o.px) });
  });
  Object.entries(kq).forEach(([k, o]) => {
    const sj = Object.entries(o.subj).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a, n]) => `${a}${n}`).join('・');
    out.push({ k: '過去問', t: `${k === 'one' ? '1問ずつ' : SETN[k] || k} ${o.n}問 ○${o.ok}（${pct(o.ok, o.n)}%）　${sj}${xs(o.x)}` });
  });
  Object.entries(pp).forEach(([k, o]) => { const [on, y] = k.split('|'); out.push({ k: '紙', t: `紙で解いた分を入れた　第${y}回 ${o.n}問 ○${o.ok}（${pct(o.ok, o.n)}%）${on ? '　解いた日 ' + on : ''}` }); });
  if (qz.n) out.push({ k: '小テスト', t: `${qz.n}問 ○${qz.ok}` });
  if (mark) out.push({ k: '★', t: `★を付けた ${mark}問` });
  return out;
}
function studyLogHtml(u) {
  const per = window._lgd || '14', from = +per ? new Date(day(Date.now() - (+per - 1) * 864e5) + 'T00:00:00').getTime() : 0;
  const S = sessionsOf(u, from).filter(c => c.items.length || c.sec >= 60).reverse();
  const byDay = {}; S.forEach(c => (byDay[day(c.start)] = byDay[day(c.start)] || []).push(c));
  let h = `<h3>学習記録</h3><div class="row"><label>期間 <select id="lgD">${[['7', '直近7日'], ['14', '直近14日'], ['30', '直近30日'], ['0', '全部']].map(([v, t]) => `<option value="${v}"${v === per ? ' selected' : ''}>${t}</option>`).join('')}</select></label><button class="btn sub sm" id="lgCsv">CSV</button></div>`;
  h += '<p class="mut">30分以上あいたら別のまとまりにしています。時間＝画面で手を動かしていた時間と、答えた記録の間隔（1つ3分まで）の大きい方。「目安」＝記録の間隔から見積もった（12/01より前の時計の不具合の分）。○＝正解の数。×＝まちがえた過去問の番号。</p>';
  if (!S.length) return h + '<p class="mut">この期間の記録はありません。</p>';
  h += Object.keys(byDay).map(d => {
    const L = byDay[d], tot = L.reduce((a, c) => a + c.sec, 0), dt = new Date(d + 'T00:00:00');
    return `<div class="lgday"><div class="lgh"><b>${dt.getMonth() + 1}/${dt.getDate()}（${WD[dt.getDay()]}）</b><span>合計 ${hm(tot)}・${L.length}回</span></div><table class="lgt">`
      + L.map(c => `<tr><td class="lgtm">${tm(c.start)}〜${tm(c.end)}<br><span class="mut">${c.sec >= 60 ? hm(c.sec) : '1分未満'}${c.est && c.sec >= 60 ? '<span class="est">目安</span>' : ''}</span></td><td>${c.items.map(i => `<div><span class="lgk">${esc(i.k)}</span>${esc(i.t)}</div>`).join('') || '<span class="mut">画面を見ていた</span>'}</td></tr>`).join('')
      + '</table></div>';
  }).join('');
  return h;
}
function studyLogBind(u) {
  $('#lgD').onchange = () => { window._lgd = $('#lgD').value; renderStu(); };
  $('#lgCsv').onclick = () => {
    const S = sessionsOf(u, 0).filter(c => c.items.length || c.sec >= 60);
    csv([['学籍番号', '日', '始め', '終わり', '分', 'やったこと']].concat(S.map(c => [nm(u), day(c.start), tm(c.start), tm(c.end), mins(c.sec), c.items.map(i => i.k + '：' + i.t).join(' / ')])), '学習記録_' + nm(u) + '_' + day(Date.now()) + '.csv');
  };
}

// ===== 学生ごと（12/01 運営者「1人を詳しく見るもの」）=====
// 日ごとのグラフ（時間・数）・基礎学習の回ごとの進み（ます目1行）・科目ごと・過去問の科目別と 科目→章→節・模試の前後・学習記録・質問
const SV = { per: 14 };
let STU_EX = 0;  // 学生ごとで読む模試の数（新しい順に6つまで・読んだら描き直す）
function renderStu() {
  if (!META) return;
  const box = $('#tab-stu'), ms = memUids();
  let u = hashU(); if (u && !MEM[u] && !LOGALL[u]) u = '';
  const i = ms.indexOf(u);
  let h = phead('chart', '学生を見る', '学生ごと', '1人の学生の取り組みを詳しく見ます。「全体」の一覧で行を押しても開きます。', '');
  h += `<div class="row no-print"><label>学生 <select id="sU"><option value="">選ぶ</option>${ms.map(x => `<option value="${x}"${x === u ? ' selected' : ''}>${esc(nmx(x))}</option>`).join('')}</select></label>
    <button class="btn sub sm" id="sPrev"${i > 0 ? '' : ' disabled'}>← 前の学生</button><button class="btn sub sm" id="sNext"${i >= 0 && i < ms.length - 1 ? '' : ' disabled'}>次の学生 →</button>
    <button class="btn sub sm" id="sRl">最新にする</button>${u ? `<button class="btn sub sm" id="sPr">${ic('print')}印刷</button>` : ''}</div>`;
  const nav = () => {
    $('#sU').onchange = () => { location.hash = 'stu/' + $('#sU').value; };
    $('#sPrev').onclick = () => { if (i > 0) location.hash = 'stu/' + ms[i - 1]; };
    $('#sNext').onclick = () => { if (i < ms.length - 1) location.hash = 'stu/' + ms[i + 1]; };
    $('#sRl').onclick = async () => { await reloadLogs(); renderStu(); renderFacts(); };
    if ($('#sPr')) $('#sPr').onclick = () => window.print();
  };
  if (!u) { box.innerHTML = h + `<p class="mut">${ms.length ? '上で学生を選んでください。' : '参加している学生はまだいません。'}</p>`; nav(); return; }
  const now = Date.now(), R = summarize(LOGALL[u], META), W = summarize(LOGALL[u], META, now - 7 * 864e5), a = assignStat(u, R);
  const idle = R.last ? Math.floor((now - R.last) / 864e5) : null;
  h += `<h2 class="stuh">${esc(nmx(u))}　<span class="mut">${esc(gk(u))}</span></h2><div class="stats">
    <div class="card${idle != null && idle >= 7 ? ' hot' : ''}"><div class="lab">最後に来た日</div><div class="big">${R.last ? md(R.last) : '—'}</div><span class="mut">${idle == null ? 'まだ来ていない' : idle ? idle + '日前' : '今日'}・来た日 ${R.nDays}日</span></div>
    <div class="card"><div class="lab">時間（直近7日／これまで）</div><div class="big">${hm(W.time)}</div><span class="mut">これまで ${hm(R.time)}</span></div>
    <div class="card"><div class="lab">基礎学習</div><div class="big">${R.pagesDone}<small> / ${META.order.length}回</small></div><span class="mut">歩 ${R.nStep}・初めの正解 ${R.nStep ? pct(R.okStep, R.nStep) + '%' : '—'}</span></div>
    <div class="card"><div class="lab">過去問</div><div class="big">${R.nKq}<small>問</small></div><span class="mut">初めの正解 ${R.nKq ? pct(R.okKq, R.nKq) + '%' : '—'}・うち紙 ${R.nPaper}</span></div>
    <div class="card"><div class="lab">課題</div><div class="big">${a.n ? a.done + '<small> / ' + a.n + '</small>' : '—'}</div><span class="mut">済 / 出した</span></div></div>`;
  const ds = dayList(SV.per);
  h += `<div class="row"><b>日ごと</b>${gleg()}<span class="seg" id="sPer">${[7, 14, 30].map(n => `<button data-n="${n}" class="${SV.per === n ? 'on' : ''}">${n}日</button>`).join('')}</span></div>
    <div class="grid2 stug"><div><h3>時間</h3>${gbars(ds, d => R.tday[d], 'sec')}</div><div><h3>数（歩と問題）</h3>${gbars(ds, d => R.cday[d], '')}</div></div>`;
  h += '<h3>基礎学習：回ごとの進み</h3>' + gridHtml([u], false);
  h += '<h3>基礎学習：科目ごと</h3><table><tr><th>科目</th><th class="n">終わった回</th><th class="n">進み</th><th class="n">初めの正解</th><th class="n">時間</th></tr>' + META.list.map(k => { const s = META.S[k], r = R.subj[k]; return `<tr><td>${esc(s.name)}</td><td class="n">${r.pagesDone} / ${s.pages.length}</td><td class="n">${pct(r.done, s.total)}%</td><td class="n${lowP(r.n ? pct(r.ok, r.n) : -1, r.n) ? ' low' : ''}">${r.n ? pct(r.ok, r.n) + '%' : '—'}</td><td class="n">${r.time ? hm(r.time) : '—'}</td></tr>`; }).join('') + '</table>';
  const ps = Object.keys(R.pages).filter(id => META.P[id]).sort((a, b) => R.pages[b].last - R.pages[a].last);
  if (ps.length) h += '<details class="dmore"><summary>開いた回（' + ps.length + '回）</summary><table><tr><th>回</th><th class="n">進み</th><th class="n">初めの正解</th><th class="n">わからない</th><th class="n">時間</th><th>終わりの過去問</th><th>最後</th></tr>' + ps.map(id => { const p = R.pages[id], m = META.P[id]; return `<tr><td>${esc(m.sname)} 第${m.no}回 ${esc(m.title)}</td><td class="n">${p.done} / ${m.total}</td><td class="n">${p.n ? pct(p.ok, p.n) + '%' : '—'}</td><td class="n">${Object.keys(p.u).length || ''}</td><td class="n">${p.time ? hm(p.time) : ''}</td><td>${p.exit ? (p.exit.ok + ' / ' + p.exit.n) : ''}</td><td>${p.last ? md(p.last) : ''}</td></tr>`; }).join('') + '</table></details>';
  // 過去問の科目別
  const ks = {};
  Object.entries(R.kq).forEach(([id, k]) => { const s = kSubj(id, k); const o = ks[s] || (ks[s] = { n: 0, f: 0, x: 0 }); o.n++; if (k.first) o.f++; if (!k.ok) o.x++; });
  const kl = Object.entries(ks).sort((a, b) => b[1].n - a[1].n);
  h += '<h3>過去問：科目ごと</h3>' + (kl.length ? '<table><tr><th>科目</th><th class="n">解いた</th><th class="n">初めの正解</th><th class="n">×のまま</th></tr>' + kl.map(([s, o]) => `<tr><td>${esc(s)}</td><td class="n">${o.n}</td><td class="n${lowP(pct(o.f, o.n), o.n) ? ' low' : ''}">${pct(o.f, o.n)}%</td><td class="n">${o.x || ''}</td></tr>`).join('') + '</table>' : '<p class="mut">まだ解いていません。</p>');
  h += `<details class="dmore" id="sSec"${window._sopen ? ' open' : ''}><summary>過去問：科目 → 章 → 節</summary>` + secTreeHtml(R) + '</details>';
  // 模試の前後
  const el = examList().filter(e => e.date).slice(0, 6), have = el.filter(e => e.k in RESP);
  if (have.length < el.length && STU_EX !== el.length) { STU_EX = el.length; Promise.all(el.map(e => resp(e.k))).then(() => { if (cur() === 'stu') renderStu(); }).catch(() => {}); }
  const sc = have.map(e => ({ e, s: score(e.k, u) })).filter(x => x.s).reverse();
  h += '<h3>模試</h3>' + (sc.length ? '<table><tr><th>模試</th><th>日付</th><th class="n">点（正答数÷問題数）</th><th class="n">前の模試から</th></tr>' + sc.map((x, j) => `<tr><td>${esc(x.e.k)}</td><td>${esc(x.e.date)}</td><td class="n">${f1(x.s.p)}%${x.s.parts < 2 ? ' <span class="mut">（片方だけ）</span>' : ''}</td><td class="n">${j ? sg(x.s.p - sc[j - 1].s.p) : ''}</td></tr>`).join('') + '</table>'
    : `<p class="mut">${have.length < el.length ? '読み込み中…' : '日付のある新しい6つの模試に、この学生の答えはありません。'}</p>`);
  h += askBoxHtml(u);
  h += '<div class="lgw">' + studyLogHtml(u) + '</div>';
  const pg = {};
  Object.values(LOGALL[u] || {}).filter(l => l.ev === 'kq' && l.paper).forEach(l => { const y = String(l.qid).split('-')[0], k = (l.on || day(l.at)) + '|' + y; const o = pg[k] || (pg[k] = { n: 0, ok: 0, at: l.at }); o.n++; if (l.ok) o.ok++; });
  const pk = Object.keys(pg).sort().reverse();
  if (pk.length) h += '<h3>紙で解いて入れた分</h3><table><tr><th>解いた日</th><th>回</th><th class="n">問題</th><th class="n">正解</th><th>入れた日</th></tr>' + pk.map(k => { const [d, y] = k.split('|'), o = pg[k]; return `<tr><td>${esc(d)}</td><td>第${esc(y)}回</td><td class="n">${o.n}</td><td class="n">${o.ok}（${pct(o.ok, o.n)}%）</td><td>${md(o.at)}</td></tr>`; }).join('') + '</table>';
  const as = Object.entries(ASG[u] || {});
  if (as.length) h += '<h3>課題</h3><ul>' + as.map(([, a]) => { const pd = (a.pages || []).filter(id => R.pages[id] && R.pages[id].complete).length; return `<li>${esc(a.title)}（${a.at ? md(a.at) : ''}${a.due ? '・' + esc(a.due) + 'まで' : ''}）回 ${pd} / ${(a.pages || []).length}</li>`; }).join('') + '</ul>';
  h += `<p class="mut">${TIME_NOTE}</p>`;
  box.innerHTML = h;
  nav();
  const sp = $('#sPer'); if (sp) sp.onclick = e => { const b = e.target.closest('[data-n]'); if (b) { SV.per = +b.dataset.n; renderStu(); } };
  askBind();
  studyLogBind(u);
  const sd = $('#sSec'); sd.ontoggle = () => { window._sopen = sd.open; };
  secTreeBind(box, renderStu, id => showKx(id));
}

// ===== 伸び（模試の前後） =====
const examList = () => Object.entries(EXAMS).map(([k, v]) => ({ k, date: v.date || '' })).sort((a, b) => (b.date || '0') < (a.date || '0') ? -1 : 1);
async function resp(ex) { if (!(ex in RESP)) RESP[ex] = (await get('responses/' + ex)) || {}; return RESP[ex]; }
function score(ex, uid) {
  const r = RESP[ex] && RESP[ex][uid];
  if (!r) return null;
  let c = 0, t = 0, parts = 0; const cat = {};
  ['AM', 'PM'].forEach(p => {
    const x = r[p]; if (!x || x.status !== 'submitted') return; parts++;
    Object.entries(x.categoryScores || {}).forEach(([k, v]) => { c += +v.correct || 0; t += +v.total || 0; const o = cat[k] || (cat[k] = { c: 0, t: 0 }); o.c += +v.correct || 0; o.t += +v.total || 0; });
  });
  if (!parts || !t) return null;
  return { parts, c, t, p: c * 100 / t, cat };
}
function catP(sc, names) { let c = 0, t = 0; names.forEach(n => { const o = sc.cat[n]; if (o) { c += o.c; t += o.t; } }); return t ? { p: c * 100 / t, t } : null; }
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const f1 = v => v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1);
const sg = v => v == null ? '—' : (v > 0 ? '+' : '') + f1(v);
function corr(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = avg(xs), my = avg(ys); let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; c += (ys[i] - my) ** 2; }
  return b && c ? a / Math.sqrt(b * c) : null;
}
function renderGain() {
  const el = examList();
  const opt = sel => el.map(e => `<option value="${esc(e.k)}" ${e.k === sel ? 'selected' : ''}>${esc(e.k)}${e.date ? '（' + esc(e.date) + '）' : ''}</option>`).join('');
  const gakus = Array.from(new Set(Object.values(STU).map(s => s.gakunen).filter(Boolean))).sort();
  const g = window._gain || {};
  $('#gainBox').innerHTML = '<p class="mut">前と後の2つの模試の点を比べ、そのあいだの基礎学習の取り組みで分けます。両方の模試を午前・午後とも出した学生だけを数えます。</p>' + `
  <div class="card">
    <div class="row"><label>前の模試 <select id="gA"><option value="">選ぶ</option>${opt(g.a)}</select></label></div>
    <div class="row"><label>後の模試 <select id="gB"><option value="">選ぶ</option>${opt(g.b)}</select></label></div>
    <div class="row"><label>取り組みを数える期間 <input type="date" id="gF" value="${g.f || ''}"> 〜 <input type="date" id="gT" value="${g.t || ''}"></label><span class="mut">（模試を選ぶと、前の模試の翌日〜後の模試の前日が入る）</span></div>
    <div class="row"><label>学年 <select id="gG"><option value="">全部</option>${gakus.map(x => `<option ${x === g.g ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label>「しっかり」の境目 <input type="number" id="gH" value="${g.h || 300}" style="width:6em"> 分</label>
      <label>科目を「やった」とする進み <input type="number" id="gS" value="${g.s || 30}" style="width:5em"> %</label>
      <button class="btn" id="gGo">比べる</button></div>
  </div><div id="gOut"></div>`;
  const setDates = () => {
    const a = EXAMS[$('#gA').value], b = EXAMS[$('#gB').value];
    if (a && a.date) $('#gF').value = day(new Date(a.date + 'T00:00:00').getTime() + 864e5);
    if (b && b.date) $('#gT').value = day(new Date(b.date + 'T00:00:00').getTime() - 864e5);
  };
  $('#gA').onchange = setDates; $('#gB').onchange = setDates;
  $('#gGo').onclick = () => gain().catch(e => { $('#gOut').innerHTML = '<p>計算できませんでした：' + esc(e.message) + '</p>'; });
  if (g.a && g.b) gain();
}
async function gain() {
  const a = $('#gA').value, b = $('#gB').value;
  if (!a || !b || a === b) { alert('前と後の模試を別々に選んでください'); return; }
  const F = $('#gF').value, Tt = $('#gT').value;
  if (!F || !Tt) { alert('取り組みを数える期間を入れてください（模試の日付が無いときは手で）'); return; }
  const from = new Date(F + 'T00:00:00').getTime(), to = new Date(Tt + 'T00:00:00').getTime() + 864e5;
  const G = $('#gG').value, H = +$('#gH').value || 300, SP = (+$('#gS').value || 30) / 100;
  window._gain = { a, b, f: F, t: Tt, g: G, h: H, s: SP * 100 };
  $('#gOut').innerHTML = '<p class="mut">模試の答えを読み込み中…</p>';
  await Promise.all([resp(a), resp(b)]);
  const uids = Array.from(new Set(Object.keys(RESP[a]).concat(Object.keys(RESP[b]))));
  const rows = [];
  let skip = 0;
  uids.forEach(u => {
    if (G && gk(u) !== G) return;
    const A = score(a, u), B = score(b, u);
    if (!A || !B || A.parts < 2 || B.parts < 2) { if (A || B) skip++; return; }
    const R = summarize(LOGALL[u], META, from, to);
    rows.push({ u, A, B, d: B.p - A.p, min: mins(R.time), R, mem: !!MEM[u] });
  });
  if (!rows.length) { $('#gOut').innerHTML = `<p>両方の模試を出した学生がいません（片方だけ ${skip} 人）。</p>`; return; }
  const grp = [['やっていない', r => r.min === 0 && !r.R.nStep], ['少し（' + H + '分未満）', r => !(r.min === 0 && !r.R.nStep) && r.min < H], ['しっかり（' + H + '分以上）', r => r.min >= H]];
  let h = `<h2>全体（${rows.length}人${skip ? '・片方だけの ' + skip + ' 人は外した' : ''}）</h2><table><tr><th>取り組み</th><th class="n">人数</th><th class="n">前の平均</th><th class="n">後の平均</th><th class="n">伸び（点の%）</th></tr>`;
  grp.forEach(([name, fn]) => {
    const r = rows.filter(fn);
    h += `<tr><td>${esc(name)}</td><td class="n">${r.length}</td><td class="n">${f1(avg(r.map(x => x.A.p)))}%</td><td class="n">${f1(avg(r.map(x => x.B.p)))}%</td><td class="n"><b>${sg(avg(r.map(x => x.d)))}</b></td></tr>`;
  });
  const rr = corr(rows.map(r => r.min), rows.map(r => r.d));
  h += `</table><p class="mut">点は正答数÷問題数（%）で比べる＝模試ごとの問題数の違いを消す。取り組みと伸びの相関 r = ${rr == null ? '—' : rr.toFixed(2)}（人数が少ないうちは目安）。前の点が低い人ほど伸びやすいので、群の差だけで効いたとは言えない。</p>`;
  // 散布図
  const W = 640, Hh = 320, P = 40, mxX = Math.max(60, ...rows.map(r => r.min)), mxY = Math.max(5, ...rows.map(r => Math.abs(r.d)));
  const X = v => P + v / mxX * (W - P - 10), Y = v => Hh / 2 - v / mxY * (Hh / 2 - 20);
  h += `<h3>取り組み時間（横）と伸び（縦）</h3><svg class="scatter" viewBox="0 0 ${W} ${Hh}"><line x1="${P}" y1="${Y(0)}" x2="${W - 10}" y2="${Y(0)}" stroke="#999"/><line x1="${P}" y1="10" x2="${P}" y2="${Hh - 10}" stroke="#999"/>
    <text x="${P - 4}" y="${Y(mxY) + 4}" font-size="11" text-anchor="end">+${Math.round(mxY)}</text><text x="${P - 4}" y="${Y(-mxY) + 4}" font-size="11" text-anchor="end">-${Math.round(mxY)}</text><text x="${P - 4}" y="${Y(0) + 4}" font-size="11" text-anchor="end">0</text>
    <text x="${W - 10}" y="${Hh - 2}" font-size="11" text-anchor="end">${mxX}分</text>
    ${rows.map(r => `<circle cx="${X(r.min)}" cy="${Y(r.d)}" r="5" fill="${r.mem ? '#4f46e5' : '#999'}" fill-opacity=".7"><title>${esc(nmx(r.u))} ${r.min}分 ${sg(r.d)}</title></circle>`).join('')}</svg>
    <p class="mut">青＝参加者・灰＝参加していない学生。点にカーソルを当てると学籍番号が出ます。</p>`;
  // 科目ごと
  h += `<h2>科目ごと（その科目を基礎学習でやった人とやっていない人）</h2><p class="mut">「やった」＝期間の中でその科目の歩と過去問の ${Math.round(SP * 100)}% 以上に答えた。模試の科目名で点を取る。</p><table><tr><th>科目</th><th class="n">やった人</th><th class="n">その伸び</th><th class="n">やっていない人</th><th class="n">その伸び</th><th class="n">差</th></tr>`;
  const within = {};
  META.list.forEach(k => {
    const s = META.S[k]; const did = [], not = [];
    rows.forEach(r => {
      const pa = catP(r.A, s.mock), pb = catP(r.B, s.mock);
      if (!pa || !pb) return;
      const dd = pb.p - pa.p, yes = (r.R.subj[k].done / s.total) >= SP;
      (yes ? did : not).push(dd);
      const w = within[r.u] || (within[r.u] = { y: [], n: [] }); (yes ? w.y : w.n).push(dd);
    });
    if (!did.length && !not.length) return;
    const ad = avg(did), an = avg(not);
    h += `<tr><td>${esc(s.name)}<span class="mut">（${esc(s.mock.join('・'))}）</span></td><td class="n">${did.length}</td><td class="n">${sg(ad)}</td><td class="n">${not.length}</td><td class="n">${sg(an)}</td><td class="n"><b>${ad != null && an != null ? sg(ad - an) : '—'}</b></td></tr>`;
  });
  h += '</table>';
  const ws = Object.entries(within).filter(([, w]) => w.y.length && w.n.length).map(([u, w]) => ({ u, v: avg(w.y) - avg(w.n) }));
  h += `<h3>同じ学生の中で比べる</h3><p>やった科目の伸び − やっていない科目の伸び（両方ある学生 ${ws.length} 人の平均）：<b>${ws.length ? sg(avg(ws.map(x => x.v))) : '—'}</b> 点の%</p><p class="mut">学生ごとの力の差を消して比べる見方。プラスなら、やった科目のほうが伸びている。</p>`;
  h += `<h3>学生ごと</h3><div class="row"><button class="btn sub sm" id="gCsv">CSV</button></div><table><tr><th>学籍番号</th><th>参加</th><th class="n">前</th><th class="n">後</th><th class="n">伸び</th><th class="n">時間</th><th class="n">歩</th></tr>` +
    rows.sort((x, y) => y.d - x.d).map(r => `<tr><td>${esc(nmx(r.u))}</td><td>${r.mem ? '○' : ''}</td><td class="n">${f1(r.A.p)}%</td><td class="n">${f1(r.B.p)}%</td><td class="n">${sg(r.d)}</td><td class="n">${r.min}分</td><td class="n">${r.R.nStep}</td></tr>`).join('') + '</table>';
  $('#gOut').innerHTML = h;
  $('#gCsv').onclick = () => csv([['学籍番号', '学年', '参加', '前%', '後%', '伸び', '分', '歩']].concat(rows.map(r => [nm(r.u), gk(r.u), r.mem ? 1 : 0, f1(r.A.p), f1(r.B.p), f1(r.d), r.min, r.R.nStep])), '基礎学習_伸び_' + day(Date.now()) + '.csv');
}

// ===== 課題 =====
// 決まった手順の提案：最近の模試で弱い科目 × まだ終わっていない回 × 出題の多さ（回の終わりの過去問の数）
async function latestScore(u) {
  const el = examList().filter(e => e.date).slice(0, 4);
  await Promise.all(el.map(e => resp(e.k)));
  for (const e of el) { const s = score(e.k, u); if (s) return { ex: e.k, s }; }
  return null;
}
async function suggest(u) {
  const R = summarize(LOGALL[u], META), L = await latestScore(u);
  const rows = META.list.map(k => {
    const s = META.S[k], w = s.pages.reduce((a, p) => a + META.P[p.id].past.length, 0);
    const mp = L ? catP(L.s, s.mock) : null;
    const prog = R.subj[k].done / s.total;
    return { k, w, mp: mp ? mp.p : null, prog, v: w * (mp ? 1 - mp.p / 100 : 0.5) * (1 - prog) };
  }).sort((a, b) => b.v - a.v);
  const pages = [];
  rows.slice(0, 3).forEach(r => META.S[r.k].pages.filter(p => !(R.pages[p.id] && R.pages[p.id].complete)).slice(0, 2).forEach(p => pages.push(p.id)));
  return { L, rows, pages };
}
async function renderTask() {
  const ms = memUids();
  const sel = window._tu && MEM[window._tu] ? window._tu : '';
  let h = phead('target', '動かす', '課題', '学生を選ぶと、模試の点と進みからの提案とAIの下書きが出ます。出すかどうかを決めるのは先生です。', '') + `<div class="row"><label>学生 <select id="tU"><option value="">選ぶ</option><option value="_all" ${sel === '_all' ? 'selected' : ''}>参加者全員に同じ課題</option>${ms.map(u => `<option value="${u}" ${u === sel ? 'selected' : ''}>${esc(nmx(u))}</option>`).join('')}</select></label><button class="btn sub sm" id="tRl">最新にする</button></div><div id="tBody"></div>`;
  $('#tab-task').innerHTML = h;
  $('#tU').onchange = () => { window._tu = $('#tU').value; drawTask(); };
  $('#tRl').onclick = async () => { await reloadLogs(); drawTask(); };
  if (sel) drawTask();
  else if (window._tu === '_all') { $('#tU').value = '_all'; drawTask(); }
}
async function drawTask() {
  const u = $('#tU').value, box = $('#tBody');
  if (!u) { box.innerHTML = ''; return; }
  box.innerHTML = '<p class="mut">計算中…</p>';
  let left = '';
  let pre = { title: '', pages: [], note: '' };
  if (u !== '_all') {
    const S = await suggest(u), R = summarize(LOGALL[u], META);
    left += `<h3>手順での提案</h3><p class="mut">${S.L ? '最近の模試：' + esc(S.L.ex) + '（' + f1(S.L.s.p) + '%）' : '模試の点がまだ無い＝出題の多さと進みだけで並べた'}</p>
      <table><tr><th>科目</th><th class="n">模試</th><th class="n">進み</th><th class="n">重み</th></tr>${S.rows.slice(0, 6).map(r => `<tr><td>${esc(META.S[r.k].name)}</td><td class="n">${r.mp == null ? '—' : Math.round(r.mp) + '%'}</td><td class="n">${Math.round(r.prog * 100)}%</td><td class="n">${r.w}</td></tr>`).join('')}</table>
      <p>提案の回：${S.pages.map(id => esc(META.P[id].sname + ' 第' + META.P[id].no + '回')).join('、') || 'なし'}</p><button class="btn sub sm" id="useS">この提案を下の欄に入れる</button>`;
    const d = DRAFT[u];
    if (d) left += `<h3>AIの下書き <span class="mut">${d.at ? md(d.at) : ''}</span></h3><div class="card"><b>${esc(d.title || '')}</b><p>${(d.pages || []).filter(id => META.P[id]).map(id => esc(META.P[id].sname + ' 第' + META.P[id].no + '回 ' + META.P[id].title)).join('<br>')}</p><div style="white-space:pre-wrap">${esc(d.note || '')}</div>${d.why ? `<p class="mut">理由：${esc(d.why)}</p>` : ''}<button class="btn sub sm" id="useD">下書きを下の欄に入れる</button></div>`;
    else left += '<p class="mut">AIの下書きはまだありません（ippo2_ai_draft.py を流すと入ります）。</p>';
    const as = Object.entries(ASG[u] || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    left += '<h3>出した課題</h3>' + (as.length ? '<table>' + as.map(([k, a]) => { const pd = (a.pages || []).filter(id => R.pages[id] && R.pages[id].complete).length; return `<tr><td>${esc(a.title)}<br><span class="mut">${a.at ? md(a.at) : ''}${a.due ? '・' + esc(a.due) + 'まで' : ''}</span></td><td class="n">回 ${pd} / ${(a.pages || []).length}</td><td><button class="btn ng sm" data-del="${k}">消す</button></td></tr>`; }).join('') + '</table>' : '<p class="mut">まだありません。</p>');
    window._sug = S; window._dr = d;
  }
  const subjOpts = Array.from(new Set(META.list.flatMap(k => META.S[k].kq)));
  const right = `<h3>課題を書く</h3>
    <div class="row"><label style="flex:1">題 <input id="aT" style="width:100%" placeholder="例：12/24までに 聴覚障害を2回"></label></div>
    <div class="row"><label>期限 <input type="date" id="aD"></label></div>
    <div>回（チェックしたものを出す）</div>
    <div style="max-height:320px;overflow:auto;border:1px solid var(--line);padding:6px 10px;border-radius:6px">${META.list.map(k => `<details><summary>${esc(META.S[k].name)}</summary>${META.S[k].pages.map(p => `<label class="chk"><input type="checkbox" value="${p.id}"> 第${p.no}回 ${esc(p.title)}</label>`).join('')}</details>`).join('')}</div>
    <div class="row"><label>過去問 <select id="aKs"><option value="">出さない</option>${subjOpts.map(s => `<option>${esc(s)}</option>`).join('')}</select></label><label><input type="number" id="aKn" value="10" style="width:5em"> 問</label></div>
    <div>ひとこと</div><textarea id="aN"></textarea>
    <div class="row"><button class="btn" id="aGo">${u === '_all' ? '参加者全員に送る' : esc(nmx(u)) + ' に送る'}</button></div>`;
  box.innerHTML = `<div class="grid2"><div>${left || '<p class="mut">全員に同じ課題を出します。学生ごとの進みは「取り組み」で見られます。</p>'}</div><div>${right}</div></div>`;
  const fill = d => {
    $('#aT').value = d.title || ''; $('#aN').value = d.note || '';
    $$('#tBody input[type=checkbox]').forEach(c => { c.checked = (d.pages || []).indexOf(c.value) >= 0; if (c.checked) c.closest('details').open = true; });
  };
  if ($('#useS')) $('#useS').onclick = () => fill({ title: '次の課題', pages: window._sug.pages, note: '' });
  if ($('#useD')) $('#useD').onclick = () => fill(window._dr);
  $$('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('この課題を消しますか？')) return; await db.ref('ippo/assign/' + u + '/' + b.dataset.del).remove(); delete ASG[u][b.dataset.del]; drawTask(); });
  $('#aGo').onclick = async () => {
    const pages = $$('#tBody input[type=checkbox]').filter(c => c.checked).map(c => c.value);
    const kqs = $('#aKs').value;
    const a = { title: $('#aT').value.trim() || '課題', pages, due: $('#aD').value || null, note: $('#aN').value.trim() || null, kqs: kqs ? [kqs] : null, kqn: kqs ? (+$('#aKn').value || 10) : null, at: TS, by: ME.email };
    Object.keys(a).forEach(k => a[k] == null && delete a[k]);
    if (!pages.length && !kqs) { alert('回か過去問を選んでください'); return; }
    const targets = u === '_all' ? memUids() : [u];
    if (!confirm(`${targets.length}人に送りますか？`)) return;
    const up = {};
    targets.forEach(t => { const k = db.ref('ippo/assign/' + t).push().key; up['ippo/assign/' + t + '/' + k] = a; });
    await db.ref().update(up);
    ASG = (await get('ippo/assign')) || {};
    alert('送りました');
    drawTask();
  };
}

// ===== 設定 =====
function renderCfg() {
  const t = CFG.target || {};
  $('#tab-cfg').innerHTML = phead('gear', '動かす', '設定', '目標の日・過去問の解説の公開・学生のホームに出すお知らせ。', '') + `<div class="card"><h3>目標（学生のホームに「あと何日」を出す）</h3>
    <div class="row"><label>名前 <input id="cN" value="${esc(t.name || '')}" placeholder="例：12/24 模試"></label><label>日付 <input type="date" id="cD" value="${esc(t.date || '')}"></label></div>
    <h3>過去問の解説</h3><label class="chk"><input type="checkbox" id="cX"${CFG.kxOpen ? ' checked' : ''}> 学生に選択肢ごとの解説も見せる（外している間は、はじめの全体の解説だけ。選択肢ごとの解説はDBのルールでも読めない）</label>
    <h3>お知らせ（学生のホームの上に出す）</h3><textarea id="cM">${esc(CFG.notice || '')}</textarea>
    <div class="row"><button class="btn" id="cGo">保存</button></div></div>
    <p class="mut">中身（基礎学習の回・過去問）は ippo2_upload.py で入れる。小テストは ippo/quiz に入れると学生の「小テスト」に出る。</p>`;
  $('#cGo').onclick = async () => {
    CFG = { target: { name: $('#cN').value.trim(), date: $('#cD').value }, notice: $('#cM').value.trim(), kxOpen: $('#cX').checked, at: TS, by: ME.email };
    await db.ref('ippo/config').set(CFG);
    alert('保存しました');
  };
}
