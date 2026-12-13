# 瞪眼茶馆（dengyan-teahouse）

一款采用**现代新中式茶馆风**设计的原生微信小程序「四川带赖子干瞪眼」扑克牌游戏，支持 **2–8 人离线单人 AI 对战** 与 **微信云开发好友开房联机（+ AI 补位）**。

## 核心特性

- **正宗四川带赖子玩法**
  - 支持 2–6 人（默认 1 副 54 张）与 7–8 人大桌（自动切 2 副 108 张）。
  - 完整牌型：单张、对子、3 张起顺子（不含 2）、2 对起连对（不含 2）、3 张起普通炸弹（允许赖子叠加突破 4/8 张上限）、双王/三王/四王炸。
  - 大小王百搭赖子：常规禁单出，仅手牌仅剩最后 1 张王且处于先手时可兜底清手；选牌存在多义（如同时可当顺子与炸弹）时，轻点出牌上方预览胶囊一键切换，无弹窗打断。
  - 建房可选「赢家摸 1 张」或「全员各摸 1 张」，支持炸弹/王炸翻倍、个人春天翻倍、倍率封顶与同桌连打累计积分榜。
- **单机与联机双模式架构**
  - 零微信依赖的纯 TypeScript 核心引擎（`shared/engine/`）作为单一真相源，经 `scripts/sync-engine.mjs` 同步编译至小程序端与云函数端。
  - 单人 AI 模式离线零延迟直跑；好友联机采用微信云开发三表隔离（`rooms` / `player_hands` / `room_secrets`）+ 云函数数据库事务与 `turnSeq` 幂等锁，防止抓包偷牌与并发脏写。
- **竖屏茶馆交互体验**
  - 2–8 人自适应环绕座位、WXS 视图层 60fps 滑动连选、循环智能提示、Canvas 2D 炸弹/王炸/胜利粒子特效、离线合成轻量 WAV 音效与短震动、川味快捷短语气泡与回合倒计时托管。

## 目录结构

```text
dengyan-teahouse/
├── shared/engine/        # 纯 TS 规则、校验、提示、AI 与状态机引擎 + Vitest 单测
├── scripts/              # sync-engine.mjs（双端引擎同步）与 generate-sfx.mjs（音效合成）
├── miniprogram/          # 原生微信小程序（TS + WXML/WXSS/WXS + Canvas 2D）
├── cloudfunctions/       # 微信云函数（roomManager / gameAction）与 db-rules.json
├── docs/                 # 设计文档与实施计划
└── DEPLOY.md             # 替换 AppID、开通云开发与体验版联机完整清单
```

## 快速开始

### 1. 本地测试与校验
```bash
npm install
npm run verify   # 同步双端引擎 + TypeScript 检查 + 运行全套 Vitest 测试
```

### 2. 微信开发者工具体验单机版
1. 打开微信开发者工具，选择**导入项目**，目录指向本仓库根目录。
2. 直接使用测试号或个人 AppID 即可运行 2–8 人单机 AI 茶局（无需开通云开发）。

### 3. 开启微信好友联机
请参考 [DEPLOY.md](./DEPLOY.md)，完成替换 `project.config.json` AppID、配置 `miniprogram/config/env.ts` 云环境 ID、创建 3 个集合并粘贴安全规则、上传部署 2 个云函数即可邀微信好友扫码开黑。
