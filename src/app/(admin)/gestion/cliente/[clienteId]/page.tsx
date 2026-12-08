// Un cliente solo: sus carpetas y sus mensajes listos.
//
// Es la misma pantalla de Clientes pero mirando a uno, con los mensajes para
// copiar debajo. Usa **el mismo árbol** a propósito: dos formas distintas de
// configurar lo mismo terminan divergiendo, y la que se usa menos queda vieja.

import { Suspense } from "react";
import { EncabezadoDePagina, PANTALLA } from "@/admin/EncabezadoDePagina";
import { panelDeUnCliente } from "@/admin/datos/carpetas";
import { contenidoDe, heredadoDelCliente, type Contenido } from "@/admin/datos/arbol";
import { ArbolDeClientes } from "@/admin/ArbolDeClientes";
import { ErrorDeDrive } from "@/admin/ErrorDeDrive";
import { MensajesListos } from "@/admin/MensajesListos";
import { ChatDeCliente } from "@/admin/ChatDeCliente";
import { equipoParaElegir } from "@/lib/equipo";
import { comoMePresentoEnElChat } from "@/lib/sesion";
import { estadisticasDe, type Estadisticas } from "@/admin/datos/estadisticas";
import { BotonEnlace } from "@/ui/Boton";

export const dynamic = "force-dynamic";

export default async function UnCliente({
  params,
}: PageProps<"/gestion/cliente/[clienteId]">) {
  const { clienteId } = await params;

  let cliente;
  let contenido: Contenido;
  let equipo;
  let numeros: Promise<Estadisticas | null>;
  try {
    // **Ese cliente y nada más.** Se pedía el panel entero —todos los
    // clientes, con las subcarpetas de cada uno en Drive— para quedarse con
    // uno. El cliente es lo que autoriza todo lo demás, así que va primero.
    cliente = await panelDeUnCliente(clienteId);
    if (!cliente) throw new Error("No encontre ese cliente.");
    // Los números salen ya, a la vez que lo demás, pero no se los espera: se
    // dibujan aparte cuando llegan. No pueden tirar abajo la pantalla: sin
    // ellos, se muestra igual.
    numeros = estadisticasDe(clienteId).catch(() => null);
    [contenido, equipo] = await Promise.all([
      // Lo heredado del cliente sale a la vez que lo de adentro, en vez de
      // esperarlo para recién empezar: solo hace falta al armar los renglones.
      contenidoDe(clienteId, heredadoDelCliente(clienteId)),
      equipoParaElegir(),
    ]);
  } catch (error) {
    return <ErrorDeDrive error={error} titulo="El cliente" />;
  }

  // La carpeta de la que se habla en los mensajes listos: la que tiene algo
  // esperando al cliente, y si ninguna, la que tiene algo en juego.
  //
  // **Era la primera de la lista.** Con «Banners» vacía arriba y la pieza
  // esperando en «Logo», los mensajes nombraban a «Banners»: «quedó aprobado
  // entero» de una carpeta sin una sola pieza.
  const principal = contenido.carpetas
    .filter((c) => !c.reservada && c.visible)
    .sort((a, b) => b.sinRevisar - a.sinRevisar || b.enJuego - a.enJuego)[0];

  return (
    <main className={PANTALLA}>
      <EncabezadoDePagina
        volver={{ href: "/gestion", texto: "Clientes" }}
        titulo={cliente.nombre}
        acciones={
          <>
              {/*
                Se abre en una pestana nueva a proposito. Asi esta pantalla queda
                atras -entrar al portal no tenia vuelta- y el portal no lleva
                ningun link de vuelta a administracion: eso seria una puerta de un
                mundo al otro, y la veria tambien el cliente.
              */}
              <BotonEnlace
                variante="principal"
                href={`/t/${cliente.token}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                Ver el portal como el cliente
              </BotonEnlace>
              {cliente.enlaceDrive && (
                <BotonEnlace
                  href={cliente.enlaceDrive}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Abrir la carpeta en Drive
                </BotonEnlace>
              )}
              {/* Todo lo que le pasó a cada pieza, para una planilla. Pasa por
                  nuestro servidor, que es quien sabe si este cliente es tuyo. */}
              <BotonEnlace href={`/api/historial/${cliente.id}`} download>
                Descargar historial (CSV)
              </BotonEnlace>
            
          </>
        }
      />
      {/* **Los números llegan solos.** Recorren todas las carpetas del cliente
          y son lo más lento de la pantalla, y la pantalla entera los esperaba
          para dibujarse. Ahora se dibuja lo demás y esto aparece después, en
          su lugar. */}
      <Suspense fallback={null}>
        <NumerosDe numeros={numeros} />
      </Suspense>

      {/* Abierto de entrada: esta pantalla es de un cliente solo, y llegar
          acá y tener que abrirlo otra vez —debajo de su nombre, que ya está
          en el encabezado— es un toque para pedir lo que se vino a ver. */}
      <div className="mt-6">
        {/* Con lo de adentro ya leído: la pantalla lo necesitó para dibujarse, y
            el árbol abierto de entrada lo volvía a pedir apenas llegaba. */}
        <ArbolDeClientes
          clientes={[cliente]}
          equipo={equipo}
          abiertoDeEntrada
          contenidoDeEntrada={{ [cliente.id]: contenido }}
        />
      </div>

      <MensajesListos
        datos={{
          cliente: cliente.nombre,
          carpeta: principal?.nombre ?? "lo nuevo",
          link: `/t/${cliente.token}`,
          pendientes: principal?.sinRevisar,
        }}
        alLado={
          <ChatDeCliente
            clienteId={cliente.id}
            nombre={cliente.nombre}
            sinLeer={cliente.sinLeer}
            firma={await comoMePresentoEnElChat()}
          />
        }
      />
    </main>
  );
}

/** Los números de la cuenta, cuando llegan. */
async function NumerosDe({ numeros }: { numeros: Promise<Estadisticas | null> }) {
  const de = await numeros;
  return de ? <Numeros de={de} /> : null;
}

/**
 * Cómo viene la cuenta, de un vistazo. Lo que se pregunta al presupuestar:
 * cuántas vueltas por pieza, cuántas de más, cuánto tarda en decidir.
 */
function Numeros({ de }: { de: Estadisticas }) {
  const tiles: Array<{ cifra: string; que: string }> = [
    { cifra: String(de.piezas), que: de.piezas === 1 ? "pieza" : "piezas" },
    { cifra: String(de.aprobadas), que: de.aprobadas === 1 ? "aprobada" : "aprobadas" },
    { cifra: String(de.enJuego), que: "en juego" },
    { cifra: String(de.vueltasPromedio), que: "vueltas por pieza" },
  ];

  return (
    <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
      {tiles.map((t) => (
        <div key={t.que} className="flex items-baseline gap-1.5">
          <dd className="cifras text-guia font-extrabold leading-none tracking-tight">{t.cifra}</dd>
          <dt className="text-micro font-semibold uppercase tracking-wider text-apagado">{t.que}</dt>
        </div>
      ))}
    </dl>
  );
}
