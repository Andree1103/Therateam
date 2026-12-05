import { CatalogItem } from '../../../core/models/catalog.model';

export interface UsuarioBasico {
  id: number;
  nombre: string;
  apellido: string;
  email: string;
  sede?: { id: number; nombre?: string };
}

export interface Terapeuta {
  id?: number;
  usuario?: UsuarioBasico;
  // Campos planos que devuelve el DTO paginado
  nombre?: string;
  apellido?: string;
  email?: string;
  tipoTerapeuta?: CatalogItem;
  area?: CatalogItem;
  cmp?: string;
  telefono?: string;
  fotoUrl?: string;
  horarioDescripcion?: string;
  activo?: boolean;
  especialidades?: CatalogItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface TerapeutaForm {
  nombre: string;
  apellido: string;
  email: string;
  password: string;
  sedeId: number | null;
  // datos del terapeuta
  areaId: number | null;
  cmp: string;
  telefono: string;
  horarioDescripcion: string;
  activo: boolean;
  especialidadIds: number[];
}

export interface TerapeutaCompletoRequest {
  modo: 'existente' | 'nuevo';
  usuarioId?: number;
  nombre?: string;
  apellido?: string;
  email?: string;
  password?: string;
  sedeId?: number | null;
  areaId?: number | null;
  cmp?: string;
  telefono?: string;
  horarioDescripcion?: string;
  activo: boolean;
  especialidadIds: number[];
}

/**
 * Los terapeutas que se pueden ELEGIR hoy.
 *
 * La baja de un terapeuta es logica: su ficha se queda para que el historial de citas, paquetes
 * y cobros siga diciendo quien atendio. Pero eso parte la lista en dos usos que no son el mismo,
 * y confundirlos es lo que hacia que dar de baja a alguien no se notara en la agenda:
 *
 *   - elegir a futuro (agendar, crear un paquete, anotar un horario fijo, cargar jornada): el de
 *     baja no entra, porque nadie va a atender esa hora. Esto es lo que filtra esta funcion.
 *   - mirar o filtrar lo que ya paso (el nombre de una cita vieja, el sidebar de la agenda, una
 *     correccion administrativa): el de baja SI entra, o esas citas se quedan sin nombre.
 *
 * `yaElegido` deja pasar al que ya estuviera puesto en el registro que se esta editando: sin eso,
 * abrir una cita o un paquete de alguien que acaba de salir de la clinica dejaba el campo vacio y
 * guardar le borraba el terapeuta. Se acepta el id o el nombre porque unas pantallas guardan la
 * seleccion de una forma y otras de la otra.
 *
 * Estaba escrita a mano en tres pantallas, con tres redacciones distintas, y en la cuarta —la
 * agenda— no estaba. El backend repite la regla en los tres sitios que escriben a futuro
 * (CitaService, TratamientoService, PacienteHorarioFijoService): esto es comodidad, no la
 * garantia.
 */
export function terapeutasElegibles<T extends Terapeuta>(
  todos: T[], yaElegido?: number | string | null): T[] {
  return todos.filter(t =>
    t.activo !== false
    || (typeof yaElegido === 'number' && t.id === yaElegido)
    || (typeof yaElegido === 'string' && yaElegido !== '' && terapeutaNombre(t) === yaElegido));
}

export function terapeutaNombre(t: Terapeuta): string {
  // Prioridad: objeto usuario anidado → campos planos del DTO → fallback
  if (t.usuario?.nombre) return `${t.usuario.nombre} ${t.usuario.apellido ?? ''}`.trim();
  if (t.nombre)          return `${t.nombre} ${t.apellido ?? ''}`.trim();
  return `Terapeuta #${t.id}`;
}
