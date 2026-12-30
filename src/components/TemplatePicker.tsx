import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ITEM_TEMPLATES, ItemTemplate } from '../assets/templates';
import { renderPixelsToDataUrl } from '../assets/textures';
import { playSound } from '../utils/sounds';
import {
  TEMPLATE_TINT_SWATCHES,
  TintMode,
  TintSwatch,
  describeTintColor,
  formatTintedTemplateName,
  normalizeHexColor,
  tintTemplate,
} from '../utils/templateTint';
import { InlineColorPicker } from './InlineColorPicker';

export interface TemplateApplyOptions {
  coalesceUndo?: boolean;
  tintHex?: string | null;
  silent?: boolean;
}

export interface TemplatePickerProps {
  displayPixels: string[];
  onSelectTemplate: (template: ItemTemplate, options?: TemplateApplyOptions) => void;
  onSelectBlank: () => void;
}

type TemplateFilterId =
  | 'all'
  | 'weapon'
  | 'tool'
  | 'armor'
  | 'consumable'
  | 'magic'
  | 'block';

const TEMPLATE_FILTERS: {
  id: TemplateFilterId;
  icon: string;
  label: string;
  matches: (tpl: ItemTemplate) => boolean;
}[] = [
  { id: 'all', icon: '✨', label: 'All', matches: () => true },
  {
    id: 'weapon',
    icon: '⚔️',
    label: 'Weapons',
    matches: (t) => t.category === 'weapon',
  },
  {
    id: 'tool',
    icon: '⛏️',
    label: 'Tools',
    matches: (t) => t.category === 'tool',
  },
  {
    id: 'armor',
    icon: '🛡️',
    label: 'Armor',
    matches: (t) => t.category === 'armor',
  },
  {
    id: 'consumable',
    icon: '🧪',
    label: 'Food & Potions',
    matches: (t) => t.category === 'food' || t.category === 'potion',
  },
  {
    id: 'magic',
    icon: '💎',
    label: 'Items & Magic',
    matches: (t) => t.category === 'magic',
  },
  {
    id: 'block',
    icon: '🧱',
    label: 'Blocks & Mobs',
    matches: (t) => t.category === 'block' || t.category === 'mob',
  },
];

function pixelsMatchTemplate(displayPixels: string[], templatePixels: string[]): boolean {
  if (displayPixels.length !== 256 || templatePixels.length !== 256) return false;
  for (let i = 0; i < 256; i++) {
    const a = displayPixels[i] || '';
    const b = templatePixels[i] || '';
    if (a === b) continue;
    if (a.toLowerCase() !== b.toLowerCase()) return false;
  }
  return true;
}

function isLightHex(hex: string): boolean {
  const norm = normalizeHexColor(hex);
  if (!norm) return false;
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma >= 165;
}

function buildFinalTemplate(
  baseTemplate: ItemTemplate,
  hex: string | null,
  mode: TintMode
): ItemTemplate {
  const tinted = hex
    ? tintTemplate(baseTemplate, hex, { mode })
    : { ...baseTemplate, pixels: baseTemplate.pixels.slice() };
  const formattedName = formatTintedTemplateName(baseTemplate.name, hex);
  return {
    ...tinted,
    name: formattedName.length <= 40 ? formattedName : baseTemplate.name,
  };
}

export const TemplatePicker: React.FC<TemplatePickerProps> = ({
  displayPixels,
  onSelectTemplate,
  onSelectBlank,
}) => {
  const [templateFilter, setTemplateFilter] = useState<TemplateFilterId>('all');
  const [templatesExpanded, setTemplatesExpanded] = useState<boolean>(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [tintHex, setTintHex] = useState<string | null>(null);
  const [tintMode, setTintMode] = useState<TintMode>('smart');
  const [showCustomPicker, setShowCustomPicker] = useState<boolean>(false);
  const [customHexInput, setCustomHexInput] = useState<string>(
    (TEMPLATE_TINT_SWATCHES[0]?.hex || '#ff69b4').toUpperCase()
  );

  // Tracks exact pixels last written by TemplatePicker so we can safely live-sync
  // without ever overwriting manual pixel edits drawn by the user.
  const lastAppliedPixelsRef = useRef<string[] | null>(null);

  // Defer grid-wide re-rendering so dragging the custom color picker stays 60fps
  const deferredTintHex = useDeferredValue(tintHex);
  const deferredTintMode = useDeferredValue(tintMode);

  // Pre-render exact 3x integer-scaled (48x48) original template thumbnails once
  const catalogPreviews = useMemo(() => {
    const items: { template: ItemTemplate; dataUrl: string }[] = [];
    for (const tpl of ITEM_TEMPLATES) {
      if (tpl.id === 'blank' || tpl.pixels.every((p) => !p)) continue;
      items.push({
        template: tpl,
        dataUrl: renderPixelsToDataUrl(tpl.pixels, 3),
      });
    }
    return items;
  }, []);

  const catalogById = useMemo(() => {
    const map = new Map<string, { template: ItemTemplate; dataUrl: string }>();
    for (const item of catalogPreviews) {
      map.set(item.template.id, item);
    }
    return map;
  }, [catalogPreviews]);

  const templateFilterCounts = useMemo(() => {
    const counts: Record<TemplateFilterId, number> = {
      all: catalogPreviews.length,
      weapon: 0,
      tool: 0,
      armor: 0,
      consumable: 0,
      magic: 0,
      block: 0,
    };
    for (const filter of TEMPLATE_FILTERS) {
      if (filter.id === 'all') continue;
      let n = 0;
      for (const { template } of catalogPreviews) {
        if (filter.matches(template)) n++;
      }
      counts[filter.id] = n;
    }
    return counts;
  }, [catalogPreviews]);

  const activeFilterDef = useMemo(
    () => TEMPLATE_FILTERS.find((f) => f.id === templateFilter) || TEMPLATE_FILTERS[0],
    [templateFilter]
  );

  const filteredBaseTemplates = useMemo(
    () => catalogPreviews.filter(({ template }) => activeFilterDef.matches(template)),
    [activeFilterDef, catalogPreviews]
  );

  // Live-tinted thumbnails for the visible category tray
  const filteredTemplates = useMemo(() => {
    if (!deferredTintHex) {
      return filteredBaseTemplates.map((entry) => ({
        template: entry.template,
        dataUrl: entry.dataUrl,
        renderedPixels: entry.template.pixels,
      }));
    }
    return filteredBaseTemplates.map((entry) => {
      const tinted = tintTemplate(entry.template, deferredTintHex, {
        mode: deferredTintMode,
      });
      return {
        template: entry.template,
        dataUrl: renderPixelsToDataUrl(tinted.pixels, 3),
        renderedPixels: tinted.pixels,
      };
    });
  }, [deferredTintHex, deferredTintMode, filteredBaseTemplates]);

  const isCanvasBlank = useMemo(() => !displayPixels.some(Boolean), [displayPixels]);

  // Identify which template currently matches the canvas (original or active tint)
  const activeCanvasTemplateId = useMemo(() => {
    if (isCanvasBlank) return null;
    for (const { template, renderedPixels } of filteredTemplates) {
      if (
        pixelsMatchTemplate(displayPixels, renderedPixels) ||
        pixelsMatchTemplate(displayPixels, template.pixels)
      ) {
        return template.id;
      }
    }
    for (const { template } of catalogPreviews) {
      if (pixelsMatchTemplate(displayPixels, template.pixels)) {
        return template.id;
      }
      if (tintHex) {
        const tinted = tintTemplate(template, tintHex, { mode: tintMode });
        if (pixelsMatchTemplate(displayPixels, tinted.pixels)) {
          return template.id;
        }
      }
    }
    return null;
  }, [catalogPreviews, displayPixels, filteredTemplates, isCanvasBlank, tintHex, tintMode]);

  const matchesLastApplied = useMemo(
    () =>
      !isCanvasBlank &&
      lastAppliedPixelsRef.current !== null &&
      pixelsMatchTemplate(displayPixels, lastAppliedPixelsRef.current),
    [displayPixels, isCanvasBlank]
  );

  // Live-sync is safe whenever the canvas is blank or holds an unmodified template.
  // Once the user draws manual strokes on top, live-sync pauses so we never clobber their art.
  const canLiveSyncCanvas = isCanvasBlank || matchesLastApplied || activeCanvasTemplateId !== null;

  // Active swatch metadata if tintHex matches a curated Minecraft dye swatch
  const activeSwatch = useMemo<TintSwatch | null>(() => {
    if (!tintHex) return null;
    const norm = tintHex.toLowerCase();
    return TEMPLATE_TINT_SWATCHES.find((sw) => sw.hex.toLowerCase() === norm) || null;
  }, [tintHex]);

  // Template currently shown in the enlarged Preview Workbench
  const previewEntry = useMemo(() => {
    if (selectedTemplateId && catalogById.has(selectedTemplateId)) {
      return catalogById.get(selectedTemplateId)!;
    }
    if (activeCanvasTemplateId && catalogById.has(activeCanvasTemplateId)) {
      return catalogById.get(activeCanvasTemplateId)!;
    }
    return filteredBaseTemplates[0] || catalogPreviews[0] || null;
  }, [activeCanvasTemplateId, catalogById, catalogPreviews, filteredBaseTemplates, selectedTemplateId]);

  // Crisp 4x (64x64) live-tinted preview for the selected template
  const previewTinted = useMemo(() => {
    if (!previewEntry) return null;
    if (!tintHex) {
      return {
        template: previewEntry.template,
        dataUrl: renderPixelsToDataUrl(previewEntry.template.pixels, 4),
      };
    }
    const tinted = tintTemplate(previewEntry.template, tintHex, { mode: tintMode });
    return {
      template: tinted,
      dataUrl: renderPixelsToDataUrl(tinted.pixels, 4),
    };
  }, [previewEntry, tintHex, tintMode]);

  const isPreviewOnCanvas = useMemo(() => {
    if (!previewTinted || isCanvasBlank) return false;
    return pixelsMatchTemplate(displayPixels, previewTinted.template.pixels);
  }, [displayPixels, isCanvasBlank, previewTinted]);

  const applyTemplateToCanvas = useCallback(
    (
      baseTemplate: ItemTemplate,
      nextHex: string | null,
      nextMode: TintMode,
      opts?: { coalesceUndo?: boolean; silent?: boolean }
    ) => {
      const finalTemplate = buildFinalTemplate(baseTemplate, nextHex, nextMode);
      lastAppliedPixelsRef.current = finalTemplate.pixels.slice();
      onSelectTemplate(finalTemplate, {
        coalesceUndo: opts?.coalesceUndo,
        tintHex: nextHex,
        silent: opts?.silent,
      });
    },
    [onSelectTemplate]
  );

  const handleApplyPreview = useCallback(
    (baseTemplate: ItemTemplate) => {
      applyTemplateToCanvas(baseTemplate, tintHex, tintMode, { coalesceUndo: false });
    },
    [applyTemplateToCanvas, tintHex, tintMode]
  );

  const handleTileClick = useCallback(
    (template: ItemTemplate) => {
      setSelectedTemplateId(template.id);
      if (canLiveSyncCanvas) {
        applyTemplateToCanvas(template, tintHex, tintMode, { coalesceUndo: true });
      } else {
        playSound('click');
      }
    },
    [applyTemplateToCanvas, canLiveSyncCanvas, tintHex, tintMode]
  );

  const handleTileDoubleClick = useCallback(
    (template: ItemTemplate) => {
      setSelectedTemplateId(template.id);
      applyTemplateToCanvas(template, tintHex, tintMode, { coalesceUndo: false });
    },
    [applyTemplateToCanvas, tintHex, tintMode]
  );

  const handlePickSwatch = useCallback(
    (swatch: TintSwatch) => {
      setTintHex(swatch.hex);
      setCustomHexInput(swatch.hex.toUpperCase());
      if (canLiveSyncCanvas && previewEntry) {
        applyTemplateToCanvas(previewEntry.template, swatch.hex, tintMode, {
          coalesceUndo: true,
        });
      } else {
        playSound('click');
      }
    },
    [applyTemplateToCanvas, canLiveSyncCanvas, previewEntry, tintMode]
  );

  const handleResetTint = useCallback(() => {
    setTintHex(null);
    setShowCustomPicker(false);
    if (canLiveSyncCanvas && !isCanvasBlank && previewEntry) {
      applyTemplateToCanvas(previewEntry.template, null, tintMode, {
        coalesceUndo: true,
      });
    } else {
      playSound('click');
    }
  }, [applyTemplateToCanvas, canLiveSyncCanvas, isCanvasBlank, previewEntry, tintMode]);

  const handleChangeTintMode = useCallback(
    (nextMode: TintMode) => {
      if (tintHex === null || nextMode === tintMode) return;
      setTintMode(nextMode);
      if (canLiveSyncCanvas && previewEntry) {
        applyTemplateToCanvas(previewEntry.template, tintHex, nextMode, {
          coalesceUndo: true,
        });
      } else {
        playSound('click');
      }
    },
    [applyTemplateToCanvas, canLiveSyncCanvas, previewEntry, tintHex, tintMode]
  );

  const handleToggleCustomPicker = useCallback(() => {
    const nextOpen = !showCustomPicker;
    setShowCustomPicker(nextOpen);
    if (nextOpen && !tintHex) {
      const seed =
        normalizeHexColor(customHexInput) || TEMPLATE_TINT_SWATCHES[0]?.hex || '#ff69b4';
      setTintHex(seed);
      setCustomHexInput(seed.toUpperCase());
      if (canLiveSyncCanvas && previewEntry) {
        applyTemplateToCanvas(previewEntry.template, seed, tintMode, {
          coalesceUndo: true,
        });
        return;
      }
    }
    playSound('click');
  }, [
    applyTemplateToCanvas,
    canLiveSyncCanvas,
    customHexInput,
    previewEntry,
    showCustomPicker,
    tintHex,
    tintMode,
  ]);

  const handleCustomPickerChange = useCallback(
    (hex: string) => {
      const norm = normalizeHexColor(hex);
      if (!norm) return;
      setTintHex(norm);
      setCustomHexInput(norm.toUpperCase());
      if (canLiveSyncCanvas && previewEntry) {
        applyTemplateToCanvas(previewEntry.template, norm, tintMode, {
          coalesceUndo: true,
          silent: true,
        });
      }
    },
    [applyTemplateToCanvas, canLiveSyncCanvas, previewEntry, tintMode]
  );

  const handleHexInputChange = useCallback(
    (raw: string) => {
      const cleaned = raw.replace(/[^#0-9a-fA-F]/g, '').slice(0, 7);
      const formatted = cleaned.startsWith('#') ? cleaned : cleaned ? `#${cleaned}` : '';
      setCustomHexInput(formatted.toUpperCase());
      const norm = normalizeHexColor(formatted);
      if (norm) {
        setTintHex(norm);
        if (canLiveSyncCanvas && previewEntry) {
          applyTemplateToCanvas(previewEntry.template, norm, tintMode, {
            coalesceUndo: true,
            silent: true,
          });
        }
      }
    },
    [applyTemplateToCanvas, canLiveSyncCanvas, previewEntry, tintMode]
  );

  const commitHexInputOnBlur = useCallback(() => {
    const norm = normalizeHexColor(customHexInput);
    if (norm) {
      setCustomHexInput(norm.toUpperCase());
      if (norm !== tintHex) {
        setTintHex(norm);
        if (canLiveSyncCanvas && previewEntry) {
          applyTemplateToCanvas(previewEntry.template, norm, tintMode, {
            coalesceUndo: true,
            silent: true,
          });
        }
      }
    } else {
      const fallback = (tintHex || TEMPLATE_TINT_SWATCHES[0]?.hex || '#ff69b4').toUpperCase();
      setCustomHexInput(fallback);
    }
  }, [applyTemplateToCanvas, canLiveSyncCanvas, customHexInput, previewEntry, tintHex, tintMode]);

  const handleSelectBlankClick = useCallback(() => {
    lastAppliedPixelsRef.current = null;
    onSelectBlank();
  }, [onSelectBlank]);

  const isCustomHexInvalid =
    customHexInput.trim().length > 0 && normalizeHexColor(customHexInput) === null;

  const customPickerColor =
    tintHex || normalizeHexColor(customHexInput) || TEMPLATE_TINT_SWATCHES[0]?.hex || '#ff69b4';

  const tintColorLabel = useMemo(() => {
    if (!tintHex) return 'Original Colors';
    if (activeSwatch) return activeSwatch.name;
    const described = describeTintColor(tintHex);
    return described ? `${described} (${tintHex.toUpperCase()})` : `Custom ${tintHex.toUpperCase()}`;
  }, [activeSwatch, tintHex]);

  const previewDisplayName = useMemo(() => {
    if (!previewEntry) return '';
    return formatTintedTemplateName(previewEntry.template.name, tintHex);
  }, [previewEntry, tintHex]);

  return (
    <div
      className="mc-panel-dark"
      style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '7px' }}
    >
      {/* Header: Title, Template Count, Blank Canvas shortcut & Expand Toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#f4f4f4',
              letterSpacing: '0.5px',
            }}
          >
            🧱 MINECRAFT TEMPLATES
          </span>
          <span
            className="mc-badge"
            style={{
              fontSize: '9px',
              padding: '2px 6px',
              backgroundColor: '#1b2630',
              color: '#8ce8ff',
              border: '1px solid #3c697a',
              textTransform: 'none',
            }}
          >
            {templateFilter === 'all'
              ? `${catalogPreviews.length} items`
              : `${filteredTemplates.length} of ${catalogPreviews.length}`}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleSelectBlankClick}
            className={`mc-btn cf-tint-mini-btn ${isCanvasBlank ? 'mc-btn-green' : ''}`}
            aria-pressed={isCanvasBlank}
            title="Start from a blank 16x16 canvas"
          >
            <span aria-hidden="true">✨</span>
            <span>Blank Canvas</span>
          </button>

          {filteredTemplates.length > 10 && (
            <button
              type="button"
              onClick={() => {
                setTemplatesExpanded((prev) => !prev);
                playSound('click');
              }}
              className="mc-btn cf-tint-mini-btn"
              aria-expanded={templatesExpanded}
              title={templatesExpanded ? 'Collapse template tray' : 'Show all templates at once'}
            >
              <span>{templatesExpanded ? '▲ Compact' : '▼ Show All'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="cf-template-tabs" role="tablist" aria-label="Filter templates by category">
        {TEMPLATE_FILTERS.map((tab) => {
          const active = templateFilter === tab.id;
          const count = templateFilterCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTemplateFilter(tab.id);
                playSound('click');
              }}
              className={`mc-btn cf-template-tab ${active ? 'mc-btn-gold' : ''}`}
            >
              <span aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
              <span className="cf-tpl-count">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Live Preview & Template Color/Tint Workbench */}
      {previewEntry && previewTinted && (
        <div
          className="cf-tint-workbench"
          role="region"
          aria-label="Template preview and color tint controls"
        >
          {/* Left: Crisp 64x64 Live Preview + Live Status / Apply CTA */}
          <div className="cf-tint-preview-card">
            <div
              className="mc-slot cf-tint-preview-slot"
              title={`Live preview: ${previewDisplayName} (${tintColorLabel})`}
            >
              <img
                src={previewTinted.dataUrl}
                alt={`${previewDisplayName} preview (${tintColorLabel})`}
                className="mc-pixelated"
                style={{ width: '64px', height: '64px', objectFit: 'contain' }}
              />
              {tintHex && (
                <div
                  className="cf-tint-orig-pip"
                  title={`Original ${previewEntry.template.name}`}
                >
                  <img
                    src={previewEntry.dataUrl}
                    alt=""
                    aria-hidden="true"
                    className="mc-pixelated"
                    style={{ width: '16px', height: '16px', objectFit: 'contain' }}
                  />
                </div>
              )}
            </div>

            <div className="cf-tint-preview-meta">
              <div className="cf-tint-preview-name">{previewDisplayName}</div>
              <div className="cf-tint-chip" aria-live="polite">
                {tintHex ? (
                  <span
                    className="cf-tint-chip-dot"
                    style={{ backgroundColor: tintHex }}
                    aria-hidden="true"
                  />
                ) : (
                  <span aria-hidden="true">✦</span>
                )}
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tintColorLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleApplyPreview(previewEntry.template)}
                className={`mc-btn cf-tint-apply-btn ${
                  isPreviewOnCanvas ? 'cf-tint-apply-live' : 'mc-btn-green'
                }`}
                aria-label={
                  isPreviewOnCanvas
                    ? `${previewDisplayName} is live on canvas`
                    : `Apply ${previewDisplayName} to canvas`
                }
              >
                <span aria-hidden="true">{isPreviewOnCanvas ? '✓' : '⬇'}</span>
                <span>{isPreviewOnCanvas ? 'Live on Canvas' : 'Apply to Canvas'}</span>
              </button>
            </div>
          </div>

          {/* Right: Dye Swatches, Original Reset, Smart/Full Segmented Mode & Custom Picker */}
          <div className="cf-tint-controls">
            <div className="cf-tint-header">
              <span className="cf-tint-title">🎨 TEMPLATE COLOR / TINT</span>
              <div className="cf-tint-actions">
                <button
                  type="button"
                  onClick={handleResetTint}
                  className={`mc-btn cf-tint-mini-btn ${tintHex === null ? 'mc-btn-gold' : ''}`}
                  aria-pressed={tintHex === null}
                  title="Use original Minecraft template colors (no tint)"
                >
                  <span aria-hidden="true">↺</span>
                  <span>Original</span>
                </button>

                <div
                  className="cf-tint-segmented"
                  role="radiogroup"
                  aria-label="Template tint detail mode"
                  data-disabled={tintHex === null ? 'true' : undefined}
                  title={
                    tintHex === null
                      ? 'Pick a tint color first to switch between Keep Details and Tint All'
                      : 'Choose whether to preserve handles, glass, stems & eyes or tint every pixel'
                  }
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={tintMode === 'smart'}
                    data-mode="smart"
                    disabled={tintHex === null}
                    onClick={() => handleChangeTintMode('smart')}
                    className="cf-tint-seg-btn"
                    title="Smart Tint: preserves wooden handles, glass, stems & eyes"
                  >
                    <span aria-hidden="true">🪵</span>
                    <span>Keep Details</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={tintMode === 'full'}
                    data-mode="full"
                    disabled={tintHex === null}
                    onClick={() => handleChangeTintMode('full')}
                    className="cf-tint-seg-btn"
                    title="Full Tint: recolors every pixel uniformly"
                  >
                    <span aria-hidden="true">🎨</span>
                    <span>Tint All</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleCustomPicker}
                  className={`mc-btn cf-tint-mini-btn ${
                    showCustomPicker || (tintHex !== null && !activeSwatch) ? 'mc-btn-gold' : ''
                  }`}
                  aria-expanded={showCustomPicker}
                  title="Pick any custom hex tint color"
                >
                  <span
                    className="cf-tint-chip-dot"
                    style={{ backgroundColor: customPickerColor }}
                    aria-hidden="true"
                  />
                  <span>Custom</span>
                </button>
              </div>
            </div>

            {/* 12 Curated Minecraft Dye Swatches */}
            <div
              className="cf-tint-swatches"
              role="group"
              aria-label="Template tint color swatches"
            >
              {TEMPLATE_TINT_SWATCHES.map((swatch) => {
                const isSelected =
                  tintHex !== null && tintHex.toLowerCase() === swatch.hex.toLowerCase();
                const checkColor = isLightHex(swatch.hex) ? '#14141c' : '#ffffff';
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => handlePickSwatch(swatch)}
                    className="cf-tint-swatch"
                    data-tint-swatch={swatch.id}
                    aria-label={`Tint ${swatch.name} (${swatch.hex.toUpperCase()})`}
                    aria-pressed={isSelected}
                    title={`${swatch.name} (${swatch.hex.toUpperCase()})`}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {isSelected && (
                      <span
                        className="cf-tint-swatch-check"
                        aria-hidden="true"
                        style={{
                          color: checkColor,
                          textShadow:
                            checkColor === '#ffffff'
                              ? '1px 1px 0 rgba(0,0,0,0.85)'
                              : '1px 1px 0 rgba(255,255,255,0.4)',
                        }}
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Collapsible Custom Color Picker + Hex Input */}
            {showCustomPicker && (
              <div className="cf-tint-custom-drawer">
                <InlineColorPicker
                  color={customPickerColor}
                  svHeight={92}
                  onChange={handleCustomPickerChange}
                />
                <div className="cf-tint-hex-row">
                  <label
                    htmlFor="cf-template-tint-hex"
                    style={{ fontSize: '10px', color: '#cfd0e4', whiteSpace: 'nowrap' }}
                  >
                    HEX:
                  </label>
                  <span
                    className="cf-tint-chip-dot"
                    style={{
                      width: '22px',
                      height: '22px',
                      backgroundColor: customPickerColor,
                    }}
                    aria-hidden="true"
                  />
                  <input
                    id="cf-template-tint-hex"
                    type="text"
                    value={customHexInput}
                    onChange={(e) => handleHexInputChange(e.target.value)}
                    onBlur={commitHexInputOnBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitHexInputOnBlur();
                      }
                    }}
                    className="mc-input cf-tint-hex-input"
                    placeholder="#FF69B4"
                    maxLength={7}
                    spellCheck={false}
                    aria-label="Custom tint hex color"
                    aria-invalid={isCustomHexInvalid}
                    style={isCustomHexInvalid ? { borderColor: '#ff6b6b' } : undefined}
                  />
                </div>
              </div>
            )}

            <div className="cf-tint-hint">
              {canLiveSyncCanvas ? (
                <>
                  Live sync ON — click any template or tint color to update the canvas instantly
                  (1 Undo step).
                </>
              ) : (
                <>
                  Custom canvas edits protected — click{' '}
                  <strong style={{ color: '#9cf284' }}>Apply to Canvas</strong> (or double-click a
                  template) to replace.
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recessed Minecraft Inventory Grid */}
      <div
        className="cf-template-tray-wrap"
        data-scrollable={!templatesExpanded && filteredTemplates.length > 10 ? 'true' : undefined}
      >
        <div
          className={`cf-template-tray ${
            templatesExpanded ? 'cf-template-tray-expanded' : ''
          }`}
          role="region"
          aria-label="Template grid"
        >
          {filteredTemplates.map(({ template, dataUrl }) => {
            const isOnCanvas = activeCanvasTemplateId === template.id;
            const isPreviewed = previewEntry?.template.id === template.id;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => handleTileClick(template)}
                onDoubleClick={() => handleTileDoubleClick(template)}
                className="mc-slot cf-template-tile"
                data-active={isOnCanvas ? 'true' : undefined}
                data-preview={isPreviewed ? 'true' : undefined}
                aria-pressed={isPreviewed}
                title={
                  canLiveSyncCanvas
                    ? `Load ${template.name} (${template.category})`
                    : `Preview ${template.name} (${template.category}) — double-click to apply`
                }
              >
                <div className="cf-template-sprite-stage">
                  <img
                    src={dataUrl}
                    alt=""
                    aria-hidden="true"
                    className="mc-pixelated"
                    style={{
                      width: '48px',
                      height: '48px',
                      objectFit: 'contain',
                    }}
                  />
                  {isOnCanvas && (
                    <span className="cf-template-canvas-pip" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </div>
                <span className="cf-template-label">{template.name}</span>
              </button>
            );
          })}

          {filteredTemplates.length === 0 && (
            <div
              style={{
                gridColumn: '1 / -1',
                padding: '16px 8px',
                textAlign: 'center',
                fontSize: '11px',
                color: '#9e9eb4',
              }}
            >
              No templates in this category yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TemplatePicker;
