import { Component, HostListener, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, ConfigService, errorMsg, ThemeService, TurnoService } from '../../core/services';
import { TecladoComponent } from '../../shared/teclado.component';

@Component({
  selector: 'app-login-page',
  imports: [TecladoComponent],
  template: `
    <div class="relative flex-1 min-h-0 w-full bg-slate-900 flex justify-center overflow-y-auto p-3 sm:p-4">
      <button
        type="button"
        class="fixed top-4 right-4 z-10 min-h-12 px-3.5 rounded-2xl border font-bold text-sm flex items-center gap-2 shadow-lg transition active:scale-95"
        [class]="theme.oscuro() ? 'bg-indigo-950/90 hover:bg-indigo-900 border-indigo-500/70 text-amber-300' : 'bg-slate-800/90 hover:bg-slate-700 border-slate-600 text-indigo-200'"
        (click)="theme.toggle()"
        [title]="theme.oscuro() ? 'Cambiar a modo claro' : 'Activar modo oscuro'"
      >
        @if (theme.oscuro()) {
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.25" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
          </svg>
          <span>Modo claro</span>
        } @else {
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" fill="currentColor" fill-opacity="0.22" />
            <path d="M17.5 4.5v2M16.5 5.5h2M20.5 8.5v1.5M19.75 9.25h1.5" stroke-width="1.8" />
          </svg>
          <span>Modo oscuro</span>
        }
      </button>
      <div class="bg-white rounded-3xl shadow-2xl w-full max-w-md p-5 sm:p-6 my-auto flex flex-col items-center">
        <div class="h-14 w-14 rounded-2xl bg-emerald-500 text-slate-950 text-3xl flex items-center justify-center shadow mb-2">
          🛒
        </div>
        <h1 class="text-2xl sm:text-3xl font-black text-slate-900 text-center">{{ cfg.config().nombre }}</h1>
        <p class="text-slate-500 font-medium mt-0.5 mb-3 text-center">Ingrese su PIN de 4 dígitos</p>

        <!-- Indicadores de PIN -->
        <div class="flex gap-3 mb-3">
          @for (i of [0, 1, 2, 3]; track i) {
            <div
              class="h-12 w-12 rounded-2xl border-2 flex items-center justify-center text-2xl font-black transition"
              [class]="pin().length > i ? 'bg-blue-700 border-blue-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-400'"
            >
              {{ pin().length > i ? '●' : '' }}
            </div>
          }
        </div>

        @if (error()) {
          <div class="w-full rounded-xl bg-red-100 border border-red-300 text-red-800 px-3 py-2 text-center font-bold text-sm mb-4">
            {{ error() }}
          </div>
        } @else {
          <div class="h-7 mb-2 text-sm text-slate-400">
            @if (cargando()) { Verificando PIN... }
          </div>
        }

        <div class="w-full">
          <app-teclado
            (digito)="agregar($event)"
            (borrar)="borrar()"
            (limpiar)="limpiar()"
          />
        </div>

        <div class="mt-5 text-xs text-slate-400 text-center">
          PIN inicial: Admin <b class="text-slate-600">1234</b> · Cajero <b class="text-slate-600">0000</b>
        </div>
      </div>
    </div>
  `,
})
export class LoginPage implements OnInit {
  private auth = inject(AuthService);
  private turno = inject(TurnoService);
  private router = inject(Router);
  cfg = inject(ConfigService);
  theme = inject(ThemeService);

  pin = signal('');
  error = signal('');
  cargando = signal(false);

  ngOnInit() {
    if (this.auth.usuario()) {
      this.router.navigate(['/pos']);
      return;
    }
    this.cfg.cargar();
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      this.agregar(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      this.borrar();
    } else if (e.key === 'Escape') {
      this.limpiar();
    }
  }

  agregar(d: string) {
    if (this.cargando() || this.pin().length >= 4) return;
    this.error.set('');
    const nuevo = (this.pin() + d).slice(0, 4);
    this.pin.set(nuevo);
    if (nuevo.length === 4) this.ingresar(nuevo);
  }

  borrar() {
    if (this.cargando()) return;
    this.error.set('');
    this.pin.update((p) => p.slice(0, -1));
  }

  limpiar() {
    if (this.cargando()) return;
    this.error.set('');
    this.pin.set('');
  }

  private async ingresar(pin: string) {
    this.cargando.set(true);
    try {
      await this.auth.login(pin);
      await this.turno.refrescar();
      this.router.navigate(['/pos']);
    } catch (e) {
      this.error.set(errorMsg(e));
      this.pin.set('');
    } finally {
      this.cargando.set(false);
    }
  }
}
