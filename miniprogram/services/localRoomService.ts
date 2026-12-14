import {
  applyAiOrTimeoutStep,
  applyPass,
  applyPlay,
  createInitialRoom,
  startRound,
  type Card,
  type PlayerProfile,
  type PlayIntent,
  type RoomConfig,
  type RoomSecrets,
  type RoomState,
  type TableViewState,
} from '../engine/index';
import { AI_NAMES } from '../utils/profile';
import {
  getNextStepDelayMs,
  type IRoomService,
  type TableStateListener,
} from './roomService';

export class LocalRoomService implements IRoomService {
  readonly mode = 'LOCAL' as const;

  private room: RoomState;
  private secrets: RoomSecrets | null = null;
  private hands: Record<number, Card[]> = {};
  private readonly myOpenId = 'local_human_0';
  private readonly mySeatIndex = 0;
  private listeners = new Set<TableStateListener>();
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(profile: PlayerProfile, config?: Partial<RoomConfig>) {
    const hostSeat = {
      seatIndex: 0,
      type: 'HUMAN' as const,
      openid: this.myOpenId,
      nickName: profile.nickName,
      avatarId: profile.avatarId,
      ready: true,
      online: true,
      autoPlay: false,
      cardCount: 0,
      playCount: 0,
      lastActionText: '',
      totalScore: 0,
    };
    this.room = createInitialRoom('local_room', '单机局', hostSeat, config);
  }

  /** 快速创建一个满员单人打 AI 对局服务 */
  static createQuickMatch(
    profile: PlayerProfile,
    config?: Partial<RoomConfig>
  ): LocalRoomService {
    const svc = new LocalRoomService(profile, config);
    const targetPlayers = svc.room.config.maxPlayers;
    while (svc.room.seats.length < targetPlayers) {
      svc.addAiSync();
    }
    return svc;
  }

  getSnapshot(): TableViewState {
    return {
      mode: 'LOCAL',
      room: this.room,
      mySeatIndex: this.mySeatIndex,
      myOpenId: this.myOpenId,
      myHand: this.hands[this.mySeatIndex] ?? [],
    };
  }

  subscribe(listener: TableStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.disposed) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
    this.scheduleTurnAutomation();
  }

  private clearTimers(): void {
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    if (this.timeoutTimer !== null) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
  }

  private scheduleTurnAutomation(): void {
    this.clearTimers();
    if (this.disposed || this.room.status !== 'PLAYING' || !this.secrets) return;

    const currentSeat = this.room.seats[this.room.currentTurnSeat];
    if (!currentSeat) return;

    if (currentSeat.type === 'AI' || currentSeat.autoPlay) {
      const expectedSeq = this.room.turnSeq;
      const stepMode: 'AI' | 'TIMEOUT' = currentSeat.type === 'AI' ? 'AI' : 'TIMEOUT';
      const delayMs = getNextStepDelayMs(this.room);
      this.aiTimer = setTimeout(() => {
        if (this.disposed || this.room.status !== 'PLAYING' || !this.secrets) return;
        if (this.room.turnSeq !== expectedSeq) return;
        const result = applyAiOrTimeoutStep(
          this.room,
          this.secrets,
          this.hands,
          stepMode,
          Date.now()
        );
        this.room = result.room;
        this.secrets = result.secrets;
        this.hands = result.hands;
        this.emit();
      }, delayMs);
    } else {
      const expectedSeq = this.room.turnSeq;
      const delayMs = Math.max(500, this.room.turnDeadline - Date.now() + 200);
      this.timeoutTimer = setTimeout(() => {
        if (this.disposed || this.room.status !== 'PLAYING' || !this.secrets) return;
        if (this.room.turnSeq !== expectedSeq) return;
        const result = applyAiOrTimeoutStep(
          this.room,
          this.secrets,
          this.hands,
          'TIMEOUT',
          Date.now()
        );
        this.room = result.room;
        this.secrets = result.secrets;
        this.hands = result.hands;
        this.emit();
      }, delayMs);
    }
  }

  private addAiSync(): void {
    if (this.room.seats.length >= this.room.config.maxPlayers) return;
    const usedNames = new Set(this.room.seats.map((s) => s.nickName));
    const usedAvatars = new Set(this.room.seats.map((s) => s.avatarId));
    const nickName =
      AI_NAMES.find((n) => !usedNames.has(n)) ?? `茶客${this.room.seats.length + 1}`;
    let avatarId = 'tea_01';
    for (let i = 1; i <= 8; i++) {
      const candidate = `tea_0${i}`;
      if (!usedAvatars.has(candidate)) {
        avatarId = candidate;
        break;
      }
    }
    const seatIndex = this.room.seats.length;
    this.room = {
      ...this.room,
      seats: [
        ...this.room.seats,
        {
          seatIndex,
          type: 'AI',
          openid: `local_ai_${seatIndex}`,
          nickName,
          avatarId,
          ready: true,
          online: true,
          autoPlay: false,
          cardCount: 0,
          playCount: 0,
          lastActionText: '',
          totalScore: 0,
        },
      ],
      version: this.room.version + 1,
      updatedAt: Date.now(),
    };
  }

  async addAi(): Promise<void> {
    this.addAiSync();
    this.emit();
  }

  async removeAi(seatIndex: number): Promise<void> {
    const target = this.room.seats[seatIndex];
    if (!target || target.type !== 'AI') return;
    const nextSeats = this.room.seats
      .filter((_, idx) => idx !== seatIndex)
      .map((s, idx) => ({ ...s, seatIndex: idx }));
    this.room = {
      ...this.room,
      seats: nextSeats,
      version: this.room.version + 1,
      updatedAt: Date.now(),
    };
    this.emit();
  }

  async toggleReady(_ready: boolean): Promise<void> {
    // 单机模式房主常驻就绪
  }

  async startGame(): Promise<void> {
    const result = startRound(this.room, Math.random, Date.now());
    this.room = result.room;
    this.secrets = result.secrets;
    this.hands = result.hands;
    this.emit();
  }

  async startNextRound(): Promise<void> {
    await this.startGame();
  }

  async playCards(cardIds: string[], preferredOption?: PlayIntent): Promise<void> {
    if (!this.secrets) throw new Error('牌局尚未开始');
    const result = applyPlay(
      this.room,
      this.secrets,
      this.hands,
      this.mySeatIndex,
      cardIds,
      preferredOption,
      Date.now()
    );
    this.room = result.room;
    this.secrets = result.secrets;
    this.hands = result.hands;
    this.emit();
  }

  async pass(): Promise<void> {
    if (!this.secrets) throw new Error('牌局尚未开始');
    const result = applyPass(
      this.room,
      this.secrets,
      this.hands,
      this.mySeatIndex,
      Date.now()
    );
    this.room = result.room;
    this.secrets = result.secrets;
    this.hands = result.hands;
    this.emit();
  }

  async toggleAutoPlay(enabled: boolean): Promise<void> {
    const now = Date.now();
    const shouldRefreshDeadline =
      !enabled &&
      this.room.status === 'PLAYING' &&
      this.room.currentTurnSeat === this.mySeatIndex;
    this.room = {
      ...this.room,
      seats: this.room.seats.map((s) =>
        s.seatIndex === this.mySeatIndex ? { ...s, autoPlay: enabled } : s
      ),
      turnDeadline: shouldRefreshDeadline
        ? now + this.room.config.turnTimeoutSec * 1000
        : this.room.turnDeadline,
      version: this.room.version + 1,
      updatedAt: now,
    };
    this.emit();
  }

  async sendEmote(emoteId: string, text: string): Promise<void> {
    const prevSeq = this.room.lastEmote ? this.room.lastEmote.seq : 0;
    this.room = {
      ...this.room,
      lastEmote: {
        seatIndex: this.mySeatIndex,
        emoteId,
        text,
        seq: prevSeq + 1,
        timestamp: Date.now(),
      },
      version: this.room.version + 1,
      updatedAt: Date.now(),
    };
    this.emit();
  }

  async leaveRoom(): Promise<void> {
    this.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
  }
}
