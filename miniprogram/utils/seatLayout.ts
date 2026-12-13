import type { SeatInfo } from '../engine/index';
import { getAvatarMeta, type TeaAvatarMeta } from './profile';

export type SeatZone = 'left' | 'top' | 'right';

export interface PositionedSeat {
  seat: SeatInfo;
  avatar: TeaAvatarMeta;
  zone: SeatZone;
  /** 区域内槽位序号（从 0 开始） */
  slotIndex: number;
  /** 2–4 人宽敞模式 vs 5–8 人紧凑模式 */
  density: 'normal' | 'compact';
}

/**
 * 将除自己之外的 1..7 名对手按顺时针相对顺序（从下家开始）分配到竖屏牌桌的 left / top / right 区域。
 * 视觉上顺时针顺序为：底部(自己) -> 右侧(自下而上) -> 顶部(自右而左) -> 左侧(自上而下)。
 */
const ZONE_TEMPLATES: Record<number, Array<{ zone: SeatZone; slotIndex: number }>> = {
  // 2 人桌：1 个对手在顶部中央
  1: [{ zone: 'top', slotIndex: 0 }],
  // 3 人桌：下家在右上(right-0)，上家在左上(left-0)
  2: [
    { zone: 'right', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
  ],
  // 4 人桌：右中、正上、左中（最经典宽敞格局）
  3: [
    { zone: 'right', slotIndex: 0 },
    { zone: 'top', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
  ],
  // 5 人桌：右下、右上、顶中、左上 -> 均衡为 右2 + 顶1 + 左1（改为 左2 + 顶0? 更美观：右1, 右0, 顶0, 左0? 这里用 右2 + 顶1 + 左1 或 左2 + 顶0 + 右2；按设计文档 5人: 左2+顶1+右1 或 左1+顶1+右2 -> 选 右2(下/上), 左2(上/下) 对称最美，或右1、顶右、顶左、左1）
  4: [
    { zone: 'right', slotIndex: 1 },
    { zone: 'right', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
    { zone: 'left', slotIndex: 1 },
  ],
  // 6 人桌：右2 + 顶1 + 左2（对称 5 对手）
  5: [
    { zone: 'right', slotIndex: 1 },
    { zone: 'right', slotIndex: 0 },
    { zone: 'top', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
    { zone: 'left', slotIndex: 1 },
  ],
  // 7 人桌：右2 + 顶2 + 左2（对称 6 对手）
  6: [
    { zone: 'right', slotIndex: 1 },
    { zone: 'right', slotIndex: 0 },
    { zone: 'top', slotIndex: 1 },
    { zone: 'top', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
    { zone: 'left', slotIndex: 1 },
  ],
  // 8 人桌：右3 + 顶1 + 左3（对称 7 对手）
  7: [
    { zone: 'right', slotIndex: 2 },
    { zone: 'right', slotIndex: 1 },
    { zone: 'right', slotIndex: 0 },
    { zone: 'top', slotIndex: 0 },
    { zone: 'left', slotIndex: 0 },
    { zone: 'left', slotIndex: 1 },
    { zone: 'left', slotIndex: 2 },
  ],
};

export function computeOpponentSeats(
  seats: SeatInfo[],
  mySeatIndex: number
): PositionedSeat[] {
  const total = seats.length;
  if (total <= 1) return [];

  const opponentCount = total - 1;
  const template = ZONE_TEMPLATES[opponentCount] ?? ZONE_TEMPLATES[7];
  const density: 'normal' | 'compact' = total <= 4 ? 'normal' : 'compact';

  const result: PositionedSeat[] = [];
  for (let offset = 1; offset < total; offset++) {
    const idx = (mySeatIndex + offset) % total;
    const seat = seats[idx];
    const slot = template[offset - 1] ?? { zone: 'top', slotIndex: offset - 1 };
    result.push({
      seat,
      avatar: getAvatarMeta(seat.avatarId),
      zone: slot.zone,
      slotIndex: slot.slotIndex,
      density,
    });
  }
  return result;
}
