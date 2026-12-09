// Acceso a Google Drive con la cuenta de servicio.
// Todo esto corre SOLO en el servidor: la llave nunca llega al navegador.

import crypto from "node:crypto";
import { credencialesDeGoogle } from "@/lib/entorno";
import { urlConTamano } from "@/lib/miniaturas";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE = "https://www.googleapis.com/drive/v3";

const b64url = (b: crypto.BinaryLike) =>
  Buffer.from(b as never)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/**
 * El token dura una hora; lo guardamos en memoria para no pedirlo en cada
 * pantalla.
 *
 * **Se guarda la promesa, no el token.** Guardando el valor, la caché recién
 * existe cuando Google contestó: un arranque en frío con doce miniaturas
 * dispara doce pedidos de token a la vez, porque ninguno encuentra escrito lo
 * que otro todavía está esperando. Con la promesa, el primero abre el viaje y
 * los otros once se cuelgan del mismo.
 */
let cache: { token: Promise<string>; vence: number } | null = null;

/**
 * Tira el token guardado.
 *
 * Hace falta porque el token puede morir **antes** de la hora: si se rota o se
 * revoca la llave de servicio, el guardado sigue pareciendo válido y toda la
 * aplicación falla hasta que venza solo. Se llama ante un 401, que es Google
 * diciendo exactamente eso.
 */
function olvidarElToken(): void {
  cache = null;
}

function tokenDeGoogle(): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  if (cache && cache.vence > ahora + 60) return cache.token;

  // Si el pedido falla, la promesa rota no puede quedar guardada: dejaría toda
  // la aplicación fallando sobre el mismo error hasta que venciera.
  const pedido = pedirToken().catch((e) => {
    olvidarElToken();
    throw e;
  });
  cache = { token: pedido, vence: ahora + 3500 };
  return pedido;
}

async function pedirToken(): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  const { email, llave } = credencialesDeGoogle();

  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: email,
      scope: "https://www.googleapis.com/auth/drive",
      aud: TOKEN_URL,
      iat: ahora,
      exp: ahora + 3600,
    })
  );
  const firma = b64url(
    crypto.createSign("RSA-SHA256").update(`${header}.${claims}`).sign(llave)
  );

  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${firma}`,
    }),
    signal: AbortSignal.timeout(ESPERA_MS),
  });

  const data = await r.json();
  if (!r.ok) throw new Error("Google rechazó la autenticación: " + JSON.stringify(data));

  // **Se comprueba que haya token de verdad.** Un 200 con un cuerpo raro
  // guardaba `undefined` y dejaba casi una hora de pedidos firmados
  // «Bearer undefined», que fallan sin decir por qué.
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Google contestó sin token: " + JSON.stringify(data));
  }
  return data.access_token;
}

/**
 * Cuánto se espera a Google antes de dar por perdido un pedido.
 *
 * Sin esto no había ningún límite: un socket colgado dejaba la petición
 * esperando hasta que la plataforma la matara, y del otro lado alguien mirando
 * una rueda que no termina nunca.
 */
const ESPERA_MS = 20_000;

/**
 * Cuántos pedidos a Drive viajan a la vez, como mucho.
 *
 * **Sin tope, una pantalla grande era una ráfaga.** El tablero lista cada
 * carpeta de cada cliente, el portal pide los comentarios de cada vuelta de
 * cada pieza, y todo sale con `Promise.all`: cientos de pedidos en el mismo
 * instante. Google contesta eso con 429 —o con un 403 «rateLimitExceeded»—, y
 * esos fallos se veían como carpetas vacías o piezas que no estaban. Doce a la
 * vez alcanza para que una pantalla no espere en fila y no despierta el límite.
 */
const A_LA_VEZ = 12;

let enVuelo = 0;
const enEspera: Array<() => void> = [];

/** Espera un lugar entre los `A_LA_VEZ`. Hay que devolverlo con `soltarLugar`. */
function tomarLugar(): Promise<void> {
  if (enVuelo < A_LA_VEZ) {
    enVuelo++;
    return Promise.resolve();
  }
  // El lugar pasa de mano directo: `enVuelo` no baja y vuelve a subir, así
  // nadie que llegue en el medio se cuela delante de la fila.
  return new Promise((listo) => enEspera.push(listo));
}

function soltarLugar(): void {
  const siguiente = enEspera.shift();
  if (siguiente) siguiente();
  else enVuelo--;
}

/** Cuántas veces se vuelve a intentar un pedido que Google frenó o no pudo atender. */
const REINTENTOS = 2;

/**
 * Lo más que se espera para reintentar. Si Google pide más con `Retry-After`,
 * no se reintenta: una pantalla colgada medio minuto es peor que decir que
 * Drive no contestó.
 */
const ESPERA_MAXIMA_MS = 8_000;

/** Los motivos con los que Drive dice «frená», cuando lo dice con un 403. */
const LIMITES = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);

/**
 * Si el cuerpo de un error de Drive dice que es por límite de uso.
 *
 * **Un 403 de Drive quiere decir dos cosas muy distintas**: «no tenés permiso
 * sobre esto» y «estás pidiendo demasiado rápido». La diferencia está en el
 * motivo, adentro del cuerpo.
 */
export function esPorLimite(cuerpo: unknown): boolean {
  const errores = (cuerpo as { error?: { errors?: Array<{ reason?: unknown }> } } | null)?.error
    ?.errors;
  return Array.isArray(errores) && errores.some((e) => LIMITES.has(String(e?.reason)));
}

/** Si vale la pena volver a intentar: Google frenó o tuvo un problema suyo. */
async function hayQueReintentar(r: Response): Promise<boolean> {
  if (r.status === 429 || r.status >= 500) return true;
  if (r.status !== 403) return false;
  // Se lee una copia: si no es por límite, quien llamó lee el original.
  return esPorLimite(await r.clone().json().catch(() => null));
}

/**
 * Cuánto esperar antes del reintento `n` (desde 0), o `null` si no conviene.
 *
 * Si Google dice cuánto con `Retry-After`, eso. Si no, **creciendo y con algo
 * de azar**: medio segundo, un segundo, y un poco más para cada uno, así los
 * pedidos frenados juntos no vuelven todos en el mismo instante a chocar
 * contra el mismo límite.
 */
function esperaParaReintentar(r: Response, n: number): number | null {
  const dicho = r.headers.get("retry-after");
  if (dicho) {
    const segundos = Number(dicho);
    const ms = Number.isFinite(segundos)
      ? segundos * 1000
      : Date.parse(dicho) - Date.now();
    if (Number.isFinite(ms)) return ms > ESPERA_MAXIMA_MS ? null : Math.max(0, ms);
  }
  return 500 * 2 ** n + Math.random() * 250;
}

/**
 * Un pedido a Drive, firmado.
 *
 * Junta lo que cada llamada repetía o se olvidaba: poner el token, ponerle un
 * límite de tiempo, **volver a intentar una vez si Google contesta 401**
 * —tirando antes el token guardado; sin eso, rotar la llave de servicio
 * rompía la aplicación entera hasta que el token venciera solo—, **no tener
 * más de `A_LA_VEZ` pedidos en el aire**, y **reintentar lo que Google frenó**
 * (429, 5xx, 403 por límite) con espera creciente. Está acá, en el único
 * lugar por donde pasa todo, para que ninguna pantalla nueva pueda olvidarlo.
 */
async function aDrive(
  url: string,
  init: RequestInit = {},
  /**
   * Sin límite de tiempo.
   *
   * Para bajar un archivo: el límite de `fetch` alcanza también al cuerpo, y
   * un archivo de diseño de trescientos megas por una conexión lenta tarda más
   * que cualquier número razonable para una consulta. Cortarlo a los veinte
   * segundos sería romper justo lo que DECISIONES prometió que iba a andar.
   */
  sinLimite = false
): Promise<Response> {
  const firmado = async () =>
    fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: "Bearer " + (await tokenDeGoogle()) },
      ...(sinLimite ? {} : { signal: AbortSignal.timeout(ESPERA_MS) }),
    });

  // **El lugar se tiene mientras se espera la respuesta, no el cuerpo.** Un
  // archivo de cientos de megas se baja después, por su caño: retener el
  // lugar todo ese tiempo dejaría a la pantalla entera esperando una descarga.
  const pedir = async () => {
    await tomarLugar();
    try {
      const r = await firmado();
      if (r.status !== 401) return r;
      olvidarElToken();
      return await firmado();
    } finally {
      soltarLugar();
    }
  };

  for (let n = 0; ; n++) {
    const r = await pedir();
    if (n >= REINTENTOS || !(await hayQueReintentar(r))) return r;
    const espera = esperaParaReintentar(r, n);
    if (espera === null) return r;
    // Lo que no se va a leer se suelta, para no dejar la conexión colgada.
    await r.body?.cancel().catch(() => undefined);
    // Se espera **sin** ocupar lugar: el que está esperando no viaja.
    await new Promise((listo) => setTimeout(listo, espera));
  }
}

/**
 * Memoria corta de lo que Drive contestó.
 *
 * **Es lo que hace que la aplicación no se sienta lenta.** Cada listado es un
 * viaje a Google de dos o tres décimas, y las pantallas repiten las mismas
 * preguntas todo el tiempo: pasar de Clientes al Tablero y volver le
 * preguntaba a Google exactamente lo mismo tres veces. Con esto, la segunda
 * vez es instantánea.
 *
 * **Dos minutos, y por qué ese número.** Es el equilibrio entre dos cosas que
 * se contradicen: que moverse por la aplicación sea inmediato, y que un
 * archivo recién subido a Drive aparezca sin tener que esperar. Empezó en medio
 * minuto; se subió a dos porque cada viaje a Drive es de un par de décimas y
 * repetirlos era lo que hacía que abrir una carpeta o pasar de pantalla se
 * sintiera lento. Dos minutos cubren de sobra el ir y venir de una sesión de
 * trabajo, y el precio es que un archivo subido **afuera**, directo en Drive,
 * puede tardar hasta ese tanto en aparecer.
 *
 * Lo que la aplicación misma cambia en Drive no espera: `moverArchivo` borra
 * esta memoria. Lo único que puede tardar hasta dos minutos es lo que se hizo
 * **afuera**, en Drive, que es donde no podemos enterarnos.
 */
const RECUERDO_MS = 2 * 60 * 1000;

/**
 * **Medio minuto para lo que se usa para autorizar.** Los datos de un archivo
 * —sus carpetas madre— deciden si un cliente puede bajarlo (`permisos.ts`), y
 * mover algo afuera, en Drive, no avisa. Con dos minutos, una carpeta pasada
 * de un cliente a otro se le seguía sirviendo al de antes ese tanto. Además
 * `olvidarDrive` limpia solo la memoria de esta instancia: en internet hay
 * varias, y lo único que las pone de acuerdo es que lo recordado venza pronto.
 * Los listados siguen en dos minutos: muestran, no autorizan.
 */
const RECUERDO_PARA_AUTORIZAR_MS = 30 * 1000;

const recordado = new Map<string, { valor: Promise<unknown>; vence: number }>();

/**
 * **Guarda la promesa, no el resultado**, y esa diferencia es la que hacía que
 * esto no sirviera para lo que fue escrito.
 *
 * El comentario de arriba dice que una pantalla con doce miniaturas pregunta
 * doce veces por la misma carpeta. Es cierto, pero el navegador dispara las
 * doce **a la vez**: guardando el resultado, la caché recién se escribe cuando
 * la primera vuelve, y para entonces las otras once ya salieron. Se hacían los
 * doce viajes igual, por cada nivel del árbol. Guardando la promesa, las once
 * que llegan después se cuelgan de la que ya está en el aire.
 */
function conMemoria<T>(
  clave: string,
  traer: () => Promise<T>,
  duracion = RECUERDO_MS
): Promise<T> {
  const ahora = Date.now();
  const guardado = recordado.get(clave);
  if (guardado && guardado.vence > ahora) return guardado.valor as Promise<T>;

  // Lo que falla no se recuerda: un error guardado medio minuto convierte un
  // tropiezo de red en media pantalla rota.
  const pedido = traer().catch((e) => {
    recordado.delete(clave);
    throw e;
  });
  recordado.set(clave, { valor: pedido, vence: ahora + duracion });
  barrerLoVencido(ahora);
  return pedido;
}

/**
 * Saca lo que ya venció.
 *
 * Las claves son una por archivo de Drive visto, y sin esto el mapa solo
 * crecía: en el modo local, que es un proceso que queda prendido todo el día,
 * no lo vaciaba nada salvo mover o renombrar algo.
 *
 * **Como mucho una vez cada `CADA_CUANTO_BARRER_MS`.** Pasados los quinientos
 * se barría en cada escritura: con el mapa lleno de cosas vigentes, cada
 * pedido nuevo recorría el mapa entero para no sacar nada, y una pantalla con
 * cientos de archivos pagaba cientos de recorridos.
 */
const CADA_CUANTO_BARRER_MS = 30 * 1000;
let proximoBarrido = 0;

function barrerLoVencido(ahora: number): void {
  if (recordado.size < 500 || ahora < proximoBarrido) return;
  proximoBarrido = ahora + CADA_CUANTO_BARRER_MS;
  for (const [clave, guardado] of recordado) {
    if (guardado.vence <= ahora) recordado.delete(clave);
  }
}

/**
 * Lo que hay que olvidar además de esto, cuando algo cambió en Drive.
 *
 * **`permisos.ts` tiene su propia memoria de qué carpeta cuelga de cuál**, y
 * `olvidarDrive` no la tocaba: esconder una carpeta o mover un archivo seguía
 * dejando pasar al cliente por el camino viejo hasta que esa memoria venciera. No se puede importar desde acá —sería un
 * círculo—, así que quien tenga memoria propia la anota en esta lista.
 */
const otrasMemorias: Array<() => void> = [];

export function alOlvidarDrive(limpiar: () => void): void {
  otrasMemorias.push(limpiar);
}

/**
 * Olvida lo recordado de Drive.
 *
 * Se llama cuando la aplicación misma movió algo: esperar medio minuto para
 * ver el efecto de algo que uno acaba de hacer es peor que el viaje que se
 * ahorra.
 */
export function olvidarDrive(): void {
  recordado.clear();
  for (const limpiar of otrasMemorias) limpiar();
}

export type ArchivoDrive = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  /** Cambia cuando el archivo se modifica. Sirve para invalidar caches. */
  modifiedTime?: string;
  /** Cuándo se subió a Drive. No cambia aunque después lo toquen. */
  createdTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
};

/**
 * Todas las páginas de un listado de Drive.
 *
 * **Drive devuelve de a cien y no avisa.** Sin esto, una carpeta con ciento
 * veinte archivos mostraba cien y los otros veinte no existían para la
 * aplicación: ni en el portal, ni en el tablero, ni para entregar. Se pide de
 * a mil —el máximo— y se sigue mientras Drive diga que hay más.
 */
async function todasLasPaginas<T>(
  urlSinPagina: string,
  queNoHay = "error desconocido"
): Promise<T[]> {
  const salida: T[] = [];
  let pagina: string | undefined;

  do {
    const url = pagina ? `${urlSinPagina}&pageToken=${encodeURIComponent(pagina)}` : urlSinPagina;
    const r = await aDrive(url);
    const data = await r.json();
    if (!r.ok) throw new Error("Drive: " + (data.error?.message ?? queNoHay));
    salida.push(...((data.files ?? []) as T[]));
    pagina = typeof data.nextPageToken === "string" && data.nextPageToken ? data.nextPageToken : undefined;
  } while (pagina);

  return salida;
}


// Lista los archivos de una carpeta, ordenados por nombre.
// Las miniaturas vienen con la respuesta y caducan en horas: no se guardan.
export async function listarCarpeta(folderId: string): Promise<ArchivoDrive[]> {
  return conMemoria(`listar:${folderId}`, () => pedirListado(folderId));
}

async function pedirListado(folderId: string): Promise<ArchivoDrive[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const fields = encodeURIComponent(
    "nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,thumbnailLink,webViewLink)"
  );
  const url = `${DRIVE}/files?q=${q}&fields=${fields}&orderBy=name&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  return todasLasPaginas<ArchivoDrive>(url);
}

const CARPETA = "application/vnd.google-apps.folder";

export type CarpetaDrive = {
  id: string;
  name: string;
  /** Para abrirla en Drive. Solo sirve a quien ya tenga acceso desde Google. */
  webViewLink?: string;
  modifiedTime?: string;
};

/**
 * Las carpetas de trabajo que hay adentro de la del cliente.
 *
 * Es la lista que la agencia arma en Drive —«Logos», «Calendario septiembre»,
 * «Banners»— y que después elige mostrar o no.
 *
 * **Sale del mismo listado que los archivos, filtrado acá.** Se le pedía a
 * Google aparte, con el tipo en la consulta, para no traer archivos de más.
 * Pero casi siempre que se pregunta por las subcarpetas de algo se pregunta
 * también por sus archivos —el árbol, el tablero y el portal cuentan las dos
 * cosas de cada carpeta—, y eran dos viajes a Drive por carpeta donde alcanza
 * con uno. Con el listado recordado, la segunda pregunta no cuesta nada. El
 * orden es el mismo: los dos se piden por nombre.
 */
export async function subcarpetasDe(folderId: string): Promise<CarpetaDrive[]> {
  return (await listarCarpeta(folderId))
    .filter((f) => f.mimeType === CARPETA)
    .map((f) => ({
      id: f.id,
      name: f.name,
      webViewLink: f.webViewLink,
      modifiedTime: f.modifiedTime,
    }));
}

/**
 * Las carpetas que alguien le compartió al robot.
 *
 * Es la lista de clientes: el robot no tiene Drive propio, así que todo lo que
 * ve es algo que alguien decidió compartirle. Se piden solo carpetas —un
 * archivo suelto compartido por error no es un cliente—.
 */
export async function carpetasCompartidas(): Promise<CarpetaDrive[]> {
  return conMemoria("compartidas", pedirCompartidas);
}

async function pedirCompartidas(): Promise<CarpetaDrive[]> {
  const q = encodeURIComponent(
    `sharedWithMe and mimeType = '${CARPETA}' and trashed=false`
  );
  const fields = encodeURIComponent("nextPageToken,files(id,name,webViewLink,modifiedTime)");
  const url = `${DRIVE}/files?q=${q}&fields=${fields}&orderBy=name&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  return todasLasPaginas<CarpetaDrive>(url);
}

/** Los archivos de una carpeta, sin las subcarpetas. */
export async function archivosDe(folderId: string): Promise<ArchivoDrive[]> {
  const todo = await listarCarpeta(folderId);
  return todo.filter((f) => f.mimeType !== CARPETA);
}

/** Nombre y link de una carpeta puntual. */
export async function datosDeCarpeta(folderId: string): Promise<CarpetaDrive> {
  return conMemoria(`carpeta:${folderId}`, () => pedirDatosDeCarpeta(folderId));
}

async function pedirDatosDeCarpeta(folderId: string): Promise<CarpetaDrive> {
  const fields = encodeURIComponent("id,name,webViewLink,modifiedTime");
  const url = `${DRIVE}/files/${encodeURIComponent(folderId)}?fields=${fields}&supportsAllDrives=true`;

  const r = await aDrive(url);
  const data = await r.json();
  if (!r.ok) throw new Error("Drive: " + (data.error?.message ?? "no encontré la carpeta"));
  return data;
}

// Mueve un archivo de una carpeta a otra. Es lo único que escribimos en Drive.
export async function moverArchivo(fileId: string, desde: string, hacia: string) {
  // Lo recordado quedó viejo en el momento en que esto cambia algo.
  olvidarDrive();
  const url = `${DRIVE}/files/${fileId}?addParents=${hacia}&removeParents=${desde}&fields=id,name,parents&supportsAllDrives=true`;
  try {
    const r = await aDrive(url, { method: "PATCH" });
    const data = await r.json();
    if (!r.ok) throw new Error("Drive: " + (data.error?.message ?? "no pude mover el archivo"));
    return data;
  } finally {
    // **Y otra vez al terminar.** Lo que otra pantalla leyó mientras el PATCH
    // viajaba es el estado de antes, y quedaba recordado medio minuto: la
    // aplicación contradecía lo que acababa de hacer.
    olvidarDrive();
  }
}


export type MetadatosArchivo = {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  thumbnailLink?: string;
  modifiedTime?: string;
  createdTime?: string;
  webViewLink?: string;
  /**
   * Si está en la papelera de Drive.
   *
   * Pedido por identificador, Drive contesta igual por lo que está en la
   * papelera —con sus carpetas madre intactas—, así que sin esto lo tirado se
   * seguía autorizando y sirviendo hasta que se vaciara.
   */
  trashed?: boolean;
};

// Datos de un archivo puntual, incluidas las carpetas que lo contienen.
// Los `parents` son lo que permite verificar que el pedido sea legítimo.
export async function metadatosArchivo(fileId: string): Promise<MetadatosArchivo> {
  return conMemoria(`archivo:${fileId}`, () => pedirMetadatos(fileId), RECUERDO_PARA_AUTORIZAR_MS);
}

async function pedirMetadatos(fileId: string): Promise<MetadatosArchivo> {
  const fields = encodeURIComponent(
    "id,name,mimeType,parents,thumbnailLink,modifiedTime,createdTime,webViewLink,trashed"
  );
  const url = `${DRIVE}/files/${encodeURIComponent(fileId)}?fields=${fields}&supportsAllDrives=true`;

  const r = await aDrive(url);
  const data = await r.json();
  if (!r.ok) {
    const error = new Error("Drive: " + (data.error?.message ?? "no encontré el archivo"));
    // El código viaja con el error: «no está» y «no contestó» piden cosas
    // distintas a quien pregunta (ver `esQueNoEsta`). Y si el 403 es por
    // límite, también: eso es «no contestó», no «no está».
    Object.assign(error, { estado: r.status, porLimite: esPorLimite(data) });
    throw error;
  }
  return data;
}

/**
 * Si un error de Drive dice que el archivo no existe (o ya no es nuestro).
 *
 * **No es lo mismo que «Drive no contestó».** Tratar los dos igual hacía que un
 * tropiezo de la red escondiera piezas de una carpeta sin decir nada: la
 * persona salía a buscar un archivo que nunca se había ido.
 */
export function esQueNoEsta(error: unknown): boolean {
  const { estado, porLimite } = (error ?? {}) as { estado?: unknown; porLimite?: unknown };
  // **Un 403 por límite no es «no existe».** Es Google pidiendo que vayamos
  // más despacio; tomarlo por «no está» escondía la pieza de la carpeta, como
  // si alguien la hubiera borrado, justo en el momento de más carga.
  if (porLimite === true) return false;
  return estado === 404 || estado === 403;
}

/**
 * Un comentario dejado en Drive, encima del archivo.
 *
 * Es lo que pasa de verdad: alguien abre el PDF en Drive y escribe ahí, con
 * las herramientas de Google, señalando un pedazo del diseño. Eso existía y la
 * aplicación no se enteraba, así que la mitad de las devoluciones vivía en un
 * lado y la otra mitad en el otro.
 */
export type ComentarioDeDrive = {
  id: string;
  /** Quién lo escribió, como lo muestra Google. */
  quien: string;
  /**
   * Su dirección, si Google la da.
   *
   * **Suele no darla.** Drive la omite salvo que quien pregunta ya la pueda
   * ver por otro lado, así que esto no se puede dar por hecho: lo único
   * seguro es el nombre.
   */
  correo?: string;
  texto: string;
  /** ISO. */
  cuando: string;
  /** Alguien lo marcó como resuelto en Drive. */
  resuelto: boolean;
  /** El pedazo del archivo sobre el que se escribió, si lo hay. */
  sobre?: string;
  /**
   * En qué hoja del PDF se escribió, si Drive lo dice.
   *
   * Un comentario en la hoja 7 de un PDF de veinte, sin decir la hoja, manda a
   * buscarlo a mano por todo el archivo. Es dato de Drive: lo trae en `anchor`,
   * que es una cadena opaca y puede venir vacía o con otra forma.
   */
  hoja?: number;
  /** Lo que vino en `anchor`, tal cual. Para el diagnóstico. */
  ancla?: string;
  /** Las respuestas, en orden. */
  respuestas: Array<{ quien: string; texto: string; cuando: string }>;
};

/**
 * Los comentarios de un archivo de Drive.
 *
 * **Se leen, no se escriben.** La aplicación no contesta comentarios: si hay
 * que contestar, contesta una persona, en Drive o por el chat del portal.
 *
 * Nunca lanza, pero **distingue «ninguno» de «no se pudo leer»**: un archivo
 * sin comentarios da una lista vacía, y uno que Google no deja leer, o Drive
 * caído, da `null`. Se confundían, y quien copia los pedidos del cliente tomaba
 * un tropiezo de Google por «el cliente borró todo» y borraba lo ya copiado.
 */
export async function comentariosDeArchivo(
  fileId: string
): Promise<ComentarioDeDrive[] | null> {
  // **Con la misma memoria corta que los listados.** Desde que lo escrito en
  // Drive se pasa a la lista de cambios del cliente, esto se pregunta en cada
  // carga del portal y de la gestión, una vez por pieza: una carpeta de diez
  // piezas eran diez viajes a Google por pantalla. Medio minuto es lo mismo
  // que tarda en aparecer un archivo recién subido, así que un comentario
  // recién escrito no tarda más que eso.
  //
  // El fallo se lanza **adentro** de la memoria, que es lo único que hace que
  // no se recuerde: devuelto como valor, quedaba guardado medio minuto.
  return conMemoria(`comentarios:${fileId}`, async () => {
    const r = await leerComentarios(fileId);
    if (!r.ok) throw new Error(r.motivo);
    return r.comentarios;
  }).catch(() => null);
}

/**
 * Lo mismo, pero diciendo por qué falló.
 *
 * **«Ninguno» y «no me dejaron leer» se ven igual** desde afuera, y esa es la
 * peor clase de silencio: la pantalla queda idéntica y nadie se entera de que
 * el permiso está mal. Esta versión existe para el diagnóstico, que es el
 * lugar donde esa diferencia se tiene que poder ver.
 */
export async function leerComentarios(
  fileId: string
): Promise<
  { ok: true; comentarios: ComentarioDeDrive[] } | { ok: false; motivo: string }
> {
  try {
    // Drive v3 obliga a pedir los campos: sin esto contesta comentarios vacíos.
    const fields = encodeURIComponent(
      "nextPageToken," +
        "comments(id,content,createdTime,resolved,anchor," +
        "author(displayName,emailAddress)," +
        "quotedFileContent/value,replies(content,createdTime,author/displayName))"
    );
    const url =
      `${DRIVE}/files/${encodeURIComponent(fileId)}/comments` +
      `?fields=${fields}&pageSize=100&includeDeleted=false`;

    // **Todas las páginas, igual que `todasLasPaginas`.** Cien es el máximo
    // que Drive da por vez, y un PDF largo y muy comentado perdía en silencio
    // todo lo que pasara de ahí. Si una página falla, falla todo: media lista
    // presentada como entera es el mismo silencio que cortar en cien.
    const juntados: unknown[] = [];
    let pagina: string | undefined;
    do {
      const r = await aDrive(pagina ? `${url}&pageToken=${encodeURIComponent(pagina)}` : url);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        return {
          ok: false,
          motivo: String(data?.error?.message ?? `Google contestó ${r.status}`),
        };
      }
      if (Array.isArray(data?.comments)) juntados.push(...data.comments);
      pagina =
        typeof data?.nextPageToken === "string" && data.nextPageToken
          ? data.nextPageToken
          : undefined;
    } while (pagina);

    // Lo que contesta Google es tan poco confiable como cualquier cosa que
    // llegue por la red: se lee campo por campo y lo que no esté se completa.
    type Autor = { displayName?: unknown; emailAddress?: unknown };
    type Crudo = {
      id?: unknown;
      content?: unknown;
      createdTime?: unknown;
      resolved?: unknown;
      anchor?: unknown;
      author?: Autor;
      quotedFileContent?: { value?: unknown };
      replies?: unknown;
    };

    const quienEs = (a?: Autor) =>
      typeof a?.displayName === "string" && a.displayName ? a.displayName : "Alguien";

    const crudos = juntados as Crudo[];
    const comentarios = crudos.map((x) => ({
      id: String(x.id ?? ""),
      quien: quienEs(x.author),
      correo:
        typeof x.author?.emailAddress === "string" && x.author.emailAddress
          ? x.author.emailAddress
          : undefined,
      texto: String(x.content ?? ""),
      cuando: String(x.createdTime ?? ""),
      resuelto: x.resolved === true,
      hoja: typeof x.anchor === "string" ? hojaDelAncla(x.anchor) : undefined,
      ancla: typeof x.anchor === "string" && x.anchor ? x.anchor : undefined,
      sobre:
        typeof x.quotedFileContent?.value === "string" && x.quotedFileContent.value
          ? x.quotedFileContent.value
          : undefined,
      respuestas: (Array.isArray(x.replies) ? (x.replies as Crudo[]) : []).map((r2) => ({
        quien: quienEs(r2.author),
        texto: String(r2.content ?? ""),
        cuando: String(r2.createdTime ?? ""),
      })),
    }));

    return { ok: true, comentarios };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : "Drive no contestó." };
  }
}

/**
 * En qué hoja del PDF está anclado un comentario.
 *
 * **`anchor` es, por contrato, una cadena opaca**: Google dice que representa
 * una región del archivo y no promete ninguna forma. Hoy viene un JSON con la
 * hoja adentro; mañana puede venir otra cosa, y eso no puede romper la lectura
 * de comentarios entera.
 *
 * Por eso esto no interpreta la estructura: busca un número de hoja donde
 * suele estar y, si no lo encuentra, **no contesta nada**. Inventar una hoja
 * es peor que no decirla: manda a mirar la página equivocada con la misma
 * seguridad que si estuviera bien.
 */
export function hojaDelAncla(ancla: string): number | undefined {
  if (!ancla) return undefined;

  let dato: unknown;
  try {
    dato = JSON.parse(ancla);
  } catch {
    return undefined;
  }

  // Cualquier `{ page: 3 }` o `{ page: { n: 3 } }` que haya adentro, a
  // cualquier profundidad: lo que importa es el número, no dónde vive.
  let encontrada: number | undefined;

  const mirar = (v: unknown): void => {
    if (encontrada !== undefined || !v || typeof v !== "object") return;

    if (Array.isArray(v)) {
      for (const x of v) mirar(x);
      return;
    }

    for (const [clave, valor] of Object.entries(v as Record<string, unknown>)) {
      if (clave === "page" || clave === "pageNumber") {
        const n =
          typeof valor === "number"
            ? valor
            : valor && typeof valor === "object"
              ? (valor as Record<string, unknown>).n
              : undefined;
        // Las hojas se cuentan desde 1. Un cero es que se leyó otra cosa.
        if (typeof n === "number" && Number.isInteger(n) && n >= 1) {
          encontrada = n;
          return;
        }
      }
      mirar(valor);
    }
  };

  mirar(dato);
  return encontrada;
}

// Trae los bytes de una miniatura.
//
// Tiene que pasar por acá y no ir directo al navegador: Google devuelve 429
// cuando el pedido llega con cabecera `Referer`, o sea desde una página web.
// Pedida desde el servidor, sin `Referer`, responde siempre.
export async function bytesDeMiniatura(
  link: string,
  px: number
): Promise<{ bytes: ArrayBuffer; tipo: string }> {
  const url = urlConTamano(link, px);

  // **La dirección la dijo Drive, así que se mira a dónde apunta.** Va firmada
  // con la llave de servicio de la agencia: mandarla a cualquier host que
  // aparezca en `thumbnailLink` sería confiar en que Google nunca conteste
  // algo raro. Hoy son las suyas; esta línea hace que siga siendo así.
  if (!esDeGoogle(url)) {
    throw new Error("La miniatura no apunta a Google.");
  }

  const r = await aDrive(url);
  if (!r.ok) throw new Error(`Google devolvió ${r.status} al pedir la miniatura.`);

  return {
    bytes: await r.arrayBuffer(),
    tipo: r.headers.get("content-type") ?? "image/jpeg",
  };
}

/**
 * Abre el archivo original de Drive para pasárselo al navegador.
 *
 * Devuelve la respuesta cruda y no los bytes a propósito: un archivo de diseño
 * puede pesar cientos de megas, y cargarlo entero en memoria para después
 * reenviarlo es la forma más rápida de tumbar el servidor. Quien llame se
 * queda con `.body`, que es un caño, y lo conecta con la respuesta al cliente
 * sin que nada se junte en el medio.
 */
export async function abrirArchivo(fileId: string): Promise<Response> {
  const url = `${DRIVE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

  const r = await aDrive(url, {}, true);
  if (!r.ok) throw new Error(`Google devolvió ${r.status} al pedir el archivo.`);
  return r;
}

/** Si una dirección es de Google, mirando el host y no cómo empieza el texto. */
function esDeGoogle(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "googleusercontent.com" || host.endsWith(".googleusercontent.com")
      || host === "google.com" || host.endsWith(".google.com")
      || host === "googleapis.com" || host.endsWith(".googleapis.com");
  } catch {
    return false;
  }
}
