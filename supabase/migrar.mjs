// Pasar lo que hay en `datos/` a la base de Supabase de producción.
//
// **Se corre el día de la mudanza, con la aplicación apagada.** En esta
// computadora están los clientes, las claves, los calendarios, los chats y en
// qué estado quedó cada pieza. Sin esto, la aplicación en internet abre
// impecable y no sabe nada de nadie.
//
// Cómo se usa, desde la carpeta del proyecto (PowerShell o cmd, es igual):
//
//     node --env-file=.env.migracion supabase/migrar.mjs                     el plan, sin escribir
//     node --env-file=.env.migracion supabase/migrar.mjs --escribir          sube lo que falta
//     node --env-file=.env.migracion supabase/migrar.mjs --escribir --pisar=clientes,piezas
//     node --env-file=.env.migracion supabase/migrar.mjs --verificar         compara uno por uno
//     node --env-file=.env.migracion supabase/migrar.mjs --deshacer migracion/manifiesto-<fecha>.json
//
// **`.env.migracion` y ningún otro.** Lleva solo `SUPABASE_URL` y
// `SUPABASE_SERVICE_KEY` del proyecto de **producción**. El script de antes
// pedía las variables «cargadas en `.env.local`», que es justo el archivo que
// apunta al Supabase de desarrollo: la migración terminaba en la base de
// pruebas, o al revés. Acá se niega a correr si las credenciales no vinieron
// de `.env.migracion`, y si apuntan al mismo Supabase que `.env.local`.
//
// Lo que cambió respecto de `subir-datos.mjs`, que este reemplaza:
//
//   - **Primero mira la base**: que estén la tabla, la columna `version` (002)
//     y la función `guardar_varios` (003). Sin eso no sigue.
//   - **El plan dice, colección por colección, qué es nuevo, qué ya está igual
//     y qué choca** (mismo documento, distinto contenido). Antes se negaba si
//     la base tenía *una sola fila*, y la única salida era `--pisar`, que
//     pisaba todo.
//   - **Solo inserta lo que falta** (`resolution=ignore-duplicates`): si algo
//     apareció entre el plan y la escritura, no se toca. Los choques se pisan
//     solo en las colecciones que se nombran con `--pisar=`, y con guarda de
//     versión: si alguien lo cambió mientras tanto, no se pisa.
//   - **Antes de escribir guarda una copia** de lo que había en Supabase, y
//     mientras escribe un **manifiesto** de lo que hizo. Con el manifiesto,
//     `--deshacer` vuelve atrás lo que este script hizo, y nada más.
//   - **Conserva el orden**: `creado` sale de la posición en el archivo. La
//     aplicación lee cada colección por `creado`, y con todo en el mismo
//     instante el orden de alta (el equipo, los clientes) quedaba al azar.
//   - **Saca la marca BOM** que deja el Bloc de notas, que rompía `JSON.parse`.
//   - **No sube lo que es de esta máquina o de paso** (ver `EXCLUIDAS`).
//
// Todo lo que escribe va a `migracion/`, que no se sube al repositorio: son la
// base entera —claves, chats, clientes—.
//
// **Por omisión no escribe nada.** Un script de migración que escribe con solo
// llamarlo es el que un día se corre por accidente encima de la base buena.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const TABLA = "documentos";
const TANDA = 200;

/**
 * Las que son **un solo documento** y no una colección.
 *
 * `secreto.json` es una cadena y `leidos.json` es un objeto con dos lados: no
 * son «muchos documentos con su identificador», son uno. Tratarlos como
 * colección parte `leidos` en dos filas —«agencia» y «cliente»— y la
 * aplicación, que pide la fila «unico», no encuentra ninguna: el día después
 * de la mudanza todos los chats aparecen con todo sin leer, y nadie sabe por
 * qué. Hay un guardián en `migraciones.test.ts` que verifica que esta lista
 * siga siendo la que el código usa.
 */
export const SUELTOS = new Set(["secreto", "leidos"]);

/**
 * Lo que **no** se sube, a propósito.
 *
 *   - `secreto`: la llave con la que esta máquina firmó las galletas. En
 *     producción las firma `SECRETO_DE_SESION`; subir esta sería llevarse a
 *     internet una llave que anduvo por la PC. Los clientes vuelven a poner su
 *     clave una vez.
 *   - `frenos`: la cuenta de intentos fallidos. Es de paso, y vence sola.
 *   - `restablecer`: links de «olvidé mi contraseña». Vencen a la media hora.
 *   - `olvidos`: los pedidos de contraseña nueva que esperan en Admin. Son de
 *     la puerta de esta máquina; en producción se piden de nuevo.
 */
export const EXCLUIDAS = new Set(["secreto", "frenos", "restablecer", "olvidos"]);

/** Saca la marca de orden de bytes que deja el Bloc de notas. */
export function sinBOM(texto) {
  return texto.replace(/^﻿/, "");
}

/**
 * Los documentos de un archivo de `datos/`, con su posición.
 *
 * Devuelve `{ filas }`, o `{ filas: [], motivo }` cuando se saltea (excluida,
 * vacía). **Un JSON roto o con forma rara lanza**: se corta todo antes de
 * escribir nada, que es mejor que subir la mitad.
 */
export function documentosDeArchivo(coleccion, texto) {
  if (EXCLUIDAS.has(coleccion)) return { filas: [], motivo: "excluida a propósito" };
  const limpio = sinBOM(texto);
  if (!limpio.trim()) return { filas: [], motivo: "vacía" };

  let crudo;
  try {
    crudo = JSON.parse(limpio);
  } catch (e) {
    throw new Error(`${coleccion}.json tiene el JSON roto: ${e instanceof Error ? e.message : e}`);
  }

  if (SUELTOS.has(coleccion)) {
    return { filas: [{ coleccion, id: "unico", datos: crudo, orden: 0 }] };
  }
  if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) {
    throw new Error(`${coleccion}.json no tiene forma de colección (un objeto de documentos).`);
  }
  const filas = Object.entries(crudo).map(([id, datos], orden) => ({ coleccion, id, datos, orden }));
  // Una colección sin documentos —`claves` antes de que nadie elija
  // contraseña, por ejemplo— no tiene nada que subir: se dice y se sigue.
  return filas.length ? { filas } : { filas: [], motivo: "vacía" };
}

/** Lo mismo que hay en `datos/`, colección por colección. */
export async function leerDatos(carpeta) {
  const archivos = (await readdir(carpeta, { withFileTypes: true }))
    .filter((a) => a.isFile() && a.name.endsWith(".json"))
    .map((a) => a.name)
    .sort();
  const filas = [];
  const salteadas = [];
  for (const archivo of archivos) {
    const coleccion = archivo.replace(/\.json$/, "");
    const { filas: suyas, motivo } = documentosDeArchivo(
      coleccion,
      await readFile(path.join(carpeta, archivo), "utf8")
    );
    if (motivo) salteadas.push({ coleccion, motivo });
    filas.push(...suyas);
  }
  return { filas, salteadas };
}

/** Ordena las claves de los objetos: `jsonb` no conserva el orden. */
function ordenarClaves(v) {
  if (Array.isArray(v)) return v.map(ordenarClaves);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, ordenarClaves(v[k])])
    );
  }
  return v;
}

/** Si dos documentos dicen lo mismo, sin importar el orden de las claves. */
export function iguales(a, b) {
  return JSON.stringify(ordenarClaves(a)) === JSON.stringify(ordenarClaves(b));
}

const clave = (coleccion, id) => `${coleccion}\u0000${id}`;

/**
 * El plan: qué es nuevo, qué ya está igual y qué choca, por colección.
 *
 * `remotas` es lo que hay en Supabase; las colecciones excluidas que estén
 * allá no entran en el plan (no se tocan).
 */
export function armarPlan(locales, remotas) {
  const remotoPor = new Map(remotas.map((f) => [clave(f.coleccion, f.id), f]));
  const nuevas = [];
  const igualesYa = [];
  const choques = [];
  for (const f of locales) {
    const r = remotoPor.get(clave(f.coleccion, f.id));
    if (!r) nuevas.push(f);
    else if (iguales(r.datos, f.datos)) igualesYa.push(f);
    else choques.push({ ...f, antes: r.datos, version: r.version });
  }
  /** @type {Record<string, { nuevas: number, iguales: number, choques: number }>} */
  const resumen = {};
  const sumar = (lista, que) => {
    for (const f of lista) {
      resumen[f.coleccion] ??= { nuevas: 0, iguales: 0, choques: 0 };
      resumen[f.coleccion][que]++;
    }
  };
  sumar(nuevas, "nuevas");
  sumar(igualesYa, "iguales");
  sumar(choques, "choques");
  return { nuevas, iguales: igualesYa, choques, resumen };
}

/**
 * La fila tal como se inserta, con `creado` = base + posición.
 *
 * **Es lo que conserva el orden de alta.** La aplicación lee cada colección
 * ordenada por `creado`; insertadas de a tandas, doscientas filas quedaban con
 * el mismo instante y el orden lo decidía el identificador. Un milisegundo por
 * posición alcanza y sobra.
 */
export function conCreado(fila, base) {
  return {
    coleccion: fila.coleccion,
    id: fila.id,
    datos: fila.datos,
    creado: new Date(base + fila.orden).toISOString(),
  };
}

/** Documento por documento: los que faltan y los distintos, por colección. */
export function compararUnoPorUno(locales, remotas) {
  const remotoPor = new Map(remotas.map((f) => [clave(f.coleccion, f.id), f]));
  /** @type {Record<string, { iguales: number, faltan: number, distintos: number }>} */
  const porColeccion = {};
  const faltan = [];
  const distintos = [];
  for (const f of locales) {
    porColeccion[f.coleccion] ??= { iguales: 0, faltan: 0, distintos: 0 };
    const r = remotoPor.get(clave(f.coleccion, f.id));
    if (!r) {
      porColeccion[f.coleccion].faltan++;
      faltan.push(f);
    } else if (!iguales(r.datos, f.datos)) {
      porColeccion[f.coleccion].distintos++;
      distintos.push(f);
    } else {
      porColeccion[f.coleccion].iguales++;
    }
  }
  return { porColeccion, faltan, distintos };
}

/**
 * Qué haría `--deshacer` con un manifiesto, mirando lo que hay hoy.
 *
 * Solo vuelve atrás **lo que sigue como lo dejó la migración**: una fila que
 * alguien cambió después ya tiene trabajo de alguien encima, y borrarla o
 * devolverla a como estaba lo perdería. Esas se listan y se dejan.
 */
export function planDeDeshacer(manifiesto, remotas) {
  const hoy = new Map(remotas.map((f) => [clave(f.coleccion, f.id), f]));
  const aBorrar = [];
  const aDevolver = [];
  const cambiadas = [];
  for (const f of manifiesto.insertadas ?? []) {
    const h = hoy.get(clave(f.coleccion, f.id));
    if (!h) continue;
    if (iguales(h.datos, f.datos)) aBorrar.push({ coleccion: f.coleccion, id: f.id, version: h.version });
    else cambiadas.push(f);
  }
  for (const f of manifiesto.pisadas ?? []) {
    const h = hoy.get(clave(f.coleccion, f.id));
    if (h && iguales(h.datos, f.despues)) {
      aDevolver.push({ coleccion: f.coleccion, id: f.id, version: h.version, antes: f.antes });
    } else {
      cambiadas.push(f);
    }
  }
  return { aBorrar, aDevolver, cambiadas };
}

/** Los argumentos, entendidos. `errores` no vacío quiere decir no correr. */
export function leerArgumentos(argv) {
  const errores = [];
  const conocidos = new Set(["--escribir", "--verificar", "--deshacer"]);
  let deshacer = null;
  let pisar = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--deshacer") {
      deshacer = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : null;
      if (!deshacer) errores.push("--deshacer necesita el manifiesto: --deshacer migracion/manifiesto-<fecha>.json");
    } else if (a.startsWith("--pisar=")) {
      pisar = new Set(a.slice("--pisar=".length).split(",").map((c) => c.trim()).filter(Boolean));
      if (pisar.size === 0) errores.push("--pisar= va con las colecciones: --pisar=clientes,piezas");
    } else if (a === "--pisar") {
      errores.push("--pisar ya no pisa todo: nombrá las colecciones, --pisar=clientes,piezas");
    } else if (!conocidos.has(a)) {
      errores.push(`No sé qué es «${a}».`);
    }
  }
  const escribir = argv.includes("--escribir");
  const verificar = argv.includes("--verificar");
  if (verificar && (escribir || deshacer)) errores.push("--verificar va solo: no escribe nada.");
  if (deshacer && pisar.size) errores.push("--deshacer no lleva --pisar.");
  return { escribir, verificar, deshacer, pisar, errores };
}

/**
 * De qué archivos salieron las variables (`--env-file=…`), mirando cómo se
 * llamó a Node.
 */
export function archivosDeEntorno(execArgv) {
  const archivos = [];
  for (let i = 0; i < execArgv.length; i++) {
    const a = execArgv[i];
    const m = /^--env-file(?:-if-exists)?=(.+)$/.exec(a);
    if (m) archivos.push(m[1]);
    else if (a === "--env-file" || a === "--env-file-if-exists") archivos.push(execArgv[++i]);
  }
  return archivos.filter(Boolean);
}

/** Si las credenciales vinieron solo de `.env.migracion`. */
export function vinoDeEnvMigracion(execArgv) {
  const archivos = archivosDeEntorno(execArgv);
  return archivos.length > 0 && archivos.every((a) => path.basename(a) === ".env.migracion");
}

// ---------------------------------------------------------------------------
// De acá para abajo, lo que habla con Supabase y con el disco.

function credenciales() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const llave = process.env.SUPABASE_SERVICE_KEY?.trim();
  return url && llave ? { url, llave } : null;
}

async function pedir(ruta, { prefer, ...opciones } = {}) {
  const { url, llave } = credenciales();
  const r = await fetch(`${url}/rest/v1/${ruta}`, {
    ...opciones,
    headers: {
      apikey: llave,
      Authorization: `Bearer ${llave}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) {
    const cuerpo = await r.text();
    const error = new Error(
      `${opciones.method ?? "GET"} ${ruta.split("?")[0]} -> ${r.status}: ${cuerpo.slice(0, 300)}`
    );
    error.status = r.status;
    error.cuerpo = cuerpo;
    throw error;
  }
  const texto = await r.text();
  return texto ? JSON.parse(texto) : null;
}

const filtroDe = (f) =>
  `coleccion=eq.${encodeURIComponent(f.coleccion)}&id=eq.${encodeURIComponent(f.id)}`;

/** Todo lo que hay en la tabla. Sigue hasta una página vacía: no confía en el tope del servidor. */
async function loQueHay() {
  const filas = [];
  for (;;) {
    const pagina = await pedir(
      `${TABLA}?select=coleccion,id,datos,version,creado&order=coleccion.asc,id.asc&limit=1000&offset=${filas.length}`
    );
    if (!pagina?.length) return filas;
    filas.push(...pagina);
  }
}

/** La tabla, la columna `version` y la función `guardar_varios`. Lanza si falta algo. */
async function sondear() {
  try {
    await pedir(`${TABLA}?select=coleccion,id,version&limit=1`);
  } catch (e) {
    throw new Error(
      "La base no tiene la tabla documentos con su columna version. Pegá en el SQL Editor " +
        `001, 002 y 003 de supabase/migraciones/, en orden.\n  (${e.message})`
    );
  }
  try {
    // `cambios` vacío: la función corre entera y no toca ninguna fila.
    await pedir("rpc/guardar_varios", {
      method: "POST",
      body: JSON.stringify({ la_coleccion: "__sonda__", cambios: {} }),
    });
  } catch (e) {
    throw new Error(
      "Falta la función guardar_varios. Pegá 003_guardar_varios.sql en el SQL Editor.\n" +
        `  (${e.message})`
    );
  }
}

/** El Supabase de `.env.local`, si hay: es el de desarrollo. */
function supabaseDeEnvLocal() {
  const archivo = path.join(process.cwd(), ".env.local");
  if (!existsSync(archivo)) return null;
  try {
    return parseEnv(readFileSync(archivo, "utf8")).SUPABASE_URL?.trim().replace(/\/+$/, "") || null;
  } catch {
    return null;
  }
}

const SELLO = new Date().toISOString().replace(/[:.]/g, "-");
const CARPETA_DE_SALIDA = path.join(process.cwd(), "migracion");

async function guardar(nombre, contenido) {
  await mkdir(CARPETA_DE_SALIDA, { recursive: true });
  const ruta = path.join(CARPETA_DE_SALIDA, `${nombre}-${SELLO}.json`);
  await writeFile(ruta, JSON.stringify(contenido, null, 2));
  return path.relative(process.cwd(), ruta);
}

function mostrarResumen(resumen) {
  const colecciones = Object.keys(resumen).sort();
  if (colecciones.length === 0) {
    console.log("  (nada)");
    return;
  }
  console.log(`  ${"colección".padEnd(24)}${"nuevas".padStart(8)}${"iguales".padStart(9)}${"choques".padStart(9)}`);
  for (const c of colecciones) {
    const r = resumen[c];
    console.log(`  ${c.padEnd(24)}${String(r.nuevas).padStart(8)}${String(r.iguales).padStart(9)}${String(r.choques).padStart(9)}`);
  }
}

async function deshacerCon(rutaDelManifiesto, escribir) {
  const manifiesto = JSON.parse(sinBOM(await readFile(rutaDelManifiesto, "utf8")));
  const remotas = await loQueHay();
  const { aBorrar, aDevolver, cambiadas } = planDeDeshacer(manifiesto, remotas);
  console.log(
    `Del manifiesto: ${aBorrar.length} a borrar (las insertó la migración y siguen igual), ` +
      `${aDevolver.length} a devolver a como estaban, ${cambiadas.length} cambiadas después (se dejan).`
  );
  for (const f of cambiadas) console.log(`  = ${f.coleccion}/${f.id}: cambió después de migrar, no se toca`);
  if (!escribir) {
    console.log("\nNo se escribió nada. Para deshacer de verdad, agregá --escribir.");
    return 0;
  }

  console.log(`Copia previa: ${await guardar("antes-de-deshacer", { hecho: new Date().toISOString(), filas: remotas })}`);
  let hechas = 0;
  let saltadas = 0;
  // **Con guarda de versión**: si alguien la tocó entre la lectura y ahora, el
  // filtro `version=eq.` no encuentra la fila y no se borra ni se pisa nada.
  for (const f of aBorrar) {
    const borradas = await pedir(`${TABLA}?${filtroDe(f)}&version=eq.${f.version}&select=id`, {
      method: "DELETE",
      prefer: "return=representation",
    });
    if (borradas?.length) hechas++;
    else saltadas++;
  }
  for (const f of aDevolver) {
    const devueltas = await pedir(`${TABLA}?${filtroDe(f)}&version=eq.${f.version}&select=id`, {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify({ datos: f.antes }),
    });
    if (devueltas?.length) hechas++;
    else saltadas++;
  }
  console.log(`\nListo: ${hechas} vueltas atrás, ${saltadas} cambiaron mientras tanto y se dejaron.`);
  return saltadas ? 1 : 0;
}

async function principal() {
  const args = leerArgumentos(process.argv.slice(2));
  if (args.errores.length) {
    for (const e of args.errores) console.error(e);
    return 1;
  }

  if (!vinoDeEnvMigracion(process.execArgv)) {
    console.error(
      "Este script toma las credenciales solo de .env.migracion, que tiene las de PRODUCCIÓN.\n" +
        "Corrélo así, desde la carpeta del proyecto:\n" +
        "  node --env-file=.env.migracion supabase/migrar.mjs\n" +
        "No uses .env.local: apunta al Supabase de desarrollo. Está en DESPLIEGUE.md."
    );
    return 1;
  }
  const cred = credenciales();
  if (!cred) {
    console.error(
      "En .env.migracion faltan SUPABASE_URL y SUPABASE_SERVICE_KEY del proyecto de producción " +
        "(Supabase → Project Settings → API)."
    );
    return 1;
  }
  if (supabaseDeEnvLocal() === cred.url) {
    console.error(
      "SUPABASE_URL de .env.migracion es el mismo que el de .env.local, que es el de desarrollo.\n" +
        "Poné en .env.migracion el del proyecto de producción. No se hizo nada."
    );
    return 1;
  }
  console.log(`Base de destino: ${new URL(cred.url).host}  ← fijate que sea la de producción.\n`);

  await sondear();
  console.log("La base tiene la tabla, la columna version y guardar_varios.\n");

  if (args.deshacer) return deshacerCon(args.deshacer, args.escribir);

  const carpeta = path.join(process.cwd(), "datos");
  if (!existsSync(carpeta)) {
    console.error("No hay carpeta datos/ acá. Corrélo desde la carpeta del proyecto.");
    return 1;
  }
  const { filas: locales, salteadas } = await leerDatos(carpeta);
  for (const s of salteadas) console.log(`  - ${s.coleccion}: ${s.motivo}, no se sube`);
  const remotas = await loQueHay();

  if (args.verificar) {
    const { porColeccion, faltan, distintos } = compararUnoPorUno(locales, remotas);
    console.log(`\n  ${"colección".padEnd(24)}${"iguales".padStart(9)}${"faltan".padStart(8)}${"distintos".padStart(11)}`);
    for (const c of Object.keys(porColeccion).sort()) {
      const r = porColeccion[c];
      console.log(`  ${c.padEnd(24)}${String(r.iguales).padStart(9)}${String(r.faltan).padStart(8)}${String(r.distintos).padStart(11)}`);
    }
    for (const f of faltan) console.log(`  X falta ${f.coleccion}/${f.id}`);
    for (const f of distintos) console.log(`  ≠ distinto ${f.coleccion}/${f.id} (un choque que quedó como en Supabase, o algo que cambió después)`);
    console.log(faltan.length || distintos.length ? "\nHay diferencias." : "\nTodo lo de datos/ está en Supabase, igual.");
    return faltan.length ? 1 : 0;
  }

  const plan = armarPlan(locales, remotas);
  console.log(`\nEn datos/ hay ${locales.length} documentos; en Supabase, ${remotas.length}.\n`);
  mostrarResumen(plan.resumen);
  const sinColeccion = [...args.pisar].filter((c) => !plan.choques.some((f) => f.coleccion === c));
  for (const c of sinColeccion) console.log(`  (--pisar=${c}: esa colección no tiene choques)`);
  for (const c of plan.choques) {
    console.log(
      `  choque ${c.coleccion}/${c.id}` +
        (args.pisar.has(c.coleccion) ? " -> se pisa con lo de datos/" : " -> se deja lo de Supabase")
    );
  }

  if (!args.escribir) {
    console.log(
      "\nNo se escribió nada. Para escribir:\n" +
        "  node --env-file=.env.migracion supabase/migrar.mjs --escribir\n" +
        (plan.choques.length ? "y, si querés que lo de datos/ gane en algún choque, --pisar=coleccion1,coleccion2\n" : "")
    );
    return 0;
  }

  // **Antes de escribir, la copia de lo que había.** Es lo que permite mirar
  // después qué tenía la base, aunque el manifiesto no alcance.
  console.log(`\nCopia previa de Supabase: ${await guardar("antes", { hecho: new Date().toISOString(), filas: remotas })}`);

  const base = Date.now() - 24 * 60 * 60 * 1000;
  const manifiesto = { hecho: new Date().toISOString(), destino: new URL(cred.url).host, insertadas: [], pisadas: [] };
  let rutaDelManifiesto = await guardar("manifiesto", manifiesto);
  const anotar = async () => {
    rutaDelManifiesto = await guardar("manifiesto", manifiesto);
  };

  let aparecieron = 0;
  for (let i = 0; i < plan.nuevas.length; i += TANDA) {
    const tanda = plan.nuevas.slice(i, i + TANDA);
    // ignore-duplicates: si alguien creó la fila entre el plan y ahora, NO se
    // pisa. Lo que vuelve es lo que de verdad se insertó, y solo eso va al
    // manifiesto: deshacer no puede borrar lo que no puso.
    const puestas = await pedir(`${TABLA}?on_conflict=coleccion,id&select=coleccion,id`, {
      method: "POST",
      prefer: "resolution=ignore-duplicates,return=representation",
      body: JSON.stringify(tanda.map((f) => conCreado(f, base))),
    });
    const entraron = new Set((puestas ?? []).map((f) => clave(f.coleccion, f.id)));
    aparecieron += tanda.length - entraron.size;
    manifiesto.insertadas.push(
      ...tanda
        .filter((f) => entraron.has(clave(f.coleccion, f.id)))
        .map(({ coleccion, id, datos }) => ({ coleccion, id, datos }))
    );
    // Después de cada tanda: un corte a mitad deja el manifiesto al día.
    await anotar();
    console.log(`  insertadas ${Math.min(i + TANDA, plan.nuevas.length)}/${plan.nuevas.length}`);
  }

  let cambiaronMientras = 0;
  for (const c of plan.choques.filter((f) => args.pisar.has(f.coleccion))) {
    // Con guarda de versión: si cambió desde el plan, no se pisa.
    const pisadas = await pedir(`${TABLA}?${filtroDe(c)}&version=eq.${c.version}&select=id`, {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify({ datos: c.datos }),
    });
    if (pisadas?.length) {
      manifiesto.pisadas.push({ coleccion: c.coleccion, id: c.id, antes: c.antes, despues: c.datos });
      await anotar();
    } else {
      cambiaronMientras++;
      console.log(`  = ${c.coleccion}/${c.id} cambió desde el plan: no se pisó`);
    }
  }

  // Verificación: se vuelve a leer todo y se compara documento por documento.
  const escritas = [
    ...manifiesto.insertadas,
    ...manifiesto.pisadas.map((p) => ({ coleccion: p.coleccion, id: p.id, datos: p.despues })),
  ];
  const { faltan, distintos } = compararUnoPorUno(escritas, await loQueHay());
  for (const f of [...faltan, ...distintos]) console.error(`  X ${f.coleccion}/${f.id} no quedó como en datos/`);

  console.log(
    `\nListo: ${manifiesto.insertadas.length} insertadas, ${manifiesto.pisadas.length} pisadas` +
      (aparecieron ? `, ${aparecieron} aparecieron entre el plan y la escritura (se dejaron)` : "") +
      (cambiaronMientras ? `, ${cambiaronMientras} choques cambiaron mientras tanto (se dejaron)` : "") +
      `.\nManifiesto para deshacer: ${rutaDelManifiesto}\n` +
      `Diferencias después de escribir: ${faltan.length + distintos.length}.`
  );
  return faltan.length + distintos.length ? 1 : 0;
}

// Corre solo si se lo llama como programa: las pruebas importan las partes de
// arriba sin red y sin tocar nada.
const esElPrograma =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (esElPrograma) {
  try {
    process.exitCode = await principal();
  } catch (e) {
    console.error(`\nSe cortó: ${e instanceof Error ? e.message : e}`);
    console.error("Si ya había escrito algo, está en el manifiesto de migracion/ (el más nuevo).");
    process.exitCode = 1;
  }
}
