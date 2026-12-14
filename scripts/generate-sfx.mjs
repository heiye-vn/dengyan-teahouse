#!/usr/bin/env node
/**
 * 离线合成 6 条更具真实扑克牌桌质感的茶馆 PCM WAV 音效（零外链依赖，单条 2–18KB）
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

// 确定性伪随机，保证每次生成一致
let rngSeed = 20261214;
function rand() {
  rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0;
  return (rngSeed / 4294967296) * 2 - 1;
}

function synth(durationSec, fn) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const arr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    arr[i] = fn(i / SAMPLE_RATE, i);
  }
  return arr;
}

// 一阶低通/高通组合，塑造纸牌刷声与木桌闷响
function bandpass(samples, lowAlpha, highAlpha) {
  const out = new Float32Array(samples.length);
  let lp = 0;
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    lp += lowAlpha * (samples[i] - lp);
    hp = highAlpha * (hp + lp - prev);
    prev = lp;
    out[i] = hp;
  }
  return out;
}

// 1. 出牌：纸牌刷出 + 落到绒布木桌的清脆拍牌声（音量克制不压人声报牌）
{
  const rawNoise = synth(0.14, (t) => {
    const swish = Math.exp(-Math.pow((t - 0.018) / 0.016, 2)) * 0.45 * rand();
    const snap = t >= 0.025 ? Math.exp(-(t - 0.025) * 75) * 0.65 * rand() : 0;
    return swish + snap;
  });
  const cardBody = bandpass(rawNoise, 0.42, 0.72);
  const thud = synth(0.14, (t) => {
    if (t < 0.024) return 0;
    const dt = t - 0.024;
    return Math.exp(-dt * 45) * 0.32 * Math.sin(2 * Math.PI * (190 * Math.exp(-dt * 12) + 85) * dt);
  });
  const mixed = cardBody.map((v, i) => v * 0.8 + thud[i]);
  writeWav('play.wav', mixed);
}

// 2. 过牌：轻柔茶馆木鱼轻敲
writeWav(
  'pass.wav',
  synth(0.11, (t) => {
    const env = Math.exp(-t * 36);
    return env * 0.35 * (Math.sin(2 * Math.PI * 340 * t) + 0.3 * Math.sin(2 * Math.PI * 680 * t));
  })
);

// 3. 摸牌：真实纸牌滑抽摩擦声
{
  const raw = synth(0.12, (t) => {
    const env = Math.sin((Math.PI * t) / 0.12) * Math.exp(-t * 10);
    return env * 0.5 * rand();
  });
  writeWav('draw.wav', bandpass(raw, 0.55, 0.82));
}

// 4. 炸弹/王炸：饱满沉稳鼓雷 + 火星爆裂
{
  const crackNoise = bandpass(
    synth(0.42, (t) => Math.exp(-t * 14) * rand()),
    0.48,
    0.76
  );
  const boom = synth(0.42, (t) => {
    const env = Math.exp(-t * 6.5);
    const sub = Math.sin(2 * Math.PI * (125 * Math.exp(-t * 5) + 42) * t);
    const hit = Math.exp(-t * 38) * Math.sin(2 * Math.PI * 260 * t);
    return env * 0.65 * sub + 0.35 * hit;
  });
  writeWav('bomb.wav', boom.map((v, i) => v + crackNoise[i] * 0.45));
}

// 5. 倒计时轻滴答
writeWav(
  'tick.wav',
  synth(0.055, (t) => Math.exp(-t * 70) * 0.38 * Math.sin(2 * Math.PI * 920 * t))
);

// 6. 胜利：明快五声古筝琶音 (C5-D5-E5-G5-A5-C6)
writeWav(
  'win.wav',
  synth(0.65, (t) => {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    let v = 0;
    notes.forEach((freq, idx) => {
      const dt = t - idx * 0.075;
      if (dt >= 0) {
        const env = Math.exp(-dt * 8.5);
        v += env * 0.24 * (Math.sin(2 * Math.PI * freq * dt) + 0.32 * Math.sin(4 * Math.PI * freq * dt));
      }
    });
    return v;
  })
);

console.log('[generate-sfx] Generated 6 enhanced WAV files in miniprogram/assets/sfx');
