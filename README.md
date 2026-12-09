# Memoria del cuarto

Un móvil Android antiguo vigila tu habitación y reconoce los objetos. Después le preguntas, por voz o desde tu móvil: *"oye casa… ¿dónde está el móvil?"*. También le puedes contar dónde guardas las cosas: *"he guardado el pasaporte en el primer cajón"*.

**Todo es gratis**, sin ninguna IA de pago:
- La detección de objetos funciona **dentro del móvil**. Normalmente solo se envía texto ("el móvil, en la mesilla"). La única imagen que sale del móvil es un **recorte pequeño (160 px) de un objeto que no conoce**, para preguntarte qué es; se guarda en tu Supabase privado, y **nunca si hay una persona en la imagen**.
- **Aprende tus propios objetos**: se los enseñas, lee lo que llevan escrito, y te pregunta por las cosas nuevas que ve. Cuanto más le contestas, mejor reconoce.
- Las preguntas se entienden con reglas en español.
- El detector es **YOLO11n** (Ultralytics, licencia AGPL-3.0, gratis para uso personal) y funciona en el navegador con ONNX Runtime Web. El modelo va en `public/modelos/yolo11n.onnx` (10 MB).
- Las demás librerías (TensorFlow.js, MobileNet, Tesseract.js, ONNX Runtime, Porcupine) son de código abierto y se descargan de CDNs públicas gratuitas.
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
- **De serie** (YOLO) reconoce unos 40 objetos comunes: móvil, portátil, teclado, ratón, mando, libro, taza, botella, mochila, bolso, maleta, paraguas, tijeras, reloj, peluche, planta… (lista en `public/objetos.js`).
- **Lo que le enseñes**: tu caja de Navidad, tu mochila, tus llaves… (ver *Enseñarle objetos*).
- **Lo que le cuentes**: *"he dejado las gafas en la mesilla"*. Sirve para cualquier cosa, también para lo que va dentro de cajones y armarios, donde la cámara no ve.

## Enseñarle objetos (aprende sola con el uso)
Usa dos modelos gratuitos más, que funcionan dentro del móvil:
- **MobileNet** convierte cada imagen en una "huella" de 512 números. Para reconocer, compara la huella con los ejemplos que le has dado. Aprender no tiene entrenamiento pesado: basta con guardar huellas.
- **Tesseract** lee el texto de cajas, etiquetas y libros.

Hay tres formas de que aprenda:
1. **Enseñándoselo.** Di *"oye casa, aprende esto"* (o pulsa **Enseñar objeto**) y pon el objeto **cerca** de la cámara. Si lleva algo escrito, te dice *"Pone «NAVIDAD». ¿Cómo se llama?"*. Contestas, lo giras despacio y lo aprende. También puedes decir el nombre directamente: *"aprende esto: mis llaves"*.
2. **Preguntándote lo que no conoce.** Cuando aparece algo nuevo en la habitación que no sabe qué es, guarda un recorte:
   - En tu móvil, en **Cosas que no conozco**, ves la foto y escribes qué es, *No es nada* o *Ignorar*.
   - En el móvil del cuarto te lo pregunta por voz después de responderte, como mucho una vez cada 10 minutos. También puedes decir *"oye casa, ¿qué has visto nuevo?"*.
3. **Saliendo de dudas.** Si algo se parece a un objeto que conoce, pero no está segura, te pregunta *"¿es tu taza azul?"*.

Cada respuesta añade un ejemplo visto **desde donde está la cámara**, así que con el uso acierta más. Lo de *No es nada* también aprende: así deja de preguntar por sombras o por el fondo.

**Cómo los busca:** no compara zonas ni la imagen entera, porque así confundía muebles con objetos. Solo mira:
- los recuadros que encuentra YOLO,
- el sitio donde vio cada objeto la última vez,
- los sitios donde últimamente ha aparecido algo.

Lo que está encima de una persona (algo que llevas en la mano) no se cuenta como "dejado" en ningún sitio.

**Hasta dónde llega:**
- Va bien con objetos de forma o color propios (una caja concreta, tu mochila, un peluche, una taza de un color).
- Le cuesta más con cosas muy pequeñas vistas de lejos (unas llaves en la otra punta de la habitación) y con objetos casi iguales entre sí (dos cajas de cartón marrón).
- El texto solo lo lee de cerca, al enseñárselo.

En la pantalla principal, en **Objetos que le has enseñado**, puedes hacer que olvide uno (×).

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
| *"Aprende esto"* / *"aprende esto: mis llaves"* | Aprende el objeto que le pones delante. |
| *"¿Qué has visto nuevo?"* | Te pregunta por las cosas que no conoce. |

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
| `SEGURO`, `DUDA` (en `public/vision.js`) | Cuánto se tiene que parecer algo a lo que le enseñaste para darlo por bueno (0,82) o para preguntarte si es eso (0,72). |
| `UMBRAL_ZONA`, `UMBRAL_PIXEL` | Sensibilidad al movimiento. |
| `QUIETO_MS`, `MIN_ENTRE_FOTOS_MS`, `RUTINA_MS` | Cuándo y cada cuánto mira. |
| `DIRECTO_MS` | Cada cuánto actualiza los recuadros en directo (por defecto 1 s). Con la pantalla negra se pausa. |

## Límites
- De serie solo reconoce los objetos de la lista. El resto lo aprende si se lo enseñas, o lo recuerda si se lo cuentas.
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
api/aprendidos.js  objetos que le has enseñado (sus huellas)
api/desconocidos.js cosas nuevas que ha visto y te quiere preguntar
lib/cerebro.js     reglas que entienden las frases en español
lib/store.js       Supabase o archivo local
public/camara.*    pantalla del móvil del cuarto (detección, zonas, voz, enseñar)
public/vision.js   aprender objetos propios (MobileNet) y leer texto (Tesseract)
public/yolo.js     detector YOLO11n en el navegador (ONNX Runtime Web)
public/modelos/    el modelo yolo11n.onnx
public/objetos.js  objetos reconocibles y sinónimos
public/index.html  pantalla para preguntar
public/porcupine/  aquí va tu palabra.ppn (opcional)
server.js          servidor local (lo mismo que Vercel)
supabase.sql       tablas (diario, objetos aprendidos, cosas desconocidas)
```
