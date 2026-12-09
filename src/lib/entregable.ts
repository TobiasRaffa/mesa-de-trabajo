// Qué piezas puede llegar a ver el cliente, y por eso se pueden entregar.
//
// **Entregar algo que el cliente no ve es mentirle a los dos lados.** El
// portal solo muestra las piezas que no están escondidas y que tienen alguna
// vuelta que se pueda mirar —una imagen o un PDF—; gestión entregaba todo lo
// que hubiera en la carpeta. Un `.ai` de trabajo o una pieza escondida
// quedaban «entregadas»: le arrancaba el plazo, le salían recordatorios y el
// mensaje decía «2 piezas» cuando el cliente veía una.
//
// La regla vive acá y no en el portal ni en gestión porque es **una sola**:
// escrita en dos lados, el día que el portal empiece a mostrar videos gestión
// seguiría sin entregarlos, o al revés.

/** Solo se muestran las imágenes y los PDF: el resto no se puede revisar. */
export const MOSTRABLES = /^(image\/|application\/pdf$)/;

export function esMostrable(mimeType: string | undefined): boolean {
  return MOSTRABLES.test(mimeType ?? "");
}

/** Lo justo de una pieza para contestar: sus vueltas, con su archivo. */
type PiezaConVueltas = {
  versiones: ReadonlyArray<{ archivo: { id: string; mimeType?: string } }>;
};

/**
 * Si el cliente puede ver esta pieza en su portal, y por eso tiene sentido
 * entregársela.
 *
 * **Si alguna vuelta está escondida, la pieza entera queda afuera**, que es
 * como la tratan el portal y el árbol de gestión: esconder apaga los archivos
 * que había en ese momento, y la V2 subida después no la vuelve visible.
 */
export function esEntregable(
  pieza: PiezaConVueltas,
  /** Lo escondido: un conjunto, o cualquier cosa que conteste «¿está este?». */
  escondidos: { has(id: string): boolean }
): boolean {
  return (
    pieza.versiones.some((v) => esMostrable(v.archivo.mimeType)) &&
    !pieza.versiones.some((v) => escondidos.has(v.archivo.id))
  );
}
