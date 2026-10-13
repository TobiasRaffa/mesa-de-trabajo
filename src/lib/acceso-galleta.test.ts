// La galleta del portal y el tag del cliente.
//
// Lo que se prueba: una galleta abre su link; cambiar el tag del cliente echa a
// quien había entrado antes; una galleta de otro link o inventada no abre nada.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { galletaValida, valorDeGalleta } = await import("@/lib/acceso");

const TOKEN = "TokenDePrueba016";

describe("la galleta del portal", () => {
  it("abre el link para el que se firmó", async () => {
    const valor = await valorDeGalleta(TOKEN);
    expect(await galletaValida(TOKEN, valor)).toBe(true);
  });

  it("deja de valer si después le cambiaron el tag al cliente", async () => {
    const tagViejo = Date.now() - 60_000;
    const valor = await valorDeGalleta(TOKEN, tagViejo);
    expect(await galletaValida(TOKEN, valor, tagViejo)).toBe(true);
    expect(await galletaValida(TOKEN, valor, Date.now())).toBe(false);
  });

  // **Sin margen.** Antes se comparaban fechas con dos segundos de tolerancia:
  // una galleta emitida justo después del cambio, con el tag viejo, seguía
  // valiendo. Ahora la firma lleva el tag adentro.
  it("una galleta del tag anterior falla aunque se haya emitido después del cambio", async () => {
    const tagViejo = Date.now() - 60_000;
    const tagNuevo = Date.now() - 1000;
    const valor = await valorDeGalleta(TOKEN, tagViejo, Date.now());
    expect(await galletaValida(TOKEN, valor, tagNuevo)).toBe(false);
    expect(await galletaValida(TOKEN, await valorDeGalleta(TOKEN, tagNuevo), tagNuevo)).toBe(true);
  });

  it("no acepta una de más de treinta días ni una del futuro, aunque esté bien firmada", async () => {
    const dia = 24 * 60 * 60 * 1000;
    const vieja = await valorDeGalleta(TOKEN, undefined, Date.now() - 31 * dia);
    expect(await galletaValida(TOKEN, vieja)).toBe(false);
    const casiVencida = await valorDeGalleta(TOKEN, undefined, Date.now() - 29 * dia);
    expect(await galletaValida(TOKEN, casiVencida)).toBe(true);

    const delFuturo = await valorDeGalleta(TOKEN, undefined, Date.now() + 5 * 60_000);
    expect(await galletaValida(TOKEN, delFuturo)).toBe(false);
    const relojAdelantado = await valorDeGalleta(TOKEN, undefined, Date.now() + 30_000);
    expect(await galletaValida(TOKEN, relojAdelantado)).toBe(true);
  });

  it("no abre otro link ni acepta una inventada", async () => {
    const valor = await valorDeGalleta(TOKEN);
    expect(await galletaValida("OtroTokenDe16ch", valor)).toBe(false);
    expect(await galletaValida(TOKEN, "123.firmafalsa")).toBe(false);
    expect(await galletaValida(TOKEN, undefined)).toBe(false);
  });
});
