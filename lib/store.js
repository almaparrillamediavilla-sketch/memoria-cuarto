// El diario: dónde se guardan las observaciones.
// - Con SUPABASE_URL + SUPABASE_SERVICE_KEY: en Supabase (necesario en Vercel).
// - Sin ellas: en un archivo local data/diario.json (PC, Raspberry o Termux).
import fs from "node:fs/promises";
import path from "node:path";

const URL_SB = process.env.SUPABASE_URL?.replace(/\/$/, "");
const KEY_SB = process.env.SUPABASE_SERVICE_KEY;
const ARCHIVO = path.join(process.cwd(), "data", "diario.json");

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
  return r.status === 204 ? null : r.json();
}

async function leerArchivo() {
  try { return JSON.parse(await fs.readFile(ARCHIVO, "utf8")); } catch { return []; }
}

export async function guardarObservacion(obs) {
  const fila = { creado: new Date().toISOString(), ...obs };
  if (URL_SB) {
    await sb("observaciones", { method: "POST", body: JSON.stringify(fila), headers: { Prefer: "return=minimal" } });
    return fila;
  }
  const todas = await leerArchivo();
  todas.push({ id: todas.length + 1, ...fila });
  await fs.mkdir(path.dirname(ARCHIVO), { recursive: true });
  await fs.writeFile(ARCHIVO, JSON.stringify(todas, null, 1));
  return fila;
}

// Devuelve las últimas `limite` observaciones, de más antigua a más reciente.
export async function ultimasObservaciones(limite = 300) {
  if (URL_SB) {
    const filas = await sb(`observaciones?select=*&order=creado.desc&limit=${limite}`);
    return filas.reverse();
  }
  return (await leerArchivo()).slice(-limite);
}

export const almacenamiento = () => (URL_SB ? "supabase" : "archivo local");
