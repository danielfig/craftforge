import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BLANK_TEMPLATE, COLOR_PALETTES, ItemTemplate } from '../assets/templates';
import {
  MAX_RECENT_COLORS,
  RECENT_PALETTE_IDX,
  addRecentColor,
  normalizeRecentColors,
} from '../store/draftStore';
import { DrawTool, PixelCanvasEditorState } from '../types';
import { playSound } from '../utils/sounds';
import { InlineColorPicker } from './InlineColorPicker';
import { TemplateApplyOptions, TemplatePicker } from './TemplatePicker';

export type { DrawTool, PixelCanvasEditorState } from '../types';

export interface PixelCanvasProps {
  pixels: string[];
  onChange: (nextPixels: string[]) => void;
  onTemplateSelect?: (template: ItemTemplate) => void;
  initialEditorState?: Partial<PixelCanvasEditorState>;
  onEditorStateChange?: (state: PixelCanvasEditorState) => void;
  historyResetToken?: number;
}

const GRID_SIZE = 16;
const TOTAL_PIXELS = GRID_SIZE * GRID_SIZE;
const MAX_HISTORY = 30;

function createBlankPixels(): string[] {
  return Array(TOTAL_PIXELS).fill('');
}

function normalizePixels(pixels: string[]): string[] {
  if (pixels.length === TOTAL_PIXELS) return pixels.slice();
  const out = createBlankPixels();
  for (let i = 0; i < Math.min(pixels.length, TOTAL_PIXELS); i++) {
    out[i] = pixels[i] || '';
  }
  return out;
}

function floodFill(
  source: string[],
  startX: number,
  startY: number,
  fillColor: string
): string[] {
  const targetIdx = startY * GRID_SIZE + startX;
  const targetColor = source[targetIdx] || '';
  if (targetColor === fillColor) return source;

  const next = source.slice();
  const queue: [number, number][] = [[startX, startY]];
  const visited = new Uint8Array(TOTAL_PIXELS);
  visited[targetIdx] = 1;

  while (queue.length > 0) {
    const [cx, cy] = queue.shift()!;
    const idx = cy * GRID_SIZE + cx;
    next[idx] = fillColor;

    const neighbors: [number, number][] = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];

    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
      const nIdx = ny * GRID_SIZE + nx;
      if (visited[nIdx]) continue;
      if ((next[nIdx] || '') === targetColor) {
        visited[nIdx] = 1;
        queue.push([nx, ny]);
      }
    }
  }

  return next;
}

function getLinePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const points: [number, number][] = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return points;
}

const VALID_TOOLS: DrawTool[] = ['pencil', 'eraser', 'fill', 'eyedropper'];

function isTextOrSliderTarget(target: EventTarget | null): boolean {
  const el =
    target instanceof HTMLElement
      ? target
      : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (el.getAttribute('role') === 'slider') return true;
  return false;
}

function hasOpenModalDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

export const PixelCanvas: React.FC<PixelCanvasProps> = ({
  pixels,
  onChange,
  onTemplateSelect,
  initialEditorState,
  onEditorStateChange,
  historyResetToken,
}) => {
  const [tool, setTool] = useState<DrawTool>(() =>
    initialEditorState?.tool && VALID_TOOLS.includes(initialEditorState.tool)
      ? initialEditorState.tool
      : 'pencil'
  );
  const [isShiftPickActive, setIsShiftPickActive] = useState<boolean>(false);
  const [selectedPaletteIdx, setSelectedPaletteIdx] = useState<number>(() => {
    const maxIdx = COLOR_PALETTES.length;
    const raw = initialEditorState?.selectedPaletteIdx;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(RECENT_PALETTE_IDX, Math.min(maxIdx, Math.floor(raw)));
    }
    return RECENT_PALETTE_IDX;
  });
  const [activeColor, setActiveColor] = useState<string>(
    () => initialEditorState?.activeColor || COLOR_PALETTES[0]?.colors[0] || '#4de8e8'
  );
  const [recentColors, setRecentColors] = useState<string[]>(() =>
    normalizeRecentColors(initialEditorState?.recentColors)
  );
  const [mirrorMode, setMirrorMode] = useState<boolean>(() =>
    Boolean(initialEditorState?.mirrorMode)
  );
  const [showGrid, setShowGrid] = useState<boolean>(
    () => initialEditorState?.showGrid ?? true
  );
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);

  // Undo/redo history stacks (up to 30 snapshots)
  const [undoStack, setUndoStack] = useState<string[][]>(() =>
    initialEditorState?.undoStack ? initialEditorState.undoStack.slice(-MAX_HISTORY) : []
  );
  const [redoStack, setRedoStack] = useState<string[][]>(() =>
    initialEditorState?.redoStack ? initialEditorState.redoStack.slice(-MAX_HISTORY) : []
  );

  const gridRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const isShiftPickActiveRef = useRef<boolean>(false);
  const isShiftPickingRef = useRef<boolean>(false);
  const lastPickedColorRef = useRef<string | null>(null);
  const toolRef = useRef<DrawTool>(tool);
  toolRef.current = tool;
  const activeColorRef = useRef<string>(activeColor);
  activeColorRef.current = activeColor;
  const strokeChangedRef = useRef<boolean>(false);
  const preStrokeSnapshotRef = useRef<string[] | null>(null);
  const workingPixelsRef = useRef<string[]>(normalizePixels(pixels));
  const lastCellRef = useRef<[number, number] | null>(null);
  const lastSoundTimeRef = useRef<number>(0);
  const onEditorStateChangeRef = useRef(onEditorStateChange);
  onEditorStateChangeRef.current = onEditorStateChange;
  const prevResetTokenRef = useRef<number | undefined>(historyResetToken);
  const lastChangeWasTemplateRef = useRef<boolean>(false);

  const effectiveTool: DrawTool = isShiftPickActive ? 'eyedropper' : tool;

  const recordRecentColor = useCallback((hex: string) => {
    setRecentColors((prev) => addRecentColor(prev, hex));
  }, []);

  const commitShiftPickedColor = useCallback(() => {
    if (!isShiftPickingRef.current) return;
    isShiftPickingRef.current = false;
    const picked = lastPickedColorRef.current;
    lastPickedColorRef.current = null;
    if (picked) {
      recordRecentColor(picked);
    }
  }, [recordRecentColor]);

  const setShiftPick = useCallback((next: boolean) => {
    if (isShiftPickActiveRef.current === next) return;
    isShiftPickActiveRef.current = next;
    setIsShiftPickActive(next);
  }, []);

  // Keep workingPixelsRef in sync when parent updates pixels (e.g. reset after sending)
  useEffect(() => {
    workingPixelsRef.current = normalizePixels(pixels);
  }, [pixels]);

  // Report editor state changes for draft auto-save
  useEffect(() => {
    onEditorStateChangeRef.current?.({
      tool,
      selectedPaletteIdx,
      activeColor,
      recentColors,
      mirrorMode,
      showGrid,
      undoStack,
      redoStack,
    });
  }, [
    tool,
    selectedPaletteIdx,
    activeColor,
    recentColors,
    mirrorMode,
    showGrid,
    undoStack,
    redoStack,
  ]);

  // Reset undo/redo stacks when parent increments historyResetToken (save/reset)
  useEffect(() => {
    if (historyResetToken !== undefined && historyResetToken !== prevResetTokenRef.current) {
      prevResetTokenRef.current = historyResetToken;
      setUndoStack([]);
      setRedoStack([]);
      isDrawingRef.current = false;
      isShiftPickingRef.current = false;
      lastPickedColorRef.current = null;
      strokeChangedRef.current = false;
      preStrokeSnapshotRef.current = null;
      lastCellRef.current = null;
      lastChangeWasTemplateRef.current = false;
    }
  }, [historyResetToken]);

  const pushUndo = useCallback((snapshot: string[]) => {
    setUndoStack((prev) => {
      const next = [...prev, snapshot.slice()];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    setRedoStack([]);
  }, []);

  const playThrottledPaintSound = useCallback((kind: 'paint' | 'erase') => {
    const now = Date.now();
    if (now - lastSoundTimeRef.current > 75) {
      lastSoundTimeRef.current = now;
      playSound(kind);
    }
  }, []);

  const getCellFromPointer = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const el = gridRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const relX = (clientX - rect.left) / rect.width;
      const relY = (clientY - rect.top) / rect.height;
      if (relX < 0 || relX >= 1 || relY < 0 || relY >= 1) return null;
      const x = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(relX * GRID_SIZE)));
      const y = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(relY * GRID_SIZE)));
      return [x, y];
    },
    []
  );

  const applyDrawAtCells = useCallback(
    (cells: [number, number][], drawTool: 'pencil' | 'eraser') => {
      const color = drawTool === 'eraser' ? '' : activeColorRef.current;
      const current = workingPixelsRef.current;
      let changed = false;
      let next = current;

      for (const [x, y] of cells) {
        const idx = y * GRID_SIZE + x;
        if ((next[idx] || '') !== color) {
          if (!changed) {
            next = current.slice();
            changed = true;
          }
          next[idx] = color;
        }
        if (mirrorMode) {
          const mx = GRID_SIZE - 1 - x;
          const mIdx = y * GRID_SIZE + mx;
          if ((next[mIdx] || '') !== color) {
            if (!changed) {
              next = current.slice();
              changed = true;
            }
            next[mIdx] = color;
          }
        }
      }

      if (changed) {
        workingPixelsRef.current = next;
        strokeChangedRef.current = true;
        onChange(next);
        playThrottledPaintSound(drawTool === 'eraser' ? 'erase' : 'paint');
      }
    },
    [mirrorMode, onChange, playThrottledPaintSound]
  );

  const samplePixelWithShift = useCallback((x: number, y: number, isDrag: boolean) => {
    const picked = workingPixelsRef.current[y * GRID_SIZE + x] || '';
    if (picked) {
      if (isDrag && picked === lastPickedColorRef.current) return;
      lastPickedColorRef.current = picked;
      activeColorRef.current = picked;
      setActiveColor(picked);
      if (toolRef.current === 'eraser' || toolRef.current === 'eyedropper') {
        toolRef.current = 'pencil';
        setTool('pencil');
      }
      playSound('click');
    } else if (!isDrag) {
      lastPickedColorRef.current = '';
    }
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const cell = getCellFromPointer(e.clientX, e.clientY);
      if (!cell) return;
      const [x, y] = cell;
      setHoverCell(cell);

      // Self-heal if a mouse click arrives without Shift held while Shift-pick was stuck on
      if (e.pointerType === 'mouse' && !e.shiftKey && isShiftPickActiveRef.current) {
        setShiftPick(false);
      }

      const shiftModifierHeld = e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
      const viaShiftPick = isShiftPickActiveRef.current || shiftModifierHeld;

      if (viaShiftPick) {
        if (shiftModifierHeld && !isShiftPickActiveRef.current) {
          setShiftPick(true);
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
        isShiftPickingRef.current = true;
        samplePixelWithShift(x, y, false);
        return;
      }

      const currentTool = toolRef.current;

      if (currentTool === 'eyedropper') {
        const picked = workingPixelsRef.current[y * GRID_SIZE + x] || '';
        if (picked) {
          activeColorRef.current = picked;
          setActiveColor(picked);
          recordRecentColor(picked);
          toolRef.current = 'pencil';
          setTool('pencil');
          playSound('click');
        } else {
          toolRef.current = 'eraser';
          setTool('eraser');
          playSound('click');
        }
        return;
      }

      if (currentTool === 'fill') {
        recordRecentColor(activeColorRef.current);
        const before = workingPixelsRef.current.slice();
        let filled = floodFill(before, x, y, activeColorRef.current);
        if (mirrorMode) {
          const mx = GRID_SIZE - 1 - x;
          filled = floodFill(filled, mx, y, activeColorRef.current);
        }
        const didChange = filled.some((v, i) => v !== before[i]);
        if (didChange) {
          lastChangeWasTemplateRef.current = false;
          pushUndo(before);
          workingPixelsRef.current = filled;
          onChange(filled);
          playSound('paint');
        }
        return;
      }

      // Pencil or Eraser stroke
      if (currentTool === 'pencil') {
        recordRecentColor(activeColorRef.current);
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      isDrawingRef.current = true;
      strokeChangedRef.current = false;
      preStrokeSnapshotRef.current = workingPixelsRef.current.slice();
      lastCellRef.current = cell;

      applyDrawAtCells([cell], currentTool);
    },
    [
      applyDrawAtCells,
      getCellFromPointer,
      mirrorMode,
      onChange,
      pushUndo,
      recordRecentColor,
      samplePixelWithShift,
      setShiftPick,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const cell = getCellFromPointer(e.clientX, e.clientY);
      setHoverCell(cell);

      if (isShiftPickingRef.current) {
        if (e.pointerType === 'mouse' && !e.shiftKey) {
          commitShiftPickedColor();
          setShiftPick(false);
          return;
        }
        if (!cell) return;
        samplePixelWithShift(cell[0], cell[1], true);
        return;
      }

      if (!isDrawingRef.current || !cell) return;
      const currentTool = toolRef.current;
      if (currentTool !== 'pencil' && currentTool !== 'eraser') return;

      const prev = lastCellRef.current;
      const points = prev ? getLinePoints(prev[0], prev[1], cell[0], cell[1]) : [cell];
      lastCellRef.current = cell;
      applyDrawAtCells(points, currentTool);
    },
    [
      applyDrawAtCells,
      commitShiftPickedColor,
      getCellFromPointer,
      samplePixelWithShift,
      setShiftPick,
    ]
  );

  const finishStroke = useCallback(() => {
    commitShiftPickedColor();
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastCellRef.current = null;
    if (strokeChangedRef.current && preStrokeSnapshotRef.current) {
      lastChangeWasTemplateRef.current = false;
      pushUndo(preStrokeSnapshotRef.current);
    }
    preStrokeSnapshotRef.current = null;
    strokeChangedRef.current = false;
  }, [commitShiftPickedColor, pushUndo]);

  // Hold Shift on keyboard to temporarily switch to Pick (eyedropper) mode,
  // returning to the previous drawing tool when Shift is released.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        if (isShiftPickActiveRef.current || isShiftPickingRef.current) {
          commitShiftPickedColor();
          setShiftPick(false);
        }
        return;
      }

      if (e.key !== 'Shift') return;
      if (isTextOrSliderTarget(e.target) || hasOpenModalDialog()) return;

      if (isDrawingRef.current) {
        finishStroke();
      }
      setShiftPick(true);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && !e.shiftKey) {
        commitShiftPickedColor();
        setShiftPick(false);
      }
    };

    const clearShiftPick = () => {
      if (isShiftPickActiveRef.current || isShiftPickingRef.current) {
        commitShiftPickedColor();
        setShiftPick(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearShiftPick();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (isShiftPickActiveRef.current && isTextOrSliderTarget(e.target)) {
        clearShiftPick();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearShiftPick);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearShiftPick);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [commitShiftPickedColor, finishStroke, setShiftPick]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    lastChangeWasTemplateRef.current = false;
    const previous = undoStack[undoStack.length - 1];
    const current = workingPixelsRef.current.slice();
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => {
      const next = [...prev, current];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    workingPixelsRef.current = previous.slice();
    onChange(previous.slice());
    playSound('click');
  }, [onChange, undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    lastChangeWasTemplateRef.current = false;
    const nextState = redoStack[redoStack.length - 1];
    const current = workingPixelsRef.current.slice();
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => {
      const next = [...prev, current];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    workingPixelsRef.current = nextState.slice();
    onChange(nextState.slice());
    playSound('click');
  }, [onChange, redoStack]);

  const handleClear = useCallback(() => {
    const current = workingPixelsRef.current;
    const hasAnyPixel = current.some((p) => p !== '');
    if (!hasAnyPixel) return;
    lastChangeWasTemplateRef.current = false;
    pushUndo(current.slice());
    const blank = createBlankPixels();
    workingPixelsRef.current = blank;
    onChange(blank);
    playSound('erase');
  }, [onChange, pushUndo]);

  const handleLoadTemplate = useCallback(
    (template: ItemTemplate, options?: TemplateApplyOptions) => {
      const current = workingPixelsRef.current;
      const isBlank = template.id === 'blank' || template.pixels.every((p) => !p);

      if (isBlank) {
        lastChangeWasTemplateRef.current = false;
        const hasAnyPixel = current.some((p) => p !== '');
        if (hasAnyPixel) {
          pushUndo(current.slice());
          const blank = createBlankPixels();
          workingPixelsRef.current = blank;
          onChange(blank);
          playSound('erase');
        }
        onTemplateSelect?.(template);
        return;
      }

      const next = normalizePixels(template.pixels);
      const changed = next.some((v, i) => v !== current[i]);
      if (changed) {
        const shouldCoalesce = Boolean(options?.coalesceUndo && lastChangeWasTemplateRef.current);
        if (!shouldCoalesce) {
          pushUndo(current.slice());
        }
        lastChangeWasTemplateRef.current = true;
        workingPixelsRef.current = next;
        onChange(next);
      }

      if (options?.tintHex) {
        setActiveColor(options.tintHex);
        if (!options.silent) {
          recordRecentColor(options.tintHex);
        }
      }

      if (!options?.silent) {
        playSound('click');
      }
      onTemplateSelect?.(template);
    },
    [onChange, onTemplateSelect, pushUndo, recordRecentColor]
  );

  const handleSelectBlank = useCallback(() => {
    handleLoadTemplate(BLANK_TEMPLATE);
  }, [handleLoadTemplate]);

  const isRecentPalette = selectedPaletteIdx === RECENT_PALETTE_IDX;
  const currentPalette = isRecentPalette
    ? null
    : COLOR_PALETTES[selectedPaletteIdx - 1] || COLOR_PALETTES[0];
  const visibleSwatches = isRecentPalette ? recentColors : currentPalette?.colors || [];
  const emptyRecentSlotCount = isRecentPalette
    ? Math.max(0, MAX_RECENT_COLORS - recentColors.length)
    : 0;
  const displayPixels = normalizePixels(pixels);

  const toolButtons: { id: DrawTool; icon: string; label: string }[] = [
    { id: 'pencil', icon: '✏️', label: 'Draw' },
    { id: 'eraser', icon: '🧽', label: 'Erase' },
    { id: 'fill', icon: '🪣', label: 'Fill' },
    { id: 'eyedropper', icon: '💧', label: 'Pick' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Scoped responsive rules for Pixel Tablet (1280x800 landscape & 800x1280 portrait) */}
      <style>{`
        .cf-canvas-main {
          display: grid;
          grid-template-columns: 1fr;
          gap: 10px;
          align-items: start;
        }
        .cf-tool-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 6px;
        }
        .cf-action-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 6px;
        }
        .cf-swatch-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
          gap: 6px;
        }
        .cf-canvas-frame {
          width: 100%;
          max-width: 448px;
          aspect-ratio: 1 / 1;
        }
        @media (min-width: 900px) {
          .cf-canvas-main {
            grid-template-columns: minmax(0, 1fr) 224px;
            gap: 8px;
            align-items: stretch;
          }
          .cf-tool-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 4px;
          }
          .cf-action-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 4px;
          }
          .cf-tool-grid .mc-btn,
          .cf-action-grid .mc-btn {
            min-height: 34px !important;
            padding: 3px 5px !important;
          }
          .cf-swatch-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 4px;
          }
          .cf-swatch-grid button,
          .cf-swatch-grid .cf-swatch-empty {
            height: 28px !important;
            min-height: 28px !important;
          }
          .cf-canvas-frame {
            max-width: 368px;
          }
        }
      `}</style>

      {/* Main Canvas + Docked Tool & Palette Rail */}
      <div className="cf-canvas-main">
        {/* 16x16 Interactive Pixel Canvas */}
        <div
          className="mc-panel-dark"
          style={{
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <div
            className="cf-canvas-frame"
            style={{
              position: 'relative',
              border: '4px solid #212121',
              boxShadow: 'inset 0 0 0 2px #555, 0 6px 16px rgba(0,0,0,0.45)',
              backgroundImage:
                'linear-gradient(45deg, #2b2b33 25%, transparent 25%), linear-gradient(-45deg, #2b2b33 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2b33 75%), linear-gradient(-45deg, transparent 75%, #2b2b33 75%)',
              backgroundSize: '26px 26px',
              backgroundPosition: '0 0, 0 13px, 13px -13px, -13px 0px',
              backgroundColor: '#222229',
            }}
          >
            <div
              ref={gridRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              onPointerLeave={() => setHoverCell(null)}
              role="application"
              aria-label="16 by 16 pixel art canvas"
              style={{
                width: '100%',
                height: '100%',
                display: 'grid',
                gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)`,
                gridTemplateRows: `repeat(${GRID_SIZE}, 1fr)`,
                touchAction: 'none',
                userSelect: 'none',
                WebkitUserSelect: 'none',
                cursor:
                  effectiveTool === 'eraser'
                    ? 'cell'
                    : effectiveTool === 'eyedropper'
                    ? 'copy'
                    : 'crosshair',
                position: 'relative',
              }}
            >
              {displayPixels.map((color, idx) => {
                const x = idx % GRID_SIZE;
                const y = Math.floor(idx / GRID_SIZE);
                const isHovered =
                  hoverCell !== null &&
                  ((hoverCell[0] === x && hoverCell[1] === y) ||
                    (mirrorMode &&
                      effectiveTool !== 'eyedropper' &&
                      GRID_SIZE - 1 - hoverCell[0] === x &&
                      hoverCell[1] === y));

                return (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: color || 'transparent',
                      boxSizing: 'border-box',
                      borderRight: showGrid ? '1px solid rgba(255,255,255,0.12)' : 'none',
                      borderBottom: showGrid ? '1px solid rgba(255,255,255,0.12)' : 'none',
                      outline: isHovered ? '2px solid rgba(255,255,255,0.85)' : 'none',
                      outlineOffset: '-2px',
                      pointerEvents: 'none',
                    }}
                  />
                );
              })}

              {/* Vertical symmetry axis guide when Mirror Mode is ON */}
              {mirrorMode && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: '50%',
                    width: '2px',
                    transform: 'translateX(-1px)',
                    background:
                      'repeating-linear-gradient(to bottom, #d580ff 0 6px, transparent 6px 12px)',
                    pointerEvents: 'none',
                    boxShadow: '0 0 6px rgba(180, 70, 255, 0.8)',
                  }}
                />
              )}
            </div>
          </div>

          {/* Status hint strip */}
          <div
            style={{
              width: '100%',
              maxWidth: '448px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
              color: '#c8c8d8',
              padding: '0 2px',
            }}
          >
            <span>
              Tool:{' '}
              <strong
                style={{
                  color: isShiftPickActive ? '#55ffff' : '#ffdd57',
                  textTransform: isShiftPickActive ? 'none' : 'capitalize',
                }}
              >
                {isShiftPickActive ? 'Pick (Shift)' : effectiveTool}
              </strong>
              {mirrorMode ? ' · 🪞 Mirror' : ''}
            </span>
            <span>
              {hoverCell ? `(${hoverCell[0] + 1}, ${hoverCell[1] + 1})` : '16×16 Grid'}
            </span>
          </div>
        </div>

        {/* Docked Tool & Palette Rail */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {/* Drawing Tools & History */}
          <div
            className="mc-panel-dark"
            style={{
              padding: '8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div className="cf-tool-grid">
              {toolButtons.map((tb) => {
                const isActive = effectiveTool === tb.id;
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => {
                      setTool(tb.id);
                      playSound('click');
                    }}
                    className={`mc-btn ${isActive ? 'mc-btn-gold' : ''}`}
                    style={{
                      minHeight: '44px',
                      padding: '4px 6px',
                      fontSize: '11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      outline: isActive ? '2px solid #fff' : 'none',
                    }}
                    aria-pressed={isActive}
                    title={tb.id === 'eyedropper' ? 'Pick color (Hold Shift)' : tb.label}
                  >
                    <span style={{ fontSize: '15px', lineHeight: 1 }}>{tb.icon}</span>
                    <span>{tb.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="cf-action-grid">
              <button
                type="button"
                onClick={() => {
                  setMirrorMode((m) => !m);
                  playSound('click');
                }}
                className={`mc-btn ${mirrorMode ? 'mc-btn-purple' : ''}`}
                style={{
                  minHeight: '44px',
                  padding: '4px 6px',
                  fontSize: '11px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                }}
                aria-pressed={mirrorMode}
                title="Horizontal Mirror Mode"
              >
                <span>🪞</span>
                <span>{mirrorMode ? 'Mirror' : 'Mirror'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGrid((g) => !g);
                  playSound('click');
                }}
                className={`mc-btn ${showGrid ? 'mc-btn-green' : ''}`}
                style={{
                  minHeight: '44px',
                  padding: '4px 6px',
                  fontSize: '11px',
                }}
                aria-pressed={showGrid}
                title="Toggle 16x16 grid lines"
              >
                # Grid
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="mc-btn"
                style={{
                  minHeight: '44px',
                  padding: '4px 6px',
                  fontSize: '11px',
                  opacity: undoStack.length === 0 ? 0.45 : 1,
                }}
                title={`Undo (${undoStack.length})`}
              >
                ↩ Undo
              </button>

              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="mc-btn"
                style={{
                  minHeight: '44px',
                  padding: '4px 6px',
                  fontSize: '11px',
                  opacity: redoStack.length === 0 ? 0.45 : 1,
                }}
                title={`Redo (${redoStack.length})`}
              >
                ↪ Redo
              </button>

              <button
                type="button"
                onClick={handleClear}
                className="mc-btn mc-btn-red"
                style={{
                  minHeight: '44px',
                  padding: '4px 6px',
                  fontSize: '11px',
                  gridColumn: '1 / -1',
                }}
                title="Clear Canvas"
              >
                🗑️ Clear Canvas
              </button>
            </div>
          </div>

          {/* Color Palettes + Inline Direct-Click Color Picker */}
          <div
            className="mc-panel-dark"
            style={{
              padding: '8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
              flex: 1,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
              }}
            >
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#f4f4f4' }}>
                🎨 COLORS
              </span>

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#1c1c24',
                  padding: '3px 7px',
                  border: '2px solid #555',
                }}
                title={`Active color: ${activeColor.toUpperCase()}`}
              >
                <span
                  style={{
                    width: '18px',
                    height: '18px',
                    backgroundColor: activeColor,
                    border: '2px solid #fff',
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontFamily: "'VT323', monospace",
                    fontSize: '15px',
                    color: '#e6e6e6',
                    letterSpacing: '0.5px',
                  }}
                >
                  {activeColor.toUpperCase()}
                </span>
              </div>
            </div>

            {/* Embedded Direct-Click Color Picker (No Pop-up) */}
            <InlineColorPicker
              color={activeColor}
              svHeight={82}
              onChange={(hex) => {
                setActiveColor(hex);
                if (tool === 'eraser' || tool === 'eyedropper') {
                  setTool('pencil');
                }
              }}
              onCommit={(hex) => {
                recordRecentColor(hex);
              }}
            />

            {/* Palette Switcher Dropdown */}
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              <select
                value={selectedPaletteIdx}
                onChange={(e) => {
                  setSelectedPaletteIdx(Number(e.target.value));
                  playSound('click');
                }}
                className="mc-input"
                aria-label="Choose Minecraft color palette"
                style={{
                  flex: 1,
                  minHeight: '36px',
                  fontSize: '12px',
                  padding: '4px 6px',
                }}
              >
                <option value={RECENT_PALETTE_IDX}>Most Recent</option>
                {COLOR_PALETTES.map((palette, idx) => (
                  <option key={palette.name} value={idx + 1}>
                    {palette.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Swatches for Selected Palette */}
            <div className="cf-swatch-grid">
              {visibleSwatches.map((hex) => {
                const isSelected =
                  activeColor.toLowerCase() === hex.toLowerCase() && effectiveTool !== 'eraser';
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      setActiveColor(hex);
                      recordRecentColor(hex);
                      if (tool === 'eraser' || tool === 'eyedropper') {
                        setTool('pencil');
                      }
                      playSound('click');
                    }}
                    aria-label={`Select color ${hex}`}
                    title={hex.toUpperCase()}
                    style={{
                      height: '38px',
                      minHeight: '38px',
                      boxSizing: 'border-box',
                      backgroundColor: hex,
                      border: isSelected ? '3px solid #ffffff' : '2px solid #1a1a1a',
                      boxShadow: isSelected
                        ? '0 0 0 2px #ffca28, inset 0 0 0 2px #1a1a1a'
                        : 'inset 2px 2px 0 rgba(255,255,255,0.28), inset -2px -2px 0 rgba(0,0,0,0.35)',
                      cursor: 'pointer',
                      transform: isSelected ? 'scale(1.06)' : 'none',
                      transition: 'transform 0.08s ease',
                    }}
                  />
                );
              })}
              {Array.from({ length: emptyRecentSlotCount }).map((_, emptyIdx) => (
                <div
                  key={`empty-recent-${emptyIdx}`}
                  className="cf-swatch-empty"
                  aria-hidden="true"
                  title="Pick a color to save it here"
                  style={{
                    height: '38px',
                    minHeight: '38px',
                    boxSizing: 'border-box',
                    backgroundColor: '#1a1a22',
                    border: '2px dashed #3e3e4d',
                    boxShadow: 'inset 2px 2px 0 rgba(0,0,0,0.45)',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Minecraft Template Picker (Full width under canvas + rail) */}
      <TemplatePicker
        displayPixels={displayPixels}
        onSelectTemplate={handleLoadTemplate}
        onSelectBlank={handleSelectBlank}
      />
    </div>
  );
};

export default PixelCanvas;
