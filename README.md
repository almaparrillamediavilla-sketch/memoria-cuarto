# Memoria del cuarto

Un móvil Android antiguo vigila tu habitación. Cuando algo cambia, Claude mira la foto y apunta en un diario qué objetos hay y dónde. Después le preguntas, por voz o desde tu móvil: *"oye casa, ¿dónde están mis llaves?"*.

```
 Móvil del cuarto (Chrome)          Vercel                       Supabase
 ┌──────────────────────┐   foto   ┌──────────────────┐  texto  ┌──────────┐
 │ detecta movimiento   │ ───────▶ │ /api/observar    │ ──────▶ │ diario   │
 │ palabra "oye casa"   │ pregunta │ /api/preguntar   │ ◀────── │          │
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

3. *Deployments → Redeploy*. Tendrás una dirección del tipo `https://memoria-cuarto.vercel.app`.

### 4. El móvil del cuarto
1. Abre `https://TU-WEB.vercel.app/camara` en **Chrome**. Te pedirá el código (`APP_TOKEN`).
2. Elige la palabra de activación (por defecto *"oye casa"*) y pulsa **Empezar**. Acepta los permisos de cámara y micrófono.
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
- **"Oye casa, ¿dónde están mis llaves?"**: del tirón.
- O **"oye casa"** → *pitido* → **"¿dónde dejé las gafas?"**.
- **"Oye casa, ¿qué ha cambiado hoy en el escritorio?"**
- **"Oye casa, ¿en qué cajón metí el pasaporte?"**: no ve dentro de los cajones, pero sí apunta en cuál metiste algo.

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
- La palabra de activación usa el reconocimiento de voz de Chrome. Necesita internet y en algunos móviles suena un pequeño pitido cada vez que se reinicia la escucha. Si molesta, la mejora es [Porcupine](https://picovoice.ai/platform/porcupine/), que detecta la palabra sin internet y permite crear palabras propias.
- No ve lo que está fuera de plano ni dentro de cajones o armarios.
- Con poca luz, describe peor. Una lamparita tenue ayuda.

## Archivos
```
api/observar.js    recibe la foto → Claude la describe → se guarda el texto
api/preguntar.js   pregunta + diario → Claude responde
api/diario.js      últimas observaciones
lib/claude.js      instrucciones (prompts) para Claude y modo demo
lib/store.js       Supabase o archivo local
public/camara.*    pantalla del móvil del cuarto
public/index.html  pantalla para preguntar
server.js          servidor local (lo mismo que Vercel)
supabase.sql       tabla del diario
```
