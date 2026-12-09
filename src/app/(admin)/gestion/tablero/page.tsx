// El tablero: cómo viene todo, de un vistazo.
//
// Es la primera pantalla del día, y reemplaza el «¿alguien sabe cómo viene lo
// de Café Otoño?» de los lunes.
//
// **Tres canchas, y adentro los clientes cerrados.** Las columnas contestan la
// pregunta de la mañana —de quién es el próximo movimiento— y los clientes
// cerrados evitan que una cuenta con tres trabajos llene la columna entera: lo
// que se ve de un vistazo deja de verse cuando hay que recorrerlo.
//
// Lo vencido va arriba de todo y fuera de las columnas: es lo único que hay
// que ver aunque no se abra nada.
//
// Las notificaciones se fueron a su propia sección. Eran dos cosas distintas
// peleando por la misma pantalla: una lista de lo que pasó, que se lee una vez
// y se archiva, y el estado de los trabajos, que se mira para decidir.

import { Suspense } from "react";
import { Campana, CampanaQuieta } from "@/admin/Campana";
import { PANTALLA } from "@/admin/EncabezadoDePagina";
import { misAvisos } from "@/admin/datos/clientes";
import { elTablero } from "@/admin/datos/tablero";
import { ErrorDeDrive } from "@/admin/ErrorDeDrive";
import { TableroPorCliente } from "@/admin/TableroPorCliente";
import { equipoParaElegir } from "@/lib/equipo";
import type { AvisoMio } from "@/lib/avisos";
import type { Persona } from "@/lib/equipo";
import { quienSoy } from "@/lib/sesion";

export const dynamic = "force-dynamic";

export default async function TableroPagina() {
  // **Todo sale a la vez.** El equipo, los avisos y quién mira se pedían
  // recién cuando terminaba el tablero, que es lo lento: tres esperas más en
  // fila detrás de la más larga. Los avisos ya los leyó la barra de este mismo
  // render, y se reusan (ver `recordadaPorPedido` en `@/lib/porPedido`).
  const equipo = equipoParaElegir();
  const avisos = misAvisos();
  const yo = quienSoy();
  // Si el tablero falla se dibuja el error y estas no se esperan: que no
  // quede un rechazo suelto.
  for (const p of [equipo, avisos, yo]) p.catch(() => undefined);

  let tablero;
  try {
    tablero = await elTablero();
  } catch (error) {
    return <ErrorDeDrive error={error} titulo="Tablero" />;
  }

  return (
    <main className={PANTALLA}>
      {/* Si Drive no contestó algún cliente o alguna carpeta, se dice: callado,
          el tablero mostraba menos trabajo del que hay como si fuera todo. */}
      {tablero.incompleto && (
        <p
          role="status"
          className="mb-4 border-l-4 border-espera-borde bg-espera-tenue px-4 py-2 text-normal font-semibold text-espera"
        >
          Drive no contestó todo: puede faltar algo. Recargá en un rato.
        </p>
      )}
      {/* **El encabezado y el cartel de vencidos los dibuja el tablero.** Acá
          no se sabe qué filtro hay puesto, y las cifras de arriba tienen que
          hablar de lo que se está viendo: con «Solo los míos» puesto, esta
          pantalla decía «12 trabajos · 5 para hacer» sobre tres trabajos. */}
      <TableroPorCliente
        carpetas={tablero.carpetas}
        equipo={await equipo}
        // **Solo el identificador.** `quienSoy()` trae la ficha entera —correo,
        // rol, a qué clientes llega— y esto es un componente del navegador.
        yo={(await yo)?.id ?? null}
        campana={
          /* La campana despliega las notificaciones acá mismo y dice cuántas
             hay sin leer. **No frena el tablero**: llega cuando llega, y
             mientras tanto queda el mismo botón, quieto. */
          <Suspense fallback={<CampanaQuieta />}>
            <CampanaConAvisos avisos={avisos} yo={yo} />
          </Suspense>
        }
      />

    </main>
  );
}

async function CampanaConAvisos({
  avisos,
  yo,
}: {
  avisos: Promise<AvisoMio[]>;
  yo: Promise<Persona | null>;
}) {
  const [cuales, quien] = await Promise.all([avisos, yo]);
  return <Campana avisos={cuales} yo={quien?.nombre} />;
}
