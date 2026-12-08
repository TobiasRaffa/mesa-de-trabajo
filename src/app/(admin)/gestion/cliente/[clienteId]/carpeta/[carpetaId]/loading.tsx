// La carpeta mientras Drive contesta.
//
// La pantalla final es un título y el historial de cada pieza. El esqueleto
// general dibuja una lista con puntos, que no se parece en nada: al llegar los
// datos todo saltaba. Este tiene la forma de lo que viene.

import { PANTALLA } from "@/admin/EncabezadoDePagina";

export default function Cargando() {
  return (
    <main className={PANTALLA} aria-busy="true">
      <header className="border-b-2 border-tinta pb-4">
        <span className="block h-3 w-24 animate-pulse bg-hueco" />
        <span className="mt-2 block h-7 w-56 animate-pulse bg-hueco" />
      </header>
      <section className="mt-12">
        <h2 className="text-titulo font-extrabold tracking-tight">Qué pasó con cada pieza</h2>
        <p role="status" className="mt-5 text-normal text-apagado">
          Leyendo de Drive…
        </p>
      </section>
    </main>
  );
}
