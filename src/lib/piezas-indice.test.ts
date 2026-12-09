// El índice de las piezas contesta lo mismo que recorrer la colección entera.
//
// Cada carpeta recorría todas las piezas guardadas cinco veces —huérfanas,
// mudadas, anotadas, aprobadas que se fueron, candidatas de otra carpeta—, y
// con doscientas carpetas y cinco mil piezas un render se iba en segundos de
// CPU. Ahora se arma un índice una vez por pedido. Lo que se prueba acá es que
// **el atajo no cambió ninguna respuesta**, con datos raros incluidos, y que
// una escritura en el medio del pedido no deja al índice mirando la foto
// vieja.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/google", async (original) => ({
  esQueNoEsta: (await original<typeof import("@/lib/google")>()).esQueNoEsta,
  archivosDe: vi.fn(async () => []),
  // Cada archivo «está» en la carpeta que dice su id antes de la barra: así
  // las fichas de otra carpeta cuyo archivo se mudó se pueden adoptar.
  metadatosArchivo: vi.fn(async (id: string) => ({
    id,
    name: id,
    mimeType: "image/png",
    parents: [id.split("/")[0]],
  })),
}));
vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { metadatosArchivo } = await import("@/lib/google");
const { enUnPedido } = await import("@/lib/porPedido");
const {
  aprobadasQueSeFueron,
  archivosAnotadosDe,
  cambiarPieza,
  destrabarLasQueYaPueden,
  estadosDe,
  piezasDeLaCarpeta,
} = await import("@/lib/piezas");

const piezas = () => memoriaDePruebas.ver("piezas") as Record<string, Record<string, unknown>>;

const CARPETAS = ["c0", "c1", "c2", "c3"];
const ESTADOS = ["en_curso", "entregada", "final", "cancelada", "extra_pedida", "inventado"];

/** Un generador con semilla: la misma colección rara en cada corrida. */
function azar(semilla: number) {
  let x = semilla;
  return () => {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    return x / 2 ** 31;
  };
}

/** Una colección con de todo: claves sin `::`, archivos repetidos o que no son texto. */
function coleccionRara(semilla: number, cuantas = 300) {
  const r = azar(semilla);
  const elegir = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  memoriaDePruebas.vaciar();
  for (let n = 0; n < cuantas; n++) {
    const carpeta = elegir(CARPETAS);
    const prefijo = r() < 0.15 ? elegir(CARPETAS) : carpeta;
    const id = r() < 0.1 ? `archivo-suelto-${n}` : `${prefijo}::pieza${n % 40}.pdf`;
    const archivos =
      r() < 0.1
        ? undefined
        : [
            `${elegir(CARPETAS)}/f${Math.floor(r() * 60)}`,
            `${elegir(CARPETAS)}/f${Math.floor(r() * 60)}`,
            ...(r() < 0.1 ? [42, null] : []),
          ];
    piezas()[id] = {
      carpetaId: carpeta,
      estado: elegir(ESTADOS),
      ronda: 0,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: r() < 0.3,
      ...(r() < 0.5 ? { archivoMudado: `mudado-${n}` } : {}),
      ...(archivos ? { archivos } : {}),
      historia: [],
    };
  }
}

// Las respuestas de antes, escritas como estaban: recorriendo todo.
const todas = () => Object.entries(piezas());
const antes = {
  anotadas: (c: string) =>
    Object.fromEntries(
      todas()
        .filter(([id]) => id.startsWith(`${c}::`))
        .map(([id, p]) => [
          id,
          Array.isArray(p.archivos) ? p.archivos.filter((a) => typeof a === "string") : [],
        ])
    ),
  seFueron: (c: string, presentes: string[]) =>
    todas().filter(
      ([id, p]) => p.carpetaId === c && p.estado === "final" && !p.mudada && !presentes.includes(id)
    ).length,
  mudadas: (c: string) =>
    todas()
      .filter(([, p]) => p.mudada && p.carpetaId === c)
      .map(([id, p]) => (p.archivoMudado as string | undefined) ?? id),
};

beforeEach(() => {
  memoriaDePruebas.vaciar();
  vi.mocked(metadatosArchivo).mockClear();
});

describe("el índice contesta lo mismo que recorrer todo", () => {
  for (const semilla of [1, 7, 2026]) {
    it(`con una colección rara (semilla ${semilla})`, async () => {
      coleccionRara(semilla);
      const presentes = Object.keys(piezas()).filter((_, i) => i % 3 === 0);

      await enUnPedido(async () => {
        for (const c of [...CARPETAS, "no-existe"]) {
          expect(await archivosAnotadosDe(c)).toEqual(antes.anotadas(c));
          expect(await aprobadasQueSeFueron(c, presentes)).toBe(antes.seFueron(c, presentes));
          const traidas = (await piezasDeLaCarpeta(c)).map((a) => a.id);
          expect(traidas.sort()).toEqual([...new Set(antes.mudadas(c))].sort());
        }
      });
    });
  }

  it("una ficha de otra carpeta se adopta igual: la primera de la colección, y nunca una cerrada", async () => {
    const ficha = (carpetaId: string, estado: string, archivos: unknown[]) => ({
      carpetaId,
      estado,
      ronda: 1,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      archivos,
      historia: [{ id: "h", que: "entregada", quien: "Nari", cuando: "2026-01-01T00:00:00Z" }],
    });
    // El archivo `nueva/f1` ya está en la carpeta nueva (ver el doble de Drive).
    piezas()["vieja::cerrada.pdf"] = ficha("vieja", "final", ["nueva/f1"]);
    piezas()["otra::primera.pdf"] = ficha("otra", "en_revision", ["nueva/f1", 7]);
    piezas()["vieja::segunda.pdf"] = ficha("vieja", "entregada", ["nueva/f1"]);
    // Un estado que no existe se lee `en_curso`: también se adopta, como antes.
    piezas()["lejos::rara.pdf"] = ficha("lejos", "inventado", ["nueva/f2"]);

    const estados = await enUnPedido(() =>
      estadosDe("nueva", [
        { id: "nueva::logo.pdf", archivos: ["nueva/f1"] },
        { id: "nueva::otro.pdf", archivos: ["nueva/f2"] },
      ])
    );

    expect(estados["nueva::logo.pdf"].estado, "Se adoptó otra que la primera").toBe("en_revision");
    expect(piezas()["otra::primera.pdf"]).toBeUndefined();
    expect(piezas()["vieja::cerrada.pdf"], "Lo aprobado no se muda nunca").toBeDefined();
    expect(piezas()["vieja::segunda.pdf"]).toBeDefined();
    expect(piezas()["lejos::rara.pdf"]).toBeUndefined();
    expect(piezas()["nueva::otro.pdf"]).toMatchObject({ carpetaId: "nueva" });
  });
});

describe("una escritura en el medio del pedido", () => {
  const trabada = (carpetaId: string) => ({
    carpetaId,
    estado: "extra_pedida",
    ronda: 2,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    archivos: ["a"],
    historia: [],
  });

  it("deja al índice al día: lo que se acaba de guardar ya cuenta", async () => {
    piezas()["c::vieja.pdf"] = { ...trabada("c"), estado: "entregada" };

    await enUnPedido(async () => {
      expect(await aprobadasQueSeFueron("c", [])).toBe(0);
      expect(Object.keys(await archivosAnotadosDe("c"))).toEqual(["c::vieja.pdf"]);

      await cambiarPieza<never>("c", "c::vieja.pdf", (p) => ({ commit: { ...p, estado: "final" } }));
      await cambiarPieza<never>("c", "c::nueva.pdf", (p) => ({ commit: { ...p, archivos: ["b"] } }));

      expect(await aprobadasQueSeFueron("c", []), "El índice quedó en la foto vieja").toBe(1);
      expect(Object.keys(await archivosAnotadosDe("c")).sort()).toEqual([
        "c::nueva.pdf",
        "c::vieja.pdf",
      ]);
    });
  });

  it("y lo que ya contestó `estadosDe` se vuelve a calcular", async () => {
    piezas()["c::logo.pdf"] = { ...trabada("c"), estado: "entregada", archivos: ["c/f1"] };
    const pedir = () => estadosDe("c", [{ id: "c::logo.pdf", archivos: ["c/f1"] }]);

    await enUnPedido(async () => {
      expect((await pedir())["c::logo.pdf"].estado).toBe("entregada");
      await cambiarPieza<never>("c", "c::logo.pdf", (p) => ({ commit: { ...p, estado: "final" } }));
      expect((await pedir())["c::logo.pdf"].estado).toBe("final");
    });
  });
});

describe("`estadosDe` una vez por pedido", () => {
  it("la misma carpeta con las mismas piezas no vuelve a preguntarle a Drive", async () => {
    // Una ficha de otra carpeta que nombra un archivo de esta: hay que
    // preguntarle a Drive si se mudó. Sigue en la vieja, así que no se adopta.
    piezas()["vieja::logo.pdf"] = {
      carpetaId: "vieja",
      estado: "entregada",
      ronda: 0,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      archivos: ["vieja/f1"],
      historia: [],
    };
    const pedir = () => estadosDe("nueva", [{ id: "nueva::logo.pdf", archivos: ["vieja/f1"] }]);

    await enUnPedido(async () => {
      const [a, b] = await Promise.all([pedir(), pedir()]);
      const c = await pedir();
      expect(a).toEqual(c);
      expect(a, "Cada quien recibe su copia").not.toBe(b);
    });
    expect(metadatosArchivo).toHaveBeenCalledTimes(1);
  });
});

describe("destrabarLasQueYaPueden", () => {
  const ficha = (estado: string) => ({
    carpetaId: "c",
    estado,
    ronda: 2,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    archivos: ["f"],
    historia: [],
  });

  it("destraba solo las que con estas vueltas ya pueden seguir", async () => {
    piezas()["c::a.pdf"] = ficha("extra_pedida");
    piezas()["c::b.pdf"] = ficha("entregada");
    const leidos = await estadosDe("c", [
      { id: "c::a.pdf", archivos: ["f"] },
      { id: "c::b.pdf", archivos: ["f"] },
    ]);

    const quedaron = await destrabarLasQueYaPueden("c", leidos, 3, "La aplicación");

    expect(quedaron["c::a.pdf"].estado).toBe("en_revision");
    expect(quedaron["c::b.pdf"]).toBe(leidos["c::b.pdf"]);
    expect(piezas()["c::a.pdf"]).toMatchObject({ estado: "en_revision" });
  });

  // El portal lo llama en cada visita: lo normal es que no haya nada que
  // destrabar, y entonces no puede ir a la base.
  it("sin nada que destrabar no escribe nada", async () => {
    piezas()["c::a.pdf"] = ficha("extra_pedida");
    const leidos = await estadosDe("c", [{ id: "c::a.pdf", archivos: ["f"] }]);
    const antesDeLlamar = JSON.stringify(piezas());

    const quedaron = await destrabarLasQueYaPueden("c", leidos, 2, "La aplicación");

    expect(quedaron).toBe(leidos);
    expect(JSON.stringify(piezas())).toBe(antesDeLlamar);
  });
});
