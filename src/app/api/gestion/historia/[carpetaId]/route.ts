// Todo lo que pasó en una carpeta, pieza por pieza, para la ventana del tablero.
//
// Es `historiaDeCarpeta` servida por `GET`. Pregunta por los comentarios de
// Drive de cada archivo y es lo más lento de la ventana; como acción hacía
// fila con la lista de piezas, y la lista esperaba a esto para dibujarse. Por
// una ruta salen las dos a la vez. Lo que contesta sale de la misma función
// que la acción (ver `@/admin/datos/lecturas`).

import { cookies } from "next/headers";
import { historiaDeLaCarpeta } from "@/admin/datos/lecturas";
import { quienPideEn, type Puerta } from "@/lib/permisos";
import { enUnPedido } from "@/lib/porPedido";

const sinDetalle = (mensaje: string, codigo: number) =>
  new Response(mensaje, { status: codigo, headers: { "Content-Type": "text/plain" } });

/**
 * A quién sirve esta ruta: las mismas secciones que la acción. El cliente no
 * entra: la historia lleva el nombre de quién del equipo hizo cada cosa.
 */
const PUERTA: Puerta = {
  // «Facturas» entra porque quien solo factura también abre una carpeta: la
  // suya. **Cuál puede abrir cada uno lo decide la lectura**, que mira de qué
  // lado está esa carpeta: con la puerta sola, alguien de Diseño listaba los
  // nombres de las facturas de sus clientes.
  agencia: ["clientes", "tablero", "facturas"],
  cliente: false,
};

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ carpetaId: string }> }
) {
  const { carpetaId } = await ctx.params;

  return enUnPedido(async () => {
    const quien = await quienPideEn(await cookies(), PUERTA);
    if (!quien || quien.tipo !== "agencia") {
      return sinDetalle("No encontrado", 404);
    }
    return Response.json(await historiaDeLaCarpeta(carpetaId, quien.secciones), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}
