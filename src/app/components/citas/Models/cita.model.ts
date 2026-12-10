/**
 * La marca de asistencia de una cita. Dato de auditoria para los reportes: no cambia el estado
 * de la cita, no mueve dinero y no toca el paquete.
 */
export type MarcaCita = 'ASISTIO' | 'NO_ASISTIO' | 'NO_MARCO' | null;

/**
 * El nombre de la marca tal como se lee en pantalla y en el Excel.
 *
 * Vive aqui y no en cada pantalla para que la agenda, el perfil del paciente y el Excel digan
 * exactamente lo mismo: en un reporte que se cuenta por columna, "No asistio" y "No asistio."
 * son dos cosas distintas.
 */
export function nombreMarca(m: MarcaCita | undefined): string {
  switch (m) {
    case 'ASISTIO':    return 'Asistió';
    case 'NO_ASISTIO': return 'No asistió';
    case 'NO_MARCO':   return 'No marcó';
    default:           return '';
  }
}

export interface TipoTerapia {
  id: string;           // usa key del DB (ej: 'CONVENCIONAL', 'KIDS')
  nombre: string;
  duracion_minutos: number;
  max_pacientes: number;
  area_id?: number | null;   // área del terapeuta requerida para este tipo (ej: Física, Kids, Consultas Médicas)
  area_nombre?: string | null;
  precio_recomendado?: number | null;   // precio sugerido para una cita suelta (fuera de paquete) de este tipo
  /**
   * false = dado de baja en Configuraciones. Llega para poder sacarlo de los desplegables sin
   * perderlo: las citas viejas de ese tipo lo siguen necesitando para su duracion y su precio.
   */
  activo?: boolean;
}

export interface Cita {
  id: string;
  sesion_id: number;
  terapeuta_id: string;
  paciente_id: string;
  tipo_terapia_id: number;
  fecha_inicio: Date;
  fecha_fin: Date;
  duracion_minutos: number;
  modalidad: 'PRESENCIAL' | 'VIRTUAL' | 'DOMICILIO';
  estado: string;
  estado_nombre?: string;
  estado_color?: string;
  motivo_cancelacion?: string;
  /** Por qué la cita se anuló o se reprogramó — vacio en el resto de estados. */
  motivo_estado?: string;
  /** Id de la cita de la que sale esta, cuando nace de una reprogramacion. */
  reprogramacion_de?: number;
  /** Id de la cita que sustituye a esta, cuando se reprogramo. */
  reprogramada_en?: number;
  /** true si la inasistencia se registro devolviendo lo cobrado como saldo a favor. */
  con_devolucion?: boolean;
  /** Cuanto volvio al paciente por esa devolucion. */
  monto_devuelto?: number;
  /** Cuando se registro la atencion o la inasistencia. Null en las marcadas antes del registro. */
  fecha_registro?: string | null;
  notas_previas?: string;
  notas_post?: string;
  link_videollamada?: string;
  recordatorio_enviado: boolean;
  created_at: Date;
  updated_at: Date;

  paciente_nombre?: string;
  paciente_apellido?: string;
  paciente_dni?: string;
  paciente_telefono?: string;
  paciente_correo?: string;
  terapeuta_nombre?: string;
  terapeuta_apellido?: string;
  tipo_terapia_nombre?: string;
  tipo_terapia_key?: string;
  especialidad_nombre?: string;
  observacion?: string;
  estado_pago_key?: string;
  estado_pago_nombre?: string;
  estado_pago_color?: string;
  tipo_recurrencia?: 'FIJO' | 'EVENTUAL' | 'SOLO_HOY';
  precio?: number | null;
  monto_pagado?: number | null;
  numero_sesion?: number | null;
  total_sesiones?: number | null;
  tratamiento_id?: number | null;
  tratamiento_nombre?: string | null;
  metodo_pago_nombre?: string | null;
  lote_masivo_id?: string | null;
  usuario_creacion_nombre?: string | null;
  usuario_modificacion_nombre?: string | null;
  usuario_atencion_nombre?: string | null;
  /**
   * Marca de asistencia: 'ASISTIO' | 'NO_ASISTIO' | 'NO_MARCO', o null si nadie la puso.
   *
   * Es un dato de auditoria para los reportes y nada mas: no cambia el estado de la cita, no
   * mueve dinero y no toca el paquete. Reemplaza al visto bueno, que era un si/no y por eso no
   * podia anotar el caso que mas se da — que nadie llego a marcarla.
   */
  marca?: MarcaCita;
  marca_por_nombre?: string | null;
  marca_en?: string | null;
}

export interface CrearCitaRequest {
  sesion_id: number;
  terapeuta_id: string;
  paciente_id: string;
  tipo_terapia_id: number;
  fecha_inicio: Date;
  fecha_fin: Date;
  duracion_minutos: number;
  modalidad: string;
  notas_previas?: string;
}

export interface CrearCitaLocalRequest {
  // IDs para las FK @ManyToOne de la entidad Cita
  terapeuta_id?: number;
  paciente_id?: number;
  sesion_id?: number;
  estado_id?: number;
  modalidad_id?: number;
  // Campos de la cita
  fecha_inicio: Date;
  duracion_minutos: number;
  notas_previas?: string;
  recordatorio_enviado?: boolean;
  // Helpers para el backend (citaDTO / lógica adicional)
  estado_key: string;
  modalidad_key: string;
  paciente_nombre: string;
  paciente_apellido: string;
  paciente_dni?: string;
  paciente_telefono?: string;
  paciente_correo?: string;
  terapeuta_nombre: string;
  tipo_key: string;
  tipo_nombre: string;
  observacion?: string;
  tipo_recurrencia?: 'FIJO' | 'EVENTUAL' | 'SOLO_HOY';
  /** Monto de la cita (fuera de paquete) — solo el administrador puede editarlo desde el modal. */
  precio?: number;
}

export interface PacienteEnCita {
  id?: number;
  dni: string;
  nombre: string;
  apellido: string;
  telefono?: string;
  correo?: string;
  /** Solo se mandan al crear un paciente nuevo desde la cita. Si la fecha indica menor de 18,
   *  el backend exige los tres datos del apoderado, igual que en el módulo Pacientes. */
  fechaNacimiento?: string;
  dniApoderado?: string;
  nombreApoderado?: string;
  celularApoderado?: string;
  /**
   * Tipo de terapia PROPIO de este paciente cuando comparte horario con otro.
   *
   * Compartir bloque y terapeuta no obliga a recibir lo mismo: en física uno puede venir a
   * descarga muscular y el otro a convencional. Si no se manda, hereda el de la cita principal.
   *
   * La duración y el precio NO viajan aparte: son los del bloque, aunque el tipo elegido tenga
   * otros en el catálogo. Es el mismo horario con el mismo terapeuta.
   */
  tipoKey?: string;
}

export interface CrearCitaConPacienteRequest {
  paciente: PacienteEnCita;
  paciente2?: PacienteEnCita | null;
  /** Acompañantes del 3ro en adelante, para tipos con maxPacientes > 2. */
  pacientesAdicionales?: PacienteEnCita[];
  terapeutaNombre: string;
  tipoKey: string;
  fechaInicio: string;
  duracionMinutos: number;
  estadoKey: string;
  modalidadKey: string;
  observacion?: string;
  totalSesionesPlan?: number;
  precioPorSesion?: number;
  /** Id de un tratamiento ya existente del paciente al que enganchar estas citas (sesiones pagadas por adelantado). */
  tratamientoId?: number | null;
  /** Clasificación de la cita: FIJO (horario recurrente permanente), EVENTUAL (ocasional) o SOLO_HOY (única vez). */
  tipoRecurrencia?: 'FIJO' | 'EVENTUAL' | 'SOLO_HOY';
  /** Agrupador liviano de "citas masivas" — mismo valor en todas las citas del mismo lote, no crea ningún paquete. */
  loteMasivoId?: string;
  /**
   * A crédito: la cuenta de quien responde por esta atención y la paga después.
   *
   * En un lote va la misma en todas las peticiones, así que se fía el bloque entero y no una
   * cita sola. No se puede usar junto con `tratamientoId`: el crédito de un paquete vive en el
   * paquete, que es donde está su dinero, y el backend rechaza ponerlo en una de sus sesiones.
   */
  cuentaCreditoId?: number | null;
}

/**
 * Dinero ya cobrado por sesiones que todavia no se han dado: lo que habria que devolver si el
 * paciente dejara el tratamiento hoy.
 *
 * La pregunta llega en el mostrador con el paciente delante —pago diez sesiones, vino a cinco,
 * quiere su dinero— y se contestaba a mano con (10 - 5) x precio, que falla por los dos lados:
 * el precio puede cambiar de una sesion a otra, y parte de lo cobrado puede no estar sobre
 * ninguna cita.
 *
 * Viene partido porque las tres mitades salen de sitios distintos y conviene poder senalar cada
 * una por separado delante del paciente.
 */
export interface PorDevolver {
  /** Cuantas citas estan cobradas y todavia sin darse. El contador. */
  citas: number;
  /** Lo cobrado que esta aplicado a esas citas. */
  cobrado_sin_dar: number;
  /**
   * Lo que entro al paquete y no llego a ninguna cita, porque esas sesiones aun no tienen cita
   * creada. Es el que se olvidaba al calcularlo a mano, y olvidarlo hace devolver de MENOS.
   */
  sin_repartir: number;
  /** Saldo a favor del paciente, el que no pertenece a ninguna cita. Cero en la vista de paquete. */
  saldo_a_favor: number;
  /** La suma de las tres. */
  total: number;
}

export interface LoteResumen {
  loteMasivoId: string;
  total: number;
  atendidas: number;
  pendientes: number;
  canceladas: number;
  totalPlaneado?: number | null;
  faltanPorCrear?: number | null;
}

export interface PacienteResumen {
  id: number;
  nombre: string;
  apellido: string;
  dni: string;
  telefono?: string;
  correo?: string;
}

export interface ReprogramarCitaRequest {
  nueva_fecha_inicio: Date;
  nueva_fecha_fin: Date;
  nuevo_terapeuta_id?: string;
  nueva_duracion?: number;
  motivo: string;
}

/** Shape exacta que devuelve el backend Spring Boot (snake_case) */
export interface CitaApiDTO {
  id: number | string;
  sesion_id?: number;
  terapeuta_id?: string | number;
  paciente_id?: string | number;
  tipo_terapia_id?: number;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  duracion_minutos?: number;
  modalidad: string;
  estado: string;
  estado_nombre?: string;
  estado_color?: string;
  motivo_cancelacion?: string;
  /** Por qué la cita se anuló o se reprogramó — vacio en el resto de estados. */
  motivo_estado?: string;
  /** Id de la cita de la que sale esta, cuando nace de una reprogramacion. */
  reprogramacion_de?: number;
  /** Id de la cita que sustituye a esta, cuando se reprogramo. */
  reprogramada_en?: number;
  /** true si la inasistencia se registro devolviendo lo cobrado como saldo a favor. */
  con_devolucion?: boolean;
  /** Cuanto volvio al paciente por esa devolucion. */
  monto_devuelto?: number;
  /** Cuando se registro la atencion o la inasistencia. Null en las marcadas antes del registro. */
  fecha_registro?: string | null;
  notas_previas?: string;
  notas_post?: string;
  link_videollamada?: string;
  recordatorio_enviado?: boolean;
  created_at?: string;
  updated_at?: string;
  paciente_nombre?: string;
  paciente_apellido?: string;
  paciente_dni?: string;
  paciente_telefono?: string;
  paciente_correo?: string;
  terapeuta_nombre?: string;
  terapeuta_apellido?: string;
  tipo_terapia_nombre?: string;
  tipo_terapia_key?: string;
  observacion?: string;
  estado_pago_key?: string;
  estado_pago_nombre?: string;
  estado_pago_color?: string;
  tipo_recurrencia?: string;
  precio?: number | null;
  monto_pagado?: number | null;
  numero_sesion?: number | null;
  total_sesiones?: number | null;
  tratamiento_id?: number | null;
  tratamiento_nombre?: string | null;
  metodo_pago_nombre?: string | null;
  lote_masivo_id?: string | null;
  usuario_creacion_nombre?: string | null;
  usuario_modificacion_nombre?: string | null;
  usuario_atencion_nombre?: string | null;
  /**
   * Marca de asistencia: 'ASISTIO' | 'NO_ASISTIO' | 'NO_MARCO', o null si nadie la puso.
   *
   * Es un dato de auditoria para los reportes y nada mas: no cambia el estado de la cita, no
   * mueve dinero y no toca el paquete. Reemplaza al visto bueno, que era un si/no y por eso no
   * podia anotar el caso que mas se da — que nadie llego a marcarla.
   */
  marca?: MarcaCita;
  marca_por_nombre?: string | null;
  marca_en?: string | null;
}
