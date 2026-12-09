// Con el portal en su propio dominio, los links de cliente no abren en otro.

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { proxy } = await import("@/proxy");

const pedir = (host: string, ruta = "/t/TOKENDEPRUEBA123", extra: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://${host}${ruta}`, { headers: { host, ...extra } }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("el portal y su dominio", () => {
  it("sin NEXT_PUBLIC_PORTAL_URL abre en cualquier dirección (la PC de la casa)", async () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "");
    expect((await pedir("localhost:3000")).status).toBe(200);
    expect((await pedir("192.168.0.10:3000")).status).toBe(200);
  });

  it("con el portal configurado, en el dominio de gestión contesta 404", async () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "https://portal.mesa.test");
    expect((await pedir("gestion.mesa.test")).status).toBe(404);
  });

  it("en su propio dominio abre", async () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "https://portal.mesa.test");
    expect((await pedir("portal.mesa.test")).status).toBe(200);
    expect(
      (await pedir("interno:8080", "/t/TOKENDEPRUEBA123", { "x-forwarded-host": "portal.mesa.test" }))
        .status
    ).toBe(200);
  });

  it("lo que no es el portal no se toca", async () => {
    vi.stubEnv("NEXT_PUBLIC_PORTAL_URL", "https://portal.mesa.test");
    expect((await pedir("gestion.mesa.test", "/")).status).toBe(200);
    expect((await pedir("gestion.mesa.test", "/tarifas")).status).toBe(200);
  });
});
