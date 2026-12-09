# Subir la aplicación a internet

Esto es lo que hay que hacer, en orden, cuando decidamos que está lista.
Todavía no lo hicimos.

Está escrito para hacerse una vez y de corrido. Si algo no coincide con lo que
ves en pantalla, parás y preguntás: es preferible eso a seguir y descubrir a
mitad de camino que faltaba un paso.

---

## La puerta de gestión: ya está

**Hecho.** `/gestion` y el diagnóstico piden sesión, cada persona entra con su
correo y su contraseña, y **cada una ve solo la parte que le toca**. Lo que hace
queda firmado con su nombre en vez de «El equipo».

Lo que hay que saber para arrancar:

> **Si hay datos en esta computadora para migrar, esto no se hace**: el
> equipo, con sus contraseñas, viaja con la migración (paso 2), y correr este
> SQL o abrir la aplicación antes de migrar complica la migración. Esto es
> para arrancar con una base vacía.

1. **No hay clave maestra para entrar.** La primera persona de Administración
   se carga directo en la base, con su correo y un **código de alta**. En
   Supabase → SQL Editor (cambiá el correo, en minúsculas; el código **no lo
   elegís vos**: lo genera la consulta):

   ```sql
   insert into documentos (coleccion, id, datos)
   select 'equipo', 'admin-1', jsonb_build_object(
     'id', 'admin-1',
     'nombre', 'Administración',
     'correo', 'TU_CORREO',
     'avisaDeTodo', true,
     'rol', 'admin',
     'sueltas', '[]'::jsonb,
     'clientes', 'todos',
     'codigoDeAlta',
       (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                                 get_byte(uuid_send(gen_random_uuid()), 0) % 32 + 1, 1), '')
        from generate_series(1, 8))
   )
   on conflict (coleccion, id) do update set datos = excluded.datos
   returning datos->>'codigoDeAlta' as codigo_de_alta;
   ```

   **Usá el código que devuelve la consulta, enseguida; no copies ningún
   ejemplo.** Un código escrito en este archivo lo puede leer cualquiera que
   vea el repositorio, y es la cuenta de Administración hasta que elija su
   contraseña. Son las mismas ocho letras y números que reparte la aplicación
   (sin O ni 0, sin I ni 1), sacados al azar de `gen_random_uuid()`, que viene
   con Postgres y no depende de ninguna extensión. El `id` de la fila y el de
   adentro de `datos` tienen que ser el mismo.
2. Esa persona abre `/gestion/entrar`, toca **«Es mi primera vez»**, escribe su
   correo, el código y la contraseña que elige. Desde ahí entra con correo y
   contraseña, y el código deja de servir.
3. Adentro, en **Admin → El equipo**, se da de alta al resto con **un correo y
   un rol, y nada más**. Al darla de alta aparece en su fila su código de alta:
   se lo pasás por donde le hablás siempre, y nunca por el mismo canal que el
   link. Sin el código no entra: saber el correo de alguien no alcanza.

### Los roles

Tres, y se cambian en **Admin → El equipo → Editar**:

| Rol             | Qué ve                                                     |
| --------------- | ---------------------------------------------------------- |
| Administración  | Todo, incluido Admin. Es la única que reparte accesos.      |
| Diseño          | Tablero, Clientes, Conversaciones, Notificaciones.          |
| Facturación     | Facturas.                                                  |

Además del rol, a una persona se le pueden dar **secciones sueltas** —«esta
diseñadora también mira las facturas»— sin inventarle un rol nuevo. Suman y
nunca restan: para quitarle algo a alguien se le cambia el rol.

### A qué clientes llega cada uno

El rol dice a qué **partes** entra; esto, a **cuáles clientes**. Se elige en la
misma pantalla: «Todos» o «Solo estos», con la lista al lado.

«Todos» quiere decir los que haya, **incluidos los que se den de alta más
adelante**. Una lista con todos los de hoy dejaría afuera a los nuevos sin que
nadie se entere de por qué.

Acotar a alguien le recorta todo a la vez: el árbol de clientes, el tablero,
las conversaciones, las notificaciones, las facturas, los archivos y las
miniaturas. Escribir a mano la dirección de un cliente que no lleva contesta
«no existe» —lo mismo que si de verdad no existiera: distinguirlos contaría
qué clientes tiene la agencia—, y los avisos de esos clientes no le llegan ni
le inflan el contador.

El rol es un molde vivo, no una copia: cambiar qué ve «Diseño» cambia lo que
ven todas las diseñadoras en el acto, sin repasarlas una por una. Y la
aplicación **no deja quedarse sin nadie en Administración**: si sos la única y
te lo sacás, avisa y no lo hace.

### «Olvidé mi contraseña»

Quien ya tiene contraseña y no se la acuerda toca «Olvidé mi contraseña» y le
llega **un link por correo** (desde la cuenta de Gmail de `GMAIL_USUARIO`). El
link no abre la aplicación: sirve para elegir una contraseña nueva, **vence en
30 minutos y se usa una sola vez**. Como mucho sale uno cada dos minutos, tres
por persona por día y veinte en total por hora.

El pedido además queda anotado en Admin, por si el correo no llega. Desde ahí
se le puede **reiniciar**: se le saca la contraseña, se le genera un código de
alta nuevo, y los links que tuviera pendientes dejan de servir. Elegir la
contraseña por el link da el pedido por atendido solo.

Quien todavía no eligió contraseña no recibe link: entra con su código.

### Las sesiones

Duran **siete días** desde que se entra, y el vencimiento va firmado adentro
de la galleta. Se cierran antes si a la persona se le reinicia la contraseña,
si elige una nueva, si se la saca del equipo, si toca **«Salir»** (cierra sus
sesiones en todos lados), o si cambia `CLAVE_DE_ADMIN`, que es la llave que
firma todas las sesiones.

Para ver o cambiar la clave con la que entra un cliente, la aplicación vuelve a
pedir **tu** contraseña. Y cambiarle la clave a un cliente echa a quien había
entrado con la anterior.

### Si nadie de Administración puede entrar

Puede pasar: la única administradora se olvidó la contraseña y el correo no le
llega. **No borres todas las contraseñas**: sin clave maestra, eso deja a todo
el equipo afuera. Lo que se hace es darle a ella un código de alta nuevo y
sacarle la contraseña. En Supabase → SQL Editor (cambiá el correo, en los dos
lugares; el código lo genera la consulta):

```sql
delete from documentos
where coleccion = 'claves'
  and id = (select id from documentos
            where coleccion = 'equipo' and datos->>'correo' = 'CORREO_DE_LA_ADMIN');

update documentos
set datos = jsonb_set(datos, '{codigoDeAlta}', to_jsonb(
  (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                            get_byte(uuid_send(gen_random_uuid()), 0) % 32 + 1, 1), '')
   from generate_series(1, 8))))
where coleccion = 'equipo' and datos->>'correo' = 'CORREO_DE_LA_ADMIN'
returning datos->>'codigoDeAlta' as codigo_de_alta;
```

**Usá el código que devuelve la consulta, enseguida; no copies ningún
ejemplo.** El `update` va último a propósito: el SQL Editor muestra lo que
devuelve la última consulta, y eso es el código. Si no devuelve ninguna fila,
el correo no coincide con nadie del equipo. Después entra con «Es mi primera
vez», su correo y ese código.

**Lo que esto cerró**, y era peor de lo que parecía: mientras la puerta estuvo
sacada, una sola visita a `/gestion` dejaba una galleta de treinta días que las
rutas de archivos aceptaban como «soy del equipo». Con eso se bajaba cualquier
archivo de cualquier cliente, incluidos los escondidos a propósito. No era «se
ven las pantallas»: era repartir una credencial.

---

## Lo primero, porque no es opcional

**En internet la aplicación no puede guardar en archivos.** Hoy, en esta
computadora, todo lo que la agencia carga —clientes, estados de cada pieza, el
calendario, los chats— vive en la carpeta `datos/`. En Netlify eso no
funciona: el disco es de solo lectura y se borra entero en cada despliegue.

No es un detalle a mejorar después. Sin base de datos, la aplicación abriría
igual, se vería bien, y **cada cosa que se cargara se perdería sin un solo
mensaje de error**. Por eso la aplicación se niega a arrancar en Netlify si no
encuentra Supabase configurado: al compilar y también en ejecución (antes
miraba `NETLIFY`, que solo existe al compilar; ahora también `SITE_ID`, que
Netlify pone en ejecución). Y **en modo producción en cualquier lado** —la PC
incluida— los archivos hay que pedirlos con `ALMACEN=archivos`: sin Supabase y
sin eso, no arranca, con un mensaje que dice qué falta.

Entonces: **Supabase primero, Netlify después.**

---

## 1. Supabase

1. Crear un proyecto en [supabase.com](https://supabase.com). Elegir la región
   más cercana —Brasil (São Paulo) para Buenos Aires—.
2. Guardar la contraseña de la base que pide al crearlo. No la vamos a usar
   acá, pero perderla es un lío.
3. Abrir **SQL Editor** y pegar, **en orden y de a uno**, los archivos de
   `supabase/migraciones/`. Hoy son tres:

   - `001_documentos.sql` — crea la única tabla, `documentos`.
   - `002_version.sql` — le agrega el número de versión de cada documento, que
     es lo que impide que dos personas escribiendo a la vez se pisen. Sin esto
     la aplicación arranca igual, y el día que el cliente y la agencia escriban
     en el mismo instante se pierde un mensaje. **Es también la que deja escrito
     el disparador**, así que no alcanza con la 001.
   - `003_guardar_varios.sql` — la función que guarda varios documentos en una
     sola transacción. Sin ella, guardar el calendario de doce piezas o cambiar
     un plazo con todo lo que hereda debajo **falla**: la aplicación la llama
     por su nombre.

   Las tres van **en orden**. Y si alguna vez hay que volver a pegar una vieja,
   pegá también las que vienen después: la 001 está escrita para poder
   repegarse, y hasta hace poco eso apagaba en silencio el cerrojo de la 002.
4. Ir a **Project Settings → API** y copiar dos cosas:
   - **Project URL** → va en `SUPABASE_URL`
   - **`service_role` key** → va en `SUPABASE_SERVICE_KEY`

Sobre esa segunda llave: es la que puede todo. Nunca sale del servidor —el
navegador del cliente jamás habla con la base—, y por eso la tabla tiene el
acceso cerrado para todo lo demás. Si la llave pública se filtrara, que para
eso está pensada, no alcanzaría para leer una sola fila. No la pegues en un
chat, ni en un correo, ni en el código.

---

## 2. Pasar lo que ya está cargado

Si para entonces hay datos cargados en esta computadora —clientes, tags,
calendarios, chats, el equipo con sus contraseñas— hay que subirlos: la base
arranca vacía. Lo hace `supabase/migrar.mjs`. Se hace **una vez, de corrido y
en este orden**; si algo no coincide con lo que dice acá, se para.

### 2.1. Congelar y copiar `datos/`

1. **Apagar la aplicación** (cerrar la ventana de `Encender.bat`). Lo que se
   cargue después de copiar no viaja.
2. **Copiar la carpeta `datos/` entera** a otro lado (un pendrive, otra
   carpeta con la fecha en el nombre). Es el único lugar donde está todo.

### 2.2. Preparar Supabase, y que nada lo toque antes de migrar

1. Pegar `001`, `002` y `003` como dice el paso 1.
2. **No abrir la aplicación de producción todavía**: ni `/gestion`, ni
   `/diagnostico`, ni correr el SQL de «la primera administradora» del
   principio de este documento. Abrir cualquier pantalla con la base vacía
   **descubre los clientes en Drive y les genera tokens nuevos**: después la
   migración encuentra esos clientes como «choques», deja los de Supabase, y
   **los links que los clientes ya tienen dejan de andar**. El equipo, con sus
   contraseñas, viene de `datos/`: no hace falta el SQL.

### 2.3. `.env.migracion`, con las llaves de producción

En la carpeta del proyecto, un archivo nuevo llamado `.env.migracion` con dos
líneas, las del proyecto de **producción** (Project Settings → API):

```
SUPABASE_URL=<Project URL del proyecto de producción>
SUPABASE_SERVICE_KEY=<service_role key del proyecto de producción>
```

**No uses `.env.local`**: apunta al Supabase de desarrollo. El script se niega
a correr si las llaves no vienen de `.env.migracion`, y también si apuntan al
mismo Supabase que `.env.local`. El archivo no se sube al repositorio
(`.gitignore` lo tapa).

### 2.4. El plan, sin escribir nada

Desde la carpeta del proyecto, en PowerShell o en cmd (es igual):

```
node --env-file=.env.migracion supabase/migrar.mjs
```

Primero muestra **a qué base va** —fijate que sea la de producción— y comprueba
que estén la tabla, la columna `version` y la función `guardar_varios`; si falta
algo, dice qué pegar y no sigue. Después, colección por colección: cuántos
documentos son **nuevos**, cuántos ya están **iguales** y cuántos **chocan**
(mismo documento, contenido distinto). Con la base recién preparada, todo
tendría que ser «nuevas».

No se suben, a propósito: `secreto` (la llave de galletas de esta máquina; en
producción firma `SECRETO_DE_SESION`, así que cada cliente vuelve a poner su
clave una vez), `frenos`, `restablecer` y `olvidos` (cosas de paso, que vencen
solas). Las colecciones vacías se saltean.

### 2.5. Escribir

```
node --env-file=.env.migracion supabase/migrar.mjs --escribir
```

- **Solo inserta lo que falta.** Lo que ya está en Supabase no se toca, y si
  algo apareció entre el plan y la escritura, tampoco.
- **Los choques se dejan como están en Supabase**, salvo que se nombre la
  colección: `--pisar=clientes,piezas`. Aun así, si alguien lo cambió desde el
  plan, no se pisa.
- **Antes de escribir guarda una copia** de lo que había en Supabase, y mientras
  escribe, un **manifiesto** de lo que hizo. Los dos quedan en `migracion/`
  (no se sube al repositorio: es la base entera).
- **Conserva el orden de alta** de cada colección.
- Al terminar vuelve a leer todo y compara documento por documento lo que
  escribió.

Si salió algo mal, **se vuelve atrás con el manifiesto**, y solo lo que hizo la
migración —lo que alguien tocó después se deja—:

```
node --env-file=.env.migracion supabase/migrar.mjs --deshacer migracion/manifiesto-<fecha>.json
node --env-file=.env.migracion supabase/migrar.mjs --deshacer migracion/manifiesto-<fecha>.json --escribir
```

### 2.6. Verificar

```
node --env-file=.env.migracion supabase/migrar.mjs --verificar
```

Compara cada documento de `datos/` con el de Supabase y dice, por colección,
cuántos están iguales, cuántos faltan y cuántos son distintos. Tiene que decir
«Todo lo de datos/ está en Supabase, igual».

Después, con la aplicación de producción ya configurada (paso 3, o «Modo
producción en la PC» más abajo):

1. Abrir **un link viejo de un cliente**, `/t/<token>`, de los que ya se
   mandaron. Tiene que pedir la clave y, con la clave, mostrar sus carpetas.
   Si dice «Este link no está disponible», el token no viajó: parar y mirar.
2. Entrar a gestión con un usuario de siempre, y mirar que estén los clientes,
   que el tablero muestre lo que tiene que mostrar, y que una conversación
   tenga sus mensajes.
3. `/diagnostico` tiene que decir **Supabase** y los dos chequeos de la base en
   verde.

### 2.7. Después de migrar

1. **Renovar los códigos de alta** que estuvieran pendientes (Admin → El
   equipo): viajaron en la copia y anduvieron por esta computadora.
2. **Secretos nuevos para producción**: `CLAVE_DE_ADMIN` y `SECRETO_DE_SESION`
   no pueden ser los de esta máquina (el comando para generarlos está en el
   paso 3).
3. **Renombrar `datos/`** (por ejemplo, `datos-migrado-<fecha>`), para que
   nada vuelva a escribir ahí creyendo que es la base buena. La copia del paso
   2.1 se guarda.
4. Borrar `.env.migracion` cuando no haga falta más, o guardarlo fuera de la
   carpeta del proyecto: es la llave que puede todo. Los respaldos se bajan con
   el mismo archivo (ver «Los respaldos»).

---

## Modo producción en la PC

Hoy la aplicación corre con `Encender.bat` → `npm run dev`. Para usarla en
serio desde esta computadora, contra Supabase, se compila una vez y se arranca
en modo producción:

```
npm run build
npm run start
```

**Qué archivos de entorno lee cada modo** (Next los lee en este orden y gana
el primero que tenga la variable):

| Modo                         | Lee                                                       |
| ---------------------------- | --------------------------------------------------------- |
| `npm run dev`                | `.env.development.local`, `.env.local`, `.env.development`, `.env` |
| `npm run build` / `npm run start` | `.env.production.local`, `.env.local`, `.env.production`, `.env` |

- **En `next start` NO se lee `.env.development.local`**, que es el que hoy
  vacía las variables de Supabase para que el modo desarrollo use `datos/`.
- **`.env.local` se lee en los dos modos**, y apunta al Supabase de
  desarrollo. Por eso las credenciales de producción van en
  **`.env.production.local`** (gana sobre `.env.local`): `SUPABASE_URL`,
  `SUPABASE_SERVICE_KEY`, `CLAVE_DE_ADMIN` y `SECRETO_DE_SESION` (32
  caracteres o más; más corto no arranca).
- **Sin Supabase, en modo producción la aplicación no arranca**: falla al
  compilar o al arrancar con un mensaje que dice qué falta. Si de verdad se
  quiere seguir con `datos/` en modo producción, se pone `ALMACEN=archivos` en
  `.env.production.local`. Es una decisión, no un olvido.
- `NEXT_PUBLIC_PORTAL_URL` **no va** en la PC: hay un solo sitio, y los links
  salen con la dirección desde donde se mira.

**Desde el teléfono**, por `http://192.168.x.x:3000`, se entra igual que en
desarrollo: las galletas llevan `secure` solo cuando el pedido llegó por
https, así que por la red de casa (http) el navegador no las tira.

---

## 3. Netlify

1. Subir el repositorio a GitHub, si todavía no está.
2. En Netlify: **Add new site → Import an existing project**, elegir el
   repositorio. El `netlify.toml` ya dice cómo compilar; no hay que tocar nada
   de eso.
3. **Antes de dejar que compile**, cargar las variables en
   **Site configuration → Environment variables**. La lista completa, con qué
   es cada una, está en `.env.example`. Las que no pueden faltar:

   | Variable               | Qué pasa si falta                                  |
   | ---------------------- | -------------------------------------------------- |
   | `SUPABASE_URL`         | no compila                                         |
   | `SUPABASE_SERVICE_KEY` | no compila                                         |
   | `GOOGLE_SA_EMAIL`      | compila, pero no se ve ninguna carpeta ni archivo   |
   | `GOOGLE_SA_KEY`        | igual                                              |
   | `CLAVE_DE_ADMIN`       | no compila (solo en gestión: en el portal no va)   |
   | `SECRETO_DE_SESION`    | no compila (y con menos de 32 caracteres, tampoco) |
   | `NEXT_PUBLIC_PORTAL_URL` | los links de cliente salen con el dominio de gestión |

   **`NEXT_PUBLIC_PORTAL_URL`** va en **los dos sitios**, con la dirección
   pública del portal y sin barra al final. Con ella, los links que se copian
   en gestión (`/t/<token>`) salen con el dominio del portal, y en cualquier
   otro dominio `/t/…` contesta 404: un cliente nunca termina guardando un link
   del sitio de gestión. Next la escribe adentro del código al compilar, así
   que cambiarla pide volver a desplegar.

   **`ALMACEN`** no va en Netlify: allá se usa Supabase siempre, y con
   `ALMACEN=archivos` no arranca.

   Para el correo de «olvidé mi contraseña» y los avisos: `GMAIL_USUARIO`, la
   cuenta que manda, y `GMAIL_CLAVE_DE_APLICACION`, su contraseña de
   aplicación (no la contraseña de la cuenta). En el sitio de gestión, además,
   `GESTION_URL` con su dirección pública sin barra al final: con eso se arma
   el link del correo. Sin las de Gmail la aplicación funciona igual y los
   avisos quedan en la bandeja de adentro.

   **El sitio del portal** es otro sitio de Netlify desde el mismo repositorio,
   con `SOLO_PORTAL=1` y **sin** `CLAVE_DE_ADMIN` (si la tiene, no compila).
   Cargá cada variable en el sitio que corresponde, no como variable de todo
   el equipo.

   La de errores (`NEXT_PUBLIC_SENTRY_DSN`) también es opcional: sin ella los
   errores quedan solo en el registro de Netlify. Cómo sacarla está más abajo,
   en «Enterarse de los errores».

   `GOOGLE_SA_KEY` es la que más se rompe al copiar. Va completa, con el
   `-----BEGIN PRIVATE KEY-----`, y los saltos de línea escritos como `\n`,
   tal como vienen en el JSON de Google. Si Netlify la corta en varias líneas,
   está mal pegada.

   `CLAVE_DE_ADMIN` y `SECRETO_DE_SESION` en internet **no pueden ser las de
   esta computadora**: son llaves, y una llave que anduvo por un `.env.local`
   de prueba no es una llave. Se generan así, una vez cada una:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

4. Compilar. La aplicación usa **Next 16**, que Netlify compila con su runtime
   para Next. Si la compilación falla mencionando `proxy` o `middleware`, es
   que el runtime de Netlify todavía no entiende `src/proxy.ts` (el nombre nuevo
   de `middleware.ts`): parar ahí, no publicar, y mirar la versión de
   `@netlify/plugin-nextjs` en el registro de la compilación.

---

## 4. Revisar que quedó bien

En este orden, que va de lo que falla feo a lo que falla fácil:

- [ ] Abrir `/diagnostico`. Tiene que decir **Supabase**, no «archivos», y los
      dos chequeos de la base —la tabla con su columna `version`, y la función
      `guardar_varios`— en verde. Si algo no, dice qué migración pegar; hay que
      parar acá. (Con datos que migrar, esto va **después** del paso 2.)
- [ ] Abrir `/` a secas: no tiene que llevar a ningún lado. Es la dirección que
      queda cuando alguien borra el final del link.
- [ ] Abrir `/gestion`. **Tiene que pedir entrar.** Si abre derecho, la puerta
      no se volvió a poner: parar acá y leer lo primero de este documento.
      Probá también `/gestion/chats` y `/diagnostico` directo: las dos tienen
      que mandarte a la misma puerta.
- [ ] Cargar a la primera administradora con el SQL de arriba y entrar con
      «Es mi primera vez», su correo, el código y una contraseña nueva.
      Volver a usar el código: **ya no tiene que servir**.
- [ ] Salir, tocar «Olvidé mi contraseña» y comprobar que llega el correo y que
      el link deja elegir una contraseña nueva.
- [ ] Con una persona de rol Diseño, escribir a mano `/gestion/admin` y
      `/gestion/facturas`: tiene que rebotar a su pantalla.
- [ ] Crear un cliente de prueba con una carpeta de Drive de prueba, ponerle un
      tag, abrir su link en una ventana de incógnito. Tiene que pedir el tag, y
      con el tag mal no tiene que dejar pasar.
- [ ] Desde ese portal de prueba, aprobar una pieza. En gestión tiene que
      figurar en «Aprobado». Abrirla y tocar **«Pasar a entregas finales»**:
      el archivo aprobado tiene que aparecer en la carpeta «Entregas finales»
      del cliente en Drive y la pieza salir de «Aprobado».
- [ ] Escribir un mensaje de cada lado del chat y ver que llegan los dos.
- [ ] **Volver a desplegar sin cambiar nada** y comprobar que el cliente de
      prueba sigue ahí. Esto es lo que prueba que la base está de verdad en el
      medio; es el paso que más importa de todos.
- [ ] En Netlify, **Logs → Functions → tarea-diaria → Run now**. El registro
      tiene que decir `Respaldo:` con un nombre de archivo y `Plazos revisados:
      1 de 1 clientes` (o los que haya). Después, en Supabase → **Storage**,
      tiene que aparecer el depósito `respaldos` con el archivo de hoy.
- [ ] Borrar el cliente de prueba.

---

## 5. Lo que corre solo todas las mañanas

En internet la aplicación no tiene un reloj propio: cada pedido arranca y
termina. Así que hay **una tarea programada** (`netlify/functions/tarea-diaria.mjs`)
que Netlify corre todos los días a las **8 de la mañana de Buenos Aires**. No
hay que configurar nada: Netlify la encuentra sola al desplegar, y usa las
mismas variables que la aplicación. Hace dos cosas:

- **Manda los recordatorios de plazo** —«va por la mitad del plazo», «se
  cumplió el plazo»— aunque nadie haya abierto el tablero. Antes salían solo
  al abrirlo: un fin de semana largo, el aviso llegaba el martes. Siguen
  saliendo una sola vez cada uno, abra quien abra el tablero.
- **Guarda un respaldo de toda la base** en Supabase → Storage → `respaldos`,
  un archivo por día, y borra solo los de hace más de treinta días. El depósito
  es privado: no tiene link, y la aplicación lo crea sola la primera vez.

Netlify le da 30 segundos. El respaldo tiene tope de tiempo, y los pedidos de
cada cliente se disparan todos y **no se espera al último**: lo que no
terminó a tiempo sigue en el servidor, y el registro dice cuántos quedaron
«en camino». El resultado de cada cliente queda en el registro del sitio.

Si algo falla, queda en **Logs → Functions → tarea-diaria**, y ahí mismo está
«Run now» para correrla sin esperar a mañana.

### Los respaldos

El plan gratis de Supabase no guarda copias propias: por eso existe esto. Cubre
los errores —una fila borrada a mano, algo que la aplicación guardó mal—, pero
vive en el mismo proyecto que la base, así que **no cubre perder el proyecto
entero**. Para eso, de vez en cuando, bajar una copia a esta computadora:

```bash
node --env-file=.env.migracion supabase/restaurar-respaldo.mjs --bajar
```

Con `.env.migracion` (las llaves de producción del paso 2.3) y no con
`.env.local`, que apunta al Supabase de desarrollo. Queda en `respaldos/`,
que no se sube al repositorio (es la base entera, con
las claves y los chats). Con una fecha, baja la de ese día:
`--bajar 2026-09-23`.

**Para volver atrás** después de un error, primero mirar qué cambiaría:

```bash
node --env-file=.env.migracion supabase/restaurar-respaldo.mjs respaldos/respaldo-2026-09-23.json.gz
```

Muestra, colección por colección, cuántos documentos volverían a como estaban
y cuáles habían desaparecido. Si es lo que se esperaba, se repite con
`--escribir`. Con `--coleccion piezas` se vuelve atrás una sola colección, que
suele ser lo que hace falta. **No borra** lo creado después del respaldo, y
conviene hacerlo con la aplicación sin usar.

### Enterarse de los errores

Sin esto, un error en internet queda en un registro que nadie abre: una
pantalla que se cae para un cliente pasa sin que nadie se entere hasta que se
queja. Con Sentry cada error llega a un panel, y la primera vez que aparece
manda un correo.

1. Crear una cuenta en [sentry.io](https://sentry.io) (el plan gratis alcanza)
   y un proyecto de tipo **Next.js**.
2. En el proyecto: **Settings → Client Keys (DSN)**, copiar el DSN.
3. Cargarlo en Netlify como `NEXT_PUBLIC_SENTRY_DSN` y volver a desplegar.

No hace falta correr el asistente de Sentry ni tocar código: ya está conectado,
y sin el DSN no manda nada. **Lo que se manda está limpio a propósito**: el
token del link del cliente se tacha, y no viajan ni lo que se escribió en un
formulario —puede ser una contraseña—, ni galletas, ni cabeceras, ni quién
estaba mirando. Está en `src/lib/errores.ts`.

## Lo que se arregló para poder subirla

Cuatro cosas que andaban bien en esta computadora y **no hubieran andado en
internet**, o que iban a molestar con el uso:

- **Los frenos de intentos.** Los dos —la puerta de la agencia y la clave del
  cliente— contaban en memoria. En Netlify cada pedido puede caer en otra
  máquina, cada una con su cuenta en cero: el que prueba mil contraseñas no
  toca ocho veces la misma cuenta, toca una vez mil cuentas distintas. El freno
  estaba puesto y no frenaba, que es peor que no tenerlo. Ahora la cuenta vive
  en la base, que es la misma para todas las máquinas.
- **Dos personas escribiendo el mismo chat en el mismo instante.** Mandar un
  mensaje era leer el hilo, sumarle el mensaje y guardarlo: el segundo en
  guardar se llevaba puesto el del primero, sin error y sin aviso. Ahora se
  escribe en un solo paso, y en la base eso lo garantiza el número de versión
  de cada documento.
- **El techo de una conversación.** Cada mensaje reescribía el hilo entero, así
  que un hilo de tres años hacía lento cada guardado. Ahora lo viejo se muda a
  un tramo aparte —**no se borra nada**— y se lee con «Ver lo anterior».
- **Los comentarios de las versiones de antes.** Se leían solo del último
  archivo de cada pieza: lo que el cliente escribía encima de la V1
  desaparecía de la aplicación al subir la V2, y seguía en Drive esperando una
  respuesta que nadie iba a dar. Ahora se leen todas las vueltas, y el pedido
  dice de cuál salió cuando no es la última.

Y una que no era del despliegue pero molestaba: **un renombre que parte un
trabajo en dos** ahora tiene botón. Cuando dos trabajos de una carpeta se
llaman igual en distinto formato, el aviso trae «Es el mismo trabajo:
unirlos», que le devuelve la marca de versión al archivo en Drive —que es de
donde salió el problema— y el grupo se rehace solo. Lo anotado no se muda de un
lado a otro: eso sigue sin hacerse solo, a propósito.

---

## Lo que todavía no está

- **Los avisos por correo dependen de Gmail.** Sin `GMAIL_CLAVE_DE_APLICACION`
  la aplicación funciona igual y los avisos quedan en la bandeja de adentro,
  pero nadie se entera sin abrirla.
- **Los archivos siguen en Drive.** La aplicación no guarda ninguno: muestra lo
  que hay en Drive y anota qué pasó con cada cosa. Perder la aplicación no
  pierde ningún archivo.
- **Lo que es trabajo no se borra.** Ni piezas, ni mensajes, ni historial: lo
  que se saca de la vista se marca, no se elimina. **Lo que es de paso, sí, y
  solo**: los links de «olvidé mi contraseña» vencidos, la cuenta de intentos
  fallidos, las marcas de recordatorios de más de noventa días (una entrega
  de hace más de eso ya no avisa) y los respaldos de más de treinta días.
