// La mudanza de una ficha a su nombre nuevo no puede deshacer lo que alguien
// decidió mientras tanto.
//
// `estadosDe` lee la colección al principio y espera a Drive antes de escribir.
// La mudanza se escribía a ciegas desde esa foto: si en el medio otra carga ya
// la había mudado y el cliente aprobó, esta volvía a poner la ficha de antes.

import { beforeEach, describe, expect, it, vi } from "vitest";

const madres: Record<string, string[]> = {};
/** Lo que pasa «mientras tanto»: corre cuando `estadosDe` le pregunta a Drive. */
let enElMedio: (() => void) | null = null;
vi.mock("@/lib/google", () => ({
  metadatosArchivo: vi.fn(async (id: string) => {
    enElMedio?.();
    enElMedio = null;
    return { id, parents: madres[id] ?? [] };
  }),
  archivosDe: vi.fn(async () => []),
}));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { estadosDe } = await import("@/lib/piezas");

const VIEJA = "carpeta-vieja";
const NUEVA = "carpeta-nueva";
const DE_ANTES = `${VIEJA}::logo.pdf`;
const DE_AHORA = `${NUEVA}::logo.pdf`;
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
  enElMedio = null;
});

describe("una mudanza que llega tarde", () => {
  it("no deshace la aprobación que entró bajo el nombre nuevo", async () => {
    piezas()[DE_ANTES] = ficha(VIEJA, "en_revision");
    madres.f1 = [NUEVA];
    // Otra carga ya la mudó, y el cliente la aprobó con el nombre de ahora.
    enElMedio = () => {
      delete piezas()[DE_ANTES];
      piezas()[DE_AHORA] = ficha(NUEVA, "final");
    };

    const estados = await estadosDe(NUEVA, [{ id: DE_AHORA, archivos: ["f1"] }]);

    expect(piezas()[DE_AHORA], "Se deshizo la aprobación").toMatchObject({ estado: "final" });
    expect(estados[DE_AHORA].estado).toBe("final");
  });

  it("si la vieja cambió en el medio, no se borra y la nueva no queda con la foto de antes", async () => {
    piezas()[DE_ANTES] = ficha(VIEJA, "en_revision");
    madres.f1 = [NUEVA];
    // Alguien decidió algo sobre la ficha con el nombre de antes.
    enElMedio = () => {
      piezas()[DE_ANTES] = { ...ficha(VIEJA, "cambios_marcados") };
    };

    await estadosDe(NUEVA, [{ id: DE_AHORA, archivos: ["f1"] }]);

    expect(piezas()[DE_ANTES], "Se borró una decisión").toMatchObject({
      estado: "cambios_marcados",
    });
    expect(piezas()[DE_AHORA], "Quedó escrita la foto vieja").toBeUndefined();

    // La carga siguiente la muda, ya con la decisión adentro.
    const estados = await estadosDe(NUEVA, [{ id: DE_AHORA, archivos: ["f1"] }]);
    expect(estados[DE_AHORA].estado).toBe("cambios_marcados");
    expect(piezas()[DE_ANTES]).toBeUndefined();
  });

  it("sin carrera, se muda igual que siempre", async () => {
    piezas()[DE_ANTES] = ficha(VIEJA, "en_revision");
    madres.f1 = [NUEVA];

    await estadosDe(NUEVA, [{ id: DE_AHORA, archivos: ["f1"] }]);

    expect(piezas()[DE_AHORA]).toMatchObject({ carpetaId: NUEVA, estado: "en_revision" });
    expect(piezas()[DE_ANTES]).toBeUndefined();
  });
});

describe("un cambio que se arrepiente", () => {
  it("no borra una pieza que esta versión no sabe leer", async () => {
    // Sin `carpetaId` no pasa `esPieza`: a `cambiarPieza` le llega como «no
    // hay nada», y al abortar devolvía eso mismo, que el almacén leía como
    // «borrala».
    const rara = { estado: "final", deUnaVersionQueVendra: true };
    piezas()[DE_AHORA] = rara;
    const { cambiarPieza } = await import("@/lib/piezas");

    const r = await cambiarPieza(NUEVA, DE_AHORA, () => ({ abort: "no" }));

    expect(r).toEqual({ abort: "no" });
    expect(piezas()[DE_AHORA], "Se borró la fila").toEqual(rara);
  });
});
