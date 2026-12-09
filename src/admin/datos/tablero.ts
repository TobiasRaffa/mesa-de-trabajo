// Lo que pasó desde la última vez que miraste.
//
// Es la pantalla que reemplaza el «¿alguien sabe cómo viene lo de Café Otoño?»
// de los lunes. Contesta tres preguntas, en este orden, porque es el orden en
// que importan:
//
//   1. **¿Qué hizo el cliente?** Aprobó, devolvió, escribió.
//   2. **¿Dónde se me pasó la fecha?**
//   3. **¿Qué está esperando en mi cancha?**
//
// Todo sale de datos que ya existen: no hay un estado nuevo que mantener.

import { after } from "next/server";
import { esCarpetaReservada, lectorDeAjustes, type AjustesDeCarpeta } from "@/lib/ajustes";
import { misClientes } from "@/admin/datos/clientes";
import { sinLeerPorCliente } from "@/lib/conversaciones";
import { nombresDelEquipo } from "@/lib/equipo";
import {
  responsablesDe,
  responsableQueCorre,
  todosLosResponsables,
} from "@/lib/responsables";
import { esEntregable } from "@/lib/entregable";
import { subcarpetasDe } from "@/lib/google";
import { aprobadasQueSeFueron, estadosDe } from "@/lib/piezas";
import { trabajosDeLaCarpeta } from "@/lib/trabajos";
import { calcularVencimiento, medianocheDeHoy } from "@/lib/fechas";
import { recordarSiHaceFalta } from "@/lib/recordatorios";
import { enPalabrasLoRevisado } from "@/dominio/historia";
import { plazosDe, plazoQueCorre, todosLosPlazos } from "@/lib/plazos";
import { conSusArchivos } from "@/lib/versiones";
import {
  diasConNosotros,
  esperaAlCliente,
  hayAlgoParaEntregar,
  sigueEnJuego,
  yaSeEntrego,
  type Estado,
} from "@/dominio/pieza";

/**
 * De quién es el próximo movimiento.
 *
 * Es la pregunta que la agencia se hace mirando el tablero: **¿esto lo tengo
 * que mover yo, o estoy esperando al cliente?** El estado de cada pieza ya lo
 * dice, pero repartido en cinco nombres; esto los junta en la única distinción
 * que cambia lo que alguien hace a continuación.
 *
 * Cuando hay de las dos, manda la agencia: si algo espera trabajo nuestro, la
 * carpeta está en nuestra cancha aunque además falte que el cliente mire otra
 * pieza.
 *
 * **«Sin entregar» se separó de «lo tenemos nosotros».** Las dos son nuestras,
 * pero no piden lo mismo: una pide diseñar y la otra pide apretar un botón.
 * Mezcladas, lo que está listo y sin mandar se perdía entre lo que todavía hay
 * que hacer, que es la peor forma de perderlo: el cliente espera algo que ya
 * está hecho. Manda «sin entregar» cuando hay de las dos, porque es lo que se
 * resuelve en un clic.
 */
export type Cancha = "sin_entregar" | "agencia" | "cliente" | "listo";

export type CarpetaEnElTablero = {
  clienteId: string;
  cliente: string;
  carpetaId: string;
  carpeta: string;
  asignadaA: string | null;
  /**
   * Quién lo lleva, por identificador.
   *
   * Hace falta además del nombre porque la ventana del tablero vuelve a pedir
   * la carpeta, y lo que se hereda hacia cada pieza es el identificador. Sin
   * esto la ventana pedía con la herencia en blanco y cada pieza decía «sin
   * asignar» al lado de una carpeta que tiene dueño.
   */
  responsableQueCorre: string | null;
  /**
   * Quiénes llevan alguna pieza de **esta** carpeta puestos en la pieza
   * misma, distintos de quien lleva la carpeta.
   *
   * **«Lo mío» se olvidaba de ellos.** El árbol deja poner a alguien en un
   * archivo suelto, y el filtro miraba solo quién lleva la carpeta: quien
   * tenía asignada una pieza en la carpeta de otro no la veía en su tablero.
   */
  responsablesDePiezas?: string[];
  /** Cuándo vence la revisión de esta carpeta. */
  vence: Date | null;
  /** Está vencida y todavía falta que el cliente decida. */
  vencida: boolean;
  /**
   * Le quedan dos días o menos, y todavía falta que el cliente decida.
   *
   * **Dos días y no un porcentaje del plazo.** Con plazos de 3 a 30 días, un
   * porcentaje da avisos de un día en uno y de una semana en el otro; «te
   * quedan dos días» quiere decir lo mismo siempre y se entiende sin pensar.
   *
   * Solo cuenta si hay algo esperando al cliente: un plazo que corre sobre una
   * carpeta donde no queda nada por decidir no es un problema de nadie.
   */
  porVencer: boolean;
  /** Cuántas hay en total, terminadas incluidas. */
  piezas: number;
  /**
   * Las que todavía están en juego.
   *
   * **Lo aprobado o no es de cada pieza, no del trabajo.** Un trabajo con dos
   * piezas —una aprobada y otra esperando— no tiene «2 piezas» pendientes:
   * tiene una. Contarlas juntas hacía que una pieza terminada siguiera pesando
   * en un trabajo que figura como «lo tiene el cliente», y eso es justo lo que
   * el tablero no tiene que hacer: hablar de trabajo que ya no existe.
   */
  enJuego: number;
  sinRevisar: number;
  /** Ya no están en juego: aprobadas o canceladas. */
  terminadas: number;
  /**
   * Piezas aprobadas cuyo archivo ya se llevaron a «Entregas finales».
   *
   * Es el final del camino: no cuentan en ninguna columna ni en `piezas`. Se
   * anotan aparte para distinguir una carpeta que se vació porque se entregó
   * todo de una que está vacía porque falta subir algo.
   */
  entregadas: number;
  /**
   * Cuántas piezas se quedaron sin vueltas y piden una más.
   *
   * Es lo único del tablero que **espera una decisión de la agencia** y no
   * trabajo: alguien tiene que decir que sí. Sin esto, el cliente pedía y se
   * quedaba esperando a que alguien entrara a mirar por casualidad.
   */
  extraPedida: number;
  /**
   * Unas pocas piezas con qué mirarlas, para la vista rápida.
   *
   * **Sin viajes de más**: los archivos ya se leyeron para contar las piezas;
   * esto es quedarse con los primeros en vez de tirarlos. Son la última vuelta
   * de cada una, que es la que hay que ver.
   */
  muestras: Array<{ archivo: string; nombre: string; modificado?: string }>;
  /** Mensajes del cliente que nadie leyó. */
  sinLeer: number;
  /** Piezas que esperan trabajo de la agencia. */
  enAgencia: number;
  /** De esas, las que solo esperan que alguien apriete «Entregar». */
  sinEntregar: number;
  /** De quién es el próximo movimiento. */
  cancha: Cancha;
  /** Los días de revisión que corren acá, ya heredados. */
  diasQueCorren: number;
  /**
   * Hace cuántos días lo tenemos nosotros, contando la pieza más vieja.
   *
   * `null` cuando no hay nada de nuestro lado. No es un plazo —nosotros no
   * tenemos límite— pero es lo que ordena el tablero: lo que más tiempo lleva
   * quieto de nuestro lado va arriba.
   */
  diasConNosotros: number | null;
  /** Si el cliente ve esta carpeta en su portal. */
  visible: boolean;
  /** Si el cliente la ve como lista o como calendario. */
  vista: "lista" | "calendario";
  /**
   * Las piezas de **esta** carpeta que siguen en juego, cada una con su reloj.
   *
   * **No incluye las de adentro**, y es a propósito: los números de arriba
   * suman todo para poder avisar, y esto es lo que hace falta para después no
   * mandar a nadie a revisar cinco archivos por culpa de uno. Con las dos
   * cosas, el renglón cerrado dice «acá hay un problema» y abierto dice «es
   * este».
   */
  piezasEnJuego: PiezaEnElTablero[];
  /**
   * Las carpetas que cuelgan de esta, armadas igual.
   *
   * El trabajo no siempre está en el primer escalón: «Banners / Septiembre»
   * es una carpeta de trabajo tanto como «Banners». Antes el tablero solo
   * miraba los archivos sueltos de cada carpeta, así que todo lo que estuviera
   * un nivel más abajo no existía para esta pantalla.
   */
  hijas: CarpetaEnElTablero[];
};

/**
 * Una pieza en el tablero: lo justo para decir si está atrasada y abrirla.
 *
 * Es menos de lo que sabe la ficha de una pieza, y eso es lo que la hace
 * servir acá: el tablero se mira para decidir **a cuál entrar**, no para
 * trabajarla.
 */
export type PiezaEnElTablero = {
  id: string;
  /** El nombre del archivo en Drive, que es el que hay que ir a buscar allá. */
  nombre: string;
  estado: Estado;
  /** La última vuelta, para la miniatura. */
  archivo: string;
  modificado?: string;
  /** Hace cuántos días la tenemos nosotros. `null` si está del otro lado. */
  diasConNosotros: number | null;
  vence: Date | null;
  vencida: boolean;
  porVencer: boolean;
};

/**
 * Lo que necesita el tablero.
 *
 * **Solo las carpetas.** Llevaba además los últimos treinta avisos, cuántos
 * quedaban sin ver y si el correo está configurado: nadie los usaba —la
 * campana pide sus avisos por su cuenta— y armarlos costaba una lectura
 * entera de la bandeja en la pantalla más pesada del día, dos veces por
 * visita.
 */
export type Tablero = {
  carpetas: CarpetaEnElTablero[];
  /**
   * **Drive no contestó todo, y puede faltar algo.** Un cliente o una carpeta
   * que Google no contesta no apaga el tablero —se pierde esa rama, no la
   * pantalla—, pero perderla callados mostraba menos trabajo del que hay como
   * si fuera todo. Con esto la pantalla lo dice en un renglón.
   */
  incompleto?: true;
};

/**
 * Lo que el tablero pregunta **de cada carpeta**, leído una sola vez arriba.
 *
 * El plazo, el responsable y los ajustes de cada carpeta, y el nombre de quien
 * la lleva, se pedían uno por uno adentro de cada rama: cuatro documentos por
 * carpeta, en cada nivel, en la pantalla más pesada del día. Son colecciones
 * chicas que se leen enteras una vez y se consultan abajo.
 *
 * **Solo lo de las carpetas y los clientes.** Lo de cada pieza —su plazo
 * propio— se sigue preguntando después de `estadosDe`, que es quien muda lo
 * guardado cuando una pieza cambia de nombre: leído acá arriba, el plazo de una
 * pieza recién mudada se vería perdido. Las carpetas no se mudan.
 */
type Lecturas = {
  plazos: Record<string, number>;
  responsables: Record<string, string | null>;
  ajustes: (id: string) => AjustesDeCarpeta;
  nombres: Map<string, string>;
  /** Se prende si alguna rama de Drive no contestó: ver `Tablero.incompleto`. */
  faltoAlgo: boolean;
  /** Cómo salen los recordatorios: ver `despuesDeResponder`. */
  recordar: (mandar: () => Promise<unknown>) => Promise<void>;
};

async function leerUnaVez(recordar: Lecturas["recordar"]): Promise<Lecturas> {
  const [plazos, responsables, ajustes, nombres] = await Promise.all([
    todosLosPlazos(),
    todosLosResponsables(),
    lectorDeAjustes(),
    nombresDelEquipo(),
  ]);
  return { plazos, responsables, ajustes, nombres, faltoAlgo: false, recordar };
}

/**
 * Los recordatorios del tablero, **después de dibujarlo**.
 *
 * Salían adentro del render: cada uno puede ser un correo, y la pantalla más
 * pesada del día esperaba al servidor de correo antes de mostrar nada. Con
 * `after` la respuesta sale y los avisos se mandan detrás. No se pierde
 * ninguno que importe: la tarea de cada mañana (`revisarPlazosDe`) recorre lo
 * mismo y esa sí los espera.
 *
 * Fuera de un pedido de Next —una prueba— `after` no se puede usar, y se
 * mandan ahí mismo, como antes. Lo que falle acá se anota y no rompe nada: la
 * pantalla ya salió, o está por salir.
 */
function despuesDeResponder(mandar: () => Promise<unknown>): Promise<void> {
  const sinRomper = () =>
    mandar().then(
      () => undefined,
      (error) => console.error("No pude mandar los recordatorios del tablero:", error)
    );
  try {
    after(sinRomper);
    return Promise.resolve();
  } catch {
    return sinRomper();
  }
}

/** Lo puesto a mano en ese nivel: `null` es «nadie», la ausencia es «hereda». */
const responsableEn = (l: Lecturas, id: string): string | null | undefined =>
  id in l.responsables ? l.responsables[id] : undefined;

export async function elTablero(): Promise<Tablero> {
  // Las tres a la vez: ninguna necesita a las otras.
  const [clientes, sinLeer, lecturas] = await Promise.all([
    misClientes(),
    sinLeerPorCliente("agencia"),
    leerUnaVez(despuesDeResponder),
  ]);

  // **Un cliente que Drive no contesta no apaga el tablero entero.** Con
  // `Promise.all`, un 500 de Google para una sola cuenta rechazaba todo y la
  // pantalla se iba a «no pude leer Drive» para las demás, que estaban bien.
  // Es la misma decisión que `lib/carpetas.ts` y `lib/acceso.ts` ya habían
  // tomado: un problema de una cuenta no invalida a las otras.
  const leidos = await Promise.allSettled(
    clientes.map((cliente) =>
      carpetasDelCliente(cliente, sinLeer[cliente.id] ?? 0, lecturas)
    )
  );
  const porCliente = leidos.map((r) => (r.status === "fulfilled" ? r.value : []));
  // Pero se dice: callado, el tablero mostraba una cuenta menos como si no
  // tuviera trabajo.
  if (leidos.some((r) => r.status === "rejected")) lecturas.faltoAlgo = true;

  return {
    // **Una carpeta vacía no va al tablero.** Estaba y no decía nada: ni
    // trabajo pendiente ni trabajo hecho, un renglón que hay que leer para
    // descubrir que no hay nada. Sigue estando en la ficha del cliente, que es
    // donde se la configura o se le sube algo.
    //
    // Vacía de verdad: sin piezas **y** sin carpetas adentro. Una que guarda
    // su trabajo un nivel más abajo también da cero piezas, y esconderla sería
    // esconder trabajo.
    // **Primero lo que más tiempo lleva de nuestro lado.** Un tablero ordenado
    // por como Drive devuelve las carpetas no dice nada; ordenado por cuánto
    // hace que algo está quieto, lo primero que se ve es lo que se está
    // atrasando. Lo que no está de nuestro lado va después, en su orden.
    //
    // **Y una que se vació entregando tampoco.** Llevar el archivo aprobado a
    // «Entregas finales» es el final del trabajo: la carpeta de trabajo queda
    // con las vueltas viejas o sin nada, y en ningún caso es algo que mirar.
    carpetas: porCliente
      .flat()
      .filter(
        (c) => c.piezas > 0 || c.sinEntregar > 0 || (c.hijas.length > 0 && c.entregadas === 0)
      )
      .sort((a, b) => (b.diasConNosotros ?? -1) - (a.diasConNosotros ?? -1)),
    ...(lecturas.faltoAlgo ? { incompleto: true as const } : {}),
  };
}

/** Las carpetas de un cliente en el tablero, con lo que cuelga de cada una. */
async function carpetasDelCliente(
  cliente: { id: string; nombre: string },
  sinLeer: number,
  lecturas: Lecturas
): Promise<CarpetaEnElTablero[]> {
  const carpetas = await subcarpetasDe(cliente.id);
  const diasDelCliente = lecturas.plazos[cliente.id];
  const deQuienEsElCliente = responsableEn(lecturas, cliente.id);

  // Y una carpeta rota no se lleva la rama entera del cliente: las subcarpetas
  // ya tenían su red más abajo, faltaba este escalón.
  const ramas = await Promise.allSettled(
    carpetas
      .filter((c) => !esCarpetaReservada(c.name))
      .map((carpeta) =>
        ramaDelTablero(
          { id: cliente.id, nombre: cliente.nombre },
          carpeta,
          { dias: diasDelCliente, responsable: deQuienEsElCliente },
          sinLeer,
          0,
          lecturas
        )
      )
  );

  if (ramas.some((r) => r.status === "rejected")) lecturas.faltoAlgo = true;
  return ramas.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

/**
 * Los recordatorios de plazo de un cliente, sin que nadie abra el tablero.
 *
 * **Es lo que corre la tarea de todas las mañanas.** Los recordatorios salían
 * solo al abrir el tablero: un fin de semana, o una semana en que nadie lo
 * abrió, el aviso de que algo venció llegaba cuando alguien volvía, que es
 * tarde. Recorre lo mismo que el tablero —la misma herencia de plazos, las
 * mismas subcarpetas— porque un recordatorio que se calculara de otra manera
 * diría una fecha distinta de la que se ve en pantalla. Cada aviso sigue
 * saliendo una sola vez: el tablero y la tarea comparten la anotación.
 *
 * No mira el alcance de nadie porque no hay nadie mirando: la llama la tarea
 * programada, y lo que produce son avisos, que ya se reparten según quién
 * lleva cada cosa.
 */
export async function revisarPlazosDe(cliente: { id: string; nombre: string }): Promise<void> {
  // Acá sí se esperan: la tarea existe para mandarlos, y terminar antes sería
  // cortarlos a la mitad.
  await carpetasDelCliente(cliente, 0, await leerUnaVez((mandar) => mandar().then(() => undefined)));
}

/**
 * Hasta dónde baja el tablero.
 *
 * El trabajo de verdad está a uno o dos escalones —«Banners / Septiembre»— y
 * más abajo empieza a ser el archivo del estudio. Un tope evita además que una
 * carpeta que alguien encadenó sin querer cueste veinte viajes a Drive.
 */
const HONDURA = 3;

/**
 * Una carpeta del tablero, con lo que cuelga de ella.
 *
 * **Los números de una carpeta incluyen lo que tiene adentro.** Es la
 * diferencia entre un tablero que avisa y uno al que hay que abrirle todo para
 * creerle: si una pieza de «Banners / Septiembre» lleva cinco días quieta,
 * «Banners» tiene que verse en rojo desde afuera, y el cliente también. Sin
 * esto, el único lugar donde el problema se veía era el último escalón, que es
 * justamente el que nadie abre.
 *
 * Lo que **no** se suma es `piezasEnJuego`: ahí va lo propio de esta carpeta y
 * nada más. Así el número de arriba avisa, y al abrir se ve exactamente cuál
 * está en rojo y cuál no —que es lo que evita salir a revisar cinco archivos
 * por culpa de uno—.
 */
async function ramaDelTablero(
  cliente: { id: string; nombre: string },
  carpeta: { id: string; name: string },
  heredado: { dias: number | undefined; responsable: string | null | undefined },
  sinLeer: number,
  hondura: number,
  lecturas: Lecturas
): Promise<CarpetaEnElTablero> {
  // Las piezas y las carpetas de adentro salen del mismo listado de Drive
  // (`subcarpetasDe` filtra el de `listarCarpeta`): pedidas a la vez, es un
  // solo viaje. Lo de la carpeta misma ya está leído, arriba.
  const [{ archivos, agrupadas, pendientes }, adentro] = await Promise.all([
    trabajosDeLaCarpeta(carpeta.id),
    subcarpetasDe(carpeta.id).catch(() => {
      // Sin las de adentro la carpeta igual se muestra, pero se avisa que
      // puede faltar algo.
      lecturas.faltoAlgo = true;
      return [];
    }),
  ]);
  const diasDeLaCarpeta = lecturas.plazos[carpeta.id];
  const deQuienEsLaCarpeta = responsableEn(lecturas, carpeta.id);
  const ajustes = lecturas.ajustes(carpeta.id);

  const dias = diasDeLaCarpeta ?? heredado.dias;
  const quien = responsableQueCorre(undefined, deQuienEsLaCarpeta, heredado.responsable);

  const conArchivos = conSusArchivos(carpeta.id, agrupadas);
  const identidades = conArchivos.map((p) => p.id);

  // Lo que cuelga de acá, con la herencia ya aplicada. Se pide antes de contar
  // nada porque los números de esta carpeta incluyen los de abajo.
  //
  // **Y a la vez que los estados de esta.** Son carpetas distintas: lo que
  // `estadosDe` muda acá no lo toca ninguna hija, y esperar a todo el árbol de
  // abajo para recién preguntar por esta era sumar las dos esperas.
  //
  // **`estadosDe` va antes que las otras dos preguntas de esta carpeta, y
  // solo.** Cuando una pieza cambia de nombre muda su ficha —y su plazo
  // propio— a la clave nueva, y lo hace en esta misma lectura. Leyendo en
  // paralelo, las otras dos preguntas veían la foto de antes de la mudanza: la
  // clave vieja contaba como una aprobada que se fue —la misma pieza, dos
  // veces— y el plazo propio se perdía hasta recargar.
  //
  // Los plazos propios de las piezas igual salen ya, y se vuelven a pedir
  // después de `estadosDe`: la segunda pregunta sale de lo recordado en el
  // pedido sin viajar, salvo que una mudanza lo haya olvidado al escribir (ver
  // `recordadaPorPedido`), y entonces trae lo de después.
  plazosDe(identidades).catch(() => undefined);
  const [hijas, estados] = await Promise.all([
    hondura >= HONDURA
      ? Promise.resolve([] as CarpetaEnElTablero[])
      : Promise.all(
          adentro
            .filter((c) => !esCarpetaReservada(c.name))
            .map((c) =>
              ramaDelTablero(
                cliente,
                c,
                { dias, responsable: quien },
                sinLeer,
                hondura + 1,
                lecturas
              )
            )
        ),
    estadosDe(carpeta.id, conArchivos),
  ]);
  const [propios, seFueron, puestosEnPiezas] = await Promise.all([
    plazosDe(identidades),
    // Aprobadas que ya no dejaron ni un archivo en la carpeta.
    aprobadasQueSeFueron(carpeta.id, [...identidades, ...archivos.map((a) => a.id)]),
    // Después de `estadosDe`, como el plazo propio: una pieza que cambió de
    // nombre muda también a quien la lleva.
    responsablesDe(identidades),
  ]);

  // **Lo que el cliente no ve no se le entrega ni se le reclama.** Una pieza
  // escondida o sin ninguna vuelta que sea imagen o PDF no está en su portal
  // (ver `esEntregable`): contarla como «sin entregar» dejaba la carpeta en
  // esa columna para siempre, y recordarle el plazo era insistirle por algo
  // que no tiene delante.
  const lasVe = new Set(
    identidades.filter((_, i) =>
      esEntregable(agrupadas[i], {
        has: (id: string) => !lecturas.ajustes(id).visible,
      })
    )
  );

  // **Lo que ya se entregó no está en el tablero.** Aprobada, la pieza espera
  // en «Aprobado» a que el equipo lleve el archivo a «Entregas finales». Cuando
  // lo lleva, la vuelta aprobada se va de la carpeta —quedan las viejas— y ahí
  // el trabajo terminó: no es de nadie, ni siquiera de la columna de aprobados.
  const yaEntregadas = new Set(
    conArchivos
      .filter(({ id }, i) =>
        // Pasada a «Entregas finales» con el botón: también está entregada,
        // aunque la vuelta siga figurando entre las de la carpeta.
        (estados[id].estado === "final" && estados[id].mudada) ||
        yaSeEntrego(
          estados[id].estado,
          estados[id].versionEntregada,
          // Las vueltas que quedan, no la más alta: `conArchivos` sale de
          // `agrupadas` en el mismo orden.
          agrupadas[i].versiones.map((v) => v.numero)
        )
      )
      .map(({ id }) => id)
  );

  const ahora = new Date();

  // Cada pieza de **esta** carpeta, con su reloj propio. Es lo que se ve al
  // abrir el renglón, y lo que deja señalar a la que está atrasada en vez de
  // mandar a mirar las cinco.
  const piezasEnJuego: PiezaEnElTablero[] = agrupadas.flatMap((pieza, i) => {
    const suya = identidades[i];
    const estado = estados[suya];
    if (!sigueEnJuego(estado.estado)) return [];

    const ultima = pieza.versiones[pieza.versiones.length - 1].archivo;
    const espera = diasConNosotros(estado.estado, estado.historia.at(-1)?.cuando, ahora);
    const vence = venceLaPieza(estado.entregadaEl, propios[suya], dias);
    const esperandoAlCliente = esperaAlCliente(estado);

    return [
      {
        id: suya,
        // El nombre de Drive: es el que hay que ir a buscar allá.
        nombre: ultima.name,
        estado: estado.estado,
        archivo: ultima.id,
        modificado: ultima.modifiedTime,
        diasConNosotros: espera,
        vence,
        vencida: Boolean(vence && vence < hoyALaMedianoche() && esperandoAlCliente),
        porVencer: Boolean(
          vence && vence >= hoyALaMedianoche() && vence <= enDias(2) && esperandoAlCliente
        ),
      },
    ];
  });

  // **Los recordatorios de plazo salen de acá.** El tablero es la única
  // pantalla que mira todas las piezas con su plazo, y se abre todos los días;
  // la tarea de cada mañana recorre este mismo camino (`revisarPlazosDe`) para
  // los días en que nadie lo abre. Cada uno sale una sola vez.
  //
  // **Y salen después de responder** (ver `despuesDeResponder`): todo lo que
  // usan ya está calculado acá, y un correo no tiene por qué demorar la
  // pantalla.
  await lecturas.recordar(() =>
    Promise.all(
      agrupadas.map((pieza, i) => {
        const suya = identidades[i];
        if (!lasVe.has(suya)) return null;
        const estado = estados[suya];
        const ultima = pieza.versiones[pieza.versiones.length - 1];
        return recordarSiHaceFalta(
          {
            piezaId: suya,
            // La vuelta que se le entregó, que es la que el cliente tiene
            // delante: el plazo corre sobre esa. Una V3 subida y todavía sin
            // entregar no es algo por lo que se le pueda insistir.
            detalle: enPalabrasLoRevisado([
              { nombre: pieza.titulo, version: estado.versionEntregada ?? ultima.numero },
            ]),
            entregadaEl: estado.entregadaEl,
            dias: plazoQueCorre(propios[suya], dias, undefined),
            vence: venceLaPieza(estado.entregadaEl, propios[suya], dias),
            // Sin el `!enviada` de más: `esperaAlCliente` ya lo mira donde
            // corresponde, y dos criterios para la misma pregunta en el mismo
            // archivo es como el tablero y los recordatorios se separan.
            esperandoAlCliente: esperaAlCliente(estado),
          },
          {
            clienteId: cliente.id,
            cliente: cliente.nombre,
            carpetaId: carpeta.id,
            carpeta: carpeta.name,
          }
        );
      })
    )
  );

  // Las entregadas no cuentan en nada de lo que sigue: ya no son trabajo.
  const piezas = Object.entries(estados)
    .filter(([id]) => !yaEntregadas.has(id))
    .map(([, p]) => p);
  const entregadas = yaEntregadas.size + seFueron + suma(hijas, (h) => h.entregadas);

  // Lo que espera al cliente: se la entregamos y todavía no decidió.
  const sinRevisar = piezas.filter(esperaAlCliente).length + suma(hijas, (h) => h.sinRevisar);

  // Lo que espera a la agencia: el cliente ya habló y falta hacerlo.
  // «extra_pedida» también es nuestra: el cliente pidió una revisión adicional
  // y está esperando que alguien la habilite.
  const enAgencia =
    piezas.filter(
      (p) =>
        p.estado === "en_curso" ||
        p.estado === "extra_pedida" ||
        (p.estado === "cambios_marcados" && p.enviada)
    ).length + suma(hijas, (h) => h.enAgencia);

  // Lo que está en Drive y todavía no se entregó. Es un subconjunto de lo
  // anterior —también es nuestro— pero se cuenta aparte porque lo que hay que
  // hacer con esto es apretar un botón, no diseñar.
  // **No alcanza con estar de nuestro lado.** Una pieza que el cliente devolvió
  // con cambios vuelve a `en_curso`, y ofrecerla para entregar ahí le manda el
  // mismo archivo que acaba de devolver. Falta la vuelta nueva.
  // **Una vuelta sin asignar cuenta como sin entregar.** Es trabajo hecho que
  // no le llegó al cliente, y lo que falta es de un clic: decir de qué trabajo
  // es y entregarla. Sin esto, subir la V2 dejaba la carpeta en «lo tenemos
  // nosotros» y nada decía que ya estaba lista.
  const sinEntregar =
    conArchivos.filter(
      ({ id, version }) =>
        lasVe.has(id) &&
        hayAlgoParaEntregar(estados[id].estado, version, estados[id].versionEntregada)
    ).length +
    pendientes.length +
    suma(hijas, (h) => h.sinEntregar);

  // Lo que ya no está en juego. Sigue existiendo —nada se borra— pero no es
  // trabajo pendiente de nadie.
  const terminadas =
    piezas.filter((p) => !sigueEnJuego(p.estado)).length +
    suma(hijas, (h) => h.terminadas);

  const cuantas = piezas.length + suma(hijas, (h) => h.piezas);

  // Una carpeta **vacía** no está aprobada: no hay nada que aprobar. Caía en
  // «Aprobado» porque no esperaba nada de nadie, y con ese título puesto se
  // leía como un trabajo terminado. Lo que le falta es que alguien suba algo,
  // así que es nuestra.
  //
  // **Salvo que se haya vaciado entregando.** Una carpeta cuyo único archivo
  // se llevaron a «Entregas finales» no está esperando nada nuestro: terminó.
  const vacia = cuantas === 0 && entregadas === 0;

  const cancha: Cancha =
    sinEntregar > 0
      ? "sin_entregar"
      : enAgencia > 0 || vacia
        ? "agencia"
        : sinRevisar > 0
          ? "cliente"
          : "listo";

  // Lo que más tiempo lleva de nuestro lado manda, esté donde esté: es lo que
  // hay que ver primero cuando algo se está quedando quieto.
  const esperas = [
    ...piezasEnJuego.map((p) => p.diasConNosotros),
    ...hijas.map((h) => h.diasConNosotros),
  ].filter((d): d is number => d !== null);

  // El vencimiento que manda es el más cercano, esté en esta carpeta o abajo.
  const fechas = [
    ...piezasEnJuego.map((p) => p.vence),
    ...hijas.map((h) => h.vence),
  ].filter((f): f is Date => f !== null);

  // El nombre de quien la lleva, del equipo ya leído arriba: era un documento
  // por carpeta.
  const asignadaA = quien ? (lecturas.nombres.get(quien) ?? null) : null;

  return {
    cancha,
    diasQueCorren: plazoQueCorre(undefined, diasDeLaCarpeta, heredado.dias),
    diasConNosotros: esperas.length > 0 ? Math.max(...esperas) : null,
    enAgencia,
    sinEntregar,
    clienteId: cliente.id,
    cliente: cliente.nombre,
    carpetaId: carpeta.id,
    carpeta: carpeta.name,
    asignadaA,
    responsableQueCorre: quien ?? null,
    // Solo los de piezas que siguen en juego: una aprobada no es trabajo de
    // nadie. `null` puesto en la pieza es «nadie» y no suma a nadie.
    responsablesDePiezas: [
      ...new Set(
        identidades
          .filter((id) => !yaEntregadas.has(id) && sigueEnJuego(estados[id].estado))
          .map((id) => puestosEnPiezas[id])
          .filter((p): p is string => typeof p === "string" && p !== quien)
      ),
    ],
    vence:
      fechas.length > 0 ? new Date(Math.min(...fechas.map((f) => f.getTime()))) : null,
    // Vencida solo cuenta si todavía falta que el cliente decida: una carpeta
    // terminada con fecha vieja no es un problema.
    vencida: piezasEnJuego.some((p) => p.vencida) || hijas.some((h) => h.vencida),
    porVencer: piezasEnJuego.some((p) => p.porVencer) || hijas.some((h) => h.porVencer),
    piezas: cuantas,
    enJuego: cuantas - terminadas,
    sinRevisar,
    terminadas,
    entregadas,
    extraPedida:
      piezas.filter((p) => p.estado === "extra_pedida").length +
      suma(hijas, (h) => h.extraPedida),
    muestras: piezasEnJuego.slice(0, 4).map((p) => ({
      archivo: p.archivo,
      nombre: p.nombre,
      modificado: p.modificado,
    })),
    sinLeer,
    visible: ajustes.visible,
    vista: ajustes.vista,
    piezasEnJuego,
    hijas,
  };
}

const suma = <T,>(xs: T[], de: (x: T) => number) => xs.reduce((n, x) => n + de(x), 0);

/**
 * Cuándo vence la revisión de una pieza.
 *
 * **El reloj arranca cuando se entrega, no cuando se sube.** Salía de la fecha
 * de modificación del archivo, con dos consecuencias: subías el jueves y
 * avisabas el lunes, y al cliente ya se le habían ido cuatro de sus tres días;
 * y volver a guardar el archivo en Drive corría el vencimiento solo.
 *
 * Una pieza sin entregar no vence: todavía no empezó a correr.
 */
function venceLaPieza(
  entregadaEl: string | undefined,
  propio: number | undefined,
  heredado: number | undefined
): Date | null {
  if (!entregadaEl) return null;
  return calcularVencimiento(
    new Date(entregadaEl),
    plazoQueCorre(propio, heredado, undefined)
  );
}

/**
 * Hoy a las 00:00.
 *
 * Se compara contra la medianoche y no contra el instante: una entrega que
 * vence «hoy» no está vencida a las nueve de la mañana.
 */
/** La medianoche de dentro de tantos días. */
function enDias(cuantos: number): Date {
  const d = hoyALaMedianoche();
  d.setUTCDate(d.getUTCDate() + cuantos);
  return d;
}

/** El comienzo de hoy en Buenos Aires, que no es donde está el servidor. */
function hoyALaMedianoche(): Date {
  return medianocheDeHoy();
}
