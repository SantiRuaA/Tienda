import { Component, computed, HostListener, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, ConfigService, errorMsg, ModalService, ToastService, TurnoService } from '../../core/services';
import { PrintService } from '../../core/print.service';
import { Categoria, Cliente, ItemCarrito, MetodoPago, MetodoParcial, Pago, Producto, Venta } from '../../core/models';
import { cantidadTexto, CopPipe, gramosBase, ICONO_METODO, MetodoPipe, NOMBRE_METODO, normalizar, NumPipe, pesos, redondear3, stockTexto, unidadPeso } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';
import { TecladoComponent } from '../../shared/teclado.component';

const BILLETES = [2000, 5000, 10000, 20000, 50000, 100000];
const METODOS_COBRO: MetodoPago[] = ['efectivo', 'transferencia', 'fiado'];
const METODOS_MIXTOS: MetodoParcial[] = ['efectivo', 'transferencia', 'fiado'];

@Component({
  selector: 'app-pos-page',
  imports: [FormsModule, CopPipe, NumPipe, MetodoPipe, ModalComponent, TecladoComponent],
  template: `
    @if (turno.actual() === null) {
      <!-- Bloqueo de ventas si no hay turno abierto -->
      <div class="flex-1 min-h-0 flex justify-center p-3 sm:p-4 overflow-y-auto">
        <div class="card max-w-3xl w-full p-5 my-auto grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div class="flex flex-col gap-3">
            <div class="flex items-center gap-3">
              <div class="h-12 w-12 rounded-2xl bg-amber-100 text-3xl flex items-center justify-center shrink-0">💰</div>
              <div>
                <h2 class="text-2xl font-black text-slate-900 leading-tight">Abrir turno de caja</h2>
                <p class="text-sm text-slate-600">Ingrese el efectivo base inicial para vender.</p>
              </div>
            </div>

            <div class="rounded-2xl bg-slate-900 text-emerald-400 px-4 py-4 text-right text-4xl font-black tracking-tight">
              {{ baseTurno() | cop }}
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              @for (b of [0, 50000, 100000, 150000, 200000, 300000]; track b) {
                <button type="button" class="btn btn-light text-sm px-2" (click)="baseTurno.set(b)">
                  {{ b === 0 ? 'Sin base ($0)' : (b | cop) }}
                </button>
              }
            </div>

            <button
              type="button"
              class="btn btn-success min-h-14 text-lg font-black w-full mt-1 shadow"
              [disabled]="abriendoTurno()"
              (click)="abrirTurno()"
            >
              {{ abriendoTurno() ? 'Abriendo...' : '✓ Abrir turno y empezar a vender' }}
            </button>
          </div>

          <div>
            <app-teclado
              [mostrarDobleCero]="true"
              (digito)="baseTurno.set(agregarDigitos(baseTurno(), $event))"
              (borrar)="baseTurno.set(Math.floor(baseTurno() / 10))"
              (limpiar)="baseTurno.set(0)"
            />
          </div>
        </div>
      </div>
    } @else {
      <!-- Layout POS 2 columnas -->
      <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
        <!-- COLUMNA IZQUIERDA: Búsqueda, Accesos Rápidos, Categorías y Productos -->
        <section class="lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 gap-2.5">
          <!-- Barra superior: buscador + Venta rápida / Varios -->
          <div class="flex gap-2 shrink-0">
            <div class="relative flex-1">
              <input
                type="text"
                class="input pl-11 pr-11 text-lg"
                placeholder="Buscar producto o escanear código de barras..."
                [ngModel]="busqueda()"
                (ngModelChange)="busqueda.set($event)"
                (keydown.enter)="buscarEnter()"
              />
              <span class="absolute left-3.5 top-1/2 -translate-y-1/2 text-xl text-slate-400">🔍</span>
              @if (busqueda()) {
                <button
                  type="button"
                  class="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg bg-slate-200 font-bold text-slate-700"
                  (click)="busqueda.set('')"
                >✕</button>
              }
            </div>
            <button
              type="button"
              class="btn btn-warn shrink-0 px-4 font-extrabold text-base shadow-sm"
              (click)="abrirVarios()"
            >
              ⚡ Venta rápida / Varios
            </button>
          </div>

          <!-- Pestañas: Accesos Rápidos + Todos + Categorías -->
          <div class="flex gap-2 overflow-x-auto pb-1 shrink-0">
            <button
              type="button"
              class="btn shrink-0 px-4 font-extrabold"
              [class]="filtroTab() === 'rapidos' ? 'bg-amber-500 text-slate-950 shadow' : 'btn-light'"
              (click)="filtroTab.set('rapidos')"
            >
              ⭐ Accesos Rápidos
            </button>
            <button
              type="button"
              class="btn shrink-0 px-4"
              [class]="filtroTab() === 'todos' ? 'btn-primary shadow' : 'btn-light'"
              (click)="filtroTab.set('todos')"
            >
              Todos ({{ productos().length }})
            </button>
            @for (c of categorias(); track c.id) {
              <button
                type="button"
                class="btn shrink-0 px-4 border-2"
                [class.btn-light]="filtroTab() !== c.id"
                [style.backgroundColor]="filtroTab() === c.id ? c.color : null"
                [style.borderColor]="c.color"
                [style.color]="filtroTab() === c.id ? '#fff' : null"
                (click)="filtroTab.set(c.id)"
              >
                {{ c.nombre }}
              </button>
            }
          </div>

          <!-- Grilla de productos -->
          <div class="flex-1 min-h-0 overflow-y-auto pr-1">
            @if (productosFiltrados().length === 0) {
              <div class="card p-10 text-center text-slate-500">
                <div class="text-4xl mb-2">🔎</div>
                <div class="text-lg font-bold">No se encontraron productos</div>
                <p class="text-sm mt-1">Pruebe otra búsqueda o use el botón <b>Venta rápida / Varios</b>.</p>
              </div>
            } @else {
              <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                @for (p of productosFiltrados(); track p.id) {
                  <button
                    type="button"
                    class="card p-3 text-left flex flex-col justify-between min-h-[118px] hover:border-blue-500 hover:shadow-md active:scale-[0.98] transition relative overflow-hidden"
                    [class.border-red-300]="p.stock_actual <= p.stock_minimo"
                    (click)="seleccionarProducto(p)"
                  >
                    <div
                      class="absolute top-0 left-0 right-0 h-1.5"
                      [style.backgroundColor]="p.categoria_color || '#64748b'"
                    ></div>
                    <div class="pt-1">
                      <div class="flex items-start justify-between gap-1">
                        <span class="font-bold text-slate-900 text-base leading-snug line-clamp-2">{{ p.nombre }}</span>
                        @if (p.es_acceso_rapido) {
                          <span class="text-amber-500 text-sm shrink-0">★</span>
                        }
                      </div>
                      @if (p.tipo_venta !== 'unidad') {
                        <span class="inline-block mt-1 text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800">
                          {{ p.tipo_venta === 'peso_gramos' ? 'Por peso / valor' : 'Valor libre' }}
                        </span>
                      }
                    </div>
                    <div class="flex items-end justify-between gap-1 mt-2 pt-1 border-t border-slate-100">
                      <div class="text-xl font-black text-blue-800 leading-none">
                        {{ p.precio_venta | cop }}
                        @if (p.tipo_venta === 'peso_gramos') {
                          <span class="text-xs font-semibold text-slate-500">/{{ unidad() }}</span>
                        }
                      </div>
                      <span
                        class="text-xs font-bold px-1.5 py-0.5 rounded-md"
                        [class]="p.stock_actual <= 0 ? 'bg-red-600 text-white' : p.stock_actual <= p.stock_minimo ? 'bg-amber-200 text-amber-950' : 'bg-slate-100 text-slate-600'"
                      >
                        {{ txtStock(p) }}
                      </span>
                    </div>
                  </button>
                }
              </div>
            }
          </div>
        </section>

        <!-- COLUMNA DERECHA: Carrito y botón de cobrar -->
        <aside class="lg:col-span-5 xl:col-span-4 card flex flex-col min-h-0 overflow-hidden border-2 border-slate-300">
          <div class="px-4 py-3 bg-slate-800 text-white flex items-center justify-between shrink-0">
            <div>
              <h2 class="text-lg font-extrabold">Carrito de venta</h2>
              <div class="text-xs text-slate-300">{{ carrito().length }} ítem(s) · Lector USB activo</div>
            </div>
            @if (carrito().length > 0) {
              <button
                type="button"
                class="min-h-10 px-3 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-sm font-bold"
                (click)="vaciarCarrito()"
              >
                🗑️ Limpiar
              </button>
            }
          </div>

          <!-- Lista de ítems del carrito -->
          <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200">
            @if (carrito().length === 0) {
              <div class="h-full flex flex-col items-center justify-center p-6 text-center text-slate-400">
                <div class="text-5xl mb-3">🧾</div>
                <div class="text-lg font-bold text-slate-500">Carrito vacío</div>
                <p class="text-sm mt-1">Escanee un código de barras o toque un producto a la izquierda.</p>
              </div>
            } @else {
              @for (it of carrito(); track it.key) {
                <div class="p-3 flex flex-col gap-2 bg-white hover:bg-slate-50">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <div class="font-bold text-slate-900 text-base leading-tight">{{ it.nombre }}</div>
                      <div class="text-xs text-slate-500 mt-0.5">
                        @if (it.tipo_venta === 'varios') {
                          Venta rápida / Varios
                        } @else if (it.tipo_venta === 'unidad') {
                          {{ it.precio_unitario | cop }} c/u
                        } @else {
                          {{ txtCant(it) }} · {{ it.precio_unitario | cop }}/{{ unidad() }}
                        }
                      </div>
                    </div>
                    <div class="text-lg font-black text-slate-900 shrink-0">{{ it.subtotal | cop }}</div>
                  </div>
                  <div class="flex items-center justify-between gap-2">
                    @if (it.tipo_venta === 'unidad') {
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          class="h-11 w-11 rounded-xl bg-slate-200 hover:bg-slate-300 text-xl font-black"
                          (click)="cambiarCantidad(it.key, -1)"
                        >−</button>
                        <span class="min-w-10 text-center text-lg font-black">{{ it.cantidad | num }}</span>
                        <button
                          type="button"
                          class="h-11 w-11 rounded-xl bg-blue-100 hover:bg-blue-200 text-blue-900 text-xl font-black"
                          (click)="cambiarCantidad(it.key, 1)"
                        >+</button>
                      </div>
                    } @else {
                      <span class="badge bg-indigo-100 text-indigo-800">{{ it.tipo_venta === 'varios' ? 'Libre' : 'Peso/Valor' }}</span>
                    }
                    <button
                      type="button"
                      class="h-11 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-bold text-sm"
                      (click)="quitarItem(it.key)"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              }
            }
          </div>

          <!-- Totales y botón COBRAR -->
          <div class="p-3.5 bg-slate-50 border-t-2 border-slate-200 shrink-0 flex flex-col gap-2.5">
            <div class="flex items-center justify-between text-slate-600 font-semibold">
              <span>Subtotal</span>
              <span>{{ subtotal() | cop }}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-semibold text-slate-600">Descuento ($)</span>
              <input
                type="number"
                min="0"
                class="w-32 min-h-10 rounded-xl border-2 border-slate-300 bg-white px-2.5 text-right font-bold text-base"
                [ngModel]="descuento()"
                (ngModelChange)="descuento.set(Math.max(0, Math.min(subtotal(), +$event || 0)))"
              />
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-slate-300">
              <span class="text-xl font-black text-slate-900">TOTAL</span>
              <span class="text-3xl font-black text-emerald-700">{{ total() | cop }}</span>
            </div>

            <button
              type="button"
              class="btn btn-success min-h-16 text-2xl font-black w-full shadow-lg"
              [disabled]="carrito().length === 0 || total() <= 0"
              (click)="abrirCobro()"
            >
              💵 COBRAR {{ total() | cop }}
            </button>
          </div>
        </aside>
      </div>
    }

    <!-- MODAL: Venta rápida / Varios -->
    @if (modalVarios()) {
      <app-modal titulo="⚡ Venta rápida / Varios" ancho="max-w-md" (cerrar)="modalVarios.set(false)">
        <div class="flex flex-col gap-3">
          <div>
            <label class="label">Descripción (opcional)</label>
            <input
              type="text"
              class="input"
              placeholder="Ej: Dulces, cilantro, recarga..."
              [ngModel]="variosDesc()"
              (ngModelChange)="variosDesc.set($event)"
            />
          </div>
          <div class="rounded-2xl bg-slate-900 text-amber-400 px-4 py-3 text-right text-4xl font-black">
            {{ variosMonto() | cop }}
          </div>
          <div class="grid grid-cols-4 gap-2">
            @for (v of [500, 1000, 2000, 5000]; track v) {
              <button type="button" class="btn btn-light text-sm px-2" (click)="variosMonto.set(variosMonto() + v)">
                +{{ v | cop }}
              </button>
            }
          </div>
          <app-teclado
            [mostrarDobleCero]="true"
            (digito)="variosMonto.set(agregarDigitos(variosMonto(), $event))"
            (borrar)="variosMonto.set(Math.floor(variosMonto() / 10))"
            (limpiar)="variosMonto.set(0)"
          />
          <button
            type="button"
            class="btn btn-success min-h-14 text-xl font-black w-full"
            [disabled]="variosMonto() <= 0"
            (click)="confirmarVarios()"
          >
            Agregar al carrito
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Venta por peso o por valor -->
    @if (productoPeso(); as p) {
      <app-modal [titulo]="p.nombre" ancho="max-w-md" (cerrar)="productoPeso.set(null)">
        <div class="flex flex-col gap-3">
          <div class="text-sm text-slate-600 font-semibold flex justify-between bg-slate-100 rounded-xl px-3 py-2">
            <span>Precio base: <b>{{ p.precio_venta | cop }} / {{ unidad() }} ({{ gramosBase() }} g)</b></span>
            <span>Stock: <b>{{ txtStock(p) }}</b></span>
          </div>

          @if (p.tipo_venta === 'peso_gramos') {
            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                class="btn"
                [class]="modoPeso() === 'pesos' ? 'btn-sel' : 'btn-light'"
                (click)="cambiarModoPeso('pesos')"
              >
                💵 Por valor ($)
              </button>
              <button
                type="button"
                class="btn"
                [class]="modoPeso() === 'gramos' ? 'btn-sel' : 'btn-light'"
                (click)="cambiarModoPeso('gramos')"
              >
                ⚖️ Por gramos (g)
              </button>
            </div>
          }

          <div class="rounded-2xl bg-slate-900 text-white px-4 py-3 flex flex-col items-end">
            <div class="text-xs text-slate-400">
              {{ modoPeso() === 'pesos' ? 'Valor a llevar en pesos' : 'Peso en gramos' }}
            </div>
            <div class="text-4xl font-black text-emerald-400">
              @if (modoPeso() === 'pesos') {
                {{ pesoEntrada() | cop }}
              } @else {
                {{ pesoEntrada() | num:0 }} g
              }
            </div>
            <div class="text-sm text-amber-300 font-bold mt-1">
              Equivale a {{ pesoCalculado().cantidad | num }} {{ unidad() }} ({{ pesoCalculado().gramos | num:0 }} g) · Total: {{ pesoCalculado().subtotal | cop }}
            </div>
          </div>

          <div class="grid grid-cols-4 gap-2">
            @if (modoPeso() === 'pesos') {
              @for (v of [1000, 2000, 3000, 5000]; track v) {
                <button type="button" class="btn btn-light text-sm px-1" (click)="pesoEntrada.set(v)">
                  {{ v | cop }}
                </button>
              }
            } @else {
              @for (g of [125, 250, 500, 1000]; track g) {
                <button type="button" class="btn btn-light text-sm px-1" (click)="pesoEntrada.set(g)">
                  {{ g }} g
                </button>
              }
            }
          </div>

          <app-teclado
            [mostrarDobleCero]="modoPeso() === 'pesos'"
            (digito)="pesoEntrada.set(agregarDigitos(pesoEntrada(), $event))"
            (borrar)="pesoEntrada.set(Math.floor(pesoEntrada() / 10))"
            (limpiar)="pesoEntrada.set(0)"
          />

          <button
            type="button"
            class="btn btn-success min-h-14 text-xl font-black w-full"
            [disabled]="pesoCalculado().subtotal <= 0"
            (click)="confirmarPeso()"
          >
            Agregar {{ pesoCalculado().subtotal | cop }}
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Cobro rápido -->
    @if (modalCobro()) {
      <app-modal titulo="💵 Cobrar venta" ancho="max-w-4xl" (cerrar)="modalCobro.set(false)">
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <!-- Izquierda: Total + selección de método -->
          <div class="lg:col-span-5 flex flex-col gap-3">
            <div class="rounded-2xl bg-slate-900 text-white p-4 text-center">
              <div class="text-sm uppercase tracking-wide text-slate-400 font-bold">Total a cobrar</div>
              <div class="text-4xl font-black text-emerald-400 mt-1">{{ total() | cop }}</div>
            </div>

            <div class="grid grid-cols-1 gap-2.5">
              @for (m of metodosCobro; track m) {
                <button
                  type="button"
                  class="btn justify-start px-4 min-h-14 text-lg font-extrabold"
                  [class]="metodoPago() === m ? 'btn-sel shadow' : 'btn-light'"
                  (click)="seleccionarMetodo(m)"
                >
                  <span class="text-2xl">{{ iconoMetodo[m] }}</span>
                  <span>{{ nombreMetodo[m] }}</span>
                </button>
              }
            </div>

            <!-- Selector de cliente (obligatorio si es fiado o mixto con fiado) -->
            @if (requiereCliente()) {
              <div class="p-3 rounded-xl bg-amber-50 border-2 border-amber-300 flex flex-col gap-2">
                <label class="label text-amber-950 mb-0">Cliente para fiado *</label>
                <input
                  type="text"
                  class="input min-h-11 text-base"
                  placeholder="Filtrar cliente..."
                  [ngModel]="busqCliente()"
                  (ngModelChange)="busqCliente.set($event)"
                />
                <div class="max-h-40 overflow-y-auto flex flex-col gap-1.5">
                  @for (c of clientesFiltrados(); track c.id) {
                    <button
                      type="button"
                      class="w-full text-left px-3 py-2 rounded-xl border-2 transition flex justify-between items-center"
                      [class]="clienteSeleccionadoId() === c.id ? 'bg-blue-700 text-white border-blue-800' : 'bg-white border-slate-200 hover:bg-slate-50'"
                      (click)="clienteSeleccionadoId.set(c.id); alertaCupo.set(null)"
                    >
                      <div class="min-w-0">
                        <div class="font-bold truncate">{{ c.nombre }}</div>
                        @if (c.apodo_referencia) {
                          <div class="text-xs opacity-80 truncate">{{ c.apodo_referencia }}</div>
                        }
                      </div>
                      <div class="text-right shrink-0 ml-2 text-xs">
                        <div class="font-black">Debe: {{ c.saldo_actual | cop }}</div>
                        @if (c.cupo_maximo > 0) {
                          <div class="opacity-80">Cupo: {{ c.cupo_maximo | cop }}</div>
                        }
                      </div>
                    </button>
                  }
                </div>
                @if (alertaCupo(); as a) {
                  <div class="p-3 rounded-xl bg-red-100 border-2 border-red-400 text-red-900 text-sm font-bold">
                    <div>⚠️ {{ a.mensaje }}</div>
                    <label class="flex items-center gap-2 mt-2 cursor-pointer">
                      <input type="checkbox" class="h-5 w-5" [ngModel]="forzarCupo()" (ngModelChange)="forzarCupo.set($event)" />
                      <span>Autorizar y fiar superando el cupo</span>
                    </label>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Derecha: Detalle del método seleccionado -->
          <div class="lg:col-span-7 flex flex-col gap-3">
            @if (metodoPago() === 'efectivo') {
              <div class="grid grid-cols-2 gap-2">
                <div class="rounded-2xl bg-slate-100 border-2 border-slate-300 p-3">
                  <div class="text-xs font-bold text-slate-500 uppercase">Efectivo recibido</div>
                  <div class="text-3xl font-black text-slate-900">{{ montoRecibido() | cop }}</div>
                </div>
                <div
                  class="rounded-2xl border-2 p-3"
                  [class]="cambio() >= 0 ? 'bg-emerald-50 border-emerald-400' : 'bg-red-50 border-red-300'"
                >
                  <div class="text-xs font-bold uppercase" [class]="cambio() >= 0 ? 'text-emerald-700' : 'text-red-700'">
                    {{ cambio() >= 0 ? 'Devuelta / Cambio' : 'Falta' }}
                  </div>
                  <div class="text-3xl font-black" [class]="cambio() >= 0 ? 'text-emerald-700' : 'text-red-700'">
                    {{ Math.abs(cambio()) | cop }}
                  </div>
                </div>
              </div>

              <!-- Billetes colombianos rápidos -->
              <div class="grid grid-cols-3 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  class="btn btn-primary text-sm px-2"
                  (click)="montoRecibido.set(total())"
                >
                  Valor exacto
                </button>
                @for (b of billetes; track b) {
                  <button
                    type="button"
                    class="btn btn-light text-base font-extrabold px-2"
                    (click)="montoRecibido.set(montoRecibido() + b)"
                  >
                    +{{ b | cop }}
                  </button>
                }
                <button
                  type="button"
                  class="btn btn-warn text-sm px-2"
                  (click)="montoRecibido.set(0)"
                >
                  Limpiar
                </button>
              </div>

              <app-teclado
                [mostrarDobleCero]="true"
                (digito)="montoRecibido.set(agregarDigitos(montoRecibido(), $event))"
                (borrar)="montoRecibido.set(Math.floor(montoRecibido() / 10))"
                (limpiar)="montoRecibido.set(0)"
              />
            } @else if (metodoPago() === 'mixto') {
              <div class="card p-3 flex flex-col gap-2.5 bg-slate-50">
                <div class="flex justify-between items-center font-bold">
                  <span>Distribuya el total entre los métodos:</span>
                  <span [class]="faltanteMixto() === 0 ? 'text-emerald-700' : 'text-red-600'">
                    {{ faltanteMixto() === 0 ? '✓ Completo' : (faltanteMixto() > 0 ? 'Falta: ' + pesos(faltanteMixto()) : 'Sobra: ' + pesos(-faltanteMixto())) }}
                  </span>
                </div>
                @for (m of metodosMixtos; track m) {
                  <div class="flex items-center gap-2">
                    <span class="w-36 font-bold text-slate-800">{{ iconoMetodo[m] }} {{ nombreMetodo[m] }}</span>
                    <input
                      type="number"
                      min="0"
                      class="input flex-1 text-right font-bold"
                      [ngModel]="pagosMixto()[m]"
                      (ngModelChange)="actualizarMixto(m, +$event || 0)"
                    />
                    <button
                      type="button"
                      class="btn btn-light px-3 text-sm shrink-0"
                      (click)="completarMixto(m)"
                      title="Asignar lo que falta a este método"
                    >
                      Resto
                    </button>
                  </div>
                }
              </div>
            } @else {
              <div class="flex-1 card p-6 flex flex-col items-center justify-center text-center bg-slate-50 gap-2">
                <div class="text-5xl">{{ iconoMetodo[metodoPago()] }}</div>
                <div class="text-2xl font-black text-slate-900">Pago con {{ nombreMetodo[metodoPago()] }}</div>
                <p class="text-slate-600">
                  @if (metodoPago() === 'fiado') {
                    El valor de <b>{{ total() | cop }}</b> se cargará al saldo del cliente seleccionado (no suma al efectivo hasta que se abone).
                  } @else {
                    Nequi, Daviplata o banco. Verifique el comprobante por <b>{{ total() | cop }}</b> y confirme la venta (no suma al efectivo en caja).
                  }
                </p>
              </div>
            }

            <button
              type="button"
              class="btn btn-success min-h-16 text-2xl font-black w-full mt-auto shadow-lg"
              [disabled]="!puedeConfirmarCobro() || cobrando()"
              (click)="confirmarVenta()"
            >
              {{ cobrando() ? 'Registrando venta...' : '✓ CONFIRMAR VENTA' }}
            </button>
          </div>
        </div>
      </app-modal>
    }

    <!-- MODAL: Venta exitosa -->
    @if (ultimaVenta(); as v) {
      <app-modal titulo="✅ Venta registrada" ancho="max-w-md" (cerrar)="ultimaVenta.set(null)">
        <div class="flex flex-col items-center text-center gap-3">
          <div class="badge bg-emerald-100 text-emerald-800 text-lg px-4 py-1">{{ v.numero_ticket }}</div>
          <div class="text-4xl font-black text-slate-900">{{ v.total | cop }}</div>
          <div class="text-base font-semibold text-slate-600">
            Método: <b>{{ v.metodo_pago | metodo }}</b>
            @if (v.cliente_nombre) { · Cliente: <b>{{ v.cliente_nombre }}</b> }
          </div>
          @if (v.metodo_pago === 'efectivo') {
            <div class="w-full rounded-2xl bg-emerald-50 border-2 border-emerald-400 p-4">
              <div class="text-sm font-bold text-emerald-800">DEVUELTA / CAMBIO</div>
              <div class="text-4xl font-black text-emerald-700">{{ v.cambio | cop }}</div>
              <div class="text-xs text-emerald-700 mt-1">Recibido: {{ v.monto_recibido | cop }}</div>
            </div>
          }
          <div class="grid grid-cols-2 gap-2.5 w-full mt-2">
            <button type="button" class="btn btn-light" (click)="reimprimirUltima()">🖨️ Reimprimir</button>
            <button type="button" class="btn btn-primary font-black" (click)="ultimaVenta.set(null)">Nueva venta</button>
          </div>
        </div>
      </app-modal>
    }
  `,
})
export class PosPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private modals = inject(ModalService);
  private print = inject(PrintService);
  cfg = inject(ConfigService);
  turno = inject(TurnoService);

  Math = Math;
  pesos = pesos;
  billetes = BILLETES;
  metodosCobro = METODOS_COBRO;
  metodosMixtos = METODOS_MIXTOS;
  nombreMetodo = NOMBRE_METODO;
  iconoMetodo = ICONO_METODO;

  productos = signal<Producto[]>([]);
  categorias = signal<Categoria[]>([]);
  clientes = signal<Cliente[]>([]);

  busqueda = signal('');
  filtroTab = signal<'rapidos' | 'todos' | number>('rapidos');
  carrito = signal<ItemCarrito[]>([]);
  descuento = signal(0);

  // Turno rápido
  baseTurno = signal(100000);
  abriendoTurno = signal(false);

  // Modal Varios
  modalVarios = signal(false);
  variosDesc = signal('');
  variosMonto = signal(0);

  // Modal Peso / Valor
  productoPeso = signal<Producto | null>(null);
  modoPeso = signal<'pesos' | 'gramos'>('pesos');
  pesoEntrada = signal(0);

  // Modal Cobro
  modalCobro = signal(false);
  metodoPago = signal<MetodoPago>('efectivo');
  montoRecibido = signal(0);
  clienteSeleccionadoId = signal<number | null>(null);
  busqCliente = signal('');
  alertaCupo = signal<{ mensaje: string } | null>(null);
  forzarCupo = signal(false);
  pagosMixto = signal<Record<MetodoParcial, number>>({
    efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, tarjeta: 0, fiado: 0,
  });
  cobrando = signal(false);
  ultimaVenta = signal<Venta | null>(null);

  // Buffer del lector de código de barras USB
  private scanBuffer = '';
  private scanLastTime = 0;

  unidad = computed(() => unidadPeso(this.cfg.config()));
  gramosBase = computed(() => gramosBase(this.cfg.config()));

  productosFiltrados = computed(() => {
    const q = normalizar(this.busqueda().trim());
    const tab = this.filtroTab();
    return this.productos().filter((p) => {
      if (q) {
        return normalizar(p.nombre).includes(q) || (p.codigo_barras || '').toLowerCase().includes(q);
      }
      if (tab === 'rapidos') return p.es_acceso_rapido === 1;
      if (tab === 'todos') return true;
      return p.categoria_id === tab;
    });
  });

  subtotal = computed(() => this.carrito().reduce((s, i) => s + i.subtotal, 0));
  total = computed(() => Math.max(0, this.subtotal() - this.descuento()));
  cambio = computed(() => this.montoRecibido() - this.total());

  sumaMixto = computed(() => Object.values(this.pagosMixto()).reduce((s, v) => s + (v || 0), 0));
  faltanteMixto = computed(() => this.total() - this.sumaMixto());

  requiereCliente = computed(() =>
    this.metodoPago() === 'fiado' || (this.metodoPago() === 'mixto' && (this.pagosMixto().fiado || 0) > 0)
  );

  clientesFiltrados = computed(() => {
    const q = normalizar(this.busqCliente().trim());
    if (!q) return this.clientes();
    return this.clientes().filter((c) =>
      normalizar(c.nombre).includes(q) || normalizar(c.apodo_referencia || '').includes(q) || (c.telefono || '').includes(q)
    );
  });

  pesoCalculado = computed(() => {
    const p = this.productoPeso();
    const val = this.pesoEntrada();
    if (!p || val <= 0) return { cantidad: 0, gramos: 0, subtotal: 0 };
    const gBase = this.gramosBase();
    if (this.modoPeso() === 'pesos') {
      const cant = p.precio_venta > 0 ? redondear3(val / p.precio_venta) : 1;
      return { cantidad: cant, gramos: Math.round(cant * gBase), subtotal: val };
    }
    const cant = redondear3(val / gBase);
    return { cantidad: cant, gramos: val, subtotal: Math.round(cant * p.precio_venta) };
  });

  puedeConfirmarCobro = computed(() => {
    if (this.total() <= 0) return false;
    const m = this.metodoPago();
    if (m === 'efectivo') return this.montoRecibido() >= this.total();
    if (m === 'mixto') {
      if (this.faltanteMixto() !== 0) return false;
      if ((this.pagosMixto().fiado || 0) > 0 && !this.clienteSeleccionadoId()) return false;
      return true;
    }
    if (m === 'fiado') return !!this.clienteSeleccionadoId();
    return true;
  });

  async ngOnInit() {
    await Promise.all([this.cargarDatos(), this.turno.refrescar()]);
  }

  async cargarDatos() {
    try {
      const [prods, cats, clis] = await Promise.all([
        this.api.get<Producto[]>('/productos'),
        this.api.get<Categoria[]>('/categorias'),
        this.api.get<Cliente[]>('/clientes'),
      ]);
      this.productos.set(prods);
      this.categorias.set(cats);
      this.clientes.set(clis);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  /** Escucha global del lector de código de barras USB (pausado si hay un modal abierto o un input enfocado). */
  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(e: KeyboardEvent) {
    if (this.modals.abiertos() > 0 || !this.turno.actual()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const ahora = Date.now();
    if (ahora - this.scanLastTime > 120) this.scanBuffer = '';
    this.scanLastTime = ahora;

    if (e.key === 'Enter') {
      const code = this.scanBuffer.trim();
      this.scanBuffer = '';
      if (code.length >= 3) {
        e.preventDefault();
        this.procesarCodigoBarras(code);
      }
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      this.scanBuffer += e.key;
    }
  }

  buscarEnter() {
    const q = this.busqueda().trim();
    if (!q) return;
    const exacto = this.productos().find((p) => p.codigo_barras === q);
    if (exacto) {
      this.seleccionarProducto(exacto);
      this.busqueda.set('');
      return;
    }
    const lista = this.productosFiltrados();
    if (lista.length === 1) {
      this.seleccionarProducto(lista[0]);
      this.busqueda.set('');
    } else if (/^\d{4,}$/.test(q)) {
      this.procesarCodigoBarras(q);
      this.busqueda.set('');
    }
  }

  private async procesarCodigoBarras(codigo: string) {
    const local = this.productos().find((p) => p.codigo_barras === codigo);
    if (local) {
      this.seleccionarProducto(local);
      this.toast.ok(`+ ${local.nombre}`);
      return;
    }
    try {
      const p = await this.api.get<Producto>(`/productos/codigo/${encodeURIComponent(codigo)}`);
      this.seleccionarProducto(p);
      this.toast.ok(`+ ${p.nombre}`);
    } catch {
      this.toast.warn(`Código "${codigo}" no registrado.`);
    }
  }

  async abrirTurno() {
    this.abriendoTurno.set(true);
    try {
      const r = await this.api.post('/turnos/abrir', { monto_base: this.baseTurno() });
      this.turno.actual.set(r as any);
      this.toast.ok('Turno de caja abierto');
    } catch (e) {
      this.toast.error(errorMsg(e));
    } finally {
      this.abriendoTurno.set(false);
    }
  }

  seleccionarProducto(p: Producto) {
    if (p.tipo_venta === 'peso_gramos' || p.tipo_venta === 'valor_libre') {
      this.productoPeso.set(p);
      this.modoPeso.set('pesos');
      this.pesoEntrada.set(0);
      return;
    }
    const key = `p-${p.id}`;
    this.carrito.update((items) => {
      const idx = items.findIndex((i) => i.key === key);
      if (idx >= 0) {
        const copia = [...items];
        const cant = copia[idx].cantidad + 1;
        copia[idx] = { ...copia[idx], cantidad: cant, subtotal: Math.round(cant * p.precio_venta) };
        return copia;
      }
      return [...items, {
        key, producto_id: p.id, nombre: p.nombre, tipo_venta: 'unidad',
        cantidad: 1, precio_unitario: p.precio_venta, subtotal: p.precio_venta, stock: p.stock_actual,
      }];
    });
  }

  cambiarModoPeso(m: 'pesos' | 'gramos') {
    this.modoPeso.set(m);
    this.pesoEntrada.set(0);
  }

  confirmarPeso() {
    const p = this.productoPeso();
    const calc = this.pesoCalculado();
    if (!p || calc.subtotal <= 0) return;
    const key = `w-${p.id}-${Date.now()}`;
    this.carrito.update((items) => [...items, {
      key, producto_id: p.id, nombre: p.nombre, tipo_venta: p.tipo_venta,
      cantidad: calc.cantidad, precio_unitario: p.precio_venta, subtotal: calc.subtotal,
      monto: this.modoPeso() === 'pesos' ? calc.subtotal : undefined,
    }]);
    this.productoPeso.set(null);
  }

  abrirVarios() {
    this.variosDesc.set('');
    this.variosMonto.set(0);
    this.modalVarios.set(true);
  }

  confirmarVarios() {
    const monto = this.variosMonto();
    if (monto <= 0) return;
    const nombre = this.variosDesc().trim() || 'Varios';
    this.carrito.update((items) => [...items, {
      key: `v-${Date.now()}`, producto_id: null, nombre, tipo_venta: 'varios',
      cantidad: 1, precio_unitario: monto, subtotal: monto, monto,
    }]);
    this.modalVarios.set(false);
  }

  cambiarCantidad(key: string, delta: number) {
    this.carrito.update((items) =>
      items.flatMap((it) => {
        if (it.key !== key) return [it];
        const nueva = it.cantidad + delta;
        if (nueva <= 0) return [];
        return [{ ...it, cantidad: nueva, subtotal: Math.round(nueva * it.precio_unitario) }];
      })
    );
  }

  quitarItem(key: string) {
    this.carrito.update((items) => items.filter((i) => i.key !== key));
  }

  vaciarCarrito() {
    this.carrito.set([]);
    this.descuento.set(0);
  }

  abrirCobro() {
    this.metodoPago.set('efectivo');
    this.montoRecibido.set(0);
    this.clienteSeleccionadoId.set(null);
    this.busqCliente.set('');
    this.alertaCupo.set(null);
    this.forzarCupo.set(false);
    this.pagosMixto.set({ efectivo: 0, nequi: 0, daviplata: 0, transferencia: 0, tarjeta: 0, fiado: 0 });
    this.modalCobro.set(true);
  }

  seleccionarMetodo(m: MetodoPago) {
    this.metodoPago.set(m);
    this.alertaCupo.set(null);
    this.forzarCupo.set(false);
  }

  actualizarMixto(m: MetodoParcial, valor: number) {
    this.pagosMixto.update((p) => ({ ...p, [m]: Math.max(0, Math.round(valor)) }));
    this.alertaCupo.set(null);
  }

  completarMixto(m: MetodoParcial) {
    const actual = this.pagosMixto()[m] || 0;
    const resto = Math.max(0, this.faltanteMixto() + actual);
    this.actualizarMixto(m, resto);
  }

  async confirmarVenta() {
    if (!this.puedeConfirmarCobro() || this.cobrando()) return;
    this.cobrando.set(true);
    this.alertaCupo.set(null);
    try {
      const m = this.metodoPago();
      const pagos: Pago[] | undefined = m === 'mixto'
        ? METODOS_MIXTOS.map((k) => ({ metodo: k, monto: this.pagosMixto()[k] || 0 })).filter((x) => x.monto > 0)
        : undefined;

      const body = {
        items: this.carrito().map((it) => ({
          producto_id: it.producto_id,
          nombre: it.nombre,
          cantidad: it.cantidad,
          monto: it.monto,
        })),
        descuento: this.descuento(),
        metodo_pago: m,
        pagos,
        monto_recibido: m === 'efectivo' ? this.montoRecibido() : this.total(),
        cliente_fiado_id: this.requiereCliente() ? this.clienteSeleccionadoId() : null,
        forzar_cupo: this.forzarCupo(),
      };

      const venta = await this.api.post<Venta>('/ventas', body);
      this.modalCobro.set(false);
      this.vaciarCarrito();
      this.ultimaVenta.set(venta);
      this.toast.ok(`Venta ${venta.numero_ticket} registrada`);

      // Refrescar stock, clientes y turno
      this.cargarDatos();
      this.turno.refrescar();

      // Impresión y cajón automáticos según configuración
      const c = this.cfg.config();
      const llevaEfectivo = m === 'efectivo' || (m === 'mixto' && (this.pagosMixto().efectivo || 0) > 0);
      const abrirCajon = !!(c.abrir_cajon_automatico && llevaEfectivo);
      if (c.imprimir_automatico) {
        this.print.imprimirVenta(venta, { abrirCajon });
      } else if (abrirCajon) {
        this.print.abrirCajon(true);
      }
    } catch (e: any) {
      if (e?.error?.codigo === 'CUPO_EXCEDIDO') {
        this.alertaCupo.set({ mensaje: errorMsg(e) });
      } else {
        this.toast.error(errorMsg(e));
      }
    } finally {
      this.cobrando.set(false);
    }
  }

  reimprimirUltima() {
    const v = this.ultimaVenta();
    if (v) this.print.imprimirVenta(v);
  }

  agregarDigitos(actual: number, d: string): number {
    const str = (actual === 0 ? '' : String(actual)) + d;
    return Math.min(99999999, Number(str) || 0);
  }

  txtStock(p: Producto): string {
    return stockTexto(p.stock_actual, p.tipo_venta, this.cfg.config());
  }

  txtCant(it: ItemCarrito): string {
    return cantidadTexto(it.cantidad, it.tipo_venta, this.cfg.config());
  }
}
