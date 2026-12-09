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
import { useRouter } from "next/navigation";
import { juntarMensajes } from "@/ui/Conversacion";
import type { Mensaje } from "@/lib/conversaciones";
import { escribirComoCliente } from "@/portal/acciones";

/** Dónde recuerda este navegador hasta cuándo leyó el chat. */
const claveDeLeido = (clienteId: string) => `mesa-de-trabajo:leido:${clienteId}`;

/** Cada cuánto se vuelve a preguntar, con el chat abierto. */
const CADA = 6000;

/**
 * Cada cuánto se pregunta con el chat cerrado.
 *
 * **Con el chat cerrado se preguntaba una sola vez**, al abrir la pantalla: el
 * equipo contestaba y el número del botón no subía nunca, así que el cliente
 * no se enteraba de que le habían escrito salvo que abriera el chat por las
 * dudas. Medio minuto es lo que tarda en importar, y no carga a nadie.
 */
const CADA_CERRADO = 45_000;

/**
 * Pregunta cada tanto, **salvo con la pestaña escondida**: nadie mira el
 * número de un botón en una pestaña de atrás, y es la mayoría del tiempo de un
 * link que quedó abierto. Devuelve cómo pararlo.
 */
export function sondear(
  traer: () => void,
  cada: number,
  escondida: () => boolean = () =>
    typeof document !== "undefined" && document.visibilityState === "hidden"
): () => void {
  const reloj = setInterval(() => {
    if (!escondida()) traer();
  }, cada);
  return () => clearInterval(reloj);
}

/**
 * Anota en este navegador que se leyó hasta el último de estos mensajes, y
 * devuelve hasta dónde quedó. **Nunca para atrás**: lo anotado antes es el
 * piso.
 */
export function anotarLeido(clienteId: string, mensajes: Mensaje[], previo: string): string {
  let piso = previo;
  try {
    const guardado = localStorage.getItem(claveDeLeido(clienteId)) ?? "";
    if (guardado > piso) piso = guardado;
  } catch {}
  const hasta = leidoAlAbrir(mensajes, piso);
  try {
    localStorage.setItem(claveDeLeido(clienteId), hasta);
  } catch {}
  return hasta;
}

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
  /** Qué falló al mandar o al leer, dicho para el cliente. */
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
  const router = useRouter();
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
  /**
   * Qué falló al leer.
   *
   * **Un error de lectura no es un hilo vacío.** Se tragaba entero y la
   * ventana dibujaba «Todavía no hablaron por acá.»: el cliente leía que no
   * había nada y cerraba, con una respuesta del equipo esperándolo. Gestión ya
   * lo hacía así (`ChatDeCliente`). Se borra con la próxima lectura buena.
   */
  const [noSePudoLeer, setNoSePudoLeer] = useState<string | null>(null);
  const [sinLeerAlAbrir, setSinLeerAlAbrir] = useState(0);
  const [leyoUnaVez, setLeyoUnaVez] = useState(false);

  // Se pregunta al abrir la pantalla, seguido mientras el chat está abierto
  // —que es cuando importa enterarse rápido de lo que dijo el otro— y cada
  // tanto con el chat cerrado, para que el número del botón suba solo.
  useEffect(() => {
    let vivo = true;

    async function traer() {
      try {
        const r = await fetch(`/api/conversacion/${clienteId}${entera ? "?entera=si" : ""}`, {
          cache: "no-store",
        });
        if (!vivo) return;
        if (!r.ok) {
          setNoSePudoLeer("No pudimos leer la conversación.");
          return;
        }
        const llegado = (await r.json()) as { mensajes: Mensaje[]; hayAnteriores?: boolean };
        // Si la pantalla ya se desmontó, guardar sería escribir en el aire.
        if (!vivo) return;
        // Se junta con lo que había, no se reemplaza: ver `juntarMensajes`.
        setMensajes((previos) => juntarMensajes(previos, llegado.mensajes));
        setHayAnteriores(llegado.hayAnteriores === true);
        setNoSePudoLeer(null);
        // **Lo que llega con el chat abierto se está leyendo.** Sin esto, lo que
        // el equipo contestaba mientras el cliente miraba volvía a contar como
        // sin leer apenas cerraba la ventana.
        if (abierta) {
          const hasta = anotarLeido(clienteId, llegado.mensajes, "");
          setLeidoHasta((previo) => (hasta > previo ? hasta : previo));
        }
      } catch {
        if (vivo) setNoSePudoLeer("No pudimos leer la conversación.");
      } finally {
        if (vivo) setLeyoUnaVez(true);
      }
    }

    traer();
    const parar = sondear(traer, abierta ? CADA : CADA_CERRADO);
    return () => {
      vivo = false;
      parar();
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
    setLeidoHasta(anotarLeido(clienteId, mensajes, leidoHasta));
  }

  /** Cerrar también es haber leído lo que estaba en pantalla. */
  function cerrar() {
    setAbierta(false);
    setError(null);
    setLeidoHasta(anotarLeido(clienteId, mensajes, leidoHasta));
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
      // Sin acceso, la pantalla se vuelve a pedir: aparece la puerta.
      if (r.sinAcceso) router.refresh();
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
    cerrar,
    mensajes,
    sinLeer,
    sinLeerAlAbrir,
    enviando,
    enviar,
    error: error ?? noSePudoLeer,
    cargando: !leyoUnaVez,
    anteriores: { hay: hayAnteriores, trayendo: trayendoAnteriores, onTraer: verLoAnterior },
  };
}
