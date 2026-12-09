// Protege la API con un código secreto compartido (APP_TOKEN).
export function autorizado(req, res) {
  const esperado = process.env.APP_TOKEN;
  if (!esperado) {
    if (!process.env.VERCEL) return true; // sin APP_TOKEN: solo para pruebas locales
    res.status(503).json({ error: "Falta configurar APP_TOKEN en Vercel." });
    return false;
  }
  const recibido = req.headers["x-token"];
  if (recibido === esperado) return true;
  res.status(401).json({ error: "Código de acceso incorrecto." });
  return false;
}
