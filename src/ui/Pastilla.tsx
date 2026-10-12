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

import type { ReactNode } from "react";

type Tono = "tinta" | "espera" | "lima" | "hueco";

const TONOS: Record<Tono, string> = {
  tinta: "bg-tinta text-lienzo",
  espera: "bg-espera-tenue text-espera",
  lima: "bg-lima text-tinta",
  hueco: "bg-hueco text-apagado",
};

export function Pastilla({ tono = "tinta", children }: { tono?: Tono; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 font-mono text-micro font-bold uppercase tracking-wider ${TONOS[tono]}`}
    >
      {children}
    </span>
  );
}
