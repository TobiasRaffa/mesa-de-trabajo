// Los clientes que le tocan a quien está mirando.
//
// **Es el único lugar por el que la gestión pide clientes**, y esa es toda la
// idea. Los roles separan secciones; esto separa clientes: quien entra a
// «Clientes» veía las carpetas y los archivos de todos, y en una agencia con
// varias cuentas eso es demasiado.
//
// Podría estar repartido —un filtro en el árbol, otro en el tablero, otro en
// los chats— y ahí está la trampa: **un filtro que hay que acordarse de poner
// es un filtro que alguna vez falta**, y el día que falta, alguien ve la
// carpeta de un cliente que no lleva. Es la misma lección que la puerta.
//
// Por eso `@/lib/clientes` y `@/lib/carpetas` no se importan desde ninguna
// pantalla ni acción de gestión: se pasa por acá. Hay un guardián en
// `cimientos.test.ts` que lo verifica, porque esto no se nota leyendo el
// archivo que se olvidó.
//
// **El portal sigue usando los de `lib` directamente**, y tiene que ser así:
// del otro lado del mostrador no hay una persona de la agencia con un alcance,
// hay un cliente que entró por su link y solo se ve a sí mismo.

import {
  clientePorId,
  clientesHabilitados,
  todosLosClientes,
  type Cliente,
} from "@/lib/clientes";
import {
  carpetasConSuCliente,
  clienteDeCarpeta,
  clienteDeCarpetaOFalla,
} from "@/lib/carpetas";
import { cadenaHasta, cuelgaDeAlguna, cuelgaDeFacturas } from "@/lib/permisos";
import { miAlcance, quienSoy } from "@/lib/sesion";
import { losAvisos, loVio, type AvisoMio } from "@/lib/avisos";
import { alcanzaA, recortaA, type Seccion } from "@/dominio/roles";

export type { Cliente };

/**
 * Los clientes habilitados que le tocan.
 *
 * Es lo que usan el árbol, el tablero, los chats y las facturas: cada uno pide
 * «los clientes» y recibe los suyos, sin tener que saber que existe un alcance.
 */
export async function misClientes(): Promise<Cliente[]> {
  return recortaA(await miAlcance(), await clientesHabilitados());
}

/**
 * Todos los que le tocan, habilitados o no.
 *
 * La diferencia importa en una sola pantalla: el árbol de clientes, que
 * muestra también los deshabilitados para poder volver a prenderlos.
 */
export async function todosMisClientes(): Promise<Cliente[]> {
  return recortaA(await miAlcance(), await todosLosClientes());
}

/**
 * Un cliente, si le toca.
 *
 * `null` tanto si no existe como si no es suyo, y a propósito: la pantalla que
 * lo recibe contesta «no encontrado» en los dos casos. Distinguirlos le diría
 * a quien prueba direcciones cuáles clientes tiene la agencia.
 */
export async function miCliente(id: string): Promise<Cliente | null> {
  const cliente = await clientePorId(id);
  if (!cliente) return null;
  return recortaA(await miAlcance(), [cliente]).length === 1 ? cliente : null;
}

/**
 * De qué cliente es una carpeta, si es de uno de los suyos.
 *
 * **Las acciones reciben identificadores de carpeta, no de cliente.** Entregar
 * un trabajo, cambiar el calendario, escribirle al cliente: todas llegan con
 * una carpeta de Drive. Sin esto, una carpeta ajena pasaba la validación de
 * «existe» y lo demás se deducía del servidor, que es justamente lo correcto
 * salvo que falte preguntar de quién es.
 *
 * Vale a cualquier hondura que muestre el árbol, y para la carpeta del cliente
 * misma. Se pregunta **como agencia**: la gestión trabaja también sobre lo que
 * escondió y sobre «Facturas», que el cliente no ve.
 */
export async function clienteDeMiCarpeta(carpetaId: string): Promise<Cliente | null> {
  const cliente = await clienteDeCarpeta(carpetaId, { comoAgencia: true });
  if (!cliente) return null;
  return recortaA(await miAlcance(), [cliente]).length === 1 ? cliente : null;
}

/**
 * Lo mismo que `clienteDeMiCarpeta`, pero si Drive no contestó **tira el
 * error** en vez de contestar `null`.
 *
 * Es para quien tiene que poder decir «Drive no contestó» en lugar de «no
 * existe» (ver `laPieza` en las acciones). Para autorizar sigue alcanzando con
 * la otra: ante la duda, no.
 */
export async function clienteDeMiCarpetaOFalla(carpetaId: string): Promise<Cliente | null> {
  const cliente = await clienteDeCarpetaOFalla(carpetaId, { comoAgencia: true });
  if (!cliente) return null;
  return recortaA(await miAlcance(), [cliente]).length === 1 ? cliente : null;
}

/**
 * Si ese cliente existe y le toca a quien pregunta.
 *
 * **Cuenta también los apagados, y hace falta que sea así.** Miraba
 * `misClientes()`, que son los habilitados: apagar un cliente era un camino de
 * ida, porque `cambiarCliente(id, "si")` contestaba «Ese cliente no existe»
 * sobre el botón que la propia pantalla seguía dibujando —el árbol lista los
 * apagados justamente para poder volver a prenderlos—. Lo mismo alcanzaba a la
 * clave y al teléfono, y al chat, que se lee desde la ficha de un cliente
 * apagado. Lo que separa «no es tuyo» de «está apagado» es el alcance, y eso lo
 * sigue mirando `todosMisClientes`.
 *
 * Vive acá, con las demás, porque estaba escrita dos veces letra por letra —en
 * las acciones y en las lecturas— con dos comentarios distintos explicando lo
 * mismo, y este módulo es el único lugar por el que la gestión pide clientes.
 */
export async function esClienteMioAunqueApagado(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    return (await todosMisClientes()).some((c) => c.id === id);
  } catch {
    return false;
  }
}

/** Si esa carpeta es de un cliente de los suyos. */
export const esCarpetaMia = async (carpetaId: string): Promise<boolean> =>
  (await clienteDeMiCarpeta(carpetaId)) !== null;

/**
 * El cliente de una carpeta **de trabajo** mía: mía, y que no cuelgue de
 * «Facturas».
 *
 * **Las acciones que escriben trabajo preguntaban solo «¿es mía?»**, y
 * «Facturas» lo es. La pantalla no ofrece entregar, unir ni asignar vueltas
 * ahí, pero el servidor no lo impedía: un pedido armado a mano marcaba las
 * facturas como piezas entregadas y le dejaba al cliente en el chat «Se
 * entregaron N piezas en Facturas». Las lecturas ya separaban por sección;
 * esto es lo mismo para las escrituras.
 *
 * Si Drive no contesta para decidirlo, se contesta que no: ante la duda, se
 * cierra.
 */
export async function clienteDeMiCarpetaDeTrabajo(carpetaId: string): Promise<Cliente | null> {
  const cliente = await clienteDeMiCarpeta(carpetaId);
  if (!cliente) return null;
  try {
    return (await cuelgaDeFacturas(carpetaId, [cliente.id])) ? null : cliente;
  } catch {
    return null;
  }
}

export const esCarpetaDeTrabajoMia = async (carpetaId: string): Promise<boolean> =>
  (await clienteDeMiCarpetaDeTrabajo(carpetaId)) !== null;

/** Si esta carpeta de este cliente cuelga de «Facturas». Lanza si Drive no contesta. */
export async function esDeFacturasDe(carpetaId: string, cliente: Cliente): Promise<boolean> {
  return cuelgaDeFacturas(carpetaId, [cliente.id]);
}

/**
 * Si quien pregunta puede **abrir** esta carpeta: que sea de un cliente suyo
 * y que la sección le corresponda.
 *
 * **Son dos preguntas y hacían falta las dos.** `esCarpetaMia` contesta la
 * primera, y con eso alcanzaba para leer el contenido de la carpeta
 * «Facturas» de un cliente propio sin tener la sección «Facturas»: los nombres
 * de archivo de una factura llevan número, cliente y a veces el importe, que
 * es exactamente lo que esa sección existe para separar.
 *
 * **Relanza si Drive no contesta.** `clienteDeMiCarpeta` traga el error y
 * contesta «de nadie», y con eso la pantalla decía «Esa carpeta no existe» de
 * una carpeta que estaba ahí. Quien llama distingue los dos casos.
 */
export async function puedoAbrirLaCarpeta(
  carpetaId: string,
  secciones: readonly Seccion[]
): Promise<boolean> {
  return (await clienteSiPuedoAbrir(carpetaId, secciones)) !== null;
}

/**
 * Lo mismo que `puedoAbrirLaCarpeta`, **devolviendo el cliente**.
 *
 * Quien abre una carpeta casi siempre necesita después saber de qué cliente
 * es —cuántas vueltas se acordaron con él, por ejemplo—, y lo volvía a
 * preguntar: la ventana del tablero averiguaba el cliente de la misma carpeta
 * tres veces seguidas. Con esto se averigua una y se pasa de mano.
 */
export async function clienteSiPuedoAbrir(
  carpetaId: string,
  secciones: readonly Seccion[]
): Promise<Cliente | null> {
  const cliente = await clienteDeMiCarpetaOFalla(carpetaId);
  if (!cliente) return null;
  return (await laSeccionLaAbre(carpetaId, cliente, secciones)) ? cliente : null;
}

/**
 * La mitad de la sección, **con el cliente ya comprobado**: si la carpeta
 * cuelga de «Facturas» hace falta esa sección, y si no, la del trabajo.
 *
 * Es para quien ya sabe de qué cliente es la carpeta —porque llegó con los dos
 * identificadores y comprobó el camino—: preguntarlo de nuevo con
 * `puedoAbrirLaCarpeta` era volver a buscar al cliente entre todos. **No
 * mira si el cliente está habilitado**: eso lo tiene que haber comprobado
 * quien lo trae. Lanza si Drive no contesta.
 */
export async function laSeccionLaAbre(
  carpetaId: string,
  cliente: Cliente,
  secciones: readonly Seccion[]
): Promise<boolean> {
  // Lo que se cobra es otra sección; el trabajo lo ven el árbol y el tablero.
  const necesita: Seccion[] = (await cuelgaDeFacturas(carpetaId, [cliente.id]))
    ? ["facturas"]
    : ["clientes", "tablero"];

  return necesita.some((s) => secciones.includes(s));
}

/**
 * Los avisos de los clientes que le tocan.
 *
 * **Un aviso nombra al cliente y la carpeta.** «Aprobó los stickers en Banners
 * de Cafe Otoño» le cuenta a quien lo lee exactamente lo que el alcance viene a
 * no mostrarle, y encima le infla el contador con cosas que no puede abrir.
 */
export async function misAvisos(): Promise<AvisoMio[]> {
  const [alcance, yo, avisos, clientes] = await Promise.all([
    miAlcance(),
    quienSoy(),
    losAvisos(),
    todosLosClientes().catch(() => null),
  ]);
  // **Los avisos de un cliente que ya no existe no cuentan.** Con alcance
  // «todos» pasaban todos, también los de una carpeta que dejó de estar
  // compartida: la campana marcaba avisos que no llevaban a ninguna parte.
  // Si Drive no contesta no se filtra nada: es peor esconder avisos de verdad.
  const existen = clientes ? new Set(clientes.map((c) => c.id)) : null;
  return avisos
    .filter((a) => alcanzaA(alcance, a.clienteId) && (!existen || existen.has(a.clienteId)))
    .map((a) => ({ ...a, loVi: loVio(a, yo?.id ?? null) }));
}

/**
 * Las carpetas de trabajo de los clientes que le tocan.
 *
 * Para validar lo que llega de afuera cuando además hace falta la lista entera
 * —guardar la configuración de una carpeta, por ejemplo—.
 */
export async function misCarpetas(): Promise<Set<string>> {
  const alcance = await miAlcance();
  const todas = await carpetasConSuCliente();
  if (alcance === "todos") return new Set(todas.keys());

  // **De una sola pasada sobre el mapa.** Preguntaba `esCarpetaMia` carpeta por
  // carpeta, en serie, y cada una de esas preguntas recorría a su vez todos los
  // clientes pidiéndole subcarpetas a Drive: con diez clientes y sesenta
  // carpetas eran hasta seiscientas llamadas encadenadas para validar un
  // formulario.
  const mias = new Set<string>();
  for (const [id, cliente] of todas) {
    if (alcanzaA(alcance, cliente.id)) mias.add(id);
  }
  return mias;
}

/**
 * Si algo —una carpeta a cualquier hondura, o un archivo— es de alguno de
 * **sus** clientes.
 *
 * Es lo que se pregunta antes de esconder o mostrar: `esCarpetaMia` alcanza
 * para las carpetas de primer nivel, pero lo que se esconde puede ser un
 * archivo o una subcarpeta, y para eso hay que subir por Drive hasta una raíz.
 * Las raíces son las de quien pregunta, no las de todos los clientes.
 */
export async function esDeMisClientes(id: string): Promise<boolean> {
  if (!id) return false;
  return cuelgaDeAlguna(
    id,
    (await misClientes()).map((c) => c.id)
  );
}

/**
 * Si esa carpeta cuelga de ese cliente —directo o más abajo—, y el cliente es
 * de los suyos.
 *
 * Existe porque las pantallas reciben los dos identificadores por la
 * dirección, y creerle a la dirección era el error: con un cliente propio en
 * la primera parte y una carpeta ajena en la segunda, se leía la carpeta
 * ajena.
 */
export async function esCarpetaDeMiCliente(clienteId: string, carpetaId: string): Promise<boolean> {
  if (!carpetaId || !(await miCliente(clienteId))) return false;
  return (await cadenaHasta(carpetaId, clienteId)).length > 0;
}
