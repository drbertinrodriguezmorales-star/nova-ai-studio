import React, { useState } from 'react';
import { Check, Image as ImageIcon, Palette, Save, Settings, Trash2 } from 'lucide-react';
import type { LlmProviderMode, LogoCorner, WhisperModelId } from '@shared/types';
import { useStudioStore } from '@/store/useStudioStore';

function toNovaMediaUrl(filePath: string): string {
  return `nova-media://local?path=${encodeURIComponent(filePath)}`;
}

export const SettingsStudio: React.FC = () => {
  const { settings, updateSettings, refreshOllama, showToast } = useStudioStore();
  const [draft, setDraft] = useState(settings);
  const [savedFlag, setSavedFlag] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings(draft);
    await refreshOllama();
    setSavedFlag(true);
    showToast('Ajustes y Kit de Marca guardados localmente.', 'success');
    setTimeout(() => setSavedFlag(false), 2000);
  };

  const handlePickLogo = async () => {
    const picked = await window.novaAPI?.video.pickImageFile('Seleccionar Logo PNG de tu Marca');
    if (!picked) return;
    setDraft({
      ...draft,
      brandKit: {
        ...draft.brandKit,
        enabled: true,
        logoPath: picked,
      },
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-nova-bg">
      <header className="border-b border-nova-border bg-nova-panel/40 px-6 py-4">
        <h1 className="flex items-center gap-2 text-base font-bold text-white">
          <Settings className="h-5 w-5 text-nova-cyan" />
          Ajustes y Kit de Marca — NovaAI Studio
        </h1>
        <p className="mt-0.5 text-xs text-nova-muted">
          Configura tu identidad visual (logo, colores y CTA para videos), motor local Ollama / LM
          Studio, Whisper y privacidad web.
        </p>
      </header>

      <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          {/* BRAND KIT CARD */}
          <div className="space-y-3.5 rounded-2xl border border-nova-accent/40 bg-nova-panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-nova-accentHover">
                <Palette className="h-4 w-4" />
                Kit de Marca (Aplicado automáticamente en Videos)
              </h2>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white">
                <span>Activar Marca</span>
                <input
                  type="checkbox"
                  checked={draft.brandKit.enabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      brandKit: { ...draft.brandKit, enabled: e.target.checked },
                    })
                  }
                  className="accent-nova-accent"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-nova-muted">Nombre de tu Marca / Negocio</label>
                <input
                  value={draft.brandKit.brandName}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      brandKit: { ...draft.brandKit, brandName: e.target.value },
                    })
                  }
                  placeholder="Ej: Clínica Dental / Mi Empresa"
                  className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white focus:border-nova-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-nova-muted">CTA Predeterminado al Final</label>
                <input
                  value={draft.brandKit.defaultCta}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      brandKit: { ...draft.brandKit, defaultCta: e.target.value },
                    })
                  }
                  placeholder="Ej: AGENDA TU CITA POR WHATSAPP"
                  className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white focus:border-nova-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Logo Uploader */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-nova-border bg-nova-bg/70 p-3">
              <div className="flex items-center gap-3">
                {draft.brandKit.logoPath ? (
                  <img
                    src={toNovaMediaUrl(draft.brandKit.logoPath)}
                    alt="Logo"
                    className="h-12 w-12 rounded-lg border border-nova-border bg-slate-900 object-contain p-1"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-nova-border text-nova-muted">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
                <div>
                  <p className="text-xs font-semibold text-white">
                    {draft.brandKit.logoPath
                      ? draft.brandKit.logoPath.split(/[\\/]/).pop()
                      : 'Logo PNG transparente (opcional)'}
                  </p>
                  <p className="text-[11px] text-nova-muted">
                    Se sobrepone con nitidez en la esquina elegida de cada video.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePickLogo()}
                  className="rounded-lg bg-nova-elevated px-3 py-1.5 text-xs font-semibold text-white hover:bg-nova-hover"
                >
                  {draft.brandKit.logoPath ? 'Cambiar Logo' : 'Subir Logo PNG'}
                </button>
                {draft.brandKit.logoPath && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        brandKit: { ...draft.brandKit, logoPath: null },
                      })
                    }
                    className="rounded-lg p-1.5 text-nova-muted hover:text-rose-400"
                    title="Quitar logo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="text-[11px] font-medium text-nova-muted">Esquina del Logo</label>
                <select
                  value={draft.brandKit.logoCorner}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      brandKit: { ...draft.brandKit, logoCorner: e.target.value as LogoCorner },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-nova-border bg-nova-bg px-2.5 py-1.5 text-xs text-white focus:border-nova-accent focus:outline-none"
                >
                  <option value="top-right">Superior Derecha</option>
                  <option value="top-left">Superior Izquierda</option>
                  <option value="bottom-right">Inferior Derecha</option>
                  <option value="bottom-left">Inferior Izquierda</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-nova-muted">
                  <span>Tamaño Logo</span>
                  <span className="font-mono text-white">{draft.brandKit.logoScale}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={28}
                  value={draft.brandKit.logoScale}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      brandKit: { ...draft.brandKit, logoScale: Number(e.target.value) },
                    })
                  }
                  className="mt-2 w-full accent-nova-accent"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-nova-muted">Color Acento Marca</label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={draft.brandKit.accentColor}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        brandKit: { ...draft.brandKit, accentColor: e.target.value },
                      })
                    }
                    className="h-8 w-10 cursor-pointer rounded border border-nova-border bg-nova-bg"
                  />
                  <span className="font-mono text-xs text-white">{draft.brandKit.accentColor}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Provider */}
          <div className="space-y-3 rounded-2xl border border-nova-border bg-nova-panel p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
              Motor de Modelos Locales & Privacidad Web
            </h2>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: 'ollama',
                    label: 'Ollama Local (Recomendado)',
                    sub: 'CUDA automático en NVIDIA y descargas en 1 clic',
                  },
                  {
                    id: 'openai-compatible',
                    label: 'LM Studio / llama.cpp',
                    sub: 'Cualquier servidor OpenAI local (127.0.0.1)',
                  },
                ] as Array<{ id: LlmProviderMode; label: string; sub: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, provider: opt.id })}
                  className={`rounded-xl border p-3 text-left transition ${
                    draft.provider === opt.id
                      ? 'border-nova-accent bg-nova-accent/15 text-white'
                      : 'border-nova-border bg-nova-bg text-nova-muted hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <p className="mt-0.5 text-[11px] opacity-80">{opt.sub}</p>
                </button>
              ))}
            </div>

            {draft.provider === 'ollama' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-nova-muted">URL local de Ollama</label>
                  <input
                    value={draft.ollamaUrl}
                    onChange={(e) => setDraft({ ...draft, ollamaUrl: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 font-mono text-xs text-white focus:border-nova-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-nova-muted">Modelo Visión IA</label>
                  <input
                    value={draft.visionModel}
                    onChange={(e) => setDraft({ ...draft, visionModel: e.target.value })}
                    placeholder="qwen2.5vl:7b"
                    className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 font-mono text-xs text-white focus:border-nova-accent focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <label className="text-xs font-medium text-nova-muted">
                    URL Base OpenAI-Compatible (ej. LM Studio)
                  </label>
                  <input
                    value={draft.openaiCompatibleUrl}
                    onChange={(e) => setDraft({ ...draft, openaiCompatibleUrl: e.target.value })}
                    placeholder="http://127.0.0.1:1234/v1"
                    className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 font-mono text-xs text-white focus:border-nova-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-nova-muted">
                    Nombre del modelo cargado en el servidor
                  </label>
                  <input
                    value={draft.activeModel}
                    onChange={(e) => setDraft({ ...draft, activeModel: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 font-mono text-xs text-white focus:border-nova-accent focus:outline-none"
                  />
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-center justify-between pt-1 text-xs">
              <div>
                <div className="font-medium text-white">Activar Modo Web por defecto en chats nuevos</div>
                <p className="text-[11px] text-nova-muted">
                  Déjalo desactivado para iniciar siempre 100% offline y encender la web solo cuando
                  la necesites.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.webSearchEnabledDefault}
                onChange={(e) => setDraft({ ...draft, webSearchEnabledDefault: e.target.checked })}
                className="accent-nova-accent"
              />
            </label>
          </div>

          {/* Whisper & Video */}
          <div className="space-y-3 rounded-2xl border border-nova-border bg-nova-panel p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
              Transcripción Whisper Local & Video
            </h2>

            <div>
              <label className="text-xs font-medium text-nova-muted">
                Modelo Whisper offline para subtítulos en español
              </label>
              <select
                value={draft.whisperModel}
                onChange={(e) =>
                  setDraft({ ...draft, whisperModel: e.target.value as WhisperModelId })
                }
                className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white focus:border-nova-accent focus:outline-none"
              >
                <option value="Xenova/whisper-tiny">
                  Whisper Tiny (~75 MB — Ultra rápido)
                </option>
                <option value="Xenova/whisper-base">
                  Whisper Base (~145 MB — Equilibrado, Recomendado)
                </option>
                <option value="Xenova/whisper-small">
                  Whisper Small (~460 MB — Máxima precisión en español)
                </option>
              </select>
            </div>

            <label className="flex cursor-pointer items-center justify-between pt-1 text-xs">
              <div>
                <div className="font-medium text-white">Forzar renderizado de video por CPU</div>
                <p className="text-[11px] text-nova-muted">
                  Desactiva NVIDIA NVENC y usa libx264 solo si tienes algún problema con drivers.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.forceCpuVideo}
                onChange={(e) => setDraft({ ...draft, forceCpuVideo: e.target.checked })}
                className="accent-nova-accent"
              />
            </label>
          </div>

          {/* Assistant Personality */}
          <div className="space-y-3 rounded-2xl border border-nova-border bg-nova-panel p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
              Personalidad y Creatividad del Asistente
            </h2>

            <div>
              <label className="text-xs font-medium text-nova-muted">
                Instrucción del sistema (System Prompt)
              </label>
              <textarea
                rows={3}
                value={draft.systemPrompt}
                onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
                className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white focus:border-nova-accent focus:outline-none"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <span className="text-nova-muted">Creatividad (Temperatura)</span>
                <span className="font-mono text-white">{draft.temperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.2}
                step={0.05}
                value={draft.temperature}
                onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                className="mt-1 w-full accent-nova-accent"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-nova-accent px-5 py-2.5 text-xs font-bold text-white transition hover:bg-nova-accentHover"
            >
              {savedFlag ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {savedFlag ? 'Guardado' : 'Guardar Ajustes y Marca'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
