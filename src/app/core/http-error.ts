/**
 * El texto que mandó el backend, si mandó alguno.
 *
 * El servidor contesta los errores de negocio como `{"error": "..."}` con 400, y ese texto suele
 * ser lo único que explica qué pasó: "X figura de baja", "Ese DNI ya existe", "es parte del
 * funcionamiento del sistema". Tirarlo y poner un "Error al guardar" genérico es lo que dejaba a
 * la gente apretando el mismo botón sin saber por qué no pasaba nada.
 *
 * Estaba escrito a mano dentro de lista-terapeutas; el resto de pantallas lo leen inline con
 * `err?.error?.error`, cada una a su manera y casi ninguna cubriendo los tres formatos.
 */
export function mensajeDeError(e: unknown, porDefecto: string): string {
  const err = e as { error?: { message?: unknown; error?: unknown } | string } | null | undefined;
  const cuerpo = err?.error;
  const m = typeof cuerpo === 'string'
    ? cuerpo
    : (cuerpo?.message ?? cuerpo?.error);
  return typeof m === 'string' && m.trim() ? m : porDefecto;
}
