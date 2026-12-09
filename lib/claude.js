// Habla con Claude: describe fotos de la habitación y responde preguntas.
import Anthropic from "@anthropic-ai/sdk";

const MODELO = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const DEMO = process.env.DEMO === "1";
let cliente;
const claude = () => (cliente ??= new Anthropic());

// Si Claude rechaza una petición por sus filtros de seguridad, el servidor
// la reintenta con otro modelo automáticamente.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

const ESQUEMA_OBSERVACION = {
  type: "object",
  additionalProperties: false,
  required: ["hay_cambios", "resumen", "cambios", "objetos"],
  properties: {
    hay_cambios: { type: "boolean" },
    resumen: { type: "string" },
    cambios: { type: "array", items: { type: "string" } },
    objetos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["nombre", "ubicacion"],
        properties: { nombre: { type: "string" }, ubicacion: { type: "string" } },
      },
    },
  },
};

const SISTEMA_OBSERVAR = `Eres los ojos de un asistente doméstico. Una cámara fija mira una habitación y te envía una foto cuando algo cambia.
Tu trabajo es llevar un inventario útil para que la persona pueda preguntar después "¿dónde dejé X?".

Reglas:
- Lista los objetos pequeños o movibles que alguien podría buscar (llaves, cartera, móvil, gafas, auriculares, cargadores, mandos, libros, ropa, bolsas, botellas, documentos, herramientas...). No hace falta listar muebles fijos salvo como referencia de ubicación.
- "ubicacion" debe ser concreta y relativa a muebles: "sobre la mesilla, junto a la lámpara", "en la silla del escritorio", "segundo cajón de la cómoda (abierto)".
- Compara con el inventario anterior que te paso: en "cambios" describe qué apareció, qué desapareció o qué se movió, y si alguien metió o sacó algo de un cajón, armario o caja, dilo ("han metido un objeto azul en el primer cajón").
- Si hay una persona, no la describas físicamente; solo lo que hace con los objetos.
- Si la foto está a oscuras o borrosa, dilo en el resumen y deja el inventario anterior sin inventar.
- "hay_cambios" es false si el inventario es esencialmente el mismo.
- Escribe en español.`;

const SISTEMA_PREGUNTAR = `Eres el asistente de memoria de una habitación. Una cámara fija ha ido apuntando en un diario lo que veía.
Respondes preguntas como "¿dónde están mis llaves?" usando SOLO el diario.

Reglas:
- Tu respuesta se leerá en voz alta: frases cortas, naturales, sin listas, sin markdown, sin emojis. Máximo 3 frases salvo que pidan detalle.
- Da la última ubicación conocida y cuándo se vio (por ejemplo "hoy a las 18:30", "ayer por la noche").
- Si el objeto desapareció de la vista después, dilo: "luego alguien lo cogió y no lo he vuelto a ver".
- Si lo metieron en un cajón o armario, dilo aunque ya no se vea.
- Si no aparece en el diario, dilo con sinceridad y sugiere dónde mirar según lo que sí sabes. Nunca inventes.
- Habla en español de España, de tú.`;

function textoDe(respuesta) {
  if (respuesta.stop_reason === "refusal") throw new Error("Claude ha rechazado la petición.");
  return respuesta.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

export async function describirFoto({ jpegBase64, inventarioAnterior, ahora }) {
  if (DEMO) return demoObservacion();
  const previo = inventarioAnterior?.length
    ? inventarioAnterior.map((o) => `- ${o.nombre}: ${o.ubicacion}`).join("\n")
    : "(todavía no hay inventario: es la primera foto)";
  const respuesta = await claude().beta.messages.create({
    model: MODELO,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA_OBSERVACION } },
    system: SISTEMA_OBSERVAR,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `Inventario anterior:\n${previo}\n\nFecha y hora de la foto: ${ahora}` },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } },
        ],
      },
    ],
  });
  return JSON.parse(textoDe(respuesta));
}

export async function responderPregunta({ pregunta, diario, ahora }) {
  if (DEMO) return demoRespuesta(pregunta, diario);
  const respuesta = await claude().beta.messages.create({
    model: MODELO,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "low" },
    system: SISTEMA_PREGUNTAR,
    messages: [
      {
        role: "user",
        content: `Diario de la cámara (de más antiguo a más reciente):\n${diario}\n\nAhora es: ${ahora}\n\nPregunta: ${pregunta}`,
      },
    ],
  });
  return textoDe(respuesta);
}

// --- Modo demo (DEMO=1): sin llamar a la IA, para probar la instalación ---
function demoObservacion() {
  const sitios = ["sobre la mesilla", "en el escritorio, junto al portátil", "encima de la cama", "en la estantería"];
  const sitio = sitios[Math.floor(Math.random() * sitios.length)];
  return {
    hay_cambios: true,
    resumen: `(demo) Habitación iluminada; las llaves están ${sitio}.`,
    cambios: [`(demo) Las llaves se han movido ${sitio}.`],
    objetos: [
      { nombre: "llaves", ubicacion: sitio },
      { nombre: "cargador del móvil", ubicacion: "enchufado junto a la cama" },
    ],
  };
}
function demoRespuesta(pregunta, diario) {
  const ultima = diario.trim().split("\n").filter((l) => l.startsWith("[")).pop();
  return ultima
    ? `Modo demo. Me has preguntado: ${pregunta}. Lo último que tengo anotado es: ${ultima.replace(/^\[[^\]]*\]\s*/, "")}`
    : "Modo demo. Todavía no he visto nada.";
}
