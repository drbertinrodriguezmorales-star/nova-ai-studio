import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import type { ChatMessage } from '@shared/types';
import { MarkdownBlock } from '@/components/MarkdownBlock';
import { useStudioStore } from '@/store/useStudioStore';

const MARKETING_STARTERS = [
  {
    label: 'Guion Reel Viral 30s',
    prompt:
      'Crea un guion de video vertical de 30 segundos (Reels/TikTok) con un gancho poderoso en los primeros 3 segundos, desarrollo dinámico con 3 puntos clave y una llamada a la acción irresistible. Pregúntame o usa mis documentos cargados.',
  },
  {
    label: '10 Hooks Irresistibles',
    prompt:
      'Dame 10 ideas de ganchos (hooks) de alto impacto psicológico para empezar videos cortos de marketing y detener el scroll en redes sociales.',
  },
  {
    label: 'Anuncio Venta Directa',
    prompt:
      'Redacta un anuncio de venta directa (estructura Problema → Agitación → Solución → Prueba → CTA) para Instagram y Facebook Ads.',
  },
  {
    label: 'Resumir mis Documentos',
    prompt:
      'Resume los puntos más importantes y propuestas de valor de los documentos que tengo cargados en mi base de conocimiento local.',
  },
];

export const ChatStudio: React.FC = () => {
  const {
    conversations,
    activeConversationId,
    createConversation,
    selectConversation,
    deleteConversation,
    setConversationUseRag,
    appendMessage,
    updateMessageContent,
    settings,
    docs,
    showToast,
  } = useStudioStore();

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const activeReqIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConv =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0] ?? null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, isStreaming]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || isStreaming || !window.novaAPI) return;

    const convId = activeConv ? activeConv.id : createConversation('marketing');
    const targetConv = useStudioStore.getState().conversations.find((c) => c.id === convId)!;

    setInput('');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    appendMessage(convId, userMsg);

    const assistantMsgId = `a-${Date.now() + 1}`;
    appendMessage(convId, {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      model: settings.activeModel,
    });

    const requestId = `chat-${Date.now()}`;
    activeReqIdRef.current = requestId;
    setIsStreaming(true);

    let accumulated = '';
    const unsub = window.novaAPI.llm.onChatStream((evt) => {
      if (evt.requestId !== requestId) return;
      if (evt.delta) {
        accumulated += evt.delta;
        updateMessageContent(convId, assistantMsgId, accumulated);
      }
    });

    try {
      const historyPayload = [
        { role: 'system' as const, content: settings.systemPrompt },
        ...targetConv.messages.slice(-14).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        { role: 'user' as const, content: text },
      ];

      const res = await window.novaAPI.llm.streamChat({
        requestId,
        messages: historyPayload,
        model: settings.activeModel,
        useRag: targetConv.useRag && docs.length > 0,
        ragQuery: text,
      });

      if (!res.ok) {
        const errText =
          res.error ||
          'No se pudo conectar con tu IA local. Abre "Modelos & GPU" para iniciar Ollama y descargar un modelo.';
        updateMessageContent(convId, assistantMsgId, `⚠️ ${errText}`, {
          model: res.modelUsed,
        });
        showToast('Motor de IA local no conectado', 'warning');
      } else {
        updateMessageContent(convId, assistantMsgId, res.fullText || accumulated, {
          model: res.modelUsed,
          citations: res.citations,
        });
      }
    } finally {
      unsub();
      activeReqIdRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleStop = () => {
    if (activeReqIdRef.current) {
      void window.novaAPI?.llm.abortStream(activeReqIdRef.current);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-nova-bg">
      {/* Conversations History Rail */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-nova-border bg-nova-panel/60 p-3">
        <button
          type="button"
          onClick={() => createConversation('marketing')}
          className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-nova-accent px-3 py-2 text-xs font-bold text-white transition hover:bg-nova-accentHover"
        >
          <MessageSquarePlus className="h-4 w-4" />
          Nueva Conversación
        </button>

        <div className="flex-1 space-y-1 overflow-y-auto">
          {conversations.map((conv) => {
            const selected = conv.id === activeConv?.id;
            return (
              <div
                key={conv.id}
                onClick={() => selectConversation(conv.id)}
                className={`group flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                  selected
                    ? 'bg-nova-elevated text-white ring-1 ring-nova-accent/40'
                    : 'text-nova-muted hover:bg-nova-hover hover:text-white'
                }`}
              >
                <span className="truncate font-medium">{conv.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteConversation(conv.id);
                  }}
                  className="ml-1 hidden rounded p-1 text-nova-muted hover:text-rose-400 group-hover:block"
                  title="Eliminar chat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Chat Canvas */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-nova-border bg-nova-panel/40 px-5 py-3">
          <div>
            <h1 className="text-sm font-bold text-white">
              {activeConv?.title || 'Chat & Estrategia de Marketing Offline'}
            </h1>
            <p className="text-[11px] text-nova-muted">
              Modelo activo: <span className="font-mono text-nova-cyan">{settings.activeModel}</span>{' '}
              · 100% privado en tu PC
            </p>
          </div>

          {activeConv && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-nova-border bg-nova-elevated/70 px-3 py-1.5 text-xs text-nova-text">
              <BookOpen className="h-3.5 w-3.5 text-nova-cyan" />
              <span>Usar Documentos ({docs.length})</span>
              <input
                type="checkbox"
                checked={activeConv.useRag}
                onChange={(e) => setConversationUseRag(activeConv.id, e.target.checked)}
                className="accent-nova-accent"
              />
            </label>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {!activeConv || activeConv.messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-10 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-nova-accent/25 to-nova-cyan/20 text-nova-accentHover ring-1 ring-nova-accent/30">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-bold text-white">Asistente IA Local & Marketing</h2>
              <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-nova-muted">
                Chatea sin internet, crea guiones de video irresistibles, analiza tus documentos
                locales y resuelve cualquier duda directamente en tu GPU NVIDIA.
              </p>

              <div className="mt-6 grid w-full grid-cols-2 gap-2.5">
                {MARKETING_STARTERS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => void handleSend(s.prompt)}
                    className="rounded-xl border border-nova-border bg-nova-panel p-3.5 text-left transition hover:border-nova-accent/60 hover:bg-nova-elevated"
                  >
                    <div className="text-xs font-bold text-white">{s.label}</div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-nova-muted">{s.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {activeConv.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role !== 'user' && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-nova-accent/20 text-nova-accentHover">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-nova-accent text-white'
                        : 'border border-nova-border bg-nova-panel text-nova-text'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
                        {msg.content}
                      </p>
                    ) : (
                      <>
                        {msg.content ? (
                          <MarkdownBlock content={msg.content} />
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-nova-muted">
                            <span className="h-2 w-2 animate-pulse rounded-full bg-nova-cyan" />
                            Pensando localmente...
                          </span>
                        )}

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-nova-border/70 pt-2">
                            <span className="text-[10px] font-semibold uppercase text-nova-muted">
                              Fuentes locales:
                            </span>
                            {msg.citations.map((c, idx) => (
                              <span
                                key={`${c.docId}-${idx}`}
                                className="rounded-md bg-nova-elevated px-2 py-0.5 text-[10.5px] text-nova-cyan"
                                title={c.snippet}
                              >
                                {c.docName} (#{c.chunkIndex + 1})
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-nova-elevated text-nova-muted">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-nova-border bg-nova-panel/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-nova-border bg-nova-bg p-2 focus-within:border-nova-accent"
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Escribe tu mensaje, pide un guion de video o pregunta sobre tus documentos... (Enter para enviar)"
              className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-2.5 py-1.5 text-sm text-white placeholder:text-nova-muted/60 focus:outline-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300 transition hover:bg-rose-500/30"
                title="Detener generación"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-nova-accent text-white transition hover:bg-nova-accentHover disabled:opacity-35"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>
      </section>
    </div>
  );
};
