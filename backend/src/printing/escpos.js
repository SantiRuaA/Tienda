// Generador de comandos ESC/POS para impresoras térmicas (58mm = 32 col, 80mm = 48 col).
const ESC = 0x1b;
const GS = 0x1d;

// Mapa a página de códigos PC850 (Multilingual Latin I) para tildes y ñ.
const CP850 = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, '¿': 0xa8, '¡': 0xad,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, 'ü': 0x81, 'Ü': 0x9a, '°': 0xf8, '·': 0xfa,
};

function codificar(texto) {
  const bytes = [];
  for (const ch of String(texto ?? '').normalize('NFC')) {
    const code = ch.charCodeAt(0);
    if (code < 128) bytes.push(code);
    else if (CP850[ch] !== undefined) bytes.push(CP850[ch]);
    else {
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      bytes.push(base.charCodeAt(0) < 128 ? base.charCodeAt(0) : 0x3f);
    }
  }
  return bytes;
}

const fmt = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0, minimumFractionDigits: 0 });
export const pesos = (n) => fmt.format(Math.round(n || 0)).replace(/\s/g, ' ');

export const NOMBRES_METODO = {
  efectivo: 'Efectivo', nequi: 'Nequi', daviplata: 'Daviplata', transferencia: 'Transferencia',
  tarjeta: 'Tarjeta', fiado: 'Fiado', mixto: 'Mixto',
};

export class EscPos {
  constructor(ancho = '80mm') {
    this.cols = ancho === '58mm' ? 32 : 48;
    this.bytes = [ESC, 0x40, ESC, 0x74, 0x02]; // Inicializar + página de códigos PC850
  }
  raw(...b) { this.bytes.push(...b); return this; }
  align(a) { return this.raw(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0); }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  size(doble) { return this.raw(GS, 0x21, doble ? 0x11 : 0x00); }
  text(t) { this.bytes.push(...codificar(t)); return this; }
  line(t = '') { return this.text(t).raw(0x0a); }
  sep(c = '-') { return this.line(c.repeat(this.cols)); }
  /** Línea con texto a la izquierda y valor a la derecha. */
  par(izq, der, cols = this.cols) {
    izq = String(izq); der = String(der);
    const espacio = cols - der.length - 1;
    if (izq.length > espacio) {
      this.line(izq);
      return this.line(der.padStart(cols));
    }
    return this.line(izq.padEnd(cols - der.length) + der);
  }
  wrap(t) {
    const palabras = String(t).split(/\s+/);
    let actual = '';
    for (const p of palabras) {
      if ((actual + ' ' + p).trim().length > this.cols) { this.line(actual); actual = p; }
      else actual = (actual + ' ' + p).trim();
    }
    if (actual) this.line(actual);
    return this;
  }
  feed(n = 3) { return this.raw(ESC, 0x64, n); }
  cut() { return this.raw(GS, 0x56, 0x42, 0x00); }
  // Dispara pulso en Pin 2 (0x00) y Pin 5 (0x01) con 120ms para cubrir todos los modelos de cajón RJ11
  cajon() { return this.raw(ESC, 0x70, 0x00, 0x3c, 0x78, ESC, 0x70, 0x01, 0x3c, 0x78); }
  buffer() { return Buffer.from(this.bytes); }
}

function cantidadTexto(d, unidadPeso) {
  if (!d.producto_id) return '1';
  if (d.tipo_venta && d.tipo_venta !== 'unidad') {
    if (d.precio_unitario === d.subtotal && d.cantidad === 1) return '1';
    const u = unidadPeso === 'kilo' ? 'kg' : 'lb';
    return `${Number(d.cantidad).toLocaleString('es-CO', { maximumFractionDigits: 3 })} ${u}`;
  }
  return Number(d.cantidad).toLocaleString('es-CO', { maximumFractionDigits: 3 });
}

function fechaLegible(f) {
  const d = new Date(String(f).replace(' ', 'T'));
  return d.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
}

export function encabezado(p, config) {
  p.align('center').bold(true).size(true).wrap(config.nombre || 'Mi Tienda').size(false).bold(false);
  if (config.nit) p.line(`NIT: ${config.nit}`);
  if (config.direccion) p.wrap(config.direccion);
  if (config.telefono) p.line(`Tel: ${config.telefono}`);
  p.align('left').sep();
}

export function ticketVenta(venta, config, { abrirCajon = false } = {}) {
  const p = new EscPos(config.ancho_papel);
  if (abrirCajon) p.cajon();
  encabezado(p, config);
  p.par('Ticket:', venta.numero_ticket);
  p.par('Fecha:', fechaLegible(venta.fecha));
  p.par('Atendió:', venta.usuario_nombre || '');
  if (venta.cliente_nombre) p.par('Cliente:', venta.cliente_nombre);
  if (venta.estado === 'anulada') p.align('center').bold(true).line('*** VENTA ANULADA ***').bold(false).align('left');
  p.sep();
  for (const d of venta.detalles) {
    p.wrap(d.nombre_producto_snapshot);
    p.par(`  ${cantidadTexto(d, config.unidad_peso)} x ${pesos(d.precio_unitario)}`, pesos(d.subtotal));
    if (d.cantidad_devuelta > 0) {
      p.line(`  (Devuelto: ${cantidadTexto({ ...d, cantidad: d.cantidad_devuelta }, config.unidad_peso)})`);
    }
  }
  p.sep();
  p.par('Subtotal', pesos(venta.subtotal));
  if (venta.descuento > 0) p.par('Descuento', `-${pesos(venta.descuento)}`);
  p.bold(true).size(true).par('TOTAL', pesos(venta.total), Math.floor(p.cols / 2)).size(false).bold(false);
  if (venta.total_devuelto > 0 || venta.total_cambios > 0) {
    if (venta.total_devuelto > 0) p.par('Devoluciones', `-${pesos(venta.total_devuelto)}`);
    if (venta.total_cambios > 0) p.par('Cambios (nuevos)', `+${pesos(venta.total_cambios)}`);
    p.bold(true).par('TOTAL NETO', pesos(venta.total_neto ?? Math.max(0, venta.total - (venta.total_devuelto || 0) + (venta.total_cambios || 0)))).bold(false);
  }
  p.sep();
  for (const pg of venta.pagos || []) p.par(NOMBRES_METODO[pg.metodo] || pg.metodo, pesos(pg.monto));
  if (venta.metodo_pago === 'efectivo') {
    p.par('Recibido', pesos(venta.monto_recibido));
    p.bold(true).par('Cambio', pesos(venta.cambio)).bold(false);
  }
  p.sep();
  p.align('center');
  if (config.mensaje_pie_ticket) p.wrap(config.mensaje_pie_ticket);
  p.line('Documento no válido como factura');
  p.align('left').feed(4).cut();
  return p.buffer();
}

export function paginaPrueba(config) {
  const p = new EscPos(config.ancho_papel);
  encabezado(p, config);
  p.align('center').bold(true).line('PRUEBA DE IMPRESIÓN').bold(false);
  p.line(fechaLegible(new Date().toISOString()));
  p.line(`Papel: ${config.ancho_papel} (${p.cols} columnas)`);
  p.align('left').sep();
  p.par('Producto de ejemplo', pesos(12500));
  p.line('Tildes: áéíóú ñ Ñ ¿? ¡!');
  p.sep('=');
  p.align('center').line('¡La impresora funciona!').align('left').feed(4).cut();
  return p.buffer();
}

export function soloCajon() {
  const p = new EscPos();
  p.cajon();
  return p.buffer();
}
