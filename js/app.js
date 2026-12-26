import * as C from './calculos.js';
import { docNuevo, unir, validar, canon, GitHub, sincronizar, ErrorSync } from './sync.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta de débito', 'Tarjeta de crédito', 'Otro'];
const K = { datos: 'misfinanzas.datos', con: 'misfinanzas.conexion', uso: 'misfinanzas.uso' };
const ICO = {
  bien: '<path d="M5 13l4 4L19 7"/>', atento: '<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>',
  alerta: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16h.01"/>', info: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICO[n]}</svg>`;

// ---------- Datos locales ----------
const leer = k => { const s = localStorage.getItem(k); return s === null ? null : JSON.parse(s); };
let doc, danado = false;
try { doc = leer(K.datos); doc = doc ? validar(doc) : docNuevo(); }
catch {
  // Se aparta la copia dañada en vez de sobrescribirla.
  try { localStorage.setItem(K.datos + '.danado', localStorage.getItem(K.datos)); } catch {}
  doc = docNuevo(); danado = true;
}
let con = null; try { con = leer(K.con); } catch {}
let uso = {}; try { uso = leer(K.uso) || {}; } catch {}

function guardarLocal(nuevo) {
  localStorage.setItem(K.datos, JSON.stringify(nuevo)); // si falla, no se cambia nada en memoria
  doc = nuevo;
}
// Otra pestaña abierta en el mismo equipo también guarda: se une antes de escribir.
const fresco = () => { try { const d = leer(K.datos); return d ? unir(doc, d) : doc; } catch { return doc; } };

function cambiar(tabla, regs) {
  const base = fresco(), nuevo = { ...base, [tabla]: { ...base[tabla] } };
  for (const r of regs) nuevo[tabla][r.id] = { ...r, t: Math.max(Date.now(), (base[tabla][r.id]?.t || 0) + 1) };
  try { guardarLocal(nuevo); }
  catch { avisar('No se pudo guardar: el almacenamiento de este dispositivo está lleno o bloqueado.'); return false; }
  pintar(); programar(1500);
  return true;
}

const movs = () => Object.values(doc.movs).filter(m => !m.del);
const cats = () => Object.values(doc.cats).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
const cat = id => doc.cats[id]?.nombre || 'Sin categoría';
const inicial = () => doc.ajustes.saldo?.valor || 0;
const orden = (a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.t - a.t;
const nuevoId = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(36)).join('');

// ---------- Sincronización ----------
let enCurso = null, otraVez = false, reloj, sync = { tipo: con ? 'espera' : 'local', msg: '' };
const ESTADOS = { local: ['Solo en este dispositivo', ''], espera: ['Por subir', ''], subiendo: ['Sincronizando', ''], ok: ['Al día', 'ok'], red: ['Sin conexión', 'mal'] };
function ponerEstado(tipo, msg = '') {
  sync = { tipo, msg };
  const [t, c] = ESTADOS[tipo] || ['Revisar conexión', 'mal'], b = $('#estado');
  b.textContent = t; b.className = c; b.title = msg;
  const p = $('#syncMsg'); if (p) p.textContent = msg || t;
}
function programar(ms) {
  if (!con) return;
  ponerEstado('espera'); clearTimeout(reloj); reloj = setTimeout(sincro, ms);
}
function sincro() {
  if (!con) return Promise.resolve();
  if (enCurso) { otraVez = true; return enCurso; }
  clearTimeout(reloj); ponerEstado('subiendo');
  enCurso = sincronizar(new GitHub(con), fresco, d => { guardarLocal(d); pintar(true); })
    .then(() => ponerEstado('ok'), e => {
      ponerEstado(e instanceof ErrorSync ? e.tipo : 'fallo', e instanceof ErrorSync ? e.message : 'No se pudieron guardar los datos en este dispositivo.');
    })
    .finally(() => { enCurso = null; if (otraVez) { otraVez = false; if (con) programar(500); } });
  return enCurso;
}
addEventListener('online', sincro);
document.addEventListener('visibilitychange', sincro); // al volver trae lo nuevo; al salir sube lo pendiente
setInterval(() => { if (!document.hidden) sincro(); }, 60000);
addEventListener('storage', e => { if (e.key === K.datos) { doc = fresco(); pintar(true); } });

// ---------- Estado de pantalla ----------
const VISTAS = { inicio: 'Inicio', movimientos: 'Movimientos', presupuesto: 'Presupuesto', reportes: 'Reportes', ajustes: 'Ajustes' };
const mesHoy = () => C.mesDe(C.hoy());
const ui = { mes: mesHoy(), selGraf: null, q: '', tipo: '', cat: '', todo: false, tope: 150, rep: 'mes', desde: '', hasta: '' };
const vista = () => VISTAS[location.hash.slice(1)] ? location.hash.slice(1) : 'inicio';
let pendiente = false;

const navMes = () => `<div class="mes no-imp"><button type="button" class="icono" data-a="mes" data-n="-1" aria-label="Mes anterior"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
  <b>${esc(C.nombreMes(ui.mes))}</b><button type="button" class="icono" data-a="mes" data-n="1" aria-label="Mes siguiente"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>`;

const filaMov = m => `<button type="button" class="mov ${m.tipo}" data-a="editar" data-id="${esc(m.id)}"><span><b>${esc(m.nota || cat(m.cat))}</b>
  <small>${esc([m.nota && cat(m.cat), m.metodo].filter(Boolean).join(' · '))}</small></span><b class="num">${m.tipo === 'ingreso' ? '+' : '−'}${C.dinero(m.monto)}</b></button>`;

function porDias(l) {
  const f = new Intl.DateTimeFormat('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  let d = '', h = '';
  for (const m of l) { if (m.fecha !== d) { d = m.fecha; h += `<p class="dia"><span class="may">${d === C.hoy() ? 'Hoy' : esc(f.format(C.fechaLocal(d)))}</span></p>`; } h += filaMov(m); }
  return h;
}
const barras = (l, color) => `<ul class="barras">${l.map(g => `<li><div class="fila"><span>${esc(cat(g.cat))}</span><b class="num">${C.dinero(g.monto)}</b></div>
  <div class="riel" style="--c:var(--${color})"><i style="width:${g.parte / l[0].parte * 100}%"></i></div></li>`).join('')}</ul>`;

// ---------- Vistas ----------
const V = {
  inicio() {
    const todos = movs(), dia = C.hoy(), actual = ui.mes === mesHoy();
    const del = todos.filter(m => C.mesDe(m.fecha) === ui.mes), t = C.totales(del);
    const saldo = C.saldoHasta(todos, inicial(), actual ? dia : C.finDeMes(ui.mes));
    const norte = C.orientacion({ movs: todos, cats: cats(), inicial: inicial(), mes: ui.mes, dia });
    const g = C.porCategoria(del, 'gasto');
    return `<section class="portada">${navMes()}<div><div><p class="queda">${t.balance < 0 ? 'Te pasaste este mes' : actual ? 'Te queda este mes' : 'Balance del mes'}</p>
      <p class="gran">${C.dinero(t.balance)}</p></div>
      <dl class="trio"><div><dt><i class="pto" style="--c:#6aabf1"></i>Ingresos</dt><dd>${C.dinero(t.ingresos)}</dd></div>
      <div><dt><i class="pto" style="--c:#f47230"></i>Gastos</dt><dd>${C.dinero(t.gastos)}</dd></div>
      <div><dt>${actual ? 'Saldo actual' : 'Saldo al cierre'}</dt><dd>${C.dinero(saldo)}</dd></div></dl></div></section>
    <div class="cont par">
    ${!con ? `<section class="bl ancho fila"><p>Tus datos están solo en este dispositivo.</p><a href="#ajustes">Conectar GitHub</a></section>` : ''}
    ${!todos.length ? `<section class="bl vacio ancho"><h2>Empieza con lo que gastaste hoy</h2><p class="tenue">Anota también tu próximo ingreso y aquí verás cuánto te queda.</p><button class="pri" type="button" data-a="nuevo">Registrar movimiento</button>
      ${inicial() ? '' : '<a href="#ajustes">Indicar cuánto dinero tengo ahora</a>'}</section>` : `
    ${norte.length ? `<section class="bl"><h2>Tu norte</h2><ul class="norte">${norte.map(o => `<li><span class="${o.estado}">${ico(o.estado)}</span><span>${esc(o.texto)}</span></li>`).join('')}</ul></section>` : ''}
    <section class="bl"><h2>Ingresos y gastos por mes</h2><div id="leyenda"></div><svg id="graf" role="img" aria-label="Ingresos y gastos de los últimos meses. El detalle en tabla está en Reportes."></svg></section>
    ${g.length ? `<section class="bl"><div class="fila"><h2>En qué se va tu dinero</h2><a href="#reportes">Ver reporte</a></div>${barras(g.slice(0, 6), 'gas')}</section>` : ''}
    ${del.length ? `<section class="bl"><div class="fila"><h2>Últimos movimientos</h2><a href="#movimientos">Ver todos</a></div><div>${porDias([...del].sort(orden).slice(0, 6))}</div></section>`
      : '<section class="bl"><p class="tenue">No hay movimientos en este mes.</p></section>'}`}</div>`;
  },

  movimientos: () => `<section class="portada">${navMes()}</section><div class="cont"><section class="bl pila">
    <label for="fQ">Buscar<input id="fQ" type="search" value="${esc(ui.q)}" placeholder="Descripción, categoría o monto" autocomplete="off"></label>
    <div class="dos"><label for="fTipo">Tipo<select id="fTipo"><option value="">Todos</option><option value="gasto"${ui.tipo === 'gasto' ? ' selected' : ''}>Gastos</option><option value="ingreso"${ui.tipo === 'ingreso' ? ' selected' : ''}>Ingresos</option></select></label>
    <label for="fCat">Categoría<select id="fCat"><option value="">Todas</option>${cats().map(c => `<option value="${esc(c.id)}"${ui.cat === c.id ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
    <label for="fTodo">Mostrar<select id="fTodo"><option value="">Este mes</option><option value="1"${ui.todo ? ' selected' : ''}>Todo</option></select></label></div></section>
    <section class="bl" id="lista">${lista()}</section></div>`,

  presupuesto() {
    const g = new Map(C.porCategoria(movs().filter(m => C.mesDe(m.fecha) === ui.mes), 'gasto').map(x => [x.cat, x.monto]));
    const l = cats().filter(c => c.tipo === 'gasto' && !c.arch), con = l.filter(c => c.limite);
    const lim = con.reduce((a, c) => a + c.limite, 0), usado = con.reduce((a, c) => a + (g.get(c.id) || 0), 0);
    return `<section class="portada">${navMes()}${lim ? `<div><div><p class="queda">${usado > lim ? 'Te pasaste de tus límites por' : 'Disponible dentro de tus límites'}</p><p class="gran">${C.dinero(Math.abs(lim - usado))}</p></div>
      <dl class="trio"><div><dt>Límite total</dt><dd>${C.dinero(lim)}</dd></div><div><dt>Gastado</dt><dd>${C.dinero(usado)}</dd></div></dl></div>` : ''}</section>
    <div class="cont"><section class="bl"><h2>Límite mensual por categoría</h2><p class="tenue">Se aplica a todos los meses. Déjalo vacío si no quieres límite.</p>
    <ul class="barras">${l.map(c => {
      const u = g.get(c.id) || 0, p = c.limite ? u / c.limite : 0, e = p > 1 ? 'alerta' : p >= .8 ? 'atento' : 'bien';
      return `<li><div class="fila"><label for="L${esc(c.id)}" style="flex:1;font-size:16px;color:var(--tinta)">${esc(c.nombre)}</label>
        <input id="L${esc(c.id)}" data-lim="${esc(c.id)}" inputmode="decimal" autocomplete="off" placeholder="Sin límite" style="width:128px;margin:0" value="${c.limite ? C.montoEditable(c.limite) : ''}"></div>
        ${c.limite ? `<div class="riel" style="--c:var(--${{ bien: 'acento', atento: 'ojo', alerta: 'mal' }[e]})"><i style="width:${Math.min(100, p * 100)}%"></i></div>
        <p class="est fila tenue"><span>${C.dinero(u)} gastado</span><span class="${e} fila" style="gap:5px">${ico(e)}${p > 1 ? 'Superado por ' + C.dinero(u - c.limite) : 'Quedan ' + C.dinero(c.limite - u)}</span></p>`
        : u ? `<p class="tenue">${C.dinero(u)} gastado</p>` : ''}</li>`;
    }).join('')}</ul></section></div>`;
  },

  reportes() {
    const [d, h] = rango(), [ad, ah] = C.periodoAnterior(d, h);
    const l = C.entre(movs(), d, h), t = C.totales(l), prev = C.entre(movs(), ad, ah), p = C.totales(prev);
    const f = x => C.fechaLocal(x).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', year: 'numeric' });
    const cambio = (a, b, sube) => { if (!prev.length) return ''; const x = a - b; return `<span class="${!x ? 'tenue' : (x > 0) === sube ? 'bien' : 'alerta'}" style="font-size:14px">${x ? (x > 0 ? '▲ ' : '▼ ') + C.dinero(Math.abs(x)) : 'Sin cambio'}</span>`; };
    const tabla = tipo => { const g = C.porCategoria(l, tipo), a = new Map(C.porCategoria(prev, tipo).map(x => [x.cat, x.monto]));
      return g.length ? `<div class="scroll"><table><thead><tr><th>Categoría</th><th>Monto</th><th>Parte</th><th>Antes</th></tr></thead><tbody>${g.map(x => `<tr><td>${esc(cat(x.cat))}</td><td>${C.dinero(x.monto)}</td><td>${Math.round(x.parte * 100)} %</td><td>${C.dinero(a.get(x.cat) || 0)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="tenue">Nada registrado en este periodo.</p>'; };
    const meses = []; for (let m = C.mesDe(d); m <= C.mesDe(h) && meses.length < 60; m = C.sumarMes(m, 1)) meses.push({ mes: m, ...C.totales(l.filter(x => C.mesDe(x.fecha) === m)) });
    const op = { mes: 'Este mes', ant: 'Mes pasado', tri: 'Últimos 3 meses', anio: 'Este año', anioant: 'Año pasado', otro: 'Elegir fechas' };
    return `<section class="portada no-imp" style="padding-bottom:6px"></section><div class="cont par"><section class="bl pila ancho no-imp">
      <label for="rP">Periodo<select id="rP">${Object.entries(op).map(([k, v]) => `<option value="${k}"${ui.rep === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      ${ui.rep === 'otro' ? `<div class="dos"><label for="rD">Desde<input type="date" id="rD" value="${d}"></label><label for="rH">Hasta<input type="date" id="rH" value="${h}"></label></div>` : ''}
      <div class="acc"><button class="sec" type="button" data-a="csv">Exportar a Excel (CSV)</button><button class="sec" type="button" data-a="imprimir">Imprimir o guardar PDF</button></div></section>
    <section class="bl ancho"><h2><span class="solo-imp">Reporte de finanzas</span>${f(d)} al ${f(h)}</h2>
      <dl class="cifras"><div><dt>Ingresos</dt><dd><b>${C.dinero(t.ingresos)}</b>${cambio(t.ingresos, p.ingresos, true)}</dd></div>
      <div><dt>Gastos</dt><dd><b>${C.dinero(t.gastos)}</b>${cambio(t.gastos, p.gastos, false)}</dd></div>
      <div><dt>Balance</dt><dd><b>${C.dinero(t.balance)}</b>${cambio(t.balance, p.balance, true)}</dd></div>
      <div><dt>Saldo al ${f(h)}</dt><dd><b>${C.dinero(C.saldoHasta(movs(), inicial(), h))}</b></dd></div></dl>
      <p class="tenue" style="margin-top:12px">${prev.length ? `Comparado con ${f(ad)} al ${f(ah)}.` : 'No hay datos del periodo anterior para comparar.'}</p></section>
    <section class="bl"><h2>Gastos por categoría</h2>${tabla('gasto')}</section><section class="bl"><h2>Ingresos por categoría</h2>${tabla('ingreso')}</section>
    <section class="bl ancho"><h2>Balance por mes</h2><div class="scroll"><table><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Balance</th></tr></thead>
      <tbody>${meses.map(m => `<tr><td>${C.mesCorto(m.mes)} ${m.mes.slice(0, 4)}</td><td>${C.dinero(m.ingresos)}</td><td>${C.dinero(m.gastos)}</td><td>${C.dinero(m.balance)}</td></tr>`).join('')}</tbody>
      ${meses.length > 1 ? `<tfoot><tr><td>Total</td><td>${C.dinero(t.ingresos)}</td><td>${C.dinero(t.gastos)}</td><td>${C.dinero(t.balance)}</td></tr></tfoot>` : ''}</table></div></section></div>`;
  },

  ajustes() {
    const dueno = con?.dueno || (location.hostname.endsWith('.github.io') ? location.hostname.slice(0, -10) : '');
    const li = c => `<li class="fila" style="border-bottom:1px solid var(--linea)"><span${c.arch ? ' class="tenue"' : ''}>${esc(c.nombre)}${c.arch ? ' (oculta)' : ''}</span><span class="acc" style="flex:none;gap:0"><button type="button" class="pel" style="color:var(--acento)" data-a="renombrar" data-id="${esc(c.id)}">Renombrar</button><button type="button" class="pel" style="color:var(--tenue)" data-a="ocultar" data-id="${esc(c.id)}">${c.arch ? 'Mostrar' : 'Ocultar'}</button></span></li>`;
    return `<div class="cont par"><section class="bl pila"><h2>Sincronizar iPhone y PC</h2>
    ${con ? `<p>Conectado a <b>${esc(con.dueno)}/${esc(con.repo)}</b></p><p class="tenue" id="syncMsg">${esc(sync.msg || ESTADOS[sync.tipo]?.[0] || '')}</p>
      <div class="acc"><button class="pri" type="button" data-a="sync">Sincronizar ahora</button><button class="pel" type="button" data-a="desconectar">Desconectar</button></div>`
    : `<p class="tenue">Conecta cada dispositivo una sola vez con el mismo repositorio.</p>
      <ol><li>Crea en GitHub un repositorio <b>privado</b> llamado <b>finanzas-datos</b>: <a href="https://github.com/new?name=finanzas-datos&visibility=private" target="_blank" rel="noopener">crear repositorio</a>.</li>
      <li><a href="https://github.com/settings/personal-access-tokens/new?name=Mis%20finanzas&contents=write" target="_blank" rel="noopener">Genera una clave</a>. En «Repository access» elige solo ese repositorio y en «Permissions» agrega «Contents» con «Read and write».</li>
      <li>Copia la clave y pégala aquí. No la compartas con nadie.</li></ol>
      <form id="fCon" class="pila"><div class="dos"><label for="cD">Usuario de GitHub<input id="cD" value="${esc(dueno)}" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"></label>
      <label for="cR">Repositorio privado<input id="cR" value="finanzas-datos" autocapitalize="none" autocorrect="off" spellcheck="false"></label></div>
      <label for="cC">Clave<input id="cC" type="password" autocomplete="off" placeholder="github_pat_…"></label><p class="error" id="cE" role="alert"></p><button class="pri" id="cB">Conectar</button></form>`}</section>
    <section class="bl pila"><h2>Dinero con el que empiezas</h2><p class="tenue">Lo que tenías, en efectivo y en el banco, antes del primer movimiento que registres.</p>
      <form id="fSaldo" class="pila"><label for="sI">Monto en dólares<input id="sI" inputmode="decimal" autocomplete="off" value="${doc.ajustes.saldo ? C.montoEditable(inicial()) : ''}" placeholder="0,00"></label><p class="error" id="sE" role="alert"></p><button class="pri">Guardar</button></form></section>
    <section class="bl pila ancho"><h2>Categorías</h2><form id="fCatN" class="pila"><div class="dos"><label for="nN">Nueva categoría<input id="nN" maxlength="40" autocomplete="off"></label>
      <label for="nT">Tipo<select id="nT"><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option></select></label></div><p class="error" id="nE" role="alert"></p><button class="sec">Agregar</button></form>
      <div class="dos" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px"><div><h3 class="tenue">Gastos</h3><ul class="barras" style="gap:0">${cats().filter(c => c.tipo === 'gasto').map(li).join('')}</ul></div>
      <div><h3 class="tenue">Ingresos</h3><ul class="barras" style="gap:0">${cats().filter(c => c.tipo === 'ingreso').map(li).join('')}</ul></div></div></section>
    <section class="bl pila ancho"><h2>Copia de respaldo</h2><p class="tenue">Descarga todo en un archivo, o recupera uno anterior.</p>
      <div class="acc"><button class="sec" type="button" data-a="respaldo">Descargar respaldo</button><button class="sec" type="button" data-a="elegir">Recuperar respaldo</button></div>
      <input type="file" id="archivo" accept=".json,application/json" hidden></section></div>`;
  },
};

const sinTilde = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function lista() {
  const q = sinTilde(ui.q.trim());
  const l = movs().filter(m => (ui.todo || C.mesDe(m.fecha) === ui.mes) && (!ui.tipo || m.tipo === ui.tipo) && (!ui.cat || m.cat === ui.cat)
    && (!q || sinTilde(`${m.nota} ${cat(m.cat)} ${m.metodo} ${C.montoEditable(m.monto)} ${C.dinero(m.monto)}`).includes(q))).sort(orden);
  if (!l.length) return '<div class="vacio"><p class="tenue">No hay movimientos que mostrar.</p><button class="pri" type="button" data-a="nuevo">Registrar movimiento</button></div>';
  const t = C.totales(l);
  return `<p class="tenue">${l.length} ${l.length === 1 ? 'movimiento' : 'movimientos'}. Ingresos ${C.dinero(t.ingresos)}, gastos ${C.dinero(t.gastos)}.</p><div>${porDias(l.slice(0, ui.tope))}</div>
    ${l.length > ui.tope ? '<button class="sec" type="button" data-a="mas">Mostrar más</button>' : ''}`;
}

function rango() {
  const m = mesHoy(), a = m.slice(0, 4), de = (x, y) => [x + '-01', C.finDeMes(y)];
  switch (ui.rep) {
    case 'ant': return de(C.sumarMes(m, -1), C.sumarMes(m, -1));
    case 'tri': return de(C.sumarMes(m, -2), m);
    case 'anio': return de(a + '-01', a + '-12');
    case 'anioant': return de(a - 1 + '-01', a - 1 + '-12');
    case 'otro': return ui.desde <= ui.hasta ? [ui.desde, ui.hasta] : [ui.hasta, ui.desde];
    default: return de(m, m);
  }
}

// ---------- Gráfico ----------
function grafico() {
  const s = $('#graf'); if (!s) return;
  const W = s.clientWidth, H = 190, izq = 46, base = H - 24, n = W > 460 ? 12 : 6;
  const d = C.serieMensual(movs(), ui.mes, n), sel = d.find(x => x.mes === ui.selGraf) || d[n - 1];
  const max = Math.max(...d.flatMap(x => [x.ingresos, x.gastos]), 100) / 100, e = 10 ** Math.floor(Math.log10(max));
  const tope = [1, 2, 2.5, 5, 10].map(k => k * e).find(k => k >= max) || max;
  const y = v => base - v / tope * (base - 14), paso = (W - izq) / n, w = Math.min(16, (paso - 10) / 2);
  const eje = v => v.toLocaleString('es-EC', v >= 10000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 1 });
  const bar = (x, v, c) => { const h = base - y(v / 100), r = Math.min(4, h); return v ? `<path fill="var(--${c})" d="M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : ''; };
  s.innerHTML = [0, tope / 2, tope].map(v => `<line x1="${izq}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${izq - 7}" y="${y(v) + 4}" text-anchor="end">${eje(v)}</text>`).join('')
    + d.map((x, i) => { const cx = izq + paso * (i + .5);
      return `${x === sel ? `<rect class="sel" x="${cx - paso / 2 + 1}" y="6" width="${paso - 2}" height="${H - 6}" rx="8"/>` : ''}${bar(cx - w - 1, x.ingresos, 'ing')}${bar(cx + 1, x.gastos, 'gas')}
      <text x="${cx}" y="${H - 7}" text-anchor="middle">${esc(C.mesCorto(x.mes))}</text><rect class="z" data-mes="${x.mes}" x="${cx - paso / 2}" y="0" width="${paso}" height="${H}"/>`; }).join('');
  $('#leyenda').innerHTML = `<p class="tenue may">${esc(C.nombreMes(sel.mes))}</p><div class="ley"><span><i class="pto" style="--c:var(--ing)"></i>Ingresos <b class="num">${C.dinero(sel.ingresos)}</b></span><span><i class="pto" style="--c:var(--gas)"></i>Gastos <b class="num">${C.dinero(sel.gastos)}</b></span></div>`;
}
const elegirMes = e => { const m = e.target.dataset?.mes; if (m && m !== ui.selGraf) { ui.selGraf = m; grafico(); } };
$('#main').addEventListener('pointerover', elegirMes);
let ancho = innerWidth;
addEventListener('resize', () => { if (innerWidth !== ancho) { ancho = innerWidth; grafico(); } });

// ---------- Pintado ----------
// Los datos que llegan de otro dispositivo no deben borrar lo que se está escribiendo.
const escribiendo = () => $('#main').contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
const conTexto = () => ['#cC', '#nN'].some(s => $(s)?.value);
function pintar(deFondo = false) {
  if (deFondo && (escribiendo() || conTexto())) { pendiente = true; return; }
  pendiente = false;
  const v = vista(), foco = document.activeElement?.id;
  $('#titulo').textContent = VISTAS[v];
  for (const a of document.querySelectorAll('#nav a')) a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  $('#main').innerHTML = V[v]();
  if (foco && $('#main').querySelector('#' + CSS.escape(foco))) document.getElementById(foco).focus({ preventScroll: true });
  grafico();
}
$('#main').addEventListener('focusout', () => setTimeout(() => { if (pendiente) pintar(true); }, 150));
addEventListener('hashchange', () => { ui.tope = 150; pintar(); scrollTo(0, 0); });

let relojAviso;
function avisar(texto, deshacer) {
  const a = $('#aviso'); a.hidden = false; a.firstElementChild.textContent = texto;
  const b = a.lastElementChild; b.hidden = !deshacer; b.onclick = () => { a.hidden = true; deshacer(); };
  clearTimeout(relojAviso); relojAviso = setTimeout(() => { a.hidden = true; }, 6000);
}
function confirmar(titulo, texto, si) {
  $('#confT').textContent = titulo; $('#confP').textContent = texto; $('#confSi').textContent = si;
  const d = $('#conf'); d.returnValue = ''; d.showModal();
  return new Promise(ok => { $('#confSi').onclick = () => d.close('si'); $('#confNo').onclick = () => d.close(''); d.onclose = () => ok(d.returnValue === 'si'); });
}

// ---------- Formulario de movimiento ----------
let editando = null;
$('#iMetodo').innerHTML = METODOS.map(m => `<option>${m}</option>`).join('');
const tipoSel = () => $('#tIngreso').checked ? 'ingreso' : 'gasto';
function chips(sel) {
  const t = tipoSel();
  $('#chips').innerHTML = cats().filter(c => c.tipo === t && (!c.arch || c.id === sel)).map(c => `<label><input type="radio" name="cat" value="${esc(c.id)}"${c.id === sel ? ' checked' : ''}><span>${esc(c.nombre)}</span></label>`).join('');
}
function abrir(m = null, copia = false) {
  editando = m && !copia ? m.id : null;
  const tipo = m?.tipo || 'gasto';
  $(tipo === 'ingreso' ? '#tIngreso' : '#tGasto').checked = true;
  $('#iMonto').value = m ? C.montoEditable(m.monto) : ''; $('#iNota').value = m?.nota || '';
  $('#iFecha').value = editando ? m.fecha : C.hoy();
  $('#iMetodo').value = METODOS.includes(m?.metodo) ? m.metodo : METODOS.includes(uso.metodo) ? uso.metodo : METODOS[0];
  chips(m?.cat); $('#err').textContent = ''; leeMonto();
  $('#dlgT').textContent = editando ? 'Editar movimiento' : 'Registrar';
  $('#bOtro').hidden = !!editando; $('#bRepetir').hidden = $('#bBorrar').hidden = !editando;
  if (!$('#dlg').open) $('#dlg').showModal();
  $('#dlg').scrollTop = 0;
  if (!editando) $('#iMonto').focus();
}
function leeMonto() {
  const v = $('#iMonto').value.trim(), c = C.parseMonto(v);
  $('#lee').textContent = !v ? '' : c === null ? 'Escríbelo así: 12,50' : C.dinero(c);
}
function guardarMov() {
  const monto = C.parseMonto($('#iMonto').value), c = $('#chips input:checked')?.value, fecha = $('#iFecha').value;
  const error = (t, s) => { $('#err').textContent = t; $(s)?.focus(); return false; };
  if (!monto || monto < 0) return error('Escribe un monto mayor que cero, por ejemplo 12,50.', '#iMonto');
  if (!c) return error('Elige una categoría.', '#chips input');
  if (!C.fechaValida(fecha)) return error('Elige una fecha válida.', '#iFecha');
  const metodo = $('#iMetodo').value;
  if (!cambiar('movs', [{ id: editando || nuevoId(), tipo: tipoSel(), monto, cat: c, fecha, metodo, nota: $('#iNota').value.trim() }])) return error('No se pudo guardar en este dispositivo.');
  uso.metodo = metodo; try { localStorage.setItem(K.uso, JSON.stringify(uso)); } catch {}
  return true;
}
$('#fMov').addEventListener('submit', e => { e.preventDefault(); if (guardarMov()) { $('#dlg').close(); avisar('Movimiento guardado.'); } });
$('#iMonto').addEventListener('input', leeMonto);
for (const s of ['#tGasto', '#tIngreso']) $(s).addEventListener('change', () => chips());

// ---------- Archivos ----------
async function entregar(nombre, contenido, tipo) {
  const archivo = new File([contenido], nombre, { type: tipo });
  // En el iPhone la hoja de compartir permite guardarlo en Archivos o enviarlo.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(archivo); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function recuperar(archivo) {
  let r; try { r = validar(JSON.parse(await archivo.text())); } catch (e) { avisar(e instanceof SyntaxError ? 'Ese archivo no es un respaldo de esta app.' : e.message); return; }
  const n = Object.values(r.movs).filter(m => !m.del).length;
  if (!await confirmar('Recuperar respaldo', `Tus ${movs().length} movimientos actuales se reemplazarán por los ${n} del archivo, en todos tus dispositivos.`, 'Reemplazar')) return;
  const antes = doc;
  // Todo recibe hora nueva para que el respaldo gane también en el otro dispositivo.
  const aplicar = destino => {
    const base = fresco(), t = Date.now(), x = { v: 1, movs: {}, cats: { ...base.cats }, ajustes: { ...base.ajustes } };
    const sello = (tabla, id) => Math.max(t, (base[tabla][id]?.t || 0) + 1);
    for (const id in base.movs) x.movs[id] = { id, del: 1, t: sello('movs', id) };
    for (const tabla of ['movs', 'cats', 'ajustes']) for (const id in destino[tabla]) x[tabla][id] = { ...destino[tabla][id], t: sello(tabla, id) };
    try { guardarLocal(x); } catch { avisar('No se pudo guardar en este dispositivo.'); return; }
    pintar(); programar(1500);
  };
  aplicar(r); avisar('Respaldo recuperado.', () => aplicar(antes));
}

// ---------- Acciones ----------
const A = {
  nuevo: () => abrir(), cerrar: () => $('#dlg').close(), editar: b => { const m = doc.movs[b.dataset.id]; if (m && !m.del) abrir(m); },
  otro: () => { if (guardarMov()) { avisar('Movimiento guardado.'); const t = tipoSel(), f = $('#iFecha').value; abrir(); $(t === 'ingreso' ? '#tIngreso' : '#tGasto').checked = true; chips(); $('#iFecha').value = f; } },
  repetir: () => { const m = doc.movs[editando]; if (m && !m.del) abrir(m, true); },
  borrar: () => { const m = doc.movs[editando]; $('#dlg').close(); if (m && !m.del && cambiar('movs', [{ id: m.id, del: 1 }])) avisar('Movimiento borrado.', () => cambiar('movs', [m])); },
  mes: b => { ui.mes = C.sumarMes(ui.mes, Number(b.dataset.n)); ui.selGraf = null; ui.todo = false; ui.tope = 150; pintar(); },
  mas: () => { ui.tope += 300; $('#lista').innerHTML = lista(); },
  sync: () => { if (!con) location.hash = 'ajustes'; else { if (!['ok', 'espera', 'subiendo'].includes(sync.tipo) && vista() !== 'ajustes') location.hash = 'ajustes'; sincro(); } },
  csv: () => { const [d, h] = rango(); return entregar(`finanzas-${d}-a-${h}.csv`, C.csv(C.entre(movs(), d, h), cats()), 'text/csv'); },
  imprimir: () => print(),
  respaldo: () => entregar(`respaldo-finanzas-${C.hoy()}.json`, JSON.stringify(doc), 'application/json'),
  elegir: () => $('#archivo').click(),
  ocultar: b => { const c = doc.cats[b.dataset.id], { arch, ...r } = c; cambiar('cats', [arch ? r : { ...c, arch: 1 }]); },
  renombrar: b => {
    const c = doc.cats[b.dataset.id], f = document.createElement('form'); f.className = 'fila'; f.style.flex = 1;
    f.innerHTML = `<input id="ren" aria-label="Nuevo nombre" maxlength="40" value="${esc(c.nombre)}" style="margin:4px 0"><button class="pri">Guardar</button>`;
    f.onsubmit = e => { e.preventDefault(); const n = f.querySelector('input').value.trim(); if (n) cambiar('cats', [{ ...doc.cats[c.id], nombre: n }]); };
    b.closest('li').replaceChildren(f); f.querySelector('input').focus();
  },
  desconectar: async () => {
    if (!await confirmar('Desconectar este dispositivo', 'Se quitará la clave de este dispositivo. Tus datos seguirán aquí y en GitHub, pero dejarán de sincronizarse.', 'Desconectar')) return;
    con = null; localStorage.removeItem(K.con); clearTimeout(reloj); ponerEstado('local'); pintar();
  },
};
document.addEventListener('click', e => { elegirMes(e); const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b); });

document.addEventListener('submit', async e => {
  const id = e.target.id; if (!['fCon', 'fSaldo', 'fCatN'].includes(id)) return;
  e.preventDefault();
  if (id === 'fSaldo') {
    const t = $('#sI').value.trim(), v = t ? C.parseMonto(t) : 0;
    if (v === null) $('#sE').textContent = 'Escríbelo así: 1.250,00'; else if (cambiar('ajustes', [{ id: 'saldo', valor: v }])) avisar('Saldo guardado.');
  } else if (id === 'fCatN') {
    const nombre = $('#nN').value.trim(), tipo = $('#nT').value;
    if (!nombre) { $('#nE').textContent = 'Escribe un nombre.'; return; }
    if (cats().some(c => c.tipo === tipo && sinTilde(c.nombre) === sinTilde(nombre))) { $('#nE').textContent = 'Ya existe una categoría con ese nombre.'; return; }
    if (cambiar('cats', [{ id: nuevoId(), tipo, nombre, limite: 0 }])) avisar('Categoría agregada.');
  } else {
    const x = { dueno: $('#cD').value.trim(), repo: $('#cR').value.trim(), clave: $('#cC').value.trim() }, er = $('#cE'), b = $('#cB');
    if (!x.dueno || !x.repo || !x.clave) { er.textContent = 'Completa los tres campos.'; return; }
    er.textContent = ''; b.disabled = true; b.textContent = 'Conectando…';
    try {
      const gh = new GitHub(x); await gh.comprobar();
      await sincronizar(gh, fresco, guardarLocal); // comprueba también el permiso de escritura
      localStorage.setItem(K.con, JSON.stringify(x)); con = x; document.activeElement?.blur();
      ponerEstado('ok'); pintar(); avisar('Conectado. Tus datos ya se sincronizan.');
    } catch (y) { er.textContent = y instanceof ErrorSync ? y.message : 'No se pudo conectar. Revisa los datos.'; b.disabled = false; b.textContent = 'Conectar'; }
  }
});
$('#main').addEventListener('input', e => { if (e.target.id === 'fQ') { ui.q = e.target.value; ui.tope = 150; $('#lista').innerHTML = lista(); } });
$('#main').addEventListener('change', e => {
  const x = e.target, f = { fTipo: 'tipo', fCat: 'cat' }[x.id];
  if (f) { ui[f] = x.value; $('#lista').innerHTML = lista(); }
  else if (x.id === 'fTodo') { ui.todo = !!x.value; $('#lista').innerHTML = lista(); }
  else if (x.id === 'rP') { if (x.value === 'otro') [ui.desde, ui.hasta] = rango(); ui.rep = x.value; pintar(); }
  else if (x.id === 'rD' || x.id === 'rH') { if (C.fechaValida(x.value)) { ui[x.id === 'rD' ? 'desde' : 'hasta'] = x.value; pintar(); } }
  else if (x.id === 'archivo' && x.files[0]) { recuperar(x.files[0]); x.value = ''; }
  else if (x.dataset.lim) {
    const c = doc.cats[x.dataset.lim], v = x.value.trim() ? C.parseMonto(x.value) : 0;
    if (v === null || v < 0) { avisar('Ese límite no es válido. Escríbelo así: 150,00'); x.value = c.limite ? C.montoEditable(c.limite) : ''; }
    else cambiar('cats', [{ ...c, limite: v }]);
  }
});

// ---------- Arranque ----------
pintar(); ponerEstado(sync.tipo); sincro();
if (danado) avisar('Los datos de este dispositivo estaban dañados. Se guardó una copia aparte.');
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
