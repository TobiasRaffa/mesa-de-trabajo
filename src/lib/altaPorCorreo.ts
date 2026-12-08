// El código de alta, al correo de su dueña.
//
// **Antes se mostraba en pantalla y había que pasárselo a mano.** La fila de
// Admin dibujaba el código en claro, con un botón de copiar, y quien
// administraba se lo dictaba o se lo pegaba en un chat. Tres cosas malas de
// una: el código viajaba al navegador —y de ahí a la captura de pantalla, al
// historial del chat y a quien estuviera mirando—, el trámite quedaba a medias
// esperando que alguien se acordara de mandarlo, y en la práctica no se usaba.
//
// Ahora el código va al correo de la persona, que es la única que lo necesita,
// y nadie más lo ve.
//
// **Si el correo no sale, el código vuelve a la pantalla.** Sin cuenta de
// Gmail configurada —o con Gmail caído— no habría manera de dar de alta a
// nadie: la cuenta quedaría en la lista sin poder entrar nunca. Así que el
// camino de a mano sigue existiendo, pero como salida de emergencia y
// diciendo por qué, no como la forma normal de hacerlo.

import { codigoLegible } from "@/lib/equipo";
import { mandarCorreo } from "@/lib/correo";

/** Cómo le llegó —o no— el código a su dueña. */
export type EntregaDelCodigo =
  /** Salió el correo. El código no vuelve: nadie más tiene que verlo. */
  | { llego: true }
  /**
   * No salió. Viene el código **ya legible** para poder pasarlo a mano, y el
   * motivo, que es lo que hay que arreglar para que la próxima salga.
   */
  | { llego: false; codigo: string; porque: string };

/**
 * Le manda a alguien su código de alta.
 *
 * `codigo` es el crudo, como lo guarda `equipo.ts`; acá se escribe con el
 * guión del medio, que es como se lee y como se escribe en la puerta.
 *
 * **No tira nunca**, igual que `mandarCorreo`: dar de alta a alguien no puede
 * fallar porque el correo no salga. Quien llama decide qué contar.
 */
export async function mandarCodigoDeAlta(
  persona: { nombre: string; correo: string },
  codigo: string
): Promise<EntregaDelCodigo> {
  const legible = codigoLegible(codigo);
  if (!persona.correo.trim()) {
    return { llego: false, codigo: legible, porque: "Esa persona no tiene correo." };
  }

  const r = await mandarCorreo(
    persona.correo,
    "Mesa de trabajo · Tu código para entrar la primera vez",
    cuerpoDelAlta(persona.nombre, legible)
  );

  if (r.estado === "enviado") return { llego: true };
  return {
    llego: false,
    codigo: legible,
    porque:
      r.estado === "sin_configurar"
        ? "Todavía no hay una cuenta de correo configurada."
        : `No salió el correo (${r.motivo}).`,
  };
}

/**
 * El texto del correo. Corto, sin HTML, y con lo que hace falta saber.
 *
 * **La dirección sale de la configuración**, igual que en el correo de
 * «olvidé»: armarla con lo que manda el navegador dejaría elegir a dónde
 * apunta el link que le llega a otra persona. Si no está configurada, no se
 * pone link: el texto igual se entiende, y una dirección inventada es peor que
 * ninguna.
 */
export function cuerpoDelAlta(nombre: string, codigoLegibleYa: string): string {
  const base = (process.env.GESTION_URL || process.env.URL || "").trim().replace(/\/$/, "");
  const lineas = [
    `Hola ${nombre.trim() || "¡hola!"}.`,
    "",
    "Te dimos de alta en Mesa de trabajo, la herramienta con la que la agencia",
    "le pasa los trabajos a los clientes.",
    "",
    `Tu código para entrar la primera vez: ${codigoLegibleYa}`,
    "",
  ];
  if (base) {
    lineas.push(`Entrá acá: ${base}/gestion/entrar`, "");
  }
  lineas.push(
    "Poné tu correo y ese código, y ahí elegís tu contraseña. La elegís vos:",
    "no la sabe nadie más, tampoco quien te dio de alta.",
    "",
    "El código sirve una sola vez, para elegir la contraseña. Después deja de",
    "servir y entrás siempre con tu correo y tu contraseña.",
    "",
    "Si no esperabas este correo, avisale a la agencia y no lo uses."
  );
  return lineas.join("\n");
}
