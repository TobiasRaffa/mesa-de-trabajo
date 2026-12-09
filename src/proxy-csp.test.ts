// Cada pantalla sale con `script-src` y un nonce nuevo.
//
// Lo que se prueba: el portal (`/t/…`) y la gestión responden con una política
// que solo deja correr lo firmado con el nonce de ese pedido; el nonce va
// también en el pedido, que es de donde Next lo lee para firmar sus scripts; y
// las directivas fijas son las mismas que `next.config.ts` le pone al resto.

import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);
// Una sesión que puede ver la lista de clientes, que es lo que es `/gestion`.
vi.mock("@/lib/sesion", () => ({
  quienLleva: async (galleta?: string) => (galleta ? { secciones: ["clientes"] } : null),
}));

const { proxy, politicaDeSeguridad } = await import("@/proxy");
const { GALLETA_DE_GESTION } = await import("@/lib/contrasena");

const pedir = (ruta: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://mesa.test${ruta}`, { headers: { host: "mesa.test", ...headers } }));

/** El nonce de la política, o falla si no tiene `script-src` con nonce. */
function nonceDe(politica: string | null): string {
  const hallado = /script-src 'self' 'nonce-([^']+)' 'strict-dynamic'/.exec(politica ?? "");
  expect(hallado, `Sin script-src con nonce: ${politica}`).not.toBeNull();
  return hallado![1];
}

describe("la política de cada pantalla", () => {
  it("el portal sale con script-src y el nonce, en la respuesta y en el pedido", async () => {
    const r = await pedir("/t/x");
    expect(r.status).toBe(200);

    const politica = r.headers.get("content-security-policy");
    const nonce = nonceDe(politica);
    // `NextResponse.next({ request })` pasa las cabeceras del pedido así: es lo
    // que Next lee al dibujar para ponerle el nonce a sus scripts.
    expect(r.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(r.headers.get("x-middleware-request-content-security-policy")).toBe(politica);
  });

  it("la gestión, con sesión, también", async () => {
    const r = await pedir("/gestion", { cookie: `${GALLETA_DE_GESTION}=algo` });
    expect(r.status).toBe(200);
    nonceDe(r.headers.get("content-security-policy"));
  });

  it("la puerta de entrada, sin sesión, también", async () => {
    const r = await pedir("/gestion/entrar");
    nonceDe(r.headers.get("content-security-policy"));
  });

  it("sin sesión, la gestión sigue mandando a la puerta", async () => {
    const r = await pedir("/gestion");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toContain("/gestion/entrar");
  });

  it("un nonce nuevo por pedido", async () => {
    const a = nonceDe((await pedir("/t/x")).headers.get("content-security-policy"));
    const b = nonceDe((await pedir("/t/x")).headers.get("content-security-policy"));
    expect(a).not.toBe(b);
  });

  it("no permite scripts en línea sin firmar ni eval en producción", () => {
    const politica = politicaDeSeguridad("abc");
    expect(politica).not.toContain("'unsafe-inline'");
    expect(politica).not.toContain("'unsafe-eval'");
  });

  it("las directivas fijas son las mismas que pone next.config.ts", async () => {
    const config = (await import("../next.config")).default;
    const reglas = await config.headers!();
    const deApi = reglas
      .find((r) => r.source === "/api/:ruta*")
      ?.headers.find((h) => h.key === "Content-Security-Policy")?.value;
    expect(deApi, "next.config.ts no le pone política a /api").toBeTruthy();

    const delProxy = politicaDeSeguridad("abc").split("; ");
    for (const directiva of deApi!.split("; ")) expect(delProxy).toContain(directiva);
  });

  it("las páginas no reciben además la política fija de next.config.ts", async () => {
    // Con la misma cabecera en los dos lados, cuál gana depende de dónde
    // corra: la de las pantallas la pone solo el proxy.
    const config = (await import("../next.config")).default;
    const reglas = await config.headers!();
    const paraTodo = reglas.find((r) => r.source === "/:ruta*");
    expect(paraTodo?.headers.some((h) => h.key === "Content-Security-Policy")).toBe(false);
  });
});
