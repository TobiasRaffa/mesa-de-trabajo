// La tarea de todas las mañanas no se queda sin tiempo esperando.
//
// Netlify le da 30 segundos. Antes esperaba el respaldo entero y después al
// último cliente: con algo lento se cortaba a mitad y no quedaba registro de
// qué había salido.

import { describe, expect, it, vi } from "vitest";
import { correrTarea } from "../../netlify/functions/tarea-diaria.mjs";

const registroMudo = () => ({ log: vi.fn(), error: vi.fn() });

describe("la tarea diaria", () => {
  it("dispara un pedido por cliente y no espera al que no termina", async () => {
    const pedidos: string[] = [];
    const hacer = vi.fn(async (url: string) => {
      pedidos.push(url);
      if (!url.includes("cliente=")) {
        return new Response(JSON.stringify({ respaldo: { archivo: "r.json.gz" }, clientes: ["a", "b"] }));
      }
      // «b» no termina nunca: un Drive colgado.
      if (url.includes("cliente=b")) return new Promise<Response>(() => undefined);
      return new Response(JSON.stringify({ listo: true }));
    }) as unknown as typeof fetch;

    const registro = registroMudo();
    const antes = Date.now();
    const cuenta = await correrTarea({
      sitio: "https://mesa.test",
      clave: "llave",
      hacer,
      presupuestoMs: 50,
      paraElRespaldoMs: 1000,
      registro,
    });

    expect(Date.now() - antes).toBeLessThan(3000);
    expect(cuenta).toEqual({ clientes: 2, listos: 1, fallaron: 0, enCamino: 1 });
    expect(pedidos.filter((u) => u.includes("cliente="))).toHaveLength(2);
    expect(registro.log.mock.calls.flat().join(" ")).toContain("siguen en camino");
  });

  it("si el respaldo no contesta a tiempo, corta con un motivo en vez de colgarse", async () => {
    const hacer = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, falla) => init.signal?.addEventListener("abort", () => falla(init.signal?.reason)))
    ) as unknown as typeof fetch;
    const registro = registroMudo();

    const cuenta = await correrTarea({
      sitio: "https://mesa.test",
      clave: "llave",
      hacer,
      paraElRespaldoMs: 20,
      registro,
    });

    expect(cuenta.clientes).toBe(0);
    expect(registro.error.mock.calls.flat().map(String).join(" ")).toContain("no contestaron a tiempo");
  });

  it("los que fallan se cuentan y se registran", async () => {
    const hacer = vi.fn(async (url: string) =>
      url.includes("cliente=")
        ? new Response("se cayó", { status: 500 })
        : new Response(JSON.stringify({ respaldo: null, clientes: ["a"] }))
    ) as unknown as typeof fetch;
    const registro = registroMudo();

    const cuenta = await correrTarea({ sitio: "https://mesa.test", clave: "llave", hacer, registro });
    expect(cuenta).toEqual({ clientes: 1, listos: 0, fallaron: 1, enCamino: 0 });
    expect(registro.error).toHaveBeenCalled();
  });
});
