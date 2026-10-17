// Lo que hay dentro de una carpeta, para el árbol y la ventana del tablero.
//
// Es `abrirCarpeta` servida por `GET`, y por una sola razón: **las acciones de
// servidor van de a una por navegador**. La ventana del tablero pedía la lista
// de piezas y la historia de la carpeta como dos acciones, y la lista —que es
// lo que se mira primero— esperaba en fila detrás de la historia, que es lo
// lento. Las rutas no hacen fila. Lo que contesta sale de la misma función que
// la acción (ver `@/admin/datos/lecturas`), así que las dos dicen lo mismo.

import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { contenidoDeMiCarpeta } from "@/admin/datos/lecturas";
import { DIAS_POR_OMISION, diasValidos } from "@/lib/dias";
import { quienPideEn, type Puerta } from "@/lib/permisos";
import { enUnPedido } from "@/lib/porPedido";

const sinDetalle = (mensaje: string, codigo: number) =>
  new Response(mensaje, { status: codigo, headers: { "Content-Type": "text/plain" } });

/**
 * A quién sirve esta ruta: las mismas secciones que la acción —el árbol de
 * Clientes y la ventana del Tablero—. El cliente no entra: lo suyo lo ve en su
 * portal, recortado a lo visible, y esto es todo lo que ve la agencia.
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
  req: NextRequest,
  ctx: { params: Promise<{ carpetaId: string }> }
) {
  const { carpetaId } = await ctx.params;

  return enUnPedido(async () => {
    // Igual que las otras rutas: si no corresponde, como si no existiera.
    const quien = await quienPideEn(await cookies(), PUERTA);
    if (!quien || quien.tipo !== "agencia") {
      return sinDetalle("No encontrado", 404);
    }

    // Lo que corre arriba, para que baje a lo de adentro. Es lo mismo que la
    // acción recibe del navegador, y sirve solo para dibujar: no se guarda.
    const pedidos = Number(req.nextUrl.searchParams.get("dias"));
    const responsable = req.nextUrl.searchParams.get("responsable") || null;
    const heredado = {
      dias: diasValidos(pedidos) ? pedidos : DIAS_POR_OMISION,
      responsable,
    };

    return Response.json(await contenidoDeMiCarpeta(carpetaId, heredado, quien.secciones), {
      // Lo de adentro de una carpeta cambia con cada entrega: siempre lo último.
      headers: { "Cache-Control": "no-store" },
    });
  });
}
