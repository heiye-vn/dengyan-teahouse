#!/usr/bin/env node
/**
 * 瞪眼茶馆 — 经典新中式茶馆风扑克牌面插画生成器
 * 产出 12 张透明底高清 2x PNG（大王/小王小丑插画、红黑 J/Q/K 人头牌、四花色 A 华丽徽章）
 * 单张 5–15 KB，清晰锐利且 100% 兼容全版本 iOS / Android 微信小程序。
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

const GOLD = '#C99E4E';
const GOLD_LIGHT = '#E8C988';
const GOLD_DARK = '#8A6526';
const IVORY = '#FAF6EE';
const RED = '#B8332A';
const RED_DARK = '#7E1E17';
const INK = '#1D2724';
const INK_SOFT = '#33423D';
const JADE = '#1A5C48';
const JADE_DARK = '#103C2F';

function wrapSvg(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260" width="240" height="312">${inner}</svg>`;
}

/** 通用精致扑克内框底纹（细鎏金双线 + 四角菱花） */
function ornateFrame(accent) {
  return `
    <rect x="10" y="10" width="180" height="240" rx="14" fill="none" stroke="${GOLD}" stroke-width="2" stroke-opacity="0.55"/>
    <rect x="16" y="16" width="168" height="228" rx="10" fill="none" stroke="${accent}" stroke-width="1" stroke-opacity="0.28"/>
    <circle cx="24" cy="24" r="3" fill="${GOLD}" opacity="0.65"/>
    <circle cx="176" cy="24" r="3" fill="${GOLD}" opacity="0.65"/>
    <circle cx="24" cy="236" r="3" fill="${GOLD}" opacity="0.65"/>
    <circle cx="176" cy="236" r="3" fill="${GOLD}" opacity="0.65"/>
  `;
}

/** 大小王经典扑克小丑（Jester）插画 */
function buildJokerSvg(isBig) {
  const primary = isBig ? RED : JADE;
  const dark = isBig ? RED_DARK : JADE_DARK;
  const trim = isBig ? GOLD_LIGHT : '#A8D8C2';
  const cheek = isBig ? '#E06458' : '#4C9B7E';

  return wrapSvg(`
    ${ornateFrame(primary)}
    <!-- 背景放射鎏金星芒 -->
    <g opacity="0.16" stroke="${GOLD}" stroke-width="1.5">
      <line x1="100" y1="24" x2="100" y2="236"/>
      <line x1="26" y1="130" x2="174" y2="130"/>
      <line x1="42" y1="54" x2="158" y2="206"/>
      <line x1="158" y1="54" x2="42" y2="206"/>
    </g>
    <circle cx="100" cy="128" r="64" fill="${GOLD}" opacity="0.09"/>

    <!-- 小丑波浪折领斗篷 -->
    <path d="M36 226 C42 186, 62 172, 100 172 C138 172, 158 186, 164 226 Z" fill="${dark}" stroke="${GOLD}" stroke-width="2.2"/>
    <path d="M52 178 L72 204 L88 182 L100 208 L112 182 L128 204 L148 178 C134 166, 66 166, 52 178 Z" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="2"/>
    <!-- 领口小金铃铛 -->
    <circle cx="72" cy="206" r="5" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    <circle cx="100" cy="211" r="6" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    <circle cx="128" cy="206" r="5" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    <!-- 胸前菱纹 -->
    <polygon points="100,214 108,223 100,232 92,223" fill="${trim}" opacity="0.88"/>

    <!-- 经典三叉铃铛小丑帽（左叉、右叉、中叉） -->
    <!-- 左帽角 -->
    <path d="M84 96 C58 64, 34 64, 28 96 C38 86, 54 88, 66 110 Z" fill="${primary}" stroke="${dark}" stroke-width="2.2"/>
    <circle cx="27" cy="98" r="8" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.8"/>
    <line x1="23" y1="98" x2="31" y2="98" stroke="${GOLD_DARK}" stroke-width="1.3"/>
    <!-- 右帽角 -->
    <path d="M116 96 C142 64, 166 64, 172 96 C162 86, 146 88, 134 110 Z" fill="${dark}" stroke="${primary}" stroke-width="2.2"/>
    <circle cx="173" cy="98" r="8" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.8"/>
    <line x1="169" y1="98" x2="177" y2="98" stroke="${GOLD_DARK}" stroke-width="1.3"/>
    <!-- 中帽角 -->
    <path d="M74 102 C78 58, 96 36, 118 42 C104 54, 108 74, 126 102 Z" fill="${primary}" stroke="${dark}" stroke-width="2.2"/>
    <path d="M84 98 C90 68, 99 52, 110 47" fill="none" stroke="${GOLD_LIGHT}" stroke-width="2" stroke-dasharray="5 4"/>
    <circle cx="122" cy="43" r="8.5" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.8"/>
    <line x1="118" y1="43" x2="126" y2="43" stroke="${GOLD_DARK}" stroke-width="1.3"/>

    <!-- 帽檐鎏金箍 -->
    <path d="M64 108 Q100 94 136 108 L132 118 Q100 106 68 118 Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6"/>
    <polygon points="100,98 106,106 100,114 94,106" fill="${IVORY}"/>

    <!-- 脸部轮廓（象牙温润面容） -->
    <path d="M68 115 C66 150, 80 174, 100 176 C120 174, 134 150, 132 115 Q100 105 68 115 Z" fill="#FFFDF8" stroke="${dark}" stroke-width="2.2"/>

    <!-- 小丑菱形眼纹 + 灵动双眸 -->
    <polygon points="84,123 91,134 84,144 77,134" fill="${primary}" opacity="0.22"/>
    <polygon points="116,123 123,134 116,144 109,134" fill="${primary}" opacity="0.22"/>
    <path d="M75 127 Q84 120 92 126" fill="none" stroke="${dark}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M108 126 Q116 120 125 127" fill="none" stroke="${dark}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="84" cy="134" r="3.6" fill="${INK}"/>
    <circle cx="85.2" cy="132.8" r="1.1" fill="#FFFFFF"/>
    <circle cx="116" cy="134" r="3.6" fill="${INK}"/>
    <circle cx="117.2" cy="132.8" r="1.1" fill="#FFFFFF"/>

    <!-- 腮红与圆鼻 -->
    <ellipse cx="75" cy="147" rx="5.5" ry="3.2" fill="${cheek}" opacity="0.38"/>
    <ellipse cx="125" cy="147" rx="5.5" ry="3.2" fill="${cheek}" opacity="0.38"/>
    <circle cx="100" cy="143" r="6" fill="${primary}" stroke="${dark}" stroke-width="1.4"/>
    <circle cx="98" cy="141" r="1.8" fill="#FFFFFF" opacity="0.7"/>

    <!-- 戏谑俏皮大笑弧 -->
    <path d="M84 153 Q100 168 116 153" fill="none" stroke="${primary}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M88 155 Q100 163 112 155" fill="none" stroke="${dark}" stroke-width="1.2" stroke-linecap="round"/>
  `);
}

/** 人头牌 J / Q / K 经典扑克插画（红/黑两色系） */
function buildCourtSvg(rank, isRed) {
  const primary = isRed ? RED : INK;
  const secondary = isRed ? RED_DARK : INK_SOFT;
  const highlight = isRed ? '#E69A8D' : '#859E96';

  let headgear = '';
  let faceDetail = '';
  let emblem = '';

  if (rank === 'K') {
    // 国王：五尖鎏金皇冠 + 威严胡须 + 权剑
    headgear = `
      <path d="M62 96 L56 54 L78 72 L100 42 L122 72 L144 54 L138 96 Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="2.2"/>
      <circle cx="56" cy="51" r="4.5" fill="${primary}"/>
      <circle cx="100" cy="39" r="6" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="1.5"/>
      <circle cx="144" cy="51" r="4.5" fill="${primary}"/>
      <rect x="62" y="92" width="76" height="10" rx="4" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="1.6"/>
      <circle cx="80" cy="97" r="2.6" fill="${GOLD_LIGHT}"/>
      <circle cx="100" cy="97" r="3.2" fill="${IVORY}"/>
      <circle cx="120" cy="97" r="2.6" fill="${GOLD_LIGHT}"/>
    `;
    faceDetail = `
      <!-- 威严八字胡与络腮胡 -->
      <path d="M74 146 C74 168, 86 180, 100 182 C114 180, 126 168, 126 146 C118 154, 110 156, 100 154 C90 156, 82 154, 74 146 Z" fill="${secondary}" opacity="0.9"/>
      <path d="M84 146 Q92 140 100 146 Q108 140 116 146" fill="none" stroke="${GOLD_LIGHT}" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M88 158 Q100 165 112 158" fill="none" stroke="${GOLD}" stroke-width="1.6"/>
    `;
    emblem = `
      <!-- 胸前鎏金王剑徽记 -->
      <line x1="100" y1="184" x2="100" y2="234" stroke="${GOLD_LIGHT}" stroke-width="4" stroke-linecap="round"/>
      <line x1="82" y1="202" x2="118" y2="202" stroke="${GOLD_LIGHT}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="100" cy="202" r="5" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="1.6"/>
    `;
  } else if (rank === 'Q') {
    // 皇后：优雅三尖凤冠 + 珍珠耳饰 + 莲花/玫瑰权饰
    headgear = `
      <path d="M66 96 C64 70, 74 56, 84 74 L100 44 L116 74 C126 56, 136 70, 134 96 Z" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <polygon points="100,48 106,62 100,72 94,62" fill="${primary}"/>
      <path d="M64 96 Q100 84 136 96 L132 106 Q100 96 68 106 Z" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="1.6"/>
      <!-- 两侧柔美发鬓与耳坠 -->
      <path d="M68 106 C56 122, 56 148, 66 162" fill="none" stroke="${secondary}" stroke-width="7" stroke-linecap="round"/>
      <path d="M132 106 C144 122, 144 148, 134 162" fill="none" stroke="${secondary}" stroke-width="7" stroke-linecap="round"/>
      <circle cx="64" cy="146" r="4.5" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
      <circle cx="136" cy="146" r="4.5" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    `;
    faceDetail = `
      <ellipse cx="78" cy="142" rx="5.5" ry="3" fill="${highlight}" opacity="0.45"/>
      <ellipse cx="122" cy="142" rx="5.5" ry="3" fill="${highlight}" opacity="0.45"/>
      <path d="M91 151 Q100 158 109 151" fill="none" stroke="${RED}" stroke-width="2.6" stroke-linecap="round"/>
    `;
    emblem = `
      <!-- 胸前盛放莲花徽记 -->
      <g transform="translate(100, 210)">
        <ellipse cx="0" cy="-10" rx="6" ry="12" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
        <ellipse cx="-10" cy="-4" rx="5.5" ry="11" transform="rotate(-35 -10 -4)" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
        <ellipse cx="10" cy="-4" rx="5.5" ry="11" transform="rotate(35 10 -4)" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.2"/>
        <circle cx="0" cy="-2" r="5" fill="${primary}"/>
      </g>
    `;
  } else {
    // 侍从 J：复古羽毛骑士帽 + 交叉鎏金长戟徽章
    headgear = `
      <path d="M126 68 C154 42, 168 58, 152 86 C146 74, 136 74, 126 84 Z" fill="${GOLD_LIGHT}" stroke="${GOLD_DARK}" stroke-width="1.8"/>
      <path d="M62 100 C66 64, 92 54, 124 62 C136 66, 140 82, 136 100 Z" fill="${primary}" stroke="${secondary}" stroke-width="2.2"/>
      <path d="M58 100 Q100 88 142 100 L138 110 Q100 100 62 110 Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6"/>
    `;
    faceDetail = `
      <path d="M90 150 Q100 157 110 150" fill="none" stroke="${secondary}" stroke-width="2.4" stroke-linecap="round"/>
    `;
    emblem = `
      <!-- 胸前交叉鎏金戟徽 -->
      <line x1="80" y1="190" x2="120" y2="230" stroke="${GOLD_LIGHT}" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="120" y1="190" x2="80" y2="230" stroke="${GOLD_LIGHT}" stroke-width="3.2" stroke-linecap="round"/>
      <polygon points="100,196 112,210 100,224 88,210" fill="${primary}" stroke="${GOLD_LIGHT}" stroke-width="1.8"/>
    `;
  }

  return wrapSvg(`
    ${ornateFrame(primary)}
    <circle cx="100" cy="126" r="62" fill="${GOLD}" opacity="0.1"/>

    <!-- 礼服肩甲与披风 -->
    <path d="M40 234 C44 190, 64 174, 100 174 C136 174, 156 190, 160 234 Z" fill="${primary}" stroke="${GOLD}" stroke-width="2.4"/>
    <path d="M68 180 L100 198 L132 180 L138 232 L62 232 Z" fill="${secondary}" opacity="0.78"/>
    <path d="M72 175 L100 194 L128 175" fill="none" stroke="${GOLD_LIGHT}" stroke-width="3"/>

    ${headgear}

    <!-- 面容 -->
    <path d="M70 103 C69 144, 82 168, 100 170 C118 168, 131 144, 130 103 Q100 97 70 103 Z" fill="#FFFDF8" stroke="${secondary}" stroke-width="2"/>
    <!-- 眉眼 -->
    <path d="M78 124 Q86 119 94 123" fill="none" stroke="${secondary}" stroke-width="2" stroke-linecap="round"/>
    <path d="M106 123 Q114 119 122 124" fill="none" stroke="${secondary}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="86" cy="131" r="3.2" fill="${INK}"/>
    <circle cx="114" cy="131" r="3.2" fill="${INK}"/>
    <path d="M100 128 L98 140 L103 141" fill="none" stroke="${GOLD_DARK}" stroke-width="1.5" stroke-linecap="round"/>

    ${faceDetail}
    ${emblem}
  `);
}

/** A 牌四花色华丽徽章 */
function buildAceSvg(suit) {
  const isRed = suit === 'H' || suit === 'D';
  const primary = isRed ? RED : INK;
  let shape = '';

  if (suit === 'S') {
    // 黑桃 A：最经典的大黑桃 + 内嵌鎏金星花
    shape = `
      <path d="M100 54 C100 54, 152 104, 152 138 C152 162, 132 174, 114 164 C110 161, 106 157, 104 152 C105 174, 114 192, 126 204 L74 204 C86 192, 95 174, 96 152 C94 157, 90 161, 86 164 C68 174, 48 162, 48 138 C48 104, 100 54, 100 54 Z"
        fill="${primary}" stroke="${GOLD}" stroke-width="3.2"/>
      <path d="M100 76 C100 76, 134 112, 134 134 C134 148, 122 154, 110 146 L100 138 L90 146 C78 154, 66 148, 66 134 C66 112, 100 76, 100 76 Z"
        fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.8" opacity="0.85"/>
      <polygon points="100,104 109,122 100,136 91,122" fill="${GOLD_LIGHT}"/>
    `;
  } else if (suit === 'H') {
    shape = `
      <path d="M100 198 C100 198, 44 156, 44 110 C44 82, 66 66, 86 76 C93 80, 98 86, 100 92 C102 86, 107 80, 114 76 C134 66, 156 82, 156 110 C156 156, 100 198, 100 198 Z"
        fill="${primary}" stroke="${GOLD}" stroke-width="3.2"/>
      <path d="M100 180 C100 180, 60 146, 60 112 C60 94, 74 84, 88 92 C94 96, 98 101, 100 106 C102 101, 106 96, 112 92 C126 84, 140 94, 140 112 C140 146, 100 180, 100 180 Z"
        fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.8" opacity="0.85"/>
      <polygon points="100,116 108,130 100,144 92,130" fill="${GOLD_LIGHT}"/>
    `;
  } else if (suit === 'C') {
    shape = `
      <g fill="${primary}" stroke="${GOLD}" stroke-width="3">
        <circle cx="100" cy="88" r="30"/>
        <circle cx="68" cy="136" r="29"/>
        <circle cx="132" cy="136" r="29"/>
        <path d="M92 140 L108 140 L122 204 L78 204 Z"/>
      </g>
      <circle cx="100" cy="122" r="10" fill="${GOLD_LIGHT}"/>
      <circle cx="100" cy="88" r="10" fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.6" opacity="0.8"/>
      <circle cx="68" cy="136" r="10" fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.6" opacity="0.8"/>
      <circle cx="132" cy="136" r="10" fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.6" opacity="0.8"/>
    `;
  } else {
    // 方块 A
    shape = `
      <polygon points="100,52 158,130 100,208 42,130" fill="${primary}" stroke="${GOLD}" stroke-width="3.2"/>
      <polygon points="100,74 140,130 100,186 60,130" fill="none" stroke="${GOLD_LIGHT}" stroke-width="1.8" opacity="0.9"/>
      <polygon points="100,104 118,130 100,156 82,130" fill="${GOLD_LIGHT}"/>
    `;
  }

  return wrapSvg(`
    ${ornateFrame(primary)}
    <circle cx="100" cy="130" r="68" fill="none" stroke="${GOLD}" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.55"/>
    ${shape}
  `);
}

const ART_SPECS = [
  ['joker_big.png', buildJokerSvg(true)],
  ['joker_small.png', buildJokerSvg(false)],
  ['court_j_red.png', buildCourtSvg('J', true)],
  ['court_j_ink.png', buildCourtSvg('J', false)],
  ['court_q_red.png', buildCourtSvg('Q', true)],
  ['court_q_ink.png', buildCourtSvg('Q', false)],
  ['court_k_red.png', buildCourtSvg('K', true)],
  ['court_k_ink.png', buildCourtSvg('K', false)],
  ['ace_S.png', buildAceSvg('S')],
  ['ace_H.png', buildAceSvg('H')],
  ['ace_C.png', buildAceSvg('C')],
  ['ace_D.png', buildAceSvg('D')],
];

let totalBytes = 0;
for (const [filename, svg] of ART_SPECS) {
  const resvg = new Resvg(svg, {
    background: 'rgba(0, 0, 0, 0)',
    fitTo: { mode: 'width', value: 240 },
  });
  const pngBuffer = resvg.render().asPng();
  const targetPath = path.join(outDir, filename);
  fs.writeFileSync(targetPath, pngBuffer);
  totalBytes += pngBuffer.length;
}

console.log(
  `[generate-card-art] Generated ${ART_SPECS.length} crisp PNG illustrations in miniprogram/assets/cards (total ${(totalBytes / 1024).toFixed(1)} KB)`
);
