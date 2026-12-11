// Ventas, anulaciones y abonos de fiado: todo dentro de transacciones atómicas SQLite.
import { db } from '../db.js';
import { HttpError, entero, numero, texto, redondear3 } from '../util.js';
import { exigirTurnoAbierto } from './turnos.js';
import { buscarUsuarioPorPin } from '../auth.js';

export const METODOS_VENTA = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado', 'mixto'];
const METODOS_PARCIALES = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado'];
export const METODOS_ABONO = ['efectivo', 'nequi', 'daviplata', 'transferencia'];

const stmts = {
  producto: db.prepare('SELECT * FROM productos WHERE id = ?'),
  insVenta: db.prepare(`INSERT INTO ventas
    (turno_id, usuario_id, cliente_fiado_id, subtotal, descuento, total, metodo_pago, detalle_pagos_json, monto_recibido, cambio)
    VALUES (@turno_id, @usuario_id, @cliente_fiado_id, @subtotal, @descuento, @total, @metodo_pago, @detalle_pagos_json, @monto_recibido, @cambio)`),
  setTicket: db.prepare('UPDATE ventas SET numero_ticket = ? WHERE id = ?'),
  insDetalle: db.prepare(`INSERT INTO detalle_ventas
    (venta_id, producto_id, nombre_producto_snapshot, cantidad, precio_unitario, costo_unitario, subtotal)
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
    .prepare(`SELECT d.*, p.tipo_venta FROM detalle_ventas d LEFT JOIN productos p ON p.id = d.producto_id
              WHERE d.venta_id = ? ORDER BY d.id`)
    .all(id);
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
