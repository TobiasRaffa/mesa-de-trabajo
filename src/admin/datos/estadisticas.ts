// Cómo viene una cuenta, en números.
//
// Lo que se pregunta al presupuestar o al discutir con un cliente: cuántas
// piezas, cuántas vueltas por pieza, cuántas revisiones de más, cuánto tarda
// en decidir. Sale de la misma historia que ve el árbol; acá se cuenta.

import { esCarpetaReservada } from "@/lib/ajustes";
import { sigueEnJuego } from "@/dominio/pieza";
import { subcarpetasDe } from "@/lib/google";
import { estadosDe, type EstadoDePieza } from "@/lib/piezas";
import { trabajosDeLaCarpeta } from "@/lib/trabajos";
import { conSusArchivos } from "@/lib/versiones";

export type Estadisticas = {
  piezas: number;
  aprobadas: number;
  enJuego: number;
  /** Cuántas vueltas por pieza, en promedio. Una pieza sin vueltas tiene 1. */
  vueltasPromedio: number;
  /** Cuántas piezas necesitaron más de dos vueltas. */
  conMasDeDosVueltas: number;
  /** Revisiones adicionales habilitadas, en total. */
  revisionesExtra: number;
  /**
   * Cuántos días tarda el cliente en decidir, en promedio, desde que se le
   * entrega hasta que aprueba o pide cambios. `null` si nunca decidió.
   */
  diasParaDecidir: number | null;
};

/** Hasta dónde se baja. La misma que el tablero. */
const HONDURA = 3;

export async function estadisticasDe(clienteId: string): Promise<Estadisticas> {
  const piezas: Array<{ vueltas: number; estado: EstadoDePieza }> = [];
  // **Las sueltas en la carpeta del cliente también son piezas.** Se bajaba
  // solo por las subcarpetas, así que lo que la agencia deja en la raíz —el
  // árbol, el tablero y el portal lo muestran— no existía para estos números.
  await Promise.all([piezasDe(clienteId, piezas), juntar(clienteId, 0, piezas)]);
  return contar(piezas);
}

/** Las piezas de una carpeta, sin bajar. */
async function piezasDe(
  carpetaId: string,
  salida: Array<{ vueltas: number; estado: EstadoDePieza }>
): Promise<void> {
  try {
    const agrupadas = (await trabajosDeLaCarpeta(carpetaId)).agrupadas;
    const conArchivos = conSusArchivos(carpetaId, agrupadas);
    const estados = await estadosDe(carpetaId, conArchivos);
    agrupadas.forEach((pieza, i) => {
      salida.push({ vueltas: pieza.versiones.length, estado: estados[conArchivos[i].id] });
    });
  } catch {
    // Una carpeta ilegible no anula la cuenta de las demás.
  }
}

async function juntar(
  carpetaId: string,
  hondura: number,
  salida: Array<{ vueltas: number; estado: EstadoDePieza }>
): Promise<void> {
  if (hondura >= HONDURA) return;

  const carpetas = (await subcarpetasDe(carpetaId).catch(() => [])).filter(
    (c) => !esCarpetaReservada(c.name)
  );

  // **En paralelo, no una carpeta por vez.** Cada carpeta es un par de viajes a
  // Drive de un par de décimas, independientes entre sí; esperarlos en fila
  // hacía que la cuenta tardara la **suma** de todos —varios segundos en un
  // cliente con muchas carpetas— cuando puede tardar lo que el más lento. El
  // orden en `salida` deja de ser el del árbol, pero `contar` solo suma y
  // promedia: el orden no cambia ningún número. Empujar a un arreglo desde
  // varias ramas es seguro acá: `push` es sincrónico y no se entrelaza.
  await Promise.all(
    carpetas.map((carpeta) =>
      Promise.all([piezasDe(carpeta.id, salida), juntar(carpeta.id, hondura + 1, salida)])
    )
  );
}

/** Puro, para poder probarlo con piezas inventadas. */
export function contar(
  piezas: Array<{ vueltas: number; estado: EstadoDePieza }>
): Estadisticas {
  const decisiones: number[] = [];
  for (const { estado } of piezas) {
    for (const dias of diasHastaDecidir(estado)) decisiones.push(dias);
  }

  const promedio = (xs: number[]) =>
    xs.length === 0 ? 0 : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;

  return {
    piezas: piezas.length,
    aprobadas: piezas.filter((p) => p.estado.estado === "final").length,
    enJuego: piezas.filter((p) => sigueEnJuego(p.estado.estado)).length,
    vueltasPromedio: promedio(piezas.map((p) => Math.max(1, p.vueltas))),
    conMasDeDosVueltas: piezas.filter((p) => p.vueltas > 2).length,
    revisionesExtra: piezas.reduce((n, p) => n + p.estado.rondasExtra, 0),
    diasParaDecidir: decisiones.length === 0 ? null : promedio(decisiones),
  };
}

/**
 * Cuántos días pasaron entre cada entrega y la decisión que le siguió.
 *
 * Se mira la historia en orden: una «entregada» abre el reloj; la primera
 * «aprobada» o «cambios pedidos» que viene después lo cierra. Una entrega
 * sin decisión todavía no cuenta.
 */
function diasHastaDecidir(estado: EstadoDePieza): number[] {
  const salida: number[] = [];
  let desde: number | null = null;
  const DIA = 24 * 60 * 60 * 1000;

  for (const hito of estado.historia) {
    const momento = new Date(hito.cuando).getTime();
    if (Number.isNaN(momento)) continue;

    if (hito.que === "entregada" || hito.que === "reabierta_por_agencia") {
      desde = momento;
    } else if (desde !== null && (hito.que === "aprobada" || hito.que === "cambios_pedidos")) {
      salida.push(Math.max(0, (momento - desde) / DIA));
      desde = null;
    }
  }
  return salida;
}
