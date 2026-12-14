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
import {
  getNextStepDelayMs,
  type IRoomService,
  type TableStateListener,
} from './roomService';

const FALLBACK_DRIVER_EXTRA_MS = 2800;
const RETRY_TICK_MS = 1500;
const RECONNECT_DELAY_MS = 2000;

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
  private serverOffsetMs = 0;
  private listeners = new Set<TableStateListener>();
  private roomWatcher: RealtimeWatcher | null = null;
  private handWatcher: RealtimeWatcher | null = null;
  private stepTimer: ReturnType<typeof setTimeout> | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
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

  private getHandQueryFilter(): Record<string, string> {
    // 严格携带 _openid 条件满足 CloudBase 自定义安全规则 doc._openid == auth.openid
    return {
      roomId: this.roomId,
      _openid: this.myOpenId || '{openid}',
    };
  }

  private updateClockOffset(room: RoomState | null): void {
    if (room && typeof room.updatedAt === 'number' && room.updatedAt > 0) {
      this.serverOffsetMs = room.updatedAt - Date.now();
    }
  }

  private async fetchSnapshots(): Promise<void> {
    const db = wx.cloud.database();
    const initialSnap = await db.collection('rooms').doc(this.roomId).get();
    this.room = initialSnap.data as unknown as RoomState;
    this.updateClockOffset(this.room);

    try {
      const myHandsQuery = await db
        .collection('player_hands')
        .where(this.getHandQueryFilter())
        .get();
      if (myHandsQuery.data && myHandsQuery.data.length > 0) {
        const doc = myHandsQuery.data[0] as Record<string, unknown>;
        const oid = String(doc.openid || doc._openid || '');
        if (oid && !this.myOpenId) this.myOpenId = oid;
        this.myHand = (doc.cards as Card[]) || [];
      }
    } catch (err) {
      // WAITING 阶段尚无手牌文档或权限异常时记录告警不崩溃
      console.warn('[CloudRoomService] 初始拉取手牌失败：', err);
    }

    // 仅在 res.openid 与手牌均为空时才做兜底推断，绝不覆写已知 myOpenId
    if (!this.myOpenId && this.room && this.room.seats.length > 0) {
      const humans = this.room.seats.filter((s) => s.type === 'HUMAN');
      this.myOpenId = humans[humans.length - 1]?.openid || this.room.hostOpenId;
    }
  }

  private closeWatchers(): void {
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
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed) return;
      this.refresh().catch(() => {
        this.scheduleReconnect();
      });
    }, RECONNECT_DELAY_MS);
  }

  private startWatchers(): void {
    this.closeWatchers();
    const db = wx.cloud.database();

    this.roomWatcher = db
      .collection('rooms')
      .doc(this.roomId)
      .watch({
        onChange: (snapshot) => {
          if (this.disposed) return;
          if (snapshot.docs && snapshot.docs.length > 0) {
            this.room = snapshot.docs[0] as unknown as RoomState;
            this.updateClockOffset(this.room);
            this.emit();
          }
        },
        onError: (err) => {
          console.warn('[CloudRoomService] rooms watch 断线，准备自动重连：', err);
          this.scheduleReconnect();
        },
      });

    this.handWatcher = db
      .collection('player_hands')
      .where(this.getHandQueryFilter())
      .watch({
        onChange: (snapshot) => {
          if (this.disposed) return;
          if (snapshot.docs && snapshot.docs.length > 0) {
            const doc = snapshot.docs[0] as Record<string, unknown>;
            const oid = String(doc.openid || doc._openid || '');
            if (oid && !this.myOpenId) this.myOpenId = oid;
            this.myHand = (doc.cards as Card[]) || [];
            this.emit();
          }
        },
        onError: (err) => {
          console.warn('[CloudRoomService] player_hands watch 断线，准备自动重连：', err);
          this.scheduleReconnect();
        },
      });
  }

  private async connect(): Promise<void> {
    await this.fetchSnapshots();
    this.startWatchers();
    this.emit();
  }

  /** 前台恢复或断线重连时重新同步快照并重建监听 */
  async refresh(): Promise<void> {
    if (this.disposed) return;
    await this.fetchSnapshots();
    this.startWatchers();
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

  private isDesignatedDriver(): boolean {
    if (!this.room) return false;
    const onlineHumans = this.room.seats.filter((s) => s.type === 'HUMAN' && s.online);
    const hostOnline = onlineHumans.find((s) => s.openid === this.room!.hostOpenId);
    const driver = hostOnline ?? onlineHumans[0];
    return Boolean(driver && driver.openid === this.myOpenId);
  }

  private scheduleAiTick(expectedTurnSeq: number, delayMs: number): void {
    if (this.stepTimer !== null) clearTimeout(this.stepTimer);
    this.stepTimer = setTimeout(() => {
      this.stepTimer = null;
      if (this.disposed || !this.room || this.room.turnSeq !== expectedTurnSeq) return;
      callCloud('gameAction', {
        action: 'STEP_AI',
        roomId: this.roomId,
        expectedTurnSeq,
      })
        .then((res) => {
          // 若服务端返 noop 但本地尚未收到新 turnSeq，延迟重试防锁死
          if (res.noop && !this.disposed && this.room && this.room.turnSeq === expectedTurnSeq) {
            this.scheduleAiTick(expectedTurnSeq, RETRY_TICK_MS);
          }
        })
        .catch(() => {
          if (!this.disposed && this.room && this.room.turnSeq === expectedTurnSeq) {
            this.scheduleAiTick(expectedTurnSeq, RETRY_TICK_MS);
          }
        });
    }, delayMs);
  }

  private scheduleTimeoutTick(expectedTurnSeq: number, delayMs: number): void {
    if (this.timeoutTimer !== null) clearTimeout(this.timeoutTimer);
    this.timeoutTimer = setTimeout(() => {
      this.timeoutTimer = null;
      if (this.disposed || !this.room || this.room.turnSeq !== expectedTurnSeq) return;
      callCloud('gameAction', {
        action: 'TIMEOUT_TICK',
        roomId: this.roomId,
        expectedTurnSeq,
      })
        .then((res) => {
          // 若客户端时钟略快于服务端导致早期 noop，延迟重试直到服务端过 deadline
          if (res.noop && !this.disposed && this.room && this.room.turnSeq === expectedTurnSeq) {
            this.scheduleTimeoutTick(expectedTurnSeq, RETRY_TICK_MS);
          }
        })
        .catch(() => {
          if (!this.disposed && this.room && this.room.turnSeq === expectedTurnSeq) {
            this.scheduleTimeoutTick(expectedTurnSeq, RETRY_TICK_MS);
          }
        });
    }, delayMs);
  }

  private scheduleDriverTick(): void {
    this.clearTimers();
    if (this.disposed || !this.room || this.room.status !== 'PLAYING') return;

    const currentSeat = this.room.seats[this.room.currentTurnSeat];
    if (!currentSeat) return;

    const expectedTurnSeq = this.room.turnSeq;
    const isPrimary = this.isDesignatedDriver();

    if (currentSeat.type === 'AI' || currentSeat.autoPlay) {
      // 根据当前桌面牌型动态停留展示（1.15s–2.3s），非主驱动在线客户端再多留 2.8s 兜底
      const baseDelay = getNextStepDelayMs(this.room);
      const delayMs = isPrimary ? baseDelay : baseDelay + FALLBACK_DRIVER_EXTRA_MS;
      this.scheduleAiTick(expectedTurnSeq, delayMs);
    } else {
      const estimatedServerNow = Date.now() + this.serverOffsetMs;
      const extraDelay = isPrimary ? 600 : 2200;
      const delayMs = Math.max(500, this.room.turnDeadline - estimatedServerNow + extraDelay);
      this.scheduleTimeoutTick(expectedTurnSeq, delayMs);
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
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeWatchers();
    this.listeners.clear();
  }
}
