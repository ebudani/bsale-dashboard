// ── Pagina Talleres ─────────────────────────────────────────────────────────
// Independiente de dashboard.js: lee data/talleres.json (lo genera scripts/build_talleres.py desde el
// consolidado de talleres de Drive) y pinta eventos y asistentes confirmados por mes.
// Solo hay cifras agregadas por evento: nunca datos de personas ni gastos.

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const NAVY = '#0f172a';
const LIGHT = '#cbd5e1';
const COLOR_PRODUCTO = { 'Teoxane': '#2563eb', 'Long Lasting': '#d97706' };
let EVENTOS = [];
let CORTE = '';
let chartMes = null;
let chartConv = null;
const CAT_COLOR = { nuevo_compro: '#16a34a', cliente_mas: '#2563eb', cliente_igual: '#93c5fd', cliente_no_volvio: '#dc2626', nuevo_sin_compra: '#94a3b8', muy_reciente: '#cbd5e1', sin_rut: '#e2e8f0' };
const CAT_LABEL = { nuevo_compro: 'Nuevos que compraron', cliente_mas: 'Ya clientes: compraron más del 10 %', cliente_igual: 'Ya clientes: igual o menos', cliente_no_volvio: 'NO volvieron a comprar', nuevo_sin_compra: 'Sin compra aún', muy_reciente: 'Muy reciente', sin_rut: 'Sin RUT' };
const CAT_ORDEN = ['nuevo_compro', 'cliente_mas', 'cliente_igual', 'cliente_no_volvio', 'nuevo_sin_compra', 'muy_reciente', 'sin_rut'];

// "← Volver": el historial del navegador si se llego desde este sitio; si no, el tablero general.
function goBack(fallbackUrl) {
  let sameSite = false;
  try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) {}
  if (sameSite && history.length > 1) history.back();
  else location.href = fallbackUrl;
}

const fmtInt = n => new Intl.NumberFormat('es-CL').format(n);
const monthLabel = key => { const [y, m] = key.split('-').map(Number); return `${MESES[m - 1]}-${String(y).slice(2)}`; };
const monthLong = key => { const [y, m] = key.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mediana = xs => { const a = xs.slice().sort((p, q) => p - q), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : 0; };

// Meses seguidos entre el primero y el ultimo evento (los meses sin eventos quedan en 0).
function monthRange(events) {
  const keys = events.map(e => e.fecha.slice(0, 7)).sort();
  if (!keys.length) return [];
  const [y0, m0] = keys[0].split('-').map(Number);
  const [y1, m1] = keys[keys.length - 1].split('-').map(Number);
  const out = [];
  for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m++) {
    if (m > 12) { m = 1; y++; }
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (y === y1 && m === m1) break;
  }
  return out;
}

function buildMonths(events) {
  return monthRange(events).map(key => {
    const evs = events.filter(e => e.fecha.slice(0, 7) === key);
    return {
      key, events: evs, eventos: evs.length,
      asistentes: evs.reduce((s, e) => s + (e.asistentes || 0), 0),
      sinRegistro: evs.reduce((s, e) => s + e.sin_registro, 0),
    };
  });
}

function renderKPIs(events) {
  const org = events.filter(e => e.tipo === 'Organizado').length;
  const asistentes = events.reduce((s, e) => s + (e.asistentes || 0), 0);
  document.getElementById('kpi-eventos').textContent = events.length;
  document.getElementById('kpi-eventos-sub').textContent = `${org} organizados · ${events.length - org} como invitados`;
  document.getElementById('kpi-asistentes').textContent = fmtInt(asistentes);
  // % de asistentes que compraron / NO compraron despues del taller (cuentas con RUT ya evaluadas; los "sin RUT" y los
  // "muy recientes" no entran). Sale de data/talleres_conversion.json, con el mismo criterio de 90 dias de la seccion de abajo.
  const kc = document.getElementById('kpi-promedio'), kn = document.getElementById('kpi-sinregistro');
  let compraron = 0, sinCompra = 0, rojo = 0;
  if (CONV) {
    const nombres = new Set(events.map(e => e.nombre));
    const c = calcularConv(CONV.filas.filter(r => nombres.has(r.e)), CONV.corte, CONV.ventana_dias).anual.cat;
    compraron = c.nuevo_compro + c.cliente_mas + c.cliente_igual;
    rojo = c.cliente_no_volvio;
    sinCompra = rojo + c.nuevo_sin_compra;
  }
  // debajo de «Asistentes»: como se reparten, para que la suma cierre
  if (CONV) {
    const nombres = new Set(events.map(e => e.nombre));
    const c = calcularConv(CONV.filas.filter(r => nombres.has(r.e)), CONV.corte, CONV.ventana_dias).anual.cat;
    const cuentas = compraron + sinCompra, rep = asistentes - cuentas - c.muy_reciente - c.sin_rut;
    document.getElementById('kpi-asistentes-sub').innerHTML = `= ${fmtInt(cuentas + c.muy_reciente)} cuentas + ${fmtInt(c.sin_rut)} sin RUT` + (rep > 0 ? ` + ${fmtInt(rep)} repetidas` : '');
    document.getElementById('kpi-asistentes-sub').title = 'Repetidas: asistencias de cuentas ya contadas (la cuenta fue a otro taller, o fueron varias personas)';
  }
  const base = compraron + sinCompra, pct = n => (base ? Math.round(100 * n / base) + '%' : '—');
  kc.textContent = pct(compraron);
  document.getElementById('kpi-promedio-sub').textContent = base ? `${fmtInt(compraron)} de ${fmtInt(base)} cuentas que asistieron` : 'Sin datos';
  kn.textContent = pct(sinCompra);
  document.getElementById('kpi-sinregistro-sub').textContent = base ? `${fmtInt(sinCompra)} de ${fmtInt(base)} cuentas · ${fmtInt(rojo)} ya eran clientes` : 'Sin datos';
}

function renderChart(months) {
  if (chartMes) chartMes.destroy();
  const conf = months.map(m => m.asistentes), sin = months.map(m => m.sinRegistro);
  chartMes = new Chart(document.getElementById('chart-talleres-mes'), {
    type: 'bar',
    data: {
      labels: months.map(m => [monthLabel(m.key), `${m.eventos} evento${m.eventos === 1 ? '' : 's'}`]),
      datasets: [
        { label: 'Asistentes confirmados', data: conf, backgroundColor: '#2563eb', borderRadius: 4, maxBarThickness: 38, stack: 'a' },
        { label: 'Inscritos sin lista de asistencia', data: sin, backgroundColor: '#bfdbfe', borderRadius: 4, maxBarThickness: 38, stack: 'a' },
      ],
    },
    plugins: [ChartDataLabels],
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 22 } },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { boxWidth: 12, font: { size: 11 } } },
        datalabels: {
          // una sola etiqueta por mes, arriba de la barra apilada
          display: ctx => ctx.datasetIndex === 1 && months[ctx.dataIndex].eventos > 0,
          anchor: 'end', align: 'end', offset: 2, color: '#1d4ed8', font: { size: 12, weight: '700' },
          formatter: (v, ctx) => fmtInt(months[ctx.dataIndex].asistentes),
        },
        tooltip: {
          callbacks: {
            title: items => monthLong(months[items[0].dataIndex].key),
            label: item => ` ${item.dataset.label}: ${fmtInt(item.parsed.y)}`,
            afterBody: items => months[items[0].dataIndex].events.map(e => `• ${e.nombre} (${e.asistentes === null ? 'sin listado' : fmtInt(e.asistentes)})`),
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 }, color: '#475569' } },
        y: { stacked: true, beginAtZero: true, grace: '12%', grid: { color: '#e2e8f0' }, ticks: { font: { size: 10 }, precision: 0 } },
      },
    },
  });
}

function productoHtml(p) {
  const partes = p === 'Teoxane y Long Lasting' ? ['Teoxane', 'Long Lasting'] : [p];
  return partes.map(x => `<span style="color:${COLOR_PRODUCTO[x] || '#64748b'};font-weight:600">${esc(x)}</span>`).join(' + ');
}

function asistentesHtml(e) {
  if (e.estado_asistentes === 'no_aplica') return '<span class="cero">No aplica</span>';
  if (e.estado_asistentes === 'pendiente') return '<small>Pendiente</small>';
  if (e.estado_asistentes === 'sin_datos') return '<small class="cero">Sin datos</small>';
  return e.asistentes > 0 ? `<strong>${fmtInt(e.asistentes)}</strong>` : '<span class="cero" title="Sin lista de asistencia confirmada">—</span>';
}

function renderEventTable(events) {
  document.getElementById('tbody-talleres-evento').innerHTML = events.slice().reverse().map(e => {
    const pill = e.tipo === 'Organizado' ? '<span class="pill ok">Organizado</span>' : '<span class="pill mid">Invitados</span>';
    return `<tr>
      <td><strong>${esc(e.nombre)}</strong></td>
      <td>${fmtDate(e.fecha)}</td>
      <td>${pill}</td>
      <td>${productoHtml(e.producto)}</td>
      <td class="num">${asistentesHtml(e)}</td>
      <td class="num">${e.sin_registro > 0 ? fmtInt(e.sin_registro) : '<span class="cero">—</span>'}</td></tr>`;
  }).join('');
  document.getElementById('talleres-cuenta').textContent = `${events.length} evento${events.length === 1 ? '' : 's'}`;
}

// ── ¿Convirtieron y siguieron comprando? ────────────────────────────────────
// data/talleres_conversion.json (scripts/build_talleres_conversion.py): una fila anonima por cuenta y evento
// (sin nombres ni RUT). Con los filtros se arman aca los numeros: una cuenta se cuenta una vez por mes (con su primer
// taller del mes) y una vez en el año (con su primer taller), entre los eventos que dejan pasar los filtros.
let CONV = null;
// A cuantos talleres de 2026 fue cada cuenta y en que fechas (contando todos, sin importar los filtros)
let _NT = null;
const fechasTalleres = i => {
  if (i === null || i === undefined) return [];
  if (!_NT) { _NT = new Map(); CONV.filas.forEach(r => { if (r.i !== null) { if (!_NT.has(r.i)) _NT.set(r.i, new Map()); const m = _NT.get(r.i); if (!m.has(r.e) || r.f < m.get(r.e)) m.set(r.e, r.f); } }); }
  return _NT.has(i) ? [..._NT.get(i).values()].sort() : [];
};
const nTalleres = i => { const n = fechasTalleres(i).length; return n || null; };
// fechas en letra chica (dd-mm; el año es 2026); la del ultimo taller va en negrita
const fechasChicas = i => { const f = fechasTalleres(i); return f.length ? f.map((d, k) => { const t = d.slice(8) + '-' + d.slice(5, 7); return k === f.length - 1 ? `<b>${t}</b>` : t; }).join(' · ') : ''; };
const txtTalleres = i => { const n = nTalleres(i); return n ? `${n} taller${n === 1 ? '' : 'es'}` : '—'; };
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
let CHIP = 'cliente_no_volvio';
let NTALL_FILTRO = '';   // filtro de la lista de cuentas: a cuantos talleres de 2026 fue ('' = todas, '5' = 5 o mas)
const CATS0 = () => Object.fromEntries(CAT_ORDEN.map(k => [k, 0]));
const diasEntre = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

function calcularConv(rows, corte, ventana) {
  const orden = rows.slice().sort((x, y) => x.f.localeCompare(y.f));
  const porMes = {}, vistoMes = new Set(), vistoAnio = new Set();
  const anual = { cuentas: 0, cat: CATS0(), rojo_activos: 0 };
  for (const r of orden) {
    const k = r.f.slice(0, 7);
    const m = porMes[k] || (porMes[k] = { mes: k, asistentes: 0, cuentas: 0, cat: CATS0(), rojo_activos: 0, ultima: r.f });
    m.asistentes += r.p;
    if (r.f > m.ultima) m.ultima = r.f;
    if (r.i === null) { m.cat.sin_rut += r.p; anual.cat.sin_rut += r.p; continue; }
    if (!vistoMes.has(k + '|' + r.i)) { vistoMes.add(k + '|' + r.i); m.cuentas++; m.cat[r.c]++; m.rojo_activos += r.a; }
    if (!vistoAnio.has(r.i)) { vistoAnio.add(r.i); anual.cuentas++; anual.cat[r.c]++; anual.rojo_activos += r.a; }
  }
  const meses = Object.values(porMes).sort((x, y) => x.mes.localeCompare(y.mes));
  meses.forEach(m => { m.ventana_completa = diasEntre(m.ultima, corte) >= ventana; });
  return { meses, anual };
}

function opcionesSelect(id, valores, etiquetaTodos) {
  const sel = document.getElementById(id);
  sel.innerHTML = `<option value="">${etiquetaTodos}</option>` + valores.map(v => `<option value="${esc(v.valor)}">${esc(v.texto)}</option>`).join('');
}

function renderConversion(conv) {
  if (!conv) return;
  CONV = conv;
  document.getElementById('card-conversion').style.display = '';
  const uniq = f => [...new Set(CONV.filas.map(f))].filter(Boolean);
  opcionesSelect('cf-vend', uniq(r => r.v).filter(v => v !== 'Sin dato').sort((a, b) => a.localeCompare(b, 'es')).map(v => ({ valor: v, texto: v })), 'Todas');
  opcionesSelect('cf-prod', uniq(r => r.pr).sort().map(v => ({ valor: v, texto: v })), 'Todos');
  opcionesSelect('cf-tipo', [{ valor: 'Organizado', texto: 'Organizados por Aesthetics Pro' }, { valor: 'Invitados', texto: 'Participación como invitados' }], 'Todos');
  opcionesSelect('cf-mes', uniq(r => r.f.slice(0, 7)).sort().map(k => ({ valor: k, texto: monthLong(k) })), 'Todos los meses');
  ['cf-vend', 'cf-prod', 'cf-tipo', 'cf-mes'].forEach(id => { document.getElementById(id).onchange = pintarConversion; });
  // las tarjetas de arriba cambian el grupo del listado de cuentas
  [['conv-nuevos', 'nuevo_compro'], ['conv-mas', 'cliente_mas'], ['conv-igual', 'cliente_igual'], ['conv-rojo', 'cliente_no_volvio']].forEach(([id, cat]) => {
    const card = document.getElementById(id).closest('.kpi');
    card.classList.add('conv-click'); card.title = 'Ver el detalle de las cuentas de este grupo';
    // abre talleres-cuentas.html con el grupo y los filtros que estan elegidos (vendedora, producto, tipo y mes)
    card.onclick = () => {
      const p = new URLSearchParams({ g: cat });
      [['cf-vend', 'v'], ['cf-prod', 'pr'], ['cf-tipo', 't'], ['cf-mes', 'mes']].forEach(([id, k]) => { const v = document.getElementById(id).value; if (v) p.set(k, v); });
      location.href = 'talleres-cuentas.html?' + p.toString();
    };
  });
  document.getElementById('cf-limpiar').onclick = () => { ['cf-vend', 'cf-prod', 'cf-tipo', 'cf-mes'].forEach(id => { document.getElementById(id).value = ''; }); CHIP = 'cliente_no_volvio'; pintarConversion(); };
  document.getElementById('conv-caption').textContent =
    `Cuentas (por RUT) que asistieron a un taller en 2026, comparadas con sus compras en Bsale hasta el ${fmtDate(CONV.corte)}: ${CONV.ventana_dias} días antes y después del taller. Los números grandes cuentan cada cuenta una sola vez; la tabla, una vez por mes. Se pueden filtrar por vendedora, producto, tipo de evento y mes.`;
  pintarConversion();
}

function pintarConversion() {
  const f = { v: document.getElementById('cf-vend').value, pr: document.getElementById('cf-prod').value, t: document.getElementById('cf-tipo').value, mes: document.getElementById('cf-mes').value };
  const rows = CONV.filas.filter(r => (!f.v || r.v === f.v) && (!f.pr || r.pr === f.pr) && (!f.t || r.t === f.t) && (!f.mes || r.f.slice(0, 7) === f.mes));
  const activos = [f.v && `Vendedora: ${f.v}`, f.pr && `Producto: ${f.pr}`, f.t && `Tipo: ${f.t === 'Organizado' ? 'organizados' : 'invitados'}`, f.mes && `Mes: ${monthLong(f.mes)}`].filter(Boolean);
  // Con vendedora elegida solo quedan cuentas que existen en Bsale (las que ya compraron): los asistentes que nunca compraron
  // no tienen vendedora, asi que la conversion de nuevos saldria inflada. Se muestra "—" en vez de un numero engañoso.
  const sesgo = !!f.v;
  document.getElementById('conv-filtro-txt').textContent = (activos.length ? `Mostrando: ${activos.join(' · ')}` : 'Sin filtros: todos los talleres de 2026')
    + (sesgo ? ' · La conversión de nuevos no se mide por vendedora: quienes no compran no tienen vendedora asignada.' : '');
  const { meses, anual } = calcularConv(rows, CONV.corte, CONV.ventana_dias);
  const c = anual.cat;
  const nuevos = c.nuevo_compro + c.nuevo_sin_compra, clientes = c.cliente_mas + c.cliente_igual + c.cliente_no_volvio;
  const pct = (x, y) => y ? Math.round(100 * x / y) + '%' : '—';
  const valor = (id, n, p) => { document.getElementById(id).innerHTML = `${fmtInt(n)}<span class="conv-pct">${p}</span>`; };
  valor('conv-nuevos', c.nuevo_compro, sesgo ? '—' : pct(c.nuevo_compro, nuevos));
  document.getElementById('conv-nuevos-sub').textContent = sesgo ? 'el % no se mide por vendedora' : `de ${fmtInt(nuevos)} asistentes que no eran clientes`;
  valor('conv-mas', c.cliente_mas, pct(c.cliente_mas, clientes));
  document.getElementById('conv-mas-sub').textContent = `de ${fmtInt(clientes)} que ya eran clientes`;
  valor('conv-igual', c.cliente_igual, pct(c.cliente_igual, clientes));
  document.getElementById('conv-igual-sub').textContent = `de ${fmtInt(clientes)} que ya eran clientes`;
  valor('conv-rojo', c.cliente_no_volvio, pct(c.cliente_no_volvio, clientes));
  document.getElementById('conv-rojo-sub').textContent = `de ${fmtInt(clientes)} que ya eran clientes · ${fmtInt(anual.rojo_activos)} compraban en los 90 días previos`;

  if (chartConv) chartConv.destroy();
  // Barras horizontales de 100 %: una por mes, para comparar la conversion sin que un mes grande (septiembre) aplaste a los chicos.
  // La base de cada barra son las cuentas con RUT del mes (los asistentes sin RUT no se pueden medir y quedan afuera).
  // «muy reciente» (menos de 21 días) va aparte y solo si existe: todavía no se puede decir si compró o no
  const cats = ['nuevo_compro', 'cliente_mas', 'cliente_igual', 'cliente_no_volvio', 'nuevo_sin_compra', ...(meses.some(m => m.cat.muy_reciente) ? ['muy_reciente'] : [])];
  const cuenta = (m, k) => m.cat[k];
  const baseDe = m => cats.reduce((t, k) => t + cuenta(m, k), 0);
  const pctDe = (m, k) => (baseDe(m) ? 100 * cuenta(m, k) / baseDe(m) : 0);
  // alto segun la cantidad de meses (una fila por mes), para que se lea cada etiqueta
  document.getElementById('chart-conversion').parentElement.style.height = Math.max(200, meses.length * 44 + 90) + 'px';
  chartConv = new Chart(document.getElementById('chart-conversion'), {
    type: 'bar',
    data: {
      labels: meses.map(m => [monthLabel(m.mes) + (m.ventana_completa ? '' : '*'), `${fmtInt(baseDe(m))} cuentas`]),
      datasets: cats.map(k => ({ label: CAT_LABEL[k], data: meses.map(m => pctDe(m, k)), backgroundColor: CAT_COLOR[k], stack: 'c', maxBarThickness: 30 })),
    },
    plugins: [ChartDataLabels],
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
        datalabels: {
          display: ctx => ctx.dataset.data[ctx.dataIndex] >= 7,
          color: ctx => ['cliente_igual', 'nuevo_sin_compra', 'muy_reciente'].includes(cats[ctx.datasetIndex]) ? '#0f172a' : '#fff',
          font: { size: 11, weight: '700' },
          formatter: v => Math.round(v) + '%',
        },
        tooltip: { callbacks: { label: item => { const m = meses[item.dataIndex], k = cats[item.datasetIndex]; return ` ${item.dataset.label}: ${fmtInt(cuenta(m, k))} cuentas (${Math.round(item.parsed.x)}%)`; } } },
      },
      scales: {
        x: { stacked: true, min: 0, max: 100, grid: { color: '#e2e8f0' }, ticks: { font: { size: 10 }, callback: v => v + '%', stepSize: 25 } },
        y: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 }, color: '#475569', autoSkip: false } },
      },
    },
  });
  document.getElementById('conv-chart-nota').textContent = 'Cada barra suma el 100 % de las cuentas con RUT de ese mes (debajo del mes, cuántas son). Los asistentes sin RUT no se pueden medir y no entran.';

  const celda = (v, extra) => `<td class="num ${extra || ''}">${v > 0 ? fmtInt(v) : '<span class="cero">—</span>'}</td>`;
  const tasas = k => {
    const nu = k.nuevo_compro + k.nuevo_sin_compra, cl = k.cliente_mas + k.cliente_igual + k.cliente_no_volvio;
    return `<td class="num">${nu && !sesgo ? pct(k.nuevo_compro, nu) : '<span class="cero">—</span>'}</td><td class="num tl-rojo">${cl ? pct(k.cliente_no_volvio, cl) : '<span class="cero">—</span>'}</td>`;
  };
  const hayRec = meses.some(m => m.cat.muy_reciente);
  document.getElementById('th-reciente').style.display = hayRec ? '' : 'none';
  const repDe = m => m.asistentes - m.cuentas - m.cat.sin_rut;
  const extras = m => (hayRec ? celda(m.rec) : '') + celda(m.sin) + celda(m.rep);
  document.getElementById('tbody-conversion').innerHTML = meses.length ? meses.map(m => `<tr>
    <td><strong>${monthLabel(m.mes)}${m.ventana_completa ? '' : '*'}</strong></td>
    <td class="num">${fmtInt(m.asistentes)}</td><td class="num">${fmtInt(m.cuentas)}</td>
    ${celda(m.cat.nuevo_compro)}${celda(m.cat.cliente_mas)}${celda(m.cat.cliente_igual)}${celda(m.cat.cliente_no_volvio, 'tl-rojo')}${celda(m.cat.nuevo_sin_compra)}${extras({ rec: m.cat.muy_reciente, sin: m.cat.sin_rut, rep: repDe(m) })}${tasas(m.cat)}</tr>`).join('')
    : '<tr><td colspan="13" class="vacio">No hay asistentes con estos filtros.</td></tr>';
  const suma = k => meses.reduce((s, m) => s + m.cat[k], 0);
  document.getElementById('tfoot-conversion').innerHTML = meses.length ? `<tr style="font-weight:700"><td>Total</td>
    <td class="num">${fmtInt(meses.reduce((s, m) => s + m.asistentes, 0))}</td><td class="num">${fmtInt(meses.reduce((s, m) => s + m.cuentas, 0))}</td>
    <td class="num">${fmtInt(suma('nuevo_compro'))}</td><td class="num">${fmtInt(suma('cliente_mas'))}</td><td class="num">${fmtInt(suma('cliente_igual'))}</td>
    <td class="num tl-rojo">${fmtInt(suma('cliente_no_volvio'))}</td><td class="num">${fmtInt(suma('nuevo_sin_compra'))}</td>${hayRec ? `<td class="num">${fmtInt(suma('muy_reciente'))}</td>` : ''}<td class="num">${fmtInt(suma('sin_rut'))}</td><td class="num">${fmtInt(meses.reduce((s, m) => s + repDe(m), 0))}</td>${tasas(Object.fromEntries(CAT_ORDEN.map(k => [k, suma(k)])))}</tr>` : '';
  document.getElementById('conv-pie').innerHTML =
    (suma('muy_reciente') ? `<strong>Muy reciente</strong>: ${fmtInt(suma('muy_reciente'))} cuentas con menos de 21 días desde su taller todavía no se evalúan: van en su propia columna. ` : '') +
    '<strong>Cómo cierra cada fila</strong>: de «Nuevos compraron» a «Muy reciente» suman las «Cuentas con RUT»; más «Sin RUT» y «Repetidos» (asistentes de cuentas ya contadas en el mes) dan los «Asistentes». ' +
    '* Todavía no pasaron 90 días desde el último taller del mes: se compara con los días transcurridos (con menos de 21 días no se evalúa). ' +
    'En el total mensual una cuenta que asistió en varios meses se cuenta en cada uno. ' +
    '<strong>Sin compra aún</strong> = no tenía ni tiene facturas (incluye profesionales que no están en Bsale). ' +
    '<strong>Sin RUT</strong> = asistentes sin RUT en la lista o sin lista de asistencia: no se pueden cruzar (no aparecen al filtrar por vendedora).';
  pintarCuentas(rows);
}

// Listado de cuentas (una por cuenta, con su primer taller entre los filtros). Solo el nombre de la cuenta: sin RUT ni contactos.
const GRUPOS = [['todas', 'Todas', ''], ['cliente_no_volvio', '⚑ NO volvieron a comprar', 'rojo'], ['nuevo_compro', 'Nuevos que compraron', ''], ['cliente_mas', 'Ya clientes: compraron más del 10 %', ''], ['cliente_igual', 'Ya clientes: igual o menos', ''], ['nuevo_sin_compra', 'Sin compra aún', ''], ['muy_reciente', 'Muy reciente', ''], ['sin_rut', 'Sin RUT: no se pueden medir', '']];

function pintarCuentas(rows) {
  const orden = rows.filter(r => r.i !== null).sort((a, b) => a.f.localeCompare(b.f));
  const cuentas = new Map();
  for (const r of orden) {
    const x = cuentas.get(r.i);
    if (!x) cuentas.set(r.i, { ...r, otros: 0 });
    else x.otros++;
  }
  // asistentes sin RUT (no se pueden cruzar con Bsale): una fila por persona
  const sinRut = rows.filter(r => r.i === null).map(r => ({ ...r, otros: 0 }));
  // filtro "Talleres por cuenta": 1, 2, 3, 4 y 5+ (cuenta todos los talleres del año de la cuenta, no solo los filtrados)
  const bucket = i => String(Math.min(5, nTalleres(i) || 1));
  const conRut = [...cuentas.values()], cantPor = {};
  conRut.forEach(x => { const b = bucket(x.i); cantPor[b] = (cantPor[b] || 0) + 1; });
  const selN = document.getElementById('cf-ntall');
  selN.innerHTML = '<option value="">Todas</option>' + Array.from({ length: 5 }, (_, k) => k + 1).map(k => `<option value="${k}">${k === 1 ? '1 taller' : k === 5 ? '5+' : k + ' talleres'} (${fmtInt(cantPor[k] || 0)})</option>`).join('');
  selN.value = NTALL_FILTRO;
  selN.onchange = () => { NTALL_FILTRO = selN.value; pintarCuentas(rows); };
  const lista = NTALL_FILTRO ? conRut.filter(x => bucket(x.i) === NTALL_FILTRO) : [...conRut, ...sinRut];
  const cuenta = k => (k === 'todas' ? lista.length : lista.filter(x => x.c === k).length);
  const chips = document.getElementById('cuentas-chips');
  chips.innerHTML = GRUPOS.filter(([k]) => k !== 'muy_reciente' || cuenta(k)).map(([k, txt, cls]) => `<button type="button" class="tl-chip ${cls} ${CHIP === k ? 'on' : ''}" data-k="${k}">${txt} (${fmtInt(cuenta(k))})</button>`).join('');
  chips.querySelectorAll('button').forEach(b => { b.onclick = () => { CHIP = b.dataset.k; pintarCuentas(rows); }; });
  const grupo = lista.filter(x => CHIP === 'todas' || x.c === CHIP).sort((a, b) => CHIP === 'todas' ? ((a.i === null) - (b.i === null)) || ((b.nd || 0) - (a.nd || 0)) || a.f.localeCompare(b.f) : CHIP === 'sin_rut' ? a.f.localeCompare(b.f) || String(a.n || '~').localeCompare(String(b.n || '~'), 'es') : (CHIP === 'cliente_no_volvio' ? b.na - a.na : b.nd - a.nd) || a.f.localeCompare(b.f));
  const peso = v => '$' + fmtInt(v);
  document.getElementById('tbody-cuentas').innerHTML = grupo.length ? grupo.map(x => `<tr class="${x.c === 'cliente_no_volvio' ? 'rojo' : ''}">
    <td><strong>${x.n ? esc(x.n) : '<span class="cero">Sin nombre (no hay lista de asistentes)</span>'}</strong>${x.pf ? ' <small class="cero">· no es cliente</small>' : ''}${x.i === null && x.n ? ' <small class="cero">· sin RUT</small>' : ''}</td>
    <td class="num" title="Talleres de 2026 a los que asistió esta cuenta (fechas debajo; en negrita, el último)">${x.i === null ? '<span class="cero">—</span>' : `${nTalleres(x.i)}<br><small style="color:#64748b">${fechasChicas(x.i)}</small>`}</td>
    <td>${esc(x.v)}</td>
    <td>${esc(x.e)}${x.otros ? ` <small>(+${x.otros} más)</small>` : ''}</td>
    <td>${fmtDate(x.f)}</td>
    <td class="sub">${x.ua ? fmtDate(x.ua) : '—'}</td>
    <td class="num">${x.na > 0 ? peso(x.na) : '<span class="cero">—</span>'}</td>
    <td class="num">${x.nd > 0 ? peso(x.nd) : '<span class="cero">—</span>'}${x.nd <= 0 && x.pc ? `<br><small class="cero" title="${x.c === 'muy_reciente' ? 'Compró; el taller todavía es muy reciente para comparar' : 'Compró, pero después de los 90 días que mide esta columna'}">1ª compra: ${fmtDate(x.pc)}</small>` : ''}</td>
    <td class="num">${varHtml(x.na || 0, x.nd || 0)}</td></tr>`).join('') : '<tr><td colspan="9" class="vacio">No hay cuentas en este grupo con los filtros elegidos.</td></tr>';
  document.getElementById('cuentas-pie').textContent = (NTALL_FILTRO ? 'Con el filtro de talleres no aparecen los asistentes sin RUT (no se sabe a cuántos talleres fue cada uno). ' : '') + (CHIP === 'cliente_no_volvio'
    ? 'Ordenadas por lo que compraban antes del taller: las primeras son las que más conviene recuperar. Las compras de las columnas miran los 90 días antes y los 90 días desde el taller.'
    : 'Ordenadas por lo que compraron desde el taller. Las columnas de compras miran 90 días antes y 90 días desde el taller; una cuenta cuenta como «compró» si compró en cualquier momento desde el taller (hasta el corte), y si lo hizo pasados los 90 días se indica la fecha de su 1ª compra.');
}


// ── Un cuadrito por taller (filtros: mes y vendedora) ───────────────────────
// Une data/talleres.json (eventos) con data/talleres_conversion.json (una fila anonima por cuenta y evento, con la
// vendedora que tiene la cuenta en Bsale). "Compraron" = cuentas que compraron despues del taller (nuevas o ya clientes).
const VENDEDORAS = ['Cindy Monsalves', 'Daisy Ponce', 'Monica Urrutia', 'Francisca Salinas'];
const COMPRARON = ['nuevo_compro', 'cliente_mas', 'cliente_igual'];

const sumarDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function resumenEvento(rows) {
  const k = Object.fromEntries(CAT_ORDEN.map(c => [c, 0]));
  let personas = 0;
  let recienteCompro = 0;
  rows.forEach(r => { personas += r.p; k[r.c] += r.i === null ? r.p : 1; if (r.c === 'muy_reciente' && r.pc) recienteCompro++; });
  // las muy recientes (menos de 21 dias) tambien se cuentan: compraron o sin compra aun. «No volvieron» todavia no se puede decir.
  const compraron = COMPRARON.reduce((s, c) => s + k[c], 0) + recienteCompro;
  const sinCompra = k.nuevo_sin_compra + k.muy_reciente - recienteCompro;
  return { personas, k, compraron, rojo: k.cliente_no_volvio, sinCompra, reciente: k.muy_reciente, sinRut: k.sin_rut, cuentas: compraron + sinCompra + k.cliente_no_volvio };
}

function cuadritoHtml(e, rows, vend) {
  const s = resumenEvento(rows);
  const pill = e.tipo === 'Organizado' ? '<span class="pill ok">Organizado</span>' : '<span class="pill mid">Invitados</span>';
  const total = s.compraron + s.rojo + s.sinCompra + s.sinRut;
  const todoReciente = s.cuentas > 0 && s.reciente === s.cuentas;   // nada evaluable todavia para «No volvieron»
  const seg = (n, color) => n ? `<div style="width:${(100 * n / total).toFixed(1)}%;background:${color}"></div>` : '';
  const dato = e.estado_asistentes === 'confirmados' && rows.length > 0;
  const num = (n, cls, lab, sinDato) => `<div class="${cls}"><b>${dato && !sinDato ? fmtInt(n) : '—'}</b><span>${lab}</span></div>`;
  const filasV = [...VENDEDORAS.filter(v => !vend || v === vend).map(v => [v, rows.filter(r => r.v === v)])];
  if (!vend) filasV.push(['Sin vendedora*', rows.filter(r => !VENDEDORAS.includes(r.v))]);
  const tabla = dato ? filasV.map(([v, rs]) => [v, resumenEvento(rs)]).filter(([, x]) => x.personas > 0).map(([v, x]) =>
    `<tr><td>${esc(VENDEDORAS.includes(v) ? v.split(' ')[0] : v)}</td><td>${fmtInt(x.personas)}</td><td>${x.cuentas ? fmtInt(x.compraron) : '<span class="cero">—</span>'}</td><td class="${x.rojo ? 'r' : ''}">${x.cuentas && x.reciente < x.cuentas ? fmtInt(x.rojo) : '<span class="cero">—</span>'}</td><td>${x.cuentas ? fmtInt(x.sinCompra) : '<span class="cero">—</span>'}</td>${s.sinRut ? `<td>${x.sinRut ? fmtInt(x.sinRut) : '<span class="cero">—</span>'}</td>` : ''}</tr>`).join('') : '';
  const filaTotal = dato && !vend ? `<tr class="tc-total"><td>Total</td><td>${fmtInt(s.personas)}</td><td>${fmtInt(s.compraron)}</td><td>${todoReciente ? '—' : fmtInt(s.rojo)}</td><td>${fmtInt(s.sinCompra)}</td>${s.sinRut ? `<td>${fmtInt(s.sinRut)}</td>` : ''}</tr>` : '';
  let nota = '';
  if (e.estado_asistentes === 'no_aplica') nota = 'Evento de terceros (congreso, stand o viaje): no hay lista de asistentes.';
  else if (e.estado_asistentes === 'pendiente') nota = 'Asistentes pendientes de confirmar.';
  else if (e.estado_asistentes === 'sin_datos') nota = 'Taller realizado sin ningún listado disponible: no equivale a cero asistentes.';
  else if (!dato && e.sin_registro > 0) nota = `${fmtInt(e.sin_registro)} inscritos, pero sin lista de asistencia: todavía no se puede medir.`;
  else if (!dato) nota = 'Sin asistentes confirmados.';
  else if (e.sin_registro > 0) nota = `Además, ${fmtInt(e.sin_registro)} inscritos sin lista de asistencia.`;
  if (dato && s.reciente > 0) nota += (nota ? ' ' : '') + `Taller reciente: «No volvieron» y el cambio en las compras se evalúan desde el ${fmtDate(sumarDias(e.fecha, CONV.min_dias))}. Compras registradas hasta el ${fmtDate(CONV.corte)}.`;
  // para que la suma cierre: si varias personas son de la misma cuenta, se cuentan una sola vez en los cuadros
  const repetidas = s.personas - s.cuentas - s.sinRut;
  if (dato && repetidas > 0) nota += (nota ? ' ' : '') + `${fmtInt(repetidas)} asistente${repetidas === 1 ? ' es' : 's son'} de cuentas ya contadas (varias personas de una misma clínica).`;
  // "Ver cuentas": nombre de la cuenta en Bsale; si no es cliente, el nombre de la persona (sin RUT ni contacto).
  const rango = r => (r.c === 'cliente_no_volvio' ? 0 : r.c === 'sin_rut' ? 2 : 1);
  const cuentas = rows.filter(r => r.i !== null || r.n).sort((a, b) => rango(a) - rango(b) || String(a.n || '~').localeCompare(String(b.n || '~'), 'es'));
  const sinNombreN = rows.filter(r => r.i === null && !r.n).reduce((t, r) => t + r.p, 0);
  const etiqueta = r => (r.pf ? ' <small class="cero">· no es cliente</small>' : '') + (r.i === null ? ' <small class="cero">· sin RUT</small>' : '');
  const cuentasHtml = dato && (cuentas.length || sinNombreN) ? `<details class="tc-det"><summary>Ver cuentas (${cuentas.length})</summary>
    <div class="tc-lista"><table class="tc-tab tc-nombres"><tbody>${cuentas.map(r => `<tr class="${r.c === 'cliente_no_volvio' ? 'rojo' : ''}"><td>${esc(r.n || 'Sin nombre')}${etiqueta(r)}${r.i === null ? '' : ` <small class="cero">· ${txtTalleres(r.i)} en el año (${fechasChicas(r.i)})</small>`}</td><td>${esc(VENDEDORAS.includes(r.v) ? r.v.split(' ')[0] : '—')}</td><td>${esc(r.c === 'muy_reciente' ? (r.pc ? 'Compró' : 'Sin compra aún') : CAT_LABEL[r.c])}</td></tr>`).join('')}</tbody></table></div>
    ${sinNombreN ? `<div class="tc-nota">+ ${fmtInt(sinNombreN)} asistente${sinNombreN === 1 ? '' : 's'} sin lista de nombres.</div>` : ''}</details>` : '';
  return `<div class="tc-card">
    <div class="tc-top"><div class="tc-name">${esc(e.nombre)}</div>${pill}</div>
    <div class="tc-meta">${fmtDate(e.fecha)} · ${esc(e.producto)}</div>
    ${dato ? `<div class="tc-bar">${seg(s.compraron, '#16a34a')}${seg(s.rojo, '#dc2626')}${seg(s.sinCompra, '#94a3b8')}${seg(s.sinRut, '#e2e8f0')}</div>
    <div class="tc-leg"><span><i style="background:#16a34a"></i>Compraron</span><span><i style="background:#dc2626"></i>NO volvieron</span><span><i style="background:#94a3b8"></i>Sin compra aún</span><span><i style="background:#e2e8f0"></i>Sin RUT</span></div>` : '<div style="height:12px"></div>'}
    <div class="tc-box">${num(s.personas, '', 'Asistentes')}${num(s.compraron, 'g', 'Compraron')}${num(s.rojo, 'r', '⚑ No volvieron', todoReciente)}${num(s.sinCompra, '', 'Sin compra aún')}${dato && s.sinRut ? num(s.sinRut, 'x', 'Sin RUT') : ''}</div>
    ${tabla ? `<table class="tc-tab"><thead><tr><th>Vende&shy;dora</th><th>Asist.</th><th>Com&shy;praron</th><th>No vol&shy;vieron</th><th>Sin compra</th>${s.sinRut ? '<th>Sin RUT</th>' : ''}</tr></thead><tbody>${tabla}${filaTotal}</tbody></table>` : ''}
    ${cuentasHtml}
    ${nota ? `<div class="tc-nota">${nota}</div>` : ''}
  </div>`;
}

function pintarCuadritos() {
  const mes = document.getElementById('tc-mes').value, vend = document.getElementById('tc-vend').value;
  const filas = CONV ? CONV.filas : [];
  const evs = EVENTOS.filter(e => !mes || e.fecha.slice(0, 7) === mes);
  const html = evs.map(e => {
    const rows = filas.filter(r => r.e === e.nombre && (!vend || r.v === vend));
    if (vend && !rows.length) return '';
    return cuadritoHtml(e, rows, vend);
  }).filter(Boolean);
  document.getElementById('tc-grid').innerHTML = html.length ? html.join('') : '<div class="tc-vacio">No hay talleres con estos filtros.</div>';
  document.getElementById('tc-cuenta').textContent = `${html.length} taller${html.length === 1 ? '' : 'es'}`;
  document.getElementById('tc-txt').textContent = vend ? `Solo las cuentas de ${vend}.` : '';
  document.getElementById('tc-pie').innerHTML =
    '<strong>Asistentes</strong> cuenta personas; <strong>Compraron</strong>, <strong>NO volvieron</strong> y <strong>Sin compra aún</strong> cuentan cuentas (una por clínica), con el criterio de 90 días antes y después del taller que se explica más abajo. ' +
    '* <strong>Sin vendedora</strong> = asistentes que no son clientes en Bsale o no tienen RUT en la lista. Al filtrar por vendedora aparecen solo sus cuentas.';
}

function iniciarCuadritos() {
  const meses = [...new Set(EVENTOS.map(e => e.fecha.slice(0, 7)))].sort();
  opcionesSelect('tc-mes', meses.map(k => ({ valor: k, texto: monthLong(k) })), 'Todos los meses');
  document.getElementById('tc-mes').value = meses[meses.length - 1] || '';
  opcionesSelect('tc-vend', VENDEDORAS.map(v => ({ valor: v, texto: v })), 'Todas');
  ['tc-mes', 'tc-vend'].forEach(id => { document.getElementById(id).onchange = pintarCuadritos; });
  document.getElementById('tc-limpiar').onclick = () => { document.getElementById('tc-mes').value = ''; document.getElementById('tc-vend').value = ''; pintarCuadritos(); };
  pintarCuadritos();
}

// Dos hojas: "General talleres" y "Detalle por taller" (se recuerda con #detalle en la direccion)
function mostrarHoja(id) {
  ['pane-general', 'pane-detalle', 'pane-calendario'].forEach(p => { document.getElementById(p).hidden = p !== id; });
  document.querySelectorAll('.tl-tab').forEach(b => { b.classList.toggle('on', b.dataset.pane === id); b.setAttribute('aria-selected', b.dataset.pane === id); });
  history.replaceState(null, '', id === 'pane-detalle' ? '#detalle' : id === 'pane-calendario' ? '#calendario' : location.pathname + location.search);
  if (id === 'pane-general') { if (chartMes) chartMes.resize(); if (chartConv) chartConv.resize(); }
}
function iniciarHojas() {
  document.querySelectorAll('.tl-tab').forEach(b => { b.onclick = () => mostrarHoja(b.dataset.pane); });
  if (location.hash === '#detalle') mostrarHoja('pane-detalle');
  if (location.hash === '#calendario') mostrarHoja('pane-calendario');
}

// ── Calendario 2027 (data/talleres_calendario_2027.json) ────────────────────
let CAL = null;
function pintarCalendario() {
  const g = document.getElementById('cal-grupo').value, m = Number(document.getElementById('cal-mes').value) || 0;
  const hoy = new Date(), mesHoy = hoy.getFullYear() === CAL.anio ? hoy.getMonth() + 1 : 0;
  const grupos = CAL.grupos.filter(x => !g || x.id === g).map(x => ({ ...x, items: x.items.filter(i => !m || i.meses.includes(m)) })).filter(x => x.items.length);
  const th = MESES.map((n, k) => `<th class="${k + 1 === mesHoy ? 'cal-hoy' : ''}">${n}</th>`).join('');
  // cada grupo va dentro de un recuadro fino gris: filas "g", la primera "g-ini" y la ultima "g-fin"; entre grupos, una fila separadora
  const filas = grupos.map((x, gi) => (gi ? '<tr class="cal-sep"><td colspan="13"></td></tr>' : '') + `<tr class="cal-grupo g g-ini${x.items.length ? '' : ' g-fin'}"><td colspan="13" style="color:${x.color}">${esc(x.nombre)}</td></tr>` + x.items.map((i, ii) =>
    `<tr class="g${ii === x.items.length - 1 ? ' g-fin' : ''}"><td>${esc(i.nombre)}${i.nota ? `<small>${esc(i.nota)}</small>` : ''}</td>${MESES.map((_, k) => `<td class="${k + 1 === mesHoy ? 'cal-hoy' : ''}">${i.meses.includes(k + 1) ? `<span class="cal-on" title="${esc(i.nombre)} · ${MESES[k]} ${CAL.anio}" style="background:${x.color}"></span>` : ''}</td>`).join('')}</tr>`).join('')).join('');
  document.getElementById('cal-tabla').innerHTML = grupos.length ? `<thead><tr><th>Actividad</th>${th}</tr></thead><tbody>${filas}</tbody>` : '<tbody><tr><td class="vacio">No hay actividades con estos filtros.</td></tr></tbody>';
  const n = grupos.reduce((t, x) => t + x.items.length, 0);
  document.getElementById('cal-cuenta').textContent = `${n} actividad${n === 1 ? '' : 'es'}`;
}
async function iniciarCalendario() {
  const res = await fetch('data/talleres_calendario_2027.json', { cache: 'no-cache' }).catch(() => null);
  if (!res || !res.ok) { document.getElementById('tab-calendario').style.display = 'none'; return; }
  CAL = await res.json();
  document.getElementById('cal-caption').textContent = `Plan ${CAL.anio} de Skintech y Teoxane. Cada barra marca los meses en que se hace la actividad.`;
  opcionesSelect('cal-grupo', CAL.grupos.map(x => ({ valor: x.id, texto: x.nombre })), 'Todos los tipos');
  opcionesSelect('cal-mes', MESES.map((n, k) => ({ valor: k + 1, texto: n })), 'Todos los meses');
  ['cal-grupo', 'cal-mes'].forEach(id => { document.getElementById(id).onchange = pintarCalendario; });
  document.getElementById('cal-limpiar').onclick = () => { document.getElementById('cal-grupo').value = ''; document.getElementById('cal-mes').value = ''; pintarCalendario(); };
  document.getElementById('cal-pie').textContent = `Fuente: ${CAL.fuente}`;
  pintarCalendario();
}

function eventosFiltrados() {
  const filtro = document.getElementById('talleres-tipo').value;
  return EVENTOS.filter(e => filtro === 'todos' || e.tipo === filtro);
}

function render() {
  const events = eventosFiltrados();
  renderKPIs(events);
  renderChart(buildMonths(events));
  renderEventTable(events);
}

async function loadTalleres() {
  const [res, resConv] = await Promise.all([fetch('data/talleres.json', { cache: 'no-cache' }), fetch('data/talleres_conversion.json', { cache: 'no-cache' }).catch(() => null)]);
  const data = await res.json();
  const conv = resConv && resConv.ok ? await resConv.json() : null;
  EVENTOS = data.eventos.slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  CORTE = data.corte || (data.updated_at || '').slice(0, 10);
  document.getElementById('updated-at').textContent = 'Datos al ' + fmtDate(CORTE);
  document.getElementById('talleres-tipo').onchange = render;
  render();
  renderConversion(conv);
  CONV = conv;
  renderKPIs(eventosFiltrados());
  iniciarCuadritos();
  iniciarHojas();
  iniciarCalendario();
  document.getElementById('loading').style.display = 'none';
  document.getElementById('content').classList.add('loaded');
}

loadTalleres().catch(err => {
  console.error(err);
  document.getElementById('loading').textContent = 'No se pudieron cargar los datos de talleres.';
});
