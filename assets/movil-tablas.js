// En celular, cada celda lleva el nombre de su columna (lo usa movil-tablas.css)
(function () {
  function etiquetar(t) {
    const cabeza = t.tHead && t.tHead.rows[0];
    const nombres = cabeza ? [...cabeza.cells].filter(h => h.style.display !== 'none').map(h => h.textContent.replace(/[\u00ad▲▼]/g, '').trim()) : [];
    [...t.tBodies, t.tFoot].filter(Boolean).forEach(cuerpo => [...cuerpo.rows].forEach(fila => {
      let i = 0;
      [...fila.cells].forEach(c => { c.dataset.label = c.colSpan > 1 ? '' : (nombres[i] || ''); i += c.colSpan; });
    }));
  }
  ['table-conversion', 'table-talleres-evento', 't-cta'].forEach(id => {
    const t = document.getElementById(id);
    if (!t) return;
    t.classList.add('apilar');
    new MutationObserver(() => etiquetar(t)).observe(t, { childList: true, subtree: true });
    etiquetar(t);
  });
})();
