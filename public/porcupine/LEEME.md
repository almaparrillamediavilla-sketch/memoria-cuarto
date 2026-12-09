# Palabra de activación (Porcupine)

- `porcupine_params_es.pv`: modelo en español (para tu palabra propia).
- `porcupine_params.pv`: modelo en inglés (para la palabra incluida "Jarvis").

Para usar una palabra propia en español (por ejemplo "oye casa"):
1. En console.picovoice.ai → Porcupine → idioma **Spanish** → escribe la frase → *Train*.
2. Descarga el resultado para la plataforma **Web (WASM)**.
3. Renombra el archivo `.ppn` a `palabra.ppn` y ponlo en esta carpeta.

Si no hay `palabra.ppn`, se usa "Jarvis".
