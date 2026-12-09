// El contenido de una carpeta, nivel por nivel, hasta donde llegue.
//
// **Gestión muestra todo lo que el robot puede ver.** La agencia arma en Drive
// la estructura que le sirve —«Logos», «Calendario septiembre», y adentro las
// subcarpetas que hagan falta— y acá aparece tal cual es, sin un límite de
// profundidad inventado por la aplicación. Lo que no se ve no se puede
// configurar, y lo que no se puede configurar termina siendo una sorpresa.
//
// Es una sola función para cualquier nivel: la carpeta del cliente y una
// subcarpeta de tercer nivel se piden igual. Tener una para «las carpetas del
// cliente» y otra para «los archivos de una carpeta» fue lo que dejó el árbol
// clavado en dos niveles.
//
// Cada nivel se pide **cuando se abre** y no antes: leer de Drive todo lo de
// todos los clientes para dibujar una lista que arranca cerrada sería pagar por
// adelantado algo que casi nunca se mira.
//
// Lo que se hereda —el tiempo de revisión y quién lo lleva— baja de escalón en
// escalón: cada nivel recibe lo que corre arriba y le pasa a sus hijos lo que
// corre en él. Así la regla es la misma a cualquier profundidad.

import {
  ajustesDeVarias,
  esCarpetaDeFacturas,
  esCarpetaReservada,
  escondidosEntre,
  lectorDeAjustes,
} from "@/lib/ajustes";
import { esEntregable } from "@/lib/entregable";
import { nombresDelEquipo } from "@/lib/equipo";
import { subcarpetasDe } from "@/lib/google";
import { estadosDe, type EstadoDePieza } from "@/lib/piezas";
import { trabajosDeLaCarpeta } from "@/lib/trabajos";
import { plazoDe, plazosDe, plazoQueCorre } from "@/lib/plazos";
import {
  responsableDe,
  responsablesDe,
  responsableQueCorre,
} from "@/lib/responsables";
import { diaDe, publicacionesDe } from "@/lib/publicaciones";
import { calcularVencimiento } from "@/lib/fechas";
import { conSusArchivos, rarezasDeNombres, type RarezasDeNombres } from "@/lib/versiones";
import {
  esperaAlCliente,
  hayAlgoParaEntregar,
  sigueEnJuego,
  type Estado,
} from "@/dominio/pieza";

export type NodoCarpeta = {
  id: string;
  nombre: string;
  enlaceDrive?: string;
  visible: boolean;
  vista: "lista" | "calendario";
  token?: string;
  /** Quién está puesto a mano acá. `null` es «nadie»; ausente es «hereda». */
  responsable?: string | null;
  /** Quién lo lleva de verdad, ya heredado. */
  responsableQueCorre: string | null;
  /** Su nombre, para mostrar. */
  responsableA: string | null;
  /** Los días de revisión puestos a mano en esta carpeta, si los tiene. */
  dias?: number;
  /** Los que de verdad corren acá, ya heredados. */
  diasQueCorren: number;
  /** Cuántas hay en total, terminadas incluidas. */
  piezas: number;
  /**
   * Las que todavía están en juego.
   *
   * **El estado es de cada pieza, no de la carpeta.** Una carpeta con una
   * pieza aprobada y otra esperando no tiene dos cosas pendientes: tiene una.
   */
  enJuego: number;
  sinRevisar: number;
  /** Aprobadas —ya en «Entregas finales»— o canceladas. */
  terminadas: number;
  /** Están en Drive y el cliente todavía no las ve. */
  sinEntregar: number;
  /** Cuántas carpetas tiene adentro. Una carpeta puede no tener archivos. */
  subcarpetas: number;
  /** `Entregas finales` y `Facturas`: no son trabajos, no se revisan. */
  reservada: boolean;
  /**
   * De las dos reservadas, esta es «Facturas».
   *
   * Hace falta distinguirlas porque se tratan distinto: «Entregas finales» es
   * del cliente y se puede mostrar o esconder como cualquier otra cosa;
   * «Facturas» es de la agencia y no se le muestra nunca, así que no tiene
   * sentido ofrecer un interruptor que no hace nada.
   *
   * Viene del servidor y no se calcula acá porque quién es «Facturas» lo
   * decide `lib/ajustes`, y es lo único que sabe comparar el nombre igual que
   * lo hacen los permisos.
   */
  deFacturas: boolean;
};

export type NodoArchivo = {
  id: string;
  /** El nombre de la pieza: sin la marca de versión ni la extensión. */
  nombre: string;
  /**
   * Cómo se llama de verdad el archivo de la última vuelta, en Drive.
   *
   * **Es el que hay que buscar en Drive**, y no siempre se parece al de
   * arriba: la pieza se llama «stickers» y el archivo puede ser
   * «V2_stickers.pdf». Quien mira la pantalla y después abre Drive necesita el
   * segundo; quien mira dos vueltas de lo mismo necesita el primero. Están los
   * dos porque son dos preguntas.
   */
  nombreCompleto: string;
  /**
   * Cada vuelta de la pieza, con el nombre que tiene en Drive.
   *
   * **Es la única forma de ver qué agrupó la aplicación.** Una pieza se arma
   * juntando archivos por su nombre sin la marca de versión, y hasta ahora lo
   * único que se veía era el resultado: «v2». Cuáles dos, no. Y ahí es donde
   * pasa el error que no se puede diagnosticar: subir «V3_stickers.jpeg»
   * cuando las anteriores eran «.pdf» arma una pieza nueva —la extensión
   * cuenta— y la pantalla sigue mostrando la vieja sin decir por qué.
   *
   * Ordenadas por número de vuelta, igual que se agrupan.
   */
  versiones: Array<{ id: string; nombre: string; numero: number }>;
  /**
   * La última que se subió no es la vuelta más alta.
   *
   * **Es el error que no se nota.** Alguien sube «V3_stickers.jpeg» sobre una
   * pieza que ya tenía una V4: el archivo queda guardado, pero la vuelta que
   * se muestra y se entrega sigue siendo la V4, así que desde afuera parece
   * que no pasó nada. Sin decirlo, el que subió se entera tres días después
   * -o no se entera-.
   *
   * La aplicación **no lo corrige sola**: el número del nombre es lo que
   * manda, y cambiarlo por «el último que llegó» haría que dos personas
   * subiendo el mismo día se pisen sin darse cuenta. Lo dice, y lo arregla
   * una persona renombrando.
   */
  vueltaAtrasada?: { subida: string; actual: string };
  /**
   * Hay otro trabajo en esta carpeta que se llama igual, en otro formato.
   *
   * Casi siempre es un renombre que partió un trabajo en dos, y la
   * consecuencia se ve del lado del cliente: puede quedar mirando un archivo
   * distinto del que estaba revisando, sin que nadie se entere.
   */
  comparteNombre?: boolean;
  /** Dos archivos de esta pieza dicen ser la misma vuelta. */
  vueltaRepetida?: RarezasDeNombres["repetida"];
  /** Los números de vuelta saltan de una forma que conviene mirar. */
  saltoDeVuelta?: RarezasDeNombres["salto"];
  /**
   * El archivo que se le entregó al cliente ya no es parte de esta pieza, y el
   * cliente todavía está revisando.
   *
   * Se renombró, se movió o se borró en Drive. El portal no puede mostrarle
   * lo que se le entregó y le muestra la vuelta anterior que quede, así que
   * lo que tiene delante ya no es lo que se le mandó.
   */
  entregadoPerdido?: boolean;
  /** Si el cliente lo ve. Se apaga y se prende igual que una carpeta. */
  visible: boolean;
  /**
   * Si el cliente la puede ver en su portal: visible y con alguna vuelta que
   * sea imagen o PDF. Lo que no, no se entrega (ver `esEntregable`).
   */
  entregable: boolean;
  /**
   * Los archivos de Drive de esta pieza: todas sus vueltas.
   *
   * Un renglón del árbol es **una pieza**, no un archivo: «9304.jpeg» y
   * «9304 V2.jpeg» son el mismo renglón. Apagar la pieza tiene que apagar
   * todas sus vueltas, o el cliente sigue viendo la V1 de algo que la agencia
   * creyó haber escondido.
   */
  archivos: string[];
  enlaceDrive?: string;
  modificado?: string;
  estado: Estado;
  /** Cuántos archivos tiene: el original más cada vuelta nueva. */
  vueltas: number;
  /**
   * En qué vuelta va, según el número escrito en el nombre del archivo más alto.
   *
   * **No es lo mismo que `vueltas` y confundirlos se veía en pantalla.** Una
   * pieza con «V1», «V2», «V4» y «V6» tiene cuatro archivos y va por la vuelta
   * **seis**: el renglón mostraba `vueltas` con una «v» adelante, así que al
   * lado de un archivo llamado «V6_stickers.jpeg» decía «v4». Los números que
   * el equipo escribe en Drive no siempre son seguidos —se saltean, se
   * renombran— y el que importa es el que está escrito en el archivo.
   */
  version: number;
  /** El número de vuelta que se le entregó al cliente, si se le entregó alguno. */
  versionEntregada?: number;
  /**
   * En qué vuelta va la pieza. 0 es la primera, antes de cualquier cambio.
   *
   * Hace falta afuera para una sola pregunta, y es importante: **¿hay algo
   * nuevo para entregar?** Una pieza que el cliente devolvió con cambios está
   * de nuestro lado pero no tiene nada nuevo adentro hasta que aparezca la
   * versión siguiente.
   */
  ronda: number;
  /** Ya se mudó a «Entregas finales». */
  mudada: boolean;
  /** Cuándo sale publicada, si tiene fecha. */
  publicaEl?: string;
  /** Los días puestos a mano en este archivo, si los tiene. */
  dias?: number;
  /** Los que de verdad corren, ya heredados. */
  diasQueCorren: number;
  /** Cuándo vence, calculado: el día que se subió más los días. */
  vence?: string;
  /** Cuándo se le entregó al cliente, si se le entregó. ISO. */
  entregadaEl?: string;
  /** Quién está puesto a mano acá. `null` es «nadie»; ausente es «hereda». */
  responsable?: string | null;
  responsableQueCorre: string | null;
  responsableA: string | null;
};

/**
 * Lo que corre a nivel del cliente: el escalón de más arriba.
 *
 * De acá arranca la herencia y baja sola por cada nivel, sin importar cuántos
 * haya.
 */
export async function heredadoDelCliente(clienteId: string): Promise<Heredado> {
  const [dias, quien] = await Promise.all([plazoDe(clienteId), responsableDe(clienteId)]);
  return {
    dias: plazoQueCorre(undefined, undefined, dias),
    responsable: responsableQueCorre(undefined, undefined, quien),
  };
}

export type Contenido = {
  carpetas: NodoCarpeta[];
  archivos: NodoArchivo[];
  /** Las vueltas que nadie asignó todavía a un trabajo. */
  pendientes: NodoPendiente[];
  /**
   * Las cuentas de **esta** carpeta, como las dice su renglón en el árbol.
   *
   * Es lo que deja que entregar desde adentro de una carpeta ponga al día su
   * renglón sin volver a pedir la carpeta de arriba entera: eran dos lecturas
   * seguidas —la de adentro y la de arriba— para cambiar cuatro números que
   * esta ya sabe. Salen de la misma cuenta que usa el renglón (`cuentasDe`).
   */
  resumen: ResumenDeCarpeta;
};

/** Los números del renglón de una carpeta, sin lo que hereda ni su nombre. */
export type ResumenDeCarpeta = Pick<
  NodoCarpeta,
  "piezas" | "enJuego" | "sinRevisar" | "terminadas" | "sinEntregar" | "subcarpetas"
>;

/**
 * Un archivo que dice ser una vuelta —V2, V3— y espera que alguien diga de
 * qué trabajo es. Hasta entonces no es parte de ninguno: no se entrega y el
 * cliente no lo ve.
 */
export type NodoPendiente = {
  id: string;
  nombre: string;
  /** El número de vuelta que dice el nombre. */
  numero: number;
  /** El trabajo con el que coincide el nombre, si alguno: la opción de entrada. */
  sugerida?: string;
  enlaceDrive?: string;
};

/** Lo que se hereda de arriba, ya resuelto. */
export type Heredado = { dias: number; responsable: string | null };

/**
 * Las cuentas de una carpeta a partir de sus piezas.
 *
 * Está escrita una vez porque la dicen dos lugares —el renglón de la carpeta,
 * armado desde la de arriba, y el resumen que trae la carpeta misma al
 * abrirla— y dos cuentas escritas aparte terminan contando distinto.
 */
function cuentasDe(
  conArchivos: Array<{ id: string; version: number }>,
  estados: Record<string, EstadoDePieza>,
  sinAsignar: number,
  /** Las que el cliente puede ver: solo esas se le pueden entregar. */
  lasVe: ReadonlySet<string>
): Omit<ResumenDeCarpeta, "subcarpetas"> {
  const suyas = Object.values(estados);
  const terminadas = suyas.filter((p) => !sigueEnJuego(p.estado)).length;
  return {
    piezas: conArchivos.length,
    enJuego: conArchivos.length - terminadas,
    // Con el cliente, incluidos los cambios que escribió y no mandó: ver
    // `esperaAlCliente`.
    sinRevisar: suyas.filter(esperaAlCliente).length,
    terminadas,
    // Una vuelta sin asignar también es algo listo que no le llegó al
    // cliente: le falta que alguien diga de qué es, y entregarla.
    //
    // **Lo que el cliente no ve no cuenta.** Un `.ai` de trabajo o una pieza
    // escondida decían «Entregar 2» donde al cliente le iba a llegar una, y
    // el botón no se apagaba nunca.
    sinEntregar:
      conArchivos.filter(
        ({ id, version }) =>
          lasVe.has(id) &&
          hayAlgoParaEntregar(estados[id].estado, version, estados[id].versionEntregada)
      ).length + sinAsignar,
  };
}

/**
 * Todo lo que hay dentro de una carpeta: sus subcarpetas y sus archivos.
 *
 * Sirve igual para la carpeta de un cliente que para una subcarpeta de cuarto
 * nivel. Lo único que cambia es qué se hereda, y eso llega como parámetro.
 *
 * **Lo heredado puede llegar todavía en camino.** Solo hace falta para armar
 * los renglones, después de leer Drive y la base: la ficha del cliente lo
 * calcula a la vez que esto, en vez de esperarlo para recién empezar.
 */
export async function contenidoDe(
  carpetaId: string,
  heredado: Heredado | Promise<Heredado>
): Promise<Contenido> {
  const loHeredado = Promise.resolve(heredado);
  // Si falla, falla adentro de las dos de abajo, que lo esperan; esto evita
  // que quede un rechazo suelto si las dos fallaron antes por otra cosa.
  loHeredado.catch(() => undefined);

  const [carpetas, { archivos, pendientes, cuentas }] = await Promise.all([
    subcarpetasDeCarpeta(carpetaId, loHeredado),
    archivosDeCarpeta(carpetaId, loHeredado),
  ]);
  return {
    carpetas,
    archivos,
    pendientes,
    resumen: { ...cuentas, subcarpetas: carpetas.length },
  };
}

async function subcarpetasDeCarpeta(
  carpetaId: string,
  enCamino: Promise<Heredado>
): Promise<NodoCarpeta[]> {
  const carpetas = await subcarpetasDe(carpetaId);
  const ids = carpetas.map((c) => c.id);
  // **Las cuatro preguntas, una vez cada una.** Los ajustes y el nombre de
  // quien lleva cada carpeta se pedían **adentro** del `map`, o sea un
  // documento por carpeta: en Supabase, dos viajes de red por renglón para
  // dibujar una lista. Los plazos y los responsables ya se pedían así.
  const [propios, responsables, ajustesDeTodas, nombres, heredado, ajustesDe] =
    await Promise.all([
      plazosDe(ids),
      responsablesDe(ids),
      ajustesDeVarias(ids),
      nombresDelEquipo(),
      enCamino,
      // Para lo escondido de las piezas de cada una: es la misma lectura que
      // la de arriba, recordada en el pedido.
      lectorDeAjustes(),
    ]);

  return Promise.all(
    carpetas.map(async (carpeta): Promise<NodoCarpeta> => {
      const reservada = esCarpetaReservada(carpeta.name);
      const ajustes = ajustesDeTodas[carpeta.id];
      const propio = carpeta.id in responsables ? responsables[carpeta.id] : undefined;
      const quien = responsableQueCorre(propio, heredado.responsable, undefined);
      const nombreDeQuien = quien ? (nombres.get(quien) ?? null) : null;

      const base = {
        id: carpeta.id,
        nombre: carpeta.name,
        enlaceDrive: carpeta.webViewLink,
        visible: ajustes.visible,
        vista: ajustes.vista,
        token: ajustes.token,
        responsable: propio,
        responsableQueCorre: quien,
        responsableA: nombreDeQuien,
        dias: propios[carpeta.id],
        diasQueCorren: plazoQueCorre(propios[carpeta.id], heredado.dias, undefined),
        reservada,
        deFacturas: esCarpetaDeFacturas(carpeta.name),
      };

      // Cuántas carpetas tiene adentro se pregunta siempre: una carpeta sin
      // archivos pero con subcarpetas no está vacía, y decir «0 piezas» a
      // secas invitaría a pensar que sí.
      //
      // **Y a la vez que sus piezas.** Las dos salen del mismo listado de
      // Drive (`subcarpetasDe` filtra el de `listarCarpeta`), así que es un
      // solo viaje; esperarlas en fila era esperar dos veces lo mismo.
      const [adentro, trabajos] = await Promise.all([
        subcarpetasDe(carpeta.id).catch(() => []),
        // De una carpeta reservada no se cuenta nada: no se revisa.
        reservada ? null : trabajosDeLaCarpeta(carpeta.id),
      ]);

      if (!trabajos) {
        return {
          ...base,
          piezas: 0,
          enJuego: 0,
          sinRevisar: 0,
          terminadas: 0,
          sinEntregar: 0,
          subcarpetas: adentro.length,
        };
      }

      const { agrupadas, pendientes } = trabajos;
      const suyasConArchivos = conSusArchivos(carpeta.id, agrupadas);
      const estados = await estadosDe(carpeta.id, suyasConArchivos);
      const escondidas = new Set(
        agrupadas
          .flatMap((p) => p.versiones.map((v) => v.archivo.id))
          .filter((id) => !ajustesDe(id).visible)
      );
      const lasVe = new Set(
        suyasConArchivos.filter((_, i) => esEntregable(agrupadas[i], escondidas)).map((p) => p.id)
      );

      return {
        ...base,
        ...cuentasDe(suyasConArchivos, estados, pendientes.length, lasVe),
        subcarpetas: adentro.length,
      };
    })
  );
}

async function archivosDeCarpeta(
  carpetaId: string,
  enCamino: Promise<Heredado>
): Promise<{
  archivos: NodoArchivo[];
  pendientes: NodoPendiente[];
  cuentas: Omit<ResumenDeCarpeta, "subcarpetas">;
}> {
  const { agrupadas, pendientes: sinAsignar } = await trabajosDeLaCarpeta(carpetaId);
  const pendientes = sinAsignar.map(
    (p): NodoPendiente => ({
      id: p.archivo.id,
      nombre: p.archivo.name,
      numero: p.numero,
      sugerida: p.sugerida ? `${carpetaId}::${p.sugerida}` : undefined,
      enlaceDrive: p.archivo.webViewLink,
    })
  );

  // Todo lo que se anota sobre el trabajo —el estado, la fecha de publicación,
  // el plazo, quién lo lleva— va por la identidad de la pieza y no por el
  // archivo: si no, subir una vuelta nueva lo dejaba todo guardado bajo un
  // nombre que ya nadie pregunta.
  const conArchivos = conSusArchivos(carpetaId, agrupadas);
  const identidades = conArchivos.map((p) => p.id);

  // `estadosDe` primero: si una pieza cambió de nombre, ahí se muda su ficha
  // junto con la fecha, el plazo y el responsable propios. Leídos en paralelo,
  // esta pantalla los mostraría perdidos hasta la próxima vez.
  //
  // El equipo entero sí va a la vez, de una sola lectura —en vez de un
  // documento por persona distinta que aparezca en la lista—: no lo toca
  // ninguna mudanza. Y lo heredado, que puede venir todavía en camino.
  //
  // **Las tres de después también salen ya, y se vuelven a pedir después.**
  // Lo adelantado viaja mientras `estadosDe` trabaja y queda recordado en el
  // pedido; la pregunta de abajo, que es la que vale, sale de ahí sin viajar.
  // Si `estadosDe` mudó algo, esa escritura olvidó lo recordado (ver
  // `recordadaPorPedido`) y la de abajo trae lo de después de la mudanza.
  for (const adelantada of [
    publicacionesDe(identidades),
    plazosDe(identidades),
    responsablesDe(identidades),
  ]) {
    adelantada.catch(() => undefined);
  }
  const [estados, delEquipo, heredado] = await Promise.all([
    estadosDe(carpetaId, conArchivos),
    nombresDelEquipo(),
    enCamino,
  ]);
  const [dias, propios, responsables, escondidos] = await Promise.all([
    publicacionesDe(identidades),
    plazosDe(identidades),
    responsablesDe(identidades),
    escondidosEntre(agrupadas.flatMap((p) => p.versiones.map((v) => v.archivo.id))),
  ]);

  const nombres = new Map<string, string | null>(
    [...new Set(Object.values(responsables))]
      .filter((id): id is string => Boolean(id))
      .map((id) => [id, delEquipo.get(id) ?? null])
  );
  const nombreDelHeredado = heredado.responsable
    ? (delEquipo.get(heredado.responsable) ?? null)
    : null;

  const archivos = agrupadas.map((pieza, i): NodoArchivo => {
    const ultima = pieza.versiones[pieza.versiones.length - 1].archivo;
    const suya = identidades[i];
    const estado = estados[suya];
    const corren = plazoQueCorre(propios[suya], heredado.dias, undefined);
    const propio = suya in responsables ? responsables[suya] : undefined;
    const quien = responsableQueCorre(propio, heredado.responsable, undefined);

    const suyos = pieza.versiones.map((v) => v.archivo.id);
    const rarezas = rarezasDeNombres(pieza.versiones);

    // Cuál se tocó al final en Drive. Si no es la vuelta más alta, alguien
    // subió con un número que ya estaba superado.
    const conFecha = pieza.versiones.filter((v) => v.archivo.modifiedTime);
    const ultimaTocada = conFecha.reduce<(typeof conFecha)[number] | null>(
      (mas, v) =>
        !mas || (v.archivo.modifiedTime ?? "") > (mas.archivo.modifiedTime ?? "") ? v : mas,
      null
    );

    return {
      id: suya,
      nombre: pieza.titulo,
      nombreCompleto: ultima.name,
      versiones: pieza.versiones.map((v) => ({
        id: v.archivo.id,
        nombre: v.archivo.name,
        numero: v.numero,
      })),
      vueltaAtrasada:
        ultimaTocada && ultimaTocada.archivo.id !== ultima.id
          ? { subida: ultimaTocada.archivo.name, actual: ultima.name }
          : undefined,
      comparteNombre: pieza.comparteNombre || undefined,
      vueltaRepetida: rarezas.repetida,
      saltoDeVuelta: rarezas.salto,
      entregadoPerdido:
        Boolean(estado.archivoEntregado) &&
        esperaAlCliente(estado) &&
        !suyos.includes(estado.archivoEntregado!)
          ? true
          : undefined,
      // Si alguna vuelta está escondida, la pieza se muestra como escondida:
      // mitad visible y mitad no es un estado que nadie quiso.
      visible: !suyos.some((a) => escondidos.has(a)),
      entregable: esEntregable(pieza, escondidos),
      archivos: suyos,
      enlaceDrive: ultima.webViewLink,
      modificado: ultima.modifiedTime,
      estado: estado.estado,
      /** Qué vuelta se le entregó, para saber si hay algo nuevo que mandarle. */
      versionEntregada: estado.versionEntregada,
      entregadaEl: estado.entregadaEl,
      vueltas: pieza.versiones.length,
      version: conArchivos[i].version,
      ronda: estado.ronda,
      mudada: estado.mudada,
      publicaEl: dias[suya],
      dias: propios[suya],
      diasQueCorren: corren,
      // Sin entregar no hay vencimiento: el reloj todavía no arrancó.
      vence: estado.entregadaEl
        ? diaDe(calcularVencimiento(new Date(estado.entregadaEl), corren))
        : undefined,
      responsable: propio,
      responsableQueCorre: quien,
      responsableA: quien
        ? (nombres.get(quien) ?? nombreDelHeredado)
        : null,
    };
  });

  const lasVe = new Set(archivos.filter((a) => a.entregable).map((a) => a.id));
  return {
    archivos,
    pendientes,
    cuentas: cuentasDe(conArchivos, estados, sinAsignar.length, lasVe),
  };
}
