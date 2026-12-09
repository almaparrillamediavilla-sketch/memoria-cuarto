// GET /api/diario?limite=30 → últimas observaciones (más reciente primero)
import { autorizado } from "../lib/auth.js";
import { ultimasObservaciones, almacenamiento } from "../lib/store.js";

export default async function handler(req, res) {
  if (!autorizado(req, res)) return;
  try {
    const limite = Math.min(Number(req.query?.limite) || 30, 200);
    const obs = await ultimasObservaciones(limite);
    res.status(200).json({ almacenamiento: almacenamiento(), observaciones: obs.reverse() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
