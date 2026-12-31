import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { COLOR_PALETTES } from '../../assets/templates';
import type { StudioDraft, VoteDraft, WorkspaceScreenState } from '../../types';
import {
  MAX_RECENT_COLORS,
  RECENT_PALETTE_IDX,
  addRecentColor,
  clearStudioDraft,
  createBlankPixels,
  createDefaultStudioDraft,
  createDefaultWorkspaceScreenState,
  getWorkspaceDraftKey,
  hasStudioDraftContent,
  loadRecentColors,
  loadStudioDraft,
  loadWorkspaceScreenState,
  normalizeDraftPixels,
  normalizeHexColorValue,
  normalizeRecentColors,
  saveRecentColors,
  saveStudioDraft,
  saveWorkspaceScreenState,
} from '../draftStore';

describe('draftStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getWorkspaceDraftKey', () => {
    it('builds scoped keys per realm, optional hash, and player', () => {
      expect(getWorkspaceDraftKey('  dragon-keep ', 'abc123', ' p1 ')).toBe(
        'DRAGON-KEEP__abc123::p1'
      );
      expect(getWorkspaceDraftKey('dragonkeep', undefined, 'p2')).toBe('DRAGONKEEP::p2');
      expect(getWorkspaceDraftKey('   ', '  ', 'p1')).toBe('FAMILY-CRAFT::p1');
    });
  });

  describe('pixel & draft helpers', () => {
    it('createBlankPixels creates a fresh 256-cell transparent grid', () => {
      const a = createBlankPixels();
      const b = createBlankPixels();
      expect(a).toHaveLength(256);
      expect(a.every((c) => c === '')).toBe(true);
      expect(a).not.toBe(b);
    });

    it('normalizeDraftPixels validates hex colors, pads short arrays, and truncates long arrays', () => {
      expect(normalizeDraftPixels(null)).toEqual(createBlankPixels());
      expect(normalizeDraftPixels('not-an-array')).toEqual(createBlankPixels());

      const short = normalizeDraftPixels(['#ff00aa', '#ABC123', 'invalid', '#fff', 42, '']);
      expect(short).toHaveLength(256);
      expect(short[0]).toBe('#ff00aa');
      expect(short[1]).toBe('#ABC123');
      expect(short[2]).toBe('');
      expect(short[3]).toBe('');
      expect(short[4]).toBe('');
      expect(short[5]).toBe('');
      expect(short[255]).toBe('');

      const longInput = Array.from({ length: 300 }, () => '#112233');
      const normalizedLong = normalizeDraftPixels(longInput);
      expect(normalizedLong).toHaveLength(256);
      expect(normalizedLong[255]).toBe('#112233');
    });

    it('hasStudioDraftContent detects pixels, name, description, or enchantment', () => {
      const blank = createDefaultStudioDraft();
      expect(hasStudioDraftContent(blank)).toBe(false);
      expect(hasStudioDraftContent({ ...blank, name: '   ', description: '\t\n' })).toBe(false);

      const withPixel = { ...blank, pixels: ['#123456', ...blank.pixels.slice(1)] };
      expect(hasStudioDraftContent(withPixel)).toBe(true);
      expect(hasStudioDraftContent({ ...blank, name: 'Ruby Blade' })).toBe(true);
      expect(hasStudioDraftContent({ ...blank, description: 'Glows in the dark' })).toBe(true);
      expect(hasStudioDraftContent({ ...blank, enchanted: true })).toBe(true);
    });
  });

  describe('studio draft persistence', () => {
    it('saves, loads, overwrites, isolates per workspace, and clears studio drafts', () => {
      const keyA = getWorkspaceDraftKey('REALMA', 'hash1', 'p1');
      const keyB = getWorkspaceDraftKey('REALMA', 'hash1', 'p2');

      expect(loadStudioDraft(keyA)).toEqual(createDefaultStudioDraft());

      const pixels = createBlankPixels();
      pixels[0] = '#4de8e8';
      pixels[255] = '#ff0000';

      const draftA: StudioDraft = {
        ...createDefaultStudioDraft(),
        pixels,
        name: 'Frost Spear',
        description: 'Chills enemies on hit.',
        category: 'weapon',
        rarity: 'legendary',
        enchanted: true,
        tool: 'fill',
        selectedPaletteIdx: 2,
        activeColor: '#ff0000',
        mirrorMode: true,
        showGrid: false,
        undoStack: [createBlankPixels()],
        redoStack: [pixels],
        updatedAt: 123456,
      };

      expect(saveStudioDraft(keyA, draftA)).toBe(true);
      expect(loadStudioDraft(keyA)).toEqual(draftA);
      // Isolated from keyB
      expect(loadStudioDraft(keyB)).toEqual(createDefaultStudioDraft());

      // Overwrite existing draft
      const updated = { ...draftA, name: 'Frost Spear v2', updatedAt: 999999 };
      expect(saveStudioDraft(keyA, updated)).toBe(true);
      expect(loadStudioDraft(keyA).name).toBe('Frost Spear v2');

      // Clear draft
      clearStudioDraft(keyA);
      expect(loadStudioDraft(keyA)).toEqual(createDefaultStudioDraft());
    });

    it('sanitizes corrupted JSON, invalid enums, out-of-range fields, and oversized history/text', () => {
      const key = 'REALM::p1';
      localStorage.setItem(`craftforge_studio_draft_v1:${key}`, '{invalid-json');
      expect(loadStudioDraft(key)).toEqual(createDefaultStudioDraft());

      localStorage.setItem(`craftforge_studio_draft_v1:${key}`, 'null');
      expect(loadStudioDraft(key)).toEqual(createDefaultStudioDraft());

      const hugeHistory = Array.from({ length: 30 }, (_, i) => {
        const frame = createBlankPixels();
        frame[0] = `#${String(i).padStart(6, '0')}`;
        return frame;
      });

      localStorage.setItem(
        `craftforge_studio_draft_v1:${key}`,
        JSON.stringify({
          pixels: ['#abcdef'],
          name: 'A'.repeat(100),
          description: 'B'.repeat(400),
          category: 'not-a-category',
          rarity: 'mythic',
          enchanted: 1,
          tool: 'laser',
          selectedPaletteIdx: 999,
          activeColor: 'not-hex',
          mirrorMode: 'yes',
          showGrid: 'not-bool',
          undoStack: [...hugeHistory, 'invalid-frame'],
          redoStack: 'not-array',
          updatedAt: Number.POSITIVE_INFINITY,
        })
      );

      const loaded = loadStudioDraft(key);
      expect(loaded.name).toHaveLength(40);
      expect(loaded.description).toHaveLength(220);
      expect(loaded.category).toBe('weapon');
      expect(loaded.rarity).toBe('rare');
      expect(loaded.tool).toBe('pencil');
      expect(loaded.enchanted).toBe(true);
      expect(loaded.mirrorMode).toBe(true);
      expect(loaded.showGrid).toBe(true);
      expect(loaded.activeColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(loaded.selectedPaletteIdx).toBeGreaterThanOrEqual(0);
      expect(loaded.undoStack).toHaveLength(20);
      expect(loaded.undoStack[0][0]).toBe('#000010');
      expect(loaded.undoStack[19][0]).toBe('#000029');
      expect(loaded.redoStack).toEqual([]);
      expect(loaded.updatedAt).toBe(0);
    });

    it('falls back to saving without undo/redo history on storage quota error, and returns false if both fail', () => {
      const key = 'REALM::p1';
      const draft: StudioDraft = {
        ...createDefaultStudioDraft(),
        name: 'Quota Item',
        undoStack: [createBlankPixels(), createBlankPixels()],
        redoStack: [createBlankPixels()],
      };

      const originalSetItem = Storage.prototype.setItem;
      let calls = 0;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        k: string,
        v: string
      ) {
        calls++;
        if (calls === 1) {
          throw new Error('QuotaExceededError');
        }
        originalSetItem.call(this, k, v);
      });

      expect(saveStudioDraft(key, draft)).toBe(true);
      expect(calls).toBe(2);
      const loaded = loadStudioDraft(key);
      expect(loaded.name).toBe('Quota Item');
      expect(loaded.undoStack).toEqual([]);
      expect(loaded.redoStack).toEqual([]);

      // Both attempts throw -> returns false
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(saveStudioDraft(key, draft)).toBe(false);

      // clearStudioDraft swallows storage error
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      expect(() => clearStudioDraft(key)).not.toThrow();
    });
  });

  describe('workspace screen state persistence', () => {
    it('saves and loads valid workspace screen state including player chest filters and vote drafts', () => {
      const key = 'REALM::p1';
      expect(loadWorkspaceScreenState(key)).toEqual(createDefaultWorkspaceScreenState());

      const state: WorkspaceScreenState = {
        version: 1,
        activeTab: 'chest',
        inboxFilter: 'voted',
        inboxSelectedItemId: 'item-42',
        chestFilter: 'player:p2',
        chestSort: 'highest',
        voteDrafts: {
          'item-42': { score: 9, comment: 'Awesome design!', updatedAt: 1000 },
        },
        updatedAt: 2000,
      };

      saveWorkspaceScreenState(key, state);
      expect(loadWorkspaceScreenState(key)).toEqual(state);
    });

    it('sanitizes corrupted JSON, invalid filters/tabs, invalid vote drafts, and prunes to 50 newest drafts', () => {
      const key = 'REALM::p1';
      localStorage.setItem(`craftforge_screen_state_v1:${key}`, 'bad-json');
      expect(loadWorkspaceScreenState(key)).toEqual(createDefaultWorkspaceScreenState());

      localStorage.setItem(`craftforge_screen_state_v1:${key}`, '42');
      expect(loadWorkspaceScreenState(key)).toEqual(createDefaultWorkspaceScreenState());

      const manyDrafts: Record<string, VoteDraft> = {};
      for (let i = 0; i < 60; i++) {
        manyDrafts[`item-${i}`] = {
          score: i === 59 ? 15.6 : i % 11,
          comment: i === 59 ? 'C'.repeat(200) : `Note ${i}`,
          updatedAt: i * 100,
        };
      }
      // Empty draft (null score and blank comment) should be dropped
      manyDrafts['empty-draft'] = { score: null, comment: '   ', updatedAt: 999999 };
      // Comment-only draft should be kept
      manyDrafts['comment-only'] = { score: null, comment: 'Thinking...', updatedAt: 999998 };

      localStorage.setItem(
        `craftforge_screen_state_v1:${key}`,
        JSON.stringify({
          activeTab: 'invalid',
          inboxFilter: 'unknown',
          inboxSelectedItemId: '   ',
          chestFilter: 'player:   ',
          chestSort: 'random',
          voteDrafts: {
            ...manyDrafts,
            '   ': { score: 5, comment: 'blank key', updatedAt: 999999 },
            badObj: null,
          },
          updatedAt: Number.NaN,
        })
      );

      const loaded = loadWorkspaceScreenState(key);
      expect(loaded.activeTab).toBe('studio');
      expect(loaded.inboxFilter).toBeUndefined();
      expect(loaded.inboxSelectedItemId).toBeNull();
      expect(loaded.chestFilter).toBe('all');
      expect(loaded.chestSort).toBe('newest');
      expect(loaded.updatedAt).toBe(0);

      const keys = Object.keys(loaded.voteDrafts);
      expect(keys).toHaveLength(50);
      expect(loaded.voteDrafts['empty-draft']).toBeUndefined();
      expect(loaded.voteDrafts['comment-only']).toEqual({
        score: null,
        comment: 'Thinking...',
        updatedAt: 999998,
      });
      expect(loaded.voteDrafts['item-59']).toEqual({
        score: 10,
        comment: 'C'.repeat(120),
        updatedAt: 5900,
      });
      // Oldest drafts pruned
      expect(loaded.voteDrafts['item-0']).toBeUndefined();
    });

    it('handles saveWorkspaceScreenState storage errors silently', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(() =>
        saveWorkspaceScreenState('REALM::p1', createDefaultWorkspaceScreenState())
      ).not.toThrow();
    });
  });

  describe('recent colors helpers & persistence', () => {
    it('normalizes valid hex colors, deduplicates case-insensitively, and caps at MAX_RECENT_COLORS (8)', () => {
      expect(MAX_RECENT_COLORS).toBe(8);
      expect(RECENT_PALETTE_IDX).toBe(0);
      expect(normalizeHexColorValue('  #AABBCC ')).toBe('#aabbcc');
      expect(normalizeHexColorValue('#fff')).toBeNull();
      expect(normalizeHexColorValue(123)).toBeNull();

      expect(normalizeRecentColors('not-an-array')).toEqual([]);
      expect(
        normalizeRecentColors([
          '#FF0000',
          '#00ff00',
          '#ff0000',
          'invalid',
          '#0000ff',
          '#111111',
          '#222222',
          '#333333',
          '#444444',
          '#555555',
          '#666666',
        ])
      ).toEqual([
        '#ff0000',
        '#00ff00',
        '#0000ff',
        '#111111',
        '#222222',
        '#333333',
        '#444444',
        '#555555',
      ]);
    });

    it('adds recent colors newest-first, promotes duplicates, avoids churn when already first, and evicts oldest past 8', () => {
      let colors: string[] = [];
      const palette = [
        '#111111',
        '#222222',
        '#333333',
        '#444444',
        '#555555',
        '#666666',
        '#777777',
        '#888888',
      ];
      for (const hex of palette) {
        colors = addRecentColor(colors, hex);
      }
      expect(colors).toEqual([
        '#888888',
        '#777777',
        '#666666',
        '#555555',
        '#444444',
        '#333333',
        '#222222',
        '#111111',
      ]);

      // Adding the same first color returns the exact same reference
      expect(addRecentColor(colors, '#888888')).toBe(colors);
      // Invalid color returns the exact same reference
      expect(addRecentColor(colors, 'not-a-color')).toBe(colors);

      // Re-picking an older color promotes it to slot 0 without duplicating
      const promoted = addRecentColor(colors, '#333333');
      expect(promoted).toEqual([
        '#333333',
        '#888888',
        '#777777',
        '#666666',
        '#555555',
        '#444444',
        '#222222',
        '#111111',
      ]);

      // Picking a 9th distinct color evicts the oldest (#111111)
      const evicted = addRecentColor(promoted, '#999999');
      expect(evicted).toHaveLength(8);
      expect(evicted[0]).toBe('#999999');
      expect(evicted).not.toContain('#111111');
    });

    it('persists recent colors per workspace, survives clearStudioDraft, handles corrupt/quota storage, and clamps palette index to COLOR_PALETTES.length', () => {
      const keyA = 'REALM::p1';
      const keyB = 'REALM::p2';

      expect(loadRecentColors(keyA)).toEqual([]);
      saveRecentColors(keyA, ['#AA0000', '#00bb00']);
      expect(loadRecentColors(keyA)).toEqual(['#aa0000', '#00bb00']);
      expect(loadRecentColors(keyB)).toEqual([]);

      // Loaded even when no studio draft exists or after clearStudioDraft
      expect(loadStudioDraft(keyA).recentColors).toEqual(['#aa0000', '#00bb00']);
      expect(loadStudioDraft(keyA).selectedPaletteIdx).toBe(RECENT_PALETTE_IDX);

      saveStudioDraft(keyA, {
        ...createDefaultStudioDraft(),
        selectedPaletteIdx: COLOR_PALETTES.length + 5,
        recentColors: ['#123456', '#abcdef'],
      });
      expect(loadStudioDraft(keyA).selectedPaletteIdx).toBe(COLOR_PALETTES.length);
      clearStudioDraft(keyA);
      expect(loadStudioDraft(keyA).recentColors).toEqual(['#123456', '#abcdef']);

      // Corrupted recent colors JSON falls back cleanly
      localStorage.setItem(`craftforge_recent_colors_v1:${keyB}`, '{bad');
      expect(loadRecentColors(keyB)).toEqual([]);

      // Storage write errors are swallowed silently
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(() => saveRecentColors(keyA, ['#ffffff'])).not.toThrow();
    });
  });
});
