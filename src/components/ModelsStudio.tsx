import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { RECOMMENDED_MODELS } from '@shared/constants';
import { useStudioStore } from '@/store/useStudioStore';

function formatGb(bytes: number): string {
  if (!bytes) return '—';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const ModelsStudio: React.FC = () => {
  const {
    hardware,
    ollama,
    settings,
    pullProgress,
    isPullingModel,
    refreshHardware,
    refreshOllama,
    updateSettings,
    setPullProgress,
    setIsPullingModel,
    showToast,
  } = useStudioStore();

  const [customModel, setCustomModel] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const installedNames = new Set((ollama?.models ?? []).map((m) => m.name));

  const handleRefreshAll = async () => {
    setBusyAction('refresh');
    try {
      await Promise.all([refreshHardware(), refreshOllama()]);
      showToast('Estado de GPU y modelos actualizado.', 'info');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartOllama = async () => {
    if (!window.novaAPI) return;
    setBusyAction('start');
    try {
      const res = await window.novaAPI.llm.startOllama();
      await refreshOllama();
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstallOllama = async () => {
    if (!window.novaAPI) return;
    const res = await window.novaAPI.llm.installOllamaWindows();
    showToast(res.message, 'info');
  };

  const handlePull = async (modelId: string) => {
    const clean = modelId.trim();
    if (!clean || !window.novaAPI || isPullingModel) return;
    setIsPullingModel(true);
    setPullProgress({ model: clean, status: 'Iniciando descarga...', percent: 1 });
    try {
      const res = await window.novaAPI.llm.pullModel(clean);
      await refreshOllama();
      if (res.ok) {
        showToast(`Modelo ${clean} listo para uso 100% offline.`, 'success');
        if (!ollama?.models.length) {
          await updateSettings({ activeModel: clean });
        }
      } else {
        showToast(res.error || `Error descargando ${clean}`, 'error');
      }
    } finally {
      setIsPullingModel(false);
    }
  };

  const handleDelete = async (modelName: string) => {
    if (!window.novaAPI) return;
    const res = await window.novaAPI.llm.deleteModel(modelName);
    await refreshOllama();
    if (res.ok) {
      showToast(`Modelo ${modelName} eliminado del disco.`, 'info');
    } else {
      showToast(res.error || 'No se pudo eliminar el modelo.', 'error');
    }
  };

  const vramGB = hardware ? hardware.gpu.vramTotalMB / 1024 : 0;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-nova-bg">
      <header className="flex items-center justify-between border-b border-nova-border bg-nova-panel/40 px-6 py-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-bold text-white">
            <Cpu className="h-5 w-5 text-nova-accentHover" />
            Modelos de IA Local & Aceleración NVIDIA GPU
          </h1>
          <p className="mt-0.5 text-xs text-nova-muted">
            Descarga modelos una sola vez y úsalos para siempre sin conexión a internet en tu GPU
            NVIDIA.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefreshAll()}
          disabled={busyAction === 'refresh'}
          className="inline-flex items-center gap-1.5 rounded-xl border border-nova-border bg-nova-elevated px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-nova-hover"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
          Verificar Conexión
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {/* Hardware & Ollama Status Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* NVIDIA / Hardware Card */}
          <div className="rounded-2xl border border-nova-border bg-nova-panel p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
                Hardware Detectado en tu PC
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                  hardware?.gpu.cudaAvailable
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {hardware?.gpu.cudaAvailable ? 'NVIDIA CUDA Listo' : 'Modo CPU'}
              </span>
            </div>

            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-nova-muted">Tarjeta Gráfica</span>
                <span className="font-semibold text-white">{hardware?.gpu.name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-nova-muted">VRAM Disponible / Total</span>
                <span className="font-mono text-white">
                  {vramGB > 0
                    ? `${(hardware!.gpu.vramFreeMB / 1024).toFixed(1)} GB / ${vramGB.toFixed(1)} GB`
                    : 'No detectada'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-nova-muted">Codificador de Video</span>
                <span className="font-semibold text-emerald-300">
                  {hardware?.activeVideoEncoder === 'h264_nvenc'
                    ? 'NVIDIA NVENC (Aceleración GPU)'
                    : 'CPU libx264'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-nova-muted">CPU & Memoria RAM</span>
                <span className="text-white">
                  {hardware ? `${hardware.cpuCores} núcleos · ${hardware.totalRamGB} GB RAM` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Ollama Engine Control Card */}
          <div className="rounded-2xl border border-nova-border bg-nova-panel p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-nova-accentHover">
                <Server className="h-3.5 w-3.5" />
                Motor Local Ollama
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                  ollama?.running
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {ollama?.running ? 'Activo en 127.0.0.1' : 'Detenido / No instalado'}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-nova-muted">
              {ollama?.running
                ? `Conectado a ${ollama.url} (${ollama.models.length} modelo(s) descargado(s) para uso sin internet).`
                : ollama?.installed
                  ? 'Ollama está instalado en tu PC pero el servicio está detenido. Inícialo en 1 clic:'
                  : 'Instala Ollama en Windows (1 clic) para correr modelos con aceleración NVIDIA CUDA sin configurar drivers manualmente.'}
            </p>

            <div className="mt-3.5 flex flex-wrap gap-2">
              {!ollama?.installed && (
                <button
                  type="button"
                  onClick={() => void handleInstallOllama()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-nova-accent px-3.5 py-2 text-xs font-bold text-white transition hover:bg-nova-accentHover"
                >
                  <Download className="h-3.5 w-3.5" />
                  Instalar Ollama (Windows)
                </button>
              )}
              {ollama?.installed && !ollama.running && (
                <button
                  type="button"
                  disabled={busyAction === 'start'}
                  onClick={() => void handleStartOllama()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                >
                  {busyAction === 'start' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Iniciar Servidor Local
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Download Progress Banner */}
        {pullProgress && (isPullingModel || pullProgress.done || pullProgress.error) && (
          <div className="rounded-2xl border border-nova-accent/40 bg-nova-panel p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">
                Descargando <span className="font-mono text-nova-cyan">{pullProgress.model}</span>
              </span>
              <span className="font-mono text-nova-accentHover">{pullProgress.percent}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-nova-elevated">
              <div
                className="h-full rounded-full bg-gradient-to-r from-nova-accent to-nova-cyan transition-all"
                style={{ width: `${pullProgress.percent}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-nova-muted">{pullProgress.status}</p>
          </div>
        )}

        {/* Installed Models */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-nova-muted">
            <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
            Modelos Descargados en tu PC ({ollama?.models.length ?? 0})
          </h2>

          {!ollama?.models || ollama.models.length === 0 ? (
            <div className="rounded-2xl border border-nova-border bg-nova-panel/50 p-5 text-xs text-nova-muted">
              Todavía no tienes modelos descargados. Elige uno del catálogo recomendado abajo (por
              ejemplo <code className="text-nova-cyan">qwen2.5:7b</code>) y pulsa{' '}
              <strong>Descargar Offline</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {ollama.models.map((m) => {
                const isActive = settings.activeModel === m.name;
                const isCoder = settings.coderModel === m.name;
                const isVision = settings.visionModel === m.name;
                return (
                  <div
                    key={m.name}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-nova-border bg-nova-panel p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono text-sm font-bold text-white">
                          {m.name}
                        </span>
                        <span className="rounded bg-nova-elevated px-1.5 py-0.5 text-[10px] text-nova-muted">
                          {formatGb(m.sizeBytes)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-nova-muted">
                        {[m.parameterSize, m.quantization, m.family].filter(Boolean).join(' · ') ||
                          'Listo sin internet'}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void updateSettings({ activeModel: m.name })}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                              : 'bg-nova-elevated text-nova-muted hover:text-white'
                          }`}
                        >
                          {isActive ? '✓ Principal' : 'Chat/Video'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateSettings({ coderModel: m.name })}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                            isCoder
                              ? 'bg-nova-cyan/20 text-nova-cyan ring-1 ring-nova-cyan/40'
                              : 'bg-nova-elevated text-nova-muted hover:text-white'
                          }`}
                        >
                          {isCoder ? '✓ Código' : 'Código'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateSettings({ visionModel: m.name })}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                            isVision
                              ? 'bg-fuchsia-500/20 text-fuchsia-300 ring-1 ring-fuchsia-500/40'
                              : 'bg-nova-elevated text-nova-muted hover:text-white'
                          }`}
                        >
                          {isVision ? '✓ Visión' : 'Visión'}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(m.name)}
                      className="rounded-lg p-1.5 text-nova-muted hover:bg-nova-hover hover:text-rose-400"
                      title="Eliminar del disco"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Curated Recommended Catalog */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-nova-muted">
              <Sparkles className="h-3.5 w-3.5 text-nova-accentHover" />
              Catálogo Recomendado para tu GPU NVIDIA
            </h2>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handlePull(customModel);
                setCustomModel('');
              }}
              className="flex gap-1.5"
            >
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="Otro modelo (ej: llama3.1:8b)"
                className="w-52 rounded-lg border border-nova-border bg-nova-panel px-2.5 py-1.5 text-xs text-white placeholder:text-nova-muted/60 focus:border-nova-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={!customModel.trim() || isPullingModel || !ollama?.running}
                className="rounded-lg bg-nova-elevated px-3 py-1.5 text-xs font-semibold text-white hover:bg-nova-hover disabled:opacity-40"
              >
                Descargar
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {RECOMMENDED_MODELS.map((spec) => {
              const isInstalled =
                installedNames.has(spec.id) || installedNames.has(`${spec.id}:latest`);
              const matchesGpu = hardware?.recommendedModels.includes(spec.id);

              return (
                <div
                  key={spec.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    matchesGpu
                      ? 'border-nova-accent/50 bg-nova-panel'
                      : 'border-nova-border bg-nova-panel/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{spec.name}</span>
                      <div className="flex items-center gap-1.5">
                        {matchesGpu && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-nova-accent/20 px-2 py-0.5 text-[10px] font-bold text-nova-accentHover">
                            <Zap className="h-2.5 w-2.5" /> Ideal GPU
                          </span>
                        )}
                        <span className="rounded bg-nova-elevated px-1.5 py-0.5 font-mono text-[10px] text-nova-muted">
                          {spec.sizeLabel}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-nova-muted">
                      {spec.description}
                    </p>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between">
                    <span className="font-mono text-[10.5px] text-nova-muted">
                      {spec.id} · Min {spec.vramMinGB} GB VRAM
                    </span>
                    {isInstalled ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Instalado
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!ollama?.running || isPullingModel}
                        onClick={() => void handlePull(spec.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-nova-accent px-3 py-1.5 text-xs font-bold text-white transition hover:bg-nova-accentHover disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Descargar Offline
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
