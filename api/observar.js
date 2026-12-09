// POST /api/observar  { objetos: [{ nombre, ubicacion }], motivo }
// El móvil del cuarto detecta los objetos él mismo; aquí solo se comparan y se apuntan.
import { autorizado } from "../lib/auth.js";
import { compararInventarios } from "../lib/cerebro.js";
import { guardarObservacion, ultimasObservaciones } from "../lib/store.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const { objetos = [], motivo = "movimiento" } = req.body || {};
    if (!Array.isArray(objetos)) return res.status(400).json({ error: "objetos debe ser una lista" });
    const limpios = objetos.slice(0, 50).map((o) => ({ nombre: String(o.nombre).slice(0, 60), ubicacion: String(o.ubicacion).slice(0, 100) }));

    const anterior = (await ultimasObservaciones(200)).findLast((o) => o.motivo !== "contado" && o.motivo !== "aprendido");
    const cambios = compararInventarios(anterior?.objetos, limpios);
    const resumen = limpios.length
      ? `Veo ${limpios.map((o) => `${o.nombre} ${o.ubicacion}`).join(", ")}.`
      : "No reconozco ningún objeto.";

    // Solo se apunta si algo ha cambiado (o es la primera vez).
    const guardada = cambios.length > 0 || !anterior;
    if (guardada) await guardarObservacion({ motivo, resumen, cambios, objetos: limpios });
    res.status(200).json({ guardada, resumen, cambios });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
