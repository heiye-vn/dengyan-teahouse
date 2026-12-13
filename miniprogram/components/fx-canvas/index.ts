interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  rot: number;
  vRot: number;
  shape: 'spark' | 'leaf';
}

export type FxType = 'BOMB' | 'JOKER_BOMB' | 'WIN';

Component({
  data: {
    active: false,
  },

  lifetimes: {
    detached() {
      this.stopLoop();
    },
  },

  methods: {
    stopLoop() {
      const self = this as unknown as {
        _rafId?: number;
        _playToken?: number;
        _canvas?: WechatMiniprogram.Canvas;
        _ctx?: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D;
      };
      self._playToken = (self._playToken || 0) + 1;
      if (self._rafId && self._canvas) {
        try {
          self._canvas.cancelAnimationFrame(self._rafId);
        } catch {
          // 忽略
        }
      }
      self._rafId = undefined;
    },

    /** 按需唤醒顶层透明 Canvas 2D 播放粒子特效，播完自动清空并休眠 */
    playEffect(type: FxType, label?: string) {
      this.stopLoop();
      const self = this as unknown as {
        _rafId?: number;
        _playToken?: number;
        _canvas?: WechatMiniprogram.Canvas;
      };
      const token = (self._playToken || 0) + 1;
      self._playToken = token;

      this.setData({ active: true }, () => {
        if (self._playToken !== token) return;
        const query = this.createSelectorQuery();
        query
          .select('#fxCanvas')
          .fields({ node: true, size: true })
          .exec((res) => {
            if (self._playToken !== token) return;
            const node = res && res[0] && res[0].node;
            if (!node) {
              if (self._playToken === token) this.setData({ active: false });
              return;
            }
            const width = res[0].width || 375;
            const height = res[0].height || 420;
            const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
            node.width = width * dpr;
            node.height = height * dpr;

            const ctx = node.getContext('2d') as WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D;
            ctx.scale(dpr, dpr);

            self._canvas = node;

            const particles: Particle[] = [];
            const cx = width / 2;
            const cy = height * 0.45;
            const totalFrames = type === 'WIN' ? 110 : 65;
            const headline =
              label || (type === 'JOKER_BOMB' ? '王 炸' : type === 'BOMB' ? '炸 弹' : '大 胜');

            if (type === 'WIN') {
              const colors = ['#E8C988', '#D2AC67', '#7FC8A9', '#FAF6EE'];
              for (let i = 0; i < 42; i++) {
                particles.push({
                  x: Math.random() * width,
                  y: -20 - Math.random() * 140,
                  vx: (Math.random() - 0.5) * 1.8,
                  vy: 2.2 + Math.random() * 2.8,
                  size: 6 + Math.random() * 7,
                  color: colors[i % colors.length],
                  alpha: 1,
                  life: 0,
                  maxLife: totalFrames,
                  rot: Math.random() * Math.PI * 2,
                  vRot: (Math.random() - 0.5) * 0.14,
                  shape: 'leaf',
                });
              }
            } else {
              const count = type === 'JOKER_BOMB' ? 56 : 36;
              const palette =
                type === 'JOKER_BOMB'
                  ? ['#D94A38', '#F2C97D', '#FFF1C9', '#B8332A']
                  : ['#E8C988', '#D2AC67', '#F5A65B', '#FAF6EE'];
              for (let i = 0; i < count; i++) {
                const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
                const speed = (type === 'JOKER_BOMB' ? 4.2 : 3.2) + Math.random() * 5.2;
                particles.push({
                  x: cx,
                  y: cy,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed - 1.2,
                  size: 3 + Math.random() * 4.5,
                  color: palette[i % palette.length],
                  alpha: 1,
                  life: 0,
                  maxLife: totalFrames,
                  rot: angle,
                  vRot: 0,
                  shape: 'spark',
                });
              }
            }

            let frame = 0;
            const render = () => {
              if (self._playToken !== token) return;
              frame++;
              ctx.clearRect(0, 0, width, height);

              // 炸弹 / 王炸中心冲击波与篆印文字
              if (type !== 'WIN') {
                const progress = frame / totalFrames;
                const radius = 24 + progress * (type === 'JOKER_BOMB' ? 155 : 115);
                ctx.save();
                ctx.beginPath();
                ctx.arc(cx, cy, radius, 0, Math.PI * 2);
                ctx.strokeStyle =
                  type === 'JOKER_BOMB'
                    ? `rgba(216, 74, 56, ${Math.max(0, 0.85 - progress)})`
                    : `rgba(210, 172, 103, ${Math.max(0, 0.78 - progress)})`;
                ctx.lineWidth = Math.max(1, 8 * (1 - progress));
                ctx.stroke();

                const textAlpha = progress < 0.7 ? 1 : Math.max(0, (1 - progress) / 0.3);
                const scale = progress < 0.16 ? 0.6 + (progress / 0.16) * 0.52 : 1.12 - progress * 0.12;
                ctx.translate(cx, cy);
                ctx.scale(scale, scale);
                ctx.font = 'bold 34px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle =
                  type === 'JOKER_BOMB'
                    ? `rgba(255, 224, 150, ${textAlpha})`
                    : `rgba(250, 246, 238, ${textAlpha})`;
                ctx.shadowColor = type === 'JOKER_BOMB' ? '#B8332A' : '#5A3821';
                ctx.shadowBlur = 16;
                ctx.fillText(headline, 0, 0);
                ctx.restore();
              }

              // 粒子更新与绘制
              for (const p of particles) {
                p.life++;
                p.x += p.vx;
                p.y += p.vy;
                p.rot += p.vRot;
                if (p.shape === 'spark') {
                  p.vx *= 0.96;
                  p.vy = p.vy * 0.96 + 0.12;
                } else {
                  p.vx += Math.sin(frame * 0.08 + p.rot) * 0.05;
                }
                p.alpha = Math.max(0, 1 - p.life / p.maxLife);

                ctx.save();
                ctx.globalAlpha = p.alpha;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.fillStyle = p.color;
                if (p.shape === 'leaf') {
                  ctx.beginPath();
                  ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
                }
                ctx.restore();
              }

              if (self._playToken !== token) return;
              if (frame < totalFrames) {
                self._rafId = node.requestAnimationFrame(render);
              } else {
                ctx.clearRect(0, 0, width, height);
                self._rafId = undefined;
                if (self._playToken === token) {
                  this.setData({ active: false });
                }
              }
            };

            self._rafId = node.requestAnimationFrame(render);
          });
      });
    },
  },
});
