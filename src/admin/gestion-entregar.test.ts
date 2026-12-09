// Entregar, renovar links y contestar una revisión adicional, sobre un Drive
// de mentira y el almacén de memoria.
//
// Lo que se mira es qué queda guardado y qué se le promete al cliente: que no
// se entregue lo que no ve, que el plazo del mensaje sea el que de verdad
// corre y que entregar con otros días no le cambie el plazo a lo que ya estaba
// revisando.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { piezasDeLaCarpeta, subcarpetasDe, cadenaHasta, avisar, renovarLink } = vi.hoisted(
  () => ({
    piezasDeLaCarpeta: vi.fn(),
    subcarpetasDe: vi.fn(async (_id: string): Promise<Array<{ id: string; name: string }>> => []),
    cadenaHasta: vi.fn(async (_id: string, _raiz: string): Promise<string[]> => []),
    avisar: vi.fn(async (_o: Record<string, unknown>) => true),
    renovarLink: vi.fn(async () => "nuevo-del-cliente"),
  })
);

const CLIENTE = {
  id: "cliente",
  nombre: "Café Otoño",
  token: "tok",
  telefono: "",
  vueltasIncluidas: undefined,
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
vi.mock("@/lib/sesion", () => ({
  puedoAlgunaDe: vi.fn(async () => true),
  puedoVer: vi.fn(async () => true),
  firmaDeAgencia: vi.fn(async () => "El equipo"),
  contrasenaDeQuienEsta: vi.fn(async () => true),
  misSecciones: vi.fn(async () => ["clientes"]),
}));
vi.mock("@/admin/datos/clientes", () => ({
  clienteDeMiCarpetaDeTrabajo: vi.fn(async () => CLIENTE),
  clienteDeMiCarpetaOFalla: vi.fn(async () => CLIENTE),
  clienteDeMiCarpeta: vi.fn(async () => CLIENTE),
  esCarpetaDeTrabajoMia: vi.fn(async () => true),
  esDeFacturasDe: vi.fn(async () => false),
  esClienteMioAunqueApagado: vi.fn(async () => true),
  esCarpetaMia: vi.fn(async () => true),
  miCliente: vi.fn(async () => CLIENTE),
  misCarpetas: vi.fn(async () => new Set(["banners", "logos"])),
  misClientes: vi.fn(async () => [CLIENTE]),
  todosMisClientes: vi.fn(async () => [CLIENTE]),
  esDeMisClientes: vi.fn(async () => true),
  misAvisos: vi.fn(async () => []),
}));
vi.mock("@/lib/google", async (original) => ({
  ...(await original<typeof import("@/lib/google")>()),
  subcarpetasDe,
  datosDeCarpeta: vi.fn(async (id: string) => ({ id, name: id })),
}));
vi.mock("@/lib/permisos", async (original) => ({
  ...(await original<typeof import("@/lib/permisos")>()),
  cadenaHasta,
}));
vi.mock("@/lib/avisar", () => ({ avisar }));
vi.mock("@/lib/clientes", async (original) => ({
  ...(await original<typeof import("@/lib/clientes")>()),
  renovarLink,
}));
vi.mock("@/lib/equipo", async (original) => ({
  ...(await original<typeof import("@/lib/equipo")>()),
  nombresDelEquipo: vi.fn(async () => new Map()),
}));
vi.mock("@/lib/piezas", async (original) => ({
  ...(await original<typeof import("@/lib/piezas")>()),
  piezasDeLaCarpeta,
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const {
  entregarCarpeta,
  rechazarExtraDePieza,
  renovarLinkDeCarpeta,
  renovarLinkDeCliente,
} = await import("@/app/(admin)/gestion/acciones");
const { ponerPlazo, plazosDe } = await import("@/lib/plazos");
const { carpetasConLink, linkDeCarpeta } = await import("@/lib/ajustes");
const { contenidoDe } = await import("@/admin/datos/arbol");

const CARPETA = "banners";
const piezas = memoriaDePruebas.ver("piezas");
const ajustes = memoriaDePruebas.ver("ajustes");

const archivo = (id: string, name: string, mimeType = "image/jpeg") => ({
  id,
  name,
  mimeType,
  modifiedTime: "2026-09-01T10:00:00Z",
});

beforeEach(() => {
  memoriaDePruebas.vaciar();
  avisar.mockClear();
  renovarLink.mockClear();
  cadenaHasta.mockReset();
  cadenaHasta.mockResolvedValue([]);
  subcarpetasDe.mockReset();
  subcarpetasDe.mockResolvedValue([]);
});

describe("se entrega solo lo que el cliente ve", () => {
  // El portal muestra lo visible que tenga alguna vuelta imagen o PDF. Se
  // entregaba todo: el `.ai` le arrancaba el plazo, le mandaba recordatorios y
  // el mensaje decía «2 piezas» donde el cliente veía una.
  it("un .ai en curso no se entrega", async () => {
    piezasDeLaCarpeta.mockResolvedValue([
      archivo("J", "logo.jpg"),
      archivo("I", "logo-trabajo.ai", "application/postscript"),
    ]);

    const r = await entregarCarpeta(CARPETA);

    expect(r).toMatchObject({ ok: true, entregadas: 1 });
    expect((piezas[`${CARPETA}::logo-trabajo.ai`] as { estado?: string } | undefined)?.estado)
      .not.toBe("entregada");
  });

  it("una pieza escondida tampoco", async () => {
    piezasDeLaCarpeta.mockResolvedValue([archivo("J", "logo.jpg"), archivo("K", "banner.jpg")]);
    ajustes["K"] = { visible: false, vista: "lista" };

    const r = await entregarCarpeta(CARPETA);

    expect(r).toMatchObject({ ok: true, entregadas: 1 });
  });

  it("de a una, dice que el cliente no la ve", async () => {
    piezasDeLaCarpeta.mockResolvedValue([
      archivo("I", "logo-trabajo.ai", "application/postscript"),
    ]);

    const r = await entregarCarpeta(CARPETA, `${CARPETA}::logo-trabajo.ai`);

    expect(r.ok).toBe(false);
  });

  it("el árbol cuenta igual: «Entregar 1», no 2", async () => {
    piezasDeLaCarpeta.mockResolvedValue([
      archivo("J", "logo.jpg"),
      archivo("I", "logo-trabajo.ai", "application/postscript"),
    ]);

    const contenido = await contenidoDe(CARPETA, { dias: 3, responsable: null });

    expect(contenido.resumen.sinEntregar).toBe(1);
    expect(contenido.archivos.find((a) => a.nombre === "logo-trabajo")?.entregable).toBe(false);
  });
});

describe("el plazo que se le promete al cliente", () => {
  it("sale de la carpeta del medio, no salta al cliente", async () => {
    // cliente: 3 días, «Banners»: 7, «Septiembre» sin nada. Se miraba la
    // carpeta y el cliente, y el mensaje prometía 3.
    cadenaHasta.mockResolvedValue(["septiembre", "banners", "cliente"]);
    await ponerPlazo("cliente", 3);
    await ponerPlazo("banners", 7);
    piezasDeLaCarpeta.mockResolvedValue([archivo("J", "post.jpg")]);

    const r = await entregarCarpeta("septiembre");

    expect(r.ok && r.avisar?.dias).toBe(7);
  });

  it("entregar la tanda con otros días no le cambia el plazo a lo que ya se revisa", async () => {
    // P1 está con el cliente, con 7 días propios. Se entrega P2 con 2: el
    // plazo se guardaba en la carpeta, y eso borraba los 7 de P1.
    piezasDeLaCarpeta.mockResolvedValue([archivo("A", "p1.jpg"), archivo("B", "p2.jpg")]);
    piezas[`${CARPETA}::p1.jpg`] = {
      carpetaId: CARPETA,
      estado: "entregada",
      ronda: 0,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      entregadaEl: "2026-09-01T12:00:00.000Z",
      versionEntregada: 1,
      archivoEntregado: "A",
      archivos: ["A"],
      historia: [],
    };
    await ponerPlazo(`${CARPETA}::p1.jpg`, 7);

    const r = await entregarCarpeta(CARPETA, undefined, 2);

    expect(r).toMatchObject({ ok: true, entregadas: 1 });
    expect(r.ok && r.avisar?.dias).toBe(2);
    const quedaron = await plazosDe([`${CARPETA}::p1.jpg`, `${CARPETA}::p2.jpg`, CARPETA]);
    expect(quedaron[`${CARPETA}::p1.jpg`]).toBe(7);
    expect(quedaron[`${CARPETA}::p2.jpg`]).toBe(2);
    expect(quedaron[CARPETA]).toBeUndefined();
  });

  it("si el aviso falla después de guardar, la entrega vale igual", async () => {
    piezasDeLaCarpeta.mockResolvedValue([archivo("J", "post.jpg")]);
    avisar.mockRejectedValueOnce(new Error("correo caído"));

    const r = await entregarCarpeta(CARPETA);

    expect(r).toMatchObject({ ok: true, entregadas: 1 });
  });
});

describe("el link de una carpeta se puede cortar", () => {
  it("renovarlo deja de abrir el viejo", async () => {
    const viejo = await linkDeCarpeta(CARPETA);

    const r = await renovarLinkDeCarpeta(CARPETA);

    expect(r.ok).toBe(true);
    const abren = await carpetasConLink();
    expect(abren[viejo]).toBeUndefined();
    expect(r.ok && abren[r.token]).toBe(CARPETA);
  });

  it("renovar el del cliente también renueva los de sus carpetas que tenían", async () => {
    // El botón promete que el link viejo deja de funcionar; el de la carpeta
    // seguía abriendo.
    const viejo = await linkDeCarpeta("banners");
    subcarpetasDe.mockResolvedValue([
      { id: "banners", name: "Banners" },
      { id: "logos", name: "Logos" },
    ]);
    const datos = new FormData();
    datos.set("clienteId", "cliente");

    const r = await renovarLinkDeCliente(null, datos);

    expect(r.ok).toBe(true);
    expect(renovarLink).toHaveBeenCalledWith("cliente");
    const abren = await carpetasConLink();
    expect(abren[viejo]).toBeUndefined();
    expect(Object.values(abren)).toEqual(["banners"]);
  });
});

describe("no habilitar la revisión adicional", () => {
  it("la pieza vuelve al cliente sin ronda nueva, y queda anotado", async () => {
    piezasDeLaCarpeta.mockResolvedValue([archivo("A", "stickers.jpg")]);
    piezas[`${CARPETA}::stickers.jpg`] = {
      carpetaId: CARPETA,
      estado: "extra_pedida",
      ronda: 2,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      entregadaEl: "2026-09-01T12:00:00.000Z",
      versionEntregada: 1,
      archivos: ["A"],
      historia: [],
    };

    const r = await rechazarExtraDePieza(CARPETA, `${CARPETA}::stickers.jpg`);

    expect(r.ok).toBe(true);
    const guardada = piezas[`${CARPETA}::stickers.jpg`] as {
      estado: string;
      rondasExtra: number;
      historia: Array<{ que: string }>;
    };
    expect(guardada.estado).toBe("en_revision");
    expect(guardada.rondasExtra).toBe(0);
    expect(guardada.historia.map((h) => h.que)).toContain("extra_rechazada");
  });
});
