import type { PlayerProfile } from '../engine/index';

export interface TeaAvatarMeta {
  id: string;
  name: string;
  glyph: string;
  bgColor: string;
  accentColor: string;
}

/** 内置 8 款现代新中式茶馆风格头像（零云存储依赖） */
export const TEA_AVATARS: TeaAvatarMeta[] = [
  { id: 'tea_01', name: '盖碗茶客', glyph: '茗', bgColor: '#255240', accentColor: '#E5C687' },
  { id: 'tea_02', name: '竹林听风', glyph: '竹', bgColor: '#1E4A3E', accentColor: '#A8D5BA' },
  { id: 'tea_03', name: '朱砂印主', glyph: '印', bgColor: '#7A2721', accentColor: '#F4D8B0' },
  { id: 'tea_04', name: '紫砂居士', glyph: '壶', bgColor: '#5C3724', accentColor: '#E8C59B' },
  { id: 'tea_05', name: '青瓷逸客', glyph: '瓷', bgColor: '#244A5B', accentColor: '#CBE4EA' },
  { id: 'tea_06', name: '松烟墨客', glyph: '墨', bgColor: '#2C3230', accentColor: '#D6C4A0' },
  { id: 'tea_07', name: '折扇书生', glyph: '扇', bgColor: '#664B24', accentColor: '#F3DFB4' },
  { id: 'tea_08', name: '锦官酒仙', glyph: '川', bgColor: '#5A2538', accentColor: '#F2C6B6' },
];

export const AI_NAMES: string[] = [
  '茶博士',
  '竹林客',
  '青瓷翁',
  '闲云君',
  '紫砂居士',
  '清风客',
  '松烟道人',
  '听雨阁主',
];

const PROFILE_STORAGE_KEY = 'dengyan_player_profile_v1';

export function getAvatarMeta(avatarId: string): TeaAvatarMeta {
  return TEA_AVATARS.find((a) => a.id === avatarId) ?? TEA_AVATARS[0];
}

export function loadPlayerProfile(): PlayerProfile {
  try {
    if (typeof wx !== 'undefined' && wx.getStorageSync) {
      const saved = wx.getStorageSync(PROFILE_STORAGE_KEY);
      if (saved && typeof saved.nickName === 'string' && typeof saved.avatarId === 'string') {
        return {
          nickName: saved.nickName.trim() || '茶馆掌柜',
          avatarId: getAvatarMeta(saved.avatarId).id,
        };
      }
    }
  } catch {
    // 非微信环境忽略存储异常
  }
  return { nickName: '茶馆掌柜', avatarId: 'tea_01' };
}

export function savePlayerProfile(profile: PlayerProfile): PlayerProfile {
  const sanitized: PlayerProfile = {
    nickName: (profile.nickName || '').trim().slice(0, 14) || '茶馆掌柜',
    avatarId: getAvatarMeta(profile.avatarId).id,
  };
  try {
    if (typeof wx !== 'undefined' && wx.setStorageSync) {
      wx.setStorageSync(PROFILE_STORAGE_KEY, sanitized);
    }
  } catch {
    // 忽略存储异常
  }
  return sanitized;
}
