// Reabrir una pieza aprobada: el plazo del cliente vuelve a correr desde hoy.
//
// Drive, la sesión y el alcance se reemplazan por dobles; el almacén es el de
// memoria, que cumple el contrato entero. Lo que se mira es qué queda guardado.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { piezasDeLaCarpeta, devolverDesdeFinales, moverAFinales } = vi.hoisted(() => ({
  piezasDeLaCarpeta: vi.fn(),
  devolverDesdeFinales: vi.fn(),
  moverAFinales: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
vi.mock("@/lib/sesion", () => ({
  puedoAlgunaDe: vi.fn(async () => true),
  puedoVer: vi.fn(async () => true),
  firmaDeAgencia: vi.fn(async () => "El equipo"),
  contrasenaDeQuienEsta: vi.fn(async () => true),
}));
vi.mock("@/admin/datos/clientes", () => ({
  // Las carpetas de estas pruebas son de trabajo: ninguna cuelga de «Facturas».
  clienteDeMiCarpetaDeTrabajo: vi.fn(async () => ({ id: "cliente" })),
  esCarpetaDeTrabajoMia: vi.fn(async () => true),
  esDeFacturasDe: vi.fn(async () => false),
  esClienteMioAunqueApagado: vi.fn(async () => true),
  esCarpetaMia: vi.fn(async () => true),
  clienteDeMiCarpeta: vi.fn(async () => ({ id: "cliente" })),
  clienteDeMiCarpetaOFalla: vi.fn(async () => ({ id: "cliente" })),
  miCliente: vi.fn(async () => ({ id: "cliente" })),
  misCarpetas: vi.fn(async () => new Set<string>()),
  misClientes: vi.fn(async () => [{ id: "cliente" }]),
  todosMisClientes: vi.fn(async () => [{ id: "cliente" }]),
  esDeMisClientes: vi.fn(async () => true),
  misAvisos: vi.fn(async () => []),
}));
vi.mock("@/lib/entregasFinales", async (original) => ({
  ...(await original<typeof import("@/lib/entregasFinales")>()),
  devolverDesdeFinales,
  moverAFinales,
}));
vi.mock("@/lib/piezas", async (original) => ({
  ...(await original<typeof import("@/lib/piezas")>()),
  piezasDeLaCarpeta,
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { reabrirPieza } = await import("@/app/(admin)/gestion/acciones");

const CARPETA = "carpeta-1";
const PIEZA = `${CARPETA}::stickers.jpg`;
const piezas = memoriaDePruebas.ver("piezas");

beforeEach(() => {
  memoriaDePruebas.vaciar();
  devolverDesdeFinales.mockReset();
  moverAFinales.mockReset();
  piezasDeLaCarpeta.mockResolvedValue([
    { id: "A", name: "stickers.jpg", mimeType: "image/jpeg" },
    { id: "B", name: "V2 stickers.jpg", mimeType: "image/jpeg" },
  ]);
});

describe("reabrir una pieza aprobada", () => {
  it("el plazo arranca desde la reapertura, no desde la entrega de hace semanas", async () => {
    // **Conservaba la fecha de la entrega original.** La pieza volvía a
    // esperar al cliente con un vencimiento que ya había pasado: el tablero la
    // pintaba vencida en el acto, salía el aviso de «venció» y el cliente veía
    // una fecha en el pasado.
    piezas[PIEZA] = {
      carpetaId: CARPETA,
      estado: "final",
      ronda: 1,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      entregadaEl: "2026-08-01T12:00:00.000Z",
      versionEntregada: 2,
      archivos: ["A", "B"],
      historia: [],
    };
    const antes = new Date().toISOString();

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r.ok).toBe(true);
    const guardada = piezas[PIEZA] as { estado: string; entregadaEl?: string; versionEntregada?: number };
    expect(guardada.estado).not.toBe("final");
    expect(guardada.entregadaEl! >= antes, `entregadaEl quedó en ${guardada.entregadaEl}`).toBe(true);
    // Lo que el cliente tiene delante sigue siendo la vuelta que aprobó.
    expect(guardada.versionEntregada).toBe(2);
  });
});

/** Una pieza aprobada y ya pasada a «Entregas finales». */
const enFinales = () => ({
  carpetaId: CARPETA,
  estado: "final",
  ronda: 1,
  rondasExtra: 0,
  cambios: [],
  enviada: false,
  mudada: true,
  archivoMudado: "B",
  entregadaEl: "2026-08-01T12:00:00.000Z",
  versionEntregada: 2,
  archivos: ["A", "B"],
  historia: [],
});

type Guardada = {
  estado: string;
  mudada: boolean;
  archivoMudado?: string;
  historia: Array<{ que: string }>;
};

describe("reabrir una pieza que estaba en «Entregas finales»", () => {
  it("si Drive falla de pasada, no la reabre y dice por qué", async () => {
    piezas[PIEZA] = enFinales();
    devolverDesdeFinales.mockResolvedValue({ movida: false, motivo: "Drive no contestó.", permanente: false });

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r.ok).toBe(false);
    const guardada = piezas[PIEZA] as Guardada;
    expect(guardada.estado).toBe("final");
    expect(guardada.mudada).toBe(true);
  });

  // **Esperar no arregla un archivo que ya no está ahí.** La pieza quedaba
  // aprobada para siempre: cada intento de reabrirla contestaba lo mismo.
  it("si el archivo ya no está en finales, la reabre igual, lo anota y lo avisa", async () => {
    piezas[PIEZA] = enFinales();
    devolverDesdeFinales.mockResolvedValue({
      movida: false,
      motivo: "El archivo ya no está en «Entregas finales».",
      permanente: true,
    });

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r.ok).toBe(true);
    expect(r.motivo).toContain("no se movió");
    const guardada = piezas[PIEZA] as Guardada;
    expect(guardada.estado).not.toBe("final");
    expect(guardada.mudada).toBe(false);
    expect(guardada.archivoMudado).toBeUndefined();
    expect(guardada.historia.map((h) => h.que)).toContain("no_se_pudo_devolver");
  });

  it("devuelta a su carpeta: queda reabierta y fuera de finales", async () => {
    piezas[PIEZA] = enFinales();
    devolverDesdeFinales.mockResolvedValue({ movida: true });

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r).toEqual({ ok: true, motivo: "La pieza volvió a manos del cliente." });
    expect((piezas[PIEZA] as Guardada).mudada).toBe(false);
    expect(moverAFinales).not.toHaveBeenCalled();
  });
});

// **Lo único que explica una pieza que estaba cerrada y volvió.** El botón
// reabría sin preguntar nada, así que en la historia quedaba «Reabrió la pieza
// para que el cliente la vuelva a mirar» y nada más: ni quien la reabrió se
// acordaba a la semana, ni el cliente —que recibe el trabajo de vuelta—
// tenía con qué entender por qué.
describe("reabrir deja escrito por qué", () => {
  const aprobada = () => ({
    carpetaId: CARPETA,
    estado: "final" as const,
    ronda: 1,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    entregadaEl: "2026-08-01T12:00:00.000Z",
    versionEntregada: 2,
    archivos: ["A", "B"],
    historia: [],
  });

  it("el motivo queda en la historia de la pieza", async () => {
    piezas[PIEZA] = aprobada();

    const r = await reabrirPieza(CARPETA, PIEZA, "  mandamos el logo sin el fondo nuevo  ");

    expect(r.ok).toBe(true);
    const guardada = piezas[PIEZA] as { historia: Array<{ que: string; detalle?: string }> };
    const reapertura = guardada.historia.find((h) => h.que === "reabierta_por_agencia");
    expect(reapertura, "no quedó anotada la reapertura").toBeDefined();
    // Sin los espacios de los costados: lo escribe una persona apurada.
    expect(reapertura!.detalle).toBe("mandamos el logo sin el fondo nuevo");
  });

  it("sin motivo no la reabre, y la pieza queda como estaba", async () => {
    piezas[PIEZA] = aprobada();

    const r = await reabrirPieza(CARPETA, PIEZA, "   ");

    expect(r.ok).toBe(false);
    expect((piezas[PIEZA] as { estado: string }).estado).toBe("final");
  });

  it("un motivo larguísimo se recorta y no se guarda entero", async () => {
    // Llega del navegador: el `maxLength` del campo es una sugerencia, no un
    // freno. Sin tope, un pegado de mil líneas entra tal cual a la base.
    piezas[PIEZA] = aprobada();

    const r = await reabrirPieza(CARPETA, PIEZA, "x".repeat(5000));

    expect(r.ok).toBe(true);
    const guardada = piezas[PIEZA] as { historia: Array<{ que: string; detalle?: string }> };
    const reapertura = guardada.historia.find((h) => h.que === "reabierta_por_agencia");
    expect(reapertura!.detalle!.length).toBeLessThanOrEqual(200);
  });
});

// **El archivo aprobado lo movieron a mano a «Entregas finales».** La
// aplicación no lo sabía —la pieza no estaba marcada como mudada— y reabría
// igual: el cliente recibía para revisar una pieza cuyo archivo ya no estaba
// en la carpeta.
describe("reabrir una pieza cuyo archivo aprobado se movió a mano", () => {
  /** Aprobó la V3, «C», que ya no está en la carpeta: quedan la V1 y la V2. */
  const movidaAMano = () => ({
    carpetaId: CARPETA,
    estado: "final" as const,
    ronda: 2,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    entregadaEl: "2026-08-01T12:00:00.000Z",
    versionEntregada: 3,
    archivoEntregado: "C",
    archivos: ["A", "B", "C"],
    historia: [],
  });

  it("si se puede traer de vuelta, lo trae y la reabre", async () => {
    piezas[PIEZA] = movidaAMano();
    devolverDesdeFinales.mockResolvedValue({ movida: true });

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r.ok).toBe(true);
    expect(devolverDesdeFinales).toHaveBeenCalledWith("cliente", "C", CARPETA);
    const guardada = piezas[PIEZA] as Guardada;
    expect(guardada.estado).not.toBe("final");
    expect(guardada.historia.map((h) => h.que)).toContain("devuelta_a_su_carpeta");
  });

  it("si no se puede, no la reabre y dice qué falta", async () => {
    piezas[PIEZA] = movidaAMano();
    devolverDesdeFinales.mockResolvedValue({
      movida: false,
      motivo: "El archivo ya no está en «Entregas finales».",
      permanente: true,
    });

    const r = await reabrirPieza(CARPETA, PIEZA, "mandaron el archivo equivocado");

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain("no está en su carpeta");
    expect((piezas[PIEZA] as Guardada).estado).toBe("final");
  });
});
