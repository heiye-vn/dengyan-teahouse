import type { RoundSummaryItem } from '../../engine/index';
import { getAvatarMeta } from '../../utils/profile';

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    roundNumber: {
      type: Number,
      value: 1,
    },
    multiplier: {
      type: Number,
      value: 1,
    },
    bombCount: {
      type: Number,
      value: 0,
    },
    jokerBombCount: {
      type: Number,
      value: 0,
    },
    summary: {
      type: Array,
      value: [] as RoundSummaryItem[],
    },
    mySeatIndex: {
      type: Number,
      value: 0,
    },
    isHost: {
      type: Boolean,
      value: true,
    },
  },

  data: {
    rows: [] as Array<RoundSummaryItem & { glyph: string; bgColor: string; accentColor: string; isMe: boolean }>,
    iWon: false,
  },

  observers: {
    'summary, mySeatIndex'(summary: RoundSummaryItem[], mySeatIndex: number) {
      const list = Array.isArray(summary) ? summary : [];
      const rows = list.map((item) => {
        const meta = getAvatarMeta(item.avatarId);
        return {
          ...item,
          glyph: meta.glyph,
          bgColor: meta.bgColor,
          accentColor: meta.accentColor,
          isMe: item.seatIndex === mySeatIndex,
        };
      });
      const iWon = rows.some((r) => r.isMe && r.isWinner);
      this.setData({ rows, iWon });
    },
  },

  methods: {
    onNextRound() {
      this.triggerEvent('nextround');
    },
    onExit() {
      this.triggerEvent('exit');
    },
  },
});
