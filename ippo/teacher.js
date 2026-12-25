// 国家試験過去問対策アプリ（2年生用）先生の画面。全体（課題の進み・一覧・補講の候補・模試）・学生ごと・課題・登録した学生・設定。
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
  db.ref('ippo/members').on('value', s => { const f0 = !Object.keys(MEM).length; MEM = s.val() || {}; writeRank(); renderFacts(); redraw(); if (f0 && cur() === 'task') renderTask(); });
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
  const [idx, stu, lg, asg, dr, cfg, ex, tn, tt] = await Promise.all(['ippo/index', 'students', 'ippo/log', 'ippo/assign', 'ippo/draft', 'ippo/config', 'exams', 'ippo/tname', 'ippo/tnote'].map(p => get(p).catch(() => null)));
  META = buildMeta(typeof idx === 'string' ? JSON.parse(idx) : idx);
  STU = stu || {}; LOGALL = lg || {}; ASG = asg || {}; DRAFT = dr || {}; CFG = cfg || {}; EXAMS = ex || {}; TNAME = tn || {}; TNOTE = tt || {};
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
// 出す順＝先生が付けた名前（ippo/tname・先生だけが読める）→ 同意で学生が入れた名前 → 学籍番号だけ
let TNAME = {}, TNOTE = {};
const dispName = uid => { if (TNAME[uid] && TNAME[uid].name) return TNAME[uid].name; const c = consOf(uid); return c && c.name ? c.name : ''; };
const nmx = uid => { const n = dispName(uid); return n ? n + '（' + nm(uid) + '）' : nm(uid); };
async function reloadLogs() { const t = Date.now(); LOGALL = (await get('ippo/log')) || {}; LOAD_AT = t; ASG = (await get('ippo/assign')) || {}; DRAFT = (await get('ippo/draft')) || {}; writeRank(); }

// 12/01 運営者「一目で全体を把握するもの」と「1人を詳しく見るもの」の2つに＝全体・学生ごと＋課題・登録した学生・設定。
// 古い入口（全体の地図 map・取り組み act・伸び gain）のハッシュで来たら全体へ。
const TT = ['all', 'stu', 'task', 'docs', 'mem', 'cfg'];
const cur = () => { const t = location.hash.replace('#', '').split('/')[0]; return TT.indexOf(t) >= 0 ? t : 'all'; };
const hashU = () => location.hash.replace('#', '').split('/')[1] || '';
// 課題と設定は書きかけを消さないよう描き直さない
function redraw() {
  const t = cur(), tk = $('#tkM');
  if (t === 'stu' && tk && (tk.value.trim() || tk === document.activeElement)) return;  // 書きかけの面談メモを消さない
  if (t === 'all') renderAll(); else if (t === 'stu') renderStu(); else if (t === 'mem') renderMem();
}
function route() {
  const t = cur();
  if (location.hash && location.hash.replace('#', '').split('/')[0] !== t) { history.replaceState(null, '', '#' + t); }
  TT.forEach(k => $('#tab-' + k).classList.toggle('hidden', k !== t));
  ({ all: renderAll, stu: renderStu, task: renderTask, docs: renderDocs, mem: renderMem, cfg: renderCfg })[t]();
  renderFacts();
  $('#main').scrollTop = 0;
}

// ===== 順位のもと（12/01）=====
// 先生の画面を開いたとき、参加者の合計（ippo/sum・先生だけが読める）を「区切りごとの人数」にまとめて ippo/rank に置く。1人ずつの値は置かない（12/25）
// 先生が開かない日も、PCの定期（_道具/scripts/ippo_rank.py）が1時間ごとに同じ物を書く
let LOAD_AT = 0, RANK_DONE = 0;
async function writeRank() {
  if (!LOAD_AT || RANK_DONE === LOAD_AT || !memUids().length) return;
  RANK_DONE = LOAD_AT;
  try { const S = (await get('ippo/sum')) || {}; await db.ref('ippo/rank').set(rankMake(memUids().map(u => S[u]), Date.now())); }
  catch (e) { console.warn('順位のもとを書けませんでした', e.message); }
}

// 上の帯と左の目次の数
function renderFacts() {
  if (!META) return;
  const wk = Date.now() - 7 * 864e5, ms = memUids();
  let act = 0, kq = 0;
  ms.forEach(u => { const R = summarize(LOGALL[u], META, wk); if (R.ev) act++; kq += R.nKq; });
  const ap = Object.keys(APP).filter(u => !MEM[u]).length, dr = Object.keys(DRAFT).filter(u => MEM[u]).length;
  const tg = CFG.target, dl = tg && tg.date ? Math.ceil((new Date(tg.date + 'T00:00:00') - new Date(day(Date.now()) + 'T00:00:00')) / 864e5) : null;
  const aq = askOpenN();
  $('#facts').innerHTML = `<span>この7日に使った<b>${act}</b>/${ms.length}人</span><span>過去問<b>${kq}</b>問</span>`
    + (dl != null && dl >= 0 ? `<span>${esc(tg.name || '目標')}まで<b>${dl}</b>日</span>` : '');
  const t = cur();
  const v = (k, label, em, cls, icn) => `<button class="v top1${t === k ? ' on' : ''}" data-t="${k}">${ic(icn)}<span>${label}</span>${em ? `<em class="${cls || ''}">${em}</em>` : ''}</button>`;
  $('#tabs').innerHTML = '<h3>学生を見る</h3>' + v('all', '全体', aq ? '質問' + aq : '', 'hot', 'map') + v('stu', '学生ごと', '', '', 'chart')
    + '<h3>動かす</h3>' + v('task', '課題', dr ? 'AI' + dr : '', '', 'target') + v('docs', '配布資料', '', '', 'file') + v('mem', '登録した学生', ap ? '待ち' + ap : '', 'hot', 'users') + v('cfg', '設定', '', '', 'gear');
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
// 出すのは参加者と申し込みだけ。足す欄も参加者と同じ学年（と学年の無い人）だけ＝3年生は使わない（12/25）
function renderMem() {
  const g0 = mainG() || '2年', ap = Object.keys(APP).filter(u => !MEM[u]), ms = memUids();
  const info = u => ({ u, wait: !MEM[u], at: (MEM[u] || APP[u]).at, c: consOf(u), last: (META ? summarize(LOGALL[u], META) : {}).last || 0 });
  const W = ap.map(info), rows = ms.map(info);
  const other = u => gk(u) && gk(u) !== g0 ? ` <span class="chip wait">${esc(gk(u))}</span>` : '';
  let h = `<div class="tbar"><h1>登録した学生</h1><span class="mut">${ms.length}人</span><span class="r no-print"><button class="btn sub sm" id="cpUrl">学生用のURLをコピー</button><button class="btn sub sm" id="mCsv">CSV</button></span></div>`;
  if (W.length) h += `<section class="blk"><h2>申し込み待ち<span>${W.length}人</span></h2><table class="mlist"><tr><th>学籍番号</th><th>申し込み</th><th></th></tr>${W.map(r => `<tr><td class="mn">${esc(nm(r.u))}${other(r.u)}</td><td>${r.at ? md(r.at) : ''}</td><td class="nw r"><button class="btn sm" data-ok="${r.u}">許可</button> <button class="btn ng sm" data-no="${r.u}">見送り</button></td></tr>`).join('')}</table></section>`;
  h += rows.length ? `<section class="blk"><div class="tw"><table class="mlist"><tr><th>学生</th><th>最後に使った日</th><th>AI分析</th><th></th></tr>`
    + rows.map(r => `<tr><td class="mn"><button class="lnk" data-see="${r.u}">${esc(nmx(r.u))}</button>${other(r.u)}</td><td>${r.last ? md(r.last) : '<span class="mut">まだ</span>'}</td><td>${!r.c ? '<span class="mut">未回答</span>' : `<button class="lnk" data-cimg="${r.u}/${r.c.id}" title="同意の画像を開く">${r.c.ai ? '同意' : '同意しない'}</button>`}</td><td class="nw r"><button class="btn sub sm" data-nme="${r.u}">名前</button> <button class="btn ng sm" data-rm="${r.u}">外す</button></td></tr>`).join('') + '</table></div></section>'
    : '<p class="mut">まだ誰も登録していません。右上の「学生用のURLをコピー」で学生に伝えてください。</p>';
  const others = Object.keys(STU).filter(u => !MEM[u] && !APP[u] && (!gk(u) || gk(u) === g0) && /^(OE|oe)/.test(STU[u].email || '')).sort((a, b) => nm(a) < nm(b) ? -1 : 1);
  if (others.length) h += `<details class="dmore"><summary>申し込みなしで足す</summary><div class="row"><select id="addU"><option value="">学生を選ぶ</option>${others.map(u => `<option value="${u}">${esc(nm(u))}</option>`).join('')}</select><button class="btn sm" id="addGo">足す</button></div></details>`;
  h += '<p class="mut">「外す」は参加を止めるだけで、記録は残ります。名前と同意の画像は先生だけが見られ、AIには渡しません。</p>';
  $('#tab-mem').innerHTML = h;
  const url = location.href.replace(/teacher\.html.*$/, 'index.html');
  $('#cpUrl').onclick = () => navigator.clipboard && navigator.clipboard.writeText(url).then(() => { $('#cpUrl').textContent = 'コピーしました'; });
  $('#mCsv').onclick = () => csv([['学籍番号', '名前', '状態', '申し込み・許可', 'AI分析', '最後に使った日']].concat(W.concat(rows).map(r => [nm(r.u), dispName(r.u), r.wait ? '申し込み待ち' : '参加中', r.at ? day(r.at) : '', !r.c ? '未回答' : r.c.ai ? '同意' : '同意しない', r.last ? day(r.last) : ''])), '過去問対策_登録_' + day(Date.now()) + '.csv');
  const admit = async u => {
    const g = gk(u) ? '' : g0;  // 学年の無い人だけ、参加者と同じ学年を入れる
    const up = {};
    up['ippo/members/' + u] = { email: (STU[u] && STU[u].email) || (APP[u] && APP[u].email) || '', at: TS, by: ME.email };
    up['ippo/apply/' + u] = null;
    if (g) { up['students/' + u + '/gakunen'] = g; if (!(STU[u] && STU[u].nendo)) up['students/' + u + '/nendo'] = String(new Date().getMonth() < 3 ? new Date().getFullYear() - 1 : new Date().getFullYear()); }
    await db.ref().update(up);
    if (g) { STU[u] = STU[u] || {}; STU[u].gakunen = g; }
  };
  $$('[data-ok]').forEach(b => b.onclick = () => admit(b.dataset.ok).catch(e => alert(e.message)));
  $$('[data-no]').forEach(b => b.onclick = () => confirm(nmx(b.dataset.no) + ' の申し込みを見送りますか？') && db.ref('ippo/apply/' + b.dataset.no).remove());
  $$('[data-cimg]').forEach(b => b.onclick = () => consImg(b.dataset.cimg));
  $$('[data-nme]').forEach(b => b.onclick = () => nameModal(b.dataset.nme));
  $$('[data-see]').forEach(b => b.onclick = () => { location.hash = 'stu/' + b.dataset.see; });
  $$('[data-rm]').forEach(b => b.onclick = () => confirm(nmx(b.dataset.rm) + ' を外しますか？（記録は残ります）') && db.ref('ippo/members/' + b.dataset.rm).remove());
  if ($('#addGo')) $('#addGo').onclick = () => { const u = $('#addU').value; if (!u) return; admit(u).catch(e => alert(e.message)); };
}

// ===== 取り組み =====
function assignStat(uid, R) {
  const as = Object.values(ASG[uid] || {}).filter(a => !(a.from && a.from > day(Date.now())));
  return { n: as.length, done: as.filter(a => asgProg(a, R, LOGALL[uid]).done).length };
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
    else if (l.ev === 'adone') out.push({ k: '課題', t: `言語聴覚士テキストに書き込んだ${l.bp ? '（' + esc(l.bp) + 'ページ）' : ''}` });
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
// ===== 模試の点 =====
const examList = () => Object.entries(EXAMS).filter(([, v]) => !v.noCalc).map(([k, v]) => ({ k, date: v.date || '' })).sort((a, b) => (b.date || '0') < (a.date || '0') ? -1 : 1);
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
    else left += '<p class="mut">AIの下書きはまだありません。</p>';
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

// ===== 配布資料（学生の画面の「配布資料」に出る） =====
let TDOCS = {};
const DOC_MAX = 7 * 1048576;  // DBの1つの値は10MBまで＝base64で1.33倍になる
async function renderDocs() {
  const box = $('#tab-docs');
  if (!renderDocs.on) { renderDocs.on = 1; box.addEventListener('click', docTap); }
  box.innerHTML = phead('file', '動かす', '配布資料', '載せるとすぐ、登録した学生の画面に出ます。', '') + `<div class="card"><h3>資料を載せる</h3>
    <div class="row"><input type="file" id="dF" accept="application/pdf,.pdf" aria-label="PDFを選ぶ"></div>
    <div class="row"><label>題 <input id="dT" maxlength="60" placeholder="例：冬休みの課題"></label><label>ひとこと（なくてもよい） <input id="dN" maxlength="100"></label></div>
    <div class="row"><button class="btn" id="dGo">載せる</button><span class="mut">PDFだけ・1つ7MBまで</span></div></div><h2>載せている資料</h2><div id="dL"><p class="mut">読み込み中…</p></div>`;
  $('#dF').onchange = () => { const f = $('#dF').files[0]; if (f && !$('#dT').value.trim()) $('#dT').value = f.name.replace(/\.pdf$/i, '').slice(0, 60); };
  $('#dGo').onclick = docAdd;
  await docList();
}
async function docList() {
  try { TDOCS = (await get('ippo/docs')) || {}; } catch (e) { $('#dL').innerHTML = '<p>読み込めませんでした：' + esc(e.message) + '</p>'; return; }
  const L = docSort(TDOCS);
  $('#dL').innerHTML = L.length ? L.map(d => docRow(d, `<button class="btn sub sm" data-ddel="${d.id}">消す</button>`)).join('') : '<p class="mut">まだありません。</p>';
}
async function docAdd() {
  const f = $('#dF').files[0], t = $('#dT').value.trim(), note = $('#dN').value.trim(), g = $('#dGo');
  if (!f) return alert('PDFを選んでください');
  if (!t) return alert('題を入れてください');
  if (f.size > DOC_MAX) return alert('7MBより大きいので載せられません（' + docSize(f.size) + '）');
  g.disabled = true; g.textContent = '載せています…';
  try {
    const s = await new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ng(new Error('ファイルを読めません')); r.readAsDataURL(f); });
    if (atob(s.slice(0, 8)).slice(0, 4) !== '%PDF') throw new Error('PDFではないファイルです');
    const id = db.ref('ippo/docs').push().key, d = { t, name: f.name, size: f.size, at: TS };
    if (note) d.note = note;
    await db.ref().update({ ['ippo/docfile/' + id]: s, ['ippo/docs/' + id]: d });
    await renderDocs();
  } catch (e) { alert('載せられませんでした：' + e.message); g.disabled = false; g.textContent = '載せる'; }
}
async function docTap(e) {
  const b = e.target.closest('[data-ddel]'); if (!b) return docClick(e, TDOCS);
  const id = b.dataset.ddel;
  if (!confirm(`「${TDOCS[id].t}」を消しますか？学生の画面からも消えます。`)) return;
  try { await db.ref().update({ ['ippo/docs/' + id]: null, ['ippo/docfile/' + id]: null }); await docList(); } catch (x) { alert('消せませんでした：' + x.message); }
}

// ===== 設定 =====
function renderCfg() {
  const t = CFG.target || {};
  $('#tab-cfg').innerHTML = phead('gear', '動かす', '設定', '', '') + `<div class="card"><h3>目標（学生のホームに「あと何日」を出す）</h3>
    <div class="row"><label>名前 <input id="cN" value="${esc(t.name || '')}" placeholder="例：12/24 模試"></label><label>日付 <input type="date" id="cD" value="${esc(t.date || '')}"></label></div>
    <h3>過去問の解説</h3><label class="chk"><input type="checkbox" id="cX"${CFG.kxOpen ? ' checked' : ''}> 学生に選択肢ごとの解説も見せる（外すと、全体の解説だけ）</label>
    <h3>お知らせ（学生のホームの上に出す）</h3><textarea id="cM">${esc(CFG.notice || '')}</textarea>
    <div class="row"><button class="btn" id="cGo">保存</button></div></div>`;
  $('#cGo').onclick = async () => {
    const NC = { target: { name: $('#cN').value.trim(), date: $('#cD').value }, notice: $('#cM').value.trim(), kxOpen: $('#cX').checked, at: TS, by: ME.email };
    await db.ref('ippo/config').update(NC); CFG = Object.assign({}, CFG, NC);  // 作業報告の課題（sets）を消さない
    alert('保存しました');
  };
}
