// Detector de objetos YOLO11n (Ultralytics) ejecutado DENTRO del móvil con ONNX Runtime Web.
// Más preciso que COCO-SSD y con recuadros más ajustados. Reconoce las 80 categorías de COCO.
// Modelo: public/modelos/yolo11n.onnx (10 MB, se descarga una vez y queda en caché).
// Licencia del modelo: AGPL-3.0 (gratis para uso personal).
// Usa la variable global `ort`, que carga camara.html.

const VERSION_ORT = "1.20.1";
const LADO = 416; // tamaño de entrada con el que se exportó el modelo

const NOMBRES = ["person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
  "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear",
  "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball",
  "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle", "wine glass", "cup",
  "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza",
  "donut", "cake", "chair", "couch", "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote",
  "keyboard", "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors",
  "teddy bear", "hair drier", "toothbrush"];

let sesion = null;
const lienzo = Object.assign(document.createElement("canvas"), { width: LADO, height: LADO });
const ctx = lienzo.getContext("2d", { willReadFrequently: true });

export async function cargarYolo() {
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${VERSION_ORT}/dist/`;
  ort.env.wasm.numThreads = 1; // sin aislamiento entre orígenes no hay hilos; así no avisa
  sesion = await ort.InferenceSession.create("/modelos/yolo11n.onnx", { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
}

const iou = (a, b) => {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const i = w * h;
  return i / (a[2] * a[3] + b[2] * b[3] - i);
};

// Igual que COCO-SSD: devuelve [{ bbox: [x, y, w, h], class, score }] en píxeles de la fuente.
export async function detectar(fuente, max = 30, minimo = 0.35) {
  const W = fuente.videoWidth || fuente.width, H = fuente.videoHeight || fuente.height;
  const k = LADO / Math.max(W, H);
  ctx.fillStyle = "rgb(114,114,114)";
  ctx.fillRect(0, 0, LADO, LADO);
  ctx.drawImage(fuente, 0, 0, W * k, H * k);
  const px = ctx.getImageData(0, 0, LADO, LADO).data, n = LADO * LADO;
  const datos = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    datos[i] = px[i * 4] / 255; datos[n + i] = px[i * 4 + 1] / 255; datos[2 * n + i] = px[i * 4 + 2] / 255;
  }
  const salida = await sesion.run({ [sesion.inputNames[0]]: new ort.Tensor("float32", datos, [1, 3, LADO, LADO]) });
  const t = salida[sesion.outputNames[0]]; // [1, 84, N]: cx, cy, w, h y 80 puntuaciones
  const N = t.dims[2], o = t.data, candidatos = [];
  for (let j = 0; j < N; j++) {
    let mejor = 0, clase = -1;
    for (let c = 0; c < 80; c++) { const s = o[(4 + c) * N + j]; if (s > mejor) { mejor = s; clase = c; } }
    if (mejor < minimo) continue;
    const cx = o[j], cy = o[N + j], w = o[2 * N + j], h = o[3 * N + j];
    const x = Math.max(0, (cx - w / 2) / k), y = Math.max(0, (cy - h / 2) / k);
    candidatos.push({ bbox: [x, y, Math.min(w / k, W - x), Math.min(h / k, H - y)], class: NOMBRES[clase], score: mejor });
  }
  // Quita recuadros repetidos del mismo objeto
  candidatos.sort((a, b) => b.score - a.score);
  const res = [];
  for (const c of candidatos) {
    if (res.some((r) => r.class === c.class && iou(r.bbox, c.bbox) > 0.45)) continue;
    res.push(c);
    if (res.length >= max) break;
  }
  return res;
}
