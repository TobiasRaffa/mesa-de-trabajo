// La pantalla de una carpeta también pregunta por la sección.
//
// **Preguntaba solo si la carpeta era de un cliente suyo.** Con la dirección
// escrita a mano, quien no entra a «Facturas» abría la carpeta «Facturas» de un
// cliente suyo y veía los nombres, las fechas y los enlaces. El árbol y la
// ventana del tablero ya lo frenaban; esta puerta se había quedado afuera.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Seccion } from "@/dominio/roles";

const CLIENTE = { id: "cli", nombre: "Cafe", habilitado: true, vueltasIncluidas: undefined };
let secciones: Seccion[] = [];

vi.mock("@/lib/sesion", () => ({ misSecciones: vi.fn(async () => secciones) }));
vi.mock("@/lib/permisos", () => ({ cadenaHasta: vi.fn(async () => ["x", "cli"]) }));
vi.mock("@/admin/datos/clientes", () => ({
  miCliente: vi.fn(async () => CLIENTE),
  clienteDeMiCarpeta: vi.fn(async () => CLIENTE),
  esCarpetaDeMiCliente: vi.fn(async () => true),
  todosMisClientes: vi.fn(async () => [CLIENTE]),
  // La regla de verdad vive en `laSeccionLaAbre` y tiene sus pruebas
  // (`lecturas-facturas.test.ts`); acá se mira que la pantalla la pregunte.
  // Con el cliente ya sabido: los dos identificadores llegan por la dirección.
  laSeccionLaAbre: vi.fn(async (id: string, _cliente: unknown, mias: readonly Seccion[]) =>
    id === "facturas"
      ? mias.includes("facturas")
      : mias.includes("clientes") || mias.includes("tablero")
  ),
}));
vi.mock("@/lib/google", () => ({
  datosDeCarpeta: vi.fn(async (id: string) => ({ id, name: id })),
  subcarpetasDe: vi.fn(async () => []),
}));
vi.mock("@/lib/ajustes", () => ({
  ajustesDe: vi.fn(async () => ({ visible: true, vista: "lista" })),
  ajustesDeVarias: vi.fn(async () => ({})),
  esCarpetaReservada: () => false,
}));
vi.mock("@/lib/trabajos", () => ({
  trabajosDeLaCarpeta: vi.fn(async () => ({ agrupadas: [], pendientes: [] })),
}));
vi.mock("@/lib/piezas", () => ({ estadosDe: vi.fn(async () => ({})) }));
vi.mock("@/lib/publicaciones", () => ({ publicacionesDe: vi.fn(async () => ({})) }));
vi.mock("@/lib/comentariosDelCliente", () => ({
  conLosComentariosDelCliente: vi.fn(async () => ({ estados: {}, sinCopiar: {} })),
}));

const { carpetaParaFechar, historiaConComentariosDeCarpeta } = await import(
  "@/admin/datos/carpetas"
);

beforeEach(() => {
  secciones = [];
});

describe("la carpeta «Facturas» por su dirección", () => {
  it("no la abre quien no entra a Facturas", async () => {
    secciones = ["clientes", "tablero"];
    await expect(carpetaParaFechar("cli", "facturas")).rejects.toThrow();
    await expect(historiaConComentariosDeCarpeta("cli", "facturas")).rejects.toThrow();
  });

  it("la abre quien factura", async () => {
    secciones = ["facturas"];
    await expect(carpetaParaFechar("cli", "facturas")).resolves.toMatchObject({
      carpeta: { id: "facturas" },
    });
    await expect(historiaConComentariosDeCarpeta("cli", "facturas")).resolves.toEqual([]);
  });
});

describe("una carpeta de trabajo", () => {
  it("la abre quien lleva los clientes", async () => {
    secciones = ["clientes"];
    await expect(carpetaParaFechar("cli", "logos")).resolves.toMatchObject({
      carpeta: { id: "logos" },
    });
  });

  it("no quien solo factura", async () => {
    secciones = ["facturas"];
    await expect(carpetaParaFechar("cli", "logos")).rejects.toThrow();
  });
});

describe("un cliente apagado", () => {
  // La pregunta de antes buscaba al cliente entre los habilitados; ahora que
  // el cliente llega sabido, lo apagado se mira acá.
  it("no abre ninguna carpeta", async () => {
    secciones = ["clientes", "facturas"];
    const { miCliente } = await import("@/admin/datos/clientes");
    vi.mocked(miCliente).mockResolvedValueOnce({ ...CLIENTE, habilitado: false } as never);
    await expect(carpetaParaFechar("cli", "logos")).rejects.toThrow(/sección/);
  });
});
