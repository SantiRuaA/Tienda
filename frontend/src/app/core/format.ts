import { Pipe, PipeTransform } from '@angular/core';
import { Config, MetodoPago, TipoVenta } from './models';

const fmtCop = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

/** Formatea un entero como pesos colombianos: $ 12.500 */
export function pesos(n: number | null | undefined): string {
  return fmtCop.format(Math.round(Number(n) || 0));
}

export function numeroCO(n: number | null | undefined, decimales = 3): string {
  return (Number(n) || 0).toLocaleString('es-CO', { maximumFractionDigits: decimales });
}

export const redondear3 = (n: number) => Math.round(n * 1000) / 1000;

export function unidadPeso(cfg: Config): string {
  return cfg.unidad_peso === 'kilo' ? 'kg' : 'lb';
}

export function gramosBase(cfg: Config): number {
  return cfg.unidad_peso === 'kilo' ? 1000 : 500;
}

/** Texto de cantidad según el tipo de venta (unidades o lb/kg con gramos). */
export function cantidadTexto(cantidad: number, tipo: TipoVenta | 'varios' | null | undefined, cfg: Config): string {
  if (tipo === 'peso_gramos' || tipo === 'valor_libre') {
    const g = Math.round(cantidad * gramosBase(cfg));
    return `${numeroCO(cantidad)} ${unidadPeso(cfg)} (${numeroCO(g, 0)} g)`;
  }
  return numeroCO(cantidad);
}

export function stockTexto(stock: number, tipo: TipoVenta, cfg: Config): string {
  return tipo === 'unidad' ? numeroCO(stock) : `${numeroCO(stock)} ${unidadPeso(cfg)}`;
}

export function fechaCO(f: string | null | undefined, conHora = true): string {
  if (!f) return '';
  const d = new Date(f.length <= 10 ? `${f}T00:00:00` : f.replace(' ', 'T'));
  if (isNaN(d.getTime())) return f;
  return conHora
    ? d.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })
    : d.toLocaleDateString('es-CO', { dateStyle: 'medium' });
}

export function hoyISO(offsetDias = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function normalizar(t: string): string {
  return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export const NOMBRE_METODO: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  nequi: 'Nequi',
  daviplata: 'Daviplata',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  fiado: 'Fiado',
  mixto: 'Mixto',
};

export const ICONO_METODO: Record<MetodoPago, string> = {
  efectivo: '💵',
  nequi: '📱',
  daviplata: '📲',
  transferencia: '🏦',
  tarjeta: '💳',
  fiado: '📒',
  mixto: '🔀',
};

export const NOMBRE_TIPO_VENTA: Record<TipoVenta, string> = {
  unidad: 'Por unidad',
  peso_gramos: 'Por peso',
  valor_libre: 'Por valor',
};

@Pipe({ name: 'cop' })
export class CopPipe implements PipeTransform {
  transform(v: number | null | undefined): string {
    return pesos(v);
  }
}

@Pipe({ name: 'fechaCo' })
export class FechaPipe implements PipeTransform {
  transform(v: string | null | undefined, conHora = true): string {
    return fechaCO(v, conHora);
  }
}

@Pipe({ name: 'num' })
export class NumPipe implements PipeTransform {
  transform(v: number | null | undefined, dec = 3): string {
    return numeroCO(v, dec);
  }
}

@Pipe({ name: 'metodo' })
export class MetodoPipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    return NOMBRE_METODO[v as MetodoPago] || v || '';
  }
}
