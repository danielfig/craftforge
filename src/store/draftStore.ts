import {
  ActiveTab,
  ChestFilterMode,
  ChestSortMode,
  DrawTool,
  InboxQueueFilter,
  ItemCategory,
  ItemRarity,
  PlayerId,
  StudioDraft,
  VoteDraft,
  WorkspaceScreenState,
} from '../types';
import { COLOR_PALETTES } from '../assets/templates';
import { sanitizeRealmCode } from './itemStore';

const STUDIO_DRAFT_PREFIX = 'craftforge_studio_draft_v1:';
const SCREEN_STATE_PREFIX = 'craftforge_screen_state_v1:';
const GRID_PIXEL_COUNT = 256;
const MAX_STORED_HISTORY = 20;
const MAX_STORED_VOTE_DRAFTS = 50;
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

export function createDefaultStudioDraft(): StudioDraft {
  return {
    version: 1,
    pixels: createBlankPixels(),
    name: '',
    description: '',
    category: 'weapon',
    rarity: 'rare',
    enchanted: false,
    tool: 'pencil',
    selectedPaletteIdx: 0,
    activeColor: DEFAULT_ACTIVE_COLOR,
    mirrorMode: false,
    showGrid: true,
    undoStack: [],
    redoStack: [],
    updatedAt: 0,
  };
}

export function hasStudioDraftContent(
  draft: Pick<StudioDraft, 'pixels' | 'name' | 'description' | 'enchanted'>
): boolean {
  return (
    draft.pixels.some((p) => p !== '') ||
    draft.name.trim().length > 0 ||
    draft.description.trim().length > 0 ||
    Boolean(draft.enchanted)
  );
}

export function loadStudioDraft(workspaceKey: string): StudioDraft {
  try {
    const raw = localStorage.getItem(STUDIO_DRAFT_PREFIX + workspaceKey);
    if (!raw) return createDefaultStudioDraft();
    const parsed = JSON.parse(raw) as Partial<Record<keyof StudioDraft, unknown>>;
    if (!parsed || typeof parsed !== 'object') return createDefaultStudioDraft();

    const maxPaletteIdx = Math.max(0, COLOR_PALETTES.length - 1);
    const rawPaletteIdx =
      typeof parsed.selectedPaletteIdx === 'number' && Number.isFinite(parsed.selectedPaletteIdx)
        ? Math.floor(parsed.selectedPaletteIdx)
        : 0;
    const selectedPaletteIdx = Math.max(0, Math.min(maxPaletteIdx, rawPaletteIdx));

    const category =
      typeof parsed.category === 'string' && VALID_CATEGORIES.has(parsed.category as ItemCategory)
        ? (parsed.category as ItemCategory)
        : 'weapon';

    const rarity =
      typeof parsed.rarity === 'string' && VALID_RARITIES.has(parsed.rarity as ItemRarity)
        ? (parsed.rarity as ItemRarity)
        : 'rare';

    const tool =
      typeof parsed.tool === 'string' && VALID_TOOLS.has(parsed.tool as DrawTool)
        ? (parsed.tool as DrawTool)
        : 'pencil';

    const activeColor =
      typeof parsed.activeColor === 'string' && HEX_COLOR_RE.test(parsed.activeColor)
        ? parsed.activeColor
        : DEFAULT_ACTIVE_COLOR;

    return {
      version: 1,
      pixels: normalizeDraftPixels(parsed.pixels),
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 40) : '',
      description: typeof parsed.description === 'string' ? parsed.description.slice(0, 220) : '',
      category,
      rarity,
      enchanted: Boolean(parsed.enchanted),
      tool,
      selectedPaletteIdx,
      activeColor,
      mirrorMode: Boolean(parsed.mirrorMode),
      showGrid: typeof parsed.showGrid === 'boolean' ? parsed.showGrid : true,
      undoStack: normalizeHistoryStack(parsed.undoStack),
      redoStack: normalizeHistoryStack(parsed.redoStack),
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
    };
  } catch {
    return createDefaultStudioDraft();
  }
}

export function saveStudioDraft(workspaceKey: string, draft: StudioDraft): boolean {
  const storageKey = STUDIO_DRAFT_PREFIX + workspaceKey;
  const payload: StudioDraft = {
    ...draft,
    version: 1,
    undoStack: draft.undoStack.slice(-MAX_STORED_HISTORY),
    redoStack: draft.redoStack.slice(-MAX_STORED_HISTORY),
  };

  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
    return true;
  } catch {
    // Fallback on quota errors: preserve the item design without undo/redo history
    try {
      const compactPayload: StudioDraft = {
        ...payload,
        undoStack: [],
        redoStack: [],
      };
      localStorage.setItem(storageKey, JSON.stringify(compactPayload));
      return true;
    } catch {
      return false;
    }
  }
}

export function clearStudioDraft(workspaceKey: string): void {
  try {
    localStorage.removeItem(STUDIO_DRAFT_PREFIX + workspaceKey);
  } catch {
    // ignore storage errors
  }
}

export function createDefaultWorkspaceScreenState(): WorkspaceScreenState {
  return {
    version: 1,
    activeTab: 'studio',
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
    const payload: WorkspaceScreenState = {
      ...state,
      version: 1,
      voteDrafts: pruneVoteDrafts(state.voteDrafts),
    };
    localStorage.setItem(SCREEN_STATE_PREFIX + workspaceKey, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}
