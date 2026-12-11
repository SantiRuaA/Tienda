import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, ConfigService, errorMsg, ToastService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { Config, Usuario } from '../../core/models';
import { FechaPipe } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';

interface ImpresoraWin {
  nombre: string;
  predeterminada: boolean;
  fuera_de_linea: boolean;
  puerto: string;
}

interface InfoBackup {
  archivo: string;
  tamano_bytes: number;
  fecha: string;
}

@Component({
  selector: 'app-configuracion-page',
  imports: [FormsModule, FechaPipe, ModalComponent],
  template: `
    <div class="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <!-- Datos del negocio -->
        <form class="card p-5 flex flex-col gap-3" (ngSubmit)="guardarConfig()">
          <h2 class="text-xl font-black text-slate-900">🏪 Datos del negocio</h2>
          <p class="text-sm text-slate-500 -mt-2">
            El nombre se refleja automáticamente en la barra superior y en el encabezado de todos los tickets.
          </p>

          <div>
            <label class="label">Nombre del negocio *</label>
            <input type="text" class="input font-bold" required [(ngModel)]="form.nombre" name="nombre" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="label">NIT / Cédula</label>
              <input type="text" class="input" [(ngModel)]="form.nit" name="nit" />
            </div>
            <div>
              <label class="label">Teléfono / WhatsApp</label>
              <input type="text" class="input" [(ngModel)]="form.telefono" name="tel" />
            </div>
          </div>
          <div>
            <label class="label">Dirección</label>
            <input type="text" class="input" [(ngModel)]="form.direccion" name="dir" />
          </div>
          <div>
            <label class="label">Mensaje pie de ticket</label>
            <input type="text" class="input" [(ngModel)]="form.mensaje_pie_ticket" name="pie" />
          </div>
          <div>
            <label class="label">Unidad base para productos por peso</label>
            <select class="input" [(ngModel)]="form.unidad_peso" name="upeso">
              <option value="libra">Libra (500 gramos) — tradicional en Colombia</option>
              <option value="kilo">Kilogramo (1.000 gramos)</option>
            </select>
          </div>

          <button type="submit" class="btn btn-success min-h-14 text-lg font-black mt-2">
            💾 Guardar datos del negocio
          </button>
        </form>

        <!-- Impresora térmica y cajón monedero -->
        <div class="card p-5 flex flex-col gap-3">
          <h2 class="text-xl font-black text-slate-900">🖨️ Impresora térmica y cajón monedero</h2>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="label">Ancho de papel</label>
              <select class="input" [(ngModel)]="form.ancho_papel">
                <option value="58mm">58 mm (tirilla angosta)</option>
                <option value="80mm">80 mm (tirilla estándar)</option>
              </select>
            </div>
            <div>
              <label class="label">Modo de impresión</label>
              <select class="input" [(ngModel)]="form.modo_impresion">
                <option value="navegador">Navegador (--kiosk-printing)</option>
                <option value="escpos">ESC/POS directo (Windows RAW)</option>
              </select>
            </div>
          </div>

          <div>
            <div class="flex justify-between items-center mb-1">
              <label class="label mb-0">Impresora instalada en Windows</label>
              <button type="button" class="text-xs font-bold text-blue-700 underline" (click)="cargarImpresoras()">
                Detectar impresoras
              </button>
            </div>
            <select class="input" [(ngModel)]="form.nombre_impresora_windows">
              <option value="">(Ninguna seleccionada)</option>
              @for (imp of impresoras(); track imp.nombre) {
                <option [value]="imp.nombre">
                  {{ imp.nombre }}{{ imp.predeterminada ? ' (Predeterminada)' : '' }}{{ imp.fuera_de_linea ? ' [Sin conexión]' : '' }}
                </option>
              }
            </select>
          </div>

          <div class="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-2.5 border">
            <span class="font-bold text-sm">Imprimir ticket automáticamente al cobrar</span>
            <button type="button" class="switch" [class]="form.imprimir_automatico ? 'bg-emerald-600' : 'bg-slate-300'"
              (click)="form.imprimir_automatico = form.imprimir_automatico ? 0 : 1">
              <span class="switch-dot" [class]="form.imprimir_automatico ? 'translate-x-7' : 'translate-x-1'"></span>
            </button>
          </div>
          <div class="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-2.5 border">
            <span class="font-bold text-sm">Abrir cajón monedero automáticamente en ventas en efectivo</span>
            <button type="button" class="switch" [class]="form.abrir_cajon_automatico ? 'bg-emerald-600' : 'bg-slate-300'"
              (click)="form.abrir_cajon_automatico = form.abrir_cajon_automatico ? 0 : 1">
              <span class="switch-dot" [class]="form.abrir_cajon_automatico ? 'translate-x-7' : 'translate-x-1'"></span>
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-1">
            <button type="button" class="btn btn-primary text-sm" (click)="guardarConfig()">Guardar</button>
            <button type="button" class="btn btn-light text-sm" (click)="probarImpresion()">🖨️ Probar ticket</button>
            <button type="button" class="btn btn-warn text-sm" (click)="print.abrirCajon()">🗄️ Probar cajón</button>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <!-- Gestión de Usuarios y PIN -->
        <div class="card p-5 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-xl font-black text-slate-900">👥 Usuarios y PIN</h2>
            <button type="button" class="btn btn-success min-h-11 text-sm font-bold" (click)="abrirUsuario(null)">
              + Nuevo usuario
            </button>
          </div>
          <table class="tabla">
            <thead><tr><th>Nombre</th><th>Rol</th><th>Estado</th><th class="text-right">Acción</th></tr></thead>
            <tbody>
              @for (u of usuarios(); track u.id) {
                <tr>
                  <td class="font-bold">{{ u.nombre }}</td>
                  <td><span class="badge bg-blue-100 text-blue-800">{{ u.rol }}</span></td>
                  <td>
                    <span class="badge" [class]="u.activo ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'">
                      {{ u.activo ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td class="text-right">
                    <button type="button" class="btn btn-light min-h-10 px-3 text-sm" (click)="abrirUsuario(u)">Editar / PIN</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <!-- Copias de seguridad -->
        <div class="card p-5 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-xl font-black text-slate-900">💾 Copias de seguridad</h2>
              <div class="text-xs text-slate-500 break-all">{{ carpetaBackups() }}</div>
            </div>
            <button type="button" class="btn btn-primary font-extrabold" [disabled]="haciendoBackup()" (click)="hacerBackup()">
              {{ haciendoBackup() ? 'Guardando...' : '💾 Hacer copia de seguridad ahora' }}
            </button>
          </div>

          <div class="max-h-56 overflow-y-auto">
            <table class="tabla">
              <thead><tr><th>Archivo</th><th class="text-right">Tamaño</th><th class="text-right">Fecha</th></tr></thead>
              <tbody>
                @for (b of backups(); track b.archivo) {
                  <tr>
                    <td class="font-mono text-xs font-bold">{{ b.archivo }}</td>
                    <td class="text-right text-xs">{{ (b.tamano_bytes / 1024).toFixed(0) }} KB</td>
                    <td class="text-right text-xs">{{ b.fecha | fechaCo }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="3" class="text-center text-slate-400 py-6">Aún no hay copias en /backups.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL: Crear / Editar Usuario -->
    @if (modalUsuario()) {
      <app-modal [titulo]="formUser.id ? 'Editar usuario' : 'Nuevo usuario'" ancho="max-w-md" (cerrar)="modalUsuario.set(false)">
        <form class="flex flex-col gap-3" (ngSubmit)="guardarUsuario()">
          <div>
            <label class="label">Nombre *</label>
            <input type="text" class="input" required [(ngModel)]="formUser.nombre" name="unombre" />
          </div>
          <div>
            <label class="label">Rol</label>
            <select class="input" [(ngModel)]="formUser.rol" name="urol">
              <option value="cajero">Cajero</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
          <div>
            <label class="label">{{ formUser.id ? 'Nuevo PIN de 4 dígitos (dejar vacío para no cambiar)' : 'PIN de 4 dígitos *' }}</label>
            <input type="password" inputmode="numeric" maxlength="4" class="input text-center text-2xl tracking-[0.5em]"
              [(ngModel)]="formUser.pin" name="upin" [required]="!formUser.id" />
          </div>
          @if (formUser.id) {
            <label class="flex items-center gap-2 font-bold">
              <input type="checkbox" class="h-5 w-5" [(ngModel)]="formUser.activo" name="uact" />
              <span>Usuario activo</span>
            </label>
          }
          <button type="submit" class="btn btn-success min-h-14 font-black w-full">Guardar usuario</button>
        </form>
      </app-modal>
    }
  `,
})
export class ConfiguracionPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private cfg = inject(ConfigService);
  print = inject(PrintService);

  form: Config = { ...this.cfg.config() };
  impresoras = signal<ImpresoraWin[]>([]);
  usuarios = signal<Usuario[]>([]);
  backups = signal<InfoBackup[]>([]);
  carpetaBackups = signal('');
  haciendoBackup = signal(false);

  modalUsuario = signal(false);
  formUser = { id: 0, nombre: '', rol: 'cajero', pin: '', activo: true };

  async ngOnInit() {
    const c = await this.cfg.cargar();
    this.form = { ...c };
    this.cargarImpresoras();
    this.cargarUsuarios();
    this.cargarBackups();
  }

  async cargarImpresoras() {
    this.impresoras.set(await this.api.get<ImpresoraWin[]>('/impresion/impresoras').catch(() => []));
  }

  async cargarUsuarios() {
    this.usuarios.set(await this.api.get<Usuario[]>('/usuarios').catch(() => []));
  }

  async cargarBackups() {
    try {
      const r = await this.api.get<{ carpeta: string; archivos: InfoBackup[] }>('/backup');
      this.carpetaBackups.set(r.carpeta);
      this.backups.set(r.archivos);
    } catch { /* sin backups */ }
  }

  async guardarConfig() {
    try {
      const actualizado = await this.api.put<Config>('/configuracion', this.form);
      this.cfg.aplicar(actualizado);
      this.form = { ...actualizado };
      this.toast.ok('Configuración guardada');
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async probarImpresion() {
    if (this.form.modo_impresion === 'escpos') {
      try {
        const r = await this.api.post<{ ok: boolean; mensaje: string }>('/impresion/prueba', {
          nombre_impresora_windows: this.form.nombre_impresora_windows,
        });
        r.ok ? this.toast.ok(r.mensaje) : this.toast.warn(r.mensaje);
      } catch (e) {
        this.toast.error(errorMsg(e));
      }
    } else {
      await this.print.imprimirNavegador({ tipo: 'prueba' });
    }
  }

  abrirUsuario(u: Usuario | null) {
    this.formUser = u
      ? { id: u.id, nombre: u.nombre, rol: u.rol, pin: '', activo: !!u.activo }
      : { id: 0, nombre: '', rol: 'cajero', pin: '', activo: true };
    this.modalUsuario.set(true);
  }

  async guardarUsuario() {
    try {
      const body: Record<string, unknown> = {
        nombre: this.formUser.nombre,
        rol: this.formUser.rol,
        activo: this.formUser.activo,
      };
      if (this.formUser.pin) body['pin'] = this.formUser.pin;
      if (this.formUser.id) await this.api.put(`/usuarios/${this.formUser.id}`, body);
      else await this.api.post('/usuarios', body);
      this.modalUsuario.set(false);
      this.toast.ok('Usuario guardado');
      this.cargarUsuarios();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async hacerBackup() {
    this.haciendoBackup.set(true);
    try {
      const r = await this.api.post<{ archivo: string }>('/backup');
      this.toast.ok(`Copia creada: ${r.archivo}`);
      this.cargarBackups();
    } catch (e) {
      this.toast.error(errorMsg(e));
    } finally {
      this.haciendoBackup.set(false);
    }
  }
}
