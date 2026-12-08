// El código de alta le llega a su dueña, y a nadie más.
//
// Lo que se mira: que cuando el correo sale, el código **no vuelve** —quien
// administra no tiene por qué verlo—, y que cuando no sale vuelve con el
// motivo, porque si no una agencia sin correo configurado no podría dar de
// alta a nadie.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mandarCorreo } = vi.hoisted(() => ({ mandarCorreo: vi.fn() }));
vi.mock("@/lib/correo", () => ({ mandarCorreo }));

const { mandarCodigoDeAlta, cuerpoDelAlta } = await import("@/lib/altaPorCorreo");

const NARI = { nombre: "Nari", correo: "nari@ejemplo.com" };

beforeEach(() => {
  mandarCorreo.mockReset();
  delete process.env.GESTION_URL;
  delete process.env.URL;
});

describe("mandarle el código de alta", () => {
  it("salió el correo: el código no vuelve", async () => {
    mandarCorreo.mockResolvedValue({ estado: "enviado" });

    const r = await mandarCodigoDeAlta(NARI, "ABCD2345");

    expect(r).toEqual({ llego: true });
    const [para, asunto, cuerpo] = mandarCorreo.mock.calls[0];
    expect(para).toBe("nari@ejemplo.com");
    expect(asunto).toContain("Mesa de trabajo");
    // Con el guión del medio: es como se lee y como se escribe en la puerta.
    expect(cuerpo).toContain("ABCD-2345");
  });

  it("sin cuenta de correo configurada, vuelve el código para pasarlo a mano", async () => {
    mandarCorreo.mockResolvedValue({ estado: "sin_configurar" });

    const r = await mandarCodigoDeAlta(NARI, "ABCD2345");

    expect(r.llego).toBe(false);
    if (r.llego) throw new Error("no debería haber llegado");
    expect(r.codigo).toBe("ABCD-2345");
    expect(r.porque).toContain("cuenta de correo");
  });

  it("si el envío falla, el motivo dice qué pasó", async () => {
    mandarCorreo.mockResolvedValue({ estado: "fallo", motivo: "Gmail no contestó" });

    const r = await mandarCodigoDeAlta(NARI, "ABCD2345");

    if (r.llego) throw new Error("no debería haber llegado");
    expect(r.porque).toContain("Gmail no contestó");
    expect(r.codigo).toBe("ABCD-2345");
  });

  it("sin correo en la ficha no intenta mandar nada", async () => {
    const r = await mandarCodigoDeAlta({ nombre: "Nari", correo: "  " }, "ABCD2345");

    expect(mandarCorreo).not.toHaveBeenCalled();
    if (r.llego) throw new Error("no debería haber llegado");
    expect(r.porque).toContain("no tiene correo");
  });
});

describe("el texto del correo", () => {
  it("lleva el link solo si la dirección está configurada", () => {
    expect(cuerpoDelAlta("Nari", "ABCD-2345")).not.toContain("http");

    process.env.GESTION_URL = "https://mesa.ejemplo.com/";
    // Sin la barra del final repetida: la base se limpia antes de pegar la ruta.
    expect(cuerpoDelAlta("Nari", "ABCD-2345")).toContain(
      "https://mesa.ejemplo.com/gestion/entrar"
    );
  });

  it("no le dice la contraseña a nadie, porque no hay ninguna", () => {
    const cuerpo = cuerpoDelAlta("Nari", "ABCD-2345");
    expect(cuerpo).toContain("elegís tu contraseña");
    expect(cuerpo).toContain("una sola vez");
  });
});
