// Qué almacén se usa. **Esta es la línea que cambia al mudarse.**
//
// No hace falta elegir a mano: si están las dos variables de Supabase, se usa
// Supabase; si no, los archivos. Así la misma compilación corre en la
// computadora sin configurar nada y en internet con las variables puestas, y
// nadie tiene que acordarse de cambiar un interruptor antes de desplegar
// —que es exactamente el paso que se olvida—.
//
// **Con dos excepciones, que son frenos y no preferencias** (las reglas
// enteras están en `eleccion.ts`):
//
//   - **En Netlify, sin Supabase, la aplicación no arranca.** Guardar en
//     archivos ahí no funciona: el disco es de solo lectura y se borra en cada
//     despliegue. Sin el freno, el despliegue saldría verde, la aplicación
//     abriría, y cada cosa que la agencia cargara se perdería sin un solo
//     error —la peor forma de fallar que hay: la silenciosa—.
//   - **En modo producción, los archivos hay que pedirlos** con
//     `ALMACEN=archivos`. Un `next start` que perdió las variables de Supabase
//     abría con una carpeta `datos/` vacía en vez de la base de verdad.
//
// **Se decide al cargar este archivo**, y eso es a propósito: pasa al compilar
// (cuando todavía no hay nadie usándola) y otra vez al arrancar el servidor,
// antes del primer pedido. El freno de antes miraba `NETLIFY`, que en
// ejecución no existe, y por eso solo actuaba al compilar.

import type { Almacen } from "@/lib/almacen/contrato";
import { enArchivos } from "@/lib/almacen/enArchivos";
import { enSupabase, supabaseConfigurado } from "@/lib/almacen/enSupabase";
import { elegirAlmacen } from "@/lib/almacen/eleccion";

export type { Coleccion, Documento } from "@/lib/almacen/contrato";
export { supabaseConfigurado };

/** Dónde se guarda, en palabras. Para la pantalla de diagnóstico. */
export const dondeSeGuarda = elegirAlmacen();

const elegido: Almacen = dondeSeGuarda === "Supabase" ? enSupabase : enArchivos;

export const coleccion = elegido.coleccion.bind(elegido);
export const documento = elegido.documento.bind(elegido);
