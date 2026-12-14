/**
 * 瞪眼茶馆 — 环境占位配置与川味互动常量
 *
 * 部署联机前，请将 CLOUD_ENV_ID 替换为你在微信开发者工具「云开发」控制台获取的真实环境 ID。
 * 保持占位值时，单机 AI 模式可 100% 离线畅玩，点击好友联机会提示配置引导。
 */
export const CLOUD_ENV_ID: string = 'your-cloud-env-id';

export function isCloudConfigured(): boolean {
  return Boolean(
    CLOUD_ENV_ID &&
      CLOUD_ENV_ID.trim() !== '' &&
      CLOUD_ENV_ID !== 'your-cloud-env-id'
  );
}

export interface EmotePreset {
  id: string;
  kind: 'phrase' | 'emoji';
  icon: string;
  text: string;
}

/** 川味快捷短语与茶馆风表情预设 */
export const EMOTE_PRESETS: EmotePreset[] = [
  { id: 'rush', kind: 'phrase', icon: '🍵', text: '快点嘛，花儿都谢了' },
  { id: 'stare', kind: 'phrase', icon: '👀', text: '这手牌只能干瞪眼咯' },
  { id: 'bomb_warn', kind: 'phrase', icon: '💥', text: '莫急，我要甩炸弹了' },
  { id: 'polite', kind: 'phrase', icon: '🙏', text: '承让承让，手气好' },
  { id: 'again', kind: 'phrase', icon: '🀄', text: '再来一局，莫跑！' },
  { id: 'tea', kind: 'emoji', icon: '🫖', text: '喝口盖碗茶压压惊' },
  { id: 'glare', kind: 'emoji', icon: '😳', text: '干瞪眼！' },
  { id: 'salute', kind: 'emoji', icon: '🙌', text: '抱拳佩服' },
  { id: 'boom', kind: 'emoji', icon: '🔥', text: '炸裂全场' },
];
