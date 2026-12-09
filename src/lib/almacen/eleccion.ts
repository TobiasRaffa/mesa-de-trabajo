// Qué almacén corresponde, y cuándo negarse a arrancar.
//
// Separado de `index.ts` para poder probarlo: `index.ts` decide al cargarse, y
// una prueba que lo importe ya no puede cambiar el entorno.
//
// **Las reglas, en orden:**
//
//   1. **En Netlify, Supabase siempre.** El disco es de solo lectura y se borra
//      en cada despliegue: ni con `ALMACEN=archivos` tiene sentido.
//   2. **`ALMACEN` manda si está puesta.** `supabase` exige las dos variables;
//      `archivos` usa `datos/` aunque Supabase esté configurado.
//   3. **Sin `ALMACEN`: Supabase si está, archivos si no… salvo en
//      producción.** Ahí los archivos se niegan si nadie lo pidió.
//
// **Por qué la tercera.** El freno de antes miraba `NETLIFY`, que solo existe
// mientras se compila: en ejecución no actuaba. Y un `next start` que se
// quedó sin las variables de Supabase —un `.env.production.local` que no se
// copió, una variable mal escrita— arrancaba guardando en una carpeta `datos/`
// vacía: la aplicación abría sin clientes y lo que se cargara ahí se perdía
// para la base de verdad. En modo desarrollo sigue como siempre.

import { enNetlify } from "@/lib/entorno";
import { supabaseConfigurado } from "@/lib/almacen/enSupabase";

export type DondeSeGuarda = "Supabase" | "archivos";

const PARA_SABER_MAS = "Está explicado en DESPLIEGUE.md.";

/** Qué almacén usar. Lanza, con el motivo y qué hacer, si no hay uno válido. */
export function elegirAlmacen(): DondeSeGuarda {
  const pedido = process.env.ALMACEN?.trim().toLowerCase() || "";
  const haySupabase = supabaseConfigurado();

  if (pedido && pedido !== "archivos" && pedido !== "supabase") {
    throw new Error(
      `ALMACEN="${pedido}" no es un valor que se entienda: va «supabase», «archivos» o nada. ` +
        PARA_SABER_MAS
    );
  }

  if (enNetlify()) {
    if (pedido === "archivos" || !haySupabase) {
      throw new Error(
        "Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY (o hay ALMACEN=archivos). " +
          "En internet no se puede guardar en archivos: el disco de Netlify es de " +
          "solo lectura y se borra en cada despliegue. Cargá las dos variables en " +
          "Netlify (Site configuration -> Environment variables), sacá ALMACEN si " +
          "está, y volvé a desplegar. " +
          PARA_SABER_MAS
      );
    }
    return "Supabase";
  }

  if (pedido === "supabase") {
    if (!haySupabase) {
      throw new Error(
        "ALMACEN=supabase pide Supabase, y faltan SUPABASE_URL o SUPABASE_SERVICE_KEY. " +
          PARA_SABER_MAS
      );
    }
    return "Supabase";
  }
  if (pedido === "archivos") return "archivos";
  if (haySupabase) return "Supabase";

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "En modo producción no se guarda en archivos sin pedirlo. Faltan " +
        "SUPABASE_URL y SUPABASE_SERVICE_KEY: van en .env.production.local " +
        "(`next start` no lee .env.development.local). Si de verdad se quiere " +
        "seguir con la carpeta datos/ en esta computadora, poné ALMACEN=archivos. " +
        PARA_SABER_MAS
    );
  }
  return "archivos";
}
