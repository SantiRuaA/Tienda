// Utilidades comunes del backend.
export class HttpError extends Error {
  constructor(status, message, data = undefined) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** Convierte a entero (pesos COP). Lanza error si no es válido. */
export function entero(valor, campo, { min = 0, permitirNull = false } = {}) {
  if ((valor === null || valor === undefined || valor === '') && permitirNull) return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) throw new HttpError(400, `El campo "${campo}" debe ser numérico.`);
  const r = Math.round(n);
  if (r < min) throw new HttpError(400, `El campo "${campo}" debe ser mayor o igual a ${min}.`);
  return r;
}

export function numero(valor, campo, { min = 0 } = {}) {
  const n = Number(valor);
  if (!Number.isFinite(n)) throw new HttpError(400, `El campo "${campo}" debe ser numérico.`);
  if (n < min) throw new HttpError(400, `El campo "${campo}" debe ser mayor o igual a ${min}.`);
  return Math.round(n * 1000) / 1000;
}

export function texto(valor, campo, { requerido = false, max = 200 } = {}) {
  const t = (valor ?? '').toString().trim();
  if (requerido && !t) throw new HttpError(400, `El campo "${campo}" es obligatorio.`);
  if (t.length > max) throw new HttpError(400, `El campo "${campo}" supera ${max} caracteres.`);
  return t;
}

export function redondear3(n) {
  return Math.round(n * 1000) / 1000;
}

/** Fecha local 'YYYY-MM-DD' de hoy. */
export function hoyLocal() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Rango de fechas desde query (?desde=YYYY-MM-DD&hasta=YYYY-MM-DD) -> límites inclusivos para comparar con TEXT. */
export function rangoFechas(query) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const desde = re.test(query.desde || '') ? query.desde : hoyLocal();
  const hasta = re.test(query.hasta || '') ? query.hasta : desde;
  return { desde, hasta, inicio: `${desde} 00:00:00`, fin: `${hasta} 23:59:59` };
}

export const ah = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};

/** Serializa filas a CSV con separador ; (compatible con Excel en español) y BOM UTF-8. */
export function aCsv(filas, columnas) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas.join(';')];
  for (const f of filas) lineas.push(columnas.map((c) => esc(f[c])).join(';'));
  return '\uFEFF' + lineas.join('\r\n');
}

/** Parser CSV sencillo con soporte de comillas; detecta separador ; o , */
export function parsearCsv(textoCsv) {
  const t = textoCsv.replace(/^\uFEFF/, '');
  const primera = t.split(/\r?\n/)[0] || '';
  const sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"') {
        if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some((x) => x.trim() !== '')) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((x) => x.trim() !== '')) filas.push(fila);
  if (!filas.length) return [];
  const encabezados = filas[0].map((h) => h.trim().toLowerCase());
  return filas.slice(1).map((f) => Object.fromEntries(encabezados.map((h, i) => [h, (f[i] ?? '').trim()])));
}
