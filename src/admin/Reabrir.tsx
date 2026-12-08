"use client";

// Volver a poner en juego una pieza que el cliente ya había aprobado.
//
// **Pide el motivo, y por eso existe este archivo.** El botón estaba escrito
// dos veces —en la configuración de la pieza y en la del archivo— y los dos
// reabrían de un clic, sin preguntar nada. Una pieza aprobada que vuelve a
// estar en juego es la cosa más confusa que le puede pasar a un cliente: la
// vio cerrada, la aprobó, y de golpe vuelve a esperarlo. En la historia
// quedaba «Reabrió la pieza» y nada más, así que a las tres semanas nadie
// podía reconstruir si fue un pedido suyo, un error de archivo o una decisión
// interna.
//
// Escribir por qué cuesta cinco segundos y es lo único que después se puede
// leer. De paso, el paso de más frena el clic sin querer sobre algo que mueve
// un archivo en el Drive del cliente.

import { useState } from "react";
import { reabrirPieza } from "@/app/(admin)/gestion/acciones";
import { Boton } from "@/ui/Boton";

export function Reabrir({
  carpetaId,
  piezaId,
  onHecho,
}: {
  carpetaId: string;
  piezaId: string;
  onHecho: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [yendo, setYendo] = useState(false);
  const [dicho, setDicho] = useState<string | null>(null);
  const [avisoPendiente, setAvisoPendiente] = useState(false);

  if (avisoPendiente) {
    return (
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <p role="alert" className="w-full text-menudo font-semibold text-espera">
          {dicho}
        </p>
        <Boton
          variante="contorno"
          tamano="chico"
          onClick={() => {
            setAvisoPendiente(false);
            setAbierto(false);
            setMotivo("");
            setDicho(null);
            onHecho();
          }}
        >
          Listo
        </Boton>
      </div>
    );
  }

  if (!abierto) {
    return (
      <Boton
        variante="contorno"
        tamano="chico"
        title="Se la devuelve al cliente para que la mire de nuevo, y saca el archivo de «Entregas finales»."
        onClick={() => setAbierto(true)}
      >
        Reabrir
      </Boton>
    );
  }

  async function reabrir() {
    setYendo(true);
    setDicho(null);
    // **Con `try`/`finally`, y no es ceremonia.** Sin él, una acción que
    // rechaza —la red se cayó, el servidor contestó mal— dejaba `yendo` en
    // verdadero para siempre: el botón quedaba apagado mostrando «…» hasta
    // recargar la página, y sin decir qué pasó.
    try {
      const r = await reabrirPieza(carpetaId, piezaId, motivo);
      setDicho(r.motivo);
      // **Si hay algo para hacer, se queda a la vista.** Al reabrir se cerraba
      // y se refrescaba en el acto, así que el aviso de que el archivo no
      // volvió de «Entregas finales» no se llegaba a leer nunca. Con aviso, se
      // refresca recién cuando la persona toca «Listo».
      if (r.ok && !("aviso" in r && r.aviso)) {
        setAbierto(false);
        setMotivo("");
        onHecho();
      } else if (r.ok) {
        setAvisoPendiente(true);
      }
    } catch {
      setDicho("No se pudo. Probá de nuevo.");
    } finally {
      setYendo(false);
    }
  }

  return (
    <form
      // A mano y no con `action`: React vacía todo formulario que se manda con
      // `action`, salga bien o mal, y un rechazo borraría el motivo escrito.
      onSubmit={(e) => {
        e.preventDefault();
        void reabrir();
      }}
      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
    >
      <input
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        autoFocus
        maxLength={200}
        placeholder="Motivo"
        aria-label="Por qué se reabre"
        className="h-9 min-w-0 flex-1 basis-40 border border-linea bg-lienzo px-2 text-base sm:text-menudo
                   focus:border-acento focus:outline-none"
      />
      <Boton variante="contorno" tamano="chico" type="submit" disabled={yendo}>
        {yendo ? "…" : "Reabrir"}
      </Boton>
      <Boton
        variante="sutil"
        tamano="chico"
        type="button"
        onClick={() => {
          setAbierto(false);
          setDicho(null);
        }}
      >
        Cancelar
      </Boton>
      {dicho && (
        <p aria-live="polite" className="w-full text-menudo font-semibold text-tinta-suave">
          {dicho}
        </p>
      )}
    </form>
  );
}
