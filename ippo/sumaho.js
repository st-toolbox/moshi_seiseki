// 先生の画面のスマホ対応（2026-12-25）：画面からはみ出す表だけ、1行＝1まとまり（見出しつき）に組み替える。PCと印刷はそのまま
(() => {
  document.body.classList.add('tch');
  const mq = matchMedia('(max-width:640px)');
  // 見出しの行（結合あり）を列ごとの名前に直す
  function heads(t) {
    const R = [...t.rows].filter(r => r.cells.length && [...r.cells].every(c => c.tagName === 'TH')), G = [];
    R.forEach((r, y) => { let x = 0; G[y] = G[y] || []; [...r.cells].forEach(c => { while (G[y][x] !== undefined) x++; for (let a = 0; a < (c.rowSpan || 1); a++) for (let b = 0; b < (c.colSpan || 1); b++) { (G[y + a] = G[y + a] || [])[x + b] = c.textContent.replace(/[▼▲]/g, '').trim(); } x += c.colSpan || 1; }); });
    return { R, L: (G[0] || []).map((_, i) => [...new Set(R.map((_, y) => (G[y] || [])[i]).filter(Boolean))].join(' ')) };
  }
  function fit() {
    if (!mq.matches) { document.querySelectorAll('table.spc').forEach(t => t.classList.remove('spc')); return; }
    document.querySelectorAll('#main table:not(.spc):not(.rgt):not(.rgx)').forEach(t => {
      const p = t.parentElement, w = p.getBoundingClientRect().width; if (!w || t.scrollWidth <= Math.ceil(p.clientWidth) + 1 && t.getBoundingClientRect().right <= innerWidth) return;
      const { R, L } = heads(t); if (!R.length || L.length > 12) return;
      R.forEach(r => r.classList.add(r.querySelector('.srt') ? 'sph' : 'spx'));
      [...t.rows].filter(r => !R.includes(r)).forEach(r => { let x = 0; [...r.cells].forEach((c, i) => { if (i) c.dataset.l = L[x] || ''; if (i && (!c.textContent.trim() && !c.children.length || /波|満点/.test(L[x] || ''))) c.classList.add('spn'); x += c.colSpan || 1; }); });
      t.classList.add('spc');
    });
  }
  let k = 0; const go = () => { cancelAnimationFrame(k); k = requestAnimationFrame(fit); };
  new MutationObserver(go).observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
  document.addEventListener('toggle', go, true); addEventListener('resize', go); addEventListener('hashchange', go); go();
})();
