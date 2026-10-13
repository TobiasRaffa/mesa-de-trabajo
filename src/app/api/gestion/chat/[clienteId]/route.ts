// Los mensajes de un cliente, para el chat de gestión.
//
// Es `traerConversacion` servida por `GET`. El chat abierto pregunta cada seis
// segundos, y como acción cada pregunta hacía fila con todo lo demás que la
// persona tocara: mandar un mensaje, entregar, abrir una carpeta esperaban a
// que volviera la vuelta del reloj. Las rutas no hacen fila.
//
// **No es la del portal.** `/api/conversacion` es del cliente y pide su
// galleta; esta es del otro lado del mostrador y pide la de la agencia, con
// las mismas secciones que la acción y el mismo «¿este cliente es tuyo?»:
// sale de la misma función (ver `@/admin/datos/lecturas`).

import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { conversacionDeMiCliente } from "@/admin/datos/lecturas";
import { quienPideEn, type Puerta } from "@/lib/permisos";
import { enUnPedido } from "@/lib/porPedido";

const sinDetalle = (mensaje: string, codigo: number) =>
  new Response(mensaje, { status: codigo, headers: { "Content-Type": "text/plain" } });

/**
 * A quién sirve esta ruta: Clientes —el chat de la ficha— y Conversaciones,
 * igual que la acción. El cliente no entra: tiene su propia ruta.
 */
const PUERTA: Puerta = { agencia: ["clientes", "conversaciones"], cliente: false };

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ clienteId: string }> }
) {
  const { clienteId } = await ctx.params;
  const entera = req.nextUrl.searchParams.get("entera") === "si";

  return enUnPedido(async () => {
    // El cliente puede estar apagado y su chat se sigue leyendo desde la ficha,
    // así que no alcanza con las raíces de quien pide (que son las de los
    // habilitados): «¿es tuyo?» lo contesta la lectura, como en la acción.
    if (!(await quienPideEn(await cookies(), PUERTA))) {
      return sinDetalle("No encontrado", 404);
    }
    return Response.json(await conversacionDeMiCliente(clienteId, entera), {
      // Una conversación no se cachea: el sentido de preguntar es enterarse
      // de lo último.
      headers: { "Cache-Control": "no-store" },
    });
  });
}
