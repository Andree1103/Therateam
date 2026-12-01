import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { isPlatformBrowser } from '@angular/common';
import { environment } from '../../../../environments/environment';

export interface Permiso {
  modulo: string;
  crear: boolean;
  editar: boolean;
  eliminar: boolean;
}

export interface User {
  id: number;
  nombre: string;
  apellido: string;
  email: string;
  rol: string;
  modulos: string[];
  permisos: Permiso[];
  terapeutaId: number | null;
  citasSoloPropias: boolean;
  citasPuedeCrear: boolean;
  pacientesVerTelefono: boolean;
  /** Viene del ROL: si es false, no se muestran los botones de "Exportar Excel". */
  puedeExportar: boolean;
  /** Viene del ROL: si es false, no se muestra el boton "Corregir" en Atenciones. */
  puedeCorregirAtencion: boolean;
  /** Viene del ROL: si es false, Caja no muestra el saldo inicial. */
  puedeVerSaldoInicial: boolean;
  /** Viene del ROL: si es false, no se puede cambiar la hora de corte de Caja. */
  puedeEditarHoraCorte: boolean;
  /**
   * Del ROL: ve la pestana "Mes" de Caja, con lo cobrado en el mes entero.
   *
   * Opcional porque una sesion abierta antes de que el campo existiera no lo trae. Ver
   * puedeVerIngresosMes().
   */
  puedeVerIngresosMes?: boolean;
  /**
   * Del ROL: puede marcar que paso con una cita (asistio, no asistio, no marco).
   *
   * Opcional porque el usuario guardado puede venir de una sesion abierta antes de que el campo
   * existiera, o de un backend todavia sin desplegar. Ver puedeMarcarCita().
   */
  puedeMarcarCita?: boolean;
  /**
   * Del ROL: puede fiar — atender hoy y cobrar despues, cargandolo a una cuenta de credito.
   *
   * Opcional por lo mismo que el anterior: una sesion abierta antes de que el campo existiera
   * no lo trae. Ver puedeDarCredito().
   */
  puedeDarCredito?: boolean;
}

interface LoginResponse {
  token: string;
  id: number;
  nombre: string;
  apellido: string;
  email: string;
  rol: string;
  modulos: string[];
  permisos: Permiso[];
  terapeutaId: number | null;
  citasSoloPropias: boolean;
  citasPuedeCrear: boolean;
  pacientesVerTelefono: boolean;
  /** Viene del ROL: si es false, no se muestran los botones de "Exportar Excel". */
  puedeExportar: boolean;
  /** Viene del ROL: si es false, no se muestra el boton "Corregir" en Atenciones. */
  puedeCorregirAtencion: boolean;
  puedeVerSaldoInicial: boolean;
  puedeVerIngresosMes: boolean;
  puedeEditarHoraCorte: boolean;
  /** Del ROL: puede marcar que paso con una cita (asistio, no asistio, no marco). */
  puedeMarcarCita: boolean;
  /** Del ROL: puede fiar — cargar una atencion a una cuenta de credito. */
  puedeDarCredito: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private currentUserSubject: BehaviorSubject<User | null>;
  public currentUser: Observable<User | null>;
  readonly TOKEN_KEY = 'auth_token';
  private readonly USER_KEY = 'user_data';
  private isBrowser: boolean;

  constructor(
    private http: HttpClient,
    private router: Router,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    this.isBrowser = isPlatformBrowser(this.platformId);

    let storedUser = null;
    if (this.isBrowser) {
      // Si el token guardado ya vencio (dura 10h: volver al dia siguiente basta), la sesion se
      // descarta ACA, antes de que ningun componente pida nada. Si no, la app dejaba entrar con
      // el token muerto, disparaba todos los catalogos, recibia 401 en cada uno y recien
      // entonces mandaba al login — dejando los selects vacios hasta recargar.
      if (this.tokenVencido(localStorage.getItem(this.TOKEN_KEY))) {
        localStorage.removeItem(this.TOKEN_KEY);
        localStorage.removeItem(this.USER_KEY);
      }
      storedUser = localStorage.getItem(this.USER_KEY);
    }

    this.currentUserSubject = new BehaviorSubject<User | null>(
      storedUser ? JSON.parse(storedUser) : null
    );
    this.currentUser = this.currentUserSubject.asObservable();
  }

  public get currentUserValue(): User | null {
    return this.currentUserSubject.value;
  }

  login(email: string, password: string): Observable<User> {
    return this.http.post<LoginResponse>(`${environment.apiUrl}/api/auth/login`, { email, password }).pipe(
      map(res => {
        const user: User = {
          id: res.id, nombre: res.nombre, apellido: res.apellido,
          email: res.email, rol: res.rol, modulos: res.modulos, permisos: res.permisos ?? [],
          terapeutaId: res.terapeutaId, citasSoloPropias: res.citasSoloPropias,
          citasPuedeCrear: res.citasPuedeCrear,
          pacientesVerTelefono: res.pacientesVerTelefono,
          puedeExportar: res.puedeExportar,
          puedeCorregirAtencion: res.puedeCorregirAtencion,
          puedeVerSaldoInicial: res.puedeVerSaldoInicial,
          puedeVerIngresosMes: res.puedeVerIngresosMes,
          puedeEditarHoraCorte: res.puedeEditarHoraCorte,
          puedeMarcarCita: res.puedeMarcarCita,
          puedeDarCredito: res.puedeDarCredito,
        };
        if (this.isBrowser) {
          localStorage.setItem(this.TOKEN_KEY, res.token);
          localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
        this.currentUserSubject.next(user);
        return user;
      })
    );
  }

  /** Siempre responde con un mensaje genérico (exista o no el correo) — no revela qué correos están registrados. */
  forgotPassword(email: string): Observable<{ mensaje: string }> {
    return this.http.post<{ mensaje: string }>(`${environment.apiUrl}/api/auth/forgot-password`, { email });
  }

  resetPassword(token: string, newPassword: string): Observable<{ mensaje: string }> {
    return this.http.post<{ mensaje: string }>(`${environment.apiUrl}/api/auth/reset-password`, { token, newPassword });
  }

  logout(): void {
    if (this.isBrowser) {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.USER_KEY);
    }
    this.currentUserSubject.next(null);
    this.router.navigate(['/login']);
  }

  isAuthenticated(): boolean {
    return !!this.getToken();
  }

  /** null tambien cuando el token existe pero ya vencio — mandarlo solo genera 401. */
  getToken(): string | null {
    if (!this.isBrowser) return null;
    const token = localStorage.getItem(this.TOKEN_KEY);
    return this.tokenVencido(token) ? null : token;
  }

  /**
   * true si el JWT ya paso su `exp`. Es una lectura local del payload, sin validar la firma:
   * sirve para no gastar peticiones que el backend va a rechazar igual, no como control de
   * seguridad — de eso se encarga el servidor.
   *
   * Un token ilegible se trata como vencido: si no se puede leer, no sirve para nada.
   */
  private tokenVencido(token: string | null): boolean {
    if (!token) return true;
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!payload.exp) return false; // sin exp, que decida el backend
      return payload.exp * 1000 <= Date.now();
    } catch {
      return true;
    }
  }

  /** true si el usuario logueado tiene acceso al módulo (ej. 'CITAS', 'PAGOS'). */
  tieneModulo(modulo: string): boolean {
    return this.currentUserValue?.modulos?.includes(modulo) ?? false;
  }

  /** false solo si el usuario está explícitamente restringido a no crear citas (configurable en Seguridad). */
  puedeCrearCitas(): boolean {
    return this.currentUserValue?.citasPuedeCrear ?? true;
  }

  /** Dato sensible: true solo si el usuario tiene el permiso activado explícitamente en Seguridad
   *  (a diferencia de puedeCrearCitas, acá el default es NO ver). */
  puedeVerTelefonoPacientes(): boolean {
    return this.currentUserValue?.pacientesVerTelefono ?? false;
  }

  /**
   * Exportar a Excel se configura por ROL (Seguridad > Roles). Es un control de interfaz:
   * oculta los botones para evitar la descarga masiva casual, no impide que alguien con
   * acceso al modulo lea los mismos datos en pantalla.
   */
  puedeExportar(): boolean {
    return this.currentUserValue?.puedeExportar ?? false;
  }

  /**
   * Corregir una atencion tambien se configura por ROL (Seguridad > Roles). Antes estaba
   * clavado al rol ADMIN. Acá solo se oculta el boton: el backend igual exige la autoridad
   * PUEDE_CORREGIR_ATENCION en el endpoint.
   */
  puedeVerSaldoInicial(): boolean {
    return this.currentUserValue?.puedeVerSaldoInicial ?? false;
  }

  /**
   * Si ve la pestana "Mes" de Caja: lo cobrado en el mes entero.
   *
   * Con un token viejo —emitido antes de que el permiso existiera— devuelve false y la pestana
   * no sale hasta que vuelva a entrar. Es lo correcto: el endpoint tambien lo exige, asi que
   * ensenarla seria ofrecer algo que va a fallar.
   */
  puedeVerIngresosMes(): boolean {
    return this.currentUserValue?.puedeVerIngresosMes ?? false;
  }

  puedeEditarHoraCorte(): boolean {
    return this.currentUserValue?.puedeEditarHoraCorte ?? false;
  }

  /**
   * Poner la marca de asistencia de una cita: asistio, no asistio o "nadie la marco".
   *
   * Permiso propio del rol, que se da y se quita en Seguridad > Roles. Es el sello de auditoria
   * que antes era el visto bueno, con los tres valores que hacian falta, y como aquel no lo tiene
   * cualquiera que agende: la marca es lo que despues se cuenta en los reportes.
   *
   * Nada que ver con atender, anotar la inasistencia o anular — eso va con los permisos del
   * modulo Citas, como siempre, porque eso si cambia el estado y mueve el dinero.
   *
   * Si el campo no esta —sesion abierta antes del cambio, o backend todavia sin desplegar— la
   * respuesta es no. La marca no existia, asi que esconder el control no le quita a nadie nada
   * que ya pudiera hacer, y ofrecerlo contra un backend viejo solo daria un error al pulsarlo.
   */
  puedeMarcarCita(): boolean {
    return this.currentUserValue?.puedeMarcarCita ?? false;
  }

  /**
   * Fiar: atender hoy y cobrar a fin de mes, cargandolo a la cuenta de alguien que responde.
   *
   * Permiso propio del rol (Seguridad > Roles), separado de crear citas a proposito: agendar es
   * agendar, y decidir que la clinica se queda esperando el dinero es otra cosa. Con esto apagado
   * la opcion "a credito" no se ofrece en ningun formulario.
   *
   * COBRAR el credito no pasa por aca. Eso va con los permisos del modulo Pagos, como cualquier
   * otro cobro: el cajero cobra, pero no tiene por que poder fiar.
   *
   * Si el campo no esta —sesion vieja o backend sin desplegar— la respuesta es no. Fiar no
   * existia, asi que esconder la opcion no le quita a nadie nada que ya pudiera hacer.
   */
  puedeDarCredito(): boolean {
    return this.currentUserValue?.puedeDarCredito ?? false;
  }

  puedeCorregirAtencion(): boolean {
    return this.currentUserValue?.puedeCorregirAtencion ?? false;
  }

  /** Rol ADMIN exacto — para acciones sensibles que no dependen del permiso granular por módulo (ej. editar terapeuta/monto de una cita ya creada). */
  get esAdmin(): boolean {
    return this.currentUserValue?.rol === 'ADMIN';
  }

  private permisoDe(modulo: string): Permiso | undefined {
    return this.currentUserValue?.permisos?.find(p => p.modulo === modulo);
  }

  /** Permiso granular de escritura por módulo (ej. 'PACIENTES', 'PAGOS') — independiente de tieneModulo(). */
  puedeCrear(modulo: string): boolean { return this.permisoDe(modulo)?.crear ?? false; }
  puedeEditar(modulo: string): boolean { return this.permisoDe(modulo)?.editar ?? false; }
  puedeEliminar(modulo: string): boolean { return this.permisoDe(modulo)?.eliminar ?? false; }
}
