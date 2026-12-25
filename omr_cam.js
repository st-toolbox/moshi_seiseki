// 紙を撮るときのガイド（2026-12-25運営者「学生が四隅まで撮影しないことがある」「すべての読み込みにガイドを出す」「自動撮影はなくていい」）
// カメラの映像に四隅の枠を重ね、■が見つかった角から緑にする。4つそろったら撮るボタンが押せる。
// 使い方：読み込むだけ。スマホ・タブレットで input[type=file][capture] が押されたら割り込み、撮った写真をその input に入れて change を出す＝呼ぶ側は今までどおり
// カメラを使えない端末（アプリ内ブラウザなど）は、今までのカメラのまま
(function (g) {
  const R = g.OMR_READER; if (!R || !R.findCorners) return;
  const NAME = ['左上', '右上', '右下', '左下'], SKIP_MS = 8000;
  // 探す用紙：自作（■7mm）。ippo 以外は業者の用紙（■3mm）も
  const KINDS = [{ ratio: 182 / 269, mark: 7 / 182 }];
  if (!/\/ippo\//.test(location.pathname)) KINDS.push({ ratio: 197 / 284, mark: 3 / 197 });
  let pass = false, on = false;
  const can = () => matchMedia('(pointer:coarse)').matches && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof DataTransfer === 'function';

  document.addEventListener('click', e => {
    const i = e.target; if (!i || !i.matches || !i.matches('input[type=file][capture]') || pass || !can()) return;
    e.preventDefault(); if (!on) open(i);
  }, true);

  const CSS = `.oc{position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;font-family:inherit;touch-action:manipulation;-webkit-user-select:none;user-select:none}
.oc video,.oc svg{position:absolute;inset:0;width:100%;height:100%}.oc video{object-fit:cover}.oc svg{pointer-events:none}
.oc-m{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top) + 10px) 60px 10px;background:rgba(0,0,0,.72);text-align:center;font-size:16px;font-weight:700;line-height:24px;min-height:44px;box-sizing:border-box}
.oc-m.ok{background:#12734a}
.oc button{font:inherit;color:#fff;background:none;border:0;min-width:44px;min-height:44px;padding:0;cursor:pointer}
.oc .oc-x{position:absolute;right:8px;top:env(safe-area-inset-top);font-size:26px;line-height:44px;z-index:1}
.oc-b{position:absolute;left:0;right:0;bottom:0;padding:10px 12px calc(env(safe-area-inset-bottom) + 12px);background:rgba(0,0,0,.72);display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;font-size:13px}
.oc .oc-s{width:68px;height:68px;border-radius:50%;border:4px solid #777;background:#555;background-clip:content-box;padding:4px}
.oc .oc-s.ok{border-color:#fff;background-color:#2fc27f}
.oc .oc-k{text-align:right}.oc .oc-k[hidden]{display:block;visibility:hidden}
.oc-e{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#000;font-size:16px;text-align:center;padding:24px}.oc-e[hidden]{display:none}
.oc .oc-e button{border:1px solid #fff;border-radius:8px;padding:0 20px;font-weight:700}`;

  function open(input) {
    on = true;
    if (!document.getElementById('ocCss')) { const s = document.createElement('style'); s.id = 'ocCss'; s.textContent = CSS; document.head.appendChild(s); }
    const box = document.createElement('div'); box.className = 'oc'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '紙を撮る');
    box.innerHTML = `<video playsinline muted autoplay></video><svg></svg><div class="oc-m" aria-live="polite">カメラを開いています…</div><button type="button" class="oc-x" aria-label="閉じる">×</button>
<div class="oc-b"><button type="button" class="oc-p">写真を選ぶ</button><button type="button" class="oc-s" aria-label="撮る" disabled></button><button type="button" class="oc-k" hidden>このまま撮る</button></div>
<div class="oc-e" hidden><div>この端末ではガイドを出せません。</div><button type="button" class="oc-n">ふつうのカメラで撮る</button><button type="button" class="oc-p">写真を選ぶ</button></div>`;
    document.body.appendChild(box);
    const $ = s => box.querySelector(s), v = $('video'), svg = $('svg'), msg = $('.oc-m'), sh = $('.oc-s');
    const keep = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden';
    let st = null, dead = false, timer = 0, last = null, t0 = 0, miss = 0;
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const close = () => { if (dead) return; dead = true; on = false; clearTimeout(timer); st && st.getTracks().forEach(t => t.stop()); document.documentElement.style.overflow = keep; document.removeEventListener('keydown', esc); removeEventListener('resize', guide); document.removeEventListener('visibilitychange', vis); box.remove(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    const vis = () => { if (!document.hidden && !dead) v.play().catch(() => {}); };
    const fail = () => { if (!dead) $('.oc-e').hidden = false; };
    // 端末の元の選び方に渡す（cam＝元のカメラ・そうでなければ写真を選ぶ）
    const native = cam => { close(); const c = input.getAttribute('capture'); if (!cam) input.removeAttribute('capture'); pass = true; try { input.click(); } finally { pass = false; input.setAttribute('capture', c); } };
    $('.oc-x').onclick = close; box.querySelectorAll('.oc-p').forEach(b => b.onclick = () => native(false)); $('.oc-n').onclick = () => native(true);
    sh.onclick = $('.oc-k').onclick = shoot;
    document.addEventListener('keydown', esc); document.addEventListener('visibilitychange', vis); addEventListener('resize', guide);

    // 見えている範囲（映像の座標）。画面に出ていない所は撮らない＝見えたとおりに写る
    const view = () => { const W = box.clientWidth, H = box.clientHeight, k = Math.max(W / v.videoWidth, H / v.videoHeight), w = W / k, h = H / k; return { x: (v.videoWidth - w) / 2, y: (v.videoHeight - h) / 2, w, h, k }; };
    // 撮る範囲＝黄色の枠とそのまわり（縦長の画面だと上下に机が広く入り、■が小さくなって読み損ねる）
    const shotArea = () => { const V = view(), m = G.w * .12, x0 = Math.max(0, G.x - m), y0 = Math.max(0, G.y - m), x1 = Math.min(box.clientWidth, G.x + G.w + m), y1 = Math.min(box.clientHeight, G.y + G.h + m); return { x: V.x + x0 / V.k, y: V.y + y0 / V.k, w: (x1 - x0) / V.k, h: (y1 - y0) / V.k }; };
    let G = null, marks = [null, null, null, null];
    function guide() {   // 紙の枠（A4）と四隅の的
      const W = box.clientWidth, H = box.clientHeight, a = msg.offsetHeight + 10, b = $('.oc-b').offsetHeight + 10, h0 = H - a - b, w = Math.min(W - 20, h0 * 210 / 297), h = w * 297 / 210;
      const x = (W - w) / 2, y = a + (h0 - h) / 2, m = w * 14 / 210, s = w * .17;
      G = { x, y, w, h, s, c: [[x + m, y + m], [x + w - m, y + m], [x + w - m, y + h - m], [x + m, y + h - m]] }; draw();
    }
    function draw() {
      if (!G) return; const q = G.s * .5, t = G.w * 7 / 420, all = marks.every(Boolean);
      svg.innerHTML = `<path fill="rgba(0,0,0,.35)" fill-rule="evenodd" d="M0 0H9999V9999H0ZM${G.x} ${G.y}h${G.w}v${G.h}h${-G.w}Z"/><rect x="${G.x}" y="${G.y}" width="${G.w}" height="${G.h}" rx="4" fill="none" stroke="${all ? '#2fc27f' : 'rgba(255,255,255,.7)'}" stroke-width="2"/>`
        + G.c.map(([x, y], i) => { const o = marks[i], c = o ? '#2fc27f' : '#ffd23f', X = o ? o[0] : x, Y = o ? o[1] : y, z = o ? Math.max(t * 1.7, 13) : q;
          return `<rect x="${X - z}" y="${Y - z}" width="${2 * z}" height="${2 * z}" rx="3" fill="${o ? 'rgba(47,194,127,.25)' : 'none'}" stroke="${c}" stroke-width="4"/>` + (o ? '' : `<rect x="${x - t}" y="${y - t}" width="${2 * t}" height="${2 * t}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="4 3"/>`); }).join('');
    }
    // 1こまを調べる：4つそろった組があればその4つ。無ければ、的の近くにある■だけ拾う（どの角が足りないかを言うため）
    function look() {
      const V0 = view(), V = shotArea(), f = 900 / Math.max(V.w, V.h); cv.width = Math.round(V.w * f); cv.height = Math.round(V.h * f);
      cx.drawImage(v, V.x, V.y, V.w, V.h, 0, 0, cv.width, cv.height);
      const g0 = R.toGray(cx.getImageData(0, 0, cv.width, cv.height)), k = V0.k / f, ox = (V.x - V0.x) * V0.k, oy = (V.y - V0.y) * V0.k, W = box.clientWidth, mm = G.w / 210;
      // ■らしい塊：正方形に近い物だけ（塗った丸は縦長か横長なので外れる）
      const S = R.downscale(g0, 900), B = R.binarize(S, Math.max(15, Math.round(Math.max(S.w, S.h) / 14)) | 1, .72);
      const sq = R.components(B, S.w, S.h).filter(c => !c.edge && c.area >= 12 && c.area / (c.bw * c.bh) >= .72 && c.bw / c.bh > .78 && c.bw / c.bh < 1.28).map(c => ({ x: (c.cx + .5) * S.f * k + ox, y: (c.cy + .5) * S.f * k + oy, s: Math.sqrt(c.area) * S.f * k / mm, q: c.area / (c.bw * c.bh) }));
      const near = (p, q, d) => Math.abs(p[0] - q[0]) < d && Math.abs(p[1] - q[1]) < d;
      for (const K of KINDS) {
        const P = R.findCorners(g0, K.ratio, K.mark); if (!P) continue;
        const p = P.map(a => [a[0] * k + ox, a[1] * k + oy]), l = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
        const o = p.slice().sort((a, b) => a[1] - b[1]), up = o.slice(0, 2).sort((a, b) => a[0] - b[0]), dn = o.slice(2).sort((a, b) => a[0] - b[0]);
        const tw = Math.hypot(up[0][0] - up[1][0], up[0][1] - up[1][1]), sd = Math.hypot(up[0][0] - dn[0][0], up[0][1] - dn[0][1]);
        const z = Math.min(tw, sd) / mm * K.mark;   // この大きさの紙なら■はこの大きさのはず
        if (!p.every(a => sq.some(c => near(a, [c.x, c.y], 3 * mm) && c.s > z * .85 && c.s < z * 1.3))) continue;
        const sure = p.every(a => sq.some(c => near(a, [c.x, c.y], 3 * mm) && c.q > .85));   // 塗った丸（.79）でなく四角と言い切れる
        if (sure && tw > sd) return { m: [null, null, null, null], t: '紙をたてに置きます' };
        if (sure && tw < W * .5) return { m: [null, null, null, null], t: 'もっと近づけます' };
        // 4つとも黄色の枠の所にあり、どれも■の形のときだけ「そろった」にする（紙が切れていると、中の塗った丸4つを拾うことがある）
        const m = [up[0], up[1], dn[1], dn[0]];
        if (m.every((a, i) => near(a, G.c[i], G.s * .75))) return { m, ok: true };
      }
      const cs = sq.filter(c => KINDS.some(K => c.s > K.mark * 182 * .7 && c.s < K.mark * 182 * 1.4));
      const m = G.c.map(([x, y]) => { const a = cs.filter(c => near([c.x, c.y], [x, y], G.s * .75)).sort((p, q) => q.s - p.s)[0]; return a ? [a.x, a.y] : null; });
      return { m: m.filter(Boolean).length > 1 ? m : [null, null, null, null] };   // 1つだけなら文字の塊のことがある＝出さない
    }
    function tick() {
      if (dead) return; const a = performance.now();
      try {
        if (v.videoWidth && !document.hidden) {
          const r = look(); miss = r.ok ? 0 : miss + 1;
          if (r.ok) last = r;                      // 手ぶれで1〜2こま見失っても、緑を消さない
          const now = r.ok || miss > 2 || !last ? r : last; if (miss > 2) last = null;
          marks = now.m; const ok = !!now.ok, no = NAME.filter((_, i) => !marks[i]);
          sh.disabled = !ok; sh.classList.toggle('ok', ok); msg.classList.toggle('ok', ok);
          const t = ok ? 'そろいました。撮れます' : now.t || (no.length === 4 ? '四隅の■を黄色の枠に合わせます' : no.length ? no.join('と') + 'の■が写っていません' : '真上から、まっすぐ写します');
          if (msg.textContent !== t) msg.textContent = t;
          $('.oc-k').hidden = ok || a - t0 < SKIP_MS; draw();
        }
      } catch (e) { console.warn(e); }
      timer = setTimeout(tick, Math.max(120, (performance.now() - a) * 1.5));   // 遅い端末では間をあける
    }
    function shoot() {
      if (dead || !v.videoWidth) return; clearTimeout(timer); sh.disabled = true;
      const V = shotArea(), f = Math.min(1, 2400 / Math.max(V.w, V.h)), c = document.createElement('canvas'); c.width = Math.round(V.w * f); c.height = Math.round(V.h * f);
      c.getContext('2d').drawImage(v, V.x, V.y, V.w, V.h, 0, 0, c.width, c.height);
      c.toBlob(b => { if (dead) return; close(); const d = new DataTransfer(); d.items.add(new File([b], '撮影した写真.jpg', { type: 'image/jpeg' })); input.files = d.files; input.dispatchEvent(new Event('change', { bubbles: true })); }, 'image/jpeg', .93);
    }
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } }).then(s => {
      if (dead) return s.getTracks().forEach(t => t.stop());
      st = s; s.getVideoTracks()[0].addEventListener('ended', fail); v.srcObject = s;
      return v.play().catch(() => {}).then(() => {
        // 業者の用紙は■が3mm＝粗い映像では読めない。元のカメラに渡す（1080p で誤り0・720p で読めず）
        if (KINDS.length > 1 && v.videoWidth && Math.min(v.videoWidth, v.videoHeight) < 1000) return fail();
        t0 = performance.now(); msg.textContent = '四隅の■を黄色の枠に合わせます'; guide(); tick(); });
    }).catch(fail);
  }
  g.OMR_CAM = { can };
})(window);
