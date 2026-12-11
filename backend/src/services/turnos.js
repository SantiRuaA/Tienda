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
    .prepare(`SELECT COUNT(*) AS num_ventas,
                COUNT(CASE WHEN EXISTS (
                  SELECT 1 FROM json_each(detalle_pagos_json) j
                  WHERE json_extract(j.value, '$.metodo') = 'efectivo' AND json_extract(j.value, '$.monto') > 0
                ) THEN 1 END) AS num_ventas_efectivo,
                COALESCE(SUM(total), 0) AS total_vendido_bruto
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

  const devolucionesPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, fiado: 0 };
  const excedentesPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, fiado: 0 };
  const ajusteDevPorMetodo = { efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, fiado: 0 };
  for (const r of db
    .prepare(`SELECT dv.metodo_reembolso AS metodo,
                SUM(CASE WHEN dv.total_devuelto > dv.total_cambio THEN dv.total_devuelto - dv.total_cambio ELSE 0 END) AS devuelto_neto,
                SUM(CASE WHEN dv.total_cambio > dv.total_devuelto THEN dv.total_cambio - dv.total_devuelto ELSE 0 END) AS excedente,
                SUM(dv.total_cambio - dv.total_devuelto) AS ajuste
              FROM devoluciones dv JOIN ventas v ON v.id = dv.venta_id
              WHERE dv.turno_id = ? AND v.estado = 'completada' GROUP BY dv.metodo_reembolso`)
    .all(turnoId)) {
    if (r.metodo in devolucionesPorMetodo) {
      devolucionesPorMetodo[r.metodo] = r.devuelto_neto || 0;
      excedentesPorMetodo[r.metodo] = r.excedente || 0;
      ajusteDevPorMetodo[r.metodo] = r.ajuste || 0;
    }
  }
  const numDevoluciones = db
    .prepare(`SELECT COUNT(*) AS n FROM devoluciones dv JOIN ventas v ON v.id = dv.venta_id
              WHERE dv.turno_id = ? AND v.estado = 'completada'`)
    .get(turnoId).n;
  const totalDevoluciones = Object.values(devolucionesPorMetodo).reduce((s, x) => s + x, 0);
  const devolucionesEfectivo = devolucionesPorMetodo.efectivo;
  const excedentesEfectivo = excedentesPorMetodo.efectivo;
  const devolucionesTransferencia = METODOS_TRANSFERENCIA.reduce((s, m) => s + devolucionesPorMetodo[m], 0);
  const ajusteEfectivo = ajusteDevPorMetodo.efectivo;
  const ajusteTransferencia = METODOS_TRANSFERENCIA.reduce((s, m) => s + ajusteDevPorMetodo[m], 0);

  const totalTransferencias = METODOS_TRANSFERENCIA.reduce((s, m) => s + ventasPorMetodo[m], 0) + ventasPorMetodo.tarjeta;
  const abonosEfectivo = abonosPorMetodo.efectivo;
  const abonosTransferencia = METODOS_TRANSFERENCIA.reduce((s, m) => s + abonosPorMetodo[m], 0);
  const ventasEfectivoNeto = ventasPorMetodo.efectivo + ajusteEfectivo;
  const transferenciasNeto = totalTransferencias + ajusteTransferencia;
  const fiadoNeto = ventasPorMetodo.fiado + ajusteDevPorMetodo.fiado;
  const efectivoEsperado = turno.monto_base + ventasPorMetodo.efectivo + abonosEfectivo - totalEgresos + ajusteEfectivo;

  return {
    turno,
    num_ventas: v.num_ventas,
    num_ventas_efectivo: v.num_ventas_efectivo,
    ventas_anuladas: anuladas,
    num_devoluciones: numDevoluciones,
    // Total vendido muestra únicamente lo vendido en efectivo (sin transferencias ni fiado)
    total_vendido: ventasEfectivoNeto,
    ventas_por_metodo: ventasPorMetodo,
    abonos_por_metodo: abonosPorMetodo,
    devoluciones_por_metodo: devolucionesPorMetodo,
    egresos,
    totales: {
      monto_base: turno.monto_base,
      ventas_efectivo: ventasPorMetodo.efectivo,
      ventas_efectivo_neto: ventasEfectivoNeto,
      total_transferencias: transferenciasNeto,
      total_tarjeta: ventasPorMetodo.tarjeta,
      total_fiado: fiadoNeto,
      total_abonos_efectivo: abonosEfectivo,
      total_abonos_transferencia: abonosTransferencia,
      total_egresos: totalEgresos,
      total_devoluciones: totalDevoluciones,
      total_devoluciones_efectivo: devolucionesEfectivo,
      total_excedentes_efectivo: excedentesEfectivo,
      total_devoluciones_transferencia: devolucionesTransferencia,
      total_devoluciones_fiado: devolucionesPorMetodo.fiado,
      total_efectivo_esperado: efectivoEsperado,
      // Recaudado en mano: solo efectivo (ventas efectivo neto + abonos en efectivo)
      total_recaudado: ventasEfectivoNeto + abonosEfectivo,
    },
  };
}
