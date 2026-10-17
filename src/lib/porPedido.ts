// Lo que se recuerda mientras dura un pedido, y ni un segundo más.
//
// **Cada lectura del almacén es un viaje de red, y las mismas se repiten.** Un
// clic cualquiera pregunta cuatro o cinco veces quién lo hizo, lee los ajustes
// de todas las carpetas una vez por carpeta, el equipo una vez por renglón. En
// la computadora eso es leer el mismo archivo; en internet, ida y vuelta a
// Supabase cada vez, y en serie.
//
// `cache` de React ya lo resolvía **adentro de un render**, y solo ahí: en una
// acción de servidor o en una ruta de `/api` no recuerda nada, así que las
// acciones —que es donde más se repite— pagaban todo entero. Esto es lo mismo
// para los tres lugares:
//
//   - **En una acción o una ruta**, envuelta en `enUnPedido(...)`, se recuerda
//     mientras corre esa función. Lo lleva `AsyncLocalStorage`, que acompaña a
//     cada `await` sin que nadie tenga que pasar nada de mano en mano.
//   - **En un render**, se recuerda con `cache` de React, como antes.
//   - **En cualquier otro lado** —una prueba, la tarea de la mañana sin
//     envolver— no se recuerda nada, que es lo que pasaba hasta acá.
//
// **Lo que no hace, a propósito: recordar entre un pedido y el siguiente.**
// Quitarle el acceso a alguien tiene que valer en el clic siguiente, y un
// archivo recién guardado tiene que verse en la pantalla siguiente. Cada pedido
// arranca sin nada.

import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import type { Coleccion } from "@/lib/almacen/contrato";

type Memoria = Map<string, unknown>;

const pedidos = new AsyncLocalStorage<Memoria>();

/**
 * La memoria del render en curso.
 *
 * Afuera de un render, `cache` de React llama a la función cada vez: devuelve
 * un mapa nuevo en cada pregunta, que es lo mismo que no recordar. Es
 * exactamente el comportamiento de antes en las acciones y en las pruebas.
 */
const delRender = cache((): Memoria => new Map());

function memoriaActual(): Memoria {
  return pedidos.getStore() ?? delRender();
}

/**
 * Corre `hacer` con su propia memoria, que se tira al terminar.
 *
 * Es lo que va adentro de una acción —**después** del cerrojo, que tiene que
 * seguir siendo la primera línea— y de una ruta. Si ya hay una memoria abierta
 * se usa esa: una acción que llama a otra es el mismo pedido.
 */
export function enUnPedido<T>(hacer: () => Promise<T>): Promise<T> {
  if (pedidos.getStore()) return hacer();
  return pedidos.run(new Map(), hacer);
}

/**
 * Lo que devuelve `traer`, calculado una sola vez en este pedido.
 *
 * **Se guarda la promesa, no el resultado**: dos lecturas que salen a la vez
 * se cuelgan del mismo viaje, no hacen dos. Y **lo que falla no se recuerda**:
 * un tropiezo de la red no puede contestar lo mismo al resto del pedido, que
 * hasta acá volvía a intentar en cada pregunta.
 */
export function porPedido<T>(clave: string, traer: () => T): T {
  const memoria = memoriaActual();
  if (memoria.has(clave)) return memoria.get(clave) as T;

  const valor = traer();
  memoria.set(clave, valor);
  if (valor instanceof Promise) {
    valor.catch(() => {
      if (memoria.get(clave) === valor) memoria.delete(clave);
    });
  }
  return valor;
}

/** Lo recordado con esa clave, si hay. No lo calcula. */
function yaRecordado<T>(clave: string): T | undefined {
  return memoriaActual().get(clave) as T | undefined;
}

/** Olvida lo recordado con esa clave en este pedido. */
export function olvidarDelPedido(clave: string): void {
  memoriaActual().delete(clave);
}

/**
 * Una colección cuya lectura entera se hace **una vez por pedido**.
 *
 * Es para las colecciones chicas que se leen enteras muchas veces seguidas
 * —los ajustes, los plazos, los responsables, el equipo, los clientes—: el
 * árbol, el tablero y el portal las preguntaban una vez por carpeta.
 *
 * **Toda escritura tira lo recordado**, y eso no depende de que quien escribe
 * se acuerde: pasa acá, en el mismo envoltorio. Una acción que guarda un plazo
 * y después vuelve a leer tiene que ver lo que guardó, no la foto de antes. Se
 * tira **después** de escribir, y también si la escritura falló —pudo quedar a
 * medias—: lo que se lea a continuación sale de la base.
 *
 * `uno` contesta con lo ya leído si la colección entera ya se trajo en este
 * pedido, y si no va a la base como siempre: traer todo para contestar uno
 * sería pagar de más justo en las pantallas que preguntan por uno solo.
 */
export function recordadaPorPedido<T>(c: Coleccion<T>, nombre: string): Coleccion<T> {
  const clave = `coleccion:${nombre}`;

  async function despuesDeEscribir<R>(escribir: () => Promise<R>): Promise<R> {
    try {
      return await escribir();
    } finally {
      olvidarDelPedido(clave);
    }
  }

  return {
    todo: () => porPedido(clave, () => c.todo()),
    losQueEmpiezanCon: (prefijo) => c.losQueEmpiezanCon(prefijo),
    async uno(id) {
      const leido = yaRecordado<Promise<Record<string, T>>>(clave);
      if (leido) {
        try {
          // **Por `hasOwnProperty` y no por índice**: con un id que se llame
          // «constructor» o «toString», leerlo derecho devuelve algo del
          // prototipo en vez de `undefined`. Hoy los ids son de Drive o UUID y
          // no pasa, pero este proyecto ya se tropezó una vez con esto.
          const todo = await leido;
          return Object.prototype.hasOwnProperty.call(todo, id) ? todo[id] : undefined;
        } catch {
          // La lectura entera falló: se pregunta por este solo, como antes.
        }
      }
      return c.uno(id);
    },
    guardar: (id, valor) => despuesDeEscribir(() => c.guardar(id, valor)),
    guardarVarios: (cambios) => despuesDeEscribir(() => c.guardarVarios(cambios)),
    borrar: (id) => despuesDeEscribir(() => c.borrar(id)),
    cambiar: (id, como) => despuesDeEscribir(() => c.cambiar(id, como)),
  };
}
