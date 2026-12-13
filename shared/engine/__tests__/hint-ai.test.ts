import { describe, it, expect } from 'vitest';
import { getHints } from '../hint';
import { chooseAiMove, chooseTimeoutMove } from '../ai';
import { resolveValidPlays } from '../validator';
import type { Card, LastPlay, RankValue, Suit } from '../types';

let seq = 0;
function c(rank: RankValue, suit?: Suit, deckIndex: 0 | 1 = 0): Card {
  const actualSuit: Suit = rank >= 16 ? 'JOKER' : suit ?? 'S';
  return {
    id: `h${seq++}_d${deckIndex}_${actualSuit}_${rank}`,
    deckIndex,
    suit: actualSuit,
    rank,
  };
}

function makeLastPlay(cards: Card[], seatIndex = 0): LastPlay {
  const opts = resolveValidPlays(cards, null, cards.length + 2);
  if (opts.length === 0) throw new Error('Invalid test lastPlay');
  return { seatIndex, option: opts[0], cards };
}

describe('hint module', () => {
  it('orders single follow hints by natural +1 < 2 < bomb', () => {
    const hand = [c(6), c(15), c(7, 'S'), c(7, 'H'), c(7, 'C'), c(9)];
    const last = makeLastPlay([c(5)]);
    const hints = getHints(hand, last);

    expect(hints.length).toBeGreaterThanOrEqual(3);
    expect(hints[0].option.type).toBe('SINGLE');
    expect(hints[0].option.primaryRank).toBe(6);
    expect(hints[1].option.type).toBe('SINGLE');
    expect(hints[1].option.primaryRank).toBe(15);
    expect(hints[2].option.type).toBe('BOMB');
    expect(hints[2].option.primaryRank).toBe(7);
  });

  it('suggests wildcard straight when following 3-4-5 with 4, 6, SJ', () => {
    const hand = [c(4), c(6), c(16), c(11)];
    const last = makeLastPlay([c(3), c(4), c(5)]);
    const hints = getHints(hand, last);

    expect(hints).toHaveLength(1);
    expect(hints[0].option.type).toBe('STRAIGHT');
    expect(hints[0].option.resolvedRanks).toEqual([4, 5, 6]);
    expect(hints[0].wildcardUsed).toBe(1);
  });

  it('prefers wildcard pair over bomb when following pair 55', () => {
    const hand = [c(6), c(16), c(9, 'S'), c(9, 'H'), c(9, 'C')];
    const last = makeLastPlay([c(5, 'S'), c(5, 'H')]);
    const hints = getHints(hand, last);

    expect(hints.length).toBeGreaterThanOrEqual(2);
    expect(hints[0].option.type).toBe('PAIR');
    expect(hints[0].option.primaryRank).toBe(6);
    expect(hints[0].wildcardUsed).toBe(1);
    expect(hints[1].option.type).toBe('BOMB');
  });

  it('handles lone joker on lead vs follow', () => {
    const loneJoker = [c(17)];
    const leadHints = getHints(loneJoker, null);
    expect(leadHints).toHaveLength(1);
    expect(leadHints[0].option.type).toBe('SINGLE');

    const followHints = getHints(loneJoker, makeLastPlay([c(5)]));
    expect(followHints).toHaveLength(0);
  });

  it('suggests wildcard consecutive pairs when following 33-44', () => {
    const hand = [c(4, 'S'), c(4, 'H'), c(5, 'C'), c(16), c(13)];
    const last = makeLastPlay([c(3, 'S'), c(3, 'H'), c(4, 'C'), c(4, 'D')]);
    const hints = getHints(hand, last);

    expect(hints.some((h) => h.option.type === 'CONSECUTIVE_PAIRS' && h.option.primaryRank === 5)).toBe(true);
  });
});

describe('ai & timeout module', () => {
  it('wins immediately when entire remaining hand is one valid play', () => {
    const hand = [c(4), c(5), c(6)];
    const decision = chooseAiMove(hand, null, { opponentMinCards: 5, deckRemaining: 20 });
    expect(decision.action).toBe('PLAY');
    if (decision.action === 'PLAY') {
      expect(decision.cardIds).toHaveLength(3);
      expect(decision.option.type).toBe('STRAIGHT');
    }
  });

  it('conserves bombs in normal game when facing a small single, but intercepts in endgame', () => {
    const hand = [c(8, 'S'), c(8, 'H'), c(8, 'C'), c(11), c(13)];
    const last = makeLastPlay([c(4)]);

    // Normal: opponent has 5 cards -> do not waste bomb 888 on a single 4
    const normal = chooseAiMove(hand, last, { opponentMinCards: 5, deckRemaining: 20 });
    expect(normal.action).toBe('PASS');

    // Endgame: opponent has 1 card left -> intercept with bomb 888!
    const endgame = chooseAiMove(hand, last, { opponentMinCards: 1, deckRemaining: 20 });
    expect(endgame.action).toBe('PLAY');
    if (endgame.action === 'PLAY') {
      expect(endgame.option.type).toBe('BOMB');
    }
  });

  it('always passes on timeout follow and plays valid cards on timeout lead', () => {
    const hand = [c(6), c(15), c(9)];
    const follow = chooseTimeoutMove(hand, makeLastPlay([c(5)]));
    expect(follow.action).toBe('PASS');

    const lead = chooseTimeoutMove(hand, null);
    expect(lead.action).toBe('PLAY');
    if (lead.action === 'PLAY') {
      const chosenCards = hand.filter((card) => lead.cardIds.includes(card.id));
      const valid = resolveValidPlays(chosenCards, null, hand.length);
      expect(valid.length).toBeGreaterThan(0);
    }
  });
});
