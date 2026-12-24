// 作業報告（2026-12-25）：紙で解いた問題を「○×・余裕だった・調べて書いた」で報告する。直接押す／作業報告の紙をカメラで撮る、のどちらでも。
// 問題の並びは DB の ippo/config/sets ＝[{id,title,from,due,days:[{d,t,ids}]}] か [{id,title,y:26}]（その回の200問を20問ずつ）。
// 記録＝○× は ev:'kq'・paper:1・st:セット、余裕・書いた は ev:'tk'（qid,e,w,st）。変わった分だけ足す（時間には数えない）。
// 写真はこの端末の中で読むだけ＝送らない・残さない。押しかけは端末（localStorage）に残す。
const RG = { id: '', E: {}, flag: {}, cam: null, open: {}, msg: '' };
const rgKey = id => 'ippo_reg_' + UID + '_' + id;
const rgSave = () => { try { Object.keys(RG.E).length ? localStorage.setItem(rgKey(RG.id), JSON.stringify(RG.E)) : localStorage.removeItem(rgKey(RG.id)); } catch (e) {} };
function rgPick(id) {
  RG.id = id; RG.flag = {}; RG.cam = null; RG.open = {}; RG.msg = '';
  try { RG.E = JSON.parse(localStorage.getItem(rgKey(id)) || '{}') || {}; } catch (e) { RG.E = {}; }
}
const rgNow = () => { const L = setList(CONFIG); return L.find(s => s.id === RG.id) || L[0] || null; };
// 記録のある今の状態に、押しかけを重ねる
const rgBase = (P, id) => P.q[id] || { ok: null, e: 0, w: 0 };
const rgVal = (P, id) => Object.assign({}, rgBase(P, id), RG.E[id] || {});
const rgDiff = (P, S) => S.ids.filter(id => { const a = rgBase(P, id), b = rgVal(P, id); return b.ok !== null && (a.ok !== b.ok || a.e !== b.e || a.w !== b.w); });

async function renderReg() {
  const box = $('#tab-reg'), sub = hashParts()[1];
  const L = setList(CONFIG);
  if (!L.length) { box.innerHTML = phead('check', '', '作業報告', '', '') + '<p class="mut">いまはありません。</p>'; return; }
  if (sub && sub !== RG.id && L.some(s => s.id === sub)) rgPick(sub);
  if (!RG.id || !L.some(s => s.id === RG.id)) rgPick(L[0].id);
  if (!KS.ready) {
    box.innerHTML = '<p class="mut">読み込み中…</p>';
    try { await kqEvery(); kqIndex(); KS.ready = true; } catch (e) { box.innerHTML = '<p>読み込めませんでした：' + esc(e.message) + '</p>'; return; }
    if (curTab() !== 'reg') return;
  }
  drawReg();
}
function drawReg() {
  const S = rgNow(), P = setProg(S, LOGS), L = setList(CONFIG), td = day(Date.now()), cam = !S.y && S.ids.length <= 60 && window.OMR_LAYOUT_HOKOKU && window.OMR_UI;
  let no = 0;
  let h = phead('check', '', esc(S.title.replace(/の課題$/, '') + 'の作業報告'), cam ? 'どちらでも報告できます。' : '', ringHtml(pct(P.n, S.ids.length), `<b class="num">${P.n}</b> / ${S.ids.length} 問`, ''), 1);
  if (L.length > 1) h += `<div class="rgset">${L.map(s => `<button data-set="${esc(s.id)}" class="${s.id === S.id ? 'on' : ''}">${esc(s.title)}</button>`).join('')}</div>`;
  if (RG.msg) h += `<div class="rgok">${RG.msg}</div>`;
  if (cam) h += `<div class="rgway"><label class="btn">${ic('camera')}カメラで撮る<input id="rgF" type="file" accept="image/*,application/pdf" capture="environment" hidden></label><button class="btn sub" id="rgGo">${ic('pen')}直接登録する</button></div><div id="rgMsg"></div>`;
  if (RG.cam && RG.cam.ng) h += `<div class="card rgcam"><img src="${RG.cam.img}" alt="撮った写真" id="rgImg"><div><b class="hot">${RG.cam.ng}</b><p>自分で入力できます。下の○×を押して、「登録する」を押します。</p><p class="mut">撮り直すときは、四隅の■を4つとも入れて、明るい所で真上から。</p><button class="btn" id="rgMe">${ic('pen')}自分で入力する</button></div></div>`;
  else if (RG.cam) h += `<div class="card rgcam"><img src="${RG.cam.img}" alt="読んだ写真" id="rgImg"><div><b>${RG.cam.n}問を読みました。</b><p>${RG.cam.nf ? `オレンジの${RG.cam.nf}問を直して、` : '紙と同じか見て、'}「登録する」を押します。</p></div></div>`;
  h += '<div class="rglist" id="rgL">';
  // 開いておく日＝今日の分（無ければ、まだ終わっていない最初の日）
  const undone = S.days.findIndex(d => d.ids.some(id => !P.q[id])), ti = S.days.findIndex(d => d.d === td), df = ti >= 0 && S.days[ti].ids.some(id => !P.q[id]) ? ti : undone;
  S.days.forEach((d, i) => {
    const dn = d.ids.filter(id => P.q[id]).length, ed = d.ids.some(id => RG.E[id]), op = RG.open[i] != null ? RG.open[i] : (i === df || ed);
    h += `<details data-i="${i}"${op ? ' open' : ''}><summary><b>${d.d ? jmdS(d.d) + '　' : ''}${esc(d.t)}</b><span class="${dn === d.ids.length ? 'dn' : ''}">${dn === d.ids.length ? '✓ ' : ''}${dn} / ${d.ids.length}問</span></summary>
      <div class="rgh"><i>番号</i><i>○</i><i>×</i><i>余裕だった</i><i>調べて<br>書いた</i></div>`;
    d.ids.forEach(id => {
      no++; const v = rgVal(P, id), c = RG.flag[id] ? ' fl' : '', b = (k, on, t, a) => `<button data-k="${k}" class="k${k}${on ? ' on' : ''}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${a}">${t}</button>`;
      h += `<div class="rgr${c}" data-q="${id}"><b class="num">${S.y ? id.split('-')[1] : no}</b>${b(0, v.ok === 1, '○', '正解')}${b(1, v.ok === 0, '×', 'まちがい')}${b(2, v.e, '余裕', '余裕だった')}${b(3, v.w, '書いた', '調べて書いた')}</div>`;
    });
    h += '</details>';
  });
  h += '</div><div class="rgbar"><span id="rgN"></span><button class="btn" id="rgS">登録する</button></div>';
  $('#tab-reg').innerHTML = h; rgBar();
  $$('.rgset button').forEach(b => b.onclick = () => { rgPick(b.dataset.set); if (location.hash === '#reg/' + RG.id) drawReg(); else location.hash = 'reg/' + RG.id; });
  $$('#rgL details').forEach(d => d.ontoggle = () => { RG.open[d.dataset.i] = d.open; });
  $('#rgL').onclick = e => {
    const b = e.target.closest('button[data-k]'); if (!b) return;
    const r = b.closest('.rgr'), id = r.dataset.q, k = +b.dataset.k, v = rgVal(P, id);
    if (k < 2) { const n = k ? 0 : 1; v.ok = v.ok === n && !P.q[id] ? null : n; }
    else if (k === 2) { v.e = v.e ? 0 : 1; if (v.e) v.w = 0; }
    else { v.w = v.w ? 0 : 1; if (v.w) v.e = 0; }
    const a = rgBase(P, id);
    if (a.ok === v.ok && a.e === v.e && a.w === v.w) delete RG.E[id]; else RG.E[id] = { ok: v.ok, e: v.e, w: v.w };
    if (v.ok !== null) delete RG.flag[id];
    r.classList.toggle('fl', !!RG.flag[id]);
    r.querySelectorAll('button').forEach((x, i) => { const on = [v.ok === 1, v.ok === 0, v.e, v.w][i]; x.classList.toggle('on', !!on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    rgSave(); rgBar();
  };
  $('#rgS').onclick = rgSend;
  if (cam) {
    const go = () => { const i = df >= 0 ? df : 0, d = $(`#rgL details[data-i="${i}"]`); d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    $('#rgGo').onclick = go; if ($('#rgMe')) $('#rgMe').onclick = go;
    $('#rgF').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) rgScan(f); };
  }
  if ($('#rgImg')) $('#rgImg').onclick = () => $('#rgImg').classList.toggle('big');
}
const jmdS = s => { const [, m, d] = s.split('-'); return +m + '/' + +d; };
function rgBar() {
  const S = rgNow(), P = setProg(S, LOGS), n = rgDiff(P, S).length, half = S.ids.filter(id => RG.E[id] && RG.E[id].ok === null).length;
  $('#rgN').textContent = half ? `○か×がまだの問題 ${half}問` : n ? `${n}問` : ''; $('#rgN').className = half ? 'hot' : '';
  $('#rgS').disabled = !n;
}
// 横向きの写真は90度回してもう一度読む
function rgRead(cv) {
  let r = OMR_UI.readCanvas(cv); if (r.ok && r.sheet === 'hokoku') return { r, cv };
  const c = document.createElement('canvas'); c.width = cv.height; c.height = cv.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(cv, 0, 0);
  const r2 = OMR_UI.readCanvas(c); return r2.ok && r2.sheet === 'hokoku' ? { r: r2, cv: c } : { r, cv };
}
async function rgScan(f) {
  const m = $('#rgMsg'), S = rgNow(), P = setProg(S, LOGS); m.innerHTML = '<p class="mut">読んでいます…</p>'; RG.msg = '';
  try {
    const pg = (await OMR_UI.fileToPages(f))[0]; await new Promise(r => setTimeout(r, 30));
    const { r, cv } = rgRead(pg.canvas);
    const k = Math.min(1, 900 / cv.width), c = document.createElement('canvas'); c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
    const x = c.getContext('2d'); x.drawImage(cv, 0, 0, c.width, c.height);
    if (!r.ok || r.sheet !== 'hokoku') {   // 読めなくても、写真を見ながら自分で入力できる（押しかけは消さない）
      RG.cam = { img: c.toDataURL('image/jpeg', .7), ng: r.ok ? '作業報告の紙ではありません。' : '読めませんでした。' };
      drawReg(); $('.rgcam').scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
    }
    let n = 0, nf = 0; RG.flag = {};
    S.ids.forEach((id, i) => {
      const w = r.rows[i + 1]; if (!w) return; n++;
      const a = rgBase(P, id), both = w.e && w.w, v = { ok: w.ok === null ? a.ok : w.ok, e: both ? 0 : w.e, w: w.w };
      if (w.f) { RG.flag[id] = 1; nf++; }
      if (a.ok === v.ok && a.e === v.e && a.w === v.w) delete RG.E[id]; else RG.E[id] = Object.assign(v, { c: 1 });
    });
    x.lineWidth = 2.5;
    r.marks.forEach(b => { if (!b.on && !b.faint) return; x.strokeStyle = b.faint ? '#D98A00' : '#1F8A5B'; x.beginPath(); x.arc(b.x * k, b.y * k, b.r * k * 1.5, 0, 7); x.stroke(); });
    RG.cam = { img: c.toDataURL('image/jpeg', .7), n, nf }; RG.open = {};
    S.days.forEach((d, i) => { if (d.ids.some(id => RG.flag[id])) RG.open[i] = true; });
    rgSave(); drawReg(); $('.rgcam').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { m.innerHTML = '<p class="hot">この写真は開けませんでした。</p><p>撮り直すか、「直接登録する」で自分で入力します。</p>'; }
}
async function rgSend() {
  if (TEACHER) { alert('先生のアカウントでは記録しません'); return; }
  const S = rgNow(), P = setProg(S, LOGS), L = rgDiff(P, S); if (!L.length) return;
  const nf = L.filter(id => RG.flag[id]).length;
  if (nf && !confirm(`オレンジの${nf}問は、まだ直していません。このまま登録しますか？`)) return;
  const b = $('#rgS'); b.disabled = true; b.textContent = '登録中…'; const on = day(Date.now());
  try {
    await Promise.all(L.map(async id => {
      const a = rgBase(P, id), v = rgVal(P, id), c = v.c ? { cam: 1 } : {}, ps = [];
      if (a.ok !== v.ok) ps.push(log(Object.assign({ ev: 'kq', page: 'kq', qid: id, ok: v.ok, s: KQS[id], paper: 1, on, st: S.id }, c)));
      if (a.e !== v.e || a.w !== v.w) ps.push(log(Object.assign({ ev: 'tk', qid: id, e: v.e, w: v.w, st: S.id }, c)));
      await Promise.all(ps); delete RG.E[id]; delete RG.flag[id];
    }));
    rgSave(); RG.cam = null; RG.open = {}; KS.list = [];
    const Q = setProg(S, LOGS); RG.msg = Q.n >= S.ids.length ? '全部、報告できました。' : '報告できました。';
    drawReg(); renderSide(); renderFacts(); $('#main').scrollTop = 0; window.scrollTo(0, 0); RG.msg = '';
  } catch (e) { rgSave(); alert('登録できませんでした。電波を確かめて、もう一度押してください。'); drawReg(); }
}
// ホームの札
function regHome() {
  const td = day(Date.now()), S = setList(CONFIG).find(s => !s.y && (!s.from || s.from <= td) && (!s.due || day(new Date(s.due + 'T00:00:00').getTime() + 14 * 864e5) >= td)); if (!S) return '';
  const P = setProg(S, LOGS), d = S.days.find(x => x.d === td);
  return `<a class="act regc" href="#reg/${esc(S.id)}"><span class="aic">${ic('check')}</span><span class="atx"><b>${esc(S.title)}　<span class="num">${P.n}</span> / ${S.ids.length}問</b><span>${P.n >= S.ids.length ? '全部、報告できました' : d ? '今日は ' + esc(d.t) + '　' + d.ids.length + '問' : S.due ? jmdS(S.due) + 'まで' : ''}</span><i class="abar"><i style="width:${pct(P.n, S.ids.length)}%"></i></i></span><span class="ago">報告する ${ic('go')}</span></a>`;
}
