// Lo que el dominio contesta, dicho para el cliente.
//
// **Son los únicos textos del portal que no estaban escritos para una
// persona.** El dominio rechaza con frases que sirven para el registro y para
// gestión —«Solo se puede aprobar una pieza que esté en revisión.»— y esas
// frases llegaban tal cual a la pantalla del cliente. Dos problemas:
//
//   1. **Voz de máquina.** Le cuentan al cliente la regla interna en vez de
//      decirle qué pasó y qué hacer. «Solo se puede X si Y» describe el
//      estado de un programa; «esto cambió mientras lo tenías abierto» describe
//      lo que le pasó a él.
//
//   2. **Vocabulario ajeno.** Uno hablaba de «rondas», que es justamente la
//      palabra que esta aplicación decidió no usar: en todas las pantallas se
//      llama **vuelta**. Se veían las dos a la vez, en la misma ventana: dos
//      líneas más arriba decía «te quedan 2 pedidos de cambios».
//
// Los del dominio se dejan como están —son para el registro, y gestión los
// lee—; acá se traducen los que el cliente puede ver.
//
// **Qué pasa cuando aparece uno nuevo.** Cae en el texto de respaldo, que es
// honesto pero no dice nada útil. Para que eso no se vuelva la costumbre, hay
// una prueba que recorre los `no(...)` del dominio y exige que cada uno esté
// acá.

import {
  CAMBIO_ILEGIBLE,
  DEMASIADOS_CAMBIOS,
  PEDIDO_QUE_YA_NO_ESTA,
} from "@/portal/cambiosDelCliente";

/**
 * Casi todos los rechazos que el cliente puede ver son la misma historia: la
 * agencia tocó la pieza mientras él la tenía abierta —la reabrió, la canceló,
 * le habilitó una vuelta— y el botón que está mirando ya no corresponde.
 */
const CAMBIO_MIENTRAS_MIRABA =
  "Esto cambió mientras lo tenías abierto. Actualizá la página y fijate cómo quedó.";

/**
 * Se aprobó algo distinto de lo que el cliente tenía en pantalla: el equipo
 * entregó otra vuelta mientras él miraba la anterior. Aprobarla igual era
 * aprobar una versión que nunca vio.
 */
export const VERSION_NUEVA = "Hay una versión nueva. Mirala antes de aprobar.";

/**
 * La galleta del portal dejó de valer: le cambiaron la clave al cliente, o la
 * carpeta del link ya no es suya. Decía «No encontramos esa carpeta.», que es
 * falso y no dice qué hacer.
 */
export const ACCESO_VENCIDO = "Tu acceso venció. Volvé a abrir el link.";

/**
 * Lo que ya está escrito para el cliente se dice tal cual. Están en la tabla
 * para que no caigan en el texto de respaldo.
 */
const YA_ESCRITOS = [
  VERSION_NUEVA,
  ACCESO_VENCIDO,
  PEDIDO_QUE_YA_NO_ESTA,
  CAMBIO_ILEGIBLE,
  DEMASIADOS_CAMBIOS,
];

const COMO_SE_LO_DECIMOS: Record<string, string> = {
  ...Object.fromEntries(YA_ESCRITOS.map((t) => [t, t])),

  "La pieza está cancelada.":
    "Este trabajo quedó cancelado. Si no lo esperabas, escribinos.",

  "Solo se puede entregar una pieza que se esté trabajando.": CAMBIO_MIENTRAS_MIRABA,
  "La pieza no está esperando que el cliente la abra.": CAMBIO_MIENTRAS_MIRABA,
  "Solo se puede aprobar una pieza que esté en revisión.": CAMBIO_MIENTRAS_MIRABA,
  "Solo se pueden pedir cambios sobre una pieza en revisión.": CAMBIO_MIENTRAS_MIRABA,
  "Solo se pide una revisión adicional sobre una pieza en revisión.":
    CAMBIO_MIENTRAS_MIRABA,
  "La pieza no forma parte de una revisión abierta.": CAMBIO_MIENTRAS_MIRABA,
  "Solo se reabre una pieza aprobada.": CAMBIO_MIENTRAS_MIRABA,

  "Se agotaron las rondas incluidas. Hay que pedir una revisión adicional.":
    "Ya usaste las vueltas incluidas. Podés pedirnos una revisión adicional.",
  "Todavía quedan rondas incluidas: no hace falta pedir una adicional.":
    "Todavía te quedan vueltas incluidas: no hace falta pedir una adicional.",

  "No hay ningún pedido de cambios que descartar.":
    "No hay nada escrito para descartar.",

  // Estos dos no los ve el cliente —habilitar una revisión es de la agencia—
  // pero están por si alguna vez llegan: mejor una frase que un tecnicismo.
  "No hay ninguna revisión adicional pendiente de habilitar.": CAMBIO_MIENTRAS_MIRABA,
  "No hay ninguna revisión adicional pendiente que rechazar.": CAMBIO_MIENTRAS_MIRABA,
  "La pieza no está esperando una revisión adicional que ya le corresponda.":
    CAMBIO_MIENTRAS_MIRABA,
  "Esa acción no existe.": CAMBIO_MIENTRAS_MIRABA,
};

/**
 * El motivo del dominio, dicho para el cliente.
 *
 * Lo que no esté traducido cae en el texto de respaldo: decir de más sería
 * contarle la regla interna, y decir de menos sería no decirle nada.
 */
export function comoSeLoDecimos(motivo: string): string {
  return COMO_SE_LO_DECIMOS[motivo] ?? CAMBIO_MIENTRAS_MIRABA;
}

/**
 * Cuáles están traducidos, para que la prueba pueda preguntarlo.
 *
 * Hace falta porque varios caen a propósito en el mismo texto que el de
 * respaldo: mirando solo lo que sale, «traducido a la frase genérica» y «no
 * estaba» se ven igual, y el guardián no atraparía nada.
 */
export const YA_DICHOS: ReadonlySet<string> = new Set(Object.keys(COMO_SE_LO_DECIMOS));
