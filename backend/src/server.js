// Servidor principal: API REST + build de producción de Angular.
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, ROOT_DIR } from './db.js';
import { HttpError } from './util.js';
import { authRouter, configRouter, usuariosRouter } from './routes/auth.routes.js';
import { categoriasRouter, inventarioRouter, kardexRouter, productosRouter } from './routes/inventario.routes.js';
import { backupRouter, clientesRouter, impresionRouter, reportesRouter, turnosRouter, ventasRouter } from './routes/operacion.routes.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '';
const FRONTEND_DIST = path.join(ROOT_DIR, 'frontend', 'dist', 'frontend', 'browser');

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/] }));
app.use(express.json({ limit: '10mb' }));

app.get('/api/salud', (_req, res) => {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM productos').get();
  res.json({ ok: true, version: '1.0.0', db: DB_PATH, journal_mode: db.pragma('journal_mode', { simple: true }),
    foreign_keys: db.pragma('foreign_keys', { simple: true }), productos: n, hora: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api/usuarios', usuariosRouter);
app.use('/api/configuracion', configRouter);
app.use('/api/categorias', categoriasRouter);
app.use('/api/productos', productosRouter);
app.use('/api/inventario', inventarioRouter);
app.use('/api/kardex', kardexRouter);
app.use('/api/ventas', ventasRouter);
app.use('/api/clientes', clientesRouter);
app.use('/api/turnos', turnosRouter);
app.use('/api/reportes', reportesRouter);
app.use('/api/impresion', impresionRouter);
app.use('/api/backup', backupRouter);

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Ruta de API no encontrada.')));

// Frontend Angular (producción)
if (fs.existsSync(path.join(FRONTEND_DIST, 'index.html'))) {
  app.use(express.static(FRONTEND_DIST, { index: false, maxAge: '7d', setHeaders: (res, file) => {
    if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  app.get('/{*ruta}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => res.type('html').send(
    '<h2>POS Tienda - API activa</h2><p>No se encontró el build del frontend. Ejecute <code>npm run build</code> en <code>/frontend</code>.</p>'
  ));
}

// Manejo de errores centralizado (respuestas en español)
app.use((err, _req, res, _next) => {
  let status = err.status || 500;
  let mensaje = err.message || 'Error interno del servidor.';
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    status = 409;
    mensaje = /codigo_barras/.test(err.message) ? 'Ya existe un producto con ese código de barras.'
      : /categorias\.nombre/.test(err.message) ? 'Ya existe una categoría con ese nombre.' : 'Registro duplicado.';
  } else if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
    status = 409;
    mensaje = 'No se puede completar: el registro está relacionado con otros datos.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    mensaje = 'JSON inválido en la petición.';
  }
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: mensaje, ...(err.data || {}) });
});

const onListen = () => {
  console.log(`POS Tienda escuchando en http://localhost:${PORT}  (DB: ${DB_PATH})`);
};
const server = HOST ? app.listen(PORT, HOST, onListen) : app.listen(PORT, onListen);
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`El puerto ${PORT} ya está en uso. ¿El POS ya está abierto?`);
  else console.error(e);
  process.exit(1);
});

const cerrar = () => { server.close(); try { db.close(); } catch { /* ya cerrada */ } process.exit(0); };
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
