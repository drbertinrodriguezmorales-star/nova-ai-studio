import type {
  AppSettings,
  BrandKit,
  MarketingGoalPreset,
  RecommendedModelSpec,
  SubtitleStylePreset,
} from './types';

export const DEFAULT_BRAND_KIT: BrandKit = {
  enabled: false,
  brandName: '',
  logoPath: null,
  logoCorner: 'top-right',
  logoScale: 16,
  logoOpacity: 0.9,
  primaryColor: '#6366F1',
  accentColor: '#FACC15',
  defaultCta: 'ESCRÍBENOS AHORA Y AGENDA HOY',
};

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'ollama',
  ollamaUrl: 'http://127.0.0.1:11434',
  openaiCompatibleUrl: 'http://127.0.0.1:1234/v1',
  openaiCompatibleApiKey: 'local-key',
  activeModel: 'qwen2.5:7b',
  coderModel: 'qwen2.5-coder:7b',
  visionModel: 'qwen2.5vl:7b',
  whisperModel: 'Xenova/whisper-base',
  forceCpuVideo: false,
  webSearchEnabledDefault: false,
  systemPrompt:
    'Eres NovaAI, un asistente local 100% privado y experto en marketing digital, redacción persuasiva, análisis de documentos, visión de productos y programación. Responde en español de forma clara, práctica y estructurada.',
  temperature: 0.7,
  maxContextDocs: 5,
  brandKit: { ...DEFAULT_BRAND_KIT },
};

export const RECOMMENDED_MODELS: RecommendedModelSpec[] = [
  {
    id: 'qwen2.5:3b',
    name: 'Qwen 2.5 3B (Ultrarrápido)',
    category: 'general',
    tier: 'lite',
    vramMinGB: 4,
    sizeLabel: '~1.9 GB',
    description:
      'Ideal para GPUs NVIDIA de 4-6 GB VRAM o CPU. Muy ágil en español para chat, guiones cortos y subtítulos.',
  },
  {
    id: 'llama3.2:3b',
    name: 'Llama 3.2 3B',
    category: 'general',
    tier: 'lite',
    vramMinGB: 4,
    sizeLabel: '~2.0 GB',
    description:
      'Modelo liviano de Meta con respuestas fluidas y muy bajo consumo de memoria.',
  },
  {
    id: 'qwen2.5:7b',
    name: 'Qwen 2.5 7B (Recomendado)',
    category: 'marketing',
    tier: 'balanced',
    vramMinGB: 6,
    sizeLabel: '~4.7 GB',
    description:
      'Excelente equilibrio en español, JSON estructurado para dirección de video, marketing, RAG y redacción.',
  },
  {
    id: 'qwen2.5-coder:7b',
    name: 'Qwen 2.5 Coder 7B',
    category: 'code',
    tier: 'balanced',
    vramMinGB: 6,
    sizeLabel: '~4.7 GB',
    description:
      'Especializado en programación, depuración, arquitectura y refactorización de código local.',
  },
  {
    id: 'qwen2.5vl:7b',
    name: 'Qwen 2.5 VL 7B (Visión IA)',
    category: 'vision',
    tier: 'balanced',
    vramMinGB: 8,
    sizeLabel: '~6.0 GB',
    description:
      'Lee y analiza fotos de productos, anuncios, flyers y capturas de pantalla directamente en tu GPU NVIDIA.',
  },
  {
    id: 'llama3.2-vision:11b',
    name: 'Llama 3.2 Vision 11B (Visión Pro)',
    category: 'vision',
    tier: 'pro',
    vramMinGB: 10,
    sizeLabel: '~7.9 GB',
    description:
      'Modelo multimodal de Meta de alta precisión para crítica visual de diseño, marketing y OCR en imágenes.',
  },
  {
    id: 'gemma2:9b',
    name: 'Gemma 2 9B',
    category: 'marketing',
    tier: 'balanced',
    vramMinGB: 8,
    sizeLabel: '~5.4 GB',
    description:
      'Creatividad sobresaliente para copywriting, hooks virales, storytelling y textos persuasivos.',
  },
  {
    id: 'qwen2.5:14b',
    name: 'Qwen 2.5 14B (Pro)',
    category: 'general',
    tier: 'pro',
    vramMinGB: 12,
    sizeLabel: '~9.0 GB',
    description:
      'Calidad de nivel profesional para GPUs NVIDIA de 12 GB+ VRAM (RTX 3060 12GB / 4070 / 4080 / 4090).',
  },
  {
    id: 'qwen2.5-coder:14b',
    name: 'Qwen 2.5 Coder 14B (Pro)',
    category: 'code',
    tier: 'pro',
    vramMinGB: 12,
    sizeLabel: '~9.0 GB',
    description:
      'Asistente de programación de alto nivel para proyectos grandes totalmente offline.',
  },
  {
    id: 'deepseek-r1:8b',
    name: 'DeepSeek-R1 8B (Razonamiento)',
    category: 'reasoning',
    tier: 'balanced',
    vramMinGB: 8,
    sizeLabel: '~4.9 GB',
    description:
      'Modelo con razonamiento paso a paso ideal para estrategia de marketing, análisis complejo y lógica.',
  },
];

export const MARKETING_GOALS: Array<{
  id: MarketingGoalPreset;
  label: string;
  tagline: string;
  defaultAspect: '9:16' | '16:9' | '1:1';
  defaultStyle: SubtitleStylePreset;
  defaultGrade: 'vibrant' | 'cinematic' | 'warm-luxury' | 'clean-studio' | 'high-contrast';
}> = [
  {
    id: 'reels-viral',
    label: 'Reels / TikTok / Shorts Viral',
    tagline: 'Ritmo rápido, cortes de silencio, subtítulos Hormozi, zooms dinámicos y gancho fuerte',
    defaultAspect: '9:16',
    defaultStyle: 'hormozi',
    defaultGrade: 'vibrant',
  },
  {
    id: 'sales-ad',
    label: 'Anuncio de Venta Directa',
    tagline: 'Enfoque en dolor → solución → oferta + CTA claro y barra de retención',
    defaultAspect: '9:16',
    defaultStyle: 'bold-box',
    defaultGrade: 'high-contrast',
  },
  {
    id: 'educational',
    label: 'Educativo / Autoridad',
    tagline: 'Estética limpia y profesional con palabras clave destacadas y ritmo claro',
    defaultAspect: '9:16',
    defaultStyle: 'neon-cyan',
    defaultGrade: 'clean-studio',
  },
  {
    id: 'testimonial',
    label: 'Testimonio / Storytelling',
    tagline: 'Tono cinematográfico cálido, subtítulos elegantes y música sutil con auto-ducking',
    defaultAspect: '9:16',
    defaultStyle: 'luxury-minimal',
    defaultGrade: 'warm-luxury',
  },
  {
    id: 'youtube-dynamic',
    label: 'YouTube Dinámico (16:9)',
    tagline: 'Formato horizontal con color cinematográfico, jump-cuts y subtítulos editoriales',
    defaultAspect: '16:9',
    defaultStyle: 'editorial',
    defaultGrade: 'cinematic',
  },
];

export const SUBTITLE_STYLE_DEFAULTS: Record<
  SubtitleStylePreset,
  {
    label: string;
    primaryColor: string;
    highlightColor: string;
    fontSize: number;
    positionY: number;
    description: string;
  }
> = {
  hormozi: {
    label: 'Viral Hormozi (Amarillo + Pop)',
    primaryColor: '#FFFFFF',
    highlightColor: '#FACC15',
    fontSize: 66,
    positionY: 72,
    description: 'Letras grandes en negrita con borde grueso, sombra y palabras clave en amarillo neón.',
  },
  'neon-cyan': {
    label: 'Neón Cian Tech',
    primaryColor: '#F8FAFC',
    highlightColor: '#22D3EE',
    fontSize: 60,
    positionY: 74,
    description: 'Estilo moderno de alto impacto con acentos en cian eléctrico.',
  },
  'bold-box': {
    label: 'Anuncio Alto Contraste',
    primaryColor: '#FFFFFF',
    highlightColor: '#FB7185',
    fontSize: 58,
    positionY: 76,
    description: 'Caja oscura semitransparente para máxima legibilidad sobre cualquier fondo.',
  },
  'luxury-minimal': {
    label: 'Elegante / Premium',
    primaryColor: '#FFFBEB',
    highlightColor: '#F59E0B',
    fontSize: 52,
    positionY: 80,
    description: 'Tipografía refinada con acentos dorados suaves para marcas premium.',
  },
  editorial: {
    label: 'Editorial YouTube',
    primaryColor: '#FFFFFF',
    highlightColor: '#A78BFA',
    fontSize: 54,
    positionY: 84,
    description: 'Subtítulos limpios en tercio inferior con resaltado violeta sutil.',
  },
};
