// Detalle de cuentas de Talleres (talleres-cuentas.html): se abre desde los cuadros de conversion de talleres.html.
// Usa data/talleres_conversion.json (una fila por cuenta y taller, sin RUT ni contacto).
const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const CAT_LABEL = { todas: 'Todas', cliente_no_volvio: '⚑ NO volvieron a comprar', nuevo_compro: 'Nuevos que compraron', cliente_mas: 'Ya clientes: compraron más del 10 %',
  cliente_igual: 'Ya clientes: igual o menos', nuevo_sin_compra: 'Sin compra aún', muy_reciente: 'Muy reciente', sin_rut: 'Sin RUT: no se pueden medir' };
const GRUPOS = Object.keys(CAT_LABEL);
const VENDEDORAS = ['Cindy Monsalves', 'Daisy Ponce', 'Monica Urrutia', 'Francisca Salinas'];
const estado = { g: 'cliente_no_volvio', v: '', pr: '', t: '', mes: '', nt: '', texto: '', orden: 'na', dir: -1 };
let CONV = null;
// A cuantos talleres de 2026 fue cada cuenta y en que fechas (contando todos, sin importar los filtros)
let _NT = null;
const fechasTalleres = i => {
  if (i === null || i === undefined) return [];
  if (!_NT) { _NT = new Map(); CONV.filas.forEach(r => { if (r.i !== null) { if (!_NT.has(r.i)) _NT.set(r.i, new Map()); const m = _NT.get(r.i); if (!m.has(r.e) || r.f < m.get(r.e)) m.set(r.e, r.f); } }); }
  return _NT.has(i) ? [..._NT.get(i).values()].sort() : [];
};
const nTalleres = i => fechasTalleres(i).length;
// fechas en letra chica (dd-mm; el año es 2026); la del ultimo taller va en negrita
const fechasChicas = i => { const f = fechasTalleres(i); return f.map((d, k) => { const t = d.slice(8) + '-' + d.slice(5, 7); return k === f.length - 1 ? `<b>${t}</b>` : t; }).join(' · '); };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const plata = v => (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('es-CL');
const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const monthLong = k => { const [y, m] = k.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
const sinTildes = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const opciones = (sel, vals, todos) => { sel.innerHTML = `<option value="">${todos}</option>` + vals.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''); };

// Cuentas de las filas elegidas: cada una una vez, con su primer taller; los asistentes sin RUT, una fila por persona
function cuentasDe(rows) {
  const m = new Map();
  rows.filter(r => r.i !== null).sort((a, b) => a.f.localeCompare(b.f)).forEach(r => {
    const x = m.get(r.i);
    if (!x) m.set(r.i, { ...r, otros: 0 }); else x.otros++;
  });
  return [...m.values(), ...rows.filter(r => r.i === null).map(r => ({ ...r, otros: 0 }))];
}
const nombre = r => r.n || (r.i === null ? 'Sin nombre (no hay lista de asistentes)' : 'Sin nombre');
const vendedora = r => (VENDEDORAS.includes(r.v) || r.v === 'Sin asignar') ? r.v : '—';

// filtro "Talleres por cuenta": 1, 2, 3, 4 o 5+ (cuenta todos los talleres del año de la cuenta); sin RUT no se puede saber
const bucketNT = i => (i === null ? null : String(Math.min(5, nTalleres(i) || 1)));
const txtNT = n => (n === '1' ? '1 taller' : n === '5' ? '5+ talleres' : n + ' talleres');
function base() {
  return CONV.filas.filter(r => (!estado.v || r.v === estado.v) && (!estado.pr || r.pr === estado.pr) && (!estado.t || r.t === estado.t) && (!estado.mes || r.f.slice(0, 7) === estado.mes) && (!estado.nt || bucketNT(r.i) === estado.nt));
}

// para ordenar por Var: la subida sin compras antes (solo flecha) va arriba de cualquier %; las filas sin compras en ninguno de los dos, siempre al final
const valorVar = x => varPct(x.na || 0, x.nd || 0) ?? (x.nd > 0 ? 1e9 : 0);
const sinVar = x => !(x.na > 0 || x.nd > 0);
const ORDEN = {
  n: (a, b) => nombre(a).localeCompare(nombre(b), 'es'), nt: (a, b) => nTalleres(a.i) - nTalleres(b.i), v: (a, b) => vendedora(a).localeCompare(vendedora(b), 'es'),
  e: (a, b) => (a.e || '').localeCompare(b.e || '', 'es'), f: (a, b) => a.f.localeCompare(b.f),
  ua: (a, b) => (a.ua || '').localeCompare(b.ua || ''), pc: (a, b) => (a.pc || '').localeCompare(b.pc || ''), na: (a, b) => (a.na || 0) - (b.na || 0), nd: (a, b) => (a.nd || 0) - (b.nd || 0), var: (a, b) => valorVar(a) - valorVar(b),
};

function visibles() {
  const q = sinTildes(estado.texto.trim());
  return cuentasDe(base()).filter(x => (estado.g === 'todas' || x.c === estado.g) && (!q || sinTildes(nombre(x)).includes(q) || sinTildes(vendedora(x)).includes(q) || sinTildes(x.e || '').includes(q)))
    .sort((a, b) => (estado.orden === 'var' ? sinVar(a) - sinVar(b) : 0) || ORDEN[estado.orden](a, b) * estado.dir || a.f.localeCompare(b.f));
}

const COLS = [['n', 'Cuenta'], ['nt', 'Talleres en 2026'], ['v', 'Vendedora'], ['e', 'Taller'], ['f', 'Fecha del taller'], ['ua', 'Última compra antes'], ['pc', '1ª compra después'], ['na', 'Compras antes (90 días)', 1], ['nd', 'Compras después (90 días)', 1], ['var', 'Var', 1]];
// columna «Var»: compras de los 90 días después contra las de los 90 días antes (flecha verde si subió, roja si bajó)
const varPct = (na, nd) => (na > 0 ? Math.round(100 * (nd - na) / na) : null);
function varHtml(na, nd) {
  const p = varPct(na, nd);
  // sin compras antes: solo la flecha arriba; compraba y después no: solo la flecha abajo (en los dos casos, sin número)
  if (p === null) return nd > 0 ? '<span class="var-up">▲</span>' : '<span class="cero">—</span>';
  if (nd <= 0) return '<span class="var-dn">▼</span>';
  if (p === 0) return '<span class="var-igual">= 0%</span>';
  return `<span class="${p > 0 ? 'var-up' : 'var-dn'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p).toLocaleString('es-CL')}%</span>`;
}
const celda = v => `<td class="num">${v > 0 ? plata(v) : '<span class="cero">—</span>'}</td>`;

function titulo() {
  const f = [estado.v && estado.v, estado.pr && estado.pr, estado.t && (estado.t === 'Organizado' ? 'Organizados' : 'Invitados'), estado.mes && monthLong(estado.mes), estado.nt && txtNT(estado.nt)].filter(Boolean);
  return `${CAT_LABEL[estado.g]}` + (f.length ? ` — ${f.join(' · ')}` : ' — todos los talleres de 2026');
}

function pintar() {
  const lista = cuentasDe(base()), filas = visibles();
  // el selector de grupo muestra cuantas cuentas hay en cada uno con los filtros elegidos
  $('f-grupo').innerHTML = GRUPOS.filter(g => g !== 'muy_reciente' || lista.some(x => x.c === g)).map(g => `<option value="${g}">${CAT_LABEL[g]} (${g === 'todas' ? lista.length : lista.filter(x => x.c === g).length})</option>`).join('');
  $('f-grupo').value = estado.g;
  $('titulo').textContent = titulo();
  const t = $('t-cta');
  t.tHead.innerHTML = '<tr>' + COLS.map(([k, tt, num]) => `<th data-k="${k}" class="${num ? 'num' : ''}">${tt} <span class="flecha">${estado.orden === k ? (estado.dir > 0 ? '▲' : '▼') : ''}</span></th>`).join('') + '</tr>';
  t.tHead.querySelectorAll('th').forEach(th => th.onclick = () => {
    const k = th.dataset.k;
    if (estado.orden === k) estado.dir = -estado.dir; else { estado.orden = k; estado.dir = ['n', 'v', 'e'].includes(k) ? 1 : -1; }
    pintar();
  });
  t.tBodies[0].innerHTML = filas.map(x => `<tr class="${x.c === 'cliente_no_volvio' ? 'rojo' : ''}">
    <td>${esc(nombre(x))}${x.pf ? ' <small>· no es cliente</small>' : ''}${x.i === null && x.n ? ' <small>· sin RUT</small>' : ''}</td>
    <td class="nt" title="Talleres de 2026 a los que asistió esta cuenta (fechas debajo; en negrita, el último)">${x.i === null ? '<span class="cero">—</span>' : `<b>${nTalleres(x.i)}</b><small class="cero">${fechasChicas(x.i)}</small>`}</td>
    <td>${esc(vendedora(x))}</td>
    <td>${esc(x.e || '')}${x.otros ? ` <small>(+${x.otros} más)</small>` : ''}</td>
    <td class="corta">${fmtDate(x.f)}</td>
    <td class="corta">${x.ua ? fmtDate(x.ua) : '<span class="cero">—</span>'}</td>
    <td>${x.pc ? `<span style="white-space:nowrap">${fmtDate(x.pc)}</span>` + (x.nd <= 0 && x.c !== 'muy_reciente' ? ' <small style="display:block;line-height:1.3" title="Compró, pero después de los 90 días que miden las columnas de compras">pasados 90 días</small>' : '') : '<span class="cero">—</span>'}</td>${celda(x.na)}${celda(x.nd)}<td class="num">${varHtml(x.na || 0, x.nd || 0)}</td></tr>`).join('')
    || `<tr><td colspan="${COLS.length}" class="vacio">No hay cuentas en este grupo con estos filtros.</td></tr>`;
  const sNa = filas.reduce((s, x) => s + (x.na || 0), 0), sNd = filas.reduce((s, x) => s + (x.nd || 0), 0);
  t.tFoot.innerHTML = `<tr><td>Total</td><td colspan="6">${filas.length.toLocaleString('es-CL')} cuenta${filas.length === 1 ? '' : 's'}</td><td class="num">${plata(sNa)}</td><td class="num">${plata(sNd)}</td><td class="num">${varHtml(sNa, sNd)}</td></tr>`;
  guardarEnLink();
}

function guardarEnLink() {
  const p = new URLSearchParams({ g: estado.g });
  ['v', 'pr', 't', 'mes', 'nt'].forEach(k => { if (estado[k]) p.set(k, estado[k]); });
  history.replaceState(history.state, '', location.pathname + '?' + p.toString());
}

async function bajarExcel() {
  if (!window.ExcelJS) { alert('Para descargar el Excel hace falta conexión a internet.'); return; }
  const filas = visibles();
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Cuentas', { views: [{ state: 'frozen', ySplit: 1 }] });
  const pesos = '"$"#,##0;-"$"#,##0', fecha = 'dd-mm-yyyy';
  const cols = [['Cuenta', 46], ['Talleres en 2026', 11], ['Fechas de sus talleres', 30], ['Vendedora', 18], ['Cliente en Bsale', 14], ['Taller', 40], ['Producto', 20], ['Tipo de evento', 14], ['Fecha del taller', 14, fecha], ['Otros talleres', 10],
    ['Última compra antes', 16, fecha], ['1ª compra después', 16, fecha], ['Compras antes (90 días)', 18, pesos], ['Compras después (90 días)', 20, pesos], ['Compras desde el taller hasta el corte', 22, pesos], ['Grupo', 34], ['Var (después vs antes)', 20, '+0%;-0%;0%']];
  ws.columns = cols.map(([header, width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} }));
  const d = iso => (iso ? new Date(iso + 'T12:00:00') : null);
  filas.forEach(x => ws.addRow([nombre(x), x.i === null ? null : nTalleres(x.i), fechasTalleres(x.i).map(fmtDate).join('; '), vendedora(x), x.v === 'No está en Bsale' || x.v === 'Sin dato' ? 'No' : 'Sí', x.e || '', x.pr || '', x.t === 'Organizado' ? 'Organizado' : 'Invitados',
    d(x.f), x.otros || 0, d(x.ua), d(x.pc), x.na || 0, x.nd || 0, x.nt || 0, CAT_LABEL[x.c], x.na > 0 ? (x.nd > 0 ? (x.nd - x.na) / x.na : '▼') : (x.nd > 0 ? '▲' : null)]));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: cols.length } };
  const tot = ws.addRow(['Total', '', '', `${filas.length} cuentas`, '', '', '', '', '', '', '', '', filas.reduce((s, x) => s + (x.na || 0), 0), filas.reduce((s, x) => s + (x.nd || 0), 0), filas.reduce((s, x) => s + (x.nt || 0), 0), '', null]);
  tot.font = { bold: true };
  tot.eachCell({ includeEmpty: true }, c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } }; c.border = { top: { style: 'medium' } }; });
  ws.getRow(1).eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } }; });
  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const slug = s => sinTildes(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  a.download = `talleres-cuentas_${slug(CAT_LABEL[estado.g])}${estado.mes ? '_' + estado.mes : ''}${estado.v ? '_' + slug(estado.v) : ''}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function goBack(fallbackUrl) {
  let sameSite = false;
  try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) {}
  if (sameSite && history.length > 1) history.back(); else location.href = fallbackUrl;
}

async function cargar() {
  const res = await fetch('data/talleres_conversion.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('talleres_conversion.json ' + res.status);
  CONV = await res.json();
  const uniq = f => [...new Set(CONV.filas.map(f))].filter(Boolean);
  opciones($('f-vend'), uniq(r => r.v).filter(v => !['Sin dato', 'No está en Bsale'].includes(v)).sort((a, b) => a.localeCompare(b, 'es')).map(v => [v, v]), 'Todas');
  opciones($('f-prod'), uniq(r => r.pr).sort().map(v => [v, v]), 'Todos');
  opciones($('f-tipo'), [['Organizado', 'Organizados por Aesthetics Pro'], ['Invitados', 'Participación como invitados']], 'Todos');
  opciones($('f-mes'), uniq(r => r.f.slice(0, 7)).sort().map(k => [k, monthLong(k)]), 'Todos los meses');
  opciones($('f-nt'), Array.from({ length: 5 }, (_, k) => [String(k + 1), k === 0 ? '1 taller' : k === 4 ? '5+' : `${k + 1} talleres`]), 'Todas');
  const p = new URLSearchParams(location.search);
  if (GRUPOS.includes(p.get('g'))) estado.g = p.get('g');
  ['v', 'pr', 't', 'mes', 'nt'].forEach(k => { estado[k] = p.get(k) || ''; });
  $('f-vend').value = estado.v; $('f-prod').value = estado.pr; $('f-tipo').value = estado.t; $('f-mes').value = estado.mes; $('f-nt').value = estado.nt;
  // si el valor pedido no existe en la lista, el filtro queda en "Todos"
  ['v', 'pr', 't', 'mes', 'nt'].forEach((k, i) => { const s = $(['f-vend', 'f-prod', 'f-tipo', 'f-mes', 'f-nt'][i]); if (s.value !== estado[k]) estado[k] = ''; });
  const orden = () => { estado.orden = estado.g === 'cliente_no_volvio' ? 'na' : 'nd'; estado.dir = -1; };
  orden();
  $('f-grupo').onchange = e => { estado.g = e.target.value; orden(); pintar(); };
  [['f-vend', 'v'], ['f-prod', 'pr'], ['f-tipo', 't'], ['f-mes', 'mes'], ['f-nt', 'nt']].forEach(([id, k]) => { $(id).onchange = e => { estado[k] = e.target.value; pintar(); }; });
  $('f-texto').oninput = e => { estado.texto = e.target.value; pintar(); };
  $('excel').onclick = bajarExcel;
  $('actualizado').textContent = `Compras hasta el ${fmtDate(CONV.corte)}`;
  pintar();
}
cargar().catch(err => { document.querySelector('main').innerHTML = `<div class="card">No se pudieron cargar los datos (${esc(err.message)}).</div>`; });
