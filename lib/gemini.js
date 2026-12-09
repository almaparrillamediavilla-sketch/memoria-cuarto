// Google Gemini (capa gratuita): ve las fotos y entiende lo que le dices.
// Necesita GEMINI_API_KEY (gratis en https://aistudio.google.com/apikey).
// Ojo: en la capa gratuita Google puede usar lo que le envías para mejorar sus productos.
const BASE = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
const MODELOS = {
  vista: process.env.GEMINI_MODELO_VISTA || "gemini-flash-lite-latest", // rápido y con más cupo: para las fotos
  chat: process.env.GEMINI_MODELO_CHAT || "gemini-flash-lite-latest",   // para hablar contigo (el "flash" normal tarda mucho más)
};
// Si el modelo elegido está saturado o tarda demasiado, se prueba con este (tiene su propio cupo).
const RESERVA = process.env.GEMINI_MODELO_RESERVA || "gemini-2.5-flash-lite";
const sustituto = {}; // si un modelo ya no existe, el que se ha elegido en su lugar

export const hayGemini = () => Boolean(process.env.GEMINI_API_KEY);

export class ErrorCuota extends Error {
  constructor() { super("Se ha gastado el cupo gratuito de Gemini por ahora. Vuelve a probar en un rato."); this.cuota = true; }
}

// "data:image/jpeg;base64,xxxx" → parte de imagen para Gemini
export function imagen(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!m) throw new Error("La imagen no es válida");
  return { inlineData: { mimeType: m[1], data: m[2] } };
}
export const esImagen = (d, max = 3_000_000) => typeof d === "string" && d.length < max && /^data:image\/(jpeg|png|webp);base64,/.test(d);

async function llamar(modelo, cuerpo) {
  return fetch(`${BASE}/models/${modelo}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(22_000),
  }).catch((e) => {
    if (e.name === "TimeoutError" || e.name === "AbortError") return { ok: false, status: 504, text: async () => "Gemini ha tardado demasiado" };
    throw e;
  });
}

// Si Google retira un modelo, se busca otro "flash" que siga existiendo.
async function buscarSustituto() {
  const r = await fetch(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY } });
  if (!r.ok) return null;
  const nombres = ((await r.json()).models || [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => /flash/.test(n) && !/image|tts|audio|live|thinking|exp/.test(n));
  const lite = nombres.filter((n) => /lite/.test(n)), normal = nombres.filter((n) => !/lite/.test(n));
  const orden = (l) => l.sort((a, b) => b.localeCompare(a, "en", { numeric: true })); // la versión más nueva primero
  return [...orden(lite), ...orden(normal)][0] || null; // los "lite" contestan mucho más rápido
}

// Pide a Gemini una respuesta en JSON. `partes`: textos e imágenes, en orden.
export async function generar({ tipo = "chat", sistema, partes, esquema, temperatura = 0.2 }) {
  if (!hayGemini()) throw new Error("Falta GEMINI_API_KEY");
  const cuerpo = {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: [{ role: "user", parts: partes.map((p) => (typeof p === "string" ? { text: p } : p)) }],
    generationConfig: { temperature: temperatura, responseMimeType: "application/json", ...(esquema && { responseSchema: esquema }) },
  };
  let modelo = sustituto[MODELOS[tipo]] || MODELOS[tipo];
  let r;
  for (let intento = 0; intento < 4; intento++) {
    r = await llamar(modelo, cuerpo);
    if (r.ok) break;
    if (r.status === 404 && !sustituto[MODELOS[tipo]]) {
      const otro = await buscarSustituto();
      if (!otro) break;
      sustituto[MODELOS[tipo]] = modelo = otro;
      console.warn(`Gemini: ${MODELOS[tipo]} no existe, uso ${otro}`);
    } else if (r.status === 400 && cuerpo.generationConfig.responseSchema) {
      delete cuerpo.generationConfig.responseSchema; // algún modelo no acepta el esquema: se pide solo JSON
    } else if (r.status === 429 || r.status === 503 || r.status === 504) {
      // Sin cupo, saturado o lento: se prueba una vez con el modelo de reserva.
      if (modelo === RESERVA) break;
      console.warn(`Gemini: ${modelo} respondió ${r.status}, pruebo con ${RESERVA}`);
      modelo = RESERVA;
    } else if (r.status >= 500 && intento < 2) {
      await new Promise((ok) => setTimeout(ok, 1500));
    } else break;
  }
  if (r.status === 429) throw new ErrorCuota();
  if (!r.ok) {
    const txt = await r.text();
    let msg = txt;
    try { msg = JSON.parse(txt).error?.message || txt; } catch {}
    if (r.status === 400 && /api key/i.test(msg)) msg = "La GEMINI_API_KEY no es válida";
    throw new Error(`Gemini ${r.status}: ${String(msg).slice(0, 200)}`);
  }
  const datos = await r.json();
  const texto = (datos.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!texto) throw new Error(`Gemini no ha contestado (${datos.candidates?.[0]?.finishReason || datos.promptFeedback?.blockReason || "vacío"})`);
  try {
    return JSON.parse(texto.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new Error("Gemini ha contestado algo que no es JSON");
  }
}

// Atajos para escribir los esquemas de respuesta.
export const T = {
  texto: (description) => ({ type: "STRING", ...(description && { description }) }),
  si: (description) => ({ type: "BOOLEAN", ...(description && { description }) }),
  lista: (items, description) => ({ type: "ARRAY", items, ...(description && { description }) }),
  objeto: (properties, required = Object.keys(properties)) => ({ type: "OBJECT", properties, required }),
  caja: () => ({ type: "ARRAY", items: { type: "INTEGER" }, description: "[ymin, xmin, ymax, xmax] de 0 a 1000" }),
};

// Fecha y hora en España, para que sepa qué es "hoy" o "esta mañana".
export const ahoraEnEspana = () => new Date().toLocaleString("es-ES", {
  timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});
export const horaEspana = (iso) => new Date(iso).toLocaleString("es-ES", {
  timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
