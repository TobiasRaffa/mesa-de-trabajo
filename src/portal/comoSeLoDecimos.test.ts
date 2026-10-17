// Que ningún rechazo del dominio le llegue al cliente en voz de máquina.
//
// La prueba que importa es la última: recorre los `no(...)` de
// `dominio/pieza.ts` y exige que cada uno esté traducido. Sin eso, el día que
// alguien agregue una regla nueva, su frase —escrita para el registro— aparece
// tal cual en la pantalla de un cliente, y nadie se entera hasta que el cliente
// pregunta qué quiere decir.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { comoSeLoDecimos, YA_DICHOS } from "@/portal/comoSeLoDecimos";

describe("se le habla al cliente, no se le lee la regla", () => {
  it("«solo se puede aprobar una pieza en revisión» le dice qué pasó", () => {
    const dicho = comoSeLoDecimos("Solo se puede aprobar una pieza que esté en revisión.");
    expect(dicho).not.toContain("Solo se puede");
    expect(dicho).toContain("mientras lo tenías abierto");
  });

  it("no le habla de «rondas», que es una palabra que esta aplicación no usa", () => {
    // Se veían las dos a la vez: dos líneas más arriba, la misma ventana le
    // decía «te quedan 2 pedidos de cambios».
    const dicho = comoSeLoDecimos(
      "Se agotaron las rondas incluidas. Hay que pedir una revisión adicional."
    );
    expect(dicho).not.toContain("ronda");
    expect(dicho).toContain("vueltas");
  });

  it("lo que no conoce cae en algo honesto, no en el texto del dominio", () => {
    const dicho = comoSeLoDecimos("Una regla que todavía no existe.");
    expect(dicho).not.toContain("Una regla que todavía no existe");
    expect(dicho.length).toBeGreaterThan(20);
  });
});

describe("ningún rechazo del dominio se queda sin traducir", () => {
  it("todos los `no(...)` de pieza.ts tienen su versión para el cliente", () => {
    const fuente = readFileSync(
      path.join(process.cwd(), "src", "dominio", "pieza.ts"),
      "utf8"
    );

    const delDominio = [...fuente.matchAll(/\bno\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(delDominio.length, "No encontré ningún rechazo en el dominio.").toBeGreaterThan(5);

    const sinTraducir = delDominio.filter((motivo) => !YA_DICHOS.has(motivo));

    expect(
      sinTraducir,
      "Estos rechazos del dominio no están en `comoSeLoDecimos`, así que al " +
        "cliente le llega el texto de respaldo, que no dice qué hacer. " +
        "Agregalos a `src/portal/comoSeLoDecimos.ts`."
    ).toEqual([]);
  });
});
