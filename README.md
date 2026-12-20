# NovaAI Studio v1.1 — IA Local (Offline + Modo Web Opcional) & Director de Video Marketing

Aplicación de escritorio nativa para Windows con GPU NVIDIA que combina un **Director de Video Marketing con IA**, **Chat con Visión Multimodal**, **Búsqueda Web / Lector de URLs opcional**, **Base de Conocimiento Offline (RAG)** y **Asistente de Código Local**.

## Novedades v1.1.0

- **Modo Web Opcional (ON/OFF):** Apagado por defecto para mantener privacidad 100% offline. Al activarlo, la IA puede buscar tendencias actuales en internet sin API keys y leer enlaces (`https://...`) para analizar webs o redactar guiones/anuncios.
- **Kit de Marca (Branding):** Guarda tu logo PNG transparente, posición en esquina, tamaño, opacidad, color acento y CTA habitual para aplicarlo automáticamente a tus videos.
- **Audio de Estudio en 1 clic:** Reducción de ruido de fondo (`afftdn`), filtro paso alto (`highpass`), compresor vocal y normalización `-14 LUFS` (`loudnorm`) directamente en FFmpeg.
- **Extractor de Clips Virales:** Analiza videos largos y extrae automáticamente los 3 mejores momentos para Reels, TikTok y Shorts con puntaje y gancho.
- **B-Roll de Imágenes + Portada Thumbnail PNG:** Inserta imágenes de tu producto (en tarjeta superior o pantalla completa con *Ken Burns*) y genera una portada `_thumbnail.png` automática junto al MP4 final.
- **Visión IA Local en el Chat:** Adjunta fotos de productos, flyers o capturas para analizarlas localmente en tu GPU NVIDIA con modelos multimodales (`qwen2.5vl:7b`, `llama3.2-vision:11b`).

## Primeros pasos en Windows

1. Descarga **`NovaAI-Studio-Setup-1.1.0.exe`** (o **`NovaAI-Studio-Portable-1.1.0.exe`**) desde la pestaña **Releases**.
2. Abre **Modelos & GPU**, instala/inicia **Ollama** en 1 clic y descarga los modelos ideales para tu GPU NVIDIA (`qwen2.5:7b`, `qwen2.5-coder:7b` y `qwen2.5vl:7b` para Visión).
3. Configura tu **Kit de Marca** en **Ajustes** si deseas tu logo y CTA en cada video.
4. ¡Listo! Trabaja **100% offline** o enciende **Web Online** solo cuando quieras investigar tendencias o leer páginas web.
