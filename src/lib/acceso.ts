// Cómo entra un cliente al portal.
//
// Son **dos factores**, y ninguno sirve solo:
//
//   1. **El link.** 96 bits al azar en la dirección. Adivinarlo probando no es
//      una estrategia. Hay uno por cliente —que muestra todas sus carpetas— y
//      uno por carpeta —que muestra esa sola—. Uno de cada, estable: el link se
//      manda una vez y se guarda; si cambiara, el que el cliente tiene dejaría
//      de servir.
//
//   2. **El tag.** Una palabra que elige la agencia y le pasa al cliente por
//      otro lado. Es lo que hace que un link reenviado sin querer no alcance.
//
// **El tag no viaja en la dirección**, ni siquiera después de acertarlo. Si
// estuviera en la URL, la llave quedaría escrita en la puerta: se copia al
// mandar el link, aparece en el historial y viaja en la cabecera `Referer` de
// cualquier cosa que se abra desde adentro.
//
// Lo que queda después de acertar es una galleta firmada por el servidor. No
// guarda el tag, guarda «este navegador ya acertó el de este link»: leerla no
// sirve para entrar a otro lado, y fabricarla necesita la llave del servidor.

import { intentarYFrenar, olvidarErrores, type Limite } from "@/lib/frenos";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { documento } from "@/lib/almacen";
import { ajustesDe, carpetasConLink } from "@/lib/ajustes";
import { clientesHabilitados, type Cliente } from "@/lib/clientes";
import { subcarpetasDe } from "@/lib/google";

const esTexto = (v: unknown): v is string => typeof v === "string" && v.length >= 32;

const guardado = documento<string>("secreto", esTexto, "");

let enMemoria: string | null = null;

/**
 * La llave con la que se firman las galletas.
 *
 * Se genera sola la primera vez. Borrarla no rompe nada: lo único que pasa es
 * que todos los clientes tienen que volver a poner su clave.
 *
 * En internet conviene ponerla como variable de entorno: si la aplicación
 * corre en más de una máquina, cada una generaría la suya y las sesiones se
 * caerían al saltar de una a otra.
 */
async function secreto(): Promise<string> {
  if (enMemoria) return enMemoria;

  const delEntorno = process.env.SECRETO_DE_SESION?.trim();
  if (delEntorno && delEntorno.length >= 32) {
    enMemoria = delEntorno;
    return delEntorno;
  }

  const anotado = await guardado.leer();
  if (anotado) {
    enMemoria = anotado;
    return anotado;
  }

  const nuevo = randomBytes(32).toString("base64url");
  await guardado.escribir(nuevo);
  enMemoria = nuevo;
  return nuevo;
}

/**
 * Deja un tag comparable: sin acentos, sin mayúsculas, sin espacios de más.
 *
 * Lo escribe una persona a mano, en un teléfono, probablemente apurada.
 * «Café Otoño», «cafe otono» y «  CAFÉ  OTOÑO » tienen que ser el mismo tag,
 * porque para quien lo escribe lo son.
 */
export function normalizarTag(tag: string): string {
  // El rango de acentos se arma desde un texto con escapes y no se escribe
  // tal cual: escrito, es invisible en el fuente y cualquier herramienta que
  // toque el archivo se lo puede comer sin que nada avise. Ya paso una vez.
  const ACENTOS = new RegExp("[\u0300-\u036f]", "g");
  return tag
    .normalize("NFD")
    .replace(ACENTOS, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}


// ---------------------------------------------------------------------------

export type Puerta =
  | { tipo: "cliente"; cliente: Cliente }
  | { tipo: "carpeta"; cliente: Cliente; carpetaId: string; carpetaNombre: string };

/**
 * A dónde lleva un link, o `null` si no lleva a ningún lado.
 *
 * Un link que no existe y un cliente apagado dan lo mismo: `null`. Distinguir
 * los dos casos le diría a quien prueba links si acertó a medias.
 */
export async function puertaDe(token: string): Promise<Puerta | null> {
  if (!token) return null;

  let clientes: Cliente[];
  try {
    clientes = await clientesHabilitados();
  } catch {
    return null;
  }

  const porCliente = clientes.find((c) => c.token === token);
  if (porCliente) return { tipo: "cliente", cliente: porCliente };

  // Un link de carpeta. El token dice qué carpeta; Drive confirma que esa
  // carpeta sigue colgando de un cliente habilitado, y nada más que eso.
  const carpetaId = (await carpetasConLink())[token];
  if (!carpetaId) return null;

  const ajustes = await ajustesDe(carpetaId);
  if (!ajustes.visible) return null;

  // **Las carpetas de todos los clientes a la vez**, y no de a uno: eran un
  // viaje a Drive por cliente en fila, en cada visita por un link de carpeta.
  // Gana el primero en el orden de siempre, igual que cuando se iba de a uno.
  // `allSettled`: un cliente cuya carpeta no se puede leer no invalida a los
  // demás.
  const deCadaUno = await Promise.allSettled(clientes.map((c) => subcarpetasDe(c.id)));
  for (const [i, cliente] of clientes.entries()) {
    const suyas = deCadaUno[i];
    if (suyas.status !== "fulfilled") continue;
    const carpeta = suyas.value.find((c) => c.id === carpetaId);
    if (carpeta) {
      return { tipo: "carpeta", cliente, carpetaId, carpetaNombre: carpeta.name };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------

/** El nombre de la galleta de este link. No dice de quién es. */
export async function nombreDeGalleta(token: string): Promise<string> {
  const firma = createHmac("sha256", await secreto()).update(`nombre:${token}`).digest("base64url");
  return `mdt_${firma.slice(0, 20)}`;
}

/**
 * Cuánto dura la galleta del portal, en segundos: un mes. Lo suficiente para
 * no pedirle el tag en cada revisión.
 *
 * Vive acá y no en la acción que la pone porque la usan los dos lados: la
 * acción le pone ese `maxAge`, y `emitidaDeGalleta` rechaza una galleta más
 * vieja que eso aunque el navegador la siga mandando —el `maxAge` lo cumple
 * el navegador, no el servidor—.
 */
export const DURACION_DE_GALLETA = 60 * 60 * 24 * 30;

/**
 * Cuánto puede venir del futuro una galleta: relojes de máquinas distintas.
 * Más que esto no es un reloj atrasado, es una galleta que no armamos hoy.
 */
const DEL_FUTURO = 60;

/**
 * El valor de la galleta: **cuándo entró, y la firma de eso y del tag**.
 *
 * **La firma lleva adentro desde cuándo vale el tag (`tagDesde`).** Cambiarle
 * el tag a un cliente tiene que echar a quien ya había entrado. Antes eso se
 * decidía comparando la fecha de la galleta con la del tag, con dos segundos
 * de margen por relojes distintos: una galleta emitida en esos dos segundos,
 * con el tag viejo, seguía valiendo. Ahora se firma con el `tagDesde` del
 * momento, y se verifica con el de ahora: si el tag cambió, la firma no da, por
 * construcción y sin margen.
 */
export async function valorDeGalleta(
  token: string,
  tagDesde?: number,
  ahora = Date.now()
): Promise<string> {
  const emitida = Math.floor(ahora / 1000);
  return `${emitida}.${await firmaDeEntrada(token, emitida, tagDesde)}`;
}

async function firmaDeEntrada(
  token: string,
  emitida: number,
  tagDesde: number | undefined
): Promise<string> {
  return createHmac("sha256", await secreto())
    .update(`entro:${token}:${emitida}:${tagDesde ?? 0}`)
    .digest("base64url");
}

/**
 * Si la galleta la firmamos nosotros, para este link y para el tag de hoy.
 *
 * Compara en tiempo constante: comparar con `===` tarda distinto según cuántos
 * caracteres coinciden, y esa diferencia se puede medir para ir adivinando la
 * firma de a un carácter.
 */
export async function galletaValida(
  token: string,
  valor: string | undefined,
  /** Desde cuándo vale el tag del cliente, **el de ahora**: lo de antes no entra. */
  tagDesde?: number
): Promise<boolean> {
  return (await emitidaDeGalleta(token, valor, tagDesde)) !== null;
}

/**
 * Cuándo se emitió la galleta, si la firmamos nosotros con este tag. `null` si
 * no vale.
 *
 * **La fecha también se mira, aunque esté bien firmada.** Una de más de un mes
 * es una que el navegador debería haber tirado: el servidor no le cree al
 * `maxAge`. Y una que viene de más de un minuto en el futuro no la armó este
 * servidor en un día normal.
 */
async function emitidaDeGalleta(
  token: string,
  valor: string | undefined,
  tagDesde: number | undefined,
  ahora = Date.now()
): Promise<number | null> {
  if (!valor) return null;
  const [enTexto, firma] = valor.split(".");
  const emitida = Number(enTexto);
  if (!firma || !Number.isInteger(emitida)) return null;
  const segundos = Math.floor(ahora / 1000);
  if (emitida > segundos + DEL_FUTURO) return null;
  if (segundos - emitida > DURACION_DE_GALLETA) return null;
  const a = Buffer.from(await firmaDeEntrada(token, emitida, tagDesde));
  const b = Buffer.from(firma);
  return a.length === b.length && timingSafeEqual(a, b) ? emitida : null;
}

// ---------------------------------------------------------------------------

/**
 * Cuántas veces se erró la clave de cada link, para no dejar probar de a mil.
 *
 * La cuenta vive en el almacén y no en memoria: en internet cada pedido puede
 * caer en otra máquina, y ocho intentos repartidos entre ocho máquinas con la
 * cuenta en cero no los frena nadie. Está explicado en `lib/frenos.ts`.
 *
 * Diez minutos, y no un minuto como la puerta de la agencia: del lado del
 * cliente el que erra ocho veces seguidas no es alguien que se equivocó, es
 * alguien probando. Y el cliente tiene la clave anotada donde la agencia se la
 * mandó, así que esperar no le cuesta lo que le costaría a quien la recuerda
 * de memoria.
 */
const LIMITE: Limite = { tope: 8, espera: 10 * 60 * 1000 };

const porLink = (token: string) => `portal:${token}`;

/**
 * Cuenta el intento y dice si con este ya hay que frenar, **en un solo paso**.
 *
 * Reemplaza al par «¿está frenado?» + «anotá el error», que entre los dos
 * dejaba pasar una ráfaga: todos preguntaban antes de que ninguno sumara. Ese
 * par ya no existe acá, a propósito: dejarlo exportado era invitar a volver a
 * usarlo.
 */
export const intentarConFreno = (token: string): Promise<boolean> =>
  intentarYFrenar(porLink(token), LIMITE);

export const olvidarIntentos = (token: string): Promise<void> =>
  olvidarErrores(porLink(token));

// ---------------------------------------------------------------------------

/**
 * **Quién entró.** La única fuente de verdad sobre eso en toda la aplicación.
 *
 * Devuelve el cliente cuya puerta abrió este navegador, o `null` si no abrió
 * ninguna. Todo lo que muestre o toque datos de un cliente sale de acá: si
 * alguien escribe una pantalla nueva y no la llama, no autentica a nadie, y
 * eso es exactamente el error que ya cometimos tres veces.
 *
 * Sirve tanto el link del cliente como el de cualquiera de sus carpetas: las
 * dos puertas llevan al mismo cliente. Se prueban primero los del cliente
 * porque son una firma cada uno y no tocan Drive; recién si ninguno acierta se
 * miran los de carpeta.
 */
export async function clienteQueEntro(
  galletas: { get(nombre: string): { value: string } | undefined }
): Promise<Cliente | null> {
  return (await entradaDe(galletas))?.cliente ?? null;
}

/**
 * Por dónde entró este navegador: el cliente, y la carpeta si entró por el
 * link de una carpeta sola.
 *
 * **Un link de carpeta abre esa carpeta, no el cliente entero.** Es lo que
 * promete la pantalla que lo genera —«si querés mandarle esa carpeta sola»—,
 * y durante un tiempo fue mentira del lado de las acciones: la galleta decía
 * «entró a algo de este cliente» y con eso se aprobaba, se pedían cambios o
 * se escribía sobre cualquier carpeta del cliente, sabiendo su identificador.
 * Ahora la entrada dice de qué carpeta es, y quien hace algo con otra carpeta
 * se queda afuera.
 */
export type Entrada = {
  cliente: Cliente;
  /** La carpeta por la que entró, si fue por un link de carpeta. */
  carpeta?: string;
  /**
   * Todas las carpetas de ese cliente cuyo link abrió este navegador, con
   * `carpeta` primera.
   *
   * Un link por mes o por campaña es el uso normal, y las galletas viajan
   * todas juntas: quedándose con la primera, la página de la segunda abría
   * pero sus acciones contestaban «No encontramos esa carpeta.».
   */
  carpetas?: string[];
};

export async function entradaDe(
  galletas: { get(nombre: string): { value: string } | undefined }
): Promise<Entrada | null> {
  let clientes: Cliente[];
  try {
    clientes = await clientesHabilitados();
  } catch {
    // Si no se puede saber quiénes son los clientes, nadie entró.
    return null;
  }

  // Primero los links de cliente: una firma cada uno y no tocan Drive.
  for (const cliente of clientes) {
    const valor = galletas.get(await nombreDeGalleta(cliente.token))?.value;
    if (await galletaValida(cliente.token, valor, cliente.tagDesde)) return { cliente };
  }

  // Después los de carpeta: el token sale del almacén, y Drive solo confirma
  // la carpeta que la galleta nombra, en vez de recorrerlas todas.
  //
  // Se juntan todas las del mismo cliente —el de la primera que acierta—, no
  // solo la primera: ver `Entrada.carpetas`.
  let suCliente: Cliente | null = null;
  const suyas: string[] = [];
  const hijasDe = new Map<string, Promise<Array<{ id: string }>>>();

  for (const [token, carpetaId] of Object.entries(await carpetasConLink())) {
    const valor = galletas.get(await nombreDeGalleta(token))?.value;
    if (!valor) continue;

    // **La firma se verifica con el tag del cliente candidato.** Desde un link
    // de carpeta el cliente se sabe recién después, así que se prueba con el
    // `tagDesde` de cada uno —son firmas, no tocan Drive— y Drive solo
    // confirma la carpeta para los que dan. Una galleta de antes de que le
    // cambiaran la clave al cliente no da con ninguno.
    const posibles: Cliente[] = [];
    for (const cliente of suCliente ? [suCliente] : clientes) {
      if ((await emitidaDeGalleta(token, valor, cliente.tagDesde)) !== null) {
        posibles.push(cliente);
      }
    }
    if (posibles.length === 0) continue;

    // **Una carpeta apagada no abre, tampoco con la galleta puesta.** La
    // puerta ya lo cortaba, pero esto es lo que miran las acciones y `/api`:
    // quien había entrado seguía hasta treinta días bajando los archivos,
    // escribiendo en el chat y aprobando, con la carpeta ya apagada.
    if (!(await ajustesDe(carpetaId)).visible) continue;

    for (const cliente of posibles) {
      try {
        if (!hijasDe.has(cliente.id)) hijasDe.set(cliente.id, subcarpetasDe(cliente.id));
        const carpetas = await hijasDe.get(cliente.id)!;
        if (carpetas.some((c) => c.id === carpetaId)) {
          suCliente = cliente;
          suyas.push(carpetaId);
          break;
        }
      } catch {
        // Un cliente cuya carpeta no se puede leer no invalida a los demás.
      }
    }
  }

  return suCliente ? { cliente: suCliente, carpeta: suyas[0], carpetas: suyas } : null;
}

/**
 * Si este navegador entró a algo de **este** cliente.
 *
 * Es `clienteQueEntro` y una comparación. Escrito aparte se le habría ido la
 * mano a alguno de los dos con el tiempo, y el que se quedara viejo sería el
 * que autoriza.
 */
export async function entroAlCliente(
  clienteId: string,
  galletas: { get(nombre: string): { value: string } | undefined }
): Promise<boolean> {
  return (await clienteQueEntro(galletas))?.id === clienteId;
}
