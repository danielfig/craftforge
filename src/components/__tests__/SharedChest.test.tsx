import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SharedChest, SharedChestProps } from '../SharedChest';
import { CraftItem, PlayerId, PlayerProfile } from '../../types';

const BLANK_PIXELS = Array(256).fill('');

function makePixels(color = '#4de8e8'): string[] {
  const px = BLANK_PIXELS.slice();
  px[0] = color;
  px[17] = color;
  return px;
}

const PLAYERS: Record<PlayerId, PlayerProfile> = {
  p1: { id: 'p1', name: 'Alice', avatarId: 'knight', color: '#4aedf9' },
  p2: { id: 'p2', name: 'Bob', avatarId: 'explorer', color: '#55ff55' },
  p3: { id: 'p3', name: 'Cara', avatarId: 'mage', color: '#ffaa00' },
};

function makeItem(overrides: Partial<CraftItem> = {}): CraftItem {
  return {
    id: 'item-1',
    realmCode: 'TESTREALM',
    name: 'Crystal Blade',
    description: 'Cuts through bedrock with a sparkle.',
    category: 'weapon',
    rarity: 'rare',
    enchanted: false,
    pixels: makePixels(),
    creatorId: 'p1',
    recipientId: 'all',
    createdAt: 1_700_000_000_000,
    grade: null,
    votes: {},
    published: true,
    ...overrides,
  };
}

function renderSharedChest(overrides: Partial<SharedChestProps> = {}) {
  const props: SharedChestProps = {
    items: [],
    players: PLAYERS,
    currentPlayerId: 'p1',
    onEditItem: vi.fn(),
    onPublishItem: vi.fn(),
    onDeleteItem: vi.fn(),
    onToggleHideItem: vi.fn(),
    onVoteItem: vi.fn(),
    onFilterChange: vi.fn(),
    onSortChange: vi.fn(),
    onVoteDraftChange: vi.fn(),
    ...overrides,
  };
  const user = userEvent.setup();
  const view = render(<SharedChest {...props} />);
  return { user, props, ...view };
}

describe('SharedChest', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders empty state when chest has no items and filter-specific empty states', async () => {
    const { user } = renderSharedChest({ items: [], currentPlayerId: 'p1' });

    expect(screen.getByText('SHARED DOUBLE CHEST')).toBeInTheDocument();
    expect(screen.getByText('0 items')).toBeInTheDocument();
    expect(
      screen.getByText(/No items in this chest filter yet/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Unpublished \(0\)/i }));
    expect(screen.getByText(/No unpublished items right now/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'By Alice' }));
    expect(screen.getByText(/You haven't crafted any items yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'By Bob' }));
    expect(
      screen.getByText(/No revealed items by Bob yet\. Vote on items to reveal who crafted them!/i)
    ).toBeInTheDocument();
  });

  it('sorts the player leaderboard from highest to lowest average score with ungraded players last', () => {
    const items: CraftItem[] = [
      // Bob has avg 9.0
      makeItem({
        id: 'bob-1',
        name: 'Bob Hammer',
        creatorId: 'p2',
        votes: {
          p1: { playerId: 'p1', score: 9, votedAt: 100, changesUsed: 0 },
        },
        grade: 9,
      }),
      // Cara has avg 7.5 (two items: 8 and 7)
      makeItem({
        id: 'cara-1',
        name: 'Cara Wand',
        creatorId: 'p3',
        votes: {
          p1: { playerId: 'p1', score: 8, votedAt: 101, changesUsed: 0 },
        },
        grade: 8,
      }),
      makeItem({
        id: 'cara-2',
        name: 'Cara Hat',
        creatorId: 'p3',
        votes: {
          p2: { playerId: 'p2', score: 7, votedAt: 102, changesUsed: 0 },
        },
        grade: 7,
      }),
      // Alice has avg 5.0
      makeItem({
        id: 'alice-1',
        name: 'Alice Boots',
        creatorId: 'p1',
        votes: {
          p2: { playerId: 'p2', score: 5, votedAt: 103, changesUsed: 0 },
        },
        grade: 5,
      }),
      // Demo item should be excluded from TOTAL CRAFTED and GRADED ITEMS
      makeItem({
        id: 'starter-emerald-thunderblade',
        name: 'Emerald Thunderblade',
        creatorId: 'neon',
        isDemo: true,
        votes: {
          p1: { playerId: 'p1', score: 10, votedAt: 104, changesUsed: 0 },
        },
        grade: 10,
      }),
    ];

    const playersWithUngraded: Record<PlayerId, PlayerProfile> = {
      ...PLAYERS,
      p4: { id: 'p4', name: 'Zara', avatarId: 'slime', color: '#ff66cc' },
    };

    renderSharedChest({ items, players: playersWithUngraded, currentPlayerId: 'p1' });

    const avgLabels = screen.getAllByText(/AVG$/).map((el) => el.textContent);
    expect(avgLabels).toEqual(['Bob AVG', 'Cara AVG', 'Alice AVG', 'Zara AVG']);

    // Check values
    expect(screen.getByText('9.0')).toBeInTheDocument();
    expect(screen.getByText('7.5')).toBeInTheDocument();
    expect(screen.getByText('5.0')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();

    // Filter buttons by player also follow sorted order
    const playerFilterButtons = screen
      .getAllByRole('button', { name: /^By / })
      .map((b) => b.textContent);
    expect(playerFilterButtons).toEqual(['By Bob', 'By Cara', 'By Alice', 'By Zara']);
  });

  it('implements blind-crafter privacy: hides crafter name until current player votes, while always showing own items', async () => {
    const bobUnvoted = makeItem({
      id: 'bob-unvoted',
      name: 'Mystery Axe',
      creatorId: 'p2',
      votes: {
        p3: { playerId: 'p3', score: 8, comment: 'Nice!', votedAt: 200, changesUsed: 0 },
      },
      grade: 8,
    });
    const bobVoted = makeItem({
      id: 'bob-voted',
      name: 'Revealed Bow',
      creatorId: 'p2',
      votes: {
        p1: { playerId: 'p1', score: 10, comment: 'Epic!', votedAt: 201, changesUsed: 0 },
      },
      grade: 10,
    });
    const aliceOwn = makeItem({
      id: 'alice-own',
      name: 'My Own Shield',
      creatorId: 'p1',
    });

    const { user } = renderSharedChest({
      items: [bobUnvoted, bobVoted, aliceOwn],
      currentPlayerId: 'p1',
    });

    // Unvoted item card hides Bob's name and shows "Vote to reveal"
    const mysteryCard = screen.getByText('Mystery Axe').closest('[role="button"]') as HTMLElement;
    expect(within(mysteryCard).getByText('Vote to reveal')).toBeInTheDocument();
    expect(within(mysteryCard).queryByText('Bob')).not.toBeInTheDocument();

    // Voted item card reveals Bob and shows current player's score
    const revealedCard = screen.getByText('Revealed Bow').closest('[role="button"]') as HTMLElement;
    expect(within(revealedCard).getByText('Bob')).toBeInTheDocument();
    expect(within(revealedCard).getByText('You:10')).toBeInTheDocument();

    // Own item card shows Alice (You)
    const ownCard = screen.getByText('My Own Shield').closest('[role="button"]') as HTMLElement;
    expect(within(ownCard).getByText('Alice (You)')).toBeInTheDocument();

    // Filtering "By Bob" only includes Revealed Bow, NOT Mystery Axe (prevents blind-crafter leak)
    await user.click(screen.getByRole('button', { name: 'By Bob' }));
    expect(screen.getByText('Revealed Bow')).toBeInTheDocument();
    expect(screen.queryByText('Mystery Axe')).not.toBeInTheDocument();

    // Return to All and open inspect modal on Mystery Axe -> crafter is still ???
    await user.click(screen.getByRole('button', { name: 'All' }));
    await user.click(screen.getByText('Mystery Axe'));

    const dialog = screen.getByRole('dialog', { name: 'Inspect Mystery Axe' });
    expect(within(dialog).getByText('???')).toBeInTheDocument();
    expect(within(dialog).getByText('(Vote to reveal)')).toBeInTheDocument();
    // Cara's vote is shown, but Bob is NOT listed as "Not voted yet" (which would leak Bob as creator)
    expect(within(dialog).getByText('Cara')).toBeInTheDocument();
    expect(within(dialog).queryByText('Bob')).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/Cast your vote below to reveal who crafted this item/i)
    ).toBeInTheDocument();
  });

  it('shows own unpublished drafts with Edit and Publish confirmation controls and hides other players drafts', async () => {
    const onEditItem = vi.fn();
    const onPublishItem = vi.fn();
    const onDeleteItem = vi.fn();
    const aliceDraft = makeItem({
      id: 'alice-draft',
      name: 'Secret Draft Sword',
      creatorId: 'p1',
      published: false,
    });
    const aliceIncomplete = makeItem({
      id: 'alice-incomplete',
      name: '   ',
      pixels: Array(256).fill(''),
      creatorId: 'p1',
      published: false,
      createdAt: 500,
    });
    const bobDraft = makeItem({
      id: 'bob-draft',
      name: 'Bobs Secret Draft',
      creatorId: 'p2',
      published: false,
    });

    const { user } = renderSharedChest({
      items: [aliceDraft, aliceIncomplete, bobDraft],
      currentPlayerId: 'p1',
      onEditItem,
      onPublishItem,
      onDeleteItem,
    });

    // Bob's unpublished item must never be visible to Alice
    expect(screen.queryByText('Bobs Secret Draft')).not.toBeInTheDocument();
    expect(screen.getByText('Secret Draft Sword')).toBeInTheDocument();
    expect(screen.getByText('Untitled Item')).toBeInTheDocument();
    expect(screen.getAllByText('🔒 UNPUBLISHED')).toHaveLength(2);
    expect(screen.getAllByText('PRIVATE')).toHaveLength(2);

    const completeCard = screen
      .getByText('Secret Draft Sword')
      .closest('.cf-chest-card') as HTMLElement;
    const incompleteCard = screen
      .getByText('Untitled Item')
      .closest('.cf-chest-card') as HTMLElement;

    // Incomplete item disables Publish with specific hint, while Edit and Delete stay enabled
    expect(within(incompleteCard).getByRole('button', { name: '🚀 Publish' })).toBeDisabled();
    expect(within(incompleteCard).getByText('Draw art & add a name to publish')).toBeInTheDocument();

    // Edit button on card calls onEditItem without opening inspect modal
    await user.click(within(completeCard).getByRole('button', { name: '✏️ Edit' }));
    expect(onEditItem).toHaveBeenCalledWith('alice-draft');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Publish button opens inline confirm box, Cancel dismisses, Confirm calls onPublishItem
    await user.click(within(completeCard).getByRole('button', { name: '🚀 Publish' }));
    expect(within(completeCard).getByText(/Publish now\?/i)).toBeInTheDocument();
    await user.click(within(completeCard).getByRole('button', { name: 'Cancel' }));
    expect(onPublishItem).not.toHaveBeenCalled();

    await user.click(within(completeCard).getByRole('button', { name: '🚀 Publish' }));
    await user.click(within(completeCard).getByRole('button', { name: '✓ Publish' }));
    expect(onPublishItem).toHaveBeenCalledWith('alice-draft');

    // Delete button opens inline confirm box, Keep dismisses, Delete calls onDeleteItem
    await user.click(within(completeCard).getByRole('button', { name: '🗑️ Delete' }));
    expect(within(completeCard).getByText(/Delete “Secret Draft Sword” forever/i)).toBeInTheDocument();
    await user.click(within(completeCard).getByRole('button', { name: 'Keep' }));
    expect(onDeleteItem).not.toHaveBeenCalled();

    await user.click(within(completeCard).getByRole('button', { name: '🗑️ Delete' }));
    await user.click(within(completeCard).getByRole('button', { name: '🗑️ Delete' }));
    expect(onDeleteItem).toHaveBeenCalledWith('alice-draft');
  });

  it('supports unpublished item Edit, Publish, and Delete confirmation inside the inspection modal and omits Hide', async () => {
    const onEditItem = vi.fn();
    const onPublishItem = vi.fn();
    const onDeleteItem = vi.fn();
    const aliceDraft = makeItem({
      id: 'draft-modal',
      name: 'Modal Draft Axe',
      creatorId: 'p1',
      published: false,
      updatedAt: 1_700_000_500_000,
    });

    const { user } = renderSharedChest({
      items: [aliceDraft],
      currentPlayerId: 'p1',
      onEditItem,
      onPublishItem,
      onDeleteItem,
    });

    // Open modal with keyboard Enter on card
    const card = screen.getByText('Modal Draft Axe').closest('[role="button"]') as HTMLElement;
    card.focus();
    fireEvent.keyDown(card, { key: 'Enter' });

    const dialog = screen.getByRole('dialog', { name: 'Inspect Modal Draft Axe' });
    expect(within(dialog).getByText('🔒 UNPUBLISHED ITEM — PRIVATE')).toBeInTheDocument();
    expect(within(dialog).getByText('NOT OPEN FOR VOTING')).toBeInTheDocument();
    // Unpublished items use Delete instead of Hide
    expect(within(dialog).queryByRole('button', { name: /HIDE ITEM/i })).not.toBeInTheDocument();

    // Publish confirm flow inside modal
    await user.click(within(dialog).getByRole('button', { name: /Publish Item/i }));
    expect(within(dialog).getByText(/CONFIRM PUBLISH\?/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onPublishItem).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /Publish Item/i }));
    await user.click(within(dialog).getByRole('button', { name: /Confirm Publish/i }));
    expect(onPublishItem).toHaveBeenCalledWith('draft-modal');

    // Delete confirm flow inside modal
    await user.click(within(dialog).getByRole('button', { name: /🗑️ Delete/i }));
    expect(within(dialog).getByText(/DELETE UNPUBLISHED ITEM\?/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Keep Item' }));
    expect(onDeleteItem).not.toHaveBeenCalled();

    // Edit Item inside modal calls onEditItem and closes modal
    await user.click(within(dialog).getByRole('button', { name: /Edit Item/i }));
    expect(onEditItem).toHaveBeenCalledWith('draft-modal');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Reopen and confirm Delete inside modal -> calls onDeleteItem and closes modal
    await user.click(screen.getByText('Modal Draft Axe'));
    const reopenDialog = screen.getByRole('dialog', { name: 'Inspect Modal Draft Axe' });
    await user.click(within(reopenDialog).getByRole('button', { name: /🗑️ Delete/i }));
    await user.click(within(reopenDialog).getByRole('button', { name: /Yes, Delete/i }));
    expect(onDeleteItem).toHaveBeenCalledWith('draft-modal');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('filters items by All, Unpublished, Voted, No Votes Yet, Needs My Vote and sorts by Newest or Highest Score', async () => {
    const onFilterChange = vi.fn();
    const onSortChange = vi.fn();

    const oldHigh = makeItem({
      id: 'old-high',
      name: 'Old High Score',
      creatorId: 'p2',
      createdAt: 1000,
      votes: {
        p1: { playerId: 'p1', score: 10, votedAt: 1500, changesUsed: 0 },
      },
      grade: 10,
    });
    const newLow = makeItem({
      id: 'new-low',
      name: 'New Low Score',
      creatorId: 'p2',
      createdAt: 3000,
      votes: {
        p3: { playerId: 'p3', score: 4, votedAt: 3100, changesUsed: 0 },
      },
      grade: 4,
    });
    const pendingItem = makeItem({
      id: 'pending',
      name: 'No Votes Yet Item',
      creatorId: 'p3',
      createdAt: 2000,
      votes: {},
      grade: null,
    });
    const myDraft = makeItem({
      id: 'my-draft',
      name: 'My Private Draft',
      creatorId: 'p1',
      createdAt: 4000,
      published: false,
    });

    const { user } = renderSharedChest({
      items: [oldHigh, newLow, pendingItem, myDraft],
      currentPlayerId: 'p1',
      onFilterChange,
      onSortChange,
    });

    // Default sort is Newest: My Private Draft (4000), New Low Score (3000), No Votes Yet Item (2000), Old High Score (1000)
    const getCardNames = () =>
      Array.from(document.querySelectorAll('.cf-chest-card')).map((el) =>
        el.querySelector('.mc-slot img')?.getAttribute('alt')
      );
    expect(getCardNames()).toEqual([
      'My Private Draft',
      'New Low Score',
      'No Votes Yet Item',
      'Old High Score',
    ]);

    // Sort by Highest Score: Old High Score (10), New Low Score (4), No Votes Yet Item (-1), My Private Draft (-2)
    await user.click(screen.getByRole('button', { name: 'Highest Score' }));
    expect(onSortChange).toHaveBeenCalledWith('highest');
    expect(getCardNames()).toEqual([
      'Old High Score',
      'New Low Score',
      'No Votes Yet Item',
      'My Private Draft',
    ]);

    // Filter: Voted
    await user.click(screen.getByRole('button', { name: 'Voted' }));
    expect(onFilterChange).toHaveBeenCalledWith('graded');
    expect(getCardNames()).toEqual(['Old High Score', 'New Low Score']);

    // Filter: No Votes Yet
    await user.click(screen.getByRole('button', { name: 'No Votes Yet' }));
    expect(onFilterChange).toHaveBeenCalledWith('pending');
    expect(getCardNames()).toEqual(['No Votes Yet Item']);

    // Filter: Needs My Vote (items by others that p1 hasn't voted on: New Low Score & No Votes Yet Item)
    await user.click(screen.getByRole('button', { name: 'Needs My Vote' }));
    expect(onFilterChange).toHaveBeenCalledWith('needs_vote');
    expect(getCardNames()).toEqual(['New Low Score', 'No Votes Yet Item']);

    // Filter: Unpublished
    await user.click(screen.getByRole('button', { name: /Unpublished \(1\)/i }));
    expect(onFilterChange).toHaveBeenCalledWith('unpublished');
    expect(getCardNames()).toEqual(['My Private Draft']);
  });

  it('allows casting a vote, changing a vote once, and displays locked state with previous vote history in the inspect modal', async () => {
    const onVoteItem = vi.fn();
    const onVoteDraftChange = vi.fn();
    const target = makeItem({
      id: 'votable',
      name: 'Lava Trident',
      creatorId: 'p2',
      enchanted: true,
    });

    const { user, rerender, props } = renderSharedChest({
      items: [target],
      currentPlayerId: 'p1',
      onVoteItem,
      onVoteDraftChange,
    });

    await user.click(screen.getByText('Lava Trident'));
    const dialog = screen.getByRole('dialog', { name: 'Inspect Lava Trident' });

    const submitBtn = within(dialog).getByRole('button', { name: /PICK A SCORE/i });
    expect(submitBtn).toBeDisabled();

    // Pick score 9 and type comment
    await user.click(within(dialog).getByRole('button', { name: '9' }));
    expect(onVoteDraftChange).toHaveBeenCalledWith(
      'votable',
      expect.objectContaining({ score: 9, comment: '' })
    );

    const commentInput = within(dialog).getByPlaceholderText(/Optional note/i);
    await user.type(commentInput, '  Awesome trident!  ');

    const readySubmit = within(dialog).getByRole('button', { name: 'SUBMIT VOTE (9/10)' });
    expect(readySubmit).toBeEnabled();
    await user.click(readySubmit);

    expect(onVoteItem).toHaveBeenCalledWith('votable', 9, 'Awesome trident!');
    expect(onVoteDraftChange).toHaveBeenLastCalledWith('votable', null);

    // Rerender with updated vote (changesUsed: 0) -> reveals crafter banner + Change Vote button
    const votedItem: CraftItem = {
      ...target,
      votes: {
        p1: {
          playerId: 'p1',
          score: 9,
          comment: 'Awesome trident!',
          votedAt: 500,
          changesUsed: 0,
        },
      },
      grade: 9,
    };
    rerender(<SharedChest {...props} items={[votedItem]} />);

    expect(within(dialog).getByText(/CRAFTER REVEALED!/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/You voted 9\/10 \(1 change left\)/i)).toBeInTheDocument();

    // Open change vote editor, change to 10, submit
    await user.click(within(dialog).getByRole('button', { name: /CHANGE MY VOTE \(1 LEFT\)/i }));
    await user.click(within(dialog).getByRole('button', { name: '10' }));
    await user.click(within(dialog).getByRole('button', { name: 'CONFIRM VOTE CHANGE (10/10)' }));
    expect(onVoteItem).toHaveBeenLastCalledWith('votable', 10, 'Awesome trident!');

    // Rerender with locked vote + history
    const lockedItem: CraftItem = {
      ...votedItem,
      votes: {
        p1: {
          playerId: 'p1',
          score: 10,
          comment: 'Even better!',
          votedAt: 600,
          changesUsed: 1,
          history: [{ score: 9, comment: 'Awesome trident!', votedAt: 500 }],
        },
      },
      grade: 10,
    };
    rerender(<SharedChest {...props} items={[lockedItem]} />);

    expect(within(dialog).getByText(/Your vote \(10\/10\) is locked/i)).toBeInTheDocument();
    expect(within(dialog).getByText('CHANGED')).toBeInTheDocument();
    expect(within(dialog).getByText(/Previous vote:/i)).toBeInTheDocument();

    // Escape closes modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('supports creator-only Hide/Unhide item flow, shows Hidden filter, and hides the control for non-creators and demo items', async () => {
    const onToggleHideItem = vi.fn();
    const aliceVisible = makeItem({
      id: 'alice-vis',
      name: 'Alice Gem',
      creatorId: 'p1',
      hidden: false,
      votes: {
        p2: { playerId: 'p2', score: 8, votedAt: 100, changesUsed: 0 },
      },
      grade: 8,
    });
    const aliceHidden = makeItem({
      id: 'alice-hid',
      name: 'Alice Hidden Ring',
      creatorId: 'p1',
      hidden: true,
    });
    const bobItem = makeItem({
      id: 'bob-pub',
      name: 'Bob Pickaxe',
      creatorId: 'p2',
    });
    const demoItem = makeItem({
      id: 'starter-magma-apple',
      name: 'Magma Jump Apple',
      creatorId: 'neon',
      isDemo: true,
    });

    const { user } = renderSharedChest({
      items: [aliceVisible, aliceHidden, bobItem, demoItem],
      currentPlayerId: 'p1',
      onToggleHideItem,
    });

    // Creator can hide own visible item
    await user.click(screen.getByText('Alice Gem'));
    const aliceDialog = screen.getByRole('dialog', { name: 'Inspect Alice Gem' });
    expect(within(aliceDialog).getByText(/You crafted this item/i)).toBeInTheDocument();
    expect(within(aliceDialog).getByText('VOTES RECEIVED')).toBeInTheDocument();
    expect(within(aliceDialog).getByText('HIGH / LOW')).toBeInTheDocument();
    await user.click(within(aliceDialog).getByRole('button', { name: /HIDE ITEM/i }));
    expect(onToggleHideItem).toHaveBeenCalledWith('alice-vis');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Hidden filter shows creator's hidden item and allows Unhide
    await user.click(screen.getByRole('button', { name: /Hidden \(1\)/i }));
    expect(screen.getByText('Alice Hidden Ring')).toBeInTheDocument();
    await user.click(screen.getByText('Alice Hidden Ring'));
    const hiddenDialog = screen.getByRole('dialog', { name: 'Inspect Alice Hidden Ring' });
    await user.click(within(hiddenDialog).getByRole('button', { name: /UNHIDE ITEM/i }));
    expect(onToggleHideItem).toHaveBeenCalledWith('alice-hid');

    // Switch back to All: non-creator cannot hide Bob's item
    await user.click(screen.getByRole('button', { name: 'All' }));
    await user.click(screen.getByText('Bob Pickaxe'));
    const bobDialog = screen.getByRole('dialog', { name: 'Inspect Bob Pickaxe' });
    expect(within(bobDialog).queryByRole('button', { name: /HIDE ITEM/i })).not.toBeInTheDocument();
    await user.click(within(bobDialog).getByRole('button', { name: 'Close inspection modal' }));

    // Demo item also cannot be hidden
    await user.click(screen.getByText('Magma Jump Apple'));
    const demoDialog = screen.getByRole('dialog', { name: 'Inspect Magma Jump Apple' });
    expect(within(demoDialog).queryByRole('button', { name: /HIDE ITEM/i })).not.toBeInTheDocument();
  });

  it('restores a saved vote draft when opening the inspection modal and resets hidden filter when hidden items become empty', async () => {
    const onFilterChange = vi.fn();
    const target = makeItem({
      id: 'draft-vote-item',
      name: 'Sky Boots',
      creatorId: 'p2',
    });
    const hiddenItem = makeItem({
      id: 'hid-1',
      name: 'Hidden Cloak',
      creatorId: 'p1',
      hidden: true,
    });

    const { user, rerender, props } = renderSharedChest({
      items: [target, hiddenItem],
      currentPlayerId: 'p1',
      initialFilter: 'hidden',
      voteDrafts: {
        'draft-vote-item': { score: 7, comment: 'Saved draft note', updatedAt: 1000 },
      },
      onFilterChange,
    });

    // When hidden items disappear, filter resets to 'all'
    rerender(<SharedChest {...props} items={[target]} />);
    expect(onFilterChange).toHaveBeenCalledWith('all');

    await user.click(screen.getByText('Sky Boots'));
    const dialog = screen.getByRole('dialog', { name: 'Inspect Sky Boots' });
    expect(within(dialog).getByPlaceholderText(/Optional note/i)).toHaveValue('Saved draft note');
    expect(within(dialog).getByRole('button', { name: 'SUBMIT VOTE (7/10)' })).toBeEnabled();
  });
});
