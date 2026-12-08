// El tablero mientras se arma.
//
// Es la pantalla más pesada del día —pide las carpetas de todos los clientes,
// y de cada una sus archivos— así que es justo donde la espera se nota. Se
// dibuja lo que va a haber, igual: el mismo encabezado con el lugar de la
// campana, y las cuatro columnas con su título y en su orden.
//
// **Las columnas tienen que ser las de verdad.** Decía «A cargo nuestro / Sin
// entregar / Con el cliente / Listo», y al llegar los datos cambiaban el orden
// y dos nombres en el mismo instante: parecía que la pantalla se reacomodaba
// sola. Si cambian en `TableroPorCliente`, cambian acá.

import { EncabezadoDePagina, PANTALLA } from "@/admin/EncabezadoDePagina";

const COLUMNAS = ["Sin entregar", "A cargo nuestro", "A cargo del cliente", "Aprobado"];

export default function Cargando() {
  return (
    <main className={PANTALLA} aria-busy="true">
      <EncabezadoDePagina
        titulo="Tablero"
        alLado={<span className="block h-11 w-24 animate-pulse rounded-full bg-hueco" />}
      />

      <p role="status" className="mt-6 text-normal text-apagado">
        Armando el tablero…
      </p>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {COLUMNAS.map((titulo) => (
          <section key={titulo} className="min-w-0 border-t-4 border-linea pt-4">
            <h2 className="truncate text-normal font-extrabold tracking-wide">{titulo}</h2>
            <ul className="mt-4 flex flex-col gap-2">
              {[0, 1].map((i) => (
                <li key={i} className="h-16 animate-pulse rounded-tarjeta bg-hueco" />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
