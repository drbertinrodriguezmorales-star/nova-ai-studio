import crypto from 'crypto';
import { execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { Worker } from 'worker_threads';
import { MARKETING_GOALS, SUBTITLE_STYLE_DEFAULTS } from '../../shared/constants';
import type {
  BrollCue,
  ColorGradePreset,
  DynamicZoomCue,
  KeepSegment,
  LogoCorner,
  MarketingEditPlan,
  MarketingGoalPreset,
  SilenceInterval,
  StyledCaption,
  TranscriptSegment,
  VideoAnalysisProgress,
  VideoAnalysisResult,
  VideoMetadata,
  VideoRenderProgress,
  ViralClipSuggestion,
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
import { gatherWebContextForPrompt } from './webService';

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
  const sorted = [...words].sort((a, b) => b.length - a.length);
  return sorted.slice(0, Math.min(2, Math.max(1, Math.floor(words.length / 3))));
}

function generateDefaultZooms(duration: number, goal: MarketingGoalPreset): DynamicZoomCue[] {
  const interval = goal === 'reels-viral' || goal === 'sales-ad' ? 4.5 : 7.0;
  const intensity = goal === 'reels-viral' || goal === 'sales-ad' ? 1.13 : 1.09;
  const zooms: DynamicZoomCue[] = [];
  let t = 2.0;
  let idx = 0;
  while (t + 1.6 < duration && zooms.length < 14) {
    zooms.push({
      id: `zoom-${++idx}`,
      start: Math.round(t * 100) / 100,
      end: Math.round(Math.min(duration - 0.25, t + 2.0) * 100) / 100,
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
  const settings = loadSettings();
  const brand = settings.brandKit;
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
    userBrief.trim().length > 0 && userBrief.trim().length <= 54 && !/^https?:\/\//i.test(userBrief.trim())
      ? userBrief.trim()
      : firstWords
        ? `${firstWords}...`
        : 'DESCUBRE CÓMO TRANSFORMAR TUS RESULTADOS';

  const highlightColor = brand.enabled && brand.accentColor ? brand.accentColor : styleDef.highlightColor;
  const ctaText =
    brand.enabled && brand.defaultCta.trim()
      ? brand.defaultCta.trim()
      : 'ESCRÍBENOS AHORA Y AGENDA HOY';

  return {
    id: crypto.randomUUID(),
    title: `Video Marketing — ${analysis.metadata.fileName.replace(/\.[^.]+$/, '')}`,
    goal,
    marketingAngle:
      userBrief.trim() ||
      'Ritmo ágil con gancho visual inicial, audio de estudio, eliminación de silencios y subtítulos de alto impacto.',
    aspectRatio: goalDef.defaultAspect,
    targetDurationSec: Math.round(totalKept * 10) / 10,
    removeSilences: analysis.silences.some((s) => s.duration >= 0.55),
    keepSegments,
    hookText,
    hookDurationSec: 3.5,
    ctaText,
    ctaDurationSec: 4.0,
    colorGrade: goalDef.defaultGrade,
    introEffect:
      goal === 'reels-viral' || goal === 'sales-ad'
        ? 'flash-white'
        : goal === 'educational'
          ? 'zoom-punch'
          : 'fade-in',
    outroFade: true,
    visualEffect:
      analysis.metadata.width > analysis.metadata.height && goalDef.defaultAspect === '9:16'
        ? 'blur-background'
        : 'none',
    impactFlashes: goal === 'reels-viral' || goal === 'sales-ad',
    vignette: goal === 'testimonial' || goal === 'youtube-dynamic',
    sharpen: true,
    studioAudioEnhance: true,
    applyBrandLogo: Boolean(brand.enabled && brand.logoPath && fs.existsSync(brand.logoPath)),
    brandLogoPath: brand.logoPath,
    brandLogoCorner: brand.logoCorner,
    brandLogoScale: brand.logoScale,
    brandLogoOpacity: brand.logoOpacity,
    generateThumbnail: true,
    progressBar: goal !== 'youtube-dynamic',
    progressBarColor: highlightColor,
    subtitleStyle: goalDef.defaultStyle,
    subtitleAnimation:
      goal === 'reels-viral' || goal === 'sales-ad'
        ? 'karaoke'
        : goal === 'educational'
          ? 'pop'
          : 'slide-up',
    subtitleFontSize: styleDef.fontSize,
    subtitlePrimaryColor: styleDef.primaryColor,
    subtitleHighlightColor: highlightColor,
    subtitlePositionY: styleDef.positionY,
    captions,
    dynamicZooms: generateDefaultZooms(totalKept, goal),
    brollCues: [],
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
      'Plan base de alto impacto generado automáticamente con audio de estudio, detección de silencios, zooms de retención y resaltado de palabras clave. Puedes afinarlo con el chat de la IA local en cualquier momento.',
    generatedBy: 'Motor Heurístico Offline',
  };
}

export async function generateAiMarketingEditPlan(params: {
  analysis: VideoAnalysisResult;
  goal: MarketingGoalPreset;
  userBrief: string;
  useRagContext: boolean;
  useWebContext?: boolean;
}): Promise<{ plan: MarketingEditPlan; usedLlm: boolean; warning?: string }> {
  const basePlan = buildDeterministicPlan(params.analysis, params.goal, params.userBrief);
  const settings = loadSettings();
  const goalDef = MARKETING_GOALS.find((g) => g.id === params.goal) ?? MARKETING_GOALS[0];

  const ragHits = params.useRagContext
    ? queryKnowledgeBase(`${params.userBrief} ${params.analysis.fullText.slice(0, 400)}`, 4)
    : [];
  const ragBlock = formatRagContextBlock(ragHits);

  let webBlock = '';
  if (params.useWebContext && params.userBrief.trim()) {
    const webRes = await gatherWebContextForPrompt(params.userBrief);
    webBlock = webRes.contextBlock;
  }

  const brandBlock = settings.brandKit.enabled
    ? `MARCA DEL USUARIO: ${settings.brandKit.brandName || 'Personalizada'} | CTA habitual: ${settings.brandKit.defaultCta}`
    : '';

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
${brandBlock}
DURACIÓN ORIGINAL: ${params.analysis.metadata.duration.toFixed(1)} segundos
SILENCIOS DETECTADOS: ${params.analysis.silences.length} pausas muertas
${ragBlock ? `\n${ragBlock}\n` : ''}
${webBlock ? `\n${webBlock}\n` : ''}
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

  const brandHighlight =
    settings.brandKit.enabled && settings.brandKit.accentColor
      ? settings.brandKit.accentColor
      : styleDefaults.highlightColor;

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
    subtitleHighlightColor: brandHighlight,
    subtitlePositionY: styleDefaults.positionY,
    progressBarColor: brandHighlight,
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

/**
 * Extracts up to 3 high-impact viral clip windows (Reels / Shorts / TikTok) from a video analysis.
 */
export async function extractViralClips(params: {
  analysis: VideoAnalysisResult;
  goal: MarketingGoalPreset;
}): Promise<{ clips: ViralClipSuggestion[]; usedLlm: boolean }> {
  const { analysis, goal } = params;
  const dur = Math.max(1, analysis.metadata.duration);

  const buildHeuristicClips = (): ViralClipSuggestion[] => {
    const windowSize = dur > 90 ? 45 : dur > 45 ? 25 : Math.max(4, Math.round(dur * 0.65));
    if (dur <= 12) {
      return [
        {
          id: 'viral-1',
          title: 'Clip Principal Completo',
          hookText: 'MIRA ESTO HASTA EL FINAL',
          start: 0,
          end: Math.round(dur * 10) / 10,
          score: 92,
          reason: 'Duración ideal lista para Reels/TikTok de alto impacto.',
        },
      ];
    }

    const candidates: ViralClipSuggestion[] = [];
    const positions = [0, Math.max(0, dur * 0.35 - windowSize / 2), Math.max(0, dur - windowSize)];
    const labels = ['Gancho de Apertura', 'Clímax de Valor Central', 'Cierre con Oferta y CTA'];

    positions.forEach((rawStart, i) => {
      const start = Math.max(0, Math.round(rawStart * 10) / 10);
      const end = Math.min(dur, Math.round((start + windowSize) * 10) / 10);
      if (end - start < 3) return;
      const segText = analysis.transcript
        .filter((t) => t.start >= start && t.end <= end)
        .map((t) => t.text)
        .join(' ');
      const shortHook =
        segText.split(/\s+/).filter(Boolean).slice(0, 6).join(' ').toUpperCase() ||
        labels[i].toUpperCase();
      candidates.push({
        id: `viral-${i + 1}`,
        title: labels[i],
        hookText: shortHook,
        start,
        end,
        score: 94 - i * 4,
        reason: `Ventana dinámica de ${Math.round(end - start)}s con alto potencial de retención.`,
      });
    });

    return candidates;
  };

  if (analysis.transcript.length < 2) {
    return { clips: buildHeuristicClips(), usedLlm: false };
  }

  const transcriptLines = analysis.transcript
    .slice(0, 140)
    .map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)
    .join('\n');

  const llmRes = await generateStructuredJson<{
    clips?: Array<{
      title?: string;
      hookText?: string;
      start?: number;
      end?: number;
      score?: number;
      reason?: string;
    }>;
  }>({
    messages: [
      {
        role: 'system',
        content: `Eres un experto en retención viral para Reels, TikTok y YouTube Shorts.
Analiza la transcripción y extrae exactamente 3 fragmentos (clips virales) de máximo 60 segundos cada uno (o proporcionales a la duración del video) que tengan el mayor impacto de marketing.
Responde ÚNICAMENTE JSON válido:
{
  "clips": [
    {
      "title": "Nombre atractivo del clip",
      "hookText": "GANCHO EN MAYÚSCULAS DE MÁX 7 PALABRAS",
      "start": 0.0,
      "end": 32.0,
      "score": 95,
      "reason": "Por qué este momento retiene y convierte"
    }
  ]
}`,
      },
      {
        role: 'user',
        content: `OBJETIVO: ${goal}\nDURACIÓN TOTAL: ${dur.toFixed(1)}s\nTRANSCRIPCIÓN:\n${transcriptLines}`,
      },
    ],
    temperature: 0.4,
  });

  if (!llmRes.ok || !Array.isArray(llmRes.data?.clips) || llmRes.data.clips.length === 0) {
    return { clips: buildHeuristicClips(), usedLlm: false };
  }

  const validClips: ViralClipSuggestion[] = llmRes.data.clips
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && Number(c.end) > Number(c.start) + 2)
    .slice(0, 3)
    .map((c, idx) => ({
      id: `ai-viral-${idx + 1}`,
      title: String(c.title || `Clip Viral #${idx + 1}`),
      hookText: String(c.hookText || 'NO TE PIERDAS ESTO').toUpperCase(),
      start: Math.max(0, Math.round(Number(c.start) * 10) / 10),
      end: Math.min(dur, Math.round(Number(c.end) * 10) / 10),
      score: Math.max(60, Math.min(99, Math.round(Number(c.score) || 90))),
      reason: String(c.reason || 'Momento de alto impacto detectado por IA local.'),
    }));

  if (validClips.length === 0) {
    return { clips: buildHeuristicClips(), usedLlm: false };
  }

  return { clips: validClips, usedLlm: true };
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
    "introEffect": "none" | "flash-white" | "zoom-punch" | "fade-in",
    "outroFade": true,
    "visualEffect": "none" | "blur-background" | "glow-dreamy" | "glitch-rgb" | "retro-vhs" | "cinema-bars",
    "impactFlashes": true,
    "subtitleStyle": "hormozi" | "neon-cyan" | "luxury-minimal" | "bold-box" | "editorial",
    "subtitleAnimation": "karaoke" | "pop" | "slide-up" | "fade",
    "subtitleHighlightColor": "#FACC15",
    "subtitleFontSize": 64,
    "removeSilences": true,
    "studioAudioEnhance": true,
    "applyBrandLogo": true,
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
    introEffect: currentPlan.introEffect,
    visualEffect: currentPlan.visualEffect,
    impactFlashes: currentPlan.impactFlashes,
    subtitleStyle: currentPlan.subtitleStyle,
    subtitleAnimation: currentPlan.subtitleAnimation,
    subtitleHighlightColor: currentPlan.subtitleHighlightColor,
    subtitleFontSize: currentPlan.subtitleFontSize,
    removeSilences: currentPlan.removeSilences,
    studioAudioEnhance: currentPlan.studioAudioEnhance,
    applyBrandLogo: currentPlan.applyBrandLogo,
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
      ...(patch.introEffect ? { introEffect: patch.introEffect } : {}),
      ...(typeof patch.outroFade === 'boolean' ? { outroFade: patch.outroFade } : {}),
      ...(patch.visualEffect ? { visualEffect: patch.visualEffect } : {}),
      ...(typeof patch.impactFlashes === 'boolean' ? { impactFlashes: patch.impactFlashes } : {}),
      ...(patch.subtitleAnimation ? { subtitleAnimation: patch.subtitleAnimation } : {}),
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
      ...(typeof patch.studioAudioEnhance === 'boolean'
        ? { studioAudioEnhance: patch.studioAudioEnhance }
        : {}),
      ...(typeof patch.applyBrandLogo === 'boolean'
        ? { applyBrandLogo: patch.applyBrandLogo }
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

  // Deterministic offline fallback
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

  if (lower.includes('glitch')) {
    next.visualEffect = 'glitch-rgb';
    changes.push('efecto CapCut Glitch RGB');
  } else if (lower.includes('vhs') || lower.includes('retro')) {
    next.visualEffect = 'retro-vhs';
    changes.push('efecto CapCut Retro VHS');
  } else if (lower.includes('glow') || lower.includes('brillo') || lower.includes('suave')) {
    next.visualEffect = 'glow-dreamy';
    changes.push('efecto CapCut Glow Suave');
  } else if (lower.includes('desenfoc') || lower.includes('blur')) {
    next.visualEffect = 'blur-background';
    changes.push('fondo desenfocado estilo CapCut');
  } else if (lower.includes('barra')) {
    next.visualEffect = 'cinema-bars';
    changes.push('barras cinematográficas');
  }

  if (lower.includes('karaoke')) {
    next.subtitleAnimation = 'karaoke';
    changes.push('subtítulos Karaoke CapCut palabra por palabra');
  } else if (lower.includes('pop') || lower.includes('rebote')) {
    next.subtitleAnimation = 'pop';
    changes.push('animación Pop CapCut');
  } else if (lower.includes('desliz') || lower.includes('slide')) {
    next.subtitleAnimation = 'slide-up';
    changes.push('animación Slide-Up');
  }

  if (lower.includes('flash')) {
    next.introEffect = 'flash-white';
    next.impactFlashes = true;
    changes.push('flash blanco de entrada y destellos de impacto');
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

  if (lower.includes('audio') || lower.includes('ruido')) {
    next.studioAudioEnhance = true;
    changes.push('activada mejora de audio de estudio');
  }

  return {
    plan: next,
    reply:
      changes.length > 0
        ? `Apliqué estos ajustes al plan: ${changes.join(', ')}.`
        : 'Conecta Ollama en la sección "Modelos & GPU" para ediciones conversacionales libres, o ajusta cualquier parámetro desde el panel derecho.',
    usedLlm: false,
  };
}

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

function buildDynamicZoomFilter(
  width: number,
  height: number,
  zooms: DynamicZoomCue[]
): string | null {
  const valid = zooms
    .filter((z) => z.end > z.start + 0.3 && z.intensity > 1.01)
    .slice(0, 10);
  if (valid.length === 0) return null;

  const terms = valid.map((z) => {
    const delta = (Math.min(1.25, z.intensity) - 1).toFixed(3);
    const s = z.start.toFixed(2);
    const e = z.end.toFixed(2);
    return `${delta}*between(t,${s},${e})*max(0,min(1,(t-${s})/0.35))*max(0,min(1,(${e}-t)/0.35))`;
  });

  const zoomExpr = `1+max(0,${terms.join('+')})`;
  const wExpr = `max(${width},trunc(${width}*(${zoomExpr})/2)*2)`;
  const hExpr = `max(${height},trunc(${height}*(${zoomExpr})/2)*2)`;
  return `scale=w='${wExpr}':h='${hExpr}':eval=frame,crop=${width}:${height}:'max(0,(iw-${width})/2)':'max(0,(ih-${height})/2)'`;
}

function getLogoOverlayCoords(corner: LogoCorner, pad = 36): { x: string; y: string } {
  switch (corner) {
    case 'top-left':
      return { x: `${pad}`, y: `${pad + 18}` };
    case 'bottom-left':
      return { x: `${pad}`, y: `H-h-${pad}` };
    case 'bottom-right':
      return { x: `W-w-${pad}`, y: `H-h-${pad}` };
    case 'top-right':
    default:
      return { x: `W-w-${pad}`, y: `${pad + 18}` };
  }
}

function parseTimeToSeconds(hhmmss: string): number {
  const parts = hhmmss.split(':').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function extractMeaningfulFfmpegError(stderr: string, exitCode: number | null): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const isNoiseOrStats = (line: string): boolean =>
    /^conversion failed/i.test(line) ||
    /^frame=\s*\d+/i.test(line) ||
    /Qavg:/i.test(line) ||
    /^\[libx264\b/i.test(line) ||
    /^\[out#/i.test(line) ||
    /^video:\d+/i.test(line) ||
    /muxing overhead/i.test(line) ||
    /encoded \d+ frames/i.test(line) ||
    /Lsize=/i.test(line);

  const explicitErrors = lines.filter(
    (l) =>
      !isNoiseOrStats(l) &&
      /(error|invalid|unable|failed|no such|cannot|not found|incompatible|too many packets|permission denied|could not|out of memory|moov atom|does not contain)/i.test(
        l
      )
  );

  if (explicitErrors.length > 0) {
    return explicitErrors.slice(-2).join(' | ').slice(0, 420);
  }

  const fallback = [...lines].reverse().find((l) => !isNoiseOrStats(l));
  return (fallback || `FFmpeg finalizó con código ${exitCode}`).slice(0, 420);
}

async function generateThumbnailFromVideo(
  renderedVideoPath: string,
  totalDuration: number
): Promise<string | undefined> {
  const ffmpegPath = getFfmpegBinaryPath();
  const thumbPath = renderedVideoPath.replace(/\.[^.]+$/, '_thumbnail.png');
  const seekTime = Math.min(1.2, Math.max(0.2, totalDuration * 0.22));
  try {
    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        seekTime.toFixed(2),
        '-i',
        renderedVideoPath,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        thumbPath,
      ],
      { timeout: 15_000 }
    );
    return fs.existsSync(thumbPath) ? thumbPath : undefined;
  } catch {
    return undefined;
  }
}

export async function renderMarketingVideo(params: {
  sourcePath: string;
  metadata: VideoMetadata;
  plan: MarketingEditPlan;
  outputPath: string;
  onProgress: (progress: VideoRenderProgress) => void;
}): Promise<{
  ok: boolean;
  outputPath?: string;
  srtPath?: string;
  thumbnailPath?: string;
  encoder?: string;
  error?: string;
}> {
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

  // Write ASS overlay & filtergraph script into tmpDir and execute FFmpeg with cwd: tmpDir.
  // Using bare ASCII relative filenames avoids ALL Windows drive-letter (C:\), space, and accent escaping bugs in libass/FFmpeg.
  const tmpDir = getTempWorkDir();
  const runStamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const assFileName = `marketing-${runStamp}.ass`;
  const assPath = path.join(tmpDir, assFileName);
  const filterScriptName = `filter-${runStamp}.txt`;
  const filterScriptPath = path.join(tmpDir, filterScriptName);

  const assContent = generateMarketingAssScript(plan, mappedCaptions, totalOutputDuration);
  fs.writeFileSync(assPath, assContent, 'utf-8');

  const srtPath = outputPath.replace(/\.[^.]+$/, '.srt');
  try {
    fs.writeFileSync(srtPath, generateSrtContent(mappedCaptions), 'utf-8');
  } catch {
    // Non-fatal
  }

  // Track dynamic FFmpeg input indices cleanly:
  // Input 0: Main source video
  let nextInputIdx = 1;
  const extraInputArgs: string[] = [];

  const hasMusic = Boolean(plan.bgMusicPath && fs.existsSync(plan.bgMusicPath));
  let musicInputIdx = -1;
  if (hasMusic && plan.bgMusicPath) {
    musicInputIdx = nextInputIdx++;
    extraInputArgs.push('-stream_loop', '-1', '-i', path.resolve(plan.bgMusicPath));
  }

  const hasBrandLogo = Boolean(
    plan.applyBrandLogo && plan.brandLogoPath && fs.existsSync(plan.brandLogoPath)
  );
  let logoInputIdx = -1;
  if (hasBrandLogo && plan.brandLogoPath) {
    logoInputIdx = nextInputIdx++;
    extraInputArgs.push('-i', path.resolve(plan.brandLogoPath));
  }

  const validBrolls: Array<{ cue: BrollCue; inputIdx: number }> = [];
  for (const cue of (plan.brollCues ?? []).slice(0, 6)) {
    if (cue.imagePath && fs.existsSync(cue.imagePath) && cue.end > cue.start + 0.2) {
      const idx = nextInputIdx++;
      extraInputArgs.push('-loop', '1', '-i', path.resolve(cue.imagePath));
      validBrolls.push({ cue, inputIdx: idx });
    }
  }

  const needsConcat =
    plan.removeSilences &&
    activeKeepSegments.length > 0 &&
    (activeKeepSegments.length > 1 ||
      activeKeepSegments[0].start > 0.1 ||
      activeKeepSegments[0].end < metadata.duration - 0.1);

  type RenderTier = 'full' | 'safe' | 'minimal';

  const targetFps = Math.max(24, Math.min(60, Math.round(metadata.fps || 30)));

  const buildFilterGraph = (tier: RenderTier): { filterComplex: string; videoLabel: string; audioLabel: string } => {
    const filterSteps: string[] = [];
    let videoLabel = '0:v';
    let audioLabel = metadata.hasAudio ? '0:a' : '';
    const isMinimal = tier === 'minimal';
    const isSafe = tier === 'safe' || isMinimal;

    // 1. Jump-cut trimming & concat (skipped only in ultra-minimal fallback)
    if (needsConcat && !isMinimal) {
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

    // 1b. Normalize VFR smartphone videos to clean CFR timestamps starting at PTS=0
    filterSteps.push(`[${videoLabel}]fps=${targetFps},setpts=PTS-STARTPTS[vcfr]`);
    videoLabel = 'vcfr';

    // 2. Smart reframe (CapCut Blurred Background vs Fill-Crop)
    if (plan.visualEffect === 'blur-background' && !isMinimal) {
      filterSteps.push(`[${videoLabel}]split=2[bg_in][fg_in]`);
      filterSteps.push(
        `[bg_in]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=24:4,eq=brightness=-0.08[vbg]`
      );
      filterSteps.push(
        `[fg_in]scale=${width}:${height}:force_original_aspect_ratio=decrease[vfg]`
      );
      filterSteps.push(`[vbg][vfg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[vreframed]`);
      videoLabel = 'vreframed';
    } else {
      filterSteps.push(
        `[${videoLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=yuv420p[vreframed]`
      );
      videoLabel = 'vreframed';
    }

    // 2b. Intro Zoom Punch + Dynamic Punch-In Zooms + Color Grading
    const styleChain: string[] = [];
    if (!isSafe) {
      const effectiveZooms: DynamicZoomCue[] = [...(plan.dynamicZooms ?? [])];
      if (plan.introEffect === 'zoom-punch' && totalOutputDuration > 0.8) {
        effectiveZooms.unshift({
          id: 'intro-punch',
          start: 0,
          end: 0.65,
          intensity: 1.16,
          reason: 'Zoom punch inicial',
        });
      }
      const zoomFilter = buildDynamicZoomFilter(width, height, effectiveZooms);
      if (zoomFilter) {
        styleChain.push(zoomFilter);
      }
      styleChain.push(...getColorGradeFilters(plan.colorGrade, plan.sharpen, plan.vignette));

      if (plan.impactFlashes && plan.dynamicZooms.length > 0) {
        const flashCond = plan.dynamicZooms
          .slice(0, 8)
          .map((z) => `between(t,${z.start.toFixed(2)},${(z.start + 0.13).toFixed(2)})`)
          .join('+');
        if (flashCond) {
          styleChain.push(`eq=brightness=0.22:enable='${flashCond}'`);
        }
      }
    } else if (!isMinimal && plan.colorGrade !== 'original') {
      styleChain.push(...getColorGradeFilters(plan.colorGrade, false, false));
    }

    if (styleChain.length > 0) {
      filterSteps.push(`[${videoLabel}]${styleChain.join(',')}[vbase]`);
      videoLabel = 'vbase';
    }

    // 2c. CapCut Signature Visual Effects (Glow, Glitch RGB, Retro VHS, Cinema Bars)
    if (!isSafe && plan.visualEffect && plan.visualEffect !== 'none' && plan.visualEffect !== 'blur-background') {
      if (plan.visualEffect === 'glow-dreamy') {
        filterSteps.push(`[${videoLabel}]split=2[gl_orig][gl_blur]`);
        filterSteps.push(`[gl_blur]gblur=sigma=14[gl_soft]`);
        filterSteps.push(`[gl_orig][gl_soft]blend=all_mode=screen:all_opacity=0.26[vfx]`);
        videoLabel = 'vfx';
      } else if (plan.visualEffect === 'retro-vhs') {
        filterSteps.push(
          `[${videoLabel}]format=rgba,rgbashift=rh=-3:bh=3,format=yuv420p,noise=alls=7:allf=t,eq=contrast=1.08:saturation=0.92[vfx]`
        );
        videoLabel = 'vfx';
      } else if (plan.visualEffect === 'glitch-rgb') {
        filterSteps.push(
          `[${videoLabel}]format=rgba,rgbashift=rh=-9:bh=9:rv=2:bv=-2:enable='lt(mod(t,3.2),0.16)',format=yuv420p[vfx]`
        );
        videoLabel = 'vfx';
      } else if (plan.visualEffect === 'cinema-bars') {
        const barSize = Math.round(height * 0.085);
        filterSteps.push(
          `[${videoLabel}]drawbox=x=0:y=0:w=iw:h=${barSize}:c=black:t=fill,drawbox=x=0:y=ih-${barSize}:w=iw:h=${barSize}:c=black:t=fill[vfx]`
        );
        videoLabel = 'vfx';
      }
    }

    // 3. B-Roll Product Images
    if (!isMinimal) {
      validBrolls.forEach(({ cue, inputIdx }, idx) => {
        const s = Math.max(0, cue.start).toFixed(2);
        const e = Math.min(totalOutputDuration, cue.end).toFixed(2);
        const dur = Math.max(0.3, Number(e) - Number(s)).toFixed(2);
        const outLabel = `vbroll${idx}`;
        if (cue.layout === 'pip-top') {
          const pipW = Math.round((width * 0.58) / 2) * 2;
          const pipH = Math.round((height * 0.28) / 2) * 2;
          const pipY = Math.round(height * 0.19);
          filterSteps.push(
            `[${inputIdx}:v]scale=${pipW}:${pipH}:force_original_aspect_ratio=decrease,pad=${pipW}:${pipH}:(ow-iw)/2:(oh-ih)/2:color=black@0.65[bimg${idx}]`
          );
          filterSteps.push(
            `[${videoLabel}][bimg${idx}]overlay=x=(W-w)/2:y=${pipY}:enable='between(t,${s},${e})':shortest=1[${outLabel}]`
          );
        } else if (isSafe) {
          filterSteps.push(
            `[${inputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}[bimg${idx}]`
          );
          filterSteps.push(
            `[${videoLabel}][bimg${idx}]overlay=x=0:y=0:enable='between(t,${s},${e})':shortest=1[${outLabel}]`
          );
        } else {
          const zoomExpr = `1+0.08*min(1,max(0,(t-${s})/${dur}))`;
          filterSteps.push(
            `[${inputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},scale=w='max(${width},trunc(${width}*(${zoomExpr})/2)*2)':h='max(${height},trunc(${height}*(${zoomExpr})/2)*2)':eval=frame,crop=${width}:${height}:'max(0,(iw-${width})/2)':'max(0,(ih-${height})/2)'[bimg${idx}]`
          );
          filterSteps.push(
            `[${videoLabel}][bimg${idx}]overlay=x=0:y=0:enable='between(t,${s},${e})':shortest=1[${outLabel}]`
          );
        }
        videoLabel = outLabel;
      });
    }

    // 4. Burn ASS marketing overlays using bare relative filename (cwd = tmpDir)
    filterSteps.push(`[${videoLabel}]ass=${assFileName}[vsub]`);
    videoLabel = 'vsub';

    // 5. Brand Logo Watermark Overlay
    if (hasBrandLogo && logoInputIdx >= 0 && !isMinimal) {
      const logoW = Math.max(48, Math.round((width * Math.max(8, Math.min(35, plan.brandLogoScale || 16))) / 100));
      const alpha = Math.max(0.2, Math.min(1, plan.brandLogoOpacity || 0.9)).toFixed(2);
      const { x, y } = getLogoOverlayCoords(plan.brandLogoCorner || 'top-right');
      filterSteps.push(
        `[${logoInputIdx}:v]scale=${logoW}:-1,format=rgba,colorchannelmixer=aa=${alpha}[brandlogo]`
      );
      filterSteps.push(`[${videoLabel}][brandlogo]overlay=x=${x}:y=${y}[vlogo]`);
      videoLabel = 'vlogo';
    }

    // 6. Animated retention progress bar across top edge (bounded duration to prevent runaway packet queue)
    if (plan.progressBar && !isSafe && totalOutputDuration > 0.5) {
      const hexClean = (plan.progressBarColor || '#6366F1').replace('#', '');
      const barH = plan.aspectRatio === '9:16' ? 12 : 10;
      const barDur = (totalOutputDuration + 2).toFixed(2);
      filterSteps.push(
        `color=c=0x${hexClean}:s=${width}x${barH}:r=${targetFps}:d=${barDur}[pbar]`
      );
      filterSteps.push(
        `[${videoLabel}][pbar]overlay=x='min(0,-${width}+(t/${totalOutputDuration.toFixed(2)})*${width})':y=0:shortest=1[vpbar]`
      );
      videoLabel = 'vpbar';
    }

    // 6b. CapCut Intro / Outro Transitions
    if (!isMinimal) {
      const transFilters: string[] = [];
      if (plan.introEffect === 'flash-white' && totalOutputDuration > 0.5) {
        transFilters.push('fade=t=in:st=0:d=0.28:color=white');
      } else if (plan.introEffect === 'fade-in' && totalOutputDuration > 0.6) {
        transFilters.push('fade=t=in:st=0:d=0.45:color=black');
      }
      if (plan.outroFade && totalOutputDuration > 1.2) {
        transFilters.push(`fade=t=out:st=${Math.max(0.2, totalOutputDuration - 0.45).toFixed(2)}:d=0.45:color=black`);
      }
      if (transFilters.length > 0) {
        filterSteps.push(`[${videoLabel}]${transFilters.join(',')}[vfinal]`);
        videoLabel = 'vfinal';
      }
    }

    // 7. Standardize voice audio + VFR sync + optional Studio Mastering
    if (metadata.hasAudio && audioLabel) {
      if (plan.studioAudioEnhance && !isSafe) {
        filterSteps.push(
          `[${audioLabel}]aresample=async=1:first_pts=0,aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=85,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=15:release=180,loudnorm=I=-14:TP=-1.5:LRA=9[astudio]`
        );
        audioLabel = 'astudio';
      } else {
        filterSteps.push(
          `[${audioLabel}]aresample=async=1:first_pts=0,aformat=sample_rates=48000:channel_layouts=stereo[astd]`
        );
        audioLabel = 'astd';
      }
    }

    // 8. Background music with auto-ducking
    if (hasMusic && musicInputIdx >= 0 && !isMinimal && metadata.hasAudio && audioLabel) {
      const vol = Math.max(0.04, Math.min(0.6, plan.bgMusicVolume || 0.16)).toFixed(2);
      if (plan.autoDucking && !isSafe) {
        filterSteps.push(`[${audioLabel}]asplit=2[voice_main][voice_sc]`);
        filterSteps.push(
          `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${vol}[music_raw]`
        );
        filterSteps.push(
          `[music_raw][voice_sc]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=320[music_duck]`
        );
        filterSteps.push(`[voice_main][music_duck]amix=inputs=2:duration=first:normalize=0[afinal]`);
        audioLabel = 'afinal';
      } else {
        filterSteps.push(
          `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${vol}[music_raw]`
        );
        filterSteps.push(`[${audioLabel}][music_raw]amix=inputs=2:duration=first:normalize=0[afinal]`);
        audioLabel = 'afinal';
      }
    } else if (hasMusic && musicInputIdx >= 0 && !isMinimal && !metadata.hasAudio) {
      const vol = Math.max(0.1, Math.min(0.8, plan.bgMusicVolume || 0.3)).toFixed(2);
      filterSteps.push(
        `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${vol},atrim=0:${totalOutputDuration.toFixed(2)}[afinal]`
      );
      audioLabel = 'afinal';
    }

    return {
      filterComplex: filterSteps.join(';\n'),
      videoLabel,
      audioLabel,
    };
  };

  const runEncodeAttempt = (
    encoder: 'h264_nvenc' | 'libx264',
    tier: RenderTier
  ): Promise<{ ok: boolean; error?: string; fullStderr?: string }> =>
    new Promise((resolve) => {
      const { filterComplex, videoLabel, audioLabel } = buildFilterGraph(tier);
      fs.writeFileSync(filterScriptPath, filterComplex, 'utf-8');

      // In minimal tier, don't attach unused extra inputs (music/logo/broll)
      const attemptExtraInputs = tier === 'minimal' ? [] : extraInputArgs;
      const args: string[] = ['-y', '-hide_banner', '-i', path.resolve(sourcePath), ...attemptExtraInputs];
      args.push('-filter_complex_script', filterScriptName, '-map', `[${videoLabel}]`);
      if (audioLabel) {
        const audioMap = audioLabel.includes(':') ? audioLabel : `[${audioLabel}]`;
        args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '192k');
      } else {
        args.push('-an');
      }

      if (encoder === 'h264_nvenc') {
        args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '21', '-b:v', '0', '-pix_fmt', 'yuv420p');
      } else {
        args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p');
      }

      args.push('-max_muxing_queue_size', '4096', '-movflags', '+faststart', path.resolve(outputPath));

      const proc = spawn(ffmpegPath, args, { cwd: tmpDir, windowsHide: true });
      activeRenderProcess = proc;

      let errTail = '';
      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        errTail = (errTail + text).slice(-6000);

        const timeMatch = text.match(/time=(\d+:\d+:\d+\.\d+)/);
        const fpsMatch = text.match(/fps=\s*([0-9.]+)/);
        const speedMatch = text.match(/speed=\s*([0-9.]+x)/);
        if (timeMatch) {
          const curSec = parseTimeToSeconds(timeMatch[1]);
          const pct = Math.min(96, Math.max(5, Math.round((curSec / Math.max(0.5, totalOutputDuration)) * 96)));
          onProgress({
            stage: 'rendering',
            percent: pct,
            fps: fpsMatch ? Number.parseFloat(fpsMatch[1]) : undefined,
            speed: speedMatch ? speedMatch[1] : undefined,
            encoder:
              encoder === 'h264_nvenc'
                ? 'NVIDIA NVENC'
                : tier === 'minimal'
                  ? 'CPU libx264 (Ultra-Compatible)'
                  : tier === 'safe'
                    ? 'CPU libx264 (Modo Seguro)'
                    : 'CPU libx264',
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
          resolve({
            ok: false,
            error: extractMeaningfulFfmpegError(errTail, code),
            fullStderr: errTail,
          });
        }
      });

      proc.on('error', (err) => {
        activeRenderProcess = null;
        resolve({ ok: false, error: err.message });
      });
    });

  try {
    let encoderUsed: 'h264_nvenc' | 'libx264' = hw.activeVideoEncoder;
    let res = await runEncodeAttempt(encoderUsed, 'full');

    // Fallback 1: NVENC -> CPU libx264 (full effects)
    if (!res.ok && !renderCancelled && encoderUsed === 'h264_nvenc') {
      encoderUsed = 'libx264';
      onProgress({
        stage: 'rendering',
        percent: 8,
        encoder: 'CPU libx264 (Respaldo)',
      });
      res = await runEncodeAttempt('libx264', 'full');
    }

    // Fallback 2: Safe-mode compatible filtergraph
    if (!res.ok && !renderCancelled) {
      encoderUsed = 'libx264';
      onProgress({
        stage: 'rendering',
        percent: 10,
        encoder: 'CPU libx264 (Modo Seguro)',
      });
      res = await runEncodeAttempt('libx264', 'safe');
    }

    // Fallback 3: Ultra-minimal compatible filtergraph (guarantees output on exotic phone/camera videos)
    if (!res.ok && !renderCancelled) {
      encoderUsed = 'libx264';
      onProgress({
        stage: 'rendering',
        percent: 12,
        encoder: 'CPU libx264 (Ultra-Compatible)',
      });
      res = await runEncodeAttempt('libx264', 'minimal');
    }

    if (renderCancelled) {
      onProgress({ stage: 'cancelled', percent: 0, error: 'Cancelado' });
      return { ok: false, error: 'Renderizado cancelado.' };
    }

    if (!res.ok) {
      if (res.fullStderr) {
        try {
          fs.writeFileSync(path.join(tmpDir, 'last-render-error.log'), res.fullStderr, 'utf-8');
        } catch {
          // Ignore log save error
        }
      }
      onProgress({ stage: 'error', percent: 0, error: res.error });
      return { ok: false, error: res.error };
    }

    // 9. Automatic Marketing Thumbnail PNG
    let thumbnailPath: string | undefined;
    if (plan.generateThumbnail) {
      onProgress({
        stage: 'thumbnail',
        percent: 98,
        encoder: encoderUsed === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
      });
      thumbnailPath = await generateThumbnailFromVideo(outputPath, totalOutputDuration);
    }

    onProgress({
      stage: 'done',
      percent: 100,
      encoder: encoderUsed === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
      outputPath,
      srtPath: fs.existsSync(srtPath) ? srtPath : undefined,
      thumbnailPath,
    });

    return {
      ok: true,
      outputPath,
      srtPath: fs.existsSync(srtPath) ? srtPath : undefined,
      thumbnailPath,
      encoder: encoderUsed === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU libx264',
    };
  } finally {
    for (const tmpFile of [assPath, filterScriptPath]) {
      if (fs.existsSync(tmpFile)) {
        try {
          fs.unlinkSync(tmpFile);
        } catch {
          // Ignore cleanup failure
        }
      }
    }
  }
}
