// «Desde cuándo existe algo de esta pieza» sale de la fecha de creación.
//
// Con la de modificación, volver a guardar la V1 la hacía más nueva que lo
// anotado, y `estadosDe` concluía que lo anotado era de otro archivo.

import { describe, expect, it } from "vitest";
import { agruparVersiones, conSusArchivos } from "@/lib/versiones";

describe("masVieja", () => {
  it("usa la creación aunque el archivo se haya tocado después", () => {
    const archivos = [
      {
        id: "v1",
        name: "stickers.pdf",
        createdTime: "2026-01-10T10:00:00.000Z",
        // Se volvió a guardar mucho después de entregarse.
        modifiedTime: "2026-11-01T10:00:00.000Z",
      },
      {
        id: "v2",
        name: "V2 stickers.pdf",
        createdTime: "2026-02-01T10:00:00.000Z",
        modifiedTime: "2026-02-01T10:00:00.000Z",
      },
    ];

    const [pieza] = conSusArchivos("carpeta", agruparVersiones(archivos));

    expect(pieza.masVieja).toBe("2026-01-10T10:00:00.000Z");
  });

  it("sin la creación, se arregla con la modificación", () => {
    const archivos = [{ id: "v1", name: "logo.png", modifiedTime: "2026-03-05T10:00:00.000Z" }];

    const [pieza] = conSusArchivos("carpeta", agruparVersiones(archivos));

    expect(pieza.masVieja).toBe("2026-03-05T10:00:00.000Z");
  });
});
