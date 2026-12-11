import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService, ConfigService, errorMsg, ToastService } from '../../core/services';
import { Categoria, Producto, TipoVenta } from '../../core/models';
import { CopPipe, FechaPipe, NOMBRE_TIPO_VENTA, normalizar, NumPipe, stockTexto, unidadPeso } from '../../core/format';
import { ModalComponent } from '../../shared/modal.component';

const COLORES = ['#dc2626', '#d97706', '#ca8a04', '#059669', '#0284c7', '#2563eb', '#7c3aed', '#db2777', '#475569'];

@Component({
  selector: 'app-inventario-page',
  imports: [FormsModule, CopPipe, FechaPipe, NumPipe, ModalComponent],
  template: `
    <div class="flex-1 min-h-0 flex flex-col p-3 gap-3 overflow-hidden">
      <!-- Barra de filtros y acciones -->
      <div class="card p-3 flex flex-wrap items-center gap-2 shrink-0">
        <div class="flex gap-1.5 flex-wrap">
          <button type="button" class="btn" [class]="vista() === 'todos' ? 'btn-primary' : 'btn-light'" (click)="vista.set('todos')">
            📦 Todos ({{ productos().length }})
          </button>
          <button type="button" class="btn" [class]="vista() === 'stock' ? 'btn-danger' : 'btn-light'" (click)="vista.set('stock')">
            🔴 Stock bajo ({{ contadores().stockBajo }})
          </button>
          <button type="button" class="btn" [class]="vista() === 'vencer' ? 'btn-warn' : 'btn-light'" (click)="vista.set('vencer')">
            🟡 Por vencer ({{ contadores().porVencer }})
          </button>
          @if (auth.esAdmin()) {
            <button type="button" class="btn" [class]="vista() === 'categorias' ? 'btn-dark' : 'btn-light'" (click)="vista.set('categorias')">
              🏷️ Categorías ({{ categorias().length }})
            </button>
          }
        </div>

        @if (vista() !== 'categorias') {
          <input
            type="text"
            class="input flex-1 min-w-[200px]"
            placeholder="Buscar por nombre o código..."
            [ngModel]="busqueda()"
            (ngModelChange)="busqueda.set($event)"
          />
        }

        @if (auth.esAdmin()) {
          <div class="flex gap-2 ml-auto flex-wrap">
            @if (vista() !== 'categorias') {
              <button type="button" class="btn btn-light text-sm" (click)="abrirImportar()">⬆️ Importar CSV</button>
              <button type="button" class="btn btn-light text-sm" (click)="exportarCsv()">⬇️ Exportar CSV</button>
              <button type="button" class="btn btn-success font-extrabold" (click)="abrirNuevoProducto()">+ Nuevo producto</button>
            } @else {
              <button type="button" class="btn btn-success font-extrabold" (click)="abrirCategoria(null)">+ Nueva categoría</button>
            }
          </div>
        }
      </div>

      <!-- Vista de Categorías -->
      @if (vista() === 'categorias') {
        <div class="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 content-start">
          @for (c of categorias(); track c.id) {
            <div class="card p-4 flex items-center justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <span class="h-10 w-10 rounded-xl shrink-0" [style.backgroundColor]="c.color"></span>
                <div class="min-w-0">
                  <div class="font-extrabold text-lg truncate">{{ c.nombre }}</div>
                  <div class="text-sm text-slate-500">{{ c.num_productos || 0 }} producto(s)</div>
                </div>
              </div>
              <div class="flex gap-1.5 shrink-0">
                <button type="button" class="btn btn-light px-3" (click)="abrirCategoria(c)">Editar</button>
                <button type="button" class="btn btn-danger px-3" (click)="eliminarCategoria(c)">✕</button>
              </div>
            </div>
          }
        </div>
      } @else {
        <!-- Tabla de productos -->
        <div class="flex-1 min-h-0 card overflow-auto">
          <table class="tabla">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Categoría</th>
                <th class="text-right">Costo</th>
                <th class="text-right">Venta</th>
                <th class="text-center">Stock</th>
                <th class="text-center">Vencimiento</th>
                @if (auth.esAdmin()) { <th class="text-center">Acceso rápido</th> }
                <th class="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @for (p of productosFiltrados(); track p.id) {
                <tr [class.bg-red-50]="p.stock_actual <= p.stock_minimo">
                  <td>
                    <div class="font-bold text-slate-900">{{ p.nombre }}</div>
                    <div class="text-xs text-slate-500">
                      {{ p.codigo_barras || 'Sin código' }} · {{ nombreTipo[p.tipo_venta] }}
                      @if (p.unidades_por_empaque > 1) { · Empaque x{{ p.unidades_por_empaque }} }
                    </div>
                  </td>
                  <td>
                    @if (p.categoria_nombre) {
                      <span class="badge text-white" [style.backgroundColor]="p.categoria_color || '#64748b'">
                        {{ p.categoria_nombre }}
                      </span>
                    } @else {
                      <span class="text-slate-400 text-sm">—</span>
                    }
                  </td>
                  <td class="text-right font-semibold text-slate-600">{{ p.precio_costo | cop }}</td>
                  <td class="text-right font-black text-blue-800">
                    {{ p.precio_venta | cop }}
                    @if (p.tipo_venta === 'peso_gramos') { <span class="text-xs font-normal">/{{ unidad() }}</span> }
                  </td>
                  <td class="text-center">
                    <span
                      class="badge"
                      [class]="p.stock_actual <= 0 ? 'bg-red-600 text-white' : p.stock_actual <= p.stock_minimo ? 'bg-red-100 text-red-800 border border-red-300' : 'bg-emerald-100 text-emerald-800'"
                    >
                      {{ txtStock(p) }}
                    </span>
                    <div class="text-xs text-slate-400">Mín: {{ p.stock_minimo | num }}</div>
                  </td>
                  <td class="text-center">
                    @if (p.fecha_vencimiento) {
                      <span
                        class="badge"
                        [class]="(p.dias_para_vencer ?? 99) < 0 ? 'bg-red-600 text-white' : (p.dias_para_vencer ?? 99) <= 7 ? 'bg-amber-300 text-amber-950' : 'bg-slate-100 text-slate-700'"
                      >
                        {{ p.fecha_vencimiento | fechaCo:false }}
                      </span>
                      @if ((p.dias_para_vencer ?? 99) <= 7) {
                        <div class="text-xs font-bold" [class]="(p.dias_para_vencer ?? 0) < 0 ? 'text-red-700' : 'text-amber-800'">
                          {{ (p.dias_para_vencer ?? 0) < 0 ? 'Vencido' : (p.dias_para_vencer === 0 ? 'Vence hoy' : 'En ' + p.dias_para_vencer + ' días') }}
                        </div>
                      }
                    } @else {
                      <span class="text-slate-300">—</span>
                    }
                  </td>
                  @if (auth.esAdmin()) {
                    <td class="text-center">
                      <button
                        type="button"
                        class="switch"
                        [class]="p.es_acceso_rapido ? 'bg-amber-400' : 'bg-slate-300'"
                        (click)="toggleRapido(p)"
                        [title]="p.es_acceso_rapido ? 'Quitar de accesos rápidos' : 'Fijar en accesos rápidos'"
                      >
                        <span class="switch-dot" [class]="p.es_acceso_rapido ? 'translate-x-7' : 'translate-x-1'"></span>
                      </button>
                    </td>
                  }
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex gap-1.5">
                      <button type="button" class="btn btn-success min-h-10 px-3 text-sm" (click)="abrirEntrada(p)">
                        + Entrada
                      </button>
                      @if (auth.esAdmin()) {
                        <button type="button" class="btn btn-light min-h-10 px-3 text-sm" (click)="abrirAjuste(p)">Ajuste</button>
                        <button type="button" class="btn btn-primary min-h-10 px-3 text-sm" (click)="abrirEditarProducto(p)">Editar</button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>

    <!-- MODAL: Crear / Editar Producto -->
    @if (modalProd()) {
      <app-modal [titulo]="formProd.id ? 'Editar producto' : 'Nuevo producto'" ancho="max-w-2xl" (cerrar)="modalProd.set(false)">
        <form class="grid grid-cols-1 sm:grid-cols-2 gap-3" (ngSubmit)="guardarProducto()">
          <div class="sm:col-span-2">
            <label class="label">Nombre del producto *</label>
            <input type="text" class="input" required [(ngModel)]="formProd.nombre" name="nombre" />
          </div>
          <div>
            <label class="label">Categoría</label>
            <select class="input" [(ngModel)]="formProd.categoria_id" name="cat">
              <option [ngValue]="null">Sin categoría</option>
              @for (c of categorias(); track c.id) {
                <option [ngValue]="c.id">{{ c.nombre }}</option>
              }
            </select>
          </div>
          <div>
            <label class="label">Tipo de venta</label>
            <select class="input" [(ngModel)]="formProd.tipo_venta" name="tipo">
              <option value="unidad">Por unidad (normal)</option>
              <option value="peso_gramos">Por peso ({{ unidad() }} / gramos / pesos)</option>
              <option value="valor_libre">Por valor libre ($ directo)</option>
            </select>
          </div>
          <div>
            <label class="label">Unidades por empaque (paca / cubeta)</label>
            <input type="number" min="1" class="input" [(ngModel)]="formProd.unidades_por_empaque" name="emp" />
          </div>
          <div>
            <label class="label">Fecha de vencimiento (opcional)</label>
            <input type="date" class="input" [(ngModel)]="formProd.fecha_vencimiento" name="venc" />
          </div>
          <div>
            <label class="label">Precio de costo ($ COP)</label>
            <input type="number" min="0" class="input" [(ngModel)]="formProd.precio_costo" name="costo" />
          </div>
          <div>
            <label class="label">Precio de venta ($ COP{{ formProd.tipo_venta === 'peso_gramos' ? ' por ' + unidad() : '' }})</label>
            <input type="number" min="0" class="input" [(ngModel)]="formProd.precio_venta" name="venta" />
          </div>
          @if (!formProd.id) {
            <div>
              <label class="label">Stock inicial</label>
              <input type="number" step="0.01" min="0" class="input" [(ngModel)]="formProd.stock_actual" name="stock" />
            </div>
          }
          <div>
            <label class="label">Stock mínimo (alerta)</label>
            <input type="number" step="0.01" min="0" class="input" [(ngModel)]="formProd.stock_minimo" name="min" />
          </div>
          <div class="sm:col-span-2 flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <div>
              <div class="font-bold text-slate-900">⭐ Mostrar en Accesos Rápidos de Caja</div>
              <div class="text-xs text-slate-600">Ideal para pan, huevos, arepas, bolsas o productos sin código de barras.</div>
            </div>
            <button
              type="button"
              class="switch"
              [class]="formProd.es_acceso_rapido ? 'bg-amber-400' : 'bg-slate-300'"
              (click)="formProd.es_acceso_rapido = !formProd.es_acceso_rapido"
            >
              <span class="switch-dot" [class]="formProd.es_acceso_rapido ? 'translate-x-7' : 'translate-x-1'"></span>
            </button>
          </div>
          <div class="sm:col-span-2 bg-blue-50 border-2 border-blue-200 rounded-xl p-3">
            <label class="label text-blue-900">📷 Código de barras (opcional — escanee al final para guardar automáticamente)</label>
            <input type="text" class="input font-mono" placeholder="Toque aquí y escanee con el lector USB, o déjelo vacío" [(ngModel)]="formProd.codigo_barras" name="codigo" />
          </div>

          <div class="sm:col-span-2 flex justify-between gap-2 pt-2">
            @if (formProd.id) {
              <button type="button" class="btn btn-danger" (click)="desactivarProducto()">Eliminar producto</button>
            } @else { <span></span> }
            <div class="flex gap-2">
              <button type="button" class="btn btn-light" (click)="modalProd.set(false)">Cancelar</button>
              <button type="submit" class="btn btn-success font-extrabold">Guardar producto</button>
            </div>
          </div>
        </form>
      </app-modal>
    }

    <!-- MODAL: Entrada de mercancía inteligente (paca/cubeta o unidades) -->
    @if (prodEntrada(); as p) {
      <app-modal [titulo]="'Entrada de mercancía: ' + p.nombre" ancho="max-w-lg" (cerrar)="prodEntrada.set(null)">
        <div class="flex flex-col gap-3">
          <div class="rounded-xl bg-slate-100 p-3 flex justify-between text-sm font-semibold">
            <span>Stock actual: <b>{{ txtStock(p) }}</b></span>
            <span>Costo actual: <b>{{ p.precio_costo | cop }}</b></span>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn"
              [class]="entradaModo() === 'empaques' ? 'btn-sel' : 'btn-light'"
              (click)="entradaModo.set('empaques')"
            >
              📦 Por paca / cubeta (x{{ p.unidades_por_empaque }})
            </button>
            <button
              type="button"
              class="btn"
              [class]="entradaModo() === 'unidades' ? 'btn-sel' : 'btn-light'"
              (click)="entradaModo.set('unidades')"
            >
              🔢 Unidades sueltas
            </button>
          </div>

          <div>
            <label class="label">
              {{ entradaModo() === 'empaques' ? 'Cantidad de empaques / pacas / cubetas' : 'Cantidad de unidades' }}
            </label>
            <input type="number" step="any" min="0.01" class="input text-2xl font-black text-center" [ngModel]="entradaCant()" (ngModelChange)="entradaCant.set(+$event || 0)" />
          </div>

          <div class="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-3 text-center">
            <div class="text-sm font-bold text-emerald-800">
              @if (entradaModo() === 'empaques') {
                {{ entradaCant() }} empaque(s) × {{ p.unidades_por_empaque }} =
              }
              <span class="text-2xl font-black">+{{ unidadesEntrada() | num }}</span>
            </div>
            <div class="text-xs text-emerald-700 mt-0.5">
              Nuevo stock quedará en: <b>{{ p.stock_actual + unidadesEntrada() | num }}</b>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="label">Nuevo costo unitario (opcional)</label>
              <input type="number" min="0" class="input" [placeholder]="'' + p.precio_costo" [(ngModel)]="entradaCosto" />
            </div>
            <div>
              <label class="label">Nuevo precio venta (opcional)</label>
              <input type="number" min="0" class="input" [placeholder]="'' + p.precio_venta" [(ngModel)]="entradaPrecio" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="label">Proveedor (opcional)</label>
              <input type="text" class="input" placeholder="Ej: Avícola, Postobón" [(ngModel)]="entradaProveedor" />
            </div>
            <div>
              <label class="label">Nueva fecha vencimiento</label>
              <input type="date" class="input" [(ngModel)]="entradaVenc" />
            </div>
          </div>

          <button type="button" class="btn btn-success min-h-14 text-lg font-black w-full" [disabled]="unidadesEntrada() <= 0" (click)="confirmarEntrada()">
            ✓ Registrar entrada en inventario y Kardex
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Ajuste manual de inventario -->
    @if (prodAjuste(); as p) {
      <app-modal [titulo]="'Ajuste manual: ' + p.nombre" ancho="max-w-md" (cerrar)="prodAjuste.set(null)">
        <div class="flex flex-col gap-3">
          <div class="rounded-xl bg-slate-100 p-3 text-sm font-semibold">
            Stock actual registrado: <b class="text-lg">{{ txtStock(p) }}</b>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <button type="button" class="btn text-sm px-2" [class]="ajusteModo === 'conteo' ? 'btn-sel' : 'btn-light'" (click)="ajusteModo = 'conteo'">Conteo físico</button>
            <button type="button" class="btn text-sm px-2" [class]="ajusteModo === 'positivo' ? 'btn-sel' : 'btn-light'" (click)="ajusteModo = 'positivo'">+ Sumar</button>
            <button type="button" class="btn text-sm px-2" [class]="ajusteModo === 'negativo' ? 'btn-sel' : 'btn-light'" (click)="ajusteModo = 'negativo'">− Restar</button>
          </div>
          <div>
            <label class="label">{{ ajusteModo === 'conteo' ? 'Stock real contado' : 'Cantidad a ajustar' }}</label>
            <input type="number" step="any" min="0" class="input text-2xl font-black text-center" [(ngModel)]="ajusteValor" />
          </div>
          <div>
            <label class="label">Motivo obligatorio *</label>
            <input type="text" class="input" placeholder="Ej: Conteo físico, merma, producto roto..." [(ngModel)]="ajusteMotivo" />
          </div>
          <button type="button" class="btn btn-primary min-h-14 font-black w-full" [disabled]="!ajusteMotivo.trim()" (click)="confirmarAjuste()">
            Aplicar ajuste y guardar en Kardex
          </button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Categoría -->
    @if (modalCat()) {
      <app-modal [titulo]="formCat.id ? 'Editar categoría' : 'Nueva categoría'" ancho="max-w-md" (cerrar)="modalCat.set(false)">
        <div class="flex flex-col gap-3">
          <div>
            <label class="label">Nombre *</label>
            <input type="text" class="input" [(ngModel)]="formCat.nombre" />
          </div>
          <div>
            <label class="label">Color</label>
            <div class="flex gap-2 flex-wrap">
              @for (col of colores; track col) {
                <button
                  type="button"
                  class="h-11 w-11 rounded-xl border-4 transition"
                  [style.backgroundColor]="col"
                  [class.border-slate-900]="formCat.color === col"
                  [class.border-transparent]="formCat.color !== col"
                  (click)="formCat.color = col"
                ></button>
              }
            </div>
          </div>
          <button type="button" class="btn btn-success font-black w-full" (click)="guardarCategoria()">Guardar categoría</button>
        </div>
      </app-modal>
    }

    <!-- MODAL: Importar CSV -->
    @if (modalCsv()) {
      <app-modal titulo="Importar productos desde CSV" ancho="max-w-xl" (cerrar)="modalCsv.set(false)">
        <div class="flex flex-col gap-3">
          <p class="text-sm text-slate-600">
            Suba un archivo CSV (puede exportar primero el listado actual como plantilla). Separador <code>;</code> o <code>,</code>.
          </p>
          <input type="file" accept=".csv,text/csv" class="input pt-2.5" (change)="leerArchivoCsv($event)" />
          <textarea rows="6" class="input font-mono text-xs py-2" placeholder="O pegue aquí el contenido CSV..." [(ngModel)]="textoCsv"></textarea>
          <button type="button" class="btn btn-primary font-black w-full" [disabled]="!textoCsv.trim()" (click)="confirmarImportarCsv()">
            Importar productos
          </button>
        </div>
      </app-modal>
    }
  `,
})
export class InventarioPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  auth = inject(AuthService);
  cfg = inject(ConfigService);

  colores = COLORES;
  nombreTipo = NOMBRE_TIPO_VENTA;
  unidad = computed(() => unidadPeso(this.cfg.config()));

  productos = signal<Producto[]>([]);
  categorias = signal<Categoria[]>([]);
  vista = signal<'todos' | 'stock' | 'vencer' | 'categorias'>('todos');
  busqueda = signal('');

  // Producto modal
  modalProd = signal(false);
  formProd: any = {};

  // Entrada modal
  prodEntrada = signal<Producto | null>(null);
  entradaModo = signal<'empaques' | 'unidades'>('empaques');
  entradaCant = signal(1);
  entradaCosto: number | null = null;
  entradaPrecio: number | null = null;
  entradaProveedor = '';
  entradaVenc = '';

  // Ajuste modal
  prodAjuste = signal<Producto | null>(null);
  ajusteModo: 'conteo' | 'positivo' | 'negativo' = 'conteo';
  ajusteValor = 0;
  ajusteMotivo = '';

  // Categoría modal
  modalCat = signal(false);
  formCat = { id: 0, nombre: '', color: '#2563eb' };

  // CSV modal
  modalCsv = signal(false);
  textoCsv = '';

  contadores = computed(() => {
    const lista = this.productos();
    return {
      stockBajo: lista.filter((p) => p.stock_actual <= p.stock_minimo).length,
      porVencer: lista.filter((p) => p.fecha_vencimiento && (p.dias_para_vencer ?? 99) <= 7).length,
    };
  });

  productosFiltrados = computed(() => {
    const q = normalizar(this.busqueda().trim());
    const v = this.vista();
    return this.productos().filter((p) => {
      if (v === 'stock' && p.stock_actual > p.stock_minimo) return false;
      if (v === 'vencer' && !(p.fecha_vencimiento && (p.dias_para_vencer ?? 99) <= 7)) return false;
      if (!q) return true;
      return normalizar(p.nombre).includes(q) || (p.codigo_barras || '').toLowerCase().includes(q);
    });
  });

  unidadesEntrada = computed(() => {
    const p = this.prodEntrada();
    if (!p) return 0;
    return this.entradaModo() === 'empaques' ? this.entradaCant() * p.unidades_por_empaque : this.entradaCant();
  });

  ngOnInit() {
    this.cargar();
  }

  async cargar() {
    try {
      const [prods, cats] = await Promise.all([
        this.api.get<Producto[]>('/productos'),
        this.api.get<Categoria[]>('/categorias'),
      ]);
      this.productos.set(prods);
      this.categorias.set(cats);
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  txtStock(p: Producto): string {
    return stockTexto(p.stock_actual, p.tipo_venta, this.cfg.config());
  }

  abrirNuevoProducto() {
    this.formProd = {
      id: 0, nombre: '', codigo_barras: '', categoria_id: this.categorias()[0]?.id ?? null,
      tipo_venta: 'unidad' as TipoVenta, precio_costo: 0, precio_venta: 0, stock_actual: 0,
      stock_minimo: 5, unidades_por_empaque: 1, es_acceso_rapido: false, fecha_vencimiento: '',
    };
    this.modalProd.set(true);
  }

  abrirEditarProducto(p: Producto) {
    this.formProd = { ...p, es_acceso_rapido: !!p.es_acceso_rapido, fecha_vencimiento: p.fecha_vencimiento || '' };
    this.modalProd.set(true);
  }

  async guardarProducto() {
    try {
      const payload = { ...this.formProd, es_acceso_rapido: this.formProd.es_acceso_rapido ? 1 : 0 };
      if (this.formProd.id) {
        await this.api.put(`/productos/${this.formProd.id}`, payload);
        this.toast.ok('Producto actualizado');
      } else {
        await this.api.post('/productos', payload);
        this.toast.ok('Producto creado');
      }
      this.modalProd.set(false);
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async desactivarProducto() {
    if (!this.formProd.id) return;
    try {
      await this.api.delete(`/productos/${this.formProd.id}`);
      this.modalProd.set(false);
      this.toast.ok('Producto eliminado y código liberado');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async toggleRapido(p: Producto) {
    try {
      const actualizado = await this.api.patch<Producto>(`/productos/${p.id}/acceso-rapido`, {
        es_acceso_rapido: p.es_acceso_rapido ? 0 : 1,
      });
      this.productos.update((lista) => lista.map((x) => (x.id === p.id ? actualizado : x)));
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirEntrada(p: Producto) {
    this.prodEntrada.set(p);
    this.entradaModo.set(p.unidades_por_empaque > 1 ? 'empaques' : 'unidades');
    this.entradaCant.set(1);
    this.entradaCosto = null;
    this.entradaPrecio = null;
    this.entradaProveedor = '';
    this.entradaVenc = '';
  }

  async confirmarEntrada() {
    const p = this.prodEntrada();
    if (!p) return;
    try {
      const r = await this.api.post<{ unidades_ingresadas: number }>('/inventario/entrada', {
        producto_id: p.id,
        modo: this.entradaModo(),
        cantidad: this.entradaCant(),
        nuevo_costo_unitario: this.entradaCosto || undefined,
        nuevo_precio_venta: this.entradaPrecio || undefined,
        proveedor: this.entradaProveedor,
        fecha_vencimiento: this.entradaVenc || undefined,
      });
      this.toast.ok(`Entrada registrada: +${r.unidades_ingresadas} a ${p.nombre}`);
      this.prodEntrada.set(null);
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirAjuste(p: Producto) {
    this.prodAjuste.set(p);
    this.ajusteModo = 'conteo';
    this.ajusteValor = p.stock_actual;
    this.ajusteMotivo = '';
  }

  async confirmarAjuste() {
    const p = this.prodAjuste();
    if (!p) return;
    try {
      const body = this.ajusteModo === 'conteo'
        ? { producto_id: p.id, modo: 'conteo', stock_nuevo: this.ajusteValor, motivo: this.ajusteMotivo }
        : { producto_id: p.id, modo: 'delta', tipo: this.ajusteModo, cantidad: this.ajusteValor, motivo: this.ajusteMotivo };
      await this.api.post('/inventario/ajuste', body);
      this.toast.ok('Ajuste aplicado');
      this.prodAjuste.set(null);
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  abrirCategoria(c: Categoria | null) {
    this.formCat = c ? { id: c.id, nombre: c.nombre, color: c.color } : { id: 0, nombre: '', color: '#2563eb' };
    this.modalCat.set(true);
  }

  async guardarCategoria() {
    try {
      if (this.formCat.id) await this.api.put(`/categorias/${this.formCat.id}`, this.formCat);
      else await this.api.post('/categorias', this.formCat);
      this.modalCat.set(false);
      this.toast.ok('Categoría guardada');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  async eliminarCategoria(c: Categoria) {
    try {
      await this.api.delete(`/categorias/${c.id}`);
      this.toast.ok('Categoría eliminada');
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }

  exportarCsv() {
    this.api.descargar('/productos/exportar/csv', 'productos-tienda.csv').catch((e) => this.toast.error(errorMsg(e)));
  }

  abrirImportar() {
    this.textoCsv = '';
    this.modalCsv.set(true);
  }

  leerArchivoCsv(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    file.text().then((t) => (this.textoCsv = t));
  }

  async confirmarImportarCsv() {
    try {
      const r = await this.api.post<{ creados: number; actualizados: number; errores: { fila: number; error: string }[] }>(
        '/productos/importar/csv',
        { csv: this.textoCsv }
      );
      this.toast.ok(`CSV: ${r.creados} creados, ${r.actualizados} actualizados${r.errores.length ? ` (${r.errores.length} con error)` : ''}`);
      this.modalCsv.set(false);
      this.cargar();
    } catch (e) {
      this.toast.error(errorMsg(e));
    }
  }
}
