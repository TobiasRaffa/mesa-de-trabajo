// `avisar` contesta si el aviso llegó a alguien, no si todo salió perfecto.
//
// Mandaba el correo y después anotaba el aviso; si lo segundo fallaba,
// contestaba «no salió», y el recordatorio liberaba su marca: en la próxima
// carga del tablero el mismo correo salía otra vez. Un correo ya mandado no se
// puede desmandar.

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
vi.mock("@/lib/equipo", () => ({
  quienesRecibenTodo: async () => [
    { id: "p1", nombre: "Nari", correo: "nari@prueba.local", clientes: "todos" },
  ],
  personaPorId: async () => null,
}));
vi.mock("@/lib/permisos", () => ({ cadenaHasta: async () => [] }));
vi.mock("@/lib/responsables", () => ({ responsablesDe: async () => ({}) }));
vi.mock("@/lib/avisos", async (original) => ({
  ...(await original<typeof import("@/lib/avisos")>()),
  anotarAviso: vi.fn(async () => {}),
}));

const { avisar } = await import("@/lib/avisar");
const { anotarAviso } = await import("@/lib/avisos");

const UN_AVISO = {
  clase: "vencio" as const,
  clienteId: "cli",
  cliente: "Cafe",
  carpetaId: "car",
  carpeta: "Logos",
  detalle: "stickers",
};

beforeEach(() => {
  mandados.length = 0;
  vi.mocked(anotarAviso).mockReset();
});

describe("avisar", () => {
  it("si el correo salió pero no se pudo anotar, contesta que llegó", async () => {
    vi.mocked(anotarAviso).mockRejectedValueOnce(new Error("la base no contesta"));

    expect(await avisar(UN_AVISO), "Contestó «no llegó» con el correo ya mandado").toBe(true);
    expect(mandados).toHaveLength(1);
  });

  it("si no salió el correo ni se pudo anotar, contesta que no llegó", async () => {
    const { mandarCorreo } = await import("@/lib/correo");
    vi.mocked(mandarCorreo).mockResolvedValueOnce({ estado: "fallo", motivo: "x" } as never);
    vi.mocked(anotarAviso).mockRejectedValueOnce(new Error("la base no contesta"));

    expect(await avisar(UN_AVISO)).toBe(false);
  });

  it("si todo sale bien, contesta que llegó", async () => {
    expect(await avisar(UN_AVISO)).toBe(true);
  });
});
