// El "cerebro" gratuito: entiende frases sencillas en español con reglas,
// sin ninguna IA de pago. Distingue preguntas ("¿dónde está…?") de cosas
// que le cuentas ("he guardado el pasaporte en el cajón").
import { SINONIMOS } from "../public/objetos.js";

const ZONA = process.env.ZONA_HORARIA || "Europe/Madrid";

export const normalizar = (s = "") =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

const VACIAS = new Set(("el la los las lo un una unos unas mi mis tu tus su sus de del al y que se me te " +
  "esta estan estaba estaban he has ha dejado guardado puesto metido deje guarde puse meti tengo tenia " +
  "quedo quedaron donde ahora por favor oye casa jarvis esto este estos estas eso es son mira aqui hay").split(" "));

const singular = (p) => (p.length > 4 && p.endsWith("es") && !p.endsWith("ies") ? p.slice(0, -2) : p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p);

// Palabras importantes de un nombre: "mis llaves de casa" → ["llave", "casa"]
function claves(texto) {
  return normalizar(texto).split(" ").filter((p) => p.length > 1 && !VACIAS.has(p))
    .map(singular).map((p) => SINONIMOS[p] || p);
}

function coincide(buscado, nombre) {
  const a = claves(buscado), b = new Set(claves(nombre));
  return a.length > 0 && a.some((p) => b.has(p));
}

// "mi pasaporte" → "tu pasaporte" (para contestar)
const aTu = (s) => s.replace(/\bmis\b/gi, "tus").replace(/\bmi\b/gi, "tu").replace(/\bme\b/gi, "te");
const esPlural = (s) => /s$/.test(normalizar(s).split(" ").filter((p) => !VACIAS.has(p)).pop() || "");
const lo = (s) => (esPlural(s) ? (/\blas\b|as$/.test(normalizar(s)) ? "las" : "los") : /\bla\b|a$/.test(normalizar(s)) ? "la" : "lo");

export function cuando(iso) {
  const d = new Date(iso);
  const dia = (x) => x.toLocaleDateString("es-ES", { timeZone: ZONA });
  const horaTxt = d.toLocaleTimeString("es-ES", { timeZone: ZONA, hour: "2-digit", minute: "2-digit" });
  const hoy = new Date(), ayer = new Date(Date.now() - 86400000);
  if (dia(d) === dia(hoy)) return `hoy a las ${horaTxt}`;
  if (dia(d) === dia(ayer)) return `ayer a las ${horaTxt}`;
  return `el ${d.toLocaleDateString("es-ES", { timeZone: ZONA, weekday: "long", day: "numeric" })} a las ${horaTxt}`;
}

const PREP = "(en|dentro de|dentro del|encima de|encima del|debajo de|debajo del|sobre|detras de|detras del|al lado de|al lado del|junto a|junto al|cerca de|cerca del)";
const PATRONES_NOTA = [
  // "he guardado el pasaporte en el primer cajón"
  new RegExp(`(?:he |acabo de |ya )?(?:guardad|metid|dejad|puest|colocad|escondid|guarda|mete|deja|pon|coloca)\\w* (.+?) ${PREP} (.+)`),
  // "guardo / meto / dejé las llaves en la caja"
  new RegExp(`(?:guardo|meto|dejo|pongo|escondo|guarde|meti|deje|puse|escondi|tengo) (.+?) ${PREP} (.+)`),
  // "el pasaporte está en el cajón" / "esto es mi disco duro, lo guardo en el armario"
  new RegExp(`(.+?) (?:esta|estan|va|van|(?:lo|la|los|las) (?:guardo|meto|dejo|pongo|tengo|he guardado|he dejado|he metido|he puesto)) ${PREP} (.+)`),
];

function limpiarObjeto(s) {
  return s.replace(/^(mira|oye|vale|bueno|pues)\s+/, "")
    .replace(/^(esto|este|esta|estos|estas|eso|esa|ese) (es|son)\s+/, "")
    .replace(/\s+(lo|la|los|las)$/, "").trim();
}

// Recupera las tildes del texto original para guardar algo bonito.
function conTildes(original, normalizado) {
  const palabras = original.replace(/[¿?¡!.,;:«»"]/g, " ").split(/\s+/).filter(Boolean);
  const mapa = new Map(palabras.map((p) => [normalizar(p), p.toLowerCase()]));
  return normalizado.split(" ").map((p) => mapa.get(p) || p).join(" ");
}

export function entenderNota(textoOriginal) {
  const t = normalizar(textoOriginal);
  if (/\bdonde\b/.test(t)) return null;
  for (const re of PATRONES_NOTA) {
    const m = t.match(re);
    if (!m) continue;
    const objeto = limpiarObjeto(m[1]);
    if (!claves(objeto).length) continue;
    return { nombre: conTildes(textoOriginal, objeto), ubicacion: conTildes(textoOriginal, `${m[2]} ${m[3]}`) };
  }
  return null;
}

function buscarObjeto(t) {
  const despues = t.split(/\bdonde\b/)[1] ?? "";
  return despues.split(" ").filter((p) => p && !VACIAS.has(p)).join(" ");
}

// "contado": me lo dijiste; "aprendido": me dijiste qué era algo que vi. El resto son vistazos de la cámara.
const esCamara = (o) => o.motivo !== "contado" && o.motivo !== "aprendido";

// observaciones: de más antigua a más reciente
const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function responder(textoOriginal, observaciones) {
  const r = responderSinFormato(textoOriginal, observaciones);
  return { ...r, respuesta: mayuscula(r.respuesta) };
}

function responderSinFormato(textoOriginal, observaciones) {
  const t = normalizar(textoOriginal);
  if (!t) return { tipo: "pregunta", respuesta: "No te he oído bien." };

  // 0. Enseñarle un objeto (solo se puede delante de la cámara)
  if (/^(aprende|aprender|ensena|te voy a ensenar|te enseno|memoriza)\b/.test(t)) {
    return { tipo: "pregunta", respuesta: "Para enseñarme un objeto, ponlo delante del móvil de la habitación y di «oye casa, aprende esto». " +
      "También puedes hacerle una foto con el botón 📷 y decirme qué es, o contestar a las «Preguntas de la cámara»." };
  }

  // 1. Algo que me cuentas
  const nota = entenderNota(textoOriginal);
  if (nota) {
    const resp = `Vale, apunto que ${aTu(nota.nombre)} ${esPlural(nota.nombre) ? "están" : "está"} ${aTu(nota.ubicacion)}.`;
    return { tipo: "nota", respuesta: resp, recordar: { resumen: `Me contaste que ${nota.nombre} ${esPlural(nota.nombre) ? "están" : "está"} ${nota.ubicacion}.`, objetos: [nota] } };
  }

  const camara = observaciones.filter(esCamara);
  const ultimaCamara = camara.at(-1);

  // 2. ¿Qué ha cambiado?
  if (/cambiad|novedad|que ha pasado|que se ha movido|movimiento/.test(t)) {
    const desde = /ayer/.test(t) ? Date.now() - 2 * 86400000 : Date.now() - 86400000;
    const cambios = camara.filter((o) => new Date(o.creado) > desde && o.cambios?.length).slice(-5);
    if (!cambios.length) return { tipo: "pregunta", respuesta: "No he visto cambios en las últimas horas." };
    return { tipo: "pregunta", respuesta: cambios.map((o) => `${cuando(o.creado)}, ${o.cambios.join(", ")}`).join(". ") + "." };
  }

  // 3. ¿Qué ves?
  if (/que (ves|hay|estas viendo|tienes delante)|inventario/.test(t) && !/donde/.test(t)) {
    if (!ultimaCamara?.objetos?.length) return { tipo: "pregunta", respuesta: "Ahora mismo no reconozco ningún objeto." };
    return { tipo: "pregunta", respuesta: `Ahora veo ${ultimaCamara.objetos.map((o) => `${o.nombre} ${o.ubicacion}`).join(", ")}.` };
  }

  // 4. ¿Dónde está…?
  if (/\bdonde\b/.test(t)) {
    const buscado = buscarObjeto(t);
    if (!buscado) return { tipo: "pregunta", respuesta: "¿Qué estás buscando? Dime, por ejemplo: dónde está el móvil." };
    const encontrados = [];
    for (const o of observaciones) for (const obj of o.objetos || []) if (coincide(buscado, obj.nombre)) encontrados.push({ o, obj });
    if (!encontrados.length) {
      return { tipo: "pregunta", respuesta: `No tengo nada apuntado sobre ${conTildes(textoOriginal, buscado)}. ` +
        "Por la cámara reconozco cosas como el móvil, el portátil, tazas, botellas, libros o mochilas, y lo que me enseñes. " +
        "Para enseñarme algo, ponlo delante de la cámara y di «oye casa, aprende esto», o cuéntame dónde lo guardas." };
    }
    const { o, obj } = encontrados.at(-1);
    const nombre = aTu(obj.nombre);
    if (o.motivo === "aprendido") {
      return { tipo: "pregunta", respuesta: `Lo último que sé es que vi ${nombre} ${cuando(o.creado)}, ${obj.ubicacion} (tú me dijiste qué era).` };
    }
    if (!esCamara(o)) {
      return { tipo: "pregunta", respuesta: `Me dijiste ${cuando(o.creado)} que ${nombre} ${esPlural(obj.nombre) ? "estaban" : "estaba"} ${aTu(obj.ubicacion)}.` };
    }
    let resp = `Vi ${nombre} ${cuando(o.creado)}, ${obj.ubicacion}.`;
    const sigue = ultimaCamara === o || ultimaCamara?.objetos?.some((x) => coincide(buscado, x.nombre));
    if (sigue && ultimaCamara !== o) resp += " Y sigue ahí.";
    else if (!sigue) {
      resp += ` Después dejé de ver${lo(obj.nombre)}, así que puede que ${esPlural(obj.nombre) ? "los" : "lo"} hayas cogido.`;
      const notaAntes = encontrados.filter((e) => e.o.motivo === "contado").at(-1);
      if (notaAntes) resp += ` Antes me dijiste que ${esPlural(notaAntes.obj.nombre) ? "estaban" : "estaba"} ${aTu(notaAntes.obj.ubicacion)}.`;
    }
    return { tipo: "pregunta", respuesta: resp };
  }

  return { tipo: "pregunta", respuesta: "No te he entendido. Pregúntame dónde está algo, o cuéntame dónde guardas algo, por ejemplo: he guardado el pasaporte en el primer cajón." };
}

// Compara dos inventarios de la cámara y describe qué ha cambiado.
export function compararInventarios(antes = [], ahora = []) {
  const cambios = [];
  const restantes = [...antes];
  for (const obj of ahora) {
    const i = restantes.findIndex((a) => a.nombre === obj.nombre && a.ubicacion === obj.ubicacion);
    if (i >= 0) { restantes.splice(i, 1); continue; }
    const j = restantes.findIndex((a) => a.nombre === obj.nombre);
    if (j >= 0) { cambios.push(`${obj.nombre} se ha movido ${obj.ubicacion.replace(/^en /, "a ")}`); restantes.splice(j, 1); }
    else cambios.push(`ha aparecido ${obj.nombre} ${obj.ubicacion}`);
  }
  for (const a of restantes) cambios.push(`ya no veo ${a.nombre} ${a.ubicacion}`);
  return cambios;
}
