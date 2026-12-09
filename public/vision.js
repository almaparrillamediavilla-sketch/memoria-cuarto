// Visión propia: aprender TUS objetos, gratis y dentro del móvil.
//
// - MobileNet convierte cada imagen en una "huella" de 512 números que resume cómo es.
// - Para reconocer, se compara la huella con las de los ejemplos que le has enseñado
//   (el vecino más parecido gana). No hay que entrenar nada pesado: aprender es guardar huellas.
// - Tesseract lee el texto que llevan las cajas, etiquetas, libros…
// Usa la variable global `tf` (TensorFlow.js), que carga camara.html.

const URL_MOBILENET = "https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.50_224/model.json";
const URL_TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
export const FONDO = "__fondo__"; // ejemplos de "no es nada" (fondo de la habitación)

// Parecido (0-1) a partir del cual se fía, y franja en la que duda y te pregunta.
export const SEGURO = 0.82;
export const DUDA = 0.72;

let extractor = null;

export async function cargarExtractor() {
  const base = await tf.loadLayersModel(URL_MOBILENET);
  extractor = tf.model({ inputs: base.inputs, outputs: base.getLayer("global_average_pooling2d_1").output });
  tf.tidy(() => extractor.predict(tf.zeros([1, 224, 224, 3]))); // calienta el modelo
}

// Recorta una región [x, y, w, h] (en píxeles de la fuente) a un cuadrado de `lado` px.
// Si la región no es cuadrada, se amplía la parte corta para no deformar el objeto.
export function recortar(fuente, [x, y, w, h], lado = 224) {
  const W = fuente.videoWidth || fuente.width, H = fuente.videoHeight || fuente.height;
  const l = Math.min(Math.max(w, h), W, H);
  const cx = x + w / 2, cy = y + h / 2;
  const sx = Math.min(Math.max(0, cx - l / 2), W - l), sy = Math.min(Math.max(0, cy - l / 2), H - l);
  const c = Object.assign(document.createElement("canvas"), { width: lado, height: lado });
  c.getContext("2d").drawImage(fuente, sx, sy, l, l, 0, 0, lado, lado);
  c.region = [sx, sy, l, l];
  return c;
}

// Huellas de varios recortes de 224×224 (en tandas pequeñas para no ahogar a un móvil viejo).
export async function huellas(lienzos) {
  const res = [];
  for (let i = 0; i < lienzos.length; i += 8) {
    const tanda = lienzos.slice(i, i + 8);
    const t = tf.tidy(() => {
      const lote = tf.stack(tanda.map((c) => tf.browser.fromPixels(c))).toFloat().div(127.5).sub(1);
      const salida = extractor.predict(lote);
      return salida.div(salida.norm("euclidean", 1, true).add(1e-6));
    });
    for (const fila of await t.array()) res.push(Float32Array.from(fila));
    t.dispose();
    await new Promise((r) => setTimeout(r, 0)); // deja respirar a la página
  }
  return res;
}

// Guardado compacto: 512 bytes + escala, en base64 (≈700 caracteres por huella).
export function codificar(h) {
  let max = 0;
  for (const v of h) max = Math.max(max, v);
  const q = new Uint8Array(h.length);
  for (let i = 0; i < h.length; i++) q[i] = Math.round((Math.max(0, h[i]) / (max || 1)) * 255);
  let bin = "";
  for (const b of q) bin += String.fromCharCode(b);
  return { s: +max.toFixed(5), q: btoa(bin) };
}

export function decodificar({ s, q }) {
  const bin = atob(q), h = new Float32Array(bin.length);
  let n = 0;
  for (let i = 0; i < bin.length; i++) { h[i] = (bin.charCodeAt(i) / 255) * s; n += h[i] * h[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < h.length; i++) h[i] /= n;
  return h;
}

const parecido = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// ---------- Lo que conoce ----------
let clases = []; // [{ nombre, ejemplos: [Float32Array] }]

export function ponerClases(objetos) {
  clases = objetos.map((o) => ({ nombre: o.nombre, ejemplos: (o.ejemplos || []).map(decodificar) }));
}
export const conoceAlgo = () => clases.some((c) => c.nombre !== FONDO && c.ejemplos.length);
export const nombresConocidos = () => clases.filter((c) => c.nombre !== FONDO).map((c) => c.nombre);

// Devuelve el objeto más parecido: { nombre, sim, fondo } (fondo = parecido con "no es nada").
export function clasificar(h) {
  let mejor = { nombre: null, sim: 0 }, fondo = 0;
  for (const c of clases) {
    let m = 0;
    for (const e of c.ejemplos) m = Math.max(m, parecido(h, e));
    if (c.nombre === FONDO) fondo = m;
    else if (m > mejor.sim) mejor = { nombre: c.nombre, sim: m };
  }
  return { ...mejor, fondo };
}

// ¿Es este recorte claramente uno de mis objetos? (y no se parece más al fondo)
export const esSeguro = (c) => c.nombre && c.sim >= SEGURO && c.sim > c.fondo + 0.02;

export function parecidoA(h, otras) {
  let m = 0;
  for (const o of otras) m = Math.max(m, parecido(h, o));
  return m;
}

// ---------- Buscar mis objetos por toda la imagen ----------
// Ventanas cuadradas de dos tamaños que recorren la imagen, más las zonas que has dibujado.
export function ventanas(W, H, zonas = []) {
  const res = [];
  for (const f of [0.5, 0.33]) {
    const l = Math.round(H * f), paso = Math.round(l / 2);
    for (let y = 0; y + l <= H + 1; y += paso) for (let x = 0; x + l <= W + 1; x += paso) res.push([x, y, l, l]);
  }
  for (const z of zonas) res.push([z.x * W, z.y * H, z.w * W, z.h * H]);
  return res;
}

// ---------- Leer letras (Tesseract) ----------
let lector = null;
function cargarScript(src) {
  return new Promise((ok, mal) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = Object.assign(document.createElement("script"), { src, onload: ok, onerror: () => mal(new Error("No se pudo cargar " + src)) });
    document.head.append(s);
  });
}

// Lee el texto de un lienzo. Devuelve "" si no hay nada claro. Nunca tarda más de `maxMs`.
export async function leerTexto(lienzo, maxMs = 25_000) {
  const trabajo = (async () => {
    if (!lector) {
      await cargarScript(URL_TESSERACT);
      lector = await Tesseract.createWorker("spa"); // ~2 MB de idioma, se guarda en caché
    }
    const { data } = await lector.recognize(lienzo);
    return (data.words || [])
      .filter((p) => p.confidence > 65 && /^[a-záéíóúüñ0-9]{3,}$/i.test(p.text))
      .slice(0, 4).map((p) => p.text).join(" ");
  })();
  const limite = new Promise((ok) => setTimeout(() => ok(""), maxMs));
  try { return await Promise.race([trabajo, limite]); } catch (e) { console.warn(e); return ""; }
}
