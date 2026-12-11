import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMsg, ToastService } from '../../core/services';
import { ResumenReporte } from '../../core/models';
import { CopPipe, FechaPipe, hoyISO, ICONO_METODO, NOMBRE_METODO, NumPipe } from '../../core/format';

@Component({
  selector: 'app-reportes-page',
  imports: [FormsModule, CopPipe, FechaPipe, NumPipe],
  template: `
    <div class="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
      <!-- Barra de rango de fechas -->
      <div class="card p-3 flex flex-wrap items-center gap-2">
        <div class="flex gap-1.5 flex-wrap">
          <button type="button" class="btn btn-light min-h-11 px-3 text-sm" (click)="rangoRapido(0, 0)">Hoy</button>
          <button type="button" class="btn btn-light min-h-11 px-3 text-sm" (click)="rangoRapido(-1, -1)">Ayer</button>
          <button type="button" class="btn btn-light min-h-11 px-3 text-sm" (click)="rangoRapido(-6, 0)">Últimos 7 días</button>
          <button type="button" class="btn btn-light min-h-11 px-3 text-sm" (click)="esteMes()">Este mes</button>
        </div>

        <div class="flex items-center gap-2 flex-wrap ml-auto">
          <input type="date" class="input w-auto" [(ngModel)]="desde" (change)="cargar()" />
          <span class="font-bold text-slate-400">a</span>
          <input type="date" class="input w-auto" [(ngModel)]="hasta" (change)="cargar()" />
          <button type="button" class="btn btn-primary" (click)="cargar()">Actualizar</button>
          <button type="button" class="btn btn-success" (click)="exportarVentas()">⬇️ Exportar Ventas CSV</button>
        </div>
      </div>

      @if (rep(); as r) {
        <!-- KPIs principales (solo efectivo en mano) -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="card p-4 bg-blue-800 text-white">
            <div class="text-xs font-bold uppercase text-blue-200">Vendido en efectivo ({{ r.num_ventas }})</div>
            <div class="text-3xl font-black mt-1">{{ r.total_vendido | cop }}</div>
            <div class="text-xs text-blue-200 mt-1">Solo efectivo · Promedio: {{ r.ticket_promedio | cop }}</div>
          </div>
          <div class="card p-4 bg-emerald-700 text-white">
            <div class="text-xs font-bold uppercase text-emerald-100">Efectivo total recibido</div>
            <div class="text-3xl font-black mt-1">{{ r.total_recaudado | cop }}</div>
            <div class="text-xs text-emerald-100 mt-1">Incluye {{ r.total_abonos | cop }} en abonos en efectivo</div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Egresos en efectivo</div>
            <div class="text-3xl font-black text-red-600 mt-1">{{ r.total_egresos | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">Ganancia bruta (sin fiado): {{ r.ganancia_bruta | cop }}</div>
          </div>
          <div class="card p-4 bg-slate-900 text-white">
            <div class="text-xs font-bold uppercase text-slate-400">Efectivo neto del periodo</div>
            <div class="text-3xl font-black text-emerald-400 mt-1">{{ (r.efectivo_neto ?? (r.total_recaudado - r.total_egresos)) | cop }}</div>
            <div class="text-xs text-slate-400 mt-1">Efectivo recibido menos egresos</div>
          </div>
        </div>

        <!-- Desglose por método + Top productos -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div class="card p-4 lg:col-span-5">
            <h3 class="font-extrabold text-lg mb-3">Resumen por método de pago</h3>
            <div class="flex flex-col gap-3">
              <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex justify-between items-center">
                <div>
                  <div class="font-extrabold text-slate-900">💵 Efectivo</div>
                  <div class="text-xs text-slate-600">
                    Ventas: {{ r.total_vendido | cop }} · Abonos efec.: {{ r.total_abonos | cop }}
                  </div>
                </div>
                <div class="text-xl font-black text-emerald-700">{{ r.total_recaudado | cop }}</div>
              </div>

              <div class="rounded-xl bg-slate-100 border border-slate-200 p-3 flex justify-between items-center">
                <div>
                  <div class="font-bold text-slate-800">🏦 Transferencia</div>
                  <div class="text-xs text-slate-500">
                    No suma a efectivo · Ventas: {{ (r.total_transferencias || 0) | cop }}
                    @if ((r.total_abonos_transferencia || 0) > 0) {
                      · Abonos: {{ r.total_abonos_transferencia | cop }}
                    }
                  </div>
                </div>
                <div class="text-lg font-extrabold text-slate-700">
                  {{ ((r.total_transferencias || 0) + (r.total_abonos_transferencia || 0)) | cop }}
                </div>
              </div>

              <div class="rounded-xl bg-slate-100 border border-slate-200 p-3 flex justify-between items-center">
                <div>
                  <div class="font-bold text-slate-800">📒 Fiado</div>
                  <div class="text-xs text-slate-500">
                    No suma hasta abonar · Cartera activa: {{ r.cartera_fiado.total | cop }} ({{ r.cartera_fiado.clientes }})
                  </div>
                </div>
                <div class="text-lg font-extrabold text-slate-700">{{ r.total_fiado | cop }}</div>
              </div>
            </div>
            @if (r.ventas_anuladas.n > 0) {
              <div class="mt-4 pt-3 border-t text-sm text-red-700 font-bold">
                ⚠️ Ventas anuladas: {{ r.ventas_anuladas.n }} ({{ r.ventas_anuladas.total | cop }})
              </div>
            }
            @if (r.devoluciones && r.devoluciones.n > 0) {
              <div class="mt-2 pt-2 border-t text-sm text-amber-800 font-bold">
                ↩️ Devoluciones registradas: {{ r.devoluciones.n }} ({{ r.devoluciones.total | cop }})
              </div>
            }
          </div>

          <div class="card p-4 lg:col-span-7">
            <h3 class="font-extrabold text-lg mb-3">Top 10 productos más vendidos</h3>
            <div class="overflow-x-auto">
              <table class="tabla">
                <thead><tr><th>Producto</th><th class="text-right">Cant.</th><th class="text-right">Vendido</th><th class="text-right">Ganancia</th></tr></thead>
                <tbody>
                  @for (p of r.top_productos; track p.nombre) {
                    <tr>
                      <td class="font-bold">{{ p.nombre }}</td>
                      <td class="text-right">{{ p.cantidad | num }}</td>
                      <td class="text-right font-black">{{ p.total | cop }}</td>
                      <td class="text-right font-bold text-emerald-700">{{ p.ganancia | cop }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="4" class="text-center text-slate-400 py-6">Sin ventas en este periodo.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- Valor total del inventario actual en la tienda (solo precio de venta) -->
        @if (r.valor_inventario; as inv) {
          <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="text-sm font-extrabold text-slate-900">🏪 Valor actual de todo el stock en la tienda</div>
              <div class="text-xs text-slate-500 mt-0.5">{{ inv.productos_con_stock }} producto(s) con stock · A precio de venta</div>
            </div>
            <div class="text-3xl font-black text-blue-800">{{ inv.valor_venta | cop }}</div>
          </div>
        }

        <!-- Alertas de inventario -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div class="card p-4">
            <h3 class="font-extrabold text-lg text-red-700 mb-3">🔴 Alertas de stock bajo ({{ r.stock_bajo.length }})</h3>
            <table class="tabla">
              <thead><tr><th>Producto</th><th class="text-right">Actual</th><th class="text-right">Mínimo</th></tr></thead>
              <tbody>
                @for (p of r.stock_bajo; track p.id) {
                  <tr>
                    <td class="font-bold">{{ p.nombre }}</td>
                    <td class="text-right font-black text-red-600">{{ p.stock_actual | num }}</td>
                    <td class="text-right text-slate-500">{{ p.stock_minimo | num }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="3" class="text-center text-emerald-700 font-semibold py-4">✓ Todo el inventario está por encima del mínimo.</td></tr>
                }
              </tbody>
            </table>
          </div>

          <div class="card p-4">
            <h3 class="font-extrabold text-lg text-amber-800 mb-3">🟡 Próximos a vencer (7 días) ({{ r.vencimientos.length }})</h3>
            <table class="tabla">
              <thead><tr><th>Producto</th><th class="text-center">Vence</th><th class="text-right">Stock</th></tr></thead>
              <tbody>
                @for (p of r.vencimientos; track p.id) {
                  <tr>
                    <td class="font-bold">{{ p.nombre }}</td>
                    <td class="text-center">
                      <span class="badge" [class]="p.dias_para_vencer < 0 ? 'bg-red-600 text-white' : 'bg-amber-300 text-amber-950'">
                        {{ p.fecha_vencimiento | fechaCo:false }}
                      </span>
                    </td>
                    <td class="text-right font-bold">{{ p.stock_actual | num }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="3" class="text-center text-emerald-700 font-semibold py-4">✓ Sin productos por vencer pronto.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class ReportesPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);

  metodos = ['efectivo', 'nequi', 'daviplata', 'transferencia', 'tarjeta', 'fiado'] as const;
  nombreMetodo = NOMBRE_METODO;
  iconoMetodo = ICONO_METODO;

  desde = hoyISO();
  hasta = hoyISO();
  rep = signal<ResumenReporte | null>(null);

  ngOnInit() {
    this.cargar();
  }

  rangoRapido(d1: number, d2: number) {
    this.desde = hoyISO(d1);
    this.hasta = hoyISO(d2);
    this.cargar();
  }

  esteMes() {
    const h = hoyISO();
    this.desde = h.slice(0, 8) + '01';
    this.hasta = h;
    this.cargar();
  }

  async cargar() {
    try {
      this.rep.set(await this.api.get<ResumenReporte>('/reportes/resumen', { desde: this.desde, hasta: this.hasta }));
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  exportarVentas() {
    this.api
      .descargar('/ventas/exportar/csv', `ventas_${this.desde}_${this.hasta}.csv`, { desde: this.desde, hasta: this.hasta })
      .catch((e) => this.toast.error(errorMsg(e)));
  }
}
