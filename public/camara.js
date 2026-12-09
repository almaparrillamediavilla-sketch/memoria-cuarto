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
  setInterval(comprobar, CADA_MS);
  setTimeout(() => mirar("inicio"), 2000);
}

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

async function mirar(motivo) {
  if (enviando || !video.videoWidth) return;
  enviando = true; pendiente = false; ultimoEnvio = Date.now();
  cam("Mirando…", "escucha");
  try {
    grande.width = ANCHO_FOTO;
    grande.height = Math.round(ANCHO_FOTO * video.videoHeight / video.videoWidth);
    grande.getContext("2d").drawImage(video, 0, 0, grande.width, grande.height);
    const imagen = grande.toDataURL("image/jpeg", 0.75);
    const r = await api("/api/observar", { imagen, motivo });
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

// ---------- Palabra de activación y preguntas por voz ----------
let rec, estado = "apagado", temporizador;
let ctxAudio;
function pitido(frec = 880) {
  ctxAudio ??= new AudioContext();
  const o = ctxAudio.createOscillator(), g = ctxAudio.createGain();
  o.frequency.value = frec; g.gain.value = 0.15;
  o.connect(g).connect(ctxAudio.destination);
  o.start(); o.stop(ctxAudio.currentTime + 0.15);
}

function iniciarVoz() {
  if (!Reconocimiento) return voz("Este navegador no reconoce voz (usa Chrome)", "alerta");
  const palabra = normalizar($("#palabra").value || "oye casa");
  rec = new Reconocimiento();
  rec.lang = "es-ES";
  rec.continuous = true;
  rec.interimResults = false;

  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal) continue;
      const dicho = normalizar(e.results[i][0].transcript);
      if (estado === "esperando") {
        const pos = dicho.indexOf(palabra);
        if (pos < 0) continue;
        const resto = dicho.slice(pos + palabra.length).trim();
        if (resto.split(" ").length >= 2) return preguntar(resto);
        estado = "escuchando";
        pitido();
        voz("Te escucho…", "escucha");
        clearTimeout(temporizador);
        temporizador = setTimeout(() => { estado = "esperando"; voz(`Di "${$("#palabra").value}"`); }, 8000);
      } else if (estado === "escuchando" && dicho) {
        clearTimeout(temporizador);
        return preguntar(dicho);
      }
    }
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      estado = "apagado";
      voz("Sin permiso de micrófono", "alerta");
    }
  };
  // Chrome corta el reconocimiento cada cierto tiempo: lo volvemos a lanzar.
  rec.onend = () => {
    if (estado === "esperando" || estado === "escuchando") setTimeout(() => { try { rec.start(); } catch {} }, 300);
  };
  estado = "esperando";
  voz(`Di "${$("#palabra").value}"`);
  rec.start();
}

async function preguntar(texto) {
  estado = "pensando";
  try { rec.stop(); } catch {}
  pitido(660);
  voz("Pensando…", "escucha");
  $("#respuesta").textContent = `«${texto}»`;
  let respuesta;
  try {
    ({ respuesta } = await api("/api/preguntar", { pregunta: texto }));
  } catch (e) {
    respuesta = "Lo siento, no he podido contestar. " + e.message;
  }
  $("#respuesta").textContent = `«${texto}»\n\n${respuesta}`;
  estado = "hablando";
  voz("Hablando…", "escucha");
  await hablar(respuesta);
  estado = "esperando";
  voz(`Di "${$("#palabra").value}"`);
  try { rec.start(); } catch {}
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
