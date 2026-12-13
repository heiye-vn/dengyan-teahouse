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

  it('ships all 6 generated WAV sound effects and synced engine bundles', () => {
    for (const sfx of ['play.wav', 'pass.wav', 'draw.wav', 'bomb.wav', 'tick.wav', 'win.wav']) {
      const p = path.join(mpDir, 'assets/sfx', sfx);
      expect(fs.existsSync(p), `missing sfx ${sfx}`).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(100);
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
});
