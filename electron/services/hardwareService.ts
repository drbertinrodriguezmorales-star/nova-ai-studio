import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import { promisify } from 'util';
import type { GpuInfo, HardwareProfile } from '../../shared/types';
import { getFfmpegBinaryPath, getFfprobeBinaryPath } from './ffmpegPaths';
import { loadSettings } from './storageService';

const execFileAsync = promisify(execFile);

let cachedProfile: HardwareProfile | null = null;

function getNvidiaSmiCandidates(): string[] {
  if (process.platform === 'win32') {
    const winDir = process.env.SystemRoot || 'C:\\Windows';
    const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const candidates = [
      `${winDir}\\System32\\nvidia-smi.exe`,
      `${progFiles}\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe`,
      'nvidia-smi.exe',
      'nvidia-smi',
    ];
    return candidates.filter((c, i, arr) => {
      if (arr.indexOf(c) !== i) return false;
      if (c.includes('\\')) return fs.existsSync(c);
      return true;
    });
  }
  return ['nvidia-smi'];
}

async function queryNvidiaSmi(): Promise<GpuInfo | null> {
  for (const bin of getNvidiaSmiCandidates()) {
    try {
      const { stdout } = await execFileAsync(
        bin,
        ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'],
        { timeout: 6000, windowsHide: true }
      );
      const firstLine = stdout.trim().split(/\r?\n/)[0]?.trim();
      if (!firstLine) continue;
      const [nameRaw, totalRaw, freeRaw] = firstLine.split(',').map((s) => s.trim());
      const vramTotalMB = Number.parseInt(totalRaw ?? '0', 10) || 0;
      const vramFreeMB = Number.parseInt(freeRaw ?? '0', 10) || 0;
      return {
        vendor: 'NVIDIA',
        name: nameRaw || 'NVIDIA GPU',
        vramTotalMB,
        vramFreeMB: vramFreeMB || vramTotalMB,
        cudaAvailable: true,
      };
    } catch {
      // Try next nvidia-smi candidate
    }
  }
  return null;
}

async function queryWindowsAdapters(): Promise<GpuInfo | null> {
  if (process.platform !== 'win32') return null;

  // Query ALL display adapters (never -First 1, so hybrid laptops with Intel + NVIDIA find NVIDIA!)
  // Also read 64-bit qwMemorySize from registry because Win32_VideoController.AdapterRAM caps at 4GB.
  const psScript = `
$adapters = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM)
$regVram = @{}
try {
  Get-ItemProperty -Path 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.DriverDesc -and $_.'HardwareInformation.qwMemorySize') {
      $regVram[$_.DriverDesc] = [int64]($_.'HardwareInformation.qwMemorySize')
    }
  }
} catch {}
$out = $adapters | ForEach-Object {
  $bytes = [int64]$_.AdapterRAM
  if ($regVram.ContainsKey($_.Name) -and $regVram[$_.Name] -gt $bytes) {
    $bytes = $regVram[$_.Name]
  }
  [PSCustomObject]@{ Name = $_.Name; VramMB = [math]::Round($bytes / 1MB) }
}
ConvertTo-Json -InputObject @($out) -Compress
`;

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 9000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return null;
    const rawParsed = JSON.parse(trimmed) as
      | Array<{ Name?: string; VramMB?: number }>
      | { Name?: string; VramMB?: number };
    const list = Array.isArray(rawParsed) ? rawParsed : [rawParsed];

    const cleaned = list
      .filter((a) => a?.Name && !/microsoft basic|remote desktop|virtual/i.test(a.Name))
      .map((a) => {
        const name = String(a.Name).trim();
        const vramMB = Number(a.VramMB) || 0;
        const vendor: GpuInfo['vendor'] = /nvidia|geforce|quadro|rtx|gtx/i.test(name)
          ? 'NVIDIA'
          : /amd|radeon/i.test(name)
            ? 'AMD'
            : /intel/i.test(name)
              ? 'Intel'
              : 'CPU';
        return { name, vramMB, vendor };
      });

    if (cleaned.length === 0) return null;

    // Prioritize NVIDIA discrete GPU first, then AMD, then highest VRAM
    cleaned.sort((a, b) => {
      const rank = (v: GpuInfo['vendor']) => (v === 'NVIDIA' ? 3 : v === 'AMD' ? 2 : v === 'Intel' ? 1 : 0);
      if (rank(b.vendor) !== rank(a.vendor)) return rank(b.vendor) - rank(a.vendor);
      return b.vramMB - a.vramMB;
    });

    const best = cleaned[0];
    return {
      vendor: best.vendor,
      name: best.name,
      vramTotalMB: best.vramMB,
      vramFreeMB: best.vramMB,
      cudaAvailable: best.vendor === 'NVIDIA',
    };
  } catch {
    return null;
  }
}

async function detectGpu(): Promise<GpuInfo> {
  const smi = await queryNvidiaSmi();
  if (smi) return smi;

  const winGpu = await queryWindowsAdapters();
  if (winGpu) return winGpu;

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
    const { stdout } = await execFileAsync(ffmpegPath, ['-version'], {
      timeout: 5000,
      windowsHide: true,
    });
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
        '-preset',
        'p4',
        '-cq',
        '21',
        '-b:v',
        '0',
        '-f',
        'null',
        '-',
      ],
      { timeout: 8000, windowsHide: true }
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

  // If NVENC probe passed even when nvidia-smi/PowerShell didn't identify vendor, mark NVIDIA CUDA ready
  const effectiveGpu: GpuInfo =
    nvencAvailable && gpu.vendor !== 'NVIDIA'
      ? {
          ...gpu,
          vendor: 'NVIDIA',
          name: gpu.name.includes('NVIDIA') ? gpu.name : `NVIDIA GPU (${gpu.name})`,
          cudaAvailable: true,
        }
      : gpu;

  const vramGB = effectiveGpu.vramTotalMB / 1024;
  let recommendedTier: HardwareProfile['recommendedTier'] = 'lite';
  let recommendedModels = ['qwen2.5:3b', 'llama3.2:3b'];

  if (effectiveGpu.cudaAvailable && vramGB >= 11.5) {
    recommendedTier = 'pro';
    recommendedModels = ['qwen2.5:14b', 'qwen2.5-coder:14b', 'qwen2.5:7b', 'qwen2.5vl:7b'];
  } else if (effectiveGpu.cudaAvailable && (vramGB >= 5.5 || vramGB === 0)) {
    recommendedTier = 'balanced';
    recommendedModels = ['qwen2.5:7b', 'qwen2.5-coder:7b', 'qwen2.5vl:7b', 'gemma2:9b'];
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
    gpu: effectiveGpu,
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
