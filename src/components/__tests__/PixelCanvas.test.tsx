import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BLANK_TEMPLATE, COLOR_PALETTES, WEAPON_TEMPLATES } from '../../assets/templates';
import { playSound } from '../../utils/sounds';
import { PixelCanvas, PixelCanvasProps } from '../PixelCanvas';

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

const BLANK_PIXELS = Array<string>(256).fill('');
const DEFAULT_COLOR = COLOR_PALETTES[0].colors[0];

function dispatchPointer(
  el: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerleave',
  init: {
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    pointerType?: string;
  } = {}
) {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  const event = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    shiftKey: init.shiftKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
  });
  if (init.pointerId !== undefined && !('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', { value: init.pointerId });
  }
  if (init.pointerType !== undefined) {
    Object.defineProperty(event, 'pointerType', { value: init.pointerType, configurable: true });
  }
  fireEvent(el, event);
}

function mockGridRect(gridEl: HTMLElement, width = 160, height = 160) {
  vi.spyOn(gridEl, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
    toJSON: () => ({}),
  });
}

function cellCoords(x: number, y: number, cellSize = 10) {
  return {
    clientX: x * cellSize + cellSize / 2,
    clientY: y * cellSize + cellSize / 2,
  };
}

function ControlledCanvas({
  initialPixels = BLANK_PIXELS,
  onChangeSpy,
  ...rest
}: {
  initialPixels?: string[];
  onChangeSpy?: (next: string[]) => void;
} & Omit<PixelCanvasProps, 'pixels' | 'onChange'>) {
  const [pixels, setPixels] = useState<string[]>(initialPixels);
  return (
    <PixelCanvas
      pixels={pixels}
      onChange={(next) => {
        setPixels(next);
        onChangeSpy?.(next);
      }}
      {...rest}
    />
  );
}

describe('PixelCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders 16x16 grid (256 cells), normalizes short arrays, shows colored/transparent cells, and tracks hover coords', () => {
    const partial = ['#ff0000', '', '#00ff00'];
    render(<PixelCanvas pixels={partial} onChange={vi.fn()} />);

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    expect(grid.children).toHaveLength(256);

    const cell0 = grid.children[0] as HTMLElement;
    const cell1 = grid.children[1] as HTMLElement;
    const cell2 = grid.children[2] as HTMLElement;
    expect(cell0.style.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(cell1.style.backgroundColor).toBe('transparent');
    expect(cell2.style.backgroundColor).toBe('rgb(0, 255, 0)');

    // Default status strip
    expect(screen.getByText('16×16 Grid')).toBeInTheDocument();
    expect(screen.getByText('pencil')).toBeInTheDocument();

    // Hover updates coordinates and highlights hovered cell; pointerLeave resets
    mockGridRect(grid);
    dispatchPointer(grid, 'pointermove', cellCoords(3, 7));
    expect(screen.getByText('(4, 8)')).toBeInTheDocument();
    expect((grid.children[7 * 16 + 3] as HTMLElement).style.outline).toContain('2px solid');

    fireEvent.pointerLeave(grid);
    expect(screen.getByText('16×16 Grid')).toBeInTheDocument();
  });

  it('paints single pixels and interpolated drag strokes with pencil, and ignores out-of-bounds/zero-rect pointers', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledCanvas onChangeSpy={onChangeSpy} />);

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });

    // Zero-sized rect is ignored safely
    mockGridRect(grid, 0, 0);
    dispatchPointer(grid, 'pointerdown', { clientX: 5, clientY: 5, pointerId: 1 });
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Proper 160x160 rect
    mockGridRect(grid, 160, 160);

    // Out-of-bounds coordinates are ignored
    dispatchPointer(grid, 'pointerdown', { clientX: -5, clientY: 10, pointerId: 1 });
    dispatchPointer(grid, 'pointerdown', { clientX: 165, clientY: 10, pointerId: 1 });
    dispatchPointer(grid, 'pointerdown', { clientX: 10, clientY: -1, pointerId: 1 });
    dispatchPointer(grid, 'pointerdown', { clientX: 10, clientY: 160, pointerId: 1 });
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Drag horizontally from (1, 2) to (4, 2) -> Bresenham fills all 4 cells (1,2), (2,2), (3,2), (4,2)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(1, 2), pointerId: 1 });
    dispatchPointer(grid, 'pointermove', { ...cellCoords(4, 2), pointerId: 1 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(4, 2), pointerId: 1 });

    const lastPixels = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(lastPixels[2 * 16 + 1]).toBe(DEFAULT_COLOR);
    expect(lastPixels[2 * 16 + 2]).toBe(DEFAULT_COLOR);
    expect(lastPixels[2 * 16 + 3]).toBe(DEFAULT_COLOR);
    expect(lastPixels[2 * 16 + 4]).toBe(DEFAULT_COLOR);
    expect(playSound).toHaveBeenCalledWith('paint');

    // Clicking an already-same-color cell does NOT fire onChange or add undo entry
    const callsBefore = onChangeSpy.mock.calls.length;
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(2, 2), pointerId: 2 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(2, 2), pointerId: 2 });
    expect(onChangeSpy).toHaveBeenCalledTimes(callsBefore);
    expect(screen.getByRole('button', { name: /Undo/i })).toHaveAttribute('title', 'Undo (1)');
  });

  it('supports eraser tool and ignores erasing already-transparent pixels', async () => {
    const user = userEvent.setup();
    const initial = BLANK_PIXELS.slice();
    initial[0] = '#ff0000';
    initial[1] = '#00ff00';
    const onChangeSpy = vi.fn();

    render(<ControlledCanvas initialPixels={initial} onChangeSpy={onChangeSpy} />);

    const eraseBtn = screen.getByRole('button', { name: /Erase/i });
    await user.click(eraseBtn);
    expect(eraseBtn).toHaveAttribute('aria-pressed', 'true');

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    expect(grid.style.cursor).toBe('cell');
    mockGridRect(grid);

    // Erasing an already-empty cell (5, 5) does not call onChange
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(5, 5), pointerId: 1 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(5, 5), pointerId: 1 });
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Drag erase across (0,0) -> (1,0)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 2 });
    dispatchPointer(grid, 'pointermove', { ...cellCoords(1, 0), pointerId: 2 });
    dispatchPointer(grid, 'pointercancel', { pointerId: 2 });

    const lastPixels = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(lastPixels[0]).toBe('');
    expect(lastPixels[1]).toBe('');
    expect(playSound).toHaveBeenCalledWith('erase');
    expect(screen.getByRole('button', { name: /Undo/i })).toHaveAttribute('title', 'Undo (1)');
  });

  it('supports flood-fill tool bounded by barriers, no-op on same color, and mirrored flood-fill', async () => {
    const user = userEvent.setup();
    // Create a vertical wall down column x = 4 separating left (0..3) and right (5..15)
    const initial = BLANK_PIXELS.slice();
    for (let y = 0; y < 16; y++) {
      initial[y * 16 + 4] = '#000000';
      initial[y * 16 + 11] = '#000000';
    }
    const onChangeSpy = vi.fn();

    render(<ControlledCanvas initialPixels={initial} onChangeSpy={onChangeSpy} />);

    await user.click(screen.getByRole('button', { name: /Fill/i }));
    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    // Fill left compartment (0, 0)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 1 });
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    const afterLeftFill = onChangeSpy.mock.calls[0][0] as string[];
    expect(afterLeftFill[0]).toBe(DEFAULT_COLOR);
    expect(afterLeftFill[3]).toBe(DEFAULT_COLOR);
    expect(afterLeftFill[4]).toBe('#000000'); // wall intact
    expect(afterLeftFill[5]).toBe(''); // middle untouched
    expect(afterLeftFill[15]).toBe(''); // right untouched

    // Clicking already-filled cell is a no-op
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(1, 1), pointerId: 2 });
    expect(onChangeSpy).toHaveBeenCalledTimes(1);

    // Pick a new color from Diamond palette (index 1), enable Mirror mode, and fill (0, 0) -> fills BOTH left (0..3) and mirrored right (12..15)
    const paletteSelect = screen.getByRole('combobox', { name: 'Choose Minecraft color palette' });
    await user.selectOptions(paletteSelect, '1');
    const newColor = COLOR_PALETTES[0].colors[4];
    await user.click(screen.getByRole('button', { name: `Select color ${newColor}` }));
    await user.click(screen.getByRole('button', { name: /Mirror/i }));
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 3 });

    const afterMirrorFill = onChangeSpy.mock.calls[1][0] as string[];
    expect(afterMirrorFill[0]).toBe(newColor);
    expect(afterMirrorFill[15]).toBe(newColor); // mirrored right compartment filled!
    expect(afterMirrorFill[7]).toBe(''); // middle compartment still untouched
  });

  it('supports eyedropper picking colored pixels (switches to pencil) and transparent pixels (switches to eraser)', async () => {
    const user = userEvent.setup();
    const initial = BLANK_PIXELS.slice();
    initial[2 * 16 + 3] = '#ff55aa';

    render(<ControlledCanvas initialPixels={initial} />);

    const pickBtn = screen.getByTitle('Pick color (Hold Shift)');
    await user.click(pickBtn);
    expect(pickBtn).toHaveAttribute('aria-pressed', 'true');

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    expect(grid.style.cursor).toBe('copy');
    mockGridRect(grid);

    // Pick colored pixel at (3, 2) -> sets activeColor and switches back to pencil
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(3, 2), pointerId: 1 });
    expect(screen.getByText('#FF55AA')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Draw/i })).toHaveAttribute('aria-pressed', 'true');

    // Pick transparent pixel at (0, 0) -> switches to eraser
    await user.click(pickBtn);
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 2 });
    expect(screen.getByRole('button', { name: /Erase/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('supports horizontal Mirror Mode for painting, erasing, hover highlight, and symmetry guide', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    render(<ControlledCanvas onChangeSpy={onChangeSpy} />);

    const mirrorBtn = screen.getByRole('button', { name: /Mirror/i });
    expect(mirrorBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(mirrorBtn);
    expect(mirrorBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/· 🪞 Mirror/)).toBeInTheDocument();

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    // 256 pixel cells + 1 vertical symmetry axis guide
    expect(grid.children).toHaveLength(257);
    mockGridRect(grid);

    // Hover highlights both (2, 5) and mirrored (13, 5)
    dispatchPointer(grid, 'pointermove', cellCoords(2, 5));
    expect((grid.children[5 * 16 + 2] as HTMLElement).style.outline).toContain('2px solid');
    expect((grid.children[5 * 16 + 13] as HTMLElement).style.outline).toContain('2px solid');

    // Paint at (2, 5) -> paints both (2, 5) and (13, 5)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(2, 5), pointerId: 1 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(2, 5), pointerId: 1 });
    const afterPaint = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(afterPaint[5 * 16 + 2]).toBe(DEFAULT_COLOR);
    expect(afterPaint[5 * 16 + 13]).toBe(DEFAULT_COLOR);

    // Erase at (2, 5) -> erases both (2, 5) and (13, 5)
    await user.click(screen.getByRole('button', { name: /Erase/i }));
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(2, 5), pointerId: 2 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(2, 5), pointerId: 2 });
    const afterErase = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(afterErase[5 * 16 + 2]).toBe('');
    expect(afterErase[5 * 16 + 13]).toBe('');
  });

  it('toggles 16x16 gridlines on and off', async () => {
    const user = userEvent.setup();
    render(<ControlledCanvas />);

    const gridBtn = screen.getByRole('button', { name: /# Grid/i });
    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    const firstCell = grid.children[0] as HTMLElement;

    expect(gridBtn).toHaveAttribute('aria-pressed', 'true');
    expect(firstCell.style.borderRight).toContain('1px solid');

    await user.click(gridBtn);
    expect(gridBtn).toHaveAttribute('aria-pressed', 'false');
    expect(firstCell.style.borderRight).toMatch(/^(none|)$/);
    expect(firstCell.style.borderBottom).toMatch(/^(none|)$/);
  });

  it('handles Undo, Redo, history cap (30), Clear Canvas, and historyResetToken', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    const { rerender } = render(
      <ControlledCanvas onChangeSpy={onChangeSpy} historyResetToken={0} />
    );

    const undoBtn = screen.getByRole('button', { name: /Undo/i });
    const redoBtn = screen.getByRole('button', { name: /Redo/i });
    const clearBtn = screen.getByRole('button', { name: /Clear Canvas/i });
    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    // Clear on blank canvas is a no-op
    await user.click(clearBtn);
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Stroke 1 at (0, 0)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 1 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(0, 0), pointerId: 1 });

    // Stroke 2 at (1, 0)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(1, 0), pointerId: 2 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(1, 0), pointerId: 2 });

    expect(undoBtn).toBeEnabled();
    expect(undoBtn).toHaveAttribute('title', 'Undo (2)');

    // Undo stroke 2
    await user.click(undoBtn);
    expect(undoBtn).toHaveAttribute('title', 'Undo (1)');
    expect(redoBtn).toBeEnabled();
    expect(redoBtn).toHaveAttribute('title', 'Redo (1)');
    let latest = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(latest[0]).toBe(DEFAULT_COLOR);
    expect(latest[1]).toBe('');

    // Redo stroke 2
    await user.click(redoBtn);
    latest = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(latest[1]).toBe(DEFAULT_COLOR);
    expect(redoBtn).toBeDisabled();

    // Clear Canvas clears pixels and records undo entry
    await user.click(clearBtn);
    latest = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(latest.every((p) => p === '')).toBe(true);
    expect(playSound).toHaveBeenCalledWith('erase');

    // Undo restores pre-clear pixels
    await user.click(undoBtn);
    latest = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(latest[0]).toBe(DEFAULT_COLOR);
    expect(latest[1]).toBe(DEFAULT_COLOR);

    // Perform 32 distinct single-pixel strokes -> undo stack capped at 30
    for (let i = 2; i < 34; i++) {
      const x = i % 16;
      const y = Math.floor(i / 16);
      dispatchPointer(grid, 'pointerdown', { ...cellCoords(x, y), pointerId: 10 + i });
      dispatchPointer(grid, 'pointerup', { ...cellCoords(x, y), pointerId: 10 + i });
    }
    expect(undoBtn).toHaveAttribute('title', 'Undo (30)');

    // Incrementing historyResetToken clears both undo & redo stacks
    await user.click(undoBtn);
    expect(redoBtn).toBeEnabled();
    rerender(<ControlledCanvas onChangeSpy={onChangeSpy} historyResetToken={1} />);
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();
  });

  it('switches color palettes, selects swatches, and integrates InlineColorPicker (auto-switching back to pencil)', async () => {
    const user = userEvent.setup();
    render(<ControlledCanvas />);

    // Switch to Eraser first
    await user.click(screen.getByRole('button', { name: /Erase/i }));
    expect(screen.getByRole('button', { name: /Erase/i })).toHaveAttribute('aria-pressed', 'true');

    // Switch palette dropdown to Gold (index 2, after Most Recent=0 and Diamond=1)
    const paletteSelect = screen.getByRole('combobox', { name: 'Choose Minecraft color palette' });
    await user.selectOptions(paletteSelect, '2');
    const goldColor = COLOR_PALETTES[1].colors[3];

    // Click a Gold swatch -> updates activeColor and switches back to Draw (pencil)
    await user.click(screen.getByRole('button', { name: `Select color ${goldColor}` }));
    expect(screen.getByText(goldColor.toUpperCase())).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Draw/i })).toHaveAttribute('aria-pressed', 'true');

    // Switch to Eyedropper, then nudge InlineColorPicker hue -> switches back to Draw
    await user.click(screen.getByTitle('Pick color (Hold Shift)'));
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    fireEvent.keyDown(hueSlider, { key: 'ArrowRight' });
    expect(screen.getByRole('button', { name: /Draw/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('integrates TemplatePicker with undo coalescing, active tint color sync, and Blank Canvas clearing', async () => {
    const user = userEvent.setup();
    const onTemplateSelect = vi.fn();
    const onChangeSpy = vi.fn();

    render(<ControlledCanvas onChangeSpy={onChangeSpy} onTemplateSelect={onTemplateSelect} />);

    const undoBtn = screen.getByRole('button', { name: /Undo/i });

    // Select Diamond Sword -> 1 undo step
    await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(undoBtn).toHaveAttribute('title', 'Undo (1)');
    expect(onTemplateSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'diamond-sword', name: 'Diamond Sword' })
    );

    // Select Diamond Spear right after -> coalesces into the same 1 undo step
    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));
    expect(undoBtn).toHaveAttribute('title', 'Undo (1)');

    // Apply Sakura Pink tint -> updates activeColor to tint hex (#ff69b4) and stays 1 undo step
    await user.click(screen.getByRole('button', { name: /Tint Sakura Pink/i }));
    expect(screen.getByText('#FF69B4')).toBeInTheDocument();
    expect(undoBtn).toHaveAttribute('title', 'Undo (1)');

    // Clicking Blank Canvas clears canvas with a new undo step and notifies onTemplateSelect(BLANK_TEMPLATE)
    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(onTemplateSelect).toHaveBeenLastCalledWith(BLANK_TEMPLATE);
    const afterBlank = onChangeSpy.mock.calls[onChangeSpy.mock.calls.length - 1][0] as string[];
    expect(afterBlank.every((p) => p === '')).toBe(true);
    expect(undoBtn).toHaveAttribute('title', 'Undo (2)');
  });

  it('honors initialEditorState (clamping palette idx & validating tool) and emits onEditorStateChange', () => {
    const onEditorStateChange = vi.fn();
    const sword = WEAPON_TEMPLATES[0];

    render(
      <PixelCanvas
        pixels={sword.pixels}
        onChange={vi.fn()}
        initialEditorState={{
          tool: 'fill',
          selectedPaletteIdx: 999,
          activeColor: '#abcdef',
          recentColors: ['#112233', '#445566'],
          mirrorMode: true,
          showGrid: false,
          undoStack: [BLANK_PIXELS],
          redoStack: [BLANK_PIXELS],
        }}
        onEditorStateChange={onEditorStateChange}
      />
    );

    expect(screen.getByRole('button', { name: /Fill/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Mirror/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /# Grid/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('#ABCDEF')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Undo/i })).toHaveAttribute('title', 'Undo (1)');
    expect(screen.getByRole('button', { name: /Redo/i })).toHaveAttribute('title', 'Redo (1)');

    expect(onEditorStateChange).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'fill',
        selectedPaletteIdx: COLOR_PALETTES.length,
        activeColor: '#abcdef',
        recentColors: ['#112233', '#445566'],
        mirrorMode: true,
        showGrid: false,
      })
    );
  });

  it('temporarily switches to Pick (eyedropper) while holding Shift and restores previous tool on release', async () => {
    const user = userEvent.setup();
    const initial = BLANK_PIXELS.slice();
    initial[1 * 16 + 2] = '#11aa22';
    initial[1 * 16 + 3] = '#3344ff';
    const onChangeSpy = vi.fn();

    render(<ControlledCanvas initialPixels={initial} onChangeSpy={onChangeSpy} />);

    // Start with Fill + Mirror active so we verify both previous-tool restore and mirror-hover suppression
    const fillBtn = screen.getByRole('button', { name: /Fill/i });
    const pickBtn = screen.getByTitle('Pick color (Hold Shift)');
    await user.click(fillBtn);
    await user.click(screen.getByRole('button', { name: /Mirror/i }));
    expect(fillBtn).toHaveAttribute('aria-pressed', 'true');

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    // Hold Shift -> switches to temporary Pick mode
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    expect(pickBtn).toHaveAttribute('aria-pressed', 'true');
    expect(grid.style.cursor).toBe('copy');

    // Mirror hover highlight is suppressed while Shift-picking
    dispatchPointer(grid, 'pointermove', { ...cellCoords(2, 1), shiftKey: true });
    expect((grid.children[1 * 16 + 2] as HTMLElement).style.outline).toContain('2px solid');
    expect((grid.children[1 * 16 + 13] as HTMLElement).style.outline).toMatch(/^(none|)$/);

    // Shift+pointerdown and drag samples multiple pixels without modifying canvas pixels
    vi.mocked(playSound).mockClear();
    dispatchPointer(grid, 'pointerdown', {
      ...cellCoords(2, 1),
      pointerId: 1,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(screen.getByText('#11AA22')).toBeInTheDocument();
    expect(playSound).toHaveBeenCalledTimes(1);

    // Dragging onto same color does not re-trigger sound; dragging onto new color samples it
    dispatchPointer(grid, 'pointermove', {
      ...cellCoords(2, 1),
      pointerId: 1,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(playSound).toHaveBeenCalledTimes(1);

    dispatchPointer(grid, 'pointermove', {
      ...cellCoords(3, 1),
      pointerId: 1,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(screen.getByText('#3344FF')).toBeInTheDocument();
    expect(playSound).toHaveBeenCalledTimes(2);

    // Dragging across transparent pixel keeps last sampled color
    dispatchPointer(grid, 'pointermove', {
      ...cellCoords(4, 1),
      pointerId: 1,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(screen.getByText('#3344FF')).toBeInTheDocument();
    dispatchPointer(grid, 'pointerup', {
      ...cellCoords(4, 1),
      pointerId: 1,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Release Shift -> returns to Fill tool
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();
    expect(fillBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches underlying eraser to pencil when Shift-picking a color and finishes active strokes on Shift keydown', async () => {
    const user = userEvent.setup();
    const initial = BLANK_PIXELS.slice();
    initial[0] = '#ff8800';
    const onChangeSpy = vi.fn();

    render(<ControlledCanvas initialPixels={initial} onChangeSpy={onChangeSpy} />);

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    // Begin a pencil stroke at (5, 5), then press Shift mid-stroke -> finishes stroke and records undo
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(5, 5), pointerId: 1 });
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Undo/i })).toHaveAttribute('title', 'Undo (1)');
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });

    // Switch to Eraser, then Shift+click a colored pixel -> underlying tool becomes Draw (pencil)
    await user.click(screen.getByRole('button', { name: /Erase/i }));
    expect(screen.getByRole('button', { name: /Erase/i })).toHaveAttribute('aria-pressed', 'true');

    dispatchPointer(grid, 'pointerdown', {
      ...cellCoords(0, 0),
      pointerId: 2,
      shiftKey: true,
      pointerType: 'mouse',
    });
    dispatchPointer(grid, 'pointerup', {
      ...cellCoords(0, 0),
      pointerId: 2,
      shiftKey: true,
      pointerType: 'mouse',
    });
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });

    expect(screen.getByText('#FF8800')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Draw/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('ignores Shift-pick inside text/slider/modal contexts and self-heals on blur, visibilitychange, modifier chords, and unshifted mouse events', () => {
    const initial = BLANK_PIXELS.slice();
    initial[0] = '#aa00ff';
    const onChangeSpy = vi.fn();

    render(
      <div>
        <input aria-label="External text field" />
        <ControlledCanvas initialPixels={initial} onChangeSpy={onChangeSpy} />
      </div>
    );

    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    // 1. Ignored when typing inside an input
    const textInput = screen.getByLabelText('External text field');
    fireEvent.keyDown(textInput, { key: 'Shift', shiftKey: true });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();

    // 2. Ignored when focused on a slider
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    fireEvent.keyDown(hueSlider, { key: 'Shift', shiftKey: true });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();

    // 3. Ignored when a modal dialog is open
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();
    modal.remove();

    // 4. Clears on window blur
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    fireEvent.blur(window);
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();

    // 5. Clears on document visibilitychange -> hidden
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });

    // 6. Clears on Ctrl/Meta/Alt modifier chord
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();

    // 7. Clears on focus moving into a text input
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    fireEvent.focusIn(textInput);
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();

    // 8. Self-heals when a mouse pointerdown arrives without shiftKey while stuck active
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    dispatchPointer(grid, 'pointerdown', {
      ...cellCoords(1, 1),
      pointerId: 3,
      shiftKey: false,
      pointerType: 'mouse',
    });
    dispatchPointer(grid, 'pointerup', {
      ...cellCoords(1, 1),
      pointerId: 3,
      shiftKey: false,
      pointerType: 'mouse',
    });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalled();

    // 9. Self-heals during Shift-pick drag if mouse pointermove loses shiftKey
    dispatchPointer(grid, 'pointerdown', {
      ...cellCoords(0, 0),
      pointerId: 4,
      shiftKey: true,
      pointerType: 'mouse',
    });
    expect(screen.getByText('Pick (Shift)')).toBeInTheDocument();
    dispatchPointer(grid, 'pointermove', {
      ...cellCoords(2, 2),
      pointerId: 4,
      shiftKey: false,
      pointerType: 'mouse',
    });
    expect(screen.queryByText('Pick (Shift)')).not.toBeInTheDocument();
  });

  it('defaults palette dropdown to Most Recent with 8 empty slots and only saves colors once a square is drawn with them (newest-first, max 8, MRU promotion)', async () => {
    const user = userEvent.setup();
    const { container } = render(<ControlledCanvas />);

    const paletteSelect = screen.getByRole('combobox', {
      name: 'Choose Minecraft color palette',
    }) as HTMLSelectElement;
    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    expect(paletteSelect.value).toBe('0');
    expect(paletteSelect.options[0].textContent).toBe('Most Recent');
    expect(paletteSelect.options[1].textContent).toBe(COLOR_PALETTES[0].name);
    expect(container.querySelectorAll('.cf-swatch-empty')).toHaveLength(8);
    expect(container.querySelectorAll('.cf-swatch-grid button')).toHaveLength(0);

    // Selecting a color in InlineColorPicker alone does NOT save it to Most Recent
    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    vi.spyOn(svSlider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    dispatchPointer(svSlider, 'pointerdown', { clientX: 0, clientY: 0, pointerId: 1 });
    dispatchPointer(svSlider, 'pointerup', { clientX: 0, clientY: 0, pointerId: 1 });
    expect(screen.getByText('#FFFFFF')).toBeInTheDocument();
    expect(container.querySelectorAll('.cf-swatch-grid button')).toHaveLength(0);
    expect(container.querySelectorAll('.cf-swatch-empty')).toHaveLength(8);

    // Drawing one square with #ffffff saves it to Most Recent (1 swatch + 7 empty slots)
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 2 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(0, 0), pointerId: 2 });
    const afterFirstDraw = Array.from(container.querySelectorAll('.cf-swatch-grid button')).map(
      (el) => el.getAttribute('aria-label')
    );
    expect(afterFirstDraw).toEqual(['Select color #ffffff']);
    expect(container.querySelectorAll('.cf-swatch-empty')).toHaveLength(7);

    // Selecting palette swatches WITHOUT drawing does NOT add them to Most Recent
    await user.selectOptions(paletteSelect, '2'); // Gold
    const goldColors = COLOR_PALETTES[1].colors;
    await user.click(screen.getByRole('button', { name: `Select color ${goldColors[0]}` }));
    await user.click(screen.getByRole('button', { name: `Select color ${goldColors[1]}` }));
    await user.selectOptions(paletteSelect, '0');
    expect(
      Array.from(container.querySelectorAll('.cf-swatch-grid button')).map((el) =>
        el.getAttribute('aria-label')
      )
    ).toEqual(['Select color #ffffff']);

    // Now select and draw one square with each of the 8 Gold colors -> evicts earlier #ffffff
    await user.selectOptions(paletteSelect, '2');
    for (let i = 0; i < goldColors.length; i++) {
      const hex = goldColors[i];
      await user.click(screen.getByRole('button', { name: `Select color ${hex}` }));
      dispatchPointer(grid, 'pointerdown', { ...cellCoords(i + 1, 0), pointerId: 10 + i });
      dispatchPointer(grid, 'pointerup', { ...cellCoords(i + 1, 0), pointerId: 10 + i });
    }

    // Switch back to Most Recent ('0') -> displays the 8 Gold colors newest-first (#ffffff evicted)
    await user.selectOptions(paletteSelect, '0');
    expect(container.querySelectorAll('.cf-swatch-empty')).toHaveLength(0);
    const expectedNewestFirst = goldColors.slice().reverse();
    const recentLabels = Array.from(container.querySelectorAll('.cf-swatch-grid button')).map((el) =>
      el.getAttribute('aria-label')
    );
    expect(recentLabels).toEqual(expectedNewestFirst.map((hex) => `Select color ${hex}`));

    // Simply clicking the 5th swatch inside Most Recent selects it WITHOUT reordering
    const promotedColor = expectedNewestFirst[4];
    await user.click(screen.getByRole('button', { name: `Select color ${promotedColor}` }));
    expect(screen.getByText(promotedColor.toUpperCase())).toBeInTheDocument();
    expect(
      Array.from(container.querySelectorAll('.cf-swatch-grid button')).map((el) =>
        el.getAttribute('aria-label')
      )
    ).toEqual(expectedNewestFirst.map((hex) => `Select color ${hex}`));

    // Drawing one square with that color promotes it to slot 1 with no duplicates
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 1), pointerId: 30 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(0, 1), pointerId: 30 });
    const afterPromote = Array.from(container.querySelectorAll('.cf-swatch-grid button')).map((el) =>
      el.getAttribute('aria-label')
    );
    expect(afterPromote).toHaveLength(8);
    expect(afterPromote[0]).toBe(`Select color ${promotedColor}`);
    expect(new Set(afterPromote).size).toBe(8);
  });

  it('does not save colors on Eyedropper, Shift-Pick, Eraser, or no-op draw/fill, and saves when painting or filling a pixel', async () => {
    const user = userEvent.setup();
    const initial = BLANK_PIXELS.slice();
    initial[0] = '#11aa22';
    initial[1] = '#22bb33';
    initial[2] = '#3344ff';

    const { container } = render(<ControlledCanvas initialPixels={initial} />);
    const grid = screen.getByRole('application', { name: '16 by 16 pixel art canvas' });
    mockGridRect(grid);

    const getRecentLabels = () =>
      Array.from(container.querySelectorAll('.cf-swatch-grid button')).map((b) =>
        b.getAttribute('aria-label')
      );

    // 1. Regular eyedropper click on (0, 0) selects #11aa22 without saving to Most Recent
    await user.click(screen.getByTitle('Pick color (Hold Shift)'));
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 1 });
    expect(screen.getByText('#11AA22')).toBeInTheDocument();
    expect(getRecentLabels()).toEqual([]);

    // 2. Clicking the exact same already-#11aa22 cell (0, 0) changes no square -> still not saved
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 0), pointerId: 2 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(0, 0), pointerId: 2 });
    expect(getRecentLabels()).toEqual([]);

    // 3. Drawing a blank square at (0, 1) with #11aa22 saves it
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(0, 1), pointerId: 3 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(0, 1), pointerId: 3 });
    expect(getRecentLabels()).toEqual(['Select color #11aa22']);

    // 4. Shift+Pick on (2, 0) selects #3344ff without saving until drawn/filled
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    dispatchPointer(grid, 'pointerdown', {
      ...cellCoords(2, 0),
      pointerId: 4,
      shiftKey: true,
    });
    dispatchPointer(grid, 'pointerup', {
      ...cellCoords(2, 0),
      pointerId: 4,
      shiftKey: true,
    });
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });
    expect(screen.getByText('#3344FF')).toBeInTheDocument();
    expect(getRecentLabels()).toEqual(['Select color #11aa22']);

    // 5. Fill tool on empty region saves #3344ff once pixels are filled
    await user.click(screen.getByRole('button', { name: /Fill/i }));
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(5, 5), pointerId: 5 });
    expect(getRecentLabels()).toEqual(['Select color #3344ff', 'Select color #11aa22']);

    // 6. Eraser does not add anything to Most Recent
    await user.click(screen.getByRole('button', { name: /Erase/i }));
    dispatchPointer(grid, 'pointerdown', { ...cellCoords(5, 5), pointerId: 6 });
    dispatchPointer(grid, 'pointerup', { ...cellCoords(5, 5), pointerId: 6 });
    expect(getRecentLabels()).toEqual(['Select color #3344ff', 'Select color #11aa22']);
  });
});
