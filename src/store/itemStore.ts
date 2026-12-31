import {
  CraftItem,
  CraftItemInput,
  ItemCategory,
  ItemRarity,
  ItemVote,
  ItemVoteSnapshot,
  PlayerId,
  PlayerProfile,
  RealmState,
} from '../types';

const STORAGE_REALM_KEY = 'craftforge_realm_v1';
const STORAGE_PLAYER_KEY = 'craftforge_active_player_v1';
const STORAGE_CLOUD_KEY = 'craftforge_cloud_config_v1';

export const DEFAULT_FIREBASE_PROJECT_ID = 'craftforge-188ce';

export const REALM_NAME_MIN = 3;
export const REALM_NAME_MAX = 20;
export const REALM_PASSWORD_MIN = 4;
export const REALM_PASSWORD_MAX = 24;

export interface CloudSyncConfig {
  enabled: boolean;
  projectId: string;
  apiKey: string;
}

export interface SyncStatus {
  state: 'local' | 'syncing' | 'synced' | 'error';
  message: string;
  lastSyncedAt: number | null;
}

export const DEFAULT_PLAYERS: Record<PlayerId, PlayerProfile> = {
  player1: {
    id: 'player1',
    name: 'Dad',
    avatarId: 'knight',
    color: '#4aedf9',
  },
  player2: {
    id: 'player2',
    name: 'Kiddo',
    avatarId: 'explorer',
    color: '#55ff55',
  },
};

function parsePixelGrid(rows: string[], palette: Record<string, string>): string[] {
  const out: string[] = new Array(256).fill('');
  for (let y = 0; y < 16; y++) {
    const row = rows[y] || '';
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (ch && ch !== '.' && palette[ch]) {
        out[y * 16 + x] = palette[ch];
      }
    }
  }
  return out;
}

// 16x16 Emerald Thunderblade starter pixel art
const STARTER_SWORD_PIXELS = parsePixelGrid(
  [
    '..............EE',
    '.............EGE',
    '............EGLE',
    '...........EGLE.',
    '..........EGLE..',
    '.........EGLE...',
    '........EGLE....',
    '...GG..EGLE.....',
    '....GGEGLE......',
    '.....GYGE.......',
    '....BWGG........',
    '...BWB.GG.......',
    '..BWB...........',
    '.GYB............',
    '.GG.............',
    '................',
  ],
  {
    E: '#1b8a3e',
    G: '#41e066',
    L: '#baffc9',
    Y: '#ffd93d',
    B: '#5c3618',
    W: '#8c5628',
  }
);

// 16x16 Magma Apple starter pixel art
const STARTER_APPLE_PIXELS = parsePixelGrid(
  [
    '........BB......',
    '.......B.GG.....',
    '.......BGGG.....',
    '.....RRRRRR.....',
    '....RROOOORR....',
    '...RROYYYYORR...',
    '...ROYYWWYYOR...',
    '...ROYYWWYYOR...',
    '...RROYYYYORR...',
    '...RRROOOORRR...',
    '....RRRRRRRR....',
    '....RRDDDDRR....',
    '.....RRDDRR.....',
    '......RRRR......',
    '................',
    '................',
  ],
  {
    B: '#5c3618',
    G: '#55d94c',
    R: '#c92a2a',
    D: '#8a1515',
    O: '#ff7b00',
    Y: '#ffd93d',
    W: '#fff8c9',
  }
);

export const STARTER_DEMO_IDS = new Set<string>([
  'starter-emerald-thunderblade',
  'starter-magma-apple',
]);

export const MAX_VOTE_CHANGES = 1;

export function getItemVotes(item: CraftItem): Record<PlayerId, ItemVote> {
  const out: Record<PlayerId, ItemVote> = {};
  if (item.votes && typeof item.votes === 'object') {
    for (const [key, rawVote] of Object.entries(item.votes)) {
      if (!rawVote || typeof rawVote !== 'object') continue;
      const pid = (rawVote.playerId || key || '').trim();
      if (!pid || pid === 'neon' || pid === 'all') continue;
      if (typeof rawVote.score !== 'number' || Number.isNaN(rawVote.score)) continue;
      const score = Math.max(0, Math.min(10, Math.round(rawVote.score)));
      const changesUsed = Math.max(
        0,
        Math.min(MAX_VOTE_CHANGES, Math.floor(rawVote.changesUsed ?? 0))
      );
      const comment =
        typeof rawVote.comment === 'string' && rawVote.comment.trim()
          ? rawVote.comment.trim()
          : undefined;
      const history: ItemVoteSnapshot[] = [];
      if (Array.isArray(rawVote.history)) {
        for (const h of rawVote.history) {
          if (!h || typeof h !== 'object') continue;
          if (typeof h.score !== 'number' || Number.isNaN(h.score)) continue;
          const hComment =
            typeof h.comment === 'string' && h.comment.trim() ? h.comment.trim() : undefined;
          history.push({
            score: Math.max(0, Math.min(10, Math.round(h.score))),
            ...(hComment ? { comment: hComment } : {}),
            votedAt:
              typeof h.votedAt === 'number'
                ? h.votedAt
                : typeof rawVote.votedAt === 'number'
                  ? rawVote.votedAt
                  : item.createdAt,
          });
        }
      }
      out[pid] = {
        playerId: pid,
        score,
        ...(comment ? { comment } : {}),
        votedAt: typeof rawVote.votedAt === 'number' ? rawVote.votedAt : item.gradedAt || item.createdAt,
        changesUsed,
        ...(history.length > 0 ? { history } : {}),
      };
    }
  }

  // Backward compatibility: migrate legacy single-recipient grade when votes map is empty
  if (
    Object.keys(out).length === 0 &&
    item.grade !== null &&
    typeof item.grade === 'number' &&
    !Number.isNaN(item.grade) &&
    item.recipientId &&
    item.recipientId !== 'neon' &&
    item.recipientId !== 'all'
  ) {
    const comment =
      typeof item.gradeComment === 'string' && item.gradeComment.trim()
        ? item.gradeComment.trim()
        : undefined;
    out[item.recipientId] = {
      playerId: item.recipientId,
      score: Math.max(0, Math.min(10, Math.round(item.grade))),
      ...(comment ? { comment } : {}),
      votedAt: item.gradedAt || item.createdAt,
      changesUsed: 0,
    };
  }

  return out;
}

export function getItemAverageGrade(item: CraftItem): { average: number | null; count: number } {
  const votes = Object.values(getItemVotes(item));
  if (votes.length === 0) {
    return { average: null, count: 0 };
  }
  const sum = votes.reduce((acc, v) => acc + v.score, 0);
  return { average: sum / votes.length, count: votes.length };
}

export function formatAverageScore(average: number): string {
  const rounded = Math.round(average * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function canPlayerChangeVote(vote: ItemVote | undefined): boolean {
  if (!vote) return true;
  return (vote.changesUsed ?? 0) < MAX_VOTE_CHANGES;
}

export function mergeItemVotes(
  localVotes: Record<PlayerId, ItemVote>,
  remoteVotes: Record<PlayerId, ItemVote>
): Record<PlayerId, ItemVote> {
  const merged: Record<PlayerId, ItemVote> = { ...localVotes };
  for (const [pid, rVote] of Object.entries(remoteVotes)) {
    const lVote = merged[pid];
    if (!lVote) {
      merged[pid] = rVote;
    } else if ((rVote.changesUsed ?? 0) > (lVote.changesUsed ?? 0)) {
      const preservedHistory =
        rVote.history && rVote.history.length > 0 ? rVote.history : lVote.history;
      merged[pid] = {
        ...rVote,
        ...(preservedHistory && preservedHistory.length > 0 ? { history: preservedHistory } : {}),
      };
    } else if (
      (rVote.changesUsed ?? 0) === (lVote.changesUsed ?? 0) &&
      (rVote.votedAt || 0) >= (lVote.votedAt || 0)
    ) {
      const preservedHistory =
        rVote.history && rVote.history.length > 0 ? rVote.history : lVote.history;
      merged[pid] = {
        ...rVote,
        ...(preservedHistory && preservedHistory.length > 0 ? { history: preservedHistory } : {}),
      };
    }
  }
  return merged;
}

export function isDemoItem(
  item: Pick<CraftItem, 'id' | 'isDemo' | 'creatorId'>
): boolean {
  return Boolean(item.isDemo || item.creatorId === 'neon' || STARTER_DEMO_IDS.has(item.id));
}

export function isItemPublished(
  item: Pick<CraftItem, 'id' | 'isDemo' | 'creatorId' | 'published'>
): boolean {
  return isDemoItem(item) || item.published !== false;
}

export function isItemVisibleToPlayer(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  if (isItemPublished(item)) return true;
  return Boolean(playerId && item.creatorId === playerId);
}

export const DEFAULT_ITEM_CATEGORY: ItemCategory = 'weapon';
export const DEFAULT_ITEM_RARITY: ItemRarity = 'rare';

const ITEM_NAME_MAX = 40;
export const ITEM_DESCRIPTION_MAX = 440;
const ITEM_PIXEL_COUNT = 256;
const ITEM_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const VALID_ITEM_CATEGORIES = new Set<ItemCategory>([
  'weapon',
  'tool',
  'armor',
  'potion',
  'food',
  'block',
  'magic',
  'mob',
]);

const VALID_ITEM_RARITIES = new Set<ItemRarity>([
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
]);

function normalizeItemPixels(raw: unknown): string[] {
  const out: string[] = new Array(ITEM_PIXEL_COUNT).fill('');
  if (!Array.isArray(raw)) return out;
  const limit = Math.min(raw.length, ITEM_PIXEL_COUNT);
  for (let i = 0; i < limit; i++) {
    const val = raw[i];
    if (typeof val === 'string' && (val === '' || ITEM_HEX_COLOR_RE.test(val))) {
      out[i] = val;
    }
  }
  return out;
}

function normalizeItemCategory(raw: unknown): ItemCategory {
  return typeof raw === 'string' && VALID_ITEM_CATEGORIES.has(raw as ItemCategory)
    ? (raw as ItemCategory)
    : DEFAULT_ITEM_CATEGORY;
}

function normalizeItemRarity(raw: unknown): ItemRarity {
  return typeof raw === 'string' && VALID_ITEM_RARITIES.has(raw as ItemRarity)
    ? (raw as ItemRarity)
    : DEFAULT_ITEM_RARITY;
}

export interface PublishValidationResult {
  valid: boolean;
  error?: string;
  shortHint?: string;
  missingArt: boolean;
  missingName: boolean;
}

export function hasDraftableItemContent(
  input: Pick<CraftItemInput, 'pixels' | 'name' | 'description' | 'enchanted'>
): boolean {
  return (
    (Array.isArray(input.pixels) && input.pixels.some((p) => typeof p === 'string' && p !== '')) ||
    (typeof input.name === 'string' && input.name.trim().length > 0) ||
    (typeof input.description === 'string' && input.description.trim().length > 0) ||
    Boolean(input.enchanted)
  );
}

export function getItemDisplayName(item: Pick<CraftItem, 'name'>): string {
  const trimmed = typeof item.name === 'string' ? item.name.trim() : '';
  return trimmed || 'Untitled Item';
}

export function validateItemForPublish(
  item: Pick<CraftItem, 'pixels' | 'name'>
): PublishValidationResult {
  const hasArt =
    Array.isArray(item.pixels) && item.pixels.some((p) => typeof p === 'string' && p !== '');
  const hasName = typeof item.name === 'string' && item.name.trim().length > 0;
  const missingArt = !hasArt;
  const missingName = !hasName;

  if (missingArt && missingName) {
    return {
      valid: false,
      error: 'Draw pixel art and give your item a name before publishing.',
      shortHint: 'Draw art & add a name to publish',
      missingArt: true,
      missingName: true,
    };
  }
  if (missingArt) {
    return {
      valid: false,
      error: 'Draw something on the 16×16 canvas (or pick a template) first!',
      shortHint: 'Draw art to publish',
      missingArt: true,
      missingName: false,
    };
  }
  if (missingName) {
    return {
      valid: false,
      error: 'Give your item a cool name (or tap the 🎲 dice button)!',
      shortHint: 'Add a name to publish',
      missingArt: false,
      missingName: true,
    };
  }
  return {
    valid: true,
    missingArt: false,
    missingName: false,
  };
}

export function buildDefaultItemDescription(
  category: ItemCategory,
  rarity: ItemRarity,
  creatorName: string
): string {
  const safeCategory = normalizeItemCategory(category);
  const safeRarity = normalizeItemRarity(rarity);
  const cleanCreator = creatorName.trim() || 'a crafter';
  return `A custom ${safeRarity} ${safeCategory} crafted by ${cleanCreator}!`;
}

export function canEditItem(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  return !isDemoItem(item) && !isItemPublished(item) && Boolean(playerId && item.creatorId === playerId);
}

export function canPublishItem(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  return !isDemoItem(item) && !isItemPublished(item) && Boolean(playerId && item.creatorId === playerId);
}

export function canDeleteItem(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  return !isDemoItem(item) && !isItemPublished(item) && Boolean(playerId && item.creatorId === playerId);
}

export function upsertUnpublishedItemInRealm(
  realm: RealmState,
  playerId: PlayerId,
  itemId: string | null,
  input: CraftItemInput,
  now = Date.now()
): { realm: RealmState; itemId: string; created: boolean } | null {
  const cleanPlayerId = typeof playerId === 'string' ? playerId.trim() : '';
  if (!cleanPlayerId) return null;

  // Do NOT trim name or description during auto-save so mid-typing spaces are preserved
  const safeName = typeof input.name === 'string' ? input.name.slice(0, ITEM_NAME_MAX) : '';
  const safeDescription =
    typeof input.description === 'string' ? input.description.slice(0, ITEM_DESCRIPTION_MAX) : '';
  const safeCategory = normalizeItemCategory(input.category);
  const safeRarity = normalizeItemRarity(input.rarity);
  const safeEnchanted = Boolean(input.enchanted);
  const safePixels = normalizeItemPixels(input.pixels);

  if (itemId !== null) {
    const cleanItemId = typeof itemId === 'string' ? itemId.trim() : '';
    if (!cleanItemId) return null;
    if (realm.deletedItemIds?.includes(cleanItemId)) return null;

    const target = realm.items.find((item) => item.id === cleanItemId);
    if (!target || !canEditItem(target, cleanPlayerId)) return null;

    const updatedItem: CraftItem = {
      ...target,
      name: safeName,
      description: safeDescription,
      category: safeCategory,
      rarity: safeRarity,
      enchanted: safeEnchanted,
      pixels: safePixels,
      published: false,
      updatedAt: now,
    };
    delete updatedItem.publishedAt;

    const nextRealm: RealmState = {
      ...realm,
      items: realm.items.map((item) => (item.id === cleanItemId ? updatedItem : item)),
    };
    return { realm: nextRealm, itemId: cleanItemId, created: false };
  }

  if (
    !hasDraftableItemContent({
      pixels: safePixels,
      name: safeName,
      description: safeDescription,
      enchanted: safeEnchanted,
    })
  ) {
    return null;
  }

  const newId = generateItemId();
  const newItem: CraftItem = {
    id: newId,
    realmCode: realm.realmCode,
    name: safeName,
    description: safeDescription,
    category: safeCategory,
    rarity: safeRarity,
    enchanted: safeEnchanted,
    pixels: safePixels,
    creatorId: cleanPlayerId,
    recipientId: 'all',
    createdAt: now,
    updatedAt: now,
    published: false,
    hidden: false,
    grade: null,
    votes: {},
  };

  const nextRealm: RealmState = {
    ...realm,
    items: [newItem, ...realm.items],
  };
  return { realm: nextRealm, itemId: newId, created: true };
}

export function publishItemInRealm(
  realm: RealmState,
  playerId: PlayerId,
  creatorName: string,
  itemId: string | null,
  inputOverride?: CraftItemInput,
  now = Date.now()
): { ok: true; realm: RealmState; item: CraftItem } | { ok: false; error: string } {
  const cleanPlayerId = typeof playerId === 'string' ? playerId.trim() : '';
  if (!cleanPlayerId) {
    return { ok: false, error: 'Sign in as a crafter before publishing.' };
  }

  if (itemId !== null) {
    const cleanItemId = typeof itemId === 'string' ? itemId.trim() : '';
    if (!cleanItemId) {
      return { ok: false, error: 'Item not found.' };
    }
    if (realm.deletedItemIds?.includes(cleanItemId)) {
      return { ok: false, error: 'This item was deleted and cannot be published.' };
    }

    const target = realm.items.find((item) => item.id === cleanItemId);
    if (!target) {
      return { ok: false, error: 'Item not found.' };
    }
    if (isItemPublished(target)) {
      return { ok: false, error: 'This item is already published.' };
    }
    if (!canPublishItem(target, cleanPlayerId)) {
      return { ok: false, error: 'You cannot publish this item.' };
    }

    const rawName = inputOverride ? inputOverride.name : target.name;
    const rawDesc = inputOverride ? inputOverride.description : target.description;
    const rawCategory = inputOverride ? inputOverride.category : target.category;
    const rawRarity = inputOverride ? inputOverride.rarity : target.rarity;
    const rawEnchanted = inputOverride ? inputOverride.enchanted : target.enchanted;
    const rawPixels = inputOverride ? inputOverride.pixels : target.pixels;

    const safePixels = normalizeItemPixels(rawPixels);
    const trimmedName = (typeof rawName === 'string' ? rawName.slice(0, ITEM_NAME_MAX) : '').trim();
    const trimmedDesc = (
      typeof rawDesc === 'string' ? rawDesc.slice(0, ITEM_DESCRIPTION_MAX) : ''
    ).trim();
    const safeCategory = normalizeItemCategory(rawCategory);
    const safeRarity = normalizeItemRarity(rawRarity);
    const safeEnchanted = Boolean(rawEnchanted);

    const validation = validateItemForPublish({ pixels: safePixels, name: trimmedName });
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.error || 'Draw pixel art and give your item a name before publishing.',
      };
    }

    const finalDescription =
      trimmedDesc || buildDefaultItemDescription(safeCategory, safeRarity, creatorName);

    const publishedItem: CraftItem = {
      ...target,
      name: trimmedName,
      description: finalDescription,
      category: safeCategory,
      rarity: safeRarity,
      enchanted: safeEnchanted,
      pixels: safePixels,
      published: true,
      publishedAt: now,
      updatedAt: now,
    };

    const nextRealm: RealmState = {
      ...realm,
      items: realm.items.map((item) => (item.id === cleanItemId ? publishedItem : item)),
    };
    return { ok: true, realm: nextRealm, item: publishedItem };
  }

  if (!inputOverride) {
    return { ok: false, error: 'Draw pixel art and give your item a name before publishing.' };
  }

  const safePixels = normalizeItemPixels(inputOverride.pixels);
  const trimmedName = (
    typeof inputOverride.name === 'string' ? inputOverride.name.slice(0, ITEM_NAME_MAX) : ''
  ).trim();
  const trimmedDesc = (
    typeof inputOverride.description === 'string'
      ? inputOverride.description.slice(0, ITEM_DESCRIPTION_MAX)
      : ''
  ).trim();
  const safeCategory = normalizeItemCategory(inputOverride.category);
  const safeRarity = normalizeItemRarity(inputOverride.rarity);
  const safeEnchanted = Boolean(inputOverride.enchanted);

  const validation = validateItemForPublish({ pixels: safePixels, name: trimmedName });
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error || 'Draw pixel art and give your item a name before publishing.',
    };
  }

  const finalDescription =
    trimmedDesc || buildDefaultItemDescription(safeCategory, safeRarity, creatorName);

  const publishedItem: CraftItem = {
    id: generateItemId(),
    realmCode: realm.realmCode,
    name: trimmedName,
    description: finalDescription,
    category: safeCategory,
    rarity: safeRarity,
    enchanted: safeEnchanted,
    pixels: safePixels,
    creatorId: cleanPlayerId,
    recipientId: 'all',
    createdAt: now,
    updatedAt: now,
    published: true,
    publishedAt: now,
    hidden: false,
    grade: null,
    votes: {},
  };

  const nextRealm: RealmState = {
    ...realm,
    items: [publishedItem, ...realm.items],
  };
  return { ok: true, realm: nextRealm, item: publishedItem };
}

export function deleteUnpublishedItemInRealm(
  realm: RealmState,
  playerId: PlayerId,
  itemId: string
): { realm: RealmState; deletedItem: CraftItem } | null {
  const cleanPlayerId = typeof playerId === 'string' ? playerId.trim() : '';
  const cleanItemId = typeof itemId === 'string' ? itemId.trim() : '';
  if (!cleanPlayerId || !cleanItemId) return null;

  const target = realm.items.find((item) => item.id === cleanItemId);
  if (!target || !canDeleteItem(target, cleanPlayerId)) return null;

  const nextRealm = applyRealmTombstones({
    ...realm,
    items: realm.items.filter((item) => item.id !== cleanItemId),
    deletedItemIds: [...(realm.deletedItemIds || []), cleanItemId],
  });

  return { realm: nextRealm, deletedItem: target };
}

export function canVoteOnItem(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  return isItemPublished(item) && !item.hidden && Boolean(playerId && item.creatorId !== playerId);
}

export function canSeeItemCreator(
  item: CraftItem,
  playerId: PlayerId | null
): boolean {
  if (!playerId) return false;
  if (item.creatorId === playerId) return true;
  return Boolean(getItemVotes(item)[playerId]);
}

export function createStarterDemoItems(realmCode = 'FAMILY-CRAFT'): CraftItem[] {
  // Fixed older timestamps so player-crafted items always sort above starter demos
  const baseTime = Date.UTC(2026, 0, 1, 12, 0, 0);
  return [
    {
      id: 'starter-emerald-thunderblade',
      realmCode,
      name: 'Emerald Thunderblade',
      description:
        'Summons a green lightning bolt when you swing it! Also makes villagers cheer and gives you Speed II for 10 seconds.',
      category: 'weapon',
      rarity: 'legendary',
      enchanted: true,
      pixels: STARTER_SWORD_PIXELS,
      creatorId: 'neon',
      recipientId: 'neon',
      createdAt: baseTime + 1000 * 60 * 60,
      grade: null,
      hidden: false,
      isDemo: true,
      published: true,
    },
    {
      id: 'starter-magma-apple',
      realmCode,
      name: 'Magma Jump Apple',
      description:
        'A super spicy glowing apple! Eat it to bounce 10 blocks high and walk safely on lava for 1 full minute.',
      category: 'food',
      rarity: 'epic',
      enchanted: false,
      pixels: STARTER_APPLE_PIXELS,
      creatorId: 'neon',
      recipientId: 'neon',
      createdAt: baseTime,
      grade: null,
      hidden: false,
      isDemo: true,
      published: true,
    },
  ];
}

export function normalizeStarterDemoItems(items: CraftItem[], realmCode: string): CraftItem[] {
  const existingDemoById = new Map<string, CraftItem>();
  const userItems: CraftItem[] = [];

  for (const item of items) {
    if (STARTER_DEMO_IDS.has(item.id) || item.isDemo) {
      existingDemoById.set(item.id, item);
    } else {
      userItems.push(item);
    }
  }

  const demoItems = createStarterDemoItems(realmCode).map((demo) => {
    const prev = existingDemoById.get(demo.id);
    if (!prev) return demo;
    const votes = getItemVotes(prev);
    const { average } = getItemAverageGrade(prev);
    return {
      ...demo,
      votes,
      grade: average !== null ? Math.round(average * 10) / 10 : null,
      ...(prev.gradeComment ? { gradeComment: prev.gradeComment } : {}),
      ...(prev.gradedAt ? { gradedAt: prev.gradedAt } : {}),
    };
  });

  return [...userItems, ...demoItems].sort((a, b) => b.createdAt - a.createdAt);
}

export const PLAYER_ACCENT_COLORS = [
  '#4aedf9',
  '#55ff55',
  '#ffaa00',
  '#ff66cc',
  '#aa88ff',
  '#55ffff',
  '#ff7755',
  '#ffee55',
];

/**
 * Deterministic synchronous hash for first-come 3-digit PIN lock.
 * Uses normalized lowercase name + PIN so the same PIN produces different hashes per player.
 */
export function hashPin(name: string, pin: string): string {
  const input = `${name.trim().toLowerCase()}:${pin.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `pinv1:${part1}${part2}`;
}

export function findPlayerByName(
  players: Record<PlayerId, PlayerProfile>,
  name: string
): PlayerProfile | undefined {
  const target = name.trim().toLowerCase();
  if (!target) return undefined;
  return Object.values(players).find((p) => p.name.trim().toLowerCase() === target);
}

export function createStarterRealm(
  realmName = 'FAMILY-CRAFT',
  realmPassword?: string
): RealmState {
  const cleanName = sanitizeRealmName(realmName) || 'FAMILY-CRAFT';
  const cleanPassword = realmPassword?.trim() || undefined;
  const realmCodeHash = cleanPassword ? hashRealmSecret(cleanName, cleanPassword) : undefined;
  return {
    realmCode: cleanName,
    ...(cleanPassword ? { realmPassword: cleanPassword } : {}),
    ...(realmCodeHash ? { realmCodeHash } : {}),
    players: {},
    items: createStarterDemoItems(cleanName),
  };
}

export function sanitizeRealmName(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, REALM_NAME_MAX);
}

export function sanitizeRealmCode(raw: string): string {
  const cleaned = sanitizeRealmName(raw);
  return cleaned || 'FAMILY-CRAFT';
}

export function validateRealmName(raw: string): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, cleaned: '', error: 'Please enter a Realm Name.' };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      cleaned: sanitizeRealmName(trimmed),
      error: 'Realm Name must be a single continuous word (no spaces).',
    };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return {
      valid: false,
      cleaned: sanitizeRealmName(trimmed),
      error: 'Realm Name can only use letters, numbers, hyphens (-), and underscores (_).',
    };
  }
  const upper = trimmed.toUpperCase();
  if (upper.length < REALM_NAME_MIN || upper.length > REALM_NAME_MAX) {
    return {
      valid: false,
      cleaned: upper.slice(0, REALM_NAME_MAX),
      error: `Realm Name must be ${REALM_NAME_MIN}–${REALM_NAME_MAX} characters long.`,
    };
  }
  return { valid: true, cleaned: upper };
}

export function validateRealmPassword(raw: string): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, cleaned: '', error: 'Please enter a Realm Code (password).' };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      cleaned: trimmed.replace(/\s+/g, ''),
      error: 'Realm Code cannot contain spaces.',
    };
  }
  if (trimmed.length < REALM_PASSWORD_MIN || trimmed.length > REALM_PASSWORD_MAX) {
    return {
      valid: false,
      cleaned: trimmed.slice(0, REALM_PASSWORD_MAX),
      error: `Realm Code must be ${REALM_PASSWORD_MIN}–${REALM_PASSWORD_MAX} characters long.`,
    };
  }
  return { valid: true, cleaned: trimmed };
}

function hashRealmSecretRaw(realmName: string, rawPassword: string): string {
  const normalized = `craftforge_realm_v2:${sanitizeRealmName(realmName)}:${rawPassword.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 ^= h1 >>> 16;
  h2 ^= h2 >>> 13;
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Deterministic 64-bit hex hash combining Realm Name + Realm Code (case-insensitive).
 * Used to derive the unguessable Firestore document ID without storing the raw password.
 */
export function hashRealmSecret(realmName: string, realmPassword: string): string {
  return hashRealmSecretRaw(realmName, realmPassword.trim().toLowerCase());
}

/**
 * Returns candidate hashes for a Realm Name + Realm Code:
 * canonical case-insensitive (lowercase) first, followed by legacy case-sensitive variants
 * (exact, UPPERCASE, Title Case) so previously created realms continue to work seamlessly.
 */
export function getCandidateRealmHashes(realmName: string, realmPassword: string): string[] {
  const trimmed = realmPassword.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();
  const title = trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();

  const variants = [lower, trimmed, upper, title];
  const seen = new Set<string>();
  const hashes: string[] = [];
  for (const variant of variants) {
    const hash = hashRealmSecretRaw(realmName, variant);
    if (!seen.has(hash)) {
      seen.add(hash);
      hashes.push(hash);
    }
  }
  return hashes;
}

export function getRealmDocId(
  realmName: string,
  realmPassword?: string,
  realmCodeHash?: string
): string {
  const cleanName = sanitizeRealmCode(realmName);
  const hash =
    realmCodeHash?.trim() ||
    (realmPassword?.trim() ? hashRealmSecret(cleanName, realmPassword.trim()) : '');
  return hash ? `${cleanName}__${hash}` : cleanName;
}

function normalizePlayersMap(
  rawPlayers: Record<string, Partial<PlayerProfile>> | undefined
): Record<PlayerId, PlayerProfile> {
  const result: Record<PlayerId, PlayerProfile> = {};

  if (rawPlayers && typeof rawPlayers === 'object') {
    let idx = 0;
    for (const [key, profile] of Object.entries(rawPlayers)) {
      const id = (profile?.id || key || '').trim();
      if (!id || id === 'neon') continue;
      const name = (profile?.name || '').trim();
      if (!name) continue;
      const pinHash =
        typeof profile?.pinHash === 'string' && profile.pinHash.trim()
          ? profile.pinHash.trim()
          : undefined;
      result[id] = {
        id,
        name,
        avatarId: profile?.avatarId || 'knight',
        color:
          profile?.color ||
          PLAYER_ACCENT_COLORS[idx % PLAYER_ACCENT_COLORS.length],
        ...(pinHash ? { pinHash } : {}),
      };
      idx++;
    }
  }

  return result;
}

function normalizeTombstoneIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.sort();
}

export function applyRealmTombstones(state: RealmState): RealmState {
  const deletedPlayerIds = normalizeTombstoneIds(state.deletedPlayerIds);
  const deletedItemIds = normalizeTombstoneIds(state.deletedItemIds);
  const deletedPlayers = new Set(deletedPlayerIds);
  const deletedItems = new Set(deletedItemIds);

  const players: Record<PlayerId, PlayerProfile> = {};
  for (const [id, profile] of Object.entries(state.players || {})) {
    if (deletedPlayers.has(id) || deletedPlayers.has(profile.id)) continue;
    players[id] = profile;
  }

  const items: CraftItem[] = [];
  for (const item of state.items || []) {
    if (deletedItems.has(item.id)) continue;
    if (!isDemoItem(item) && deletedPlayers.has(item.creatorId)) continue;

    if (deletedPlayers.size > 0) {
      const votes = getItemVotes(item);
      let voteRemoved = false;
      for (const pid of Object.keys(votes)) {
        if (deletedPlayers.has(pid)) {
          delete votes[pid];
          voteRemoved = true;
        }
      }
      if (voteRemoved) {
        const voteList = Object.values(votes);
        const average =
          voteList.length > 0
            ? Math.round((voteList.reduce((acc, v) => acc + v.score, 0) / voteList.length) * 10) /
              10
            : null;
        const latestVoteAt =
          voteList.length > 0 ? Math.max(...voteList.map((v) => v.votedAt || 0)) : undefined;
        const nextItem: CraftItem = {
          ...item,
          votes,
          grade: average,
          ...(latestVoteAt ? { gradedAt: latestVoteAt } : {}),
        };
        if (!latestVoteAt) {
          delete nextItem.gradedAt;
        }
        items.push(nextItem);
        continue;
      }
    }

    items.push(item);
  }

  const nextState: RealmState = {
    realmCode: state.realmCode,
    ...(state.realmPassword ? { realmPassword: state.realmPassword } : {}),
    ...(state.realmCodeHash ? { realmCodeHash: state.realmCodeHash } : {}),
    players,
    items,
    ...(deletedPlayerIds.length > 0 ? { deletedPlayerIds } : {}),
    ...(deletedItemIds.length > 0 ? { deletedItemIds } : {}),
  };

  return nextState;
}

export function loadRealmState(): RealmState {
  try {
    const raw = localStorage.getItem(STORAGE_REALM_KEY);
    if (!raw) {
      const initial = createStarterRealm();
      saveRealmState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<RealmState>;
    const realmCode = sanitizeRealmCode(parsed.realmCode || 'FAMILY-CRAFT');
    const realmPassword =
      typeof parsed.realmPassword === 'string' && parsed.realmPassword.trim()
        ? parsed.realmPassword.trim()
        : undefined;
    const realmCodeHash =
      typeof parsed.realmCodeHash === 'string' && parsed.realmCodeHash.trim()
        ? parsed.realmCodeHash.trim()
        : realmPassword
          ? hashRealmSecret(realmCode, realmPassword)
          : undefined;
    const players = normalizePlayersMap(
      parsed.players as Record<string, Partial<PlayerProfile>> | undefined
    );
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = normalizeStarterDemoItems(rawItems, realmCode);
    const deletedPlayerIds = normalizeTombstoneIds(parsed.deletedPlayerIds);
    const deletedItemIds = normalizeTombstoneIds(parsed.deletedItemIds);
    const nextState = applyRealmTombstones({
      realmCode,
      ...(realmPassword ? { realmPassword } : {}),
      ...(realmCodeHash ? { realmCodeHash } : {}),
      players,
      items,
      ...(deletedPlayerIds.length > 0 ? { deletedPlayerIds } : {}),
      ...(deletedItemIds.length > 0 ? { deletedItemIds } : {}),
    });
    saveRealmState(nextState);
    return nextState;
  } catch {
    return createStarterRealm();
  }
}

export function saveRealmState(state: RealmState): void {
  try {
    localStorage.setItem(STORAGE_REALM_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Failed to save realm state to localStorage:', err);
  }
}

export function loadActivePlayer(): PlayerId | null {
  try {
    const saved = localStorage.getItem(STORAGE_PLAYER_KEY);
    if (saved && saved.trim() && saved !== 'neon') return saved.trim();
    return null;
  } catch {
    return null;
  }
}

export function saveActivePlayer(playerId: PlayerId | null): void {
  try {
    if (playerId) {
      localStorage.setItem(STORAGE_PLAYER_KEY, playerId);
    } else {
      localStorage.removeItem(STORAGE_PLAYER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isLocalModeFromUrl(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search || '');
    if (!params.has('local')) return false;
    const val = (params.get('local') || '').trim().toLowerCase();
    return val !== '0' && val !== 'false';
  } catch {
    return false;
  }
}

export function loadCloudConfig(): CloudSyncConfig {
  if (isLocalModeFromUrl()) {
    return { enabled: false, projectId: '', apiKey: '' };
  }
  try {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('local') === '1'
    ) {
      return { enabled: false, projectId: '', apiKey: '' };
    }
    const raw = localStorage.getItem(STORAGE_CLOUD_KEY);
    if (!raw) {
      return { enabled: true, projectId: DEFAULT_FIREBASE_PROJECT_ID, apiKey: '' };
    }
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
    const projectId = (parsed.projectId || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
    return {
      enabled: parsed.enabled !== false,
      projectId,
      apiKey: (parsed.apiKey || '').trim(),
    };
  } catch {
    return { enabled: true, projectId: DEFAULT_FIREBASE_PROJECT_ID, apiKey: '' };
  }
}

export function saveCloudConfig(config: CloudSyncConfig): void {
  try {
    localStorage.setItem(STORAGE_CLOUD_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

/**
 * Parses either a full Firebase config JS/JSON snippet or a plain projectId string.
 */
export function parseFirebaseSnippet(input: string): { projectId: string; apiKey: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const projectIdMatch = trimmed.match(/["']?projectId["']?\s*:\s*["']([^"']+)["']/);
  const apiKeyMatch = trimmed.match(/["']?apiKey["']?\s*:\s*["']([^"']+)["']/);

  if (projectIdMatch) {
    return {
      projectId: projectIdMatch[1].trim(),
      apiKey: apiKeyMatch ? apiKeyMatch[1].trim() : '',
    };
  }

  // Fallback: user pasted a plain project ID like "my-craftforge-123"
  if (/^[a-z0-9-]+$/i.test(trimmed)) {
    return { projectId: trimmed, apiKey: '' };
  }

  return null;
}

export function generateItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Merges local and remote realms without losing concurrent creations or grades.
 */
export function mergeRealmStates(local: RealmState, remote: RealmState): RealmState {
  const byId = new Map<string, CraftItem>();

  for (const item of local.items) {
    byId.set(item.id, item);
  }

  for (const rItem of remote.items) {
    const existing = byId.get(rItem.id);
    if (!existing) {
      byId.set(rItem.id, rItem);
    } else {
      // Merge per-player votes without losing concurrent votes from other devices
      const mergedVotes = mergeItemVotes(getItemVotes(existing), getItemVotes(rItem));
      const voteList = Object.values(mergedVotes);
      const mergedAverage =
        voteList.length > 0
          ? Math.round((voteList.reduce((acc, v) => acc + v.score, 0) / voteList.length) * 10) / 10
          : null;
      const latestVoteAt =
        voteList.length > 0
          ? Math.max(...voteList.map((v) => v.votedAt || 0))
          : undefined;

      const localPublished = isItemPublished(existing);
      const remotePublished = isItemPublished(rItem);
      const mergedPublished = localPublished || remotePublished;

      let winner: CraftItem;
      let mergedUpdatedAt: number | undefined;
      if (localPublished && !remotePublished) {
        winner = existing;
        mergedUpdatedAt = existing.updatedAt;
      } else if (!localPublished && remotePublished) {
        winner = rItem;
        mergedUpdatedAt = rItem.updatedAt;
      } else if (localPublished && remotePublished) {
        const eTs = existing.publishedAt || existing.updatedAt || existing.createdAt;
        const rTs = rItem.publishedAt || rItem.updatedAt || rItem.createdAt;
        winner = rTs > eTs ? rItem : existing;
        mergedUpdatedAt = Math.max(existing.updatedAt || 0, rItem.updatedAt || 0) || undefined;
      } else {
        // Both unpublished: pick the newer edit so creator changes sync cleanly across devices
        const eEditTs = existing.updatedAt || existing.createdAt;
        const rEditTs = rItem.updatedAt || rItem.createdAt;
        winner = rEditTs > eEditTs ? rItem : existing;
        mergedUpdatedAt =
          winner.updatedAt ?? (Math.max(existing.updatedAt || 0, rItem.updatedAt || 0) || undefined);
      }

      const mergedPublishedAt = mergedPublished
        ? winner.publishedAt ?? existing.publishedAt ?? rItem.publishedAt
        : undefined;

      // Independently merge hidden state using the latest hiddenUpdatedAt timestamp
      const eHideTs = existing.hiddenUpdatedAt || 0;
      const rHideTs = rItem.hiddenUpdatedAt || 0;
      const hiddenSource = rHideTs > eHideTs ? rItem : eHideTs > rHideTs ? existing : winner;

      const mergedItem: CraftItem = {
        ...winner,
        published: mergedPublished,
        ...(mergedPublishedAt !== undefined ? { publishedAt: mergedPublishedAt } : {}),
        ...(mergedUpdatedAt !== undefined ? { updatedAt: mergedUpdatedAt } : {}),
        votes: mergedVotes,
        grade: mergedAverage,
        gradedAt: latestVoteAt ?? winner.gradedAt,
        hidden: Boolean(hiddenSource.hidden),
        hiddenUpdatedAt: Math.max(eHideTs, rHideTs) || undefined,
      };
      if (!mergedPublished) {
        delete mergedItem.publishedAt;
      }

      byId.set(rItem.id, mergedItem);
    }
  }

  const mergedItems = normalizeStarterDemoItems(Array.from(byId.values()), local.realmCode);

  const mergedPlayers: Record<PlayerId, PlayerProfile> = {
    ...normalizePlayersMap(local.players),
  };
  if (remote.players && typeof remote.players === 'object') {
    for (const [id, rProfile] of Object.entries(remote.players)) {
      if (!id || id === 'neon' || !rProfile?.name) continue;
      const localProfile = mergedPlayers[id];
      const preservedPinHash =
        (rProfile.pinHash && rProfile.pinHash.trim()) ||
        (localProfile?.pinHash && localProfile.pinHash.trim()) ||
        undefined;
      mergedPlayers[id] = {
        ...(localProfile || {}),
        ...rProfile,
        id,
        ...(preservedPinHash ? { pinHash: preservedPinHash } : {}),
      };
    }
  }

  const realmCodeHash = local.realmCodeHash || remote.realmCodeHash;
  const deletedPlayerIds = normalizeTombstoneIds([
    ...(local.deletedPlayerIds || []),
    ...(remote.deletedPlayerIds || []),
  ]);
  const deletedItemIds = normalizeTombstoneIds([
    ...(local.deletedItemIds || []),
    ...(remote.deletedItemIds || []),
  ]);

  return applyRealmTombstones({
    realmCode: local.realmCode,
    ...(local.realmPassword ? { realmPassword: local.realmPassword } : {}),
    ...(realmCodeHash ? { realmCodeHash } : {}),
    players: normalizePlayersMap(mergedPlayers),
    items: mergedItems,
    ...(deletedPlayerIds.length > 0 ? { deletedPlayerIds } : {}),
    ...(deletedItemIds.length > 0 ? { deletedItemIds } : {}),
  });
}

function getFirestoreDocUrl(
  config: CloudSyncConfig,
  realmName: string,
  realmPassword?: string,
  realmCodeHash?: string
): string {
  const safeProject = encodeURIComponent(config.projectId.trim());
  const docId = encodeURIComponent(getRealmDocId(realmName, realmPassword, realmCodeHash));
  const base = `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/(default)/documents/craftforge_realms/${docId}`;
  return config.apiKey ? `${base}?key=${encodeURIComponent(config.apiKey.trim())}` : base;
}

export async function pullRealmFromCloud(
  config: CloudSyncConfig,
  realmName: string,
  realmPassword?: string,
  realmCodeHash?: string
): Promise<RealmState | null> {
  if (!config.enabled || !config.projectId) return null;

  const url = getFirestoreDocUrl(config, realmName, realmPassword, realmCodeHash);
  const res = await fetch(url, { method: 'GET' });

  if (res.status === 404) {
    return null; // Realm does not exist in cloud yet
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Firestore read failed (${res.status}): ${errText.slice(0, 120)}`);
  }

  const doc = (await res.json()) as {
    fields?: {
      payload?: { stringValue?: string };
    };
  };

  const payload = doc.fields?.payload?.stringValue;
  if (!payload) return null;

  const parsed = JSON.parse(payload) as RealmState;
  return parsed;
}

/**
 * Pulls a realm from Firestore trying the canonical case-insensitive hash first,
 * then falling back to legacy case-sensitive hashes so existing realms still work.
 */
export async function pullRealmFromCloudWithFallback(
  config: CloudSyncConfig,
  realmName: string,
  realmPassword: string
): Promise<{ remote: RealmState; matchedHash: string } | null> {
  if (!config.enabled || !config.projectId) return null;
  const candidateHashes = getCandidateRealmHashes(realmName, realmPassword);
  for (const hash of candidateHashes) {
    const remote = await pullRealmFromCloud(config, realmName, realmPassword, hash);
    if (remote) {
      return { remote, matchedHash: hash };
    }
  }
  return null;
}

export async function pushRealmToCloud(
  config: CloudSyncConfig,
  state: RealmState
): Promise<void> {
  if (!config.enabled || !config.projectId) return;

  const hash =
    state.realmCodeHash ||
    (state.realmPassword ? hashRealmSecret(state.realmCode, state.realmPassword) : undefined);

  // Never store plaintext realmPassword in Firestore
  const { realmPassword: _omitPassword, ...cloudSafeState } = state;
  const payloadState: RealmState = {
    ...cloudSafeState,
    ...(hash ? { realmCodeHash: hash } : {}),
  };

  const url = getFirestoreDocUrl(config, state.realmCode, state.realmPassword, hash);
  const body = {
    fields: {
      realmName: { stringValue: state.realmCode },
      realmCodeHash: { stringValue: hash || '' },
      updatedAt: { integerValue: String(Date.now()) },
      payload: { stringValue: JSON.stringify(payloadState) },
    },
  };

  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Firestore write failed (${res.status}): ${errText.slice(0, 120)}`);
  }
}
