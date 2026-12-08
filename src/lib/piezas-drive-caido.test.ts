// Un tropiezo de Drive no esconde piezas en silencio.
//
// Las piezas mudadas a «Entregas finales» se piden por su id. Cualquier error
// se trataba como «ya no está», así que si Drive no contestaba la pieza
// desaparecía de su carpeta sin aviso.

import { describe, expect, it, vi } from "vitest";

const error = (estado: number) => Object.assign(new Error(`Drive ${estado}`), { estado });
vi.mock("@/lib/google", async (original) => ({
  esQueNoEsta: (await original<typeof import("@/lib/google")>()).esQueNoEsta,
  archivosDe: vi.fn(async () => []),
  metadatosArchivo: vi.fn(),
}));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { metadatosArchivo } = await import("@/lib/google");
const { piezasDeLaCarpeta } = await import("@/lib/piezas");

const conUnaMudada = () => {
  memoriaDePruebas.vaciar();
  memoriaDePruebas.ver("piezas")["car::logo.pdf"] = {
    carpetaId: "car",
    estado: "final",
    ronda: 0,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: true,
    archivoMudado: "f-final",
    archivos: ["f-final"],
    historia: [],
  };
};

describe("piezasDeLaCarpeta con Drive en problemas", () => {
  it("si el archivo ya no existe, se descarta", async () => {
    conUnaMudada();
    vi.mocked(metadatosArchivo).mockRejectedValueOnce(error(404));
    expect(await piezasDeLaCarpeta("car")).toEqual([]);
  });

  it("si Drive no contestó, se dice: no se esconde la pieza", async () => {
    conUnaMudada();
    vi.mocked(metadatosArchivo).mockRejectedValueOnce(error(503));
    await expect(piezasDeLaCarpeta("car")).rejects.toThrow();
  });
});
