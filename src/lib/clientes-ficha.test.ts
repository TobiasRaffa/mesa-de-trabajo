// La ficha de un cliente que vino incompleta o dañada.
//
// Una ficha sin token se trataba como si no existiera y se reemplazaba entera:
// el cliente perdía su clave, su teléfono y hasta el estar apagado. Y un valor
// de «habilitado» que no se entendía se leía como «sí».

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
vi.mock("@/lib/google", () => ({
  carpetasCompartidas: vi.fn(async () => [{ id: "cli", name: "Cafe" }]),
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { todosLosClientes } = await import("@/lib/clientes");

const guardada = () => memoriaDePruebas.ver("clientes").cli as Record<string, unknown>;

beforeEach(() => memoriaDePruebas.vaciar());

describe("la ficha de un cliente", () => {
  it("sin token, se completa con uno y conserva todo lo demás", async () => {
    memoriaDePruebas.ver("clientes").cli = {
      habilitado: false,
      tag: "cafeotono",
      telefono: "+54 11 5555 5555",
    };

    const [cliente] = await todosLosClientes();

    expect(cliente.token, "No se le puso token").toMatch(/\S{8,}/);
    expect(cliente).toMatchObject({ habilitado: false, tag: "cafeotono", telefono: "+54 11 5555 5555" });
    expect(guardada()).toMatchObject({ tag: "cafeotono", habilitado: false });
  });

  it("con el token, no se toca", async () => {
    memoriaDePruebas.ver("clientes").cli = { token: "TOKEN-QUE-YA-TENIA", tag: "x" };
    const [cliente] = await todosLosClientes();
    expect(cliente.token).toBe("TOKEN-QUE-YA-TENIA");
  });

  it("un «habilitado» que no se entiende cuenta como apagado; sin el campo, prendido", async () => {
    memoriaDePruebas.ver("clientes").cli = { token: "T1234567890", habilitado: "quizás" };
    expect((await todosLosClientes())[0].habilitado).toBe(false);

    memoriaDePruebas.ver("clientes").cli = { token: "T1234567890" };
    expect((await todosLosClientes())[0].habilitado).toBe(true);
  });
});
