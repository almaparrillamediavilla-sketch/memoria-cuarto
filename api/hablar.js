// POST /api/hablar  { texto: "¿dónde está el móvil?" | "he guardado el pasaporte en el cajón" }
import { autorizado } from "../lib/auth.js";
import { responder } from "../lib/cerebro.js";
import { guardarObservacion, ultimasObservaciones } from "../lib/store.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const texto = (req.body?.texto || "").trim();
    if (!texto) return res.status(400).json({ error: "No he oído nada" });
    const r = responder(texto, await ultimasObservaciones(1000));
    if (r.tipo === "nota") {
      await guardarObservacion({ motivo: "contado", resumen: r.recordar.resumen, cambios: [], objetos: r.recordar.objetos });
    }
    res.status(200).json({ tipo: r.tipo, respuesta: r.respuesta });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
