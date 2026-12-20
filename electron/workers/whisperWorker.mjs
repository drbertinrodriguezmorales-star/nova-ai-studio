import { parentPort, workerData } from 'worker_threads';
import fs from 'fs';
import { env, pipeline } from '@huggingface/transformers';

function readWavFloat32(wavPath) {
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44) {
    throw new Error('Archivo WAV inválido o demasiado corto.');
  }
  // Locate "data" chunk cleanly in case FFmpeg adds metadata chunks (LIST/INFO)
  let offset = 12;
  let dataOffset = 44;
  let dataSize = buf.length - 44;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buf.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const sampleCount = Math.floor(dataSize / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const sample = buf.readInt16LE(dataOffset + i * 2);
    float32[i] = sample / 32768.0;
  }
  return float32;
}

function splitChunksIntoMarketingBlocks(chunks, maxWords = 5) {
  const result = [];
  let idx = 0;

  for (const ch of chunks) {
    const rawText = String(ch.text ?? '').trim();
    if (!rawText) continue;
    const [rawStart, rawEnd] = Array.isArray(ch.timestamp) ? ch.timestamp : [0, 2];
    const start = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0;
    const end =
      Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : start + Math.max(1.2, rawText.length * 0.06);

    const words = rawText.split(/\s+/).filter(Boolean);
    if (words.length <= maxWords) {
      result.push({
        id: `seg-${++idx}`,
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
        text: words.join(' '),
      });
      continue;
    }

    const totalDur = Math.max(0.4, end - start);
    const numBlocks = Math.ceil(words.length / maxWords);
    const blockDur = totalDur / numBlocks;

    for (let b = 0; b < numBlocks; b++) {
      const sliceWords = words.slice(b * maxWords, (b + 1) * maxWords);
      if (sliceWords.length === 0) continue;
      const bStart = start + b * blockDur;
      const bEnd = b === numBlocks - 1 ? end : start + (b + 1) * blockDur;
      result.push({
        id: `seg-${++idx}`,
        start: Math.round(bStart * 100) / 100,
        end: Math.round(Math.max(bStart + 0.25, bEnd) * 100) / 100,
        text: sliceWords.join(' '),
      });
    }
  }

  return result;
}

async function run() {
  const { wavPath, modelId, cacheDir, language = 'spanish' } = workerData;

  try {
    env.cacheDir = cacheDir;
    env.allowRemoteModels = true;
    env.allowLocalModels = true;

    parentPort?.postMessage({
      type: 'progress',
      percent: 15,
      message: `Cargando modelo Whisper local (${modelId})...`,
    });

    const transcriber = await pipeline('automatic-speech-recognition', modelId, {
      dtype: 'q8',
      progress_callback: (info) => {
        if (info && typeof info.progress === 'number') {
          const pct = Math.min(60, 15 + Math.round(info.progress * 0.45));
          parentPort?.postMessage({
            type: 'progress',
            percent: pct,
            message:
              info.status === 'download'
                ? `Descargando modelo Whisper para uso offline (${Math.round(info.progress)}%)...`
                : `Preparando Whisper local (${Math.round(info.progress)}%)...`,
          });
        }
      },
    });

    parentPort?.postMessage({
      type: 'progress',
      percent: 65,
      message: 'Transcribiendo audio localmente sin internet...',
    });

    const audio = readWavFloat32(wavPath);
    const output = await transcriber(audio, {
      language,
      task: 'transcribe',
      return_timestamps: true,
      chunk_length_s: 28,
      stride_length_s: 5,
    });

    const rawChunks = Array.isArray(output?.chunks)
      ? output.chunks
      : output?.text
        ? [{ timestamp: [0, Math.max(2, audio.length / 16000)], text: output.text }]
        : [];

    const segments = splitChunksIntoMarketingBlocks(rawChunks, 5);
    const fullText = String(output?.text ?? segments.map((s) => s.text).join(' ')).trim();

    parentPort?.postMessage({
      type: 'result',
      ok: true,
      segments,
      fullText,
    });
  } catch (err) {
    parentPort?.postMessage({
      type: 'result',
      ok: false,
      segments: [],
      fullText: '',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

run();
