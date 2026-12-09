"use server";

// Lo que la app de gestión puede cambiar.
//
// **Una acción de servidor es un endpoint público.** Next le cambia el cuerpo
// por una referencia en el navegador, pero la dirección queda accesible para
// cualquiera que sepa mandar el POST. Que el formulario solo se dibuje en una
// pantalla interna no protege nada.
//
// Por eso acá no se cree nada de lo que llega: los identificadores se comparan
// contra lo que de verdad existe en Drive, y cada valor solo puede ser uno de
// los que conocemos. Sin eso, un POST armado a mano podría llenar los archivos
// de configuración con lo que quisiera.
//
// **Las de Admin preguntan además por su cuenta.** Una acción se manda a la
// dirección de la pantalla que la dibujó, así que `proxy.ts` ya rebota el POST
// de dar de alta gente: llega a `/gestion/admin`, que es la sección que esa
// pantalla es. Pero eso depende de dónde se dibujó el formulario, que es una
// decisión de quien arma la pantalla: el día que un formulario del equipo
// aparezca en otro lado, la puerta lo dejaría pasar. Por eso el equipo, los
// roles y las claves de los clientes preguntan con `puedoVer("admin")`, y hay
// un guardián en `cimientos.test.ts` que verifica que ninguna se olvide.

import { LARGO_MAXIMO_DEL_TAG, LARGO_MINIMO_DEL_TAG, tagValido } from "@/dominio/claves";
import { revalidatePath } from "next/cache";
import {
  cambiarAjustesDe,
  esCarpetaReservada,
  escondidosEntre,
  linkDeCarpeta,
  otroLinkDeCarpeta,
  renovarLinksQueYaHay,
  type Vista,
  mostrarUOcultar,
} from "@/lib/ajustes";
import { olvidarCarpetas } from "@/lib/carpetas";
// **Los clientes y las carpetas se piden por acá y no a `lib`.** Es lo que
// hace que una acción no pueda tocar la carpeta de un cliente que quien la
// llama no lleva. Hay un guardián que lo verifica.
import {
  clienteDeMiCarpetaDeTrabajo,
  clienteDeMiCarpetaOFalla,
  esCarpetaDeTrabajoMia,
  esCarpetaMia,
  esDeFacturasDe,
  esClienteMioAunqueApagado,
  esDeMisClientes,
  miCliente,
  misAvisos,
  misCarpetas,
  todosMisClientes,
  type Cliente,
} from "@/admin/datos/clientes";
import { datosDeCarpeta, subcarpetasDe } from "@/lib/google";
import { diasValidos, plazoQueCorre, plazosDe, ponerPlazo } from "@/lib/plazos";
import { esEntregable } from "@/lib/entregable";
import { cadenaHasta } from "@/lib/permisos";
import {
  habilitarCliente,
  mostrarDriveA,
  ponerTag,
  ponerTelefono,
  ponerVueltas,
  renovarLink,
} from "@/lib/clientes";
import {
  agregarMensaje,
  LARGO_MAXIMO,
  anotarHito,
  marcarLeido,
  type Mensaje,
} from "@/lib/conversaciones";
import {
  aplicar,
  hayAlgoParaEntregar,
} from "@/dominio/pieza";
import { avisar } from "@/lib/avisar";
import {
  archivoAprobado,
  devolverDesdeFinales,
  moverAFinales,
} from "@/lib/entregasFinales";
import {
  anotar,
  cambiarPieza,
  destrabarExtras,
  estadoDe,
  estadosDe,
  type EstadoDePieza,
} from "@/lib/piezas";
import { trabajosDeLaCarpeta } from "@/lib/trabajos";
import { asignarVuelta } from "@/lib/asignaciones";
import {
  conSusArchivos,
} from "@/lib/versiones";
import { sacarClave } from "@/lib/claves";
import { anularLinksDe } from "@/lib/restablecer";
import {
  contrasenaDeQuienEsta,
  firmaDeAgencia,
  miAlcance,
  puedoAdministrarA,
  misSecciones,
  puedoAlgunaDe,
  puedoVer,
  quienSoy,
} from "@/lib/sesion";
import { darPorAtendido } from "@/lib/olvidos";
import {
  esRol,
  esSeccion,
  seccionesDe,
  type Alcance,
  type Seccion,
} from "@/dominio/roles";
import { contenidoDe, heredadoDelCliente } from "@/admin/datos/arbol";
import { contenidoDeMiCarpeta, type Abierta as LaAbierta } from "@/admin/datos/lecturas";
import { enUnPedido } from "@/lib/porPedido";
import { marcarVistos } from "@/lib/avisos";
import {
  cambiarPersona,
  codigoDeAltaDe,
  correoValido,
  elEquipo,
  personaPorCorreo,
  renovarCodigoDeAlta,
  sacarDelEquipo,
  seccionesDePersona,
  sumarAlEquipo,
} from "@/lib/equipo";
import { mandarCodigoDeAlta } from "@/lib/altaPorCorreo";
import { ponerResponsable, soltarResponsabilidadesDe } from "@/lib/responsables";
import {
  esDiaValido,
  guardarPublicaciones,
  type DiaSuelto,
} from "@/lib/publicaciones";
import { vueltasQueCorren, vueltasValidas } from "@/dominio/vueltas";


export type Resultado = { ok: true } | { ok: false; motivo: string };

/** Lo que entra en un motivo escrito a mano. Una frase, no un informe. */
const LARGO_DE_UN_MOTIVO = 200;

/**
 * Lo que contesta una acción de Admin a quien no entra a Admin.
 *
 * Es el mismo texto que contesta la puerta, a propósito: quien llegó hasta acá
 * sin pasar por Admin no tiene por qué enterarse de cuál de los dos cerrojos lo
 * frenó.
 */
const NO_ES_TUYO = { ok: false as const, motivo: "Esa parte no es tuya." };

/**
 * En qué secciones vive cada acción, para el segundo cerrojo.
 *
 * **La puerta separa por sección mirando la ruta; una acción no respeta la
 * ruta.** El `Next-Action` la encuentra por su identificador, así que un POST a
 * cualquier dirección que la persona sí pueda abrir alcanza para invocarla —se
 * comprobó que las acciones de Clientes corren igual posteadas a Facturas—. Por
 * eso cada acción vuelve a preguntar por su cuenta, con `puedoAlgunaDe`, en qué
 * sección se la dibuja de verdad. Las de Admin usan `puedoVer("admin")`; estas,
 * el conjunto de acá. Hay un guardián en `cimientos.test.ts` que verifica que
 * ninguna acción quede sin preguntar.
 *
 * Son conjuntos porque una misma acción aparece en más de una sección: entregar
 * y reabrir están en Clientes y en la ventana del Tablero; el chat, en
 * Conversaciones y en la ficha del cliente; los avisos, en el Tablero y en
 * Notificaciones.
 */
const EN_CLIENTES: Seccion[] = ["clientes"];
const EN_CLIENTES_Y_TABLERO: Seccion[] = ["clientes", "tablero"];
/**
 * Las que pueden abrir **alguna** carpeta.
 *
 * «Facturas» está adentro porque quien solo factura también abre una
 * carpeta: la suya. Cuál puede abrir cada uno lo decide la lectura, que
 * mira de qué lado está esa carpeta.
 */
const ABREN_CARPETAS: Seccion[] = ["clientes", "tablero", "facturas"];
const EN_CHAT: Seccion[] = ["clientes", "conversaciones"];
const EN_AVISOS: Seccion[] = ["tablero", "notificaciones"];

// ---------------------------------------------------------------------------
// Carpetas

export async function guardarCarpeta(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const carpetaId = String(formulario.get("carpetaId") ?? "");
  const vistaCruda = String(formulario.get("vista") ?? "lista");

  if (!carpetaId) return { ok: false as const, motivo: "Falta la carpeta." };

  const reales = await misCarpetas();
  if (!reales.has(carpetaId)) {
    return {
      ok: false as const,
      motivo: "Esa carpeta no está adentro de la carpeta de un cliente.",
    };
  }

  // **El nombre se le pregunta a Drive, no al formulario.** Es la única
  // defensa de «Entregas finales», y venía en el propio envío: un POST con
  // cualquier otro nombre configuraba igual la carpeta reservada, porque
  // `misCarpetas()` sí la incluye.
  const nombre = (await datosDeCarpeta(carpetaId).catch(() => null))?.name ?? "";
  if (esCarpetaReservada(nombre)) {
    return {
      ok: false as const,
      motivo: "«Entregas finales» no se configura: no es un trabajo.",
    };
  }

  const vista: Vista = vistaCruda === "calendario" ? "calendario" : "lista";

  // Se toca **solo** la vista y se deja el resto como está —el link de la
  // carpeta y su visibilidad— con `cambiar`, en un solo paso. Leyendo primero y
  // escribiendo después, dos cosas se perdían: el link que `linkDeCarpeta`
  // acababa de generar (pisado por la foto vieja), y lo que alguien acababa de
  // apagar (la visibilidad, mandada de nuevo desde una pantalla que quedó
  // vieja). `cambiarAjustesDe` parte de lo que hay ahora, no de la foto.
  await cambiarAjustesDe(carpetaId, { vista });

  // La pantalla se vuelve a dibujar con lo guardado, en el mismo viaje.
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

// ---------------------------------------------------------------------------
// Clientes


export async function cambiarCliente(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const habilitado = formulario.get("habilitado") === "si";

  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }

  await habilitarCliente(clienteId, habilitado);
  // Habilitar un cliente cambia qué carpetas se administran: lo recordado
  // quedó viejo.
  olvidarCarpetas();
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Si a este cliente se le muestran los links a Drive en su portal.
 *
 * Lo decide la agencia porque es la única que lo sabe: compartirle la carpeta
 * pasa en Drive, afuera de la aplicación. Apagado, los links **no se mandan**
 * al navegador del cliente, así que no hay forma de que aparezcan por error.
 */
export async function cambiarVerEnDrive(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const ver = formulario.get("verEnDrive") === "si";

  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }

  await mostrarDriveA(clienteId, ver);
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Le da un link nuevo a un cliente.
 *
 * Es cómo se corta el acceso a quien tenga el viejo: alguien que se fue de la
 * empresa del cliente, un link reenviado a quien no correspondía. El viejo
 * deja de funcionar en el acto.
 */
export async function renovarLinkDeCliente(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");

  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }

  await renovarLink(clienteId);

  // **Y los de sus carpetas.** El botón promete que el link viejo deja de
  // funcionar en el acto, y un link de carpeta es otra puerta al mismo
  // portal: renovando solo el del cliente, el de «Calendario septiembre» que
  // se reenvió a quien no correspondía seguía abriendo. Solo las de primer
  // nivel, que son las únicas que pueden tener link (ver `pedirLinkDeCarpeta`).
  try {
    await renovarLinksQueYaHay((await subcarpetasDe(clienteId)).map((c) => c.id));
  } catch {
    revalidatePath("/gestion", "layout");
    return {
      ok: false as const,
      motivo:
        "El link del cliente es nuevo, pero no pude renovar los de sus carpetas. " +
        "Probá de nuevo.",
    };
  }
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Le pone el tag a un cliente.
 *
 * Es la palabra que el cliente escribe para entrar. Sin tag, su portal no deja
 * pasar a nadie —ni con el link correcto—, que es el estado seguro mientras
 * alguien no decidió cuál va.
 *
 * **Pide tu contraseña**, aunque ya hayas entrado. Ver o cambiar la clave de
 * un cliente es lo único que la vuelve a pedir: es con lo que alguien entra a
 * su portal, y no tiene por qué estar a mano de quien se sienta un rato en una
 * computadora con la sesión de otra abierta.
 */
export async function ponerTagDeCliente(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const tag = String(formulario.get("tag") ?? "").trim();
  const contrasena = String(formulario.get("contrasena") ?? "");

  if (!(await contrasenaDeQuienEsta(contrasena))) {
    return { ok: false as const, motivo: "Esa contraseña no es la tuya." };
  }
  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }
  // **Seis y no tres.** Tres letras no son una llave: la clave es una palabra
  // que escribe una persona, y con el freno de ocho intentos cada diez minutos
  // por link, un diccionario de palabras cortas se agota en semanas. Seis, con
  // el tope por conexión del otro lado, lo vuelve impracticable.
  if (!tagValido(tag)) {
    return {
      ok: false as const,
      motivo:
        tag.length > LARGO_MAXIMO_DEL_TAG
          ? `Puede tener hasta ${LARGO_MAXIMO_DEL_TAG} caracteres.`
          : `Poné al menos ${LARGO_MINIMO_DEL_TAG} letras.`,
    };
  }

  await ponerTag(clienteId, tag);
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Cuántas vueltas de revisión entran con este cliente.
 *
 * **Se negocia, y antes era un número para toda la agencia.** Vacío lo deja en
 * lo de siempre; cero es un número válido —hay trabajos que se entregan sin
 * vueltas— y por eso se distingue de vacío.
 *
 * No pide contraseña: no abre nada, es un dato del acuerdo. La que sí la pide
 * es la clave del portal, que es con lo que se entra.
 */
export async function ponerVueltasDeCliente(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const escrito = String(formulario.get("vueltas") ?? "").trim();

  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }

  if (escrito === "") {
    await ponerVueltas(clienteId, undefined);
    await destrabarLasDe(clienteId, undefined);
    revalidatePath("/gestion", "layout");
    return { ok: true as const };
  }

  const vueltas = Number(escrito);
  if (!vueltasValidas(vueltas)) {
    return { ok: false as const, motivo: "Tiene que ser un número de 0 a 10." };
  }

  await ponerVueltas(clienteId, vueltas);
  await destrabarLasDe(clienteId, vueltas);
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Con las vueltas ampliadas, lo que esperaba una revisión adicional y ya tiene
 * una incluida deja de esperar (ver `destrabarExtras`).
 */
async function destrabarLasDe(clienteId: string, vueltas: number | undefined): Promise<void> {
  await destrabarExtras(
    async (carpetaId) => (await clienteDeMiCarpetaDeTrabajo(carpetaId))?.id === clienteId,
    vueltasQueCorren(vueltas),
    await firmaDeAgencia()
  );
}

/**
 * Le anota el teléfono por donde se le escribe.
 *
 * **No pide contraseña, y la clave sí.** No es lo mismo: la clave abre el
 * portal, el teléfono es un dato de contacto que cualquiera del equipo tiene
 * en la agenda. Pedir la contraseña para algo que se consigue mirando un
 * mail es el trámite que hace que después nadie complete nada.
 */
export async function ponerTelefonoDeCliente(_previo: unknown, formulario: FormData) {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const telefono = String(formulario.get("telefono") ?? "");

  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false as const, motivo: "Ese cliente no existe." };
  }

  await ponerTelefono(clienteId, telefono);
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Muestra la clave de un cliente, con tu contraseña.
 *
 * **La clave no viaja al navegador hasta acá.** La pantalla solo sabe si el
 * cliente tiene una o no; el texto llega recién cuando alguien lo pide y
 * escribe la contraseña. Lo que no se manda no queda escrito en pantalla para
 * el que pasa por atrás, ni en la memoria del navegador.
 */
export async function verClaveDeCliente(
  _previo: unknown,
  formulario: FormData
): Promise<{ ok: true; clave: string } | { ok: false; motivo: string }> {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const clienteId = String(formulario.get("clienteId") ?? "");
  const contrasena = String(formulario.get("contrasena") ?? "");

  if (!(await contrasenaDeQuienEsta(contrasena))) {
    return { ok: false, motivo: "Esa contraseña no es la tuya." };
  }

  const cliente = await miCliente(clienteId);
  if (!cliente) return { ok: false, motivo: "Ese cliente no existe." };
  return { ok: true, clave: cliente.tag };
}

export async function pedirLinkDeCarpeta(carpetaId: string): Promise<
  { ok: true; token: string } | { ok: false; motivo: string }
> {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;
  // **Solo las de primer nivel**, aunque `esCarpetaMia` ya acepte las más
  // hondas: la puerta del link (`entradaDe`/`puertaDe` en `lib/acceso`) busca
  // la carpeta entre las hijas directas del cliente, así que un link de una
  // subcarpeta más honda —o de la raíz— quedaría muerto apenas se lo manden.
  if (!(await misCarpetas()).has(carpetaId) || !(await esCarpetaDeTrabajoMia(carpetaId))) {
    return { ok: false, motivo: "Esa carpeta no está adentro de la de un cliente." };
  }
  try {
    // **Sin volver a dibujar gestión entera.** El link lo muestra la propia
    // configuración de la carpeta con lo que contesta esto, y ninguna pantalla
    // del servidor lo dibuja: re-renderizar todo el layout era pagar un
    // árbol entero de lecturas para no cambiar nada de lo que se ve.
    const token = await linkDeCarpeta(carpetaId);
    return { ok: true, token };
  } catch {
    return { ok: false, motivo: "No pude generar el link." };
  }
}

/**
 * Le da un link nuevo a una carpeta: el viejo deja de abrir en el acto.
 *
 * Es lo mismo que «Renovar link» del cliente, para una carpeta sola: el link
 * de «Calendario septiembre» que se le reenvió a quien no correspondía no se
 * podía cortar sin cortarle el portal entero al cliente —y ni siquiera así—.
 */
export async function renovarLinkDeCarpeta(carpetaId: string): Promise<
  { ok: true; token: string } | { ok: false; motivo: string }
> {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;
  // Las mismas que pueden tener link: las de primer nivel, de trabajo.
  if (!(await misCarpetas()).has(carpetaId) || !(await esCarpetaDeTrabajoMia(carpetaId))) {
    return { ok: false, motivo: "Esa carpeta no está adentro de la de un cliente." };
  }
  try {
    // Sin volver a dibujar gestión entera, como `pedirLinkDeCarpeta`: el link
    // lo muestra la configuración con lo que contesta esto.
    return { ok: true, token: await otroLinkDeCarpeta(carpetaId) };
  } catch {
    return { ok: false, motivo: "No pude renovar el link." };
  }
}

// ---------------------------------------------------------------------------
// Calendario

/**
 * Se llama `pieza` y no `archivo` porque eso es lo que es.
 *
 * La fecha de publicación es de la pieza: subir una V2 no hace que haya que
 * volver a ponerla. Cuando esto se llamaba `archivo` y guardaba por
 * identificador de Drive, subir una vuelta nueva borraba la fecha del
 * calendario sin que nadie avisara.
 */
type CambioDeFecha = { pieza: string; dia: DiaSuelto | null };

/**
 * Guarda las fechas de publicación de una carpeta, todas juntas.
 *
 * Se guarda de a una tanda y no pieza por pieza porque así se trabaja: se
 * acomodan varias en el calendario y recién ahí se aprieta guardar. Poder
 * cancelar sin haber tocado nada es la mitad del valor de tener un botón.
 */
export async function guardarCalendario(
  carpetaId: string,
  cambios: CambioDeFecha[]
): Promise<Resultado> {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;
  if (!(await esCarpetaDeTrabajoMia(carpetaId))) {
    return { ok: false, motivo: "Esa carpeta no está adentro de la carpeta de un cliente." };
  }

  if (!Array.isArray(cambios) || cambios.length > 500) {
    return { ok: false, motivo: "No pude leer los cambios." };
  }

  // Las piezas que llegan tienen que estar de verdad en esa carpeta: si no,
  // esto sería una forma de ponerle fecha a cualquier archivo de cualquier
  // cliente.
  const adentro = new Set(
    (await trabajosDeLaCarpeta(carpetaId)).agrupadas.map((p) => `${carpetaId}::${p.base}`)
  );

  const aGuardar: Record<string, DiaSuelto | null> = {};
  for (const cambio of cambios) {
    const pieza = String(cambio?.pieza ?? "");

    // **Descartar en silencio y contestar que sí es lo peor que puede hacer
    // esto.** Pasó: una pieza aprobada ya no estaba en el listado de Drive, su
    // cambio se salteaba, y la pantalla decía «Listo, el cliente ya lo ve
    // así». Si algo no se puede guardar, se dice.
    if (!adentro.has(pieza)) {
      return { ok: false, motivo: "Una de las piezas ya no está en la carpeta." };
    }

    if (cambio.dia === null) aGuardar[pieza] = null;
    else if (esDiaValido(cambio.dia)) aGuardar[pieza] = cambio.dia;
    else return { ok: false, motivo: "Hay una fecha que no existe." };
  }

  try {
    await guardarPublicaciones(aGuardar);
  } catch {
    return { ok: false, motivo: "No pude guardar las fechas. Probá de nuevo." };
  }

  revalidatePath("/gestion", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Conversación

export type RespuestaDeChat =
  | { ok: true; mensajes: Mensaje[] }
  | { ok: false; motivo: string };

/**
 * La agencia le contesta al cliente.
 *
 * Es la gemela de `escribirComoCliente`, del otro lado del mostrador. Están
 * separadas a propósito: **quién habla lo fija la acción, no el formulario**.
 * Con una sola acción y un parámetro, cualquiera podría mandar un POST desde
 * el portal diciendo ser la agencia.
 *
 * Y lo de siempre: acá contesta una persona. Esta función guarda lo que
 * alguien escribió y nada más.
 */
export async function escribirComoAgencia(
  clienteId: string,
  texto: string
): Promise<RespuestaDeChat> {
  if (!(await puedoAlgunaDe(EN_CHAT))) return NO_ES_TUYO;
  if (!(await esClienteMioAunqueApagado(clienteId))) {
    return { ok: false, motivo: "Ese cliente no existe." };
  }

  const limpio = String(texto ?? "").trim();
  if (!limpio) return { ok: false, motivo: "El mensaje está vacío." };
  if (limpio.length > LARGO_MAXIMO) {
    return { ok: false, motivo: "El mensaje es demasiado largo." };
  }

  try {
    // **Quién firma sale de la sesión, no del navegador.** Antes venía como
    // parámetro y había que elegirlo en un desplegable cada vez: hay que
    // acordarse de mirarlo, y el día que se firma mal no hay a quién
    // preguntarle. Ahora es quien dijo ser al entrar, y si no dijo nadie,
    // firma la agencia.
    const mensajes = await agregarMensaje(
      clienteId,
      "agencia",
      await firmaDeAgencia(),
      limpio
    );
    // La agencia leyó lo que había cuando contestó.
    //
    // **Sin volver a dibujar gestión entera.** Revalidar el layout rehacía
    // cada pantalla de atrás con Drive en cada mensaje: la respuesta esperaba
    // a Drive, y si Drive fallaba el chat se desmontaba con lo escrito. Los
    // números los pone al día el chat al cerrarse.
    await marcarLeido("agencia", clienteId);
    return { ok: true, mensajes };
  } catch {
    return { ok: false, motivo: "No pudimos guardar el mensaje. Probá de nuevo." };
  }
}

// ---------------------------------------------------------------------------
// Entregar

/**
 * Entrega lo que haya sin entregar en una carpeta.
 *
 * **Es el acto que faltaba.** El dominio tenía el evento `entregar` desde el
 * principio y no lo llamaba nadie: un archivo que aparecía en Drive nacía
 * entregado, así que el cliente lo veía —y lo podía aprobar— en el instante en
 * que se subía. El JPG a medio hacer, la prueba de color, el que se guardó en
 * la carpeta equivocada.
 *
 * Entrega **la carpeta entera y no pieza por pieza** porque así se trabaja: se
 * arma una tanda y se manda. Un botón por archivo sería el trámite que el
 * portal vino a sacar del medio.
 *
 * Acá arranca el plazo, y de acá sale el aviso al cliente.
 *
 * **Devuelve con qué avisarle.** No el mensaje armado: los datos para armarlo
 * —el nombre del trabajo, los días que corren, el link y el teléfono—. El
 * texto se termina en el navegador porque ahí está la dirección de la
 * aplicación, que el servidor no tiene forma de saber sin configurarla.
 *
 * La aplicación sigue sin escribirle a nadie: deja el mensaje listo y quien
 * entregó decide si lo manda, por dónde, y qué dice.
 */
export type ParaAvisar = {
  carpeta: string;
  /** Los días de revisión que corren en esta carpeta. */
  dias: number;
  /** El token del portal del cliente: con eso se arma el link. */
  token: string;
  /** Como lo escribieron. Vacío si nadie lo cargó. */
  telefono: string;
};

export async function entregarCarpeta(
  carpetaId: string,
  /**
   * Una sola pieza, si se entrega de a una.
   *
   * **Es la misma acción con distinto alcance, y por eso es una sola
   * función.** Entregar una carpeta y entregar un archivo hacen exactamente lo
   * mismo —el mismo evento del dominio, la misma firma, el mismo aviso, el
   * mismo mensaje para el cliente—; lo único que cambia es sobre cuántas
   * piezas corre. Escritas dos veces, la segunda se olvida de algo.
   */
  soloEsta?: string,
  /**
   * Los días que el cliente tiene para revisar **esto**.
   *
   * Se pregunta al entregar porque es el único momento en que alguien lo sabe
   * de verdad: hasta ahí es una regla general del cliente, y acá es «esto lo
   * necesito para el jueves». Escribirlo antes, en la configuración, obliga a
   * acordarse de volver a cambiarlo después; escribirlo acá es decirlo cuando
   * se está pensando.
   *
   * Queda guardado en cada pieza que se entrega, y en nada más: guardarlo en
   * la carpeta le cambiaba el plazo a lo que el cliente ya estaba revisando.
   */
  dias?: number
): Promise<
  | { ok: true; entregadas: number; avisar: ParaAvisar | null }
  | { ok: false; motivo: string }
> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(() => entregarLaCarpeta(carpetaId, soloEsta, dias));
}

async function entregarLaCarpeta(
  carpetaId: string,
  soloEsta: string | undefined,
  dias: number | undefined
): Promise<
  | { ok: true; entregadas: number; avisar: ParaAvisar | null }
  | { ok: false; motivo: string }
> {
  if (dias !== undefined && !diasValidos(dias)) {
    return { ok: false, motivo: "Los días tienen que ir de 1 a 30." };
  }

  // **De qué cliente es, una sola vez.** Se preguntaba al entrar —«¿es mía?»—
  // y otra vez al final para avisar, que es la misma pregunta.
  const cliente = await clienteDeMiCarpetaDeTrabajo(carpetaId);
  if (!cliente) {
    return { ok: false, motivo: "Esa carpeta no existe." };
  }

  let agrupadas;
  let escondidos: Set<string>;
  try {
    agrupadas = (await trabajosDeLaCarpeta(carpetaId)).agrupadas;
    escondidos = await escondidosEntre(
      agrupadas.flatMap((p) => p.versiones.map((v) => v.archivo.id))
    );
  } catch {
    return { ok: false, motivo: "No pude leer la carpeta en Drive." };
  }

  const conArchivos = conSusArchivos(carpetaId, agrupadas);
  const estados = await estadosDe(carpetaId, conArchivos);
  // En qué vuelta va cada pieza, según el nombre del archivo más alto que hay
  // en Drive. Es lo que se le entrega, y lo que queda anotado como entregado.
  const versionDe = new Map(conArchivos.map((p) => [p.id, p.version]));
  // Y **cuál archivo** es esa vuelta: el número sale del nombre, y otro
  // archivo puede decir el mismo número. Lo entregado es este.
  const archivoDe = new Map(
    conArchivos.map((p, i) => [p.id, agrupadas[i].versiones.at(-1)?.archivo.id])
  );
  // **Solo se entrega lo que el cliente va a ver.** El portal no muestra lo
  // escondido ni lo que no es imagen o PDF; entregarlo igual le arrancaba el
  // plazo a algo que no tiene delante, le mandaba recordatorios y el mensaje
  // le contaba piezas de más (ver `esEntregable`).
  const lasVe = new Set(
    conArchivos.filter((_, i) => esEntregable(agrupadas[i], escondidos)).map((p) => p.id)
  );

  if (soloEsta && estados[soloEsta] && !lasVe.has(soloEsta)) {
    return { ok: false, motivo: "Esa pieza el cliente no la ve." };
  }

  // **Primero se mira si hay algo para entregar, y recién después se guarda el
  // plazo.** Guardarlo antes de saber si había algo dejaba un plazo cambiado y
  // contestaba «no hay nada sin entregar». La comprobación de verdad sigue
  // adentro de cada transición; esto solo evita el efecto inútil.
  const entregable = (id: string) => {
    const e = estados[id];
    if (!e || !lasVe.has(id)) return false;
    if (!soloEsta && !hayAlgoParaEntregar(e.estado, versionDe.get(id) ?? 0, e.versionEntregada)) {
      return false;
    }
    return aplicar(
      {
        estado: e.estado,
        ronda: e.ronda,
        rondasIncluidas: vueltasQueCorren(cliente.vueltasIncluidas),
        rondasExtra: e.rondasExtra,
      },
      { tipo: "entregar" }
    ).ok;
  };
  // Entregar de a una: el resto de la carpeta se queda donde está.
  const aEntregar = Object.keys(estados).filter(
    (id) => (!soloEsta || id === soloEsta) && entregable(id)
  );
  if (aEntregar.length === 0) {
    return {
      ok: false,
      motivo: soloEsta
        ? "Esa pieza no está para entregar."
        : "No hay nada sin entregar en esta carpeta.",
    };
  }

  // **Todo lo que se lee para avisar, antes de escribir nada.** El plazo y el
  // nombre se buscaban después de entregar: si la base o Drive fallaban ahí,
  // la entrega ya estaba hecha y la pantalla mostraba un error —o la página de
  // error entera—, y quien entregaba volvía a apretar sobre algo ya entregado.
  // Leídos antes, un fallo frena todo sin haber tocado nada.
  //
  // **El plazo sale de la herencia entera, escalón por escalón.** Se miraban
  // tres —la pieza, la carpeta y el cliente— y una subcarpeta como «Banners /
  // Septiembre» se salteaba a «Banners»: el mensaje prometía los días del
  // cliente donde corrían los de la carpeta del medio. Es la misma cadena que
  // usan el tablero y el portal.
  let diasQueCorren: number;
  try {
    diasQueCorren = dias ?? (await plazoDesde(soloEsta, carpetaId, cliente.id));
  } catch {
    return { ok: false, motivo: "No pude leer el plazo. Probá de nuevo." };
  }

  let nombre = "una carpeta";
  try {
    nombre = (await datosDeCarpeta(carpetaId)).name;
  } catch {}

  // El plazo se guarda **antes** de entregar: el vencimiento se calcula desde
  // la fecha de entrega con los días que corren, y si se guardara después la
  // primera pantalla que mire vería el plazo viejo.
  //
  // **En lo que se entrega, y en nada más.** Se guardaba en la carpeta, y
  // poner el plazo de una carpeta borra lo puesto debajo: entregar la tanda
  // nueva con dos días le cambiaba el plazo a la pieza que el cliente ya
  // estaba revisando con siete, y a las subcarpetas. Los días que se eligen
  // acá son «para esto»: van en cada pieza que sale, y lo demás queda como
  // estaba.
  if (dias !== undefined) {
    try {
      await Promise.all(aEntregar.map((id) => ponerPlazo(id, dias)));
    } catch {
      return { ok: false, motivo: "No pude guardar el plazo. No se entregó nada." };
    }
  }

  const ahora = new Date().toISOString();
  // Quién lo hizo: el nombre de quien apretó el botón, que sale de la sesión.
  // Si no se supiera, `firmaDeAgencia` diría «El equipo».
  const firma = await firmaDeAgencia();

  // Cada pieza se entrega por separado y **con `cambiar`**: sobre el estado que
  // hay ahora, no sobre la foto que leyó `estadosDe`. Si el cliente aprobó o
  // devolvió una pieza mientras se armaba la tanda, la carrera no pisa su
  // decisión. La versión de Drive —`versionDe`— y la fecha de entrega son datos
  // estables que se leyeron antes y valen como constantes adentro.
  //
  // **Todas a la vez.** Cada pieza es un documento aparte y ninguna mira a otra,
  // así que entregarlas en fila era sumar los viajes a la base de cada una.
  //
  // **Y una que falla no se lleva a las demás.** Con `Promise.all`, un error
  // de la base en una pieza tiraba la acción entera con las otras ya
  // entregadas: el cliente las tenía y la pantalla decía que no.
  const hechos = await Promise.allSettled(aEntregar.map((id) =>
    cambiarPieza<string>(carpetaId, id, (guardada) => {
      // **Entregar la tanda no arrastra lo que no tiene nada nuevo.** Una pieza
      // que el cliente devolvió con cambios está de nuestro lado, pero hasta
      // que no aparezca la vuelta nueva entregarla le manda el mismo archivo
      // que acaba de devolver. Se saltea. Entregando de a una sí se deja: ahí
      // alguien está mirando esa pieza y decidiendo sobre ella.
      if (
        !soloEsta &&
        !hayAlgoParaEntregar(guardada.estado, versionDe.get(id) ?? 0, guardada.versionEntregada)
      ) {
        return { abort: "sin-nada-nuevo" };
      }

      // Las reglas de qué se puede entregar **no están acá**: salen de
      // `aplicar()`, la misma función que corre en el navegador. Una pieza que
      // ya estaba entregada no es un error: se saltea y se sigue.
      const r = aplicar(
        {
          estado: guardada.estado,
          ronda: guardada.ronda,
          rondasIncluidas: vueltasQueCorren(cliente.vueltasIncluidas),
          rondasExtra: guardada.rondasExtra,
        },
        { tipo: "entregar" }
      );
      if (!r.ok) return { abort: "no-aplica" };

      // **La vuelta nueva abre la revisión de cero.** Sin esto, entregar la V2
      // le llegaba al cliente con la lista de cambios de la V1 todavía marcada
      // como enviada, y el portal no le dejaba ni aprobar ni pedir cambios. Lo
      // pedido no se pierde: se guarda en la historia, junto a la entrega que
      // lo contesta.
      const pedidos = guardada.cambios;
      return {
        commit: anotar(
          {
            ...guardada,
            estado: r.pieza.estado,
            entregadaEl: ahora,
            // **Qué vuelta se le entregó.** Es lo único que después contesta si
            // hay algo nuevo para mandarle: sin esto se deducía de la ronda, y
            // con una versión de más el tablero ofrecía entregarle el mismo
            // archivo que acababa de devolver.
            versionEntregada: versionDe.get(id),
            archivoEntregado: archivoDe.get(id),
            cambios: [],
            enviada: false,
          },
          "entregada",
          firma,
          pedidos.length > 0
            ? `Responde a: ${pedidos.map((c, i) => `${i + 1}) ${c.texto}`).join("  ")}`
            : undefined
        ),
      };
    })
  ));
  const cuantas = hechos.filter(
    (h) => h.status === "fulfilled" && "pieza" in h.value
  ).length;

  if (cuantas === 0) {
    return {
      ok: false,
      motivo: hechos.some((h) => h.status === "rejected")
        ? "No se pudo guardar la entrega. Probá de nuevo."
        : soloEsta
          ? "Esa pieza no está para entregar."
          : "No hay nada sin entregar en esta carpeta.",
    };
  }

  // De acá para abajo **nada puede tirar**: la entrega ya está guardada. El
  // aviso y la línea en la conversación van a la vez —son dos lugares
  // distintos y ninguno espera al otro— y si alguno falla, la entrega vale
  // igual: contestar con un error haría que alguien vuelva a entregar.
  await Promise.allSettled([
    avisar({
      clase: "entregamos",
      clienteId: cliente.id,
      cliente: cliente.nombre,
      carpetaId,
      carpeta: nombre,
      detalle: `${cuantas} ${cuantas === 1 ? "pieza" : "piezas"}`,
      // De una sola pieza, le llega a quien la lleva aunque la carpeta la
      // lleve otro.
      piezaId: soloEsta,
    }),
    // Queda anotado en la conversación, que es donde el cliente después
    // pregunta «¿esto cuándo me lo mandaron?».
    anotarHito(
      cliente.id,
      `Se ${cuantas === 1 ? "entregó 1 pieza" : `entregaron ${cuantas} piezas`} en ${nombre}.`
    ),
  ]);

  const paraAvisar: ParaAvisar = {
    carpeta: nombre,
    dias: diasQueCorren,
    token: cliente.token,
    telefono: cliente.telefono,
  };

  revalidatePath("/gestion", "layout");
  return { ok: true, entregadas: cuantas, avisar: paraAvisar };
}

/**
 * Los días que corren desde un nivel, subiendo hasta el cliente.
 *
 * El primer escalón que tenga algo puesto es el que manda: la pieza si se
 * entrega de a una, después cada carpeta del camino, después el cliente. Si
 * Drive no contesta el camino, quedan los dos extremos, que es lo que se miraba
 * antes.
 */
async function plazoDesde(
  pieza: string | undefined,
  carpetaId: string,
  clienteId: string
): Promise<number> {
  const cadena = await cadenaHasta(carpetaId, clienteId);
  const deCarpetas = cadena.length > 0 ? cadena : [carpetaId, clienteId];
  const escalones = pieza ? [pieza, ...deCarpetas] : deCarpetas;
  const puestos = await plazosDe(escalones);
  const manda = escalones.find((id) => id in puestos);
  return plazoQueCorre(manda ? puestos[manda] : undefined, undefined, undefined);
}

// ---------------------------------------------------------------------------
// Lo que solo puede hacer la agencia sobre una pieza

/** Una pieza, leída de Drive y de la base. */
type LaPieza = {
  estado: EstadoDePieza;
  /** De qué cliente es la carpeta: ya se buscó para saber si es de los suyos. */
  cliente: Cliente;
  /** La vuelta más alta que hay en la carpeta. */
  archivoActual: string;
  /** Todas las vueltas, con su número: para elegir la aprobada, no la última. */
  versiones: Array<{ numero: number; id: string }>;
};

/** Por qué no se pudo leer una pieza. */
type SinPieza = "no_existe" | "drive_no_contesta" | "error";

/**
 * La pieza, o por qué no se pudo leer.
 *
 * **«No existe», «Drive no contestó» y «falló la base» son respuestas
 * distintas.** Antes volvían iguales, y con Drive caído la pantalla decía «No
 * encontré esa pieza» de una pieza que estaba ahí: `esCarpetaMia` traga el
 * error de Drive y contesta «de nadie». Ahora se pregunta con la variante que
 * lo deja pasar, y cada paso dice lo suyo: Drive por un lado, la base
 * (`estadoDe`) por otro.
 */
async function laPieza(carpetaId: string, piezaId: string): Promise<LaPieza | SinPieza> {
  // **Que la carpeta sea de un cliente se pregunta acá, y no en cada acción.**
  // Una acción de servidor es un endpoint público y el identificador de
  // carpeta que llega en el pedido no se puede creer.
  let cliente: Cliente | null;
  let agrupadas: Awaited<ReturnType<typeof trabajosDeLaCarpeta>>["agrupadas"];
  try {
    cliente = await clienteDeMiCarpetaOFalla(carpetaId);
    if (!cliente) return "no_existe";
    // Lo que cuelga de «Facturas» no son piezas: no se reabren, no se pasan a
    // finales ni se les habilita nada (ver `clienteDeMiCarpetaDeTrabajo`).
    if (await esDeFacturasDe(carpetaId, cliente)) return "no_existe";
    agrupadas = (await trabajosDeLaCarpeta(carpetaId)).agrupadas;
  } catch {
    return "drive_no_contesta";
  }

  // **La identidad la decide el agrupador, y no se vuelve a calcular acá.** Lo
  // dice el comentario de `Agrupado.base` y lo hacen los otros tres lugares que
  // buscan una pieza por su id. Este recalculaba con `leerNombre`, que da otra
  // respuesta en dos casos reales —un archivo marcado como trabajo entero, o
  // una pieza que se quedó sin su primera vuelta—, y entonces «Reabrir»,
  // «Pasar a entregas finales» y «Habilitar revisión extra» contestaban «No
  // encontré esa pieza» sobre una pieza que estaba ahí.
  const pieza = agrupadas.find((p) => `${carpetaId}::${p.base}` === piezaId);
  if (!pieza) return "no_existe";

  try {
    return {
      estado: await estadoDe(carpetaId, piezaId),
      cliente,
      archivoActual: pieza.versiones[pieza.versiones.length - 1].archivo.id,
      versiones: pieza.versiones.map((v) => ({ numero: v.numero, id: v.archivo.id })),
    };
  } catch {
    // Drive ya contestó: lo que falló es la base. Decir «Drive no contestó»
    // mandaba a mirar el lado equivocado.
    return "error";
  }
}

const porQueNo = (r: SinPieza): ResultadoDePieza => ({
  ok: false,
  motivo:
    r === "no_existe"
      ? "No encontré esa pieza."
      : r === "drive_no_contesta"
        ? "Drive no contestó. Probá de nuevo en un rato."
        : "No se pudo leer la pieza. Probá de nuevo.",
});

type ResultadoDePieza =
  /** `aviso`: salió, pero hay algo que la persona tiene que leer y hacer. */
  | { ok: true; motivo: string; aviso?: true }
  | { ok: false; motivo: string };

/**
 * Lo que contesta la reapertura si, entre que se leyó la pieza y se la
 * reabre, alguien la movió a «Entregas finales» o la sacó de ahí.
 *
 * Tiene nombre porque el camino de vuelta lo distingue: en ese caso el archivo
 * no se vuelve a mover, porque quien la cambió ya lo dejó donde quería.
 */
const CAMBIO_MIENTRAS_TANTO = "La pieza cambió mientras tanto.";

/**
 * Reabre una pieza aprobada.
 *
 * **Aprobar es definitivo para el cliente, no para la agencia.** El día que un
 * cliente aprobaba por error, no había salida.
 *
 * **Si estaba en «Entregas finales», primero vuelve el archivo, y después se
 * reabre.** Al revés, con Drive caído quedaba reabierta con el archivo en
 * finales: el portal la escondía y al cliente le llegaban recordatorios de una
 * pieza que no veía. Ahora, si Drive falla, la pieza sigue aprobada y se dice
 * por qué.
 *
 * **Pero no todo «no se pudo» se arregla reintentando.** Si el archivo ya no
 * está en «Entregas finales» —alguien lo movió a mano— o el cliente no tiene
 * esa carpeta, esperar no cambia nada, y la pieza quedaba aprobada para
 * siempre. En esos casos se reabre igual, queda anotado y se avisa.
 */
export async function reabrirPieza(
  carpetaId: string,
  piezaId: string,
  /**
   * Por qué se reabre, escrito por quien la reabre.
   *
   * **Se pide, no se asume.** Una pieza aprobada que vuelve a estar en juego
   * es la cosa más confusa que le puede pasar a un cliente, y el único que
   * sabe por qué es quien apretó el botón. Queda en la historia, que es donde
   * se va a leer en tres semanas.
   */
  motivo: string
): Promise<ResultadoDePieza> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;

  // Lo que llega de afuera puede no ser texto: una pestaña con el código de
  // antes manda la acción sin motivo, y `.trim()` sobre eso era un error 500.
  const porQue = String(motivo ?? "").trim().slice(0, LARGO_DE_UN_MOTIVO);
  if (porQue.length < 3) {
    return { ok: false, motivo: "Escribí por qué la reabrís." };
  }

  return enUnPedido(async () => {
    const cual = await laPieza(carpetaId, piezaId);
    if (typeof cual === "string") return porQueNo(cual);

    const firma = await firmaDeAgencia();
    const estabaEnFinales = cual.estado.mudada;
    const archivoEnFinales = cual.estado.archivoMudado ?? cual.archivoActual;
    const cliente = cual.cliente;

    /** Si el archivo volvió a su carpeta por esta acción. */
    let devolvimos = false;
    /** Por qué no volvió, si es algo que reintentar no arregla. */
    let noVolvio: string | null = null;

    if (estabaEnFinales) {
      const vuelta = await devolverDesdeFinales(cliente.id, archivoEnFinales, carpetaId);
      if (vuelta.movida) {
        devolvimos = true;
      } else if (vuelta.permanente) {
        noVolvio = vuelta.motivo;
      } else {
        await cambiarPieza<never>(carpetaId, piezaId, (actual) => ({
          commit: anotar(actual, "no_se_pudo_devolver", "La aplicación", vuelta.motivo),
        }));
        revalidatePath("/gestion", "layout");
        return {
          ok: false,
          motivo: `No se pudo sacar de «Entregas finales» (${vuelta.motivo}). La pieza sigue aprobada.`,
        };
      }
    }

    /**
     * Si el archivo aprobado volvió a su carpeta desde «Entregas finales» sin
     * que la aplicación supiera que estaba ahí.
     */
    let traidoAMano = false;
    if (!estabaEnFinales && !archivoAprobado(cual.estado, cual.versiones, cual.archivoActual)) {
      // **Lo movieron a finales a mano, en Drive.** La aplicación no lo sabía
      // —no está marcada como mudada— y reabría igual: el cliente recibía una
      // pieza para revisar cuyo archivo ya no estaba en la carpeta, y el
      // portal le mostraba una vuelta vieja o nada. Se lo intenta traer de
      // vuelta; si no se puede, no se reabre y se dice qué falta.
      const entregado = cual.estado.archivoEntregado;
      const vuelta = entregado
        ? await devolverDesdeFinales(cliente.id, entregado, carpetaId)
        : null;
      if (!vuelta?.movida) {
        return {
          ok: false,
          motivo:
            "El archivo aprobado no está en su carpeta" +
            (vuelta ? ` (${vuelta.motivo})` : "") +
            ". Volvelo a su carpeta en Drive y probá de nuevo. La pieza sigue aprobada.",
        };
      }
      traidoAMano = true;
    }

    // La reapertura se aplica **sobre el estado que hay ahora, con `cambiar`**:
    // si el cliente estaba aprobando o pidiendo cambios en el mismo instante, la
    // carrera no borra la decisión de nadie.
    //
    // `seguiaMudada` es lo que vio la última corrida, para el camino de vuelta:
    // `cambiar` puede correr esto más de una vez.
    let seguiaMudada = false;
    const cambio = await cambiarPieza<string>(carpetaId, piezaId, (actual) => {
      seguiaMudada = actual.mudada;
      // **Si alguien la movió de lugar mientras tanto, no se sigue.** Lo que se
      // hizo con Drive arriba se decidió con lo que había antes; anotar encima
      // «mudada: false» de una pieza que otra pestaña acaba de pasar a finales
      // deja a Drive y a la aplicación diciendo cosas distintas.
      if (actual.mudada !== estabaEnFinales) return { abort: CAMBIO_MIENTRAS_TANTO };
      const r = aplicar(
        {
          estado: actual.estado,
          ronda: actual.ronda,
          rondasIncluidas: vueltasQueCorren(cliente.vueltasIncluidas),
          rondasExtra: actual.rondasExtra,
        },
        { tipo: "reabrir", por: firma, motivo: porQue }
      );
      if (!r.ok) return { abort: r.motivo };
      let devuelta = traidoAMano
        ? anotar(actual, "devuelta_a_su_carpeta", "La aplicación")
        : actual;
      if (estabaEnFinales) {
        // Deja de figurar en finales en los dos casos: si volvió, porque volvió;
        // si no se pudo, porque el archivo ya no está ahí (o no hay «ahí»), y
        // dejarla marcada la escondía del portal.
        const fuera = { ...actual, mudada: false, archivoMudado: undefined };
        devuelta = noVolvio
          ? anotar(fuera, "no_se_pudo_devolver", "La aplicación", noVolvio)
          : anotar(fuera, "devuelta_a_su_carpeta", "La aplicación");
      }
      return {
        commit: anotar(
          {
            ...devuelta,
            estado: r.pieza.estado,
            // **El plazo del cliente vuelve a correr desde hoy.** Con la fecha
            // de la entrega original quedaba vencida en el acto.
            entregadaEl: new Date().toISOString(),
          },
          "reabierta_por_agencia",
          firma,
          porQue
        ),
      };
    });

    if ("abort" in cambio) {
      // No se pudo reabrir: si el archivo había vuelto por esta acción, vuelve a
      // finales, para que Drive y la aplicación sigan diciendo lo mismo. **Solo
      // si la base todavía la tiene en finales** y no fue porque alguien la
      // cambió mientras tanto: en ese caso quien la cambió ya decidió dónde va.
      if (devolvimos && cambio.abort !== CAMBIO_MIENTRAS_TANTO && seguiaMudada) {
        const deVuelta = await moverAFinales(cliente.id, archivoEnFinales, carpetaId);
        // **Si tampoco puede volver, que quede escrito.** La pieza sigue anotada
        // en «Entregas finales» y el archivo quedó en su carpeta: Drive y la
        // aplicación dicen cosas distintas, y sin una línea en la historia nadie
        // sabría por qué.
        if (!deVuelta.movida) {
          await cambiarPieza<never>(carpetaId, piezaId, (actual) => ({
            commit: anotar(actual, "no_se_pudo_mover", "La aplicación", deVuelta.motivo),
          }));
          revalidatePath("/gestion", "layout");
        }
      }
      return { ok: false, motivo: cambio.abort };
    }

    revalidatePath("/gestion", "layout");
    if (noVolvio) {
      return {
        ok: true,
        motivo:
          `La pieza volvió a manos del cliente, pero el archivo no se movió: ${noVolvio} ` +
          "Fijate en Drive que esté en su carpeta.",
        aviso: true,
      };
    }
    return { ok: true, motivo: "La pieza volvió a manos del cliente." };
  });
}

/**
 * Pasa una pieza aprobada a «Entregas finales».
 *
 * El cliente aprobó y la pieza quedaba en la columna de aprobados hasta que
 * alguien moviera el archivo a mano en Drive. Esto lo mueve desde acá.
 *
 * **Se mueve la vuelta aprobada, no la última.** Si después de aprobar la V2
 * alguien subió una V3, la que va a finales es la V2: la V3 el cliente no la
 * vio nunca. Cuál es la aprobada lo decide `archivoAprobado`.
 */
export async function pasarAFinales(
  carpetaId: string,
  piezaId: string
): Promise<ResultadoDePieza> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    const cual = await laPieza(carpetaId, piezaId);
    if (typeof cual === "string") return porQueNo(cual);
    if (cual.estado.estado !== "final") {
      return { ok: false, motivo: "Solo se pasa a entregas finales una pieza aprobada." };
    }

    const aprobada = archivoAprobado(cual.estado, cual.versiones, cual.archivoActual);
    if (!aprobada) {
      return { ok: false, motivo: "No encuentro en la carpeta el archivo de la vuelta aprobada." };
    }
    if (cual.estado.mudada && cual.estado.archivoMudado === aprobada) {
      return { ok: true, motivo: "Ya estaba en entregas finales." };
    }

    const cliente = cual.cliente;

    // Primero Drive, fuera de la transición: mover un archivo tiene efecto y la
    // transición puede reintentarse.
    const mudanza = await moverAFinales(cliente.id, aprobada, carpetaId);
    if (!mudanza.movida) {
      await cambiarPieza<never>(carpetaId, piezaId, (actual) => ({
        commit: anotar(actual, "no_se_pudo_mover", "La aplicación", mudanza.motivo),
      }));
      revalidatePath("/gestion", "layout");
      return { ok: false, motivo: mudanza.motivo };
    }

    // **Se vuelve a mirar el estado adentro de la transición.** Si alguien la
    // reabrió mientras Drive movía el archivo, no se la marca como entregada: el
    // archivo vuelve a su carpeta y se avisa. Y si ya estaba anotada (doble clic,
    // dos pestañas), no se anota dos veces.
    const anotado = await cambiarPieza<string>(carpetaId, piezaId, (actual) => {
      if (actual.estado !== "final") {
        return { abort: "La pieza cambió mientras tanto: ya no está aprobada." };
      }
      if (actual.mudada && actual.archivoMudado === aprobada) return { commit: actual };
      return {
        commit: anotar(
          { ...actual, mudada: true, archivoMudado: aprobada },
          "movida_a_finales",
          "La aplicación"
        ),
      };
    });
    if ("abort" in anotado) {
      const vuelta = await devolverDesdeFinales(cliente.id, aprobada, carpetaId);
      // **Si no pudo volver, que se sepa.** La pieza quedó reabierta y el
      // archivo en «Entregas finales»: el portal no se lo muestra al cliente que
      // tiene que revisarlo. Sin una línea en la historia y en el mensaje, nadie
      // se entera hasta que el cliente pregunta.
      if (!vuelta.movida) {
        await cambiarPieza<never>(carpetaId, piezaId, (actual) => ({
          commit: anotar(actual, "no_se_pudo_devolver", "La aplicación", vuelta.motivo),
        }));
        revalidatePath("/gestion", "layout");
        return {
          ok: false,
          motivo:
            `${anotado.abort} Y el archivo quedó en «Entregas finales»: no se pudo ` +
            `devolver a su carpeta (${vuelta.motivo}). Movelo a mano en Drive.`,
        };
      }
      revalidatePath("/gestion", "layout");
      return { ok: false, motivo: anotado.abort };
    }

    revalidatePath("/gestion", "layout");
    return { ok: true, motivo: "Pasó a entregas finales." };
  });
}

/**
 * Habilita la revisión adicional que pidió el cliente.
 *
 * Se agotaron las rondas incluidas, el cliente pidió una más, y el portal le
 * dijo «te avisamos cuando la habiliten». No había dónde habilitarla: la pieza
 * quedaba esperando para siempre.
 */
export async function habilitarExtraDePieza(
  carpetaId: string,
  piezaId: string
): Promise<ResultadoDePieza> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    const cual = await laPieza(carpetaId, piezaId);
    if (typeof cual === "string") return porQueNo(cual);

    const firma = await firmaDeAgencia();
    const cliente = cual.cliente;

    // Sobre el estado que hay ahora, con `cambiar`: habilitar la revisión no
    // puede pisar lo que el cliente hizo mientras tanto.
    const cambio = await cambiarPieza<string>(carpetaId, piezaId, (actual) => {
      const r = aplicar(
        {
          estado: actual.estado,
          ronda: actual.ronda,
          rondasIncluidas: vueltasQueCorren(cliente.vueltasIncluidas),
          rondasExtra: actual.rondasExtra,
        },
        { tipo: "habilitar_extra" }
      );
      if (!r.ok) return { abort: r.motivo };
      return {
        commit: anotar(
          { ...actual, estado: r.pieza.estado, rondasExtra: r.pieza.rondasExtra },
          "extra_habilitada",
          firma
        ),
      };
    });
    if ("abort" in cambio) return { ok: false, motivo: cambio.abort };

    revalidatePath("/gestion", "layout");
    return { ok: true, motivo: "El cliente ya puede pedir los cambios." };
  });
}

/**
 * Decide no habilitar la revisión adicional que pidió el cliente.
 *
 * **Habilitar era la única salida de `extra_pedida`.** Si la agencia decidía
 * que no correspondía otra vuelta, la pieza quedaba esperando una respuesta
 * que no iba a llegar, contando como trabajo nuestro en el tablero. Ahora
 * vuelve a manos del cliente tal como estaba, sin ronda nueva, para que la
 * apruebe o lo hable con la agencia.
 */
export async function rechazarExtraDePieza(
  carpetaId: string,
  piezaId: string
): Promise<ResultadoDePieza> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    const cual = await laPieza(carpetaId, piezaId);
    if (typeof cual === "string") return porQueNo(cual);

    const firma = await firmaDeAgencia();
    const cliente = cual.cliente;

    // Con `cambiar`, como habilitarla: si el cliente aprobó mientras tanto,
    // `aplicar` lo rechaza y no se pisa su decisión.
    const cambio = await cambiarPieza<string>(carpetaId, piezaId, (actual) => {
      const r = aplicar(
        {
          estado: actual.estado,
          ronda: actual.ronda,
          rondasIncluidas: vueltasQueCorren(cliente.vueltasIncluidas),
          rondasExtra: actual.rondasExtra,
        },
        { tipo: "rechazar_extra" }
      );
      if (!r.ok) return { abort: r.motivo };
      return {
        commit: anotar({ ...actual, estado: r.pieza.estado }, "extra_rechazada", firma),
      };
    });
    if ("abort" in cambio) return { ok: false, motivo: cambio.abort };

    revalidatePath("/gestion", "layout");
    return { ok: true, motivo: "Volvió al cliente sin revisión extra." };
  });
}

// ---------------------------------------------------------------------------
// Quién lleva cada trabajo, y hasta cuándo

/**
 * Pone los días de revisión en un nivel, y borra lo que haya debajo.
 *
 * Borrar lo de abajo es la parte importante: sin eso, cambiar el plazo del
 * cliente dejaría carpetas con el valor viejo y nadie sabría de dónde salió.
 */
type Nivel = "cliente" | "carpeta" | "archivo";

/**
 * Comprueba que el identificador sea real y devuelve qué queda debajo.
 *
 * Lo de abajo es lo que se va a dejar heredando otra vez. Un archivo se
 * comprueba contra su carpeta, que viene aparte: el identificador llega de
 * afuera y no se puede creer.
 */
/**
 * Las piezas de una carpeta, por su identidad.
 *
 * **Una pieza no es un archivo de Drive, y confundirlos rompía esto entero.**
 * `piezasDeLaCarpeta` devuelve los archivos crudos, con el identificador que
 * les puso Google; lo que viaja por la aplicación —lo que dibuja el árbol, lo
 * que se le pasa a esta acción desde la pantalla— es la identidad de la pieza,
 * `carpeta::nombre`, que junta todas sus vueltas en una sola cosa. Comparar
 * una contra la otra da siempre que no, porque un identificador de Drive nunca
 * lleva `::`: poner días o responsable a una pieza suelta fallaba siempre, y
 * borrar lo de abajo no borraba nada.
 */
async function identidadesDeLaCarpeta(carpetaId: string): Promise<string[]> {
  const agrupadas = (await trabajosDeLaCarpeta(carpetaId)).agrupadas;
  return conSusArchivos(carpetaId, agrupadas).map((p) => p.id);
}

/**
 * Hasta dónde se baja juntando lo que queda debajo.
 *
 * El mismo tope con el que `lib/carpetas` reconoce una subcarpeta: lo que se
 * puede configurar a mano tiene que poder volver a heredar cuando se pone un
 * valor más arriba.
 */
const HONDURA_DE_LO_DE_ABAJO = 6;

/**
 * Todas las subcarpetas que cuelgan de una, a cualquier hondura, con sus
 * piezas.
 *
 * **Bajaba un solo escalón**, y la regla de la herencia —lo de arriba borra lo
 * de abajo— se cortaba ahí: poner el plazo o el responsable en el cliente o en
 * «Banners» dejaba a «Banners / Septiembre» con el valor viejo, y nada en la
 * pantalla explicaba de dónde salía.
 */
async function debajoDe(carpetaId: string, hondura: number): Promise<string[]> {
  if (hondura >= HONDURA_DE_LO_DE_ABAJO) return [];
  const hijas = await subcarpetasDe(carpetaId);
  const deCadaUna = await Promise.all(
    hijas.map(async (hija) => [
      hija.id,
      ...(await identidadesDeLaCarpeta(hija.id)),
      ...(await debajoDe(hija.id, hondura + 1)),
    ])
  );
  return deCadaUna.flat();
}

async function nivelReal(
  nivel: Nivel,
  id: string,
  carpetaId?: string
): Promise<{ ok: true; debajo: string[] } | { ok: false; motivo: string }> {
  if (nivel === "cliente") {
    if (!(await esClienteMioAunqueApagado(id))) return { ok: false, motivo: "Ese cliente no existe." };
    // Las piezas sueltas de la raíz también heredan del cliente.
    return {
      ok: true,
      debajo: [...(await identidadesDeLaCarpeta(id)), ...(await debajoDe(id, 0))],
    };
  }

  if (nivel === "carpeta") {
    if (!(await esCarpetaMia(id))) {
      return { ok: false, motivo: "Esa carpeta no existe." };
    }
    return {
      ok: true,
      debajo: [...(await identidadesDeLaCarpeta(id)), ...(await debajoDe(id, 1))],
    };
  }

  if (!carpetaId || !(await esCarpetaMia(carpetaId))) {
    return { ok: false, motivo: "Esa carpeta no existe." };
  }
  if (!(await identidadesDeLaCarpeta(carpetaId)).includes(id)) {
    return { ok: false, motivo: "Ese archivo no está en la carpeta." };
  }
  // Una pieza no tiene nada debajo.
  return { ok: true, debajo: [] };
}

export async function guardarDiasDeRevision(
  nivel: Nivel,
  id: string,
  dias: number,
  carpetaId?: string
): Promise<Resultado> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  if (!diasValidos(dias)) {
    return { ok: false, motivo: "Los días tienen que ir de 1 a 30." };
  }

  const donde = await nivelReal(nivel, id, carpetaId);
  if (!donde.ok) return donde;

  await ponerPlazo(id, dias, donde.debajo);
  revalidatePath("/gestion", "layout");
  return { ok: true };
}

/**
 * Pone quién lleva algo, y deja heredando a todo lo que esté debajo.
 *
 * «Sin asignar» se guarda como una decisión y no como la falta de una: una
 * carpeta puesta en nadie no vuelve sola al responsable del cliente.
 */
export async function guardarResponsable(
  nivel: Nivel,
  id: string,
  personaId: string,
  carpetaId?: string
): Promise<Resultado> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  if (personaId && !(await elEquipo()).some((p) => p.id === personaId)) {
    return { ok: false, motivo: "Esa persona no está en el equipo." };
  }

  const donde = await nivelReal(nivel, id, carpetaId);
  if (!donde.ok) return donde;

  await ponerResponsable(id, personaId || null, donde.debajo);
  revalidatePath("/gestion", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// El equipo

/**
 * **Dar de alta es un correo y un rol. No hay contraseña acá.**
 *
 * La elige esa persona la primera vez que entra, y desde ese momento no la
 * sabe nadie más —ni quien la dio de alta, porque nunca pasó por sus manos—.
 * Antes esta pantalla le ponía una contraseña a cualquiera, que es lo mismo
 * que decir que cualquiera de Admin podía entrar como cualquiera.
 *
 * El nombre no se pide: sale del correo, y esa persona lo corrige cuando entra
 * por primera vez, que es cuando sabe cómo quiere que la llamen.
 */
export async function darDeAlta(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const nombre = String(formulario.get("nombre") ?? "").trim();
  const correo = String(formulario.get("correo") ?? "").trim();
  const rol = formulario.get("rol");
  // Las secciones sueltas, para el rol personalizado: se eligen acá mismo, al
  // dar de alta, y quedan en la ficha de esa persona y de nadie más.
  const sueltas = formulario.getAll("sueltas").filter(esSeccion);

  if (nombre.length < 2) return { ok: false as const, motivo: "Falta el nombre." };
  if (!correoValido(correo)) {
    return { ok: false as const, motivo: "Ese correo no tiene forma de correo." };
  }
  if (!esRol(rol)) return { ok: false as const, motivo: "Elegí un rol." };
  if (seccionesDe(rol, sueltas).length === 0) {
    return { ok: false as const, motivo: "Elegí al menos una sección: si no, entra y no tiene a dónde ir." };
  }

  // **Dos personas con el mismo correo es una puerta ambigua**: entrar buscaría
  // por correo y se quedaría con la primera, así que la segunda tendría una
  // ficha que no se abre nunca.
  if (await personaPorCorreo(correo)) {
    return { ok: false as const, motivo: "Ya hay alguien con ese correo." };
  }

  // **A qué clientes llega se decide acá, no después.** No se preguntaba, y
  // `sumarAlEquipo` ponía «todos» por omisión: cada persona nueva nacía viendo
  // la carpeta de todos los clientes de la agencia, y acotarla quedaba como un
  // segundo paso desde su fila que había que acordarse de dar. Para un rol
  // angosto —Facturación— eso dejaba el alcance abierto justo donde la sección
  // se acababa de cerrar.
  const clientes = await alcanceDelFormulario(formulario);
  if (clientes === SIN_PERMISO_PARA_TODOS) {
    return { ok: false as const, motivo: SOLO_QUIEN_LLEGA_A_TODOS };
  }
  if (!clientes) {
    return { ok: false as const, motivo: "Elegí al menos un cliente, o marcá «todos»." };
  }

  const persona = await sumarAlEquipo({ nombre, correo, rol, sueltas, clientes });
  // **El código se lee aparte a propósito.** `sumarAlEquipo` devuelve la ficha
  // sin él —así nadie lo recibe por accidente, y hay una prueba que lo
  // verifica—, así que para mandarlo hay que pedirlo.
  const aMano = await avisarleDelCodigo(persona.id, { nombre: persona.nombre, correo });
  revalidatePath("/gestion", "layout");
  return { ok: true as const, aMano };
}

/**
 * Le manda a alguien su código de alta y contesta qué hacer si no salió.
 *
 * `null` quiere decir «llegó, no hay nada que hacer». Lo otro es el código
 * para pasarlo a mano y por qué hubo que llegar a eso: sin esa salida, una
 * agencia sin cuenta de correo configurada no podría dar de alta a nadie.
 */
async function avisarleDelCodigo(
  id: string,
  persona: { nombre: string; correo: string }
): Promise<{ codigo: string; porque: string } | null> {
  const codigo = await codigoDeAltaDe(id);
  if (!codigo) {
    return { codigo: "", porque: "No le quedó ningún código de alta: probá de nuevo." };
  }
  const entrega = await mandarCodigoDeAlta(persona, codigo);
  return entrega.llego ? null : { codigo: entrega.codigo, porque: entrega.porque };
}

/**
 * Cambiar la ficha de alguien del equipo: quién es y a qué entra, junto.
 *
 * **Una sola acción para una sola ficha.** Eran dos —una para el nombre y el
 * correo, otra para el rol y los clientes— y la pantalla las dibujaba con un
 * «Guardar» cada una. Nadie mira una ficha y ve dos formularios: se cambiaba
 * el nombre y el rol, se apretaba el «Guardar» de arriba, y el rol se perdía
 * al cerrar. Lo que se decide de una persona se decide junto.
 */
export async function editarDelEquipo(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const id = String(formulario.get("id") ?? "");
  const nombre = String(formulario.get("nombre") ?? "").trim();
  const correo = String(formulario.get("correo") ?? "").trim();
  const rol = formulario.get("rol");
  const sueltas = formulario.getAll("sueltas").filter(esSeccion);

  const persona = (await elEquipo()).find((p) => p.id === id);
  if (!persona) return { ok: false as const, motivo: "Esa persona no está." };
  if (!(await puedoAdministrarA(persona))) return NO_LA_ADMINISTRAS;
  if (nombre.length < 2) return { ok: false as const, motivo: "Falta el nombre." };

  // **Sin correo no entra nunca.** Entrar busca por correo, así que una ficha
  // sin correo es una persona que está en la lista, recibe trabajo asignado y
  // no tiene puerta. `darDeAlta` ya lo exigía; editar lo dejaba borrar.
  if (!correoValido(correo)) {
    return { ok: false as const, motivo: "Sin correo no puede entrar: hace falta uno." };
  }
  if (!esRol(rol)) return { ok: false as const, motivo: "Elegí un rol." };

  const otra = await personaPorCorreo(correo);
  if (otra && otra.id !== id) {
    return { ok: false as const, motivo: "Ya hay alguien con ese correo." };
  }

  const clientes = await alcanceDelFormulario(formulario, persona.clientes);
  if (clientes === SIN_PERMISO_PARA_TODOS) {
    return { ok: false as const, motivo: SOLO_QUIEN_LLEGA_A_TODOS };
  }
  if (!clientes) {
    return { ok: false as const, motivo: "Elegí al menos un cliente, o marcá «todos»." };
  }

  const sinAdmin = await dejariaSinAdmin(id, seccionesDe(rol, sueltas));
  if (sinAdmin) return sinAdmin;

  await cambiarPersona(id, {
    nombre,
    correo,
    avisaDeTodo: formulario.get("avisaDeTodo") === "si",
    enDrive: String(formulario.get("enDrive") ?? "").trim(),
    rol,
    sueltas,
    clientes,
  });

  // **Cambiarle el correo a otra persona le saca la contraseña.** Si no, quien
  // administra ponía un correo suyo en la ficha de un compañero, pedía «olvidé»
  // y entraba con su nombre. Ahora la cuenta vuelve a estar como recién dada de
  // alta: con un código nuevo, que se ve en Admin, y sus sesiones abiertas
  // dejan de valer.
  //
  // **Los links de «olvidé» se anulan siempre que cambia el correo, también
  // si es la propia.** Un link pedido con el correo viejo sigue en esa bandeja,
  // que puede ser justo la que se quiso dejar atrás. La contraseña y el código
  // sí se tocan solo con otra persona: a una misma no tiene sentido dejarla
  // afuera por corregirse el correo.
  const cambioDeCorreo = correo.toLowerCase() !== persona.correo.trim().toLowerCase();
  /** El código nuevo, si no se lo pudo mandar. */
  let aMano: { codigo: string; porque: string } | null = null;
  if (cambioDeCorreo) {
    if ((await quienSoy())?.id !== id) {
      await sacarClave(id);
      await renovarCodigoDeAlta(id);
      // **Al correo nuevo, que es el que acabamos de guardar.** Es la cuenta
      // de esa persona desde ahora: mandarlo al viejo sería mandarlo al buzón
      // que se quiso dejar atrás.
      aMano = await avisarleDelCodigo(id, { nombre: persona.nombre, correo });
    }
    await anularLinksSinFrenar(id);
  }

  revalidatePath("/gestion", "layout");
  return { ok: true as const, aMano };
}

/**
 * Le saca la contraseña a alguien: vuelve a poder elegir una.
 *
 * **No le pone una nueva, y esa es la diferencia.** Nadie elige la contraseña
 * de otro: esto la deja como recién dada de alta, y la próxima vez que entre
 * elige la suya. Es lo que contesta el «olvidé mi contraseña», así que de paso
 * el pedido queda dado por atendido.
 */
export async function reiniciarClaveDePersona(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const id = String(formulario.get("id") ?? "");
  const persona = (await elEquipo()).find((p) => p.id === id);
  if (!persona) return { ok: false as const, motivo: "Esa persona no está." };
  if (!(await puedoAdministrarA(persona))) return NO_LA_ADMINISTRAS;

  await sacarClave(id);
  // Vuelve a estar «sin contraseña», y sin código cualquiera que sepa su
  // correo podría entrar antes que ella. El de antes, si quedaba, no sirve.
  // **Va antes que los links**: si anularlos falla, la cuenta igual queda con
  // un código nuevo y no abierta a quien llegue primero.
  await renovarCodigoDeAlta(id);
  await anularLinksSinFrenar(id);
  await darPorAtendido(id);
  const aMano = await avisarleDelCodigo(id, persona);
  revalidatePath("/gestion", "layout");
  return { ok: true as const, aMano };
}

/**
 * Le manda a alguien un código de alta nuevo, a su correo.
 *
 * Es para los dos casos en que el primero no sirvió: quien se dio de alta
 * antes de que existieran los códigos —está en la lista, no tiene contraseña,
 * y sin código no puede elegirla— y quien dice que el correo no le llegó.
 *
 * **Siempre genera uno nuevo**, no reenvía el que había. Es más simple de
 * explicar —«el último que te mandamos es el que sirve»— y deja sin valor a
 * cualquier código que haya quedado dando vueltas en un chat o en un buzón.
 */
export async function mandarleElCodigoDeAlta(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const id = String(formulario.get("id") ?? "");
  const persona = (await elEquipo()).find((p) => p.id === id);
  if (!persona) return { ok: false as const, motivo: "Esa persona no está." };
  if (!(await puedoAdministrarA(persona))) return NO_LA_ADMINISTRAS;

  await renovarCodigoDeAlta(id);
  const aMano = await avisarleDelCodigo(id, persona);
  revalidatePath("/gestion", "layout");
  return { ok: true as const, aMano };
}

export async function quitarDelEquipo(_previo: unknown, formulario: FormData) {
  if (!(await puedoVer("admin"))) return NO_ES_TUYO;

  const id = String(formulario.get("id") ?? "");
  const persona = (await elEquipo()).find((p) => p.id === id);
  if (!persona) return { ok: false as const, motivo: "Esa persona no está." };
  // Sacar a alguien del equipo no da su cuenta, pero sí deja a la agencia sin
  // una persona que llega a más de lo que quien lo hace puede reponer.
  if (!(await puedoAdministrarA(persona))) return NO_LA_ADMINISTRAS;

  const sinAdmin = await dejariaSinAdmin(id, []);
  if (sinAdmin) return sinAdmin;

  // Y con ella su contraseña: dejarla sería dejar abierta una puerta a nombre
  // de alguien que ya no está. El código se borra con la ficha, en
  // `sacarDelEquipo`; los links van después y no frenan lo demás.
  // **Sacarla del equipo va último.** Son varias escrituras, y si alguna falla
  // a mitad de camino, la persona tiene que seguir en la lista para poder
  // volver a intentarlo; antes, si fallaba lo de después, quedaban links de
  // restablecer y asignaciones apuntando a alguien que ya no figuraba.
  await anularLinksSinFrenar(id);
  await sacarClave(id);
  await soltarResponsabilidadesDe(id);
  await sacarDelEquipo(id);
  revalidatePath("/gestion", "layout");
  return { ok: true as const };
}

/**
 * Lo que contesta una acción del equipo sobre alguien que llega a más
 * clientes que quien la manda. Ver `puedoAdministrarA`.
 */
const NO_LA_ADMINISTRAS = {
  ok: false as const,
  motivo: "No podés administrar a alguien que llega a más clientes que vos.",
};

/**
 * Anula los links de «olvidé» de alguien sin que una falla tire el resto.
 *
 * **Es lo último que se hace, y lo menos grave si falla.** Un link vence solo
 * a la media hora; una contraseña que no se sacó o un código que no se renovó,
 * no. Si anularlos tiraba la acción entera, lo importante quedaba a medias.
 */
async function anularLinksSinFrenar(id: string): Promise<void> {
  try {
    await anularLinksDe(id);
  } catch (error) {
    console.error("No se pudieron anular los links de restablecer", error);
  }
}

/** Lo que contesta `alcanceDelFormulario` cuando se pide «todos» sin tenerlo. */
const SIN_PERMISO_PARA_TODOS = "sin_permiso_para_todos" as const;

/** El motivo que se muestra en ese caso, igual al dar de alta y al editar. */
const SOLO_QUIEN_LLEGA_A_TODOS = "Solo quien llega a todos los clientes puede dar «todos».";

/**
 * A qué clientes llega, leído del formulario.
 *
 * `null` es «no elegiste ninguno», que no es lo mismo que «todos»: dejar a
 * alguien sin ningún cliente es una persona que entra y no ve nada, y casi
 * siempre es que se olvidó de tildar. Se avisa en vez de guardarlo.
 *
 * **Los identificadores se comparan contra los que existen de verdad.** Un
 * formulario armado a mano podría mandar cualquier cosa, y una ficha con un
 * cliente inventado adentro es basura que nadie va a poder explicar después.
 */
async function alcanceDelFormulario(
  formulario: FormData,
  /** El alcance que la persona tiene hoy, si se la está editando. */
  actual?: Alcance
): Promise<Alcance | null | typeof SIN_PERMISO_PARA_TODOS> {
  // **«Todos» solo lo reparte quien ya tiene todos.** Sin esto, alguien
  // acotado a dos clientes se editaba la propia ficha con `alcance=todos` y
  // pasaba a ver los archivos, los chats y las claves de toda la agencia.
  if (formulario.get("alcance") === "todos") {
    // Si ya lo tenía, no se le está dando nada: editarle el nombre no puede
    // obligar a bajarle el alcance.
    if (actual === "todos" || (await miAlcance()) === "todos") return "todos";
    return SIN_PERMISO_PARA_TODOS;
  }

  const pedidos = formulario.getAll("cliente").map(String);
  const reales = new Set((await todosMisClientes()).map((c) => c.id));
  const elegidos = pedidos.filter((id) => reales.has(id));

  return elegidos.length > 0 ? elegidos : null;
}

/**
 * **La aplicación no puede quedarse sin nadie que la administre.**
 *
 * Es un lazo fácil de hacerse solo: quien administra se cambia el rol a
 * «Diseño» para ver cómo se ve, y desde ese momento nadie puede volver a
 * repartir roles —ni ella misma—. No hay llave maestra que lo salve: la única
 * salida sería cargar a mano una persona admin en la base, con el SQL de
 * `DESPLIEGUE.md`.
 */
async function dejariaSinAdmin(
  id: string,
  quedaria: readonly Seccion[]
): Promise<{ ok: false; motivo: string } | null> {
  if (quedaria.includes("admin")) return null;

  const otros = (await elEquipo()).filter(
    (p) => p.id !== id && seccionesDePersona(p).includes("admin")
  );
  if (otros.length > 0) return null;

  return {
    ok: false,
    motivo:
      "Sos la única persona que entra a Admin. Si te lo sacás, nadie puede " +
      "volver a repartir accesos. Dale Admin a otra persona primero.",
  };
}

/**
 * Vuelve a juntar un trabajo que un renombre partió en dos.
 *
 * **Se arregla en la aplicación, no en Drive.** Un trabajo se arma juntando
 * los archivos que, después de la marca de versión, dicen lo mismo, y sacarle
 * la marca a uno lo saca del grupo y funda otro trabajo. Unir le asigna cada
 * vuelta del trabajo suelto al otro con `asignarVuelta`, conservando su número
 * si no choca con uno que ya existe. En Drive no se renombra nada: los
 * archivos quedan llamándose como los llamó el equipo.
 *
 * **Lo decide una persona, y por eso es un botón y no algo automático.** Desde
 * afuera no se puede saber si «stickers.pdf» y «stickers.jpg» son un trabajo
 * partido o el mismo trabajo entregado en dos formatos, que es algo que pasa
 * todo el tiempo. Acá la persona ya miró los dos.
 *
 * Si hay más de dos con ese nombre no hace nada: no hay a cuál unir sin
 * adivinar, y adivinar mal deja las vueltas colgadas del trabajo equivocado.
 */
export async function unirConLaOtra(
  carpetaId: string,
  piezaId: string
): Promise<Resultado> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    if (!(await esCarpetaDeTrabajoMia(carpetaId))) {
      return { ok: false, motivo: "Esa carpeta no es de un cliente." };
    }

    try {
      // Por piezasDeLaCarpeta y no por Drive en crudo: una vuelta que se mudó a
      // «Entregas finales» sigue siendo parte del trabajo, y renombrar sin verla
      // le daría a otra el número que ya tenía.
      const agrupadas = (await trabajosDeLaCarpeta(carpetaId)).agrupadas;
      const suelta = agrupadas.find((p) => `${carpetaId}::${p.base}` === piezaId);
      if (!suelta) return { ok: false, motivo: "Ese trabajo ya no está." };

      const otras = agrupadas.filter(
        (p) => p !== suelta && p.titulo.toLowerCase() === suelta.titulo.toLowerCase()
      );
      if (otras.length !== 1) {
        return {
          ok: false,
          motivo:
            otras.length === 0
              ? "Ya no hay otro trabajo con ese nombre."
              : "Hay más de dos con ese nombre: renombralos a mano, no puedo adivinar.",
        };
      }

      const destino = otras[0];

      // **Cada archivo conserva su número si puede.** Lo natural sería numerarlos
      // uno atrás del otro desde la última vuelta del destino, y eso renumera: la
      // V6 que el cliente ya vio en su portal pasaría a ser la V4, sin que nadie
      // se lo dijera. Solo se cambia el número del que chocaría con uno que ya
      // existe, que es cuando no hay alternativa.
      const tomados = new Set(destino.versiones.map((v) => v.numero));
      let libre = Math.max(...tomados) + 1;

      // **Se anota en la aplicación y no se renombra nada en Drive.** Antes le
      // ponía la marca de versión a cada archivo, en Drive; desde que las
      // vueltas se asignan a mano, la marca sola no alcanza —una V2 sin asignar
      // espera a que alguien diga de qué es—, y lo que decide es la asignación.
      // Los archivos quedan llamándose como los llamó el equipo.
      const firma = await firmaDeAgencia();
      const raices = destino.versiones.map((v) => v.archivo.id);
      // De la vuelta más vieja a la más nueva, para que el orden se conserve.
      for (const v of suelta.versiones) {
        let numero = v.numero;
        if (tomados.has(numero)) {
          while (tomados.has(libre)) libre += 1;
          numero = libre;
        }
        tomados.add(numero);

        await asignarVuelta(carpetaId, v.archivo.id, { pieza: destino.base, raices, version: numero }, firma);
      }

      revalidatePath("/gestion", "layout");
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        motivo: error instanceof Error ? error.message : "No pude unirlos.",
      };
    }
  });
}

/**
 * De qué trabajo es una vuelta que nadie asignó todavía.
 *
 * **Una V2, V3 o más no se suma sola a nada**: el nombre sugiere, una persona
 * decide. `destino` es la identidad del trabajo (`carpeta::nombre`), o `null`
 * si no es una vuelta de nada —«Hario V60.jpg»—, y entonces el archivo pasa a
 * ser un trabajo propio. Queda anotado en la aplicación por el id del archivo,
 * sin tocar su nombre en Drive, y desde ahí se le sigue el rastro.
 *
 * Solo asigna lo que está pendiente: lo que ya es parte de un trabajo tiene
 * cosas anotadas encima, y moverlo de un clic sería moverle la historia.
 */
export async function asignarVueltaDeCarpeta(
  carpetaId: string,
  archivoId: string,
  destino: string | null
): Promise<Resultado> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    if (!(await esCarpetaDeTrabajoMia(carpetaId))) {
      return { ok: false, motivo: "Esa carpeta no es de un cliente." };
    }

    let trabajos;
    try {
      trabajos = await trabajosDeLaCarpeta(carpetaId);
    } catch {
      return { ok: false, motivo: "No pude leer la carpeta en Drive." };
    }

    const pendiente = trabajos.pendientes.find((p) => p.archivo.id === archivoId);
    if (!pendiente) return { ok: false, motivo: "Ese archivo ya no está esperando." };

    const firma = await firmaDeAgencia();
    if (destino === null) {
      await asignarVuelta(carpetaId, archivoId, { pieza: null }, firma);
      revalidatePath("/gestion", "layout");
      return { ok: true };
    }

    const trabajo = trabajos.agrupadas.find((p) => `${carpetaId}::${p.base}` === destino);
    if (!trabajo) return { ok: false, motivo: "Ese trabajo no está en esta carpeta." };

    // **Dos archivos no pueden ser la misma vuelta.** Cuál de los dos vería el
    // cliente dependería del orden, y eso es lo que esto viene a sacar del
    // medio. Se dice cuál está, y se arregla renombrando el que corresponda.
    const choca = trabajo.versiones.find((v) => v.numero === pendiente.numero);
    if (choca) {
      return {
        ok: false,
        motivo: `«${trabajo.titulo}» ya tiene una V${pendiente.numero}: «${choca.archivo.name}». Si esta es otra vuelta, renombrala con el número que le toca.`,
      };
    }

    await asignarVuelta(
      carpetaId,
      archivoId,
      {
        pieza: trabajo.base,
        raices: trabajo.versiones.map((v) => v.archivo.id),
        version: pendiente.numero,
      },
      firma
    );
    revalidatePath("/gestion", "layout");
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// La bandeja

export async function marcarAvisosVistos(ids?: string[]): Promise<void> {
  if (!(await puedoAlgunaDe(EN_AVISOS))) return;
  // **Para quien mira, y solo los suyos.** Tocar «marcar leído» no puede
  // bajarle el contador a quien lleva otros clientes —por eso se cruzan los
  // identificadores que llegan de afuera contra los suyos— ni a sus
  // compañeros, que es lo que hacía cuando «visto» era uno para todos.
  const yo = await quienSoy();
  if (!yo) return;
  const mios = (await misAvisos()).map((a) => a.id);
  const cuales = ids ? mios.filter((id) => ids.includes(id)) : mios;
  if (cuales.length === 0) return;

  await marcarVistos(cuales, yo.id);
  revalidatePath("/gestion", "layout");
}

/** La agencia leyó la conversación de un cliente. */
export async function marcarChatLeido(clienteId: string): Promise<void> {
  if (!(await puedoAlgunaDe(EN_CHAT))) return;
  if (!(await esClienteMioAunqueApagado(clienteId))) return;
  // Sin revalidar, por lo mismo que `escribirComoAgencia`: el chat pide los
  // números al cerrarse (`router.refresh`).
  await marcarLeido("agencia", clienteId);
}

// ---------------------------------------------------------------------------
// El árbol, nivel por nivel

/**
 * Las carpetas de un cliente, para cuando se abre su fila.
 *
 * Cada nivel se pide al abrirlo: leer de Drive todos los archivos de todos los
 * clientes para dibujar una lista cerrada sería pagar por adelantado algo que
 * casi nunca se mira.
 */
export type Abierta = LaAbierta;

export async function abrirCliente(clienteId: string): Promise<Abierta> {
  if (!(await puedoAlgunaDe(EN_CLIENTES))) return NO_ES_TUYO;
  return enUnPedido(async () => {
    if (!(await esClienteMioAunqueApagado(clienteId))) {
      return { ok: false, motivo: "Ese cliente no existe." };
    }
    try {
      // Lo heredado del cliente sale a la vez que lo de adentro: solo hace
      // falta al armar los renglones (ver `contenidoDe`).
      return {
        ok: true,
        contenido: await contenidoDe(clienteId, heredadoDelCliente(clienteId)),
      };
    } catch {
      return { ok: false, motivo: "No pude leer la carpeta en Drive." };
    }
  });
}

/**
 * Lo que hay dentro de una carpeta, a cualquier profundidad.
 *
 * **El navegador la pide por `/api/gestion/carpeta`**, que no hace fila detrás
 * de otras acciones (ver `@/admin/datos/lecturas`). Esta queda para quien la
 * llama desde el servidor, y contesta exactamente lo mismo: es la misma
 * función, después del mismo cerrojo.
 */
export async function abrirCarpeta(
  carpetaId: string,
  heredado: { dias: number; responsable: string | null }
): Promise<Abierta> {
  if (!(await puedoAlgunaDe(ABREN_CARPETAS))) return NO_ES_TUYO;
  return enUnPedido(async () =>
    contenidoDeMiCarpeta(carpetaId, heredado, await misSecciones())
  );
}

/**
 * Prende o apaga: una carpeta, una subcarpeta o una pieza.
 *
 * Recibe **varios** identificadores porque una pieza son varios archivos —sus
 * vueltas— y apagarla tiene que apagarlas todas. Una carpeta manda uno solo.
 */
export async function cambiarVisibilidad(
  ids: string[],
  visible: boolean
): Promise<{ ok: boolean; motivo?: string }> {
  if (!(await puedoAlgunaDe(EN_CLIENTES_Y_TABLERO))) return NO_ES_TUYO;
  // **Con tope y con tipo.** Cada identificador cuesta viajes a Drive para
  // comprobar de quién es: una lista armada a mano con miles de elementos
  // gastaba la cuota de Google de toda la agencia. Una pieza son sus vueltas;
  // cien alcanzan de sobra.
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 100 ||
    !ids.every((id) => typeof id === "string" && id.length > 0 && id.length < 200)
  ) {
    return { ok: false, motivo: "No me dijiste qué." };
  }
  visible = visible === true;

  for (const id of ids) {
    // Vale tanto para una carpeta como para un archivo, así que se acepta
    // cualquiera de las dos comprobaciones. Lo que no se acepta es un
    // identificador suelto de Drive que no cuelgue de ningún cliente.
    // De alguno de **sus** clientes: quien lleva dos no esconde cosas del
    // tercero sabiendo el identificador.
    const deUnCliente = (await esCarpetaMia(id)) || (await esDeMisClientes(id));
    if (!deUnCliente) return { ok: false, motivo: "Eso no es de ningún cliente." };
  }

  for (const id of ids) await mostrarUOcultar(id, visible);
  revalidatePath("/gestion");
  return { ok: true };
}
