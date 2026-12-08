"use client";

// Mandar un formulario sin que se borre lo que la persona escribió.
//
// **React vacía un formulario enviado con `action={...}` aunque la acción
// conteste que no.** Está documentado y es a propósito —el caso que tienen en
// mente es el que salió bien, donde vaciar está perfecto—, pero del lado de
// quien escribe se ve así: aparece «las contraseñas no coinciden» y los dos
// campos quedan en blanco, así que hay que escribir todo de nuevo para
// arreglar una letra. En el formulario de alta de una persona eran además seis
// casillas tildadas a mano.
//
// Esto corta el envío nativo, se queda con los datos antes de que React toque
// nada, y llama a la acción igual que antes. Los campos quedan como estaban.
//
// **Vivía adentro de `admin/Equipo.tsx`**, que es donde se descubrió, así que
// los demás formularios —la primera entrada, la contraseña nueva, la puerta
// del portal— seguían borrando. Está acá para que se pueda usar desde los dos
// lados del mostrador.
//
// Hay un guardián en `cimientos.test.ts` que busca formularios con campos que
// sigan usando `action={...}`.

import { startTransition } from "react";

export function sinVaciar(accion: (datos: FormData) => void) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => accion(datos));
  };
}
