const {
  app,
  BrowserWindow,
  session,
  ipcMain,
  screen,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  shell,
  clipboard,
  dialog,
  desktopCapturer,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// Isolate userData during automated screenshot verification so user's saved sessions are untouched
if (process.env.ISLAND_SHOT) {
  app.setPath('userData', path.join(process.env.ISLAND_SHOT, '_userdata'));
}

// --- Diagnostic file log (%APPDATA%\aether-dynamic-island\island.log) ---
const logFile = path.join(app.getPath('userData'), 'island.log');
function log(...args) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`);
  } catch {}
}
process.on('uncaughtException', (e) => log('UNCAUGHT', e && e.stack));
process.on('unhandledRejection', (e) => log('UNHANDLED', e && e.stack));
log('--- start', app.getVersion(), 'packaged=', app.isPackaged, 'exe=', process.execPath);

// Ensure crisp high-DPI and smooth transparency on Windows
app.commandLine.appendSwitch('enable-transparent-visuals');
app.commandLine.appendSwitch('force-color-profile', 'srgb');

const WIN_WIDTH = 600;
const WIN_HEIGHT = 580;

let mainWindow = null;
let tray = null;
let bridgeProc = null;
let stdoutBuffer = '';
let cachedArtwork = null;

// Interactive hit regions reported by renderer (in CSS / DIP coordinates relative to window)
let hitRegions = [
  { x: WIN_WIDTH / 2 - 90, y: 6, width: 180, height: 42 },
];
let forceInteractive = false;
let currentIgnoreState = true;
let lastLeftDown = false;
let capturingScreenshot = false;
let fallbackDragIcon = null;

function syncPassthroughNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const dip = screen.getCursorScreenPoint();
    updateMousePassthroughFromDip(dip.x, dip.y, lastLeftDown);
  } catch {}
}

// Persisted lightweight settings
const settingsPath = path.join(app.getPath('userData'), 'island-settings.json');
let settings = {
  notchMode: false, // false = Floating iPhone Pill, true = Flush top Mac Notch
  scale: 1.0,
  displayIndex: 0,
  soundEnabled: true,
  lyricsEnabled: true,
  rcUrl: 'https://antigravity.google.com',
  rcZoom: 0.88,
  aiProvider: 'antigravity',
  aiAutoWarmup: true,
  nativeAiBackend: 'auto', // 'auto' | 'openai' | 'gemini' | 'deepseek' | 'openrouter'
  nativeAiApiKey: '',
  nativeAiModel: '',
};

function loadSettings() {
  try {
    if (fs.existsSync(settingsPath)) {
      const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      settings = { ...settings, ...raw };
    }
  } catch {}
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
  } catch {}
}

function createTrayIcon() {
  const iconPath = path.join(__dirname, 'tray-icon.png');
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  return nativeImage.createEmpty();
}

function getTargetDisplay() {
  const displays = screen.getAllDisplays();
  if (settings.displayIndex >= 0 && settings.displayIndex < displays.length) {
    return displays[settings.displayIndex];
  }
  return screen.getPrimaryDisplay();
}

function positionWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = getTargetDisplay();
  const { x, y, width } = display.bounds;
  const targetX = Math.round(x + (width - WIN_WIDTH) / 2);
  const targetY = y;
  const bounds = { x: targetX, y: targetY, width: WIN_WIDTH, height: WIN_HEIGHT };
  mainWindow.setBounds(bounds);
  // Re-apply bounds cleanly when crossing mixed-DPI displays on Windows
  mainWindow.setBounds(bounds);
  mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
}

function updateMousePassthroughFromDip(dipX, dipY, leftDown) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (forceInteractive) {
    setIgnoreMouse(false);
    return;
  }

  const bounds = mainWindow.getBounds();
  const lx = dipX - bounds.x;
  const ly = dipY - bounds.y;

  // Outside window altogether -> always ignore
  if (lx < 0 || lx > bounds.width || ly < 0 || ly > bounds.height) {
    setIgnoreMouse(true);
    return;
  }

  // Check if inside any active Island hit region (with 8px comfort margin)
  let insideRegion = false;
  for (const r of hitRegions) {
    if (
      lx >= r.x - 8 &&
      lx <= r.x + r.width + 8 &&
      ly >= r.y - 6 &&
      ly <= r.y + r.height + 8
    ) {
      insideRegion = true;
      break;
    }
  }

  // If user is holding left mouse button near the top island zone, wake up hit testing
  // so Windows OLE file drag-and-drop enters the window seamlessly!
  const primary = hitRegions[0] || { x: WIN_WIDTH / 2 - 90, y: 6, width: 180, height: 42 };
  const inDragWakeZone =
    leftDown &&
    lx >= primary.x - 65 &&
    lx <= primary.x + primary.width + 65 &&
    ly >= 0 &&
    ly <= Math.max(primary.y + primary.height + 34, 68);

  const shouldCapture = insideRegion || inDragWakeZone;
  setIgnoreMouse(!shouldCapture);

  // Send normalized proximity info to renderer for subtle magnetic hover physics
  mainWindow.webContents.send('bridge:proximity', {
    lx,
    ly,
    leftDown: !!leftDown,
    inDragWakeZone: !!inDragWakeZone,
  });
}

function setIgnoreMouse(ignore) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (currentIgnoreState === ignore) return;
  currentIgnoreState = ignore;
  if (ignore) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: WIN_WIDTH,
    height: WIN_HEIGHT,
    icon: path.join(__dirname, 'icon.ico'),
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      backgroundThrottling: false,
    },
  });

  positionWindow();
  mainWindow.setMenu(null);
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  const devUrl = 'http://127.0.0.1:5179';
  const useDevServer = process.env.ISLAND_DEV === '1';
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');

  if (useDevServer) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(distIndex);
  }

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => log('did-fail-load', code, desc, url));
  mainWindow.webContents.on('render-process-gone', (_e, d) => log('renderer gone', JSON.stringify(d)));
  mainWindow.webContents.on('did-finish-load', () => {
    log('window loaded, bounds=', JSON.stringify(mainWindow.getBounds()));
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    mainWindow.webContents.send('island:settings', settings);
    mainWindow.webContents.send('island:command', { action: 'boot-greeting' });
    if (process.env.ISLAND_SHOT) runShotSequence(process.env.ISLAND_SHOT);
  });

  // Keep always-on-top resilient
  setInterval(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    }
  }, 4000);
}

function startNativeBridge() {
  stopNativeBridge();
  stdoutBuffer = '';

  const exePath = app.isPackaged
    ? path.join(process.resourcesPath, 'native-bridge', 'IslandBridge.exe')
    : path.join(__dirname, '..', 'native-bridge', 'bin', 'out', 'IslandBridge.exe');
  if (!fs.existsSync(exePath)) {
    console.warn('IslandBridge.exe not found at:', exePath);
    return;
  }

  const proc = spawn(exePath, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  bridgeProc = proc;

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    if (bridgeProc !== proc) return;
    stdoutBuffer += chunk;
    let newlineIdx;
    while ((newlineIdx = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, newlineIdx).trim();
      stdoutBuffer = stdoutBuffer.slice(newlineIdx + 1);
      if (!line) continue;
      handleBridgeMessage(line);
    }
  });

  log('bridge started', exePath, 'pid=', proc.pid);
  proc.on('error', (e) => log('bridge spawn error', e && e.message));
  proc.stderr.on('data', (err) => {
    log('[bridge stderr]', err.toString());
    console.error('[IslandBridge stderr]', err.toString());
  });

  proc.on('exit', (code) => {
    console.log('[IslandBridge] exited with code', code);
    if (bridgeProc === proc) {
      bridgeProc = null;
      if (!app.isQuitting) {
        setTimeout(() => {
          if (!app.isQuitting && !bridgeProc) startNativeBridge();
        }, 2000);
      }
    }
  });
}

function stopNativeBridge() {
  if (bridgeProc) {
    try {
      bridgeProc.kill();
    } catch {}
    bridgeProc = null;
  }
}

function sendBridgeCommand(cmdObj) {
  if (bridgeProc && bridgeProc.stdin && !bridgeProc.stdin.destroyed) {
    try {
      bridgeProc.stdin.write(JSON.stringify(cmdObj) + '\n');
    } catch {}
  }
}

function handleBridgeMessage(rawLine) {
  let msg;
  try {
    msg = JSON.parse(rawLine);
  } catch {
    return;
  }

  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (msg.type === 'cursor') {
    lastLeftDown = !!msg.leftDown;
    const dip = screen.getCursorScreenPoint();
    updateMousePassthroughFromDip(dip.x, dip.y, lastLeftDown);
    return;
  }

  if (msg.type === 'media') {
    if (msg.media) {
      if (msg.media.artwork && msg.media.artwork !== '__CACHED__') {
        cachedArtwork = msg.media.artwork;
      } else if (msg.media.artwork === '__CACHED__') {
        msg.media.artwork = cachedArtwork;
      } else {
        cachedArtwork = null;
      }
    } else {
      cachedArtwork = null;
    }
    mainWindow.webContents.send('bridge:media', msg.media);
    return;
  }

  if (msg.type === 'audio') {
    mainWindow.webContents.send('bridge:audio', msg);
    return;
  }

  if (msg.type === 'telemetry') {
    mainWindow.webContents.send('bridge:telemetry', msg);
    return;
  }

  if (msg.type === 'clipboard') {
    mainWindow.webContents.send('bridge:clipboard', msg);
    return;
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const displays = screen.getAllDisplays();
  const loginSettings = app.getLoginItemSettings();

  const menu = Menu.buildFromTemplate([
    {
      label: 'Aether Dynamic Island',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Развернуть / Свернуть (Alt+I)',
      click: () => {
        if (mainWindow) mainWindow.webContents.send('island:command', { action: 'toggle-expand' });
      },
    },
    {
      label: 'AI Чат в капле (Alt+A)',
      click: () => {
        if (mainWindow) {
          setIgnoreMouse(false);
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('island:command', { action: 'toggle-rc' });
        }
      },
    },
    {
      label: 'Демо-шоу всех эффектов ✨',
      click: () => {
        if (mainWindow) mainWindow.webContents.send('island:command', { action: 'run-showcase' });
      },
    },
    { type: 'separator' },
    {
      label: 'Стиль размещения',
      submenu: [
        {
          label: 'Парящая капсула (iPhone Dynamic Island)',
          type: 'radio',
          checked: !settings.notchMode,
          click: () => updateSettings({ notchMode: false }),
        },
        {
          label: 'Вырез у края экрана (Mac Notch)',
          type: 'radio',
          checked: !!settings.notchMode,
          click: () => updateSettings({ notchMode: true }),
        },
      ],
    },
    {
      label: 'Масштаб интерфейса',
      submenu: [
        {
          label: 'Компактный (90%)',
          type: 'radio',
          checked: settings.scale === 0.9,
          click: () => updateSettings({ scale: 0.9 }),
        },
        {
          label: 'Стандартный (100%)',
          type: 'radio',
          checked: settings.scale === 1.0,
          click: () => updateSettings({ scale: 1.0 }),
        },
        {
          label: 'Крупный (110%)',
          type: 'radio',
          checked: Math.abs((settings.scale || 1.0) - 1.1) < 0.04,
          click: () => updateSettings({ scale: 1.1 }),
        },
      ],
    },
    {
      label: 'Монитор',
      submenu: displays.map((d, idx) => ({
        label: `Экран ${idx + 1} (${d.bounds.width}×${d.bounds.height})${d.id === screen.getPrimaryDisplay().id ? ' — Основной' : ''}`,
        type: 'radio',
        checked: settings.displayIndex === idx,
        click: () => {
          updateSettings({ displayIndex: idx });
          positionWindow();
        },
      })),
    },
    {
      label: 'Звуковые микро-отклики iOS',
      type: 'checkbox',
      checked: !!settings.soundEnabled,
      click: (item) => updateSettings({ soundEnabled: item.checked }),
    },
    {
      label: 'Автозапуск вместе с Windows',
      type: 'checkbox',
      checked: !!loginSettings.openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
        rebuildTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: 'Перезапустить системный мост',
      click: () => startNativeBridge(),
    },
    {
      label: 'Выход',
      click: () => {
        app.isQuitting = true;
        stopNativeBridge();
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function updateSettings(patch) {
  settings = { ...settings, ...patch };
  saveSettings();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('island:settings', settings);
  }
  rebuildTrayMenu();
}

// Debug: capture screenshots of each visual state (ISLAND_SHOT=<dir>)
async function runShotSequence(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => {
    const img = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
  };
  const cmd = (action, extra = {}) => mainWindow.webContents.send('island:command', { action, ...extra });

  // 1. Pure Idle pill
  cmd('debug-clear-all');
  await wait(700);
  await shot('shot-01-idle');

  // 2. Volume HUD
  cmd('debug-volume');
  await wait(450);
  await shot('shot-02-volume-hud');
  await wait(1750);

  // 3. Seed rich media, lyrics, shelf & clipboard
  cmd('debug-seed-rich');
  await wait(650);
  await shot('shot-03-compact-music');

  // 4. Start Timer -> Dual-Activity Gooey Droplet Separation!
  cmd('debug-start-timer');
  await wait(650);
  await shot('shot-04-gooey-split');

  // 5. Expanded Tabs (including Multi-AI Hub & Native Chat)
  for (const tab of ['media', 'rc', 'shelf', 'timer', 'clipboard', 'system']) {
    cmd('debug-open-tab', { tab });
    await wait(tab === 'rc' ? 2000 : 600);
    await shot('shot-05-expanded-' + tab);
  }
  cmd('debug-open-native-ai');
  await wait(700);
  await shot('shot-06-native-ai');
  cmd('debug-open-ai-picker');
  await wait(650);
  await shot('shot-07-ai-picker');

  app.isQuitting = true;
  stopNativeBridge();
  app.quit();
}

const RC_PARTITION = 'persist:antigravity-rc';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function openRcAuthPopup(targetUrl) {
  const authWin = new BrowserWindow({
    width: 520,
    height: 720,
    title: 'Вход в AI-аккаунт (синхронизируется с Dynamic Island)',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      partition: RC_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  authWin.webContents.setUserAgent(CHROME_UA);
  authWin.loadURL(targetUrl || settings.rcUrl || 'https://antigravity.google.com');
  authWin.on('closed', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('island:command', { action: 'rc-reload' });
    }
  });
}

// Check which AI web services already have saved auth cookies in our persistent session
ipcMain.handle('ai:check-sessions', async () => {
  try {
    const ses = session.fromPartition(RC_PARTITION);
    const all = await ses.cookies.get({});
    const hasCookie = (domainPart, namePart) =>
      all.some(
        (c) =>
          c.domain &&
          c.domain.includes(domainPart) &&
          (!namePart || (c.name && c.name.toLowerCase().includes(namePart.toLowerCase())))
      );

    const googleLogged = hasCookie('google.com', 'SID');
    return {
      antigravity: googleLogged || hasCookie('antigravity.google', ''),
      gemini: googleLogged,
      chatgpt: hasCookie('chatgpt.com', 'session') || hasCookie('openai.com', 'session'),
      claude: hasCookie('claude.ai', 'sessionKey'),
      deepseek: hasCookie('deepseek.com', 'token') || hasCookie('deepseek.com', 'user'),
      perplexity: hasCookie('perplexity.ai', 'session'),
    };
  } catch {
    return {};
  }
});

// Resolve native CLI binaries directly (.exe) so there is zero cmd.exe overhead or escaping risk
function resolveNativeAiBinaries() {
  const npmRoot = path.join(app.getPath('appData'), 'npm');
  const claudeExe = path.join(npmRoot, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const opencodeExe = path.join(npmRoot, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
  const agyScript = app.isPackaged
    ? path.join(process.resourcesPath, 'native-bridge', 'agy_agent.py')
    : path.join(__dirname, '..', 'native-bridge', 'agy_agent.py');

  // Find python executable even if PATH in Explorer-launched GUI apps differs
  let pythonExe = 'python';
  const localAppData = process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
  const localPyRoot = path.join(localAppData, 'Programs', 'Python');
  try {
    if (fs.existsSync(localPyRoot)) {
      const dirs = fs.readdirSync(localPyRoot).sort((a, b) => {
        const na = parseInt(a.replace(/\D+/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D+/g, ''), 10) || 0;
        return nb - na;
      });
      for (const d of dirs) {
        const candidate = path.join(localPyRoot, d, 'python.exe');
        if (fs.existsSync(candidate)) {
          pythonExe = candidate;
          break;
        }
      }
    }
  } catch {}

  return {
    claudeExe: fs.existsSync(claudeExe) ? claudeExe : null,
    opencodeExe: fs.existsSync(opencodeExe) ? opencodeExe : null,
    agyScript: fs.existsSync(agyScript) ? agyScript : null,
    pythonExe,
  };
}

// Auto-discover local CLI agents, Antigravity SDK & local servers (Ollama / LM Studio)
ipcMain.handle('ai:probe-local', async () => {
  const bins = resolveNativeAiBinaries();

  const probeJson = async (url) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1100);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      clearTimeout(t);
      return null;
    }
  };

  const [ollamaRes, lmsRes] = await Promise.all([
    probeJson('http://127.0.0.1:11434/api/tags'),
    probeJson('http://127.0.0.1:1234/v1/models'),
  ]);

  const ollamaModels = Array.isArray(ollamaRes?.models)
    ? ollamaRes.models.map((m) => m.name).filter(Boolean)
    : [];
  const lmsModels = Array.isArray(lmsRes?.data)
    ? lmsRes.data.map((m) => m.id).filter(Boolean)
    : [];

  return {
    claudeCli: !!bins.claudeExe,
    opencodeCli: !!bins.opencodeExe,
    antigravitySdk: !!bins.agyScript,
    ollama: { online: ollamaModels.length > 0 || !!ollamaRes, models: ollamaModels },
    lmstudio: { online: lmsModels.length > 0 || !!lmsRes, models: lmsModels },
  };
});

const activeAiStreams = new Map();
const cancelledAiStreams = new Set();

function killStreamHandle(handle) {
  if (!handle) return;
  try {
    if (handle.pid) {
      spawn('taskkill', ['/pid', String(handle.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    }
    if (handle.kill) handle.kill();
    if (handle.abort) handle.abort();
  } catch {}
}

ipcMain.on('ai:cancel-stream', (_event, requestId) => {
  cancelledAiStreams.add(requestId);
  const handle = activeAiStreams.get(requestId);
  if (handle) {
    killStreamHandle(handle);
    activeAiStreams.delete(requestId);
  }
});

// Unified Native Streaming Orchestrator (Claude CLI, OpenCode/DeepSeek, Antigravity SDK, GPT/Gemini/Ollama APIs)
ipcMain.on('ai:stream-chat', async (event, payload) => {
  const { requestId, prompt, messages, backend, apiKey, model, sessionId } = payload || {};
  const send = (obj) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send('ai:stream-chunk', { requestId, ...obj });
    }
  };

  const bins = resolveNativeAiBinaries();

  try {
    // 1. CLAUDE CODE NATIVE CLI (Claude Opus 5 with live tools & zero API key!)
    if (backend === 'claude-cli') {
      if (!bins.claudeExe) throw new Error('Claude CLI не найден');
      const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
      if (sessionId) args.push('-r', sessionId);

      const child = spawn(bins.claudeExe, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      activeAiStreams.set(requestId, child);

      child.stdin.on('error', () => {});
      child.stdin.write(prompt || '', 'utf8');
      child.stdin.end();

      let buf = '';
      let stderrBuf = '';
      let emittedText = false;
      let emittedViaPartial = false;

      const processClaudeLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        try {
          const ev = JSON.parse(line);
          if (ev.session_id) send({ sessionId: ev.session_id });

          if (ev.type === 'stream_event' && ev.event?.delta?.type === 'thinking_delta' && ev.event.delta.thinking) {
            send({ thinking: ev.event.delta.thinking });
          } else if (ev.type === 'stream_event' && ev.event?.delta?.type === 'text_delta' && ev.event.delta.text) {
            emittedViaPartial = true;
            emittedText = true;
            send({ delta: ev.event.delta.text });
          } else if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
            for (const block of ev.message.content) {
              if (block.type === 'tool_use' && block.name) {
                send({ tool: block.name });
              } else if (block.type === 'text' && block.text && !emittedViaPartial) {
                emittedText = true;
                send({ delta: block.text });
              }
            }
          } else if (ev.type === 'result') {
            if (ev.is_error && ev.result) {
              emittedText = true;
              send({ error: String(ev.result), resetSession: true });
            } else if (!emittedText && ev.result) {
              emittedText = true;
              send({ delta: String(ev.result) });
            }
          }
        } catch {}
      };

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (d) => {
        stderrBuf += d;
      });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          processClaudeLine(buf.slice(0, idx));
          buf = buf.slice(idx + 1);
        }
      });
      child.stdout.on('end', () => {
        if (buf.trim()) {
          processClaudeLine(buf);
          buf = '';
        }
      });

      child.on('close', (code) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled && !emittedText && code !== 0) {
          const cleanErr = stderrBuf.trim().slice(0, 220) || `Claude CLI завершился с кодом ${code}`;
          send({ error: cleanErr, resetSession: true });
        }
        send({ done: true, cancelled: wasCancelled });
      });
      child.on('error', (err) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled) {
          send({ error: err.message, done: true });
        } else {
          send({ done: true, cancelled: true });
        }
      });
      return;
    }

    // 2. OPENCODE NATIVE CLI (DeepSeek V4.1, GLM 5.3, Nemotron 3.5 — free & zero login!)
    if (backend === 'opencode-cli') {
      if (!bins.opencodeExe) throw new Error('OpenCode CLI не найден');
      const ocModel = model || 'opencode/deepseek-v4.1-flash-free';
      const args = ['run', '-m', ocModel, '--format', 'json'];
      if (sessionId) args.push('-s', sessionId);
      const safePrompt = String(prompt || '').slice(0, 24000);
      args.push('--', safePrompt);

      const child = spawn(bins.opencodeExe, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      activeAiStreams.set(requestId, child);

      let buf = '';
      let stderrBuf = '';
      let emittedText = false;

      const processOcLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        try {
          const ev = JSON.parse(line);
          if (ev.sessionID) send({ sessionId: ev.sessionID });
          if (ev.type === 'text' && ev.part?.text) {
            emittedText = true;
            send({ delta: ev.part.text });
          } else if ((ev.type === 'tool_use' || ev.type === 'tool') && ev.part?.tool) {
            send({ tool: ev.part.tool });
          } else if (ev.type === 'error' && ev.error) {
            emittedText = true;
            send({
              error: typeof ev.error === 'string' ? ev.error : JSON.stringify(ev.error),
              resetSession: true,
            });
          }
        } catch {}
      };

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (d) => {
        stderrBuf += d;
      });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          processOcLine(buf.slice(0, idx));
          buf = buf.slice(idx + 1);
        }
      });
      child.stdout.on('end', () => {
        if (buf.trim()) {
          processOcLine(buf);
          buf = '';
        }
      });

      child.on('close', (code) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled && !emittedText && code !== 0) {
          const cleanErr = stderrBuf.trim().slice(0, 220) || `OpenCode CLI завершился с кодом ${code}`;
          send({ error: cleanErr, resetSession: true });
        }
        send({ done: true, cancelled: wasCancelled });
      });
      child.on('error', (err) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled) {
          send({ error: err.message, done: true });
        } else {
          send({ done: true, cancelled: true });
        }
      });
      return;
    }

    // 3. OFFICIAL GOOGLE ANTIGRAVITY PYTHON SDK AGENT (with live tools & streaming!)
    if (backend === 'antigravity-sdk') {
      if (!bins.agyScript) throw new Error('Скрипт agy_agent.py не найден');
      if (!apiKey) {
        throw new Error('Для Antigravity SDK укажи ключ Gemini или OpenAI в ⚙ (либо выбери Claude / DeepSeek — они работают сразу без ключей!)');
      }
      const isOpenAiKey = apiKey.startsWith('sk-');
      const child = spawn(bins.pythonExe, [bins.agyScript], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      activeAiStreams.set(requestId, child);

      child.stdin.on('error', () => {});
      child.stdin.write(
        JSON.stringify({
          prompt: prompt || '',
          apiKey,
          provider: isOpenAiKey ? 'openai' : 'gemini',
          model: model || '',
        }),
        'utf8'
      );
      child.stdin.end();

      let buf = '';
      let stderrBuf = '';
      let emittedText = false;

      const processAgyLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'delta' && ev.delta) {
            emittedText = true;
            send({ delta: ev.delta });
          } else if (ev.type === 'tool' && ev.name) {
            send({ tool: ev.name });
          } else if (ev.type === 'error' && ev.error) {
            emittedText = true;
            send({ error: ev.error });
          }
        } catch {}
      };

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (d) => {
        stderrBuf += d;
      });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          processAgyLine(buf.slice(0, idx));
          buf = buf.slice(idx + 1);
        }
      });
      child.stdout.on('end', () => {
        if (buf.trim()) {
          processAgyLine(buf);
          buf = '';
        }
      });

      child.on('close', (code) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled && !emittedText && code !== 0) {
          send({ error: stderrBuf.trim().slice(0, 220) || `Antigravity SDK ошибка (${code})` });
        }
        send({ done: true, cancelled: wasCancelled });
      });
      child.on('error', (err) => {
        activeAiStreams.delete(requestId);
        const wasCancelled = cancelledAiStreams.delete(requestId);
        if (!wasCancelled) {
          send({ error: err.message, done: true });
        } else {
          send({ done: true, cancelled: true });
        }
      });
      return;
    }

    // 4. DIRECT HTTP SSE STREAMING (OpenAI GPT, Gemini API, DeepSeek API, OpenRouter, Local Ollama & LM Studio)
    const abortCtrl = new AbortController();
    activeAiStreams.set(requestId, abortCtrl);

    let endpoint = '';
    let headers = { 'Content-Type': 'application/json' };
    let chosenModel = model || '';

    if (backend === 'ollama') {
      endpoint = 'http://127.0.0.1:11434/v1/chat/completions';
      chosenModel = chosenModel || 'llama3.2';
    } else if (backend === 'lmstudio') {
      endpoint = 'http://127.0.0.1:1234/v1/chat/completions';
      chosenModel = chosenModel || 'local-model';
    } else if (backend === 'gemini') {
      if (!apiKey) throw new Error('Укажи API-ключ Gemini в ⚙ настройках');
      const gemModel = chosenModel || 'gemini-2.5-flash';
      const gemUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gemModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
      const systemMsgs = (messages || []).filter((m) => m.role === 'system').map((m) => m.content).join('\n');
      const contents = (messages || [])
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));
      const gemBody = { contents };
      if (systemMsgs) {
        gemBody.systemInstruction = { parts: [{ text: systemMsgs }] };
      }
      const res = await fetch(gemUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(gemBody),
        signal: abortCtrl.signal,
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 140)}`);
      }
      await pumpSseStream(res, (json) => {
        const parts = json?.candidates?.[0]?.content?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part?.thought) {
              if (part.text) send({ thinking: part.text });
            } else if (part?.text) {
              send({ delta: part.text });
            }
          }
        }
      });
      activeAiStreams.delete(requestId);
      const wasCancelled = cancelledAiStreams.delete(requestId);
      send({ done: true, cancelled: wasCancelled });
      return;
    } else if (backend === 'deepseek') {
      if (!apiKey) throw new Error('Укажи API-ключ DeepSeek в ⚙');
      endpoint = 'https://api.deepseek.com/chat/completions';
      headers.Authorization = `Bearer ${apiKey}`;
      chosenModel = chosenModel || 'deepseek-chat';
    } else if (backend === 'openrouter') {
      if (!apiKey) throw new Error('Укажи API-ключ OpenRouter в ⚙');
      endpoint = 'https://openrouter.ai/api/v1/chat/completions';
      headers.Authorization = `Bearer ${apiKey}`;
      chosenModel = chosenModel || 'google/gemini-2.5-flash';
    } else {
      // openai
      if (!apiKey) throw new Error('Укажи API-ключ OpenAI GPT в ⚙ (или переключись на Claude / DeepSeek выше — они работают без ключей!)');
      endpoint = 'https://api.openai.com/v1/chat/completions';
      headers.Authorization = `Bearer ${apiKey}`;
      chosenModel = chosenModel || 'gpt-4o-mini';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: chosenModel,
        messages,
        stream: true,
      }),
      signal: abortCtrl.signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
    }

    await pumpSseStream(res, (json) => {
      const delta = json?.choices?.[0]?.delta?.content;
      if (delta) send({ delta });
    });

    activeAiStreams.delete(requestId);
    const wasCancelled = cancelledAiStreams.delete(requestId);
    send({ done: true, cancelled: wasCancelled });
  } catch (err) {
    activeAiStreams.delete(requestId);
    const wasCancelled = cancelledAiStreams.delete(requestId);
    if (!wasCancelled && err?.name !== 'AbortError') {
      send({ error: err?.message || String(err), done: true });
    } else {
      send({ done: true, cancelled: true });
    }
  }
});

async function pumpSseStream(res, onJson) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const flushLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      onJson(JSON.parse(dataStr));
    } catch {}
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      flushLine(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    flushLine(buffer);
  }
}

// Allow OAuth popups initiated inside the embedded <webview> to open in a shared-session window
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setUserAgent(CHROME_UA);
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        openRcAuthPopup(url);
      }
      return { action: 'deny' };
    });
  }
});

ipcMain.on('rc:open-auth-window', (_event, url) => {
  openRcAuthPopup(typeof url === 'string' && /^https?:\/\//i.test(url) ? url : settings.rcUrl);
});

// IPC Handlers
ipcMain.on('island:set-hit-regions', (_event, regions) => {
  if (Array.isArray(regions) && regions.length > 0) {
    hitRegions = regions;
    syncPassthroughNow();
  }
});

ipcMain.on('island:set-force-interactive', (_event, active) => {
  forceInteractive = !!active;
  if (forceInteractive) {
    setIgnoreMouse(false);
  } else {
    syncPassthroughNow();
  }
});

ipcMain.on('island:focus-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    setIgnoreMouse(false);
    mainWindow.show();
    mainWindow.focus();
  }
});

ipcMain.on('bridge:cmd', (_event, cmdObj) => {
  sendBridgeCommand(cmdObj);
});

ipcMain.handle('island:get-settings', () => settings);

ipcMain.on('island:update-settings', (_event, patch) => {
  if (!patch || typeof patch !== 'object') return;
  updateSettings(patch);
  if ('displayIndex' in patch) {
    positionWindow();
    syncPassthroughNow();
  }
});

ipcMain.on('clipboard:write', (_event, text) => {
  if (typeof text === 'string') {
    clipboard.writeText(text);
  }
});

ipcMain.on('shell:open-external', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.on('shell:show-item', (_event, filePath) => {
  if (typeof filePath === 'string' && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
  }
});

ipcMain.handle('shelf:pick-files', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  setIgnoreMouse(false);
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Добавить файлы на полку Dynamic Island',
      properties: ['openFile', 'multiSelections'],
    });
    return res.canceled ? [] : res.filePaths;
  } finally {
    syncPassthroughNow();
  }
});

async function inspectFileList(filePaths) {
  if (!Array.isArray(filePaths)) return [];
  const results = [];
  for (const fp of filePaths) {
    try {
      if (!fp || !fs.existsSync(fp)) continue;
      const stat = fs.statSync(fp);
      const ext = path.extname(fp).toLowerCase();
      let previewDataUrl = null;

      if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext) && stat.size < 12 * 1024 * 1024) {
        const img = nativeImage.createFromPath(fp);
        if (!img.isEmpty()) {
          const resized = img.resize({ width: 96 });
          previewDataUrl = resized.toDataURL();
        }
      } else {
        const icon = await app.getFileIcon(fp, { size: 'normal' });
        if (!icon.isEmpty()) {
          previewDataUrl = icon.toDataURL();
        }
      }

      results.push({
        path: fp,
        name: path.basename(fp),
        size: stat.size,
        isDirectory: stat.isDirectory(),
        ext,
        preview: previewDataUrl,
      });
    } catch {}
  }
  return results;
}

ipcMain.handle('shelf:inspect-files', async (_event, filePaths) => {
  return inspectFileList(filePaths);
});

ipcMain.handle('island:capture-screenshot', async () => {
  if (!mainWindow || mainWindow.isDestroyed() || capturingScreenshot) return null;
  capturingScreenshot = true;
  const wasVisible = mainWindow.isVisible();
  try {
    if (wasVisible) {
      mainWindow.setOpacity(0);
      await new Promise((r) => setTimeout(r, 150));
    }

    const targetDisplay = getTargetDisplay();
    const scale = targetDisplay.scaleFactor || 1;
    const width = Math.max(640, Math.round(targetDisplay.bounds.width * scale));
    const height = Math.max(480, Math.round(targetDisplay.bounds.height * scale));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
    });
    const matched =
      sources.find((s) => String(s.display_id) === String(targetDisplay.id)) || sources[0];
    if (!matched || matched.thumbnail.isEmpty()) return null;

    const snapDir = path.join(app.getPath('temp'), 'AetherIsland');
    fs.mkdirSync(snapDir, { recursive: true });
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    const outPath = path.join(snapDir, `Snap_${stamp}-${ms}.png`);
    fs.writeFileSync(outPath, matched.thumbnail.toPNG());
    clipboard.writeImage(matched.thumbnail);

    const inspected = await inspectFileList([outPath]);
    return inspected[0] || null;
  } catch (err) {
    log('capture-screenshot error:', err && err.message);
    return null;
  } finally {
    if (wasVisible && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOpacity(1);
    }
    capturingScreenshot = false;
  }
});

ipcMain.on('shelf:start-drag', async (event, filePath) => {
  try {
    if (!filePath || !fs.existsSync(filePath)) return;
    if (!fallbackDragIcon) {
      fallbackDragIcon = createTrayIcon();
    }
    let icon = fallbackDragIcon;
    try {
      const fileIcon = await Promise.race([
        app.getFileIcon(filePath, { size: 'normal' }),
        new Promise((resolve) => setTimeout(() => resolve(null), 120)),
      ]);
      if (fileIcon && !fileIcon.isEmpty()) icon = fileIcon;
    } catch {}

    if (event.sender.isDestroyed()) return;
    if (!icon || icon.isEmpty()) return;
    event.sender.startDrag({
      file: filePath,
      icon,
    });
  } catch (err) {
    console.error('startDrag error:', err);
  }
});

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
log('singleInstanceLock=', gotLock);
if (!gotLock) {
  const { dialog } = require('electron');
  app.whenReady().then(() => {
    dialog.showMessageBoxSync({
      type: 'info',
      title: 'Aether Dynamic Island',
      message: 'Dynamic Island уже запущен (посмотри вверху по центру экрана или в трее).\nОткрываю его.',
    });
    app.quit();
  });
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      setIgnoreMouse(false);
      mainWindow.show();
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
      mainWindow.webContents.send('island:command', { action: 'force-expand' });
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const rcSession = session.fromPartition(RC_PARTITION);
    rcSession.setUserAgent(CHROME_UA);

    loadSettings();
    createWindow();
    startNativeBridge();

    try {
      fallbackDragIcon = createTrayIcon();
      tray = new Tray(fallbackDragIcon);
      tray.setToolTip('Aether Dynamic Island');
      tray.on('click', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('island:command', { action: 'toggle-expand' });
        }
      });
      rebuildTrayMenu();
    } catch (err) {
      console.warn('Tray init warning:', err);
    }

    screen.on('display-metrics-changed', () => {
      positionWindow();
      rebuildTrayMenu();
    });
    screen.on('display-added', () => {
      positionWindow();
      rebuildTrayMenu();
    });
    screen.on('display-removed', () => {
      const displays = screen.getAllDisplays();
      if (settings.displayIndex >= displays.length) {
        updateSettings({ displayIndex: Math.max(0, displays.length - 1) });
      }
      positionWindow();
      rebuildTrayMenu();
    });

    globalShortcut.register('Alt+I', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('island:command', { action: 'toggle-expand' });
      }
    });

    globalShortcut.register('Alt+Shift+S', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('island:command', { action: 'open-shelf' });
      }
    });

    globalShortcut.register('Alt+A', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('island:command', { action: 'toggle-rc' });
      }
    });

    globalShortcut.register('Alt+Shift+P', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('island:command', { action: 'capture-screenshot' });
      }
    });
  });
}

app.on('will-quit', () => {
  app.isQuitting = true;
  globalShortcut.unregisterAll();
  for (const [, handle] of activeAiStreams) {
    killStreamHandle(handle);
  }
  activeAiStreams.clear();
  stopNativeBridge();
});
