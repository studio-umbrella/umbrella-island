import {
  EyedropperEvent,
  IslandSettings,
  LocalAiProbe,
  MediaInfo,
  ShelfFile,
  UpdateCheckResult,
  UpdateProgressEvent,
  VisibilityInfo,
} from '../types';

interface TauriGlobal {
  core: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event: {
    listen: <T = unknown>(
      event: string,
      handler: (ev: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobal;
    __TAURI_INTERNALS__?: unknown;
  }
}

function createEventHub(tauri: TauriGlobal) {
  const subscribers = new Map<string, Set<(payload: unknown) => void>>();
  const boundChannels = new Set<string>();

  const ensureChannel = (eventName: string) => {
    if (boundChannels.has(eventName)) return;
    boundChannels.add(eventName);
    tauri.event
      .listen(eventName, (ev) => {
        const set = subscribers.get(eventName);
        if (!set || set.size === 0) return;
        for (const fn of Array.from(set)) {
          try {
            fn(ev.payload);
          } catch {}
        }
      })
      .catch(() => {
        boundChannels.delete(eventName);
      });
  };

  // Pre-bind all core channels once at boot so every subscriber attaches in 0ms synchronously!
  for (const ch of [
    'ai:stream-chunk',
    'bridge:media',
    'bridge:audio',
    'bridge:telemetry',
    'bridge:clipboard',
    'bridge:proximity',
    'bridge:visibility',
    'bridge:keep-awake',
    'bridge:eyedropper',
    'island:settings',
    'island:command',
    'tauri://drag-enter',
    'tauri://drag-leave',
    'tauri://drag-drop',
  ]) {
    ensureChannel(ch);
  }

  return function subscribe<T>(eventName: string, cb: (data: T) => void): () => void {
    ensureChannel(eventName);
    let set = subscribers.get(eventName);
    if (!set) {
      set = new Set();
      subscribers.set(eventName, set);
    }
    const wrapped = (payload: unknown) => cb(payload as T);
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  };
}

export function initTauriBridgeIfPresent(): void {
  if (typeof window === 'undefined' || window.islandAPI) return;
  const tauri = window.__TAURI__;
  if (!tauri) return;

  const invokeSafe = <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
    tauri.core.invoke<T>(cmd, args);

  const subEvent = createEventHub(tauri);
  let cachedArtwork: string | null = null;

  window.islandAPI = {
    setHitRegions: (regions) => {
      invokeSafe('set_hit_regions', { regions }).catch(() => {});
    },
    setForceInteractive: (active) => {
      invokeSafe('set_force_interactive', { active }).catch(() => {});
    },
    focusWindow: () => {
      invokeSafe('focus_island_window').catch(() => {});
    },
    sendBridgeCmd: (cmdObj) => {
      invokeSafe('send_bridge_cmd', { cmdObj }).catch(() => {});
    },
    getSettings: () => invokeSafe<IslandSettings>('get_settings'),
    updateSettings: (patch) => {
      invokeSafe('update_settings', { patch }).catch(() => {});
    },
    writeClipboard: (text) => {
      invokeSafe('write_clipboard', { text }).catch(() => {});
    },
    openExternal: (url) => {
      invokeSafe('open_external', { url }).catch(() => {});
    },
    openRcAuthWindow: (url) => {
      if (url) invokeSafe('open_external', { url }).catch(() => {});
    },
    checkAiSessions: () => Promise.resolve({}),
    probeLocalAi: () => invokeSafe<LocalAiProbe>('probe_local_ai'),
    streamAiChat: (payload) => {
      invokeSafe('stream_ai_chat', { payload }).catch(() => {});
    },
    cancelAiStream: (requestId) => {
      invokeSafe('cancel_ai_stream', { requestId }).catch(() => {});
    },
    onAiStreamChunk: (cb) => subEvent('ai:stream-chunk', cb),
    showItemInFolder: (filePath) => {
      invokeSafe('show_item_in_folder', { filePath }).catch(() => {});
    },
    pickFiles: () => invokeSafe<string[]>('pick_shelf_files'),
    inspectFiles: (filePaths) => invokeSafe<ShelfFile[]>('inspect_shelf_files', { filePaths }),
    captureScreenshot: () => invokeSafe<ShelfFile | null>('capture_screenshot'),
    startFileDrag: (filePath) => {
      invokeSafe('start_shelf_drag', { filePath }).catch(() => {});
    },
    getPathForFile: (file) => (file as unknown as { path?: string })?.path || '',

    onMedia: (cb) =>
      subEvent<MediaInfo | null>('bridge:media', (m) => {
        if (m) {
          if (m.artwork && m.artwork !== '__CACHED__') {
            cachedArtwork = m.artwork;
          } else if (m.artwork === '__CACHED__') {
            m = { ...m, artwork: cachedArtwork };
          } else {
            cachedArtwork = null;
          }
        } else {
          cachedArtwork = null;
        }
        cb(m);
      }),
    onAudio: (cb) => subEvent('bridge:audio', cb),
    onTelemetry: (cb) => subEvent('bridge:telemetry', cb),
    onClipboard: (cb) => subEvent('bridge:clipboard', cb),
    onProximity: (cb) => subEvent('bridge:proximity', cb),
    onSettings: (cb) => subEvent('island:settings', cb),
    onCommand: (cb) => subEvent('island:command', cb),
    getAppVersion: () => invokeSafe<string>('get_app_version'),
    checkForUpdates: () => invokeSafe<UpdateCheckResult>('check_for_updates'),
    installGithubUpdate: (downloadUrl, version) =>
      invokeSafe<void>('install_github_update', { downloadUrl, version }),
    onUpdateStatus: (cb) => subEvent<UpdateCheckResult>('island:update-status', cb),
    onUpdateProgress: (cb) => subEvent<UpdateProgressEvent>('island:update-progress', cb),
    setManualHidden: (hidden) => {
      invokeSafe('set_manual_hidden', { hidden }).catch(() => {});
    },
    setKeepAwake: (active) => {
      invokeSafe('set_keep_awake', { active }).catch(() => {});
    },
    startEyedropper: () => {
      invokeSafe('start_eyedropper').catch(() => {});
    },
    onVisibility: (cb) => subEvent<VisibilityInfo>('bridge:visibility', cb),
    onKeepAwake: (cb) => subEvent<{ active: boolean }>('bridge:keep-awake', cb),
    onEyedropper: (cb) => subEvent<EyedropperEvent>('bridge:eyedropper', cb),
    onNativeFileDrop: (cb) => {
      const u1 = subEvent<{ paths?: string[] }>('tauri://drag-enter', (p) =>
        cb({ type: 'enter', paths: p?.paths })
      );
      const u2 = subEvent('tauri://drag-leave', () => cb({ type: 'leave' }));
      const u3 = subEvent<{ paths?: string[] }>('tauri://drag-drop', (p) =>
        cb({ type: 'drop', paths: p?.paths || [] })
      );
      return () => {
        u1();
        u2();
        u3();
      };
    },
  };
}
