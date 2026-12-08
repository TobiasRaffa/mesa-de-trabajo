"use client";

// La conversación del portal: todo lo que hace falta para que el cliente
// hable con el equipo, junto.
//
// **Estaba suelto adentro de una función de mil líneas.** Nueve estados, dos
// efectos y tres funciones, mezclados con el estado de las piezas, el del
// calendario y el de las ventanas: para entender por qué el contador de «sin
// leer» no bajaba había que leer de punta a punta un componente que además
// dibuja la pantalla entera.
//
// Acá adentro se lee de corrido y se ve lo único que importa de todo esto:
// **la conversación vive en el servidor y tiene dos lados**. El cliente
// escribe de este lado y la agencia contesta desde la app de gestión, así que
// este navegador nunca es la fuente: pregunta, junta lo que llega con lo que
// tenía, y vuelve a preguntar mientras el chat está abierto.
//
// Lo único que **sí** vive en este navegador es hasta cuándo leyó: del lado
// del portal no hay sesión de persona, y es el único lugar que sabe quién está
// mirando. Del lado de la agencia está en el servidor, porque ahí el equipo
// comparte la bandeja.

import { useEffect, useState } from "react";
import { juntarMensajes } from "@/ui/Conversacion";
import type { Mensaje } from "@/lib/conversaciones";
import { escribirComoCliente } from "@/portal/acciones";

/** Dónde recuerda este navegador hasta cuándo leyó el chat. */
const claveDeLeido = (clienteId: string) => `mesa-de-trabajo:leido:${clienteId}`;

/** Cada cuánto se vuelve a preguntar, con el chat abierto. */
const CADA = 6000;

/**
 * Hasta cuándo quedó leído el chat al abrirlo: **la hora del último mensaje
 * en pantalla**, con lo que había como piso.
 *
 * Era la hora del teléfono, y se compara con la del servidor de cada mensaje:
 * con el reloj adelantado, lo que el equipo contestaba después no contaba como
 * sin leer; atrasado, lo ya leído volvía a contar. Así las dos puntas de la
 * comparación son del mismo reloj.
 */
export function leidoAlAbrir(mensajes: Mensaje[], previo: string): string {
  return mensajes.reduce((max, m) => (m.cuando > max ? m.cuando : max), previo);
}

/** Lo que la pantalla necesita para dibujar el chat y el botón que lo abre. */
export type ConversacionDelPortal = {
  /** Si la ventana del chat está abierta. */
  abierta: boolean;
  /** Abrir el chat **es** leerlo: abre y marca hasta dónde se leyó. */
  abrir: () => void;
  cerrar: () => void;
  mensajes: Mensaje[];
  /** Lo que el equipo dijo y este cliente todavía no leyó. */
  sinLeer: number;
  /** Cuántos faltaban al abrir: ahí arranca la conversación en pantalla. */
  sinLeerAlAbrir: number;
  enviando: boolean;
  /** `true` si salió. Si no, el motivo queda en `error`. */
  enviar: (texto: string) => Promise<boolean>;
  /** Qué falló al mandar, dicho para el cliente. */
  error: string | null;
  /** Todavía no volvió la primera lectura: un hilo vacío todavía no es vacío. */
  cargando: boolean;
  anteriores: { hay: boolean; trayendo: boolean; onTraer: () => void };
};

export function useConversacionDelPortal(
  clienteId: string,
  /** La carpeta desde la que se escribe: es lo que ve la agencia al recibirlo. */
  carpetaId: string
): ConversacionDelPortal {
  const [abierta, setAbierta] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  /**
   * Si se pidió ver lo de antes.
   *
   * Una vez pedido, **también se pregunta entero cada vez**: si no, la vuelta
   * siguiente del reloj traería solo el hilo vivo y le borraría de la pantalla
   * lo que acababa de traer.
   */
  const [entera, setEntera] = useState(false);
  const [hayAnteriores, setHayAnteriores] = useState(false);
  const [trayendoAnteriores, setTrayendoAnteriores] = useState(false);
  const [leidoHasta, setLeidoHasta] = useState<string>("");
  const [enviando, setEnviando] = useState(false);
  // **El fallo del chat va adentro del chat.** Iba al mismo aviso que el resto
  // de la pantalla, que queda tapado por la ventana de la conversación: el
  // mensaje no salía, el campo seguía con lo escrito y el cliente creía que lo
  // había mandado.
  const [error, setError] = useState<string | null>(null);
  const [sinLeerAlAbrir, setSinLeerAlAbrir] = useState(0);
  const [leyoUnaVez, setLeyoUnaVez] = useState(false);

  // Se pregunta al abrir la pantalla y cada tanto mientras el chat está
  // abierto, que es cuando importa enterarse rápido de lo que dijo el otro.
  useEffect(() => {
    let vivo = true;

    async function traer() {
      try {
        const r = await fetch(`/api/conversacion/${clienteId}${entera ? "?entera=si" : ""}`, {
          cache: "no-store",
        });
        if (!r.ok) return;
        const llegado = (await r.json()) as { mensajes: Mensaje[]; hayAnteriores?: boolean };
        // Si la pantalla ya se desmontó, guardar sería escribir en el aire.
        if (vivo) {
          // Se junta con lo que había, no se reemplaza: ver `juntarMensajes`.
          setMensajes((previos) => juntarMensajes(previos, llegado.mensajes));
          setHayAnteriores(llegado.hayAnteriores === true);
        }
      } catch {
        // Sin conexión no se rompe nada: se sigue viendo lo último que llegó.
      } finally {
        if (vivo) setLeyoUnaVez(true);
      }
    }

    traer();
    // Con el chat cerrado, el número del botón se actualiza al abrirlo y alcanza.
    if (!abierta) return;
    const reloj = setInterval(traer, CADA);
    return () => {
      vivo = false;
      clearInterval(reloj);
    };
  }, [clienteId, abierta, entera]);

  // Hasta cuándo leyó este navegador. Se recupera una vez, al montar.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLeidoHasta(localStorage.getItem(claveDeLeido(clienteId)) ?? "");
    } catch {}
  }, [clienteId]);

  /**
   * Lo que el equipo dijo y este cliente todavía no leyó.
   *
   * Los avisos de la aplicación no cuentan: no son alguien hablando.
   */
  const sinLeer = mensajes.filter((m) => m.de === "agencia" && m.cuando > leidoHasta).length;

  function abrir() {
    // Se anota antes de marcarlo leído, porque marcarlo deja el número en cero
    // y la pantalla ya no sabría dónde empezaba lo nuevo.
    setSinLeerAlAbrir(sinLeer);
    setAbierta(true);
    const hasta = leidoAlAbrir(mensajes, leidoHasta);
    setLeidoHasta(hasta);
    try {
      localStorage.setItem(claveDeLeido(clienteId), hasta);
    } catch {}
  }

  /**
   * Manda un mensaje al equipo.
   *
   * **No hay respuesta automática, ni la va a haber.** La aplicación anota lo
   * que se dijo; contestar es de una persona.
   */
  async function enviar(texto: string): Promise<boolean> {
    setEnviando(true);
    try {
      const r = await escribirComoCliente(carpetaId, texto);
      if (r.ok) {
        setMensajes((previos) => juntarMensajes(previos, r.mensajes));
        setError(null);
        return true;
      }
      setError(r.motivo);
      return false;
    } catch {
      setError("No pudimos mandar el mensaje. Probá de nuevo.");
      return false;
    } finally {
      setEnviando(false);
    }
  }

  /** Trae los mensajes viejos, los que quedaron guardados aparte. */
  async function verLoAnterior() {
    setTrayendoAnteriores(true);
    try {
      const r = await fetch(`/api/conversacion/${clienteId}?entera=si`, { cache: "no-store" });
      if (!r.ok) return;
      const { mensajes: llegaron } = (await r.json()) as { mensajes: Mensaje[] };
      setMensajes((previos) => juntarMensajes(previos, llegaron));
      setHayAnteriores(false);
      setEntera(true);
    } catch {
      // Se queda como estaba: el botón sigue ahí para volver a intentar.
    } finally {
      setTrayendoAnteriores(false);
    }
  }

  return {
    abierta,
    abrir,
    cerrar: () => {
      setAbierta(false);
      setError(null);
    },
    mensajes,
    sinLeer,
    sinLeerAlAbrir,
    enviando,
    enviar,
    error,
    cargando: !leyoUnaVez,
    anteriores: { hay: hayAnteriores, trayendo: trayendoAnteriores, onTraer: verLoAnterior },
  };
}
