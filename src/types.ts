export interface MediaInfo {
  trackKey: string;
  title: string;
  artist: string;
  album: string;
  app: string;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  artwork: string | null;
}

export interface AudioInfo {
  volume: number;
  muted: boolean;
  peak: number;
  leftPeak: number;
  rightPeak: number;
  volChanged?: boolean;
}

export interface SystemInfo {
  cpu: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  hasBattery: boolean;
  batteryPercent: number;
  isCharging: boolean;
}

export interface PrivacyInfo {
  micActive: boolean;
  micApps: string[];
  camActive: boolean;
  camApps: string[];
}

export interface ShelfFile {
  path: string;
  name: string;
  size: number;
  isDirectory: boolean;
  ext: string;
  preview: string | null;
}

export interface ClipboardItem {
  id: string;
  text: string;
  timestamp: number;
  kind: 'url' | 'color' | 'code' | 'text';
  colorHex?: string;
  pinned?: boolean;
}

export type AiEngineId = 'claude' | 'deepseek' | 'antigravity' | 'gpt' | 'gemini' | 'ollama';

export interface IslandSettings {
  notchMode: boolean;
  scale: number;
  displayIndex: number;
  soundEnabled: boolean;
  lyricsEnabled: boolean;
  focusSilent?: boolean;
  autoHideFullscreen?: boolean;
  aiEngine?: AiEngineId;
  openaiApiKey?: string;
  geminiApiKey?: string;
  deepseekApiKey?: string;
  customModel?: string;
  autoUpdateEnabled?: boolean;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  downloadUrl: string | null;
  releaseNotes: string | null;
  htmlUrl: string | null;
  repo: string;
  branch: string;
  error: string | null;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'restarting';
  percent: number;
  version: string;
}

export interface VisibilityInfo {
  manualHidden: boolean;
  gameFullscreen: boolean;
  effectiveHidden: boolean;
}

export interface EyedropperEvent {
  active: boolean;
  picked?: boolean;
  hex: string;
  r?: number;
  g?: number;
  b?: number;
  x?: number;
  y?: number;
}

export interface LocalAiProbe {
  claudeCli: boolean;
  opencodeCli: boolean;
  antigravitySdk: boolean;
  ollama: { online: boolean; models: string[] };
  lmstudio: { online: boolean; models: string[] };
}

export type ActiveTab = 'media' | 'rc' | 'control' | 'shelf' | 'timer' | 'clipboard' | 'system';

export type HudToast =
  | { id: string; kind: 'volume'; volume: number; muted: boolean }
  | { id: string; kind: 'track'; title: string; artist: string; artwork: string | null; app: string }
  | { id: string; kind: 'privacy'; micActive: boolean; camActive: boolean; apps: string[] }
  | { id: string; kind: 'timer-done'; label: string }
  | { id: string; kind: 'clipboard'; preview: string }
  | { id: string; kind: 'shelf-added'; count: number }
  | { id: string; kind: 'custom'; title: string; subtitle: string; accent: string };

export interface LyricLine {
  timeSec: number;
  text: string;
}

declare global {
  interface Window {
    islandAPI?: {
      setHitRegions: (regions: Array<{ x: number; y: number; width: number; height: number }>) => void;
      setForceInteractive: (active: boolean) => void;
      focusWindow: () => void;
      sendBridgeCmd: (cmdObj: Record<string, unknown>) => void;
      getSettings: () => Promise<IslandSettings>;
      updateSettings: (patch: Partial<IslandSettings>) => void;
      writeClipboard: (text: string) => void;
      openExternal: (url: string) => void;
      openRcAuthWindow: (url?: string) => void;
      checkAiSessions: () => Promise<Record<string, boolean>>;
      probeLocalAi: () => Promise<LocalAiProbe>;
      streamAiChat: (payload: {
        requestId: string;
        prompt: string;
        messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
        backend: string;
        apiKey?: string;
        model?: string;
        sessionId?: string;
      }) => void;
      cancelAiStream: (requestId: string) => void;
      onAiStreamChunk: (
        cb: (data: {
          requestId: string;
          delta?: string;
          thinking?: string;
          tool?: string;
          sessionId?: string;
          resetSession?: boolean;
          done?: boolean;
          error?: string;
          cancelled?: boolean;
        }) => void
      ) => () => void;
      showItemInFolder: (filePath: string) => void;
      pickFiles: () => Promise<string[]>;
      inspectFiles: (filePaths: string[]) => Promise<ShelfFile[]>;
      captureScreenshot: () => Promise<ShelfFile | null>;
      startFileDrag: (filePath: string) => void;
      getPathForFile: (file: File) => string;
      onMedia: (cb: (data: MediaInfo | null) => void) => () => void;
      onAudio: (cb: (data: AudioInfo) => void) => () => void;
      onTelemetry: (cb: (data: { sys: SystemInfo; privacy: PrivacyInfo }) => void) => () => void;
      onClipboard: (cb: (data: { text: string; silent?: boolean }) => void) => () => void;
      onProximity: (cb: (data: { lx: number; ly: number; leftDown: boolean; inDragWakeZone: boolean }) => void) => () => void;
      onSettings: (cb: (data: IslandSettings) => void) => () => void;
      onCommand: (cb: (data: { action: string; tab?: ActiveTab; triggerUpdateCheck?: boolean }) => void) => () => void;
      getAppVersion?: () => Promise<string>;
      checkForUpdates?: () => Promise<UpdateCheckResult>;
      installGithubUpdate?: (downloadUrl: string, version: string) => Promise<void>;
      onUpdateStatus?: (cb: (data: UpdateCheckResult) => void) => () => void;
      onUpdateProgress?: (cb: (data: UpdateProgressEvent) => void) => () => void;
      setManualHidden?: (hidden: boolean) => void;
      setKeepAwake?: (active: boolean) => void;
      startEyedropper?: () => void;
      onVisibility?: (cb: (data: VisibilityInfo) => void) => () => void;
      onKeepAwake?: (cb: (data: { active: boolean }) => void) => () => void;
      onEyedropper?: (cb: (data: EyedropperEvent) => void) => () => void;
      onNativeFileDrop?: (
        cb: (ev: { type: 'enter' | 'leave' | 'drop'; paths?: string[] }) => void
      ) => () => void;
    };
  }
}
