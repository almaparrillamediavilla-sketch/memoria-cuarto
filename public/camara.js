import { $, api, hablar, Reconocimiento, normalizar } from "/comun.js";

// ---------- Ajustes ----------
const CADA_MS = 1000;               // cada cuánto se compara la imagen
const UMBRAL_PIXEL = 25;            // cuánto tiene que cambiar un píxel (0-255)
const UMBRAL_ZONA = 0.02;           // % de píxeles cambiados para contar como movimiento
const QUIETO_MS = 5000;             // espera a que la escena esté quieta antes de mirar
const MIN_ENTRE_FOTOS_MS = 30_000;  // no mandar más de una foto cada 30 s
const RUTINA_MS = 30 * 60_000;      // una foto cada 30 min aunque no pase nada
const ANCHO_FOTO = 1024;

const video = $("#video");
const peq = Object.assign(document.createElement("canvas"), { width: 64, height: 48 });
const ctxPeq = peq.getContext("2d", { willReadFrequently: true });
const grande = document.createElement("canvas");

let anterior = null, ultimoMovimiento = 0, pendiente = false, ultimoEnvio = 0, enviando = false;

$("#palabra").value = localStorage.getItem("palabra") || "oye casa";
$("#conVoz").checked = localStorage.getItem("conVoz") !== "0";

const cam = (texto, clase = "ok") => { $("#estadoCam").textContent = texto; $("#puntoCam").className = "punto " + clase; };
const voz = (texto, clase = "ok") => { $("#estadoVoz").textContent = texto; $("#puntoVoz").className = "punto " + clase; };

// ---------- Pantalla siempre encendida ----------
let bloqueo;
async function mantenerEncendida() {
  try { bloqueo = await navigator.wakeLock?.request("screen"); } catch {}
}
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && mantenerEncendida());

// ---------- Cámara y detección de movimiento ----------
async function iniciarCamara() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  cam("Vigilando");
  // Si Android corta la cámara (otra app, ahorro de energía…), se vuelve a abrir sola.
  stream.getVideoTracks()[0].onended = () => reabrirCamara();
  if (!iniciarCamara.yaArrancada) {
    iniciarCamara.yaArrancada = true;
    setInterval(comprobar, CADA_MS);
    setTimeout(() => mirar("inicio"), 2000);
  }
}

async function reabrirCamara() {
  cam("Cámara cortada, reintentando…", "alerta");
  anterior = null;
  try { await iniciarCamara(); }
  catch { setTimeout(reabrirCamara, 10_000); }
}

// Si la imagen se congela (vídeo parado), también se reabre.
let ultimoTiempoVideo = 0, congelado = 0;
setInterval(() => {
  if (!video.srcObject) return;
  congelado = video.currentTime === ultimoTiempoVideo ? congelado + 1 : 0;
  ultimoTiempoVideo = video.currentTime;
  if (congelado >= 3) { congelado = 0; video.srcObject.getTracks().forEach((t) => t.stop()); reabrirCamara(); }
}, 20_000);

function comprobar() {
  if (!video.videoWidth) return;
  ctxPeq.drawImage(video, 0, 0, 64, 48);
  const px = ctxPeq.getImageData(0, 0, 64, 48).data;
  const gris = new Uint8Array(64 * 48);
  for (let i = 0; i < gris.length; i++) gris[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;

  const ahora = Date.now();
  if (anterior) {
    let distintos = 0;
    for (let i = 0; i < gris.length; i++) if (Math.abs(gris[i] - anterior[i]) > UMBRAL_PIXEL) distintos++;
    if (distintos / gris.length > UMBRAL_ZONA) {
      ultimoMovimiento = ahora;
      pendiente = true;
      cam("Movimiento…", "escucha");
    }
  }
  anterior = gris;

  const quieto = ahora - ultimoMovimiento > QUIETO_MS;
  const puede = ahora - ultimoEnvio > MIN_ENTRE_FOTOS_MS;
  if (pendiente && quieto && puede) mirar("movimiento");
  else if (ahora - ultimoEnvio > RUTINA_MS) mirar("rutina");
  else if (!pendiente && !enviando) cam("Vigilando");
}

function capturar() {
  grande.width = ANCHO_FOTO;
  grande.height = Math.round(ANCHO_FOTO * video.videoHeight / video.videoWidth);
  grande.getContext("2d").drawImage(video, 0, 0, grande.width, grande.height);
  return grande.toDataURL("image/jpeg", 0.75);
}

async function mirar(motivo) {
  if (enviando || !video.videoWidth) return;
  enviando = true; pendiente = false; ultimoEnvio = Date.now();
  cam("Mirando…", "escucha");
  try {
    const r = await api("/api/observar", { imagen: capturar(), motivo });
    const hora = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    $("#ultimo").textContent = `${hora} · ${r.guardada ? "Apuntado" : "Sin cambios"} · ${r.resumen}`;
    cam("Vigilando");
  } catch (e) {
    $("#ultimo").textContent = "⚠️ " + e.message;
    cam("Error al enviar", "alerta");
  } finally {
    enviando = false;
  }
}

// ---------- Palabra de activación y voz ----------
// Con PICOVOICE_ACCESS_KEY: Porcupine detecta la palabra (sin internet, sin pitidos),
// y luego Chrome transcribe solo la frase que dices después.
// Sin ella: Chrome escucha todo el rato y busca la palabra en el texto (plan B).
let ctxAudio, nombrePalabra = "", ocupado = false, porcupine = null;
function pitido(frec = 880) {
  ctxAudio ??= new AudioContext();
  const o = ctxAudio.createOscillator(), g = ctxAudio.createGain();
  o.frequency.value = frec; g.gain.value = 0.15;
  o.connect(g).connect(ctxAudio.destination);
  o.start(); o.stop(ctxAudio.currentTime + 0.15);
}
const esperandoPalabra = () => voz(`Di "${nombrePalabra}"`);

async function iniciarVoz() {
  if (!Reconocimiento) return voz("Este navegador no reconoce voz (usa Chrome)", "alerta");
  let cfg = {};
  try { cfg = await api("/api/config"); } catch {}
  if (cfg.picovoiceKey && window.PorcupineWeb) {
    try { return await iniciarPorcupine(cfg); }
    catch (e) { console.error(e); var fallo = e.message; }
  }
  iniciarChrome();
  if (fallo) $("#modoVoz").textContent += ` · ⚠️ Porcupine no arrancó: ${fallo}`;
}

// --- Porcupine ---
async function iniciarPorcupine(cfg) {
  voz("Cargando palabra de activación…", "escucha");
  const propia = (await fetch("/porcupine/palabra.ppn", { method: "HEAD" })).ok;
  const palabra = propia
    ? { publicPath: "/porcupine/palabra.ppn", label: "propia", sensitivity: 0.6 }
    : { builtin: "Jarvis", sensitivity: 0.6 };
  const modelo = propia
    ? { publicPath: "/porcupine/porcupine_params_es.pv", customWritePath: "pv_es" }
    : { publicPath: "/porcupine/porcupine_params.pv", customWritePath: "pv_en" };
  nombrePalabra = propia ? (cfg.palabra || "tu palabra") : "Jarvis";
  porcupine = await PorcupineWeb.PorcupineWorker.create(cfg.picovoiceKey, [palabra], alDetectarPalabra, modelo, {
    // Si el motor da un error mientras escucha, se reengancha al micrófono.
    processErrorCallback: async (e) => {
      console.error(e);
      voz("Reiniciando escucha…", "alerta");
      try { await WebVoiceProcessor.WebVoiceProcessor.reset(); await WebVoiceProcessor.WebVoiceProcessor.subscribe(porcupine); esperandoPalabra(); } catch {}
    },
  });
  await WebVoiceProcessor.WebVoiceProcessor.subscribe(porcupine);
  $("#modoVoz").textContent = `Porcupine · palabra: ${nombrePalabra}`;
  esperandoPalabra();
}

async function alDetectarPalabra() {
  if (ocupado) return;
  ocupado = true;
  await WebVoiceProcessor.WebVoiceProcessor.unsubscribe(porcupine); // suelta el micro para Chrome
  pitido();
  voz("Te escucho…", "escucha");
  const texto = await escucharUnaFrase();
  if (texto) await hablarConAsistente(texto);
  else pitido(440);
  await WebVoiceProcessor.WebVoiceProcessor.subscribe(porcupine);
  esperandoPalabra();
  ocupado = false;
}

function escucharUnaFrase() {
  return new Promise((ok) => {
    const rec = new Reconocimiento();
    rec.lang = "es-ES";
    rec.continuous = false;
    rec.interimResults = false;
    let texto = "";
    const corte = setTimeout(() => rec.abort(), 12000);
    rec.onresult = (e) => (texto = e.results[0][0].transcript);
    rec.onend = () => { clearTimeout(corte); ok(texto.trim()); };
    rec.onerror = () => {};
    try { rec.start(); } catch { ok(""); }
  });
}

// --- Plan B: Chrome escuchando siempre ---
function iniciarChrome() {
  nombrePalabra = $("#palabra").value.trim() || "oye casa";
  const palabra = normalizar(nombrePalabra);
  $("#modoVoz").textContent = `Reconocimiento de Chrome · palabra: ${nombrePalabra}`;
  const rec = new Reconocimiento();
  rec.lang = "es-ES";
  rec.continuous = true;
  rec.interimResults = false;
  let escuchando = false, temporizador;

  rec.onresult = async (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal || ocupado) continue;
      const original = e.results[i][0].transcript;
      const dicho = normalizar(original);
      let frase = null;
      if (escuchando) frase = original;
      else {
        const pos = dicho.indexOf(palabra);
        if (pos < 0) continue;
        const resto = dicho.slice(pos + palabra.length).trim();
        if (resto.split(" ").length >= 2) frase = resto;
        else {
          escuchando = true;
          pitido();
          voz("Te escucho…", "escucha");
          clearTimeout(temporizador);
          temporizador = setTimeout(() => { escuchando = false; esperandoPalabra(); }, 8000);
          continue;
        }
      }
      clearTimeout(temporizador);
      escuchando = false;
      ocupado = true;
      rec.stop();
      await hablarConAsistente(frase);
      ocupado = false;
      esperandoPalabra();
      try { rec.start(); } catch {}
    }
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") voz("Sin permiso de micrófono", "alerta");
  };
  // Chrome corta la escucha cada cierto tiempo: se vuelve a lanzar.
  rec.onend = () => { if (!ocupado) setTimeout(() => { try { rec.start(); } catch {} }, 300); };
  esperandoPalabra();
  rec.start();
}

// --- Hablar con el asistente (pregunta o algo que le cuentas/enseñas) ---
async function hablarConAsistente(texto) {
  pitido(660);
  voz("Pensando…", "escucha");
  $("#respuesta").textContent = `«${texto}»`;
  let respuesta;
  try {
    const imagen = video.videoWidth ? capturar() : undefined; // por si le estás enseñando algo
    const r = await api("/api/hablar", { texto, imagen });
    respuesta = r.respuesta;
    if (r.tipo === "nota") $("#ultimo").textContent = "📝 Apuntado lo que me has contado";
  } catch (e) {
    respuesta = "Lo siento, no he podido contestar. " + e.message;
  }
  $("#respuesta").textContent = `«${texto}»\n\n${respuesta}`;
  voz("Hablando…", "escucha");
  await hablar(respuesta);
}

// ---------- Arranque ----------
$("#empezar").onclick = async () => {
  localStorage.setItem("palabra", $("#palabra").value.trim());
  localStorage.setItem("conVoz", $("#conVoz").checked ? "1" : "0");
  $("#empezar").disabled = true;
  try {
    await mantenerEncendida();
    await iniciarCamara();
    $("#fotoYa").disabled = $("#apagarPantalla").disabled = false;
    $("#config").hidden = true;
  } catch (e) {
    cam("No hay acceso a la cámara: " + e.message, "alerta");
    $("#empezar").disabled = false;
    return;
  }
  if ($("#conVoz").checked) {
    pitido(); // desbloquea el audio con el toque del usuario
    iniciarVoz();
  }
};
$("#fotoYa").onclick = () => mirar("manual");
$("#apagarPantalla").onclick = () => ($("#negro").style.display = "flex");
$("#negro").onclick = () => ($("#negro").style.display = "none");
