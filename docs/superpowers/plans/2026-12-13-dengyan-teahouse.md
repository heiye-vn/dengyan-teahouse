# 瞪眼茶馆（dengyan-teahouse）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建「瞪眼茶馆」原生微信小程序（支持 2–8 人四川带赖子干瞪眼、本地零延迟单机 AI 对战、微信云开发三表隔离好友联机与现代新中式茶馆风竖屏牌桌）。

**Architecture:** 采用方案 A——将零微信依赖的纯 TypeScript 规则、提示、状态机与 AI 引擎置于 `shared/engine` 作为单一真相源，通过 `scripts/sync-engine.mjs` 同步编译至小程序端 `miniprogram/engine` 与云函数端 `cloudfunctions/gameAction/engine`；小程序页面只面向统一接口 `IRoomService` 编程（本地直跑 `LocalRoomService` / 云开发 `CloudRoomService`）；云端拆 `rooms` / `player_hands` / `room_secrets` 三表配合数据库事务与 `turnSeq` 乐观锁防偷牌与防并发脏写。

**Tech Stack:** TypeScript 5, Vitest, esbuild, 原生微信小程序 (WXML / WXSS / WXS / Canvas 2D), 微信云开发 (CloudBase Node.js 18 云函数 + 云数据库事务与实时监听).

**Spec:** `docs/superpowers/specs/2026-12-13-dengyan-teahouse-design.md`

## Global Constraints

- 产品名：`瞪眼茶馆`；目录：`dengyan-teahouse`；竖屏原生微信小程序，不做横屏、不做商业化/实名/历史战绩库、不使用云存储上传头像。
- 占位配置：`project.config.json` 中 `appid` 为 `wxxxxxxxxxxxxxxxxx`；`miniprogram/config/env.ts` 中 `CLOUD_ENV_ID` 为 `your-cloud-env-id`，未配置云环境时单机模式可完整无报错运行。
- 规则底线：点数 `3(3)..A(14), 2(15), SJ(16), BJ(17)`；大小王等价百搭赖子；常规禁单出王，仅手牌剩最后 1 张王且处于先手时可单出清手；顺子 `L>=3` 与连对 `P>=2` 均不含 `2`；普通炸弹 `K>=3` 允许赖子突破 4/8 张自然上限，同张同点不可互压；王炸 `J>=2` 永远压所有普通炸弹（`4王 > 3王 > 2王`）；赖子多义性跟牌默认优先同牌型压制、先手按 `炸弹 > 连对 > 顺子 > 对子` 且主点数降序，前端通过出牌预览胶囊切换并透传 `preferredOption`。
- 计分底线：底分默认 `1`，每出普通炸弹 `×2`、王炸 `×2`，输家全程 `playCount === 0` 春天个人 `×2`，受 `maxMultiplier` 封顶（默认 `32`，`0` 为不封顶），零和累计至 `seats[i].totalScore`，下局庄家为上局赢家。
- 联机安全底线：`rooms` 只读公开态、`player_hands` 仅 `_openid == auth.openid` 可读、`room_secrets` 仅云函数可读；所有对局写操作在云函数事务中校验 `turnSeq` 与 `version`。

## Review Focus

1. **赖子跟牌跨牌型歧义**：上家出 `3-4-5`，下家选 `5 + 双王` 同时合法于顺子 `4-5-6` 与炸弹 `555`，必须返回全部合法解、跟牌默认首推顺子，且当玩家通过 `preferredOption` 显式选炸弹提交时，状态机必须正确记入炸弹倍率 ×2（锁定于 Task 2 & Task 4）。
2. **仅剩单王的跟牌拦截与先手兜底**：手牌仅剩 1 张王时，跟牌状态提交单王必须判非法；全员过后轮到该玩家先手，提交单王必须合法并立即判胜（锁定于 Task 2 & Task 4）。
3. **牌堆见底与 `ALL_PLAYERS` 不足额摸牌**：5 人局 `ALL_PLAYERS` 模式下牌堆仅剩 2 张时，仅从本轮赢家顺时针摸走 2 张不越界、手牌不含 `undefined`；牌堆为 0 后再次清桌直接跳过摸牌正常继续（锁定于 Task 4）。
4. **并发 AI 步进与超时托管幂等竞争**：多个客户端同时调用 `STEP_AI` 或 `TIMEOUT_TICK` 携带同一 `expectedTurnSeq`，云函数事务必须只执行一次状态推进，其余返回 `NOOP`；未到 `turnDeadline` 的提前 `TIMEOUT_TICK` 必须拒绝（锁定于 Task 5）。
5. **占位云环境降级与双端引擎一致性**：占位 `CLOUD_ENV_ID` 下调用 `isCloudConfigured()` 返回 `false` 且不触发未捕获 `wx.cloud` 异常；`sync-engine` 产出的小程序端与云函数端产物导出与 `shared/engine` 完全一致（锁定于 Task 1 & Task 6）。

---

## File Structure

- `package.json`, `tsconfig.json`, `project.config.json`, `project.private.config.json`, `.gitignore` — 根工程与小程序占位配置
- `scripts/sync-engine.mjs` — 用 esbuild 将 `shared/engine` 编译输出至 `miniprogram/engine/index.js`（及 `.d.ts`）与 `cloudfunctions/gameAction/engine/index.js`
- `shared/engine/types.ts` — 全局类型契约
- `shared/engine/deck.ts` — 1/2 副牌生成、洗牌、发牌、理牌排序
- `shared/engine/validator.ts` — 牌型识别、赖子多义性解析、压制比较
- `shared/engine/hint.ts` — 智能提示候选枚举与代价排序
- `shared/engine/ai.ts` — AI 决策与超时默认代打策略
- `shared/engine/reducer.ts` — 纯函数牌局状态机与零和结算
- `shared/engine/index.ts` — 引擎统一入口
- `shared/engine/__tests__/*.test.ts` — 完整 Vitest 测试套件
- `cloudfunctions/roomManager/` — 建房、进房、离房、增删 AI、准备、连打新局
- `cloudfunctions/gameAction/` — 开局、出牌、过牌、AI 步进、超时托管、托管切换、快捷短语
- `cloudfunctions/__tests__/cloud.test.ts` — 基于内存 Mock CloudDB 的事务与并发集成测试
- `DEPLOY.md` — 占位配置替换、云开发集合与安全规则 JSON、云函数部署与体验版联机清单
- `miniprogram/config/env.ts` — 占位云环境 ID 与默认配置
- `miniprogram/utils/{profile,seatLayout,audio}.ts` — 茶馆头像/昵称/AI 雅号、2–8 人竖屏座位坐标、轻量音效与短震动
- `miniprogram/services/{roomService,localRoomService,cloudRoomService}.ts` — 统一服务接口与单机/云开发双实现
- `miniprogram/components/{playing-card,hand-fan,fx-canvas,settlement-modal}/` — 核心牌桌组件与 WXS 滑牌
- `miniprogram/pages/{home,room,table}/` — 茶馆首页、等待大厅、竖屏主牌桌

---

### Task 1: 工程初始化、类型契约、引擎同步脚本与牌库模块 (`deck.ts`)

**Files:**
- Create: `package.json`, `tsconfig.json`, `project.config.json`, `.gitignore`
- Create: `scripts/sync-engine.mjs`
- Create: `shared/engine/types.ts`, `shared/engine/deck.ts`
- Test: `shared/engine/__tests__/deck.test.ts`

**Interfaces:**
- Produces (`shared/engine/types.ts`):
  - `RankValue = 3|4|5|6|7|8|9|10|11|12|13|14|15|16|17`
  - `Suit = 'S'|'H'|'C'|'D'|'JOKER'`
  - `Card = { id: string; deckIndex: 0|1; suit: Suit; rank: RankValue }`
  - `PlayType = 'SINGLE'|'PAIR'|'STRAIGHT'|'CONSECUTIVE_PAIRS'|'BOMB'|'JOKER_BOMB'`
  - `PlayOption = { type: PlayType; primaryRank: RankValue; length: number; resolvedRanks: RankValue[]; wildcardBindings: Array<{ cardId: string; asRank: RankValue }>; label: string }`
  - `PlayIntent = { type: PlayType; primaryRank: RankValue }`
  - `LastPlay = { seatIndex: number; option: PlayOption; cards: Card[] }`
  - `DrawMode = 'WINNER_ONLY'|'ALL_PLAYERS'`
  - `RoomConfig = { maxPlayers: number; deckCount: 1|2; drawMode: DrawMode; maxMultiplier: 0|16|32|64; baseScore: number; turnTimeoutSec: number }`
  - `SeatInfo`, `RoundSummaryItem`, `EmoteEvent`, `RoomStatus`, `RoomState`, `RoomSecrets`, `TableViewState`
- Produces (`shared/engine/deck.ts`):
  - `isJoker(card: Card): boolean`
  - `rankLabel(rank: RankValue): string`
  - `createDeck(deckCount: 1 | 2): Card[]`
  - `shuffleDeck(cards: Card[], rng?: () => number): Card[]`
  - `sortHand(cards: Card[], order?: 'desc' | 'asc'): Card[]`
  - `dealOpeningHands(deck: Card[], playerCount: number, dealerSeat: number): { hands: Card[][]; remainingDeck: Card[] }`

- [ ] **Step 1: 初始化 Git 仓库、根目录配置文件与依赖**
  - 初始化 `git init`；创建 `.gitignore`（忽略 `node_modules`、`miniprogram/miniprogram_npm`、`.DS_Store`）。
  - 创建 `package.json`：配置 `devDependencies`（`typescript`, `vitest`, `esbuild`, `miniprogram-api-typings`）与脚本 `test: "vitest run"`, `typecheck: "tsc --noEmit"`, `sync-engine: "node scripts/sync-engine.mjs"`。
  - 创建 `tsconfig.json`（严格模式，覆盖 `shared/` 与 `miniprogram/`）与 `project.config.json`（`appid: "wxxxxxxxxxxxxxxxxx"`, `miniprogramRoot: "miniprogram/"`, `cloudfunctionRoot: "cloudfunctions/"`, `compileType: "miniprogram"`, 启用 TS 编译）。
  - 运行 `npm install` 安装开发依赖。

- [ ] **Step 2: 创建 `shared/engine/types.ts`**
  - 按 Interfaces 块与 Spec 第 4、5.4 节定义全部不可变数据结构与默认常量 `DEFAULT_ROOM_CONFIG`（`maxPlayers: 4, deckCount: 1, drawMode: 'WINNER_ONLY', maxMultiplier: 32, baseScore: 1, turnTimeoutSec: 25`）。

- [ ] **Step 3: 编写 `deck.ts` 失败测试**
  - 在 `shared/engine/__tests__/deck.test.ts` 中断言：
    - `createDeck(1)` 返回 54 张唯一 `id` 牌（含 1 小王 `rank=16`、1 大王 `rank=17`）；`createDeck(2)` 返回 108 张唯一 `id` 牌（含 2 小王、2 大王）。
    - `dealOpeningHands(deck, 4, 2)` 令座位 2 获得 6 张、其余 3 席各 5 张、剩余牌堆 33 张且总牌无重复/无丢失。
    - `dealOpeningHands(createDeck(2), 8, 0)` 令座位 0 获得 6 张、其余 7 席各 5 张、剩余牌堆 67 张。
    - `sortHand(cards, 'desc')` 按 `BJ(17) > SJ(16) > 2(15) > A(14) > ... > 3(3)` 降序，`'asc'` 反序。

- [ ] **Step 4: 运行测试确认失败**
  - Run: `npx vitest run shared/engine/__tests__/deck.test.ts`
  - Expected: FAIL (`deck.ts` not found / exports missing)

- [ ] **Step 5: 实现 `shared/engine/deck.ts` 与 `scripts/sync-engine.mjs`**
  - 实现 `deck.ts`（Fisher-Yates 洗牌支持注入 `rng` 便于确定性单测；每手发牌默认调用 `sortHand(..., 'desc')`）。
  - 实现 `scripts/sync-engine.mjs`：使用 `esbuild` 将 `shared/engine/index.ts` 打包为 CommonJS 模块分别输出至 `miniprogram/engine/index.js` 与 `cloudfunctions/gameAction/engine/index.js`，并同步生成类型声明桥接 `miniprogram/engine/index.d.ts`（re-export `../../shared/engine/index`）。先创建占位 `shared/engine/index.ts` 导出 `types` 与 `deck`。

- [ ] **Step 6: 运行测试与同步脚本验证**
  - Run: `npx vitest run shared/engine/__tests__/deck.test.ts && npm run sync-engine`
  - Expected: 全部 PASS，且 `miniprogram/engine/index.js` 与 `cloudfunctions/gameAction/engine/index.js` 成功生成并可被 `node -e` 导入调用 `createDeck(1).length === 54`。

- [ ] **Step 7: Commit**
  - `git add . && git commit -m "feat: 初始化工程骨架、类型契约、牌库与引擎同步脚本"`

---

### Task 2: 核心牌型识别、赖子多义性消歧与压制校验 (`validator.ts`)

**Files:**
- Create: `shared/engine/validator.ts`
- Test: `shared/engine/__tests__/validator.test.ts`

**Interfaces:**
- Consumes: `Card`, `PlayType`, `PlayOption`, `PlayIntent`, `LastPlay`, `RankValue` from `./types`; `isJoker`, `rankLabel` from `./deck`
- Produces (`shared/engine/validator.ts`):
  - `enumeratePatterns(cards: Card[], options?: { allowLoneJokerLead?: boolean }): PlayOption[]`
  - `canBeat(candidate: PlayOption, lastPlay: LastPlay | null): boolean`
  - `resolveValidPlays(cards: Card[], lastPlay: LastPlay | null, handSize: number): PlayOption[]`
  - `matchPlayOption(cards: Card[], lastPlay: LastPlay | null, handSize: number, preferred?: PlayIntent): PlayOption | null`

- [ ] **Step 1: 编写 `validator.ts` 完备失败测试（含 Review Focus #1 & #2）**
  - 在 `shared/engine/__tests__/validator.test.ts` 中覆盖并断言：
    - **单张**：`5` 只能被 `6` 或 `2` 压，不能被 `7` 或 `A` 压；`A` 只能被 `2` 压；`2` 不能被任何单张压。
    - **单王规则（Review Focus #2）**：`handSize=3` 时单王先手返回 `[]`；`handSize=1` 且 `lastPlay=null` 时单王合法（`SINGLE` 兜底）；`handSize=1` 且 `lastPlay` 为单张 `5` 时单王返回 `[]`（跟牌禁单王）。
    - **对子与赖子**：`5+SJ` 合法为 `PAIR(5)` 可压 `44` 不可压 `55`；`2+BJ` 合法为 `PAIR(2)` 可压 `AA`。
    - **顺子**：`3-4-5` 被 `4-5-6` 压，不被 `5-6-7` 或 `4-5-6-7` 压；`Q-K-A` 合法，`K-A-2` 与 `A-2-3` 非法；`4, 6, SJ` 解为 `4-5-6`；`5, 6, SJ` 先手返回 `[5-6-7, 4-5-6]`（主点数降序）；`Q, K, SJ` 只解 `Q-K-A` 与 `J-Q-K` 不越界到 `2`；全赖子 3 张算 `JOKER_BOMB` 不算顺子。
    - **连对**：`33-44` 被 `44-55` 压，不被 `55-66` 压；`3, 3, 4, SJ` 合法为 `33-44`；`A, A, 2, 2` 非法。
    - **普通炸弹与赖子叠加**：`333` 压非炸弹；`444` 压 `333`、`222` 压 `AAA`；`3333` 压 `222`；1 副牌 `3333+SJ` 合法为 5 张炸并压 `2222`；2 副牌 6 炸压 5 炸；同张同点（如自然 `555` vs 软 `55+SJ`）互不可压。
    - **王炸**：`SJ+BJ` 合法为 `JOKER_BOMB(length=2)` 压 4 炸及 8 炸；2 副牌 `3王` 压 `2王`、`4王` 压 `3王`；同张王炸不可互压。
    - **赖子跟牌跨牌型歧义（Review Focus #1）**：上家出 `3-4-5`，下家选 `5 + SJ + BJ`，`resolveValidPlays` 返回 `[STRAIGHT(6), BOMB(5)]`（默认首推顺子 `4-5-6` 避免误翻倍，备选 `555` 炸弹）；传入 `preferred: { type: 'BOMB', primaryRank: 5 }` 时 `matchPlayOption` 命中 `BOMB(5)`；上家出 `33-44`，下家选 `5, 5, SJ, BJ` 返回 `[CONSECUTIVE_PAIRS(5), BOMB(5)]`。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `npx vitest run shared/engine/__tests__/validator.test.ts`
  - Expected: FAIL (`validator.ts` not found)

- [ ] **Step 3: 实现 `shared/engine/validator.ts`**
  - 核心算法要点：
    - 拆分自然牌与赖子数组；纯赖子且数量 `>= 2` 生成 `JOKER_BOMB`；单王仅当 `allowLoneJokerLead === true` 时生成兜底 `SINGLE`。
    - 顺子枚举：滑动窗口遍历 `start = 3..(14 - L + 1)`，校验所有自然牌各最多 1 张且均落入窗口内，赖子补齐空位并记录 `wildcardBindings`。
    - 连对枚举：偶数长度 `2P >= 4`，滑动窗口遍历 `start = 3..(14 - P + 1)`，校验所有自然牌同点最多 2 张且均落入窗口，所需赖子数 `== jokers.length`。
    - 普通炸弹：所有自然牌同点数且至少 1 张自然牌、总张数 `>= 3`（不设 4/8 张上限）。
    - 排序规则：跟牌时按 `同牌型压制优先 > 炸弹 > 王炸`，同级按主点数升/降序稳定排；先手时按 `JOKER_BOMB > BOMB > CONSECUTIVE_PAIRS > STRAIGHT > PAIR > SINGLE`，同牌型按主点数降序。

- [ ] **Step 4: 运行测试验证全部通过**
  - Run: `npx vitest run shared/engine/__tests__/validator.test.ts`
  - Expected: 全部 PASS。

- [ ] **Step 5: Commit**
  - `git add shared/engine/validator.ts shared/engine/__tests__/validator.test.ts && git commit -m "feat: 实现四川带赖子牌型识别、多义性消歧与压制校验引擎"`

---

### Task 3: 智能提示引擎 (`hint.ts`) 与 AI 决策引擎 (`ai.ts`)

**Files:**
- Create: `shared/engine/hint.ts`, `shared/engine/ai.ts`
- Test: `shared/engine/__tests__/hint-ai.test.ts`

**Interfaces:**
- Consumes: `Card`, `PlayOption`, `LastPlay` from `./types`; `resolveValidPlays`, `canBeat` from `./validator`; `isJoker` from `./deck`
- Produces (`shared/engine/hint.ts`):
  - `HintCandidate = { cardIds: string[]; cards: Card[]; option: PlayOption; wildcardUsed: number }`
  - `getHints(hand: Card[], lastPlay: LastPlay | null): HintCandidate[]`
- Produces (`shared/engine/ai.ts`):
  - `AiContext = { opponentMinCards: number; deckRemaining: number }`
  - `AiDecision = { action: 'PLAY'; cardIds: string[]; option: PlayOption } | { action: 'PASS' }`
  - `chooseAiMove(hand: Card[], lastPlay: LastPlay | null, context: AiContext): AiDecision`
  - `chooseTimeoutMove(hand: Card[], lastPlay: LastPlay | null): AiDecision`

- [ ] **Step 1: 编写 `hint.ts` 与 `ai.ts` 失败测试**
  - 在 `shared/engine/__tests__/hint-ai.test.ts` 中断言：
    - `getHints` 跟单张 `5`（手牌含 `6, 2, 7, 7, 7`）按序优先推荐 `[6]`, `[2]`, `[7,7,7]`（不耗赖子普通压制 < `2` < 炸弹）。
    - `getHints` 跟顺子 `3-4-5`（手牌含 `4, 6, SJ`）能推荐赖子顺子 `4-5-6` 且正确标注 `wildcardUsed: 1`。
    - `getHints` 跟对子 `55`（手牌含 `6, SJ, 9, 9, 9`）优先推荐 `6+SJ` 对子而非拆/交炸弹 `999`。
    - `getHints` 先手手牌只剩 `[BJ]` 时返回兜底单出 `[BJ]`；跟牌时手牌只剩 `[BJ]` 返回 `[]`。
    - `chooseAiMove` 存在一步清手牌型（如手牌正好组成顺子 `4-5-6` 或对子 `77`）时直接出完获胜。
    - `chooseAiMove` 常规局势（`opponentMinCards: 5`）不为了压小单张 `4` 而拆手里的三张炸 `888` 或交王炸；残局拦截（`opponentMinCards: 1`）时积极出 `2` 或炸弹压制阻止对手清手。
    - `chooseTimeoutMove` 跟牌状态固定返回 `{ action: 'PASS' }`；先手状态固定返回合法出牌且通过 `resolveValidPlays` 校验。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `npx vitest run shared/engine/__tests__/hint-ai.test.ts`
  - Expected: FAIL

- [ ] **Step 3: 实现 `shared/engine/hint.ts` 与 `shared/engine/ai.ts`**
  - `hint.ts`：针对跟牌目标定向构造候选（避免 2 副牌大满手组合爆炸）：目标为单张仅构造 `r+1` 与 `2`；目标为对子仅构造 `r+1` 与 `22`（0 赖子优先于 1 赖子）；目标为顺子/连对仅构造严格大 1 点目标窗口（按需补赖子）；再附加全部可行普通炸弹（按张数升序、点数升序、少耗赖子优先）与王炸；对候选按 `(option.type, option.primaryRank, cardCount, wildcardUsed)` 去重。先手模式枚举可行小顺/连对/对子/单张/炸弹。
  - `ai.ts`：利用 `getHints` 与基础手牌评分函数（统计孤牌、顺子/连对、炸弹保留值）做出清晰、低耗时决策；残局 `opponentMinCards <= 2` 提升压制分避免放跑。

- [ ] **Step 4: 运行测试验证全部通过**
  - Run: `npx vitest run shared/engine/__tests__/hint-ai.test.ts`
  - Expected: 全部 PASS。

- [ ] **Step 5: Commit**
  - `git add shared/engine/hint.ts shared/engine/ai.ts shared/engine/__tests__/hint-ai.test.ts && git commit -m "feat: 实现智能提示与 AI 决策引擎"`

---

### Task 4: 纯函数状态机、结算引擎 (`reducer.ts`) 与完整引擎导出

**Files:**
- Create: `shared/engine/reducer.ts`
- Modify: `shared/engine/index.ts`
- Test: `shared/engine/__tests__/reducer.test.ts`

**Interfaces:**
- Consumes: Task 1–3 全部核心类型、牌库、校验与 AI 模块
- Produces (`shared/engine/reducer.ts`):
  - `EngineResult = { room: RoomState; secrets: RoomSecrets; hands: Record<number, Card[]>; event: 'STARTED'|'PLAYED'|'PASSED'|'ROUND_CLEARED'|'ROUND_OVER' }`
  - `createInitialRoom(roomId: string, roomCode: string, hostSeat: SeatInfo, config?: Partial<RoomConfig>): RoomState`
  - `startRound(room: RoomState, rng?: () => number, now?: number): EngineResult`
  - `applyPlay(room: RoomState, secrets: RoomSecrets, hands: Record<number, Card[]>, seatIndex: number, cardIds: string[], preferred?: PlayIntent, now?: number): EngineResult`
  - `applyPass(room: RoomState, secrets: RoomSecrets, hands: Record<number, Card[]>, seatIndex: number, now?: number): EngineResult`
  - `applyAiOrTimeoutStep(room: RoomState, secrets: RoomSecrets, hands: Record<number, Card[]>, mode: 'AI'|'TIMEOUT', now?: number): EngineResult`
  - `computeRoundSummary(room: RoomState, hands: Record<number, Card[]>, winnerSeat: number): { summary: RoundSummaryItem[]; updatedSeats: SeatInfo[] }`
- Produces (`shared/engine/index.ts`): 完整导出 `types`, `deck`, `validator`, `hint`, `ai`, `reducer`。

- [ ] **Step 1: 编写 `reducer.ts` 失败测试（含 Review Focus #1, #2, #3 与 2/4/8 人模拟）**
  - 在 `shared/engine/__tests__/reducer.test.ts` 中断言：
    - 非当前回合玩家出牌、提交重复/不拥有牌 ID、先手强行 `PASS` 均抛出明确中文错误码。
    - **跨牌型意图（Review Focus #1）**：上家出 `3-4-5`，下家提交 `5+SJ+BJ` 不传 `preferred` 按顺子 `4-5-6` 落库（`multiplier` 仍为 1）；传 `preferred: { type: 'BOMB', primaryRank: 5 }` 按炸弹 `555` 落库（`multiplier` 翻倍为 2，`bombCount === 1`）。
    - **单王先手获胜（Review Focus #2）**：最后 1 张牌为大王的玩家在先手出完该王后立即触发 `ROUND_OVER` 并成为赢家。
    - **摸牌与牌堆见底（Review Focus #3）**：
      - `WINNER_ONLY` 全员过后仅 `lastPlay.seatIndex` 摸 1 张，轮转回该赢家先手。
      - `ALL_PLAYERS` 5 人局且 `deck.length === 2` 时，全员过后仅从 `lastPlay.seatIndex` 起顺时针前 2 人各摸 1 张，牌堆归零、无 `undefined`；下一轮牌堆为 0 时再次清桌直接跳过摸牌。
    - **结算与封顶**：2 次炸弹（`globalMultiplier=4`）+ 某输家 `playCount===0` 春天（`×2 = 8`）+ 某输家已出过牌（`×1 = 4`），验证零和扣分与 `totalScore` 累加，验证 `maxMultiplier=32` 封顶生效、`maxMultiplier=0` 不封顶，以及连打下一局 `dealerSeat === winnerSeat`。
    - **全自动 AI 压力模拟**：分别以 2 人（1 副）、4 人（1 副）、8 人（2 副）连跑 10 局完整牌局，每局必在合理步数内正常收敛至 `ROUND_OVER` 且总积分之和恒等于 `0`。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `npx vitest run shared/engine/__tests__/reducer.test.ts`
  - Expected: FAIL

- [ ] **Step 3: 实现 `shared/engine/reducer.ts` 并补齐 `shared/engine/index.ts`**
  - 纯函数不可变更新，清晰维护 `turnSeq += 1`、`version += 1`、`turnDeadline = now + config.turnTimeoutSec * 1000`、`lastActionText`（如 `过`、`炸弹 555`、`王炸`）。

- [ ] **Step 4: 运行全套引擎测试并同步双端产物**
  - Run: `npm test && npm run sync-engine && npm run typecheck`
  - Expected: 全部单测 PASS、双端引擎同步成功、`tsc --noEmit` 零报错。

- [ ] **Step 5: Commit**
  - `git add shared/engine miniprogram/engine cloudfunctions/gameAction/engine && git commit -m "feat: 完成纯函数牌局状态机、零和结算与双端引擎同步"`

---

### Task 5: 微信云函数权威裁判 (`roomManager` & `gameAction`) 与部署清单 (`DEPLOY.md`)

**Files:**
- Create: `cloudfunctions/roomManager/package.json`, `cloudfunctions/roomManager/index.js`, `cloudfunctions/roomManager/handler.js`
- Create: `cloudfunctions/gameAction/package.json`, `cloudfunctions/gameAction/index.js`, `cloudfunctions/gameAction/handler.js`
- Create: `DEPLOY.md`, `cloudfunctions/db-rules.json`
- Test: `cloudfunctions/__tests__/cloud.test.ts`

**Interfaces:**
- Consumes: `cloudfunctions/gameAction/engine/index.js`（由 `sync-engine` 生成）
- Produces (`roomManager` actions):
  - `createRoom({ config, profile }) -> { ok, roomId, roomCode }`
  - `joinRoom({ roomCode, profile }) -> { ok, roomId }`
  - `leaveRoom({ roomId }) -> { ok }`
  - `addAi({ roomId }) -> { ok }`（仅房主）
  - `removeAi({ roomId, seatIndex }) -> { ok }`（仅房主）
  - `toggleReady({ roomId, ready }) -> { ok }`
  - `startNextRound({ roomId }) -> { ok }`（仅房主，将 `ROUND_OVER` 复位为 `WAITING` 或直接开新局）
- Produces (`gameAction` actions):
  - `START_GAME({ roomId })`（仅房主，校验满 2 人且全部人类已准备）
  - `PLAY_CARDS({ roomId, cardIds, preferredOption?, expectedTurnSeq })`
  - `PASS({ roomId, expectedTurnSeq })`
  - `STEP_AI({ roomId, expectedTurnSeq })`（事务幂等，返回 `NOOP` 若 `turnSeq` 不匹配或非 AI/托管回合）
  - `TIMEOUT_TICK({ roomId, expectedTurnSeq })`（事务校验 `now >= turnDeadline`，设 `autoPlay=true` 并代打）
  - `TOGGLE_AUTO_PLAY({ roomId, enabled })`
  - `SEND_EMOTE({ roomId, emoteId, text })`

- [ ] **Step 1: 编写云函数集成失败测试（含 Review Focus #4）**
  - 在 `cloudfunctions/__tests__/cloud.test.ts` 中构建轻量内存 Mock `db`（支持 `collection().doc().get/set/update`、`where().get()` 与 `runTransaction` 串行隔离），断言：
    - `roomManager`: 建房生成 6 位数字房号、好友加房落座、房主补 AI 至 4 人、非房主调用 `addAi` 被拒绝、满员加房被拒绝。
    - `gameAction`: `START_GAME` 后 `rooms` 不含任何手牌数组、`player_hands` 按 `${roomId}_${openid}` 分别写入 `_openid` 与本人手牌、`room_secrets` 写入 `deck` 与 `aiHands`。
    - **并发幂等（Review Focus #4）**：连续两次以相同 `expectedTurnSeq` 调用 `STEP_AI`，第一次推进 `turnSeq + 1`，第二次返回 `{ ok: true, noop: true }` 且状态不变。
    - **超时校验（Review Focus #4）**：`now < turnDeadline` 时调用 `TIMEOUT_TICK` 返回 `noop` 不触发托管；`now >= turnDeadline` 时自动设该玩家 `autoPlay: true` 并推进一回合。
    - `PLAY_CARDS` 使用错误 `openid`（非当前回合座次）被拒绝，使用正确 `openid` 原子更新三表。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `npx vitest run cloudfunctions/__tests__/cloud.test.ts`
  - Expected: FAIL

- [ ] **Step 3: 实现 `roomManager`、`gameAction`、`cloudfunctions/db-rules.json` 与 `DEPLOY.md`**
  - 将核心逻辑拆入 `handler.js`（依赖注入 `db`, `now`），`index.js` 仅负责初始化 `wx-server-sdk` 并提取 `cloud.getWXContext().OPENID` 透传给 `handler.js`，既可 100% 在本地 Vitest 跑通事务逻辑，也可直接上传微信云开发。
  - 在 `cloudfunctions/db-rules.json` 写出 `rooms`、`player_hands`、`room_secrets` 三张集合可直接复制粘贴的安全规则 JSON。
  - 在 `DEPLOY.md` 写出从替换 `project.config.json` AppID、配置 `miniprogram/config/env.ts`、建集合粘规则、上传部署两云函数到微信公众平台添加体验成员的完整清单。

- [ ] **Step 4: 运行测试验证全部通过**
  - Run: `npx vitest run cloudfunctions/__tests__/cloud.test.ts`
  - Expected: 全部 PASS。

- [ ] **Step 5: Commit**
  - `git add cloudfunctions DEPLOY.md && git commit -m "feat: 实现微信云函数三表事务裁判层与部署清单"`

---

### Task 6: 小程序全局配置、工具库、内置茶馆音效与双模式 `IRoomService`

**Files:**
- Create: `miniprogram/app.ts`, `miniprogram/app.json`, `miniprogram/app.wxss`
- Create: `miniprogram/config/env.ts`
- Create: `miniprogram/utils/profile.ts`, `miniprogram/utils/seatLayout.ts`, `miniprogram/utils/audio.ts`
- Create: `scripts/generate-sfx.mjs` -> 生成轻量本地 WAV 音效至 `miniprogram/assets/sfx/*.wav`
- Create: `miniprogram/services/roomService.ts`, `miniprogram/services/localRoomService.ts`, `miniprogram/services/cloudRoomService.ts`
- Test: `miniprogram/__tests__/services.test.ts`

**Interfaces:**
- Consumes: `miniprogram/engine/index.js`（及类型声明）
- Produces:
  - `miniprogram/config/env.ts`: `CLOUD_ENV_ID = 'your-cloud-env-id'`, `isCloudConfigured(): boolean`, `EMOTE_PRESETS`（5 条川味短语 + 4 个茶馆表情）
  - `miniprogram/utils/profile.ts`: `TEA_AVATARS`（8 款茶馆预设头像 `tea_01..tea_08` 含配色、图标符与称号）、`AI_NAMES`、`loadPlayerProfile()`, `savePlayerProfile()`
  - `miniprogram/utils/seatLayout.ts`: `computeOpponentSeats(seats: SeatInfo[], mySeatIndex: number): PositionedSeat[]`（支持 2–8 人映射至 `top | left | right` 区域与紧凑等级）
  - `miniprogram/services/roomService.ts`: `IRoomService`（`mode`, `subscribe`, `dispose`, `startGame`, `playCards`, `pass`, `toggleAutoPlay`, `sendEmote`, `addAi`, `removeAi`, `toggleReady`, `startNextRound`, `leaveRoom`）+ 全局当前房间句柄管理器 `setActiveRoomService / getActiveRoomService`

- [ ] **Step 1: 编写 `seatLayout`、`env` 与 `LocalRoomService` 失败测试（含 Review Focus #5）**
  - 在 `miniprogram/__tests__/services.test.ts` 中断言：
    - `isCloudConfigured()` 在默认占位 `'your-cloud-env-id'` 时返回 `false`（Review Focus #5）。
    - `computeOpponentSeats` 对 2、3、4、5、6、7、8 人均正确排除自己，保持从自己出发顺时针相对座次顺序，且 2–4 人为 `normal` 尺寸、5–8 人为 `compact` 尺寸，总数等于 `playerCount - 1`。
    - `LocalRoomService` 支持创建 4 人局、增删 AI、开局发牌、玩家合法出牌/过牌、自动推进 AI 回合、切换托管、发送快捷短语以及同桌连打下一局。

- [ ] **Step 2: 运行测试确认失败**
  - Run: `npx vitest run miniprogram/__tests__/services.test.ts`
  - Expected: FAIL

- [ ] **Step 3: 实现小程序入口、全局样式 Token、工具库、离线合成音效与双模式服务**
  - `app.wxss` 定义现代新中式茶馆 CSS 变量（深墨绿 `#0B221A / #163C2F`、暖胡桃木 `#4A2E1B`、哑光鎏金 `#D2AC67`、宣纸白 `#F7F2E7`、朱砂红 `#B8332A`）。
  - `scripts/generate-sfx.mjs` 用纯 Node Buffer 生成极小体积（每条 < 15KB）清脆 PCM WAV 音效：`play.wav`, `pass.wav`, `draw.wav`, `bomb.wav`, `tick.wav`, `win.wav`，存入 `miniprogram/assets/sfx/`；`audio.ts` 封装 `wx.createInnerAudioContext` 与 `wx.vibrateShort` 及本地静音偏好持久化。
  - `localRoomService.ts` 直接驱动 `miniprogram/engine`，内置 850ms AI 节奏定时器与 25s 回合超时托管定时器。
  - `cloudRoomService.ts` 封装 `wx.cloud.callFunction` + `rooms` & `player_hands` 双通道 `watch`、断线重连防抖与房主/最小在线座次 AI 步进节拍器（850ms）+ 超时兜底触发器。

- [ ] **Step 4: 生成音效并运行测试验证**
  - Run: `node scripts/generate-sfx.mjs && npx vitest run miniprogram/__tests__/services.test.ts && npm run typecheck`
  - Expected: 6 个 WAV 音效生成成功，全部测试 PASS，`tsc --noEmit` 零报错。

- [ ] **Step 5: Commit**
  - `git add miniprogram/app.* miniprogram/config miniprogram/utils miniprogram/services miniprogram/assets scripts/generate-sfx.mjs miniprogram/__tests__ && git commit -m "feat: 实现小程序全局配置、茶馆头像音效工具与单机/云开发双模式服务"`

---

### Task 7: 核心牌桌组件（扑克牌面、WXS 滑动选牌、Canvas 2D 特效、结算积分榜）

**Files:**
- Create: `miniprogram/components/playing-card/{index.ts,index.json,index.wxml,index.wxss}`
- Create: `miniprogram/components/hand-fan/{index.ts,index.json,index.wxml,index.wxss,hand.wxs}`
- Create: `miniprogram/components/fx-canvas/{index.ts,index.json,index.wxml,index.wxss}`
- Create: `miniprogram/components/settlement-modal/{index.ts,index.json,index.wxml,index.wxss}`

**Interfaces:**
- Produces:
  - `<playing-card card="{{item}}" size="lg|md|sm" selected="{{bool}}" highlighted="{{bool}}" asRankLabel="{{string}}" />`
  - `<hand-fan cards="{{hand}}" selectedIds="{{selectedIds}}" bind:selectionchange="onSelectionChange" />`（WXS 视图层 60fps 滑动连选，松手通过 `callMethod('commitSelection', indices)` 同步至逻辑层）
  - `<fx-canvas id="fxCanvas" />`（暴露组件实例方法 `playEffect(type: 'BOMB' | 'JOKER_BOMB' | 'WIN', label?: string)`）
  - `<settlement-modal visible="{{bool}}" summary="{{roundSummary}}" seats="{{seats}}" roundNumber="{{number}}" isHost="{{bool}}" bind:nextround="onNextRound" bind:exit="onExitRoom" />`

- [ ] **Step 1: 实现 `playing-card` 组件**
  - 象牙白 `#FAF6EE` 圆角牌面、细微温润边框与阴影；左上角大号高对比度点数与花色（黑桃/梅花 `#1C2321`，红桃/方块 `#B8332A`）；大小王以中式竖排篆印角标区分（大王朱砂印 / 小王黛绿印）；当传入 `asRankLabel` 时在右上角叠印哑光金「变 7」小徽章。

- [ ] **Step 2: 实现 `hand-fan` 组件与 `hand.wxs` 滑动连选**
  - 根据手牌张数动态计算水平重叠步距（5–14 张手牌在 375rpx–750rpx 屏宽内自适应居中不溢出）；`hand.wxs` 拦截 `touchstart / touchmove / touchend`，按触点 X 坐标直接给划过牌区间加 `.card-sweeping` 高亮类，松手时反转区间选中态并一次性回调逻辑层，避免滑动过程高频 `setData`。

- [ ] **Step 3: 实现 `fx-canvas` 顶层透明 Canvas 2D 特效组件**
  - 使用新版 `<canvas type="2d">`，平时不启动 `requestAnimationFrame` 零耗电；调用 `playEffect` 时按需启动约 1.2s–2.2s 动画循环（`BOMB` 暖金火星爆散 + 中心印章文字；`JOKER_BOMB` 朱砂鎏金王印冲屏冲击波；`WIN` 竹叶与金箔飘落），结束后清空画布休眠。

- [ ] **Step 4: 实现 `settlement-modal` 单局结算与同桌累计积分榜弹窗**
  - 新中式宣纸+胡桃木框风格弹层：顶部展示胜负横幅、本局炸弹次数与最终倍率；中间逐行展示每位玩家余牌数、春天徽章、本局得失分与**同桌累计总分排行**；底部房主可见「再来一局」主按钮，非房主显示「等待房主开新局」与「退出茶馆」。

- [ ] **Step 5: 类型检查验证**
  - Run: `npm run typecheck`
  - Expected: 零报错。

- [ ] **Step 6: Commit**
  - `git add miniprogram/components && git commit -m "feat: 实现扑克牌面、WXS 滑动选牌、Canvas 2D 特效与结算积分榜组件"`

---

### Task 8: 首页茶馆大厅、等待大厅、竖屏主牌桌联调与全量验收

**Files:**
- Create: `miniprogram/pages/home/{index.ts,index.json,index.wxml,index.wxss}`
- Create: `miniprogram/pages/room/{index.ts,index.json,index.wxml,index.wxss}`
- Create: `miniprogram/pages/table/{index.ts,index.json,index.wxml,index.wxss}`
- Test: `miniprogram/__tests__/smoke.test.ts`（静态页面路由、组件注册、配置完整性健全性断言）

**Interfaces:**
- Consumes: Task 6 服务与工具、Task 7 全部组件、`miniprogram/engine/index.js`

- [ ] **Step 1: 实现茶馆首页 `pages/home`**
  - 现代新中式茶馆牌匾视觉主区；玩家资料栏（点击切换 8 款茶馆预设头像 + `<input type="nickname">` 微信昵称快捷填充）；
  - 核心入口：
    - 「单人开茶局」：快速选择人数（2/4/6/8 人）与摸牌规则，创建 `LocalRoomService` 直进牌桌；
    - 「开好友房」：建房配置弹层（人数 2–8、牌副 1/2 副（7–8 人自动切 2 副）、摸牌模式、倍率封顶 16/32/64/不封顶），未配云环境时弹出友好配置引导并提示可先玩单机；
    - 「输入房号入座」：6 位数字房号输入与校验；
    - 「川味规则速览」弹窗（简明图解严格大 1 点、赖子百搭、炸弹叠加与春天翻倍）。

- [ ] **Step 2: 实现好友等待大厅 `pages/room`**
  - 支持从微信分享卡片 `onLoad(options.roomCode)` 直达进房；展示大号 6 位房间号（点击复制）、当前规则配置胶囊条、2–8 座次格子（头像、昵称、准备/房主/AI 标签）；
  - 房主可一键「+ AI 补位」或移除 AI 席位；支持 `<button open-type="share">` 转发茶馆邀请卡片；人类玩家准备与房主开局后自动跳转 `pages/table`。

- [ ] **Step 3: 实现核心竖屏主牌桌 `pages/table`**
  - 顶部安全区茶馆栏（返回确认、房号/单机标签、当前倍率、剩余牌堆张数、一键静音、总分榜抽屉、规则速览）。
  - 2–8 人自适应环绕对手席（应用 `computeOpponentSeats` 定位；展示茶馆头像、余牌小叠、过/出牌状态标签、当前行动鎏金呼吸框与倒计时数字、2.5s 川味快捷短语气泡）。
  - 中央公共出牌台（展示 `lastPlay` 牌组、出牌人姓名及赖子变身角标）。
  - 操作工具条：
    - 选中手牌实时调用本地 `resolveValidPlays` 计算合法解释，在出牌按钮上方渲染**牌型预览胶囊**；当合法解释 `>= 2` 时显示 `⇄` 切换标，轻点胶囊循环切换 `selectedOptionIndex`（无弹窗）；
    - 「过牌」「提示（循环调用 `getHints` 选中下一候选，无牌可压轻提示并高亮过牌）」「出牌」「排序切换（降/升序）」「快捷短语/表情弹板」；
    - 托管中时底部浮现「托管中 · 点击取消托管」条；
    - 监听 `lastPlay` 变化触发对应音效、短震动与 `fx-canvas` 粒子特效（炸弹/王炸/胜利），且本地/联机状态变化均做增量 `setData`。

- [ ] **Step 4: 编写项目配置与页面静态健全性测试并全量验收**
  - 在 `miniprogram/__tests__/smoke.test.ts` 中校验：`app.json` 注册的页面路径与所有组件 `usingComponents` 引用路径均真实存在、`project.config.json` 与 `miniprogram/config/env.ts` 占位配置完整、`miniprogram/engine/index.js` 与 `cloudfunctions/gameAction/engine/index.js` 同步产物均存在且可导出全部核心函数、6 个 WAV 音效文件均存在且非空。
  - Run: `npm run sync-engine && npm run typecheck && npm test`
  - Expected: 全部测试 suites 100% PASS，TypeScript 零报错。

- [ ] **Step 5: Commit**
  - `git add miniprogram/pages miniprogram/__tests__/smoke.test.ts && git commit -m "feat: 完成茶馆首页、等待大厅、竖屏主牌桌与全量验收测试"`

---

## Verification Checklist (Whole Project)

- [ ] `npm run sync-engine` — 双端共享引擎同步成功
- [ ] `npm run typecheck` — 全仓 TypeScript 零错误
- [ ] `npm test` — `shared/engine`、`cloudfunctions`、`miniprogram` 全部单测与集成测试 100% PASS
- [ ] 核对 `DEPLOY.md` 与 `cloudfunctions/db-rules.json` 可直接指导导入微信开发者工具与开通联机
