import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, ConfigService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { Cliente, DetalleVenta, MetodoReembolso, MovimientoKardex, Producto, Venta } from '../../core/models';
import { CopPipe, FechaPipe, hoyISO, MetodoPipe, normalizar, NumPipe, redondear3, stockTexto, unidadPeso } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const LABEL_KARDEX: Record<MovimientoKardex['tipo'], { texto: string; clase: string; signo: string }> = {
  entrada_compra: { texto: 'Entrada compra', clase: 'bg-emerald-100 text-emerald-800', signo: '+' },
  salida_venta: { texto: 'Salida venta', clase: 'bg-blue-100 text-blue-800', signo: '−' },
  ajuste_positivo: { texto: 'Ajuste (+)', clase: 'bg-teal-100 text-teal-800', signo: '+' },
  ajuste_negativo: { texto: 'Ajuste (−)', clase: 'bg-amber-100 text-amber-900', signo: '−' },
  devolucion_anulacion: { texto: 'Devolución / Anulación', clase: 'bg-purple-100 text-purple-800', signo: '+' },
};

const METODOS_REEMBOLSO: { id: MetodoReembolso; label: string; labelCobro: string; icono: string }[] = [
  { id: 'efectivo', label: 'Efectivo', labelCobro: 'Efectivo', icono: '💵' },
  { id: 'transferencia', label: 'Transferencia', labelCobro: 'Transferencia', icono: '🏦' },
  { id: 'fiado', label: 'Descontar de fiado', labelCobro: 'Cargar a fiado', icono: '📒' },
];

const MOTIVOS_RAPIDOS = [
  'Cambio de sabor / referencia',
  'Producto equivocado',
  'Cliente cambió de opinión',
  'Producto en mal estado',
];

interface ItemCambioDraft {
  producto: Producto;
  cantidad: number;
  monto?: number;
  subtotal: number;
}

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
                <tr [class.bg-red-50]="v.estado === 'anulada'" [class.bg-amber-50]="v.estado === 'completada' && ((v.total_devuelto || 0) > 0 || (v.total_cambios || 0) > 0)">
                  <td class="font-black text-blue-900">{{ v.numero_ticket }}</td>
                  <td class="text-sm">{{ v.fecha | fechaCo }}</td>
                  <td class="text-sm">{{ v.usuario_nombre }}</td>
                  <td class="text-sm">{{ v.cliente_nombre || '—' }}</td>
                  <td><span class="badge bg-slate-200 text-slate-800">{{ v.metodo_pago | metodo }}</span></td>
                  <td>
                    @if (v.estado === 'anulada') {
                      <span class="badge bg-red-600 text-white">Anulada</span>
                    } @else if ((v.total_cambios || 0) > 0) {
                      <span class="badge bg-blue-100 text-blue-800">Con cambio</span>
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
                    @if ((v.total_devuelto || 0) > 0 || (v.total_cambios || 0) > 0) {
                      <div class="text-xs font-bold text-amber-800">
                        Neto: {{ (v.total_neto ?? (v.total - (v.total_devuelto || 0) + (v.total_cambios || 0))) | cop }}
                      </div>
                    }
                  </td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex gap-1.5">
                      <button type="button" class="btn btn-light min-h-10 px-3 text-sm" (click)="verVenta(v.id)">Ver / Ticket</button>
                      @if (v.estado === 'completada' && !v.devuelta_completa) {
                        <button type="button" class="btn btn-warn min-h-10 px-3 text-sm font-bold" (click)="abrirDevolucion(v.id)">
                          ↩️ Devolver / Cambiar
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
            @if ((v.total_devuelto || 0) > 0 || (v.total_cambios || 0) > 0) {
              @if ((v.total_devuelto || 0) > 0) {
                <div class="text-sm font-bold text-amber-800">Devoluciones: −{{ v.total_devuelto | cop }}</div>
              }
              @if ((v.total_cambios || 0) > 0) {
                <div class="text-sm font-bold text-blue-800">Cambios (productos nuevos): +{{ v.total_cambios | cop }}</div>
              }
              <div class="text-xl font-black text-blue-800">
                Total neto: {{ (v.total_neto ?? (v.total - (v.total_devuelto || 0) + (v.total_cambios || 0))) | cop }}
              </div>
            }
          </div>

          <!-- Historial de devoluciones y cambios de esta venta -->
          @if (v.devoluciones && v.devoluciones.length > 0) {
            <div class="rounded-xl bg-amber-50 border border-amber-200 p-3 flex flex-col gap-2">
              <div class="font-extrabold text-sm text-amber-950">↩️ Devoluciones y cambios ({{ v.devoluciones.length }})</div>
              @for (dv of v.devoluciones; track dv.id) {
                <div class="rounded-xl bg-white border border-slate-200 p-2.5 text-sm flex flex-col gap-1.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-xs text-slate-500">
                      {{ dv.fecha | fechaCo }} · Por <b>{{ dv.usuario_nombre }}</b>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                      @if ((dv.items_cambio?.length || 0) > 0) {
                        <span class="badge bg-blue-100 text-blue-800 text-xs">🔄 Cambio</span>
                      }
                      <span class="badge text-xs" [class]="dv.reintegrar_stock ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'">
                        {{ dv.reintegrar_stock ? '📦 Stock devuelto' : 'Sin reintegro' }}
                      </span>
                      @if ((dv.diferencia ?? -dv.total_devuelto) === 0) {
                        <span class="badge bg-emerald-100 text-emerald-800 text-xs">Sin diferencia ($0)</span>
                      } @else if ((dv.diferencia ?? -dv.total_devuelto) > 0) {
                        <span class="badge bg-blue-100 text-blue-800 text-xs">{{ dv.metodo_reembolso | metodo }}</span>
                        <span class="font-black text-emerald-700">Cobró +{{ dv.diferencia | cop }}</span>
                      } @else {
                        <span class="badge bg-blue-100 text-blue-800 text-xs">{{ dv.metodo_reembolso | metodo }}</span>
                        <span class="font-black text-amber-900">Devolvió {{ dv.diferencia | cop }}</span>
                      }
                    </div>
                  </div>
                  @if (dv.motivo) {
                    <div class="text-xs text-slate-600">Motivo: {{ dv.motivo }}</div>
                  }
                  <div class="text-xs text-slate-700">
                    <span class="font-bold text-amber-800">Devolvió: </span>
                    @for (dd of dv.detalles || []; track dd.id; let last = $last) {
                      <span><b>{{ dd.cantidad | num }}</b> × {{ dd.nombre_producto_snapshot }}{{ last ? '' : ' · ' }}</span>
                    }
                  </div>
                  @if (dv.items_cambio && dv.items_cambio.length > 0) {
                    <div class="text-xs text-slate-700">
                      <span class="font-bold text-blue-800">Llevó a cambio: </span>
                      @for (dc of dv.items_cambio; track dc.id; let last = $last) {
                        <span><b>{{ dc.cantidad | num }}</b> × {{ dc.nombre_producto_snapshot }} ({{ dc.subtotal | cop }}){{ last ? '' : ' · ' }}</span>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          }

          <div class="flex flex-wrap gap-2 justify-end pt-2">
            @if (v.estado === 'completada' && !v.devuelta_completa) {
              <button type="button" class="btn btn-warn font-bold mr-auto" (click)="abrirDevolucion(v.id)">
                ↩️ Devolver / Cambiar
              </button>
            }
            <button type="button" class="btn btn-primary" (click)="reimprimir(v)">🖨️ Reimprimir ticket</button>
            <button type="button" class="btn btn-light" (click)="ventaDetalle.set(null)">Cerrar</button>
          </div>
        </div>
      </app-modal>
    }

    <!-- MODAL: Registrar devolución o cambio de producto -->
    @if (ventaDevolver(); as v) {
      <app-modal [titulo]="'↩️ Devolución / Cambio — ' + v.numero_ticket" ancho="max-w-3xl" (cerrar)="ventaDevolver.set(null)">
        <div class="flex flex-col gap-3">
          <!-- Selector de modo: Solo devolución vs Cambio de producto -->
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn min-h-12 font-extrabold"
              [class]="modoDevolucion() === 'devolucion' ? 'btn-sel shadow' : 'btn-light'"
              (click)="cambiarModoDevolucion('devolucion')"
            >
              ↩️ Solo devolución
            </button>
            <button
              type="button"
              class="btn min-h-12 font-extrabold"
              [class]="modoDevolucion() === 'cambio' ? 'btn-sel shadow' : 'btn-light'"
              (click)="cambiarModoDevolucion('cambio')"
            >
              🔄 Cambio por otro producto
            </button>
          </div>

          <!-- Paso 1: Productos que devuelve el cliente -->
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-100 rounded-xl p-3 text-sm">
            <div>
              <div class="font-extrabold text-slate-900">1. Producto(s) que devuelve el cliente</div>
              <div class="text-xs text-slate-500">
                Venta: {{ v.fecha | fechaCo }} · Pago original: <b>{{ v.metodo_pago | metodo }}</b>
                @if (v.cliente_nombre) { · Cliente: <b>{{ v.cliente_nombre }}</b> }
              </div>
            </div>
            <div class="flex gap-1.5">
              <button type="button" class="btn btn-light min-h-9 px-3 text-xs font-bold" (click)="seleccionarTodoDevolucion()">
                Todo
              </button>
              <button type="button" class="btn btn-light min-h-9 px-3 text-xs" (click)="limpiarDevolucion()">
                Limpiar
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
            @for (d of v.detalles || []; track d.id) {
              <div
                class="rounded-xl border-2 p-2.5 flex flex-wrap items-center justify-between gap-3 transition"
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
                      class="h-10 w-10 rounded-xl bg-slate-200 hover:bg-slate-300 text-xl font-black"
                      [disabled]="cantSel(d.id) <= 0"
                      (click)="cambiarCantDevolver(d, -1)"
                    >−</button>
                    <div class="min-w-12 text-center">
                      <div class="text-base font-black leading-none">{{ cantSel(d.id) | num }}</div>
                      <div class="text-[11px] text-slate-500">de {{ d.cantidad_disponible | num }}</div>
                    </div>
                    <button
                      type="button"
                      class="h-10 w-10 rounded-xl bg-blue-100 hover:bg-blue-200 text-blue-900 text-xl font-black"
                      [disabled]="cantSel(d.id) >= (d.cantidad_disponible ?? 0)"
                      (click)="cambiarCantDevolver(d, 1)"
                    >+</button>
                    <button
                      type="button"
                      class="btn btn-light min-h-10 px-2.5 text-xs font-bold"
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
                      class="input w-28 min-h-10 text-right font-bold text-base"
                      [ngModel]="cantSel(d.id)"
                      (ngModelChange)="setCantDevolver(d, +$event || 0)"
                    />
                    <span class="text-xs font-bold text-slate-500">/ {{ d.cantidad_disponible | num }}{{ sufijoUnidad(d) }}</span>
                    <button
                      type="button"
                      class="btn btn-light min-h-10 px-2.5 text-xs font-bold"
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
          <div class="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
            <div>
              <div class="font-extrabold text-sm text-slate-900">📦 Devolver el producto devuelto al stock</div>
              <div class="text-xs text-slate-600">
                Desactive solo si el producto llegó dañado o vencido y no se puede volver a vender.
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

          <!-- Paso 2: Productos nuevos que lleva el cliente (solo en modo CAMBIO) -->
          @if (modoDevolucion() === 'cambio') {
            <div class="rounded-2xl bg-blue-50 border-2 border-blue-200 p-3 flex flex-col gap-2.5">
              <div class="font-extrabold text-sm text-blue-900">2. Producto(s) nuevos que lleva a cambio</div>

              <div class="relative">
                <input
                  type="text"
                  class="input min-h-11 text-base"
                  placeholder="Buscar producto nuevo por nombre o código de barras..."
                  [ngModel]="busqCambio()"
                  (ngModelChange)="busqCambio.set($event)"
                  (keydown.enter)="seleccionarEnterCambio()"
                />
              </div>

              @if (productosCambioFiltrados().length > 0) {
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  @for (p of productosCambioFiltrados(); track p.id) {
                    <button
                      type="button"
                      class="text-left rounded-xl bg-white border border-slate-200 hover:border-blue-500 px-3 py-2 flex items-center justify-between gap-2 transition"
                      (click)="agregarProductoCambio(p)"
                    >
                      <div class="min-w-0">
                        <div class="font-bold text-sm text-slate-900 truncate">{{ p.nombre }}</div>
                        <div class="text-xs text-slate-500">Stock: {{ txtStock(p) }}</div>
                      </div>
                      <div class="font-black text-blue-800 text-sm shrink-0">
                        {{ p.precio_venta | cop }}
                      </div>
                    </button>
                  }
                </div>
              }

              @if (itemsCambio().length > 0) {
                <div class="flex flex-col gap-1.5 pt-1 border-t border-blue-200">
                  @for (it of itemsCambio(); track it.producto.id) {
                    <div class="rounded-xl bg-white border border-blue-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="font-extrabold text-sm text-slate-900 truncate">{{ it.producto.nombre }}</div>
                        <div class="text-xs text-slate-500">
                          {{ it.producto.precio_venta | cop }}{{ it.producto.tipo_venta === 'unidad' ? ' c/u' : '/' + unidad() }}
                        </div>
                      </div>

                      @if (it.producto.tipo_venta === 'unidad') {
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            class="h-9 w-9 rounded-lg bg-slate-200 hover:bg-slate-300 font-black text-lg"
                            (click)="cambiarCantItemCambio(it.producto.id, -1)"
                          >−</button>
                          <span class="min-w-8 text-center font-black">{{ it.cantidad | num }}</span>
                          <button
                            type="button"
                            class="h-9 w-9 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 font-black text-lg"
                            (click)="cambiarCantItemCambio(it.producto.id, 1)"
                          >+</button>
                        </div>
                      } @else {
                        <div class="flex items-center gap-1.5">
                          <span class="text-xs font-bold text-slate-500">Valor $:</span>
                          <input
                            type="number"
                            min="100"
                            step="500"
                            class="input w-28 min-h-9 text-right font-bold text-sm"
                            [ngModel]="it.subtotal"
                            (ngModelChange)="cambiarMontoItemCambio(it.producto.id, +$event || 0)"
                          />
                        </div>
                      }

                      <div class="font-black text-blue-900 min-w-20 text-right">{{ it.subtotal | cop }}</div>
                      <button
                        type="button"
                        class="h-9 px-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs"
                        (click)="quitarItemCambio(it.producto.id)"
                      >✕</button>
                    </div>
                  }
                </div>
              } @else {
                <div class="text-xs text-slate-500 text-center py-1">
                  Busque y toque arriba el producto nuevo que lleva el cliente.
                </div>
              }
            </div>
          }

          <!-- Método de pago o reembolso (solo si hay diferencia distinta de $0) -->
          @if (modoDevolucion() === 'devolucion' || resumenDevolucion().diferencia !== 0) {
            <div>
              <label class="label">
                @if (resumenDevolucion().diferencia > 0) {
                  ¿Cómo paga el cliente el excedente de {{ resumenDevolucion().diferencia | cop }}?
                } @else {
                  ¿Cómo se devuelve el dinero ({{ Math.abs(resumenDevolucion().diferencia) | cop }})?
                }
              </label>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                @for (m of metodosReembolsoDisponibles(); track m.id) {
                  <button
                    type="button"
                    class="btn justify-start px-3 min-h-11 text-sm"
                    [class]="metodoReembolso() === m.id ? 'btn-sel shadow' : 'btn-light'"
                    (click)="metodoReembolso.set(m.id)"
                  >
                    <span>{{ m.icono }}</span>
                    <span>{{ resumenDevolucion().diferencia > 0 ? m.labelCobro : m.label }}</span>
                  </button>
                }
              </div>

              <!-- Selector de cliente si el excedente se carga a fiado y la venta original no tenía cliente -->
              @if (resumenDevolucion().diferencia > 0 && metodoReembolso() === 'fiado' && !v.cliente_fiado_id) {
                <div class="mt-2">
                  <label class="label">Cliente para cargar el excedente fiado *</label>
                  <select class="input min-h-11 text-base" [ngModel]="clienteExcedenteId()" (ngModelChange)="clienteExcedenteId.set(+$event || null)">
                    <option [ngValue]="null">Seleccione un cliente...</option>
                    @for (c of clientes(); track c.id) {
                      <option [ngValue]="c.id">{{ c.nombre }} (Debe: {{ c.saldo_actual | cop }})</option>
                    }
                  </select>
                </div>
              }
            </div>
          } @else if (resumenDevolucion().numItems > 0 && itemsCambio().length > 0) {
            <div class="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-sm font-bold text-emerald-800 text-center">
              ✅ Cambio mano a mano ($0 de diferencia) — Solo se actualiza el stock de ambos productos.
            </div>
          }

          <!-- Motivo opcional con atajos rápidos -->
          <div>
            <label class="label">Motivo (opcional)</label>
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
            <input type="text" class="input min-h-11 text-base" placeholder="Ej: Cambió yogur de fresa por mora..." [(ngModel)]="motivoDevolucion" />
          </div>

          <!-- Resumen y confirmación -->
          <div class="rounded-2xl bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              @if (modoDevolucion() === 'cambio') {
                <div class="text-xs font-bold text-slate-300">
                  Devuelve: <span class="text-amber-300">{{ resumenDevolucion().totalDevuelto | cop }}</span>
                  · Lleva nuevo: <span class="text-blue-300">{{ resumenDevolucion().totalCambio | cop }}</span>
                </div>
                <div class="text-xs text-emerald-300 mt-0.5">
                  {{ reintegrarStock() ? '✓ Entra stock devuelto y sale stock nuevo en Kardex' : '⚠️ Solo descuenta stock del producto nuevo' }}
                </div>
              } @else {
                <div class="text-xs uppercase font-bold text-slate-400">
                  {{ resumenDevolucion().numItems }} producto(s) seleccionado(s)
                  @if (v.descuento > 0) { · con desc. proporcional }
                </div>
                <div class="text-xs text-emerald-300 mt-0.5">
                  {{ reintegrarStock() ? '✓ Se reintegra al stock + Kardex' : '⚠️ Sin reintegro de stock (merma/dañado)' }}
                </div>
              }
            </div>
            <div class="text-right">
              @if (resumenDevolucion().diferencia > 0) {
                <div class="text-xs uppercase font-bold text-emerald-300">Cliente paga excedente</div>
                <div class="text-3xl font-black text-emerald-400">+{{ resumenDevolucion().diferencia | cop }}</div>
              } @else if (resumenDevolucion().diferencia < 0) {
                <div class="text-xs uppercase font-bold text-amber-300">Valor a devolver</div>
                <div class="text-3xl font-black text-amber-400">{{ Math.abs(resumenDevolucion().diferencia) | cop }}</div>
              } @else {
                <div class="text-xs uppercase font-bold text-emerald-300">Diferencia</div>
                <div class="text-3xl font-black text-emerald-400">$ 0</div>
              }
            </div>
          </div>

          <button
            type="button"
            class="btn min-h-14 text-lg font-black w-full shadow"
            [class]="resumenDevolucion().diferencia >= 0 && modoDevolucion() === 'cambio' ? 'btn-success' : 'btn-warn'"
            [disabled]="!puedeConfirmarDevolucion() || guardandoDevolucion()"
            (click)="confirmarDevolucion()"
          >
            @if (guardandoDevolucion()) {
              Registrando...
            } @else if (modoDevolucion() === 'cambio') {
              @if (resumenDevolucion().diferencia > 0) {
                ✓ Confirmar cambio (Cobrar +{{ resumenDevolucion().diferencia | cop }})
              } @else if (resumenDevolucion().diferencia < 0) {
                ✓ Confirmar cambio (Devolver {{ Math.abs(resumenDevolucion().diferencia) | cop }})
              } @else {
                ✓ Confirmar cambio ($0 diferencia)
              }
            } @else {
              ✓ Confirmar devolución ({{ resumenDevolucion().totalDevuelto | cop }})
            }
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

  Math = Math;
  labelKardex = LABEL_KARDEX;
  motivosRapidos = MOTIVOS_RAPIDOS;
  unidad = computed(() => unidadPeso(this.cfg.config()));

  tab = signal<'ventas' | 'kardex'>('ventas');
  desde = hoyISO(-7);
  hasta = hoyISO();
  busqVenta = '';
  kardexProductoId = '';

  ventas = signal<Venta[]>([]);
  kardex = signal<MovimientoKardex[]>([]);
  productos = signal<Producto[]>([]);
  productosActivos = signal<Producto[]>([]);
  clientes = signal<Cliente[]>([]);
  ventaDetalle = signal<Venta | null>(null);

  // Modal devolución / cambio
  ventaDevolver = signal<Venta | null>(null);
  modoDevolucion = signal<'devolucion' | 'cambio'>('devolucion');
  cantidadesDevolver = signal<Record<number, number>>({});
  reintegrarStock = signal(true);
  metodoReembolso = signal<MetodoReembolso>('efectivo');
  clienteExcedenteId = signal<number | null>(null);
  motivoDevolucion = '';
  guardandoDevolucion = signal(false);

  // Cambio por otro producto
  busqCambio = signal('');
  itemsCambio = signal<ItemCambioDraft[]>([]);

  // Modal anulación
  ventaAnular = signal<Venta | null>(null);
  motivoAnulacion = '';
  pinAdmin = signal('');

  productosCambioFiltrados = computed(() => {
    const q = normalizar(this.busqCambio().trim());
    const lista = this.productosActivos();
    if (!q) return lista.slice(0, 6);
    return lista
      .filter((p) => normalizar(p.nombre).includes(q) || (p.codigo_barras || '').toLowerCase().includes(q))
      .slice(0, 8);
  });

  metodosReembolsoDisponibles = computed(() => {
    const v = this.ventaDevolver();
    const dif = this.resumenDevolucion().diferencia;
    // Si el cliente paga excedente (> 0), siempre puede elegir Fiado; si devolvemos dinero (< 0), solo si la venta tenía cliente fiado
    return METODOS_REEMBOLSO.filter((m) => m.id !== 'fiado' || dif > 0 || !!v?.cliente_fiado_id);
  });

  resumenDevolucion = computed(() => {
    const v = this.ventaDevolver();
    const sel = this.cantidadesDevolver();
    const totalCambio =
      this.modoDevolucion() === 'cambio'
        ? this.itemsCambio().reduce((s, it) => s + Math.max(0, Math.round(it.subtotal || 0)), 0)
        : 0;

    if (!v || !v.detalles) return { numItems: 0, totalDevuelto: 0, totalCambio, diferencia: totalCambio };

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

    if (numItems === 0) return { numItems: 0, totalDevuelto: 0, totalCambio, diferencia: totalCambio };
    const restanteTotal = Math.max(0, v.total - (v.total_devuelto || 0));
    let totalDevuelto: number;
    if (devolviendoTodoRestante) {
      totalDevuelto = restanteTotal;
    } else if (v.descuento > 0 && v.subtotal > 0) {
      const descProp = Math.round(sumaLineas * (v.descuento / v.subtotal));
      totalDevuelto = Math.min(restanteTotal, Math.max(0, sumaLineas - descProp));
    } else {
      totalDevuelto = Math.min(restanteTotal, sumaLineas);
    }
    return { numItems, totalDevuelto, totalCambio, diferencia: totalCambio - totalDevuelto };
  });

  puedeConfirmarDevolucion = computed(() => {
    const r = this.resumenDevolucion();
    if (r.numItems === 0) return false;
    if (this.modoDevolucion() === 'cambio') {
      if (this.itemsCambio().length === 0 || r.totalCambio <= 0) return false;
    }
    if (r.diferencia > 0 && this.metodoReembolso() === 'fiado') {
      const v = this.ventaDevolver();
      if (!v?.cliente_fiado_id && !this.clienteExcedenteId()) return false;
    }
    return true;
  });

  async ngOnInit() {
    const [todos, activos, clis] = await Promise.all([
      this.api.get<Producto[]>('/productos', { incluir_inactivos: 1 }).catch(() => []),
      this.api.get<Producto[]>('/productos').catch(() => []),
      this.api.get<Cliente[]>('/clientes').catch(() => []),
    ]);
    this.productos.set(todos);
    this.productosActivos.set(activos);
    this.clientes.set(clis);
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

  txtStock(p: Producto): string {
    return stockTexto(p.stock_actual, p.tipo_venta, this.cfg.config());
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

  cambiarModoDevolucion(modo: 'devolucion' | 'cambio') {
    this.modoDevolucion.set(modo);
    if (modo === 'devolucion') {
      const v = this.ventaDevolver();
      if (this.metodoReembolso() === 'fiado' && !v?.cliente_fiado_id) {
        this.metodoReembolso.set('efectivo');
      }
    }
  }

  seleccionarEnterCambio() {
    const q = this.busqCambio().trim();
    if (!q) return;
    const exacto = this.productosActivos().find((p) => p.codigo_barras === q);
    if (exacto) {
      this.agregarProductoCambio(exacto);
      return;
    }
    const lista = this.productosCambioFiltrados();
    if (lista.length === 1) this.agregarProductoCambio(lista[0]);
  }

  agregarProductoCambio(p: Producto) {
    this.itemsCambio.update((lista) => {
      const idx = lista.findIndex((x) => x.producto.id === p.id);
      if (idx >= 0 && p.tipo_venta === 'unidad') {
        const copia = [...lista];
        const cant = copia[idx].cantidad + 1;
        copia[idx] = { ...copia[idx], cantidad: cant, subtotal: Math.round(cant * p.precio_venta) };
        return copia;
      }
      if (idx >= 0) return lista;
      if (p.tipo_venta === 'unidad') {
        return [...lista, { producto: p, cantidad: 1, subtotal: p.precio_venta }];
      }
      const montoInicial = Math.max(1000, p.precio_venta || 1000);
      const cant = p.precio_venta > 0 ? redondear3(montoInicial / p.precio_venta) : 1;
      return [...lista, { producto: p, cantidad: cant, monto: montoInicial, subtotal: montoInicial }];
    });
    this.busqCambio.set('');
  }

  cambiarCantItemCambio(prodId: number, delta: number) {
    this.itemsCambio.update((lista) =>
      lista
        .map((it) => {
          if (it.producto.id !== prodId) return it;
          const cant = it.cantidad + delta;
          return { ...it, cantidad: cant, subtotal: Math.round(cant * it.producto.precio_venta) };
        })
        .filter((it) => it.cantidad > 0)
    );
  }

  cambiarMontoItemCambio(prodId: number, monto: number) {
    const limpio = Math.max(0, Math.round(monto));
    this.itemsCambio.update((lista) =>
      lista.map((it) => {
        if (it.producto.id !== prodId) return it;
        const cant = it.producto.precio_venta > 0 ? redondear3(limpio / it.producto.precio_venta) : 1;
        return { ...it, cantidad: cant, monto: limpio, subtotal: limpio };
      })
    );
  }

  quitarItemCambio(prodId: number) {
    this.itemsCambio.update((lista) => lista.filter((it) => it.producto.id !== prodId));
  }

  async abrirDevolucion(ventaId: number) {
    try {
      const [v, activos] = await Promise.all([
        this.api.get<Venta>(`/ventas/${ventaId}`),
        this.api.get<Producto[]>('/productos').catch(() => this.productosActivos()),
      ]);
      this.productosActivos.set(activos);
      if (v.estado !== 'completada') {
        this.toast.warn('No se pueden hacer devoluciones sobre una venta anulada.');
        return;
      }
      if (v.devuelta_completa) {
        this.toast.info('Todos los productos de esta venta ya fueron devueltos.');
        return;
      }
      this.ventaDevolver.set(v);
      this.modoDevolucion.set('devolucion');
      this.cantidadesDevolver.set({});
      this.itemsCambio.set([]);
      this.busqCambio.set('');
      this.reintegrarStock.set(true);
      this.clienteExcedenteId.set(v.cliente_fiado_id);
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
    if (!v || !this.puedeConfirmarDevolucion()) return;
    const sel = this.cantidadesDevolver();
    const items = (v.detalles || [])
      .filter((d) => (sel[d.id] || 0) > 0)
      .map((d) => ({ detalle_venta_id: d.id, cantidad: sel[d.id] }));
    if (items.length === 0) return;

    const esCambio = this.modoDevolucion() === 'cambio';
    const items_cambio = esCambio
      ? this.itemsCambio().map((it) =>
          it.producto.tipo_venta === 'unidad'
            ? { producto_id: it.producto.id, cantidad: it.cantidad }
            : { producto_id: it.producto.id, monto: it.subtotal }
        )
      : [];

    this.guardandoDevolucion.set(true);
    try {
      const r = await this.api.post<{ venta: Venta }>(`/ventas/${v.id}/devoluciones`, {
        items,
        items_cambio,
        metodo_reembolso: this.metodoReembolso(),
        cliente_fiado_id: this.clienteExcedenteId() || v.cliente_fiado_id || undefined,
        reintegrar_stock: this.reintegrarStock(),
        motivo: this.motivoDevolucion,
      });
      this.toast.ok(
        esCambio
          ? `Cambio registrado en ${v.numero_ticket} y stock actualizado`
          : this.reintegrarStock()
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
