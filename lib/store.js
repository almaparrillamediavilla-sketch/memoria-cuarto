// Dónde se guarda todo.
// - Con SUPABASE_URL + SUPABASE_SERVICE_KEY: en Supabase (necesario en Vercel).
// - Sin ellas: en archivos locales data/<tabla>.json (PC, Raspberry o Termux).
// Tablas: observaciones (el diario), aprendidos (objetos que le has enseñado)
// y desconocidos (cosas nuevas que ha visto y te quiere preguntar).
import fs from "node:fs/promises";
import path from "node:path";

const URL_SB = process.env.SUPABASE_URL?.replace(/\/$/, "");
const KEY_SB = process.env.SUPABASE_SERVICE_KEY;
const CARPETA = path.join(process.cwd(), "data");
const archivo = (tabla) => path.join(CARPETA, tabla === "observaciones" ? "diario.json" : `${tabla}.json`);

async function sb(ruta, opciones = {}) {
  const r = await fetch(`${URL_SB}/rest/v1/${ruta}`, {
    ...opciones,
    headers: {
      apikey: KEY_SB,
      Authorization: `Bearer ${KEY_SB}`,
      "Content-Type": "application/json",
      ...opciones.headers,
    },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 || r.headers.get("content-length") === "0" ? null : r.json();
}

async function leer(tabla) {
  try { return JSON.parse(await fs.readFile(archivo(tabla), "utf8")); } catch { return []; }
}
async function escribir(tabla, filas) {
  await fs.mkdir(CARPETA, { recursive: true });
  await fs.writeFile(archivo(tabla), JSON.stringify(filas, null, 1));
}
const filtroSb = (donde) => Object.entries(donde).map(([k, v]) => `${k}=eq.${encodeURIComponent(v)}`).join("&");
const cumple = (fila, donde) => Object.entries(donde).every(([k, v]) => String(fila[k]) === String(v));

// --- Operaciones genéricas ---
export async function seleccionar(tabla, { donde = {}, columnas = "*", orden = "creado.desc", limite = 1000 } = {}) {
  if (URL_SB) {
    const f = filtroSb(donde);
    return sb(`${tabla}?select=${columnas}${f ? "&" + f : ""}&order=${orden}&limit=${limite}`);
  }
  const [campo, dir] = orden.split(".");
  return (await leer(tabla)).filter((x) => cumple(x, donde))
    .sort((a, b) => (a[campo] < b[campo] ? 1 : -1) * (dir === "desc" ? 1 : -1)).slice(0, limite)
    .map((x) => (columnas === "*" ? x : Object.fromEntries(columnas.split(",").map((c) => [c, x[c]]))));
}

export async function insertar(tabla, fila) {
  const completa = { creado: new Date().toISOString(), ...fila };
  if (URL_SB) return (await sb(tabla, { method: "POST", body: JSON.stringify(completa), headers: { Prefer: "return=representation" } }))[0];
  const todas = await leer(tabla);
  const nueva = { id: (todas.at(-1)?.id || 0) + 1, ...completa };
  todas.push(nueva);
  await escribir(tabla, todas);
  return nueva;
}

export async function actualizar(tabla, donde, cambios) {
  if (URL_SB) return sb(`${tabla}?${filtroSb(donde)}`, { method: "PATCH", body: JSON.stringify(cambios), headers: { Prefer: "return=minimal" } });
  await escribir(tabla, (await leer(tabla)).map((x) => (cumple(x, donde) ? { ...x, ...cambios } : x)));
}

export async function borrar(tabla, donde) {
  if (URL_SB) return sb(`${tabla}?${filtroSb(donde)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await escribir(tabla, (await leer(tabla)).filter((x) => !cumple(x, donde)));
}

// --- El diario ---
export const guardarObservacion = (obs) => insertar("observaciones", obs);

// Devuelve las últimas `limite` observaciones, de más antigua a más reciente.
export async function ultimasObservaciones(limite = 300) {
  return (await seleccionar("observaciones", { limite })).reverse();
}

// --- Objetos aprendidos ---
const MAX_EJEMPLOS = 60, MAX_EJEMPLOS_FONDO = 120;
export const FONDO = "__fondo__"; // "no es nada": ejemplos del fondo de la habitación

// Añade ejemplos (huellas numéricas) a un objeto, creándolo si no existe.
// Busca el nombre sin distinguir mayúsculas ni tildes, para no duplicar "Mis llaves" y "mis llaves".
export async function aprender(nombre, ejemplos, texto) {
  const clave = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const existente = (await seleccionar("aprendidos", { orden: "nombre.asc" })).find((o) => clave(o.nombre) === clave(nombre));
  const max = nombre === FONDO ? MAX_EJEMPLOS_FONDO : MAX_EJEMPLOS;
  if (!existente) {
    await insertar("aprendidos", { nombre, ejemplos: ejemplos.slice(-max), texto: texto || null });
    return nombre;
  }
  await actualizar("aprendidos", { id: existente.id }, {
    ejemplos: [...(existente.ejemplos || []), ...ejemplos].slice(-max),
    texto: texto || existente.texto || null,
    actualizado: new Date().toISOString(),
  });
  return existente.nombre;
}

export const almacenamiento = () => (URL_SB ? "supabase" : "archivo local");
