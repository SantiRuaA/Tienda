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
        <!-- KPIs principales -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="card p-4 bg-blue-800 text-white">
            <div class="text-xs font-bold uppercase text-blue-200">Total vendido ({{ r.num_ventas }} ventas)</div>
            <div class="text-3xl font-black mt-1">{{ r.total_vendido | cop }}</div>
            <div class="text-xs text-blue-200 mt-1">Ticket promedio: {{ r.ticket_promedio | cop }}</div>
          </div>
          <div class="card p-4 bg-emerald-700 text-white">
            <div class="text-xs font-bold uppercase text-emerald-100">Total recaudado real</div>
            <div class="text-3xl font-black mt-1">{{ r.total_recaudado | cop }}</div>
            <div class="text-xs text-emerald-100 mt-1">Incluye {{ r.total_abonos | cop }} en abonos</div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Ganancia bruta estimada</div>
            <div class="text-3xl font-black text-emerald-700 mt-1">{{ r.ganancia_bruta | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">Egresos del periodo: {{ r.total_egresos | cop }}</div>
          </div>
          <div class="card p-4">
            <div class="text-xs font-bold uppercase text-slate-500">Total fiado en periodo</div>
            <div class="text-3xl font-black text-red-600 mt-1">{{ r.total_fiado | cop }}</div>
            <div class="text-xs text-slate-500 mt-1">Cartera total activa: {{ r.cartera_fiado.total | cop }} ({{ r.cartera_fiado.clientes }})</div>
          </div>
        </div>

        <!-- Desglose por método + Top productos -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div class="card p-4 lg:col-span-5">
            <h3 class="font-extrabold text-lg mb-3">Ventas por método de pago</h3>
            <div class="flex flex-col gap-3">
              @for (m of metodos; track m) {
                <div>
                  <div class="flex justify-between text-sm font-bold mb-1">
                    <span>{{ iconoMetodo[m] }} {{ nombreMetodo[m] }}</span>
                    <span>{{ r.por_metodo[m] | cop }}</span>
                  </div>
                  <div class="h-3 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      class="h-full bg-blue-600 rounded-full"
                      [style.width.%]="r.total_vendido > 0 ? (r.por_metodo[m] / r.total_vendido) * 100 : 0"
                    ></div>
                  </div>
                </div>
              }
            </div>
            @if (r.ventas_anuladas.n > 0) {
              <div class="mt-4 pt-3 border-t text-sm text-red-700 font-bold">
                ⚠️ Ventas anuladas: {{ r.ventas_anuladas.n }} ({{ r.ventas_anuladas.total | cop }})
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
