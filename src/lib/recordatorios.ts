// Los avisos que dispara el calendario y no una persona.
//
// Una pieza entregada tiene un plazo. A mitad del plazo, si el cliente todavía
// no decidió, conviene que el equipo lo sepa —es cuando escribirle sirve—; y
// cuando se cumple, también. Nadie aprieta un botón para eso: lo que hay es
// una fecha que pasó.
//
// **No hay un reloj corriendo.** En internet la aplicación no tiene un proceso
// vivo que mire la hora: cada pedido arranca y termina. Así que se revisa en
// dos momentos: cuando alguien abre el tablero, y todas las mañanas a las 8,
// con la tarea programada de Netlify (`netlify/functions/tarea-diaria.mjs`),
// para que un fin de semana sin nadie mirando no demore el aviso hasta el
// lunes. Un aviso puede llegar horas tarde; nunca dos veces.
//
// **Nunca dos veces** es lo que guarda este archivo: cada aviso queda anotado
// con la pieza, la entrega y de qué clase fue, y con eso anotado no vuelve a
// salir. Una entrega nueva de la misma pieza es otra entrega, y avisa de nuevo.

import { avisar } from "@/lib/avisar";
import type { ClaseDeAviso } from "@/lib/avisos";
import { calcularAviso, medianocheDeHoy } from "@/lib/fechas";
// Las marcas viven aparte para que `piezas.ts` las pueda mudar sin importar
// `avisar`: ver `marcasDeRecordatorios.ts`.
import {
  barrerMarcasViejas,
  marcas as almacen,
  VIDA_DE_UNA_MARCA_MS,
} from "@/lib/marcasDeRecordatorios";

/** Las dos clases que salen de acá, y de ningún otro lado. */
export type ClaseDeRecordatorio = Extract<ClaseDeAviso, "por_vencer" | "vencio">;

export type PiezaConPlazo = {
  piezaId: string;
  /** El nombre para el aviso: «la v2 de stickers». */
  detalle: string;
  /** Cuándo se entregó, ISO. Sin esto no corre ningún plazo. */
  entregadaEl?: string;
  /** Los días de revisión que corren para esta pieza. */
  dias: number;
  /** Cuándo vence, ya calculado. */
  vence: Date | null;
  /** El cliente todavía no decidió: entregada o en revisión, sin enviar. */
  esperandoAlCliente: boolean;
};

export type DondeEsta = {
  clienteId: string;
  cliente: string;
  carpetaId: string;
  carpeta: string;
};

/**
 * Qué recordatorio le toca a una pieza en este momento, si alguno.
 *
 * Puro, para poder probarlo: `vencio` si el plazo pasó; `por_vencer` si pasó
 * la mitad; nada si no se entregó, si el cliente ya decidió, o si todavía es
 * temprano.
 */
export function recordatorioQueToca(
  pieza: PiezaConPlazo,
  ahora = new Date()
): ClaseDeRecordatorio | null {
  if (!pieza.esperandoAlCliente || !pieza.entregadaEl || !pieza.vence) return null;

  const entregada = new Date(pieza.entregadaEl);
  if (Number.isNaN(entregada.getTime())) return null;

  // **Una entrega de hace más de noventa días ya no avisa.** Un «se cumplió el
  // plazo» de hace tres meses no le sirve a nadie, y es lo que permite borrar
  // las marcas viejas sin que el aviso vuelva a salir (ver
  // `VIDA_DE_UNA_MARCA_MS`).
  if (ahora.getTime() - entregada.getTime() > VIDA_DE_UNA_MARCA_MS) return null;

  // **Vencido es desde el día siguiente, contado en Buenos Aires.** Comparaba
  // instantes: el aviso de que se cumplió el plazo salía a la hora exacta de
  // la entrega, mientras el tablero y el portal todavía decían «vence hoy», y
  // la agencia salía a apurar a un cliente al que le quedaba el resto del día.
  if (pieza.vence.getTime() < medianocheDeHoy(ahora).getTime()) return "vencio";
  if (calcularAviso(entregada, pieza.dias).getTime() <= ahora.getTime()) return "por_vencer";
  return null;
}

// La pieza va primero en la clave: `mudarRecordatorios` busca por ese
// comienzo cuando la pieza cambia de identidad.
const clave = (pieza: PiezaConPlazo, clase: ClaseDeRecordatorio) =>
  `${pieza.piezaId}::${pieza.entregadaEl}::${clase}`;

/**
 * Manda el recordatorio que le toque a la pieza, si no salió ya.
 *
 * Devuelve qué mandó, o `null` si no había nada que mandar. Cualquier error
 * se traga: un recordatorio que no sale no puede tirar abajo el tablero.
 */
export async function recordarSiHaceFalta(
  pieza: PiezaConPlazo,
  donde: DondeEsta,
  ahora = new Date()
): Promise<ClaseDeRecordatorio | null> {
  const clase = recordatorioQueToca(pieza, ahora);
  if (!clase) return null;

  try {
    const id = clave(pieza, clase);

    // **Si ya salió, no se escribe nada.** Se pedía el lugar con `cambiar`
    // también cuando ya estaba tomado, que es casi siempre: el tablero se
    // abre muchas veces por día y cada vez pasaba por acá con cada pieza
    // vencida, y en Supabase cada `cambiar` es leer **y** escribir. Mirar
    // primero es solo leer. No cambia quién gana: si dos lo ven libre a la
    // vez, decide el `cambiar` de abajo, igual que antes.
    if ((await almacen.uno(id)) !== undefined) return null;

    // **El lugar se pide con `cambiar`, que es la única primitiva atómica.**
    // Era `uno()` y después `guardar()`: dos personas abriendo el tablero a la
    // misma hora leían las dos «no está», escribían las dos, y al cliente le
    // llegaban dos correos iguales. Con `cambiar` gana uno solo, y se reconoce
    // porque le devuelven la marca que escribió él.
    // El que gana es el que encontró el lugar vacío. La marca se mira adentro
    // del `cambiar` y no comparando lo que quedó: dos pedidos del mismo
    // instante escriben la misma fecha, y entonces los dos creerían haber
    // ganado. `como` puede correr más de una vez, y la última es la que queda,
    // así que esta bandera vale por el intento que ganó.
    let loPuseYo = false;
    await almacen.cambiar(id, (habia) => {
      loPuseYo = habia === undefined;
      return habia ?? { cuando: ahora.toISOString() };
    });
    if (!loPuseYo) return null;

    // **Si no llegó a nadie, la marca se borra.** `avisar` contesta que sí
    // cuando salió el correo aunque después no se haya podido anotar: ese
    // correo ya está en la bandeja de alguien, y liberar la marca lo mandaba
    // otra vez en la próxima carga.
    //
    // **Si no quedó anotado, la marca se borra.** Anotarlo antes de mandarlo
    // lo dejaba dado por enviado para siempre —la clave ya estaba tomada— y el
    // aviso de que algo venció no se volvía a intentar nunca. Se mira lo que
    // contesta `avisar` y no si lanzó: `avisar` nunca lanza, así que un
    // `catch` acá no corría jamás.
    // Con la pieza, para que le llegue a quien la lleva si tiene a alguien
    // puesto, y no solo a quien lleva la carpeta.
    if (!(await avisar({ clase, ...donde, detalle: pieza.detalle, piezaId: pieza.piezaId }))) {
      await almacen.borrar(id).catch(() => undefined);
      return null;
    }

    // Acá es donde la colección crece —se acaba de escribir una marca—, así
    // que acá se poda, de vez en cuando. Con el `ahora` de este aviso y no con
    // el reloj: es el mismo tiempo con el que se decidió qué avisar.
    await barrerMarcasViejas(ahora.getTime());
    return clase;
  } catch (error) {
    // **Tragado, pero no en silencio.** Un recordatorio que no sale no puede
    // tirar abajo el tablero; pero sin esta línea, una base que no contesta
    // se veía como «no había nada que avisar», y el aviso de un plazo vencido
    // no salía nunca sin que nadie supiera por qué.
    console.error(`[recordatorios] No se pudo mandar «${clase}» de ${pieza.piezaId}:`, error);
    return null;
  }
}
