// El portal, como lo ve el cliente.
//
// El link puede llevar a dos lados y la pantalla es la misma:
//
//   - **Link del cliente**: todas sus carpetas visibles.
//   - **Link de una carpeta**: esa sola. Sirve para mandarle «Calendario
//     septiembre» sin que de paso vea «Rediseño de identidad».
//
// Antes de mostrar nada se pide el tag. El link es la mitad del acceso —96
// bits al azar— y el tag es la otra: es lo que hace que un link reenviado sin
// querer no alcance.

import { cookies } from "next/headers";
import { after } from "next/server";
import { galletaValida, nombreDeGalleta, puertaDe } from "@/lib/acceso";
import { portalDelCliente } from "@/portal/datos/cliente";
import { anotarVisita } from "@/lib/visitas";
import { Portal } from "@/portal/Portal";
import { Puerta } from "@/portal/Puerta";
import { Marca } from "@/ui/Marca";
import { BotonEnlace } from "@/ui/Boton";

export const dynamic = "force-dynamic";

export default async function Entrega({ params }: PageProps<"/t/[token]">) {
  const { token } = await params;

  // **Si la base o Drive no contestan, `puertaDe` lanza y no devuelve `null`.**
  // No se ataja acá a propósito: sube hasta `error.tsx` del portal, que dice
  // «No pudimos abrir la carpeta» con un botón para volver a probar, y Next lo
  // manda al registro y al panel de errores (`onRequestError`). Antes un corte
  // de Supabase caía en «Este link no está disponible», que es mentira y no
  // dejaba rastro.
  const puerta = await puertaDe(token);

  // No se distingue «este link no existe» de «este cliente está apagado»:
  // decirlo confirmaría cuál de las dos cosas es.
  if (!puerta) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
        <div>
          {/* **Con la marca.** Estas dos pantallas salían peladas: un título
              gris en el medio de una página en blanco. Quien abre un link y
              encuentra eso no sabe si le erró a la dirección o si el sitio de
              la agencia se rompió. */}
          <Marca />
          <h1 className="mt-8 text-grande font-extrabold leading-none tracking-tighter">
            Este link no está disponible
          </h1>
        </div>
      </main>
    );
  }

  const galletas = await cookies();
  const galleta = galletas.get(await nombreDeGalleta(token))?.value;
  // Con el cliente al que hoy lleva el link: una galleta ganada con la clave
  // de otro cliente —la carpeta se mudó de uno a otro— no abre esta puerta.
  if (!(await galletaValida(token, galleta, puerta.cliente))) {
    return <Puerta token={token} />;
  }

  // Entró con la clave puesta: eso es una visita. Es lo que después contesta
  // «¿vio el link?» del lado de la agencia.
  //
  // **Después de contestar, no antes.** Anotarla es leer y a veces escribir en
  // la base, y el cliente esperaba a eso para ver su portal. A él no le sirve
  // de nada: es para la agencia, y puede llegar un instante más tarde.
  const clienteId = puerta.cliente.id;
  after(() => anotarVisita(clienteId));

  let datos;
  try {
    datos = await portalDelCliente(
      puerta.cliente.id,
      puerta.tipo === "carpeta" ? puerta.carpetaId : undefined
    );
  } catch (error) {
    // El detalle **no** se le muestra al cliente: los mensajes de Google traen
    // identificadores de carpeta y a veces la dirección del robot, y esta
    // pantalla la abre gente de afuera de la agencia. El detalle va al registro
    // del servidor, donde lo lee quien tiene que leerlo.
    console.error("No se pudo armar el portal del cliente:", error);

    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
        <div>
          <Marca />
          <h1 className="mt-8 text-grande font-extrabold leading-none tracking-tighter">
            No pudimos abrir la carpeta
          </h1>
          {/* Casi siempre es Drive que tardó o tropezó: volver a intentar es lo
              único útil, y sin un botón la pantalla era un callejón. */}
          <div className="mt-6">
            <BotonEnlace href={`/t/${token}`} variante="principal">
              Probar de nuevo
            </BotonEnlace>
          </div>
          {process.env.NODE_ENV !== "production" && (
            <p className="mt-4 border-l-4 border-alerta bg-alerta-tenue px-4 py-3 font-mono text-menudo text-alerta">
              {error instanceof Error ? error.message : "Error desconocido"}
            </p>
          )}
        </div>
      </div>
    );
  }

  return <Portal datos={datos} />;
}
