// Lo que el entorno exige en producción: dónde corre y el largo del secreto.

import { afterEach, describe, expect, it, vi } from "vitest";
import { enNetlify, estadoDelSecreto, revisarLoQueInternetExige } from "@/lib/entorno";

const LARGO = "x".repeat(32);

afterEach(() => {
  vi.unstubAllEnvs();
});

function entorno(variables: Record<string, string | undefined>) {
  const todas = {
    NODE_ENV: "development",
    NETLIFY: undefined,
    SITE_ID: undefined,
    SOLO_PORTAL: undefined,
    CLAVE_DE_ADMIN: undefined,
    SECRETO_DE_SESION: undefined,
    ...variables,
  };
  for (const [nombre, valor] of Object.entries(todas)) vi.stubEnv(nombre, valor ?? "");
}

describe("si corre en Netlify", () => {
  it("se sabe también en ejecución, donde NETLIFY no existe", () => {
    entorno({ SITE_ID: "sitio" });
    expect(enNetlify()).toBe(true);
    entorno({ NETLIFY: "true" });
    expect(enNetlify()).toBe(true);
    entorno({});
    expect(enNetlify()).toBe(false);
  });

  it("en ejecución exige las variables de internet", () => {
    entorno({ NODE_ENV: "production", SITE_ID: "sitio" });
    expect(() => revisarLoQueInternetExige()).toThrow(/CLAVE_DE_ADMIN/);
  });
});

describe("el secreto de las galletas", () => {
  it("se mide igual en todos lados", () => {
    entorno({});
    expect(estadoDelSecreto()).toBe("falta");
    entorno({ SECRETO_DE_SESION: "corto" });
    expect(estadoDelSecreto()).toBe("corto");
    entorno({ SECRETO_DE_SESION: `  ${LARGO}  ` });
    expect(estadoDelSecreto()).toBe("bien");
  });

  it("corto, en producción, no arranca: tampoco en la PC", () => {
    // Antes se ignoraba en silencio y se firmaba con el guardado.
    entorno({ NODE_ENV: "production", SECRETO_DE_SESION: "corto" });
    expect(() => revisarLoQueInternetExige()).toThrow(/32 caracteres/);
  });

  it("en la PC, en producción, puede faltar: se usa el guardado", () => {
    entorno({ NODE_ENV: "production" });
    expect(() => revisarLoQueInternetExige()).not.toThrow();
  });

  it("corto, mientras se programa, no frena", () => {
    entorno({ SECRETO_DE_SESION: "corto" });
    expect(() => revisarLoQueInternetExige()).not.toThrow();
  });

  it("en Netlify tiene que estar y ser largo", () => {
    entorno({ NODE_ENV: "production", SITE_ID: "sitio", CLAVE_DE_ADMIN: LARGO });
    expect(() => revisarLoQueInternetExige()).toThrow(/SECRETO_DE_SESION/);
    entorno({
      NODE_ENV: "production",
      SITE_ID: "sitio",
      CLAVE_DE_ADMIN: LARGO,
      SECRETO_DE_SESION: LARGO,
    });
    expect(() => revisarLoQueInternetExige()).not.toThrow();
  });
});
