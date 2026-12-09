// La tarea de todas las mañanas.
//
// En internet la aplicación no tiene un proceso vivo que mire la hora: cada
// pedido arranca y termina. Esto es lo único que corre solo: Netlify lo llama
// todos los días a las 8 de la mañana de Buenos Aires (11 UTC), y hace dos
// cosas:
//
//   1. **Guarda el respaldo del día** de toda la base.
//   2. **Manda los recordatorios de plazo** —«va por la mitad», «se cumplió»—
//      aunque nadie haya abierto el tablero.
//
// El trabajo de verdad lo hace la aplicación, en `/api/tareas`: acá solo se
// la llama, con la llave que sale de `CLAVE_DE_ADMIN` (ver `src/lib/tareas.ts`,
// que la calcula igual). Primero el respaldo y la lista de clientes; después
// un pedido por cliente, todos a la vez.
//
// **Una función programada tiene 30 segundos, y antes los gastaba esperando.**
// Esperaba el respaldo entero y después a que terminara el último cliente: con
// Storage lento o un Drive que tarda, se cortaba a mitad y en el registro no
// quedaba ni qué había salido. Ahora tiene un presupuesto: espera lo que entra
// en él y lo que sigue corriendo **se deja correr** —cada pedido por cliente
// es una ejecución aparte de la aplicación, que termina aunque esta se haya
// ido— y se anota cuántos quedaron en camino.
//
// Si algo falla queda en el registro de la función, en Netlify → Logs →
// Functions → tarea-diaria (y lo de cada cliente, en el registro del sitio).
// Para probarla sin esperar a mañana, ese mismo panel tiene «Run now».

import { createHmac } from "node:crypto";

/** Lo que se espera en total: los 30 segundos de Netlify, con margen para anotar. */
export const PRESUPUESTO_MS = 25_000;

/** Lo que se le da al primer pedido (respaldo y lista), del total. */
export const PARA_EL_RESPALDO_MS = 17_000;

/** Lo mínimo que se espera después de disparar, para que los pedidos salgan. */
const MINIMO_PARA_DISPARAR_MS = 1_000;

/**
 * Corre la tarea con lo que se le pase. Separado de la función para poder
 * probarlo sin Netlify y sin red.
 *
 * @param {{
 *   sitio: string,
 *   clave: string,
 *   hacer?: typeof fetch,
 *   presupuestoMs?: number,
 *   paraElRespaldoMs?: number,
 *   registro?: Pick<Console, "log" | "error">,
 * }} opciones
 * @returns {Promise<{ clientes: number, listos: number, fallaron: number, enCamino: number }>}
 */
export async function correrTarea({
  sitio,
  clave,
  hacer = fetch,
  presupuestoMs = PRESUPUESTO_MS,
  paraElRespaldoMs = PARA_EL_RESPALDO_MS,
  registro = console,
}) {
  const hasta = Date.now() + presupuestoMs;
  const llave = createHmac("sha256", clave).update("tarea-diaria").digest("base64url");
  const pedir = (consulta = "", senal) =>
    hacer(`${sitio}/api/tareas${consulta}`, {
      method: "POST",
      headers: { authorization: `Bearer ${llave}` },
      signal: senal,
    });

  // 1. El respaldo y la lista, con tope: sin la lista no hay a quién avisar,
  // pero colgarse acá era perder también los avisos.
  let clientes;
  try {
    const r = await pedir("", AbortSignal.timeout(paraElRespaldoMs));
    if (!r.ok) {
      registro.error(`[tarea] /api/tareas devolvió ${r.status}: ${(await r.text()).slice(0, 300)}`);
      return { clientes: 0, listos: 0, fallaron: 0, enCamino: 0 };
    }
    const cuerpo = await r.json();
    registro.log("[tarea] Respaldo:", JSON.stringify(cuerpo.respaldo));
    clientes = Array.isArray(cuerpo.clientes) ? cuerpo.clientes : [];
  } catch (error) {
    registro.error(
      "[tarea] El respaldo y la lista de clientes no contestaron a tiempo. Hoy no salen " +
        "recordatorios desde acá; salen igual cuando alguien abra el tablero.",
      error
    );
    return { clientes: 0, listos: 0, fallaron: 0, enCamino: 0 };
  }

  // 2. Un pedido por cliente, todos a la vez. **Se disparan y se cuentan**: lo
  // que no terminó cuando se acaba el presupuesto sigue en el servidor.
  const estados = clientes.map(() => "en camino");
  const pedidos = clientes.map(async (id, i) => {
    try {
      const c = await pedir(`?cliente=${encodeURIComponent(id)}`);
      if (!c.ok) throw new Error(`${c.status}: ${(await c.text()).slice(0, 200)}`);
      estados[i] = "listo";
    } catch (error) {
      estados[i] = "falló";
      registro.error("[tarea] Un cliente falló:", error);
    }
  });

  // Con un mínimo, aunque el respaldo se haya comido el presupuesto: los
  // pedidos tienen que llegar a salir antes de que la función se congele.
  let reloj;
  const seAcaba = new Promise((listo) => {
    reloj = setTimeout(listo, Math.max(MINIMO_PARA_DISPARAR_MS, hasta - Date.now()));
  });
  await Promise.race([Promise.all(pedidos), seAcaba]);
  clearTimeout(reloj);

  const cuenta = {
    clientes: clientes.length,
    listos: estados.filter((e) => e === "listo").length,
    fallaron: estados.filter((e) => e === "falló").length,
    enCamino: estados.filter((e) => e === "en camino").length,
  };
  registro.log(
    `[tarea] Plazos revisados: ${cuenta.listos} de ${cuenta.clientes} clientes` +
      (cuenta.fallaron ? `, ${cuenta.fallaron} fallaron` : "") +
      (cuenta.enCamino
        ? `, ${cuenta.enCamino} siguen en camino (su resultado queda en el registro del sitio)`
        : "") +
      "."
  );
  return cuenta;
}

export default async function tareaDiaria() {
  // El sitio del portal también tiene esta función programada. Sin este corte,
  // cada mañana se harían dos respaldos y se mandarían dos recordatorios.
  if (process.env.SOLO_PORTAL === "1") return;
  const clave = process.env.CLAVE_DE_ADMIN?.trim();
  // `URL` la pone Netlify: es la dirección principal del sitio.
  const sitio = process.env.URL;
  if (!clave || !sitio) {
    console.error("[tarea] Falta CLAVE_DE_ADMIN o URL: no corre nada.");
    return;
  }
  await correrTarea({ sitio, clave });
}

export const config = {
  schedule: "0 11 * * *",
};
