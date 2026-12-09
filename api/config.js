// GET /api/config → ajustes que necesita el navegador (protegidos con APP_TOKEN).
import { autorizado } from "../lib/auth.js";
import { hayGemini } from "../lib/gemini.js";

export default function handler(req, res) {
  if (!autorizado(req, res)) return;
  res.status(200).json({
    gemini: hayGemini(),
    picovoiceKey: process.env.PICOVOICE_ACCESS_KEY || null,
    palabra: process.env.PALABRA_ACTIVACION || null,
  });
}
