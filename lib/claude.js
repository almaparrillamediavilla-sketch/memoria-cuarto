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

const SISTEMA_HABLAR = `Eres el asistente de memoria de una habitación. Una cámara fija apunta en un diario lo que ve, y la persona también te cuenta cosas.
Recibes lo que la persona acaba de decir, el diario y, a veces, una foto de este momento (puede estar enseñándote un objeto a la cámara).

Decide el tipo:
- "pregunta": quiere saber algo ("¿dónde están mis llaves?", "¿qué ha cambiado hoy?"). Responde usando SOLO el diario (y la foto si ayuda). Da la última ubicación conocida y cuándo se vio. Si luego desapareció de la vista, dilo. Si no aparece, dilo con sinceridad y sugiere dónde mirar; nunca inventes.
- "nota": te cuenta o te enseña algo para que lo recuerdes ("esto es mi disco duro, lo guardo en el armario", "he metido el pasaporte en el primer cajón", "mira, estos son los cascos de mi hermano"). Rellena "recordar": un resumen claro de lo que debes recordar y los objetos con su ubicación. Si te enseña un objeto, descríbelo (color, forma, marca visible) para reconocerlo después. En "respuesta" confirma en una frase lo que has apuntado.

"respuesta" se leerá en voz alta: frases cortas y naturales, sin listas, sin markdown, sin emojis, máximo 3 frases. Español de España, de tú.
Si el tipo es "pregunta", deja "recordar" con resumen vacío y sin objetos.`;

const ESQUEMA_HABLAR = {
  type: "object",
  additionalProperties: false,
  required: ["tipo", "respuesta", "recordar"],
  properties: {
    tipo: { type: "string", enum: ["pregunta", "nota"] },
    respuesta: { type: "string" },
    recordar: {
      type: "object",
      additionalProperties: false,
      required: ["resumen", "objetos"],
      properties: {
        resumen: { type: "string" },
        objetos: ESQUEMA_OBSERVACION.properties.objetos,
      },
    },
  },
};

function textoDe(respuesta) {
  if (respuesta.stop_reason === "refusal") throw new Error("Claude ha rechazado la petición.");
  return respuesta.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

export async function describirFoto({ jpegBase64, inventarioAnterior, notas = [], ahora }) {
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
          {
            type: "text",
            text: `Inventario anterior:\n${previo}\n\n` +
              (notas.length ? `Cosas que la persona te ha contado o enseñado (usa estos nombres si reconoces los objetos):\n${notas.map((n) => `- ${n}`).join("\n")}\n\n` : "") +
              `Fecha y hora de la foto: ${ahora}`,
          },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } },
        ],
      },
    ],
  });
  return JSON.parse(textoDe(respuesta));
}

export async function conversar({ texto, diario, jpegBase64, ahora }) {
  if (DEMO) return demoConversar(texto, diario);
  const contenido = [];
  if (jpegBase64) contenido.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } });
  contenido.push({
    type: "text",
    text: `Diario (de más antiguo a más reciente):\n${diario}\n\nAhora es: ${ahora}\n` +
      (jpegBase64 ? "La foto adjunta es lo que ve la cámara en este momento.\n" : "") +
      `\nLa persona dice: «${texto}»`,
  });
  const respuesta = await claude().beta.messages.create({
    model: MODELO,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA_HABLAR } },
    system: SISTEMA_HABLAR,
    messages: [{ role: "user", content: contenido }],
  });
  return JSON.parse(textoDe(respuesta));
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
function demoConversar(texto, diario) {
  if (!texto.includes("?") && /guard|dej|meto|meti|esto es|mira/i.test(texto)) {
    return {
      tipo: "nota",
      respuesta: `Modo demo. Apuntado: ${texto}`,
      recordar: { resumen: `(demo) Me has contado: ${texto}`, objetos: [] },
    };
  }
  const ultima = diario.trim().split("\n").filter((l) => l.startsWith("[")).pop();
  return {
    tipo: "pregunta",
    respuesta: ultima
      ? `Modo demo. Lo último que tengo anotado es: ${ultima.replace(/^\[[^\]]*\]\s*/, "")}`
      : "Modo demo. Todavía no he visto nada.",
    recordar: { resumen: "", objetos: [] },
  };
}
