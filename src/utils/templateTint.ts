import type { ItemTemplate } from '../assets/templates/types';

export interface TintSwatch {
  id: string;
  name: string;
  hex: string;
}

export type TintMode = 'smart' | 'full';

export interface TintOptions {
  /**
   * Recoloring mode:
   * - 'smart' (default): Recolors the primary material (blade, head, armor, gem, liquid, flame,
   *   clock frame, etc.) while preserving natural secondary structural details such as wooden tool
   *   handles, bowstrings, fishing line/hook, shears grips, bucket metal, potion/bottle cork & glass,
   *   clock dial, totem eyes, carrot leaves, apple stems, compass needle, eye pupil, and TNT banner.
   * - 'full': Recolors every non-transparent pixel uniformly toward the target color while
   *   preserving pixel-art shading, highlights, and crisp outlines.
   */
  mode?: TintMode;

  /**
   * Tint blend strength in [0, 1]. Default: 1.
   * Values between 0 and 1 smoothly interpolate in perceptual OKLab space between the
   * original pixel color and the tinted pixel color.
   */
  strength?: number;

  /**
   * Optional template identifier (e.g. template.id) for fine-tuned smart structural hints.
   * Pure pixel heuristics still apply automatically when omitted.
   */
  templateId?: string;
}

/**
 * Curated Minecraft-inspired tint swatches for CraftForge templates.
 * Always lowercase '#rrggbb' values tuned for crisp 16x16 pixel-art shading.
 */
export const TEMPLATE_TINT_SWATCHES: readonly TintSwatch[] = [
  { id: 'sakura-pink', name: 'Sakura Pink', hex: '#ff69b4' },
  { id: 'rose-magenta', name: 'Rose Magenta', hex: '#e83892' },
  { id: 'ruby-red', name: 'Ruby Red', hex: '#e62e3d' },
  { id: 'flame-orange', name: 'Flame Orange', hex: '#ff7a1a' },
  { id: 'sun-gold', name: 'Sun Gold', hex: '#f5c527' },
  { id: 'slime-lime', name: 'Slime Lime', hex: '#6ae62e' },
  { id: 'emerald-green', name: 'Emerald Green', hex: '#1fc763' },
  { id: 'diamond-cyan', name: 'Diamond Cyan', hex: '#2ee6d6' },
  { id: 'cobalt-blue', name: 'Cobalt Blue', hex: '#2d7ff9' },
  { id: 'amethyst-purple', name: 'Amethyst', hex: '#9d4edd' },
  { id: 'pearl-white', name: 'Pearl White', hex: '#eef3f8' },
  { id: 'obsidian-shadow', name: 'Obsidian', hex: '#362b47' },
] as const;

interface Oklab {
  L: number;
  a: number;
  b: number;
}

interface Oklch {
  L: number;
  C: number;
  H: number; // degrees in [0, 360)
}

interface PixelRecord {
  index: number;
  x: number;
  y: number;
  hex: string;
  lab: Oklab;
  lch: Oklch;
}

type PixelRole =
  | 'primary'
  | 'preserve'
  | 'soft-glass'
  | 'soft-metal'
  | 'soft-paper'
  | 'soft-ink'
  | 'dark-pupil'
  | 'flame';

const HEX6_RE = /^#?[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#?[0-9a-fA-F]{3}$/;

const LEADING_MATERIAL_RE =
  /^(Diamond|Iron|Golden|Gold|Stone|Wooden|Wood|Netherite|Emerald|Copper|Leather)\s+(.+)$/i;

// Vanilla Minecraft oak stick/handle palette shared across sword, pickaxe, axe, shovel, hoe, arrow, spear.
const OAK_HANDLE_HEXES = new Set<string>([
  '#281e0b',
  '#493615',
  '#684e1e',
  '#896727',
]);

// Vanilla Minecraft spear lower leather/copper grip wrap palette.
const SPEAR_GRIP_HEXES = new Set<string>([
  '#411805',
  '#67290b',
  '#a34b22',
  '#ba5f34',
]);

const BOW_STRING_HEXES = new Set<string>([
  '#444444',
  '#6b6b6b',
  '#6d6d6d',
  '#969696',
  '#979797',
]);

const FISHING_LINE_HEXES = new Set<string>([
  '#353535',
  '#444444',
  '#646464',
  '#747474',
  '#969696',
  '#b4b3b3',
  '#ffffff',
]);

const SHEARS_HANDLE_HEXES = new Set<string>([
  '#5c2d1f',
  '#6f352b',
  '#8b4336',
  '#a64f3f',
]);

const BUCKET_WATER_HEXES = new Set<string>([
  '#234fcc',
  '#2e58d3',
  '#345fda',
  '#446fe9',
  '#5a82f3',
]);

const CLOCK_DIAL_HEXES = new Set<string>([
  '#3a53ac',
  '#4968d8',
  '#ffff00',
  '#cccc00',
  '#181616',
]);

const POTION_GLASS_HEXES = new Set<string>([
  '#5d8fc2',
  '#8badd0',
  '#b3cfec',
  '#d4e5f7',
]);

const POTION_CORK_HEXES = new Set<string>([
  '#973716',
  '#a94725',
  '#d46d49',
  '#ccafa5',
]);

const XP_BOTTLE_RIM_HEXES = new Set<string>([
  '#d8e45a',
  '#f5ff8f',
  '#d0e45a',
]);

const XP_BOTTLE_CORK_HEXES = new Set<string>(['#513c03', '#2d2102']);

const APPLE_STEM_HEXES = new Set<string>([
  '#752802',
  '#542409',
  '#7e370e',
  '#b26411',
]);

const CARROT_LEAF_HEXES = new Set<string>([
  '#573d06',
  '#715008',
  '#532906',
]);

const TOTEM_EYE_HEXES = new Set<string>(['#41e67f', '#00bb46']);

const TORCH_FLAME_HEXES = new Set<string>([
  '#ff8f00',
  '#ffd800',
  '#ffff97',
  '#ffffff',
]);

const TORCH_WOOD_HEXES = new Set<string>([
  '#9f7f50',
  '#55452e',
  '#6d5736',
  '#957546',
  '#372a17',
  '#3b2e1b',
  '#3d301d',
  '#423522',
]);

const SWATCH_NAME_BY_HEX = new Map<string, string>(
  TEMPLATE_TINT_SWATCHES.map((s) => [s.hex.toLowerCase(), s.name])
);

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrapHue(h: number): number {
  const m = h % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * Normalizes a CSS hex color ('#rgb', 'rgb', '#rrggbb', 'rrggbb') to lowercase '#rrggbb'.
 * Returns null if the input is empty or invalid.
 */
export function normalizeHexColor(hex: string | null | undefined): string | null {
  if (!hex || typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (HEX6_RE.test(trimmed)) {
    const body = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
    return `#${body.toLowerCase()}`;
  }
  if (HEX3_RE.test(trimmed)) {
    const body = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
    const expanded = `${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`;
    return `#${expanded.toLowerCase()}`;
  }
  return null;
}

/**
 * Returns true if the input string represents a valid 3- or 6-digit hex color.
 */
export function isValidHexColor(hex: string | null | undefined): boolean {
  return normalizeHexColor(hex) !== null;
}

/**
 * Returns true if the pixel grid contains at least one valid non-transparent pixel.
 */
export function isTintable(pixels: readonly string[]): boolean {
  for (let i = 0; i < pixels.length; i++) {
    if (normalizeHexColor(pixels[i]) !== null) {
      return true;
    }
  }
  return false;
}

// --- Perceptual OKLab / OKLCH Color Space Conversions ---

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const clamped = clamp(c, 0, 1);
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function hexToLinearRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

function linearRgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.round(clamp(linearToSrgb(v), 0, 1) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function hexToOklab(hex: string): Oklab {
  const [r, g, b] = hexToLinearRgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function oklabToLinearRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function oklabToOklch(lab: Oklab): Oklch {
  const C = Math.hypot(lab.a, lab.b);
  const H = C < 1e-6 ? 0 : wrapHue((Math.atan2(lab.b, lab.a) * 180) / Math.PI);
  return { L: lab.L, C, H };
}

function isLinearRgbInGamut(r: number, g: number, b: number): boolean {
  const eps = 1e-5;
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

/**
 * Converts OKLCH to an in-gamut OKLab coordinate by binary-searching the maximum
 * chroma at exact perceptual lightness L and hue H when out of sRGB gamut.
 */
function oklchToGamutOklab(L: number, C: number, H: number): Oklab {
  const clampedL = clamp(L, 0, 1);
  const clampedC = Math.max(0, C);
  if (clampedL <= 0.001 || clampedL >= 0.999 || clampedC <= 1e-5) {
    return { L: clampedL, a: 0, b: 0 };
  }

  const rad = (wrapHue(H) * Math.PI) / 180;
  const cosH = Math.cos(rad);
  const sinH = Math.sin(rad);

  const aFull = clampedC * cosH;
  const bFull = clampedC * sinH;
  const [r0, g0, b0] = oklabToLinearRgb(clampedL, aFull, bFull);
  if (isLinearRgbInGamut(r0, g0, b0)) {
    return { L: clampedL, a: aFull, b: bFull };
  }

  let lo = 0;
  let hi = clampedC;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    const [r, g, b] = oklabToLinearRgb(clampedL, mid * cosH, mid * sinH);
    if (isLinearRgbInGamut(r, g, b)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return { L: clampedL, a: lo * cosH, b: lo * sinH };
}

function oklabToHex(lab: Oklab): string {
  const [r, g, b] = oklabToLinearRgb(clamp(lab.L, 0, 1), lab.a, lab.b);
  return linearRgbToHex(r, g, b);
}

// --- Human-Readable Tint Naming ---

/**
 * Returns a clean human-readable color name for any valid hex:
 * - Preset match in TEMPLATE_TINT_SWATCHES -> swatch name (e.g. 'Sakura Pink', 'Obsidian')
 * - Custom hex -> perceptual name (e.g. 'Pastel Pink', 'Hot Pink', 'Bright Yellow',
 *   'Deep Purple', 'Pure White', 'Obsidian Black')
 * Returns '' if invalid or empty.
 */
export function describeTintColor(hex: string | null | undefined): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return '';

  const exactSwatch = SWATCH_NAME_BY_HEX.get(normalized);
  if (exactSwatch) return exactSwatch;

  const { L, C, H } = oklabToOklch(hexToOklab(normalized));

  // Achromatic / near-neutral colors
  if (C < 0.024) {
    if (L >= 0.96) return 'Pure White';
    if (L >= 0.84) return 'Pearl White';
    if (L >= 0.65) return 'Silver';
    if (L >= 0.42) return 'Slate Gray';
    if (L >= 0.22) return 'Charcoal';
    return 'Obsidian Black';
  }

  // Chromatic colors classified by perceptual OKLCH hue, lightness, and chroma
  const isPastel = L >= 0.8 && C < 0.14;
  const isDark = L <= 0.4;
  const isVivid = C >= 0.18;

  // Special-case well-known pink & rose sectors (OKLCH H ~ 335..360 and 0..16)
  if (H >= 338 || H < 14) {
    if (isPastel) return 'Pastel Pink';
    if (isDark) return 'Berry';
    if (H >= 344 || (H < 10 && L >= 0.66)) {
      if (isVivid && L >= 0.56 && L <= 0.72) return 'Hot Pink';
      if (L >= 0.7) return 'Pink';
      return 'Rose';
    }
    if (H >= 338) return isVivid ? 'Magenta' : 'Rose';
    return isVivid ? 'Crimson' : 'Coral';
  }

  if (H >= 14 && H < 36) {
    if (isPastel) return 'Blush';
    if (isDark) return 'Dark Red';
    if (L >= 0.72) return 'Coral';
    return isVivid ? 'Crimson' : 'Red';
  }

  if (H >= 36 && H < 68) {
    if (isPastel) return 'Peach';
    if (isDark) return 'Bronze';
    if (H >= 56 && L >= 0.7) return 'Amber';
    return 'Orange';
  }

  if (H >= 68 && H < 118) {
    if (isPastel) return 'Cream Yellow';
    if (isDark) return 'Dark Gold';
    if (H < 92) return 'Gold';
    return L >= 0.88 && isVivid ? 'Bright Yellow' : 'Yellow';
  }

  if (H >= 118 && H < 150) {
    if (isPastel) return 'Mint';
    if (isDark) return 'Forest Green';
    return H < 138 ? 'Lime' : 'Green';
  }

  if (H >= 150 && H < 180) {
    if (isPastel) return 'Seafoam';
    if (isDark) return 'Deep Emerald';
    return 'Emerald';
  }

  if (H >= 180 && H < 218) {
    if (isPastel) return 'Ice Cyan';
    if (isDark) return 'Deep Teal';
    if (H >= 198 && L >= 0.75) return isVivid ? 'Electric Cyan' : 'Aqua';
    return H < 194 ? 'Teal' : 'Cyan';
  }

  if (H >= 218 && H < 252) {
    if (isPastel) return 'Baby Blue';
    if (isDark) return 'Navy Blue';
    return L >= 0.7 ? 'Sky Blue' : 'Azure';
  }

  if (H >= 252 && H < 280) {
    if (isPastel) return 'Periwinkle';
    if (isDark) return 'Midnight Blue';
    return H >= 270 ? 'Indigo' : 'Blue';
  }

  if (H >= 280 && H < 316) {
    if (isPastel) return 'Lavender';
    if (isDark) return 'Deep Purple';
    return isVivid ? 'Violet' : 'Purple';
  }

  // 316..338: orchid / magenta
  if (isPastel) return 'Orchid Pink';
  if (isDark) return 'Plum';
  return 'Magenta';
}

/**
 * Formats a clean display name for a tinted template:
 * - If tintHex is null/empty/invalid, returns templateName unchanged.
 * - Uses describeTintColor(tintHex) for both preset swatches and custom hex colors.
 * - Strips redundant leading material adjectives ('Diamond', 'Iron', 'Golden', 'Gold',
 *   'Stone', 'Wooden', 'Wood', 'Netherite', 'Emerald', 'Copper', 'Leather') when a noun
 *   remains (e.g. 'Diamond Sword' -> 'Sakura Pink Sword', 'Golden Apple' -> 'Sakura Pink Apple'),
 *   while preserving single-word material items ('Diamond' -> 'Sakura Pink Diamond').
 */
export function formatTintedTemplateName(
  templateName: string,
  tintHex: string | null | undefined
): string {
  const trimmedName = templateName.trim();
  if (!trimmedName) return '';
  const colorLabel = describeTintColor(tintHex);
  if (!colorLabel) return trimmedName;

  const match = LEADING_MATERIAL_RE.exec(trimmedName);
  const baseName = match ? match[2].trim() : trimmedName;
  return `${colorLabel} ${baseName}`;
}

// --- Shading Curve, Hue Shifting & Ramp Generation ---

/**
 * Computes the anchor primary-body lightness from the user's target lightness.
 * Tracks mid/vivid colors closely while lifting pure black (so shadow silhouettes keep
 * clear internal bevels like Obsidian/Netherite) and capping pure white (so highlights
 * never blow out into flat white).
 */
function computeBodyLightness(targetL: number): number {
  if (targetL < 0.34) {
    // Maps [0, 0.34] -> [0.30, 0.38] so #000000 renders as sculpted dark charcoal/obsidian
    const u = targetL / 0.34;
    return 0.3 + 0.08 * u;
  }
  if (targetL > 0.86) {
    // Maps [0.86, 1.0] -> [0.86, 0.90] so #ffffff keeps gleaming metallic shading
    const u = (targetL - 0.86) / 0.14;
    return 0.86 + 0.04 * u;
  }
  // Smoothly maps [0.34, 0.86] -> [0.38, 0.86]
  const u = (targetL - 0.34) / 0.52;
  return 0.38 + 0.48 * u;
}

/**
 * Computes subtle Minecraft/pixel-art hue shifting for deep shadows and bright highlights.
 * Pure yellows (#ffff00, H~110°) shift smoothly toward warm golden-amber in shadows so
 * mid-dark facets never turn muddy olive-green. Primary body midtones stay on exact targetH.
 */
function computePixelArtHue(targetH: number, targetC: number, t: number): number {
  if (targetC < 0.035) return targetH;

  const chromaScale = clamp((targetC - 0.035) / 0.1, 0, 1);

  // Special warm-amber shadow curve for yellows & golds (OKLCH H in [68°, 118°]):
  // Linear/gentle curve starting at t < 0.72 pulls mid-shadows out of muddy olive into warm gold.
  if (targetH >= 68 && targetH < 118) {
    if (t < 0.72) {
      const u = (0.72 - t) / 0.72;
      // Target deep shadow hue around warm amber-bronze (~60°); larger shift for higher-hue yellows like #ffff00 (110°)
      const targetShadowH = 60;
      const maxShift = targetShadowH - targetH; // -29° for Sun Gold (89°), -50° for Pure Yellow (110°)
      return wrapHue(targetH + maxShift * Math.pow(u, 1.15) * chromaScale);
    }
    if (t > 0.84) {
      const u = (t - 0.84) / 0.16;
      const hlShift = targetH > 100 ? -4 : 4;
      return wrapHue(targetH + hlShift * u * chromaScale);
    }
    return targetH;
  }

  let shadowShift = 0;
  let highlightShift = 0;

  if (targetH >= 40 && targetH < 68) {
    // Oranges: shift shadows toward deep crimson-rust, highlights toward warm gold
    shadowShift = -14;
    highlightShift = 10;
  } else if (targetH >= 118 && targetH < 170) {
    // Limes / Emeralds: cool shadows slightly toward deep forest-teal, warm highlights slightly
    shadowShift = 10;
    highlightShift = -6;
  } else if (targetH >= 170 && targetH < 265) {
    // Cyans / Blues: deepen shadows slightly toward navy/indigo, lighten highlights slightly cyanward
    shadowShift = 8;
    highlightShift = -5;
  } else if (targetH >= 265 && targetH < 325) {
    // Purples / Amethysts: deepen shadows toward royal indigo, warm highlights toward orchid
    shadowShift = -8;
    highlightShift = 8;
  } else {
    // Pinks / Magentas / Reds (325..360 and 0..40): deepen shadows toward rich berry/crimson
    shadowShift = -10;
    highlightShift = 6;
  }

  if (t < 0.55) {
    const u = (0.55 - t) / 0.55;
    return wrapHue(targetH + shadowShift * u * u * chromaScale);
  }
  if (t > 0.8) {
    const u = (t - 0.8) / 0.2;
    return wrapHue(targetH + highlightShift * u * chromaScale);
  }
  return targetH;
}

interface TargetRampProfile {
  targetLch: Oklch;
  darkL: number;
  bodyL: number;
  brightL: number;
}

function createTargetProfile(targetLch: Oklch, hasSpecularWhite: boolean): TargetRampProfile {
  const L_t = clamp(targetLch.L, 0, 1);
  const bodyL = computeBodyLightness(L_t);

  // Dark outline scales smoothly from crisp deep charcoal (0.14) for pure black up to iron-slate (0.33) for white
  const darkL = clamp(0.14 + Math.pow(L_t, 1.45) * 0.19, 0.13, Math.max(0.14, bodyL - 0.14));

  // Highlight pops crisply above bodyL even for pure black / obsidian targets
  const baseBright = clamp(0.6 + Math.pow(L_t, 0.65) * 0.39, bodyL + 0.12, 0.99);
  const brightL = hasSpecularWhite
    ? Math.min(1, baseBright + 0.03 * (1 - (1 - L_t) * 0.5))
    : baseBright;

  return { targetLch, darkL, bodyL, brightL };
}

/**
 * Evaluates the perceptual target color at normalized shading tone t in [0, 1].
 * t = 0 is deepest outline/shadow, t = anchorT is main body anchor, t = 1 is peak highlight.
 */
function sampleTargetRampOklab(
  profile: TargetRampProfile,
  t: number,
  anchorT = 0.68,
  isOriginalPitchBlack = false,
  isOriginalPureWhite = false
): Oklab {
  const clampedT = clamp(t, 0, 1);
  const safeAnchor = clamp(anchorT, 0.45, 0.86);

  let outL: number;
  if (clampedT <= safeAnchor) {
    const u = clampedT / safeAnchor;
    outL = lerp(profile.darkL, profile.bodyL, Math.pow(u, 0.92));
  } else {
    const u = (clampedT - safeAnchor) / (1 - safeAnchor);
    outL = lerp(profile.bodyL, profile.brightL, u);
  }

  // Keep pitch-black details (like Creeper eyes) pitch-dark even on light targets
  if (isOriginalPitchBlack) {
    outL = Math.min(outL, 0.08);
  }

  const { C: targetC, H: targetH } = profile.targetLch;
  let outC: number;

  if (targetC < 0.012) {
    // Achromatic / near-white / near-black target: stay crisp neutral with subtle tint cast
    outC = targetC * (1 - 0.5 * Math.abs(clampedT - 0.6));
  } else {
    // Chromatic target: rich colored outlines, jewel-vivid body up through anchorT, luminous pastel highlights
    const highlightStart = clamp(safeAnchor + 0.04, 0.6, 0.9);
    let chromaFactor: number;
    if (clampedT < 0.25) {
      // Deep outline / dark shadow: saturated dark hue, never dull gray
      chromaFactor = lerp(0.58, 0.98, clampedT / 0.25);
    } else if (clampedT <= highlightStart) {
      // Shaded body & primary body: peak vibrancy across shadows and main material fill
      const span = Math.max(0.1, highlightStart - 0.25);
      const midT = 0.25 + span * 0.45;
      const midDist = Math.abs(clampedT - midT) / (span * 0.55);
      chromaFactor = lerp(1.06, 0.98, clamp(midDist, 0, 1));
    } else {
      // Highlights: taper smoothly toward airy pastel / specular white
      const u = (clampedT - highlightStart) / Math.max(0.05, 1 - highlightStart);
      chromaFactor = lerp(0.98, 0.34, Math.pow(u, 1.35));
    }

    if (isOriginalPureWhite && clampedT >= 0.95) {
      chromaFactor = Math.min(chromaFactor, 0.24);
    }
    if (isOriginalPitchBlack) {
      chromaFactor *= 0.25;
    }

    outC = targetC * chromaFactor;
  }

  const outH = computePixelArtHue(targetH, targetC, clampedT);
  return oklchToGamutOklab(outL, outC, outH);
}

/**
 * Generates an N-step Minecraft-style shaded pixel-art color ramp (darkest outline to
 * brightest highlight) for any target hex color.
 */
export function buildTintRamp(targetHex: string, steps = 7): string[] {
  const normalized = normalizeHexColor(targetHex);
  if (!normalized) return [];
  const count = Math.max(2, Math.min(32, Math.round(steps)));
  const targetLch = oklabToOklch(hexToOklab(normalized));
  const profile = createTargetProfile(targetLch, true);

  const ramp: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.68 : i / (count - 1);
    const lab = sampleTargetRampOklab(profile, t, 0.68, false, i === count - 1);
    ramp.push(oklabToHex(lab));
  }
  return ramp;
}

// --- Smart Structural Detail Classification ---

function detectTntBanner(records: readonly PixelRecord[]): boolean {
  let bannerWhite = 0;
  let bannerDark = 0;
  let redSticks = 0;
  for (const rec of records) {
    if (rec.y >= 5 && rec.y <= 10) {
      if (rec.lch.L >= 0.72 && rec.lch.C < 0.035) bannerWhite++;
      else if (rec.lch.L <= 0.42) bannerDark++;
    } else if (rec.lch.C >= 0.1 && (rec.lch.H <= 50 || rec.lch.H >= 340)) {
      redSticks++;
    }
  }
  return bannerWhite >= 36 && bannerDark >= 16 && redSticks >= 100;
}

function classifySmartRoles(
  records: readonly PixelRecord[],
  templateId?: string
): Map<number, PixelRole> {
  const roles = new Map<number, PixelRole>();
  const totalOpaque = records.length;
  if (totalOpaque === 0) return roles;

  // Count structural palette signatures so heuristics work both WITH and WITHOUT templateId
  let oakCount = 0;
  let spearGripCount = 0;
  let warmWoodCount = 0;
  let nonOakChromaticCount = 0;
  let shearsHandleCount = 0;
  let bucketWaterCount = 0;
  let clockDialCount = 0;
  let potionGlassCount = 0;
  let potionCorkCount = 0;
  let xpRimCount = 0;
  let xpCorkCount = 0;
  let totemEyeCount = 0;
  let torchFlameCount = 0;
  let torchWoodCount = 0;
  let carrotLeafCount = 0;
  let appleStemCount = 0;
  let bowStringCount = 0;
  let fishingLineCount = 0;
  let hasCompassNeedle = false;
  let eyePupilCount = 0;

  for (const rec of records) {
    if (OAK_HANDLE_HEXES.has(rec.hex)) {
      oakCount++;
    } else if (SPEAR_GRIP_HEXES.has(rec.hex)) {
      spearGripCount++;
    } else if (rec.lch.C >= 0.04) {
      nonOakChromaticCount++;
    }
    if (rec.lch.C >= 0.03 && rec.lch.H >= 40 && rec.lch.H <= 85 && rec.lch.L <= 0.65) {
      warmWoodCount++;
    }
    if (SHEARS_HANDLE_HEXES.has(rec.hex)) shearsHandleCount++;
    if (BUCKET_WATER_HEXES.has(rec.hex)) bucketWaterCount++;
    if (CLOCK_DIAL_HEXES.has(rec.hex)) clockDialCount++;
    if (POTION_GLASS_HEXES.has(rec.hex)) potionGlassCount++;
    if (POTION_CORK_HEXES.has(rec.hex) && rec.y <= 5) potionCorkCount++;
    if (XP_BOTTLE_RIM_HEXES.has(rec.hex)) xpRimCount++;
    if (XP_BOTTLE_CORK_HEXES.has(rec.hex) && rec.y <= 5) xpCorkCount++;
    if (TOTEM_EYE_HEXES.has(rec.hex)) totemEyeCount++;
    if (TORCH_FLAME_HEXES.has(rec.hex) && rec.y <= 7) torchFlameCount++;
    if (TORCH_WOOD_HEXES.has(rec.hex) && rec.y >= 8) torchWoodCount++;
    if (CARROT_LEAF_HEXES.has(rec.hex) && rec.y <= 4) carrotLeafCount++;
    if (APPLE_STEM_HEXES.has(rec.hex) && rec.y <= 4 && rec.x >= 7 && rec.x <= 10) appleStemCount++;
    if (BOW_STRING_HEXES.has(rec.hex)) bowStringCount++;
    if (FISHING_LINE_HEXES.has(rec.hex)) fishingLineCount++;
    if (rec.hex === '#ff1414') hasCompassNeedle = true;
    if (rec.hex === '#1b2b10' && rec.x === 8 && rec.y >= 6 && rec.y <= 10) eyePupilCount++;
  }

  // 1. Torch: keep wooden stick natural brown, turn flame into vivid glowing target-colored fire
  const isTorch =
    templateId === 'torch' || (totalOpaque <= 28 && torchFlameCount >= 3 && torchWoodCount >= 12);
  if (isTorch) {
    for (const rec of records) {
      if (rec.y >= 8) {
        roles.set(rec.index, 'preserve');
      } else {
        roles.set(rec.index, 'flame');
      }
    }
    return roles;
  }

  // 2. Water Bucket: keep metallic iron bucket neutral (subtle reflection), tint liquid vividly
  const isWaterBucket =
    templateId === 'water-bucket' ||
    (bucketWaterCount >= 16 && totalOpaque - bucketWaterCount >= 60);
  if (isWaterBucket) {
    for (const rec of records) {
      if (!BUCKET_WATER_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'soft-metal');
      }
    }
    return roles;
  }

  // 3. Potion of Healing: preserve cork stopper, keep translucent tinted glass, tint liquid vividly
  const isPotionBottle =
    templateId === 'healing-potion' || (potionGlassCount >= 16 && potionCorkCount >= 4);
  if (isPotionBottle) {
    for (const rec of records) {
      if (POTION_CORK_HEXES.has(rec.hex) && rec.y <= 5) {
        roles.set(rec.index, 'preserve');
      } else if (POTION_GLASS_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'soft-glass');
      }
    }
    return roles;
  }

  // 4. Bottle o' Enchanting: preserve top cork/lip, keep outer glass rim translucent, tint XP liquid vividly
  const isXpBottle =
    templateId === 'experience-bottle' || (xpRimCount >= 20 && xpCorkCount >= 6);
  if (isXpBottle) {
    for (const rec of records) {
      if (XP_BOTTLE_CORK_HEXES.has(rec.hex) && rec.y <= 5) {
        roles.set(rec.index, 'preserve');
      } else if (XP_BOTTLE_RIM_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'soft-glass');
      }
    }
    return roles;
  }

  // 5. Clock: keep blue sky, golden sun & dark horizon dial readable inside tinted frame/bezel
  const isClock = templateId === 'clock' || clockDialCount >= 24;
  if (isClock) {
    for (const rec of records) {
      if (CLOCK_DIAL_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 6. Fishing Rod: tint wooden rod richly while preserving hanging fishing line, reel & silver hook
  const isFishingRod =
    templateId === 'fishing-rod' ||
    (oakCount >= 28 &&
      fishingLineCount >= 20 &&
      nonOakChromaticCount === 0 &&
      oakCount > totalOpaque - oakCount);
  if (isFishingRod) {
    for (const rec of records) {
      if (FISHING_LINE_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 7. Bow & Crossbow: tint wooden limbs/body richly while keeping bowstring & steel latch neutral
  const isBowOrCrossbow =
    templateId === 'bow' ||
    templateId === 'crossbow' ||
    (warmWoodCount / totalOpaque > 0.6 && bowStringCount >= 8);
  if (isBowOrCrossbow) {
    for (const rec of records) {
      if (BOW_STRING_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 8. Shears: preserve warm copper handles while tinting iron blades
  const isShears =
    templateId === 'shears' ||
    (shearsHandleCount >= 24 && totalOpaque - shearsHandleCount >= 28);
  if (isShears) {
    for (const rec of records) {
      if (SHEARS_HANDLE_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 9. Totem of Undying: preserve iconic glowing emerald eyes while tinting statue body
  const isTotem = templateId === 'totem-of-undying' || (totemEyeCount >= 4 && totemEyeCount <= 12);
  if (isTotem) {
    for (const rec of records) {
      if (TOTEM_EYE_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 10. Golden Carrot: preserve olive-green leafy top (including right-side foliage tips) while tinting carrot body
  const isGoldenCarrot =
    templateId === 'golden-carrot' ||
    (carrotLeafCount >= 12 && totalOpaque >= 80 && totalOpaque <= 115);
  if (isGoldenCarrot) {
    for (const rec of records) {
      const inLeafRegion =
        rec.y <= 4 || (rec.x >= 11 && rec.y <= 9) || (rec.x === 10 && rec.y === 5);
      if ((inLeafRegion && (CARROT_LEAF_HEXES.has(rec.hex) || rec.hex === '#301600')) || rec.hex === '#715008') {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 11. Eye of Ender: preserve crisp dark vertical pupil slit against bright iris
  const isEnderEye = templateId === 'ender-eye' || eyePupilCount === 3;
  if (isEnderEye) {
    for (const rec of records) {
      if (rec.hex === '#1b2b10') {
        roles.set(rec.index, 'dark-pupil');
      }
    }
    return roles;
  }

  // 11b. Spear: preserve wooden shaft and lower grip wrap while tinting the spearhead
  const isSpear =
    templateId === 'diamond-spear' || (spearGripCount >= 6 && oakCount >= 12 && nonOakChromaticCount >= 16);
  if (isSpear) {
    for (const rec of records) {
      if (OAK_HANDLE_HEXES.has(rec.hex) || SPEAR_GRIP_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
    return roles;
  }

  // 12. Classic Minecraft oak handles on weapons/tools (sword, pickaxe, axe, shovel, hoe, arrow)
  const nonOakCount = totalOpaque - oakCount;
  const oakRatio = oakCount / totalOpaque;
  const hasChromaticPrimary = nonOakChromaticCount >= 8;
  const maxOakRatio = hasChromaticPrimary ? 0.62 : 0.49;
  if (oakCount > 0 && oakRatio >= 0.04 && oakRatio <= maxOakRatio && nonOakCount >= 18) {
    for (const rec of records) {
      if (OAK_HANDLE_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
  }

  // 13. TNT block label band (preserve crisp white banner & readable dark letters)
  if (templateId === 'tnt' || (totalOpaque === 256 && detectTntBanner(records))) {
    for (const rec of records) {
      if (rec.y >= 5 && rec.y <= 10) {
        if (rec.lch.L >= 0.72 && rec.lch.C < 0.035) {
          roles.set(rec.index, 'soft-paper');
        } else if (rec.lch.L <= 0.42 && rec.lch.H >= 240 && rec.lch.H <= 300) {
          roles.set(rec.index, 'soft-ink');
        }
      }
    }
  }

  // 14. Apple / Golden Apple stem (only top rows y <= 4, never the bottom apple outline!)
  if (
    templateId === 'apple' ||
    templateId === 'golden-apple' ||
    (appleStemCount >= 3 && appleStemCount <= 10 && totalOpaque === 114)
  ) {
    for (const rec of records) {
      if (rec.y <= 4 && rec.x >= 7 && rec.x <= 10 && APPLE_STEM_HEXES.has(rec.hex)) {
        roles.set(rec.index, 'preserve');
      }
    }
  }

  // 15. Compass needle (4 crisp red pixels in center)
  if (templateId === 'compass' || (hasCompassNeedle && totalOpaque >= 120 && totalOpaque <= 160)) {
    for (const rec of records) {
      if (rec.hex === '#ff1414') {
        roles.set(rec.index, 'preserve');
      }
    }
  }

  return roles;
}

// --- Main Tinting Engine ---

/**
 * Recolors a 16x16 (or arbitrary-length) CraftForge pixel grid toward `targetHex` while
 * preserving pixel-art shading, luminance hierarchy, highlights, shadows, crisp outlines,
 * and transparency.
 */
export function tintPixelGrid(
  pixels: readonly string[],
  targetHex: string | null | undefined,
  options: TintOptions = {}
): string[] {
  const mode: TintMode = options.mode ?? 'smart';
  const strength = clamp(options.strength ?? 1, 0, 1);

  const normalizedTarget = normalizeHexColor(targetHex);
  if (!normalizedTarget || strength <= 0) {
    return pixels.map((p) => normalizeHexColor(p) ?? '');
  }

  const gridWidth = pixels.length === 256 ? 16 : Math.max(1, Math.round(Math.sqrt(pixels.length)));
  const records: PixelRecord[] = [];
  const output: string[] = new Array(pixels.length).fill('');

  for (let i = 0; i < pixels.length; i++) {
    const hex = normalizeHexColor(pixels[i]);
    if (!hex) {
      output[i] = '';
      continue;
    }
    const lab = hexToOklab(hex);
    records.push({
      index: i,
      x: i % gridWidth,
      y: Math.floor(i / gridWidth),
      hex,
      lab,
      lch: oklabToOklch(lab),
    });
  }

  if (records.length === 0) {
    return output;
  }

  const targetLab = hexToOklab(normalizedTarget);
  const targetLch = oklabToOklch(targetLab);

  const roles =
    mode === 'smart'
      ? classifySmartRoles(records, options.templateId)
      : new Map<number, PixelRole>();

  // Gather primary (and flame) pixels to compute accurate lightness bounds for shading normalization
  const primaryRecords: PixelRecord[] = [];
  let hasFlameRole = false;
  for (const rec of records) {
    const role = roles.get(rec.index) ?? 'primary';
    if (role === 'primary') {
      primaryRecords.push(rec);
    } else if (role === 'flame') {
      hasFlameRole = true;
    }
  }

  // Fallback: if smart classification left too few primary pixels (and not a torch flame), treat all as primary
  const useSmartRoles = mode === 'smart' && (hasFlameRole || primaryRecords.length >= 6);
  const activePrimary = useSmartRoles && primaryRecords.length >= 6 ? primaryRecords : records;

  // Compute lightness bounds over primary pixels, excluding isolated pitch-black detail pixels
  // (like Creeper eyes) so body outlines still map to the full dark outline anchor.
  const nonPitchPrimary = activePrimary.filter((rec) => rec.lab.L >= 0.03);
  const boundsSource = nonPitchPrimary.length >= 6 ? nonPitchPrimary : activePrimary;

  let minL = 1;
  let maxL = 0;
  for (const rec of boundsSource) {
    if (rec.lab.L < minL) minL = rec.lab.L;
    if (rec.lab.L > maxL) maxL = rec.lab.L;
  }
  const spanL = maxL - minL;
  const hasSpecularWhite = maxL >= 0.96;
  const profile = createTargetProfile(targetLch, hasSpecularWhite);

  // Compute adaptive body anchor tone from interior (non-outline, non-peak-glint) primary pixels
  // so high-key sprites (diamond armor, sword, pickaxe, iron tools) hit the exact vivid target
  // color instead of drifting pastel.
  let anchorT = 0.68;
  if (spanL >= 0.12) {
    const interiorTs: number[] = [];
    for (const rec of boundsSource) {
      const rawT = clamp((rec.lab.L - minL) / spanL, 0, 1);
      if (rawT >= 0.22 && rawT <= 0.93) {
        interiorTs.push(rawT);
      }
    }
    if (interiorTs.length >= 4) {
      interiorTs.sort((a, b) => a - b);
      // 55th percentile of interior body pixels lands squarely on the main material fill
      const bodyMedian = interiorTs[Math.floor(interiorTs.length * 0.55)];
      anchorT = clamp(bodyMedian, 0.56, 0.84);
    }
  }

  // Compute bounds for secondary soft-tinted groups (e.g. potion/XP bottle glass)
  let glassMinL = 1;
  let glassMaxL = 0;
  for (const rec of records) {
    if (useSmartRoles && roles.get(rec.index) === 'soft-glass') {
      if (rec.lab.L < glassMinL) glassMinL = rec.lab.L;
      if (rec.lab.L > glassMaxL) glassMaxL = rec.lab.L;
    }
  }

  for (const rec of records) {
    const role: PixelRole = useSmartRoles ? (roles.get(rec.index) ?? 'primary') : 'primary';

    let finalLab: Oklab;

    if (role === 'preserve') {
      // Keep authentic structural detail (oak handle, bowstring, fishing line, shears grips,
      // apple stem, carrot leaves, cork, clock dial, totem eyes, compass needle) with a
      // barely perceptible 4% harmony nudge so it integrates cleanly without shifting identity.
      const harmonyWeight = 0.04 * strength;
      if (harmonyWeight < 0.01) {
        output[rec.index] = rec.hex;
        continue;
      }
      finalLab = {
        L: rec.lab.L,
        a: lerp(rec.lab.a, targetLab.a * 0.4, harmonyWeight),
        b: lerp(rec.lab.b, targetLab.b * 0.4, harmonyWeight),
      };
    } else if (role === 'soft-metal') {
      // Neutral metallic bucket body: keep crisp silver-iron look with subtle liquid reflection
      const tintedMetal = oklchToGamutOklab(
        rec.lab.L,
        Math.min(0.022, targetLch.C * 0.11),
        targetLch.H
      );
      finalLab = {
        L: lerp(rec.lab.L, tintedMetal.L, strength),
        a: lerp(rec.lab.a, tintedMetal.a, strength),
        b: lerp(rec.lab.b, tintedMetal.b, strength),
      };
    } else if (role === 'soft-glass') {
      // Translucent glass bottle rim: glossy pale glass reflecting a soft tint of the liquid inside
      const glassSpan = Math.max(0.05, glassMaxL - glassMinL);
      const tGlass = clamp((rec.lab.L - glassMinL) / glassSpan, 0, 1);
      // Keep outer glass bright & glassy even if source rim was lime-tinted (XP bottle)
      const glassOutL = lerp(
        clamp(rec.lab.L - 0.03, 0.56, 0.84),
        clamp(rec.lab.L + 0.02, 0.82, 0.96),
        tGlass
      );
      const glassOutC = Math.min(0.065, targetLch.C * 0.3);
      const tintedGlass = oklchToGamutOklab(glassOutL, glassOutC, targetLch.H);
      finalLab = {
        L: lerp(rec.lab.L, tintedGlass.L, strength),
        a: lerp(rec.lab.a, tintedGlass.a, strength),
        b: lerp(rec.lab.b, tintedGlass.b, strength),
      };
    } else if (role === 'soft-paper') {
      // Crisp white TNT banner with subtle blush harmony
      const tintedPaper = oklchToGamutOklab(
        rec.lab.L,
        Math.min(0.035, targetLch.C * 0.16),
        targetLch.H
      );
      finalLab = {
        L: lerp(rec.lab.L, tintedPaper.L, strength),
        a: lerp(rec.lab.a, tintedPaper.a, strength),
        b: lerp(rec.lab.b, tintedPaper.b, strength),
      };
    } else if (role === 'soft-ink') {
      // Crisp dark TNT text with subtle dark-target harmony
      const tintedInk = oklchToGamutOklab(
        rec.lab.L,
        Math.min(0.055, targetLch.C * 0.28),
        targetLch.H
      );
      finalLab = {
        L: lerp(rec.lab.L, tintedInk.L, strength),
        a: lerp(rec.lab.a, tintedInk.a, strength),
        b: lerp(rec.lab.b, tintedInk.b, strength),
      };
    } else if (role === 'dark-pupil') {
      // Crisp dark Eye of Ender pupil slit, separated cleanly from bright iris
      const pupilLab = oklchToGamutOklab(0.12, Math.min(0.04, targetLch.C * 0.22), targetLch.H);
      finalLab = {
        L: lerp(rec.lab.L, pupilLab.L, strength),
        a: lerp(rec.lab.a, pupilLab.a, strength),
        b: lerp(rec.lab.b, pupilLab.b, strength),
      };
    } else if (role === 'flame') {
      // Glowing torch flame: rich saturated outer flame + luminous target-tinted hot core
      const flameProfile: TargetRampProfile = {
        targetLch,
        darkL: clamp(Math.max(0.42, profile.bodyL - 0.1), 0.36, 0.72),
        bodyL: clamp(Math.max(0.56, profile.bodyL + 0.04), 0.48, 0.88),
        brightL: clamp(Math.max(0.86, profile.brightL), 0.82, 0.99),
      };
      // Map the 4 flame shades (#ff8f00 -> #ffd800 -> #ffff97 -> #ffffff) cleanly across outer-to-core
      let flameT = 0.68;
      if (rec.hex === '#ff8f00') flameT = 0.28;
      else if (rec.hex === '#ffd800') flameT = 0.62;
      else if (rec.hex === '#ffff97') flameT = 0.84;
      else if (rec.hex === '#ffffff') flameT = 0.97;
      else flameT = clamp((rec.lab.L - 0.72) / 0.28, 0, 1);

      const outL =
        flameT <= 0.65
          ? lerp(flameProfile.darkL, flameProfile.bodyL, flameT / 0.65)
          : lerp(flameProfile.bodyL, flameProfile.brightL, (flameT - 0.65) / 0.35);
      const outC =
        targetLch.C < 0.015
          ? targetLch.C
          : targetLch.C * (flameT <= 0.68 ? 1.1 : lerp(1.05, 0.28, (flameT - 0.68) / 0.32));
      const flameLab = oklchToGamutOklab(outL, outC, targetLch.H);
      finalLab = {
        L: lerp(rec.lab.L, flameLab.L, strength),
        a: lerp(rec.lab.a, flameLab.a, strength),
        b: lerp(rec.lab.b, flameLab.b, strength),
      };
    } else {
      // Primary material pixel: full perceptual shading-preserving recolor
      const isPitchBlack = rec.lab.L < 0.03;
      const isPureWhite = rec.lab.L > 0.985 && rec.lch.C < 0.008;

      let t: number;
      if (isPitchBlack) {
        t = 0;
      } else if (spanL < 0.015) {
        // Flat single-tone grid maps directly to the target anchor color
        t = anchorT;
      } else {
        const rawNorm = clamp((rec.lab.L - minL) / spanL, 0, 1);
        // Blend smoothly with absolute lightness only for narrow-range user doodles (<0.20)
        // except when smart mode isolates a narrow liquid sub-region (like water-bucket)
        const normWeight =
          useSmartRoles && roles.size > 0 ? 1 : clamp((spanL - 0.05) / 0.15, 0, 1);
        t = lerp(rec.lab.L, rawNorm, normWeight);
      }

      const tintedLab = sampleTargetRampOklab(profile, t, anchorT, isPitchBlack, isPureWhite);

      if (strength >= 0.999) {
        finalLab = tintedLab;
      } else {
        finalLab = {
          L: lerp(rec.lab.L, tintedLab.L, strength),
          a: lerp(rec.lab.a, tintedLab.a, strength),
          b: lerp(rec.lab.b, tintedLab.b, strength),
        };
      }
    }

    output[rec.index] = oklabToHex(finalLab);
  }

  return output;
}

/**
 * Returns a new ItemTemplate with its 16x16 pixels tinted toward `targetHex`.
 * Does not mutate the input template.
 */
export function tintTemplate(
  template: ItemTemplate,
  targetHex: string | null | undefined,
  options: TintOptions = {}
): ItemTemplate {
  if (!isTintable(template.pixels)) {
    return {
      ...template,
      pixels: [...template.pixels],
    };
  }
  return {
    ...template,
    pixels: tintPixelGrid(template.pixels, targetHex, {
      ...options,
      templateId: options.templateId ?? template.id,
    }),
  };
}
