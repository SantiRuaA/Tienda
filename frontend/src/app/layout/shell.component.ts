import { Component, inject, OnInit } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService, ConfigService, ThemeService, TurnoService } from '../core/services';
import { PrintService } from '../core/print.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="h-screen w-screen flex flex-col bg-slate-100 no-print overflow-hidden">
      <!-- Barra superior -->
      <header class="bg-slate-900 text-white px-3 py-2 flex items-center gap-2 shrink-0 shadow-md">
        <a routerLink="/pos" class="flex items-center gap-2 pr-2 border-r border-slate-700 min-w-0 max-w-[230px]">
          <span class="h-10 w-10 rounded-xl bg-emerald-500 text-slate-950 font-black text-xl flex items-center justify-center shrink-0">
            🛒
          </span>
          <div class="truncate">
            <div class="font-extrabold text-lg leading-tight truncate">{{ cfg.config().nombre }}</div>
            <div class="text-xs text-slate-400 truncate">{{ auth.usuario()?.nombre }} · {{ auth.usuario()?.rol }}</div>
          </div>
        </a>

        <!-- Navegación principal táctil -->
        <nav class="flex items-center gap-1.5 flex-1 overflow-x-auto py-0.5">
          <a routerLink="/pos" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
            <span>🧾</span><span>Caja</span>
          </a>
          <a routerLink="/inventario" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
            <span>📦</span><span>Inventario</span>
          </a>
          <a routerLink="/fiados" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
            <span>📒</span><span>Fiados</span>
          </a>
          <a routerLink="/historial" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
            <span>📋</span><span>Ventas / Kardex</span>
          </a>
          <a routerLink="/turno" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
            <span>💰</span><span>Turno</span>
            @if (turno.actual(); as t) {
              <span class="h-2.5 w-2.5 rounded-full bg-emerald-400 inline-block"></span>
            } @else if (turno.actual() === null) {
              <span class="h-2.5 w-2.5 rounded-full bg-red-400 inline-block"></span>
            }
          </a>
          @if (auth.esAdmin()) {
            <a routerLink="/reportes" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
              <span>📊</span><span>Reportes</span>
            </a>
            <a routerLink="/configuracion" routerLinkActive="bg-blue-600 text-white shadow" class="nav-btn">
              <span>⚙️</span><span>Config</span>
            </a>
          }
        </nav>

        <!-- Acciones rápidas -->
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            class="min-h-12 min-w-12 px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition active:scale-95"
            [class]="theme.oscuro() ? 'bg-indigo-950/90 hover:bg-indigo-900 border-indigo-500/70 text-amber-300 shadow-inner' : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-indigo-200'"
            (click)="theme.toggle()"
            [title]="theme.oscuro() ? 'Cambiar a modo claro' : 'Activar modo oscuro'"
            [attr.aria-label]="theme.oscuro() ? 'Cambiar a modo claro' : 'Activar modo oscuro'"
          >
            @if (theme.oscuro()) {
              <!-- Sol minimalista para volver a modo claro -->
              <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.25" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            } @else {
              <!-- Luna creciente con destellos para activar modo oscuro -->
              <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" fill="currentColor" fill-opacity="0.22" />
                <path d="M17.5 4.5v2M16.5 5.5h2M20.5 8.5v1.5M19.75 9.25h1.5" stroke-width="1.8" />
              </svg>
            }
          </button>
          <button
            type="button"
            class="min-h-12 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-bold flex items-center gap-1.5"
            (click)="print.abrirCajon()"
            title="Abrir cajón monedero"
          >
            <span>🗄️</span><span class="hidden xl:inline">Cajón</span>
          </button>
          <button
            type="button"
            class="min-h-12 px-3 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-sm font-bold"
            (click)="auth.logout()"
            title="Cambiar de usuario / Cerrar sesión"
          >
            Salir
          </button>
        </div>
      </header>

      <!-- Contenido de la ruta activa -->
      <main class="flex-1 min-h-0 overflow-hidden flex flex-col">
        <router-outlet />
      </main>
    </div>
  `,
  styles: `
    .nav-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      min-height: 3rem;
      padding: 0 0.85rem;
      border-radius: 0.75rem;
      font-weight: 700;
      font-size: 0.95rem;
      color: #cbd5e1;
      white-space: nowrap;
      transition: background-color 120ms, color 120ms;
    }
    .nav-btn:hover {
      background: #1e293b;
      color: #fff;
    }
  `,
})
export class ShellComponent implements OnInit {
  auth = inject(AuthService);
  cfg = inject(ConfigService);
  turno = inject(TurnoService);
  print = inject(PrintService);
  theme = inject(ThemeService);

  ngOnInit() {
    this.cfg.cargar();
    this.turno.refrescar();
  }
}
