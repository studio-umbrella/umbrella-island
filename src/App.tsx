import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'framer-motion';
import {
  Disc3,
  Bot,
  FolderUp,
  Timer as TimerIcon,
  Clipboard as ClipboardIcon,
  Activity,
  Pin,
  ChevronUp,
  Package,
  Play,
  Pause,
  EyeOff,
  Coffee,
  Pipette,
  Leaf,
} from 'lucide-react';
import {
  ActiveTab,
  AudioInfo,
  ClipboardItem,
  EyedropperEvent,
  HudToast,
  IslandSettings,
  LyricLine,
  MediaInfo,
  PrivacyInfo,
  ShelfFile,
  SystemInfo,
  UpdateCheckResult,
  UpdateProgressEvent,
  VisibilityInfo,
} from './types';
import { AccentPalette, extractPaletteFromArtwork } from './utils/colorExtractor';
import { soundFx } from './utils/soundFx';
import { focusAudio } from './utils/focusAudio';
import { fetchSyncedLyrics } from './utils/lyrics';
import { initAiStreamListener, useAiStore } from './utils/aiStore';
import { runFullE2eSuite } from './utils/e2eSelfTest';
import { AudioVisualizer } from './components/AudioVisualizer';
import { LiveMusicCanvas } from './components/LiveMusicCanvas';
import { MediaTab } from './components/MediaTab';
import { DropShelfTab } from './components/DropShelfTab';
import { TimerTab, formatTimerClock } from './components/TimerTab';
import { ControlTab } from './components/ControlTab';
import { ClipboardTab } from './components/ClipboardTab';
import { SystemTab } from './components/SystemTab';
import { HudView } from './components/HudView';
import { AntigravityRcTab } from './components/AntigravityRcTab';

const SPRING_ISLAND = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 31,
  mass: 0.76,
};

const SPRING_DROPLET = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 25,
  mass: 0.72,
};

function classifyClipboardText(text: string): Pick<ClipboardItem, 'kind' | 'colorHex'> {
  const trimmed = text.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return { kind: 'url' };
      }
    } catch {}
  }
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
    return { kind: 'color', colorHex: trimmed };
  }
  if (/[{};()=>]|function\s|const\s|import\s|<\/?[a-z]/i.test(trimmed)) {
    return { kind: 'code' };
  }
  return { kind: 'text' };
}

export const App: React.FC = () => {
  // OS Bridge States
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [audio, setAudio] = useState<AudioInfo>({
    volume: 70,
    muted: false,
    peak: 0,
    leftPeak: 0,
    rightPeak: 0,
  });
  const [sys, setSys] = useState<SystemInfo>({
    cpu: 9,
    ramPercent: 52,
    ramUsedGb: 8.2,
    ramTotalGb: 16,
    hasBattery: false,
    batteryPercent: 100,
    isCharging: true,
  });
  const [cpuHistory, setCpuHistory] = useState<number[]>(() => [8, 11, 9, 14, 12, 10, 15, 11, 9, 12]);
  const [privacy, setPrivacy] = useState<PrivacyInfo>({
    micActive: false,
    micApps: [],
    camActive: false,
    camApps: [],
  });
  const [settings, setSettings] = useState<IslandSettings>({
    notchMode: false,
    scale: 1.0,
    displayIndex: 0,
    soundEnabled: true,
    lyricsEnabled: true,
  });

  // UI & Alive Micro-Physics States
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('media');
  const [zenActive, setZenActive] = useState(() => focusAudio.isAnyActive());
  useEffect(() => {
    setZenActive(focusAudio.isAnyActive());
    return focusAudio.subscribeState((s) => setZenActive(s.preset !== 'off' || s.activeNature.length > 0));
  }, []);
  const { streamingId: aiStreamingId } = useAiStore();
  const aiGenerating = !!aiStreamingId;
  const [seedAiDemo, setSeedAiDemo] = useState<'chat' | 'picker' | null>(null);
  const [externalAiDraft, setExternalAiDraft] = useState<{ id: number; text: string } | null>(null);
  const [isCapturingScreenshot, setIsCapturingScreenshot] = useState(false);
  const [compactArtErr, setCompactArtErr] = useState(false);
  const debugFreezeRef = useRef(false);
  const isPickingFilesRef = useRef(false);
  const [visibility, setVisibility] = useState<VisibilityInfo>({
    manualHidden: false,
    gameFullscreen: false,
    effectiveHidden: false,
  });
  const [keepAwake, setKeepAwake] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const notifiedUpdateVerRef = useRef<string>('');
  const [eyedropper, setEyedropper] = useState<EyedropperEvent>({
    active: false,
    hex: '#8B5CF6',
    r: 139,
    g: 92,
    b: 246,
  });
  const [magnetOffset, setMagnetOffset] = useState<{ x: number; y: number; near: boolean }>({
    x: 0,
    y: 0,
    near: false,
  });
  const [jellyPulse, setJellyPulse] = useState(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  // Palette & Lyrics
  const [palette, setPalette] = useState<AccentPalette>({
    primary: '#8b5cf6',
    secondary: '#38bdf8',
    rgb: [139, 92, 246],
  });
  const [lyrics, setLyrics] = useState<LyricLine[] | null>(null);

  // Drop Shelf
  const [shelfFiles, setShelfFiles] = useState<ShelfFile[]>([]);

  // Live Timer
  const [timerTotalSec, setTimerTotalSec] = useState(0);
  const [timerRemainingSec, setTimerRemainingSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerLabel, setTimerLabel] = useState('Фокус');

  // Clipboard Vault
  const [clipboardItems, setClipboardItems] = useState<ClipboardItem[]>([]);

  // Transient HUD Toast
  const [hudToast, setHudToast] = useState<HudToast | null>(null);
  const hudTimeoutRef = useRef<number | null>(null);

  // Clock with living colon pulse
  const [nowDate, setNowDate] = useState(() => new Date());
  const [colonBright, setColonBright] = useState(true);

  // Refs for hit-region & dynamic height measurement
  const shellRef = useRef<HTMLDivElement | null>(null);
  const detachedRef = useRef<HTMLDivElement | null>(null);
  const expandedContentRef = useRef<HTMLDivElement | null>(null);
  const [expandedHeight, setExpandedHeight] = useState(148);

  const hoverEnterTimerRef = useRef<number | null>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);
  const lastTrackKeyRef = useRef<string>('');
  const seekGraceUntilRef = useRef<number>(0);
  const prevPrivacyRef = useRef<{ mic: boolean; cam: boolean }>({ mic: false, cam: false });

  // Live refs so IPC listeners mount once and never thrash on state updates
  const stateRef = useRef({
    isExpanded,
    isPinned,
    isDraggingFiles,
    activeTab,
    notchMode: settings.notchMode,
    focusSilent: !!settings.focusSilent,
    audio,
  });
  stateRef.current = {
    isExpanded,
    isPinned,
    isDraggingFiles,
    activeTab,
    notchMode: settings.notchMode,
    focusSilent: !!settings.focusSilent,
    audio,
  };

  const clearHoverTimers = useCallback(() => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
  }, []);

  const handleHideIsland = useCallback(() => {
    clearHoverTimers();
    setIsPinned(false);
    setIsExpanded(false);
    window.islandAPI?.setManualHidden?.(true);
  }, [clearHoverTimers]);

  const handleStartEyedropper = useCallback(() => {
    clearHoverTimers();
    setIsPinned(false);
    setIsExpanded(false);
    window.islandAPI?.startEyedropper?.();
  }, [clearHoverTimers]);

  const handleToggleKeepAwake = useCallback(() => {
    setKeepAwake((prev) => {
      const next = !prev;
      window.islandAPI?.setKeepAwake?.(next);
      return next;
    });
  }, []);

  const handleConsumeExternalDraft = useCallback(() => setExternalAiDraft(null), []);
  const handleConsumeSeedDemo = useCallback(() => setSeedAiDemo(null), []);

  const handleCheckUpdates = useCallback(async () => {
    const api = window.islandAPI;
    if (!api?.checkForUpdates) return;
    setCheckingUpdate(true);
    try {
      const res = await api.checkForUpdates();
      setUpdateStatus(res);
    } catch (err) {
      setUpdateStatus((prev) =>
        prev
          ? { ...prev, error: String(err) }
          : {
              currentVersion: '2.0.0',
              latestVersion: null,
              updateAvailable: false,
              downloadUrl: null,
              releaseNotes: null,
              htmlUrl: null,
              repo: 'studio-umbrella/umbrella-island',
              branch: 'release',
              error: String(err),
            }
      );
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  const handleInstallUpdate = useCallback(
    async (downloadUrl: string, version: string) => {
      const api = window.islandAPI;
      if (!api?.installGithubUpdate) return;
      setUpdateProgress({ stage: 'downloading', percent: 2, version });
      try {
        await api.installGithubUpdate(downloadUrl, version);
      } catch (err) {
        setUpdateProgress(null);
        setUpdateStatus((prev) => (prev ? { ...prev, error: String(err) } : prev));
      }
    },
    []
  );

  const handleUpdateSettings = useCallback((patch: Partial<IslandSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    window.islandAPI?.updateSettings(patch);
  }, []);

  const handleCopyText = useCallback(
    (txt: string) => {
      window.islandAPI?.writeClipboard(txt);
      showHud({ id: `ai-cp-${Date.now()}`, kind: 'clipboard', preview: txt.slice(0, 34) }, 1400);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleSendToAi = useCallback(
    (draftText: string) => {
      clearHoverTimers();
      setExternalAiDraft({ id: Date.now(), text: draftText });
      setActiveTab('rc');
      setIsExpanded(true);
      setIsPinned(true);
      window.islandAPI?.focusWindow();
    },
    [clearHoverTimers]
  );

  const triggerJelly = useCallback(() => {
    setJellyPulse((c) => c + 1);
  }, []);

  const showHud = useCallback((toast: HudToast, durationMs = 1900, playChime = false) => {
    const isSilent = stateRef.current.focusSilent;
    // In Focus Silent mode suppress ambient popups (privacy/track/clipboard), still keep explicit volume feedback
    if (isSilent && toast.kind !== 'volume' && toast.kind !== 'custom') return;
    if (hudTimeoutRef.current) window.clearTimeout(hudTimeoutRef.current);
    setHudToast(toast);
    triggerJelly();
    if (playChime && !isSilent) soundFx.playToast();
    hudTimeoutRef.current = window.setTimeout(() => {
      setHudToast(null);
    }, durationMs);
  }, [triggerJelly]);

  const handleCaptureScreenshot = useCallback(async () => {
    const api = window.islandAPI;
    if (!api || isCapturingScreenshot) return;
    setIsCapturingScreenshot(true);
    try {
      const snapped = await api.captureScreenshot();
      if (snapped) {
        soundFx.playDropSnap();
        setShelfFiles((prev) => [
          snapped,
          ...prev.filter((x) => x.path.toLowerCase() !== snapped.path.toLowerCase()),
        ]);
        showHud(
          {
            id: `snap-${Date.now()}`,
            kind: 'custom',
            title: 'Скриншот сохранён',
            subtitle: 'На полке и в буфере',
            accent: '#38bdf8',
          },
          2100
        );
      }
    } finally {
      setIsCapturingScreenshot(false);
    }
  }, [isCapturingScreenshot, showHud]);

  // Living clock updater (1s tick for subtle colon heartbeat)
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowDate(new Date());
      setColonBright((b) => !b);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const hoursStr = nowDate.getHours().toString().padStart(2, '0');
  const minsStr = nowDate.getMinutes().toString().padStart(2, '0');

  useEffect(() => {
    soundFx.enabled = settings.soundEnabled && !settings.focusSilent;
  }, [settings.soundEnabled, settings.focusSilent]);

  // Measure expanded content height before paint (zero stale-height flash!)
  useLayoutEffect(() => {
    if (!isExpanded || !expandedContentRef.current) return;
    const el = expandedContentRef.current;
    const updateH = () => {
      const h = el.offsetHeight;
      if (h > 64) setExpandedHeight(h);
    };
    updateH();
    const ro = new ResizeObserver(updateH);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, activeTab, media, lyrics, settings.lyricsEnabled, shelfFiles.length, clipboardItems.length]);

  // Palette & synced lyrics on track change (with stale cancellation guard)
  useEffect(() => {
    setCompactArtErr(false);
    if (!media) {
      setLyrics(null);
      return;
    }
    if (media.trackKey === 'demo-track') return;
    setLyrics(null);
    let cancelled = false;
    extractPaletteFromArtwork(media.artwork).then((pal) => {
      if (!cancelled) setPalette(pal);
    });
    fetchSyncedLyrics(media.title, media.artist).then((lyr) => {
      if (!cancelled) setLyrics(lyr);
    });
    return () => {
      cancelled = true;
    };
  }, [media?.trackKey, media?.artwork, media?.title, media?.artist]);

  // Smooth wall-clock timeline interpolation (100ms sub-pixel glide, immune to timer jitter)
  useEffect(() => {
    if (!media || !media.isPlaying) return;
    let lastTick = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dtSec = Math.min(0.5, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;
      setMedia((prev) => {
        if (!prev || !prev.isPlaying) return prev;
        const nextPos =
          prev.durationSec > 0
            ? Math.min(prev.durationSec, prev.positionSec + dtSec)
            : prev.positionSec + dtSec;
        return { ...prev, positionSec: nextPos };
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [media?.isPlaying, media?.trackKey]);

  // Live Timer Countdown (pure updater; side effects run cleanly in separate effect)
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (timerRunning && timerRemainingSec === 0) {
      setTimerRunning(false);
      focusAudio.stop();
      soundFx.playTimerComplete();
      showHud({ id: String(Date.now()), kind: 'timer-done', label: timerLabel }, 3200);
    }
  }, [timerRunning, timerRemainingSec, timerLabel, showHud]);

  // Load persisted settings & initialize global AI stream listener once on startup
  useEffect(() => {
    initAiStreamListener();
    window.islandAPI?.getSettings().then(setSettings).catch(() => {});
  }, []);

  // Subscribe to Electron Bridge Events ONCE
  useEffect(() => {
    const api = window.islandAPI;
    if (!api) return;

    const unsubs = [
      api.onSettings((s) => setSettings(s)),

      api.onMedia((m) => {
        if (debugFreezeRef.current) return;
        setMedia((prev) => {
          if (!m && prev?.trackKey === 'demo-track') return prev;
          if (!m || !prev || prev.trackKey !== m.trackKey) return m;

          let smoothPos = m.positionSec;
          // Ignore stale pre-seek OS snapshots right after user drags the scrubber
          if (performance.now() < seekGraceUntilRef.current) {
            smoothPos = prev.positionSec;
          } else if (prev.isPlaying && m.isPlaying) {
            // Prevent coarse OS timestamp rounding from snapping the bar backwards
            const drift = prev.positionSec - m.positionSec;
            if (drift > 0 && drift < 2.2) {
              smoothPos = prev.positionSec;
            }
          }
          return { ...m, positionSec: smoothPos };
        });
        if (m && m.trackKey && m.trackKey !== lastTrackKeyRef.current) {
          const hadPrevious = lastTrackKeyRef.current !== '';
          lastTrackKeyRef.current = m.trackKey;
          if (hadPrevious && m.isPlaying) {
            showHud(
              {
                id: `trk-${Date.now()}`,
                kind: 'track',
                title: m.title,
                artist: m.artist,
                artwork: m.artwork,
                app: m.app,
              },
              2500
            );
          }
        } else if (!m) {
          lastTrackKeyRef.current = '';
        }
      }),

      api.onAudio((a) => {
        if (debugFreezeRef.current) return;
        setAudio((prev) => {
          const volOrMuteChanged = a.volume !== prev.volume || a.muted !== prev.muted;
          const peakChanged =
            Math.abs(a.peak - prev.peak) > 0.012 ||
            (a.peak === 0 && prev.peak !== 0);
          if (!volOrMuteChanged && !peakChanged && !a.volChanged) {
            return prev;
          }
          return a;
        });
        if (a.volChanged) {
          showHud({ id: 'vol-hud', kind: 'volume', volume: a.volume, muted: a.muted }, 1400);
        }
      }),

      api.onTelemetry(({ sys: s, privacy: p }) => {
        setSys(s);
        setCpuHistory((prev) => [...prev.slice(-17), s.cpu]);
        setPrivacy(p);
        const prev = prevPrivacyRef.current;
        if ((p.micActive && !prev.mic) || (p.camActive && !prev.cam)) {
          showHud(
            {
              id: `priv-${Date.now()}`,
              kind: 'privacy',
              micActive: p.micActive,
              camActive: p.camActive,
              apps: [...p.micApps, ...p.camApps],
            },
            2800,
            true
          );
        }
        prevPrivacyRef.current = { mic: p.micActive, cam: p.camActive };
      }),

      api.onClipboard(({ text, silent }) => {
        const meta = classifyClipboardText(text);
        setClipboardItems((prev) => {
          const existing = prev.find((x) => x.text === text);
          const newItem: ClipboardItem = {
            id: existing?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text,
            timestamp: Date.now(),
            pinned: existing?.pinned,
            ...meta,
          };
          const merged = [newItem, ...prev.filter((x) => x.text !== text)];
          const pinnedList = merged.filter((x) => x.pinned);
          const unpinnedList = merged.filter((x) => !x.pinned).slice(0, 18);
          return [...pinnedList, ...unpinnedList];
        });
        if (!silent) {
          showHud({ id: `clip-${Date.now()}`, kind: 'clipboard', preview: text.slice(0, 34) }, 1500);
        }
      }),

      api.onProximity(({ lx, ly, inDragWakeZone }) => {
        const rect = shellRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = lx - cx;
        const dy = ly - cy;
        const edgeDx = Math.max(rect.left - lx, 0, lx - rect.right);
        const edgeDy = Math.max(rect.top - ly, 0, ly - rect.bottom);
        const edgeDist = Math.sqrt(edgeDx * edgeDx + edgeDy * edgeDy);

        if ((edgeDist < 62 || inDragWakeZone) && !stateRef.current.isExpanded) {
          const pull = Math.max(0, 1 - edgeDist / 62);
          setMagnetOffset({
            x: Math.max(-4.5, Math.min(4.5, (dx / 70) * 4.5 * pull)),
            y: stateRef.current.notchMode ? 0 : Math.max(-1.5, Math.min(2.2, (dy / 45) * 2.2 * pull)),
            near: true,
          });
        } else {
          setMagnetOffset((prev) => (prev.near ? { x: 0, y: 0, near: false } : prev));
        }
      }),

      api.onCommand(({ action, ...rest }) => {
        if (action === 'run-e2e-suite') {
          const extras = rest as { samplePng?: string; sampleTxt?: string };
          runFullE2eSuite(extras, {
            openTab: (tb) => {
              clearHoverTimers();
              setActiveTab(tb);
              setIsExpanded(true);
              setIsPinned(true);
            },
            collapse: () => {
              setIsPinned(false);
              setIsExpanded(false);
            },
          });
          return;
        }
        if (action === 'debug-seed-rich') {
          debugFreezeRef.current = true;
          const svgArt = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#8b5cf6"/><stop offset="50%" stop-color="#ec4899"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs><rect width="160" height="160" rx="24" fill="url(#g)"/><circle cx="80" cy="80" r="42" fill="rgba(5,5,10,0.38)"/><circle cx="80" cy="80" r="14" fill="#fff"/></svg>`;
          const artUrl = `data:image/svg+xml;base64,${btoa(svgArt)}`;
          setPalette({ primary: '#ec4899', secondary: '#38bdf8', rgb: [236, 72, 153] });
          setAudio((prev) => ({ ...prev, peak: 0.58, leftPeak: 0.64, rightPeak: 0.52 }));
          setMedia({
            trackKey: 'demo-track',
            title: 'Starboy (Live Deluxe Edition)',
            artist: 'The Weeknd, Daft Punk',
            album: 'Starboy',
            app: 'Яндекс Музыка',
            isPlaying: true,
            positionSec: 94,
            durationSec: 230,
            artwork: artUrl,
          });
          setLyrics([
            { timeSec: 88, text: 'Look what you\'ve done' },
            { timeSec: 92, text: 'I\'m a motherfuckin\' Starboy ★' },
            { timeSec: 98, text: 'House so empty, need a centerpiece' },
          ]);
          setShelfFiles([
            { path: 'C:\\Design\\Presentation_2026.pdf', name: 'Presentation_2026.pdf', size: 4_820_000, isDirectory: false, ext: '.pdf', preview: null },
            { path: 'C:\\Photos\\Render_Final_4K.png', name: 'Render_Final_4K.png', size: 8_410_000, isDirectory: false, ext: '.png', preview: artUrl },
          ]);
          setClipboardItems([
            { id: 'c1', text: '#8B5CF6', timestamp: Date.now(), kind: 'color', colorHex: '#8B5CF6', pinned: true },
            { id: 'c2', text: 'https://music.yandex.ru/album/3889201', timestamp: Date.now() - 1000, kind: 'url' },
            { id: 'c3', text: 'const island = animateSpring({ stiffness: 460 });', timestamp: Date.now() - 2000, kind: 'code' },
          ]);
          return;
        }
        if (action === 'debug-clear-all') {
          clearHoverTimers();
          debugFreezeRef.current = true;
          setMedia(null);
          setTimerRunning(false);
          setTimerRemainingSec(0);
          setTimerTotalSec(0);
          setShelfFiles([]);
          setHudToast(null);
          setIsPinned(false);
          setIsExpanded(false);
          return;
        }
        if (action === 'debug-open-native-ai') {
          clearHoverTimers();
          setSeedAiDemo('chat');
          setActiveTab('rc');
          setIsExpanded(true);
          setIsPinned(true);
          return;
        }
        if (action === 'debug-open-ai-picker') {
          clearHoverTimers();
          setSeedAiDemo('picker');
          setActiveTab('rc');
          setIsExpanded(true);
          setIsPinned(true);
          return;
        }
        if (action === 'debug-open-tab') {
          clearHoverTimers();
          const targetTab = (rest.tab as ActiveTab) || 'media';
          setSeedAiDemo(null);
          setActiveTab(targetTab);
          setIsExpanded(true);
          setIsPinned(true);
          return;
        }
        if (action === 'toggle-rc') {
          clearHoverTimers();
          if (stateRef.current.isExpanded && stateRef.current.activeTab === 'rc') {
            setIsPinned(false);
            soundFx.playCollapse();
            setIsExpanded(false);
          } else {
            soundFx.playExpand();
            setActiveTab('rc');
            setIsExpanded(true);
            setIsPinned(true);
            window.islandAPI?.focusWindow();
          }
          return;
        }
        if (action === 'debug-collapse') {
          setIsPinned(false);
          setIsExpanded(false);
          return;
        }
        if (action === 'debug-start-timer') {
          setMedia((prev) =>
            prev ?? {
              trackKey: 'demo-shot',
              title: 'Light of the Seven',
              artist: 'Ramin Djawadi',
              album: 'OST',
              app: 'Яндекс Музыка',
              isPlaying: true,
              positionSec: 128,
              durationSec: 594,
              artwork: null,
            }
          );
          setTimerTotalSec(300);
          setTimerRemainingSec(299);
          setTimerRunning(true);
          return;
        }
        if (action === 'debug-volume') {
          showHud({ id: 'dv', kind: 'volume', volume: 68, muted: false }, 2000);
          return;
        }
        if (action === 'boot-greeting') {
          soundFx.playToast();
          showHud(
            {
              id: `boot-${Date.now()}`,
              kind: 'custom',
              title: '☂ Umbrella Island',
              subtitle: 'Готов · Alt+I',
              accent: '#c084fc',
            },
            2200
          );
        } else if (action === 'force-expand') {
          clearHoverTimers();
          if (rest.tab) {
            setActiveTab(rest.tab as ActiveTab);
          }
          soundFx.playExpand();
          setIsExpanded(true);
          setIsPinned(true);
          window.islandAPI?.focusWindow();
          if ((rest as { triggerUpdateCheck?: boolean }).triggerUpdateCheck) {
            void handleCheckUpdates();
          }
        } else if (action === 'toggle-expand') {
          clearHoverTimers();
          setIsExpanded((prev) => {
            const next = !prev;
            setIsPinned(next);
            if (next) {
              soundFx.playExpand();
              window.islandAPI?.focusWindow();
            } else {
              soundFx.playCollapse();
            }
            return next;
          });
        } else if (action === 'open-shelf') {
          clearHoverTimers();
          soundFx.playExpand();
          setActiveTab('shelf');
          setIsExpanded(true);
          setIsPinned(true);
          window.islandAPI?.focusWindow();
        } else if (action === 'capture-screenshot') {
          handleCaptureScreenshot();
        }
      }),

      ...(api.onVisibility
        ? [
            api.onVisibility((vis) => {
              setVisibility(vis);
              if (vis.effectiveHidden) {
                clearHoverTimers();
                setIsPinned(false);
                setIsExpanded(false);
              }
            }),
          ]
        : []),

      ...(api.onKeepAwake ? [api.onKeepAwake(({ active }) => setKeepAwake(active))] : []),

      ...(api.onUpdateStatus
        ? [
            api.onUpdateStatus((res) => {
              setUpdateStatus(res);
              if (
                res.updateAvailable &&
                res.latestVersion &&
                notifiedUpdateVerRef.current !== res.latestVersion &&
                !stateRef.current.focusSilent
              ) {
                notifiedUpdateVerRef.current = res.latestVersion;
                soundFx.playToast();
                showHud(
                  {
                    id: `upd-${Date.now()}`,
                    kind: 'custom',
                    title: `Доступно обновление v${res.latestVersion}`,
                    subtitle: 'Вкладка ПК → Обновить в 1 клик',
                    accent: '#34d399',
                  },
                  3200
                );
              }
            }),
          ]
        : []),

      ...(api.onUpdateProgress ? [api.onUpdateProgress((prog) => setUpdateProgress(prog))] : []),

      ...(api.onEyedropper
        ? [
            api.onEyedropper((ev) => {
              setEyedropper(ev);
              if (!ev.active && ev.picked && ev.hex) {
                soundFx.playToast();
                showHud(
                  {
                    id: `eye-${Date.now()}`,
                    kind: 'custom',
                    title: ev.hex,
                    subtitle: 'Цвет скопирован в буфер',
                    accent: ev.hex,
                  },
                  2200
                );
              }
            }),
          ]
        : []),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [showHud, handleCaptureScreenshot, clearHoverTimers]);

  // Sync interactive DOM hit-boxes to Electron main process
  const syncHitRegions = useCallback(() => {
    const api = window.islandAPI;
    if (!api || !shellRef.current) return;

    const r1 = shellRef.current.getBoundingClientRect();
    const regions = [
      {
        x: Math.round(r1.left),
        y: Math.round(r1.top),
        width: Math.round(r1.width),
        height: Math.round(r1.height),
      },
    ];

    if (detachedRef.current) {
      const r2 = detachedRef.current.getBoundingClientRect();
      if (r2.width > 8) {
        regions.push({
          x: Math.round(r2.left),
          y: Math.round(r2.top),
          width: Math.round(r2.width),
          height: Math.round(r2.height),
        });
      }
    }

    api.setHitRegions(regions);
  }, []);

  // Time-based 900ms sampling + ResizeObserver so 60Hz/144Hz/240Hz displays never clip hit-boxes mid-spring
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = () => {
      syncHitRegions();
      if (performance.now() - start < 900) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    isExpanded,
    expandedHeight,
    activeTab,
    hudToast,
    media?.trackKey,
    media?.isPlaying,
    !!media,
    timerRemainingSec > 0,
    timerRunning,
    shelfFiles.length,
    settings.notchMode,
    settings.scale,
    syncHitRegions,
  ]);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => syncHitRegions());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncHitRegions]);

  // Collapse Island cleanly on Escape key or clicking outside onto another app when unpinned
  useEffect(() => {
    if (!isExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        clearHoverTimers();
        setIsPinned(false);
        soundFx.playCollapse();
        setIsExpanded(false);
      }
    };
    const onBlur = () => {
      if (!stateRef.current.isPinned && !stateRef.current.isDraggingFiles && !isPickingFilesRef.current) {
        clearHoverTimers();
        soundFx.playCollapse();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [isExpanded, clearHoverTimers]);

  // Global File Drag & Drop for Drop Shelf (mounted once, safe against mid-drag unmount)
  useEffect(() => {
    let dragCounter = 0;

    const resetDragState = () => {
      if (dragCounter !== 0 || stateRef.current.isDraggingFiles) {
        dragCounter = 0;
        setIsDraggingFiles(false);
        window.islandAPI?.setForceInteractive(false);
      }
    };

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      clearHoverTimers();
      dragCounter++;
      setIsDraggingFiles(true);
      window.islandAPI?.setForceInteractive(true);
      if (!stateRef.current.isExpanded) {
        soundFx.playExpand();
        setIsExpanded(true);
      }
      setActiveTab('shelf');
    };

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        setIsDraggingFiles(false);
        window.islandAPI?.setForceInteractive(false);
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDraggingFiles(false);
      window.islandAPI?.setForceInteractive(false);

      const api = window.islandAPI;
      if (!api || !e.dataTransfer?.files?.length) return;

      const paths: string[] = [];
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const fp = api.getPathForFile(e.dataTransfer.files[i]);
        if (fp) paths.push(fp);
      }

      if (paths.length > 0) {
        const inspected = await api.inspectFiles(paths);
        if (inspected.length > 0) {
          let addedCount = 0;
          setShelfFiles((prev) => {
            const existing = new Set(prev.map((x) => x.path.toLowerCase()));
            const fresh = inspected.filter((x) => !existing.has(x.path.toLowerCase()));
            addedCount = fresh.length;
            return fresh.length > 0 ? [...fresh, ...prev] : prev;
          });
          if (addedCount > 0) soundFx.playDropSnap();
          setActiveTab('shelf');
          setIsExpanded(true);
          setIsPinned(true);
        }
      }
    };

    const unsubNativeDrop = window.islandAPI?.onNativeFileDrop?.(async (ev) => {
      if (ev.type === 'enter') {
        clearHoverTimers();
        setIsDraggingFiles(true);
        window.islandAPI?.setForceInteractive(true);
        if (!stateRef.current.isExpanded) {
          soundFx.playExpand();
          setIsExpanded(true);
        }
        setActiveTab('shelf');
      } else if (ev.type === 'leave') {
        dragCounter = 0;
        setIsDraggingFiles(false);
        window.islandAPI?.setForceInteractive(false);
      } else if (ev.type === 'drop') {
        dragCounter = 0;
        setIsDraggingFiles(false);
        window.islandAPI?.setForceInteractive(false);
        const api = window.islandAPI;
        if (!api || !ev.paths?.length) return;
        const inspected = await api.inspectFiles(ev.paths);
        if (inspected.length > 0) {
          let addedCount = 0;
          setShelfFiles((prev) => {
            const existing = new Set(prev.map((x) => x.path.toLowerCase()));
            const fresh = inspected.filter((x) => !existing.has(x.path.toLowerCase()));
            addedCount = fresh.length;
            return fresh.length > 0 ? [...fresh, ...prev] : prev;
          });
          if (addedCount > 0) soundFx.playDropSnap();
          setActiveTab('shelf');
          setIsExpanded(true);
          setIsPinned(true);
        }
      }
    });

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', resetDragState);
    window.addEventListener('blur', resetDragState);
    return () => {
      unsubNativeDrop?.();
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', resetDragState);
      window.removeEventListener('blur', resetDragState);
    };
  }, [clearHoverTimers]);

  const hasMedia = !!media;
  const hasTimer = timerRunning || timerRemainingSec > 0;
  const hasShelf = shelfFiles.length > 0;
  const systemSoundActive = audio.peak > 0.014 && !audio.muted;
  const beatEnergy = media?.isPlaying ? Math.min(1, Math.pow(audio.peak * 2.2, 0.72)) : 0;
  const compactMediaProgress =
    media && media.durationSec > 0
      ? Math.min(100, Math.max(0, (media.positionSec / media.durationSec) * 100))
      : 0;

  // Detached secondary droplet when collapsed and 2 activities run concurrently
  const detachedActivity: 'timer' | 'shelf' | null = useMemo(() => {
    if (isExpanded || hudToast) return null;
    if (hasMedia && hasTimer) return 'timer';
    if (hasMedia && hasShelf) return 'shelf';
    if (!hasMedia && hasTimer && hasShelf) return 'shelf';
    return null;
  }, [isExpanded, hudToast, hasMedia, hasTimer, hasShelf]);

  // Sleek, compact Apple-authentic dimensions (416px when AI Chat is active, 396px for other tabs so badges never clip!)
  const dimensions = useMemo(() => {
    if (eyedropper.active) {
      return {
        width: 248,
        height: 34,
        radius: 18,
      };
    }
    if (isExpanded) {
      return {
        width: activeTab === 'rc' || activeTab === 'control' ? 420 : 412,
        height: expandedHeight,
        radius: settings.notchMode ? 24 : 28,
      };
    }
    if (hudToast) {
      return {
        width: hudToast.kind === 'track' ? 286 : 252,
        height: 34,
        radius: 18,
      };
    }
    if (hasMedia) {
      return {
        width: 214,
        height: 33,
        radius: 17,
      };
    }
    if (hasTimer) {
      return {
        width: 138,
        height: 30,
        radius: 16,
      };
    }
    if (hasShelf) {
      return {
        width: 146,
        height: 29,
        radius: 15,
      };
    }
    // Compact Idle Pill (124 x 28)
    return {
      width: privacy.micActive || privacy.camActive || keepAwake ? 140 : systemSoundActive ? 136 : 124,
      height: 28,
      radius: 15,
    };
  }, [eyedropper.active, isExpanded, activeTab, expandedHeight, hudToast, hasMedia, hasTimer, hasShelf, privacy.micActive, privacy.camActive, keepAwake, systemSoundActive, settings.notchMode]);

  const handleMouseEnter = () => {
    clearHoverTimers();
    if (!isExpanded) {
      hoverEnterTimerRef.current = window.setTimeout(() => {
        soundFx.playExpand();
        setIsExpanded(true);
      }, 135);
    }
  };

  const handleMouseLeave = () => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (isExpanded && !isPinned && !isDraggingFiles) {
      hoverLeaveTimerRef.current = window.setTimeout(() => {
        soundFx.playCollapse();
        setIsExpanded(false);
      }, 240);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (isExpanded) return;
    const step = e.deltaY < 0 ? 4 : -4;
    const nextVol = Math.max(0, Math.min(100, audio.volume + step));
    setAudio((prev) => ({ ...prev, volume: nextVol, muted: false }));
    window.islandAPI?.sendBridgeCmd({ cmd: 'set_volume', volume: nextVol });
    showHud({ id: 'vol-wheel', kind: 'volume', volume: nextVol, muted: false }, 1250);
  };

  const activeViewKey = eyedropper.active
    ? 'compact-eyedropper'
    : isExpanded
    ? 'expanded'
    : hudToast
    ? `hud-${hudToast.kind}`
    : hasMedia
    ? 'compact-media'
    : hasTimer
    ? 'compact-timer'
    : hasShelf
    ? 'compact-shelf'
    : 'idle';

  const timerProgress = timerTotalSec > 0 ? Math.max(0, Math.min(1, timerRemainingSec / timerTotalSec)) : 0;
  const topOffset = settings.notchMode ? 0 : 7;

  return (
    <div className="island-stage" style={{ paddingTop: topOffset }}>
      {/* SVG Liquid Gooey Filter for Dual-Activity Droplet Separation */}
      <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }}>
        <defs>
          <filter id="apple-gooey">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>

      <motion.div
        className="gooey-cluster"
        animate={{
          x: visibility.effectiveHidden ? 0 : isExpanded ? 0 : magnetOffset.x,
          y: visibility.effectiveHidden ? -32 : isExpanded ? 0 : magnetOffset.y,
          opacity: visibility.effectiveHidden ? 0 : 1,
          scale: visibility.effectiveHidden
            ? 0.82
            : settings.scale * (!isExpanded && magnetOffset.near ? 1.035 : 1),
        }}
        transition={{ type: 'spring', stiffness: 460, damping: 28, mass: 0.7 }}
        style={{
          transformOrigin: 'top center',
          alignItems: settings.notchMode ? 'flex-start' : 'center',
          pointerEvents: visibility.effectiveHidden ? 'none' : undefined,
        }}
      >
        {/* Transient Gooey Liquid Bridge: bridges only during initial 260ms split, then fades cleanly so zero jagged triangle remains */}
        <AnimatePresence>
          {detachedActivity && !settings.notchMode && (
            <motion.div
              key={`gooey-${detachedActivity}`}
              className="gooey-bridge-layer"
              initial={{ opacity: 0.95 }}
              animate={{ opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
            >
              <motion.div
                animate={{
                  width: dimensions.width,
                  height: dimensions.height,
                  borderRadius: dimensions.radius,
                }}
                transition={SPRING_ISLAND}
                style={{ background: '#050507' }}
              />
              <motion.div
                initial={{ width: 14, height: 24, marginLeft: -18 }}
                animate={{
                  width: detachedActivity === 'timer' ? 54 : 36,
                  height: 30,
                  marginLeft: 8,
                }}
                transition={SPRING_DROPLET}
                style={{ borderRadius: 999, background: '#050507' }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Dynamic Island Shell */}
        <motion.div
          ref={shellRef}
          className={`island-shell ${settings.notchMode ? 'notch-mode' : ''}`}
          animate={{
            width: dimensions.width,
            height: dimensions.height,
            borderRadius: dimensions.radius,
            scale: !isExpanded && media?.isPlaying ? 1 + beatEnergy * 0.032 : 1,
            boxShadow:
              !isExpanded && media?.isPlaying
                ? `0 14px 34px -6px rgba(0, 0, 0, 0.74), 0 0 ${16 + Math.round(beatEnergy * 20)}px rgba(${palette.rgb[0]}, ${palette.rgb[1]}, ${palette.rgb[2]}, ${(0.28 + beatEnergy * 0.42).toFixed(2)}), inset 0 1px 0.5px rgba(255, 255, 255, 0.22), inset 0 0 0 0.9px rgba(${palette.rgb[0]}, ${palette.rgb[1]}, ${palette.rgb[2]}, ${(0.34 + beatEnergy * 0.48).toFixed(2)})`
                : undefined,
          }}
          transition={SPRING_ISLAND}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onWheel={handleWheel}
          onClick={() => {
            if (!isExpanded) {
              clearHoverTimers();
              soundFx.playExpand();
              setIsExpanded(true);
              setIsPinned(true);
            }
          }}
        >
          {/* Living Rotating Aurora Glow + Blurred Apple Music Artwork Mesh */}
          {media?.artwork && !compactArtErr && (isExpanded ? activeTab === 'media' : media.isPlaying) && (
            <img
              src={media.artwork}
              alt=""
              onError={() => setCompactArtErr(true)}
              className="apple-artwork-mesh"
              style={{ opacity: isExpanded ? 0.16 : 0.14 + beatEnergy * 0.12 }}
            />
          )}
          <div
            className="ambient-aurora"
            style={{
              opacity: isExpanded ? 0.24 : media?.isPlaying ? 0.18 + beatEnergy * 0.2 : systemSoundActive ? 0.1 : 0,
              background: `conic-gradient(from 0deg, ${palette.primary}, transparent 35%, ${palette.secondary}, transparent 75%, ${palette.primary})`,
            }}
          />

          {/* Non-blocking Overlapping Crossfade (NEVER deadlocks!) */}
          <AnimatePresence initial={false}>
            {activeViewKey === 'expanded' && (
              <motion.div
                key="expanded"
                ref={expandedContentRef}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'relative',
                  zIndex: 2,
                  width: '100%',
                  minWidth: 0,
                  padding: '9px 12px 11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Compact Header: Clock + Icon-Expanding Nav + Pin/Close */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4.5, flexShrink: 0 }}>
                    <span className="tabular" style={{ fontSize: 11.5, fontWeight: 650, color: 'rgba(255,255,255,0.88)' }}>
                      {hoursStr}
                      <span style={{ opacity: colonBright ? 1 : 0.4, transition: 'opacity 0.25s ease' }}>:</span>
                      {minsStr}
                    </span>
                    {privacy.micActive && <span className="privacy-dot mic" title={`Микрофон: ${privacy.micApps.join(', ')}`} />}
                    {privacy.camActive && <span className="privacy-dot cam" title={`Камера: ${privacy.camApps.join(', ')}`} />}
                  </div>

                  {/* Icon-Expanding Pill Bar */}
                  <LayoutGroup id="island-nav">
                    <div className="island-nav">
                      {(
                        [
                          { id: 'media', label: 'Медиа', icon: Disc3 },
                          { id: 'rc', label: 'AI Чат', icon: Bot, dot: aiGenerating },
                          { id: 'control', label: 'Контроль', icon: Leaf, dot: zenActive },
                          { id: 'shelf', label: 'Полка', icon: FolderUp, badge: shelfFiles.length },
                          { id: 'timer', label: 'Таймер', icon: TimerIcon, dot: timerRunning },
                          { id: 'clipboard', label: 'Буфер', icon: ClipboardIcon, badge: clipboardItems.length },
                          { id: 'system', label: 'ПК', icon: Activity, dot: !!updateStatus?.updateAvailable },
                        ] as const
                      ).map((tab) => {
                        const Icon = tab.icon;
                        const selected = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            className={`nav-pill-btn ${selected ? 'selected' : ''}`}
                            onClick={() => {
                              if (tab.id === 'rc') {
                                setIsPinned(true);
                                window.islandAPI?.focusWindow();
                              }
                              setActiveTab(tab.id);
                            }}
                            title={tab.label}
                          >
                            {selected && isExpanded && (
                              <motion.span
                                layoutId="active-nav-pill"
                                className="nav-pill-indicator"
                                transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                              />
                            )}
                            <Icon size={12} />
                            {selected && <span>{tab.label}</span>}
                            {'badge' in tab && tab.badge ? <span className="pill-badge">{tab.badge}</span> : null}
                            {'dot' in tab && tab.dot ? (
                              <span
                                style={{
                                  width: 5.5,
                                  height: 5.5,
                                  borderRadius: '50%',
                                  background:
                                    tab.id === 'rc'
                                      ? '#38bdf8'
                                      : tab.id === 'control' || tab.id === 'system'
                                      ? '#34d399'
                                      : 'var(--ios-orange)',
                                }}
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </LayoutGroup>

                  {/* Pin, Quick-Hide & Collapse Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3.5, flexShrink: 0 }}>
                    <button
                      className={`glass-btn ${isPinned ? 'active' : ''}`}
                      style={{
                        width: 22,
                        height: 22,
                        color: isPinned ? 'var(--ios-orange)' : 'rgba(255,255,255,0.55)',
                      }}
                      title={isPinned ? 'Открепить' : 'Закрепить открытым'}
                      onClick={() => setIsPinned((p) => !p)}
                    >
                      <Pin size={11} />
                    </button>
                    <button
                      className="glass-btn"
                      style={{ width: 22, height: 22, color: 'rgba(255,255,255,0.58)' }}
                      title="Спрятать островок (Alt+H или клик в трее — вернуть)"
                      onClick={handleHideIsland}
                    >
                      <EyeOff size={11} />
                    </button>
                    <button
                      className="glass-btn"
                      style={{ width: 22, height: 22, color: 'rgba(255,255,255,0.7)' }}
                      title="Свернуть (Alt+I)"
                      onClick={() => {
                        setIsPinned(false);
                        soundFx.playCollapse();
                        setIsExpanded(false);
                      }}
                    >
                      <ChevronUp size={13} />
                    </button>
                  </div>
                </div>

                {/* Active Tab Content */}
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: 'easeOut' }}
                  style={{ width: '100%', minWidth: 0 }}
                >
                  {activeTab === 'rc' && (
                    <AntigravityRcTab
                      settings={settings}
                      latestClipboard={clipboardItems[0]?.text || ''}
                      currentMedia={media}
                      seedDemoState={seedAiDemo}
                      externalDraft={externalAiDraft}
                      onConsumeExternalDraft={handleConsumeExternalDraft}
                      onConsumeSeedDemo={handleConsumeSeedDemo}
                      onUpdateSettings={handleUpdateSettings}
                      onCopyText={handleCopyText}
                    />
                  )}

                  {activeTab === 'media' && (
                    <MediaTab
                      media={media}
                      audio={audio}
                      palette={palette}
                      lyrics={lyrics}
                      lyricsEnabled={settings.lyricsEnabled}
                      onToggleLyrics={() => {
                        const next = !settings.lyricsEnabled;
                        setSettings((s) => ({ ...s, lyricsEnabled: next }));
                        window.islandAPI?.updateSettings({ lyricsEnabled: next });
                      }}
                      onPlayPause={() => window.islandAPI?.sendBridgeCmd({ cmd: 'media_play_pause' })}
                      onPrev={() => window.islandAPI?.sendBridgeCmd({ cmd: 'media_prev' })}
                      onNext={() => window.islandAPI?.sendBridgeCmd({ cmd: 'media_next' })}
                      onSeek={(sec) => {
                        seekGraceUntilRef.current = performance.now() + 1150;
                        setMedia((prev) => (prev ? { ...prev, positionSec: sec } : prev));
                        window.islandAPI?.sendBridgeCmd({ cmd: 'media_seek', positionSec: sec });
                      }}
                      onVolumeChange={(vol) => {
                        setAudio((prev) => ({ ...prev, volume: vol, muted: false }));
                        window.islandAPI?.sendBridgeCmd({ cmd: 'set_volume', volume: vol });
                      }}
                      onToggleMute={() => window.islandAPI?.sendBridgeCmd({ cmd: 'toggle_mute' })}
                      onCopyTrack={handleCopyText}
                      onOpenControlTab={() => setActiveTab('control')}
                    />
                  )}

                  {activeTab === 'control' && (
                    <ControlTab
                      focusSilent={!!settings.focusSilent}
                      keepAwake={keepAwake}
                      onToggleFocusSilent={() =>
                        handleUpdateSettings({ focusSilent: !settings.focusSilent })
                      }
                      onToggleKeepAwake={handleToggleKeepAwake}
                    />
                  )}

                  {activeTab === 'shelf' && (
                    <DropShelfTab
                      files={shelfFiles}
                      isDraggingOver={isDraggingFiles}
                      isCapturing={isCapturingScreenshot}
                      onAddFilesClick={async () => {
                        const api = window.islandAPI;
                        if (!api) return;
                        isPickingFilesRef.current = true;
                        try {
                          const paths = await api.pickFiles();
                          if (paths.length > 0) {
                            const inspected = await api.inspectFiles(paths);
                            if (inspected.length > 0) {
                              let addedCount = 0;
                              setShelfFiles((prev) => {
                                const existing = new Set(prev.map((x) => x.path.toLowerCase()));
                                const fresh = inspected.filter((x) => !existing.has(x.path.toLowerCase()));
                                addedCount = fresh.length;
                                return fresh.length > 0 ? [...fresh, ...prev] : prev;
                              });
                              if (addedCount > 0) soundFx.playDropSnap();
                            }
                          }
                        } finally {
                          isPickingFilesRef.current = false;
                        }
                      }}
                      onCaptureScreenshot={handleCaptureScreenshot}
                      onSendToAi={(file) => handleSendToAi(`Проанализируй этот файл: ${file.path}`)}
                      onRemoveFile={(fp) => setShelfFiles((prev) => prev.filter((x) => x.path !== fp))}
                      onClearAll={() => setShelfFiles([])}
                      onStartNativeDrag={(fp) => window.islandAPI?.startFileDrag(fp)}
                      onShowInFolder={(fp) => window.islandAPI?.showItemInFolder(fp)}
                      onCopyPath={(fp) => {
                        window.islandAPI?.writeClipboard(fp);
                        showHud({ id: `cp-${Date.now()}`, kind: 'clipboard', preview: fp }, 1400);
                      }}
                    />
                  )}

                  {activeTab === 'timer' && (
                    <TimerTab
                      totalSec={timerTotalSec}
                      remainingSec={timerRemainingSec}
                      running={timerRunning}
                      label={timerLabel}
                      onStartPreset={(sec, lbl) => {
                        setTimerTotalSec(sec);
                        setTimerRemainingSec(sec);
                        setTimerLabel(lbl);
                        setTimerRunning(true);
                        soundFx.playToast();
                      }}
                      onToggleRun={() => {
                        if (timerRemainingSec === 0) {
                          setTimerTotalSec(1500);
                          setTimerRemainingSec(1500);
                          setTimerLabel('Фокус');
                          setTimerRunning(true);
                        } else {
                          setTimerRunning((r) => !r);
                        }
                      }}
                      onReset={() => {
                        setTimerRunning(false);
                        setTimerRemainingSec(0);
                        setTimerTotalSec(0);
                      }}
                      onAddMinute={() => {
                        setTimerTotalSec((t) => t + 60);
                        setTimerRemainingSec((r) => r + 60);
                      }}
                      onSubtractMinute={() => {
                        if (timerRemainingSec <= 60) {
                          setTimerRunning(false);
                          setTimerRemainingSec(0);
                          setTimerTotalSec(0);
                        } else {
                          setTimerRemainingSec((r) => r - 60);
                        }
                      }}
                      onOpenControlTab={() => setActiveTab('control')}
                    />
                  )}

                  {activeTab === 'clipboard' && (
                    <ClipboardTab
                      items={clipboardItems}
                      onCopyItem={(txt) => window.islandAPI?.writeClipboard(txt)}
                      onOpenUrl={(url) => window.islandAPI?.openExternal(url.trim())}
                      onTogglePin={(id) =>
                        setClipboardItems((prev) =>
                          prev.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item))
                        )
                      }
                      onRemoveItem={(id) =>
                        setClipboardItems((prev) => prev.filter((item) => item.id !== id))
                      }
                      onAskAi={(txt) => handleSendToAi(`Разбери это:\n${txt}`)}
                      onClear={() => setClipboardItems((prev) => prev.filter((item) => item.pinned))}
                    />
                  )}

                  {activeTab === 'system' && (
                    <SystemTab
                      sys={sys}
                      cpuHistory={cpuHistory}
                      privacy={privacy}
                      audio={audio}
                      settings={settings}
                      keepAwake={keepAwake}
                      isCapturing={isCapturingScreenshot}
                      onToggleKeepAwake={handleToggleKeepAwake}
                      onStartEyedropper={handleStartEyedropper}
                      onHideIsland={handleHideIsland}
                      onUpdateSettings={(patch) => {
                        setSettings((s) => ({ ...s, ...patch }));
                        window.islandAPI?.updateSettings(patch);
                      }}
                      onLockScreen={() => window.islandAPI?.sendBridgeCmd({ cmd: 'lock_screen' })}
                      onCaptureScreenshot={handleCaptureScreenshot}
                      updateStatus={updateStatus}
                      updateProgress={updateProgress}
                      checkingUpdate={checkingUpdate}
                      onCheckUpdates={handleCheckUpdates}
                      onInstallUpdate={handleInstallUpdate}
                    />
                  )}
                </motion.div>
              </motion.div>
            )}

            {activeViewKey === 'compact-eyedropper' && (
              <motion.div
                key="compact-eyedropper"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.12 }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 11px 0 7px',
                  gap: 8,
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7.5, minWidth: 0 }}>
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: eyedropper.hex,
                      border: '1.5px solid rgba(255,255,255,0.85)',
                      boxShadow: `0 0 12px ${eyedropper.hex}`,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    className="tabular"
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      fontFamily: 'Consolas, monospace',
                      color: '#fff',
                      letterSpacing: '0.02em',
                    }}
                  >
                    {eyedropper.hex}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)', fontSize: 10 }}>
                  <Pipette size={11} color="#f472b6" />
                  <span>Клик · Esc</span>
                </div>
              </motion.div>
            )}

            {activeViewKey.startsWith('hud-') && hudToast && (
              <motion.div
                key={activeViewKey}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.14 }}
                style={{ width: '100%', height: '100%', position: 'relative', zIndex: 2 }}
              >
                <HudView toast={hudToast} palette={palette} />
              </motion.div>
            )}

            {activeViewKey === 'compact-media' && media && (
              <motion.div
                key="compact-media"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.15 }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 12px 0 5px',
                  gap: 8,
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                {/* Live Fluid Siri-Wave Canvas Flowing Behind the Pill */}
                <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
                  <LiveMusicCanvas
                    variant="pill"
                    isPlaying={media.isPlaying}
                    peak={audio.peak}
                    leftPeak={audio.leftPeak}
                    rightPeak={audio.rightPeak}
                    rgbPrimary={palette.rgb}
                    colorPrimary={palette.primary}
                    colorSecondary={palette.secondary}
                  />
                </div>

                {/* Spinning Vinyl Album Art Wrapped in Glowing Concentric Progress Ring */}
                <motion.div
                  className="compact-art-btn"
                  animate={{
                    scale: media.isPlaying ? 1 + beatEnergy * 0.1 : 0.92,
                  }}
                  transition={{ type: 'spring', stiffness: 480, damping: 22 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    window.islandAPI?.sendBridgeCmd({ cmd: 'media_play_pause' });
                    triggerJelly();
                  }}
                  title={media.isPlaying ? 'Пауза (клик по пластинке)' : 'Воспроизвести'}
                  style={{
                    position: 'relative',
                    zIndex: 2,
                    width: 25,
                    height: 25,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {/* Concentric Progress Ring */}
                  <svg
                    width="25"
                    height="25"
                    style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', pointerEvents: 'none' }}
                  >
                    <circle cx="12.5" cy="12.5" r="11" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1.6" />
                    <circle
                      cx="12.5"
                      cy="12.5"
                      r="11"
                      fill="none"
                      stroke={palette.primary}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 11}
                      strokeDashoffset={2 * Math.PI * 11 * (1 - compactMediaProgress / 100)}
                      style={{ transition: 'stroke-dashoffset 0.25s linear' }}
                    />
                  </svg>

                  {/* Spinning Vinyl Disc */}
                  <div
                    className={`vinyl-spin ${media.isPlaying ? '' : 'paused'}`}
                    style={{
                      width: 19,
                      height: 19,
                      borderRadius: '50%',
                      overflow: 'hidden',
                      background: 'rgba(255,255,255,0.12)',
                      boxShadow: media.isPlaying
                        ? `0 0 ${8 + Math.round(beatEnergy * 8)}px rgba(${palette.rgb[0]}, ${palette.rgb[1]}, ${palette.rgb[2]}, 0.7)`
                        : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {media.artwork && !compactArtErr ? (
                      <img
                        src={media.artwork}
                        alt=""
                        onError={() => setCompactArtErr(true)}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Disc3 size={12} color={palette.primary} />
                    )}
                  </div>

                  <div className="compact-art-overlay" style={{ borderRadius: '50%', inset: 3 }}>
                    {media.isPlaying ? (
                      <Pause size={9} fill="#fff" color="#fff" />
                    ) : (
                      <Play size={9} fill="#fff" color="#fff" style={{ marginLeft: 1 }} />
                    )}
                  </div>
                </motion.div>

                {/* Smooth Marquee Track Title + Artist */}
                {(media.title + (media.artist ? ` · ${media.artist}` : '')).length > 17 && media.isPlaying ? (
                  <div className="marquee-mask" style={{ zIndex: 2 }}>
                    <div className="marquee-track">
                      <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 620, color: '#fff', paddingRight: 26, textShadow: '0 1px 6px rgba(0,0,0,0.8)' }}>
                        {media.title}
                        {media.artist ? (
                          <span style={{ color: 'rgba(255,255,255,0.72)', fontWeight: 450 }}> · {media.artist}</span>
                        ) : null}
                      </span>
                      <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 620, color: '#fff', paddingRight: 26, textShadow: '0 1px 6px rgba(0,0,0,0.8)' }}>
                        {media.title}
                        {media.artist ? (
                          <span style={{ color: 'rgba(255,255,255,0.72)', fontWeight: 450 }}> · {media.artist}</span>
                        ) : null}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      position: 'relative',
                      zIndex: 2,
                      fontSize: 11,
                      fontWeight: 620,
                      color: '#fff',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      textAlign: 'center',
                      textShadow: '0 1px 6px rgba(0,0,0,0.8)',
                    }}
                  >
                    {media.title}
                    {media.artist && media.title.length <= 10 ? (
                      <span style={{ color: 'rgba(255,255,255,0.68)', fontWeight: 450 }}> · {media.artist}</span>
                    ) : null}
                  </div>
                )}

                {(privacy.micActive || privacy.camActive) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, position: 'relative', zIndex: 2 }}>
                    {privacy.micActive && <span className="privacy-dot mic" />}
                    {privacy.camActive && <span className="privacy-dot cam" />}
                  </div>
                )}
              </motion.div>
            )}

            {activeViewKey === 'compact-timer' && (
              <motion.div
                key="compact-timer"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.14 }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 10px',
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                <svg width="16" height="16" style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}>
                  <circle cx="8" cy="8" r="6" fill="none" stroke="rgba(255,159,10,0.22)" strokeWidth="2.2" />
                  <circle
                    cx="8"
                    cy="8"
                    r="6"
                    fill="none"
                    stroke="var(--ios-orange)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 6}
                    strokeDashoffset={2 * Math.PI * 6 * (1 - timerProgress)}
                  />
                </svg>
                <span className="tabular" style={{ fontSize: 12, fontWeight: 700, color: 'var(--ios-orange)' }}>
                  {formatTimerClock(timerRemainingSec)}
                </span>
              </motion.div>
            )}

            {activeViewKey === 'compact-shelf' && (
              <motion.div
                key="compact-shelf"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.14 }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 11px',
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Package size={12.5} color="var(--ios-blue)" />
                  <span style={{ fontSize: 11, fontWeight: 560 }}>Полка</span>
                </div>
                <span className="pill-badge">{shelfFiles.length}</span>
              </motion.div>
            )}

            {activeViewKey === 'idle' && (
              <motion.div
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, position: 'absolute', inset: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.14 }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 11px',
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                <span className="tabular" style={{ fontSize: 11, fontWeight: 650, color: 'rgba(255,255,255,0.9)' }}>
                  {hoursStr}
                  <span style={{ opacity: colonBright ? 1 : 0.35, transition: 'opacity 0.3s ease' }}>:</span>
                  {minsStr}
                </span>

                <div className="truedepth-lens" />

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 22, justifyContent: 'flex-end' }}>
                  {keepAwake && (
                    <span title="Не спать активно" style={{ display: 'inline-flex' }}>
                      <Coffee size={10} color="var(--ios-orange)" />
                    </span>
                  )}
                  {zenActive && (
                    <span title="Активен фон «Контроль»" style={{ display: 'inline-flex' }}>
                      <Leaf size={10} color="#34d399" />
                    </span>
                  )}
                  {privacy.micActive && <span className="privacy-dot mic" />}
                  {privacy.camActive && <span className="privacy-dot cam" />}
                  {!privacy.micActive && !privacy.camActive && (
                    systemSoundActive ? (
                      <AudioVisualizer
                        isPlaying={true}
                        peak={audio.peak}
                        leftPeak={audio.leftPeak}
                        rightPeak={audio.rightPeak}
                        colorPrimary="#a855f7"
                        colorSecondary="#38bdf8"
                        bars={3}
                        height={10}
                        barWidth={2}
                        gap={1.6}
                      />
                    ) : (
                      <span className="living-orb" />
                    )
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Detached Minimal Pill (Dual Live Activity Gooey Droplet) */}
        <AnimatePresence>
          {detachedActivity && (
            <motion.div
              ref={detachedRef}
              key="detached-pill"
              className="detached-pill"
              initial={{ width: 0, height: 22, marginLeft: -16, opacity: 0, scale: 0.6 }}
              animate={{
                width: detachedActivity === 'timer' ? 54 : 36,
                height: 30,
                marginLeft: 8,
                opacity: 1,
                scale: 1,
              }}
              exit={{ width: 0, height: 20, marginLeft: -18, opacity: 0, scale: 0.5 }}
              transition={SPRING_DROPLET}
              style={{ borderRadius: 999 }}
              title={detachedActivity === 'timer' ? 'Открыть таймер' : 'Открыть полку файлов'}
              onClick={() => {
                clearHoverTimers();
                soundFx.playExpand();
                setActiveTab(detachedActivity === 'timer' ? 'timer' : 'shelf');
                setIsExpanded(true);
                setIsPinned(true);
                window.islandAPI?.focusWindow();
              }}
            >
              {detachedActivity === 'timer' ? (
                <span className="tabular" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ios-orange)' }}>
                  {formatTimerClock(timerRemainingSec)}
                </span>
              ) : (
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Package size={12.5} color="var(--ios-blue)" />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
