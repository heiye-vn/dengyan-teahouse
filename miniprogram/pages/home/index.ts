import { isCloudConfigured } from '../../config/env';
import type { DrawMode, RoomConfig } from '../../engine/index';
import { CloudRoomService } from '../../services/cloudRoomService';
import { LocalRoomService } from '../../services/localRoomService';
import { setActiveRoomService } from '../../services/roomService';
import { audioManager } from '../../utils/audio';
import {
  getAvatarMeta,
  loadPlayerProfile,
  savePlayerProfile,
  TEA_AVATARS,
} from '../../utils/profile';

Page({
  data: {
    topSafePx: 88,
    cloudConfigured: isCloudConfigured(),
    avatars: TEA_AVATARS,
    nickName: '茶馆掌柜',
    avatarId: 'tea_01',
    currentAvatar: TEA_AVATARS[0],

    // 弹层开关
    showProfileModal: false,
    showQuickModal: false,
    showCreateModal: false,
    showJoinModal: false,
    showRulesModal: false,
    showCloudGuideModal: false,

    // 建房 / 单机配置表单
    playerCountOptions: [2, 3, 4, 5, 6, 7, 8],
    capOptions: [
      { value: 20, label: '20分' },
      { value: 40, label: '40分' },
      { value: 80, label: '80分' },
      { value: 0, label: '不封顶' },
    ],
    formMaxPlayers: 4,
    formDeckCount: 1 as 1 | 2,
    formDrawMode: 'WINNER_ONLY' as DrawMode,
    formOneCardSafe: true,
    formMaxScoreCap: 40 as 0 | 20 | 40 | 80,
    joinRoomCode: '',
    busy: false,
  },

  onLoad(options: Record<string, string | undefined>) {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const statusBar = info.statusBarHeight || 24;
      const menuRect = wx.getMenuButtonBoundingClientRect
        ? wx.getMenuButtonBoundingClientRect()
        : null;
      // 顶部避开微信原生胶囊底部，防止真机遮挡右侧「川味规则」按钮
      const topSafePx = menuRect && menuRect.bottom > 0 ? menuRect.bottom + 10 : statusBar + 52;
      this.setData({ topSafePx });
    } catch {
      // 默认安全高度
    }

    const profile = loadPlayerProfile();
    this.setData({
      nickName: profile.nickName,
      avatarId: profile.avatarId,
      currentAvatar: getAvatarMeta(profile.avatarId),
      cloudConfigured: isCloudConfigured(),
    });

    // 若从好友分享卡片带 roomCode 进入首页，直接弹出输入好房号的加入确认
    if (options && options.roomCode && /^\d{6}$/.test(options.roomCode)) {
      this.setData({
        joinRoomCode: options.roomCode,
        showJoinModal: true,
      });
    }
  },

  noop() {
    // 阻止弹层内部点击事件冒泡到遮罩层
  },

  openProfileModal() {
    this.setData({ showProfileModal: true });
  },

  closeAllModals() {
    this.setData({
      showProfileModal: false,
      showQuickModal: false,
      showCreateModal: false,
      showJoinModal: false,
      showRulesModal: false,
      showCloudGuideModal: false,
    });
  },

  onSelectAvatar(e: WechatMiniprogram.BaseEvent) {
    const id = String(e.currentTarget.dataset.id || 'tea_01');
    this.setData({
      avatarId: id,
      currentAvatar: getAvatarMeta(id),
    });
    audioManager.vibrate('light');
  },

  onNicknameInput(e: WechatMiniprogram.Input) {
    this.setData({ nickName: e.detail.value });
  },

  onSaveProfile() {
    const saved = savePlayerProfile({
      nickName: this.data.nickName,
      avatarId: this.data.avatarId,
    });
    this.setData({
      nickName: saved.nickName,
      avatarId: saved.avatarId,
      currentAvatar: getAvatarMeta(saved.avatarId),
      showProfileModal: false,
    });
    wx.showToast({ title: '茶客名帖已更新', icon: 'none' });
  },

  openQuickModal() {
    this.closeAllModals();
    this.setData({ showQuickModal: true });
  },

  openCreateModal() {
    this.closeAllModals();
    if (!this.data.cloudConfigured) {
      this.setData({ showCloudGuideModal: true });
      return;
    }
    this.setData({ showCreateModal: true });
  },

  openJoinModal() {
    this.closeAllModals();
    if (!this.data.cloudConfigured) {
      this.setData({ showCloudGuideModal: true });
      return;
    }
    this.setData({ showJoinModal: true });
  },

  openRulesModal() {
    this.closeAllModals();
    this.setData({ showRulesModal: true });
  },

  onPickPlayers(e: WechatMiniprogram.BaseEvent) {
    const count = Number(e.currentTarget.dataset.count) || 4;
    const autoDeck: 1 | 2 = count >= 7 ? 2 : 1;
    this.setData({
      formMaxPlayers: count,
      formDeckCount: autoDeck,
    });
  },

  onPickDeck(e: WechatMiniprogram.BaseEvent) {
    const deck = Number(e.currentTarget.dataset.deck) === 2 ? 2 : 1;
    this.setData({ formDeckCount: deck });
  },

  onPickDrawMode(e: WechatMiniprogram.BaseEvent) {
    const mode = e.currentTarget.dataset.mode === 'ALL_PLAYERS' ? 'ALL_PLAYERS' : 'WINNER_ONLY';
    this.setData({ formDrawMode: mode });
  },

  onPickSafeZone(e: WechatMiniprogram.BaseEvent) {
    const enabled = String(e.currentTarget.dataset.safe) === '1';
    this.setData({ formOneCardSafe: enabled });
  },

  onPickCap(e: WechatMiniprogram.BaseEvent) {
    const cap = Number(e.currentTarget.dataset.cap) as 0 | 20 | 40 | 80;
    this.setData({ formMaxScoreCap: cap });
  },

  onJoinCodeInput(e: WechatMiniprogram.Input) {
    const clean = e.detail.value.replace(/\D/g, '').slice(0, 6);
    this.setData({ joinRoomCode: clean });
  },

  async onStartLocalMatch() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const profile = savePlayerProfile({
        nickName: this.data.nickName,
        avatarId: this.data.avatarId,
      });
      const config: Partial<RoomConfig> = {
        maxPlayers: this.data.formMaxPlayers,
        deckCount: this.data.formDeckCount,
        drawMode: this.data.formDrawMode,
        oneCardSafe: this.data.formOneCardSafe,
        maxScoreCap: this.data.formMaxScoreCap,
      };
      const service = LocalRoomService.createQuickMatch(profile, config);
      setActiveRoomService(service);
      await service.startGame();
      this.closeAllModals();
      wx.navigateTo({ url: '/pages/table/index' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '开局失败';
      wx.showToast({ title: msg, icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async onConfirmCreateCloudRoom() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    wx.showLoading({ title: '摆茶开桌中...' });
    try {
      const profile = savePlayerProfile({
        nickName: this.data.nickName,
        avatarId: this.data.avatarId,
      });
      const service = await CloudRoomService.createRoom(profile, {
        maxPlayers: this.data.formMaxPlayers,
        deckCount: this.data.formDeckCount,
        drawMode: this.data.formDrawMode,
        oneCardSafe: this.data.formOneCardSafe,
        maxScoreCap: this.data.formMaxScoreCap,
      });
      setActiveRoomService(service);
      this.closeAllModals();
      wx.navigateTo({ url: '/pages/room/index' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '建房失败';
      wx.showToast({ title: msg, icon: 'none' });
    } finally {
      wx.hideLoading();
      this.setData({ busy: false });
    }
  },

  async onConfirmJoinCloudRoom() {
    if (this.data.busy) return;
    const code = this.data.joinRoomCode.trim();
    if (!/^\d{6}$/.test(code)) {
      wx.showToast({ title: '请输入 6 位数字房号', icon: 'none' });
      return;
    }
    this.setData({ busy: true });
    wx.showLoading({ title: '正在入座...' });
    try {
      const profile = savePlayerProfile({
        nickName: this.data.nickName,
        avatarId: this.data.avatarId,
      });
      const service = await CloudRoomService.joinRoom(code, profile);
      setActiveRoomService(service);
      this.closeAllModals();
      const snap = service.getSnapshot();
      const target =
        snap && snap.room.status === 'PLAYING' ? '/pages/table/index' : '/pages/room/index';
      wx.navigateTo({ url: target });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '入座失败';
      wx.showToast({ title: msg, icon: 'none' });
    } finally {
      wx.hideLoading();
      this.setData({ busy: false });
    }
  },
});
