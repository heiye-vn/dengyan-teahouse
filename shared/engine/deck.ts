import type { Card, NormalRank, RankValue, Suit } from './types';

const SUITS: Exclude<Suit, 'JOKER'>[] = ['S', 'H', 'C', 'D'];
const NORMAL_RANKS: NormalRank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

const SUIT_ORDER: Record<Suit, number> = {
  JOKER: 5,
  S: 4,
  H: 3,
  C: 2,
  D: 1,
};

const RANK_LABELS: Record<RankValue, string> = {
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
  15: '2',
  16: '小王',
  17: '大王',
};

/** 判断是否为大小王（百搭赖子） */
export function isJoker(card: Card): boolean {
  return card.rank === 16 || card.rank === 17;
}

/** 将内部点数数值转换为展示文本 */
export function rankLabel(rank: RankValue): string {
  return RANK_LABELS[rank];
}

/** 生成 1 副（54 张）或 2 副（108 张）带全局唯一 id 的标准扑克牌 */
export function createDeck(deckCount: 1 | 2): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < deckCount; d++) {
    const deckIndex = d as 0 | 1;
    for (const rank of NORMAL_RANKS) {
      for (const suit of SUITS) {
        cards.push({
          id: `d${deckIndex}_${suit}_${rank}`,
          deckIndex,
          suit,
          rank,
        });
      }
    }
    cards.push({
      id: `d${deckIndex}_JOKER_16`,
      deckIndex,
      suit: 'JOKER',
      rank: 16,
    });
    cards.push({
      id: `d${deckIndex}_JOKER_17`,
      deckIndex,
      suit: 'JOKER',
      rank: 17,
    });
  }
  return cards;
}

/** Fisher-Yates 洗牌，返回新数组不修改原数组 */
export function shuffleDeck(cards: Card[], rng: () => number = Math.random): Card[] {
  const result = cards.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

/** 理牌排序：默认降序（大王 > 小王 > 2 > A > ... > 3），同点数按花色稳定排序 */
export function sortHand(cards: Card[], order: 'desc' | 'asc' = 'desc'): Card[] {
  const dir = order === 'desc' ? -1 : 1;
  return cards.slice().sort((a, b) => {
    if (a.rank !== b.rank) {
      return (a.rank - b.rank) * dir;
    }
    if (a.suit !== b.suit) {
      return (SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]) * dir;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * 开局发牌：庄家发 6 张，其余每位玩家发 5 张，剩余作为公共牌堆
 */
export function dealOpeningHands(
  deck: Card[],
  playerCount: number,
  dealerSeat: number
): { hands: Card[][]; remainingDeck: Card[] } {
  if (playerCount < 2 || playerCount > 8) {
    throw new Error(`玩家人数必须在 2–8 之间，当前为 ${playerCount}`);
  }
  if (dealerSeat < 0 || dealerSeat >= playerCount) {
    throw new Error(`庄家座次越界：${dealerSeat}`);
  }
  const requiredCards = playerCount * 5 + 1;
  if (deck.length < requiredCards) {
    throw new Error(`牌堆数量不足：需要 ${requiredCards} 张，仅有 ${deck.length} 张`);
  }

  const rawHands: Card[][] = Array.from({ length: playerCount }, () => []);
  let cursor = 0;

  // 每人轮流发 5 轮
  for (let round = 0; round < 5; round++) {
    for (let offset = 0; offset < playerCount; offset++) {
      const seat = (dealerSeat + offset) % playerCount;
      rawHands[seat].push(deck[cursor++]);
    }
  }
  // 庄家额外多发第 6 张
  rawHands[dealerSeat].push(deck[cursor++]);

  const hands = rawHands.map((h) => sortHand(h, 'desc'));
  const remainingDeck = deck.slice(cursor);
  return { hands, remainingDeck };
}
