// Cuándo salió cada persona por última vez.
//
// **«Salir» tiene que cerrar de verdad.** La galleta de gestión no guarda nada
// en el servidor: borrarla del navegador no servía si alguien se la había
// copiado antes, que seguía entrando hasta siete días. Con esto, una galleta
// emitida antes de la última salida de esa persona ya no abre nada.
//
// Cierra todas sus sesiones, no solo la de este navegador: es lo que se espera
// de «salir» cuando hay una duda, y en una agencia chica volver a entrar en el
// teléfono cuesta poco.

import { coleccion } from "@/lib/almacen";

const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const almacen = coleccion<number>("salidas", esNumero);

/** Salió: lo que se haya abierto antes de este momento deja de valer. */
export async function anotarSalida(personaId: string): Promise<void> {
  await almacen.guardar(personaId, Date.now());
}

/** Desde cuándo valen sus sesiones, en milisegundos. Cero si nunca salió. */
export async function salioEl(personaId: string): Promise<number> {
  return (await almacen.uno(personaId)) ?? 0;
}
