import React, { useMemo, useState } from 'react';
import { ITEM_TEMPLATES, ItemTemplate } from '../assets/templates';
import { renderPixelsToDataUrl } from '../assets/textures';
import { playSound } from '../utils/sounds';

export interface TemplatePickerProps {
  displayPixels: string[];
  onSelectTemplate: (template: ItemTemplate) => void;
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

export const TemplatePicker: React.FC<TemplatePickerProps> = ({
  displayPixels,
  onSelectTemplate,
  onSelectBlank,
}) => {
  const [templateFilter, setTemplateFilter] = useState<TemplateFilterId>('all');
  const [templatesExpanded, setTemplatesExpanded] = useState<boolean>(false);

  // Pre-render exact 3x integer-scaled (48x48) template thumbnails once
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

  const filteredTemplates = useMemo(
    () => catalogPreviews.filter(({ template }) => activeFilterDef.matches(template)),
    [activeFilterDef, catalogPreviews]
  );

  const isCanvasBlank = useMemo(() => !displayPixels.some(Boolean), [displayPixels]);

  // Single-source-of-truth active template derived from current canvas pixels
  const activeTemplateId = useMemo(() => {
    if (isCanvasBlank) return null;
    for (const { template } of catalogPreviews) {
      if (pixelsMatchTemplate(displayPixels, template.pixels)) {
        return template.id;
      }
    }
    return null;
  }, [catalogPreviews, displayPixels, isCanvasBlank]);

  return (
    <div
      className="mc-panel-dark"
      style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}
    >
      <style>{`
        .cf-template-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          align-items: center;
        }
        .cf-template-tab {
          min-height: 34px;
          padding: 3px 8px;
          font-size: 10px;
          line-height: 1.15;
          gap: 5px;
          white-space: nowrap;
        }
        .cf-tpl-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 18px;
          padding: 1px 4px;
          font-size: 9px;
          line-height: 1.1;
          background: rgba(0, 0, 0, 0.38);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #e4e4f2;
        }
        .cf-template-tray {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
          gap: 6px;
          padding: 6px;
          background: #17171f;
          border: 2px solid #0d0d13;
          box-shadow: inset 2px 2px 0 #0b0b10, inset -2px -2px 0 #343445;
          max-height: 232px;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-width: thin;
          scrollbar-color: #65657a #14141b;
        }
        .cf-template-tray.cf-template-tray-expanded {
          max-height: none;
          overflow-y: visible;
        }
        .cf-template-tray::-webkit-scrollbar {
          width: 8px;
        }
        .cf-template-tray::-webkit-scrollbar-track {
          background: #14141b;
        }
        .cf-template-tray::-webkit-scrollbar-thumb {
          background: #65657a;
          border: 1px solid #8a8aa3;
        }
        .cf-template-tile {
          width: 100%;
          min-height: 90px;
          padding: 5px 4px 5px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
          gap: 4px;
          cursor: pointer;
        }
        .cf-template-tile[data-active='true'] {
          background-color: #2f5e27;
          box-shadow:
            inset 3px 3px 0 0 #4d8f3d,
            inset -3px -3px 0 0 #1b3a16,
            0 0 0 2px #80ff20;
        }
        .cf-template-tile[data-active='true']:hover {
          background-color: #3a7330;
        }
        .cf-template-sprite-stage {
          width: 54px;
          height: 54px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(18, 18, 26, 0.45);
          border: 1px solid rgba(0, 0, 0, 0.4);
          flex-shrink: 0;
        }
        .cf-template-label {
          font-size: 9.5px;
          color: #ffffff;
          text-shadow: 1px 1px 0 #000;
          text-align: center;
          line-height: 1.15;
          width: 100%;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          word-break: break-word;
        }
        .cf-template-tile[data-active='true'] .cf-template-label {
          color: #ffffff;
          font-weight: 700;
          text-shadow: 1px 1px 0 #0a1f08, 0 0 3px rgba(0, 0, 0, 0.75);
        }
        @media (min-width: 900px) {
          .cf-template-tray {
            grid-template-columns: repeat(auto-fill, minmax(82px, 1fr));
          }
        }
      `}</style>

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
              fontSize: '9.5px',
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
            onClick={onSelectBlank}
            className={`mc-btn ${isCanvasBlank ? 'mc-btn-green' : ''}`}
            aria-pressed={isCanvasBlank}
            style={{
              minHeight: '32px',
              padding: '2px 8px',
              fontSize: '10px',
              gap: '4px',
            }}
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
              className="mc-btn"
              style={{
                minHeight: '32px',
                padding: '2px 8px',
                fontSize: '10px',
                gap: '4px',
              }}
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
              <span
                className="cf-tpl-count"
                style={
                  active
                    ? { color: '#fff8c4', borderColor: 'rgba(255, 240, 140, 0.4)' }
                    : undefined
                }
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Recessed Minecraft Inventory Grid */}
      <div
        className={`cf-template-tray ${
          templatesExpanded ? 'cf-template-tray-expanded' : ''
        }`}
        role="region"
        aria-label="Template grid"
      >
        {filteredTemplates.map(({ template, dataUrl }) => {
          const isSelected = activeTemplateId === template.id;
          return (
            <button
              key={template.id}
              type="button"
              onClick={() => onSelectTemplate(template)}
              className="mc-slot cf-template-tile"
              data-active={isSelected ? 'true' : undefined}
              aria-pressed={isSelected}
              title={`Load ${template.name} (${template.category})`}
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
  );
};

export default TemplatePicker;
