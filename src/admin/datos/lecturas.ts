// Lo que gestión lee sin cambiar nada, dicho una sola vez.
//
// **Existe porque las acciones de servidor van de a una.** Next despacha las
// acciones de un mismo navegador en fila: la segunda espera a que termine la
// primera. Usarlas para leer —abrir una carpeta, traer la historia de sus
// piezas, preguntar por el chat cada seis segundos— ponía cada lectura detrás
// de la anterior, y a las escrituras detrás de las lecturas: la lista de
// piezas de la ventana del tablero esperaba a que terminara la historia, que
// es lo lento, y mandar un mensaje esperaba a la vuelta del reloj del chat.
//
// Las rutas `GET` no hacen fila. Por eso estas lecturas se sirven también por
// `/api/gestion/...`, y lo que contestan sale de acá: la acción y la ruta
// comprueban lo mismo y devuelven lo mismo, porque es la misma función. Dos
// copias de «¿esta carpeta es tuya?» terminan opinando distinto.
//
// **Quien llama ya preguntó la sección.** La acción con su cerrojo, la ruta con
// su `PUERTA`. Acá se pregunta lo otro: si la carpeta o el cliente son de los
// suyos.

import { contenidoDe, type Contenido, type Heredado } from "@/admin/datos/arbol";
import { historiaDeMiCarpeta } from "@/admin/datos/carpetas";
import { puedoAbrirLaCarpeta, todosMisClientes } from "@/admin/datos/clientes";
import type { Seccion } from "@/dominio/roles";
import type { PiezaConHistoria } from "@/admin/HistoriaDePiezas";
import {
  hayAnteriores,
  leerConversacion,
  leerConversacionEntera,
  type Mensaje,
} from "@/lib/conversaciones";

export type Abierta = { ok: true; contenido: Contenido } | { ok: false; motivo: string };

/**
 * Lo que se contesta cuando Drive no contestó.
 *
 * Dicho una sola vez porque es la diferencia que importa: «no existe» manda a
 * alguien a buscar en Drive algo que está ahí.
 */
const NO_CONTESTO = "Drive no contestó. Probá de nuevo en un rato.";

/**
 * Lo que hay dentro de una carpeta, a cualquier profundidad.
 *
 * `puedoAbrirLaCarpeta` comprueba las dos cosas: que la carpeta cuelgue de un
 * cliente suyo —sin eso, cualquiera con una sesión de gestión pediría el
 * contenido de una carpeta ajena del Drive del robot— y que la sección le
 * corresponda, porque «Facturas» es otra.
 */
export async function contenidoDeMiCarpeta(
  carpetaId: string,
  heredado: Heredado,
  secciones: readonly Seccion[]
): Promise<Abierta> {
  try {
    if (!(await puedoAbrirLaCarpeta(carpetaId, secciones))) {
      return { ok: false, motivo: "Esa carpeta no existe." };
    }
  } catch {
    // **No es lo mismo que no exista.** Con Drive caído esto decía «Esa
    // carpeta no existe» de una carpeta perfecta, y alguien salía a buscarla.
    return { ok: false, motivo: NO_CONTESTO };
  }

  try {
    return { ok: true, contenido: await contenidoDe(carpetaId, heredado) };
  } catch {
    return { ok: false, motivo: "No pude leer la carpeta en Drive." };
  }
}

export type Historia =
  | { ok: true; piezas: PiezaConHistoria[] }
  | { ok: false; motivo: string };

/** Todo lo que pasó en una carpeta, pieza por pieza. */
export async function historiaDeLaCarpeta(
  carpetaId: string,
  secciones: readonly Seccion[]
): Promise<Historia> {
  try {
    if (!(await puedoAbrirLaCarpeta(carpetaId, secciones))) {
      return { ok: false, motivo: "Esa carpeta no existe." };
    }
  } catch {
    return { ok: false, motivo: NO_CONTESTO };
  }

  try {
    const piezas = await historiaDeMiCarpeta(carpetaId);
    // Ya se comprobó arriba; si llega `null` es que la carpeta se fue entre
    // una pregunta y la otra.
    if (!piezas) return { ok: false, motivo: "Esa carpeta no existe." };
    return { ok: true, piezas };
  } catch {
    return { ok: false, motivo: "No pude leer la carpeta en Drive." };
  }
}

export type Charla =
  | { ok: true; mensajes: Mensaje[]; hayAnteriores: boolean }
  | { ok: false; motivo: string };

/**
 * Si ese cliente existe y le toca a quien pregunta.
 *
 * **Cuenta también los apagados**, igual que las acciones: el chat de un
 * cliente apagado se sigue pudiendo leer desde su ficha.
 */
async function esMiCliente(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    return (await todosMisClientes()).some((c) => c.id === id);
  } catch {
    return false;
  }
}

/**
 * Los mensajes de un cliente, del lado de la agencia.
 *
 * Por omisión llega solo el hilo vivo: lo viejo se pide a mano desde «ver lo
 * anterior». Preguntarlo cada seis segundos con tres años de charla adentro
 * sería pagar justo el precio que el techo vino a sacar.
 */
export async function conversacionDeMiCliente(
  clienteId: string,
  entera: boolean
): Promise<Charla> {
  if (!(await esMiCliente(clienteId))) {
    return { ok: false, motivo: "Ese cliente no existe." };
  }
  try {
    const [mensajes, hay] = await Promise.all([
      entera ? leerConversacionEntera(clienteId) : leerConversacion(clienteId),
      hayAnteriores(clienteId),
    ]);
    return { ok: true, mensajes, hayAnteriores: hay && !entera };
  } catch {
    return { ok: false, motivo: "No pude leer la conversación." };
  }
}
