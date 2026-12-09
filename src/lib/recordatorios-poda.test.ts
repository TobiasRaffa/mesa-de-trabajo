// Las marcas de recordatorios no crecen para siempre, y un aviso que no sale
// deja rastro.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
const avisar = vi.fn(async () => true);
vi.mock("@/lib/avisar", () => ({ avisar: () => avisar() }));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { barrerMarcasViejas, marcas, VIDA_DE_UNA_MARCA_MS } = await import(
  "@/lib/marcasDeRecordatorios"
);
const { recordarSiHaceFalta, recordatorioQueToca } = await import("@/lib/recordatorios");

const DIA = 24 * 60 * 60 * 1000;
const AHORA = Date.parse("2026-12-08T12:00:00Z");
const siempre = () => 0;
const nunca = () => 0.99;

beforeEach(() => {
  memoriaDePruebas.vaciar();
  avisar.mockReset().mockResolvedValue(true);
});

describe("la poda de las marcas", () => {
  it("borra las de más de noventa días y deja las demás", async () => {
    await marcas.guardar("vieja::x::vencio", { cuando: new Date(AHORA - 91 * DIA).toISOString() });
    await marcas.guardar("nueva::x::vencio", { cuando: new Date(AHORA - 10 * DIA).toISOString() });

    expect(await barrerMarcasViejas(AHORA, siempre)).toBe(1);
    expect(Object.keys(await marcas.todo())).toEqual(["nueva::x::vencio"]);
  });

  it("es de vez en cuando: casi nunca lee la colección", async () => {
    await marcas.guardar("vieja::x::vencio", { cuando: new Date(AHORA - 91 * DIA).toISOString() });
    expect(await barrerMarcasViejas(AHORA, nunca)).toBe(0);
    expect(Object.keys(await marcas.todo())).toHaveLength(1);
  });

  it("borrar una marca vieja no vuelve a mandar el aviso", () => {
    // Es lo que hace segura la poda: una entrega más vieja que la vida de una
    // marca ya no avisa, y la marca se escribe siempre después de la entrega.
    const entregada = new Date(AHORA - VIDA_DE_UNA_MARCA_MS - DIA);
    const pieza = {
      piezaId: "p",
      detalle: "la v1",
      entregadaEl: entregada.toISOString(),
      dias: 4,
      vence: new Date(entregada.getTime() + 4 * DIA),
      esperandoAlCliente: true,
    };
    expect(recordatorioQueToca(pieza, new Date(AHORA))).toBeNull();
    // Y una de hace una semana, vencida, sí.
    const reciente = new Date(AHORA - 7 * DIA);
    expect(
      recordatorioQueToca(
        { ...pieza, entregadaEl: reciente.toISOString(), vence: new Date(reciente.getTime() + 4 * DIA) },
        new Date(AHORA)
      )
    ).toBe("vencio");
  });
});

describe("un recordatorio que no sale", () => {
  it("queda en el registro en vez de tragarse en silencio", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    avisar.mockRejectedValue(new Error("la base no contesta"));
    const entregada = new Date(AHORA - 7 * DIA);
    const pieza = {
      piezaId: "p",
      detalle: "la v1",
      entregadaEl: entregada.toISOString(),
      dias: 4,
      vence: new Date(entregada.getTime() + 4 * DIA),
      esperandoAlCliente: true,
    };
    const donde = { clienteId: "c", cliente: "C", carpetaId: "k", carpeta: "K" };

    expect(await recordarSiHaceFalta(pieza, donde, new Date(AHORA))).toBeNull();
    expect(registro.mock.calls.flat().map(String).join(" ")).toContain("la base no contesta");
    registro.mockRestore();
  });
});
