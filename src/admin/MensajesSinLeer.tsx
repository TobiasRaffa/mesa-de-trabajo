// Cuántos mensajes del cliente faltan leer, dicho con un globo y un número.
//
// Aparece en dos listas —el tablero y la de clientes— al lado de un nombre que
// ya tiene cosas alrededor: días, vencidos, sin entregar. Ahí «3 mensajes sin
// leer» escrito con todas las letras era lo que más lugar ocupaba, y lo que
// hay que leer es el número. El globo dice de qué es el número sin gastar una
// palabra.
//
// **Y se toca.** Lleva a la conversación de ese cliente, ya abierta: ver que
// hay tres sin leer y tener que ir a Conversaciones a buscar cuál era es el
// paso que el globo vino a ahorrar.
//
// **Es un enlace de verdad.** Fue un trozo de texto con `role="link"` que
// sabía a dónde ir, porque en el tablero vivía adentro del botón que abre al
// cliente y un enlace adentro de un botón es HTML inválido. Pero un botón con
// algo tocable adentro también lo es, y el lector de pantalla lo anunciaba
// como parte del botón. El tablero ahora lo pone **al lado** del botón —el
// `alLado` del plegable—, así que puede ser un `<Link>` común: se abre en otra
// pestaña, se copia, y el teclado lo trata como a cualquier enlace.

import Link from "next/link";
import { IconoMensaje } from "@/ui/Icono";

export function MensajesSinLeer({
  cuantos,
  clienteId,
}: {
  cuantos: number;
  /** De quién son: es a cuya conversación lleva. */
  clienteId: string;
}) {
  if (cuantos <= 0) return null;

  const dice = `${cuantos} ${cuantos === 1 ? "mensaje sin leer" : "mensajes sin leer"}`;

  return (
    <Link
      href={`/gestion/chats?abrir=${encodeURIComponent(clienteId)}`}
      aria-label={`${dice}: abrir la conversación`}
      title={dice}
      // **Chico a la vista, grande al dedo.** El globo mide unos 20 píxeles y
      // así tiene que verse, pero tocarlo con el dedo pide 44: el `after`
      // agranda lo que se toca sin correr nada de lo que hay alrededor.
      className="relative inline-flex shrink-0 items-center gap-1 bg-acento px-1.5 py-0.5 text-micro font-extrabold text-white
                 transition-colors after:absolute after:-inset-3 after:content-[''] hover:bg-acento/85
                 focus-visible:outline-2 focus-visible:outline-tinta"
    >
      <IconoMensaje className="h-[1.2em] w-[1.2em]" />
      <span className="cifras leading-none">{cuantos}</span>
    </Link>
  );
}
