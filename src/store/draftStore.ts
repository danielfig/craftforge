import {
  ActiveTab,
  ChestFilterMode,
  ChestSortMode,
  CraftItemInput,
  DrawTool,
  InboxQueueFilter,
  ItemCategory,
  ItemRarity,
  PlayerId,
  StudioEditorPrefs,
  StudioItemHistory,
  VoteDraft,
  WorkspaceScreenState,
} from '../types';
import { COLOR_PALETTES } from '../assets/templates';
import {
  DEFAULT_ITEM_CATEGORY,
  DEFAULT_ITEM_RARITY,
  ITEM_DESCRIPTION_MAX,
  hasDraftableItemContent,
  sanitizeRealmCode,
} from './itemStore';

const LEGACY_STUDIO_DRAFT_PREFIX = 'craftforge_studio_draft_v1:';
const STUDIO_PREFS_PREFIX = 'craftforge_studio_prefs_v1:';
const STUDIO_HISTORY_PREFIX = 'craftforge_studio_history_v1:';
const SCREEN_STATE_PREFIX = 'craftforge_screen_state_v1:';
const RECENT_COLORS_PREFIX = 'craftforge_recent_colors_v1:';
const GRID_PIXEL_COUNT = 256;
const MAX_STORED_HISTORY = 20;
const MAX_STORED_HISTORY_ITEMS = 5;
const MAX_STORED_VOTE_DRAFTS = 50;
export const RECENT_PALETTE_IDX = 0;
export const MAX_RECENT_COLORS = 8;
const DEFAULT_ACTIVE_COLOR = COLOR_PALETTES[0]?.colors[0] || '#4de8e8';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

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

const VALID_RARITIES = new Set<ItemRarity>([
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
]);

const VALID_TOOLS = new Set<DrawTool>(['pencil', 'eraser', 'fill', 'eyedropper']);
const VALID_TABS = new Set<ActiveTab>(['studio', 'inbox', 'chest']);
const VALID_INBOX_FILTERS = new Set<InboxQueueFilter>(['unvoted', 'voted', 'mine', 'all']);
const VALID_CHEST_FILTERS = new Set<string>([
  'all',
  'graded',
  'pending',
  'needs_vote',
  'unpublished',
  'hidden',
]);
const VALID_CHEST_SORTS = new Set<ChestSortMode>(['newest', 'highest']);

interface LegacyStudioDraftRaw {
  pixels?: unknown;
  name?: unknown;
  description?: unknown;
  category?: unknown;
  rarity?: unknown;
  enchanted?: unknown;
  tool?: unknown;
  selectedPaletteIdx?: unknown;
  activeColor?: unknown;
  recentColors?: unknown;
  mirrorMode?: unknown;
  showGrid?: unknown;
  undoStack?: unknown;
  redoStack?: unknown;
  updatedAt?: unknown;
}

export interface LegacyMigratedDraft {
  input: CraftItemInput;
  undoStack: string[][];
  redoStack: string[][];
  updatedAt: number;
}

export function getWorkspaceDraftKey(
  realmCode: string,
  realmCodeHash: string | undefined,
  playerId: PlayerId
): string {
  const cleanRealm = sanitizeRealmCode(realmCode);
  const realmPart = realmCodeHash?.trim() ? `${cleanRealm}__${realmCodeHash.trim()}` : cleanRealm;
  return `${realmPart}::${playerId.trim()}`;
}

export function createBlankPixels(): string[] {
  return Array(GRID_PIXEL_COUNT).fill('');
}

export function normalizeDraftPixels(raw: unknown): string[] {
  const out = createBlankPixels();
  if (!Array.isArray(raw)) return out;
  const limit = Math.min(raw.length, GRID_PIXEL_COUNT);
  for (let i = 0; i < limit; i++) {
    const val = raw[i];
    if (typeof val === 'string' && (val === '' || HEX_COLOR_RE.test(val))) {
      out[i] = val;
    }
  }
  return out;
}

function normalizeHistoryStack(raw: unknown): string[][] {
  if (!Array.isArray(raw)) return [];
  const frames: string[][] = [];
  for (const item of raw) {
    if (Array.isArray(item)) {
      frames.push(normalizeDraftPixels(item));
    }
  }
  return frames.slice(-MAX_STORED_HISTORY);
}

export function normalizeHexColorValue(color: unknown): string | null {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim().toLowerCase();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : null;
}

export function normalizeRecentColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const normalized = normalizeHexColorValue(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
    if (out.length >= MAX_RECENT_COLORS) break;
  }
  return out;
}

export function addRecentColor(prev: string[], color: string): string[] {
  const normalized = normalizeHexColorValue(color);
  if (!normalized) return prev;
  if (prev.length > 0 && prev[0] === normalized) return prev;
  const next = [normalized, ...prev.filter((c) => c !== normalized)];
  return next.length > MAX_RECENT_COLORS ? next.slice(0, MAX_RECENT_COLORS) : next;
}

export function loadRecentColors(workspaceKey: string): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_PREFIX + workspaceKey);
    if (!raw) return [];
    return normalizeRecentColors(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveRecentColors(workspaceKey: string, colors: string[]): void {
  try {
    const normalized = normalizeRecentColors(colors);
    localStorage.setItem(RECENT_COLORS_PREFIX + workspaceKey, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

export function createDefaultStudioEditorPrefs(): StudioEditorPrefs {
  return {
    version: 1,
    tool: 'pencil',
    selectedPaletteIdx: RECENT_PALETTE_IDX,
    activeColor: DEFAULT_ACTIVE_COLOR,
    recentColors: [],
    mirrorMode: false,
    showGrid: true,
    updatedAt: 0,
  };
}

function normalizeStudioEditorPrefs(raw: unknown, storedRecent: string[] = []): StudioEditorPrefs {
  if (!raw || typeof raw !== 'object') {
    return {
      ...createDefaultStudioEditorPrefs(),
      recentColors: storedRecent,
    };
  }
  const parsed = raw as Partial<Record<keyof StudioEditorPrefs, unknown>>;

  // Index 0 is "Most Recent"; indices 1..COLOR_PALETTES.length map to COLOR_PALETTES[idx - 1].
  const maxPaletteIdx = COLOR_PALETTES.length;
  const rawPaletteIdx =
    typeof parsed.selectedPaletteIdx === 'number' && Number.isFinite(parsed.selectedPaletteIdx)
      ? Math.floor(parsed.selectedPaletteIdx)
      : RECENT_PALETTE_IDX;
  const selectedPaletteIdx = Math.max(RECENT_PALETTE_IDX, Math.min(maxPaletteIdx, rawPaletteIdx));

  const tool =
    typeof parsed.tool === 'string' && VALID_TOOLS.has(parsed.tool as DrawTool)
      ? (parsed.tool as DrawTool)
      : 'pencil';

  const activeColor =
    typeof parsed.activeColor === 'string' && HEX_COLOR_RE.test(parsed.activeColor)
      ? parsed.activeColor
      : DEFAULT_ACTIVE_COLOR;

  const recentColors =
    storedRecent.length > 0 ? storedRecent : normalizeRecentColors(parsed.recentColors);

  return {
    version: 1,
    tool,
    selectedPaletteIdx,
    activeColor,
    recentColors,
    mirrorMode: Boolean(parsed.mirrorMode),
    showGrid: typeof parsed.showGrid === 'boolean' ? parsed.showGrid : true,
    updatedAt:
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : 0,
  };
}

export function loadStudioEditorPrefs(workspaceKey: string): StudioEditorPrefs {
  const storedRecent = loadRecentColors(workspaceKey);
  try {
    const raw = localStorage.getItem(STUDIO_PREFS_PREFIX + workspaceKey);
    if (!raw) {
      return {
        ...createDefaultStudioEditorPrefs(),
        recentColors: storedRecent,
      };
    }
    return normalizeStudioEditorPrefs(JSON.parse(raw), storedRecent);
  } catch {
    return {
      ...createDefaultStudioEditorPrefs(),
      recentColors: storedRecent,
    };
  }
}

export function saveStudioEditorPrefs(workspaceKey: string, prefs: StudioEditorPrefs): boolean {
  const recentColors = normalizeRecentColors(prefs.recentColors);
  const payload = normalizeStudioEditorPrefs({
    ...prefs,
    recentColors,
    version: 1,
  });
  let saved = false;
  try {
    localStorage.setItem(STUDIO_PREFS_PREFIX + workspaceKey, JSON.stringify(payload));
    saved = true;
  } catch {
    return false;
  }
  if (saved && recentColors.length > 0) {
    saveRecentColors(workspaceKey, recentColors);
  }
  return saved;
}

function createEmptyItemHistory(): StudioItemHistory {
  return {
    undoStack: [],
    redoStack: [],
    updatedAt: 0,
  };
}

function loadStudioHistoryMap(workspaceKey: string): Record<string, StudioItemHistory> {
  try {
    const raw = localStorage.getItem(STUDIO_HISTORY_PREFIX + workspaceKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const out: Record<string, StudioItemHistory> = {};
    for (const [itemId, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!itemId.trim() || !rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
        continue;
      }
      const entry = rawEntry as Partial<Record<keyof StudioItemHistory, unknown>>;
      const undoStack = normalizeHistoryStack(entry.undoStack);
      const redoStack = normalizeHistoryStack(entry.redoStack);
      const updatedAt =
        typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
          ? entry.updatedAt
          : 0;
      if (undoStack.length > 0 || redoStack.length > 0) {
        out[itemId] = { undoStack, redoStack, updatedAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function pruneStudioHistoryMap(
  map: Record<string, StudioItemHistory>
): Record<string, StudioItemHistory> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_STORED_HISTORY_ITEMS) return map;
  entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  const pruned: Record<string, StudioItemHistory> = {};
  for (const [id, history] of entries.slice(0, MAX_STORED_HISTORY_ITEMS)) {
    pruned[id] = history;
  }
  return pruned;
}

export function loadStudioItemHistory(workspaceKey: string, itemId: string): StudioItemHistory {
  const cleanId = itemId.trim();
  if (!cleanId) return createEmptyItemHistory();
  const map = loadStudioHistoryMap(workspaceKey);
  return map[cleanId] ?? createEmptyItemHistory();
}

export function saveStudioItemHistory(
  workspaceKey: string,
  itemId: string,
  history: StudioItemHistory
): boolean {
  const cleanId = itemId.trim();
  if (!cleanId) return false;

  const storageKey = STUDIO_HISTORY_PREFIX + workspaceKey;
  const normalized: StudioItemHistory = {
    undoStack: normalizeHistoryStack(history.undoStack),
    redoStack: normalizeHistoryStack(history.redoStack),
    updatedAt:
      typeof history.updatedAt === 'number' && Number.isFinite(history.updatedAt) && history.updatedAt > 0
        ? history.updatedAt
        : Date.now(),
  };

  const map = loadStudioHistoryMap(workspaceKey);
  if (normalized.undoStack.length === 0 && normalized.redoStack.length === 0) {
    delete map[cleanId];
    try {
      if (Object.keys(map).length === 0) {
        localStorage.removeItem(storageKey);
      } else {
        localStorage.setItem(storageKey, JSON.stringify(map));
      }
      return true;
    } catch {
      return false;
    }
  }

  map[cleanId] = normalized;
  const pruned = pruneStudioHistoryMap(map);

  try {
    localStorage.setItem(storageKey, JSON.stringify(pruned));
    return true;
  } catch {
    // Fallback on quota errors: keep only the active item's history
    try {
      localStorage.setItem(storageKey, JSON.stringify({ [cleanId]: normalized }));
      return true;
    } catch {
      try {
        const compact: StudioItemHistory = {
          undoStack: normalized.undoStack.slice(-5),
          redoStack: normalized.redoStack.slice(-5),
          updatedAt: normalized.updatedAt,
        };
        localStorage.setItem(storageKey, JSON.stringify({ [cleanId]: compact }));
        return true;
      } catch {
        return false;
      }
    }
  }
}

export function clearStudioItemHistory(workspaceKey: string, itemId: string): void {
  const cleanId = itemId.trim();
  if (!cleanId) return;

  const storageKey = STUDIO_HISTORY_PREFIX + workspaceKey;
  try {
    const map = loadStudioHistoryMap(workspaceKey);
    if (!(cleanId in map)) return;
    delete map[cleanId];
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(map));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Idempotently migrates a legacy `craftforge_studio_draft_v1:<workspaceKey>` scratchpad.
 * Synchronously removes the legacy key before returning so React StrictMode double-effects
 * never duplicate items. Migrates tool prefs into `StudioEditorPrefs` and returns draftable
 * item content + undo/redo stacks (or `null` if blank/missing).
 */
export function consumeLegacyStudioDraft(workspaceKey: string): LegacyMigratedDraft | null {
  const legacyKey = LEGACY_STUDIO_DRAFT_PREFIX + workspaceKey;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(legacyKey);
    if (!raw) return null;
    // Remove synchronously before parsing/returning to guarantee StrictMode idempotency
    localStorage.removeItem(legacyKey);
  } catch {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as LegacyStudioDraftRaw;
    if (!parsed || typeof parsed !== 'object') return null;

    // Migrate tool prefs only if newer prefs haven't been saved yet
    try {
      if (!localStorage.getItem(STUDIO_PREFS_PREFIX + workspaceKey)) {
        const migratedPrefs = normalizeStudioEditorPrefs(
          {
            tool: parsed.tool,
            selectedPaletteIdx: parsed.selectedPaletteIdx,
            activeColor: parsed.activeColor,
            recentColors: parsed.recentColors,
            mirrorMode: parsed.mirrorMode,
            showGrid: parsed.showGrid,
            updatedAt: parsed.updatedAt,
          },
          loadRecentColors(workspaceKey)
        );
        saveStudioEditorPrefs(workspaceKey, migratedPrefs);
      }
    } catch {
      // ignore storage errors
    }

    const pixels = normalizeDraftPixels(parsed.pixels);
    const name = typeof parsed.name === 'string' ? parsed.name.slice(0, 40) : '';
    const description =
      typeof parsed.description === 'string'
        ? parsed.description.slice(0, ITEM_DESCRIPTION_MAX)
        : '';
    const category =
      typeof parsed.category === 'string' && VALID_CATEGORIES.has(parsed.category as ItemCategory)
        ? (parsed.category as ItemCategory)
        : DEFAULT_ITEM_CATEGORY;
    const rarity =
      typeof parsed.rarity === 'string' && VALID_RARITIES.has(parsed.rarity as ItemRarity)
        ? (parsed.rarity as ItemRarity)
        : DEFAULT_ITEM_RARITY;
    const enchanted = Boolean(parsed.enchanted);

    if (!hasDraftableItemContent({ pixels, name, description, enchanted })) {
      return null;
    }

    const undoStack = normalizeHistoryStack(parsed.undoStack);
    const redoStack = normalizeHistoryStack(parsed.redoStack);
    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) && parsed.updatedAt > 0
        ? parsed.updatedAt
        : Date.now();

    return {
      input: {
        name,
        description,
        category,
        rarity,
        enchanted,
        pixels,
      },
      undoStack,
      redoStack,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function createDefaultWorkspaceScreenState(): WorkspaceScreenState {
  return {
    version: 1,
    activeTab: 'studio',
    activeStudioItemId: null,
    inboxSelectedItemId: null,
    chestFilter: 'all',
    chestSort: 'newest',
    voteDrafts: {},
    updatedAt: 0,
  };
}

function isValidChestFilter(value: unknown): value is ChestFilterMode {
  if (typeof value !== 'string') return false;
  if (VALID_CHEST_FILTERS.has(value)) return true;
  if (value.startsWith('player:') && value.slice('player:'.length).trim().length > 0) {
    return true;
  }
  return false;
}

function pruneVoteDrafts(drafts: Record<string, VoteDraft>): Record<string, VoteDraft> {
  const entries = Object.entries(drafts);
  if (entries.length <= MAX_STORED_VOTE_DRAFTS) return drafts;
  entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  const out: Record<string, VoteDraft> = {};
  for (const [id, draft] of entries.slice(0, MAX_STORED_VOTE_DRAFTS)) {
    out[id] = draft;
  }
  return out;
}

export function loadWorkspaceScreenState(workspaceKey: string): WorkspaceScreenState {
  try {
    const raw = localStorage.getItem(SCREEN_STATE_PREFIX + workspaceKey);
    if (!raw) return createDefaultWorkspaceScreenState();
    const parsed = JSON.parse(raw) as Partial<Record<keyof WorkspaceScreenState, unknown>>;
    if (!parsed || typeof parsed !== 'object') return createDefaultWorkspaceScreenState();

    const activeTab =
      typeof parsed.activeTab === 'string' && VALID_TABS.has(parsed.activeTab as ActiveTab)
        ? (parsed.activeTab as ActiveTab)
        : 'studio';

    const activeStudioItemId =
      typeof parsed.activeStudioItemId === 'string' && parsed.activeStudioItemId.trim()
        ? parsed.activeStudioItemId.trim()
        : null;

    const inboxFilter =
      typeof parsed.inboxFilter === 'string' &&
      VALID_INBOX_FILTERS.has(parsed.inboxFilter as InboxQueueFilter)
        ? (parsed.inboxFilter as InboxQueueFilter)
        : undefined;

    const inboxSelectedItemId =
      typeof parsed.inboxSelectedItemId === 'string' && parsed.inboxSelectedItemId.trim()
        ? parsed.inboxSelectedItemId
        : null;

    const chestFilter: ChestFilterMode = isValidChestFilter(parsed.chestFilter)
      ? parsed.chestFilter
      : 'all';

    const chestSort: ChestSortMode =
      typeof parsed.chestSort === 'string' && VALID_CHEST_SORTS.has(parsed.chestSort as ChestSortMode)
        ? (parsed.chestSort as ChestSortMode)
        : 'newest';

    const voteDrafts: Record<string, VoteDraft> = {};
    if (parsed.voteDrafts && typeof parsed.voteDrafts === 'object' && !Array.isArray(parsed.voteDrafts)) {
      for (const [itemId, rawDraft] of Object.entries(parsed.voteDrafts as Record<string, unknown>)) {
        if (!itemId.trim() || !rawDraft || typeof rawDraft !== 'object') continue;
        const d = rawDraft as Partial<Record<keyof VoteDraft, unknown>>;
        let score: number | null = null;
        if (typeof d.score === 'number' && Number.isFinite(d.score)) {
          score = Math.max(0, Math.min(10, Math.round(d.score)));
        }
        const comment = typeof d.comment === 'string' ? d.comment.slice(0, 120) : '';
        const updatedAt =
          typeof d.updatedAt === 'number' && Number.isFinite(d.updatedAt) ? d.updatedAt : 0;
        if (score !== null || comment.trim().length > 0) {
          voteDrafts[itemId] = { score, comment, updatedAt };
        }
      }
    }

    return {
      version: 1,
      activeTab,
      activeStudioItemId,
      ...(inboxFilter ? { inboxFilter } : {}),
      inboxSelectedItemId,
      chestFilter,
      chestSort,
      voteDrafts: pruneVoteDrafts(voteDrafts),
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
    };
  } catch {
    return createDefaultWorkspaceScreenState();
  }
}

export function saveWorkspaceScreenState(workspaceKey: string, state: WorkspaceScreenState): void {
  try {
    const activeStudioItemId =
      typeof state.activeStudioItemId === 'string' && state.activeStudioItemId.trim()
        ? state.activeStudioItemId.trim()
        : null;
    const payload: WorkspaceScreenState = {
      ...state,
      version: 1,
      activeStudioItemId,
      voteDrafts: pruneVoteDrafts(state.voteDrafts),
    };
    localStorage.setItem(SCREEN_STATE_PREFIX + workspaceKey, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}
