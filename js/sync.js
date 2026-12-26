// Datos y sincronización con un repositorio privado de GitHub.
// Documento: { v, movs: {id: reg}, cats: {id: reg}, ajustes: {id: reg} }.
// Cada registro lleva `t` (cuándo cambió). Al unir dos dispositivos gana, registro por registro, el más reciente.
// Un movimiento borrado queda como { id, t, del: 1 } para que otro dispositivo no lo reviva.

import { fechaValida } from './calculos.js';

const TABLAS = ['movs', 'cats', 'ajustes'];
const ARCHIVO = 'datos.json';
const API = 'https://api.github.com';

const INICIALES = [
  ['gasto', 'Comida'], ['gasto', 'Vivienda'], ['gasto', 'Transporte'], ['gasto', 'Servicios básicos'],
  ['gasto', 'Internet y teléfono'], ['gasto', 'Salud'], ['gasto', 'Educación'], ['gasto', 'Deudas y préstamos'],
  ['gasto', 'Ropa'], ['gasto', 'Ocio'], ['gasto', 'Familia'], ['gasto', 'Otros gastos'],
  ['ingreso', 'Sueldo'], ['ingreso', 'Trabajos extra'], ['ingreso', 'Ventas'], ['ingreso', 'Otros ingresos'],
];

export function docNuevo() {
  const cats = {};
  // Ids fijos y t=1: dos dispositivos nuevos no duplican categorías y cualquier edición real gana.
  INICIALES.forEach(([tipo, nombre], i) => { const id = 'c' + i; cats[id] = { id, t: 1, tipo, nombre, limite: 0 }; });
  return { v: 1, movs: {}, cats, ajustes: {} };
}

export const canon = v => Array.isArray(v) ? `[${v.map(canon)}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k]))}}`
  : JSON.stringify(v);

export function unir(a, b) {
  const r = { v: 1 };
  for (const tabla of TABLAS) {
    r[tabla] = { ...a[tabla] };
    for (const [id, nuevo] of Object.entries(b[tabla])) {
      const viejo = r[tabla][id];
      if (!viejo || nuevo.t > viejo.t || (nuevo.t === viejo.t && canon(nuevo) > canon(viejo))) r[tabla][id] = nuevo;
    }
  }
  return r;
}

const texto = (s, n) => typeof s === 'string' && s.length <= n;
const entero = n => Number.isSafeInteger(n);
const esTipo = t => t === 'gasto' || t === 'ingreso';
const VALIDO = {
  movs: r => r.del === 1 || (esTipo(r.tipo) && entero(r.monto) && r.monto > 0 && fechaValida(String(r.fecha)) && texto(r.cat, 60) && texto(r.nota, 200) && texto(r.metodo, 40)),
  cats: r => esTipo(r.tipo) && texto(r.nombre, 40) && r.nombre && entero(r.limite) && r.limite >= 0,
  ajustes: r => entero(r.valor),
};

// Rechaza archivos dañados antes de que toquen los datos buenos.
export function validar(doc) {
  if (!doc || typeof doc !== 'object' || doc.v !== 1) throw new Error('El archivo no es un respaldo de esta app.');
  for (const tabla of TABLAS) {
    if (!doc[tabla] || typeof doc[tabla] !== 'object' || Array.isArray(doc[tabla])) throw new Error('El archivo está incompleto.');
    for (const [id, r] of Object.entries(doc[tabla])) {
      if (!/^[\w-]{1,60}$/.test(id) || !r || r.id !== id || !entero(r.t) || !VALIDO[tabla](r)) throw new Error('El archivo tiene un registro dañado.');
    }
  }
  return doc;
}

const aB64 = s => { let b = ''; for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x); return btoa(b); };
const deB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

export class ErrorSync extends Error {
  constructor(tipo, mensaje) { super(mensaje); this.tipo = tipo; }
}

export class GitHub {
  constructor({ dueno, repo, clave }, pedir = (...a) => fetch(...a)) {
    this.base = `/repos/${encodeURIComponent(dueno)}/${encodeURIComponent(repo)}`;
    this.clave = clave; this.pedir = pedir;
  }

  async llamar(ruta, { method = 'GET', body, acepta = 'application/vnd.github+json' } = {}) {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 25000);
    try {
      const r = await this.pedir(API + this.base + ruta, {
        method, body: body && JSON.stringify(body), signal: corte.signal,
        cache: 'no-store', // GitHub permite guardar 60 s: leeríamos una versión vieja
        headers: { Authorization: `Bearer ${this.clave}`, Accept: acepta, 'X-GitHub-Api-Version': '2022-11-28' },
      });
      // El cuerpo se lee aquí para que el límite de tiempo también lo cubra.
      return { status: r.status, ok: r.ok, limite: r.headers.get('x-ratelimit-remaining') === '0', cuerpo: await r.text() };
    } catch { throw new ErrorSync('red', 'Sin conexión con GitHub.'); }
    finally { clearTimeout(reloj); }
  }

  fallo(r) {
    if (r.status === 401) return new ErrorSync('clave', 'GitHub no aceptó la clave: está mal copiada, venció o fue anulada.');
    if (r.status === 429 || (r.status === 403 && r.limite)) return new ErrorSync('red', 'GitHub pidió esperar unos minutos.');
    if (r.status === 403) return new ErrorSync('clave', 'La clave no tiene permiso de escritura (Contents: Read and write).');
    if (r.status === 404) return new ErrorSync('clave', 'No se encontró el repositorio o la clave no tiene acceso a él.');
    return new ErrorSync('red', `GitHub respondió con un error (${r.status}).`);
  }

  async comprobar() {
    const r = await this.llamar('');
    if (!r.ok) throw this.fallo(r);
    if (JSON.parse(r.cuerpo).private !== true) throw new ErrorSync('publico', 'Ese repositorio es público. Tus datos deben ir en uno privado.');
  }

  async leer() {
    const r = await this.llamar(`/contents/${ARCHIVO}`);
    if (r.status === 404) {
      await this.comprobar(); // distingue "todavía no hay archivo" de "no hay acceso"
      return { doc: null, sha: undefined };
    }
    if (!r.ok) throw this.fallo(r);
    const meta = JSON.parse(r.cuerpo);
    let contenido;
    if (meta.content) contenido = deB64(meta.content);
    else { // GitHub no incluye el contenido si pesa más de 1 MB
      const b = await this.llamar(`/git/blobs/${meta.sha}`, { acepta: 'application/vnd.github.raw+json' });
      if (!b.ok) throw this.fallo(b);
      contenido = b.cuerpo;
    }
    try { return { doc: validar(JSON.parse(contenido)), sha: meta.sha }; }
    catch { throw new ErrorSync('datos', 'El archivo de datos en GitHub está dañado. No se modificó; recupera una versión anterior desde su historial.'); }
  }

  // Devuelve false si otro dispositivo guardó antes.
  async escribir(doc, sha) {
    const r = await this.llamar(`/contents/${ARCHIVO}`, {
      method: 'PUT', body: { message: 'Actualizar datos', content: aB64(JSON.stringify(doc)), ...(sha && { sha }) },
    });
    if (r.status === 409 || r.status === 422) return false;
    if (!r.ok) throw this.fallo(r);
    return true;
  }
}

// `leerLocal` y `guardarLocal` se llaman en el momento, así no se pierde lo que se registre mientras GitHub responde.
export async function sincronizar(gh, leerLocal, guardarLocal) {
  for (let intento = 0; intento < 5; intento++) {
    const { doc: remoto, sha } = await gh.leer();
    const junto = remoto ? unir(leerLocal(), remoto) : leerLocal();
    if (canon(junto) !== canon(leerLocal())) guardarLocal(junto);
    if (remoto && canon(junto) === canon(remoto)) return;
    if (await gh.escribir(junto, sha)) {
      if (canon(leerLocal()) === canon(junto)) return;
    } else await new Promise(ok => setTimeout(ok, 200 + Math.random() * 600));
  }
  throw new ErrorSync('red', 'Hay muchos cambios a la vez. Se reintentará en un momento.');
}
