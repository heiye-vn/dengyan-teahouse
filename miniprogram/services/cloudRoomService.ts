import { isCloudConfigured } from '../config/env';
import {
  matchPlayOption,
  type Card,
  type PlayerProfile,
  type PlayIntent,
  type RoomConfig,
  type RoomState,
  type TableViewState,
} from '../engine/index';
import type { IRoomService, TableStateListener } from './roomService';

const AI_STEP_DELAY_MS = 850;

interface CloudFnResult {
  ok: boolean;
  error?: string;
  roomId?: string;
  roomCode?: string;
  openid?: string;
  noop?: boolean;
}

interface RealtimeWatcher {
  close(): void | Promise<void>;
}

async function callCloud(name: string, data: Record<string, unknown>): Promise<CloudFnResult> {
  if (!isCloudConfigured()) {
    throw new Error('尚未配置微信云开发环境 ID（请按 DEPLOY.md 填入后再联机）');
  }
  if (typeof wx === 'undefined' || !wx.cloud) {
    throw new Error('当前环境不支持微信云开发，请使用微信开发者工具或真机运行');
  }
  const res = await wx.cloud.callFunction({ name, data });
  const result = (res.result ?? {}) as CloudFnResult;
  if (!result.ok) {
    throw new Error(result.error || '云端处理失败');
  }
  return result;
}

export class CloudRoomService implements IRoomService {
  readonly mode = 'CLOUD' as const;

  private readonly roomId: string;
  private myOpenId = '';
  private room: RoomState | null = null;
  private myHand: Card[] = [];
  private listeners = new Set<TableStateListener>();
  private roomWatcher: RealtimeWatcher | null = null;
  private handWatcher: RealtimeWatcher | null = null;
  private stepTimer: ReturnType<typeof setTimeout> | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private constructor(roomId: string, myOpenId: string) {
    this.roomId = roomId;
    this.myOpenId = myOpenId;
  }

  static async createRoom(
    profile: PlayerProfile,
    config: Partial<RoomConfig>
  ): Promise<CloudRoomService> {
    const res = await callCloud('roomManager', {
      action: 'createRoom',
      profile,
      config,
    });
    if (!res.roomId) throw new Error('建房未返回房间 ID');
    const svc = new CloudRoomService(res.roomId, res.openid || '');
    await svc.connect();
    return svc;
  }

  static async joinRoom(
    roomCode: string,
    profile: PlayerProfile
  ): Promise<CloudRoomService> {
    const res = await callCloud('roomManager', {
      action: 'joinRoom',
      roomCode,
      profile,
    });
    if (!res.roomId) throw new Error('加入房间失败');
    const svc = new CloudRoomService(res.roomId, res.openid || '');
    await svc.connect();
    return svc;
  }

  private async connect(): Promise<void> {
    const db = wx.cloud.database();
    const initialSnap = await db.collection('rooms').doc(this.roomId).get();
    this.room = initialSnap.data as unknown as RoomState;

    // 通过自己的手牌或云函数确认当前 openid：拉取只读 player_hands 匹配本房间本人文档
    // 注意：等待阶段尚无手牌文档，可在开局后按 openid 监听；这里先从当前房间或调用 ping 获取 openid
    const myHandsQuery = await db
      .collection('player_hands')
      .where({ roomId: this.roomId })
      .get();
    if (myHandsQuery.data && myHandsQuery.data.length > 0) {
      const doc = myHandsQuery.data[0] as Record<string, unknown>;
      this.myOpenId = String(doc.openid || doc._openid || '');
      this.myHand = (doc.cards as Card[]) || [];
    } else if (this.room && this.room.seats.length > 0) {
      // 刚建房或刚加入时，最新落座的本人可通过 hostOpenId（建房）或最后一位 HUMAN 预估，待 watch 同步精准对齐
      const humans = this.room.seats.filter((s) => s.type === 'HUMAN');
      this.myOpenId = humans[humans.length - 1]?.openid || this.room.hostOpenId;
    }

    this.roomWatcher = db
      .collection('rooms')
      .doc(this.roomId)
      .watch({
        onChange: (snapshot) => {
          if (this.disposed) return;
          if (snapshot.docs && snapshot.docs.length > 0) {
            this.room = snapshot.docs[0] as unknown as RoomState;
            this.emit();
          }
        },
        onError: (err) => {
          console.warn('[CloudRoomService] rooms watch 异常：', err);
        },
      });

    // 利用安全规则 doc._openid == auth.openid 监听自己在该房间的私有手牌文档
    this.handWatcher = db
      .collection('player_hands')
      .where({ roomId: this.roomId })
      .watch({
        onChange: (snapshot) => {
          if (this.disposed) return;
          if (snapshot.docs && snapshot.docs.length > 0) {
            const doc = snapshot.docs[0] as Record<string, unknown>;
            const oid = String(doc.openid || doc._openid || '');
            if (oid) this.myOpenId = oid;
            this.myHand = (doc.cards as Card[]) || [];
            this.emit();
          }
        },
        onError: (err) => {
          console.warn('[CloudRoomService] player_hands watch 异常：', err);
        },
      });

    this.emit();
  }

  private getMySeatIndex(): number {
    if (!this.room) return 0;
    const found = this.room.seats.find(
      (s) => s.type === 'HUMAN' && s.openid === this.myOpenId
    );
    return found ? found.seatIndex : 0;
  }

  getSnapshot(): TableViewState | null {
    if (!this.room) return null;
    return {
      mode: 'CLOUD',
      room: this.room,
      mySeatIndex: this.getMySeatIndex(),
      myOpenId: this.myOpenId,
      myHand: this.myHand,
    };
  }

  subscribe(listener: TableStateListener): () => void {
    this.listeners.add(listener);
    const snap = this.getSnapshot();
    if (snap) listener(snap);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.disposed || !this.room) return;
    const snap = this.getSnapshot();
    if (!snap) return;
    for (const listener of this.listeners) {
      listener(snap);
    }
    this.scheduleDriverTick();
  }

  private clearTimers(): void {
    if (this.stepTimer !== null) {
      clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.timeoutTimer !== null) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
  }

  /**
   * 选出当前客户端是否负责驱动 AI 步进（优先在线房主，其次在线人类座位号最小者）
   * 云函数内带有 expectedTurnSeq 幂等校验，即使多端并发也不会重复出牌
   */
  private isDesignatedDriver(): boolean {
    if (!this.room) return false;
    const onlineHumans = this.room.seats.filter((s) => s.type === 'HUMAN' && s.online);
    const hostOnline = onlineHumans.find((s) => s.openid === this.room!.hostOpenId);
    const driver = hostOnline ?? onlineHumans[0];
    return Boolean(driver && driver.openid === this.myOpenId);
  }

  private scheduleDriverTick(): void {
    this.clearTimers();
    if (this.disposed || !this.room || this.room.status !== 'PLAYING') return;

    const currentSeat = this.room.seats[this.room.currentTurnSeat];
    if (!currentSeat) return;

    const expectedTurnSeq = this.room.turnSeq;

    if (currentSeat.type === 'AI' || currentSeat.autoPlay) {
      if (!this.isDesignatedDriver()) return;
      this.stepTimer = setTimeout(() => {
        if (this.disposed || !this.room || this.room.turnSeq !== expectedTurnSeq) return;
        callCloud('gameAction', {
          action: 'STEP_AI',
          roomId: this.roomId,
          expectedTurnSeq,
        }).catch(() => {});
      }, AI_STEP_DELAY_MS);
    } else {
      // 超时托管由在线客户端兜底触发（非主驱动方多延迟 1.5s 减少无谓并发）
      const extraDelay = this.isDesignatedDriver() ? 500 : 2000;
      const delayMs = Math.max(500, this.room.turnDeadline - Date.now() + extraDelay);
      this.timeoutTimer = setTimeout(() => {
        if (this.disposed || !this.room || this.room.turnSeq !== expectedTurnSeq) return;
        callCloud('gameAction', {
          action: 'TIMEOUT_TICK',
          roomId: this.roomId,
          expectedTurnSeq,
        }).catch(() => {});
      }, delayMs);
    }
  }

  async addAi(): Promise<void> {
    await callCloud('roomManager', { action: 'addAi', roomId: this.roomId });
  }

  async removeAi(seatIndex: number): Promise<void> {
    await callCloud('roomManager', {
      action: 'removeAi',
      roomId: this.roomId,
      seatIndex,
    });
  }

  async toggleReady(ready: boolean): Promise<void> {
    await callCloud('roomManager', {
      action: 'toggleReady',
      roomId: this.roomId,
      ready,
    });
  }

  async startGame(): Promise<void> {
    await callCloud('gameAction', { action: 'START_GAME', roomId: this.roomId });
  }

  async startNextRound(): Promise<void> {
    await this.startGame();
  }

  async playCards(cardIds: string[], preferredOption?: PlayIntent): Promise<void> {
    if (!this.room) throw new Error('尚未连接房间');
    // 提交前先用本地共享引擎即时预校验，拦截明显非法出牌减少网络往返
    const chosen = this.myHand.filter((c) => cardIds.includes(c.id));
    const localMatch = matchPlayOption(
      chosen,
      this.room.lastPlay,
      this.myHand.length,
      preferredOption
    );
    if (!localMatch) {
      throw new Error('所选牌型不合法或无法压制桌面牌型');
    }
    await callCloud('gameAction', {
      action: 'PLAY_CARDS',
      roomId: this.roomId,
      cardIds,
      preferredOption,
      expectedTurnSeq: this.room.turnSeq,
    });
  }

  async pass(): Promise<void> {
    if (!this.room) throw new Error('尚未连接房间');
    await callCloud('gameAction', {
      action: 'PASS',
      roomId: this.roomId,
      expectedTurnSeq: this.room.turnSeq,
    });
  }

  async toggleAutoPlay(enabled: boolean): Promise<void> {
    await callCloud('gameAction', {
      action: 'TOGGLE_AUTO_PLAY',
      roomId: this.roomId,
      enabled,
    });
  }

  async sendEmote(emoteId: string, text: string): Promise<void> {
    await callCloud('gameAction', {
      action: 'SEND_EMOTE',
      roomId: this.roomId,
      emoteId,
      text,
    });
  }

  async leaveRoom(): Promise<void> {
    try {
      await callCloud('roomManager', { action: 'leaveRoom', roomId: this.roomId });
    } finally {
      this.dispose();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    if (this.roomWatcher) {
      try {
        this.roomWatcher.close();
      } catch {
        // 忽略
      }
      this.roomWatcher = null;
    }
    if (this.handWatcher) {
      try {
        this.handWatcher.close();
      } catch {
        // 忽略
      }
      this.handWatcher = null;
    }
    this.listeners.clear();
  }
}
