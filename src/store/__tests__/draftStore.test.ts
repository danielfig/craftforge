import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { COLOR_PALETTES } from '../../assets/templates';
import type { StudioEditorPrefs, VoteDraft, WorkspaceScreenState } from '../../types';
import {
  MAX_RECENT_COLORS,
  RECENT_PALETTE_IDX,
  addRecentColor,
  clearStudioItemHistory,
  consumeLegacyStudioDraft,
  createBlankPixels,
  createDefaultStudioEditorPrefs,
  createDefaultWorkspaceScreenState,
  getWorkspaceDraftKey,
  loadRecentColors,
  loadStudioEditorPrefs,
  loadStudioItemHistory,
  loadWorkspaceScreenState,
  normalizeDraftPixels,
  normalizeHexColorValue,
  normalizeRecentColors,
  saveRecentColors,
  saveStudioEditorPrefs,
  saveStudioItemHistory,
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

  describe('pixel helpers', () => {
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
  });

  describe('studio editor prefs persistence', () => {
    it('saves, loads, overwrites, and isolates editor prefs per workspace', () => {
      const keyA = getWorkspaceDraftKey('REALMA', 'hash1', 'p1');
      const keyB = getWorkspaceDraftKey('REALMA', 'hash1', 'p2');

      expect(loadStudioEditorPrefs(keyA)).toEqual(createDefaultStudioEditorPrefs());

      const prefsA: StudioEditorPrefs = {
        version: 1,
        tool: 'fill',
        selectedPaletteIdx: 2,
        activeColor: '#ff0000',
        recentColors: ['#ff0000', '#00ff00'],
        mirrorMode: true,
        showGrid: false,
        updatedAt: 123456,
      };

      expect(saveStudioEditorPrefs(keyA, prefsA)).toBe(true);
      expect(loadStudioEditorPrefs(keyA)).toEqual(prefsA);
      expect(loadStudioEditorPrefs(keyB)).toEqual(createDefaultStudioEditorPrefs());

      // Overwrite
      expect(saveStudioEditorPrefs(keyA, { ...prefsA, tool: 'eraser', updatedAt: 999999 })).toBe(
        true
      );
      expect(loadStudioEditorPrefs(keyA).tool).toBe('eraser');
    });

    it('sanitizes corrupted JSON, invalid enums, and out-of-range fields and handles storage errors', () => {
      const key = 'REALM::p1';
      localStorage.setItem(`craftforge_studio_prefs_v1:${key}`, '{invalid-json');
      expect(loadStudioEditorPrefs(key)).toEqual(createDefaultStudioEditorPrefs());

      localStorage.setItem(`craftforge_studio_prefs_v1:${key}`, 'null');
      expect(loadStudioEditorPrefs(key)).toEqual(createDefaultStudioEditorPrefs());

      localStorage.setItem(
        `craftforge_studio_prefs_v1:${key}`,
        JSON.stringify({
          tool: 'laser',
          selectedPaletteIdx: 999,
          activeColor: 'not-hex',
          mirrorMode: 'yes',
          showGrid: 'not-bool',
          updatedAt: Number.POSITIVE_INFINITY,
        })
      );

      const loaded = loadStudioEditorPrefs(key);
      expect(loaded.tool).toBe('pencil');
      expect(loaded.selectedPaletteIdx).toBeGreaterThanOrEqual(0);
      expect(loaded.activeColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(loaded.mirrorMode).toBe(true);
      expect(loaded.showGrid).toBe(true);
      expect(loaded.updatedAt).toBe(0);

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(saveStudioEditorPrefs(key, createDefaultStudioEditorPrefs())).toBe(false);
    });
  });

  describe('per-item studio history persistence', () => {
    it('saves, loads, caps at 20 frames per stack and 5 most recent items, and clears cleanly', () => {
      const key = 'REALM::p1';
      expect(loadStudioItemHistory(key, 'missing')).toEqual({
        undoStack: [],
        redoStack: [],
        updatedAt: 0,
      });

      const makeFrames = (count: number) =>
        Array.from({ length: count }, (_, i) => {
          const frame = createBlankPixels();
          frame[0] = `#${String(i).padStart(6, '0')}`;
          return frame;
        });

      for (let i = 1; i <= 7; i++) {
        expect(
          saveStudioItemHistory(key, `item-${i}`, {
            undoStack: makeFrames(25),
            redoStack: makeFrames(22),
            updatedAt: i * 100,
          })
        ).toBe(true);
      }

      // Oldest 2 items pruned (max 5 items)
      expect(loadStudioItemHistory(key, 'item-1').undoStack).toHaveLength(0);
      expect(loadStudioItemHistory(key, 'item-2').undoStack).toHaveLength(0);

      // Newest items kept, stacks capped to last 20 frames
      const item7 = loadStudioItemHistory(key, 'item-7');
      expect(item7.undoStack).toHaveLength(20);
      expect(item7.undoStack[0][0]).toBe('#000005');
      expect(item7.undoStack[19][0]).toBe('#000024');
      expect(item7.redoStack).toHaveLength(20);
      expect(item7.redoStack[0][0]).toBe('#000002');

      // Clearing removes only the targeted item
      clearStudioItemHistory(key, 'item-7');
      expect(loadStudioItemHistory(key, 'item-7').undoStack).toHaveLength(0);
      expect(loadStudioItemHistory(key, 'item-6').undoStack).toHaveLength(20);
    });

    it('falls back to saving only the active item on storage quota error and swallows clear errors', () => {
      const key = 'REALM::p1';
      const frame = createBlankPixels();
      frame[0] = '#112233';
      saveStudioItemHistory(key, 'item-old', { undoStack: [frame], redoStack: [], updatedAt: 10 });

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

      expect(
        saveStudioItemHistory(key, 'item-new', { undoStack: [frame], redoStack: [], updatedAt: 20 })
      ).toBe(true);
      expect(calls).toBe(2);
      expect(loadStudioItemHistory(key, 'item-new').undoStack).toHaveLength(1);
      expect(loadStudioItemHistory(key, 'item-old').undoStack).toHaveLength(0);

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(
        saveStudioItemHistory(key, 'item-fail', { undoStack: [frame], redoStack: [], updatedAt: 30 })
      ).toBe(false);

      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      expect(() => clearStudioItemHistory(key, 'item-new')).not.toThrow();
    });
  });

  describe('legacy studio draft migration (consumeLegacyStudioDraft)', () => {
    it('migrates draftable legacy draft + tool prefs once and is strictly idempotent under StrictMode', () => {
      const key = 'REALM::p1';
      const pixels = createBlankPixels();
      pixels[3] = '#4de8e8';
      const legacyKey = `craftforge_studio_draft_v1:${key}`;

      localStorage.setItem(
        legacyKey,
        JSON.stringify({
          version: 1,
          pixels,
          name: 'Legacy Frost Blade',
          description: 'Old draft lore',
          category: 'weapon',
          rarity: 'epic',
          enchanted: true,
          tool: 'fill',
          selectedPaletteIdx: 1,
          activeColor: '#4de8e8',
          mirrorMode: true,
          showGrid: false,
          undoStack: [createBlankPixels()],
          redoStack: [pixels],
          updatedAt: 555,
        })
      );

      const migrated = consumeLegacyStudioDraft(key);
      expect(migrated).not.toBeNull();
      expect(migrated!.input).toEqual({
        pixels,
        name: 'Legacy Frost Blade',
        description: 'Old draft lore',
        category: 'weapon',
        rarity: 'epic',
        enchanted: true,
      });
      expect(migrated!.undoStack).toHaveLength(1);
      expect(migrated!.redoStack).toHaveLength(1);
      expect(migrated!.updatedAt).toBe(555);

      // Legacy key removed synchronously so second call returns null
      expect(localStorage.getItem(legacyKey)).toBeNull();
      expect(consumeLegacyStudioDraft(key)).toBeNull();

      // Tool prefs migrated
      const prefs = loadStudioEditorPrefs(key);
      expect(prefs.tool).toBe('fill');
      expect(prefs.mirrorMode).toBe(true);
      expect(prefs.showGrid).toBe(false);
    });

    it('drops blank or corrupted legacy drafts without creating an item', () => {
      const key = 'REALM::p2';
      const legacyKey = `craftforge_studio_draft_v1:${key}`;

      localStorage.setItem(
        legacyKey,
        JSON.stringify({
          version: 1,
          pixels: createBlankPixels(),
          name: '   ',
          description: '',
          category: 'armor',
          rarity: 'legendary',
          enchanted: false,
          tool: 'eraser',
        })
      );
      expect(consumeLegacyStudioDraft(key)).toBeNull();
      expect(localStorage.getItem(legacyKey)).toBeNull();
      expect(loadStudioEditorPrefs(key).tool).toBe('eraser');

      localStorage.setItem(legacyKey, '{broken-json');
      expect(consumeLegacyStudioDraft(key)).toBeNull();
      expect(localStorage.getItem(legacyKey)).toBeNull();
    });

    it('preserves legacy draft descriptions up to 440 chars and caps longer ones at 440', () => {
      const key = 'REALM::p3';
      const legacyKey = `craftforge_studio_draft_v1:${key}`;

      const longValidDesc = 'L'.repeat(350);
      localStorage.setItem(
        legacyKey,
        JSON.stringify({
          version: 1,
          pixels: createBlankPixels(),
          name: 'Lore Tome',
          description: longValidDesc,
          category: 'magic',
          rarity: 'epic',
          enchanted: false,
        })
      );
      const migratedValid = consumeLegacyStudioDraft(key);
      expect(migratedValid).not.toBeNull();
      expect(migratedValid!.input.description).toBe(longValidDesc);
      expect(migratedValid!.input.description).toHaveLength(350);

      localStorage.setItem(
        legacyKey,
        JSON.stringify({
          version: 1,
          pixels: createBlankPixels(),
          name: 'Overflow Tome',
          description: 'X'.repeat(500),
          category: 'magic',
          rarity: 'epic',
          enchanted: false,
        })
      );
      const migratedCapped = consumeLegacyStudioDraft(key);
      expect(migratedCapped).not.toBeNull();
      expect(migratedCapped!.input.description).toHaveLength(440);
    });
  });

  describe('workspace screen state persistence', () => {
    it('saves and loads valid workspace screen state including activeStudioItemId, player chest filters, and vote drafts', () => {
      const key = 'REALM::p1';
      expect(loadWorkspaceScreenState(key)).toEqual(createDefaultWorkspaceScreenState());

      const state: WorkspaceScreenState = {
        version: 1,
        activeTab: 'chest',
        activeStudioItemId: 'item-draft-99',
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

    it('defaults activeStudioItemId to null for older stored screen states and sanitizes corrupted data', () => {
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
      manyDrafts['empty-draft'] = { score: null, comment: '   ', updatedAt: 999999 };
      manyDrafts['comment-only'] = { score: null, comment: 'Thinking...', updatedAt: 999998 };

      localStorage.setItem(
        `craftforge_screen_state_v1:${key}`,
        JSON.stringify({
          activeTab: 'invalid',
          activeStudioItemId: '   ',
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
      expect(loaded.activeStudioItemId).toBeNull();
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

    it('persists recent colors per workspace, survives prefs reset, handles corrupt/quota storage, and clamps palette index to COLOR_PALETTES.length', () => {
      const keyA = 'REALM::p1';
      const keyB = 'REALM::p2';

      expect(loadRecentColors(keyA)).toEqual([]);
      saveRecentColors(keyA, ['#AA0000', '#00bb00']);
      expect(loadRecentColors(keyA)).toEqual(['#aa0000', '#00bb00']);
      expect(loadRecentColors(keyB)).toEqual([]);

      // Loaded even when no studio editor prefs exist
      expect(loadStudioEditorPrefs(keyA).recentColors).toEqual(['#aa0000', '#00bb00']);
      expect(loadStudioEditorPrefs(keyA).selectedPaletteIdx).toBe(RECENT_PALETTE_IDX);

      saveStudioEditorPrefs(keyA, {
        ...createDefaultStudioEditorPrefs(),
        selectedPaletteIdx: COLOR_PALETTES.length + 5,
        recentColors: ['#123456', '#abcdef'],
      });
      expect(loadStudioEditorPrefs(keyA).selectedPaletteIdx).toBe(COLOR_PALETTES.length);
      localStorage.removeItem(`craftforge_studio_prefs_v1:${keyA}`);
      expect(loadStudioEditorPrefs(keyA).recentColors).toEqual(['#123456', '#abcdef']);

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
