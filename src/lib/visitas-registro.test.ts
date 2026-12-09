// Anotar una visita nunca impide la visita, pero si falla queda en el registro.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", () => ({
  coleccion: () => ({
    uno: async () => {
      throw new Error("Supabase devolvió 503");
    },
    guardar: async () => undefined,
  }),
}));

const { anotarVisita } = await import("@/lib/visitas");

describe("anotar la visita", () => {
  it("no lanza, y deja el motivo en el registro", async () => {
    // Sin el registro, una base caída se veía del lado de la agencia como un
    // cliente que nunca abrió el link.
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(anotarVisita("cli")).resolves.toBeUndefined();
    expect(registro.mock.calls.flat().map(String).join(" ")).toContain("503");
    registro.mockRestore();
  });
});
