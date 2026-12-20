import React, { useState } from 'react';
import { Check, Save, Settings } from 'lucide-react';
import type { LlmProviderMode, WhisperModelId } from '@shared/types';
import { useStudioStore } from '@/store/useStudioStore';

export const SettingsStudio: React.FC = () => {
  const { settings, updateSettings, refreshOllama, showToast } = useStudioStore();
  const [draft, setDraft] = useState(settings);
  const [savedFlag, setSavedFlag] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings(draft);
    await refreshOllama();
    setSavedFlag(true);
    showToast('Ajustes guardados localmente.', 'success');
    setTimeout(() => setSavedFlag(false), 2000);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-nova-bg">
      <header className="border-b border-nova-border bg-nova-panel/40 px-6 py-4">
        <h1 className="flex items-center gap-2 text-base font-bold text-white">
          <Settings className="h-5 w-5 text-nova-cyan" />
          Ajustes de NovaAI Studio
        </h1>
        <p className="mt-0.5 text-xs text-nova-muted">
          Configura el motor de inferencia local (Ollama o servidor compatible LM Studio /
          llama.cpp), Whisper y comportamiento del asistente.
        </p>
      </header>

      <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          {/* Provider */}
          <div className="space-y-3 rounded-2xl border border-nova-border bg-nova-panel p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
              Motor de Modelos Locales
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
              <div>
                <label className="text-xs font-medium text-nova-muted">URL local de Ollama</label>
                <input
                  value={draft.ollamaUrl}
                  onChange={(e) => setDraft({ ...draft, ollamaUrl: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-nova-border bg-nova-bg px-3 py-2 font-mono text-xs text-white focus:border-nova-accent focus:outline-none"
                />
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
              {savedFlag ? 'Guardado' : 'Guardar Ajustes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
