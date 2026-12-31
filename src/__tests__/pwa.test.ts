import { describe, it, expect, vi, beforeAll } from 'vitest';

interface NodeFs {
  readFileSync(filePath: string, encoding: 'utf8'): string;
  existsSync(filePath: string): boolean;
  statSync(filePath: string): { size: number };
}

interface NodePath {
  resolve(...paths: string[]): string;
  join(...paths: string[]): string;
  dirname(p: string): string;
}

interface NodeUrl {
  fileURLToPath(url: string): string;
}

interface NodeVm {
  createContext(sandbox: Record<string, unknown>): Record<string, unknown>;
  runInContext(
    code: string,
    contextifiedObject: Record<string, unknown>,
    options?: { filename?: string }
  ): unknown;
}

interface ManifestData {
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: string;
  orientation: string;
  background_color: string;
  theme_color: string;
  categories: string[];
  icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
}

interface MockResponse {
  status: number;
  type: string;
  body: string;
  clone: () => MockResponse;
}

async function importNodeBuiltin<T>(specifier: string): Promise<T> {
  return (await import(/* @vite-ignore */ specifier)) as T;
}

function makeResponse(body: string, status = 200, type = 'basic'): MockResponse {
  return {
    status,
    type,
    body,
    clone: () => makeResponse(body, status, type),
  };
}

let fs: NodeFs;
let path: NodePath;
let vm: NodeVm;
let repoRoot: string;
let publicDir: string;
let manifest: ManifestData;

function loadServiceWorker() {
  const swSource = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const cacheStore = new Map<string, Map<string, MockResponse>>();

  const getOrCreateCache = (name: string) => {
    let map = cacheStore.get(name);
    if (!map) {
      map = new Map<string, MockResponse>();
      cacheStore.set(name, map);
    }
    return {
      addAll: vi.fn(async (urls: string[]) => {
        for (const u of urls) {
          map!.set(u, makeResponse(`cached:${u}`));
        }
      }),
      put: vi.fn(async (req: { url: string } | string, res: MockResponse) => {
        const key = typeof req === 'string' ? req : req.url;
        map!.set(key, res);
      }),
    };
  };

  const cachesMock = {
    open: vi.fn(async (name: string) => getOrCreateCache(name)),
    keys: vi.fn(async () => Array.from(cacheStore.keys())),
    delete: vi.fn(async (name: string) => cacheStore.delete(name)),
    match: vi.fn(async (req: { url: string } | string) => {
      const key = typeof req === 'string' ? req : req.url;
      for (const map of cacheStore.values()) {
        if (map.has(key)) return map.get(key);
      }
      return undefined;
    }),
  };

  const fetchMock = vi.fn();

  const selfMock = {
    addEventListener: vi.fn((type: string, handler: (event: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(handler);
      listeners.set(type, list);
    }),
    skipWaiting: vi.fn(async () => undefined),
    clients: {
      claim: vi.fn(async () => undefined),
    },
  };

  const context = vm.createContext({
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    URL,
    Promise,
  });

  vm.runInContext(swSource, context, { filename: 'public/sw.js' });

  return { swSource, listeners, cacheStore, cachesMock, fetchMock, selfMock };
}

describe('PWA assets (manifest.json & sw.js)', () => {
  beforeAll(async () => {
    const [fsMod, pathMod, urlMod, vmMod] = await Promise.all([
      importNodeBuiltin<NodeFs>('node:fs'),
      importNodeBuiltin<NodePath>('node:path'),
      importNodeBuiltin<NodeUrl>('node:url'),
      importNodeBuiltin<NodeVm>('node:vm'),
    ]);
    fs = fsMod;
    path = pathMod;
    vm = vmMod;
    const currentDir = path.dirname(urlMod.fileURLToPath(import.meta.url));
    repoRoot = path.resolve(currentDir, '../..');
    publicDir = path.join(repoRoot, 'public');
    manifest = JSON.parse(
      fs.readFileSync(path.join(publicDir, 'manifest.json'), 'utf8')
    ) as ManifestData;
  });

  describe('public/manifest.json', () => {
    it('contains all required valid PWA manifest fields', () => {
      expect(manifest.name).toContain('CraftForge');
      expect(manifest.short_name).toBe('CraftForge');
      expect(manifest.description.length).toBeGreaterThan(10);
      expect(manifest.start_url).toBe('./');
      expect(manifest.scope).toBe('./');
      expect(manifest.display).toBe('standalone');
      expect(manifest.background_color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(manifest.theme_color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(Array.isArray(manifest.categories)).toBe(true);
      expect(manifest.categories.length).toBeGreaterThan(0);
    });

    it('references existing non-empty icon assets covering 192x192, 512x512, and SVG', () => {
      expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
      const sizes = manifest.icons.map((i) => i.sizes);
      expect(sizes).toContain('192x192');
      expect(sizes).toContain('512x512');
      expect(sizes).toContain('any');

      for (const icon of manifest.icons) {
        expect(icon.src).toBeTruthy();
        expect(icon.type).toBeTruthy();
        expect(icon.purpose).toBeTruthy();
        const relative = icon.src.replace(/^\.\//, '');
        const fullPath = path.join(publicDir, relative);
        expect(fs.existsSync(fullPath)).toBe(true);
        expect(fs.statSync(fullPath).size).toBeGreaterThan(0);
      }
    });
  });

  describe('public/sw.js', () => {
    it('has valid syntax, cache version craftforge-v11+, and all precached assets exist', () => {
      const { swSource, listeners } = loadServiceWorker();
      const cacheMatch = swSource.match(/CACHE_NAME\s*=\s*['"](craftforge-v(\d+))['"]/);
      expect(cacheMatch).not.toBeNull();
      expect(Number(cacheMatch![2])).toBeGreaterThanOrEqual(11);

      expect(listeners.get('install')).toHaveLength(1);
      expect(listeners.get('activate')).toHaveLength(1);
      expect(listeners.get('fetch')).toHaveLength(1);

      expect(fs.existsSync(path.join(repoRoot, 'index.html'))).toBe(true);
      for (const asset of ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
        expect(fs.existsSync(path.join(publicDir, asset))).toBe(true);
      }
    });

    it('installs static assets into craftforge-v11 and calls skipWaiting()', async () => {
      const { listeners, cachesMock, cacheStore, selfMock } = loadServiceWorker();
      const waitPromises: Array<Promise<unknown>> = [];
      listeners.get('install')![0]({
        waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
      });
      await Promise.all(waitPromises);

      expect(cachesMock.open).toHaveBeenCalledWith('craftforge-v11');
      expect(cacheStore.get('craftforge-v11')?.has('./manifest.json')).toBe(true);
      expect(cacheStore.get('craftforge-v11')?.has('./index.html')).toBe(true);
      expect(selfMock.skipWaiting).toHaveBeenCalledTimes(1);
    });

    it('activates by deleting stale caches (e.g. craftforge-v9, craftforge-v10) while keeping craftforge-v11 and claiming clients', async () => {
      const { listeners, cachesMock, cacheStore, selfMock } = loadServiceWorker();
      cacheStore.set('craftforge-v9', new Map());
      cacheStore.set('craftforge-v10', new Map());
      cacheStore.set('craftforge-v11', new Map());

      const waitPromises: Array<Promise<unknown>> = [];
      listeners.get('activate')![0]({
        waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
      });
      await Promise.all(waitPromises);

      expect(cachesMock.delete).toHaveBeenCalledWith('craftforge-v9');
      expect(cachesMock.delete).toHaveBeenCalledWith('craftforge-v10');
      expect(cachesMock.delete).not.toHaveBeenCalledWith('craftforge-v11');
      expect(cacheStore.has('craftforge-v11')).toBe(true);
      expect(selfMock.clients.claim).toHaveBeenCalledTimes(1);
    });

    it('ignores non-GET requests and Firestore API requests', () => {
      const { listeners } = loadServiceWorker();
      const onFetch = listeners.get('fetch')![0];

      const postRespondWith = vi.fn();
      onFetch({
        request: { method: 'PATCH', url: 'https://example.com/api', mode: 'cors' },
        respondWith: postRespondWith,
      });
      expect(postRespondWith).not.toHaveBeenCalled();

      const firestoreRespondWith = vi.fn();
      onFetch({
        request: {
          method: 'GET',
          url: 'https://firestore.googleapis.com/v1/projects/craftforge-188ce/databases/(default)/documents/craftforge_realms/TEST',
          mode: 'cors',
        },
        respondWith: firestoreRespondWith,
      });
      expect(firestoreRespondWith).not.toHaveBeenCalled();
    });

    it('uses network-first for HTML / navigation requests and falls back to cache offline (regression 0a8e77c)', async () => {
      const { listeners, cacheStore, fetchMock } = loadServiceWorker();
      const onFetch = listeners.get('fetch')![0];

      const navReq = {
        method: 'GET',
        url: 'https://example.com/craftforge/',
        mode: 'navigate',
      };
      const staleCached = makeResponse('<html>old</html>');
      cacheStore.set('craftforge-v11', new Map([[navReq.url, staleCached]]));

      // Online: returns fresh network response instead of stale cache, and updates cache
      const freshNetwork = makeResponse('<html>fresh</html>', 200, 'basic');
      fetchMock.mockResolvedValueOnce(freshNetwork);

      let responsePromise: Promise<MockResponse> | undefined;
      onFetch({
        request: navReq,
        respondWith: (p: Promise<MockResponse>) => {
          responsePromise = p;
        },
      });
      const onlineRes = await responsePromise;
      expect(onlineRes?.body).toBe('<html>fresh</html>');
      await Promise.resolve();
      await Promise.resolve();
      expect(cacheStore.get('craftforge-v11')?.get(navReq.url)?.body).toBe('<html>fresh</html>');

      // Offline: network fails -> falls back to cached response
      fetchMock.mockRejectedValueOnce(new Error('offline'));
      const htmlReq = {
        method: 'GET',
        url: 'https://example.com/craftforge/index.html',
        mode: 'same-origin',
      };
      cacheStore.get('craftforge-v11')!.set(htmlReq.url, makeResponse('<html>cached-offline</html>'));

      onFetch({
        request: htmlReq,
        respondWith: (p: Promise<MockResponse>) => {
          responsePromise = p;
        },
      });
      const offlineRes = await responsePromise;
      expect(offlineRes?.body).toBe('<html>cached-offline</html>');
    });

    it('serves non-HTML static assets cache-first with background revalidation and skips caching non-200/opaque responses', async () => {
      const { listeners, cacheStore, fetchMock } = loadServiceWorker();
      const onFetch = listeners.get('fetch')![0];
      const assetReq = {
        method: 'GET',
        url: 'https://example.com/craftforge/assets/app.js',
        mode: 'no-cors',
      };

      // Cache hit returns cached immediately while updating cache from 200 basic network response
      const cachedJs = makeResponse('console.log("v1")');
      const updatedJs = makeResponse('console.log("v2")', 200, 'basic');
      cacheStore.set('craftforge-v11', new Map([[assetReq.url, cachedJs]]));
      fetchMock.mockResolvedValueOnce(updatedJs);

      let responsePromise: Promise<MockResponse> | undefined;
      onFetch({
        request: assetReq,
        respondWith: (p: Promise<MockResponse>) => {
          responsePromise = p;
        },
      });
      const firstRes = await responsePromise;
      expect(firstRes?.body).toBe('console.log("v1")');
      await new Promise((r) => setTimeout(r, 0));
      expect(cacheStore.get('craftforge-v11')?.get(assetReq.url)?.body).toBe('console.log("v2")');

      // Cache miss with 404 response should NOT be cached
      const missReq = {
        method: 'GET',
        url: 'https://example.com/craftforge/assets/missing.png',
        mode: 'cors',
      };
      fetchMock.mockResolvedValueOnce(makeResponse('not found', 404, 'basic'));
      onFetch({
        request: missReq,
        respondWith: (p: Promise<MockResponse>) => {
          responsePromise = p;
        },
      });
      const missRes = await responsePromise;
      expect(missRes?.status).toBe(404);
      expect(cacheStore.get('craftforge-v11')?.has(missReq.url)).toBe(false);
    });
  });
});
