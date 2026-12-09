// «No existe» no es lo mismo que «no pude leer», y la galleta va con `secure`
// solo si el pedido llegó por https.
//
// Antes un corte de Supabase se le mostraba al cliente como «Este link no está
// disponible», sin una línea en el registro; y en modo producción en la PC el
// teléfono, que entra por http, no podía quedarse adentro.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const TOKEN = "TOKENDEPRUEBA123";
const CLIENTE = {
  id: "cli",
  nombre: "Cafe",
  habilitado: true,
  token: TOKEN,
  tag: "cafeotono",
  verEnDrive: false,
  telefono: "",
};
const clientesHabilitados = vi.fn(async () => [CLIENTE]);
vi.mock("@/lib/clientes", () => ({ clientesHabilitados: () => clientesHabilitados() }));
const subcarpetasDe = vi.fn(async (_id: string): Promise<Array<{ id: string; name: string }>> => []);
vi.mock("@/lib/google", () => ({ subcarpetasDe: (id: string) => subcarpetasDe(id) }));
const carpetasConLink = vi.fn(async (): Promise<Record<string, string>> => ({}));
vi.mock("@/lib/ajustes", async (original) => ({
  ...(await original<typeof import("@/lib/ajustes")>()),
  carpetasConLink: () => carpetasConLink(),
  ajustesDe: async () => ({ visible: true }),
}));

let cabeceras: Record<string, string> = {};
const puestas: Array<{ nombre: string; opciones: { secure?: boolean } }> = [];
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => cabeceras[n] ?? null }),
  cookies: async () => ({
    set: (nombre: string, _valor: string, opciones: { secure?: boolean }) =>
      puestas.push({ nombre, opciones }),
    get: () => undefined,
  }),
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { puertaDe, PuertaSinRespuesta } = await import("@/lib/acceso");
const { entrarConTag } = await import("@/portal/acceso");

const entrar = (tag: string) => {
  const f = new FormData();
  f.set("token", TOKEN);
  f.set("tag", tag);
  return entrarConTag(undefined, f);
};

let registro: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  memoriaDePruebas.vaciar();
  cabeceras = {};
  puestas.length = 0;
  clientesHabilitados.mockImplementation(async () => [CLIENTE]);
  subcarpetasDe.mockImplementation(async () => []);
  carpetasConLink.mockImplementation(async () => ({}));
  registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  registro.mockRestore();
  vi.unstubAllEnvs();
});

describe("a dónde lleva un link", () => {
  it("un link que no existe es null, y no se registra nada", async () => {
    expect(await puertaDe("NOEXISTEESTETOKEN")).toBeNull();
    expect(registro).not.toHaveBeenCalled();
  });

  it("si la base no contesta, no dice «no existe»: lanza y queda en el registro", async () => {
    clientesHabilitados.mockRejectedValue(new Error("Supabase devolvió 503"));
    await expect(puertaDe(TOKEN)).rejects.toBeInstanceOf(PuertaSinRespuesta);
    expect(registro.mock.calls.flat().map(String).join(" ")).toContain("503");
    // **Sin el token**: es la mitad de la llave del cliente.
    expect(registro.mock.calls.flat().map(String).join(" ")).not.toContain(TOKEN);
  });

  it("un link de carpeta que no apareció porque Drive falló tampoco es «no existe»", async () => {
    carpetasConLink.mockResolvedValue({ CARPETATOKEN1234: "carpeta-1" });
    subcarpetasDe.mockRejectedValue(new Error("Drive: 500"));
    await expect(puertaDe("CARPETATOKEN1234")).rejects.toBeInstanceOf(PuertaSinRespuesta);
  });

  it("con Drive sano, una carpeta que no cuelga de nadie sí es «no existe»", async () => {
    carpetasConLink.mockResolvedValue({ CARPETATOKEN1234: "carpeta-1" });
    expect(await puertaDe("CARPETATOKEN1234")).toBeNull();
  });
});

describe("poner la clave", () => {
  it("si la base no contesta, no le dice que se equivocó", async () => {
    clientesHabilitados.mockRejectedValue(new Error("Supabase devolvió 503"));
    expect(await entrar("cafeotono")).toEqual({
      ok: false,
      motivo: "No pudimos revisar la clave ahora. Probá en un rato.",
    });
    expect(puestas).toHaveLength(0);
  });

  it("por http (el teléfono en la red de casa) la galleta va sin secure, aunque sea producción", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SITE_ID", "");
    vi.stubEnv("NETLIFY", "");
    cabeceras = { "x-forwarded-proto": "http" };
    expect(await entrar("cafeotono")).toEqual({ ok: true });
    expect(puestas[0].opciones.secure).toBe(false);
  });

  it("por https va con secure", async () => {
    cabeceras = { "x-forwarded-proto": "https" };
    expect(await entrar("cafeotono")).toEqual({ ok: true });
    expect(puestas[0].opciones.secure).toBe(true);
  });

  it("en Netlify va siempre con secure", async () => {
    vi.stubEnv("SITE_ID", "sitio");
    expect(await entrar("cafeotono")).toEqual({ ok: true });
    expect(puestas[0].opciones.secure).toBe(true);
  });
});

describe("el secreto de las galletas", () => {
  it("corto, en producción, no se saltea en silencio: no firma", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SECRETO_DE_SESION", "corto");
    vi.resetModules();
    const { nombreDeGalleta } = await import("@/lib/acceso");
    await expect(nombreDeGalleta(TOKEN)).rejects.toThrow(/32 caracteres/);
  });

  it("largo, firma con ese", async () => {
    vi.stubEnv("SECRETO_DE_SESION", "s".repeat(40));
    vi.resetModules();
    const uno = await (await import("@/lib/acceso")).nombreDeGalleta(TOKEN);
    vi.resetModules();
    const otro = await (await import("@/lib/acceso")).nombreDeGalleta(TOKEN);
    // El mismo secreto en dos arranques da la misma galleta: no salió del guardado.
    expect(uno).toBe(otro);
  });
});
