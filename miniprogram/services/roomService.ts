import type { PlayIntent, RoomState, TableViewState } from '../engine/index';

export type TableStateListener = (state: TableViewState) => void;

/**
 * 计算下一次 AI / 托管步进前的展示停留时长（毫秒），
 * 让牌面展示与语音报牌充分呈现，方便同桌玩家看清并思考出牌。
 */
export function getNextStepDelayMs(room: RoomState): number {
  if (!room.lastPlay) {
    return room.turnSeq <= 1 ? 1200 : 1500;
  }
  if (room.passCount > 0) {
    return 1150;
  }
  const type = room.lastPlay.option.type;
  if (type === 'BOMB' || type === 'JOKER_BOMB') {
    return 2300;
  }
  return 1800;
}

export interface IRoomService {
  readonly mode: 'LOCAL' | 'CLOUD';
  getSnapshot(): TableViewState | null;
  subscribe(listener: TableStateListener): () => void;
  startGame(): Promise<void>;
  playCards(cardIds: string[], preferredOption?: PlayIntent): Promise<void>;
  pass(): Promise<void>;
  toggleAutoPlay(enabled: boolean): Promise<void>;
  sendEmote(emoteId: string, text: string): Promise<void>;
  addAi(): Promise<void>;
  removeAi(seatIndex: number): Promise<void>;
  toggleReady(ready: boolean): Promise<void>;
  startNextRound(): Promise<void>;
  refresh?(): Promise<void>;
  leaveRoom(): Promise<void>;
  dispose(): void;
}

let activeService: IRoomService | null = null;

export function setActiveRoomService(service: IRoomService | null): void {
  if (activeService && activeService !== service) {
    activeService.dispose();
  }
  activeService = service;
}

export function getActiveRoomService(): IRoomService | null {
  return activeService;
}
