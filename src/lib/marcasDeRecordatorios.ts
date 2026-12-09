// Las marcas de «este recordatorio ya salió».
//
// Viven aparte de `recordatorios.ts` por una sola razón: `piezas.ts` las tiene
// que mudar cuando una pieza cambia de identidad, y `recordatorios.ts` importa
// `avisar`, que arrastra los permisos, la sesión y el equipo. Meter todo eso
// adentro de `piezas.ts` para mover unas fechas era pagar mucho por poco.

import { coleccion } from "@/lib/almacen";

export type Marca = { cuando: string };

const esMarca = (v: unknown): v is Marca =>
  Boolean(v) && typeof v === "object" && typeof (v as Marca).cuando === "string";

export const marcas = coleccion<Marca>("recordatorios", esMarca);

/** Lo que va después de la pieza en la clave: `<entregadaEl>::<clase>`. */
const COLA = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z::(por_vencer|vencio)$/;

/**
 * Pasa las marcas de una pieza a su nombre nuevo.
 *
 * **Sin esto, mudar de identidad mandaba los recordatorios otra vez.** La
 * marca se guarda con la clave `pieza::entregadaEl::clase`, y cuando la ficha
 * se muda —un cambio de extensión, un archivo movido de carpeta— la pieza pasa
 * a llamarse distinto: la clave ya no encontraba la marca y el «se cumplió el
 * plazo» le llegaba al equipo por segunda vez. Se muda junto con el plazo, el
 * responsable y la fecha de publicación, por lo mismo.
 *
 * Primero se escribe la nueva y después se borra la vieja: si algo se corta
 * en el medio queda una marca de más, que no hace daño; al revés, quedaría
 * ninguna y el aviso saldría dos veces.
 */
export async function mudarRecordatorios(viejo: string, nuevo: string): Promise<void> {
  if (viejo === nuevo) return;
  const prefijo = `${viejo}::`;
  const deAntes = await marcas.losQueEmpiezanCon(prefijo);

  await Promise.all(
    Object.entries(deAntes).map(async ([clave, marca]) => {
      const cola = clave.slice(prefijo.length);
      // Una pieza cuyo nombre empieza igual que este no es esta pieza: solo
      // se muda lo que después del nombre tiene forma de fecha y clase.
      if (!COLA.test(cola)) return;
      await marcas.cambiar(`${nuevo}::${cola}`, (habia) => habia ?? marca);
      await marcas.borrar(clave);
    })
  );
}

/**
 * Cuánto se guarda una marca: noventa días.
 *
 * **La colección crecía para siempre**: una marca por pieza, por entrega y por
 * clase, y ninguna se borraba. Tirar una marca es seguro solo si ese aviso ya
 * no puede volver a salir, y eso lo garantiza `recordatorioQueToca`: una
 * entrega de hace más de esto ya no avisa. Como la marca se escribe siempre
 * después de la entrega (`cuando` ≥ `entregadaEl`), una marca más vieja que
 * esto es de una entrega que tampoco avisa: borrarla no manda nada dos veces.
 */
export const VIDA_DE_UNA_MARCA_MS = 90 * 24 * 60 * 60 * 1000;

/** Una de cada tantas escrituras barre: barrer en cada una costaba leer la colección entera. */
const BARRER_CADA = 20;
/** Y de a pocas por vez, para que ningún aviso cargue con una limpieza grande. */
const BARRER_HASTA = 50;

/**
 * Borra las marcas de más de noventa días, de a poco y de vez en cuando.
 *
 * Igual que los frenos (`frenos.ts`): se barre **del lado que escribe**, que
 * es el único por el que la colección crece, y al azar, para que el costo de
 * leerla entera se reparta. Es limpieza: si falla, se registra y no pasa nada,
 * la próxima la hace.
 */
export async function barrerMarcasViejas(
  ahora = Date.now(),
  azar: () => number = Math.random
): Promise<number> {
  if (azar() * BARRER_CADA >= 1) return 0;
  try {
    const todas = await marcas.todo();
    const viejas = Object.entries(todas)
      .filter(([, marca]) => {
        const cuando = Date.parse(marca.cuando);
        return Number.isFinite(cuando) && ahora - cuando > VIDA_DE_UNA_MARCA_MS;
      })
      .slice(0, BARRER_HASTA)
      .map(([clave]) => clave);
    for (const clave of viejas) await marcas.borrar(clave);
    return viejas.length;
  } catch (error) {
    console.warn("[recordatorios] No se pudieron barrer las marcas viejas:", error);
    return 0;
  }
}
