// El sondeo del chat lee el hilo una vez por pedido, no dos.
//
// Cada vuelta del reloj pregunta los mensajes y «¿hay algo anterior?», y las
// dos cosas viven en el mismo documento: eran dos lecturas por vuelta, por
// cada chat abierto. Lo que se prueba es que adentro de un pedido sea una, y
// que escribir no deje al pedido mirando el hilo de antes.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { lecturas } = vi.hoisted(() => ({ lecturas: { uno: 0 } }));

vi.mock("@/lib/almacen", async () => {
  const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
  return {
    ...memoriaDePruebas,
    documento: memoriaDePruebas.documento.bind(memoriaDePruebas),
    coleccion: (nombre: string, valido: (v: unknown) => boolean) => {
      const c = memoriaDePruebas.coleccion(nombre, valido as never);
      return {
        ...c,
        uno: (id: string) => {
          if (nombre === "conversaciones") lecturas.uno += 1;
          return c.uno(id);
        },
      };
    },
  };
});

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { enUnPedido } = await import("@/lib/porPedido");
const { agregarMensaje, hayAnteriores, leerConversacion } = await import("@/lib/conversaciones");

beforeEach(() => {
  memoriaDePruebas.vaciar();
  lecturas.uno = 0;
  memoriaDePruebas.ver("conversaciones").cli = { mensajes: [], tieneAnteriores: false };
});

describe("el hilo, una vez por pedido", () => {
  it("los mensajes y «¿hay anteriores?» salen de una sola lectura", async () => {
    await enUnPedido(() => Promise.all([leerConversacion("cli"), hayAnteriores("cli")]));
    expect(lecturas.uno).toBe(1);
  });

  it("lo que se escribe en el mismo pedido se ve al releer", async () => {
    const mensajes = await enUnPedido(async () => {
      await leerConversacion("cli");
      await agregarMensaje("cli", "cliente", "Marina", "hola");
      return leerConversacion("cli");
    });
    expect(mensajes.map((m) => m.texto)).toEqual(["hola"]);
  });

  it("fuera de un pedido no se recuerda nada, como antes", async () => {
    await leerConversacion("cli");
    await hayAnteriores("cli");
    expect(lecturas.uno).toBe(2);
  });
});
