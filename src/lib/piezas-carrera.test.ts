// Lo que `estadosDe` deduce de Drive no pisa una decisión tomada en el medio.
//
// `estadosDe` lee la foto de todas las piezas al empezar el pedido y, si en
// Drive apareció una vuelta nueva, guarda la pieza con su lista de archivos al
// día. Escribía la pieza **entera** desde esa foto: si entre la lectura y la
// escritura el cliente aprobaba, la aprobación desaparecía sin error. Acá se
// mete una aprobación justo después de la lectura y se comprueba que gana.

import { beforeEach, describe, expect, it, vi } from "vitest";

/** Lo que pasa «en el medio»: corre después de que `estadosDe` leyó la foto. */
let enElMedio: (() => void) | null = null;

vi.mock("@/lib/almacen", async () => {
  const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
  return {
    ...memoriaDePruebas,
    coleccion: (nombre: string, valido: (v: unknown) => boolean) => {
      const c = memoriaDePruebas.coleccion(nombre, valido as never);
      if (nombre !== "piezas") return c;
      return {
        ...c,
        // La foto es una copia: lo que cambie después en el almacén no la toca,
        // igual que una lectura de verdad que ya volvió de la base.
        async todo() {
          const foto = structuredClone(await c.todo());
          enElMedio?.();
          enElMedio = null;
          return foto;
        },
      };
    },
  };
});

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { estadosDe } = await import("@/lib/piezas");

const CARPETA = "carpeta";
const PIEZA = `${CARPETA}::stickers.jpg`;

beforeEach(() => {
  memoriaDePruebas.vaciar();
  enElMedio = null;
  memoriaDePruebas.ver("piezas")[PIEZA] = {
    carpetaId: CARPETA,
    estado: "en_revision",
    ronda: 0,
    rondasExtra: 0,
    cambios: [],
    enviada: false,
    mudada: false,
    entregadaEl: "2026-10-01T12:00:00.000Z",
    versionEntregada: 1,
    archivos: ["v1"],
    historia: [],
  };
});

describe("estadosDe y una decisión que llega en el medio", () => {
  it("la aprobación del cliente no se pierde cuando aparece una vuelta nueva", async () => {
    enElMedio = () => {
      const guardada = memoriaDePruebas.ver("piezas")[PIEZA] as Record<string, unknown>;
      memoriaDePruebas.ver("piezas")[PIEZA] = { ...guardada, estado: "final" };
    };

    // En Drive apareció la V2: la lista de archivos de la pieza cambió.
    const estados = await estadosDe(CARPETA, [{ id: PIEZA, archivos: ["v1", "v2"], version: 2 }]);

    const guardada = memoriaDePruebas.ver("piezas")[PIEZA] as { estado: string };
    expect(guardada.estado, "La aprobación desapareció: se escribió desde la foto vieja.").toBe(
      "final"
    );
    // Y la pantalla muestra lo que de verdad quedó, no lo deducido de la foto.
    expect(estados[PIEZA].estado).toBe("final");
  });

  it("sin nadie en el medio, la vuelta nueva se anota igual que antes", async () => {
    await estadosDe(CARPETA, [{ id: PIEZA, archivos: ["v1", "v2"], version: 2 }]);

    const guardada = memoriaDePruebas.ver("piezas")[PIEZA] as { archivos: string[]; estado: string };
    expect(guardada.archivos).toEqual(["v1", "v2"]);
    expect(guardada.estado).toBe("en_revision");
  });
});
