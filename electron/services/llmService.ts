import { execFile, spawn, type ChildProcess } from 'child_process';
import { shell } from 'electron';
import { promisify } from 'util';
import type {
  AppSettings,
  LocalModelInfo,
  ModelPullProgress,
  OllamaStatus,
} from '../../shared/types';
import { loadSettings } from './storageService';

const execFileAsync = promisify(execFile);

let spawnedOllamaProcess: ChildProcess | null = null;
const activeStreams = new Map<string, AbortController>();

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function checkOllamaCli(): Promise<{ installed: boolean; version: string | null }> {
  try {
    const { stdout } = await execFileAsync('ollama', ['--version'], { timeout: 3500 });
    const clean = stdout.trim().replace(/^ollama version is\s*/i, '');
    return { installed: true, version: clean || 'instalado' };
  } catch {
    return { installed: false, version: null };
  }
}

export async function getOllamaStatus(): Promise<OllamaStatus> {
  const settings = loadSettings();
  const baseUrl = normalizeBaseUrl(settings.ollamaUrl || 'http://127.0.0.1:11434');
  const cli = await checkOllamaCli();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        installed: cli.installed,
        running: false,
        version: cli.version,
        url: baseUrl,
        models: [],
        error: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      models?: Array<{
        name: string;
        size?: number;
        modified_at?: string;
        details?: {
          family?: string;
          parameter_size?: string;
          quantization_level?: string;
        };
      }>;
    };

    const models: LocalModelInfo[] = (data.models ?? []).map((m) => ({
      name: m.name,
      sizeBytes: m.size ?? 0,
      modifiedAt: m.modified_at ?? '',
      family: m.details?.family,
      parameterSize: m.details?.parameter_size,
      quantization: m.details?.quantization_level,
    }));

    return {
      installed: true,
      running: true,
      version: cli.version,
      url: baseUrl,
      models,
    };
  } catch (err) {
    return {
      installed: cli.installed,
      running: false,
      version: cli.version,
      url: baseUrl,
      models: [],
      error: err instanceof Error ? err.message : 'No conectado',
    };
  }
}

export async function startOllamaServer(): Promise<{ ok: boolean; message: string }> {
  const status = await getOllamaStatus();
  if (status.running) {
    return { ok: true, message: 'Ollama ya está ejecutándose en tu computadora.' };
  }
  if (!status.installed) {
    return {
      ok: false,
      message: 'Ollama no está instalado todavía. Usa el botón de instalación para Windows.',
    };
  }

  try {
    spawnedOllamaProcess = spawn('ollama', ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    spawnedOllamaProcess.unref();

    // Wait up to 6 seconds for server to become reachable
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const check = await getOllamaStatus();
      if (check.running) {
        return { ok: true, message: 'Servidor local Ollama iniciado correctamente.' };
      }
    }
    return {
      ok: false,
      message: 'Se lanzó Ollama pero aún no responde. Espera unos segundos y pulsa Actualizar.',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'No se pudo iniciar Ollama.',
    };
  }
}

export async function installOllamaWindows(): Promise<{ ok: boolean; message: string }> {
  if (process.platform === 'win32') {
    try {
      const child = spawn(
        'cmd.exe',
        ['/c', 'start', '""', 'cmd', '/k', 'winget install -e --id Ollama.Ollama'],
        { detached: true, stdio: 'ignore' }
      );
      child.unref();
      return {
        ok: true,
        message:
          'Se abrió la ventana de instalación de Ollama (winget). Al terminar, reinicia Ollama o pulsa "Verificar conexión".',
      };
    } catch {
      await shell.openExternal('https://ollama.com/download/windows');
      return {
        ok: true,
        message: 'Se abrió la página oficial de descarga de Ollama para Windows.',
      };
    }
  }
  await shell.openExternal('https://ollama.com/download');
  return {
    ok: true,
    message: 'Se abrió la página oficial de descarga de Ollama.',
  };
}

export async function pullOllamaModel(
  model: string,
  onProgress: (progress: ModelPullProgress) => void
): Promise<{ ok: boolean; error?: string }> {
  const settings = loadSettings();
  const baseUrl = normalizeBaseUrl(settings.ollamaUrl || 'http://127.0.0.1:11434');

  try {
    onProgress({ model, status: 'Conectando con motor Ollama...', percent: 1 });
    const res = await fetch(`${baseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: true }),
    });

    if (!res.ok || !res.body) {
      const errMsg = `No se pudo iniciar la descarga (HTTP ${res.status})`;
      onProgress({ model, status: errMsg, percent: 0, error: errMsg });
      return { ok: false, error: errMsg };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed) as {
            status?: string;
            completed?: number;
            total?: number;
            error?: string;
          };
          if (evt.error) {
            onProgress({ model, status: evt.error, percent: 0, error: evt.error });
            return { ok: false, error: evt.error };
          }
          const percent =
            evt.total && evt.total > 0 && evt.completed !== undefined
              ? Math.min(99, Math.round((evt.completed / evt.total) * 100))
              : evt.status === 'success'
                ? 100
                : 5;
          onProgress({
            model,
            status: evt.status || 'Descargando modelo...',
            percent,
            completedBytes: evt.completed,
            totalBytes: evt.total,
            done: evt.status === 'success',
          });
        } catch {
          // Ignore malformed chunk
        }
      }
    }

    onProgress({ model, status: 'Modelo listo para uso 100% offline', percent: 100, done: true });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error descargando modelo';
    onProgress({ model, status: msg, percent: 0, error: msg });
    return { ok: false, error: msg };
  }
}

export async function deleteOllamaModel(model: string): Promise<{ ok: boolean; error?: string }> {
  const settings = loadSettings();
  const baseUrl = normalizeBaseUrl(settings.ollamaUrl || 'http://127.0.0.1:11434');
  try {
    const res = await fetch(`${baseUrl}/api/delete`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model }),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error eliminando modelo' };
  }
}

export interface LlmMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: Array<{ base64: string; mimeType?: string }>;
}

export function abortStream(requestId: string): void {
  const ctrl = activeStreams.get(requestId);
  if (ctrl) {
    ctrl.abort();
    activeStreams.delete(requestId);
  }
}

async function resolveModelName(
  settings: AppSettings,
  requestedModel?: string,
  hasImages = false
): Promise<string> {
  if (hasImages) {
    if (settings.provider === 'ollama') {
      const status = await getOllamaStatus();
      if (status.models.length > 0) {
        const exactVision = status.models.find((m) => m.name === settings.visionModel);
        if (exactVision) return exactVision.name;
        const detectedVision = status.models.find((m) =>
          /vl|vision|llava|bakllava|moondream|minicpm-v|gemma3/i.test(m.name)
        );
        if (detectedVision) return detectedVision.name;
      }
    }
    return settings.visionModel || requestedModel || settings.activeModel || 'qwen2.5vl:7b';
  }

  if (requestedModel && requestedModel.trim()) return requestedModel.trim();
  if (settings.provider === 'ollama') {
    const status = await getOllamaStatus();
    if (status.models.length > 0) {
      const exact = status.models.find((m) => m.name === settings.activeModel);
      if (exact) return exact.name;
      return status.models[0].name;
    }
  }
  return settings.activeModel || 'qwen2.5:7b';
}

export async function streamChatCompletion(params: {
  requestId: string;
  messages: LlmMessageInput[];
  model?: string;
  temperature?: number;
  onDelta: (chunk: string) => void;
}): Promise<{ ok: boolean; fullText: string; modelUsed: string; error?: string }> {
  const settings = loadSettings();
  const hasImages = params.messages.some((m) => Array.isArray(m.images) && m.images.length > 0);
  const modelUsed = await resolveModelName(settings, params.model, hasImages);
  const temperature = params.temperature ?? settings.temperature ?? 0.7;

  const controller = new AbortController();
  activeStreams.set(params.requestId, controller);

  let fullText = '';

  try {
    if (settings.provider === 'openai-compatible') {
      const baseUrl = normalizeBaseUrl(settings.openaiCompatibleUrl || 'http://127.0.0.1:1234/v1');
      const openAiMessages = params.messages.map((m) => {
        if (m.images && m.images.length > 0) {
          return {
            role: m.role,
            content: [
              { type: 'text', text: m.content },
              ...m.images.map((img) => ({
                type: 'image_url',
                image_url: {
                  url: `data:${img.mimeType || 'image/png'};base64,${img.base64}`,
                },
              })),
            ],
          };
        }
        return { role: m.role, content: m.content };
      });

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(settings.openaiCompatibleApiKey
            ? { Authorization: `Bearer ${settings.openaiCompatibleApiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: modelUsed,
          messages: openAiMessages,
          temperature,
          stream: true,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`Servidor local respondió HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = parsed.choices?.[0]?.delta?.content ?? '';
            if (delta) {
              fullText += delta;
              params.onDelta(delta);
            }
          } catch {
            // Skip malformed SSE chunk
          }
        }
      }

      return { ok: true, fullText, modelUsed };
    }

    // Native Ollama streaming API (supports multimodal images array)
    const baseUrl = normalizeBaseUrl(settings.ollamaUrl || 'http://127.0.0.1:11434');
    const ollamaMessages = params.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.images && m.images.length > 0
        ? { images: m.images.map((img) => img.base64) }
        : {}),
    }));

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelUsed,
        messages: ollamaMessages,
        stream: true,
        options: {
          temperature,
          num_ctx: 8192,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        errBody
          ? `Ollama (${res.status}): ${errBody.slice(0, 180)}`
          : `No se pudo conectar a Ollama (HTTP ${res.status})`
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string };
            error?: string;
          };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          const delta = parsed.message?.content ?? '';
          if (delta) {
            fullText += delta;
            params.onDelta(delta);
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            throw parseErr;
          }
        }
      }
    }

    return { ok: true, fullText, modelUsed };
  } catch (err) {
    if (controller.signal.aborted) {
      return { ok: true, fullText, modelUsed };
    }
    return {
      ok: false,
      fullText,
      modelUsed,
      error:
        err instanceof Error
          ? err.message
          : 'Error al comunicarse con el motor de IA local.',
    };
  } finally {
    activeStreams.delete(params.requestId);
  }
}

export async function generateStructuredJson<T>(params: {
  messages: LlmMessageInput[];
  model?: string;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ ok: boolean; data?: T; raw?: string; modelUsed: string; error?: string }> {
  const settings = loadSettings();
  const modelUsed = await resolveModelName(settings, params.model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 90_000);

  try {
    let rawText = '';

    if (settings.provider === 'openai-compatible') {
      const baseUrl = normalizeBaseUrl(settings.openaiCompatibleUrl || 'http://127.0.0.1:1234/v1');
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(settings.openaiCompatibleApiKey
            ? { Authorization: `Bearer ${settings.openaiCompatibleApiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: modelUsed,
          messages: params.messages,
          temperature: params.temperature ?? 0.35,
          response_format: { type: 'json_object' },
          stream: false,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawText = json.choices?.[0]?.message?.content ?? '';
    } else {
      const baseUrl = normalizeBaseUrl(settings.ollamaUrl || 'http://127.0.0.1:11434');
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelUsed,
          messages: params.messages,
          format: 'json',
          stream: false,
          options: {
            temperature: params.temperature ?? 0.35,
            num_ctx: 8192,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Ollama HTTP ${res.status}`);
      }
      const json = (await res.json()) as { message?: { content?: string } };
      rawText = json.message?.content ?? '';
    }

    const cleaned = extractJsonObject(rawText);
    const parsed = JSON.parse(cleaned) as T;
    return { ok: true, data: parsed, raw: rawText, modelUsed };
  } catch (err) {
    return {
      ok: false,
      modelUsed,
      error: err instanceof Error ? err.message : 'Error generando JSON estructurado',
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

export function stopManagedOllama(): void {
  if (spawnedOllamaProcess && !spawnedOllamaProcess.killed) {
    try {
      spawnedOllamaProcess.kill();
    } catch {
      // Ignore cleanup errors
    }
  }
}
