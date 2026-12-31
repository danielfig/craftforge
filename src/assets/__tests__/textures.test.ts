import { describe, it, expect, vi, afterEach } from 'vitest';
import { AVATARS, TEXTURES, renderPixelsToDataUrl } from '../textures';

describe('textures & avatars', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('renderPixelsToDataUrl', () => {
    it('draws non-transparent pixels onto an offscreen canvas with crisp pixel scaling and returns PNG data URL', () => {
      const fillRectCalls: Array<{ color: string; x: number; y: number; w: number; h: number }> = [];
      let currentFillStyle = '';
      const clearRect = vi.fn();
      const fakeCtx = {
        imageSmoothingEnabled: true,
        get fillStyle() {
          return currentFillStyle;
        },
        set fillStyle(val: string) {
          currentFillStyle = val;
        },
        clearRect,
        fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
          fillRectCalls.push({ color: currentFillStyle, x, y, w, h });
        }),
      };

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        fakeCtx as unknown as CanvasRenderingContext2D
      );
      const toDataUrlSpy = vi
        .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
        .mockReturnValue('data:image/png;base64,MOCKPNG');

      const pixels = new Array(256).fill('');
      pixels[0] = '#ff0000'; // (0, 0)
      pixels[17] = '#00ff00'; // (1, 1)
      pixels[255] = '#0000ff'; // (15, 15)

      const url = renderPixelsToDataUrl(pixels, 3.9);
      expect(url).toBe('data:image/png;base64,MOCKPNG');
      expect(fakeCtx.imageSmoothingEnabled).toBe(false);
      // Scale floored to 3 -> 16 * 3 = 48
      expect(clearRect).toHaveBeenCalledWith(0, 0, 48, 48);
      expect(fillRectCalls).toEqual([
        { color: '#ff0000', x: 0, y: 0, w: 3, h: 3 },
        { color: '#00ff00', x: 3, y: 3, w: 3, h: 3 },
        { color: '#0000ff', x: 45, y: 45, w: 3, h: 3 },
      ]);
      expect(toDataUrlSpy).toHaveBeenCalledWith('image/png');
    });

    it('clamps scale to at least 1 and handles short arrays or missing 2D context gracefully', () => {
      const clearRect = vi.fn();
      const fillRect = vi.fn();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        imageSmoothingEnabled: true,
        fillStyle: '',
        clearRect,
        fillRect,
      } as unknown as CanvasRenderingContext2D);
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
        'data:image/png;base64,SMALL'
      );

      expect(renderPixelsToDataUrl(['#abcdef'], 0)).toBe('data:image/png;base64,SMALL');
      expect(clearRect).toHaveBeenCalledWith(0, 0, 16, 16);
      expect(fillRect).toHaveBeenCalledTimes(1);

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      expect(renderPixelsToDataUrl(['#abcdef'], 4)).toBe('');
    });
  });

  describe('TEXTURES', () => {
    it('exports all 9 procedural Minecraft block textures as PNG data URLs', () => {
      const expectedKeys = [
        'grassTop',
        'grassSide',
        'dirt',
        'oakPlanks',
        'cobblestone',
        'stoneBrick',
        'craftingTop',
        'chestFront',
        'deepslate',
      ] as const;

      expect(Object.keys(TEXTURES).sort()).toEqual([...expectedKeys].sort());
      for (const key of expectedKeys) {
        expect(TEXTURES[key]).toMatch(/^data:image\/png;base64,/);
      }
    });

    it('generates procedural block textures deterministically across module reloads', async () => {
      vi.resetModules();
      const modA = await import('../textures');
      vi.resetModules();
      const modB = await import('../textures');
      expect(modA.TEXTURES).toEqual(modB.TEXTURES);
    });
  });

  describe('AVATARS', () => {
    it('exports all 6 unique Minecraft-style character avatars with valid PNG data URLs', () => {
      expect(AVATARS).toHaveLength(6);
      expect(AVATARS.map((a) => a.id)).toEqual([
        'knight',
        'explorer',
        'wizard',
        'builder',
        'archer',
        'slime',
      ]);

      const names = new Set<string>();
      for (const avatar of AVATARS) {
        expect(avatar.name.trim().length).toBeGreaterThan(0);
        expect(names.has(avatar.name)).toBe(false);
        names.add(avatar.name);
        expect(avatar.dataUrl).toMatch(/^data:image\/png;base64,/);
      }
    });
  });
});
