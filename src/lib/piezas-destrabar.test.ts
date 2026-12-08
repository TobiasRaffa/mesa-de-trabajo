// Una pieza que esperaba una revisión adicional y, con las vueltas ampliadas,
// ya tiene una incluida, deja de esperar.
//
// Pedir una revisión adicional deja la pieza en manos de la agencia. Si después
// se le suben las vueltas al cliente (o cambia el valor de siempre), la pieza
// seguía trabada: el portal decía «te queda 1 pedido» sin dejar pedir nada.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { aplicar } from "@/dominio/pieza";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { destrabarExtras } = await import("@/lib/piezas");

const trabada = (carpetaId: string) => ({
  carpetaId,
  estado: "extra_pedida",
  ronda: 2,
  rondasExtra: 0,
  cambios: [],
  enviada: false,
  mudada: false,
  archivos: ["f"],
  historia: [],
});

beforeEach(() => memoriaDePruebas.vaciar());

describe("el dominio", () => {
  const pieza = { estado: "extra_pedida" as const, ronda: 2, rondasExtra: 0 };

  it("con una vuelta incluida de nuevo, deja de esperar la adicional", () => {
    expect(aplicar({ ...pieza, rondasIncluidas: 3 }, { tipo: "vueltas_ampliadas" })).toMatchObject({
      ok: true,
      pieza: { estado: "en_revision", rondasExtra: 0 },
    });
  });

  it("sin vueltas incluidas, sigue esperando", () => {
    expect(aplicar({ ...pieza, rondasIncluidas: 2 }, { tipo: "vueltas_ampliadas" }).ok).toBe(false);
  });

  it("habilitar la extra con una vuelta incluida no suma una adicional de regalo", () => {
    expect(aplicar({ ...pieza, rondasIncluidas: 3 }, { tipo: "habilitar_extra" })).toMatchObject({
      ok: true,
      pieza: { estado: "en_revision", rondasExtra: 0 },
    });
    expect(aplicar({ ...pieza, rondasIncluidas: 2 }, { tipo: "habilitar_extra" })).toMatchObject({
      ok: true,
      pieza: { estado: "en_revision", rondasExtra: 1 },
    });
  });
});

describe("destrabarExtras", () => {
  it("destraba las del cliente y anota por qué; las de otro cliente quedan", async () => {
    const piezas = memoriaDePruebas.ver("piezas");
    piezas["mia::a.pdf"] = trabada("mia");
    piezas["ajena::b.pdf"] = trabada("ajena");

    const cuantas = await destrabarExtras(async (c) => c === "mia", 3, "Nari");

    expect(cuantas).toBe(1);
    expect(piezas["mia::a.pdf"]).toMatchObject({ estado: "en_revision" });
    expect((piezas["mia::a.pdf"] as { historia: Array<{ que: string }> }).historia.at(-1)?.que).toBe(
      "vueltas_ampliadas"
    );
    expect(piezas["ajena::b.pdf"]).toMatchObject({ estado: "extra_pedida" });
  });

  it("con las mismas vueltas de antes, no toca nada", async () => {
    const piezas = memoriaDePruebas.ver("piezas");
    piezas["mia::a.pdf"] = trabada("mia");
    expect(await destrabarExtras(async () => true, 2, "Nari")).toBe(0);
    expect(piezas["mia::a.pdf"]).toMatchObject({ estado: "extra_pedida" });
  });
});
