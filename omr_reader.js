// 紙のマークシートの読み取り（画像1枚＝用紙1枚）。外部ライブラリなし。
// 手順：四隅の■を探す → 射影変換 → 向き（左上の黒帯）を決める → 左右の目印で行ごとの歪みを補正
//       → 丸ごとに「中の暗さ÷周りの紙の白さ」を測る → 行ごとに塗りを決める（2つ塗り・薄い塗りは要確認）
(function (g) {
  const L = g.OMR_LAYOUT;
  // 判定のしきい値（暗さ 0＝紙の白・1＝真っ黒）
  const TH = 0.30, GAP = 0.17;       // 塗った：暗さ≥TH かつ 行の中央値より GAP 以上暗い
  const TH_F = 0.15, GAP_F = 0.08;   // 薄い塗り（要確認）
  const MULTI = 0.55;                // 2番目が1番目の55%以上なら2つ塗り

  function toGray(img) {
    const { data, width: w, height: h } = img, px = new Float32Array(w * h);
    for (let i = 0, j = 0; i < px.length; i++, j += 4) px[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    return { w, h, px };
  }
  function downscale(G, maxSide) {
    const f = Math.max(1, Math.ceil(Math.max(G.w, G.h) / maxSide));
    if (f === 1) return { ...G, f };
    const w = Math.floor(G.w / f), h = Math.floor(G.h / f), px = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = 0; dy < f; dy++) { const o = (y * f + dy) * G.w + x * f; for (let dx = 0; dx < f; dx++) s += G.px[o + dx]; }
      px[y * w + x] = s / (f * f);
    }
    return { w, h, px, f };
  }
  function binarize(G, win, k) {
    const { w, h, px } = G, W = w + 1, I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += px[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
    const r = win >> 1, B = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const m = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
        B[y * w + x] = px[y * w + x] < m * k ? 1 : 0;
      }
    }
    return B;
  }
  function components(B, w, h) {
    const lab = new Int32Array(w * h), out = [], st = [];
    for (let i = 0; i < B.length; i++) {
      if (!B[i] || lab[i]) continue;
      const id = out.length + 1;
      let area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      st.push(i); lab[i] = id;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w;
        area++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && B[p - 1] && !lab[p - 1]) { lab[p - 1] = id; st.push(p - 1); }
        if (x < w - 1 && B[p + 1] && !lab[p + 1]) { lab[p + 1] = id; st.push(p + 1); }
        if (y > 0 && B[p - w] && !lab[p - w]) { lab[p - w] = id; st.push(p - w); }
        if (y < h - 1 && B[p + w] && !lab[p + w]) { lab[p + w] = id; st.push(p + w); }
      }
      out.push({ area, cx: sx / area, cy: sy / area, bw: x1 - x0 + 1, bh: y1 - y0 + 1, edge: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1 });
    }
    return out;
  }

  // 射影変換 mm→px（4点）
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v]); b.push(v);
    }
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
  }

  function sample(G, x, y) {
    if (x < 0 || y < 0 || x > G.w - 2 || y > G.h - 2) return 255;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * G.w + x0, p = G.px;
    return (p[i] * (1 - fx) + p[i + 1] * fx) * (1 - fy) + (p[i + G.w] * (1 - fx) + p[i + G.w + 1] * fx) * fy;
  }
  const pct = (arr, q) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

  // 丸の暗さ（中の平均 ÷ 外周の紙の白さ）
  // ry を渡すと楕円（横の半径 r・縦の半径 ry）
  function bubbleDark(G, map, off, cx, cy, r, ry) {
    const R = ry || r, ri = r * 0.62, rj = R * 0.62, st = Math.min(ri, rj) / 3, inner = [], ring = [];
    for (let dy = -rj; dy <= rj + 1e-9; dy += st) for (let dx = -ri; dx <= ri + 1e-9; dx += st) {
      if ((dx / ri) ** 2 + (dy / rj) ** 2 > 1 + 1e-9) continue;
      const [u, v] = map(cx + dx, cy + dy); inner.push(sample(G, u + off[0], v + off[1]));
    }
    for (const rr of [1.35, 1.55]) for (let a = 0; a < 20; a++) {
      const t = a * Math.PI / 10, [u, v] = map(cx + Math.cos(t) * r * rr, cy + Math.sin(t) * R * rr);
      ring.push(sample(G, u + off[0], v + off[1]));
    }
    const m = inner.reduce((s, v) => s + v, 0) / inner.length, bg = Math.max(pct(ring, 0.75), 1);
    return Math.max(0, Math.min(1, 1 - m / bg));
  }
  // 長方形の暗さ（向き判定・時間帯コード）
  function rectDark(G, map, cx, cy, w, h) {
    const inner = [], ring = [];
    for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) {
      const [u, v] = map(cx + (i / 6 - 0.5) * w * 0.7, cy + (j / 4 - 0.5) * h * 0.7); inner.push(sample(G, u, v));
    }
    for (let a = 0; a < 24; a++) {
      const t = a * Math.PI / 12, [u, v] = map(cx + Math.cos(t) * (w / 2 + 2), cy + Math.sin(t) * (h / 2 + 2)); ring.push(sample(G, u, v));
    }
    const m = inner.reduce((s, v) => s + v, 0) / inner.length, bg = Math.max(pct(ring, 0.75), 1);
    return Math.max(0, Math.min(1, 1 - m / bg));
  }
  // 目印（黒い長方形）の実際の中心をその近くで探す → 予想位置とのずれ(px)
  function findMark(G, map, x, y, w, h, winX, winY) {
    const [px0, py0] = map(x, y), [pxs, pys] = map(x + 1, y), s = Math.hypot(pxs - px0, pys - py0);
    const rx = Math.ceil(winX * s), ry = Math.ceil(winY * s);
    const xa = Math.max(0, Math.round(px0 - rx)), xb = Math.min(G.w - 1, Math.round(px0 + rx));
    const ya = Math.max(0, Math.round(py0 - ry)), yb = Math.min(G.h - 1, Math.round(py0 + ry));
    if (xb <= xa || yb <= ya) return null;
    const vals = [];
    for (let yy = ya; yy <= yb; yy += 2) for (let xx = xa; xx <= xb; xx += 2) vals.push(G.px[yy * G.w + xx]);
    const lim = pct(vals, 0.9) * 0.55;
    let n = 0, sx = 0, sy = 0;
    for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) if (G.px[yy * G.w + xx] < lim) { n++; sx += xx; sy += yy; }
    const exp = w * h * s * s;
    if (n < exp * 0.3 || n > exp * 3) return null;
    return [sx / n - px0, sy / n - py0, s];
  }

  function decide(vals) {
    const s = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const n = s.length, med = n % 2 ? s[(n - 1) / 2][0] : (s[n / 2 - 1][0] + s[n / 2][0]) / 2;
    const [v1, i1] = s[0], [v2, i2] = s[1];
    if (v1 >= TH && v1 - med >= GAP) {
      if (v2 >= TH && v2 - med >= GAP && v2 >= v1 * MULTI) return { v: i1, flag: 'multi', alt: i2 };
      return { v: i1 };
    }
    if (v1 >= TH_F && v1 - med >= GAP_F) return { v: null, flag: 'faint', alt: i1 };
    return { v: null };
  }

  // 四隅の■を探す（縮小画像で塊を拾い、用紙の形に合う4つの組を選ぶ）
  function findCorners(G, ratio = 182 / 269, mark = 7 / 182, many = 0) {
    const S = downscale(G, 900), B = binarize(S, Math.max(15, Math.round(Math.max(S.w, S.h) / 14)) | 1, 0.72);
    const comp = components(B, S.w, S.h).filter(c => !c.edge && c.area >= 12 && c.area < S.w * S.h * 0.02
      && c.area / (c.bw * c.bh) >= 0.72 && c.bw / c.bh > 0.6 && c.bw / c.bh < 1.67)
      .sort((a, b) => b.area - a.area).slice(0, 18);
    let best = null; const cands = [];
    const n = comp.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
      const q = [comp[a], comp[b], comp[c], comp[d]];
      const ar = q.map(p => p.area), amax = Math.max(...ar), amin = Math.min(...ar);
      if (amax / amin > 3) continue;
      const cx = q.reduce((s, p) => s + p.cx, 0) / 4, cy = q.reduce((s, p) => s + p.cy, 0) / 4;
      q.sort((p1, p2) => Math.atan2(p1.cy - cy, p1.cx - cx) - Math.atan2(p2.cy - cy, p2.cx - cx));
      let sign = 0, convex = true;
      for (let i = 0; i < 4; i++) {
        const p = q[i], r = q[(i + 1) % 4], t = q[(i + 2) % 4];
        const cr = (r.cx - p.cx) * (t.cy - r.cy) - (r.cy - p.cy) * (t.cx - r.cx);
        const sg = Math.sign(cr); if (!sign) sign = sg; else if (sg !== sign) { convex = false; break; }
      }
      if (!convex) continue;
      const len = i => Math.hypot(q[i].cx - q[(i + 1) % 4].cx, q[i].cy - q[(i + 1) % 4].cy);
      const s0 = len(0), s1 = len(1), s2 = len(2), s3 = len(3);
      const o1 = Math.min(s0, s2) / Math.max(s0, s2), o2 = Math.min(s1, s3) / Math.max(s1, s3);
      if (o1 < 0.6 || o2 < 0.6) continue;
      const A1 = (s0 + s2) / 2, A2 = (s1 + s3) / 2, short = Math.min(A1, A2), asp = short / Math.max(A1, A2);
      if (Math.abs(asp - ratio) > 0.17) continue;
      const sz = Math.sqrt((ar.reduce((s, v) => s + v, 0) / 4)) / (short * mark);
      if (sz < 0.45 || sz > 2.2) continue;
      const score = Math.abs(asp - ratio) * 3 + (2 - o1 - o2) + Math.abs(Math.log(sz)) + (amax / amin - 1) * 0.3 - short / Math.max(S.w, S.h) * 0.5;
      const cand = { score, pts: q.map(p => [(p.cx + 0.5) * S.f, (p.cy + 0.5) * S.f]) };
      if (many) cands.push(cand);
      if (!best || score < best.score) best = cand;
    }
    if (many) return cands.sort((a, b) => a.score - b.score).slice(0, many).map(c => c.pts);
    return best && best.pts;
  }

  // 画像（ImageData）1枚を読む。先に自前の用紙（v1）、だめならネクサスの用紙を試す
  function read(img) {
    const G = toGray(img);
    if (g.OMR_LAYOUT_HOKOKU) { const h = readHokoku(G); if (h.ok) return h; }  // 作業報告の紙（学生の「登録」の画面だけ部品を読み込む）
    const r1 = readV1(G);
    if (r1.ok && r1.tracksFound >= r1.tracksTotal / 2) return r1;
    if (!g.OMR_LAYOUT_NEXUS) return r1;
    const r2 = readNexus(G);
    if (r2.ok) return r2;
    // 国試塾の用紙（四隅の■が無い＝上の2つが読めなかったときだけ試す）
    const r3 = g.OMR_LAYOUT_KOKUSHIJUKU ? readKokushijuku(img) : { ok: false, stage: -1 };
    if (r3.ok) return r3;
    if (r1.ok) return r1;
    if (r2.stage >= 2) return r2;   // 向きが決まった＝ネクサスの用紙のときだけネクサスの理由
    if (r3.stage >= 1) return r3;   // 左の目印の並びが見つかった＝国試塾の用紙のときだけ国試塾の理由
    return r1;
  }

  // 作業報告の紙（ippo/hokoku_layout.js）。1問に4つの丸（0=○ 1=× 2=余裕だった 3=調べて書いた）を1つずつ決める
  // 返り値 rows[番号]＝{ok:1|0|null, e:0|1, w:0|1, f:要確認}。何も塗っていない行は入れない
  function readHokoku(G) {
    const H = g.OMR_LAYOUT_HOKOKU, P = findCorners(G); if (!P) return { ok: false, reason: '四隅の■が見つからない' };
    const C = H.corner, src = [C.TL, C.TR, C.BR, C.BL]; let best = null;
    for (let k = 0; k < 4; k++) {
      const dst = [0, 1, 2, 3].map(i => P[(k + i) % 4]), d = (a, b) => Math.hypot(dst[a][0] - dst[b][0], dst[a][1] - dst[b][1]);
      if (d(0, 1) + d(3, 2) > d(0, 3) + d(1, 2)) continue;
      const m = homography(src, dst); if (!m) continue;
      const sc = rectDark(G, m, H.probe.x, H.probe.y, H.probe.w, H.probe.h) - rectDark(G, m, H.antiProbe.x, H.antiProbe.y, H.antiProbe.w, H.antiProbe.h);
      if (!best || sc > best.sc) best = { sc, dst, m };
    }
    if (!best || best.sc < 0.25) return { ok: false, reason: '作業報告の紙ではない' };
    let map = best.m;
    const dst2 = src.map((p, i) => { const f = findMark(G, map, p[0], p[1], C.size, C.size, 6, 6); return f ? [best.dst[i][0] + f[0], best.dst[i][1] + f[1]] : best.dst[i]; });
    map = homography(src, dst2) || map;
    const pxPerMm = Math.hypot(...[0, 1].map(i => map(105, 150)[i] - map(106, 150)[i]));
    const T = H.track; let found = 0;
    const side = x => { const a = H.rows.map(y => { const f = findMark(G, map, x, y, T.w, T.h, 3.5, 1.9), ok = f && Math.hypot(f[0], f[1]) < 4 * f[2]; if (ok) found++; return ok ? [f[0], f[1]] : null; });
      return a.map((v, i) => { if (v) return v; for (let d = 1; d < a.length; d++) { if (a[i - d]) return a[i - d]; if (a[i + d]) return a[i + d]; } return [0, 0]; }); };
    const oL = side(T.xL), oR = side(T.xR);
    if (found < H.rows.length) return { ok: false, reason: '左右の目印が読めない' };
    const marks = H.bubbles(60).map(b => {
      const t = (b.x - T.xL) / (T.xR - T.xL), o = [0, 1].map(i => oL[b.row][i] * (1 - t) + oR[b.row][i] * t), [u, v] = map(b.x, b.y);
      return { kind: 'hk', q: b.q, k: b.k, x: u + o[0], y: v + o[1], r: H.r * pxPerMm, dark: bubbleDark(G, map, o, b.x, b.y, H.r) };
    });
    // 空の丸の暗さ＝全体の下から4割目（半分まで塗られていても効く）
    const base = pct(marks.map(m => m.dark), 0.4), rows = {};
    marks.forEach(m => { m.on = m.dark >= TH && m.dark - base >= GAP; m.faint = !m.on && m.dark >= TH_F && m.dark - base >= GAP_F; });
    for (let i = 0; i < marks.length; i += 4) {
      const a = marks.slice(i, i + 4), on = a.map(m => m.on), any = a.some(m => m.on || m.faint); if (!any) continue;
      const ok = on[0] === on[1] ? null : on[0] ? 1 : 0;
      rows[a[0].q] = { ok, e: on[2] ? 1 : 0, w: on[3] ? 1 : 0, f: ok === null || a.some(m => m.faint) || (on[2] && on[3]) };
    }
    return { ok: true, sheet: 'hokoku', rows, marks, corners: dst2, tracksFound: found, tracksTotal: H.rows.length * 2, pxPerMm, answers: {}, flags: {}, id: '', idFlags: {}, part: null };
  }

  // 自前の用紙（v1）
  function readV1(G) {
    const P = findCorners(G);
    if (!P) return { ok: false, reason: '四隅の■が見つからない' };
    const C = L.corner, src = [C.TL, C.TR, C.BR, C.BL];
    // 向き：4通り試して、左上の黒帯が黒く180°側が白いもの
    let best = null;
    for (let k = 0; k < 4; k++) {
      const dst = [0, 1, 2, 3].map(i => P[(k + i) % 4]);
      const top = Math.hypot(dst[0][0] - dst[1][0], dst[0][1] - dst[1][1]) + Math.hypot(dst[3][0] - dst[2][0], dst[3][1] - dst[2][1]);
      const side = Math.hypot(dst[0][0] - dst[3][0], dst[0][1] - dst[3][1]) + Math.hypot(dst[1][0] - dst[2][0], dst[1][1] - dst[2][1]);
      if (top > side) continue;
      const map = homography(src, dst); if (!map) continue;
      const pr = L.probe, ap = L.antiProbe;
      const sc = rectDark(G, map, pr.x, pr.y, pr.w, pr.h) - rectDark(G, map, ap.x, ap.y, ap.w, ap.h);
      if (!best || sc > best.sc) best = { sc, dst };
    }
    if (!best || best.sc < 0.25) return { ok: false, reason: '用紙の向きが分からない（左上の黒帯が読めない）' };
    // 四隅をフル解像度で合わせ直す
    let map = homography(src, best.dst);
    const dst2 = src.map((p, i) => { const f = findMark(G, map, p[0], p[1], C.size, C.size, 6, 6); return f ? [best.dst[i][0] + f[0], best.dst[i][1] + f[1]] : best.dst[i]; });
    map = homography(src, dst2) || map;
    const pxPerMm = Math.hypot(...[0, 1].map(i => map(105, 150)[i] - map(106, 150)[i]));

    // 左右の目印で行ごとのずれ
    const T = L.track, offL = [], offR = [];
    let found = 0;
    for (const y of L.rows) {
      const a = findMark(G, map, T.xL, y, T.w, T.h, 3.5, 1.9), b = findMark(G, map, T.xR, y, T.w, T.h, 3.5, 1.9);
      const ok = f => f && Math.hypot(f[0], f[1]) < 4 * f[2];
      offL.push(ok(a) ? a.slice(0, 2) : null); offR.push(ok(b) ? b.slice(0, 2) : null);
      found += (ok(a) ? 1 : 0) + (ok(b) ? 1 : 0);
    }
    const fill = arr => arr.map((v, i) => {
      if (v) return v;
      for (let d = 1; d < arr.length; d++) { if (arr[i - d]) return arr[i - d]; if (arr[i + d]) return arr[i + d]; }
      return [0, 0];
    });
    const oL = fill(offL), oR = fill(offR);
    const off = (x, row) => { const t = (x - T.xL) / (T.xR - T.xL); return [oL[row][0] * (1 - t) + oR[row][0] * t, oL[row][1] * (1 - t) + oR[row][1] * t]; };

    // 時間帯
    const pa = rectDark(G, map, ...L.part.AM, L.part.size, L.part.size), pp = rectDark(G, map, ...L.part.PM, L.part.size, L.part.size);
    const part = pa > 0.45 && pa - pp > 0.25 ? 'AM' : pp > 0.45 && pp - pa > 0.25 ? 'PM' : null;

    const marks = [];
    const at = (x, y, r, row) => { const o = off(x, row), [u, v] = map(x, y); return { x: u + o[0], y: v + o[1], r: r * pxPerMm, o }; };
    // 学籍番号
    const idB = L.idBubbles(), idVals = {};
    for (const b of idB) { const p = at(b.x, b.y, L.id.r, b.row); b.dark = bubbleDark(G, map, p.o, b.x, b.y, L.id.r); (idVals[b.c] ||= [])[b.d] = b.dark; marks.push({ kind: 'id', c: b.c, d: b.d, ...p, dark: b.dark }); }
    const idDigits = [], idFlags = {};
    for (let c = 0; c < L.id.digits; c++) {
      const r = decide(idVals[c]); idDigits.push(r.v == null ? '?' : String(r.v));
      if (r.flag) idFlags[c] = { flag: r.flag, alt: r.alt };
    }
    // 解答は用紙上の位置（1〜100）で返す。問題番号（午後は＋100）への読み替えは画面側
    const ab = L.answerBubbles('AM'), vals = {};
    for (const b of ab) { const p = at(b.x, b.y, L.ans.r, b.row); const dk = bubbleDark(G, map, p.o, b.x, b.y, L.ans.r); (vals[b.q] ||= [])[b.k] = dk; marks.push({ kind: 'ans', q: b.q, k: b.k, ...p, dark: dk }); }
    const answers = {}, flags = {};
    for (const q in vals) {
      const r = decide(vals[q]);
      if (r.v != null) answers[q] = r.v + 1;
      if (r.flag) flags[q] = { flag: r.flag, alt: r.alt + 1 };
    }
    return {
      ok: true, part, partDark: { AM: pa, PM: pp }, id: idDigits.join(''), idFlags,
      answers, flags, marks, corners: dst2, tracksFound: found, tracksTotal: L.rows.length * 2, pxPerMm,
      probe: best.sc, sheet: 'v1',
    };
  }

  // ===== ネクサスの用紙（SN-0310 午前・SN-0322 午後） =====
  // 左右の目印が無いので、刷られた楕円の輪郭に区画ごとに合わせ直す
  function rectDarkNear(G, map, x, y, w, h, span) {
    let m = 0;
    for (let dx = -span; dx <= span + 1e-9; dx += 0.5) for (const dy of [-0.5, 0, 0.5]) m = Math.max(m, rectDark(G, map, x + dx, y + dy, w, h));
    return m;
  }
  // 区画の楕円の輪郭が一番濃く・すぐ外が一番白くなるずれ(mm)
  function fitGroup(G, map, pts, rx, ry, start = [0, 0], span = 1.5) {
    const A = 16, edge = [], out = [];
    for (let a = 0; a < A; a++) { const t = a * 2 * Math.PI / A, c = Math.cos(t), s = Math.sin(t); edge.push([rx * c, ry * s]); out.push([rx * 1.6 * c, ry * 1.6 * s]); }
    const use = pts.length > 30 ? pts.filter((_, i) => i % Math.ceil(pts.length / 30) === 0) : pts;
    const score = (dx, dy) => {
      let sc = 0;
      for (const [x, y] of use) for (let a = 0; a < A; a++) {
        const e = map(x + dx + edge[a][0], y + dy + edge[a][1]), o = map(x + dx + out[a][0], y + dy + out[a][1]);
        sc += sample(G, o[0], o[1]) - sample(G, e[0], e[1]);
      }
      return sc;
    };
    let best = start, bs = -Infinity;
    for (let dy = -span; dy <= span + 1e-9; dy += 0.25) for (let dx = -span; dx <= span + 1e-9; dx += 0.25) { const v = score(start[0] + dx, start[1] + dy); if (v > bs) { bs = v; best = [start[0] + dx, start[1] + dy]; } }
    const [bx, by] = best;
    for (let dy = by - 0.2; dy <= by + 0.2 + 1e-9; dy += 0.05) for (let dx = bx - 0.2; dx <= bx + 0.2 + 1e-9; dx += 0.05) { const v = score(dx, dy); if (v > bs) { bs = v; best = [dx, dy]; } }
    return best;
  }

  function readNexus(G) {
    const N = g.OMR_LAYOUT_NEXUS, C = N.corner, src = [C.TL, C.TR, C.BR, C.BL];
    const W = C.TR[0] - C.TL[0], H = C.BL[1] - C.TL[1];
    // 四隅の候補（塗った楕円が■に紛れることがある＝上の黒帯で向きが決まる組を採る）
    const cands = findCorners(G, W / H, C.size / W, 6);
    if (!cands.length) return { ok: false, stage: 0, reason: '四隅の■が見つからない' };
    const cx = (C.TL[0] + C.TR[0]) / 2, cy = (C.TL[1] + C.BL[1]) / 2, B = N.bar;
    // 向き：上の黒帯（午前・午後に共通の4本）が黒く、180°回した位置が白いもの
    let best = null;
    for (const P of cands) for (let k = 0; k < 4; k++) {
      const dst = [0, 1, 2, 3].map(i => P[(k + i) % 4]);
      const top = Math.hypot(dst[0][0] - dst[1][0], dst[0][1] - dst[1][1]) + Math.hypot(dst[3][0] - dst[2][0], dst[3][1] - dst[2][1]);
      const side = Math.hypot(dst[0][0] - dst[3][0], dst[0][1] - dst[3][1]) + Math.hypot(dst[1][0] - dst[2][0], dst[1][1] - dst[2][1]);
      if (top > side) continue;
      const map = homography(src, dst); if (!map) continue;
      const on = N.bars.common.map(x => rectDarkNear(G, map, x, B.y, B.w, B.h, 1.5));
      const anti = N.bars.common.map(x => rectDarkNear(G, map, 2 * cx - x, 2 * cy - B.y, B.w, B.h, 1.5));
      const sc = Math.min(...on) - Math.max(...anti);
      if (!best || sc > best.sc) best = { sc, dst };
      if (best.sc >= 0.45) break;
    }
    if (!best || best.sc < 0.3) return { ok: false, stage: 1, reason: '用紙の向きが分からない（ネクサスの用紙の上の黒帯が読めない）' };
    let map = homography(src, best.dst);
    const dst2 = src.map((p, i) => { const f = findMark(G, map, p[0], p[1], C.size, C.size, 4, 4); return f ? [best.dst[i][0] + f[0], best.dst[i][1] + f[1]] : best.dst[i]; });
    map = homography(src, dst2) || map;
    const a0 = map(cx, cy), ax = map(cx + 1, cy);
    const pxPerMm = Math.hypot(ax[0] - a0[0], ax[1] - a0[1]), ang = Math.atan2(ax[1] - a0[1], ax[0] - a0[0]);

    // 午前・午後：午前だけの黒帯（3本）と午後だけの黒帯（1本）
    const am = N.bars.AM.map(x => rectDarkNear(G, map, x, B.y, B.w, B.h, 1.5)), pm = N.bars.PM.map(x => rectDarkNear(G, map, x, B.y, B.w, B.h, 1.5));
    const part = Math.min(...am) - Math.max(...pm) >= 0.25 ? 'AM' : Math.min(...pm) - Math.max(...am) >= 0.25 ? 'PM' : null;
    if (!part) return { ok: false, stage: 2, reason: 'ネクサスの用紙の午前・午後が見分けられない' };
    const S = N.sheet[part], rx = S.rx, ry = S.ry;

    const marks = [];
    const mk = (b, d) => { const [u, v] = map(b.x + d[0], b.y + d[1]); return { x: u, y: v, r: Math.max(rx, ry) * pxPerMm, rx: rx * pxPerMm, ry: ry * pxPerMm, ang, o: [0, 0] }; };
    // 番号欄（11桁）
    const center = bs => [bs.reduce((s, b) => s + b.x, 0) / bs.length, bs.reduce((s, b) => s + b.y, 0) / bs.length];
    const dId = fitGroup(G, map, S.id.map(b => [b.x, b.y]), rx, ry), idVals = {};
    const done = [{ c: center(S.id), d: dId }];
    for (const b of S.id) {
      const dk = bubbleDark(G, map, [0, 0], b.x + dId[0], b.y + dId[1], rx, ry);
      (idVals[b.c] ||= [])[b.d] = dk; marks.push({ kind: 'id', c: b.c, d: b.d, ...mk(b, dId), dark: dk });
    }
    const raw = [], idFlags = {};
    for (let c = 0; c < 11; c++) {
      const r = decide(idVals[c]); raw.push(r.v == null ? '?' : String(r.v));
      if (r.flag) idFlags[c] = { flag: r.flag, alt: r.alt };
    }
    // 学籍番号：塗った桁がちょうど6つ続いていて、要確認が無ければその6桁
    const filled = raw.map((v, i) => (v !== '?' || idFlags[i]) ? i : -1).filter(i => i >= 0);
    const six = filled.length === 6 && filled[5] - filled[0] === 5 && !filled.some(i => idFlags[i]) ? filled.map(i => raw[i]).join('') : null;
    // 解答（区画ごとに合わせ直す。紙のたわみに追いつくよう、上下の端に近い区画から順に、近くの済んだ区画のずれを始点にする）
    const groups = {};
    for (const b of S.ans) (groups[b.grp] ||= []).push(b);
    const order = Object.keys(groups).map(gk => { const c = center(groups[gk]); return { gk, c, e: Math.min(c[1] - C.TL[1], C.BL[1] - c[1]) }; }).sort((a, b) => a.e - b.e);
    const vals = {};
    for (const o of order) {
      const gk = o.gk;
      let start = [0, 0], nd = 60;
      for (const p of done) { const dd = Math.hypot(p.c[0] - o.c[0], p.c[1] - o.c[1]); if (dd < nd) { nd = dd; start = p.d; } }
      const d = fitGroup(G, map, groups[gk].map(b => [b.x, b.y]), rx, ry, start);
      done.push({ c: o.c, d });
      for (const b of groups[gk]) {
        const dk = bubbleDark(G, map, [0, 0], b.x + d[0], b.y + d[1], rx, ry);
        (vals[b.q] ||= [])[b.k] = dk; marks.push({ kind: 'ans', q: b.q, k: b.k, ...mk(b, d), dark: dk });
      }
    }
    const answers = {}, flags = {};
    for (const q in vals) {
      const r = decide(vals[q]);
      if (r.v != null) answers[q] = r.v + 1;
      if (r.flag) flags[q] = { flag: r.flag, alt: r.alt + 1 };
    }
    return {
      ok: true, sheet: 'nexus', part, partDark: { AM: Math.min(...am), PM: Math.max(...pm) },
      id: six || raw.join(''), idRaw: raw.join(''), idFlags, answers, flags, marks, corners: dst2,
      tracksFound: 0, tracksTotal: 0, pxPerMm, probe: best.sc,
    };
  }

  // ===== 国試塾の用紙（日本医療教育協会 模擬試験答案用紙・午前＝ピンク刷り／午後＝青刷り） =====
  // 四隅の■が無い。左の端の黒い棒（タイミングマーク）の並びで、向き（逆さ・横倒し）・午前／午後・縦の位置を決め、
  // 刷られた楕円の輪郭に区画ごとに合わせ直す（fitGroup）。濃さは色の刷りが消える「一番明るい色の値」で測る＝鉛筆だけが暗く見える。

  // 色の画像 → 濃さを測る画像 D（RGBの最大＝色の刷りが白に近い）と、輪郭を合わせる画像 M（RGBの最小＝色の刷りも暗い）
  function kjChannels(img) {
    const { data, width: w, height: h } = img, n = w * h, D = new Float32Array(n), M = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = data[j], gg = data[j + 1], b = data[j + 2];
      D[i] = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
      M[i] = r < gg ? (r < b ? r : b) : (gg < b ? gg : b);
    }
    return { D: { w, h, px: D }, M: { w, h, px: M } };
  }
  // 最小二乗（小さな連立方程式）
  function solve(A, b) {
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    return b.map((v, i) => v / A[i][i]);
  }
  function lsq(rows, ys, ws) {   // rows: 説明変数の行・ys: 目的・ws: 重み
    const n = rows[0].length, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    rows.forEach((r, i) => { const w = ws ? ws[i] : 1; for (let a = 0; a < n; a++) { b[a] += w * r[a] * ys[i]; for (let c = 0; c < n; c++) A[a][c] += w * r[a] * r[c]; } });
    return solve(A, b);
  }
  // 対応点（mm→px・重みつき）から写像を作る。kind＝'affine' | 'homo'
  function fitMap(P, kind) {
    const n = P.length, mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
    const mu = P.reduce((s, p) => s + p[2], 0) / n, mv = P.reduce((s, p) => s + p[3], 0) / n;
    const sx = 100, su = Math.max(1, Math.sqrt(P.reduce((s, p) => s + (p[2] - mu) ** 2 + (p[3] - mv) ** 2, 0) / n));
    const Q = P.map(p => [(p[0] - mx) / sx, (p[1] - my) / sx, (p[2] - mu) / su, (p[3] - mv) / su, p[4] || 1]);
    let f;
    if (kind === 'affine') {
      const rows = Q.map(q => [1, q[0], q[1]]), ws = Q.map(q => q[4]);
      const a = lsq(rows, Q.map(q => q[2]), ws), b = lsq(rows, Q.map(q => q[3]), ws);
      if (!a || !b) return null;
      f = (x, y) => [a[0] + a[1] * x + a[2] * y, b[0] + b[1] * x + b[2] * y];
    } else {
      const rows = [], ys = [], ws = [];
      for (const [x, y, u, v, w] of Q) {
        rows.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); ys.push(u); ws.push(w);
        rows.push([0, 0, 0, x, y, 1, -x * v, -y * v]); ys.push(v); ws.push(w);
      }
      const h = lsq(rows, ys, ws); if (!h) return null;
      f = (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
    }
    return (x, y) => { const [u, v] = f((x - mx) / sx, (y - my) / sx); return [u * su + mu, v * su + mv]; };
  }
  const polyfit = (xs, ys, deg) => {   // y = c0 + c1 (x-150) + c2 (x-150)^2
    const c = lsq(xs.map(x => { const t = x - 150; return deg === 2 ? [1, t, t * t] : [1, t]; }), ys);
    return c && (deg === 2 ? c : [c[0], c[1], 0]);
  };
  const pv = (c, y) => { const t = y - 150; return c[0] + c[1] * t + c[2] * t * t; };
  const pd = (c, y) => c[1] + 2 * c[2] * (y - 150);

  // 左の目印の候補：細長い黒い塊（横長＝用紙が縦・縦長＝横倒し）
  function kjCandidates(Dg) {
    const S = downscale(Dg, 2400), B = binarize(S, Math.round(Math.max(S.w, S.h) / 30) | 1, 0.6);
    const big = Math.max(S.w, S.h);
    return components(B, S.w, S.h).filter(c => {
      const L = Math.max(c.bw, c.bh), s = Math.min(c.bw, c.bh);
      return !c.edge && L >= 6 && L <= big / 35 && s >= 2 && L / s >= 1.8 && L / s <= 6 && c.area / (c.bw * c.bh) >= 0.5;
    }).map(c => ({ x: (c.cx + 0.5) * S.f, y: (c.cy + 0.5) * S.f, L: Math.max(c.bw, c.bh) * S.f, hor: c.bw >= c.bh, area: c.area * S.f * S.f }));
  }
  // 並びの照合：直線上の位置 ts（昇順・px）と用紙の目印の y（mm）を合わせる
  function kjMatch(ts, Y) {
    const nT = ts.length, nY = Y.length;
    if (nT < 6) return null;
    const near = t => { let lo = 0, hi = nT - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] < t) lo = m; else hi = m; } return Math.abs(ts[lo] - t) <= Math.abs(ts[hi] - t) ? lo : hi; };
    let best = null;
    for (let a = 0; a < Math.min(3, nT); a++) for (let b = 0; b < Math.min(3, nT - a - 1); b++) {
      const t0 = ts[a], t1 = ts[nT - 1 - b];
      for (let j0 = 0; j0 < 4; j0++) for (let i1 = 0; i1 < 4; i1++) {
        const j1 = nY - 1 - i1; if (j1 - j0 < nY / 2) continue;
        const s = (t1 - t0) / (Y[j1] - Y[j0]); if (s <= 0) continue;
        let c = [t0 + s * (150 - Y[j0]), s, 0], pairs = null, tol = 0;
        for (let it = 0; it < 3; it++) {
          tol = (it ? 0.9 : 1.6) * c[1];
          pairs = []; const used = new Set();
          for (let j = 0; j < nY; j++) { const t = pv(c, Y[j]), k = near(t); if (Math.abs(ts[k] - t) < tol && !used.has(k)) { used.add(k); pairs.push([j, k]); } }
          if (pairs.length < 6) break;
          const c2 = polyfit(pairs.map(p => Y[p[0]]), pairs.map(p => ts[p[1]]), it ? 2 : 1);
          if (!c2 || c2[1] <= 0 || pd(c2, Y[0]) <= 0 || pd(c2, Y[nY - 1]) <= 0) break;
          c = c2;
        }
        if (!pairs || pairs.length < 6) continue;
        const lo = pv(c, Y[0]) - tol, hi = pv(c, Y[nY - 1]) + tol;
        const extra = ts.filter(t => t > lo && t < hi).length - pairs.length;
        const score = pairs.length - 0.5 * (nY - pairs.length) - 0.5 * extra;
        if (!best || score > best.score) best = { score, pairs, c };
      }
    }
    return best;
  }
  // 目印の列を探す：大きさの近い候補ごとに、ほぼ縦（横倒しなら横）の直線に並ぶものを数える
  function kjFindLine(cands, K) {
    const out = [];
    for (const hor of [true, false]) {
      const C = cands.filter(c => c.hor === hor); if (C.length < 15) continue;
      const Ls = C.map(c => c.L).sort((a, b) => a - b);
      for (let Lc = Ls[0]; Lc <= Ls[Ls.length - 1] * 1.01; Lc *= 1.25) {
        const cl = C.filter(c => c.L >= Lc / 1.3 && c.L <= Lc * 1.3); if (cl.length < 15) continue;
        const tol = 0.45 * Lc, peaks = [];
        for (let deg = -12; deg <= 12; deg += 0.5) {
          const t = deg * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
          // 直線の向き d＝(sin,cos)（縦）／(cos,-sin)（横）、法線で投影
          const p = cl.map(c => hor ? c.x * cs - c.y * sn : c.y * cs + c.x * sn).sort((a, b) => a - b);
          for (let i = 0, j = 0; i < p.length; i++) {
            while (p[i] - p[j] > tol) j++;
            const n = i - j + 1; if (n >= 15) peaks.push({ n, deg, p: (p[i] + p[j]) / 2 });
          }
        }
        peaks.sort((a, b) => b.n - a.n);
        const taken = [];
        for (const pk of peaks) {
          if (taken.some(q => Math.abs(q.p - pk.p) < 4 * tol)) continue;
          taken.push(pk); if (taken.length >= 3) break;
          const t = pk.deg * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
          const nrm = c => hor ? c.x * cs - c.y * sn : c.y * cs + c.x * sn;
          const along = c => hor ? c.x * sn + c.y * cs : c.x * cs - c.y * sn;
          const inl = cl.filter(c => Math.abs(nrm(c) - pk.p) < tol).sort((a, b) => along(a) - along(b));
          // 近すぎる2つ（同じ目印の割れ）は1つに
          const pts = [];
          for (const c of inl) { const q = pts[pts.length - 1]; if (q && along(c) - along(q) < 0.5 * Lc) { if (Math.abs(nrm(c) - pk.p) < Math.abs(nrm(q) - pk.p)) pts[pts.length - 1] = c; } else pts.push(c); }
          const ts = pts.map(along);
          for (const part of ['AM', 'PM']) {
            const Y = K.sheet[part].marks;
            for (const sg of [1, -1]) {
              const tt = sg > 0 ? ts : ts.map(v => -v).reverse(), pp = sg > 0 ? pts : pts.slice().reverse();
              const m = kjMatch(tt, Y); if (!m) continue;
              const mm = Lc / m.c[1];   // 目印の長さ（mm）＝2.6 前後のはず
              if (mm < 1.4 || mm > 4.5) continue;
              out.push({ part, score: m.score, n: m.pairs.length, pairs: m.pairs.map(([j, k]) => [Y[j], pp[k].x, pp[k].y, j]), Lc });
            }
          }
        }
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function kjCore(img) {
    const K = g.OMR_LAYOUT_KOKUSHIJUKU, { D, M } = kjChannels(img);
    const cands = kjCandidates(D);
    const lines = kjFindLine(cands, K);
    const ok = l => { const Y = K.sheet[l.part].marks, up = l.pairs.filter(p => p[3] < 10).length; return l.n >= 0.7 * Y.length && up >= 6 && l.n - up >= 0.7 * (Y.length - 10); };
    const good = lines.filter(ok);
    if (!lines.length) return { ok: false, stage: 0, reason: '国試塾の用紙の左の目印（黒い棒）が見つからない' };
    if (!good.length) return { ok: false, stage: 1, reason: '国試塾の用紙の左の目印が足りない（用紙の左の端まで写す）' };

    // 目印から最初の写像：目印の列に沿って y、直角に x（縦横の倍率は同じとみなす）
    const map0Of = L => {
      const ys = L.pairs.map(p => p[0]), deg = L.pairs.length >= 12 ? 2 : 1;
      const cu = polyfit(ys, L.pairs.map(p => p[1]), deg), cv = polyfit(ys, L.pairs.map(p => p[2]), deg);
      return (x, y) => { const tu = pd(cu, y), tv = pd(cv, y), dx = x - K.mark.x; return [pv(cu, y) + dx * tv, pv(cv, y) - dx * tu]; };
    };
    // 午前・午後：目印の並び（主）＋見出しの横の棒＋刷りの色。両方の並びが通るときだけ棒と色で決める
    const pick = {};
    for (const l of good) if (!pick[l.part]) pick[l.part] = l;
    const votes = {};
    for (const part in pick) {
      const m0 = map0Of(pick[part]), A = K.sheet.AM.flag, P = K.sheet.PM.flag;
      const fa = rectDark(D, m0, A[0], A[1], A[2], A[3]), fp = rectDark(D, m0, P[0], P[1], P[2], P[3]);
      // 色：解答欄の楕円の上で、色の付いた画素の赤−青
      let rb = 0, n = 0;
      const S = K.sheet[part];
      for (let i = 0; i < S.ans.length; i += 7) {
        const b = S.ans[i];
        for (let a = 0; a < 8; a++) {
          const t = a * Math.PI / 4, [u, v] = m0(b.x + K.rx * Math.cos(t), b.y + K.ry * Math.sin(t)), x = Math.round(u), y = Math.round(v);
          if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
          const j = (y * img.width + x) * 4, r = img.data[j], gg = img.data[j + 1], bb = img.data[j + 2];
          if (Math.max(r, gg, bb) - Math.min(r, gg, bb) > 20) { rb += r - bb; n++; }
        }
      }
      const col = n >= 20 ? rb / n : 0;
      votes[part] = { fa, fp, col, v: (fa - fp > 0.3 ? 1 : fa - fp < -0.3 ? -1 : 0) + (col > 15 ? 1 : col < -15 ? -1 : 0) };   // ＋＝午前らしい
    }
    let L = good[0];
    if (pick.AM && pick.PM && Math.abs(pick.AM.score - pick.PM.score) < 4) L = votes.AM.v >= -votes.PM.v ? pick.AM : pick.PM;
    const part = L.part, S = K.sheet[part], rx = K.rx, ry = K.ry, vt = votes[part];

    // 写像を育てる：目印（重み1）＋合わせた区画の中心（重み4）
    const P = L.pairs.map(p => [K.mark.x, p[0], p[1], p[2], 1]);
    const map0 = map0Of(L);
    const groups = {};
    for (const b of S.ans) (groups['a' + b.grp] ||= []).push(b);
    groups.id = S.id;
    const center = bs => [bs.reduce((s, b) => s + b.x, 0) / bs.length, bs.reduce((s, b) => s + b.y, 0) / bs.length];
    const order = Object.keys(groups).map(gk => ({ gk, c: center(groups[gk]) })).sort((a, b) => (a.gk === 'id') - (b.gk === 'id') || a.c[0] - b.c[0] || a.c[1] - b.c[1]);
    const done = [];
    const curMap = () => {
      if (!done.length) return map0;
      const pts = P.concat(done.map(d => [...d.c, ...d.img, 4]));
      const xs = done.map(d => d.c[0]), spread = Math.max(...xs) - Math.min(...xs);
      return (done.length >= 3 && spread > 15 ? fitMap(pts, 'homo') : null) || fitMap(pts, 'affine') || map0;   // 1列しか済んでいない間は直線的に
    };
    for (const o of order) {
      const map = curMap();
      const d = fitGroup(M, map, groups[o.gk].map(b => [b.x, b.y]), rx, ry, [0, 0], o.gk === 'id' ? 1.5 : 2.0);
      done.push({ c: o.c, img: map(o.c[0] + d[0], o.c[1] + d[1]) });
    }
    // 仕上げ：全部の対応点で写像を作り直し、区画ごとに小さく合わせ直して読む
    const H = fitMap(P.concat(done.map(d => [...d.c, ...d.img, 4])), 'homo') || curMap();
    const a0 = H(105, 150), ax = H(106, 150), pxPerMm = Math.hypot(ax[0] - a0[0], ax[1] - a0[1]), ang = Math.atan2(ax[1] - a0[1], ax[0] - a0[0]);
    const marks = [], vals = {}, idVals = {};
    const mk = (b, d) => { const [u, v] = H(b.x + d[0], b.y + d[1]); return { x: u, y: v, r: rx * pxPerMm, rx: rx * pxPerMm, ry: ry * pxPerMm, ang, o: [0, 0] }; };
    // 写りの確かさ：区画の合わせ位置が1つの写像に乗るか（ずれ mm）・刷りの楕円の上に乗っているか（輪郭の濃さ）
    const qual = { resid: 0, off: 0, edge: [] };
    done.forEach(dn => { const p = H(...dn.c); qual.resid = Math.max(qual.resid, Math.hypot(p[0] - dn.img[0], p[1] - dn.img[1]) / pxPerMm); });
    for (const o of order) {
      const bs = groups[o.gk], d = fitGroup(M, H, bs.map(b => [b.x, b.y]), rx, ry, [0, 0], 0.75);
      qual.off = Math.max(qual.off, Math.hypot(d[0], d[1]));
      qual.edge.push(outlineContrast(M, H, bs, d, rx, ry));
      for (const b of bs) {
        const dk = bubbleDark(D, H, [0, 0], b.x + d[0], b.y + d[1], rx, ry);
        if (o.gk === 'id') { (idVals[b.c] ||= [])[b.d] = dk; marks.push({ kind: 'id', c: b.c, d: b.d, ...mk(b, d), dark: dk }); }
        else { (vals[b.q] ||= [])[b.k] = dk; marks.push({ kind: 'ans', q: b.q, k: b.k, ...mk(b, d), dark: dk }); }
      }
    }
    // 受験番号（7桁）
    const raw = [], idFlags = {};
    for (let c = 0; c < 7; c++) {
      const r = decide(idVals[c]); raw.push(r.v == null ? '?' : String(r.v));
      if (r.flag) idFlags[c] = { flag: r.flag, alt: r.alt };
    }
    const answers = {}, flags = {};
    for (const q in vals) {
      const r = decide(vals[q]);
      if (r.v != null) answers[q] = r.v + 1;
      if (r.flag) flags[q] = { flag: r.flag, alt: r.alt + 1 };
    }
    return {
      ok: true, sheet: 'kokushijuku', part, partDark: { AM: vt.fa, PM: vt.fp }, partColor: vt.col,
      id: raw.join(''), idRaw: raw.join(''), idFlags, answers, flags, marks,
      corners: [[0, 0], [210, 0], [210, 297], [0, 297]].map(p => H(p[0], p[1])),
      tracksFound: L.n, tracksTotal: S.marks.length, pxPerMm, probe: L.score, qual: { resid: qual.resid, off: qual.off, edgeMin: Math.min(...qual.edge) / pct(qual.edge, 0.5) },
    };
  }

  // 区画の楕円の輪郭の濃さ（外側の白さ − 輪郭の暗さ）の平均＝刷りの楕円の上に乗っていれば大きい
  function outlineContrast(M, map, bs, d, rx, ry) {
    let sc = 0, n = 0;
    for (const b of bs) for (let a = 0; a < 16; a++) {
      const t = a * Math.PI / 8, c = Math.cos(t), s = Math.sin(t);
      const e = map(b.x + d[0] + rx * c, b.y + d[1] + ry * s), o = map(b.x + d[0] + 1.6 * rx * c, b.y + d[1] + 1.6 * ry * s);
      sc += sample(M, o[0], o[1]) - sample(M, e[0], e[1]); n++;
    }
    return sc / n;
  }

  // 写真の用紙の四隅（机より明るい一番大きな塊の4辺に直線を当てる）。見つからない・用紙が切れている＝null
  function kjPaper(img) {
    const { D } = kjChannels(img), S = downscale(D, 1200), w = S.w, h = S.h, px = S.px;
    const hist = new Float64Array(256);
    for (let i = 0; i < px.length; i++) hist[Math.max(0, Math.min(255, px[i] | 0))]++;
    let sum = 0, sB = 0, wB = 0, best = -1, th = 128;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue; const wF = px.length - wB; if (!wF) break;
      sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > best) { best = v; th = t; }
    }
    const B = new Uint8Array(w * h);
    for (let i = 0; i < px.length; i++) B[i] = px[i] > th ? 1 : 0;
    // 一番大きな明るい塊
    const lab = new Int32Array(w * h), st = []; let bestId = 0, bestA = 0, id = 0;
    for (let i = 0; i < B.length; i++) {
      if (!B[i] || lab[i]) continue;
      id++; let area = 0; st.push(i); lab[i] = id;
      while (st.length) {
        const p = st.pop(), x = p % w; area++;
        if (x > 0 && B[p - 1] && !lab[p - 1]) { lab[p - 1] = id; st.push(p - 1); }
        if (x < w - 1 && B[p + 1] && !lab[p + 1]) { lab[p + 1] = id; st.push(p + 1); }
        if (p >= w && B[p - w] && !lab[p - w]) { lab[p - w] = id; st.push(p - w); }
        if (p < w * (h - 1) && B[p + w] && !lab[p + w]) { lab[p + w] = id; st.push(p + w); }
      }
      if (area > bestA) { bestA = area; bestId = id; }
    }
    if (bestA < 0.2 * w * h) return null;
    // 外周の点（行ごとの左右の端・列ごとの上下の端）
    const P = [];
    for (let y = 0; y < h; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (lab[y * w + x] === bestId) { if (a < 0) a = x; b = x; } if (a >= 0) { P.push([a, y]); P.push([b, y]); } }
    for (let x = 0; x < w; x++) { let a = -1, b = -1; for (let y = 0; y < h; y++) if (lab[y * w + x] === bestId) { if (a < 0) a = y; b = y; } if (a >= 0) { P.push([x, a]); P.push([x, b]); } }
    const ext = f => P.reduce((m, p) => f(p) > f(m) ? p : m, P[0]);
    let C = [ext(p => -p[0] - p[1]), ext(p => p[0] - p[1]), ext(p => p[0] + p[1]), ext(p => p[1] - p[0])];   // 左上・右上・右下・左下
    const diag = Math.hypot(w, h), lines = [];
    for (let e = 0; e < 4; e++) {
      const A = C[e], Bc = C[(e + 1) % 4], L = Math.hypot(Bc[0] - A[0], Bc[1] - A[1]);
      if (L < 0.2 * Math.min(w, h)) return null;
      let nx = -(Bc[1] - A[1]) / L, ny = (Bc[0] - A[0]) / L, c0 = -(nx * A[0] + ny * A[1]);
      let pts = P.filter(p => { const t = ((p[0] - A[0]) * (Bc[0] - A[0]) + (p[1] - A[1]) * (Bc[1] - A[1])) / (L * L); return t > 0.08 && t < 0.92 && Math.abs(nx * p[0] + ny * p[1] + c0) < 0.04 * diag; });
      for (const tol of [6, 3, 1.5]) {
        if (pts.length < 20) return null;
        // 全最小二乗の直線
        const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
        let sxx = 0, syy = 0, sxy = 0; for (const p of pts) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
        const th2 = 0.5 * Math.atan2(2 * sxy, sxx - syy);   // 直線の向き
        nx = -Math.sin(th2); ny = Math.cos(th2); c0 = -(nx * mx + ny * my);
        const keep = pts.filter(p => Math.abs(nx * p[0] + ny * p[1] + c0) < tol);
        if (keep.length < 0.5 * pts.length) return null;
        pts = keep;
      }
      // 画像の縁そのもの（スキャン・用紙が画面からはみ出す）は用紙の辺でない
      if (pts.filter(p => p[0] <= 1 || p[1] <= 1 || p[0] >= w - 2 || p[1] >= h - 2).length > 0.3 * pts.length) return null;
      lines.push([nx, ny, c0]);
    }
    const X = [];
    for (let e = 0; e < 4; e++) {
      const [a1, b1, c1] = lines[(e + 3) % 4], [a2, b2, c2] = lines[e], det = a1 * b2 - a2 * b1;
      if (Math.abs(det) < 1e-6) return null;
      X.push([(b1 * c2 - b2 * c1) / det, (a2 * c1 - a1 * c2) / det]);
    }
    // 角が画面の外でも、4辺が写っていれば延ばして交わる所を角にする。塊が四角の中（画面の中の分）をほぼ埋めているか
    if (X.some(p => p[0] < -0.15 * w || p[1] < -0.15 * h || p[0] > 1.15 * w || p[1] > 1.15 * h)) return null;
    let sg = 0; for (let i = 0; i < 4; i++) { const p = X[i], q = X[(i + 1) % 4], r = X[(i + 2) % 4]; const c = Math.sign((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])); if (!sg) sg = c; else if (c !== sg) return null; }
    const inside = (x, y) => { for (let i = 0; i < 4; i++) { const p = X[i], q = X[(i + 1) % 4]; if (sg * ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) < 0) return false; } return true; };
    let area = 0; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (inside(x + 0.5, y + 0.5)) area += 4;
    if (bestA / area < 0.85 || bestA / area > 1.05) return null;
    const sd = i => Math.hypot(X[i][0] - X[(i + 1) % 4][0], X[i][1] - X[(i + 1) % 4][1]);
    const a = (sd(0) + sd(2)) / 2, b = (sd(1) + sd(3)) / 2, r = Math.min(a, b) / Math.max(a, b);
    if (r < 0.55 || r > 0.9) return null;
    return X.map(p => [(p[0] + 0.5) * S.f, (p[1] + 0.5) * S.f]);
  }

  // 用紙の四隅から、まっすぐな A4 の画像を作る（用紙の外＝白）。Hc＝新しい画像の画素 → 元の画像の画素
  function kjRectify(img, Q) {
    const sd = (i, j) => Math.hypot(Q[i][0] - Q[j][0], Q[i][1] - Q[j][1]);
    const a = (sd(0, 1) + sd(2, 3)) / 2, b = (sd(1, 2) + sd(3, 0)) / 2, land = a > b;
    const s = Math.max(6, Math.min(Math.max(a, b), 2400) / 297),   // 小さい写真は 6px/mm まで引き伸ばす（目印の塊が小さすぎないように）
          W = Math.round((land ? 297 : 210) * s), H = Math.round((land ? 210 : 297) * s);
    const Hc = homography([[0, 0], [W, 0], [W, H], [0, H]], Q);
    if (!Hc) return null;
    const src = img.data, sw = img.width, sh = img.height, out = new Uint8ClampedArray(W * H * 4), band = 0.3 * s;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (x < band || y < band || x > W - 1 - band || y > H - 1 - band) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue; }
      const [u, v] = Hc(x + 0.5, y + 0.5), x0 = Math.floor(u - 0.5), y0 = Math.floor(v - 0.5), fx = u - 0.5 - x0, fy = v - 0.5 - y0;
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue; }
      const i00 = (y0 * sw + x0) * 4, i01 = i00 + 4, i10 = i00 + sw * 4, i11 = i10 + 4;
      for (let c = 0; c < 3; c++) out[o + c] = (src[i00 + c] * (1 - fx) + src[i01 + c] * fx) * (1 - fy) + (src[i10 + c] * (1 - fx) + src[i11 + c] * fx) * fy;
      out[o + 3] = 255;
    }
    return { img: { width: W, height: H, data: out }, Hc };
  }

  // まっすぐにした画像で読んだ結果の座標を、元の画像に戻す
  function kjBack(r, Hc) {
    const marks = r.marks.map(m => {
      const c = Hc(m.x, m.y), ca = Math.cos(m.ang), sa = Math.sin(m.ang);
      const p1 = Hc(m.x + m.rx * ca, m.y + m.rx * sa), p2 = Hc(m.x - m.ry * sa, m.y + m.ry * ca);
      const rxn = Math.hypot(p1[0] - c[0], p1[1] - c[1]), ryn = Math.hypot(p2[0] - c[0], p2[1] - c[1]);
      return { ...m, x: c[0], y: c[1], rx: rxn, ry: ryn, r: m.r * rxn / m.rx, ang: Math.atan2(p1[1] - c[1], p1[0] - c[0]) };
    });
    const c0 = Hc(0, 0), c1 = Hc(r.pxPerMm, 0);
    return { ...r, marks, corners: r.corners.map(p => Hc(p[0], p[1])), pxPerMm: Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), rectified: true };
  }

  // 写りの確かさの基準：区画の合わせ位置のずれ・仕上げの合わせ直しの大きさ・輪郭の濃さの一番低い区画（中央値に対する比）
  const KJ_RESID = 0.9, KJ_OFF = 0.6, KJ_EDGE = 0.35;   // 試験：正しく読めた紙は resid≦1.2・off≦0.34・edge≧0.45、ずれた紙は resid≧2.4・off≧0.96
  const kjGood = r => r.ok && r.qual.resid <= KJ_RESID && r.qual.off <= KJ_OFF && r.qual.edgeMin >= KJ_EDGE;

  function readKokushijuku(img) {
    const tries = [];
    const Q = kjPaper(img);
    if (Q) {
      const R = kjRectify(img, Q);
      if (R) {
        const r = kjCore(R.img);
        if (kjGood(r)) return kjBack(r, R.Hc);
        tries.push(r.ok ? kjBack(r, R.Hc) : r);
      }
    }
    const r0 = kjCore(img);
    if (kjGood(r0)) return r0;
    tries.push(r0);
    const okOnes = tries.filter(t => t.ok);
    if (okOnes.length) {
      const q = okOnes[0].qual;
      return { ok: false, stage: 2, reason: '国試塾の用紙の写りがゆがんでいて確かに読めない（スキャンするか、用紙全体を真上から撮り直す）', qual: q };
    }
    return tries.reduce((a, t) => ((t.stage || 0) > (a.stage || 0) ? t : a), tries[0]);
  }

  g.OMR_READER = { read, decide, homography, toGray, downscale, binarize, components, findCorners };
})(typeof window !== 'undefined' ? window : globalThis);
