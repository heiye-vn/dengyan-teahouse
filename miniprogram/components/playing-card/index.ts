import type { Card } from '../../engine/index';
import { rankLabel } from '../../engine/index';

const SUIT_GLYPHS: Record<string, string> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
  JOKER: '印',
};

Component({
  properties: {
    card: {
      type: Object,
      value: {} as Card,
    },
    size: {
      type: String,
      value: 'lg', // lg | md | sm
    },
    selected: {
      type: Boolean,
      value: false,
    },
    highlighted: {
      type: Boolean,
      value: false,
    },
    asRankLabel: {
      type: String,
      value: '',
    },
  },

  data: {
    rankText: '',
    suitGlyph: '',
    colorClass: 'ink',
    isJoker: false,
    isBigJoker: false,
  },

  observers: {
    card(card: Card | null) {
      if (!card) return;
      const isJoker = card.rank >= 16;
      const isBigJoker = card.rank === 17;
      const isRed = card.suit === 'H' || card.suit === 'D' || isBigJoker;
      this.setData({
        rankText: isJoker ? (isBigJoker ? '大王' : '小王') : rankLabel(card.rank),
        suitGlyph: SUIT_GLYPHS[card.suit] || '',
        colorClass: isJoker ? (isBigJoker ? 'joker-big' : 'joker-small') : isRed ? 'cinnabar' : 'ink',
        isJoker,
        isBigJoker,
      });
    },
  },
});
