// POST /api/observar  { foto, miniatura, motivo, zonas }
// El móvil del cuarto manda una foto; Gemini dice qué objetos hay y dónde, qué ha cambiado
// y si hay algo nuevo por lo que merezca la pena preguntarte.
// (Sin Gemini sigue aceptando el formato antiguo { objetos: [{ nombre, ubicacion }] } del detector del móvil.)
import { autorizado } from "../lib/auth.js";
import { compararInventarios } from "../lib/cerebro.js";
import { T, esImagen, generar, hayGemini, imagen } from "../lib/gemini.js";
import { FONDO, guardarObservacion, insertar, podar, seleccionar, ultimasObservaciones } from "../lib/store.js";

const MAX_PENDIENTES = 20;
const FOTOS_GUARDADAS = 30;
const MAX_REFERENCIAS = 8; // fotos de tus objetos que se le enseñan a Gemini en cada vistazo

const SISTEMA = `Eres los ojos de una cámara fija en un dormitorio. Tu trabajo es llevar el inventario de los objetos sueltos para que su dueña pueda preguntar después dónde dejó algo.
Reglas:
- Apunta solo objetos sueltos que alguien puede coger, dejar u olvidar (llaves, móvil, cartera, gafas, cargador, mando, libros, tazas, ropa suelta, mochila, bolsas, cajas pequeñas…). No apuntes muebles, paredes, ventanas, lámparas fijas, cortinas ni decoración fija, salvo que se te pregunte.
- Ignora a las personas y a los animales: no los apuntes ni los describas.
- Nombres en español, cortos y con artículo ("la taza blanca", "el cargador del móvil"). Si un objeto coincide con uno de los objetos de la dueña (te paso sus fotos de referencia), usa exactamente ese nombre.
- Si en el inventario anterior ya estaba el mismo objeto, usa exactamente el mismo nombre que entonces, para que se pueda comparar.
- "ubicacion": dónde está respecto a los muebles, en español natural ("encima de la mesilla, junto a la lámpara", "en el suelo, al lado de la cama"). Si hay zonas con nombre que caen ahí, úsalas.
- "box_2d": el recuadro del objeto en la foto, [ymin, xmin, ymax, xmax] normalizado de 0 a 1000.
- "cambios": frases cortas con lo que ha cambiado respecto al inventario anterior ("ha aparecido el cargador encima del escritorio", "ya no está la mochila del suelo", "el libro ha pasado de la cama a la mesilla"). Ignora cambios de luz, sombras y pequeños movimientos. Si no hay inventario anterior, deja la lista vacía.
- "pregunta": solo si ha aparecido algo nuevo que no sabes identificar bien y parece pertenecer a la dueña. Como mucho una. Nunca preguntes por algo de la lista de cosas que "no son nada", ni por algo que ya esté en las preguntas pendientes. Si no hay nada así, deja la lista vacía.
- Si la foto está a oscuras o no se ve bien, dilo en "resumen" y deja "objetos" vacío y "oscuro" a true.`;

const ESQUEMA = T.objeto({
  oscuro: T.si("true si la imagen está demasiado oscura o borrosa para ver los objetos"),
  objetos: T.lista(T.objeto({ nombre: T.texto(), ubicacion: T.texto(), box_2d: T.caja() })),
  cambios: T.lista(T.texto()),
  resumen: T.texto("una o dos frases sobre lo que hay, para el diario"),
  pregunta: T.lista(T.objeto({
    texto: T.texto("la pregunta para la dueña, p. ej. «He visto una cajita roja encima del escritorio. ¿Qué es?»"),
    descripcion: T.texto("cómo es el objeto, para reconocerlo luego"),
    sugerencia: T.texto("tu mejor suposición de qué es, con artículo, o vacío"),
    ubicacion: T.texto(),
    box_2d: T.caja(),
  })),
});

const caja = (c) => (Array.isArray(c) && c.length === 4 ? c.map((n) => Math.max(0, Math.min(1000, Math.round(Number(n) || 0)))) : null);
const corto = (s, n) => String(s ?? "").trim().slice(0, n);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  try {
    const { foto, miniatura, motivo = "movimiento", zonas = [] } = req.body || {};
    const anterior = (await ultimasObservaciones(200)).findLast((o) => o.motivo !== "contado" && o.motivo !== "aprendido");
    if (!foto) return sinFoto(req, res, anterior);
    if (!hayGemini()) return res.status(503).json({ error: "Falta GEMINI_API_KEY en Vercel", sinGemini: true });
    if (!esImagen(foto)) return res.status(400).json({ error: "La foto no es válida o es demasiado grande" });

    const aprendidos = await seleccionar("aprendidos", { orden: "actualizado.desc" });
    const nada = aprendidos.find((a) => a.nombre === FONDO)?.descripcion;
    const propios = aprendidos.filter((a) => a.nombre !== FONDO);
    const pendientes = await seleccionar("desconocidos", { donde: { estado: "pendiente" }, columnas: "id,pregunta,descripcion,ubicacion", limite: MAX_PENDIENTES });

    const partes = [
      [
        anterior ? `Inventario anterior: ${JSON.stringify(anterior.objetos.map(({ nombre, ubicacion }) => ({ nombre, ubicacion })))}` : "No hay inventario anterior: es la primera foto.",
        zonas.length ? `Zonas con nombre que ha marcado la dueña (coordenadas 0-1000): ${JSON.stringify(zonas.slice(0, 20).map((z) => ({
          nombre: corto(z.nombre, 40), box_2d: [z.y, z.x, z.y + z.h, z.x + z.w].map((n) => Math.round(n * 1000)),
        })))}` : "",
        propios.length ? `Objetos de la dueña: ${propios.map((o) => `${o.nombre}${o.descripcion ? ` (${o.descripcion})` : ""}`).join("; ")}.` : "",
        nada ? `Cosas que la dueña dijo que "no son nada" (no preguntes por ellas): ${nada}.` : "",
        pendientes.length ? `Preguntas pendientes (no repitas): ${pendientes.map((p) => p.descripcion || p.pregunta || p.ubicacion).join("; ")}.` : "",
      ].filter(Boolean).join("\n"),
    ];
    for (const o of propios.filter((o) => o.foto).slice(0, MAX_REFERENCIAS)) {
      try { partes.push(`Foto de referencia de «${o.nombre}»:`, imagen(o.foto)); } catch {}
    }
    partes.push("Foto actual de la habitación:", imagen(foto));

    const r = await generar({ tipo: "vista", sistema: SISTEMA, partes, esquema: ESQUEMA, temperatura: 0.1 });

    const objetos = (r.objetos || []).slice(0, 60).map((o) => ({ nombre: corto(o.nombre, 60), ubicacion: corto(o.ubicacion, 120), caja: caja(o.box_2d) }))
      .filter((o) => o.nombre);
    let cambios = anterior ? (r.cambios || []).map((c) => corto(c, 160)).filter(Boolean).slice(0, 20) : [];
    // Por si Gemini no lo dice: si la lista de objetos es distinta, se compara también a mano.
    if (anterior && !r.oscuro && !cambios.length) cambios = aparecidos(anterior.objetos, objetos);
    const resumen = corto(r.resumen, 400) || (objetos.length ? `Veo ${objetos.map((o) => `${o.nombre} ${o.ubicacion}`).join(", ")}.` : "No veo objetos sueltos.");

    // A oscuras no se apunta nada (si no, parecería que han desaparecido todas las cosas).
    const guardada = !r.oscuro && (cambios.length > 0 || !anterior);
    if (guardada) await guardarObservacion({ motivo, resumen, cambios, objetos: objetos.map(({ nombre, ubicacion }) => ({ nombre, ubicacion })) });
    if (!r.oscuro) {
      await insertar("fotos", { foto });
      await podar("fotos", FOTOS_GUARDADAS);
    }

    let pregunta = null;
    const p = r.pregunta?.[0];
    if (p?.texto && pendientes.length < MAX_PENDIENTES && esImagen(miniatura, 80_000)) {
      pregunta = await insertar("desconocidos", {
        pregunta: corto(p.texto, 300), descripcion: corto(p.descripcion, 200), sugerencia: corto(p.sugerencia, 60) || null,
        ubicacion: corto(p.ubicacion, 120), caja: caja(p.box_2d), recorte: miniatura, estado: "pendiente",
      });
    }
    res.status(200).json({ guardada, oscuro: Boolean(r.oscuro), resumen, cambios, objetos, pregunta: pregunta ? { id: pregunta.id, texto: pregunta.pregunta } : null });
  } catch (e) {
    console.error(e);
    res.status(e.cuota ? 429 : 500).json({ error: e.message, cuota: Boolean(e.cuota) });
  }
}

// Qué objetos han aparecido o desaparecido (solo por el nombre: el sitio lo describe Gemini con palabras distintas cada vez).
const clave = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^(el|la|los|las|un|una|mi|mis) /, "").trim();
function aparecidos(antes = [], ahora = []) {
  const a = new Set(antes.map((o) => clave(o.nombre))), b = new Set(ahora.map((o) => clave(o.nombre)));
  return [
    ...ahora.filter((o) => !a.has(clave(o.nombre))).map((o) => `ha aparecido ${o.nombre} ${o.ubicacion}`),
    ...antes.filter((o) => !b.has(clave(o.nombre))).map((o) => `ya no veo ${o.nombre} ${o.ubicacion}`),
  ];
}

// Formato antiguo: el móvil ya trae la lista de objetos (detector YOLO, sin Gemini).
async function sinFoto(req, res, anterior) {
  const { objetos = [], motivo = "movimiento" } = req.body || {};
  if (!Array.isArray(objetos)) return res.status(400).json({ error: "objetos debe ser una lista" });
  const limpios = objetos.slice(0, 50).map((o) => ({ nombre: corto(o.nombre, 60), ubicacion: corto(o.ubicacion, 100) }));
  const cambios = compararInventarios(anterior?.objetos, limpios);
  const resumen = limpios.length ? `Veo ${limpios.map((o) => `${o.nombre} ${o.ubicacion}`).join(", ")}.` : "No reconozco ningún objeto.";
  const guardada = cambios.length > 0 || !anterior;
  if (guardada) await guardarObservacion({ motivo, resumen, cambios, objetos: limpios });
  res.status(200).json({ guardada, resumen, cambios });
}
