// Una pieza cuyo archivo se movió de carpeta en Drive sigue siendo la misma.
//
// La identidad de una pieza lleva la carpeta adelante, y la ficha se buscaba
// solo en la carpeta de ahora: mover el archivo hacía renacer la pieza en
// curso, sin su historia, y la ficha vieja quedaba en la carpeta de antes. Acá
// se prueba que se adopte, que no se adopte cuando el archivo sigue también en
// la carpeta vieja, y que lo aprobado no se mude nunca.

import { beforeEach, describe, expect, it, vi } from "vitest";

/** Las carpetas madre de cada archivo, según «Drive». */
const madres: Record<string, string[]> = {};
vi.mock("@/lib/google", () => ({
  metadatosArchivo: vi.fn(async (id: string) => ({ id, parents: madres[id] ?? [] })),
  archivosDe: vi.fn(async () => []),
}));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { estadosDe } = await import("@/lib/piezas");

const VIEJA = "carpeta-vieja";
const NUEVA = "carpeta-nueva";
const piezas = () => memoriaDePruebas.ver("piezas") as Record<string, Record<string, unknown>>;

const ficha = (carpetaId: string, estado: string) => ({
  carpetaId,
  estado,
  ronda: 1,
  rondasExtra: 0,
  cambios: [],
  enviada: false,
  mudada: false,
  entregadaEl: "2026-10-01T12:00:00.000Z",
  versionEntregada: 1,
  archivos: ["f1"],
  historia: [{ id: "h1", que: "entregada", quien: "Nari", cuando: "2026-10-01T12:00:00.000Z" }],
});

beforeEach(() => {
  memoriaDePruebas.vaciar();
  for (const k of Object.keys(madres)) delete madres[k];
});

describe("una pieza movida de carpeta", () => {
  it("se adopta con todo lo que traía y deja de estar en la carpeta de antes", async () => {
    piezas()[`${VIEJA}::logo.pdf`] = ficha(VIEJA, "en_revision");
    madres.f1 = [NUEVA];

    const estados = await estadosDe(NUEVA, [{ id: `${NUEVA}::logo.pdf`, archivos: ["f1"] }]);

    expect(estados[`${NUEVA}::logo.pdf`].estado, "Renació en curso").toBe("en_revision");
    expect(estados[`${NUEVA}::logo.pdf`].ronda).toBe(1);
    expect(piezas()[`${NUEVA}::logo.pdf`]).toMatchObject({ carpetaId: NUEVA, estado: "en_revision" });
    expect(piezas()[`${VIEJA}::logo.pdf`], "Quedó duplicada en la carpeta vieja").toBeUndefined();
  });

  it("si el archivo sigue también en la carpeta vieja, no se muda", async () => {
    piezas()[`${VIEJA}::logo.pdf`] = ficha(VIEJA, "en_revision");
    madres.f1 = [VIEJA, NUEVA];

    const estados = await estadosDe(NUEVA, [{ id: `${NUEVA}::logo.pdf`, archivos: ["f1"] }]);

    expect(estados[`${NUEVA}::logo.pdf`].estado).toBe("en_curso");
    expect(piezas()[`${VIEJA}::logo.pdf`]).toBeDefined();
  });

  it("lo aprobado no se muda: moverlo a «Entregas finales» es cerrarlo", async () => {
    piezas()[`${VIEJA}::logo.pdf`] = ficha(VIEJA, "final");
    madres.f1 = [NUEVA];

    await estadosDe(NUEVA, [{ id: `${NUEVA}::logo.pdf`, archivos: ["f1"] }]);

    expect(piezas()[`${VIEJA}::logo.pdf`]).toMatchObject({ estado: "final" });
  });

  it("si Drive no contesta, no se muda nada", async () => {
    piezas()[`${VIEJA}::logo.pdf`] = ficha(VIEJA, "en_revision");
    const { metadatosArchivo } = await import("@/lib/google");
    vi.mocked(metadatosArchivo).mockRejectedValueOnce(new Error("Drive caído"));

    await estadosDe(NUEVA, [{ id: `${NUEVA}::logo.pdf`, archivos: ["f1"] }]);

    expect(piezas()[`${VIEJA}::logo.pdf`]).toBeDefined();
  });
});
