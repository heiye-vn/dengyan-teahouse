import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '../..');
const mpDir = path.join(rootDir, 'miniprogram');

describe('miniprogram project integrity smoke tests', () => {
  it('registers valid pages and component paths in app.json and page configs', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(mpDir, 'app.json'), 'utf8'));
    expect(appJson.pages).toEqual([
      'pages/home/index',
      'pages/room/index',
      'pages/table/index',
    ]);

    for (const pagePath of appJson.pages as string[]) {
      for (const ext of ['.ts', '.json', '.wxml', '.wxss']) {
        expect(
          fs.existsSync(path.join(mpDir, `${pagePath}${ext}`)),
          `missing ${pagePath}${ext}`
        ).toBe(true);
      }

      const pageJson = JSON.parse(
        fs.readFileSync(path.join(mpDir, `${pagePath}.json`), 'utf8')
      );
      const using = (pageJson.usingComponents || {}) as Record<string, string>;
      for (const relComp of Object.values(using)) {
        const compBase = path.resolve(path.dirname(path.join(mpDir, pagePath)), relComp);
        expect(
          fs.existsSync(`${compBase}.json`),
          `missing component ${relComp} referenced by ${pagePath}`
        ).toBe(true);
      }
    }
  });

  it('ships all 6 generated WAV sound effects, 35 voice callouts (<200KB each), and synced engine bundles', () => {
    for (const sfx of ['play.wav', 'pass.wav', 'draw.wav', 'bomb.wav', 'tick.wav', 'win.wav']) {
      const p = path.join(mpDir, 'assets/sfx', sfx);
      expect(fs.existsSync(p), `missing sfx ${sfx}`).toBe(true);
      const sz = fs.statSync(p).size;
      expect(sz).toBeGreaterThan(100);
      expect(sz).toBeLessThan(200 * 1024);
    }

    const voiceKeys = [
      ...Array.from({ length: 15 }, (_, i) => `v_s_${i + 3}`),
      ...Array.from({ length: 13 }, (_, i) => `v_p_${i + 3}`),
      'v_straight',
      'v_consec_pairs',
      'v_bomb',
      'v_joker_bomb',
      'v_pass_1',
      'v_pass_2',
      'v_win',
    ];
    for (const key of voiceKeys) {
      const p = path.join(mpDir, 'assets/voice', `${key}.m4a`);
      expect(fs.existsSync(p), `missing voice ${key}.m4a`).toBe(true);
      const sz = fs.statSync(p).size;
      expect(sz).toBeGreaterThan(500);
      expect(sz).toBeLessThan(200 * 1024);
    }

    const cardArts = [
      'joker_big.jpg',
      'joker_small.jpg',
      'joker_hat_big.png',
      'joker_hat_small.png',
      'suit_S.png',
      'suit_H.png',
      'suit_C.png',
      'suit_D.png',
      'court_j_red.jpg',
      'court_j_ink.jpg',
      'court_q_red.jpg',
      'court_q_ink.jpg',
      'court_k_red.jpg',
      'court_k_ink.jpg',
      'ace_S.png',
      'ace_H.png',
      'ace_C.png',
      'ace_D.png',
    ];
    for (const file of cardArts) {
      const p = path.join(mpDir, 'assets/cards', file);
      expect(fs.existsSync(p), `missing card art ${file}`).toBe(true);
      const sz = fs.statSync(p).size;
      expect(sz).toBeGreaterThan(1000);
      expect(sz).toBeLessThan(200 * 1024);
    }

    const mpEngine = require(path.join(mpDir, 'engine/index.js'));
    const cfEngine = require(path.join(rootDir, 'cloudfunctions/gameAction/engine/index.js'));
    const expectedFns = [
      'createDeck',
      'resolveValidPlays',
      'matchPlayOption',
      'getHints',
      'chooseAiMove',
      'startRound',
      'applyPlay',
      'applyPass',
      'applyAiOrTimeoutStep',
    ];
    for (const fn of expectedFns) {
      expect(typeof mpEngine[fn]).toBe('function');
      expect(typeof cfEngine[fn]).toBe('function');
    }
  });

  it('enforces WeChat WXML/WXS/CloudBase runtime invariants (Review C1, C3, C4, I7)', () => {
    // C3: No nested dot-path wx:key anywhere in miniprogram WXML
    const collectWxml = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collectWxml(full));
        else if (entry.name.endsWith('.wxml')) files.push(full);
      }
      return files;
    };
    for (const wxmlPath of collectWxml(mpDir)) {
      const content = fs.readFileSync(wxmlPath, 'utf8');
      expect(
        content,
        `nested dot-path wx:key found in ${path.relative(mpDir, wxmlPath)}`
      ).not.toMatch(/wx:key="[^"]+\.[^"]+"/);
      expect(
        content,
        `empty tap handler found in ${path.relative(mpDir, wxmlPath)}`
      ).not.toMatch(/(?:bind|catch)tap=""/);
    }

    // C1: cloudRoomService player_hands query/watch must include _openid predicate
    const cloudSvcSrc = fs.readFileSync(
      path.join(mpDir, 'services/cloudRoomService.ts'),
      'utf8'
    );
    expect(cloudSvcSrc).toContain('_openid: this.myOpenId');
    expect(cloudSvcSrc).toMatch(/collection\(['"]player_hands['"]\)[\s\S]*?\.where\(this\.getHandQueryFilter\(\)\)/);

    // C4: custom-nav pages account for WeChat menu button bounding rect
    for (const p of ['pages/home/index.ts', 'pages/table/index.ts']) {
      const src = fs.readFileSync(path.join(mpDir, p), 'utf8');
      expect(src, `${p} must query getMenuButtonBoundingClientRect`).toContain(
        'getMenuButtonBoundingClientRect'
      );
    }

    // I7: hand-fan uses dedicated onTouchCancel and fx-canvas guards async token
    const handWxml = fs.readFileSync(
      path.join(mpDir, 'components/hand-fan/index.wxml'),
      'utf8'
    );
    expect(handWxml).toContain('onTouchCancel');
    const fxTs = fs.readFileSync(
      path.join(mpDir, 'components/fx-canvas/index.ts'),
      'utf8'
    );
    expect(fxTs).toContain('_playToken');
  });
});
