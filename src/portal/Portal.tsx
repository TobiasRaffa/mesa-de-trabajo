"use client";

// El portal del cliente.
//
// La pantalla se parte en dos y la división es a propósito:
//
//   **A la izquierda, a lo alto, todo lo que no es el trabajo.** Quién es el
//   cliente, en qué carpeta está parado, a cuáles más puede entrar, cómo viene
//   la revisión, los botones y el link a Drive. Queda quieto mientras se baja.
//
//   **A la derecha, solo el trabajo.** Las piezas, como lista o como mes. Nada
//   más. Es lo que el cliente vino a mirar y no compite con nada.
//
// En el teléfono no hay ancho para dos columnas, así que la barra se acuesta
// arriba y el trabajo queda abajo.
//
// El estado vive acá y no más abajo porque la barra y la lista miran lo mismo:
// cuántas quedan, qué se puede enviar. Dos copias del mismo número es la forma
// segura de que un día no coincidan.

import { CALENDARIO_ACTIVO } from "@/dominio/agencia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { esperaAlCliente, type Evento, type Pieza } from "@/dominio/pieza";
import { Ampliada, type Lamina } from "@/ui/Ampliada";
import { Boton, BotonEnlace } from "@/ui/Boton";
import { Calendario, otroMes, type PiezaEnCalendario } from "@/ui/Calendario";
import {
  IconoDescargar,
  IconoDrive,
  IconoMensaje,
  IconoEnviar,
  IconoFlecha,
} from "@/ui/Icono";
import { Conversacion, juntarMensajes } from "@/ui/Conversacion";
import type { Mensaje } from "@/lib/conversaciones";
import type { Cambio } from "@/lib/piezas";
import {
  enviarRevision,
  escribirComoCliente,
  guardarCambiosDePieza,
  moverPieza,
  type PiezaParaElCliente,
} from "@/portal/acciones";
import { pasoActual, Seguimiento } from "@/ui/Seguimiento";
import { Ventana } from "@/ui/Ventana";
import { plazoEnPalabras, situacionDelPlazo } from "@/lib/fechas";
import { urlDeMiniatura } from "@/lib/miniaturas";
import { Miniatura } from "@/ui/Miniatura";
import { Marca, NOMBRE_DE_LA_AGENCIA } from "@/ui/Marca";
import type { CarpetaDeTrabajo, PortalDeCliente } from "@/portal/datos/cliente";
import { RevisarPieza, type PiezaAbierta } from "@/portal/RevisarPieza";
import { cuandoSePublica, enPalabrasElMes } from "@/dominio/tiempo";

type EnPantalla = PiezaAbierta;

/** Dónde recuerda este navegador hasta cuándo leyó el chat. */
const claveDeLeido = (clienteId: string) => `mesa-de-trabajo:leido:${clienteId}`;

/** Dónde recuerda este navegador con qué nombre se aprueba. */
const claveDeFirma = (clienteId: string) => `mesa-de-trabajo:firma:${clienteId}`;

/** Con qué nombre viene aprobando, o `null` si este navegador no lo sabe. */
function firmaDe(clienteId: string): string | null {
  try {
    return localStorage.getItem(claveDeFirma(clienteId));
  } catch {
    // Sin almacenamiento —modo privado, permisos— se pregunta cada vez.
    return null;
  }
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

/** Un identificador para un cambio recién escrito. */
function nuevoId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    // Navegadores viejos, o la página servida sin https en una red local.
    return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function Portal({ datos }: { datos: PortalDeCliente }) {
  const [carpetaId, setCarpetaId] = useState(datos.carpetas[0]?.id ?? null);
  const carpeta = datos.carpetas.find((c) => c.id === carpetaId) ?? null;

  if (!carpeta) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <div className="max-w-md">
          {/* **Con la marca y con su nombre.** Esta pantalla salía pelada: un
              título gris en el medio de una página en blanco, sin decir de
              quién es la herramienta ni a quién le está hablando. Quien entra
              por un link y encuentra eso no sabe si le erró a la dirección. */}
          <Marca className="mb-8" />
          <p className="font-mono text-micro font-bold uppercase tracking-widest text-apagado">
            {datos.cliente.nombre}
          </p>
          <h1 className="mt-2 text-titulo font-extrabold tracking-tight">
            Todavía no hay nada para revisar
          </h1>
          {/*
            **Lo que hace aparecer una pieza es la entrega, no la subida.**
            El texto decía «cuando la agencia suba archivos» y quedó de cuando
            subir a Drive alcanzaba para que el cliente lo viera. Desde que hay
            un botón «Entregar», eso es mentira en el peor momento: alguien del
            otro lado lee que no subimos nada cuando en realidad está todo
            subido y falta que alguien lo entregue.
          */}
          {/* Sin carpetas no hay conversación que abrir —el hilo cuelga de
              una carpeta— así que lo único honesto es decir por dónde
              preguntar.

              **El párrafo faltaba.** Los dos comentarios de arriba discutían
              en detalle qué tenía que decir y debajo no había texto: quedaba
              el nombre del cliente y un título solo, que es lo primero que ve
              un cliente nuevo. */}
          <p className="mt-3 text-normal text-tinta-suave">
            Cuando el equipo te entregue algo, lo vas a ver acá. Si esperabas
            ver algo, escribinos por donde nos venís hablando.
          </p>
        </div>
      </div>
    );
  }

  // La `key` es lo que hace que cambiar de carpeta empiece de cero: React
  // desmonta la revisión anterior en vez de arrastrar sus piezas a la nueva.
  return (
    <Revision
      key={carpeta.id}
      datos={datos}
      carpeta={carpeta}
      onElegirCarpeta={setCarpetaId}
    />
  );
}

function Revision({
  datos,
  carpeta,
  onElegirCarpeta,
}: {
  datos: PortalDeCliente;
  carpeta: CarpetaDeTrabajo;
  onElegirCarpeta: (id: string) => void;
}) {
  // El estado viene del servidor y vuelve al servidor. El navegador ya no es
  // la memoria de nada: revisar desde el teléfono y seguir en la computadora
  // tiene que encontrar lo mismo, y la agencia tiene que poder enterarse.
  const desdeElServidor = useCallback(
    () =>
      carpeta.piezas.map((p) => ({
        ...p,
        rondasIncluidas: datos.rondasIncluidas,
        rondasExtra: p.rondasExtra,
      })),
    [carpeta.piezas, datos.rondasIncluidas]
  );

  const [piezas, setPiezas] = useState<EnPantalla[]>(desdeElServidor);

  /**
   * Cuando el servidor manda datos nuevos, la pantalla se vuelve a sembrar.
   *
   * Sin esto, `useState` guardaba una foto del primer dibujo y no la soltaba
   * más: la agencia cambiaba una fecha en el calendario, el servidor la
   * mandaba bien, y la pantalla seguía mostrando la vieja. **El servidor manda
   * sobre lo suyo**, y lo que el cliente hace vuelve por las acciones.
   *
   * La firma es de contenido y no de identidad: React arma un arreglo nuevo en
   * cada dibujo, así que comparar por referencia se dispararía siempre.
   */
  const firma = JSON.stringify(
    carpeta.piezas.map((p) => [
      p.id,
      p.estado,
      p.ronda,
      p.enviada,
      p.publicaEl?.getTime() ?? 0,
      p.cambios.length,
    ])
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPiezas(desdeElServidor());
    // `desdeElServidor` cambia en cada dibujo; la firma es lo que de verdad
    // dice si el servidor mandó otra cosa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma]);
  const [abierta, setAbierta] = useState<string | null>(null);
  /**
   * Con qué nombre viene aprobando, según este navegador.
   *
   * Se lee al abrir una pieza y no al dibujar la pantalla: `localStorage` no
   * existe en el servidor, y esta pantalla se dibuja primero allá.
   */
  const [firmaGuardada, setFirmaGuardada] = useState<string | null>(null);

  function abrirPieza(id: string) {
    setFirmaGuardada(firmaDe(datos.cliente.id));
    setAbierta(id);
  }
  const [ampliada, setAmpliada] = useState<Lamina[] | null>(null);
  const [confirmando, setConfirmando] = useState<null | { soloEsta?: string }>(null);
  /** Qué pieza está por aprobarse: se pregunta quién aprueba antes de hacerlo. */
  const [aprobando, setAprobando] = useState<string | null>(null);
  const [descargas, setDescargas] = useState(false);
  const [vista, setVista] = useState<"mes" | "semana" | "lista">("mes");
  const [conversando, setConversando] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  /**
   * Si se pidió ver lo de antes.
   *
   * Una vez pedido, **también se pregunta entero cada vez**: si no, la vuelta
   * siguiente del reloj traería solo el hilo vivo y le borraría de la pantalla
   * lo que acababa de traer.
   */
  const [conversacionEntera, setConversacionEntera] = useState(false);
  const [hayAnteriores, setHayAnteriores] = useState(false);
  const [trayendoAnteriores, setTrayendoAnteriores] = useState(false);
  /**
   * Hasta cuándo leyó este cliente.
   *
   * Del lado del portal no hay sesión de persona, así que la marca vive en el
   * navegador: es el único lugar que sabe quién está mirando. Del lado de la
   * agencia sí está en el servidor, porque ahí el equipo comparte la bandeja.
   */
  const [leidoHasta, setLeidoHasta] = useState<string>("");
  const [enviandoMensaje, setEnviandoMensaje] = useState(false);
  const [rechazo, setRechazo] = useState<string | null>(null);
  // **El fallo del chat va adentro del chat.** Iba al mismo aviso que el resto
  // de la pantalla, que queda tapado por la ventana de la conversación: el
  // mensaje no salía, el campo seguía con lo escrito y el cliente creía que lo
  // había mandado.
  const [falloDelChat, setFalloDelChat] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  /** Qué pieza está esperando al servidor. Bloquea el doble clic. */
  const [ocupada, setOcupada] = useState<string | null>(null);

  /**
   * Si ya hay algo en camino, ahora mismo.
   *
   * **No alcanza con apagar el botón.** Apagarlo pasa por un dibujado, y cinco
   * clics en el mismo instante —un doble clic nervioso, una conexión lenta—
   * salen todos antes de que eso ocurra. El primero aprobaba y los demás
   * volvían rechazados por el dominio, que hace bien su trabajo: la pieza
   * quedaba aprobada una sola vez... y con un cartel rojo encima diciendo que
   * no se podía. Tocaste, funcionó, y la pantalla te dice que salió mal.
   *
   * Una marca que se lee y se escribe en el acto no espera a ningún dibujado.
   */
  const enCamino = useRef(false);

  /**
   * La conversación vive en el servidor, no en este navegador.
   *
   * Tiene que ser así porque tiene dos lados: el cliente escribe acá y la
   * agencia contesta desde la app de gestión. Se pregunta al abrir la pantalla
   * y cada tanto mientras el chat está abierto, que es cuando importa
   * enterarse rápido de lo que dijo el otro.
   */
  useEffect(() => {
    let vivo = true;

    async function traer() {
      try {
        const desde = `/api/conversacion/${datos.cliente.id}${
          conversacionEntera ? "?entera=si" : ""
        }`;
        const r = await fetch(desde, { cache: "no-store" });
        if (!r.ok) return;
        const llegado = (await r.json()) as {
          mensajes: Mensaje[];
          hayAnteriores?: boolean;
        };
        // Si la pantalla ya se desmontó, guardar sería escribir en el aire.
        if (vivo) {
          // Se junta con lo que había, no se reemplaza: ver `juntarMensajes`.
          setMensajes((previos) => juntarMensajes(previos, llegado.mensajes));
          setHayAnteriores(llegado.hayAnteriores === true);
        }
      } catch {
        // Sin conexión no se rompe nada: se sigue viendo lo último que llegó.
      }
    }

    traer();
    // Preguntar cada seis segundos solo mientras el chat está abierto. Con el
    // chat cerrado, el número del botón se actualiza al abrirlo y alcanza.
    if (!conversando) return;
    const cada = setInterval(traer, 6000);
    return () => {
      vivo = false;
      clearInterval(cada);
    };
  }, [datos.cliente.id, conversando, conversacionEntera]);

  /** Trae los mensajes viejos, los que quedaron guardados aparte. */
  async function verLoAnterior() {
    setTrayendoAnteriores(true);
    try {
      const r = await fetch(`/api/conversacion/${datos.cliente.id}?entera=si`, {
        cache: "no-store",
      });
      if (!r.ok) return;
      const { mensajes: llegaron } = (await r.json()) as { mensajes: Mensaje[] };
      setMensajes((previos) => juntarMensajes(previos, llegaron));
      setHayAnteriores(false);
      setConversacionEntera(true);
    } catch {
      // Se queda como estaba: el botón sigue ahí para volver a intentar.
    } finally {
      setTrayendoAnteriores(false);
    }
  }

  // Hasta cuándo leyó este navegador. Se recupera una vez, al montar.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLeidoHasta(localStorage.getItem(claveDeLeido(datos.cliente.id)) ?? "");
    } catch {}
  }, [datos.cliente.id]);

  /** Cuántos faltaban leer al abrir el chat: ahí arranca la conversación. */
  const [sinLeerAlAbrir, setSinLeerAlAbrir] = useState(0);

  /** Abrir el chat es leerlo. */
  function abrirElChat() {
    // Se anota antes de marcarlo leído, porque marcarlo deja el número en cero
    // y la pantalla ya no sabría dónde empezaba lo nuevo.
    setSinLeerAlAbrir(sinLeer);
    setConversando(true);
    const hasta = leidoAlAbrir(mensajes, leidoHasta);
    setLeidoHasta(hasta);
    try {
      localStorage.setItem(claveDeLeido(datos.cliente.id), hasta);
    } catch {}
  }

  /**
   * Lo que el equipo dijo y este cliente todavía no leyó.
   *
   * Los avisos de la aplicación no cuentan: no son alguien hablando.
   */
  const sinLeer = mensajes.filter(
    (m) => m.de === "agencia" && m.cuando > leidoHasta
  ).length;

  /**
   * Manda un mensaje al equipo.
   *
   * **No hay respuesta automática, ni la va a haber.** La aplicación anota lo
   * que se dijo; contestar es de una persona.
   */
  async function enviarMensaje(texto: string): Promise<boolean> {
    setEnviandoMensaje(true);
    try {
      const r = await escribirComoCliente(carpeta.id, texto);
      if (r.ok) {
        setMensajes((previos) => juntarMensajes(previos, r.mensajes));
        setFalloDelChat(null);
        return true;
      }
      setFalloDelChat(r.motivo);
      return false;
    } catch {
      setFalloDelChat("No pudimos mandar el mensaje. Probá de nuevo.");
      return false;
    } finally {
      setEnviandoMensaje(false);
    }
  }

  /** Reemplaza una pieza con lo que devolvió el servidor. */
  function refrescar(id: string, estado: PiezaParaElCliente) {
    setPiezas((antes) => antes.map((p) => (p.id === id ? { ...p, ...estado } : p)));
  }

  /**
   * Aplica un evento del dominio, pero del lado del servidor.
   *
   * Las reglas siguen siendo las mismas —`aplicar()` corre allá—, y lo que
   * vuelve es la pieza ya guardada. Sin optimismo a propósito: la pantalla
   * muestra lo que de verdad quedó, no lo que esperábamos que quedara.
   */
  async function mover(id: string, evento: Evento) {
    if (enCamino.current) return;
    enCamino.current = true;
    setOcupada(id);
    try {
      const r = await moverPieza(carpeta.id, id, evento);
      if (r.ok) {
        setRechazo(null);
        refrescar(id, r.pieza);
      } else {
        setRechazo(r.motivo);
      }
    } catch {
      setRechazo("No pudimos guardar eso. Probá de nuevo.");
    } finally {
      enCamino.current = false;
      setOcupada(null);
    }
  }

  async function cambiosDe(id: string, siguientes: Cambio[]) {
    if (enCamino.current) return;
    enCamino.current = true;
    setOcupada(id);
    try {
      const r = await guardarCambiosDePieza(carpeta.id, id, siguientes);
      if (r.ok) {
        setRechazo(null);
        refrescar(id, r.pieza);
      } else {
        setRechazo(r.motivo);
      }
    } catch {
      setRechazo("No pudimos guardar los cambios. Probá de nuevo.");
    } finally {
      enCamino.current = false;
      setOcupada(null);
    }
  }

  async function enviar(soloEsta?: string) {
    setConfirmando(null);
    if (enCamino.current) return;
    enCamino.current = true;
    setOcupada(soloEsta ?? "todas");
    try {
      const r = await enviarRevision(carpeta.id, soloEsta);
      if (r.ok) {
        setPiezas((antes) =>
          antes.map((p) => (r.piezas[p.id] ? { ...p, ...r.piezas[p.id] } : p))
        );
        setAbierta(null);
        setRechazo(null);
        // Lo que se dice es lo que pasó. Un «ya está» sobre algo que no salió
        // deja al cliente esperando una respuesta que nadie le debe.
        setAviso(
          r.cuantas === 0
            ? "No había nada para enviar."
            : soloEsta
              ? "Enviamos esa pieza al equipo."
              : "Enviamos la revisión al equipo."
        );
      } else {
        setRechazo(r.motivo);
      }
    } catch {
      setRechazo("No pudimos enviar la revisión. Probá de nuevo.");
    } finally {
      enCamino.current = false;
      setOcupada(null);
    }
  }

  const sinDecidir = piezas.filter(
    (p) => !p.enviada && (p.estado === "entregada" || p.estado === "en_revision")
  );
  /**
   * Lo que de verdad viaja al equipo: lo que tiene cambios escritos sin mandar.
   *
   * **Estaban también las aprobadas, y aprobar es inmediato.** Una pieza que el
   * cliente aprobó queda `final` y con `enviada` en falso —nunca formó parte de
   * una revisión— así que contaba acá, y el efecto era el peor posible: con
   * todo aprobado, el cartel de la barra decía «Nada pendiente de tu lado» y
   * justo abajo el botón principal seguía verde y encendido; el cliente lo
   * tocaba, el cartel de confirmación le listaba la pieza **aprobada** como si
   * fuera a viajar, y al confirmar la aplicación contestaba «Enviamos la
   * revisión al equipo» sin haber mandado nada ni avisado a nadie.
   *
   * O sea: el cliente se quedaba esperando una respuesta a algo que nunca
   * salió, y del otro lado nadie se enteraba de que había alguien esperando.
   */
  const paraEnviar = piezas.filter(
    // **Y con algo escrito.** Una pieza puede quedar en `cambios_marcados` con
    // la lista vacía —se escribe un cambio y se borra—, y desde la barra se
    // podía mandar igual: al equipo le llegaba «pidió cambios» sin un solo
    // cambio, y al cliente se le gastaba una vuelta de las incluidas.
    (p) => !p.enviada && p.estado === "cambios_marcados" && p.cambios.length > 0
  );
  const aprobadas = piezas.filter((p) => p.estado === "final");
  const conFecha = piezas.filter((p) => p.publicaEl);

  /**
   * Cuántas piezas de una carpeta esperan al cliente.
   *
   * Es la misma pregunta que contesta `enTuCancha` para la carpeta abierta,
   * pero para cualquiera de la lista: la barra necesita saberlo de todas sin
   * abrirlas.
   *
   * **La contesta el dominio.** Estaba escrita a mano tres veces en este
   * archivo —acá, en `enTuCancha` y en la condición del plazo—, y el
   * comentario de `esperaAlCliente` ya decía «se contaba a mano en tres
   * lugares». El portal era uno de esos tres. Con un estado nuevo, el renglón
   * de la carpeta, el cartel de «para revisar» y el semáforo del plazo podían
   * contestar distinto.
   */
  function pendientesDe(c: CarpetaDeTrabajo): number {
    return c.piezas.filter(esperaAlCliente).length;
  }

  // **En qué cancha está cada pieza, dicho con todas las letras.** La
  // pregunta que el cliente se hace al entrar es «¿tengo que hacer algo?», y
  // una lista pareja no la contesta: hay que leer el estado de cada renglón.
  // Así que la lista se parte en tres: lo que espera su decisión, lo que ya
  // tiene el equipo, y lo aprobado. Una pieza que se manda al equipo se va del
  // primer grupo sola; cuando vuelve, vuelve a aparecer ahí.
  const enTuCancha = piezas.filter(esperaAlCliente);
  const canceladas = piezas.filter((p) => p.estado === "cancelada");
  const conElEquipo = piezas.filter(
    (p) => p.estado !== "final" && p.estado !== "cancelada" && !enTuCancha.includes(p)
  );
  const grupos = [
    {
      clave: "vos",
      titulo: "Para revisar",
      tono: "bg-lima text-tinta",
      piezas: enTuCancha,
    },
    {
      clave: "equipo",
      titulo: "En proceso",
      tono: "bg-hueco text-tinta-suave",
      piezas: conElEquipo,
    },
    {
      clave: "aprobadas",
      titulo: "Aprobadas",
      tono: "bg-hueco text-tinta-suave",
      piezas: aprobadas,
    },
    {
      clave: "canceladas",
      titulo: "Canceladas",
      tono: "bg-hueco text-apagado",
      piezas: canceladas,
    },
  ];

  // **Resuelta es lo que ya no espera nada suyo.** Se contaba como resuelta
  // toda pieza que no estuviera «entregada» ni «en revisión», así que una con
  // cambios marcados sin enviar —que sí espera al cliente, es justo lo que
  // tiene que mandar— sumaba al avance: la barra decía «8 de 8 resueltas»
  // arriba de un cartel que decía «3 piezas esperan tu decisión».
  const resueltas = piezas.length - enTuCancha.length;
  const avance = piezas.length === 0 ? 0 : Math.round((resueltas / piezas.length) * 100);

  const enCalendario = (p: EnPantalla): PiezaEnCalendario => ({
    id: p.id,
    nombre: p.nombre,
    publicaEl: p.publicaEl!,
    miniatura: urlDeMiniatura(p.driveFileId, 220, p.modificado),
    paso: pasoActual(
      p.versiones.map((v) => v.numero),
      p.ronda,
      p.rondasIncluidas,
      p.estado === "final"
    ),
    aprobada: p.estado === "final",
  });

  // El calendario existe solo si la agencia marcó esta carpeta como calendario.
  // Si no la marcó, hay lista y nada más.
  const hayCalendario =
    CALENDARIO_ACTIVO && carpeta.vista === "calendario" && conFecha.length > 0;

  /**
   * En qué mes arranca el calendario.
   *
   * **El más temprano, no el que Drive devolvió primero.** Se tomaba
   * `conFecha[0]`, o sea el orden de la carpeta: con una pieza de noviembre
   * antes que las de septiembre, el cliente abría su link y veía noviembre
   * vacío, y lo que tenía que mirar parecía no existir.
   */
  const primerMes = useMemo(() => {
    if (conFecha.length === 0) return new Date();
    return new Date(Math.min(...conFecha.map((p) => p.publicaEl!.getTime())));
  }, [conFecha]);

  // **Y se puede cambiar de mes.** El mes era una constante: una campaña que
  // cruza de septiembre a octubre tenía la mitad de las piezas en una pantalla
  // a la que no se llegaba desde ningún lado.
  const [mesVisible, setMesVisible] = useState<Date | null>(null);
  const mes = mesVisible ?? primerMes;
  const nombreDelMes = hayCalendario ? enPalabrasElMes(mes) : "";

  // El mes es el de Buenos Aires, igual que el encabezado y la grilla: con la
  // hora del navegador, desde Sídney el título nombraba el mes anterior.
  const moverMes = (paso: -1 | 1) => setMesVisible(otroMes(mes, paso));

  const abiertaIndice = piezas.findIndex((p) => p.id === abierta);
  const piezaAbierta = abiertaIndice >= 0 ? piezas[abiertaIndice] : null;

  return (
    /*
      **En el teléfono, el trabajo va primero.**

      La barra oscura era lo primero de la página y medía más de una pantalla
      entera: el logo, el nombre del cliente en tipografía grande, un botón a
      Drive, la lista de carpetas, el cartel de estado y tres botones. El
      cliente abría el link que le mandaron y **no veía ni una pieza** hasta
      pasar pantalla y media de adornos —justo lo único que vino a mirar—.

      Ahora son tres bloques que se ordenan distinto según el ancho:

        1. Quién y dónde: arriba en las dos.
        2. El trabajo: en el teléfono, apenas abajo del encabezado.
        3. Las acciones: en el teléfono, **pegadas abajo**, al alcance del
           pulgar y sin empujar nada; en pantalla grande, al pie de la columna,
           como estaban.

      En pantalla grande es una grilla de dos columnas y dos filas: los bloques
      1 y 3 se apilan en la izquierda y el trabajo ocupa la derecha entera. Se
      ve igual que antes.
    */
    <div
      className="flex min-h-screen flex-col
                 lg:grid lg:grid-cols-[20rem_1fr] lg:grid-rows-[1fr_auto] lg:items-stretch"
    >

      {/* ================== 1. Quién sos y dónde estás parado ============== */}
      <aside
        className="order-1 flex w-full flex-col gap-4 bg-tinta px-6 pb-4 pt-6 text-lienzo
                   lg:col-start-1 lg:row-start-1 lg:gap-6 lg:overflow-y-auto lg:p-6"
      >
        <Marca tono="sobre_oscuro" />

        <div>
          {/* Más chico en el teléfono: el nombre de un cliente largo se comía
              dos renglones de tipografía enorme antes de llegar al trabajo. */}
          <h1 className="text-guia font-extrabold leading-tight tracking-tight lg:text-titulo">
            {datos.cliente.nombre}
          </h1>
          {/* La puerta a la carpeta entera del cliente en Drive. **En el
              teléfono no va**: la misma puerta está veinte píxeles más abajo,
              al lado del nombre de la carpeta, con el mismo texto. Dos botones
              iguales que llevan a lugares distintos confunden más de lo que
              ayudan, y acá el espacio se paga caro. */}
          {datos.cliente.enlaceDrive && (
            <a
              href={datos.cliente.enlaceDrive}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 hidden min-h-8 items-center gap-1.5 rounded-full border border-lienzo/35 px-3
                         text-micro font-bold tracking-tight text-lienzo/85 transition-colors hover:bg-lienzo/10
                         lg:inline-flex"
            >
              <IconoDrive />
              Ver carpeta en Drive
            </a>
          )}
        </div>

        {/*
          Las carpetas que la agencia dejó a la vista.

          **Se muestran aunque haya una sola.** Estaban escondidas hasta que
          hubiera dos, con la idea de no dibujar un menú de un solo renglón. El
          resultado era peor: el cliente entraba y no veía en qué carpeta
          estaba parado ni cuántas piezas había adentro —el título grande es el
          nombre del cliente, no el del trabajo—, y cuando apareciera la segunda
          carpeta le cambiaba la pantalla de lugar.
        */}
        {/* **Con una sola carpeta, en el teléfono no se dibuja.** El argumento
            para mostrarla siempre era bueno en pantalla grande —saber en cuál
            estás parado— pero en el teléfono el nombre de la carpeta es el
            título grande que viene justo abajo: la lista de un renglón repite
            lo mismo y empuja el trabajo fuera de la primera pantalla. Con dos
            o más sí hace falta, porque ahí hay algo que elegir. */}
        {datos.carpetas.length > 0 && (
          <nav
            aria-label="Carpetas"
            className={datos.carpetas.length === 1 ? "hidden lg:block" : undefined}
          >
            <p className="font-mono text-micro font-bold uppercase tracking-widest text-lienzo/60">
              Carpetas
            </p>
            {/*
              En el teléfono van en fila y se corren de costado: en columna, la
              barra se comía la pantalla entera antes de llegar al trabajo. En
              pantalla grande sobra alto y la columna se lee mejor.
            */}
            <ul className="mt-2 flex gap-2 overflow-x-auto lg:flex-col lg:gap-0 lg:overflow-visible">
              {datos.carpetas.map((c) => {
                const actual = c.id === carpeta.id;
                return (
                  <li key={c.id} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      onClick={() => onElegirCarpeta(c.id)}
                      aria-current={actual ? "page" : undefined}
                      className={`flex min-h-toque w-full items-center justify-between gap-3 rounded-campo px-4 text-left
                                  text-normal font-bold tracking-tight transition-colors ${
                                    actual
                                      ? "bg-lienzo text-tinta"
                                      : "text-lienzo/75 hover:bg-lienzo/10 hover:text-lienzo"
                                  }`}
                    >
                      <span className="min-w-0 truncate">{c.nombre}</span>
                      {/* **Cuántas esperan al cliente, no cuántas hay.** Era el
                          total, así que una carpeta con todo aprobado seguía
                          mostrando «8» al lado del nombre: el número más
                          parecido a una notificación de la pantalla contaba
                          cosas que no hay que hacer. Sin nada pendiente, va sin
                          número. */}
                      {pendientesDe(c) > 0 && (
                        <span
                          className={`shrink-0 rounded-full px-1.5 font-mono text-micro font-extrabold ${
                            actual ? "bg-tinta text-lienzo" : "bg-lima text-tinta"
                          }`}
                        >
                          {pendientesDe(c)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

      </aside>

      {/* ==================== 3. Lo que se puede hacer ===================== */}
      {/*
        Al pie de la columna en pantalla grande —son el final del recorrido, no
        el principio— y **pegadas abajo en el teléfono**, que es donde está el
        pulgar y donde no le roban lugar a lo que hay que mirar.
      */}
      <div
        className="order-3 sticky bottom-0 z-10 flex flex-col gap-2 border-t border-lienzo/15
                   bg-tinta px-6 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 text-lienzo
                   lg:static lg:col-start-1 lg:row-start-2 lg:border-t-0 lg:p-6 lg:pt-0"
      >
          {/* Cuántas esperan al cliente, en el color de la marca. Es la
              respuesta a lo primero que se pregunta al entrar.

              **En el teléfono va arriba, con el trabajo.** Esta barra está
              pegada abajo, donde está el pulgar, y ahí solo tiene que haber
              lo que se puede hacer: el cartel es información, no una acción, y
              entre él y los tres botones se comían casi un tercio de la
              pantalla antes de mostrar una sola pieza. */}
          <p
            className={`mb-2 hidden items-baseline gap-2 border-l-4 py-1 pl-3 lg:flex ${
              enTuCancha.length > 0 ? "border-lima text-lienzo" : "border-lienzo/20 text-lienzo/60"
            }`}
          >
            {enTuCancha.length > 0 ? (
              <>
                <span className="cifras text-guia font-extrabold leading-none">
                  {enTuCancha.length}
                </span>{" "}
                <span className="text-menudo font-semibold">
                  {enTuCancha.length === 1 ? "pieza para revisar" : "piezas para revisar"}
                </span>
              </>
            ) : (
              <span className="text-menudo font-semibold">Nada pendiente</span>
            )}
          </p>
        {/* **Aparece cuando hay algo para mandar, y si no, no está.** Estaba
            siempre, apagado: el elemento más grande y más verde de la pantalla,
            inservible, justo debajo de un cartel que dice «Nada pendiente de tu
            lado». Un botón principal que no se puede apretar no es una ayuda,
            es una pregunta sin respuesta —«¿me falta algo?»— y encima corre
            hacia abajo lo que sí hay que mirar. */}
        {paraEnviar.length > 0 && (
          <Boton
            variante="principal"
            ancho
            onClick={() => setConfirmando({})}
            disabled={ocupada !== null}
          >
            <IconoEnviar />
            Enviar revisión
          </Boton>
        )}

          {/* Los dos de apoyo, en un renglón compacto abajo: en la columna de
              pantalla grande siguen uno debajo del otro. */}
          <div className="flex gap-2 lg:flex-col">
          <button
            type="button"
            onClick={abrirElChat}
            className="inline-flex min-h-toque min-w-0 flex-1 items-center justify-center gap-2 rounded-full border-2
                       border-lienzo/35 px-4 text-normal font-bold tracking-tight text-lienzo
                       transition-colors hover:bg-lienzo/10 lg:px-5"
          >
            <IconoMensaje />
            {/* En el teléfono, la palabra sola: dos botones de apoyo en un
                renglón de 375 píxeles no entran con la frase entera. */}
            <span className="truncate">
              Hablar<span className="hidden sm:inline"> con el equipo</span>
            </span>
            {/* Lo que falta leer, no cuántos hay. Un número que dice «14» para
                siempre no dice nada; el que importa baja a cero al abrir. */}
            {sinLeer > 0 && (
              <span className="rounded-full bg-lima px-2 font-mono text-micro font-bold text-tinta">
                {sinLeer}
              </span>
            )}
          </button>

          {/* Apagado hasta que haya algo aprobado, **y diciendo por qué**. Un
              botón gris sin explicación se lee como una falla de la página: el
              cliente prueba, no pasa nada, y no tiene forma de saber si le
              falta hacer algo o si está roto. */}
          {/* **No está hasta que hay algo para descargar.** Estaba siempre,
              apagado, con el motivo escondido en un `title` que en el teléfono
              no existe: el cliente tocaba, no pasaba nada, y no tenía forma de
              saber si le faltaba hacer algo o si la página estaba rota. Es el
              mismo razonamiento que ya se había aplicado seis líneas más
              arriba con «Enviar revisión». */}
          {aprobadas.length > 0 && (
            <button
              type="button"
              onClick={() => setDescargas(true)}
              className="inline-flex min-h-toque min-w-0 flex-1 items-center justify-center gap-2 rounded-full border-2
                         border-lienzo/35 px-4 text-normal font-bold tracking-tight text-lienzo
                         transition-colors hover:bg-lienzo/10 lg:px-5"
            >
              <IconoDescargar />
              <span className="truncate">
                Descargar<span className="hidden sm:inline"> lo aprobado</span>
              </span>
            </button>
          )}
          </div>
      </div>

      {/* ============================ El trabajo ========================== */}
      {/* ========================= 2. El trabajo ========================== */}
      <main
        className="order-2 min-w-0 flex-1 px-5 py-8 sm:px-8
                   lg:col-start-2 lg:row-span-2 lg:row-start-1"
      >
        {/* **Se anuncian.** Eran dos párrafos pelados: quien usa un lector de
            pantalla tocaba «Enviar revisión», la ventana se cerraba y no se
            enteraba de que había salido. El mismo mensaje adentro de
            `RevisarPieza` ya se anunciaba, y la puerta también. */}
        {aviso && (
          <p
            role="status"
            className="mb-5 border-l-4 border-acento bg-acento-tenue px-5 py-4 text-normal font-semibold text-acento"
          >
            {aviso}
          </p>
        )}
        {rechazo && (
          <p
            role="alert"
            className="mb-5 border-l-4 border-espera-borde bg-espera-tenue px-5 py-4 text-normal font-semibold text-espera"
          >
            {rechazo}
          </p>
        )}

        {/* Lo que espera al cliente, arriba de lo que tiene que mirar. En
            pantalla grande vive en la columna de la izquierda. */}
        {enTuCancha.length > 0 && (
          <p className="mb-4 flex items-baseline gap-2 border-l-4 border-lima py-1 pl-3 text-tinta lg:hidden">
            <span className="cifras text-guia font-extrabold leading-none">
              {enTuCancha.length}
            </span>
            <span className="text-menudo font-semibold">
              {enTuCancha.length === 1 ? "pieza para revisar" : "piezas para revisar"}
            </span>
          </p>
        )}

        {/* El título es el nombre de la carpeta, y el avance va pegado a él:
            «cuánto me falta» es una propiedad de esto que estoy mirando, no un
            dato suelto en otra columna.

            **El encabezado es un renglón, y se cierra con una raya.** El link a
            la carpeta en Drive vivía suelto abajo, como si fuera otra cosa; es
            parte de lo que se dice de la carpeta, así que va al lado del
            nombre. La raya separa lo que describe la carpeta de lo que hay
            adentro, igual que en las pantallas de gestión. */}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b-2 border-tinta pb-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            {/* Más chico en el teléfono, por la misma razón que el nombre del
                cliente: cada renglón de tipografía enorme acá abajo es una
                pieza menos que se ve al abrir el link. */}
            <h2 className="min-w-0 text-guia font-extrabold leading-tight tracking-tight lg:text-titulo">
              {carpeta.nombre}
            </h2>
            {carpeta.enlaceDrive && (
              <a
                href={carpeta.enlaceDrive}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex min-h-toque items-center gap-1.5 rounded-full border border-tinta/40 px-3
                           text-micro font-bold tracking-tight text-tinta transition-colors
                           hover:bg-hueco sm:min-h-8"
              >
                <IconoDrive />
                Ver carpeta en Drive
              </a>
            )}
          </div>

          <div className="min-w-44">
            <p className="flex items-baseline gap-2">
              <span className="cifras text-guia font-extrabold leading-none tracking-tight">
                {resueltas}
              </span>
              <span className="text-normal font-semibold text-apagado">
                de {piezas.length} resueltas
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-hueco">
              <div
                className="h-full bg-acento transition-[width] duration-300"
                style={{ width: `${avance}%` }}
                role="progressbar"
                aria-valuenow={avance}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Piezas resueltas"
              />
            </div>
          </div>
        </div>

        {hayCalendario && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label="Cómo mirar la carpeta"
              className="flex overflow-hidden rounded-full border-2 border-tinta"
            >
              {(["mes", "semana", "lista"] as const).map((modo) => (
                <button
                  key={modo}
                  role="tab"
                  aria-selected={vista === modo}
                  onClick={() => setVista(modo)}
                  className={`min-h-toque px-5 text-normal font-bold capitalize tracking-tight transition-colors ${
                    vista === modo ? "bg-tinta text-lienzo" : "text-tinta hover:bg-hueco"
                  }`}
                >
                  {modo}
                </button>
              ))}
            </div>

            {vista !== "lista" && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moverMes(-1)}
                  aria-label="Mes anterior"
                  className="grid h-11 w-11 place-items-center rounded-full border-2 border-tinta text-tinta transition-colors hover:bg-hueco"
                >
                  <IconoFlecha className="rotate-180" />
                </button>
                <p className="min-w-44 text-center text-titulo font-extrabold capitalize tracking-tight">
                  {nombreDelMes}
                </p>
                <button
                  type="button"
                  onClick={() => moverMes(1)}
                  aria-label="Mes siguiente"
                  className="grid h-11 w-11 place-items-center rounded-full border-2 border-tinta text-tinta transition-colors hover:bg-hueco"
                >
                  <IconoFlecha />
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-5">
          {hayCalendario && vista !== "lista" ? (
            <>
              <Calendario
                modo={vista}
                mes={mes}
                piezas={conFecha.map(enCalendario)}
                onAbrir={abrirPieza}
              />
              {/* «Hay N en otros meses» ya lo dice el calendario. */}
            </>
          ) : (
            <div className="flex flex-col gap-8">
              {grupos.map(
                (grupo) =>
                  grupo.piezas.length > 0 && (
                    <section key={grupo.clave} aria-label={grupo.titulo}>
                      <h3 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span
                          className={`rounded-full px-3 py-1 font-mono text-micro font-bold uppercase tracking-widest ${grupo.tono}`}
                        >
                          {grupo.titulo} · {grupo.piezas.length}
                        </span>
                      </h3>
            <ul className="mt-3 divide-y divide-linea border-y border-linea">
              {grupo.piezas.map((pieza) => (
                <li key={pieza.id} className="flex items-center gap-2">
                  {/* El link va afuera del botón y no adentro: un enlace
                      adentro de un botón es HTML inválido, y el navegador
                      resuelve el conflicto como quiere. */}
                  <button
                    type="button"
                    onClick={() => abrirPieza(pieza.id)}
                    className="flex min-w-0 flex-1 items-center gap-4 py-4 text-left transition-colors hover:bg-hueco/60"
                  >
                    <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-campo bg-tinta">
                      <Miniatura
                        src={urlDeMiniatura(pieza.driveFileId, 220, pieza.modificado)}
                        alt=""
                        nombre={pieza.nombre}
                        rotulo={pieza.esPdf ? "PDF" : undefined}
                        tono="oscuro"
                        className="absolute inset-0 h-full w-full object-contain"
                      />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-guia font-bold leading-snug">
                        {pieza.nombre}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-2">
                        <Seguimiento
                          vueltas={pieza.versiones.map((v) => v.numero)}
                          ronda={pieza.ronda}
                          rondasIncluidas={pieza.rondasIncluidas}
                          rondasExtra={pieza.rondasExtra}
                          aprobada={pieza.estado === "final"}
                          compacto
                        />
                        {/* Decía «V2» en la pastilla y «2 vueltas» al lado: el
                            mismo dato en dos vocabularios, en el mismo
                            renglón. Lo que aporta —que hubo versiones
                            anteriores— ya lo dice el número de la pastilla. */}
                        {pieza.publicaEl && (
                          <span className="text-micro font-semibold uppercase tracking-wider text-apagado">
                            {cuandoSePublica(pieza.publicaEl)}
                          </span>
                        )}
                        {pieza.enviada && (
                          <span className="text-micro font-semibold uppercase tracking-wider text-apagado">
                            · enviada
                          </span>
                        )}
                        {/* Hasta cuándo se lo espera. Es el mismo plazo que ve
                            la agencia: sin esto, «vence mañana» era un dato que
                            tenía todo el mundo menos quien tenía que decidir. */}
                        {pieza.vence && esperaAlCliente(pieza) && (
                            <span
                              className={`text-micro font-extrabold uppercase tracking-wider ${
                                situacionDelPlazo(pieza.vence).situacion === "vencido"
                                  ? "text-alerta"
                                  : "text-espera"
                              }`}
                            >
                              {plazoEnPalabras(pieza.vence)}
                            </span>
                          )}
                      </span>
                      {pieza.cambios.length > 0 && (
                        <span className="mt-1 block truncate text-menudo text-apagado">
                          {pieza.cambios.length}{" "}
                          {pieza.cambios.length === 1
                            ? "cambio anotado"
                            : "cambios anotados"}
                          : {pieza.cambios[0].texto}
                        </span>
                      )}
                    </span>
                  </button>

                  {pieza.enlaceDrive && (
                    <a
                      href={pieza.enlaceDrive}
                      target="_blank"
                      rel="noreferrer noopener"
                      title={`Abrir ${pieza.nombre} en Drive`}
                      className="grid size-toque shrink-0 place-items-center text-apagado
                                 transition-colors hover:bg-hueco hover:text-tinta"
                    >
                      <IconoDrive />
                      <span className="sr-only">Ver en Drive</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
                    </section>
                  )
              )}
            </div>
          )}
        </div>

      </main>

      {/* ============================ Ventanas =========================== */}
      {piezaAbierta && (
        <RevisarPieza
          // **La ventana se rehace entera al cambiar de pieza.** Sin esto
          // quedaba montada la misma, con el cambio a medio escribir adentro:
          // el cliente escribía un pedido en la pieza A, tocaba «siguiente» y
          // «guardar», y el texto se guardaba en la B. También arrastraba el
          // comparador abierto sobre una pieza que ya no era la que se miraba.
          key={piezaAbierta.id}
          pieza={piezaAbierta}
          // Para que los botones digan que están trabajando. Es la misma marca
          // que ya frenaba el doble toque; lo que faltaba era que se viera.
          enCamino={ocupada === piezaAbierta.id}
          posicion={{ actual: abiertaIndice + 1, total: piezas.length }}
          onIr={(paso) => {
            const siguiente = (abiertaIndice + paso + piezas.length) % piezas.length;
            setAbierta(piezas[siguiente].id);
          }}
          onCerrar={() => setAbierta(null)}
          // **La firma se pregunta una vez por navegador.** Si ya está
          // guardada, `RevisarPieza` la manda en el evento y se aprueba de
          // una: la segunda ventana venía con el nombre ya puesto y un botón
          // «Sí, aprobar», o sea una pregunta contestada de antemano que hay
          // que volver a contestar por cada pieza.
          firma={firmaGuardada}
          onCambiarFirma={() => setAprobando(piezaAbierta.id)}
          onEvento={(evento) =>
            evento.tipo === "aprobar" && evento.por === "cliente" && firmaGuardada === null
              ? setAprobando(piezaAbierta.id)
              : mover(piezaAbierta.id, evento)
          }
          rechazo={rechazo}
          onAgregarCambio={(texto) =>
            cambiosDe(piezaAbierta.id, [...piezaAbierta.cambios, { id: nuevoId(), texto }])
          }
          onEditarCambio={(id, texto) =>
            cambiosDe(
              piezaAbierta.id,
              piezaAbierta.cambios.map((c) => (c.id === id ? { ...c, texto } : c))
            )
          }
          onBorrarCambio={(id) =>
            cambiosDe(
              piezaAbierta.id,
              piezaAbierta.cambios.filter((c) => c.id !== id)
            )
          }
          onEnviarEsta={() => setConfirmando({ soloEsta: piezaAbierta.id })}
          onAmpliar={setAmpliada}
        />
      )}

      {ampliada && <Ampliada laminas={ampliada} onCerrar={() => setAmpliada(null)} />}

      {aprobando && (
        <Firma
          clienteId={datos.cliente.id}
          pieza={piezas.find((p) => p.id === aprobando)?.nombre ?? ""}
          onVolver={() => setAprobando(null)}
          onAprobar={(nombre) => {
            const id = aprobando;
            setAprobando(null);
            setFirmaGuardada(nombre);
            mover(id, { tipo: "aprobar", por: nombre });
          }}
        />
      )}

      {descargas && <Descargas piezas={aprobadas} onCerrar={() => setDescargas(false)} />}

      {conversando && (
        <Conversacion
          // Con quién habla: desde el portal, con la agencia.
          carpeta={NOMBRE_DE_LA_AGENCIA}
          mensajes={mensajes}
          yo="cliente"
          enviando={enviandoMensaje}
          onEnviar={enviarMensaje}
          onCerrar={() => {
            setConversando(false);
            setFalloDelChat(null);
          }}
          error={falloDelChat}
          anteriores={{
            hay: hayAnteriores,
            trayendo: trayendoAnteriores,
            onTraer: verLoAnterior,
          }}
          sinLeer={sinLeerAlAbrir}
        />
      )}

      {confirmando && (
        <Confirmacion
          proyecto={carpeta.nombre}
          piezas={
            confirmando.soloEsta
              ? paraEnviar.filter((p) => p.id === confirmando.soloEsta)
              : paraEnviar
          }
          sinRevisar={confirmando.soloEsta ? [] : sinDecidir}
          soloUna={Boolean(confirmando.soloEsta)}
          onVolver={() => setConfirmando(null)}
          onEnviar={() => enviar(confirmando.soloEsta)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Quién aprueba.
 *
 * Una aprobación es una decisión con nombre. El portal no tiene sesión de
 * persona, así que se pregunta acá, una vez: el navegador se lo acuerda para
 * la próxima. Se puede dejar vacío y queda «Cliente», como antes.
 */
function Firma({
  clienteId,
  pieza,
  onVolver,
  onAprobar,
}: {
  clienteId: string;
  pieza: string;
  onVolver: () => void;
  onAprobar: (nombre: string) => void;
}) {
  const [nombre, setNombre] = useState(() => {
    try {
      return localStorage.getItem(claveDeFirma(clienteId)) ?? "";
    } catch {
      return "";
    }
  });

  function aprobar() {
    const limpio = nombre.trim();
    try {
      localStorage.setItem(claveDeFirma(clienteId), limpio);
    } catch {}
    onAprobar(limpio);
  }

  return (
    <Ventana
      capa="z-50"
      titulo="Aprobar"
      bajada={pieza}
      onCerrar={onVolver}
      pie={
        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Boton ancho onClick={aprobar}>
            Sí, aprobar
          </Boton>
          <Boton variante="contorno" ancho onClick={onVolver}>
            Volver
          </Boton>
        </div>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          aprobar();
        }}
        className="flex flex-col gap-3"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-micro font-extrabold uppercase tracking-widest text-apagado">
            Quién aprueba
          </span>
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            maxLength={60}
            autoFocus
            autoComplete="name"
            className="min-h-toque w-full border-2 border-tinta bg-lienzo px-4 text-base sm:text-normal
                       placeholder:text-apagado focus:border-acento focus:outline-none
                       focus:ring-4 focus:ring-acento-tenue"
          />
        </label>
      </form>
    </Ventana>
  );
}

/** Los archivos aprobados, listos para llevarse. */
function Descargas({
  piezas,
  onCerrar,
}: {
  piezas: Array<{ id: string; nombre: string; driveFileId: string }>;
  onCerrar: () => void;
}) {
  /**
   * Bajarlos todos, uno atrás de otro.
   *
   * **Con doce aprobadas eran doce viajes.** Cada una con su botón, y el
   * archivo cae donde el navegador baja las cosas: no hay nada que elegir por
   * archivo, así que la lista era doce veces el mismo gesto. Un zip necesita
   * una ruta que lo arme —trabajo aparte—; disparar las descargas en serie
   * desde acá no necesita nada y resuelve el caso.
   */
  function bajarTodo() {
    piezas.forEach((pieza, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = `/api/archivo/${pieza.driveFileId}`;
        a.download = "";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 300);
    });
  }

  return (
    <Ventana
      capa="z-50"
      titulo="Descargar archivos"
      onCerrar={onCerrar}
      pie={
        piezas.length > 1 ? (
          <Boton ancho onClick={bajarTodo}>
            <IconoDescargar />
            Descargar {piezas.length === 1 ? "el archivo" : `los ${piezas.length}`}
          </Boton>
        ) : undefined
      }
    >
      <ul className="flex flex-col divide-y divide-linea">
        {piezas.map((pieza) => (
          <li key={pieza.id} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0 flex-1 truncate font-semibold">{pieza.nombre}</span>
            <BotonEnlace
              href={`/api/archivo/${pieza.driveFileId}`}
              download
              variante="contorno"
              tamano="chico"
            >
              <IconoDescargar />
              Descargar
            </BotonEnlace>
          </li>
        ))}
      </ul>
    </Ventana>
  );
}

/**
 * El resumen antes de enviar.
 *
 * Enviar es el único acto de esta pantalla que la agencia ve, y no se deshace.
 * Merece que el cliente lea qué está mandando: qué aprobó, qué pidió cambiar
 * —punto por punto— y, sobre todo, si quedó alguna sin mirar.
 */
function Confirmacion({
  proyecto,
  piezas,
  sinRevisar,
  soloUna,
  onVolver,
  onEnviar,
}: {
  proyecto: string;
  piezas: Array<{
    id: string;
    nombre: string;
    estado: Pieza["estado"];
    cambios: Cambio[];
  }>;
  sinRevisar: Array<{ id: string; nombre: string }>;
  soloUna: boolean;
  onVolver: () => void;
  onEnviar: () => void;
}) {
  const aprobadas = piezas.filter((p) => p.estado === "final");
  const conCambios = piezas.filter((p) => p.estado === "cambios_marcados");

  return (
    <Ventana
      capa="z-50"
      titulo={soloUna ? "Enviar esta pieza" : "Antes de enviar"}
      bajada={proyecto}
      onCerrar={onVolver}
      pie={
        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Boton ancho onClick={onEnviar}>
            <IconoEnviar />
            Sí, enviar
          </Boton>
          <Boton variante="contorno" ancho onClick={onVolver}>
            Volver
          </Boton>
        </div>
      }
    >
      <div className="flex flex-col gap-7">
        {aprobadas.length > 0 && (
          <section>
            {/* **El lima va de fondo, nunca de letra.** Es lo que dice la
                propia paleta —«siempre con tinta encima, nunca con blanco»— y
                acá estaba escrito como color de texto sobre el blanco del
                cartel: 1,16 de contraste, o sea ilegible. Y es un cartel que ve
                el cliente, justo cuando está por mandarle la revisión al
                equipo. El hermano de al lado, «Con cambios», usa el violeta,
                que sobre blanco sí se lee. */}
            <h3 className="text-micro font-extrabold uppercase tracking-widest text-tinta-suave">
              Aprobadas · {aprobadas.length}
            </h3>
            <ul className="mt-3 flex flex-col gap-1.5">
              {aprobadas.map((p) => (
                <li key={p.id} className="text-normal">
                  {p.nombre}
                </li>
              ))}
            </ul>
          </section>
        )}

        {conCambios.length > 0 && (
          <section>
            <h3 className="text-micro font-extrabold uppercase tracking-widest text-acento">
              Con cambios · {conCambios.length}
            </h3>
            <ul className="mt-3 flex flex-col gap-5">
              {conCambios.map((p) => (
                <li key={p.id}>
                  <p className="text-normal font-bold">{p.nombre}</p>
                  {p.cambios.length === 0 ? (
                    <p className="mt-1 text-menudo text-espera">Sin escribir qué cambiar</p>
                  ) : (
                    <ol className="mt-1.5 flex flex-col gap-1.5">
                      {p.cambios.map((c, i) => (
                        <li key={c.id} className="flex gap-2 text-menudo text-tinta-suave">
                          <span className="shrink-0 font-extrabold text-apagado">
                            {i + 1}.
                          </span>
                          <span className="min-w-0 whitespace-pre-wrap">{c.texto}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {sinRevisar.length > 0 && (
          <section className="bg-espera-tenue px-5 py-4">
            <h3 className="text-micro font-extrabold uppercase tracking-widest text-espera">
              Sin revisar · {sinRevisar.length}
            </h3>
            <ul className="mt-3 flex flex-col gap-1.5">
              {sinRevisar.map((p) => (
                <li key={p.id} className="text-menudo text-tinta-suave">
                  {p.nombre}
                </li>
              ))}
            </ul>

          </section>
        )}

      </div>
    </Ventana>
  );
}
