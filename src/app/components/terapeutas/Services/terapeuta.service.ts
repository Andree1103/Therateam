import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { Terapeuta, TerapeutaCompletoRequest } from '../Models/terapeuta.model';
import { PageResponse } from '../../../core/models/page.model';

export interface TerapeutaFiltros {
  nombre?: string;
  cmp?: string;
  areaId?: number | null;
  activo?: boolean | null;
}

@Injectable({ providedIn: 'root' })
export class TerapeutaService {
  private readonly PATH = '/api/terapeutas';

  constructor(private api: ApiService) {}

  /**
   * TODOS, los de baja incluidos.
   *
   * A proposito: casi todas las pantallas necesitan la lista completa para poner nombre al
   * terapeuta de una cita o un paquete que ya existe. Para ofrecer a quien elegir se filtra en
   * la pantalla con terapeutasElegibles(), que conoce la seleccion actual y no la pierde.
   *
   * Aqui habia un getActivos() que filtraba al cargar. Nadie lo llamaba —por eso la baja no se
   * notaba en ninguna pantalla— y usarlo habria sido peor: habria dejado sin nombre las citas de
   * quien ya salio de la clinica.
   */
  getAll(): Observable<Terapeuta[]> {
    return this.api.getTodo<Terapeuta>(this.PATH);
  }

  /** Para el listado paginado (server-side): page 0-based, tamaño y filtros por campo separado. */
  getAllPaged(page: number, size: number, filtros: TerapeutaFiltros = {}): Observable<PageResponse<Terapeuta>> {
    return this.api.get<PageResponse<Terapeuta>>(this.PATH, {
      page: String(page), size: String(size),
      nombre: filtros.nombre?.trim() || undefined,
      cmp: filtros.cmp?.trim() || undefined,
      areaId: filtros.areaId != null ? String(filtros.areaId) : undefined,
      activo: filtros.activo == null ? undefined : String(filtros.activo),
    });
  }

  getById(id: number): Observable<Terapeuta> {
    return this.api.get<Terapeuta>(`${this.PATH}/${id}`);
  }

  /**
   * Dar de baja a un terapeuta. No borra nada.
   *
   * El verbo sigue siendo DELETE porque es el mismo endpoint de siempre, pero lo que hace el
   * backend es apagar la bandera activo del terapeuta y la de su usuario. Se llama darDeBaja y
   * no delete justamente para que desde aqui no parezca un borrado.
   */
  darDeBaja(id: number): Observable<void> {
    return this.api.delete<void>(`${this.PATH}/${id}`);
  }

  createCompleto(body: TerapeutaCompletoRequest): Observable<Terapeuta> {
    return this.api.post<Terapeuta>(`${this.PATH}/completo`, body);
  }

  updateCompleto(id: number, body: TerapeutaCompletoRequest): Observable<Terapeuta> {
    return this.api.put<Terapeuta>(`${this.PATH}/${id}/completo`, body);
  }
}
