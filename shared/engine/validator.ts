import { isJoker, rankLabel } from './deck';
import type {
  Card,
  LastPlay,
  PlayIntent,
  PlayOption,
  PlayType,
  RankValue,
  WildcardBinding,
} from './types';

const LEAD_TYPE_PRIORITY: Record<PlayType, number> = {
  JOKER_BOMB: 6,
  BOMB: 5,
  CONSECUTIVE_PAIRS: 4,
  STRAIGHT: 3,
  PAIR: 2,
  SINGLE: 1,
};

function isValidRank(rank: number): rank is RankValue {
  return Number.isInteger(rank) && rank >= 3 && rank <= 17;
}

function formatWildcardSuffix(bindings: WildcardBinding[]): string {
  if (bindings.length === 0) return '';
  const targets = bindings.map((b) => rankLabel(b.asRank)).join(',');
  return ` (王→${targets})`;
}

function formatOptionLabel(
  type: PlayType,
  primaryRank: RankValue,
  resolvedRanks: RankValue[],
  bindings: WildcardBinding[]
): string {
  const suffix = formatWildcardSuffix(bindings);
  switch (type) {
    case 'SINGLE':
      return `单张 ${rankLabel(primaryRank)}`;
    case 'PAIR':
      return `对${rankLabel(primaryRank)}${suffix}`;
    case 'STRAIGHT':
      return `顺子 ${rankLabel(resolvedRanks[0])}-${rankLabel(primaryRank)}${suffix}`;
    case 'CONSECUTIVE_PAIRS':
      return `连对 ${rankLabel(resolvedRanks[0])}-${rankLabel(primaryRank)}${suffix}`;
    case 'BOMB':
      return `${resolvedRanks.length}张炸 ${rankLabel(primaryRank)}${suffix}`;
    case 'JOKER_BOMB':
      return resolvedRanks.length === 2
        ? '王炸'
        : `${resolvedRanks.length}王炸`;
  }
}

/**
 * 枚举一组手牌在先手/通用语境下所有合法的牌型解释（含赖子百搭多解）
 */
export function enumeratePatterns(
  cards: Card[],
  options: { allowLoneJokerLead?: boolean } = {}
): PlayOption[] {
  if (cards.length === 0) return [];
  // 校验所有牌点数合法且无重复 ID
  const seenIds = new Set<string>();
  for (const card of cards) {
    if (!isValidRank(card.rank) || seenIds.has(card.id)) {
      return [];
    }
    seenIds.add(card.id);
  }

  const jokers = cards.filter(isJoker);
  const naturals = cards.filter((c) => !isJoker(c));
  const total = cards.length;
  const results: PlayOption[] = [];

  // 1. 纯赖子组合
  if (naturals.length === 0) {
    if (total === 1 && options.allowLoneJokerLead) {
      const rank = jokers[0].rank;
      results.push({
        type: 'SINGLE',
        primaryRank: rank,
        length: 1,
        resolvedRanks: [rank],
        wildcardBindings: [],
        label: formatOptionLabel('SINGLE', rank, [rank], []),
      });
    } else if (total >= 2) {
      const resolved = jokers.map((j) => j.rank).sort((a, b) => a - b);
      results.push({
        type: 'JOKER_BOMB',
        primaryRank: 17,
        length: total,
        resolvedRanks: resolved,
        wildcardBindings: [],
        label: formatOptionLabel('JOKER_BOMB', 17, resolved, []),
      });
    }
    return results;
  }

  // 统计自然牌各点数张数
  const rankCounts = new Map<RankValue, number>();
  for (const card of naturals) {
    rankCounts.set(card.rank, (rankCounts.get(card.rank) ?? 0) + 1);
  }

  // 2. 单张（仅 1 张自然牌）
  if (total === 1) {
    const rank = naturals[0].rank;
    results.push({
      type: 'SINGLE',
      primaryRank: rank,
      length: 1,
      resolvedRanks: [rank],
      wildcardBindings: [],
      label: formatOptionLabel('SINGLE', rank, [rank], []),
    });
    return results;
  }

  // 3. 对子（total === 2 且自然牌仅 1 种点数）
  if (total === 2 && rankCounts.size === 1) {
    const rank = naturals[0].rank;
    const bindings: WildcardBinding[] = jokers.map((j) => ({
      cardId: j.id,
      asRank: rank,
    }));
    const resolved: RankValue[] = [rank, rank];
    results.push({
      type: 'PAIR',
      primaryRank: rank,
      length: 2,
      resolvedRanks: resolved,
      wildcardBindings: bindings,
      label: formatOptionLabel('PAIR', rank, resolved, bindings),
    });
  }

  // 4. 普通炸弹（total >= 3，所有自然牌同点数，允许赖子突破 4/8 张自然上限）
  if (total >= 3 && rankCounts.size === 1) {
    const rank = naturals[0].rank;
    const bindings: WildcardBinding[] = jokers.map((j) => ({
      cardId: j.id,
      asRank: rank,
    }));
    const resolved: RankValue[] = Array.from({ length: total }, () => rank);
    results.push({
      type: 'BOMB',
      primaryRank: rank,
      length: total,
      resolvedRanks: resolved,
      wildcardBindings: bindings,
      label: formatOptionLabel('BOMB', rank, resolved, bindings),
    });
  }

  // 检查是否包含 2（2 不参与顺子与连对）
  const hasTwo = rankCounts.has(15);

  // 5. 顺子（total >= 3，不含 2，自然牌无重复点数，全部落入 [start .. start+total-1] ⊆ [3..14]）
  if (!hasTwo && total >= 3 && total <= 12) {
    let maxNaturalCount = 0;
    let minNaturalRank = 14;
    let maxNaturalRank = 3;
    for (const [r, cnt] of rankCounts.entries()) {
      if (cnt > maxNaturalCount) maxNaturalCount = cnt;
      if (r < minNaturalRank) minNaturalRank = r;
      if (r > maxNaturalRank) maxNaturalRank = r;
    }
    if (maxNaturalCount === 1) {
      const minStart = Math.max(3, maxNaturalRank - total + 1);
      const maxStart = Math.min(14 - total + 1, minNaturalRank);
      for (let start = maxStart; start >= minStart; start--) {
        const end = (start + total - 1) as RankValue;
        const missingRanks: RankValue[] = [];
        const resolved: RankValue[] = [];
        for (let r = start; r <= end; r++) {
          const rv = r as RankValue;
          resolved.push(rv);
          if (!rankCounts.has(rv)) {
            missingRanks.push(rv);
          }
        }
        if (missingRanks.length === jokers.length) {
          const bindings: WildcardBinding[] = jokers.map((j, idx) => ({
            cardId: j.id,
            asRank: missingRanks[idx],
          }));
          results.push({
            type: 'STRAIGHT',
            primaryRank: end,
            length: total,
            resolvedRanks: resolved,
            wildcardBindings: bindings,
            label: formatOptionLabel('STRAIGHT', end, resolved, bindings),
          });
        }
      }
    }
  }

  // 6. 连对（偶数 total >= 4，P = total / 2 >= 2，不含 2，同点数自然牌 <= 2）
  if (!hasTwo && total >= 4 && total % 2 === 0) {
    const pairCount = total / 2;
    if (pairCount <= 12) {
      let maxNaturalCount = 0;
      let minNaturalRank = 14;
      let maxNaturalRank = 3;
      for (const [r, cnt] of rankCounts.entries()) {
        if (cnt > maxNaturalCount) maxNaturalCount = cnt;
        if (r < minNaturalRank) minNaturalRank = r;
        if (r > maxNaturalRank) maxNaturalRank = r;
      }
      if (maxNaturalCount <= 2) {
        const minStart = Math.max(3, maxNaturalRank - pairCount + 1);
        const maxStart = Math.min(14 - pairCount + 1, minNaturalRank);
        for (let start = maxStart; start >= minStart; start--) {
          const end = (start + pairCount - 1) as RankValue;
          const missingRanks: RankValue[] = [];
          const resolved: RankValue[] = [];
          for (let r = start; r <= end; r++) {
            const rv = r as RankValue;
            resolved.push(rv, rv);
            const need = 2 - (rankCounts.get(rv) ?? 0);
            for (let k = 0; k < need; k++) {
              missingRanks.push(rv);
            }
          }
          if (missingRanks.length === jokers.length) {
            const bindings: WildcardBinding[] = jokers.map((j, idx) => ({
              cardId: j.id,
              asRank: missingRanks[idx],
            }));
            results.push({
              type: 'CONSECUTIVE_PAIRS',
              primaryRank: end,
              length: total,
              resolvedRanks: resolved,
              wildcardBindings: bindings,
              label: formatOptionLabel('CONSECUTIVE_PAIRS', end, resolved, bindings),
            });
          }
        }
      }
    }
  }

  // 先手排序：炸弹/王炸 > 连对 > 顺子 > 对子 > 单张，同牌型主点数降序
  results.sort((a, b) => {
    if (LEAD_TYPE_PRIORITY[a.type] !== LEAD_TYPE_PRIORITY[b.type]) {
      return LEAD_TYPE_PRIORITY[b.type] - LEAD_TYPE_PRIORITY[a.type];
    }
    return b.primaryRank - a.primaryRank;
  });

  return results;
}

/**
 * 判断候选牌型是否严格压制桌面上的 lastPlay
 */
export function canBeat(candidate: PlayOption, lastPlay: LastPlay | null): boolean {
  if (!lastPlay) return true;
  const target = lastPlay.option;

  // 王炸压所有非王炸；王炸之间张数多压张数少
  if (candidate.type === 'JOKER_BOMB') {
    if (target.type !== 'JOKER_BOMB') return true;
    return candidate.length > target.length;
  }
  if (target.type === 'JOKER_BOMB') {
    return false;
  }

  // 普通炸弹压所有非炸弹；炸弹间张数多压少，同张数比点数（3..A..2），同张同点不可互压
  if (candidate.type === 'BOMB') {
    if (target.type !== 'BOMB') return true;
    if (candidate.length !== target.length) {
      return candidate.length > target.length;
    }
    return candidate.primaryRank > target.primaryRank;
  }
  if (target.type === 'BOMB') {
    return false;
  }

  // 非炸弹必须同牌型、同长度
  if (candidate.type !== target.type || candidate.length !== target.length) {
    return false;
  }

  switch (candidate.type) {
    case 'SINGLE':
    case 'PAIR': {
      // 兜底单王（primaryRank >= 16）不能用于跟牌压制
      if (candidate.primaryRank >= 16) return false;
      // 桌面为 2 / 22 时非炸弹无法压制
      if (target.primaryRank >= 15) return false;
      // 普通牌 r(3..13) 可用 r+1 或 2(15) 压；A(14) 只能用 2(15) 压
      if (candidate.primaryRank === 15) return true;
      return candidate.primaryRank === target.primaryRank + 1;
    }
    case 'STRAIGHT':
    case 'CONSECUTIVE_PAIRS': {
      // 严格整体大 1 点
      return candidate.primaryRank === target.primaryRank + 1;
    }
    default:
      return false;
  }
}

/**
 * 返回当前所选牌在当前局势下的全部合法牌型解释（已按默认预选优先级排序）
 * - 先手：按 炸弹 > 连对 > 顺子 > 对子 > 单张，同牌型主点数降序；且 handSize === 1 时允许最后单王兜底
 * - 跟牌：优先同牌型压制（避免误触炸弹翻倍），其次普通炸弹，其次王炸
 */
export function resolveValidPlays(
  cards: Card[],
  lastPlay: LastPlay | null,
  handSize: number
): PlayOption[] {
  const allowLoneJokerLead = lastPlay === null && handSize === 1 && cards.length === 1;
  const allPatterns = enumeratePatterns(cards, { allowLoneJokerLead });

  if (!lastPlay) {
    return allPatterns;
  }

  const valid = allPatterns.filter((opt) => canBeat(opt, lastPlay));

  // 跟牌排序：优先同牌型压制，其次普通炸弹，其次王炸
  valid.sort((a, b) => {
    const aSame = a.type === lastPlay.option.type ? 0 : a.type === 'BOMB' ? 1 : 2;
    const bSame = b.type === lastPlay.option.type ? 0 : b.type === 'BOMB' ? 1 : 2;
    if (aSame !== bSame) return aSame - bSame;
    return b.primaryRank - a.primaryRank;
  });

  return valid;
}

/**
 * 根据可选的牌型意图 preferred 匹配本次出牌最终落库的唯一 PlayOption
 */
export function matchPlayOption(
  cards: Card[],
  lastPlay: LastPlay | null,
  handSize: number,
  preferred?: PlayIntent
): PlayOption | null {
  const valid = resolveValidPlays(cards, lastPlay, handSize);
  if (valid.length === 0) return null;
  if (!preferred) return valid[0];
  return (
    valid.find(
      (opt) => opt.type === preferred.type && opt.primaryRank === preferred.primaryRank
    ) ?? null
  );
}
