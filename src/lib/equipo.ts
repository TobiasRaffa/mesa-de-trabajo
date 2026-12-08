// Quiénes son del equipo.
//
// Existe por dos cosas que se pidieron juntas y resultaron ser la misma:
// **asignar** un trabajo a alguien, y **avisarle** cuando pasa algo. Sin una
// lista de personas, «avisarle al asignado» no tiene a quién avisarle.
//
// **Esta lista es la lista de usuarios.** No hay otra que mantener: quien está
// acá con un correo y un rol puede entrar, y quien no está no entra. Dar de
// alta a alguien es escribir su correo y elegirle un rol; la contraseña la
// pone esa persona la primera vez que entra, y no la sabe nadie más —ni
// siquiera quien la dio de alta—.
//
// **El rol no se copia, se referencia.** Lo que ve alguien se calcula cada vez
// a partir de su rol, así que cambiar qué ve «Diseño» cambia lo que ven todas
// las diseñadoras hoy, sin tener que repasarlas una por una. Las reglas están
// en `dominio/roles.ts`, donde puede leerlas también el navegador.

import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { coleccion } from "@/lib/almacen";
import { recordadaPorPedido } from "@/lib/porPedido";
import {
  esAlcance,
  esRol,
  esSeccion,
  ROL_DE_ANTES,
  seccionesDe,
  type Alcance,
  type Rol,
  type Seccion,
} from "@/dominio/roles";

export type Persona = {
  id: string;
  nombre: string;
  /** A dónde le llegan los avisos. Es además con lo que entra. */
  correo: string;
  /**
   * Le llega **todo**, esté asignada o no.
   *
   * Es el primer paso hacia los roles, y por ahora el único que hace falta:
   * alguien de la agencia tiene que enterarse de todo lo que pasa, y el resto
   * solo de lo suyo. Sin esto, un aviso de una carpeta que nadie tiene
   * asignada no le llegaba a nadie.
   */
  avisaDeTodo: boolean;
  /**
   * Cómo aparece esta persona cuando comenta en Drive.
   *
   * **Sirve para no ponerle al cliente palabras que no dijo.** Los comentarios
   * escritos encima de un archivo se copian a la lista de cambios pedidos, y
   * desde Drive un pedido del cliente y una nota que el diseñador se deja a sí
   * mismo son la misma cosa: un nombre y un texto. Con esto, lo que escribe el
   * equipo no entra a esa lista.
   *
   * Vacío no rompe nada: además de esto se compara contra el nombre y el
   * correo que ya están cargados. Hace falta cuando Google la muestra con otro
   * nombre —«Persona de Prueba» donde acá dice «Nari»—, que es cuando el
   * problema aparece.
   */
  enDrive?: string;
  /** Qué parte de la gestión le toca. */
  rol: Rol;
  /**
   * Secciones que tiene **además** de las de su rol.
   *
   * Nunca quitan: no hay forma de sacarle a alguien algo que su rol le da. Para
   * eso se le cambia el rol, que es la decisión que de verdad se está tomando.
   */
  sueltas: Seccion[];
  /**
   * A qué clientes llega.
   *
   * `"todos"` quiere decir los que haya, incluidos los que se den de alta
   * mañana. Una lista con todos los de hoy dejaría afuera a los nuevos sin que
   * nadie se entere.
   */
  clientes: Alcance;
};

/**
 * Lo que se guarda de una persona y **no** es parte de `Persona`.
 *
 * `Persona` viaja entera al navegador —el árbol de clientes la usa para el
 * desplegable de «quién lo lleva»—, así que lo que va ahí lo ve cualquiera
 * del equipo. El código de alta no puede: es con lo que se reclama una cuenta.
 * Se guarda en la misma ficha, pero se lee solo por `codigoDeAltaDe`, que
 * únicamente llaman la puerta —para compararlo— y el armador del correo que se
 * lo manda a su dueña. Hay un guardián en `cimientos.test.ts` que lo verifica.
 */
type Guardada = Persona & {
  /**
   * Con qué entra la primera vez, además del correo.
   *
   * **Sin esto, dar de alta un correo era regalar la cuenta a quien llegara
   * primero.** Entre el alta y la primera entrada, cualquiera que conociera el
   * correo —que es público: está en la firma de cada mail— podía entrar antes
   * que su dueña y quedarse con la cuenta. El código lo ve solo quien
   * administra, en Admin, y se lo pasa por donde le habla siempre. Se borra
   * en cuanto la contraseña queda puesta, y vuelve a aparecer si se la
   * reinician.
   */
  codigoDeAlta?: string;
};

/**
 * Un código de alta nuevo: ocho letras y números que no se confunden entre sí
 * —sin O ni 0, sin I ni 1— porque se van a dictar por teléfono.
 */
export function nuevoCodigoDeAlta(): string {
  const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join("");
}

/** Cómo se muestra: en dos mitades, que se leen mejor que ocho seguidas. */
export const codigoLegible = (codigo: string) => `${codigo.slice(0, 4)}-${codigo.slice(4)}`;

/** Deja un código escrito a mano comparable: sin guiones, espacios ni minúsculas. */
export const normalizarCodigo = (escrito: string) =>
  escrito.replace(/[\s-]+/g, "").trim().toUpperCase();

/**
 * El código de alta de alguien, o `null` si no tiene —porque ya eligió su
 * contraseña, o porque se dio de alta antes de que existieran los códigos—.
 */
export async function codigoDeAltaDe(id: string): Promise<string | null> {
  const guardada = await almacen.uno(id);
  const codigo = guardada?.codigoDeAlta;
  return typeof codigo === "string" && codigo ? codigo : null;
}

/** Si lo que escribió es el código de alta de esta persona. */
export async function codigoDeAltaCorrecto(id: string, escrito: string): Promise<boolean> {
  const codigo = await codigoDeAltaDe(id);
  if (!codigo) return false;
  // **Lo guardado también se normaliza.** El de la primera persona admin se
  // carga a mano por SQL, y nada garantiza que venga sin guiones ni en
  // mayúsculas: comparado tal cual, el primer ingreso fallaba siempre.
  const guardado = normalizarCodigo(codigo);
  // **Uno que normalizado queda vacío no es un código.** Un « - » cargado a
  // mano en la base, comparado con un campo vacío, daba «correcto»: la cuenta
  // quedaba abierta para quien supiera el correo.
  if (!guardado) return false;
  const a = Buffer.from(guardado);
  const b = Buffer.from(normalizarCodigo(escrito));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Una dirección de correo con forma de dirección de correo.
 *
 * No valida que exista —eso solo lo dice mandarle algo— pero descarta lo que
 * seguro no va a andar: sin arroba, sin punto después, con espacios.
 */
export function correoValido(correo: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo.trim());
}

/**
 * Cómo se llama alguien de quien solo sabemos el correo.
 *
 * El alta pide un correo y nada más, pero el nombre se usa en toda la
 * aplicación —quién lleva un trabajo, quién firmó una entrega— y «» no se
 * puede mostrar. Lo que hay antes del arroba es una primera aproximación
 * razonable, y la persona lo corrige cuando entra por primera vez.
 */
export function nombreDesdeCorreo(correo: string): string {
  const antes = correo.trim().split("@")[0] ?? "";
  const limpio = antes.replace(/[._-]+/g, " ").trim();
  if (!limpio) return "Sin nombre";
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

function esPersona(v: unknown): v is Persona {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return typeof p.id === "string" && typeof p.nombre === "string";
}

/**
 * Lo guardado, con todo lo que pueda faltar puesto en su lugar.
 *
 * **Pasa por acá todo lo que sale de este módulo**, y no solo `elEquipo()`: una
 * ficha cargada antes de que existieran los roles no tiene rol, y quien la lea
 * por el otro camino se encontraría con `undefined` justo en el momento de
 * decidir qué puede ver. Se le da el rol de antes, que está explicado allá.
 */
function completar(p: Persona): Persona {
  // Campo por campo, y no `...p`: lo que no es parte de `Persona` —el código
  // de alta— tiene que quedar afuera de lo que viaja al navegador.
  return {
    id: p.id,
    nombre: p.nombre,
    correo: typeof p.correo === "string" ? p.correo : "",
    avisaDeTodo: p.avisaDeTodo === true,
    enDrive: typeof p.enDrive === "string" && p.enDrive ? p.enDrive : undefined,
    rol: esRol(p.rol) ? p.rol : ROL_DE_ANTES,
    sueltas: Array.isArray(p.sueltas) ? p.sueltas.filter(esSeccion) : [],
    // Quien fue cargado antes de que esto existiera llegaba a todos los
    // clientes, y así se queda: bajarle el acceso en silencio se parece
    // demasiado a un error. Se ve y se cambia en Admin.
    clientes: esAlcance(p.clientes) ? p.clientes : "todos",
  };
}

/** Lo mismo, conservando lo que no viaja. */
function completarGuardada(p: Guardada): Guardada {
  return {
    ...completar(p),
    ...(typeof p.codigoDeAlta === "string" && p.codigoDeAlta
      ? { codigoDeAlta: p.codigoDeAlta }
      : {}),
  };
}

// **Recordada por pedido.** Quién entró, quién lleva cada carpeta y cómo firma
// el equipo en Drive salen de acá, y se preguntaban una vez por renglón. Toda
// escritura la olvida sola (ver `recordadaPorPedido`): dar de alta, cambiar un
// rol o sacar a alguien se ve en la lectura siguiente del mismo pedido.
const almacen = recordadaPorPedido(coleccion<Guardada>("equipo", esPersona), "equipo");

export async function elEquipo(): Promise<Persona[]> {
  // El orden es el de alta, que es el que espera quien la cargó.
  return Object.values(await almacen.todo()).map(completar);
}

/**
 * Cómo se llama cada una, por identificador, **en una sola lectura**.
 *
 * `personaPorId` es un documento por llamada, y el árbol la llamaba una vez por
 * carpeta y otra por pieza para poner el nombre de quien la lleva: en Supabase
 * eso es un viaje de red por renglón de la lista.
 */
export async function nombresDelEquipo(): Promise<Map<string, string>> {
  const todos = await almacen.todo();
  return new Map(Object.entries(todos).map(([id, p]) => [id, completar(p).nombre]));
}

/**
 * Lo único del equipo que cruza al navegador.
 *
 * **La ficha entera viajaba entera.** Las pantallas que dibujan el desplegable
 * de «quién lo lleva» recibían `Persona[]` como prop de un componente cliente,
 * y Next serializa todos los campos: el correo de todo el equipo, el rol de
 * cada uno y —desde que existe el alcance— **la lista de clientes que lleva
 * cada uno**. O sea que alguien acotado a un cliente recibía, en el HTML de
 * `/gestion`, los identificadores de Drive de las cuentas de sus compañeras:
 * justo lo que la aplicación le niega en todas las demás puertas.
 *
 * Lo que esas pantallas usan es el nombre y el identificador. Nada más.
 *
 * **El tipo no alcanza para que esto no vuelva**, y por eso hay un guardián:
 * pasar un `Persona` donde se espera un `DelEquipo` compila sin una queja —le
 * sobran campos, que es lo que TypeScript permite— y la fuga vuelve en
 * silencio. Lo que la corta es mapear acá, del lado del servidor.
 */
export type DelEquipo = { id: string; nombre: string };

/** El equipo, recortado a lo que se puede mandar al navegador. */
export async function equipoParaElegir(): Promise<DelEquipo[]> {
  return (await elEquipo()).map((p) => ({ id: p.id, nombre: p.nombre }));
}

/** Qué secciones ve una persona: las de su rol más las sueltas. */
export const seccionesDePersona = (p: Persona): Seccion[] => seccionesDe(p.rol, p.sueltas);

/** A qué clientes llega una persona. */
export const alcanceDePersona = (p: Persona): Alcance => p.clientes;

/**
 * Da de alta a alguien: un correo y un rol.
 *
 * **No recibe contraseña, y eso es el punto.** La pone la persona la primera
 * vez que entra, y desde ese momento no la sabe nadie más. Quien da el alta no
 * puede leerla ni por accidente, porque nunca pasó por sus manos.
 */
export async function sumarAlEquipo(datos: {
  correo: string;
  rol: Rol;
  nombre?: string;
  avisaDeTodo?: boolean;
  enDrive?: string;
  sueltas?: Seccion[];
  clientes?: Alcance;
}): Promise<Persona> {
  const correo = datos.correo.trim().slice(0, 120);
  const persona: Guardada = {
    id: randomUUID(),
    nombre: (datos.nombre?.trim() || nombreDesdeCorreo(correo)).slice(0, 60),
    correo,
    avisaDeTodo: datos.avisaDeTodo === true,
    enDrive: datos.enDrive?.trim().slice(0, 120) || undefined,
    rol: datos.rol,
    sueltas: (datos.sueltas ?? []).filter(esSeccion),
    clientes: esAlcance(datos.clientes) ? datos.clientes : "todos",
    codigoDeAlta: nuevoCodigoDeAlta(),
  };
  await almacen.guardar(persona.id, persona);
  return completar(persona);
}

/**
 * Le da un código de alta nuevo a alguien. El de antes deja de servir.
 *
 * Se llama al reiniciarle la contraseña —vuelve a estar «sin contraseña», y
 * sin código cualquiera podría reclamar la cuenta— y para quien se dio de alta
 * antes de que existieran los códigos.
 */
export async function renovarCodigoDeAlta(id: string): Promise<string | null> {
  const codigo = nuevoCodigoDeAlta();
  const quedo = await almacen.cambiar(id, (habia) =>
    habia ? completarGuardada({ ...habia, codigoDeAlta: codigo }) : undefined
  );
  return quedo ? codigo : null;
}

/** Ya eligió su contraseña: el código cumplió y se va. */
export async function borrarCodigoDeAlta(id: string): Promise<void> {
  await almacen.cambiar(id, (habia) => (habia ? completar(habia) : undefined));
}

/**
 * Cambia lo que se puede cambiar de alguien.
 *
 * Lo que no se le pasa queda como estaba: así el formulario de la ficha puede
 * guardar el nombre sin tener que reenviar el rol, y la pantalla de accesos
 * puede cambiar el rol sin tocar el nombre. Dos formularios que mandan el
 * mundo entero terminan pisándose el uno al otro.
 */
export async function cambiarPersona(
  id: string,
  cambios: Partial<Omit<Persona, "id">>
): Promise<void> {
  const recortado: Partial<Persona> = { ...cambios };
  if (typeof recortado.nombre === "string") recortado.nombre = recortado.nombre.trim().slice(0, 60);
  if (typeof recortado.correo === "string") recortado.correo = recortado.correo.trim().slice(0, 120);
  if (typeof recortado.enDrive === "string") {
    recortado.enDrive = recortado.enDrive.trim().slice(0, 120) || undefined;
  }
  if (recortado.sueltas) recortado.sueltas = recortado.sueltas.filter(esSeccion);
  if ("clientes" in recortado && !esAlcance(recortado.clientes)) delete recortado.clientes;

  // En un solo paso: cambiar el rol desde una pantalla y el nombre desde otra,
  // a la vez, perdía uno de los dos.
  await almacen.cambiar(id, (habia) =>
    habia ? completarGuardada({ ...habia, ...recortado }) : undefined
  );
}

/**
 * Con qué nombres se reconoce al equipo en un comentario de Drive.
 *
 * Los tres de cada persona, y no solo el de Drive: lo habitual es que Google
 * la muestre con el mismo nombre que está cargado acá, y en ese caso esto
 * funciona sin que nadie tenga que completar nada.
 */
export async function comoFirmaElEquipo(): Promise<string[]> {
  return (await elEquipo())
    .flatMap((p) => [p.enDrive, p.nombre, p.correo])
    .filter((x): x is string => Boolean(x && x.trim()));
}

/**
 * Saca a alguien del equipo.
 *
 * No toca lo que tenía asignado: una carpeta asignada a alguien que ya no está
 * queda mostrando «sin asignar», que es la verdad. Reasignarla es una decisión
 * de una persona, no algo que deba pasar solo mientras nadie mira.
 */
export async function sacarDelEquipo(id: string): Promise<void> {
  await almacen.borrar(id);
}

export async function personaPorId(id: string | undefined): Promise<Persona | null> {
  if (!id) return null;
  const guardada = await almacen.uno(id);
  return guardada ? completar(guardada) : null;
}

/**
 * Quién entra con ese correo.
 *
 * Se compara en minúsculas y sin espacios de los costados: nadie escribe su
 * correo dos veces igual, y «no me deja entrar» por una mayúscula es el peor
 * rato que puede hacerle pasar una puerta a alguien.
 */
export async function personaPorCorreo(correo: string): Promise<Persona | null> {
  const buscado = correo.trim().toLowerCase();
  if (!buscado) return null;
  return (await elEquipo()).find((p) => p.correo.trim().toLowerCase() === buscado) ?? null;
}

/** Quiénes reciben todo, tengan o no algo asignado. */
export async function quienesRecibenTodo(): Promise<Persona[]> {
  return (await elEquipo()).filter((p) => p.avisaDeTodo);
}
