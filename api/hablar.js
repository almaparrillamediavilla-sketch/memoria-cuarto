// POST /api/hablar  { texto: "¿dónde están mis llaves?" | "esto es mi disco duro, va al armario", imagen?: jpeg base64 }
// Claude decide si es una pregunta (responde) o algo que le cuentas (lo apunta en el diario).
import { autorizado, ahoraLegible } from "../lib/auth.js";
import { conversar } from "../lib/claude.js";
import { guardarObservacion, ultimasObservaciones } from "../lib/store.js";

export const config = { maxDuration: 60 };

function formatear(obs) {
  const cuando = ahoraLegible(new Date(obs.creado));
  const quien = obs.motivo === "contado" ? "LA PERSONA ME CONTÓ: " : "";
  const cambios = obs.cambios?.length ? ` Cambios: ${obs.cambios.join("; ")}.` : "";
  const objetos = obs.objetos?.length
    ? ` Inventario: ${obs.objetos.map((o) => `${o.nombre} (${o.ubicacion})`).join(", ")}.`
    : "";
  return `[${cuando}] ${quien}${obs.resumen}${cambios}${objetos}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const texto = (req.body?.texto || "").trim();
    if (!texto) return res.status(400).json({ error: "No he oído nada" });
    const jpegBase64 = req.body?.imagen?.replace(/^data:image\/\w+;base64,/, "");

    const obs = await ultimasObservaciones(400);
    const diario = obs.length ? obs.map(formatear).join("\n") : "(vacío: aún no hay nada apuntado)";
    const r = await conversar({ texto, diario, jpegBase64, ahora: ahoraLegible() });

    if (r.tipo === "nota" && r.recordar.resumen) {
      await guardarObservacion({ motivo: "contado", resumen: r.recordar.resumen, cambios: [], objetos: r.recordar.objetos });
    }
    res.status(200).json({ tipo: r.tipo, respuesta: r.respuesta });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
