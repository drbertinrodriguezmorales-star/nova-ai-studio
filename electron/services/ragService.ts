import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { KnowledgeDoc, RagCitation } from '../../shared/types';
import { getDataRoot } from './storageService';

interface StoredChunk {
  docId: string;
  docName: string;
  chunkIndex: number;
  text: string;
  tokens: string[];
}

interface KnowledgeIndexFile {
  docs: KnowledgeDoc[];
  chunks: StoredChunk[];
}

const STOPWORDS = new Set([
  'de', 'la', 'que', 'el', 'en', 'y', 'a', 'los', 'del', 'se', 'las', 'por', 'un', 'para',
  'con', 'no', 'una', 'su', 'al', 'lo', 'como', 'mas', 'pero', 'sus', 'le', 'ya', 'o',
  'este', 'si', 'porque', 'esta', 'entre', 'cuando', 'muy', 'sin', 'sobre', 'tambien',
  'me', 'hasta', 'hay', 'donde', 'quien', 'desde', 'todo', 'nos', 'durante', 'todos',
  'uno', 'les', 'ni', 'contra', 'otros', 'ese', 'eso', 'ante', 'ellos', 'e', 'esto',
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were', 'have',
  'has', 'not', 'but', 'you', 'your', 'can', 'will', 'about', 'into', 'than',
]);

function getIndexPath(): string {
  const dir = path.join(getDataRoot(), 'knowledge');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'index.json');
}

function loadIndex(): KnowledgeIndexFile {
  try {
    const idxPath = getIndexPath();
    if (!fs.existsSync(idxPath)) {
      return { docs: [], chunks: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) as Partial<KnowledgeIndexFile>;
    return {
      docs: Array.isArray(parsed.docs) ? parsed.docs : [],
      chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
    };
  } catch {
    return { docs: [], chunks: [] };
  }
}

function saveIndex(data: KnowledgeIndexFile): void {
  fs.writeFileSync(getIndexPath(), JSON.stringify(data), 'utf-8');
}

function normalizeAndTokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function splitIntoChunks(text: string, chunkSize = 950, overlap = 160): string[] {
  const clean = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(clean.length, cursor + chunkSize);
    if (end < clean.length) {
      const breakIdx = Math.max(
        clean.lastIndexOf('\n\n', end),
        clean.lastIndexOf('. ', end),
        clean.lastIndexOf('\n', end)
      );
      if (breakIdx > cursor + Math.floor(chunkSize * 0.55)) {
        end = breakIdx + 1;
      }
    }
    const slice = clean.slice(cursor, end).trim();
    if (slice) chunks.push(slice);
    if (end >= clean.length) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }
  return chunks;
}

async function extractTextFromFile(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.pdf') {
    // Use internal pdf-parse implementation to avoid pdf-parse's root test-file side effect
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
      buf: Buffer
    ) => Promise<{ text: string }>;
    const buffer = fs.readFileSync(filePath);
    const result = await pdfParse(buffer);
    return result.text || '';
  }

  if (ext === '.docx') {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mammoth = require('mammoth') as {
      extractRawText: (opts: { path: string }) => Promise<{ value: string }>;
    };
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  }

  // Plain text, Markdown, JSON, CSV, code, subtitles
  return fs.readFileSync(filePath, 'utf-8');
}

export function listKnowledgeDocs(): KnowledgeDoc[] {
  return loadIndex().docs;
}

export async function ingestDocument(
  filePath: string
): Promise<{ ok: boolean; doc?: KnowledgeDoc; error?: string }> {
  try {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: 'El archivo no existe en disco.' };
    }
    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const rawText = await extractTextFromFile(filePath);
    const cleanedText = rawText.replace(/\u0000/g, '').trim();

    if (!cleanedText) {
      return {
        ok: false,
        error: 'No se encontró texto legible en el documento (si es un PDF escaneado como imagen, necesita OCR).',
      };
    }

    const index = loadIndex();
    const docId = crypto.randomUUID();
    const docName = path.basename(filePath);
    const textChunks = splitIntoChunks(cleanedText);

    const newChunks: StoredChunk[] = textChunks.map((text, chunkIndex) => ({
      docId,
      docName,
      chunkIndex,
      text,
      tokens: normalizeAndTokenize(text),
    }));

    const doc: KnowledgeDoc = {
      id: docId,
      name: docName,
      filePath,
      extension: ext || '.txt',
      sizeBytes: stat.size,
      charCount: cleanedText.length,
      chunkCount: newChunks.length,
      addedAt: Date.now(),
      preview: cleanedText.slice(0, 220).replace(/\s+/g, ' '),
    };

    // Replace if same path already indexed
    const existing = index.docs.find((d) => d.filePath === filePath);
    if (existing) {
      index.docs = index.docs.filter((d) => d.id !== existing.id);
      index.chunks = index.chunks.filter((c) => c.docId !== existing.id);
    }

    index.docs.unshift(doc);
    index.chunks.push(...newChunks);
    saveIndex(index);

    return { ok: true, doc };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error indexando el documento.',
    };
  }
}

export function removeKnowledgeDoc(docId: string): KnowledgeDoc[] {
  const index = loadIndex();
  index.docs = index.docs.filter((d) => d.id !== docId);
  index.chunks = index.chunks.filter((c) => c.docId !== docId);
  saveIndex(index);
  return index.docs;
}

/**
 * Offline BM25-inspired hybrid retrieval across indexed local documents.
 */
export function queryKnowledgeBase(query: string, topK = 5): RagCitation[] {
  const index = loadIndex();
  if (index.chunks.length === 0) return [];

  const queryTokens = normalizeAndTokenize(query);
  if (queryTokens.length === 0) {
    // Fallback: return first chunk of most recent documents
    return index.chunks.slice(0, Math.min(topK, 3)).map((c) => ({
      docId: c.docId,
      docName: c.docName,
      chunkIndex: c.chunkIndex,
      score: 0.25,
      snippet: c.text,
    }));
  }

  const N = index.chunks.length;
  const avgLen =
    index.chunks.reduce((acc, c) => acc + Math.max(1, c.tokens.length), 0) / Math.max(1, N);

  // Document frequency for each query term
  const df = new Map<string, number>();
  for (const term of new Set(queryTokens)) {
    let count = 0;
    for (const chunk of index.chunks) {
      if (chunk.tokens.includes(term)) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const lowerQuery = query.toLowerCase();

  const scored: Array<{ chunk: StoredChunk; score: number }> = [];

  for (const chunk of index.chunks) {
    const tfMap = new Map<string, number>();
    for (const tok of chunk.tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }

    let score = 0;
    const dl = Math.max(1, chunk.tokens.length);

    for (const term of queryTokens) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgLen))));
    }

    // Bonus for exact phrase match or filename relevance
    if (lowerQuery.length >= 6 && chunk.text.toLowerCase().includes(lowerQuery)) {
      score += 4.0;
    }
    if (queryTokens.some((t) => chunk.docName.toLowerCase().includes(t))) {
      score += 0.6;
    }

    if (score > 0) {
      scored.push({ chunk, score });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score);

  return scored.slice(0, topK).map((entry) => ({
    docId: entry.chunk.docId,
    docName: entry.chunk.docName,
    chunkIndex: entry.chunk.chunkIndex,
    score: Math.round(entry.score * 100) / 100,
    snippet: entry.chunk.text,
  }));
}

export function formatRagContextBlock(citations: RagCitation[]): string {
  if (citations.length === 0) return '';
  const blocks = citations.map(
    (c, idx) =>
      `[Fuente ${idx + 1}: ${c.docName} (fragmento #${c.chunkIndex + 1})]\n${c.snippet}`
  );
  return (
    'CONTEXTO DE DOCUMENTOS LOCALES DEL USUARIO (úsalos con precisión y cita la fuente cuando aplique):\n\n' +
    blocks.join('\n\n---\n\n')
  );
}
