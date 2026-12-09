import { $, api, hablar, Reconocimiento, normalizar, aJpeg, cajaAPixeles, recortarCaja, conRecuadro } from "/comun.js";
import { OBJETOS } from "/objetos.js";
import * as Y from "/yolo.js";

// Cómo funciona:
//  - El móvil compara imágenes pequeñas cada segundo para notar movimiento (gratis, sin internet).
//  - Cuando la escena se queda quieta después de moverse algo, hace una foto y se la manda a Gemini,
//    que dice qué objetos hay, dónde están y qué ha cambiado. Así se gasta poco cupo gratuito.
//  - YOLO (en el propio móvil) solo sirve para no hacer fotos mientras haya alguien delante.
//    Sin GEMINI_API_KEY, YOLO hace también de detector de objetos (más torpe).

// ---------- Ajustes ----------
const CADA_MS = 1000;               // cada cuánto se compara la imagen
const UMBRAL_PIXEL = 30;            // cuánto tiene que cambiar un color de un píxel (0-255)
const UMBRAL_ZONA = 0.02;           // % de píxeles cambiados para contar como movimiento
const UMBRAL_FOTO = 0.012;          // % de la imagen que tiene que haber cambiado desde la última foto para mandar otra
const QUIETO_MS = 4000;             // espera a que la escena esté quieta antes de mirar
const MIN_ENTRE_FOTOS_MS = 45_000;  // como mucho una foto a Gemini cada 45 s (cupo gratuito)
const REINTENTO_PERSONA_MS = 10_000;// si hay alguien delante, vuelve a comprobar a los 10 s
const RUTINA_MS = 30 * 60_000;      // una foto cada 30 min aunque no pase nada
const PAUSA_CUPO_MS = 20 * 60_000;  // si se acaba el cupo de Gemini, descansa 20 min
const CONFIANZA = 0.5;              // seguridad mínima de YOLO (0-1)

const video = $("#video");
const peq = Object.assign(document.createElement("canvas"), { width: 64, height: 48 });
const ctxPeq = peq.getContext("2d", { willReadFrequently: true });
const capa = $("#capa");
const ctxCapa = capa.getContext("2d");
let detector = null, gemini = false;

let anterior = null, ultimoMovimiento = 0, pendiente = false, ultimoEnvio = 0, enviando = false, aprendiendo = false;
let grisUltimaFoto = null;   // la escena (en pequeño) en la última foto enviada
let pausaHasta = 0;          // sin cupo de Gemini hasta…
let ultimosObjetos = [];     // lo que dijo Gemini en la última foto, para dibujarlo
const historial = [];        // la conversación reciente, para que entienda "¿y el otro?"
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

$("#palabra").value = localStorage.getItem("palabra") || "oye casa";
$("#conVoz").checked = localStorage.getItem("conVoz") !== "0";

const cam = (texto, clase = "ok") => { $("#estadoCam").textContent = texto; $("#puntoCam").className = "punto " + clase; };
const voz = (texto, clase = "ok") => { $("#estadoVoz").textContent = texto; $("#puntoVoz").className = "punto " + clase; };

// ---------- Pantalla siempre encendida ----------
async function mantenerEncendida() {
  try { await navigator.wakeLock?.request("screen"); } catch {}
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
    if (!gemini) bucleDirecto();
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

// La imagen en pequeño (64×48) y en color: así también nota una caja roja sobre una mesa marrón,
// que en gris se verían casi iguales.
function leerGris() {
  ctxPeq.drawImage(video, 0, 0, 64, 48);
  const px = ctxPeq.getImageData(0, 0, 64, 48).data;
  const rgb = new Uint8Array(64 * 48 * 3);
  for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
  return rgb;
}
function diferencia(a, b) {
  let distintos = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > UMBRAL_PIXEL) distintos++;
  }
  return distintos / (a.length / 3);
}

function comprobar() {
  if (!video.videoWidth || aprendiendo) return;
  const gris = leerGris();
  const ahora = Date.now();
  if (anterior && diferencia(gris, anterior) > UMBRAL_ZONA) {
    ultimoMovimiento = ahora;
    pendiente = true;
    cam("Movimiento…", "escucha");
  }
  anterior = gris;
  if (enviando) return;
  if (ahora < pausaHasta) return cam(`Sin cupo de Gemini: descanso hasta las ${new Date(pausaHasta).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`, "alerta");

  const quieto = ahora - ultimoMovimiento > QUIETO_MS;
  const puede = ahora - ultimoEnvio > MIN_ENTRE_FOTOS_MS;
  if (!ultimoEnvio) mirar("inicio");
  else if (pendiente && quieto && puede) mirar("movimiento");
  else if (ahora - ultimoEnvio > RUTINA_MS) mirar("rutina");
  else if (!pendiente) cam("Vigilando");
  else if (quieto) cam(`Esperando para mirar (${Math.ceil((MIN_ENTRE_FOTOS_MS - (ahora - ultimoEnvio)) / 1000)} s)…`, "escucha");
}

// ---------- YOLO en el móvil: ¿hay alguien? (y, sin Gemini, qué objetos hay) ----------
async function cargarDetector() {
  cam("Cargando detector de personas (YOLO)…", "escucha");
  // YOLO11n (10 MB) se descarga la primera vez y queda en caché.
  await Y.cargarYolo();
  detector = { detect: Y.detectar };
}

// Zonas que dibujas sobre la imagen: [{ nombre: "la mesilla", x, y, w, h }] en proporción 0-1
const zonas = () => JSON.parse(localStorage.getItem("zonas") || "[]");

function ubicacion(caja) {
  const [x, y, w, h] = caja;
  const cx = (x + w / 2) / video.videoWidth, cy = (y + h / 2) / video.videoHeight;
  const dentro = zonas().filter((z) => cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h)
    .sort((a, b) => a.w * a.h - b.w * b.h);
  if (dentro.length) return `en ${dentro[0].nombre}`;
  const v = cy < 0.34 ? "arriba" : cy > 0.66 ? "abajo" : "";
  const hz = cx < 0.34 ? "a la izquierda" : cx > 0.66 ? "a la derecha" : "";
  return v || hz ? `${v}${v && hz ? " " : ""}${hz} de la imagen` : "en el centro de la imagen";
}

const solape = ([ax, ay, aw, ah], [bx, by, bw, bh]) => {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), h = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  return w > 0 && h > 0 ? (w * h) / (aw * ah) : 0;
};

async function detectarUnaVez() {
  const crudo = await detector.detect(video, 40, 0.25);
  const personas = crudo.filter((d) => d.class === "person" && d.score >= 0.4).map((d) => d.bbox);
  const objetos = crudo
    .filter((d) => d.score >= CONFIANZA && OBJETOS[d.class] && !personas.some((p) => solape(d.bbox, p) > 0.5))
    .map((d) => ({ nombre: OBJETOS[d.class], ubicacion: ubicacion(d.bbox), bbox: d.bbox }));
  return { personas, objetos };
}

// Sin Gemini: mira 3 veces y se queda con lo que aparece al menos 2 veces.
async function detectarEstable() {
  const vistas = [];
  for (let i = 0; i < 3; i++) { vistas.push((await detectarUnaVez()).objetos); await esperar(400); }
  const cuenta = new Map();
  for (const v of vistas) for (const k of new Set(v.map((o) => o.nombre + "|" + o.ubicacion))) cuenta.set(k, (cuenta.get(k) || 0) + 1);
  return [...cuenta].filter(([, n]) => n >= 2).map(([k]) => {
    const [nombre, ubic] = k.split("|");
    return vistas.at(-1).find((o) => o.nombre === nombre && o.ubicacion === ubic) || { nombre, ubicacion: ubic, bbox: null };
  });
}

function dibujar(objetos = ultimosObjetos) {
  capa.width = video.videoWidth || 640; capa.height = video.videoHeight || 480;
  ctxCapa.clearRect(0, 0, capa.width, capa.height);
  ctxCapa.lineWidth = Math.max(2, capa.width / 300);
  ctxCapa.font = `${Math.max(14, capa.width / 40)}px system-ui`;
  for (const z of zonas()) {
    ctxCapa.strokeStyle = "#ffb86b"; ctxCapa.setLineDash([8, 6]);
    ctxCapa.strokeRect(z.x * capa.width, z.y * capa.height, z.w * capa.width, z.h * capa.height);
    ctxCapa.fillStyle = "#ffb86b"; ctxCapa.fillText(z.nombre, z.x * capa.width + 6, z.y * capa.height + 20);
  }
  ctxCapa.setLineDash([]);
  for (const o of objetos) {
    if (!o.bbox) continue;
    const [x, y, w, h] = o.bbox;
    const color = o.nuevo ? "#ff7ca8" : gemini ? "#6ee7a8" : "#7cc4ff";
    ctxCapa.strokeStyle = color; ctxCapa.strokeRect(x, y, w, h);
    ctxCapa.fillStyle = color; ctxCapa.fillText(o.nombre, x + 4, Math.max(y + 18, y + h - 6));
  }
}

// Sin Gemini: recuadros en directo de YOLO (solo dibuja).
async function bucleDirecto() {
  for (;;) {
    const t0 = performance.now();
    const visible = document.visibilityState === "visible" && $("#negro").style.display !== "flex";
    if (detector && video.videoWidth && visible && !enviando && !aprendiendo && !dibujandoZona) {
      try {
        const { objetos } = await detectarUnaVez();
        if (!enviando && !aprendiendo) dibujar(objetos);
        $("#directo").textContent = `● En directo · ${objetos.length} objeto(s) · ${Math.round(performance.now() - t0)} ms por imagen`;
      } catch (e) { console.warn(e); }
    }
    await esperar(Math.max(250, 1000 - (performance.now() - t0)));
  }
}

// ---------- Mirar: foto → Gemini ----------
async function mirar(motivo) {
  if (enviando || aprendiendo || !video.videoWidth || !detector || dibujandoZona) return;
  if (Date.now() < pausaHasta && motivo !== "manual") return;
  enviando = true;
  const hora = () => new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  try {
    if (!gemini) return await mirarSinGemini(motivo);
    // Nunca se manda una foto con alguien delante (salvo que pulses "Mirar ahora").
    if (motivo !== "manual") {
      const { personas } = await detectarUnaVez();
      if (personas.length) {
        ultimoEnvio = Date.now() - MIN_ENTRE_FOTOS_MS + REINTENTO_PERSONA_MS;
        pendiente = true;
        return cam("Hay alguien delante: haré la foto cuando se vaya", "escucha");
      }
    }
    const gris = leerGris();
    // ¿Ha cambiado algo de verdad desde la última foto? Si no, no se gasta cupo.
    if (motivo === "movimiento" && grisUltimaFoto && diferencia(gris, grisUltimaFoto) < UMBRAL_FOTO) {
      pendiente = false;
      $("#ultimo").textContent = `${hora()} · Se movió algo pero todo ha quedado igual`;
      return cam("Vigilando");
    }
    pendiente = false; ultimoEnvio = Date.now();
    cam("Mirando con Gemini…", "escucha");
    const W = video.videoWidth, H = video.videoHeight;
    const foto = aJpeg(video, 1024, 0.75), miniatura = aJpeg(video, 480, 0.6);
    let r;
    try {
      r = await api("/api/observar", { motivo, foto, miniatura, zonas: zonas() });
    } catch (e) {
      if (/cupo/i.test(e.message)) pausaHasta = Date.now() + PAUSA_CUPO_MS;
      throw e;
    }
    grisUltimaFoto = gris;
    ultimosObjetos = (r.objetos || []).map((o) => ({ ...o, bbox: o.caja ? cajaAPixeles(o.caja, W, H) : null }));
    dibujar();
    $("#ultimo").textContent = `${hora()} · ${r.oscuro ? "Está muy oscuro, no veo bien" : r.guardada ? "Apuntado" : "Sin cambios"} · ${r.resumen}` +
      (r.cambios?.length ? `\nCambios: ${r.cambios.join(" · ")}` : "") + (r.pregunta ? "\n❓ He visto algo nuevo: te preguntaré." : "");
    $("#directo").textContent = `${ultimosObjetos.length} objeto(s) en la última foto`;
    cam("Vigilando");
  } catch (e) {
    $("#ultimo").textContent = "⚠️ " + e.message;
    cam("Error", "alerta");
  } finally {
    enviando = false;
  }
}

async function mirarSinGemini(motivo) {
  pendiente = false; ultimoEnvio = Date.now();
  cam("Mirando…", "escucha");
  const objetos = await detectarEstable();
  dibujar(objetos);
  const r = await api("/api/observar", { motivo, objetos: objetos.map(({ nombre, ubicacion }) => ({ nombre, ubicacion })) });
  $("#ultimo").textContent = `${new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} · ${r.guardada ? "Apuntado" : "Sin cambios"} · ${r.resumen}`;
  cam("Vigilando");
}

async function cargarConocidos() {
  try {
    const { objetos } = await api("/api/aprendidos");
    $("#conocidos").textContent = objetos.length ? `Objetos que me has enseñado: ${objetos.map((o) => o.nombre).join(", ")}` : "";
  } catch (e) { console.warn(e); }
}

// ---------- Zonas: arrastra un rectángulo sobre la imagen y ponle nombre ----------
let dibujandoZona = false, inicioZona = null;
function puntoRelativo(e) {
  const r = capa.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
}
$("#zonasBtn").onclick = () => {
  dibujandoZona = !dibujandoZona;
  $("#zonasBtn").textContent = dibujandoZona ? "Terminar zonas" : "Zonas";
  $("#ayudaZonas").hidden = !dibujandoZona;
  capa.style.pointerEvents = dibujandoZona ? "auto" : "none";
  dibujar();
};
$("#borrarZonas").onclick = () => { if (confirm("¿Borrar todas las zonas?")) { localStorage.removeItem("zonas"); dibujar(); } };
capa.addEventListener("pointerdown", (e) => { if (dibujandoZona) inicioZona = puntoRelativo(e); });
capa.addEventListener("pointermove", (e) => {
  if (!inicioZona) return;
  const p = puntoRelativo(e);
  dibujar();
  ctxCapa.strokeStyle = "#ffb86b";
  ctxCapa.strokeRect(inicioZona.x * capa.width, inicioZona.y * capa.height, (p.x - inicioZona.x) * capa.width, (p.y - inicioZona.y) * capa.height);
});
capa.addEventListener("pointerup", (e) => {
  if (!inicioZona) return;
  const p = puntoRelativo(e), a = inicioZona;
  inicioZona = null;
  const z = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) };
  if (z.w < 0.03 || z.h < 0.03) return dibujar();
  let nombre = prompt('Nombre de la zona, con artículo (p. ej. "la mesilla", "el escritorio"):');
  if (nombre?.trim()) localStorage.setItem("zonas", JSON.stringify([...zonas(), { nombre: nombre.trim(), ...z }]));
  dibujar();
});
// ---------- Palabra de activación y voz ----------
// Con PICOVOICE_ACCESS_KEY: Porcupine detecta la palabra (sin internet, sin pitidos),
// y luego Chrome transcribe solo la frase que dices después.
// Sin ella: Chrome escucha todo el rato y busca la palabra en el texto (plan B).
let ctxAudio, nombrePalabra = "", ocupado = false, porcupine = null, recPrincipal = null;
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
const MODELOS_PV = "https://raw.githubusercontent.com/Picovoice/porcupine/v4.0/lib/common";

async function iniciarPorcupine(cfg) {
  voz("Cargando palabra de activación…", "escucha");
  const propia = (await fetch("/porcupine/palabra.ppn", { method: "HEAD" })).ok;
  const palabra = propia
    ? { publicPath: "/porcupine/palabra.ppn", label: "propia", sensitivity: 0.6 }
    : { builtin: "Jarvis", sensitivity: 0.6 };
  const modelo = propia
    ? { publicPath: `${MODELOS_PV}/porcupine_params_es.pv`, customWritePath: "pv_es" }
    : { publicPath: `${MODELOS_PV}/porcupine_params.pv`, customWritePath: "pv_en" };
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
  const rec = (recPrincipal = new Reconocimiento());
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
// --- Hablar con el asistente (pregunta, algo que le cuentas o le enseñas) ---
// Solo se manda una foto nueva si la pregunta habla de lo que se ve ahora ("¿qué hay en la mesa?", "mira esto").
const MIRA_AHORA = /\b(ves|veo|mira|miras|mirame|ahora mismo|esto|esta|este|estos|estas|aqui|que hay|hay algo)\b/;

async function hablarConAsistente(texto) {
  const t = normalizar(texto);
  if (/^(aprende|aprender|memoriza|ensena|enseno|te enseno|te voy a ensenar)\b/.test(t)) return ensenar(quitarDelante(texto));
  if (/que has visto (de )?nuevo|cosas nuevas|que no conoces|tienes (alguna )?pregunta|preguntame/.test(t)) return preguntarPendientes(3, true);
  pitido(660);
  voz("Pensando…", "escucha");
  $("#respuesta").textContent = `«${texto}»`;
  let respuesta;
  try {
    const cuerpo = { texto, historial };
    if (gemini && MIRA_AHORA.test(t) && video.videoWidth) {
      cuerpo.foto = aJpeg(video, 1024, 0.75);
      cuerpo.miniatura = aJpeg(video, 320, 0.8, centro(0.7));
    }
    const r = await api("/api/hablar", cuerpo);
    respuesta = r.respuesta + (r.aviso ? ` (${r.aviso})` : "");
    if (r.tipo === "nota") $("#ultimo").textContent = "📝 Apuntado lo que me has contado";
    if (r.aprendidos?.length || r.olvidados?.length) cargarConocidos();
    historial.push({ texto }, { yo: true, texto: r.respuesta });
    historial.splice(0, historial.length - 6);
  } catch (e) {
    respuesta = "Lo siento, no he podido contestar. " + e.message;
  }
  $("#respuesta").textContent = `«${texto}»\n\n${respuesta}`;
  voz("Hablando…", "escucha");
  await hablar(respuesta);
  await preguntarPendientes(1, false); // aprovecha para preguntarte algo nuevo que haya visto
}

// ---------- Conversaciones: enseñar objetos y contestar sus dudas ----------
async function decir(texto) {
  $("#respuesta").textContent = texto;
  voz("Hablando…", "escucha");
  await hablar(texto);
}
async function preguntar(texto) {
  await decir(texto);
  pitido();
  voz("Te escucho…", "escucha");
  await esperar(250);
  const resp = await escucharUnaFrase();
  if (resp) $("#respuesta").textContent = `${texto}\n\n«${resp}»`;
  return resp;
}

// Quita las palabras de relleno del principio: "se llama mis llaves" → "mis llaves"
const RELLENO = new Set("aprende aprender memoriza ensena enseno te voy a esto este objeto cosa que es son se llama llamo llamalo como pues vale bueno".split(" "));
function quitarDelante(texto) {
  const pal = (texto || "").replace(/[¿?¡!.,;:«»"]/g, " ").split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < pal.length && RELLENO.has(normalizar(pal[i]))) i++;
  return pal.slice(i).join(" ").toLowerCase().slice(0, 40);
}

// Un cuadrado en el centro de la imagen (fracción f del lado corto)
function centro(f) {
  const W = video.videoWidth, H = video.videoHeight, l = Math.min(W, H) * f;
  return [(W - l) / 2, (H - l) / 2, l, l];
}

async function ensenar(nombre = "") {
  if (!gemini) return decir("Para enseñarme objetos necesito Gemini. Pon la clave GEMINI_API_KEY en Vercel.");
  aprendiendo = true;
  try {
    await decir("Pon el objeto delante de la cámara, bien cerca, y déjalo quieto un momento.");
    await esperar(1500);
    voz("Mirando el objeto…", "escucha");
    const foto = aJpeg(video, 1024, 0.8), miniatura = aJpeg(video, 320, 0.8, centro(0.8));
    const visto = await api("/api/aprendidos", { analizar: foto });
    if (!nombre) {
      const resp = await preguntar(`Veo ${visto.descripcion || "un objeto"}.${visto.texto ? ` Pone «${visto.texto}».` : ""} ` +
        (visto.nombre ? `¿Lo llamo ${visto.nombre}? Di «sí», o dime cómo se llama.` : "¿Cómo se llama?"));
      const n = normalizar(resp);
      if (visto.nombre && /^(si|vale|eso|asi|ese|perfecto|correcto|claro)\b/.test(n)) nombre = visto.nombre;
      else nombre = quitarDelante(resp.replace(/^\s*no[,\s]+/i, ""));
      if (/^(si|no|vale|ok|bueno|eso|nada)$/.test(normalizar(nombre))) nombre = quitarDelante(await preguntar("Dime solo el nombre, por ejemplo: mis llaves."));
    }
    if (!nombre) return decir("No te he entendido el nombre. Lo dejamos para otro momento.");
    const r = await api("/api/aprendidos", { nombre, descripcion: visto.descripcion, texto: visto.texto, foto: miniatura });
    await cargarConocidos();
    await decir(`¡Aprendido! Ya sé cómo es ${r.nombre}. Cuando lo vea por la habitación me acordaré de dónde está.`);
  } catch (e) {
    await decir("Algo ha fallado al aprender: " + e.message);
  } finally {
    aprendiendo = false;
    anterior = null;
  }
}

let ultimaPregunta = 0;

// Te pregunta por las cosas nuevas que ha visto. Sin pedírselo, como mucho una vez cada 10 minutos.
async function preguntarPendientes(max = 1, explicito = false) {
  if (!explicito && Date.now() - ultimaPregunta < 10 * 60_000) return;
  let pendientes = [];
  try { ({ pendientes } = await api("/api/desconocidos")); } catch { return; }
  if (!pendientes.length) { if (explicito) await decir("No tengo nada nuevo que preguntarte."); return; }
  ultimaPregunta = Date.now();
  try {
    for (const p of pendientes.slice(0, max)) {
      $("#duda").hidden = false;
      $("#dudaImg").src = p.recorte ? await conRecuadro(p.recorte, p.caja) : "";
      const inicio = explicito ? "" : "Por cierto, ";
      let texto = p.pregunta || `He visto algo nuevo ${p.ubicacion || ""}. ¿Qué es?`;
      if (p.sugerencia) texto += ` ¿Es ${p.sugerencia}?`;
      if (inicio) texto = texto[0].toLowerCase() + texto.slice(1);
      let resp = await preguntar(`${inicio}${texto} Te lo enseño en pantalla. Si no es nada, di «nada».`);
      let n = normalizar(resp), respuesta = null;
      if (!n) { await decir("Vale, te lo pregunto en otro momento."); break; }
      if (/^(olvidalo|da igual|ignoralo|dejalo|paso)\b/.test(n)) respuesta = "__ignorar__";
      else if (/^(nada|no es nada|no hay nada|nada importante)\b/.test(n)) respuesta = "__nada__";
      else if (p.sugerencia && /^(si|eso es|correcto|exacto|efectivamente)\b/.test(n)) respuesta = p.sugerencia;
      else if (/^no\b/.test(n) && n.split(" ").length <= 2) {
        resp = await preguntar("¿Qué es entonces?");
        n = normalizar(resp);
        respuesta = !n ? null : /^(nada|no es nada)\b/.test(n) ? "__nada__" : quitarDelante(resp);
      } else respuesta = quitarDelante(resp.replace(/^\s*no[,\s]+/i, ""));
      if (!respuesta) break;
      const recorte = respuesta.startsWith("__") ? null : await recortarCaja(p.recorte, p.caja).catch(() => null);
      const r = await api("/api/desconocidos", { id: p.id, respuesta, recorte });
      if (!respuesta.startsWith("__")) await cargarConocidos();
      await decir(r.mensaje);
    }
  } finally {
    $("#duda").hidden = true;
  }
}

// Para los botones: libera el micrófono de la palabra de activación mientras dura la conversación.
async function conMicro(fn) {
  if (ocupado) return;
  ocupado = true;
  try {
    if (porcupine) await WebVoiceProcessor.WebVoiceProcessor.unsubscribe(porcupine);
    else if (recPrincipal) recPrincipal.stop();
    await esperar(300);
    await fn();
  } finally {
    if (porcupine) await WebVoiceProcessor.WebVoiceProcessor.subscribe(porcupine);
    ocupado = false;
    if (recPrincipal) try { recPrincipal.start(); } catch {}
    if (nombrePalabra) esperandoPalabra(); else voz("Voz apagada", "");
  }
}

// ---------- Arranque ----------
$("#empezar").onclick = async () => {
  localStorage.setItem("palabra", $("#palabra").value.trim());
  localStorage.setItem("conVoz", $("#conVoz").checked ? "1" : "0");
  $("#empezar").disabled = true;
  try {
    await mantenerEncendida();
    try { gemini = (await api("/api/config")).gemini; } catch (e) { if (/Código/.test(e.message)) throw e; }
    $("#modoVista").textContent = gemini
      ? "👁️ Vista: Gemini (hace una foto cuando algo cambia y la escena se queda quieta)"
      : "👁️ Vista: YOLO en el móvil (básico). Pon GEMINI_API_KEY en Vercel para que entienda de verdad lo que ve.";
    await cargarDetector();
    await iniciarCamara();
    dibujar();
    cargarConocidos();
    $("#fotoYa").disabled = $("#apagarPantalla").disabled = $("#novedades").disabled = false;
    $("#ensenar").disabled = !gemini;
    $("#config").hidden = true;
  } catch (e) {
    cam("No se pudo arrancar: " + e.message, "alerta");
    $("#empezar").disabled = false;
    return;
  }
  if ($("#conVoz").checked) {
    pitido(); // desbloquea el audio con el toque del usuario
    iniciarVoz();
  }
};
$("#fotoYa").onclick = () => mirar("manual");
$("#ensenar").onclick = () => conMicro(() => ensenar());
$("#novedades").onclick = () => conMicro(() => preguntarPendientes(5, true));
$("#apagarPantalla").onclick = () => ($("#negro").style.display = "flex");
$("#negro").onclick = () => ($("#negro").style.display = "none");
