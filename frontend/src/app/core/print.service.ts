import { inject, Injectable, signal } from '@angular/core';
import { ApiService, ConfigService, errorMsg, ToastService } from './services';
import { ResumenTurno, Venta } from './models';

export type TrabajoImpresion =
  | { tipo: 'venta'; venta: Venta }
  | { tipo: 'cierre'; resumen: ResumenTurno }
  | { tipo: 'prueba' };

@Injectable({ providedIn: 'root' })
export class PrintService {
  private api = inject(ApiService);
  private cfg = inject(ConfigService);
  private toast = inject(ToastService);

  readonly trabajo = signal<TrabajoImpresion | null>(null);

  /** Imprime el ticket de una venta (ESC/POS directo o vista del navegador) y abre el cajón si se pide. */
  async imprimirVenta(venta: Venta, opciones: { abrirCajon?: boolean } = {}): Promise<void> {
    const c = this.cfg.config();
    if (c.modo_impresion === 'escpos') {
      try {
        const r = await this.api.post<{ ok: boolean; mensaje: string }>('/impresion/ticket', {
          venta_id: venta.id,
          abrir_cajon: !!opciones.abrirCajon,
        });
        if (r.ok) return;
        this.toast.warn(`${r.mensaje} Se usará la impresión del navegador.`);
      } catch (e) {
        this.toast.warn(`${errorMsg(e)} Se usará la impresión del navegador.`);
      }
    } else if (opciones.abrirCajon) {
      this.abrirCajon(true);
    }
    await this.imprimirNavegador({ tipo: 'venta', venta });
  }

  async imprimirCierre(resumen: ResumenTurno): Promise<void> {
    await this.imprimirNavegador({ tipo: 'cierre', resumen });
  }

  async imprimirNavegador(trabajo: TrabajoImpresion): Promise<void> {
    this.trabajo.set(trabajo);
    // Espera a que Angular pinte el ticket antes de invocar la impresión.
    await new Promise((r) => setTimeout(r, 150));
    window.print();
  }

  /** Abre el cajón monedero mediante la impresora térmica configurada en Windows. */
  async abrirCajon(silencioso = false): Promise<boolean> {
    if (!this.cfg.config().nombre_impresora_windows) {
      if (!silencioso) this.toast.warn('No hay impresora térmica configurada para abrir el cajón.');
      return false;
    }
    try {
      const r = await this.api.post<{ ok: boolean; mensaje: string }>('/impresion/abrir-cajon');
      if (!silencioso) r.ok ? this.toast.ok('Cajón abierto') : this.toast.warn(r.mensaje);
      return r.ok;
    } catch (e) {
      if (!silencioso) this.toast.error(errorMsg(e));
      return false;
    }
  }
}
