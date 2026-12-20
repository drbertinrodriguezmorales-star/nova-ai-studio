import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  ExternalLink,
  Globe,
  ImagePlus,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import type { ChatImageAttachment, ChatMessage } from '@shared/types';
import { MarkdownBlock } from '@/components/MarkdownBlock';
import { useStudioStore } from '@/store/useStudioStore';

const MARKETING_STARTERS = [
  {
    label: 'Guion Reel Viral 30s',
    prompt:
      'Crea un guion de video vertical de 30 segundos (Reels/TikTok) con un gancho poderoso en los primeros 3 segundos, desarrollo dinámico con 3 puntos clave y una llamada a la acción irresistible.',
  },
  {
    label: '10 Hooks Irresistibles',
    prompt:
      'Dame 10 ideas de ganchos (hooks) de alto impacto psicológico para empezar videos cortos de marketing y detener el scroll en redes sociales.',
  },
  {
    label: 'Analizar mi Imagen/Producto',
    prompt:
      'Analiza la imagen adjunta como director creativo de marketing: dime qué mejorar visualmente y redacta 3 anuncios persuasivos para vender este producto o servicio.',
  },
  {
    label: 'Tendencias Actuales (Modo Web)',
    prompt:
      'Busca tendencias actuales de marketing en video corto para Reels y TikTok este año y dame 5 ideas prácticas para aplicar esta semana.',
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
    setConversationUseWeb,
    appendMessage,
    updateMessageContent,
    settings,
    docs,
    showToast,
  } = useStudioStore();

  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const activeReqIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConv =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0] ?? null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, isStreaming]);

  const handlePickImages = async () => {
    if (!window.novaAPI) return;
    const picked = await window.novaAPI.llm.pickChatImages();
    if (picked.length > 0) {
      setPendingImages((prev) => [...prev, ...picked].slice(0, 4));
      showToast(`${picked.length} imagen(es) adjunta(s) para Visión IA.`, 'info');
    }
  };

  const handleDropImages = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!window.novaAPI) return;
    const files = Array.from(e.dataTransfer.files) as Array<File & { path?: string }>;
    const imgPaths = files
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name) && f.path)
      .map((f) => f.path as string);
    if (imgPaths.length === 0) return;

    const loaded: ChatImageAttachment[] = [];
    for (const p of imgPaths.slice(0, 4)) {
      const att = await window.novaAPI.llm.readImageAsAttachment(p);
      if (att) loaded.push(att);
    }
    if (loaded.length > 0) {
      setPendingImages((prev) => [...prev, ...loaded].slice(0, 4));
      showToast(`${loaded.length} imagen(es) adjunta(s).`, 'info');
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if ((!text && pendingImages.length === 0) || isStreaming || !window.novaAPI) return;

    const convId = activeConv ? activeConv.id : createConversation('marketing');
    const targetConv = useStudioStore.getState().conversations.find((c) => c.id === convId)!;
    const imagesToSend = [...pendingImages];

    setInput('');
    setPendingImages([]);

    const finalUserText = text || 'Analiza esta imagen en detalle desde un punto de vista de marketing.';

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: finalUserText,
      createdAt: Date.now(),
      images: imagesToSend.length > 0 ? imagesToSend : undefined,
    };
    appendMessage(convId, userMsg);

    const assistantMsgId = `a-${Date.now() + 1}`;
    appendMessage(convId, {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      model: imagesToSend.length > 0 ? settings.visionModel : settings.activeModel,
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
        ...targetConv.messages.slice(-12).map((m) => ({
          role: m.role,
          content: m.content,
          images: m.images?.map((img) => ({ base64: img.base64, mimeType: img.mimeType })),
        })),
        {
          role: 'user' as const,
          content: finalUserText,
          images:
            imagesToSend.length > 0
              ? imagesToSend.map((img) => ({ base64: img.base64, mimeType: img.mimeType }))
              : undefined,
        },
      ];

      const res = await window.novaAPI.llm.streamChat({
        requestId,
        messages: historyPayload,
        model: imagesToSend.length > 0 ? settings.visionModel : settings.activeModel,
        useRag: targetConv.useRag && docs.length > 0,
        ragQuery: finalUserText,
        useWeb: Boolean(targetConv.useWeb),
        webQuery: finalUserText,
      });

      if (!res.ok) {
        const errText =
          res.error ||
          'No se pudo conectar con tu IA local. Abre "Modelos & GPU" para iniciar Ollama y descargar un modelo.';
        updateMessageContent(convId, assistantMsgId, `⚠️ ${errText}`, {
          model: res.modelUsed,
        });
        showToast('Motor de IA local no conectado o modelo de visión no instalado', 'warning');
      } else {
        updateMessageContent(convId, assistantMsgId, res.fullText || accumulated, {
          model: res.modelUsed,
          citations: res.citations,
          webSources: res.webSources,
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
    <div
      className="flex h-full min-h-0 flex-1 overflow-hidden bg-nova-bg"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDropImages(e)}
    >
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
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-nova-border bg-nova-panel/40 px-5 py-3">
          <div>
            <h1 className="text-sm font-bold text-white">
              {activeConv?.title || 'Chat & Estrategia de Marketing'}
            </h1>
            <p className="text-[11px] text-nova-muted">
              Chat: <span className="font-mono text-nova-cyan">{settings.activeModel}</span> ·
              Visión: <span className="font-mono text-nova-accentHover">{settings.visionModel}</span>
            </p>
          </div>

          {activeConv && (
            <div className="flex items-center gap-2">
              {/* Optional Web Mode Toggle */}
              <button
                type="button"
                onClick={() => {
                  const nextVal = !activeConv.useWeb;
                  setConversationUseWeb(activeConv.id, nextVal);
                  showToast(
                    nextVal
                      ? 'Modo Web activado: ahora puede buscar en internet y leer URLs pegadas.'
                      : 'Modo 100% Offline activado: sin conexión externa.',
                    'info'
                  );
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  activeConv.useWeb
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-nova-border bg-nova-elevated/70 text-nova-muted hover:text-white'
                }`}
                title="Activa para buscar tendencias en internet o analizar enlaces https://..."
              >
                {activeConv.useWeb ? (
                  <>
                    <Globe className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Web Online: ON</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>100% Offline</span>
                  </>
                )}
              </button>

              {/* Local RAG Docs Toggle */}
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-nova-border bg-nova-elevated/70 px-3 py-1.5 text-xs text-nova-text">
                <BookOpen className="h-3.5 w-3.5 text-nova-cyan" />
                <span>Docs ({docs.length})</span>
                <input
                  type="checkbox"
                  checked={activeConv.useRag}
                  onChange={(e) => setConversationUseRag(activeConv.id, e.target.checked)}
                  className="accent-nova-accent"
                />
              </label>
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {!activeConv || activeConv.messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-8 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-nova-accent/25 to-nova-cyan/20 text-nova-accentHover ring-1 ring-nova-accent/30">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-bold text-white">
                Asistente IA Local · Visión · Modo Web Opcional
              </h2>
              <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-nova-muted">
                Trabaja 100% sin internet con tus documentos y fotos de productos, o enciende el
                interruptor <strong>Web Online</strong> cuando quieras investigar tendencias o pegar
                un enlace <code>https://...</code> para analizarlo.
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
                    {msg.images && msg.images.length > 0 && (
                      <div className="mb-2.5 flex flex-wrap gap-2">
                        {msg.images.map((img) => (
                          <img
                            key={img.id}
                            src={`data:${img.mimeType};base64,${img.base64}`}
                            alt={img.name}
                            className="h-28 max-w-[180px] rounded-xl border border-white/20 object-cover"
                          />
                        ))}
                      </div>
                    )}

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
                            {activeConv.useWeb
                              ? 'Buscando en web y procesando en tu GPU NVIDIA...'
                              : 'Pensando localmente en tu GPU...'}
                          </span>
                        )}

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-nova-border/70 pt-2">
                            <span className="text-[10px] font-semibold uppercase text-nova-muted">
                              Documentos:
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

                        {msg.webSources && msg.webSources.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-nova-border/70 pt-2">
                            <span className="text-[10px] font-semibold uppercase text-emerald-400">
                              Fuentes Web:
                            </span>
                            {msg.webSources.map((ws, idx) => (
                              <button
                                key={`${ws.url}-${idx}`}
                                type="button"
                                onClick={() => void window.novaAPI?.app.openExternalUrl(ws.url)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10.5px] text-emerald-300 transition hover:bg-emerald-500/20"
                                title={ws.snippet}
                              >
                                <span className="max-w-[180px] truncate">{ws.title}</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                              </button>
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

        {/* Composer with Vision Image Picker */}
        <div className="border-t border-nova-border bg-nova-panel/60 p-4">
          <div className="mx-auto max-w-3xl space-y-2">
            {pendingImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingImages.map((img) => (
                  <div
                    key={img.id}
                    className="relative overflow-hidden rounded-xl border border-nova-accent/50 bg-nova-bg"
                  >
                    <img
                      src={`data:${img.mimeType};base64,${img.base64}`}
                      alt={img.name}
                      className="h-16 w-16 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPendingImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                      className="absolute right-0.5 top-0.5 rounded-full bg-black/80 p-0.5 text-white hover:bg-rose-500"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-end gap-2 rounded-2xl border border-nova-border bg-nova-bg p-2 focus-within:border-nova-accent"
            >
              <button
                type="button"
                onClick={() => void handlePickImages()}
                title="Adjuntar imagen/foto para Visión IA local"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-nova-muted transition hover:bg-nova-hover hover:text-nova-cyan"
              >
                <ImagePlus className="h-5 w-5" />
              </button>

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
                placeholder={
                  activeConv?.useWeb
                    ? 'Pregunta sobre tendencias actuales, pega una URL https://... o adjunta una foto...'
                    : 'Escribe tu mensaje, adjunta una foto de tu producto o pregunta sobre tus documentos...'
                }
                className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-1.5 py-1.5 text-sm text-white placeholder:text-nova-muted/60 focus:outline-none"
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
                  disabled={!input.trim() && pendingImages.length === 0}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-nova-accent text-white transition hover:bg-nova-accentHover disabled:opacity-35"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      </section>
    </div>
  );
};
