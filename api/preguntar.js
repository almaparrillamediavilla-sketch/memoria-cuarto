// POST /api/preguntar  { pregunta: "¿dónde están mis llaves?" }
import { autorizado, ahoraLegible } from "../lib/auth.js";
import { responderPregunta } from "../lib/claude.js";
import { ultimasObservaciones } from "../lib/store.js";

export const config = { maxDuration: 60 };

function formatear(obs) {
  const cuando = ahoraLegible(new Date(obs.creado));
  const cambios = obs.cambios?.length ? ` Cambios: ${obs.cambios.join("; ")}.` : "";
  const objetos = obs.objetos?.length
    ? ` Inventario: ${obs.objetos.map((o) => `${o.nombre} (${o.ubicacion})`).join(", ")}.`
    : "";
  return `[${cuando}] ${obs.resumen}${cambios}${objetos}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const pregunta = (req.body?.pregunta || "").trim();
    if (!pregunta) return res.status(400).json({ error: "Falta la pregunta" });
    const obs = await ultimasObservaciones(400);
    const diario = obs.length ? obs.map(formatear).join("\n") : "(vacío: la cámara aún no ha visto nada)";
    const respuesta = await responderPregunta({ pregunta, diario, ahora: ahoraLegible() });
    res.status(200).json({ respuesta });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
