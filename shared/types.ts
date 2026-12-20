export type StudioSection = 'video' | 'chat' | 'docs' | 'code' | 'models' | 'settings';

export type LlmProviderMode = 'ollama' | 'openai-compatible';

export type LogoCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface BrandKit {
  enabled: boolean;
  brandName: string;
  logoPath: string | null;
  logoCorner: LogoCorner;
  logoScale: number; // percentage of video width (e.g. 12 to 28)
  logoOpacity: number; // 0.3 to 1.0
  primaryColor: string;
  accentColor: string;
  defaultCta: string;
}

export interface AppSettings {
  provider: LlmProviderMode;
  ollamaUrl: string;
  openaiCompatibleUrl: string;
  openaiCompatibleApiKey: string;
  activeModel: string;
  coderModel: string;
  visionModel: string;
  whisperModel: WhisperModelId;
  forceCpuVideo: boolean;
  webSearchEnabledDefault: boolean;
  systemPrompt: string;
  temperature: number;
  maxContextDocs: number;
  brandKit: BrandKit;
}

export type WhisperModelId =
  | 'Xenova/whisper-tiny'
  | 'Xenova/whisper-base'
  | 'Xenova/whisper-small';

export interface GpuInfo {
  vendor: 'NVIDIA' | 'AMD' | 'Intel' | 'Apple' | 'CPU';
  name: string;
  vramTotalMB: number;
  vramFreeMB: number;
  cudaAvailable: boolean;
}

export interface HardwareProfile {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamGB: number;
  gpu: GpuInfo;
  ffmpegPath: string;
  ffprobePath: string;
  ffmpegVersion: string | null;
  nvencAvailable: boolean;
  activeVideoEncoder: 'h264_nvenc' | 'libx264';
  recommendedTier: 'lite' | 'balanced' | 'pro';
  recommendedModels: string[];
  detectedAt: string;
}

export interface LocalModelInfo {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  family?: string;
  parameterSize?: string;
  quantization?: string;
}

export interface RecommendedModelSpec {
  id: string;
  name: string;
  category: 'general' | 'marketing' | 'code' | 'reasoning' | 'vision';
  tier: 'lite' | 'balanced' | 'pro';
  vramMinGB: number;
  sizeLabel: string;
  description: string;
}

export interface OllamaStatus {
  installed: boolean;
  running: boolean;
  version: string | null;
  url: string;
  models: LocalModelInfo[];
  error?: string;
}

export interface ModelPullProgress {
  model: string;
  status: string;
  percent: number;
  completedBytes?: number;
  totalBytes?: number;
  done?: boolean;
  error?: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface WebPageDigest {
  url: string;
  title: string;
  text: string;
}

export interface ChatImageAttachment {
  id: string;
  name: string;
  filePath: string;
  mimeType: string;
  base64: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  model?: string;
  citations?: RagCitation[];
  webSources?: WebSearchResult[];
  images?: ChatImageAttachment[];
  attachedFiles?: string[];
}

export interface ChatConversation {
  id: string;
  title: string;
  mode: 'general' | 'marketing' | 'code';
  messages: ChatMessage[];
  useRag: boolean;
  useWeb: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ChatStreamEvent {
  requestId: string;
  delta?: string;
  done?: boolean;
  error?: string;
  fullText?: string;
}

export interface KnowledgeDoc {
  id: string;
  name: string;
  filePath: string;
  extension: string;
  sizeBytes: number;
  charCount: number;
  chunkCount: number;
  addedAt: number;
  preview: string;
}

export interface RagCitation {
  docId: string;
  docName: string;
  chunkIndex: number;
  score: number;
  snippet: string;
}

export interface CodeFileNode {
  name: string;
  relativePath: string;
  fullPath: string;
  isDirectory: boolean;
  sizeBytes?: number;
  children?: CodeFileNode[];
}

export interface CodeWorkspaceState {
  rootPath: string | null;
  tree: CodeFileNode[];
  totalFiles: number;
}

// ============================================================================
// AI MARKETING VIDEO DIRECTOR TYPES
// ============================================================================

export type MarketingGoalPreset =
  | 'reels-viral'
  | 'sales-ad'
  | 'educational'
  | 'testimonial'
  | 'youtube-dynamic';

export type AspectRatioPreset = '9:16' | '16:9' | '1:1';

export type ColorGradePreset =
  | 'vibrant'
  | 'cinematic'
  | 'warm-luxury'
  | 'clean-studio'
  | 'high-contrast'
  | 'original';

export type SubtitleStylePreset =
  | 'hormozi'
  | 'neon-cyan'
  | 'luxury-minimal'
  | 'bold-box'
  | 'editorial';

export type CapcutIntroEffect = 'none' | 'flash-white' | 'zoom-punch' | 'fade-in';

export type CapcutVisualEffect =
  | 'none'
  | 'blur-background'
  | 'glow-dreamy'
  | 'glitch-rgb'
  | 'retro-vhs'
  | 'cinema-bars';

export type CapcutSubtitleAnimation = 'karaoke' | 'pop' | 'slide-up' | 'fade';

export interface VideoMetadata {
  filePath: string;
  fileName: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface SilenceInterval {
  start: number;
  end: number;
  duration: number;
}

export interface VideoAnalysisResult {
  metadata: VideoMetadata;
  transcript: TranscriptSegment[];
  fullText: string;
  silences: SilenceInterval[];
  whisperModelUsed: string;
  analyzedAt: number;
}

export interface KeepSegment {
  start: number;
  end: number;
  label?: string;
}

export interface DynamicZoomCue {
  id: string;
  start: number;
  end: number;
  intensity: number; // e.g., 1.08 to 1.24
  reason: string;
}

export interface BrollCue {
  id: string;
  imagePath: string;
  imageName: string;
  start: number;
  end: number;
  layout: 'fullscreen' | 'pip-top';
}

export interface ViralClipSuggestion {
  id: string;
  title: string;
  hookText: string;
  start: number;
  end: number;
  score: number; // 1 to 100
  reason: string;
}

export interface StyledCaption {
  id: string;
  start: number;
  end: number;
  text: string;
  highlightWords: string[];
}

export interface MarketingEditPlan {
  id: string;
  title: string;
  goal: MarketingGoalPreset;
  marketingAngle: string;
  aspectRatio: AspectRatioPreset;
  targetDurationSec: number;
  removeSilences: boolean;
  keepSegments: KeepSegment[];
  hookText: string;
  hookDurationSec: number;
  ctaText: string;
  ctaDurationSec: number;
  colorGrade: ColorGradePreset;
  introEffect: CapcutIntroEffect;
  outroFade: boolean;
  visualEffect: CapcutVisualEffect;
  impactFlashes: boolean;
  vignette: boolean;
  sharpen: boolean;
  studioAudioEnhance: boolean;
  applyBrandLogo: boolean;
  brandLogoPath: string | null;
  brandLogoCorner: LogoCorner;
  brandLogoScale: number;
  brandLogoOpacity: number;
  generateThumbnail: boolean;
  progressBar: boolean;
  progressBarColor: string;
  subtitleStyle: SubtitleStylePreset;
  subtitleAnimation: CapcutSubtitleAnimation;
  subtitleFontSize: number;
  subtitlePrimaryColor: string;
  subtitleHighlightColor: string;
  subtitlePositionY: number;
  captions: StyledCaption[];
  dynamicZooms: DynamicZoomCue[];
  brollCues: BrollCue[];
  bgMusicPath: string | null;
  bgMusicName: string | null;
  bgMusicVolume: number;
  autoDucking: boolean;
  socialCopy: {
    hookIdeas: string[];
    caption: string;
    hashtags: string[];
  };
  aiRationale: string;
  generatedBy: string;
}

export interface VideoAnalysisProgress {
  stage: 'probing' | 'extracting-audio' | 'detecting-silence' | 'transcribing' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface VideoRenderProgress {
  stage: 'preparing' | 'rendering' | 'thumbnail' | 'done' | 'cancelled' | 'error';
  percent: number;
  fps?: number;
  speed?: string;
  encoder?: string;
  outputPath?: string;
  srtPath?: string;
  thumbnailPath?: string;
  error?: string;
}

export interface VideoDirectorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}
