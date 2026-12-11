import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMsg, ToastService, TurnoService } from '../../core/services';
import { Abono, Cliente, MetodoAbono, Venta } from '../../core/models';
import { CopPipe, FechaPipe, MetodoPipe, normalizar } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const METODOS_ABONO: { id: MetodoAbono; label: string; icono: string }[] = [
  { id: 'efectivo', label: 'Efectivo', icono: '💵' },
  { id: 'nequi', label: 'Nequi', icono: '📱' },
  { id: 'daviplata', label: 'Daviplata', icono: '📲' },
  { id: 'transferencia', label: 'Transferencia', icono: '🏦' },
];

@Component({
  selector: 'app-fiados-page',
  imports: [FormsModule, CopPipe, FechaPipe, MetodoPipe, ModalComponent, TecladoComponent],
  template: `
    <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
      <!-- Lista de clientes -->
      <section class="lg:col-span-5 flex flex-col min-h-0 card overflow-hidden">
        <div class="p-3 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 class="text-lg font-extrabold">Clientes de Fiado</h2>
            <div class="text-xs text-amber-300 font-bold">Cartera total: {{ totalCartera() | cop }}</div>
          </div>
          <button type="button" class="btn btn-success min-h-11 px-3 text-sm font-extrabold" (click)="abrirFormCliente(null)">
            + Nuevo cliente
          </button>
        </div>

        <div class="p-2.5 border-b border-slate-200 shrink-0">
          <input
            type="text"
            class="input"
            placeholder="Buscar por nombre, apodo o teléfono..."
            [ngModel]="busqueda()"
            (ngModelChange)="busqueda.set($event)"
          />
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200">
          @for (c of clientesFiltrados(); track c.id) {
            <button
              type="button"
              class="w-full p-3.5 text-left flex items-center justify-between gap-3 transition hover:bg-blue-50"
              [class.bg-blue-100]="seleccionado()?.cliente?.id === c.id"
              (click)="verDetalle(c.id)"
            >
              <div class="min-w-0">
                <div class="font-extrabold text-slate-900 text-base truncate">{{ c.nombre }}</div>
                @if (c.apodo_referencia) {
                  <div class="text-xs text-slate-500 truncate">{{ c.apodo_referencia }}</div>
                }
                @if (c.telefono) {
                  <div class="text-xs text-slate-500">📞 {{ c.telefono }}</div>
                }
              </div>
              <div class="text-right shrink-0">
                <div class="text-lg font-black" [class]="c.saldo_actual > 0 ? 'text-red-600' : 'text-emerald-700'">
                  {{ c.saldo_actual | cop }}
                </div>
                @if (c.cupo_maximo > 0) {
                  <div class="text-xs text-slate-500">Cupo: {{ c.cupo_maximo | cop }}</div>
                }
              </div>
            </button>
          } @empty {
            <div class="p-8 text-center text-slate-400">No hay clientes registrados.</div>
          }
        </div>
      </section>

      <!-- Detalle del cliente -->
      <section class="lg:col-span-7 flex flex-col min-h-0 card overflow-hidden">
        @if (seleccionado(); as det) {
          <div class="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <h2 class="text-2xl font-black text-slate-900">{{ det.cliente.nombre }}</h2>
              <div class="text-sm text-slate-600">
                {{ det.cliente.apodo_referencia || 'Sin referencia' }}
                @if (det.cliente.telefono) { · 📞 {{ det.cliente.telefono }} }
              </div>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" class="btn btn-light" (click)="abrirFormCliente(det.cliente)">✏️ Editar</button>
              <button
                type="button"
                class="btn btn-success font-black"
                [disabled]="det.cliente.saldo_actual <= 0"
                (click)="abrirAbono(det.cliente)"
              >
                💵 Registrar abono
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3 p-4 border-b border-slate-200 shrink-0">
            <div class="rounded-2xl p-3.5" [class]="det.cliente.saldo_actual > 0 ? 'bg-red-50 border border-red-200' : 'bg-emerald-50 border border-emerald-200'">
              <div class="text-xs font-bold uppercase text-slate-500">Deuda actual</div>
              <div class="text-3xl font-black" [class]="det.cliente.saldo_actual > 0 ? 'text-red-700' : 'text-emerald-700'">
                {{ det.cliente.saldo_actual | cop }}
              </div>
            </div>
            <div class="rounded-2xl p-3.5 bg-slate-100 border border-slate-200">
              <div class="text-xs font-bold uppercase text-slate-500">Cupo máximo</div>
              <div class="text-3xl font-black text-slate-800">
                {{ det.cliente.cupo_maximo > 0 ? (det.cliente.cupo_maximo | cop) : 'Sin límite' }}
              </div>
            </div>
          </div>

          <!-- Pestañas compras / abonos -->
          <div class="flex gap-2 px-4 pt-3 shrink-0">
            <button type="button" class="btn min-h-11" [class]="tab() === 'abonos' ? 'btn-primary' : 'btn-light'" (click)="tab.set('abonos')">
              💵 Abonos ({{ det.abonos.length }})
            </button>
            <button type="button" class="btn min-h-11" [class]="tab() === 'ventas' ? 'btn-primary' : 'btn-light'" (click)="tab.set('ventas')">
              🧾 Compras fiadas ({{ det.ventas.length }})
            </button>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto p-4">
            @if (tab() === 'abonos') {
              <table class="tabla">
                <thead>
                  <tr><th>Fecha</th><th>Método</th><th>Recibió</th><th>Observaciones</th><th class="text-right">Monto</th></tr>
                </thead>
                <tbody>
                  @for (a of det.abonos; track a.id) {
                    <tr>
                      <td class="text-sm">{{ a.fecha | fechaCo }}</td>
                      <td><span class="badge bg-emerald-100 text-emerald-800">{{ a.metodo_pago | metodo }}</span></td>
                      <td class="text-sm">{{ a.usuario_nombre }}</td>
                      <td class="text-sm text-slate-600">{{ a.observaciones || '—' }}</td>
                      <td class="text-right font-black text-emerald-700">+{{ a.monto | cop }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="text-center text-slate-400 py-8">Sin abonos registrados.</td></tr>
                  }
                </tbody>
              </table>
            } @else {
              <table class="tabla">
                <thead>
                  <tr><th>Ticket</th><th>Fecha</th><th>Estado</th><th class="text-right">Total venta</th><th class="text-right">Valor fiado</th></tr>
                </thead>
                <tbody>
                  @for (v of det.ventas; track v.id) {
                    <tr [class.opacity-50]="v.estado === 'anulada'">
                      <td class="font-bold">{{ v.numero_ticket }}</td>
                      <td class="text-sm">{{ v.fecha | fechaCo }}</td>
                      <td>
                        <span class="badge" [class]="v.estado === 'anulada' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-800'">
                          {{ v.estado === 'anulada' ? 'Anulada' : 'Completada' }}
                        </span>
                      </td>
                      <td class="text-right">{{ v.total | cop }}</td>
                      <td class="text-right font-black text-red-700">{{ v.monto_fiado | cop }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="text-center text-slate-400 py-8">Sin compras fiadas.</td></tr>
                  }
                </tbody>
              </table>
            }
          </div>
        } @else {
          <div class="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
            <div class="text-5xl mb-3">📒</div>
            <div class="text-xl font-bold text-slate-600">Seleccione un cliente</div>
            <p class="text-sm mt-1">Podrá ver su historial de fiados, abonos y registrar pagos al instante.</p>
          </div>
        }
      </section>
    </div>

    <!-- MODAL: Crear / Editar cliente -->
    @if (modalCliente()) {
      <app-modal [titulo]="formCliente.id ? 'Editar cliente' : 'Nuevo cliente de fiado'" ancho="max-w-md" (cerrar)="modalCliente.set(false)">
        <form class="flex flex-col gap-3" (ngSubmit)="guardarCliente()">
          <div>
            <label class="label">Nombre completo *</label>
            <input type="text" class="input" required [(ngModel)]="formCliente.nombre" name="nombre" />
          </div>
          <div>
            <label class="label">Apodo o referencia (ej: "La del 2do piso")</label>
            <input type="text" class="input" [(ngModel)]="formCliente.apodo_referencia" name="apodo" />
          </div>
          <div>
            <label class="label">Teléfono / WhatsApp</label>
            <input type="text" class="input" [(ngModel)]="formCliente.telefono" name="tel" />
          </div>
          <div>
            <label class="label">Cupo máximo ($ COP, 0 = sin límite)</label>
            <input type="number" min="0" class="input" [(ngModel)]="formCliente.cupo_maximo" name="cupo" />
          </div>
          <button type="submit" class="btn btn-success min-h-14 font-black w-full">Guardar cliente</button>
        </form>
      </app-modal>
    }

    <!-- MODAL: Registrar abono -->
    @if (clienteAbono(); as c) {
      <app-modal [titulo]="'Registrar abono: ' + c.nombre" ancho="max-w-md" (cerrar)="clienteAbono.set(null)">
        <div class="flex flex-col gap-3">
          <div class="flex justify-between items-center bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
            <span class="font-bold text-red-800">Deuda actual</span>
            <span class="text-2xl font-black text-red-700">{{ c.saldo_actual | cop }}</span>
          </div>

          <div class="grid grid-cols-2 gap-2">
            @for (m of metodosAbono; track m.id) {
              <button
                type="button"
                class="btn justify-start"
                [class]="abonoMetodo() === m.id ? 'btn-sel' : 'btn-light'"
                (click)="abonoMetodo.set(m.id)"
              >
                <span>{{ m.icono }}</span><span>{{ m.label }}</span>
              </button>
            }
          </div>

          <div class="rounded-2xl bg-slate-900 text-emerald-400 px-4 py-3 text-right text-4xl font-black">
            {{ abonoMonto() | cop }}
          </div>

          <div class="grid grid-cols-3 gap-2">
            <button type="button" class="btn btn-primary text-sm px-2" (click)="abonoMonto.set(c.saldo_actual)">Pagar todo</button>
            <button type="button" class="btn btn-light text-sm px-2" (click)="abonoMonto.set(Math.min(c.saldo_actual, 10000))">$10.000</button>
            <button type="button" class="btn btn-light text-sm px-2" (click)="abonoMonto.set(Math.min(c.saldo_actual, 20000))">$20.000</button>
          </div>

          <app-teclado
            [mostrarDobleCero]="true"
            (digito)="abonoMonto.set(Math.min(c.saldo_actual, agregarDigitos(abonoMonto(), $event)))"
            (borrar)="abonoMonto.set(Math.floor(abonoMonto() / 10))"
            (limpiar)="abonoMonto.set(0)"
          />

          <input type="text" class="input text-base" placeholder="Observaciones (opcional)" [(ngModel)]="abonoObs" />

          <button
            type="button"
            class="btn btn-success min-h-14 text-xl font-black w-full"
            [disabled]="abonoMonto() <= 0 || abonoMonto() > c.saldo_actual"
            (click)="confirmarAbono()"
          >
            ✓ Confirmar abono {{ abonoMonto() | cop }}
          </button>
        </div>
      </app-modal>
    }
  `,
})
export class FiadosPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private turno = inject(TurnoService);

  Math = Math;
  metodosAbono = METODOS_ABONO;

  clientes = signal<Cliente[]>([]);
  busqueda = signal('');
  seleccionado = signal<{ cliente: Cliente; ventas: Venta[]; abonos: Abono[] } | null>(null);
  tab = signal<'abonos' | 'ventas'>('abonos');

  modalCliente = signal(false);
  formCliente = { id: 0, nombre: '', telefono: '', apodo_referencia: '', cupo_maximo: 0 };

  clienteAbono = signal<Cliente | null>(null);
  abonoMetodo = signal<MetodoAbono>('efectivo');
  abonoMonto = signal(0);
  abonoObs = '';

  totalCartera = computed(() => this.clientes().reduce((s, c) => s + Math.max(0, c.saldo_actual), 0));

  clientesFiltrados = computed(() => {
    const q = normalizar(this.busqueda().trim());
    if (!q) return this.clientes();
    return this.clientes().filter(
      (c) =>
        normalizar(c.nombre).includes(q) ||
        normalizar(c.apodo_referencia || '').includes(q) ||
        (c.telefono || '').includes(q)
    );
  });

  ngOnInit() {
    this.cargar();
  }

  async cargar() {
    try {
      const lista = await this.api.get<Cliente[]>('/clientes');
      this.clientes.set(lista);
      const sel = this.seleccionado();
      if (sel) await this.verDetalle(sel.cliente.id);
      else if (lista.length) await this.verDetalle(lista[0].id);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async verDetalle(id: number) {
    try {
      const d = await this.api.get<{ cliente: Cliente; ventas: Venta[]; abonos: Abono[] }>(`/clientes/${id}`);
      this.seleccionado.set(d);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirFormCliente(c: Cliente | null) {
    this.formCliente = c
      ? { id: c.id, nombre: c.nombre, telefono: c.telefono || '', apodo_referencia: c.apodo_referencia || '', cupo_maximo: c.cupo_maximo }
      : { id: 0, nombre: '', telefono: '', apodo_referencia: '', cupo_maximo: 50000 };
    this.modalCliente.set(true);
  }

  async guardarCliente() {
    try {
      let c: Cliente;
      if (this.formCliente.id) c = await this.api.put<Cliente>(`/clientes/${this.formCliente.id}`, this.formCliente);
      else c = await this.api.post<Cliente>('/clientes', this.formCliente);
      this.modalCliente.set(false);
      this.toast.ok('Cliente guardado');
      await this.cargar();
      await this.verDetalle(c.id);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirAbono(c: Cliente) {
    this.clienteAbono.set(c);
    this.abonoMetodo.set('efectivo');
    this.abonoMonto.set(0);
    this.abonoObs = '';
  }

  async confirmarAbono() {
    const c = this.clienteAbono();
    if (!c) return;
    try {
      await this.api.post(`/clientes/${c.id}/abonos`, {
        monto: this.abonoMonto(),
        metodo_pago: this.abonoMetodo(),
        observaciones: this.abonoObs,
      });
      this.toast.ok('Abono registrado y sumado al turno activo');
      this.clienteAbono.set(null);
      await Promise.all([this.cargar(), this.turno.refrescar()]);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  agregarDigitos(actual: number, d: string): number {
    const str = (actual === 0 ? '' : String(actual)) + d;
    return Math.min(99999999, Number(str) || 0);
  }
}
