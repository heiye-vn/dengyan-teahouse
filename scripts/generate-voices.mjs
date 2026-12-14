#!/usr/bin/env node
/**
 * 批量生成 35 条清晰中文报牌语音（macOS Tingting -> 裁剪首尾静音 -> 轻量 AAC .m4a）
 * 单条约 3–7 KB，全套合计 < 220 KB，完全满足微信小程序单资源 < 200KB 规范。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../miniprogram/assets/voice');
fs.mkdirSync(outDir, { recursive: true });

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
  ['v_bomb', '炸弹'],
  ['v_joker_bomb', '王炸'],
  ['v_pass_1', '过'],
  ['v_pass_2', '不要'],
  ['v_win', '赢了'],
];

/** 裁剪 16-bit mono PCM WAV 的首尾静音，保留 25ms 缓冲让报牌零延迟出声 */
function trimWavSilence(inputWavPath, outputWavPath) {
  const buf = fs.readFileSync(inputWavPath);
  // 定位 data chunk
  let pos = 12;
  let dataOffset = -1;
  let dataSize = 0;
  let sampleRate = 22050;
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
  const threshold = 420; // ~ -38dB
  let first = 0;
  let last = numSamples - 1;
  while (first < numSamples && Math.abs(buf.readInt16LE(dataOffset + first * 2)) < threshold) {
    first++;
  }
  while (last > first && Math.abs(buf.readInt16LE(dataOffset + last * 2)) < threshold) {
    last--;
  }

  const pad = Math.floor(sampleRate * 0.025);
  const startIdx = Math.max(0, first - pad);
  const endIdx = Math.min(numSamples - 1, last + pad * 2);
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dengyan-voice-'));
let totalBytes = 0;

try {
  for (const [key, text] of VOICE_MAP) {
    const rawWav = path.join(tmpDir, `${key}_raw.wav`);
    const trimmedWav = path.join(tmpDir, `${key}_trim.wav`);
    const finalM4a = path.join(outDir, `${key}.m4a`);

    execFileSync('say', [
      '-v',
      'Tingting',
      '-r',
      '210',
      '--file-format=WAVE',
      '--data-format=LEI16@22050',
      '-o',
      rawWav,
      text,
    ]);

    trimWavSilence(rawWav, trimmedWav);

    execFileSync('afconvert', [
      '-f',
      'm4af',
      '-d',
      'aac',
      '-b',
      '32000',
      trimmedWav,
      finalM4a,
    ]);

    totalBytes += fs.statSync(finalM4a).size;
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(
  `[generate-voices] Generated ${VOICE_MAP.length} M4A voice callouts in miniprogram/assets/voice (total ${(totalBytes / 1024).toFixed(1)} KB)`
);
