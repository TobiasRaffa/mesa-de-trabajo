// Lo que se le pide a una contraseña del equipo.
//
// **Está acá y no en `lib/claves.ts` por la misma razón que `dias.ts` está
// separado de `plazos.ts`**: el campo donde se escribe corre en el navegador, y
// aquel módulo deriva huellas con `node:crypto` y lee el almacén. Importarlo
// desde una pantalla arrastra el servidor entero al paquete del cliente y rompe
// la compilación, con un mensaje que no nombra al culpable.

/**
 * El largo mínimo de una contraseña.
 *
 * Ocho caracteres, y nada más. Pedir mayúsculas, números y símbolos hace que la
 * gente escriba «Estudio1!» y lo pegue en un papel pegado al monitor; lo que de
 * verdad la hace fuerte es que sea larga, y eso no se puede exigir sin que
 * alguien la anote.
 */
export const LARGO_MINIMO_DE_CLAVE = 8;

/**
 * Deja un tag comparable: sin acentos, sin mayúsculas, sin espacios de más.
 *
 * Lo escribe una persona a mano, en un teléfono, probablemente apurada.
 * «Café Otoño», «cafe otono» y «  CAFÉ  OTOÑO » tienen que ser el mismo tag,
 * porque para quien lo escribe lo son.
 */
export function normalizarTag(tag: string): string {
  // El rango de acentos se arma desde un texto con escapes y no se escribe
  // tal cual: escrito, es invisible en el fuente y cualquier herramienta que
  // toque el archivo se lo puede comer sin que nada avise. Ya paso una vez.
  const ACENTOS = new RegExp("[\u0300-\u036f]", "g");
  return tag
    .normalize("NFD")
    .replace(ACENTOS, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Cuántas letras tiene que tener, como mínimo, la clave de un cliente.
 *
 * Se mide **después de normalizar**: «a    b» parecía tener seis y era «a b».
 * Y vale también al entrar, no solo al guardar: una clave de antes, más corta,
 * seguía abriendo el portal aunque ya no se pudiera poner.
 */
export const LARGO_MINIMO_DEL_TAG = 6;

/**
 * El largo máximo. Se rechaza, no se corta: cortarla al guardar dejaba afuera
 * a quien escribía la clave entera.
 */
export const LARGO_MAXIMO_DEL_TAG = 60;

/** Si esta clave de cliente sirve: ni muy corta ni muy larga. */
export function tagValido(tag: string): boolean {
  return (
    normalizarTag(tag).length >= LARGO_MINIMO_DEL_TAG &&
    tag.trim().length <= LARGO_MAXIMO_DEL_TAG
  );
}
