import crypto from 'crypto';
import { execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { Worker } from 'worker_threads';
import { MARKETING_GOALS, SUBTITLE_STYLE_DEFAULTS } from '../../shared/constants';
import type {
  ColorGradePreset,
  DynamicZoomCue,
  KeepSegment,
  MarketingEditPlan,
  MarketingGoalPreset,
  SilenceInterval,
  StyledCaption,
  TranscriptSegment,
  VideoAnalysisProgress,
  VideoAnalysisResult,
  VideoMetadata,
  VideoRenderProgress,
  WhisperModelId,
} from '../../shared/types';
import {
  generateMarketingAssScript,
  generateSrtContent,
  getResolutionForAspect,
} from './assSubtitleService';
import { getFfmpegBinaryPath, getFfprobeBinaryPath, getWorkerPath } from './ffmpegPaths';
import { detectHardwareProfile } from './hardwareService';
import { generateStructuredJson } from './llmService';
import { formatRagContextBlock, queryKnowledgeBase } from './ragService';
import { getModelsCacheDir, getTempWorkDir, loadSettings } from './storageService';

const execFileAsync = promisify(execFile);

let activeRenderProcess: ChildProcess | null = null;
let renderCancelled = false;

export function cancelActiveRender(): void {
  renderCancelled = true;
  if (activeRenderProcess && !activeRenderProcess.killed) {
    try {
      activeRenderProcess.kill('SIGTERM');
    } catch {
      // Ignore
    }
  }
}

export async function probeVideoMetadata(filePath: string): Promise<VideoMetadata> {
  const ffprobePath = getFfprobeBinaryPath();
  const { stdout } = await execFileAsync(
    ffprobePath,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }
  );

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
    }>;
  };

  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  const duration = Number.parseFloat(parsed.format?.duration ?? '0') || 0;
  const sizeBytes = Number.parseInt(parsed.format?.size ?? '0', 10) || fs.statSync(filePath).size;

  const rateRaw = videoStream?.avg_frame_rate || videoStream?.r_frame_rate || '30/1';
  let fps = 30;
  if (rateRaw.includes('/')) {
    const [num, den] = rateRaw.split('/').map(Number);
    if (num > 0 && den > 0) fps = Math.round((num / den) * 100) / 100;
  } else {
    const n = Number(rateRaw);
    if (n > 0) fps = n;
  }

  return {
    filePath,
    fileName: path.basename(filePath),
    duration,
    width: videoStream?.width ?? 1080,
    height: videoStream?.height ?? 1920,
    fps: Math.max(15, Math.min(60, fps)),
    hasAudio: Boolean(audioStream),
    sizeBytes,
  };
}

async function extractMonoWav16k(videoPath: string, outWavPath: string): Promise<void> {
  const ffmpegPath = getFfmpegBinaryPath();
  await execFileAsync(
    ffmpegPath,
    [
      '-y',
      '-i',
      videoPath,
      '-vn',
      '-acodec',
      'pcm_s16le',
      '-ar',
      '16000',
      '-ac',
      '1',
      outWavPath,
    ],
    { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }
  );
}

async function detectSilences(videoPath: string, duration: number): Promise<SilenceInterval[]> {
  const ffmpegPath = getFfmpegBinaryPath();
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, [
      '-hide_banner',
      '-i',
      videoPath,
      '-af',
      'silencedetect=noise=-32dB:d=0.45',
      '-f',
      'null',
      '-',
    ]);

    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('close', () => {
      const silences: SilenceInterval[] = [];
      let pendingStart: number | null = null;
      for (const line of stderr.split(/\r?\n/)) {
        const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
        if (startMatch) {
          pendingStart = Number.parseFloat(startMatch[1]);
          continue;
        }
        const endMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
        if (endMatch) {
          const end = Number.parseFloat(endMatch[1]);
          const dur = Number.parseFloat(endMatch[2]);
          const start = pendingStart ?? Math.max(0, end - dur);
          silences.push({
            start: Math.round(start * 100) / 100,
            end: Math.round(Math.min(duration, end) * 100) / 100,
            duration: Math.round(dur * 100) / 100,
          });
          pendingStart = null;
        }
      }
      if (pendingStart !== null && duration - pendingStart >= 0.45) {
        silences.push({
          start: Math.round(pendingStart * 100) / 100,
          end: Math.round(duration * 100) / 100,
          duration: Math.round((duration - pendingStart) * 100) / 100,
        });
      }
      resolve(silences);
    });

    proc.on('error', () => resolve([]));
  });
}

async function runWhisperWorker(
  wavPath: string,
  modelId: WhisperModelId,
  onProgress: (percent: number, message: string) => void
): Promise<{ ok: boolean; segments: TranscriptSegment[]; fullText: string; error?: string }> {
  return new Promise((resolve) => {
    const workerPath = getWorkerPath('whisperWorker.mjs');
    const worker = new Worker(workerPath, {
      workerData: {
        wavPath,
        modelId,
        cacheDir: getModelsCacheDir(),
        language: 'spanish',
      },
    });

    let settled = false;

    worker.on('message', (msg: {
      type: string;
      percent?: number;
      message?: string;
      ok?: boolean;
      segments?: TranscriptSegment[];
      fullText?: string;
      error?: string;
    }) => {
      if (msg.type === 'progress') {
        onProgress(msg.percent ?? 50, msg.message ?? 'Transcribiendo...');
      } else if (msg.type === 'result' && !settled) {
        settled = true;
        resolve({
          ok: Boolean(msg.ok),
          segments: msg.segments ?? [],
          fullText: msg.fullText ?? '',
          error: msg.error,
        });
      }
    });

    worker.on('error', (err) => {
      if (!settled) {
        settled = true;
        resolve({ ok: false, segments: [], fullText: '', error: err.message });
      }
    });

    worker.on('exit', (code) => {
      if (!settled) {
        settled = true;
        resolve({
          ok: false,
          segments: [],
          fullText: '',
          error: code !== 0 ? `Whisper finalizó con código ${code}` : 'Sin resultado de Whisper',
        });
      }
    });
  });
}

export async function analyzeVideoForMarketing(
  filePath: string,
  onProgress: (progress: VideoAnalysisProgress) => void,
  skipWhisper = false
): Promise<{ ok: boolean; analysis?: VideoAnalysisResult; error?: string }> {
  const settings = loadSettings();
  const whisperModel = settings.whisperModel || 'Xenova/whisper-base';

  try {
    onProgress({ stage: 'probing', percent: 8, message: 'Analizando resolución, FPS y audio del video...' });
    const metadata = await probeVideoMetadata(filePath);

    let silences: SilenceInterval[] = [];
    let transcript: TranscriptSegment[] = [];
    let fullText = '';

    if (metadata.hasAudio) {
      onProgress({ stage: 'detecting-silence', percent: 22, message: 'Detectando silencios y pausas muertas...' });
      silences = await detectSilences(filePath, metadata.duration);

      if (!skipWhisper) {
        const wavPath = path.join(getTempWorkDir(), `audio-${Date.now()}.wav`);
        onProgress({ stage: 'extracting-audio', percent: 34, message: 'Extrayendo pista de audio para Whisper local...' });
        try {
          await extractMonoWav16k(filePath, wavPath);
          onProgress({ stage: 'transcribing', percent: 45, message: 'Iniciando Whisper local en español...' });
          const wRes = await runWhisperWorker(wavPath, whisperModel, (pct, msg) => {
            onProgress({
              stage: 'transcribing',
              percent: Math.min(95, 35 + Math.round(pct * 0.6)),
              message: msg,
            });
          });
          if (wRes.ok) {
            transcript = wRes.segments;
            fullText = wRes.fullText;
          } else {
            console.warn('[VideoDirector] Whisper warning:', wRes.error);
          }
        } finally {
          if (fs.existsSync(wavPath)) {
            fs.unlinkSync(wavPath);
          }
        }
      }
    }

    onProgress({ stage: 'done', percent: 100, message: 'Análisis local completado.' });
    return {
      ok: true,
      analysis: {
        metadata,
        transcript,
        fullText,
        silences,
        whisperModelUsed: skipWhisper ? 'omitido' : whisperModel,
        analyzedAt: Date.now(),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error analizando el video.';
    onProgress({ stage: 'error', percent: 0, message: msg });
    return { ok: false, error: msg };
  }
}

export function buildKeepSegmentsFromSilences(
  duration: number,
  silences: SilenceInterval[],
  padSec = 0.12
): KeepSegment[] {
  if (duration <= 0) return [];
  if (silences.length === 0) {
    return [{ start: 0, end: Math.round(duration * 100) / 100, label: 'Completo' }];
  }

  const sorted = [...silences].sort((a, b) => a.start - b.start);
  const keep: KeepSegment[] = [];
  let cursor = 0;

  for (const sil of sorted) {
    if (sil.duration < 0.55) continue;
    const cutStart = Math.max(cursor, sil.start + padSec);
    const cutEnd = Math.min(duration, sil.end - padSec);
    if (cutEnd <= cutStart + 0.18) continue;

    if (cutStart - cursor >= 0.25) {
      keep.push({
        start: Math.round(cursor * 100) / 100,
        end: Math.round(cutStart * 100) / 100,
      });
    }
    cursor = cutEnd;
  }

  if (duration - cursor >= 0.25) {
    keep.push({
      start: Math.round(cursor * 100) / 100,
      end: Math.round(duration * 100) / 100,
    });
  }

  if (keep.length === 0) {
    return [{ start: 0, end: Math.round(duration * 100) / 100, label: 'Completo' }];
  }
  return keep;
}

function pickPowerWords(text: string): string[] {
  const stop = new Set([
    'el', 'la', 'los', 'las', 'de', 'del', 'y', 'o', 'en', 'un', 'una', 'que', 'por',
    'para', 'con', 'sin', 'es', 'son', 'esto', 'esta', 'como', 'pero', 'mas', 'muy',
    'tu', 'te', 'su', 'sus', 'al', 'lo', 'se', 'si', 'no', 'ya', 'mi', 'mis',
  ]);
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ%$]/g, ''))
    .filter((w) => w.length >= 4 && !stop.has(w.toLowerCase()));
  if (words.length === 0) return [];
  // Highlight 1-2 strongest / longest words per caption block
  const sorted = [...words].sort((a, b) => b.length - a.length);
  return sorted.slice(0, Math.min(2, Math.max(1, Math.floor(words.length / 3))));
}

function generateDefaultZooms(duration: number, goal: MarketingGoalPreset): DynamicZoomCue[] {
  const interval = goal === 'reels-viral' || goal === 'sales-ad' ? 4.5 : 7.0;
  const intensity = goal === 'reels-viral' || goal === 'sales-ad' ? 1.13 : 1.09;
  const zooms: DynamicZoomCue[] = [];
  let t = 2.2;
  let idx = 0;
  while (t + 1.8 < duration && zooms.length < 14) {
    zooms.push({
      id: `zoom-${++idx}`,
      start: Math.round(t * 100) / 100,
      end: Math.round(Math.min(duration - 0.3, t + 2.0) * 100) / 100,
      intensity,
      reason: 'Acercamiento dinámico para retención visual',
    });
    t += interval;
  }
  return zooms;
}

function buildDeterministicPlan(
  analysis: VideoAnalysisResult,
  goal: MarketingGoalPreset,
  userBrief: string
): MarketingEditPlan {
  const goalDef = MARKETING_GOALS.find((g) => g.id === goal) ?? MARKETING_GOALS[0];
  const styleDef = SUBTITLE_STYLE_DEFAULTS[goalDef.defaultStyle];
  const keepSegments = buildKeepSegmentsFromSilences(analysis.metadata.duration, analysis.silences);
  const totalKept = keepSegments.reduce((acc, s) => acc + (s.end - s.start), 0);

  const captions: StyledCaption[] = analysis.transcript.map((seg) => ({
    id: seg.id,
    start: seg.start,
    end: seg.end,
    text: seg.text,
    highlightWords: pickPowerWords(seg.text),
  }));

  const firstWords = analysis.fullText.split(/\s+/).filter(Boolean).slice(0, 7).join(' ');
  const hookText =
    userBrief.trim().length > 0 && userBrief.trim().length <= 54
      ? userBrief.trim()
      : firstWords
        ? `${firstWords}...`
        : 'DESCUBRE CÓMO TRANSFORMAR TUS RESULTADOS';

  return {
    id: crypto.randomUUID(),
    title: `Video Marketing — ${analysis.metadata.fileName.replace(/\.[^.]+$/, '')}`,
    goal,
    marketingAngle:
      userBrief.trim() ||
      'Ritmo ágil con gancho visual inicial, eliminación de silencios y subtítulos de alto impacto.',
    aspectRatio: goalDef.defaultAspect,
    targetDurationSec: Math.round(totalKept * 10) / 10,
    removeSilences: analysis.silences.some((s) => s.duration >= 0.55),
    keepSegments,
    hookText,
    hookDurationSec: 3.5,
    ctaText: 'ESCRÍBENOS AHORA Y AGENDA HOY',
    ctaDurationSec: 4.0,
    colorGrade: goalDef.defaultGrade,
    vignette: goal === 'testimonial' || goal === 'youtube-dynamic',
    sharpen: true,
    progressBar: goal !== 'youtube-dynamic',
    progressBarColor: styleDef.highlightColor,
    subtitleStyle: goalDef.defaultStyle,
    subtitleFontSize: styleDef.fontSize,
    subtitlePrimaryColor: styleDef.primaryColor,
    subtitleHighlightColor: styleDef.highlightColor,
    subtitlePositionY: styleDef.positionY,
    captions,
    dynamicZooms: generateDefaultZooms(totalKept, goal),
    bgMusicPath: null,
    bgMusicName: null,
    bgMusicVolume: 0.16,
    autoDucking: true,
    socialCopy: {
      hookIdeas: [
        'El error #1 que casi nadie nota (y cómo resolverlo hoy)',
        'Mira lo que cambia cuando aplicas este método paso a paso',
        'Guarda este video antes de tu próximo proyecto',
      ],
      caption:
        analysis.fullText
          ? `${analysis.fullText.slice(0, 180).trim()}...\n\n¿Te gustaría aplicarlo? Escríbenos en comentarios o por mensaje directo.`
          : 'Contenido diseñado para captar atención en los primeros 3 segundos y convertir espectadores en clientes.',
      hashtags: ['#marketingdigital', '#reelsviral', '#negocios', '#estrategia', '#crecimientodigital'],
    },
    aiRationale:
      'Plan base de alto impacto generado automáticamente con detección de silencios, zooms de retención y resaltado de palabras clave. Puedes afinarlo con el chat de la IA local en cualquier momento.',
    generatedBy: 'Motor Heurístico Offline',
  };
}

export async function generateAiMarketingEditPlan(params: {
  analysis: VideoAnalysisResult;
  goal: MarketingGoalPreset;
  userBrief: string;
  useRagContext: boolean;
}): Promise<{ plan: MarketingEditPlan; usedLlm: boolean; warning?: string }> {
  const basePlan = buildDeterministicPlan(params.analysis, params.goal, params.userBrief);
  const goalDef = MARKETING_GOALS.find((g) => g.id === params.goal) ?? MARKETING_GOALS[0];

  const ragHits = params.useRagContext
    ? queryKnowledgeBase(`${params.userBrief} ${params.analysis.fullText.slice(0, 400)}`, 4)
    : [];
  const ragBlock = formatRagContextBlock(ragHits);

  const transcriptCompact = params.analysis.transcript
    .slice(0, 80)
    .map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)
    .join('\n');

  const systemPrompt = `Eres un Director Creativo y Editor de Video experto en Marketing Digital (Reels, TikTok, Shorts, anuncios de conversión y YouTube).
Analiza la transcripción y genera un JSON estricto con decisiones reales de edición para hacer el video sumamente atractivo, dinámico y persuasivo en español.

Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:
{
  "title": "Título corto del video",
  "marketingAngle": "Estrategia breve de retención y conversión",
  "hookText": "Texto corto de gancho de máximo 7 palabras en mayúsculas para los primeros 3.5s",
  "ctaText": "Llamada a la acción clara de máximo 7 palabras para el cierre",
  "colorGrade": "vibrant" | "cinematic" | "warm-luxury" | "clean-studio" | "high-contrast" | "original",
  "subtitleStyle": "hormozi" | "neon-cyan" | "luxury-minimal" | "bold-box" | "editorial",
  "removeSilences": true,
  "progressBar": true,
  "vignette": false,
  "highlightKeywords": ["lista", "de", "10", "palabras", "clave", "poderosas", "de", "la", "transcripcion"],
  "zoomTimestamps": [
    { "start": 2.5, "end": 4.5, "intensity": 1.14, "reason": "Énfasis en beneficio principal" }
  ],
  "socialCopy": {
    "hookIdeas": ["Idea de gancho 1", "Idea de gancho 2", "Idea de gancho 3"],
    "caption": "Copy persuasivo listo para publicar en Instagram/TikTok",
    "hashtags": ["#hashtag1", "#hashtag2", "#hashtag3", "#hashtag4", "#hashtag5"]
  },
  "aiRationale": "Explicación concisa de por qué esta edición maximiza retención y ventas"
}`;

  const userPrompt = `OBJETIVO DE MARKETING: ${goalDef.label} (${goalDef.tagline})
INSTRUCCIONES DEL USUARIO: ${params.userBrief || 'Hazlo muy llamativo, moderno, con subtítulos virales y enfoque profesional de marketing.'}
DURACIÓN ORIGINAL: ${params.analysis.metadata.duration.toFixed(1)} segundos
SILENCIOS DETECTADOS: ${params.analysis.silences.length} pausas muertas
${ragBlock ? `\n${ragBlock}\n` : ''}
TRANSCRIPCIÓN CON TIEMPOS:
${transcriptCompact || '(Sin transcripción hablada — diseña un plan visual impactante con hook, ritmo dinámico y CTA basado en las instrucciones del usuario)'}`;

  const llmRes = await generateStructuredJson<{
    title?: string;
    marketingAngle?: string;
    hookText?: string;
    ctaText?: string;
    colorGrade?: ColorGradePreset;
    subtitleStyle?: MarketingEditPlan['subtitleStyle'];
    removeSilences?: boolean;
    progressBar?: boolean;
    vignette?: boolean;
    highlightKeywords?: string[];
    zoomTimestamps?: Array<{ start: number; end: number; intensity?: number; reason?: string }>;
    socialCopy?: { hookIdeas?: string[]; caption?: string; hashtags?: string[] };
    aiRationale?: string;
  }>({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.45,
  });

  if (!llmRes.ok || !llmRes.data) {
    return {
      plan: basePlan,
      usedLlm: false,
      warning: `Ollama no respondió (${llmRes.error ?? 'sin conexión'}). Se aplicó el motor de edición marketing offline automático.`,
    };
  }

  const d = llmRes.data;
  const chosenStyle =
    d.subtitleStyle && SUBTITLE_STYLE_DEFAULTS[d.subtitleStyle]
      ? d.subtitleStyle
      : basePlan.subtitleStyle;
  const styleDefaults = SUBTITLE_STYLE_DEFAULTS[chosenStyle];

  const aiKeywords = new Set(
    (d.highlightKeywords ?? []).map((w) =>
      String(w)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    )
  );

  const enhancedCaptions: StyledCaption[] = basePlan.captions.map((cap) => {
    const matched = cap.text
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ%$]/g, ''))
      .filter((w) => {
        const norm = w
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return norm.length >= 3 && aiKeywords.has(norm);
      });
    return {
      ...cap,
      highlightWords: matched.length > 0 ? matched.slice(0, 2) : cap.highlightWords,
    };
  });

  const validZooms: DynamicZoomCue[] =
    Array.isArray(d.zoomTimestamps) && d.zoomTimestamps.length > 0
      ? d.zoomTimestamps
          .filter((z) => Number.isFinite(z.start) && Number.isFinite(z.end) && z.end > z.start)
          .slice(0, 14)
          .map((z, idx) => ({
            id: `ai-zoom-${idx + 1}`,
            start: Math.max(0, Math.round(z.start * 100) / 100),
            end: Math.min(basePlan.targetDurationSec, Math.round(z.end * 100) / 100),
            intensity: Math.max(1.06, Math.min(1.24, Number(z.intensity) || 1.13)),
            reason: String(z.reason || 'Énfasis visual IA'),
          }))
      : basePlan.dynamicZooms;

  const validGrades: ColorGradePreset[] = [
    'vibrant',
    'cinematic',
    'warm-luxury',
    'clean-studio',
    'high-contrast',
    'original',
  ];
  const colorGrade =
    d.colorGrade && validGrades.includes(d.colorGrade) ? d.colorGrade : basePlan.colorGrade;

  const merged: MarketingEditPlan = {
    ...basePlan,
    title: d.title?.trim() || basePlan.title,
    marketingAngle: d.marketingAngle?.trim() || basePlan.marketingAngle,
    hookText: d.hookText?.trim() || basePlan.hookText,
    ctaText: d.ctaText?.trim() || basePlan.ctaText,
    colorGrade,
    subtitleStyle: chosenStyle,
    subtitleFontSize: styleDefaults.fontSize,
    subtitlePrimaryColor: styleDefaults.primaryColor,
    subtitleHighlightColor: styleDefaults.highlightColor,
    subtitlePositionY: styleDefaults.positionY,
    progressBarColor: styleDefaults.highlightColor,
    removeSilences: typeof d.removeSilences === 'boolean' ? d.removeSilences : basePlan.removeSilences,
    progressBar: typeof d.progressBar === 'boolean' ? d.progressBar : basePlan.progressBar,
    vignette: typeof d.vignette === 'boolean' ? d.vignette : basePlan.vignette,
    captions: enhancedCaptions,
    dynamicZooms: validZooms,
    socialCopy: {
      hookIdeas:
        Array.isArray(d.socialCopy?.hookIdeas) && d.socialCopy.hookIdeas.length > 0
          ? d.socialCopy.hookIdeas.map(String)
          : basePlan.socialCopy.hookIdeas,
      caption: d.socialCopy?.caption?.trim() || basePlan.socialCopy.caption,
      hashtags:
        Array.isArray(d.socialCopy?.hashtags) && d.socialCopy.hashtags.length > 0
          ? d.socialCopy.hashtags.map(String)
          : basePlan.socialCopy.hashtags,
    },
    aiRationale: d.aiRationale?.trim() || basePlan.aiRationale,
    generatedBy: `IA Local (${llmRes.modelUsed})`,
  };

  return { plan: merged, usedLlm: true };
}

export async function refineMarketingEditPlan(params: {
  currentPlan: MarketingEditPlan;
  instruction: string;
}): Promise<{ plan: MarketingEditPlan; reply: string; usedLlm: boolean }> {
  const { currentPlan, instruction } = params;

  const systemPrompt = `Eres NovaAI, Director de Video Marketing. El usuario quiere modificar el plan de edición actual.
Devuelve ÚNICAMENTE un JSON válido con los campos a actualizar y una respuesta breve en español:
{
  "reply": "Explicación corta de los cambios aplicados",
  "patch": {
    "hookText": "...",
    "ctaText": "...",
    "aspectRatio": "9:16" | "16:9" | "1:1",
    "colorGrade": "vibrant" | "cinematic" | "warm-luxury" | "clean-studio" | "high-contrast" | "original",
    "subtitleStyle": "hormozi" | "neon-cyan" | "luxury-minimal" | "bold-box" | "editorial",
    "subtitleHighlightColor": "#FACC15",
    "subtitleFontSize": 64,
    "removeSilences": true,
    "progressBar": true,
    "vignette": false,
    "sharpen": true,
    "extraZoomCount": 0
  }
}
Incluye en "patch" SOLO las propiedades que el usuario pidió cambiar.`;

  const userPrompt = `PLAN ACTUAL:
${JSON.stringify(
  {
    title: currentPlan.title,
    aspectRatio: currentPlan.aspectRatio,
    hookText: currentPlan.hookText,
    ctaText: currentPlan.ctaText,
    colorGrade: currentPlan.colorGrade,
    subtitleStyle: currentPlan.subtitleStyle,
    subtitleHighlightColor: currentPlan.subtitleHighlightColor,
    subtitleFontSize: currentPlan.subtitleFontSize,
    removeSilences: currentPlan.removeSilences,
    progressBar: currentPlan.progressBar,
    vignette: currentPlan.vignette,
    zoomCount: currentPlan.dynamicZooms.length,
    targetDurationSec: currentPlan.targetDurationSec,
  },
  null,
  2
)}

SOLICITUD DEL USUARIO:
${instruction}`;

  const llmRes = await generateStructuredJson<{
    reply?: string;
    patch?: Partial<MarketingEditPlan> & { extraZoomCount?: number };
  }>({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.3,
  });

  if (llmRes.ok && llmRes.data) {
    const patch = llmRes.data.patch ?? {};
    const nextPlan: MarketingEditPlan = {
      ...currentPlan,
      ...(patch.hookText !== undefined ? { hookText: String(patch.hookText) } : {}),
      ...(patch.ctaText !== undefined ? { ctaText: String(patch.ctaText) } : {}),
      ...(patch.aspectRatio ? { aspectRatio: patch.aspectRatio } : {}),
      ...(patch.colorGrade ? { colorGrade: patch.colorGrade } : {}),
      ...(patch.subtitleStyle && SUBTITLE_STYLE_DEFAULTS[patch.subtitleStyle]
        ? {
            subtitleStyle: patch.subtitleStyle,
            subtitlePrimaryColor: SUBTITLE_STYLE_DEFAULTS[patch.subtitleStyle].primaryColor,
            subtitleHighlightColor:
              patch.subtitleHighlightColor ||
              SUBTITLE_STYLE_DEFAULTS[patch.subtitleStyle].highlightColor,
            subtitleFontSize:
              patch.subtitleFontSize || SUBTITLE_STYLE_DEFAULTS[patch.subtitleStyle].fontSize,
          }
        : {}),
      ...(patch.subtitleHighlightColor
        ? {
            subtitleHighlightColor: patch.subtitleHighlightColor,
            progressBarColor: patch.subtitleHighlightColor,
          }
        : {}),
      ...(typeof patch.subtitleFontSize === 'number'
        ? { subtitleFontSize: Math.max(32, Math.min(92, patch.subtitleFontSize)) }
        : {}),
      ...(typeof patch.removeSilences === 'boolean'
        ? { removeSilences: patch.removeSilences }
        : {}),
      ...(typeof patch.progressBar === 'boolean' ? { progressBar: patch.progressBar } : {}),
      ...(typeof patch.vignette === 'boolean' ? { vignette: patch.vignette } : {}),
      ...(typeof patch.sharpen === 'boolean' ? { sharpen: patch.sharpen } : {}),
    };

    if (typeof patch.extraZoomCount === 'number' && patch.extraZoomCount > 0) {
      nextPlan.dynamicZooms = generateDefaultZooms(
        Math.max(6, nextPlan.targetDurationSec),
        'reels-viral'
      );
    }

    return {
      plan: nextPlan,
      reply: llmRes.data.reply?.trim() || 'Ajustes aplicados al plan de edición.',
      usedLlm: true,
    };
  }

  // Lightweight offline deterministic command fallback if Ollama is offline
  const lower = instruction.toLowerCase();
  const next: MarketingEditPlan = { ...currentPlan };
  const changes: string[] = [];

  if (lower.includes('amarillo')) {
    next.subtitleHighlightColor = '#FACC15';
    next.progressBarColor = '#FACC15';
    changes.push('color de resaltado a amarillo neón');
  } else if (lower.includes('cian') || lower.includes('azul')) {
    next.subtitleHighlightColor = '#22D3EE';
    next.progressBarColor = '#22D3EE';
    changes.push('color de resaltado a cian eléctrico');
  } else if (lower.includes('verde')) {
    next.subtitleHighlightColor = '#34D399';
    next.progressBarColor = '#34D399';
    changes.push('color de resaltado a verde esmeralda');
  } else if (lower.includes('rojo') || lower.includes('rosa')) {
    next.subtitleHighlightColor = '#FB7185';
    next.progressBarColor = '#FB7185';
    changes.push('color de resaltado a rojo/rosa vibrante');
  }

  if (lower.includes('16:9') || lower.includes('horizontal') || lower.includes('youtube')) {
    next.aspectRatio = '16:9';
    changes.push('formato 16:9 horizontal');
  } else if (lower.includes('1:1') || lower.includes('cuadrado')) {
    next.aspectRatio = '1:1';
    changes.push('formato 1:1 cuadrado');
  } else if (lower.includes('9:16') || lower.includes('vertical') || lower.includes('reel') || lower.includes('tiktok')) {
    next.aspectRatio = '9:16';
    changes.push('formato 9:16 vertical');
  }

  if (lower.includes('cinemat')) {
    next.colorGrade = 'cinematic';
    next.vignette = true;
    changes.push('color cinematográfico con viñeta');
  } else if (lower.includes('vibran') || lower.includes('dinámic') || lower.includes('dinamic')) {
    next.colorGrade = 'vibrant';
    next.dynamicZooms = generateDefaultZooms(Math.max(8, next.targetDurationSec), 'reels-viral');
    changes.push('color vibrante y zooms dinámicos');
  }

  if (lower.includes('silencio')) {
    next.removeSilences = !lower.includes('no quit') && !lower.includes('mant');
    changes.push(next.removeSilences ? 'activada eliminación de silencios' : 'desactivada eliminación de silencios');
  }

  return {
    plan: next,
    reply:
      changes.length > 0
        ? `Apliqué estos ajustes al plan: ${changes.join(', ')}.`
        : 'Conecta Ollama en la sección "Modelos IA" para ediciones conversacionales libres, o ajusta cualquier parámetro desde el panel derecho.',
    usedLlm: false,
  };
}

/**
 * Remaps original timeline timestamps onto the compressed timeline after jump-cuts.
 */
function remapCaptionsToKeepSegments(
  captions: StyledCaption[],
  keepSegments: KeepSegment[],
  removeSilences: boolean,
  originalDuration: number
): { mappedCaptions: StyledCaption[]; totalOutputDuration: number } {
  if (!removeSilences || keepSegments.length === 0) {
    return {
      mappedCaptions: captions,
      totalOutputDuration: originalDuration,
    };
  }

  let outputOffset = 0;
  const mappedRanges = keepSegments.map((seg) => {
    const start = Math.max(0, seg.start);
    const end = Math.min(originalDuration, seg.end);
    const len = Math.max(0, end - start);
    const entry = { origStart: start, origEnd: end, outStart: outputOffset, outEnd: outputOffset + len };
    outputOffset += len;
    return entry;
  });

  const mappedCaptions: StyledCaption[] = [];
  for (const cap of captions) {
    for (const r of mappedRanges) {
      const overlapStart = Math.max(cap.start, r.origStart);
      const overlapEnd = Math.min(cap.end, r.origEnd);
      if (overlapEnd - overlapStart >= 0.12) {
        mappedCaptions.push({
          ...cap,
          start: Math.round((r.outStart + (overlapStart - r.origStart)) * 100) / 100,
          end: Math.round((r.outStart + (overlapEnd - r.origStart)) * 100) / 100,
        });
        break;
      }
    }
  }

  return {
    mappedCaptions,
    totalOutputDuration: Math.max(0.5, Math.round(outputOffset * 100) / 100),
  };
}

function getColorGradeFilters(grade: ColorGradePreset, sharpen: boolean, vignette: boolean): string[] {
  const filters: string[] = [];
  switch (grade) {
    case 'vibrant':
      filters.push('eq=contrast=1.09:saturation=1.28:brightness=0.02');
      break;
    case 'cinematic':
      filters.push('eq=contrast=1.14:saturation=0.92:brightness=-0.02', 'colorbalance=rs=-0.04:bs=0.06:rm=0.03:bm=-0.03');
      break;
    case 'warm-luxury':
      filters.push('eq=contrast=1.08:saturation=1.12:brightness=0.01', 'colorbalance=rs=0.07:gs=0.02:bs=-0.06');
      break;
    case 'clean-studio':
      filters.push('eq=contrast=1.06:saturation=1.08:brightness=0.03');
      break;
    case 'high-contrast':
      filters.push('eq=contrast=1.20:saturation=1.18:brightness=0.01');
      break;
    default:
      break;
  }
  if (sharpen) {
    filters.push('unsharp=5:5:0.65:3:3:0.0');
  }
  if (vignette) {
    filters.push('vignette=angle=PI/5');
  }
  return filters;
}

function escapePathForFfmpegFilter(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function buildDynamicZoomFilter(
  width: number,
  height: number,
  zooms: DynamicZoomCue[]
): string | null {
  const valid = zooms
    .filter((z) => z.end > z.start + 0.3 && z.intensity > 1.01)
    .slice(0, 10);
  if (valid.length === 0) return null;

  // Smooth trapezoidal ramp expression per zoom cue: 0 -> (intensity - 1) -> 0
  const terms = valid.map((z) => {
    const delta = (Math.min(1.25, z.intensity) - 1).toFixed(3);
    const s = z.start.toFixed(2);
    const e = z.end.toFixed(2);
    return `${delta}*between(t,${s},${e})*min(1,(t-${s})/0.35)*min(1,(${e}-t)/0.35)`;
  });

  const zoomExpr = `1+${terms.join('+')}`;
  const wExpr = `trunc(${width}*(${zoomExpr})/2)*2`;
  const hExpr = `trunc(${height}*(${zoomExpr})/2)*2`;
  return `scale=w='${wExpr}':h='${hExpr}':eval=frame,crop=${width}:${height}:'(iw-${width})/2':'(ih-${height})/2'`;
}

function parseTimeToSeconds(hhmmss: string): number {
  const parts = hhmmss.split(':').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

export async function renderMarketingVideo(params: {
  sourcePath: string;
  metadata: VideoMetadata;
  plan: MarketingEditPlan;
  outputPath: string;
  onProgress: (progress: VideoRenderProgress) => void;
}): Promise<{ ok: boolean; outputPath?: string; srtPath?: string; encoder?: string; error?: string }> {
  const { sourcePath, metadata, plan, outputPath, onProgress } = params;
  renderCancelled = false;

  onProgress({ stage: 'preparing', percent: 3 });

  const hw = await detectHardwareProfile(false);
  const ffmpegPath = getFfmpegBinaryPath();
  const { width, height } = getResolutionForAspect(plan.aspectRatio);

  const activeKeepSegments =
    plan.removeSilences && plan.keepSegments.length > 0
      ? plan.keepSegments
      : [{ start: 0, end: metadata.duration }];

  const { mappedCaptions, totalOutputDuration } = remapCaptionsToKeepSegments(
    plan.captions,
    activeKeepSegments,
    plan.removeSilences,
    metadata.duration
  );

  // Write ASS overlay & matching SRT file
  const tmpDir = getTempWorkDir();
  const assPath = path.join(tmpDir, `marketing-${Date.now()}.ass`);
  const assContent = generateMarketingAssScript(plan, mappedCaptions, totalOutputDuration);
  fs.writeFileSync(assPath, assContent, 'utf-8');

  const srtPath = outputPath.replace(/\.[^.]+$/, '.srt');
  try {
    fs.writeFileSync(srtPath, generateSrtContent(mappedCaptions), 'utf-8');
  } catch {
    // Non-fatal
  }

  const hasMusic = Boolean(plan.bgMusicPath && fs.existsSync(plan.bgMusicPath));
  const needsConcat =
    plan.removeSilences &&
    activeKeepSegments.length > 0 &&
    (activeKeepSegments.length > 1 ||
      activeKeepSegments[0].start > 0.1 ||
      activeKeepSegments[0].end < metadata.duration - 0.1);

  const filterSteps: string[] = [];
  let videoLabel = '0:v';
  let audioLabel = metadata.hasAudio ? '0:a' : '';

  // 1. Jump-cut trimming & concat
  if (needsConcat) {
    const concatInputs: string[] = [];
    activeKeepSegments.forEach((seg, idx) => {
      const s = Math.max(0, seg.start).toFixed(3);
      const e = Math.min(metadata.duration, seg.end).toFixed(3);
      filterSteps.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[vseg${idx}]`);
      if (metadata.hasAudio) {
        filterSteps.push(`[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[aseg${idx}]`);
        concatInputs.push(`[vseg${idx}][aseg${idx}]`);
      } else {
        concatInputs.push(`[vseg${idx}]`);
      }
    });

    if (metadata.hasAudio) {
      filterSteps.push(
        `${concatInputs.join('')}concat=n=${activeKeepSegments.length}:v=1:a=1[vcut][acut]`
      );
      videoLabel = 'vcut';
      audioLabel = 'acut';
    } else {
      filterSteps.push(`${concatInputs.join('')}concat=n=${activeKeepSegments.length}:v=1:a=0[vcut]`);
      videoLabel = 'vcut';
    }
  }

  // 2. Smart reframe, dynamic punch-in zooms, color grading, ASS marketing overlays
  const postVideoChain: string[] = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    'setsar=1',
  ];

  const zoomFilter = buildDynamicZoomFilter(width, height, plan.dynamicZooms);
  if (zoomFilter) {
    postVideoChain.push(zoomFilter);
  }

  postVideoChain.push(...getColorGradeFilters(plan.colorGrade, plan.sharpen, plan.vignette));
  postVideoChain.push(`ass='${escapePathForFfmpegFilter(assPath)}'`);

  filterSteps.push(`[${videoLabel}]${postVideoChain.join(',')}[vstyled]`);
  videoLabel = 'vstyled';

  // 3. Animated retention progress bar across the top edge
  if (plan.progressBar && totalOutputDuration > 0.5) {
    const hexClean = (plan.progressBarColor || '#6366F1').replace('#', '');
    const barH = plan.aspectRatio === '9:16' ? 12 : 10;
    filterSteps.push(
      `color=c=0x${hexClean}:s=${width}x${barH}:r=${Math.round(metadata.fps || 30)}[pbar]`
    );
    filterSteps.push(
      `[${videoLabel}][pbar]overlay=x='min(0,-${width}+(t/${totalOutputDuration.toFixed(2)})*${width})':y=0:shortest=1[vfinal]`
    );
    videoLabel = 'vfinal';
  }

  // 4. Audio mastering + optional background music with auto-ducking
  if (hasMusic && metadata.hasAudio && audioLabel) {
    const vol = Math.max(0.04, Math.min(0.6, plan.bgMusicVolume || 0.16)).toFixed(2);
    if (plan.autoDucking) {
      filterSteps.push(`[${audioLabel}]asplit=2[voice_main][voice_sc]`);
      filterSteps.push(`[1:a]volume=${vol}[music_raw]`);
      filterSteps.push(
        `[music_raw][voice_sc]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=320[music_duck]`
      );
      filterSteps.push(`[voice_main][music_duck]amix=inputs=2:duration=first:normalize=0[afinal]`);
      audioLabel = 'afinal';
    } else {
      filterSteps.push(`[1:a]volume=${vol}[music_raw]`);
      filterSteps.push(`[${audioLabel}][music_raw]amix=inputs=2:duration=first:normalize=0[afinal]`);
      audioLabel = 'afinal';
    }
  } else if (hasMusic && !metadata.hasAudio) {
    const vol = Math.max(0.1, Math.min(0.8, plan.bgMusicVolume || 0.3)).toFixed(2);
    filterSteps.push(`[1:a]volume=${vol},atrim=0:${totalOutputDuration.toFixed(2)}[afinal]`);
    audioLabel = 'afinal';
  }

  const filterComplex = filterSteps.join(';');

  const runEncodeAttempt = (encoder: 'h264_nvenc' | 'libx264'): Promise<{ ok: boolean; error?: string }> =>
    new Promise((resolve) => {
      const args: string[] = ['-y', '-hide_banner', '-i', sourcePath];
      if (hasMusic && plan.bgMusicPath) {
        args.push('-stream_loop', '-1', '-i', plan.bgMusicPath);
      }

      args.push('-filter_complex', filterComplex, '-map', `[${videoLabel}]`);
      if (audioLabel) {
        args.push('-map', `[${audioLabel}]`, '-c:a', 'aac', '-b:a', '192k');
      } else {
        args.push('-an');
      }

      if (encoder === 'h264_nvenc') {
        args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', '20', '-pix_fmt', 'yuv420p');
      } else {
        args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p');
      }

      args.push('-movflags', '+faststart', outputPath);

      const proc = spawn(ffmpegPath, args);
      activeRenderProcess = proc;

      let errTail = '';
      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        errTail = (errTail + text).slice(-2500);

        const timeMatch = text.match(/time=(\d+:\d+:\d+\.\d+)/);
        const fpsMatch = text.match(/fps=\s*([0-9.]+)/);
        const speedMatch = text.match(/speed=\s*([0-9.]+x)/);
        if (timeMatch) {
          const curSec = parseTimeToSeconds(timeMatch[1]);
          const pct = Math.min(99, Math.max(5, Math.round((curSec / Math.max(0.5, totalOutputDuration)) * 100)));
          onProgress({
            stage: 'rendering',
            percent: pct,
            fps: fpsMatch ? Number.parseFloat(fpsMatch[1]) : undefined,
            speed: speedMatch ? speedMatch[1] : undefined,
            encoder: encoder === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
          });
        }
      });

      proc.on('close', (code) => {
        activeRenderProcess = null;
        if (renderCancelled) {
          resolve({ ok: false, error: 'Renderizado cancelado por el usuario.' });
        } else if (code === 0 && fs.existsSync(outputPath)) {
          resolve({ ok: true });
        } else {
          const lastLine =
            errTail
              .split(/\r?\n/)
              .reverse()
              .find((l) => l.trim().length > 0) ?? `FFmpeg finalizó con código ${code}`;
          resolve({ ok: false, error: lastLine });
        }
      });

      proc.on('error', (err) => {
        activeRenderProcess = null;
        resolve({ ok: false, error: err.message });
      });
    });

  try {
    let encoderUsed: 'h264_nvenc' | 'libx264' = hw.activeVideoEncoder;
    let res = await runEncodeAttempt(encoderUsed);

    // Automatic transparent fallback from NVENC to libx264 if GPU encoder rejects parameters
    if (!res.ok && !renderCancelled && encoderUsed === 'h264_nvenc') {
      encoderUsed = 'libx264';
      onProgress({
        stage: 'rendering',
        percent: 8,
        encoder: 'CPU libx264 (Respaldo)',
      });
      res = await runEncodeAttempt('libx264');
    }

    if (renderCancelled) {
      onProgress({ stage: 'cancelled', percent: 0, error: 'Cancelado' });
      return { ok: false, error: 'Renderizado cancelado.' };
    }

    if (!res.ok) {
      onProgress({ stage: 'error', percent: 0, error: res.error });
      return { ok: false, error: res.error };
    }

    onProgress({
      stage: 'done',
      percent: 100,
      encoder: encoderUsed === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
      outputPath,
      srtPath: fs.existsSync(srtPath) ? srtPath : undefined,
    });

    return {
      ok: true,
      outputPath,
      srtPath: fs.existsSync(srtPath) ? srtPath : undefined,
      encoder: encoderUsed === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
    };
  } finally {
    if (fs.existsSync(assPath)) {
      try {
        fs.unlinkSync(assPath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}
