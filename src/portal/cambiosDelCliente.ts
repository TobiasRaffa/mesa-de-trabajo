// Lo que el cliente hace con su lista de cambios, dicho como una operación.
//
// **El navegador manda qué hizo, no cómo cree que quedó la lista.** Mandaba la
// lista entera, armada sobre la foto que tenía en pantalla, y el servidor la
// guardaba tal cual. Mientras tanto la lista se mueve sola: un comentario que
// el cliente deja en Drive entra como pedido (`drive:…`) sin que él toque nada
// en el portal. Con la lista entera, agregar un pedido acá borraba para
// siempre el que había entrado desde Drive —y como el comentario quedaba
// anotado como copiado, no volvía más—.
//
// Una operación se aplica sobre lo que está guardado **ahora**, adentro de la
// transición de `cambiarPieza`: lo que entró mientras tanto se queda.
//
// Es un archivo aparte y sin servidor porque las dos puntas lo usan: el portal
// arma la operación y la acción la aplica.

import { idDeDrive, vieneDeDrive } from "@/dominio/comentarios";
import { LARGO_MAXIMO } from "@/dominio/texto";
import type { Cambio } from "@/lib/piezas";

export type OperacionDeCambio =
  /** Un pedido nuevo. El id lo pone el navegador, para que un reintento no lo duplique. */
  | { agregar: string; id: string }
  | { editar: string; texto: string }
  | { borrar: string };

/** Cuántos pedidos puede tener una pieza, como mucho. */
export const TOPE_DE_CAMBIOS = 100;

/**
 * La forma que tiene un id que arma el portal.
 *
 * **Se acota, y además tiene que tener forma.** El id llegaba crudo del
 * navegador y se guardaba tal cual: con cien ids de decenas de kilobytes se
 * dejaba un documento de pieza enorme, y la colección entera se lee en cada
 * dibujado del árbol y del tablero.
 *
 * Sin `drive:` ni `corregido:` adelante: esos los pone la aplicación, no el
 * cliente. Uno nuevo que dijera venir de Drive se pisaría con el comentario.
 */
const FORMA_DE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Lo que no se pudo hacer, dicho para el cliente. */
export const PEDIDO_QUE_YA_NO_ESTA = "Ese pedido ya no está. Fijate cómo quedó la lista.";
export const CAMBIO_ILEGIBLE = "No pude leer el cambio.";
export const DEMASIADOS_CAMBIOS = "Son demasiados cambios para una pieza.";

const limpio = (texto: unknown) => String(texto ?? "").trim().slice(0, LARGO_MAXIMO);

/**
 * La lista de cambios después de la operación, o el motivo por el que no se
 * pudo. No tiene efectos: corre adentro de `cambiarPieza`, que puede llamarla
 * más de una vez.
 */
export function aplicarOperacion(
  guardados: Cambio[],
  operacion: OperacionDeCambio
): Cambio[] | { motivo: string } {
  if (!operacion || typeof operacion !== "object") return { motivo: CAMBIO_ILEGIBLE };

  if ("agregar" in operacion) {
    const texto = limpio(operacion.agregar);
    const id = String(operacion.id ?? "");
    if (!texto || !FORMA_DE_ID.test(id)) return { motivo: CAMBIO_ILEGIBLE };
    // **Un id, un cambio.** Si ya está, es el mismo pedido que vuelve —un
    // reintento después de un corte— y gana el texto que llega.
    if (guardados.some((c) => c.id === id)) {
      return guardados.map((c) => (c.id === id ? { ...c, texto } : c));
    }
    if (guardados.length >= TOPE_DE_CAMBIOS) return { motivo: DEMASIADOS_CAMBIOS };
    return [...guardados, { id, texto }];
  }

  if ("editar" in operacion) {
    const texto = limpio(operacion.texto);
    if (!texto) return { motivo: CAMBIO_ILEGIBLE };
    // Se borró en Drive mientras el cliente lo corregía acá: no hay qué
    // corregir, y agregarlo de nuevo resucitaría algo que él mismo sacó.
    if (!guardados.some((c) => c.id === operacion.editar)) {
      return { motivo: PEDIDO_QUE_YA_NO_ESTA };
    }
    return guardados.map((c) => {
      if (c.id !== operacion.editar) return c;
      if (c.texto === texto) return c;
      // **Un pedido que vino de Drive y el cliente corrigió acá, deja de
      // seguir a Drive.** Lo copiado de un comentario se mantiene al día con
      // lo que diga el comentario, así que la carga siguiente le pisaba al
      // cliente lo que acababa de corregir en el portal, sin aviso. Pasa a ser
      // un pedido suyo, con un id propio. El comentario sigue anotado como
      // copiado, así que no vuelve a entrar repetido.
      return vieneDeDrive(c.id) ? { id: `corregido:${idDeDrive(c.id)}`, texto } : { ...c, texto };
    });
  }

  if ("borrar" in operacion) {
    // Borrar lo que ya no está no es un error: el resultado es el que se
    // pidió. Pasa con un doble toque, o si lo borraron en Drive en el medio.
    return guardados.filter((c) => c.id !== operacion.borrar);
  }

  return { motivo: CAMBIO_ILEGIBLE };
}
