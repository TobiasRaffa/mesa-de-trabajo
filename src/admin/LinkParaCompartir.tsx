"use client";

// Un link del portal, listo para mandar.
//
// Muestra la dirección, la copia, y deja renovarla. Es lo mismo para el link
// de un cliente y el de una carpeta: lo único que cambia es qué muestra del
// otro lado.

import { useState } from "react";
import { linkDelPortal } from "@/lib/direcciones";

export function LinkParaCompartir({
  token,
  etiqueta,
  alRenovar,
}: {
  token: string;
  etiqueta: string;
  /** Si viene, aparece el botón de cambiarlo. */
  alRenovar?: React.ReactNode;
}) {
  const [copiado, setCopiado] = useState(false);
  const camino = `/t/${token}`;
  // **Con el dominio del portal si está configurado**, también al tocarlo:
  // en el sitio de gestión, `/t/…` contesta 404 cuando el portal vive aparte.
  const enlace = linkDelPortal(camino);

  async function copiar() {
    try {
      // La dirección completa, que es lo que el cliente necesita recibir. Con
      // el portal en otro sitio, con el dominio del portal y no con el de acá.
      await navigator.clipboard.writeText(linkDelPortal(camino, location.origin));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Un navegador que no deja copiar no rompe nada: el link está a la vista.
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 bg-hueco/60 px-3 py-2">
      <span className="shrink-0 text-micro font-extrabold uppercase tracking-wider text-apagado">
        {etiqueta}
      </span>
      {/*
        Es un enlace de verdad y no un texto: mostrarlo sin poder tocarlo hace
        que parezca roto. Abre en otra pestaña para no perder esta pantalla.
      */}
      <a
        href={enlace}
        target="_blank"
        rel="noreferrer noopener"
        className="min-w-0 basis-full truncate font-mono text-menudo text-tinta underline sm:basis-0 sm:flex-1
                   underline-offset-2 transition-colors hover:text-acento"
      >
        {camino}
      </a>
      <button
        type="button"
        onClick={copiar}
        className="inline-flex min-h-8 shrink-0 items-center rounded-full border-2 border-tinta bg-lienzo px-3
                   text-micro font-extrabold uppercase tracking-wider text-tinta transition-colors hover:bg-hueco"
      >
        {copiado ? "Copiado" : "Copiar"}
      </button>
      {alRenovar}
    </div>
  );
}
