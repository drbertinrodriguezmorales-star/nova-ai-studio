import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FileCode2,
  Folder,
  FolderOpen,
  Loader2,
  Paperclip,
  Save,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { CodeFileNode } from '@shared/types';
import { MarkdownBlock } from '@/components/MarkdownBlock';
import { useStudioStore } from '@/store/useStudioStore';

interface CodeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

const CODE_QUICK_ACTIONS = [
  'Explica qué hace este archivo paso a paso',
  'Encuentra posibles bugs o mejoras de rendimiento',
  'Refactoriza el código para que sea más limpio y tipado',
];

const FileTreeItem: React.FC<{
  node: CodeFileNode;
  depth: number;
  selectedPath: string | null;
  attachedPaths: Set<string>;
  onSelect: (node: CodeFileNode) => void;
  onToggleAttach: (node: CodeFileNode) => void;
}> = ({ node, depth, selectedPath, attachedPaths, onSelect, onToggleAttach }) => {
  const [open, setOpen] = useState(depth < 1);

  if (node.isDirectory) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs text-nova-muted hover:bg-nova-hover hover:text-white"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
        >
          {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
          <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
          <span className="truncate">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <FileTreeItem
              key={child.fullPath}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              attachedPaths={attachedPaths}
              onSelect={onSelect}
              onToggleAttach={onToggleAttach}
            />
          ))}
      </div>
    );
  }

  const isSelected = selectedPath === node.fullPath;
  const isAttached = attachedPaths.has(node.fullPath);

  return (
    <div
      className={`group flex items-center justify-between rounded-lg pr-1 text-xs transition ${
        isSelected
          ? 'bg-nova-accent/20 text-white'
          : 'text-nova-muted hover:bg-nova-hover hover:text-white'
      }`}
      style={{ paddingLeft: `${depth * 12 + 12}px` }}
    >
      <button
        type="button"
        onClick={() => onSelect(node)}
        className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
      >
        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-nova-cyan" />
        <span className="truncate">{node.name}</span>
      </button>
      <button
        type="button"
        onClick={() => onToggleAttach(node)}
        title={isAttached ? 'Quitar del contexto IA' : 'Adjuntar archivo al contexto IA'}
        className={`rounded p-1 transition ${
          isAttached
            ? 'text-emerald-400'
            : 'opacity-0 text-nova-muted hover:text-white group-hover:opacity-100'
        }`}
      >
        <Paperclip className="h-3 w-3" />
      </button>
    </div>
  );
};

export const CodeStudio: React.FC = () => {
  const { codeWorkspace, setCodeWorkspace, settings, showToast } = useStudioStore();
  const [selectedFile, setSelectedFile] = useState<CodeFileNode | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileDirty, setFileDirty] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<CodeFileNode[]>([]);
  const [messages, setMessages] = useState<CodeMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);

  const attachedSet = new Set(attachedFiles.map((f) => f.fullPath));

  const handleOpenFolder = async () => {
    const ws = await window.novaAPI?.code.pickWorkspace();
    if (!ws) return;
    setCodeWorkspace(ws);
    setSelectedFile(null);
    setFileContent('');
    setAttachedFiles([]);
    showToast(`Carpeta abierta (${ws.totalFiles} archivos de código).`, 'success');
  };

  const handleSelectFile = async (node: CodeFileNode) => {
    const res = await window.novaAPI?.code.readFile(node.fullPath);
    if (!res?.ok) {
      showToast(res?.error || 'No se pudo leer el archivo.', 'error');
      return;
    }
    setSelectedFile(node);
    setFileContent(res.content ?? '');
    setFileDirty(false);
  };

  const handleToggleAttach = (node: CodeFileNode) => {
    setAttachedFiles((prev) =>
      prev.some((f) => f.fullPath === node.fullPath)
        ? prev.filter((f) => f.fullPath !== node.fullPath)
        : [...prev, node]
    );
  };

  const handleSaveFile = async () => {
    if (!selectedFile || !window.novaAPI) return;
    const res = await window.novaAPI.code.writeFile(selectedFile.fullPath, fileContent);
    if (res.ok) {
      setFileDirty(false);
      showToast(`Archivo guardado: ${selectedFile.name}`, 'success');
    } else {
      showToast(res.error || 'Error guardando archivo.', 'error');
    }
  };

  const handleAskCodeAi = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text || isStreaming || !window.novaAPI) return;

    setPrompt('');
    const userMsg: CodeMessage = { id: `cu-${Date.now()}`, role: 'user', content: text };
    const assistantId = `ca-${Date.now() + 1}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }]);
    setIsStreaming(true);

    // Gather context from active file + attached files
    const contextNodes = [...attachedFiles];
    if (selectedFile && !contextNodes.some((f) => f.fullPath === selectedFile.fullPath)) {
      contextNodes.unshift(selectedFile);
    }

    const fileSnippets: string[] = [];
    for (const node of contextNodes.slice(0, 5)) {
      if (selectedFile && node.fullPath === selectedFile.fullPath) {
        fileSnippets.push(`### Archivo: ${node.relativePath}\n\`\`\`\n${fileContent.slice(0, 12000)}\n\`\`\``);
      } else {
        const readRes = await window.novaAPI.code.readFile(node.fullPath);
        if (readRes.ok && readRes.content) {
          fileSnippets.push(
            `### Archivo: ${node.relativePath}\n\`\`\`\n${readRes.content.slice(0, 8000)}\n\`\`\``
          );
        }
      }
    }

    const requestId = `code-${Date.now()}`;
    let acc = '';
    const unsub = window.novaAPI.llm.onChatStream((evt) => {
      if (evt.requestId !== requestId) return;
      if (evt.delta) {
        acc += evt.delta;
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: acc } : m)));
      }
    });

    try {
      const systemContent =
        'Eres un Ingeniero de Software Senior operando 100% offline. Responde en español con código limpio, seguro y listo para usar. Cuando propongas reemplazar un archivo completo, entrega el bloque de código completo.' +
        (fileSnippets.length > 0
          ? `\n\nCONTEXTO DEL PROYECTO LOCAL:\n\n${fileSnippets.join('\n\n')}`
          : '');

      const res = await window.novaAPI.llm.streamChat({
        requestId,
        model: settings.coderModel || settings.activeModel,
        temperature: 0.25,
        messages: [
          { role: 'system', content: systemContent },
          ...messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: text },
        ],
      });

      if (!res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `⚠️ ${res.error || 'Conecta Ollama en Modelos & GPU.'}` }
              : m
          )
        );
      }
    } finally {
      unsub();
      setIsStreaming(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-nova-bg">
      {/* Left: Local Project Tree */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-nova-border bg-nova-panel/60">
        <div className="border-b border-nova-border p-3">
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-nova-elevated px-3 py-2 text-xs font-semibold text-white transition hover:bg-nova-hover"
          >
            <FolderOpen className="h-4 w-4 text-amber-400" />
            Abrir Carpeta Local
          </button>
          {codeWorkspace.rootPath && (
            <p className="mt-2 truncate font-mono text-[10.5px] text-nova-muted" title={codeWorkspace.rootPath}>
              {codeWorkspace.rootPath}
            </p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {codeWorkspace.tree.length === 0 ? (
            <div className="p-4 text-center text-xs text-nova-muted">
              Abre cualquier proyecto de tu PC para explorar archivos y programar offline con tu IA.
            </div>
          ) : (
            codeWorkspace.tree.map((node) => (
              <FileTreeItem
                key={node.fullPath}
                node={node}
                depth={0}
                selectedPath={selectedFile?.fullPath ?? null}
                attachedPaths={attachedSet}
                onSelect={(n) => void handleSelectFile(n)}
                onToggleAttach={handleToggleAttach}
              />
            ))
          )}
        </div>
      </aside>

      {/* Center: Code Editor */}
      <section className="flex min-w-0 flex-1 flex-col border-r border-nova-border">
        <div className="flex items-center justify-between border-b border-nova-border bg-nova-panel/40 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Code2 className="h-4 w-4 text-nova-cyan" />
            <span className="truncate font-mono text-xs text-white">
              {selectedFile ? selectedFile.relativePath : 'Ningún archivo seleccionado'}
            </span>
            {fileDirty && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                Modificado
              </span>
            )}
          </div>
          {selectedFile && (
            <button
              type="button"
              disabled={!fileDirty}
              onClick={() => void handleSaveFile()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/30 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              Guardar
            </button>
          )}
        </div>

        {selectedFile ? (
          <textarea
            value={fileContent}
            onChange={(e) => {
              setFileContent(e.target.value);
              setFileDirty(true);
            }}
            spellCheck={false}
            className="flex-1 resize-none bg-[#07080d] p-4 font-mono text-[12.5px] leading-relaxed text-slate-200 focus:outline-none"
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-xs text-nova-muted">
            <FileCode2 className="mb-3 h-10 w-10 text-nova-muted/40" />
            Selecciona un archivo del panel izquierdo para verlo, editarlo o enviarlo como contexto
            al asistente de código local.
          </div>
        )}
      </section>

      {/* Right: AI Coding Assistant */}
      <aside className="flex w-[400px] shrink-0 flex-col bg-nova-panel/50">
        <div className="border-b border-nova-border px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Sparkles className="h-4 w-4 text-nova-accentHover" />
              Asistente de Código Offline
            </h2>
            <span className="font-mono text-[10.5px] text-nova-cyan">
              {settings.coderModel || settings.activeModel}
            </span>
          </div>
          {attachedFiles.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {attachedFiles.map((f) => (
                <span
                  key={f.fullPath}
                  className="inline-flex items-center gap-1 rounded-full bg-nova-elevated px-2 py-0.5 text-[10.5px] text-nova-cyan"
                >
                  {f.name}
                  <button type="button" onClick={() => handleToggleAttach(f)}>
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
          {messages.length === 0 ? (
            <div className="space-y-2 py-6">
              <p className="text-center text-xs text-nova-muted">
                El archivo abierto se envía automáticamente como contexto.
              </p>
              {CODE_QUICK_ACTIONS.map((action) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => void handleAskCodeAi(action)}
                  className="block w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-left text-xs text-nova-text transition hover:border-nova-accent"
                >
                  {action}
                </button>
              ))}
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl p-3 text-xs ${
                  m.role === 'user'
                    ? 'ml-6 bg-nova-accent/25 text-white'
                    : 'border border-nova-border bg-nova-bg/80 text-nova-text'
                }`}
              >
                {m.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{m.content}</p>
                ) : (
                  <MarkdownBlock
                    content={m.content || 'Analizando código localmente...'}
                    onApplyCode={
                      selectedFile
                        ? (code) => {
                            setFileContent(code);
                            setFileDirty(true);
                            showToast(
                              `Código insertado en ${selectedFile.name}. Pulsa Guardar para confirmar.`,
                              'info'
                            );
                          }
                        : undefined
                    }
                  />
                )}
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAskCodeAi();
          }}
          className="flex gap-2 border-t border-nova-border p-3"
        >
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Pregunta, depura o genera código..."
            className="min-w-0 flex-1 rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white placeholder:text-nova-muted/60 focus:border-nova-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={!prompt.trim() || isStreaming}
            className="flex items-center justify-center rounded-xl bg-nova-accent px-3 py-2 text-white transition hover:bg-nova-accentHover disabled:opacity-40"
          >
            {isStreaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </aside>
    </div>
  );
};
