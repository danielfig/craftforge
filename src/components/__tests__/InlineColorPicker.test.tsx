import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { InlineColorPicker } from '../InlineColorPicker';

function dispatchPointer(
  el: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: { clientX?: number; clientY?: number; pointerId?: number } = {}
) {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  const event = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  });
  if (init.pointerId !== undefined && !('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', { value: init.pointerId });
  }
  fireEvent(el, event);
}

function mockRect(el: HTMLElement, rect: Partial<DOMRect>) {
  const full: DOMRect = {
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    width: rect.width ?? 100,
    height: rect.height ?? 100,
    right: (rect.left ?? 0) + (rect.width ?? 100),
    bottom: (rect.top ?? 0) + (rect.height ?? 100),
    toJSON: () => ({}),
  };
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(full);
  return full;
}

describe('InlineColorPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders accessible SV and hue sliders with initial ARIA attributes and custom svHeight', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} svHeight={92} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });

    expect(svSlider).toHaveAttribute('tabindex', '0');
    expect(svSlider).toHaveAttribute('aria-valuemin', '0');
    expect(svSlider).toHaveAttribute('aria-valuemax', '100');
    expect(svSlider).toHaveAttribute('aria-valuenow', '100');
    expect(svSlider).toHaveAttribute(
      'aria-valuetext',
      '#FF0000 (saturation 100%, brightness 100%)'
    );
    expect(svSlider).toHaveStyle({ height: '92px' });

    expect(hueSlider).toHaveAttribute('tabindex', '0');
    expect(hueSlider).toHaveAttribute('aria-valuemin', '0');
    expect(hueSlider).toHaveAttribute('aria-valuemax', '360');
    expect(hueSlider).toHaveAttribute('aria-valuenow', '0');
    expect(hueSlider).toHaveAttribute('aria-valuetext', 'Hue 0 degrees (#FF0000)');

    // Reticle displays active selection indicator positioned at (100%, 0%)
    const reticle = svSlider.firstElementChild as HTMLElement;
    expect(reticle).toHaveStyle({ left: '100%', top: '0%', backgroundColor: 'rgb(255, 0, 0)' });

    // Initial render should not call onChange
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses default svHeight of 112px and handles invalid hex colors gracefully via fallback HSV', () => {
    render(<InlineColorPicker color="not-a-hex" onChange={vi.fn()} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });

    expect(svSlider).toHaveStyle({ height: '112px' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '180');
    expect(svSlider).toHaveAttribute('aria-valuenow', '70');
  });

  it('parses colors across RGB max channels (red, green, blue, negative red wrap, and grayscale)', () => {
    const { rerender } = render(<InlineColorPicker color="#00ff00" onChange={vi.fn()} />);
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });

    // Pure green -> hue 120
    expect(hueSlider).toHaveAttribute('aria-valuenow', '120');

    // Pure blue -> hue 240
    rerender(<InlineColorPicker color="#0000ff" onChange={vi.fn()} />);
    expect(hueSlider).toHaveAttribute('aria-valuenow', '240');

    // Magenta-red (#ff0080) where max === r and g < b -> wraps negative hue to 330
    rerender(<InlineColorPicker color="#ff0080" onChange={vi.fn()} />);
    expect(hueSlider).toHaveAttribute('aria-valuenow', '330');

    // Grayscale (#000000) preserves previous hue (330) and sets saturation & brightness to 0
    rerender(<InlineColorPicker color="#000000" onChange={vi.fn()} />);
    expect(hueSlider).toHaveAttribute('aria-valuenow', '330');
    expect(svSlider).toHaveAttribute('aria-valuenow', '0');

    // White (#ffffff) preserves hue and sets saturation 0, brightness 100
    rerender(<InlineColorPicker color="#ffffff" onChange={vi.fn()} />);
    expect(hueSlider).toHaveAttribute('aria-valuenow', '330');
    expect(svSlider).toHaveAttribute(
      'aria-valuetext',
      '#FFFFFF (saturation 0%, brightness 100%)'
    );
  });

  it('supports clicking and dragging on the 2D SV canvas and clamps out-of-bounds pointers', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    mockRect(svSlider, { left: 10, top: 20, width: 100, height: 100 });

    // Moving without pointerDown is ignored
    dispatchPointer(svSlider, 'pointermove', { clientX: 60, clientY: 70, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();

    // Click top-left (s=0, v=1) -> white #ffffff
    dispatchPointer(svSlider, 'pointerdown', { clientX: 10, clientY: 20, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#ffffff');

    // Drag to bottom-right (s=1, v=0) -> black #000000
    dispatchPointer(svSlider, 'pointermove', { clientX: 110, clientY: 120, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#000000');

    // Drag beyond top-right clamps to (s=1, v=1) -> pure red #ff0000
    dispatchPointer(svSlider, 'pointermove', { clientX: 500, clientY: -50, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    // Release pointer stops dragging
    dispatchPointer(svSlider, 'pointerup', { clientX: 60, clientY: 70, pointerId: 1 });
    const callsAfterUp = onChange.mock.calls.length;
    dispatchPointer(svSlider, 'pointermove', { clientX: 30, clientY: 30, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(callsAfterUp);

    // Pointer cancel also stops dragging
    dispatchPointer(svSlider, 'pointerdown', { clientX: 60, clientY: 20, pointerId: 2 });
    expect(onChange).toHaveBeenCalledTimes(callsAfterUp + 1);
    dispatchPointer(svSlider, 'pointercancel', { pointerId: 2 });
    dispatchPointer(svSlider, 'pointermove', { clientX: 20, clientY: 100, pointerId: 2 });
    expect(onChange).toHaveBeenCalledTimes(callsAfterUp + 1);
  });

  it('supports clicking and dragging across all 6 hue sectors on the rainbow hue bar', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    mockRect(hueSlider, { left: 0, top: 0, width: 360, height: 20 });

    // Move without pointerDown is ignored
    dispatchPointer(hueSlider, 'pointermove', { clientX: 120, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();

    // Pointer down at 30 deg (0..60 sector: orange)
    dispatchPointer(hueSlider, 'pointerdown', { clientX: 30, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#ff8000');

    // 90 deg (60..120 sector: chartreuse)
    dispatchPointer(hueSlider, 'pointermove', { clientX: 90, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#80ff00');

    // 150 deg (120..180 sector: spring green)
    dispatchPointer(hueSlider, 'pointermove', { clientX: 150, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#00ff80');

    // 210 deg (180..240 sector: azure)
    dispatchPointer(hueSlider, 'pointermove', { clientX: 210, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#0080ff');

    // 270 deg (240..300 sector: violet)
    dispatchPointer(hueSlider, 'pointermove', { clientX: 270, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#8000ff');

    // 330 deg (300..360 sector: rose)
    dispatchPointer(hueSlider, 'pointermove', { clientX: 330, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#ff0080');

    // Clamping negative and > width
    dispatchPointer(hueSlider, 'pointermove', { clientX: -100, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    dispatchPointer(hueSlider, 'pointerup', { clientX: 0, pointerId: 1 });
    const countAfterUp = onChange.mock.calls.length;
    dispatchPointer(hueSlider, 'pointermove', { clientX: 180, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(countAfterUp);
  });

  it('ignores pointer interactions safely when bounding rect has zero dimensions', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    mockRect(svSlider, { width: 0, height: 0 });
    mockRect(hueSlider, { width: 0, height: 20 });

    dispatchPointer(svSlider, 'pointerdown', { clientX: 10, clientY: 10, pointerId: 1 });
    dispatchPointer(hueSlider, 'pointerdown', { clientX: 10, clientY: 10, pointerId: 1 });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('handles full keyboard navigation on the SV slider (arrows, shift fine step, page, home/end)', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });

    // ArrowLeft reduces saturation by 5% (100% -> 95%)
    fireEvent.keyDown(svSlider, { key: 'ArrowLeft' });
    expect(svSlider).toHaveAttribute('aria-valuenow', '95');
    expect(onChange).toHaveBeenCalledTimes(1);

    // Shift+ArrowLeft reduces saturation by 1% (95% -> 94%)
    fireEvent.keyDown(svSlider, { key: 'ArrowLeft', shiftKey: true });
    expect(svSlider).toHaveAttribute('aria-valuenow', '94');

    // ArrowRight increases saturation by 5% (94% -> 99%)
    fireEvent.keyDown(svSlider, { key: 'ArrowRight' });
    expect(svSlider).toHaveAttribute('aria-valuenow', '99');

    // Home jumps saturation to 0%
    fireEvent.keyDown(svSlider, { key: 'Home' });
    expect(svSlider).toHaveAttribute('aria-valuenow', '0');
    expect(onChange).toHaveBeenLastCalledWith('#ffffff');

    // End jumps saturation to 100%
    fireEvent.keyDown(svSlider, { key: 'End' });
    expect(svSlider).toHaveAttribute('aria-valuenow', '100');
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    // ArrowDown decreases brightness by 5%
    fireEvent.keyDown(svSlider, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('#f20000');

    // ArrowUp increases brightness back by 5%
    fireEvent.keyDown(svSlider, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    // PageDown decreases brightness by 15%
    fireEvent.keyDown(svSlider, { key: 'PageDown' });
    expect(onChange).toHaveBeenLastCalledWith('#d90000');

    // PageUp increases brightness back by 15%
    fireEvent.keyDown(svSlider, { key: 'PageUp' });
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    // Unhandled key does not emit onChange
    const countBefore = onChange.mock.calls.length;
    fireEvent.keyDown(svSlider, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(countBefore);
  });

  it('handles full keyboard navigation on the hue slider including wrap-around', () => {
    const onChange = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });

    // ArrowRight +10 deg (0 -> 10)
    fireEvent.keyDown(hueSlider, { key: 'ArrowRight' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '10');

    // ArrowUp +10 deg (10 -> 20)
    fireEvent.keyDown(hueSlider, { key: 'ArrowUp' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '20');

    // Shift+ArrowLeft -2 deg (20 -> 18)
    fireEvent.keyDown(hueSlider, { key: 'ArrowLeft', shiftKey: true });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '18');

    // ArrowDown -10 deg (18 -> 8)
    fireEvent.keyDown(hueSlider, { key: 'ArrowDown' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '8');

    // PageDown -30 deg wraps around 360 (8 -> 338)
    fireEvent.keyDown(hueSlider, { key: 'PageDown' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '338');

    // PageUp +30 deg wraps back around 360 (338 -> 8)
    fireEvent.keyDown(hueSlider, { key: 'PageUp' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '8');

    // End sets hue to 359
    fireEvent.keyDown(hueSlider, { key: 'End' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '359');

    // Home resets hue to 0
    fireEvent.keyDown(hueSlider, { key: 'Home' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '0');
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    // Unhandled key does not emit onChange
    const countBefore = onChange.mock.calls.length;
    fireEvent.keyDown(hueSlider, { key: 'Escape' });
    expect(onChange).toHaveBeenCalledTimes(countBefore);
  });

  it('syncs internal HSV when external color prop changes without firing onChange', () => {
    const onChange = vi.fn();
    const { rerender } = render(<InlineColorPicker color="#ff0000" onChange={onChange} />);

    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    expect(hueSlider).toHaveAttribute('aria-valuenow', '0');

    rerender(<InlineColorPicker color="#00ffff" onChange={onChange} />);
    expect(hueSlider).toHaveAttribute('aria-valuenow', '180');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('calls onCommit once on pointer release after SV or hue drags, ignores stray pointerUp, and commits on keyboard keyUp/blur', () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<InlineColorPicker color="#ff0000" onChange={onChange} onCommit={onCommit} />);

    const svSlider = screen.getByRole('slider', { name: 'Pick shade and brightness' });
    const hueSlider = screen.getByRole('slider', { name: 'Pick hue' });
    mockRect(svSlider, { left: 0, top: 0, width: 100, height: 100 });
    mockRect(hueSlider, { left: 0, top: 0, width: 100, height: 20 });

    // Stray pointerUp without pointerDown does not fire onCommit
    dispatchPointer(svSlider, 'pointerup', { pointerId: 1 });
    dispatchPointer(hueSlider, 'pointerup', { pointerId: 1 });
    expect(onCommit).not.toHaveBeenCalled();

    // Drag across SV area -> onChange fires during drag, onCommit fires once on release
    dispatchPointer(svSlider, 'pointerdown', { clientX: 50, clientY: 0, pointerId: 2 });
    dispatchPointer(svSlider, 'pointermove', { clientX: 80, clientY: 20, pointerId: 2 });
    dispatchPointer(svSlider, 'pointermove', { clientX: 100, clientY: 0, pointerId: 2 });
    expect(onCommit).not.toHaveBeenCalled();
    dispatchPointer(svSlider, 'pointerup', { clientX: 100, clientY: 0, pointerId: 2 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith('#ff0000');

    // Drag across Hue bar -> commits final hue once on release
    dispatchPointer(hueSlider, 'pointerdown', { clientX: 25, pointerId: 3 });
    dispatchPointer(hueSlider, 'pointermove', { clientX: 50, pointerId: 3 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    dispatchPointer(hueSlider, 'pointerup', { clientX: 50, pointerId: 3 });
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit).toHaveBeenLastCalledWith('#00ffff');

    // Keyboard adjustment commits on keyUp and does not double-commit on subsequent blur
    fireEvent.keyDown(hueSlider, { key: 'ArrowRight' });
    expect(onCommit).toHaveBeenCalledTimes(2);
    fireEvent.keyUp(hueSlider, { key: 'ArrowRight' });
    expect(onCommit).toHaveBeenCalledTimes(3);
    fireEvent.blur(hueSlider);
    expect(onCommit).toHaveBeenCalledTimes(3);

    // Keyboard adjustment followed directly by blur commits on blur
    fireEvent.keyDown(svSlider, { key: 'Home' });
    fireEvent.blur(svSlider);
    expect(onCommit).toHaveBeenCalledTimes(4);
    expect(onCommit).toHaveBeenLastCalledWith('#ffffff');
  });
});
