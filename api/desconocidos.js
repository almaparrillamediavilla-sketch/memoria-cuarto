// Cosas nuevas que la cámara ha visto y no sabe qué son (o de las que duda).
// GET  /api/desconocidos                         → { pendientes: [{ id, creado, ubicacion, recorte, sugerencia }] }
// POST /api/desconocidos { nuevo: { ubicacion, recorte, embedding, sugerencia } }  → la cámara apunta una duda
// POST /api/desconocidos { id, respuesta }       → tú contestas: un nombre, "__fondo__" (no es nada) o "__ignorar__"
import { autorizado } from "../lib/auth.js";
import { FONDO, actualizar, aprender, guardarObservacion, insertar, seleccionar } from "../lib/store.js";

const MAX_PENDIENTES = 20;

export default async function handler(req, res) {
  if (!autorizado(req, res)) return;
  try {
    if (req.method === "GET") {
      const pendientes = await seleccionar("desconocidos", {
        donde: { estado: "pendiente" }, columnas: "id,creado,ubicacion,recorte,sugerencia", limite: MAX_PENDIENTES,
      });
      return res.status(200).json({ pendientes });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Usa GET o POST" });
    const { nuevo, id, respuesta } = req.body || {};

    if (nuevo) {
      const pendientes = await seleccionar("desconocidos", { donde: { estado: "pendiente" }, columnas: "id", limite: MAX_PENDIENTES });
      if (pendientes.length >= MAX_PENDIENTES) return res.status(200).json({ guardado: false, motivo: "Ya hay muchas preguntas pendientes" });
      const { ubicacion, recorte, embedding, sugerencia } = nuevo;
      if (typeof recorte !== "string" || !recorte.startsWith("data:image/jpeg") || recorte.length > 60_000) {
        return res.status(400).json({ error: "Recorte no válido" });
      }
      const fila = await insertar("desconocidos", {
        ubicacion: String(ubicacion || "").slice(0, 100), recorte, embedding,
        sugerencia: sugerencia ? String(sugerencia).slice(0, 60) : null, estado: "pendiente",
      });
      return res.status(200).json({ guardado: true, id: fila?.id });
    }

    if (!id || !respuesta?.trim()) return res.status(400).json({ error: "Faltan id o respuesta" });
    const [fila] = await seleccionar("desconocidos", { donde: { id } });
    if (!fila) return res.status(404).json({ error: "No encuentro esa pregunta" });
    const r = respuesta.trim().slice(0, 60);

    if (r === "__ignorar__") {
      await actualizar("desconocidos", { id }, { estado: "ignorado" });
      return res.status(200).json({ ok: true, mensaje: "Vale, lo dejo estar." });
    }
    if (r === FONDO) {
      if (fila.embedding) await aprender(FONDO, [fila.embedding]);
      await actualizar("desconocidos", { id }, { estado: "resuelto", nombre: FONDO });
      return res.status(200).json({ ok: true, mensaje: "Entendido, no era nada. Lo tendré en cuenta." });
    }
    const nombre = fila.embedding ? await aprender(r, [fila.embedding]) : r;
    await actualizar("desconocidos", { id }, { estado: "resuelto", nombre });
    await guardarObservacion({
      motivo: "aprendido", resumen: `Me dijiste que lo que vi ${fila.ubicacion} era ${nombre}.`,
      cambios: [], objetos: [{ nombre, ubicacion: fila.ubicacion }],
    });
    res.status(200).json({ ok: true, nombre, mensaje: `¡Gracias! Ya sé que es ${nombre}.` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
