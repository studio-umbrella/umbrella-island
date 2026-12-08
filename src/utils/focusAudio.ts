export type FocusSoundPreset = 'off' | 'lofi' | 'chillhop' | 'synth' | 'ambient';

export type NatureSoundId = 'rain' | 'thunder' | 'campfire' | 'stream' | 'forest' | 'night' | 'ocean';

export interface FocusAudioSnapshot {
  preset: FocusSoundPreset;
  rainLayer: boolean;
  activeNature: NatureSoundId[];
  volume: number;
  natureVolume: number;
  status: 'idle' | 'buffering' | 'live' | 'offline-synth';
  stationLabel: string;
  activeUrl: string;
  channelIndex: number;
  channelCount: number;
  debugNote?: string;
}

interface StationChannel {
  name: string;
  url: string;
}

// Pure 24/7 Live Calm Radio Stations (no static MP3 tracks — genuine nonstop radio streams!)
const STREAM_CHANNELS: Record<Exclude<FocusSoundPreset, 'off'>, StationChannel[]> = {
  lofi: [
    { name: 'Lo-Fi Radio · Midnight Beats 24/7', url: 'https://boxradio-edge-00.streamafrica.net/lofi' },
    { name: 'Code Radio · Calm Focus 24/7', url: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3' },
  ],
  chillhop: [
    { name: 'Jazz Lounge · Warm Evening 24/7', url: 'https://boxradio-edge-00.streamafrica.net/jazz' },
    { name: 'Nightwave Plaza · Soft Chill 24/7', url: 'https://radio.plaza.one/mp3' },
  ],
  synth: [
    { name: 'Nightride · ChillSynth FM 24/7', url: 'https://stream.nightride.fm/chillsynth.mp3' },
    { name: 'Nightride · Dreamwave FM 24/7', url: 'https://stream.nightride.fm/datawave.mp3' },
  ],
  ambient: [
    { name: 'Nightride · Deep Space 24/7', url: 'https://stream.nightride.fm/spacesynth.mp3' },
    { name: 'Nightride · Zen Drift 24/7', url: 'https://stream.nightride.fm/ebsm.mp3' },
  ],
};

interface NatureDef {
  id: NatureSoundId;
  label: string;
  mode: 'scatter' | 'loop' | 'thunder';
  clips: string[];
  gainScale: number;
}

export const NATURE_CATALOG: NatureDef[] = [
  {
    id: 'rain',
    label: 'Дождь',
    mode: 'scatter',
    clips: [
      '/sounds/rain/rain1.ogg',
      '/sounds/rain/rain2.ogg',
      '/sounds/rain/rain3.ogg',
      '/sounds/rain/rain4.ogg',
      '/sounds/rain/rain5.ogg',
      '/sounds/rain/rain6.ogg',
      '/sounds/rain/rain7.ogg',
      '/sounds/rain/rain8.ogg',
    ],
    gainScale: 0.78,
  },
  {
    id: 'thunder',
    label: 'Гроза',
    mode: 'thunder',
    clips: [
      '/sounds/thunder/thunder1.ogg',
      '/sounds/thunder/thunder2.ogg',
      '/sounds/thunder/thunder3.ogg',
    ],
    gainScale: 0.52,
  },
  {
    id: 'campfire',
    label: 'Костёр',
    mode: 'scatter',
    clips: [
      '/sounds/campfire/crackle1.ogg',
      '/sounds/campfire/crackle2.ogg',
      '/sounds/campfire/crackle3.ogg',
      '/sounds/campfire/crackle4.ogg',
      '/sounds/campfire/crackle5.ogg',
      '/sounds/campfire/crackle6.ogg',
    ],
    gainScale: 0.85,
  },
  {
    id: 'stream',
    label: 'Ручей',
    mode: 'scatter',
    clips: ['/sounds/water/water.ogg'],
    gainScale: 0.56,
  },
  {
    id: 'forest',
    label: 'Лес',
    mode: 'loop',
    clips: ['/sounds/nature/forest-wind.mp3'],
    gainScale: 0.68,
  },
  {
    id: 'night',
    label: 'Ночь',
    mode: 'loop',
    clips: ['/sounds/nature/night-crickets.mp3'],
    gainScale: 0.64,
  },
  {
    id: 'ocean',
    label: 'Океан',
    mode: 'loop',
    clips: ['/sounds/nature/ocean-waves.mp3'],
    gainScale: 0.66,
  },
];

interface OfflineSynthProfile {
  label: string;
  bpm: number;
  wave: OscillatorType;
  cutoffStart: number;
  cutoffEnd: number;
  hasDrums: boolean;
  hasArp: boolean;
  chords: number[][];
}

const OFFLINE_PROFILES: Record<Exclude<FocusSoundPreset, 'off'>, OfflineSynthProfile[]> = {
  lofi: [
    {
      label: 'Lo-Fi Rhodes · Cozy Radio',
      bpm: 72,
      wave: 'triangle',
      cutoffStart: 900,
      cutoffEnd: 350,
      hasDrums: true,
      hasArp: false,
      chords: [
        [293.66, 349.23, 440.0, 523.25, 659.25],
        [196.0, 246.94, 329.63, 349.23, 440.0],
        [261.63, 329.63, 392.0, 493.88, 587.33],
        [220.0, 261.63, 329.63, 392.0, 493.88],
      ],
    },
  ],
  chillhop: [
    {
      label: 'Jazz Lounge · Warm Radio',
      bpm: 80,
      wave: 'triangle',
      cutoffStart: 1180,
      cutoffEnd: 440,
      hasDrums: true,
      hasArp: true,
      chords: [
        [233.08, 293.66, 349.23, 440.0, 523.25],
        [196.0, 233.08, 293.66, 349.23, 440.0],
        [261.63, 311.13, 392.0, 466.16, 587.33],
        [174.61, 220.0, 293.66, 311.13, 392.0],
      ],
    },
  ],
  synth: [
    {
      label: 'ChillSynth · Night Horizon',
      bpm: 94,
      wave: 'sawtooth',
      cutoffStart: 1500,
      cutoffEnd: 500,
      hasDrums: true,
      hasArp: true,
      chords: [
        [220.0, 261.63, 329.63, 493.88],
        [174.61, 220.0, 261.63, 329.63],
        [261.63, 329.63, 392.0, 587.33],
        [196.0, 246.94, 293.66, 392.0],
      ],
    },
  ],
  ambient: [
    {
      label: 'Deep Space · Zen Pad',
      bpm: 50,
      wave: 'sine',
      cutoffStart: 600,
      cutoffEnd: 250,
      hasDrums: false,
      hasArp: true,
      chords: [
        [130.81, 196.0, 246.94, 293.66, 392.0],
        [146.83, 220.0, 261.63, 329.63, 392.0],
        [110.0, 164.81, 220.0, 246.94, 329.63],
        [174.61, 261.63, 329.63, 392.0, 493.88],
      ],
    },
  ],
};

interface ActiveNatureLayer {
  token: number;
  gain: GainNode;
  timers: number[];
  loopSource: AudioBufferSourceNode | null;
}

const VOL_STORAGE_KEY = 'aether_focus_vol_v3';
const NATURE_VOL_STORAGE_KEY = 'aether_nature_vol_v1';

class FocusAudioEngine {
  private sessionToken = 0;

  private channelIdxByPreset: Record<Exclude<FocusSoundPreset, 'off'>, number> = {
    lofi: 0,
    chillhop: 0,
    synth: 0,
    ambient: 0,
  };

  private ctx: AudioContext | null = null;
  private natureBufferCache = new Map<NatureSoundId, AudioBuffer[]>();
  private natureLoadingMap = new Map<NatureSoundId, Promise<AudioBuffer[]>>();
  private activeNatureLayers = new Map<NatureSoundId, ActiveNatureLayer>();
  private natureTokenSeed = 0;

  private synthGain: GainNode | null = null;
  private synthTimer: number | null = null;

  private nativeRadioActive = false;
  private radioListenersBound = false;
  private radioConnectTimer: number | null = null;
  private radioAttemptCount = 0;

  private activePreset: FocusSoundPreset = 'off';
  private activeUrl = '';
  private volume = 0.42;
  private preMuteVolume = 0.42;
  private natureVolume = 0.56;
  private preMuteNatureVolume = 0.56;
  private status: FocusAudioSnapshot['status'] = 'idle';
  private debugNote = '';

  private presetListeners = new Set<(preset: FocusSoundPreset) => void>();
  private stateListeners = new Set<(snap: FocusAudioSnapshot) => void>();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const savedVol = parseFloat(window.localStorage.getItem(VOL_STORAGE_KEY) || '');
        if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
          this.volume = savedVol;
          if (savedVol > 0.03) this.preMuteVolume = savedVol;
        }
        const savedNat = parseFloat(window.localStorage.getItem(NATURE_VOL_STORAGE_KEY) || '');
        if (Number.isFinite(savedNat) && savedNat >= 0 && savedNat <= 1) {
          this.natureVolume = savedNat;
          if (savedNat > 0.03) this.preMuteNatureVolume = savedNat;
        }
      } catch {}
    }
  }

  public getPreset(): FocusSoundPreset {
    return this.activePreset;
  }

  public isAnyActive(): boolean {
    return this.activePreset !== 'off' || this.activeNatureLayers.size > 0;
  }

  public getSnapshot(): FocusAudioSnapshot {
    let stationLabel = 'Тишина · Режим концентрации';
    let channelIndex = 0;
    let channelCount = 1;
    const activeNature = Array.from(this.activeNatureLayers.keys());

    if (this.activePreset !== 'off') {
      const channels = STREAM_CHANNELS[this.activePreset];
      channelCount = channels.length;
      channelIndex = this.channelIdxByPreset[this.activePreset] % channelCount;
      if (this.status === 'offline-synth') {
        const profiles = OFFLINE_PROFILES[this.activePreset];
        stationLabel = profiles[channelIndex % profiles.length].label;
      } else {
        stationLabel = channels[channelIndex].name;
      }
    } else if (activeNature.length > 0) {
      const names = activeNature.map(
        (id) => NATURE_CATALOG.find((n) => n.id === id)?.label || id
      );
      stationLabel =
        activeNature.length === 1 && activeNature[0] === 'rain'
          ? 'Уютный дождь (Minecraft)'
          : `Природа · ${names.join(' + ')}`;
    }

    return {
      preset: this.activePreset,
      rainLayer: this.activeNatureLayers.has('rain'),
      activeNature,
      volume: this.volume,
      natureVolume: this.natureVolume,
      status: this.status,
      stationLabel,
      activeUrl: this.activeUrl,
      channelIndex,
      channelCount,
      debugNote: this.debugNote || undefined,
    };
  }

  public subscribe(cb: (preset: FocusSoundPreset) => void): () => void {
    this.presetListeners.add(cb);
    return () => this.presetListeners.delete(cb);
  }

  public subscribeState(cb: (snap: FocusAudioSnapshot) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const cb of this.presetListeners) {
      try {
        cb(this.activePreset);
      } catch {}
    }
    for (const cb of this.stateListeners) {
      try {
        cb(snap);
      } catch {}
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Logarithmic / perceptual dB curve (v^2.5): 0% = true silence, 10% = soft whisper, 50% = natural half, 100% = full
  private perceptualGain(sliderPos: number): number {
    const clamped = Math.max(0, Math.min(1, sliderPos));
    if (clamped <= 0.005) return 0;
    return Math.pow(clamped, 2.5);
  }

  private computeNatureTargetGain(id: NatureSoundId, baseVol = this.natureVolume): number {
    const def = NATURE_CATALOG.find((d) => d.id === id);
    const scale = def ? def.gainScale : 0.7;
    const p = this.perceptualGain(baseVol);
    const duckFactor = this.activePreset === 'off' ? 1.0 : 0.72;
    return p * scale * duckFactor;
  }

  public toggleMute(): void {
    if (this.volume > 0.005) {
      this.preMuteVolume = this.volume;
      this.setVolume(0);
    } else {
      this.setVolume(this.preMuteVolume > 0.05 ? this.preMuteVolume : 0.42);
    }
  }

  public toggleNatureMute(): void {
    if (this.natureVolume > 0.005) {
      this.preMuteNatureVolume = this.natureVolume;
      this.setNatureVolume(0);
    } else {
      this.setNatureVolume(this.preMuteNatureVolume > 0.05 ? this.preMuteNatureVolume : 0.56);
    }
  }

  public setVolume(nextVol: number): void {
    const v = Math.max(0, Math.min(1, nextVol));
    this.volume = v;
    if (v > 0.03) this.preMuteVolume = v;
    try {
      window.localStorage.setItem(VOL_STORAGE_KEY, v.toFixed(3));
    } catch {}

    const pGain = this.perceptualGain(v);
    try {
      const w = window as unknown as {
        __TAURI__?: { core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
      };
      void w.__TAURI__?.core?.invoke?.('set_live_radio_volume', { gain: pGain });
    } catch {}
    if (this.synthGain && this.ctx) {
      this.synthGain.gain.setTargetAtTime(pGain * 0.28, this.ctx.currentTime, 0.05);
    }
    // If user only has nature running and tweaks unified volume via E2E or legacy call, sync if natureVolume untouched
    this.notify();
  }

  public setNatureVolume(nextVol: number): void {
    const v = Math.max(0, Math.min(1, nextVol));
    this.natureVolume = v;
    if (v > 0.03) this.preMuteNatureVolume = v;
    try {
      window.localStorage.setItem(NATURE_VOL_STORAGE_KEY, v.toFixed(3));
    } catch {}

    if (this.ctx) {
      for (const [id, layer] of this.activeNatureLayers.entries()) {
        layer.gain.gain.setTargetAtTime(this.computeNatureTargetGain(id, v), this.ctx.currentTime, 0.05);
      }
    }
    this.notify();
  }

  private refreshAllNatureGains(): void {
    if (!this.ctx) return;
    for (const [id, layer] of this.activeNatureLayers.entries()) {
      layer.gain.gain.setTargetAtTime(this.computeNatureTargetGain(id), this.ctx.currentTime, 0.1);
    }
  }

  public toggleNature(id: NatureSoundId): void {
    this.setNature(id, !this.activeNatureLayers.has(id));
  }

  public setNature(id: NatureSoundId, enable: boolean): void {
    const currentlyOn = this.activeNatureLayers.has(id);
    if (currentlyOn === enable) return;

    if (enable) {
      void this.startNatureLayer(id);
      if (this.activePreset === 'off') {
        this.status = 'live';
      }
    } else {
      this.stopNatureLayer(id);
      if (this.activePreset === 'off' && this.activeNatureLayers.size === 0) {
        this.status = 'idle';
      }
    }
    this.notify();
  }

  public clearAllNature(): void {
    for (const id of Array.from(this.activeNatureLayers.keys())) {
      this.stopNatureLayer(id);
    }
    if (this.activePreset === 'off') {
      this.status = 'idle';
    }
    this.notify();
  }

  // Backward-compatible Rain helpers
  public toggleRainLayer(): void {
    this.toggleNature('rain');
  }

  public setRainLayer(enable: boolean): void {
    this.setNature('rain', enable);
  }

  private async loadNatureBuffers(ctx: AudioContext, id: NatureSoundId): Promise<AudioBuffer[]> {
    if (this.natureBufferCache.has(id)) {
      return this.natureBufferCache.get(id)!;
    }
    if (this.natureLoadingMap.has(id)) {
      return this.natureLoadingMap.get(id)!;
    }
    const def = NATURE_CATALOG.find((d) => d.id === id);
    if (!def) return [];

    const p = (async () => {
      const decoded: AudioBuffer[] = [];
      await Promise.all(
        def.clips.map(async (path) => {
          try {
            const resp = await fetch(path);
            if (!resp.ok) return;
            const arr = await resp.arrayBuffer();
            const buf = await ctx.decodeAudioData(arr);
            decoded.push(buf);
          } catch {}
        })
      );
      if (decoded.length > 0) {
        this.natureBufferCache.set(id, decoded);
      }
      return decoded;
    })();

    this.natureLoadingMap.set(id, p);
    try {
      return await p;
    } finally {
      this.natureLoadingMap.delete(id);
    }
  }

  private async startNatureLayer(id: NatureSoundId): Promise<void> {
    this.stopNatureLayer(id);
    const ctx = this.ensureContext();
    if (!ctx) return;

    const def = NATURE_CATALOG.find((d) => d.id === id);
    if (!def) return;

    const token = ++this.natureTokenSeed;
    const master = ctx.createGain();
    const target = this.computeNatureTargetGain(id);
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(Math.max(0.0001, target), ctx.currentTime + 0.45);
    master.connect(ctx.destination);

    const layer: ActiveNatureLayer = {
      token,
      gain: master,
      timers: [],
      loopSource: null,
    };
    this.activeNatureLayers.set(id, layer);
    this.notify();

    const buffers = await this.loadNatureBuffers(ctx, id);
    const active = this.activeNatureLayers.get(id);
    if (!active || active.token !== token || buffers.length === 0 || !this.ctx) return;

    if (def.mode === 'loop') {
      const src = this.ctx.createBufferSource();
      src.buffer = buffers[0];
      src.loop = true;
      src.connect(master);
      src.start(this.ctx.currentTime);
      active.loopSource = src;
      return;
    }

    if (def.mode === 'thunder') {
      // Authentic distant Minecraft thunderclaps: first gentle rumble immediately, then every 8-18s
      let lastIdx = -1;
      const fireThunder = () => {
        const cur = this.activeNatureLayers.get(id);
        if (!cur || cur.token !== token || !this.ctx) return;
        let idx = Math.floor(Math.random() * buffers.length);
        if (buffers.length > 1 && idx === lastIdx) idx = (idx + 1) % buffers.length;
        lastIdx = idx;

        const now = this.ctx.currentTime;
        const rate = 0.82 + Math.random() * 0.22;
        const src = this.ctx.createBufferSource();
        src.buffer = buffers[idx];
        src.playbackRate.setValueAtTime(rate, now);

        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1100 + Math.random() * 900, now);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.55 + Math.random() * 0.4, now);

        if (typeof this.ctx.createStereoPanner === 'function') {
          const pan = this.ctx.createStereoPanner();
          pan.pan.setValueAtTime(Math.random() * 0.7 - 0.35, now);
          src.connect(lp);
          lp.connect(env);
          env.connect(pan);
          pan.connect(master);
        } else {
          src.connect(lp);
          lp.connect(env);
          env.connect(master);
        }

        src.start(now);
        const nextDelayMs = 7500 + Math.round(Math.random() * 10500);
        const tid = window.setTimeout(fireThunder, nextDelayMs);
        cur.timers.push(tid);
      };
      fireThunder();
      return;
    }

    // Scatter mode (Authentic Minecraft Rain, Cozy Campfire Crackle, Mountain Stream):
    // Dual overlapping stereo streams with pitch variation (0.94..1.05) and crossfades!
    const spawnScatterVoice = (panSign: number, gainPeak: number) => {
      let lastIdx = -1;
      const stepVoice = (panVal: number) => {
        const cur = this.activeNatureLayers.get(id);
        if (!cur || cur.token !== token || !this.ctx) return;

        let idx = Math.floor(Math.random() * buffers.length);
        if (buffers.length > 1 && idx === lastIdx) idx = (idx + 1) % buffers.length;
        lastIdx = idx;
        const buf = buffers[idx];

        const now = this.ctx.currentTime;
        const rate = 0.93 + Math.random() * 0.11;
        const dur = buf.duration / rate;
        const cf = Math.min(0.42, dur * 0.28);

        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(rate, now);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(gainPeak, now + cf);
        env.gain.setValueAtTime(gainPeak, Math.max(now + cf, now + dur - cf));
        env.gain.linearRampToValueAtTime(0.0001, now + dur);

        if (typeof this.ctx.createStereoPanner === 'function') {
          const pan = this.ctx.createStereoPanner();
          pan.pan.setValueAtTime(panVal, now);
          src.connect(env);
          env.connect(pan);
          pan.connect(master);
        } else {
          src.connect(env);
          env.connect(master);
        }

        src.start(now);
        src.stop(now + dur + 0.03);

        const nextMs = Math.max(220, Math.round((dur - cf) * 1000));
        const tid = window.setTimeout(() => stepVoice(-panVal), nextMs);
        cur.timers.push(tid);
      };
      stepVoice(panSign);
    };

    spawnScatterVoice(-0.18, 0.76);
    const secondTid = window.setTimeout(() => {
      const cur = this.activeNatureLayers.get(id);
      if (!cur || cur.token !== token) return;
      spawnScatterVoice(0.2, 0.58);
    }, 520);
    active.timers.push(secondTid);
  }

  private stopNatureLayer(id: NatureSoundId): void {
    const layer = this.activeNatureLayers.get(id);
    if (!layer) return;
    this.activeNatureLayers.delete(id);
    layer.token = -1;
    for (const tid of layer.timers) {
      window.clearTimeout(tid);
    }
    layer.timers = [];

    const src = layer.loopSource;
    const gain = layer.gain;
    if (this.ctx) {
      try {
        const now = this.ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.2);
        window.setTimeout(() => {
          try {
            src?.stop();
            src?.disconnect();
          } catch {}
          try {
            gain.disconnect();
          } catch {}
        }, 240);
      } catch {}
    }
  }

  private startOfflineLoFiSynth(preset: Exclude<FocusSoundPreset, 'off'>): void {
    this.stopOfflineLoFiSynth();
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.status = 'offline-synth';
    this.notify();

    const profiles = OFFLINE_PROFILES[preset];
    const profile = profiles[this.channelIdxByPreset[preset] % profiles.length];

    const master = ctx.createGain();
    master.gain.value = this.perceptualGain(this.volume) * 0.28;
    master.connect(ctx.destination);
    this.synthGain = master;

    const beatSec = 60 / profile.bpm;
    const barMs = Math.round(beatSec * 4 * 1000);
    const barDur = beatSec * 4;
    let step = 0;

    const playBar = () => {
      if (!this.ctx || !this.synthGain) return;
      const now = this.ctx.currentTime;
      const notes = profile.chords[step % profile.chords.length];
      step++;

      for (const freq of notes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const flt = ctx.createBiquadFilter();

        osc.type = profile.wave;
        osc.frequency.setValueAtTime(freq * (0.998 + Math.random() * 0.004), now);

        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(profile.cutoffStart, now);
        flt.frequency.exponentialRampToValueAtTime(profile.cutoffEnd, now + barDur * 0.92);

        const peakGain = (profile.wave === 'sawtooth' ? 0.1 : 0.17) / notes.length;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peakGain, now + (profile.hasDrums ? 0.09 : 0.45));
        env.gain.exponentialRampToValueAtTime(0.0008, now + barDur * 1.04);

        osc.connect(flt);
        flt.connect(env);
        env.connect(master);
        osc.start(now);
        osc.stop(now + barDur * 1.06);
      }

      const rootSub = ctx.createOscillator();
      const subEnv = ctx.createGain();
      rootSub.type = 'sine';
      rootSub.frequency.setValueAtTime(notes[0] * 0.5, now);
      subEnv.gain.setValueAtTime(0.0001, now);
      subEnv.gain.linearRampToValueAtTime(0.11, now + 0.08);
      subEnv.gain.exponentialRampToValueAtTime(0.001, now + barDur * 0.95);
      rootSub.connect(subEnv);
      subEnv.connect(master);
      rootSub.start(now);
      rootSub.stop(now + barDur);

      if (profile.hasDrums) {
        for (let b = 0; b < 4; b++) {
          const swing = preset === 'synth' ? 0 : b % 2 === 1 ? 0.024 : 0;
          const tBeat = now + b * beatSec + swing;
          if (b === 0 || b === 2) {
            const kick = ctx.createOscillator();
            const kEnv = ctx.createGain();
            kick.type = 'sine';
            kick.frequency.setValueAtTime(preset === 'synth' ? 132 : 116, tBeat);
            kick.frequency.exponentialRampToValueAtTime(43, tBeat + 0.11);
            kEnv.gain.setValueAtTime(0.15, tBeat);
            kEnv.gain.exponentialRampToValueAtTime(0.001, tBeat + 0.16);
            kick.connect(kEnv);
            kEnv.connect(master);
            kick.start(tBeat);
            kick.stop(tBeat + 0.18);
          } else {
            const snLen = Math.floor(ctx.sampleRate * 0.085);
            const snBuf = ctx.createBuffer(1, snLen, ctx.sampleRate);
            const d = snBuf.getChannelData(0);
            for (let i = 0; i < snLen; i++) {
              d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (snLen * 0.28));
            }
            const snSrc = ctx.createBufferSource();
            snSrc.buffer = snBuf;
            const snFlt = ctx.createBiquadFilter();
            snFlt.type = 'bandpass';
            snFlt.frequency.value = preset === 'synth' ? 1450 : 1120;
            snFlt.Q.value = 0.9;
            const snGain = ctx.createGain();
            snGain.gain.value = 0.068;
            snSrc.connect(snFlt);
            snFlt.connect(snGain);
            snGain.connect(master);
            snSrc.start(tBeat);
          }
        }
      }
    };

    playBar();
    this.synthTimer = window.setInterval(playBar, barMs);
  }

  private stopOfflineLoFiSynth(): void {
    if (this.synthTimer) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.synthGain) {
      try {
        this.synthGain.disconnect();
      } catch {}
      this.synthGain = null;
    }
  }

  private cleanupRadioNodes(stopBackend = true): void {
    if (this.radioConnectTimer) {
      window.clearTimeout(this.radioConnectTimer);
      this.radioConnectTimer = null;
    }
    this.nativeRadioActive = false;

    if (stopBackend) {
      try {
        const w = window as unknown as {
          __TAURI__?: { core?: { invoke?: (cmd: string) => Promise<unknown> } };
        };
        void w.__TAURI__?.core?.invoke?.('stop_live_radio_stream');
      } catch {}
    }
  }

  public stop(): void {
    this.sessionToken++;
    this.activePreset = 'off';
    this.activeUrl = '';
    this.status = 'idle';
    this.cleanupRadioNodes();
    this.stopOfflineLoFiSynth();
    for (const id of Array.from(this.activeNatureLayers.keys())) {
      this.stopNatureLayer(id);
    }
    this.notify();
  }

  public nextChannel(): void {
    const targetPreset: Exclude<FocusSoundPreset, 'off'> =
      this.activePreset === 'off' ? 'lofi' : this.activePreset;
    const count = STREAM_CHANNELS[targetPreset].length;
    this.channelIdxByPreset[targetPreset] = (this.channelIdxByPreset[targetPreset] + 1) % count;
    this.launchLiveRadio(targetPreset);
  }

  public start(preset: FocusSoundPreset): void {
    if (preset === 'off') {
      this.sessionToken++;
      this.activePreset = 'off';
      this.activeUrl = '';
      this.cleanupRadioNodes();
      this.stopOfflineLoFiSynth();
      this.refreshAllNatureGains();
      this.status = this.activeNatureLayers.size > 0 ? 'live' : 'idle';
      this.notify();
      return;
    }

    if (
      this.activePreset === preset &&
      (this.nativeRadioActive || this.synthTimer || this.status === 'buffering')
    ) {
      const count = STREAM_CHANNELS[preset].length;
      if (count > 1) {
        this.channelIdxByPreset[preset] = (this.channelIdxByPreset[preset] + 1) % count;
      }
      this.launchLiveRadio(preset);
      return;
    }

    this.launchLiveRadio(preset);
  }

  private bindTauriRadioEvents(): void {
    if (this.radioListenersBound || typeof window === 'undefined') return;
    const w = window as unknown as {
      __TAURI__?: {
        event?: {
          listen?: <T>(
            ev: string,
            cb: (e: { payload: T }) => void
          ) => Promise<() => void>;
        };
      };
    };
    const listen = w.__TAURI__?.event?.listen;
    if (!listen) return;
    this.radioListenersBound = true;

    void listen<{ sessionId: number }>('radio:live', (ev) => {
      if (ev.payload.sessionId !== this.sessionToken || this.activePreset === 'off') return;
      if (this.radioConnectTimer) {
        window.clearTimeout(this.radioConnectTimer);
        this.radioConnectTimer = null;
      }
      this.nativeRadioActive = true;
      this.status = 'live';
      this.debugNote = '';
      this.notify();
    });

    void listen<{ sessionId: number; error: string }>('radio:error', (ev) => {
      const { sessionId, error } = ev.payload;
      if (sessionId !== this.sessionToken || this.activePreset === 'off') return;
      this.debugNote = error;
      this.fallbackNextRadioChannel(sessionId);
    });
  }

  private fallbackNextRadioChannel(token: number): void {
    if (token !== this.sessionToken || this.activePreset === 'off') return;
    const preset = this.activePreset;
    const channels = STREAM_CHANNELS[preset];
    this.radioAttemptCount++;
    if (this.radioAttemptCount >= channels.length) {
      this.cleanupRadioNodes();
      this.startOfflineLoFiSynth(preset);
      return;
    }
    this.channelIdxByPreset[preset] = (this.channelIdxByPreset[preset] + 1) % channels.length;
    this.startChannelOnBackend(preset, token);
  }

  private launchLiveRadio(preset: Exclude<FocusSoundPreset, 'off'>): void {
    this.bindTauriRadioEvents();
    const token = ++this.sessionToken;
    this.cleanupRadioNodes();
    this.stopOfflineLoFiSynth();
    this.activePreset = preset;
    this.radioAttemptCount = 0;
    this.status = 'buffering';
    this.refreshAllNatureGains();
    this.notify();

    this.startChannelOnBackend(preset, token);
  }

  private startChannelOnBackend(preset: Exclude<FocusSoundPreset, 'off'>, token: number): void {
    if (token !== this.sessionToken || this.activePreset !== preset) return;
    const channels = STREAM_CHANNELS[preset];
    const idx = this.channelIdxByPreset[preset] % channels.length;
    const channel = channels[idx];
    this.activeUrl = channel.url;
    this.cleanupRadioNodes(false);
    this.notify();

    const w = window as unknown as {
      __TAURI__?: {
        core?: {
          invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      };
    };
    const invoke = w.__TAURI__?.core?.invoke;
    if (!invoke) {
      this.startOfflineLoFiSynth(preset);
      return;
    }

    this.radioConnectTimer = window.setTimeout(() => {
      if (token === this.sessionToken && this.status !== 'live') {
        this.debugNote = `timeout:${channel.name}`;
        this.fallbackNextRadioChannel(token);
      }
    }, 8000);

    invoke('start_live_radio_stream', {
      url: channel.url,
      sessionId: token,
      gain: this.perceptualGain(this.volume),
    }).catch((err) => {
      if (token !== this.sessionToken) return;
      this.debugNote = err instanceof Error ? err.message : String(err);
      this.fallbackNextRadioChannel(token);
    });
  }
}

export const focusAudio = new FocusAudioEngine();
