// El freno de los que prueban.
//
// **Sin esto, adivinar una contraseña contra esta aplicación es gratis.** Ocho
// intentos por minuto y por correo hacen que probar un diccionario tarde años;
// sin freno, tarda una tarde. Lo mismo del otro lado del mostrador, con la
// clave que escribe el cliente después de abrir su link.
//
// **Vivía en memoria, y en internet eso no frena nada.** Andaba bien en la
// computadora de la oficina, donde corre un proceso solo. En Netlify cada
// pedido puede caer en otra máquina, cada una con su propia cuenta en cero: el
// que prueba mil contraseñas no toca ocho veces la misma cuenta, toca una vez
// mil cuentas distintas. El freno estaba puesto y no frenaba, que es peor que
// no tenerlo, porque nadie lo mira.
//
// Ahora la cuenta vive donde vive todo: en el almacén, que es el mismo para
// todas las máquinas. Y se suma con `cambiar`, en un solo paso: leer, sumar
// uno y guardar en tres pasos deja que ocho intentos simultáneos cuenten como
// uno, que es exactamente lo que haría quien viene a probar en serio.
//
// **Es un contador, no un registro.** Es lo único de toda la aplicación que se
// borra de verdad: en cuanto alguien entra bien, su cuenta desaparece. No hay
// nada que conservar —no cuenta una historia de nadie— y dejarlo sería juntar
// para siempre la lista de todos los correos que alguien probó alguna vez.

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { coleccion } from "@/lib/almacen";

type Cuenta = {
  cuantos: number;
  /** Hasta cuándo vale, en milisegundos desde 1970. */
  hasta: number;
};

const esCuenta = (v: unknown): v is Cuenta =>
  Boolean(v) &&
  typeof v === "object" &&
  typeof (v as Cuenta).cuantos === "number" &&
  typeof (v as Cuenta).hasta === "number";

const almacen = coleccion<Cuenta>("frenos", esCuenta);

export type Limite = {
  /** Cuántos intentos fallidos se aguantan antes de frenar. */
  tope: number;
  /** Cuánto dura el freno, en milisegundos. */
  espera: number;
};

/**
 * Si está frenado ahora mismo.
 *
 * **No cuenta.** Preguntar no es intentar: si preguntar sumara, la pantalla se
 * frenaría sola con solo mirarla.
 */
export async function frenado(quien: string, limite: Limite): Promise<boolean> {
  const cuenta = await almacen.uno(acotada(quien));
  if (!cuenta || cuenta.hasta < Date.now()) return false;
  return cuenta.cuantos >= limite.tope;
}

/**
 * Cómo corre el período de un freno.
 *
 *   - `fija`: arranca con el primer intento y termina cuando termina, sin
 *     importar lo que pase en el medio. Es la de las cuentas —un link, un
 *     correo—.
 *   - `deslizante`: cada intento la corre hasta `espera` después del último.
 *     Es la de la conexión.
 */
export type Ventana = "fija" | "deslizante";

/**
 * Cuenta un intento y contesta si con este ya hay que frenar. **En un solo
 * paso atómico**, y ahí está todo el punto.
 *
 * Antes eran dos: `frenado` para preguntar «¿estoy frenado?» y, más tarde, un
 * `anotarError` aparte —que ya no existe— para sumar el error. Entre las dos,
 * una ráfaga de pedidos a la vez pasaba entera
 * —todos leían la misma cuenta baja antes de que ninguno sumara—, y ocho
 * intentos por minuto se convertían en cuantos entraran de golpe. Sumar y
 * comparar juntos, adentro de `cambiar`, cierra esa ventana: cada pedido ve la
 * cuenta que dejaron los anteriores, aunque lleguen todos en el mismo instante.
 *
 * Cuenta **antes** de validar, así que un intento correcto también suma; por
 * eso quien acierta llama después a `olvidarErrores`, que borra la cuenta. Un
 * intento fallido no llama a nadie: ya quedó contado acá.
 *
 * **Por cuenta, la ventana es fija; por conexión, deslizante.** La ventana se
 * corría con cada intento en todos los frenos, y eso tenía un costado peor que
 * el que venía a cerrar: el tope por cuenta lo puede tocar **cualquiera**, no
 * solo el dueño. Con un intento cada nueve minutos contra un link —o contra el
 * correo de alguien de la agencia— la cuenta no vencía nunca, y el dueño
 * legítimo quedaba afuera para siempre sin haber hecho nada. Con la ventana
 * fija, lo peor que puede hacer un tercero es gastarle el tope hasta que el
 * período termine; después vuelve a entrar. Contra el que prueba en serio,
 * ocho por período sigue siendo lento, y para eso están además el tope por
 * hora de la puerta y el de la conexión —que sí es deslizante: esa conexión es
 * del que prueba, y no hay un dueño a quien dejar afuera—.
 */
export async function intentarYFrenar(
  quienEscrito: string,
  limite: Limite,
  ventana: Ventana = "fija"
): Promise<boolean> {
  const quien = acotada(quienEscrito);
  const ahora = Date.now();
  let cuenta: Cuenta | undefined;
  try {
    cuenta = await almacen.cambiar(quien, (actual) => {
      const sigue = actual && actual.hasta >= ahora;
      if (!sigue) return { cuantos: 1, hasta: ahora + limite.espera };
      return {
        cuantos: actual.cuantos + 1,
        hasta: ventana === "deslizante" ? ahora + limite.espera : actual.hasta,
      };
    });
  } catch (error) {
    // **Si no se pudo contar, se frena.** Pasa cuando llegan tantos intentos
    // juntos sobre la misma cuenta que el almacén no logra ordenarlos —se vio
    // con una ráfaga de veinte: trece reventaban con un error 500—. Eso ya es
    // una ráfaga, y la respuesta correcta a una ráfaga es «esperá», no dejarla
    // pasar ni tirar la pantalla abajo.
    console.warn(
      "[frenos] no se pudo contar el intento, se frena:",
      paraElRegistro(quienEscrito),
      sinQuien(error, quienEscrito)
    );
    return true;
  }
  await barrerVencidas(ahora);
  return (cuenta?.cuantos ?? 1) > limite.tope;
}

/**
 * Un cupo con **ventana fija**: N por período, y la ventana no se corre.
 *
 * Es para contar envíos, no intentos. `intentarYFrenar` corre la ventana con
 * cada pedido —está bien contra quien prueba contraseñas— pero para un cupo
 * de correos eso permitía bloquear a alguien para siempre con un pedido por
 * día. Acá el período arranca con el primer envío y termina cuando termina.
 *
 * **Reserva y contesta en un solo paso**, adentro de `cambiar`. Eran dos —un
 * «¿hay cupo?» y, después de mandar, un «gastalo»—, y entre los dos una
 * ráfaga de pedidos a la vez leía la misma cuenta baja y mandaba de más: el
 * mismo agujero que ya se había cerrado en `intentarYFrenar`. Ahora se toma
 * el lugar antes de usarlo; si después el envío no sale, se devuelve con
 * `devolverCupo`.
 *
 * Si no se pudo contar, contesta que no hay lugar: un correo que no sale es
 * mejor que un cupo que no frena.
 */
export async function reservarCupo(quienEscrito: string, limite: Limite): Promise<boolean> {
  const ahora = Date.now();
  // `cambiar` puede correr la función más de una vez; esto queda con lo que
  // vio la última, que es la que quedó guardada.
  let habia = false;
  try {
    await almacen.cambiar(acotada(quienEscrito), (actual) => {
      if (actual && actual.hasta >= ahora) {
        habia = actual.cuantos < limite.tope;
        return habia ? { cuantos: actual.cuantos + 1, hasta: actual.hasta } : actual;
      }
      habia = limite.tope > 0;
      return habia ? { cuantos: 1, hasta: ahora + limite.espera } : actual;
    });
  } catch (error) {
    console.warn(
      "[frenos] no se pudo reservar el cupo, no se usa:",
      paraElRegistro(quienEscrito),
      sinQuien(error, quienEscrito)
    );
    return false;
  }
  return habia;
}

/**
 * Devuelve un lugar que se reservó con `reservarCupo` y al final no se usó.
 *
 * **No corre el período**: si la ventana ya venció, no hay nada que devolver.
 * Y no baja de cero. Si falla, se queda con el lugar gastado: es lo seguro, y
 * el período vence solo.
 */
export async function devolverCupo(quienEscrito: string): Promise<void> {
  const ahora = Date.now();
  await almacen
    .cambiar(acotada(quienEscrito), (actual) => {
      if (!actual || actual.hasta < ahora) return actual;
      return actual.cuantos > 1 ? { cuantos: actual.cuantos - 1, hasta: actual.hasta } : undefined;
    })
    .catch((error) => {
      console.warn(
        "[frenos] no se pudo devolver el cupo:",
        paraElRegistro(quienEscrito),
        sinQuien(error, quienEscrito)
      );
    });
}

/**
 * **Un tope por conexión, además del de cada cuenta.** El de la cuenta se
 * esquiva cambiando de correo o de token en cada intento; este no. Sesenta por
 * hora alcanzan de sobra para una oficina entera detrás de la misma conexión.
 */
export const POR_CONEXION: Limite = { tope: 60, espera: 60 * 60 * 1000 };

/**
 * Cuenta el pedido contra la conexión y dice si ya se pasó.
 *
 * **Lo tenía solo la puerta de la agencia**, y la del portal quedaba con un
 * freno por token y nada más: ocho intentos cada diez minutos por link son mil
 * ciento cincuenta por día, y la clave del cliente es una palabra que escribe
 * una persona. Contra un diccionario de palabras comunes eso es del orden de
 * semanas, no de años, para quien ya consiguió el link —que es justo el
 * escenario para el que la clave existe—.
 *
 * Sin cabecera de IP no frena: en la computadora de la oficina no hay, y no
 * tiene sentido frenar a quien está sentado adelante.
 */
export async function conexionFrenada(): Promise<boolean> {
  const h = await headers();
  const ip =
    h.get("x-nf-client-connection-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!ip) return false;
  return intentarYFrenar(`ip:${ip}`, POR_CONEXION, "deslizante");
}

/** Entró bien: la cuenta se va. */
export async function olvidarErrores(quien: string): Promise<void> {
  await almacen.borrar(acotada(quien));
}

/**
 * **La clave de la cuenta, con largo fijo.** Sale de lo que escribe quien
 * prueba —un correo, un token—, y sin tope cada intento podía guardar un texto
 * de cualquier tamaño en la base. Lo largo se reemplaza por su huella.
 */
function acotada(quien: string): string {
  if (quien.length <= 100) return quien;
  return `${quien.slice(0, 40)}#${createHash("sha256").update(quien).digest("hex").slice(0, 32)}`;
}

/**
 * Cómo se nombra una cuenta en los registros: la clase y una huella corta.
 *
 * **La cuenta es un secreto.** `portal:<token>` es el link del cliente entero
 * —quien lo lee en el registro entra a su portal— y `puerta:<correo>` es el
 * correo de alguien. Los registros los lee más gente y por más tiempo que la
 * base, y van a parar a servicios de afuera. La huella alcanza para ver que
 * varios avisos son de la misma cuenta, que es para lo único que sirve ahí.
 */
export function paraElRegistro(quien: string): string {
  const clase = /^[a-z]+:/.exec(quien)?.[0] ?? "";
  return `${clase}#${createHash("sha256").update(quien).digest("hex").slice(0, 12)}`;
}

/**
 * El error, sin la cuenta adentro. El del almacén nombra el documento que no
 * pudo guardar —«No se pudo guardar «portal:…»»—, y registrarlo tal cual
 * volvía a escribir el token que `paraElRegistro` acababa de esconder.
 */
function sinQuien(error: unknown, quien: string): string {
  const texto = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const huella = paraElRegistro(quien);
  return texto.split(quien).join(huella).split(acotada(quien)).join(huella);
}

/** Una de cada tantas veces se barre: barrer en cada intento costaba leer la colección entera. */
const BARRER_CADA = 20;
/** Y de a pocas por vez, para que un intento nunca cargue con una limpieza grande. */
const BARRER_HASTA = 50;

/**
 * Saca las cuentas ya vencidas.
 *
 * Se hace acá, del lado del que erró, porque es el único camino por el que
 * esta colección crece: quien entra bien borra la suya. Sin esto, la lista de
 * correos que alguien probó alguna vez quedaría guardada para siempre —y no
 * hay ninguna razón para conservarla—.
 */
async function barrerVencidas(ahora: number): Promise<void> {
  // **Es limpieza, y la limpieza no puede tirar abajo un intento de entrar.**
  // Si varios pedidos barren a la vez la misma cuenta vencida, `cambiar` puede
  // rendirse; eso no cambia nada importante —la cuenta ya no frena a nadie y la
  // barre el próximo—, así que un fallo acá se ignora.
  if (Math.random() * BARRER_CADA >= 1) return;
  try {
    const todas = await almacen.todo();
    const vencidas = Object.keys(todas)
      .filter((quien) => todas[quien].hasta < ahora)
      .slice(0, BARRER_HASTA);

    // **Con `cambiar`, no con un borrado ciego.** Entre leer `todo()` y borrar,
    // alguien pudo volver a errar y renovar su cuenta: el borrado a secas la
    // resetearía justo cuando el freno tiene que estar puesto. Se vuelve a
    // mirar adentro de `cambiar` y solo se borra la que sigue vencida.
    for (const quien of vencidas) {
      await almacen
        .cambiar(quien, (actual) => (actual && actual.hasta < ahora ? undefined : actual))
        .catch(() => undefined);
    }
  } catch {
    // Ver arriba: limpieza de mejor esfuerzo.
  }
}
