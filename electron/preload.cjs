const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('islandAPI', {
  setHitRegions: (regions) => ipcRenderer.send('island:set-hit-regions', regions),
  setForceInteractive: (active) => ipcRenderer.send('island:set-force-interactive', active),
  focusWindow: () => ipcRenderer.send('island:focus-window'),
  sendBridgeCmd: (cmdObj) => ipcRenderer.send('bridge:cmd', cmdObj),
  getSettings: () => ipcRenderer.invoke('island:get-settings'),
  updateSettings: (patch) => ipcRenderer.send('island:update-settings', patch),
  writeClipboard: (text) => ipcRenderer.send('clipboard:write', text),
  openExternal: (url) => ipcRenderer.send('shell:open-external', url),
  openRcAuthWindow: (url) => ipcRenderer.send('rc:open-auth-window', url),
  checkAiSessions: () => ipcRenderer.invoke('ai:check-sessions'),
  probeLocalAi: () => ipcRenderer.invoke('ai:probe-local'),
  streamAiChat: (payload) => ipcRenderer.send('ai:stream-chat', payload),
  cancelAiStream: (requestId) => ipcRenderer.send('ai:cancel-stream', requestId),
  onAiStreamChunk: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('ai:stream-chunk', handler);
    return () => ipcRenderer.removeListener('ai:stream-chunk', handler);
  },
  showItemInFolder: (filePath) => ipcRenderer.send('shell:show-item', filePath),
  pickFiles: () => ipcRenderer.invoke('shelf:pick-files'),
  inspectFiles: (filePaths) => ipcRenderer.invoke('shelf:inspect-files', filePaths),
  captureScreenshot: () => ipcRenderer.invoke('island:capture-screenshot'),
  startFileDrag: (filePath) => ipcRenderer.send('shelf:start-drag', filePath),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file?.path || '';
    }
  },

  onMedia: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('bridge:media', handler);
    return () => ipcRenderer.removeListener('bridge:media', handler);
  },
  onAudio: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('bridge:audio', handler);
    return () => ipcRenderer.removeListener('bridge:audio', handler);
  },
  onTelemetry: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('bridge:telemetry', handler);
    return () => ipcRenderer.removeListener('bridge:telemetry', handler);
  },
  onClipboard: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('bridge:clipboard', handler);
    return () => ipcRenderer.removeListener('bridge:clipboard', handler);
  },
  onProximity: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('bridge:proximity', handler);
    return () => ipcRenderer.removeListener('bridge:proximity', handler);
  },
  onSettings: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('island:settings', handler);
    return () => ipcRenderer.removeListener('island:settings', handler);
  },
  onCommand: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('island:command', handler);
    return () => ipcRenderer.removeListener('island:command', handler);
  },
});
