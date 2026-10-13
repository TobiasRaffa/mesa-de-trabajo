// Las lecturas de gestión que el navegador pide por `GET`, y no por acción.
//
// **Las acciones de servidor van de a una por navegador**: Next las despacha
// en fila. Para cambiar algo eso está bien —el resultado de cada una llega en
// orden—, pero para leer es un tapón: la lista de piezas esperaba a la
// historia, y mandar un mensaje esperaba a la vuelta del reloj del chat. Estas
// tres van por las rutas de `/api/gestion`, que no hacen fila y contestan lo
// mismo que las acciones (ver `@/admin/datos/lecturas`).
//
// Devuelven la misma forma que las acciones —`{ ok: false, motivo }` cuando no
// se pudo— para que quien las usa no tenga que distinguir de dónde vino.

import type { Abierta, Charla, Historia } from "@/admin/datos/lecturas";

type Fallo = { ok: false; motivo: string };

async function leer<T>(url: string, siFalla: string): Promise<T | Fallo> {
  const r = await fetch(url, { cache: "no-store" });
  // Un 404 es «no es tuyo» o «no existe», dicho igual a propósito: la ruta no
  // le cuenta a nadie qué hay del otro lado de una puerta que no puede abrir.
  if (!r.ok) return { ok: false, motivo: siFalla };
  return (await r.json()) as T;
}

/** Lo que hay dentro de una carpeta, con lo que corre arriba para heredar. */
export function leerCarpeta(
  carpetaId: string,
  heredado: { dias: number; responsable: string | null }
): Promise<Abierta> {
  const params = new URLSearchParams({ dias: String(heredado.dias) });
  if (heredado.responsable) params.set("responsable", heredado.responsable);
  return leer<Abierta>(
    `/api/gestion/carpeta/${encodeURIComponent(carpetaId)}?${params}`,
    "No pude leer la carpeta."
  );
}

/** Lo que pasó en cada pieza de una carpeta. */
export function leerHistoria(carpetaId: string): Promise<Historia> {
  return leer<Historia>(
    `/api/gestion/historia/${encodeURIComponent(carpetaId)}`,
    "No pude leer lo que pidió el cliente."
  );
}

/** Los mensajes de un cliente. `entera` trae también lo de antes. */
export function leerChat(clienteId: string, entera: boolean): Promise<Charla> {
  return leer<Charla>(
    `/api/gestion/chat/${encodeURIComponent(clienteId)}${entera ? "?entera=si" : ""}`,
    "No pude leer la conversación."
  );
}
