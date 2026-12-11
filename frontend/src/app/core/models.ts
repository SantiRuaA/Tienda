export type Rol = 'admin' | 'cajero';
export type TipoVenta = 'unidad' | 'peso_gramos' | 'valor_libre';
export type MetodoPago = 'efectivo' | 'nequi' | 'daviplata' | 'transferencia' | 'tarjeta' | 'fiado' | 'mixto';
export type MetodoParcial = Exclude<MetodoPago, 'mixto'>;
export type MetodoAbono = 'efectivo' | 'nequi' | 'daviplata' | 'transferencia';
export type MetodoReembolso = 'efectivo' | 'nequi' | 'daviplata' | 'transferencia' | 'fiado';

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
  cantidad_devuelta?: number;
  subtotal_devuelto?: number;
  cantidad_disponible?: number;
}

export interface DetalleDevolucion {
  id: number;
  devolucion_id: number;
  detalle_venta_id: number;
  producto_id: number | null;
  nombre_producto_snapshot: string;
  cantidad: number;
  precio_unitario: number;
  costo_unitario: number;
  subtotal: number;
  tipo_venta?: TipoVenta | null;
}

export interface DetalleCambio {
  id: number;
  devolucion_id: number;
  producto_id: number | null;
  nombre_producto_snapshot: string;
  cantidad: number;
  precio_unitario: number;
  costo_unitario: number;
  subtotal: number;
  tipo_venta?: TipoVenta | null;
}

export interface Devolucion {
  id: number;
  venta_id: number;
  turno_id: number | null;
  usuario_id: number;
  usuario_nombre?: string;
  fecha: string;
  total_devuelto: number;
  total_cambio?: number;
  diferencia?: number;
  cliente_cambio_id?: number | null;
  cliente_cambio_nombre?: string | null;
  metodo_reembolso: MetodoReembolso;
  reintegrar_stock: number;
  motivo: string | null;
  detalles?: DetalleDevolucion[];
  items_cambio?: DetalleCambio[];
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
  devoluciones?: Devolucion[];
  total_devuelto?: number;
  total_cambios?: number;
  total_neto?: number;
  num_devoluciones?: number;
  devuelta_completa?: boolean;
  devuelto_fiado?: number;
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
  ventas_efectivo_neto?: number;
  total_transferencias: number;
  total_tarjeta: number;
  total_fiado: number;
  total_abonos_efectivo: number;
  total_abonos_transferencia: number;
  total_egresos: number;
  total_devoluciones?: number;
  total_devoluciones_efectivo?: number;
  total_excedentes_efectivo?: number;
  total_devoluciones_transferencia?: number;
  total_devoluciones_fiado?: number;
  total_efectivo_esperado: number;
  total_recaudado: number;
}

export interface ResumenTurno {
  turno: Turno;
  num_ventas: number;
  num_ventas_efectivo?: number;
  ventas_anuladas: number;
  num_devoluciones?: number;
  total_vendido: number;
  ventas_por_metodo: Record<MetodoParcial, number>;
  abonos_por_metodo: Record<MetodoAbono, number>;
  devoluciones_por_metodo?: Record<MetodoReembolso, number>;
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
  num_ventas_total?: number;
  total_vendido: number;
  descuentos: number;
  ticket_promedio: number;
  total_transferencias?: number;
  total_fiado: number;
  total_abonos: number;
  total_abonos_transferencia?: number;
  total_recaudado: number;
  efectivo_neto?: number;
  ganancia_bruta: number;
  total_egresos: number;
  ventas_anuladas: { n: number; total: number };
  devoluciones?: { n: number; total: number; por_metodo: Record<MetodoReembolso, number> };
  por_metodo: Record<MetodoParcial, number>;
  abonos_por_metodo: Record<MetodoAbono, number>;
  top_productos: { producto_id: number; nombre: string; tipo_venta: TipoVenta | null; cantidad: number; total: number; ganancia: number }[];
  por_dia: { dia: string; num_ventas: number; total: number }[];
  por_hora: { hora: number; num_ventas: number; total: number }[];
  stock_bajo: { id: number; nombre: string; stock_actual: number; stock_minimo: number; tipo_venta: TipoVenta }[];
  vencimientos: { id: number; nombre: string; fecha_vencimiento: string; stock_actual: number; dias_para_vencer: number }[];
  cartera_fiado: { total: number; clientes: number };
  valor_inventario?: {
    productos_con_stock: number;
    total_unidades: number;
    valor_costo: number;
    valor_venta: number;
    ganancia_potencial: number;
  };
}
