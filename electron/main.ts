import crypto from 'crypto';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import type {
  AppSettings,
  ChatConversation,
  ChatImageAttachment,
  KnowledgeDoc,
  MarketingEditPlan,
  MarketingGoalPreset,
  VideoAnalysisResult,
  VideoMetadata,
  WebSearchResult,
} from '../shared/types';
import {
  getCodeWorkspaceState,
  openCodeWorkspace,
  readCodeFile,
  writeCodeFile,
} from './services/codeWorkspaceService';
import { detectHardwareProfile } from './services/hardwareService';
import {
  abortStream,
  deleteOllamaModel,
  getOllamaStatus,
  installOllamaWindows,
  pullOllamaModel,
  startOllamaServer,
  stopManagedOllama,
  streamChatCompletion,
  type LlmMessageInput,
} from './services/llmService';
import { registerNovaMediaProtocol } from './services/mediaProtocolService';
import {
  formatRagContextBlock,
  ingestDocument,
  listKnowledgeDocs,
  queryKnowledgeBase,
  removeKnowledgeDoc,
} from './services/ragService';
import {
  loadConversations,
  loadSettings,
  saveConversations,
  saveSettings,
} from './services/storageService';
import {
  analyzeVideoForMarketing,
  cancelActiveRender,
  extractViralClips,
  generateAiMarketingEditPlan,
  refineMarketingEditPlan,
  renderMarketingVideo,
} from './services/videoDirectorService';
import {
  fetchWebPageDigest,
  gatherWebContextForPrompt,
  searchWeb,
} from './services/webService';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'nova-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);
let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const iconPath = path.join(__dirname, '..', '..', 'build', 'icon.png');
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#090a0f',
    title: 'NovaAI Studio — IA Local & Director de Video Marketing',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }

  return win;
}

function readLocalImageAttachment(filePath: string): ChatImageAttachment | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
    };
    const mimeType = mimeMap[ext] || 'image/png';
    const base64 = fs.readFileSync(filePath).toString('base64');
    return {
      id: crypto.randomUUID(),
      name: path.basename(filePath),
      filePath,
      mimeType,
      base64,
    };
  } catch {
    return null;
  }
}

function registerIpcHandlers(): void {
  // App & shell
  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
  }));
  ipcMain.handle('app:show-in-folder', (_e, filePath: string) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
    }
  });
  ipcMain.handle('app:open-external', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return undefined;
  });

  // Hardware
  ipcMain.handle('hardware:detect', (_e, forceRefresh = false) =>
    detectHardwareProfile(Boolean(forceRefresh))
  );

  // Settings
  ipcMain.handle('settings:load', () => loadSettings());
  ipcMain.handle('settings:save', (_e, partial: Partial<AppSettings>) => saveSettings(partial));

  // Optional Web Search & URL Reader
  ipcMain.handle('web:search', (_e, query: string, maxResults = 5) =>
    searchWeb(query, maxResults)
  );
  ipcMain.handle('web:read-url', (_e, url: string) => fetchWebPageDigest(url));

  // Local LLM / Ollama + Vision
  ipcMain.handle('llm:ollama-status', () => getOllamaStatus());
  ipcMain.handle('llm:ollama-start', () => startOllamaServer());
  ipcMain.handle('llm:ollama-install', () => installOllamaWindows());
  ipcMain.handle('llm:pull-model', (_e, model: string) =>
    pullOllamaModel(model, (progress) => {
      mainWindow?.webContents.send('llm:pull-progress', progress);
    })
  );
  ipcMain.handle('llm:delete-model', (_e, model: string) => deleteOllamaModel(model));
  ipcMain.handle('llm:abort-stream', (_e, requestId: string) => abortStream(requestId));

  ipcMain.handle('chat:pick-images', async () => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Adjuntar imágenes para Visión IA Local',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (res.canceled) return [];
    return res.filePaths
      .slice(0, 4)
      .map(readLocalImageAttachment)
      .filter((x): x is ChatImageAttachment => Boolean(x));
  });

  ipcMain.handle('chat:read-image', (_e, filePath: string) =>
    readLocalImageAttachment(filePath)
  );

  ipcMain.handle(
    'llm:stream-chat',
    async (
      _e,
      payload: {
        requestId: string;
        messages: LlmMessageInput[];
        model?: string;
        temperature?: number;
        useRag?: boolean;
        ragQuery?: string;
        useWeb?: boolean;
        webQuery?: string;
      }
    ) => {
      const settings = loadSettings();
      const citations =
        payload.useRag && payload.ragQuery
          ? queryKnowledgeBase(payload.ragQuery, settings.maxContextDocs || 5)
          : [];

      let webSources: WebSearchResult[] = [];
      let webContextBlock = '';
      if (payload.useWeb && payload.webQuery) {
        const webResult = await gatherWebContextForPrompt(payload.webQuery);
        webSources = webResult.sources;
        webContextBlock = webResult.contextBlock;
      }

      const messages: LlmMessageInput[] = [...payload.messages];
      const extraContextParts: string[] = [];
      if (citations.length > 0) {
        extraContextParts.push(formatRagContextBlock(citations));
      }
      if (webContextBlock) {
        extraContextParts.push(webContextBlock);
      }

      if (extraContextParts.length > 0) {
        const joined = extraContextParts.join('\n\n====================================\n\n');
        if (messages[0]?.role === 'system') {
          messages[0] = {
            role: 'system',
            content: `${messages[0].content}\n\n${joined}`,
          };
        } else {
          messages.unshift({ role: 'system', content: joined });
        }
      }

      const result = await streamChatCompletion({
        requestId: payload.requestId,
        messages,
        model: payload.model,
        temperature: payload.temperature,
        onDelta: (delta) => {
          mainWindow?.webContents.send('llm:chat-stream', {
            requestId: payload.requestId,
            delta,
          });
        },
      });

      mainWindow?.webContents.send('llm:chat-stream', {
        requestId: payload.requestId,
        done: true,
        fullText: result.fullText,
        error: result.error,
      });

      return {
        ...result,
        citations,
        webSources,
      };
    }
  );

  // Conversations persistence
  ipcMain.handle('conversations:load', () => loadConversations());
  ipcMain.handle('conversations:save', (_e, list: ChatConversation[]) => saveConversations(list));

  // Offline RAG Documents
  ipcMain.handle('docs:list', () => listKnowledgeDocs());
  ipcMain.handle('docs:remove', (_e, docId: string) => removeKnowledgeDoc(docId));
  ipcMain.handle('docs:query', (_e, query: string, topK = 5) => queryKnowledgeBase(query, topK));

  const importFileList = async (filePaths: string[]) => {
    const imported: KnowledgeDoc[] = [];
    const errors: Array<{ file: string; error: string }> = [];
    for (const fp of filePaths) {
      const res = await ingestDocument(fp);
      if (res.ok && res.doc) {
        imported.push(res.doc);
      } else {
        errors.push({ file: path.basename(fp), error: res.error || 'Error desconocido' });
      }
    }
    return { imported, errors };
  };

  ipcMain.handle('docs:import-paths', (_e, filePaths: string[]) => importFileList(filePaths));
  ipcMain.handle('docs:pick-import', async () => {
    if (!mainWindow) return { imported: [], errors: [] };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar documentos a tu Base de Conocimiento Offline',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Documentos soportados',
          extensions: ['pdf', 'docx', 'txt', 'md', 'csv', 'json', 'srt'],
        },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { imported: [], errors: [] };
    }
    return importFileList(result.filePaths);
  });

  // Local Code Workspace
  ipcMain.handle('code:get-state', () => getCodeWorkspaceState());
  ipcMain.handle('code:pick-workspace', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Abrir carpeta de código local',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return openCodeWorkspace(result.filePaths[0]);
  });
  ipcMain.handle('code:read-file', (_e, filePath: string) => readCodeFile(filePath));
  ipcMain.handle('code:write-file', (_e, filePath: string, content: string) =>
    writeCodeFile(filePath, content)
  );

  // AI Marketing Video Director
  ipcMain.handle('video:pick-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleccionar video para edición con IA de Marketing',
      properties: ['openFile'],
      filters: [
        { name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('video:pick-music', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleccionar música de fondo local (auto-ducking)',
      properties: ['openFile'],
      filters: [
        { name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('video:pick-image', async (_e, title?: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || 'Seleccionar imagen PNG / JPG local',
      properties: ['openFile'],
      filters: [
        { name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('video:pick-export-path', async (_e, defaultName: string) => {
    if (!mainWindow) return null;
    const safeName = defaultName.replace(/[^a-zA-Z0-9_\-. ]/g, '_');
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar video de marketing editado',
      defaultPath: path.join(app.getPath('videos'), safeName.endsWith('.mp4') ? safeName : `${safeName}.mp4`),
      filters: [{ name: 'Video MP4', extensions: ['mp4'] }],
    });
    return res.canceled ? null : res.filePath ?? null;
  });

  ipcMain.handle('video:analyze', (_e, filePath: string, skipWhisper = false) =>
    analyzeVideoForMarketing(
      filePath,
      (progress) => {
        mainWindow?.webContents.send('video:analysis-progress', progress);
      },
      Boolean(skipWhisper)
    )
  );

  ipcMain.handle(
    'video:generate-plan',
    (
      _e,
      payload: {
        analysis: VideoAnalysisResult;
        goal: MarketingGoalPreset;
        userBrief: string;
        useRagContext: boolean;
        useWebContext?: boolean;
      }
    ) => generateAiMarketingEditPlan(payload)
  );

  ipcMain.handle(
    'video:extract-viral-clips',
    (_e, payload: { analysis: VideoAnalysisResult; goal: MarketingGoalPreset }) =>
      extractViralClips(payload)
  );

  ipcMain.handle(
    'video:refine-plan',
    (_e, payload: { currentPlan: MarketingEditPlan; instruction: string }) =>
      refineMarketingEditPlan(payload)
  );

  ipcMain.handle(
    'video:render',
    (
      _e,
      payload: {
        sourcePath: string;
        metadata: VideoMetadata;
        plan: MarketingEditPlan;
        outputPath: string;
      }
    ) =>
      renderMarketingVideo({
        ...payload,
        onProgress: (progress) => {
          mainWindow?.webContents.send('video:render-progress', progress);
        },
      })
  );

  ipcMain.handle('video:cancel-render', () => cancelActiveRender());
}

const gotSingleInstanceLock =
  process.env.NOVAAI_SMOKE_TEST === '1' ? true : app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerNovaMediaProtocol();
    registerIpcHandlers();

    // Open main window immediately (do not block startup waiting for GPU/NVENC probes)
    mainWindow = createMainWindow();

    void detectHardwareProfile(true).then((hw) => {
      console.log(
        `[NovaAI Studio v${app.getVersion()}] GPU: ${hw.gpu.name} (${hw.gpu.vramTotalMB} MB) | Encoder: ${hw.activeVideoEncoder} | RAM: ${hw.totalRamGB} GB`
      );
    });

    if (process.env.NOVAAI_SMOKE_TEST === '1' && mainWindow) {
      const errors: string[] = [];
      mainWindow.webContents.on('console-message', (_e, level, msg) => {
        if (level >= 2) errors.push(msg);
      });
      mainWindow.webContents.once('did-finish-load', () => {
        setTimeout(() => {
          if (errors.length > 0) {
            console.error('[NovaAI Studio] Renderer errors:', errors.join(' | '));
            process.exitCode = 1;
          } else {
            console.log('[NovaAI Studio] SMOKE_TEST_OK');
          }
          app.quit();
        }, 1500);
      });
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });
}

app.on('before-quit', () => {
  cancelActiveRender();
  stopManagedOllama();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
