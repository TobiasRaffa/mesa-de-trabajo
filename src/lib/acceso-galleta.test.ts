// La galleta del portal y el tag del cliente.
//
// Lo que se prueba: una galleta abre su link; cambiar el tag del cliente echa a
// quien había entrado antes; una galleta de otro link o inventada no abre nada.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { galletaValida, valorDeGalleta } = await import("@/lib/acceso");

const TOKEN = "TokenDePrueba016";
const CLI = { id: "cli" };
const con = (tagDesde?: number) => ({ id: "cli", tagDesde });

describe("la galleta del portal", () => {
  it("abre el link para el que se firmó", async () => {
    const valor = await valorDeGalleta(TOKEN, CLI);
    expect(await galletaValida(TOKEN, valor, CLI)).toBe(true);
  });

  it("deja de valer si después le cambiaron el tag al cliente", async () => {
    const tagViejo = Date.now() - 60_000;
    const valor = await valorDeGalleta(TOKEN, con(tagViejo));
    expect(await galletaValida(TOKEN, valor, con(tagViejo))).toBe(true);
    expect(await galletaValida(TOKEN, valor, con(Date.now()))).toBe(false);
  });

  // **Sin margen.** Antes se comparaban fechas con dos segundos de tolerancia:
  // una galleta emitida justo después del cambio, con el tag viejo, seguía
  // valiendo. Ahora la firma lleva el tag adentro.
  it("una galleta del tag anterior falla aunque se haya emitido después del cambio", async () => {
    const tagViejo = Date.now() - 60_000;
    const tagNuevo = Date.now() - 1000;
    const valor = await valorDeGalleta(TOKEN, con(tagViejo), Date.now());
    expect(await galletaValida(TOKEN, valor, con(tagNuevo))).toBe(false);
    expect(await galletaValida(TOKEN, await valorDeGalleta(TOKEN, con(tagNuevo)), con(tagNuevo))).toBe(true);
  });

  it("no acepta una de más de treinta días ni una del futuro, aunque esté bien firmada", async () => {
    const dia = 24 * 60 * 60 * 1000;
    const vieja = await valorDeGalleta(TOKEN, con(), Date.now() - 31 * dia);
    expect(await galletaValida(TOKEN, vieja, CLI)).toBe(false);
    const casiVencida = await valorDeGalleta(TOKEN, con(), Date.now() - 29 * dia);
    expect(await galletaValida(TOKEN, casiVencida, CLI)).toBe(true);

    const delFuturo = await valorDeGalleta(TOKEN, con(), Date.now() + 5 * 60_000);
    expect(await galletaValida(TOKEN, delFuturo, CLI)).toBe(false);
    const relojAdelantado = await valorDeGalleta(TOKEN, con(), Date.now() + 30_000);
    expect(await galletaValida(TOKEN, relojAdelantado, CLI)).toBe(true);
  });

  it("no abre otro link ni acepta una inventada", async () => {
    const valor = await valorDeGalleta(TOKEN, CLI);
    expect(await galletaValida("OtroTokenDe16ch", valor, CLI)).toBe(false);
    expect(await galletaValida(TOKEN, "123.firmafalsa", CLI)).toBe(false);
    expect(await galletaValida(TOKEN, undefined, CLI)).toBe(false);
  });

  // **La galleta es del cliente que puso la clave.** Firmaba solo el link: si
  // la carpeta del link se mudaba a otro cliente, la galleta ganada con la
  // clave del primero abría la carpeta en el segundo.
  it("no abre el mismo link para otro cliente", async () => {
    const valor = await valorDeGalleta(TOKEN, { id: "cliente-a", tagDesde: 5 });
    expect(await galletaValida(TOKEN, valor, { id: "cliente-a", tagDesde: 5 })).toBe(true);
    expect(await galletaValida(TOKEN, valor, { id: "cliente-b", tagDesde: 5 })).toBe(false);
  });
});
