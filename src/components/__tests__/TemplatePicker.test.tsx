import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ITEM_TEMPLATES, WEAPON_TEMPLATES } from '../../assets/templates';
import { TEMPLATE_TINT_SWATCHES, tintTemplate } from '../../utils/templateTint';
import { playSound } from '../../utils/sounds';
import { TemplatePicker } from '../TemplatePicker';

vi.mock('../../utils/sounds', () => ({
  playSound: vi.fn(),
}));

vi.mock('../../assets/textures', () => ({
  renderPixelsToDataUrl: vi.fn((pixels: string[], scale = 4) => {
    // Deterministic lightweight signature so tests can verify live-tinted preview src updates
    const sig = pixels
      .map((p, idx) => (p ? `${idx}:${p.toLowerCase()}` : ''))
      .filter(Boolean)
      .slice(0, 8)
      .join('|');
    return `data:image/png;mock-s${scale};${sig}`;
  }),
}));

const BLANK_PIXELS = Array<string>(256).fill('');
const NON_BLANK_TEMPLATES = ITEM_TEMPLATES.filter(
  (t) => t.id !== 'blank' && t.pixels.some(Boolean)
);
const DIAMOND_SWORD = WEAPON_TEMPLATES.find((t) => t.id === 'diamond-sword')!;
const DIAMOND_SPEAR = WEAPON_TEMPLATES.find((t) => t.id === 'diamond-spear')!;

function makeCustomCanvasPixels(): string[] {
  const px = Array<string>(256).fill('');
  px[0] = '#112233';
  px[17] = '#abcdef';
  px[255] = '#ff00aa';
  return px;
}

describe('TemplatePicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders header, accurate catalog counts, all category tabs, and Blank Canvas state', () => {
    const onSelectTemplate = vi.fn();
    const onSelectBlank = vi.fn();

    render(
      <TemplatePicker
        displayPixels={BLANK_PIXELS}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={onSelectBlank}
      />
    );

    expect(screen.getByText('🧱 MINECRAFT TEMPLATES')).toBeInTheDocument();
    expect(screen.getByText(`${NON_BLANK_TEMPLATES.length} items`)).toBeInTheDocument();

    const blankBtn = screen.getByRole('button', { name: /Blank Canvas/i });
    expect(blankBtn).toHaveAttribute('aria-pressed', 'true');

    const tablist = screen.getByRole('tablist', { name: 'Filter templates by category' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(7);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveTextContent('All');

    // Expand toggle is shown when > 10 items are displayed
    const expandBtn = screen.getByRole('button', { name: /Show All/i });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('filters templates by category tabs and toggles Show All / Compact tray expansion', async () => {
    const user = userEvent.setup();
    render(
      <TemplatePicker
        displayPixels={BLANK_PIXELS}
        onSelectTemplate={vi.fn()}
        onSelectBlank={vi.fn()}
      />
    );

    // Toggle Show All -> Compact
    const expandBtn = screen.getByRole('button', { name: /Show All/i });
    await user.click(expandBtn);
    expect(screen.getByRole('button', { name: /Compact/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(playSound).toHaveBeenCalledWith('click');

    // Switch to Weapons tab
    const weaponsTab = screen.getByRole('tab', { name: /Weapons/i });
    await user.click(weaponsTab);
    expect(weaponsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText(`${WEAPON_TEMPLATES.length} of ${NON_BLANK_TEMPLATES.length}`)
    ).toBeInTheDocument();

    const grid = screen.getByRole('region', { name: 'Template grid' });
    expect(within(grid).getByRole('button', { name: 'Diamond Sword' })).toBeInTheDocument();
    expect(within(grid).getByRole('button', { name: 'Diamond Spear' })).toBeInTheDocument();
    // Armor item should not appear under Weapons
    expect(within(grid).queryByRole('button', { name: /Chestplate/i })).not.toBeInTheDocument();

    // Expand button hides when filtered category has <= 10 items
    expect(screen.queryByRole('button', { name: /Compact|Show All/i })).not.toBeInTheDocument();

    // Switch through remaining categories to verify filters match cleanly
    for (const label of ['Tools', 'Armor', 'Food & Potions', 'Items & Magic', 'Blocks & Mobs']) {
      const tab = screen.getByRole('tab', { name: new RegExp(label, 'i') });
      await user.click(tab);
      expect(tab).toHaveAttribute('aria-selected', 'true');
    }
  });

  it('live-syncs template selection onto a blank canvas and reflects Live on Canvas state', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = vi.fn();

    const { rerender } = render(
      <TemplatePicker
        displayPixels={BLANK_PIXELS}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    expect(screen.getByText(/Live sync ON/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));

    expect(onSelectTemplate).toHaveBeenCalledTimes(1);
    const [appliedTemplate, options] = onSelectTemplate.mock.calls[0];
    expect(appliedTemplate.id).toBe('diamond-spear');
    expect(appliedTemplate.name).toBe('Diamond Spear');
    expect(appliedTemplate.pixels).toEqual(DIAMOND_SPEAR.pixels);
    expect(options).toEqual({ coalesceUndo: true, tintHex: null, silent: undefined });

    // Parent updates displayPixels -> button becomes "Live on Canvas" and Blank Canvas unpresses
    rerender(
      <TemplatePicker
        displayPixels={appliedTemplate.pixels}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /Blank Canvas/i })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(
      screen.getByRole('button', { name: /Diamond Spear is live on canvas/i })
    ).toHaveTextContent('Live on Canvas');
  });

  it('protects custom manual canvas edits on single-click, and applies via Apply button or double-click', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = vi.fn();

    render(
      <TemplatePicker
        displayPixels={makeCustomCanvasPixels()}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    expect(screen.getByText(/Custom canvas edits protected/i)).toBeInTheDocument();

    // Single-click previews Diamond Spear without overwriting canvas
    const spearTile = screen.getByRole('button', { name: 'Diamond Spear' });
    await user.click(spearTile);
    expect(onSelectTemplate).not.toHaveBeenCalled();
    expect(playSound).toHaveBeenCalledWith('click');

    // Workbench preview now shows Diamond Spear with Apply to Canvas button
    const applyBtn = screen.getByRole('button', { name: /Apply Diamond Spear to canvas/i });
    expect(applyBtn).toHaveTextContent('Apply to Canvas');

    // Clicking Apply to Canvas commits with coalesceUndo: false
    await user.click(applyBtn);
    expect(onSelectTemplate).toHaveBeenCalledTimes(1);
    expect(onSelectTemplate.mock.calls[0][0].id).toBe('diamond-spear');
    expect(onSelectTemplate.mock.calls[0][1]).toEqual({
      coalesceUndo: false,
      tintHex: null,
      silent: undefined,
    });

    // Double-clicking another tile also applies directly with coalesceUndo: false
    onSelectTemplate.mockClear();
    await user.dblClick(screen.getByRole('button', { name: 'Diamond Sword' }));
    expect(onSelectTemplate).toHaveBeenCalledTimes(1);
    expect(onSelectTemplate.mock.calls[0][0].id).toBe('diamond-sword');
    expect(onSelectTemplate.mock.calls[0][1]).toEqual({
      coalesceUndo: false,
      tintHex: null,
      silent: undefined,
    });
  });

  it('supports OKLab tinting workbench: curated swatches, smart vs full tint on Diamond Spear, and Original reset', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = vi.fn();

    const { rerender } = render(
      <TemplatePicker
        displayPixels={BLANK_PIXELS}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    // Initially Original is active and Smart/Full detail mode radios are disabled
    const originalBtn = screen.getByRole('button', { name: /Original/i });
    const keepDetailsRadio = screen.getByRole('radio', { name: /Keep Details/i });
    const tintAllRadio = screen.getByRole('radio', { name: /Tint All/i });

    expect(originalBtn).toHaveAttribute('aria-pressed', 'true');
    expect(keepDetailsRadio).toBeDisabled();
    expect(tintAllRadio).toBeDisabled();
    expect(screen.getByText('Original Colors')).toBeInTheDocument();

    // Select Diamond Spear first
    await user.click(screen.getByRole('button', { name: 'Diamond Spear' }));
    rerender(
      <TemplatePicker
        displayPixels={onSelectTemplate.mock.calls[0][0].pixels}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    const previewImgBefore = screen.getByRole('img', {
      name: /Diamond Spear preview \(Original Colors\)/i,
    });
    const originalSrc = previewImgBefore.getAttribute('src');

    // Click Sakura Pink swatch (#ff69b4)
    const sakuraSwatch = TEMPLATE_TINT_SWATCHES.find((s) => s.id === 'sakura-pink')!;
    const sakuraBtn = screen.getByRole('button', {
      name: new RegExp(`Tint ${sakuraSwatch.name}`, 'i'),
    });
    await user.click(sakuraBtn);

    expect(sakuraBtn).toHaveAttribute('aria-pressed', 'true');
    expect(originalBtn).toHaveAttribute('aria-pressed', 'false');
    expect(keepDetailsRadio).not.toBeDisabled();
    expect(keepDetailsRadio).toHaveAttribute('aria-checked', 'true');
    expect(tintAllRadio).not.toBeDisabled();
    expect(tintAllRadio).toHaveAttribute('aria-checked', 'false');

    // Name updated with leading material stripped: "Diamond Spear" -> "Sakura Pink Spear"
    expect(screen.getByText('Sakura Pink Spear')).toBeInTheDocument();
    expect(screen.getByText('Sakura Pink')).toBeInTheDocument();

    // Preview image src changed (live OKLab tint) and original PIP thumbnail appeared
    const previewImgTinted = screen.getByRole('img', {
      name: /Sakura Pink Spear preview \(Sakura Pink\)/i,
    });
    expect(previewImgTinted.getAttribute('src')).not.toBe(originalSrc);
    expect(screen.getByTitle('Original Diamond Spear')).toBeInTheDocument();

    // Verify smart-tinted Diamond Spear output passed to onSelectTemplate
    const smartCall = onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1];
    const smartPixels: string[] = smartCall[0].pixels;
    expect(smartCall[0].name).toBe('Sakura Pink Spear');
    expect(smartCall[1]).toEqual({
      coalesceUndo: true,
      tintHex: sakuraSwatch.hex,
      silent: undefined,
    });

    const expectedSmart = tintTemplate(DIAMOND_SPEAR, sakuraSwatch.hex, { mode: 'smart' });
    const expectedFull = tintTemplate(DIAMOND_SPEAR, sakuraSwatch.hex, { mode: 'full' });
    expect(smartPixels).toEqual(expectedSmart.pixels);
    // Smart tint preserves wooden shaft & leather grip wrap, so smart !== full
    expect(expectedSmart.pixels).not.toEqual(expectedFull.pixels);

    rerender(
      <TemplatePicker
        displayPixels={smartPixels}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    // Switch to Tint All (full mode)
    await user.click(tintAllRadio);
    expect(tintAllRadio).toHaveAttribute('aria-checked', 'true');
    expect(keepDetailsRadio).toHaveAttribute('aria-checked', 'false');

    const fullCall = onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1];
    expect(fullCall[0].pixels).toEqual(expectedFull.pixels);

    // Clicking already-active Tint All is a no-op
    const callsBeforeNoop = onSelectTemplate.mock.calls.length;
    await user.click(tintAllRadio);
    expect(onSelectTemplate).toHaveBeenCalledTimes(callsBeforeNoop);

    // Pick a light swatch (Pearl White) to exercise light-hex checkmark contrast branch
    const pearlBtn = screen.getByRole('button', { name: /Tint Pearl White/i });
    await user.click(pearlBtn);
    expect(pearlBtn).toHaveAttribute('aria-pressed', 'true');
    expect(pearlBtn).toHaveTextContent('✓');

    // Reset tint back to Original
    rerender(
      <TemplatePicker
        displayPixels={onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1][0].pixels}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );
    await user.click(originalBtn);
    expect(originalBtn).toHaveAttribute('aria-pressed', 'true');
    expect(keepDetailsRadio).toBeDisabled();
    expect(screen.getByText('Original Colors')).toBeInTheDocument();

    const resetCall = onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1];
    expect(resetCall[0].name).toBe('Diamond Spear');
    expect(resetCall[0].pixels).toEqual(DIAMOND_SPEAR.pixels);
    expect(resetCall[1]).toEqual({ coalesceUndo: true, tintHex: null, silent: undefined });
  });

  it('supports Custom color picker drawer, hex input formatting, validation, and blur/Enter recovery', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = vi.fn();

    render(
      <TemplatePicker
        displayPixels={BLANK_PIXELS}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    const customBtn = screen.getByRole('button', { name: /Custom/i });
    expect(customBtn).toHaveAttribute('aria-expanded', 'false');

    // Opening Custom drawer seeds tint from default swatch and live-syncs
    await user.click(customBtn);
    expect(customBtn).toHaveAttribute('aria-expanded', 'true');
    expect(onSelectTemplate).toHaveBeenCalledTimes(1);

    const hexInput = screen.getByRole('textbox', { name: 'Custom tint hex color' });
    expect(hexInput).toHaveValue('#FF69B4');

    // Type a valid 6-digit hex without '#' -> auto-prefixes '#' and live-syncs silently
    await user.clear(hexInput);
    await user.type(hexInput, '22aaee');
    expect(hexInput).toHaveValue('#22AAEE');
    expect(hexInput).toHaveAttribute('aria-invalid', 'false');

    const hexCall = onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1];
    expect(hexCall[1]).toEqual({
      coalesceUndo: true,
      tintHex: '#22aaee',
      silent: true,
    });
    // Perceptual color name + hex shown in tint chip
    expect(screen.getByText(/\(#22AAEE\)/)).toBeInTheDocument();

    // Type invalid partial hex -> marks aria-invalid="true"
    await user.clear(hexInput);
    await user.type(hexInput, '12');
    expect(hexInput).toHaveValue('#12');
    expect(hexInput).toHaveAttribute('aria-invalid', 'true');

    // Pressing Enter reverts invalid input to last valid tint color (#22AAEE)
    fireEvent.keyDown(hexInput, { key: 'Enter' });
    expect(hexInput).toHaveValue('#22AAEE');
    expect(hexInput).toHaveAttribute('aria-invalid', 'false');

    // Type valid 3-digit hex '#0f8' and blur -> expands to '#00FF88'
    await user.clear(hexInput);
    await user.type(hexInput, '#0f8');
    fireEvent.blur(hexInput);
    expect(hexInput).toHaveValue('#00FF88');

    // Keyboard interaction on embedded InlineColorPicker live-updates tint silently
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    const countBeforeHue = onSelectTemplate.mock.calls.length;
    fireEvent.keyDown(hueSlider, { key: 'ArrowRight' });
    expect(onSelectTemplate.mock.calls.length).toBeGreaterThan(countBeforeHue);
    expect(onSelectTemplate.mock.calls[onSelectTemplate.mock.calls.length - 1][1].silent).toBe(
      true
    );

    // Clicking Custom again closes the drawer
    await user.click(customBtn);
    expect(customBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('textbox', { name: 'Custom tint hex color' })).not.toBeInTheDocument();
  });

  it('does not clobber custom canvas edits when picking swatches or changing tint mode', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = vi.fn();

    render(
      <TemplatePicker
        displayPixels={makeCustomCanvasPixels()}
        onSelectTemplate={onSelectTemplate}
        onSelectBlank={vi.fn()}
      />
    );

    // Pick swatch while custom edits are protected -> preview updates, canvas untouched
    await user.click(screen.getByRole('button', { name: /Tint Ruby Red/i }));
    expect(onSelectTemplate).not.toHaveBeenCalled();

    // Switch tint mode -> preview updates, canvas still untouched
    await user.click(screen.getByRole('radio', { name: /Tint All/i }));
    expect(onSelectTemplate).not.toHaveBeenCalled();

    // Reset tint -> canvas still untouched, click sound played
    await user.click(screen.getByRole('button', { name: /Original/i }));
    expect(onSelectTemplate).not.toHaveBeenCalled();
    expect(playSound).toHaveBeenCalledWith('click');
  });

  it('invokes onSelectBlank when Blank Canvas button is clicked and detects matching template on canvas', async () => {
    const user = userEvent.setup();
    const onSelectBlank = vi.fn();

    render(
      <TemplatePicker
        displayPixels={DIAMOND_SWORD.pixels}
        onSelectTemplate={vi.fn()}
        onSelectBlank={onSelectBlank}
      />
    );

    const swordTile = screen.getByRole('button', { name: 'Diamond Sword' });
    expect(swordTile).toHaveAttribute('data-active', 'true');

    await user.click(screen.getByRole('button', { name: /Blank Canvas/i }));
    expect(onSelectBlank).toHaveBeenCalledTimes(1);
  });
});
