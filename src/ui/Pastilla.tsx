// Una pastilla: un rótulo corto, de color, en monoespaciada y versalitas.
//
// **Existe porque «Oculta» se dibujaba de dos maneras.** En el renglón del
// tablero era un rectángulo recto y apretado; en la ventana del trabajo, una
// pastilla redonda como las de estado. La misma palabra sobre la misma pieza,
// con dos formas según la pantalla, se lee como dos cosas distintas.
//
// Tiene exactamente la forma de `<Estado>`, que es la pastilla que más se ve:
// lo que no es un estado pero va al lado de uno tiene que parecer de la misma
// familia, no de otra mano.

//
// Tiene un solo tono, tinta, porque es el único que se usa: los otros que
// tuvo no los pedía ninguna pantalla. Si un día hace falta otro, se agrega
// cuando aparezca quién lo use.

import type { ReactNode } from "react";

export function Pastilla({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-tinta px-2.5 py-1 font-mono text-micro font-bold uppercase tracking-wider text-lienzo">
      {children}
    </span>
  );
}
