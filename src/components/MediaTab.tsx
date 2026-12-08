import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Volume1,
  VolumeX,
  Disc3,
  Quote,
  Leaf,
  Copy,
  Check,
} from 'lucide-react';
import { AudioInfo, LyricLine, MediaInfo } from '../types';
import { AudioVisualizer } from './AudioVisualizer';
import { AccentPalette } from '../utils/colorExtractor';
import { focusAudio, FocusAudioSnapshot } from '../utils/focusAudio';

interface MediaTabProps {
  media: MediaInfo | null;
  audio: AudioInfo;
  palette: AccentPalette;
  lyrics: LyricLine[] | null;
  lyricsEnabled: boolean;
  onToggleLyrics: () => void;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onCopyTrack?: (text: string) => void;
  onOpenControlTab?: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const MediaTab: React.FC<MediaTabProps> = ({
  media,
  audio,
  palette,
  lyrics,
  lyricsEnabled,
  onToggleLyrics,
  onPlayPause,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCopyTrack,
  onOpenControlTab,
}) => {
  const [copiedTrack, setCopiedTrack] = useState(false);
  const [artErr, setArtErr] = useState(false);
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const [lofiSnap, setLofiSnap] = useState<FocusAudioSnapshot>(() => focusAudio.getSnapshot());
  const lastSeekSentRef = useRef(0);

  useEffect(() => {
    setLofiSnap(focusAudio.getSnapshot());
    return focusAudio.subscribeState(setLofiSnap);
  }, []);

  useEffect(() => {
    setArtErr(false);
    setScrubSec(null);
  }, [media?.trackKey, media?.artwork]);

  const activeLyricIndex = useMemo(() => {
    if (!lyrics || !media) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (media.positionSec + 0.35 >= lyrics[i].timeSec) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, media?.positionSec]);

  if (!media) {
    const anyFocusSound = lofiSnap.preset !== 'off' || lofiSnap.activeNature.length > 0;
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 2px 2px',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <motion.div
            animate={{ rotate: [0, 360] }}
            transition={{ duration: anyFocusSound ? 10 : 18, repeat: Infinity, ease: 'linear' }}
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: anyFocusSound
                ? 'linear-gradient(135deg, rgba(52,211,153,0.34), rgba(56,189,248,0.24))'
                : 'linear-gradient(135deg, rgba(139,92,246,0.28), rgba(56,189,248,0.18))',
              border: '0.5px solid rgba(255,255,255,0.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Disc3 size={20} color={anyFocusSound ? '#6ee7b7' : 'rgba(255,255,255,0.82)'} />
          </motion.div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 650, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {anyFocusSound ? lofiSnap.stationLabel : 'Ожидание музыки'}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {anyFocusSound
                ? 'Играет фон из вкладки «Контроль»'
                : 'Яндекс Музыка, Spotify или вкладка «Контроль»'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          <button className="glass-btn" style={{ width: 29, height: 29 }} title="Запустить системный плеер" onClick={onPlayPause}>
            <Play size={12.5} fill="currentColor" style={{ marginLeft: 1 }} />
          </button>
          {onOpenControlTab && (
            <button
              className={`glass-btn ${anyFocusSound ? 'active' : ''}`}
              style={{
                padding: '0 10px',
                height: 29,
                fontSize: 10.5,
                fontWeight: 600,
                gap: 4.5,
                background: anyFocusSound ? 'rgba(52, 211, 153, 0.22)' : undefined,
                color: anyFocusSound ? '#6ee7b7' : undefined,
              }}
              onClick={onOpenControlTab}
              title="Открыть вкладку «Контроль» (спокойное радио и звуки природы)"
            >
              <Leaf size={11.5} color={anyFocusSound ? '#6ee7b7' : '#34d399'} />
              Контроль
            </button>
          )}
        </div>
      </div>
    );
  }

  const displayPosSec = scrubSec !== null ? scrubSec : media.positionSec;
  const progressPct =
    media.durationSec > 0 ? Math.min(100, Math.max(0, (displayPosSec / media.durationSec) * 100)) : 0;
  const remainingSec = Math.max(0, media.durationSec - displayPosSec);
  const VolumeIcon = audio.muted || audio.volume === 0 ? VolumeX : audio.volume < 50 ? Volume1 : Volume2;
  const beatScale = media.isPlaying ? 1 + Math.min(0.08, Math.pow(audio.peak * 1.9, 0.75) * 0.08) : 0.94;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
      {/* Artwork + Track Metadata + Live Stereo Waveform */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <motion.div
          animate={{ scale: beatScale }}
          transition={{ type: 'spring', stiffness: 420, damping: 22 }}
          style={{
            width: 50,
            height: 50,
            borderRadius: 13,
            overflow: 'hidden',
            flexShrink: 0,
            willChange: 'transform',
            background: 'rgba(255,255,255,0.08)',
            boxShadow: media.isPlaying
              ? `0 8px ${18 + Math.round(audio.peak * 18)}px -3px rgba(${palette.rgb[0]}, ${palette.rgb[1]}, ${palette.rgb[2]}, ${0.5 + Math.min(0.38, audio.peak * 0.6)})`
              : '0 4px 12px rgba(0,0,0,0.45)',
            border: '0.5px solid rgba(255,255,255,0.24)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {media.artwork && !artErr ? (
            <img
              src={media.artwork}
              alt={media.title}
              onError={() => setArtErr(true)}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            <Disc3 size={22} color={palette.primary} />
          )}
        </motion.div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 1.5 }}>
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 650,
                letterSpacing: '0.03em',
                textTransform: 'uppercase',
                color: palette.secondary,
                background: 'rgba(255,255,255,0.075)',
                padding: '1px 6px',
                borderRadius: 999,
              }}
            >
              {media.app || 'Медиа'}
            </span>
            {lyrics && lyrics.length > 0 && (
              <button
                onClick={onToggleLyrics}
                style={{
                  border: 'none',
                  background: lyricsEnabled ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)',
                  color: lyricsEnabled ? '#fff' : 'var(--text-secondary)',
                  fontSize: 9,
                  fontWeight: 600,
                  padding: '1px 6px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <Quote size={8.5} />
                Текст
              </button>
            )}
            <button
              onClick={() => {
                const label = media.artist ? `${media.artist} — ${media.title}` : media.title;
                onCopyTrack?.(label);
                setCopiedTrack(true);
                window.setTimeout(() => setCopiedTrack(false), 1200);
              }}
              title="Скопировать название трека"
              style={{
                border: 'none',
                background: copiedTrack ? 'rgba(48, 209, 88, 0.2)' : 'rgba(255,255,255,0.075)',
                color: copiedTrack ? 'var(--ios-green)' : 'var(--text-secondary)',
                fontSize: 9,
                fontWeight: 600,
                padding: '1px 6px',
                borderRadius: 999,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2.5,
              }}
            >
              {copiedTrack ? <Check size={8.5} /> : <Copy size={8} />}
              {copiedTrack ? 'Готово' : 'Трек'}
            </button>
          </div>

          <div
            style={{
              fontSize: 13,
              fontWeight: 650,
              color: '#fff',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              letterSpacing: '-0.01em',
            }}
            title={media.title}
          >
            {media.title}
          </div>
          <div
            style={{
              fontSize: 11,
              color: 'var(--text-secondary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={media.artist}
          >
            {media.artist || 'Неизвестный исполнитель'}
          </div>
        </div>

        <div style={{ paddingRight: 2 }}>
          <AudioVisualizer
            isPlaying={media.isPlaying}
            peak={audio.peak}
            leftPeak={audio.leftPeak}
            rightPeak={audio.rightPeak}
            colorPrimary={palette.primary}
            colorSecondary={palette.secondary}
            bars={7}
            height={22}
            barWidth={2.5}
            gap={2}
          />
        </div>
      </div>

      {/* Synced Lyrics Line */}
      <AnimatePresence initial={false}>
        {lyricsEnabled && lyrics && lyrics.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 34, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="lyrics-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              padding: '0 6px',
            }}
          >
            <AnimatePresence mode="popLayout">
              <motion.div
                key={activeLyricIndex}
                initial={{ opacity: 0, y: 7 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -7 }}
                transition={{ duration: 0.2 }}
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                  textShadow: `0 0 14px rgba(${palette.rgb[0]}, ${palette.rgb[1]}, ${palette.rgb[2]}, 0.6)`,
                }}
              >
                {activeLyricIndex >= 0 ? lyrics[activeLyricIndex].text : '♪ ♪ ♪'}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrubber Timeline (click or drag smoothly with throttled IPC) */}
      {media.durationSec > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span className="tabular" style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 26 }}>
            {formatTime(displayPosSec)}
          </span>
          <div
            className="apple-slider-track"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const targetSec = ratio * media.durationSec;
              setScrubSec(targetSec);
              lastSeekSentRef.current = performance.now();
              onSeek(targetSec);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const targetSec = ratio * media.durationSec;
              setScrubSec(targetSec);
              const now = performance.now();
              if (now - lastSeekSentRef.current > 120) {
                lastSeekSentRef.current = now;
                onSeek(targetSec);
              }
            }}
            onPointerUp={(e) => {
              if (scrubSec !== null) {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                onSeek(ratio * media.durationSec);
                setScrubSec(null);
              }
            }}
            onPointerCancel={() => setScrubSec(null)}
          >
            <div
              className="apple-slider-fill"
              style={{
                width: `${progressPct}%`,
                background: `linear-gradient(90deg, ${palette.primary}, #ffffff)`,
                transition: scrubSec !== null ? 'none' : undefined,
              }}
            />
          </div>
          <span className="tabular" style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 30, textAlign: 'right' }}>
            -{formatTime(remainingSec)}
          </span>
        </div>
      )}

      {/* Compact Controls + Drag Volume */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, width: 96 }}>
          <button
            className="glass-btn"
            style={{ width: 24, height: 24, background: 'transparent' }}
            onClick={onToggleMute}
            title={`Громкость: ${audio.muted ? 'Mute' : `${audio.volume}%`}`}
          >
            <VolumeIcon size={13.5} color={audio.muted ? 'var(--ios-red)' : 'rgba(255,255,255,0.78)'} />
          </button>
          <div
            className="apple-slider-track"
            style={{ height: 4.5, flex: 1 }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))) * 100);
              onVolumeChange(pct);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))) * 100);
              onVolumeChange(pct);
            }}
          >
            <div
              className="apple-slider-fill"
              style={{
                width: `${audio.muted ? 0 : audio.volume}%`,
                background: 'rgba(255,255,255,0.85)',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <button className="glass-btn" style={{ width: 29, height: 29 }} onClick={onPrev} title="Предыдущий">
            <SkipBack size={13.5} fill="currentColor" />
          </button>
          <button
            className="glass-btn"
            style={{
              width: 35,
              height: 35,
              background: '#ffffff',
              color: '#050507',
              boxShadow: '0 3px 12px rgba(255,255,255,0.26)',
            }}
            onClick={onPlayPause}
            title={media.isPlaying ? 'Пауза' : 'Воспроизвести'}
          >
            {media.isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" style={{ marginLeft: 1.5 }} />
            )}
          </button>
          <button className="glass-btn" style={{ width: 29, height: 29 }} onClick={onNext} title="Следующий">
            <SkipForward size={13.5} fill="currentColor" />
          </button>
        </div>

        <div style={{ width: 96, display: 'flex', justifyContent: 'flex-end' }}>
          <span className="tabular" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {audio.muted ? 'Mute' : `${audio.volume}%`}
          </span>
        </div>
      </div>
    </div>
  );
};
