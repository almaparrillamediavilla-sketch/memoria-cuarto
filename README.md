# Memoria del cuarto

Un móvil Android antiguo vigila tu habitación. Cuando algo cambia, Claude mira la foto y apunta en un diario qué objetos hay y dónde. Después le preguntas, por voz o desde tu móvil: *"oye casa… ¿dónde están mis llaves?"*.

También puedes **contarle y enseñarle cosas**: *"oye casa… mira, este es mi disco duro, lo guardo en el armario"*. Hace una foto en ese momento, lo apunta y a partir de ahí reconoce ese objeto por su nombre.

```
 Móvil del cuarto (Chrome)          Vercel                       Supabase
 ┌──────────────────────┐   foto   ┌──────────────────┐  texto  ┌──────────┐
 │ detecta movimiento   │ ───────▶ │ /api/observar    │ ──────▶ │ diario   │
 │ palabra (Porcupine)  │ voz+foto │ /api/hablar      │ ◀────── │          │
 │ responde hablando    │ ◀─────── │   (Claude)       │         └──────────┘
 └──────────────────────┘          └──────────────────┘
 Tu móvil ── /  (chat + "lo último que ha visto")
```

**Privacidad:** las fotos no se guardan nunca. Se envían a Claude para describirlas y se descartan. En el diario solo queda texto.

## Puesta en marcha (unos 20 minutos)

### 1. Clave de Claude
En [console.anthropic.com](https://console.anthropic.com) → *API Keys* → crea una clave. Añade algo de saldo (con 5 € hay para empezar).

### 2. Base de datos (Supabase, gratis)
1. Crea un proyecto en [supabase.com](https://supabase.com).
2. *SQL Editor* → pega el contenido de `supabase.sql` → *Run*.
3. *Project Settings → API*: copia la **Project URL** y la clave **service_role** (la secreta, no la `anon`).

### 3. Publicar en Vercel (gratis)
1. Sube esta carpeta a un repositorio de GitHub e impórtalo en [vercel.com](https://vercel.com) → *Add New → Project*. No hace falta tocar nada de la configuración de compilación.
2. En *Settings → Environment Variables* añade:

| Variable | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | la clave del paso 1 |
| `APP_TOKEN` | una contraseña larga que te inventes |
| `SUPABASE_URL` | la Project URL |
| `SUPABASE_SERVICE_KEY` | la clave service_role |

3. Para la palabra de activación (recomendado), añade también `PICOVOICE_ACCESS_KEY` (paso 3b).
4. *Deployments → Redeploy*. Tendrás una dirección del tipo `https://memoria-cuarto.vercel.app`.

### 3b. Palabra de activación con Porcupine (gratis)
Porcupine detecta la palabra **dentro del móvil**: sin internet, sin pitidos y gastando poca batería. Solo cuando la oye, se escucha tu frase.
1. Crea una cuenta en [console.picovoice.ai](https://console.picovoice.ai) y copia tu **AccessKey**. Ponla en Vercel como `PICOVOICE_ACCESS_KEY`.
2. Con eso ya funciona con la palabra incluida **"Jarvis"**.
3. Para usar una palabra propia en español (por ejemplo *"oye casa"*):
   - En la consola de Picovoice → *Porcupine* → idioma **Spanish** → escribe la frase → *Train*.
   - Descárgala para la plataforma **Web (WASM)**.
   - Renombra el archivo `.ppn` a `palabra.ppn` y ponlo en `public/porcupine/`.
   - Pon `PALABRA_ACTIVACION=oye casa` en Vercel, para que se muestre en pantalla.
   - Vuelve a publicar.

Sin `PICOVOICE_ACCESS_KEY` sigue funcionando con el plan B: el reconocimiento de voz de Chrome escuchando todo el rato. Usa más batería y datos, y suena algún pitido.

### 4. El móvil del cuarto
1. Abre `https://TU-WEB.vercel.app/camara` en **Chrome**. Te pedirá el código (`APP_TOKEN`).
2. Pulsa **Empezar**. Abajo verás qué palabra de activación está usando. Acepta los permisos de cámara y micrófono.
3. Menú ⋮ → *Añadir a pantalla de inicio*, para abrirlo como una app.
4. Déjalo **enchufado**, fijo (un soporte o pinza), mirando a la zona donde dejas las cosas.
5. Ajustes de Android recomendados:
   - *Batería → Chrome → Sin restricciones*.
   - *Pantalla → Tiempo de espera* al máximo (la web ya intenta mantenerla encendida).
   - Botón **Pantalla negra** para que no moleste por la noche: sigue funcionando.
   - Si el móvil lo permite, activa *Proteger batería / limitar carga al 85 %*.

### 5. Tu móvil personal
Abre `https://TU-WEB.vercel.app/` y pregunta escribiendo o con el micrófono 🎤. Ahí ves también el diario de lo último que ha visto. Funciona desde cualquier sitio.

## Cómo se usa
Di la palabra → *pitido* → habla. Puedes preguntar o contarle algo:

- **Preguntar:**
  - *"¿Dónde están mis llaves?"*
  - *"¿Qué ha cambiado hoy en el escritorio?"*
  - *"¿Dónde guardé el pasaporte?"*
- **Enseñar:** pon el objeto delante de la cámara y di *"mira, estos son los cascos de mi hermano, los dejo en la estantería"*. Hace una foto, lo apunta y a partir de ahí reconoce esos cascos por su nombre.
- **Contar:** *"he metido el pasaporte en la caja azul del armario"*. Útil para lo que va dentro de cajones o armarios, que la cámara no ve. También puedes escribirlo desde tu móvil.

Lo que le cuentas aparece en el diario con 📝.

## Cuánto cuesta
- Vercel y Supabase: gratis con este uso.
- Claude: solo se envía una foto cuando hay movimiento (como mucho una cada 30 s) o una cada 30 min si no pasa nada.
  - Con el modelo por defecto (`claude-opus-5-5`), unos **1-2 céntimos por foto**. Con unas 40-60 fotos al día, son **15-30 € al mes**.
  - Si quieres que sea casi gratis, pon `CLAUDE_MODEL=claude-haiku-5-5` en Vercel: unas 40 veces más barato, pero algo menos fino describiendo detalles.
  - Puedes poner un límite de gasto mensual en console.anthropic.com → *Limits*.

## Probar en local, sin gastar
```bash
npm install
cp .env.example .env      # rellena lo que quieras; DEMO=1 para no llamar a la IA
npm run dev               # http://localhost:3000  y  http://localhost:3000/camara
```
Sin Supabase, el diario se guarda en `data/diario.json`. Así el servidor también puede funcionar en un PC, una Raspberry Pi o en el propio móvil con Termux (`pkg install nodejs`).

> La cámara y el micrófono del navegador solo funcionan en `https://` o en `localhost`. Para usar el servidor local desde otro móvil hace falta HTTPS (por ejemplo, con Tailscale o cloudflared). Con Vercel no hay que hacer nada.

## Ajustes finos
En `public/camara.js`, arriba del todo:

| Ajuste | Para qué |
|---|---|
| `UMBRAL_ZONA`, `UMBRAL_PIXEL` | Sensibilidad al movimiento. Súbelos si salta con los cambios de luz. |
| `QUIETO_MS` | Cuánto espera a que la escena se quede quieta antes de hacer la foto. |
| `MIN_ENTRE_FOTOS_MS`, `RUTINA_MS` | Frecuencia máxima de fotos y foto de rutina. |

## Límites conocidos
- Después de la palabra, tu frase se transcribe con el reconocimiento de voz de Chrome, así que necesita internet.
- El plan gratuito de Picovoice es para uso personal y tiene límite de dispositivos activos. Para un móvil sobra.
- No ve lo que está fuera de plano ni dentro de cajones: para eso, cuéntaselo.
- Con poca luz, describe peor. Una lamparita tenue ayuda.

## Archivos
```
api/observar.js    recibe la foto → Claude la describe → se guarda el texto
api/hablar.js      lo que dices (+ foto del momento) → Claude responde o lo apunta
api/config.js      clave de Picovoice para el navegador
api/diario.js      últimas observaciones
lib/claude.js      instrucciones (prompts) para Claude y modo demo
lib/store.js       Supabase o archivo local
public/camara.*    pantalla del móvil del cuarto
public/index.html  pantalla para preguntar
public/vendor/     Porcupine (Apache-2.0)
public/porcupine/  modelos de Porcupine; aquí va tu palabra.ppn
server.js          servidor local (lo mismo que Vercel)
supabase.sql       tabla del diario
```
