// Cuántas vueltas entran, y de dónde sale el número.
//
// Lo que importa acá es que **cero sea un número y no «sin configurar»**: hay
// trabajos que se entregan sin vueltas incluidas, y confundir los dos casos le
// regala tres vueltas a un cliente con el que no se acordó ninguna.

import { describe, expect, it } from "vitest";
import {
  VUELTAS_POR_OMISION,
  VUELTAS_POSIBLES,
  vueltasQueCorren,
  vueltasValidas,
} from "@/dominio/vueltas";

describe("las que corren con un cliente", () => {
  it("las suyas, si acordó algo", () => {
    expect(vueltasQueCorren(5)).toBe(5);
  });

  it("**cero es un acuerdo, no un vacío**", () => {
    // Es el caso que obliga a distinguir `0` de `undefined`: una entrega final
    // se aprueba o no, no se revisa.
    expect(vueltasQueCorren(0)).toBe(0);
  });

  it("sin acordar nada, las de siempre", () => {
    expect(vueltasQueCorren(undefined)).toBe(VUELTAS_POR_OMISION);
  });

  it("y lo que esté roto en la base tampoco se cree", () => {
    expect(vueltasQueCorren(-1)).toBe(VUELTAS_POR_OMISION);
    expect(vueltasQueCorren(2.5)).toBe(VUELTAS_POR_OMISION);
    expect(vueltasQueCorren(99)).toBe(VUELTAS_POR_OMISION);
  });
});

describe("qué número se acepta", () => {
  it("de cero a diez, enteros", () => {
    expect(vueltasValidas(0)).toBe(true);
    expect(vueltasValidas(10)).toBe(true);
    expect(vueltasValidas(11)).toBe(false);
    expect(vueltasValidas(-1)).toBe(false);
    expect(vueltasValidas(1.5)).toBe(false);
    expect(vueltasValidas("3")).toBe(false);
    expect(vueltasValidas(undefined)).toBe(false);
  });

  it("y el desplegable ofrece exactamente esos", () => {
    expect(VUELTAS_POSIBLES.every(vueltasValidas)).toBe(true);
    expect(VUELTAS_POSIBLES[0]).toBe(0);
    expect(VUELTAS_POSIBLES.at(-1)).toBe(10);
  });
});
