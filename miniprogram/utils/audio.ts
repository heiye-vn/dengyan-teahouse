import type { PlayOption } from '../engine/index';

export type SfxKind = 'play' | 'pass' | 'draw' | 'bomb' | 'tick' | 'win';

const MUTE_STORAGE_KEY = 'dengyan_sfx_muted_v1';

/**
 * 将引擎解析出的 PlayOption 映射为对应的中文报牌语音文件名（不含后缀）
 * - 单张 4 -> "v_s_4"（报“四”）
 * - 对 7 -> "v_p_7"（报“对七”）
 * - 顺子 / 连对 / 炸弹 / 王炸 -> 对应牌型报牌
 */
export function getVoiceKeyForPlay(option: PlayOption): string | null {
  switch (option.type) {
    case 'SINGLE':
      return `v_s_${option.primaryRank}`;
    case 'PAIR':
      return `v_p_${option.primaryRank}`;
    case 'STRAIGHT':
      return 'v_straight';
    case 'CONSECUTIVE_PAIRS':
      return 'v_consec_pairs';
    case 'BOMB':
      return 'v_bomb';
    case 'JOKER_BOMB':
      return 'v_joker_bomb';
    default:
      return null;
  }
}

class AudioManager {
  private muted = false;
  private contexts = new Map<SfxKind, WechatMiniprogram.InnerAudioContext>();
  private voiceCtx: WechatMiniprogram.InnerAudioContext | null = null;
  private voiceDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private passToggle = 0;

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
    if (this.muted && this.voiceCtx) {
      try {
        this.voiceCtx.stop();
      } catch {
        // 忽略
      }
    }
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
        ctx.volume = kind === 'play' || kind === 'pass' ? 0.65 : 0.85;
        this.contexts.set(kind, ctx);
      }
      ctx.stop();
      ctx.seek(0);
      ctx.play();
    } catch {
      // 模拟器或无音频上下文时静默降级
    }
  }

  /** 播放中文人声报牌（独立单通道，新报牌自动无缝切掉上一条防止叠音） */
  playVoice(key: string, delayMs = 0): void {
    if (this.muted || typeof wx === 'undefined' || !wx.createInnerAudioContext) {
      return;
    }
    if (this.voiceDelayTimer !== null) {
      clearTimeout(this.voiceDelayTimer);
      this.voiceDelayTimer = null;
    }

    const doPlay = () => {
      if (this.muted) return;
      try {
        if (!this.voiceCtx) {
          this.voiceCtx = wx.createInnerAudioContext();
          this.voiceCtx.volume = 1;
        }
        this.voiceCtx.stop();
        this.voiceCtx.src = `/assets/voice/${key}.m4a`;
        this.voiceCtx.play();
      } catch {
        // 忽略
      }
    };

    if (delayMs > 0) {
      this.voiceDelayTimer = setTimeout(() => {
        this.voiceDelayTimer = null;
        doPlay();
      }, delayMs);
    } else {
      doPlay();
    }
  }

  /** 播报出牌动作：先响拍牌/炸弹底音，随后 55ms 顺滑叫出对应牌面语音 */
  announcePlay(option: PlayOption): void {
    const isHeavy = option.type === 'BOMB' || option.type === 'JOKER_BOMB';
    this.play(isHeavy ? 'bomb' : 'play');
    const voiceKey = getVoiceKeyForPlay(option);
    if (voiceKey) {
      this.playVoice(voiceKey, isHeavy ? 80 : 50);
    }
  }

  /** 播报过牌：轻木鱼声 + “过 / 不要”交替人声 */
  playPassVoice(): void {
    this.play('pass');
    this.passToggle = (this.passToggle + 1) % 2;
    this.playVoice(this.passToggle === 0 ? 'v_pass_1' : 'v_pass_2', 40);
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
    if (this.voiceDelayTimer !== null) {
      clearTimeout(this.voiceDelayTimer);
      this.voiceDelayTimer = null;
    }
    if (this.voiceCtx) {
      try {
        this.voiceCtx.destroy();
      } catch {
        // 忽略
      }
      this.voiceCtx = null;
    }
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
