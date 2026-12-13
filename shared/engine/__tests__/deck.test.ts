import { describe, it, expect } from 'vitest';
import {
  createDeck,
  shuffleDeck,
  sortHand,
  dealOpeningHands,
  isJoker,
  rankLabel,
} from '../deck';
import type { Card } from '../types';

describe('deck module', () => {
  it('creates 54 unique cards for 1 deck and 108 unique cards for 2 decks', () => {
    const deck1 = createDeck(1);
    expect(deck1).toHaveLength(54);
    expect(new Set(deck1.map((c) => c.id)).size).toBe(54);
    expect(deck1.filter(isJoker)).toHaveLength(2);
    expect(deck1.filter((c) => c.rank === 16)).toHaveLength(1);
    expect(deck1.filter((c) => c.rank === 17)).toHaveLength(1);

    const deck2 = createDeck(2);
    expect(deck2).toHaveLength(108);
    expect(new Set(deck2.map((c) => c.id)).size).toBe(108);
    expect(deck2.filter(isJoker)).toHaveLength(4);
    expect(deck2.filter((c) => c.rank === 16)).toHaveLength(2);
    expect(deck2.filter((c) => c.rank === 17)).toHaveLength(2);
  });

  it('deals 6 cards to dealer and 5 cards to others for 4 players (1 deck)', () => {
    const deck = createDeck(1);
    const { hands, remainingDeck } = dealOpeningHands(deck, 4, 2);

    expect(hands).toHaveLength(4);
    expect(hands[2]).toHaveLength(6);
    expect(hands[0]).toHaveLength(5);
    expect(hands[1]).toHaveLength(5);
    expect(hands[3]).toHaveLength(5);
    expect(remainingDeck).toHaveLength(33);

    const allIds = [...hands.flat(), ...remainingDeck].map((c) => c.id);
    expect(allIds).toHaveLength(54);
    expect(new Set(allIds).size).toBe(54);
  });

  it('deals 6 cards to dealer and 5 cards to others for 8 players (2 decks)', () => {
    const deck = createDeck(2);
    const { hands, remainingDeck } = dealOpeningHands(deck, 8, 0);

    expect(hands).toHaveLength(8);
    expect(hands[0]).toHaveLength(6);
    for (let i = 1; i < 8; i++) {
      expect(hands[i]).toHaveLength(5);
    }
    expect(remainingDeck).toHaveLength(67);
  });

  it('sorts hands descending (BJ > SJ > 2 > A > ... > 3) and ascending', () => {
    const sample: Card[] = [
      { id: 'd0_S_3', deckIndex: 0, suit: 'S', rank: 3 },
      { id: 'd0_JOKER_17', deckIndex: 0, suit: 'JOKER', rank: 17 },
      { id: 'd0_H_15', deckIndex: 0, suit: 'H', rank: 15 },
      { id: 'd0_C_14', deckIndex: 0, suit: 'C', rank: 14 },
      { id: 'd0_JOKER_16', deckIndex: 0, suit: 'JOKER', rank: 16 },
    ];

    expect(sortHand(sample, 'desc').map((c) => c.rank)).toEqual([17, 16, 15, 14, 3]);
    expect(sortHand(sample, 'asc').map((c) => c.rank)).toEqual([3, 14, 15, 16, 17]);
  });

  it('shuffles deterministically with injected rng and preserves all cards', () => {
    const deck = createDeck(1);
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const shuffled = shuffleDeck(deck, rng);
    expect(shuffled).toHaveLength(54);
    expect(new Set(shuffled.map((c) => c.id)).size).toBe(54);
    expect(shuffled.map((c) => c.id)).not.toEqual(deck.map((c) => c.id));
  });

  it('formats rank labels accurately', () => {
    expect(rankLabel(3)).toBe('3');
    expect(rankLabel(11)).toBe('J');
    expect(rankLabel(14)).toBe('A');
    expect(rankLabel(15)).toBe('2');
    expect(rankLabel(16)).toBe('小王');
    expect(rankLabel(17)).toBe('大王');
  });
});
