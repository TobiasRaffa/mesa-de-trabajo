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
import { ajustesDe, carpetasConLink, esCarpetaDeFacturas } from "@/lib/ajustes";
import { clientesHabilitados, type Cliente } from "@/lib/clientes";
import { subcarpetasDe } from "@/lib/google";
import { errorDeSecretoCorto, estadoDelSecreto } from "@/lib/entorno";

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

  // **Un secreto corto no se saltea en silencio.** Antes, uno de menos de 32
  // caracteres se ignoraba y se firmaba con el guardado: quien lo había
  // cargado creía que las galletas salían con el suyo. En producción eso no
  // arranca (también lo frena `revisarLoQueInternetExige` al compilar); en la
  // máquina de desarrollo se avisa y se sigue con el guardado, como antes.
  const estado = estadoDelSecreto();
  if (estado === "bien") {
    enMemoria = process.env.SECRETO_DE_SESION!.trim();
    return enMemoria;
  }
  if (estado === "corto") {
    if (process.env.NODE_ENV === "production") throw errorDeSecretoCorto();
    console.warn(`[acceso] ${errorDeSecretoCorto().message} Se usa el secreto guardado.`);
  }

  const anotado = await guardado.leer();
  if (anotado) {
    enMemoria = anotado;
    return anotado;
  }

  // **En un solo paso, y se usa el que quedó.** Con leer y después escribir,
  // dos pedidos a la vez generaban cada uno el suyo y el último pisaba al
  // primero: las galletas firmadas con el que se perdió dejaban de valer y esos
  // clientes rebotaban a la puerta sin saber por qué.
  const nuevo = randomBytes(32).toString("base64url");
  const quedo = await guardado.cambiar((actual) => actual || nuevo);
  enMemoria = quedo;
  return quedo;
}

export { normalizarTag } from "@/dominio/claves";


// ---------------------------------------------------------------------------

export type Puerta =
  | { tipo: "cliente"; cliente: Cliente }
  | { tipo: "carpeta"; cliente: Cliente; carpetaId: string; carpetaNombre: string };

/**
 * No se pudo averiguar a dónde lleva un link: la base o Drive no contestaron.
 *
 * **No es lo mismo que «no lleva a ningún lado».** Antes los dos daban `null`,
 * y un corte de Supabase se le mostraba al cliente como «Este link no está
 * disponible»: creía que se lo habían dado de baja, y del lado de la agencia
 * no quedaba ni una línea en el registro. Ahora esto se registra y sube hasta
 * la pantalla de error del portal, que le dice que pruebe en un rato.
 */
export class PuertaSinRespuesta extends Error {
  override name = "PuertaSinRespuesta";
}

/**
 * Anota en el registro qué no se pudo leer, y arma el error para que suba.
 * **Sin el token**: es la mitad de la llave del cliente.
 */
function sinRespuesta(que: string, causa: unknown): PuertaSinRespuesta {
  console.error(`[acceso] No se pudo leer ${que} para abrir un link del portal:`, causa);
  return new PuertaSinRespuesta(`No se pudo leer ${que} para abrir un link del portal.`, {
    cause: causa,
  });
}

/**
 * A dónde lleva un link, o `null` si no lleva a ningún lado.
 *
 * Un link que no existe y un cliente apagado dan lo mismo: `null`. Distinguir
 * los dos casos le diría a quien prueba links si acertó a medias.
 *
 * **Si no se pudo averiguar, lanza `PuertaSinRespuesta`** —ver arriba—: eso no
 * le dice nada a quien prueba links, porque pasa igual con cualquier token.
 */
export async function puertaDe(token: string): Promise<Puerta | null> {
  if (!token) return null;

  let clientes: Cliente[];
  try {
    clientes = await clientesHabilitados();
  } catch (error) {
    throw sinRespuesta("la lista de clientes", error);
  }

  const porCliente = clientes.find((c) => c.token === token);
  if (porCliente) return { tipo: "cliente", cliente: porCliente };

  // Un link de carpeta. El token dice qué carpeta; Drive confirma que esa
  // carpeta sigue colgando de un cliente habilitado, y nada más que eso.
  let carpetaId: string | undefined;
  try {
    carpetaId = (await carpetasConLink())[token];
  } catch (error) {
    throw sinRespuesta("los links de carpeta", error);
  }
  if (!carpetaId) return null;

  let visible: boolean;
  try {
    visible = (await ajustesDe(carpetaId)).visible;
  } catch (error) {
    throw sinRespuesta("los ajustes de la carpeta", error);
  }
  if (!visible) return null;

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
      // **Un link nunca abre «Facturas».** El permiso de archivos reconoce la
      // raíz antes de mirar si es la de facturas, así que un link a esa
      // carpeta servía sus archivos. Ya no se puede generar uno; esto cierra
      // también los que se hubieran generado antes.
      if (esCarpetaDeFacturas(carpeta.name)) return null;
      return { tipo: "carpeta", cliente, carpetaId, carpetaNombre: carpeta.name };
    }
  }

  // **No apareció, pero no se pudo mirar en todos lados.** La carpeta puede
  // ser justo del cliente cuya lectura falló: decir «no está disponible» sería
  // la misma mentira de arriba, con Drive en vez de la base.
  const fallo = deCadaUno.find((r) => r.status === "rejected");
  if (fallo) throw sinRespuesta("las carpetas de Drive", fallo.reason);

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
 * De quién es la galleta: el cliente al que se firmó, y desde cuándo vale su
 * tag. Es lo mismo que trae `Cliente`, así que quien llama le pasa el suyo.
 */
export type DuenoDeGalleta = { id: string; tagDesde?: number };

/**
 * El valor de la galleta: **cuándo entró, y la firma de eso, del cliente y del
 * tag**.
 *
 * **La firma lleva adentro desde cuándo vale el tag (`tagDesde`).** Cambiarle
 * el tag a un cliente tiene que echar a quien ya había entrado. Antes eso se
 * decidía comparando la fecha de la galleta con la del tag, con dos segundos
 * de margen por relojes distintos: una galleta emitida en esos dos segundos,
 * con el tag viejo, seguía valiendo. Ahora se firma con el `tagDesde` del
 * momento, y se verifica con el de ahora: si el tag cambió, la firma no da, por
 * construcción y sin margen.
 *
 * **Y lleva adentro el cliente.** Firmaba solo el link: si una carpeta con link
 * se pasaba de un cliente a otro —se mueve en Drive, pasa—, la galleta que se
 * ganó con la clave del primero abría la carpeta en el segundo, sin haber
 * puesto nunca su clave. Con el cliente en la firma, la galleta vale para
 * quien la emitió y para nadie más. Las galletas de antes de esto dejan de
 * valer: se vuelve a poner la clave una vez.
 */
export async function valorDeGalleta(
  token: string,
  dueno: DuenoDeGalleta,
  ahora = Date.now()
): Promise<string> {
  const emitida = Math.floor(ahora / 1000);
  return `${emitida}.${await firmaDeEntrada(token, emitida, dueno)}`;
}

async function firmaDeEntrada(
  token: string,
  emitida: number,
  dueno: DuenoDeGalleta
): Promise<string> {
  return createHmac("sha256", await secreto())
    .update(`entro:${token}:${dueno.id}:${emitida}:${dueno.tagDesde ?? 0}`)
    .digest("base64url");
}

/**
 * Si la galleta la firmamos nosotros, para este link, este cliente y el tag de
 * hoy.
 *
 * Compara en tiempo constante: comparar con `===` tarda distinto según cuántos
 * caracteres coinciden, y esa diferencia se puede medir para ir adivinando la
 * firma de a un carácter.
 */
export async function galletaValida(
  token: string,
  valor: string | undefined,
  /** El cliente, con su `tagDesde` **de ahora**: lo de antes no entra. */
  dueno: DuenoDeGalleta
): Promise<boolean> {
  return (await emitidaDeGalleta(token, valor, dueno)) !== null;
}

/**
 * Cuándo se emitió la galleta, si la firmamos nosotros para este cliente y con
 * este tag. `null` si no vale.
 *
 * **La fecha también se mira, aunque esté bien firmada.** Una de más de un mes
 * es una que el navegador debería haber tirado: el servidor no le cree al
 * `maxAge`. Y una que viene de más de un minuto en el futuro no la armó este
 * servidor en un día normal.
 */
async function emitidaDeGalleta(
  token: string,
  valor: string | undefined,
  dueno: DuenoDeGalleta,
  ahora = Date.now()
): Promise<number | null> {
  if (!valor) return null;
  const [enTexto, firma] = valor.split(".");
  const emitida = Number(enTexto);
  if (!firma || !Number.isInteger(emitida)) return null;
  const segundos = Math.floor(ahora / 1000);
  if (emitida > segundos + DEL_FUTURO) return null;
  if (segundos - emitida > DURACION_DE_GALLETA) return null;
  const a = Buffer.from(await firmaDeEntrada(token, emitida, dueno));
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
  } catch (error) {
    // Si no se puede saber quiénes son los clientes, nadie entró: es lo
    // seguro. **Pero queda en el registro**: si no, un corte de la base se veía
    // como clientes que «se salían solos» y nadie sabía por qué.
    console.error("[acceso] No se pudo leer la lista de clientes para saber quién entró:", error);
    return null;
  }

  // Primero los links de cliente: una firma cada uno y no tocan Drive.
  for (const cliente of clientes) {
    const valor = galletas.get(await nombreDeGalleta(cliente.token))?.value;
    if (await galletaValida(cliente.token, valor, cliente)) return { cliente };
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

    // **La firma se verifica con cada cliente candidato.** Desde un link de
    // carpeta el cliente se sabe recién después, así que se prueba con cada
    // uno y su `tagDesde` —son firmas, no tocan Drive— y Drive solo confirma
    // la carpeta para los que dan. Una galleta de antes de que le cambiaran la
    // clave al cliente no da con ninguno, y una emitida para otro cliente
    // tampoco: la carpeta pudo haberse mudado de uno a otro.
    const posibles: Cliente[] = [];
    for (const cliente of suCliente ? [suCliente] : clientes) {
      if ((await emitidaDeGalleta(token, valor, cliente)) !== null) {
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
