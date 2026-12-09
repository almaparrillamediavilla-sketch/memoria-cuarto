// Objetos que el detector (COCO-SSD) sabe reconocer, en español.
// Los que no están aquí (personas, muebles, vehículos…) se ignoran.
export const OBJETOS = {
  backpack: "la mochila", umbrella: "el paraguas", handbag: "el bolso", tie: "la corbata",
  suitcase: "la maleta", frisbee: "el frisbee", "sports ball": "la pelota", skateboard: "el monopatín",
  "tennis racket": "la raqueta", bottle: "la botella", "wine glass": "la copa", cup: "la taza",
  fork: "el tenedor", knife: "el cuchillo", spoon: "la cuchara", bowl: "el cuenco",
  banana: "el plátano", apple: "la manzana", orange: "la naranja", sandwich: "el sándwich",
  pizza: "la pizza", donut: "el dónut", cake: "la tarta", "potted plant": "la planta",
  tv: "la tele", laptop: "el portátil", mouse: "el ratón", remote: "el mando",
  keyboard: "el teclado", "cell phone": "el móvil", book: "el libro", clock: "el reloj",
  vase: "el jarrón", scissors: "las tijeras", "teddy bear": "el peluche", "hair drier": "el secador",
  toothbrush: "el cepillo de dientes", bicycle: "la bicicleta", cat: "el gato", dog: "el perro",
};

// Otras formas de llamar a lo mismo (sin tildes, en singular).
export const SINONIMOS = {
  telefono: "movil", celular: "movil", smartphone: "movil", iphone: "movil",
  ordenador: "portatil", laptop: "portatil", pc: "portatil", computadora: "portatil",
  television: "tele", tv: "tele", monitor: "tele", pantalla: "tele",
  vaso: "taza", tazon: "taza", agua: "botella", termo: "botella",
  control: "mando", mandos: "mando", raton: "raton",
  cartera: "bolso", bolsa: "bolso", riñonera: "bolso", rinonera: "bolso",
  novela: "libro", cuaderno: "libro", libreta: "libro",
  tijera: "tijeras", balon: "pelota", osito: "peluche", despertador: "reloj",
  maceta: "planta", cepillo: "cepillo", plato: "cuenco",
};
