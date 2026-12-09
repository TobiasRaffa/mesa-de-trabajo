// Lo que el portal le muestra a un cliente, leído de Drive.
//
// La forma es la que la agencia ya usa y no una inventada por la aplicación:
//
//     Carpeta del cliente/          ← lo único que se comparte con el robot
//     ├── Logos/                       una carpeta de trabajo
//     │   ├── 9304.jpeg                un archivo, que acá es una pieza
//     │   └── 9304 V2.jpeg
//     └── Calendario septiembre/
//
// Crear una carpeta en Drive alcanza para que aparezca en el portal. No hay
// nada que cargar en ningún lado, que era el punto: el trabajo ya está hecho
// cuando se sube el archivo.
//
// Todavía no hay base de datos, así que de acá sale **la estructura**, no el
// estado. En qué anda cada pieza —aprobada, con cambios, en qué ronda— lo
// lleva el navegador hasta que exista dónde guardarlo de verdad.

import {
  esCarpetaDeEntregas,
  esCarpetaDeFacturas,
  lectorDeAjustes,
  type AjustesDeCarpeta,
  type Vista,
} from "@/lib/ajustes";
import { comoFirmaElEquipo } from "@/lib/equipo";
import { destrabarLasQueYaPueden, estadosDe, type EstadoDePieza } from "@/lib/piezas";
import { trabajosDeLaCarpeta } from "@/lib/trabajos";
import { conLosComentariosDelCliente } from "@/lib/comentariosDelCliente";
import { fechaDeDia, publicacionesDe } from "@/lib/publicaciones";
import { conSusArchivos, hastaLoEntregado } from "@/lib/versiones";
import { clientePorId } from "@/lib/clientes";
import { calcularVencimiento } from "@/lib/fechas";
import { plazosDe, plazoQueCorre, todosLosPlazos } from "@/lib/plazos";
import { datosDeCarpeta, subcarpetasDe } from "@/lib/google";
import { vueltasQueCorren } from "@/dominio/vueltas";
import { esMostrable } from "@/lib/entregable";

/** Una vuelta anterior de la misma pieza. */
export type VersionDePieza = {
  numero: number;
  driveFileId: string;
  modificado?: string;
  entregadaEl: Date;
  /** Para abrirla en Drive. Solo funciona para quien ya tenga acceso. */
  enlaceDrive?: string;
};

/**
 * Una pieza, **como la ve el cliente**.
 *
 * **Los campos se eligen uno por uno, y no es manía de orden.** Era
 * `EstadoDePieza & {...}`, y lo guardado se copiaba entero con un `...guardado`:
 * adentro venía `historia`, que lleva el **nombre propio** de quien del equipo
 * entregó, reabrió o habilitó cada cosa, y `detalle`, que guarda el motivo
 * crudo de un error de Drive. `Portal` es una pantalla del navegador, así que
 * todo lo que entra acá viaja en el HTML que se sirve por el link público,
 * dibujado o no —y esto no se dibujaba en ninguna parte—. La pantalla del
 * token ya se negaba a mostrarle esos textos al cliente por este mismo motivo.
 *
 * Elegidos a mano, agregarle un campo a lo guardado no lo publica solo. Hay una
 * prueba que lo verifica, porque esta es la clase de cosa que vuelve sola.
 */
export type PiezaDeCarpeta = {
  /** En qué anda: es lo que decide qué puede hacer el cliente con ella. */
  estado: EstadoDePieza["estado"];
  /** En qué vuelta va. */
  ronda: number;
  /** Rondas habilitadas por encima de las incluidas. */
  rondasExtra: number;
  /** Lo que pidió cambiar en esta vuelta. */
  cambios: EstadoDePieza["cambios"];
  /** Si ya mandó la revisión: lo escrito queda firme. */
  enviada: boolean;
  id: string;
  nombre: string;
  driveFileId: string;
  /**
   * Si es un PDF.
   *
   * La miniatura de un PDF es su primera página y nada más. Para verlo entero
   * hay que abrir el archivo de verdad, y el visor del propio navegador las
   * muestra todas: no hace falta que escribamos uno.
   */
  esPdf: boolean;
  modificado?: string;
  /** El archivo en Drive: el de la vuelta que se está mirando. */
  enlaceDrive?: string;
  versiones: VersionDePieza[];
  /** Cuándo sale publicada. Solo en carpetas que se miran como calendario. */
  publicaEl?: Date;
  /**
   * Cuándo vence la revisión, si se entregó. Es el mismo plazo que ve la
   * agencia: el cliente tiene que poder ver hasta cuándo se lo espera.
   */
  vence?: Date;
};

export type CarpetaDeTrabajo = {
  id: string;
  nombre: string;
  /**
   * Qué clase de carpeta es.
   *
   * `entregas` es «Entregas finales»: no es trabajo a revisar, es el cajón con
   * lo que el cliente ya aprobó. Se muestra para mirar y descargar, y sus
   * piezas llegan ya cerradas —no puede haber un botón de aprobar sobre algo
   * que se aprobó—.
   */
  clase: "trabajo" | "entregas";
  /** Para abrirla en Drive. Solo funciona para quien ya tenga acceso. */
  enlaceDrive?: string;
  vista: Vista;
  piezas: PiezaDeCarpeta[];
};

export type PortalDeCliente = {
  cliente: { id: string; nombre: string; enlaceDrive?: string };
  carpetas: CarpetaDeTrabajo[];
  rondasIncluidas: number;
  rondasExtra: number;
  /**
   * **Drive no contestó todo y puede faltar algo.** Una subcarpeta que no
   * contesta no tumba el portal —se pierde esa rama, no la pantalla—, pero
   * perderla callados le mostraba al cliente menos trabajo del que hay, como
   * si no existiera. Con esto la pantalla lo dice en un renglón.
   */
  incompleto?: true;
};

/**
 * Lo que se le promete al cliente por defecto mientras no exista el panel.
 *
 * Sale del dominio: es la misma cuenta con la que el servidor decide si un
 * pedido de cambios entra o no. Escrita acá otra vez, la pantalla podía
 * prometer una ronda que la acción iba a rechazar.
 */

// Qué se puede mostrar vive en `@/lib/entregable`, y `vueltaALaVista` —con lo
// que la acción de aprobar pregunta qué archivo tenía delante el cliente— usa
// la misma regla.

/**
 * Hasta dónde se baja buscando carpetas.
 *
 * Es un tope, no una expectativa. Drive deja armar atajos que hacen ciclos, y
 * sin un límite una estructura rara se convierte en una cadena infinita de
 * pedidos a Google. El mismo número que usa el permiso, para que lo que se
 * muestra y lo que se sirve no puedan opinar distinto.
 */
const HONDURA = 6;

/**
 * Lo que se pregunta **de cada carpeta y de cada archivo**, leído una sola vez.
 *
 * Los ajustes —qué está escondido, qué vista tiene— y los plazos puestos a
 * mano se pedían por carpeta, y algunos por cada hija de cada carpeta: el
 * portal de un cliente con diez carpetas eran decenas de lecturas enteras de
 * las mismas dos colecciones. Se leen una vez, arriba, y se preguntan acá.
 */
type Lecturas = {
  ajustes: (id: string) => AjustesDeCarpeta;
  plazos: Record<string, number>;
  /** Se prende si alguna rama de Drive no contestó: ver `incompleto`. */
  faltoAlgo: boolean;
};

/**
 * Lo que el cliente puede ver, sea carpeta o archivo: ni lo escondido ni
 * «Facturas». Es la regla de `soloLoVisible`, preguntada a lo ya leído.
 */
const visibles = <T extends { id: string; name?: string }>(cosas: T[], l: Lecturas): T[] =>
  cosas.filter((c) => l.ajustes(c.id).visible && !(c.name && esCarpetaDeFacturas(c.name)));

/**
 * Todas las carpetas visibles que cuelgan de una, a cualquier profundidad.
 *
 * **El cliente ve todo lo que la agencia dejó visible**, esté donde esté. Antes
 * se miraba un solo nivel: si había archivos en una subcarpeta, el cliente no
 * los veía y nadie se enteraba, porque desde gestión tampoco se veían.
 *
 * Lo que vuelve es una lista **llana**, con el camino en el nombre —«Calendario
 * septiembre / Semana 1»—, y no un árbol para ir abriendo. Es a propósito: el
 * cliente entra una vez cada varios días, desde el teléfono, a hacer una cosa.
 * Hacerlo navegar carpetas es ponerle entre él y el trabajo la parte de Drive
 * que el portal vino a sacar del medio. Con el camino en el nombre no se pierde
 * de dónde salió cada cosa, y no hay nada que aprender.
 *
 * Cada carpeta lleva además **los ids de las de arriba** y **el plazo que le
 * toca**. Los ids, porque el camino son nombres y Drive deja dos hermanas con
 * el mismo: comparando nombres, el link de una «Logos» mostraba lo de adentro
 * de la otra. El plazo, porque se hereda escalón por escalón como en el
 * tablero: mirando solo la carpeta y el cliente, el puesto en una carpeta del
 * medio no contaba y el cliente veía otro vencimiento que la agencia.
 */
async function carpetasVisiblesBajo(
  raiz: string,
  camino: string[],
  hondura: number,
  ancestros: string[],
  diasHeredados: number | undefined,
  lecturas: Lecturas
): Promise<
  Array<{
    id: string;
    name: string;
    webViewLink?: string;
    camino: string[];
    ancestros: string[];
    dias: number | undefined;
  }>
> {
  if (hondura >= HONDURA) return [];

  const hijas = visibles(await subcarpetasDe(raiz), lecturas);

  const salida = await Promise.all(
    hijas.map(async (hija) => {
      const suCamino = [...camino, hija.name];
      const dias = lecturas.plazos[hija.id] ?? diasHeredados;
      const nietas = await carpetasVisiblesBajo(
        hija.id,
        suCamino,
        hondura + 1,
        [...ancestros, hija.id],
        dias,
        lecturas
      ).catch(() => {
        // Una subcarpeta que Drive no contesta no puede tumbar la pantalla
        // entera: se pierde esa rama, no el portal. **Pero se anota**, para
        // que la pantalla diga que puede faltar algo.
        lecturas.faltoAlgo = true;
        return [];
      });
      return [{ ...hija, camino: suCamino, ancestros, dias }, ...nietas];
    })
  );

  return salida.flat();
}

/**
 * Lo que ve un cliente, leído de su carpeta.
 *
 * Recibe **de qué cliente se trata** y no lo saca de la configuración: hay
 * varios, y quién es sale del link con el que entró.
 */
export async function portalDelCliente(
  raiz: string,
  /** Si viene, se muestra esa carpeta y lo que cuelgue de ella: es su link. */
  soloEsta?: string
): Promise<PortalDeCliente> {
  // **Lo que no depende de nada sale junto.** La carpeta del cliente, su
  // ficha, los ajustes y los plazos se pedían uno detrás del otro, y los dos
  // últimos además una vez por carpeta más abajo.
  const [cliente, laFicha, ajustes, plazos] = await Promise.all([
    datosDeCarpeta(raiz),
    clientePorId(raiz),
    lectorDeAjustes(),
    todosLosPlazos(),
  ]);
  const lecturas: Lecturas = { ajustes, plazos, faltoAlgo: false };

  // Cómo firma el equipo en Drive, para no copiarle al cliente lo que escribió
  // el equipo. Se lee una vez, la primera que haga falta, y no una por carpeta.
  let firmas: Promise<string[]> | null = null;
  const lasFirmas = () => (firmas ??= comoFirmaElEquipo());

  /**
   * Si a este cliente se le muestran los links a Drive.
   *
   * **Apagado, los links no se mandan al navegador.** No alcanza con no
   * dibujarlos: un link que lleva a una pantalla de Google pidiendo un permiso
   * que el cliente no tiene es peor que no tener botón, y lo que no se manda
   * no se puede dibujar por accidente.
   *
   * El portal existe justamente para que no haga falta Drive: ver y descargar
   * pasan por nuestro servidor. Esto es para los clientes a los que la agencia
   * además les compartió la carpeta, que es algo que pasa afuera de acá.
   */
  const conDrive = laFicha?.verEnDrive ?? false;
  const siDrive = (url?: string) => (conDrive ? url : undefined);

  const diasDelCliente = plazos[raiz];
  const todas = await carpetasVisiblesBajo(raiz, [], 0, [], diasDelCliente, lecturas);

  // El link de una carpeta muestra esa y lo que tenga adentro, no el resto.
  // Por id y no por nombre: ver `carpetasVisiblesBajo`.
  const elegidas = soloEsta
    ? todas.filter((c) => c.id === soloEsta || c.ancestros.includes(soloEsta))
    : todas;

  // La carpeta del cliente también puede tener archivos sueltos. Antes no se
  // miraban, así que un archivo dejado ahí no lo veía nadie.
  const conLaRaiz = [
    {
      id: raiz,
      name: cliente.name,
      webViewLink: cliente.webViewLink,
      camino: [] as string[],
      ancestros: [] as string[],
      dias: diasDelCliente,
    },
    ...elegidas,
  ];
  const aMirar = soloEsta ? elegidas : conLaRaiz;

  // Se leen en paralelo: esperar una por una haría que la pantalla tarde la
  // suma de todas.
  const carpetas = await Promise.all(
    aMirar.map(async (carpeta): Promise<CarpetaDeTrabajo> => {
      const { vista } = ajustes(carpeta.id);

      // Incluye las que ya se mudaron a «Entregas finales» —con el botón de la
      // ventana del trabajo, o al aprobar en las piezas viejas—: pasarla a
      // finales no puede costarle al cliente perder de vista lo que aprobó.
      const { archivos: todos, agrupadas } = await trabajosDeLaCarpeta(carpeta.id);

      // «9304.jpeg» y «9304 V2.jpeg» son una sola pieza en dos vueltas, no
      // dos piezas. La regla vive en `versiones.ts` y está probada aparte.
      //
      // **Se agrupa todo, y recién después se decide qué se muestra.** Se
      // agrupaba después de sacar lo escondido y lo que no es imagen ni PDF, y
      // como la identidad sale de la vuelta más baja, con un «logo.ai» de V1 la
      // pieza se llamaba distinto acá que en gestión: el cliente no podía
      // aprobarla, no veía su fecha, y `estadosDe` —que escribe— mudaba la
      // ficha de un nombre al otro en cada visita, o la reiniciaba si todas
      // las vueltas que conocía estaban escondidas.

      // Todo lo anotado sobre el trabajo va por la identidad de la pieza, no
      // por el archivo: subir una vuelta nueva no puede hacer desaparecer los
      // cambios que el cliente pidió ni la fecha en que sale publicada.
      const conArchivos = conSusArchivos(carpeta.id, agrupadas);
      const identidades = conArchivos.map((p) => p.id);
      const entregas = esCarpetaDeEntregas(carpeta.name);

      // **`estadosDe` va antes, y recién después se piden las otras dos.** Es
      // quien muda la fecha y el plazo propios cuando una pieza cambia de
      // identidad —porque se borró su primera vuelta, por ejemplo—. Leídas a
      // la vez, las dos veían la foto de antes de la mudanza: el portal le
      // mostraba al cliente el vencimiento heredado de la carpeta mientras
      // gestión mostraba el propio, y la fecha de publicación podía salir
      // vacía, con la pieza desapareciendo del calendario por una carga.
      //
      // El árbol y el tablero ya habían tomado esta decisión y la dejaron
      // escrita; el portal había quedado con la versión vieja de la regla.
      //
      // Salen igual ya mismo para que viajen mientras `estadosDe` trabaja: lo
      // recordado por pedido las devuelve sin un segundo viaje, salvo que la
      // mudanza lo haya olvidado, que es justo cuando hay que volver a pedir.
      for (const adelantada of [publicacionesDe(identidades), plazosDe(identidades)]) {
        adelantada.catch(() => undefined);
      }
      const leidos = await estadosDe(carpeta.id, conArchivos);

      // Lo que esperaba una revisión adicional y, con las vueltas de ahora, ya
      // tiene una incluida, se destraba antes de mostrarlo. Es lo que cubre a
      // las que quedaron así cuando cambió el valor de siempre.
      //
      // **Solo con lo que esta carpeta ya leyó, y sin escribir si no cambia
      // nada.** Antes se recorrían las trabadas de todas las cuentas en cada
      // visita, antes de mostrar nada: ver `destrabarLasQueYaPueden`.
      const deLaBase =
        laFicha && !entregas
          ? await destrabarLasQueYaPueden(
              carpeta.id,
              leidos,
              vueltasQueCorren(laFicha.vueltasIncluidas),
              "La aplicación"
            )
          : leidos;
      const [dias, propios] = await Promise.all([
        publicacionesDe(identidades),
        plazosDe(identidades),
      ]);
      // Un archivo se puede apagar solo, sin apagar su carpeta. Se filtra
      // abajo y además no se sirve: la pantalla no es el permiso, pero
      // tampoco puede ofrecer algo que después va a dar «no encontrado».
      const escondidos = new Set(
        todos.filter((a) => !ajustes(a.id).visible).map((a) => a.id)
      );

      // **Lo que el cliente escribió encima del archivo, en Drive, es un
      // pedido suyo igual.** Entra a su lista de cambios con la hoja adelante,
      // y lo espera ahí hasta que toque «Enviar revisión»: un comentario
      // suelto no es una devolución. Lo escribe la misma función que usa la
      // pantalla de gestión, para que los dos vean lo mismo.
      const { estados: guardados } = await conLosComentariosDelCliente(
        agrupadas.map((pieza, i) => ({
          id: identidades[i],
          // Todas las versiones, no solo la última: lo que el cliente escribió
          // encima de la V1 no puede desaparecer porque se subió la V2.
          archivos: pieza.versiones.map((v) => ({ id: v.archivo.id, version: v.numero })),
        })),
        deLaBase,
        lasFirmas,
        // Las vueltas que se acordaron con este cliente: copiar un comentario
        // puede gastar una.
        vueltasQueCorren(laFicha?.vueltasIncluidas),
        // El portal no muestra lo «sin copiar»: alcanza con preguntar por lo
        // que todavía puede volverse un pedido, y no por todo el historial.
        { soloLoQuePuedeDevolver: true }
      );

      // En «Entregas finales» todo está aprobado por definición: llegó ahí
      // porque el cliente lo aprobó. Lo anotado de cada pieza vive bajo su
      // carpeta de origen, así que preguntar acá devolvería piezas «sin tocar»
      // —con botón de aprobar incluido— sobre trabajo ya cerrado.
      const estados = entregas
        ? Object.fromEntries(
            Object.entries(guardados).map(([id, p]) => [
              id,
              { ...p, estado: "final" as const, mudada: true },
            ])
          )
        : guardados;

      // **Lo que el cliente ve de una carpeta de trabajo.** Dos filtros, y los
      // dos son decisiones tomadas:
      //
      //   - `en_curso` no se muestra: todavía no se entregó. Antes un archivo
      //     se veía en el instante en que tocaba Drive, así que el JPG a medio
      //     hacer y la prueba de color le llegaban al cliente sin que nadie lo
      //     decidiera.
      //   - Lo ya mudado a «Entregas finales» tampoco: está en el cajón de lo
      //     terminado, y repetirlo acá dejaba la misma pieza dos veces en la
      //     pantalla. La carpeta de trabajo muestra lo que falta.
      //
      // En «Entregas finales» no se filtra nada: lo que está ahí, está.
      //   - **Pero lo que ya se entregó alguna vez sí se muestra**, aunque
      //     haya vuelto a `en_curso`. Una pieza que el cliente devolvió con
      //     cambios queda ahí mientras el equipo la rehace, y con el filtro
      //     puesto desaparecía del portal al recargar: el cliente mandaba ocho
      //     pedidos de cambio y la pantalla se le vaciaba, sin una palabra. El
      //     grupo «Con el equipo» existe exactamente para eso, con su texto ya
      //     escrito: «Ya las tiene la agencia. No hay nada que hacer de tu
      //     lado.»
      const seMuestra = (p: EstadoDePieza) =>
        entregas ||
        ((p.estado !== "en_curso" || p.entregadaEl !== undefined) && !p.mudada);

      // Y lo que se puede mirar: solo imágenes y PDF. Se filtra por vuelta, con
      // la pieza ya armada; una que no tiene ninguna que se pueda mirar no se
      // muestra.
      //
      // **Si alguna vuelta está escondida, la pieza entera queda afuera**, que
      // es como la ve gestión. Esconder apaga los archivos que hay en ese
      // momento, así que la V2 subida después quedaba visible, y el portal la
      // mostraba sola —con su fecha— mientras gestión decía que estaba oculta.
      const aLaVista = agrupadas
        .map((pieza, i) => ({
          pieza,
          suya: identidades[i],
          visibles: pieza.versiones.filter((v) => esMostrable(v.archivo.mimeType)),
        }))
        .filter(
          ({ pieza, suya, visibles }) =>
            visibles.length > 0 &&
            !pieza.versiones.some((v) => escondidos.has(v.archivo.id)) &&
            seMuestra(estados[suya])
        );

      return {
        id: carpeta.id,
        clase: entregas ? ("entregas" as const) : ("trabajo" as const),
        // El camino completo, para no tener dos «Semana 1» idénticas en la
        // lista y no saber de cuál mes es cada una.
        nombre: carpeta.camino.length > 0 ? carpeta.camino.join(" / ") : carpeta.name,
        enlaceDrive: siDrive(carpeta.webViewLink),
        vista,
        piezas: aLaVista.map(({ pieza, suya, visibles }) => {
          const guardado = estados[suya];

          // **El cliente ve hasta la vuelta que se le entregó, no la última que
          // hay en Drive.** Entregar es el acto que decide qué ve el cliente, y
          // esto lo salteaba: si el equipo subía la V3 mientras el cliente
          // revisaba la V2, el portal le mostraba la V3 —a medio hacer, sin que
          // nadie la entregara— como si fuera la pieza, y era la que aprobaba.
          // La vuelta nueva aparece cuando alguien la entrega. En «Entregas
          // finales» no hay nada que filtrar: lo que está ahí, está.
          const entregadas = entregas
            ? visibles
            : hastaLoEntregado(visibles, {
                version: guardado.versionEntregada,
                archivo: guardado.archivoEntregado,
              });
          // Si la vuelta entregada ya no está en Drive y todo lo que queda es
          // más nuevo —un caso raro—, se muestra lo que hay antes que dejar la
          // pieza sin archivo. Lo que se puede mirar, siempre.
          const aMostrar = entregadas.length > 0 ? entregadas : visibles;

          const versiones = aMostrar.map((v) => ({
            // **El número que dice el archivo.** Se renumeraban de corrido
            // para que el cliente no viera huecos, y el precio era peor que el
            // hueco: veía «V4» sobre un archivo llamado «V5_stickers.jpeg», y
            // al hablar con la agencia cada uno nombraba otra cosa. Si el
            // equipo saltea un número, el salto se ve —está en Drive— y lo
            // arregla quien nombra los archivos.
            numero: v.numero,
            driveFileId: v.archivo.id,
            modificado: v.archivo.modifiedTime,
            enlaceDrive: siDrive(v.archivo.webViewLink),
            // La vuelta entregada lleva **la fecha de la entrega**, que es la
            // misma con la que corre el plazo y la del mensaje que recibió el
            // cliente. Para las anteriores, cuándo se subió el archivo a
            // Drive: **no cuándo se tocó por última vez**. Con esa, una V4
            // retocada después figuraba entregada más tarde que la V6.
            entregadaEl:
              v.numero === guardado.versionEntregada && guardado.entregadaEl
                ? new Date(guardado.entregadaEl)
                : new Date(v.archivo.createdTime ?? v.archivo.modifiedTime ?? Date.now()),
          }));
          const ultima = versiones[versiones.length - 1];

          return {
            estado: guardado.estado,
            rondasExtra: guardado.rondasExtra,
            enviada: guardado.enviada,
            // **Una pieza aprobada no tiene cambios a medio escribir.** Aprobar
            // los borra, pero hay piezas guardadas de antes de que lo hiciera,
            // y el portal mostraba «Aprobada, sale tal cual» con una lista de
            // pedidos abajo. Lo mandado sí queda: ya es historia.
            cambios:
              guardado.estado === "final" && !guardado.enviada ? [] : guardado.cambios,
            id: suya,
            esPdf:
              aMostrar[aMostrar.length - 1].archivo.mimeType ===
              "application/pdf",
            nombre: pieza.titulo,
            driveFileId: ultima.driveFileId,
            modificado: ultima.modificado,
            enlaceDrive: ultima.enlaceDrive,
            // La fecha va con la vuelta que se está mirando: si se subió una
            // V2, es esa la que sale publicada.
            publicaEl: dias[suya] ? fechaDeDia(dias[suya]) : undefined,
            vence: guardado.entregadaEl
              ? calcularVencimiento(
                  new Date(guardado.entregadaEl),
                  // `carpeta.dias` ya trae lo heredado por el camino, hasta
                  // el del cliente.
                  plazoQueCorre(propios[suya], carpeta.dias, undefined)
                )
              : undefined,
            // **La ronda es la que dice el dominio, y nada más.**
            //
            // Era la mayor entre esa y la cantidad de archivos que hay en
            // Drive, con la idea de que subir una V2 ya es estar en la ronda
            // uno. El efecto real era otro: **los archivos le gastaban las
            // revisiones al cliente**. Una pieza recién entregada, con cuatro
            // archivos de historia atrás, le llegaba sin ninguna vuelta
            // incluida y sin el botón de pedir cambios.
            //
            // Una revisión la gasta el cliente cuando pide cambios; subir una
            // versión es trabajo nuestro. Y para *mostrar* en qué versión va,
            // el camino ya usa los números de los archivos, que es de donde
            // tiene que salir.
            ronda: guardado.ronda,
            versiones,
          };
        }),
      };
    })
  );

  // **Con el link de una carpeta, «Ver en Drive» lleva a esa carpeta.** Llevaba
  // siempre a la del cliente entero: quien había recibido «solo esta carpeta»
  // tocaba el botón de arriba y, si tenía permiso en Drive, recorría todos los
  // trabajos del cliente —justo lo que ese link promete no mostrar—; y si no lo
  // tenía, aterrizaba en el «pedí acceso» de Google, que es peor que no tener
  // botón.
  const enlaceDeArriba = soloEsta
    ? todas.find((c) => c.id === soloEsta)?.webViewLink
    : cliente.webViewLink;

  return {
    cliente: { id: raiz, nombre: cliente.name, enlaceDrive: siDrive(enlaceDeArriba) },
    // Una carpeta vacía no se muestra: no hay nada que revisar adentro.
    //
    // «Entregas finales» va al final de la lista, siempre. Es lo terminado, y
    // arriba tiene que estar lo que espera una decisión: si se ordenara por
    // nombre quedaría primera, delante del trabajo que hay que mirar.
    carpetas: carpetas
      .filter((c) => c.piezas.length > 0)
      .sort((a, b) => Number(a.clase === "entregas") - Number(b.clase === "entregas")),
    rondasIncluidas: vueltasQueCorren(laFicha?.vueltasIncluidas),
    rondasExtra: 0,
    ...(lecturas.faltoAlgo ? { incompleto: true as const } : {}),
  };
}
