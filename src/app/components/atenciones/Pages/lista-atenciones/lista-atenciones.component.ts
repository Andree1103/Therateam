import { Component, OnInit } from '@angular/core';
import { CitaService } from '../../../citas/Services/cita.service';
import { Cita } from '../../../citas/Models/cita.model';
import { AtencionClinicaService } from '../../../atencion-clinica/Services/atencion.service';
import { AtencionClinica } from '../../../atencion-clinica/Models/atencion.model';
import { CatalogService } from '../../../../core/services/catalog.service';
import { CatalogItem } from '../../../../core/models/catalog.model';
import { ExcelExportService } from '../../../../core/services/excel-export.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../auth/Services/auth.service';
import { TerapeutaService } from '../../../terapeutas/Services/terapeuta.service';
import { Terapeuta, terapeutaNombre } from '../../../terapeutas/Models/terapeuta.model';
import { TipoTerapia } from '../../../citas/Models/cita.model';
import { horaAmPm, fechaHoraAmPm } from '../../../../core/utils/formato-hora';
import { mensajeDeError } from '../../../../core/http-error';

@Component({
  selector: 'app-lista-atenciones',
  templateUrl: './lista-atenciones.component.html',
  styleUrls: ['./lista-atenciones.component.css']
})
export class ListaAtencionesComponent implements OnInit {
  /** Exportar a Excel se habilita por ROL (Seguridad > Roles). */
  get puedeExportar(): boolean { return this.authService.puedeExportar(); }


  atenciones: Cita[] = [];
  loading = false;
  exportando = false;

  areas: CatalogItem[] = [];

  // ── Búsqueda vs. filtro aplicado — igual patrón que el resto de listados: solo se
  //    aplica al hacer clic en "Buscar" (o Enter), nunca mientras se tipea/selecciona. ──
  busquedaPaciente = '';
  busquedaTerapeuta = '';
  busquedaAreaId: number | null = null;
  busquedaMetodoId: number | null = null;
  busquedaFechaDesde = '';
  busquedaFechaHasta = '';
  /**
   * Que paso con la cita. 'TODOS' trae tambien las que nadie marco.
   *
   * «Sin marca» no es un estado del catalogo: es una cita que sigue Programada cuando su hora
   * ya paso. Hasta ahora esta pantalla solo pedia ASISTIDA y NO_ASISTIO, asi que esas citas no
   * salian en ninguna fila de ningun listado — ni como atendidas ni como inasistencias. No se
   * las daba por ausentes: simplemente desaparecian, y nadie se enteraba de que a la encargada
   * se le habia pasado marcarlas.
   */
  busquedaResultado: 'TODOS' | 'SIN_MARCA' | 'NO_ASISTIO' | 'ASISTIDA' = 'TODOS';

  filtroPaciente = '';
  filtroTerapeuta = '';
  filtroAreaId: number | null = null;
  filtroMetodoId: number | null = null;
  filtroFechaDesde = '';
  filtroFechaHasta = '';
  filtroResultado: 'TODOS' | 'SIN_MARCA' | 'NO_ASISTIO' | 'ASISTIDA' = 'TODOS';

  // ── Rango de exportacion ──────────────────────────────────────────────────
  // Va aparte del filtro de la lista a proposito: lo que se exporta casi nunca es lo que se
  // esta mirando —se mira un dia y se exporta el mes— y atar las dos cosas obligaba a cambiar
  // la pantalla para bajar un Excel, y a devolverla despues.
  mostrarRangoExport = false;
  exportDesde = '';
  exportHasta = '';

  paginaActual = 0;
  tamanioPagina = 20;
  totalElementos = 0;
  totalPaginas = 0;

  // ── Ordenamiento personalizado (server-side, vía Pageable de Spring) ───────
  // 'metodoPago' no es un campo de Cita sino del ultimo pago: el backend lo traduce al
  // alias del JOIN para poder ordenar en servidor (y no solo la pagina visible).
  /**
   * Por defecto se ordena por lo ULTIMO REGISTRADO, no por la fecha de la cita.
   *
   * Ordenar por fecha de cita ponia arriba las citas FUTURAS ya marcadas (esta pantalla lista
   * citas atendidas y no asistidas, y nada impide marcar una de la semana que viene), asi que
   * lo que acababas de registrar hoy quedaba enterrado entre fechas de otros meses.
   *
   * Se ordena por ac.createdAt, la fecha en que se anoto la atencion o la inasistencia. Las
   * citas marcadas antes de que existiera ese registro no tienen fila en atencion_clinica y
   * quedan en NULL; el backend las manda al final (ver conNulosAlFinal en CitaController),
   * porque Postgres por defecto las pondria justo delante en orden descendente.
   */
  ordenarPor: 'ac.createdAt' | 'fechaInicio' | 'paciente.nombre' | 'terapeuta.usuario.nombre' | 'estadoPago.key' | 'precio' | 'metodoPago' | 'estado.key' = 'ac.createdAt';
  direccionOrden: 'asc' | 'desc' = 'desc';

  // ── Modal de detalle de atención (solo lectura) ─────────────────────────────
  modalAbierto = false;
  cargandoDetalle = false;
  citaSeleccionada: Cita | null = null;
  atencionDetalle: AtencionClinica | null = null;

  constructor(
    private citaService: CitaService,
    private atencionService: AtencionClinicaService,
    private catalogService: CatalogService,
    private excelExportService: ExcelExportService,
    private authService: AuthService,
    private terapeutaService: TerapeutaService,
    private toast: ToastService
  ) {}

  ngOnInit(): void {
    this.catalogService.getAreas().subscribe(d => this.areas = d);
    // Los métodos de pago los necesita el filtro, que ve todo el mundo.
    this.catalogService.getMetodosPago().subscribe(m => this.metodosPago = m);
    // Terapeutas y tipos solo los usa el modal de corrección, que no todos los roles ven.
    if (this.puedeCorregir) {
      this.terapeutaService.getAll().subscribe(t => this.terapeutas = t);
      this.citaService.getTiposTerapiaFromApi().subscribe(t => this.tiposTerapia = t);
    }
    this.cargar();
  }

  // ── Corrección administrativa de una atención ──────────────────────────────
  // Arreglar una carga mal hecha (terapeuta o tipo equivocado, precio mal tipeado, pago
  // registrado con otro método). Va por un endpoint aparte del PUT normal, que sigue
  // prohibiendo estos cambios en una cita atendida, y exige el permiso del rol.

  /** Corregir atenciones se habilita por ROL (Seguridad > Roles) — antes era solo ADMIN. */
  get puedeCorregir(): boolean { return this.authService.puedeCorregirAtencion(); }

  terapeutas: Terapeuta[] = [];
  tiposTerapia: TipoTerapia[] = [];
  metodosPago: CatalogItem[] = [];

  modalCorreccion = false;
  guardandoCorreccion = false;
  citaCorrigiendo: Cita | null = null;
  corrTerapeutaId: number | null = null;
  corrTipoKey = '';
  corrPrecio: number | null = null;
  corrMetodoId: number | null = null;
  corrMotivo = '';

  nombreTerapeuta = terapeutaNombre;

  abrirCorreccion(c: Cita, e: Event): void {
    e.stopPropagation();
    if (!this.puedeCorregir) return;
    this.citaCorrigiendo = c;
    this.corrTerapeutaId = c.terapeuta_id != null ? Number(c.terapeuta_id) : null;
    this.corrTipoKey = (c.tipo_terapia_key ?? '').toUpperCase();
    this.corrPrecio = c.precio ?? null;
    this.corrMetodoId = this.metodosPago.find(m => m.nombre === c.metodo_pago_nombre)?.id ?? null;
    this.corrMotivo = '';
    this.modalCorreccion = true;
  }

  cerrarCorreccion(): void { this.modalCorreccion = false; this.citaCorrigiendo = null; }

  /** Solo se manda lo que realmente cambio: asi el backend no registra ruido en el historial. */
  guardarCorreccion(): void {
    const c = this.citaCorrigiendo;
    if (!c?.id) return;

    const metodoActualId = this.metodosPago.find(m => m.nombre === c.metodo_pago_nombre)?.id ?? null;
    const cambios = {
      terapeutaId:    this.corrTerapeutaId !== (c.terapeuta_id != null ? Number(c.terapeuta_id) : null) ? this.corrTerapeutaId : null,
      tipoTerapiaKey: this.corrTipoKey && this.corrTipoKey !== (c.tipo_terapia_key ?? '').toUpperCase() ? this.corrTipoKey : null,
      precio:         this.corrPrecio != null && this.corrPrecio !== (c.precio ?? null) ? this.corrPrecio : null,
      metodoPagoId:   this.corrMetodoId != null && this.corrMetodoId !== metodoActualId ? this.corrMetodoId : null,
      motivo:         this.corrMotivo,
    };

    const hayCambios = cambios.terapeutaId != null || cambios.tipoTerapiaKey != null
                    || cambios.precio != null || cambios.metodoPagoId != null;
    if (!hayCambios) { this.toast.warning('No cambiaste nada'); return; }

    this.guardandoCorreccion = true;
    this.citaService.corregirAtencion(c.id, cambios).subscribe({
      next: () => {
        this.toast.success('Atención corregida');
        this.guardandoCorreccion = false;
        this.modalCorreccion = false;
        this.cargar();
      },
      error: err => {
        this.guardandoCorreccion = false;
        this.toast.error(mensajeDeError(err, 'No se pudo corregir la atención'));
      }
    });
  }

  /**
   * Que paso con esta cita, en una palabra.
   *
   * Tres resultados, no dos: «Sin marca» es la que ya paso y nadie toco. Antes esa fila no
   * existia —la pantalla solo pedia atendidas e inasistencias—, asi que un olvido de la
   * encargada no se veia en ningun sitio.
   */
  resultadoDe(c: Cita): 'Sin marca' | 'No asistió' | 'Atendida' {
    if (c.estado === 'NO_ASISTIO') return 'No asistió';
    if (c.estado === 'ASISTIDA') return 'Atendida';
    return 'Sin marca';
  }

  esSinMarca(c: Cita): boolean { return this.resultadoDe(c) === 'Sin marca'; }

  /**
   * Sin marca, pero alguien ya la reviso y dejo constancia.
   *
   * Es la distincion que hacia falta para que el repaso del mes avanzara. Las dos filas se veian
   * identicas —"Sin marca"— tanto si nadie la habia mirado nunca como si ya se habia revisado sin
   * poder reconstruir que paso, asi que cada repaso volvia a empezar por las mismas citas.
   *
   * Se sabe por fecha_registro, que es cuando se anoto el resultado: una cita sin marcar que
   * ademas tiene fecha de registro solo puede tener una fila "no se marco" (ver
   * AtencionClinica#tipo en el backend).
   */
  yaRevisadaSinMarca(c: Cita): boolean {
    return this.esSinMarca(c) && !!c.fecha_registro;
  }

  private buildFiltros() {
    // Tambien las inasistencias: son parte de lo que paso con las citas del dia, y verlas junto
    // a las atendidas es lo que permite contarlas y hablar con el paciente. Y las que nadie
    // marco, que son las que de verdad hay que ir a resolver.
    const porResultado: Record<string, { estadoKey?: string; sinMarca?: boolean }> = {
      TODOS:      { estadoKey: 'ASISTIDA,NO_ASISTIO', sinMarca: true },
      // Sin estadoKey: el parametro sinMarca es el que las trae, y mandar uno ademas las
      // sumaria en vez de acotarlas.
      SIN_MARCA:  { sinMarca: true },
      NO_ASISTIO: { estadoKey: 'NO_ASISTIO' },
      ASISTIDA:   { estadoKey: 'ASISTIDA' },
    };
    const cual = porResultado[this.filtroResultado] ?? porResultado['TODOS'];
    return {
      ...cual,
      paciente: this.filtroPaciente || undefined,
      terapeuta: this.filtroTerapeuta || undefined,
      areaId: this.filtroAreaId,
      metodoPagoId: this.filtroMetodoId,
      fechaInicio: this.filtroFechaDesde ? new Date(`${this.filtroFechaDesde}T00:00:00`) : undefined,
      fechaFin: this.filtroFechaHasta ? new Date(`${this.filtroFechaHasta}T23:59:59`) : undefined,
    };
  }

  cargar(): void {
    this.loading = true;
    const sort = `${this.ordenarPor},${this.direccionOrden}`;
    this.citaService.getFiltroPaged(this.paginaActual, this.tamanioPagina, this.buildFiltros(), sort).subscribe({
      next: res => {
        this.atenciones = res.content;
        this.totalElementos = res.totalElements;
        this.totalPaginas = res.totalPages;
        this.loading = false;
      },
      error: () => { this.loading = false; this.toast.error('Error al cargar las atenciones'); }
    });
  }

  /** Clic en un encabezado de columna: si ya se estaba ordenando por esa columna invierte la
   *  dirección, si no, la elige y arranca ascendente. */
  ordenarPorColumna(campo: typeof this.ordenarPor): void {
    if (this.ordenarPor === campo) {
      this.direccionOrden = this.direccionOrden === 'asc' ? 'desc' : 'asc';
    } else {
      this.ordenarPor = campo;
      this.direccionOrden = 'asc';
    }
    this.paginaActual = 0;
    this.cargar();
  }

  iconoOrden(campo: typeof this.ordenarPor): string {
    if (this.ordenarPor !== campo) return '';
    return this.direccionOrden === 'asc' ? '▲' : '▼';
  }

  buscar(): void {
    this.filtroPaciente = this.busquedaPaciente.trim();
    this.filtroTerapeuta = this.busquedaTerapeuta.trim();
    this.filtroAreaId = this.busquedaAreaId;
    this.filtroMetodoId = this.busquedaMetodoId;
    this.filtroFechaDesde = this.busquedaFechaDesde;
    this.filtroFechaHasta = this.busquedaFechaHasta;
    this.filtroResultado = this.busquedaResultado;
    this.paginaActual = 0;
    this.cargar();
  }

  limpiarFiltros(): void {
    this.busquedaPaciente = ''; this.busquedaTerapeuta = ''; this.busquedaAreaId = null; this.busquedaMetodoId = null;
    this.busquedaFechaDesde = ''; this.busquedaFechaHasta = ''; this.busquedaResultado = 'TODOS';
    this.filtroPaciente = ''; this.filtroTerapeuta = ''; this.filtroAreaId = null; this.filtroMetodoId = null;
    this.filtroFechaDesde = ''; this.filtroFechaHasta = ''; this.filtroResultado = 'TODOS';
    this.paginaActual = 0;
    this.cargar();
  }

  get hayFiltrosActivos(): boolean {
    return !!(this.filtroPaciente || this.filtroTerapeuta || this.filtroAreaId || this.filtroMetodoId
           || this.filtroFechaDesde || this.filtroFechaHasta || this.filtroResultado !== 'TODOS');
  }

  irAPagina(p: number): void {
    if (p < 0 || p >= this.totalPaginas || p === this.paginaActual) return;
    this.paginaActual = p;
    this.cargar();
  }

  verDetalle(c: Cita): void {
    this.citaSeleccionada = c;
    this.atencionDetalle = null;
    this.modalAbierto = true;
    this.cargandoDetalle = true;
    this.atencionService.getByCita(Number(c.id)).subscribe({
      next: a => { this.atencionDetalle = a; this.cargandoDetalle = false; },
      error: () => { this.cargandoDetalle = false; }
    });
  }

  cerrarDetalle(): void {
    this.modalAbierto = false;
    this.citaSeleccionada = null;
    this.atencionDetalle = null;
  }

  /** Abre el selector, proponiendo el rango que ya este filtrado en la lista. */
  abrirRangoExport(): void {
    if (!this.exportDesde) this.exportDesde = this.filtroFechaDesde;
    if (!this.exportHasta) this.exportHasta = this.filtroFechaHasta;
    this.mostrarRangoExport = true;
  }

  cerrarRangoExport(): void { this.mostrarRangoExport = false; }

  /**
   * Exporta TODAS las atenciones del rango elegido que cumplen los demas filtros (no solo la
   * pagina visible). Si no se elige rango, salen todas: vaciar las dos fechas es la forma de
   * pedir el historico completo.
   */
  exportarExcel(): void {
    if (this.exportDesde && this.exportHasta && this.exportHasta < this.exportDesde) {
      this.toast.warning('La fecha inicial no puede ser posterior a la final');
      return;
    }
    this.mostrarRangoExport = false;
    this.exportando = true;
    const filtros = {
      ...this.buildFiltros(),
      fechaInicio: this.exportDesde ? new Date(`${this.exportDesde}T00:00:00`) : undefined,
      fechaFin:    this.exportHasta ? new Date(`${this.exportHasta}T23:59:59`) : undefined,
    };
    this.citaService.getTodoFiltrado(filtros).subscribe({
      next: atenciones => {
        this.exportando = false;
        if (atenciones.length === 0) { this.toast.warning('No hay atenciones para exportar en ese rango'); return; }
        const filas = atenciones.map(c => ({
          // El Excel sigue el mismo orden y las mismas columnas que la pantalla.
          'Registrada': fechaHoraAmPm(c.fecha_registro),
          'Fecha de la cita': new Date(c.fecha_inicio).toLocaleDateString('es-PE'),
          'Hora': horaAmPm(c.fecha_inicio),
          'Paciente': `${c.paciente_nombre ?? ''} ${c.paciente_apellido ?? ''}`.trim(),
          'DNI': c.paciente_dni ?? '',
          'Terapeuta': c.terapeuta_nombre ?? '',
          'Tipo de terapia': c.tipo_terapia_nombre ?? '',
          'Precio (S/)': c.precio ?? '',
          'Estado de pago': c.estado_pago_nombre ?? '',
          'Medio de pago': c.metodo_pago_nombre ?? '',
          'Estado de cita': c.estado_nombre ?? c.estado ?? '',
          'Resultado': this.resultadoDe(c),
          'Motivo de inasistencia': c.estado === 'NO_ASISTIO' ? (c.motivo_estado ?? '') : '',
          'Hubo devolución': c.estado === 'NO_ASISTIO' ? (c.con_devolucion ? 'Sí' : 'No') : '',
          'Devuelto (S/)': c.con_devolucion ? (c.monto_devuelto ?? 0) : '',
          'Paquete': c.tratamiento_nombre ?? '',
          // Tres personas distintas pueden aparecer aqui: quien agendo la cita, quien la toco
          // por ultima vez, y quien registro la atencion. Antes solo salia la primera, que es la
          // menos util cuando lo que se revisa es la atencion.
          'Usuario creación de la cita': c.usuario_creacion_nombre ?? '',
          'Última edición de la cita': c.usuario_modificacion_nombre ?? '',
          'Atención registrada por': c.usuario_atencion_nombre ?? '',
        }));
        this.excelExportService.exportar(filas, 'atenciones');
      },
      error: () => { this.exportando = false; this.toast.error('Error al exportar las atenciones'); }
    });
  }
}
