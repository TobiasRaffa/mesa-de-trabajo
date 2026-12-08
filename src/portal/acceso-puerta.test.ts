// La puerta del portal: la clave del cliente y los dos frenos que la cuidan.
//
// Es la autenticación del cliente y no tenía ninguna prueba: si mañana alguien
// saca un freno o afloja la comparación, nada avisaba. Acá se prueba con el
// almacén en memoria y la lista de clientes armada a mano; Drive no participa.

import { beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("@/lib/clientes", () => ({ clientesHabilitados: vi.fn(async () => [CLIENTE]) }));
vi.mock("@/lib/google", () => ({ subcarpetasDe: vi.fn(async () => []) }));

/** La conexión desde la que llega el pedido; `null` es «sin cabecera». */
let ip: string | null = null;
const puestas: string[] = [];
vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (nombre: string) => (nombre === "x-nf-client-connection-ip" ? ip : null),
  }),
  cookies: async () => ({ set: (nombre: string) => puestas.push(nombre), get: () => undefined }),
}));

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { entrarConTag } = await import("@/portal/acceso");

const entrar = (tag: string, token = TOKEN) => {
  const f = new FormData();
  f.set("token", token);
  f.set("tag", tag);
  return entrarConTag(undefined, f);
};

const FRENADO = "Probaste muchas veces. Esperá unos minutos y volvé a intentar.";

beforeEach(() => {
  memoriaDePruebas.vaciar();
  ip = null;
  puestas.length = 0;
});

describe("la clave del cliente", () => {
  it("entra con la clave aunque la escriba con mayúsculas y espacios", async () => {
    expect(await entrar("  CafeOtono  ")).toEqual({ ok: true });
    expect(puestas, "No dejó la galleta de la sesión").toHaveLength(1);
  });

  it("una clave equivocada no entra ni deja galleta", async () => {
    expect(await entrar("otra")).toMatchObject({ ok: false });
    expect(await entrar("")).toMatchObject({ ok: false });
    expect(puestas).toHaveLength(0);
  });

  it("un token con forma inválida se rechaza sin contar intentos", async () => {
    expect(await entrar("cafeotono", "../../etc")).toMatchObject({ ok: false });
    expect(Object.keys(memoriaDePruebas.ver("frenos"))).toHaveLength(0);
  });
});

describe("la regla de la clave vale también al entrar", () => {
  it("una clave de antes, más corta que el mínimo, ya no abre", async () => {
    const antes = CLIENTE.tag;
    CLIENTE.tag = "cafe";
    try {
      expect(await entrar("cafe")).toMatchObject({ ok: false });
    } finally {
      CLIENTE.tag = antes;
    }
  });
});

describe("tagValido", () => {
  it("mide después de normalizar y rechaza lo que pasa el máximo", async () => {
    const { tagValido } = await import("@/dominio/claves");
    expect(tagValido("a    b")).toBe(false);
    expect(tagValido("Café Otoño")).toBe(true);
    expect(tagValido("x".repeat(61))).toBe(false);
  });
});

describe("el freno por link", () => {
  it("después de ocho intentos frena, aunque el noveno sea el correcto", async () => {
    for (let i = 0; i < 8; i++) {
      const r = await entrar(`mala${i}`);
      expect(r, `el intento ${i + 1} no debería estar frenado`).toMatchObject({ ok: false });
      expect((r as { motivo: string }).motivo).not.toBe(FRENADO);
    }
    expect(await entrar("cafeotono")).toEqual({ ok: false, motivo: FRENADO });
  });

  it("acertar borra la cuenta: los errores de antes no se acumulan", async () => {
    for (let i = 0; i < 5; i++) await entrar(`mala${i}`);
    expect(await entrar("cafeotono")).toEqual({ ok: true });
    for (let i = 0; i < 7; i++) await entrar(`otra${i}`);
    expect(await entrar("cafeotono"), "La cuenta vieja siguió sumando").toEqual({ ok: true });
  });
});

describe("el freno por conexión", () => {
  it("una misma conexión probando links distintos se frena a los sesenta", async () => {
    ip = "203.0.113.7";
    for (let i = 0; i < 60; i++) {
      const r = await entrar("cualquiera", `TOKENAJENO${String(i).padStart(4, "0")}`);
      expect((r as { motivo: string }).motivo).not.toBe(FRENADO);
    }
    // Ni siquiera con el link y la clave correctos: la conexión está frenada.
    expect(await entrar("cafeotono")).toEqual({ ok: false, motivo: FRENADO });
  });

  it("sin cabecera de IP no frena por conexión (la computadora de la oficina)", async () => {
    for (let i = 0; i < 61; i++) {
      await entrar("cualquiera", `TOKENAJENO${String(i).padStart(4, "0")}`);
    }
    expect(await entrar("cafeotono")).toEqual({ ok: true });
  });
});
