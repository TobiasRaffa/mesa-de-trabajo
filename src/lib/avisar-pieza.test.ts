// Si la pieza tiene su propio responsable, el aviso le llega a esa persona y no
// a quien lleva la carpeta.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
const mandados: string[] = [];
vi.mock("@/lib/correo", () => ({
  correoConfigurado: () => true,
  mandarCorreo: vi.fn(async (para: string) => {
    mandados.push(para);
    return { estado: "enviado" };
  }),
}));
const JUAN = { id: "juan", nombre: "Juan", correo: "juan@prueba.local", clientes: "todos" };
const MARIA = { id: "maria", nombre: "María", correo: "maria@prueba.local", clientes: "todos" };
vi.mock("@/lib/equipo", () => ({
  quienesRecibenTodo: async () => [],
  personaPorId: async (id: string) => ({ juan: JUAN, maria: MARIA })[id] ?? null,
}));
vi.mock("@/lib/permisos", () => ({ cadenaHasta: async () => ["carpeta", "cliente"] }));
vi.mock("@/lib/responsables", () => ({
  responsablesDe: async (ids: string[]) => {
    const puestos: Record<string, string> = { carpeta: "juan", pieza: "maria" };
    return Object.fromEntries(ids.filter((id) => id in puestos).map((id) => [id, puestos[id]]));
  },
}));

const { avisar } = await import("@/lib/avisar");

const base = {
  cliente: "Cafe",
  clienteId: "cliente",
  carpetaId: "carpeta",
  carpeta: "Logos",
  detalle: "stickers",
};

describe("el responsable de la pieza", () => {
  beforeEach(() => {
    mandados.length = 0;
  });

  it("con la pieza, le llega a quien la lleva y no a quien lleva la carpeta", async () => {
    // `pidio_extra` no se acumula: así el aviso no se suma a uno anterior.
    await avisar({ ...base, clase: "pidio_extra", piezaId: "pieza" });
    expect(mandados).toEqual(["maria@prueba.local"]);
  });

  it("sin la pieza, sigue llegándole a quien lleva la carpeta", async () => {
    await avisar({ ...base, clase: "pidio_extra" });
    expect(mandados).toEqual(["juan@prueba.local"]);
  });
});
