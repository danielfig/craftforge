import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CraftItem, CraftItemInput, PlayerProfile } from '../../types';
import { WEAPON_TEMPLATES } from '../../assets/templates';
import {
  createBlankPixels,
  loadStudioEditorPrefs,
  loadStudioItemHistory,
  saveStudioItemHistory,
} from '../../store/draftStore';
import { playSound } from '../../utils/sounds';
import { ItemStudio } from '../ItemStudio';

vi.mock('../../utils/sounds', () => ({
  playSound: vi.fn(),
}));

vi.mock('../../assets/textures', () => ({
  renderPixelsToDataUrl: vi.fn((pixels: string[], scale = 4) => {
    const sig = pixels
      .map((p, idx) => (p ? `${idx}:${p.toLowerCase()}` : ''))
      .filter(Boolean)
      .slice(0, 8)
      .join('|');
    return `data:image/png;mock-s${scale};${sig}`;
  }),
}));

const WORKSPACE_KEY = 'TESTREALM::player-1';

const CURRENT_PLAYER: PlayerProfile = {
  id: 'player-1',
  name: 'Alex',
  avatarId: 'knight',
  color: '#4de8e8',
};

const OTHER_PLAYERS: PlayerProfile[] = [
  {
    id: 'player-2',
    name: 'Sam',
    avatarId: 'wizard',
    color: '#d580ff',
  },
];

const DIAMOND_SWORD = WEAPON_TEMPLATES.find((t) => t.id === 'diamond-sword')!;

function makeActiveItem(overrides: Partial<CraftItem> = {}): CraftItem {
  const px = createBlankPixels();
  px[0] = '#ff0000';
  px[1] = '#00ff00';
  return {
    id: 'item-draft-1',
    realmCode: 'TESTREALM',
    name: 'Frost Blade',
    description: 'Freezes creepers in place',
    category: 'weapon',
    rarity: 'epic',
    enchanted: true,
    pixels: px,
    creatorId: CURRENT_PLAYER.id,
    recipientId: 'all',
    createdAt: 1000,
    updatedAt: 1500,
    grade: null,
    published: false,
    ...overrides,
  };
}

function paintPixelAt(x = 0, y = 0) {
  const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
  vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 160,
    height: 160,
    right: 160,
    bottom: 160,
    toJSON: () => ({}),
  });
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  const down = new EventCtor('pointerdown', {
    bubbles: true,
    cancelable: true,
    clientX: x * 10 + 5,
    clientY: y * 10 + 5,
  });
  const up = new EventCtor('pointerup', {
    bubbles: true,
    cancelable: true,
    clientX: x * 10 + 5,
    clientY: y * 10 + 5,
  });
  fireEvent(grid, down);
  fireEvent(grid, up);
}

function makeStudioProps(overrides: Partial<React.ComponentProps<typeof ItemStudio>> = {}) {
  const onAutoSaveItem = vi.fn(
    (
      itemId: string | null,
      _draft: CraftItemInput,
      _meta: { creatorId: string; expectedWorkspaceKey: string }
    ) => itemId ?? 'auto-created-1'
  );
  const onPublishItem = vi.fn((_itemId: string | null, _draft: CraftItemInput) => ({ ok: true }));
  const onDeleteItem = vi.fn();
  const onStartNewItem = vi.fn();
  const onOpenUnpublishedList = vi.fn();
  return {
    workspaceKey: WORKSPACE_KEY,
    currentPlayer: CURRENT_PLAYER,
    otherPlayers: OTHER_PLAYERS,
    activeItem: null as CraftItem | null,
    unpublishedCount: 0,
    onAutoSaveItem,
    onPublishItem,
    onDeleteItem,
    onStartNewItem,
    onOpenUnpublishedList,
    ...overrides,
  };
}

describe('ItemStudio', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders empty studio with single Publish It CTA, zero Save Draft buttons, and no phantom drafts on category/rarity clicks', async () => {
    const user = userEvent.setup();
    const props = makeStudioProps({ unpublishedCount: 2 });

    render(<ItemStudio {...props} />);

    expect(screen.getByText(/PIXEL CRAFTING BENCH/i)).toBeInTheDocument();
    expect(screen.getByText('16×16 Sprite • Auto-save ON')).toBeInTheDocument();
    expect(screen.getByText('Untitled Item')).toBeInTheDocument();
    expect(screen.getByText('Draw on canvas!')).toBeInTheDocument();

    // Only one primary Publish It button; no manual Save Draft / Save Changes / Delete Item on blank canvas
    expect(screen.getByRole('button', { name: /Publish It/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save Changes/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete Item/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New Item/i })).not.toBeInTheDocument();

    // Unpublished shortcut button is shown when unpublishedCount > 0 on blank canvas
    await user.click(screen.getByRole('button', { name: /Unpublished \(2\)/i }));
    expect(props.onOpenUnpublishedList).toHaveBeenCalledTimes(1);

    // Selecting category/rarity on a blank canvas updates preview without auto-creating a draft
    await user.click(screen.getByRole('button', { name: /Tool/i }));
    expect(screen.getByRole('button', { name: /Tool/i })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Legendary' }));
    expect(screen.getByRole('button', { name: 'Legendary' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await new Promise((r) => setTimeout(r, 320));
    expect(props.onAutoSaveItem).not.toHaveBeenCalled();

    // Typing a name updates Live Minecraft Preview and triggers auto-save carrying chosen category/rarity
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.type(nameInput, 'Starfire Pickaxe');
    expect(screen.getByText('Starfire Pickaxe')).toBeInTheDocument();

    // Toggle Enchanted Glint ON -> plays 'xp', then OFF -> plays 'click'
    const enchantSwitch = screen.getByRole('switch');
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(enchantSwitch);
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('✦ Enchanted')).toBeInTheDocument();
    expect(playSound).toHaveBeenCalledWith('xp');

    await user.click(enchantSwitch);
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('✦ Enchanted')).not.toBeInTheDocument();

    // Description and character counter (max length 440)
    const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
    expect(descInput).toHaveAttribute('maxLength', '440');
    await user.type(descInput, 'Mines obsidian instantly!');
    expect(screen.getByText('25/440')).toBeInTheDocument();

    const longDesc = 'D'.repeat(350);
    fireEvent.change(descInput, { target: { value: longDesc } });
    expect(descInput).toHaveValue(longDesc);
    expect(screen.getByText('350/440')).toBeInTheDocument();

    // Random Idea generator replaces name
    await user.click(screen.getByRole('button', { name: /Idea/i }));
    expect(nameInput).not.toHaveValue('Starfire Pickaxe');
    expect((nameInput as HTMLInputElement).value.length).toBeGreaterThan(0);
  });

  it('validates missing pixels and missing name before opening Publish It confirmation modal', async () => {
    const user = userEvent.setup();
    const props = makeStudioProps();

    render(<ItemStudio {...props} />);

    // Submitting blank canvas blocks and shows validation error
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Draw pixel art and give your item a name before publishing/i
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(props.onPublishItem).not.toHaveBeenCalled();

    // Paint a pixel -> submitting without a name shows name error
    paintPixelAt(2, 2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Give your item a cool name/i);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Whitespace-only name is also rejected
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.type(nameInput, '   ');
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Give your item a cool name/i);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('creates an item from a template, auto-updates template names, and preserves user-typed custom names', async () => {
    const user = userEvent.setup();
    const props = makeStudioProps();

    render(<ItemStudio {...props} />);

    const nameInput = screen.getByLabelText(/ITEM NAME/i);

    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(nameInput).toHaveValue('Diamond Sword');

    await user.click(screen.getByRole('button', { name: /Tint Sakura Pink/i }));
    expect(nameInput).toHaveValue('Sakura Pink Sword');

    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));
    expect(nameInput).toHaveValue('Sakura Pink Spear');

    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(nameInput).toHaveValue('');

    // Typing a custom name preserves it across template/blank selections
    await user.type(nameInput, 'My Legend Blade');
    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(nameInput).toHaveValue('My Legend Blade');

    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(nameInput).toHaveValue('My Legend Blade');
  });

  it('auto-creates a draft on first meaningful edit, preserves Stroke #1 Undo history, and flushes on visibilitychange/pagehide/unmount', () => {
    vi.useFakeTimers();
    const props = makeStudioProps();
    const { rerender, unmount } = render(<ItemStudio {...props} />);

    // First stroke triggers Saving... then calls onAutoSaveItem(null, ...) after 250ms and persists Stroke #1 undo history
    paintPixelAt(3, 3);
    expect(screen.getByText('⏳ Saving...')).toBeInTheDocument();
    expect(props.onAutoSaveItem).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(260);
    });

    expect(props.onAutoSaveItem).toHaveBeenCalledTimes(1);
    expect(props.onAutoSaveItem).toHaveBeenCalledWith(
      null,
      expect.objectContaining({
        category: 'weapon',
        rarity: 'rare',
      }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );
    // Parent reflects the newly auto-created unpublished item prop
    const createdItem = makeActiveItem({ id: 'auto-created-1', name: '', description: '' });
    rerender(<ItemStudio {...props} activeItem={createdItem} unpublishedCount={1} />);
    expect(screen.getByText('✓ Auto-saved')).toBeInTheDocument();
    expect(loadStudioItemHistory(WORKSPACE_KEY, 'auto-created-1').undoStack.length).toBeGreaterThanOrEqual(
      1
    );

    // Subsequent edit updates the created item ID in place (preserving trailing spaces)
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    fireEvent.change(nameInput, { target: { value: 'Storm Wand ' } });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));
    expect(props.onAutoSaveItem).toHaveBeenLastCalledWith(
      'auto-created-1',
      expect.objectContaining({ name: 'Storm Wand ' }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );

    // Pending change flushes on pagehide
    fireEvent.change(nameInput, { target: { value: 'Gale Wand' } });
    fireEvent(window, new Event('pagehide'));
    expect(props.onAutoSaveItem).toHaveBeenLastCalledWith(
      'auto-created-1',
      expect.objectContaining({ name: 'Gale Wand' }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );

    // Pending change flushes on unmount
    fireEvent.change(nameInput, { target: { value: 'Unmount Saved' } });
    unmount();
    expect(props.onAutoSaveItem).toHaveBeenLastCalledWith(
      'auto-created-1',
      expect.objectContaining({ name: 'Unmount Saved' }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );

    // Tool prefs persisted locally
    expect(loadStudioEditorPrefs(WORKSPACE_KEY).tool).toBe('pencil');
  });

  it('handles Publish It confirmation modal (Keep Editing, Escape, Close, Backdrop, and Yes Publish It!) and cancels pending debounce without duplicating', async () => {
    const user = userEvent.setup();
    const props = makeStudioProps();

    render(<ItemStudio {...props} />);

    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
    await user.type(descInput, 'Slices through obsidian');

    // Open publish modal -> focuses Keep Editing button
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('📢 PUBLISH TO REALM?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Editing will be locked/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep Editing' })).toHaveFocus();

    // Dismiss via Keep Editing
    await user.click(within(dialog).getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(props.onPublishItem).not.toHaveBeenCalled();

    // Dismiss via Escape key
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Dismiss via Close (✕) button
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    await user.click(screen.getByRole('button', { name: 'Close publish confirmation' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Dismiss via backdrop click
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    fireEvent.click(screen.getByRole('presentation'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Confirm publish!
    await user.click(screen.getByRole('button', { name: /Publish It/i }));
    await user.click(screen.getByRole('button', { name: /Yes, Publish It!/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(props.onPublishItem).toHaveBeenCalledTimes(1);
    expect(props.onPublishItem).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        name: 'Diamond Sword',
        description: 'Slices through obsidian',
        category: 'weapon',
        rarity: 'rare',
        enchanted: false,
        pixels: DIAMOND_SWORD.pixels,
      })
    );
    expect(playSound).toHaveBeenCalledWith('craft');
    expect(screen.getByText('📢 ITEM PUBLISHED TO REALM!')).toBeInTheDocument();

    // Studio resets to blank canvas after publish
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('');
    expect(screen.getByText('Draw on canvas!')).toBeInTheDocument();

    // Toast can be dismissed
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('📢 ITEM PUBLISHED TO REALM!')).not.toBeInTheDocument();
  });

  it('supports active unpublished item Delete confirmation modal (Keep Item, Escape, Yes Delete) and + New Item flushing without resurrecting deleted items', async () => {
    const user = userEvent.setup();
    const activeItem = makeActiveItem();
    saveStudioItemHistory(WORKSPACE_KEY, activeItem.id, {
      undoStack: [createBlankPixels()],
      redoStack: [],
      updatedAt: 1000,
    });
    const onAutoSaveItem = vi.fn(
      (
        itemId: string | null,
        _draft: CraftItemInput,
        _meta: { creatorId: string; expectedWorkspaceKey: string }
      ) => itemId ?? 'auto-created-1'
    );
    const props = makeStudioProps({ activeItem, unpublishedCount: 1, onAutoSaveItem });

    const { rerender } = render(<ItemStudio {...props} />);

    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('Frost Blade');
    expect(screen.getByText('✓ Auto-saved')).toBeInTheDocument();
    expect(screen.getByText('🔒 Unpublished')).toBeInTheDocument();

    // Delete modal opens with safe focus on Keep Item; Escape cancels
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.click(screen.getByRole('button', { name: /Delete Item/i }));
    const deleteDialog = screen.getByRole('dialog');
    expect(deleteDialog).toHaveAttribute('aria-modal', 'true');
    expect(within(deleteDialog).getByText(/DELETE UNPUBLISHED ITEM\?/i)).toBeInTheDocument();
    expect(within(deleteDialog).getByRole('button', { name: 'Keep Item' })).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(props.onDeleteItem).not.toHaveBeenCalled();

    // Synchronous edit + immediate Delete (<250ms) -> pending autosave must be cancelled and NOT fire after delete
    const callCountBeforeDelete = onAutoSaveItem.mock.calls.length;
    fireEvent.change(nameInput, { target: { value: 'Frost Blade!' } });
    fireEvent.click(screen.getByRole('button', { name: /Delete Item/i }));
    fireEvent.click(screen.getByRole('button', { name: /Yes, Delete/i }));

    expect(props.onDeleteItem).toHaveBeenCalledWith(activeItem.id);
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('');
    expect(loadStudioItemHistory(WORKSPACE_KEY, activeItem.id).undoStack).toHaveLength(0);

    await new Promise((r) => setTimeout(r, 320));
    expect(onAutoSaveItem).toHaveBeenCalledTimes(callCountBeforeDelete);

    // Load a second unpublished item and verify + New Item flushes pending edits before clearing
    const secondItem = makeActiveItem({ id: 'item-draft-2', name: 'Flame Hammer' });
    rerender(<ItemStudio {...props} activeItem={secondItem} unpublishedCount={1} />);
    const secondNameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.clear(secondNameInput);
    await user.type(secondNameInput, 'Flame Hammer MK2');
    await user.click(screen.getByRole('button', { name: /New Item/i }));
    expect(props.onAutoSaveItem).toHaveBeenLastCalledWith(
      secondItem.id,
      expect.objectContaining({ name: 'Flame Hammer MK2' }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );
    expect(props.onStartNewItem).toHaveBeenCalledTimes(1);
  });

  it('switches smoothly between unpublished items (item A -> item B -> blank) and auto-dismisses publish toast', () => {
    vi.useFakeTimers();

    const itemA = makeActiveItem({ id: 'item-a', name: 'Item Alpha', rarity: 'common' });
    const itemB = makeActiveItem({
      id: 'item-b',
      name: 'Item Beta',
      category: 'potion',
      rarity: 'legendary',
      enchanted: false,
    });

    const props = makeStudioProps({ activeItem: itemA });
    const { rerender } = render(<ItemStudio {...props} />);

    // Type a pending change on Item Alpha, then switch to Item Beta -> flushes Item Alpha first
    fireEvent.change(screen.getByLabelText(/ITEM NAME/i), {
      target: { value: 'Item Alpha Updated' },
    });

    rerender(<ItemStudio {...props} activeItem={itemB} />);
    expect(props.onAutoSaveItem).toHaveBeenCalledWith(
      'item-a',
      expect.objectContaining({ name: 'Item Alpha Updated' }),
      { creatorId: CURRENT_PLAYER.id, expectedWorkspaceKey: WORKSPACE_KEY }
    );
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('Item Beta');
    expect(screen.getByRole('button', { name: /^🧪\s*Potion$/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');

    // Publish shows celebratory toast which auto-dismisses after 4500ms
    fireEvent.click(screen.getByRole('button', { name: /Publish It/i }));
    fireEvent.click(screen.getByRole('button', { name: /Yes, Publish It!/i }));
    expect(screen.getByText('📢 ITEM PUBLISHED TO REALM!')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(screen.queryByText('📢 ITEM PUBLISHED TO REALM!')).not.toBeInTheDocument();
  });

  it('defaults to Most Recent palette and persists drawn recent colors across active items and remount (without saving unselected-only picks)', async () => {
    const user = userEvent.setup();
    const activeItem = makeActiveItem({ id: 'edit-recent', name: 'Color Staff' });

    const { unmount } = render(<ItemStudio {...makeStudioProps({ activeItem, unpublishedCount: 1 })} />);

    const paletteSelect = screen.getByRole('combobox', {
      name: 'Choose Minecraft color palette',
    });
    expect(paletteSelect).toHaveValue('0');

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 160,
      height: 160,
      right: 160,
      bottom: 160,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const drawCell = (cx: number, cy: number, pointerId: number) => {
      const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
      for (const type of ['pointerdown', 'pointerup'] as const) {
        const evt = new EventCtor(type, {
          bubbles: true,
          cancelable: true,
          clientX: cx * 10 + 5,
          clientY: cy * 10 + 5,
        });
        if (!('pointerId' in evt)) {
          Object.defineProperty(evt, 'pointerId', { value: pointerId });
        }
        fireEvent(grid, evt);
      }
    };

    // Switch to Gold (value '2') while working on an item:
    // Select #4d3108 without drawing (should NOT be saved), then select & draw #d99b14 and #f5bd27
    await user.selectOptions(paletteSelect, '2');
    await user.click(screen.getByRole('button', { name: 'Select color #4d3108' }));
    await user.click(screen.getByRole('button', { name: 'Select color #d99b14' }));
    drawCell(0, 0, 1);
    await user.click(screen.getByRole('button', { name: 'Select color #f5bd27' }));
    drawCell(1, 0, 2);

    // Unmount and remount on a fresh blank canvas -> drawn recent colors persisted
    unmount();

    render(<ItemStudio {...makeStudioProps()} />);

    const remountedSelect = screen.getByRole('combobox', {
      name: 'Choose Minecraft color palette',
    });
    expect(remountedSelect).toHaveValue('2');
    await user.selectOptions(remountedSelect, '0');
    expect(screen.getByRole('button', { name: 'Select color #f5bd27' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select color #d99b14' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select color #4d3108' })).not.toBeInTheDocument();
  });

  it('auto-saves descriptions up to 440 chars intact and slices overflow at 440', () => {
    vi.useFakeTimers();
    try {
      const onAutoSaveItem = vi.fn().mockReturnValue('item-long-desc');
      const props = makeStudioProps({ onAutoSaveItem });
      render(<ItemStudio {...props} />);

      const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
      const validLongDesc = 'A'.repeat(350);
      fireEvent.change(descInput, { target: { value: validLongDesc } });

      act(() => {
        vi.advanceTimersByTime(600);
      });

      expect(onAutoSaveItem).toHaveBeenCalledTimes(1);
      expect(onAutoSaveItem.mock.calls[0][1].description).toBe(validLongDesc);
      expect(onAutoSaveItem.mock.calls[0][1].description).toHaveLength(350);

      fireEvent.change(descInput, { target: { value: 'Z'.repeat(500) } });

      act(() => {
        vi.advanceTimersByTime(600);
      });

      expect(onAutoSaveItem).toHaveBeenCalledTimes(2);
      expect(onAutoSaveItem.mock.calls[1][1].description).toHaveLength(440);
    } finally {
      vi.useRealTimers();
    }
  });
});
