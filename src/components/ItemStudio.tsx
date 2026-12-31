import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CraftItem,
  CraftItemInput,
  ItemCategory,
  ItemRarity,
  PixelCanvasEditorState,
  PlayerId,
  PlayerProfile,
  StudioEditorPrefs,
  StudioItemHistory,
} from '../types';
import { ITEM_TEMPLATES, ItemTemplate } from '../assets/templates';
import { renderPixelsToDataUrl } from '../assets/textures';
import {
  clearStudioItemHistory,
  createBlankPixels,
  createDefaultStudioEditorPrefs,
  loadStudioEditorPrefs,
  loadStudioItemHistory,
  normalizeDraftPixels,
  saveRecentColors,
  saveStudioEditorPrefs,
  saveStudioItemHistory,
} from '../store/draftStore';
import {
  DEFAULT_ITEM_CATEGORY,
  DEFAULT_ITEM_RARITY,
  ITEM_DESCRIPTION_MAX,
  getItemDisplayName,
  hasDraftableItemContent,
  validateItemForPublish,
} from '../store/itemStore';
import { playSound } from '../utils/sounds';
import { TEMPLATE_TINT_SWATCHES, formatTintedTemplateName } from '../utils/templateTint';
import PixelCanvas from './PixelCanvas';

export type NewCraftItemPayload = CraftItemInput;

export interface ItemStudioProps {
  workspaceKey: string;
  currentPlayer: PlayerProfile;
  otherPlayers: PlayerProfile[];
  activeItem: CraftItem | null;
  unpublishedCount: number;
  onAutoSaveItem: (
    itemId: string | null,
    draft: CraftItemInput,
    meta: { creatorId: PlayerId; expectedWorkspaceKey: string }
  ) => string | null;
  onPublishItem: (
    itemId: string | null,
    draft: CraftItemInput
  ) => { ok: boolean; error?: string };
  onDeleteItem: (itemId: string) => void;
  onStartNewItem: () => void;
  onOpenUnpublishedList?: () => void;
}

const CATEGORIES: { id: ItemCategory; icon: string; label: string }[] = [
  { id: 'weapon', icon: '⚔️', label: 'Weapon' },
  { id: 'tool', icon: '⛏️', label: 'Tool' },
  { id: 'armor', icon: '🛡️', label: 'Armor' },
  { id: 'potion', icon: '🧪', label: 'Potion' },
  { id: 'food', icon: '🍎', label: 'Food' },
  { id: 'block', icon: '🧱', label: 'Block' },
  { id: 'magic', icon: '✨', label: 'Magic' },
  { id: 'mob', icon: '👾', label: 'Mob' },
];

const RARITIES: {
  id: ItemRarity;
  label: string;
  color: string;
  bg: string;
}[] = [
  { id: 'common', label: 'Common', color: '#ffffff', bg: '#5a5a5a' },
  { id: 'uncommon', label: 'Uncommon', color: '#55ff55', bg: '#266b26' },
  { id: 'rare', label: 'Rare', color: '#55ffff', bg: '#1e5e73' },
  { id: 'epic', label: 'Epic', color: '#d580ff', bg: '#5b227a' },
  { id: 'legendary', label: 'Legendary', color: '#ffaa00', bg: '#8a5500' },
];

const RANDOM_NAMES: Record<ItemCategory, string[]> = {
  weapon: [
    'Creeper Crusher',
    'Nether Star Blade',
    'Lightning Katana',
    'Dragonfang Sword',
    'Slime Smasher',
    'Obsidian Saber',
  ],
  tool: [
    'Turbo Diamond Pick',
    'Mega Quarry Drill',
    'Bedrock Breaker',
    'Redstone Wrench',
    'Emerald Excavator',
    'Sky Grapple Hook',
  ],
  armor: [
    'Turtle Power Shield',
    'Phantom Wing Cloak',
    'Netherite Titan Helm',
    'Frostbite Boots',
    'Ender Knight Plate',
    'Bouncy Slime Vest',
  ],
  potion: [
    'Super Jump Juice',
    'Invisi-Fizz Brew',
    'Lava Swim Elixir',
    'Hyper Speed Splash',
    'Rainbow Heal Potion',
    'Night Owl Tonic',
  ],
  food: [
    'Enchanted Mega Apple',
    'Rocket Berry Pie',
    'Creeper Crunch Cookie',
    'Golden Honeycomb',
    'Dragon Chili Taco',
    'Glowberry Smoothie',
  ],
  block: [
    'Mega TNT Cube',
    'Bouncy Slime Block',
    'Lucky Mystery Box',
    'Rainbow Beacon',
    'Teleport Pad',
    'Laser Redstone Core',
  ],
  magic: [
    'Ender Storm Wand',
    'Amethyst Frost Staff',
    'Warden Echo Orb',
    'Meteor Summoner',
    'Gravity Crystal',
    'Portal Pocket Watch',
  ],
  mob: [
    'Mini Ender Dragon',
    'Pocket Iron Golem',
    'Disco Creeper',
    'Turbo Axolotl',
    'Jetpack Chicken',
    'Crystal Slime Buddy',
  ],
};

const AUTO_SAVE_DEBOUNCE_MS = 250;

type ToolPrefs = Pick<
  PixelCanvasEditorState,
  'tool' | 'selectedPaletteIdx' | 'activeColor' | 'recentColors' | 'mirrorMode' | 'showGrid'
>;

interface StudioPublishedToastState {
  itemName: string;
  previewUrl: string;
}

function isSameHistory(a: PixelCanvasEditorState, b: PixelCanvasEditorState): boolean {
  if (a.undoStack.length !== b.undoStack.length || a.redoStack.length !== b.redoStack.length) {
    return false;
  }
  for (let i = 0; i < a.undoStack.length; i++) {
    if (a.undoStack[i] !== b.undoStack[i]) return false;
  }
  for (let i = 0; i < a.redoStack.length; i++) {
    if (a.redoStack[i] !== b.redoStack[i]) return false;
  }
  return true;
}

export const ItemStudio: React.FC<ItemStudioProps> = ({
  workspaceKey,
  currentPlayer,
  activeItem,
  unpublishedCount,
  onAutoSaveItem,
  onPublishItem,
  onDeleteItem,
  onStartNewItem,
  onOpenUnpublishedList,
}) => {
  const [initialPrefs] = useState<StudioEditorPrefs>(() => loadStudioEditorPrefs(workspaceKey));
  const [initialHistory] = useState<StudioItemHistory>(() =>
    activeItem
      ? loadStudioItemHistory(workspaceKey, activeItem.id)
      : { undoStack: [], redoStack: [], updatedAt: 0 }
  );

  const activeItemId = activeItem?.id ?? null;

  const initialPixels = useMemo(
    () => (activeItem ? normalizeDraftPixels(activeItem.pixels) : createBlankPixels()),
    // Initial snapshot only for mount defaults
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [pixels, setPixels] = useState<string[]>(() => initialPixels);
  const [name, setName] = useState<string>(() => (activeItem ? activeItem.name : ''));
  const [description, setDescription] = useState<string>(() =>
    activeItem ? activeItem.description : ''
  );
  const [category, setCategory] = useState<ItemCategory>(() =>
    activeItem ? activeItem.category : DEFAULT_ITEM_CATEGORY
  );
  const [rarity, setRarity] = useState<ItemRarity>(() =>
    activeItem ? activeItem.rarity : DEFAULT_ITEM_RARITY
  );
  const [enchanted, setEnchanted] = useState<boolean>(() =>
    activeItem ? Boolean(activeItem.enchanted) : false
  );
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>(() =>
    activeItem ? 'saved' : 'idle'
  );
  const [showPublishConfirm, setShowPublishConfirm] = useState<boolean>(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedToast, setPublishedToast] = useState<StudioPublishedToastState | null>(null);

  const [canvasKey, setCanvasKey] = useState<string>(() =>
    activeItem ? `item:${activeItem.id}:0` : 'new:0'
  );
  const [canvasInitialEditorState, setCanvasInitialEditorState] =
    useState<PixelCanvasEditorState>(() => ({
      tool: initialPrefs.tool,
      selectedPaletteIdx: initialPrefs.selectedPaletteIdx,
      activeColor: initialPrefs.activeColor,
      recentColors: initialPrefs.recentColors,
      mirrorMode: initialPrefs.mirrorMode,
      showGrid: initialPrefs.showGrid,
      undoStack: initialHistory.undoStack,
      redoStack: initialHistory.redoStack,
    }));

  const workspaceKeyRef = useRef<string>(workspaceKey);
  workspaceKeyRef.current = workspaceKey;
  const currentPlayerIdRef = useRef<PlayerId>(currentPlayer.id);
  currentPlayerIdRef.current = currentPlayer.id;
  const onAutoSaveItemRef = useRef(onAutoSaveItem);
  onAutoSaveItemRef.current = onAutoSaveItem;

  const activeItemRef = useRef<CraftItem | null>(activeItem);
  activeItemRef.current = activeItem;
  const activeItemIdRef = useRef<string | null>(activeItemId);
  const prevActiveItemIdRef = useRef<string | null>(activeItemId);

  const latestInputRef = useRef<CraftItemInput>({
    name: activeItem ? activeItem.name : '',
    description: activeItem ? activeItem.description : '',
    category: activeItem ? activeItem.category : DEFAULT_ITEM_CATEGORY,
    rarity: activeItem ? activeItem.rarity : DEFAULT_ITEM_RARITY,
    enchanted: activeItem ? Boolean(activeItem.enchanted) : false,
    pixels: initialPixels,
  });

  const toolPrefsRef = useRef<ToolPrefs>({
    tool: initialPrefs.tool,
    selectedPaletteIdx: initialPrefs.selectedPaletteIdx,
    activeColor: initialPrefs.activeColor,
    recentColors: initialPrefs.recentColors,
    mirrorMode: initialPrefs.mirrorMode,
    showGrid: initialPrefs.showGrid,
  });
  const editorStateRef = useRef<PixelCanvasEditorState>(canvasInitialEditorState);

  const dirtyRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const canvasSessionCounterRef = useRef<number>(0);
  const cancelPublishBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelDeleteBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastAutoTemplateNameRef = useRef<string | null>(null);

  const resetToBlankCanvas = useCallback((preservePrefs = true) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    dirtyRef.current = false;
    activeItemIdRef.current = null;
    prevActiveItemIdRef.current = null;

    const blankPixels = createBlankPixels();
    latestInputRef.current = {
      name: '',
      description: '',
      category: DEFAULT_ITEM_CATEGORY,
      rarity: DEFAULT_ITEM_RARITY,
      enchanted: false,
      pixels: blankPixels,
    };
    lastAutoTemplateNameRef.current = null;

    const prefs: ToolPrefs = preservePrefs
      ? toolPrefsRef.current
      : (() => {
          const def = createDefaultStudioEditorPrefs();
          return {
            tool: def.tool,
            selectedPaletteIdx: def.selectedPaletteIdx,
            activeColor: def.activeColor,
            recentColors: toolPrefsRef.current.recentColors,
            mirrorMode: def.mirrorMode,
            showGrid: def.showGrid,
          };
        })();

    const nextEditorState: PixelCanvasEditorState = {
      ...prefs,
      undoStack: [],
      redoStack: [],
    };
    editorStateRef.current = nextEditorState;
    canvasSessionCounterRef.current += 1;

    setPixels(blankPixels);
    setName('');
    setDescription('');
    setCategory(DEFAULT_ITEM_CATEGORY);
    setRarity(DEFAULT_ITEM_RARITY);
    setEnchanted(false);
    setSaveStatus('idle');
    setErrorMsg(null);
    setShowPublishConfirm(false);
    setShowDeleteConfirm(false);
    setCanvasInitialEditorState(nextEditorState);
    setCanvasKey(`new:${canvasSessionCounterRef.current}`);
  }, []);

  const performAutoSave = useCallback(() => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;

    const snapshot: CraftItemInput = {
      name: latestInputRef.current.name.slice(0, 40),
      description: latestInputRef.current.description.slice(0, ITEM_DESCRIPTION_MAX),
      category: latestInputRef.current.category,
      rarity: latestInputRef.current.rarity,
      enchanted: Boolean(latestInputRef.current.enchanted),
      pixels: latestInputRef.current.pixels.slice(),
    };

    const currentId = activeItemIdRef.current;

    // Never create a phantom blank item if user undid/cleared before first autosave fired
    if (currentId === null && !hasDraftableItemContent(snapshot)) {
      if (isMountedRef.current) {
        setSaveStatus('idle');
      }
      return;
    }

    const savedId = onAutoSaveItemRef.current(currentId, snapshot, {
      creatorId: currentPlayerIdRef.current,
      expectedWorkspaceKey: workspaceKeyRef.current,
    });

    if (savedId) {
      if (currentId === null) {
        // Seamless null -> createdId transition: keep PixelCanvas mounted & preserve stroke #1 undo
        activeItemIdRef.current = savedId;
        prevActiveItemIdRef.current = savedId;
        saveStudioItemHistory(workspaceKeyRef.current, savedId, {
          undoStack: editorStateRef.current.undoStack,
          redoStack: editorStateRef.current.redoStack,
          updatedAt: Date.now(),
        });
      }
      if (isMountedRef.current) {
        setSaveStatus('saved');
      }
    } else if (isMountedRef.current) {
      setSaveStatus(activeItemIdRef.current !== null ? 'saved' : 'idle');
    }
  }, []);

  const flushAutoSave = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    performAutoSave();
  }, [performAutoSave]);

  const scheduleAutoSave = useCallback(() => {
    // Strict content gate on initial auto-creation (category/rarity clicks alone never create blank drafts)
    if (activeItemIdRef.current === null && !hasDraftableItemContent(latestInputRef.current)) {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      dirtyRef.current = false;
      setSaveStatus('idle');
      return;
    }

    dirtyRef.current = true;
    setSaveStatus('saving');
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      performAutoSave();
    }, AUTO_SAVE_DEBOUNCE_MS);
  }, [performAutoSave]);

  // Synchronize studio when activeItem changes externally (reopening another item, or remote publish/delete)
  useLayoutEffect(() => {
    const prevId = prevActiveItemIdRef.current;
    if (prevId === activeItemId) return;

    const targetItem = activeItemRef.current;

    if (activeItemId !== null && targetItem) {
      if (prevId !== null && dirtyRef.current) {
        flushAutoSave();
      }
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      dirtyRef.current = false;
      activeItemIdRef.current = activeItemId;
      prevActiveItemIdRef.current = activeItemId;

      const loadedPixels = normalizeDraftPixels(targetItem.pixels);
      const loadedHistory = loadStudioItemHistory(workspaceKeyRef.current, activeItemId);
      const nextEditorState: PixelCanvasEditorState = {
        ...toolPrefsRef.current,
        undoStack: loadedHistory.undoStack,
        redoStack: loadedHistory.redoStack,
      };
      editorStateRef.current = nextEditorState;
      latestInputRef.current = {
        name: targetItem.name,
        description: targetItem.description,
        category: targetItem.category,
        rarity: targetItem.rarity,
        enchanted: Boolean(targetItem.enchanted),
        pixels: loadedPixels,
      };
      lastAutoTemplateNameRef.current = null;
      canvasSessionCounterRef.current += 1;

      setPixels(loadedPixels);
      setName(targetItem.name);
      setDescription(targetItem.description);
      setCategory(targetItem.category);
      setRarity(targetItem.rarity);
      setEnchanted(Boolean(targetItem.enchanted));
      setSaveStatus('saved');
      setErrorMsg(null);
      setShowPublishConfirm(false);
      setShowDeleteConfirm(false);
      setCanvasInitialEditorState(nextEditorState);
      setCanvasKey(`item:${activeItemId}:${canvasSessionCounterRef.current}`);
      return;
    }

    // Active item was cleared externally (e.g., published/deleted on another device or from another tab)
    // Reset cleanly without flushing stale edits from the now-unavailable item
    resetToBlankCanvas(true);
  }, [activeItemId, flushAutoSave, resetToBlankCanvas]);

  // Synchronous flush on tab switch/unmount, refresh, hide, or close
  useEffect(() => {
    isMountedRef.current = true;
    const handleFlush = () => flushAutoSave();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushAutoSave();
      }
    };
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushAutoSave();
    };
  }, [flushAutoSave]);

  useEffect(() => {
    if (!publishedToast) return;
    const timer = window.setTimeout(() => setPublishedToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [publishedToast]);

  useEffect(() => {
    if (!showPublishConfirm) return;
    cancelPublishBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPublishConfirm(false);
        playSound('click');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPublishConfirm]);

  useEffect(() => {
    if (!showDeleteConfirm) return;
    cancelDeleteBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDeleteConfirm(false);
        playSound('click');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDeleteConfirm]);

  const previewDataUrl = useMemo(() => renderPixelsToDataUrl(pixels, 4), [pixels]);
  const hasPixels = useMemo(() => pixels.some((p) => p !== ''), [pixels]);

  const activeRarity = RARITIES.find((r) => r.id === rarity) || RARITIES[0];
  const activeCategory = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const currentDisplayName = getItemDisplayName({ name });

  const handleEditorStateChange = useCallback((next: PixelCanvasEditorState) => {
    const prevPrefs = toolPrefsRef.current;
    const recentChanged =
      prevPrefs.recentColors.length !== next.recentColors.length ||
      prevPrefs.recentColors.some((c, i) => c !== next.recentColors[i]);
    const prefsChanged =
      prevPrefs.tool !== next.tool ||
      prevPrefs.selectedPaletteIdx !== next.selectedPaletteIdx ||
      prevPrefs.activeColor !== next.activeColor ||
      recentChanged ||
      prevPrefs.mirrorMode !== next.mirrorMode ||
      prevPrefs.showGrid !== next.showGrid;

    if (prefsChanged) {
      const nextPrefs: ToolPrefs = {
        tool: next.tool,
        selectedPaletteIdx: next.selectedPaletteIdx,
        activeColor: next.activeColor,
        recentColors: next.recentColors,
        mirrorMode: next.mirrorMode,
        showGrid: next.showGrid,
      };
      toolPrefsRef.current = nextPrefs;
      if (recentChanged) {
        saveRecentColors(workspaceKeyRef.current, next.recentColors);
      }
      saveStudioEditorPrefs(workspaceKeyRef.current, {
        version: 1,
        ...nextPrefs,
        updatedAt: Date.now(),
      });
    }

    const prevEditor = editorStateRef.current;
    const historyChanged = !isSameHistory(prevEditor, next);
    editorStateRef.current = next;

    if (historyChanged && activeItemIdRef.current !== null) {
      saveStudioItemHistory(workspaceKeyRef.current, activeItemIdRef.current, {
        undoStack: next.undoStack,
        redoStack: next.redoStack,
        updatedAt: Date.now(),
      });
    }
  }, []);

  const knownAutoTemplateNames = useMemo(() => {
    const names = new Set<string>();
    for (const t of ITEM_TEMPLATES) {
      if (t.id === 'blank') continue;
      names.add(t.name);
      for (const sw of TEMPLATE_TINT_SWATCHES) {
        names.add(formatTintedTemplateName(t.name, sw.hex));
        names.add(`${sw.name} ${t.name}`);
      }
    }
    return names;
  }, []);

  const isAutoGeneratedTemplateName = useCallback(
    (candidate: string): boolean => {
      if (!candidate) return false;
      if (knownAutoTemplateNames.has(candidate)) return true;
      if (lastAutoTemplateNameRef.current && candidate === lastAutoTemplateNameRef.current) {
        return true;
      }
      return false;
    },
    [knownAutoTemplateNames]
  );

  const handlePixelsChange = useCallback(
    (next: string[]) => {
      latestInputRef.current = {
        ...latestInputRef.current,
        pixels: next,
      };
      setPixels(next);
      setErrorMsg((prev) => (prev ? null : prev));
      scheduleAutoSave();
    },
    [scheduleAutoSave]
  );

  const handleTemplateSelect = useCallback(
    (template: ItemTemplate) => {
      const currentName = latestInputRef.current.name.trim();
      if (template.id === 'blank') {
        const shouldClearName = currentName !== '' && isAutoGeneratedTemplateName(currentName);
        if (shouldClearName) {
          latestInputRef.current = {
            ...latestInputRef.current,
            name: '',
          };
          setName('');
          lastAutoTemplateNameRef.current = null;
          scheduleAutoSave();
        }
        setErrorMsg(null);
        return;
      }
      const shouldSetName = !currentName || isAutoGeneratedTemplateName(currentName);
      latestInputRef.current = {
        ...latestInputRef.current,
        category: template.category,
        ...(shouldSetName ? { name: template.name } : {}),
      };
      setCategory(template.category);
      if (shouldSetName) {
        setName(template.name);
        lastAutoTemplateNameRef.current = template.name;
      }
      setErrorMsg(null);
      scheduleAutoSave();
    },
    [isAutoGeneratedTemplateName, scheduleAutoSave]
  );

  const handleRandomName = useCallback(() => {
    const pool = RANDOM_NAMES[latestInputRef.current.category] || RANDOM_NAMES.weapon;
    const currentName = latestInputRef.current.name;
    const candidates = pool.filter((n) => n !== currentName);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    latestInputRef.current = {
      ...latestInputRef.current,
      name: pick,
    };
    setName(pick);
    setErrorMsg(null);
    scheduleAutoSave();
    playSound('click');
  }, [scheduleAutoSave]);

  const handleRequestPublish = useCallback(() => {
    const check = validateItemForPublish(latestInputRef.current);
    if (!check.valid) {
      setErrorMsg(check.error || 'Draw pixel art and give your item a name before publishing.');
      playSound('click');
      return;
    }
    setErrorMsg(null);
    setShowDeleteConfirm(false);
    setShowPublishConfirm(true);
    playSound('click');
  }, []);

  const handleFormSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      handleRequestPublish();
    },
    [handleRequestPublish]
  );

  const handleConfirmPublish = useCallback(() => {
    // 1. Synchronously cancel debounce timer and clear dirty flag
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    dirtyRef.current = false;

    // 2. Read activeItemIdRef.current (never stale closure)
    const currentId = activeItemIdRef.current;
    const snapshot: CraftItemInput = {
      name: latestInputRef.current.name,
      description: latestInputRef.current.description,
      category: latestInputRef.current.category,
      rarity: latestInputRef.current.rarity,
      enchanted: Boolean(latestInputRef.current.enchanted),
      pixels: latestInputRef.current.pixels.slice(),
    };

    // 3. Publish through App -> publishItemInRealm
    const res = onPublishItem(currentId, snapshot);

    // 4. On validation/publish error, show error and close modal without resetting
    if (!res.ok) {
      setErrorMsg(res.error || 'Draw pixel art and give your item a name before publishing.');
      setShowPublishConfirm(false);
      playSound('click');
      return;
    }

    // 5. On success: clear refs + history, reset blank canvas, show published toast, play craft
    const publishedName = snapshot.name.trim();
    const publishedPreviewUrl = renderPixelsToDataUrl(snapshot.pixels, 4);
    if (currentId) {
      clearStudioItemHistory(workspaceKeyRef.current, currentId);
    }
    resetToBlankCanvas(true);
    setPublishedToast({
      itemName: publishedName,
      previewUrl: publishedPreviewUrl,
    });
    playSound('craft');
  }, [onPublishItem, resetToBlankCanvas]);

  const handleConfirmDelete = useCallback(() => {
    const targetId = activeItemIdRef.current;
    if (!targetId) {
      setShowDeleteConfirm(false);
      return;
    }
    // Cancel debounce timer, clear dirty/refs, and reset blank canvas BEFORE calling onDeleteItem
    clearStudioItemHistory(workspaceKeyRef.current, targetId);
    resetToBlankCanvas(true);
    playSound('erase');
    onDeleteItem(targetId);
  }, [onDeleteItem, resetToBlankCanvas]);

  const handleNewItemClick = useCallback(() => {
    playSound('click');
    flushAutoSave();
    resetToBlankCanvas(true);
    onStartNewItem();
  }, [flushAutoSave, resetToBlankCanvas, onStartNewItem]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
      {/* Scoped Pixel Tablet 16:10 layout, auto-save header, & confirmation modals */}
      <style>{`
        .cf-studio-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 14px;
          align-items: start;
          width: 100%;
        }
        @media (min-width: 900px) {
          .cf-studio-grid {
            grid-template-columns: minmax(0, 1.38fr) minmax(0, 1fr);
            gap: 14px;
            align-items: start;
          }
          .cf-studio-sidebar {
            position: sticky;
            top: 10px;
          }
        }
        @keyframes cfItemFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-4px); }
        }
        .cf-float-sprite {
          animation: cfItemFloat 2.4s ease-in-out infinite;
        }
        .cf-action-hint {
          padding: 7px 9px;
          background: #23232c;
          border: 2px solid #121218;
          color: #d6d6e6;
          font-size: 11px;
          line-height: 1.4;
        }
        .cf-studio-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 1300;
          background: rgba(10, 10, 18, 0.78);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
        }
        .cf-studio-modal {
          width: 100%;
          max-width: 460px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-shadow:
            inset 4px 4px 0 0 #ffffff,
            inset -4px -4px 0 0 #555555,
            0 14px 36px rgba(0, 0, 0, 0.7);
        }
        .cf-publish-rules {
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          border-left: 4px solid #ffdf5d;
          font-size: 12px;
          line-height: 1.4;
          color: #f0f0f8;
        }
        .cf-delete-warning {
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          border-left: 4px solid #ff5555;
          font-size: 12px;
          line-height: 1.4;
          color: #ffe2e2;
          background-color: #361414;
        }
        .cf-studio-modal-actions {
          display: grid;
          grid-template-columns: 1fr 1.25fr;
          gap: 10px;
        }
        @media (max-width: 420px) {
          .cf-studio-modal-actions {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* Celebratory Published Toast */}
      {publishedToast && (
        <div
          className="mc-panel"
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 14px',
            background: 'linear-gradient(90deg, #2d6a27, #3e8e35)',
            border: '3px solid #1b3f17',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
          }}
        >
          <div
            className="mc-slot"
            style={{
              width: '50px',
              height: '50px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <img
              src={publishedToast.previewUrl}
              alt={publishedToast.itemName}
              className="mc-pixelated"
              style={{ width: '40px', height: '40px' }}
            />
          </div>
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontWeight: 800,
                fontSize: '14px',
                textShadow: '2px 2px 0 #143310',
              }}
            >
              📢 ITEM PUBLISHED TO REALM!
            </div>
            <div
              style={{
                fontSize: '13px',
                color: '#e8ffe4',
                marginTop: '2px',
              }}
            >
              <strong>{publishedToast.itemName}</strong> is now live for everyone to see and vote
              on! Editing is locked. Ready to craft another!
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPublishedToast(null)}
            className="mc-btn"
            style={{ minHeight: '40px', minWidth: '40px', padding: '4px 10px', fontSize: '12px' }}
            aria-label="Dismiss notification"
          >
            ✕
          </button>
        </div>
      )}

      {/* Pixel Tablet Side-by-Side Layout (~58% Left Canvas+Rail, ~42% Right Tooltip+Form) */}
      <div className="cf-studio-grid">
        {/* LEFT COLUMN: Pixel Art Studio */}
        <div
          className="mc-panel"
          style={{
            padding: '12px',
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              marginBottom: '8px',
              gap: '8px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '15px',
                color: '#222',
                letterSpacing: '0.5px',
              }}
            >
              ⛏️ PIXEL CRAFTING BENCH
            </h2>

            {activeItem !== null || saveStatus === 'saving' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span
                  className="mc-badge"
                  role="status"
                  aria-live="polite"
                  style={{
                    fontSize: '10px',
                    padding: '3px 7px',
                    backgroundColor: saveStatus === 'saving' ? '#4d3b14' : '#1b4d1b',
                    color: saveStatus === 'saving' ? '#ffdf5d' : '#80ff80',
                    border: `2px solid ${saveStatus === 'saving' ? '#b8860b' : '#2d7a2d'}`,
                    textTransform: 'none',
                  }}
                >
                  {saveStatus === 'saving' ? '⏳ Saving...' : '✓ Auto-saved'}
                </span>

                {activeItem !== null && (
                  <>
                    <span
                      className="mc-badge"
                      title="Only you can see this item until you publish it"
                      style={{
                        fontSize: '10px',
                        padding: '3px 7px',
                        backgroundColor: '#5b1d82',
                        color: '#ffe28a',
                        border: '2px solid #d982ff',
                        textTransform: 'none',
                      }}
                    >
                      🔒 Unpublished
                    </span>

                    <button
                      type="button"
                      onClick={handleNewItemClick}
                      className="mc-btn"
                      style={{
                        minHeight: '32px',
                        padding: '3px 9px',
                        fontSize: '10px',
                      }}
                      title="Start a fresh blank item (your current unpublished item stays saved)"
                    >
                      ＋ New Item
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '11px',
                    color: '#444',
                    fontWeight: 700,
                  }}
                >
                  16×16 Sprite • Auto-save ON
                </span>
                {unpublishedCount > 0 && onOpenUnpublishedList && (
                  <button
                    type="button"
                    onClick={onOpenUnpublishedList}
                    className="mc-btn mc-btn-purple"
                    style={{
                      minHeight: '32px',
                      padding: '3px 9px',
                      fontSize: '10px',
                    }}
                    title="View your saved unpublished items in Shared Chest"
                  >
                    🔒 Unpublished ({unpublishedCount})
                  </button>
                )}
              </div>
            )}
          </div>

          <PixelCanvas
            key={canvasKey}
            pixels={pixels}
            onChange={handlePixelsChange}
            onTemplateSelect={handleTemplateSelect}
            initialEditorState={canvasInitialEditorState}
            onEditorStateChange={handleEditorStateChange}
          />
        </div>

        {/* RIGHT COLUMN: Live Tooltip Preview + Item Details Form */}
        <form
          onSubmit={handleFormSubmit}
          className="mc-panel cf-studio-sidebar"
          style={{
            padding: '12px',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {/* Live Floating Minecraft Item Tooltip Preview */}
          <div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: '#333',
                marginBottom: '6px',
                letterSpacing: '0.5px',
              }}
            >
              ✨ LIVE MINECRAFT PREVIEW
            </div>

            <div
              className="mc-tooltip"
              style={{
                padding: '10px',
                display: 'flex',
                gap: '12px',
                alignItems: 'flex-start',
              }}
            >
              {/* Rendered 16x16 Item Slot */}
              <div
                className={`mc-slot ${enchanted ? 'mc-enchanted' : ''}`}
                style={{
                  width: '80px',
                  height: '80px',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                {hasPixels ? (
                  <img
                    src={previewDataUrl}
                    alt={currentDisplayName}
                    className="mc-pixelated cf-float-sprite"
                    style={{ width: '64px', height: '64px', objectFit: 'contain' }}
                  />
                ) : (
                  <span
                    style={{
                      fontSize: '10px',
                      color: '#ddd',
                      textAlign: 'center',
                      padding: '4px',
                    }}
                  >
                    Draw on canvas!
                  </span>
                )}
              </div>

              {/* Tooltip Text */}
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: activeRarity.color,
                    textShadow: '2px 2px 0 #000',
                    wordBreak: 'break-word',
                  }}
                >
                  {name.trim() || 'Untitled Item'}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: activeRarity.bg,
                      color: activeRarity.color,
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: `1px solid ${activeRarity.color}`,
                    }}
                  >
                    {activeRarity.label}
                  </span>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: '#2c2c3c',
                      color: '#e0e0ff',
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: '1px solid #5a5a7a',
                    }}
                  >
                    {activeCategory.icon} {activeCategory.label}
                  </span>
                  {enchanted && (
                    <span
                      style={{
                        fontSize: '11px',
                        color: '#d580ff',
                        fontWeight: 700,
                      }}
                    >
                      ✦ Enchanted
                    </span>
                  )}
                </div>

                <p
                  style={{
                    margin: '2px 0 0',
                    fontSize: '12px',
                    lineHeight: 1.35,
                    color: description.trim() ? '#b8a8d8' : '#776d8a',
                    fontStyle: description.trim() ? 'normal' : 'italic',
                    wordBreak: 'break-word',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {description.trim() || 'Describe what awesome power this item has...'}
                </p>

                <div
                  style={{
                    marginTop: '2px',
                    fontSize: '10px',
                    color: '#7f8c9a',
                  }}
                >
                  By <strong style={{ color: '#c4e0ff' }}>{currentPlayer.name}</strong> •{' '}
                  {activeItem ? (
                    <strong style={{ color: '#ffe28a' }}>🔒 Unpublished (Only You)</strong>
                  ) : (
                    <strong style={{ color: '#c8d6e5' }}>Auto-saves privately</strong>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Item Name + Random Dice Button */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label
              htmlFor="craft-item-name"
              style={{ fontSize: '11px', fontWeight: 800, color: '#222' }}
            >
              🏷️ ITEM NAME
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                id="craft-item-name"
                type="text"
                className="mc-input"
                value={name}
                maxLength={40}
                onChange={(e) => {
                  const nextName = e.target.value;
                  latestInputRef.current = {
                    ...latestInputRef.current,
                    name: nextName,
                  };
                  setName(nextName);
                  if (errorMsg) setErrorMsg(null);
                  scheduleAutoSave();
                }}
                placeholder="e.g. Super Creeper Crusher"
                style={{ flex: 1, minHeight: '44px', fontSize: '14px' }}
              />
              <button
                type="button"
                onClick={handleRandomName}
                className="mc-btn mc-btn-gold"
                style={{
                  minHeight: '44px',
                  padding: '0 12px',
                  fontSize: '12px',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
                title="Generate a fun random Minecraft item name"
              >
                <span style={{ fontSize: '16px' }}>🎲</span>
                <span>Idea</span>
              </button>
            </div>
          </div>

          {/* Category Picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#222' }}>
              📦 CATEGORY
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: '5px',
              }}
            >
              {CATEGORIES.map((cat) => {
                const selected = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      latestInputRef.current = {
                        ...latestInputRef.current,
                        category: cat.id,
                      };
                      setCategory(cat.id);
                      if (activeItemIdRef.current !== null) {
                        scheduleAutoSave();
                      }
                      playSound('click');
                    }}
                    className={`mc-btn ${selected ? 'mc-btn-gold' : ''}`}
                    style={{
                      minHeight: '44px',
                      padding: '4px 3px',
                      fontSize: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '2px',
                    }}
                    aria-pressed={selected}
                  >
                    <span style={{ fontSize: '15px', lineHeight: 1 }}>{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rarity Picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#222' }}>
              💎 RARITY
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: '4px',
              }}
            >
              {RARITIES.map((r) => {
                const selected = rarity === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      latestInputRef.current = {
                        ...latestInputRef.current,
                        rarity: r.id,
                      };
                      setRarity(r.id);
                      if (activeItemIdRef.current !== null) {
                        scheduleAutoSave();
                      }
                      playSound('click');
                    }}
                    className="mc-btn"
                    style={{
                      minHeight: '44px',
                      padding: '4px 2px',
                      fontSize: '10px',
                      backgroundColor: selected ? r.bg : undefined,
                      color: selected ? r.color : '#f5f5f5',
                      outline: selected ? `2px solid ${r.color}` : 'none',
                      textShadow: '1px 1px 0 #000',
                    }}
                    aria-pressed={selected}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Enchanted Glint Toggle */}
          <div
            className="mc-panel-dark"
            style={{
              padding: '8px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#e6c2ff' }}>
                ✨ Enchanted Glint
              </div>
              <div style={{ fontSize: '10px', color: '#b5b5c8' }}>
                Magical purple Minecraft shimmer!
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enchanted}
              onClick={() => {
                const next = !enchanted;
                latestInputRef.current = {
                  ...latestInputRef.current,
                  enchanted: next,
                };
                setEnchanted(next);
                scheduleAutoSave();
                playSound(next ? 'xp' : 'click');
              }}
              className={`mc-btn ${enchanted ? 'mc-btn-purple' : ''}`}
              style={{
                minWidth: '84px',
                minHeight: '44px',
                fontSize: '12px',
                fontWeight: 800,
              }}
            >
              {enchanted ? '✦ ON' : 'OFF'}
            </button>
          </div>

          {/* Description Textarea */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label
                htmlFor="craft-item-desc"
                style={{ fontSize: '11px', fontWeight: 800, color: '#222' }}
              >
                📜 WHAT DOES IT DO? / HOW DOES IT WORK?
              </label>
              <span style={{ fontSize: '10px', color: '#555' }}>
                {description.length}/{ITEM_DESCRIPTION_MAX}
              </span>
            </div>
            <textarea
              id="craft-item-desc"
              className="mc-input"
              rows={2}
              maxLength={ITEM_DESCRIPTION_MAX}
              value={description}
              onChange={(e) => {
                const nextDesc = e.target.value;
                latestInputRef.current = {
                  ...latestInputRef.current,
                  description: nextDesc,
                };
                setDescription(nextDesc);
                scheduleAutoSave();
              }}
              placeholder="Example: Shoots bouncing lava snowballs and gives you super speed!"
              style={{
                resize: 'vertical',
                minHeight: '64px',
                fontSize: '13px',
                lineHeight: 1.35,
              }}
            />
          </div>

          {/* Validation Error */}
          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                backgroundColor: '#5c1818',
                border: '2px solid #ff6b6b',
                color: '#ffe5e5',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Single Primary CTA: Publish It */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
            <button
              type="submit"
              className="mc-btn mc-btn-green"
              style={{
                width: '100%',
                minHeight: '54px',
                padding: '10px 14px',
                fontSize: '14px',
                fontWeight: 800,
                letterSpacing: '0.4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: '18px' }}>📢</span>
              <span>Publish It</span>
            </button>

            <div className="cf-action-hint">
              {activeItem ? (
                <>
                  ✓ <strong>Auto-saved privately</strong> (only you can see it). Tap{' '}
                  <strong>Publish It</strong> to share with your Realm and lock editing.
                </>
              ) : (
                <>
                  ✨ Everything you draw or type <strong>auto-saves automatically</strong>. Tap{' '}
                  <strong>Publish It</strong> when ready to share!
                </>
              )}
            </div>

            {activeItem && (
              <div
                style={{
                  marginTop: '4px',
                  paddingTop: '8px',
                  borderTop: '2px solid #9a9a9a',
                  display: 'flex',
                  justifyContent: 'flex-end',
                }}
              >
                <button
                  type="button"
                  className="mc-btn mc-btn-red"
                  onClick={() => {
                    setShowPublishConfirm(false);
                    setShowDeleteConfirm(true);
                    playSound('click');
                  }}
                  style={{
                    minHeight: '40px',
                    padding: '6px 12px',
                    fontSize: '11px',
                  }}
                >
                  🗑️ Delete Item
                </button>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Minecraft-Styled Publish Confirmation Modal */}
      {showPublishConfirm && (
        <div
          className="cf-studio-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowPublishConfirm(false);
              playSound('click');
            }
          }}
        >
          <div
            className="mc-panel cf-studio-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cf-publish-modal-title"
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <h3
                id="cf-publish-modal-title"
                style={{
                  margin: 0,
                  fontSize: '16px',
                  color: '#1b1b1b',
                  letterSpacing: '0.4px',
                }}
              >
                📢 PUBLISH TO REALM?
              </h3>
              <button
                type="button"
                className="mc-btn"
                onClick={() => {
                  setShowPublishConfirm(false);
                  playSound('click');
                }}
                style={{ minHeight: '36px', minWidth: '36px', padding: '4px 8px', fontSize: '12px' }}
                aria-label="Close publish confirmation"
              >
                ✕
              </button>
            </div>

            <div
              className="mc-tooltip"
              style={{
                padding: '10px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div
                className={`mc-slot ${enchanted ? 'mc-enchanted' : ''}`}
                style={{
                  width: '64px',
                  height: '64px',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <img
                  src={previewDataUrl}
                  alt={currentDisplayName}
                  className="mc-pixelated"
                  style={{ width: '52px', height: '52px', objectFit: 'contain' }}
                />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: activeRarity.color,
                    textShadow: '2px 2px 0 #000',
                    wordBreak: 'break-word',
                  }}
                >
                  {name.trim()}
                </div>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '4px' }}>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: activeRarity.bg,
                      color: activeRarity.color,
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: `1px solid ${activeRarity.color}`,
                    }}
                  >
                    {activeRarity.label}
                  </span>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: '#2c2c3c',
                      color: '#e0e0ff',
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: '1px solid #5a5a7a',
                    }}
                  >
                    {activeCategory.icon} {activeCategory.label}
                  </span>
                </div>
              </div>
            </div>

            <div className="mc-panel-dark cf-publish-rules">
              <div>
                🌍 <strong>Visible to everyone:</strong> All players in this Realm will be able to
                see your item and vote on it.
              </div>
              <div>
                🔒 <strong>Editing will be locked:</strong> Once published, you can no longer edit
                this item.
              </div>
            </div>

            <div className="cf-studio-modal-actions">
              <button
                ref={cancelPublishBtnRef}
                type="button"
                className="mc-btn"
                onClick={() => {
                  setShowPublishConfirm(false);
                  playSound('click');
                }}
                style={{ minHeight: '48px', fontSize: '12px' }}
              >
                Keep Editing
              </button>
              <button
                type="button"
                className="mc-btn mc-btn-green"
                onClick={handleConfirmPublish}
                style={{ minHeight: '48px', fontSize: '13px', fontWeight: 800 }}
              >
                📢 Yes, Publish It!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minecraft-Styled Delete Confirmation Modal */}
      {showDeleteConfirm && activeItem && (
        <div
          className="cf-studio-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowDeleteConfirm(false);
              playSound('click');
            }
          }}
        >
          <div
            className="mc-panel cf-studio-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cf-delete-modal-title"
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <h3
                id="cf-delete-modal-title"
                style={{
                  margin: 0,
                  fontSize: '16px',
                  color: '#8f1717',
                  letterSpacing: '0.4px',
                }}
              >
                🗑️ DELETE UNPUBLISHED ITEM?
              </h3>
              <button
                type="button"
                className="mc-btn"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  playSound('click');
                }}
                style={{ minHeight: '36px', minWidth: '36px', padding: '4px 8px', fontSize: '12px' }}
                aria-label="Close delete confirmation"
              >
                ✕
              </button>
            </div>

            <div
              className="mc-tooltip"
              style={{
                padding: '10px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div
                className={`mc-slot ${enchanted ? 'mc-enchanted' : ''}`}
                style={{
                  width: '64px',
                  height: '64px',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {hasPixels ? (
                  <img
                    src={previewDataUrl}
                    alt={currentDisplayName}
                    className="mc-pixelated"
                    style={{ width: '52px', height: '52px', objectFit: 'contain' }}
                  />
                ) : (
                  <span aria-label="No pixel art yet" style={{ fontSize: '26px' }}>
                    ✏️
                  </span>
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: activeRarity.color,
                    textShadow: '2px 2px 0 #000',
                    wordBreak: 'break-word',
                  }}
                >
                  {currentDisplayName}
                </div>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '4px' }}>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: activeRarity.bg,
                      color: activeRarity.color,
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: `1px solid ${activeRarity.color}`,
                    }}
                  >
                    {activeRarity.label}
                  </span>
                  <span
                    className="mc-badge"
                    style={{
                      backgroundColor: '#2c2c3c',
                      color: '#e0e0ff',
                      fontSize: '10px',
                      padding: '2px 6px',
                      border: '1px solid #5a5a7a',
                    }}
                  >
                    {activeCategory.icon} {activeCategory.label}
                  </span>
                </div>
              </div>
            </div>

            <div className="mc-panel-dark cf-delete-warning">
              <div>
                ⚠️ <strong>Permanently delete this unpublished item?</strong> This cannot be undone.
              </div>
            </div>

            <div className="cf-studio-modal-actions">
              <button
                ref={cancelDeleteBtnRef}
                type="button"
                className="mc-btn"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  playSound('click');
                }}
                style={{ minHeight: '48px', fontSize: '12px' }}
              >
                Keep Item
              </button>
              <button
                type="button"
                className="mc-btn mc-btn-red"
                onClick={handleConfirmDelete}
                style={{ minHeight: '48px', fontSize: '13px', fontWeight: 800 }}
              >
                🗑️ Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ItemStudio;
