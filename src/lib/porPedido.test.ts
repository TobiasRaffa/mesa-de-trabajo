// Lo que se recuerda durante un pedido: que se recuerde, que no pase al
// siguiente, y que lo que se escribe no quede tapado por lo recordado.
//
// La tercera es la que importa. Recordar es una optimización, y una
// optimización que contesta distinto que la base es un error con otro nombre:
// una acción que guarda y después vuelve a leer tiene que ver lo que guardó.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coleccion } from "@/lib/almacen/contrato";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
vi.mock("next/headers", () => ({ cookies: async () => new Map() }));

process.env.CLAVE_DE_ADMIN = "la-llave-del-equipo-para-las-pruebas";

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { enUnPedido, porPedido, recordadaPorPedido } = await import("@/lib/porPedido");

beforeEach(() => {
  memoriaDePruebas.vaciar();
});

describe("porPedido", () => {
  it("afuera de un pedido no recuerda nada, como antes", () => {
    let veces = 0;
    porPedido("x", () => ++veces);
    porPedido("x", () => ++veces);
    expect(veces).toBe(2);
  });

  it("adentro de un pedido calcula una sola vez", async () => {
    let veces = 0;
    await enUnPedido(async () => {
      const a = porPedido("x", async () => ++veces);
      const b = porPedido("x", async () => ++veces);
      // La misma promesa: dos lecturas a la vez se cuelgan del mismo viaje.
      expect(a).toBe(b);
      expect(await a).toBe(1);
    });
    expect(veces).toBe(1);
  });

  it("no pasa de un pedido al siguiente", async () => {
    let veces = 0;
    await enUnPedido(async () => porPedido("x", () => ++veces));
    await enUnPedido(async () => porPedido("x", () => ++veces));
    expect(veces).toBe(2);
  });

  it("dos pedidos a la vez no se mezclan", async () => {
    const [a, b] = await Promise.all([
      enUnPedido(async () => {
        porPedido("quien", () => "a");
        await new Promise((r) => setTimeout(r, 5));
        return porPedido("quien", () => "otro");
      }),
      enUnPedido(async () => {
        porPedido("quien", () => "b");
        await new Promise((r) => setTimeout(r, 1));
        return porPedido("quien", () => "otro");
      }),
    ]);
    expect([a, b]).toEqual(["a", "b"]);
  });

  it("un pedido adentro de otro es el mismo pedido", async () => {
    let veces = 0;
    await enUnPedido(async () => {
      porPedido("x", () => ++veces);
      await enUnPedido(async () => porPedido("x", () => ++veces));
    });
    expect(veces).toBe(1);
  });

  it("lo que falla no se recuerda", async () => {
    let veces = 0;
    await enUnPedido(async () => {
      await expect(
        porPedido("x", async () => {
          veces += 1;
          throw new Error("se cortó la red");
        })
      ).rejects.toThrow();
      // Se espera a que se suelte la promesa rota antes de volver a pedir.
      await Promise.resolve();
      expect(await porPedido("x", async () => ++veces)).toBe(2);
    });
  });
});

// ---------------------------------------------------------------------------

/** Una colección que cuenta cuántas veces se le pregunta. */
function contada() {
  const datos: Record<string, number> = { a: 1 };
  const veces = { todo: 0, uno: 0 };
  const c: Coleccion<number> = {
    async todo() {
      veces.todo += 1;
      return { ...datos };
    },
    async losQueEmpiezanCon() {
      return {};
    },
    async uno(id) {
      veces.uno += 1;
      return datos[id];
    },
    async guardar(id, v) {
      datos[id] = v;
    },
    async guardarVarios(cambios) {
      for (const [id, v] of Object.entries(cambios)) {
        if (v === undefined) delete datos[id];
        else datos[id] = v;
      }
    },
    async borrar(id) {
      delete datos[id];
    },
    async cambiar(id, como) {
      const nuevo = como(datos[id]);
      if (nuevo === undefined) delete datos[id];
      else datos[id] = nuevo;
      return nuevo;
    },
  };
  return { c: recordadaPorPedido(c, "contada"), datos, veces };
}

describe("una colección recordada por pedido", () => {
  it("se lee entera una sola vez", async () => {
    const { c, veces } = contada();
    await enUnPedido(async () => {
      await Promise.all([c.todo(), c.todo(), c.todo()]);
    });
    expect(veces.todo).toBe(1);
  });

  it.each([
    ["guardar", (c: Coleccion<number>) => c.guardar("b", 2)],
    ["guardarVarios", (c: Coleccion<number>) => c.guardarVarios({ b: 2 })],
    ["cambiar", (c: Coleccion<number>) => c.cambiar("b", () => 2)],
  ])("%s deja ver lo escrito en la lectura siguiente", async (_nombre, escribir) => {
    const { c } = contada();
    await enUnPedido(async () => {
      expect(await c.todo()).toEqual({ a: 1 });
      await escribir(c);
      expect(await c.todo()).toEqual({ a: 1, b: 2 });
      expect(await c.uno("b")).toBe(2);
    });
  });

  it("borrar también", async () => {
    const { c } = contada();
    await enUnPedido(async () => {
      await c.todo();
      await c.borrar("a");
      expect(await c.todo()).toEqual({});
      expect(await c.uno("a")).toBeUndefined();
    });
  });

  it("una escritura que falla también olvida: pudo quedar a medias", async () => {
    const { c, datos, veces } = contada();
    await enUnPedido(async () => {
      await c.todo();
      await expect(
        c.cambiar("a", () => {
          datos.a = 7;
          throw new Error("se cortó en el medio");
        })
      ).rejects.toThrow();
      expect((await c.todo()).a).toBe(7);
    });
    expect(veces.todo).toBe(2);
  });

  it("`uno` contesta con lo ya leído, y si no se leyó va a la base", async () => {
    const { c, veces } = contada();
    await enUnPedido(async () => {
      expect(await c.uno("a")).toBe(1);
      expect(veces.uno).toBe(1);
      await c.todo();
      expect(await c.uno("a")).toBe(1);
      expect(veces.uno).toBe(1);
    });
  });

  it("lo que otro escribió por afuera se ve en el pedido siguiente", async () => {
    const { c, datos } = contada();
    await enUnPedido(async () => {
      await c.todo();
      datos.a = 9;
      // Adentro del mismo pedido vale la foto: es lo que se pidió recordar.
      expect((await c.todo()).a).toBe(1);
    });
    await enUnPedido(async () => {
      expect((await c.todo()).a).toBe(9);
    });
  });
});

// ---------------------------------------------------------------------------

describe("las piezas: el único escritor deja al día lo recordado", () => {
  const CARPETA = "carpeta1";
  const PIEZA = `${CARPETA}::stickers.pdf`;
  const piezas = memoriaDePruebas.ver("piezas");

  it("leer, mover una pieza y volver a leer, en el mismo pedido", async () => {
    const { estadosDe, cambiarPieza, aprobadasQueSeFueron } = await import("@/lib/piezas");

    await enUnPedido(async () => {
      const antes = await estadosDe(CARPETA, [{ id: PIEZA, archivos: ["f1"] }]);
      expect(antes[PIEZA].estado).toBe("en_curso");

      await cambiarPieza(CARPETA, PIEZA, (p) => ({
        commit: { ...p, estado: "final", archivos: ["f1"] },
      }));

      // La lectura siguiente sale de lo recordado y tiene que ver lo guardado:
      // la pieza aprobada que ya no está en la carpeta cuenta como «se fue».
      expect(await aprobadasQueSeFueron(CARPETA, [])).toBe(1);
    });
  });

  it("lo recordado se usa de verdad: una escritura por afuera no se ve en el pedido", async () => {
    const { estadosDe, aprobadasQueSeFueron } = await import("@/lib/piezas");
    piezas[PIEZA] = {
      carpetaId: CARPETA,
      estado: "entregada",
      ronda: 0,
      rondasExtra: 0,
      cambios: [],
      enviada: false,
      mudada: false,
      archivos: ["f1"],
      historia: [],
    };

    await enUnPedido(async () => {
      await estadosDe(CARPETA, [{ id: PIEZA, archivos: ["f1"] }]);
      // Alguien la aprueba por otro lado, sin pasar por este pedido.
      piezas[PIEZA] = { ...(piezas[PIEZA] as object), estado: "final" };
      expect(await aprobadasQueSeFueron(CARPETA, [])).toBe(0);
    });

    // El pedido siguiente lee de nuevo.
    await enUnPedido(async () => {
      expect(await aprobadasQueSeFueron(CARPETA, [])).toBe(1);
    });
  });
});

describe("una lectura adelantada no tapa una mudanza", () => {
  it("la fecha mudada por `estadosDe` se ve aunque se haya pedido antes", async () => {
    // Es lo que hacen el árbol y el calendario: piden las fechas a la vez que
    // `estadosDe` y las vuelven a pedir después. La segunda tiene que traer lo
    // de después de la mudanza, no lo que quedó recordado de la primera.
    const { publicacionesDe, mudarPublicacion } = await import("@/lib/publicaciones");
    memoriaDePruebas.ver("publicaciones")["c::viejo.pdf"] = "2026-09-18";

    await enUnPedido(async () => {
      const adelantada = publicacionesDe(["c::nuevo.jpg"]);
      await mudarPublicacion("c::viejo.pdf", "c::nuevo.jpg");
      expect(await adelantada).toEqual({});
      expect(await publicacionesDe(["c::nuevo.jpg"])).toEqual({ "c::nuevo.jpg": "2026-09-18" });
    });
  });
});

describe("los ajustes: esconder y mirar en el mismo pedido", () => {
  it("lo recién escondido se ve escondido", async () => {
    const { escondidosEntre, mostrarUOcultar } = await import("@/lib/ajustes");

    await enUnPedido(async () => {
      expect((await escondidosEntre(["c1"])).size).toBe(0);
      await mostrarUOcultar("c1", false);
      expect(await escondidosEntre(["c1"])).toEqual(new Set(["c1"]));
    });
  });
});

describe("la sesión: una vez por pedido, y nunca entre pedidos", () => {
  async function conSesion() {
    const { sumarAlEquipo } = await import("@/lib/equipo");
    const { ponerClave } = await import("@/lib/claves");
    const { valorDeSesion } = await import("@/lib/contrasena");
    const persona = await sumarAlEquipo({ correo: "nari@matter.test", rol: "diseno" });
    await ponerClave(persona.id, "una-contrasena-larga");
    return { persona, galleta: valorDeSesion(persona.id)! };
  }

  it("dentro del mismo pedido se contesta una sola vez", async () => {
    const { quienLleva } = await import("@/lib/sesion");
    const { galleta } = await conSesion();

    await enUnPedido(async () => {
      const [a, b] = await Promise.all([quienLleva(galleta), quienLleva(galleta)]);
      // La misma respuesta, no dos iguales: salió de una sola pregunta.
      expect(a).toBe(b);
      expect(a?.persona.correo).toBe("nari@matter.test");
    });
  });

  it("quitarle el acceso vale en el pedido siguiente", async () => {
    const { quienLleva } = await import("@/lib/sesion");
    const { sacarDelEquipo } = await import("@/lib/equipo");
    const { persona, galleta } = await conSesion();

    expect(await enUnPedido(() => quienLleva(galleta))).not.toBeNull();
    await sacarDelEquipo(persona.id);
    expect(await enUnPedido(() => quienLleva(galleta))).toBeNull();
  });
});
