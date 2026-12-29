// Curated 16x16 Minecraft-style pixel-art item templates & color palettes

import { ARMOR_TEMPLATES } from './templates/armor';
import { CONSUMABLE_TEMPLATES } from './templates/consumables';
import { MATERIAL_TEMPLATES } from './templates/materials';
import { TOOL_TEMPLATES } from './templates/tools';
import { ItemTemplate } from './templates/types';
import { WEAPON_TEMPLATES } from './templates/weapons';

export type { ColorPalette, ItemTemplate } from './templates/types';
export { parseSprite } from './templates/types';
export { COLOR_PALETTES } from './templates/palettes';
export {
  ARMOR_TEMPLATES,
  CONSUMABLE_TEMPLATES,
  MATERIAL_TEMPLATES,
  TOOL_TEMPLATES,
  WEAPON_TEMPLATES,
};

export const BLANK_TEMPLATE: ItemTemplate = {
  id: 'blank',
  name: 'Blank Canvas',
  category: 'block',
  pixels: new Array(256).fill(''),
};

export const ITEM_TEMPLATES: ItemTemplate[] = [
  BLANK_TEMPLATE,
  ...WEAPON_TEMPLATES,
  ...TOOL_TEMPLATES,
  ...ARMOR_TEMPLATES,
  ...CONSUMABLE_TEMPLATES,
  ...MATERIAL_TEMPLATES,
];
