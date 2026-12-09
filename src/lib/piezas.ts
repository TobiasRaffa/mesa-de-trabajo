// En qué anda cada pieza, del lado del servidor.
//
// Hasta ahora esto vivía en el navegador del cliente, y eso tenía un techo:
// **si la aprobación no llega al servidor, nada puede reaccionar a ella**. No
// se puede mover el archivo a «Entregas finales», no se le puede avisar a la
// agencia, y la pantalla de gestión no puede decir qué pasó. Todo lo que sigue
// necesitaba que esto se mudara.
//
// De paso resuelve otra cosa: el cliente que revisa desde el teléfono y sigue
// desde la computadora encontraba dos borradores distintos. Ahora hay uno.
//
// Guarda también **la historia**: quién hizo qué y cuándo. Es lo que contesta
// la discusión de «esto ya lo habíamos aprobado» sin que nadie tenga que
// acordarse.

import { randomUUID } from "node:crypto";
import { coleccion } from "@/lib/almacen";
import { aplicar, type Estado } from "@/dominio/pieza";
import { archivosDe, esQueNoEsta, metadatosArchivo, type ArchivoDrive } from "@/lib/google";
import { mudarPublicacion } from "@/lib/publicaciones";
import { mudarPlazo } from "@/lib/plazos";
import { mudarRecordatorios } from "@/lib/marcasDeRecordatorios";
import { mudarResponsable } from "@/lib/responsables";
import { porPedido } from "@/lib/porPedido";
// Los hitos y cómo se leen viven en el dominio: los necesita una pantalla, y
// este módulo lee y escribe archivos. Se reexportan para no obligar a nadie a
// cambiar de puerta.
export { EN_PALABRAS, type Hito } from "@/dominio/historia";
import type { Hito } from "@/dominio/historia";

export type Cambio = { id: string; texto: string };


export type EntradaDeHistoria = {
  id: string;
  que: Hito;
  /** «Cliente», «El equipo». Cuando existan los usuarios, sale de la sesión. */
  quien: string;
  cuando: string;
  detalle?: string;
};

export type EstadoDePieza = {
  /** La carpeta de trabajo de la que salió. Se recuerda porque el archivo
   *  puede mudarse a «Entregas finales» y hay que saber dónde mostrarlo. */
  carpetaId: string;
  estado: Estado;
  ronda: number;
  rondasExtra: number;
  cambios: Cambio[];
  /**
   * Los comentarios de Drive que ya se copiaron a `cambios`.
   *
   * **No se vacía nunca, ni cuando se vacía `cambios`.** Esa lista se limpia
   * al entregar la vuelta siguiente —es lo correcto, la revisión nueva empieza
   * en blanco— pero el comentario sigue estando en Drive, así que sin esta
   * memoria volvería a copiarse en la lectura siguiente, y el cliente vería
   * resucitar un pedido que ya le contestamos.
   */
  comentariosCopiados?: string[];
  /** La revisión de esta vuelta ya se mandó: lo escrito queda firme. */
  enviada: boolean;
  /** Se movió a «Entregas finales» y ya no está en la carpeta de trabajo. */
  mudada: boolean;
  /**
   * Cuándo se entregó, si se entregó.
   *
   * **Acá arranca el plazo**, y no cuando el archivo se subió a Drive. Antes
   * el reloj salía de la fecha de modificación del archivo, con dos
   * consecuencias: subías el jueves y avisabas el lunes, y al cliente ya se le
   * habían ido cuatro de sus tres días; y volver a guardar el archivo en Drive
   * por cualquier motivo corría el vencimiento solo, sin que nadie lo decidiera.
   */
  entregadaEl?: string;
  /**
   * Qué número de vuelta se le entregó al cliente.
   *
   * **Es lo único que contesta «¿hay algo nuevo para entregar?».** Se deducía
   * de la ronda, y eso vale solo mientras las versiones vayan una por ronda:
   * con una versión de más, el tablero ofrecía entregarle al cliente el mismo
   * archivo que acababa de devolver.
   */
  versionEntregada?: number;
  /**
   * El archivo de Drive que se le entregó, con su identificador.
   *
   * **El número de vuelta sale del nombre, y el nombre lo cambia cualquiera.**
   * Con solo `versionEntregada`, un segundo archivo que dijera ser la misma
   * vuelta —«9304.jpeg» y «9304 V1.jpeg», o una V2 vuelta a subir— podía
   * reemplazar en el portal al que se entregó, sin que nadie lo entregara. El
   * identificador de Drive no cambia al renombrar: es lo que se le mandó.
   * Las piezas entregadas antes de que existiera no lo tienen, y para esas
   * sigue valiendo el número.
   */
  archivoEntregado?: string;
  /**
   * El archivo de Drive que se mudó a «Entregas finales», si se mudó.
   *
   * Hace falta porque el identificador de la pieza ya no es el de un archivo:
   * sin esto no habría con qué ir a buscarlo para que siga apareciendo en su
   * carpeta de origen.
   */
  archivoMudado?: string;
  /**
   * Los archivos de Drive que eran esta pieza la última vez que se la miró.
   *
   * **Es lo que distingue una vuelta nueva de un archivo nuevo.** La pieza se
   * llama por su nombre —«stickers»—, porque subir la V2 no puede borrar lo
   * anotado sobre la V1. Pero entonces borrar el archivo y subir otro con el
   * mismo nombre heredaba una vida ajena: el archivo nuevo nacía aprobado, con
   * las rondas gastadas y los cambios de otro. Dentro de un año, peor.
   *
   * La diferencia está acá. Subir la V2 **agrega** un archivo y deja la V1 en
   * su lugar: algo de lo conocido sigue estando, es la misma pieza. Borrar y
   * volver a subir no deja nada: ninguno de los archivos conocidos existe, y
   * eso ya no es la misma pieza aunque se llame igual.
   *
   * Vacío en las piezas guardadas antes de que esto existiera. La primera vez
   * que se las mira se anota lo que hay y no se decide nada: no se puede
   * inventar un pasado que nadie guardó.
   */
  archivos?: string[];
  historia: EntradaDeHistoria[];
};

/**
 * Todo lo guardado de todas las piezas, **una sola vez por pedido**.
 *
 * Las tres preguntas que se hacen sobre una carpeta —en qué anda cada pieza,
 * qué se mudó a «Entregas finales» y cuántas aprobadas ya no están— se
 * contestan recorriendo la colección entera, y se hacen **por cada carpeta del
 * árbol**. Un tablero con cuarenta carpetas eran unas ochenta descargas de la
 * misma tabla en un solo render: en la computadora, ochenta lecturas del mismo
 * archivo; en internet, ochenta viajes.
 *
 * `porPedido` lo recuerda mientras dure el pedido —el render, o la acción o la
 * ruta envuelta en `enUnPedido`— y lo olvida después, así que nada queda viejo
 * entre una pantalla y la siguiente. Lo que esto mismo
 * escribe se le anota encima, abajo, para que el recuerdo no quede atrasado
 * respecto de lo que acaba de guardar.
 */
const cajaDePiezas = () =>
  porPedido("piezas:caja", () => ({
    // La **promesa**, no el resultado: dos lecturas que salen a la vez tienen
    // que colgarse del mismo viaje, no hacer dos.
    pedido: null as Promise<Record<string, EstadoDePieza>> | null,
    /** El índice de lo de arriba. Se tira en cada escritura: ver `alDiaElRecuerdo`. */
    indice: null as Promise<IndiceDePiezas> | null,
    /** Lo que ya contestó `estadosDe`, por carpeta y piezas. Ver `estadosDe`. */
    estados: new Map<string, Promise<Record<string, EstadoDePieza>>>(),
  }));

function todasLasPiezas(): Promise<Record<string, EstadoDePieza>> {
  const caja = cajaDePiezas();
  // Una lectura que falló no se queda recordada: en una acción el pedido dura
  // varios pasos, y el siguiente tiene que poder volver a intentar.
  caja.pedido ??= almacen.todo().catch((e) => {
    caja.pedido = null;
    throw e;
  });
  return caja.pedido;
}

/** Una ficha con su lugar en la colección: el orden decide empates (ver `laFicha`). */
type Entrada = { id: string; pieza: EstadoDePieza; lugar: number };

/**
 * Las piezas ordenadas por las preguntas que se les hacen.
 *
 * **Leer la colección una vez por pedido no alcanzaba: después se la recorría
 * entera por cada carpeta.** Las huérfanas, las mudadas, las anotadas, las
 * aprobadas que se fueron y las que vienen de otra carpeta eran cinco vueltas
 * por toda la colección —una normalizando cada pieza ajena— por cada carpeta
 * del árbol. Con doscientas carpetas y cinco mil piezas, un render se iba en
 * segundos de CPU contando lo mismo. Con esto se recorre una sola vez y cada
 * carpeta pregunta por lo suyo.
 *
 * Se arma con los **campos crudos**, sin `normalizar`, y por eso cada campo
 * replica exactamente lo que miraba la vuelta de antes: `carpetaId`, `mudada`
 * y `estado` se comparaban crudos; el estado y los archivos de las candidatas
 * de otra carpeta se miraban normalizados, y normalizar ahí es quedarse con
 * los textos de `archivos` y no tomar por cerrado un estado que no existe.
 */
type IndiceDePiezas = {
  /** Por el prefijo de la clave, `carpeta::nombre`: lo que es de la carpeta por nombre. */
  porPrefijo: Map<string, Entrada[]>;
  /** Por el `carpetaId` guardado adentro de la ficha. */
  porCarpeta: Map<string, Entrada[]>;
  /** Por cada archivo de Drive anotado, solo las que no están cerradas. */
  abiertasPorArchivo: Map<string, Entrada[]>;
  /** Las que esperan una revisión adicional. */
  extraPedidas: Entrada[];
};

function agregar(mapa: Map<string, Entrada[]>, clave: string, entrada: Entrada) {
  const lista = mapa.get(clave);
  if (lista) lista.push(entrada);
  else mapa.set(clave, [entrada]);
}

function indexar(todo: Record<string, EstadoDePieza>): IndiceDePiezas {
  const indice: IndiceDePiezas = {
    porPrefijo: new Map(),
    porCarpeta: new Map(),
    abiertasPorArchivo: new Map(),
    extraPedidas: [],
  };
  let lugar = 0;
  for (const [id, pieza] of Object.entries(todo)) {
    const entrada: Entrada = { id, pieza, lugar: lugar++ };
    // Las piezas viejas se guardaban con el id del archivo, sin `::`: no son
    // de ninguna carpeta por nombre, igual que antes con `startsWith`.
    const corte = id.indexOf("::");
    if (corte >= 0) agregar(indice.porPrefijo, id.slice(0, corte), entrada);
    agregar(indice.porCarpeta, pieza.carpetaId, entrada);

    const crudo = pieza as unknown as Record<string, unknown>;
    if (crudo.estado === "extra_pedida") indice.extraPedidas.push(entrada);
    if (crudo.estado !== "final" && crudo.estado !== "cancelada" && Array.isArray(crudo.archivos)) {
      // Un archivo repetido en la misma ficha la anotaría dos veces.
      for (const a of new Set(crudo.archivos)) {
        if (typeof a === "string") agregar(indice.abiertasPorArchivo, a, entrada);
      }
    }
  }
  return indice;
}

/**
 * El índice de las piezas, armado **una vez por pedido** y vuelto a armar
 * solo después de una escritura.
 */
function indiceDePiezas(): Promise<IndiceDePiezas> {
  const caja = cajaDePiezas();
  const armado = (caja.indice ??= todasLasPiezas().then(indexar));
  armado.catch(() => {
    if (caja.indice === armado) caja.indice = null;
  });
  return armado;
}

/**
 * **Lo que se escribe se le anota al recuerdo**, y por eso.
 *
 * El recuerdo de arriba es una optimización, y una optimización que contesta
 * distinto que la base es un error con otro nombre: una acción que guarda una
 * pieza y después lee la carpeta vería la foto de **antes** de su propia
 * escritura.
 *
 * **Las piezas se escriben solo con `almacen.cambiar` y una guarda**, nunca a
 * ciegas: `escribirSiSigueComoSeLeyo`, `mudarSiSigueComoSeLeyo` y
 * `cambiarPieza`. Había un `escribir` con `guardarVarios` para las mudanzas de
 * nombre, y era justo el que podía deshacer una aprobación que llegaba en el
 * medio. Hay un guardián en `cimientos.test.ts` que verifica que nadie vuelva a
 * escribir a ciegas.
 *
 * Se le anota encima al recuerdo en vez de tirarlo: acá ya sabemos exactamente
 * qué cambió, y tirarlo obligaría a volver a leer la colección entera en la
 * carpeta siguiente del mismo render, que es justo lo que esto vino a evitar.
 * Si nadie leyó todavía, no hay nada que poner al día.
 */
async function alDiaElRecuerdo(
  quedaron: Record<string, EstadoDePieza | undefined>
): Promise<void> {
  // Sin nada escrito no hay nada que poner al día: `estadosDe` pasa por acá
  // siempre, y tirar lo recordado sin motivo era volver a calcular todo.
  if (Object.keys(quedaron).length === 0) return;
  const caja = cajaDePiezas();
  // Lo que ya contestó `estadosDe` salió de la foto de antes: se tira ya, antes
  // de esperar nada, para que nadie lo tome en el medio.
  caja.estados.clear();
  if (!caja.pedido) return;
  const leido = await caja.pedido;
  for (const [id, valor] of Object.entries(quedaron)) {
    if (valor === undefined) delete leido[id];
    else leido[id] = valor;
  }
  // **El índice sí se tira**, en el mismo paso sincrónico que la anotación:
  // ponerlo al día a mano sería repetir acá cada regla de `indexar`, y la
  // primera que se olvidara dejaría a la carpeta siguiente mirando una ficha
  // que ya se mudó. Rearmarlo es una vuelta, no una por carpeta.
  caja.indice = null;
  caja.estados.clear();
}

const ESTADOS: Estado[] = [
  "en_curso",
  "entregada",
  "en_revision",
  "cambios_marcados",
  "extra_pedida",
  "final",
  "cancelada",
];

/** Lo que se asume de una pieza que nadie tocó todavía. */
/**
 * Una pieza de la que no hay nada anotado.
 *
 * **Está `en_curso`, no `entregada`.** Un archivo que aparece en Drive es
 * trabajo en marcha: el JPG a medio hacer, la prueba de color, el que se
 * guardó en la carpeta equivocada. Antes nacía entregada, y eso significaba
 * que el cliente lo veía —y lo podía aprobar— en el instante en que tocaba
 * Drive, sin que nadie lo hubiera decidido.
 *
 * Entregar es un acto de la agencia y tiene su evento en el dominio. Lo que
 * faltaba era que alguien lo llamara.
 */
function sinTocar(carpetaId: string): EstadoDePieza {
  return {
    carpetaId,
    estado: "en_curso",
    ronda: 0,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    historia: [],
  };
}

function esCambio(c: unknown): c is Cambio {
  const x = c as Record<string, unknown> | null;
  return !!x && typeof x.id === "string" && typeof x.texto === "string";
}

function esHito(h: unknown): h is EntradaDeHistoria {
  const x = h as Record<string, unknown> | null;
  return (
    !!x &&
    typeof x.id === "string" &&
    typeof x.que === "string" &&
    typeof x.quien === "string" &&
    typeof x.cuando === "string"
  );
}

/**
 * Acepta solo lo que tiene la forma esperada, y completa el resto.
 *
 * Lo que sale del almacén lo pudo escribir una versión anterior de la
 * aplicación, o alguien a mano. Un estado que no existe se cae a «entregada»,
 * que es el más inofensivo: no aprueba nada ni cierra nada.
 */
function esPieza(v: unknown): v is EstadoDePieza {
  return Boolean(v) && typeof v === "object" && typeof (v as EstadoDePieza).carpetaId === "string";
}

function normalizar(v: EstadoDePieza): EstadoDePieza {
  const crudo = v as unknown as Record<string, unknown>;
  return {
    carpetaId: v.carpetaId,
    // **`en_curso`, que es el estado seguro.** Caía a `entregada`, con el
    // argumento de que es «el más inofensivo: no aprueba nada ni cierra nada».
    // No lo es: `entregada` quiere decir que el cliente la ve y la puede
    // aprobar. Una pieza guardada por una versión anterior, o tocada a mano en
    // el archivo, se le aparecía al cliente sin que nadie hubiera decidido
    // entregársela. `sinTocar` —cincuenta líneas más arriba, por este mismo
    // motivo— ya había elegido `en_curso` para el mismo caso.
    estado: ESTADOS.includes(crudo.estado as Estado) ? (crudo.estado as Estado) : "en_curso",
    ronda: typeof crudo.ronda === "number" && crudo.ronda >= 0 ? crudo.ronda : 0,
    rondasExtra:
      typeof crudo.rondasExtra === "number" && crudo.rondasExtra >= 0 ? crudo.rondasExtra : 0,
    cambios: Array.isArray(crudo.cambios) ? crudo.cambios.filter(esCambio) : [],
    comentariosCopiados: Array.isArray(crudo.comentariosCopiados)
      ? crudo.comentariosCopiados.filter((x): x is string => typeof x === "string")
      : undefined,
    enviada: crudo.enviada === true,
    mudada: crudo.mudada === true,
    entregadaEl: typeof crudo.entregadaEl === "string" ? crudo.entregadaEl : undefined,
    versionEntregada:
      typeof crudo.versionEntregada === "number" && crudo.versionEntregada >= 1
        ? crudo.versionEntregada
        : undefined,
    archivoEntregado:
      typeof crudo.archivoEntregado === "string" ? crudo.archivoEntregado : undefined,
    archivoMudado:
      typeof crudo.archivoMudado === "string" ? crudo.archivoMudado : undefined,
    archivos: Array.isArray(crudo.archivos)
      ? crudo.archivos.filter((a): a is string => typeof a === "string")
      : undefined,
    historia: Array.isArray(crudo.historia) ? crudo.historia.filter(esHito) : [],
  };
}

const almacen = coleccion<EstadoDePieza>("piezas", esPieza);

/**
 * El estado de varias piezas de una carpeta. Las que nadie tocó vienen a nuevo.
 *
 * **Pide los archivos de cada pieza y no solo su nombre**, a propósito: es lo
 * único con lo que se puede distinguir una vuelta nueva de un archivo nuevo
 * que se llama igual, y pedirlo en la firma hace que ninguna pantalla pueda
 * olvidarse de preguntarlo. No compila sin decirlo.
 *
 * Cuando ninguno de los archivos conocidos sigue en Drive, la pieza **vuelve a
 * empezar**: el archivo que estaba se borró y el que hay ahora es otro, aunque
 * se llame igual. No se borra nada —la historia sigue entera y se le anota el
 * reemplazo—, pero el estado, las rondas y los cambios arrancan de cero. Sin
 * esto, un archivo subido un año después nacía aprobado.
 */
export async function estadosDe(
  carpetaId: string,
  piezas: PiezasPorEstado
): Promise<Record<string, EstadoDePieza>> {
  // **Una vez por pedido para la misma carpeta y las mismas piezas.** La ficha
  // de una carpeta pregunta lo mismo dos veces —el árbol y las estadísticas—,
  // y cada vez era deducir de nuevo y, a veces, preguntarle a Drive por las
  // fichas de otra carpeta. Lo que se escribe en el medio tira lo recordado
  // (`alDiaElRecuerdo`), así que nadie ve una foto de antes de su escritura.
  // Cada quien recibe su copia: lo devuelto se puede tocar sin pisar al otro.
  const caja = cajaDePiezas();
  const clave = JSON.stringify([carpetaId, piezas]);
  let pedido = caja.estados.get(clave);
  if (!pedido) {
    const nuevo = calcularEstados(carpetaId, piezas);
    caja.estados.set(clave, nuevo);
    // Lo que falló no se recuerda: el siguiente vuelve a intentar.
    nuevo.catch(() => {
      if (caja.estados.get(clave) === nuevo) caja.estados.delete(clave);
    });
    pedido = nuevo;
  }
  return { ...(await pedido) };
}

type PiezasPorEstado = Array<{
  id: string;
  archivos: string[];
  masVieja?: string;
  version?: number;
}>;

async function calcularEstados(
  carpetaId: string,
  piezas: PiezasPorEstado
): Promise<Record<string, EstadoDePieza>> {
  const [todo, indice] = await Promise.all([todasLasPiezas(), indiceDePiezas()]);

  const salida: Record<string, EstadoDePieza> = {};
  const aGuardar: Record<string, EstadoDePieza | undefined> = {};

  /**
   * Lo guardado de esta carpeta que ninguna pieza de ahora reclama por nombre.
   *
   * **Es lo que hace que la identidad de una pieza sobreviva a un cambio de
   * extensión.** La identidad es `carpeta::nombre.ext`, y el nombre sale de la
   * vuelta **más baja** que hay en Drive: una pieza con `stickers.pdf` y
   * `V2 stickers.jpg` se llama `::stickers.pdf`, y el día que alguien borra el
   * PDF viejo pasa a llamarse `::stickers.jpg`. Con la identidad se perdía todo
   * lo anotado —estado, rondas, cambios, historia— y la pieza renacía en curso,
   * como si el trabajo empezara de nuevo. Lo mismo al revés, cuando aparece
   * después una vuelta más baja de otro formato.
   *
   * No se toca la regla de agrupar —dos formatos con el mismo nombre siguen
   * siendo dos piezas a propósito, porque nadie puede decidir por el usuario
   * cuál es cuál—: lo que se arregla es la mudanza de la ficha cuando la pieza
   * es demostrablemente la misma.
   */
  const deAhora = new Set(piezas.map((p) => p.id));
  const huerfanas: Array<[string, EstadoDePieza]> = (indice.porPrefijo.get(carpetaId) ?? [])
    .filter((e) => !deAhora.has(e.id))
    .map((e) => [e.id, e.pieza]);

  /**
   * Las fichas de **otras** carpetas cuyo archivo se mudó a esta.
   *
   * **Mover un archivo de carpeta en Drive no es empezar un trabajo nuevo.** La
   * identidad de la pieza lleva la carpeta adelante, así que con la búsqueda
   * de arriba —solo en esta carpeta— la pieza movida renacía en curso, con las
   * rondas, los cambios y la historia en cero, y la ficha vieja quedaba en la
   * carpeta de antes contando un trabajo que ya no estaba ahí: el mismo
   * trabajo aparecía dos veces, en dos estados.
   *
   * Que una ficha de otra carpeta nombre un archivo de acá no alcanza: Drive
   * deja que un archivo esté en dos carpetas a la vez, y adoptarla en ese caso
   * la haría saltar de una a otra en cada carga. Por eso se le pregunta a Drive
   * si el archivo **sigue** en la carpeta vieja; solo si salió, se adopta.
   *
   * Las aprobadas y las canceladas no se adoptan nunca: mover lo aprobado a
   * «Entregas finales» es justamente como se cierra un trabajo, y esa ficha
   * tiene que quedarse en su carpeta de trabajo.
   */
  const deEstaCarpeta = new Set(piezas.flatMap((p) => p.archivos));
  // Se pregunta por archivo en vez de recorrer la colección: el índice ya dejó
  // afuera las aprobadas y las canceladas. El orden es el de la colección,
  // como cuando se la recorría entera, porque `laFicha` adopta la primera.
  const candidatas = new Map<string, Entrada>();
  for (const archivo of deEstaCarpeta) {
    for (const e of indice.abiertasPorArchivo.get(archivo) ?? []) {
      if (!e.id.startsWith(`${carpetaId}::`)) candidatas.set(e.id, e);
    }
  }
  const candidatasDeOtra = [...candidatas.values()]
    .sort((a, b) => a.lugar - b.lugar)
    .map((e) => [e.id, e.pieza] as const);
  const confirmadas = await Promise.all(
    candidatasDeOtra.map(async ([clave, guardada]) => {
      const n = normalizar(guardada);
      const compartido = (n.archivos ?? []).find((a) => deEstaCarpeta.has(a))!;
      try {
        const { parents } = await metadatosArchivo(compartido);
        return (parents ?? []).includes(n.carpetaId) ? null : ([clave, guardada] as const);
      } catch {
        // Si Drive no contesta, ante la duda no se muda nada: la próxima carga
        // lo vuelve a preguntar.
        return null;
      }
    })
  );
  const deOtraCarpeta = new Set<string>();
  for (const c of confirmadas) {
    if (!c) continue;
    huerfanas.push([c[0], c[1]]);
    deOtraCarpeta.add(c[0]);
  }

  const yaAdoptadas = new Set<string>();
  /** Las que cambiaron de nombre: hay que escribirlas bajo el de ahora. */
  const mudadas = new Set<string>();
  /**
   * De qué nombre a qué nombre se mudó cada ficha, para mudar con ella lo que
   * se guarda aparte por la identidad de la pieza. `pisar` es cuando bajo el
   * nombre de ahora había una ficha de un archivo que ya no existe: lo suyo no
   * vale más que lo de la pieza de verdad.
   */
  const mudanzas: Array<{ viejo: string; nuevo: string; pisar: boolean }> = [];

  const compartenArchivos = (guardada: EstadoDePieza, archivos: string[]) =>
    (normalizar(guardada).archivos ?? []).some((a) => archivos.includes(a));

  /**
   * Si una ficha huérfana es de esta pieza.
   *
   * Compartir un archivo alcanza **salvo cuando la pieza se partió en dos**:
   * renombrar la V1 deja dos piezas que comparten archivos con la misma ficha,
   * y se la llevaba la primera en el orden de Drive, aunque no tuviera la vuelta
   * que el cliente aprobó. Ahí decide la última vuelta anotada —la más alta, que
   * es la que se le entregó—: si la tiene otra pieza de ahora, la ficha es de
   * esa. Si no la tiene nadie, vale la regla de siempre.
   */
  const esDeEsta = (guardada: EstadoDePieza, archivos: string[]) => {
    if (!compartenArchivos(guardada, archivos)) return false;
    const ultima = normalizar(guardada).archivos?.at(-1);
    if (ultima === undefined || archivos.includes(ultima)) return true;
    return !piezas.some((p) => p.archivos.includes(ultima));
  };

  /**
   * La ficha de esta pieza, buscándola también con su nombre anterior.
   *
   * **Lo que decide es compartir un archivo de Drive, no parecerse de nombre.**
   * Un archivo pertenece a una sola pieza dentro de una carpeta, así que si lo
   * guardado nombra alguno de los archivos que tengo ahora, es esta pieza y no
   * otra. Es la misma comprobación con la que más abajo se decide si una pieza
   * vuelve a empezar, usada para lo contrario: reconocerla.
   *
   * Por eso la ficha que ya está bajo este nombre gana solo si comparte algún
   * archivo. Si no comparte ninguno —es de un archivo que ya no existe— y hay
   * una huérfana que sí, la de verdad es la huérfana: quedarse con la del
   * nombre hacía renacer en curso una pieza aprobada, y la aprobada, huérfana,
   * se contaba además como entregada.
   */
  const laFicha = (id: string, archivos: string[]) => {
    const propia = todo[id];
    if (propia && compartenArchivos(propia, archivos)) return propia;

    const vieja = huerfanas.find(
      ([clave, guardada]) => !yaAdoptadas.has(clave) && esDeEsta(guardada, archivos)
    );
    // Sin huérfana que reclamar, la propia —si hay— sigue su camino: más abajo
    // se decide si es de estos archivos o si la pieza vuelve a empezar.
    if (!vieja) return propia;

    // La ficha se muda al nombre de ahora y la vieja se borra: dejar las dos
    // sería que la próxima lectura encontrara dos candidatas para lo mismo.
    yaAdoptadas.add(vieja[0]);
    mudadas.add(id);
    aGuardar[vieja[0]] = undefined;
    mudanzas.push({ viejo: vieja[0], nuevo: id, pisar: Boolean(propia) });
    // La que viene de otra carpeta pasa a ser de esta.
    return deOtraCarpeta.has(vieja[0]) ? { ...vieja[1], carpetaId } : vieja[1];
  };

  for (const { id, archivos, masVieja, version } of piezas) {
    const encontrada = laFicha(id, archivos);
    const tal = encontrada ? normalizar(encontrada) : null;
    const guardada = tal ? conLaVueltaEntregada(tal, version) : null;
    // Lo completado hay que guardarlo, no solo mostrarlo: si se recalculara en
    // cada lectura, la vuelta nueva que suban mañana quedaría anotada como «lo
    // que ya se entregó» y nunca se ofrecería para entregar.
    const seCompleto = Boolean(tal && guardada && tal !== guardada);

    if (!guardada) {
      salida[id] = sinTocar(carpetaId);
      continue;
    }

    const conocidos = guardada.archivos ?? [];

    // **Guardada antes de que existiera la lista de archivos.**
    //
    // No se puede saber si es de estos archivos... salvo por una cosa: un
    // trabajo no pudo entregarse antes de que existiera el archivo que se
    // entregó. Si todo lo que hay ahora es más nuevo que lo anotado, lo
    // anotado es de otro archivo, y adoptarlo pone delante del cliente una
    // pieza «entregada» que nadie entregó —con su botón de aprobar incluido—.
    //
    // Pasó al mover unos archivos a una carpeta donde, meses antes, había
    // habido otro con el mismo nombre.
    if (conocidos.length === 0) {
      salida[id] = puedeSerDeEstos(guardada, masVieja)
        ? { ...guardada, archivos }
        : vuelveAEmpezar(guardada, carpetaId, archivos);
      aGuardar[id] = salida[id];
      continue;
    }

    if (!conocidos.some((a) => archivos.includes(a))) {
      salida[id] = vuelveAEmpezar(guardada, carpetaId, archivos);
      aGuardar[id] = salida[id];
      continue;
    }

    // Sigue siendo la misma pieza. Si aparecieron o se fueron vueltas, se
    // anota lo que hay ahora: es lo que se va a comparar la próxima vez.
    if (distintos(conocidos, archivos)) {
      salida[id] = { ...guardada, archivos };
      aGuardar[id] = salida[id];
    } else {
      salida[id] = guardada;
      if (seCompleto) aGuardar[id] = guardada;
    }
  }

  // Lo que se mudó de nombre se escribe siempre, haya cambiado algo o no: la
  // ficha vieja se está borrando en la misma tanda, y no escribir la nueva
  // sería perder justo lo que esta mudanza viene a salvar.
  for (const id of mudadas) if (!(id in aGuardar)) aGuardar[id] = salida[id];

  // **Lo que se deduce de Drive no puede pisar una decisión.** Todo esto se
  // calculó sobre la foto que se leyó al empezar el pedido, y entre esa lectura
  // y esta escritura pueden pasar segundos esperando a Drive. Si en ese medio
  // el cliente aprobó o la agencia reabrió, escribir la pieza entera desde la
  // foto deshacía esa decisión sin error y sin rastro. Por eso cada pieza se
  // escribe solo si sigue como se leyó; si cambió, gana lo que hizo la persona
  // y esto se vuelve a deducir en la próxima carga.
  //
  // Las mudanzas de nombre también, aunque en dos pasos: ver
  // `mudarSiSigueComoSeLeyo`.
  const enMudanza = new Set<string>([...mudadas, ...mudanzas.map((m) => m.viejo)]);
  const sueltas: Record<string, EstadoDePieza> = {};
  for (const [id, valor] of Object.entries(aGuardar)) {
    if (!enMudanza.has(id) && valor !== undefined) sueltas[id] = valor;
  }

  // **La fecha de publicación, el plazo, el responsable propios y las marcas
  // de los recordatorios se mudan con la ficha.** Se guardan aparte, por la identidad de la pieza, y
  // quedaban bajo el nombre viejo: la pieza caía en «sin fecha» y su plazo y su
  // responsable volvían a heredarse de la carpeta, sin que nadie lo decidiera.
  //
  // Van **antes** que la ficha a propósito: si algo falla en el medio, la
  // ficha sigue bajo el nombre viejo y la próxima lectura vuelve a intentar la
  // mudanza entera. Al revés, la ficha ya estaría mudada y lo demás quedaría
  // huérfano para siempre. Mudar dos veces no hace daño: la segunda no
  // encuentra nada bajo el nombre viejo.
  await Promise.all(
    mudanzas.flatMap(({ viejo, nuevo, pisar }) => [
      mudarPublicacion(viejo, nuevo, { pisar }),
      mudarPlazo(viejo, nuevo, { pisar }),
      mudarResponsable(viejo, nuevo, { pisar }),
      mudarRecordatorios(viejo, nuevo),
    ])
  );

  // Se escribe solo cuando de verdad cambió algo.
  const quedaron = {
    ...(await mudarSiSigueComoSeLeyo(
      todo,
      mudanzas.map(({ viejo, nuevo }) => ({ viejo, nuevo, ficha: aGuardar[nuevo]! }))
    )),
    ...(await escribirSiSigueComoSeLeyo(todo, sueltas)),
  };
  for (const [id, valor] of Object.entries(quedaron)) {
    if (valor) salida[id] = normalizar(valor);
  }

  return salida;
}

/** Una huella que no depende del orden de las claves: `jsonb` no lo conserva. */
const huella = (valor: unknown): string =>
  JSON.stringify(valor ?? null, (_clave, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x
  );

/**
 * Escribe cada pieza solo si lo guardado sigue igual a lo que se leyó.
 *
 * Devuelve lo que quedó guardado de cada una: lo nuevo si se escribió, lo que
 * otro dejó si alguien la cambió en el medio. Deja al día el recuerdo del
 * pedido.
 */
async function escribirSiSigueComoSeLeyo(
  leidas: Record<string, EstadoDePieza>,
  cambios: Record<string, EstadoDePieza>
): Promise<Record<string, EstadoDePieza | undefined>> {
  const quedaron: Record<string, EstadoDePieza | undefined> = {};
  await Promise.all(
    Object.entries(cambios).map(async ([id, nuevo]) => {
      const comoSeLeyo = huella(leidas[id]);
      quedaron[id] = await almacen.cambiar(id, (actual) =>
        huella(actual) === comoSeLeyo ? nuevo : actual
      );
    })
  );

  await alDiaElRecuerdo(quedaron);
  return quedaron;
}

/**
 * Muda cada ficha a su nombre nuevo, **sin pisar lo que alguien decidió en el
 * medio**.
 *
 * Se escribía todo junto y a ciegas —la nueva y el borrado de la vieja en un
 * solo `guardarVarios`— desde la foto leída al principio del pedido. Dos
 * cargas a la vez de la misma carpeta lo rompían: la primera mudaba la ficha,
 * el cliente aprobaba sobre el nombre nuevo, y la segunda —que había leído
 * antes— volvía a escribir la ficha de antes encima. La aprobación se perdía
 * sin error y sin rastro.
 *
 * Ahora son dos pasos, cada uno con la misma guarda que `escribirSiSigueComoSeLeyo`:
 *
 *   1. La nueva se escribe **solo si bajo ese nombre sigue lo que se leyó**. Si
 *      cambió, ganó una persona: no se toca nada y la vieja queda donde está
 *      —la próxima carga ve lo de ahora y decide con eso—.
 *   2. La vieja se borra **solo si sigue como se leyó**. Si alguien la cambió
 *      en el medio, lo escrito en el paso 1 sale de una foto vieja: se deshace
 *      (otra vez con guarda) y la vieja, con su decisión adentro, se muda en la
 *      próxima carga.
 *
 * En el peor corte —entre el paso 1 y el 2— la ficha queda en los dos nombres
 * un rato: la nueva gana porque comparte archivos, y la vieja se vuelve a
 * ofrecer como huérfana. Nunca queda en ninguno.
 */
async function mudarSiSigueComoSeLeyo(
  leidas: Record<string, EstadoDePieza>,
  mudanzas: Array<{ viejo: string; nuevo: string; ficha: EstadoDePieza }>
): Promise<Record<string, EstadoDePieza | undefined>> {
  const quedaron: Record<string, EstadoDePieza | undefined> = {};

  await Promise.all(
    mudanzas.map(async ({ viejo, nuevo, ficha }) => {
      // `como` puede correr más de una vez: vale lo que dijo la última.
      let escrita = false;
      const nuevaComoSeLeyo = huella(leidas[nuevo]);
      const quedoNueva = await almacen.cambiar(nuevo, (actual) => {
        escrita = huella(actual) === nuevaComoSeLeyo;
        return escrita ? ficha : actual;
      });
      quedaron[nuevo] = quedoNueva;
      if (!escrita) return;

      let borrada = false;
      const viejaComoSeLeyo = huella(leidas[viejo]);
      const quedoVieja = await almacen.cambiar(viejo, (actual) => {
        borrada = huella(actual) === viejaComoSeLeyo;
        return borrada ? undefined : actual;
      });
      quedaron[viejo] = quedoVieja;
      if (borrada) return;

      // La vieja cambió en el medio: la nueva se escribió desde una foto que ya
      // no vale. Vuelve a lo que había, salvo que también la hayan tocado.
      const loEscrito = huella(ficha);
      quedaron[nuevo] = await almacen.cambiar(nuevo, (actual) =>
        huella(actual) === loEscrito ? leidas[nuevo] : actual
      );
    })
  );

  await alDiaElRecuerdo(quedaron);
  return quedaron;
}

/**
 * Completa qué vuelta se le entregó, en las piezas guardadas de antes.
 *
 * **Sin esto, todo lo entregado antes de que este dato existiera parecía tener
 * algo nuevo para entregar.** La pregunta «¿hay una versión más alta que la
 * entregada?» con «entregada» en blanco contesta que sí siempre, y el tablero
 * volvía a ofrecer el mismo archivo que el cliente acababa de devolver.
 *
 * Se asume que lo entregado fue lo que hay ahora, que es lo más probable y
 * además el error seguro: peor que no ofrecer una entrega es ofrecer una que
 * le manda al cliente lo mismo. Y se anota, así la próxima vuelta que suban sí
 * se detecta.
 */
function conLaVueltaEntregada(
  pieza: EstadoDePieza,
  version: number | undefined
): EstadoDePieza {
  if (!pieza.entregadaEl || pieza.versionEntregada !== undefined || !version) {
    return pieza;
  }
  return { ...pieza, versionEntregada: version };
}

const distintos = (a: string[], b: string[]) =>
  a.length !== b.length || a.some((x) => !b.includes(x));

/**
 * Si lo anotado puede ser de los archivos que hay ahora.
 *
 * Contesta que sí salvo cuando es **imposible**: cuando lo más viejo que hay
 * en Drive es más nuevo que lo primero que se anotó. Ahí no hay duda —nada
 * pudo pasarle a un archivo antes de que el archivo existiera— y es la única
 * certeza disponible sin la lista de archivos.
 *
 * Sin fecha de Drive contesta que sí: ante la duda, se conserva lo anotado.
 */
function puedeSerDeEstos(guardada: EstadoDePieza, masVieja: string | undefined): boolean {
  if (!masVieja) return true;

  const primero = guardada.historia[0]?.cuando ?? guardada.entregadaEl;
  if (!primero) return true;

  return masVieja <= primero;
}

/**
 * La pieza empieza de nuevo, con su historia intacta.
 *
 * Se guarda todo lo que pasó —acá no se borra nada— y se le anota encima que
 * el archivo se reemplazó. Lo que arranca de cero es lo que describe al
 * archivo que ya no está: el estado, las rondas, los cambios pedidos.
 */
function vuelveAEmpezar(
  vieja: EstadoDePieza,
  carpetaId: string,
  archivos: string[]
): EstadoDePieza {
  return anotar(
    {
      ...sinTocar(carpetaId),
      historia: vieja.historia,
      archivos,
    },
    "archivo_reemplazado",
    "La aplicación"
  );
}

/**
 * Destraba las piezas de un cliente que esperaban una revisión adicional y,
 * con las vueltas ampliadas, ya tienen una incluida.
 *
 * **El estado guardado quedaba mal, y lo leen muchas pantallas.** Pedir una
 * revisión adicional deja la pieza en manos de la agencia; si después se le
 * suben las vueltas al cliente (o cambia el valor de siempre), la pieza ya
 * tiene una vuelta incluida pero sigue esperando a alguien: el portal le decía
 * «te queda 1 pedido» sin dejarle pedir nada, y el tablero la mostraba como
 * nuestra. Se corrige en el estado mismo, una vez, y todas las pantallas
 * quedan bien sin que cada una tenga que acordarse de la excepción.
 *
 * `delCliente` dice si una carpeta es de ese cliente. Devuelve cuántas destrabó.
 */
export async function destrabarExtras(
  delCliente: (carpetaId: string) => Promise<boolean>,
  rondasIncluidas: number,
  quien: string
): Promise<number> {
  const trabadas = (await indiceDePiezas()).extraPedidas;
  let destrabadas = 0;
  for (const { id, pieza } of trabadas) {
    const actual = normalizar(pieza);
    // Lo que con estas vueltas no cambiaría ni se pregunta de quién es.
    if (!yaPuedeSeguir(actual, rondasIncluidas)) continue;
    if (!(await delCliente(actual.carpetaId))) continue;
    if (await destrabar(actual.carpetaId, id, rondasIncluidas, quien)) destrabadas += 1;
  }
  return destrabadas;
}

/** Si con estas vueltas la pieza deja de esperar la revisión adicional. */
function yaPuedeSeguir(pieza: EstadoDePieza, rondasIncluidas: number) {
  return aplicar(
    {
      estado: pieza.estado,
      ronda: pieza.ronda,
      rondasIncluidas,
      rondasExtra: pieza.rondasExtra,
    },
    { tipo: "vueltas_ampliadas" }
  );
}

/** Destraba una, con la guarda de `cambiarPieza`. Devuelve cómo quedó, si quedó. */
async function destrabar(
  carpetaId: string,
  id: string,
  rondasIncluidas: number,
  quien: string
): Promise<EstadoDePieza | null> {
  const r = await cambiarPieza<string>(carpetaId, id, (actual) => {
    const paso = yaPuedeSeguir(actual, rondasIncluidas);
    if (!paso.ok) return { abort: paso.motivo };
    return { commit: anotar({ ...actual, estado: paso.pieza.estado }, "vueltas_ampliadas", quien) };
  });
  return "pieza" in r ? r.pieza : null;
}

/**
 * Lo mismo que `destrabarExtras`, **sobre las piezas que el portal ya leyó**.
 *
 * El portal llamaba a `destrabarExtras` en cada visita, antes de mostrar nada:
 * recorría las piezas trabadas de **todas** las cuentas y, por cada una,
 * preguntaba de qué cliente era. Un render que solo lee pagaba una vuelta por
 * toda la base, y con alguna trabada ajena, escrituras que no le tocaban.
 *
 * Acá se miran solo las que la carpeta ya trajo, y se escribe **solo si
 * `aplicar` dice que con estas vueltas cambia algo**: lo normal —nada para
 * destrabar— no toca la base. Devuelve los estados con lo destrabado al día.
 * Las que no se ven en el portal las sigue cubriendo la acción de gestión que
 * cambia las vueltas, que es cuando de verdad pasa.
 */
export async function destrabarLasQueYaPueden(
  carpetaId: string,
  estados: Record<string, EstadoDePieza>,
  rondasIncluidas: number,
  quien: string
): Promise<Record<string, EstadoDePieza>> {
  const aDestrabar = Object.entries(estados).filter(
    ([, p]) => p.estado === "extra_pedida" && yaPuedeSeguir(p, rondasIncluidas).ok
  );
  if (aDestrabar.length === 0) return estados;

  const salida = { ...estados };
  await Promise.all(
    aDestrabar.map(async ([id]) => {
      const quedo = await destrabar(carpetaId, id, rondasIncluidas, quien);
      if (quedo) salida[id] = quedo;
    })
  );
  return salida;
}

export async function estadoDe(
  carpetaId: string,
  piezaId: string
): Promise<EstadoDePieza> {
  const guardada = await almacen.uno(piezaId);
  return guardada ? normalizar(guardada) : sinTocar(carpetaId);
}

/**
 * Los archivos que se mudaron a «Entregas finales» pero salieron de esta
 * carpeta.
 *
 * Devuelve identificadores **de Drive**, no de piezas: son para ir a buscar el
 * archivo. Las piezas viejas, guardadas cuando el identificador de la pieza
 * era el del archivo, siguen funcionando porque se cae a la clave.
 */
async function mudadasDe(carpetaId: string): Promise<string[]> {
  const indice = await indiceDePiezas();
  return (indice.porCarpeta.get(carpetaId) ?? [])
    .filter((e) => e.pieza.mudada)
    .map((e) => e.pieza.archivoMudado ?? e.id);
}

/**
 * Cuántas piezas aprobadas de esta carpeta **ya no están en ella**.
 *
 * Es la otra mitad de «ya se entregó»: si el equipo movió a «Entregas finales»
 * el único archivo que había, la pieza desaparece de la carpeta entera y la
 * única huella que queda es lo guardado acá. Sin esto la carpeta quedaba
 * vacía, y vacía se lee como «falta subir algo», que es lo contrario.
 *
 * `presentes` son las identidades de lo que Drive todavía lista: las de pieza
 * y las de archivo, porque las guardadas antes van con la clave del archivo.
 * Lo mudado por la aplicación no cuenta: eso vuelve a listarse solo.
 */
export async function aprobadasQueSeFueron(
  carpetaId: string,
  presentes: string[]
): Promise<number> {
  const quedan = new Set(presentes);
  const indice = await indiceDePiezas();
  return (indice.porCarpeta.get(carpetaId) ?? []).filter(
    ({ id, pieza: p }) => p.estado === "final" && !p.mudada && !quedan.has(id)
  ).length;
}

/**
 * Aplica un cambio a una pieza **sin pisar lo que otro guardó en el medio**.
 *
 * **Es la forma correcta de mover una pieza, y `guardarPieza` —que ya no
 * existe— no lo era.** Una transición —aprobar, entregar, reabrir, cerrar la
 * vuelta— se hacía leyendo el estado, calculando el nuevo y guardándolo en tres
 * pasos: si entre el primero y el tercero alguien más movía la misma pieza, su
 * cambio desaparecía sin error y sin rastro. El cliente aprueba en el teléfono mientras la agencia
 * reabre desde la computadora, y una de las dos cosas no pasó nunca. Es la peor
 * clase de falla que puede tener esto, porque lo que se pierde es una decisión
 * que alguien tomó. El propio almacén construyó `cambiar` justo para esto.
 *
 * `transform` recibe el estado que hay **ahora** en la base —no una foto vieja—
 * y devuelve `{ commit }` con el estado nuevo, o `{ abort }` para no tocar nada
 * y contar por qué. **Puede correr más de una vez** (si alguien ganó la carrera
 * se vuelve a leer y se vuelve a llamar con lo nuevo), así que no puede tener
 * efectos: avisar, mandar correos o mover archivos va después, con lo que esto
 * devuelve.
 */
export async function cambiarPieza<E>(
  carpetaId: string,
  piezaId: string,
  transform: (actual: EstadoDePieza) => { commit: EstadoDePieza } | { abort: E }
): Promise<{ pieza: EstadoDePieza } | { abort: E }> {
  let salida: { pieza: EstadoDePieza } | { abort: E } | null = null;
  let comprometida: EstadoDePieza | null = null;

  await almacen.cambiar(piezaId, (crudo) => {
    const actual = crudo ? normalizar(crudo) : sinTocar(carpetaId);
    const r = transform(actual);
    if ("abort" in r) {
      salida = { abort: r.abort };
      comprometida = null;
      // No se toca: se devuelve lo que había **tal cual estaba guardado**. Con
      // la versión normalizada se reescribía la fila, y si la pieza no existía
      // se creaba una nueva solo por haber preguntado.
      //
      // Si la fila existe pero no se sabe leer, `crudo` llega `undefined`, y
      // devolverlo no la borra: el almacén no escribe nada cuando `como`
      // devuelve lo mismo que recibió (ver `cambiar` en el contrato).
      return crudo;
    }
    salida = { pieza: r.commit };
    comprometida = r.commit;
    return r.commit;
  });

  // Se le anota encima al recuerdo por-pedido: leer la carpeta después de
  // esto tiene que ver lo que esto acaba de guardar.
  if (comprometida) await alDiaElRecuerdo({ [piezaId]: comprometida });

  // `salida` siempre queda seteada: `almacen.cambiar` llama a `transform` al
  // menos una vez antes de devolver.
  return salida!;
}

export function anotar(
  pieza: EstadoDePieza,
  que: Hito,
  quien: string,
  detalle?: string
): EstadoDePieza {
  return {
    ...pieza,
    historia: [
      ...pieza.historia,
      { id: randomUUID(), que, quien, cuando: new Date().toISOString(), detalle },
    ],
  };
}

// ---------------------------------------------------------------------------

/** Cómo se cuenta cada hito en la historia que ve una persona. */

// ---------------------------------------------------------------------------

/**
 * **Las piezas de una carpeta.** Es la única forma correcta de preguntarlo.
 *
 * Una pieza aprobada puede terminar en «Entregas finales»: la vuelta aprobada
 * la mueve ahí el botón «Pasar a entregas finales» de la ventana del trabajo
 * (y en las piezas viejas se movía sola al aprobar). Desde ese momento Drive
 * deja de listarla en la carpeta de trabajo. Preguntarle a Drive directamente
 * —`archivosDe`— devuelve una respuesta que es verdadera sobre Drive y falsa
 * sobre el trabajo: las piezas que pasaron a finales desaparecen.
 *
 * Eso se coló en cinco lugares distintos, de a uno por vez, y cada uno rompía
 * algo diferente: el portal perdía de vista lo aprobado, el tablero contaba
 * «0 aprobadas» justo después de aprobar, el calendario decía que guardaba y
 * descartaba, enviar la revisión salteaba lo aprobado, y no se le podía poner
 * plazo a una pieza aprobada.
 *
 * Por eso `archivosDe` está prohibido fuera de este archivo, y el linter lo
 * verifica: la pregunta correcta tiene que ser también la fácil de escribir.
 */
/**
 * Qué archivos tenía anotados cada pieza de la carpeta, la última vez que se
 * la miró.
 *
 * Es lo que hace que las vueltas que ya estaban sumadas a un trabajo —desde
 * antes de que las vueltas se asignaran a mano— sigan donde estaban: para
 * `@/lib/trabajos`, estar anotada en una pieza es estar asignada a ella.
 */
export async function archivosAnotadosDe(carpetaId: string): Promise<Record<string, string[]>> {
  const salida: Record<string, string[]> = {};
  for (const { id, pieza } of (await indiceDePiezas()).porPrefijo.get(carpetaId) ?? []) {
    salida[id] = normalizar(pieza).archivos ?? [];
  }
  return salida;
}

export async function piezasDeLaCarpeta(carpetaId: string): Promise<ArchivoDrive[]> {
  // Las dos a la vez: una le pregunta a Drive y la otra a la base, y ninguna
  // necesita a la otra.
  const [presentes, mudadas] = await Promise.all([archivosDe(carpetaId), mudadasDe(carpetaId)]);
  const faltantes = mudadas.filter((id) => !presentes.some((a) => a.id === id));
  if (faltantes.length === 0) return presentes;

  const traidas = await Promise.all(
    faltantes.map(async (id): Promise<ArchivoDrive | null> => {
      try {
        const datos = await metadatosArchivo(id);
        // **Lo que está en la papelera ya no es una pieza.** Drive contesta
        // igual por un archivo tirado —pedirlo por su id no mira la papelera—,
        // así que lo mudado a «Entregas finales» y después borrado seguía
        // apareciendo en su carpeta de origen como si estuviera. Los listados
        // ya lo excluían; esto es lo único que lo pedía por id.
        if (datos.trashed) return null;
        return {
          id: datos.id,
          name: datos.name,
          mimeType: datos.mimeType,
          thumbnailLink: datos.thumbnailLink,
          modifiedTime: datos.modifiedTime,
          createdTime: datos.createdTime,
          webViewLink: datos.webViewLink,
        };
      } catch (error) {
        // Un archivo que ya no está en Drive no puede tumbar la pantalla. Pero
        // si Drive no contestó, eso se dice: descartarlo escondía la pieza sin
        // avisar, como si se hubiera ido.
        if (esQueNoEsta(error)) return null;
        throw error;
      }
    })
  );

  return [...presentes, ...traidas.filter((a) => a !== null)];
}
