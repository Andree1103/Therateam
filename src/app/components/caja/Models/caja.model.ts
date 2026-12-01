export interface IngresoMetodo {
  metodoId: number | null;
  metodoNombre: string;
  monto: number;
}

export interface IngresoConcepto {
  /** TERAPIAS | PRODUCTOS | OTROS — la clave estable; `nombre` es el texto a mostrar. */
  clave: string;
  nombre: string;
  monto: number;
}

/** Una fila del detalle "qué se cobró aparte": cobros adicionales sin producto detrás. */
export interface CobroAdicional {
  pagoId: number;
  fecha: string;
  paciente: string | null;
  concepto: string | null;
  metodo: string | null;
  monto: number;
}

/** Una fila del detalle de productos vendidos en el turno. */
export interface VentaProducto {
  productoId: number;
  nombreProducto: string;
  unidades: number;
  total: number;
}

export interface CajaResumen {
  fecha: string;
  turno: number;
  /** Hora (HH:mm) configurada que separa el turno 1 del turno 2. */
  horaCorte: string;
  saldoInicial: number;
  ingresosPorMetodo: IngresoMetodo[];
  /** El mismo dinero cortado por concepto: suma igual que ingresosPorMetodo. */
  ingresosPorConcepto: IngresoConcepto[];
  /** Qué productos se vendieron en el turno — detalle detrás de la fila "Productos". */
  ventasPorProducto: VentaProducto[];
  /** Detalle de la fila "Otros cobros": qué se cobró aparte, a quién y por cuánto. */
  cobrosAdicionales: CobroAdicional[];
  /**
   * Cobros del turno con un método marcado como "no es dinero en caja" (ej. "Sin pago").
   *
   * El backend los sigue mandando, pero la pantalla de caja NO los pinta: ahí va el dinero
   * del cajón y nada más — verlos ahí era justo lo que hacía dudar de si contaban o no.
   * Quedan en el DTO porque siguen siendo pagos reales, consultables desde Pagos.
   */
  ingresosFueraDeCaja: IngresoMetodo[];
  totalFueraDeCaja: number;
  totalIngresos: number;
  /**
   * Lo devuelto en el turno: dinero que salió del cajón, así que resta del saldo final.
   *
   * No está descontado de `totalIngresos`: los ingresos siguen siendo lo que se cobró, sin
   * mezclar reintegros de cobros viejos. Es una salida, y va con los egresos.
   */
  devoluciones: number;
  /** A quién se le devolvió y por qué — el detalle detrás de esa cifra. */
  detalleDevoluciones: CobroAdicional[];
  egresos: number;
  comentario: string | null;
  saldoFinal: number;
  cerrado: boolean;
  cerradoPorNombre: string | null;
}

/**
 * Lo cobrado en un mes entero. No es un arqueo: no trae saldo inicial, saldo final, egresos ni
 * devoluciones, porque responde "cuanto se cobro" y no "cuanto hay en el cajon".
 */
export interface CajaResumenMes {
  anio: number;
  /** 1-12. */
  mes: number;
  /** Primer y ultimo dia contados (yyyy-MM-dd), calculados por el servidor. */
  desde: string;
  hasta: string;
  ingresosPorMetodo: IngresoMetodo[];
  /** El mismo dinero por concepto: suma igual que ingresosPorMetodo. */
  ingresosPorConcepto: IngresoConcepto[];
  totalIngresos: number;
  /**
   * Cobrado con metodos que no son dinero en caja (ej. "Sin pago").
   *
   * Llega pero NO se pinta, igual que en el turno y por lo mismo: verlo al lado del dinero
   * cobrado es lo que hacia dudar de si contaba o no. Queda aqui porque son pagos reales y se
   * consultan desde Pagos.
   */
  ingresosFueraDeCaja: IngresoMetodo[];
  totalFueraDeCaja: number;
}

export interface CerrarCajaRequest {
  fecha: string;
  turno: number;
  egresos: number;
  comentario: string;
}

export interface CierreCaja {
  id: number;
  fecha: string;
  turno: number;
  saldoInicial: number;
  totalIngresos: number;
  egresos: number;
  saldoFinal: number;
  comentario: string | null;
  /** Quien registró/cerró este turno — mismo usuario de creación del cierre. */
  cerradoPor?: { nombre?: string; apellido?: string } | null;
}
