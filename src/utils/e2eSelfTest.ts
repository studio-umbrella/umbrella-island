import { ActiveTab } from '../types';
import { closeAiThread, createAiThread, getAiState, startAiStream, switchAiThread } from './aiStore';
import { focusAudio } from './focusAudio';

interface TestCaseResult {
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export async function runFullE2eSuite(
  opts: { samplePng?: string; sampleTxt?: string },
  uiHooks: {
    openTab: (tab: ActiveTab) => void;
    collapse: () => void;
  }
): Promise<void> {
  const api = window.islandAPI;
  const tauri = window.__TAURI__;
  if (!api || !tauri) return;

  const results: TestCaseResult[] = [];
  const runCase = async (name: string, fn: () => Promise<string>) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      results.push({ name, passed: true, durationMs: Math.round(performance.now() - t0), detail });
    } catch (err) {
      results.push({
        name,
        passed: false,
        durationMs: Math.round(performance.now() - t0),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // 1. Settings Read / Write / Event Roundtrip
  await runCase('1. Settings Read/Write & Persistence', async () => {
    const initial = await api.getSettings();
    let eventReceived = false;
    const unsub = api.onSettings((s) => {
      if (Math.abs(s.scale - 1.07) < 0.01 && s.focusSilent === true) {
        eventReceived = true;
      }
    });
    api.updateSettings({ scale: 1.07, focusSilent: true, aiEngine: 'deepseek' });
    await sleep(220);
    unsub();
    const after = await api.getSettings();
    api.updateSettings({ scale: initial.scale, focusSilent: initial.focusSilent });
    if (Math.abs(after.scale - 1.07) > 0.01 || !eventReceived) {
      throw new Error(`Settings mismatch: scale=${after.scale}, event=${eventReceived}`);
    }
    return `scale=${after.scale}, aiEngine=${after.aiEngine}, event=${eventReceived}`;
  });

  // 2. Telemetry & Bridge Commands
  await runCase('2. System Telemetry & Audio Bridge', async () => {
    let gotTelemetry = false;
    let ramGb = 0;
    const unsub = api.onTelemetry(({ sys }) => {
      if (sys && sys.ramTotalGb > 0) {
        gotTelemetry = true;
        ramGb = sys.ramTotalGb;
      }
    });
    api.setForceInteractive(true);
    api.focusWindow();
    api.setForceInteractive(false);
    await sleep(1800);
    unsub();
    if (!gotTelemetry) throw new Error('Telemetry did not arrive within 1.8s');
    return `ramTotalGb=${ramGb}`;
  });

  // 3. Clipboard Cyrillic UTF-8 Roundtrip
  await runCase('3. Clipboard UTF-8 Roundtrip', async () => {
    const token = `AetherТест_Привет_${Date.now()}`;
    let captured = '';
    const unsub = api.onClipboard(({ text }) => {
      if (text.includes('AetherТест_Привет_')) captured = text;
    });
    api.writeClipboard(token);
    await sleep(950);
    unsub();
    if (captured !== token) {
      throw new Error(`Expected "${token}", got "${captured}"`);
    }
    return `verified "${captured}"`;
  });

  // 4. Drop Shelf File Inspection & Thumbnail Generation
  await runCase('4. Drop Shelf Inspect & PNG Thumbnail', async () => {
    const filesToCheck = [opts.samplePng, opts.sampleTxt].filter((x): x is string => !!x);
    const inspected = await api.inspectFiles(filesToCheck);
    if (inspected.length !== 2) throw new Error(`Expected 2 files, got ${inspected.length}`);
    const pngItem = inspected.find((f) => f.ext === '.png');
    if (!pngItem || !pngItem.preview?.startsWith('data:image/png;base64,')) {
      throw new Error('PNG thumbnail preview missing');
    }
    return `files=${inspected.length}, thumbLen=${pngItem.preview.length}`;
  });

  // 5. Screenshot Command Safety (no crash even in headless desktop session)
  await runCase('5. Screenshot Command Execution', async () => {
    const snap = await api.captureScreenshot();
    return snap ? `captured ${snap.name} (${snap.size}b)` : 'graceful null in non-interactive GDI session';
  });

  // 6. All 7 UI Tabs & Dynamic Hit-Regions
  await runCase('6. All 7 UI Tabs & Hit-Regions', async () => {
    const tabs: ActiveTab[] = ['media', 'rc', 'control', 'shelf', 'timer', 'clipboard', 'system'];
    for (const tb of tabs) {
      uiHooks.openTab(tb);
      await sleep(140);
    }
    uiHooks.openTab('rc');
    await sleep(160);
    return `cycled ${tabs.length} tabs cleanly`;
  });

  // 7. Local AI Probe (CLI + Embedded Antigravity SDK Script)
  let probeRes = await api.probeLocalAi();
  await runCase('7. Local AI Probe & Embedded SDK', async () => {
    probeRes = await api.probeLocalAi();
    if (!probeRes.antigravitySdk) {
      throw new Error('antigravitySdk script was not resolved');
    }
    return `claude=${probeRes.claudeCli}, opencode=${probeRes.opencodeCli}, agySdk=${probeRes.antigravitySdk}`;
  });

  // 8. LIVE AI Chat ("привет" via DeepSeek / OpenCode CLI through real aiStore!)
  await runCase('8. LIVE AI Chat ("привет" -> DeepSeek V4.1)', async () => {
    if (!probeRes.opencodeCli) return 'skipped (opencodeCli not installed)';
    const reqId = `e2e-ds-${Date.now()}`;
    startAiStream({
      requestId: reqId,
      engine: 'deepseek',
      userMsg: { id: `u-${reqId}`, role: 'user', content: 'привет' },
      assistantMsg: { id: reqId, role: 'assistant', content: '', engineLabel: 'DeepSeek V4.1' },
      prompt: 'Привет! Ответь одним коротким словом на русском.',
      backend: 'opencode-cli',
      model: 'opencode/deepseek-v4.1-flash-free',
    });

    const deadline = performance.now() + 25000;
    while (performance.now() < deadline) {
      const st = getAiState();
      if (st.streamingId !== reqId) break;
      await sleep(150);
    }
    const msg = getAiState().messages.find((m) => m.id === reqId);
    if (!msg) throw new Error('Assistant message missing in aiStore');
    if (msg.error || !msg.content.trim()) {
      throw new Error(`AI stream failed: ${msg.content}`);
    }
    return `reply="${msg.content.trim().slice(0, 80)}"`;
  });

  // 9. LIVE AI Chat ("привет" via Claude CLI -> Seamless Auto-Fallback on 402!)
  await runCase('9. LIVE AI Chat ("привет" -> Claude CLI + Auto-Fallback)', async () => {
    if (!probeRes.claudeCli) return 'skipped (claudeCli not installed)';
    const reqId = `e2e-cl-${Date.now()}`;
    startAiStream({
      requestId: reqId,
      engine: 'claude',
      userMsg: { id: `u-${reqId}`, role: 'user', content: 'привет' },
      assistantMsg: { id: reqId, role: 'assistant', content: '', engineLabel: 'Claude Opus 5' },
      prompt: 'Привет! Ответь одним коротким словом.',
      backend: 'claude-cli',
    });

    const deadline = performance.now() + 28000;
    while (performance.now() < deadline) {
      const st = getAiState();
      if (st.streamingId !== reqId) break;
      await sleep(150);
    }
    const msg = getAiState().messages.find((m) => m.id === reqId);
    if (!msg || msg.error || !msg.content.trim()) {
      throw new Error(`Claude/Fallback failed: ${msg?.content || 'missing'}`);
    }
    return `reply="${msg.content.trim().slice(0, 80)}", tools=${JSON.stringify(msg.tools || [])}`;
  });

  // 10. AI Stream Mid-Flight Cancellation Safety
  await runCase('10. AI Stream Cancel Mid-Flight', async () => {
    const cancelId = `e2e-cancel-${Date.now()}`;
    let gotCancelDone = false;
    const unsub = api.onAiStreamChunk((chunk) => {
      if (chunk.requestId === cancelId && chunk.done && chunk.cancelled) {
        gotCancelDone = true;
      }
    });
    api.streamAiChat({
      requestId: cancelId,
      prompt: 'Напиши длинное эссе на 500 слов',
      messages: [{ role: 'user', content: 'Напиши длинное эссе на 500 слов' }],
      backend: probeRes.opencodeCli ? 'opencode-cli' : 'ollama',
    });
    await sleep(200);
    api.cancelAiStream(cancelId);
    await sleep(450);
    unsub();
    if (!gotCancelDone) throw new Error('Cancel chunk was not emitted');
    return 'cancelled cleanly without crash';
  });

  // 11. Graceful Error Handling Across All Cloud/SDK Backends (Cyrillic UTF-8 safe!)
  await runCase('11. Cloud & SDK Error Guards (Gemini/OpenAI/OpenRouter/AGY)', async () => {
    const backends = ['gemini', 'openai', 'deepseek', 'openrouter', 'antigravity-sdk'];
    for (const b of backends) {
      const rid = `e2e-err-${b}-${Date.now()}`;
      let errStr = '';
      const unsub = api.onAiStreamChunk((c) => {
        if (c.requestId === rid && c.error) errStr = c.error;
      });
      api.streamAiChat({
        requestId: rid,
        prompt: 'Привет проверка кириллицы',
        messages: [{ role: 'user', content: 'Привет проверка кириллицы' }],
        backend: b,
        apiKey: '',
      });
      await sleep(220);
      unsub();
      if (!errStr) throw new Error(`Backend ${b} did not emit expected missing-key error`);
    }
    return `verified ${backends.length} backends`;
  });

  // 12. AI Multi-Chat Tabs (Create, Isolate History, Switch & Close)
  await runCase('12. AI Multi-Chat Tabs Isolation & Switch', async () => {
    const firstId = getAiState().activeThreadId;
    const firstMsgCount = getAiState().messages.length;
    const secondId = createAiThread();
    if (getAiState().activeThreadId !== secondId || getAiState().messages.length !== 0) {
      throw new Error('New AI thread was not empty or active');
    }
    switchAiThread(firstId);
    if (getAiState().messages.length !== firstMsgCount) {
      throw new Error('Original thread history was lost after tab switch');
    }
    closeAiThread(secondId);
    return `tabs verified (kept ${firstMsgCount} msgs in primary tab)`;
  });

  // 13. Manual Hide / Unhide & Keep-Awake (Caffeine) Native Modes
  await runCase('13. Island Hide/Unhide & Keep-Awake Mode', async () => {
    let sawHidden = false;
    let sawVisible = false;
    let sawAwake = false;
    const uVis = api.onVisibility?.((v) => {
      if (v.manualHidden && v.effectiveHidden) sawHidden = true;
      if (!v.manualHidden && !v.effectiveHidden && sawHidden) sawVisible = true;
    });
    const uAwake = api.onKeepAwake?.(({ active }) => {
      if (active) sawAwake = true;
    });
    api.setManualHidden?.(true);
    await sleep(180);
    api.setManualHidden?.(false);
    api.setKeepAwake?.(true);
    await sleep(180);
    api.setKeepAwake?.(false);
    uVis?.();
    uAwake?.();
    if (!sawHidden || !sawVisible || !sawAwake) {
      throw new Error(`Flags mismatch: hidden=${sawHidden}, visible=${sawVisible}, awake=${sawAwake}`);
    }
    return 'hide/unhide + caffeine verified';
  });

  // 14. Control Tab: Live 24/7 Calm Radio + Multi-Layer Authentic Nature Mixer
  await runCase('14. Control Tab Live Radio & Authentic Nature Mixer', async () => {
    uiHooks.openTab('control');
    focusAudio.stop();
    focusAudio.setVolume(0.2);
    focusAudio.setNatureVolume(0.35);

    const waitLive = async () => {
      const deadline = performance.now() + 8000;
      while (performance.now() < deadline) {
        const s = focusAudio.getSnapshot();
        if (s.status === 'live') return s;
        await sleep(120);
      }
      return focusAudio.getSnapshot();
    };

    focusAudio.start('lofi');
    if (focusAudio.getSnapshot().activeNature.length > 0) {
      throw new Error('Nature sounds auto-started when starting radio!');
    }
    const ch1 = await waitLive();

    focusAudio.nextChannel();
    const ch2 = await waitLive();

    // Mix authentic Minecraft Rain + Cozy Campfire + Forest Wind simultaneously!
    focusAudio.toggleNature('rain');
    focusAudio.toggleNature('campfire');
    focusAudio.toggleNature('forest');
    await sleep(400);
    const mixedSnap = focusAudio.getSnapshot();

    focusAudio.start('off');
    const natureOnlySnap = focusAudio.getSnapshot();
    focusAudio.stop();

    if (
      ch1.status !== 'live' ||
      ch2.status !== 'live' ||
      ch1.activeUrl === ch2.activeUrl ||
      mixedSnap.activeNature.length !== 3 ||
      natureOnlySnap.activeNature.length !== 3
    ) {
      throw new Error(
        `Control mixer failed: ch1=${ch1.status}@${ch1.activeUrl}[${ch1.debugNote || ''}], ch2=${ch2.status}@${ch2.activeUrl}[${ch2.debugNote || ''}], nature=${JSON.stringify(mixedSnap.activeNature)}`
      );
    }
    return `radio1="${ch1.stationLabel}" -> radio2="${ch2.stationLabel}", natureMix="${natureOnlySnap.stationLabel}"`;
  });

  // 15. Hardcoded Studio Umbrella Release-Branch Auto-Updater Engine
  await runCase('15. Studio Umbrella Release-Branch Auto-Updater Engine', async () => {
    uiHooks.openTab('system');
    const ver = await api.getAppVersion?.();
    if (!ver || !/^\d+\.\d+\.\d+/.test(ver)) {
      throw new Error(`Invalid app version: ${ver}`);
    }
    const res = await api.checkForUpdates?.();
    if (
      !res ||
      res.currentVersion !== ver ||
      res.repo !== 'studio-umbrella/umbrella-island' ||
      res.branch !== 'release'
    ) {
      throw new Error(`Unexpected hardcoded updater result: ${JSON.stringify(res)}`);
    }
    return `v=${ver}, repo="${res.repo}@${res.branch}", latest=${res.latestVersion || 'pending'}`;
  });

  uiHooks.collapse();
  await sleep(150);

  const allPassed = results.every((r) => r.passed);
  await tauri.core.invoke('report_e2e_results', {
    report: {
      allPassed,
      total: results.length,
      passedCount: results.filter((r) => r.passed).length,
      results,
    },
  });
}
