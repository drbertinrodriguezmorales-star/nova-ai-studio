import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { DEFAULT_SETTINGS } from '../../shared/constants';
import type { AppSettings, ChatConversation } from '../../shared/types';

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function getDataRoot(): string {
  const root = path.join(app.getPath('userData'), 'nova-data');
  ensureDir(root);
  return root;
}

export function getModelsCacheDir(): string {
  const dir = path.join(app.getPath('userData'), 'models', 'whisper');
  ensureDir(dir);
  return dir;
}

export function getTempWorkDir(): string {
  const dir = path.join(app.getPath('userData'), 'tmp-render');
  ensureDir(dir);
  return dir;
}

function getSettingsPath(): string {
  return path.join(getDataRoot(), 'settings.json');
}

function getConversationsPath(): string {
  return path.join(getDataRoot(), 'conversations.json');
}

export function loadSettings(): AppSettings {
  try {
    const filePath = getSettingsPath();
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const next: AppSettings = {
    ...loadSettings(),
    ...partial,
  };
  try {
    fs.writeFileSync(getSettingsPath(), JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Storage] Failed saving settings:', err);
  }
  return next;
}

export function loadConversations(): ChatConversation[] {
  try {
    const filePath = getConversationsPath();
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as ChatConversation[]) : [];
  } catch {
    return [];
  }
}

export function saveConversations(conversations: ChatConversation[]): void {
  try {
    fs.writeFileSync(getConversationsPath(), JSON.stringify(conversations, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Storage] Failed saving conversations:', err);
  }
}
