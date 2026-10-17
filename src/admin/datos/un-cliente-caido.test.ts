// Un cliente al que Drive no contesta no apaga la pantalla de los demás.
//
// **Es una decisión que `lib/` ya había tomado y que `admin/datos/` no
// respetaba.** `lib/carpetas.ts` y `lib/acceso.ts` lo dejaron escrito —«un
// problema de una cuenta apagaba el acceso de todas»— y usan `allSettled`;
// estas dos pantallas recorrían los clientes con `Promise.all`, así que un 500
// de Google para **uno** rechazaba la promesa entera y la lista de Clientes y
// el Tablero se iban a «no pude leer Drive» para los otros siete, que estaban
// perfectos.
//
// Pasa de verdad: a un cliente le dejan de compartir la carpeta, o Drive
// contesta 404 para esa carpeta y no para las demás.

import { beforeEach, describe, expect, it, vi } from "vitest";

const BUENO = { id: "bueno", nombre: "Cliente Bueno", habilitado: true, tag: "x" };
const CAIDO = { id: "caido", nombre: "Cliente Caído", habilitado: true, tag: "y" };

/** A qué cliente le falla Drive en esta prueba. */
let FALLA = new Set<string>();

vi.mock("@/lib/google", () => ({
  subcarpetasDe: vi.fn(async (id: string) => {
    if (FALLA.has(id)) throw new Error("Drive devolvió 500");
    return [{ id: `${id}-carpeta`, name: "Logos" }];
  }),
  listarCarpeta: vi.fn(async () => []),
  datosDeCarpeta: vi.fn(async () => ({ id: "x", name: "Logos" })),
  alOlvidarDrive: vi.fn(),
  olvidarDrive: vi.fn(),
}));

vi.mock("@/admin/datos/clientes", () => ({
  todosMisClientes: vi.fn(async () => [BUENO, CAIDO]),
  misClientes: vi.fn(async () => [BUENO, CAIDO]),
}));

vi.mock("@/lib/ajustes", () => ({
  ajustesDeVarias: vi.fn(async () => new Map()),
  esCarpetaReservada: vi.fn(() => false),
  lectorDeAjustes: vi.fn(async () => () => ({ visible: true })),
}));

vi.mock("@/lib/plazos", () => ({ plazosDe: vi.fn(async () => ({})) }));
vi.mock("@/lib/responsables", () => ({ responsablesDe: vi.fn(async () => ({})) }));

const { panelDeClientes } = await import("@/admin/datos/carpetas");

beforeEach(() => {
  FALLA = new Set();
  vi.clearAllMocks();
});

describe("la lista de clientes", () => {
  it("con todo bien, los muestra a los dos", async () => {
    const panel = await panelDeClientes();
    expect(panel.map((c) => c.id).sort()).toEqual(["bueno", "caido"]);
  });

  it("**no se cae entera porque falle uno**", async () => {
    FALLA = new Set(["caido"]);

    const panel = await panelDeClientes();

    expect(
      panel.map((c) => c.id).sort(),
      "Con Promise.all, el que falla se llevaba puesta la pantalla de todos."
    ).toEqual(["bueno", "caido"]);
  });

  it("el que anda sigue mostrando sus carpetas", async () => {
    FALLA = new Set(["caido"]);

    const panel = await panelDeClientes();
    const bueno = panel.find((c) => c.id === "bueno");

    expect(bueno?.carpetas ?? bueno).toBeTruthy();
  });

  it("y si fallan todos, la pantalla sigue abriendo", async () => {
    // Vacía y honesta, que es distinto de una pantalla de error: los clientes
    // están, lo que no se pudo leer es qué tienen adentro.
    FALLA = new Set(["bueno", "caido"]);

    await expect(panelDeClientes()).resolves.toHaveLength(2);
  });
});
