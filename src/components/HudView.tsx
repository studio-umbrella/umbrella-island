import React, { useEffect, useState } from 'react';
import { Volume2, Volume1, VolumeX, Mic, Video, CheckCircle2, Flame, UploadCloud, Sparkles, Disc3 } from 'lucide-react';
import { HudToast } from '../types';
import { AudioVisualizer } from './AudioVisualizer';
import { AccentPalette } from '../utils/colorExtractor';

interface HudViewProps {
  toast: HudToast;
  palette: AccentPalette;
}

export const HudView: React.FC<HudViewProps> = ({ toast, palette }) => {
  const [artErr, setArtErr] = useState(false);
  const trackArtwork = toast.kind === 'track' ? toast.artwork : null;
  useEffect(() => {
    setArtErr(false);
  }, [trackArtwork]);

  if (toast.kind === 'volume') {
    const Icon = toast.muted || toast.volume === 0 ? VolumeX : toast.volume < 50 ? Volume1 : Volume2;
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 13px',
          gap: 10,
          whiteSpace: 'nowrap',
        }}
      >
        <Icon size={15} color={toast.muted ? 'var(--ios-red)' : '#ffffff'} style={{ flexShrink: 0 }} />
        <div
          style={{
            flex: 1,
            height: 5.5,
            borderRadius: 99,
            background: 'rgba(255,255,255,0.14)',
            boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.45)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${toast.muted ? 0 : toast.volume}%`,
              height: '100%',
              borderRadius: 99,
              background: toast.muted
                ? 'var(--ios-red)'
                : 'linear-gradient(90deg, rgba(255,255,255,0.86), #ffffff)',
              boxShadow: toast.muted ? 'none' : '0 0 10px rgba(255,255,255,0.45)',
              transition: 'width 0.08s ease-out',
            }}
          />
        </div>
        <span className="tabular" style={{ fontSize: 11.5, fontWeight: 660, minWidth: 30, textAlign: 'right', color: '#fff' }}>
          {toast.muted ? 'Mute' : `${toast.volume}%`}
        </span>
      </div>
    );
  }

  if (toast.kind === 'track') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 11px',
          gap: 9,
          whiteSpace: 'nowrap',
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 7,
            overflow: 'hidden',
            background: 'rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {toast.artwork && !artErr ? (
            <img src={toast.artwork} alt="" onError={() => setArtErr(true)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <Disc3 size={13} color={palette.primary} />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {toast.title}
          {toast.artist ? <span style={{ color: 'var(--text-secondary)', fontWeight: 450 }}> · {toast.artist}</span> : null}
        </div>
        <AudioVisualizer
          isPlaying={true}
          peak={0.65}
          leftPeak={0.6}
          rightPeak={0.7}
          colorPrimary={palette.primary}
          colorSecondary={palette.secondary}
          bars={4}
          height={14}
          barWidth={2.2}
          gap={1.8}
        />
      </div>
    );
  }

  if (toast.kind === 'privacy') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 13px',
          gap: 8,
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {toast.micActive && <Mic size={14} color="var(--ios-orange)" />}
          {toast.camActive && <Video size={14} color="var(--ios-green)" />}
          <span style={{ fontSize: 11.5, fontWeight: 600 }}>
            {toast.camActive && toast.micActive ? 'Камера и микрофон' : toast.camActive ? 'Камера' : 'Микрофон'}
          </span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {toast.apps.join(', ')}
        </span>
      </div>
    );
  }

  if (toast.kind === 'timer-done') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 14px',
          gap: 8,
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Flame size={15} color="var(--ios-orange)" />
          <span style={{ fontSize: 12, fontWeight: 650 }}>Таймер завершён</span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--ios-orange)', fontWeight: 600 }}>{toast.label}</span>
      </div>
    );
  }

  if (toast.kind === 'shelf-added') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 13px',
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <UploadCloud size={15} color="var(--ios-blue)" />
          <span style={{ fontSize: 11.5, fontWeight: 600 }}>На полке</span>
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--ios-blue)', fontWeight: 650 }}>+{toast.count}</span>
      </div>
    );
  }

  if (toast.kind === 'clipboard') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 13px',
          gap: 8,
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <CheckCircle2 size={14} color="var(--ios-green)" />
          <span style={{ fontSize: 11.5, fontWeight: 600 }}>Скопировано</span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {toast.preview}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 13px',
        gap: 8,
        whiteSpace: 'nowrap',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <Sparkles size={14} color={toast.accent} />
        <span style={{ fontSize: 11.5, fontWeight: 650 }}>{toast.title}</span>
      </div>
      <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {toast.subtitle}
      </span>
    </div>
  );
};
