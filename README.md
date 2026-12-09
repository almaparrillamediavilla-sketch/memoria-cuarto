# Memoria del cuarto

Un móvil Android antiguo vigila tu habitación y reconoce los objetos. Después le preguntas, por voz o desde tu móvil: *"oye casa… ¿dónde está el móvil?"*. También le puedes contar dónde guardas las cosas: *"he guardado el pasaporte en el primer cajón"*.

**Todo es gratis**, sin ninguna IA de pago:
- La detección de objetos funciona **dentro del móvil** (TensorFlow.js). **Las fotos nunca salen del móvil**: solo se envía el texto ("el móvil, en la mesilla").
- Las preguntas se entienden con reglas en español.
- Las librerías (TensorFlow.js, COCO-SSD, Porcupine, todas Apache-2.0) se descargan de CDNs públicas gratuitas.
- La web se aloja en Vercel y el diario se guarda en Supabase, los dos con plan gratuito.

```
 Móvil del cuarto (Chrome)                 Vercel (gratis)         Supabase (gratis)
 ┌───────────────────────────┐  texto     ┌───────────────┐        ┌──────────┐
 │ detecta objetos (en local)│ ─────────▶ │ /api/observar │ ─────▶ │ diario   │
 │ palabra (Porcupine)       │  frase     │ /api/hablar   │ ◀───── │          │
 │ responde hablando         │ ◀───────── │  (reglas)     │        └──────────┘
 └───────────────────────────┘            └───────────────┘
 Tu móvil ── /  (chat + "lo último que ha visto")
```

## Qué reconoce y qué no
- **Por la cámara** reconoce unos 40 objetos comunes: móvil, portátil, teclado, ratón, mando, libro, taza, botella, mochila, bolso, maleta, paraguas, tijeras, reloj, peluche, planta… (lista en `public/objetos.js`).
- **No reconoce** llaves, gafas, carteras, cargadores, auriculares ni documentos. Para esas cosas, **cuéntaselo**: *"he dejado las gafas en la mesilla"*. Las notas valen para cualquier objeto, y también para lo que va dentro de cajones y armarios.

## Puesta en marcha (unos 20 minutos)

### 1. Base de datos (Supabase)
1. Crea un proyecto en [supabase.com](https://supabase.com).
2. *SQL Editor* → pega el contenido de `supabase.sql` → *Run*.
3. *Project Settings → API*: copia la **Project URL** y la clave **service_role** (la secreta, no la `anon`).

### 2. Palabra de activación (Porcupine)
Porcupine detecta la palabra **dentro del móvil**: sin internet, sin pitidos y gastando poca batería.
1. Crea una cuenta en [console.picovoice.ai](https://console.picovoice.ai) y copia tu **AccessKey**.
2. Con eso ya funciona con la palabra incluida **"Jarvis"**.
3. Para usar una palabra propia en español (por ejemplo *"oye casa"*):
   - En la consola de Picovoice → *Porcupine* → idioma **Spanish** → escribe la frase → *Train*.
   - Descárgala para la plataforma **Web (WASM)**.
   - Renombra el archivo `.ppn` a `palabra.ppn` y ponlo en `public/porcupine/`.

Si no pones la clave, funciona igualmente con el reconocimiento de voz de Chrome escuchando todo el rato. Usa más batería y datos, y suena algún pitido.

### 3. Publicar en Vercel
1. Sube esta carpeta a un repositorio de GitHub e impórtalo en [vercel.com](https://vercel.com) → *Add New → Project*. No hace falta tocar la configuración de compilación.
2. En *Settings → Environment Variables* añade:

| Variable | Valor |
|---|---|
| `APP_TOKEN` | una contraseña larga que te inventes |
| `SUPABASE_URL` | la Project URL |
| `SUPABASE_SERVICE_KEY` | la clave service_role |
| `PICOVOICE_ACCESS_KEY` | la AccessKey de Picovoice |
| `PALABRA_ACTIVACION` | tu palabra, si pusiste una propia (solo para mostrarla) |

3. *Deployments → Redeploy*. Tendrás una dirección del tipo `https://memoria-cuarto.vercel.app`.

### 4. El móvil del cuarto
1. Abre `https://TU-WEB.vercel.app/camara` en **Chrome**. Te pedirá el código (`APP_TOKEN`).
2. Pulsa **Empezar** y acepta los permisos de cámara y micrófono. La primera vez descarga el detector (unos 20 MB, mejor con wifi) y después queda guardado.
3. **Marca las zonas:** pulsa **Zonas** y arrastra el dedo sobre la imagen para marcar cada mueble (*"la mesilla"*, *"el escritorio"*, *"la estantería"*). Así te dirá "en la mesilla" en vez de "arriba a la izquierda de la imagen". Pulsa **Terminar zonas**.
4. Menú ⋮ → *Añadir a pantalla de inicio*, para abrirlo como una app.
5. Déjalo **enchufado** y fijo, mirando a donde sueles dejar las cosas.
6. Ajustes de Android recomendados:
   - *Batería → Chrome → Sin restricciones*.
   - *Pantalla → Tiempo de espera* al máximo.
   - Botón **Pantalla negra** para la noche: sigue funcionando.

### 5. Tu móvil personal
Abre `https://TU-WEB.vercel.app/` y pregunta escribiendo o con el micrófono 🎤. Ahí ves también el diario.

## Cómo se usa
Di la palabra → *pitido* → habla.

| Dices | Qué hace |
|---|---|
| *"¿Dónde está el móvil?"* / *"¿dónde he dejado el portátil?"* | Dónde y cuándo lo vio por última vez, y si sigue ahí. |
| *"He guardado el pasaporte en el primer cajón"* | Lo apunta (📝 en el diario). |
| *"Las gafas las dejo en la mesilla"* / *"esto es mi disco duro, lo guardo en el armario"* | Lo apunta. |
| *"¿Dónde está el pasaporte?"* | "Me dijiste hoy a las 18:30 que estaba en el primer cajón." |
| *"¿Qué ha cambiado hoy?"* | Los últimos cambios que ha visto. |
| *"¿Qué ves?"* | Lo que tiene delante ahora. |

Entiende sinónimos habituales (teléfono → móvil, ordenador → portátil, vaso → taza, mando a distancia → mando…). Se pueden añadir más en `public/objetos.js`.

## Probar en local
```bash
npm install
cp .env.example .env
npm run dev               # http://localhost:3000  y  http://localhost:3000/camara
```
Sin Supabase, el diario se guarda en `data/diario.json`. Así el servidor puede funcionar en un PC, una Raspberry Pi o en el propio móvil con Termux (`pkg install nodejs`).

> La cámara y el micrófono del navegador solo funcionan en `https://` o en `localhost`.

## Ajustes finos (`public/camara.js`, arriba del todo)

| Ajuste | Para qué |
|---|---|
| `CONFIANZA` | Lo seguro que debe estar el detector (súbelo si se inventa objetos, bájalo si se le escapan). |
| `UMBRAL_ZONA`, `UMBRAL_PIXEL` | Sensibilidad al movimiento. |
| `QUIETO_MS`, `MIN_ENTRE_FOTOS_MS`, `RUTINA_MS` | Cuándo y cada cuánto mira. |

## Límites
- Solo reconoce los objetos de la lista. Para el resto, cuéntaselo.
- Objetos pequeños o lejos de la cámara se detectan peor. Cuanto más cerca esté de la zona donde dejas las cosas, mejor.
- Después de la palabra de activación, tu frase la transcribe el reconocimiento de voz de Chrome, así que necesita internet.
- Entiende frases sencillas ("dónde está…", "he guardado… en…"), no conversaciones libres.
- Supabase pausa los proyectos gratuitos que no se usan en una semana. Con la cámara funcionando no pasa.

## Archivos
```
api/observar.js    recibe la lista de objetos → compara con la anterior → apunta los cambios
api/hablar.js      lo que dices → responde o lo apunta
api/diario.js      últimas observaciones
api/config.js      clave de Picovoice para el navegador
lib/cerebro.js     reglas que entienden las frases en español
lib/store.js       Supabase o archivo local
public/camara.*    pantalla del móvil del cuarto (detección, zonas, voz)
public/objetos.js  objetos reconocibles y sinónimos
public/index.html  pantalla para preguntar
public/porcupine/  aquí va tu palabra.ppn (opcional)
server.js          servidor local (lo mismo que Vercel)
supabase.sql       tabla del diario
```
