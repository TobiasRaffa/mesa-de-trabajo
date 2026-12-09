"use client";

// El mensaje para avisarle al cliente, apenas se entregó.
//
// **Aparece solo, en el único momento en que hace falta.** Entregar y avisar
// son dos actos, y el segundo es el que se olvida: el trabajo queda entregado,
// el plazo corriendo, y el cliente sin enterarse hasta que alguien se acuerda
// tres días después. El mensaje ya escrito, ahí mismo, es lo que hace que ese
// paso se dé.
//
// **La aplicación sigue sin escribirle a nadie.** Eso no se toca: no hay envío
// automático, no hay nada que salga sin que una persona lo lea. Acá hay un
// texto para copiar y, si el cliente tiene teléfono cargado, un link que abre
// WhatsApp con el mensaje escrito. Quien entregó decide si lo manda.

import { useState } from "react";
import { linkDeWhatsApp, mensajeDeEntrega } from "@/lib/plantillas";
import type { ParaAvisar } from "@/app/(admin)/gestion/acciones";
import { BotonEnlace } from "@/ui/Boton";
import { linkDelPortal } from "@/lib/direcciones";

export function AvisoDeEntrega({
  avisar,
  cuantas,
  onListo,
}: {
  avisar: ParaAvisar;
  cuantas: number;
  onListo: () => void;
}) {
  const [copiado, setCopiado] = useState(false);

  // El link se arma acá porque la dirección de la aplicación la sabe el
  // navegador y no el servidor. **Con el dominio del portal si está
  // configurado** (`NEXT_PUBLIC_PORTAL_URL`): con el portal en un sitio
  // aparte, `location.origin` es el de gestión, y el cliente recibía un link a
  // un sitio que no es el suyo.
  const link = linkDelPortal(
    `/t/${avisar.token}`,
    typeof location === "undefined" ? undefined : location.origin
  );

  /**
   * El mensaje, editable de verdad.
   *
   * **Tenía forma de campo y no se podía escribir.** Era un `<textarea
   * readOnly>` con el cursor de texto y el borde de un campo: cualquiera lo
   * toca para agregarle una línea, no pasa nada, y no hay nada que diga por
   * qué. El comentario de al lado decía «se puede editar antes de copiarlo»,
   * así que la intención estaba escrita y no implementada. Se cumple: lo que
   * se copia y lo que sale por WhatsApp es lo que quedó acá.
   */
  const [texto, setTexto] = useState(() =>
    mensajeDeEntrega({
      cliente: "",
      carpeta: avisar.carpeta,
      link,
      dias: avisar.dias,
    })
  );

  const whatsapp = linkDeWhatsApp(avisar.telefono, texto);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin portapapeles el texto está a la vista para seleccionarlo a mano.
    }
  }

  return (
    // Sin recuadro propio: se dibuja adentro de una ventana que ya lo tiene.
    <div className="flex flex-col gap-3">
      <p className="text-normal font-bold tracking-tight">
        {cuantas === 1 ? "Entregada 1 pieza" : `Entregadas ${cuantas} piezas`}.
      </p>

      {/* El texto se muestra entero y se puede editar antes de copiarlo: quien
          manda es quien decide qué dice. */}
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={4}
        aria-label="El mensaje para el cliente"
        className="w-full resize-y border border-linea bg-papel p-2 text-menudo
                   whitespace-pre-wrap"
      />

      <div className="flex flex-wrap gap-2">
        {whatsapp ? (
          <BotonEnlace
            variante="principal"
            href={whatsapp}
            target="_blank"
            rel="noreferrer noopener"
          >
            Mandarlo por WhatsApp
          </BotonEnlace>
        ) : (
          // Sin teléfono no se ofrece un botón que no va a funcionar: se dice
          // dónde se carga, que es lo único útil en ese momento.
          null
        )}

        <button
          type="button"
          onClick={copiar}
          className="rounded-full min-h-toque border-2 border-tinta px-4 text-normal font-bold
                     tracking-tight text-tinta transition-colors hover:bg-hueco"
        >
          {copiado ? "Copiado" : "Copiar el mensaje"}
        </button>

        <button
          type="button"
          onClick={onListo}
          className="min-h-toque px-3 text-menudo font-bold tracking-tight text-apagado
                     underline underline-offset-4 transition-colors hover:text-tinta"
        >
          Listo
        </button>
      </div>
    </div>
  );
}
