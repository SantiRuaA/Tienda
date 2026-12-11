import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, throwError } from 'rxjs';
import { Config, ResumenTurno, Usuario } from './models';

const TOKEN_KEY = 'pos_token';
const USER_KEY = 'pos_usuario';

/** Extrae un mensaje de error legible en español. */
export function errorMsg(e: unknown): string {
  const err = e as HttpErrorResponse;
  if (err?.status === 0) return 'No hay conexión con el servidor del POS. Verifique que esté encendido.';
  if (err?.error && typeof err.error === 'object' && 'error' in err.error) return String(err.error.error);
  return (err as { message?: string })?.message || 'Ocurrió un error inesperado.';
}

function limpiarParams(params?: Record<string, unknown>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  }
  return p;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private base = '/api';

  get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
    return firstValueFrom(this.http.get<T>(this.base + url, { params: limpiarParams(params) }));
  }
  post<T>(url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.post<T>(this.base + url, body));
  }
  put<T>(url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.put<T>(this.base + url, body));
  }
  patch<T>(url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.patch<T>(this.base + url, body));
  }
  delete<T>(url: string): Promise<T> {
    return firstValueFrom(this.http.delete<T>(this.base + url));
  }
  async descargar(url: string, nombreArchivo: string, params?: Record<string, unknown>): Promise<void> {
    const blob = await firstValueFrom(
      this.http.get(this.base + url, { params: limpiarParams(params), responseType: 'blob' })
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private router = inject(Router);

  readonly usuario = signal<Usuario | null>(this.leerUsuario());
  readonly esAdmin = computed(() => this.usuario()?.rol === 'admin');

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  private leerUsuario(): Usuario | null {
    try {
      return localStorage.getItem(TOKEN_KEY) ? JSON.parse(localStorage.getItem(USER_KEY) || 'null') : null;
    } catch {
      return null;
    }
  }

  async login(pin: string): Promise<Usuario> {
    const r = await this.api.post<{ token: string; usuario: Usuario }>('/auth/login', { pin });
    localStorage.setItem(TOKEN_KEY, r.token);
    localStorage.setItem(USER_KEY, JSON.stringify(r.usuario));
    this.usuario.set(r.usuario);
    return r.usuario;
  }

  logout(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this.usuario.set(null);
    this.router.navigate(['/login']);
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const authReq = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(authReq).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !req.url.includes('/auth/login') && token) {
        inject(AuthService).logout();
      }
      return throwError(() => err);
    })
  );
};

const CONFIG_DEFECTO: Config = {
  nombre: 'Mi Tienda',
  nit: '',
  direccion: '',
  telefono: '',
  mensaje_pie_ticket: '¡Gracias por su compra!',
  ancho_papel: '80mm',
  nombre_impresora_windows: '',
  unidad_peso: 'libra',
  modo_impresion: 'navegador',
  imprimir_automatico: 1,
  abrir_cajon_automatico: 1,
};

@Injectable({ providedIn: 'root' })
export class ConfigService {
  private api = inject(ApiService);
  readonly config = signal<Config>(CONFIG_DEFECTO);

  async cargar(): Promise<Config> {
    try {
      const c = await this.api.get<Config>('/configuracion');
      this.aplicar(c);
    } catch {
      /* sin conexión: se mantiene la configuración por defecto */
    }
    return this.config();
  }

  aplicar(c: Config): void {
    this.config.set(c);
    document.title = `${c.nombre} · POS`;
  }
}

@Injectable({ providedIn: 'root' })
export class TurnoService {
  private api = inject(ApiService);
  /** undefined = cargando, null = sin turno abierto */
  readonly actual = signal<ResumenTurno | null | undefined>(undefined);

  async refrescar(): Promise<ResumenTurno | null> {
    try {
      const r = await this.api.get<ResumenTurno | null>('/turnos/actual');
      this.actual.set(r);
      return r;
    } catch {
      return this.actual() ?? null;
    }
  }
}

export interface Toast {
  id: number;
  tipo: 'ok' | 'error' | 'info' | 'warn';
  texto: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  private mostrar(tipo: Toast['tipo'], texto: string, ms: number) {
    const id = ++this.seq;
    this.toasts.update((t) => [...t.slice(-3), { id, tipo, texto }]);
    setTimeout(() => this.cerrar(id), ms);
  }
  ok(t: string) { this.mostrar('ok', t, 2500); }
  info(t: string) { this.mostrar('info', t, 3500); }
  warn(t: string) { this.mostrar('warn', t, 5000); }
  error(t: string) { this.mostrar('error', t, 6000); }
  cerrar(id: number) { this.toasts.update((t) => t.filter((x) => x.id !== id)); }
}

/** Lleva la cuenta de modales abiertos (para pausar el lector de código de barras). */
@Injectable({ providedIn: 'root' })
export class ModalService {
  readonly abiertos = signal(0);
  abrir() { this.abiertos.update((n) => n + 1); }
  cerrar() { this.abiertos.update((n) => Math.max(0, n - 1)); }
}

const TEMA_KEY = 'pos_tema';

/** Modo claro / oscuro configurable por cualquier perfil y persistido en el equipo. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly oscuro = signal<boolean>(this.leer());

  constructor() {
    this.aplicar(this.oscuro());
  }

  private leer(): boolean {
    try {
      return localStorage.getItem(TEMA_KEY) === 'oscuro';
    } catch {
      return false;
    }
  }

  toggle(): void {
    this.setOscuro(!this.oscuro());
  }

  setOscuro(valor: boolean): void {
    this.oscuro.set(valor);
    this.aplicar(valor);
    try {
      localStorage.setItem(TEMA_KEY, valor ? 'oscuro' : 'claro');
    } catch {
      /* ignorar si localStorage no está disponible */
    }
  }

  private aplicar(valor: boolean): void {
    document.documentElement.classList.toggle('dark', valor);
  }
}
