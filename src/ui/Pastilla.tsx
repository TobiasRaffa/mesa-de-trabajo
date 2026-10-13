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
// **Un tono por lo que dice, una sola forma.** Tuvo uno solo, tinta, hasta
// que en el árbol aparecieron al lado de «Sin acceso» y «Oculta» los otros
// rótulos —«Falta la clave», «Reservada», «Calendario», las alertas de un
// archivo— dibujados cada uno como un rectángulo recto con otra letra. En el
// mismo renglón, dos formas se leen como de dos manos. El color dice qué tipo
// de cosa es; la forma, que son de la misma familia.

import type { ReactNode } from "react";

const TONOS = {
  tinta: "bg-tinta text-lienzo",
  /** Algo que falta hacer, como la clave de un cliente. */
  espera: "bg-espera-borde text-tinta",
  /** Algo raro que hay que mirar: un nombre repetido, una vuelta atrasada. */
  alerta: "bg-alerta-tenue text-alerta",
  /** Un dato, sin urgencia: reservada, en finales. */
  apagado: "bg-hueco text-apagado",
  /** Un modo prendido, como el calendario de una carpeta. */
  acento: "bg-acento-tenue text-acento",
} as const;

export function Pastilla({
  children,
  tono = "tinta",
}: {
  children: ReactNode;
  tono?: keyof typeof TONOS;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 font-mono text-micro font-bold uppercase tracking-wider ${TONOS[tono]}`}
    >
      {children}
    </span>
  );
}
