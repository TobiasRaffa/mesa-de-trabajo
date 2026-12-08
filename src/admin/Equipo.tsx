"use client";

// Quién es del equipo, y a qué parte entra cada uno.
//
// **Dar de alta es un nombre, un correo y un rol.** No se pide contraseña: la
// elige esa persona la primera vez que entra. Nunca pasa por acá, así que
// quien da de alta no puede saberla ni por accidente.
//
// Los campos no se pueden escribir de una: hay que apretar **Editar**. Una
// lista de campos abiertos invita a cambiar algo sin querer al pasar el mouse,
// y acá lo que se cambia es a dónde le llegan los avisos a alguien y a qué
// partes de la aplicación entra.
//
// **Una ficha, un «Guardar».** Eran dos formularios en la misma ficha —uno
// para el nombre y el correo, otro para el rol y los clientes— con un botón
// cada uno. Nadie mira una ficha y ve dos formularios: se cambiaba el nombre y
// de paso el rol, se apretaba el «Guardar» de arriba, y al cerrar el rol se
// perdía sin que nada lo dijera. Ahora se manda todo junto.
//
// Cada fila sigue siendo un formulario suelto: se guarda una persona sin tocar
// las demás, y un error de una no borra lo que se estaba escribiendo en otra.

import { useActionState, useEffect, useState } from "react";
import {
  darDeAlta,
  editarDelEquipo,
  mandarleElCodigoDeAlta,
  quitarDelEquipo,
  reiniciarClaveDePersona,
} from "@/app/(admin)/gestion/acciones";
import { Copiar } from "@/ui/Copiar";
import { BOTON as BOTON_DEL_PANEL } from "@/admin/estilos";
import { sinVaciar } from "@/ui/sinVaciar";
import type { Persona } from "@/lib/equipo";
import {
  laDaElRol,
  NOMBRE_DE_ROL,
  NOMBRE_DE_SECCION,
  QUE_HAY_EN,
  ROL_PERSONALIZADO,
  ROLES,
  SECCIONES,
  seccionesDe,
  type Alcance,
  type Rol,
} from "@/dominio/roles";

/** Un cliente, como lo necesita esta pantalla: para nombrarlo y tildarlo. */
export type ClienteParaElegir = { id: string; nombre: string };

const CAMPO_SUELTO =
  "border border-linea bg-lienzo px-3 py-2 text-base sm:text-normal transition-colors " +
  "placeholder:text-apagado focus:border-acento";

const CAMPO = `min-w-0 flex-1 basis-48 ${CAMPO_SUELTO}`;

/** Un campo con su nombre arriba, a la vista: un `aria-label` solo no lo ve nadie. */
const ROTULO = "flex min-w-0 flex-1 basis-48 flex-col gap-1";
const NOMBRE_DEL_CAMPO = "text-micro font-extrabold uppercase tracking-wider text-apagado";

/**
 * El mismo botón que el resto de Admin. Este tenía su propio tamaño: «Editar»
 * medía 44 y «Ver», en la lista de al lado, 32.
 */
const BOTON = BOTON_DEL_PANEL;

const MARCA = "mt-1 text-micro font-extrabold uppercase tracking-wider";


export function FilaDePersona({
  persona,
  tieneClave,
  tieneCodigoDeAlta,
  puedoAdministrar = true,
  pidioOtraClave,
  clientes,
}: {
  persona: Persona;
  /** Si ya eligió su contraseña. Sin ella existe en la lista pero no entró nunca. */
  tieneClave: boolean;
  /**
   * Si le quedó un código de alta esperando.
   *
   * **Es un sí o un no, no el código.** El código se le manda a su correo y
   * no viaja al navegador; acá solo hace falta para saber si está esperando
   * entrar con uno que ya le llegó, o si hay que mandarle el primero.
   */
  tieneCodigoDeAlta: boolean;
  /**
   * Si quien mira puede administrarla. Si llega a más clientes que quien
   * mira, no se le puede mandar un código de alta: sería entrar con su
   * nombre. Ver `puedoAdministrarA`.
   */
  puedoAdministrar?: boolean;
  /** Dijo que no puede entrar y está esperando que se la reinicien. */
  pidioOtraClave: boolean;
  /** Todos los que hay, para poder elegir a cuáles llega. */
  clientes: ClienteParaElegir[];
}) {
  const [editando, setEditando] = useState(false);
  const [estado, guardar, guardando] = useActionState(editarDelEquipo, null);
  const [estadoQuitar, quitar, quitando] = useActionState(quitarDelEquipo, null);
  /** Se tocó «Quitar» y falta confirmar. */
  const [porQuitar, setPorQuitar] = useState(false);
  /** Se guardó recién. Se apaga solo. */
  const [guardado, setGuardado] = useState(false);
  /** La última respuesta que esta fila ya atendió. */
  const [atendida, setAtendida] = useState(estado);

  // **Guardar cierra la ficha y lo dice.** Salía bien y no pasaba nada
  // visible: el formulario quedaba abierto, con los mismos valores y sin un
  // cartel, así que lo primero que hacía cualquiera era apretar Guardar otra
  // vez para ver si había prendido.
  //
  // Se ajusta acá y no en un efecto: React prefiere el ajuste durante el
  // render cuando lo que cambia depende de algo que ya llegó, y así no hay un
  // dibujo intermedio con la ficha abierta después de haber guardado.
  if (estado !== atendida) {
    setAtendida(estado);
    if (estado?.ok) {
      setEditando(false);
      setGuardado(true);
    }
  }

  // Lo único que hace falta que pase después: apagar el cartel.
  useEffect(() => {
    if (!guardado) return;
    const t = setTimeout(() => setGuardado(false), 2500);
    return () => clearTimeout(t);
  }, [guardado]);

  const suyas = seccionesDe(persona.rol, persona.sueltas);

  if (!editando) {
    return (
      <li className="flex flex-wrap items-center gap-3 border-b border-linea px-4 py-4">
        <div className="min-w-0 flex-1">
          <p className="font-bold tracking-tight">
            {persona.nombre}
            <span className="ml-2 border border-linea px-1.5 py-0.5 text-micro font-extrabold uppercase tracking-wider text-apagado">
              {NOMBRE_DE_ROL[persona.rol]}
            </span>
          </p>
          <p className="mt-0.5 text-menudo text-apagado">
            {/* **Sin correo no entra nunca**, así que no es un dato que falte:
                es una cuenta que no se puede usar. Se lee en rojo. */}
            {persona.correo || (
              <span className="font-semibold text-alerta">sin correo</span>
            )}
            {persona.enDrive && ` · en Drive: ${persona.enDrive}`}
            {persona.avisaDeTodo && " · recibe todos los avisos"}
          </p>

          {/* **Solo lo que no dice el rol.** Se escribían siempre las dos
              líneas —«Entra a: …» y «Clientes: todos»— y decían exactamente lo
              mismo que la etiqueta del rol que está tres centímetros arriba.
              Lo que hay que ver de un vistazo es dónde alguien se aparta de su
              rol; el detalle completo está al abrir «Editar». */}
          {persona.sueltas.length > 0 && (
            <p className="mt-0.5 text-menudo text-apagado">
              Entra además a: {persona.sueltas.map((s) => NOMBRE_DE_SECCION[s]).join(", ")}
            </p>
          )}
          {persona.clientes !== "todos" && (
            <p className="mt-0.5 text-menudo text-apagado">
              Clientes: {comoSeLee(persona.clientes, clientes)}
            </p>
          )}
          {suyas.length === 0 && (
            <p className={`${MARCA} text-alerta`}>sin secciones</p>
          )}

          {/* **Todavía no eligió contraseña.** Existe en la lista, se le asigna
              trabajo y le llegan los avisos, pero nunca entró. Decirlo acá
              evita el «no me deja entrar» de mañana, y de paso se ve si una
              cuenta quedó abierta sin que la reclame su dueña. */}
          {!tieneClave && (
            <p className={`${MARCA} text-espera`}>
              todavía no entró
            </p>
          )}
          {!tieneClave && puedoAdministrar && (
            <CodigoDeAlta persona={persona} tieneCodigo={tieneCodigoDeAlta} />
          )}
          {pidioOtraClave && (
            <p className={`${MARCA} text-alerta`}>
              pidió que le reinicien la contraseña
            </p>
          )}
          {guardado && (
            <p aria-live="polite" className={`${MARCA} text-acento`}>
              guardado
            </p>
          )}
          {/* **Cambiarle el correo a otra persona le saca la contraseña y le
              manda un código nuevo.** Si ese correo no salió, el código tiene
              que aparecer en algún lado o la cuenta queda sin poder entrar.
              No se apaga solo, al revés que «guardado»: es algo que hay que
              hacer, no un acuse. */}
          {estado?.ok && estado.aMano && (
            <p className="mt-1 text-menudo">
              <ADarloAMano aMano={estado.aMano} />
            </p>
          )}
        </div>

        {/* **Reiniciar está donde se lee el problema.** Vivía adentro de
            «Editar», así que atender un «no puedo entrar» costaba abrir la
            ficha, encontrar el botón entre los otros cinco y volver a cerrar,
            mientras la marca que lo pedía estaba acá afuera. */}
        {pidioOtraClave && tieneClave && (
          <Contrasena persona={persona} tieneClave={tieneClave} pidioOtraClave />
        )}
        <button type="button" onClick={() => setEditando(true)} className={BOTON}>
          Editar
        </button>
      </li>
    );
  }

  return (
    <li className="border-b border-linea px-4 py-4">
      <form onSubmit={sinVaciar(guardar)}>
        <input type="hidden" name="id" value={persona.id} />

        <div className="flex flex-wrap items-center gap-2">
          <label className={ROTULO}>
            <span className={NOMBRE_DEL_CAMPO}>Nombre</span>
            <input
              name="nombre"
              defaultValue={persona.nombre}
              required
              minLength={2}
              className={CAMPO_SUELTO}
            />
          </label>
          <label className={ROTULO}>
            <span className={NOMBRE_DEL_CAMPO}>Correo</span>
            <input
              name="correo"
              type="email"
              defaultValue={persona.correo}
              required
              className={CAMPO_SUELTO}
            />
          </label>
          {/* Cómo la muestra Google cuando comenta encima de un archivo. Es lo
              que hace que sus notas en Drive no entren a la lista de cambios
              del cliente. Vacío se usa el nombre de acá al lado. */}
          <label className={ROTULO}>
            <span className={NOMBRE_DEL_CAMPO}>Cómo aparece en Drive</span>
            <input name="enDrive" defaultValue={persona.enDrive ?? ""} className={CAMPO_SUELTO} />
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-menudo font-semibold">
            <input
              type="checkbox"
              name="avisaDeTodo"
              value="si"
              defaultChecked={persona.avisaDeTodo}
              className="h-4 w-4 accent-[var(--color-acento)]"
            />
            Recibe todo
          </label>
        </div>

        <CamposDeAcceso persona={persona} clientes={clientes} />

        {estado && !estado.ok && (
          <p aria-live="polite" className="mt-4 text-menudo font-semibold text-alerta">
            {estado.motivo}
          </p>
        )}

        {/* Los botones al pie, después de todo lo que hay que decidir. */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-linea pt-4">
          <button type="submit" disabled={guardando} className={BOTON}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" onClick={() => setEditando(false)} className={BOTON}>
            Cancelar
          </button>
        </div>
      </form>

      {/* Fuera del formulario: son sus propias acciones, y un `<form>` no se
          puede meter adentro de otro. */}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Contrasena persona={persona} tieneClave={tieneClave} pidioOtraClave={pidioOtraClave} />

        {/* **Quitar pregunta antes.** Era un botón suelto: un clic y la persona
            se iba del equipo, sin confirmar y sin forma de deshacerlo desde la
            pantalla. Todo lo demás que no tiene vuelta atrás en esta
            aplicación pregunta primero —renombrar en Drive, unir dos
            trabajos—; esto no. */}
        {porQuitar ? (
          <form action={quitar} className="flex items-center gap-2">
            <input type="hidden" name="id" value={persona.id} />
            <span className="text-menudo font-semibold text-alerta">
              ¿Sacar a {persona.nombre} del equipo?
            </span>
            <button
              type="submit"
              disabled={quitando}
              className="min-h-toque px-3 text-menudo font-bold text-alerta underline
                         underline-offset-2 disabled:opacity-40"
            >
              {quitando ? "…" : "Sí, sacar"}
            </button>
            <button
              type="button"
              onClick={() => setPorQuitar(false)}
              className="min-h-toque px-3 text-menudo font-semibold text-apagado underline underline-offset-2"
            >
              No
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setPorQuitar(true)}
            className="min-h-toque px-3 text-menudo font-semibold text-apagado underline
                       underline-offset-2 transition-colors hover:text-alerta"
          >
            Quitar del equipo
          </button>
        )}
      </div>

      {estadoQuitar && !estadoQuitar.ok && (
        <p aria-live="polite" className="mt-2 text-menudo font-semibold text-alerta">
          {estadoQuitar.motivo}
        </p>
      )}
    </li>
  );
}

/**
 * A qué clientes llega alguien.
 *
 * **Está acá y no adentro de un formulario porque lo usan los dos.** Se
 * elegía solo al cambiarle los accesos a alguien que ya estaba; al dar de alta
 * no se preguntaba, y el alta ponía «todos» por omisión. O sea que toda persona
 * nueva nacía viendo la carpeta de todos los clientes de la agencia, y acotarla
 * quedaba como un segundo paso que alguien tenía que acordarse de hacer. Para
 * un rol acotado —Facturación, pongamos— eso deja el alcance abierto justo
 * donde la sección se cerró.
 *
 * Se decide una vez, junto con el rol, que es cuando se está pensando en qué
 * va a hacer esa persona.
 */
function ElegirClientes({
  clientes,
  elegidos,
}: {
  clientes: ClienteParaElegir[];
  /** Lo que ya tiene, o `"todos"` para alguien nuevo. */
  elegidos: Alcance;
}) {
  const [todos, setTodos] = useState(elegidos === "todos");

  // **Son dos cosas distintas:** el rol dice a qué *partes* de la aplicación
  // entra; esto, a *cuáles* clientes. Quien lleva una sola cuenta no tiene por
  // qué abrir el árbol y encontrarse con las otras ocho.
  return (
      <fieldset className="mt-4 border-t border-linea pt-4">
        <legend className="text-micro font-extrabold uppercase tracking-widest text-apagado">
          Clientes
        </legend>

        <label className="mt-2 flex items-center gap-2 text-menudo font-semibold">
          <input
            type="radio"
            name="alcance"
            value="todos"
            checked={todos}
            onChange={() => setTodos(true)}
            className="h-4 w-4 accent-[var(--color-acento)]"
          />
          Todos
        </label>

        <label className="mt-1 flex items-center gap-2 text-menudo font-semibold">
          <input
            type="radio"
            name="alcance"
            value="estos"
            checked={!todos}
            onChange={() => setTodos(false)}
            className="h-4 w-4 accent-[var(--color-acento)]"
          />
          Solo estos
        </label>

        {/* **La lista se esconde, no se desmonta.** Con «Todos» desaparecía
            del árbol, y lo tildado vive en el DOM: tocar «Todos» para ver qué
            pasaba y volver borraba la selección entera, que en una agencia con
            diez clientes son diez clics de nuevo. Apagados no se mandan, así
            que «Todos» sigue queriendo decir todos. */}
        <ul hidden={todos} className="mt-2 grid gap-1.5 pl-6 sm:grid-cols-2">
          {clientes.length === 0 ? (
            <li className="text-menudo text-apagado">Todavía no hay clientes.</li>
          ) : (
            clientes.map((c) => (
              <li key={c.id}>
                <label className="flex items-center gap-2 text-menudo">
                  <input
                    type="checkbox"
                    name="cliente"
                    value={c.id}
                    disabled={todos}
                    defaultChecked={elegidos !== "todos" && elegidos.includes(c.id)}
                    className="h-4 w-4 shrink-0 accent-[var(--color-acento)]"
                  />
                  <span className="min-w-0 truncate">{c.nombre}</span>
                </label>
              </li>
            ))
          )}
        </ul>
      </fieldset>
  );
}

/**
 * A qué partes entra: el rol, y lo que se le da aparte.
 *
 * **Lo que da el rol se muestra tildado y no se puede destildar.** Las sueltas
 * suman y nunca restan: para quitarle algo a alguien se le cambia el rol, que
 * es la decisión que de verdad se está tomando. Una casilla que parece que
 * quita y no quita es peor que no tenerla.
 *
 * No tiene formulario propio: son campos de la ficha, y se guardan con ella.
 */
function CamposDeAcceso({
  persona,
  clientes,
}: {
  persona: Persona;
  clientes: ClienteParaElegir[];
}) {
  const [rol, setRol] = useState<Rol>(persona.rol);

  return (
    <div className="mt-4 border-t border-linea pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-menudo font-semibold">
          Rol
          <select
            name="rol"
            value={rol}
            onChange={(e) => setRol(e.target.value as Rol)}
            className={`h-[2.6rem] ${CAMPO_SUELTO}`}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {NOMBRE_DE_ROL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {SECCIONES.map((seccion) => {
          const delRol = laDaElRol(rol, seccion);
          return (
            <li key={seccion}>
              <label className="flex items-start gap-2 text-menudo">
                {/* La que da el rol se dibuja aparte: puesta, apagada y **sin
                    nombre**, así no viaja como suelta. Guardarla también como
                    suelta dejaría la marca pegada el día que se le cambie el
                    rol, y alguien seguiría entrando a una sección que creímos
                    haberle sacado. La `key` distinta obliga a rehacer el campo
                    al cambiar el rol, en vez de reusar el de antes. */}
                {delRol ? (
                  <input
                    key="del-rol"
                    type="checkbox"
                    checked
                    readOnly
                    disabled
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-acento)]"
                  />
                ) : (
                  <input
                    key="suelta"
                    type="checkbox"
                    name="sueltas"
                    value={seccion}
                    defaultChecked={persona.sueltas.includes(seccion)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-acento)]"
                  />
                )}
                <span className="min-w-0">
                  <span className="font-semibold">{NOMBRE_DE_SECCION[seccion]}</span>
                  {delRol && (
                    <span className="ml-1 text-micro uppercase tracking-wider text-apagado">
                      la da el rol
                    </span>
                  )}
                  <span className="block text-micro text-apagado">{QUE_HAY_EN[seccion]}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <ElegirClientes clientes={clientes} elegidos={persona.clientes} />
    </div>
  );
}

/**
 * A qué clientes llega, en palabras.
 *
 * Se nombran hasta tres y después se cuenta: una fila con once nombres pegados
 * deja de leerse, y lo que hay que ver de un vistazo es si son todos o algunos.
 */
function comoSeLee(alcance: Persona["clientes"], clientes: ClienteParaElegir[]): string {
  if (alcance === "todos") return "todos";
  if (alcance.length === 0) return "ninguno";

  // **Un cliente que ya no existe no se muestra por su identificador.** Se
  // leía «Clientes: 1PiLqYLMry9…», que no le dice nada a nadie; y si era el
  // único, la persona no llega a ningún cliente y eso es lo que hay que ver.
  const nombres = alcance
    .map((id) => clientes.find((c) => c.id === id)?.nombre)
    .filter((n): n is string => Boolean(n));
  const perdidos = alcance.length - nombres.length;
  const yaNo = perdidos === 1 ? "uno que ya no existe" : `${perdidos} que ya no existen`;
  if (nombres.length === 0) return `ninguno (${perdidos === 1 ? "el que tenía" : "los que tenía"} ya no existe${perdidos === 1 ? "" : "n"})`;

  const lista =
    nombres.length <= 3
      ? nombres.join(", ")
      : `${nombres.slice(0, 3).join(", ")} y ${nombres.length - 3} más`;
  return perdidos > 0 ? `${lista}, y ${yaNo}` : lista;
}

/**
 * Reiniciarle la contraseña a alguien.
 *
 * **No hay forma de ponerle una.** Antes sí, y era la misma cosa que decir que
 * cualquiera de Admin podía entrar como cualquiera. Esto le saca la que tenía:
 * queda como recién dada de alta y elige una nueva la próxima vez que entre.
 * Se le avisa por donde se le habla siempre; acá no hay correo que mandar.
 */
function Contrasena({
  persona,
  tieneClave,
  pidioOtraClave,
}: {
  persona: Persona;
  tieneClave: boolean;
  pidioOtraClave: boolean;
}) {
  const [estado, reiniciar, yendo] = useActionState(reiniciarClaveDePersona, null);

  if (!tieneClave) {
    return (
      <span className="text-menudo font-semibold text-espera">
        sin contraseña
      </span>
    );
  }

  return (
    <form action={reiniciar} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={persona.id} />
      <button
        type="submit"
        disabled={yendo}
        className={pidioOtraClave ? `${BOTON} border-alerta text-alerta` : BOTON}
      >
        {yendo ? "…" : "Reiniciar contraseña"}
      </button>
      {estado && (
        <span
          aria-live="polite"
          className={`text-menudo font-semibold ${estado.ok ? "text-acento" : "text-alerta"}`}
        >
          {/* **El código ya no hay que pasarlo.** Decía «en su fila aparece
              el código de alta nuevo: pasáselo», que era verdad cuando el
              código se dibujaba; ahora le llega a su correo y acá solo hay que
              saber si salió. Si no salió, el código aparece abajo. */}
          {estado.ok
            ? estado.aMano
              ? "Lista, pero el correo no salió."
              : "Lista. Le mandamos el código nuevo a su correo."
            : estado.motivo}
        </span>
      )}
      {estado?.ok && estado.aMano && <ADarloAMano aMano={estado.aMano} />}
    </form>
  );
}

/**
 * El código con el que alguien entra la primera vez.
 *
 * **Ya no se muestra: se le manda a su correo.** Estaba dibujado en la fila,
 * en claro y con un botón de copiar, y había que pasárselo a mano. Eso lo
 * ponía en el HTML de esta pantalla —y de ahí en cualquier captura— y dejaba
 * el trámite a medias esperando que alguien se acordara de mandarlo.
 *
 * Lo que queda acá es el botón para mandárselo, y la salida de emergencia:
 * **si el correo no sale, el código aparece igual**, porque si no no habría
 * manera de dar de alta a nadie sin una cuenta de correo configurada.
 */
function CodigoDeAlta({ persona, tieneCodigo }: { persona: Persona; tieneCodigo: boolean }) {
  const [estado, mandar, mandando] = useActionState(mandarleElCodigoDeAlta, null);

  return (
    <form action={mandar} className="mt-1 flex flex-wrap items-center gap-2 text-menudo">
      <input type="hidden" name="id" value={persona.id} />
      <span className="text-apagado">
        {tieneCodigo
          ? "tiene un código de alta esperando"
          : "sin código de alta: no puede entrar"}
      </span>
      <button
        type="submit"
        disabled={mandando}
        className="min-h-toque font-semibold text-acento underline underline-offset-2 disabled:opacity-40"
      >
        {mandando
          ? "Mandando…"
          : tieneCodigo
            ? "Mandarle uno nuevo por correo"
            : "Mandarle un código por correo"}
      </button>
      {estado && !estado.ok && <span className="font-semibold text-alerta">{estado.motivo}</span>}
      {estado?.ok && !estado.aMano && (
        <span aria-live="polite" className="font-semibold text-acento">
          Se lo mandamos a {persona.correo}.
        </span>
      )}
      {estado?.ok && estado.aMano && <ADarloAMano aMano={estado.aMano} />}
    </form>
  );
}

/**
 * El código, a la vista, porque el correo no salió.
 *
 * **Es la salida de emergencia y se lee como tal.** Sin cuenta de correo
 * configurada —o con el correo caído— la cuenta quedaría en la lista sin poder
 * entrar nunca. Dice el motivo primero: lo que hay que arreglar es eso, no el
 * código.
 */
function ADarloAMano({ aMano }: { aMano: { codigo: string; porque: string } }) {
  return (
    <span
      aria-live="polite"
      className="flex w-full flex-wrap items-center gap-2 border-l-4 border-espera bg-hueco py-2 pl-3 pr-2"
    >
      <span className="w-full font-semibold text-espera">
        {aMano.porque} Pasale este código a mano:
      </span>
      {aMano.codigo ? (
        // Juntos: si no entran en el renglón, bajan los dos y no «Copiar» solo.
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <span className="cifras bg-lienzo px-2 py-0.5 font-bold tracking-wide">
            {aMano.codigo}
          </span>
          <Copiar texto={aMano.codigo} />
        </span>
      ) : null}
    </span>
  );
}

export function SumarPersona({ clientes }: { clientes: ClienteParaElegir[] }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, sumar, sumando] = useActionState(darDeAlta, null);
  // El rol se mira mientras se elige: con «Personalizado» aparecen las
  // secciones para tildar acá mismo.
  const [rol, setRol] = useState<Rol>("diseno");

  /** La última respuesta que este panel ya atendió. */
  const [atendida, setAtendida] = useState(estado);

  // **Salió bien: se cierra el panel.** Quedaba abierto con los campos
  // escritos y sin cartel, así que lo primero que hacía cualquiera era apretar
  // «Dar de alta» otra vez para ver si había prendido.
  //
  // **Salvo que el correo no haya salido.** Ahí queda el código a la vista
  // para pasarlo a mano, y cerrar el panel se lo llevaría puesto: es la única
  // vez que se muestra, porque la fila de esa persona ya no lo dibuja.
  if (estado !== atendida) {
    setAtendida(estado);
    if (estado?.ok && !estado.aMano) setAbierto(false);
  }

  if (!abierto) {
    return (
      <div className="mt-8 border-t-2 border-tinta pt-6">
        <button type="button" onClick={() => setAbierto(true)} className={BOTON}>
          Dar de alta a alguien
        </button>
      </div>
    );
  }

  return (
    <section className="mt-8 border-t-2 border-tinta pt-6">
      <form onSubmit={sinVaciar(sumar)} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* **El nombre se escribe acá.** Se sacaba del correo y se
              corregía después; con eso la lista mostraba «nari» hasta que
              alguien se acordara de editarla. */}
          <input
            name="nombre"
            placeholder="nombre"
            aria-label="Nombre"
            required
            minLength={2}
            autoFocus
            className={CAMPO}
          />
          <input
            name="correo"
            type="email"
            placeholder="correo"
            aria-label="Correo"
            required
            className={CAMPO}
          />
          <label className="flex items-center gap-2 text-menudo font-semibold">
            Rol
            <select
              name="rol"
              value={rol}
              onChange={(e) => setRol(e.target.value as Rol)}
              className={`h-[2.6rem] ${CAMPO_SUELTO}`}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {NOMBRE_DE_ROL[r]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* **Personalizado: las secciones se eligen acá, para esta persona.**
            No es un molde compartido: lo que se tilde queda en su ficha y se
            cambia desde su fila, sin tocar a nadie más. Con los otros roles
            no hace falta elegir nada: el rol ya dice qué ve. */}
        {rol === ROL_PERSONALIZADO && (
          <fieldset className="border-l-4 border-acento bg-acento-tenue/30 py-3 pl-4 pr-3">
            <legend className="sr-only">Secciones a las que entra</legend>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {SECCIONES.map((seccion) => (
                <li key={seccion}>
                  <label className="flex items-start gap-2 text-menudo">
                    <input
                      type="checkbox"
                      name="sueltas"
                      value={seccion}
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-acento)]"
                    />
                    <span className="min-w-0">
                      <span className="font-semibold">{NOMBRE_DE_SECCION[seccion]}</span>
                      <span className="block text-micro text-apagado">{QUE_HAY_EN[seccion]}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}

        {/* **El alcance se elige acá, junto con el rol.** No se preguntaba, y
            el alta ponía «todos»: toda persona nueva nacía viendo la carpeta
            de todos los clientes, y acotarla quedaba como un segundo paso que
            había que acordarse de hacer desde su fila. */}
        <ElegirClientes clientes={clientes} elegidos="todos" />

        {/* **El botón al pie y el error justo encima.** «Dar de alta» estaba en
            la primera fila, o sea antes de la mitad de lo que hay que decidir,
            y el error se dibujaba después del `</form>`: se apretaba un botón
            arriba y la respuesta aparecía fuera de la pantalla. */}
        {estado && !estado.ok && (
          <p aria-live="polite" className="text-menudo font-semibold text-alerta">
            {estado.motivo}
          </p>
        )}
        {estado?.ok && estado.aMano && (
          <p className="text-menudo">
            <ADarloAMano aMano={estado.aMano} />
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-linea pt-4">
          <button type="submit" disabled={sumando} className={BOTON}>
            {sumando ? "Dando de alta…" : "Dar de alta"}
          </button>
          <button type="button" onClick={() => setAbierto(false)} className={BOTON}>
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}
