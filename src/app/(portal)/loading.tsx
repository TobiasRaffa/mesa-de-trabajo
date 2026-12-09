// Lo que ve el cliente mientras su carpeta se trae de Drive.
//
// Armar el portal es leer Drive carpeta por carpeta, y eso tarda segundos. Sin
// esto, quien abría el link miraba una página en blanco sin saber si había
// abierto algo: es la primera pantalla de alguien de afuera de la agencia, y
// tiene que decir de quién es antes que nada.

import { Marca } from "@/ui/Marca";

export default function Cargando() {
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12"
      aria-busy="true"
    >
      <Marca />
      <p role="status" className="mt-8 text-normal text-apagado">
        Abriendo la carpeta…
      </p>
    </main>
  );
}
