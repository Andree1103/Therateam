import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subject, Subscription, forkJoin, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { NgForm } from '@angular/forms';
import { PagoService, PagoFiltros } from '../../Services/pago.service';
import { PacienteService } from '../../../pacientes/Services/paciente.service';
import { CitaService } from '../../../citas/Services/cita.service';
import { CajaService } from '../../../caja/Services/caja.service';
import { TratamientoService } from '../../../tratamientos/Services/tratamiento.service';
import { CatalogService } from '../../../../core/services/catalog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ExcelExportService } from '../../../../core/services/excel-export.service';
import { Pago, PagoForm, TratamientoBasico } from '../../Models/pago.model';
import { Paciente } from '../../../pacientes/Models/paciente.model';
import { Cita } from '../../../citas/Models/cita.model';
import { CatalogItem, elegibles } from '../../../../core/models/catalog.model';
import { AuthService } from '../../../auth/Services/auth.service';
import { fechaHoraAmPm } from '../../../../core/utils/formato-hora';
import { tieneDeuda } from '../../../../core/utils/estado-pago';
import { fechaHoraCortaConDia } from '../../../../core/utils/fecha';
import { sePuedeCobrar } from '../../../../core/utils/estado-cita';
import { mensajeDeError } from '../../../../core/http-error';

@Component({
  selector: 'app-lista-pagos',
  templateUrl: './lista-pagos.component.html',
  styleUrls: ['./lista-pagos.component.css']
})
export class ListaPagosComponent implements OnInit, OnDestroy {
  /**
   * Para los desplegables: un catalogo dado de baja no se ofrece para trabajo nuevo, pero si ya
   * estaba puesto en la ficha que se esta editando se deja pasar, o guardar lo borraria. Los
   * buscadores de arriba NO lo usan: ahi hace falta poder filtrar por lo retirado.
   */
  readonly elegibles = elegibles;

  /** Exportar a Excel se habilita por ROL (Seguridad > Roles). */
  get puedeExportar(): boolean { return this.authService.puedeExportar(); }


  pagos: Pago[] = [];
  loading = false;
  guardando = false;
  eliminando = false;
  cargandoTratamientos = false;

  filtroPaciente = '';
  filtroReferencia = '';
  filtroMetodoId: number | null = null;
  filtroTienePaquete = '';   // '' | 'true' | 'false'
  filtroMontoMin: number | null = null;
  filtroMontoMax: number | null = null;
  filtroFechaDesde = '';     // yyyy-MM-dd (input date)
  filtroFechaHasta = '';

  // ── Paginación server-side ───────────────────────────────────────────────
  readonly tamanioPaginaOpciones = [5, 10, 15, 20];
  paginaActual = 0;
  tamanioPagina = 10;
  totalElementos = 0;
  totalPaginas = 0;

  modalAbierto = false;
  formData: PagoForm = this.emptyForm();

  pagoAEliminar: Pago | null = null;
  /** Por que se elimina. Obligatorio — viaja al historial del saldo y al libro. */
  motivoEliminar = '';
  modalEliminar = false;

  pacientes: Paciente[] = [];
  tratamientos: TratamientoBasico[] = [];
  citasPendientes: Cita[] = [];
  cargandoCitas = false;
  metodosPago: CatalogItem[] = [];

  // ── Sesiones faltantes del paquete elegido (evita cobrar contra citas que no existen) ────
  sesionesCreadasTratamiento: number | null = null;
  cargandoSesionesTratamiento = false;

  // ── Buscador de paciente (por nombre o DNI) ───────────────────────────────
  // Busca CONTRA EL SERVIDOR, no sobre una lista precargada. Antes se traian los
  // pacientes con size=1000 y se filtraba en el navegador: con una base de miles,
  // los que quedaban fuera de esos 1000 eran imposibles de encontrar aca.
  pacienteBusqueda = '';
  pacienteDropdownAbierto = false;
  buscandoPacientes = false;
  private readonly busquedaPaciente$ = new Subject<string>();
  private subBusqueda?: Subscription;

  /** Cuantos sugeridos se muestran de una vez — el resto se acota escribiendo mas. */
  private readonly LIMITE_SUGERENCIAS = 20;

  get total() { return this.totalElementos; }

  /** El elegido se guarda aparte: ya no se puede resolver contra una lista completa en memoria. */
  pacienteElegido: Paciente | null = null;

  get pacienteSeleccionado(): Paciente | null {
    return this.pacienteElegido;
  }

  /** Lo que devolvio el servidor para lo que se esta escribiendo. */
  get pacientesFiltrados(): Paciente[] { return this.pacientes; }

  get tratamientoSeleccionado(): TratamientoBasico | null {
    return this.tratamientos.find(t => t.id === this.formData.tratamientoId) ?? null;
  }

  get citaSeleccionada(): Cita | null {
    if (this.formData.citaId == null) return null;
    return this.citasPendientes.find(c => String(c.id) === String(this.formData.citaId)) ?? null;
  }

  /**
   * El terapeuta al que corresponde este cobro.
   *
   * Sale del paquete o de la cita que se esté cobrando — un pago no elige terapeuta por su
   * cuenta, lo hereda de lo que cubre. Se enseña como un dato propio del formulario y no solo
   * dentro del texto del desplegable: al registrar el pago hay que poder ver de quién es la
   * plata sin volver a abrir la lista.
   */
  get terapeutaDelCobro(): string | null {
    if (this.conceptoPago === 'paquete') return this.tratamientoSeleccionado?.terapeutaNombre || null;
    if (this.conceptoPago === 'cita')    return this.citaSeleccionada?.terapeuta_nombre || null;
    return null;
  }

  /** Y qué terapia es, que es lo que distingue dos citas del mismo terapeuta el mismo día. */
  get terapiaDelCobro(): string | null {
    if (this.conceptoPago === 'paquete') return this.tratamientoSeleccionado?.tipoTerapiaNombre || null;
    if (this.conceptoPago === 'cita')    return this.citaSeleccionada?.tipo_terapia_nombre || null;
    return null;
  }

  /** Lo que le falta por cobrar a un paquete. Sin esto no se podia filtrar la lista. */
  deudaPaquete(t: { montoTotal?: number; totalCobrado?: number }): number {
    return Math.max(0, (t.montoTotal ?? 0) - (t.totalCobrado ?? 0));
  }

  /** Lo que le falta por cobrar a una cita suelta: el precio menos lo ya abonado. */
  deudaCita(c: { precio?: number | null; monto_pagado?: number | null }): number {
    return Math.max(0, (c.precio ?? 0) - (c.monto_pagado ?? 0));
  }

  /** true si la cita ya tiene algo abonado — se marca para no confundirla con una sin pagar. */
  esPagoParcial(c: { precio?: number | null; monto_pagado?: number | null }): boolean {
    return (c.monto_pagado ?? 0) > 0 && this.deudaCita(c) > 0;
  }

  /**
   * Lo que se debe del paquete: total menos lo ya cobrado. El saldo NO entra aqui.
   *
   * Antes restaba tambien el saldo a favor, y entonces el saldo se descontaba dos veces —una en
   * esta cifra y otra en aCobrarConSaldo—. Con un paquete de S/ 235 sin cobrar y S/ 50 a favor,
   * la pantalla proponia cobrar S/ 135 en vez de S/ 185: se le dejaban de cobrar 50 soles.
   * Deuda y saldo son dos cosas; mezclarlas en un solo numero es lo que las descuadraba.
   */
  get restantePaquete(): number {
    const t = this.tratamientoSeleccionado;
    if (!t) return 0;
    return Math.max(0, (t.montoTotal ?? 0) - (t.totalCobrado ?? 0));
  }

  /** Lo que falta para cubrir el precio de la cita suelta seleccionada. */
  get restanteCita(): number {
    const c = this.citaSeleccionada;
    if (!c) return 0;
    return Math.max(0, (c.precio ?? 0) - (c.monto_pagado ?? 0));
  }

  // ── Saldo a favor del paciente ────────────────────────────────────────────
  // El backend siempre descuenta el saldo antes de pedir dinero nuevo, pero esta pantalla no lo
  // mostraba ni lo restaba del monto sugerido: al cobrar una cita ya creada proponía el precio
  // completo, así que se le volvía a cobrar al paciente y el saldo se quedaba sin usar.
  /**
   * Que se esta cobrando. null hasta que se elige, a proposito: el adelanto era antes el
   * resultado de NO elegir nada, y asi se creaban saldos sin querer.
   */
  conceptoPago: 'cita' | 'paquete' | 'adelanto' | null = null;

  elegirConcepto(c: 'cita' | 'paquete' | 'adelanto'): void {
    this.conceptoPago = c;
    // Cambiar de concepto limpia el anterior: son excluyentes y dejar el id viejo colgando
    // mandaba el cobro al sitio equivocado.
    if (c !== 'paquete') { this.formData.tratamientoId = null; }
    if (c !== 'cita')    { this.formData.citaId = null; }
  }

  pacienteSaldoAFavor = 0;

  /** Relee del servidor el saldo del paciente elegido: al abrir el modal y tras cada cobro. */
  private releerSaldoDelPaciente(): void {
    const id = this.formData?.pacienteId;
    if (!id) { this.pacienteSaldoAFavor = 0; return; }
    this.pacienteService.getById(id).subscribe({
      next: p => this.pacienteSaldoAFavor = p.saldoAFavor ?? 0,
      error: () => { this.pacienteSaldoAFavor = 0; }
    });
  }

  /**
   * Si este cobro usa el saldo a favor del paciente.
   *
   * Viene marcado porque es lo que la pantalla venia haciendo y lo que se espera casi siempre.
   * Lo que no habia era forma de decir que NO: el saldo se gastaba igual, y en un paquete de
   * S/ 235 un cobro registrado de S/ 45 se llevaba por delante los S/ 190 que el paciente
   * tenia guardados, dejando todo saldado. Ahora es una decision, no un automatismo.
   */
  usarSaldoAFavor = true;

  /** La deuda del concepto elegido (cita o paquete). Un adelanto no tiene deuda que cubrir. */
  private get deudaDelConcepto(): number {
    return this.formData.citaId ? this.restanteCita
         : this.formData.tratamientoId ? this.restantePaquete : 0;
  }

  /** La fecha de una cita en el desplegable, con su dia de la semana. */
  conDia(f?: string | Date | null): string { return fechaHoraCortaConDia(f); }

  /** Lo que el saldo puede cubrir del concepto elegido. */
  get saldoAplicable(): number {
    if (!this.usarSaldoAFavor) return 0;
    return Math.min(this.pacienteSaldoAFavor, this.deudaDelConcepto);
  }

  /** Lo que de verdad hay que cobrar hoy, ya descontado el saldo. */
  get aCobrarConSaldo(): number {
    return Math.max(0, this.deudaDelConcepto - this.saldoAplicable);
  }

  /** Al marcar o desmarcar, el importe sugerido tiene que seguir: si no, queda el de antes. */
  alternarUsoDelSaldo(): void {
    this.usarSaldoAFavor = !this.usarSaldoAFavor;
    if (this.deudaDelConcepto > 0) this.formData.montoRecibido = this.aCobrarConSaldo;
  }

  usarMontoPaquete(): void {
    this.formData.montoRecibido = this.aCobrarConSaldo;
  }

  usarMontoCita(): void {
    this.formData.montoRecibido = this.aCobrarConSaldo;
  }

  exportando = false;

  constructor(
    private pagoService: PagoService,
    private pacienteService: PacienteService,
    private citaService: CitaService,
    private tratamientoService: TratamientoService,
    private catalogService: CatalogService,
    private toast: ToastService,
    private authService: AuthService,
    private excelExportService: ExcelExportService,
    private cajaService: CajaService,
    private router: Router
  ) {}

  /** Exporta TODOS los pagos que cumplen los filtros activos (no solo la página visible). */
  exportandoSaldos = false;

  /**
   * Los pacientes que tienen saldo a favor sin consumir.
   *
   * No sale de los pagos: un paciente con saldo puede no tener ningun pago reciente, y su
   * credito viene de un adelanto, de una anulacion o de un cobro de mas. La lista se pide al
   * mismo endpoint que alimenta Adelantos, para que las dos digan lo mismo.
   */
  exportarPacientesConSaldo(): void {
    this.exportandoSaldos = true;
    this.pacienteService.getTodosLosAdelantos().subscribe({
      next: conSaldo => {
        this.exportandoSaldos = false;
        if (conSaldo.length === 0) { this.toast.warning('Ningún paciente tiene saldo a favor'); return; }
        const filas = conSaldo
          .slice()
          .sort((a, b) => (b.saldoAFavor ?? 0) - (a.saldoAFavor ?? 0))
          .map(p => ({
            'Paciente': `${p.nombre ?? ''} ${p.apellido ?? ''}`.trim(),
            'DNI': p.dni ?? '',
            'Teléfono': p.telefono ?? '',
            'Correo': p.correo ?? '',
            'Saldo a favor (S/)': p.saldoAFavor ?? 0,
          }));
        const total = filas.reduce((t, f) => t + Number(f['Saldo a favor (S/)']), 0);
        // El total va como una fila mas: quien abre esto quiere saber cuanto dinero de pacientes
        // tiene la clinica sin consumir, y sumarlo a mano en Excel es un paso de mas.
        filas.push({ 'Paciente': 'TOTAL', 'DNI': '', 'Teléfono': '', 'Correo': '',
                     'Saldo a favor (S/)': Number(total.toFixed(2)) });
        this.excelExportService.exportar(filas, 'saldos_a_favor');
      },
      error: () => { this.exportandoSaldos = false; this.toast.error('No se pudieron cargar los saldos a favor'); }
    });
  }

  exportarExcel(): void {
    this.exportando = true;
    const filtros: PagoFiltros = {
      paciente: this.filtroPaciente,
      referencia: this.filtroReferencia,
      metodoId: this.filtroMetodoId,
      tienePaquete: this.filtroTienePaquete === '' ? null : this.filtroTienePaquete === 'true',
      montoMin: this.filtroMontoMin,
      montoMax: this.filtroMontoMax,
      fechaInicio: this.filtroFechaDesde ? `${this.filtroFechaDesde}T00:00:00` : undefined,
      fechaFin: this.filtroFechaHasta ? `${this.filtroFechaHasta}T23:59:59` : undefined,
    };
    this.pagoService.getTodoFiltrado(filtros).subscribe({
      next: pagos => {
        this.exportando = false;
        if (pagos.length === 0) { this.toast.warning('No hay pagos para exportar con los filtros actuales'); return; }
        const filas = pagos.map(p => ({
          'Fecha': fechaHoraAmPm(p.fechaPago),
          // El turno, con la MISMA regla que usa Caja. Sin esta columna el Excel traia la hora
          // y cada quien clasificaba a ojo: un pago de las 13:03 parece de la mañana, el corte
          // dice que es de la tarde, y los dos numeros no cuadraban sin que nadie supiera por
          // que. Ahora filtrando por turno y sumando "Suma al arqueo" sale exactamente lo
          // mismo que el cierre de caja.
          'Turno': this.turnoDe(p.fechaPago),
          'Paciente': p.paciente ? `${p.paciente.nombre} ${p.paciente.apellido}` : '',
          'DNI': p.paciente?.dni ?? '',
          'Paquete': p.tratamiento?.nombre ?? '',
          'Terapeuta': p.tratamiento?.terapeutaNombre ?? '',
          'Tipo': p.tratamiento?.tipoTerapiaNombre ?? '',
          'Método de pago': p.metodo?.nombre ?? '',
          'Monto recibido (S/)': p.montoRecibido ?? '',
          // Las tres columnas siguientes existen porque sumar "Monto recibido" NO da el arqueo,
          // y el negocio cuadraba su Excel contra la caja sin saber por que no coincidian. Una
          // devolucion es dinero que SALE (el Excel la sumaba, descuadrando el doble), y un
          // metodo marcado como "no es dinero en caja" no entra al cajon. "Suma al arqueo" ya
          // trae el signo puesto: su total es exactamente el del cierre de caja.
          '¿Entra a caja?': p.esDevolucion ? 'No — es una devolución'
                            : (p.metodo && p.metodo.cuentaEnCaja === false
                                 ? 'No — ese método no es dinero' : 'Sí'),
          'Suma al arqueo (S/)': p.esDevolucion ? -(p.montoRecibido ?? 0)
                                 : (p.metodo && p.metodo.cuentaEnCaja === false
                                      ? 0 : (p.montoRecibido ?? 0)),
          'Monto aplicado (S/)': p.montoAplicado ?? '',
          'Saldo generado (S/)': p.saldoGenerado ?? '',
          'Referencia': p.referencia ?? '',
          'Notas': p.notas ?? '',
          'Usuario creación': p.usuarioCreacionNombre ?? '',
        }));
        this.excelExportService.exportar(filas, 'pagos');
      },
      error: () => { this.exportando = false; this.toast.error('Error al exportar pagos'); }
    });
  }

  /** Cuántas sesiones del paquete elegido todavía no tienen cita creada — pagar contra una
   *  sesión que no existe generaría un cobro sin cita real que lo respalde. */
  get sesionesFaltantesTratamiento(): number {
    const t = this.tratamientoSeleccionado;
    if (!t || this.sesionesCreadasTratamiento == null) return 0;
    return Math.max(0, (t.totalSesiones ?? 0) - this.sesionesCreadasTratamiento);
  }

  get puedeCrear(): boolean { return this.authService.puedeCrear('PAGOS'); }
  get puedeEditar(): boolean { return this.authService.puedeEditar('PAGOS'); }
  get puedeEliminar(): boolean { return this.authService.puedeEliminar('PAGOS'); }

  /**
   * Abre en la agenda la cita que pago este registro.
   *
   * Se navega con el numero en la URL y el buscador de la agenda lo resuelve: asi el amarre
   * funciona igual escribiendolo a mano que llegando desde aqui.
   */
  irACita(citaId: number): void {
    this.router.navigate(['/citas'], { queryParams: { cita: citaId } });
  }

  ngOnInit(): void {
    this.cargar();
    this.catalogService.getMetodosPago().subscribe(d => this.metodosPago = d);
    // La hora de corte decide el turno de cada pago en el Excel. Se lee del servidor y no se
    // escribe aqui: es configurable desde Caja, y dos copias se separarian el dia que cambie.
    this.cajaService.getHoraCorte().subscribe({
      next: (r: { horaCorte: string }) => this.horaCorte = r.horaCorte || this.horaCorte,
      error: () => {}
    });

    // debounce para no pegarle al servidor en cada tecla; switchMap descarta la
    // respuesta de una busqueda vieja si el usuario ya siguio escribiendo.
    this.subBusqueda = this.busquedaPaciente$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(q => {
        this.buscandoPacientes = true;
        const texto = q.trim();
        if (!texto) {
          // Solo activos: a un paciente dado de baja no se le cobra nada nuevo.
          return this.pacienteService.getAllPaged(0, this.LIMITE_SUGERENCIAS, { activo: true }).pipe(
            map(r => r.content ?? []),
            catchError(() => of([] as Paciente[]))
          );
        }
        // Se busca por nombre Y por DNI en paralelo, y se juntan los resultados: el
        // backend combina esos filtros con AND, y no se puede asumir que un documento
        // sea solo digitos — los carnes de extranjeria llevan letras (AN724382).
        const vacio = () => of({ content: [] as Paciente[] } as any);
        return forkJoin([
          this.pacienteService.getAllPaged(0, this.LIMITE_SUGERENCIAS, { nombre: texto, activo: true }).pipe(catchError(vacio)),
          this.pacienteService.getAllPaged(0, this.LIMITE_SUGERENCIAS, { dni: texto, activo: true }).pipe(catchError(vacio)),
        ]).pipe(
          map(([porNombre, porDni]) => {
            const juntos = [...(porNombre.content ?? []), ...(porDni.content ?? [])];
            const vistos = new Set<number>();
            return juntos.filter(p => p.id != null && !vistos.has(p.id) && vistos.add(p.id))
                         .slice(0, this.LIMITE_SUGERENCIAS);
          })
        );
      })
    ).subscribe(lista => {
      this.pacientes = lista;
      this.buscandoPacientes = false;
    });
  }

  ngOnDestroy(): void { this.subBusqueda?.unsubscribe(); }

  cargar(): void {
    this.loading = true;
    const filtros: PagoFiltros = {
      paciente: this.filtroPaciente,
      referencia: this.filtroReferencia,
      metodoId: this.filtroMetodoId,
      tienePaquete: this.filtroTienePaquete === '' ? null : this.filtroTienePaquete === 'true',
      montoMin: this.filtroMontoMin,
      montoMax: this.filtroMontoMax,
      fechaInicio: this.filtroFechaDesde ? `${this.filtroFechaDesde}T00:00:00` : undefined,
      fechaFin: this.filtroFechaHasta ? `${this.filtroFechaHasta}T23:59:59` : undefined,
    };
    this.pagoService.getAllPaged(this.paginaActual, this.tamanioPagina, filtros).subscribe({
      next: res => {
        this.pagos = res.content;
        this.totalElementos = res.totalElements;
        this.totalPaginas = res.totalPages;
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  /** Los filtros solo se aplican al clic en "Buscar" (o Enter) — nunca mientras se tipea/selecciona. */
  buscar(): void {
    this.paginaActual = 0;
    this.cargar();
  }

  limpiarFiltros(): void {
    this.filtroPaciente = '';
    this.filtroReferencia = '';
    this.filtroMetodoId = null;
    this.filtroTienePaquete = '';
    this.filtroMontoMin = null;
    this.filtroMontoMax = null;
    this.filtroFechaDesde = '';
    this.filtroFechaHasta = '';
    this.buscar();
  }

  cambiarTamanioPagina(size: number): void {
    this.tamanioPagina = size;
    this.paginaActual = 0;
    this.cargar();
  }

  irAPagina(p: number): void {
    if (p < 0 || p >= this.totalPaginas || p === this.paginaActual) return;
    this.paginaActual = p;
    this.cargar();
  }

  abrirNuevo(): void {
    if (!this.puedeCrear) return;
    this.formData = this.emptyForm();
    this.pacienteBusqueda = '';
    this.pacienteElegido = null;
    this.pacientes = [];
    this.tratamientos = [];
    this.citasPendientes = [];
    this.sesionesCreadasTratamiento = null;
    this.modalAbierto = true;
  }

  cerrarModal(): void { this.modalAbierto = false; }

  // ── Buscador de paciente ──────────────────────────────────────────────────
  /** Cada tecla invalida la seleccion previa y pide sugerencias nuevas al servidor. */
  onPacienteBusquedaChange(texto: string): void {
    this.formData.pacienteId = null;
    this.pacienteElegido = null;
    this.busquedaPaciente$.next(texto ?? '');
  }

  abrirPacienteDropdown(): void {
    this.pacienteDropdownAbierto = true;
    // Al enfocar sin haber escrito nada se muestran los primeros, para no dejar el
    // desplegable vacio; a partir de ahi se acota escribiendo.
    if (this.pacientes.length === 0) this.busquedaPaciente$.next(this.pacienteBusqueda);
  }
  cerrarPacienteDropdownDiferido(): void { setTimeout(() => this.pacienteDropdownAbierto = false, 150); }

  seleccionarPaciente(p: Paciente): void {
    this.formData.pacienteId = p.id ?? null;
    this.pacienteElegido = p;
    this.pacienteBusqueda = this.pacienteNombre(p);
    this.pacienteDropdownAbierto = false;
    this.onPacienteChange();
  }

  limpiarPaciente(): void {
    this.formData.pacienteId = null;
    this.pacienteElegido = null;
    this.pacienteBusqueda = '';
    this.onPacienteChange();
  }

  /** Al elegir el paciente se cargan, en paralelo, sus paquetes pendientes y sus citas
   *  individuales (sin paquete) pendientes de pago — se puede pagar cualquiera de los dos. */
  onPacienteChange(): void {
    this.formData.tratamientoId = null;
    this.formData.citaId = null;
    this.tratamientos = [];
    this.citasPendientes = [];
    this.pacienteSaldoAFavor = 0;
    if (!this.formData.pacienteId) return;

    // Se pide fresco en vez de confiar en el que traiga el buscador: entre que se listó al
    // paciente y se abre este modal puede haberse registrado un adelanto.
    this.releerSaldoDelPaciente();

    this.cargandoTratamientos = true;
    this.pagoService.getTratamientosByPaciente(this.formData.pacienteId).subscribe({
      // Solo los que deben algo: la lista mezclaba paquetes ya saldados y habia que saberse cual
      // estaba pendiente. Cobrar contra uno pagado no descuenta nada y el dinero se va a saldo.
      next: data => {
        this.tratamientos = (data ?? []).filter(t => this.deudaPaquete(t) > 0);
        this.cargandoTratamientos = false;
      },
      error: ()   => { this.cargandoTratamientos = false; }
    });

    this.cargandoCitas = true;
    this.citaService.getByPaciente(this.formData.pacienteId).subscribe({
      next: data => {
        // Hacen falta las DOS preguntas. Filtrando solo por el estado de pago salian citas
        // anuladas y de inasistencia —que siguen en SIN_PAGO porque nadie las pago nunca—
        // invitando a cobrar algo que ya no se cobra.
        this.citasPendientes = data.filter(c =>
          !c.tratamiento_id && tieneDeuda(c.estado_pago_key) && sePuedeCobrar(c.estado)
          && (c.precio ?? 0) > 0);
        this.cargandoCitas = false;
      },
      error: () => { this.cargandoCitas = false; }
    });
  }

  /** Selecciona un paquete como concepto del pago — limpia la cita elegida, son excluyentes.
   *  Se pide fresco cuántas sesiones ya tienen cita creada, para poder avisar si el paquete
   *  tiene sesiones sin agendar todavía (pagarlas sin cita generaría una inconsistencia). */
  onTratamientoChange(): void {
    this.sesionesCreadasTratamiento = null;
    if (!this.formData.tratamientoId) return;
    this.formData.citaId = null;
    this.cargandoSesionesTratamiento = true;
    this.tratamientoService.getSesiones(this.formData.tratamientoId).subscribe({
      next: ses => {
        this.sesionesCreadasTratamiento = ses.filter(s => s.citaActiva).length;
        this.cargandoSesionesTratamiento = false;
      },
      error: () => { this.cargandoSesionesTratamiento = false; }
    });
  }

  /** Selecciona una cita suelta como concepto del pago — limpia el paquete elegido (son excluyentes)
   *  y autocompleta el monto con lo que falta pagar de esa cita, ya editable después. */
  onCitaChange(): void {
    if (!this.formData.citaId) return;
    this.formData.tratamientoId = null;
    // Ya descontado el saldo: si alcanza para todo, el monto queda en 0 y el pago se cubre
    // entero con el saldo. Antes sugería el precio completo y se cobraba de nuevo.
    this.formData.montoRecibido = this.aCobrarConSaldo;
  }

  guardar(form: NgForm): void {
    if (form.invalid) { form.control.markAllAsTouched(); return; }
    if (this.formData.tratamientoId && this.sesionesFaltantesTratamiento > 0) {
      this.toast.warning(`Este paquete tiene ${this.sesionesFaltantesTratamiento} sesión(es) sin cita creada — complétalas primero desde el paquete antes de registrar el pago.`);
      return;
    }
    // El `max` del input solo frena al selector: la fecha tambien se puede teclear. El back
    // la rechaza igual, pero avisar aqui evita perder lo escrito en el formulario.
    if (this.fechaDePagoEsFutura) {
      this.toast.warning('La fecha de pago no puede ser futura.');
      return;
    }
    this.guardando = true;
    const f = this.formData;
    const body: Partial<Pago> = {
      paciente:   f.pacienteId    ? { id: f.pacienteId }    as any : undefined,
      tratamiento: f.tratamientoId ? { id: f.tratamientoId } as any : undefined,
      cita:       f.citaId        ? { id: f.citaId }        as any : undefined,
      metodo:     f.metodoId      ? { id: f.metodoId }      as any : undefined,
      montoRecibido: f.montoRecibido ?? undefined,
      // Se dice cuanto saldo se pone. Era la ultima pantalla que no lo decia, y sin decirlo el
      // backend gastaba todo el que cupiera en la deuda.
      saldoAAplicar: this.saldoAplicable,
      referencia: f.referencia  || undefined,
      notas:      f.notas       || undefined,
      fechaPago:  f.fechaPago   || undefined,
    };
    this.pagoService.create(body).subscribe({
      next: () => {
        this.toast.success('Pago registrado correctamente');
        // El saldo del paciente es justo lo que acaba de moverse. Solo se leia al elegirlo, asi
        // que tras cobrar seguia anunciando el de antes: si se registraba otro pago seguido, la
        // pantalla ofrecia descontar un saldo que ya estaba gastado.
        this.releerSaldoDelPaciente();
        this.cerrarModal(); this.cargar(); this.guardando = false;
      },
      // Lo que diga el backend, si dice algo. El texto generico se tragaba el motivo:
      // cuando una sesion ya estaba cubierta por su paquete, el mostrador leia "Error al
      // registrar el pago", no entendia nada y volvia a intentarlo.
      error: (err) => { this.toast.error(mensajeDeError(err, 'Error al registrar el pago')); this.guardando = false; }
    });
  }

  abrirEliminar(p: Pago): void {
    if (!this.puedeEliminar) return;
    this.pagoAEliminar = p;
    this.motivoEliminar = '';
    this.modalEliminar = true;
  }

  cerrarEliminar(): void { this.modalEliminar = false; this.pagoAEliminar = null; this.motivoEliminar = ''; }

  /**
   * Cuanto saldo a favor se le mueve al paciente si este pago desaparece.
   *
   * El efecto de un pago sobre el saldo es `saldoGenerado - saldoPrevio`: un adelanto de 200
   * sobre saldo 0 vale +200, y un cobro que consumio 20 vale -20. Deshacerlo lo resta. Se
   * muestra antes de confirmar porque es la parte que nadie tiene en la cabeza: borrar el
   * adelanto equivocado le quita saldo al paciente, y eso hay que verlo, no deducirlo.
   */
  get efectoEnSaldoAlEliminar(): number {
    const p = this.pagoAEliminar;
    if (!p) return 0;
    return (p.saldoGenerado ?? 0) - (p.saldoPrevio ?? 0);
  }

  get puedeConfirmarEliminar(): boolean {
    return !this.eliminando && this.motivoEliminar.trim().length > 0;
  }

  eliminar(): void {
    if (!this.pagoAEliminar?.id) return;
    if (!this.motivoEliminar.trim()) { this.toast.warning('Escribe el motivo'); return; }
    this.eliminando = true;
    const id = this.pagoAEliminar.id;
    this.pagoService.delete(id, this.motivoEliminar.trim()).subscribe({
      next: () => {
        this.toast.success('Pago eliminado correctamente');
        this.cerrarEliminar(); this.eliminando = false;
        this.pagos = this.pagos.filter(p => p.id !== id);
        this.totalElementos = Math.max(0, this.totalElementos - 1);
        if (this.pagos.length === 0 && this.paginaActual > 0) {
          this.paginaActual--; this.cargar();
        }
      },
      error: (err) => { this.toast.error(mensajeDeError(err, 'Error al eliminar el pago')); this.eliminando = false; }
    });
  }

  pacienteNombre(p: Paciente): string {
    return `${p.nombre} ${p.apellido}`;
  }

  private emptyForm(): PagoForm {
    return { pacienteId: null, tratamientoId: null, citaId: null, metodoId: null,
             montoRecibido: null, referencia: '', notas: '', fechaPago: this.ahoraLocalISO() };
  }

  /** Tope del campo "Fecha de pago": no se puede cobrar en el futuro. */
  get ahoraParaInput(): string { return this.ahoraLocalISO(); }

  get fechaDePagoEsFutura(): boolean {
    const f = this.formData?.fechaPago;
    return !!f && f > this.ahoraLocalISO();
  }

  /** La hora a la que termina el turno 1. Se lee de Caja al arrancar. */
  horaCorte = '13:00';

  /**
   * En que turno cae un pago. Misma regla que el cierre de caja: antes del corte es 1.
   *
   * Va por texto 'HH:mm' y no por Date a proposito: la fecha llega del servidor en hora local
   * y compararla asi no pasa por ninguna conversion de huso, que es donde se tuercen estas
   * cosas — ya nos paso con las fechas de pago en UTC.
   */
  private turnoDe(fechaPago?: string | null): number | '' {
    if (!fechaPago || fechaPago.length < 16) return '';
    return fechaPago.slice(11, 16) < this.horaCorte ? 1 : 2;
  }

  /** Fecha/hora actual en formato local (no UTC) para un input datetime-local — usar
   *  toISOString() aquí adelanta la hora según el huso horario del navegador/servidor. */
  private ahoraLocalISO(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
