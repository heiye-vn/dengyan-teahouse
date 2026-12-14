import type { Card } from '../../engine/index';
import { rankLabel } from '../../engine/index';

function resolveSuitSrc(suit: Card['suit']): string {
  if (suit === 'S' || suit === 'H' || suit === 'C' || suit === 'D') {
    return `/assets/cards/suit_${suit}.png`;
  }
  return '';
}

function resolveArtSrc(card: Card): string {
  if (card.rank === 17) return '/assets/cards/joker_big.jpg';
  if (card.rank === 16) return '/assets/cards/joker_small.jpg';
  const tone = card.suit === 'H' || card.suit === 'D' ? 'red' : 'ink';
  if (card.rank === 11) return `/assets/cards/court_j_${tone}.jpg`;
  if (card.rank === 12) return `/assets/cards/court_q_${tone}.jpg`;
  if (card.rank === 13) return `/assets/cards/court_k_${tone}.jpg`;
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
    colorClass: 'ink',
    isJoker: false,
    isBigJoker: false,
    isPortrait: false,
    suitSrc: '',
    jokerHatSrc: '',
    artSrc: '',
  },

  observers: {
    card(card: Card | null) {
      if (!card || !card.rank) return;
      const isJoker = card.rank >= 16;
      const isBigJoker = card.rank === 17;
      const isRed = card.suit === 'H' || card.suit === 'D' || isBigJoker;
      const isPortrait = isJoker || (card.rank >= 11 && card.rank <= 13);

      this.setData({
        rankText: isJoker ? '' : rankLabel(card.rank),
        colorClass: isRed ? 'cinnabar' : 'ink',
        isJoker,
        isBigJoker,
        isPortrait,
        suitSrc: resolveSuitSrc(card.suit),
        jokerHatSrc: isJoker
          ? isBigJoker
            ? '/assets/cards/joker_hat_big.png'
            : '/assets/cards/joker_hat_small.png'
          : '',
        artSrc: resolveArtSrc(card),
      });
    },
  },
});
