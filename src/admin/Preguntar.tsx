"use client";

// Una pregunta de sí o no, en el mismo renglón que el botón que la abrió.
//
// **Es la de «¿Sacar a X del equipo?», escrita una vez.** Lo que no tiene
// vuelta atrás pregunta primero, y cada pantalla la copiaba a mano: el día que
// una cambiaba el estilo o el texto de los botones, las demás quedaban con el
// de antes. Para lo que es una decisión con más cosas adentro —entregar, pasar
// a finales— está `<Ventana>`.

export function Preguntar({
  pregunta,
  si,
  yendo,
  onSi,
  onNo,
}: {
  pregunta: string;
  /** El botón que hace: «Sí, renovar», «Sí, apagar». */
  si: string;
  yendo: boolean;
  onSi: () => void;
  onNo: () => void;
}) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-menudo font-semibold text-alerta">{pregunta}</span>
      <button
        type="button"
        onClick={onSi}
        disabled={yendo}
        className="min-h-toque px-3 text-menudo font-bold text-alerta underline
                   underline-offset-2 disabled:opacity-40"
      >
        {yendo ? "…" : si}
      </button>
      <button
        type="button"
        onClick={onNo}
        disabled={yendo}
        className="min-h-toque px-3 text-menudo font-semibold text-apagado underline
                   underline-offset-2 disabled:opacity-40"
      >
        No
      </button>
    </span>
  );
}
