import { $, api, hablar, Reconocimiento, normalizar } from "/comun.js";
import { OBJETOS } from "/objetos.js";
import * as V from "/vision.js";
import * as Y from "/yolo.js";

// ---------- Ajustes ----------
const CADA_MS = 1000;               // cada cuánto se compara la imagen
const UMBRAL_PIXEL = 25;            // cuánto tiene que cambiar un píxel (0-255)
const UMBRAL_ZONA = 0.02;           // % de píxeles cambiados para contar como movimiento
const QUIETO_MS = 5000;             // espera a que la escena esté quieta antes de mirar
const MIN_ENTRE_FOTOS_MS = 15_000;  // como mucho un vistazo completo cada 15 s
const DIRECTO_MS = 1000;            // en directo: una detección por segundo (o lo que dé el móvil)
const RUTINA_MS = 30 * 60_000;      // una foto cada 30 min aunque no pase nada
const CONFIANZA = 0.5;              // seguridad mínima del detector (0-1)

const video = $("#video");
const peq = Object.assign(document.createElement("canvas"), { width: 64, height: 48 });
const ctxPeq = peq.getContext("2d", { willReadFrequently: true });
const capa = $("#capa");
const ctxCapa = capa.getContext("2d");
let detector = null;

let anterior = null, ultimoMovimiento = 0, pendiente = false, ultimoEnvio = 0, enviando = false;
let vision = false, aprendiendo = false;          // ¿MobileNet cargado? ¿estoy aprendiendo un objeto?
let grisReferencia = null;                        // la escena (en pequeño) en el último vistazo
const fotoRef = document.createElement("canvas"); // y en grande, para comparar el antes y el después
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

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
    bucleDirecto();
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

function leerGris() {
  ctxPeq.drawImage(video, 0, 0, 64, 48);
  const px = ctxPeq.getImageData(0, 0, 64, 48).data;
  const gris = new Uint8Array(64 * 48);
  for (let i = 0; i < gris.length; i++) gris[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
  return gris;
}

function comprobar() {
  if (!video.videoWidth || aprendiendo) return;
  const gris = leerGris();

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

// ---------- Detección de objetos (en el propio móvil, gratis) ----------
async function cargarDetector() {
  cam("Cargando detector de objetos (YOLO)…", "escucha");
  await tf.ready();
  // YOLO11n (10 MB) se descarga la primera vez y queda en caché.
  await Y.cargarYolo();
  detector = { detect: Y.detectar };
  // Segundo modelo (MobileNet, ~5 MB) para aprender tus propios objetos.
  cam("Cargando memoria de tus objetos…", "escucha");
  try {
    await V.cargarExtractor();
    vision = true;
    await cargarConocidos();
    setInterval(cargarConocidos, 10 * 60_000); // por si contestas desde el otro móvil
  } catch (e) {
    console.error(e);
    $("#ultimo").textContent = "⚠️ No pude cargar el aprendizaje de objetos: " + e.message;
  }
}

async function cargarConocidos() {
  try {
    V.ponerClases((await api("/api/aprendidos")).objetos);
    const nombres = V.nombresConocidos();
    $("#conocidos").textContent = nombres.length ? `Objetos que me has enseñado: ${nombres.join(", ")}` : "";
  } catch (e) { console.warn(e); }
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

// Una pasada del detector. `crudo` son todos los recuadros (también personas y dudosos),
// `objetos` solo los objetos de la lista con suficiente seguridad.
// Lo que está encima de una persona (algo que llevas en la mano) no cuenta como "dejado" en ningún sitio.
async function detectarUnaVez() {
  const crudo = await detector.detect(video, 40, 0.25);
  const personas = crudo.filter((d) => d.class === "person" && d.score >= 0.4).map((d) => d.bbox);
  const objetos = crudo
    .filter((d) => d.score >= CONFIANZA && OBJETOS[d.class] && !personas.some((p) => solape(d.bbox, p) > 0.5))
    .map((d) => ({ nombre: OBJETOS[d.class], ubicacion: ubicacion(d.bbox), bbox: d.bbox }));
  return { crudo, objetos };
}

// Mira 3 veces seguidas y se queda con lo que aparece al menos 2 veces (evita fallos sueltos).
let ultimoCrudo = [];
async function detectarEstable() {
  const vistas = [];
  for (let i = 0; i < 3; i++) {
    const { crudo, objetos } = await detectarUnaVez();
    vistas.push(objetos);
    ultimoCrudo = crudo;
    await new Promise((r) => setTimeout(r, 400));
  }
  const cuenta = new Map();
  for (const v of vistas) for (const k of new Set(v.map((o) => o.nombre + "|" + o.ubicacion))) cuenta.set(k, (cuenta.get(k) || 0) + 1);
  const ultima = vistas.at(-1);
  return [...cuenta].filter(([, n]) => n >= 2).map(([k]) => {
    const [nombre, ubic] = k.split("|");
    return ultima.find((o) => o.nombre === nombre && o.ubicacion === ubic) || { nombre, ubicacion: ubic, bbox: null };
  });
}

function dibujar(objetos = []) {
  capa.width = video.videoWidth; capa.height = video.videoHeight;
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
    const color = o.nuevo ? "#ff7ca8" : o.propio ? "#6ee7a8" : "#7cc4ff";
    ctxCapa.strokeStyle = color; ctxCapa.strokeRect(x, y, w, h);
    ctxCapa.fillStyle = color; ctxCapa.fillText(o.nombre, x + 4, y + h - 6);
  }
}

// ---------- En directo: recuadros que siguen a los objetos ----------
// Solo dibuja; lo que se apunta en el diario sale de los vistazos completos (mirar).
// Se para con la pantalla negra o en segundo plano, para no gastar de más.
let ultimosPropios = []; // tus objetos encontrados en el último vistazo completo
async function bucleDirecto() {
  for (;;) {
    const t0 = performance.now();
    const visible = document.visibilityState === "visible" && $("#negro").style.display !== "flex";
    if (detector && video.videoWidth && visible && !enviando && !aprendiendo && !dibujandoZona) {
      try {
        const { objetos } = await detectarUnaVez();
        const genericos = objetos.filter((o) => !ultimosPropios.some((p) => solape(o.bbox, p.bbox) > 0.5));
        if (!enviando && !aprendiendo) dibujar([...genericos, ...ultimosPropios]);
        const ms = Math.round(performance.now() - t0);
        $("#directo").textContent = `● En directo · ${genericos.length + ultimosPropios.length} objeto(s) · ${ms} ms por imagen`;
      } catch (e) { console.warn(e); }
    } else if (!visible) $("#directo").textContent = "En directo en pausa (pantalla negra)";
    await esperar(Math.max(250, DIRECTO_MS - (performance.now() - t0)));
  }
}

// ---------- Tus objetos: buscarlos por la imagen ----------
// No se compara la imagen entera ni las zonas (eso confundía muebles con objetos): solo se miran
//  - los recuadros que YOLO encuentra (cualquier cosa que parezca un objeto, aunque no sepa cuál),
//  - y el sitio exacto donde vio cada uno de tus objetos la última vez.
const cajasConocidas = () => JSON.parse(localStorage.getItem("cajas") || "{}"); // nombre → caja en proporción
function recordarCaja(nombre, [x, y, w, h]) {
  const c = cajasConocidas();
  c[nombre] = [x / video.videoWidth, y / video.videoHeight, w / video.videoWidth, h / video.videoHeight];
  localStorage.setItem("cajas", JSON.stringify(c));
}
const conMargen = ([x, y, w, h], m = 0.1) => [x - w * m, y - h * m, w * (1 + 2 * m), h * (1 + 2 * m)];
// Sitios donde últimamente ha aparecido algo (aunque no supiera qué era): se vuelven a mirar.
const sitios = () => JSON.parse(localStorage.getItem("sitios") || "[]");
function recordarSitio([x, y, w, h]) {
  const W = video.videoWidth, H = video.videoHeight;
  localStorage.setItem("sitios", JSON.stringify([[x / W, y / H, w / W, h / H], ...sitios()].slice(0, 8)));
}
// La caja y, por si quedó grande o algo desplazada, versiones más pequeñas (centro y esquinas).
function variantes([x, y, w, h], todas) {
  const v = [[x, y, w, h], [x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7]];
  if (todas) for (const [fx, fy] of [[0, 0], [0.3, 0], [0, 0.3], [0.3, 0.3]]) v.push([x + w * fx, y + h * fy, w * 0.7, h * 0.7]);
  return v;
}

async function buscarPropios(crudo) {
  const W = video.videoWidth, H = video.videoHeight;
  const aPixeles = ([x, y, w, h]) => [x * W, y * H, w * W, h * H];
  const candidatas = [
    ...crudo.filter((d) => d.class !== "person").map((d) => d.bbox),
    ...Object.values(cajasConocidas()).map(aPixeles).flatMap((c) => variantes(c, true)),
    ...sitios().map(aPixeles).flatMap((c) => variantes(c, false)),
  ].filter(([, , w, h]) => w * h < W * H * 0.25); // un objeto no ocupa media habitación
  if (!candidatas.length) return [];
  const lienzos = candidatas.map((c) => V.recortar(video, conMargen(c)));
  const hs = await V.huellas(lienzos);
  const mejores = new Map();
  hs.forEach((h, i) => {
    const c = V.clasificar(h);
    if (V.esSeguro(c) && !(mejores.get(c.nombre)?.sim >= c.sim)) mejores.set(c.nombre, { sim: c.sim, bbox: candidatas[i] });
  });
  return [...mejores].map(([nombre, { bbox }]) => ({ nombre, ubicacion: ubicacion(bbox), bbox, propio: true }));
}

// ---------- Cosas nuevas: ¿qué ha cambiado desde el último vistazo que no sepa qué es? ----------
// Busca manchas de cambio en la imagen pequeña (64×48) y devuelve sus cajas en píxeles del vídeo.
function regionesCambiadas(gris, ref) {
  const W = 64, H = 48, marca = new Uint8Array(W * H);
  let total = 0;
  for (let i = 0; i < W * H; i++) if (Math.abs(gris[i] - ref[i]) > UMBRAL_PIXEL) { marca[i] = 1; total++; }
  if (total / (W * H) > 0.4) return []; // ha cambiado casi todo: luz encendida/apagada, no un objeto
  const ancha = new Uint8Array(W * H);  // engorda un poco las manchas para unir trozos
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!marca[y * W + x]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < H && xx >= 0 && xx < W) ancha[yy * W + xx] = 1;
    }
  }
  const visto = new Uint8Array(W * H), manchas = [];
  for (let i = 0; i < W * H; i++) {
    if (!ancha[i] || visto[i]) continue;
    let x0 = 99, y0 = 99, x1 = -1, y1 = -1, n = 0;
    const cola = [i]; visto[i] = 1;
    while (cola.length) {
      const j = cola.pop(), x = j % W, y = (j / W) | 0;
      n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const k of [j - 1, j + 1, j - W, j + W]) {
        if (k < 0 || k >= W * H || visto[k] || !ancha[k] || (Math.abs((k % W) - x) > 1)) continue;
        visto[k] = 1; cola.push(k);
      }
    }
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (n >= 8 && area / (W * H) <= 0.2) manchas.push({ n, caja: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] });
  }
  const sx = video.videoWidth / W, sy = video.videoHeight / H;
  return manchas.sort((a, b) => b.n - a.n).slice(0, 3).map(({ caja: [x, y, w, h] }) => {
    const m = 0.15; // un poco de margen alrededor
    return [(x - w * m) * sx, (y - h * m) * sy, w * (1 + 2 * m) * sx, h * (1 + 2 * m) * sy];
  });
}

const solape = ([ax, ay, aw, ah], [bx, by, bw, bh]) => {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), h = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  return w > 0 && h > 0 ? (w * h) / (aw * ah) : 0;
};
const recientes = []; // huellas de lo último que he preguntado, para no repetir

async function buscarDesconocidos(crudo, propios) {
  const regiones = regionesCambiadas(leerGris(), grisReferencia);
  const explicadas = [...crudo.map((d) => d.bbox), ...propios.map((p) => p.bbox)];
  const nuevos = [], vistos = [];
  for (const r of regiones) {
    if (explicadas.some((b) => solape(r, b) > 0.4 || solape(b, r) > 0.6)) continue; // ya sé qué es
    const ahora = V.recortar(video, r), antes = V.recortar(fotoRef, r);
    const [ha, hb] = await V.huellas([ahora, antes]);
    const ca = V.clasificar(ha), cb = V.clasificar(hb);
    if (V.esSeguro(ca)) { vistos.push({ nombre: ca.nombre, ubicacion: ubicacion(r), bbox: r, propio: true }); continue; }
    if (ca.fondo >= V.SEGURO) continue;                 // es el fondo de siempre
    recordarSitio(r);
    if (V.esSeguro(cb)) continue;                       // se ha ido algo que conozco; ya lo notará el inventario
    if (V.parecidoA(ha, [hb]) > 0.93) continue;         // apenas ha cambiado (sombras, reflejos)
    if (V.parecidoA(ha, recientes) > 0.92) continue;    // ya te lo he preguntado
    recientes.push(ha); if (recientes.length > 30) recientes.shift();
    nuevos.push({
      nombre: "¿?", bbox: ahora.region, nuevo: true, ubicacion: ubicacion(r),
      recorte: V.recortar(video, r, 160).toDataURL("image/jpeg", 0.7),
      embedding: V.codificar(ha),
      sugerencia: ca.nombre && ca.sim >= V.DUDA ? ca.nombre : null,
    });
    if (nuevos.length >= 2) break;
  }
  return { nuevos, vistos };
}

function guardarReferencia() {
  grisReferencia = leerGris();
  fotoRef.width = video.videoWidth; fotoRef.height = video.videoHeight;
  fotoRef.getContext("2d").drawImage(video, 0, 0);
}

async function mirar(motivo) {
  if (enviando || aprendiendo || !video.videoWidth || !detector || dibujandoZona) return;
  enviando = true; pendiente = false; ultimoEnvio = Date.now();
  cam("Mirando…", "escucha");
  try {
    let objetos = await detectarEstable();
    let propios = [], nuevos = [];
    if (vision) {
      const crudo = ultimoCrudo;
      if (V.conoceAlgo()) propios = await buscarPropios(crudo);
      // Nunca se suben recortes si hay una persona en la imagen.
      if (grisReferencia && !crudo.some((d) => d.class === "person")) {
        const r = await buscarDesconocidos(crudo, propios);
        nuevos = r.nuevos;
        for (const v of r.vistos) if (!propios.some((p) => p.nombre === v.nombre)) propios.push(v);
      }
    }
    // Si "la taza" que ve YOLO es en realidad "mi taza azul", gana tu nombre.
    objetos = objetos.filter((o) => !propios.some((p) => o.bbox && solape(o.bbox, p.bbox) > 0.5));
    for (const p of propios) recordarCaja(p.nombre, p.bbox);
    ultimosPropios = propios;
    const todos = [...objetos, ...propios.filter((p) => !objetos.some((o) => o.nombre === p.nombre))];
    dibujar([...todos, ...nuevos]);
    const r = await api("/api/observar", { motivo, objetos: todos.map(({ nombre, ubicacion }) => ({ nombre, ubicacion })) });
    let guardados = 0;
    for (const { ubicacion, recorte, embedding, sugerencia } of nuevos) {
      try { if ((await api("/api/desconocidos", { nuevo: { ubicacion, recorte, embedding, sugerencia } })).guardado) guardados++; } catch (e) { console.warn(e); }
    }
    guardarReferencia();
    const hora = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    $("#ultimo").textContent = `${hora} · ${r.guardada ? "Apuntado" : "Sin cambios"} · ${r.resumen}` +
      (guardados ? ` · ${guardados === 1 ? "Algo nuevo" : guardados + " cosas nuevas"} que no conozco: te preguntaré.` : "");
    cam("Vigilando");
  } catch (e) {
    $("#ultimo").textContent = "⚠️ " + e.message;
    cam("Error", "alerta");
  } finally {
    enviando = false;
  }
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

// --- Hablar con el asistente (pregunta o algo que le cuentas/enseñas) ---
async function hablarConAsistente(texto) {
  const t = normalizar(texto);
  if (/^(aprende|aprender|memoriza|ensena|enseno|te enseno|te voy a ensenar)\b/.test(t)) return ensenar(quitarDelante(texto));
  if (/que has visto (de )?nuevo|cosas nuevas|que no conoces|tienes (alguna )?pregunta|preguntame/.test(t)) return preguntarPendientes(3, true);
  pitido(660);
  voz("Pensando…", "escucha");
  $("#respuesta").textContent = `«${texto}»`;
  let respuesta;
  try {
    const r = await api("/api/hablar", { texto });
    respuesta = r.respuesta;
    if (r.tipo === "nota") $("#ultimo").textContent = "📝 Apuntado lo que me has contado";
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
  if (!vision) return decir("Todavía no he cargado la memoria de objetos. Espera un poco o recarga la página.");
  aprendiendo = true;
  try {
    await decir("Pon el objeto delante de la cámara, bien cerca, y déjalo quieto un momento.");
    await esperar(1500);
    let texto = "";
    if (!nombre) {
      voz("Leyendo si lleva algo escrito…", "escucha");
      texto = await V.leerTexto(V.recortar(video, centro(0.8), 800));
      const resp = await preguntar(texto
        ? `Pone «${texto}». ¿Cómo se llama este objeto? Si quieres que lo llame así, di «sí».`
        : "¿Cómo se llama este objeto?");
      const n = normalizar(resp);
      if (texto && (!n || /^(si|vale|eso|asi|lo que pone|ese|perfecto)\b/.test(n))) nombre = texto.toLowerCase();
      else nombre = quitarDelante(resp);
      // "sí", "vale"… no son nombres: pregunta otra vez
      if (/^(si|no|vale|ok|bueno|eso|nada)$/.test(normalizar(nombre))) nombre = quitarDelante(await preguntar("Dime solo el nombre, por ejemplo: mis llaves."));
    }
    if (!nombre) return decir("No te he entendido el nombre. Lo dejamos para otro momento.");
    await decir(`Vale: ${nombre}. Ahora gíralo despacio delante de la cámara.`);
    const lienzos = [];
    for (let i = 0; i < 10; i++) {
      lienzos.push(V.recortar(video, centro(0.75)), V.recortar(video, centro(0.5)));
      voz(`Mirando… ${i + 1}/10`, "escucha");
      await esperar(450);
    }
    voz("Aprendiendo…", "escucha");
    const hs = await V.huellas(lienzos);
    const r = await api("/api/aprendidos", { nombre, ejemplos: hs.map(V.codificar), texto: texto || null });
    await cargarConocidos();
    await decir(`¡Aprendido! Ya sé cómo es ${r.nombre}. Cuando lo vea por la habitación me acordaré de dónde está, y si dudo, te preguntaré.`);
  } catch (e) {
    await decir("Algo ha fallado al aprender: " + e.message);
  } finally {
    aprendiendo = false;
    anterior = null;
    guardarReferencia(); // que no confunda tu mano con un objeto nuevo
  }
}

const IGNORAR = "__ignorar__";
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
      $("#dudaImg").src = p.recorte;
      const inicio = explicito ? "" : "Por cierto, ";
      let resp = await preguntar(p.sugerencia
        ? `${inicio}${p.ubicacion} he visto algo que se parece a ${p.sugerencia}. ¿Es eso?`
        : `${inicio}he visto algo nuevo ${p.ubicacion}. Te lo enseño en pantalla. ¿Qué es? Si no es nada, di «nada».`);
      let n = normalizar(resp), respuesta = null;
      if (!n) { await decir("Vale, te lo pregunto en otro momento."); break; }
      if (/^(olvidalo|da igual|ignoralo|dejalo|paso)\b/.test(n)) respuesta = IGNORAR;
      else if (/^(nada|no es nada|no hay nada|nada importante)\b/.test(n)) respuesta = V.FONDO;
      else if (p.sugerencia && /^(si|eso es|correcto|exacto|efectivamente)\b/.test(n)) respuesta = p.sugerencia;
      else if (p.sugerencia && /^no\b/.test(n) && n.split(" ").length <= 2) {
        resp = await preguntar("¿Qué es entonces?");
        n = normalizar(resp);
        respuesta = !n ? null : /^(nada|no es nada)\b/.test(n) ? V.FONDO : quitarDelante(resp);
      } else respuesta = quitarDelante(resp.replace(/^\s*no[,\s]+/i, ""));
      if (!respuesta) break;
      const r = await api("/api/desconocidos", { id: p.id, respuesta });
      if (respuesta !== IGNORAR) await cargarConocidos();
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
    await cargarDetector();
    await iniciarCamara();
    dibujar();
    $("#fotoYa").disabled = $("#apagarPantalla").disabled = $("#ensenar").disabled = $("#novedades").disabled = false;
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
