// «Facturas» es otra sección, también para leer la carpeta.
//
// **La separación llegaba solo a los bytes.** `/api/archivo` y
// `/api/miniatura` elegían entre la sección «facturas» y la del trabajo, pero
// las lecturas de carpeta —el árbol y la historia de la ventana del tablero—
// comprobaban «¿es de un cliente mío?» y nada más. Con eso, alguien de Diseño
// —que tiene prohibido `/gestion/facturas`— listaba los nombres de las
// facturas de sus clientes, con sus fechas y sus enlaces de Drive. Y no hacía
// falta armar el pedido a mano: el árbol dibujaba el abridor igual.

import { beforeEach, describe, expect, it, vi } from "vitest";

const CLIENTE = { id: "cafe", nombre: "Cafe Otoño" };

/** Qué carpeta es de facturas, en esta prueba. */
let DE_FACTURAS = new Set<string>();

vi.mock("@/lib/carpetas", () => ({
  clienteDeCarpetaOFalla: vi.fn(async (id: string) => (id === "ajena" ? null : CLIENTE)),
  clienteDeCarpeta: vi.fn(async () => CLIENTE),
  carpetasConSuCliente: vi.fn(async () => new Map()),
}));

vi.mock("@/lib/permisos", () => ({
  cuelgaDeFacturas: vi.fn(async (id: string) => DE_FACTURAS.has(id)),
  cuelgaDeAlguna: vi.fn(async () => true),
  cadenaHasta: vi.fn(async () => ["x"]),
}));

vi.mock("@/lib/sesion", () => ({
  miAlcance: vi.fn(async () => "todos"),
  quienSoy: vi.fn(async () => ({ id: "yo", nombre: "Yo" })),
}));

vi.mock("@/lib/clientes", () => ({
  clientePorId: vi.fn(async () => CLIENTE),
  clientesHabilitados: vi.fn(async () => [CLIENTE]),
  todosLosClientes: vi.fn(async () => [CLIENTE]),
}));

vi.mock("@/lib/avisos", () => ({ losAvisos: vi.fn(async () => []), loVio: vi.fn(() => true) }));

const { puedoAbrirLaCarpeta } = await import("@/admin/datos/clientes");

beforeEach(() => {
  DE_FACTURAS = new Set(["la-de-facturas"]);
});

describe("una carpeta de trabajo", () => {
  it("la abre quien lleva los clientes", async () => {
    await expect(puedoAbrirLaCarpeta("un-trabajo", ["clientes"])).resolves.toBe(true);
  });

  it("y también quien mira el tablero", async () => {
    await expect(puedoAbrirLaCarpeta("un-trabajo", ["tablero"])).resolves.toBe(true);
  });

  it("pero no quien solo factura", async () => {
    await expect(puedoAbrirLaCarpeta("un-trabajo", ["facturas"])).resolves.toBe(false);
  });
});

describe("la carpeta «Facturas»", () => {
  it("**no la abre quien no entra a Facturas**, aunque el cliente sea suyo", async () => {
    // Es el agujero: la sección estaba separada para la descarga y no para la
    // lista. Quedaba una pantalla con los nombres de las facturas y los
    // recuadros rotos.
    await expect(puedoAbrirLaCarpeta("la-de-facturas", ["clientes", "tablero"])).resolves.toBe(
      false
    );
  });

  it("la abre quien factura", async () => {
    await expect(puedoAbrirLaCarpeta("la-de-facturas", ["facturas"])).resolves.toBe(true);
  });
});

describe("una carpeta que no es de sus clientes", () => {
  it("no se abre con ninguna sección", async () => {
    await expect(
      puedoAbrirLaCarpeta("ajena", ["clientes", "tablero", "facturas"])
    ).resolves.toBe(false);
  });
});

describe("si Drive no contesta", () => {
  it("se relanza, en vez de contestar «no es tuya»", async () => {
    // Callar sería tratar un problema de red como una respuesta: la pantalla
    // diría «Esa carpeta no existe» de una carpeta perfecta, y alguien saldría
    // a buscarla a Drive.
    const { clienteDeCarpetaOFalla } = await import("@/lib/carpetas");
    vi.mocked(clienteDeCarpetaOFalla).mockRejectedValueOnce(new Error("Drive 500"));

    await expect(puedoAbrirLaCarpeta("un-trabajo", ["clientes"])).rejects.toThrow();
  });
});

describe("el cliente sale de comprobar el permiso", () => {
  // La ventana del tablero averiguaba el cliente de la misma carpeta tres
  // veces seguidas: para el permiso, para la historia y adentro de la historia.
  it("`clienteSiPuedoAbrir` devuelve el cliente, o nada, con la misma regla", async () => {
    const { clienteSiPuedoAbrir } = await import("@/admin/datos/clientes");
    await expect(clienteSiPuedoAbrir("un-trabajo", ["clientes"])).resolves.toMatchObject({
      id: "cafe",
    });
    await expect(clienteSiPuedoAbrir("la-de-facturas", ["clientes"])).resolves.toBeNull();
    await expect(clienteSiPuedoAbrir("ajena", ["clientes", "facturas"])).resolves.toBeNull();
  });

  it("`laSeccionLaAbre`, con el cliente ya sabido, no lo vuelve a buscar", async () => {
    const { laSeccionLaAbre } = await import("@/admin/datos/clientes");
    const { clienteDeCarpetaOFalla } = await import("@/lib/carpetas");
    vi.mocked(clienteDeCarpetaOFalla).mockClear();
    const cliente = { ...CLIENTE, habilitado: true } as never;

    await expect(laSeccionLaAbre("la-de-facturas", cliente, ["facturas"])).resolves.toBe(true);
    await expect(laSeccionLaAbre("la-de-facturas", cliente, ["tablero"])).resolves.toBe(false);
    await expect(laSeccionLaAbre("un-trabajo", cliente, ["tablero"])).resolves.toBe(true);
    expect(clienteDeCarpetaOFalla).not.toHaveBeenCalled();
  });
});
