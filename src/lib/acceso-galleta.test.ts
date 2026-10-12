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
    const entro = Date.now() - 60_000;
    const valor = await valorDeGalleta(TOKEN, entro);
    expect(await galletaValida(TOKEN, valor, entro - 1000)).toBe(true);
    expect(await galletaValida(TOKEN, valor, Date.now())).toBe(false);
  });

  it("no abre otro link ni acepta una inventada", async () => {
    const valor = await valorDeGalleta(TOKEN);
    expect(await galletaValida("OtroTokenDe16ch", valor)).toBe(false);
    expect(await galletaValida(TOKEN, "123.firmafalsa")).toBe(false);
    expect(await galletaValida(TOKEN, undefined)).toBe(false);
  });
});
