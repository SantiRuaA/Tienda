import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { MovimientoKardex, Producto, Venta } from '../../core/models';
import { CopPipe, FechaPipe, hoyISO, MetodoPipe, NumPipe } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const LABEL_KARDEX: Record<MovimientoKardex['tipo'], { texto: string; clase: string; signo: string }> = {
  entrada_compra: { texto: 'Entrada compra', clase: 'bg-emerald-100 text-emerald-800', signo: '+' },
  salida_venta: { texto: 'Salida venta', clase: 'bg-blue-100 text-blue-800', signo: '−' },
  ajuste_positivo: { texto: 'Ajuste (+)', clase: 'bg-teal-100 text-teal-800', signo: '+' },
  ajuste_negativo: { texto: 'Ajuste (−)', clase: 'bg-amber-100 text-amber-900', signo: '−' },
  devolucion_anulacion: { texto: 'Devolución anulación', clase: 'bg-purple-100 text-purple-800', signo: '+' },
};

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
                <tr [class.bg-red-50]="v.estado === 'anulada'">
                  <td class="font-black text-blue-900">{{ v.numero_ticket }}</td>
                  <td class="text-sm">{{ v.fecha | fechaCo }}</td>
                  <td class="text-sm">{{ v.usuario_nombre }}</td>
                  <td class="text-sm">{{ v.cliente_nombre || '—' }}</td>
                  <td><span class="badge bg-slate-200 text-slate-800">{{ v.metodo_pago | metodo }}</span></td>
                  <td>
                    <span class="badge" [class]="v.estado === 'anulada' ? 'bg-red-600 text-white' : 'bg-emerald-100 text-emerald-800'">
                      {{ v.estado === 'anulada' ? 'Anulada' : 'Completada' }}
                    </span>
                  </td>
                  <td class="text-right font-black text-lg">{{ v.total | cop }}</td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex gap-1.5">
                      <button type="button" class="btn btn-light min-h-10 px-3 text-sm" (click)="verVenta(v.id)">Ver / Ticket</button>
                      @if (v.estado === 'completada') {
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
      <app-modal [titulo]="'Detalle ' + v.numero_ticket" ancho="max-w-xl" (cerrar)="ventaDetalle.set(null)">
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
                  <td class="font-bold">{{ d.nombre_producto_snapshot }}</td>
                  <td class="text-right">{{ d.cantidad | num }}</td>
                  <td class="text-right">{{ d.precio_unitario | cop }}</td>
                  <td class="text-right font-black">{{ d.subtotal | cop }}</td>
                </tr>
              }
            </tbody>
          </table>

          <div class="border-t pt-2 flex flex-col gap-1 text-right">
            <div>Subtotal: <b>{{ v.subtotal | cop }}</b></div>
            @if (v.descuento > 0) { <div>Descuento: <b>-{{ v.descuento | cop }}</b></div> }
            <div class="text-2xl font-black text-emerald-700">Total: {{ v.total | cop }}</div>
          </div>

          <div class="flex gap-2 justify-end pt-2">
            <button type="button" class="btn btn-primary" (click)="reimprimir(v)">🖨️ Reimprimir ticket</button>
            <button type="button" class="btn btn-light" (click)="ventaDetalle.set(null)">Cerrar</button>
          </div>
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

  labelKardex = LABEL_KARDEX;

  tab = signal<'ventas' | 'kardex'>('ventas');
  desde = hoyISO(-7);
  hasta = hoyISO();
  busqVenta = '';
  kardexProductoId = '';

  ventas = signal<Venta[]>([]);
  kardex = signal<MovimientoKardex[]>([]);
  productos = signal<Producto[]>([]);
  ventaDetalle = signal<Venta | null>(null);

  ventaAnular = signal<Venta | null>(null);
  motivoAnulacion = '';
  pinAdmin = signal('');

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
