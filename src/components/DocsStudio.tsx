import React, { useState } from 'react';
import {
  BookOpen,
  FileText,
  Loader2,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { RagCitation } from '@shared/types';
import { useStudioStore } from '@/store/useStudioStore';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DocsStudio: React.FC = () => {
  const { docs, setDocs, refreshDocs, showToast } = useStudioStore();
  const [isImporting, setIsImporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RagCitation[]>([]);

  const handleImport = async () => {
    if (!window.novaAPI) return;
    setIsImporting(true);
    try {
      const res = await window.novaAPI.docs.pickAndImport();
      await refreshDocs();
      if (res.imported.length > 0) {
        showToast(`${res.imported.length} documento(s) indexado(s) localmente.`, 'success');
      }
      if (res.errors.length > 0) {
        showToast(
          `No se pudo leer ${res.errors[0].file}: ${res.errors[0].error}`,
          'warning'
        );
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!window.novaAPI) return;
    const files = Array.from(e.dataTransfer.files) as Array<File & { path?: string }>;
    const paths = files.map((f) => f.path).filter((p): p is string => Boolean(p));
    if (paths.length === 0) return;

    setIsImporting(true);
    try {
      const res = await window.novaAPI.docs.importPaths(paths);
      await refreshDocs();
      if (res.imported.length > 0) {
        showToast(`${res.imported.length} documento(s) indexado(s) offline.`, 'success');
      }
      if (res.errors.length > 0) {
        showToast(`Error en ${res.errors[0].file}: ${res.errors[0].error}`, 'warning');
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handleRemove = async (docId: string) => {
    if (!window.novaAPI) return;
    const remaining = await window.novaAPI.docs.remove(docId);
    setDocs(remaining);
    showToast('Documento eliminado de la base local.', 'info');
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() || !window.novaAPI) return;
    const hits = await window.novaAPI.docs.query(searchQuery.trim(), 5);
    setSearchResults(hits);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-nova-bg">
      <header className="flex items-center justify-between border-b border-nova-border bg-nova-panel/40 px-6 py-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-bold text-white">
            <BookOpen className="h-5 w-5 text-nova-cyan" />
            Base de Conocimiento Offline (RAG Local)
          </h1>
          <p className="mt-0.5 text-xs text-nova-muted">
            Carga tus PDF, Word (.docx), TXT, Markdown o catálogos. La IA los consulta 100% en tu PC
            tanto en Chat como al crear videos de marketing.
          </p>
        </div>

        <button
          type="button"
          disabled={isImporting}
          onClick={() => void handleImport()}
          className="inline-flex items-center gap-2 rounded-xl bg-nova-accent px-4 py-2 text-xs font-bold text-white transition hover:bg-nova-accentHover disabled:opacity-50"
        >
          {isImporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          Importar Documentos
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-3">
        {/* Left 2 cols: Dropzone & Indexed Docs */}
        <div className="space-y-4 lg:col-span-2">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => void handleDrop(e)}
            className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-nova-border bg-nova-panel/60 px-6 py-7 text-center transition hover:border-nova-cyan/60"
          >
            <Upload className="mb-2 h-6 w-6 text-nova-cyan" />
            <p className="text-xs font-semibold text-white">
              Arrastra aquí tus PDF, DOCX, TXT, MD, CSV o JSON
            </p>
            <p className="mt-1 text-[11px] text-nova-muted">
              Todo el texto se indexa localmente en tu disco. Ningún archivo sale de tu computadora.
            </p>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-nova-muted">
              Documentos Indexados ({docs.length})
            </h2>

            {docs.length === 0 ? (
              <div className="rounded-2xl border border-nova-border bg-nova-panel/40 p-8 text-center text-xs text-nova-muted">
                Aún no has cargado documentos. Agrega tu catálogo de servicios, brochures, notas o
                PDFs para que tu IA responda y redacte guiones con tu propia información.
              </div>
            ) : (
              docs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-nova-border bg-nova-panel p-4"
                >
                  <div className="flex min-w-0 gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-nova-elevated text-nova-cyan">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">
                          {doc.name}
                        </span>
                        <span className="rounded bg-nova-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase text-nova-muted">
                          {doc.extension}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-nova-muted">{doc.preview}...</p>
                      <div className="mt-2 flex gap-3 text-[10.5px] text-nova-muted/80">
                        <span>{formatBytes(doc.sizeBytes)}</span>
                        <span>{doc.charCount.toLocaleString()} caracteres</span>
                        <span className="text-emerald-400">{doc.chunkCount} fragmentos listos</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemove(doc.id)}
                    className="rounded-lg p-1.5 text-nova-muted transition hover:bg-nova-hover hover:text-rose-400"
                    title="Eliminar del índice local"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right col: Instant Local Semantic/BM25 Tester */}
        <div className="flex flex-col rounded-2xl border border-nova-border bg-nova-panel p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-nova-cyan">
            Probar Búsqueda Local
          </h2>
          <p className="mt-1 text-[11px] text-nova-muted">
            Verifica qué fragmentos exactos recupera tu motor RAG offline antes de preguntar en el
            chat.
          </p>

          <form onSubmit={(e) => void handleSearch(e)} className="mt-3 flex gap-1.5">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar palabra o tema..."
              className="min-w-0 flex-1 rounded-xl border border-nova-border bg-nova-bg px-3 py-2 text-xs text-white placeholder:text-nova-muted/60 focus:border-nova-cyan focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-nova-elevated px-3 py-2 text-nova-cyan transition hover:bg-nova-hover"
            >
              <Search className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto">
            {searchResults.length === 0 ? (
              <p className="text-xs text-nova-muted/80">
                Los fragmentos coincidentes aparecerán aquí.
              </p>
            ) : (
              searchResults.map((hit, i) => (
                <div
                  key={`${hit.docId}-${hit.chunkIndex}-${i}`}
                  className="rounded-xl border border-nova-border/70 bg-nova-bg/80 p-3"
                >
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="truncate font-semibold text-nova-cyan">{hit.docName}</span>
                    <span className="font-mono text-emerald-400">score {hit.score}</span>
                  </div>
                  <p className="mt-1.5 line-clamp-5 text-[11.5px] leading-relaxed text-nova-text/90">
                    {hit.snippet}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
