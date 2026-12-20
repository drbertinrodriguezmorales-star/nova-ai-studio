# NovaAI Studio — IA 100% Offline & Director de Video Marketing (Windows + NVIDIA GPU)

Aplicación de escritorio nativa diseñada desde cero para correr **inteligencia artificial completamente offline** en tu computadora con Windows y GPU NVIDIA, sin suscripciones ni envío de datos a la nube.

## Módulos incluidos

1. **Director de Video Marketing con IA:**
   - Importa un video crudo (`MP4`, `MOV`, `WebM`, `MKV`) y selecciona tu objetivo (**Reels/TikTok Viral 9:16**, **Anuncio de Venta Directa**, **Educativo/Autoridad**, **Testimonio**, **YouTube 16:9**).
   - **Transcripción local en español (Whisper offline)** y **detección automática de silencios** para cortes dinámicos (*jump-cuts*).
   - **Plan de edición creado por tu IA local:** genera gancho inicial (*Hook*), subtítulos animados estilo viral con resaltado de palabras clave, zooms dinámicos (*punch-in*), etalonaje de color, barra de retención superior, llamada a la acción (*CTA*) final, música de fondo local con *auto-ducking* y copy/hashtags listos para publicar.
   - **Edición conversacional:** chatea con el Director IA para ajustar colores, ritmo, textos o formato y renderiza acelerado por **NVIDIA NVENC**.

2. **Chat & Estrategia de Marketing Offline:**
   - Historial guardado localmente en tu PC, respuestas en streaming, plantillas de marketing y conexión directa con tus documentos locales.

3. **Base de Conocimiento Offline (RAG Local):**
   - Indexa archivos **PDF, Word (`.docx`), TXT, Markdown, CSV y JSON** en tu disco para que la IA responda citando tus archivos y cree guiones/videos basados en tu propio negocio.

4. **Asistente de Programación Local:**
   - Abre carpetas de proyectos locales, explora archivos, adjunta múltiples archivos al contexto de tu modelo de código (`qwen2.5-coder`) y aplica cambios con confirmación.

5. **Gestor de Modelos Locales & Detección NVIDIA GPU:**
   - Detecta tu tarjeta gráfica NVIDIA y VRAM automáticamente, te ayuda a instalar/iniciar **Ollama** en 1 clic, descarga modelos recomendados (`qwen2.5:7b`, `qwen2.5-coder:7b`, `gemma2:9b`, `qwen2.5:14b`, etc.) con barra de progreso y también soporta servidores compatibles OpenAI locales (**LM Studio** / **llama.cpp**).

## Primeros pasos en tu PC con Windows

1. Descarga e instala **`NovaAI-Studio-Setup-1.0.0.exe`** (o ejecuta **`NovaAI-Studio-Portable-1.0.0.exe`**) desde la pestaña **Releases** de GitHub.
2. Abre **NovaAI Studio** y ve a la sección **Modelos & GPU**.
3. Si aún no tienes Ollama, haz clic en **Instalar Ollama (Windows)** y luego en **Verificar Conexión**.
4. Descarga tu modelo recomendado (por ejemplo `qwen2.5:7b` para chat/marketing/video y `qwen2.5-coder:7b` para código).
5. ¡Listo! Una vez descargados los modelos, puedes desconectar internet y todo funcionará **100% offline** usando tu GPU NVIDIA.

## Desarrollo local

```bash
npm install
npm run dev          # Ejecutar en desarrollo
npm run typecheck    # Verificar tipos TypeScript
npm run build        # Compilar frontend + Electron
npm run build:win    # Generar instalador .exe + portable en Windows
```
