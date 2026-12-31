import React, { useState, useMemo, useEffect } from 'react';
import {
  ChestFilterMode,
  ChestSortMode,
  CraftItem,
  ItemAuthorId,
  ItemRarity,
  PlayerId,
  PlayerProfile,
  VoteDraft,
} from '../types';
import { AVATARS, renderPixelsToDataUrl } from '../assets/textures';
import {
  MAX_VOTE_CHANGES,
  canDeleteItem,
  canEditItem,
  canPlayerChangeVote,
  canPublishItem,
  canSeeItemCreator,
  canVoteOnItem,
  formatAverageScore,
  getItemAverageGrade,
  getItemDisplayName,
  getItemVotes,
  isDemoItem,
  isItemPublished,
  isItemVisibleToPlayer,
  validateItemForPublish,
} from '../store/itemStore';
import { playSound } from '../utils/sounds';

export interface SharedChestProps {
  items: CraftItem[];
  players: Record<PlayerId, PlayerProfile>;
  currentPlayerId: PlayerId;
  onEditItem: (itemId: string) => void;
  onPublishItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onToggleHideItem?: (itemId: string) => void;
  onVoteItem?: (itemId: string, score: number, comment: string) => void;
  initialFilter?: ChestFilterMode;
  initialSort?: ChestSortMode;
  voteDrafts?: Record<string, VoteDraft>;
  onFilterChange?: (filter: ChestFilterMode) => void;
  onSortChange?: (sort: ChestSortMode) => void;
  onVoteDraftChange?: (itemId: string, draft: VoteDraft | null) => void;
}

const SCORE_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const PLAYER_STAT_COLORS = ['#ffd700', '#55ffff', '#ff77ff', '#55ff55', '#ffaa00', '#ff6666'];

const RARITY_COLORS: Record<ItemRarity, string> = {
  common: '#ffffff',
  uncommon: '#55ff55',
  rare: '#55ffff',
  epic: '#ff55ff',
  legendary: '#ffaa00',
};

const GRADE_TITLES: Record<number, string> = {
  0: 'Bedrock Dud',
  1: 'Dirt Block',
  2: 'Cobble Rookie',
  3: 'Wooden Pick',
  4: 'Coal Miner',
  5: 'Iron Crafter',
  6: 'Redstone Tinker',
  7: 'Gold Enchanter',
  8: 'Diamond Tier!',
  9: 'Emerald Master!',
  10: 'NETHERITE LEGEND!',
};

function getScoreBadgeStyle(grade: number): { bg: string; color: string; border: string } {
  if (grade >= 10) return { bg: '#4b145b', color: '#ff55ff', border: '#ff55ff' };
  if (grade >= 8) return { bg: '#0c5966', color: '#55ffff', border: '#55ffff' };
  if (grade >= 6) return { bg: '#145920', color: '#55ff55', border: '#55ff55' };
  if (grade >= 4) return { bg: '#665200', color: '#ffd700', border: '#ffd700' };
  return { bg: '#444444', color: '#dddddd', border: '#999999' };
}

function getPlayerProfile(
  players: Record<PlayerId, PlayerProfile>,
  id: ItemAuthorId
): PlayerProfile | undefined {
  return id && id !== 'neon' && id !== 'all' ? players[id] : undefined;
}

function getAvatarUrl(avatarId: string): string {
  const found = AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
  return found ? found.dataUrl : '';
}

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const SharedChest: React.FC<SharedChestProps> = ({
  items,
  players,
  currentPlayerId,
  onEditItem,
  onPublishItem,
  onDeleteItem,
  onToggleHideItem,
  onVoteItem,
  initialFilter,
  initialSort,
  voteDrafts,
  onFilterChange,
  onSortChange,
  onVoteDraftChange,
}) => {
  const [filter, setFilter] = useState<ChestFilterMode>(() => initialFilter ?? 'all');
  const [sort, setSort] = useState<ChestSortMode>(() => initialSort ?? 'newest');
  const [inspectItemId, setInspectItemId] = useState<string | null>(null);
  const [modalScore, setModalScore] = useState<number | null>(null);
  const [modalComment, setModalComment] = useState<string>('');
  const [showVoteEditor, setShowVoteEditor] = useState<boolean>(false);
  const [confirmCardPublishId, setConfirmCardPublishId] = useState<string | null>(null);
  const [confirmCardDeleteId, setConfirmCardDeleteId] = useState<string | null>(null);
  const [confirmModalPublish, setConfirmModalPublish] = useState<boolean>(false);
  const [confirmModalDelete, setConfirmModalDelete] = useState<boolean>(false);
  const [justRevealedItemId, setJustRevealedItemId] = useState<string | null>(null);

  useEffect(() => {
    if (initialFilter) {
      setFilter(initialFilter);
    }
  }, [initialFilter]);

  const playerList = useMemo(() => Object.values(players), [players]);

  // Defense-in-depth: unpublished items are strictly visible only to their creator
  const playerVisibleItems = useMemo(
    () => items.filter((i) => isItemVisibleToPlayer(i, currentPlayerId)),
    [items, currentPlayerId]
  );

  const nonHiddenItems = useMemo(
    () => playerVisibleItems.filter((i) => !i.hidden),
    [playerVisibleItems]
  );
  const nonDemoItems = useMemo(
    () => nonHiddenItems.filter((i) => !isDemoItem(i)),
    [nonHiddenItems]
  );
  const myUnpublishedItems = useMemo(
    () => nonHiddenItems.filter((i) => !isItemPublished(i) && i.creatorId === currentPlayerId),
    [nonHiddenItems, currentPlayerId]
  );
  const myHiddenItems = useMemo(
    () =>
      playerVisibleItems.filter(
        (i) => !isDemoItem(i) && i.hidden && i.creatorId === currentPlayerId
      ),
    [playerVisibleItems, currentPlayerId]
  );

  // Clear pending publish/delete confirmations and reveal state if player switches
  useEffect(() => {
    setConfirmCardPublishId(null);
    setConfirmCardDeleteId(null);
    setConfirmModalPublish(false);
    setConfirmModalDelete(false);
    setJustRevealedItemId(null);
  }, [currentPlayerId]);

  // Reset filter to 'all' if hidden empties or a filtered player was removed
  useEffect(() => {
    if (filter === 'hidden' && myHiddenItems.length === 0) {
      setFilter('all');
      onFilterChange?.('all');
    } else if (filter.startsWith('player:')) {
      const targetId = filter.slice('player:'.length);
      if (!players[targetId]) {
        setFilter('all');
        onFilterChange?.('all');
      }
    }
  }, [filter, myHiddenItems.length, players, onFilterChange]);

  // Compute top stats (excluding hidden and starter demo items) dynamically for all players
  const stats = useMemo(() => {
    const totalCrafted = nonDemoItems.length;
    const gradedItems = nonDemoItems.filter(
      (i) => isItemPublished(i) && getItemAverageGrade(i).average !== null
    );
    const gradedCount = gradedItems.length;

    const avgByPlayer: Record<PlayerId, string> = {};
    const numericAvgByPlayer: Record<PlayerId, number | null> = {};
    for (const p of playerList) {
      const pGraded = gradedItems.filter((i) => i.creatorId === p.id);
      if (pGraded.length === 0) {
        avgByPlayer[p.id] = '—';
        numericAvgByPlayer[p.id] = null;
      } else {
        const sum = pGraded.reduce((acc, i) => acc + (getItemAverageGrade(i).average ?? 0), 0);
        const avg = sum / pGraded.length;
        numericAvgByPlayer[p.id] = avg;
        avgByPlayer[p.id] = avg.toFixed(1);
      }
    }

    const sortedPlayers = [...playerList].sort((a, b) => {
      const avgA = numericAvgByPlayer[a.id] ?? null;
      const avgB = numericAvgByPlayer[b.id] ?? null;
      if (avgA === null && avgB === null) {
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      if (avgA === null) return 1;
      if (avgB === null) return -1;
      if (Math.abs(avgB - avgA) > 1e-9) return avgB - avgA;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return {
      totalCrafted,
      gradedCount,
      avgByPlayer,
      sortedPlayers,
    };
  }, [nonDemoItems, playerList]);

  // Filter & sort items (including Neon items in vote filters; unpublished never appear in vote filters)
  const visibleItems = useMemo(() => {
    let list = nonHiddenItems;
    if (filter === 'hidden') {
      list = myHiddenItems;
    } else if (filter === 'unpublished') {
      list = myUnpublishedItems;
    } else if (filter === 'graded') {
      list = nonHiddenItems.filter(
        (i) => isItemPublished(i) && getItemAverageGrade(i).average !== null
      );
    } else if (filter === 'pending') {
      list = nonHiddenItems.filter(
        (i) => isItemPublished(i) && getItemAverageGrade(i).average === null
      );
    } else if (filter === 'needs_vote') {
      list = nonHiddenItems.filter(
        (i) => canVoteOnItem(i, currentPlayerId) && !getItemVotes(i)[currentPlayerId]
      );
    } else if (filter.startsWith('player:')) {
      const targetId = filter.slice('player:'.length);
      list = nonDemoItems.filter(
        (i) => i.creatorId === targetId && canSeeItemCreator(i, currentPlayerId)
      );
    }

    return [...list].sort((a, b) => {
      if (sort === 'highest') {
        const ga = isItemPublished(a) ? (getItemAverageGrade(a).average ?? -1) : -2;
        const gb = isItemPublished(b) ? (getItemAverageGrade(b).average ?? -1) : -2;
        if (gb !== ga) return gb - ga;
      }
      return b.createdAt - a.createdAt;
    });
  }, [
    nonHiddenItems,
    nonDemoItems,
    myHiddenItems,
    myUnpublishedItems,
    filter,
    sort,
    currentPlayerId,
  ]);

  // Render crisp pixel art URLs once per visible items change
  const pixelUrls = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of playerVisibleItems) {
      map[item.id] = renderPixelsToDataUrl(item.pixels, 8);
    }
    return map;
  }, [playerVisibleItems]);

  const inspectItem = useMemo(
    () => playerVisibleItems.find((i) => i.id === inspectItemId) || null,
    [playerVisibleItems, inspectItemId]
  );

  // Close inspection modal on Escape
  useEffect(() => {
    if (!inspectItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectItemId(null);
        setConfirmModalPublish(false);
        setConfirmModalDelete(false);
        setJustRevealedItemId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectItem]);

  const handleFilterChange = (next: ChestFilterMode) => {
    playSound('click');
    setConfirmCardPublishId(null);
    setConfirmCardDeleteId(null);
    setFilter(next);
    onFilterChange?.(next);
  };

  const handleSortChange = (next: ChestSortMode) => {
    playSound('click');
    setSort(next);
    onSortChange?.(next);
  };

  const handleOpenInspect = (itemId: string) => {
    const target = playerVisibleItems.find((i) => i.id === itemId);
    if (!target) return;
    playSound('chest');
    setConfirmModalPublish(false);
    setConfirmModalDelete(false);
    setJustRevealedItemId(null);
    setInspectItemId(itemId);
    const canVote = canVoteOnItem(target, currentPlayerId);
    const existingVote = canVote ? getItemVotes(target)[currentPlayerId] : undefined;
    const savedDraft =
      canVote && canPlayerChangeVote(existingVote) ? voteDrafts?.[itemId] : undefined;
    if (savedDraft) {
      setModalScore(savedDraft.score);
      setModalComment(savedDraft.comment);
      setShowVoteEditor(true);
    } else if (existingVote) {
      setModalScore(existingVote.score);
      setModalComment(existingVote.comment || '');
      setShowVoteEditor(false);
    } else {
      setModalScore(null);
      setModalComment('');
      setShowVoteEditor(canVote);
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: '1360px', margin: '0 auto' }}>
      {/* Pixel Tablet Double-Chest Responsive Grid (4-5 cols landscape, 3-4 cols portrait) */}
      <style>{`
        .cf-chest-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        @media (min-width: 600px) {
          .cf-chest-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 14px;
          }
        }
        @media (min-width: 860px) {
          .cf-chest-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 14px;
          }
        }
        @media (min-width: 1120px) {
          .cf-chest-grid {
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 14px;
          }
        }
        .cf-chest-card:hover {
          transform: translateY(-2px);
        }
        .cf-chest-card:focus-visible {
          outline: 3px solid #55ffff;
          outline-offset: 2px;
        }
        .cf-chest-card-unpublished {
          background:
            repeating-linear-gradient(
              -45deg,
              rgba(168, 85, 247, 0.08),
              rgba(168, 85, 247, 0.08) 8px,
              rgba(255, 170, 0, 0.05) 8px,
              rgba(255, 170, 0, 0.05) 16px
            ),
            #261b33;
          box-shadow:
            inset 3px 3px 0 0 rgba(217, 130, 255, 0.22),
            inset -3px -3px 0 0 #120b1a,
            0 6px 0 0 rgba(0, 0, 0, 0.45);
        }
        .cf-unpublished-badge {
          background-color: #5b1d82;
          color: #ffe28a;
          border: 2px solid #d982ff;
          font-family: 'Silkscreen', monospace;
          font-size: 0.6rem;
          padding: 3px 6px;
          letter-spacing: 0.03em;
        }
        .cf-private-badge {
          background-color: #3a2b14;
          color: #ffdd77;
          border: 2px solid #e6a825;
          font-family: 'Silkscreen', monospace;
          font-size: 0.6rem;
          padding: 3px 6px;
        }
        .cf-unpublished-card-hint {
          width: 100%;
          padding: 5px 7px;
          background-color: rgba(16, 8, 28, 0.65);
          border: 1px solid rgba(217, 130, 255, 0.4);
          font-family: 'VT323', monospace;
          font-size: 0.98rem;
          line-height: 1.15;
          color: #e9d2ff;
          text-align: center;
        }
        .cf-unpublished-card-hint-warn {
          background-color: rgba(66, 38, 10, 0.78);
          border-color: rgba(255, 196, 61, 0.65);
          color: #ffe699;
        }
        .cf-card-actions-wrap {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .cf-card-actions {
          width: 100%;
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .cf-card-action-btn {
          flex: 1 1 76px;
          min-width: 0;
          min-height: 36px;
          padding: 5px 6px;
          font-size: 0.66rem;
          white-space: nowrap;
        }
        .cf-card-delete-row {
          width: 100%;
          display: flex;
        }
        .cf-card-delete-btn {
          width: 100%;
          min-height: 36px;
          padding: 5px 8px;
          font-size: 0.68rem;
          white-space: nowrap;
        }
        .cf-publish-confirm-box {
          width: 100%;
          padding: 8px;
          background-color: rgba(20, 12, 34, 0.92);
          border: 2px solid #ffd700;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .cf-publish-confirm-text {
          font-family: 'VT323', monospace;
          font-size: 1.05rem;
          line-height: 1.15;
          color: #fff2b2;
          text-align: center;
        }
        .cf-delete-confirm-box {
          width: 100%;
          padding: 8px;
          background-color: rgba(44, 10, 14, 0.95);
          border: 2px solid #ff5555;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .cf-delete-confirm-text {
          font-family: 'VT323', monospace;
          font-size: 1.05rem;
          line-height: 1.15;
          color: #ffd0d0;
          text-align: center;
        }
        .cf-modal-unpublished-panel {
          background:
            repeating-linear-gradient(
              -45deg,
              rgba(168, 85, 247, 0.08),
              rgba(168, 85, 247, 0.08) 10px,
              rgba(255, 170, 0, 0.04) 10px,
              rgba(255, 170, 0, 0.04) 20px
            ),
            rgba(38, 22, 58, 0.92);
          border: 2px dashed #d982ff;
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cf-modal-publish-confirm {
          background-color: rgba(18, 10, 30, 0.95);
          border: 2px solid #ffd700;
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .cf-modal-delete-confirm {
          background-color: rgba(44, 10, 14, 0.96);
          border: 2px solid #ff5555;
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
      `}</style>

      {/* Top Stats Banner */}
      <div
        className="mc-panel-dark"
        style={{
          padding: '14px 18px',
          marginBottom: '14px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '12px',
        }}
      >
        <div
          style={{
            backgroundColor: 'rgba(0,0,0,0.35)',
            border: '2px solid #444',
            padding: '10px 12px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: "'Silkscreen', monospace",
              fontSize: '0.72rem',
              color: '#bbbbbb',
              marginBottom: '4px',
            }}
          >
            TOTAL CRAFTED
          </div>
          <div
            style={{
              fontFamily: "'Press Start 2P', monospace",
              fontSize: '1.35rem',
              color: '#ffffff',
            }}
          >
            {stats.totalCrafted}
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'rgba(0,0,0,0.35)',
            border: '2px solid #444',
            padding: '10px 12px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: "'Silkscreen', monospace",
              fontSize: '0.72rem',
              color: '#bbbbbb',
              marginBottom: '4px',
            }}
          >
            GRADED ITEMS
          </div>
          <div
            style={{
              fontFamily: "'Press Start 2P', monospace",
              fontSize: '1.35rem',
              color: '#55ff55',
            }}
          >
            {stats.gradedCount}
          </div>
        </div>

        {/* Dynamic Player Averages (sorted highest to lowest average score) */}
        {stats.sortedPlayers.map((player, idx) => {
          const avg = stats.avgByPlayer[player.id] ?? '—';
          const scoreColor = PLAYER_STAT_COLORS[idx % PLAYER_STAT_COLORS.length];
          return (
            <div
              key={player.id}
              style={{
                backgroundColor: 'rgba(0,0,0,0.35)',
                border: `2px solid ${currentPlayerId === player.id ? '#55ff55' : '#444'}`,
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
              }}
            >
              <img
                src={getAvatarUrl(player.avatarId)}
                alt={player.name}
                className="mc-pixelated"
                style={{ width: '38px', height: '38px', imageRendering: 'pixelated' }}
              />
              <div>
                <div
                  style={{
                    fontFamily: "'Silkscreen', monospace",
                    fontSize: '0.7rem',
                    color: '#d0d0d0',
                  }}
                >
                  {player.name} AVG
                </div>
                <div
                  style={{
                    fontFamily: "'Press Start 2P', monospace",
                    fontSize: '1.08rem',
                    color: scoreColor,
                    marginTop: '3px',
                  }}
                >
                  {avg}
                  {avg !== '—' && <span style={{ fontSize: '0.7rem', color: '#aaa' }}>/10</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter & Sort Bar */}
      <div
        className="mc-panel"
        style={{
          padding: '12px 16px',
          marginBottom: '14px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unpublished', label: `🔒 Unpublished (${myUnpublishedItems.length})` },
              { id: 'graded', label: 'Voted' },
              { id: 'pending', label: 'No Votes Yet' },
              { id: 'needs_vote', label: 'Needs My Vote' },
              ...stats.sortedPlayers.map((p) => ({
                id: `player:${p.id}` as ChestFilterMode,
                label: `By ${p.name}`,
              })),
              ...(myHiddenItems.length > 0
                ? [{ id: 'hidden' as ChestFilterMode, label: `🙈 Hidden (${myHiddenItems.length})` }]
                : []),
            ] as { id: ChestFilterMode; label: string }[]
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              className={`mc-btn ${
                filter === btn.id
                  ? btn.id === 'unpublished'
                    ? 'mc-btn-purple'
                    : 'mc-btn-green'
                  : ''
              }`}
              onClick={() => handleFilterChange(btn.id)}
              style={{
                fontSize: '0.78rem',
                padding: '8px 14px',
                minHeight: '44px',
                ...(btn.id === 'unpublished' && filter !== 'unpublished' && myUnpublishedItems.length > 0
                  ? { borderColor: '#d982ff' }
                  : {}),
              }}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontFamily: "'Silkscreen', monospace",
              fontSize: '0.74rem',
              color: '#3a3a3a',
            }}
          >
            SORT:
          </span>
          <button
            type="button"
            className={`mc-btn ${sort === 'newest' ? 'mc-btn-gold' : ''}`}
            onClick={() => handleSortChange('newest')}
            style={{ fontSize: '0.76rem', padding: '8px 12px', minHeight: '44px' }}
          >
            Newest
          </button>
          <button
            type="button"
            className={`mc-btn ${sort === 'highest' ? 'mc-btn-gold' : ''}`}
            onClick={() => handleSortChange('highest')}
            style={{ fontSize: '0.76rem', padding: '8px 12px', minHeight: '44px' }}
          >
            Highest Score
          </button>
        </div>
      </div>

      {/* Double-Chest Inventory Panel */}
      <div
        className="mc-panel"
        style={{
          padding: '18px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '14px',
            paddingBottom: '10px',
            borderBottom: '3px solid #8b8b8b',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: "'Press Start 2P', monospace",
              fontSize: 'clamp(0.85rem, 2vw, 1.05rem)',
              color: '#373737',
            }}
          >
            SHARED DOUBLE CHEST
          </h2>
          <span
            style={{
              fontFamily: "'VT323', monospace",
              fontSize: '1.3rem',
              color: '#4a4a4a',
            }}
          >
            {visibleItems.length} {visibleItems.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        {visibleItems.length === 0 ? (
          <div
            style={{
              padding: '36px 16px',
              textAlign: 'center',
              fontFamily: "'VT323', monospace",
              fontSize: '1.45rem',
              color: '#444444',
            }}
          >
            {filter === 'unpublished'
              ? 'No unpublished items right now. Start drawing or naming an item in the Item Studio — it auto-saves here privately!'
              : filter.startsWith('player:')
                ? (() => {
                    const targetId = filter.slice('player:'.length);
                    if (targetId === currentPlayerId) {
                      return "You haven't crafted any items yet. Head to the Item Studio to craft something awesome!";
                    }
                    const targetName = players[targetId]?.name || 'this player';
                    return `No revealed items by ${targetName} yet. Vote on items to reveal who crafted them!`;
                  })()
                : 'No items in this chest filter yet. Head to the Item Studio to craft something awesome!'}
          </div>
        ) : (
          <div className="cf-chest-grid">
            {visibleItems.map((item) => {
              const demo = isDemoItem(item);
              const published = isItemPublished(item);
              const canEdit = canEditItem(item, currentPlayerId);
              const canPublish = canPublishItem(item, currentPlayerId);
              const canDelete = canDeleteItem(item, currentPlayerId);
              const publishCheck = !published
                ? validateItemForPublish(item)
                : { valid: true, missingArt: false, missingName: false };
              const displayName = getItemDisplayName(item);
              const itemHasPixels = item.pixels.some((p) => p !== '');
              const creatorVisible = canSeeItemCreator(item, currentPlayerId);
              const isMyItem = !demo && item.creatorId === currentPlayerId;
              const creator =
                !demo && creatorVisible ? getPlayerProfile(players, item.creatorId) : undefined;
              const rarityColor = RARITY_COLORS[item.rarity] || '#ffffff';
              const avgInfo = getItemAverageGrade(item);
              const isGraded = published && avgInfo.average !== null;
              const badgeStyle = isGraded ? getScoreBadgeStyle(avgInfo.average as number) : null;
              const myVote = published ? getItemVotes(item)[currentPlayerId] : undefined;
              const isConfirmingPublish = confirmCardPublishId === item.id;
              const isConfirmingDelete = confirmCardDeleteId === item.id;

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenInspect(item.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handleOpenInspect(item.id);
                    }
                  }}
                  className={`mc-panel-dark cf-chest-card ${
                    !published ? 'cf-chest-card-unpublished' : ''
                  }`}
                  style={{
                    padding: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '10px',
                    border: published ? `3px solid ${rarityColor}` : '3px dashed #d982ff',
                    position: 'relative',
                    transition: 'transform 0.1s ease',
                  }}
                >
                  {/* Rarity + Status Badge */}
                  <div
                    style={{
                      width: '100%',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "'VT323', monospace",
                        fontSize: '1rem',
                        color: rarityColor,
                        textTransform: 'uppercase',
                      }}
                    >
                      {item.rarity}
                    </span>

                    {!published ? (
                      <span
                        className="mc-badge cf-unpublished-badge"
                        title="Private unpublished item — only visible to you"
                      >
                        🔒 UNPUBLISHED
                      </span>
                    ) : isGraded && badgeStyle && avgInfo.average !== null ? (
                      <span
                        className="mc-badge"
                        title={`Average ${formatAverageScore(avgInfo.average)}/10 from ${avgInfo.count} ${avgInfo.count === 1 ? 'vote' : 'votes'}`}
                        style={{
                          backgroundColor: badgeStyle.bg,
                          color: badgeStyle.color,
                          border: `2px solid ${badgeStyle.border}`,
                          fontFamily: "'Press Start 2P', monospace",
                          fontSize: '0.62rem',
                          padding: '4px 7px',
                        }}
                      >
                        ★ {formatAverageScore(avgInfo.average)} ({avgInfo.count})
                      </span>
                    ) : (
                      <span
                        className="mc-badge"
                        style={{
                          backgroundColor: '#5c4a12',
                          color: '#ffdd55',
                          border: '2px solid #d4a017',
                          fontFamily: "'Silkscreen', monospace",
                          fontSize: '0.62rem',
                          padding: '3px 6px',
                        }}
                      >
                        NO VOTES
                      </span>
                    )}
                  </div>

                  {/* Inventory Slot with Pixel Art */}
                  <div
                    className={`mc-slot ${item.enchanted ? 'mc-enchanted' : ''}`}
                    style={{
                      width: '92px',
                      height: '92px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    {itemHasPixels ? (
                      <img
                        src={pixelUrls[item.id]}
                        alt={displayName}
                        className="mc-pixelated"
                        style={{
                          width: '78px',
                          height: '78px',
                          imageRendering: 'pixelated',
                        }}
                      />
                    ) : (
                      <span
                        aria-label="No pixel art yet"
                        style={{ fontSize: '2.2rem', lineHeight: 1, opacity: 0.9 }}
                      >
                        ✏️
                      </span>
                    )}
                  </div>

                  {/* Item Name */}
                  <div
                    style={{
                      width: '100%',
                      textAlign: 'center',
                      fontFamily: "'Silkscreen', monospace",
                      fontSize: '0.82rem',
                      color: rarityColor,
                      textShadow: '2px 2px 0 #000',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    title={displayName}
                  >
                    {displayName}
                  </div>

                  {/* Unpublished Helper Text + Creator-Only Edit/Publish/Delete Controls */}
                  {!published && (
                    <>
                      <div
                        className={`cf-unpublished-card-hint ${
                          !publishCheck.valid ? 'cf-unpublished-card-hint-warn' : ''
                        }`}
                      >
                        {!publishCheck.valid
                          ? publishCheck.shortHint || 'Add art & a name to publish'
                          : 'PRIVATE — Only you can see this. Publish to share & allow voting.'}
                      </div>

                      {(canEdit || canPublish || canDelete) &&
                        (isConfirmingPublish && canPublish && publishCheck.valid ? (
                          <div
                            className="cf-publish-confirm-box"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="cf-publish-confirm-text">
                              Publish now? Everyone can see &amp; vote, and editing locks forever.
                            </div>
                            <div className="cf-card-actions">
                              <button
                                type="button"
                                className="mc-btn mc-btn-green cf-card-action-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playSound('xp');
                                  setConfirmCardPublishId(null);
                                  onPublishItem(item.id);
                                }}
                              >
                                ✓ Publish
                              </button>
                              <button
                                type="button"
                                className="mc-btn cf-card-action-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playSound('click');
                                  setConfirmCardPublishId(null);
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : isConfirmingDelete && canDelete ? (
                          <div
                            className="cf-delete-confirm-box"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="cf-delete-confirm-text">
                              Delete &ldquo;{displayName}&rdquo; forever? Cannot be undone.
                            </div>
                            <div className="cf-card-actions">
                              <button
                                type="button"
                                className="mc-btn mc-btn-red cf-card-action-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playSound('erase');
                                  setConfirmCardDeleteId(null);
                                  onDeleteItem(item.id);
                                }}
                              >
                                🗑️ Delete
                              </button>
                              <button
                                type="button"
                                className="mc-btn cf-card-action-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playSound('click');
                                  setConfirmCardDeleteId(null);
                                }}
                              >
                                Keep
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div
                            className="cf-card-actions-wrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(canEdit || canPublish) && (
                              <div className="cf-card-actions">
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="mc-btn mc-btn-gold cf-card-action-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      playSound('click');
                                      setConfirmCardPublishId(null);
                                      setConfirmCardDeleteId(null);
                                      onEditItem(item.id);
                                    }}
                                  >
                                    ✏️ Edit
                                  </button>
                                )}
                                {canPublish && (
                                  <button
                                    type="button"
                                    disabled={!publishCheck.valid}
                                    title={
                                      publishCheck.valid
                                        ? 'Publish to your Realm'
                                        : publishCheck.error
                                    }
                                    className="mc-btn mc-btn-green cf-card-action-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!publishCheck.valid) return;
                                      playSound('click');
                                      setConfirmCardDeleteId(null);
                                      setConfirmCardPublishId(item.id);
                                    }}
                                  >
                                    🚀 Publish
                                  </button>
                                )}
                              </div>
                            )}
                            {canDelete && (
                              <div className="cf-card-delete-row">
                                <button
                                  type="button"
                                  className="mc-btn mc-btn-red cf-card-delete-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playSound('click');
                                    setConfirmCardPublishId(null);
                                    setConfirmCardDeleteId(item.id);
                                  }}
                                >
                                  🗑️ Delete
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                    </>
                  )}

                  {/* Creator Footer */}
                  <div
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      paddingTop: '4px',
                      marginTop: 'auto',
                      borderTop: '2px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    {!creatorVisible ? (
                      <>
                        <span
                          aria-hidden="true"
                          style={{
                            width: '20px',
                            height: '20px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: '#2a223a',
                            border: '2px solid #8a6bbf',
                            color: '#ffdd55',
                            fontFamily: "'Press Start 2P', monospace",
                            fontSize: '0.58rem',
                            flexShrink: 0,
                          }}
                        >
                          ?
                        </span>
                        <span
                          style={{
                            fontFamily: "'VT323', monospace",
                            fontSize: '1.1rem',
                            color: '#ffdd55',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title="Vote on this item to reveal who crafted it"
                        >
                          Vote to reveal
                        </span>
                      </>
                    ) : demo ? (
                      <>
                        <span style={{ color: '#4aedf9', fontSize: '0.95rem', lineHeight: 1 }}>
                          ✦
                        </span>
                        <span
                          style={{
                            fontFamily: "'VT323', monospace",
                            fontSize: '1.1rem',
                            color: '#4aedf9',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          Neon
                        </span>
                        {myVote && (
                          <span
                            style={{
                              fontFamily: "'VT323', monospace",
                              fontSize: '1rem',
                              color: '#55ff55',
                              marginLeft: 'auto',
                            }}
                          >
                            You:{myVote.score}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        {creator && (
                          <img
                            src={getAvatarUrl(creator.avatarId)}
                            alt={creator.name}
                            className="mc-pixelated"
                            style={{ width: '20px', height: '20px', imageRendering: 'pixelated' }}
                          />
                        )}
                        <span
                          style={{
                            fontFamily: "'VT323', monospace",
                            fontSize: '1.1rem',
                            color: isMyItem ? '#80ff80' : '#cccccc',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {creator?.name || (isMyItem ? 'You' : 'Crafter')}
                          {isMyItem ? ' (You)' : ''}
                        </span>
                        {!published ? (
                          <span
                            style={{
                              fontFamily: "'Silkscreen', monospace",
                              fontSize: '0.58rem',
                              color: '#ffe28a',
                              marginLeft: 'auto',
                            }}
                          >
                            PRIVATE
                          </span>
                        ) : (
                          myVote && (
                            <span
                              style={{
                                fontFamily: "'VT323', monospace",
                                fontSize: '1rem',
                                color: '#55ff55',
                                marginLeft: 'auto',
                              }}
                            >
                              You:{myVote.score}
                            </span>
                          )
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Minecraft Inspection Tooltip Modal */}
      {inspectItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${getItemDisplayName(inspectItem)}`}
          onClick={() => {
            playSound('click');
            setInspectItemId(null);
            setConfirmModalPublish(false);
            setConfirmModalDelete(false);
            setJustRevealedItemId(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000,
          }}
        >
          <div
            className="mc-tooltip"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '560px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '24px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            {/* Header row */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '12px',
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: "'Press Start 2P', monospace",
                    fontSize: 'clamp(0.9rem, 2.5vw, 1.15rem)',
                    color: RARITY_COLORS[inspectItem.rarity] || '#ffffff',
                    lineHeight: 1.4,
                  }}
                >
                  {getItemDisplayName(inspectItem)}
                </h3>
                <div
                  style={{
                    fontFamily: "'VT323', monospace",
                    fontSize: '1.25rem',
                    color: '#aaaaaa',
                    textTransform: 'capitalize',
                    marginTop: '4px',
                  }}
                >
                  {inspectItem.rarity} {inspectItem.category}
                  {inspectItem.enchanted ? ' • ✨ Enchanted' : ''}
                </div>
                {!isItemPublished(inspectItem) && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '6px',
                      marginTop: '8px',
                    }}
                  >
                    <span className="mc-badge cf-unpublished-badge">🔒 UNPUBLISHED</span>
                    <span className="mc-badge cf-private-badge">PRIVATE TO YOU</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="mc-btn"
                aria-label="Close inspection modal"
                onClick={() => {
                  playSound('click');
                  setInspectItemId(null);
                  setConfirmModalPublish(false);
                  setConfirmModalDelete(false);
                  setJustRevealedItemId(null);
                }}
                style={{
                  minWidth: '44px',
                  minHeight: '44px',
                  padding: '4px 10px',
                  fontFamily: "'Press Start 2P', monospace",
                  fontSize: '0.85rem',
                }}
              >
                ✕
              </button>
            </div>

            {/* Enlarged Pixel Art */}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <div
                className={`mc-slot ${inspectItem.enchanted ? 'mc-enchanted' : ''}`}
                style={{
                  width: '164px',
                  height: '164px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                {inspectItem.pixels.some((p) => p !== '') ? (
                  <img
                    src={pixelUrls[inspectItem.id]}
                    alt={getItemDisplayName(inspectItem)}
                    className="mc-pixelated"
                    style={{
                      width: '144px',
                      height: '144px',
                      imageRendering: 'pixelated',
                    }}
                  />
                ) : (
                  <span
                    aria-label="No pixel art yet"
                    style={{ fontSize: '3.4rem', lineHeight: 1, opacity: 0.9 }}
                  >
                    ✏️
                  </span>
                )}
              </div>
            </div>

            {/* Full Description */}
            <div
              style={{
                backgroundColor: 'rgba(255,255,255,0.06)',
                border: '2px solid rgba(128, 80, 255, 0.35)',
                padding: '12px 14px',
                fontFamily: "'VT323', monospace",
                fontSize: '1.4rem',
                color: '#f2f2f2',
                lineHeight: 1.35,
              }}
            >
              {inspectItem.description || 'No description written.'}
            </div>

            {/* Creator & Voting / Unpublished Metadata */}
            {(() => {
              const inspectDisplayName = getItemDisplayName(inspectItem);
              const inspectIsDemo = isDemoItem(inspectItem);
              const inspectPublished = isItemPublished(inspectItem);
              const inspectCanEdit = canEditItem(inspectItem, currentPlayerId);
              const inspectCanPublish = canPublishItem(inspectItem, currentPlayerId);
              const inspectCanDelete = canDeleteItem(inspectItem, currentPlayerId);
              const inspectPublishCheck = !inspectPublished
                ? validateItemForPublish(inspectItem)
                : { valid: true, missingArt: false, missingName: false };
              const inspectCanVote = canVoteOnItem(inspectItem, currentPlayerId);
              const inspectCreatorVisible = canSeeItemCreator(inspectItem, currentPlayerId);
              const inspectCreator =
                !inspectIsDemo && inspectCreatorVisible
                  ? getPlayerProfile(players, inspectItem.creatorId)
                  : undefined;
              const inspectVotes = inspectPublished ? getItemVotes(inspectItem) : {};
              const inspectAvg = inspectPublished
                ? getItemAverageGrade(inspectItem)
                : { average: null, count: 0 };
              const myVote = inspectPublished ? inspectVotes[currentPlayerId] : undefined;
              const canChange = inspectCanVote && canPlayerChangeVote(myVote);
              const changesLeft = myVote
                ? Math.max(0, MAX_VOTE_CHANGES - (myVote.changesUsed ?? 0))
                : MAX_VOTE_CHANGES;
              const hasModalDiff = !myVote
                ? modalScore !== null
                : modalScore !== null &&
                  (modalScore !== myVote.score ||
                    modalComment.trim() !== (myVote.comment || '').trim());

              const inspectIsCreator = !inspectIsDemo && inspectItem.creatorId === currentPlayerId;
              const eligibleVoters = inspectCreatorVisible
                ? playerList.filter(
                    (p) => p.id !== inspectItem.creatorId || Boolean(inspectVotes[p.id])
                  )
                : playerList.filter((p) => Boolean(inspectVotes[p.id]));
              const knownIds = new Set(eligibleVoters.map((p) => p.id));
              const extraVoterIds = Object.keys(inspectVotes).filter((id) => !knownIds.has(id));
              const voterRows = [
                ...eligibleVoters.map((p) => ({
                  id: p.id,
                  name: p.name,
                  avatarId: p.avatarId,
                  color: p.color,
                })),
                ...extraVoterIds.map((id) => ({
                  id,
                  name: 'Crafter',
                  avatarId: 'knight',
                  color: '#cccccc',
                })),
              ];
              const modalScores = Object.values(inspectVotes).map((v) => v.score);
              const modalHigh = modalScores.length > 0 ? Math.max(...modalScores) : null;
              const modalLow = modalScores.length > 0 ? Math.min(...modalScores) : null;

              return (
                <>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      gap: '10px',
                      fontFamily: "'VT323', monospace",
                      fontSize: '1.2rem',
                      color: '#cccccc',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {!inspectCreatorVisible ? (
                        <>
                          <span
                            aria-hidden="true"
                            style={{
                              width: '24px',
                              height: '24px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: '#2a223a',
                              border: '2px solid #8a6bbf',
                              color: '#ffdd55',
                              fontFamily: "'Press Start 2P', monospace",
                              fontSize: '0.68rem',
                              flexShrink: 0,
                            }}
                          >
                            ?
                          </span>
                          <span>
                            Crafted by{' '}
                            <strong style={{ color: '#ffdd55' }}>???</strong>{' '}
                            <span style={{ color: '#d4c2ff' }}>(Vote to reveal)</span>
                          </span>
                        </>
                      ) : inspectIsDemo ? (
                        <>
                          <span style={{ color: '#4aedf9', fontSize: '1.1rem', lineHeight: 1 }}>
                            ✦
                          </span>
                          <span>
                            Crafted by{' '}
                            <strong style={{ color: '#4aedf9' }}>Neon</strong>
                          </span>
                        </>
                      ) : (
                        <>
                          <img
                            src={getAvatarUrl(inspectCreator?.avatarId || '')}
                            alt={inspectCreator?.name || 'Creator'}
                            className="mc-pixelated"
                            style={{ width: '24px', height: '24px', imageRendering: 'pixelated' }}
                          />
                          <span>
                            Crafted by{' '}
                            <strong style={{ color: '#55ff55' }}>
                              {inspectCreator?.name || (inspectIsCreator ? 'You' : 'Crafter')}
                            </strong>
                            {inspectIsCreator ? ' (You)' : ''}
                          </span>
                        </>
                      )}
                    </div>
                    <span style={{ color: '#999999' }}>
                      {inspectIsDemo
                        ? inspectCreatorVisible
                          ? 'Starter Demo'
                          : ''
                        : !inspectPublished &&
                            inspectItem.updatedAt &&
                            inspectItem.updatedAt !== inspectItem.createdAt
                          ? `Updated ${formatDate(inspectItem.updatedAt)}`
                          : formatDate(inspectItem.createdAt)}
                    </span>
                  </div>

                  {/* Crafter Revealed Banner right after submitting first vote inside modal */}
                  {justRevealedItemId === inspectItem.id &&
                    inspectCreatorVisible &&
                    !inspectIsCreator && (
                      <div
                        role="status"
                        aria-live="polite"
                        style={{
                          padding: '10px 12px',
                          backgroundColor: '#242014',
                          border: '2px solid #ffd700',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        {inspectIsDemo ? (
                          <span style={{ color: '#4aedf9', fontSize: '1.25rem', lineHeight: 1 }}>
                            ✦
                          </span>
                        ) : (
                          inspectCreator && (
                            <img
                              src={getAvatarUrl(inspectCreator.avatarId)}
                              alt={inspectCreator.name}
                              className="mc-pixelated"
                              style={{
                                width: '28px',
                                height: '28px',
                                imageRendering: 'pixelated',
                                border: '2px solid #ffd700',
                              }}
                            />
                          )
                        )}
                        <div style={{ fontFamily: "'VT323', monospace", fontSize: '1.25rem' }}>
                          <span
                            style={{
                              fontFamily: "'Silkscreen', monospace",
                              fontSize: '0.68rem',
                              color: '#ffdd55',
                              marginRight: '8px',
                            }}
                          >
                            🎉 CRAFTER REVEALED!
                          </span>
                          <span style={{ color: inspectIsDemo ? '#4aedf9' : '#80ff80' }}>
                            Crafted by{' '}
                            <strong>
                              {inspectIsDemo ? 'Neon' : inspectCreator?.name || 'Crafter'}
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}

                  {/* Unpublished Private Item Controls OR Published Votes & Breakdown */}
                  {!inspectPublished ? (
                    <div className="cf-modal-unpublished-panel">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "'Silkscreen', monospace",
                            fontSize: '0.8rem',
                            color: '#ffe28a',
                          }}
                        >
                          🔒 UNPUBLISHED ITEM — PRIVATE
                        </span>
                        <span className="mc-badge cf-private-badge">NOT OPEN FOR VOTING</span>
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontFamily: "'VT323', monospace",
                          fontSize: '1.25rem',
                          color: '#f0dcff',
                          lineHeight: 1.3,
                        }}
                      >
                        Only you can see this item while it is unpublished. You can edit it anytime
                        before publishing. Once published, everyone in your Realm can see and vote
                        on it, and editing is permanently locked.
                      </p>

                      {!inspectPublishCheck.valid && (
                        <div
                          role="status"
                          style={{
                            padding: '8px 12px',
                            backgroundColor: 'rgba(66, 38, 10, 0.85)',
                            border: '2px solid #f0b429',
                            fontFamily: "'VT323', monospace",
                            fontSize: '1.2rem',
                            color: '#ffe8a3',
                            lineHeight: 1.25,
                          }}
                        >
                          ⚠️ {inspectPublishCheck.error}
                        </div>
                      )}

                      {(inspectCanEdit || inspectCanPublish || inspectCanDelete) &&
                        (confirmModalPublish && inspectCanPublish && inspectPublishCheck.valid ? (
                          <div className="cf-modal-publish-confirm">
                            <div
                              style={{
                                fontFamily: "'Silkscreen', monospace",
                                fontSize: '0.76rem',
                                color: '#ffd700',
                              }}
                            >
                              ⚠️ CONFIRM PUBLISH?
                            </div>
                            <p
                              style={{
                                margin: 0,
                                fontFamily: "'VT323', monospace",
                                fontSize: '1.22rem',
                                color: '#fff3c4',
                                lineHeight: 1.25,
                              }}
                            >
                              Once you publish &ldquo;{inspectDisplayName}&rdquo;, everyone in your
                              Realm can see and vote on it, and editing will no longer be possible.
                            </p>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                              <button
                                type="button"
                                className="mc-btn mc-btn-green"
                                onClick={() => {
                                  playSound('xp');
                                  setConfirmModalPublish(false);
                                  onPublishItem(inspectItem.id);
                                }}
                                style={{
                                  flex: '1 1 180px',
                                  minHeight: '46px',
                                  fontSize: '0.78rem',
                                }}
                              >
                                ✓ Confirm Publish
                              </button>
                              <button
                                type="button"
                                className="mc-btn"
                                onClick={() => {
                                  playSound('click');
                                  setConfirmModalPublish(false);
                                }}
                                style={{
                                  flex: '0 1 auto',
                                  minHeight: '46px',
                                  fontSize: '0.78rem',
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : confirmModalDelete && inspectCanDelete ? (
                          <div className="cf-modal-delete-confirm">
                            <div
                              style={{
                                fontFamily: "'Silkscreen', monospace",
                                fontSize: '0.76rem',
                                color: '#ff7777',
                              }}
                            >
                              🗑️ DELETE UNPUBLISHED ITEM?
                            </div>
                            <p
                              style={{
                                margin: 0,
                                fontFamily: "'VT323', monospace",
                                fontSize: '1.22rem',
                                color: '#ffd0d0',
                                lineHeight: 1.25,
                              }}
                            >
                              Permanently delete &ldquo;{inspectDisplayName}&rdquo;? This cannot be
                              undone.
                            </p>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                              <button
                                type="button"
                                className="mc-btn mc-btn-red"
                                onClick={() => {
                                  playSound('erase');
                                  setConfirmModalDelete(false);
                                  setInspectItemId(null);
                                  onDeleteItem(inspectItem.id);
                                }}
                                style={{
                                  flex: '1 1 180px',
                                  minHeight: '46px',
                                  fontSize: '0.78rem',
                                }}
                              >
                                🗑️ Yes, Delete
                              </button>
                              <button
                                type="button"
                                className="mc-btn"
                                onClick={() => {
                                  playSound('click');
                                  setConfirmModalDelete(false);
                                }}
                                style={{
                                  flex: '0 1 auto',
                                  minHeight: '46px',
                                  fontSize: '0.78rem',
                                }}
                              >
                                Keep Item
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                            {inspectCanEdit && (
                              <button
                                type="button"
                                className="mc-btn mc-btn-gold"
                                onClick={() => {
                                  playSound('click');
                                  setConfirmModalPublish(false);
                                  setConfirmModalDelete(false);
                                  setInspectItemId(null);
                                  onEditItem(inspectItem.id);
                                }}
                                style={{
                                  flex: '1 1 140px',
                                  minHeight: '46px',
                                  fontSize: '0.8rem',
                                }}
                              >
                                ✏️ Edit Item
                              </button>
                            )}
                            {inspectCanPublish && (
                              <button
                                type="button"
                                disabled={!inspectPublishCheck.valid}
                                title={
                                  inspectPublishCheck.valid
                                    ? 'Publish to your Realm'
                                    : inspectPublishCheck.error
                                }
                                className="mc-btn mc-btn-green"
                                onClick={() => {
                                  if (!inspectPublishCheck.valid) return;
                                  playSound('click');
                                  setConfirmModalDelete(false);
                                  setConfirmModalPublish(true);
                                }}
                                style={{
                                  flex: '1 1 140px',
                                  minHeight: '46px',
                                  fontSize: '0.8rem',
                                }}
                              >
                                🚀 Publish Item
                              </button>
                            )}
                            {inspectCanDelete && (
                              <button
                                type="button"
                                className="mc-btn mc-btn-red"
                                onClick={() => {
                                  playSound('click');
                                  setConfirmModalPublish(false);
                                  setConfirmModalDelete(true);
                                }}
                                style={{
                                  flex: '0 1 auto',
                                  minHeight: '46px',
                                  fontSize: '0.8rem',
                                }}
                              >
                                🗑️ Delete
                              </button>
                            )}
                          </div>
                        ))}
                    </div>
                  ) : (
                  <div
                    style={{
                      borderTop: '2px solid rgba(255,255,255,0.15)',
                      paddingTop: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {/* Average Score Summary */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '10px',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "'Silkscreen', monospace",
                              fontSize: '0.8rem',
                              color: '#ffdd55',
                            }}
                          >
                            📊 AVERAGE ({inspectAvg.count}{' '}
                            {inspectAvg.count === 1 ? 'VOTE' : 'VOTES'})
                          </span>
                          {inspectAvg.average !== null ? (
                            <span
                              className="mc-badge"
                              style={{
                                backgroundColor: getScoreBadgeStyle(inspectAvg.average).bg,
                                color: getScoreBadgeStyle(inspectAvg.average).color,
                                border: `2px solid ${getScoreBadgeStyle(inspectAvg.average).border}`,
                                fontFamily: "'Press Start 2P', monospace",
                                fontSize: '0.82rem',
                                padding: '6px 12px',
                              }}
                            >
                              {formatAverageScore(inspectAvg.average)}/10 •{' '}
                              {GRADE_TITLES[Math.round(inspectAvg.average)] || 'Rated'}
                            </span>
                          ) : (
                            <span
                              style={{
                                fontFamily: "'VT323', monospace",
                                fontSize: '1.2rem',
                                color: '#ffdd55',
                              }}
                            >
                              No votes yet!
                            </span>
                          )}
                        </div>

                        {/* Creator Quick Stats Row (High/Low & Participation) */}
                        {inspectIsCreator && (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                              gap: '8px',
                            }}
                          >
                            <div
                              style={{
                                backgroundColor: 'rgba(255,255,255,0.05)',
                                border: '2px solid rgba(85,180,255,0.35)',
                                padding: '8px 10px',
                                textAlign: 'center',
                              }}
                            >
                              <div
                                style={{
                                  fontFamily: "'Silkscreen', monospace",
                                  fontSize: '0.64rem',
                                  color: '#9ad8ff',
                                }}
                              >
                                VOTES RECEIVED
                              </div>
                              <div
                                style={{
                                  fontFamily: "'Press Start 2P', monospace",
                                  fontSize: '0.88rem',
                                  color: '#55ff55',
                                  marginTop: '4px',
                                }}
                              >
                                {inspectAvg.count}/
                                {Math.max(
                                  inspectAvg.count,
                                  playerList.filter((p) => p.id !== inspectItem.creatorId).length
                                )}
                              </div>
                            </div>
                            <div
                              style={{
                                backgroundColor: 'rgba(255,255,255,0.05)',
                                border: '2px solid rgba(85,180,255,0.35)',
                                padding: '8px 10px',
                                textAlign: 'center',
                              }}
                            >
                              <div
                                style={{
                                  fontFamily: "'Silkscreen', monospace",
                                  fontSize: '0.64rem',
                                  color: '#9ad8ff',
                                }}
                              >
                                HIGH / LOW
                              </div>
                              <div
                                style={{
                                  fontFamily: "'Press Start 2P', monospace",
                                  fontSize: '0.88rem',
                                  color: '#ffdd55',
                                  marginTop: '4px',
                                }}
                              >
                                {modalHigh !== null ? `${modalHigh} / ${modalLow}` : '—'}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Every Player's Vote List */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {voterRows.length === 0 ? (
                            <div
                              style={{
                                textAlign: 'center',
                                fontFamily: "'VT323', monospace",
                                fontSize: '1.2rem',
                                color: '#bbbbbb',
                                padding: '8px',
                              }}
                            >
                              {!inspectCreatorVisible
                                ? 'No votes yet — cast your vote below to reveal who crafted this item!'
                                : 'No other players in this Realm yet — invite friends so they can vote and comment!'}
                            </div>
                          ) : (
                            voterRows.map((p) => {
                            const v = inspectVotes[p.id];
                            const vStyle = v ? getScoreBadgeStyle(v.score) : null;
                            const prevHistory = v?.history && v.history.length > 0 ? v.history : null;
                            const lastPrev = prevHistory ? prevHistory[prevHistory.length - 1] : null;
                            return (
                              <div
                                key={p.id}
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '8px',
                                  padding: '8px 10px',
                                  backgroundColor: 'rgba(255,255,255,0.05)',
                                  border: `2px solid ${
                                    p.id === currentPlayerId
                                      ? 'rgba(85,255,85,0.55)'
                                      : 'rgba(255,255,255,0.12)'
                                  }`,
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '10px',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px',
                                      minWidth: 0,
                                    }}
                                  >
                                    <img
                                      src={getAvatarUrl(p.avatarId)}
                                      alt={p.name}
                                      className="mc-pixelated"
                                      style={{
                                        width: '24px',
                                        height: '24px',
                                        imageRendering: 'pixelated',
                                      }}
                                    />
                                    <div style={{ minWidth: 0 }}>
                                      <div
                                        style={{
                                          fontFamily: "'Silkscreen', monospace",
                                          fontSize: '0.74rem',
                                          color: p.color || '#ffffff',
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          flexWrap: 'wrap',
                                        }}
                                      >
                                        <span>
                                          {p.name}
                                          {p.id === currentPlayerId ? ' (You)' : ''}
                                        </span>
                                        {v && v.changesUsed > 0 && (
                                          <span
                                            className="mc-badge"
                                            style={{
                                              fontSize: '0.56rem',
                                              padding: '2px 5px',
                                              backgroundColor: '#3a2248',
                                              color: '#e2b8ff',
                                              border: '1px solid #b866d6',
                                            }}
                                          >
                                            CHANGED
                                          </span>
                                        )}
                                      </div>
                                      {v?.comment && (
                                        <div
                                          style={{
                                            fontFamily: "'VT323', monospace",
                                            fontSize: '1.2rem',
                                            color: '#d8ffd8',
                                            lineHeight: 1.15,
                                          }}
                                        >
                                          “{v.comment}”
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    {v && vStyle ? (
                                      <>
                                        {lastPrev && (
                                          <span
                                            style={{
                                              fontFamily: "'VT323', monospace",
                                              fontSize: '1.15rem',
                                              color: '#b5a2cc',
                                            }}
                                            title={`Changed from ${lastPrev.score}/10 to ${v.score}/10`}
                                          >
                                            <span style={{ textDecoration: 'line-through' }}>
                                              {lastPrev.score}/10
                                            </span>{' '}
                                            →
                                          </span>
                                        )}
                                        <span
                                          className="mc-badge"
                                          style={{
                                            backgroundColor: vStyle.bg,
                                            color: vStyle.color,
                                            border: `2px solid ${vStyle.border}`,
                                            fontFamily: "'Press Start 2P', monospace",
                                            fontSize: '0.72rem',
                                            padding: '4px 8px',
                                          }}
                                        >
                                          {v.score}/10
                                        </span>
                                      </>
                                    ) : (
                                      <span
                                        style={{
                                          fontFamily: "'VT323', monospace",
                                          fontSize: '1.12rem',
                                          color: '#999999',
                                        }}
                                      >
                                        Not voted yet
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Preserved Previous Vote & Comment History */}
                                {prevHistory && (
                                  <div
                                    style={{
                                      marginLeft: '32px',
                                      padding: '6px 10px',
                                      backgroundColor: 'rgba(184, 102, 214, 0.12)',
                                      borderLeft: '3px solid #b866d6',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '4px',
                                    }}
                                  >
                                    {prevHistory.map((h, idx) => (
                                      <div
                                        key={`${p.id}-modal-hist-${idx}`}
                                        style={{
                                          fontFamily: "'VT323', monospace",
                                          fontSize: '1.08rem',
                                          color: '#c9bdd6',
                                          lineHeight: 1.2,
                                        }}
                                      >
                                        <span style={{ color: '#e2b8ff', fontWeight: 700 }}>
                                          Previous vote:
                                        </span>{' '}
                                        <span style={{ textDecoration: 'line-through' }}>
                                          {h.score}/10
                                        </span>
                                        {h.comment ? (
                                          <span style={{ color: '#d8d0e4' }}> — “{h.comment}”</span>
                                        ) : (
                                          <span style={{ color: '#998fa8' }}> (no comment)</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })
                          )}
                          {!inspectCreatorVisible && Object.keys(inspectVotes).length > 0 && (
                            <div
                              style={{
                                padding: '6px 8px',
                                textAlign: 'center',
                                fontFamily: "'VT323', monospace",
                                fontSize: '1.12rem',
                                color: '#ffdd55',
                              }}
                            >
                              🔒 Cast your vote below to reveal who crafted this item &amp; see
                              remaining voters.
                            </div>
                          )}
                        </div>

                        {/* Inline Vote / Change Vote Once Controls (hidden for item creator & unpublished items) */}
                        {inspectIsCreator ? (
                          <div
                            style={{
                              borderTop: '2px solid rgba(255,255,255,0.12)',
                              paddingTop: '10px',
                              textAlign: 'center',
                              fontFamily: "'Silkscreen', monospace",
                              fontSize: '0.72rem',
                              color: '#9ad8ff',
                            }}
                          >
                            ✨ You crafted this item — viewing live stats, votes &amp; comments.
                          </div>
                        ) : (
                          inspectCanVote &&
                          onVoteItem && (
                            <div
                              style={{
                                borderTop: '2px solid rgba(255,255,255,0.12)',
                                paddingTop: '12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px',
                              }}
                            >
                              {!canChange ? (
                                <div
                                  style={{
                                    textAlign: 'center',
                                    fontFamily: "'Silkscreen', monospace",
                                    fontSize: '0.74rem',
                                    color: '#d580ff',
                                    padding: '6px',
                                  }}
                                >
                                  🔒 Your vote ({myVote?.score}/10) is locked — you already used your
                                  1 vote change.
                                </div>
                              ) : !showVoteEditor && myVote ? (
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: '8px',
                                  }}
                                >
                                  <span
                                    style={{
                                      fontFamily: "'VT323', monospace",
                                      fontSize: '1.2rem',
                                      color: '#b8ffb8',
                                    }}
                                  >
                                    You voted {myVote.score}/10 ({changesLeft} change left)
                                  </span>
                                  <button
                                    type="button"
                                    className="mc-btn mc-btn-gold"
                                    onClick={() => {
                                      playSound('click');
                                      setModalScore(myVote.score);
                                      setModalComment(myVote.comment || '');
                                      setShowVoteEditor(true);
                                    }}
                                    style={{
                                      fontSize: '0.74rem',
                                      padding: '8px 12px',
                                      minHeight: '40px',
                                    }}
                                  >
                                    ✏️ CHANGE MY VOTE (1 LEFT)
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      flexWrap: 'wrap',
                                      gap: '6px',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontFamily: "'Silkscreen', monospace",
                                        fontSize: '0.74rem',
                                        color: '#ffdd55',
                                      }}
                                    >
                                      {myVote
                                        ? '✏️ CHANGE YOUR VOTE (USES 1 CHANGE):'
                                        : '🗳️ CAST YOUR VOTE (0–10):'}
                                    </span>
                                    {myVote && (
                                      <button
                                        type="button"
                                        className="mc-btn"
                                        onClick={() => {
                                          playSound('click');
                                          onVoteDraftChange?.(inspectItem.id, null);
                                          setShowVoteEditor(false);
                                        }}
                                        style={{
                                          fontSize: '0.68rem',
                                          padding: '4px 8px',
                                          minHeight: '32px',
                                        }}
                                      >
                                        Cancel
                                      </button>
                                    )}
                                  </div>

                                  <div
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
                                      gap: '4px',
                                    }}
                                  >
                                    {SCORE_OPTIONS.map((score) => {
                                      const selected = modalScore === score;
                                      const st = getScoreBadgeStyle(score);
                                      return (
                                        <button
                                          key={score}
                                          type="button"
                                          onClick={() => {
                                            playSound('grade');
                                            setModalScore(score);
                                            const isBaseline = myVote
                                              ? score === myVote.score &&
                                                modalComment.trim() === (myVote.comment || '').trim()
                                              : false;
                                            onVoteDraftChange?.(
                                              inspectItem.id,
                                              isBaseline
                                                ? null
                                                : {
                                                    score,
                                                    comment: modalComment,
                                                    updatedAt: Date.now(),
                                                  }
                                            );
                                          }}
                                          style={{
                                            minHeight: '38px',
                                            padding: '2px',
                                            cursor: 'pointer',
                                            fontFamily: "'Press Start 2P', monospace",
                                            fontSize: score === 10 ? '0.62rem' : '0.72rem',
                                            color: selected ? '#fff' : '#ddd',
                                            backgroundColor: selected ? st.bg : '#4a4a4a',
                                            border: selected
                                              ? `2px solid ${st.border}`
                                              : '2px solid #222',
                                          }}
                                        >
                                          {score}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <input
                                    type="text"
                                    className="mc-input"
                                    value={modalComment}
                                    maxLength={120}
                                    placeholder="Optional note (e.g. Super cool!)"
                                    onChange={(e) => {
                                      const nextComment = e.target.value;
                                      setModalComment(nextComment);
                                      const isBaseline = myVote
                                        ? modalScore === myVote.score &&
                                          nextComment.trim() === (myVote.comment || '').trim()
                                        : modalScore === null && nextComment.trim() === '';
                                      onVoteDraftChange?.(
                                        inspectItem.id,
                                        isBaseline
                                          ? null
                                          : {
                                              score: modalScore,
                                              comment: nextComment,
                                              updatedAt: Date.now(),
                                            }
                                      );
                                    }}
                                    style={{
                                      width: '100%',
                                      boxSizing: 'border-box',
                                      padding: '8px 10px',
                                      fontSize: '1.1rem',
                                    }}
                                  />

                                  <button
                                    type="button"
                                    className={`mc-btn ${myVote ? 'mc-btn-gold' : 'mc-btn-green'}`}
                                    disabled={!hasModalDiff || !inspectCanVote}
                                    onClick={() => {
                                      if (!inspectCanVote || modalScore === null || !hasModalDiff)
                                        return;
                                      playSound('xp');
                                      if (!myVote) {
                                        setJustRevealedItemId(inspectItem.id);
                                      }
                                      onVoteDraftChange?.(inspectItem.id, null);
                                      onVoteItem(inspectItem.id, modalScore, modalComment.trim());
                                      setShowVoteEditor(false);
                                    }}
                                    style={{
                                      width: '100%',
                                      minHeight: '46px',
                                      fontFamily: "'Press Start 2P', monospace",
                                      fontSize: '0.74rem',
                                      opacity: hasModalDiff ? 1 : 0.5,
                                      cursor: hasModalDiff ? 'pointer' : 'not-allowed',
                                    }}
                                  >
                                    {modalScore === null
                                      ? 'PICK A SCORE (0–10)'
                                      : myVote
                                        ? hasModalDiff
                                          ? `CONFIRM VOTE CHANGE (${modalScore}/10)`
                                          : 'PICK A NEW SCORE OR NOTE'
                                        : `SUBMIT VOTE (${modalScore}/10)`}
                                  </button>
                                </>
                              )}
                            </div>
                          )
                        )}
                      </div>
                  </div>
                  )}

                  {/* Creator-Only Hide / Unhide Action (published non-demo items only; unpublished items use Delete) */}
                  {onToggleHideItem &&
                    inspectPublished &&
                    !inspectIsDemo &&
                    inspectItem.creatorId === currentPlayerId && (
                    <div
                      style={{
                        borderTop: '2px solid rgba(255,255,255,0.15)',
                        paddingTop: '14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '10px',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "'VT323', monospace",
                          fontSize: '1.15rem',
                          color: '#aaaaaa',
                        }}
                      >
                        {inspectItem.hidden
                          ? 'Hidden from Shared Chest & Inbox (still saved safely).'
                          : 'Only you (the creator) can hide or unhide this item.'}
                      </span>
                      <button
                        type="button"
                        className={`mc-btn ${inspectItem.hidden ? 'mc-btn-green' : 'mc-btn-red'}`}
                        onClick={() => {
                          playSound('click');
                          onToggleHideItem(inspectItem.id);
                          setInspectItemId(null);
                        }}
                        style={{
                          fontSize: '0.78rem',
                          padding: '10px 16px',
                          minHeight: '44px',
                        }}
                      >
                        {inspectItem.hidden ? '👁 UNHIDE ITEM' : '🙈 HIDE ITEM'}
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};

export default SharedChest;
