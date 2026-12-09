// Las partes puras de la migración: qué se sube, en qué orden y qué choca.
//
// Sin red y sin Supabase: `migrar.mjs` solo habla con la base cuando se lo
// corre como programa, así que importarlo acá no hace nada más que darnos sus
// funciones.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  archivosDeEntorno,
  armarPlan,
  compararUnoPorUno,
  conCreado,
  documentosDeArchivo,
  EXCLUIDAS,
  iguales,
  leerArgumentos,
  leerDatos,
  planDeDeshacer,
  sinBOM,
  vinoDeEnvMigracion,
} from "./migrar.mjs";

describe("lo que se lee de datos/", () => {
  it("saca la marca BOM del Bloc de notas", () => {
    expect(sinBOM("﻿{}")).toBe("{}");
    const { filas } = documentosDeArchivo("clientes", '﻿{"a":{"n":1}}');
    expect(filas).toEqual([{ coleccion: "clientes", id: "a", datos: { n: 1 }, orden: 0 }]);
  });

  it("no sube lo que es de esta máquina o de paso", () => {
    // **El secreto, los frenos, los links de restablecer y los olvidos** no
    // tienen nada que hacer en producción: o son una llave de la PC, o vencen
    // solos.
    for (const coleccion of ["secreto", "frenos", "restablecer", "olvidos"]) {
      expect(EXCLUIDAS.has(coleccion), coleccion).toBe(true);
      expect(documentosDeArchivo(coleccion, '{"x":{"y":1}}')).toEqual({
        filas: [],
        motivo: "excluida a propósito",
      });
    }
  });

  it("una colección vacía —claves antes de que nadie elija contraseña— no sube nada", () => {
    expect(documentosDeArchivo("claves", "{}")).toEqual({ filas: [], motivo: "vacía" });
    expect(documentosDeArchivo("claves", "  ")).toEqual({ filas: [], motivo: "vacía" });
  });

  it("los sueltos son una fila «unico», no una colección partida", () => {
    const { filas } = documentosDeArchivo("leidos", '{"agencia":{},"cliente":{}}');
    expect(filas).toEqual([
      { coleccion: "leidos", id: "unico", datos: { agencia: {}, cliente: {} }, orden: 0 },
    ]);
  });

  it("un JSON roto corta todo antes de escribir", () => {
    expect(() => documentosDeArchivo("piezas", '{"a":')).toThrow(/piezas\.json/);
    expect(() => documentosDeArchivo("piezas", "[1,2]")).toThrow(/forma de colección/);
  });

  it("lee la carpeta entera, salteando lo que no es un .json", async () => {
    const carpeta = mkdtempSync(join(tmpdir(), "migrar-"));
    writeFileSync(join(carpeta, "clientes.json"), '{"b":{},"a":{}}');
    writeFileSync(join(carpeta, "frenos.json"), '{"x":{}}');
    writeFileSync(join(carpeta, "notas.txt"), "nada");

    const { filas, salteadas } = await leerDatos(carpeta);
    expect(filas.map((f) => `${f.coleccion}/${f.id}/${f.orden}`)).toEqual([
      "clientes/b/0",
      "clientes/a/1",
    ]);
    expect(salteadas).toEqual([{ coleccion: "frenos", motivo: "excluida a propósito" }]);
  });
});

describe("el orden de alta", () => {
  it("creado = base + posición, para que la colección se lea en el orden del archivo", () => {
    // La aplicación lee cada colección por `creado`. Insertado todo en el
    // mismo instante, el orden lo decidía el identificador.
    const base = Date.parse("2026-12-01T00:00:00.000Z");
    const { filas } = documentosDeArchivo("equipo", '{"zeta":{},"alfa":{},"medio":{}}');
    const creados = filas.map((f) => conCreado(f, base));
    expect(creados.map((f) => f.id)).toEqual(["zeta", "alfa", "medio"]);
    const ordenados = [...creados].sort((a, b) => a.creado.localeCompare(b.creado));
    expect(ordenados.map((f) => f.id)).toEqual(["zeta", "alfa", "medio"]);
    expect(creados[0]).not.toHaveProperty("orden");
  });
});

describe("el plan", () => {
  const local = [
    { coleccion: "clientes", id: "a", datos: { n: 1, m: 2 }, orden: 0 },
    { coleccion: "clientes", id: "b", datos: { n: 1 }, orden: 1 },
    { coleccion: "piezas", id: "p", datos: { estado: "entregada" }, orden: 0 },
  ];

  it("separa nuevas, iguales y choques, por colección", () => {
    const remoto = [
      // Mismo contenido con las claves en otro orden: jsonb no lo conserva.
      { coleccion: "clientes", id: "a", datos: { m: 2, n: 1 }, version: 1 },
      { coleccion: "piezas", id: "p", datos: { estado: "aprobada" }, version: 4 },
      { coleccion: "frenos", id: "x", datos: {}, version: 1 },
    ];
    const plan = armarPlan(local, remoto);
    expect(plan.nuevas.map((f) => f.id)).toEqual(["b"]);
    expect(plan.iguales.map((f) => f.id)).toEqual(["a"]);
    expect(plan.choques).toEqual([
      {
        coleccion: "piezas",
        id: "p",
        datos: { estado: "entregada" },
        orden: 0,
        antes: { estado: "aprobada" },
        version: 4,
      },
    ]);
    expect(plan.resumen).toEqual({
      clientes: { nuevas: 1, iguales: 1, choques: 0 },
      piezas: { nuevas: 0, iguales: 0, choques: 1 },
    });
  });

  it("una base con una sola fila ya no frena todo: el resto se sube", () => {
    // El de antes se negaba si había **cualquier** fila, y la única salida
    // pisaba todo.
    const plan = armarPlan(local, [{ coleccion: "equipo", id: "admin-1", datos: {}, version: 1 }]);
    expect(plan.nuevas).toHaveLength(3);
    expect(plan.choques).toHaveLength(0);
  });

  it("compara documento por documento al verificar", () => {
    const { porColeccion, faltan, distintos } = compararUnoPorUno(local, [
      { coleccion: "clientes", id: "a", datos: { n: 1, m: 2 } },
      { coleccion: "piezas", id: "p", datos: { estado: "otra" } },
    ]);
    expect(faltan.map((f) => f.id)).toEqual(["b"]);
    expect(distintos.map((f) => f.id)).toEqual(["p"]);
    expect(porColeccion.clientes).toEqual({ iguales: 1, faltan: 1, distintos: 0 });
  });

  it("iguales no depende del orden de las claves, sí de los arreglos", () => {
    expect(iguales({ a: [1, { x: 1, y: 2 }] }, { a: [1, { y: 2, x: 1 }] })).toBe(true);
    expect(iguales({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});

describe("deshacer", () => {
  it("vuelve atrás solo lo que sigue como lo dejó la migración", () => {
    const manifiesto = {
      insertadas: [
        { coleccion: "clientes", id: "a", datos: { n: 1 } },
        { coleccion: "clientes", id: "b", datos: { n: 1 } },
        { coleccion: "clientes", id: "c", datos: { n: 1 } },
      ],
      pisadas: [
        { coleccion: "piezas", id: "p", antes: { v: "vieja" }, despues: { v: "nueva" } },
        { coleccion: "piezas", id: "q", antes: { v: "vieja" }, despues: { v: "nueva" } },
      ],
    };
    const hoy = [
      { coleccion: "clientes", id: "a", datos: { n: 1 }, version: 1 },
      // Alguien la cambió después: tiene trabajo encima, no se toca.
      { coleccion: "clientes", id: "b", datos: { n: 2 }, version: 2 },
      // La «c» ya no está: no hay nada que borrar.
      { coleccion: "piezas", id: "p", datos: { v: "nueva" }, version: 5 },
      { coleccion: "piezas", id: "q", datos: { v: "otra" }, version: 6 },
    ];
    const plan = planDeDeshacer(manifiesto, hoy);
    expect(plan.aBorrar).toEqual([{ coleccion: "clientes", id: "a", version: 1 }]);
    expect(plan.aDevolver).toEqual([
      { coleccion: "piezas", id: "p", version: 5, antes: { v: "vieja" } },
    ]);
    expect(plan.cambiadas.map((f) => f.id)).toEqual(["b", "q"]);
  });
});

describe("cómo se lo llama", () => {
  it("sin --escribir no escribe", () => {
    expect(leerArgumentos([])).toMatchObject({ escribir: false, errores: [] });
    expect(leerArgumentos(["--escribir"])).toMatchObject({ escribir: true, errores: [] });
  });

  it("--pisar pide las colecciones por nombre", () => {
    expect([...leerArgumentos(["--escribir", "--pisar=clientes, piezas"]).pisar]).toEqual([
      "clientes",
      "piezas",
    ]);
    expect(leerArgumentos(["--escribir", "--pisar"]).errores).toHaveLength(1);
    expect(leerArgumentos(["--pisar="]).errores).toHaveLength(1);
  });

  it("--deshacer necesita el manifiesto, y lo demás desconocido no corre", () => {
    expect(leerArgumentos(["--deshacer", "migracion/manifiesto-x.json"]).deshacer).toBe(
      "migracion/manifiesto-x.json"
    );
    expect(leerArgumentos(["--deshacer"]).errores).toHaveLength(1);
    expect(leerArgumentos(["--escribr"]).errores).toHaveLength(1);
  });

  it("las credenciales tienen que venir de .env.migracion y de ningún otro", () => {
    // `.env.local` apunta al Supabase de desarrollo: con él, la migración
    // terminaba en la base equivocada.
    expect(vinoDeEnvMigracion(["--env-file=.env.migracion"])).toBe(true);
    expect(vinoDeEnvMigracion(["--env-file", ".env.migracion"])).toBe(true);
    expect(vinoDeEnvMigracion(["--env-file=.env.local"])).toBe(false);
    expect(vinoDeEnvMigracion(["--env-file=.env.migracion", "--env-file=.env.local"])).toBe(false);
    expect(vinoDeEnvMigracion([])).toBe(false);
    expect(archivosDeEntorno(["--inspect", "--env-file=a", "--env-file-if-exists=b"])).toEqual([
      "a",
      "b",
    ]);
  });
});
