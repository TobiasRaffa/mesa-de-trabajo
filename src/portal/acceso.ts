"use server";

// Abrir la puerta del portal.
//
// Es el único lugar donde se compara un tag. Tres cuidados que valen la pena:
//
//   - **El tag no se devuelve nunca**, ni en un error. Un mensaje que dijera
//     «te falta una letra» sería un ayudante para adivinar.
//   - **Se frena al octavo intento** por link. El link ya es lo caro de
//     adivinar; el freno cubre el caso de alguien que consiguió el link y
//     prueba tags a mano.
//   - **La galleta no lleva el tag adentro.** Dice «este navegador acertó el de
//     este link», firmado por el servidor. Leerla no sirve para entrar a otro
//     lado y fabricarla necesita la llave.

import { cookies } from "next/headers";
import {
  DURACION_DE_GALLETA,
  intentarConFreno,
  nombreDeGalleta,
  normalizarTag,
  olvidarIntentos,
  puertaDe,
  valorDeGalleta,
} from "@/lib/acceso";
import { conexionFrenada } from "@/lib/frenos";
import { tagValido } from "@/dominio/claves";

export type ResultadoDeEntrada = { ok: true } | { ok: false; motivo: string };

export async function entrarConTag(
  _previo: unknown,
  formulario: FormData
): Promise<ResultadoDeEntrada> {
  const token = String(formulario.get("token") ?? "");
  const escrito = String(formulario.get("tag") ?? "").slice(0, 200);

  // **Un token que ni siquiera tiene forma de token no se cuenta.** Cada valor
  // nuevo abriría una cuenta en la base: con un script inventando tokens, la
  // colección crecía sin fin. Un link de verdad siempre tiene esta forma.
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) {
    return { ok: false, motivo: "Esa clave no es. Fijate con el equipo." };
  }

  // **Se cuenta el intento y se frena en un solo paso.** Antes eran dos
  // —preguntar si estaba frenado y, más abajo, anotar el error—, y entre los
  // dos una ráfaga de pedidos a la vez pasaba entera. Contar acá también suma
  // el intento que acierta; por eso se borra la cuenta al final con
  // `olvidarIntentos`.
  // **El mismo tope por conexión que la puerta de la agencia.** El de cada
  // link se esquiva probando muchos links; este no, y es lo que convierte
  // adivinar la clave de un cliente en algo que no termina nunca.
  if (await conexionFrenada()) {
    return {
      ok: false,
      motivo: "Probaste muchas veces. Esperá unos minutos y volvé a intentar.",
    };
  }

  if (await intentarConFreno(token)) {
    return {
      ok: false,
      motivo: "Probaste muchas veces. Esperá unos minutos y volvé a intentar.",
    };
  }

  const puerta = await puertaDe(token);
  // Un link que no vale y un tag equivocado dan el mismo mensaje: distinguirlos
  // le diría a quien prueba si el link al menos existe.
  const tagDelCliente = puerta ? normalizarTag(puerta.cliente.tag) : "";

  // Una clave que no cumple la regla no abre, aunque esté guardada de antes.
  if (
    !puerta ||
    !tagValido(puerta.cliente.tag) ||
    normalizarTag(escrito) !== tagDelCliente
  ) {
    // Ya quedó contado arriba: no se suma de nuevo.
    return { ok: false, motivo: "Esa clave no es. Fijate con el equipo." };
  }

  await olvidarIntentos(token);

  const galletas = await cookies();
  // Se firma con el `tagDesde` de ahora: si mañana le cambian el tag al
  // cliente, esta galleta deja de dar la firma (ver `valorDeGalleta`).
  const valor = await valorDeGalleta(token, puerta.cliente.tagDesde);
  galletas.set(await nombreDeGalleta(token), valor, {
    // El navegador no puede leerla desde JavaScript: si alguna vez entra un
    // script ajeno en la página, no se la puede llevar.
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DURACION_DE_GALLETA,
    // En producción solo viaja por https. En la máquina no, porque ahí es http.
    secure: process.env.NODE_ENV === "production",
  });

  return { ok: true };
}
