// Conexión SQLite, esquema inicial y seed de la tienda de barrio.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPin } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = path.resolve(__dirname, '..');
export const ROOT_DIR = path.resolve(BACKEND_DIR, '..');
export const DATA_DIR = path.join(BACKEND_DIR, 'data');
export const BACKUPS_DIR = path.join(ROOT_DIR, 'backups');
export const DB_PATH = process.env.POS_DB_PATH || path.join(DATA_DIR, 'pos.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('synchronous = NORMAL');
db.pragma('busy_timeout = 5000');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','cajero')),
  pin_hash TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS categorias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#64748b'
);

CREATE TABLE IF NOT EXISTS productos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo_barras TEXT UNIQUE,
  nombre TEXT NOT NULL,
  categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  tipo_venta TEXT NOT NULL DEFAULT 'unidad' CHECK (tipo_venta IN ('unidad','peso_gramos','valor_libre')),
  precio_costo INTEGER NOT NULL DEFAULT 0,
  precio_venta INTEGER NOT NULL DEFAULT 0,
  stock_actual REAL NOT NULL DEFAULT 0,
  stock_minimo REAL NOT NULL DEFAULT 0,
  unidades_por_empaque INTEGER NOT NULL DEFAULT 1,
  es_acceso_rapido INTEGER NOT NULL DEFAULT 0 CHECK (es_acceso_rapido IN (0,1)),
  fecha_vencimiento TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_productos_nombre ON productos(nombre);
CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);

CREATE TABLE IF NOT EXISTS clientes_fiado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  telefono TEXT,
  apodo_referencia TEXT,
  cupo_maximo INTEGER NOT NULL DEFAULT 0,
  saldo_actual INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS turnos_caja (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  fecha_apertura TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  fecha_cierre TEXT,
  monto_base INTEGER NOT NULL DEFAULT 0,
  total_efectivo_esperado INTEGER NOT NULL DEFAULT 0,
  total_transferencias INTEGER NOT NULL DEFAULT 0,
  total_tarjeta INTEGER NOT NULL DEFAULT 0,
  total_fiado INTEGER NOT NULL DEFAULT 0,
  total_abonos_efectivo INTEGER NOT NULL DEFAULT 0,
  total_abonos_transferencia INTEGER NOT NULL DEFAULT 0,
  total_egresos INTEGER NOT NULL DEFAULT 0,
  efectivo_contado INTEGER,
  diferencia INTEGER,
  estado TEXT NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','cerrado')),
  observaciones TEXT
);
CREATE INDEX IF NOT EXISTS idx_turnos_estado ON turnos_caja(estado);

CREATE TABLE IF NOT EXISTS abonos_fiado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes_fiado(id),
  turno_id INTEGER REFERENCES turnos_caja(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  monto INTEGER NOT NULL CHECK (monto > 0),
  metodo_pago TEXT NOT NULL CHECK (metodo_pago IN ('efectivo','nequi','daviplata','transferencia')),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  observaciones TEXT
);
CREATE INDEX IF NOT EXISTS idx_abonos_cliente ON abonos_fiado(cliente_id);
CREATE INDEX IF NOT EXISTS idx_abonos_turno ON abonos_fiado(turno_id);

CREATE TABLE IF NOT EXISTS egresos_caja (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  turno_id INTEGER NOT NULL REFERENCES turnos_caja(id),
  concepto TEXT NOT NULL,
  monto INTEGER NOT NULL CHECK (monto > 0),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS idx_egresos_turno ON egresos_caja(turno_id);

CREATE TABLE IF NOT EXISTS ventas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero_ticket TEXT UNIQUE,
  turno_id INTEGER NOT NULL REFERENCES turnos_caja(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  cliente_fiado_id INTEGER REFERENCES clientes_fiado(id),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  subtotal INTEGER NOT NULL,
  descuento INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  metodo_pago TEXT NOT NULL CHECK (metodo_pago IN ('efectivo','nequi','daviplata','transferencia','tarjeta','fiado','mixto')),
  detalle_pagos_json TEXT NOT NULL DEFAULT '[]',
  monto_recibido INTEGER NOT NULL DEFAULT 0,
  cambio INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'completada' CHECK (estado IN ('completada','anulada')),
  motivo_anulacion TEXT
);
CREATE INDEX IF NOT EXISTS idx_ventas_fecha ON ventas(fecha);
CREATE INDEX IF NOT EXISTS idx_ventas_turno ON ventas(turno_id);
CREATE INDEX IF NOT EXISTS idx_ventas_cliente ON ventas(cliente_fiado_id);

CREATE TABLE IF NOT EXISTS detalle_ventas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id INTEGER NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
  producto_id INTEGER REFERENCES productos(id),
  nombre_producto_snapshot TEXT NOT NULL,
  cantidad REAL NOT NULL,
  precio_unitario INTEGER NOT NULL,
  costo_unitario INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_detalle_venta ON detalle_ventas(venta_id);
CREATE INDEX IF NOT EXISTS idx_detalle_producto ON detalle_ventas(producto_id);

CREATE TABLE IF NOT EXISTS devoluciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id INTEGER NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
  turno_id INTEGER REFERENCES turnos_caja(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  total_devuelto INTEGER NOT NULL CHECK (total_devuelto >= 0),
  metodo_reembolso TEXT NOT NULL CHECK (metodo_reembolso IN ('efectivo','nequi','daviplata','transferencia','fiado')),
  reintegrar_stock INTEGER NOT NULL DEFAULT 1 CHECK (reintegrar_stock IN (0,1)),
  motivo TEXT
);
CREATE INDEX IF NOT EXISTS idx_devoluciones_venta ON devoluciones(venta_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_turno ON devoluciones(turno_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_fecha ON devoluciones(fecha);

CREATE TABLE IF NOT EXISTS detalle_devoluciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  devolucion_id INTEGER NOT NULL REFERENCES devoluciones(id) ON DELETE CASCADE,
  detalle_venta_id INTEGER NOT NULL REFERENCES detalle_ventas(id) ON DELETE CASCADE,
  producto_id INTEGER REFERENCES productos(id),
  nombre_producto_snapshot TEXT NOT NULL,
  cantidad REAL NOT NULL CHECK (cantidad > 0),
  precio_unitario INTEGER NOT NULL,
  costo_unitario INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_det_dev_devolucion ON detalle_devoluciones(devolucion_id);
CREATE INDEX IF NOT EXISTS idx_det_dev_detalle_venta ON detalle_devoluciones(detalle_venta_id);

CREATE TABLE IF NOT EXISTS detalle_cambios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  devolucion_id INTEGER NOT NULL REFERENCES devoluciones(id) ON DELETE CASCADE,
  producto_id INTEGER REFERENCES productos(id),
  nombre_producto_snapshot TEXT NOT NULL,
  cantidad REAL NOT NULL CHECK (cantidad > 0),
  precio_unitario INTEGER NOT NULL,
  costo_unitario INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_det_cambio_devolucion ON detalle_cambios(devolucion_id);

CREATE TABLE IF NOT EXISTS kardex_movimientos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada_compra','salida_venta','ajuste_positivo','ajuste_negativo','devolucion_anulacion')),
  cantidad REAL NOT NULL,
  stock_anterior REAL NOT NULL,
  stock_nuevo REAL NOT NULL,
  referencia_id INTEGER,
  motivo TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_kardex_producto_fecha ON kardex_movimientos(producto_id, fecha);

CREATE TABLE IF NOT EXISTS configuracion_negocio (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nombre TEXT NOT NULL DEFAULT 'Mi Tienda',
  nit TEXT NOT NULL DEFAULT '',
  direccion TEXT NOT NULL DEFAULT '',
  telefono TEXT NOT NULL DEFAULT '',
  mensaje_pie_ticket TEXT NOT NULL DEFAULT '¡Gracias por su compra!',
  ancho_papel TEXT NOT NULL DEFAULT '80mm' CHECK (ancho_papel IN ('58mm','80mm')),
  nombre_impresora_windows TEXT NOT NULL DEFAULT '',
  unidad_peso TEXT NOT NULL DEFAULT 'libra' CHECK (unidad_peso IN ('libra','kilo')),
  modo_impresion TEXT NOT NULL DEFAULT 'navegador' CHECK (modo_impresion IN ('navegador','escpos')),
  imprimir_automatico INTEGER NOT NULL DEFAULT 1,
  abrir_cajon_automatico INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sistema (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
`;

export function initDatabase() {
  db.exec(SCHEMA);
  // Migraciones seguras y no destructivas para bases de datos existentes
  const colsDev = db.prepare('PRAGMA table_info(devoluciones)').all().map((c) => c.name);
  if (!colsDev.includes('total_cambio')) {
    db.exec('ALTER TABLE devoluciones ADD COLUMN total_cambio INTEGER NOT NULL DEFAULT 0');
  }
  if (!colsDev.includes('cliente_cambio_id')) {
    db.exec('ALTER TABLE devoluciones ADD COLUMN cliente_cambio_id INTEGER REFERENCES clientes_fiado(id)');
  }
  db.prepare(`INSERT OR IGNORE INTO configuracion_negocio (id) VALUES (1)`).run();
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get();
  if (n === 0) seed();
}

function fechaEnDias(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function seed() {
  const tx = db.transaction(() => {
    const insUser = db.prepare('INSERT INTO usuarios (nombre, rol, pin_hash) VALUES (?, ?, ?)');
    const adminId = insUser.run('Administrador', 'admin', hashPin('1234')).lastInsertRowid;
    insUser.run('Cajero', 'cajero', hashPin('0000'));

    const insCat = db.prepare('INSERT INTO categorias (nombre, color) VALUES (?, ?)');
    const cats = {};
    for (const [nombre, color] of [
      ['Bebidas', '#dc2626'],
      ['Abarrotes', '#d97706'],
      ['Panadería y Huevos', '#ca8a04'],
      ['Lácteos y Fríos', '#2563eb'],
      ['Mecato', '#9333ea'],
      ['Aseo', '#059669'],
    ]) {
      cats[nombre] = insCat.run(nombre, color).lastInsertRowid;
    }

    const insProd = db.prepare(`INSERT INTO productos
      (codigo_barras, nombre, categoria_id, tipo_venta, precio_costo, precio_venta, stock_actual, stock_minimo,
       unidades_por_empaque, es_acceso_rapido, fecha_vencimiento)
      VALUES (@codigo_barras, @nombre, @categoria_id, @tipo_venta, @precio_costo, @precio_venta, @stock_actual,
       @stock_minimo, @unidades_por_empaque, @es_acceso_rapido, @fecha_vencimiento)`);
    const insKardex = db.prepare(`INSERT INTO kardex_movimientos
      (producto_id, tipo, cantidad, stock_anterior, stock_nuevo, motivo, usuario_id)
      VALUES (?, 'ajuste_positivo', ?, 0, ?, 'Stock inicial (carga de datos de prueba)', ?)`);

    const productos = [
      { codigo_barras: '7702535011119', nombre: 'Coca-Cola 400 ml', cat: 'Bebidas', tipo_venta: 'unidad', precio_costo: 2300, precio_venta: 3000, stock_actual: 36, stock_minimo: 12, unidades_por_empaque: 12 },
      { codigo_barras: '7702090012345', nombre: 'Gaseosa Postobón Manzana 400 ml', cat: 'Bebidas', tipo_venta: 'unidad', precio_costo: 1800, precio_venta: 2500, stock_actual: 24, stock_minimo: 12, unidades_por_empaque: 24 },
      { codigo_barras: '7702511000014', nombre: 'Arroz Diana 500 g', cat: 'Abarrotes', tipo_venta: 'unidad', precio_costo: 2350, precio_venta: 2900, stock_actual: 40, stock_minimo: 10, unidades_por_empaque: 25 },
      { codigo_barras: '7702109002013', nombre: 'Aceite Premier 900 ml', cat: 'Abarrotes', tipo_venta: 'unidad', precio_costo: 9800, precio_venta: 12500, stock_actual: 8, stock_minimo: 4, unidades_por_empaque: 12 },
      { codigo_barras: '7702177000017', nombre: 'Leche Alquería entera 1 L (bolsa)', cat: 'Lácteos y Fríos', tipo_venta: 'unidad', precio_costo: 3700, precio_venta: 4600, stock_actual: 18, stock_minimo: 6, unidades_por_empaque: 12, fecha_vencimiento: fechaEnDias(4) },
      { codigo_barras: '7702189010109', nombre: 'DeTodito Mix 45 g', cat: 'Mecato', tipo_venta: 'unidad', precio_costo: 1950, precio_venta: 2600, stock_actual: 3, stock_minimo: 6, unidades_por_empaque: 12 },
      { codigo_barras: '7702310010016', nombre: 'Jabón Rey barra 300 g', cat: 'Aseo', tipo_venta: 'unidad', precio_costo: 2400, precio_venta: 3200, stock_actual: 15, stock_minimo: 5, unidades_por_empaque: 24 },
      { codigo_barras: null, nombre: 'Huevo AA', cat: 'Panadería y Huevos', tipo_venta: 'unidad', precio_costo: 520, precio_venta: 700, stock_actual: 90, stock_minimo: 30, unidades_por_empaque: 30, es_acceso_rapido: 1 },
      { codigo_barras: null, nombre: 'Pan aliñado', cat: 'Panadería y Huevos', tipo_venta: 'unidad', precio_costo: 600, precio_venta: 1000, stock_actual: 30, stock_minimo: 10, unidades_por_empaque: 10, es_acceso_rapido: 1, fecha_vencimiento: fechaEnDias(2) },
      { codigo_barras: null, nombre: 'Arepa de tela', cat: 'Panadería y Huevos', tipo_venta: 'unidad', precio_costo: 450, precio_venta: 800, stock_actual: 25, stock_minimo: 10, unidades_por_empaque: 5, es_acceso_rapido: 1 },
      { codigo_barras: null, nombre: 'Bolsa plástica', cat: 'Abarrotes', tipo_venta: 'unidad', precio_costo: 50, precio_venta: 100, stock_actual: 200, stock_minimo: 50, unidades_por_empaque: 100, es_acceso_rapido: 1 },
      { codigo_barras: null, nombre: 'Queso campesino', cat: 'Lácteos y Fríos', tipo_venta: 'peso_gramos', precio_costo: 12000, precio_venta: 16000, stock_actual: 10, stock_minimo: 2, unidades_por_empaque: 1, es_acceso_rapido: 1, fecha_vencimiento: fechaEnDias(6) },
    ];
    for (const p of productos) {
      const id = insProd.run({
        codigo_barras: p.codigo_barras,
        nombre: p.nombre,
        categoria_id: cats[p.cat],
        tipo_venta: p.tipo_venta,
        precio_costo: p.precio_costo,
        precio_venta: p.precio_venta,
        stock_actual: p.stock_actual,
        stock_minimo: p.stock_minimo,
        unidades_por_empaque: p.unidades_por_empaque,
        es_acceso_rapido: p.es_acceso_rapido || 0,
        fecha_vencimiento: p.fecha_vencimiento || null,
      }).lastInsertRowid;
      insKardex.run(id, p.stock_actual, p.stock_actual, adminId);
    }

    const insCli = db.prepare('INSERT INTO clientes_fiado (nombre, telefono, apodo_referencia, cupo_maximo) VALUES (?, ?, ?, ?)');
    insCli.run('Marta Rodríguez', '3001234567', 'Doña Marta, la del segundo piso', 100000);
    insCli.run('Jhon Fredy Gómez', '3109876543', 'El de la moto roja', 50000);
  });
  tx();
  console.log('[seed] Base de datos inicializada con datos de tienda de barrio.');
}

// El esquema se crea al cargar el módulo para que los servicios puedan preparar sentencias.
initDatabase();
