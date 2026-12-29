# Organics AI Table

[English](README.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | Español

Una pequeña pantalla táctil junto a tu Mac que muestra todos tus agentes de programación en [T3 Code](https://t3.codes). Cuando uno de ellos te espera, lo ves, lees el comando y lo apruebas o lo rechazas con un dedo.

> **No oficial.** Es un proyecto hecho por afición. No está afiliado a T3 Tools, Inc. (T3 Code), Anthropic, OpenAI ni Waveshare, ni cuenta con su respaldo ni su mantenimiento. Necesitas un Mac y T3 Code.

![La pantalla con una lista de agentes. Cada recuadro tiene una figura de píxeles, el proyecto, el estado y la duración.](docs/images/title.png)

La misma lista con otros estilos. Los colores, las figuras, la letra y el diseño se eligen en la pantalla.

| | |
|---|---|
| ![La lista con el estilo: Cíber con Monstruos.](docs/images/theme-monsters.png) | ![La lista con el estilo: Medusa con Dulces.](docs/images/theme-treats.png) |
| Cíber con Monstruos | Medusa con Dulces |
| ![La lista con el estilo: Abismo en el tono "Tranquilo", con Espacio.](docs/images/theme-space.png) | ![La lista con el estilo: Algas en el tono "Tranquilo", con Mar.](docs/images/theme-sea.png) |
| Abismo en el tono "Tranquilo", con Espacio | Algas en el tono "Tranquilo", con Mar |

Las páginas enlazadas están en inglés, y las imágenes también. Si hay diferencias, prevalece el [texto en inglés](README.md).

- [Qué puede hacer](#qué-puede-hacer)
- [Qué no puede hacer](#qué-no-puede-hacer)
- [Lee esto primero: los riesgos](#lee-esto-primero-los-riesgos)
- [Qué necesitas](#qué-necesitas)
- [Configurarlo con tu agente](#configurarlo-con-tu-agente)
- [Configurarlo a mano](#configurarlo-a-mano)
- [Qué cambia en tu Mac](#qué-cambia-en-tu-mac)
- [Permisos y red](#permisos-y-red)
- [Cómo se usa](#cómo-se-usa)
- [Ayuda](#ayuda)
- [Quitarlo](#quitarlo)
- [Contribuir](#contribuir)
- [Licencias](#licencias)

## Qué puede hacer

- **Mostrar** hasta 36 agentes de este Mac y, si los confirmas, de tus otros equipos: proyecto, estado, duración y qué subagentes trabajan para ellos.
- **Aprobar y rechazar** comandos y cambios en archivos. Primero ves el comando completo, y para aprobar tienes que mantener presionado el botón.
- **Responder** preguntas con opciones, **detener** un agente o todos, **enviar** mensajes cortos, **continuar** después de un límite de uso.
- **Hablar** para dictar un mensaje o una tarea nueva. Tu Mac lo convierte en texto y tú lo lees antes de que se envíe. Esta parte es opcional.
- **Bloquearse** y desbloquearse con Touch ID o con la contraseña de tu Mac.

| | |
|---|---|
| ![Lista de agentes con las pestañas Waiting, Active y Recent y los botones Filter y Menu.](docs/images/list.png) | ![Una solicitud abierta con el comando completo y los botones Approve y Decline.](docs/images/approval.png) |
| La lista. Los agentes que te esperan tienen un marco. | Una solicitud. Para aprobar hay que mantener presionado. |
| ![Una solicitud bloqueada con el motivo y el botón Open on the Mac.](docs/images/locked.png) | ![La pregunta de un agente con varias respuestas como botones.](docs/images/question.png) |
| Demasiado arriesgado para la pantalla: solo en el equipo. | Una pregunta con sus opciones. |

Cada agente tiene una figura. Trabaja, espera, tropieza, celebra o dormita, según lo que haga el agente.

![Las tres figuras del set Monstruos en movimiento: trabajando, esperando, terminado, error e inactivo.](docs/images/figures.gif)

Hay seis sets de figuras. [Todas las figuras con sus nombres y estados](docs/figures.md)

## Qué no puede hacer

- No sustituye a T3 Code. No hay historial de chat ni teclado para texto libre.
- Solo funciona mientras tu Mac está activo y T3 Code está en marcha. Los agentes siguen trabajando sin la pantalla.
- Solo funciona conectada a un Mac. Los equipos con Windows y Linux pueden aparecer en la lista, pero la pantalla no se puede conectar a ellos.
- Solo es compatible con este modelo de pantalla.
- No sabe qué hace realmente un comando. Solo compara el texto del comando con una lista de reglas.

Aún sin probar: una cuenta nueva de Mac de principio a fin, un Mac con chip Intel y más de una pantalla de este modelo. Los textos en italiano y español los tradujeron modelos de IA y ningún hablante nativo los ha leído. Las correcciones son bienvenidas.

## Lee esto primero: los riesgos

**Una aprobación en la pantalla ejecuta un comando real en tu equipo, o en otro que confirmaste, con los permisos que tienes allí.**

- **Los tests y las compilaciones ejecutan código del proyecto.** `npm test` puede hacer todo lo que el proyecto le indique: borrar archivos, hacer push, enviar datos. Las reglas solo ven las palabras `npm test`.
- **Instalar paquetes ejecuta código de desconocidos.** `npm install` puede iniciar scripts que vienen en los paquetes. Pueden hacer todo lo que puedes hacer tú.
- **Los hooks de Git también se ejecutan.** `git commit` y `git push` inician los hooks del proyecto, incluso si desactivaste la ejecución de programas con `run: false`.
- **`write: false` no es un bloqueo completo de escritura.** Bloquea los cambios en archivos y comandos como `mkdir` o `mv`. Los tests, las compilaciones, las instalaciones y Git aún pueden escribir.
- **Solo `vercel` y los scripts cuyo nombre empieza por `deploy` cuentan como deploy.** `build:deploy` cuenta como compilación, igual que un script `build` que además publique algo. `deploy: false` no los bloquea.
- **Las reglas no comprueban adónde llevan los enlaces simbólicos.** Un enlace dentro del proyecto puede llevar a un archivo de fuera.
- **Git puede descartar trabajo.** `git reset --hard` en el proyecto se puede aprobar en la pantalla.
- **Las reglas no revisan los mensajes ni las respuestas.** Un agente que en T3 ya puede hacerlo todo simplemente hará lo que digan. Solo las tareas nuevas empiezan siempre en un modo en el que el agente pregunta primero.
- **Cualquiera que esté ante la pantalla desbloqueada puede aprobar comandos e iniciar agentes.**
- **Las reglas son una red de seguridad, no una garantía.** Pueden tener errores.
- **La interfaz de T3 Code no está documentada y puede cambiar en cualquier momento.** Esta versión se probó con T3 Code 0.1.17.

Qué ayuda:

1. Deja activado el bloqueo de la pantalla y elige un tiempo corto de apagado. La pantalla se bloquea cuando se apaga: 10 minutos después del último toque, si no cambias nada. "No se apaga" desactiva ese bloqueo.
2. Úsala solo en tu propia red y con [Tailscale](https://tailscale.com). Nunca expongas a internet el puerto de T3 Code.
3. Desactiva lo que no necesites. Esta parte del archivo de configuración impide aprobar desde la pantalla instalaciones, push y deploys, e iniciar tareas nuevas:

   ```json
   {
     "features": { "newTask": false },
     "approvals": { "install": false, "push": false, "deploy": false }
   }
   ```

   [Todos los interruptores](docs/permissions.md)
4. En caso de duda, cierra la app "AI Table". Desde ese momento la pantalla no puede hacer nada y se revoca su acceso a T3 Code en este Mac. Los agentes que ya están en marcha siguen trabajando, y un "Continuar a las ..." que hayas programado también se ejecutará. Los accesos a otros equipos siguen siendo válidos hasta que caduquen o los revoques allí. [Más sobre cómo revocar](docs/permissions.md#revoking-access)

## Qué necesitas

- **La pantalla:** Waveshare ESP32-S3-Touch-LCD-4.3C, 4,3 pulgadas, 800 x 480, con 16 MB de flash. El SKU 33630 tiene carcasa, el 33799 no. [Página del fabricante](https://docs.waveshare.com/ESP32-S3-Touch-LCD-4.3C)
- **Un cable USB-C que transmita datos.** Algunos cables solo cargan.
- **Un Mac con macOS.** Probado en un solo Mac con chip de Apple y macOS 27.
- **[T3 Code](https://t3.codes)** en este Mac. Versión probada: 0.1.17.
- **Node.js 24** o posterior, de [nodejs.org](https://nodejs.org).
- **Las Command Line Tools de Apple**, para `git` y para compilar la pequeña app con el bloqueo de la pantalla: `xcode-select --install`
- Opcional: Tailscale para otros equipos. Para la voz, un chip de Apple, Homebrew y unos 3 GB de espacio. [Qué se descarga](docs/install.md#speech)

El firmware listo se descarga de las [versiones publicadas](https://github.com/organicspline/organics-ai-table/releases) de este proyecto y se comprueba con una suma de verificación fija. Si prefieres compilarlo tú, consulta [docs/firmware.md](docs/firmware.md#building-it-yourself).

## Configurarlo con tu agente

Dale esto a un agente de programación en tu Mac:

```text
Ayúdame a configurar https://github.com/organicspline/organics-ai-table en este Mac. Lee primero AGENTS.md y README.md en GitHub y explícame los riesgos. Después pregúntame dónde debe quedarse la carpeta del proyecto y clónala ahí. Sigue la skill table-setup, empieza con "node bridge/table.mjs doctor" y pregúntame antes de instalar, guardar o compilar cualquier cosa.
```

Cuatro pasos te tocan a ti: aceptar el aviso de seguridad, instalar el firmware en la pantalla, confirmar otros equipos y, si algún día lo quitas, confirmar que se borre todo. En cada uno tienes que escribir una palabra en la terminal o presionar un botón en una ventana. Un agente debe decirte el comando y no escribir la palabra por ti.

## Configurarlo a mano

Versión corta. Cada paso con su salida y qué hacer si falla: [docs/install.md](docs/install.md)

1. Abre T3 Code y conecta la pantalla. Instala las Command Line Tools de Apple si faltan: `xcode-select --install`. Luego descarga el proyecto y revisa tu Mac. `doctor` no cambia nada.

   ```sh
   git clone https://github.com/organicspline/organics-ai-table.git ~/organics-ai-table
   cd ~/organics-ai-table
   node bridge/table.mjs doctor
   ```

2. Instala el firmware en la pantalla. El comando lo descarga, hace una copia de seguridad de lo que había en la pantalla y pregunta antes de escribir. Tarda unos 2 o 3 minutos, casi todo por la copia de seguridad.

   ```sh
   node bridge/table.mjs flash
   ```

3. Pruébalo con agentes inventados. T3 Code no interviene y no se ejecuta nada. Termina con Ctrl+C.

   ```sh
   node bridge/table.mjs demo
   ```

4. Responde unas preguntas y luego lee y acepta el aviso de seguridad.

   ```sh
   node bridge/table.mjs setup
   ```

5. Compila la app y ábrela.

   ```sh
   app-macos/build-app.sh
   open ~/Applications/"AI Table.app"
   ```

6. Toca la pantalla y pon el dedo en el sensor Touch ID de tu Mac, o escribe allí tu contraseña.

Los otros equipos vinculados en T3 Code quedan fuera hasta que confirmes cada uno con `node bridge/table.mjs peers`. En lugar de la app, puedes usar la pantalla desde una terminal con `node bridge/table.mjs start`. Para eso también hay que compilar la app, porque contiene el bloqueo de la pantalla.

## Qué cambia en tu Mac

| Qué | Dónde |
|---|---|
| Configuración | `~/Library/Application Support/Organics AI Table/config.json` |
| Copias de seguridad del firmware, 16 MB cada una | la carpeta `backup` que está al lado. Cada instalación crea una nueva y nada borra las antiguas. |
| Programa de Espressif para instalar el firmware | la carpeta `tools` que está al lado |
| La app | `~/Applications/AI Table.app`, compilada en tu Mac |
| Registro del último inicio | `~/Library/Logs/organics-ai-table.log` |
| Acceso a T3 Code en este Mac | válido durante 8 horas, se renueva mientras la app está abierta y se revoca cuando la cierras |
| Acceso a otros equipos | solo después de que los confirmes, en el llavero de tu Mac |

Nada se inicia solo cuando inicias sesión. No hay servicio en segundo plano, ni contraseña de administrador, ni cuenta. La pantalla solo guarda su aspecto, el tiempo de apagado y el idioma.

## Permisos y red

- **La configuración solo puede reducir permisos, nunca ampliarlos.** Se pueden desactivar siete funciones y siete tipos de aprobación. Lo que las reglas bloquean sigue bloqueado, configures lo que configures. [docs/permissions.md](docs/permissions.md)
- **Quien decide es tu Mac, no la pantalla.** La pantalla solo envía lo que presionas, el sonido de una grabación y el momento en que se apaga. Cuando apruebas una solicitud, tu Mac la revisa otra vez justo antes de pasar la aprobación.
- **Nada se envía a los autores.** Sin estadísticas ni búsqueda de actualizaciones. El proyecto se comunica con T3 Code en este Mac y, mediante Tailscale, con los equipos que confirmaste. El firmware no usa ni Wi-Fi ni Bluetooth. [docs/network.md](docs/network.md) enumera cada dirección y cómo puedes comprobarlo.
- **La voz se queda en tu Mac.** La grabación se convierte allí en texto y luego se borra.
- ¿Encontraste un fallo de seguridad? Infórmalo en privado: [SECURITY.md](SECURITY.md)

## Cómo se usa

- **Toca** un recuadro para abrir un agente. **Mantén presionado** más o menos un segundo un botón con "(mantén presionado)" para aprobar, enviar o detener.
- **"No se puede aprobar en la pantalla"** significa que las reglas o tu configuración lo bloquean. "Abrir en tu Mac" te lleva al lugar correcto en T3 Code.
- **Más tarde** deja una solicitud para después. Sigue abierta.
- **Mientras la pantalla está bloqueada** solo muestra cuántos agentes esperan. Si otro más te necesita, se ilumina durante 20 segundos como máximo.
- **El símbolo del reloj** ajusta el tiempo de apagado: 1, 5, 10, 30 o 60 minutos, o que no se apague.

| | |
|---|---|
| ![Lista de los subagentes de un agente con su estado.](docs/images/subs.png) | ![Filtro con botones para cada equipo, proyectos y un teclado pequeño.](docs/images/filter.png) |
| Quién trabaja para este agente. | Filtra por equipo y proyecto. |
| ![Menú Estilo con colores, tono, figuras, letra, esquinas, diseño e idioma.](docs/images/look.png) | ![Elección del tiempo tras el cual se apaga la pantalla.](docs/images/sleep.png) |
| Colores, figuras, tipo de letra, diseño e idioma. | Cuándo se apaga. |
| ![Pantalla bloqueada con el número de agentes que esperan.](docs/images/lock.png) | ![Diseño Grande con seis recuadros grandes.](docs/images/layout-large.png) |
| Bloqueada. Sin nombres de proyectos ni títulos. | El diseño "Grande". El otro se llama "Técnico". |

Los textos están disponibles en inglés (de Estados Unidos y británico), alemán, italiano y español. El idioma se cambia en el menú "Estilo". Allí también eliges uno de seis sets de figuras, cinco mundos de color y siete tipos de letra. [Todos los colores y tipos de letra](docs/figures.md#colors-and-fonts)

Estos son los seis sets. Las tres figuras de un set representan a Claude, Codex y otros agentes:

![Las 18 figuras con sus nombres, tres en cada uno de los seis sets.](docs/images/figures.png)

## Ayuda

Empieza con esto. No cambia nada e indica el siguiente paso para cada problema:

```sh
node bridge/table.mjs doctor
```

| Qué ves | Qué ayuda |
|---|---|
| No se encuentra la pantalla | Prueba otro cable USB. Algunos solo cargan. |
| "sin conexión" en la pantalla | ¿Está abierta la app? ¿Está en marcha T3 Code? Las últimas líneas del registro dicen más. |
| La pantalla y la app no son compatibles | Actualiza las dos: esta carpeta y luego el firmware. |
| La app dice que la carpeta del proyecto ya no está | Moviste la carpeta. Compila la app otra vez en el lugar nuevo. |
| `start` en una terminal deja de funcionar tras actualizar Node con Homebrew | Inícialo otra vez. La app no tiene este problema. |
| Cualquier otra cosa | [docs/install.md](docs/install.md#when-something-does-not-work) |

Es un proyecto hecho por afición, sin soporte garantizado. Puedes [abrir una issue](https://github.com/organicspline/organics-ai-table/issues), pero nadie puede decir cuándo llegará una respuesta.

**¿Un escáner de seguridad dice que este proyecto es peligroso?** Puede pasar. Las reglas de bloqueo y sus tests contienen los comandos prohibidos como texto, por ejemplo `rm -rf` y `sudo`. [Qué conviene revisar en ese caso](SECURITY.md#when-a-scanner-raises-an-alarm)

## Quitarlo

Cierra primero la app. Si quieres recuperar el firmware anterior, restáuralo ahora con `node bridge/table.mjs flash --restore` y la ruta completa de la copia de seguridad, el nombre solo no basta. Las copias están en `~/Library/Application Support/Organics AI Table/backup`. [Cómo volver atrás](docs/firmware.md#going-back)

Luego ejecuta:

```sh
node bridge/table.mjs uninstall
```

Muestra una lista y solo borra después de que escribas `yes`. Las copias de seguridad se quedan, salvo que añadas `--with-backups`. Borra la carpeta del proyecto al final, porque el comando está dentro. Si hay una segunda copia de este proyecto en el mismo Mac, también pierde su configuración y sus accesos. [Detalles](docs/install.md#removing-everything)

## Contribuir

Lo que más ayuda son correcciones de las traducciones, figuras nuevas y avisos sobre comandos mal evaluados. [CONTRIBUTING.md](CONTRIBUTING.md)

## Licencias

El código está bajo la [Apache License 2.0](LICENSE). Los tipos de letra, los controladores y otras partes conservan sus propias licencias, consulta [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) y [NOTICE](NOTICE). Cambios entre versiones: [CHANGELOG.md](CHANGELOG.md)

No hay ninguna garantía, consulta las secciones 7 y 8 de la licencia. Lo usas bajo tu propia responsabilidad.

Todos los nombres de productos pertenecen a sus dueños y solo se usan para decir con qué funciona este proyecto.
