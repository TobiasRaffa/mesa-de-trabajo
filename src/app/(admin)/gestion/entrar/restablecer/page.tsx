// Elegir una contraseña nueva desde el link del correo.
//
// Es pública a propósito, igual que la entrada: quien llega acá todavía no tiene
// sesión. Lo que la protege es el token del link, que vence y sirve una sola vez
// (ver `lib/restablecer.ts`).
//
// **El link se mira al abrir, sin gastarlo.** Con uno vencido o ya usado se
// mostraba el formulario entero y recién al enviar se decía que no servía.
// Mirarlo no cuenta como intento: no prueba ninguna contraseña.

import { Restablecer } from "@/admin/Entrar";
import { personaDelLink } from "@/lib/restablecer";

export const dynamic = "force-dynamic";

/** La forma de los nuestros: 32 bytes en base64url. Lo demás ni se busca. */
const FORMA_DEL_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export default async function PaginaDeRestablecer({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const token = t ?? "";
  const sirve = FORMA_DEL_TOKEN.test(token) && (await personaDelLink(token)) !== null;
  return <Restablecer token={token} vencido={token !== "" && !sirve} />;
}
