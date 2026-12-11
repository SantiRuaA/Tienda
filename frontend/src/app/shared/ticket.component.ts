import { Component, inject } from '@angular/core';
import { ConfigService } from '../core/services';
import { PrintService } from '../core/print.service';
import { CopPipe, FechaPipe, MetodoPipe, unidadPeso } from '../core/format';
import { DetalleVenta } from '../core/models';

@Component({
  selector: 'app-ticket',
  imports: [CopPipe, FechaPipe, MetodoPipe],
  template: `
    <div id="zona-ticket">
      @if (print.trabajo(); as t) {
        <div
          class="bg-white text-black font-mono leading-tight"
          [style.width]="cfg.config().ancho_papel === '58mm' ? '48mm' : '72mm'"
          [style.fontSize]="cfg.config().ancho_papel === '58mm' ? '11px' : '12px'"
          style="margin: 0; padding: 1mm 1mm 6mm 0; color: #000;"
        >
          <!-- Encabezado común -->
          <div style="text-align:center; margin-bottom: 4px;">
            <div style="font-size: 15px; font-weight: 900;">{{ cfg.config().nombre || 'Mi Tienda' }}</div>
            @if (cfg.config().nit) { <div>NIT: {{ cfg.config().nit }}</div> }
            @if (cfg.config().direccion) { <div>{{ cfg.config().direccion }}</div> }
            @if (cfg.config().telefono) { <div>Tel: {{ cfg.config().telefono }}</div> }
          </div>

          <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>

          @if (t.tipo === 'venta') {
            <div style="display:flex; justify-content:space-between;">
              <span>Ticket:</span><b>{{ t.venta.numero_ticket }}</b>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>Fecha:</span><span>{{ t.venta.fecha | fechaCo }}</span>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>Atendió:</span><span>{{ t.venta.usuario_nombre }}</span>
            </div>
            @if (t.venta.cliente_nombre) {
              <div style="display:flex; justify-content:space-between;">
                <span>Cliente:</span><span>{{ t.venta.cliente_nombre }}</span>
              </div>
            }
            @if (t.venta.estado === 'anulada') {
              <div style="text-align:center; font-weight:900; margin:4px 0; border:1px solid #000; padding:2px;">
                *** VENTA ANULADA ***
              </div>
            }

            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>

            @for (d of t.venta.detalles || []; track d.id) {
              <div style="margin-bottom: 3px;">
                <div style="font-weight: 700;">{{ d.nombre_producto_snapshot }}</div>
                <div style="display:flex; justify-content:space-between;">
                  <span>{{ cantItem(d) }} x {{ d.precio_unitario | cop }}</span>
                  <b>{{ d.subtotal | cop }}</b>
                </div>
                @if ((d.cantidad_devuelta || 0) > 0) {
                  <div style="font-size: 10px;">(Devuelto: {{ cantItem({ ...d, cantidad: d.cantidad_devuelta || 0 }) }})</div>
                }
              </div>
            }

            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>

            <div style="display:flex; justify-content:space-between;">
              <span>Subtotal</span><span>{{ t.venta.subtotal | cop }}</span>
            </div>
            @if (t.venta.descuento > 0) {
              <div style="display:flex; justify-content:space-between;">
                <span>Descuento</span><span>-{{ t.venta.descuento | cop }}</span>
              </div>
            }
            <div style="display:flex; justify-content:space-between; font-size: 15px; font-weight: 900; margin-top: 2px;">
              <span>TOTAL</span><span>{{ t.venta.total | cop }}</span>
            </div>
            @if ((t.venta.total_devuelto || 0) > 0 || (t.venta.total_cambios || 0) > 0) {
              @if ((t.venta.total_devuelto || 0) > 0) {
                <div style="display:flex; justify-content:space-between; margin-top: 2px;">
                  <span>Devoluciones</span><span>-{{ t.venta.total_devuelto | cop }}</span>
                </div>
              }
              @if ((t.venta.total_cambios || 0) > 0) {
                <div style="display:flex; justify-content:space-between;">
                  <span>Cambios (nuevos)</span><span>+{{ t.venta.total_cambios | cop }}</span>
                </div>
              }
              <div style="display:flex; justify-content:space-between; font-weight: 900;">
                <span>TOTAL NETO</span><span>{{ (t.venta.total_neto ?? (t.venta.total - (t.venta.total_devuelto || 0) + (t.venta.total_cambios || 0))) | cop }}</span>
              </div>
            }

            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>

            @for (pg of t.venta.pagos || []; track pg.metodo) {
              <div style="display:flex; justify-content:space-between;">
                <span>{{ pg.metodo | metodo }}</span><span>{{ pg.monto | cop }}</span>
              </div>
            }
            @if (t.venta.metodo_pago === 'efectivo') {
              <div style="display:flex; justify-content:space-between;">
                <span>Recibido</span><span>{{ t.venta.monto_recibido | cop }}</span>
              </div>
              <div style="display:flex; justify-content:space-between; font-weight: 900;">
                <span>Cambio</span><span>{{ t.venta.cambio | cop }}</span>
              </div>
            }

            <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
            <div style="text-align:center;">
              @if (cfg.config().mensaje_pie_ticket) {
                <div style="font-weight:700;">{{ cfg.config().mensaje_pie_ticket }}</div>
              }
              <div style="font-size:10px; margin-top:2px;">Documento no válido como factura</div>
            </div>
          }

          @if (t.tipo === 'cierre') {
            <div style="text-align:center; font-weight:900; margin-bottom:4px;">CIERRE DE TURNO #{{ t.resumen.turno.id }}</div>
            <div>Cajero: {{ t.resumen.turno.usuario_nombre }}</div>
            <div>Apertura: {{ t.resumen.turno.fecha_apertura | fechaCo }}</div>
            @if (t.resumen.turno.fecha_cierre) {
              <div>Cierre: {{ t.resumen.turno.fecha_cierre | fechaCo }}</div>
            }
            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>
            <div style="display:flex; justify-content:space-between;"><span>Base inicial</span><span>{{ t.resumen.totales.monto_base | cop }}</span></div>
            <div style="display:flex; justify-content:space-between;"><span>Ventas efectivo</span><span>+{{ t.resumen.totales.ventas_efectivo | cop }}</span></div>
            <div style="display:flex; justify-content:space-between;"><span>Abonos efectivo</span><span>+{{ t.resumen.totales.total_abonos_efectivo | cop }}</span></div>
            <div style="display:flex; justify-content:space-between;"><span>Egresos</span><span>-{{ t.resumen.totales.total_egresos | cop }}</span></div>
            @if ((t.resumen.totales.total_excedentes_efectivo || 0) > 0) {
              <div style="display:flex; justify-content:space-between;"><span>Excedentes cambios</span><span>+{{ t.resumen.totales.total_excedentes_efectivo | cop }}</span></div>
            }
            @if ((t.resumen.totales.total_devoluciones_efectivo || 0) > 0) {
              <div style="display:flex; justify-content:space-between;"><span>Devoluciones efec.</span><span>-{{ t.resumen.totales.total_devoluciones_efectivo | cop }}</span></div>
            }
            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>
            <div style="display:flex; justify-content:space-between; font-weight:900;">
              <span>Efectivo esperado</span><span>{{ t.resumen.totales.total_efectivo_esperado | cop }}</span>
            </div>
            @if (t.resumen.turno.efectivo_contado !== null) {
              <div style="display:flex; justify-content:space-between; font-weight:900;">
                <span>Efectivo contado</span><span>{{ t.resumen.turno.efectivo_contado | cop }}</span>
              </div>
              <div style="display:flex; justify-content:space-between; font-weight:900;">
                <span>Diferencia</span><span>{{ t.resumen.turno.diferencia | cop }}</span>
              </div>
            }
            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>
            <div style="font-size:10px; text-align:center;">Otros medios (no efectivo)</div>
            <div style="display:flex; justify-content:space-between;">
              <span>Transferencia</span><span>{{ (t.resumen.totales.total_transferencias + t.resumen.totales.total_abonos_transferencia) | cop }}</span>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>Fiado (pendiente)</span><span>{{ t.resumen.totales.total_fiado | cop }}</span>
            </div>
          }

          @if (t.tipo === 'prueba') {
            <div style="text-align:center; font-weight:900;">PRUEBA DE IMPRESIÓN</div>
            <div style="text-align:center;">Papel configurado: {{ cfg.config().ancho_papel }}</div>
            <div style="border-top: 1px dashed #000; margin: 4px 0;"></div>
            <div style="display:flex; justify-content:space-between;"><span>Producto ejemplo</span><b>{{ 12500 | cop }}</b></div>
            <div style="text-align:center; margin-top:6px;">¡La impresora funciona bien!</div>
          }
        </div>
      }
    </div>
  `,
})
export class TicketComponent {
  cfg = inject(ConfigService);
  print = inject(PrintService);

  cantItem(d: DetalleVenta): string {
    if (!d.producto_id) return '1';
    if (d.tipo_venta && d.tipo_venta !== 'unidad') {
      if (d.precio_unitario === d.subtotal && d.cantidad === 1) return '1';
      return `${d.cantidad.toLocaleString('es-CO', { maximumFractionDigits: 3 })} ${unidadPeso(this.cfg.config())}`;
    }
    return d.cantidad.toLocaleString('es-CO', { maximumFractionDigits: 3 });
  }
}
