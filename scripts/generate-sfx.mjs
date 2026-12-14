#!/usr/bin/env node
/**
 * 离线合成 6 条温和克制的茶馆木质牌桌音效（低刺耳度、不抢人声报牌）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../miniprogram/assets/sfx');
fs.mkdirSync(outDir, { recursive: true });

const SAMPLE_RATE = 22050;

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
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

let seed = 7772026;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}

function synth(durationSec, fn) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const arr = new Float32Array(n);
  for (let i = 0; i < n; i++) arr[i] = fn(i / SAMPLE_RATE);
  return arr;
}

function lowpass(samples, alpha) {
  const out = new Float32Array(samples.length);
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    prev += alpha * (samples[i] - prev);
    out[i] = prev;
  }
  return out;
}

// 1. 出牌：温润短促的绒布木桌轻拍（无尖锐电噪，点缀触感）
{
  const body = synth(0.08, (t) => {
    const env = Math.exp(-t * 68);
    const wood = Math.sin(2 * Math.PI * (240 * Math.exp(-t * 18) + 115) * t);
    const softTap = rand() * Math.exp(-t * 140) * 0.25;
    return env * (0.45 * wood + softTap);
  });
  writeWav('play.wav', lowpass(body, 0.35));
}

// 2. 过牌：极轻柔低音木点
writeWav(
  'pass.wav',
  lowpass(
    synth(0.07, (t) => Math.exp(-t * 58) * 0.28 * Math.sin(2 * Math.PI * 260 * t)),
    0.3
  )
);

// 3. 摸牌：轻柔短纸摩擦
writeWav(
  'draw.wav',
  lowpass(
    synth(0.09, (t) => Math.sin((Math.PI * t) / 0.09) * 0.24 * rand()),
    0.22
  )
);

// 4. 炸弹/王炸：温暖低沉的中国大鼓重击（去掉刺耳白噪）
{
  const drum = synth(0.36, (t) => {
    const env = Math.exp(-t * 8.5);
    const skin = Math.sin(2 * Math.PI * (145 * Math.exp(-t * 9) + 52) * t);
    const punch = Math.exp(-t * 48) * Math.sin(2 * Math.PI * 220 * t) * 0.4;
    return env * 0.65 * skin + punch;
  });
  writeWav('bomb.wav', lowpass(drum, 0.32));
}

// 5. 倒计时轻柔木滴答
writeWav(
  'tick.wav',
  lowpass(
    synth(0.045, (t) => Math.exp(-t * 85) * 0.26 * Math.sin(2 * Math.PI * 660 * t)),
    0.35
  )
);

// 6. 胜利：温润五声拨弦和弦 (C5-E5-G5-A5-C6)
writeWav(
  'win.wav',
  lowpass(
    synth(0.68, (t) => {
      const notes = [523.25, 659.25, 783.99, 880.0, 1046.5];
      let v = 0;
      notes.forEach((freq, idx) => {
        const dt = t - idx * 0.08;
        if (dt >= 0) {
          const attack = Math.min(1, dt / 0.008);
          const env = attack * Math.exp(-dt * 7.5);
          v += env * 0.2 * (Math.sin(2 * Math.PI * freq * dt) + 0.22 * Math.sin(2 * Math.PI * freq * 2 * dt));
        }
      });
      return v;
    }),
    0.45
  )
);

console.log('[generate-sfx] Generated 6 warm wood-table WAV files in miniprogram/assets/sfx');
