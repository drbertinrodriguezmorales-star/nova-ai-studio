import React from 'react';
import {
  BookOpen,
  Code2,
  Cpu,
  Film,
  MessageSquareText,
  Settings,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type { StudioSection } from '@shared/types';
import { useStudioStore } from '@/store/useStudioStore';

const NAV_ITEMS: Array<{
  id: StudioSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'video',
    label: 'Director Video IA',
    subtitle: 'Edición & Marketing',
    icon: Film,
  },
  {
    id: 'chat',
    label: 'Chat & Marketing',
    subtitle: 'Guiones, hooks y chat',
    icon: MessageSquareText,
  },
  {
    id: 'docs',
    label: 'Documentos RAG',
    subtitle: 'PDF, Word y notas',
    icon: BookOpen,
  },
  {
    id: 'code',
    label: 'Asistente Código',
    subtitle: 'Proyectos locales',
    icon: Code2,
  },
  {
    id: 'models',
    label: 'Modelos & GPU',
    subtitle: 'Ollama + NVIDIA CUDA',
    icon: Cpu,
  },
  {
    id: 'settings',
    label: 'Ajustes',
    subtitle: 'Motor y preferencias',
    icon: Settings,
  },
];

export const Sidebar: React.FC = () => {
  const { section, setSection, hardware, ollama, settings, docs } = useStudioStore();

  const isLlmReady =
    settings.provider === 'openai-compatible' ||
    Boolean(ollama?.running && (ollama.models?.length ?? 0) > 0);

  return (
    <aside className="flex w-60 shrink-0 flex-col justify-between border-r border-nova-border bg-nova-panel p-3">
      {/* Brand Header */}
      <div>
        <div className="mb-5 flex items-center gap-2.5 px-1.5 pt-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-nova-accent via-indigo-500 to-nova-cyan text-white shadow-lg shadow-nova-accent/25">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold tracking-tight text-white">
                NovaAI Studio
              </span>
            </div>
            <div className="flex items-center gap-1 text-[10.5px] font-medium text-emerald-400">
              <WifiOff className="h-2.5 w-2.5" />
              <span>100% Offline Local</span>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-gradient-to-r from-nova-accent/20 to-nova-cyan/10 text-white ring-1 ring-nova-accent/40'
                    : 'text-nova-muted hover:bg-nova-hover hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-nova-accentHover' : 'text-nova-muted group-hover:text-white'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold">{item.label}</span>
                    {item.id === 'docs' && docs.length > 0 && (
                      <span className="rounded-full bg-nova-elevated px-1.5 py-0.2 text-[10px] font-medium text-nova-cyan">
                        {docs.length}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10.5px] text-nova-muted/80">{item.subtitle}</p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Hardware & Local AI Status Card */}
      <div className="space-y-2 border-t border-nova-border pt-3">
        <button
          type="button"
          onClick={() => setSection('models')}
          className="w-full rounded-xl border border-nova-border bg-nova-elevated/80 p-2.5 text-left transition hover:border-nova-accent/40 hover:bg-nova-hover"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-nova-muted">
              Motor IA Local
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                isLlmReady
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLlmReady ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {isLlmReady ? 'Listo' : 'Configurar'}
            </span>
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-white/90">
            {isLlmReady
              ? settings.activeModel
              : ollama?.running
                ? 'Descarga un modelo IA'
                : 'Conectar Ollama'}
          </p>
        </button>

        <div className="rounded-xl border border-nova-border/70 bg-nova-bg/70 px-2.5 py-2">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-medium text-nova-muted">GPU / Video</span>
            <span
              className={`font-semibold ${
                hardware?.gpu.cudaAvailable ? 'text-emerald-400' : 'text-nova-cyan'
              }`}
            >
              {hardware?.nvencAvailable ? 'NVIDIA NVENC' : hardware?.gpu.vendor || 'Detectando...'}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-white/80">
            {hardware?.gpu.name || 'Analizando hardware...'}
          </p>
          {hardware && hardware.gpu.vramTotalMB > 0 && (
            <p className="text-[10px] text-nova-muted">
              VRAM: {(hardware.gpu.vramTotalMB / 1024).toFixed(1)} GB · RAM: {hardware.totalRamGB} GB
            </p>
          )}
        </div>
      </div>
    </aside>
  );
};
