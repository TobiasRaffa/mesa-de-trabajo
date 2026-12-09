// Lo que se configura una vez y después casi no se toca.
//
// Dos cosas que no son trabajo de todos los días y que antes estaban repartidas:
// las claves con las que entran los clientes —que vivían arriba de todo en la
// ficha de cada cliente, empujando hacia abajo lo que sí se usa a diario— y el
// equipo, que tenía su propia sección al lado de «Clientes» sin merecer ese
// peso.
//
// Juntas y abajo del todo en la barra: se las busca cuando se las necesita, y
// mientras tanto no ocupan lugar.

import { tagValido } from "@/dominio/claves";
import { todosMisClientes } from "@/admin/datos/clientes";
import { EncabezadoDePagina, PANTALLA } from "@/admin/EncabezadoDePagina";
import { ClavesDeClientes } from "@/admin/ClavesDeClientes";
import { Plegable } from "@/admin/Plegable";
import { ErrorDeDrive } from "@/admin/ErrorDeDrive";
import { FilaDePersona, SumarPersona } from "@/admin/Equipo";
import { correoConfigurado } from "@/lib/correo";
import { codigoDeAltaDe, elEquipo } from "@/lib/equipo";
import { tieneClave } from "@/lib/claves";
import { puedoAdministrarA } from "@/lib/sesion";
import { quienesNoPuedenEntrar } from "@/lib/olvidos";
import { enCastellano } from "@/dominio/texto";

export const dynamic = "force-dynamic";

export default async function Admin() {
  // **Quiénes dicen que no pueden entrar.** No hay correo de recuperación: el
  // pedido aparece acá y se contesta reiniciándole la contraseña, para que
  // elija una nueva. Es la única forma que hay, así que tiene que verse antes
  // de abrir nada.
  //
  // Sale ya, junto con lo primero: no depende de nada. Eran cuatro esperas en
  // fila —clientes y equipo, claves, pedidos, a quién se administra— y solo
  // la última necesita de verdad a las anteriores.
  const pedidos = quienesNoPuedenEntrar();
  // Si lo primero falla se dibuja el error y esta no se espera.
  pedidos.catch(() => undefined);

  let clientes;
  let gente;
  try {
    [clientes, gente] = await Promise.all([todosMisClientes(), elEquipo()]);
  } catch (error) {
    return <ErrorDeDrive error={error} titulo="Admin" />;
  }

  const equipo = gente;
  const cuales = async (pregunta: (p: (typeof equipo)[number]) => Promise<boolean>) =>
    new Set(
      (await Promise.all(equipo.map(async (p) => ((await pregunta(p)) ? p.id : null)))).filter(
        (id): id is string => id !== null
      )
    );

  const [conClave, esperando, administrables] = await Promise.all([
    // Quiénes ya eligieron su contraseña. Sin ella una persona existe en la
    // lista —se le asigna trabajo, le llegan los avisos— pero nunca entró, y
    // eso hay que poder verlo acá mismo.
    cuales((p) => tieneClave(p.id)),
    pedidos,
    // **A quiénes puede administrar quien mira.** Un código de alta es la
    // cuenta entera de esa persona hasta que elija contraseña: mostrárselo a
    // alguien que llega a menos clientes que ella es dejarlo entrar con su
    // nombre. Las acciones lo rechazan igual; acá no se lee ni se dibuja.
    cuales((p) => puedoAdministrarA(p)),
  ]);

  // **Quién tiene un código pendiente, y no cuál es.** El código se dibujaba
  // acá en claro, con un botón de copiar: eso lo ponía en el HTML de esta
  // pantalla, y de ahí en cualquier captura. Ahora va al correo de su dueña
  // (ver `lib/altaPorCorreo.ts`) y lo único que llega al navegador es si hay
  // uno esperando, que es lo que cambia qué dice el botón.
  const conCodigo = new Set(
    (
      await Promise.all(
        gente
          .filter((p) => !conClave.has(p.id) && administrables.has(p.id))
          .map(async (p) => ((await codigoDeAltaDe(p.id)) ? p.id : null))
      )
    ).filter((id): id is string => id !== null)
  );

  const hayCorreo = correoConfigurado();
  const sinCorreo = gente.filter((p) => !p.correo).length;
  const sinClave = clientes.filter((c) => !c.tag).length;
  const sinEntrar = gente.filter((p) => !conClave.has(p.id)).length;
  const pidieron = Object.keys(esperando).length;
  // Con nombre: «Nari y Tomás pidieron…» se lee y se actúa; «2 personas
  // pidieron…» obliga a recorrer la lista buscando cuáles.
  const quienesPiden = enCastellano(
    gente.filter((p) => esperando[p.id]).map((p) => p.nombre)
  );

  // **El resumen de un plegable existe para no tener que abrirlo.** Decían «1
  // cliente» y «3 personas», que es el largo de la lista: un dato que no
  // decide nada. Lo que decide si hay que abrir es si falta una clave —sin
  // tag el portal de ese cliente no deja pasar a nadie, ni con el link
  // correcto— y si alguien está esperando que le reinicien la suya.
  const resumenDeClaves =
    sinClave > 0 ? `${sinClave} sin clave` : clientes.length === 0 ? "sin clientes" : "todas puestas";

  const resumenDelEquipo =
    [
      pidieron > 0 && `${pidieron} pidió contraseña`,
      sinCorreo > 0 && `${sinCorreo} sin correo`,
      sinEntrar > 0 && `${sinEntrar} todavía no ${sinEntrar === 1 ? "entró" : "entraron"}`,
    ]
      .filter((x): x is string => Boolean(x))
      .join(" · ") || "todo en orden";

  return (
    <main className={PANTALLA}>
      {/* Sin bajada: decía «las claves de los clientes, quiénes son del
          equipo y a qué parte entra cada uno», que son los dos títulos que
          están tres centímetros más abajo, con las mismas palabras. */}
      <EncabezadoDePagina titulo="Admin" />

      {/* ------------------------- Claves de los clientes ----------------- */}
      <div className="mt-8">
      {/* **Cerradas de entrada, siempre.** Se abrían solas y recordaban si
          quedaron abiertas; se pidió que no: Admin se abre a hacer una cosa,
          y los dos títulos con su resumen alcanzan para elegir cuál. */}
      <Plegable
        titulo="Claves de los clientes"
        resumen={resumenDeClaves}
      >
        {/* Solo se manda **si tiene** clave, no cuál. El texto lo pide la
            pantalla aparte, con la contraseña de quien lo pide. */}
        <ClavesDeClientes
          clientes={clientes.map((c) => ({
            id: c.id,
            nombre: c.nombre,
            tieneClave: tagValido(c.tag),
          }))}
        />
      </Plegable>
      </div>

      {/* -------------------------------- El equipo ----------------------- */}
      <div className="mt-8 border-t border-linea pt-5">
      <Plegable
        titulo="El equipo"
        resumen={resumenDelEquipo}
      >

        {/* **Nombradas, y con el botón al lado.** Decía «están marcadas en la
            lista» y mandaba a entrar a «Editar»: dos clics por persona para
            llegar a un botón que ahora está en su propia fila. */}
        {pidieron > 0 && (
          <div className="mt-4 border-l-4 border-alerta bg-alerta-tenue px-5 py-4">
            <p className="text-normal font-semibold text-alerta">
              {pidieron === 1
                ? `${quienesPiden} no puede entrar y pidió que le reinicien la contraseña.`
                : `${quienesPiden} pidieron que les reinicien la contraseña.`}
            </p>
          </div>
        )}

        {/* **Dice también lo del código de alta.** Decía solo «los avisos no
            están prendidos», y desde que el código de alta se manda por correo
            esto es lo que hace que dar de alta a alguien termine en un código
            a la vista para pasar a mano, en vez de en un correo. */}
        {!hayCorreo && (
          <p className="mt-4 border-l-4 border-espera-borde bg-espera-tenue px-5 py-4 text-normal font-semibold text-espera">
            El correo todavía no está prendido: no salen los avisos, y el código
            de alta de quien todavía no entró hay que pasárselo a mano.
          </p>
        )}

        {/* **Sin correo no entran**, que es bastante peor que «no les llega
            nada»: entrar busca por correo. Y estaba adentro del `hayCorreo`,
            así que con los avisos apagados no se decía nunca. */}
        {sinCorreo > 0 && (
          <p className="mt-4 border-l-4 border-alerta bg-alerta-tenue px-5 py-4 text-menudo font-semibold text-alerta">
            {sinCorreo === 1
              ? "1 persona sin correo: no puede entrar."
              : `${sinCorreo} personas sin correo: no pueden entrar.`}
          </p>
        )}

        {gente.length === 0 ? (
          <p className="mt-6 text-normal text-apagado">Todavía no hay nadie.</p>
        ) : (
          <ul className="mt-6 border-t border-linea">
            {gente.map((persona) => (
              <FilaDePersona
                key={persona.id}
                persona={persona}
                tieneClave={conClave.has(persona.id)}
                tieneCodigoDeAlta={conCodigo.has(persona.id)}
                puedoAdministrar={administrables.has(persona.id)}
                pidioOtraClave={Boolean(esperando[persona.id])}
                // Para poder elegir a cuáles llega. Va el nombre porque el
                // identificador de Drive no le dice nada a nadie.
                clientes={clientes.map((c) => ({ id: c.id, nombre: c.nombre }))}
              />
            ))}
          </ul>
        )}

        <SumarPersona clientes={clientes.map((c) => ({ id: c.id, nombre: c.nombre }))} />
      </Plegable>
      </div>
    </main>
  );
}
