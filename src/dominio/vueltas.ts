// Cuántas vueltas de revisión entran en el presupuesto.
//
// **Se negocia por cliente, y por eso dejó de ser una constante.** Era un
// número fijo para toda la agencia, y en la práctica no es así: con una cuenta
// grande se acuerdan cinco, con un trabajo chico una. Lo que no cambia es
// cuántas se asumen cuando nadie acordó nada.
//
// **No se congela por pieza, y es una decisión.** Si mañana se renegocia con
// un cliente, vale para lo que está en curso: guardar el número adentro de cada
// pieza dejaría trabajos con un presupuesto viejo que nadie podría explicar
// —«¿por qué esta tiene dos y aquella tres, si acordamos lo mismo?»—. El precio
// es que bajar el número puede dejar a alguien sin vueltas de golpe; se ve en
// la pantalla y es la verdad del acuerdo nuevo.
//
// Está acá y no en `lib/` porque el portal lo dibuja en el navegador, igual que
// `dias.ts`. Este archivo no importa nada.

/**
 * Las que se asumen cuando con ese cliente no se acordó otra cosa.
 *
 * Tres: la primera pasada, una corrección y una de ajuste. Con menos, pedir un
 * cambio de tipografía ya deja al cliente negociando una vuelta extra; con más,
 * el presupuesto deja de significar algo.
 */
export const VUELTAS_POR_OMISION = 3;

/** Lo que se ofrece en el desplegable. */
export const VUELTAS_POSIBLES = Array.from({ length: 11 }, (_, i) => i);

export function vueltasValidas(vueltas: unknown): vueltas is number {
  return (
    typeof vueltas === "number" &&
    Number.isInteger(vueltas) &&
    vueltas >= 0 &&
    vueltas <= 10
  );
}

/**
 * Las que corren para un cliente: las suyas, si no las de siempre.
 *
 * **Cero es un número válido y no es «sin configurar».** Hay trabajos que se
 * entregan sin vueltas incluidas —una entrega final, un archivo que solo se
 * aprueba—, así que `0` tiene que poder guardarse y distinguirse de «no se
 * acordó nada», que es `undefined`.
 */
export function vueltasQueCorren(delCliente: number | undefined): number {
  return vueltasValidas(delCliente) ? delCliente : VUELTAS_POR_OMISION;
}
