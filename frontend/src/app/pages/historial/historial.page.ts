import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, ConfigService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { DetalleVenta, MetodoReembolso, MovimientoKardex, Producto, Venta } from '../../core/models';
import { CopPipe, FechaPipe, hoyISO, MetodoPipe, NumPipe, redondear3, unidadPeso } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const LABEL_KARDEX: Record<MovimientoKardex['tipo'], { texto: string; clase: string; signo: string }> = {
  entrada_compra: { texto: 'Entrada compra', clase: 'bg-emerald-100 text-emerald-800', signo: '+' },
  salida_venta: { texto: 'Salida venta', clase: 'bg-blue-100 text-blue-800', signo: '−' },
  ajuste_positivo: { texto: 'Ajuste (+)', clase: 'bg-teal-100 text-teal-800', signo: '+' },
  ajuste_negativo: { texto: 'Ajuste (−)', clase: 'bg-amber-100 text-amber-900', signo: '−' },
  devolucion_anulacion: { texto: 'Devolución / Anulación', clase: 'bg-purple-100 text-purple-800', signo: '+' },
};

const METODOS_REEMBOLSO: { id: MetodoReembolso; label: string; icono: string }[] = [
  { id: 'efectivo', label: 'Efectivo', icono: '💵' },
  { id: 'transferencia', label: 'Transferencia', icono: '🏦' },
  { id: 'fiado', label: 'Descontar de fiado', icono: '📒' },
];

const MOTIVOS_RAPIDOS = [
  'Cliente cambió de opinión',
  'Producto equivocado',
  'Producto en mal estado',
  'Vencido / dañado',
];

@Component({
  selector: 'app-historial-page',
  imports: [FormsModule, CopPipe, FechaPipe, MetodoPipe, NumPipe, ModalComponent, TecladoComponent],
  template: `
    <div class="flex-1 min-h-0 flex flex-col p-3 gap-3 overflow-hidden">
      <!-- Pestañas + Filtros -->
      <div class="card p-3 flex flex-wrap items-center gap-2 shrink-0">
        <div class="flex gap-1.5">
          <button type="button" class="btn" [class]="tab() === 'ventas' ? 'btn-primary' : 'btn-light'" (click)="cambiarTab('ventas')">
            🧾 Historial de Ventas
          </button>
          <button type="button" class="btn" [class]="tab() === 'kardex' ? 'btn-primary' : 'btn-light'" (click)="cambiarTab('kardex')">
            📑 Kardex de Inventario
          </button>
        </div>

        <div class="flex items-center gap-2 flex-wrap ml-auto">
          <input type="date" class="input w-auto" [(ngModel)]="desde" (change)="buscar()" />
          <span class="font-bold text-slate-400">a</span>
          <input type="date" class="input w-auto" [(ngModel)]="hasta" (change)="buscar()" />

          @if (tab() === 'ventas') {
            <input type="text" class="input w-48" placeholder="Ticket o cliente..." [(ngModel)]="busqVenta" (keyup.enter)="buscar()" />
          } @else {
            <select class="input w-56" [(ngModel)]="kardexProductoId" (change)="buscar()">
              <option value="">Todos los productos</option>
              @for (p of productos(); track p.id) {
                <option [value]="p.id">{{ p.nombre }}</option>
              }
            </select>
          }

          <button type="button" class="btn btn-dark" (click)="buscar()">🔍 Buscar</button>
        </div>
      </div>

      <!-- Contenido -->
      @if (tab() === 'ventas') {
        <div class="flex-1 min-h-0 card overflow-auto">
          <table class="tabla">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Fecha</th>
                <th>Cajero</th>
                <th>Cliente</th>
                <th>Método</th>
                <th>Estado</th>
                <th class="text-right">Total</th>
                <th class="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @for (v of ventas(); track v.id) {
                <tr [class.bg-red-50]="v.estado === 'anulada'" [class.bg-amber-50]="v.estado === 'completada' && (v.total_devuelto || 0) > 0">
                  <td class="font-black text-blue-900">{{ v.numero_ticket }}</td>
                  <td class="text-sm">{{ v.fecha | fechaCo }}</td>
                  <td class="text-sm">{{ v.usuario_nombre }}</td>
                  <td class="text-sm">{{ v.cliente_nombre || '—' }}</td>
                  <td><span class="badge bg-slate-200 text-slate-800">{{ v.metodo_pago | metodo }}</span></td>
                  <td>
                    @if (v.estado === 'anulada') {
                      <span class="badge bg-red-600 text-white">Anulada</span>
                    } @else if (v.devuelta_completa) {
                      <span class="badge bg-purple-100 text-purple-800">Devuelta</span>
                    } @else if ((v.total_devuelto || 0) > 0) {
                      <span class="badge bg-amber-200 text-amber-950">Dev. parcial</span>
                    } @else {
                      <span class="badge bg-emerald-100 text-emerald-800">Completada</span>
                    }
                  </td>
                  <td class="text-right">
                    <div class="font-black text-lg">{{ v.total | cop }}</div>
                    @if ((v.total_devuelto || 0) > 0) {
                      <div class="text-xs font-bold text-amber-800">
                        Dev: −{{ v.total_devuelto | cop }} · Neto: {{ (v.total_neto ?? (v.total - (v.total_devuelto || 0))) | cop }}
                      </div>
                    }
                  </td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex gap-1.5">
                      <button type="button" class="btn btn-light min-h-10 px-3 text-sm" (click)="verVenta(v.id)">Ver / Ticket</button>
                      @if (v.estado === 'completada' && !v.devuelta_completa) {
                        <button type="button" class="btn btn-warn min-h-10 px-3 text-sm font-bold" (click)="abrirDevolucion(v.id)">
                          ↩️ Devolver
                        </button>
                      }
                      @if (v.estado === 'completada' && !(v.num_devoluciones && v.num_devoluciones > 0)) {
                        <button type="button" class="btn btn-danger min-h-10 px-3 text-sm" (click)="abrirAnular(v)">Anular</button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="8" class="text-center text-slate-400 py-10">No hay ventas en el rango seleccionado.</td></tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="flex-1 min-h-0 card overflow-auto">
          <table class="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Producto</th>
                <th>Movimiento</th>
                <th class="text-right">Anterior</th>
                <th class="text-right">Cantidad</th>
                <th class="text-right">Nuevo</th>
                <th>Motivo</th>
                <th>Usuario</th>
              </tr>
            </thead>
            <tbody>
              @for (m of kardex(); track m.id) {
                <tr>
                  <td class="text-sm whitespace-nowrap">{{ m.fecha | fechaCo }}</td>
                  <td class="font-bold">{{ m.producto_nombre }}</td>
                  <td>
                    <span class="badge" [class]="labelKardex[m.tipo].clase">{{ labelKardex[m.tipo].texto }}</span>
                  </td>
                  <td class="text-right text-slate-500">{{ m.stock_anterior | num }}</td>
                  <td class="text-right font-black">{{ labelKardex[m.tipo].signo }}{{ m.cantidad | num }}</td>
                  <td class="text-right font-black text-slate-900">{{ m.stock_nuevo | num }}</td>
                  <td class="text-sm text-slate-600">{{ m.motivo || '—' }}</td>
                  <td class="text-sm">{{ m.usuario_nombre || '—' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="8" class="text-center text-slate-400 py-10">Sin movimientos de Kardex en este rango.</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>

    <!-- MODAL: Detalle de venta y reimpresión -->
    @if (ventaDetalle(); as v) {
      <app-modal [titulo]="'Detalle ' + v.numero_ticket" ancho="max-w-2xl" (cerrar)="ventaDetalle.set(null)">
        <div class="flex flex-col gap-3">
          <div class="grid grid-cols-2 gap-2 bg-slate-100 rounded-xl p-3 text-sm">
            <div>Fecha: <b>{{ v.fecha | fechaCo }}</b></div>
            <div>Atendió: <b>{{ v.usuario_nombre }}</b></div>
            <div>Método: <b>{{ v.metodo_pago | metodo }}</b></div>
            <div>Cliente: <b>{{ v.cliente_nombre || 'Mostrador' }}</b></div>
          </div>

          @if (v.estado === 'anulada') {
            <div class="rounded-xl bg-red-100 border border-red-300 text-red-900 p-3 text-sm font-bold">
              ⚠️ VENTA ANULADA: {{ v.motivo_anulacion }}
            </div>
          }

          <table class="tabla">
            <thead>
              <tr><th>Producto</th><th class="text-right">Cant.</th><th class="text-right">P. Unit</th><th class="text-right">Subtotal</th></tr>
            </thead>
            <tbody>
              @for (d of v.detalles || []; track d.id) {
                <tr>
                  <td>
                    <div class="font-bold">{{ d.nombre_producto_snapshot }}</div>
                    @if ((d.cantidad_devuelta || 0) > 0) {
                      <span class="badge bg-amber-200 text-amber-950 text-xs mt-0.5">
                        ↩️ Devuelto: {{ d.cantidad_devuelta | num }}{{ sufijoUnidad(d) }}
                      </span>
                    }
                  </td>
                  <td class="text-right">{{ d.cantidad | num }}{{ sufijoUnidad(d) }}</td>
                  <td class="text-right">{{ d.precio_unitario | cop }}</td>
                  <td class="text-right font-black">{{ d.subtotal | cop }}</td>
                </tr>
              }
            </tbody>
          </table>

          <div class="border-t pt-2 flex flex-col gap-1 text-right">
            <div>Subtotal: <b>{{ v.subtotal | cop }}</b></div>
            @if (v.descuento > 0) { <div>Descuento: <b>-{{ v.descuento | cop }}</b></div> }
            <div class="text-2xl font-black text-emerald-700">Total venta: {{ v.total | cop }}</div>
            @if ((v.total_devuelto || 0) > 0) {
              <div class="text-sm font-bold text-amber-800">Devoluciones: −{{ v.total_devuelto | cop }}</div>
              <div class="text-xl font-black text-blue-800">
                Total neto: {{ (v.total_neto ?? (v.total - (v.total_devuelto || 0))) | cop }}
              </div>
            }
          </div>

          <!-- Historial de devoluciones de esta venta -->
          @if (v.devoluciones && v.devoluciones.length > 0) {
            <div class="rounded-xl bg-amber-50 border border-amber-200 p-3 flex flex-col gap-2">
              <div class="font-extrabold text-sm text-amber-950">↩️ Devoluciones registradas ({{ v.devoluciones.length }})</div>
              @for (dv of v.devoluciones; track dv.id) {
                <div class="rounded-xl bg-white border border-slate-200 p-2.5 text-sm flex flex-col gap-1">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-xs text-slate-500">
                      {{ dv.fecha | fechaCo }} · Por <b>{{ dv.usuario_nombre }}</b>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <span class="badge text-xs" [class]="dv.reintegrar_stock ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'">
                        {{ dv.reintegrar_stock ? '📦 Stock devuelto' : 'Sin reintegro' }}
                      </span>
                      <span class="badge bg-blue-100 text-blue-800 text-xs">{{ dv.metodo_reembolso | metodo }}</span>
                      <span class="font-black text-amber-900">−{{ dv.total_devuelto | cop }}</span>
                    </div>
                  </div>
                  @if (dv.motivo) {
                    <div class="text-xs text-slate-600">Motivo: {{ dv.motivo }}</div>
                  }
                  <div class="text-xs text-slate-700">
                    @for (dd of dv.detalles || []; track dd.id; let last = $last) {
                      <span><b>{{ dd.cantidad | num }}</b> × {{ dd.nombre_producto_snapshot }}{{ last ? '' : ' · ' }}</span>
                    }
                  </div>
                </div>
              }
            </div>
          }

          <div class="flex flex-wrap gap-2 justify-end pt-2">
            @if (v.estado === 'completada' && !v.devuelta_completa) {
              <button type="button" class="btn btn-warn font-bold mr-auto" (click)="abrirDevolucion(v.id)">
                ↩️ Devolver productos
              </button>
            }
            <button type="button" class="btn btn-primary" (click)="reimprimir(v)">🖨️ Reimprimir ticket</button>
            <button type="button" class="btn btn-light" (click)="ventaDetalle.set(null)">Cerrar</button>
          </div>
        </div>
      </app-modal>
    }

    <!-- MODAL: Registrar devolución parcial o total -->
    @if (ventaDevolver(); as v) {
      <app-modal [titulo]="'↩️ Devolución — ' + v.numero_ticket" ancho="max-w-2xl" (cerrar)="ventaDevolver.set(null)">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-100 rounded-xl p-3 text-sm">
            <div>
              <div>Fecha venta: <b>{{ v.fecha | fechaCo }}</b> · Pago: <b>{{ v.metodo_pago | metodo }}</b></div>
              @if (v.cliente_nombre) {
                <div>Cliente: <b>{{ v.cliente_nombre }}</b></div>
              }
            </div>
            <div class="flex gap-1.5">
              <button type="button" class="btn btn-light min-h-10 px-3 text-xs font-bold" (click)="seleccionarTodoDevolucion()">
                Seleccionar todo
              </button>
              <button type="button" class="btn btn-light min-h-10 px-3 text-xs" (click)="limpiarDevolucion()">
                Limpiar
              </button>
            </div>
          </div>

          <!-- Lista de productos de la venta -->
          <div class="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
            @for (d of v.detalles || []; track d.id) {
              <div
                class="rounded-xl border-2 p-3 flex flex-wrap items-center justify-between gap-3 transition"
                [class]="cantSel(d.id) > 0 ? 'bg-amber-50 border-amber-400' : 'bg-white border-slate-200'"
                [class.opacity-55]="(d.cantidad_disponible ?? 0) <= 0"
              >
                <div class="min-w-0 flex-1">
                  <div class="font-extrabold text-slate-900 leading-tight">{{ d.nombre_producto_snapshot }}</div>
                  <div class="text-xs text-slate-500 mt-0.5">
                    Comprado: <b>{{ d.cantidad | num }}{{ sufijoUnidad(d) }}</b> · {{ d.precio_unitario | cop }}
                    @if ((d.cantidad_devuelta || 0) > 0) {
                      · <span class="text-amber-800 font-bold">Ya devuelto: {{ d.cantidad_devuelta | num }}</span>
                    }
                    @if (!d.producto_id) {
                      · <span>Sin inventario (Varios)</span>
                    }
                  </div>
                </div>

                @if ((d.cantidad_disponible ?? 0) <= 0) {
                  <span class="badge bg-purple-100 text-purple-800">Ya devuelto</span>
                } @else if (!d.producto_id) {
                  <button
                    type="button"
                    class="btn min-h-10 px-3 text-sm font-bold"
                    [class]="cantSel(d.id) > 0 ? 'btn-warn' : 'btn-light'"
                    (click)="setCantDevolver(d, cantSel(d.id) > 0 ? 0 : (d.cantidad_disponible || 1))"
                  >
                    {{ cantSel(d.id) > 0 ? '✓ Se devuelve' : 'Devolver' }}
                  </button>
                } @else if (esEnteroUnidad(d)) {
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="h-11 w-11 rounded-xl bg-slate-200 hover:bg-slate-300 text-xl font-black"
                      [disabled]="cantSel(d.id) <= 0"
                      (click)="cambiarCantDevolver(d, -1)"
                    >−</button>
                    <div class="min-w-14 text-center">
                      <div class="text-lg font-black leading-none">{{ cantSel(d.id) | num }}</div>
                      <div class="text-[11px] text-slate-500">de {{ d.cantidad_disponible | num }}</div>
                    </div>
                    <button
                      type="button"
                      class="h-11 w-11 rounded-xl bg-blue-100 hover:bg-blue-200 text-blue-900 text-xl font-black"
                      [disabled]="cantSel(d.id) >= (d.cantidad_disponible ?? 0)"
                      (click)="cambiarCantDevolver(d, 1)"
                    >+</button>
                    <button
                      type="button"
                      class="btn btn-light min-h-11 px-2.5 text-xs font-bold"
                      (click)="setCantDevolver(d, d.cantidad_disponible ?? 0)"
                    >
                      Todo
                    </button>
                  </div>
                } @else {
                  <div class="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      [max]="d.cantidad_disponible ?? 0"
                      class="input w-28 min-h-11 text-right font-bold text-base"
                      [ngModel]="cantSel(d.id)"
                      (ngModelChange)="setCantDevolver(d, +$event || 0)"
                    />
                    <span class="text-xs font-bold text-slate-500">/ {{ d.cantidad_disponible | num }}{{ sufijoUnidad(d) }}</span>
                    <button
                      type="button"
                      class="btn btn-light min-h-11 px-2.5 text-xs font-bold"
                      (click)="setCantDevolver(d, d.cantidad_disponible ?? 0)"
                    >
                      Todo
                    </button>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Toggle devolver al stock -->
          <div class="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
            <div>
              <div class="font-extrabold text-sm text-slate-900">📦 Devolver productos al stock del inventario</div>
              <div class="text-xs text-slate-600">
                Suma las unidades devueltas al inventario y registra el movimiento en el Kardex. Desactive solo si llegó dañado o vencido.
              </div>
            </div>
            <button
              type="button"
              class="switch"
              [class]="reintegrarStock() ? 'bg-emerald-600' : 'bg-slate-300'"
              (click)="reintegrarStock.set(!reintegrarStock())"
            >
              <span class="switch-dot" [class]="reintegrarStock() ? 'translate-x-7' : 'translate-x-1'"></span>
            </button>
          </div>

          <!-- Método de reembolso -->
          <div>
            <label class="label">¿Cómo se devuelve el dinero?</label>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              @for (m of metodosReembolsoDisponibles(); track m.id) {
                <button
                  type="button"
                  class="btn justify-start px-3 min-h-11 text-sm"
                  [class]="metodoReembolso() === m.id ? 'btn-sel shadow' : 'btn-light'"
                  (click)="metodoReembolso.set(m.id)"
                >
                  <span>{{ m.icono }}</span><span>{{ m.label }}</span>
                </button>
              }
            </div>
          </div>

          <!-- Motivo opcional con atajos rápidos -->
          <div>
            <label class="label">Motivo de devolución (opcional)</label>
            <div class="flex flex-wrap gap-1.5 mb-2">
              @for (m of motivosRapidos; track m) {
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold border transition"
                  [class]="motivoDevolucion === m ? 'bg-blue-700 text-white border-blue-700' : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'"
                  (click)="motivoDevolucion = m"
                >
                  {{ m }}
                </button>
              }
            </div>
            <input type="text" class="input min-h-11 text-base" placeholder="Ej: Cliente devolvió 1 unidad..." [(ngModel)]="motivoDevolucion" />
          </div>

          <!-- Resumen y confirmación -->
          <div class="rounded-2xl bg-slate-900 text-white p-4 flex items-center justify-between gap-3">
            <div>
              <div class="text-xs uppercase font-bold text-slate-400">
                {{ resumenDevolucion().numItems }} producto(s) seleccionado(s)
                @if (v.descuento > 0) { · con desc. proporcional }
              </div>
              <div class="text-xs text-emerald-300 mt-0.5">
                {{ reintegrarStock() ? '✓ Se reintegra al stock + Kardex' : '⚠️ Sin reintegro de stock (merma/dañado)' }}
              </div>
            </div>
            <div class="text-right">
              <div class="text-xs uppercase font-bold text-slate-400">Valor a devolver</div>
              <div class="text-3xl font-black text-amber-400">{{ resumenDevolucion().total | cop }}</div>
            </div>
          </div>

          <button
            type="button"
            class="btn btn-warn min-h-14 text-lg font-black w-full shadow"
            [disabled]="resumenDevolucion().numItems === 0 || guardandoDevolucion()"
            (click)="confirmarDevolucion()"
          >
            {{ guardandoDevolucion() ? 'Registrando devolución...' : '✓ Confirmar devolución (' + (resumenDevolucion().total | cop) + ')' }}
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Anular venta (protegido con PIN de admin) -->
    @if (ventaAnular(); as v) {
      <app-modal [titulo]="'Anular venta ' + v.numero_ticket" ancho="max-w-md" (cerrar)="ventaAnular.set(null)">
        <div class="flex flex-col gap-3">
          <div class="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-900 font-semibold">
            Se devolverá el stock al inventario (con registro en Kardex) y se reversará el fiado si aplicó.
            Total: <b>{{ v.total | cop }}</b>
          </div>
          <div>
            <label class="label">Motivo de anulación *</label>
            <input type="text" class="input" placeholder="Ej: Error de digitación, devolución..." [(ngModel)]="motivoAnulacion" />
          </div>
          <div>
            <label class="label">PIN de administrador (4 dígitos) *</label>
            <div class="flex justify-center gap-3 my-2">
              @for (i of [0,1,2,3]; track i) {
                <div class="h-12 w-12 rounded-xl border-2 flex items-center justify-center text-2xl font-black"
                  [class]="pinAdmin().length > i ? 'bg-red-600 text-white border-red-700' : 'bg-slate-100 border-slate-300'">
                  {{ pinAdmin().length > i ? '●' : '' }}
                </div>
              }
            </div>
            <app-teclado
              (digito)="pinAdmin().length < 4 && pinAdmin.set(pinAdmin() + $event)"
              (borrar)="pinAdmin.set(pinAdmin().slice(0, -1))"
              (limpiar)="pinAdmin.set('')"
            />
          </div>
          <button
            type="button"
            class="btn btn-danger min-h-14 text-lg font-black w-full"
            [disabled]="!motivoAnulacion.trim() || pinAdmin().length !== 4"
            (click)="confirmarAnular()"
          >
            Confirmar anulación
          </button>
        </div>
      </app-modal>
    }
  `,
})
export class HistorialPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private print = inject(PrintService);
  private turno = inject(TurnoService);
  cfg = inject(ConfigService);

  labelKardex = LABEL_KARDEX;
  motivosRapidos = MOTIVOS_RAPIDOS;

  tab = signal<'ventas' | 'kardex'>('ventas');
  desde = hoyISO(-7);
  hasta = hoyISO();
  busqVenta = '';
  kardexProductoId = '';

  ventas = signal<Venta[]>([]);
  kardex = signal<MovimientoKardex[]>([]);
  productos = signal<Producto[]>([]);
  ventaDetalle = signal<Venta | null>(null);

  // Modal devolución
  ventaDevolver = signal<Venta | null>(null);
  cantidadesDevolver = signal<Record<number, number>>({});
  reintegrarStock = signal(true);
  metodoReembolso = signal<MetodoReembolso>('efectivo');
  motivoDevolucion = '';
  guardandoDevolucion = signal(false);

  // Modal anulación
  ventaAnular = signal<Venta | null>(null);
  motivoAnulacion = '';
  pinAdmin = signal('');

  metodosReembolsoDisponibles = computed(() => {
    const v = this.ventaDevolver();
    return METODOS_REEMBOLSO.filter((m) => m.id !== 'fiado' || !!v?.cliente_fiado_id);
  });

  resumenDevolucion = computed(() => {
    const v = this.ventaDevolver();
    const sel = this.cantidadesDevolver();
    if (!v || !v.detalles) return { numItems: 0, total: 0 };

    let numItems = 0;
    let sumaLineas = 0;
    let devolviendoTodoRestante = true;

    for (const d of v.detalles) {
      const disp = d.cantidad_disponible ?? 0;
      const cant = Math.min(disp, Math.max(0, sel[d.id] || 0));
      if (cant > 0) {
        numItems++;
        const esCompletoLinea = Math.abs(cant - disp) <= 0.0005;
        const subRestante = Math.max(0, d.subtotal - (d.subtotal_devuelto || 0));
        const subLinea = esCompletoLinea
          ? subRestante
          : Math.min(subRestante, Math.round(cant * d.precio_unitario));
        sumaLineas += subLinea;
      }
      if (disp - cant > 0.0005) devolviendoTodoRestante = false;
    }

    if (numItems === 0) return { numItems: 0, total: 0 };
    const restanteTotal = Math.max(0, v.total - (v.total_devuelto || 0));
    let total: number;
    if (devolviendoTodoRestante) {
      total = restanteTotal;
    } else if (v.descuento > 0 && v.subtotal > 0) {
      const descProp = Math.round(sumaLineas * (v.descuento / v.subtotal));
      total = Math.min(restanteTotal, Math.max(0, sumaLineas - descProp));
    } else {
      total = Math.min(restanteTotal, sumaLineas);
    }
    return { numItems, total };
  });

  async ngOnInit() {
    this.productos.set(await this.api.get<Producto[]>('/productos', { incluir_inactivos: 1 }).catch(() => []));
    await this.buscar();
  }

  cambiarTab(t: 'ventas' | 'kardex') {
    this.tab.set(t);
    this.buscar();
  }

  async buscar() {
    try {
      if (this.tab() === 'ventas') {
        this.ventas.set(await this.api.get<Venta[]>('/ventas', { desde: this.desde, hasta: this.hasta, q: this.busqVenta }));
      } else {
        this.kardex.set(
          await this.api.get<MovimientoKardex[]>('/kardex', {
            desde: this.desde,
            hasta: this.hasta,
            producto_id: this.kardexProductoId,
          })
        );
      }
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async verVenta(id: number) {
    try {
      this.ventaDetalle.set(await this.api.get<Venta>(`/ventas/${id}`));
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  reimprimir(v: Venta) {
    this.print.imprimirVenta(v);
  }

  sufijoUnidad(d: DetalleVenta): string {
    if (!d.producto_id || !d.tipo_venta || d.tipo_venta === 'unidad') return '';
    return ` ${unidadPeso(this.cfg.config())}`;
  }

  esEnteroUnidad(d: DetalleVenta): boolean {
    const disp = d.cantidad_disponible ?? 0;
    return (!d.tipo_venta || d.tipo_venta === 'unidad') && Number.isInteger(disp);
  }

  cantSel(detalleId: number): number {
    return this.cantidadesDevolver()[detalleId] || 0;
  }

  setCantDevolver(d: DetalleVenta, valor: number) {
    const disp = d.cantidad_disponible ?? 0;
    const limpio = Math.min(disp, Math.max(0, redondear3(valor)));
    this.cantidadesDevolver.update((m) => ({ ...m, [d.id]: limpio }));
  }

  cambiarCantDevolver(d: DetalleVenta, delta: number) {
    this.setCantDevolver(d, this.cantSel(d.id) + delta);
  }

  seleccionarTodoDevolucion() {
    const v = this.ventaDevolver();
    if (!v?.detalles) return;
    const mapa: Record<number, number> = {};
    for (const d of v.detalles) mapa[d.id] = d.cantidad_disponible ?? 0;
    this.cantidadesDevolver.set(mapa);
  }

  limpiarDevolucion() {
    this.cantidadesDevolver.set({});
  }

  async abrirDevolucion(ventaId: number) {
    try {
      const v = await this.api.get<Venta>(`/ventas/${ventaId}`);
      if (v.estado !== 'completada') {
        this.toast.warn('No se pueden hacer devoluciones sobre una venta anulada.');
        return;
      }
      if (v.devuelta_completa) {
        this.toast.info('Todos los productos de esta venta ya fueron devueltos.');
        return;
      }
      this.ventaDevolver.set(v);
      this.cantidadesDevolver.set({});
      this.reintegrarStock.set(true);
      this.motivoDevolucion = '';

      // Método de reembolso sugerido según cómo pagó el cliente
      const tieneFiado = !!v.cliente_fiado_id && (v.metodo_pago === 'fiado' || (v.pagos || []).some((p) => p.metodo === 'fiado'));
      if (tieneFiado) {
        this.metodoReembolso.set('fiado');
      } else if (v.metodo_pago === 'nequi' || v.metodo_pago === 'daviplata' || v.metodo_pago === 'transferencia') {
        this.metodoReembolso.set('transferencia');
      } else {
        this.metodoReembolso.set('efectivo');
      }
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async confirmarDevolucion() {
    const v = this.ventaDevolver();
    if (!v) return;
    const sel = this.cantidadesDevolver();
    const items = (v.detalles || [])
      .filter((d) => (sel[d.id] || 0) > 0)
      .map((d) => ({ detalle_venta_id: d.id, cantidad: sel[d.id] }));
    if (items.length === 0) return;

    this.guardandoDevolucion.set(true);
    try {
      const r = await this.api.post<{ venta: Venta }>(`/ventas/${v.id}/devoluciones`, {
        items,
        metodo_reembolso: this.metodoReembolso(),
        reintegrar_stock: this.reintegrarStock(),
        motivo: this.motivoDevolucion,
      });
      this.toast.ok(
        this.reintegrarStock()
          ? `Devolución registrada en ${v.numero_ticket} y stock devuelto al inventario`
          : `Devolución registrada en ${v.numero_ticket}`
      );
      this.ventaDevolver.set(null);
      if (this.ventaDetalle()?.id === v.id) {
        this.ventaDetalle.set(r.venta);
      }
      await Promise.all([this.buscar(), this.turno.refrescar()]);
    } catch (e) {
      this.toast.error(errorMsg(e));
    } finally {
      this.guardandoDevolucion.set(false);
    }
  }

  abrirAnular(v: Venta) {
    this.ventaAnular.set(v);
    this.motivoAnulacion = '';
    this.pinAdmin.set('');
  }

  async confirmarAnular() {
    const v = this.ventaAnular();
    if (!v) return;
    try {
      await this.api.post(`/ventas/${v.id}/anular`, { motivo: this.motivoAnulacion, pin_admin: this.pinAdmin() });
      this.toast.ok(`Venta ${v.numero_ticket} anulada`);
      this.ventaAnular.set(null);
      await Promise.all([this.buscar(), this.turno.refrescar()]);
    } catch (e) {
      this.toast.error(errorMsg(e));
      this.pinAdmin.set('');
    }
  }
}
