import type { PlayIntent, TableViewState } from '../engine/index';

export type TableStateListener = (state: TableViewState) => void;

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
