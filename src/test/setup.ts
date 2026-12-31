import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// 1. Safe Storage fallback (in case jsdom / runtime lacks full Storage API)
// ---------------------------------------------------------------------------
function createMemoryStorage(): Storage {
  let store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store = new Map<string, string>();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

if (
  typeof window !== 'undefined' &&
  (!window.localStorage ||
    typeof window.localStorage.getItem !== 'function' ||
    typeof window.localStorage.clear !== 'function')
) {
  const storage = createMemoryStorage();
  Object.defineProperty(window, 'localStorage', {
    value: storage,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 2. matchMedia mock
// ---------------------------------------------------------------------------
if (typeof window !== 'undefined') {
  const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  }));

  Object.defineProperty(window, 'matchMedia', {
    value: matchMediaMock,
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 3. ResizeObserver mock
// ---------------------------------------------------------------------------
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'ResizeObserver', {
    value: MockResizeObserver,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: MockResizeObserver,
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 4. HTMLCanvasElement 2D context & toDataURL mocks (missing in jsdom)
// ---------------------------------------------------------------------------
const MOCK_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function createMockCanvas2DContext(canvas: HTMLCanvasElement) {
  return {
    canvas,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    font: '10px sans-serif',
    textAlign: 'start' as CanvasTextAlign,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn((_sx: number, _sy: number, sw: number, sh: number) => ({
      data: new Uint8ClampedArray(Math.max(0, sw) * Math.max(0, sh) * 4),
      width: sw,
      height: sh,
    })),
    putImageData: vi.fn(),
    createImageData: vi.fn((sw: number, sh: number) => ({
      data: new Uint8ClampedArray(Math.max(0, sw) * Math.max(0, sh) * 4),
      width: sw,
      height: sh,
    })),
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    translate: vi.fn(),
    transform: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 0 })),
  };
}

if (typeof HTMLCanvasElement !== 'undefined') {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: function mockGetContext(this: HTMLCanvasElement, contextId: string) {
      if (contextId === '2d') {
        return createMockCanvas2DContext(this);
      }
      return null;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
    value: function mockToDataURL(type?: string) {
      if (type && type !== 'image/png') {
        return `data:${type};base64,`;
      }
      return MOCK_PNG_DATA_URL;
    },
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 5. Web Audio API (AudioContext / webkitAudioContext) mock
// ---------------------------------------------------------------------------
function createMockAudioParam(defaultValue = 0) {
  return {
    value: defaultValue,
    defaultValue,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

class MockAudioContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 44100;
  destination = {} as AudioDestinationNode;

  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });

  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });

  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });

  createOscillator = vi.fn(() => ({
    type: 'sine' as OscillatorType,
    frequency: createMockAudioParam(440),
    detune: createMockAudioParam(0),
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));

  createGain = vi.fn(() => ({
    gain: createMockAudioParam(1),
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));

  createBiquadFilter = vi.fn(() => ({
    type: 'lowpass' as BiquadFilterType,
    frequency: createMockAudioParam(350),
    Q: createMockAudioParam(1),
    gain: createMockAudioParam(0),
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));

  createBuffer = vi.fn((numberOfChannels: number, length: number, sampleRate: number) => {
    const channelCount = Math.max(1, numberOfChannels);
    const frameCount = Math.max(1, length);
    const channels = Array.from({ length: channelCount }, () => new Float32Array(frameCount));
    return {
      numberOfChannels: channelCount,
      length: frameCount,
      sampleRate,
      duration: frameCount / sampleRate,
      getChannelData: vi.fn((channel: number) => channels[channel] ?? new Float32Array(frameCount)),
    };
  });

  createBufferSource = vi.fn(() => ({
    buffer: null as AudioBuffer | null,
    loop: false,
    playbackRate: createMockAudioParam(1),
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'AudioContext', {
    value: MockAudioContext,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window, 'webkitAudioContext', {
    value: MockAudioContext,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'AudioContext', {
    value: MockAudioContext,
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 6. navigator.clipboard mock (configurable so userEvent / tests can override)
// ---------------------------------------------------------------------------
if (typeof navigator !== 'undefined' && !navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: vi.fn(() => Promise.resolve()),
      readText: vi.fn(() => Promise.resolve('')),
    },
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 7. Pointer capture & scrollTo polyfills for jsdom
// ---------------------------------------------------------------------------
if (typeof Element !== 'undefined') {
  if (typeof Element.prototype.setPointerCapture !== 'function') {
    Object.defineProperty(Element.prototype, 'setPointerCapture', {
      value: vi.fn(),
      writable: true,
      configurable: true,
    });
  }
  if (typeof Element.prototype.releasePointerCapture !== 'function') {
    Object.defineProperty(Element.prototype, 'releasePointerCapture', {
      value: vi.fn(),
      writable: true,
      configurable: true,
    });
  }
  if (typeof Element.prototype.hasPointerCapture !== 'function') {
    Object.defineProperty(Element.prototype, 'hasPointerCapture', {
      value: vi.fn(() => false),
      writable: true,
      configurable: true,
    });
  }
  if (typeof Element.prototype.scrollIntoView !== 'function') {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: vi.fn(),
      writable: true,
      configurable: true,
    });
  }
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', {
    value: vi.fn(),
    writable: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// 8. Per-test cleanup
// ---------------------------------------------------------------------------
afterEach(() => {
  cleanup();
  try {
    window.localStorage?.clear();
  } catch {
    // Ignore if a test mocked localStorage to throw
  }
  try {
    window.sessionStorage?.clear();
  } catch {
    // Ignore if a test mocked sessionStorage to throw
  }
});
