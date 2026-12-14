import type { TableViewState } from '../../engine/index';
import { getActiveRoomService, setActiveRoomService } from '../../services/roomService';
import { getAvatarMeta } from '../../utils/profile';

interface DisplaySeat {
  seatIndex: number;
  occupied: boolean;
  nickName: string;
  type: 'HUMAN' | 'AI' | 'EMPTY';
  glyph: string;
  bgColor: string;
  accentColor: string;
  isHost: boolean;
  ready: boolean;
}

Page({
  data: {
    roomCode: '',
    maxPlayers: 4,
    deckCount: 1,
    drawModeLabel: '赢家摸1张',
    safeZoneLabel: '1张安全区',
    capLabel: '40分封顶',
    seats: [] as DisplaySeat[],
    occupiedCount: 0,
    isHost: false,
    myReady: false,
    canStart: false,
    busy: false,
  },

  _unsub: null as (() => void) | null,
  _navigatedToTable: false,
  _exited: false,

  onLoad() {
    const svc = getActiveRoomService();
    if (!svc) {
      wx.showToast({ title: '房间连接已失效', icon: 'none' });
      wx.reLaunch({ url: '/pages/home/index' });
      return;
    }
    this._unsub = svc.subscribe((state) => this.applyState(state));
  },

  onShow() {
    const svc = getActiveRoomService();
    if (svc && svc.refresh) {
      svc.refresh().catch(() => {});
    }
  },

  onUnload() {
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
    if (!this._navigatedToTable && !this._exited) {
      const svc = getActiveRoomService();
      if (svc) {
        svc.leaveRoom().catch(() => {});
        setActiveRoomService(null);
      }
    }
  },

  applyState(state: TableViewState) {
    const { room, myOpenId } = state;
    if (room.status === 'CLOSED') {
      wx.showToast({ title: '房间已解散', icon: 'none' });
      setActiveRoomService(null);
      wx.reLaunch({ url: '/pages/home/index' });
      return;
    }

    if (room.status === 'PLAYING' && !this._navigatedToTable) {
      this._navigatedToTable = true;
      wx.redirectTo({ url: '/pages/table/index' });
      return;
    }

    const displaySeats: DisplaySeat[] = [];
    for (let i = 0; i < room.config.maxPlayers; i++) {
      const s = room.seats[i];
      if (s) {
        const meta = getAvatarMeta(s.avatarId);
        displaySeats.push({
          seatIndex: i,
          occupied: true,
          nickName: s.nickName,
          type: s.type,
          glyph: meta.glyph,
          bgColor: meta.bgColor,
          accentColor: meta.accentColor,
          isHost: s.openid === room.hostOpenId,
          ready: s.ready,
        });
      } else {
        displaySeats.push({
          seatIndex: i,
          occupied: false,
          nickName: '虚位以待',
          type: 'EMPTY',
          glyph: '+',
          bgColor: 'rgba(255,255,255,0.06)',
          accentColor: 'rgba(210,172,103,0.5)',
          isHost: false,
          ready: false,
        });
      }
    }

    const isHost = room.hostOpenId === myOpenId;
    const mySeat = room.seats.find((s) => s.openid === myOpenId);
    const allOthersReady = room.seats.every(
      (s) => s.type === 'AI' || s.openid === room.hostOpenId || s.ready
    );

    this.setData({
      roomCode: room.roomCode,
      maxPlayers: room.config.maxPlayers,
      deckCount: room.config.deckCount,
      drawModeLabel: room.config.drawMode === 'ALL_PLAYERS' ? '全员摸1张' : '赢家摸1张',
      safeZoneLabel: room.config.oneCardSafe !== false ? '1张安全区' : '无安全区',
      capLabel: room.config.maxScoreCap === 0 ? '不封顶' : `${room.config.maxScoreCap ?? 40}分封顶`,
      seats: displaySeats,
      occupiedCount: room.seats.length,
      isHost,
      myReady: Boolean(mySeat?.ready),
      canStart: isHost && room.seats.length >= 2 && allOthersReady,
    });
  },

  onCopyRoomCode() {
    wx.setClipboardData({
      data: this.data.roomCode,
      success: () => wx.showToast({ title: '房号已复制', icon: 'none' }),
    });
  },

  async onAddAi() {
    const svc = getActiveRoomService();
    if (!svc || this.data.busy) return;
    this.setData({ busy: true });
    try {
      await svc.addAi();
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '添加失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async onRemoveAi(e: WechatMiniprogram.BaseEvent) {
    const svc = getActiveRoomService();
    if (!svc || this.data.busy) return;
    const seatIndex = Number(e.currentTarget.dataset.seat);
    this.setData({ busy: true });
    try {
      await svc.removeAi(seatIndex);
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '移除失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async onToggleReady() {
    const svc = getActiveRoomService();
    if (!svc || this.data.busy) return;
    this.setData({ busy: true });
    try {
      await svc.toggleReady(!this.data.myReady);
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '操作失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async onStartGame() {
    const svc = getActiveRoomService();
    if (!svc || this.data.busy) return;
    this.setData({ busy: true });
    try {
      await svc.startGame();
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '开局失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async onLeaveRoom() {
    this._exited = true;
    const svc = getActiveRoomService();
    if (svc) {
      await svc.leaveRoom();
      setActiveRoomService(null);
    }
    wx.reLaunch({ url: '/pages/home/index' });
  },

  onShareAppMessage() {
    return {
      title: `瞪眼茶馆 · 房号 ${this.data.roomCode}，速来搓一局干瞪眼！`,
      path: `/pages/home/index?roomCode=${this.data.roomCode}`,
    };
  },
});
