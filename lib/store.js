// Dónde se guarda todo.
// - Con SUPABASE_URL + SUPABASE_SERVICE_KEY: en Supabase (necesario en Vercel).
// - Sin ellas: en archivos locales data/<tabla>.json (PC, Raspberry o Termux).
// Tablas: observaciones (el diario), aprendidos (objetos que le has enseñado),
// desconocidos (cosas nuevas por las que te quiere preguntar) y fotos (las últimas de la cámara).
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
export async function seleccionar(tabla, { donde = {}, columnas = "*", orden = "creado.desc", limite = 1000, saltar = 0 } = {}) {
  if (URL_SB) {
    const f = filtroSb(donde);
    return sb(`${tabla}?select=${columnas}${f ? "&" + f : ""}&order=${orden}&limit=${limite}${saltar ? "&offset=" + saltar : ""}`);
  }
  const [campo, dir] = orden.split(".");
  return (await leer(tabla)).filter((x) => cumple(x, donde))
    .sort((a, b) => (a[campo] < b[campo] ? 1 : -1) * (dir === "desc" ? 1 : -1)).slice(saltar, saltar + limite)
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

// Borra las filas más antiguas y deja solo las `mantener` últimas (para las fotos).
export async function podar(tabla, mantener) {
  const [corte] = await seleccionar(tabla, { columnas: "id", orden: "id.desc", limite: 1, saltar: mantener });
  if (!corte) return;
  if (URL_SB) return sb(`${tabla}?id=lte.${corte.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await escribir(tabla, (await leer(tabla)).filter((x) => x.id > corte.id));
}

// --- Objetos aprendidos ---
export const FONDO = "__fondo__"; // fila especial: cosas por las que me dijiste "no es nada"
const clave = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

// Guarda (o completa) un objeto que le has enseñado: nombre, cómo es y una foto pequeña.
// Busca el nombre sin distinguir mayúsculas ni tildes, para no duplicar "Mis llaves" y "mis llaves".
export async function guardarAprendido({ nombre, descripcion, foto, texto }) {
  const existente = (await seleccionar("aprendidos", { orden: "nombre.asc" })).find((o) => clave(o.nombre) === clave(nombre));
  const datos = Object.fromEntries(Object.entries({ descripcion, foto, texto }).filter(([, v]) => v));
  if (!existente) {
    await insertar("aprendidos", { nombre, ...datos });
    return nombre;
  }
  await actualizar("aprendidos", { id: existente.id }, { ...datos, actualizado: new Date().toISOString() });
  return existente.nombre;
}

// "No es nada": se apunta para que no vuelva a preguntar por lo mismo.
export async function noEsNada(descripcion) {
  if (!descripcion) return;
  const [fila] = await seleccionar("aprendidos", { donde: { nombre: FONDO } });
  const lista = [...(fila?.descripcion ? fila.descripcion.split(" | ") : []), descripcion.slice(0, 120)].slice(-25).join(" | ");
  if (fila) await actualizar("aprendidos", { id: fila.id }, { descripcion: lista, actualizado: new Date().toISOString() });
  else await insertar("aprendidos", { nombre: FONDO, descripcion: lista });
}

export const almacenamiento = () => (URL_SB ? "supabase" : "archivo local");
