"use client";

import { useState, useTransition } from "react";

// Lo que se configura de un archivo suelto.
//
// Existe para los casos que no entran en la regla de la carpeta: «esta la
// necesitamos el jueves y el resto la semana que viene», «esta la lleva Delfi
// aunque el resto sea de Nari». Es el último escalón de la herencia, y lo que
// se pone acá gana sobre todo lo de arriba.

import { Entregar } from "@/admin/Entregar";
import { Visibilidad } from "@/admin/Visibilidad";
import { DiasDeRevision } from "@/admin/DiasDeRevision";
import { Responsable } from "@/admin/Responsable";
import {
  habilitarExtraDePieza,
  rechazarExtraDePieza,
} from "@/app/(admin)/gestion/acciones";
import { Preguntar } from "@/admin/Preguntar";
import { hayAlgoParaEntregar } from "@/dominio/pieza";
import type { NodoArchivo } from "@/admin/datos/arbol";
import type { DelEquipo } from "@/lib/equipo";

import { RENGLON, TITULO } from "@/admin/estilos";
import { Boton } from "@/ui/Boton";
import { Reabrir } from "@/admin/Reabrir";

export function ConfiguracionDeArchivo({
  archivo,
  carpetaId,
  equipo,
  alGuardar,
}: {
  archivo: NodoArchivo;
  carpetaId: string;
  equipo: DelEquipo[];
  alGuardar: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      {/*
        **Entregar de a una, además de la carpeta entera.**
        Entregar la tanda es lo habitual —se arma y se manda—, pero no siempre:
        el banner sale hoy y el resto de la campaña la semana que viene.
        Faltaba, y sin esto la única salida era entregar todo o no entregar
        nada.
      */}
      {/*
        **Acá se puede entregar aunque no haya vuelta nueva.** En la carpeta no:
        entregar la tanda con una pieza que el cliente acaba de devolver le
        manda el mismo archivo sin una línea cambiada. Pero esta es la ficha de
        una pieza, y quien la abre está mirando esa y ninguna otra: si decide
        mandarla igual —porque el cambio se resolvió hablando, porque se
        entregó por otro lado—, es una decisión, no un descuido. Se avisa y se
        deja pasar.
      */}
      {/* Contra la vuelta entregada y no contra la ronda: el equipo puede
          iterar V1…V4 por dentro y entregar la V4 en la ronda 0, y con la
          ronda el aviso no salía y se le reenviaba lo mismo. */}
      {archivo.estado === "en_curso" &&
        !hayAlgoParaEntregar(archivo.estado, archivo.version, archivo.versionEntregada) && (
        <p className="border-l-4 border-espera-borde bg-espera-tenue px-3 py-2 text-menudo text-espera">
          Sin vuelta nueva en Drive.
        </p>
      )}

      {/* Sin condición afuera: «Entregar» decide solo si se muestra. Con una
          condición acá, entregar desmonta el componente en el mismo momento en
          que el árbol se refresca —y se lleva puesto el mensaje para el
          cliente, que es justo lo que aparece después de entregar—. Ya había
          pasado dos veces: en el árbol y en el tablero. */}
      <Entregar
        carpetaId={carpetaId}
        carpeta={archivo.nombre}
        // Lo que el cliente no ve no se le entrega (ver `esEntregable`).
        cuantas={archivo.estado === "en_curso" && archivo.entregable ? 1 : 0}
        piezaId={archivo.id}
        dias={archivo.diasQueCorren}
        alEntregar={alGuardar}
      />

      <Visibilidad
        ids={archivo.archivos}
        visible={archivo.visible}
        que="archivo"
        alGuardar={alGuardar}
      />

      <section className={RENGLON}>
        <h4 className={TITULO}>Quién lo lleva</h4>
        <div className="flex min-w-0 sm:justify-end">
          <Responsable
            nivel="archivo"
            id={archivo.id}
            carpetaId={carpetaId}
            quien={archivo.responsableQueCorre}
            equipo={equipo}
            alGuardar={alGuardar}
          />
        </div>
      </section>

      <section className={RENGLON}>
        <h4 className={TITULO}>Tiempo de revisión</h4>
        <div className="flex min-w-0 sm:justify-end">
          <DiasDeRevision
            nivel="archivo"
            id={archivo.id}
            carpetaId={carpetaId}
            dias={archivo.diasQueCorren}
            alGuardar={alGuardar}
          />
        </div>
      </section>

      {/* ------------------------ Lo que solo puede la agencia ----------- */}
      <AccionesDeAgencia archivo={archivo} carpetaId={carpetaId} alGuardar={alGuardar} />

      {archivo.enlaceDrive && (
        <section>
          <h4 className={TITULO}>El archivo</h4>
          <a
            href={archivo.enlaceDrive}
            target="_blank"
            rel="noreferrer noopener"
            className="rounded-full mt-2 inline-flex h-8 items-center border-2 border-tinta px-3
                       text-menudo font-bold tracking-tight text-tinta transition-colors hover:bg-hueco"
          >
            Abrirlo en Drive
          </a>
        </section>
      )}
    </div>
  );
}

/**
 * Reabrir y habilitar la revisión adicional.
 *
 * Son las dos cosas que el dominio reservó para la agencia desde el principio
 * y que no tenían botón: aprobar era definitivo para todos —no había salida el
 * día que un cliente aprobaba por error— y el cliente que pedía una revisión
 * adicional esperaba para siempre.
 *
 * Cada una aparece solo cuando se puede hacer. Un botón que existe siempre y
 * contesta «no se puede» la mitad de las veces enseña a no leerlo.
 */
function AccionesDeAgencia({
  archivo,
  carpetaId,
  alGuardar,
}: {
  archivo: NodoArchivo;
  carpetaId: string;
  alGuardar: () => void;
}) {
  const [dicho, setDicho] = useState<string | null>(null);
  const [yendo, empezar] = useTransition();
  /** Se tocó «No habilitar» y falta confirmar. */
  const [porRechazar, setPorRechazar] = useState(false);

  const puedeReabrir = archivo.estado === "final";
  const esperaExtra = archivo.estado === "extra_pedida";
  if (!puedeReabrir && !esperaExtra) return null;

  // **Con `catch`.** Un error adentro de la transición —la red, el servidor—
  // iba a la página de error entera en vez de decirse acá.
  const hacer = (que: () => Promise<{ ok: boolean; motivo: string }>) =>
    empezar(async () => {
      try {
        const r = await que();
        setDicho(r.motivo);
        setPorRechazar(false);
        if (r.ok) alGuardar();
      } catch {
        setDicho("No se pudo. Probá de nuevo.");
      }
    });

  return (
    <section>
      <h4 className={TITULO}>{esperaExtra ? "Revisión adicional" : "Aprobada"}</h4>

      {esperaExtra ? (
        <>
          <p className="mt-1 text-menudo font-semibold text-espera">Pidió una revisión más</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Boton
              disabled={yendo}
              onClick={() => hacer(() => habilitarExtraDePieza(carpetaId, archivo.id))}
              tamano="chico"
            >
              {yendo ? "…" : "Otorgar revisión extra"}
            </Boton>
            {/* La otra respuesta posible. Pregunta antes: le devuelve la
                pieza al cliente sin la vuelta que pidió. */}
            {porRechazar ? (
              <Preguntar
                pregunta="¿No habilitarla?"
                si="Sí, no habilitar"
                yendo={yendo}
                onSi={() => hacer(() => rechazarExtraDePieza(carpetaId, archivo.id))}
                onNo={() => setPorRechazar(false)}
              />
            ) : (
              <Boton
                variante="contorno"
                tamano="chico"
                disabled={yendo}
                onClick={() => setPorRechazar(true)}
              >
                No habilitar
              </Boton>
            )}
          </div>
        </>
      ) : (
        <div className="mt-2">
          <Reabrir carpetaId={carpetaId} piezaId={archivo.id} onHecho={alGuardar} />
        </div>
      )}

      {dicho && (
        <p aria-live="polite" className="mt-2 text-menudo font-semibold text-tinta-suave">
          {dicho}
        </p>
      )}
    </section>
  );
}
