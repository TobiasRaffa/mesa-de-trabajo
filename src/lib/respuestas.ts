// Lo que contesta una ruta que no va a decir nada.
//
// **Dos líneas copiadas en siete rutas.** No es el tamaño: es que ese texto es
// la política de «una puerta cerrada no cuenta qué hay del otro lado», y siete
// copias son siete lugares donde cambiarla. La `PUERTA` de cada ruta sí se
// queda en su archivo: es lo que obliga a pensar de qué sección es lo que esa
// ruta devuelve, y lo que leen los guardianes.

/** Sin cuerpo y sin explicación: «no encontrado» es toda la respuesta. */
export const sinDetalle = (mensaje: string, codigo: number): Response =>
  new Response(mensaje, { status: codigo, headers: { "Content-Type": "text/plain" } });
