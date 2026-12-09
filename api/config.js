// GET /api/config → ajustes que necesita el navegador (protegidos con APP_TOKEN).
import { autorizado } from "../lib/auth.js";

export default function handler(req, res) {
  if (!autorizado(req, res)) return;
  res.status(200).json({
    picovoiceKey: process.env.PICOVOICE_ACCESS_KEY || null,
    palabra: process.env.PALABRA_ACTIVACION || null,
  });
}
