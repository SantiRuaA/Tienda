import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { ResumenTurno, Turno } from '../../core/models';
import { CopPipe, FechaPipe, ICONO_METODO, NOMBRE_METODO } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

@Component({
  selector: 'app-turno-page',
  imports: [FormsModule, CopPipe, FechaPipe, ModalComponent, TecladoComponent],
  template: `
    <div class="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
      @if (turno.actual(); as r) {
        <!-- Cabecera del turno abierto -->
        <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="badge bg-emerald-100 text-emerald-800 text-sm">🟢 TURNO #{{ r.turno.id }} ABIERTO</span>
              <span class="text-sm text-slate-500">Desde {{ r.turno.fecha_apertura | fechaCo }}</span>
            </div>
            <h2 class="text-2xl font-black text-slate-900 mt-1">Responsable: {{ r.turno.usuario_nombre }}</h2>
          </div>
          <div class="flex gap-2 flex-wrap">
            <button type="button" class="btn btn-warn font-extrabold" (click)="abrirEgreso()">💸 Registrar egreso</button>
            <button type="button" class="btn btn-light" (click)="print.imprimirCierre(r)">🖨️ Imprimir parcial</button>
            <button type="button" class="btn btn-danger font-black" (click)="abrirCierre()">🔒 Cerrar turno / Arqueo</button>
          </div>
        </div>

        <!-- KPIs del turno -->
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div class="card p-4 bg-slate-900 text-white">
            <div class="text-xs font-bold uppercase text-slate-400">Efectivo esperado en caja</div>
            <div class="text-3xl font-black text-emerald-400 mt-1">{{ r.totales.total_efectivo_esperado | cop }}</div>
            <div class="text-xs text-slate-400 mt-1">Base + Efec. ventas + Abonos efec. − Egresos</div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Total vendido ({{ r.num_ventas }})</div>
            <div class="text-3xl font-black text-blue-800 mt-1">{{ r.total_vendido | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">Anuladas: {{ r.ventas_anuladas }}</div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Abonos de fiados</div>
            <div class="text-3xl font-black text-emerald-700 mt-1">
              {{ (r.totales.total_abonos_efectivo + r.totales.total_abonos_transferencia) | cop }}
            </div>
            <div class="text-xs text-slate-500 mt-1">
              Efec: {{ r.totales.total_abonos_efectivo | cop }} · Transf: {{ r.totales.total_abonos_transferencia | cop }}
            </div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Egresos en efectivo</div>
            <div class="text-3xl font-black text-red-600 mt-1">{{ r.totales.total_egresos | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">{{ r.egresos.length }} registro(s)</div>
          </div>
        </div>

        <!-- Detalle ventas por método + Lista de egresos -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div class="card p-4">
            <h3 class="font-extrabold text-lg mb-3">Resumen por método de pago</h3>
            <div class="divide-y divide-slate-200">
              <div class="py-2 flex justify-between font-semibold">
                <span>🏦 Base inicial</span><span>{{ r.totales.monto_base | cop }}</span>
              </div>
              @for (m of metodosLista; track m) {
                <div class="py-2 flex justify-between">
                  <span>{{ iconoMetodo[m] }} Ventas {{ nombreMetodo[m] }}</span>
                  <span class="font-bold">{{ r.ventas_por_metodo[m] | cop }}</span>
                </div>
              }
              <div class="py-2 flex justify-between text-emerald-700 font-semibold">
                <span>📒 Abonos en efectivo</span><span>+{{ r.totales.total_abonos_efectivo | cop }}</span>
              </div>
              <div class="py-2 flex justify-between text-emerald-700 font-semibold">
                <span>📲 Abonos por transferencia</span><span>+{{ r.totales.total_abonos_transferencia | cop }}</span>
              </div>
              <div class="py-2 flex justify-between text-red-600 font-semibold">
                <span>💸 Egresos de caja</span><span>−{{ r.totales.total_egresos | cop }}</span>
              </div>
            </div>
          </div>

          <div class="card p-4 flex flex-col">
            <div class="flex justify-between items-center mb-3">
              <h3 class="font-extrabold text-lg">Egresos del turno</h3>
              <button type="button" class="btn btn-light min-h-10 text-sm" (click)="abrirEgreso()">+ Nuevo egreso</button>
            </div>
            <div class="flex-1 overflow-y-auto max-h-72">
              <table class="tabla">
                <thead><tr><th>Hora</th><th>Concepto</th><th class="text-right">Monto</th></tr></thead>
                <tbody>
                  @for (e of r.egresos; track e.id) {
                    <tr>
                      <td class="text-xs text-slate-500 whitespace-nowrap">{{ e.fecha | fechaCo }}</td>
                      <td class="font-semibold">{{ e.concepto }}</td>
                      <td class="text-right font-black text-red-600">−{{ e.monto | cop }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="3" class="text-center text-slate-400 py-6">Sin egresos en este turno.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      } @else {
        <!-- No hay turno abierto -->
        <div class="card p-5 max-w-3xl mx-auto w-full grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div class="flex flex-col gap-3">
            <div>
              <div class="text-3xl mb-1">🔓</div>
              <h2 class="text-2xl font-black">No hay turno de caja abierto</h2>
              <p class="text-slate-600 text-sm">Ingrese el efectivo base para iniciar la jornada.</p>
            </div>
            <div class="rounded-2xl bg-slate-900 text-emerald-400 px-4 py-3 text-right text-4xl font-black">
              {{ baseAbrir() | cop }}
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              @for (b of [0, 50000, 100000, 150000, 200000, 300000]; track b) {
                <button type="button" class="btn btn-light text-sm px-2" (click)="baseAbrir.set(b)">{{ b | cop }}</button>
              }
            </div>
            <button type="button" class="btn btn-success min-h-14 text-lg font-black w-full" (click)="abrirTurno()">
              ✓ Abrir turno ahora
            </button>
          </div>
          <div>
            <app-teclado
              [mostrarDobleCero]="true"
              (digito)="baseAbrir.set(agregarDigitos(baseAbrir(), $event))"
              (borrar)="baseAbrir.set(Math.floor(baseAbrir() / 10))"
              (limpiar)="baseAbrir.set(0)"
            />
          </div>
        </div>
      }

      <!-- Historial de turnos -->
      <div class="card p-4">
        <h3 class="font-extrabold text-lg mb-3">Historial de turnos</h3>
        <div class="overflow-x-auto">
          <table class="tabla">
            <thead>
              <tr>
                <th>#</th>
                <th>Responsable</th>
                <th>Apertura</th>
                <th>Cierre</th>
                <th class="text-right">Base</th>
                <th class="text-right">Esperado</th>
                <th class="text-right">Contado</th>
                <th class="text-right">Diferencia</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              @for (t of historial(); track t.id) {
                <tr>
                  <td class="font-bold">#{{ t.id }}</td>
                  <td>{{ t.usuario_nombre }}</td>
                  <td class="text-sm">{{ t.fecha_apertura | fechaCo }}</td>
                  <td class="text-sm">{{ t.fecha_cierre ? (t.fecha_cierre | fechaCo) : '—' }}</td>
                  <td class="text-right">{{ t.monto_base | cop }}</td>
                  <td class="text-right font-semibold">{{ t.total_efectivo_esperado | cop }}</td>
                  <td class="text-right font-semibold">{{ t.efectivo_contado !== null ? (t.efectivo_contado | cop) : '—' }}</td>
                  <td class="text-right font-black"
                    [class]="(t.diferencia ?? 0) === 0 ? 'text-emerald-700' : (t.diferencia ?? 0) > 0 ? 'text-blue-700' : 'text-red-600'">
                    {{ t.diferencia !== null ? (t.diferencia | cop) : '—' }}
                  </td>
                  <td>
                    <span class="badge" [class]="t.estado === 'abierto' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'">
                      {{ t.estado === 'abierto' ? 'Abierto' : 'Cerrado' }}
                    </span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- MODAL: Registrar egreso -->
    @if (modalEgreso()) {
      <app-modal titulo="💸 Registrar egreso en efectivo" ancho="max-w-md" (cerrar)="modalEgreso.set(false)">
        <div class="flex flex-col gap-3">
          <div>
            <label class="label">Concepto *</label>
            <input type="text" class="input" placeholder="Ej: Pago camión de leche, gaseosas, domicilio..." [(ngModel)]="egresoConcepto" />
          </div>
          <div class="rounded-2xl bg-slate-900 text-amber-400 px-4 py-3 text-right text-4xl font-black">
            {{ egresoMonto() | cop }}
          </div>
          <app-teclado
            [mostrarDobleCero]="true"
            (digito)="egresoMonto.set(agregarDigitos(egresoMonto(), $event))"
            (borrar)="egresoMonto.set(Math.floor(egresoMonto() / 10))"
            (limpiar)="egresoMonto.set(0)"
          />
          <button
            type="button"
            class="btn btn-warn min-h-14 text-lg font-black w-full"
            [disabled]="!egresoConcepto.trim() || egresoMonto() <= 0"
            (click)="confirmarEgreso()"
          >
            Guardar egreso
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Cierre / Arqueo de caja -->
    @if (modalCierre() && turno.actual(); as r) {
      <app-modal titulo="🔒 Cierre y Arqueo de Caja" ancho="max-w-lg" (cerrar)="modalCierre.set(false)">
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between bg-slate-100 rounded-xl px-4 py-2.5">
            <span class="font-bold text-slate-700">Modo cierre guiado (mostrar esperado)</span>
            <button type="button" class="switch" [class]="mostrarEsperado() ? 'bg-blue-600' : 'bg-slate-300'" (click)="mostrarEsperado.set(!mostrarEsperado())">
              <span class="switch-dot" [class]="mostrarEsperado() ? 'translate-x-7' : 'translate-x-1'"></span>
            </button>
          </div>

          @if (mostrarEsperado()) {
            <div class="grid grid-cols-2 gap-2">
              <div class="rounded-xl bg-slate-100 p-3">
                <div class="text-xs font-bold text-slate-500">Efectivo esperado</div>
                <div class="text-2xl font-black text-slate-900">{{ r.totales.total_efectivo_esperado | cop }}</div>
              </div>
              <div class="rounded-xl p-3" [class]="diferenciaCierre() === 0 ? 'bg-emerald-100 text-emerald-900' : diferenciaCierre() > 0 ? 'bg-blue-100 text-blue-900' : 'bg-red-100 text-red-900'">
                <div class="text-xs font-bold">{{ diferenciaCierre() === 0 ? 'Cuadrado' : diferenciaCierre() > 0 ? 'Sobrante' : 'Faltante' }}</div>
                <div class="text-2xl font-black">{{ diferenciaCierre() | cop }}</div>
              </div>
            </div>
          }

          <div>
            <div class="text-xs font-bold uppercase text-slate-500 mb-1">Efectivo contado en caja</div>
            <div class="rounded-2xl bg-slate-900 text-emerald-400 px-4 py-3 text-right text-4xl font-black">
              {{ efectivoContado() | cop }}
            </div>
          </div>

          <app-teclado
            [mostrarDobleCero]="true"
            (digito)="efectivoContado.set(agregarDigitos(efectivoContado(), $event))"
            (borrar)="efectivoContado.set(Math.floor(efectivoContado() / 10))"
            (limpiar)="efectivoContado.set(0)"
          />

          <input type="text" class="input text-base" placeholder="Observaciones del cierre (opcional)" [(ngModel)]="obsCierre" />

          <button type="button" class="btn btn-danger min-h-14 text-xl font-black w-full" (click)="confirmarCierre()">
            ✓ Confirmar cierre de turno
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Resumen de turno recién cerrado -->
    @if (turnoCerrado(); as c) {
      <app-modal titulo="✅ Turno cerrado" ancho="max-w-md" (cerrar)="turnoCerrado.set(null)">
        <div class="flex flex-col gap-3 text-center">
          <div class="text-lg font-bold text-slate-600">Turno #{{ c.turno.id }}</div>
          <div class="grid grid-cols-2 gap-2 text-left bg-slate-100 rounded-xl p-3">
            <div>Esperado: <b>{{ c.totales.total_efectivo_esperado | cop }}</b></div>
            <div>Contado: <b>{{ c.turno.efectivo_contado | cop }}</b></div>
          </div>
          <div class="rounded-2xl p-4"
            [class]="(c.turno.diferencia ?? 0) === 0 ? 'bg-emerald-100 text-emerald-900' : (c.turno.diferencia ?? 0) > 0 ? 'bg-blue-100 text-blue-900' : 'bg-red-100 text-red-900'">
            <div class="text-sm font-bold uppercase">
              {{ (c.turno.diferencia ?? 0) === 0 ? 'Caja cuadrada' : (c.turno.diferencia ?? 0) > 0 ? 'Sobrante' : 'Faltante' }}
            </div>
            <div class="text-4xl font-black">{{ c.turno.diferencia | cop }}</div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" class="btn btn-light" (click)="print.imprimirCierre(c)">🖨️ Imprimir cierre</button>
            <button type="button" class="btn btn-primary font-bold" (click)="turnoCerrado.set(null)">Listo</button>
          </div>
        </div>
      </app-modal>
    }
  `,
})
export class TurnoPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  turno = inject(TurnoService);
  print = inject(PrintService);

  Math = Math;
  metodosLista = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado'] as const;
  nombreMetodo = NOMBRE_METODO;
  iconoMetodo = ICONO_METODO;

  historial = signal<Turno[]>([]);
  baseAbrir = signal(100000);

  modalEgreso = signal(false);
  egresoConcepto = '';
  egresoMonto = signal(0);

  modalCierre = signal(false);
  mostrarEsperado = signal(false); // cierre ciego por defecto, alternable a guiado
  efectivoContado = signal(0);
  obsCierre = '';
  turnoCerrado = signal<ResumenTurno | null>(null);

  diferenciaCierre = computed(() => {
    const r = this.turno.actual();
    if (!r) return 0;
    return this.efectivoContado() - r.totales.total_efectivo_esperado;
  });

  ngOnInit() {
    this.cargar();
  }

  async cargar() {
    await this.turno.refrescar();
    this.historial.set(await this.api.get<Turno[]>('/turnos').catch(() => []));
  }

  async abrirTurno() {
    try {
      const r = await this.api.post<ResumenTurno>('/turnos/abrir', { monto_base: this.baseAbrir() });
      this.turno.actual.set(r);
      this.toast.ok('Turno abierto');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirEgreso() {
    this.egresoConcepto = '';
    this.egresoMonto.set(0);
    this.modalEgreso.set(true);
  }

  async confirmarEgreso() {
    try {
      const r = await this.api.post<ResumenTurno>('/turnos/egresos', {
        concepto: this.egresoConcepto,
        monto: this.egresoMonto(),
      });
      this.turno.actual.set(r);
      this.modalEgreso.set(false);
      this.toast.ok('Egreso registrado');
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirCierre() {
    this.efectivoContado.set(0);
    this.obsCierre = '';
    this.mostrarEsperado.set(false);
    this.modalCierre.set(true);
  }

  async confirmarCierre() {
    try {
      const cerrado = await this.api.post<ResumenTurno>('/turnos/cerrar', {
        efectivo_contado: this.efectivoContado(),
        observaciones: this.obsCierre,
      });
      this.modalCierre.set(false);
      this.turnoCerrado.set(cerrado);
      this.turno.actual.set(null);
      this.toast.ok('Turno cerrado');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  agregarDigitos(actual: number, d: string): number {
    const str = (actual === 0 ? '' : String(actual)) + d;
    return Math.min(99999999, Number(str) || 0);
  }
}
