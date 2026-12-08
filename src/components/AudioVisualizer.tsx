import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  isPlaying: boolean;
  peak: number;
  leftPeak: number;
  rightPeak: number;
  colorPrimary: string;
  colorSecondary: string;
  bars?: number;
  height?: number;
  barWidth?: number;
  gap?: number;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  isPlaying,
  peak,
  leftPeak,
  rightPeak,
  colorPrimary,
  colorSecondary,
  bars = 6,
  height = 15,
  barWidth = 2.4,
  gap = 1.9,
}) => {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const levelsRef = useRef<number[]>(Array(bars).fill(0.18));
  const phaseRef = useRef(0);
  const propsRef = useRef({ isPlaying, peak, leftPeak, rightPeak, bars });
  propsRef.current = { isPlaying, peak, leftPeak, rightPeak, bars };

  useEffect(() => {
    let rafId = 0;
    let running = false;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const { isPlaying: playing, peak: p, leftPeak: lp, rightPeak: rp, bars: count } = propsRef.current;

      const liveEnergy = Math.max(p, (lp + rp) * 0.55);
      const isActive = playing || liveEnergy > 0.015;
      phaseRef.current += dt * (playing ? 9.5 + liveEnergy * 5.5 : 2.2);
      const ph = phaseRef.current;

      let settled = true;
      for (let i = 0; i < count; i++) {
        const ratio = count > 1 ? i / (count - 1) : 0.5;
        const channelEnergy = lp * (1 - ratio) + rp * ratio;
        let target = 0.16;

        if (isActive) {
          const wave =
            Math.sin(ph + i * 1.25) * 0.28 +
            Math.cos(ph * 1.75 - i * 0.95) * 0.18 +
            0.44;
          const centerBoost = 1 - Math.abs(ratio - 0.5) * 0.36;
          const audioDriven =
            liveEnergy > 0.012
              ? Math.min(1, Math.pow(channelEnergy * 2.75, 0.66))
              : wave * 0.84;
          target = Math.max(0.2, Math.min(1, (audioDriven * 0.74 + wave * 0.36) * centerBoost));
        }

        const current = levelsRef.current[i] ?? 0.18;
        const speed = target > current ? 22 : 10;
        const nextVal = current + (target - current) * Math.min(1, dt * speed);
        levelsRef.current[i] = nextVal;
        if (Math.abs(nextVal - 0.16) > 0.012) settled = false;

        const el = barRefs.current[i];
        if (el) {
          el.style.transform = `scaleY(${nextVal.toFixed(3)})`;
        }
      }

      if (!isActive && settled) {
        running = false;
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    if (!running) {
      running = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(step);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, peak > 0.015, bars]);

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height: `${height}px`,
        gap: `${gap}px`,
      }}
    >
      {Array.from({ length: bars }, (_, idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          style={{
            width: `${barWidth}px`,
            height: `${height}px`,
            borderRadius: '999px',
            transform: `scaleY(${(levelsRef.current[idx] ?? 0.18).toFixed(3)})`,
            transformOrigin: 'center center',
            willChange: 'transform',
            background: `linear-gradient(180deg, ${colorSecondary} 0%, ${colorPrimary} 100%)`,
            boxShadow: isPlaying ? `0 0 7px ${colorPrimary}70` : 'none',
            transition: 'background 0.5s ease',
          }}
        />
      ))}
    </div>
  );
};
