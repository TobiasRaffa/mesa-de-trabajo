// La cuenta recorre todo el árbol, aunque ahora baje en paralelo.
//
// `contar` (la suma) tiene sus pruebas en `ideas.test.ts` y no depende del
// orden. Lo que se cambió es la travesía: de bajar carpeta por carpeta a
// bajarlas a la vez. Esta prueba fija que siga juntando **todas** las piezas,
// incluidas las de una subcarpeta honda, y que las carpetas reservadas no
// cuenten.

import { beforeEach, describe, expect, it, vi } from "vitest";

// Un árbol de mentira: raíz → A, B y «Entregas Finales» (reservada); A → A1.
const SUB: Record<string, Array<{ id: string; name: string }>> = {
  raiz: [
    { id: "A", name: "A" },
    { id: "B", name: "B" },
    { id: "fin", name: "Entregas Finales" },
  ],
  A: [{ id: "A1", name: "A1" }],
  B: [],
  A1: [],
  fin: [],
};

// Cuántas piezas tiene cada carpeta. **La raíz cuenta las suyas**: son las
// piezas sueltas en la carpeta del cliente, que el árbol, el tablero y el
// portal muestran. Antes no entraban en la cuenta.
const PIEZAS: Record<string, number> = { raiz: 1, A: 2, B: 1, A1: 1 };

vi.mock("@/lib/google", () => ({
  subcarpetasDe: vi.fn(async (id: string) => SUB[id] ?? []),
}));
vi.mock("@/lib/ajustes", () => ({
  esCarpetaReservada: (name: string) => name === "Entregas Finales",
}));
vi.mock("@/lib/trabajos", () => ({
  trabajosDeLaCarpeta: vi.fn(async (id: string) => ({
    agrupadas: Array.from({ length: PIEZAS[id] ?? 0 }, () => ({ versiones: [{}] })),
  })),
}));
vi.mock("@/lib/versiones", () => ({
  conSusArchivos: (carpetaId: string, agrupadas: unknown[]) =>
    agrupadas.map((_, i) => ({ id: `${carpetaId}-${i}`, version: 1 })),
}));
vi.mock("@/lib/piezas", () => ({
  destrabarExtras: vi.fn(async () => 0),
  estadosDe: vi.fn(async (carpetaId: string, conArchivos: Array<{ id: string }>) =>
    Object.fromEntries(
      conArchivos.map((c) => [c.id, { estado: "en_curso", rondasExtra: 0, historia: [] }])
    )
  ),
}));

const { estadisticasDe } = await import("@/admin/datos/estadisticas");

beforeEach(() => vi.clearAllMocks());

describe("juntar en paralelo", () => {
  it("cuenta las piezas de todo el árbol, incluida la subcarpeta honda", async () => {
    const numeros = await estadisticasDe("raiz");
    // raíz(1) + A(2) + B(1) + A1(1) = 5. Sin la suelta de la raíz, daría 4;
    // si A1 no se recorriera, 4; si «Entregas Finales» contara, más.
    expect(numeros.piezas).toBe(5);
    expect(numeros.enJuego).toBe(5);
  });

  it("no baja a las carpetas reservadas", async () => {
    const { trabajosDeLaCarpeta } = await import("@/lib/trabajos");
    await estadisticasDe("raiz");
    const visitadas = vi.mocked(trabajosDeLaCarpeta).mock.calls.map((c) => c[0]);
    expect(visitadas).not.toContain("fin");
    expect(new Set(visitadas)).toEqual(new Set(["raiz", "A", "B", "A1"]));
  });
});
