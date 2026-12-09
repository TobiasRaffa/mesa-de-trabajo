// Un recordatorio que ya salió no vuelve a salir porque la pieza se mudó de
// identidad.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
const madres: Record<string, string[]> = {};
vi.mock("@/lib/google", () => ({
  metadatosArchivo: vi.fn(async (id: string) => ({ id, parents: madres[id] ?? [] })),
  archivosDe: vi.fn(async () => []),
}));
const avisos: Array<{ clase: string; piezaId?: string }> = [];
vi.mock("@/lib/avisar", () => ({
  avisar: async (o: { clase: string; piezaId?: string }) => {
    avisos.push(o);
    return true;
  },
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { estadosDe } = await import("@/lib/piezas");
const { recordarSiHaceFalta } = await import("@/lib/recordatorios");
const { mudarRecordatorios } = await import("@/lib/marcasDeRecordatorios");

const DIA = 24 * 60 * 60 * 1000;
const ENTREGADA = "2026-09-10T15:00:00.000Z";
const VIEJA = "carpeta-vieja";
const NUEVA = "carpeta-nueva";
const donde = { clienteId: "c", cliente: "Cliente", carpetaId: NUEVA, carpeta: "Carpeta" };

const conPlazo = (piezaId: string) => ({
  piezaId,
  detalle: "la v1 de logo",
  entregadaEl: ENTREGADA,
  dias: 4,
  vence: new Date(new Date(ENTREGADA).getTime() + 4 * DIA),
  esperandoAlCliente: true,
});
const despuesDelPlazo = new Date(new Date(ENTREGADA).getTime() + 10 * DIA);

beforeEach(() => {
  memoriaDePruebas.vaciar();
  avisos.length = 0;
  for (const k of Object.keys(madres)) delete madres[k];
});

describe("las marcas de los recordatorios se mudan con la ficha", () => {
  it("el «venció» no sale dos veces cuando la pieza cambia de carpeta", async () => {
    const deAntes = `${VIEJA}::logo.pdf`;
    const deAhora = `${NUEVA}::logo.pdf`;

    expect(await recordarSiHaceFalta(conPlazo(deAntes), donde, despuesDelPlazo)).toBe("vencio");

    // La pieza se movió de carpeta en Drive: la ficha se muda de nombre.
    memoriaDePruebas.ver("piezas")[deAntes] = {
      carpetaId: VIEJA,
      estado: "entregada",
      ronda: 0,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      entregadaEl: ENTREGADA,
      versionEntregada: 1,
      archivos: ["f1"],
      historia: [],
    };
    madres.f1 = [NUEVA];
    await estadosDe(NUEVA, [{ id: deAhora, archivos: ["f1"] }]);
    expect(memoriaDePruebas.ver("piezas")[deAhora]).toBeDefined();

    expect(await recordarSiHaceFalta(conPlazo(deAhora), donde, despuesDelPlazo)).toBeNull();
    expect(avisos.map((a) => a.clase)).toEqual(["vencio"]);
  });

  it("no se lleva las marcas de otra pieza cuyo nombre empieza igual", async () => {
    const marcas = memoriaDePruebas.ver("recordatorios");
    marcas[`k::logo.pdf::${ENTREGADA}::vencio`] = { cuando: ENTREGADA };
    marcas[`k::logo.pdf::copia.pdf::${ENTREGADA}::vencio`] = { cuando: ENTREGADA };

    await mudarRecordatorios("k::logo.pdf", "k::logo.jpg");

    expect(Object.keys(marcas).sort()).toEqual(
      [`k::logo.jpg::${ENTREGADA}::vencio`, `k::logo.pdf::copia.pdf::${ENTREGADA}::vencio`].sort()
    );
  });

  it("el recordatorio le dice a `avisar` de qué pieza es", async () => {
    await recordarSiHaceFalta(conPlazo("k::logo.pdf"), donde, despuesDelPlazo);
    expect(avisos[0]).toMatchObject({ piezaId: "k::logo.pdf" });
  });
});
