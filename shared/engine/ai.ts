import { isJoker } from './deck';
import { getHints, type HintCandidate } from './hint';
import type { Card, LastPlay, PlayOption } from './types';

export interface AiContext {
  /** 场上所有对手中剩余手牌最少张数 */
  opponentMinCards: number;
  /** 公共牌堆剩余张数 */
  deckRemaining: number;
}

export type AiDecision =
  | { action: 'PLAY'; cardIds: string[]; option: PlayOption }
  | { action: 'PASS' };

function isBombType(type: PlayOption['type']): boolean {
  return type === 'BOMB' || type === 'JOKER_BOMB';
}

function scoreFollowCandidate(
  cand: HintCandidate,
  hand: Card[],
  lastPlay: LastPlay,
  context: AiContext
): number {
  const remainAfter = hand.length - cand.cards.length;
  // 一步清手直接拉满
  if (remainAfter === 0) return 10000;

  const urgent = context.opponentMinCards <= 2;
  const critical = context.opponentMinCards === 1;
  let score = 50;

  // 统计原本自然炸弹，避免随手拆炸弹跟小牌
  const counts = new Map<number, number>();
  for (const card of hand) {
    if (!isJoker(card)) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  const breaksNaturalBomb =
    !isBombType(cand.option.type) &&
    cand.cards.some((c) => !isJoker(c) && (counts.get(c.rank) ?? 0) >= 3);

  if (breaksNaturalBomb) {
    score -= urgent ? 25 : 70;
  }

  if (isBombType(cand.option.type)) {
    // 炸弹保留策略：平时仅在出完仅剩 1 张（下轮先手必赢）或残局拦截时出炸
    const basePenalty = cand.option.type === 'JOKER_BOMB' ? 95 : 75;
    score -= basePenalty;
    if (critical) score += 90;
    else if (urgent) score += 65;
    if (remainAfter === 1) score += 75;
    if (lastPlay.option.type === 'BOMB') score += urgent ? 30 : -15;
    score -= cand.option.length * 4;
    score -= cand.option.primaryRank;
  } else {
    // 非炸弹同牌型压制
    score += 30;
    if (cand.option.primaryRank === 15) {
      // 出 2 / 22 有一定代价，但对手牌少或压大牌很值
      score -= urgent ? 5 : 22;
      if (lastPlay.option.primaryRank >= 12) score += 15;
    }
    if (cand.wildcardUsed > 0) {
      // 赖子珍贵，但在能出多张或残局时值得用
      score -= cand.wildcardUsed * (urgent ? 10 : 28);
      if (cand.cards.length >= 3) score += 16;
    }
    // 优先出小牌并多清手牌
    score += cand.cards.length * 6;
    score -= cand.option.primaryRank * 1.2;
    if (urgent) score += 25;
  }

  return score;
}

/**
 * AI 决策：先手积极清小牌/顺子连对并保留大控牌；跟牌综合评估拆炸代价与残局拦截
 */
export function chooseAiMove(
  hand: Card[],
  lastPlay: LastPlay | null,
  context: AiContext
): AiDecision {
  const hints = getHints(hand, lastPlay);
  if (hints.length === 0) {
    return { action: 'PASS' };
  }

  // 存在一步清手牌型时立即获胜
  const winning = hints.find((h) => h.cards.length === hand.length);
  if (winning) {
    return { action: 'PLAY', cardIds: winning.cardIds, option: winning.option };
  }

  // 先手必须出牌：getHints 已按最优清手顺序排好
  if (!lastPlay) {
    const best = hints[0];
    return { action: 'PLAY', cardIds: best.cardIds, option: best.option };
  }

  // 跟牌：给每个候选打分，低于 0 分则选择战略性过牌保留炸弹/赖子
  let bestCandidate: HintCandidate | null = null;
  let bestScore = 0;

  for (const cand of hints) {
    const s = scoreFollowCandidate(cand, hand, lastPlay, context);
    if (s > bestScore) {
      bestScore = s;
      bestCandidate = cand;
    }
  }

  if (!bestCandidate) {
    return { action: 'PASS' };
  }

  return {
    action: 'PLAY',
    cardIds: bestCandidate.cardIds,
    option: bestCandidate.option,
  };
}

/**
 * 回合倒计时超时托管默认动作：
 * - 跟牌状态一律 PASS（避免帮玩家乱交大牌或炸弹）
 * - 先手状态出最小合法牌
 */
export function chooseTimeoutMove(
  hand: Card[],
  lastPlay: LastPlay | null
): AiDecision {
  if (lastPlay) {
    return { action: 'PASS' };
  }
  const hints = getHints(hand, null);
  if (hints.length === 0) {
    return { action: 'PASS' };
  }
  // 先手超时尽量选最小代价单张/非炸弹
  const nonBomb = hints.find((h) => !isBombType(h.option.type) && h.wildcardUsed === 0);
  const chosen = nonBomb ?? hints[0];
  return {
    action: 'PLAY',
    cardIds: chosen.cardIds,
    option: chosen.option,
  };
}
