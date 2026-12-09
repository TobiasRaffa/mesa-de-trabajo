"use client";

// Cuando el portal se cae por algo que la página no atajó.
//
// La página del link ya ataja lo que más pasa —Drive que tarda o tropieza— y
// muestra su pantalla con la marca. Todo lo demás caía en la pantalla de Next,
// en inglés, sin marca y sin forma de volver: la ve gente de afuera de la
// agencia, que no sabe si le erró a la dirección o si se rompió algo.
//
// **El detalle no se muestra.** Es la misma decisión que la pantalla de error
// de la página: lo que trae el error puede nombrar carpetas o la cuenta del
// robot, y esto lo lee el cliente. Va al registro, donde lo lee quien tiene
// que leerlo.

import { useEffect } from "react";
import { Marca } from "@/ui/Marca";
import { Boton } from "@/ui/Boton";
import { reportarError } from "@/lib/errores";

export default function ErrorDelPortal({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    if (error instanceof Error) reportarError(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <div>
        <Marca />
        <h1 className="mt-8 text-grande font-extrabold leading-none tracking-tighter">
          No pudimos abrir la carpeta
        </h1>
        {/* **Que no parezca un link dado de baja.** Acá llega también cuando la
            base no contestó al buscar el link: sin esta línea, quien lo abre
            no sabe si el problema es su link o nuestro sitio. */}
        <p className="mt-4 text-tinta-suave">
          No es tu link: algo de nuestro lado no contestó. Probá en un rato.
        </p>
        {/* Casi siempre es algo pasajero: volver a intentar es lo único útil,
            y sin un botón la pantalla era un callejón. */}
        <div className="mt-6">
          <Boton variante="principal" onClick={() => retry()}>
            Probar de nuevo
          </Boton>
        </div>
      </div>
    </main>
  );
}
