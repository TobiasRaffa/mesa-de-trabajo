// Validación de las variables de entorno.
//
// Existe para que una configuración incompleta falle de una manera que se
// entienda. Sin esto, una variable olvidada en el panel de Netlify se
// manifiesta como un error críptico de Google en medio de una pantalla, y
// se pierden horas buscando en el lugar equivocado.

export type VariableRequerida = {
  nombre: string;
  /** Para qué sirve, en castellano, para que el mensaje de error enseñe algo. */
  para: string;
};

const REQUERIDAS: VariableRequerida[] = [
  { nombre: "GOOGLE_SA_EMAIL", para: "identificar a la cuenta de servicio ante Google" },
  { nombre: "GOOGLE_SA_KEY", para: "firmar el pedido de acceso a Google" },
];

/** Las que faltan o están vacías. Lista vacía significa que está todo. */
export function variablesFaltantes(): VariableRequerida[] {
  return REQUERIDAS.filter(({ nombre }) => !process.env[nombre]?.trim());
}

/**
 * Las que en la máquina son opcionales y en internet no.
 *
 * Sin `CLAVE_DE_ADMIN` no hay con qué firmar las sesiones de gestión, así que
 * nadie puede entrar —falla del lado seguro, pero falla—, y la tarea diaria
 * se queda sin su llave. Sin `SECRETO_DE_SESION`, cada instancia de Netlify
 * que arranque en frío puede generar la suya y los clientes se caen al saltar
 * de una a otra.
 *
 * Acá no valían de nada como advertencia en una tabla del documento de
 * despliegue: una configuración de seguridad que depende de que alguien se
 * acuerde de completar una fila es la fila que se olvida.
 */
const REQUERIDAS_EN_INTERNET: VariableRequerida[] = [
  {
    nombre: "CLAVE_DE_ADMIN",
    para: "la llave que firma las sesiones de gestión y la tarea diaria",
  },
  { nombre: "SECRETO_DE_SESION", para: "firmar las galletas, igual en todas las máquinas" },
];

/**
 * Si esto corre en Netlify, al compilar **o** al atender un pedido.
 *
 * **`NETLIFY` solo existe mientras se compila.** Las funciones que atienden
 * los pedidos no la reciben, así que todo freno que la miraba —«en internet
 * sin Supabase no se arranca»— actuaba en la compilación y en ejecución
 * dejaba pasar cualquier cosa. En ejecución Netlify pone `SITE_ID` (el
 * identificador del sitio): con las dos se cubren los dos momentos.
 */
export function enNetlify(): boolean {
  return Boolean(process.env.NETLIFY?.trim() || process.env.SITE_ID?.trim());
}

/** Cuántos caracteres tiene que tener, como mínimo, `SECRETO_DE_SESION`. */
export const LARGO_MINIMO_DEL_SECRETO = 32;

/**
 * Qué pasa con `SECRETO_DE_SESION`: `"falta"`, `"corto"` o `"bien"`.
 *
 * Vive acá y no en `acceso.ts` para que la compilación y la firma de las
 * galletas midan con la misma vara: si una dijera «corto» y la otra no, la
 * aplicación compilaría con un secreto que después no usa.
 */
export function estadoDelSecreto(): "falta" | "corto" | "bien" {
  const secreto = process.env.SECRETO_DE_SESION?.trim();
  if (!secreto) return "falta";
  return secreto.length >= LARGO_MINIMO_DEL_SECRETO ? "bien" : "corto";
}

/** El error de un secreto corto: el mismo texto al compilar y al firmar. */
export function errorDeSecretoCorto(): Error {
  return new Error(
    `SECRETO_DE_SESION tiene que tener ${LARGO_MINIMO_DEL_SECRETO} caracteres o más. ` +
      "Generá uno nuevo (el comando está en DESPLIEGUE.md) y cargalo en Netlify " +
      "o en .env.production.local, según dónde corra."
  );
}

/**
 * Corta la compilación si falta algo que en internet no puede faltar.
 *
 * Es el mismo freno que impide desplegar sin Supabase, y por el mismo motivo:
 * el despliegue saldría verde y el problema aparecería después, con gente
 * usándolo. Falla acá, que es cuando todavía no hay nadie.
 */
export function revisarLoQueInternetExige(): void {
  // **Un secreto corto, en producción, no arranca: ni en Netlify ni en la PC.**
  // Antes se ignoraba sin decir nada y se firmaba con el que la aplicación
  // había guardado: quien lo cargó creía que las galletas se firmaban con el
  // suyo, y en internet cada máquina terminaba usando otro. Mejor que falle
  // acá, con el motivo, que descubrirlo con los clientes rebotando.
  if (process.env.NODE_ENV === "production" && estadoDelSecreto() === "corto") {
    throw errorDeSecretoCorto();
  }

  if (!enNetlify()) return;

  // **El sitio del portal no lleva la llave de la agencia, a propósito.** Sin
  // ella, ninguna galleta de gestión puede valer ahí, ni en las rutas de
  // archivos que también la aceptan.
  const soloPortal = process.env.SOLO_PORTAL === "1";
  if (soloPortal && process.env.CLAVE_DE_ADMIN?.trim()) {
    throw new Error(
      "El sitio del portal (SOLO_PORTAL=1) no puede tener CLAVE_DE_ADMIN. " +
        "Sacala de las variables de este sitio en Netlify: es la llave de la agencia."
    );
  }
  const faltan = REQUERIDAS_EN_INTERNET.filter(
    ({ nombre }) =>
      !(soloPortal && nombre === "CLAVE_DE_ADMIN") && !process.env[nombre]?.trim()
  );
  if (faltan.length === 0) return;

  const lista = faltan.map((v) => `  - ${v.nombre}: ${v.para}`).join("\n");
  throw new Error(
    `Faltan variables que en internet no pueden faltar:\n${lista}\n\n` +
      `Se cargan en Netlify, en Site configuration -> Environment variables. ` +
      `Está explicado en DESPLIEGUE.md.`
  );
}

/**
 * Deja la llave privada como la espera el módulo de criptografía: con saltos
 * de línea de verdad.
 *
 * Hace falta porque la misma llave llega de dos formas según dónde corra:
 *
 *   - En la máquina, desde `.env.local` entre comillas, ya con saltos reales.
 *   - En Netlify, pegada en un panel web, donde lo habitual es escribirla en
 *     una sola línea con la secuencia `\n` escrita literalmente.
 *
 * Si no se contemplan las dos, funciona en un lado y falla en el otro con un
 * error de Google que no explica nada. Convertir es inofensivo cuando no hay
 * nada que convertir, así que se hace siempre.
 */
export function normalizarLlave(bruta: string): string {
  // **Tal como sale del JSON de Google, también sirve.** En `.env.local` las
  // comillas las saca quien lee el archivo; en Netlify no las saca nadie, y una
  // llave pegada como `"-----BEGIN…\n",` llegaba a Google con comillas y coma, y
  // Drive dejaba de responder sin un error que lo dijera.
  return bruta
    .trim()
    .replace(/,$/, "")
    .replace(/^["']|["']$/g, "")
    .replace(/\\n/g, "\n")
    .replace(/\r/g, "")
    .trim();
}

/**
 * Devuelve las credenciales de Google, o falla con un mensaje que dice qué
 * hacer y dónde.
 */
export function credencialesDeGoogle(): { email: string; llave: string } {
  const faltantes = variablesFaltantes().filter((v) => v.nombre.startsWith("GOOGLE_"));

  if (faltantes.length > 0) {
    const lista = faltantes.map((v) => `  - ${v.nombre}: ${v.para}`).join("\n");
    throw new Error(
      `Faltan variables de entorno:\n${lista}\n\n` +
        `En tu máquina se cargan desde .env.local. En Netlify se configuran en ` +
        `Site settings → Environment variables.`
    );
  }

  return {
    email: process.env.GOOGLE_SA_EMAIL!.trim(),
    llave: normalizarLlave(process.env.GOOGLE_SA_KEY!),
  };
}
