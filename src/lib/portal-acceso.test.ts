// Por dónde entró un navegador con links de carpeta.
//
// Dos cosas que pasaron:
//
//   - **Apagar una carpeta no cortaba a quien ya había entrado.** La puerta
//     dejaba de abrir, pero con la galleta —dura treinta días— las acciones,
//     los archivos y el chat seguían andando.
//   - **Con dos links de carpeta del mismo cliente, valía solo el primero.** Las
//     dos carpetas abrían, pero en la segunda todo contestaba «No encontramos
//     esa carpeta.».

import { beforeEach, describe, expect, it, vi } from "vitest";

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

/** El cliente de prueba. `tagDesde` se cambia en la prueba de cambiar el tag. */
const elCliente: { id: string; nombre: string; habilitado: boolean; token: string; tag: string; tagDesde?: number } = {
  id: "cli",
  nombre: "Cafe Otono",
  habilitado: true,
  token: "token-del-cliente",
  tag: "t",
};
vi.mock("@/lib/clientes", () => ({
  clientesHabilitados: vi.fn(async () => [{ ...elCliente }]),
}));
vi.mock("@/lib/google", () => ({
  subcarpetasDe: vi.fn(async (id: string) =>
    id === "cli"
      ? [
          { id: "sept", name: "Septiembre" },
          { id: "oct", name: "Octubre" },
        ]
      : []
  ),
}));

const { entradaDe, nombreDeGalleta, valorDeGalleta } = await import("@/lib/acceso");
const { linkDeCarpeta, mostrarUOcultar } = await import("@/lib/ajustes");

/** Un frasco de galletas con las de estos links, firmadas como las firma la puerta. */
async function galletasDe(...tokens: string[]) {
  return galletasDeOtro(elCliente.id, ...tokens);
}

/** Lo mismo, pero firmadas para el cliente que se diga. */
async function galletasDeOtro(clienteId: string, ...tokens: string[]) {
  const frasco = new Map<string, { value: string }>();
  for (const token of tokens) {
    frasco.set(await nombreDeGalleta(token), {
      value: await valorDeGalleta(token, { id: clienteId, tagDesde: elCliente.tagDesde }),
    });
  }
  return { get: (nombre: string) => frasco.get(nombre) };
}

beforeEach(() => {
  delete elCliente.tagDesde;
  const ajustes = memoriaDePruebas.ver("ajustes");
  for (const k of Object.keys(ajustes)) delete ajustes[k];
});

describe("apagar una carpeta corta también a quien ya entró", () => {
  it("con la carpeta escondida, la galleta de su link ya no abre nada", async () => {
    const token = await linkDeCarpeta("sept");
    const galletas = await galletasDe(token);
    expect((await entradaDe(galletas))?.carpeta).toBe("sept");

    await mostrarUOcultar("sept", false);

    expect(
      await entradaDe(galletas),
      "La puerta ya no abre; las acciones y /api tampoco pueden."
    ).toBeNull();
  });
});

describe("dos links de carpeta del mismo cliente", () => {
  it("la entrada lleva las dos carpetas, no solo la primera", async () => {
    const tSept = await linkDeCarpeta("sept");
    const tOct = await linkDeCarpeta("oct");

    const entrada = await entradaDe(await galletasDe(tSept, tOct));

    expect(entrada?.cliente.id).toBe("cli");
    expect([...(entrada?.carpetas ?? [])].sort()).toEqual(["oct", "sept"]);
    // La primera sigue siendo la de siempre, para quien todavía mire una sola.
    expect(entrada?.carpetas).toContain(entrada?.carpeta);
  });

  it("una de las dos escondida: queda la otra", async () => {
    const tSept = await linkDeCarpeta("sept");
    const tOct = await linkDeCarpeta("oct");
    await mostrarUOcultar("sept", false);

    const entrada = await entradaDe(await galletasDe(tSept, tOct));
    expect(entrada?.carpeta).toBe("oct");
    expect(entrada?.carpetas).toEqual(["oct"]);
  });
});

// **Desde un link de carpeta el cliente se sabe después**, y la firma se
// verifica con el tag de ese cliente: cambiarle el tag echa también a quien
// entró por una carpeta, sin margen de relojes.
describe("cambiarle el tag al cliente corta los links de carpeta", () => {
  it("la galleta firmada con el tag anterior ya no abre la carpeta", async () => {
    elCliente.tagDesde = Date.now() - 60_000;
    const token = await linkDeCarpeta("sept");
    const galletas = await galletasDe(token);
    expect((await entradaDe(galletas))?.carpeta).toBe("sept");

    elCliente.tagDesde = Date.now();
    expect(await entradaDe(galletas)).toBeNull();
  });
});

// **La galleta queda atada al cliente que puso la clave.** Si la carpeta del
// link se muda a otro cliente, la galleta que se ganó con la clave del
// primero no abre nada del segundo.
describe("una galleta de otro cliente", () => {
  it("no abre la carpeta aunque el link sea el mismo", async () => {
    const token = await linkDeCarpeta("sept");
    expect((await entradaDe(await galletasDe(token)))?.carpeta).toBe("sept");
    expect(await entradaDe(await galletasDeOtro("otro-cliente", token))).toBeNull();
  });
});
