import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '@shared/constants';
import type {
  AppSettings,
  ChatConversation,
  ChatMessage,
  CodeWorkspaceState,
  HardwareProfile,
  KnowledgeDoc,
  MarketingEditPlan,
  ModelPullProgress,
  OllamaStatus,
  StudioSection,
  VideoAnalysisProgress,
  VideoAnalysisResult,
  VideoDirectorMessage,
  VideoRenderProgress,
  ViralClipSuggestion,
} from '@shared/types';

export interface ToastNotice {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface StudioState {
  section: StudioSection;
  setSection: (section: StudioSection) => void;

  // System & AI engine
  hardware: HardwareProfile | null;
  ollama: OllamaStatus | null;
  settings: AppSettings;
  pullProgress: ModelPullProgress | null;
  isPullingModel: boolean;

  // Chat conversations
  conversations: ChatConversation[];
  activeConversationId: string | null;

  // Offline RAG documents
  docs: KnowledgeDoc[];

  // Local Code workspace
  codeWorkspace: CodeWorkspaceState;

  // AI Marketing Video Director state
  videoSourcePath: string | null;
  videoAnalysis: VideoAnalysisResult | null;
  videoAnalysisProgress: VideoAnalysisProgress | null;
  videoPlan: MarketingEditPlan | null;
  viralClips: ViralClipSuggestion[];
  videoDirectorMessages: VideoDirectorMessage[];
  videoRenderProgress: VideoRenderProgress | null;
  renderedVideoPath: string | null;
  renderedSrtPath: string | null;
  renderedThumbnailPath: string | null;

  // Toast
  toast: ToastNotice | null;
  showToast: (text: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;

  // Actions
  bootstrap: () => Promise<void>;
  refreshHardware: () => Promise<void>;
  refreshOllama: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  setPullProgress: (progress: ModelPullProgress | null) => void;
  setIsPullingModel: (pulling: boolean) => void;

  // Conversation helpers
  createConversation: (mode?: ChatConversation['mode']) => string;
  selectConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  setConversationUseRag: (id: string, useRag: boolean) => void;
  setConversationUseWeb: (id: string, useWeb: boolean) => void;
  appendMessage: (convId: string, msg: ChatMessage) => void;
  updateMessageContent: (convId: string, msgId: string, content: string, extra?: Partial<ChatMessage>) => void;

  // Docs
  refreshDocs: () => Promise<void>;
  setDocs: (docs: KnowledgeDoc[]) => void;

  // Code
  setCodeWorkspace: (ws: CodeWorkspaceState) => void;

  // Video Director
  setVideoSourcePath: (path: string | null) => void;
  setVideoAnalysis: (analysis: VideoAnalysisResult | null) => void;
  setVideoAnalysisProgress: (p: VideoAnalysisProgress | null) => void;
  setVideoPlan: (plan: MarketingEditPlan | null) => void;
  setViralClips: (clips: ViralClipSuggestion[]) => void;
  addVideoDirectorMessage: (msg: VideoDirectorMessage) => void;
  resetVideoDirectorMessages: () => void;
  setVideoRenderProgress: (p: VideoRenderProgress | null) => void;
  setRenderedOutputs: (videoPath: string | null, srtPath: string | null, thumbnailPath?: string | null) => void;
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useStudioStore = create<StudioState>((set, get) => ({
  section: 'video',
  setSection: (section) => set({ section }),

  hardware: null,
  ollama: null,
  settings: { ...DEFAULT_SETTINGS },
  pullProgress: null,
  isPullingModel: false,

  conversations: [],
  activeConversationId: null,

  docs: [],
  codeWorkspace: { rootPath: null, tree: [], totalFiles: 0 },

  videoSourcePath: null,
  videoAnalysis: null,
  videoAnalysisProgress: null,
  videoPlan: null,
  viralClips: [],
  videoDirectorMessages: [],
  videoRenderProgress: null,
  renderedVideoPath: null,
  renderedSrtPath: null,
  renderedThumbnailPath: null,

  toast: null,
  showToast: (text, tone = 'info') => {
    if (toastTimer) clearTimeout(toastTimer);
    const id = Date.now();
    set({ toast: { id, text, tone } });
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 4200);
  },
  clearToast: () => set({ toast: null }),

  bootstrap: async () => {
    if (!window.novaAPI) return;
    const [settings, hardware, ollama, conversations, docs, codeWorkspace] = await Promise.all([
      window.novaAPI.settings.load(),
      window.novaAPI.hardware.detect(false),
      window.novaAPI.llm.getOllamaStatus(),
      window.novaAPI.conversations.load(),
      window.novaAPI.docs.list(),
      window.novaAPI.code.getState(),
    ]);

    let effectiveSettings = settings;
    if (
      settings.provider === 'ollama' &&
      ollama.running &&
      ollama.models.length > 0 &&
      !ollama.models.some((m) => m.name === settings.activeModel)
    ) {
      effectiveSettings = await window.novaAPI.settings.save({
        activeModel: ollama.models[0].name,
      });
    }

    let convs = conversations.map((c) => ({
      ...c,
      useWeb: typeof c.useWeb === 'boolean' ? c.useWeb : effectiveSettings.webSearchEnabledDefault,
    }));
    let activeId = convs[0]?.id ?? null;
    if (convs.length === 0) {
      const initial: ChatConversation = {
        id: makeId(),
        title: 'Estrategia y Chat Local',
        mode: 'marketing',
        messages: [],
        useRag: true,
        useWeb: effectiveSettings.webSearchEnabledDefault,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      convs = [initial];
      activeId = initial.id;
    }

    set({
      settings: effectiveSettings,
      hardware,
      ollama,
      conversations: convs,
      activeConversationId: activeId,
      docs,
      codeWorkspace,
    });
  },

  refreshHardware: async () => {
    if (!window.novaAPI) return;
    const hardware = await window.novaAPI.hardware.detect(true);
    set({ hardware });
  },

  refreshOllama: async () => {
    if (!window.novaAPI) return;
    const ollama = await window.novaAPI.llm.getOllamaStatus();
    set({ ollama });
  },

  updateSettings: async (partial) => {
    if (!window.novaAPI) return;
    const saved = await window.novaAPI.settings.save(partial);
    const hardware = await window.novaAPI.hardware.detect(false);
    set({ settings: saved, hardware });
  },

  setPullProgress: (pullProgress) => set({ pullProgress }),
  setIsPullingModel: (isPullingModel) => set({ isPullingModel }),

  createConversation: (mode = 'marketing') => {
    const id = makeId();
    const next: ChatConversation = {
      id,
      title: mode === 'marketing' ? 'Nueva campaña / guion' : 'Nuevo chat local',
      mode,
      messages: [],
      useRag: true,
      useWeb: get().settings.webSearchEnabledDefault,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const updated = [next, ...get().conversations];
    set({ conversations: updated, activeConversationId: id });
    void window.novaAPI?.conversations.save(updated);
    return id;
  },

  selectConversation: (id) => set({ activeConversationId: id }),

  deleteConversation: (id) => {
    const remaining = get().conversations.filter((c) => c.id !== id);
    const activeId =
      get().activeConversationId === id ? remaining[0]?.id ?? null : get().activeConversationId;
    set({ conversations: remaining, activeConversationId: activeId });
    void window.novaAPI?.conversations.save(remaining);
  },

  setConversationUseRag: (id, useRag) => {
    const updated = get().conversations.map((c) => (c.id === id ? { ...c, useRag } : c));
    set({ conversations: updated });
    void window.novaAPI?.conversations.save(updated);
  },

  setConversationUseWeb: (id, useWeb) => {
    const updated = get().conversations.map((c) => (c.id === id ? { ...c, useWeb } : c));
    set({ conversations: updated });
    void window.novaAPI?.conversations.save(updated);
  },

  appendMessage: (convId, msg) => {
    const updated = get().conversations.map((c) => {
      if (c.id !== convId) return c;
      const isFirstUser = c.messages.length === 0 && msg.role === 'user';
      return {
        ...c,
        title: isFirstUser ? msg.content.slice(0, 42).trim() || c.title : c.title,
        messages: [...c.messages, msg],
        updatedAt: Date.now(),
      };
    });
    set({ conversations: updated });
    void window.novaAPI?.conversations.save(updated);
  },

  updateMessageContent: (convId, msgId, content, extra) => {
    const updated = get().conversations.map((c) => {
      if (c.id !== convId) return c;
      return {
        ...c,
        messages: c.messages.map((m) =>
          m.id === msgId ? { ...m, content, ...(extra ?? {}) } : m
        ),
        updatedAt: Date.now(),
      };
    });
    set({ conversations: updated });
    if (extra) {
      void window.novaAPI?.conversations.save(updated);
    }
  },

  refreshDocs: async () => {
    if (!window.novaAPI) return;
    const docs = await window.novaAPI.docs.list();
    set({ docs });
  },
  setDocs: (docs) => set({ docs }),

  setCodeWorkspace: (codeWorkspace) => set({ codeWorkspace }),

  setVideoSourcePath: (videoSourcePath) =>
    set({
      videoSourcePath,
      videoAnalysis: null,
      videoPlan: null,
      viralClips: [],
      videoDirectorMessages: [],
      renderedVideoPath: null,
      renderedSrtPath: null,
      renderedThumbnailPath: null,
      videoRenderProgress: null,
    }),
  setVideoAnalysis: (videoAnalysis) => set({ videoAnalysis }),
  setVideoAnalysisProgress: (videoAnalysisProgress) => set({ videoAnalysisProgress }),
  setVideoPlan: (videoPlan) => set({ videoPlan }),
  setViralClips: (viralClips) => set({ viralClips }),
  addVideoDirectorMessage: (msg) =>
    set({ videoDirectorMessages: [...get().videoDirectorMessages, msg] }),
  resetVideoDirectorMessages: () => set({ videoDirectorMessages: [] }),
  setVideoRenderProgress: (videoRenderProgress) => set({ videoRenderProgress }),
  setRenderedOutputs: (renderedVideoPath, renderedSrtPath, renderedThumbnailPath = null) =>
    set({ renderedVideoPath, renderedSrtPath, renderedThumbnailPath }),
}));
