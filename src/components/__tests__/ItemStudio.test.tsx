import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CraftItem, PlayerProfile, StudioDraft } from '../../types';
import { WEAPON_TEMPLATES } from '../../assets/templates';
import {
  createBlankPixels,
  createDefaultStudioDraft,
  loadStudioDraft,
  saveStudioDraft,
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
const DIAMOND_SPEAR = WEAPON_TEMPLATES.find((t) => t.id === 'diamond-spear')!;

function makeEditingItem(overrides: Partial<CraftItem> = {}): CraftItem {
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

  it('renders empty studio defaults and updates Live Minecraft Preview as name, description, category, rarity, and enchant change', async () => {
    const user = userEvent.setup();
    const onDraftStatusChange = vi.fn();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        onDraftStatusChange={onDraftStatusChange}
      />
    );

    expect(screen.getByText(/PIXEL CRAFTING BENCH/i)).toBeInTheDocument();
    expect(screen.getByText('16×16 Sprite • Auto-save ON')).toBeInTheDocument();
    expect(screen.getByText('Unnamed Creation')).toBeInTheDocument();
    expect(screen.getByText('Draw on canvas!')).toBeInTheDocument();
    expect(onDraftStatusChange).toHaveBeenCalledWith(false);

    // Edit item name
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.type(nameInput, 'Starfire Pickaxe');
    expect(screen.getByText('Starfire Pickaxe')).toBeInTheDocument();
    expect(onDraftStatusChange).toHaveBeenLastCalledWith(true);

    // Pick Category: Tool
    const toolBtn = screen.getByRole('button', { name: /Tool/i });
    await user.click(toolBtn);
    expect(toolBtn).toHaveAttribute('aria-pressed', 'true');
    expect(playSound).toHaveBeenCalledWith('click');

    // Pick Rarity: Legendary
    const legendaryBtn = screen.getByRole('button', { name: 'Legendary' });
    await user.click(legendaryBtn);
    expect(legendaryBtn).toHaveAttribute('aria-pressed', 'true');

    // Toggle Enchanted Glint ON -> plays 'xp', then OFF -> plays 'click'
    const enchantSwitch = screen.getByRole('switch');
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(enchantSwitch);
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'true');
    expect(enchantSwitch).toHaveTextContent('✦ ON');
    expect(screen.getByText('✦ Enchanted')).toBeInTheDocument();
    expect(playSound).toHaveBeenCalledWith('xp');

    await user.click(enchantSwitch);
    expect(enchantSwitch).toHaveAttribute('aria-checked', 'false');
    expect(enchantSwitch).toHaveTextContent('OFF');
    expect(screen.queryByText('✦ Enchanted')).not.toBeInTheDocument();

    // Edit description and verify character counter
    const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
    await user.type(descInput, 'Mines obsidian instantly!');
    expect(screen.getByText('25/220')).toBeInTheDocument();
    expect(
      screen.getByText('Mines obsidian instantly!', { selector: 'p' })
    ).toBeInTheDocument();

    // Random name generator (Idea button) generates a new name different from current
    await user.click(screen.getByRole('button', { name: /Idea/i }));
    expect(nameInput).not.toHaveValue('Starfire Pickaxe');
    expect((nameInput as HTMLInputElement).value.length).toBeGreaterThan(0);
  });

  it('validates missing pixels and missing name before Save Draft or Publish Item', async () => {
    const user = userEvent.setup();
    const onSendItem = vi.fn();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={onSendItem}
      />
    );

    // Submitting blank canvas shows pixel error
    await user.click(screen.getByRole('button', { name: /Save Draft/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Draw something on the 16×16 canvas/i);
    expect(onSendItem).not.toHaveBeenCalled();

    // Clicking Publish Item on blank canvas also blocks and does NOT open dialog
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Paint a pixel -> clears pixel error, but submitting without a name shows name error
    paintPixelAt(2, 2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Save Draft/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Give your item a cool name/i);
    expect(onSendItem).not.toHaveBeenCalled();

    // Whitespace-only name is also rejected
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.type(nameInput, '   ');
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Give your item a cool name/i);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('creates an item from a template, auto-updates template names, and preserves user-typed custom names', async () => {
    const user = userEvent.setup();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
      />
    );

    const nameInput = screen.getByLabelText(/ITEM NAME/i);

    // Picking Diamond Sword auto-fills name & sets category to weapon
    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(nameInput).toHaveValue('Diamond Sword');

    // Picking Sakura Pink tint updates auto-generated name to Sakura Pink Sword
    await user.click(screen.getByRole('button', { name: /Tint Sakura Pink/i }));
    expect(nameInput).toHaveValue('Sakura Pink Sword');

    // Picking Diamond Spear replaces auto-generated name with Sakura Pink Spear
    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));
    expect(nameInput).toHaveValue('Sakura Pink Spear');

    // Clicking Blank Canvas clears an auto-generated template name
    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(nameInput).toHaveValue('');

    // Now type a custom user name -> selecting a template or Blank Canvas preserves it!
    await user.type(nameInput, 'My Legend Blade');
    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(nameInput).toHaveValue('My Legend Blade');

    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(nameInput).toHaveValue('My Legend Blade');
  });

  it('saves a new unpublished draft with fallback description, plays craft sound, shows dismissible toast, and resets studio', async () => {
    const user = userEvent.setup();
    const onSendItem = vi.fn();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={onSendItem}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    await user.clear(nameInput);
    await user.type(nameInput, '  Sky Piercer  ');
    await user.click(screen.getByRole('button', { name: 'Epic' }));
    await user.click(screen.getByRole('switch'));

    await user.click(screen.getByRole('button', { name: /Save Draft/i }));

    expect(onSendItem).toHaveBeenCalledTimes(1);
    const [payload, options] = onSendItem.mock.calls[0];
    expect(options).toEqual({ publish: false });
    expect(payload).toEqual({
      name: 'Sky Piercer',
      description: 'A custom epic weapon crafted by Alex!',
      category: 'weapon',
      rarity: 'epic',
      enchanted: true,
      pixels: DIAMOND_SPEAR.pixels,
    });
    expect(playSound).toHaveBeenCalledWith('craft');

    // Toast appears and can be dismissed
    expect(screen.getByText('🔒 SAVED AS UNPUBLISHED DRAFT!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('🔒 SAVED AS UNPUBLISHED DRAFT!')).not.toBeInTheDocument();

    // Studio immediately resets name/description/enchant/pixels for next item
    expect(nameInput).toHaveValue('');
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Draw on canvas!')).toBeInTheDocument();
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('');
  });

  it('handles full Publish Item confirmation modal (Keep Editing, Escape, Close, Backdrop, and Yes Publish Now)', async () => {
    const user = userEvent.setup();
    const onSendItem = vi.fn();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={onSendItem}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
    await user.type(descInput, 'Slices through obsidian');

    // Open publish modal -> focuses Keep Editing button
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('📢 PUBLISH TO REALM?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Editing will be locked/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep Editing' })).toHaveFocus();

    // Dismiss via Keep Editing
    await user.click(within(dialog).getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSendItem).not.toHaveBeenCalled();

    // Open again and dismiss via Escape key
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open again and dismiss via close (✕) button
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    await user.click(screen.getByRole('button', { name: 'Close publish confirmation' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open again and dismiss via backdrop click
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    const backdrop = screen.getByRole('presentation');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open again and confirm publish!
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    await user.click(screen.getByRole('button', { name: /Yes, Publish Now!/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSendItem).toHaveBeenCalledTimes(1);
    expect(onSendItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Diamond Sword',
        description: 'Slices through obsidian',
        category: 'weapon',
        rarity: 'rare',
        enchanted: false,
        pixels: DIAMOND_SWORD.pixels,
      }),
      { publish: true }
    );
    expect(playSound).toHaveBeenCalledWith('craft');
    expect(screen.getByText('📢 ITEM PUBLISHED TO REALM!')).toBeInTheDocument();
  });

  it('auto-saves studio draft after debounce, flushes on visibilitychange/unmount, resumes saved draft, and supports two-step Reset', () => {
    vi.useFakeTimers();

    // Pre-populate a saved draft to verify resuming on mount
    const savedPixels = createBlankPixels();
    savedPixels[10] = '#123456';
    const initialSaved: StudioDraft = {
      ...createDefaultStudioDraft(),
      pixels: savedPixels,
      name: 'Resumed Wand',
      description: 'Casts lightning',
      category: 'magic',
      rarity: 'legendary',
      enchanted: true,
      mirrorMode: true,
      updatedAt: 500,
    };
    saveStudioDraft(WORKSPACE_KEY, initialSaved);

    const { unmount } = render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
      />
    );

    // Resumed state is loaded immediately
    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    expect(nameInput).toHaveValue('Resumed Wand');
    expect(screen.getByLabelText(/WHAT DOES IT DO/i)).toHaveValue('Casts lightning');
    expect(screen.getByRole('button', { name: /Magic/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Legendary' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('✓ Draft auto-saved')).toBeInTheDocument();

    // Typing triggers 'Saving draft...' then persists after 250ms debounce
    fireEvent.change(nameInput, { target: { value: 'Storm Wand' } });
    expect(screen.getByText('⏳ Saving draft...')).toBeInTheDocument();
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Resumed Wand');

    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(screen.getByText('✓ Draft auto-saved')).toBeInTheDocument();
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Storm Wand');

    // Pending change flushes synchronously on visibilitychange hidden
    fireEvent.change(nameInput, { target: { value: 'Thunder Wand' } });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Thunder Wand');

    // Pending change flushes synchronously on pagehide
    fireEvent.change(nameInput, { target: { value: 'Gale Wand' } });
    fireEvent(window, new Event('pagehide'));
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Gale Wand');

    // Two-step Reset button: first click asks confirmation, auto-resets after 3500ms if not confirmed
    const resetBtn = screen.getByRole('button', { name: /Reset/i });
    fireEvent.click(resetBtn);
    expect(screen.getByRole('button', { name: /Tap again to clear/i })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(screen.getByRole('button', { name: /Reset/i })).toBeInTheDocument();

    // Confirming two-step Reset clears the draft and persists blank state
    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    fireEvent.click(screen.getByRole('button', { name: /Tap again to clear/i }));
    expect(nameInput).toHaveValue('');
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('');
    expect(playSound).toHaveBeenCalledWith('erase');

    // Pending change flushes on unmount
    fireEvent.change(nameInput, { target: { value: 'Unmount Saved' } });
    unmount();
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Unmount Saved');
  });

  it('supports editing an existing unpublished item without overwriting the separate new-item draft', async () => {
    const user = userEvent.setup();
    const onUpdateItem = vi.fn();
    const onCancelEdit = vi.fn();

    // Save a separate new-item draft first
    const separateDraft: StudioDraft = {
      ...createDefaultStudioDraft(),
      name: 'Separate New Draft',
      description: 'Should stay untouched',
      updatedAt: 100,
    };
    saveStudioDraft(WORKSPACE_KEY, separateDraft);

    const editingItem = makeEditingItem();

    const { rerender } = render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={editingItem}
        onUpdateItem={onUpdateItem}
        onCancelEdit={onCancelEdit}
      />
    );

    // Edit banner and buttons reflect edit mode
    expect(
      screen.getByRole('region', { name: `Editing unpublished item ${editingItem.name}` })
    ).toBeInTheDocument();
    expect(screen.getByText('✏️ Editing Saved Item')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Changes/i })).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/ITEM NAME/i);
    expect(nameInput).toHaveValue('Frost Blade');

    // Modify name & save unpublished changes -> calls onUpdateItem with { publish: false } and plays 'xp'
    await user.clear(nameInput);
    await user.type(nameInput, 'Frost Blade MK2');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(onUpdateItem).toHaveBeenCalledTimes(1);
    expect(onUpdateItem).toHaveBeenCalledWith(
      editingItem.id,
      expect.objectContaining({
        name: 'Frost Blade MK2',
        description: 'Freezes creepers in place',
        category: 'weapon',
        rarity: 'epic',
        enchanted: true,
      }),
      { publish: false }
    );
    expect(playSound).toHaveBeenCalledWith('xp');
    expect(screen.getByText('💾 UNPUBLISHED CHANGES SAVED!')).toBeInTheDocument();

    // Separate new-item draft in localStorage was NOT overwritten
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Separate New Draft');

    // Two-step Revert restores original editingItem values
    await user.click(screen.getByRole('button', { name: /Revert/i }));
    expect(screen.getByRole('button', { name: /Tap again to revert/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Tap again to revert/i }));
    expect(nameInput).toHaveValue('Frost Blade');
    expect(playSound).toHaveBeenCalledWith('erase');

    // Publish existing item -> calls onUpdateItem with { publish: true } and plays 'craft'
    await user.click(screen.getByRole('button', { name: /Publish Item/i }));
    await user.click(screen.getByRole('button', { name: /Yes, Publish Now!/i }));
    expect(onUpdateItem).toHaveBeenLastCalledWith(
      editingItem.id,
      expect.objectContaining({ name: 'Frost Blade' }),
      { publish: true }
    );
    expect(playSound).toHaveBeenCalledWith('craft');
    expect(screen.getByText('📢 ITEM PUBLISHED TO REALM!')).toBeInTheDocument();

    // Cancel Edit invokes onCancelEdit
    await user.click(screen.getByRole('button', { name: /Cancel Edit/i }));
    expect(onCancelEdit).toHaveBeenCalledTimes(1);

    // Exiting edit mode (editingItem -> null) cleanly restores the separate new-item draft
    rerender(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={null}
        onUpdateItem={onUpdateItem}
        onCancelEdit={onCancelEdit}
      />
    );
    expect(screen.queryByText('✏️ Editing Saved Item')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('Separate New Draft');
    expect(screen.getByLabelText(/WHAT DOES IT DO/i)).toHaveValue('Should stay untouched');
  });

  it('transitions smoothly from new-item draft -> editing item A -> editing item B and auto-dismisses toast', () => {
    vi.useFakeTimers();

    const itemA = makeEditingItem({ id: 'item-a', name: 'Item Alpha', rarity: 'common' });
    const itemB = makeEditingItem({
      id: 'item-b',
      name: 'Item Beta',
      category: 'potion',
      rarity: 'legendary',
      enchanted: false,
    });

    const { rerender } = render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={null}
      />
    );

    // Type a pending unsaved change on the new-item draft
    fireEvent.change(screen.getByLabelText(/ITEM NAME/i), {
      target: { value: 'Pending Draft Before Edit' },
    });

    // Entering edit mode flushes the pending new-item draft before loading Item Alpha
    rerender(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={itemA}
      />
    );
    expect(loadStudioDraft(WORKSPACE_KEY).name).toBe('Pending Draft Before Edit');
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('Item Alpha');

    // Switching directly from Item Alpha -> Item Beta updates all fields
    const onUpdateItem = vi.fn();
    rerender(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={itemB}
        onUpdateItem={onUpdateItem}
      />
    );
    expect(screen.getByLabelText(/ITEM NAME/i)).toHaveValue('Item Beta');
    expect(screen.getByRole('button', { name: /^🧪\s*Potion$/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');

    // Save changes shows toast which auto-dismisses after 4500ms
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(screen.getByText('💾 UNPUBLISHED CHANGES SAVED!')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(screen.queryByText('💾 UNPUBLISHED CHANGES SAVED!')).not.toBeInTheDocument();
  });

  it('defaults to Most Recent palette and persists drawn recent colors across edit mode and remount (without saving unselected-only picks)', async () => {
    const user = userEvent.setup();
    const editingItem = makeEditingItem({ id: 'edit-recent', name: 'Color Staff' });

    const { unmount } = render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
        editingItem={editingItem}
        onUpdateItem={vi.fn()}
      />
    );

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

    // Switch to Gold (value '2') while in edit mode:
    // Select #4d3108 without drawing (should NOT be saved), then select & draw #d99b14 and #f5bd27
    await user.selectOptions(paletteSelect, '2');
    await user.click(screen.getByRole('button', { name: 'Select color #4d3108' }));
    await user.click(screen.getByRole('button', { name: 'Select color #d99b14' }));
    drawCell(0, 0, 1);
    await user.click(screen.getByRole('button', { name: 'Select color #f5bd27' }));
    drawCell(1, 0, 2);

    // Unmount and remount in normal draft mode -> drawn recent colors persisted even from edit mode
    unmount();

    render(
      <ItemStudio
        workspaceKey={WORKSPACE_KEY}
        currentPlayer={CURRENT_PLAYER}
        otherPlayers={OTHER_PLAYERS}
        onSendItem={vi.fn()}
      />
    );

    const remountedSelect = screen.getByRole('combobox', {
      name: 'Choose Minecraft color palette',
    });
    expect(remountedSelect).toHaveValue('0');
    expect(screen.getByRole('button', { name: 'Select color #f5bd27' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select color #d99b14' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select color #4d3108' })).not.toBeInTheDocument();
  });
});
