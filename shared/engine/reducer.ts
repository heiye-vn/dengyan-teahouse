import { chooseAiMove, chooseTimeoutMove } from './ai';
import { createDeck, dealOpeningHands, shuffleDeck, sortHand } from './deck';
import {
  DEFAULT_ROOM_CONFIG,
  type Card,
  type PlayIntent,
  type RoomConfig,
  type RoomSecrets,
  type RoomState,
  type RoundSummaryItem,
  type SeatInfo,
} from './types';
import { matchPlayOption } from './validator';

export interface EngineResult {
  room: RoomState;
  secrets: RoomSecrets;
  hands: Record<number, Card[]>;
  event: 'STARTED' | 'PLAYED' | 'PASSED' | 'ROUND_CLEARED' | 'ROUND_OVER';
}

function cloneHands(hands: Record<number, Card[]>): Record<number, Card[]> {
  const copy: Record<number, Card[]> = {};
  for (const key of Object.keys(hands)) {
    const idx = Number(key);
    copy[idx] = hands[idx].slice();
  }
  return copy;
}

function extractAiHands(
  seats: SeatInfo[],
  hands: Record<number, Card[]>
): Record<number, Card[]> {
  const aiHands: Record<number, Card[]> = {};
  for (const seat of seats) {
    if (seat.type === 'AI') {
      aiHands[seat.seatIndex] = (hands[seat.seatIndex] ?? []).slice();
    }
  }
  return aiHands;
}

/** 创建初始等待状态房间 */
export function createInitialRoom(
  roomId: string,
  roomCode: string,
  hostSeat: SeatInfo,
  config?: Partial<RoomConfig>,
  now: number = Date.now()
): RoomState {
  const maxPlayers = Math.min(8, Math.max(2, config?.maxPlayers ?? DEFAULT_ROOM_CONFIG.maxPlayers));
  const defaultDeckCount: 1 | 2 = maxPlayers >= 7 ? 2 : 1;
  const mergedConfig: RoomConfig = {
    ...DEFAULT_ROOM_CONFIG,
    ...config,
    maxPlayers,
    deckCount: config?.deckCount ?? defaultDeckCount,
  };

  return {
    roomId,
    roomCode,
    hostOpenId: hostSeat.openid,
    status: 'WAITING',
    config: mergedConfig,
    seats: [{ ...hostSeat, seatIndex: 0, ready: true }],
    roundNumber: 0,
    dealerSeat: 0,
    deckCount: 0,
    currentTurnSeat: 0,
    turnSeq: 0,
    turnDeadline: 0,
    lastPlay: null,
    passCount: 0,
    multiplier: 1,
    bombCount: 0,
    jokerBombCount: 0,
    winnerSeat: null,
    roundSummary: [],
    lastEmote: null,
    version: 1,
    updatedAt: now,
  };
}

/** 开始新一局（首局由当前 dealerSeat 当庄；同桌连打自动由上一局赢家当庄） */
export function startRound(
  room: RoomState,
  rng: () => number = Math.random,
  now: number = Date.now()
): EngineResult {
  const playerCount = room.seats.length;
  if (playerCount < 2 || playerCount > 8) {
    throw new Error(`开局人数须在 2–8 人之间，当前为 ${playerCount} 人`);
  }

  const dealerSeat =
    room.winnerSeat !== null && room.winnerSeat >= 0 && room.winnerSeat < playerCount
      ? room.winnerSeat
      : room.dealerSeat >= 0 && room.dealerSeat < playerCount
        ? room.dealerSeat
        : 0;

  const fullDeck = shuffleDeck(createDeck(room.config.deckCount), rng);
  const { hands: dealtHands, remainingDeck } = dealOpeningHands(fullDeck, playerCount, dealerSeat);

  const hands: Record<number, Card[]> = {};
  const nextSeats: SeatInfo[] = room.seats.map((seat, idx) => {
    hands[idx] = dealtHands[idx];
    return {
      ...seat,
      seatIndex: idx,
      autoPlay: false,
      cardCount: dealtHands[idx].length,
      playCount: 0,
      lastActionText: idx === dealerSeat ? '庄家先手' : '',
    };
  });

  const nextVersion = room.version + 1;
  const nextRoom: RoomState = {
    ...room,
    status: 'PLAYING',
    seats: nextSeats,
    roundNumber: room.roundNumber + 1,
    dealerSeat,
    deckCount: remainingDeck.length,
    currentTurnSeat: dealerSeat,
    turnSeq: room.turnSeq + 1,
    turnDeadline: now + room.config.turnTimeoutSec * 1000,
    lastPlay: null,
    passCount: 0,
    multiplier: 1,
    bombCount: 0,
    jokerBombCount: 0,
    winnerSeat: null,
    roundSummary: [],
    version: nextVersion,
    updatedAt: now,
  };

  const secrets: RoomSecrets = {
    roomId: room.roomId,
    deck: remainingDeck,
    aiHands: extractAiHands(nextSeats, hands),
    version: nextVersion,
    updatedAt: now,
  };

  return { room: nextRoom, secrets, hands, event: 'STARTED' };
}

/** 计算单局零和结算与累计积分（支持剩 1 张安全区免扣分 + 单人单局封顶） */
export function computeRoundSummary(
  room: RoomState,
  hands: Record<number, Card[]>,
  winnerSeat: number
): { summary: RoundSummaryItem[]; updatedSeats: SeatInfo[] } {
  const { baseScore } = room.config;
  const oneCardSafe = room.config.oneCardSafe !== false;
  const scoreCap = typeof room.config.maxScoreCap === 'number' ? room.config.maxScoreCap : 40;
  const globalMultiplier = room.multiplier;

  let totalWinPoints = 0;
  const rawLosses = new Map<
    number,
    { loss: number; isSpring: boolean; isSafeZone: boolean; effMult: number; remain: number }
  >();

  for (const seat of room.seats) {
    if (seat.seatIndex === winnerSeat) continue;
    const remain = (hands[seat.seatIndex] ?? []).length;
    const isSafeZone = oneCardSafe && remain === 1;
    const isSpring = !isSafeZone && seat.playCount === 0;
    const effMult = globalMultiplier * (isSpring ? 2 : 1);
    let loss = isSafeZone ? 0 : baseScore * remain * effMult;
    if (!isSafeZone && scoreCap > 0) {
      loss = Math.min(scoreCap, loss);
    }
    totalWinPoints += loss;
    rawLosses.set(seat.seatIndex, { loss, isSpring, isSafeZone, effMult, remain });
  }

  const updatedSeats: SeatInfo[] = [];
  const summary: RoundSummaryItem[] = [];

  for (const seat of room.seats) {
    if (seat.seatIndex === winnerSeat) {
      const totalScore = seat.totalScore + totalWinPoints;
      updatedSeats.push({
        ...seat,
        cardCount: 0,
        lastActionText: '胜出',
        totalScore,
      });
      summary.push({
        seatIndex: seat.seatIndex,
        nickName: seat.nickName,
        avatarId: seat.avatarId,
        isWinner: true,
        remainingCards: 0,
        isSpring: false,
        isSafeZone: false,
        effectiveMultiplier: globalMultiplier,
        scoreDelta: totalWinPoints,
        totalScore,
      });
    } else {
      const info = rawLosses.get(seat.seatIndex)!;
      const scoreDelta = info.loss === 0 ? 0 : -info.loss;
      const totalScore = seat.totalScore + scoreDelta;
      updatedSeats.push({
        ...seat,
        cardCount: info.remain,
        totalScore,
      });
      summary.push({
        seatIndex: seat.seatIndex,
        nickName: seat.nickName,
        avatarId: seat.avatarId,
        isWinner: false,
        remainingCards: info.remain,
        isSpring: info.isSpring,
        isSafeZone: info.isSafeZone,
        effectiveMultiplier: info.effMult,
        scoreDelta,
        totalScore,
      });
    }
  }

  // 结算列表按胜者优先、单局得失分降序便于展示
  summary.sort((a, b) => {
    if (a.isWinner !== b.isWinner) return a.isWinner ? -1 : 1;
    return b.scoreDelta - a.scoreDelta;
  });

  return { summary, updatedSeats };
}

/** 执行一次出牌动作 */
export function applyPlay(
  room: RoomState,
  secrets: RoomSecrets,
  hands: Record<number, Card[]>,
  seatIndex: number,
  cardIds: string[],
  preferred?: PlayIntent,
  now: number = Date.now()
): EngineResult {
  if (room.status !== 'PLAYING') {
    throw new Error('当前不在对局中，无法出牌');
  }
  if (room.currentTurnSeat !== seatIndex) {
    throw new Error('尚未轮到该玩家行动');
  }
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    throw new Error('请选择要打出的手牌');
  }
  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    throw new Error('提交的牌存在重复 ID');
  }

  const playerHand = hands[seatIndex] ?? [];
  const cardMap = new Map(playerHand.map((card) => [card.id, card]));
  const playedCards: Card[] = [];
  for (const id of cardIds) {
    const found = cardMap.get(id);
    if (!found) {
      throw new Error(`所选牌 ${id} 不在手牌中`);
    }
    playedCards.push(found);
  }

  const matched = matchPlayOption(playedCards, room.lastPlay, playerHand.length, preferred);
  if (!matched) {
    throw new Error('所选牌型不合法或无法压制桌面牌型');
  }

  const nextHands = cloneHands(hands);
  const remainingHand = playerHand.filter((c) => !uniqueIds.has(c.id));
  nextHands[seatIndex] = remainingHand;

  const isBomb = matched.type === 'BOMB';
  const isJokerBomb = matched.type === 'JOKER_BOMB';
  const nextMultiplier = isBomb || isJokerBomb ? room.multiplier * 2 : room.multiplier;
  const nextBombCount = room.bombCount + (isBomb ? 1 : 0);
  const nextJokerBombCount = room.jokerBombCount + (isJokerBomb ? 1 : 0);

  const nextSeats = room.seats.map((seat) => {
    if (seat.seatIndex === seatIndex) {
      return {
        ...seat,
        cardCount: remainingHand.length,
        playCount: seat.playCount + 1,
        lastActionText: matched.label,
      };
    }
    return { ...seat, lastActionText: '' };
  });

  const nextVersion = room.version + 1;
  const lastPlay = {
    seatIndex,
    option: matched,
    cards: playedCards,
  };

  // 检查是否出完手牌立即获胜
  if (remainingHand.length === 0) {
    const intermediateRoom: RoomState = {
      ...room,
      seats: nextSeats,
      lastPlay,
      passCount: 0,
      multiplier: nextMultiplier,
      bombCount: nextBombCount,
      jokerBombCount: nextJokerBombCount,
    };
    const { summary, updatedSeats } = computeRoundSummary(intermediateRoom, nextHands, seatIndex);
    const finishedRoom: RoomState = {
      ...intermediateRoom,
      status: 'ROUND_OVER',
      seats: updatedSeats,
      winnerSeat: seatIndex,
      roundSummary: summary,
      turnSeq: room.turnSeq + 1,
      turnDeadline: 0,
      version: nextVersion,
      updatedAt: now,
    };
    const nextSecrets: RoomSecrets = {
      ...secrets,
      aiHands: extractAiHands(updatedSeats, nextHands),
      version: nextVersion,
      updatedAt: now,
    };
    return { room: finishedRoom, secrets: nextSecrets, hands: nextHands, event: 'ROUND_OVER' };
  }

  const nextTurnSeat = (seatIndex + 1) % room.seats.length;
  const nextRoom: RoomState = {
    ...room,
    seats: nextSeats,
    currentTurnSeat: nextTurnSeat,
    turnSeq: room.turnSeq + 1,
    turnDeadline: now + room.config.turnTimeoutSec * 1000,
    lastPlay,
    passCount: 0,
    multiplier: nextMultiplier,
    bombCount: nextBombCount,
    jokerBombCount: nextJokerBombCount,
    version: nextVersion,
    updatedAt: now,
  };
  const nextSecrets: RoomSecrets = {
    ...secrets,
    aiHands: extractAiHands(nextSeats, nextHands),
    version: nextVersion,
    updatedAt: now,
  };

  return { room: nextRoom, secrets: nextSecrets, hands: nextHands, event: 'PLAYED' };
}

/** 执行一次过牌动作；若全员过牌则清桌并按配置摸牌，由本轮赢家重新先手 */
export function applyPass(
  room: RoomState,
  secrets: RoomSecrets,
  hands: Record<number, Card[]>,
  seatIndex: number,
  now: number = Date.now()
): EngineResult {
  if (room.status !== 'PLAYING') {
    throw new Error('当前不在对局中，无法过牌');
  }
  if (room.currentTurnSeat !== seatIndex) {
    throw new Error('尚未轮到该玩家行动');
  }
  if (!room.lastPlay) {
    throw new Error('先手回合必须出牌，不能过牌');
  }

  const nextHands = cloneHands(hands);
  const nextDeck = secrets.deck.slice();
  const nextPassCount = room.passCount + 1;
  const playerCount = room.seats.length;
  const nextVersion = room.version + 1;

  // 尚未全员过牌：顺延到下一家
  if (nextPassCount < playerCount - 1) {
    const nextSeats = room.seats.map((seat) =>
      seat.seatIndex === seatIndex ? { ...seat, lastActionText: '过' } : { ...seat }
    );
    const nextTurnSeat = (seatIndex + 1) % playerCount;
    const nextRoom: RoomState = {
      ...room,
      seats: nextSeats,
      currentTurnSeat: nextTurnSeat,
      turnSeq: room.turnSeq + 1,
      turnDeadline: now + room.config.turnTimeoutSec * 1000,
      passCount: nextPassCount,
      version: nextVersion,
      updatedAt: now,
    };
    const nextSecrets: RoomSecrets = {
      ...secrets,
      deck: nextDeck,
      aiHands: extractAiHands(nextSeats, nextHands),
      version: nextVersion,
      updatedAt: now,
    };
    return { room: nextRoom, secrets: nextSecrets, hands: nextHands, event: 'PASSED' };
  }

  // 全员过牌 -> 清桌 + 摸牌 + 归还先手给本轮赢家
  const roundWinnerSeat = room.lastPlay.seatIndex;
  const drewSeats = new Set<number>();

  if (nextDeck.length > 0) {
    if (room.config.drawMode === 'WINNER_ONLY') {
      const drawn = nextDeck.shift();
      if (drawn) {
        nextHands[roundWinnerSeat] = sortHand([...(nextHands[roundWinnerSeat] ?? []), drawn], 'desc');
        drewSeats.add(roundWinnerSeat);
      }
    } else {
      // ALL_PLAYERS：从本轮赢家起按顺时针每人摸 1 张，摸空即止
      for (let offset = 0; offset < playerCount; offset++) {
        if (nextDeck.length === 0) break;
        const targetSeat = (roundWinnerSeat + offset) % playerCount;
        const drawn = nextDeck.shift();
        if (drawn) {
          nextHands[targetSeat] = sortHand([...(nextHands[targetSeat] ?? []), drawn], 'desc');
          drewSeats.add(targetSeat);
        }
      }
    }
  }

  const nextSeats = room.seats.map((seat) => ({
    ...seat,
    cardCount: (nextHands[seat.seatIndex] ?? []).length,
    lastActionText:
      seat.seatIndex === roundWinnerSeat
        ? drewSeats.has(seat.seatIndex)
          ? '摸1张·先手'
          : '先手出牌'
        : drewSeats.has(seat.seatIndex)
          ? '摸1张'
          : '',
  }));

  const nextRoom: RoomState = {
    ...room,
    seats: nextSeats,
    deckCount: nextDeck.length,
    currentTurnSeat: roundWinnerSeat,
    turnSeq: room.turnSeq + 1,
    turnDeadline: now + room.config.turnTimeoutSec * 1000,
    lastPlay: null,
    passCount: 0,
    version: nextVersion,
    updatedAt: now,
  };

  const nextSecrets: RoomSecrets = {
    ...secrets,
    deck: nextDeck,
    aiHands: extractAiHands(nextSeats, nextHands),
    version: nextVersion,
    updatedAt: now,
  };

  return { room: nextRoom, secrets: nextSecrets, hands: nextHands, event: 'ROUND_CLEARED' };
}

/** 执行一次 AI 或超时托管步进 */
export function applyAiOrTimeoutStep(
  room: RoomState,
  secrets: RoomSecrets,
  hands: Record<number, Card[]>,
  mode: 'AI' | 'TIMEOUT',
  now: number = Date.now()
): EngineResult {
  if (room.status !== 'PLAYING') {
    throw new Error('当前不在对局中');
  }
  const seatIndex = room.currentTurnSeat;
  const hand = hands[seatIndex] ?? [];

  let workingRoom = room;
  if (mode === 'TIMEOUT') {
    workingRoom = {
      ...room,
      seats: room.seats.map((s) =>
        s.seatIndex === seatIndex ? { ...s, autoPlay: true } : { ...s }
      ),
    };
  }

  const opponentMinCards = Math.min(
    ...room.seats
      .filter((s) => s.seatIndex !== seatIndex)
      .map((s) => s.cardCount)
  );

  const decision =
    mode === 'TIMEOUT'
      ? chooseTimeoutMove(hand, workingRoom.lastPlay)
      : chooseAiMove(hand, workingRoom.lastPlay, {
          opponentMinCards,
          deckRemaining: workingRoom.deckCount,
        });

  if (decision.action === 'PASS') {
    return applyPass(workingRoom, secrets, hands, seatIndex, now);
  }
  return applyPlay(
    workingRoom,
    secrets,
    hands,
    seatIndex,
    decision.cardIds,
    { type: decision.option.type, primaryRank: decision.option.primaryRank },
    now
  );
}
