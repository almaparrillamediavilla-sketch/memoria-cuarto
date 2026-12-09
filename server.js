// Servidor local: el mismo código que en Vercel, pero en tu PC, Raspberry o en el móvil con Termux.
//   node server.js        →  http://localhost:3000
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

// Carga .env sin dependencias
if (fs.existsSync(".env")) {
  for (const linea of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = linea.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const rutas = {
  "/api/observar": (await import("./api/observar.js")).default,
  "/api/hablar": (await import("./api/hablar.js")).default,
  "/api/config": (await import("./api/config.js")).default,
  "/api/diario": (await import("./api/diario.js")).default,
  "/api/aprendidos": (await import("./api/aprendidos.js")).default,
  "/api/desconocidos": (await import("./api/desconocidos.js")).default,
};
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".md": "text/plain; charset=utf-8" };
const PUBLICO = path.resolve("public");

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };

  const api = rutas[url.pathname];
  if (api) {
    req.query = Object.fromEntries(url.searchParams);
    let cuerpo = "";
    for await (const trozo of req) cuerpo += trozo;
    try { req.body = cuerpo ? JSON.parse(cuerpo) : {}; } catch { return res.status(400).json({ error: "JSON inválido" }); }
    return api(req, res);
  }

  let archivo = path.join(PUBLICO, url.pathname === "/" ? "index.html" : url.pathname);
  if (!archivo.startsWith(PUBLICO)) return res.status(403).end();
  if (!path.extname(archivo) && !fs.existsSync(archivo)) archivo += ".html";
  fs.readFile(archivo, (err, datos) => {
    if (err) return res.status(404).end("No encontrado");
    res.setHeader("Content-Type", TIPOS[path.extname(archivo)] || "application/octet-stream");
    res.end(datos);
  });
});

const PUERTO = Number(process.env.PORT) || 3000;
servidor.listen(PUERTO, () => {
  console.log(`Memoria del cuarto en http://localhost:${PUERTO}`);
  console.log(`  Asistente: /      Cámara: /camara`);
  if (!process.env.APP_TOKEN) console.log("  Aviso: sin APP_TOKEN la API está abierta. Ponlo en .env.");
});
