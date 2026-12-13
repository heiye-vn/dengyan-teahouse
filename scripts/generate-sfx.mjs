#!/usr/bin/env node
/**
 * 离线合成 6 条轻量化茶馆牌桌 PCM WAV 音效（零外链依赖，单条 3–14KB）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../miniprogram/assets/sfx');
fs.mkdirSync(outDir, { recursive: true });

const SAMPLE_RATE = 16000;

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20); // format = 1
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.writeFileSync(path.join(outDir, filename), buf);
}

function synth(durationSec, fn) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const arr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    arr[i] = fn(i / SAMPLE_RATE, durationSec);
  }
  return arr;
}

// 1. 出牌：清脆茶桌木拍声
writeWav(
  'play.wav',
  synth(0.11, (t) => {
    const env = Math.exp(-t * 42);
    return env * (0.65 * Math.sin(2 * Math.PI * (520 - t * 1800) * t) + 0.35 * (Math.random() * 2 - 1) * Math.exp(-t * 90));
  })
);

// 2. 过牌：轻木鱼低敲声
writeWav(
  'pass.wav',
  synth(0.12, (t) => {
    const env = Math.exp(-t * 32);
    return env * 0.55 * Math.sin(2 * Math.PI * (310 - t * 600) * t);
  })
);

// 3. 摸牌：轻柔纸张摩擦短音
writeWav(
  'draw.wav',
  synth(0.09, (t) => {
    const env = Math.sin((Math.PI * t) / 0.09) * Math.exp(-t * 14);
    return env * 0.3 * (Math.random() * 2 - 1);
  })
);

// 4. 炸弹/王炸：沉稳茶馆鼓雷声
writeWav(
  'bomb.wav',
  synth(0.38, (t) => {
    const env = Math.exp(-t * 7.5);
    const lowBoom = Math.sin(2 * Math.PI * (140 * Math.exp(-t * 4) + 45) * t);
    const crack = (Math.random() * 2 - 1) * Math.exp(-t * 20);
    return env * (0.7 * lowBoom + 0.4 * crack);
  })
);

// 5. 倒计时轻滴答
writeWav(
  'tick.wav',
  synth(0.06, (t) => {
    const env = Math.exp(-t * 65);
    return env * 0.45 * Math.sin(2 * Math.PI * 880 * t);
  })
);

// 6. 胜利：五声调式古筝上行短拨音 (C5-D5-E5-G5-A5)
writeWav(
  'win.wav',
  synth(0.55, (t) => {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0];
    let v = 0;
    notes.forEach((freq, idx) => {
      const dt = t - idx * 0.085;
      if (dt >= 0) {
        const env = Math.exp(-dt * 9);
        v += env * 0.28 * (Math.sin(2 * Math.PI * freq * dt) + 0.35 * Math.sin(4 * Math.PI * freq * dt));
      }
    });
    return v;
  })
);

console.log('[generate-sfx] Generated 6 WAV files in miniprogram/assets/sfx');
