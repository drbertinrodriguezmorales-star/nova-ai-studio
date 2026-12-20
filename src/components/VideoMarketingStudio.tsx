import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Flame,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Mic,
  Music,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { MARKETING_GOALS, SUBTITLE_STYLE_DEFAULTS } from '@shared/constants';
import type {
  AspectRatioPreset,
  CapcutIntroEffect,
  CapcutSubtitleAnimation,
  CapcutVisualEffect,
  ColorGradePreset,
  LogoCorner,
  MarketingEditPlan,
  MarketingGoalPreset,
  SubtitleStylePreset,
  ViralClipSuggestion,
} from '@shared/types';
import { useStudioStore } from '@/store/useStudioStore';

function toNovaMediaUrl(filePath: string): string {
  return `nova-media://local?path=${encodeURIComponent(filePath)}`;
}

function formatSec(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

function cssFilterForGrade(grade: ColorGradePreset, fx?: CapcutVisualEffect): string {
  const parts: string[] = [];
  switch (grade) {
    case 'vibrant':
      parts.push('contrast(1.09) saturate(1.28) brightness(1.02)');
      break;
    case 'cinematic':
      parts.push('contrast(1.14) saturate(0.92) brightness(0.97)');
      break;
    case 'warm-luxury':
      parts.push('contrast(1.08) saturate(1.12) sepia(0.14)');
      break;
    case 'clean-studio':
      parts.push('contrast(1.06) saturate(1.08) brightness(1.03)');
      break;
    case 'high-contrast':
      parts.push('contrast(1.2) saturate(1.16)');
      break;
    default:
      break;
  }
  if (fx === 'glow-dreamy') parts.push('brightness(1.06) contrast(1.04)');
  if (fx === 'retro-vhs') parts.push('sepia(0.18) contrast(1.1) saturate(0.9)');
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function cornerPositionClass(corner: LogoCorner): string {
  switch (corner) {
    case 'top-left':
      return 'left-3 top-4';
    case 'bottom-left':
      return 'bottom-12 left-3';
    case 'bottom-right':
      return 'bottom-12 right-3';
    case 'top-right':
    default:
      return 'right-3 top-4';
  }
}

const COLOR_GRADES: Array<{ id: ColorGradePreset; label: string; swatch: string }> = [
  { id: 'vibrant', label: 'Vibrante Viral', swatch: 'from-fuchsia-500 to-amber-400' },
  { id: 'cinematic', label: 'Cinematográfico', swatch: 'from-cyan-700 to-amber-700' },
  { id: 'warm-luxury', label: 'Cálido Premium', swatch: 'from-amber-500 to-orange-700' },
  { id: 'clean-studio', label: 'Estudio Limpio', swatch: 'from-sky-400 to-indigo-500' },
  { id: 'high-contrast', label: 'Alto Contraste', swatch: 'from-zinc-200 to-zinc-800' },
  { id: 'original', label: 'Original', swatch: 'from-slate-600 to-slate-800' },
];

const CAPCUT_VISUAL_EFFECTS: Array<{ id: CapcutVisualEffect; label: string; badge: string }> = [
  { id: 'none', label: 'Sin efecto', badge: 'Limpio' },
  { id: 'blur-background', label: 'Fondo Blur', badge: 'CapCut' },
  { id: 'glow-dreamy', label: 'Glow Suave', badge: 'Brillo' },
  { id: 'glitch-rgb', label: 'Glitch RGB', badge: 'Viral' },
  { id: 'retro-vhs', label: 'Retro VHS', badge: 'Film' },
  { id: 'cinema-bars', label: 'Barras Cine', badge: '2.35:1' },
];

const CAPCUT_INTRO_EFFECTS: Array<{ id: CapcutIntroEffect; label: string }> = [
  { id: 'flash-white', label: 'Flash Blanco Viral' },
  { id: 'zoom-punch', label: 'Zoom Punch Inicial' },
  { id: 'fade-in', label: 'Fundido Suave' },
  { id: 'none', label: 'Sin entrada' },
];

const CAPCUT_SUB_ANIMATIONS: Array<{ id: CapcutSubtitleAnimation; label: string }> = [
  { id: 'karaoke', label: 'Karaoke Palabra x Palabra (CapCut)' },
  { id: 'pop', label: 'Pop Rebote Viral' },
  { id: 'slide-up', label: 'Deslizado Suave (Slide-Up)' },
  { id: 'fade', label: 'Fundido Clásico' },
];

const QUICK_HIGHLIGHT_COLORS = ['#FACC15', '#22D3EE', '#34D399', '#FB7185', '#A78BFA', '#FB923C'];

const DIRECTOR_QUICK_CHIPS = [
  'Pon efecto Glitch RGB y subtítulos Karaoke CapCut',
  'Activa fondo desenfocado CapCut y flash blanco',
  'Cambia a Glow suave con subtítulos amarillo neón',
  'Activa barras cinematográficas y audio de estudio',
];

export const VideoMarketingStudio: React.FC = () => {
  const {
    hardware,
    docs,
    settings,
    videoSourcePath,
    videoAnalysis,
    videoAnalysisProgress,
    videoPlan,
    viralClips,
    videoDirectorMessages,
    videoRenderProgress,
    renderedVideoPath,
    renderedSrtPath,
    renderedThumbnailPath,
    setVideoSourcePath,
    setVideoAnalysis,
    setVideoAnalysisProgress,
    setVideoPlan,
    setViralClips,
    addVideoDirectorMessage,
    resetVideoDirectorMessages,
    setVideoRenderProgress,
    setRenderedOutputs,
    showToast,
  } = useStudioStore();

  const [goal, setGoal] = useState<MarketingGoalPreset>('reels-viral');
  const [brief, setBrief] = useState('');
  const [useRagContext, setUseRagContext] = useState(true);
  const [useWebContext, setUseWebContext] = useState(false);
  const [skipWhisper, setSkipWhisper] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [isExtractingClips, setIsExtractingClips] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [directorInput, setDirectorInput] = useState('');
  const [rightTab, setRightTab] = useState<'effects' | 'brand' | 'captions' | 'copy'>('effects');
  const [previewMode, setPreviewMode] = useState<'draft' | 'rendered'>('draft');
  const [currentTime, setCurrentTime] = useState(0);
  const [copiedCopy, setCopiedCopy] = useState(false);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!window.novaAPI) return;
    const unsubA = window.novaAPI.video.onAnalysisProgress((p) => setVideoAnalysisProgress(p));
    const unsubR = window.novaAPI.video.onRenderProgress((p) => setVideoRenderProgress(p));
    return () => {
      unsubA();
      unsubR();
    };
  }, [setVideoAnalysisProgress, setVideoRenderProgress]);

  const handlePickVideo = async () => {
    const picked = await window.novaAPI?.video.pickVideoFile();
    if (!picked) return;
    setVideoSourcePath(picked);
    setActiveClipId(null);
    setPreviewMode('draft');
    showToast('Video cargado. Pulsa "Analizar y Crear Edición IA" para comenzar.', 'info');
  };

  const handleDropVideo = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0] as (File & { path?: string }) | undefined;
    if (file?.path) {
      setVideoSourcePath(file.path);
      setActiveClipId(null);
      setPreviewMode('draft');
      showToast(`Video cargado: ${file.name}`, 'info');
    }
  };

  const handleAnalyzeAndGenerate = async () => {
    if (!videoSourcePath || !window.novaAPI) return;
    setIsAnalyzing(true);
    setRenderedOutputs(null, null, null);
    setViralClips([]);
    setActiveClipId(null);
    setPreviewMode('draft');
    resetVideoDirectorMessages();

    try {
      const analysisRes = await window.novaAPI.video.analyze(videoSourcePath, skipWhisper);
      if (!analysisRes.ok || !analysisRes.analysis) {
        showToast(analysisRes.error || 'No se pudo analizar el video.', 'error');
        return;
      }
      setVideoAnalysis(analysisRes.analysis);
      setIsAnalyzing(false);
      setIsGeneratingPlan(true);

      const planRes = await window.novaAPI.video.generatePlan({
        analysis: analysisRes.analysis,
        goal,
        userBrief: brief,
        useRagContext: useRagContext && docs.length > 0,
        useWebContext,
      });

      setVideoPlan(planRes.plan);
      addVideoDirectorMessage({
        id: `dir-${Date.now()}`,
        role: 'assistant',
        content: `${planRes.plan.aiRationale}\n\nGancho: "${planRes.plan.hookText}" · CTA: "${planRes.plan.ctaText}" · ${planRes.plan.captions.length} subtítulos · ${planRes.plan.dynamicZooms.length} zooms dinámicos.`,
        createdAt: Date.now(),
      });

      if (planRes.warning) {
        showToast(planRes.warning, 'warning');
      } else {
        showToast('¡Plan de edición de marketing creado por tu IA local!', 'success');
      }
    } finally {
      setIsAnalyzing(false);
      setIsGeneratingPlan(false);
    }
  };

  const handleExtractViralClips = async () => {
    if (!videoAnalysis || !window.novaAPI || isExtractingClips) return;
    setIsExtractingClips(true);
    try {
      const res = await window.novaAPI.video.extractViralClips({
        analysis: videoAnalysis,
        goal,
      });
      setViralClips(res.clips);
      showToast(
        `${res.clips.length} momento(s) viral(es) detectado(s). Elige cualquiera para crear un Reel/Short.`,
        'success'
      );
    } finally {
      setIsExtractingClips(false);
    }
  };

  const handleApplyViralClip = (clip: ViralClipSuggestion) => {
    if (!videoPlan) return;
    setActiveClipId(clip.id);
    const clipDur = Math.max(1, Math.round((clip.end - clip.start) * 10) / 10);
    setVideoPlan({
      ...videoPlan,
      title: clip.title,
      hookText: clip.hookText,
      removeSilences: true,
      keepSegments: [{ start: clip.start, end: clip.end, label: clip.title }],
      targetDurationSec: clipDur,
    });
    if (videoRef.current) {
      videoRef.current.currentTime = clip.start;
    }
    showToast(`Clip viral aplicado: ${formatSec(clip.start)} → ${formatSec(clip.end)}`, 'success');
  };

  const handleRestoreFullVideo = () => {
    if (!videoPlan || !videoAnalysis) return;
    setActiveClipId(null);
    setVideoPlan({
      ...videoPlan,
      keepSegments: [{ start: 0, end: videoAnalysis.metadata.duration, label: 'Completo' }],
      targetDurationSec: Math.round(videoAnalysis.metadata.duration * 10) / 10,
    });
    showToast('Se restauró la duración completa del video.', 'info');
  };

  const handleRefinePlan = async (instructionText?: string) => {
    const text = (instructionText ?? directorInput).trim();
    if (!text || !videoPlan || !window.novaAPI || isRefining) return;

    setDirectorInput('');
    addVideoDirectorMessage({
      id: `usr-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
    });
    setIsRefining(true);
    try {
      const res = await window.novaAPI.video.refinePlan({
        currentPlan: videoPlan,
        instruction: text,
      });
      setVideoPlan(res.plan);
      addVideoDirectorMessage({
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        createdAt: Date.now(),
      });
    } finally {
      setIsRefining(false);
    }
  };

  const handleRenderFinalVideo = async () => {
    if (!videoSourcePath || !videoAnalysis || !videoPlan || !window.novaAPI || isRendering) return;

    const defaultOut = `${videoPlan.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}_NovaAI.mp4`;
    const outputPath = await window.novaAPI.video.pickExportPath(defaultOut);
    if (!outputPath) return;

    if (outputPath === videoSourcePath) {
      showToast('Elige un nombre diferente al video original para no sobrescribirlo.', 'warning');
      return;
    }

    // Release file handle in <video> preview on Windows before overwriting the same output file
    if (renderedVideoPath && outputPath === renderedVideoPath) {
      setPreviewMode('draft');
      setRenderedOutputs(null, null, null);
    }

    setIsRendering(true);
    setVideoRenderProgress({ stage: 'preparing', percent: 2 });

    try {
      const res = await window.novaAPI.video.render({
        sourcePath: videoSourcePath,
        metadata: videoAnalysis.metadata,
        plan: videoPlan,
        outputPath,
      });

      if (res.ok && res.outputPath) {
        setRenderedOutputs(res.outputPath, res.srtPath ?? null, res.thumbnailPath ?? null);
        setPreviewMode('rendered');
        showToast(
          `¡Video${res.thumbnailPath ? ' + portada PNG' : ''} renderizado con ${res.encoder || 'FFmpeg'}!`,
          'success'
        );
      } else {
        showToast(res.error || 'Error al renderizar el video.', 'error');
      }
    } finally {
      setIsRendering(false);
    }
  };

  const updatePlan = (patch: Partial<MarketingEditPlan>) => {
    if (!videoPlan) return;
    setVideoPlan({ ...videoPlan, ...patch });
  };

  const handlePickMusic = async () => {
    const picked = await window.novaAPI?.video.pickMusicFile();
    if (!picked || !videoPlan) return;
    const name = picked.split(/[\\/]/).pop() || 'Música local';
    updatePlan({ bgMusicPath: picked, bgMusicName: name });
    showToast(`Música añadida: ${name}`, 'success');
  };

  const handlePickLogoForPlan = async () => {
    const picked = await window.novaAPI?.video.pickImageFile('Seleccionar Logo PNG para este video');
    if (!picked || !videoPlan) return;
    updatePlan({ applyBrandLogo: true, brandLogoPath: picked });
    showToast('Logo aplicado al video.', 'success');
  };

  const handleAddBrollImage = async () => {
    const picked = await window.novaAPI?.video.pickImageFile('Seleccionar imagen de apoyo (B-Roll)');
    if (!picked || !videoPlan) return;
    const name = picked.split(/[\\/]/).pop() || 'Imagen B-Roll';
    const start = Math.round(currentTime * 10) / 10;
    const end = Math.min(totalDuration, Math.round((start + 3.0) * 10) / 10);
    updatePlan({
      brollCues: [
        ...(videoPlan.brollCues ?? []),
        {
          id: `broll-${Date.now()}`,
          imagePath: picked,
          imageName: name,
          start,
          end: Math.max(start + 1.0, end),
          layout: 'pip-top',
        },
      ],
    });
    showToast(`B-Roll añadido (${formatSec(start)} → ${formatSec(Math.max(start + 1.0, end))})`, 'success');
  };

  const activeCaption = useMemo(() => {
    if (!videoPlan) return null;
    return videoPlan.captions.find((c) => currentTime >= c.start && currentTime <= c.end) ?? null;
  }, [videoPlan, currentTime]);

  const activeBroll = useMemo(() => {
    if (!videoPlan || previewMode === 'rendered') return null;
    return (
      (videoPlan.brollCues ?? []).find((b) => currentTime >= b.start && currentTime <= b.end) ??
      null
    );
  }, [videoPlan, currentTime, previewMode]);

  const activeZoomScale = useMemo(() => {
    if (!videoPlan || previewMode === 'rendered') return 1;
    const cue = videoPlan.dynamicZooms.find((z) => currentTime >= z.start && currentTime <= z.end);
    return cue ? cue.intensity : 1;
  }, [videoPlan, currentTime, previewMode]);

  const totalDuration = videoAnalysis?.metadata.duration || 10;
  const showHookOverlay =
    previewMode === 'draft' &&
    Boolean(videoPlan?.hookText) &&
    currentTime <= (videoPlan?.hookDurationSec || 3.5);
  const showCtaOverlay =
    previewMode === 'draft' &&
    Boolean(videoPlan?.ctaText) &&
    totalDuration > 2.5 &&
    currentTime >= Math.max(0.5, totalDuration - (videoPlan?.ctaDurationSec || 4));

  const savedSeconds = useMemo(() => {
    if (!videoAnalysis || !videoPlan || !videoPlan.removeSilences) return 0;
    const kept = videoPlan.keepSegments.reduce((a, s) => a + (s.end - s.start), 0);
    return Math.max(0, Math.round((videoAnalysis.metadata.duration - kept) * 10) / 10);
  }, [videoAnalysis, videoPlan]);

  const previewAspectClass =
    videoPlan?.aspectRatio === '16:9'
      ? 'aspect-video w-full max-w-[540px]'
      : videoPlan?.aspectRatio === '1:1'
        ? 'aspect-square h-[420px] max-w-full'
        : 'aspect-[9/16] h-[510px] max-h-full';

  const mediaSrc =
    previewMode === 'rendered' && renderedVideoPath
      ? `${toNovaMediaUrl(renderedVideoPath)}&t=${Date.now()}`
      : videoSourcePath
        ? toNovaMediaUrl(videoSourcePath)
        : null;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-nova-bg">
      {/* LEFT COLUMN: Import, Goal, Viral Clips Extractor, AI Director Chat */}
      <section className="flex w-[345px] shrink-0 flex-col border-r border-nova-border bg-nova-panel/60">
        <div className="border-b border-nova-border px-4 py-3">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 text-sm font-bold text-white">
              <Wand2 className="h-4 w-4 text-nova-accentHover" />
              Director de Video Marketing IA
            </h1>
            <span className="rounded-full bg-nova-accent/15 px-2 py-0.5 text-[10px] font-semibold text-nova-accentHover">
              v1.2
            </span>
          </div>
          <p className="mt-1 text-[11.5px] text-nova-muted">
            Subtítulos virales, audio de estudio, logo de marca, B-Roll, clips virales y portada PNG.
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Video Drop / Pick Zone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropVideo}
            className="rounded-xl border border-dashed border-nova-border bg-nova-elevated/60 p-3.5 text-center transition hover:border-nova-accent/60"
          >
            {videoSourcePath ? (
              <div className="space-y-2 text-left">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Film className="h-4 w-4 shrink-0 text-nova-cyan" />
                    <span className="truncate text-xs font-semibold text-white">
                      {videoSourcePath.split(/[\\/]/).pop()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handlePickVideo}
                    className="shrink-0 rounded-md bg-nova-hover px-2 py-1 text-[11px] font-medium text-nova-muted hover:text-white"
                  >
                    Cambiar
                  </button>
                </div>
                {videoAnalysis && (
                  <div className="flex flex-wrap gap-1.5 text-[10.5px] text-nova-muted">
                    <span className="rounded bg-nova-bg px-1.5 py-0.5">
                      {formatSec(videoAnalysis.metadata.duration)}
                    </span>
                    <span className="rounded bg-nova-bg px-1.5 py-0.5">
                      {videoAnalysis.metadata.width}x{videoAnalysis.metadata.height}
                    </span>
                    <span className="rounded bg-nova-bg px-1.5 py-0.5">
                      {videoAnalysis.silences.length} silencios
                    </span>
                    <span className="rounded bg-nova-bg px-1.5 py-0.5">
                      {videoAnalysis.transcript.length} bloques voz
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handlePickVideo}
                className="flex w-full flex-col items-center gap-2 py-3 text-nova-muted transition hover:text-white"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-nova-accent/15 text-nova-accentHover">
                  <Upload className="h-5 w-5" />
                </div>
                <div className="text-xs font-semibold text-white">
                  Importar video para marketing
                </div>
                <span className="text-[11px] text-nova-muted">
                  MP4, MOV, WebM o MKV · Arrastra o haz clic
                </span>
              </button>
            )}
          </div>

          {/* Marketing Goal Selector */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-nova-muted">
              Objetivo de Marketing
            </label>
            <div className="space-y-1.5">
              {MARKETING_GOALS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGoal(g.id)}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                    goal === g.id
                      ? 'border-nova-accent bg-nova-accent/15 text-white'
                      : 'border-nova-border bg-nova-elevated/40 text-nova-muted hover:border-nova-muted/40 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{g.label}</span>
                    <span className="rounded bg-nova-bg/80 px-1.5 py-0.5 font-mono text-[10px] text-nova-cyan">
                      {g.defaultAspect}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10.5px] leading-snug opacity-80">{g.tagline}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Creative Brief & Options */}
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-nova-muted">
              Instrucción o URL de tu web (opcional)
            </label>
            <textarea
              rows={2}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="Ej: Anuncio de mi servicio (o pega https://tuweb.com si activas Modo Web)..."
              className="w-full resize-none rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white placeholder:text-nova-muted/60 focus:border-nova-accent focus:outline-none"
            />
            <div className="flex flex-col gap-1.5 text-[11px] text-nova-muted">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={useRagContext}
                  onChange={(e) => setUseRagContext(e.target.checked)}
                  className="rounded border-nova-border bg-nova-bg accent-nova-accent"
                />
                <span>Usar mis Documentos Offline ({docs.length} indexados)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={useWebContext}
                  onChange={(e) => setUseWebContext(e.target.checked)}
                  className="rounded border-nova-border bg-nova-bg accent-emerald-500"
                />
                <span className="inline-flex items-center gap-1">
                  <Globe className="h-3 w-3 text-emerald-400" />
                  Leer URL / Buscar en Web (Online opcional)
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={!skipWhisper}
                  onChange={(e) => setSkipWhisper(!e.target.checked)}
                  className="rounded border-nova-border bg-nova-bg accent-nova-accent"
                />
                <span>Transcribir audio con Whisper local (subtítulos)</span>
              </label>
            </div>
          </div>

          {/* Primary Action Button */}
          <button
            type="button"
            disabled={!videoSourcePath || isAnalyzing || isGeneratingPlan}
            onClick={() => void handleAnalyzeAndGenerate()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-nova-accent to-nova-cyan px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-nova-accent/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isAnalyzing || isGeneratingPlan ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {isAnalyzing
                    ? videoAnalysisProgress?.message || 'Analizando video...'
                    : 'IA diseñando edición de marketing...'}
                </span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Analizar y Crear Edición IA</span>
              </>
            )}
          </button>

          {(isAnalyzing || isGeneratingPlan) && videoAnalysisProgress && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-nova-elevated">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-nova-accent to-nova-cyan transition-all"
                  style={{ width: `${isGeneratingPlan ? 96 : videoAnalysisProgress.percent}%` }}
                />
              </div>
              <p className="text-[10.5px] text-nova-muted">{videoAnalysisProgress.message}</p>
            </div>
          )}

          {/* Viral Clips Extractor Section */}
          {videoAnalysis && videoPlan && (
            <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <Flame className="h-3.5 w-3.5" />
                  Extractor de Clips Virales
                </span>
                {activeClipId && (
                  <button
                    type="button"
                    onClick={handleRestoreFullVideo}
                    className="inline-flex items-center gap-1 text-[10px] text-nova-cyan hover:underline"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> Completo
                  </button>
                )}
              </div>

              {viralClips.length === 0 ? (
                <button
                  type="button"
                  disabled={isExtractingClips}
                  onClick={() => void handleExtractViralClips()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                >
                  {isExtractingClips ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Flame className="h-3.5 w-3.5" />
                  )}
                  <span>Sacar 3 mejores momentos (Reels/Shorts)</span>
                </button>
              ) : (
                <div className="space-y-1.5">
                  {viralClips.map((clip) => {
                    const selected = activeClipId === clip.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => handleApplyViralClip(clip)}
                        className={`w-full rounded-lg border p-2 text-left transition ${
                          selected
                            ? 'border-amber-400 bg-amber-500/20 text-white'
                            : 'border-nova-border bg-nova-bg/80 text-nova-text hover:border-amber-400/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="truncate font-bold">{clip.title}</span>
                          <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                            {clip.score}/100
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-nova-muted">
                          <span className="font-mono text-nova-cyan">
                            {formatSec(clip.start)} → {formatSec(clip.end)}
                          </span>
                          <span>{Math.round(clip.end - clip.start)}s</span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[10.5px] text-nova-muted">
                          {clip.reason}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Conversational AI Director Refinement */}
          {videoPlan && (
            <div className="space-y-2 border-t border-nova-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-nova-cyan">
                  Chat con el Director IA
                </span>
                <span className="text-[10px] text-nova-muted">{videoPlan.generatedBy}</span>
              </div>

              <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-nova-border bg-nova-bg/80 p-2.5">
                {videoDirectorMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg px-2.5 py-1.5 text-[11.5px] leading-relaxed ${
                      m.role === 'user'
                        ? 'ml-5 bg-nova-accent/25 text-white'
                        : 'mr-3 bg-nova-elevated text-nova-text/90'
                    }`}
                  >
                    {m.content}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1">
                {DIRECTOR_QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isRefining}
                    onClick={() => void handleRefinePlan(chip)}
                    className="rounded-full border border-nova-border bg-nova-elevated/70 px-2 py-0.5 text-[10px] text-nova-muted transition hover:border-nova-accent/60 hover:text-white"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRefinePlan();
                }}
                className="flex gap-1.5"
              >
                <input
                  value={directorInput}
                  onChange={(e) => setDirectorInput(e.target.value)}
                  placeholder="Pide un cambio: 'cambia el CTA a...'"
                  className="min-w-0 flex-1 rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white placeholder:text-nova-muted/60 focus:border-nova-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!directorInput.trim() || isRefining}
                  className="flex items-center justify-center rounded-lg bg-nova-accent px-2.5 py-1.5 text-white transition hover:bg-nova-accentHover disabled:opacity-40"
                >
                  {isRefining ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      </section>

      {/* CENTER COLUMN: Live Marketing Preview Player + Render Bar */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-nova-border bg-nova-panel/40 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="max-w-[240px] truncate text-xs font-semibold text-white">
              {videoPlan ? videoPlan.title : 'Vista Previa de Marketing'}
            </span>
            {videoPlan && (
              <span className="rounded-md bg-nova-elevated px-2 py-0.5 font-mono text-[10.5px] text-nova-cyan">
                {videoPlan.aspectRatio}
              </span>
            )}
            {videoPlan?.studioAudioEnhance && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                <Mic className="h-2.5 w-2.5" /> Audio Estudio
              </span>
            )}
            {savedSeconds > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                <Scissors className="h-3 w-3" />-{savedSeconds}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {renderedVideoPath && (
              <div className="flex rounded-lg border border-nova-border bg-nova-bg p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode('draft')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    previewMode === 'draft'
                      ? 'bg-nova-elevated text-white'
                      : 'text-nova-muted hover:text-white'
                  }`}
                >
                  Vista Previa
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('rendered')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    previewMode === 'rendered'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-nova-muted hover:text-white'
                  }`}
                >
                  MP4 Final
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={!videoPlan || isRendering}
              onClick={() => void handleRenderFinalVideo()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-md shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isRendering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>
                {isRendering
                  ? `Renderizando ${videoRenderProgress?.percent ?? 0}%`
                  : hardware?.nvencAvailable
                    ? 'Renderizar MP4 (NVENC)'
                    : 'Renderizar MP4'}
              </span>
            </button>
          </div>
        </div>

        {/* Center Stage: Framed Video + Live Overlays (B-Roll, Brand Logo, Hook, Subtitles, CTA) */}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-5">
          {mediaSrc ? (
            <div
              className={`relative flex items-center justify-center overflow-hidden rounded-2xl border border-nova-border bg-black shadow-2xl ${previewAspectClass}`}
            >
              <video
                ref={videoRef}
                key={mediaSrc}
                src={mediaSrc}
                controls
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                className={`h-full w-full transition-transform duration-300 ${
                  previewMode === 'draft' && videoPlan?.visualEffect === 'blur-background'
                    ? 'object-contain'
                    : 'object-cover'
                }`}
                style={{
                  filter:
                    previewMode === 'draft' && videoPlan
                      ? cssFilterForGrade(videoPlan.colorGrade, videoPlan.visualEffect)
                      : 'none',
                  transform: `scale(${activeZoomScale})`,
                }}
              />

              {/* Live CapCut Cinema Bars Preview */}
              {previewMode === 'draft' && videoPlan?.visualEffect === 'cinema-bars' && (
                <>
                  <div className="pointer-events-none absolute left-0 right-0 top-0 h-[8.5%] bg-black" />
                  <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[8.5%] bg-black" />
                </>
              )}

              {/* Live B-Roll Product Image Overlay Preview */}
              {activeBroll && (
                <div
                  className={
                    activeBroll.layout === 'fullscreen'
                      ? 'pointer-events-none absolute inset-0 overflow-hidden bg-black'
                      : 'pointer-events-none absolute left-1/2 top-[19%] w-[58%] -translate-x-1/2 overflow-hidden rounded-xl border-2 border-white/30 bg-black/80 shadow-2xl'
                  }
                >
                  <img
                    src={toNovaMediaUrl(activeBroll.imagePath)}
                    alt={activeBroll.imageName}
                    className={
                      activeBroll.layout === 'fullscreen'
                        ? 'h-full w-full object-cover'
                        : 'max-h-36 w-full object-contain'
                    }
                  />
                </div>
              )}

              {/* Live Brand Logo Watermark Overlay Preview */}
              {previewMode === 'draft' &&
                videoPlan?.applyBrandLogo &&
                videoPlan.brandLogoPath && (
                  <img
                    src={toNovaMediaUrl(videoPlan.brandLogoPath)}
                    alt="Logo"
                    className={`pointer-events-none absolute object-contain ${cornerPositionClass(videoPlan.brandLogoCorner)}`}
                    style={{
                      width: `${videoPlan.brandLogoScale}%`,
                      opacity: videoPlan.brandLogoOpacity,
                    }}
                  />
                )}

              {/* Live Retention Progress Bar */}
              {previewMode === 'draft' && videoPlan?.progressBar && (
                <div className="pointer-events-none absolute left-0 right-0 top-0 h-1.5 bg-white/15">
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${Math.min(100, (currentTime / Math.max(0.5, totalDuration)) * 100)}%`,
                      backgroundColor: videoPlan.progressBarColor,
                    }}
                  />
                </div>
              )}

              {/* Live Hook Top Banner */}
              {showHookOverlay && videoPlan && (
                <div className="pointer-events-none absolute left-4 right-4 top-[11%] flex justify-center">
                  <div
                    className="rounded-xl border-2 px-3.5 py-2 text-center text-xs font-black uppercase tracking-wide text-white shadow-xl backdrop-blur-sm"
                    style={{
                      backgroundColor: 'rgba(11, 13, 23, 0.85)',
                      borderColor: videoPlan.progressBarColor,
                    }}
                  >
                    {videoPlan.hookText}
                  </div>
                </div>
              )}

              {/* Live Highlighted / Karaoke CapCut Subtitles */}
              {previewMode === 'draft' && videoPlan && activeCaption && (
                <div
                  className="pointer-events-none absolute left-4 right-4 flex justify-center"
                  style={{ top: `${Math.min(82, Math.max(25, videoPlan.subtitlePositionY - 6))}%` }}
                >
                  <div
                    className={`max-w-[92%] rounded-lg px-3 py-1.5 text-center font-black leading-tight tracking-tight ${
                      videoPlan.subtitleStyle === 'bold-box' ? 'bg-black/80' : ''
                    }`}
                    style={{
                      fontSize: `${Math.max(14, Math.round(videoPlan.subtitleFontSize * 0.34))}px`,
                      color: videoPlan.subtitlePrimaryColor,
                      textShadow: '0 2px 6px rgba(0,0,0,0.95), 0 0 2px #000',
                      textTransform:
                        videoPlan.subtitleStyle === 'hormozi' ||
                        videoPlan.subtitleStyle === 'neon-cyan' ||
                        videoPlan.subtitleStyle === 'bold-box'
                          ? 'uppercase'
                          : 'none',
                    }}
                  >
                    {(() => {
                      const words = activeCaption.text.split(/\s+/).filter(Boolean);
                      const isKaraoke = (videoPlan.subtitleAnimation || 'karaoke') === 'karaoke';
                      const progress = Math.max(
                        0,
                        Math.min(
                          0.999,
                          (currentTime - activeCaption.start) /
                            Math.max(0.2, activeCaption.end - activeCaption.start)
                        )
                      );
                      const karaokeIdx = Math.floor(progress * words.length);

                      return words.map((w, idx) => {
                        const clean = w.toLowerCase().replace(/[^a-z0-9áéíóúñ]/g, '');
                        const isHit = isKaraoke
                          ? idx === karaokeIdx
                          : activeCaption.highlightWords.some(
                              (hw) => hw.toLowerCase().replace(/[^a-z0-9áéíóúñ]/g, '') === clean
                            );
                        return (
                          <span
                            key={idx}
                            className={isHit ? 'inline-block scale-105 transition-transform' : ''}
                            style={isHit ? { color: videoPlan.subtitleHighlightColor } : undefined}
                          >
                            {w}{' '}
                          </span>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}

              {/* Live Closing CTA Banner */}
              {showCtaOverlay && videoPlan && (
                <div className="pointer-events-none absolute bottom-14 left-5 right-5 flex justify-center">
                  <div
                    className="rounded-xl px-4 py-2 text-center text-xs font-black uppercase text-slate-950 shadow-2xl"
                    style={{ backgroundColor: videoPlan.subtitleHighlightColor }}
                  >
                    {videoPlan.ctaText}
                  </div>
                </div>
              )}

              {activeZoomScale > 1.01 && (
                <div className="pointer-events-none absolute right-2.5 top-3 rounded-full bg-nova-accent/85 px-2 py-0.5 text-[10px] font-bold text-white">
                  Zoom {activeZoomScale.toFixed(2)}x
                </div>
              )}
            </div>
          ) : (
            <div className="flex max-w-md flex-col items-center text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-nova-accent/25 to-nova-cyan/20 text-nova-accentHover ring-1 ring-nova-accent/30">
                <Play className="h-7 w-7" />
              </div>
              <h2 className="text-base font-bold text-white">
                Director de Video Marketing IA v1.2 (Efectos CapCut)
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-nova-muted">
                Importa tu grabación y obtén jump-cuts automáticos, audio limpio de estudio,
                subtítulos virales, zooms dinámicos, tu logo de marca, imágenes B-Roll y portada PNG
                acelerado por tu GPU NVIDIA.
              </p>
              <button
                type="button"
                onClick={handlePickVideo}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-nova-accent px-4 py-2.5 text-xs font-bold text-white transition hover:bg-nova-accentHover"
              >
                <Upload className="h-4 w-4" />
                Seleccionar Video Local
              </button>
            </div>
          )}
        </div>

        {/* Bottom Render Progress / Output + Auto-Thumbnail Banner */}
        {(isRendering || renderedVideoPath || videoRenderProgress?.stage === 'error') && (
          <div className="border-t border-nova-border bg-nova-panel px-4 py-2.5">
            {isRendering && videoRenderProgress ? (
              <div className="flex items-center gap-3">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-white">
                      {videoRenderProgress.stage === 'thumbnail'
                        ? 'Generando portada Thumbnail PNG automática...'
                        : `Renderizando video marketing (${videoRenderProgress.encoder || 'FFmpeg'})...`}
                    </span>
                    <span className="font-mono text-emerald-300">
                      {videoRenderProgress.percent}%
                      {videoRenderProgress.fps ? ` · ${videoRenderProgress.fps} fps` : ''}
                      {videoRenderProgress.speed ? ` · ${videoRenderProgress.speed}` : ''}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-nova-elevated">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all"
                      style={{ width: `${videoRenderProgress.percent}%` }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void window.novaAPI?.video.cancelRender()}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
                >
                  Cancelar
                </button>
              </div>
            ) : renderedVideoPath ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {renderedThumbnailPath && (
                    <img
                      src={`${toNovaMediaUrl(renderedThumbnailPath)}&t=${Date.now()}`}
                      alt="Portada generada"
                      className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-emerald-500/40 object-cover"
                      title="Portada PNG generada automáticamente — clic para abrir en carpeta"
                      onClick={() =>
                        void window.novaAPI?.app.openPathInExplorer(renderedThumbnailPath)
                      }
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-300">
                      ¡Video listo! ({videoRenderProgress?.encoder || 'MP4'})
                      {renderedThumbnailPath ? ' + Portada PNG' : ''}
                    </p>
                    <p className="truncate font-mono text-[10.5px] text-nova-muted">
                      {renderedVideoPath}
                      {renderedSrtPath ? ' (+ .srt)' : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void window.novaAPI?.app.openPathInExplorer(renderedVideoPath)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-nova-border bg-nova-elevated px-3 py-1.5 text-xs font-medium text-white hover:bg-nova-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-nova-cyan" />
                  Abrir carpeta
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 flex-1 truncate text-xs text-rose-300" title={videoRenderProgress?.error}>
                  Error al renderizar: {videoRenderProgress?.error}
                </p>
                {videoRenderProgress?.error && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(videoRenderProgress.error || '');
                      showToast('Detalle del error copiado al portapapeles.', 'info');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    <Copy className="h-3 w-3" /> Copiar error
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* RIGHT COLUMN: 4-Tab Precision Inspector */}
      <aside className="flex w-[330px] shrink-0 flex-col border-l border-nova-border bg-nova-panel/60">
        <div className="grid grid-cols-4 gap-0.5 border-b border-nova-border p-1.5">
          {[
            { id: 'effects', label: 'Efectos', icon: Palette },
            { id: 'brand', label: 'Marca', icon: ImageIcon },
            { id: 'captions', label: 'Textos', icon: Type },
            { id: 'copy', label: 'Audio', icon: Music },
          ].map((t) => {
            const Icon = t.icon;
            const active = rightTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setRightTab(t.id as 'effects' | 'brand' | 'captions' | 'copy')}
                className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[10.5px] font-semibold transition ${
                  active
                    ? 'bg-nova-elevated text-white shadow-sm'
                    : 'text-nova-muted hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {!videoPlan ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nova-muted">
            <Zap className="mb-2 h-6 w-6 text-nova-muted/50" />
            Analiza un video en el panel izquierdo para editar efectos, logo, B-Roll, subtítulos y
            música.
          </div>
        ) : rightTab === 'effects' ? (
          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            {/* Aspect Ratio */}
            <div className="space-y-1.5">
              <label className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                Formato de salida
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['9:16', '1:1', '16:9'] as AspectRatioPreset[]).map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => updatePlan({ aspectRatio: ar })}
                    className={`rounded-lg border py-1.5 font-mono text-xs font-semibold transition ${
                      videoPlan.aspectRatio === ar
                        ? 'border-nova-accent bg-nova-accent/20 text-white'
                        : 'border-nova-border bg-nova-bg text-nova-muted hover:text-white'
                    }`}
                  >
                    {ar}
                  </button>
                ))}
              </div>
            </div>

            {/* Hook & CTA */}
            <div className="space-y-2">
              <div>
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                  Gancho Inicial (Hook · {videoPlan.hookDurationSec}s)
                </label>
                <input
                  value={videoPlan.hookText}
                  onChange={(e) => updatePlan({ hookText: e.target.value })}
                  placeholder="Banner superior primeros segundos"
                  className="mt-1 w-full rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                  Llamada a la Acción Final (CTA)
                </label>
                <input
                  value={videoPlan.ctaText}
                  onChange={(e) => updatePlan({ ctaText: e.target.value })}
                  placeholder="Ej: AGENDA TU CITA HOY"
                  className="mt-1 w-full rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Subtitle Style */}
            <div className="space-y-2">
              <label className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                Estilo de Subtítulos
              </label>
              <select
                value={videoPlan.subtitleStyle}
                onChange={(e) => {
                  const st = e.target.value as SubtitleStylePreset;
                  const def = SUBTITLE_STYLE_DEFAULTS[st];
                  updatePlan({
                    subtitleStyle: st,
                    subtitlePrimaryColor: def.primaryColor,
                    subtitleHighlightColor: def.highlightColor,
                    subtitleFontSize: def.fontSize,
                    subtitlePositionY: def.positionY,
                    progressBarColor: def.highlightColor,
                  });
                }}
                className="w-full rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
              >
                {(Object.keys(SUBTITLE_STYLE_DEFAULTS) as SubtitleStylePreset[]).map((k) => (
                  <option key={k} value={k}>
                    {SUBTITLE_STYLE_DEFAULTS[k].label}
                  </option>
                ))}
              </select>

              <select
                value={videoPlan.subtitleAnimation || 'karaoke'}
                onChange={(e) =>
                  updatePlan({ subtitleAnimation: e.target.value as CapcutSubtitleAnimation })
                }
                className="w-full rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
              >
                {CAPCUT_SUB_ANIMATIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-nova-muted">Color destacado</span>
                <div className="flex items-center gap-1">
                  {QUICK_HIGHLIGHT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        updatePlan({ subtitleHighlightColor: hex, progressBarColor: hex })
                      }
                      className={`h-5 w-5 rounded-full border ${
                        videoPlan.subtitleHighlightColor === hex
                          ? 'scale-110 border-white'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-nova-muted">
                  <span>Tamaño subtítulo</span>
                  <span className="font-mono text-white">{videoPlan.subtitleFontSize}px</span>
                </div>
                <input
                  type="range"
                  min={34}
                  max={84}
                  value={videoPlan.subtitleFontSize}
                  onChange={(e) => updatePlan({ subtitleFontSize: Number(e.target.value) })}
                  className="mt-1 w-full accent-nova-accent"
                />
              </div>
            </div>

            {/* CapCut Signature Visual Effects & Transitions */}
            <div className="space-y-2 rounded-xl border border-nova-accent/35 bg-nova-accent/5 p-2.5">
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-nova-accentHover">
                Efectos Estilo CapCut
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {CAPCUT_VISUAL_EFFECTS.map((fx) => (
                  <button
                    key={fx.id}
                    type="button"
                    onClick={() => updatePlan({ visualEffect: fx.id })}
                    className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                      (videoPlan.visualEffect || 'none') === fx.id
                        ? 'border-nova-accent bg-nova-accent/25 text-white'
                        : 'border-nova-border bg-nova-bg text-nova-muted hover:text-white'
                    }`}
                  >
                    <span className="truncate font-medium">{fx.label}</span>
                    <span className="ml-1 shrink-0 rounded bg-nova-panel px-1 py-0.5 text-[9px] text-nova-cyan">
                      {fx.badge}
                    </span>
                  </button>
                ))}
              </div>

              <div>
                <label className="text-[10.5px] text-nova-muted">Transición de Entrada (Intro)</label>
                <select
                  value={videoPlan.introEffect || 'flash-white'}
                  onChange={(e) =>
                    updatePlan({ introEffect: e.target.value as CapcutIntroEffect })
                  }
                  className="mt-1 w-full rounded-lg border border-nova-border bg-nova-bg px-2 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
                >
                  {CAPCUT_INTRO_EFFECTS.map((intro) => (
                    <option key={intro.id} value={intro.id}>
                      {intro.label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between pt-0.5">
                <span>Destellos de impacto en zooms</span>
                <input
                  type="checkbox"
                  checked={Boolean(videoPlan.impactFlashes)}
                  onChange={(e) => updatePlan({ impactFlashes: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Fundido elegante al final (Outro)</span>
                <input
                  type="checkbox"
                  checked={Boolean(videoPlan.outroFade)}
                  onChange={(e) => updatePlan({ outroFade: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
            </div>

            {/* Color Grade */}
            <div className="space-y-1.5">
              <label className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                Etalonaje y Color
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {COLOR_GRADES.map((cg) => (
                  <button
                    key={cg.id}
                    type="button"
                    onClick={() => updatePlan({ colorGrade: cg.id })}
                    className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                      videoPlan.colorGrade === cg.id
                        ? 'border-nova-accent bg-nova-accent/15 text-white'
                        : 'border-nova-border bg-nova-bg text-nova-muted hover:text-white'
                    }`}
                  >
                    <span className={`h-3.5 w-3.5 shrink-0 rounded-full bg-gradient-to-br ${cg.swatch}`} />
                    <span className="truncate">{cg.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Pro Enhancement Toggles */}
            <div className="space-y-2 rounded-xl border border-nova-border bg-nova-bg/60 p-2.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                Efectos y Calidad Pro
              </span>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Audio de Estudio (ruido + volumen)</span>
                <input
                  type="checkbox"
                  checked={videoPlan.studioAudioEnhance}
                  onChange={(e) => updatePlan({ studioAudioEnhance: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Quitar silencios (Jump-cuts)</span>
                <input
                  type="checkbox"
                  checked={videoPlan.removeSilences}
                  onChange={(e) => updatePlan({ removeSilences: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Barra de progreso superior</span>
                <input
                  type="checkbox"
                  checked={videoPlan.progressBar}
                  onChange={(e) => updatePlan({ progressBar: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Exportar Portada PNG automática</span>
                <input
                  type="checkbox"
                  checked={videoPlan.generateThumbnail}
                  onChange={(e) => updatePlan({ generateThumbnail: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Nitidez profesional (Sharpen)</span>
                <input
                  type="checkbox"
                  checked={videoPlan.sharpen}
                  onChange={(e) => updatePlan({ sharpen: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span>Viñeta cinematográfica</span>
                <input
                  type="checkbox"
                  checked={videoPlan.vignette}
                  onChange={(e) => updatePlan({ vignette: e.target.checked })}
                  className="accent-nova-accent"
                />
              </label>
            </div>

            {/* Dynamic Zooms */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
                  Zooms Dinámicos ({videoPlan.dynamicZooms.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updatePlan({
                      dynamicZooms: [
                        ...videoPlan.dynamicZooms,
                        {
                          id: `z-${Date.now()}`,
                          start: Math.round(currentTime * 10) / 10,
                          end: Math.min(totalDuration, Math.round((currentTime + 2) * 10) / 10),
                          intensity: 1.14,
                          reason: 'Zoom manual',
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded bg-nova-elevated px-2 py-0.5 text-[10.5px] text-nova-cyan hover:bg-nova-hover"
                >
                  <Plus className="h-3 w-3" /> Añadir aquí
                </button>
              </div>
              <div className="max-h-24 space-y-1 overflow-y-auto">
                {videoPlan.dynamicZooms.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between rounded-lg border border-nova-border/70 bg-nova-bg px-2 py-1 text-[11px]"
                  >
                    <span className="font-mono text-nova-muted">
                      {formatSec(z.start)}–{formatSec(z.end)} ({z.intensity.toFixed(2)}x)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updatePlan({
                          dynamicZooms: videoPlan.dynamicZooms.filter((item) => item.id !== z.id),
                        })
                      }
                      className="text-nova-muted hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : rightTab === 'brand' ? (
          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            {/* Brand Logo Controls */}
            <div className="space-y-2.5 rounded-xl border border-nova-border bg-nova-bg/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-nova-accentHover">
                  Logo de Marca (PNG)
                </span>
                <input
                  type="checkbox"
                  checked={videoPlan.applyBrandLogo}
                  onChange={(e) => updatePlan({ applyBrandLogo: e.target.checked })}
                  className="accent-nova-accent"
                />
              </div>

              <div className="flex items-center gap-2.5">
                {videoPlan.brandLogoPath ? (
                  <img
                    src={toNovaMediaUrl(videoPlan.brandLogoPath)}
                    alt="Logo"
                    className="h-10 w-10 rounded-lg border border-nova-border bg-slate-900 object-contain p-1"
                  />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-nova-border text-nova-muted">
                    <ImageIcon className="h-4 w-4" />
                  </div>
                )}
                <div className="flex flex-1 flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePickLogoForPlan()}
                    className="rounded-lg bg-nova-elevated px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-nova-hover"
                  >
                    Elegir PNG
                  </button>
                  {settings.brandKit.logoPath &&
                    settings.brandKit.logoPath !== videoPlan.brandLogoPath && (
                      <button
                        type="button"
                        onClick={() =>
                          updatePlan({
                            applyBrandLogo: true,
                            brandLogoPath: settings.brandKit.logoPath,
                            brandLogoCorner: settings.brandKit.logoCorner,
                            brandLogoScale: settings.brandKit.logoScale,
                            brandLogoOpacity: settings.brandKit.logoOpacity,
                          })
                        }
                        className="rounded-lg bg-nova-accent/20 px-2 py-1.5 text-[10.5px] font-semibold text-nova-accentHover"
                      >
                        Usar Kit Guardado
                      </button>
                    )}
                </div>
              </div>

              <div>
                <label className="text-[10.5px] text-nova-muted">Esquina</label>
                <select
                  value={videoPlan.brandLogoCorner}
                  onChange={(e) => updatePlan({ brandLogoCorner: e.target.value as LogoCorner })}
                  className="mt-1 w-full rounded-lg border border-nova-border bg-nova-panel px-2 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
                >
                  <option value="top-right">Superior Derecha</option>
                  <option value="top-left">Superior Izquierda</option>
                  <option value="bottom-right">Inferior Derecha</option>
                  <option value="bottom-left">Inferior Izquierda</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[10.5px] text-nova-muted">
                  <span>Tamaño</span>
                  <span className="font-mono text-white">{videoPlan.brandLogoScale}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={28}
                  value={videoPlan.brandLogoScale}
                  onChange={(e) => updatePlan({ brandLogoScale: Number(e.target.value) })}
                  className="mt-1 w-full accent-nova-accent"
                />
              </div>

              <div>
                <div className="flex justify-between text-[10.5px] text-nova-muted">
                  <span>Opacidad</span>
                  <span className="font-mono text-white">
                    {Math.round(videoPlan.brandLogoOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={100}
                  value={Math.round(videoPlan.brandLogoOpacity * 100)}
                  onChange={(e) => updatePlan({ brandLogoOpacity: Number(e.target.value) / 100 })}
                  className="mt-1 w-full accent-nova-accent"
                />
              </div>
            </div>

            {/* B-Roll Product Images */}
            <div className="space-y-2.5 rounded-xl border border-nova-border bg-nova-bg/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-nova-cyan">
                  Imágenes B-Roll ({videoPlan.brollCues?.length ?? 0})
                </span>
                <button
                  type="button"
                  onClick={() => void handleAddBrollImage()}
                  className="inline-flex items-center gap-1 rounded-lg bg-nova-cyan/20 px-2 py-1 text-[10.5px] font-semibold text-nova-cyan hover:bg-nova-cyan/30"
                >
                  <ImagePlus className="h-3 w-3" /> Añadir en {formatSec(currentTime)}
                </button>
              </div>
              <p className="text-[10.5px] text-nova-muted">
                Inserta fotos de tu producto, capturas o resultados sobre el video manteniendo los
                subtítulos visibles encima.
              </p>

              {(videoPlan.brollCues ?? []).length === 0 ? (
                <p className="py-2 text-center text-[11px] text-nova-muted/70">
                  Pausa el video en el segundo deseado y pulsa "Añadir".
                </p>
              ) : (
                <div className="space-y-2">
                  {(videoPlan.brollCues ?? []).map((b) => (
                    <div
                      key={b.id}
                      className="space-y-2 rounded-lg border border-nova-border bg-nova-panel p-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <img
                            src={toNovaMediaUrl(b.imagePath)}
                            alt={b.imageName}
                            className="h-8 w-8 shrink-0 rounded object-cover"
                          />
                          <span className="truncate text-[11px] font-semibold text-white">
                            {b.imageName}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updatePlan({
                              brollCues: videoPlan.brollCues.filter((x) => x.id !== b.id),
                            })
                          }
                          className="text-nova-muted hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                        <label className="flex items-center gap-1 text-nova-muted">
                          Inicio(s)
                          <input
                            type="number"
                            step={0.5}
                            min={0}
                            value={b.start}
                            onChange={(e) =>
                              updatePlan({
                                brollCues: videoPlan.brollCues.map((x) =>
                                  x.id === b.id ? { ...x, start: Number(e.target.value) } : x
                                ),
                              })
                            }
                            className="w-14 rounded border border-nova-border bg-nova-bg px-1 py-0.5 font-mono text-white"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-nova-muted">
                          Fin(s)
                          <input
                            type="number"
                            step={0.5}
                            min={0.5}
                            value={b.end}
                            onChange={(e) =>
                              updatePlan({
                                brollCues: videoPlan.brollCues.map((x) =>
                                  x.id === b.id ? { ...x, end: Number(e.target.value) } : x
                                ),
                              })
                            }
                            className="w-14 rounded border border-nova-border bg-nova-bg px-1 py-0.5 font-mono text-white"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            { id: 'pip-top', label: 'Tarjeta Superior' },
                            { id: 'fullscreen', label: 'Pantalla + Ken Burns' },
                          ] as const
                        ).map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() =>
                              updatePlan({
                                brollCues: videoPlan.brollCues.map((x) =>
                                  x.id === b.id ? { ...x, layout: mode.id } : x
                                ),
                              })
                            }
                            className={`rounded py-1 text-[10px] font-semibold transition ${
                              b.layout === mode.id
                                ? 'bg-nova-accent/25 text-white ring-1 ring-nova-accent'
                                : 'bg-nova-bg text-nova-muted hover:text-white'
                            }`}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : rightTab === 'captions' ? (
          <div className="flex flex-1 flex-col overflow-hidden p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-nova-muted">
                {videoPlan.captions.length} bloques de subtítulos
              </span>
              <button
                type="button"
                onClick={() =>
                  updatePlan({
                    captions: [
                      ...videoPlan.captions,
                      {
                        id: `cap-${Date.now()}`,
                        start: Math.round(currentTime * 10) / 10,
                        end: Math.round((currentTime + 2.5) * 10) / 10,
                        text: 'Nuevo subtítulo de impacto',
                        highlightWords: ['impacto'],
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 rounded-md bg-nova-accent/20 px-2 py-1 text-[11px] font-semibold text-nova-accentHover hover:bg-nova-accent/30"
              >
                <Plus className="h-3 w-3" /> Añadir
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {videoPlan.captions.map((cap) => (
                <div
                  key={cap.id}
                  className="space-y-1.5 rounded-xl border border-nova-border bg-nova-bg/80 p-2.5"
                >
                  <div className="flex items-center justify-between text-[10.5px] text-nova-muted">
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.currentTime = cap.start;
                      }}
                      className="font-mono text-nova-cyan hover:underline"
                    >
                      {formatSec(cap.start)} → {formatSec(cap.end)}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updatePlan({
                          captions: videoPlan.captions.filter((c) => c.id !== cap.id),
                        })
                      }
                      className="text-nova-muted hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={cap.text}
                    onChange={(e) =>
                      updatePlan({
                        captions: videoPlan.captions.map((c) =>
                          c.id === cap.id ? { ...c, text: e.target.value } : c
                        ),
                      })
                    }
                    className="w-full resize-none rounded-lg border border-nova-border/70 bg-nova-panel px-2 py-1 text-xs text-white focus:border-nova-accent focus:outline-none"
                  />
                  <input
                    value={cap.highlightWords.join(', ')}
                    onChange={(e) =>
                      updatePlan({
                        captions: videoPlan.captions.map((c) =>
                          c.id === cap.id
                            ? {
                                ...c,
                                highlightWords: e.target.value
                                  .split(',')
                                  .map((w) => w.trim())
                                  .filter(Boolean),
                              }
                            : c
                        ),
                      })
                    }
                    placeholder="Palabras resaltadas (separadas por coma)"
                    className="w-full rounded-md border border-nova-border/60 bg-nova-panel px-2 py-1 text-[10.5px] text-amber-300 placeholder:text-nova-muted/60 focus:border-nova-accent focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            {/* Background Music + Auto-Ducking */}
            <div className="space-y-2 rounded-xl border border-nova-border bg-nova-bg/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-nova-muted">
                  Música de Fondo Local
                </span>
                {videoPlan.bgMusicPath && (
                  <button
                    type="button"
                    onClick={() => updatePlan({ bgMusicPath: null, bgMusicName: null })}
                    className="text-[10.5px] text-rose-400 hover:underline"
                  >
                    Quitar
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handlePickMusic()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-nova-border bg-nova-elevated/60 py-2 text-xs font-medium text-white hover:border-nova-accent"
              >
                <Music className="h-3.5 w-3.5 text-nova-cyan" />
                <span className="truncate px-2">
                  {videoPlan.bgMusicName || 'Elegir pista MP3 / WAV local'}
                </span>
              </button>

              {videoPlan.bgMusicPath && (
                <>
                  <div>
                    <div className="flex justify-between text-[11px] text-nova-muted">
                      <span>Volumen música</span>
                      <span className="font-mono text-white">
                        {Math.round(videoPlan.bgMusicVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={45}
                      value={Math.round(videoPlan.bgMusicVolume * 100)}
                      onChange={(e) => updatePlan({ bgMusicVolume: Number(e.target.value) / 100 })}
                      className="mt-1 w-full accent-nova-accent"
                    />
                  </div>
                  <label className="flex cursor-pointer items-center justify-between pt-1">
                    <span className="text-[11px]">Auto-ducking (baja música al hablar)</span>
                    <input
                      type="checkbox"
                      checked={videoPlan.autoDucking}
                      onChange={(e) => updatePlan({ autoDucking: e.target.checked })}
                      className="accent-nova-accent"
                    />
                  </label>
                </>
              )}
            </div>

            {/* AI Social Media Copy */}
            <div className="space-y-2.5 rounded-xl border border-nova-border bg-nova-bg/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-nova-cyan">
                  Copy para Redes Sociales
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const full = `${videoPlan.socialCopy.caption}\n\n${videoPlan.socialCopy.hashtags.join(' ')}`;
                    void navigator.clipboard.writeText(full);
                    setCopiedCopy(true);
                    setTimeout(() => setCopiedCopy(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-nova-elevated px-2 py-1 text-[10.5px] font-medium text-white hover:bg-nova-hover"
                >
                  {copiedCopy ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copiar
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-1">
                <p className="text-[10.5px] font-semibold text-nova-muted">Ideas de Gancho:</p>
                {videoPlan.socialCopy.hookIdeas.map((h, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      updatePlan({ hookText: h });
                      showToast('Gancho aplicado al video', 'info');
                    }}
                    className="block w-full rounded-lg border border-nova-border/70 bg-nova-panel px-2.5 py-1.5 text-left text-[11px] text-nova-text transition hover:border-nova-accent"
                    title="Clic para usar como gancho en el video"
                  >
                    {h}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <p className="text-[10.5px] font-semibold text-nova-muted">Descripción:</p>
                <p className="whitespace-pre-wrap rounded-lg bg-nova-panel p-2.5 text-[11.5px] leading-relaxed text-nova-text/90">
                  {videoPlan.socialCopy.caption}
                </p>
              </div>

              <div className="flex flex-wrap gap-1">
                {videoPlan.socialCopy.hashtags.map((tag, idx) => (
                  <span
                    key={idx}
                    className="rounded-full bg-nova-accent/15 px-2 py-0.5 text-[10.5px] text-nova-accentHover"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
