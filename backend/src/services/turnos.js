// Lógica de turnos de caja: turno activo y resumen (ventas por método + abonos - egresos).
import { db } from '../db.js';
import { HttpError } from '../util.js';

export const METODOS_TRANSFERENCIA = ['nequi', 'daviplata', 'transferencia'];

export function turnoAbierto() {
  return db.prepare("SELECT * FROM turnos_caja WHERE estado = 'abierto' ORDER BY id DESC LIMIT 1").get() || null;
}

export function exigirTurnoAbierto() {
  const t = turnoAbierto();
  if (!t) throw new HttpError(409, 'No hay un turno de caja abierto. Abra un turno para continuar.', { codigo: 'SIN_TURNO' });
  return t;
}

export function resumenTurno(turnoId) {
  const turno = db
    .prepare(`SELECT t.*, u.nombre AS usuario_nombre FROM turnos_caja t JOIN usuarios u ON u.id = t.usuario_id WHERE t.id = ?`)
    .get(turnoId);
  if (!turno) throw new HttpError(404, 'Turno no encontrado.');

  const ventasPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, tarjeta: 0, fiado: 0 };
  for (const r of db
    .prepare(`SELECT json_extract(j.value, '$.metodo') AS metodo, SUM(json_extract(j.value, '$.monto')) AS total
              FROM ventas v, json_each(v.detalle_pagos_json) j
              WHERE v.turno_id = ? AND v.estado = 'completada' GROUP BY metodo`)
    .all(turnoId)) {
    if (r.metodo in ventasPorMetodo) ventasPorMetodo[r.metodo] = r.total || 0;
  }

  const v = db
    .prepare(`SELECT COUNT(*) AS num_ventas, COALESCE(SUM(total), 0) AS total_vendido
              FROM ventas WHERE turno_id = ? AND estado = 'completada'`)
    .get(turnoId);
  const anuladas = db.prepare(`SELECT COUNT(*) AS n FROM ventas WHERE turno_id = ? AND estado = 'anulada'`).get(turnoId).n;

  const abonosPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0 };
  for (const r of db
    .prepare(`SELECT metodo_pago, SUM(monto) AS total FROM abonos_fiado WHERE turno_id = ? GROUP BY metodo_pago`)
    .all(turnoId)) {
    abonosPorMetodo[r.metodo_pago] = r.total || 0;
  }

  const egresos = db
    .prepare(`SELECT e.*, u.nombre AS usuario_nombre FROM egresos_caja e JOIN usuarios u ON u.id = e.usuario_id
              WHERE e.turno_id = ? ORDER BY e.id DESC`)
    .all(turnoId);
  const totalEgresos = egresos.reduce((s, e) => s + e.monto, 0);

  const totalTransferencias = METODOS_TRANSFERENCIA.reduce((s, m) => s + ventasPorMetodo[m], 0);
  const abonosEfectivo = abonosPorMetodo.efectivo;
  const abonosTransferencia = METODOS_TRANSFERENCIA.reduce((s, m) => s + abonosPorMetodo[m], 0);
  const efectivoEsperado = turno.monto_base + ventasPorMetodo.efectivo + abonosEfectivo - totalEgresos;

  return {
    turno,
    num_ventas: v.num_ventas,
    ventas_anuladas: anuladas,
    total_vendido: v.total_vendido,
    ventas_por_metodo: ventasPorMetodo,
    abonos_por_metodo: abonosPorMetodo,
    egresos,
    totales: {
      monto_base: turno.monto_base,
      ventas_efectivo: ventasPorMetodo.efectivo,
      total_transferencias: totalTransferencias,
      total_tarjeta: ventasPorMetodo.tarjeta,
      total_fiado: ventasPorMetodo.fiado,
      total_abonos_efectivo: abonosEfectivo,
      total_abonos_transferencia: abonosTransferencia,
      total_egresos: totalEgresos,
      total_efectivo_esperado: efectivoEsperado,
      total_recaudado: v.total_vendido - ventasPorMetodo.fiado + abonosEfectivo + abonosTransferencia,
    },
  };
}
