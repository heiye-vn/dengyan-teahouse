import { describe, it, expect } from 'vitest';
import {
  createInitialRoom,
  startRound,
  applyPlay,
  applyPass,
  applyAiOrTimeoutStep,
  computeRoundSummary,
} from '../reducer';
import type { Card, RankValue, RoomConfig, SeatInfo, Suit } from '../types';

let seq = 0;
function c(rank: RankValue, suit?: Suit, deckIndex: 0 | 1 = 0): Card {
  const actualSuit: Suit = rank >= 16 ? 'JOKER' : suit ?? 'S';
  return {
    id: `r${seq++}_d${deckIndex}_${actualSuit}_${rank}`,
    deckIndex,
    suit: actualSuit,
    rank,
  };
}

function makeSeats(count: number): SeatInfo[] {
  return Array.from({ length: count }, (_, idx) => ({
    seatIndex: idx,
    type: idx === 0 ? 'HUMAN' : 'AI',
    openid: idx === 0 ? 'user_0' : `ai_${idx}`,
    nickName: idx === 0 ? '房主' : `茶客${idx}`,
    avatarId: `tea_0${(idx % 8) + 1}`,
    ready: true,
    online: true,
    autoPlay: false,
    cardCount: 0,
    playCount: 0,
    lastActionText: '',
    totalScore: 0,
  }));
}

function makeRoom(count: number, config?: Partial<RoomConfig>) {
  const seats = makeSeats(count);
  const room = createInitialRoom('room_1', '123456', seats[0], {
    maxPlayers: count,
    deckCount: count >= 7 ? 2 : 1,
    ...config,
  });
  room.seats = seats;
  return room;
}

describe('reducer module', () => {
  it('rejects out-of-turn play, duplicate/unowned cardIds, and lead pass', () => {
    const room = makeRoom(3);
    const started = startRound(room, () => 0.5, 1000);

    // Wrong seat
    expect(() =>
      applyPlay(started.room, started.secrets, started.hands, 1, [started.hands[1][0].id])
    ).toThrow(/轮到/);

    // Lead player cannot pass
    expect(() =>
      applyPass(started.room, started.secrets, started.hands, 0)
    ).toThrow(/先手/);

    // Duplicate cardId
    const firstId = started.hands[0][0].id;
    expect(() =>
      applyPlay(started.room, started.secrets, started.hands, 0, [firstId, firstId])
    ).toThrow(/重复|合法/);

    // Unowned cardId
    expect(() =>
      applyPlay(started.room, started.secrets, started.hands, 0, ['non_existent_card'])
    ).toThrow(/不在手牌/);
  });

  it('respects preferredOption on ambiguous wildcard follow (Review Focus #1)', () => {
    const room = makeRoom(3);
    const base = startRound(room, () => 0.5, 1000);

    // Construct controlled hands: seat 0 leads 3-4-5, seat 1 has 5 + SJ + BJ + 9
    const s0Cards = [c(3), c(4), c(5), c(10), c(11)];
    const s1Play = [c(5, 'H'), c(16), c(17)];
    const s1Cards = [...s1Play, c(9)];
    const s2Cards = [c(8), c(12), c(13)];
    base.hands = { 0: s0Cards, 1: s1Cards, 2: s2Cards };
    base.room.seats.forEach((s, i) => {
      s.cardCount = base.hands[i].length;
    });

    const afterLead = applyPlay(
      base.room,
      base.secrets,
      base.hands,
      0,
      [s0Cards[0].id, s0Cards[1].id, s0Cards[2].id],
      undefined,
      2000
    );

    // Branch A: without preferredOption -> defaults to STRAIGHT 4-5-6, multiplier stays 1
    const asStraight = applyPlay(
      afterLead.room,
      afterLead.secrets,
      afterLead.hands,
      1,
      s1Play.map((x) => x.id),
      undefined,
      3000
    );
    expect(asStraight.room.lastPlay?.option.type).toBe('STRAIGHT');
    expect(asStraight.room.multiplier).toBe(1);
    expect(asStraight.room.bombCount).toBe(0);

    // Branch B: with preferredOption BOMB -> records BOMB 555 and doubles multiplier
    const asBomb = applyPlay(
      afterLead.room,
      afterLead.secrets,
      afterLead.hands,
      1,
      s1Play.map((x) => x.id),
      { type: 'BOMB', primaryRank: 5 },
      3000
    );
    expect(asBomb.room.lastPlay?.option.type).toBe('BOMB');
    expect(asBomb.room.multiplier).toBe(2);
    expect(asBomb.room.bombCount).toBe(1);
  });

  it('allows lone joker lead win but blocks lone joker follow (Review Focus #2)', () => {
    const room = makeRoom(2);
    const base = startRound(room, () => 0.5, 1000);
    const joker = c(17);
    const card5 = c(5);
    const card9 = c(9);
    base.hands = { 0: [card5, card9], 1: [joker] };
    base.room.seats[0].cardCount = 2;
    base.room.seats[1].cardCount = 1;

    // Seat 0 plays 5 -> Seat 1 has only BJ -> cannot follow with BJ
    const step1 = applyPlay(base.room, base.secrets, base.hands, 0, [card5.id], undefined, 2000);
    expect(() =>
      applyPlay(step1.room, step1.secrets, step1.hands, 1, [joker.id], undefined, 2500)
    ).toThrow(/不合法/);

    // Now test Seat 0 holding only BJ on lead -> wins immediately!
    const leadBase = startRound(room, () => 0.5, 1000);
    leadBase.hands = { 0: [joker], 1: [card5, card9] };
    leadBase.room.seats[0].cardCount = 1;
    leadBase.room.seats[1].cardCount = 2;

    const won = applyPlay(leadBase.room, leadBase.secrets, leadBase.hands, 0, [joker.id], undefined, 2000);
    expect(won.event).toBe('ROUND_OVER');
    expect(won.room.status).toBe('ROUND_OVER');
    expect(won.room.winnerSeat).toBe(0);
  });

  it('handles WINNER_ONLY vs ALL_PLAYERS draw and exhausted deck safely (Review Focus #3)', () => {
    // 5 players, ALL_PLAYERS draw, only 2 cards left in deck
    const room = makeRoom(5, { drawMode: 'ALL_PLAYERS' });
    const base = startRound(room, () => 0.5, 1000);
    base.secrets.deck = [c(11), c(12)];
    base.room.deckCount = 2;

    // Seat 0 plays a card, then seats 1,2,3,4 all pass
    const leadCard = base.hands[0][0];
    // Ensure leadCard is not a lone joker (seat 0 has 6 cards; pick a non-joker)
    const nonJoker = base.hands[0].find((x) => x.rank < 16) ?? leadCard;
    let state = applyPlay(base.room, base.secrets, base.hands, 0, [nonJoker.id], undefined, 2000);
    const countsAfterPlay = state.room.seats.map((s) => s.cardCount);

    state = applyPass(state.room, state.secrets, state.hands, 1, 2100);
    state = applyPass(state.room, state.secrets, state.hands, 2, 2200);
    state = applyPass(state.room, state.secrets, state.hands, 3, 2300);
    state = applyPass(state.room, state.secrets, state.hands, 4, 2400);

    expect(state.event).toBe('ROUND_CLEARED');
    expect(state.room.lastPlay).toBeNull();
    expect(state.room.currentTurnSeat).toBe(0);
    expect(state.room.deckCount).toBe(0);
    expect(state.secrets.deck).toHaveLength(0);
    // Only seats 0 and 1 received 1 card each; seats 2, 3, 4 unchanged; no undefined cards
    expect(state.hands[0]).toHaveLength(countsAfterPlay[0] + 1);
    expect(state.hands[1]).toHaveLength(countsAfterPlay[1] + 1);
    expect(state.hands[2]).toHaveLength(countsAfterPlay[2]);
    expect(state.hands[3]).toHaveLength(countsAfterPlay[3]);
    expect(state.hands[4]).toHaveLength(countsAfterPlay[4]);
    for (let i = 0; i < 5; i++) {
      expect(state.hands[i].every((x) => x && typeof x.id === 'string')).toBe(true);
    }

    // Clear round again when deck is 0 -> skips draw cleanly
    const nextLead = state.hands[0].find((x) => x.rank < 16)!;
    state = applyPlay(state.room, state.secrets, state.hands, 0, [nextLead.id], undefined, 3000);
    state = applyPass(state.room, state.secrets, state.hands, 1, 3100);
    state = applyPass(state.room, state.secrets, state.hands, 2, 3200);
    state = applyPass(state.room, state.secrets, state.hands, 3, 3300);
    state = applyPass(state.room, state.secrets, state.hands, 4, 3400);
    expect(state.event).toBe('ROUND_CLEARED');
    expect(state.room.deckCount).toBe(0);
  });

  it('clears stale lastActionText from other seats when a new play is made (Review I4)', () => {
    const room = makeRoom(3);
    const base = startRound(room, () => 0.5, 1000);
    base.hands = {
      0: [c(3), c(9), c(10)],
      1: [c(7), c(8), c(11)],
      2: [c(4), c(12), c(13)],
    };
    base.room.seats.forEach((s, i) => {
      s.cardCount = base.hands[i].length;
    });

    let state = applyPlay(base.room, base.secrets, base.hands, 0, [base.hands[0][0].id], undefined, 2000);
    state = applyPass(state.room, state.secrets, state.hands, 1, 2100);
    expect(state.room.seats[1].lastActionText).toBe('过');

    // Seat 2 plays 4 -> seat 1's stale '过' must be cleared
    state = applyPlay(state.room, state.secrets, state.hands, 2, [state.hands[2][0].id], undefined, 2200);
    expect(state.room.seats[1].lastActionText).toBe('');
    expect(state.room.seats[0].lastActionText).toBe('');
    expect(state.room.seats[2].lastActionText).toContain('4');
  });

  it('computes zero-sum scores with 1-card safe zone, bomb/spring multipliers, and per-player score cap', () => {
    const room = makeRoom(4, { baseScore: 1, maxScoreCap: 40, oneCardSafe: true });
    const base = startRound(room, () => 0.5, 1000);

    // 2 bombs -> globalMultiplier = 4
    // seat 1: 5 cards, playCount=0 (spring x2 -> mult 8 -> raw 40 -> capped 40)
    // seat 2: 3 cards, playCount=1 (mult 4 -> raw 12)
    // seat 3: 1 card, playCount=2 -> SAFE ZONE -> 0 loss!
    base.room.multiplier = 4;
    base.room.bombCount = 2;
    base.room.seats[0].playCount = 3;
    base.room.seats[1].playCount = 0; // spring
    base.room.seats[2].playCount = 1;
    base.room.seats[3].playCount = 2;
    const finalHands: Record<number, Card[]> = {
      0: [],
      1: [c(3), c(4), c(5), c(6), c(7)], // 5 * 8 = 40
      2: [c(8), c(9), c(10)], // 3 * 4 = 12
      3: [c(11)], // 1 card -> safe zone = 0
    };

    const { summary, updatedSeats } = computeRoundSummary(base.room, finalHands, 0);
    expect(summary.find((x) => x.seatIndex === 1)?.isSpring).toBe(true);
    expect(summary.find((x) => x.seatIndex === 1)?.scoreDelta).toBe(-40);
    expect(summary.find((x) => x.seatIndex === 2)?.scoreDelta).toBe(-12);
    expect(summary.find((x) => x.seatIndex === 3)?.isSafeZone).toBe(true);
    expect(summary.find((x) => x.seatIndex === 3)?.scoreDelta).toBe(0);
    expect(summary.find((x) => x.seatIndex === 0)?.scoreDelta).toBe(52);
    expect(updatedSeats.reduce((acc, s) => acc + s.totalScore, 0)).toBe(0);

    // 3 bombs (globalMultiplier=8): seat 1 raw 5*16=80 -> clamped to 40 when maxScoreCap=40
    base.room.multiplier = 8;
    const capped = computeRoundSummary(base.room, finalHands, 0);
    expect(capped.summary.find((x) => x.seatIndex === 1)?.scoreDelta).toBe(-40);
    expect(capped.summary.find((x) => x.seatIndex === 2)?.scoreDelta).toBe(-24);
    expect(capped.summary.find((x) => x.seatIndex === 0)?.scoreDelta).toBe(64);

    // Uncapped (maxScoreCap=0) & safe zone off (oneCardSafe=false)
    base.room.config.maxScoreCap = 0;
    base.room.config.oneCardSafe = false;
    const uncapped = computeRoundSummary(base.room, finalHands, 0);
    expect(uncapped.summary.find((x) => x.seatIndex === 1)?.scoreDelta).toBe(-80);
    expect(uncapped.summary.find((x) => x.seatIndex === 3)?.isSafeZone).toBe(false);
    expect(uncapped.summary.find((x) => x.seatIndex === 3)?.scoreDelta).toBe(-8);
  });

  it('completes full AI self-play simulations for 2, 4, and 8 players with zero-sum scores', () => {
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (const playerCount of [2, 4, 8]) {
      let room = makeRoom(playerCount, {
        drawMode: playerCount === 8 ? 'WINNER_ONLY' : 'ALL_PLAYERS',
      });
      for (let round = 0; round < 5; round++) {
        let state = startRound(room, rng, 10000 + round * 1000);
        let steps = 0;
        while (state.room.status === 'PLAYING' && steps < 600) {
          state = applyAiOrTimeoutStep(
            state.room,
            state.secrets,
            state.hands,
            'AI',
            10000 + steps * 100
          );
          steps++;
        }
        expect(state.room.status).toBe('ROUND_OVER');
        expect(state.room.winnerSeat).not.toBeNull();
        expect(state.room.seats.reduce((sum, s) => sum + s.totalScore, 0)).toBe(0);
        // Next round dealer becomes previous winner
        room = state.room;
        const nextRound = startRound(room, rng, 99999);
        expect(nextRound.room.dealerSeat).toBe(state.room.winnerSeat);
      }
    }
  });
});
