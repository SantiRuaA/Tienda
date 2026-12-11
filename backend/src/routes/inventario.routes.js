// Productos, categorías, entradas de mercancía, ajustes, CSV y Kardex.
import { Router } from 'express';
import { db } from '../db.js';
import { ah, aCsv, entero, HttpError, numero, parsearCsv, rangoFechas, texto } from '../util.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { moverStock } from '../services/ventas.js';

const TIPOS_VENTA = ['unidad', 'peso_gramos', 'valor_libre'];

const SELECT_PRODUCTO = `
  SELECT p.*, c.nombre AS categoria_nombre, c.color AS categoria_color,
    CASE WHEN p.stock_actual <= p.stock_minimo THEN 1 ELSE 0 END AS stock_bajo,
    CASE WHEN p.fecha_vencimiento IS NOT NULL AND p.fecha_vencimiento <> ''
      THEN CAST(ROUND(julianday(p.fecha_vencimiento) - julianday(date('now','localtime'))) AS INTEGER) END AS dias_para_vencer
  FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id`;

export const obtenerProducto = (id) => db.prepare(`${SELECT_PRODUCTO} WHERE p.id = ?`).get(id);

function normalizarProducto(b, actual = {}) {
  const v = (k) => (b[k] !== undefined ? b[k] : actual[k]);
  const codigo = texto(v('codigo_barras'), 'código de barras', { max: 60 });
  const tipo = v('tipo_venta') || 'unidad';
  if (!TIPOS_VENTA.includes(tipo)) throw new HttpError(400, 'Tipo de venta inválido.');
  const fv = texto(v('fecha_vencimiento'), 'fecha de vencimiento', { max: 10 });
  if (fv && !/^\d{4}-\d{2}-\d{2}$/.test(fv)) throw new HttpError(400, 'La fecha de vencimiento debe tener formato AAAA-MM-DD.');
  const catId = v('categoria_id');
  return {
    codigo_barras: codigo || null,
    nombre: texto(v('nombre'), 'nombre', { requerido: true, max: 120 }),
    categoria_id: catId ? Number(catId) : null,
    tipo_venta: tipo,
    precio_costo: entero(v('precio_costo') ?? 0, 'precio de costo'),
    precio_venta: entero(v('precio_venta') ?? 0, 'precio de venta'),
    stock_minimo: numero(v('stock_minimo') ?? 0, 'stock mínimo'),
    unidades_por_empaque: Math.max(1, entero(v('unidades_por_empaque') ?? 1, 'unidades por empaque', { min: 1 })),
    es_acceso_rapido: v('es_acceso_rapido') ? 1 : 0,
    fecha_vencimiento: fv || null,
    activo: v('activo') === undefined ? 1 : v('activo') ? 1 : 0,
  };
}

// ---------- Categorías ----------
export const categoriasRouter = Router();
categoriasRouter.use(requireAuth);
categoriasRouter.get('/', (_req, res) => {
  res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM productos p WHERE p.categoria_id = c.id AND p.activo = 1) AS num_productos
                       FROM categorias c ORDER BY c.nombre`).all());
});
categoriasRouter.post('/', requireAdmin, (req, res) => {
  const nombre = texto(req.body.nombre, 'nombre', { requerido: true, max: 60 });
  const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : '#64748b';
  const id = db.prepare('INSERT INTO categorias (nombre, color) VALUES (?, ?)').run(nombre, color).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT * FROM categorias WHERE id = ?').get(id));
});
categoriasRouter.put('/:id', requireAdmin, (req, res) => {
  const actual = db.prepare('SELECT * FROM categorias WHERE id = ?').get(req.params.id);
  if (!actual) throw new HttpError(404, 'Categoría no encontrada.');
  const nombre = texto(req.body.nombre ?? actual.nombre, 'nombre', { requerido: true, max: 60 });
  const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : actual.color;
  db.prepare('UPDATE categorias SET nombre = ?, color = ? WHERE id = ?').run(nombre, color, actual.id);
  res.json(db.prepare('SELECT * FROM categorias WHERE id = ?').get(actual.id));
});
categoriasRouter.delete('/:id', requireAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM categorias WHERE id = ?').run(req.params.id);
  if (!r.changes) throw new HttpError(404, 'Categoría no encontrada.');
  res.json({ ok: true });
});

// ---------- Productos ----------
export const productosRouter = Router();
productosRouter.use(requireAuth);

productosRouter.get('/', (req, res) => {
  const where = [];
  const params = {};
  if (!req.query.incluir_inactivos) where.push('p.activo = 1');
  if (req.query.q) {
    where.push('(p.nombre LIKE @q OR p.codigo_barras LIKE @q)');
    params.q = `%${req.query.q}%`;
  }
  if (req.query.categoria_id) { where.push('p.categoria_id = @cat'); params.cat = Number(req.query.categoria_id); }
  if (req.query.acceso_rapido) where.push('p.es_acceso_rapido = 1');
  if (req.query.alerta === 'stock') where.push('p.stock_actual <= p.stock_minimo');
  const sql = `${SELECT_PRODUCTO} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.nombre`;
  res.json(db.prepare(sql).all(params));
});

productosRouter.get('/alertas', (_req, res) => {
  res.json({
    stock_bajo: db.prepare(`${SELECT_PRODUCTO} WHERE p.activo = 1 AND p.stock_actual <= p.stock_minimo ORDER BY p.stock_actual - p.stock_minimo`).all(),
    por_vencer: db.prepare(`${SELECT_PRODUCTO} WHERE p.activo = 1 AND p.fecha_vencimiento IS NOT NULL AND p.fecha_vencimiento <> ''
      AND p.fecha_vencimiento <= date('now','localtime','+7 days') ORDER BY p.fecha_vencimiento`).all(),
  });
});

productosRouter.get('/codigo/:codigo', (req, res) => {
  const p = db.prepare(`${SELECT_PRODUCTO} WHERE p.codigo_barras = ? AND p.activo = 1`).get(req.params.codigo);
  if (!p) throw new HttpError(404, `No existe un producto con el código ${req.params.codigo}.`);
  res.json(p);
});

productosRouter.get('/exportar/csv', requireAdmin, (_req, res) => {
  const filas = db.prepare(`${SELECT_PRODUCTO} ORDER BY p.nombre`).all().map((p) => ({ ...p, categoria: p.categoria_nombre || '' }));
  const csv = aCsv(filas, ['codigo_barras', 'nombre', 'categoria', 'tipo_venta', 'precio_costo', 'precio_venta', 'stock_actual',
    'stock_minimo', 'unidades_por_empaque', 'es_acceso_rapido', 'fecha_vencimiento', 'activo']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="productos.csv"');
  res.send(csv);
});

productosRouter.post('/importar/csv', requireAdmin, (req, res) => {
  const filas = parsearCsv(String(req.body?.csv || ''));
  if (!filas.length) throw new HttpError(400, 'El archivo CSV está vacío o no tiene encabezados.');
  if (!('nombre' in filas[0])) throw new HttpError(400, 'El CSV debe tener al menos la columna "nombre".');
  const resultado = { creados: 0, actualizados: 0, errores: [] };
  const catPorNombre = (nombre) => {
    if (!nombre) return null;
    const c = db.prepare('SELECT id FROM categorias WHERE lower(nombre) = lower(?)').get(nombre);
    return c ? c.id : db.prepare('INSERT INTO categorias (nombre) VALUES (?)').run(nombre).lastInsertRowid;
  };
  const tx = db.transaction(() => {
    filas.forEach((f, i) => {
      try {
        const existente = f.codigo_barras
          ? db.prepare('SELECT * FROM productos WHERE codigo_barras = ?').get(f.codigo_barras)
          : db.prepare("SELECT * FROM productos WHERE lower(nombre) = lower(?) AND (codigo_barras IS NULL OR codigo_barras = '')").get(f.nombre);
        const datos = normalizarProducto({
          ...f,
          categoria_id: catPorNombre(f.categoria),
          es_acceso_rapido: ['1', 'si', 'sí', 'true'].includes(String(f.es_acceso_rapido).toLowerCase()),
          activo: f.activo === undefined || f.activo === '' ? 1 : ['1', 'si', 'sí', 'true'].includes(String(f.activo).toLowerCase()),
          tipo_venta: f.tipo_venta || 'unidad',
        }, existente || {});
        if (existente) {
          db.prepare(`UPDATE productos SET codigo_barras=@codigo_barras, nombre=@nombre, categoria_id=@categoria_id, tipo_venta=@tipo_venta,
            precio_costo=@precio_costo, precio_venta=@precio_venta, stock_minimo=@stock_minimo, unidades_por_empaque=@unidades_por_empaque,
            es_acceso_rapido=@es_acceso_rapido, fecha_vencimiento=@fecha_vencimiento, activo=@activo,
            actualizado_en=datetime('now','localtime') WHERE id=@id`).run({ ...datos, id: existente.id });
          resultado.actualizados++;
        } else {
          const id = db.prepare(`INSERT INTO productos (codigo_barras, nombre, categoria_id, tipo_venta, precio_costo, precio_venta, stock_minimo,
            unidades_por_empaque, es_acceso_rapido, fecha_vencimiento, activo) VALUES (@codigo_barras, @nombre, @categoria_id, @tipo_venta,
            @precio_costo, @precio_venta, @stock_minimo, @unidades_por_empaque, @es_acceso_rapido, @fecha_vencimiento, @activo)`).run(datos).lastInsertRowid;
          const stock = Number(f.stock_actual || 0);
          if (stock > 0) moverStock(id, 'ajuste_positivo', stock, { motivo: 'Stock inicial (importación CSV)', usuarioId: req.usuario.id });
          resultado.creados++;
        }
      } catch (e) {
        resultado.errores.push({ fila: i + 2, error: e.message });
      }
    });
  });
  tx();
  res.json(resultado);
});

productosRouter.get('/:id', (req, res) => {
  const p = obtenerProducto(req.params.id);
  if (!p) throw new HttpError(404, 'Producto no encontrado.');
  res.json(p);
});

productosRouter.post('/', requireAdmin, (req, res) => {
  const d = normalizarProducto(req.body);
  const stockInicial = numero(req.body.stock_actual ?? 0, 'stock inicial');
  const tx = db.transaction(() => {
    const id = db.prepare(`INSERT INTO productos (codigo_barras, nombre, categoria_id, tipo_venta, precio_costo, precio_venta, stock_minimo,
      unidades_por_empaque, es_acceso_rapido, fecha_vencimiento, activo) VALUES (@codigo_barras, @nombre, @categoria_id, @tipo_venta,
      @precio_costo, @precio_venta, @stock_minimo, @unidades_por_empaque, @es_acceso_rapido, @fecha_vencimiento, @activo)`).run(d).lastInsertRowid;
    if (stockInicial > 0) moverStock(id, 'ajuste_positivo', stockInicial, { motivo: 'Stock inicial', usuarioId: req.usuario.id });
    return id;
  });
  res.status(201).json(obtenerProducto(tx()));
});

productosRouter.put('/:id', requireAdmin, (req, res) => {
  const actual = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
  if (!actual) throw new HttpError(404, 'Producto no encontrado.');
  const d = normalizarProducto(req.body, actual);
  if (!d.activo) { d.codigo_barras = null; d.es_acceso_rapido = 0; }
  db.prepare(`UPDATE productos SET codigo_barras=@codigo_barras, nombre=@nombre, categoria_id=@categoria_id, tipo_venta=@tipo_venta,
    precio_costo=@precio_costo, precio_venta=@precio_venta, stock_minimo=@stock_minimo, unidades_por_empaque=@unidades_por_empaque,
    es_acceso_rapido=@es_acceso_rapido, fecha_vencimiento=@fecha_vencimiento, activo=@activo, actualizado_en=datetime('now','localtime')
    WHERE id=@id`).run({ ...d, id: actual.id });
  res.json(obtenerProducto(actual.id));
});

productosRouter.patch('/:id/acceso-rapido', requireAdmin, (req, res) => {
  const r = db.prepare("UPDATE productos SET es_acceso_rapido = ?, actualizado_en = datetime('now','localtime') WHERE id = ?")
    .run(req.body.es_acceso_rapido ? 1 : 0, req.params.id);
  if (!r.changes) throw new HttpError(404, 'Producto no encontrado.');
  res.json(obtenerProducto(req.params.id));
});

productosRouter.delete('/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const tx = db.transaction(() => {
    const p = db.prepare('SELECT id FROM productos WHERE id = ?').get(id);
    if (!p) throw new HttpError(404, 'Producto no encontrado.');
    const ventas = db.prepare('SELECT COUNT(*) AS n FROM detalle_ventas WHERE producto_id = ?').get(id).n;
    if (ventas === 0) {
      db.prepare('DELETE FROM kardex_movimientos WHERE producto_id = ?').run(id);
      db.prepare('DELETE FROM productos WHERE id = ?').run(id);
      return { ok: true, eliminado: true };
    }
    // Si ya tiene ventas registradas, se desactiva y se libera su código de barras para reutilizarlo.
    db.prepare("UPDATE productos SET activo = 0, es_acceso_rapido = 0, codigo_barras = NULL, actualizado_en = datetime('now','localtime') WHERE id = ?")
      .run(id);
    return { ok: true, eliminado: false };
  });
  res.json(tx());
});

// ---------- Inventario: entradas y ajustes ----------
export const inventarioRouter = Router();
inventarioRouter.use(requireAuth);

inventarioRouter.post('/entrada', (req, res) => {
  const b = req.body || {};
  const p = db.prepare('SELECT * FROM productos WHERE id = ?').get(b.producto_id);
  if (!p) throw new HttpError(404, 'Producto no encontrado.');
  const modo = b.modo === 'empaques' ? 'empaques' : 'unidades';
  const cantidadIngresada = numero(b.cantidad, 'cantidad', { min: 0.001 });
  const unidades = modo === 'empaques' ? cantidadIngresada * p.unidades_por_empaque : cantidadIngresada;
  const nuevoCosto = b.nuevo_costo_unitario ? entero(b.nuevo_costo_unitario, 'nuevo costo', { min: 1 }) : null;
  const nuevoPrecio = b.nuevo_precio_venta ? entero(b.nuevo_precio_venta, 'nuevo precio de venta', { min: 1 }) : null;
  const proveedor = texto(b.proveedor, 'proveedor', { max: 80 });
  const fv = texto(b.fecha_vencimiento, 'fecha de vencimiento', { max: 10 });
  const detalle = modo === 'empaques'
    ? `Entrada: ${cantidadIngresada} empaque(s) x ${p.unidades_por_empaque} = +${unidades}`
    : `Entrada: +${unidades} unidad(es) sueltas`;
  const motivo = [detalle, proveedor && `Proveedor: ${proveedor}`, nuevoCosto && nuevoCosto !== p.precio_costo && `Costo ${p.precio_costo} → ${nuevoCosto}`]
    .filter(Boolean).join(' | ');
  const tx = db.transaction(() => {
    const mov = moverStock(p.id, 'entrada_compra', unidades, { motivo, usuarioId: req.usuario.id });
    if (nuevoCosto) db.prepare('UPDATE productos SET precio_costo = ? WHERE id = ?').run(nuevoCosto, p.id);
    if (nuevoPrecio) db.prepare('UPDATE productos SET precio_venta = ? WHERE id = ?').run(nuevoPrecio, p.id);
    if (fv && /^\d{4}-\d{2}-\d{2}$/.test(fv)) db.prepare('UPDATE productos SET fecha_vencimiento = ? WHERE id = ?').run(fv, p.id);
    return mov;
  });
  const mov = tx();
  res.json({ ok: true, unidades_ingresadas: unidades, stock_anterior: mov.anterior, stock_nuevo: mov.nuevo, motivo, producto: obtenerProducto(p.id) });
});

inventarioRouter.post('/ajuste', requireAdmin, (req, res) => {
  const b = req.body || {};
  const p = db.prepare('SELECT * FROM productos WHERE id = ?').get(b.producto_id);
  if (!p) throw new HttpError(404, 'Producto no encontrado.');
  const motivo = texto(b.motivo, 'motivo', { requerido: true, max: 200 });
  let diferencia;
  if (b.modo === 'conteo') {
    const conteo = numero(b.stock_nuevo, 'stock contado', { min: 0 });
    diferencia = Math.round((conteo - p.stock_actual) * 1000) / 1000;
  } else {
    const cant = numero(b.cantidad, 'cantidad', { min: 0.001 });
    diferencia = b.tipo === 'negativo' ? -cant : cant;
  }
  if (diferencia === 0) throw new HttpError(400, 'El ajuste no cambia el stock.');
  const tipo = diferencia > 0 ? 'ajuste_positivo' : 'ajuste_negativo';
  const mov = db.transaction(() => moverStock(p.id, tipo, Math.abs(diferencia), { motivo, usuarioId: req.usuario.id }))();
  res.json({ ok: true, tipo, stock_anterior: mov.anterior, stock_nuevo: mov.nuevo, producto: obtenerProducto(p.id) });
});

// ---------- Kardex ----------
export const kardexRouter = Router();
kardexRouter.use(requireAuth);
kardexRouter.get('/', (req, res) => {
  const { inicio, fin } = rangoFechas(req.query);
  const where = ['k.fecha BETWEEN @inicio AND @fin'];
  const params = { inicio, fin };
  if (req.query.producto_id) { where.push('k.producto_id = @pid'); params.pid = Number(req.query.producto_id); }
  if (req.query.tipo) { where.push('k.tipo = @tipo'); params.tipo = req.query.tipo; }
  res.json(db.prepare(`SELECT k.*, p.nombre AS producto_nombre, p.tipo_venta, u.nombre AS usuario_nombre
    FROM kardex_movimientos k JOIN productos p ON p.id = k.producto_id LEFT JOIN usuarios u ON u.id = k.usuario_id
    WHERE ${where.join(' AND ')} ORDER BY k.id DESC LIMIT 2000`).all(params));
});
