// POST /api/observar  { imagen: "<jpeg en base64>", motivo: "movimiento" | "rutina" }
import { autorizado, ahoraLegible } from "../lib/auth.js";
import { describirFoto } from "../lib/claude.js";
import { guardarObservacion, ultimasObservaciones } from "../lib/store.js";

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const { imagen, motivo = "movimiento" } = req.body || {};
    if (!imagen) return res.status(400).json({ error: "Falta la imagen" });
    const jpegBase64 = imagen.replace(/^data:image\/\w+;base64,/, "");

    const recientes = await ultimasObservaciones(400);
    const anterior = recientes.findLast((o) => o.motivo !== "contado");
    const notas = recientes.filter((o) => o.motivo === "contado").slice(-20).map((o) => o.resumen);
    const obs = await describirFoto({
      jpegBase64,
      inventarioAnterior: anterior?.objetos,
      notas,
      ahora: ahoraLegible(),
    });

    // Solo se apunta en el diario si algo ha cambiado (o es la primera vez).
    // La foto NO se guarda nunca: solo el texto.
    const guardada = obs.hay_cambios || !anterior;
    if (guardada) {
      await guardarObservacion({ motivo, resumen: obs.resumen, cambios: obs.cambios, objetos: obs.objetos });
    }
    res.status(200).json({ guardada, ...obs });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
