import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CraftItem, ItemVote, PlayerProfile, RealmState } from '../../types';
import {
  DEFAULT_FIREBASE_PROJECT_ID,
  DEFAULT_ITEM_CATEGORY,
  DEFAULT_ITEM_RARITY,
  DEFAULT_PLAYERS,
  ITEM_DESCRIPTION_MAX,
  MAX_VOTE_CHANGES,
  PLAYER_ACCENT_COLORS,
  REALM_NAME_MAX,
  REALM_NAME_MIN,
  REALM_PASSWORD_MAX,
  REALM_PASSWORD_MIN,
  STARTER_DEMO_IDS,
  applyRealmTombstones,
  buildDefaultItemDescription,
  canDeleteItem,
  canEditItem,
  canPlayerChangeVote,
  canPublishItem,
  canSeeItemCreator,
  canVoteOnItem,
  createStarterDemoItems,
  createStarterRealm,
  deleteUnpublishedItemInRealm,
  findPlayerByName,
  formatAverageScore,
  generateItemId,
  getCandidateRealmHashes,
  getItemAverageGrade,
  getItemDisplayName,
  getItemVotes,
  getRealmDocId,
  hasDraftableItemContent,
  hashPin,
  hashRealmSecret,
  isDemoItem,
  isItemPublished,
  isItemVisibleToPlayer,
  isLocalModeFromUrl,
  loadActivePlayer,
  loadCloudConfig,
  loadRealmState,
  mergeItemVotes,
  mergeRealmStates,
  normalizeStarterDemoItems,
  parseFirebaseSnippet,
  publishItemInRealm,
  pullRealmFromCloud,
  pullRealmFromCloudWithFallback,
  pushRealmToCloud,
  sanitizeRealmCode,
  sanitizeRealmName,
  saveActivePlayer,
  saveCloudConfig,
  saveRealmState,
  upsertUnpublishedItemInRealm,
  validateItemForPublish,
  validateRealmName,
  validateRealmPassword,
} from '../itemStore';

function makeItem(overrides: Partial<CraftItem> = {}): CraftItem {
  return {
    id: 'item-1',
    realmCode: 'DRAGONKEEP',
    name: 'Crystal Blade',
    description: 'A shining custom sword.',
    category: 'weapon',
    rarity: 'epic',
    enchanted: false,
    pixels: new Array(256).fill(''),
    creatorId: 'p1',
    recipientId: 'all',
    createdAt: 1_770_000_000_000,
    grade: null,
    published: true,
    ...overrides,
  };
}

function makePlayer(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    id: 'p1',
    name: 'Alex',
    avatarId: 'knight',
    color: '#4aedf9',
    ...overrides,
  };
}

describe('itemStore', () => {
  const originalUrl = window.location.href;

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalUrl);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('constants', () => {
    it('exports expected defaults and bounds', () => {
      expect(DEFAULT_FIREBASE_PROJECT_ID).toBe('craftforge-188ce');
      expect(REALM_NAME_MIN).toBe(3);
      expect(REALM_NAME_MAX).toBe(20);
      expect(REALM_PASSWORD_MIN).toBe(4);
      expect(REALM_PASSWORD_MAX).toBe(24);
      expect(MAX_VOTE_CHANGES).toBe(1);
      expect(STARTER_DEMO_IDS.has('starter-emerald-thunderblade')).toBe(true);
      expect(STARTER_DEMO_IDS.has('starter-magma-apple')).toBe(true);
      expect(Object.keys(DEFAULT_PLAYERS)).toEqual(['player1', 'player2']);
      expect(PLAYER_ACCENT_COLORS.length).toBeGreaterThanOrEqual(8);
    });
  });

  describe('realm name & password sanitization, validation, and hashing', () => {
    it('sanitizes realm names and codes cleanly', () => {
      expect(sanitizeRealmName('  dragon-keep_1!  ')).toBe('DRAGON-KEEP_1');
      expect(sanitizeRealmName('my cool realm')).toBe('MYCOOLREALM');
      expect(sanitizeRealmName('a'.repeat(30))).toHaveLength(REALM_NAME_MAX);
      expect(sanitizeRealmName('***')).toBe('');

      expect(sanitizeRealmCode('  emerald_vault  ')).toBe('EMERALD_VAULT');
      expect(sanitizeRealmCode('   ')).toBe('FAMILY-CRAFT');
      expect(sanitizeRealmCode('!!!')).toBe('FAMILY-CRAFT');
    });

    it('validates realm names across all error cases and valid inputs', () => {
      expect(validateRealmName('')).toEqual({
        valid: false,
        cleaned: '',
        error: 'Please enter a Realm Name.',
      });
      expect(validateRealmName('   ')).toMatchObject({ valid: false, cleaned: '' });

      expect(validateRealmName('dragon keep')).toMatchObject({
        valid: false,
        cleaned: 'DRAGONKEEP',
        error: expect.stringContaining('no spaces'),
      });

      expect(validateRealmName('dragon@keep!')).toMatchObject({
        valid: false,
        cleaned: 'DRAGONKEEP',
        error: expect.stringContaining('letters, numbers'),
      });

      expect(validateRealmName('ab')).toMatchObject({
        valid: false,
        cleaned: 'AB',
        error: expect.stringContaining(`${REALM_NAME_MIN}`),
      });

      expect(validateRealmName('a'.repeat(REALM_NAME_MAX + 1))).toMatchObject({
        valid: false,
        cleaned: 'A'.repeat(REALM_NAME_MAX),
        error: expect.stringContaining(`${REALM_NAME_MAX}`),
      });

      expect(validateRealmName('  Dragon_Keep-99  ')).toEqual({
        valid: true,
        cleaned: 'DRAGON_KEEP-99',
      });
    });

    it('validates realm passwords across all error cases and valid inputs', () => {
      expect(validateRealmPassword('')).toEqual({
        valid: false,
        cleaned: '',
        error: 'Please enter a Realm Code (password).',
      });

      expect(validateRealmPassword('pass word')).toMatchObject({
        valid: false,
        cleaned: 'password',
        error: expect.stringContaining('spaces'),
      });

      expect(validateRealmPassword('abc')).toMatchObject({
        valid: false,
        cleaned: 'abc',
        error: expect.stringContaining(`${REALM_PASSWORD_MIN}`),
      });

      expect(validateRealmPassword('x'.repeat(REALM_PASSWORD_MAX + 1))).toMatchObject({
        valid: false,
        cleaned: 'x'.repeat(REALM_PASSWORD_MAX),
        error: expect.stringContaining(`${REALM_PASSWORD_MAX}`),
      });

      expect(validateRealmPassword('  Creeper123  ')).toEqual({
        valid: true,
        cleaned: 'Creeper123',
      });
    });

    it('hashes realm secrets deterministically and case-insensitively', () => {
      const h1 = hashRealmSecret('dragonkeep', 'Creeper123');
      const h2 = hashRealmSecret('DRAGONKEEP', 'creeper123');
      const h3 = hashRealmSecret('  DragonKeep  ', '  CREEPER123  ');
      expect(h1).toMatch(/^[0-9a-f]{16}$/);
      expect(h1).toBe(h2);
      expect(h1).toBe(h3);

      expect(hashRealmSecret('DRAGONKEEP', 'creeper124')).not.toBe(h1);
      expect(hashRealmSecret('OTHERREALM', 'creeper123')).not.toBe(h1);
    });

    it('produces deduplicated candidate hashes with canonical lowercase first', () => {
      expect(getCandidateRealmHashes('DRAGONKEEP', '   ')).toEqual([]);

      // Mixed case with distinct lower, exact, upper, title -> 4 unique hashes
      const mixed = getCandidateRealmHashes('DRAGONKEEP', 'myPass');
      expect(mixed).toHaveLength(4);
      expect(mixed[0]).toBe(hashRealmSecret('DRAGONKEEP', 'myPass'));
      expect(new Set(mixed).size).toBe(4);

      // Lowercase letters -> lower, upper, title (exact === lower) -> 3 unique hashes
      const lower = getCandidateRealmHashes('DRAGONKEEP', 'creeper99');
      expect(lower).toHaveLength(3);
      expect(lower[0]).toBe(hashRealmSecret('DRAGONKEEP', 'creeper99'));

      // Digits only -> all variants identical -> 1 hash
      const digits = getCandidateRealmHashes('DRAGONKEEP', '1234');
      expect(digits).toHaveLength(1);
    });

    it('computes Firestore document IDs from realm name, password, or precomputed hash', () => {
      const expectedHash = hashRealmSecret('DRAGONKEEP', 'pass1234');
      expect(getRealmDocId('dragonkeep', 'pass1234')).toBe(`DRAGONKEEP__${expectedHash}`);
      expect(getRealmDocId('dragonkeep', 'pass1234', 'customhash123456')).toBe(
        'DRAGONKEEP__customhash123456'
      );
      expect(getRealmDocId('dragonkeep')).toBe('DRAGONKEEP');
      expect(getRealmDocId('   ')).toBe('FAMILY-CRAFT');
    });
  });

  describe('player & PIN helpers', () => {
    it('hashes PINs deterministically per player name (case-insensitive & trimmed)', () => {
      const pinA = hashPin('Alex', '123');
      const pinB = hashPin('  alex  ', ' 123 ');
      const pinOtherUser = hashPin('Steve', '123');
      const pinOtherCode = hashPin('Alex', '124');

      expect(pinA).toMatch(/^pinv1:[0-9a-f]{16}$/);
      expect(pinA).toBe(pinB);
      expect(pinA).not.toBe(pinOtherUser);
      expect(pinA).not.toBe(pinOtherCode);
    });

    it('finds players by name case-insensitively with whitespace trimming', () => {
      const players: Record<string, PlayerProfile> = {
        p1: makePlayer({ id: 'p1', name: '  Alex  ' }),
        p2: makePlayer({ id: 'p2', name: 'Steve' }),
      };
      expect(findPlayerByName(players, 'alex')?.id).toBe('p1');
      expect(findPlayerByName(players, '  STEVE ')?.id).toBe('p2');
      expect(findPlayerByName(players, '')).toBeUndefined();
      expect(findPlayerByName(players, '   ')).toBeUndefined();
      expect(findPlayerByName(players, 'Herobrine')).toBeUndefined();
    });
  });

  describe('voting, scoring, and history helpers', () => {
    it('normalizes item votes, clamps scores & changesUsed, filters invalid entries, and preserves history', () => {
      const item = makeItem({
        createdAt: 1000,
        gradedAt: 2000,
        votes: {
          p2: {
            playerId: ' p2 ',
            score: 14.6,
            comment: '  Awesome!  ',
            votedAt: 3000,
            changesUsed: 5,
            history: [
              { score: -2, comment: '  first try  ', votedAt: 2500 },
              { score: 7.4, comment: '   ', votedAt: undefined as unknown as number },
              { score: Number.NaN, votedAt: 2600 },
              null as unknown as { score: number; votedAt: number },
            ],
          },
          p3: {
            playerId: '',
            score: 6.4,
            comment: '   ',
            votedAt: undefined as unknown as number,
            changesUsed: -1,
          },
          neon: {
            playerId: 'neon',
            score: 10,
            votedAt: 3000,
            changesUsed: 0,
          },
          all: {
            playerId: 'all',
            score: 10,
            votedAt: 3000,
            changesUsed: 0,
          },
          badScore: {
            playerId: 'badScore',
            score: Number.NaN,
            votedAt: 3000,
            changesUsed: 0,
          },
          nullEntry: null as unknown as ItemVote,
        },
      });

      const votes = getItemVotes(item);
      expect(Object.keys(votes).sort()).toEqual(['p2', 'p3']);
      expect(votes.p2).toEqual({
        playerId: 'p2',
        score: 10,
        comment: 'Awesome!',
        votedAt: 3000,
        changesUsed: MAX_VOTE_CHANGES,
        history: [
          { score: 0, comment: 'first try', votedAt: 2500 },
          { score: 7, votedAt: 3000 },
        ],
      });
      expect(votes.p3).toEqual({
        playerId: 'p3',
        score: 6,
        votedAt: 2000,
        changesUsed: 0,
      });
      expect(votes.p3.comment).toBeUndefined();
    });

    it('migrates legacy single-recipient grade when votes map is empty', () => {
      const legacy = makeItem({
        recipientId: 'p2',
        grade: 8.6,
        gradeComment: '  Super cool! ',
        gradedAt: 5000,
        votes: undefined,
      });

      const votes = getItemVotes(legacy);
      expect(votes).toEqual({
        p2: {
          playerId: 'p2',
          score: 9,
          comment: 'Super cool!',
          votedAt: 5000,
          changesUsed: 0,
        },
      });

      // Does not migrate when recipientId is 'neon' or 'all' or grade is null
      expect(getItemVotes(makeItem({ recipientId: 'all', grade: 9 }))).toEqual({});
      expect(getItemVotes(makeItem({ recipientId: 'neon', grade: 9 }))).toEqual({});
      expect(getItemVotes(makeItem({ recipientId: 'p2', grade: null }))).toEqual({});
    });

    it('calculates average grade and formats scores cleanly', () => {
      expect(getItemAverageGrade(makeItem())).toEqual({ average: null, count: 0 });

      const item = makeItem({
        votes: {
          p2: { playerId: 'p2', score: 9, votedAt: 100, changesUsed: 0 },
          p3: { playerId: 'p3', score: 8, votedAt: 200, changesUsed: 0 },
          p4: { playerId: 'p4', score: 10, votedAt: 300, changesUsed: 0 },
        },
      });
      expect(getItemAverageGrade(item)).toEqual({ average: 9, count: 3 });

      expect(formatAverageScore(9)).toBe('9');
      expect(formatAverageScore(9.0)).toBe('9');
      expect(formatAverageScore(8.96)).toBe('9');
      expect(formatAverageScore(8.5)).toBe('8.5');
      expect(formatAverageScore(8.3333)).toBe('8.3');
      expect(formatAverageScore(8.6666)).toBe('8.7');
    });

    it('checks vote change eligibility against MAX_VOTE_CHANGES', () => {
      expect(canPlayerChangeVote(undefined)).toBe(true);
      expect(
        canPlayerChangeVote({ playerId: 'p2', score: 7, votedAt: 1, changesUsed: 0 })
      ).toBe(true);
      expect(
        canPlayerChangeVote({ playerId: 'p2', score: 9, votedAt: 2, changesUsed: 1 })
      ).toBe(false);
    });

    it('merges concurrent votes preferring higher changesUsed, then newer votedAt, preserving history', () => {
      const localVotes: Record<string, ItemVote> = {
        p2: {
          playerId: 'p2',
          score: 7,
          votedAt: 1000,
          changesUsed: 0,
          history: [{ score: 5, votedAt: 500 }],
        },
        p3: {
          playerId: 'p3',
          score: 9,
          votedAt: 2000,
          changesUsed: 1,
          history: [{ score: 6, votedAt: 1000 }],
        },
        p4: {
          playerId: 'p4',
          score: 8,
          votedAt: 3000,
          changesUsed: 0,
        },
      };

      const remoteVotes: Record<string, ItemVote> = {
        // Higher changesUsed than local -> remote wins, preserves local history if remote has none
        p2: {
          playerId: 'p2',
          score: 10,
          votedAt: 900,
          changesUsed: 1,
        },
        // Lower changesUsed than local -> local wins
        p3: {
          playerId: 'p3',
          score: 4,
          votedAt: 9999,
          changesUsed: 0,
        },
        // Equal changesUsed, newer votedAt -> remote wins
        p4: {
          playerId: 'p4',
          score: 6,
          votedAt: 4000,
          changesUsed: 0,
        },
        // New remote voter -> added
        p5: {
          playerId: 'p5',
          score: 10,
          votedAt: 1500,
          changesUsed: 0,
        },
      };

      const merged = mergeItemVotes(localVotes, remoteVotes);
      expect(merged.p2.score).toBe(10);
      expect(merged.p2.changesUsed).toBe(1);
      expect(merged.p2.history).toEqual([{ score: 5, votedAt: 500 }]);
      expect(merged.p3.score).toBe(9);
      expect(merged.p4.score).toBe(6);
      expect(merged.p5.score).toBe(10);
    });
  });

  describe('item visibility, publish permissions, voting rules & blind-crafter logic', () => {
    it('identifies demo items via flag, neon creator, or starter ID', () => {
      expect(isDemoItem({ id: 'x', isDemo: true, creatorId: 'p1' })).toBe(true);
      expect(isDemoItem({ id: 'x', creatorId: 'neon' })).toBe(true);
      expect(isDemoItem({ id: 'starter-emerald-thunderblade', creatorId: 'p1' })).toBe(true);
      expect(isDemoItem({ id: 'custom-1', creatorId: 'p1' })).toBe(false);
    });

    it('treats undefined published as true and demo items as always published', () => {
      expect(isItemPublished({ id: 'x', creatorId: 'p1', published: undefined })).toBe(true);
      expect(isItemPublished({ id: 'x', creatorId: 'p1', published: true })).toBe(true);
      expect(isItemPublished({ id: 'x', creatorId: 'p1', published: false })).toBe(false);
      expect(isItemPublished({ id: 'x', creatorId: 'neon', published: false })).toBe(true);
    });

    it('restricts unpublished draft visibility, editing, and publishing to creator only', () => {
      const draft = makeItem({ creatorId: 'p1', published: false });
      const published = makeItem({ creatorId: 'p1', published: true });
      const demo = createStarterDemoItems('REALM')[0];

      // Visibility
      expect(isItemVisibleToPlayer(draft, 'p1')).toBe(true);
      expect(isItemVisibleToPlayer(draft, 'p2')).toBe(false);
      expect(isItemVisibleToPlayer(draft, null)).toBe(false);
      expect(isItemVisibleToPlayer(published, 'p2')).toBe(true);
      expect(isItemVisibleToPlayer(published, null)).toBe(true);

      // Edit & Publish permissions
      expect(canEditItem(draft, 'p1')).toBe(true);
      expect(canEditItem(draft, 'p2')).toBe(false);
      expect(canEditItem(draft, null)).toBe(false);
      expect(canEditItem(published, 'p1')).toBe(false);
      expect(canEditItem(demo, 'neon')).toBe(false);

      expect(canPublishItem(draft, 'p1')).toBe(true);
      expect(canPublishItem(draft, 'p2')).toBe(false);
      expect(canPublishItem(published, 'p1')).toBe(false);
      expect(canPublishItem(demo, 'neon')).toBe(false);
    });

    it('enforces voting rules (no self-vote, no hidden, no unpublished, allows voting on demos)', () => {
      const pubItem = makeItem({ creatorId: 'p1', published: true, hidden: false });
      const hiddenItem = makeItem({ creatorId: 'p1', published: true, hidden: true });
      const draftItem = makeItem({ creatorId: 'p1', published: false, hidden: false });
      const demoItem = createStarterDemoItems('REALM')[0];

      expect(canVoteOnItem(pubItem, 'p2')).toBe(true);
      expect(canVoteOnItem(pubItem, 'p1')).toBe(false); // cannot self-vote
      expect(canVoteOnItem(pubItem, null)).toBe(false);
      expect(canVoteOnItem(hiddenItem, 'p2')).toBe(false);
      expect(canVoteOnItem(draftItem, 'p2')).toBe(false);
      expect(canVoteOnItem(demoItem, 'p1')).toBe(true);
    });

    it('hides item crafter until current player votes (blind-crafter regression d89c2d6)', () => {
      const unvotedByP2 = makeItem({
        creatorId: 'p1',
        votes: {
          p3: { playerId: 'p3', score: 10, votedAt: 100, changesUsed: 0 },
        },
      });
      const votedByP2 = makeItem({
        creatorId: 'p1',
        votes: {
          p2: { playerId: 'p2', score: 8, votedAt: 200, changesUsed: 0 },
        },
      });

      expect(canSeeItemCreator(unvotedByP2, null)).toBe(false);
      expect(canSeeItemCreator(unvotedByP2, 'p1')).toBe(true); // own item always visible
      expect(canSeeItemCreator(unvotedByP2, 'p2')).toBe(false); // p3 voted, not p2!
      expect(canSeeItemCreator(unvotedByP2, 'p3')).toBe(true); // p3 voted
      expect(canSeeItemCreator(votedByP2, 'p2')).toBe(true); // revealed after p2 votes
    });
  });

  describe('starter demo items & normalization', () => {
    it('creates starter demo items with valid 16x16 pixel grids and fixed older timestamps', () => {
      const demos = createStarterDemoItems('MY-REALM');
      expect(demos).toHaveLength(2);
      for (const demo of demos) {
        expect(demo.realmCode).toBe('MY-REALM');
        expect(demo.isDemo).toBe(true);
        expect(demo.published).toBe(true);
        expect(demo.creatorId).toBe('neon');
        expect(demo.pixels).toHaveLength(256);
        expect(demo.pixels.some((p) => p !== '')).toBe(true);
      }
    });

    it('preserves votes/comments on starter demos and sorts newest first', () => {
      const userItem = makeItem({ id: 'u1', createdAt: Date.UTC(2026, 5, 1) });
      const ratedDemo = {
        ...createStarterDemoItems('REALM')[0],
        votes: {
          p1: { playerId: 'p1', score: 9, comment: 'Sharp!', votedAt: 9999, changesUsed: 0 },
        },
        gradeComment: 'Sharp!',
        gradedAt: 9999,
      };
      const staleExtraDemo = makeItem({ id: 'old-demo', isDemo: true });

      const normalized = normalizeStarterDemoItems([ratedDemo, userItem, staleExtraDemo], 'REALM');
      expect(normalized.map((i) => i.id)).toEqual([
        'u1',
        'starter-emerald-thunderblade',
        'starter-magma-apple',
      ]);
      const thunderblade = normalized.find((i) => i.id === 'starter-emerald-thunderblade')!;
      expect(thunderblade.grade).toBe(9);
      expect(thunderblade.votes?.p1.score).toBe(9);
      expect(thunderblade.gradeComment).toBe('Sharp!');
      expect(thunderblade.gradedAt).toBe(9999);
    });
  });

  describe('tombstones (regression 564decd)', () => {
    it('strips deleted items, deleted players, items by deleted players, and votes by deleted players', () => {
      const state: RealmState = {
        realmCode: 'DRAGONKEEP',
        players: {
          p1: makePlayer({ id: 'p1', name: 'Alex' }),
          p2: makePlayer({ id: 'p2', name: 'Steve' }),
        },
        items: [
          makeItem({
            id: 'keep-recalc',
            creatorId: 'p1',
            votes: {
              p2: { playerId: 'p2', score: 2, votedAt: 100, changesUsed: 0 },
              p3: { playerId: 'p3', score: 10, votedAt: 200, changesUsed: 0 },
            },
            grade: 6,
            gradedAt: 200,
          }),
          makeItem({
            id: 'keep-cleared',
            creatorId: 'p1',
            votes: {
              p2: { playerId: 'p2', score: 5, votedAt: 150, changesUsed: 0 },
            },
            grade: 5,
            gradedAt: 150,
          }),
          makeItem({ id: 'by-deleted-player', creatorId: 'p2' }),
          makeItem({ id: 'deleted-item', creatorId: 'p1' }),
          ...createStarterDemoItems('DRAGONKEEP'),
        ],
        deletedPlayerIds: [' p2 ', 'p2', '', 123 as unknown as string],
        deletedItemIds: ['deleted-item', 'deleted-item', '  '],
      };

      const cleaned = applyRealmTombstones(state);
      expect(Object.keys(cleaned.players)).toEqual(['p1']);
      expect(cleaned.deletedPlayerIds).toEqual(['p2']);
      expect(cleaned.deletedItemIds).toEqual(['deleted-item']);

      const ids = cleaned.items.map((i) => i.id);
      expect(ids).toContain('keep-recalc');
      expect(ids).toContain('keep-cleared');
      expect(ids).toContain('starter-emerald-thunderblade');
      expect(ids).not.toContain('by-deleted-player');
      expect(ids).not.toContain('deleted-item');

      const recalc = cleaned.items.find((i) => i.id === 'keep-recalc')!;
      expect(Object.keys(recalc.votes || {})).toEqual(['p3']);
      expect(recalc.grade).toBe(10);
      expect(recalc.gradedAt).toBe(200);

      const cleared = cleaned.items.find((i) => i.id === 'keep-cleared')!;
      expect(cleared.votes).toEqual({});
      expect(cleared.grade).toBeNull();
      expect(cleared.gradedAt).toBeUndefined();
    });
  });

  describe('localStorage persistence, offline ?local=1 mode & cloud config', () => {
    it('creates and persists a starter realm when localStorage is empty', () => {
      const state = loadRealmState();
      expect(state.realmCode).toBe('FAMILY-CRAFT');
      expect(state.players).toEqual({});
      expect(state.items).toHaveLength(2);
      expect(localStorage.getItem('craftforge_realm_v1')).not.toBeNull();
    });

    it('loads saved realm, normalizes players/demos/tombstones, and recovers from corrupted JSON', () => {
      const raw = {
        realmCode: 'my-realm',
        realmPassword: 'secret99',
        players: {
          p1: { id: 'p1', name: 'Alex', pinHash: 'pinv1:abcdef0123456789' },
          neon: { id: 'neon', name: 'Neon' },
          nameless: { id: 'nameless', name: '   ' },
          gone: { id: 'gone', name: 'Ghost' },
        },
        items: [makeItem({ id: 'i1', creatorId: 'p1' }), makeItem({ id: 'i-del', creatorId: 'p1' })],
        deletedPlayerIds: ['gone'],
        deletedItemIds: ['i-del'],
      };
      localStorage.setItem('craftforge_realm_v1', JSON.stringify(raw));

      const loaded = loadRealmState();
      expect(loaded.realmCode).toBe('MY-REALM');
      expect(loaded.realmPassword).toBe('secret99');
      expect(loaded.realmCodeHash).toBe(hashRealmSecret('MY-REALM', 'secret99'));
      expect(Object.keys(loaded.players)).toEqual(['p1']);
      expect(loaded.players.p1.avatarId).toBe('knight');
      expect(loaded.players.p1.color).toBe(PLAYER_ACCENT_COLORS[0]);
      expect(loaded.players.p1.pinHash).toBe('pinv1:abcdef0123456789');
      expect(loaded.items.map((i) => i.id)).toContain('i1');
      expect(loaded.items.map((i) => i.id)).not.toContain('i-del');

      // Corrupted JSON falls back cleanly
      localStorage.setItem('craftforge_realm_v1', '{broken-json');
      const fallback = loadRealmState();
      expect(fallback.realmCode).toBe('FAMILY-CRAFT');
      expect(fallback.items).toHaveLength(2);
    });

    it('handles saveRealmState localStorage errors gracefully', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      expect(() => saveRealmState(createStarterRealm('TEST'))).not.toThrow();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('persists and loads active player, filtering neon and blank values', () => {
      expect(loadActivePlayer()).toBeNull();
      saveActivePlayer('player1');
      expect(loadActivePlayer()).toBe('player1');

      localStorage.setItem('craftforge_active_player_v1', 'neon');
      expect(loadActivePlayer()).toBeNull();

      localStorage.setItem('craftforge_active_player_v1', '   ');
      expect(loadActivePlayer()).toBeNull();

      saveActivePlayer(null);
      expect(loadActivePlayer()).toBeNull();
    });

    it('detects ?local=1 offline mode from URL and disables cloud sync accordingly', () => {
      expect(isLocalModeFromUrl()).toBe(false);
      expect(loadCloudConfig()).toEqual({
        enabled: true,
        projectId: DEFAULT_FIREBASE_PROJECT_ID,
        apiKey: '',
      });

      window.history.replaceState(null, '', '/?local=1');
      expect(isLocalModeFromUrl()).toBe(true);
      expect(loadCloudConfig()).toEqual({ enabled: false, projectId: '', apiKey: '' });

      window.history.replaceState(null, '', '/?local=true');
      expect(isLocalModeFromUrl()).toBe(true);

      window.history.replaceState(null, '', '/?local=');
      expect(isLocalModeFromUrl()).toBe(true);

      window.history.replaceState(null, '', '/?local=0');
      expect(isLocalModeFromUrl()).toBe(false);

      window.history.replaceState(null, '', '/?local=false');
      expect(isLocalModeFromUrl()).toBe(false);
    });

    it('persists and recovers cloud config from localStorage', () => {
      saveCloudConfig({ enabled: false, projectId: '  custom-proj  ', apiKey: '  key123  ' });
      expect(loadCloudConfig()).toEqual({
        enabled: false,
        projectId: 'custom-proj',
        apiKey: 'key123',
      });

      // Empty projectId falls back to default
      localStorage.setItem('craftforge_cloud_config_v1', JSON.stringify({ projectId: '  ' }));
      expect(loadCloudConfig()).toEqual({
        enabled: true,
        projectId: DEFAULT_FIREBASE_PROJECT_ID,
        apiKey: '',
      });

      // Corrupted JSON falls back to default
      localStorage.setItem('craftforge_cloud_config_v1', 'not-json');
      expect(loadCloudConfig()).toEqual({
        enabled: true,
        projectId: DEFAULT_FIREBASE_PROJECT_ID,
        apiKey: '',
      });
    });

    it('parses Firebase config snippets and plain project IDs', () => {
      expect(parseFirebaseSnippet('')).toBeNull();
      expect(parseFirebaseSnippet('   ')).toBeNull();
      expect(
        parseFirebaseSnippet(`const firebaseConfig = {
          apiKey: "AIzaSyTestKey123",
          projectId: "my-craftforge-app"
        };`)
      ).toEqual({
        projectId: 'my-craftforge-app',
        apiKey: 'AIzaSyTestKey123',
      });
      expect(parseFirebaseSnippet(`{ 'projectId': 'only-proj' }`)).toEqual({
        projectId: 'only-proj',
        apiKey: '',
      });
      expect(parseFirebaseSnippet('plain-project-42')).toEqual({
        projectId: 'plain-project-42',
        apiKey: '',
      });
      expect(parseFirebaseSnippet('not a valid snippet!')).toBeNull();
    });

    it('generates unique item IDs via crypto.randomUUID and fallback', () => {
      const id1 = generateItemId();
      const id2 = generateItemId();
      expect(id1).toBeTruthy();
      expect(id1).not.toBe(id2);

      // Fallback when crypto.randomUUID is unavailable
      vi.stubGlobal('crypto', {});
      const fallbackId = generateItemId();
      expect(fallbackId).toMatch(/^item-\d+-[a-z0-9]+$/);
    });
  });

  describe('mergeRealmStates', () => {
    it('merges disjoint items, concurrent votes, publish precedence, draft edits, hidden timestamps, players, and tombstones', () => {
      const local: RealmState = {
        realmCode: 'DRAGONKEEP',
        realmPassword: 'secret',
        realmCodeHash: 'localhash',
        players: {
          p1: makePlayer({ id: 'p1', name: 'Alex', pinHash: 'pinv1:1111111111111111' }),
          pDeletedRemote: makePlayer({ id: 'pDeletedRemote', name: 'OldPlayer' }),
        },
        items: [
          makeItem({ id: 'local-only', createdAt: 5000 }),
          // Local published vs remote unpublished -> published wins
          makeItem({
            id: 'pub-vs-draft',
            name: 'Published Sword',
            published: true,
            publishedAt: 3000,
            updatedAt: 3000,
            votes: { p2: { playerId: 'p2', score: 8, votedAt: 3100, changesUsed: 0 } },
          }),
          // Local unpublished vs remote published -> remote published wins
          makeItem({
            id: 'draft-vs-pub',
            name: 'Old Draft Name',
            published: false,
            updatedAt: 9000,
          }),
          // Both unpublished -> newer updatedAt wins
          makeItem({
            id: 'both-drafts',
            name: 'Draft v1',
            published: false,
            updatedAt: 1000,
          }),
          // Independent hiddenUpdatedAt merge
          makeItem({
            id: 'hidden-merge',
            name: 'Older Content',
            published: true,
            publishedAt: 1000,
            hidden: true,
            hiddenUpdatedAt: 9000,
          }),
          // Deleted on remote -> must NOT be resurrected!
          makeItem({ id: 'deleted-on-remote', creatorId: 'p1' }),
        ],
        deletedItemIds: ['deleted-on-local'],
      };

      const remote: RealmState = {
        realmCode: 'DRAGONKEEP',
        realmCodeHash: 'remotehash',
        players: {
          p1: makePlayer({ id: 'p1', name: 'Alex Updated' }), // no pinHash -> local pinHash preserved
          p2: makePlayer({ id: 'p2', name: 'Steve', pinHash: 'pinv1:2222222222222222' }),
        },
        items: [
          makeItem({ id: 'remote-only', createdAt: 6000 }),
          makeItem({
            id: 'pub-vs-draft',
            name: 'Stale Draft',
            published: false,
            updatedAt: 9999,
            votes: { p3: { playerId: 'p3', score: 10, votedAt: 3200, changesUsed: 0 } },
          }),
          makeItem({
            id: 'draft-vs-pub',
            name: 'Published From Remote',
            published: true,
            publishedAt: 4000,
          }),
          makeItem({
            id: 'both-drafts',
            name: 'Draft v2',
            published: false,
            updatedAt: 2000,
          }),
          makeItem({
            id: 'hidden-merge',
            name: 'Newer Content',
            published: true,
            publishedAt: 5000,
            hidden: false,
            hiddenUpdatedAt: 2000,
          }),
          // Deleted on local -> must NOT be resurrected!
          makeItem({ id: 'deleted-on-local', creatorId: 'p2' }),
        ],
        deletedItemIds: ['deleted-on-remote'],
        deletedPlayerIds: ['pDeletedRemote'],
      };

      const merged = mergeRealmStates(local, remote);
      expect(merged.realmPassword).toBe('secret');
      expect(merged.realmCodeHash).toBe('localhash');

      // Players merged & tombstoned
      expect(Object.keys(merged.players).sort()).toEqual(['p1', 'p2']);
      expect(merged.players.p1.name).toBe('Alex Updated');
      expect(merged.players.p1.pinHash).toBe('pinv1:1111111111111111');
      expect(merged.players.p2.pinHash).toBe('pinv1:2222222222222222');

      const byId = new Map(merged.items.map((i) => [i.id, i]));
      expect(byId.has('local-only')).toBe(true);
      expect(byId.has('remote-only')).toBe(true);
      expect(byId.has('deleted-on-local')).toBe(false);
      expect(byId.has('deleted-on-remote')).toBe(false);
      expect(merged.deletedItemIds).toEqual(['deleted-on-local', 'deleted-on-remote']);
      expect(merged.deletedPlayerIds).toEqual(['pDeletedRemote']);

      // Published beats unpublished in both directions + concurrent votes merged
      const pubVsDraft = byId.get('pub-vs-draft')!;
      expect(pubVsDraft.published).toBe(true);
      expect(pubVsDraft.name).toBe('Published Sword');
      expect(pubVsDraft.grade).toBe(9); // average of 8 and 10
      expect(Object.keys(pubVsDraft.votes || {}).sort()).toEqual(['p2', 'p3']);

      const draftVsPub = byId.get('draft-vs-pub')!;
      expect(draftVsPub.published).toBe(true);
      expect(draftVsPub.name).toBe('Published From Remote');

      // Both unpublished -> newer draft wins and publishedAt omitted
      const bothDrafts = byId.get('both-drafts')!;
      expect(bothDrafts.published).toBe(false);
      expect(bothDrafts.name).toBe('Draft v2');
      expect(bothDrafts.publishedAt).toBeUndefined();

      // Independent hiddenUpdatedAt merge: newer content from remote, newer hidden=true from local
      const hiddenItem = byId.get('hidden-merge')!;
      expect(hiddenItem.name).toBe('Newer Content');
      expect(hiddenItem.hidden).toBe(true);
      expect(hiddenItem.hiddenUpdatedAt).toBe(9000);
    });
  });

  describe('cloud sync (Firestore REST API)', () => {
    const cloudConfig = {
      enabled: true,
      projectId: 'craftforge-188ce',
      apiKey: 'test-key',
    };

    it('pullRealmFromCloud skips fetch when disabled or missing projectId', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      expect(await pullRealmFromCloud({ enabled: false, projectId: 'p', apiKey: '' }, 'REALM')).toBeNull();
      expect(await pullRealmFromCloud({ enabled: true, projectId: '', apiKey: '' }, 'REALM')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('pullRealmFromCloud handles 200 payload, 404, missing payload field, and HTTP errors', async () => {
      const sampleState = createStarterRealm('DRAGONKEEP');
      const fetchMock = vi
        .fn()
        // 1) 200 valid payload
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            fields: { payload: { stringValue: JSON.stringify(sampleState) } },
          }),
        })
        // 2) 404 not found
        .mockResolvedValueOnce({ ok: false, status: 404 })
        // 3) 200 empty doc (no payload)
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ fields: {} }) })
        // 4) 500 error
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
          text: async () => 'boom',
        });

      vi.stubGlobal('fetch', fetchMock);

      const pulled = await pullRealmFromCloud(cloudConfig, 'DRAGONKEEP', 'pass1234');
      expect(pulled?.realmCode).toBe('DRAGONKEEP');
      const firstUrl = fetchMock.mock.calls[0][0] as string;
      expect(firstUrl).toContain('firestore.googleapis.com/v1/projects/craftforge-188ce');
      expect(firstUrl).toContain('?key=test-key');

      expect(await pullRealmFromCloud(cloudConfig, 'DRAGONKEEP', 'pass1234')).toBeNull();
      expect(await pullRealmFromCloud(cloudConfig, 'DRAGONKEEP', 'pass1234')).toBeNull();
      await expect(pullRealmFromCloud(cloudConfig, 'DRAGONKEEP', 'pass1234')).rejects.toThrow(
        'Firestore read failed (500): boom'
      );
    });

    it('pullRealmFromCloudWithFallback tries canonical lowercase hash first then legacy case variants', async () => {
      const candidates = getCandidateRealmHashes('DRAGONKEEP', 'MyPass');
      expect(candidates.length).toBeGreaterThanOrEqual(2);
      const legacyHash = candidates[1];
      const remoteRealm = createStarterRealm('DRAGONKEEP');

      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes(legacyHash)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              fields: { payload: { stringValue: JSON.stringify(remoteRealm) } },
            }),
          };
        }
        return { ok: false, status: 404 };
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await pullRealmFromCloudWithFallback(cloudConfig, 'DRAGONKEEP', 'MyPass');
      expect(res).not.toBeNull();
      expect(res?.matchedHash).toBe(legacyHash);
      expect(res?.remote.realmCode).toBe('DRAGONKEEP');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // Returns null when disabled or all hashes 404
      expect(
        await pullRealmFromCloudWithFallback({ ...cloudConfig, enabled: false }, 'DRAGONKEEP', 'MyPass')
      ).toBeNull();

      fetchMock.mockResolvedValue({ ok: false, status: 404 });
      expect(await pullRealmFromCloudWithFallback(cloudConfig, 'DRAGONKEEP', 'MyPass')).toBeNull();
    });

    it('pushRealmToCloud sends PATCH without plaintext realmPassword and surfaces write errors', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: true, status: 200 })
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          text: async () => 'Permission denied',
        });
      vi.stubGlobal('fetch', fetchMock);

      // Skips when disabled
      await pushRealmToCloud({ ...cloudConfig, enabled: false }, createStarterRealm('DRAGONKEEP'));
      expect(fetchMock).not.toHaveBeenCalled();

      const state = createStarterRealm('DRAGONKEEP', 'TopSecret99');
      await pushRealmToCloud({ enabled: true, projectId: 'craftforge-188ce', apiKey: '' }, state);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.method).toBe('PATCH');
      expect(url).not.toContain('?key=');
      expect(url).toContain(hashRealmSecret('DRAGONKEEP', 'TopSecret99'));

      const body = JSON.parse(init.body as string);
      expect(body.fields.realmName.stringValue).toBe('DRAGONKEEP');
      expect(body.fields.realmCodeHash.stringValue).toBe(hashRealmSecret('DRAGONKEEP', 'TopSecret99'));

      const serializedPayload = body.fields.payload.stringValue as string;
      expect(serializedPayload).not.toContain('TopSecret99');
      const parsedPayload = JSON.parse(serializedPayload) as RealmState;
      expect(parsedPayload.realmPassword).toBeUndefined();
      expect(parsedPayload.realmCodeHash).toBe(hashRealmSecret('DRAGONKEEP', 'TopSecret99'));

      await expect(pushRealmToCloud(cloudConfig, state)).rejects.toThrow(
        'Firestore write failed (403): Permission denied'
      );
    });
  });

  describe('unified auto-save, publish validation, and unpublished deletion', () => {
    function makeBlankInput(
      overrides: Partial<{
        name: string;
        description: string;
        category: CraftItem['category'];
        rarity: CraftItem['rarity'];
        enchanted: boolean;
        pixels: string[];
      }> = {}
    ) {
      return {
        name: '',
        description: '',
        category: DEFAULT_ITEM_CATEGORY,
        rarity: DEFAULT_ITEM_RARITY,
        enchanted: false,
        pixels: Array(256).fill(''),
        ...overrides,
      };
    }

    it('hasDraftableItemContent gates initial draft creation strictly on content (ignoring blank canvas, whitespace, and category/rarity)', () => {
      expect(hasDraftableItemContent(makeBlankInput())).toBe(false);
      expect(hasDraftableItemContent(makeBlankInput({ name: '   ', description: '\t\n' }))).toBe(
        false
      );
      expect(
        hasDraftableItemContent(makeBlankInput({ category: 'armor', rarity: 'legendary' }))
      ).toBe(false);

      const painted = Array(256).fill('');
      painted[4] = '#ff0000';
      expect(hasDraftableItemContent(makeBlankInput({ pixels: painted }))).toBe(true);
      expect(hasDraftableItemContent(makeBlankInput({ name: 'Blade' }))).toBe(true);
      expect(hasDraftableItemContent(makeBlankInput({ description: 'Sharp' }))).toBe(true);
      expect(hasDraftableItemContent(makeBlankInput({ enchanted: true }))).toBe(true);
    });

    it('getItemDisplayName, buildDefaultItemDescription, and validateItemForPublish handle incomplete and complete items', () => {
      expect(getItemDisplayName({ name: '' })).toBe('Untitled Item');
      expect(getItemDisplayName({ name: '   ' })).toBe('Untitled Item');
      expect(getItemDisplayName({ name: '  Frost Axe  ' })).toBe('Frost Axe');
      expect(buildDefaultItemDescription('weapon', 'epic', 'Alex')).toBe(
        'A custom epic weapon crafted by Alex!'
      );

      const blankPixels = Array(256).fill('');
      const painted = [...blankPixels];
      painted[0] = '#00ff00';

      const missingBoth = validateItemForPublish({ name: '', pixels: blankPixels });
      expect(missingBoth.valid).toBe(false);
      expect(missingBoth.missingArt).toBe(true);
      expect(missingBoth.missingName).toBe(true);
      expect(missingBoth.shortHint).toBe('Draw art & add a name to publish');

      const missingName = validateItemForPublish({ name: '   ', pixels: painted });
      expect(missingName.valid).toBe(false);
      expect(missingName.missingArt).toBe(false);
      expect(missingName.missingName).toBe(true);
      expect(missingName.shortHint).toBe('Add a name to publish');

      const missingArt = validateItemForPublish({ name: 'Ghost Blade', pixels: blankPixels });
      expect(missingArt.valid).toBe(false);
      expect(missingArt.missingArt).toBe(true);
      expect(missingArt.missingName).toBe(false);
      expect(missingArt.shortHint).toBe('Draw art to publish');

      const valid = validateItemForPublish({ name: 'Ruby Sword', pixels: painted });
      expect(valid).toEqual({ valid: true, missingArt: false, missingName: false });
    });

    it('upsertUnpublishedItemInRealm auto-creates on first edit, preserves trailing whitespace, caps lengths, and enforces editability', () => {
      const realm = createStarterRealm('AUTO', 'pass123');
      expect(upsertUnpublishedItemInRealm(realm, 'p1', null, makeBlankInput())).toBeNull();

      const created = upsertUnpublishedItemInRealm(
        realm,
        'p1',
        null,
        makeBlankInput({
          name: 'Flame ',
          description: 'Burns ',
          category: 'armor',
          rarity: 'legendary',
        }),
        1000
      );
      expect(created).not.toBeNull();
      expect(created!.created).toBe(true);

      const item = created!.realm.items.find((i) => i.id === created!.itemId)!;
      expect(isItemPublished(item)).toBe(false);
      expect(item.name).toBe('Flame ');
      expect(item.description).toBe('Burns ');
      expect(item.category).toBe('armor');
      expect(item.rarity).toBe('legendary');
      expect(canDeleteItem(item, 'p1')).toBe(true);
      expect(canDeleteItem(item, 'p2')).toBe(false);
      expect(isItemVisibleToPlayer(item, 'p1')).toBe(true);
      expect(isItemVisibleToPlayer(item, 'p2')).toBe(false);

      // Update in place caps lengths and refuses other players
      expect(
        upsertUnpublishedItemInRealm(created!.realm, 'p2', created!.itemId, makeBlankInput({ name: 'Steal' }))
      ).toBeNull();

      expect(ITEM_DESCRIPTION_MAX).toBe(440);

      // Preserves descriptions longer than the previous 220 limit up to 440 chars
      const longValid = upsertUnpublishedItemInRealm(
        created!.realm,
        'p1',
        created!.itemId,
        makeBlankInput({ name: 'Long Lore Blade', description: 'L'.repeat(350) }),
        1500
      );
      expect(longValid).not.toBeNull();
      const longValidItem = longValid!.realm.items.find((i) => i.id === created!.itemId)!;
      expect(longValidItem.description).toHaveLength(350);

      const updated = upsertUnpublishedItemInRealm(
        longValid!.realm,
        'p1',
        created!.itemId,
        makeBlankInput({ name: 'A'.repeat(60), description: 'B'.repeat(500) }),
        2000
      );
      expect(updated).not.toBeNull();
      expect(updated!.created).toBe(false);
      const updatedItem = updated!.realm.items.find((i) => i.id === created!.itemId)!;
      expect(updatedItem.name).toHaveLength(40);
      expect(updatedItem.description).toHaveLength(440);
      expect(updatedItem.updatedAt).toBe(2000);
    });

    it('publishItemInRealm enforces validation, trims text, locks edits/deletes, and supports direct publish', () => {
      const realm = createStarterRealm('PUB', 'pass123');
      const painted = Array(256).fill('');
      painted[1] = '#4de8e8';

      const created = upsertUnpublishedItemInRealm(
        realm,
        'p1',
        null,
        makeBlankInput({ name: '  Frost Spear  ' }),
        1000
      )!;

      // Fails when pixels are blank
      const fail = publishItemInRealm(created.realm, 'p1', 'Alex', created.itemId);
      expect(fail.ok).toBe(false);

      // Publishes with override pixels, trims name, fills default description, locks edit & delete
      const published = publishItemInRealm(
        created.realm,
        'p1',
        'Alex',
        created.itemId,
        makeBlankInput({ name: '  Frost Spear  ', pixels: painted }),
        3000
      );
      expect(published.ok).toBe(true);
      if (published.ok) {
        expect(isItemPublished(published.item)).toBe(true);
        expect(published.item.name).toBe('Frost Spear');
        expect(published.item.description).toBe('A custom rare weapon crafted by Alex!');
        expect(canEditItem(published.item, 'p1')).toBe(false);
        expect(canDeleteItem(published.item, 'p1')).toBe(false);
        expect(
          upsertUnpublishedItemInRealm(
            published.realm,
            'p1',
            published.item.id,
            makeBlankInput({ name: 'Edit After Publish', pixels: painted })
          )
        ).toBeNull();

        // Direct publish when itemId === null creates exactly one published item and caps description at 440
        const beforeCount = published.realm.items.length;
        const direct = publishItemInRealm(
          published.realm,
          'p1',
          'Alex',
          null,
          makeBlankInput({
            name: 'Instant Bow',
            description: 'C'.repeat(500),
            pixels: painted,
          }),
          4000
        );
        expect(direct.ok).toBe(true);
        if (direct.ok) {
          expect(direct.realm.items).toHaveLength(beforeCount + 1);
          expect(isItemPublished(direct.item)).toBe(true);
          expect(direct.item.description).toHaveLength(440);
        }
      }
    });

    it('deleteUnpublishedItemInRealm deletes private drafts, records tombstones, blocks autosave resurrection, and blocks remote merge resurrection', () => {
      const realm = createStarterRealm('DEL', 'pass123');
      const painted = Array(256).fill('');
      painted[0] = '#ff5555';

      const created = upsertUnpublishedItemInRealm(
        realm,
        'p1',
        null,
        makeBlankInput({ name: 'Disposable Axe', pixels: painted }),
        1000
      )!;

      // Another player cannot delete it
      expect(deleteUnpublishedItemInRealm(created.realm, 'p2', created.itemId)).toBeNull();

      // Creator deletes it -> removed & tombstoned
      const deleted = deleteUnpublishedItemInRealm(created.realm, 'p1', created.itemId);
      expect(deleted).not.toBeNull();
      expect(deleted!.deletedItem.id).toBe(created.itemId);
      expect(deleted!.realm.items.some((i) => i.id === created.itemId)).toBe(false);
      expect(deleted!.realm.deletedItemIds).toContain(created.itemId);

      // Refuses late autosave update on tombstoned item
      expect(
        upsertUnpublishedItemInRealm(
          deleted!.realm,
          'p1',
          created.itemId,
          makeBlankInput({ name: 'Zombie', pixels: painted })
        )
      ).toBeNull();

      // Merging stale remote state that still has the deleted item cannot resurrect it
      const merged = mergeRealmStates(deleted!.realm, created.realm);
      expect(merged.items.some((i) => i.id === created.itemId)).toBe(false);
      expect(merged.deletedItemIds).toContain(created.itemId);
    });
  });
});
