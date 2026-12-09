// Utilidades compartidas por las dos pantallas.
export const $ = (s) => document.querySelector(s);

export function token() {
  let t = localStorage.getItem("token");
  if (!t) {
    t = prompt("Escribe el código de acceso (APP_TOKEN):") || "";
    localStorage.setItem("token", t.trim());
  }
  return localStorage.getItem("token");
}

export async function api(ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: cuerpo ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "x-token": token() },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json().catch(() => ({}));
  if (r.status === 401) { localStorage.removeItem("token"); throw new Error("Código incorrecto. Recarga la página."); }
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

let vozEs;
function elegirVoz() {
  const voces = speechSynthesis.getVoices();
  vozEs = voces.find((v) => v.lang === "es-ES") || voces.find((v) => v.lang.startsWith("es"));
}
if ("speechSynthesis" in window) { elegirVoz(); speechSynthesis.onvoiceschanged = elegirVoz; }

export function hablar(texto) {
  return new Promise((ok) => {
    if (!("speechSynthesis" in window)) return ok();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = "es-ES";
    if (vozEs) u.voice = vozEs;
    u.onend = u.onerror = () => ok();
    speechSynthesis.speak(u);
  });
}

export const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition;

export const normalizar = (s) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();

export function hora(iso) {
  const d = new Date(iso);
  const hoy = new Date().toDateString() === d.toDateString();
  return (hoy ? "hoy " : d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }) + " ") +
    d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

// ---------- Imágenes ----------
export function cargarImagen(src) {
  return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
}

// Copia una imagen (o vídeo) a JPEG con el lado mayor ≤ `lado`. `region` = [x, y, w, h] en píxeles.
export function aJpeg(fuente, lado = 1024, calidad = 0.75, region) {
  const W = fuente.videoWidth || fuente.naturalWidth || fuente.width, H = fuente.videoHeight || fuente.naturalHeight || fuente.height;
  const [sx, sy, sw, sh] = region || [0, 0, W, H];
  const k = Math.min(1, lado / Math.max(sw, sh));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(sw * k), height: Math.round(sh * k) });
  c.getContext("2d").drawImage(fuente, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", calidad);
}

// Caja de Gemini [ymin, xmin, ymax, xmax] (0-1000) → [x, y, w, h] en píxeles, con margen opcional.
export function cajaAPixeles(caja, W, H, margen = 0) {
  const [y0, x0, y1, x1] = caja;
  const w = ((x1 - x0) / 1000) * W, h = ((y1 - y0) / 1000) * H;
  const x = Math.max(0, (x0 / 1000) * W - w * margen), y = Math.max(0, (y0 / 1000) * H - h * margen);
  return [x, y, Math.min(W - x, w * (1 + 2 * margen)), Math.min(H - y, h * (1 + 2 * margen))];
}

// El trozo de la foto donde está el objeto (para que lo reconozca después).
export async function recortarCaja(dataUrl, caja) {
  if (!dataUrl || !caja) return null;
  const img = await cargarImagen(dataUrl);
  const r = cajaAPixeles(caja, img.naturalWidth, img.naturalHeight, 0.15);
  return r[2] > 4 && r[3] > 4 ? aJpeg(img, 320, 0.8, r) : null;
}

// La foto con el recuadro del objeto dibujado encima.
export async function conRecuadro(dataUrl, caja) {
  if (!caja) return dataUrl;
  const img = await cargarImagen(dataUrl);
  const c = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  ctx.strokeStyle = "#ff7ca8"; ctx.lineWidth = Math.max(3, c.width / 120);
  ctx.strokeRect(...cajaAPixeles(caja, c.width, c.height, 0.05));
  return c.toDataURL("image/jpeg", 0.8);
}
