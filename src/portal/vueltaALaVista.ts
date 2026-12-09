// Qué archivo tiene delante el cliente cuando mira una pieza.
//
// **Lo usan las dos puntas, y por eso vive acá.** La página del portal decide
// qué vuelta mostrar, y la acción de aprobar tiene que poder preguntar si lo
// que el cliente aprueba es eso mismo. Con la regla escrita dos veces, un día
// la pantalla mostraría una cosa y la acción compararía contra otra, y el
// cliente no podría aprobar nada.

import { esMostrable } from "@/lib/entregable";
import { hastaLoEntregado } from "@/lib/versiones";

// Qué se puede mostrar —imágenes y PDF— vive en `@/lib/entregable`, **una sola
// vez**: estaba copiado acá, y el día que una de las dos copias sumara videos
// el portal mostraría algo que gestión no entrega, o al revés.

/**
 * El archivo de la última vuelta que el cliente ve: la última que se le
 * entregó, entre las que se pueden mostrar.
 *
 * Si la entregada ya no está y solo quedan vueltas más nuevas, la última que
 * haya: es el mismo criterio que la página.
 */
export function archivoALaVista(
  versiones: Array<{ numero: number; archivo: { id: string; mimeType?: string } }>,
  entregado: { versionEntregada?: number; archivoEntregado?: string }
): string | undefined {
  const visibles = versiones.filter((v) => esMostrable(v.archivo.mimeType));
  const entregadas = hastaLoEntregado(visibles, {
    version: entregado.versionEntregada,
    archivo: entregado.archivoEntregado,
  });
  const aMostrar = entregadas.length > 0 ? entregadas : visibles;
  return aMostrar[aMostrar.length - 1]?.archivo.id;
}
