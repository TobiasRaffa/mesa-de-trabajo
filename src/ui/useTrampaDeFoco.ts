"use client";

// Mantiene el foco adentro de una ventana emergente.
//
// Sin esto, apretar Tab dentro de un diálogo lleva el foco a los botones que
// quedaron detrás: quien navega con teclado —o con un lector de pantalla— se
// encuentra apretando cosas que no ve, mientras el diálogo sigue abierto
// tapándolo todo.
//
// Hace tres cosas: pone el foco adentro al abrir, no lo deja salir mientras
// esté abierto, y lo devuelve a donde estaba al cerrar.
//
// Son dos efectos y no uno a propósito. El del foco corre una sola vez, al
// abrir; el del teclado se rearma cada vez que cambia la función de cerrar.
// Juntos, el foco saltaría al primer botón cada vez que el componente de
// arriba se dibuja de nuevo — o sea, en medio de la escritura.
//
// **Las ventanas se apilan.** Al ampliar una pieza hay dos abiertas, una
// encima de la otra. Como cada una escuchaba el teclado por su cuenta, Escape
// las cerraba a las dos de golpe: se cerraba la imagen y, detrás, la pieza
// entera que se estaba revisando. Por eso hay una pila: solo la de más arriba
// atiende el teclado, y las de abajo esperan su turno.

import { useEffect, useRef, useState } from "react";
import { abrir, cerrar, esLaDeArriba, type Ficha } from "@/ui/pilaDeVentanas";

const ENFOCABLES = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * La ficha de cada ventana abierta, por su elemento. Es lo que deja preguntar
 * desde afuera si una ventana es la de arriba (ver `esLaVentanaDeArriba`).
 */
const fichas = new WeakMap<HTMLElement, Ficha>();

/**
 * Si la ventana dibujada en ese elemento es la que tiene que atender el
 * teclado.
 *
 * **Para lo que escucha teclas además de Escape y Tab**, como las flechas de
 * la ventana del trabajo. Preguntaban a qué diálogo pertenecía el foco, y el
 * foco a veces cae en `body` —después de cerrar un desplegable, de tocar un
 * texto—: ahí no pertenecía a ninguno y las flechas dejaban de andar. La pila
 * sabe cuál está arriba aunque el foco no esté en ninguna.
 */
export function esLaVentanaDeArriba(elemento: HTMLElement | null): boolean {
  const ficha = elemento ? fichas.get(elemento) : undefined;
  return ficha !== undefined && esLaDeArriba(ficha);
}

const enfocablesDe = (contenedor: HTMLElement) =>
  Array.from(contenedor.querySelectorAll<HTMLElement>(ENFOCABLES));

export function useTrampaDeFoco<T extends HTMLElement>(alCerrar: () => void) {
  const marco = useRef<T>(null);
  // Identidad de esta ventana dentro de la pila. Se saca al montar, para que
  // el orden de la pila sea el orden en que las ventanas aparecieron.
  const ficha = useRef<Ficha | null>(null);

  // **Lo que tenía el foco, anotado antes de dibujar la ventana.** Se leía en
  // el efecto, y para entonces el `autoFocus` de un campo de adentro ya se lo
  // había llevado: al cerrar, el foco «volvía» a ese campo, que ya no existía,
  // y caía en la nada. Quien usa teclado perdía su lugar en la pantalla.
  const [veniaDe] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)
  );

  // Entrar y salir: solo al abrir y al cerrar.
  useEffect(() => {
    const contenedor = marco.current;
    if (!contenedor) return;

    const mia = abrir();
    ficha.current = mia;
    fichas.set(contenedor, mia);

    // **Qué se enfoca al abrir.** Era el primer enfocable, y el primer
    // enfocable de una ventana es casi siempre la cruz de cerrar. Dos costos,
    // los dos reales: abrir el chat dejaba el cursor en «Cerrar» en vez de en
    // el campo donde se escribe —el `autoFocus` del campo no alcanza, porque
    // esto corre después y se lo lleva— y con lector de pantalla lo primero
    // que se oye al abrir una pieza es «Cerrar, botón», no de qué pieza se
    // trata.
    //
    // Ahora manda lo que esté marcado con `data-enfocar`; si no hay nada
    // marcado, el contenedor. El contenedor lleva `role="dialog"` y su nombre,
    // así que enfocarlo es justo lo que hace que se anuncie qué se abrió, y
    // desde ahí el Tab entra al contenido.
    const elegido = contenedor.querySelector<HTMLElement>("[data-enfocar]");
    (elegido ?? contenedor).focus();

    return () => {
      cerrar(mia);
      fichas.delete(contenedor);
      ficha.current = null;
      // Devolver el foco a donde estaba es lo que hace que cerrar un diálogo
      // no se sienta como caerse a la nada.
      veniaDe?.focus?.();
    };
  }, [veniaDe]);

  // No dejar que el foco se escape, y cerrar con Escape.
  useEffect(() => {
    const contenedor = marco.current;
    if (!contenedor) return;

    function alTeclado(e: KeyboardEvent) {
      // Solo la ventana de más arriba atiende el teclado.
      if (!ficha.current || !esLaDeArriba(ficha.current)) return;

      if (e.key === "Escape") {
        e.preventDefault();
        alCerrar();
        return;
      }
      if (e.key !== "Tab") return;

      const lista = enfocablesDe(contenedor!);
      if (lista.length === 0) {
        e.preventDefault();
        return;
      }

      const primero = lista[0];
      const ultimo = lista[lista.length - 1];

      if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }

    document.addEventListener("keydown", alTeclado);
    return () => document.removeEventListener("keydown", alTeclado);
  }, [alCerrar]);

  return marco;
}
