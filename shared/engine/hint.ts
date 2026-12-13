import { isJoker } from './deck';
import type { Card, LastPlay, PlayOption, RankValue } from './types';
import { resolveValidPlays } from './validator';

export interface HintCandidate {
  cardIds: string[];
  cards: Card[];
  option: PlayOption;
  wildcardUsed: number;
}

function groupByRank(cards: Card[]): {
  byRank: Map<RankValue, Card[]>;
  jokers: Card[];
} {
  const byRank = new Map<RankValue, Card[]>();
  const jokers: Card[] = [];
  for (const card of cards) {
    if (isJoker(card)) {
      jokers.push(card);
    } else {
      const list = byRank.get(card.rank);
      if (list) list.push(card);
      else byRank.set(card.rank, [card]);
    }
  }
  // 赖子优先消耗小王再消耗大王
  jokers.sort((a, b) => a.rank - b.rank);
  return { byRank, jokers };
}

function makeCandidate(
  cards: Card[],
  lastPlay: LastPlay | null,
  handSize: number,
  targetType?: PlayOption['type'],
  targetPrimaryRank?: RankValue
): HintCandidate | null {
  const valid = resolveValidPlays(cards, lastPlay, handSize);
  const opt = targetType
    ? valid.find(
        (o) =>
          o.type === targetType &&
          (targetPrimaryRank === undefined || o.primaryRank === targetPrimaryRank)
      )
    : valid[0];
  if (!opt) return null;
  return {
    cardIds: cards.map((c) => c.id),
    cards,
    option: opt,
    wildcardUsed: cards.filter(isJoker).length,
  };
}

function collectBombCandidates(
  byRank: Map<RankValue, Card[]>,
  jokers: Card[],
  lastPlay: LastPlay | null,
  handSize: number
): HintCandidate[] {
  const out: HintCandidate[] = [];
  const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);

  // 普通炸弹（允许 0..jokers.length 张赖子叠加，总张数 >= 3）
  for (const rank of sortedRanks) {
    const nat = byRank.get(rank)!;
    const minTotal = Math.max(3, lastPlay?.option.type === 'BOMB' ? lastPlay.option.length : 3);
    const maxTotal = nat.length + jokers.length;
    for (let total = minTotal; total <= maxTotal; total++) {
      // 尽量多用自然牌、少用赖子
      const useNat = Math.min(nat.length, total);
      const useWild = total - useNat;
      if (useNat < 1 || useWild > jokers.length) continue;
      const cards = [...nat.slice(0, useNat), ...jokers.slice(0, useWild)];
      const cand = makeCandidate(cards, lastPlay, handSize, 'BOMB', rank);
      if (cand) out.push(cand);
    }
  }

  // 王炸（2..jokers.length 张王）
  for (let count = 2; count <= jokers.length; count++) {
    const cards = jokers.slice(0, count);
    const cand = makeCandidate(cards, lastPlay, handSize, 'JOKER_BOMB');
    if (cand) out.push(cand);
  }

  return out;
}

function collectWindowStraight(
  start: number,
  length: number,
  byRank: Map<RankValue, Card[]>,
  jokers: Card[],
  lastPlay: LastPlay | null,
  handSize: number
): HintCandidate | null {
  const end = start + length - 1;
  if (start < 3 || end > 14) return null;
  const chosen: Card[] = [];
  let wildNeed = 0;
  for (let r = start; r <= end; r++) {
    const list = byRank.get(r as RankValue);
    if (list && list.length > 0) {
      chosen.push(list[0]);
    } else {
      wildNeed++;
    }
  }
  if (chosen.length === 0 || wildNeed > jokers.length) return null;
  chosen.push(...jokers.slice(0, wildNeed));
  return makeCandidate(chosen, lastPlay, handSize, 'STRAIGHT', end as RankValue);
}

function collectWindowConsecPairs(
  start: number,
  pairCount: number,
  byRank: Map<RankValue, Card[]>,
  jokers: Card[],
  lastPlay: LastPlay | null,
  handSize: number
): HintCandidate | null {
  const end = start + pairCount - 1;
  if (start < 3 || end > 14) return null;
  const chosen: Card[] = [];
  let wildNeed = 0;
  for (let r = start; r <= end; r++) {
    const list = byRank.get(r as RankValue);
    const have = list ? Math.min(2, list.length) : 0;
    for (let k = 0; k < have; k++) {
      chosen.push(list![k]);
    }
    wildNeed += 2 - have;
  }
  if (chosen.length === 0 || wildNeed > jokers.length) return null;
  chosen.push(...jokers.slice(0, wildNeed));
  return makeCandidate(chosen, lastPlay, handSize, 'CONSECUTIVE_PAIRS', end as RankValue);
}

function dedupeCandidates(candidates: HintCandidate[]): HintCandidate[] {
  const seen = new Set<string>();
  const result: HintCandidate[] = [];
  for (const cand of candidates) {
    const key = `${cand.option.type}|${cand.option.primaryRank}|${cand.option.length}|${cand.wildcardUsed}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cand);
    }
  }
  return result;
}

/**
 * 为玩家手牌生成全部合法出牌提示，并按代价从低到高排序（支持循环切换）
 */
export function getHints(hand: Card[], lastPlay: LastPlay | null): HintCandidate[] {
  if (hand.length === 0) return [];
  const { byRank, jokers } = groupByRank(hand);
  const handSize = hand.length;
  const candidates: HintCandidate[] = [];

  // 记录自然炸弹点数（用于排序时尽量不拆现成自然炸弹）
  const naturalBombRanks = new Set<RankValue>();
  for (const [r, list] of byRank.entries()) {
    if (list.length >= 3) naturalBombRanks.add(r);
  }

  if (lastPlay) {
    const target = lastPlay.option;

    if (target.type === 'SINGLE' && target.primaryRank < 15) {
      const nextRank = (target.primaryRank + 1) as RankValue;
      if (nextRank <= 14 && byRank.has(nextRank)) {
        const cand = makeCandidate([byRank.get(nextRank)![0]], lastPlay, handSize, 'SINGLE');
        if (cand) candidates.push(cand);
      }
      if (byRank.has(15)) {
        const cand = makeCandidate([byRank.get(15)![0]], lastPlay, handSize, 'SINGLE');
        if (cand) candidates.push(cand);
      }
    } else if (target.type === 'PAIR' && target.primaryRank < 15) {
      const targetRanks: RankValue[] = [];
      if (target.primaryRank + 1 <= 14) targetRanks.push((target.primaryRank + 1) as RankValue);
      targetRanks.push(15);

      for (const r of targetRanks) {
        const list = byRank.get(r);
        if (!list || list.length === 0) continue;
        if (list.length >= 2) {
          const cand = makeCandidate(list.slice(0, 2), lastPlay, handSize, 'PAIR', r);
          if (cand) candidates.push(cand);
        } else if (jokers.length >= 1) {
          const cand = makeCandidate([list[0], jokers[0]], lastPlay, handSize, 'PAIR', r);
          if (cand) candidates.push(cand);
        }
      }
    } else if (target.type === 'STRAIGHT') {
      const targetEnd = target.primaryRank + 1;
      const start = targetEnd - target.length + 1;
      const cand = collectWindowStraight(start, target.length, byRank, jokers, lastPlay, handSize);
      if (cand) candidates.push(cand);
    } else if (target.type === 'CONSECUTIVE_PAIRS') {
      const pairCount = target.length / 2;
      const targetEnd = target.primaryRank + 1;
      const start = targetEnd - pairCount + 1;
      const cand = collectWindowConsecPairs(start, pairCount, byRank, jokers, lastPlay, handSize);
      if (cand) candidates.push(cand);
    }

    // 补充所有能压制的普通炸弹与王炸
    candidates.push(...collectBombCandidates(byRank, jokers, lastPlay, handSize));

    const unique = dedupeCandidates(candidates);
    unique.sort((a, b) => {
      const aTier = a.option.type === 'JOKER_BOMB' ? 2 : a.option.type === 'BOMB' ? 1 : 0;
      const bTier = b.option.type === 'JOKER_BOMB' ? 2 : b.option.type === 'BOMB' ? 1 : 0;
      if (aTier !== bTier) return aTier - bTier;

      if (aTier === 0) {
        // 非炸弹：普通压制优先于出 2
        const aIsTwo = a.option.primaryRank === 15 ? 1 : 0;
        const bIsTwo = b.option.primaryRank === 15 ? 1 : 0;
        if (aIsTwo !== bIsTwo) return aIsTwo - bIsTwo;
        // 尽量少耗赖子
        if (a.wildcardUsed !== b.wildcardUsed) return a.wildcardUsed - b.wildcardUsed;
        // 尽量不拆现有自然炸弹
        const aBreak = a.cards.some((c) => !isJoker(c) && naturalBombRanks.has(c.rank)) ? 1 : 0;
        const bBreak = b.cards.some((c) => !isJoker(c) && naturalBombRanks.has(c.rank)) ? 1 : 0;
        if (aBreak !== bBreak) return aBreak - bBreak;
        return a.option.primaryRank - b.option.primaryRank;
      }

      // 炸弹按张数升序 -> 少耗赖子 -> 点数升序
      if (a.option.length !== b.option.length) return a.option.length - b.option.length;
      if (a.wildcardUsed !== b.wildcardUsed) return a.wildcardUsed - b.wildcardUsed;
      return a.option.primaryRank - b.option.primaryRank;
    });

    return unique;
  }

  // === 先手自由出牌提示 ===
  // 1. 先检查整手牌是否能一步清完
  const fullHandOpt = makeCandidate(hand, null, handSize);
  if (fullHandOpt) {
    candidates.push(fullHandOpt);
  }

  // 2. 枚举自然/含赖子顺子（3..min(handSize, 12)）
  const maxStraightLen = Math.min(handSize, 12);
  for (let len = maxStraightLen; len >= 3; len--) {
    for (let start = 3; start <= 14 - len + 1; start++) {
      const cand = collectWindowStraight(start, len, byRank, jokers, null, handSize);
      if (cand) candidates.push(cand);
    }
  }

  // 3. 枚举连对（2..floor(handSize/2)）
  const maxPairs = Math.min(Math.floor(handSize / 2), 12);
  for (let p = maxPairs; p >= 2; p--) {
    for (let start = 3; start <= 14 - p + 1; start++) {
      const cand = collectWindowConsecPairs(start, p, byRank, jokers, null, handSize);
      if (cand) candidates.push(cand);
    }
  }

  // 4. 枚举对子（自然对优先，其次赖子配对）
  const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);
  for (const r of sortedRanks) {
    const list = byRank.get(r)!;
    if (list.length >= 2) {
      const cand = makeCandidate(list.slice(0, 2), null, handSize, 'PAIR', r);
      if (cand) candidates.push(cand);
    } else if (jokers.length >= 1) {
      const cand = makeCandidate([list[0], jokers[0]], null, handSize, 'PAIR', r);
      if (cand) candidates.push(cand);
    }
  }

  // 5. 枚举单张（或仅剩单王的兜底单出）
  for (const r of sortedRanks) {
    const cand = makeCandidate([byRank.get(r)![0]], null, handSize, 'SINGLE', r);
    if (cand) candidates.push(cand);
  }
  if (handSize === 1 && jokers.length === 1) {
    const cand = makeCandidate([jokers[0]], null, handSize, 'SINGLE');
    if (cand) candidates.push(cand);
  }

  // 6. 枚举炸弹与王炸
  candidates.push(...collectBombCandidates(byRank, jokers, null, handSize));

  const unique = dedupeCandidates(candidates);
  unique.sort((a, b) => {
    // 一步清手最高优先
    const aWin = a.cards.length === handSize ? 0 : 1;
    const bWin = b.cards.length === handSize ? 0 : 1;
    if (aWin !== bWin) return aWin - bWin;

    // 尽量保留炸弹与王炸到后面
    const aTier = a.option.type === 'JOKER_BOMB' ? 2 : a.option.type === 'BOMB' ? 1 : 0;
    const bTier = b.option.type === 'JOKER_BOMB' ? 2 : b.option.type === 'BOMB' ? 1 : 0;
    if (aTier !== bTier) return aTier - bTier;

    if (aTier === 0) {
      // 少耗赖子优先
      if (a.wildcardUsed !== b.wildcardUsed) return a.wildcardUsed - b.wildcardUsed;
      // 尽量不拆自然炸弹
      const aBreak = a.cards.some((c) => !isJoker(c) && naturalBombRanks.has(c.rank)) ? 1 : 0;
      const bBreak = b.cards.some((c) => !isJoker(c) && naturalBombRanks.has(c.rank)) ? 1 : 0;
      if (aBreak !== bBreak) return aBreak - bBreak;
      // 尽量不先手直接交 2
      const aTwo = a.option.primaryRank === 15 ? 1 : 0;
      const bTwo = b.option.primaryRank === 15 ? 1 : 0;
      if (aTwo !== bTwo) return aTwo - bTwo;
      // 多张牌型（顺子/连对/对子）优先清手
      if (a.cards.length !== b.cards.length) return b.cards.length - a.cards.length;
      return a.option.primaryRank - b.option.primaryRank;
    }

    if (a.option.length !== b.option.length) return a.option.length - b.option.length;
    if (a.wildcardUsed !== b.wildcardUsed) return a.wildcardUsed - b.wildcardUsed;
    return a.option.primaryRank - b.option.primaryRank;
  });

  return unique;
}
