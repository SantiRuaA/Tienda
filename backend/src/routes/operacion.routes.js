// Ventas, fiados, turnos de caja, reportes, impresión y copias de seguridad.
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, BACKUPS_DIR } from '../db.js';
import { ah, aCsv, entero, HttpError, rangoFechas, texto } from '../util.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { anularVenta, crearVenta, obtenerVenta, registrarAbono } from '../services/ventas.js';
import { exigirTurnoAbierto, resumenTurno, turnoAbierto } from '../services/turnos.js';
import { leerConfig } from './auth.routes.js';
import { NOMBRES_METODO, paginaPrueba, soloCajon, ticketVenta } from '../printing/escpos.js';
import { enviarRaw, listarImpresoras } from '../printing/windows.js';

// ---------- Ventas ----------
export const ventasRouter = Router();
ventasRouter.use(requireAuth);

ventasRouter.post('/', (req, res) => res.status(201).json(crearVenta(req.body || {}, req.usuario)));

function filtrarVentas(query) {
  const { inicio, fin } = rangoFechas(query);
  const where = ['v.fecha BETWEEN @inicio AND @fin'];
  const params = { inicio, fin };
  if (query.estado) { where.push('v.estado = @estado'); params.estado = query.estado; }
  if (query.metodo_pago) { where.push('v.metodo_pago = @metodo'); params.metodo = query.metodo_pago; }
  if (query.q) { where.push('(v.numero_ticket LIKE @q OR c.nombre LIKE @q)'); params.q = `%${query.q}%`; }
  return db.prepare(`SELECT v.*, u.nombre AS usuario_nombre, c.nombre AS cliente_nombre,
      (SELECT COUNT(*) FROM detalle_ventas d WHERE d.venta_id = v.id) AS num_items
    FROM ventas v JOIN usuarios u ON u.id = v.usuario_id LEFT JOIN clientes_fiado c ON c.id = v.cliente_fiado_id
    WHERE ${where.join(' AND ')} ORDER BY v.id DESC LIMIT 1000`).all(params);
}

ventasRouter.get('/', (req, res) => res.json(filtrarVentas(req.query)));

ventasRouter.get('/exportar/csv', requireAdmin, (req, res) => {
  const filas = filtrarVentas(req.query).map((v) => ({
    ...v,
    metodo_pago: NOMBRES_METODO[v.metodo_pago] || v.metodo_pago,
    pagos: JSON.parse(v.detalle_pagos_json || '[]').map((p) => `${NOMBRES_METODO[p.metodo]}: ${p.monto}`).join(' / '),
  }));
  const csv = aCsv(filas, ['numero_ticket', 'fecha', 'usuario_nombre', 'cliente_nombre', 'num_items', 'subtotal', 'descuento', 'total',
    'metodo_pago', 'pagos', 'monto_recibido', 'cambio', 'estado', 'motivo_anulacion']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ventas.csv"');
  res.send(csv);
});

ventasRouter.get('/:id', (req, res) => res.json(obtenerVenta(Number(req.params.id))));
ventasRouter.post('/:id/anular', (req, res) => res.json(anularVenta(Number(req.params.id), req.body || {}, req.usuario)));

// ---------- Clientes de fiado ----------
export const clientesRouter = Router();
clientesRouter.use(requireAuth);

clientesRouter.get('/', (req, res) => {
  const where = req.query.incluir_inactivos ? [] : ['activo = 1'];
  const params = {};
  if (req.query.q) { where.push('(nombre LIKE @q OR apodo_referencia LIKE @q OR telefono LIKE @q)'); params.q = `%${req.query.q}%`; }
  res.json(db.prepare(`SELECT * FROM clientes_fiado ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY saldo_actual DESC, nombre`).all(params));
});

clientesRouter.get('/:id', (req, res) => {
  const cliente = db.prepare('SELECT * FROM clientes_fiado WHERE id = ?').get(req.params.id);
  if (!cliente) throw new HttpError(404, 'Cliente no encontrado.');
  const ventas = db.prepare(`SELECT v.id, v.numero_ticket, v.fecha, v.total, v.metodo_pago, v.detalle_pagos_json, v.estado
    FROM ventas v WHERE v.cliente_fiado_id = ? ORDER BY v.id DESC LIMIT 300`).all(cliente.id).map((v) => ({
    ...v,
    monto_fiado: JSON.parse(v.detalle_pagos_json || '[]').filter((p) => p.metodo === 'fiado').reduce((s, p) => s + p.monto, 0),
  }));
  const abonos = db.prepare(`SELECT a.*, u.nombre AS usuario_nombre FROM abonos_fiado a JOIN usuarios u ON u.id = a.usuario_id
    WHERE a.cliente_id = ? ORDER BY a.id DESC LIMIT 300`).all(cliente.id);
  res.json({ cliente, ventas, abonos });
});

function datosCliente(b, a = {}) {
  return {
    nombre: texto(b.nombre ?? a.nombre, 'nombre', { requerido: true, max: 80 }),
    telefono: texto(b.telefono ?? a.telefono, 'teléfono', { max: 30 }),
    apodo_referencia: texto(b.apodo_referencia ?? a.apodo_referencia, 'apodo/referencia', { max: 120 }),
    cupo_maximo: entero(b.cupo_maximo ?? a.cupo_maximo ?? 0, 'cupo máximo'),
    activo: b.activo === undefined ? a.activo ?? 1 : b.activo ? 1 : 0,
  };
}

clientesRouter.post('/', (req, res) => {
  const d = datosCliente(req.body || {});
  const id = db.prepare('INSERT INTO clientes_fiado (nombre, telefono, apodo_referencia, cupo_maximo, activo) VALUES (@nombre, @telefono, @apodo_referencia, @cupo_maximo, @activo)').run(d).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT * FROM clientes_fiado WHERE id = ?').get(id));
});

clientesRouter.put('/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM clientes_fiado WHERE id = ?').get(req.params.id);
  if (!a) throw new HttpError(404, 'Cliente no encontrado.');
  const d = datosCliente(req.body || {}, a);
  if (!d.activo && a.saldo_actual > 0) throw new HttpError(400, 'No se puede desactivar un cliente con deuda pendiente.');
  db.prepare('UPDATE clientes_fiado SET nombre=@nombre, telefono=@telefono, apodo_referencia=@apodo_referencia, cupo_maximo=@cupo_maximo, activo=@activo WHERE id=@id').run({ ...d, id: a.id });
  res.json(db.prepare('SELECT * FROM clientes_fiado WHERE id = ?').get(a.id));
});

clientesRouter.post('/:id/abonos', (req, res) => res.status(201).json(registrarAbono(Number(req.params.id), req.body || {}, req.usuario)));

// ---------- Turnos de caja ----------
export const turnosRouter = Router();
turnosRouter.use(requireAuth);

turnosRouter.get('/actual', (_req, res) => {
  const t = turnoAbierto();
  res.json(t ? resumenTurno(t.id) : null);
});

turnosRouter.get('/', (req, res) => {
  const { inicio, fin } = rangoFechas({ desde: req.query.desde || '2000-01-01', hasta: req.query.hasta || '2999-12-31' });
  res.json(db.prepare(`SELECT t.*, u.nombre AS usuario_nombre FROM turnos_caja t JOIN usuarios u ON u.id = t.usuario_id
    WHERE t.fecha_apertura BETWEEN ? AND ? ORDER BY t.id DESC LIMIT 200`).all(inicio, fin));
});

turnosRouter.get('/:id/resumen', (req, res) => res.json(resumenTurno(Number(req.params.id))));

turnosRouter.post('/abrir', (req, res) => {
  const base = entero(req.body?.monto_base ?? 0, 'monto base');
  const id = db.transaction(() => {
    if (turnoAbierto()) throw new HttpError(409, 'Ya hay un turno abierto. Ciérrelo antes de abrir otro.');
    return db.prepare('INSERT INTO turnos_caja (usuario_id, monto_base, observaciones) VALUES (?, ?, ?)')
      .run(req.usuario.id, base, texto(req.body?.observaciones, 'observaciones', { max: 200 }) || null).lastInsertRowid;
  })();
  res.status(201).json(resumenTurno(id));
});

turnosRouter.post('/egresos', (req, res) => {
  const concepto = texto(req.body?.concepto, 'concepto', { requerido: true, max: 120 });
  const monto = entero(req.body?.monto, 'monto', { min: 1 });
  const turno = exigirTurnoAbierto();
  const r = resumenTurno(turno.id);
  if (monto > r.totales.total_efectivo_esperado) {
    throw new HttpError(400, `No hay suficiente efectivo en caja (esperado: ${r.totales.total_efectivo_esperado}).`);
  }
  db.prepare('INSERT INTO egresos_caja (turno_id, concepto, monto, usuario_id) VALUES (?, ?, ?, ?)').run(turno.id, concepto, monto, req.usuario.id);
  res.status(201).json(resumenTurno(turno.id));
});

turnosRouter.post('/cerrar', (req, res) => {
  const contado = entero(req.body?.efectivo_contado, 'efectivo contado');
  const obs = texto(req.body?.observaciones, 'observaciones', { max: 300 });
  const id = db.transaction(() => {
    const turno = exigirTurnoAbierto();
    const t = resumenTurno(turno.id).totales;
    db.prepare(`UPDATE turnos_caja SET fecha_cierre = datetime('now','localtime'), estado = 'cerrado',
      total_efectivo_esperado = @esp, total_transferencias = @trans, total_tarjeta = @tarj, total_fiado = @fiado,
      total_abonos_efectivo = @abEf, total_abonos_transferencia = @abTr, total_egresos = @egr,
      efectivo_contado = @contado, diferencia = @dif,
      observaciones = TRIM(COALESCE(observaciones, '') || ' ' || @obs) WHERE id = @id`).run({
      esp: t.total_efectivo_esperado, trans: t.total_transferencias, tarj: t.total_tarjeta, fiado: t.total_fiado,
      abEf: t.total_abonos_efectivo, abTr: t.total_abonos_transferencia, egr: t.total_egresos,
      contado, dif: contado - t.total_efectivo_esperado, obs, id: turno.id,
    });
    return turno.id;
  })();
  res.json(resumenTurno(id));
});

// ---------- Reportes (solo admin) ----------
export const reportesRouter = Router();
reportesRouter.use(requireAuth, requireAdmin);

reportesRouter.get('/resumen', (req, res) => {
  const { desde, hasta, inicio, fin } = rangoFechas(req.query);
  const v = db.prepare(`SELECT COUNT(*) AS num_ventas, COALESCE(SUM(total),0) AS total_vendido, COALESCE(SUM(descuento),0) AS descuentos
    FROM ventas WHERE estado = 'completada' AND fecha BETWEEN ? AND ?`).get(inicio, fin);
  const anuladas = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM ventas WHERE estado = 'anulada' AND fecha BETWEEN ? AND ?`).get(inicio, fin);
  const porMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, tarjeta: 0, fiado: 0 };
  for (const r of db.prepare(`SELECT json_extract(j.value,'$.metodo') AS metodo, SUM(json_extract(j.value,'$.monto')) AS total
    FROM ventas v, json_each(v.detalle_pagos_json) j WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ? GROUP BY metodo`).all(inicio, fin)) {
    if (r.metodo in porMetodo) porMetodo[r.metodo] = r.total || 0;
  }
  const abonosPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0 };
  for (const r of db.prepare(`SELECT metodo_pago, SUM(monto) AS total FROM abonos_fiado WHERE fecha BETWEEN ? AND ? GROUP BY metodo_pago`).all(inicio, fin)) {
    abonosPorMetodo[r.metodo_pago] = r.total;
  }
  const totalAbonos = Object.values(abonosPorMetodo).reduce((s, x) => s + x, 0);
  const costo = db.prepare(`SELECT COALESCE(SUM(d.subtotal),0) AS venta_items, COALESCE(SUM(ROUND(d.costo_unitario * d.cantidad)),0) AS costo
    FROM detalle_ventas d JOIN ventas v ON v.id = d.venta_id WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ?`).get(inicio, fin);
  const egresos = db.prepare(`SELECT COALESCE(SUM(monto),0) AS total FROM egresos_caja WHERE fecha BETWEEN ? AND ?`).get(inicio, fin).total;
  const top = db.prepare(`SELECT COALESCE(d.producto_id, 0) AS producto_id, d.nombre_producto_snapshot AS nombre, p.tipo_venta,
      SUM(d.cantidad) AS cantidad, SUM(d.subtotal) AS total, SUM(d.subtotal - ROUND(d.costo_unitario * d.cantidad)) AS ganancia
    FROM detalle_ventas d JOIN ventas v ON v.id = d.venta_id LEFT JOIN productos p ON p.id = d.producto_id
    WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ?
    GROUP BY COALESCE(d.producto_id, 'v:' || d.nombre_producto_snapshot) ORDER BY total DESC LIMIT 10`).all(inicio, fin);
  const porDia = db.prepare(`SELECT date(fecha) AS dia, COUNT(*) AS num_ventas, SUM(total) AS total FROM ventas
    WHERE estado = 'completada' AND fecha BETWEEN ? AND ? GROUP BY dia ORDER BY dia`).all(inicio, fin);
  const porHora = db.prepare(`SELECT CAST(strftime('%H', fecha) AS INTEGER) AS hora, COUNT(*) AS num_ventas, SUM(total) AS total FROM ventas
    WHERE estado = 'completada' AND fecha BETWEEN ? AND ? GROUP BY hora ORDER BY hora`).all(inicio, fin);
  const stockBajo = db.prepare(`SELECT id, nombre, stock_actual, stock_minimo, tipo_venta FROM productos
    WHERE activo = 1 AND stock_actual <= stock_minimo ORDER BY stock_actual - stock_minimo LIMIT 50`).all();
  const vencimientos = db.prepare(`SELECT id, nombre, fecha_vencimiento, stock_actual,
      CAST(ROUND(julianday(fecha_vencimiento) - julianday(date('now','localtime'))) AS INTEGER) AS dias_para_vencer
    FROM productos WHERE activo = 1 AND fecha_vencimiento IS NOT NULL AND fecha_vencimiento <> ''
      AND fecha_vencimiento <= date('now','localtime','+7 days') ORDER BY fecha_vencimiento LIMIT 50`).all();
  const cartera = db.prepare(`SELECT COALESCE(SUM(saldo_actual),0) AS total, COUNT(CASE WHEN saldo_actual > 0 THEN 1 END) AS clientes FROM clientes_fiado`).get();

  res.json({
    desde, hasta,
    num_ventas: v.num_ventas,
    total_vendido: v.total_vendido,
    descuentos: v.descuentos,
    ticket_promedio: v.num_ventas ? Math.round(v.total_vendido / v.num_ventas) : 0,
    total_fiado: porMetodo.fiado,
    total_abonos: totalAbonos,
    total_recaudado: v.total_vendido - porMetodo.fiado + totalAbonos,
    ganancia_bruta: costo.venta_items - costo.costo - v.descuentos,
    total_egresos: egresos,
    ventas_anuladas: anuladas,
    por_metodo: porMetodo,
    abonos_por_metodo: abonosPorMetodo,
    top_productos: top,
    por_dia: porDia,
    por_hora: porHora,
    stock_bajo: stockBajo,
    vencimientos,
    cartera_fiado: cartera,
  });
});

// ---------- Impresión ESC/POS ----------
export const impresionRouter = Router();
impresionRouter.use(requireAuth);

impresionRouter.get('/impresoras', ah(async (_req, res) => res.json(await listarImpresoras())));

impresionRouter.post('/ticket', ah(async (req, res) => {
  const config = leerConfig();
  const venta = obtenerVenta(Number(req.body?.venta_id));
  const abrirCajon = !!req.body?.abrir_cajon;
  res.json(await enviarRaw(config.nombre_impresora_windows, ticketVenta(venta, config, { abrirCajon })));
}));

impresionRouter.post('/abrir-cajon', ah(async (_req, res) => {
  const config = leerConfig();
  res.json(await enviarRaw(config.nombre_impresora_windows, soloCajon()));
}));

impresionRouter.post('/prueba', ah(async (req, res) => {
  const config = { ...leerConfig(), ...(req.body?.nombre_impresora_windows ? { nombre_impresora_windows: req.body.nombre_impresora_windows } : {}) };
  res.json(await enviarRaw(config.nombre_impresora_windows, paginaPrueba(config)));
}));

// ---------- Copias de seguridad ----------
export const backupRouter = Router();
backupRouter.use(requireAuth, requireAdmin);

export async function hacerBackup() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  const nombre = `pos_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.db`;
  const destino = path.join(BACKUPS_DIR, nombre);
  await db.backup(destino);
  const archivos = fs.readdirSync(BACKUPS_DIR).filter((f) => /^pos_.*\.db$/.test(f)).sort();
  while (archivos.length > 30) fs.rmSync(path.join(BACKUPS_DIR, archivos.shift()), { force: true });
  return { archivo: nombre, ruta: destino, tamano_bytes: fs.statSync(destino).size };
}

backupRouter.post('/', ah(async (_req, res) => res.json({ ok: true, ...(await hacerBackup()) })));

backupRouter.get('/', (_req, res) => {
  const archivos = fs.readdirSync(BACKUPS_DIR).filter((f) => /^pos_.*\.db$/.test(f)).sort().reverse()
    .map((f) => { const s = fs.statSync(path.join(BACKUPS_DIR, f)); return { archivo: f, tamano_bytes: s.size, fecha: s.mtime }; });
  res.json({ carpeta: BACKUPS_DIR, archivos });
});
