import { describe, it, expect } from 'vitest';
// @ts-expect-error CommonJS cloud function handlers
import { handleRoomManager } from '../../cloudfunctions/roomManager/handler.js';
// @ts-expect-error CommonJS cloud function handlers
import { handleGameAction } from '../../cloudfunctions/gameAction/handler.js';

interface DocRecord {
  _id: string;
  [key: string]: unknown;
}

/** 轻量内存 CloudBase DB 模拟器：支持 collection/doc/where 与串行事务 */
function createMockDb() {
  const store = new Map<string, Map<string, DocRecord>>();

  const ensureCol = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name)!;
  };

  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

  interface MockDbApi {
    collection(name: string): {
      doc(id: string): {
        get(): Promise<{ data: DocRecord }>;
        set(arg: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
        update(arg: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
        remove(): Promise<{ stats: { removed: number } }>;
      };
      where(query: Record<string, unknown>): {
        get(): Promise<{ data: DocRecord[] }>;
      };
    };
    runTransaction<T>(fn: (tx: MockDbApi) => Promise<T>): Promise<T>;
  }

  const buildApi = (): MockDbApi => ({
    collection(name: string) {
      const col = ensureCol(name);
      return {
        doc(id: string) {
          return {
            async get() {
              const found = col.get(id);
              if (!found) {
                throw new Error(`document.get:fail document with _id ${id} does not exist`);
              }
              return { data: clone(found) };
            },
            async set({ data }: { data: Record<string, unknown> }) {
              col.set(id, clone({ ...data, _id: id }));
              return { stats: { updated: 1 } };
            },
            async update({ data }: { data: Record<string, unknown> }) {
              const prev = col.get(id);
              if (!prev) throw new Error(`doc ${id} not found`);
              col.set(id, clone({ ...prev, ...data, _id: id }));
              return { stats: { updated: 1 } };
            },
            async remove() {
              col.delete(id);
              return { stats: { removed: 1 } };
            },
          };
        },
        where(query: Record<string, unknown>) {
          return {
            async get() {
              const matches: DocRecord[] = [];
              for (const rec of col.values()) {
                let ok = true;
                for (const [k, v] of Object.entries(query)) {
                  if (rec[k] !== v) {
                    ok = false;
                    break;
                  }
                }
                if (ok) matches.push(clone(rec));
              }
              return { data: matches };
            },
          };
        },
      };
    },
    async runTransaction<T>(fn: (tx: ReturnType<typeof buildApi>) => Promise<T>): Promise<T> {
      return await fn(buildApi());
    },
  });

  return { db: buildApi(), store };
}

describe('cloud functions (roomManager & gameAction)', () => {
  it('manages room lifecycle: create, join, addAi, permission checks, and capacity guard', async () => {
    const { db } = createMockDb();

    const created = await handleRoomManager(
      {
        action: 'createRoom',
        config: { maxPlayers: 3, drawMode: 'WINNER_ONLY' },
        profile: { nickName: '房主老张', avatarId: 'tea_01' },
      },
      { openid: 'openid_host', db, now: () => 1000 }
    );

    expect(created.ok).toBe(true);
    expect(created.roomCode).toMatch(/^\d{6}$/);
    const { roomId, roomCode } = created;

    // Guest joins
    const joined = await handleRoomManager(
      {
        action: 'joinRoom',
        roomCode,
        profile: { nickName: '好友小王', avatarId: 'tea_02' },
      },
      { openid: 'openid_guest', db, now: () => 1100 }
    );
    expect(joined.ok).toBe(true);
    expect(joined.roomId).toBe(roomId);

    // Non-host cannot add AI
    const denied = await handleRoomManager(
      { action: 'addAi', roomId },
      { openid: 'openid_guest', db, now: () => 1200 }
    );
    expect(denied.ok).toBe(false);

    // Host adds AI to fill 3rd seat
    const added = await handleRoomManager(
      { action: 'addAi', roomId },
      { openid: 'openid_host', db, now: () => 1300 }
    );
    expect(added.ok).toBe(true);

    // 4th player rejected (room full)
    const full = await handleRoomManager(
      {
        action: 'joinRoom',
        roomCode,
        profile: { nickName: '路人甲', avatarId: 'tea_03' },
      },
      { openid: 'openid_extra', db, now: () => 1400 }
    );
    expect(full.ok).toBe(false);
  });

  it('enforces 3-collection isolation, turnSeq idempotency, and server deadline timeout (Review Focus #4)', async () => {
    const { db, store } = createMockDb();
    let currentTime = 5000;
    const now = () => currentTime;

    const { roomId, roomCode } = await handleRoomManager(
      {
        action: 'createRoom',
        config: { maxPlayers: 3, turnTimeoutSec: 25 },
        profile: { nickName: '房主', avatarId: 'tea_01' },
      },
      { openid: 'openid_host', db, now }
    );
    await handleRoomManager(
      { action: 'joinRoom', roomCode, profile: { nickName: '阿明', avatarId: 'tea_02' } },
      { openid: 'openid_p1', db, now }
    );
    await handleRoomManager(
      { action: 'toggleReady', roomId, ready: true },
      { openid: 'openid_p1', db, now }
    );
    await handleRoomManager(
      { action: 'addAi', roomId },
      { openid: 'openid_host', db, now }
    );

    // Start game
    const started = await handleGameAction(
      { action: 'START_GAME', roomId },
      { openid: 'openid_host', db, now }
    );
    expect(started.ok).toBe(true);

    // Verify 3-collection isolation
    const pubRoom = store.get('rooms')!.get(roomId)!;
    expect(pubRoom.status).toBe('PLAYING');
    expect('hands' in pubRoom).toBe(false);
    expect('deck' in pubRoom).toBe(false);

    const hostHandDoc = store.get('player_hands')!.get(`${roomId}_openid_host`)!;
    const p1HandDoc = store.get('player_hands')!.get(`${roomId}_openid_p1`)!;
    const secretDoc = store.get('room_secrets')!.get(roomId)!;
    expect(hostHandDoc._openid).toBe('openid_host');
    expect((hostHandDoc.cards as unknown[]).length).toBe(6);
    expect(p1HandDoc._openid).toBe('openid_p1');
    expect((p1HandDoc.cards as unknown[]).length).toBe(5);
    expect(Array.isArray(secretDoc.deck)).toBe(true);
    expect(Object.keys(secretDoc.aiHands as Record<string, unknown>)).toEqual(['2']);

    // Out-of-turn player rejected
    const wrongTurn = await handleGameAction(
      {
        action: 'PLAY_CARDS',
        roomId,
        cardIds: [(p1HandDoc.cards as Array<{ id: string }>)[0].id],
        expectedTurnSeq: pubRoom.turnSeq,
      },
      { openid: 'openid_p1', db, now }
    );
    expect(wrongTurn.ok).toBe(false);

    // Early TIMEOUT_TICK before turnDeadline -> noop (Review Focus #4)
    currentTime = 10000; // deadline is 5000 + 25000 = 30000
    const earlyTimeout = await handleGameAction(
      { action: 'TIMEOUT_TICK', roomId, expectedTurnSeq: pubRoom.turnSeq },
      { openid: 'openid_p1', db, now }
    );
    expect(earlyTimeout.ok).toBe(true);
    expect(earlyTimeout.noop).toBe(true);

    // Real TIMEOUT_TICK after deadline -> sets host autoPlay=true and advances turnSeq
    currentTime = 31000;
    const realTimeout = await handleGameAction(
      { action: 'TIMEOUT_TICK', roomId, expectedTurnSeq: pubRoom.turnSeq },
      { openid: 'openid_p1', db, now }
    );
    expect(realTimeout.ok).toBe(true);
    expect(realTimeout.noop).toBeFalsy();

    // Concurrent duplicate TIMEOUT_TICK with stale expectedTurnSeq -> idempotent noop (Review Focus #4)
    const dupTimeout = await handleGameAction(
      { action: 'TIMEOUT_TICK', roomId, expectedTurnSeq: pubRoom.turnSeq },
      { openid: 'openid_host', db, now }
    );
    expect(dupTimeout.ok).toBe(true);
    expect(dupTimeout.noop).toBe(true);

    // Advance seat 1 (human) by PASS so it becomes seat 2 (AI) turn
    const afterTimeoutRoom = store.get('rooms')!.get(roomId)!;
    expect(afterTimeoutRoom.currentTurnSeat).toBe(1);
    const p1Pass = await handleGameAction(
      { action: 'PASS', roomId, expectedTurnSeq: afterTimeoutRoom.turnSeq },
      { openid: 'openid_p1', db, now }
    );
    expect(p1Pass.ok).toBe(true);

    // Now seat 2 is AI -> two concurrent clients call STEP_AI with same expectedTurnSeq
    const beforeAiRoom = store.get('rooms')!.get(roomId)!;
    expect(beforeAiRoom.currentTurnSeat).toBe(2);
    const aiStep1 = await handleGameAction(
      { action: 'STEP_AI', roomId, expectedTurnSeq: beforeAiRoom.turnSeq },
      { openid: 'openid_host', db, now }
    );
    const aiStep2 = await handleGameAction(
      { action: 'STEP_AI', roomId, expectedTurnSeq: beforeAiRoom.turnSeq },
      { openid: 'openid_p1', db, now }
    );
    expect(aiStep1.ok).toBe(true);
    expect(aiStep1.noop).toBeFalsy();
    expect(aiStep2.ok).toBe(true);
    expect(aiStep2.noop).toBe(true);
  });

  it('remaps winnerSeat & dealerSeat when leaving during ROUND_OVER and refreshes deadline on cancel autoPlay (Review C5, I5)', async () => {
    const { db, store } = createMockDb();
    let currentTime = 5000;
    const now = () => currentTime;

    const { roomId, roomCode } = await handleRoomManager(
      {
        action: 'createRoom',
        config: { maxPlayers: 3, turnTimeoutSec: 25 },
        profile: { nickName: '房主', avatarId: 'tea_01' },
      },
      { openid: 'openid_0', db, now }
    );
    await handleRoomManager(
      { action: 'joinRoom', roomCode, profile: { nickName: '玩家1', avatarId: 'tea_02' } },
      { openid: 'openid_1', db, now }
    );
    await handleRoomManager(
      { action: 'joinRoom', roomCode, profile: { nickName: '玩家2', avatarId: 'tea_03' } },
      { openid: 'openid_2', db, now }
    );
    await handleRoomManager({ action: 'toggleReady', roomId, ready: true }, { openid: 'openid_1', db, now });
    await handleRoomManager({ action: 'toggleReady', roomId, ready: true }, { openid: 'openid_2', db, now });

    await handleGameAction({ action: 'START_GAME', roomId }, { openid: 'openid_0', db, now });

    // Simulate seat 0 autoPlay with expired deadline, then cancel autoPlay -> turnDeadline must refresh (I5)
    const roomDoc = store.get('rooms')!.get(roomId)! as Record<string, unknown>;
    (roomDoc.seats as Array<{ autoPlay: boolean }>)[0].autoPlay = true;
    roomDoc.turnDeadline = 1000; // already expired
    currentTime = 20000;

    const cancelRes = await handleGameAction(
      { action: 'TOGGLE_AUTO_PLAY', roomId, enabled: false },
      { openid: 'openid_0', db, now }
    );
    expect(cancelRes.ok).toBe(true);
    const afterCancel = store.get('rooms')!.get(roomId)!;
    expect(afterCancel.turnDeadline).toBe(20000 + 25000);

    // Simulate ROUND_OVER where seat 2 (openid_2) won, then seat 0 leaves -> winnerSeat must remap 2 -> 1 (C5)
    const r = store.get('rooms')!.get(roomId)!;
    r.status = 'ROUND_OVER';
    r.winnerSeat = 2;
    r.dealerSeat = 2;
    await handleRoomManager({ action: 'leaveRoom', roomId }, { openid: 'openid_0', db, now });

    const afterLeave = store.get('rooms')!.get(roomId)!;
    expect((afterLeave.seats as Array<{ openid: string }>)[1].openid).toBe('openid_2');
    expect(afterLeave.winnerSeat).toBe(1);
    expect(afterLeave.dealerSeat).toBe(1);
  });
});
