export type SfxKind = 'play' | 'pass' | 'draw' | 'bomb' | 'tick' | 'win';

const MUTE_STORAGE_KEY = 'dengyan_sfx_muted_v1';

class AudioManager {
  private muted = false;
  private contexts = new Map<SfxKind, WechatMiniprogram.InnerAudioContext>();

  constructor() {
    try {
      if (typeof wx !== 'undefined' && wx.getStorageSync) {
        this.muted = Boolean(wx.getStorageSync(MUTE_STORAGE_KEY));
      }
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      if (typeof wx !== 'undefined' && wx.setStorageSync) {
        wx.setStorageSync(MUTE_STORAGE_KEY, this.muted);
      }
    } catch {
      // 忽略
    }
    return this.muted;
  }

  play(kind: SfxKind): void {
    if (this.muted || typeof wx === 'undefined' || !wx.createInnerAudioContext) {
      return;
    }
    try {
      let ctx = this.contexts.get(kind);
      if (!ctx) {
        ctx = wx.createInnerAudioContext();
        ctx.src = `/assets/sfx/${kind}.wav`;
        this.contexts.set(kind, ctx);
      }
      ctx.stop();
      ctx.seek(0);
      ctx.play();
    } catch {
      // 模拟器或无音频上下文时静默降级
    }
  }

  vibrate(level: 'light' | 'medium' | 'heavy' = 'light'): void {
    if (typeof wx === 'undefined' || !wx.vibrateShort) return;
    try {
      wx.vibrateShort({ type: level });
    } catch {
      // 忽略不支持震动的机型
    }
  }

  dispose(): void {
    for (const ctx of this.contexts.values()) {
      try {
        ctx.destroy();
      } catch {
        // 忽略
      }
    }
    this.contexts.clear();
  }
}

export const audioManager = new AudioManager();
