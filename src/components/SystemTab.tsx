import React from 'react';
import {
  Cpu,
  MemoryStick,
  Mic,
  Video,
  ShieldCheck,
  Lock,
  PanelTop,
  Camera,
  BellOff,
  Bell,
  Maximize2,
  Pipette,
  Coffee,
  Gamepad2,
  EyeOff,
  RefreshCw,
  Download,
  Umbrella,
} from 'lucide-react';
import {
  AudioInfo,
  IslandSettings,
  PrivacyInfo,
  SystemInfo,
  UpdateCheckResult,
  UpdateProgressEvent,
} from '../types';

interface SystemTabProps {
  sys: SystemInfo;
  cpuHistory: number[];
  privacy: PrivacyInfo;
  audio: AudioInfo;
  settings: IslandSettings;
  keepAwake: boolean;
  isCapturing?: boolean;
  onToggleKeepAwake: () => void;
  onStartEyedropper: () => void;
  onHideIsland: () => void;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onLockScreen: () => void;
  onCaptureScreenshot: () => void;
  updateStatus?: UpdateCheckResult | null;
  updateProgress?: UpdateProgressEvent | null;
  checkingUpdate?: boolean;
  onCheckUpdates?: () => void;
  onInstallUpdate?: (downloadUrl: string, version: string) => void;
}

export const SystemTab: React.FC<SystemTabProps> = ({
  sys,
  cpuHistory,
  privacy,
  settings,
  keepAwake,
  isCapturing,
  onToggleKeepAwake,
  onStartEyedropper,
  onHideIsland,
  onUpdateSettings,
  onLockScreen,
  onCaptureScreenshot,
  updateStatus,
  updateProgress,
  checkingUpdate,
  onCheckUpdates,
  onInstallUpdate,
}) => {
  const anyPrivacyActive = privacy.micActive || privacy.camActive;
  const autoHideGames = settings.autoHideFullscreen !== false;
  const autoUpdateOn = settings.autoUpdateEnabled !== false;

  const pts = cpuHistory.map((val, idx) => {
    const x = cpuHistory.length > 1 ? (idx / (cpuHistory.length - 1)) * 86 : 0;
    const y = 18 - Math.min(1, Math.max(0.04, val / 100)) * 16;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const sparkPoints = pts.join(' ');
  const sparkArea = pts.length > 1 ? `0,20 ${sparkPoints} 86,20` : '';

  const scalePresets = [0.9, 1.0, 1.1];
  const currentScale = settings.scale || 1.0;
  const nextScale =
    scalePresets[(scalePresets.findIndex((s) => Math.abs(s - currentScale) < 0.04) + 1) % scalePresets.length];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6.5, paddingTop: 2 }}>
      {/* Apple Bento Telemetry Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
        {/* CPU Card */}
        <div className="apple-card" style={{ padding: '8px 9.5px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10, fontWeight: 560, color: 'var(--text-secondary)' }}>Процессор</span>
            <Cpu size={12} color="#38bdf8" />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 3 }}>
            <span className="tabular" style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.05 }}>
              {sys.cpu.toFixed(0)}%
            </span>
            <svg width="48" height="20" viewBox="0 0 86 20" style={{ overflow: 'visible' }}>
              <defs>
                <linearGradient id="cpuAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                </linearGradient>
              </defs>
              {sparkArea && <polygon fill="url(#cpuAreaGrad)" points={sparkArea} />}
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={sparkPoints}
              />
            </svg>
          </div>
          <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 2 }}>Нагрузка ядер</div>
        </div>

        {/* RAM Card */}
        <div className="apple-card" style={{ padding: '8px 9.5px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10, fontWeight: 560, color: 'var(--text-secondary)' }}>Память</span>
            <MemoryStick size={12} color="#c084fc" />
          </div>
          <div className="tabular" style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.02em', marginTop: 3, lineHeight: 1.05 }}>
            {sys.ramPercent}%
          </div>
          <div style={{ width: '100%', height: 3.5, borderRadius: 99, background: 'rgba(255,255,255,0.1)', overflow: 'hidden', marginTop: 4 }}>
            <div
              style={{
                width: `${Math.min(100, Math.max(4, sys.ramPercent))}%`,
                height: '100%',
                borderRadius: 99,
                background: 'linear-gradient(90deg, #8b5cf6, #c084fc)',
                transition: 'width 0.35s ease',
              }}
            />
          </div>
          <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {sys.ramUsedGb} / {sys.ramTotalGb} ГБ
          </div>
        </div>

        {/* Privacy & Power Card */}
        <div
          className="apple-card"
          style={{
            background: anyPrivacyActive
              ? 'linear-gradient(180deg, rgba(255, 159, 10, 0.16), rgba(255, 159, 10, 0.08))'
              : 'linear-gradient(180deg, rgba(48, 209, 88, 0.13), rgba(48, 209, 88, 0.05))',
            borderColor: anyPrivacyActive ? 'rgba(255,159,10,0.36)' : 'rgba(48,209,88,0.26)',
            padding: '8px 9.5px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10, fontWeight: 560, color: 'var(--text-secondary)' }}>Приватность</span>
            {anyPrivacyActive ? (
              <div style={{ display: 'flex', gap: 3 }}>
                {privacy.micActive && <Mic size={11.5} color="var(--ios-orange)" />}
                {privacy.camActive && <Video size={11.5} color="var(--ios-green)" />}
              </div>
            ) : (
              <ShieldCheck size={12.5} color="var(--ios-green)" />
            )}
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 680, color: '#fff', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {anyPrivacyActive ? [...privacy.micApps, ...privacy.camApps].join(', ') || 'Активен' : 'Защищено'}
          </div>
          <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {sys.hasBattery ? `${sys.isCharging ? '⚡ ' : ''}${sys.batteryPercent}%` : 'Питание AC'}
          </div>
        </div>
      </div>

      {/* Control Center Row 1: Studio Tools (Screenshot, Eyedropper, Keep Awake, Silent) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
        <button
          className="glass-btn"
          disabled={isCapturing}
          style={{
            height: 30,
            borderRadius: 12,
            fontSize: 10.5,
            fontWeight: 580,
            gap: 4.5,
            opacity: isCapturing ? 0.55 : 1,
          }}
          onClick={onCaptureScreenshot}
          title="Снимок экрана на полку и в буфер (Alt+Shift+P)"
        >
          <Camera size={12} color="#38bdf8" />
          {isCapturing ? '...' : 'Скрин'}
        </button>

        <button
          className="glass-btn"
          style={{ height: 30, borderRadius: 12, fontSize: 10.5, fontWeight: 580, gap: 4.5 }}
          onClick={onStartEyedropper}
          title="Живая пипетка цвета экрана с копированием HEX (Alt+Shift+C)"
        >
          <Pipette size={12} color="#f472b6" />
          Пипетка
        </button>

        <button
          className={`glass-btn ${keepAwake ? 'active' : ''}`}
          style={{
            height: 30,
            borderRadius: 12,
            fontSize: 10.5,
            fontWeight: 580,
            gap: 4.5,
            background: keepAwake ? 'rgba(255, 159, 10, 0.24)' : undefined,
            color: keepAwake ? '#fde68a' : undefined,
          }}
          onClick={onToggleKeepAwake}
          title="Не давать ПК и монитору засыпать (Caffeine Mode)"
        >
          <Coffee size={12} color={keepAwake ? 'var(--ios-orange)' : 'rgba(255,255,255,0.75)'} />
          Не спать
        </button>

        <button
          className={`glass-btn ${settings.focusSilent ? 'active' : ''}`}
          style={{
            height: 30,
            borderRadius: 12,
            fontSize: 10.5,
            fontWeight: 580,
            gap: 4.5,
            background: settings.focusSilent ? 'rgba(139, 92, 246, 0.25)' : undefined,
          }}
          onClick={() => onUpdateSettings({ focusSilent: !settings.focusSilent })}
          title="Режим Не беспокоить (скрывает всплывающие уведомления и звуки)"
        >
          {settings.focusSilent ? <BellOff size={12} color="#c084fc" /> : <Bell size={12} color="rgba(255,255,255,0.75)" />}
          {settings.focusSilent ? 'Тихо' : 'Звонко'}
        </button>
      </div>

      {/* Control Center Row 2: Game Auto-Hide, Manual Hide (Alt+H), Style, Scale & Lock */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <button
          className={`glass-btn ${autoHideGames ? 'active' : ''}`}
          style={{
            flex: 1.15,
            height: 27,
            borderRadius: 11,
            fontSize: 10,
            fontWeight: 580,
            gap: 4,
            background: autoHideGames ? 'rgba(48, 209, 88, 0.16)' : undefined,
            color: autoHideGames ? '#86efac' : undefined,
          }}
          onClick={() => onUpdateSettings({ autoHideFullscreen: !autoHideGames })}
          title="Автоматически прятать островок в полноэкранных играх и видео"
        >
          <Gamepad2 size={11.5} color={autoHideGames ? 'var(--ios-green)' : 'rgba(255,255,255,0.65)'} />
          В играх
        </button>

        <button
          className="glass-btn"
          style={{ flex: 1, height: 27, borderRadius: 11, fontSize: 10, fontWeight: 580, gap: 4 }}
          onClick={onHideIsland}
          title="Спрятать островок (Alt+H или клик в трее — вернуть)"
        >
          <EyeOff size={11} color="rgba(255,255,255,0.78)" />
          Скрыть
        </button>

        <button
          className={`glass-btn ${settings.notchMode ? 'active' : ''}`}
          style={{ flex: 1, height: 27, borderRadius: 11, fontSize: 10, fontWeight: 560, gap: 4 }}
          onClick={() => onUpdateSettings({ notchMode: !settings.notchMode })}
          title="Форма острова: Капсула или Вырез экрана"
        >
          <PanelTop size={11} color="#c084fc" />
          {settings.notchMode ? 'Вырез' : 'Капсула'}
        </button>

        <button
          className="glass-btn"
          style={{ height: 27, padding: '0 8px', borderRadius: 11, fontSize: 10, fontWeight: 580, gap: 3 }}
          onClick={() => onUpdateSettings({ scale: nextScale })}
          title="Масштаб Dynamic Island (90% / 100% / 110%)"
        >
          <Maximize2 size={10.5} color="rgba(255,255,255,0.72)" />
          {Math.round(currentScale * 100)}%
        </button>

        <button
          className="glass-btn"
          style={{ width: 30, height: 27, borderRadius: 11, flexShrink: 0 }}
          onClick={onLockScreen}
          title="Заблокировать Windows (Win+L)"
        >
          <Lock size={11.5} color="rgba(255,255,255,0.8)" />
        </button>
      </div>

      {/* Hardcoded Studio Umbrella Release-Branch Auto-Updater Card */}
      <div
        className="apple-card"
        style={{
          padding: '7px 9.5px',
          borderRadius: 13,
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          borderColor: updateStatus?.updateAvailable ? 'rgba(52, 211, 153, 0.35)' : undefined,
          background: updateStatus?.updateAvailable
            ? 'linear-gradient(135deg, rgba(52, 211, 153, 0.14), rgba(56, 189, 248, 0.08))'
            : undefined,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6.5, minWidth: 0 }}>
            <Umbrella
              size={13}
              color={updateStatus?.updateAvailable ? '#34d399' : '#c084fc'}
              style={{ flexShrink: 0 }}
            />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 640,
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {updateProgress
                  ? updateProgress.stage === 'restarting'
                    ? `Перезапуск Umbrella Island v${updateProgress.version}...`
                    : `Загрузка v${updateProgress.version} (${updateProgress.percent}%)`
                  : updateStatus?.updateAvailable
                  ? `Доступно обновление v${updateStatus.latestVersion}`
                  : `Umbrella Island v${updateStatus?.currentVersion || '2.0.0'}`}
              </div>
              <div
                style={{
                  fontSize: 9,
                  color: updateStatus?.error ? '#fca5a5' : 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {updateStatus?.error
                  ? updateStatus.error
                  : updateStatus?.updateAvailable
                  ? 'Свежий релиз Studio Umbrella готов к установке'
                  : `Studio Umbrella · ${updateStatus?.latestVersion ? 'актуальная версия' : autoUpdateOn ? 'автообновление активно' : 'канал release'}`}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {updateStatus?.updateAvailable && updateStatus.downloadUrl && !updateProgress && (
              <button
                className="glass-btn active"
                onClick={() =>
                  onInstallUpdate?.(updateStatus.downloadUrl!, updateStatus.latestVersion || 'latest')
                }
                title="Скачать свежий релиз Studio Umbrella и перезапустить"
                style={{
                  height: 23,
                  padding: '0 8.5px',
                  borderRadius: 8,
                  fontSize: 9.5,
                  fontWeight: 640,
                  gap: 3.5,
                  background: 'rgba(52, 211, 153, 0.28)',
                  color: '#a7f3d0',
                }}
              >
                <Download size={10.5} />
                Обновить
              </button>
            )}

            <button
              className="glass-btn"
              onClick={() => onCheckUpdates?.()}
              disabled={!!checkingUpdate || !!updateProgress}
              title="Проверить наличие новой версии в ветке release"
              style={{
                height: 23,
                padding: '0 7.5px',
                borderRadius: 8,
                fontSize: 9.5,
                fontWeight: 590,
                gap: 3.5,
              }}
            >
              <RefreshCw
                size={10}
                style={{
                  animation: checkingUpdate ? 'spin 0.9s linear infinite' : undefined,
                }}
              />
              {!updateStatus?.updateAvailable && (checkingUpdate ? '...' : 'Проверить')}
            </button>
          </div>
        </div>

        {updateProgress && (
          <div className="apple-slider-track" style={{ height: 3.5, cursor: 'default' }}>
            <div
              className="apple-slider-fill"
              style={{
                width: `${updateProgress.percent}%`,
                background: 'linear-gradient(90deg, #c084fc, #34d399)',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
