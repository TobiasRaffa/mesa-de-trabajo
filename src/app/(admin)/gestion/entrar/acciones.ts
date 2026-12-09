"use server";

// Entrar y salir.
//
// **Es la única puerta de la agencia**, y por eso vive sola: todo lo que
// cuelga de `/gestion` pasa por `proxy.ts`, que exige la galleta que se firma
// acá. Una pantalla nueva nace protegida sin que nadie tenga que acordarse.
//
// **Se entra en una sola pantalla, con el correo y la contraseña juntos.** Si
// resulta ser tu primera vez, la misma pantalla se abre para que elijas la tuya
// con el código de alta, y la pide dos veces: un solo campo parecía más simple
// y era peor, porque un dedo de más quedaba guardado para siempre como tu
// contraseña sin que nada lo repitiera.
//
// **El alta la hace otra persona y no incluye contraseña.** Quien administra
// carga un correo y un rol; la contraseña la elegís vos acá la primera vez, y
// desde ese momento no la sabe nadie más. Nunca pasó por manos de nadie.
//
// **Qué se cuida de no contar.** Preguntar por un correo no dice si ese correo
// existe: uno que no está cargado se comporta igual que uno cargado que ya
// tiene contraseña —pide contraseña y después no entra—, con el mismo texto y
// el mismo camino. Lo único que se distingue desde afuera es un correo que
// está cargado y todavía no entró nunca, y eso es inevitable: es justamente la
// pantalla que esa persona tiene que poder ver.
//
// **No hay clave maestra para entrar.** La primera persona admin se carga
// directo en la base (un SQL, sin pasar por ninguna pantalla), con su correo y
// un código de alta. Desde ahí, todo el mundo entra con correo y contraseña.

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { pedidoPorHttps } from "@/lib/direcciones";
import { enNetlify } from "@/lib/entorno";
import {
  DURACION_DE_SESION,
  GALLETA_DE_GESTION,
  hayLlaveDeSesion,
  personaDeLaGalleta,
  valorDeSesion,
} from "@/lib/contrasena";
import { anotarSalida } from "@/lib/salidas";
import { claveCorrecta, ponerClave, tieneClave } from "@/lib/claves";
import { LARGO_MINIMO_DE_CLAVE } from "@/dominio/claves";
import {
  borrarCodigoDeAlta,
  cambiarPersona,
  codigoDeAltaCorrecto,
  codigoDeAltaDe,
  correoValido,
  personaPorCorreo,
  personaPorId,
  seccionesDePersona,
} from "@/lib/equipo";
import { dondeEmpieza, seccionDeLaRuta, type Seccion } from "@/dominio/roles";
import { darPorAtendido, pedirOtraClave } from "@/lib/olvidos";
import {
  conexionFrenada,
  devolverCupo,
  frenado,
  intentarYFrenar,
  olvidarErrores,
  reservarCupo,
  type Limite,
} from "@/lib/frenos";
import { mandarCorreo } from "@/lib/correo";
import {
  crearLinkDeRestablecer,
  cuerpoDeRestablecer,
  gastarLinkDeRestablecer,
  personaDelLink,
  RESTABLECER,
} from "@/lib/restablecer";
import { after } from "next/server";

/**
 * **El freno de los intentos.** Sin esto, probar contraseñas contra esta
 * pantalla es gratis y automatizable.
 *
 * La cuenta vive en el almacén y no en memoria: en internet cada pedido puede
 * caer en otra máquina, y ocho intentos repartidos entre ocho máquinas con la
 * cuenta en cero no los frena nadie. Está explicado en `lib/frenos.ts`.
 *
 * Ocho por minuto y por correo. El minuto es corto a propósito: quien se
 * equivocó de verdad no tiene que irse a tomar un café, y quien viene a probar
 * un diccionario con ocho por minuto tarda años igual.
 */
const LIMITE: Limite = { tope: 8, espera: 60 * 1000 };

/**
 * **Además del minuto, la hora.** Ocho por minuto, sin más, son once mil
 * intentos por día contra una cuenta: alcanza para probar las contraseñas más
 * comunes. Treinta por hora lo baja a unos setecientos. Quien quedó trabada de
 * verdad tiene «olvidé mi contraseña», que va por otro contador.
 */
const LIMITE_POR_HORA: Limite = { tope: 30, espera: 60 * 60 * 1000 };

/**
 * Si esa cuenta está frenada, con qué mensaje; `null` si puede seguir.
 *
 * **El de la hora se mira primero**: si se pasaron los dos, decir «probá en un
 * minuto» sería mentir, porque al minuto sigue frenada.
 */
async function estaFrenado(quien: string): Promise<string | null> {
  if (await frenado(`hora:${quien}`, LIMITE_POR_HORA)) return DEMASIADOS_POR_AHORA;
  if (await frenado(quien, LIMITE)) return DEMASIADOS;
  return null;
}

/**
 * Cuenta el intento en los dos frenos y, si alguno ya se pasó, con qué mensaje.
 *
 * Los dos se cuentan siempre, aunque el primero ya frene: si no, el de la hora
 * dejaría de sumar justo mientras alguien insiste.
 */
async function contarIntento(quien: string): Promise<string | null> {
  const porMinuto = await intentarYFrenar(quien, LIMITE);
  const porHora = await intentarYFrenar(`hora:${quien}`, LIMITE_POR_HORA);
  if (porHora) return DEMASIADOS_POR_AHORA;
  return porMinuto ? DEMASIADOS : null;
}

async function olvidarIntentos(quien: string): Promise<void> {
  await olvidarErrores(quien);
  await olvidarErrores(`hora:${quien}`);
}

/** El freno cuenta por correo: probar contra una cuenta no traba a las demás. */
const paraQuien = (correo: string) => `puerta:${correo || "(sin correo)"}`;

const NO_ES = "El correo o la contraseña son incorrectos.";

/**
 * La sesión se firma con `CLAVE_DE_ADMIN`. Sin ella no hay cómo abrirla, y
 * seguir de largo era peor: se guardaba la contraseña y se volvía a la puerta
 * sin ningún aviso. Se corta antes de tocar nada.
 */
const SIN_FIRMA =
  "El servidor no está configurado para abrir sesiones: falta CLAVE_DE_ADMIN.";
/** Para el freno por minuto, que es lo que dice. */
const DEMASIADOS = "Demasiados intentos. Probá en un minuto.";
/**
 * Para los frenos de una hora —por cuenta y por conexión—. Decirles «en un
 * minuto» mandaba a reintentar a quien iba a seguir frenada casi una hora.
 */
const DEMASIADOS_POR_AHORA = "Demasiados intentos. Probá de nuevo más tarde.";

/**
 * Lo que contesta un link de restablecer que no lleva a nada. `Entrar.tsx`
 * reconoce el mensaje por cómo empieza para ofrecer pedir otro.
 */
const LINK_QUE_NO_SIRVE = "Este link ya no sirve: venció o ya se usó. Pedí uno nuevo.";

/**
 * Qué tiene de malo una contraseña nueva, o `null` si sirve.
 *
 * Es la misma regla al elegirla por primera vez y al elegir otra desde el
 * link, y en el mismo orden: primero el largo, después que las dos coincidan.
 */
function problemaConLaNueva(clave: string, repetida: string): string | null {
  if (clave.length < LARGO_MINIMO_DE_CLAVE) {
    return `La contraseña tiene que tener al menos ${LARGO_MINIMO_DE_CLAVE} caracteres.`;
  }
  if (clave !== repetida) return "Las dos contraseñas no son iguales.";
  return null;
}

const leerCorreo = (formulario: FormData) =>
  String(formulario.get("correo") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 120);

/** Más largo que esto no es una contraseña: es alguien probando cuánto tarda `scrypt`. */
const LARGO_MAXIMO_DE_CLAVE = 256;

/** Cuenta el pedido contra la conexión, y si ya se pasó, con qué mensaje. */
async function frenoDeConexion(): Promise<string | null> {
  return (await conexionFrenada()) ? DEMASIADOS_POR_AHORA : null;
}

/** Un link de restablecer cada tanto por persona, y pocos en total por hora. */
const ENVIOS_POR_PERSONA: Limite = { tope: 3, espera: 24 * 60 * 60 * 1000 };
const ENVIOS_EN_TOTAL: Limite = { tope: 20, espera: 60 * 60 * 1000 };

async function abrir(personaId: string): Promise<void> {
  const valor = valorDeSesion(personaId);
  if (!valor) return;

  (await cookies()).set(GALLETA_DE_GESTION, valor, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DURACION_DE_SESION,
    // **Según cómo llegó el pedido, no según si es producción.** En modo
    // producción en la PC, el teléfono entra por `http://192.168.x.x`: con
    // `secure` el navegador tiraba la galleta y la contraseña correcta volvía
    // a la puerta sin decir nada. En Netlify siempre es https, y sale con
    // `secure` como siempre.
    secure: enNetlify() || pedidoPorHttps(await headers()),
  });
}

/**
 * A dónde ir después de entrar.
 *
 * Solo adentro de la gestión, y solo a una sección que esa persona pueda ver:
 * un link viejo a las facturas no puede convertirse en un rebote apenas
 * escribió su contraseña. Sin link, cae en la primera sección que le toca, que
 * no siempre es la lista de clientes.
 */
function aDondeVa(volver: string, secciones: readonly Seccion[]): string {
  const propia = dondeEmpieza(secciones) ?? "/gestion";
  if (!volver.startsWith("/gestion")) return propia;

  const seccion = seccionDeLaRuta(volver.split("?")[0]);
  return seccion && secciones.includes(seccion) ? volver : propia;
}

export async function entrar(_previo: unknown, formulario: FormData) {
  if (process.env.SOLO_PORTAL === "1") notFound();
  const correo = leerCorreo(formulario);
  const clave = String(formulario.get("clave") ?? "");
  const repetida = String(formulario.get("repetida") ?? "");
  const codigo = String(formulario.get("codigo") ?? "");
  const nombre = String(formulario.get("nombre") ?? "").trim();
  const volver = String(formulario.get("volver") ?? "");

  if (!hayLlaveDeSesion()) return { ok: false as const, motivo: SIN_FIRMA };

  // **Lo que no puede ser un correo de nadie no se cuenta.** Cada valor nuevo
  // abre una cuenta en la base; un correo inválido o una contraseña gigante no
  // son de nadie, así que se contestan como un intento fallido más, sin escribir.
  if (!correoValido(correo) || clave.length > LARGO_MAXIMO_DE_CLAVE) {
    return { ok: false as const, motivo: NO_ES };
  }
  const porConexion = await frenoDeConexion();
  if (porConexion) return { ok: false as const, motivo: porConexion };

  const quien = paraQuien(correo);
  const frenada = await estaFrenado(quien);
  if (frenada) return { ok: false as const, motivo: frenada };

  const persona = correo ? await personaPorCorreo(correo) : null;

  // **La primera vez, la contraseña la elige quien entra**, con el código de
  // alta que le pasó quien la cargó. La primera persona admin también entra
  // por acá: se carga en la base con su código, y no hay ninguna llave maestra
  // que la reemplace.
  //
  // Se pide dos veces porque acá no hay con qué compararla: lo que se escriba
  // queda guardado, y un dedo de más dejaría afuera a la única persona que
  // tendría que poder entrar. Y se pide **el código de alta**: sin él, saber
  // el correo de alguien alcanzaba para quedarse con su cuenta.
  if (persona && !(await tieneClave(persona.id))) {
    // **La pantalla es una sola y acá se decide cuál mostrar.** Antes había un
    // paso previo que preguntaba solo el correo para saber a quién le tocaba
    // cuál: eso son dos pantallas, dos clics y una espera al servidor **cada
    // vez que alguien entra**, para un caso que le pasa a cada persona una sola
    // vez en la vida. Ahora el correo y la contraseña se escriben juntos —que
    // además es lo que un administrador de contraseñas sabe completar— y si
    // resulta ser la primera vez, la pantalla se abre acá.
    //
    // `primeraVez` sale solo para alguien que existe y todavía no eligió
    // contraseña, que es exactamente lo que contestaba el paso que se fue.
    //
    // **Se cuenta antes de contestar «es tu primera vez».** Esa respuesta es la
    // única que distingue un correo dado de alta, y salía sin gastar el freno:
    // probar correos de a cientos para ver cuáles están recién creados era
    // gratis. Ahora cuesta lo mismo que probar una contraseña. Se cuenta y se
    // frena en un solo paso, así una ráfaga a la vez no se cuela entre el
    // chequeo de arriba y el conteo; ya contado, lo de abajo no vuelve a sumar.
    const demasiados = await contarIntento(quien);
    if (demasiados) {
      return { ok: false as const, primeraVez: true as const, motivo: demasiados };
    }
    if (!codigo) {
      return {
        ok: false as const,
        primeraVez: true as const,
        motivo: "Es tu primera vez: elegí tu contraseña.",
      };
    }
    if (!(await codigoDeAltaCorrecto(persona.id, codigo))) {
      return {
        ok: false as const,
        primeraVez: true as const,
        motivo: (await codigoDeAltaDe(persona.id))
          ? "Ese código de alta no es. Te lo mandamos por correo; si no lo " +
            "encontrás, pedile a quien administra que te mande uno nuevo."
          : "Tu cuenta todavía no tiene código de alta. Pedile a quien administra " +
            "que te mande uno por correo.",
      };
    }
    const problema = problemaConLaNueva(clave, repetida);
    if (problema) {
      return { ok: false as const, primeraVez: true as const, motivo: problema };
    }

    await ponerClave(persona.id, clave);
    await borrarCodigoDeAlta(persona.id);
    // El alta trae un nombre sacado del correo: si acá escribió el suyo, gana
    // el suyo. Es con el que va a quedar firmado todo lo que haga.
    if (nombre.length >= 2 && nombre !== persona.nombre) {
      await cambiarPersona(persona.id, { nombre });
    }

    await olvidarIntentos(quien);
    atenderDespues(persona.id);
    await abrir(persona.id);
    redirect(aDondeVa(volver, seccionesDePersona(persona)));
  }


  // **Mismo mensaje para «ese correo no existe» y «esa contraseña no es».**
  // Distinguirlos le dice a quien prueba cuáles correos existen, que es la
  // mitad del trabajo de adivinar.
  //
  // **Y el mismo tiempo.** Con `!persona || !(await claveCorrecta(...))`, un
  // correo que no existe salía sin derivar nada —microsegundos— y uno real con
  // contraseña pagaba el `scrypt`, que tarda decenas de milisegundos a
  // propósito. Esa diferencia se mide desde afuera y convierte esta pantalla
  // en la forma cómoda de averiguar qué correos están cargados —lo mismo que
  // el mensaje único viene a evitar—. Por eso se deriva **siempre**: contra un
  // correo que no existe, contra una huella de mentira. Es la misma defensa que
  // ya hace `claveCorrecta` cuando la persona existe pero no tiene clave.
  // Se cuenta y se frena en un solo paso, antes de validar: solo `tope` intentos
  // por ventana llegan a comparar la contraseña, aunque lleguen todos juntos.
  const demasiados = await contarIntento(quien);
  if (demasiados) return { ok: false as const, motivo: demasiados };

  const correcta = await claveCorrecta(persona?.id ?? "", clave);
  // `|| !persona` es redundante en tiempo de ejecución —sin persona, `correcta`
  // ya es falso— pero le dice al compilador que más abajo `persona` no es nula.
  if (!correcta || !persona) {
    return { ok: false as const, motivo: NO_ES };
  }

  await olvidarIntentos(quien);
  atenderDespues(persona.id);
  await abrir(persona.id);
  redirect(aDondeVa(volver, seccionesDePersona(persona)));
}

/**
 * Da por atendido el pedido de «olvidé» de quien acaba de entrar, después de
 * contestar.
 *
 * **Es una marca para Admin, no parte de entrar.** Si la base fallaba justo
 * ahí, una contraseña correcta terminaba en un error y sin sesión. Va en
 * `after` y con su propio `catch`: lo peor que pasa es que el aviso siga
 * visible en Admin un rato más.
 */
function atenderDespues(personaId: string): void {
  after(async () => {
    try {
      await darPorAtendido(personaId);
    } catch (error) {
      console.error("[entrar] no se pudo dar por atendido el pedido:", error);
    }
  });
}

/**
 * «Olvidé mi contraseña».
 *
 * A quien ya tiene contraseña le manda por Gmail un link de un solo uso para
 * elegir otra (ver `restablecer`, abajo), y además deja el pedido anotado en
 * Admin: si el correo no llega, quien administra igual ve que alguien no puede
 * entrar y le puede reiniciar la contraseña.
 *
 * **Contesta lo mismo exista o no el correo.** Si contestara «ese correo no
 * está», esta pantalla se volvería la forma cómoda de averiguar quiénes
 * trabajan en la agencia.
 */
export async function olvide(_previo: unknown, formulario: FormData) {
  if (process.env.SOLO_PORTAL === "1") notFound();
  const correo = leerCorreo(formulario);
  if (!correo) return { ok: false as const, motivo: "Escribí tu correo." };
  if (!correoValido(correo)) return { ok: true as const, motivo: AVISO_DE_OLVIDE };
  const porConexion = await frenoDeConexion();
  if (porConexion) return { ok: false as const, motivo: porConexion };

  // Se cuenta el pedido y se frena en un solo paso. Cuenta siempre —exista o no
  // el correo— porque si no, esto sería una forma de probar correos sin gastar
  // el freno de la contraseña; y contar y frenar juntos cierra la ventana por
  // la que una ráfaga se colaba entre el chequeo y el conteo.
  // **Su propio contador, no el de la contraseña.** Si compartieran cuenta,
  // apretar «olvidé» varias veces dejaría a esa persona sin poder entrar.
  if (await intentarYFrenar(`olvido:${correo}`, LIMITE)) {
    return { ok: false as const, motivo: DEMASIADOS };
  }

  // **Todo lo demás, después de contestar.** Buscar a la persona, anotar el
  // pedido y armar el link son viajes a la base que un correo inexistente no
  // haría: si se esperaran acá, el tiempo de respuesta diría qué correos existen.
  after(() => mandarLinkDeRestablecer(correo));

  return { ok: true as const, motivo: AVISO_DE_OLVIDE };
}

const AVISO_DE_OLVIDE =
  "Si ese correo es del equipo, te va a llegar un link para elegir una contraseña " +
  "nueva. Vence en 30 minutos.";

async function mandarLinkDeRestablecer(correo: string): Promise<void> {
  const persona = await personaPorCorreo(correo);
  if (!persona) return;

  // Queda anotado también para Admin: si el correo no llega, quien administra
  // igual ve que alguien no puede entrar.
  await pedirOtraClave(persona.id);

  // **Solo a quien ya tiene contraseña.** Quien todavía no eligió la suya entra
  // con su código de alta; un link por correo se lo salteaba, y alcanzaba con
  // tener acceso a ese buzón para quedarse con la cuenta.
  if (!(await tieneClave(persona.id))) return;

  // La dirección sale de la configuración, nunca del pedido: armarla con el
  // `Host` que manda el navegador dejaría a cualquiera elegir a dónde apunta el
  // link que le llega a otra persona.
  const base = (process.env.GESTION_URL || process.env.URL || "").trim().replace(/\/$/, "");
  if (!base) {
    console.error("[olvide] Falta GESTION_URL: no se puede armar el link.");
    return;
  }

  // **Pocos correos, aunque alguien apriete «olvidé» sin parar.** Tres por
  // persona por día y veinte en total por hora: la cuenta de Gmail tiene un
  // cupo diario, y si se gasta dejan de salir también los avisos a clientes.
  //
  // **El lugar se reserva antes y se devuelve si no salió nada.** Preguntar
  // «¿hay cupo?» y gastarlo después del envío dejaba pasar una ráfaga entera
  // entre las dos cosas. Y el período no se corre: contar los clics que no
  // mandaban nada dejaba sin link a quien apretaba tres veces porque el correo
  // tardaba, y alguien de afuera podía bloquearla para siempre con un pedido
  // por día. Por eso todo camino que no termina en un correo enviado devuelve
  // lo reservado.
  const porPersona = `envio:${persona.id}`;
  const enTotal = "envio:todos";
  const reservadas: string[] = [];
  const devolverReservas = async () => {
    for (const quien of reservadas) await devolverCupo(quien);
  };

  if (!(await reservarCupo(porPersona, ENVIOS_POR_PERSONA))) return;
  reservadas.push(porPersona);
  if (!(await reservarCupo(enTotal, ENVIOS_EN_TOTAL))) {
    await devolverReservas();
    return;
  }
  reservadas.push(enTotal);

  // `null` si ya se mandó uno hace muy poco: apretar «olvidé» muchas veces no
  // llena la bandeja de nadie.
  let token: string | null;
  try {
    token = await crearLinkDeRestablecer(persona.id);
  } catch (error) {
    await devolverReservas();
    throw error;
  }
  if (!token) {
    await devolverReservas();
    return;
  }

  let r: Awaited<ReturnType<typeof mandarCorreo>>;
  try {
    r = await mandarCorreo(
      persona.correo,
      "Mesa de trabajo · Elegí una contraseña nueva",
      cuerpoDeRestablecer(`${base}${RESTABLECER}?t=${token}`)
    );
  } catch (error) {
    await devolverReservas();
    throw error;
  }
  if (r.estado !== "enviado") {
    console.error("[olvide] El correo no salió:", r);
    await devolverReservas();
  }
}

/**
 * Elegir la contraseña nueva desde el link del correo.
 *
 * **Es la cuarta acción de esta pantalla, y se decidió a propósito.** Va acá y
 * no en otra carpeta para que siga siendo una sola puerta pública: el link trae
 * un token de un solo uso y de 30 minutos (ver `lib/restablecer.ts`), y con eso
 * —y solo con eso— se guarda una contraseña nueva y se abre la sesión.
 */
export async function restablecer(_previo: unknown, formulario: FormData) {
  if (process.env.SOLO_PORTAL === "1") notFound();
  const token = String(formulario.get("t") ?? "");
  const clave = String(formulario.get("clave") ?? "");
  const repetida = String(formulario.get("repetida") ?? "");

  if (!hayLlaveDeSesion()) return { ok: false as const, motivo: SIN_FIRMA };

  // **Un token sin la forma de los nuestros no se mira ni se cuenta**: cada
  // valor inventado abriría una cuenta en la base. Los de verdad son 32 bytes
  // en base64url, siempre 43 caracteres.
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return { ok: false as const, motivo: LINK_QUE_NO_SIRVE };
  }
  if (clave.length > LARGO_MAXIMO_DE_CLAVE) {
    return { ok: false as const, motivo: "Esa contraseña es demasiado larga." };
  }

  // **Cada intento cuenta, tenga o no un link válido**, por conexión y por
  // link: probar tokens al azar no sale gratis.
  const porConexion = await frenoDeConexion();
  if (porConexion) return { ok: false as const, motivo: porConexion };
  const quien = `restablecer:${token.slice(0, 16)}`;
  if (await intentarYFrenar(quien, LIMITE)) {
    return { ok: false as const, motivo: DEMASIADOS };
  }

  const personaId = await personaDelLink(token);
  if (!personaId) return { ok: false as const, motivo: LINK_QUE_NO_SIRVE };

  // **Un link de «olvidé» es para quien ya tiene contraseña.** Si ahora no la
  // tiene —se la reiniciaron desde Admin después de pedirlo—, la cuenta volvió
  // a estar como recién dada de alta, y se entra con el código de alta. Dejar
  // que el link la eligiera era saltearse ese código con solo tener el buzón.
  if (!(await tieneClave(personaId))) {
    await gastarLinkDeRestablecer(token);
    return { ok: false as const, motivo: LINK_QUE_NO_SIRVE };
  }

  const problema = problemaConLaNueva(clave, repetida);
  if (problema) return { ok: false as const, motivo: problema };

  // Que la persona siga en el equipo: un link de alguien dado de baja no abre.
  if (!(await personaPorId(personaId))) {
    await gastarLinkDeRestablecer(token);
    return { ok: false as const, motivo: "Este link ya no sirve. Pedí uno nuevo." };
  }

  // Guardar la contraseña también corta las sesiones viejas de esa persona (ver
  // `claveDesde` en `lib/claves.ts`). Después se gasta el link, para que no sirva
  // ni una segunda vez, y el pedido de Admin queda atendido: si no, seguía el
  // aviso «pidió que le reinicien la contraseña» y alguien se la borraba.
  await ponerClave(personaId, clave);
  await gastarLinkDeRestablecer(token);
  await darPorAtendido(personaId);
  await olvidarErrores(quien);
  await abrir(personaId);
  // El proxy manda a la primera sección que le toque a esa persona.
  redirect("/gestion");
}

export async function salir() {
  const galletas = await cookies();
  const personaId = personaDeLaGalleta(galletas.get(GALLETA_DE_GESTION)?.value);
  // **Se sale siempre.** Si la base no contesta al anotar la salida, la galleta
  // de este navegador se borra igual: quedarse adentro por un error de la base
  // es justo lo que «Salir» no puede hacer.
  try {
    if (personaId) await anotarSalida(personaId);
  } catch (error) {
    console.error("[salir] no se pudo anotar la salida:", error);
  } finally {
    galletas.delete(GALLETA_DE_GESTION);
  }
  redirect("/gestion/entrar");
}
