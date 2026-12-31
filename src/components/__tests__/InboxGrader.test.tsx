import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InboxGrader, InboxGraderProps } from '../InboxGrader';
import { CraftItem, PlayerId, PlayerProfile } from '../../types';

const BLANK_PIXELS = Array(256).fill('');

function makePixels(color = '#55ff55'): string[] {
  const px = BLANK_PIXELS.slice();
  px[0] = color;
  px[33] = color;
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
    name: 'Ender Katana',
    description: 'Teleports you behind mobs on critical hit!',
    category: 'weapon',
    rarity: 'epic',
    enchanted: true,
    pixels: makePixels(),
    creatorId: 'p2',
    recipientId: 'all',
    createdAt: Date.now() - 60_000,
    grade: null,
    votes: {},
    published: true,
    ...overrides,
  };
}

function renderInboxGrader(overrides: Partial<InboxGraderProps> = {}) {
  const props: InboxGraderProps = {
    items: [],
    players: PLAYERS,
    currentPlayerId: 'p1',
    onGradeItem: vi.fn(),
    onEditItem: vi.fn(),
    onPublishItem: vi.fn(),
    onFilterChange: vi.fn(),
    onSelectedItemChange: vi.fn(),
    onVoteDraftChange: vi.fn(),
    ...overrides,
  };
  const user = userEvent.setup();
  const view = render(<InboxGrader {...props} />);
  return { user, props, ...view };
}

describe('InboxGrader', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders empty inbox state when there are no visible crafted items', () => {
    renderInboxGrader({ items: [], currentPlayerId: 'p1' });

    expect(screen.getByText('VOTE & RATE ITEMS')).toBeInTheDocument();
    expect(screen.getByText('ALL VOTED!')).toBeInTheDocument();
    expect(screen.getByText('No crafted items yet!')).toBeInTheDocument();
  });

  it('excludes own items, hidden items, and other players unpublished drafts from Needs Vote queue', () => {
    const bobPublished = makeItem({ id: 'bob-pub', name: 'Bob Sword', creatorId: 'p2' });
    const bobDraft = makeItem({
      id: 'bob-draft',
      name: 'Bob Secret Draft',
      creatorId: 'p2',
      published: false,
    });
    const bobHidden = makeItem({
      id: 'bob-hidden',
      name: 'Bob Hidden Item',
      creatorId: 'p2',
      hidden: true,
    });
    const aliceOwnPublished = makeItem({
      id: 'alice-pub',
      name: 'Alice Own Blade',
      creatorId: 'p1',
      published: true,
    });
    const aliceOwnDraft = makeItem({
      id: 'alice-draft',
      name: 'Alice Own Draft',
      creatorId: 'p1',
      published: false,
    });

    renderInboxGrader({
      items: [bobPublished, bobDraft, bobHidden, aliceOwnPublished, aliceOwnDraft],
      currentPlayerId: 'p1',
    });

    // Only Bob's published item needs Alice's vote
    expect(screen.getByText('1 NEED YOUR VOTE')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Needs Vote (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Votes (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Items (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All (3)' })).toBeInTheDocument();

    // Never shows Bob's unpublished draft or hidden item anywhere
    expect(screen.queryByText('Bob Secret Draft')).not.toBeInTheDocument();
    expect(screen.queryByText('Bob Hidden Item')).not.toBeInTheDocument();
  });

  it('hides crafter name before voting and reveals it immediately upon submitting a vote, with Next to Vote queue advancement', async () => {
    const onGradeItem = vi.fn();
    const onVoteDraftChange = vi.fn();
    const onSelectedItemChange = vi.fn();

    const itemA = makeItem({
      id: 'item-a',
      name: 'Blaze Rod',
      creatorId: 'p2',
      createdAt: Date.now() - 10_000,
    });
    const itemB = makeItem({
      id: 'item-b',
      name: 'Frost Crown',
      creatorId: 'p3',
      createdAt: Date.now() - 20_000,
    });

    const { user, rerender, props } = renderInboxGrader({
      items: [itemA, itemB],
      currentPlayerId: 'p1',
      onGradeItem,
      onVoteDraftChange,
      onSelectedItemChange,
    });

    // Before voting: crafter is hidden in queue and bench
    expect(screen.getAllByText('Mystery Crafter')).toHaveLength(2);
    expect(
      screen.getByText(/Crafted by \?\?\? — Vote to reveal who crafted this!/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Bob/)).not.toBeInTheDocument();

    // Submit button disabled until a score is chosen
    expect(screen.getByRole('button', { name: /PICK A SCORE \(0–10\) FIRST/i })).toBeDisabled();

    // Click score 10 -> shows NETHERITE LEGEND! rank badge
    const score10Btn = screen.getByRole('button', { name: '10' });
    await user.click(score10Btn);
    expect(score10Btn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/10\/10 — NETHERITE LEGEND!/i)).toBeInTheDocument();

    // Click quick note chip
    await user.click(screen.getByRole('button', { name: 'Totally OP!' }));
    expect(screen.getByLabelText(/VOTE NOTE/i)).toHaveValue('Totally OP!');
    expect(onVoteDraftChange).toHaveBeenCalledWith(
      'item-a',
      expect.objectContaining({ score: 10, comment: 'Totally OP!' })
    );

    // Submit vote
    await user.click(screen.getByRole('button', { name: 'SUBMIT VOTE (10/10)' }));
    expect(onGradeItem).toHaveBeenCalledWith('item-a', 10, 'Totally OP!');
    expect(onVoteDraftChange).toHaveBeenLastCalledWith('item-a', null);

    // Rerender with recorded vote on item-a
    const votedItemA: CraftItem = {
      ...itemA,
      votes: {
        p1: {
          playerId: 'p1',
          score: 10,
          comment: 'Totally OP!',
          votedAt: Date.now(),
          changesUsed: 0,
        },
      },
      grade: 10,
    };
    rerender(<InboxGrader {...props} items={[votedItemA, itemB]} />);

    // Reveal banner stays open showing Bob as crafter, with Next to Vote CTA
    expect(screen.getByText(/CRAFTER REVEALED!/i)).toBeInTheDocument();
    expect(screen.getByText(/Crafted by Bob/i)).toBeInTheDocument();

    const nextBtn = screen.getByRole('button', { name: /NEXT TO VOTE \(1 LEFT\)/i });
    await user.click(nextBtn);

    expect(onSelectedItemChange).toHaveBeenLastCalledWith('item-b');
    expect(screen.queryByText(/CRAFTER REVEALED!/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Crafted by \?\?\? — Vote to reveal who crafted this!/i)
    ).toBeInTheDocument();
  });

  it('supports all score buttons (0–10), custom comments, and restores saved vote drafts', async () => {
    const onGradeItem = vi.fn();
    const item = makeItem({ id: 'score-test', name: 'Slime Boots', creatorId: 'p2' });

    const { user } = renderInboxGrader({
      items: [item],
      currentPlayerId: 'p1',
      voteDrafts: {
        'score-test': { score: 0, comment: 'Draft note', updatedAt: 1000 },
      },
      onGradeItem,
    });

    // Restored draft shows score 0 (Bedrock Dud) and draft saved indicator
    expect(screen.getByText('✓ Draft saved')).toBeInTheDocument();
    expect(screen.getByText(/0\/10 — Bedrock Dud/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/VOTE NOTE/i)).toHaveValue('Draft note');

    // Change score across several levels
    await user.click(screen.getByRole('button', { name: '5' }));
    expect(screen.getByText(/5\/10 — Iron Crafter/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '8' }));
    expect(screen.getByText(/8\/10 — Diamond Tier!/i)).toBeInTheDocument();

    const input = screen.getByLabelText(/VOTE NOTE/i);
    await user.clear(input);
    await user.type(input, '  Super bouncy!  ');

    await user.click(screen.getByRole('button', { name: 'SUBMIT VOTE (8/10)' }));
    expect(onGradeItem).toHaveBeenCalledWith('score-test', 8, 'Super bouncy!');
  });

  it('allows changing an existing vote once and locks controls after the 1 allowed change is used', async () => {
    const onGradeItem = vi.fn();
    const votedOnceItem = makeItem({
      id: 'change-item',
      name: 'Gold Pickaxe',
      creatorId: 'p2',
      votes: {
        p1: {
          playerId: 'p1',
          score: 6,
          comment: 'Pretty good',
          votedAt: 1000,
          changesUsed: 0,
        },
      },
      grade: 6,
    });

    const { user, rerender, props } = renderInboxGrader({
      items: [votedOnceItem],
      currentPlayerId: 'p1',
      onGradeItem,
    });

    // Auto-switches to 'all' since 0 unvoted items; crafter Bob is revealed
    expect(screen.getByText(/YOU VOTED 6\/10 — YOU CAN CHANGE YOUR VOTE ONCE/i)).toBeInTheDocument();
    expect(screen.getByText('1 change left')).toBeInTheDocument();

    // Unchanged vote keeps button disabled
    expect(
      screen.getByRole('button', { name: /PICK A NEW SCORE OR NOTE TO CHANGE/i })
    ).toBeDisabled();

    // Picking a new score enables Change Vote button
    await user.click(screen.getByRole('button', { name: '9' }));
    const changeBtn = screen.getByRole('button', {
      name: /CHANGE VOTE TO 9\/10 \(USES 1 CHANGE\)/i,
    });
    expect(changeBtn).toBeEnabled();
    await user.click(changeBtn);
    expect(onGradeItem).toHaveBeenCalledWith('change-item', 9, 'Pretty good');

    // Rerender with locked vote (changesUsed: 1) and history
    const lockedItem: CraftItem = {
      ...votedOnceItem,
      votes: {
        p1: {
          playerId: 'p1',
          score: 9,
          comment: 'Pretty good',
          votedAt: 2000,
          changesUsed: 1,
          history: [{ score: 6, comment: 'Initial thought', votedAt: 1000 }],
        },
      },
      grade: 9,
    };
    rerender(<InboxGrader {...props} items={[lockedItem]} />);

    expect(
      screen.getByText(/VOTE LOCKED AT 9\/10 \(CHANGED FROM 6\/10\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('No changes left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /VOTE LOCKED \(9\/10\)/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: '7' })).toBeDisabled();
    expect(screen.getByLabelText(/VOTE NOTE/i)).toBeDisabled();
    expect(screen.getByText('CHANGED')).toBeInTheDocument();
    expect(screen.getByText(/Previous vote:/i)).toBeInTheDocument();
    expect(screen.getByText(/Initial thought/i)).toBeInTheDocument();
  });

  it('shows Creator Stats Dashboard for own published item and blocks self-voting', async () => {
    const ownItem = makeItem({
      id: 'own-pub',
      name: 'Alice Star Staff',
      creatorId: 'p1',
      published: true,
      votes: {
        p2: { playerId: 'p2', score: 10, comment: 'Incredible!', votedAt: 100, changesUsed: 0 },
        p3: { playerId: 'p3', score: 6, comment: 'Cool look', votedAt: 200, changesUsed: 0 },
      },
      grade: 8,
    });

    renderInboxGrader({
      items: [ownItem],
      currentPlayerId: 'p1',
      initialFilter: 'mine',
    });

    expect(screen.getByText('📊 YOUR ITEM STATS')).toBeInTheDocument();
    expect(screen.getByText(/Creators can't vote on their own items/i)).toBeInTheDocument();
    expect(screen.getByText('AVERAGE SCORE')).toBeInTheDocument();
    expect(screen.getByText('8/10')).toBeInTheDocument();
    expect(screen.getByText('VOTES RECEIVED')).toBeInTheDocument();
    expect(screen.getByText('10 / 6')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /SUBMIT VOTE/i })).not.toBeInTheDocument();
  });

  it('shows Edit, Publish, and Delete confirmation controls for own unpublished item and gates incomplete items in My Items tab', async () => {
    const onEditItem = vi.fn();
    const onPublishItem = vi.fn();
    const onDeleteItem = vi.fn();
    const ownDraft = makeItem({
      id: 'own-draft',
      name: 'Draft Shield',
      creatorId: 'p1',
      published: false,
    });
    const incompleteDraft = makeItem({
      id: 'incomplete-draft',
      name: '   ',
      pixels: Array(256).fill(''),
      creatorId: 'p1',
      published: false,
      createdAt: 500,
    });

    const { user } = renderInboxGrader({
      items: [ownDraft, incompleteDraft],
      currentPlayerId: 'p1',
      initialFilter: 'mine',
      onEditItem,
      onPublishItem,
      onDeleteItem,
    });

    expect(screen.getByText('🔒 UNPUBLISHED ITEM — PRIVATE')).toBeInTheDocument();
    expect(screen.getByText('NOT OPEN FOR VOTING')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Edit Item/i }));
    expect(onEditItem).toHaveBeenCalledWith('own-draft');

    // Publish confirm flow
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    expect(screen.getByText(/CONFIRM PUBLISH\?/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onPublishItem).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Publish/i }));
    expect(onPublishItem).toHaveBeenCalledWith('own-draft');

    // Delete confirm flow
    await user.click(screen.getByRole('button', { name: /Delete/i }));
    expect(screen.getByText(/CONFIRM DELETE\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep Item' }));
    expect(onDeleteItem).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Delete/i }));
    await user.click(screen.getByRole('button', { name: /Yes, Delete/i }));
    expect(onDeleteItem).toHaveBeenCalledWith('own-draft');

    // Select incomplete unpublished item -> shows Untitled Item, disables Publish with hint, still allows Delete
    await user.click(screen.getByRole('button', { name: /Untitled Item/i }));
    expect(screen.getByRole('button', { name: /Publish Item/i })).toBeDisabled();
    expect(
      screen.getByText(/Draw pixel art and give your item a name before publishing/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete/i })).toBeEnabled();
  });

  it('switches queue filter tabs and selects items across the queue', async () => {
    const onFilterChange = vi.fn();
    const onSelectedItemChange = vi.fn();

    const item1 = makeItem({
      id: 'i-1',
      name: 'First Blade',
      creatorId: 'p2',
      createdAt: Date.now() - 5_000,
    });
    const item2 = makeItem({
      id: 'i-2',
      name: 'Second Hammer',
      creatorId: 'p3',
      createdAt: Date.now() - 10_000,
    });
    const demoItem = makeItem({
      id: 'starter-emerald-thunderblade',
      name: 'Emerald Thunderblade',
      creatorId: 'neon',
      isDemo: true,
      createdAt: Date.now() - 30_000,
      votes: {
        p1: { playerId: 'p1', score: 9, votedAt: Date.now() - 1_000, changesUsed: 0 },
      },
      grade: 9,
    });

    const { user } = renderInboxGrader({
      items: [item1, item2, demoItem],
      currentPlayerId: 'p1',
      onFilterChange,
      onSelectedItemChange,
    });

    // Click second item in queue
    await user.click(screen.getByRole('button', { name: /Second Hammer/i }));
    expect(onSelectedItemChange).toHaveBeenCalledWith('i-2');

    // Switch to My Votes tab -> shows voted demo item with Neon revealed
    await user.click(screen.getByRole('button', { name: 'My Votes (1)' }));
    expect(onFilterChange).toHaveBeenCalledWith('voted');
    expect(screen.getByText('By Neon')).toBeInTheDocument();
    expect(screen.getByText('Crafted by Neon')).toBeInTheDocument();

    // Switch to My Items tab -> empty message for this view
    await user.click(screen.getByRole('button', { name: 'My Items (0)' }));
    expect(onFilterChange).toHaveBeenCalledWith('mine');
    expect(screen.getByText('No items in this view yet.')).toBeInTheDocument();
  });
});
