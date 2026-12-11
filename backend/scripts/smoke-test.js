// Prueba de humo de la API: levanta el servidor con una BD temporal y recorre el flujo completo.
// Uso: npm run smoke   (no toca backend/data/pos.db)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}/api`;
const DB = path.join(os.tmpdir(), `pos-smoke-${Date.now()}.db`);

let ok = 0;
function check(cond, msg) {
  if (!cond) throw new Error(`FALLÓ: ${msg}`);
  ok++;
  console.log(`  ✔ ${msg}`);
}

async function api(method, url, body, token, esperado = [200, 201]) {
  const r = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!esperado.includes(r.status)) throw new Error(`${method} ${url} -> ${r.status}: ${JSON.stringify(data)}`);
  return { status: r.status, data };
}

const server = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
  env: { ...process.env, PORT: String(PORT), POS_DB_PATH: DB },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', (d) => (logs += d));
server.stderr.on('data', (d) => (logs += d));

async function esperarServidor() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${BASE}/salud`); if (r.ok) return; } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('El servidor no arrancó:\n' + logs);
}

try {
  await esperarServidor();
  console.log('Servidor de prueba arriba. Ejecutando flujo...');

  const salud = (await api('GET', '/salud')).data;
  check(salud.journal_mode === 'wal' && salud.foreign_keys === 1, 'SQLite en modo WAL con foreign_keys activas');
  check(salud.productos === 12, 'Seed con 12 productos');

  await api('POST', '/auth/login', { pin: '9999' }, null, [401]);
  check(true, 'PIN incorrecto rechazado');
  const admin = (await api('POST', '/auth/login', { pin: '1234' })).data;
  const cajero = (await api('POST', '/auth/login', { pin: '0000' })).data;
  check(admin.usuario.rol === 'admin' && cajero.usuario.rol === 'cajero', 'Login admin (1234) y cajero (0000)');
  const T = cajero.token;
  const A = admin.token;

  await api('GET', '/reportes/resumen', null, T, [403]);
  check(true, 'Cajero no puede ver reportes');

  const config = (await api('GET', '/configuracion')).data;
  check(config.nombre === 'Mi Tienda', 'Nombre por defecto "Mi Tienda"');

  const productos = (await api('GET', '/productos', null, T)).data;
  const coca = productos.find((p) => p.codigo_barras === '7702535011119');
  const huevo = productos.find((p) => p.nombre === 'Huevo AA');
  const queso = productos.find((p) => p.nombre === 'Queso campesino');
  check(coca && huevo?.es_acceso_rapido && queso?.tipo_venta === 'peso_gramos', 'Productos seed (código, acceso rápido, peso)');

  const cats = (await api('GET', '/categorias', null, T)).data;
  check(cats.length === 6, '6 categorías de tienda de barrio');

  await api('POST', '/ventas', { items: [{ producto_id: coca.id, cantidad: 1 }], metodo_pago: 'efectivo' }, T, [409]);
  check(true, 'Venta bloqueada sin turno abierto');

  const turno = (await api('POST', '/turnos/abrir', { monto_base: 100000 }, T)).data;
  check(turno.turno.estado === 'abierto', 'Turno abierto con base $100.000');

  await api('PATCH', '/turnos/actual/base', { monto_base: 120000, motivo: 'Error' }, T, [403]);
  check(true, 'Cajero no puede ajustar base del turno');
  await api('PATCH', '/turnos/actual/base', { monto_base: 120000 }, A, [400]);
  check(true, 'Ajuste de base sin motivo rechazado');
  await api('PATCH', '/turnos/actual/base', { monto_base: 100000, motivo: 'Sin cambio' }, A, [400]);
  check(true, 'Ajuste de base sin cambio rechazado');
  const baseAjustada = (await api('PATCH', '/turnos/actual/base', { monto_base: 120000, motivo: 'Error al digitar' }, A)).data;
  check(baseAjustada.totales.monto_base === 120000 && baseAjustada.totales.total_efectivo_esperado === 120000 && baseAjustada.turno.observaciones.includes('Error al digitar'), 'Admin ajusta base del turno a $120.000 con registro');

  const porCodigo = (await api('GET', '/productos/codigo/7702535011119', null, T)).data;
  check(porCodigo.id === coca.id, 'Búsqueda por código de barras');

  const v1 = (await api('POST', '/ventas', {
    items: [
      { producto_id: coca.id, cantidad: 2 },
      { producto_id: huevo.id, cantidad: 6 },
      { producto_id: queso.id, monto: 4000 },
      { producto_id: null, nombre: 'Varios', monto: 1500 },
    ],
    metodo_pago: 'efectivo', monto_recibido: 20000,
  }, T)).data;
  check(v1.numero_ticket === 'T-00001', 'Ticket consecutivo T-00001');
  check(v1.total === 6000 + 4200 + 4000 + 1500, `Total correcto (${v1.total})`);
  check(v1.cambio === 20000 - v1.total, `Cambio correcto (${v1.cambio})`);
  const quesoDet = v1.detalles.find((d) => d.producto_id === queso.id);
  check(quesoDet.cantidad === 0.25, '$4.000 de queso a $16.000/lb = 0,25 lb');

  const coca2 = (await api('GET', `/productos/${coca.id}`, null, T)).data;
  const queso2 = (await api('GET', `/productos/${queso.id}`, null, T)).data;
  check(coca2.stock_actual === coca.stock_actual - 2, 'Stock Coca-Cola descontado');
  check(queso2.stock_actual === 9.75, 'Stock queso descontado en fracción');

  const clientes = (await api('GET', '/clientes', null, T)).data;
  const marta = clientes.find((c) => c.nombre.startsWith('Marta'));
  const v2 = (await api('POST', '/ventas', {
    items: [{ producto_id: huevo.id, cantidad: 30 }], metodo_pago: 'fiado', cliente_fiado_id: marta.id,
  }, T)).data;
  const marta2 = (await api('GET', `/clientes/${marta.id}`, null, T)).data.cliente;
  check(v2.total === 21000 && marta2.saldo_actual === 21000, 'Venta fiada suma al saldo del cliente');

  const exceso = await api('POST', '/ventas', {
    items: [{ producto_id: coca.id, cantidad: 30 }], metodo_pago: 'fiado', cliente_fiado_id: marta.id,
  }, T, [409]);
  check(exceso.data.codigo === 'CUPO_EXCEDIDO', 'Alerta de cupo excedido');

  const mixta = (await api('POST', '/ventas', {
    items: [{ producto_id: coca.id, cantidad: 1 }, { producto_id: huevo.id, cantidad: 2 }],
    metodo_pago: 'mixto', pagos: [{ metodo: 'efectivo', monto: 2000 }, { metodo: 'nequi', monto: 2400 }],
  }, T)).data;
  check(mixta.pagos.length === 2, 'Venta con pago mixto (efectivo + Nequi)');

  const abono = (await api('POST', `/clientes/${marta.id}/abonos`, { monto: 10000, metodo_pago: 'nequi' }, T)).data;
  check(abono.cliente.saldo_actual === 11000, 'Abono de $10.000 por Nequi descuenta la deuda');
  await api('POST', `/clientes/${marta.id}/abonos`, { monto: 5000, metodo_pago: 'efectivo' }, T);

  const huevoAntes = (await api('GET', `/productos/${huevo.id}`, null, T)).data.stock_actual;
  const entrada = (await api('POST', '/inventario/entrada', {
    producto_id: huevo.id, modo: 'empaques', cantidad: 2, nuevo_costo_unitario: 550, proveedor: 'Avícola El Gallo',
  }, T)).data;
  check(entrada.unidades_ingresadas === 60 && entrada.stock_nuevo === huevoAntes + 60, 'Entrada 2 cubetas x 30 = +60 huevos');
  check(entrada.producto.precio_costo === 550, 'Costo actualizado por el proveedor');

  await api('POST', '/inventario/ajuste', { producto_id: coca.id, modo: 'conteo', stock_nuevo: 30 }, A, [400]);
  check(true, 'Ajuste sin motivo rechazado');
  const ajuste = (await api('POST', '/inventario/ajuste', { producto_id: coca.id, modo: 'conteo', stock_nuevo: 30, motivo: 'Conteo físico' }, A)).data;
  check(ajuste.stock_nuevo === 30, 'Ajuste por conteo físico');

  const egreso = (await api('POST', '/turnos/egresos', { concepto: 'Pago camión de la leche', monto: 30000 }, T)).data;
  check(egreso.totales.total_egresos === 30000, 'Egreso de caja registrado');

  await api('POST', `/ventas/${v1.id}/anular`, { motivo: 'Error', pin_admin: '0000' }, T, [403]);
  check(true, 'Anulación rechazada con PIN de cajero');
  const anulada = (await api('POST', `/ventas/${v2.id}/anular`, { motivo: 'Cliente devolvió', pin_admin: '1234' }, T)).data;
  const marta3 = (await api('GET', `/clientes/${marta.id}`, null, T)).data.cliente;
  check(anulada.estado === 'anulada' && marta3.saldo_actual === 6000 - 21000, 'Anulación de venta fiada reversa el saldo (queda saldo a favor)');

  const kardex = (await api('GET', `/kardex?producto_id=${huevo.id}`, null, T)).data;
  const tipos = new Set(kardex.map((k) => k.tipo));
  check(['salida_venta', 'entrada_compra', 'devolucion_anulacion'].every((t) => tipos.has(t)), 'Kardex de huevo con salida, entrada y devolución');

  // --- Devoluciones parciales sobre ventas ya realizadas ---
  const cocaDetV1 = v1.detalles.find((d) => d.producto_id === coca.id);
  const quesoDetV1 = v1.detalles.find((d) => d.producto_id === queso.id);
  const cocaAntesDev = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  const quesoAntesDev = (await api('GET', `/productos/${queso.id}`, null, T)).data.stock_actual;

  // Rechazar devolución sobre venta anulada
  await api('POST', `/ventas/${v2.id}/devoluciones`, {
    items: [{ detalle_venta_id: v2.detalles[0].id, cantidad: 1 }],
    metodo_reembolso: 'efectivo',
  }, T, [409]);
  check(true, 'Devolución sobre venta anulada rechazada');

  // Devolver 1 de 2 Coca-Colas + 0.1 lb de queso con reintegro de stock en efectivo
  const dev1 = (await api('POST', `/ventas/${v1.id}/devoluciones`, {
    items: [
      { detalle_venta_id: cocaDetV1.id, cantidad: 1 },
      { detalle_venta_id: quesoDetV1.id, cantidad: 0.1 },
    ],
    metodo_reembolso: 'efectivo',
    reintegrar_stock: true,
    motivo: 'Cliente cambió de opinión',
  }, T)).data;
  const cocaDespDev = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  const quesoDespDev = (await api('GET', `/productos/${queso.id}`, null, T)).data.stock_actual;
  check(dev1.devolucion.total_devuelto === 3000 + 1600, `Devolución parcial registrada ($${dev1.devolucion.total_devuelto})`);
  check(cocaDespDev === cocaAntesDev + 1 && quesoDespDev === Math.round((quesoAntesDev + 0.1) * 1000) / 1000, 'Stock reintegrado en devolución parcial (unidad y fracción)');
  check(dev1.venta.detalles.find((d) => d.id === cocaDetV1.id).cantidad_disponible === 1, 'Cantidad disponible actualizada en detalle de venta');

  // Rechazar devolver más de lo disponible
  await api('POST', `/ventas/${v1.id}/devoluciones`, {
    items: [{ detalle_venta_id: cocaDetV1.id, cantidad: 2 }],
    metodo_reembolso: 'efectivo',
  }, T, [400]);
  check(true, 'Devolución superior a lo disponible rechazada');

  // Rechazar anular venta que ya tiene devoluciones
  await api('POST', `/ventas/${v1.id}/anular`, { motivo: 'Prueba', pin_admin: '1234' }, T, [409]);
  check(true, 'Anulación bloqueada en venta con devoluciones previas');

  // Devolución sin reintegro de stock (ej. producto dañado)
  const huevoDetV1 = v1.detalles.find((d) => d.producto_id === huevo.id);
  const huevoAntesDanado = (await api('GET', `/productos/${huevo.id}`, null, T)).data.stock_actual;
  const dev2 = (await api('POST', `/ventas/${v1.id}/devoluciones`, {
    items: [{ detalle_venta_id: huevoDetV1.id, cantidad: 2 }],
    metodo_reembolso: 'nequi',
    reintegrar_stock: false,
    motivo: 'Huevos rotos',
  }, T)).data;
  const huevoDespDanado = (await api('GET', `/productos/${huevo.id}`, null, T)).data.stock_actual;
  check(dev2.devolucion.total_devuelto === 1400 && huevoDespDanado === huevoAntesDanado, 'Devolución sin reintegro (dañado) no suma stock');

  // Devolución sobre venta fiada descontando deuda del cliente
  const jhon = clientes.find((c) => c.nombre.startsWith('Jhon'));
  const vFiada = (await api('POST', '/ventas', {
    items: [{ producto_id: coca.id, cantidad: 3 }],
    metodo_pago: 'fiado',
    cliente_fiado_id: jhon.id,
  }, T)).data;
  const cocaAntesFiadoDev = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  const devFiado = (await api('POST', `/ventas/${vFiada.id}/devoluciones`, {
    items: [{ detalle_venta_id: vFiada.detalles[0].id, cantidad: 1 }],
    metodo_reembolso: 'fiado',
    reintegrar_stock: true,
    motivo: 'Llevó de más',
  }, T)).data;
  const jhonInfo = (await api('GET', `/clientes/${jhon.id}`, null, T)).data;
  const jhonDesp = jhonInfo.cliente;
  const cocaDespFiadoDev = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  check(devFiado.devolucion.total_devuelto === 3000 && jhonDesp.saldo_actual === 6000 && cocaDespFiadoDev === cocaAntesFiadoDev + 1, 'Devolución a fiado descuenta deuda y devuelve stock');
  check(
    jhonInfo.ventas[0]?.detalles?.length === 1 &&
      jhonInfo.ventas[0].detalles[0].nombre_producto_snapshot === coca.nombre &&
      jhonInfo.ventas[0].detalles[0].cantidad === 3 &&
      jhonInfo.ventas[0].detalles[0].cantidad_devuelta === 1,
    'Detalle de fiado incluye productos uno por uno con cantidades y devoluciones'
  );

  // --- Cambio por otro producto (con excedente y sin diferencia) ---
  const leche = productos.find((p) => p.nombre.startsWith('Leche'));
  const pan = productos.find((p) => p.nombre.startsWith('Pan'));
  const cocaAntesCambio = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  const lecheAntesCambio = (await api('GET', `/productos/${leche.id}`, null, T)).data.stock_actual;
  // En v1 queda 1 Coca-Cola ($3.000); el cliente la cambia por 1 Leche ($4.600) y paga $1.600 extra en efectivo
  const cambioMas = (await api('POST', `/ventas/${v1.id}/devoluciones`, {
    items: [{ detalle_venta_id: cocaDetV1.id, cantidad: 1 }],
    items_cambio: [{ producto_id: leche.id, cantidad: 1 }],
    metodo_reembolso: 'efectivo',
    reintegrar_stock: true,
    motivo: 'Cambio de gaseosa por leche',
  }, T)).data;
  const cocaDespCambio = (await api('GET', `/productos/${coca.id}`, null, T)).data.stock_actual;
  const lecheDespCambio = (await api('GET', `/productos/${leche.id}`, null, T)).data.stock_actual;
  check(
    cambioMas.devolucion.total_devuelto === 3000 &&
      cambioMas.devolucion.total_cambio === 4600 &&
      cambioMas.devolucion.diferencia === 1600 &&
      cambioMas.devolucion.items_cambio.length === 1,
    'Cambio por producto más caro cobra excedente (+$1.600)'
  );
  check(
    cocaDespCambio === cocaAntesCambio + 1 && lecheDespCambio === lecheAntesCambio - 1,
    'Stock actualizado en cambio (+1 devuelto, -1 nuevo)'
  );

  // Cambio mano a mano ($0 diferencia): en mixta devuelve 1 Coca ($3.000) y lleva 3 panes ($3.000)
  const cocaMixtaDet = mixta.detalles.find((d) => d.producto_id === coca.id);
  const panAntesCambio = (await api('GET', `/productos/${pan.id}`, null, T)).data.stock_actual;
  const cambioIgual = (await api('POST', `/ventas/${mixta.id}/devoluciones`, {
    items: [{ detalle_venta_id: cocaMixtaDet.id, cantidad: 1 }],
    items_cambio: [{ producto_id: pan.id, cantidad: 3 }],
    metodo_reembolso: 'efectivo',
    reintegrar_stock: true,
    motivo: 'Cambio igual valor',
  }, T)).data;
  const panDespCambio = (await api('GET', `/productos/${pan.id}`, null, T)).data.stock_actual;
  check(
    cambioIgual.devolucion.diferencia === 0 && panDespCambio === panAntesCambio - 3,
    'Cambio del mismo valor ($0 diferencia) solo mueve stock sin alterar caja'
  );

  const resumen = (await api('GET', '/turnos/actual', null, T)).data;
  const esperado = 120000 + v1.total + 2000 + 5000 - 30000 - 4600 + 1600;
  const vendidoSoloEfectivo = v1.total + 2000 - 4600 + 1600;
  check(resumen.totales.total_efectivo_esperado === esperado, `Efectivo esperado del turno ${esperado} (descuenta devolución y suma excedente de cambio)`);
  check(resumen.totales.total_excedentes_efectivo === 1600, 'Excedente en efectivo por cambio registrado ($1.600)');
  check(resumen.total_vendido === vendidoSoloEfectivo, `Total vendido en turno es solo efectivo (${vendidoSoloEfectivo}, sin transferencias ni fiado)`);
  check(resumen.totales.total_devoluciones === 4600 + 1400 + 3000 && resumen.totales.total_devoluciones_efectivo === 4600, 'Totales de devoluciones en turno');
  check(resumen.abonos_por_metodo.nequi === 10000 && resumen.totales.total_abonos_efectivo === 5000, 'Abonos separados: efectivo ($5.000) vs transferencia ($10.000)');

  const cierre = (await api('POST', '/turnos/cerrar', { efectivo_contado: esperado - 500 }, T)).data;
  check(cierre.turno.estado === 'cerrado' && cierre.turno.diferencia === -500, 'Cierre de turno con faltante de $500');

  const rep = (await api('GET', '/reportes/resumen', null, A)).data;
  check(
    rep.num_ventas === 2 &&
      rep.total_vendido === vendidoSoloEfectivo &&
      rep.total_abonos === 5000 &&
      rep.total_abonos_transferencia === 10000 &&
      rep.total_recaudado === vendidoSoloEfectivo + 5000 &&
      rep.devoluciones.n === 5 &&
      rep.devoluciones.total === 9000 &&
      rep.devoluciones.excedentes === 1600,
    'Reporte del día muestra solo efectivo incluyendo excedente de cambio (sin transferencias ni fiado)'
  );
  check(rep.ganancia_bruta > 0, `Ganancia bruta estimada ${rep.ganancia_bruta}`);
  check(
    rep.valor_inventario.productos_con_stock > 0 &&
      rep.valor_inventario.valor_venta > rep.valor_inventario.valor_costo &&
      rep.valor_inventario.ganancia_potencial === rep.valor_inventario.valor_venta - rep.valor_inventario.valor_costo,
    `Valor del inventario en stock: venta $${rep.valor_inventario.valor_venta} / costo $${rep.valor_inventario.valor_costo}`
  );

  const csv = await fetch(`${BASE}/ventas/exportar/csv`, { headers: { Authorization: `Bearer ${A}` } }).then((r) => r.text());
  check(csv.includes('T-00001'), 'Exportación de ventas a CSV');
  const csvProd = await fetch(`${BASE}/productos/exportar/csv`, { headers: { Authorization: `Bearer ${A}` } }).then((r) => r.text());
  const imp = (await api('POST', '/productos/importar/csv', { csv: csvProd + '\r\n;Mazorca desgranada;Abarrotes;unidad;1500;2500;10;2;1;1;;1' }, A)).data;
  check(imp.creados === 1 && imp.actualizados === 12 && imp.errores.length === 0, 'Importación CSV (1 nuevo, 12 actualizados)');

  const nuevaConf = (await api('PUT', '/configuracion', { nombre: 'Tienda Doña Rosa' }, A)).data;
  check(nuevaConf.nombre === 'Tienda Doña Rosa', 'Nombre del negocio editable');

  const imp1 = (await api('POST', '/impresion/ticket', { venta_id: v1.id }, T)).data;
  check(imp1.ok === false && imp1.sin_impresora === true, 'Impresión ESC/POS sin impresora: respuesta limpia');

  const bk = (await api('POST', '/backup', null, A)).data;
  check(bk.ok && fs.existsSync(bk.ruta), `Copia de seguridad creada (${bk.archivo})`);
  fs.rmSync(bk.ruta, { force: true });

  console.log(`\nPRUEBA DE HUMO EXITOSA: ${ok} verificaciones correctas.`);
  process.exitCode = 0;
} catch (e) {
  console.error('\n' + e.message);
  console.error('--- logs del servidor ---\n' + logs);
  process.exitCode = 1;
} finally {
  server.kill();
  setTimeout(() => {
    for (const f of [DB, DB + '-wal', DB + '-shm']) fs.rmSync(f, { force: true });
  }, 500);
}
