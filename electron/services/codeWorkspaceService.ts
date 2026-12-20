import fs from 'fs';
import path from 'path';
import type { CodeFileNode, CodeWorkspaceState } from '../../shared/types';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  'release',
  '.next',
  '.nuxt',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.idea',
  '.vscode',
  'coverage',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.html', '.css', '.scss',
  '.md', '.txt', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.hpp', '.cs',
  '.php', '.rb', '.sh', '.ps1', '.bat', '.yml', '.yaml', '.toml', '.xml', '.sql',
  '.env', '.gitignore', '.dockerfile', '.vue', '.svelte', '.swift', '.kt',
]);

const MAX_FILES = 600;
const MAX_DEPTH = 6;
const MAX_FILE_READ_BYTES = 250 * 1024;

let currentRoot: string | null = null;

function isAllowedTextFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile' || lower === 'readme') return true;
  return TEXT_EXTENSIONS.has(path.extname(lower));
}

function scanDir(
  dirPath: string,
  rootPath: string,
  depth: number,
  counter: { count: number }
): CodeFileNode[] {
  if (depth > MAX_DEPTH || counter.count >= MAX_FILES) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  const nodes: CodeFileNode[] = [];
  for (const entry of entries) {
    if (counter.count >= MAX_FILES) break;
    if (entry.name.startsWith('.') && entry.name !== '.env.example' && entry.name !== '.gitignore') {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const relativePath = path.relative(rootPath, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const children = scanDir(fullPath, rootPath, depth + 1, counter);
      if (children.length > 0) {
        nodes.push({
          name: entry.name,
          relativePath,
          fullPath,
          isDirectory: true,
          children,
        });
      }
    } else if (entry.isFile() && isAllowedTextFile(entry.name)) {
      let sizeBytes = 0;
      try {
        sizeBytes = fs.statSync(fullPath).size;
      } catch {
        // Ignore stat error
      }
      counter.count++;
      nodes.push({
        name: entry.name,
        relativePath,
        fullPath,
        isDirectory: false,
        sizeBytes,
      });
    }
  }

  return nodes;
}

export function openCodeWorkspace(rootPath: string): CodeWorkspaceState {
  currentRoot = path.resolve(rootPath);
  const counter = { count: 0 };
  const tree = scanDir(currentRoot, currentRoot, 0, counter);
  return {
    rootPath: currentRoot,
    tree,
    totalFiles: counter.count,
  };
}

export function getCodeWorkspaceState(): CodeWorkspaceState {
  if (!currentRoot || !fs.existsSync(currentRoot)) {
    return { rootPath: null, tree: [], totalFiles: 0 };
  }
  return openCodeWorkspace(currentRoot);
}

function assertInsideWorkspace(targetPath: string): string {
  if (!currentRoot) {
    throw new Error('No hay ninguna carpeta de proyecto abierta.');
  }
  const resolved = path.resolve(targetPath);
  const normalizedRoot = path.resolve(currentRoot);
  if (!resolved.startsWith(normalizedRoot)) {
    throw new Error('Acceso denegado: el archivo está fuera de la carpeta de trabajo.');
  }
  return resolved;
}

export function readCodeFile(filePath: string): {
  ok: boolean;
  content?: string;
  truncated?: boolean;
  error?: string;
} {
  try {
    const safePath = assertInsideWorkspace(filePath);
    const stat = fs.statSync(safePath);
    const truncated = stat.size > MAX_FILE_READ_BYTES;
    const raw = fs.readFileSync(safePath, 'utf-8');
    return {
      ok: true,
      content: truncated ? raw.slice(0, MAX_FILE_READ_BYTES) : raw,
      truncated,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'No se pudo leer el archivo.',
    };
  }
}

export function writeCodeFile(
  filePath: string,
  content: string
): { ok: boolean; error?: string } {
  try {
    const safePath = assertInsideWorkspace(filePath);
    fs.mkdirSync(path.dirname(safePath), { recursive: true });
    fs.writeFileSync(safePath, content, 'utf-8');
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'No se pudo guardar el archivo.',
    };
  }
}
