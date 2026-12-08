// «Carpeta de trabajo mía»: mía, y que no cuelgue de «Facturas».
//
// Las acciones que escriben trabajo —entregar, unir, asignar vueltas, fechar,
// pedir un link— preguntaban solo «¿es mía?», y «Facturas» lo es: un pedido
// armado a mano marcaba facturas como piezas entregadas y le avisaba al
// cliente en el chat. Esta es la regla que ahora usan todas.

import { describe, expect, it, vi } from "vitest";

const CLIENTE = { id: "cli", nombre: "Cafe" };
vi.mock("@/lib/carpetas", () => ({
  clienteDeCarpeta: vi.fn(async () => CLIENTE),
  clienteDeCarpetaOFalla: vi.fn(async () => CLIENTE),
  carpetasConSuCliente: vi.fn(async () => new Map()),
}));
vi.mock("@/lib/sesion", () => ({ miAlcance: async () => "todos", quienSoy: async () => null }));
const DE_FACTURAS = new Set(["facturas", "facturas-2025"]);
vi.mock("@/lib/permisos", () => ({
  cadenaHasta: vi.fn(async () => []),
  cuelgaDeAlguna: vi.fn(async () => true),
  cuelgaDeFacturas: vi.fn(async (id: string) => {
    if (id === "drive-caido") throw new Error("Drive no contesta");
    return DE_FACTURAS.has(id);
  }),
}));

const { clienteDeMiCarpetaDeTrabajo, esCarpetaDeTrabajoMia } = await import(
  "@/admin/datos/clientes"
);

describe("carpeta de trabajo mía", () => {
  it("una carpeta de trabajo, sí", async () => {
    expect(await clienteDeMiCarpetaDeTrabajo("logos")).toEqual(CLIENTE);
  });

  it("«Facturas» y lo que cuelga de ella, no", async () => {
    expect(await esCarpetaDeTrabajoMia("facturas")).toBe(false);
    expect(await esCarpetaDeTrabajoMia("facturas-2025")).toBe(false);
  });

  it("si Drive no contesta para decidirlo, no: ante la duda se cierra", async () => {
    expect(await esCarpetaDeTrabajoMia("drive-caido")).toBe(false);
  });
});
