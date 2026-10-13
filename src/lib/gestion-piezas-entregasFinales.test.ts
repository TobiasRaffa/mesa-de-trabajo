import { beforeEach, describe, expect, it, vi } from "vitest";

// Drive se reemplaza por un doble: se prueba qué decide la vuelta desde
// «Entregas finales», no la conexión con Google.
vi.mock("@/lib/google", () => ({
  subcarpetasDe: vi.fn(),
  metadatosArchivo: vi.fn(),
  moverArchivo: vi.fn(async () => ({})),
  olvidarDrive: vi.fn(),
}));

import { metadatosArchivo, moverArchivo, subcarpetasDe } from "@/lib/google";
import { archivoAprobado, devolverDesdeFinales, moverAFinales } from "@/lib/entregasFinales";

const carpetas = vi.mocked(subcarpetasDe);
const metadatos = vi.mocked(metadatosArchivo);
const mover = vi.mocked(moverArchivo);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("devolver desde «Entregas finales»", () => {
  it("si el archivo ya está en su carpeta, está devuelto aunque no haya «Entregas finales»", async () => {
    // **Preguntaba por la carpeta de finales antes de mirar dónde estaba el
    // archivo.** Si alguien lo devolvió a mano y después borró o renombró
    // «Entregas finales», contestaba que no se pudo: la pieza reabierta quedaba
    // `mudada` y el portal la escondía, con el plazo corriendo igual.
    carpetas.mockResolvedValue([{ id: "t1", name: "Trabajo" }] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["t1"] });

    expect(await devolverDesdeFinales("cli", "F", "t1")).toEqual({ movida: true });
    expect(mover).not.toHaveBeenCalled();
  });

  it("sin «Entregas finales» y con el archivo en otro lado, sigue diciendo que no", async () => {
    carpetas.mockResolvedValue([{ id: "t1", name: "Trabajo" }] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["otra"] });

    const r = await devolverDesdeFinales("cli", "F", "t1");
    expect(r.movida).toBe(false);
    // Reintentar no lo arregla: quien reabre tiene que poder seguir.
    expect(r).toMatchObject({ permanente: true });
    expect(mover).not.toHaveBeenCalled();
  });

  it("si Drive tira un error, no es permanente: se puede reintentar", async () => {
    metadatos.mockRejectedValue(new Error("Drive no contestó."));

    const r = await devolverDesdeFinales("cli", "F", "t1");
    expect(r).toMatchObject({ movida: false, permanente: false });
  });

  it("desde «Entregas finales» lo mueve a su carpeta", async () => {
    carpetas.mockResolvedValue([
      { id: "t1", name: "Trabajo" },
      { id: "fin", name: "Entregas finales" },
    ] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["fin"] });

    expect(await devolverDesdeFinales("cli", "F", "t1")).toEqual({ movida: true });
    expect(mover).toHaveBeenCalledWith("F", "fin", "t1");
  });
});

describe("pasar a «Entregas finales»", () => {
  it("mueve el archivo de su carpeta a finales", async () => {
    carpetas.mockResolvedValue([
      { id: "t1", name: "Trabajo" },
      { id: "fin", name: "Entregas finales" },
    ] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["t1"] });

    expect(await moverAFinales("cli", "F", "t1")).toEqual({ movida: true });
    expect(mover).toHaveBeenCalledWith("F", "t1", "fin");
  });

  it("sin la carpeta «Entregas finales» no mueve nada y dice por qué", async () => {
    carpetas.mockResolvedValue([{ id: "t1", name: "Trabajo" }] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["t1"] });

    const r = await moverAFinales("cli", "F", "t1");
    expect(r.movida).toBe(false);
    expect(mover).not.toHaveBeenCalled();
  });

  it("si ya está en finales, no lo vuelve a mover", async () => {
    carpetas.mockResolvedValue([{ id: "fin", name: "Entregas finales" }] as never);
    metadatos.mockResolvedValue({ id: "F", name: "stickers.jpg", mimeType: "image/jpeg", parents: ["fin"] });

    expect(await moverAFinales("cli", "F", "t1")).toEqual({ movida: true });
    expect(mover).not.toHaveBeenCalled();
  });
});

describe("cuál archivo es el aprobado", () => {
  const versiones = [
    { numero: 1, id: "A" },
    { numero: 2, id: "B" },
    { numero: 2, id: "B-de-nuevo" },
    { numero: 3, id: "C" },
  ];

  it("gana el archivo entregado, aunque otro diga ser la misma vuelta", () => {
    expect(
      archivoAprobado({ archivoEntregado: "B-de-nuevo", versionEntregada: 2 }, versiones, "C")
    ).toBe("B-de-nuevo");
  });

  it("si el entregado ya no está, busca por número", () => {
    expect(archivoAprobado({ archivoEntregado: "Z", versionEntregada: 1 }, versiones, "C")).toBe("A");
    expect(archivoAprobado({ versionEntregada: 2 }, versiones, "C")).toBe("B");
  });

  it("con un número que no está, no inventa: no hay aprobado", () => {
    expect(archivoAprobado({ versionEntregada: 7 }, versiones, "C")).toBeUndefined();
  });

  it("una pieza vieja, sin vuelta entregada, manda la última", () => {
    expect(archivoAprobado({}, versiones, "C")).toBe("C");
  });
});
