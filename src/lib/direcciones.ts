// Las direcciones: con qué dominio sale el link de un cliente, y si un pedido
// llegó por HTTPS.
//
// Las dos preguntas tienen la misma trampa: la respuesta cambia según **dónde
// corre** la aplicación —la PC de la casa por `http://192.168.x.x`, Netlify
// con dos sitios, uno de gestión y otro de portal— y no según si se compiló
// para producción.
//
// Lo usan pantallas del navegador, así que este archivo no importa nada del
// servidor.

/**
 * La dirección pública del portal, si se configuró: `https://portal.ejemplo`.
 *
 * **Por qué existe.** Con el portal en un sitio aparte, la agencia trabaja en
 * el de gestión: un link armado con `location.origin` salía con el dominio de
 * gestión, y el cliente recibía un link a un sitio que no es el suyo. Con
 * `NEXT_PUBLIC_PORTAL_URL` puesta, los links `/t/<token>` salen con ese
 * origen; sin ella, con el de donde se está mirando, como siempre (en la PC
 * hay un solo sitio y no hace falta configurar nada).
 *
 * `NEXT_PUBLIC_` la escribe Next adentro del código **al compilar**: cambiarla
 * pide volver a compilar.
 */
export function origenDelPortal(): string | null {
  const crudo = process.env.NEXT_PUBLIC_PORTAL_URL?.trim();
  if (!crudo) return null;
  try {
    return new URL(crudo).origin;
  } catch {
    // Una dirección mal escrita no puede romper el botón de copiar: se sigue
    // como si no estuviera, que es lo que pasaba antes de que existiera.
    return null;
  }
}

/** El host del portal configurado (`portal.ejemplo`), o `null` si no hay. */
export function hostDelPortal(): string | null {
  const origen = origenDelPortal();
  return origen ? new URL(origen).host.toLowerCase() : null;
}

/**
 * El link entero de un camino del portal (`/t/<token>`).
 *
 * Con el portal configurado sale con su dominio; si no, con `origenActual`
 * (el `location.origin` de quien lo arma). Sin ninguno de los dos —al dibujar
 * en el servidor— queda el camino solo.
 */
export function linkDelPortal(camino: string, origenActual?: string): string {
  const origen = origenDelPortal() ?? origenActual;
  return origen ? new URL(camino, origen).toString() : camino;
}

type Cabeceras = { get(nombre: string): string | null };

/**
 * Si el pedido llegó por HTTPS. Decide si una galleta va con `secure`.
 *
 * **No alcanza con mirar si es producción.** En modo producción en la PC de la
 * casa el teléfono entra por `http://192.168.x.x`, y una galleta `secure` que
 * llega por http el navegador la tira sin avisar: se escribía bien la
 * contraseña y se volvía a la puerta, una y otra vez.
 *
 * Se mira `x-forwarded-proto` —Next la completa siempre, y detrás de un
 * proxy la pone el proxy— y, si no está, el `Origin` del pedido. En Netlify
 * siempre es https, así que allá no cambia nada.
 */
export function pedidoPorHttps(cabeceras: Cabeceras): boolean {
  const proto = cabeceras.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  const origen = cabeceras.get("origin");
  if (origen) {
    try {
      if (new URL(origen).protocol === "https:") return true;
    } catch {
      // Un Origin roto no dice nada: se decide con lo demás.
    }
  }
  return false;
}
