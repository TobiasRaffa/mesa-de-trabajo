// Lo que `google.ts` le pide a Drive y lo que se acuerda de la respuesta.
//
// Drive se reemplaza por un `fetch` de mentira que contesta según la
// dirección: lo que se prueba es qué se pide, qué se recuerda y qué se olvida,
// no la conexión con Google.

import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La llave es de verdad porque el token se firma de verdad; lo que no existe es
// Google del otro lado.
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const LLAVE = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

vi.mock("@/lib/entorno", () => ({
  credencialesDeGoogle: () => ({ email: "robot@prueba.iam", llave: LLAVE }),
}));

import {
  comentariosDeArchivo,
  leerComentarios,
  subcarpetasDe,
  metadatosArchivo,
  moverArchivo,
  olvidarDrive,
  esQueNoEsta,
} from "@/lib/google";

type Contestar = (url: string, init?: RequestInit) => Promise<Response> | Response;

const json = (cuerpo: unknown, status = 200, encabezados: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json", ...encabezados },
  });

/** Un fallo que `aDrive` reintenta, pidiendo volver ya: la prueba no espera. */
const frenado = (status: number, cuerpo: unknown = { error: { message: "frená" } }) =>
  json(cuerpo, status, { "Retry-After": "0" });

/** Los pedidos a Drive que se hicieron, sin contar los del token. */
let pedidos: Array<{ url: string; metodo: string }> = [];

function conDrive(contestar: Contestar) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: string | URL, init?: RequestInit) => {
      const url = String(entrada);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return json({ access_token: "token-de-prueba" });
      }
      pedidos.push({ url, metodo: init?.method ?? "GET" });
      return contestar(url, init);
    })
  );
}

const aDrive = (parte: string) => pedidos.filter((p) => p.url.includes(parte));

beforeEach(() => {
  pedidos = [];
  olvidarDrive();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lo que está en la papelera de Drive", () => {
  it("se pide si está en la papelera, y se devuelve", async () => {
    // `files.get` contesta 200 por un archivo en la papelera, y con sus
    // carpetas madre intactas: si no se pregunta, no hay forma de saberlo.
    conDrive(() =>
      json({ id: "f1", name: "boceto.pdf", mimeType: "application/pdf", parents: ["t"], trashed: true })
    );

    const datos = await metadatosArchivo("f1");

    expect(decodeURIComponent(aDrive("/files/f1")[0].url)).toContain("trashed");
    expect(datos.trashed).toBe(true);
  });
});

describe("lo que la aplicación cambia en Drive se ve enseguida", () => {
  // Un listado que sale **mientras** el PATCH está en viaje trae el estado
  // viejo, y la memoria lo guardaba medio minuto: la aplicación contradecía lo
  // que acababa de hacer.
  function conPatchColgado() {
    let soltar!: () => void;
    const suelto = new Promise<void>((r) => (soltar = r));
    let movido = false;

    conDrive(async (url, init) => {
      if (init?.method === "PATCH") {
        await suelto;
        movido = true;
        return json({ id: "f1", name: "nuevo.pdf", parents: ["B"] });
      }
      if (url.includes("/files?q=")) {
        // Una carpeta: `subcarpetasDe` sale del mismo listado que los
        // archivos y se queda solo con las carpetas.
        return json({
          files: movido
            ? []
            : [{ id: "f1", name: "viejo", mimeType: "application/vnd.google-apps.folder" }],
        });
      }
      return json({});
    });

    return { soltar };
  }

  it("mover: lo leído durante el PATCH no queda recordado", async () => {
    const { soltar } = conPatchColgado();

    const moviendo = moverArchivo("f1", "A", "B");
    // Alguien más mira la carpeta mientras tanto: todavía está ahí.
    expect((await subcarpetasDe("A")).map((a) => a.id)).toEqual(["f1"]);

    soltar();
    await moviendo;

    expect((await subcarpetasDe("A")).map((a) => a.id)).toEqual([]);
  });

});

describe("los comentarios de un archivo", () => {
  const crudo = (id: string) => ({ id, content: `texto ${id}`, author: { displayName: "Marina" } });

  it("un fallo de Drive no queda recordado como «no hay comentarios»", async () => {
    let primera = true;
    conDrive(() => {
      if (primera) {
        primera = false;
        // Uno que no se reintenta: lo que se prueba es la memoria.
        return json({ error: { message: "pedido inválido" } }, 400);
      }
      return json({ comments: [crudo("c1")] });
    });

    // El fallo se dice como fallo: no es una lista vacía.
    expect(await comentariosDeArchivo("f1")).toBeNull();
    // Y la vez siguiente se vuelve a preguntar.
    expect((await comentariosDeArchivo("f1"))?.map((c) => c.id)).toEqual(["c1"]);
  });

  it("lo que se leyó bien sí se recuerda", async () => {
    conDrive(() => json({ comments: [crudo("c1")] }));

    await comentariosDeArchivo("f1");
    await comentariosDeArchivo("f1");

    expect(aDrive("/comments")).toHaveLength(1);
  });

  it("se leen todas las páginas, no solo las primeras cien", async () => {
    // Cien es el máximo que Drive da por página. Un PDF largo, muy comentado,
    // perdía en silencio todo lo que pasara de ahí.
    conDrive((url) => {
      if (url.includes("pageToken=p2")) return json({ comments: [crudo("c101")] });
      return json({
        comments: Array.from({ length: 100 }, (_, i) => crudo(`c${i + 1}`)),
        nextPageToken: "p2",
      });
    });

    const r = await leerComentarios("f1");

    expect(r.ok && r.comentarios).toHaveLength(101);
    expect(decodeURIComponent(aDrive("/comments")[0].url)).toContain("nextPageToken");
  });

  it("si una página falla, falla todo", async () => {
    // Media lista presentada como la lista entera es la misma mentira que
    // cortar en cien.
    conDrive((url) => {
      if (url.includes("pageToken=p2")) return frenado(503);
      return json({ comments: [crudo("c1")], nextPageToken: "p2" });
    });

    expect((await leerComentarios("f1")).ok).toBe(false);
  });
});

describe("cuando Google frena", () => {
  const limite = (reason: string) => ({
    error: { code: 403, message: "límite", errors: [{ domain: "usageLimits", reason }] },
  });

  it("un 429 se reintenta, y la segunda vez contesta", async () => {
    let veces = 0;
    conDrive(() => (++veces === 1 ? frenado(429) : json({ comments: [] })));

    expect(await comentariosDeArchivo("f1")).toEqual([]);
    expect(veces).toBe(2);
  });

  it("un 403 por límite se reintenta; uno de permiso, no", async () => {
    let veces = 0;
    conDrive(() =>
      ++veces === 1 ? frenado(403, limite("userRateLimitExceeded")) : json({ comments: [] })
    );
    expect(await comentariosDeArchivo("f1")).toEqual([]);
    expect(veces).toBe(2);

    veces = 0;
    conDrive(() => {
      veces++;
      return json({ error: { code: 403, message: "sin permiso", errors: [{ reason: "forbidden" }] } }, 403);
    });
    expect(await comentariosDeArchivo("f2")).toBeNull();
    expect(veces).toBe(1);
  });

  it("se rinde a los dos reintentos", async () => {
    let veces = 0;
    conDrive(() => {
      veces++;
      return frenado(500);
    });
    expect(await comentariosDeArchivo("f1")).toBeNull();
    expect(veces).toBe(3);
  });

  // Tomado por «no está», escondía la pieza de su carpeta como si la hubieran
  // borrado, justo cuando hay más carga.
  it("un 403 por límite no es «el archivo no existe»", async () => {
    conDrive(() => frenado(403, limite("rateLimitExceeded")));
    const error = await metadatosArchivo("f1").catch((e) => e);
    expect(esQueNoEsta(error)).toBe(false);

    olvidarDrive();
    conDrive(() => json({ error: { code: 404, message: "no está" } }, 404));
    expect(esQueNoEsta(await metadatosArchivo("f2").catch((e) => e))).toBe(true);
  });

  it("no hay más de doce pedidos en el aire a la vez", async () => {
    let enVuelo = 0;
    let maximo = 0;
    conDrive(async (url) => {
      enVuelo++;
      maximo = Math.max(maximo, enVuelo);
      await new Promise((r) => setTimeout(r, 5));
      enVuelo--;
      return json({ id: url, name: "x", mimeType: "image/png" });
    });

    await Promise.all(Array.from({ length: 40 }, (_, i) => metadatosArchivo(`f${i}`)));

    expect(aDrive("/files/")).toHaveLength(40);
    expect(maximo).toBe(12);
  });
});

describe("lo que se usa para autorizar se recuerda poco", () => {
  // Las carpetas madre de un archivo deciden si un cliente puede bajarlo, y
  // mover algo afuera, en Drive, no avisa. Con dos minutos, lo movido de un
  // cliente a otro se le seguía sirviendo al de antes ese tanto.
  afterEach(() => vi.useRealTimers());

  it("los datos de un archivo, medio minuto; los listados, dos", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    conDrive((url) =>
      url.includes("/files?")
        ? json({ files: [] })
        : json({ id: "f1", name: "f1", mimeType: "image/png", parents: ["A"] })
    );

    await metadatosArchivo("f1");
    await subcarpetasDe("A");
    vi.setSystemTime(Date.now() + 20_000);
    await metadatosArchivo("f1");
    expect(aDrive("/files/f1")).toHaveLength(1);

    vi.setSystemTime(Date.now() + 15_000);
    await metadatosArchivo("f1");
    await subcarpetasDe("A");
    expect(aDrive("/files/f1"), "Lo que autoriza quedó recordado de más").toHaveLength(2);
    expect(aDrive("/files?")).toHaveLength(1);
  });
});
