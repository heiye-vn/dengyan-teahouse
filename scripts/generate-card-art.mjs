#!/usr/bin/env node
/**
 * 生成扑克牌高清立体渐变四花色（黑桃/红桃/梅花/方块）与大小王无字小丑帽角标 PNG
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../miniprogram/assets/cards');
fs.mkdirSync(outDir, { recursive: true });

const require = createRequire(import.meta.url);
const resvgPath = process.env.RESVG_PATH || '@resvg/resvg-js';
const { Resvg } = require(resvgPath);

const ICONS = [
  // 黑桃：经典饱满立体墨黑光泽
  [
    'suit_S.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>
        <linearGradient id="sg" x1="25%" y1="10%" x2="80%" y2="90%">
          <stop offset="0%" stop-color="#3E4C47"/>
          <stop offset="48%" stop-color="#1A2220"/>
          <stop offset="100%" stop-color="#0B0F0E"/>
        </linearGradient>
      </defs>
      <path d="M60 10 C60 10, 106 50, 106 76 C106 94, 90 102, 76 95 C70 92, 66 87, 64 82 C65 96, 72 106, 82 112 L38 112 C48 106, 55 96, 56 82 C54 87, 50 92, 44 95 C30 102, 14 94, 14 76 C14 50, 60 10, 60 10 Z" fill="url(#sg)"/>
      <path d="M56 22 C44 36, 26 56, 26 72 C26 80, 31 84, 37 83 C32 76, 36 56, 56 32 Z" fill="#FFFFFF" opacity="0.16"/>
    </svg>`,
  ],
  // 红桃：饱满朱红立体光泽
  [
    'suit_H.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>
        <linearGradient id="hg" x1="20%" y1="12%" x2="80%" y2="92%">
          <stop offset="0%" stop-color="#E34B42"/>
          <stop offset="52%" stop-color="#C42B23"/>
          <stop offset="100%" stop-color="#8C1812"/>
        </linearGradient>
      </defs>
      <path d="M60 108 C60 108, 12 74, 12 40 C12 20, 28 10, 44 16 C52 19, 57 25, 60 32 C63 25, 68 19, 76 16 C92 10, 108 20, 108 40 C108 74, 60 108, 60 108 Z" fill="url(#hg)"/>
      <ellipse cx="34" cy="34" rx="11" ry="7" transform="rotate(-32 34 34)" fill="#FFFFFF" opacity="0.25"/>
    </svg>`,
  ],
  // 梅花：经典圆润三叶墨黑立体
  [
    'suit_C.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>
        <linearGradient id="cg" x1="20%" y1="10%" x2="85%" y2="92%">
          <stop offset="0%" stop-color="#3E4C47"/>
          <stop offset="50%" stop-color="#1A2220"/>
          <stop offset="100%" stop-color="#0B0F0E"/>
        </linearGradient>
      </defs>
      <g fill="url(#cg)">
        <circle cx="60" cy="34" r="22"/>
        <circle cx="34" cy="68" r="22"/>
        <circle cx="86" cy="68" r="22"/>
        <circle cx="60" cy="62" r="14"/>
        <path d="M54 68 L66 68 L78 112 L42 112 Z"/>
      </g>
      <circle cx="53" cy="27" r="6" fill="#FFFFFF" opacity="0.16"/>
      <circle cx="27" cy="61" r="6" fill="#FFFFFF" opacity="0.14"/>
    </svg>`,
  ],
  // 方块：锐利微弧经典扑克宝石菱形
  [
    'suit_D.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <defs>
        <linearGradient id="dg" x1="20%" y1="10%" x2="85%" y2="92%">
          <stop offset="0%" stop-color="#EB5247"/>
          <stop offset="52%" stop-color="#C42B23"/>
          <stop offset="100%" stop-color="#8C1812"/>
        </linearGradient>
      </defs>
      <path d="M60 8 Q74 38 106 60 Q74 82 60 112 Q46 82 14 60 Q46 38 60 8 Z" fill="url(#dg)"/>
      <path d="M60 18 Q50 42 26 60 L60 60 Z" fill="#FFFFFF" opacity="0.18"/>
    </svg>`,
  ],
  // 大王左上角无字小丑帽角标（红金配色）
  [
    'joker_hat_big.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>
        <linearGradient id="jb" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#E5463A"/>
          <stop offset="100%" stop-color="#9A1B14"/>
        </linearGradient>
      </defs>
      <path d="M40 62 C26 42, 14 44, 10 62 C18 56, 28 58, 34 72 Z" fill="url(#jb)"/>
      <path d="M60 62 C74 42, 86 44, 90 62 C82 56, 72 58, 66 72 Z" fill="#9A1B14"/>
      <path d="M34 68 C38 34, 52 18, 66 24 C56 34, 58 48, 66 68 Z" fill="url(#jb)"/>
      <circle cx="10" cy="64" r="6.5" fill="#F0CA7A" stroke="#8C621F" stroke-width="2"/>
      <circle cx="90" cy="64" r="6.5" fill="#F0CA7A" stroke="#8C621F" stroke-width="2"/>
      <circle cx="68" cy="24" r="7" fill="#F0CA7A" stroke="#8C621F" stroke-width="2"/>
      <path d="M24 72 Q50 62 76 72 L73 84 Q50 75 27 84 Z" fill="#D8AE5C" stroke="#8C621F" stroke-width="2"/>
      <polygon points="50,65 55,73 50,81 45,73" fill="#B8332A"/>
    </svg>`,
  ],
  // 小王左上角无字小丑帽角标（冷墨银灰配色）
  [
    'joker_hat_small.png',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <defs>
        <linearGradient id="js" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#355852"/>
          <stop offset="100%" stop-color="#152421"/>
        </linearGradient>
      </defs>
      <path d="M40 62 C26 42, 14 44, 10 62 C18 56, 28 58, 34 72 Z" fill="url(#js)"/>
      <path d="M60 62 C74 42, 86 44, 90 62 C82 56, 72 58, 66 72 Z" fill="#182725"/>
      <path d="M34 68 C38 34, 52 18, 66 24 C56 34, 58 48, 66 68 Z" fill="url(#js)"/>
      <circle cx="10" cy="64" r="6.5" fill="#CBD8D4" stroke="#39524D" stroke-width="2"/>
      <circle cx="90" cy="64" r="6.5" fill="#CBD8D4" stroke="#39524D" stroke-width="2"/>
      <circle cx="68" cy="24" r="7" fill="#CBD8D4" stroke="#39524D" stroke-width="2"/>
      <path d="M24 72 Q50 62 76 72 L73 84 Q50 75 27 84 Z" fill="#9FB6B0" stroke="#2D4540" stroke-width="2"/>
      <polygon points="50,65 55,73 50,81 45,73" fill="#182725"/>
    </svg>`,
  ],
];

let totalBytes = 0;
for (const [filename, svg] of ICONS) {
  const resvg = new Resvg(svg, {
    background: 'rgba(0, 0, 0, 0)',
    fitTo: { mode: 'width', value: 180 },
  });
  const pngBuffer = resvg.render().asPng();
  fs.writeFileSync(path.join(outDir, filename), pngBuffer);
  totalBytes += pngBuffer.length;
}
console.log(`[generate-card-art] Generated ${ICONS.length} suit & joker-hat icons (${(totalBytes / 1024).toFixed(1)} KB)`);
