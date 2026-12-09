// La sonda del esquema, con un `fetch` de mentira: sin red y sin Supabase.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sondearEsquema } from "@/lib/almacen/sonda";

type Respuesta = { status: number; cuerpo?: unknown };

function falsoFetch(tabla: Respuesta, funcion: Respuesta) {
  const pedidos: Array<{ url: string; init: RequestInit }> = [];
  const hacer = vi.fn(async (url: string, init: RequestInit = {}) => {
    pedidos.push({ url, init });
    const r = url.includes("/rpc/guardar_varios") ? funcion : tabla;
    return new Response(r.cuerpo === undefined ? null : JSON.stringify(r.cuerpo), { status: r.status });
  });
  return { hacer: hacer as unknown as typeof fetch, pedidos };
}

let registro: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://base.test");
  vi.stubEnv("SUPABASE_SERVICE_KEY", "llave");
  registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  registro.mockRestore();
});

describe("la sonda del esquema", () => {
  it("sin Supabase no hay nada que sondear", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    expect(await sondearEsquema(falsoFetch({ status: 200 }, { status: 204 }).hacer)).toBeNull();
  });

  it("con todo aplicado, dos chequeos en verde", async () => {
    const { hacer, pedidos } = falsoFetch({ status: 200, cuerpo: [] }, { status: 204 });
    const chequeos = await sondearEsquema(hacer);
    expect(chequeos?.map((c) => c.ok)).toEqual([true, true]);

    // Pregunta por la columna `version`, no solo por la tabla.
    expect(pedidos.some((p) => p.url.includes("documentos?select=version&limit=1"))).toBe(true);
    // Y llama a la función **sin nada que guardar**: no escribe ninguna fila.
    const rpc = pedidos.find((p) => p.url.includes("/rpc/guardar_varios"))!;
    expect(JSON.parse(String(rpc.init.body))).toEqual({ la_coleccion: "__sonda__", cambios: {} });
    // Con tope de tiempo propio.
    for (const p of pedidos) expect(p.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sin la 002, dice que falta la columna version", async () => {
    const { hacer } = falsoFetch(
      { status: 400, cuerpo: { code: "42703", message: "column documentos.version does not exist" } },
      { status: 204 }
    );
    const [tabla] = (await sondearEsquema(hacer))!;
    expect(tabla.ok).toBe(false);
    expect(tabla.detalle).toContain("002_version.sql");
  });

  it("sin la 003, dice que falta guardar_varios", async () => {
    const { hacer } = falsoFetch({ status: 200, cuerpo: [] }, { status: 404, cuerpo: { code: "PGRST202" } });
    const [, funcion] = (await sondearEsquema(hacer))!;
    expect(funcion.ok).toBe(false);
    expect(funcion.detalle).toContain("003_guardar_varios.sql");
  });

  it("si Supabase no contesta, lo dice sin colgarse", async () => {
    const hacer = vi.fn(async () => {
      throw Object.assign(new Error("tardó"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    const chequeos = (await sondearEsquema(hacer))!;
    expect(chequeos.every((c) => !c.ok)).toBe(true);
    expect(chequeos[0].detalle).toMatch(/no contestó/);
  });
});
