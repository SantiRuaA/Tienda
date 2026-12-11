import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { ResumenTurno, Turno } from '../../core/models';
import { CopPipe, FechaPipe, ICONO_METODO, NOMBRE_METODO } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const MOTIVOS_BASE = [
  'Error al digitar la base',
  'Reconteo de efectivo inicial',
  'Se agregó sencillo',
  'Retiro de base',
];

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
            @if (r.turno.observaciones) {
              <div class="text-xs text-slate-500 mt-1 max-w-2xl">📝 {{ r.turno.observaciones }}</div>
            }
          </div>
          <div class="flex gap-2 flex-wrap">
            @if (auth.esAdmin()) {
              <button type="button" class="btn btn-primary font-extrabold" (click)="abrirAjusteBase()">✏️ Ajustar base</button>
            }
            <button type="button" class="btn btn-warn font-extrabold" (click)="abrirEgreso()">💸 Registrar egreso</button>
            <button type="button" class="btn btn-light" (click)="print.imprimirCierre(r)">🖨️ Imprimir parcial</button>
            <button type="button" class="btn btn-danger font-black" (click)="abrirCierre()">🔒 Cerrar turno / Arqueo</button>
          </div>
        </div>

        <!-- KPIs del turno (solo efectivo en mano) -->
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div class="card p-4 bg-slate-900 text-white">
            <div class="text-xs font-bold uppercase text-slate-400">Efectivo esperado en caja</div>
            <div class="text-3xl font-black text-emerald-400 mt-1">{{ r.totales.total_efectivo_esperado | cop }}</div>
            <div class="text-xs text-slate-400 mt-1">
              Base + Efec. + Abonos efec. − Egresos{{ (r.totales.total_devoluciones_efectivo || 0) > 0 ? ' − Dev. efec.' : '' }}
            </div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Vendido en efectivo ({{ r.num_ventas_efectivo ?? r.num_ventas }})</div>
            <div class="text-3xl font-black text-blue-800 mt-1">{{ r.total_vendido | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">
              Solo efectivo · Anuladas: {{ r.ventas_anuladas }}
              @if ((r.totales.total_devoluciones_efectivo || 0) > 0) {
                · Dev. efec: −{{ r.totales.total_devoluciones_efectivo | cop }}
              }
            </div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Abonos en efectivo</div>
            <div class="text-3xl font-black text-emerald-700 mt-1">
              {{ r.totales.total_abonos_efectivo | cop }}
            </div>
            <div class="text-xs text-slate-500 mt-1">
              Fiados pagados en efectivo
              @if (r.totales.total_abonos_transferencia > 0) {
                · Transf: {{ r.totales.total_abonos_transferencia | cop }}
              }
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
          <div class="card p-4 flex flex-col gap-3">
            <div>
              <h3 class="font-extrabold text-lg mb-2">Resumen por método de pago</h3>
              <div class="text-xs font-bold uppercase text-emerald-700 mb-1">Efectivo en caja (en tu mano)</div>
              <div class="divide-y divide-slate-200">
                <div class="py-2 flex justify-between items-center font-semibold">
                  <span>🏦 Base inicial</span>
                  <div class="flex items-center gap-2">
                    <span>{{ r.totales.monto_base | cop }}</span>
                    @if (auth.esAdmin()) {
                      <button
                        type="button"
                        class="px-2 py-0.5 rounded-lg bg-blue-100 text-blue-800 text-xs font-bold hover:bg-blue-200"
                        (click)="abrirAjusteBase()"
                        title="Ajustar efectivo base inicial (solo admin)"
                      >
                        ✏️ Editar
                      </button>
                    }
                  </div>
                </div>
                <div class="py-2 flex justify-between font-semibold">
                  <span>💵 Efectivo (ventas)</span>
                  <span class="font-bold text-slate-900">+{{ r.totales.ventas_efectivo | cop }}</span>
                </div>
                <div class="py-2 flex justify-between text-emerald-700 font-semibold">
                  <span>📒 Abonos en efectivo</span>
                  <span>+{{ r.totales.total_abonos_efectivo | cop }}</span>
                </div>
                <div class="py-2 flex justify-between text-red-600 font-semibold">
                  <span>💸 Egresos de caja</span>
                  <span>−{{ r.totales.total_egresos | cop }}</span>
                </div>
                @if ((r.totales.total_excedentes_efectivo || 0) > 0) {
                  <div class="py-2 flex justify-between text-emerald-700 font-semibold">
                    <span>🔄 Excedentes por cambios (efectivo)</span>
                    <span>+{{ r.totales.total_excedentes_efectivo | cop }}</span>
                  </div>
                }
                @if ((r.totales.total_devoluciones_efectivo || 0) > 0) {
                  <div class="py-2 flex justify-between text-red-600 font-semibold">
                    <span>↩️ Devoluciones en efectivo</span>
                    <span>−{{ r.totales.total_devoluciones_efectivo | cop }}</span>
                  </div>
                }
                <div class="py-2.5 flex justify-between items-center font-black text-base text-emerald-800">
                  <span>💰 Efectivo esperado en caja</span>
                  <span class="text-lg">{{ r.totales.total_efectivo_esperado | cop }}</span>
                </div>
              </div>
            </div>

            <div class="rounded-xl bg-slate-100 border border-slate-200 p-3">
              <div class="text-xs font-bold uppercase text-slate-500 mb-1.5">Otros medios (no suman al efectivo)</div>
              <div class="divide-y divide-slate-200 text-sm">
                <div class="py-1.5 flex justify-between items-center">
                  <div>
                    <span class="font-semibold">🏦 Transferencia</span>
                    @if (r.totales.total_abonos_transferencia > 0) {
                      <div class="text-xs text-slate-500">
                        Ventas: {{ r.totales.total_transferencias | cop }} · Abonos: {{ r.totales.total_abonos_transferencia | cop }}
                      </div>
                    }
                  </div>
                  <span class="font-bold">{{ (r.totales.total_transferencias + r.totales.total_abonos_transferencia) | cop }}</span>
                </div>
                <div class="py-1.5 flex justify-between items-center">
                  <div>
                    <span class="font-semibold">📒 Fiado</span>
                    <div class="text-xs text-slate-500">No suma hasta que se abone</div>
                  </div>
                  <span class="font-bold text-slate-600">{{ r.totales.total_fiado | cop }}</span>
                </div>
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

    <!-- MODAL: Ajustar efectivo base inicial (solo administrador) -->
    @if (modalAjusteBase() && turno.actual(); as r) {
      <app-modal titulo="✏️ Ajustar base inicial de caja" ancho="max-w-lg" (cerrar)="modalAjusteBase.set(false)">
        <div class="flex flex-col gap-3">
          <div class="grid grid-cols-2 gap-2">
            <div class="rounded-xl bg-slate-100 p-3">
              <div class="text-xs font-bold text-slate-500 uppercase">Base actual</div>
              <div class="text-2xl font-black text-slate-900">{{ r.totales.monto_base | cop }}</div>
            </div>
            <div
              class="rounded-xl p-3"
              [class]="diferenciaBase() === 0 ? 'bg-slate-100 text-slate-600' : diferenciaBase() > 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'"
            >
              <div class="text-xs font-bold uppercase">Diferencia</div>
              <div class="text-2xl font-black">
                {{ diferenciaBase() > 0 ? '+' : '' }}{{ diferenciaBase() | cop }}
              </div>
            </div>
          </div>

          <div class="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div class="text-xs font-bold uppercase text-blue-800">Efectivo esperado en caja quedará en</div>
              <div class="text-xs text-slate-500">Actual: {{ r.totales.total_efectivo_esperado | cop }} (incluye movimientos del turno)</div>
            </div>
            <div class="text-2xl font-black text-blue-800 shrink-0">{{ nuevoEfectivoEsperado() | cop }}</div>
          </div>

          <div>
            <div class="text-xs font-bold uppercase text-slate-500 mb-1">Nueva base inicial</div>
            <div class="rounded-2xl bg-slate-900 text-emerald-400 px-4 py-3 text-right text-4xl font-black">
              {{ nuevaBase() | cop }}
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2">
            @for (b of [0, 50000, 100000, 150000, 200000, 300000]; track b) {
              <button type="button" class="btn btn-light min-h-10 text-sm px-2" (click)="nuevaBase.set(b)">
                {{ b === 0 ? '$0' : (b | cop) }}
              </button>
            }
          </div>

          <app-teclado
            [mostrarDobleCero]="true"
            (digito)="nuevaBase.set(agregarDigitos(nuevaBase(), $event))"
            (borrar)="nuevaBase.set(Math.floor(nuevaBase() / 10))"
            (limpiar)="nuevaBase.set(0)"
          />

          <div>
            <label class="label">Motivo del ajuste *</label>
            <div class="flex flex-wrap gap-1.5 mb-2">
              @for (m of motivosBase; track m) {
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold border transition"
                  [class]="motivoBase === m ? 'bg-blue-700 text-white border-blue-700' : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'"
                  (click)="motivoBase = m"
                >
                  {{ m }}
                </button>
              }
            </div>
            <input
              type="text"
              class="input min-h-11 text-base"
              placeholder="Ej: Error al digitar la base inicial..."
              [(ngModel)]="motivoBase"
            />
          </div>

          <button
            type="button"
            class="btn btn-primary min-h-14 text-lg font-black w-full"
            [disabled]="diferenciaBase() === 0 || !motivoBase.trim() || guardandoBase()"
            (click)="confirmarAjusteBase()"
          >
            {{ guardandoBase() ? 'Guardando...' : '✓ Guardar nueva base (' + (nuevaBase() | cop) + ')' }}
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
  auth = inject(AuthService);
  turno = inject(TurnoService);
  print = inject(PrintService);

  Math = Math;
  metodosLista = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado'] as const;
  nombreMetodo = NOMBRE_METODO;
  iconoMetodo = ICONO_METODO;
  motivosBase = MOTIVOS_BASE;

  historial = signal<Turno[]>([]);
  baseAbrir = signal(100000);

  modalAjusteBase = signal(false);
  nuevaBase = signal(0);
  motivoBase = '';
  guardandoBase = signal(false);

  modalEgreso = signal(false);
  egresoConcepto = '';
  egresoMonto = signal(0);

  modalCierre = signal(false);
  mostrarEsperado = signal(false); // cierre ciego por defecto, alternable a guiado
  efectivoContado = signal(0);
  obsCierre = '';
  turnoCerrado = signal<ResumenTurno | null>(null);

  diferenciaBase = computed(() => {
    const r = this.turno.actual();
    if (!r) return 0;
    return this.nuevaBase() - r.totales.monto_base;
  });

  nuevoEfectivoEsperado = computed(() => {
    const r = this.turno.actual();
    if (!r) return 0;
    return r.totales.total_efectivo_esperado + this.diferenciaBase();
  });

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

  abrirAjusteBase() {
    const r = this.turno.actual();
    if (!r) return;
    this.nuevaBase.set(r.totales.monto_base);
    this.motivoBase = '';
    this.modalAjusteBase.set(true);
  }

  async confirmarAjusteBase() {
    this.guardandoBase.set(true);
    try {
      const r = await this.api.patch<ResumenTurno>('/turnos/actual/base', {
        monto_base: this.nuevaBase(),
        motivo: this.motivoBase,
      });
      this.turno.actual.set(r);
      this.modalAjusteBase.set(false);
      this.toast.ok('Base inicial del turno actualizada');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    } finally {
      this.guardandoBase.set(false);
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
