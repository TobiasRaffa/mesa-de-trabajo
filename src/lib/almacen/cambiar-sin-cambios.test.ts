// `cambiar` que devuelve lo mismo que recibió no escribe, y sobre todo no
// borra.
//
// Lo que no valida le llega a `como` como `undefined`. Un `como` que quiere no
// tocar nada contesta `undefined` —es lo que recibió—, y los tres almacenes lo
// tomaban como «borralo»: una fila que existía desaparecía por haber
// preguntado. Pasaba con `cambiarPieza` cuando abortaba sobre una pieza que
// esta versión no sabe leer.

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// El de archivos escribe en `datos/` al lado de donde corre: se lo muda a una
// carpeta temporal para no tocar los datos de verdad.
const original = process.cwd();
const temporal = await mkdtemp(path.join(tmpdir(), "mesa-cambiar-"));
process.chdir(temporal);

const { enArchivos } = await import("@/lib/almacen/enArchivos");
const { enSupabase } = await import("@/lib/almacen/enSupabase");
const { almacenEnMemoria } = await import("@/lib/almacen/enMemoria");

type Cosa = { valor: number };
const esCosa = (v: unknown): v is Cosa => Boolean(v) && typeof (v as Cosa).valor === "number";

/** Lo que quiere decir «no toco nada»: devolver lo que llegó. */
const dejarComoEsta = (actual: Cosa | undefined) => actual;

// Un PostgREST de mentira con una sola fila, que no valida.
let pedidos: string[] = [];
const fetchFalso = vi.fn(async (_entrada: string | URL, opciones?: RequestInit) => {
  const metodo = opciones?.method ?? "GET";
  pedidos.push(metodo);
  // `return=representation`: la fila tocada vuelve en la respuesta.
  if (metodo !== "GET") return new Response('[{"id":"x"}]', { status: 200 });
  return new Response(JSON.stringify([{ datos: { otraCosa: true }, version: 3 }]), {
    status: 200,
  });
});
const antes = { url: process.env.SUPABASE_URL, llave: process.env.SUPABASE_SERVICE_KEY };

beforeEach(() => {
  process.env.SUPABASE_URL = "https://falso.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "llave-de-prueba";
  vi.stubGlobal("fetch", fetchFalso);
  pedidos = [];
});

afterAll(async () => {
  vi.unstubAllGlobals();
  process.env.SUPABASE_URL = antes.url;
  process.env.SUPABASE_SERVICE_KEY = antes.llave;
  process.chdir(original);
  await rm(temporal, { recursive: true, force: true });
});

describe("una fila que no valida y un `como` que no toca nada", () => {
  it("en archivos, la fila sigue en el disco", async () => {
    await mkdir(path.join(temporal, "datos"), { recursive: true });
    const archivo = path.join(temporal, "datos", "rara.json");
    await writeFile(archivo, JSON.stringify({ x: { otraCosa: true } }), "utf8");

    await enArchivos.coleccion("rara", esCosa).cambiar("x", dejarComoEsta);

    expect(JSON.parse(await readFile(archivo, "utf8"))).toEqual({ x: { otraCosa: true } });
  });

  it("en Supabase, no sale ningún DELETE", async () => {
    await enSupabase.coleccion("rara", esCosa).cambiar("x", dejarComoEsta);
    expect(pedidos).toEqual(["GET"]);
  });

  it("en memoria, igual que los de verdad", async () => {
    const memoria = almacenEnMemoria();
    memoria.ver("rara").x = { otraCosa: true };

    await memoria.coleccion("rara", esCosa).cambiar("x", dejarComoEsta);

    expect(memoria.ver("rara").x).toEqual({ otraCosa: true });
  });
});

describe("lo que sí cambia, se sigue escribiendo", () => {
  it("borrar a propósito algo que valida, borra", async () => {
    const memoria = almacenEnMemoria();
    memoria.ver("c").x = { valor: 1 };
    await memoria.coleccion("c", esCosa).cambiar("x", () => undefined);
    expect(memoria.ver("c").x).toBeUndefined();
  });

  it("cambiar en el lugar y devolver el mismo objeto cuenta como cambio", async () => {
    const memoria = almacenEnMemoria();
    memoria.ver("c").x = { valor: 1 };
    await memoria.coleccion("c", esCosa).cambiar("x", (actual) => {
      actual!.valor = 2;
      return actual;
    });
    expect(memoria.ver("c").x).toEqual({ valor: 2 });
  });

  it("en Supabase, un valor nuevo sale como PATCH", async () => {
    await enSupabase.coleccion("rara", esCosa).cambiar("x", () => ({ valor: 1 }));
    expect(pedidos).toEqual(["GET", "PATCH"]);
  });
});
