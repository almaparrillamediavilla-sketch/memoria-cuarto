// Protege la API con un código secreto compartido (APP_TOKEN).
export function autorizado(req, res) {
  const esperado = process.env.APP_TOKEN;
  if (!esperado) return true; // sin APP_TOKEN (solo para pruebas locales)
  const recibido = req.headers["x-token"];
  if (recibido === esperado) return true;
  res.status(401).json({ error: "Código de acceso incorrecto." });
  return false;
}

export function ahoraLegible(fecha = new Date()) {
  return fecha.toLocaleString("es-ES", {
    timeZone: process.env.ZONA_HORARIA || "Europe/Madrid",
    weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}
