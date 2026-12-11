// Ventas, fiados, turnos de caja, reportes, impresión y copias de seguridad.
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, BACKUPS_DIR } from '../db.js';
import { ah, aCsv, entero, HttpError, rangoFechas, texto } from '../util.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { anularVenta, crearVenta, obtenerVenta, registrarAbono, registrarDevolucion } from '../services/ventas.js';
import { exigirTurnoAbierto, resumenTurno, turnoAbierto } from '../services/turnos.js';
import { leerConfig } from './auth.routes.js';
import { NOMBRES_METODO, paginaPrueba, pesos, soloCajon, ticketVenta } from '../printing/escpos.js';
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
      (SELECT COUNT(*) FROM detalle_ventas d WHERE d.venta_id = v.id) AS num_items,
      COALESCE((SELECT SUM(dv.total_devuelto) FROM devoluciones dv WHERE dv.venta_id = v.id), 0) AS total_devuelto,
      COALESCE((SELECT SUM(dv.total_cambio) FROM devoluciones dv WHERE dv.venta_id = v.id), 0) AS total_cambios,
      (SELECT COUNT(*) FROM devoluciones dv WHERE dv.venta_id = v.id) AS num_devoluciones,
      CASE WHEN EXISTS (
        SELECT 1 FROM detalle_ventas d
        WHERE d.venta_id = v.id
          AND d.cantidad > COALESCE((SELECT SUM(dd.cantidad) FROM detalle_devoluciones dd WHERE dd.detalle_venta_id = d.id), 0) + 0.0005
      ) THEN 0 ELSE 1 END AS devuelta_completa
    FROM ventas v JOIN usuarios u ON u.id = v.usuario_id LEFT JOIN clientes_fiado c ON c.id = v.cliente_fiado_id
    WHERE ${where.join(' AND ')} ORDER BY v.id DESC LIMIT 1000`).all(params).map((v) => ({
    ...v,
    total_neto: Math.max(0, v.total - (v.total_devuelto || 0) + (v.total_cambios || 0)),
    devuelta_completa: Boolean(v.devuelta_completa),
  }));
}

ventasRouter.get('/', (req, res) => res.json(filtrarVentas(req.query)));

ventasRouter.get('/exportar/csv', requireAdmin, (req, res) => {
  const filas = filtrarVentas(req.query).map((v) => ({
    ...v,
    metodo_pago: NOMBRES_METODO[v.metodo_pago] || v.metodo_pago,
    pagos: JSON.parse(v.detalle_pagos_json || '[]').map((p) => `${NOMBRES_METODO[p.metodo]}: ${p.monto}`).join(' / '),
  }));
  const csv = aCsv(filas, ['numero_ticket', 'fecha', 'usuario_nombre', 'cliente_nombre', 'num_items', 'subtotal', 'descuento', 'total',
    'total_devuelto', 'total_neto', 'metodo_pago', 'pagos', 'monto_recibido', 'cambio', 'estado', 'motivo_anulacion']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ventas.csv"');
  res.send(csv);
});

ventasRouter.get('/:id', (req, res) => res.json(obtenerVenta(Number(req.params.id))));
ventasRouter.post('/:id/anular', (req, res) => res.json(anularVenta(Number(req.params.id), req.body || {}, req.usuario)));
ventasRouter.post('/:id/devoluciones', (req, res) => res.status(201).json(registrarDevolucion(Number(req.params.id), req.body || {}, req.usuario)));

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
  const ventasRaw = db.prepare(`SELECT v.id, v.numero_ticket, v.fecha, v.subtotal, v.descuento, v.total, v.metodo_pago,
      v.detalle_pagos_json, v.estado, u.nombre AS usuario_nombre,
      COALESCE((SELECT SUM(dv.total_devuelto) FROM devoluciones dv WHERE dv.venta_id = v.id), 0) AS total_devuelto,
      COALESCE((SELECT SUM(dv.total_devuelto) FROM devoluciones dv WHERE dv.venta_id = v.id AND dv.metodo_reembolso = 'fiado'), 0) AS devuelto_fiado
    FROM ventas v JOIN usuarios u ON u.id = v.usuario_id
    WHERE v.cliente_fiado_id = ? ORDER BY v.id DESC LIMIT 300`).all(cliente.id);

  const detPorVenta = new Map();
  if (ventasRaw.length > 0) {
    const placeholders = ventasRaw.map(() => '?').join(',');
    const detalles = db.prepare(`SELECT d.*, p.tipo_venta,
        COALESCE((SELECT SUM(dd.cantidad) FROM detalle_devoluciones dd WHERE dd.detalle_venta_id = d.id), 0) AS cantidad_devuelta
      FROM detalle_ventas d LEFT JOIN productos p ON p.id = d.producto_id
      WHERE d.venta_id IN (${placeholders}) ORDER BY d.id`).all(...ventasRaw.map((v) => v.id));
    for (const d of detalles) {
      if (!detPorVenta.has(d.venta_id)) detPorVenta.set(d.venta_id, []);
      detPorVenta.get(d.venta_id).push(d);
    }
  }

  const ventas = ventasRaw.map((v) => ({
    ...v,
    monto_fiado: JSON.parse(v.detalle_pagos_json || '[]').filter((p) => p.metodo === 'fiado').reduce((s, p) => s + p.monto, 0),
    detalles: detPorVenta.get(v.id) || [],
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

turnosRouter.patch('/actual/base', requireAdmin, (req, res) => {
  const nuevaBase = entero(req.body?.monto_base, 'monto base', { min: 0 });
  const motivo = texto(req.body?.motivo, 'motivo del ajuste', { requerido: true, max: 200 });
  const id = db.transaction(() => {
    const turno = exigirTurnoAbierto();
    if (nuevaBase === turno.monto_base) {
      throw new HttpError(400, 'La nueva base es igual a la base actual.');
    }
    const nota = `Ajuste base: ${pesos(turno.monto_base)} → ${pesos(nuevaBase)} (${req.usuario.nombre}: ${motivo})`;
    db.prepare(`UPDATE turnos_caja
      SET monto_base = ?,
          observaciones = CASE WHEN observaciones IS NULL OR TRIM(observaciones) = '' THEN ? ELSE observaciones || ' | ' || ? END
      WHERE id = ?`).run(nuevaBase, nota, nota, turno.id);
    return turno.id;
  })();
  res.json(resumenTurno(id));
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
  const v = db.prepare(`SELECT COUNT(*) AS num_ventas,
      COUNT(CASE WHEN EXISTS (
        SELECT 1 FROM json_each(detalle_pagos_json) j
        WHERE json_extract(j.value, '$.metodo') = 'efectivo' AND json_extract(j.value, '$.monto') > 0
      ) THEN 1 END) AS num_ventas_efectivo,
      COALESCE(SUM(CASE WHEN metodo_pago <> 'fiado' THEN descuento ELSE 0 END), 0) AS descuentos
    FROM ventas WHERE estado = 'completada' AND fecha BETWEEN ? AND ?`).get(inicio, fin);
  const anuladas = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM ventas WHERE estado = 'anulada' AND fecha BETWEEN ? AND ?`).get(inicio, fin);
  const dev = db.prepare(`SELECT COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN dv.total_devuelto > dv.total_cambio THEN dv.total_devuelto - dv.total_cambio ELSE 0 END), 0) AS total,
      COALESCE(SUM(CASE WHEN dv.total_cambio > dv.total_devuelto THEN dv.total_cambio - dv.total_devuelto ELSE 0 END), 0) AS excedentes
    FROM devoluciones dv JOIN ventas v ON v.id = dv.venta_id
    WHERE v.estado = 'completada' AND dv.fecha BETWEEN ? AND ?`).get(inicio, fin);
  const devPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, fiado: 0 };
  const ajusteDevPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, fiado: 0 };
  for (const r of db.prepare(`SELECT dv.metodo_reembolso AS metodo,
      SUM(CASE WHEN dv.total_devuelto > dv.total_cambio THEN dv.total_devuelto - dv.total_cambio ELSE 0 END) AS devuelto_neto,
      SUM(dv.total_cambio - dv.total_devuelto) AS ajuste
    FROM devoluciones dv JOIN ventas v ON v.id = dv.venta_id
    WHERE v.estado = 'completada' AND dv.fecha BETWEEN ? AND ? GROUP BY dv.metodo_reembolso`).all(inicio, fin)) {
    if (r.metodo in devPorMetodo) {
      devPorMetodo[r.metodo] = r.devuelto_neto || 0;
      ajusteDevPorMetodo[r.metodo] = r.ajuste || 0;
    }
  }
  const porMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, tarjeta: 0, fiado: 0 };
  for (const r of db.prepare(`SELECT json_extract(j.value,'$.metodo') AS metodo, SUM(json_extract(j.value,'$.monto')) AS total
    FROM ventas v, json_each(v.detalle_pagos_json) j WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ? GROUP BY metodo`).all(inicio, fin)) {
    if (r.metodo in porMetodo) porMetodo[r.metodo] = r.total || 0;
  }
  for (const m of Object.keys(ajusteDevPorMetodo)) {
    if (m in porMetodo) porMetodo[m] += ajusteDevPorMetodo[m];
  }
  const abonosPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0 };
  for (const r of db.prepare(`SELECT metodo_pago, SUM(monto) AS total FROM abonos_fiado WHERE fecha BETWEEN ? AND ? GROUP BY metodo_pago`).all(inicio, fin)) {
    abonosPorMetodo[r.metodo_pago] = r.total;
  }
  const abonosEfectivo = abonosPorMetodo.efectivo;
  const abonosTransferencia = abonosPorMetodo.nequi + abonosPorMetodo.daviplata + abonosPorMetodo.transferencia;
  const totalTransferencias = porMetodo.nequi + porMetodo.daviplata + porMetodo.transferencia + porMetodo.tarjeta;
  // Ganancia bruta sin incluir ventas fiadas (el fiado no suma hasta que se abone)
  const costo = db.prepare(`SELECT COALESCE(SUM(d.subtotal),0) AS venta_items, COALESCE(SUM(ROUND(d.costo_unitario * d.cantidad)),0) AS costo
    FROM detalle_ventas d JOIN ventas v ON v.id = d.venta_id
    WHERE v.estado = 'completada' AND v.metodo_pago <> 'fiado' AND v.fecha BETWEEN ? AND ?`).get(inicio, fin);
  const devSinFiado = db.prepare(`SELECT COALESCE(SUM(dv.total_devuelto), 0) AS total
    FROM devoluciones dv JOIN ventas v ON v.id = dv.venta_id
    WHERE v.estado = 'completada' AND v.metodo_pago <> 'fiado' AND dv.fecha BETWEEN ? AND ?`).get(inicio, fin).total;
  const devCosto = db.prepare(`SELECT COALESCE(SUM(CASE WHEN dv.reintegrar_stock = 1 THEN ROUND(dd.costo_unitario * dd.cantidad) ELSE 0 END), 0) AS costo
    FROM detalle_devoluciones dd JOIN devoluciones dv ON dv.id = dd.devolucion_id JOIN ventas v ON v.id = dv.venta_id
    WHERE v.estado = 'completada' AND v.metodo_pago <> 'fiado' AND dv.fecha BETWEEN ? AND ?`).get(inicio, fin).costo;
  const cambioGanancia = db.prepare(`SELECT COALESCE(SUM(dc.subtotal - ROUND(dc.costo_unitario * dc.cantidad)), 0) AS ganancia
    FROM detalle_cambios dc JOIN devoluciones dv ON dv.id = dc.devolucion_id JOIN ventas v ON v.id = dv.venta_id
    WHERE v.estado = 'completada' AND dv.metodo_reembolso <> 'fiado' AND dv.fecha BETWEEN ? AND ?`).get(inicio, fin).ganancia;
  const egresos = db.prepare(`SELECT COALESCE(SUM(monto),0) AS total FROM egresos_caja WHERE fecha BETWEEN ? AND ?`).get(inicio, fin).total;
  const top = db.prepare(`WITH movs AS (
      SELECT COALESCE(d.producto_id, 0) AS producto_id,
             COALESCE(d.producto_id, 'v:' || d.nombre_producto_snapshot) AS grp,
             d.nombre_producto_snapshot AS nombre, p.tipo_venta,
             d.cantidad AS cantidad, d.subtotal AS total,
             d.subtotal - ROUND(d.costo_unitario * d.cantidad) AS ganancia
      FROM detalle_ventas d JOIN ventas v ON v.id = d.venta_id LEFT JOIN productos p ON p.id = d.producto_id
      WHERE v.estado = 'completada' AND v.metodo_pago <> 'fiado' AND v.fecha BETWEEN @inicio AND @fin
      UNION ALL
      SELECT COALESCE(dd.producto_id, 0) AS producto_id,
             COALESCE(dd.producto_id, 'v:' || dd.nombre_producto_snapshot) AS grp,
             dd.nombre_producto_snapshot AS nombre, p.tipo_venta,
             -dd.cantidad AS cantidad, -dd.subtotal AS total,
             -(dd.subtotal - CASE WHEN dv.reintegrar_stock = 1 THEN ROUND(dd.costo_unitario * dd.cantidad) ELSE 0 END) AS ganancia
      FROM detalle_devoluciones dd JOIN devoluciones dv ON dv.id = dd.devolucion_id
      JOIN ventas v ON v.id = dv.venta_id LEFT JOIN productos p ON p.id = dd.producto_id
      WHERE v.estado = 'completada' AND v.metodo_pago <> 'fiado' AND dv.fecha BETWEEN @inicio AND @fin
      UNION ALL
      SELECT COALESCE(dc.producto_id, 0) AS producto_id,
             COALESCE(dc.producto_id, 'v:' || dc.nombre_producto_snapshot) AS grp,
             dc.nombre_producto_snapshot AS nombre, p.tipo_venta,
             dc.cantidad AS cantidad, dc.subtotal AS total,
             dc.subtotal - ROUND(dc.costo_unitario * dc.cantidad) AS ganancia
      FROM detalle_cambios dc JOIN devoluciones dv ON dv.id = dc.devolucion_id
      JOIN ventas v ON v.id = dv.venta_id LEFT JOIN productos p ON p.id = dc.producto_id
      WHERE v.estado = 'completada' AND dv.metodo_reembolso <> 'fiado' AND dv.fecha BETWEEN @inicio AND @fin
    )
    SELECT producto_id, nombre, tipo_venta, SUM(cantidad) AS cantidad, SUM(total) AS total, SUM(ganancia) AS ganancia
    FROM movs GROUP BY grp HAVING SUM(cantidad) > 0 ORDER BY total DESC LIMIT 10`).all({ inicio, fin });
  const porDia = db.prepare(`SELECT date(v.fecha) AS dia, COUNT(*) AS num_ventas,
      SUM(COALESCE((SELECT SUM(json_extract(j.value,'$.monto')) FROM json_each(v.detalle_pagos_json) j WHERE json_extract(j.value,'$.metodo') = 'efectivo'), 0)) AS total
    FROM ventas v WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ? GROUP BY dia ORDER BY dia`).all(inicio, fin);
  const porHora = db.prepare(`SELECT CAST(strftime('%H', v.fecha) AS INTEGER) AS hora, COUNT(*) AS num_ventas,
      SUM(COALESCE((SELECT SUM(json_extract(j.value,'$.monto')) FROM json_each(v.detalle_pagos_json) j WHERE json_extract(j.value,'$.metodo') = 'efectivo'), 0)) AS total
    FROM ventas v WHERE v.estado = 'completada' AND v.fecha BETWEEN ? AND ? GROUP BY hora ORDER BY hora`).all(inicio, fin);
  const stockBajo = db.prepare(`SELECT id, nombre, stock_actual, stock_minimo, tipo_venta FROM productos
    WHERE activo = 1 AND stock_actual <= stock_minimo ORDER BY stock_actual - stock_minimo LIMIT 50`).all();
  const vencimientos = db.prepare(`SELECT id, nombre, fecha_vencimiento, stock_actual,
      CAST(ROUND(julianday(fecha_vencimiento) - julianday(date('now','localtime'))) AS INTEGER) AS dias_para_vencer
    FROM productos WHERE activo = 1 AND fecha_vencimiento IS NOT NULL AND fecha_vencimiento <> ''
      AND fecha_vencimiento <= date('now','localtime','+7 days') ORDER BY fecha_vencimiento LIMIT 50`).all();
  const cartera = db.prepare(`SELECT COALESCE(SUM(saldo_actual),0) AS total, COUNT(CASE WHEN saldo_actual > 0 THEN 1 END) AS clientes FROM clientes_fiado`).get();
  const inv = db.prepare(`SELECT
      COUNT(*) AS productos_con_stock,
      COALESCE(SUM(CASE WHEN tipo_venta = 'unidad' THEN stock_actual ELSE 0 END), 0) AS total_unidades,
      COALESCE(SUM(ROUND(stock_actual * precio_costo)), 0) AS valor_costo,
      COALESCE(SUM(ROUND(stock_actual * precio_venta)), 0) AS valor_venta
    FROM productos WHERE activo = 1 AND stock_actual > 0`).get();

  // Totales principales estrictamente en EFECTIVO (sin transferencias ni fiado)
  const ventasEfectivoNeto = porMetodo.efectivo;
  const efectivoRecibido = ventasEfectivoNeto + abonosEfectivo;

  res.json({
    desde, hasta,
    num_ventas: v.num_ventas_efectivo,
    num_ventas_total: v.num_ventas,
    total_vendido: ventasEfectivoNeto,
    descuentos: v.descuentos,
    ticket_promedio: v.num_ventas_efectivo ? Math.round(ventasEfectivoNeto / v.num_ventas_efectivo) : 0,
    total_transferencias: totalTransferencias,
    total_fiado: porMetodo.fiado,
    total_abonos: abonosEfectivo,
    total_abonos_transferencia: abonosTransferencia,
    total_recaudado: efectivoRecibido,
    efectivo_neto: efectivoRecibido - egresos,
    ganancia_bruta: (costo.venta_items - costo.costo - v.descuentos) - (devSinFiado - devCosto) + cambioGanancia,
    total_egresos: egresos,
    ventas_anuladas: anuladas,
    devoluciones: { n: dev.n, total: dev.total, excedentes: dev.excedentes, por_metodo: devPorMetodo },
    por_metodo: porMetodo,
    abonos_por_metodo: abonosPorMetodo,
    top_productos: top,
    por_dia: porDia,
    por_hora: porHora,
    stock_bajo: stockBajo,
    vencimientos,
    cartera_fiado: cartera,
    valor_inventario: {
      productos_con_stock: inv.productos_con_stock,
      total_unidades: Math.round(inv.total_unidades * 1000) / 1000,
      valor_costo: inv.valor_costo,
      valor_venta: inv.valor_venta,
      ganancia_potencial: inv.valor_venta - inv.valor_costo,
    },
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
