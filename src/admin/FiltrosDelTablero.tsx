"use client";

// Con qué recortar el tablero.
//
// **Filtra, no busca.** Un buscador contesta «dónde está esto»; estos filtros
// contestan «qué me toca a mí», «qué está vencido», «qué no está viendo el
// cliente». Son las tres preguntas que en la agencia se hacen en voz alta, y
// cada una tenía como única respuesta abrir todo y mirar.
//
// **Todo pasa en el navegador.** El tablero ya trajo sus trabajos; recortar la
// lista no necesita volver al servidor, y así el filtro se siente instantáneo
// en una pantalla que tarda un segundo en cargar.
//
// Lo que se filtra son **trabajos**, no clientes: un cliente sigue apareciendo
// mientras le quede algo que pase el filtro, con solo eso adentro.

import { useState } from "react";
import type { CarpetaEnElTablero } from "@/admin/datos/tablero";
import type { DelEquipo } from "@/lib/equipo";

export type Filtros = {
  /**
   * El **identificador** de quien lo lleva, o `null` para todos.
   *
   * **Era el nombre, y eso se rompía de dos maneras.** Dos personas con el
   * mismo nombre de pila compartían filtro —en una agencia chica es raro, pero
   * «Nari» y «Nari B.» no lo son—, y quien se corregía el nombre se quedaba sin
   * su propio filtro puesto hasta recargar. El identificador ya venía en los
   * datos del tablero (`responsableQueCorre`): no hubo que pedir nada nuevo.
   */
  quien: string | null;
  /** `null` es «no importa». */
  visible: boolean | null;
  soloVencidos: boolean;
  soloSinLeer: boolean;
};

export const SIN_FILTROS: Filtros = {
  quien: null,
  visible: null,
  soloVencidos: false,
  soloSinLeer: false,
};

export const hayFiltros = (f: Filtros) =>
  f.quien !== null || f.visible !== null || f.soloVencidos || f.soloSinLeer;

/**
 * Con qué filtros abre el tablero.
 *
 * **Abre en «lo mío».** El tablero lo miran todos los días varias personas, y
 * abría con el trabajo de la agencia entera: la primera cosa que hacía
 * cualquiera era buscarse en el desplegable. Ahora arranca por lo propio, y
 * «Todo el equipo» está en el mismo desplegable, a un toque.
 *
 * **Salvo que no haya nada propio.** Quien no lleva ningún trabajo —alguien
 * que entró recién, o quien mira el tablero para ver cómo viene todo— abriría
 * un tablero vacío, que se lee como «no hay trabajo» y no como «no hay trabajo
 * tuyo». Ahí abre con todo.
 */
export function alAbrir(carpetas: CarpetaEnElTablero[], yo: string | null): Filtros {
  if (!yo) return SIN_FILTROS;
  const conFiltro = { ...SIN_FILTROS, quien: yo };
  return filtrar(carpetas, conFiltro).length > 0 ? conFiltro : SIN_FILTROS;
}

/**
 * Si esta persona lleva algo de esta carpeta: la carpeta entera, o alguna
 * pieza de adentro puesta a su nombre.
 *
 * **La pieza también cuenta.** El árbol deja asignar un archivo suelto a otra
 * persona, y mirando solo la carpeta, quien tenía una pieza en la carpeta de
 * otro no la encontraba en «lo mío».
 */
const lleva = (c: CarpetaEnElTablero, quien: string) =>
  c.responsableQueCorre === quien || (c.responsablesDePiezas ?? []).includes(quien);

/** Si esta carpeta, ella sola, pasa los filtros. */
function pasa(c: CarpetaEnElTablero, f: Filtros): boolean {
  if (f.quien !== null && !lleva(c, f.quien)) return false;
  if (f.visible !== null && c.visible !== f.visible) return false;
  if (f.soloVencidos && !c.vencida) return false;
  if (f.soloSinLeer && c.sinLeer === 0) return false;
  return true;
}

/**
 * Deja los trabajos que pasan todos los filtros puestos.
 *
 * **Mira el árbol entero, no el primer escalón.** El trabajo no siempre está
 * arriba: «Banners / Septiembre» es una carpeta de trabajo tanto como
 * «Banners», y el filtro solo miraba el primer nivel. Con eso, «Solo los
 * míos» escondía una subcarpeta asignada a quien filtraba porque su carpeta
 * madre la lleva otro —y al revés, mostraba una carpeta madre entera con
 * subcarpetas de todo el equipo adentro—.
 *
 * Una carpeta se conserva si pasa ella **o** si le queda alguna hija, con las
 * hijas ya filtradas: así el camino hasta el trabajo que pasa no se corta.
 *
 * **Y sus números se rehacen con lo que quedó.** Los de una carpeta incluyen
 * los de todas sus hijas, y quedaban tal cual: con «Solo los míos», la madre
 * que lleva otra y se conservaba por una hija mía seguía diciendo «5 sin
 * entregar» —de la hija de otra— y se ubicaba en esa columna. Si no pasa ella,
 * lo propio tampoco cuenta; lo que la dejó a la vista son sus hijas.
 */
export function filtrar(
  carpetas: CarpetaEnElTablero[],
  f: Filtros
): CarpetaEnElTablero[] {
  const salida: CarpetaEnElTablero[] = [];
  for (const c of carpetas) {
    const hijas = filtrar(c.hijas, f);
    const ella = pasa(c, f);
    if (!ella && hijas.length === 0) continue;

    // Nada cambió abajo y pasa ella: queda como vino, sin rehacer cuentas.
    const igual = hijas.length === c.hijas.length && hijas.every((h, i) => h === c.hijas[i]);
    salida.push(ella && igual ? c : conLoQueQuedo(c, hijas, ella));
  }
  return salida;
}

/**
 * La carpeta, con sus números rehechos desde las hijas que quedaron.
 *
 * Lo propio de la carpeta es lo que tiene menos lo que traían sus hijas. La
 * cancha se decide igual que en `admin/datos/tablero.ts`.
 */
function conLoQueQuedo(
  c: CarpetaEnElTablero,
  hijas: CarpetaEnElTablero[],
  cuentaLoPropio: boolean
): CarpetaEnElTablero {
  const numero = (de: (x: CarpetaEnElTablero) => number) =>
    (cuentaLoPropio ? de(c) - suma(c.hijas, de) : 0) + suma(hijas, de);

  const piezasEnJuego = cuentaLoPropio ? c.piezasEnJuego : [];
  const piezas = numero((x) => x.piezas);
  const entregadas = numero((x) => x.entregadas);
  const enAgencia = numero((x) => x.enAgencia);
  const sinEntregar = numero((x) => x.sinEntregar);
  const sinRevisar = numero((x) => x.sinRevisar);

  const vacia = piezas === 0 && entregadas === 0;
  const cancha =
    sinEntregar > 0
      ? "sin_entregar"
      : enAgencia > 0 || vacia
        ? "agencia"
        : sinRevisar > 0
          ? "cliente"
          : "listo";

  const esperas = [...piezasEnJuego, ...hijas]
    .map((x) => x.diasConNosotros)
    .filter((d): d is number => d !== null);
  const fechas = [...piezasEnJuego, ...hijas]
    .map((x) => x.vence)
    .filter((d): d is Date => d !== null);

  return {
    ...c,
    hijas,
    piezasEnJuego,
    // Las muestras son de las piezas propias: sin ellas, no hay qué mostrar.
    muestras: cuentaLoPropio ? c.muestras : [],
    piezas,
    entregadas,
    enAgencia,
    sinEntregar,
    sinRevisar,
    terminadas: numero((x) => x.terminadas),
    enJuego: numero((x) => x.enJuego),
    extraPedida: numero((x) => x.extraPedida),
    cancha,
    diasConNosotros: esperas.length > 0 ? Math.max(...esperas) : null,
    vence: fechas.length > 0 ? new Date(Math.min(...fechas.map((d) => d.getTime()))) : null,
    vencida: [...piezasEnJuego, ...hijas].some((x) => x.vencida),
    porVencer: [...piezasEnJuego, ...hijas].some((x) => x.porVencer),
  };
}

const suma = (xs: CarpetaEnElTablero[], de: (x: CarpetaEnElTablero) => number) =>
  xs.reduce((n, x) => n + de(x), 0);

/** Todas las carpetas del árbol, a cualquier profundidad. */
function todasLasDelArbol(carpetas: CarpetaEnElTablero[]): CarpetaEnElTablero[] {
  return carpetas.flatMap((c) => [c, ...todasLasDelArbol(c.hijas)]);
}

/**
 * Cómo se ve un desplegable de la fila.
 *
 * **44 de alto y letra de 16 en el teléfono.** A 32 píxeles de alto se erraba
 * con el dedo, y con letra de menos de 16 Safari en el iPhone agranda toda la
 * página al tocarlo y no la vuelve a achicar: se elegía un filtro y quedaba
 * el tablero con zoom. Desde `sm`, con mouse, vuelve a ser chico.
 *
 * **Sin `focus:outline-none`.** Lo sacaba y ponía solo el borde violeta, que
 * sobre `border-linea` apenas se distingue: quien llega con el teclado no
 * sabía dónde estaba. Ahora actúa el contorno de foco de toda la aplicación.
 */
const DESPLEGABLE =
  "rounded-full min-h-toque border-2 border-linea bg-lienzo px-2 text-base font-bold tracking-tight " +
  "focus:border-acento sm:min-h-0 sm:h-8 sm:text-menudo";

export function FiltrosDelTablero({
  carpetas,
  filtros,
  onCambiar,
  cuantos,
  yo,
  equipo,
}: {
  /** Todos, sin filtrar: de acá salen los nombres que se ofrecen. */
  carpetas: CarpetaEnElTablero[];
  filtros: Filtros;
  onCambiar: (f: Filtros) => void;
  /** Cuántos trabajos quedaron, para decirlo sin que haya que contar. */
  cuantos: number;
  /** Quién está mirando, para poder decirle «lo mío» y no su nombre. */
  yo: string | null;
  /** Para nombrar a quien lleva solo una pieza suelta. */
  equipo?: DelEquipo[];
}) {
  // Solo los que de verdad llevan algo: ofrecer a todo el equipo incluiría
  // nombres que nunca van a devolver nada.
  // **Del árbol entero.** Salían del primer nivel, así que quien solo lleva
  // subcarpetas no aparecía en la lista: su nombre no se podía elegir aunque
  // tuviera trabajo asignado.
  const todas = todasLasDelArbol(carpetas);
  // Identificador y nombre juntos: el filtro va por identificador y el
  // desplegable tiene que mostrar el nombre.
  //
  // **Y quien lleva solo una pieza suelta, también.** Si no, «lo mío» no se
  // ofrecía a quien no lleva ninguna carpeta entera. Su nombre sale del equipo.
  const nombreEnElEquipo = new Map((equipo ?? []).map((p) => [p.id, p.nombre]));
  const quienes = [
    ...new Map([
      ...todas
        .flatMap((c) => c.responsablesDePiezas ?? [])
        .map((id) => [id, nombreEnElEquipo.get(id) ?? "sin nombre"] as const),
      ...todas
        .filter((c) => c.responsableQueCorre !== null)
        .map((c) => [c.responsableQueCorre as string, c.asignadaA ?? "sin nombre"] as const),
    ]),
  ].sort(([, a], [, b]) => a.localeCompare(b, "es"));

  // **«Lo mío» primero, y con ese nombre.** Buscarse en una lista alfabética
  // de nombres propios es el paso que más se hace y el que menos hace falta.
  const mio = yo !== null && quienes.some(([id]) => id === yo) ? yo : null;
  const ordenados = mio ? [mio, ...quienes.filter(([id]) => id !== mio).map(([id]) => id)] : quienes.map(([id]) => id);
  const nombreDe = new Map(quienes);

  const puesto = hayFiltros(filtros);
  // Plegados en el celular; arrancan abiertos si ya hay un filtro puesto.
  const [abiertos, setAbiertos] = useState(puesto);

  // Cuántos clientes escribieron, para que el contador diga lo que el
  // interruptor promete.
  const clientesQueEscribieron = new Set(
    todas
      .filter((c) => c.sinLeer > 0)
      .map((c) => c.clienteId)
  ).size;

  return (
    // **Sin el rótulo «Ver».** Encabezaba la fila y no decía nada que los
    // desplegables no dijeran: era una palabra más para leer antes de llegar
    // a lo que se toca.
    //
    // **En el celular, plegados.** Con el tamaño para el dedo ocupaban tres
    // renglones arriba de las columnas, todos los días, para algo que se usa
    // de vez en cuando. Ahora es un botón; abierto, son los mismos controles.
    <div className="mt-6 border-y border-linea py-3">
      <button
        type="button"
        aria-expanded={abiertos}
        onClick={() => setAbiertos(!abiertos)}
        className="flex min-h-toque w-full items-center justify-between text-menudo font-bold
                   tracking-tight sm:hidden"
      >
        <span>
          Filtros
          {puesto && <span className="ml-2 text-acento">· {cuantos} {cuantos === 1 ? "trabajo" : "trabajos"}</span>}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className={`h-4 w-4 transition-transform ${abiertos ? "rotate-180" : ""}`}
        >
          <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div
        className={`${abiertos ? "mt-2 flex" : "hidden"} flex-wrap items-center gap-2 sm:mt-0 sm:flex`}
      >
        {quienes.length > 0 && (
          <select
            aria-label="Quién lo lleva"
            value={filtros.quien ?? ""}
            onChange={(e) => onCambiar({ ...filtros, quien: e.target.value || null })}
            className={DESPLEGABLE}
          >
            <option value="">Todo el equipo</option>
            {ordenados.map((id) => (
              <option key={id} value={id}>
                {id === mio ? "Lo mío" : nombreDe.get(id)}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Lo ve el cliente"
          value={filtros.visible === null ? "" : filtros.visible ? "si" : "no"}
          onChange={(e) =>
            onCambiar({
              ...filtros,
              visible: e.target.value === "" ? null : e.target.value === "si",
            })
          }
          className={DESPLEGABLE}
        >
          <option value="">Visibles y ocultos</option>
          <option value="si">Solo los visibles</option>
          <option value="no">Solo los ocultos</option>
        </select>

        <BotonDeFiltro
          puesto={filtros.soloVencidos}
          onTocar={() => onCambiar({ ...filtros, soloVencidos: !filtros.soloVencidos })}
        >
          Vencidos
        </BotonDeFiltro>

        {/* **Dice lo que filtra.** Se llamaba «Con mensajes» y los mensajes son
            del cliente, no del trabajo: puesto, dejaba todos los trabajos de los
            clientes que escribieron —que es lo correcto— pero el contador de al
            lado seguía diciendo «7 trabajos», y el nombre hacía esperar siete
            conversaciones. */}
        <BotonDeFiltro
          puesto={filtros.soloSinLeer}
          onTocar={() => onCambiar({ ...filtros, soloSinLeer: !filtros.soloSinLeer })}
        >
          Clientes que escribieron
        </BotonDeFiltro>

        {/* Cuántos quedaron, y cómo salir. Un tablero filtrado que no dice que
            está filtrado es la forma más fácil de creer que no hay trabajo. */}
        {puesto && (
          <>
            <span className="text-menudo text-apagado">
              {cuantos} {cuantos === 1 ? "trabajo" : "trabajos"}
              {filtros.soloSinLeer && clientesQueEscribieron > 0 && (
                <>
                  {" · "}
                  {clientesQueEscribieron}{" "}
                  {clientesQueEscribieron === 1 ? "cliente" : "clientes"}
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => onCambiar(SIN_FILTROS)}
              className="min-h-toque px-1 text-menudo font-bold tracking-tight text-acento underline underline-offset-4
                         sm:min-h-0 sm:h-8"
            >
              Ver todo
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function BotonDeFiltro({
  puesto,
  onTocar,
  children,
}: {
  puesto: boolean;
  onTocar: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onTocar}
      aria-pressed={puesto}
      className={`rounded-full min-h-toque border-2 border-linea px-3 text-base font-bold tracking-tight
                  transition-colors sm:min-h-0 sm:h-8 sm:text-menudo ${
                    puesto
                      ? "border-tinta bg-tinta text-lienzo"
                      : "bg-lienzo text-tinta hover:bg-hueco"
                  }`}
    >
      {children}
    </button>
  );
}
