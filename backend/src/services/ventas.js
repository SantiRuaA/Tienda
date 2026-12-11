// Ventas, devoluciones, anulaciones y abonos de fiado: todo dentro de transacciones atómicas SQLite.
import { db } from '../db.js';
import { HttpError, entero, numero, texto, redondear3 } from '../util.js';
import { exigirTurnoAbierto, turnoAbierto } from './turnos.js';
import { buscarUsuarioPorPin } from '../auth.js';

export const METODOS_VENTA = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado', 'mixto'];
const METODOS_PARCIALES = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado'];
export const METODOS_ABONO = ['efectivo', 'nequi', 'daviplata', 'transferencia'];
export const METODOS_REEMBOLSO = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'fiado'];

const stmts = {
  producto: db.prepare('SELECT * FROM productos WHERE id = ?'),
  insVenta: db.prepare(`INSERT INTO ventas
    (turno_id, usuario_id, cliente_fiado_id, subtotal, descuento, total, metodo_pago, detalle_pagos_json, monto_recibido, cambio)
    VALUES (@turno_id, @usuario_id, @cliente_fiado_id, @subtotal, @descuento, @total, @metodo_pago, @detalle_pagos_json, @monto_recibido, @cambio)`),
  setTicket: db.prepare('UPDATE ventas SET numero_ticket = ? WHERE id = ?'),
  insDetalle: db.prepare(`INSERT INTO detalle_ventas
    (venta_id, producto_id, nombre_producto_snapshot, cantidad, precio_unitario, costo_unitario, subtotal)
    VALUES (?, ?, ?, ?, ?, ?, ?)`),
  insDevolucion: db.prepare(`INSERT INTO devoluciones
    (venta_id, turno_id, usuario_id, total_devuelto, total_cambio, cliente_cambio_id, metodo_reembolso, reintegrar_stock, motivo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  insDetalleDevolucion: db.prepare(`INSERT INTO detalle_devoluciones
    (devolucion_id, detalle_venta_id, producto_id, nombre_producto_snapshot, cantidad, precio_unitario, costo_unitario, subtotal)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  insDetalleCambio: db.prepare(`INSERT INTO detalle_cambios
    (devolucion_id, producto_id, nombre_producto_snapshot, cantidad, precio_unitario, costo_unitario, subtotal)
    VALUES (?, ?, ?, ?, ?, ?, ?)`),
  setStock: db.prepare("UPDATE productos SET stock_actual = ?, actualizado_en = datetime('now','localtime') WHERE id = ?"),
  insKardex: db.prepare(`INSERT INTO kardex_movimientos
    (producto_id, tipo, cantidad, stock_anterior, stock_nuevo, referencia_id, motivo, usuario_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  cliente: db.prepare('SELECT * FROM clientes_fiado WHERE id = ?'),
  sumarSaldo: db.prepare('UPDATE clientes_fiado SET saldo_actual = saldo_actual + ? WHERE id = ?'),
};

/** Registra movimiento de inventario y actualiza stock (debe llamarse dentro de una transacción). */
export function moverStock(productoId, tipo, cantidad, { referenciaId = null, motivo = null, usuarioId = null } = {}) {
  const p = stmts.producto.get(productoId);
  if (!p) throw new HttpError(404, `Producto ${productoId} no existe.`);
  const signo = ['salida_venta', 'ajuste_negativo'].includes(tipo) ? -1 : 1;
  const anterior = p.stock_actual;
  const nuevo = redondear3(anterior + signo * Math.abs(cantidad));
  stmts.setStock.run(nuevo, productoId);
  stmts.insKardex.run(productoId, tipo, Math.abs(cantidad), anterior, nuevo, referenciaId, motivo, usuarioId);
  return { anterior, nuevo, producto: p };
}

function construirLineas(items) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'El carrito está vacío.');
  return items.map((it, i) => {
    if (!it.producto_id) {
      // Venta rápida "Varios"
      const monto = entero(it.monto ?? it.precio_unitario, `monto del ítem ${i + 1}`, { min: 1 });
      return {
        producto_id: null,
        nombre: texto(it.nombre, 'descripción', { max: 120 }) || 'Varios',
        cantidad: 1,
        precio_unitario: monto,
        costo_unitario: 0,
        subtotal: monto,
      };
    }
    const p = stmts.producto.get(it.producto_id);
    if (!p || !p.activo) throw new HttpError(400, `El producto del ítem ${i + 1} no existe o está inactivo.`);
    if (p.tipo_venta === 'unidad') {
      const cantidad = numero(it.cantidad, 'cantidad', { min: 0.001 });
      return {
        producto_id: p.id, nombre: p.nombre, cantidad,
        precio_unitario: p.precio_venta, costo_unitario: p.precio_costo,
        subtotal: Math.round(cantidad * p.precio_venta),
      };
    }
    // peso_gramos / valor_libre: se vende por monto en pesos o por cantidad (lb/kg)
    if (it.monto !== undefined && it.monto !== null && it.monto !== '') {
      const monto = entero(it.monto, 'monto', { min: 1 });
      if (p.precio_venta <= 0) {
        return { producto_id: p.id, nombre: p.nombre, cantidad: 1, precio_unitario: monto, costo_unitario: p.precio_costo, subtotal: monto };
      }
      const cantidad = redondear3(monto / p.precio_venta);
      if (cantidad <= 0) throw new HttpError(400, `Monto muy bajo para ${p.nombre}.`);
      return { producto_id: p.id, nombre: p.nombre, cantidad, precio_unitario: p.precio_venta, costo_unitario: p.precio_costo, subtotal: monto };
    }
    const cantidad = numero(it.cantidad, 'cantidad', { min: 0.001 });
    return {
      producto_id: p.id, nombre: p.nombre, cantidad,
      precio_unitario: p.precio_venta, costo_unitario: p.precio_costo,
      subtotal: Math.round(cantidad * p.precio_venta),
    };
  });
}

function construirPagos(body, total) {
  const metodo = body.metodo_pago;
  if (!METODOS_VENTA.includes(metodo)) throw new HttpError(400, 'Método de pago inválido.');
  let pagos;
  let montoRecibido = 0;
  let cambio = 0;
  if (metodo === 'mixto') {
    if (!Array.isArray(body.pagos) || body.pagos.length < 1) throw new HttpError(400, 'Indique los pagos del cobro mixto.');
    const acumulado = {};
    for (const p of body.pagos) {
      if (!METODOS_PARCIALES.includes(p.metodo)) throw new HttpError(400, `Método "${p.metodo}" inválido en pago mixto.`);
      const m = entero(p.monto, `monto ${p.metodo}`, { min: 0 });
      if (m > 0) acumulado[p.metodo] = (acumulado[p.metodo] || 0) + m;
    }
    pagos = Object.entries(acumulado).map(([metodo, monto]) => ({ metodo, monto }));
    const suma = pagos.reduce((s, p) => s + p.monto, 0);
    if (suma !== total) throw new HttpError(400, `Los pagos mixtos suman ${suma} y el total es ${total}.`);
    montoRecibido = suma;
  } else {
    pagos = [{ metodo, monto: total }];
    if (metodo === 'efectivo') {
      montoRecibido = body.monto_recibido ? entero(body.monto_recibido, 'monto recibido') : total;
      if (montoRecibido < total) throw new HttpError(400, 'El efectivo recibido es menor que el total.');
      cambio = montoRecibido - total;
    } else {
      montoRecibido = total;
    }
  }
  return { metodo, pagos, montoRecibido, cambio };
}

export function obtenerVenta(id) {
  const venta = db
    .prepare(`SELECT v.*, u.nombre AS usuario_nombre, c.nombre AS cliente_nombre
              FROM ventas v JOIN usuarios u ON u.id = v.usuario_id
              LEFT JOIN clientes_fiado c ON c.id = v.cliente_fiado_id WHERE v.id = ?`)
    .get(id);
  if (!venta) throw new HttpError(404, 'Venta no encontrada.');
  venta.pagos = JSON.parse(venta.detalle_pagos_json || '[]');
  venta.detalles = db
    .prepare(`SELECT d.*, p.tipo_venta,
                COALESCE((SELECT SUM(dd.cantidad) FROM detalle_devoluciones dd WHERE dd.detalle_venta_id = d.id), 0) AS cantidad_devuelta,
                COALESCE((SELECT SUM(dd.subtotal) FROM detalle_devoluciones dd WHERE dd.detalle_venta_id = d.id), 0) AS subtotal_devuelto
              FROM detalle_ventas d LEFT JOIN productos p ON p.id = d.producto_id
              WHERE d.venta_id = ? ORDER BY d.id`)
    .all(id)
    .map((d) => {
      const cantidad_devuelta = redondear3(d.cantidad_devuelta || 0);
      const cantidad_disponible = Math.max(0, redondear3(d.cantidad - cantidad_devuelta));
      return { ...d, cantidad_devuelta, cantidad_disponible };
    });

  const devoluciones = db
    .prepare(`SELECT dv.*, u.nombre AS usuario_nombre, cc.nombre AS cliente_cambio_nombre
              FROM devoluciones dv JOIN usuarios u ON u.id = dv.usuario_id
              LEFT JOIN clientes_fiado cc ON cc.id = dv.cliente_cambio_id
              WHERE dv.venta_id = ? ORDER BY dv.id DESC`)
    .all(id);
  const detDevs = db
    .prepare(`SELECT dd.*, p.tipo_venta
              FROM detalle_devoluciones dd
              JOIN devoluciones dv ON dv.id = dd.devolucion_id
              LEFT JOIN productos p ON p.id = dd.producto_id
              WHERE dv.venta_id = ? ORDER BY dd.id`)
    .all(id);
  const detCambios = db
    .prepare(`SELECT dc.*, p.tipo_venta
              FROM detalle_cambios dc
              JOIN devoluciones dv ON dv.id = dc.devolucion_id
              LEFT JOIN productos p ON p.id = dc.producto_id
              WHERE dv.venta_id = ? ORDER BY dc.id`)
    .all(id);
  const porDev = new Map();
  for (const dd of detDevs) {
    if (!porDev.has(dd.devolucion_id)) porDev.set(dd.devolucion_id, []);
    porDev.get(dd.devolucion_id).push(dd);
  }
  const cambiosPorDev = new Map();
  for (const dc of detCambios) {
    if (!cambiosPorDev.has(dc.devolucion_id)) cambiosPorDev.set(dc.devolucion_id, []);
    cambiosPorDev.get(dc.devolucion_id).push(dc);
  }
  venta.devoluciones = devoluciones.map((dv) => ({
    ...dv,
    total_cambio: dv.total_cambio || 0,
    diferencia: (dv.total_cambio || 0) - dv.total_devuelto,
    detalles: porDev.get(dv.id) || [],
    items_cambio: cambiosPorDev.get(dv.id) || [],
  }));
  venta.total_devuelto = venta.devoluciones.reduce((s, dv) => s + dv.total_devuelto, 0);
  venta.total_cambios = venta.devoluciones.reduce((s, dv) => s + (dv.total_cambio || 0), 0);
  venta.total_neto = Math.max(0, venta.total - venta.total_devuelto + venta.total_cambios);
  venta.devuelta_completa = venta.detalles.length > 0 && venta.detalles.every((d) => d.cantidad_disponible <= 0);
  return venta;
}

export function crearVenta(body, usuario) {
  const turno = exigirTurnoAbierto();
  const lineas = construirLineas(body.items);
  const subtotal = lineas.reduce((s, l) => s + l.subtotal, 0);
  const descuento = entero(body.descuento || 0, 'descuento');
  if (descuento > subtotal) throw new HttpError(400, 'El descuento no puede superar el subtotal.');
  const total = subtotal - descuento;
  if (total <= 0) throw new HttpError(400, 'El total de la venta debe ser mayor a cero.');
  const { metodo, pagos, montoRecibido, cambio } = construirPagos(body, total);

  const montoFiado = pagos.filter((p) => p.metodo === 'fiado').reduce((s, p) => s + p.monto, 0);
  let clienteId = body.cliente_fiado_id ? Number(body.cliente_fiado_id) : null;
  if (montoFiado > 0) {
    if (!clienteId) throw new HttpError(400, 'Seleccione el cliente al que se le fía.');
    const c = stmts.cliente.get(clienteId);
    if (!c || !c.activo) throw new HttpError(400, 'Cliente de fiado no válido.');
    const nuevoSaldo = c.saldo_actual + montoFiado;
    if (c.cupo_maximo > 0 && nuevoSaldo > c.cupo_maximo && !body.forzar_cupo) {
      throw new HttpError(409, `${c.nombre} supera su cupo: debe ${c.saldo_actual}, cupo ${c.cupo_maximo}, quedaría en ${nuevoSaldo}.`, {
        codigo: 'CUPO_EXCEDIDO', saldo_actual: c.saldo_actual, cupo_maximo: c.cupo_maximo, nuevo_saldo: nuevoSaldo,
      });
    }
  } else if (clienteId && !stmts.cliente.get(clienteId)) {
    clienteId = null;
  }

  const ejecutar = db.transaction(() => {
    const ventaId = stmts.insVenta.run({
      turno_id: turno.id, usuario_id: usuario.id, cliente_fiado_id: clienteId,
      subtotal, descuento, total, metodo_pago: metodo,
      detalle_pagos_json: JSON.stringify(pagos), monto_recibido: montoRecibido, cambio,
    }).lastInsertRowid;
    const ticket = `T-${String(ventaId).padStart(5, '0')}`;
    stmts.setTicket.run(ticket, ventaId);
    for (const l of lineas) {
      stmts.insDetalle.run(ventaId, l.producto_id, l.nombre, l.cantidad, l.precio_unitario, l.costo_unitario, l.subtotal);
      if (l.producto_id) {
        moverStock(l.producto_id, 'salida_venta', l.cantidad, { referenciaId: ventaId, motivo: `Venta ${ticket}`, usuarioId: usuario.id });
      }
    }
    if (montoFiado > 0) stmts.sumarSaldo.run(montoFiado, clienteId);
    return ventaId;
  });
  return obtenerVenta(ejecutar());
}

export function anularVenta(id, body, usuario) {
  const motivo = texto(body.motivo, 'motivo de anulación', { requerido: true, max: 200 });
  const admin = buscarUsuarioPorPin(db, String(body.pin_admin || ''), true);
  if (!admin) throw new HttpError(403, 'PIN de administrador incorrecto.');

  const ejecutar = db.transaction(() => {
    const venta = obtenerVenta(id);
    if (venta.estado === 'anulada') throw new HttpError(409, 'La venta ya estaba anulada.');
    if (venta.devoluciones.length > 0) {
      throw new HttpError(409, 'Esta venta ya tiene devoluciones registradas. Use "Devolver" para devolver los productos restantes.');
    }
    db.prepare("UPDATE ventas SET estado = 'anulada', motivo_anulacion = ? WHERE id = ?")
      .run(`${motivo} (autorizó: ${admin.nombre})`, id);
    for (const d of venta.detalles) {
      if (d.producto_id) {
        moverStock(d.producto_id, 'devolucion_anulacion', d.cantidad, {
          referenciaId: id, motivo: `Anulación ${venta.numero_ticket}: ${motivo}`, usuarioId: usuario.id,
        });
      }
    }
    const montoFiado = venta.pagos.filter((p) => p.metodo === 'fiado').reduce((s, p) => s + p.monto, 0);
    if (montoFiado > 0 && venta.cliente_fiado_id) stmts.sumarSaldo.run(-montoFiado, venta.cliente_fiado_id);
  });
  ejecutar();
  return obtenerVenta(id);
}

export function registrarDevolucion(ventaId, body, usuario) {
  const metodo = body.metodo_reembolso || 'efectivo';
  if (!METODOS_REEMBOLSO.includes(metodo)) throw new HttpError(400, 'Método de pago/reembolso inválido.');
  const reintegrarStock = body.reintegrar_stock === undefined ? true : Boolean(body.reintegrar_stock);
  const motivo = texto(body.motivo, 'motivo de devolución', { max: 200 });

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, 'Seleccione al menos un producto para devolver.');
  }

  // Agrupar cantidades si se repite el mismo detalle_venta_id
  const solicitados = new Map();
  for (const it of body.items) {
    const detId = Number(it.detalle_venta_id);
    if (!Number.isInteger(detId) || detId <= 0) throw new HttpError(400, 'Ítem de devolución inválido.');
    const cant = numero(it.cantidad, 'cantidad a devolver', { min: 0.001 });
    solicitados.set(detId, redondear3((solicitados.get(detId) || 0) + cant));
  }

  // Productos nuevos opcionales (cuando es cambio de producto)
  const itemsCambioRaw = Array.isArray(body.items_cambio) ? body.items_cambio : [];
  const lineasCambio = itemsCambioRaw.length > 0 ? construirLineas(itemsCambioRaw) : [];
  const totalCambio = lineasCambio.reduce((s, l) => s + l.subtotal, 0);

  const ejecutar = db.transaction(() => {
    const venta = obtenerVenta(ventaId);
    if (venta.estado !== 'completada') {
      throw new HttpError(409, 'No se pueden registrar devoluciones sobre una venta anulada.');
    }
    if (venta.devuelta_completa) {
      throw new HttpError(409, 'Todos los productos de esta venta ya fueron devueltos.');
    }

    const detallesPorId = new Map(venta.detalles.map((d) => [d.id, d]));

    const lineas = [];
    for (const [detId, rawCant] of solicitados.entries()) {
      const d = detallesPorId.get(detId);
      if (!d) throw new HttpError(400, 'Uno de los ítems seleccionados no pertenece a esta venta.');
      if (d.cantidad_disponible <= 0) {
        throw new HttpError(409, `"${d.nombre_producto_snapshot}" ya fue devuelto por completo.`);
      }
      if (rawCant > d.cantidad_disponible + 0.0005) {
        throw new HttpError(400, `No puede devolver más de ${d.cantidad_disponible} de "${d.nombre_producto_snapshot}".`);
      }
      const cant = rawCant > d.cantidad_disponible ? d.cantidad_disponible : rawCant;
      const esCompletoLinea = Math.abs(cant - d.cantidad_disponible) <= 0.0005;
      const subtotalRestanteLinea = Math.max(0, d.subtotal - (d.subtotal_devuelto || 0));
      const subLinea = esCompletoLinea
        ? subtotalRestanteLinea
        : Math.min(subtotalRestanteLinea, Math.round(cant * d.precio_unitario));
      lineas.push({ d, cantidad: redondear3(cant), subtotal: subLinea });
    }

    const sumaLineas = lineas.reduce((s, l) => s + l.subtotal, 0);
    const restanteTotalVenta = Math.max(0, venta.total - venta.total_devuelto);
    const devolviendoTodoRestante = venta.detalles.every((d) => {
      const l = lineas.find((x) => x.d.id === d.id);
      return d.cantidad_disponible - (l ? l.cantidad : 0) <= 0.0005;
    });

    let totalDevuelto;
    if (devolviendoTodoRestante) {
      totalDevuelto = restanteTotalVenta;
    } else if (venta.descuento > 0 && venta.subtotal > 0) {
      const descProp = Math.round(sumaLineas * (venta.descuento / venta.subtotal));
      totalDevuelto = Math.min(restanteTotalVenta, Math.max(0, sumaLineas - descProp));
    } else {
      totalDevuelto = Math.min(restanteTotalVenta, sumaLineas);
    }

    // diferencia > 0: cliente paga excedente; diferencia < 0: tienda devuelve dinero; diferencia === 0: cambio mano a mano
    const diferencia = totalCambio - totalDevuelto;
    let clienteCambioId = null;

    if (diferencia !== 0 && metodo === 'fiado') {
      if (diferencia < 0) {
        if (!venta.cliente_fiado_id) {
          throw new HttpError(400, 'Esta venta no está asociada a un cliente de fiado.');
        }
        clienteCambioId = venta.cliente_fiado_id;
      } else {
        clienteCambioId = body.cliente_fiado_id ? Number(body.cliente_fiado_id) : venta.cliente_fiado_id;
        if (!clienteCambioId) {
          throw new HttpError(400, 'Seleccione el cliente al que se le fía el excedente del cambio.');
        }
        const c = stmts.cliente.get(clienteCambioId);
        if (!c || !c.activo) throw new HttpError(400, 'Cliente de fiado no válido.');
      }
    }

    const turno = diferencia !== 0 && metodo === 'efectivo' ? exigirTurnoAbierto() : turnoAbierto();

    const devolucionId = stmts.insDevolucion.run(
      ventaId,
      turno ? turno.id : null,
      usuario.id,
      totalDevuelto,
      totalCambio,
      clienteCambioId,
      metodo,
      reintegrarStock ? 1 : 0,
      motivo || null
    ).lastInsertRowid;

    const etiqueta = lineasCambio.length > 0 ? 'Cambio' : 'Devolución';

    for (const l of lineas) {
      stmts.insDetalleDevolucion.run(
        devolucionId,
        l.d.id,
        l.d.producto_id,
        l.d.nombre_producto_snapshot,
        l.cantidad,
        l.d.precio_unitario,
        l.d.costo_unitario,
        l.subtotal
      );
      if (reintegrarStock && l.d.producto_id) {
        moverStock(l.d.producto_id, 'devolucion_anulacion', l.cantidad, {
          referenciaId: ventaId,
          motivo: `${etiqueta} ${venta.numero_ticket}${motivo ? ': ' + motivo : ''}`,
          usuarioId: usuario.id,
        });
      }
    }

    for (const lc of lineasCambio) {
      stmts.insDetalleCambio.run(
        devolucionId,
        lc.producto_id,
        lc.nombre,
        lc.cantidad,
        lc.precio_unitario,
        lc.costo_unitario,
        lc.subtotal
      );
      if (lc.producto_id) {
        moverStock(lc.producto_id, 'salida_venta', lc.cantidad, {
          referenciaId: ventaId,
          motivo: `Cambio ${venta.numero_ticket}${motivo ? ': ' + motivo : ''}`,
          usuarioId: usuario.id,
        });
      }
    }

    if (diferencia !== 0 && metodo === 'fiado' && clienteCambioId) {
      stmts.sumarSaldo.run(diferencia, clienteCambioId);
    }

    return devolucionId;
  });

  const devolucionId = ejecutar();
  const venta = obtenerVenta(ventaId);
  const devolucion = venta.devoluciones.find((dv) => dv.id === Number(devolucionId)) || null;
  return { devolucion, venta };
}

export function registrarAbono(clienteId, body, usuario) {
  const monto = entero(body.monto, 'monto', { min: 1 });
  const metodo = body.metodo_pago || 'efectivo';
  if (!METODOS_ABONO.includes(metodo)) throw new HttpError(400, 'Método de pago del abono inválido.');
  const observaciones = texto(body.observaciones, 'observaciones', { max: 200 });

  const ejecutar = db.transaction(() => {
    const turno = exigirTurnoAbierto();
    const c = stmts.cliente.get(clienteId);
    if (!c) throw new HttpError(404, 'Cliente no encontrado.');
    if (c.saldo_actual <= 0) throw new HttpError(400, `${c.nombre} no tiene deuda pendiente.`);
    if (monto > c.saldo_actual) throw new HttpError(400, `El abono supera la deuda actual (${c.saldo_actual}).`);
    const abonoId = db
      .prepare(`INSERT INTO abonos_fiado (cliente_id, turno_id, usuario_id, monto, metodo_pago, observaciones) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(clienteId, turno.id, usuario.id, monto, metodo, observaciones || null).lastInsertRowid;
    stmts.sumarSaldo.run(-monto, clienteId);
    return abonoId;
  });
  const abonoId = ejecutar();
  return {
    abono: db.prepare('SELECT * FROM abonos_fiado WHERE id = ?').get(abonoId),
    cliente: stmts.cliente.get(clienteId),
  };
}
