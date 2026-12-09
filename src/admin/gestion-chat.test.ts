// El chat de gestión no vuelve a dibujar la pantalla entera.
//
// **Cada mensaje y cada apertura revalidaban `/gestion` entero.** La respuesta
// esperaba a que se rehicieran las pantallas de atrás con Drive, y si Drive
// fallaba el chat se desmontaba con lo escrito adentro. Los números de la
// barra los pone al día el chat al cerrarse, con `router.refresh()`.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

/** El cuerpo de una función exportada, hasta la siguiente. */
function cuerpoDe(texto: string, nombre: string): string {
  const desde = texto.indexOf(`export async function ${nombre}(`);
  expect(desde, `No encontré ${nombre}.`).toBeGreaterThan(-1);
  const hasta = texto.indexOf("\nexport ", desde + 1);
  return texto.slice(desde, hasta === -1 ? undefined : hasta);
}

describe("el chat de gestión", () => {
  const acciones = leer("../app/(admin)/gestion/acciones.ts");

  it("mandar un mensaje no revalida gestión", () => {
    expect(cuerpoDe(acciones, "escribirComoAgencia")).not.toContain("revalidatePath(");
  });

  it("marcarlo leído tampoco", () => {
    expect(cuerpoDe(acciones, "marcarChatLeido")).not.toContain("revalidatePath(");
  });

  it("al cerrar se marca leído y se piden los números", () => {
    const chat = leer("./ChatDeCliente.tsx");
    const cerrar = chat.slice(chat.indexOf("function cerrar()"));
    const cuerpo = cerrar.slice(0, cerrar.indexOf("\n  }\n"));
    expect(cuerpo).toContain("marcarChatLeido(clienteId)");
    expect(cuerpo).toContain("router.refresh()");
  });

  it("ninguna promesa del chat queda sin `catch`", () => {
    const chat = leer("./ChatDeCliente.tsx");
    // Las dos que se encadenan con `.then`/`.finally` tienen su `.catch`.
    for (const m of chat.matchAll(/marcarChatLeido\(clienteId\)([\s\S]*?);/g)) {
      expect(m[1]).toContain(".catch(");
    }
    const anterior = chat.slice(chat.indexOf("async function verLoAnterior"));
    expect(anterior.slice(0, anterior.indexOf("\n  }\n"))).toContain("catch");
  });
});

describe("el sondeo del chat de gestión", () => {
  const chat = leer("./ChatDeCliente.tsx");
  const efecto = chat.slice(chat.indexOf("async function traer()"), chat.indexOf("async function verLoAnterior"));

  // Una pestaña de gestión abierta en el fondo todo el día eran diez preguntas
  // por minuto que nadie miraba. El portal ya lo hacía (`sondear`).
  it("no pregunta con la pestaña escondida, y pregunta al volver", () => {
    expect(efecto).toContain('document.visibilityState === "hidden"');
    expect(efecto).toContain('addEventListener("visibilitychange"');
    expect(efecto).toContain('removeEventListener("visibilitychange"');
  });

  // Con «ver lo anterior» abierto se bajaban años de charla cada seis
  // segundos; lo viejo ya traído se queda porque `juntarMensajes` une por id.
  it("el reloj pide solo el hilo vivo, aunque se haya visto lo anterior", () => {
    expect(efecto).toContain("leerChat(clienteId, false)");
    expect(efecto).not.toContain("leerChat(clienteId, entera)");
  });
});
