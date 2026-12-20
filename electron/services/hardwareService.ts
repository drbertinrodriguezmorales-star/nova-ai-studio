import { execFile } from 'child_process';
import os from 'os';
import { promisify } from 'util';
import type { GpuInfo, HardwareProfile } from '../../shared/types';
import { getFfmpegBinaryPath, getFfprobeBinaryPath } from './ffmpegPaths';
import { loadSettings } from './storageService';

const execFileAsync = promisify(execFile);

let cachedProfile: HardwareProfile | null = null;

async function detectGpu(): Promise<GpuInfo> {
  // Primary check: NVIDIA GPU via nvidia-smi (Windows & Linux)
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'],
      { timeout: 3500 }
    );
    const firstLine = stdout.trim().split(/\r?\n/)[0]?.trim();
    if (firstLine) {
      const [nameRaw, totalRaw, freeRaw] = firstLine.split(',').map((s) => s.trim());
      const vramTotalMB = Number.parseInt(totalRaw ?? '0', 10) || 0;
      const vramFreeMB = Number.parseInt(freeRaw ?? '0', 10) || 0;
      return {
        vendor: 'NVIDIA',
        name: nameRaw || 'NVIDIA GPU',
        vramTotalMB,
        vramFreeMB,
        cudaAvailable: true,
      };
    }
  } catch {
    // nvidia-smi not available
  }

  // Fallback on Windows via PowerShell Win32_VideoController
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          'Get-CimInstance Win32_VideoController | Select-Object -First 1 Name,AdapterRAM | ConvertTo-Json',
        ],
        { timeout: 3500 }
      );
      const parsed = JSON.parse(stdout.trim()) as { Name?: string; AdapterRAM?: number };
      const name = parsed?.Name?.trim() || 'GPU Windows';
      const vramMB = parsed?.AdapterRAM ? Math.round(parsed.AdapterRAM / (1024 * 1024)) : 0;
      const vendor: GpuInfo['vendor'] = /nvidia/i.test(name)
        ? 'NVIDIA'
        : /amd|radeon/i.test(name)
          ? 'AMD'
          : /intel/i.test(name)
            ? 'Intel'
            : 'CPU';
      return {
        vendor,
        name,
        vramTotalMB: vramMB,
        vramFreeMB: vramMB,
        cudaAvailable: vendor === 'NVIDIA',
      };
    } catch {
      // Ignore fallback error
    }
  }

  return {
    vendor: 'CPU',
    name: os.cpus()[0]?.model?.trim() || 'CPU Local',
    vramTotalMB: 0,
    vramFreeMB: 0,
    cudaAvailable: false,
  };
}

async function queryFfmpegVersion(ffmpegPath: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(ffmpegPath, ['-version'], { timeout: 4000 });
    const first = stdout.split(/\r?\n/)[0] ?? '';
    const match = first.match(/ffmpeg version\s+([^\s]+)/i);
    return match ? match[1] : first.trim() || null;
  } catch {
    return null;
  }
}

async function probeNvenc(ffmpegPath: string): Promise<boolean> {
  try {
    await execFileAsync(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=256x256:d=0.04:r=25',
        '-frames:v',
        '1',
        '-pix_fmt',
        'yuv420p',
        '-c:v',
        'h264_nvenc',
        '-f',
        'null',
        '-',
      ],
      { timeout: 5000 }
    );
    return true;
  } catch {
    return false;
  }
}

export async function detectHardwareProfile(forceRefresh = false): Promise<HardwareProfile> {
  if (cachedProfile && !forceRefresh) {
    const settings = loadSettings();
    return {
      ...cachedProfile,
      activeVideoEncoder:
        !settings.forceCpuVideo && cachedProfile.nvencAvailable ? 'h264_nvenc' : 'libx264',
    };
  }

  const settings = loadSettings();
  const ffmpegPath = getFfmpegBinaryPath();
  const ffprobePath = getFfprobeBinaryPath();
  const cpus = os.cpus();
  const totalRamGB = Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;

  const [gpu, ffmpegVersion, nvencAvailable] = await Promise.all([
    detectGpu(),
    queryFfmpegVersion(ffmpegPath),
    probeNvenc(ffmpegPath),
  ]);

  const vramGB = gpu.vramTotalMB / 1024;
  let recommendedTier: HardwareProfile['recommendedTier'] = 'lite';
  let recommendedModels = ['qwen2.5:3b', 'llama3.2:3b'];

  if (gpu.cudaAvailable && vramGB >= 11.5) {
    recommendedTier = 'pro';
    recommendedModels = ['qwen2.5:14b', 'qwen2.5-coder:14b', 'qwen2.5:7b'];
  } else if (gpu.cudaAvailable && vramGB >= 5.5) {
    recommendedTier = 'balanced';
    recommendedModels = ['qwen2.5:7b', 'qwen2.5-coder:7b', 'gemma2:9b'];
  } else if (totalRamGB >= 16) {
    recommendedTier = 'balanced';
    recommendedModels = ['qwen2.5:7b', 'qwen2.5:3b'];
  }

  cachedProfile = {
    platform: process.platform,
    arch: process.arch,
    cpuModel: cpus[0]?.model?.trim() || 'CPU',
    cpuCores: cpus.length,
    totalRamGB,
    gpu,
    ffmpegPath,
    ffprobePath,
    ffmpegVersion,
    nvencAvailable,
    activeVideoEncoder: !settings.forceCpuVideo && nvencAvailable ? 'h264_nvenc' : 'libx264',
    recommendedTier,
    recommendedModels,
    detectedAt: new Date().toISOString(),
  };

  return cachedProfile;
}
