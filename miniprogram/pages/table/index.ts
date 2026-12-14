import { EMOTE_PRESETS } from '../../config/env';
import {
  getHints,
  rankLabel,
  resolveValidPlays,
  sortHand,
  type Card,
  type HintCandidate,
  type PlayOption,
  type RoomState,
  type RoundSummaryItem,
  type SeatInfo,
  type TableViewState,
} from '../../engine/index';
import { getActiveRoomService, setActiveRoomService } from '../../services/roomService';
import { audioManager } from '../../utils/audio';
import { getAvatarMeta, type TeaAvatarMeta } from '../../utils/profile';
import { computeOpponentSeats, type PositionedSeat } from '../../utils/seatLayout';

interface SeatCardView extends PositionedSeat {
  seatIndex: number;
  isTurn: boolean;
  isDealer: boolean;
  isPassed: boolean;
  actionSubText: string;
  emoteText: string;
}

interface TableCardView {
  id: string;
  card: Card;
  asRankLabel: string;
}

Page({
  data: {
    topSafePx: 88,
    mode: 'LOCAL' as 'LOCAL' | 'CLOUD',
    roomCode: '',
    roundNumber: 1,
    multiplier: 1,
    bombCount: 0,
    jokerBombCount: 0,
    deckCount: 0,
    muted: false,
    sortOrder: 'desc' as 'desc' | 'asc',

    // 对手三区布局
    leftSeats: [] as SeatCardView[],
    topSeats: [] as SeatCardView[],
    rightSeats: [] as SeatCardView[],
    density: 'normal' as 'normal' | 'compact',

    // 中央出牌台
    lastPlayCards: [] as TableCardView[],
    playedOverlapRpx: -28,
    lastPlayOwner: '',
    lastPlayLabel: '',
    leadBannerText: '',
    isRoundLead: true,

    // 本人状态与手牌
    mySeatIndex: 0,
    mySeat: null as (SeatInfo & { avatar: TeaAvatarMeta }) | null,
    myEmoteText: '',
    myPassed: false,
    isHost: true,
    isMyTurn: false,
    isRoundOver: false,
    winnerName: '',
    myAutoPlay: false,
    countdownSec: 25,
    myHand: [] as Card[],
    selectedIds: [] as string[],

    // 赖子多义性预览胶囊
    validOptions: [] as PlayOption[],
    activeOptionIndex: 0,
    activeOptionLabel: '',
    canSwitchOption: false,
    canPlaySelected: false,
    canPass: false,

    // 弹层状态
    showEmotePanel: false,
    showScoreDrawer: false,
    showRulesModal: false,
    emotePresets: EMOTE_PRESETS,
    scoreboard: [] as Array<SeatInfo & { avatar: TeaAvatarMeta }>,
    showSettlement: false,
    roundSummary: [] as RoundSummaryItem[],
  },

  _unsub: null as (() => void) | null,
  _countdownTimer: null as ReturnType<typeof setInterval> | null,
  _emoteClearTimer: null as ReturnType<typeof setTimeout> | null,
  _settlementTimer: null as ReturnType<typeof setTimeout> | null,
  _winVoiceTimer: null as ReturnType<typeof setTimeout> | null,
  _passClearTimer: null as ReturnType<typeof setTimeout> | null,
  _drawSfxTimer: null as ReturnType<typeof setTimeout> | null,
  _latestState: null as TableViewState | null,
  _prevTurnSeq: -1,
  _prevTurnSeat: -1,
  _prevHadLastPlay: false,
  _prevEmoteSeq: 0,
  _prevStatus: '' as string,
  _transientPassSeat: -1,
  _activeEmoteSeat: -1,
  _activeEmoteText: '',
  _cachedHints: [] as HintCandidate[],
  _hintCursor: 0,
  _submitting: false,
  _exited: false,

  onLoad() {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const statusBar = info.statusBarHeight || 24;
      const menuRect = wx.getMenuButtonBoundingClientRect
        ? wx.getMenuButtonBoundingClientRect()
        : null;
      // 避开微信原生右上角胶囊，确保顶部全宽状态条与按钮绝不被遮挡
      const topSafePx = menuRect && menuRect.bottom > 0 ? menuRect.bottom + 6 : statusBar + 48;
      this.setData({ topSafePx });
    } catch {
      // 忽略
    }
    this.setData({ muted: audioManager.isMuted() });

    const svc = getActiveRoomService();
    if (!svc) {
      wx.showToast({ title: '牌桌已结束', icon: 'none' });
      wx.reLaunch({ url: '/pages/home/index' });
      return;
    }

    this._unsub = svc.subscribe((state) => this.handleStateUpdate(state));
    this.startCountdownLoop();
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
    if (this._countdownTimer) {
      clearInterval(this._countdownTimer);
      this._countdownTimer = null;
    }
    if (this._emoteClearTimer) {
      clearTimeout(this._emoteClearTimer);
      this._emoteClearTimer = null;
    }
    if (this._settlementTimer) {
      clearTimeout(this._settlementTimer);
      this._settlementTimer = null;
    }
    if (this._winVoiceTimer) {
      clearTimeout(this._winVoiceTimer);
      this._winVoiceTimer = null;
    }
    if (this._passClearTimer) {
      clearTimeout(this._passClearTimer);
      this._passClearTimer = null;
    }
    if (this._drawSfxTimer) {
      clearTimeout(this._drawSfxTimer);
      this._drawSfxTimer = null;
    }
    // 防止安卓返回键/iOS侧滑返回时泄露定时器与云监听
    if (!this._exited) {
      const svc = getActiveRoomService();
      if (svc) {
        svc.leaveRoom().catch(() => {});
        setActiveRoomService(null);
      }
    }
  },

  startCountdownLoop() {
    if (this._countdownTimer) clearInterval(this._countdownTimer);
    this._countdownTimer = setInterval(() => {
      const state = this._latestState;
      if (!state || state.room.status !== 'PLAYING' || !state.room.turnDeadline) {
        return;
      }
      const left = Math.max(0, Math.ceil((state.room.turnDeadline - Date.now()) / 1000));
      if (left !== this.data.countdownSec) {
        this.setData({ countdownSec: left });
        if (left > 0 && left <= 5 && state.room.currentTurnSeat === state.mySeatIndex) {
          audioManager.play('tick');
        }
      }
    }, 300);
  },

  handleStateUpdate(state: TableViewState) {
    this._latestState = state;
    const { room, mySeatIndex, myOpenId } = state;

    if (room.status === 'CLOSED') {
      wx.showToast({ title: '房间已解散', icon: 'none' });
      setActiveRoomService(null);
      wx.reLaunch({ url: '/pages/home/index' });
      return;
    }

    // 处理快捷短语气泡（2.5 秒后自动消退）
    if (room.lastEmote && room.lastEmote.seq !== this._prevEmoteSeq) {
      this._prevEmoteSeq = room.lastEmote.seq;
      this._activeEmoteSeat = room.lastEmote.seatIndex;
      this._activeEmoteText = room.lastEmote.text;
      if (this._emoteClearTimer) clearTimeout(this._emoteClearTimer);
      this._emoteClearTimer = setTimeout(() => {
        this._activeEmoteSeat = -1;
        this._activeEmoteText = '';
        if (this._latestState) {
          this.renderSeatZones(this._latestState.room, this._latestState.mySeatIndex);
        }
      }, 2500);
    }

    const prevStatus = this._prevStatus;
    const prevTurnSeq = this._prevTurnSeq;
    const prevTurnSeat = this._prevTurnSeat;
    const prevHadLastPlay = this._prevHadLastPlay;

    // 若全员最后一家过牌导致瞬间清桌，短暂保留该座位的「不要」浮标 1.1 秒避免一闪而过
    const clearedByFinalPass =
      prevTurnSeq !== -1 &&
      prevTurnSeq !== room.turnSeq &&
      prevHadLastPlay &&
      !room.lastPlay &&
      room.status === 'PLAYING' &&
      prevTurnSeat >= 0;

    if (clearedByFinalPass) {
      this._transientPassSeat = prevTurnSeat;
      if (this._passClearTimer) clearTimeout(this._passClearTimer);
      this._passClearTimer = setTimeout(() => {
        this._transientPassSeat = -1;
        this._passClearTimer = null;
        if (this._latestState) {
          this.renderSeatZones(this._latestState.room, this._latestState.mySeatIndex);
        }
      }, 1100);
    } else if (prevTurnSeq !== room.turnSeq && room.lastPlay && room.passCount === 0) {
      // 有新出牌压制时立即清掉旧的瞬时过牌标
      this._transientPassSeat = -1;
      if (this._passClearTimer) {
        clearTimeout(this._passClearTimer);
        this._passClearTimer = null;
      }
    }

    // 根据回合序号变更播放音效与 Canvas 2D 特效
    this.triggerFeedbackEffects(room, mySeatIndex, clearedByFinalPass);

    // 同步排序后的手牌，过滤已不在手牌里的选中 ID
    const orderedHand = sortHand(state.myHand, this.data.sortOrder);
    const handIdSet = new Set(orderedHand.map((c) => c.id));
    const retainedSelected =
      prevTurnSeq !== room.turnSeq && room.currentTurnSeat !== mySeatIndex
        ? []
        : this.data.selectedIds.filter((id) => handIdSet.has(id));

    if (prevTurnSeq !== room.turnSeq) {
      this._cachedHints = [];
      this._hintCursor = 0;
    }

    // 组装中央出牌台（带赖子变身角标）
    const lastPlayCards: TableCardView[] = [];
    let lastPlayOwner = '';
    let lastPlayLabel = '';
    if (room.lastPlay) {
      const bindingMap = new Map<string, string>();
      for (const b of room.lastPlay.option.wildcardBindings) {
        bindingMap.set(b.cardId, rankLabel(b.asRank));
      }
      for (const card of room.lastPlay.cards) {
        lastPlayCards.push({
          id: card.id,
          card,
          asRankLabel: bindingMap.get(card.id) || '',
        });
      }
      const ownerSeat = room.seats[room.lastPlay.seatIndex];
      lastPlayOwner = ownerSeat ? ownerSeat.nickName : '';
      lastPlayLabel = room.lastPlay.option.label;
    }
    // 依据牌张数动态收紧中央出牌重叠间距，避免 6–12 张长顺子/连对遮挡左右对手席
    const playedOverlapRpx =
      lastPlayCards.length <= 4 ? -26 : lastPlayCards.length <= 6 ? -44 : -54;

    const mySeatRaw = room.seats[mySeatIndex];
    const mySeat = mySeatRaw
      ? { ...mySeatRaw, avatar: getAvatarMeta(mySeatRaw.avatarId) }
      : null;

    const isMyTurn = room.status === 'PLAYING' && room.currentTurnSeat === mySeatIndex;
    const isHost = room.hostOpenId === myOpenId;
    const countdownSec =
      room.status === 'PLAYING' && room.turnDeadline
        ? Math.max(0, Math.ceil((room.turnDeadline - Date.now()) / 1000))
        : 0;

    const scoreboard = room.seats
      .slice()
      .sort((a, b) => b.totalScore - a.totalScore)
      .map((s) => ({ ...s, avatar: getAvatarMeta(s.avatarId) }));

    // 结算弹窗在赢家打出最后一手后稍作停留（850ms），让同桌看清最后甩出的牌
    let showSettlementNow = this.data.showSettlement;
    if (room.status === 'ROUND_OVER') {
      if (prevStatus !== 'ROUND_OVER') {
        showSettlementNow = false;
        if (this._settlementTimer) clearTimeout(this._settlementTimer);
        this._settlementTimer = setTimeout(() => {
          this._settlementTimer = null;
          if (this._latestState?.room.status === 'ROUND_OVER') {
            this.setData({ showSettlement: true });
          }
        }, 850);
      }
    } else {
      showSettlementNow = false;
      if (this._settlementTimer) {
        clearTimeout(this._settlementTimer);
        this._settlementTimer = null;
      }
    }

    const winnerSeatObj =
      room.winnerSeat !== null ? room.seats[room.winnerSeat] : null;
    const isRoundOver = room.status === 'ROUND_OVER';
    const winnerName = winnerSeatObj ? winnerSeatObj.nickName : '';

    this._prevTurnSeq = room.turnSeq;
    this._prevTurnSeat = room.currentTurnSeat;
    this._prevHadLastPlay = Boolean(room.lastPlay);
    this._prevStatus = room.status;

    const turnSeat = room.seats[room.currentTurnSeat];
    const leadBannerText = !room.lastPlay && turnSeat
      ? room.currentTurnSeat === mySeatIndex
        ? '轮到你先手出牌'
        : `${turnSeat.nickName} 获得先手 · 正在思考...`
      : '';

    this.setData({
      mode: state.mode,
      roomCode: room.roomCode,
      roundNumber: room.roundNumber,
      multiplier: room.multiplier,
      bombCount: room.bombCount,
      jokerBombCount: room.jokerBombCount,
      deckCount: room.deckCount,
      lastPlayCards,
      playedOverlapRpx,
      lastPlayOwner,
      lastPlayLabel,
      leadBannerText,
      isRoundLead: !room.lastPlay,
      mySeatIndex,
      mySeat,
      isHost,
      isMyTurn,
      isRoundOver,
      winnerName,
      myAutoPlay: Boolean(mySeatRaw?.autoPlay),
      countdownSec,
      myHand: orderedHand,
      selectedIds: retainedSelected,
      canPass: isMyTurn && Boolean(room.lastPlay),
      scoreboard,
      showSettlement: showSettlementNow,
      roundSummary: room.roundSummary,
    });

    this.renderSeatZones(room, mySeatIndex);
    this.recomputePlayPreview(orderedHand, retainedSelected, room);
  },

  renderSeatZones(room: RoomState, mySeatIndex: number) {
    const opponents = computeOpponentSeats(room.seats, mySeatIndex);
    const leftSeats: SeatCardView[] = [];
    const topSeats: SeatCardView[] = [];
    const rightSeats: SeatCardView[] = [];

    for (const p of opponents) {
      const isPassed =
        p.seat.lastActionText === '过' || this._transientPassSeat === p.seat.seatIndex;
      const view: SeatCardView = {
        ...p,
        seatIndex: p.seat.seatIndex,
        isTurn: room.status === 'PLAYING' && room.currentTurnSeat === p.seat.seatIndex,
        isDealer: room.dealerSeat === p.seat.seatIndex,
        isPassed,
        actionSubText: p.seat.lastActionText === '过' ? '' : p.seat.lastActionText,
        emoteText: this._activeEmoteSeat === p.seat.seatIndex ? this._activeEmoteText : '',
      };
      if (p.zone === 'left') leftSeats.push(view);
      else if (p.zone === 'top') topSeats.push(view);
      else rightSeats.push(view);
    }

    // 按 slotIndex 排序确保从上到下/从左到右视觉整洁
    leftSeats.sort((a, b) => a.slotIndex - b.slotIndex);
    topSeats.sort((a, b) => a.slotIndex - b.slotIndex);
    rightSeats.sort((a, b) => a.slotIndex - b.slotIndex);

    const mySeat = room.seats[mySeatIndex];
    const myPassed =
      room.status === 'PLAYING' &&
      (mySeat?.lastActionText === '过' || this._transientPassSeat === mySeatIndex);

    this.setData({
      leftSeats,
      topSeats,
      rightSeats,
      density: room.seats.length <= 4 ? 'normal' : 'compact',
      myEmoteText: this._activeEmoteSeat === mySeatIndex ? this._activeEmoteText : '',
      myPassed,
    });
  },

  triggerFeedbackEffects(room: RoomState, mySeatIndex: number, clearedByFinalPass: boolean) {
    if (this._prevTurnSeq === -1) return;

    const fxComp = this.selectComponent('#fxCanvas') as
      | { playEffect?: (t: 'BOMB' | 'JOKER_BOMB' | 'WIN', label?: string) => void }
      | null;

    const justFinished = room.status === 'ROUND_OVER' && this._prevStatus !== 'ROUND_OVER';
    const turnChanged = room.turnSeq !== this._prevTurnSeq;

    if (!turnChanged && !justFinished) return;

    // 1. 先处理当步牌面语音叫牌与音效（包含最后一手清手牌或炸弹绝杀）
    if (!room.lastPlay) {
      if (clearedByFinalPass) {
        audioManager.playPassVoice();
        if (this._drawSfxTimer) clearTimeout(this._drawSfxTimer);
        this._drawSfxTimer = setTimeout(() => {
          this._drawSfxTimer = null;
          audioManager.play('draw');
        }, 380);
      } else {
        audioManager.play('draw');
      }
    } else if (room.passCount > 0) {
      audioManager.playPassVoice();
    } else {
      const opt = room.lastPlay.option;
      audioManager.announcePlay(opt);
      if (opt.type === 'JOKER_BOMB') {
        audioManager.vibrate('heavy');
        fxComp?.playEffect?.('JOKER_BOMB', opt.label);
      } else if (opt.type === 'BOMB') {
        audioManager.vibrate('heavy');
        fxComp?.playEffect?.('BOMB', opt.label);
      } else {
        audioManager.vibrate('light');
      }
    }

    // 2. 若本步直接分出胜负，稍作错峰播放胜利古筝与特效，不打断最后一手报牌
    if (justFinished) {
      if (this._winVoiceTimer) clearTimeout(this._winVoiceTimer);
      this._winVoiceTimer = setTimeout(() => {
        this._winVoiceTimer = null;
        if (room.winnerSeat === mySeatIndex) {
          audioManager.play('win');
          audioManager.playVoice('v_win', 120);
          audioManager.vibrate('heavy');
          fxComp?.playEffect?.('WIN', '茶局大胜');
        }
      }, 650);
    }
  },

  recomputePlayPreview(hand: Card[], selectedIds: string[], room: RoomState) {
    if (selectedIds.length === 0) {
      this.setData({
        validOptions: [],
        activeOptionIndex: 0,
        activeOptionLabel: '',
        canSwitchOption: false,
        canPlaySelected: false,
      });
      return;
    }
    const idSet = new Set(selectedIds);
    const chosen = hand.filter((c) => idSet.has(c.id));
    const options = resolveValidPlays(chosen, room.lastPlay, hand.length);
    const isMyTurn = room.status === 'PLAYING' && room.currentTurnSeat === this.data.mySeatIndex;
    // 若玩家刚刚手动切换过赖子牌型意图，且在最新合法选项中仍然有效，则保留该选择不被表情等更新重置
    const prevActive = this.data.validOptions[this.data.activeOptionIndex];
    let preservedIdx = 0;
    if (prevActive && options.length > 0) {
      const found = options.findIndex(
        (o) => o.type === prevActive.type && o.primaryRank === prevActive.primaryRank
      );
      if (found >= 0) preservedIdx = found;
    }
    this.setData({
      validOptions: options,
      activeOptionIndex: preservedIdx,
      activeOptionLabel: options.length > 0 ? options[preservedIdx].label : '',
      canSwitchOption: options.length >= 2,
      canPlaySelected: isMyTurn && options.length > 0,
    });
  },

  onHandSelectionChange(e: WechatMiniprogram.CustomEvent<{ selectedIds: string[] }>) {
    const selectedIds = e.detail.selectedIds || [];
    this.setData({ selectedIds });
    if (this._latestState) {
      this.recomputePlayPreview(this.data.myHand, selectedIds, this._latestState.room);
    }
  },

  /** 轻点牌型预览胶囊：在赖子多义性合法解释间一键循环切换（不弹窗） */
  onCyclePlayOption() {
    const opts = this.data.validOptions;
    if (opts.length < 2) return;
    const nextIndex = (this.data.activeOptionIndex + 1) % opts.length;
    audioManager.vibrate('light');
    this.setData({
      activeOptionIndex: nextIndex,
      activeOptionLabel: opts[nextIndex].label,
    });
  },

  /** 循环智能提示 */
  onHint() {
    if (!this._latestState || !this.data.isMyTurn) return;
    if (this._cachedHints.length === 0) {
      this._cachedHints = getHints(this.data.myHand, this._latestState.room.lastPlay);
      this._hintCursor = 0;
    }
    if (this._cachedHints.length === 0) {
      wx.showToast({ title: '无牌可压，请过牌', icon: 'none' });
      audioManager.vibrate('light');
      return;
    }

    const cand = this._cachedHints[this._hintCursor % this._cachedHints.length];
    this._hintCursor++;
    audioManager.vibrate('light');

    const selectedIds = cand.cardIds;
    const chosen = this.data.myHand.filter((c) => selectedIds.includes(c.id));
    const opts = resolveValidPlays(chosen, this._latestState.room.lastPlay, this.data.myHand.length);
    const matchedIdx = Math.max(
      0,
      opts.findIndex(
        (o) => o.type === cand.option.type && o.primaryRank === cand.option.primaryRank
      )
    );

    this.setData({
      selectedIds,
      validOptions: opts,
      activeOptionIndex: matchedIdx,
      activeOptionLabel: opts[matchedIdx]?.label || cand.option.label,
      canSwitchOption: opts.length >= 2,
      canPlaySelected: opts.length > 0,
    });
  },

  async onPlaySelected() {
    const svc = getActiveRoomService();
    if (!svc || !this.data.isMyTurn || this._submitting) return;
    const { selectedIds, validOptions, activeOptionIndex } = this.data;
    if (selectedIds.length === 0 || validOptions.length === 0) {
      wx.showToast({ title: '所选牌型不合法或无法压制', icon: 'none' });
      audioManager.vibrate('medium');
      return;
    }

    const targetOpt = validOptions[activeOptionIndex] ?? validOptions[0];
    this._submitting = true;
    try {
      await svc.playCards(selectedIds, {
        type: targetOpt.type,
        primaryRank: targetOpt.primaryRank,
      });
      this.setData({ selectedIds: [], validOptions: [], activeOptionLabel: '', canPlaySelected: false });
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '出牌失败', icon: 'none' });
      audioManager.vibrate('medium');
    } finally {
      this._submitting = false;
    }
  },

  async onPass() {
    const svc = getActiveRoomService();
    if (!svc || !this.data.canPass || this._submitting) return;
    this._submitting = true;
    try {
      await svc.pass();
      this.setData({ selectedIds: [], validOptions: [], activeOptionLabel: '', canPlaySelected: false });
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '过牌失败', icon: 'none' });
    } finally {
      this._submitting = false;
    }
  },

  onToggleSort() {
    const nextOrder = this.data.sortOrder === 'desc' ? 'asc' : 'desc';
    const reordered = sortHand(this.data.myHand, nextOrder);
    this.setData({
      sortOrder: nextOrder,
      myHand: reordered,
    });
    audioManager.vibrate('light');
  },

  onToggleMute() {
    const muted = audioManager.toggleMute();
    this.setData({ muted });
    wx.showToast({ title: muted ? '已静音' : '音效已开启', icon: 'none' });
  },

  noop() {
    // 阻止抽屉内部点击冒泡至遮罩层
  },

  onToggleEmotePanel() {
    this.setData({ showEmotePanel: !this.data.showEmotePanel });
  },

  onCloseEmotePanel() {
    this.setData({ showEmotePanel: false });
  },

  onToggleScoreDrawer() {
    this.setData({ showScoreDrawer: !this.data.showScoreDrawer });
  },

  onCloseScoreDrawer() {
    this.setData({ showScoreDrawer: false });
  },

  onToggleRulesModal() {
    this.setData({ showRulesModal: !this.data.showRulesModal });
  },

  onCloseRulesModal() {
    this.setData({ showRulesModal: false });
  },

  onCopyRoomCode() {
    if (this.data.mode !== 'CLOUD' || !this.data.roomCode) return;
    wx.setClipboardData({
      data: this.data.roomCode,
      success: () => wx.showToast({ title: '房号已复制', icon: 'none' }),
    });
  },

  async onSendEmote(e: WechatMiniprogram.BaseEvent) {
    const svc = getActiveRoomService();
    if (!svc) return;
    const { id, text } = e.currentTarget.dataset as { id: string; text: string };
    this.setData({ showEmotePanel: false });
    try {
      await svc.sendEmote(id, text);
    } catch {
      // 忽略
    }
  },

  async onCancelAutoPlay() {
    const svc = getActiveRoomService();
    if (!svc) return;
    try {
      await svc.toggleAutoPlay(false);
    } catch {
      // 忽略
    }
  },

  async onNextRound() {
    const svc = getActiveRoomService();
    if (!svc) return;
    try {
      await svc.startNextRound();
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : '开新局失败', icon: 'none' });
    }
  },

  onConfirmExit() {
    wx.showModal({
      title: '离开茶桌',
      content: '确认退出当前茶局返回大厅吗？',
      confirmText: '离开',
      confirmColor: '#B8332A',
      success: async (res) => {
        if (res.confirm) {
          await this.doExitRoom();
        }
      },
    });
  },

  async doExitRoom() {
    this._exited = true;
    const svc = getActiveRoomService();
    if (svc) {
      await svc.leaveRoom();
      setActiveRoomService(null);
    }
    wx.reLaunch({ url: '/pages/home/index' });
  },
});
