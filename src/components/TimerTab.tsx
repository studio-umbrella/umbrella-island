import React, { useEffect, useState } from 'react';
import { Play, Pause, RotateCcw, Plus, Minus, Flame, Leaf } from 'lucide-react';
import { focusAudio, FocusAudioSnapshot } from '../utils/focusAudio';

interface TimerTabProps {
  totalSec: number;
  remainingSec: number;
  running: boolean;
  label: string;
  onStartPreset: (sec: number, label: string) => void;
  onToggleRun: () => void;
  onReset: () => void;
  onAddMinute: () => void;
  onSubtractMinute: () => void;
  onOpenControlTab?: () => void;
}

export function formatTimerClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}

const PRESETS = [
  { sec: 60, title: '1м', label: 'Быстрый' },
  { sec: 300, title: '5м', label: 'Перерыв' },
  { sec: 900, title: '15м', label: 'Спринт' },
  { sec: 1500, title: '25м', label: 'Фокус' },
  { sec: 2700, title: '45м', label: 'Поток' },
];

export const TimerTab: React.FC<TimerTabProps> = ({
  totalSec,
  remainingSec,
  running,
  label,
  onStartPreset,
  onToggleRun,
  onReset,
  onAddMinute,
  onSubtractMinute,
  onOpenControlTab,
}) => {
  const [audioSnap, setAudioSnap] = useState<FocusAudioSnapshot>(() => focusAudio.getSnapshot());

  useEffect(() => {
    setAudioSnap(focusAudio.getSnapshot());
    return focusAudio.subscribeState(setAudioSnap);
  }, []);

  const progress = totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0;
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const anySoundActive = audioSnap.preset !== 'off' || audioSnap.activeNature.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
      {/* Main Apple Focus Ring + Clock + Stepper Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              position: 'relative',
              width: 50,
              height: 50,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              filter: running ? 'drop-shadow(0 0 8px rgba(255, 159, 10, 0.35))' : undefined,
              transition: 'filter 0.3s ease',
            }}
          >
            <svg width="50" height="50" style={{ transform: 'rotate(-90deg)' }}>
              <circle cx="25" cy="25" r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
              <circle
                cx="25"
                cy="25"
                r={radius}
                fill="none"
                stroke="var(--ios-orange)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.35s ease' }}
              />
            </svg>
            <Flame size={15} color={running ? 'var(--ios-orange)' : 'rgba(255,255,255,0.45)'} style={{ position: 'absolute' }} />
          </div>

          <div>
            <div style={{ fontSize: 9.5, fontWeight: 680, color: 'var(--ios-orange)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {label || 'Фокус'}
            </div>
            <div className="tabular" style={{ fontSize: 23, fontWeight: 720, letterSpacing: '-0.025em', color: '#fff', lineHeight: 1.08 }}>
              {formatTimerClock(remainingSec)}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4.5 }}>
          <button
            className="glass-btn"
            style={{ width: 27, height: 27 }}
            onClick={onSubtractMinute}
            title="-1 минута"
          >
            <Minus size={11.5} />
          </button>
          <button
            className="glass-btn"
            style={{ height: 27, padding: '0 8px', fontSize: 10.5, fontWeight: 620, gap: 2 }}
            onClick={onAddMinute}
            title="+1 минута"
          >
            <Plus size={11.5} />1м
          </button>
          <button
            className="glass-btn"
            style={{
              width: 34,
              height: 34,
              background: running ? 'rgba(255, 159, 10, 0.22)' : 'var(--ios-orange)',
              color: running ? 'var(--ios-orange)' : '#050507',
              boxShadow: running
                ? 'inset 0 0 0 1px rgba(255, 159, 10, 0.38)'
                : '0 4px 12px rgba(255, 159, 10, 0.35)',
            }}
            onClick={onToggleRun}
          >
            {running ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" style={{ marginLeft: 1.5 }} />}
          </button>
          <button
            className="glass-btn"
            style={{ width: 27, height: 27 }}
            onClick={onReset}
            title="Сброс таймера"
          >
            <RotateCcw size={12.5} />
          </button>
        </div>
      </div>

      {/* Presets Row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        {PRESETS.map((p) => {
          const isSelected = totalSec === p.sec && remainingSec > 0;
          return (
            <button
              key={p.sec}
              className={`glass-btn ${isSelected ? 'active' : ''}`}
              style={{ flex: 1, height: 26, fontSize: 11, fontWeight: 580, borderRadius: 10 }}
              onClick={() => onStartPreset(p.sec, p.label)}
            >
              {p.title}
            </button>
          );
        })}
      </div>

      {/* Subtle shortcut pill to the dedicated Control / Sanctuary tab */}
      {onOpenControlTab && (
        <button
          className="apple-card"
          onClick={onOpenControlTab}
          style={{
            width: '100%',
            padding: '6px 10px',
            borderRadius: 11,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            color: 'rgba(255,255,255,0.85)',
            fontSize: 10.5,
            fontWeight: 560,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <Leaf size={11.5} color={anySoundActive ? '#34d399' : 'var(--text-secondary)'} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {anySoundActive ? audioSnap.stationLabel : 'Фоновое радио и звуки природы'}
            </span>
          </span>
          <span style={{ fontSize: 9.5, color: '#34d399', fontWeight: 620, flexShrink: 0 }}>
            Контроль →
          </span>
        </button>
      )}
    </div>
  );
};
