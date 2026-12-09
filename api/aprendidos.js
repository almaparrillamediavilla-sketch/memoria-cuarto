// Objetos que le has enseñado a la cámara.
// GET  /api/aprendidos            → { objetos: [{ nombre, ejemplos, texto }] }  (para el móvil del cuarto)
// GET  /api/aprendidos?ligero=1   → { objetos: [{ nombre, cuantos, texto }] }  (para la lista del chat)
// POST /api/aprendidos { nombre, ejemplos: [huellas], texto }  → aprende o refuerza un objeto
// POST /api/aprendidos { olvidar: "nombre" }                    → lo olvida
import { autorizado } from "../lib/auth.js";
import { aprender, borrar, seleccionar } from "../lib/store.js";

export default async function handler(req, res) {
  if (!autorizado(req, res)) return;
  try {
    if (req.method === "GET") {
      const filas = await seleccionar("aprendidos", { orden: "nombre.asc" });
      const objetos = req.query?.ligero
        ? filas.map((o) => ({ nombre: o.nombre, cuantos: o.ejemplos?.length || 0, texto: o.texto }))
        : filas.map((o) => ({ nombre: o.nombre, ejemplos: o.ejemplos || [], texto: o.texto }));
      return res.status(200).json({ objetos });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Usa GET o POST" });
    const { nombre, ejemplos, texto, olvidar } = req.body || {};
    if (olvidar) {
      await borrar("aprendidos", { nombre: String(olvidar) });
      return res.status(200).json({ ok: true });
    }
    if (!nombre?.trim() || !Array.isArray(ejemplos) || !ejemplos.length) return res.status(400).json({ error: "Faltan el nombre o los ejemplos" });
    const limpios = ejemplos.slice(0, 40).filter((e) => typeof e?.q === "string" && typeof e?.s === "number" && e.q.length < 4000);
    const guardado = await aprender(nombre.trim().slice(0, 60), limpios, texto ? String(texto).slice(0, 120) : null);
    res.status(200).json({ ok: true, nombre: guardado });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
