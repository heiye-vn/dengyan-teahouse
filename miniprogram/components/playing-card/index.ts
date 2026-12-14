import type { Card } from '../../engine/index';
import { rankLabel } from '../../engine/index';

const SUIT_GLYPHS: Record<string, string> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
  JOKER: '',
};

function resolveCardArtSrc(card: Card): string {
  if (card.rank === 17) return '/assets/cards/joker_big.png';
  if (card.rank === 16) return '/assets/cards/joker_small.png';
  const tone = card.suit === 'H' || card.suit === 'D' ? 'red' : 'ink';
  if (card.rank === 11) return `/assets/cards/court_j_${tone}.png`;
  if (card.rank === 12) return `/assets/cards/court_q_${tone}.png`;
  if (card.rank === 13) return `/assets/cards/court_k_${tone}.png`;
  if (card.rank === 14 && (card.suit === 'S' || card.suit === 'H' || card.suit === 'C' || card.suit === 'D')) {
    return `/assets/cards/ace_${card.suit}.png`;
  }
  return '';
}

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
    isTwo: false,
    artSrc: '',
  },

  observers: {
    card(card: Card | null) {
      if (!card || !card.rank) return;
      const isJoker = card.rank >= 16;
      const isBigJoker = card.rank === 17;
      const isRed = card.suit === 'H' || card.suit === 'D' || isBigJoker;
      this.setData({
        rankText: isJoker ? (isBigJoker ? '大王' : '小王') : rankLabel(card.rank),
        suitGlyph: SUIT_GLYPHS[card.suit] || '',
        colorClass: isJoker
          ? isBigJoker
            ? 'joker-big'
            : 'joker-small'
          : isRed
            ? 'cinnabar'
            : 'ink',
        isJoker,
        isBigJoker,
        isTwo: card.rank === 15,
        artSrc: resolveCardArtSrc(card),
      });
    },
  },
});
