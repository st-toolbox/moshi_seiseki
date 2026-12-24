// 作業報告の紙（冬休みの課題など）：用紙の座標（単位mm・A4縦）。紙（svg）と読み取り（../omr_reader.js の readHokoku）が同じ数字を使う。
// 60問まで・左右2段×30行。1問に4つ＝○／×／余裕だった／調べて書いた。向きの黒帯は模試の用紙と違う位置（取り違えない印）。
// ここを変えたら、変える前に印刷した紙は読めなくなる。
(function (g) {
  const L = {
    version: 1, W: 210, H: 297,
    corner: { size: 7, TL: [14, 14], TR: [196, 14], BR: [196, 283], BL: [14, 283] },
    probe: { x: 60, y: 14, w: 12, h: 3.2 },
    antiProbe: { x: 150, y: 283, w: 12, h: 3.2 },  // 180°回した位置＝白のはず
    track: { xL: 14, xR: 196, w: 5, h: 2.2 },
    rowsN: 30, y0: 71, dy: 6.9, x0: [22, 109], num: 19, bx: [26.5, 35.5, 53, 70.2], sep: 44, w: 79, r: 2.35,
  };
  L.rows = Array.from({ length: L.rowsN }, (_, i) => +(L.y0 + i * L.dy).toFixed(2));
  // 丸：{q(1〜60), k(0=○ 1=× 2=余裕 3=書いた), x, y, row}
  L.bubbles = n => {
    const out = [];
    for (let q = 1; q <= Math.min(n || 60, 60); q++) { const c = q > 30 ? 1 : 0, row = (q - 1) % 30; L.bx.forEach((b, k) => out.push({ q, k, x: L.x0[c] + b, y: L.rows[row], row })); }
    return out;
  };
  const esc = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  // set＝{title, days:[{d:'2026-12-26', t, ids}]}
  L.svg = set => {
    const INK = '#171A18', LINE = '#6A6F6A', SEP = '#B9BDB8', FF = "'BIZ UDPGothic','Yu Gothic',sans-serif";
    const o = [], rect = (cx, cy, w, h) => o.push(`<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" fill="${INK}"/>`);
    const t = (x, y, s, z, a, w, f) => o.push(`<text x="${x}" y="${y}" font-size="${z}" text-anchor="${a || 'start'}" font-weight="${w || 400}" fill="${f || INK}" font-family="${FF}">${esc(s)}</text>`);
    const ln = (x1, y1, x2, y2, w, c) => o.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c || INK}" stroke-width="${w}"/>`);
    const ell = (x, y, fill) => o.push(`<ellipse cx="${x}" cy="${y}" rx="${(L.r * .8).toFixed(2)}" ry="${(L.r * 1.12).toFixed(2)}" fill="${fill || '#fff'}" stroke="${LINE}" stroke-width=".3"/>`);
    ['TL', 'TR', 'BR', 'BL'].forEach(k => rect(L.corner[k][0], L.corner[k][1], 7, 7));
    rect(L.probe.x, L.probe.y, L.probe.w, L.probe.h);
    L.rows.forEach(y => { rect(L.track.xL, y, L.track.w, L.track.h); rect(L.track.xR, y, L.track.w, L.track.h); });
    t(22, 30, set.title, 7.4, 'start', 700);
    t(22, 41, '学籍番号', 3.6); ln(39, 42, 85, 42, .3); t(92, 41, '名前', 3.6); ln(102, 42, 188, 42, .3);
    t(22, 51, '結果と、やったことを1つずつ塗ります。', 4.2, 'start', 700);
    t(138, 51, '良い例', 3.2); ell(152, 49.8, INK); t(160, 51, '悪い例', 3.2);
    ell(174, 49.8); o.push(`<path d="M172.6 49.6l1.1 1.4 2-3" fill="none" stroke="${INK}" stroke-width=".45"/>`);
    ell(182, 49.8, '#cfd2ce');
    const N = set.days.reduce((a, d) => a + d.ids.length, 0);
    [0, 1].forEach(c => {
      if (c && N <= 30) return;
      const x = L.x0[c], b = L.bx;
      t(x + 1, 64.5, '日にち', 2.7); t(x + L.num, 64.5, '番号', 2.7, 'end');
      t(x + b[0], 64.8, '○', 4.4, 'middle', 700); t(x + b[1], 64.8, '×', 4.4, 'middle', 700);
      t(x + b[2], 64.5, '余裕だった', 2.8, 'middle', 700); t(x + b[3], 64.5, '調べて書いた', 2.8, 'middle', 700);
      const m = Math.min(30, N - c * 30), yb = L.rows[m - 1] + L.dy / 2;
      ln(x, L.y0 - L.dy / 2, x + L.w, L.y0 - L.dy / 2, .5); ln(x, yb, x + L.w, yb, .5); ln(x + L.sep, 60, x + L.sep, yb, .6);
    });
    let q = 0;
    set.days.forEach(d => d.ids.forEach((id, i) => {
      q++; const c = q > 30 ? 1 : 0, r = (q - 1) % 30, x = L.x0[c], y = L.rows[r];
      if (r) ln(x, y - L.dy / 2, x + L.w, y - L.dy / 2, i ? .12 : .4, i ? SEP : INK);
      if (!i || !r) { const [, mo, da] = d.d.split('-'); t(x + 1, y + 1.1, +mo + '/' + +da, 3, 'start', 700); }
      t(x + L.num, y + 1.4, q, 3.9, 'end', 700);
    }));
    L.bubbles(N).forEach(b => ell(b.x, b.y));
    t(105, 281.5, '撮るときは、四隅の■を4つとも入れます。', 3.4, 'middle');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm">${o.join('')}</svg>`;
  };
  g.OMR_LAYOUT_HOKOKU = L;
})(typeof window !== 'undefined' ? window : globalThis);
