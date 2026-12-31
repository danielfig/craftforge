import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SoundType } from '../sounds';

interface MockAudioNode {
  connect: ReturnType<typeof vi.fn>;
}

interface MockOscillator extends MockAudioNode {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGain extends MockAudioNode {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
}

interface MockBufferSource extends MockAudioNode {
  buffer: unknown;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockFilter extends MockAudioNode {
  type: BiquadFilterType;
  frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
  Q: { setValueAtTime: ReturnType<typeof vi.fn> };
}

function createMockAudioContext(initialState: AudioContextState = 'running') {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const bufferSources: MockBufferSource[] = [];
  const filters: MockFilter[] = [];

  const ctx = {
    state: initialState,
    currentTime: 1.5,
    sampleRate: 44100,
    destination: { id: 'destination' },
    resume: vi.fn().mockResolvedValue(undefined),
    createOscillator: vi.fn(() => {
      const osc: MockOscillator = {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain: MockGain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
    createBuffer: vi.fn((_channels: number, length: number) => {
      const channelData = new Float32Array(length);
      return {
        getChannelData: vi.fn(() => channelData),
      };
    }),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    }),
    createBiquadFilter: vi.fn(() => {
      const filter: MockFilter = {
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
      filters.push(filter);
      return filter;
    }),
  };

  return { ctx, oscillators, gains, bufferSources, filters };
}

const ALL_SOUNDS: SoundType[] = ['click', 'paint', 'erase', 'craft', 'chest', 'grade', 'xp'];

describe('sounds', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'AudioContext');
    Reflect.deleteProperty(window, 'webkitAudioContext');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'AudioContext');
    Reflect.deleteProperty(window, 'webkitAudioContext');
  });

  it('loads initial mute state from localStorage and persists setMuted updates', async () => {
    localStorage.setItem('craftforge_muted', 'true');
    const mod1 = await import('../sounds');
    expect(mod1.isMuted()).toBe(true);

    mod1.setMuted(false);
    expect(mod1.isMuted()).toBe(false);
    expect(localStorage.getItem('craftforge_muted')).toBe('false');

    mod1.setMuted(true);
    expect(mod1.isMuted()).toBe(true);
    expect(localStorage.getItem('craftforge_muted')).toBe('true');

    // Fresh import defaults to unmuted when key is absent
    vi.resetModules();
    localStorage.clear();
    const mod2 = await import('../sounds');
    expect(mod2.isMuted()).toBe(false);
  });

  it('handles localStorage errors cleanly during init and setMuted', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const mod = await import('../sounds');
    expect(mod.isMuted()).toBe(false);
    expect(() => mod.setMuted(true)).not.toThrow();
    expect(mod.isMuted()).toBe(true);
  });

  it('plays all 7 SoundType variants, connects audio graph, and reuses singleton AudioContext', async () => {
    const mock = createMockAudioContext('running');
    const AudioCtxCtor = vi.fn(() => mock.ctx);
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: AudioCtxCtor,
    });

    const { playSound } = await import('../sounds');

    for (const type of ALL_SOUNDS) {
      expect(() => playSound(type)).not.toThrow();
    }

    // Singleton AudioContext created once across all 7 sound calls
    expect(AudioCtxCtor).toHaveBeenCalledTimes(1);

    // click(1) + paint(1) + erase(1) + craft(8) + chest(2) + grade(3) + xp(8) = 24 oscillators
    expect(mock.oscillators).toHaveLength(24);
    for (const osc of mock.oscillators) {
      expect(osc.connect).toHaveBeenCalledTimes(1);
      expect(osc.start).toHaveBeenCalledTimes(1);
      expect(osc.stop).toHaveBeenCalledTimes(1);
    }

    // click(1) + craft(2) + chest(1) = 4 noise bursts
    expect(mock.bufferSources).toHaveLength(4);
    expect(mock.filters).toHaveLength(4);
    for (const src of mock.bufferSources) {
      expect(src.connect).toHaveBeenCalledTimes(1);
      expect(src.start).toHaveBeenCalledTimes(1);
      expect(src.stop).toHaveBeenCalledTimes(1);
    }
    for (const gain of mock.gains) {
      expect(gain.connect).toHaveBeenCalledWith(mock.ctx.destination);
    }
  });

  it('does not create AudioContext or play nodes while muted', async () => {
    const mock = createMockAudioContext('running');
    const AudioCtxCtor = vi.fn(() => mock.ctx);
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: AudioCtxCtor,
    });

    const { playSound, setMuted } = await import('../sounds');
    setMuted(true);
    playSound('craft');
    expect(AudioCtxCtor).not.toHaveBeenCalled();
    expect(mock.oscillators).toHaveLength(0);
  });

  it('resumes suspended AudioContext and swallows resume rejection', async () => {
    const mock = createMockAudioContext('suspended');
    mock.ctx.resume.mockRejectedValueOnce(new Error('Autoplay blocked'));
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: vi.fn(() => mock.ctx),
    });

    const { playSound } = await import('../sounds');
    expect(() => playSound('click')).not.toThrow();
    expect(mock.ctx.resume).toHaveBeenCalledTimes(1);
    // Flush microtask queue so unhandled rejection would surface if not caught
    await Promise.resolve();
  });

  it('falls back to webkitAudioContext when AudioContext is unavailable', async () => {
    const mock = createMockAudioContext('running');
    const WebkitCtor = vi.fn(() => mock.ctx);
    Object.defineProperty(window, 'webkitAudioContext', {
      configurable: true,
      writable: true,
      value: WebkitCtor,
    });

    const { playSound } = await import('../sounds');
    playSound('grade');
    expect(WebkitCtor).toHaveBeenCalledTimes(1);
    expect(mock.oscillators).toHaveLength(3);
  });

  it('gracefully falls back when AudioContext is missing, throws on construction, or throws mid-playback', async () => {
    // 1) Missing AudioContext
    const mod1 = await import('../sounds');
    expect(() => mod1.playSound('xp')).not.toThrow();

    // 2) Constructor throws
    vi.resetModules();
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        throw new Error('NotAllowedError');
      }),
    });
    const mod2 = await import('../sounds');
    expect(() => mod2.playSound('craft')).not.toThrow();

    // 3) Runtime node creation throws
    vi.resetModules();
    const broken = createMockAudioContext('running');
    broken.ctx.createOscillator.mockImplementation(() => {
      throw new Error('Audio graph failure');
    });
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: vi.fn(() => broken.ctx),
    });
    const mod3 = await import('../sounds');
    expect(() => mod3.playSound('paint')).not.toThrow();
  });
});
