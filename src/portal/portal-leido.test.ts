// Hasta dónde leyó el cliente el chat, con qué reloj.
//
// Se anotaba la hora del teléfono al abrir el chat y se comparaba con la hora
// del servidor de cada mensaje. Con el teléfono adelantado, lo que el equipo
// contestaba después no contaba como sin leer; atrasado, lo ya leído volvía a
// contar.

import { describe, expect, it, vi } from "vitest";

// La pantalla importa las acciones de servidor; acá no se llaman.
vi.mock("@/portal/acciones", () => ({}));

const { anotarLeido, leidoAlAbrir, sondear } = await import("@/portal/useConversacionDelPortal");

const mensaje = (de: "cliente" | "agencia", cuando: string) => ({
  id: cuando,
  de,
  quien: de,
  texto: "hola",
  cuando,
});

describe("la marca de leído sale de los mensajes, no del teléfono", () => {
  it("es la hora del servidor del último mensaje en pantalla", () => {
    const mensajes = [
      mensaje("agencia", "2026-09-18T13:00:00.000Z"),
      mensaje("cliente", "2026-09-18T13:05:00.000Z"),
    ];
    expect(leidoAlAbrir(mensajes, "")).toBe("2026-09-18T13:05:00.000Z");
  });

  it("una respuesta posterior del equipo cuenta como sin leer, con cualquier reloj", () => {
    // El teléfono va una hora adelantado: con su hora, la respuesta de las
    // 13:30 quedaba «leída» antes de llegar.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-18T14:00:00.000Z"));
    try {
      const marca = leidoAlAbrir([mensaje("agencia", "2026-09-18T13:00:00.000Z")], "");
      expect("2026-09-18T13:30:00.000Z" > marca).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sin mensajes nuevos, no retrocede", () => {
    expect(leidoAlAbrir([], "2026-09-18T13:00:00.000Z")).toBe("2026-09-18T13:00:00.000Z");
  });
});

describe("con el chat cerrado también se pregunta", () => {
  // Se preguntaba una sola vez, al abrir la pantalla: el equipo contestaba y
  // el número del botón no subía nunca.
  it("cada tanto, y no con la pestaña escondida", () => {
    vi.useFakeTimers();
    try {
      let escondida = false;
      const traer = vi.fn();
      const parar = sondear(traer, 45_000, () => escondida);

      vi.advanceTimersByTime(45_000);
      expect(traer).toHaveBeenCalledTimes(1);

      escondida = true;
      vi.advanceTimersByTime(90_000);
      expect(traer, "Con la pestaña de atrás no se pregunta").toHaveBeenCalledTimes(1);

      escondida = false;
      vi.advanceTimersByTime(45_000);
      expect(traer).toHaveBeenCalledTimes(2);

      parar();
      vi.advanceTimersByTime(450_000);
      expect(traer).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("lo leído con el chat abierto queda leído", () => {
  // Lo que llegaba mientras el chat estaba abierto volvía a contar como sin
  // leer al cerrarlo: la marca se ponía una sola vez, al abrir.
  it("la marca sube con lo que llega y queda en el navegador", () => {
    const guardado = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
    });
    try {
      const alAbrir = anotarLeido("cli", [mensaje("agencia", "2026-09-18T13:00:00.000Z")], "");
      expect(alAbrir).toBe("2026-09-18T13:00:00.000Z");

      // Llega una respuesta con el chat abierto.
      const despues = anotarLeido("cli", [mensaje("agencia", "2026-09-18T13:30:00.000Z")], "");
      expect(despues).toBe("2026-09-18T13:30:00.000Z");
      expect([...guardado.values()]).toEqual(["2026-09-18T13:30:00.000Z"]);

      // Una lectura más corta —el hilo vivo sin lo de antes— no la baja.
      expect(anotarLeido("cli", [], "")).toBe("2026-09-18T13:30:00.000Z");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
