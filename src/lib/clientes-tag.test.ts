// Cambiar el tag de un cliente tiene que llegar hasta la puerta del portal.
//
// Pasó: `ponerTag` guardaba la fecha del cambio, pero al leer los clientes se
// armaba cada uno campo por campo y la fecha se perdía. Cambiar el tag no echaba
// a nadie, y la prueba de la galleta no lo veía porque no pasaba por acá.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
vi.mock("@/lib/google", () => ({
  carpetasCompartidas: vi.fn(async () => [{ id: "cli", name: "Cliente de prueba" }]),
}));

const { clientePorId, ponerTag } = await import("@/lib/clientes");
const { galletaValida, valorDeGalleta } = await import("@/lib/acceso");

describe("el tag de un cliente y quien ya había entrado", () => {
  it("la fecha del cambio llega al cliente que lee la puerta", async () => {
    const antes = await clientePorId("cli");
    expect(antes).not.toBeNull();

    await ponerTag("cli", "nuevo-tag");
    const despues = await clientePorId("cli");
    expect(typeof despues?.tagDesde).toBe("number");
  });

  it("una galleta de antes del cambio ya no abre", async () => {
    const cliente = await clientePorId("cli");
    const valor = await valorDeGalleta(cliente!.token, cliente!.tagDesde, Date.now() - 60_000);
    await ponerTag("cli", "otro-tag");
    const ahora = await clientePorId("cli");
    expect(await galletaValida(ahora!.token, valor, ahora!.tagDesde)).toBe(false);
  });
});
