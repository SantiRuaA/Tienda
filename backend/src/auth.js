// Hash de PIN (scrypt), tokens firmados (HMAC) y middlewares de autorización.
import crypto from 'node:crypto';
import { HttpError } from './util.js';

const TOKEN_HORAS = 16;
let secretoCache = null;

export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verificarPin(pin, pinHash) {
  const [salt, hash] = String(pinHash).split(':');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(String(pin), salt, 32);
  const esperado = Buffer.from(hash, 'hex');
  return esperado.length === calc.length && crypto.timingSafeEqual(calc, esperado);
}

export function validarFormatoPin(pin) {
  if (!/^\d{4}$/.test(String(pin ?? ''))) throw new HttpError(400, 'El PIN debe tener exactamente 4 dígitos.');
}

async function obtenerSecreto() {
  if (secretoCache) return secretoCache;
  const { db } = await import('./db.js');
  let fila = db.prepare("SELECT valor FROM sistema WHERE clave = 'token_secret'").get();
  if (!fila) {
    const valor = crypto.randomBytes(32).toString('hex');
    db.prepare("INSERT INTO sistema (clave, valor) VALUES ('token_secret', ?)").run(valor);
    fila = { valor };
  }
  secretoCache = fila.valor;
  return secretoCache;
}

export async function crearToken(usuario) {
  const secreto = await obtenerSecreto();
  const payload = Buffer.from(
    JSON.stringify({ id: usuario.id, rol: usuario.rol, exp: Date.now() + TOKEN_HORAS * 3600 * 1000 })
  ).toString('base64url');
  const firma = crypto.createHmac('sha256', secreto).update(payload).digest('base64url');
  return `${payload}.${firma}`;
}

async function leerToken(token) {
  const secreto = await obtenerSecreto();
  const [payload, firma] = String(token || '').split('.');
  if (!payload || !firma) return null;
  const calc = crypto.createHmac('sha256', secreto).update(payload).digest('base64url');
  if (calc.length !== firma.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(firma))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!data.exp || data.exp < Date.now()) return null;
  return data;
}

export async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
    const data = await leerToken(token);
    if (!data) throw new HttpError(401, 'Sesión expirada o inválida. Ingrese su PIN nuevamente.');
    const { db } = await import('./db.js');
    const usuario = db.prepare('SELECT id, nombre, rol, activo FROM usuarios WHERE id = ?').get(data.id);
    if (!usuario || !usuario.activo) throw new HttpError(401, 'Usuario inactivo.');
    req.usuario = usuario;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAdmin(req, _res, next) {
  if (req.usuario?.rol !== 'admin') return next(new HttpError(403, 'Solo el administrador puede realizar esta acción.'));
  next();
}

/** Busca un usuario activo por PIN (los PIN son únicos). */
export function buscarUsuarioPorPin(db, pin, soloAdmin = false) {
  const usuarios = db.prepare('SELECT * FROM usuarios WHERE activo = 1').all();
  return usuarios.find((u) => (!soloAdmin || u.rol === 'admin') && verificarPin(pin, u.pin_hash)) || null;
}
