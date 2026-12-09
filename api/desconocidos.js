// Cosas nuevas que la cámara ha visto y por las que te pregunta (las crea /api/observar con Gemini).
// GET  /api/desconocidos                      → { pendientes: [{ id, creado, pregunta, ubicacion, recorte, caja, sugerencia }] }
// POST /api/desconocidos { id, respuesta, recorte? } → tú contestas: un nombre, "__nada__" (no es nada) o "__ignorar__".
//      `recorte`: la foto del objeto recortada (la hace el navegador), para que lo reconozca después.
import { autorizado } from "../lib/auth.js";
import { esImagen } from "../lib/gemini.js";
import { actualizar, guardarAprendido, guardarObservacion, noEsNada, seleccionar } from "../lib/store.js";

export default async function handler(req, res) {
  if (!autorizado(req, res)) return;
  try {
    if (req.method === "GET") {
      const pendientes = await seleccionar("desconocidos", {
        donde: { estado: "pendiente" }, columnas: "id,creado,pregunta,ubicacion,recorte,caja,sugerencia", limite: 20,
      });
      return res.status(200).json({ pendientes });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Usa GET o POST" });
    const { id, respuesta, recorte } = req.body || {};
    if (!id || !respuesta?.trim()) return res.status(400).json({ error: "Faltan id o respuesta" });
    const [fila] = await seleccionar("desconocidos", { donde: { id } });
    if (!fila) return res.status(404).json({ error: "No encuentro esa pregunta" });
    const r = respuesta.trim().slice(0, 60);
    const lugar = fila.ubicacion ? ` ${fila.ubicacion}` : "";

    if (r === "__ignorar__") {
      await actualizar("desconocidos", { id }, { estado: "ignorado" });
      return res.status(200).json({ ok: true, mensaje: "Vale, lo dejo estar." });
    }
    if (r === "__nada__" || r === "__fondo__") {
      await noEsNada(fila.descripcion || fila.sugerencia || `lo que vi${lugar}`);
      await actualizar("desconocidos", { id }, { estado: "resuelto", nombre: "__nada__" });
      return res.status(200).json({ ok: true, mensaje: "Entendido, no era nada. No te volveré a preguntar por eso." });
    }
    const nombre = await guardarAprendido({
      nombre: r, descripcion: fila.descripcion || undefined, foto: esImagen(recorte, 80_000) ? recorte : undefined,
    });
    await actualizar("desconocidos", { id }, { estado: "resuelto", nombre });
    await guardarObservacion({
      motivo: "aprendido", resumen: `Me dijiste que lo que vi${lugar} era ${nombre}.`,
      cambios: [], objetos: [{ nombre, ubicacion: fila.ubicacion || "" }],
    });
    res.status(200).json({ ok: true, nombre, mensaje: `¡Gracias! Ya sé que es ${nombre}.` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
