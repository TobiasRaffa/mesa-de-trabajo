// Si quien está asignado ya no existe, el aviso sigue subiendo por la herencia.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
const mandados: string[] = [];
vi.mock("@/lib/correo", () => ({
  correoConfigurado: () => true,
  mandarCorreo: vi.fn(async (para: string) => {
    mandados.push(para);
    return { estado: "enviado" };
  }),
}));
const ANA = { id: "ana", nombre: "Ana", correo: "ana@prueba.local", clientes: "todos" };
vi.mock("@/lib/equipo", () => ({
  quienesRecibenTodo: async () => [],
  // «beto» se fue del equipo: no se lo encuentra.
  personaPorId: async (id: string) => (id === "ana" ? ANA : null),
}));
vi.mock("@/lib/permisos", () => ({ cadenaHasta: async () => ["carpeta", "cliente"] }));
vi.mock("@/lib/responsables", () => ({
  responsablesDe: async () => ({ carpeta: "beto", cliente: "ana" }),
}));

const { avisar } = await import("@/lib/avisar");

describe("la herencia de quién lleva un trabajo", () => {
  it("una persona que ya no está no corta la cadena: le llega a la de arriba", async () => {
    await avisar({
      clase: "aprobo",
      clienteId: "cliente",
      cliente: "Cafe",
      carpetaId: "carpeta",
      carpeta: "Logos",
      detalle: "stickers",
    });
    expect(mandados, "El aviso no le llegó a nadie").toEqual(["ana@prueba.local"]);
  });
});
