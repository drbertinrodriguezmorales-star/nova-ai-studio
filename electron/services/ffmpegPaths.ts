import fs from 'fs';
import path from 'path';

function normalizeAsarPath(candidate: string): string {
  if (!candidate) return '';
  if (candidate.includes('app.asar') && !candidate.includes('app.asar.unpacked')) {
    const unpacked = candidate.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  return candidate;
}

export function getFfmpegBinaryPath(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ffmpegStatic: string | null = require('ffmpeg-static');
    if (ffmpegStatic) {
      const resolved = normalizeAsarPath(ffmpegStatic);
      if (fs.existsSync(resolved)) {
        return resolved;
      }
    }
  } catch {
    // Fallback to PATH
  }
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

export function getFfprobeBinaryPath(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ffprobeStatic: { path?: string } | null = require('ffprobe-static');
    if (ffprobeStatic?.path) {
      const resolved = normalizeAsarPath(ffprobeStatic.path);
      if (fs.existsSync(resolved)) {
        return resolved;
      }
    }
  } catch {
    // Fallback to PATH
  }
  return process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
}

export function getWorkerPath(workerFilename: string): string {
  const direct = path.join(__dirname, '..', 'workers', workerFilename);
  return normalizeAsarPath(direct);
}
