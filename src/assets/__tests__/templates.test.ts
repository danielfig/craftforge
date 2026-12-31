import { describe, it, expect } from 'vitest';
import type { ItemCategory } from '../../types';
import {
  ARMOR_TEMPLATES,
  BLANK_TEMPLATE,
  COLOR_PALETTES,
  CONSUMABLE_TEMPLATES,
  ITEM_TEMPLATES,
  MATERIAL_TEMPLATES,
  TOOL_TEMPLATES,
  WEAPON_TEMPLATES,
  parseSprite,
} from '../templates';
import { isTintable } from '../../utils/templateTint';

const VALID_CATEGORIES = new Set<ItemCategory>([
  'weapon',
  'tool',
  'armor',
  'potion',
  'food',
  'block',
  'magic',
  'mob',
]);

const HEX6_LOWER_RE = /^#[0-9a-f]{6}$/;

describe('templates & palettes', () => {
  describe('parseSprite', () => {
    const emptyRows = Array.from({ length: 16 }, () => '.'.repeat(16));

    it('parses valid 16x16 grids, lowercases hex colors, and handles transparent defaults & overrides', () => {
      const rows = [...emptyRows];
      rows[0] = 'AB .            ';
      rows[15] = '...............C';

      const pixels = parseSprite(rows, {
        A: '#FF00AA',
        B: '#00cc88',
        C: '',
      });
      expect(pixels).toHaveLength(256);
      expect(pixels[0]).toBe('#ff00aa');
      expect(pixels[1]).toBe('#00cc88');
      expect(pixels[2]).toBe('');
      expect(pixels[3]).toBe('');
      expect(pixels[255]).toBe('');

      // Explicit palette entry for '.' overrides transparent default
      const solidRows = Array.from({ length: 16 }, () => '.'.repeat(16));
      const solid = parseSprite(solidRows, { '.': '#123456' });
      expect(solid.every((p) => p === '#123456')).toBe(true);
    });

    it('throws descriptive errors for invalid dimensions, unknown symbols, or bad hex colors', () => {
      expect(() => parseSprite(emptyRows.slice(0, 15), {})).toThrow(/expected 16 rows/);

      const shortRow = [...emptyRows];
      shortRow[3] = '.....';
      expect(() => parseSprite(shortRow, {})).toThrow(/row 3 expected length 16/);

      const unknownSym = [...emptyRows];
      unknownSym[2] = '..X.............';
      expect(() => parseSprite(unknownSym, {})).toThrow(/unknown symbol "X" at \(2, 2\)/);

      expect(() => parseSprite(emptyRows, { A: '#fff' })).toThrow(/Invalid pixel color/);
      expect(() => parseSprite(emptyRows, { A: 'blue' })).toThrow(/Invalid pixel color/);
    });
  });

  describe('template catalog integrity', () => {
    it('exports BLANK_TEMPLATE and aggregates all category groups cleanly into ITEM_TEMPLATES', () => {
      expect(BLANK_TEMPLATE.id).toBe('blank');
      expect(BLANK_TEMPLATE.pixels).toHaveLength(256);
      expect(BLANK_TEMPLATE.pixels.every((p) => p === '')).toBe(true);

      const expectedList = [
        BLANK_TEMPLATE,
        ...WEAPON_TEMPLATES,
        ...TOOL_TEMPLATES,
        ...ARMOR_TEMPLATES,
        ...CONSUMABLE_TEMPLATES,
        ...MATERIAL_TEMPLATES,
      ];
      expect(ITEM_TEMPLATES).toEqual(expectedList);
      expect(WEAPON_TEMPLATES.length).toBeGreaterThanOrEqual(7);
      expect(TOOL_TEMPLATES.length).toBeGreaterThanOrEqual(10);
      expect(ARMOR_TEMPLATES.length).toBeGreaterThanOrEqual(5);
      expect(CONSUMABLE_TEMPLATES.length).toBeGreaterThanOrEqual(7);
      expect(MATERIAL_TEMPLATES.length).toBeGreaterThanOrEqual(11);
      expect(ITEM_TEMPLATES.length).toBe(41);
    });

    it('validates every template for unique id/name, valid category, 16x16 grid, and valid hex pixels', () => {
      const seenIds = new Set<string>();
      const seenNames = new Set<string>();

      for (const tpl of ITEM_TEMPLATES) {
        expect(tpl.id).toMatch(/^[a-z0-9-]+$/);
        expect(seenIds.has(tpl.id)).toBe(false);
        seenIds.add(tpl.id);

        expect(tpl.name.trim().length).toBeGreaterThan(0);
        expect(seenNames.has(tpl.name)).toBe(false);
        seenNames.add(tpl.name);

        expect(VALID_CATEGORIES.has(tpl.category)).toBe(true);
        expect(tpl.pixels).toHaveLength(256);

        let opaqueCount = 0;
        for (const px of tpl.pixels) {
          if (px !== '') {
            expect(px).toMatch(HEX6_LOWER_RE);
            opaqueCount++;
          }
        }

        if (tpl.id === 'blank') {
          expect(opaqueCount).toBe(0);
          expect(isTintable(tpl.pixels)).toBe(false);
        } else {
          expect(opaqueCount).toBeGreaterThan(10);
          expect(isTintable(tpl.pixels)).toBe(true);
        }
      }
    });

    it('verifies category alignment across template group exports', () => {
      for (const t of WEAPON_TEMPLATES) expect(t.category).toBe('weapon');
      for (const t of TOOL_TEMPLATES) expect(t.category).toBe('tool');
      for (const t of ARMOR_TEMPLATES) expect(t.category).toBe('armor');
      for (const t of CONSUMABLE_TEMPLATES) expect(['food', 'potion']).toContain(t.category);
      for (const t of MATERIAL_TEMPLATES) expect(['magic', 'block', 'mob']).toContain(t.category);
    });

    it('includes Diamond Spear and Bow with expected pixel art signatures (regressions 11759df & fea4de8)', () => {
      const spear = WEAPON_TEMPLATES.find((t) => t.id === 'diamond-spear');
      expect(spear).toBeDefined();
      expect(spear!.name).toBe('Diamond Spear');
      const spearColors = new Set(spear!.pixels.filter(Boolean));
      // Diamond head + oak shaft + leather/copper grip wrap
      expect(spearColors.has('#33ebcb')).toBe(true);
      expect(spearColors.has('#896727')).toBe(true);
      expect(spearColors.has('#ba5f34')).toBe(true);

      const bow = WEAPON_TEMPLATES.find((t) => t.id === 'bow');
      expect(bow).toBeDefined();
      const bowColors = new Set(bow!.pixels.filter(Boolean));
      // Oak bow limbs + taut bowstring
      expect(bowColors.has('#896727')).toBe(true);
      expect(bowColors.has('#444444')).toBe(true);
    });
  });

  describe('COLOR_PALETTES', () => {
    it('exports unique named palettes with 8 valid lowercase hex colors each', () => {
      expect(COLOR_PALETTES.length).toBeGreaterThanOrEqual(9);
      const names = new Set<string>();
      for (const palette of COLOR_PALETTES) {
        expect(palette.name.trim().length).toBeGreaterThan(0);
        expect(names.has(palette.name)).toBe(false);
        names.add(palette.name);

        expect(palette.colors).toHaveLength(8);
        for (const color of palette.colors) {
          expect(color).toMatch(HEX6_LOWER_RE);
        }
      }
    });
  });
});
