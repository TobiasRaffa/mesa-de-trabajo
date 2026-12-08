// Quién de la agencia está usando la aplicación, y qué le toca ver.
//
// **Es la única función de toda la aplicación que contesta esa pregunta.** Todo
// lo que queda anotado —quién mandó un mensaje, quién entregó, quién reabrió—
// pasa por acá. Durante mucho tiempo contestó «no sé» y todo quedó firmado «El
// equipo»; ahora lee la galleta que dejó la puerta y contesta el nombre. No
// hubo que tocar nada de lo que anota: ese era el punto de que esto existiera
// vacío.
//
// Hubo por un rato un desplegable al pie de la barra para elegir quién sos, y
// se sacó: elegirse a uno mismo de una lista no es una sesión. Si alguien se
// olvida de cambiarlo, lo que queda anotado es mentira, y una anotación que a
// veces miente es peor que no tenerla. Mejor decir «El equipo» hasta que se
// pueda decir la verdad.
//
// **Ya no contesta «no sé» con una sesión abierta.** Hubo una llave del equipo
// que abría una sesión sin persona mientras nadie tuviera contraseña, para
// poder entrar a cargarlas. Se fue: la primera persona admin se carga en la
// base con un código de alta, y cada una entra con su correo y su contraseña.
// Si hay sesión, hay alguien detrás; si no se sabe quién, no hay sesión.
//
// **Y ahora contesta además qué puede ver.** Se calcula cada vez a partir del
// rol guardado y no se lleva adentro de la galleta: si viajara en la galleta,
// quitarle el acceso a alguien no haría efecto hasta que volviera a entrar, y
// «le saqué el acceso» tiene que querer decir ahora.

import { cookies } from "next/headers";
import { GALLETA_DE_GESTION, leerGalleta } from "@/lib/contrasena";
import { claveCorrecta, claveDesde } from "@/lib/claves";
import { salioEl } from "@/lib/salidas";
import { intentarYFrenar, olvidarErrores, type Limite } from "@/lib/frenos";
import {
  alcanceDePersona,
  personaPorId,
  seccionesDePersona,
  type Persona,
} from "@/lib/equipo";
import { abarca, type Alcance, type Seccion } from "@/dominio/roles";
import { NOMBRE_DE_LA_AGENCIA } from "@/dominio/agencia";
import { porPedido } from "@/lib/porPedido";

/** Cómo se firma lo que no lo manda una persona identificada. */
export const LA_AGENCIA = "El equipo";

/**
 * Cuántas veces se puede errar la contraseña propia antes de esperar.
 *
 * Más holgado que el de la puerta: acá ya entró, y equivocarse escribiendo la
 * suya es normal. Lo que corta es probar de a cientos.
 */
const LIMITE_PROPIO: Limite = { tope: 10, espera: 15 * 60 * 1000 };

/**
 * El identificador con el que firmaba sus galletas la llave del equipo.
 *
 * Esa sesión sin persona ya no existe, pero una galleta de entonces puede
 * seguir en algún navegador, bien firmada y sin vencer. Se rechaza a propósito
 * y por su nombre, en vez de confiar en que nadie del equipo tenga ese id.
 */
const ID_DE_LA_LLAVE_VIEJA = "equipo";

export type Sesion = {
  /** Quién es. Siempre hay alguien: sin persona no hay sesión. */
  persona: Persona;
  /** Qué partes de la gestión le tocan. */
  secciones: Seccion[];
  /** A qué clientes llega. `"todos"` son los que haya, hoy y mañana. */
  clientes: Alcance;
};

/**
 * Qué hay detrás de una galleta cualquiera.
 *
 * Recibe el valor en vez de leerlo porque **la puerta no puede leer galletas
 * como las lee una pantalla**: `proxy.ts` corre antes de que exista un pedido
 * con `cookies()`, y tiene las suyas en la mano. Que las dos respuestas salgan
 * de la misma función es justamente lo que evita que la puerta y las pantallas
 * terminen opinando distinto sobre quién sos.
 */
export async function quienLleva(galleta: string | undefined): Promise<Sesion | null> {
  // **En el sitio del portal no hay agencia, y eso no depende de la
  // configuración.** Si alguien cargara ahí `CLAVE_DE_ADMIN` por error, una
  // galleta de gestión empezaría a abrir las rutas de archivos. Acá no abre nada.
  if (process.env.SOLO_PORTAL === "1") return null;

  const leida = leerGalleta(galleta);
  if (!leida) return null;

  // **Una vez por pedido, y nunca entre uno y otro.** La puerta, el cerrojo de
  // la acción, el alcance y la firma preguntan lo mismo varias veces en un solo
  // clic, y cada respuesta son viajes a la base. Se recuerda solo mientras dura
  // el pedido (ver `porPedido`): quitarle el acceso a alguien vale en el clic
  // siguiente. La clave es la galleta entera, ya validada: otra galleta en el
  // mismo pedido es otra pregunta.
  return porPedido(`sesion:${galleta}`, () => sesionDe(leida));
}

async function sesionDe({
  personaId: id,
  emitida,
}: {
  personaId: string;
  emitida: number;
}): Promise<Sesion | null> {
  // **Ya no existe una sesión sin persona.** Antes la llave del equipo abría una
  // sesión de admin mientras nadie tuviera contraseña. Una galleta de ese tipo,
  // si el navegador la sigue mandando, no abre nada.
  if (id === ID_DE_LA_LLAVE_VIEJA) return null;

  // **Las tres preguntas salen juntas.** Eran tres viajes a la base uno detrás
  // del otro —la persona, desde cuándo vale su contraseña, cuándo salió— y los
  // dos últimos se preguntan por el mismo identificador que trae la galleta.
  // Las comprobaciones de abajo son las mismas y en el mismo orden.
  const [persona, desdeDeLaGalleta, salidaDeLaGalleta] = await Promise.all([
    personaPorId(id),
    claveDesde(id),
    salioEl(id),
  ]);
  // Se fue del equipo: la galleta que le quedó en el navegador no abre nada.
  if (!persona) return null;

  // Lo de la contraseña y la salida va por el identificador **de la ficha**,
  // como siempre. Es el mismo que el de la galleta salvo que alguien haya
  // cargado una ficha a mano con otro adentro; en ese caso raro se vuelve a
  // preguntar por el de la ficha, y la respuesta es la de antes.
  const mismo = persona.id === id;
  const [desde, salio] = mismo
    ? [desdeDeLaGalleta, salidaDeLaGalleta]
    : await Promise.all([claveDesde(persona.id), salioEl(persona.id)]);

  // Sin contraseña no hay sesión: se la reiniciaron, y hasta que elija otra no
  // entra nadie con su nombre. Y una galleta de antes de la contraseña actual
  // es de la contraseña anterior, que ya no existe.
  //
  // **Las dos fechas se comparan en segundos, y por eso.** La galleta guarda
  // el segundo en que se emitió; la contraseña, el milisegundo en que se puso.
  // Comparar `emitida * 1000` contra los milisegundos truncaba la galleta hacia
  // abajo y la dejaba siempre por detrás: elegir la contraseña y entrar pasan
  // en el mismo segundo, así que la sesión recién abierta se rechazaba a sí
  // misma y quien estrenaba contraseña rebotaba a la puerta.
  //
  // Redondear las dos al segundo le da el beneficio de la duda a la galleta
  // emitida dentro del mismo segundo. Lo que se pierde es echar a una sesión
  // abierta en ese segundo; lo que se gana es que estrenar contraseña funcione.
  if (desde === null || emitida < Math.floor(desde / 1000)) return null;

  // Y una galleta de antes de su última salida tampoco: «Salir» cierra todas.
  // Dos segundos de margen: la salida y la galleta pueden anotarse en máquinas
  // distintas, y un reloj apenas adelantado rechazaba la sesión recién abierta.
  if (emitida < Math.floor(salio / 1000) - 2) return null;

  return {
    persona,
    secciones: seccionesDePersona(persona),
    clientes: alcanceDePersona(persona),
  };
}

/**
 * Lo mismo, desde una pantalla o una acción.
 *
 * **Se resuelve una sola vez por pedido.** Contestarla no es gratis: lee la
 * galleta, busca a la persona y busca desde cuándo vale su contraseña, y las
 * dos últimas son viajes a la base. Una acción cualquiera la pregunta cuatro o
 * cinco veces —el cerrojo de sección, el alcance de clientes, la firma con la
 * que queda anotado lo que hace— más las de la puerta, así que eran diez
 * viajes por clic donde alcanza con dos. Lo recuerda `quienLleva`, por pedido:
 * en un render con `cache` de React —que era lo único que había, y en las
 * acciones no recordaba nada— y en una acción o ruta envuelta en `enUnPedido`.
 * Entre pedidos no se recuerda nada, que es lo que hace que quitarle el acceso
 * a alguien valga **ahora**.
 */
export async function miSesion(): Promise<Sesion | null> {
  return quienLleva((await cookies()).get(GALLETA_DE_GESTION)?.value);
}

/**
 * Quién está usando esto, o `null` si no se sabe.
 *
 * Devuelve la persona entera y no su identificador: quien pregunta casi siempre
 * quiere el nombre o el correo, y hacerle buscar la persona después sería
 * repartir la misma búsqueda por toda la aplicación.
 */
export async function quienSoy(): Promise<Persona | null> {
  return (await miSesion())?.persona ?? null;
}

/**
 * Si quien está usando esto puede entrar a una sección.
 *
 * **Es el segundo cerrojo de las acciones de servidor.** El primero es la
 * puerta: una acción se manda a la dirección de la pantalla que la dibujó, así
 * que un POST de una acción de Admin llega a `/gestion/admin` y se rebota como
 * cualquier otra cosa. Pero eso depende de en qué pantalla se dibujó el
 * formulario, que es una decisión de quien arma la pantalla y puede cambiar
 * mañana sin que nadie se acuerde de esto. Una acción es un endpoint público:
 * la que cambia quién entra a qué tiene que preguntarlo ella misma.
 */
export async function puedoVer(seccion: Seccion): Promise<boolean> {
  return (await miSesion())?.secciones.includes(seccion) ?? false;
}

/**
 * Si quien está usando esto entra a **alguna** de estas secciones.
 *
 * **Es el mismo segundo cerrojo, para las acciones que no son de Admin.** Una
 * server action es invocable desde cualquier dirección: el `Next-Action` la
 * encuentra por su identificador, no por la ruta a la que llega el POST, así
 * que la separación por sección de la puerta —que mira la ruta— no la alcanza.
 * Se comprobó: las acciones de la pantalla de Clientes se ejecutan igual
 * posteadas a `/gestion/facturas`. Sin esto, quien solo factura podía leer y
 * tocar los clientes, los chats y las piezas con solo mandar el POST.
 *
 * Recibe **varias** porque una misma acción se dibuja en más de una sección:
 * entregar y reabrir viven en Clientes y en la ventana del Tablero, el chat en
 * Conversaciones y en la ficha del cliente. Alcanza con entrar a una de ellas.
 */
export async function puedoAlgunaDe(secciones: readonly Seccion[]): Promise<boolean> {
  const mias = await misSecciones();
  return secciones.some((s) => mias.includes(s));
}

/**
 * A qué partes de la gestión entra quien está usando esto.
 *
 * Es `puedoAlgunaDe` cuando no alcanza con un sí o un no: abrir una carpeta
 * depende de **cuál** carpeta —«Facturas» es otra sección— y eso se decide
 * adentro, con la lista en la mano.
 *
 * Sin sesión, ninguna. Es la respuesta segura.
 */
export async function misSecciones(): Promise<Seccion[]> {
  return (await miSesion())?.secciones ?? [];
}

/**
 * A qué clientes llega quien está usando esto.
 *
 * **Sin sesión no llega a ninguno.** Es la respuesta segura: una pantalla que
 * pregunte esto sin que nadie haya entrado tiene que ver una lista vacía, no
 * la de todos.
 */
export async function miAlcance(): Promise<Alcance> {
  return (await miSesion())?.clientes ?? [];
}

/**
 * Si quien está usando esto puede administrar a esa persona del equipo.
 *
 * **Es lo que separa «entrar a Admin» de «entrar como cualquiera».** Un admin
 * acotado a dos clientes le reiniciaba la contraseña a alguien que llega a
 * todos, leía el código de alta nuevo en su fila y entraba con su nombre. Hoy
 * el código va al correo de su dueña, pero si ese correo no sale vuelve a la
 * pantalla de quien lo pidió, así que la regla sigue haciendo falta. Lo usan
 * las acciones del equipo y la pantalla de Admin, que solo ofrece mandarle un
 * código a quien se puede administrar. La regla vive en `abarca`.
 */
export async function puedoAdministrarA(p: Persona): Promise<boolean> {
  return abarca(await miAlcance(), p.clientes);
}

/**
 * El nombre con el que queda firmado lo que se hace.
 *
 * **Todo lo que la agencia hace y queda anotado pasa por acá**: los mensajes
 * al cliente, las entregas, las reaperturas, las revisiones adicionales.
 */
export async function firmaDeAgencia(): Promise<string> {
  return (await quienSoy())?.nombre ?? LA_AGENCIA;
}

/**
 * Cómo se presenta quien escribe en el chat: «Nari · Matter», o «Matter» a
 * secas cuando no hay sesión detrás y la firma es la de la agencia.
 *
 * Es lo que va arriba del campo de escribir. Decía «Sale firmado por EL
 * EQUIPO», y lo que hay que ver ahí es el nombre con el que el cliente va a
 * leer el mensaje, no una explicación.
 */
export async function comoMePresentoEnElChat(): Promise<string> {
  const firma = await firmaDeAgencia();
  return firma === LA_AGENCIA ? NOMBRE_DE_LA_AGENCIA : `${firma} · ${NOMBRE_DE_LA_AGENCIA}`;
}

/**
 * Si esa es la contraseña de quien está usando esto.
 *
 * **Es la segunda pregunta antes de lo delicado**: ver o cambiar la clave con
 * la que entra un cliente. Se le pide a cada persona la suya, y nunca
 * `CLAVE_DE_ADMIN`: esa firma las sesiones y es la llave de la tarea diaria, y
 * no tiene por qué saberla nadie más que quien configura el servidor.
 */
export async function contrasenaDeQuienEsta(clave: string): Promise<boolean> {
  const sesion = await miSesion();
  if (!sesion) return false;

  // **Con freno, que era el único lugar donde se comparaba una contraseña sin
  // ninguno.** Lo que protege es concreto: alguien se sienta en una máquina con
  // la sesión de una compañera abierta y prueba contraseñas para ver la clave
  // con la que entra un cliente. El daño está acotado —ya está adentro— pero
  // dejar un contador de intentos sin tope al lado de lo más delicado de la
  // pantalla no tiene ninguna ventaja.
  // **Se cuenta el intento y se frena en un solo paso**, para que una ráfaga a
  // la vez no se cuele entre el «¿estoy frenado?» y el «anotá el error». Contar
  // acá también suma el intento que acierta; por eso, si acierta, se borra la
  // cuenta enseguida.
  const quien = `propia:${sesion.persona.id}`;
  if (await intentarYFrenar(quien, LIMITE_PROPIO)) return false;

  const correcta = await claveCorrecta(sesion.persona.id, clave);

  // Acertó: la cuenta se va. Erró: ya quedó contado arriba, no se suma de nuevo.
  if (correcta) await olvidarErrores(quien);

  return correcta;
}
