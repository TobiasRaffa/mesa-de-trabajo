// Qué almacén se elige, y cuándo la aplicación se niega a arrancar.
//
// Lo que se prueba es el freno que antes miraba `NETLIFY`: esa variable solo
// existe mientras se compila, así que en ejecución no frenaba nada. Ahora
// actúa con `SITE_ID` (Netlify en ejecución) y con `NODE_ENV=production` en
// cualquier lado.

import { afterEach, describe, expect, it, vi } from "vitest";
import { elegirAlmacen } from "@/lib/almacen/eleccion";

function entorno(variables: Record<string, string | undefined>) {
  const todas = {
    NODE_ENV: "development",
    NETLIFY: undefined,
    SITE_ID: undefined,
    ALMACEN: undefined,
    SUPABASE_URL: undefined,
    SUPABASE_SERVICE_KEY: undefined,
    ...variables,
  };
  for (const [nombre, valor] of Object.entries(todas)) vi.stubEnv(nombre, valor ?? "");
}

const CON_SUPABASE = { SUPABASE_URL: "https://base.test", SUPABASE_SERVICE_KEY: "llave" };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("en la máquina, mientras se programa", () => {
  it("sin Supabase, archivos, como siempre", () => {
    entorno({});
    expect(elegirAlmacen()).toBe("archivos");
  });

  it("con Supabase, Supabase", () => {
    entorno(CON_SUPABASE);
    expect(elegirAlmacen()).toBe("Supabase");
  });
});

describe("en modo producción (next start)", () => {
  it("sin Supabase y sin pedirlo, no arranca, y dice qué hacer", () => {
    // **Un `next start` sin las variables abría con una carpeta `datos/`
    // vacía** en vez de la base de verdad, y lo que se cargara se perdía.
    entorno({ NODE_ENV: "production" });
    expect(() => elegirAlmacen()).toThrow(/ALMACEN=archivos/);
    expect(() => elegirAlmacen()).toThrow(/\.env\.production\.local/);
  });

  it("con ALMACEN=archivos, archivos: es una decisión, no un olvido", () => {
    entorno({ NODE_ENV: "production", ALMACEN: "archivos" });
    expect(elegirAlmacen()).toBe("archivos");
  });

  it("con Supabase, Supabase", () => {
    entorno({ NODE_ENV: "production", ...CON_SUPABASE });
    expect(elegirAlmacen()).toBe("Supabase");
  });

  it("ALMACEN=supabase sin las variables no arranca", () => {
    entorno({ NODE_ENV: "production", ALMACEN: "supabase" });
    expect(() => elegirAlmacen()).toThrow(/ALMACEN=supabase/);
  });

  it("un ALMACEN que no se entiende no arranca", () => {
    entorno({ ALMACEN: "disco" });
    expect(() => elegirAlmacen()).toThrow(/no es un valor/);
  });
});

describe("en Netlify", () => {
  it("en ejecución (SITE_ID, sin NETLIFY) y sin Supabase, no arranca", () => {
    // Es el caso que el freno de antes dejaba pasar.
    entorno({ NODE_ENV: "production", SITE_ID: "sitio" });
    expect(() => elegirAlmacen()).toThrow(/solo lectura/);
  });

  it("ni con ALMACEN=archivos", () => {
    entorno({ NODE_ENV: "production", SITE_ID: "sitio", ALMACEN: "archivos", ...CON_SUPABASE });
    expect(() => elegirAlmacen()).toThrow(/ALMACEN=archivos/);
  });

  it("al compilar (NETLIFY) y sin Supabase, tampoco", () => {
    entorno({ NODE_ENV: "production", NETLIFY: "true" });
    expect(() => elegirAlmacen()).toThrow(/Netlify/);
  });

  it("con Supabase, Supabase", () => {
    entorno({ NODE_ENV: "production", SITE_ID: "sitio", ...CON_SUPABASE });
    expect(elegirAlmacen()).toBe("Supabase");
  });
});
