// POST /api/hablar  { texto, foto?, miniatura?, historial? }
// Preguntas ("¿dónde está el móvil?"), cosas que le cuentas ("he guardado el pasaporte en el cajón")
// o que le enseñas ("esto son mis llaves" + foto). Con Gemini entiende cualquier forma de decirlo;
// sin él (o si se acaba el cupo) contesta el cerebro de reglas de siempre.
import { autorizado } from "../lib/auth.js";
import { responder } from "../lib/cerebro.js";
import { T, ahoraEnEspana, esImagen, generar, hayGemini, horaEspana, imagen } from "../lib/gemini.js";
import { FONDO, borrar, guardarAprendido, guardarObservacion, seleccionar, ultimasObservaciones } from "../lib/store.js";

const SISTEMA = `Eres el asistente de "Memoria del cuarto": un móvil viejo con cámara vigila el dormitorio de su dueña y apunta en un diario dónde están las cosas. Ella te pregunta dónde dejó algo, te cuenta dónde guarda cosas o te enseña objetos.
Cómo contestar:
- En español, cálido y muy breve (una a tres frases): tu respuesta se leerá en voz alta. Sin markdown, sin listas, sin emojis.
- Para "¿dónde está X?": busca en el diario la entrada más reciente donde aparezca X (o algo equivalente: "móvil" = "teléfono", "portátil" = "ordenador"…) y di dónde estaba y cuándo ("esta mañana a las 9:40", "ayer por la noche"). Si lo que ella te contó es más reciente que lo que vio la cámara, manda lo que te contó, y al revés. Si la cámara vio que desapareció de un sitio, dilo. Si no aparece, dilo con sinceridad y sugiere dónde mirar según dónde suele estar.
- Si hay una foto, úsala: es lo que ve la cámara ahora o lo que te enseña ella.
- No te inventes nada que no esté en el diario o en las fotos.
- Si te cuenta dónde ha dejado o guardado algo, apúntalo en "notas" (nombre con artículo y ubicación) y confírmalo.
- Si te enseña un objeto o te dice qué es algo ("esto son mis llaves", "la caja roja es la de Navidad"), apúntalo en "aprender" con su nombre y una descripción visual útil para reconocerlo en la cámara (color, forma, tamaño, texto que lleve), y confírmalo.
- Si te pide olvidar un objeto que le enseñó, ponlo en "olvidar".`;

const ESQUEMA = T.objeto({
  respuesta: T.texto("lo que se le dice, corto y natural, para leerlo en voz alta"),
  notas: T.lista(T.objeto({ nombre: T.texto(), ubicacion: T.texto() })),
  aprender: T.lista(T.objeto({ nombre: T.texto(), descripcion: T.texto() })),
  olvidar: T.lista(T.texto()),
});

const corto = (s, n) => String(s ?? "").trim().slice(0, n);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  if (!autorizado(req, res)) return;
  const texto = corto(req.body?.texto, 500);
  if (!texto) return res.status(400).json({ error: "No he oído nada" });
  let aviso = null;
  try {
    if (hayGemini()) {
      try { return res.status(200).json(await conGemini(req.body, texto)); }
      catch (e) {
        console.error(e);
        aviso = e.cuota ? "Se ha gastado el cupo gratuito de Gemini; contesto con lo básico." : "Gemini no ha respondido; contesto con lo básico.";
      }
    }
    const r = responder(texto, await ultimasObservaciones(1000));
    if (r.tipo === "nota") await guardarObservacion({ motivo: "contado", resumen: r.recordar.resumen, cambios: [], objetos: r.recordar.objetos });
    res.status(200).json({ tipo: r.tipo, respuesta: r.respuesta, aviso });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}

async function conGemini({ foto, miniatura, historial = [] }, texto) {
  const obs = await ultimasObservaciones(600);
  // Todo lo que te ha contado + lo último que ha visto la cámara (sin pasarse de largo).
  const contado = obs.filter((o) => o.motivo === "contado" || o.motivo === "aprendido");
  const visto = obs.filter((o) => o.motivo !== "contado" && o.motivo !== "aprendido").slice(-60);
  const diario = [...contado.slice(-80), ...visto].sort((a, b) => (a.creado < b.creado ? -1 : 1)).map((o) => {
    const quien = o.motivo === "contado" ? "ELLA ME CONTÓ" : o.motivo === "aprendido" ? "ELLA ME DIJO QUÉ ERA" : "LA CÁMARA VIO";
    const cosas = o.objetos?.length ? ` Objetos: ${o.objetos.map((x) => `${x.nombre} (${x.ubicacion})`).join("; ")}.` : "";
    const cambios = o.cambios?.length ? ` Cambios: ${o.cambios.join("; ")}.` : "";
    return `[${horaEspana(o.creado)}] ${quien}: ${o.resumen}${cambios}${cosas}`;
  });
  const propios = (await seleccionar("aprendidos", { columnas: "nombre,descripcion", orden: "nombre.asc" })).filter((a) => a.nombre !== FONDO);

  const partes = [[
    `Ahora es ${ahoraEnEspana()} (hora de España).`,
    propios.length ? `Objetos que te ha enseñado: ${propios.map((o) => `${o.nombre}${o.descripcion ? ` (${o.descripcion})` : ""}`).join("; ")}.` : "Todavía no te ha enseñado ningún objeto.",
    `Diario (de más antiguo a más reciente):\n${diario.join("\n") || "(vacío)"}`,
    historial.length ? `Conversación reciente:\n${historial.slice(-6).map((h) => `${h.yo ? "Tú" : "Ella"}: ${corto(h.texto, 300)}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n")];

  if (esImagen(foto)) partes.push("Foto que acompaña a lo que dice (lo que ve la cámara ahora o lo que te enseña):", imagen(foto));
  else {
    const [ultima] = await seleccionar("fotos", { limite: 1 });
    if (ultima) partes.push(`Última foto de la cámara (${horaEspana(ultima.creado)}):`, imagen(ultima.foto));
  }
  partes.push(`Ella dice: «${texto}»`);

  const r = await generar({ tipo: "chat", sistema: SISTEMA, partes, esquema: ESQUEMA, temperatura: 0.3 });

  const notas = (r.notas || []).filter((n) => n.nombre && n.ubicacion).slice(0, 5);
  for (const n of notas) {
    await guardarObservacion({
      motivo: "contado", resumen: `Me dijiste que ${corto(n.nombre, 60)} está ${corto(n.ubicacion, 120)}.`, cambios: [],
      objetos: [{ nombre: corto(n.nombre, 60), ubicacion: corto(n.ubicacion, 120) }],
    });
  }
  const aprendidos = [];
  for (const a of (r.aprender || []).filter((a) => a.nombre).slice(0, 3)) {
    aprendidos.push(await guardarAprendido({
      nombre: corto(a.nombre, 60), descripcion: corto(a.descripcion, 300),
      foto: esImagen(miniatura, 80_000) && r.aprender.length === 1 ? miniatura : undefined,
    }));
  }
  const olvidados = [];
  for (const nombre of (r.olvidar || []).slice(0, 3)) {
    const fila = propios.find((p) => p.nombre.toLowerCase() === String(nombre).toLowerCase());
    if (fila) { await borrar("aprendidos", { nombre: fila.nombre }); olvidados.push(fila.nombre); }
  }
  return {
    tipo: notas.length ? "nota" : aprendidos.length ? "aprendido" : "respuesta",
    respuesta: corto(r.respuesta, 1000) || "Perdona, no sé qué contestar.",
    aprendidos, olvidados,
  };
}
