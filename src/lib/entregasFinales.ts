// Mover archivos entre la carpeta de trabajo y «Entregas finales».
//
// **Para allá lo mueve un botón, no aprobar.** Aprobar no mueve nada: la
// agencia decide cuándo una pieza aprobada pasa a «Entregas finales», con el
// botón de la ventana del trabajo. Y al reabrir una pieza que estaba allá, el
// archivo vuelve a su carpeta de trabajo.
//
// Dos cosas que hacen esto seguro:
//
//   - **El robot no puede borrar.** Está comprobado contra Drive:
//     `canDelete: false`. Mover es lo único que puede hacer con un archivo, así
//     que el peor error posible es dejarlo en la carpeta equivocada.
//
//   - **Nunca lanza.** Quien llama decide qué hacer si Drive no contesta, y lo
//     anota en la historia de la pieza.
//
// **Se pregunta a Drive sin memoria.** Lo recordado puede ser de otra máquina
// de hace unos segundos: con eso se creía que un archivo ya estaba en finales
// cuando no.

import { esCarpetaReservada } from "@/lib/ajustes";
import { metadatosArchivo, moverArchivo, olvidarDrive, subcarpetasDe } from "@/lib/google";

type ResultadoDeMudanza =
  | { movida: true }
  | { movida: false; motivo: string };

/**
 * Lo que se contesta cuando Drive tiró un error en el medio.
 *
 * Es el «nunca lanza» de las dos mudanzas: el error se vuelve un motivo que
 * quien llama puede anotar en la historia de la pieza.
 */
function noSePudo(error: unknown): ResultadoDeMudanza {
  return {
    movida: false,
    motivo: error instanceof Error ? error.message : "Drive no contestó.",
  };
}

/** El nombre exacto que se busca. Se compara sin distinguir mayúsculas. */
const FINALES = "entregas finales";

/**
 * La carpeta de finales de un cliente, o `null` si todavía no la creó.
 *
 * Se busca por nombre y no por identificador guardado porque así la agencia
 * puede armar un cliente nuevo entero desde Drive, sin configurar nada acá.
 */
async function carpetaDeFinales(clienteId: string): Promise<string | null> {
  const carpetas = await subcarpetasDe(clienteId);
  const encontrada = carpetas.find(
    (c) => esCarpetaReservada(c.name) && c.name.trim().toLowerCase().replace(/\s+/g, " ") === FINALES
  );
  return encontrada?.id ?? null;
}

/**
 * Lleva un archivo aprobado de su carpeta de trabajo a «Entregas finales».
 *
 * La gemela de `devolverDesdeFinales`. Nunca lanza: quien llama anota el
 * resultado en la historia de la pieza.
 */
export async function moverAFinales(
  clienteId: string,
  archivoId: string,
  carpetaDeTrabajo: string
): Promise<ResultadoDeMudanza> {
  try {
    // **Sin memoria desde la primera pregunta**, que es la de la carpeta de
    // finales: `subcarpetasDe` recuerda, y una lista de hace unos segundos
    // puede no tener la carpeta que alguien acaba de crear —o tener una que ya
    // se borró—.
    olvidarDrive();
    const finales = await carpetaDeFinales(clienteId);
    if (!finales) {
      return {
        movida: false,
        motivo: "El cliente no tiene la carpeta «Entregas finales» en Drive.",
      };
    }

    const padres = (await metadatosArchivo(archivoId)).parents ?? [];
    if (padres.includes(finales)) return { movida: true };
    if (!padres.includes(carpetaDeTrabajo)) {
      return { movida: false, motivo: "El archivo ya no está en su carpeta de trabajo." };
    }

    await moverArchivo(archivoId, carpetaDeTrabajo, finales);
    return { movida: true };
  } catch (error) {
    return noSePudo(error);
  }
}

/**
 * Devuelve un archivo desde «Entregas finales» a su carpeta de trabajo.
 *
 * Es lo que hace falta al reabrir una pieza aprobada: sin esto quedaría
 * reabierta en la aplicación y el archivo seguiría en el cajón de lo
 * terminado, que es la peor mezcla —lo que dice la pantalla y lo que hay en
 * Drive dejarían de coincidir, y en Drive es donde la agencia trabaja—.
 *
 * Nunca lanza, por el mismo motivo que su gemela: quien llama está en medio de
 * guardar una decisión y no puede quedarse a mitad de camino.
 */
export async function devolverDesdeFinales(
  clienteId: string,
  archivoId: string,
  carpetaDeTrabajo: string
): Promise<ResultadoDeMudanza> {
  try {
    // **Primero dónde está el archivo, después la carpeta de finales.** Al
    // revés, un archivo que alguien ya devolvió a mano —y después borró o
    // renombró «Entregas finales»— daba «no se pudo», y la pieza reabierta
    // quedaba marcada como mudada: el portal la escondía.
    //
    // Se olvida lo recordado antes de las dos preguntas, la del archivo y la
    // de la carpeta de finales: las dos tienen que ser de ahora.
    olvidarDrive();
    const datos = await metadatosArchivo(archivoId);
    const padres = datos.parents ?? [];

    // Ya está donde tiene que estar: alguien lo movió a mano mientras tanto.
    if (padres.includes(carpetaDeTrabajo)) return { movida: true };

    const finales = await carpetaDeFinales(clienteId);
    if (!finales) {
      return { movida: false, motivo: "El cliente no tiene «Entregas finales»." };
    }

    if (!padres.includes(finales)) {
      return { movida: false, motivo: "El archivo ya no está en «Entregas finales»." };
    }

    await moverArchivo(archivoId, finales, carpetaDeTrabajo);
    return { movida: true };
  } catch (error) {
    return noSePudo(error);
  }
}
