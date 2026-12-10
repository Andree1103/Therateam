export interface CatalogItem {
  id: number;
  key?: string;
  nombre: string;
  activo?: boolean;
  colorHex?: string;
  codigo?: string;
  simbolo?: string;
  duracionMinutos?: number;
  maxPacientes?: number;
  area?: { id: number; nombre?: string; key?: string } | null;
  especialidad?: { id: number; nombre?: string; key?: string } | null;
  sesionesSugeridas?: number | null;
  comentario?: string | null;
  precioRecomendado?: number | null;
  // Plantillas de paquete (catálogo)
  categoria?: string | null;
  tipoTerapia?: { id: number; nombre?: string; key?: string; area?: { id: number; nombre?: string } | null } | null;
  totalSesiones?: number | null;
  precioTotal?: number | null;
  /**
   * Solo en Métodos de pago: si los cobros con este método suman al arqueo del cierre de caja.
   * false deja el pago registrado y la cita saldada, pero fuera del total de caja.
   */
  cuentaEnCaja?: boolean;
}

export interface Sede {
  id: number;
  nombre: string;
  direccion?: string;
  telefono?: string;
  activo?: boolean;
}

/**
 * Las filas de un catálogo que se pueden ELEGIR hoy.
 *
 * Eliminar en Configuraciones da de baja, no borra: la fila se queda en la tabla para que lo que
 * ya la apuntaba se siga leyendo. Eso parte la lista en dos usos que no son el mismo, y
 * confundirlos es lo que hacía que dar de baja no se notara en ningún sitio:
 *
 *   - elegir a futuro (agendar, crear un paquete, dar de alta un terapeuta): la de baja no entra.
 *     Esto es lo que filtra esta función.
 *   - mirar o filtrar lo que ya pasó (el desplegable de un buscador, una corrección
 *     administrativa): la de baja SÍ entra, o se vuelven imposibles de encontrar las fichas
 *     viejas que la usan.
 *
 * `yaElegido` deja pasar a la que ya estuviera puesta en el registro que se está editando: sin
 * eso, abrir una cita cuyo tipo de terapia acaba de darse de baja deja el campo vacío y guardar
 * se lo lleva.
 *
 * Es la misma regla que `terapeutasElegibles` aplica a las personas; están separadas porque
 * aquélla además sabe emparejar por nombre, que es como la agenda guarda su filtro.
 */
export function elegibles<T extends { id?: number | string; activo?: boolean }>(
  todos: T[] | null | undefined,
  yaElegido?: number | string | null,
): T[] {
  return (todos ?? []).filter(x =>
    x.activo !== false
    || (yaElegido != null && yaElegido !== '' && x.id === yaElegido));
}
