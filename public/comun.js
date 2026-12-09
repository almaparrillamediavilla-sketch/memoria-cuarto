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
