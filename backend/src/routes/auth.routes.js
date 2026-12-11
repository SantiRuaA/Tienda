// Autenticación con PIN, usuarios y configuración del negocio.
import { Router } from 'express';
import { db } from '../db.js';
import { ah, HttpError, texto } from '../util.js';
import { buscarUsuarioPorPin, crearToken, hashPin, requireAdmin, requireAuth, validarFormatoPin, verificarPin } from '../auth.js';

export const authRouter = Router();

// Protección simple contra fuerza bruta del PIN
const intentos = { fallos: 0, bloqueadoHasta: 0 };

authRouter.post('/login', ah(async (req, res) => {
  if (Date.now() < intentos.bloqueadoHasta) {
    const seg = Math.ceil((intentos.bloqueadoHasta - Date.now()) / 1000);
    throw new HttpError(429, `Demasiados intentos fallidos. Espere ${seg} segundos.`);
  }
  const pin = String(req.body?.pin ?? '');
  validarFormatoPin(pin);
  const usuario = buscarUsuarioPorPin(db, pin);
  if (!usuario) {
    intentos.fallos++;
    if (intentos.fallos >= 5) { intentos.bloqueadoHasta = Date.now() + 30000; intentos.fallos = 0; }
    throw new HttpError(401, 'PIN incorrecto.');
  }
  intentos.fallos = 0;
  const token = await crearToken(usuario);
  res.json({ token, usuario: { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol } });
}));

authRouter.get('/yo', requireAuth, (req, res) => res.json({ usuario: req.usuario }));

authRouter.post('/verificar-admin', requireAuth, (req, res) => {
  const admin = buscarUsuarioPorPin(db, String(req.body?.pin ?? ''), true);
  if (!admin) throw new HttpError(403, 'PIN de administrador incorrecto.');
  res.json({ ok: true, admin: { id: admin.id, nombre: admin.nombre } });
});

// ---------- Usuarios (solo admin) ----------
export const usuariosRouter = Router();
usuariosRouter.use(requireAuth, requireAdmin);

function pinEnUso(pin, exceptoId = 0) {
  return db.prepare('SELECT id, pin_hash FROM usuarios WHERE id <> ?').all(exceptoId).some((u) => verificarPin(pin, u.pin_hash));
}

usuariosRouter.get('/', (_req, res) => {
  res.json(db.prepare('SELECT id, nombre, rol, activo FROM usuarios ORDER BY activo DESC, nombre').all());
});

usuariosRouter.post('/', (req, res) => {
  const nombre = texto(req.body.nombre, 'nombre', { requerido: true, max: 60 });
  const rol = req.body.rol === 'admin' ? 'admin' : 'cajero';
  const pin = String(req.body.pin ?? '');
  validarFormatoPin(pin);
  if (pinEnUso(pin)) throw new HttpError(409, 'Ese PIN ya lo usa otro usuario. Elija uno diferente.');
  const id = db.prepare('INSERT INTO usuarios (nombre, rol, pin_hash) VALUES (?, ?, ?)').run(nombre, rol, hashPin(pin)).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT id, nombre, rol, activo FROM usuarios WHERE id = ?').get(id));
});

usuariosRouter.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const actual = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  if (!actual) throw new HttpError(404, 'Usuario no encontrado.');
  const nombre = texto(req.body.nombre ?? actual.nombre, 'nombre', { requerido: true, max: 60 });
  const rol = (req.body.rol ?? actual.rol) === 'admin' ? 'admin' : 'cajero';
  const activo = req.body.activo === undefined ? actual.activo : req.body.activo ? 1 : 0;
  if (actual.rol === 'admin' && (rol !== 'admin' || !activo)) {
    const otros = db.prepare("SELECT COUNT(*) n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?").get(id).n;
    if (otros === 0) throw new HttpError(400, 'Debe existir al menos un administrador activo.');
  }
  let pinHash = actual.pin_hash;
  if (req.body.pin) {
    const pin = String(req.body.pin);
    validarFormatoPin(pin);
    if (pinEnUso(pin, id)) throw new HttpError(409, 'Ese PIN ya lo usa otro usuario. Elija uno diferente.');
    pinHash = hashPin(pin);
  }
  db.prepare('UPDATE usuarios SET nombre = ?, rol = ?, activo = ?, pin_hash = ? WHERE id = ?').run(nombre, rol, activo, pinHash, id);
  res.json(db.prepare('SELECT id, nombre, rol, activo FROM usuarios WHERE id = ?').get(id));
});

// ---------- Configuración del negocio ----------
export const configRouter = Router();

export function leerConfig() {
  return db.prepare('SELECT * FROM configuracion_negocio WHERE id = 1').get();
}

configRouter.get('/', (_req, res) => res.json(leerConfig()));

configRouter.put('/', requireAuth, requireAdmin, (req, res) => {
  const a = leerConfig();
  const b = req.body || {};
  const c = {
    nombre: texto(b.nombre ?? a.nombre, 'nombre', { requerido: true, max: 80 }),
    nit: texto(b.nit ?? a.nit, 'NIT', { max: 40 }),
    direccion: texto(b.direccion ?? a.direccion, 'dirección', { max: 120 }),
    telefono: texto(b.telefono ?? a.telefono, 'teléfono', { max: 40 }),
    mensaje_pie_ticket: texto(b.mensaje_pie_ticket ?? a.mensaje_pie_ticket, 'pie de ticket', { max: 200 }),
    ancho_papel: (b.ancho_papel ?? a.ancho_papel) === '58mm' ? '58mm' : '80mm',
    nombre_impresora_windows: texto(b.nombre_impresora_windows ?? a.nombre_impresora_windows, 'impresora', { max: 120 }),
    unidad_peso: (b.unidad_peso ?? a.unidad_peso) === 'kilo' ? 'kilo' : 'libra',
    modo_impresion: (b.modo_impresion ?? a.modo_impresion) === 'escpos' ? 'escpos' : 'navegador',
    imprimir_automatico: (b.imprimir_automatico ?? a.imprimir_automatico) ? 1 : 0,
    abrir_cajon_automatico: (b.abrir_cajon_automatico ?? a.abrir_cajon_automatico) ? 1 : 0,
  };
  db.prepare(`UPDATE configuracion_negocio SET nombre=@nombre, nit=@nit, direccion=@direccion, telefono=@telefono,
    mensaje_pie_ticket=@mensaje_pie_ticket, ancho_papel=@ancho_papel, nombre_impresora_windows=@nombre_impresora_windows,
    unidad_peso=@unidad_peso, modo_impresion=@modo_impresion, imprimir_automatico=@imprimir_automatico,
    abrir_cajon_automatico=@abrir_cajon_automatico WHERE id = 1`).run(c);
  res.json(leerConfig());
});
