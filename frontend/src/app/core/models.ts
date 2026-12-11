export type Rol = 'admin' | 'cajero';
export type TipoVenta = 'unidad' | 'peso_gramos' | 'valor_libre';
export type MetodoPago = 'efectivo' | 'nequi' | 'daviplata' | 'transferencia' | 'tarjeta' | 'fiado' | 'mixto';
export type MetodoParcial = Exclude<MetodoPago, 'mixto'>;
export type MetodoAbono = 'efectivo' | 'nequi' | 'daviplata' | 'transferencia';

export interface Usuario {
  id: number;
  nombre: string;
  rol: Rol;
  activo?: number;
}

export interface Config {
  nombre: string;
  nit: string;
  direccion: string;
  telefono: string;
  mensaje_pie_ticket: string;
  ancho_papel: '58mm' | '80mm';
  nombre_impresora_windows: string;
  unidad_peso: 'libra' | 'kilo';
  modo_impresion: 'navegador' | 'escpos';
  imprimir_automatico: number;
  abrir_cajon_automatico: number;
}

export interface Categoria {
  id: number;
  nombre: string;
  color: string;
  num_productos?: number;
}

export interface Producto {
  id: number;
  codigo_barras: string | null;
  nombre: string;
  categoria_id: number | null;
  categoria_nombre?: string | null;
  categoria_color?: string | null;
  tipo_venta: TipoVenta;
  precio_costo: number;
  precio_venta: number;
  stock_actual: number;
  stock_minimo: number;
  unidades_por_empaque: number;
  es_acceso_rapido: number;
  fecha_vencimiento: string | null;
  activo: number;
  creado_en?: string;
  actualizado_en?: string;
  stock_bajo?: number;
  dias_para_vencer?: number | null;
}

export interface Pago {
  metodo: MetodoParcial;
  monto: number;
}

export interface DetalleVenta {
  id: number;
  venta_id: number;
  producto_id: number | null;
  nombre_producto_snapshot: string;
  cantidad: number;
  precio_unitario: number;
  costo_unitario: number;
  subtotal: number;
  tipo_venta?: TipoVenta | null;
}

export interface Venta {
  id: number;
  numero_ticket: string;
  turno_id: number;
  usuario_id: number;
  usuario_nombre?: string;
  cliente_fiado_id: number | null;
  cliente_nombre?: string | null;
  fecha: string;
  subtotal: number;
  descuento: number;
  total: number;
  metodo_pago: MetodoPago;
  detalle_pagos_json: string;
  pagos?: Pago[];
  monto_recibido: number;
  cambio: number;
  estado: 'completada' | 'anulada';
  motivo_anulacion: string | null;
  detalles?: DetalleVenta[];
  num_items?: number;
  monto_fiado?: number;
}

export interface Cliente {
  id: number;
  nombre: string;
  telefono: string;
  apodo_referencia: string;
  cupo_maximo: number;
  saldo_actual: number;
  activo: number;
  creado_en: string;
}

export interface Abono {
  id: number;
  cliente_id: number;
  turno_id: number;
  usuario_id: number;
  usuario_nombre?: string;
  monto: number;
  metodo_pago: MetodoAbono;
  fecha: string;
  observaciones: string | null;
}

export interface Egreso {
  id: number;
  turno_id: number;
  concepto: string;
  monto: number;
  fecha: string;
  usuario_id: number;
  usuario_nombre?: string;
}

export interface Turno {
  id: number;
  usuario_id: number;
  usuario_nombre?: string;
  fecha_apertura: string;
  fecha_cierre: string | null;
  monto_base: number;
  total_efectivo_esperado: number;
  total_transferencias: number;
  total_tarjeta: number;
  total_fiado: number;
  total_abonos_efectivo: number;
  total_abonos_transferencia: number;
  total_egresos: number;
  efectivo_contado: number | null;
  diferencia: number | null;
  estado: 'abierto' | 'cerrado';
  observaciones: string | null;
}

export interface TotalesTurno {
  monto_base: number;
  ventas_efectivo: number;
  total_transferencias: number;
  total_tarjeta: number;
  total_fiado: number;
  total_abonos_efectivo: number;
  total_abonos_transferencia: number;
  total_egresos: number;
  total_efectivo_esperado: number;
  total_recaudado: number;
}

export interface ResumenTurno {
  turno: Turno;
  num_ventas: number;
  ventas_anuladas: number;
  total_vendido: number;
  ventas_por_metodo: Record<MetodoParcial, number>;
  abonos_por_metodo: Record<MetodoAbono, number>;
  egresos: Egreso[];
  totales: TotalesTurno;
}

export interface MovimientoKardex {
  id: number;
  producto_id: number;
  producto_nombre: string;
  tipo_venta: TipoVenta;
  tipo: 'entrada_compra' | 'salida_venta' | 'ajuste_positivo' | 'ajuste_negativo' | 'devolucion_anulacion';
  cantidad: number;
  stock_anterior: number;
  stock_nuevo: number;
  referencia_id: number | null;
  motivo: string | null;
  usuario_nombre: string | null;
  fecha: string;
}

export interface ItemCarrito {
  key: string;
  producto_id: number | null;
  nombre: string;
  tipo_venta: TipoVenta | 'varios';
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  monto?: number;
  stock?: number;
}

export interface ResumenReporte {
  desde: string;
  hasta: string;
  num_ventas: number;
  total_vendido: number;
  descuentos: number;
  ticket_promedio: number;
  total_fiado: number;
  total_abonos: number;
  total_recaudado: number;
  ganancia_bruta: number;
  total_egresos: number;
  ventas_anuladas: { n: number; total: number };
  por_metodo: Record<MetodoParcial, number>;
  abonos_por_metodo: Record<MetodoAbono, number>;
  top_productos: { producto_id: number; nombre: string; tipo_venta: TipoVenta | null; cantidad: number; total: number; ganancia: number }[];
  por_dia: { dia: string; num_ventas: number; total: number }[];
  por_hora: { hora: number; num_ventas: number; total: number }[];
  stock_bajo: { id: number; nombre: string; stock_actual: number; stock_minimo: number; tipo_venta: TipoVenta }[];
  vencimientos: { id: number; nombre: string; fecha_vencimiento: string; stock_actual: number; dias_para_vencer: number }[];
  cartera_fiado: { total: number; clientes: number };
}
