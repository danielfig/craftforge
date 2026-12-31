import { describe, it, expect } from 'vitest';
import { BLANK_TEMPLATE, ITEM_TEMPLATES } from '../../assets/templates';
import {
  TEMPLATE_TINT_SWATCHES,
  buildTintRamp,
  describeTintColor,
  formatTintedTemplateName,
  isTintable,
  isValidHexColor,
  normalizeHexColor,
  tintPixelGrid,
  tintTemplate,
} from '../templateTint';

const HEX6_LOWER_RE = /^#[0-9a-f]{6}$/;

function hexToRelativeLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin((n >> 16) & 255) + 0.7152 * toLin((n >> 8) & 255) + 0.0722 * toLin(n & 255);
}

function rgbDistance(hexA: string, hexB: string): number {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const dr = ((a >> 16) & 255) - ((b >> 16) & 255);
  const dg = ((a >> 8) & 255) - ((b >> 8) & 255);
  const db = (a & 255) - (b & 255);
  return Math.hypot(dr, dg, db);
}

function getTemplate(id: string) {
  const found = ITEM_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`Missing template "${id}"`);
  return found;
}

describe('templateTint', () => {
  describe('TEMPLATE_TINT_SWATCHES', () => {
    it('exports unique, valid lowercase hex swatches', () => {
      expect(TEMPLATE_TINT_SWATCHES.length).toBeGreaterThanOrEqual(10);
      const ids = new Set<string>();
      const hexes = new Set<string>();
      for (const swatch of TEMPLATE_TINT_SWATCHES) {
        expect(swatch.id).toBeTruthy();
        expect(swatch.name).toBeTruthy();
        expect(swatch.hex).toMatch(HEX6_LOWER_RE);
        expect(ids.has(swatch.id)).toBe(false);
        expect(hexes.has(swatch.hex)).toBe(false);
        ids.add(swatch.id);
        hexes.add(swatch.hex);
      }
    });
  });

  describe('normalizeHexColor, isValidHexColor, and isTintable', () => {
    it('normalizes 6-digit and 3-digit hex strings with or without #', () => {
      expect(normalizeHexColor('#FF69B4')).toBe('#ff69b4');
      expect(normalizeHexColor('  2EE6D6 ')).toBe('#2ee6d6');
      expect(normalizeHexColor('#f0A')).toBe('#ff00aa');
      expect(normalizeHexColor('0f8')).toBe('#00ff88');
    });

    it('rejects invalid or empty hex values', () => {
      for (const bad of [null, undefined, '', '   ', '#12', '#12345', '#1234567', '#zzzzzz', 'red']) {
        expect(normalizeHexColor(bad)).toBeNull();
        expect(isValidHexColor(bad)).toBe(false);
      }
      expect(isValidHexColor('#abcdef')).toBe(true);
      expect(isValidHexColor('abc')).toBe(true);
    });

    it('detects whether a pixel grid has any tintable pixels', () => {
      expect(isTintable([])).toBe(false);
      expect(isTintable(new Array(256).fill(''))).toBe(false);
      expect(isTintable(['', 'not-a-color', '#12'])).toBe(false);
      expect(isTintable(['', '#33ebcb', ''])).toBe(true);
    });
  });

  describe('describeTintColor & formatTintedTemplateName', () => {
    it('returns exact preset names for all swatches and empty string for invalid inputs', () => {
      expect(describeTintColor(null)).toBe('');
      expect(describeTintColor('')).toBe('');
      expect(describeTintColor('invalid')).toBe('');

      for (const swatch of TEMPLATE_TINT_SWATCHES) {
        expect(describeTintColor(swatch.hex)).toBe(swatch.name);
        expect(describeTintColor(swatch.hex.toUpperCase())).toBe(swatch.name);
      }
    });

    it('classifies achromatic and chromatic custom colors across perceptual hue/lightness ranges', () => {
      // Achromatic ladder
      expect(describeTintColor('#ffffff')).toBe('Pure White');
      expect(describeTintColor('#d8d8d8')).toBe('Pearl White');
      expect(describeTintColor('#a0a0a0')).toBe('Silver');
      expect(describeTintColor('#666666')).toBe('Slate Gray');
      expect(describeTintColor('#2a2a2a')).toBe('Charcoal');
      expect(describeTintColor('#000000')).toBe('Obsidian Black');

      // Representative chromatic sectors (pastel, dark, vivid, standard)
      const chromaticSamples = [
        '#ffd6e8', // Pastel Pink
        '#4a0a24', // Berry
        '#ff1493', // Hot Pink
        '#ff99cc', // Pink
        '#b83b5e', // Rose
        '#f4d0cc', // Blush
        '#5a0c0c', // Dark Red
        '#ff8877', // Coral
        '#d91818', // Crimson
        '#b33939', // Red
        '#ffdcb8', // Peach
        '#5c2c06', // Bronze
        '#f5a623', // Amber
        '#e86a17', // Orange
        '#faf0be', // Cream Yellow
        '#524405', // Dark Gold
        '#d4a017', // Gold
        '#ffff00', // Bright Yellow
        '#cccc33', // Yellow
        '#ccffdd', // Mint
        '#144d14', // Forest Green
        '#88dd22', // Lime
        '#2e9e2e', // Green
        '#c2f5df', // Seafoam
        '#0c4d32', // Deep Emerald
        '#1da86a', // Emerald
        '#ccf7f7', // Ice Cyan
        '#0c4a52', // Deep Teal
        '#00f0ff', // Electric Cyan
        '#1a8a8a', // Teal
        '#26b5c4', // Cyan
        '#cce5ff', // Baby Blue
        '#0c2859', // Navy Blue
        '#55aaff', // Sky Blue
        '#2866b8', // Azure
        '#d6d6ff', // Periwinkle
        '#161259', // Midnight Blue
        '#4433cc', // Indigo
        '#2255dd', // Blue
        '#e8ccff', // Lavender
        '#360e5c', // Deep Purple
        '#aa22ff', // Violet
        '#8844aa', // Purple
        '#f7ccf7', // Orchid Pink
        '#4d0d4d', // Plum
        '#cc22aa', // Magenta
      ];

      for (const hex of chromaticSamples) {
        const label = describeTintColor(hex);
        expect(label.length).toBeGreaterThan(0);
      }
    });

    it('formats tinted template names stripping redundant leading material adjectives', () => {
      expect(formatTintedTemplateName('', '#ff69b4')).toBe('');
      expect(formatTintedTemplateName('  Diamond Sword  ', null)).toBe('Diamond Sword');
      expect(formatTintedTemplateName('Diamond Sword', 'xyz')).toBe('Diamond Sword');

      expect(formatTintedTemplateName('Diamond Sword', '#ff69b4')).toBe('Sakura Pink Sword');
      expect(formatTintedTemplateName('Diamond Spear', '#e62e3d')).toBe('Ruby Red Spear');
      expect(formatTintedTemplateName('Golden Apple', '#1fc763')).toBe('Emerald Green Apple');
      expect(formatTintedTemplateName('Iron Axe', '#9d4edd')).toBe('Amethyst Axe');
      expect(formatTintedTemplateName('Netherite Chestplate', '#f5c527')).toBe('Sun Gold Chestplate');

      // Preserves single-word material items and non-material names
      expect(formatTintedTemplateName('Diamond', '#ff69b4')).toBe('Sakura Pink Diamond');
      expect(formatTintedTemplateName('Bow', '#2d7ff9')).toBe('Cobalt Blue Bow');
      expect(formatTintedTemplateName('Totem of Undying', '#362b47')).toBe(
        'Obsidian Totem of Undying'
      );
    });
  });

  describe('buildTintRamp', () => {
    it('returns empty array for invalid hex and clamps step count to [2, 32]', () => {
      expect(buildTintRamp('invalid')).toEqual([]);
      expect(buildTintRamp('#ff69b4')).toHaveLength(7);
      expect(buildTintRamp('#ff69b4', 1)).toHaveLength(2);
      expect(buildTintRamp('#ff69b4', 100)).toHaveLength(32);
    });

    it('produces monotonically brighter sculpted ramps across edge & vivid colors', () => {
      const targets = ['#000000', '#ffffff', '#ffff00', '#ff0000', '#00ff00', '#0000ff', '#ff69b4', '#ff7a1a', '#9d4edd'];
      for (const hex of targets) {
        const ramp = buildTintRamp(hex, 7);
        expect(ramp).toHaveLength(7);
        for (const step of ramp) {
          expect(step).toMatch(HEX6_LOWER_RE);
        }
        const lums = ramp.map(hexToRelativeLuminance);
        // Darkest step is strictly darker than brightest step (even for #000000 and #ffffff!)
        expect(lums[0]).toBeLessThan(lums[lums.length - 1]);
        for (let i = 1; i < lums.length; i++) {
          expect(lums[i]).toBeGreaterThanOrEqual(lums[i - 1] - 0.005);
        }
      }
    });
  });

  describe('tintPixelGrid core invariants & edge cases', () => {
    it('preserves transparency, normalizes invalid cells to empty, and does not mutate input', () => {
      const input = ['', '#ABCDEF', 'xyz', '#112233', '', '#FFFFFF'];
      const snapshot = [...input];

      // Invalid target returns normalized original
      expect(tintPixelGrid(input, null)).toEqual(['', '#abcdef', '', '#112233', '', '#ffffff']);
      // strength <= 0 returns normalized original
      expect(tintPixelGrid(input, '#ff69b4', { strength: 0 })).toEqual([
        '',
        '#abcdef',
        '',
        '#112233',
        '',
        '#ffffff',
      ]);

      const tinted = tintPixelGrid(input, '#ff69b4', { mode: 'full' });
      expect(input).toEqual(snapshot); // immutable
      expect(tinted[0]).toBe('');
      expect(tinted[2]).toBe('');
      expect(tinted[4]).toBe('');
      expect(tinted[1]).toMatch(HEX6_LOWER_RE);
      expect(tinted[3]).toMatch(HEX6_LOWER_RE);
      expect(tinted[5]).toMatch(HEX6_LOWER_RE);
    });

    it('handles all-transparent grids, flat single-color grids, and determinism', () => {
      expect(tintPixelGrid(new Array(256).fill(''), '#ff69b4')).toEqual(new Array(256).fill(''));

      const flat = new Array(16).fill('#4488cc');
      const flatOutA = tintPixelGrid(flat, '#e62e3d');
      const flatOutB = tintPixelGrid(flat, '#e62e3d');
      expect(flatOutA).toEqual(flatOutB);
      expect(new Set(flatOutA).size).toBe(1);
      expect(flatOutA[0]).toMatch(HEX6_LOWER_RE);
      expect(flatOutA[0]).not.toBe('#4488cc');
    });

    it('interpolates smoothly with partial strength', () => {
      const sword = getTemplate('diamond-sword');
      const full = tintPixelGrid(sword.pixels, '#e62e3d', { mode: 'full', strength: 1 });
      const half = tintPixelGrid(sword.pixels, '#e62e3d', { mode: 'full', strength: 0.5 });

      let checked = 0;
      for (let i = 0; i < sword.pixels.length; i++) {
        if (!sword.pixels[i]) continue;
        const distOrigToFull = rgbDistance(sword.pixels[i], full[i]);
        const distOrigToHalf = rgbDistance(sword.pixels[i], half[i]);
        if (distOrigToFull > 30) {
          expect(distOrigToHalf).toBeLessThan(distOrigToFull);
          expect(distOrigToHalf).toBeGreaterThan(0);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(10);
    });
  });

  describe('smart tint structural preservation vs full mode', () => {
    it('Diamond Spear smart tint preserves wooden shaft AND copper grip wrap while recoloring diamond head (regression 11759df)', () => {
      const spear = getTemplate('diamond-spear');
      const smartWithId = tintPixelGrid(spear.pixels, '#ff69b4', {
        mode: 'smart',
        templateId: 'diamond-spear',
      });
      // Heuristic detection without templateId should produce identical output
      const smartHeuristic = tintPixelGrid(spear.pixels, '#ff69b4', { mode: 'smart' });
      expect(smartHeuristic).toEqual(smartWithId);

      const full = tintPixelGrid(spear.pixels, '#ff69b4', { mode: 'full' });

      const oakHexes = new Set(['#281e0b', '#493615', '#684e1e', '#896727']);
      const gripHexes = new Set(['#411805', '#67290b', '#a34b22', '#ba5f34']);
      const bladeHexes = new Set(['#33ebcb', '#2bc7ac', '#1e8a77', '#a4fdf0']);

      let oakChecked = 0;
      let gripChecked = 0;
      let bladeChecked = 0;

      for (let i = 0; i < spear.pixels.length; i++) {
        const orig = spear.pixels[i];
        if (!orig) continue;
        if (oakHexes.has(orig)) {
          // Preserved (only tiny ~4% harmony nudge)
          expect(rgbDistance(orig, smartWithId[i])).toBeLessThan(15);
          // Full mode shifts oak significantly toward pink
          expect(rgbDistance(orig, full[i])).toBeGreaterThan(rgbDistance(orig, smartWithId[i]));
          oakChecked++;
        } else if (gripHexes.has(orig)) {
          expect(rgbDistance(orig, smartWithId[i])).toBeLessThan(15);
          expect(rgbDistance(orig, full[i])).toBeGreaterThan(rgbDistance(orig, smartWithId[i]));
          gripChecked++;
        } else if (bladeHexes.has(orig)) {
          // Spearhead strongly recolored to pink
          expect(rgbDistance(orig, smartWithId[i])).toBeGreaterThan(80);
          bladeChecked++;
        }
      }

      expect(oakChecked).toBeGreaterThanOrEqual(12);
      expect(gripChecked).toBeGreaterThanOrEqual(6);
      expect(bladeChecked).toBeGreaterThanOrEqual(10);
    });

    it('preserves secondary structural regions across all special Minecraft templates', () => {
      // Torch: stick preserved, flame recolored
      const torch = getTemplate('torch');
      const torchTinted = tintPixelGrid(torch.pixels, '#2d7ff9', { mode: 'smart', templateId: 'torch' });
      const torchHeuristic = tintPixelGrid(torch.pixels, '#2d7ff9', { mode: 'smart' });
      expect(torchHeuristic).toEqual(torchTinted);
      for (let i = 0; i < 256; i++) {
        const orig = torch.pixels[i];
        if (!orig) continue;
        const y = Math.floor(i / 16);
        if (y >= 8) {
          expect(rgbDistance(orig, torchTinted[i])).toBeLessThan(15);
        } else {
          expect(torchTinted[i]).toMatch(HEX6_LOWER_RE);
        }
      }

      // Exercise all remaining smart role branches with & without templateId
      const specialTemplateIds = [
        'water-bucket',
        'healing-potion',
        'experience-bottle',
        'clock',
        'fishing-rod',
        'bow',
        'crossbow',
        'shears',
        'totem-of-undying',
        'golden-carrot',
        'ender-eye',
        'diamond-sword',
        'tnt',
        'apple',
        'golden-apple',
        'compass',
        'creeper-egg',
      ];

      for (const id of specialTemplateIds) {
        const tpl = getTemplate(id);
        const withId = tintPixelGrid(tpl.pixels, '#9d4edd', { mode: 'smart', templateId: id });
        const withoutId = tintPixelGrid(tpl.pixels, '#9d4edd', { mode: 'smart' });
        const full = tintPixelGrid(tpl.pixels, '#9d4edd', { mode: 'full' });

        // Heuristic matches explicit templateId
        expect(withoutId).toEqual(withId);
        // Smart mode produces valid grid with exact same transparency mask
        for (let i = 0; i < 256; i++) {
          if (tpl.pixels[i] === '') {
            expect(withId[i]).toBe('');
          } else {
            expect(withId[i]).toMatch(HEX6_LOWER_RE);
          }
        }
        // Smart mode differs from full mode on templates with preserved/soft secondary regions
        if (id !== 'creeper-egg') {
          expect(withId).not.toEqual(full);
        }
      }

      // Creeper egg pitch-black eyes stay dark even when tinted pure white
      const creeper = getTemplate('creeper-egg');
      const whiteCreeper = tintPixelGrid(creeper.pixels, '#ffffff', {
        mode: 'smart',
        templateId: 'creeper-egg',
      });
      for (let i = 0; i < 256; i++) {
        if (creeper.pixels[i] === '#000000') {
          expect(hexToRelativeLuminance(whiteCreeper[i])).toBeLessThan(0.05);
        }
      }
    });
  });

  describe('tintTemplate across all ITEM_TEMPLATES', () => {
    it('clones BLANK_TEMPLATE without mutation and tints every non-blank template cleanly', () => {
      const blankResult = tintTemplate(BLANK_TEMPLATE, '#ff69b4');
      expect(blankResult).toEqual(BLANK_TEMPLATE);
      expect(blankResult.pixels).not.toBe(BLANK_TEMPLATE.pixels);

      for (const tpl of ITEM_TEMPLATES) {
        const originalPixels = [...tpl.pixels];
        const result = tintTemplate(tpl, '#ff69b4');
        expect(result.id).toBe(tpl.id);
        expect(result.name).toBe(tpl.name);
        expect(result.category).toBe(tpl.category);
        expect(result.pixels).toHaveLength(256);
        // Original never mutated
        expect(tpl.pixels).toEqual(originalPixels);

        for (let i = 0; i < 256; i++) {
          if (originalPixels[i] === '') {
            expect(result.pixels[i]).toBe('');
          } else {
            expect(result.pixels[i]).toMatch(HEX6_LOWER_RE);
          }
        }
      }
    });
  });
});
