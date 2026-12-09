// Quién puede ver qué.
//
// Toda decisión de permisos vive acá y no desparramada en las pantallas: un
// olvido en un archivo suelto no puede abrir una puerta.
//
// **Hay dos clases de quien pregunta, y ven cosas distintas.**
//
//   - **Un cliente.** Ve lo que cuelga de **su** carpeta y nada más, y solo si
//     el camino hasta el archivo no pasa por nada escondido ni por «Facturas».
//     Eso es lo que convierte «ocultar» en una regla: sin ello, apagar una
//     carpeta en gestión solo dejaba de dibujarla, y el archivo se seguía
//     sirviendo a quien escribiera la dirección a mano.
//
//   - **La agencia.** Ve todo lo que el robot ve, de cualquier cliente,
//     incluido lo que ella misma escondió y las facturas. Esconder algo es una
//     decisión sobre qué ve el cliente, no sobre qué puede mirar quien la tomó;
//     si esconder algo también se lo sacara a la agencia, no habría dónde
//     volver a prenderlo.
//
// Los dos casos pasan por la misma función a propósito. Cuando la agencia no
// estaba contemplada, el arreglo obvio era «que esta pantalla no pida permiso»,
// y eso es cómo se abre un agujero: la segunda pantalla que lo necesite lo
// copia. Acá se dice **quién pregunta** y la respuesta se angosta sola.
//
// **Por qué se sube por el árbol y no se mira solo la carpeta madre.** Lo que
// la agencia comparte con la aplicación es la carpeta del cliente; los
// archivos están más abajo, adentro de «Logos», «Calendario septiembre» y las
// subcarpetas que vayan creando. Mirando solo el padre directo, cada archivo
// real quedaba afuera y el portal se veía vacío.
//
// En Drive una cosa puede tener **varias carpetas madre**. Alcanza con que
// exista un camino limpio hasta el cliente: negar por un camino sucio cuando
// hay otro bueno sería esconder algo que la agencia dejó a la vista.

import { entradaDe, entroAlCliente } from "@/lib/acceso";
import { esCarpetaDeFacturas, lectorDeAjustes } from "@/lib/ajustes";
import { GALLETA_DE_GESTION } from "@/lib/contrasena";
import { quienLleva } from "@/lib/sesion";
import { recortaA, type Seccion } from "@/dominio/roles";
import { clientesHabilitados } from "@/lib/clientes";
import { alOlvidarDrive, metadatosArchivo, type MetadatosArchivo } from "@/lib/google";

/**
 * Hasta dónde se sube buscando una carpeta administrada.
 *
 * Es un tope y no una expectativa: la estructura real tiene dos niveles. Sirve
 * para que un árbol muy profundo —o un ciclo, que Drive permite armar con
 * atajos— no se convierta en una cadena infinita de pedidos a Google.
 */
const NIVELES = 6;

/**
 * Cuánto se recuerda de quién es hija cada carpeta.
 *
 * **Lo mismo que `google.ts`, medio minuto.** Eran cinco minutos, y lo que se
 * hace afuera, en Drive, no avisa: mover una carpeta de un cliente a otro, o
 * pasarla a «Facturas», dejaba al cliente viejo bajando los archivos cinco
 * minutos, mientras el nuevo ya la veía listada con las miniaturas rotas. Las
 * ráfagas de miniaturas caen todas adentro de medio minuto, que es para lo que
 * esto existe.
 */
const RECUERDO_MS = 30 * 1000;

/**
 * Las carpetas madres se consultan muchas veces seguidas: una pantalla con
 * doce miniaturas pregunta doce veces por la misma carpeta. Sin esto, cada
 * imagen cuesta un viaje de red extra por cada nivel del árbol.
 *
 * El recuerdo es corto a propósito. Quitarle el acceso a la aplicación se hace
 * dejando de compartir la carpeta en Drive, y entonces el pedido a Google falla
 * directamente, sin llegar a esta caché; mover o renombrar no falla, y por eso
 * no puede recordarse más que lo que recuerda Drive.
 */
const madresDe = new Map<string, { padres: string[]; nombre: string; vence: number }>();

/**
 * Carpetas que la aplicación administra: la de cada cliente habilitado.
 *
 * Deshabilitar un cliente en la app de gestión le corta el acceso a sus
 * archivos acá mismo, sin tocar Drive. Es el interruptor rápido; el definitivo
 * sigue siendo dejar de compartirle la carpeta al robot.
 *
 * Ya no se usa para autorizar: `archivoAutorizado` pregunta por **un** cliente,
 * el que abrió la puerta. Queda para saber qué administra la aplicación.
 */
export async function carpetasAdministradas(): Promise<string[]> {
  try {
    return (await clientesHabilitados()).map((c) => c.id);
  } catch {
    // Si no se puede saber qué se administra, no se administra nada.
    return [];
  }
}

/** Olvida lo aprendido del árbol. */
export function olvidarElArbol(): void {
  madresDe.clear();
}

/**
 * **Y se olvida junto con lo demás cuando la aplicación toca Drive.**
 *
 * Esto existía solo para las pruebas, y era un agujero: `olvidarDrive()`
 * limpiaba la memoria de `google.ts` y dejaba esta intacta cinco minutos. Como
 * es la que dice qué carpeta cuelga de cuál, esconder una carpeta o devolver
 * un archivo desde «Entregas finales» seguía dejando pasar al cliente por el
 * camino viejo, y el aviso le llegaba a quien llevaba la carpeta anterior.
 */
alOlvidarDrive(olvidarElArbol);

/**
 * Cuándo toca volver a sacar lo vencido de `madresDe`.
 *
 * **Lo vencido no se sacaba nunca**: se ignoraba al leerlo y quedaba ahí. Una
 * instancia que vive horas juntaba una entrada por cada carpeta que alguien
 * miró alguna vez. Se barre como mucho una vez por recuerdo, no en cada
 * pregunta: recorrer el mapa entero por cada miniatura sería pagar acá lo que
 * se ahorra en Drive.
 */
let proximoBarrido = 0;

function barrerMadresVencidas(ahora: number): void {
  if (ahora < proximoBarrido) return;
  proximoBarrido = ahora + RECUERDO_MS;
  for (const [id, guardado] of madresDe) {
    if (guardado.vence <= ahora) madresDe.delete(id);
  }
}

async function nodo(carpetaId: string): Promise<{ padres: string[]; nombre: string }> {
  const ahora = Date.now();
  const guardado = madresDe.get(carpetaId);
  if (guardado && guardado.vence > ahora) return guardado;

  // `metadatosArchivo` recuerda medio minuto, igual que esto: sumadas, las dos
  // memorias dejan lo que se usa para autorizar a lo sumo un minuto atrás.
  // Allá eran dos minutos, y el medio minuto de acá era de nombre nada más.
  const datos = await metadatosArchivo(carpetaId);
  const fresco = { padres: datos.parents ?? [], nombre: datos.name ?? "" };
  barrerMadresVencidas(ahora);
  madresDe.set(carpetaId, { ...fresco, vence: ahora + RECUERDO_MS });
  return fresco;
}

/**
 * Lo que se aprende subiendo una vez desde las madres de algo.
 *
 * `llega`: si hay un camino limpio hasta alguna de las raíces. Limpio quiere
 * decir que ningún escalón del camino está escondido ni es «Facturas»
 * —cuando se respetan los escondidos, que es del lado del cliente—. «Entregas
 * finales» sí se atraviesa: ahí es donde termina lo que el cliente aprobó, y
 * el cliente tiene que poder seguir viéndolo.
 *
 * `porFacturas`: si en el camino hacia arriba aparece «Facturas». Solo vale
 * con `hastaArriba`, que es lo que hace falta para decidir de qué sección es
 * un archivo (ver `archivoAutorizadoConSeccion`).
 *
 * Va por niveles y no en profundidad porque lo normal es encontrar la raíz en
 * el primero o el segundo: así se corta antes y se gastan menos pedidos. Y
 * **cada nivel se pregunta entero a la vez**: las carpetas de un mismo escalón
 * no dependen unas de otras, y de a una eran viajes a Drive en fila.
 */
async function subir(
  desde: string[],
  raices: string[],
  {
    escondido,
    hastaArriba = false,
  }: {
    /**
     * Si lo escondido corta el camino, y qué está escondido.
     *
     * El cliente ve lo que la agencia dejó visible. **La agencia ve todo**,
     * incluso lo que apagó: si no, apagar una carpeta la haría desaparecer de
     * gestión y ya no habría dónde volver a prenderla. Para ella va `null`.
     *
     * Se lee **una vez**, antes de subir, y no escalón por escalón: cada
     * escalón era una lectura entera de los ajustes.
     */
    escondido: ((id: string) => boolean) | null;
    /**
     * Seguir subiendo después de encontrar la raíz, para saber si el camino
     * pasa por «Facturas». Es la pregunta que antes hacía `pasaPorFacturas`
     * con una segunda subida entera, detrás de esta.
     */
    hastaArriba?: boolean;
  }
): Promise<{ llega: boolean; porFacturas: boolean }> {
  if (raices.length === 0) return { llega: false, porFacturas: false };

  const respetarEscondidos = escondido !== null;
  const vistas = new Set<string>();
  let frontera = desde;
  let llega = false;
  let porFacturas = false;

  for (let nivel = 0; nivel < NIVELES && frontera.length > 0; nivel++) {
    if (!llega && frontera.some((id) => raices.includes(id))) {
      llega = true;
      // Sabiendo ya las dos cosas, no hay nada más que subir.
      if (!hastaArriba || porFacturas) return { llega, porFacturas };
    }

    const aMirar: string[] = [];
    for (const id of frontera) {
      // Una carpeta ya visitada no se vuelve a mirar: en Drive un elemento
      // puede tener varias madres, y sin esto un rombo se recorre dos veces.
      if (vistas.has(id)) continue;
      vistas.add(id);

      // Rama muerta: por acá no se llega, aunque más arriba esté la raíz.
      if (escondido?.(id)) continue;

      aMirar.push(id);
    }

    const nodos = await Promise.allSettled(aMirar.map((id) => nodo(id)));

    const siguiente: string[] = [];
    for (const r of nodos) {
      if (r.status === "rejected") {
        // Sin haber llegado, no se sabe si se llega: falla igual que fallaba
        // subiendo de a uno. Ya adentro, lo único que falta saber es si es una
        // factura, y sin poder saberlo se trata como factura: es la respuesta
        // que cierra en vez de abrir.
        if (!llega) throw r.reason;
        return { llega, porFacturas: true };
      }
      const { padres, nombre } = r.value;
      if (esCarpetaDeFacturas(nombre)) {
        porFacturas = true;
        if (respetarEscondidos) continue;
        if (llega) return { llega, porFacturas };
      }
      siguiente.push(...padres);
    }
    frontera = siguiente;
  }

  // **La última frontera también se mira.** El bucle pedía los padres del
  // último nivel y salía sin compararlos, así que el tope real quedaba uno
  // por debajo de `NIVELES`: el portal listaba la carpeta del sexto nivel y
  // acá se negaban sus archivos.
  return { llega: llega || frontera.some((id) => raices.includes(id)), porFacturas };
}

/**
 * Quién está del otro lado de un pedido de archivo.
 *
 * **La agencia trae sus raíces, no un permiso general.** Antes era `{ tipo:
 * "agencia" }` a secas y con eso se autorizaba contra las carpetas de *todos*
 * los clientes: una diseñadora que solo lleva una cuenta se bajaba el archivo
 * de otra con solo conocer su identificador de Drive. Ahora trae las carpetas
 * de los clientes que le tocan, y la comprobación es la misma que la del
 * cliente: ¿cuelga de alguna de estas raíces?
 */
export type QuienPide =
  | {
      tipo: "cliente";
      raiz: string;
      /**
       * Todas las carpetas cuyo link abrió, si entró por más de un link de carpeta
       * del mismo cliente. Sin esto, con dos links abiertos en el navegador, la
       * segunda carpeta se veía pero sus miniaturas y archivos daban «no
       * encontrado»: se autorizaba solo contra la primera.
       */
      raices?: string[];
    }
  | {
      tipo: "agencia";
      raices: string[];
      /**
       * A qué partes de la gestión entra.
       *
       * **Estaba solo en las pantallas y en las acciones, no acá**, y esa era
       * la única puerta de la aplicación por la que los roles no pasaban: el
       * `proxy` separa por sección mirando la ruta y su matcher nunca incluyó
       * `/api`, así que cualquier sesión de gestión valía lo mismo en las
       * rutas. Alguien de Facturación se bajaba el historial entero de piezas,
       * entregas y aprobaciones de un cliente con escribir la dirección.
       */
      secciones: Seccion[];
    };

/**
 * Autoriza un archivo **para quien lo pide**, y de paso devuelve sus datos.
 *
 * El segundo parámetro no es opcional a propósito. Antes la pregunta era «¿este
 * archivo cuelga de *algún* cliente habilitado?», y con esa respuesta se servía
 * el original a cualquiera: bastaba con conocer un identificador de Drive —que
 * lo ve todo aquel a quien le compartieron la carpeta— para bajarse el archivo
 * sin haber escrito nunca una clave. Y un cliente legítimo se bajaba los
 * archivos de otro.
 *
 * Que la firma exija saber quién pregunta hace que la próxima ruta que sirva
 * bytes no pueda olvidarse: no compila sin decirlo.
 *
 * Devuelve los datos en vez de un booleano porque quien autoriza ya tuvo que
 * pedírselos a Google, y hacer que el llamador los pida de nuevo sería pagar
 * dos viajes de red por cada imagen.
 */
/** Lo que Drive contesta cuando algo es una carpeta y no un archivo. */
const CARPETA_DE_DRIVE = "application/vnd.google-apps.folder";

export async function archivoAutorizado(
  fileId: string,
  quien: QuienPide
): Promise<MetadatosArchivo | null> {
  return (await autorizar(fileId, quien, false))?.archivo ?? null;
}

/**
 * Lo mismo, y además **de qué sección es**: si el camino pasa por «Facturas».
 *
 * Es lo que preguntan las rutas que sirven bytes del lado de la agencia —lo
 * que se cobra es otra sección—, y se preguntaba con una segunda subida entera
 * por Drive, `pasaPorFacturas`, después de terminar la primera. Ahora es una
 * sola: la misma subida sigue hasta arriba y anota si pasó por ahí.
 *
 * Del lado del cliente `deFacturas` es siempre `false`: «Facturas» ya le corta
 * el camino, así que lo que llega hasta acá no es una factura.
 */
export async function archivoAutorizadoConSeccion(
  fileId: string,
  quien: QuienPide
): Promise<{ archivo: MetadatosArchivo; deFacturas: boolean } | null> {
  return autorizar(fileId, quien, quien.tipo === "agencia");
}

/**
 * Si esta carpeta está del lado de «Facturas».
 *
 * **Es la misma pregunta que `archivoAutorizadoConSeccion` contesta para un
 * archivo**, y existe porque la separación de «Facturas» llegaba solo a los
 * bytes: las lecturas de carpeta —el árbol, la historia— comprobaban «¿es de
 * un cliente mío?» y nada más, así que alguien sin la sección «Facturas»
 * listaba los nombres de las facturas de sus clientes con sus fechas y sus
 * enlaces de Drive. Las miniaturas y la descarga sí estaban cortadas, de modo
 * que la pantalla quedaba mostrando la lista con los recuadros rotos.
 *
 * Mira la carpeta **y** lo que tiene arriba: «Facturas» misma y cualquier cosa
 * que cuelgue de ella cuentan igual.
 *
 * Contesta `false` si la carpeta no cuelga de ninguna de esas raíces —no es
 * suya, y eso lo contesta quien llama—, y **relanza** si Drive no contesta: sin
 * saber de qué lado está, callar sería abrir.
 */
export async function cuelgaDeFacturas(
  carpetaId: string,
  raices: string[]
): Promise<boolean> {
  const { llega, porFacturas } = await subir([carpetaId], raices, {
    escondido: null,
    hastaArriba: true,
  });
  return llega && porFacturas;
}

async function autorizar(
  fileId: string,
  quien: QuienPide,
  conSeccion: boolean
): Promise<{ archivo: MetadatosArchivo; deFacturas: boolean } | null> {
  const deLaAgencia = quien.tipo === "agencia";
  if (!deLaAgencia && !quien.raiz) return null;

  try {
    // El archivo y lo escondido, a la vez: ninguno necesita al otro. Lo
    // escondido se lee una sola vez y vale para el archivo y para cada escalón
    // del camino. La agencia no lo necesita: ve todo.
    const [archivo, ajustes] = await Promise.all([
      metadatosArchivo(fileId),
      deLaAgencia ? null : lectorDeAjustes(),
    ]);
    const escondido = ajustes ? (id: string) => !ajustes(id).visible : null;

    // **Una carpeta no es un archivo.** Pedir una por esta puerta llegaba
    // hasta el final y reventaba al intentar descargarla: un 502 donde tenía
    // que haber un «no encontrado». Además contestaba distinto según el id
    // fuera de una carpeta del cliente o de cualquier otra cosa, que es una
    // forma de contar qué existe adentro sin mostrarlo.
    if (archivo.mimeType === CARPETA_DE_DRIVE) return null;

    // **Lo que está en la papelera ya no está.** Pedido por identificador,
    // Drive lo sigue contestando con sus carpetas madre intactas, y se servía
    // hasta que se vaciara: un archivo subido por error a otro cliente y
    // tirado seguía bajándose con el link viejo. Tampoco para la agencia: lo
    // tirado no es trabajo de nadie.
    if (archivo.trashed) return null;

    // El archivo en sí puede estar escondido aunque su carpeta se muestre.
    if (escondido?.(fileId)) return null;

    const raices = quien.tipo === "agencia" ? quien.raices : (quien.raices ?? [quien.raiz]);
    const { llega, porFacturas } = await subir(archivo.parents ?? [], raices, {
      escondido,
      hastaArriba: conSeccion,
    });
    return llega ? { archivo, deFacturas: conSeccion && porFacturas } : null;
  } catch {
    return null;
  }
}

/**
 * Quién está pidiendo esto, mirando sus galletas.
 *
 * `null` es «nadie»: no hay sesión de cliente ni de agencia. Es la única
 * respuesta que no sirve para abrir nada, y es la de alguien que escribió una
 * dirección sin haber entrado por ninguna puerta.
 */
/** La agencia, si trae su galleta. Es una firma y no toca Drive. */
async function comoAgencia(galletas: Galletas): Promise<QuienPide | null> {
  const sesion = await quienLleva(galletas.get(GALLETA_DE_GESTION)?.value);
  if (!sesion) return null;
  // Las raíces salen del alcance de esa persona. Con `"todos"` son las de
  // todos los clientes, que es lo que era antes para cualquiera.
  const administradas = await carpetasAdministradas();
  return {
    tipo: "agencia",
    raices: recortaA(
      sesion.clientes,
      administradas.map((id) => ({ id }))
    ).map((c) => c.id),
    secciones: sesion.secciones,
  };
}

/** El cliente, si entró por su link. */
async function comoCliente(galletas: Galletas): Promise<QuienPide | null> {
  // Quien entró por el link de una carpeta ve esa carpeta: su raíz es la
  // carpeta, no el cliente entero.
  const entrada = await entradaDe(galletas);
  if (!entrada) return null;
  const raiz = entrada.carpeta ?? entrada.cliente.id;
  return { tipo: "cliente", raiz, raices: entrada.carpetas ?? [raiz] };
}

/** Lo que hace falta para leer una galleta, sin depender de cómo se leyó. */
type Galletas = { get(nombre: string): { value: string } | undefined };

/**
 * Quién sirve cada ruta de `/api`.
 *
 * **Se declara por ruta y en su propio archivo, al lado de lo que protege.**
 * Es la forma de que la separación por sección alcance también a las rutas:
 * el `proxy` la aplica mirando la dirección, y su matcher cubre `/gestion` y
 * `/diagnostico` pero no `/api`, así que ahí la decisión tiene que viajar con
 * la ruta.
 *
 * Las dos mitades se escriben aparte porque son dos preguntas distintas y
 * ninguna se puede deducir de la otra: hay rutas que sirven a los dos lados
 * —un archivo lo baja el cliente y también la agencia—, una que es solo de la
 * agencia —el historial en CSV— y una que es solo del cliente —el sondeo de la
 * conversación, que del lado de la agencia va por una acción—.
 */
export type Puerta = {
  /**
   * Qué secciones de gestión entran. `null` es «la agencia no entra por acá».
   *
   * Nunca es «todas»: una lista vacía o un `null` son decisiones, y escribir la
   * lista obliga a pensar de qué sección es lo que esta ruta devuelve.
   */
  agencia: readonly Seccion[] | null;
  /** Si entra quien vino por el link del portal. */
  cliente: boolean;
};

/**
 * Quién pide, **ya comprobado contra la puerta de esta ruta**.
 *
 * `null` es «acá no entra»: no hay galleta de ninguno de los dos lados, o la
 * hay y esa ruta no es para esa sección. Quien la llama contesta 404 sin
 * distinguir los casos, que es lo que evita contarle a alguien qué existe del
 * otro lado de una puerta que no puede abrir.
 *
 * **Es la única forma de saber quién pide.** `quienPide` quedó adentro de este
 * módulo a propósito: mientras fue pública, una ruta podía preguntar «¿quién
 * es?» y olvidarse de «¿le toca?» —y las cuatro se olvidaron—. Ahora no hay
 * manera de preguntar lo primero sin contestar lo segundo, porque la sección es
 * un argumento y no una llamada aparte que alguien tiene que acordarse de
 * escribir.
 */
export async function quienPideEn(
  galletas: Galletas,
  puerta: Puerta
): Promise<QuienPide | null> {
  return quienPasa(galletas, puerta, async () => true);
}

/**
 * Lo mismo, para una ruta que sirve los datos de **un** cliente.
 *
 * Junta las dos preguntas que si no habría que acordarse de hacer por separado
 * en cada ruta: **¿esta puerta es para vos?** y **¿este cliente es tuyo?**. La
 * segunda se contestaba a mano y distinto en cada lado —una comparaba contra
 * las raíces, la otra leía la galleta del portal—, que es la forma en que dos
 * respuestas a la misma pregunta se separan con el tiempo.
 */
export async function quienPideDe(
  clienteId: string,
  galletas: Galletas,
  puerta: Puerta
): Promise<QuienPide | null> {
  return quienPasa(galletas, puerta, async (quien) =>
    quien.tipo === "agencia"
      ? quien.raices.includes(clienteId)
      : entroAlCliente(clienteId, galletas)
  );
}

/**
 * La primera de las dos identidades que pasa por esta puerta.
 *
 * **Un navegador puede traer las dos galletas**: alguien del equipo que abre
 * el portal de un cliente con su clave —para ver lo que ve él— tiene la de
 * gestión y la del portal. Se miraba solo la de la agencia, y si la ruta no era
 * para la agencia contestaba «no encontrado» sin probar la otra: la
 * conversación del portal aparecía vacía, y el sondeo fallaba en silencio cada
 * pocos segundos. Ahora se prueba cada una con su propia regla, y pasa la
 * primera que corresponda. Ninguna abre más que antes: cada una se comprueba
 * entera, igual que si viniera sola.
 */
async function quienPasa(
  galletas: Galletas,
  puerta: Puerta,
  alcanza: (quien: QuienPide) => Promise<boolean>
): Promise<QuienPide | null> {
  // Primero la agencia: es una firma y no toca Drive. Buscar el cliente
  // recorre sus carpetas, y sería trabajo tirado cuando quien mira es el equipo.
  if (puerta.agencia) {
    const agencia = await comoAgencia(galletas);
    if (
      agencia?.tipo === "agencia" &&
      puerta.agencia.some((s) => agencia.secciones.includes(s)) &&
      (await alcanza(agencia))
    ) {
      return agencia;
    }
  }
  if (puerta.cliente) {
    const cliente = await comoCliente(galletas);
    if (cliente && (await alcanza(cliente))) return cliente;
  }
  return null;
}

/**
 * Si algo —carpeta o archivo— es una de estas raíces o cuelga de alguna.
 *
 * Es para gestión, y por eso **no** respeta lo escondido: la agencia tiene que
 * poder volver a prender lo que apagó. Era `esDeAlgunCliente` —que ya no
 * existe y miraba todos los clientes— con las raíces elegidas por quien
 * pregunta: la gestión pasa **sus** clientes, no todos, para que alguien
 * acotado a dos clientes no pueda esconder o mostrar cosas de un tercero
 * sabiendo el identificador.
 */
export async function cuelgaDeAlguna(id: string, raices: string[]): Promise<boolean> {
  if (raices.includes(id)) return true;

  try {
    const { parents } = await metadatosArchivo(id);
    return (await subir(parents ?? [], raices, { escondido: null })).llega;
  } catch {
    return false;
  }
}

/**
 * El camino desde algo hasta la carpeta del cliente, de abajo hacia arriba.
 *
 * `["archivo", "Semana 1", "Septiembre", "<cliente>"]`. Devuelve una lista
 * vacía si no cuelga de esa raíz.
 *
 * Existe para la herencia: el plazo y quién lleva un trabajo se ponen en
 * cualquier escalón y valen para todo lo de abajo. Mientras la estructura tuvo
 * dos niveles alcanzaba con mirar la carpeta y el cliente; ahora que puede
 * haber subcarpetas adentro de subcarpetas, mirar solo dos escalones se saltea
 * al del medio —justamente donde suele estar puesto quién lo lleva—.
 *
 * Sube por **un** camino: el primero que llegue. En Drive una cosa puede tener
 * varias madres, pero heredar de dos lugares a la vez no significa nada, así
 * que se toma uno y se avisa con el orden en que Drive los devuelve.
 */
export async function cadenaHasta(id: string, raiz: string): Promise<string[]> {
  if (id === raiz) return [raiz];

  const vistas = new Set<string>([id]);
  let camino: string[] = [id];
  let actual = id;

  for (let nivel = 0; nivel < NIVELES; nivel++) {
    let padres: string[];
    try {
      padres = (await nodo(actual)).padres;
    } catch {
      return [];
    }

    if (padres.includes(raiz)) return [...camino, raiz];

    const seguir = padres.find((p) => !vistas.has(p));
    if (!seguir) return [];

    vistas.add(seguir);
    camino = [...camino, seguir];
    actual = seguir;
  }

  return [];
}
