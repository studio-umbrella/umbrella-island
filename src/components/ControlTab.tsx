import React, { useEffect, useState } from 'react';
import {
  Headphones,
  Radio,
  Sparkles,
  Moon,
  VolumeX,
  Volume2,
  Volume1,
  CloudRain,
  CloudLightning,
  Flame,
  Waves,
  Trees,
  Stars,
  Droplets,
  BellOff,
  Coffee,
  SkipForward,
  RotateCcw,
} from 'lucide-react';
import {
  focusAudio,
  FocusAudioSnapshot,
  FocusSoundPreset,
  NatureSoundId,
} from '../utils/focusAudio';

interface ControlTabProps {
  focusSilent: boolean;
  keepAwake: boolean;
  onToggleFocusSilent: () => void;
  onToggleKeepAwake: () => void;
}

const RADIO_STATIONS: Array<{
  id: FocusSoundPreset;
  title: string;
  subtitle: string;
  icon: typeof Headphones;
  accent: string;
}> = [
  { id: 'off', title: 'Тишина', subtitle: 'Выкл', icon: VolumeX, accent: 'rgba(255,255,255,0.65)' },
  { id: 'lofi', title: 'Lo-Fi', subtitle: 'Спокойный эфир', icon: Headphones, accent: '#c084fc' },
  { id: 'chillhop', title: 'Jazz', subtitle: 'Мягкий лаунж', icon: Radio, accent: '#fbbf24' },
  { id: 'synth', title: 'Synth', subtitle: 'Ночной вайб', icon: Sparkles, accent: '#38bdf8' },
  { id: 'ambient', title: 'Дзен', subtitle: 'Космос и покой', icon: Moon, accent: '#34d399' },
];

const NATURE_ITEMS: Array<{
  id: NatureSoundId;
  label: string;
  icon: typeof CloudRain;
  color: string;
  bg: string;
}> = [
  { id: 'rain', label: 'Дождь', icon: CloudRain, color: '#7dd3fc', bg: 'rgba(56, 189, 248, 0.22)' },
  { id: 'thunder', label: 'Гроза', icon: CloudLightning, color: '#a5b4fc', bg: 'rgba(129, 140, 248, 0.22)' },
  { id: 'campfire', label: 'Костёр', icon: Flame, color: '#fdba74', bg: 'rgba(251, 146, 60, 0.22)' },
  { id: 'forest', label: 'Лес', icon: Trees, color: '#86efac', bg: 'rgba(74, 222, 128, 0.2)' },
  { id: 'stream', label: 'Ручей', icon: Droplets, color: '#67e8f9', bg: 'rgba(34, 211, 238, 0.2)' },
  { id: 'night', label: 'Ночь', icon: Stars, color: '#d8b4fe', bg: 'rgba(192, 132, 252, 0.22)' },
  { id: 'ocean', label: 'Океан', icon: Waves, color: '#93c5fd', bg: 'rgba(96, 165, 250, 0.22)' },
];

export const ControlTab: React.FC<ControlTabProps> = ({
  focusSilent,
  keepAwake,
  onToggleFocusSilent,
  onToggleKeepAwake,
}) => {
  const [snap, setSnap] = useState<FocusAudioSnapshot>(() => focusAudio.getSnapshot());

  useEffect(() => {
    setSnap(focusAudio.getSnapshot());
    return focusAudio.subscribeState(setSnap);
  }, []);

  const radioOn = snap.preset !== 'off';
  const natureOn = snap.activeNature.length > 0;
  const anyPlaying = radioOn || natureOn;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, paddingTop: 2 }}>
      {/* Zen Header Card: Current Sanctuary Status + Anti-Distraction Shields */}
      <div
        className="apple-card"
        style={{
          padding: '7.5px 9.5px',
          borderRadius: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          background: anyPlaying
            ? 'linear-gradient(135deg, rgba(52, 211, 153, 0.13) 0%, rgba(56, 189, 248, 0.08) 55%, rgba(139, 92, 246, 0.12) 100%)'
            : undefined,
          borderColor: anyPlaying ? 'rgba(110, 231, 183, 0.22)' : undefined,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7.5, minWidth: 0 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              flexShrink: 0,
              background:
                snap.status === 'buffering'
                  ? 'var(--ios-orange)'
                  : anyPlaying
                  ? '#34d399'
                  : 'rgba(255,255,255,0.25)',
              boxShadow:
                snap.status === 'buffering'
                  ? '0 0 8px var(--ios-orange)'
                  : anyPlaying
                  ? '0 0 9px rgba(52, 211, 153, 0.85)'
                  : 'none',
            }}
          />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 650,
                color: '#fff',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {snap.status === 'buffering' ? `Эфир · ${snap.stationLabel}` : snap.stationLabel}
            </div>
            <div
              style={{
                fontSize: 9.5,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {radioOn && natureOn
                ? `Радио 24/7 + микс природы (${snap.activeNature.length})`
                : radioOn
                ? 'Живое спокойное радио 24/7 · без отвлечений'
                : natureOn
                ? `Живые звуки природы (${snap.activeNature.length} актив.)`
                : 'Выберите спокойное радио или звуки природы'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            className={`glass-btn ${focusSilent ? 'active' : ''}`}
            onClick={onToggleFocusSilent}
            title="Тихий фокус: отключить звуки уведомлений островка, чтобы ничто не отвлекало"
            style={{
              height: 24,
              padding: '0 7.5px',
              fontSize: 9.5,
              fontWeight: 610,
              gap: 3.5,
              borderRadius: 8.5,
              background: focusSilent ? 'rgba(167, 139, 250, 0.25)' : 'rgba(255,255,255,0.06)',
              color: focusSilent ? '#ddd6fe' : 'var(--text-secondary)',
              boxShadow: 'none',
            }}
          >
            <BellOff size={10.5} />
            Дзен
          </button>

          <button
            className={`glass-btn ${keepAwake ? 'active' : ''}`}
            onClick={onToggleKeepAwake}
            title="Не гасить экран во время фокуса"
            style={{
              width: 24,
              height: 24,
              borderRadius: 8.5,
              background: keepAwake ? 'rgba(255, 159, 10, 0.24)' : 'rgba(255,255,255,0.06)',
              color: keepAwake ? '#fde68a' : 'var(--text-secondary)',
              boxShadow: 'none',
            }}
          >
            <Coffee size={11} />
          </button>

          {anyPlaying && (
            <button
              className="glass-btn"
              onClick={() => focusAudio.stop()}
              title="Выключить все фоновые звуки"
              style={{
                width: 24,
                height: 24,
                borderRadius: 8.5,
                background: 'rgba(255,255,255,0.06)',
                color: 'rgba(255,255,255,0.7)',
                boxShadow: 'none',
              }}
            >
              <RotateCcw size={10.5} />
            </button>
          )}
        </div>
      </div>

      {/* Section 1: Calm Live 24/7 Radio Selector */}
      <div
        className="apple-card"
        style={{
          padding: '6.5px 7.5px',
          borderRadius: 13,
          display: 'flex',
          flexDirection: 'column',
          gap: 5.5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
          <span style={{ fontSize: 9.5, fontWeight: 640, color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>
            СПОКОЙНОЕ РАДИО 24/7
          </span>
          {radioOn && snap.channelCount > 1 && (
            <button
              className="glass-btn"
              onClick={() => focusAudio.nextChannel()}
              title="Переключить волну радиостанции"
              style={{
                height: 17,
                padding: '0 6px',
                fontSize: 9,
                fontWeight: 610,
                gap: 3,
                borderRadius: 6,
                background: 'rgba(255,255,255,0.08)',
                color: '#fde68a',
                boxShadow: 'none',
              }}
            >
              <SkipForward size={8.5} />
              Волна {snap.channelIndex + 1}/{snap.channelCount}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {RADIO_STATIONS.map((st) => {
            const Icon = st.icon;
            const active = snap.preset === st.id;
            return (
              <button
                key={st.id}
                className={`glass-btn ${active ? 'active' : ''}`}
                onClick={() => focusAudio.start(st.id)}
                title={
                  active && st.id !== 'off'
                    ? `${st.subtitle} · нажмите ещё раз для смены волны`
                    : st.subtitle
                }
                style={{
                  flex: 1,
                  height: 26,
                  fontSize: 10,
                  fontWeight: 610,
                  gap: 3.5,
                  borderRadius: 9,
                  background: active
                    ? st.id === 'off'
                      ? 'rgba(255,255,255,0.13)'
                      : 'linear-gradient(135deg, rgba(139,92,246,0.32), rgba(52,211,153,0.2))'
                    : 'rgba(255,255,255,0.04)',
                  color: active && st.id !== 'off' ? '#fff' : undefined,
                  border: active && st.id !== 'off' ? '0.5px solid rgba(167,139,250,0.4)' : 'none',
                  boxShadow: 'none',
                }}
              >
                <Icon size={11} color={active ? st.accent : 'var(--text-secondary)'} />
                {st.title}
              </button>
            );
          })}
        </div>

        {radioOn && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '1px 2px 0' }}>
            <button
              className="glass-btn"
              onClick={() => focusAudio.toggleMute()}
              title={snap.volume <= 0.005 ? 'Включить радио' : `Громкость радио: ${Math.round(snap.volume * 100)}%`}
              style={{ width: 18, height: 18, padding: 0, background: 'transparent', boxShadow: 'none' }}
            >
              {snap.volume <= 0.005 ? (
                <VolumeX size={11} color="var(--ios-red)" />
              ) : snap.volume < 0.45 ? (
                <Volume1 size={11} color="var(--text-secondary)" />
              ) : (
                <Volume2 size={11} color="var(--text-secondary)" />
              )}
            </button>
            <div
              className="apple-slider-track"
              style={{ height: 4, flex: 1 }}
              onWheel={(e) => {
                e.preventDefault();
                focusAudio.setVolume(snap.volume + (e.deltaY < 0 ? 0.05 : -0.05));
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const raw = (e.clientX - rect.left) / Math.max(1, rect.width);
                focusAudio.setVolume(raw < 0.025 ? 0 : Math.max(0, Math.min(1, raw)));
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const raw = (e.clientX - rect.left) / Math.max(1, rect.width);
                focusAudio.setVolume(raw < 0.025 ? 0 : Math.max(0, Math.min(1, raw)));
              }}
            >
              <div
                className="apple-slider-fill"
                style={{
                  width: `${Math.round(snap.volume * 100)}%`,
                  background: 'linear-gradient(90deg, #a78bfa, #34d399)',
                  transition: 'none',
                }}
              />
            </div>
            <span className="tabular" style={{ fontSize: 9, color: 'var(--text-muted)', width: 25, textAlign: 'right' }}>
              {Math.round(snap.volume * 100)}%
            </span>
          </div>
        )}
      </div>

      {/* Section 2: Authentic Nature Soundscape Mixer (Multi-Layer Combinable!) */}
      <div
        className="apple-card"
        style={{
          padding: '6.5px 7.5px',
          borderRadius: 13,
          display: 'flex',
          flexDirection: 'column',
          gap: 5.5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
          <span style={{ fontSize: 9.5, fontWeight: 640, color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>
            АУТЕНТИЧНАЯ ПРИРОДА (МОЖНО СМЕШИВАТЬ)
          </span>
          {natureOn && (
            <button
              onClick={() => focusAudio.clearAllNature()}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'rgba(255,255,255,0.55)',
                fontSize: 9,
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Сбросить ({snap.activeNature.length})
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {NATURE_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = snap.activeNature.includes(item.id);
            return (
              <button
                key={item.id}
                className={`glass-btn ${active ? 'active' : ''}`}
                onClick={() => focusAudio.toggleNature(item.id)}
                title={`${item.label} — можно включать отдельно или смешивать с другими звуками и радио`}
                style={{
                  flex: '1 1 calc(25% - 4px)',
                  minWidth: 74,
                  height: 25,
                  padding: '0 6px',
                  fontSize: 10,
                  fontWeight: 600,
                  gap: 4,
                  borderRadius: 8.5,
                  background: active ? item.bg : 'rgba(255,255,255,0.04)',
                  color: active ? item.color : 'var(--text-secondary)',
                  border: active ? `0.5px solid ${item.color}55` : 'none',
                  boxShadow: 'none',
                }}
              >
                <Icon size={11} color={active ? item.color : 'var(--text-secondary)'} />
                {item.label}
              </button>
            );
          })}
        </div>

        {natureOn && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '1px 2px 0' }}>
            <button
              className="glass-btn"
              onClick={() => focusAudio.toggleNatureMute()}
              title={
                snap.natureVolume <= 0.005
                  ? 'Включить звуки природы'
                  : `Громкость природы: ${Math.round(snap.natureVolume * 100)}%`
              }
              style={{ width: 18, height: 18, padding: 0, background: 'transparent', boxShadow: 'none' }}
            >
              {snap.natureVolume <= 0.005 ? (
                <VolumeX size={11} color="var(--ios-red)" />
              ) : snap.natureVolume < 0.45 ? (
                <Volume1 size={11} color="#7dd3fc" />
              ) : (
                <Volume2 size={11} color="#7dd3fc" />
              )}
            </button>
            <div
              className="apple-slider-track"
              style={{ height: 4, flex: 1 }}
              onWheel={(e) => {
                e.preventDefault();
                focusAudio.setNatureVolume(snap.natureVolume + (e.deltaY < 0 ? 0.05 : -0.05));
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const raw = (e.clientX - rect.left) / Math.max(1, rect.width);
                focusAudio.setNatureVolume(raw < 0.025 ? 0 : Math.max(0, Math.min(1, raw)));
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const raw = (e.clientX - rect.left) / Math.max(1, rect.width);
                focusAudio.setNatureVolume(raw < 0.025 ? 0 : Math.max(0, Math.min(1, raw)));
              }}
            >
              <div
                className="apple-slider-fill"
                style={{
                  width: `${Math.round(snap.natureVolume * 100)}%`,
                  background: 'linear-gradient(90deg, #38bdf8, #86efac)',
                  transition: 'none',
                }}
              />
            </div>
            <span className="tabular" style={{ fontSize: 9, color: 'var(--text-muted)', width: 25, textAlign: 'right' }}>
              {Math.round(snap.natureVolume * 100)}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
