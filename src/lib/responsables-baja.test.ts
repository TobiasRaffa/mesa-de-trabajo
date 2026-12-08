// Lo que llevaba alguien que se va del equipo no queda apuntando a nadie.
//
// Quitar a una persona dejaba sus asignaciones intactas: el árbol decía «sin
// asignar» y los avisos de esas carpetas no le llegaban a nadie, porque la
// herencia se cortaba en alguien que ya no existía.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/almacen", async () => (await import("@/lib/almacen/enMemoria")).memoriaDePruebas);

const { memoriaDePruebas } = await import("@/lib/almacen/enMemoria");
const { ponerResponsable, responsablesDe, soltarResponsabilidadesDe } = await import(
  "@/lib/responsables"
);

beforeEach(() => memoriaDePruebas.vaciar());

describe("soltar las responsabilidades de alguien", () => {
  it("lo que tenía puesto vuelve a heredar; lo de los demás queda", async () => {
    await ponerResponsable("cliente", "ana");
    await ponerResponsable("carpeta-1", "beto");
    await ponerResponsable("pieza-1", "beto");
    await ponerResponsable("carpeta-2", null);

    expect((await soltarResponsabilidadesDe("beto")).sort()).toEqual(["carpeta-1", "pieza-1"]);

    const quedo = await responsablesDe(["cliente", "carpeta-1", "pieza-1", "carpeta-2"]);
    expect(quedo).toEqual({ cliente: "ana", "carpeta-2": null });
  });

  it("guardar un valor inválido es un error, no un «listo» silencioso", async () => {
    await expect(ponerResponsable("carpeta-1", "" as string)).rejects.toThrow();
  });
});
