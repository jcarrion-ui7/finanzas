// Funciones puras: dinero, fechas y totales. El dinero siempre va en centavos enteros.

const fmtUSD = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
export const dinero = c => fmtUSD.format(c / 100);

// Acepta 1234.56, 1234,56, 1.234,56 y 1,234.56. Devuelve centavos o null si no es válido.
export function parseMonto(texto) {
  let s = String(texto ?? '').replace(/[\s$]/g, '');
  const signo = s.startsWith('-') ? -1 : 1;
  s = s.replace(/^-/, '');
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const corte = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  let entero = s, dec = '';
  if (corte >= 0) {
    const sep = s[corte], cola = s.slice(corte + 1), cabeza = s.slice(0, corte);
    const mezcla = cabeza.includes(sep === '.' ? ',' : '.');
    const repetido = cabeza.includes(sep);
    if (mezcla && repetido) return null;
    // Un solo separador con tres cifras detrás es de miles: 1.500
    if (repetido || (!mezcla && cola.length === 3 && /^[1-9]\d{0,2}$/.test(cabeza))) entero = s;
    else { entero = cabeza; dec = cola; }
  }
  if (dec.length > 2) return null;
  if (/[.,]/.test(entero) && !/^\d{1,3}([.,]\d{3})+$/.test(entero)) return null;
  const total = Number(entero.replace(/[.,]/g, '') || 0) * 100 + Number(dec.padEnd(2, '0') || 0);
  return total <= 1e12 ? signo * total : null;
}

export const montoEditable = c => (c / 100).toFixed(2).replace('.', ',');

const dos = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
export const hoy = () => iso(new Date());
export const fechaLocal = f => { const [a, m, d] = f.split('-').map(Number); return new Date(a, m - 1, d); };
export const mesDe = f => f.slice(0, 7);
export function sumarMes(ym, n) {
  const [a, m] = ym.split('-').map(Number);
  return iso(new Date(a, m - 1 + n, 1)).slice(0, 7);
}
export const finDeMes = ym => { const [a, m] = ym.split('-').map(Number); return iso(new Date(a, m, 0)); };
export const sumarDias = (f, n) => { const d = fechaLocal(f); d.setDate(d.getDate() + n); return iso(d); };
export const dias = (a, b) => Math.round((fechaLocal(b) - fechaLocal(a)) / 864e5) + 1;
export function fechaValida(f) {
  return /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= '1990-01-01' && f <= '2100-12-31' && iso(fechaLocal(f)) === f;
}

const M = new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric' });
const MC = new Intl.DateTimeFormat('es-EC', { month: 'short' });
export const nombreMes = ym => M.format(fechaLocal(ym + '-01'));
export const mesCorto = ym => MC.format(fechaLocal(ym + '-01')).replace('.', '');

export const entre = (movs, desde, hasta) => movs.filter(m => m.fecha >= desde && m.fecha <= hasta);

export function totales(movs) {
  let ingresos = 0, gastos = 0;
  for (const m of movs) m.tipo === 'ingreso' ? ingresos += m.monto : gastos += m.monto;
  return { ingresos, gastos, balance: ingresos - gastos };
}

export function porCategoria(movs, tipo) {
  const suma = new Map();
  for (const m of movs) if (m.tipo === tipo) suma.set(m.cat, (suma.get(m.cat) || 0) + m.monto);
  const total = [...suma.values()].reduce((a, b) => a + b, 0);
  return [...suma].map(([cat, monto]) => ({ cat, monto, parte: total ? monto / total : 0 }))
    .sort((a, b) => b.monto - a.monto);
}

export function serieMensual(movs, ultimo, cuantos) {
  return Array.from({ length: cuantos }, (_, i) => {
    const mes = sumarMes(ultimo, i - cuantos + 1);
    return { mes, ...totales(movs.filter(m => mesDe(m.fecha) === mes)) };
  });
}

export const saldoHasta = (movs, inicial, fecha) =>
  inicial + totales(movs.filter(m => m.fecha <= fecha)).balance;

// Periodo anterior comparable: meses completos con meses completos; si no, la misma cantidad de días.
export function periodoAnterior(desde, hasta) {
  if (desde.endsWith('-01') && hasta === finDeMes(mesDe(hasta))) {
    const [a1, m1] = desde.split('-').map(Number), [a2, m2] = hasta.split('-').map(Number);
    const n = (a2 - a1) * 12 + m2 - m1 + 1;
    return [sumarMes(mesDe(desde), -n) + '-01', finDeMes(sumarMes(mesDe(desde), -1))];
  }
  const fin = sumarDias(desde, -1);
  return [sumarDias(fin, 1 - dias(desde, hasta)), fin];
}

// Observaciones en lenguaje simple. `estado`: bien | atento | alerta | info
export function orientacion({ movs, cats, inicial, mes, dia }) {
  const out = [], enCurso = mes === mesDe(dia);
  const delMes = movs.filter(m => mesDe(m.fecha) === mes), t = totales(delMes);
  if (!delMes.length) return out;
  const nombre = id => cats.find(c => c.id === id)?.nombre || 'Sin categoría';

  if (t.balance < 0) out.push({ estado: 'alerta', texto: `Has gastado ${dinero(-t.balance)} más de lo que ingresó este mes.` });
  else if (t.ingresos) {
    const p = Math.round(t.balance / t.ingresos * 100);
    out.push({ estado: p >= 10 ? 'bien' : 'atento', texto: `${enCurso ? 'Hasta ahora conservas' : 'Conservaste'} el ${p} % de lo que ingresó.` });
  }
  if (enCurso && t.balance > 0) {
    const n = dias(dia, finDeMes(mes));
    out.push({ estado: 'info', texto: n === 1 ? `Hoy cierra el mes y te quedan ${dinero(t.balance)}.`
      : `Puedes gastar hasta ${dinero(Math.floor(t.balance / n))} por día en los ${n} días que quedan, contando hoy, sin pasarte.` });
  }
  const pasadas = porCategoria(delMes, 'gasto').map(g => ({ ...g, limite: cats.find(c => c.id === g.cat)?.limite || 0 })).filter(g => g.limite);
  for (const g of pasadas) {
    if (g.monto > g.limite) out.push({ estado: 'alerta', texto: `${nombre(g.cat)} superó su límite por ${dinero(g.monto - g.limite)}.` });
    else if (g.monto >= g.limite * 0.8) out.push({ estado: 'atento', texto: `A ${nombre(g.cat)} le quedan ${dinero(g.limite - g.monto)} de su límite.` });
  }
  const mayor = porCategoria(delMes, 'gasto')[0];
  if (mayor) out.push({ estado: 'info', texto: `En lo que más gastas es ${nombre(mayor.cat)}: ${dinero(mayor.monto)}, el ${Math.round(mayor.parte * 100)} % de tus gastos.` });

  // Los mismos días del mes anterior, para no comparar un mes a medias con uno completo.
  const ant = sumarMes(mes, -1), corte = enCurso ? Number(dia.slice(8)) : 31;
  const hastaCorte = l => totales(l.filter(m => Number(m.fecha.slice(8)) <= corte)).gastos;
  const antes = hastaCorte(movs.filter(m => mesDe(m.fecha) === ant)), ahora = hastaCorte(delMes);
  if (antes && ahora !== antes) out.push({
    estado: ahora > antes ? 'atento' : 'bien',
    texto: `Gastaste ${dinero(Math.abs(ahora - antes))} ${ahora > antes ? 'más' : 'menos'} que en ${nombreMes(ant)}${enCurso ? ' a esta misma fecha' : ''}.`,
  });

  if (enCurso) {
    const previos = [1, 2, 3].map(n => totales(movs.filter(m => mesDe(m.fecha) === sumarMes(mes, -n))).gastos).filter(Boolean);
    const saldo = saldoHasta(movs, inicial, dia);
    if (previos.length && saldo > 0) {
      const meses = saldo / (previos.reduce((a, b) => a + b, 0) / previos.length);
      out.push({ estado: meses >= 3 ? 'bien' : meses >= 1 ? 'info' : 'atento',
        texto: `Tu saldo cubre ${meses.toLocaleString('es-EC', { maximumFractionDigits: 1 })} meses de tus gastos habituales.` });
    }
  }
  return out;
}

export function csv(movs, cats) {
  const nombre = id => cats.find(c => c.id === id)?.nombre || 'Sin categoría';
  // El apóstrofo evita que Excel ejecute como fórmula un texto que empieza con = + - @
  const celda = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const filas = [...movs].sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0)
    .map(m => [celda(m.fecha), celda(m.tipo === 'ingreso' ? 'Ingreso' : 'Gasto'), celda(nombre(m.cat)), celda(m.nota), celda(m.metodo),
      (m.tipo === 'ingreso' ? '' : '-') + montoEditable(m.monto)].join(';'));
  return '\ufeff' + ['Fecha;Tipo;Categoría;Descripción;Forma de pago;Monto', ...filas].join('\r\n');
}
