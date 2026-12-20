import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  ChatConversation,
  ChatImageAttachment,
  ChatStreamEvent,
  CodeWorkspaceState,
  HardwareProfile,
  KnowledgeDoc,
  MarketingEditPlan,
  MarketingGoalPreset,
  ModelPullProgress,
  OllamaStatus,
  RagCitation,
  VideoAnalysisProgress,
  VideoAnalysisResult,
  VideoMetadata,
  VideoRenderProgress,
  ViralClipSuggestion,
  WebPageDigest,
  WebSearchResult,
} from '../shared/types';
import type { LlmMessageInput } from './services/llmService';

const api = {
  app: {
    getInfo: (): Promise<{ version: string; platform: string; userDataPath: string }> =>
      ipcRenderer.invoke('app:get-info'),
    openPathInExplorer: (filePath: string): Promise<void> =>
      ipcRenderer.invoke('app:show-in-folder', filePath),
    openExternalUrl: (url: string): Promise<void> =>
      ipcRenderer.invoke('app:open-external', url),
  },
  hardware: {
    detect: (forceRefresh = false): Promise<HardwareProfile> =>
      ipcRenderer.invoke('hardware:detect', forceRefresh),
  },
  settings: {
    load: (): Promise<AppSettings> => ipcRenderer.invoke('settings:load'),
    save: (partial: Partial<AppSettings>): Promise<AppSettings> =>
      ipcRenderer.invoke('settings:save', partial),
  },
  web: {
    search: (query: string, maxResults = 5): Promise<WebSearchResult[]> =>
      ipcRenderer.invoke('web:search', query, maxResults),
    readUrl: (url: string): Promise<WebPageDigest | null> =>
      ipcRenderer.invoke('web:read-url', url),
  },
  llm: {
    getOllamaStatus: (): Promise<OllamaStatus> => ipcRenderer.invoke('llm:ollama-status'),
    startOllama: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke('llm:ollama-start'),
    installOllamaWindows: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke('llm:ollama-install'),
    pullModel: (model: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('llm:pull-model', model),
    deleteModel: (model: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('llm:delete-model', model),
    onPullProgress: (cb: (progress: ModelPullProgress) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, progress: ModelPullProgress) => cb(progress);
      ipcRenderer.on('llm:pull-progress', listener);
      return () => ipcRenderer.removeListener('llm:pull-progress', listener);
    },
    pickChatImages: (): Promise<ChatImageAttachment[]> =>
      ipcRenderer.invoke('chat:pick-images'),
    readImageAsAttachment: (filePath: string): Promise<ChatImageAttachment | null> =>
      ipcRenderer.invoke('chat:read-image', filePath),
    streamChat: (payload: {
      requestId: string;
      messages: LlmMessageInput[];
      model?: string;
      temperature?: number;
      useRag?: boolean;
      ragQuery?: string;
      useWeb?: boolean;
      webQuery?: string;
    }): Promise<{
      ok: boolean;
      fullText: string;
      modelUsed: string;
      citations: RagCitation[];
      webSources: WebSearchResult[];
      error?: string;
    }> => ipcRenderer.invoke('llm:stream-chat', payload),
    abortStream: (requestId: string): Promise<void> =>
      ipcRenderer.invoke('llm:abort-stream', requestId),
    onChatStream: (cb: (event: ChatStreamEvent) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, evt: ChatStreamEvent) => cb(evt);
      ipcRenderer.on('llm:chat-stream', listener);
      return () => ipcRenderer.removeListener('llm:chat-stream', listener);
    },
  },
  conversations: {
    load: (): Promise<ChatConversation[]> => ipcRenderer.invoke('conversations:load'),
    save: (list: ChatConversation[]): Promise<void> =>
      ipcRenderer.invoke('conversations:save', list),
  },
  docs: {
    list: (): Promise<KnowledgeDoc[]> => ipcRenderer.invoke('docs:list'),
    pickAndImport: (): Promise<{
      imported: KnowledgeDoc[];
      errors: Array<{ file: string; error: string }>;
    }> => ipcRenderer.invoke('docs:pick-import'),
    importPaths: (
      filePaths: string[]
    ): Promise<{
      imported: KnowledgeDoc[];
      errors: Array<{ file: string; error: string }>;
    }> => ipcRenderer.invoke('docs:import-paths', filePaths),
    remove: (docId: string): Promise<KnowledgeDoc[]> => ipcRenderer.invoke('docs:remove', docId),
    query: (query: string, topK = 5): Promise<RagCitation[]> =>
      ipcRenderer.invoke('docs:query', query, topK),
  },
  code: {
    pickWorkspace: (): Promise<CodeWorkspaceState | null> =>
      ipcRenderer.invoke('code:pick-workspace'),
    getState: (): Promise<CodeWorkspaceState> => ipcRenderer.invoke('code:get-state'),
    readFile: (
      filePath: string
    ): Promise<{ ok: boolean; content?: string; truncated?: boolean; error?: string }> =>
      ipcRenderer.invoke('code:read-file', filePath),
    writeFile: (filePath: string, content: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('code:write-file', filePath, content),
  },
  video: {
    pickVideoFile: (): Promise<string | null> => ipcRenderer.invoke('video:pick-file'),
    pickMusicFile: (): Promise<string | null> => ipcRenderer.invoke('video:pick-music'),
    pickImageFile: (title?: string): Promise<string | null> =>
      ipcRenderer.invoke('video:pick-image', title),
    pickExportPath: (defaultName: string): Promise<string | null> =>
      ipcRenderer.invoke('video:pick-export-path', defaultName),
    analyze: (
      filePath: string,
      skipWhisper = false
    ): Promise<{ ok: boolean; analysis?: VideoAnalysisResult; error?: string }> =>
      ipcRenderer.invoke('video:analyze', filePath, skipWhisper),
    onAnalysisProgress: (cb: (p: VideoAnalysisProgress) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, p: VideoAnalysisProgress) => cb(p);
      ipcRenderer.on('video:analysis-progress', listener);
      return () => ipcRenderer.removeListener('video:analysis-progress', listener);
    },
    generatePlan: (payload: {
      analysis: VideoAnalysisResult;
      goal: MarketingGoalPreset;
      userBrief: string;
      useRagContext: boolean;
      useWebContext?: boolean;
    }): Promise<{ plan: MarketingEditPlan; usedLlm: boolean; warning?: string }> =>
      ipcRenderer.invoke('video:generate-plan', payload),
    extractViralClips: (payload: {
      analysis: VideoAnalysisResult;
      goal: MarketingGoalPreset;
    }): Promise<{ clips: ViralClipSuggestion[]; usedLlm: boolean }> =>
      ipcRenderer.invoke('video:extract-viral-clips', payload),
    refinePlan: (payload: {
      currentPlan: MarketingEditPlan;
      instruction: string;
    }): Promise<{ plan: MarketingEditPlan; reply: string; usedLlm: boolean }> =>
      ipcRenderer.invoke('video:refine-plan', payload),
    render: (payload: {
      sourcePath: string;
      metadata: VideoMetadata;
      plan: MarketingEditPlan;
      outputPath: string;
    }): Promise<{
      ok: boolean;
      outputPath?: string;
      srtPath?: string;
      thumbnailPath?: string;
      encoder?: string;
      error?: string;
    }> => ipcRenderer.invoke('video:render', payload),
    cancelRender: (): Promise<void> => ipcRenderer.invoke('video:cancel-render'),
    onRenderProgress: (cb: (p: VideoRenderProgress) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, p: VideoRenderProgress) => cb(p);
      ipcRenderer.on('video:render-progress', listener);
      return () => ipcRenderer.removeListener('video:render-progress', listener);
    },
  },
};

contextBridge.exposeInMainWorld('novaAPI', api);

export type NovaApiType = typeof api;
