/**
 * 瞪眼茶馆 — 共享核心类型契约（单一真相源）
 */

/** 点数数值映射：3=3 .. A=14, 2=15, 小王=16, 大王=17 */
export type RankValue =
  | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14
  | 15
  | 16 | 17;

/** 非王普通点数（含 2） */
export type NormalRank = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

/** 顺子/连对可用点数（3..A，不含 2） */
export type SequenceRank = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/** 花色：S=黑桃 H=红桃 C=梅花 D=方块 JOKER=大小王 */
export type Suit = 'S' | 'H' | 'C' | 'D' | 'JOKER';

/** 单张扑克牌 */
export interface Card {
  /** 全局唯一 ID，例如 d0_S_3, d1_JOKER_17 */
  id: string;
  /** 牌副索引：0=第一副，1=第二副 */
  deckIndex: 0 | 1;
  suit: Suit;
  rank: RankValue;
}

/** 干瞪眼牌型枚举 */
export type PlayType =
  | 'SINGLE'
  | 'PAIR'
  | 'STRAIGHT'
  | 'CONSECUTIVE_PAIRS'
  | 'BOMB'
  | 'JOKER_BOMB';

/** 赖子映射关系：记录某张王在本次出牌中充当的点数 */
export interface WildcardBinding {
  cardId: string;
  asRank: RankValue;
}

/** 一手牌解析出的合法牌型选项 */
export interface PlayOption {
  type: PlayType;
  /** 主点数：单张/对子/炸弹为该点数；顺子/连对为最大点数；王炸为 17 */
  primaryRank: RankValue;
  /** 总张数（顺子为顺长，连对为 2*对数，炸弹/王炸为总张数） */
  length: number;
  /** 逻辑展开后的点数列表（升序） */
  resolvedRanks: RankValue[];
  /** 赖子变身映射 */
  wildcardBindings: WildcardBinding[];
  /** 面向 UI 的简洁中文牌型标签，例如 "顺子 4-5-6 (王→4,6)" */
  label: string;
}

/** 前端透传给引擎/云函数的牌型消歧意图 */
export interface PlayIntent {
  type: PlayType;
  primaryRank: RankValue;
}

/** 桌面上最后一次有效出牌 */
export interface LastPlay {
  seatIndex: number;
  option: PlayOption;
  cards: Card[];
}

/** 全员过牌后的摸牌模式 */
export type DrawMode = 'WINNER_ONLY' | 'ALL_PLAYERS';

/** 房间规则配置 */
export interface RoomConfig {
  /** 人数上限 2..8 */
  maxPlayers: number;
  /** 牌副数：1 或 2（7–8 人建房默认自动切 2） */
  deckCount: 1 | 2;
  /** 摸牌规则 */
  drawMode: DrawMode;
  /** 单人单局最高扣分封顶（0 表示不封顶；默认 40 分，按 1 分=0.1 元即 4 元封顶） */
  maxScoreCap: 0 | 20 | 40 | 80;
  /** 剩 1 张牌进入安全区免扣分（默认开启） */
  oneCardSafe: boolean;
  /** 兼容旧版倍率封顶字段（可选，未设 maxScoreCap 时回退） */
  maxMultiplier?: 0 | 16 | 32 | 64;
  /** 基础底分 */
  baseScore: number;
  /** 每回合思考倒计时（秒） */
  turnTimeoutSec: number;
}

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  maxPlayers: 4,
  deckCount: 1,
  drawMode: 'WINNER_ONLY',
  maxScoreCap: 40,
  oneCardSafe: true,
  baseScore: 1,
  turnTimeoutSec: 25,
};

/** 玩家资料（内置茶馆头像 + 昵称） */
export interface PlayerProfile {
  nickName: string;
  avatarId: string;
}

/** 座位信息（存放在公开 rooms 集合中，不含具体手牌） */
export interface SeatInfo {
  seatIndex: number;
  type: 'HUMAN' | 'AI';
  openid: string;
  nickName: string;
  avatarId: string;
  ready: boolean;
  online: boolean;
  autoPlay: boolean;
  cardCount: number;
  /** 本局累计出牌次数，0 表示被“春天/关门” */
  playCount: number;
  /** 桌面上该座位的最新动作短文本，如 "过"、"炸弹 555" */
  lastActionText: string;
  /** 同桌连打累计积分 */
  totalScore: number;
}

/** 单局结算行明细 */
export interface RoundSummaryItem {
  seatIndex: number;
  nickName: string;
  avatarId: string;
  isWinner: boolean;
  remainingCards: number;
  isSpring: boolean;
  /** 剩 1 张牌进入安全区免扣分 */
  isSafeZone: boolean;
  effectiveMultiplier: number;
  scoreDelta: number;
  totalScore: number;
}

/** 川味快捷短语 / 表情气泡事件 */
export interface EmoteEvent {
  seatIndex: number;
  emoteId: string;
  text: string;
  seq: number;
  timestamp: number;
}

export type RoomStatus = 'WAITING' | 'PLAYING' | 'ROUND_OVER' | 'CLOSED';

/** 房间公开状态（同步给同桌所有玩家，绝对不包含任何手牌数组与底牌） */
export interface RoomState {
  roomId: string;
  roomCode: string;
  hostOpenId: string;
  status: RoomStatus;
  config: RoomConfig;
  seats: SeatInfo[];
  roundNumber: number;
  dealerSeat: number;
  /** 剩余公共牌堆张数 */
  deckCount: number;
  currentTurnSeat: number;
  /** 严格单调递增的回合操作序号，用于幂等校验 */
  turnSeq: number;
  /** 当前回合服务端截止时间戳（毫秒） */
  turnDeadline: number;
  lastPlay: LastPlay | null;
  passCount: number;
  /** 当前全局倍率（炸弹/王炸翻倍） */
  multiplier: number;
  bombCount: number;
  jokerBombCount: number;
  winnerSeat: number | null;
  roundSummary: RoundSummaryItem[];
  lastEmote: EmoteEvent | null;
  version: number;
  updatedAt: number;
}

/** 服务端绝密牌堆与 AI 手牌（存在 room_secrets 集合，客户端不可读） */
export interface RoomSecrets {
  roomId: string;
  deck: Card[];
  aiHands: Record<number, Card[]>;
  version: number;
  updatedAt: number;
}

/** 小程序视图层订阅到的完整牌桌视图状态（公开桌态 + 仅本人手牌） */
export interface TableViewState {
  mode: 'LOCAL' | 'CLOUD';
  room: RoomState;
  mySeatIndex: number;
  myOpenId: string;
  myHand: Card[];
}
