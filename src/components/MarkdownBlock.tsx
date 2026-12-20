import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownBlockProps {
  content: string;
  onApplyCode?: (code: string, lang: string) => void;
}

interface ParsedSegment {
  type: 'text' | 'code';
  content: string;
  lang?: string;
}

function splitMarkdownSegments(raw: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', content: raw.slice(lastIndex, match.index) });
    }
    segments.push({
      type: 'code',
      lang: match[1] || 'text',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    segments.push({ type: 'text', content: raw.slice(lastIndex) });
  }
  return segments;
}

function renderInlineFormatting(line: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded bg-nova-bg/90 px-1.5 py-0.5 font-mono text-[12px] text-nova-cyan"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const CodeFence: React.FC<{
  lang: string;
  code: string;
  onApplyCode?: (code: string, lang: string) => void;
}> = ({ lang, code, onApplyCode }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-nova-border bg-[#07080d]">
      <div className="flex items-center justify-between border-b border-nova-border/80 bg-nova-panel px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wider text-nova-muted">
          {lang || 'código'}
        </span>
        <div className="flex items-center gap-1.5">
          {onApplyCode && (
            <button
              type="button"
              onClick={() => onApplyCode(code, lang)}
              className="rounded-md bg-nova-accent/20 px-2 py-0.5 text-[11px] font-medium text-nova-accentHover transition hover:bg-nova-accent/35"
            >
              Aplicar al archivo
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-nova-muted transition hover:bg-nova-hover hover:text-white"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-400">Copiado</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copiar</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const MarkdownBlock: React.FC<MarkdownBlockProps> = ({ content, onApplyCode }) => {
  const segments = splitMarkdownSegments(content);

  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed text-nova-text/95">
      {segments.map((seg, i) => {
        if (seg.type === 'code') {
          return (
            <CodeFence
              key={i}
              lang={seg.lang || 'text'}
              code={seg.content}
              onApplyCode={onApplyCode}
            />
          );
        }

        const lines = seg.content.split('\n');
        return (
          <div key={i} className="space-y-1">
            {lines.map((line, lineIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lineIdx} className="h-1.5" />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lineIdx} className="pt-1.5 text-sm font-semibold text-white">
                    {renderInlineFormatting(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lineIdx} className="pt-2 text-[15px] font-bold text-white">
                    {renderInlineFormatting(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={lineIdx} className="pt-2 text-base font-bold text-white">
                    {renderInlineFormatting(trimmed.slice(2))}
                  </h2>
                );
              }
              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={lineIdx} className="flex gap-2 pl-1">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-nova-accentHover" />
                    <span>{renderInlineFormatting(trimmed.replace(/^[-*•]\s+/, ''))}</span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const num = trimmed.match(/^(\d+\.)\s+/)?.[1] ?? '';
                return (
                  <div key={lineIdx} className="flex gap-2 pl-1">
                    <span className="shrink-0 font-semibold text-nova-cyan">{num}</span>
                    <span>{renderInlineFormatting(trimmed.replace(/^\d+\.\s+/, ''))}</span>
                  </div>
                );
              }
              return <p key={lineIdx}>{renderInlineFormatting(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
};
