// La sonda del esquema: ¿la base de Supabase tiene lo que el código usa?
//
// **Que estén las variables no dice que la base esté lista.** El diagnóstico
// solo miraba eso, y una base a la que le faltaba pegar la 002 o la 003
// pasaba como sana: la aplicación arrancaba, leía bien, y fallaba al guardar
// —sin la columna `version` no hay cerrojo; sin `guardar_varios`, guardar el
// calendario o un plazo con lo que hereda da error—. Esto pregunta por cada
// pieza, sin escribir nada.
//
// Tiene su propio `fetch` con tope de tiempo, aparte de `enSupabase.ts`: una
// pantalla de diagnóstico no puede quedarse colgada esperando a la base que
// justamente está diagnosticando.

import { credenciales } from "@/lib/almacen/enSupabase";

export type Chequeo = {
  /** Qué se miró, para la pantalla: «La tabla y la columna version». */
  que: string;
  ok: boolean;
  /** Qué hacer si no anduvo, o qué se vio si anduvo. Sin datos de nadie. */
  detalle: string;
};

/** Cuánto se espera a Supabase en cada pregunta. */
const ESPERA_MS = 5000;

type Respuesta = { status: number; codigo?: string; mensaje?: string };

async function preguntar(
  ruta: string,
  init: RequestInit,
  hacer: typeof fetch
): Promise<Respuesta> {
  const cred = credenciales();
  if (!cred) return { status: 0, mensaje: "Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY." };
  const r = await hacer(`${cred.url}/rest/v1/${ruta}`, {
    ...init,
    headers: {
      apikey: cred.llave,
      Authorization: `Bearer ${cred.llave}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  if (r.ok) return { status: r.status };
  // PostgREST contesta con `{ code, message }`: el código dice qué falta.
  const cuerpo = (await r.json().catch(() => null)) as { code?: string; message?: string } | null;
  return { status: r.status, codigo: cuerpo?.code, mensaje: cuerpo?.message };
}

/** Lo que se le dice a quien mira cuando no se pudo ni preguntar. */
function sinRespuesta(que: string, error: unknown): Chequeo {
  const porTiempo = error instanceof Error && error.name === "TimeoutError";
  console.error(`[sonda] ${que}:`, error);
  return {
    que,
    ok: false,
    detalle: porTiempo
      ? `Supabase no contestó en ${ESPERA_MS / 1000} segundos.`
      : "No se pudo hablar con Supabase. El motivo está en los registros del servidor.",
  };
}

/** Tabla `documentos` y columna `version` (001 y 002). */
async function tablaYVersion(hacer: typeof fetch): Promise<Chequeo> {
  const que = "La tabla documentos y su columna version";
  try {
    const r = await preguntar("documentos?select=version&limit=1", { method: "GET" }, hacer);
    if (r.status >= 200 && r.status < 300) {
      return { que, ok: true, detalle: "Están (001 y 002 aplicadas)." };
    }
    console.error(`[sonda] ${que}: ${r.status} ${r.codigo ?? ""} ${r.mensaje ?? ""}`);
    // 42703: la columna no existe. PGRST205 / 42P01: la tabla no existe.
    if (r.codigo === "42703") {
      return { que, ok: false, detalle: "Falta la columna version: pegá 002_version.sql." };
    }
    if (r.codigo === "PGRST205" || r.codigo === "42P01" || r.status === 404) {
      return { que, ok: false, detalle: "Falta la tabla: pegá 001, 002 y 003, en orden." };
    }
    if (r.status === 401 || r.status === 403) {
      return { que, ok: false, detalle: "Supabase no aceptó la llave: revisá SUPABASE_SERVICE_KEY." };
    }
    return { que, ok: false, detalle: `Supabase contestó ${r.status}. El detalle está en los registros.` };
  } catch (error) {
    return sinRespuesta(que, error);
  }
}

/**
 * La función `guardar_varios` (003).
 *
 * **Se la llama con nada que guardar**: `cambios` vacío no borra ni inserta
 * ninguna fila —los dos pasos de la función recorren `jsonb_each` de un objeto
 * vacío—, así que es una llamada de verdad que no escribe. Es la única forma
 * de saber que existe y que la llave puede ejecutarla, que es lo que importa.
 */
async function funcionGuardarVarios(hacer: typeof fetch): Promise<Chequeo> {
  const que = "La función guardar_varios";
  try {
    const r = await preguntar(
      "rpc/guardar_varios",
      { method: "POST", body: JSON.stringify({ la_coleccion: "__sonda__", cambios: {} }) },
      hacer
    );
    if (r.status >= 200 && r.status < 300) {
      return { que, ok: true, detalle: "Está (003 aplicada)." };
    }
    console.error(`[sonda] ${que}: ${r.status} ${r.codigo ?? ""} ${r.mensaje ?? ""}`);
    if (r.codigo === "PGRST202" || r.status === 404) {
      return { que, ok: false, detalle: "Falta: pegá 003_guardar_varios.sql." };
    }
    return { que, ok: false, detalle: `Supabase contestó ${r.status}. El detalle está en los registros.` };
  } catch (error) {
    return sinRespuesta(que, error);
  }
}

/**
 * Los chequeos del esquema, o `null` si no hay Supabase configurado (con
 * archivos no hay esquema que mirar).
 *
 * `hacer` es el `fetch` que se usa: las pruebas pasan uno propio, sin red.
 */
export async function sondearEsquema(hacer: typeof fetch = fetch): Promise<Chequeo[] | null> {
  if (!credenciales()) return null;
  return Promise.all([tablaYVersion(hacer), funcionGuardarVarios(hacer)]);
}
