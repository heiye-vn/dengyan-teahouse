import type { Card } from '../../engine/index';
import { audioManager } from '../../utils/audio';

interface HandSlotItem {
  id: string;
  card: Card;
  selected: boolean;
  leftRpx: number;
}

Component({
  properties: {
    cards: {
      type: Array,
      value: [] as Card[],
    },
    selectedIds: {
      type: Array,
      value: [] as string[],
    },
  },

  data: {
    slots: [] as HandSlotItem[],
    totalWidthRpx: 124,
    containerLeftPx: 0,
    stepPx: 30,
    cardWidthPx: 62,
  },

  observers: {
    'cards, selectedIds'(cards: Card[], selectedIds: string[]) {
      const list = Array.isArray(cards) ? cards : [];
      const selectedSet = new Set(Array.isArray(selectedIds) ? selectedIds : []);
      const count = list.length;

      const cardWidthRpx = 124;
      const maxBarWidthRpx = 706;
      const minStepRpx = count > 16 ? 20 : 32;
      const stepRpx =
        count <= 1
          ? cardWidthRpx
          : Math.min(72, Math.max(minStepRpx, Math.floor((maxBarWidthRpx - cardWidthRpx) / (count - 1))));
      const totalWidthRpx = count === 0 ? 0 : (count - 1) * stepRpx + cardWidthRpx;

      const slots: HandSlotItem[] = list.map((card, index) => ({
        id: card.id,
        card,
        selected: selectedSet.has(card.id),
        leftRpx: index * stepRpx,
      }));

      let rpxRatio = 0.5;
      try {
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        rpxRatio = info.windowWidth / 750;
      } catch {
        rpxRatio = 0.5;
      }

      this.setData(
        {
          slots,
          totalWidthRpx,
          stepPx: Number((stepRpx * rpxRatio).toFixed(2)),
          cardWidthPx: Number((cardWidthRpx * rpxRatio).toFixed(2)),
        },
        () => {
          this.measureContainer();
        }
      );
    },
  },

  methods: {
    measureContainer() {
      const query = this.createSelectorQuery();
      query.select('.hand-track').boundingClientRect((rect) => {
        if (rect && typeof rect.left === 'number') {
          this.setData({ containerLeftPx: Number(rect.left.toFixed(2)) });
        }
      });
      query.exec();
    },

    /** WXS 松手后回调：翻转 [start..end] 区间内的牌选中态 */
    commitSweep(payload: { start: number; end: number }) {
      const cards = (this.properties.cards || []) as Card[];
      if (cards.length === 0) return;

      const nextSet = new Set((this.properties.selectedIds || []) as string[]);
      const lo = Math.max(0, payload.start);
      const hi = Math.min(cards.length - 1, payload.end);

      for (let i = lo; i <= hi; i++) {
        const id = cards[i].id;
        if (nextSet.has(id)) nextSet.delete(id);
        else nextSet.add(id);
      }

      audioManager.vibrate('light');
      this.triggerEvent('selectionchange', { selectedIds: Array.from(nextSet) });
    },
  },
});
