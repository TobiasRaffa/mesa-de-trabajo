// El almacén de cuando esté en internet.
//
// Una sola tabla, `documentos(coleccion, id, datos jsonb)`. Es la forma que
// tiene lo que la aplicación guarda: once colecciones de documentos con su
// identificador, sin consultas que crucen unas con otras.
//
// **Por qué una tabla y no catorce.** Hubo catorce escritas en las primeras
// migraciones, de un diseño que la aplicación nunca implementó. Quedaron ahí
// describiendo algo que no existía, y conectarlas hubiera fallado de entrada.
// Un esquema que se escribe antes que el código envejece sin que nadie lo
// note; este no puede, porque es el mismo que usa el código.
//
// El día que haga falta cruzar datos —informes, facturación— se normaliza lo
// que lo necesite. Migrar de jsonb a columnas es una migración normal;
// arrancar con catorce tablas equivocadas es la deuda que ya tuvimos.
//
// Se habla por HTTP con `fetch`, igual que con Drive y con el correo: un
// select y un upsert son dos pedidos, y traer un cliente entero para eso es
// código que después hay que mantener.

import { sinCambios, type Almacen, type Coleccion, type Documento } from "@/lib/almacen/contrato";

/**
 * La llave **de servicio**, no la pública.
 *
 * Toda la lectura y la escritura pasan por el servidor: el navegador nunca
 * habla con la base. Por eso la llave que se usa es la que puede todo, y por
 * eso `documentos` tiene la política de acceso cerrada para todo el resto —lo
 * que protege los datos de un cliente sigue siendo el código, igual que hoy—.
 */
export function credenciales(): { url: string; llave: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const llave = process.env.SUPABASE_SERVICE_KEY?.trim();
  return url && llave ? { url, llave } : null;
}

export function supabaseConfigurado(): boolean {
  return credenciales() !== null;
}

const TABLA = "documentos";

/**
 * Cuánto se espera a Supabase antes de darlo por perdido.
 *
 * **Sin tope, una base lenta colgaba la pantalla entera** hasta que la
 * plataforma cortaba la función —en Netlify, a los diez segundos o más—, con
 * una página en blanco y sin decir qué pasó. Con tope, el pedido falla con un
 * error que dice qué fue, a tiempo para que la pantalla lo muestre.
 *
 * Escribir tiene más margen que leer: cortar una escritura que la base ya
 * estaba haciendo deja la duda de si quedó o no, y eso es peor que esperar.
 */
const ESPERA_LEER_MS = 8_000;
const ESPERA_ESCRIBIR_MS = 15_000;

/** Lo que contestó la base, con los encabezados: el conteo viaja ahí. */
async function pedirConEncabezados(
  ruta: string,
  opciones: RequestInit & { prefer?: string } = {}
): Promise<{ datos: unknown; encabezados: Headers }> {
  const cred = credenciales();
  if (!cred) throw new Error("Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY.");

  const { prefer, ...resto } = opciones;
  const lee = (resto.method ?? "GET") === "GET";
  const espera = lee ? ESPERA_LEER_MS : ESPERA_ESCRIBIR_MS;
  let r: Response;
  try {
    r = await fetch(`${cred.url}/rest/v1/${ruta}`, {
      ...resto,
      headers: {
        apikey: cred.llave,
        Authorization: `Bearer ${cred.llave}`,
        "Content-Type": "application/json",
        ...(prefer ? { Prefer: prefer } : {}),
        ...resto.headers,
      },
      // Lo que se guarda nunca se cachea: el sentido de leerlo es lo último.
      cache: "no-store",
      signal: resto.signal ?? AbortSignal.timeout(espera),
    });
  } catch (error) {
    // El corte por tiempo llega como un `TimeoutError` que no dice de qué:
    // se dice acá, para que el registro cuente que fue la base.
    if ((error as { name?: string })?.name === "TimeoutError") {
      throw new Error(
        `Supabase no contestó en ${espera / 1000} s (${lee ? "leyendo" : "escribiendo"}).`,
        { cause: error }
      );
    }
    throw error;
  }

  if (!r.ok) {
    const detalle = await r.text().catch(() => "");
    // El código va pegado al error porque hay uno que **no es una falla**: el
    // 409 de «esa fila ya existe», que en `cambiar` quiere decir que alguien
    // ganó la carrera y hay que volver a leer.
    throw Object.assign(
      new Error(`Supabase devolvió ${r.status}: ${detalle.slice(0, 200)}`),
      { estado: r.status }
    );
  }
  // Un DELETE o un upsert sin `return=representation` no traen cuerpo.
  const texto = await r.text();
  return { datos: texto ? JSON.parse(texto) : null, encabezados: r.headers };
}

async function pedir(
  ruta: string,
  opciones: RequestInit & { prefer?: string } = {}
): Promise<unknown> {
  return (await pedirConEncabezados(ruta, opciones)).datos;
}

type Fila = { id: string; datos: unknown };

/** Si el error es «esa fila ya existe». */
const esChoque = (e: unknown) => (e as { estado?: number })?.estado === 409;

/**
 * Cuántas veces se vuelve a intentar un `cambiar` que perdió la carrera.
 *
 * Cada reintento pasa porque **otro** guardó, así que agotarlos quiere decir
 * que hay una tormenta de escrituras sobre el mismo documento, y eso ya no se
 * arregla insistiendo: se avisa. Fallar es correcto; lo que no se puede es
 * guardar pisando lo del otro.
 */
const INTENTOS = 8;

/**
 * Espera antes de volver a intentar, **creciendo y con algo de azar**.
 *
 * Sin esto los reintentos salían todos en el mismo instante: los que habían
 * chocado volvían a leer juntos, volvían a chocar juntos, y cinco vueltas se
 * gastaban en milisegundos. Se vio en una ráfaga de veinte intentos contra la
 * puerta de entrar: trece terminaron en un error 500 en vez de en «probá en un
 * minuto». Esperar un poco más cada vez, y no lo mismo que el de al lado, hace
 * que los que chocaron se ordenen solos.
 */
function esperarUnPoco(intento: number): Promise<void> {
  const ms = 15 * 2 ** intento + Math.random() * 25;
  return new Promise((listo) => setTimeout(listo, ms));
}

/**
 * ¿El error es «esa función no existe en la base»?
 *
 * PostgREST lo contesta con `PGRST202`. Se mira el código y no el texto porque
 * el texto trae el nombre de los parámetros y cambia solo.
 */
function esFuncionQueFalta(error: unknown): boolean {
  return error instanceof Error && error.message.includes("PGRST202");
}

/**
 * Cuántas filas se piden por vez.
 *
 * **Supabase corta cada respuesta en mil filas y no avisa** («Max rows», que
 * viene así por omisión). Con un solo pedido, el día que una colección pasaba
 * de mil lo más nuevo desaparecía de `todo()` —el orden es por creación— y
 * `uno()` lo seguía encontrando: lo que se veía y lo que estaba guardado
 * dejaban de coincidir. Se pide de a mil, y si alguien bajara «Max rows» por
 * debajo de esto, `leerPaginado` lo nota por el conteo y falla en vez de
 * perder lo del final.
 */
const PAGINA = 1000;

/**
 * El total que dice `Content-Range` —lo que va después de la barra en
 * `0-999/5000`—, o `null` si no vino o la base no lo sabe (un asterisco).
 */
function totalDe(encabezados: Headers): number | null {
  const rango = encabezados.get("content-range");
  const total = rango?.split("/")[1];
  if (total === undefined || total === "*") return null;
  const n = Number(total);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Todas las filas de una consulta, **con las páginas pedidas a la vez**.
 *
 * Iban de a una, esperando cada página para pedir la siguiente: cinco mil
 * piezas eran cinco viajes en fila. Ahora la primera pide además el conteo
 * (`Prefer: count=exact`), y con eso se sabe cuántas faltan y salen todas
 * juntas.
 *
 * **El conteo es también la guarda.** Antes se seguía «hasta que vuelva una
 * página incompleta», y si alguien bajaba «Max rows» por debajo de `PAGINA`
 * la primera ya volvía corta y la lectura terminaba ahí, callada, con lo del
 * final perdido. Ahora, si lo leído no suma lo que la base dijo que había, se
 * vuelve a intentar una vez —alguien pudo escribir en el medio— y si sigue sin
 * cerrar, falla con el motivo: mostrar menos de lo que hay como si fuera todo
 * es la peor forma de fallar.
 *
 * El orden lleva el `id` de desempate: dos filas creadas en el mismo instante
 * podrían cambiar de lugar entre un pedido y el siguiente, y una se repetiría
 * mientras otra se pierde.
 */
async function leerPaginado(consulta: string): Promise<Fila[]> {
  const pagina = (desde: number, prefer?: string) =>
    pedirConEncabezados(
      `${consulta}&order=creado.asc,id.asc&limit=${PAGINA}&offset=${desde}`,
      prefer ? { prefer } : {}
    );

  for (let intento = 0; ; intento++) {
    const primera = await pagina(0, "count=exact");
    const filas = (primera.datos ?? []) as Fila[];
    const total = totalDe(primera.encabezados);

    // Sin conteo —un PostgREST que no lo manda— se sigue como antes: página
    // por página hasta que vuelva una incompleta.
    if (total === null) {
      const todas = [...filas];
      for (let desde = PAGINA, ultima = filas; ultima.length === PAGINA; desde += PAGINA) {
        ultima = ((await pagina(desde)).datos ?? []) as Fila[];
        todas.push(...ultima);
      }
      return todas;
    }

    const resto = await Promise.all(
      Array.from({ length: Math.max(0, Math.ceil(total / PAGINA) - 1) }, (_, i) =>
        pagina((i + 1) * PAGINA).then((r) => (r.datos ?? []) as Fila[])
      )
    );
    const todas = [...filas, ...resto.flat()];
    if (todas.length === total) return todas;

    if (intento >= 1) {
      throw new Error(
        `Supabase dijo que había ${total} filas y llegaron ${todas.length}. ` +
          `Si «Max rows» (Settings → API) está por debajo de ${PAGINA}, hay que ` +
          `volver a subirlo: con menos, cada página llega cortada.`
      );
    }
  }
}

/** Una fila tal como está en la base, con sus fechas. */
export type FilaEntera = {
  coleccion: string;
  id: string;
  datos: unknown;
  creado: string;
  modificado: string;
};

/**
 * Todas las filas de todas las colecciones. **Solo para el respaldo.**
 *
 * No valida nada a propósito: un respaldo que dejara afuera lo que hoy no
 * pasa la validación perdería justo lo que alguien va a querer mirar.
 */
export async function todasLasFilas(): Promise<FilaEntera[]> {
  return (await leerPaginado(
    `${TABLA}?select=coleccion,id,datos,creado,modificado`
  )) as unknown as FilaEntera[];
}

export const enSupabase: Almacen = {
  coleccion<T>(nombre: string, valido: (valor: unknown) => valor is T): Coleccion<T> {
    const filtro = `coleccion=eq.${encodeURIComponent(nombre)}`;

    async function todo(): Promise<Record<string, T>> {
      const filas = await leerPaginado(`${TABLA}?${filtro}&select=id,datos`);

      const salida: Record<string, T> = {};
      for (const fila of filas) {
        // Lo que sale de la base se valida igual que lo que llega por la red:
        // alguien puede haberlo tocado a mano, o haberlo escrito una versión
        // anterior de la aplicación.
        if (valido(fila.datos)) salida[fila.id] = fila.datos;
      }
      return salida;
    }

    async function upsert(filas: Array<{ id: string; datos: T }>): Promise<void> {
      if (filas.length === 0) return;
      await pedir(`${TABLA}?on_conflict=coleccion,id`, {
        method: "POST",
        prefer: "resolution=merge-duplicates",
        body: JSON.stringify(filas.map((f) => ({ coleccion: nombre, ...f }))),
      });
    }

    async function borrarVarios(ids: string[]): Promise<void> {
      if (ids.length === 0) return;
      // Adentro de las comillas de `in.(…)` PostgREST escapa con barra
      // invertida: `\` va doble y `"` va como `\"`. Duplicar la comilla, como
      // en CSV, no lo entiende, y el borrado no encontraba nada sin dar error.
      // Las barras primero, para no volver a escapar las que agregan las
      // comillas.
      const lista = ids
        .map((i) => `"${i.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)
        .join(",");
      await pedir(`${TABLA}?${filtro}&id=in.(${encodeURIComponent(lista)})`, {
        method: "DELETE",
      });
    }

    return {
      todo,
      /**
       * Los que empiezan así, preguntados como corresponde.
       *
       * `like` con el comodín al final usa el índice de la clave primaria: la
       * base manda solo los que importan en vez de todos los de la colección.
       */
      async losQueEmpiezanCon(prefijo) {
        // `%` y `_` son comodines de `like`; un identificador que los tenga
        // adentro traería de más.
        const escapado = prefijo.replace(/([%_\\])/g, "\\$1");
        const filas = await leerPaginado(
          `${TABLA}?${filtro}&id=like.${encodeURIComponent(`${escapado}*`)}&select=id,datos`
        );

        const salida: Record<string, T> = {};
        for (const fila of filas) {
          if (valido(fila.datos)) salida[fila.id] = fila.datos;
        }
        return salida;
      },
      async uno(id) {
        const filas = (await pedir(
          `${TABLA}?${filtro}&id=eq.${encodeURIComponent(id)}&select=datos&limit=1`
        )) as Array<{ datos: unknown }> | null;
        const datos = filas?.[0]?.datos;
        return valido(datos) ? datos : undefined;
      },
      async guardar(id, valor) {
        await upsert([{ id, datos: valor }]);
      },
      /**
       * Varios de una vez, **en una sola transacción**.
       *
       * El contrato dice que esto existe porque hay cambios que no tienen
       * sentido a medias, y del lado de acá la promesa era falsa: eran dos
       * pedidos HTTP, un borrado y después una escritura, y un corte en el
       * medio dejaba la mitad hecha —las carpetas sin su plazo propio y el
       * cliente sin el nuevo, o sea todo heredando de la nada—. En el almacén
       * de archivos es una sola escritura y se cumple sola.
       *
       * Ahora lo hace una función de Postgres, que corre entera o no corre.
       * `null` borra, que es como el contrato escribe `undefined`.
       */
      async guardarVarios(cambios) {
        if (Object.keys(cambios).length === 0) return;

        const comoJson: Record<string, T | null> = {};
        for (const [id, valor] of Object.entries(cambios)) {
          comoJson[id] = valor === undefined ? null : valor;
        }

        try {
          await pedir("rpc/guardar_varios", {
            method: "POST",
            body: JSON.stringify({ la_coleccion: nombre, cambios: comoJson }),
          });
          return;
        } catch (error) {
          // **Si la función no está, se guarda como antes y se avisa.**
          //
          // La base puede ser más vieja que el código: alguien sube esta
          // versión y todavía no pegó `003_guardar_varios.sql`. Sin esto, ese
          // día se rompe **todo lo que escriba más de un documento** —guardar
          // un calendario, cambiar un plazo con lo que hereda debajo, entregar
          // una tanda— con un 404 de Postgres en la cara y una pantalla en
          // blanco.
          //
          // El camino viejo no es atómico, que es justamente lo que la función
          // vino a arreglar: un corte en el medio deja la mitad hecha. Pero es
          // exactamente lo que esta aplicación hizo durante meses, así que
          // degradar a eso no empeora nada, y un aviso en el registro dice qué
          // falta hacer.
          if (!esFuncionQueFalta(error)) throw error;

          console.warn(
            "Falta la función `guardar_varios` en la base: pegá " +
              "supabase/migraciones/003_guardar_varios.sql en el SQL Editor. " +
              "Mientras tanto se guarda en dos pasos, sin transacción."
          );

          const aBorrar = Object.keys(cambios).filter((id) => cambios[id] === undefined);
          const aEscribir = Object.entries(cambios)
            .filter(([, valor]) => valor !== undefined)
            .map(([id, valor]) => ({ id, datos: valor as T }));

          // **Primero se escribe y después se borra.** Al revés, un corte en el
          // medio dejaba borrado lo de abajo sin haber escrito lo de arriba:
          // plazos y responsables que desaparecían sin reemplazo. En este orden
          // lo peor que puede quedar es algo de más, que la próxima escritura
          // corrige; nunca algo de menos.
          await upsert(aEscribir);
          await borrarVarios(aBorrar);
        }
      },
      async borrar(id) {
        await borrarVarios([id]);
      },

      /**
       * Leer y escribir en un solo paso.
       *
       * Acá no se puede hacer cola como en los archivos: no hay un proceso
       * solo, y en Netlify cada pedido puede caer en otra máquina. Lo que hay
       * es el número de versión que lleva cada fila: se lee con su versión, se
       * escribe **solo si la fila sigue en esa versión**, y si no se vuelve a
       * leer. Quien pierde la carrera se entera; nadie pisa a nadie.
       *
       * La versión la sube la base en cada escritura, no esto: si la mandara
       * el código, alcanzaría con olvidarse una vez para que dos escrituras
       * quedaran con el mismo número y la guarda dejara pasar las dos.
       */
      async cambiar(id, como) {
        const suya = `${filtro}&id=eq.${encodeURIComponent(id)}`;

        for (let intento = 0; intento < INTENTOS; intento++) {
          // Desde el segundo intento se espera un poco antes de volver a leer:
          // ver `esperarUnPoco`. Al principio y no al final, así el último
          // fracaso no paga una espera que no sirve para nada.
          if (intento > 0) await esperarUnPoco(intento - 1);

          const filas = (await pedir(`${TABLA}?${suya}&select=datos,version&limit=1`)) as
            | Array<{ datos: unknown; version: number }>
            | null;
          const fila = filas?.[0];
          const recibido = fila && valido(fila.datos) ? fila.datos : undefined;
          const antes = JSON.stringify(recibido);
          const nuevo = como(recibido);

          // **Lo mismo que recibió no se escribe.** Con una fila que no valida,
          // `como` recibe `undefined`; si contesta `undefined` —«no toco
          // nada»— eso era un DELETE de una fila que existía. Y si no cambió
          // nada, tampoco hace falta subirle la versión.
          if (sinCambios(antes, nuevo)) return nuevo;

          // No estaba. Se inserta **sin** permitir que pise: si otro la creó
          // mientras tanto, la base contesta 409 y se vuelve a leer.
          if (!fila) {
            if (nuevo === undefined) return undefined;
            try {
              await pedir(TABLA, {
                method: "POST",
                body: JSON.stringify({ coleccion: nombre, id, datos: nuevo }),
              });
              return nuevo;
            } catch (e) {
              if (!esChoque(e)) throw e;
              continue;
            }
          }

          const condicion = `${suya}&version=eq.${fila.version}`;
          // `return=representation` es lo que permite saber si se escribió: sin
          // él la respuesta viene vacía tanto cuando cambió una fila como
          // cuando no cambió ninguna, que son justamente los dos casos que hay
          // que distinguir.
          const tocadas = (await pedir(`${TABLA}?${condicion}`, {
            method: nuevo === undefined ? "DELETE" : "PATCH",
            prefer: "return=representation",
            ...(nuevo === undefined ? {} : { body: JSON.stringify({ datos: nuevo }) }),
          })) as unknown[] | null;

          if (tocadas && tocadas.length > 0) return nuevo;
        }

        throw new Error(
          `No se pudo guardar «${id}» en «${nombre}»: alguien más lo estuvo ` +
            `cambiando todo el tiempo. No se pisó nada.`
        );
      },
    };
  },

  documento<T>(
    nombre: string,
    valido: (valor: unknown) => valor is T,
    porOmision: T
  ): Documento<T> {
    // Un documento suelto es una colección con una sola fila. Así no hay dos
    // formas de guardar, que es de donde salen las diferencias tontas.
    const uno = enSupabase.coleccion<T>(nombre, valido);
    return {
      async leer() {
        return (await uno.uno("unico")) ?? porOmision;
      },
      async escribir(valor) {
        await uno.guardar("unico", valor);
      },
      async cambiar(como) {
        return (await uno.cambiar("unico", (actual) => como(actual ?? porOmision)))!;
      },
    };
  },
};
