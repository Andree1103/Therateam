import { Component, OnInit } from '@angular/core';
import { Observable } from 'rxjs';
import { NgForm } from '@angular/forms';
import { ApiService } from '../../../../core/services/api.service';
import { ToastService } from '../../../../core/services/toast.service';
import { CatalogService } from '../../../../core/services/catalog.service';
import { CatalogItem, elegibles } from '../../../../core/models/catalog.model';
import { mensajeDeError } from '../../../../core/http-error';
import { AuthService } from '../../../auth/Services/auth.service';
import { VersionService } from '../../../../core/services/version.service';

type TabTipo = 'estandar' | 'estado' | 'moneda' | 'terapia' | 'paquete';

interface CatalogoTab {
  key: string;
  label: string;
  path: string;
  /**
   * Parametros solo para LISTAR. Aparte de `path` porque el alta, la edicion y el borrado lo
   * usan como base (`${path}/${id}`) y pegarlos ahi dejaria la URL con la query en medio.
   */
  listaParams?: Record<string, string>;
  tipo: TabTipo;
  items: CatalogItem[];
  loading: boolean;
  cargado: boolean;
}

@Component({
  selector: 'app-configuraciones',
  templateUrl: './configuraciones.component.html',
  styleUrls: ['./configuraciones.component.css']
})
export class ConfiguracionesComponent implements OnInit {

  tabs: CatalogoTab[] = [
    { key: 'especialidades',       label: 'Especialidades',         path: '/api/cat-especialidades',       tipo: 'estandar', items: [], loading: false, cargado: false },
    { key: 'areas',                label: 'Áreas',                  path: '/api/cat-areas',                tipo: 'estandar', items: [], loading: false, cargado: false },
    { key: 'tipos-terapia',        label: 'Tipos de terapia',       path: '/api/tipos-terapia',            tipo: 'terapia',  items: [], loading: false, cargado: false },
    { key: 'origenes',             label: 'Orígenes de paciente',   path: '/api/cat-origenes',             tipo: 'estandar', items: [], loading: false, cargado: false },
    { key: 'metodos-pago',         label: 'Métodos de pago',        path: '/api/cat-metodos-pago',         tipo: 'estandar', items: [], loading: false, cargado: false },
    { key: 'modalidades',          label: 'Modalidades',            path: '/api/cat-modalidades',          tipo: 'estandar', items: [], loading: false, cargado: false },
    { key: 'monedas',              label: 'Monedas',                path: '/api/cat-monedas',              tipo: 'moneda',   items: [], loading: false, cargado: false },
    // Los estados retirados (las dos cancelaciones que ahora son ANULADA) no se ofrecen al
    // agendar, pero esta pantalla administra el catalogo y tiene que poder verlos.
    { key: 'estados-cita',         label: 'Estados de cita',        path: '/api/cat-estados-cita',         tipo: 'estado',   items: [], loading: false, cargado: false,
      listaParams: { incluirInactivos: 'true' } },
    { key: 'estados-sesion',       label: 'Estados de sesión',      path: '/api/cat-estados-sesion',       tipo: 'estado',   items: [], loading: false, cargado: false },
    { key: 'estados-tratamiento',  label: 'Estados de tratamiento', path: '/api/cat-estados-tratamiento',  tipo: 'estado',   items: [], loading: false, cargado: false },
    { key: 'paquetes',             label: 'Paquetes (catálogo)',    path: '/api/plantillas-paquete',       tipo: 'paquete',  items: [], loading: false, cargado: false },
  ];

  tabActivo: CatalogoTab = this.tabs[0];

  // ── Datos del negocio (nombre, teléfono, dirección) — solo editable, nunca se agregan filas ──
  mostrandoNegocio = false;
  cargandoNegocio = false;
  guardandoNegocio = false;
  negocio: { nombre_negocio: string; telefono: string; direccion: string; paquete_aviso_sesiones: string } = {
    nombre_negocio: '', telefono: '', direccion: '', paquete_aviso_sesiones: '2',
  };

  modalAbierto  = false;
  editandoItem: CatalogItem | null = null;
  guardando  = false;
  eliminando = false;
  itemAEliminar: CatalogItem | null = null;
  modalEliminar = false;

  /** Si la fila del modal ya estaba de baja, el boton la reactiva en vez de darla de baja. */
  get reactivando(): boolean { return this.itemAEliminar?.activo === false; }

  // Campos del formulario
  formNombre         = '';
  formKey            = '';
  formActivo         = true;
  formColorHex       = '#185FA5';
  formCodigo         = '';
  formSimbolo        = '';
  formDuracion       = 60;
  formMaxPacientes   = 1;
  formAreaId: number | null = null;
  formEspecialidadId: number | null = null;
  formSesiones: number | null = null;
  formComentario     = '';
  formPrecioRecomendado: number | null = null;
  // Plantillas de paquete
  formCategoria      = '';
  formTipoTerapiaId: number | null = null;
  formTotalSesiones: number | null = null;
  formPrecioTotal: number | null = null;
  /** Métodos de pago: si los cobros con este método suman al arqueo del cierre de caja. */
  formCuentaEnCaja = true;

  areas: CatalogItem[] = [];
  especialidades: CatalogItem[] = [];
  tiposTerapia: CatalogItem[] = [];
  filtroAreaTerapia: number | null = null;

  /**
   * Para los desplegables del formulario: lo de baja no se ofrece para rellenar una ficha nueva,
   * pero si ya estaba puesto en la que se esta editando se deja, o guardar lo borraria.
   *
   * El filtro de area que hay encima de la tabla NO usa esto a proposito: ahi se esta mirando el
   * catalogo, y un area de baja tiene que poder seleccionarse para ver que tipos de terapia le
   * quedaron colgando.
   */
  areasElegibles(): CatalogItem[]          { return elegibles(this.areas, this.formAreaId); }
  especialidadesElegibles(): CatalogItem[] { return elegibles(this.especialidades, this.formEspecialidadId); }
  tiposTerapiaElegibles(): CatalogItem[]   { return elegibles(this.tiposTerapia, this.formTipoTerapiaId); }

  get esEstado()  { return this.tabActivo.tipo === 'estado'; }
  get esMoneda()  { return this.tabActivo.tipo === 'moneda'; }
  get esTerapia() { return this.tabActivo.tipo === 'terapia'; }
  get esPaquete() { return this.tabActivo.tipo === 'paquete'; }
  get tieneKey()  { return this.tabActivo.tipo !== 'moneda' && this.tabActivo.tipo !== 'paquete'; }
  /** Solo los métodos de pago deciden si su dinero entra o no al arqueo del cierre. */
  get esMetodoPago() { return this.tabActivo.key === 'metodos-pago'; }

  /** Items del tab activo, filtrados por área si estamos en "Tipos de terapia" y hay un filtro elegido. */
  get itemsFiltrados(): CatalogItem[] {
    if (!this.esTerapia || this.filtroAreaTerapia == null) return this.tabActivo.items;
    return this.tabActivo.items.filter(i => i.area?.id === this.filtroAreaTerapia);
  }

  constructor(
    private api: ApiService,
    private toast: ToastService,
    private authService: AuthService,
    private catalogService: CatalogService,
    private versionService: VersionService
  ) {}

  get puedeCrear(): boolean { return this.authService.puedeCrear('CONFIGURACIONES'); }
  get puedeEditar(): boolean { return this.authService.puedeEditar('CONFIGURACIONES'); }
  get puedeEliminar(): boolean { return this.authService.puedeEliminar('CONFIGURACIONES'); }

  ngOnInit(): void {
    this.mostrarNegocio();
    this.api.get<CatalogItem[]>('/api/cat-areas').subscribe({
      next: d => this.areas = d,
      error: () => {}
    });
    this.api.get<CatalogItem[]>('/api/cat-especialidades').subscribe({
      next: d => this.especialidades = d,
      error: () => {}
    });
    this.api.get<CatalogItem[]>('/api/tipos-terapia').subscribe({
      next: d => this.tiposTerapia = d,
      error: () => {}
    });
  }

  seleccionarTab(tab: CatalogoTab): void {
    this.mostrandoNegocio = false;
    this.filtroAreaTerapia = null;
    this.tabActivo = tab;
    if (!tab.cargado) this.cargarTab(tab);
  }

  mostrarNegocio(): void {
    this.mostrandoNegocio = true;
    this.cargarNegocio();
  }

  private cargarNegocio(): void {
    this.cargandoNegocio = true;
    this.api.get<Record<string, string>>('/api/configuracion/negocio').subscribe({
      next: d => {
        this.negocio = {
          nombre_negocio: d['nombre_negocio'] ?? '',
          telefono:       d['telefono']       ?? '',
          direccion:      d['direccion']      ?? '',
          // Vacio = nunca se configuro: se asume 2, que es el valor con el que arranca el aviso.
          paquete_aviso_sesiones: d['paquete_aviso_sesiones'] || '2',
        };
        this.cargandoNegocio = false;
      },
      error: () => { this.cargandoNegocio = false; }
    });
  }

  guardarNegocio(): void {
    if (!this.puedeEditar) return;
    this.guardandoNegocio = true;
    this.api.put<Record<string, string>>('/api/configuracion/negocio', this.negocio).subscribe({
      next: () => { this.toast.success('Datos del negocio actualizados correctamente'); this.guardandoNegocio = false; },
      error: () => { this.toast.error('Error al guardar los datos del negocio'); this.guardandoNegocio = false; }
    });
  }

  cargarTab(tab: CatalogoTab): void {
    tab.loading = true;
    this.api.get<CatalogItem[]>(tab.path, tab.listaParams).subscribe({
      next: d => { tab.items = d; tab.loading = false; tab.cargado = true; },
      error: () => { tab.loading = false; tab.cargado = true; }
    });
  }

  abrirNuevo(): void {
    if (!this.puedeCrear) return;
    this.editandoItem  = null;
    this.formNombre    = '';
    this.formKey       = '';
    this.formActivo    = true;
    this.formColorHex  = '#185FA5';
    this.formCodigo    = '';
    this.formSimbolo   = '';
    this.formDuracion  = 60;
    this.formMaxPacientes = 1;
    this.formAreaId    = null;
    this.formEspecialidadId = null;
    this.formSesiones  = null;
    this.formComentario = '';
    this.formPrecioRecomendado = null;
    this.formCategoria = '';
    this.formTipoTerapiaId = null;
    this.formTotalSesiones = null;
    this.formPrecioTotal = null;
    this.formCuentaEnCaja = true;
    this.modalAbierto  = true;
  }

  abrirEditar(item: CatalogItem): void {
    if (!this.puedeEditar) return;
    this.editandoItem     = item;
    this.formNombre       = item.nombre;
    this.formKey          = item.key      || '';
    this.formActivo       = item.activo   ?? true;
    this.formColorHex     = item.colorHex || '#185FA5';
    this.formCodigo       = item.codigo   || '';
    this.formSimbolo      = item.simbolo  || '';
    this.formDuracion     = item.duracionMinutos ?? 60;
    this.formMaxPacientes = item.maxPacientes    ?? 1;
    this.formAreaId       = item.area?.id ?? null;
    this.formEspecialidadId = item.especialidad?.id ?? null;
    this.formSesiones     = item.sesionesSugeridas ?? null;
    this.formComentario   = item.comentario || '';
    this.formPrecioRecomendado = item.precioRecomendado ?? null;
    this.formCategoria      = item.categoria || '';
    this.formTipoTerapiaId  = item.tipoTerapia?.id ?? null;
    this.formTotalSesiones  = item.totalSesiones ?? null;
    this.formPrecioTotal    = item.precioTotal ?? null;
    this.formCuentaEnCaja   = item.cuentaEnCaja ?? true;
    this.modalAbierto     = true;
  }

  /** Si el tipo de terapia elegido ya tiene área propia, la sugiere — sigue siendo editable a mano. */
  onTipoTerapiaPaqueteChange(): void {
    const tipo = this.tiposTerapia.find(t => t.id === this.formTipoTerapiaId);
    if (tipo?.area?.id) this.formAreaId = tipo.area.id;
  }

  cerrarModal(): void { this.modalAbierto = false; }

  guardar(form: NgForm): void {
    if (form.invalid) { form.control.markAllAsTouched(); return; }
    this.guardando = true;
    const tab  = this.tabActivo;
    const body = this.buildBody();
    const esEdicion = !!this.editandoItem;
    const op$ = esEdicion
      ? this.api.put<CatalogItem>(`${tab.path}/${this.editandoItem!.id}`, body)
      : this.api.post<CatalogItem>(tab.path, body);
    op$.subscribe({
      next: () => {
        this.toast.success(esEdicion ? `${tab.label} actualizado correctamente` : `${tab.label} creado correctamente`);
        this.cerrarModal(); this.recargarTab(tab); this.guardando = false;
      },
      error: () => { this.toast.error(`Error al guardar en ${tab.label}`); this.guardando = false; }
    });
  }

  abrirEliminar(item: CatalogItem): void {
    if (!this.puedeEliminar) return;
    this.itemAEliminar = item; this.modalEliminar = true;
  }
  cerrarEliminar(): void { this.modalEliminar = false; this.itemAEliminar = null; }

  /**
   * "Eliminar" da de baja. Nunca borro de verdad, aunque lo pareciera.
   *
   * El boton llamaba a DELETE y el servidor hacia un borrado fisico. Como las dieciseis tablas de
   * catalogo estan apuntadas por alguna llave foranea que bloquea, el borrado fallaba en cuanto
   * la fila se habia usado una sola vez, y aqui se tragaba el motivo y escribia "Error al
   * eliminar" — que es lo unico que se veia en pantalla. El unico caso en que funcionaba era el
   * de la fila que nunca se uso, y ahi la destruia sin vuelta atras.
   *
   * Ahora el servidor apaga `activo` y el mensaje que manda cuando se niega (una fila que es
   * parte de la maquinaria del sistema) llega entero.
   */
  darDeBaja(): void {
    if (!this.itemAEliminar?.id) return;
    const volviendo = this.reactivando;
    const nombre = this.itemAEliminar.nombre;
    this.eliminando = true;
    const tab = this.tabActivo;
    const op$: Observable<unknown> = volviendo
      // Reactivar es la edicion de siempre con la bandera arriba: no hay endpoint aparte.
      ? this.api.put<CatalogItem>(`${tab.path}/${this.itemAEliminar.id}`, { ...this.itemAEliminar, activo: true })
      : this.api.delete<void>(`${tab.path}/${this.itemAEliminar.id}`);
    op$.subscribe({
      next: () => {
        this.toast.success(volviendo ? `${nombre} vuelve a estar disponible` : `${nombre} queda de baja`);
        this.cerrarEliminar(); this.recargarTab(tab); this.eliminando = false;
      },
      error: (err: unknown) => {
        this.toast.error(mensajeDeError(err, volviendo ? 'No se pudo reactivar' : 'No se pudo dar de baja'));
        this.eliminando = false;
      }
    });
  }

  private buildBody(): Record<string, unknown> {
    const base: Record<string, unknown> = {
      nombre: this.formNombre,
      activo: this.formActivo,
    };
    if (this.tieneKey && this.formKey) base['key'] = this.formKey;
    if (this.esMetodoPago) base['cuentaEnCaja'] = this.formCuentaEnCaja;

    if (this.esEstado) {
      base['colorHex'] = this.formColorHex;
    } else if (this.esMoneda) {
      base['codigo']  = this.formCodigo;
      base['simbolo'] = this.formSimbolo;
    } else if (this.esTerapia) {
      if (this.formKey) base['key'] = this.formKey;
      base['duracionMinutos']   = this.formDuracion;
      base['maxPacientes']      = this.formMaxPacientes;
      base['area']              = this.formAreaId ? { id: this.formAreaId } : null;
      base['especialidad']      = this.formEspecialidadId ? { id: this.formEspecialidadId } : null;
      base['sesionesSugeridas'] = this.formSesiones || null;
      base['comentario']        = this.formComentario || null;
      base['precioRecomendado'] = this.formPrecioRecomendado || null;
    } else if (this.esPaquete) {
      base['categoria']      = this.formCategoria || null;
      base['area']           = this.formAreaId ? { id: this.formAreaId } : null;
      base['especialidad']   = this.formEspecialidadId ? { id: this.formEspecialidadId } : null;
      base['tipoTerapia']    = this.formTipoTerapiaId ? { id: this.formTipoTerapiaId } : null;
      base['totalSesiones']  = this.formTotalSesiones;
      base['precioTotal']    = this.formPrecioTotal;
    }
    return base;
  }

  private recargarTab(tab: CatalogoTab): void {
    tab.cargado = false;
    this.cargarTab(tab);
    // El resto de la app puede tener este catálogo cacheado (CatalogService) — se invalida para
    // que el próximo que lo pida traiga la versión recién guardada, no la vieja en memoria.
    this.catalogService.invalidate(tab.path);
  }
  /**
   * Trae la ultima version publicada y recarga.
   *
   * Un boton no puede borrar la cache del navegador —no existe esa API—, pero si limpia el
   * almacenamiento de la app y fuerza la recarga, que es lo que en la practica hacia falta.
   * La sesion no se toca: el token vive en localStorage y borrarlo echaria fuera a todos.
   */
  actualizandoApp = false;

  actualizarApp(): void {
    this.actualizandoApp = true;
    this.versionService.actualizar();
  }
}
