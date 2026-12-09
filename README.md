# Memoria del cuarto

Un móvil Android antiguo vigila tu habitación y reconoce los objetos. Después le preguntas, por voz o desde tu móvil: *"oye casa… ¿dónde está el móvil?"*. También le puedes contar dónde guardas las cosas: *"he guardado el pasaporte en el primer cajón"*.

**Todo es gratis.** La inteligencia es **Google Gemini** (capa gratuita de su API):
- El móvil del cuarto nota el movimiento él solo, sin internet. Cuando algo cambia y la escena se queda quieta, hace **una foto** y se la manda a Gemini, que dice qué objetos sueltos hay, **dónde están respecto a los muebles** ("encima de la mesilla, junto a la lámpara") y **qué ha cambiado**.
- **Nunca hace fotos con alguien delante**: un detector de personas (YOLO11n) funciona dentro del móvil y espera a que te vayas. Solo se salta esta regla si pulsas **Mirar ahora** o le preguntas por voz algo como *"¿qué hay encima de la mesa?"*.
- Para hablar con él también usa Gemini, así que entiende frases normales, no solo fórmulas fijas.
- **Aprende tus objetos**: le enseñas uno (lee el texto que lleve), guarda una foto pequeña y una descripción, y a partir de ahí lo reconoce por su nombre en las fotos. También te pregunta por las cosas nuevas que no sabe qué son.
- Si Gemini falla o se acaba el cupo del día, sigue funcionando con lo básico: reglas en español para contestar y YOLO para detectar ~40 objetos comunes.
- La web se aloja en Vercel y el diario se guarda en Supabase, los dos con plan gratuito.

> **Privacidad:** las fotos de la habitación van a Google. En la capa gratuita, Google puede usar lo que le envías para mejorar sus productos (y pueden verlo revisores humanos). Las últimas 30 fotos se guardan además en tu Supabase privado, para poder contestar a "¿qué hay ahora en la mesa?" desde tu móvil.

```
 Móvil del cuarto (Chrome)                 Vercel (gratis)              Google Gemini (gratis)
 ┌───────────────────────────┐  foto      ┌──────────────────┐  foto    ┌─────────────────┐
 │ nota movimiento (local)   │ ─────────▶ │ /api/observar    │ ───────▶ │ qué hay y dónde │
 │ ¿hay alguien? (YOLO local)│            │ /api/hablar      │ ◀─────── │ entiende frases │
 │ palabra + voz (Chrome)    │ ◀───────── │                  │          └─────────────────┘
 └───────────────────────────┘ respuesta  └────────┬─────────┘
 Tu móvil ── /  (chat, 📷, preguntas)              ▼  Supabase (gratis): diario, objetos, fotos
```

## Qué reconoce
- **Cualquier objeto suelto** que se vea bien en la foto: llaves, gafas, cargador, cartera, ropa, libros, cajas… Gemini no tiene una lista cerrada.
- **Tus objetos por su nombre** (*"la caja de Navidad"*, *"mis llaves"*) una vez que se los enseñas.
- **Lo que le cuentes**: *"he dejado las gafas en la mesilla"*. Sirve también para lo que va dentro de cajones y armarios, donde la cámara no ve.

No apunta personas, animales ni muebles.

## Enseñarle objetos
1. **Delante de la cámara.** Di *"oye casa, aprende esto"* (o pulsa **Enseñar objeto**) y pon el objeto **cerca**. Te dice cómo lo ve y propone un nombre: *"Veo una caja roja con la palabra NAVIDAD. ¿La llamo la caja de Navidad?"*. Di *"sí"* o el nombre que quieras. También vale *"aprende esto: mis llaves"*.
2. **Desde tu móvil.** Pulsa 📷, hazle una foto al objeto y escribe *"esto son mis llaves"*.
3. **Contestando a sus preguntas.** Si aparece algo nuevo que no sabe qué es, te pregunta:
   - En tu móvil, en **Preguntas de la cámara**, ves la foto con el objeto recuadrado y contestas qué es, *No es nada* o *Ignorar*.
   - En el móvil del cuarto te lo pregunta por voz después de responderte, como mucho una vez cada 10 minutos. También puedes decir *"oye casa, ¿qué has visto nuevo?"*.

*No es nada* también le sirve: no vuelve a preguntar por eso. En **Objetos que le has enseñado** puedes hacer que olvide uno (×).

## Cupo gratuito de Gemini
- Mira solo cuando algo ha cambiado de verdad, como mucho una foto cada 45 s, y una cada 30 min por rutina. Un día normal son unas pocas decenas de fotos.
- Si Google dice que se ha acabado el cupo, la cámara descansa 20 minutos y el chat contesta con las reglas básicas.
- Los límites gratuitos los cambia Google de vez en cuando; se ven en [aistudio.google.com](https://aistudio.google.com) → *Usage*.

## Puesta en marcha (unos 20 minutos)

### 1. Base de datos (Supabase)
1. Crea un proyecto en [supabase.com](https://supabase.com).
2. *SQL Editor* → pega el contenido de `supabase.sql` → *Run*.
3. *Project Settings → API*: copia la **Project URL** y la clave **service_role** (la secreta, no la `anon`).

### 2. Clave gratuita de Gemini
1. Entra en [aistudio.google.com/apikey](https://aistudio.google.com/apikey) con una cuenta de Google.
2. *Create API key* → cópiala. No hace falta tarjeta.

### 3. Palabra de activación (Porcupine, opcional)
Porcupine detecta la palabra **dentro del móvil**: sin internet, sin pitidos y gastando poca batería.
1. Crea una cuenta en [console.picovoice.ai](https://console.picovoice.ai) y copia tu **AccessKey**.
2. Con eso ya funciona con la palabra incluida **"Jarvis"**.
3. Para usar una palabra propia en español (por ejemplo *"oye casa"*):
   - En la consola de Picovoice → *Porcupine* → idioma **Spanish** → escribe la frase → *Train*.
   - Descárgala para la plataforma **Web (WASM)**.
   - Renombra el archivo `.ppn` a `palabra.ppn` y ponlo en `public/porcupine/`.

Si no pones la clave, funciona igualmente con el reconocimiento de voz de Chrome escuchando todo el rato. Usa más batería y datos, y suena algún pitido.

### 4. Publicar en Vercel
1. Sube esta carpeta a un repositorio de GitHub e impórtalo en [vercel.com](https://vercel.com) → *Add New → Project*. No hace falta tocar la configuración de compilación.
2. En *Settings → Environment Variables* añade:

| Variable | Valor |
|---|---|
| `APP_TOKEN` | una contraseña larga que te inventes |
| `SUPABASE_URL` | la Project URL |
| `SUPABASE_SERVICE_KEY` | la clave service_role |
| `GEMINI_API_KEY` | la clave de Gemini |
| `GEMINI_MODELO_VISTA`, `GEMINI_MODELO_CHAT` | opcional: otro modelo (por defecto `gemini-flash-lite-latest` para todo, con `gemini-2.5-flash-lite` de reserva si está saturado; si Google retira uno, elige otro solo) |
| `PICOVOICE_ACCESS_KEY` | la AccessKey de Picovoice |
| `PALABRA_ACTIVACION` | tu palabra, si pusiste una propia (solo para mostrarla) |

3. *Deployments → Redeploy*. Tendrás una dirección del tipo `https://memoria-cuarto.vercel.app`.

### 5. El móvil del cuarto
1. Abre `https://TU-WEB.vercel.app/camara` en **Chrome**. Te pedirá el código (`APP_TOKEN`).
2. Pulsa **Empezar** y acepta los permisos de cámara y micrófono. La primera vez descarga el detector de personas (unos 12 MB, mejor con wifi) y después queda guardado.
3. **Marca las zonas:** pulsa **Zonas** y arrastra el dedo sobre la imagen para marcar cada mueble (*"la mesilla"*, *"el escritorio"*, *"la estantería"*). Así te dirá "en la mesilla" en vez de "arriba a la izquierda de la imagen". Pulsa **Terminar zonas**.
4. Menú ⋮ → *Añadir a pantalla de inicio*, para abrirlo como una app.
5. Déjalo **enchufado** y fijo, mirando a donde sueles dejar las cosas.
6. Ajustes de Android recomendados:
   - *Batería → Chrome → Sin restricciones*.
   - *Pantalla → Tiempo de espera* al máximo.
   - Botón **Pantalla negra** para la noche: sigue funcionando.

### 6. Tu móvil personal
Abre `https://TU-WEB.vercel.app/` y pregunta escribiendo o con el micrófono 🎤. Con 📷 le mandas una foto (para enseñarle algo o preguntarle por ella). Ahí ves también el diario y las preguntas de la cámara.

## Cómo se usa
Di la palabra → *pitido* → habla.

| Dices | Qué hace |
|---|---|
| *"¿Dónde está el móvil?"* / *"¿dónde he dejado el portátil?"* | Dónde y cuándo lo vio por última vez, y si sigue ahí. |
| *"He guardado el pasaporte en el primer cajón"* | Lo apunta (📝 en el diario). |
| *"Las gafas las dejo en la mesilla"* / *"esto es mi disco duro, lo guardo en el armario"* | Lo apunta. |
| *"¿Dónde está el pasaporte?"* | "Me dijiste hoy a las 18:30 que estaba en el primer cajón." |
| *"¿Qué ha cambiado hoy?"* | Los últimos cambios que ha visto. |
| *"¿Qué ves?"* / *"¿qué hay encima de la mesa?"* | Hace una foto en ese momento y te lo dice. |
| *"Aprende esto"* / *"aprende esto: mis llaves"* | Aprende el objeto que le pones delante. |
| *"¿Qué has visto nuevo?"* | Te pregunta por las cosas que no conoce. |

Con Gemini no hace falta decirlo exacto: *"¿has visto mi cartera?"*, *"¿y el cargador?"* o *"¿qué ha cambiado esta mañana?"* también valen.

## Probar en local
```bash
npm install
cp .env.example .env
npm run dev               # http://localhost:3000  y  http://localhost:3000/camara
```
Sin Supabase, todo se guarda en `data/*.json`. Para probar sin la Gemini real se puede apuntar `GEMINI_BASE_URL` a un servidor simulado. Así el servidor puede funcionar en un PC, una Raspberry Pi o en el propio móvil con Termux (`pkg install nodejs`).

> La cámara y el micrófono del navegador solo funcionan en `https://` o en `localhost`.

## Ajustes finos (`public/camara.js`, arriba del todo)

| Ajuste | Para qué |
|---|---|
| `UMBRAL_ZONA`, `UMBRAL_PIXEL` | Sensibilidad al movimiento (compara colores, no solo brillo). |
| `UMBRAL_FOTO` | Cuánto tiene que haber cambiado la imagen desde la última foto para gastar otra. |
| `QUIETO_MS`, `MIN_ENTRE_FOTOS_MS`, `RUTINA_MS` | Cuándo y cada cuánto mira (por defecto: 4 s quieto, 45 s entre fotos, 30 min de rutina). |
| `PAUSA_CUPO_MS` | Cuánto descansa si se acaba el cupo de Gemini. |
| `CONFIANZA` | Lo seguro que debe estar YOLO (detector de personas, y de objetos si no hay Gemini). |

Las instrucciones que recibe Gemini están en `api/observar.js` y `api/hablar.js` (en español, se pueden retocar).

## Límites
- Gemini a veces se equivoca o nombra el mismo objeto de dos formas; enseñarle tus objetos lo hace más constante.
- Cosas muy pequeñas lejos de la cámara (unas llaves en la otra punta) se ven peor. Cuanto más cerca esté de donde dejas las cosas, mejor.
- No ve en la oscuridad: a oscuras no apunta nada (para no creer que todo ha desaparecido).
- Lo que pasa mientras estás delante se apunta cuando te vas, no antes.
- La voz usa el reconocimiento de Chrome y las fotos van a Google: necesita internet.
- Supabase pausa los proyectos gratuitos que no se usan en una semana. Con la cámara funcionando no pasa.

## Archivos
```
api/observar.js    foto → Gemini: objetos, sitio, cambios y preguntas → diario
api/hablar.js      lo que dices (y foto opcional) → Gemini responde, apunta o aprende
api/diario.js      últimas observaciones
api/config.js      si hay Gemini y la clave de Picovoice, para el navegador
api/aprendidos.js  objetos que le has enseñado (descripción y foto)
api/desconocidos.js cosas nuevas que ha visto y te quiere preguntar
lib/gemini.js      conexión con Gemini (cambio de modelo, cupo, JSON)
lib/cerebro.js     reglas en español (plan B sin Gemini)
lib/store.js       Supabase o archivo local
public/camara.*    pantalla del móvil del cuarto (detección, zonas, voz, enseñar)
public/yolo.js     YOLO11n en el navegador: ¿hay alguien? (ONNX Runtime Web)
public/modelos/    el modelo yolo11n.onnx
public/objetos.js  objetos de YOLO (plan B) y sinónimos
public/index.html  pantalla para preguntar
public/porcupine/  aquí va tu palabra.ppn (opcional)
server.js          servidor local (lo mismo que Vercel)
supabase.sql       tablas (diario, objetos aprendidos, preguntas, fotos)
```
