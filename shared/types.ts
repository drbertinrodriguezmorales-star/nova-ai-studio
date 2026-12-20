export type StudioSection = 'video' | 'chat' | 'docs' | 'code' | 'models' | 'settings';

export type LlmProviderMode = 'ollama' | 'openai-compatible';

export interface AppSettings {
  provider: LlmProviderMode;
  ollamaUrl: string;
  openaiCompatibleUrl: string;
  openaiCompatibleApiKey: string;
  activeModel: string;
  coderModel: string;
  whisperModel: WhisperModelId;
  forceCpuVideo: boolean;
  systemPrompt: string;
  temperature: number;
  maxContextDocs: number;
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
  category: 'general' | 'marketing' | 'code' | 'reasoning';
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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  model?: string;
  citations?: RagCitation[];
  attachedFiles?: string[];
}

export interface ChatConversation {
  id: string;
  title: string;
  mode: 'general' | 'marketing' | 'code';
  messages: ChatMessage[];
  useRag: boolean;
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
  vignette: boolean;
  sharpen: boolean;
  progressBar: boolean;
  progressBarColor: string;
  subtitleStyle: SubtitleStylePreset;
  subtitleFontSize: number;
  subtitlePrimaryColor: string;
  subtitleHighlightColor: string;
  subtitlePositionY: number; // percentage from top (e.g. 74)
  captions: StyledCaption[];
  dynamicZooms: DynamicZoomCue[];
  bgMusicPath: string | null;
  bgMusicName: string | null;
  bgMusicVolume: number; // 0.05 to 0.5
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
  stage: 'preparing' | 'rendering' | 'done' | 'cancelled' | 'error';
  percent: number;
  fps?: number;
  speed?: string;
  encoder?: string;
  outputPath?: string;
  srtPath?: string;
  error?: string;
}

export interface VideoDirectorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}
