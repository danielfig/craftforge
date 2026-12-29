import { ItemCategory } from '../../types';

export interface ItemTemplate {
  id: string;
  name: string;
  category: ItemCategory;
  pixels: string[]; // 256 entries (16x16), '' for transparent or '#rrggbb'
}

export interface ColorPalette {
  name: string;
  colors: string[];
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function normalizePixelColor(color: string, context: string): string {
  if (!color) return '';
  if (!HEX_COLOR_RE.test(color)) {
    throw new Error(`Invalid pixel color "${color}" in ${context}; expected "" or "#rrggbb".`);
  }
  return color.toLowerCase();
}

/**
 * Parses a 16x16 ASCII sprite grid and symbol-to-hex palette into a 256-entry pixel array.
 * '.' and ' ' default to transparent ('') unless explicitly mapped in `palette`.
 * Throws if grid dimensions are not 16x16 or if an unmapped symbol or invalid hex color is found.
 */
export function parseSprite(
  rows: readonly string[],
  palette: Record<string, string>
): string[] {
  if (rows.length !== 16) {
    throw new Error(`parseSprite expected 16 rows, got ${rows.length}.`);
  }

  const normalizedPalette: Record<string, string> = {};
  for (const [symbol, hex] of Object.entries(palette)) {
    normalizedPalette[symbol] = normalizePixelColor(hex, `palette["${symbol}"]`);
  }

  const pixels: string[] = new Array(256).fill('');
  for (let y = 0; y < 16; y++) {
    const row = rows[y];
    if (row.length !== 16) {
      throw new Error(`parseSprite row ${y} expected length 16, got ${row.length}.`);
    }
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (ch in normalizedPalette) {
        pixels[y * 16 + x] = normalizedPalette[ch];
      } else if (ch === '.' || ch === ' ') {
        pixels[y * 16 + x] = '';
      } else {
        throw new Error(`parseSprite unknown symbol "${ch}" at (${x}, ${y}).`);
      }
    }
  }

  return pixels;
}
