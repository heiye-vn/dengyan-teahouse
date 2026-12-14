import { describe, it, expect, vi, afterEach } from 'vitest';
import { CLOUD_ENV_ID, isCloudConfigured, EMOTE_PRESETS } from '../../miniprogram/config/env';
import { computeOpponentSeats } from '../../miniprogram/utils/seatLayout';
import { getVoiceKeyForPlay } from '../../miniprogram/utils/audio';
import { getNextStepDelayMs } from '../../miniprogram/services/roomService';
import { LocalRoomService } from '../../miniprogram/services/localRoomService';
import type { PlayOption, SeatInfo, TableViewState } from '../../shared/engine/types';

function makeDummySeats(count: number): SeatInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    seatIndex: i,
    type: i === 0 ? 'HUMAN' : 'AI',
    openid: i === 0 ? 'me' : `ai_${i}`,
    nickName: `玩家${i}`,
    avatarId: `tea_0${(i % 8) + 1}`,
    ready: true,
    online: true,
    autoPlay: false,
    cardCount: 5,
    playCount: 0,
    lastActionText: '',
    totalScore: 0,
  }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('miniprogram config, layout & local service', () => {
  it('evaluates CLOUD_ENV_ID placeholder check accurately and ships 川味 emotes (Review Focus #5)', () => {
    const isPlaceholder =
      !CLOUD_ENV_ID || CLOUD_ENV_ID.trim() === '' || CLOUD_ENV_ID === 'your-cloud-env-id';
    expect(isCloudConfigured()).toBe(!isPlaceholder);
    expect(EMOTE_PRESETS.length).toBeGreaterThanOrEqual(8);
  });

  it('maps 2..8 players clockwise relative to mySeatIndex into top/left/right zones', () => {
    for (const total of [2, 3, 4, 5, 6, 7, 8]) {
      const seats = makeDummySeats(total);
      const mySeat = Math.min(1, total - 1);
      const positioned = computeOpponentSeats(seats, mySeat);

      expect(positioned).toHaveLength(total - 1);
      expect(positioned.every((p) => p.seat.seatIndex !== mySeat)).toBe(true);
      // Verify clockwise order starting from (mySeat + 1) % total
      const expectedOrder = Array.from(
        { length: total - 1 },
        (_, offset) => (mySeat + 1 + offset) % total
      );
      expect(positioned.map((p) => p.seat.seatIndex)).toEqual(expectedOrder);

      // 2..4 normal, 5..8 compact
      const expectedDensity = total <= 4 ? 'normal' : 'compact';
      expect(positioned.every((p) => p.density === expectedDensity)).toBe(true);
    }
  });

  it('drives a full local match with AI steps, emote, autoPlay toggle, and next round', async () => {
    vi.useFakeTimers();

    const service = LocalRoomService.createQuickMatch(
      { nickName: '老大', avatarId: 'tea_01' },
      { maxPlayers: 4, drawMode: 'WINNER_ONLY' }
    );

    let latest: TableViewState | null = null;
    const unsub = service.subscribe((s) => {
      latest = s;
    });

    await service.startGame();
    expect(latest).not.toBeNull();
    expect(latest!.room.status).toBe('PLAYING');
    expect(latest!.myHand).toHaveLength(6); // Host is dealer on round 1
    expect(latest!.room.currentTurnSeat).toBe(0);

    // Send emote
    await service.sendEmote('rush', '快点嘛，花儿都谢了');
    expect(latest!.room.lastEmote?.text).toBe('快点嘛，花儿都谢了');

    // Play a valid single non-joker card
    const leadCard = latest!.myHand.find((c) => c.rank < 16)!;
    await service.playCards([leadCard.id]);
    expect(latest!.myHand).toHaveLength(5);
    expect(latest!.room.currentTurnSeat).toBe(1);

    // Advance AI timers (extended display duration >= 1800ms after a play)
    await vi.advanceTimersByTimeAsync(2000);
    expect(latest!.room.turnSeq).toBeGreaterThan(2);

    // Enable autoPlay and let whole round finish automatically
    await service.toggleAutoPlay(true);
    for (let i = 0; i < 160 && latest!.room.status === 'PLAYING'; i++) {
      await vi.advanceTimersByTimeAsync(2500);
    }
    expect(latest!.room.status).toBe('ROUND_OVER');
    expect(latest!.room.roundSummary).toHaveLength(4);

    // Start next round on same table
    await service.startNextRound();
    expect(latest!.room.status).toBe('PLAYING');
    expect(latest!.room.roundNumber).toBe(2);

    unsub();
    service.dispose();
  });

  it('refreshes turnDeadline when cancelling autoPlay on own turn in LocalRoomService (Review I5)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);

    const service = LocalRoomService.createQuickMatch(
      { nickName: '老大', avatarId: 'tea_01' },
      { maxPlayers: 2, turnTimeoutSec: 25 }
    );
    await service.startGame();
    await service.toggleAutoPlay(true);

    vi.setSystemTime(34000); // near deadline
    await service.toggleAutoPlay(false);
    const snap = service.getSnapshot();
    expect(snap.room.turnDeadline).toBe(34000 + 25000);
    service.dispose();
  });

  it('maps every play pattern to its Chinese voice callout key and extends display delays', async () => {
    const opt = (type: PlayOption['type'], primaryRank: PlayOption['primaryRank']): PlayOption => ({
      type,
      primaryRank,
      length: 1,
      resolvedRanks: [primaryRank],
      wildcardBindings: [],
      label: '',
    });

    expect(getVoiceKeyForPlay(opt('SINGLE', 4))).toBe('v_s_4');
    expect(getVoiceKeyForPlay(opt('SINGLE', 15))).toBe('v_s_15');
    expect(getVoiceKeyForPlay(opt('SINGLE', 17))).toBe('v_s_17');
    expect(getVoiceKeyForPlay(opt('PAIR', 7))).toBe('v_p_7');
    expect(getVoiceKeyForPlay(opt('STRAIGHT', 6))).toBe('v_straight');
    expect(getVoiceKeyForPlay(opt('CONSECUTIVE_PAIRS', 5))).toBe('v_consec_pairs');
    expect(getVoiceKeyForPlay(opt('BOMB', 8))).toBe('v_bomb');
    expect(getVoiceKeyForPlay(opt('JOKER_BOMB', 17))).toBe('v_joker_bomb');

    const svc = LocalRoomService.createQuickMatch({ nickName: '老大', avatarId: 'tea_01' });
    await svc.startGame();
    const snap = svc.getSnapshot();
    expect(getNextStepDelayMs(snap.room)).toBe(1200);
    expect(
      getNextStepDelayMs({
        ...snap.room,
        passCount: 0,
        lastPlay: { seatIndex: 0, option: opt('SINGLE', 4), cards: [] },
      })
    ).toBe(1800);
    expect(
      getNextStepDelayMs({
        ...snap.room,
        passCount: 0,
        lastPlay: { seatIndex: 0, option: opt('BOMB', 8), cards: [] },
      })
    ).toBe(2300);
    expect(
      getNextStepDelayMs({
        ...snap.room,
        passCount: 1,
        lastPlay: { seatIndex: 0, option: opt('SINGLE', 4), cards: [] },
      })
    ).toBe(1150);
    svc.dispose();
  });
});
