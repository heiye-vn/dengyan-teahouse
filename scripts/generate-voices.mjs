#!/usr/bin/env node
/**
 * 使用微软神经网络真人级中文音色 zh-CN-XiaoxiaoNeural 批量生成 35 条报牌语音：
 * MP3 -> 24kHz PCM WAV -> 裁剪首尾静音（零延迟出声） -> 高清 AAC 48kbps .m4a
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../miniprogram/assets/voice');
fs.mkdirSync(outDir, { recursive: true });

// 支持从环境变量指定 msedge-tts 模块路径（便于无需写入项目依赖即可离线复用）
const require = createRequire(import.meta.url);
const msedgePath = process.env.MSEDGE_TTS_PATH || 'msedge-tts';
const { MsEdgeTTS, OUTPUT_FORMAT } = require(msedgePath);

const VOICE_NAME = 'zh-CN-XiaoxiaoNeural';

const VOICE_MAP = [
  // 单张 3..A, 2, 小王, 大王
  ['v_s_3', '三'],
  ['v_s_4', '四'],
  ['v_s_5', '五'],
  ['v_s_6', '六'],
  ['v_s_7', '七'],
  ['v_s_8', '八'],
  ['v_s_9', '九'],
  ['v_s_10', '十'],
  ['v_s_11', 'J'],
  ['v_s_12', 'Q'],
  ['v_s_13', 'K'],
  ['v_s_14', 'A'],
  ['v_s_15', '二'],
  ['v_s_16', '小王'],
  ['v_s_17', '大王'],
  // 对子 3..A, 2
  ['v_p_3', '对三'],
  ['v_p_4', '对四'],
  ['v_p_5', '对五'],
  ['v_p_6', '对六'],
  ['v_p_7', '对七'],
  ['v_p_8', '对八'],
  ['v_p_9', '对九'],
  ['v_p_10', '对十'],
  ['v_p_11', '对J'],
  ['v_p_12', '对Q'],
  ['v_p_13', '对K'],
  ['v_p_14', '对A'],
  ['v_p_15', '对二'],
  // 牌型与动作
  ['v_straight', '顺子'],
  ['v_consec_pairs', '连对'],
  ['v_bomb', '炸弹！'],
  ['v_joker_bomb', '王炸！'],
  ['v_pass_1', '过'],
  ['v_pass_2', '不要'],
  ['v_win', '赢啦！'],
];

function trimWavSilence(inputWavPath, outputWavPath) {
  const buf = fs.readFileSync(inputWavPath);
  let pos = 12;
  let dataOffset = -1;
  let dataSize = 0;
  let sampleRate = 24000;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      sampleRate = buf.readUInt32LE(pos + 12);
    } else if (id === 'data') {
      dataOffset = pos + 8;
      dataSize = size;
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (dataOffset < 0) {
    fs.copyFileSync(inputWavPath, outputWavPath);
    return;
  }

  const numSamples = Math.floor(dataSize / 2);
  const threshold = 360;
  let first = 0;
  let last = numSamples - 1;
  while (first < numSamples && Math.abs(buf.readInt16LE(dataOffset + first * 2)) < threshold) {
    first++;
  }
  while (last > first && Math.abs(buf.readInt16LE(dataOffset + last * 2)) < threshold) {
    last--;
  }

  const padStart = Math.floor(sampleRate * 0.02);
  const padEnd = Math.floor(sampleRate * 0.06);
  const startIdx = Math.max(0, first - padStart);
  const endIdx = Math.min(numSamples - 1, last + padEnd);
  const trimmedCount = Math.max(1, endIdx - startIdx + 1);
  const trimmedDataSize = trimmedCount * 2;

  const out = Buffer.alloc(44 + trimmedDataSize);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + trimmedDataSize, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(trimmedDataSize, 40);
  buf.copy(out, 44, dataOffset + startIdx * 2, dataOffset + (endIdx + 1) * 2);

  fs.writeFileSync(outputWavPath, out);
}

async function synthOne(tmpDir, key, text) {
  const itemDir = path.join(tmpDir, key);
  fs.mkdirSync(itemDir, { recursive: true });
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE_NAME, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioFilePath } = await tts.toFile(itemDir, text, { rate: '+6%' });
  if (typeof tts.close === 'function') tts.close();

  const rawWav = path.join(itemDir, 'raw.wav');
  const trimWav = path.join(itemDir, 'trim.wav');
  const finalM4a = path.join(outDir, `${key}.m4a`);

  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@24000', audioFilePath, rawWav]);
  trimWavSilence(rawWav, trimWav);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '48000', trimWav, finalM4a]);

  return fs.statSync(finalM4a).size;
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dengyan-neural-voice-'));
  let totalBytes = 0;

  try {
    // 适度并发（5 路）快速生成，带单条重试保证 100% 成功
    const queue = VOICE_MAP.slice();
    const workers = Array.from({ length: 5 }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (!next) break;
        const [key, text] = next;
        let lastErr;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const sz = await synthOne(tmpDir, key, text);
            totalBytes += sz;
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 400));
          }
        }
        if (lastErr) throw lastErr;
      }
    });
    await Promise.all(workers);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(
    `[generate-voices] Generated ${VOICE_MAP.length} ${VOICE_NAME} M4A callouts (total ${(totalBytes / 1024).toFixed(1)} KB)`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('[generate-voices] Failed:', err);
  process.exit(1);
});
