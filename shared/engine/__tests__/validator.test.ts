import { describe, it, expect } from 'vitest';
import {
  enumeratePatterns,
  canBeat,
  resolveValidPlays,
  matchPlayOption,
} from '../validator';
import type { Card, LastPlay, RankValue, Suit } from '../types';

let seq = 0;
function c(rank: RankValue, suit?: Suit, deckIndex: 0 | 1 = 0): Card {
  const actualSuit: Suit = rank >= 16 ? 'JOKER' : suit ?? 'S';
  return {
    id: `t${seq++}_d${deckIndex}_${actualSuit}_${rank}`,
    deckIndex,
    suit: actualSuit,
    rank,
  };
}

function makeLastPlay(cards: Card[], seatIndex = 0): LastPlay {
  const opts = resolveValidPlays(cards, null, cards.length + 2);
  if (opts.length === 0) {
    throw new Error('Test helper makeLastPlay received invalid cards');
  }
  return { seatIndex, option: opts[0], cards };
}

describe('validator module', () => {
  describe('SINGLE & lone joker rules (Review Focus #2)', () => {
    it('enforces strict +1 or 2 suppression for singles', () => {
      const five = makeLastPlay([c(5)]);
      expect(resolveValidPlays([c(6)], five, 5)).toHaveLength(1);
      expect(resolveValidPlays([c(2 as never)], five, 5)).toHaveLength(0); // sanity guard
      expect(resolveValidPlays([c(15)], five, 5)).toHaveLength(1); // 2 beats 5
      expect(resolveValidPlays([c(7)], five, 5)).toHaveLength(0); // +2 rejected
      expect(resolveValidPlays([c(14)], five, 5)).toHaveLength(0); // A cannot beat 5

      const ace = makeLastPlay([c(14)]);
      expect(resolveValidPlays([c(15)], ace, 5)).toHaveLength(1); // 2 beats A
      expect(resolveValidPlays([c(3)], ace, 5)).toHaveLength(0);

      const two = makeLastPlay([c(15)]);
      expect(resolveValidPlays([c(15)], two, 5)).toHaveLength(0); // 2 cannot beat 2
    });

    it('forbids lone joker normally, allows only as last card on lead, forbids on follow', () => {
      // handSize > 1 on lead -> rejected
      expect(resolveValidPlays([c(16)], null, 3)).toHaveLength(0);
      expect(resolveValidPlays([c(17)], null, 2)).toHaveLength(0);

      // handSize === 1 on lead -> allowed as fallback SINGLE
      const leadOpts = resolveValidPlays([c(17)], null, 1);
      expect(leadOpts).toHaveLength(1);
      expect(leadOpts[0].type).toBe('SINGLE');

      // handSize === 1 on follow -> FORBIDDEN (Review Focus #2)
      const five = makeLastPlay([c(5)]);
      expect(resolveValidPlays([c(17)], five, 1)).toHaveLength(0);
      expect(resolveValidPlays([c(16)], five, 1)).toHaveLength(0);
    });
  });

  describe('PAIR & wildcard pairs', () => {
    it('validates natural pairs and wildcard pairs with strict +1 or 22 suppression', () => {
      const pair4 = makeLastPlay([c(4, 'S'), c(4, 'H')]);
      const wildPair5 = resolveValidPlays([c(5, 'S'), c(16)], pair4, 5);
      expect(wildPair5).toHaveLength(1);
      expect(wildPair5[0].type).toBe('PAIR');
      expect(wildPair5[0].primaryRank).toBe(5);
      expect(wildPair5[0].wildcardBindings).toHaveLength(1);
      expect(wildPair5[0].wildcardBindings[0].asRank).toBe(5);

      // same rank pair cannot beat
      expect(resolveValidPlays([c(4, 'C'), c(16)], pair4, 5)).toHaveLength(0);
      // 2+BJ beats AA
      const pairA = makeLastPlay([c(14, 'S'), c(14, 'H')]);
      const pair2 = resolveValidPlays([c(15, 'S'), c(17)], pairA, 5);
      expect(pair2).toHaveLength(1);
      expect(pair2[0].type).toBe('PAIR');
      expect(pair2[0].primaryRank).toBe(15);

      // 22 cannot be beaten by another 22
      const lastPair2 = makeLastPlay([c(15, 'S'), c(15, 'H')]);
      expect(resolveValidPlays([c(15, 'C'), c(15, 'D')], lastPair2, 5)).toHaveLength(0);
    });
  });

  describe('STRAIGHT & wildcard extension', () => {
    it('enforces length >= 3, no 2, strict +1 same-length follow', () => {
      const s345 = makeLastPlay([c(3), c(4), c(5)]);
      expect(resolveValidPlays([c(4), c(5), c(6)], s345, 5)).toHaveLength(1);
      expect(resolveValidPlays([c(5), c(6), c(7)], s345, 5)).toHaveLength(0);
      expect(resolveValidPlays([c(4), c(5), c(6), c(7)], s345, 5)).toHaveLength(0);

      // Q-K-A valid, K-A-2 invalid
      expect(resolveValidPlays([c(12), c(13), c(14)], null, 5)).toHaveLength(1);
      expect(resolveValidPlays([c(13), c(14), c(15)], null, 5)).toHaveLength(0);

      // 4, 6, SJ -> 4-5-6
      const gapFill = resolveValidPlays([c(4), c(6), c(16)], null, 5);
      expect(gapFill).toHaveLength(1);
      expect(gapFill[0].type).toBe('STRAIGHT');
      expect(gapFill[0].resolvedRanks).toEqual([4, 5, 6]);
      expect(gapFill[0].wildcardBindings[0].asRank).toBe(5);

      // 5, 6, SJ on lead -> [5-6-7, 4-5-6] descending primaryRank
      const ambigLead = resolveValidPlays([c(5), c(6), c(16)], null, 5);
      expect(ambigLead.map((o) => o.resolvedRanks)).toEqual([
        [5, 6, 7],
        [4, 5, 6],
      ]);

      // Q, K, SJ cannot extend to 2; only Q-K-A and J-Q-K
      const highEdge = resolveValidPlays([c(12), c(13), c(16)], null, 5);
      expect(highEdge.map((o) => o.resolvedRanks)).toEqual([
        [12, 13, 14],
        [11, 12, 13],
      ]);
    });
  });

  describe('CONSECUTIVE_PAIRS', () => {
    it('validates >= 2 consecutive pairs without 2 and strict +1 suppression', () => {
      const cp34 = makeLastPlay([c(3, 'S'), c(3, 'H'), c(4, 'S'), c(4, 'H')]);
      const cp45 = resolveValidPlays([c(4, 'C'), c(4, 'D'), c(5, 'S'), c(16)], cp34, 6);
      expect(cp45).toHaveLength(1);
      expect(cp45[0].type).toBe('CONSECUTIVE_PAIRS');
      expect(cp45[0].primaryRank).toBe(5);

      // +2 rejected
      expect(
        resolveValidPlays([c(5, 'S'), c(5, 'H'), c(6, 'S'), c(6, 'H')], cp34, 6)
      ).toHaveLength(0);

      // AA22 rejected
      expect(
        resolveValidPlays([c(14, 'S'), c(14, 'H'), c(15, 'S'), c(15, 'H')], null, 6)
      ).toHaveLength(0);
    });
  });

  describe('BOMB & JOKER_BOMB (with wildcard overflow & 2-deck scaling)', () => {
    it('supports wildcard stacking beyond 4 cards and strict count > rank order', () => {
      const b333 = makeLastPlay([c(3, 'S'), c(3, 'H'), c(3, 'C')]);
      const b444 = resolveValidPlays([c(4, 'S'), c(4, 'H'), c(4, 'C')], b333, 6);
      expect(b444).toHaveLength(1);
      expect(b444[0].type).toBe('BOMB');

      // 222 beats AAA
      const bAAA = makeLastPlay([c(14, 'S'), c(14, 'H'), c(14, 'C')]);
      expect(resolveValidPlays([c(15, 'S'), c(15, 'H'), c(15, 'C')], bAAA, 6)).toHaveLength(1);

      // 3333 beats 222
      const b222 = makeLastPlay([c(15, 'S'), c(15, 'H'), c(15, 'C')]);
      expect(
        resolveValidPlays([c(3, 'S'), c(3, 'H'), c(3, 'C'), c(3, 'D')], b222, 6)
      ).toHaveLength(1);

      // 3333 + SJ = 5-card bomb beats 2222 (wildcard stacking beyond 4 allowed!)
      const b2222 = makeLastPlay([c(15, 'S'), c(15, 'H'), c(15, 'C'), c(15, 'D')]);
      const fiveBomb = resolveValidPlays(
        [c(3, 'S'), c(3, 'H'), c(3, 'C'), c(3, 'D'), c(16)],
        b2222,
        6
      );
      expect(fiveBomb).toHaveLength(1);
      expect(fiveBomb[0].type).toBe('BOMB');
      expect(fiveBomb[0].length).toBe(5);
      expect(fiveBomb[0].primaryRank).toBe(3);

      // Same count & same rank cannot beat each other (hard vs soft)
      const soft555 = makeLastPlay([c(5, 'S'), c(5, 'H'), c(16)]);
      expect(resolveValidPlays([c(5, 'C'), c(5, 'D'), c(5, 'S', 1)], soft555, 6)).toHaveLength(0);
    });

    it('ranks JOKER_BOMB above all ordinary bombs and scales 2 < 3 < 4 jokers', () => {
      // 8-card bomb beaten by 2-joker bomb
      const bomb8 = makeLastPlay([
        c(15, 'S', 0), c(15, 'H', 0), c(15, 'C', 0), c(15, 'D', 0),
        c(15, 'S', 1), c(15, 'H', 1), c(15, 'C', 1), c(15, 'D', 1),
      ]);
      const jb2 = resolveValidPlays([c(16, 'JOKER', 0), c(17, 'JOKER', 0)], bomb8, 6);
      expect(jb2).toHaveLength(1);
      expect(jb2[0].type).toBe('JOKER_BOMB');
      expect(jb2[0].length).toBe(2);

      // 3-joker beats 2-joker, 4-joker beats 3-joker, 2-joker cannot beat 2-joker
      const lastJb2: LastPlay = { seatIndex: 0, option: jb2[0], cards: [c(16), c(17)] };
      expect(resolveValidPlays([c(16, 'JOKER', 1), c(17, 'JOKER', 1)], lastJb2, 6)).toHaveLength(0);
      const jb3 = resolveValidPlays([c(16, 'JOKER', 0), c(17, 'JOKER', 0), c(16, 'JOKER', 1)], lastJb2, 6);
      expect(jb3).toHaveLength(1);
      expect(jb3[0].type).toBe('JOKER_BOMB');
      expect(jb3[0].length).toBe(3);

      const lastJb3: LastPlay = { seatIndex: 1, option: jb3[0], cards: [c(16), c(17), c(16, 'JOKER', 1)] };
      const jb4 = resolveValidPlays(
        [c(16, 'JOKER', 0), c(17, 'JOKER', 0), c(16, 'JOKER', 1), c(17, 'JOKER', 1)],
        lastJb3,
        6
      );
      expect(jb4).toHaveLength(1);
      expect(jb4[0].length).toBe(4);
    });
  });

  describe('Wildcard cross-type follow ambiguity (Review Focus #1)', () => {
    it('returns [STRAIGHT(6), BOMB(5)] when following 3-4-5 with 5 + SJ + BJ, defaulting to straight', () => {
      const s345 = makeLastPlay([c(3), c(4), c(5)]);
      const selected = [c(5, 'H'), c(16), c(17)];
      const opts = resolveValidPlays(selected, s345, 5);

      expect(opts).toHaveLength(2);
      expect(opts[0].type).toBe('STRAIGHT');
      expect(opts[0].primaryRank).toBe(6);
      expect(opts[0].resolvedRanks).toEqual([4, 5, 6]);
      expect(opts[1].type).toBe('BOMB');
      expect(opts[1].primaryRank).toBe(5);
      expect(opts[1].length).toBe(3);

      // Default matchPlayOption picks straight; explicit preferredOption picks bomb
      expect(matchPlayOption(selected, s345, 5)?.type).toBe('STRAIGHT');
      expect(
        matchPlayOption(selected, s345, 5, { type: 'BOMB', primaryRank: 5 })?.type
      ).toBe('BOMB');
    });

    it('returns [CONSECUTIVE_PAIRS(5), BOMB(5)] when following 33-44 with 5, 5 + SJ + BJ', () => {
      const cp34 = makeLastPlay([c(3, 'S'), c(3, 'H'), c(4, 'S'), c(4, 'H')]);
      const selected = [c(5, 'S'), c(5, 'H'), c(16), c(17)];
      const opts = resolveValidPlays(selected, cp34, 6);

      expect(opts.map((o) => o.type)).toEqual(['CONSECUTIVE_PAIRS', 'BOMB']);
      expect(opts[0].primaryRank).toBe(5);
      expect(opts[1].length).toBe(4);
    });

    it('prioritizes BOMB > CONSECUTIVE_PAIRS > STRAIGHT on lead', () => {
      const selected = [c(5, 'S'), c(5, 'H'), c(16), c(17)];
      const opts = enumeratePatterns(selected);
      expect(opts[0].type).toBe('BOMB');
      expect(opts.some((o) => o.type === 'CONSECUTIVE_PAIRS')).toBe(true);
    });
  });

  describe('canBeat sanity', () => {
    it('allows any valid pattern when lastPlay is null', () => {
      const opts = enumeratePatterns([c(9)]);
      expect(canBeat(opts[0], null)).toBe(true);
    });
  });
});
