// Con qué dominio sale el link del cliente, y si una galleta va con `secure`.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hostDelPortal, linkDelPortal, pedidoPorHttps } from "@/lib/direcciones";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("el link del portal", () => {
  it("sin NEXT_PUBLIC_PORTAL_URL, con el dominio desde donde se mira, como siempre", () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "");
    expect(linkDelPortal("/t/abc", "http://192.168.0.10:3000")).toBe(
      "http://192.168.0.10:3000/t/abc"
    );
    expect(hostDelPortal()).toBeNull();
  });

  it("con el portal configurado, con su dominio aunque se mire desde gestión", () => {
    // **Era el error**: con el portal en otro sitio, `location.origin` es el
    // de gestión, y el cliente recibía un link a un sitio que no es el suyo.
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "https://portal.mesa.test/");
    expect(linkDelPortal("/t/abc", "https://gestion.mesa.test")).toBe(
      "https://portal.mesa.test/t/abc"
    );
    expect(linkDelPortal("/t/abc")).toBe("https://portal.mesa.test/t/abc");
    expect(hostDelPortal()).toBe("portal.mesa.test");
  });

  it("sin ningún origen (dibujando en el servidor) queda el camino", () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "");
    expect(linkDelPortal("/t/abc")).toBe("/t/abc");
  });

  it("una dirección mal escrita no rompe nada: se sigue como si no estuviera", () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "portal sin protocolo");
    expect(linkDelPortal("/t/abc", "http://localhost:3000")).toBe("http://localhost:3000/t/abc");
  });
});

const cabeceras = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });

describe("si el pedido llegó por https", () => {
  it("por http (el teléfono en la red de casa) no", () => {
    // Con `secure`, el navegador tiraba la galleta y nadie podía entrar.
    expect(pedidoPorHttps(cabeceras({ "x-forwarded-proto": "http" }))).toBe(false);
    expect(pedidoPorHttps(cabeceras({ origin: "http://192.168.0.10:3000" }))).toBe(false);
    expect(pedidoPorHttps(cabeceras({}))).toBe(false);
  });

  it("por https sí, lo diga el proxy o el Origin", () => {
    expect(pedidoPorHttps(cabeceras({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(pedidoPorHttps(cabeceras({ "x-forwarded-proto": "https,http" }))).toBe(true);
    expect(pedidoPorHttps(cabeceras({ origin: "https://mesa.test" }))).toBe(true);
  });
});

describe("ninguna galleta decide `secure` por NODE_ENV", () => {
  it("todas miran cómo llegó el pedido", () => {
    // Un guardián de texto: el día que alguien agregue una galleta copiando
    // el patrón viejo, el teléfono en la red de casa deja de poder entrar.
    const raiz = path.join(import.meta.dirname, "..");
    const archivos: string[] = [];
    const recorrer = (dir: string) => {
      for (const nombre of readdirSync(dir)) {
        const ruta = path.join(dir, nombre);
        if (statSync(ruta).isDirectory()) recorrer(ruta);
        else if (/\.tsx?$/.test(nombre) && !/\.test\.tsx?$/.test(nombre)) archivos.push(ruta);
      }
    };
    recorrer(raiz);
    const conElPatronViejo = archivos
      .filter((f) => /secure:\s*process\.env\.NODE_ENV/.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(raiz, f));
    expect(conElPatronViejo).toEqual([]);
  });
});
