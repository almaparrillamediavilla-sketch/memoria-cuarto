// Objetos que le has enseñado.
// GET  /api/aprendidos                         → { objetos: [{ nombre, descripcion, texto, foto }] }
// POST /api/aprendidos { analizar: foto }      → Gemini mira el objeto: { nombre, descripcion, texto } (no guarda nada)
// POST /api/aprendidos { nombre, descripcion, foto, texto } → lo guarda (o lo completa)
// POST /api/aprendidos { olvidar: "nombre" }   → lo olvida
import { autorizado } from "../lib/auth.js";
import { T, esImagen, generar, hayGemini, imagen } from "../lib/gemini.js";
import { FONDO, borrar, guardarAprendido, seleccionar } from "../lib/store.js";

const SISTEMA = `Te enseñan un objeto delante de una cámara para que aprendas a reconocerlo más tarde en una foto de la habitación.
Fíjate en el objeto principal que se sostiene o está en el centro (ignora la mano, la persona y el fondo).
- "nombre": un nombre corto en español con artículo ("la caja de Navidad", "las llaves del coche"). Si lleva texto que lo identifica, úsalo.
- "descripcion": cómo es para reconocerlo de lejos: color, forma, tamaño aproximado, material, dibujos y texto visible.
- "texto": el texto que se lee en él, tal cual, o vacío.`;
const ESQUEMA = T.objeto({ nombre: T.texto(), descripcion: T.texto(), texto: T.texto() });
const corto = (s, n) => String(s ?? "").trim().slice(0, n);

export default async function handler(req, res) {
  if (!autorizado(req, res)) return;
  try {
    if (req.method === "GET") {
      const objetos = (await seleccionar("aprendidos", { columnas: "nombre,descripcion,texto,foto", orden: "nombre.asc" }))
        .filter((o) => o.nombre !== FONDO);
      return res.status(200).json({ objetos });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Usa GET o POST" });
    const { analizar, nombre, descripcion, foto, texto, olvidar } = req.body || {};
    if (olvidar) {
      await borrar("aprendidos", { nombre: String(olvidar) });
      return res.status(200).json({ ok: true });
    }
    if (analizar) {
      if (!hayGemini()) return res.status(503).json({ error: "Falta GEMINI_API_KEY", sinGemini: true });
      if (!esImagen(analizar)) return res.status(400).json({ error: "Foto no válida" });
      const r = await generar({ tipo: "vista", sistema: SISTEMA, partes: ["Este es el objeto:", imagen(analizar)], esquema: ESQUEMA });
      return res.status(200).json({ nombre: corto(r.nombre, 60), descripcion: corto(r.descripcion, 300), texto: corto(r.texto, 120) });
    }
    if (!nombre?.trim()) return res.status(400).json({ error: "Falta el nombre" });
    if (nombre.trim() === FONDO) return res.status(400).json({ error: "Nombre no válido" });
    const guardado = await guardarAprendido({
      nombre: corto(nombre, 60), descripcion: corto(descripcion, 300) || undefined, texto: corto(texto, 120) || undefined,
      foto: esImagen(foto, 80_000) ? foto : undefined,
    });
    res.status(200).json({ ok: true, nombre: guardado });
  } catch (e) {
    console.error(e);
    res.status(e.cuota ? 429 : 500).json({ error: e.message, cuota: Boolean(e.cuota) });
  }
}
