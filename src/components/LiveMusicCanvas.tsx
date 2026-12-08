import React, { useEffect, useRef } from 'react';

interface LiveMusicCanvasProps {
  variant: 'pill' | 'card';
  isPlaying: boolean;
  peak: number;
  leftPeak: number;
  rightPeak: number;
  rgbPrimary: [number, number, number];
  colorPrimary: string;
  colorSecondary: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  hueShift: number;
}

export const LiveMusicCanvas: React.FC<LiveMusicCanvasProps> = ({
  variant,
  isPlaying,
  peak,
  leftPeak,
  rightPeak,
  rgbPrimary,
  colorPrimary,
  colorSecondary,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wakeCanvasRef = useRef<(() => void) | null>(null);
  const stateRef = useRef({
    isPlaying,
    peak,
    leftPeak,
    rightPeak,
    rgbPrimary,
    colorPrimary,
    colorSecondary,
    variant,
  });
  stateRef.current = {
    isPlaying,
    peak,
    leftPeak,
    rightPeak,
    rgbPrimary,
    colorPrimary,
    colorSecondary,
    variant,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let phase = 0;
    let smoothPeak = 0;
    let smoothL = 0;
    let smoothR = 0;

    const bandCount = variant === 'card' ? 32 : 18;
    const bands = new Float32Array(bandCount);
    const particles: Particle[] = Array.from({ length: variant === 'card' ? 14 : 6 }, () => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.14,
      vy: -0.06 - Math.random() * 0.12,
      r: 1.2 + Math.random() * 2.2,
      alpha: Math.random() * 0.6,
      hueShift: Math.random(),
    }));

    let cachedW = canvas.clientWidth || 200;
    let cachedH = canvas.clientHeight || 33;
    const syncSize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(10, Math.round(cachedW * dpr));
      const h = Math.max(10, Math.round(cachedH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w: cachedW, h: cachedH, dpr };
    };
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        cachedW = rect.width || cachedW;
        cachedH = rect.height || cachedH;
      }
    });
    ro.observe(canvas);

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const {
        isPlaying: playing,
        peak: rawP,
        leftPeak: rawL,
        rightPeak: rawR,
        rgbPrimary: rgb,
        colorPrimary: c1,
        colorSecondary: c2,
        variant: mode,
      } = stateRef.current;

      const { w, h, dpr } = syncSize();
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // Boost audio sensitivity so quiet & loud tracks both pulse richly
      const targetP = playing ? Math.max(0.16, Math.min(1, Math.pow(rawP * 2.4, 0.68))) : 0.04;
      const targetL = playing ? Math.max(0.14, Math.min(1, Math.pow(rawL * 2.4, 0.68))) : 0.04;
      const targetR = playing ? Math.max(0.14, Math.min(1, Math.pow(rawR * 2.4, 0.68))) : 0.04;

      smoothPeak += (targetP - smoothPeak) * Math.min(1, dt * (targetP > smoothPeak ? 20 : 8));
      smoothL += (targetL - smoothL) * Math.min(1, dt * 15);
      smoothR += (targetR - smoothR) * Math.min(1, dt * 15);

      phase += dt * (playing ? 3.8 + smoothPeak * 4.5 : 0.9);

      if (mode === 'pill') {
        // --- COLLAPSED CAPSULE: Flowing Siri-style multi-wave fluid + glowing micro-embers ---
        const midY = h * 0.56;

        // 1. Subtle stereo radial glow at edges driven by L/R peaks
        const gradL = ctx.createRadialGradient(w * 0.16, h * 0.5, 2, w * 0.16, h * 0.5, w * 0.35);
        gradL.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(0.18 + smoothL * 0.32).toFixed(3)})`);
        gradL.addColorStop(1, 'transparent');
        ctx.fillStyle = gradL;
        ctx.fillRect(0, 0, w, h);

        // 2. Three layered liquid glowing Bezier sine ribbons ("нить во всю каплю")
        for (let layer = 0; layer < 3; layer++) {
          const amp = (4.8 + smoothPeak * 7.8) * (1 - layer * 0.24);
          const freq = 0.03 + layer * 0.011;
          const speedMult = 1 + layer * 0.45;
          const alpha = playing
            ? layer === 0
              ? 0.56
              : layer === 1
                ? 0.26
                : 0.14
            : layer === 0
              ? 0.14
              : 0.06;

          ctx.beginPath();
          for (let x = 0; x <= w; x += 2) {
            const normX = x / w;
            // Envelope tapers cleanly only at very pill tips so the ribbon spans the whole capsule
            const env = Math.pow(Math.sin(normX * Math.PI), 0.55);
            const stereoWeight = smoothL * (1 - normX) + smoothR * normX;
            const y =
              midY +
              Math.sin(x * freq + phase * speedMult + layer * 1.4) *
                amp *
                env *
                (0.65 + stereoWeight * 0.55) +
              Math.cos(x * freq * 1.7 - phase * 0.9) * (amp * 0.3) * env;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
          strokeGrad.addColorStop(0, c1);
          strokeGrad.addColorStop(0.5, '#ffffff');
          strokeGrad.addColorStop(1, c2);

          ctx.save();
          if (layer === 0 && playing) {
            ctx.shadowColor = c1;
            ctx.shadowBlur = 7;
          }
          ctx.strokeStyle = strokeGrad;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = layer === 0 ? 1.9 : 1.05;
          ctx.stroke();
          ctx.restore();

          // Soft under-fill glow on primary ribbon
          if (layer === 0 && playing) {
            ctx.lineTo(w, h);
            ctx.lineTo(0, h);
            ctx.closePath();
            const fillGrad = ctx.createLinearGradient(0, midY - amp, 0, h);
            fillGrad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(0.22 + smoothPeak * 0.2).toFixed(3)})`);
            fillGrad.addColorStop(1, 'transparent');
            ctx.globalAlpha = 1;
            ctx.fillStyle = fillGrad;
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      } else {
        // --- EXPANDED CARD: Symmetrical 32-band Mirror Spectrum + Siri Fluid Ribbon + Beat Bokeh ---
        const midY = h * 0.52;

        // 1. Floating beat-reactive bokeh particles
        for (const pt of particles) {
          pt.x += pt.vx * dt * (playing ? 1 + smoothPeak * 2 : 0.25);
          pt.y += pt.vy * dt * (playing ? 1 + smoothPeak * 2.8 : 0.25);
          if (pt.y < -0.1) {
            pt.y = 1.1;
            pt.x = Math.random();
          }
          if (pt.x < -0.05) pt.x = 1.05;
          if (pt.x > 1.05) pt.x = -0.05;

          const px = pt.x * w;
          const py = pt.y * h;
          const pr = pt.r * (0.8 + smoothPeak * 0.85);
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = pt.hueShift > 0.5 ? c1 : c2;
          ctx.globalAlpha = playing ? pt.alpha * (0.35 + smoothPeak * 0.65) : 0.08;
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // 2. Smooth Mirrored 32-Band Audio Spectrum
        const gap = 3;
        const barW = Math.max(2, (w - gap * (bandCount - 1)) / bandCount);
        const barGrad = ctx.createLinearGradient(0, 0, w, 0);
        barGrad.addColorStop(0, c1);
        barGrad.addColorStop(0.5, '#f8fafc');
        barGrad.addColorStop(1, c2);

        for (let i = 0; i < bandCount; i++) {
          const norm = i / (bandCount - 1);
          const centerDist = Math.abs(norm - 0.5) * 2; // 0 at center, 1 at edges
          const stereo = smoothL * (1 - norm) + smoothR * norm;
          const harmonic =
            Math.sin(phase * 1.4 + i * 0.55) * 0.28 +
            Math.cos(phase * 2.3 - i * 0.9) * 0.18 +
            0.54;
          const centerArch = 1 - centerDist * 0.55;
          const target = playing
            ? Math.max(0.08, Math.min(1, (stereo * 0.65 + smoothPeak * 0.25 + harmonic * 0.35) * centerArch))
            : 0.06;

          const prevVal = bands[i];
          bands[i] = prevVal + (target - prevVal) * Math.min(1, dt * (target > prevVal ? 22 : 10));

          const barH = Math.max(3, bands[i] * (h * 0.78));
          const x = i * (barW + gap);
          const y = midY - barH / 2;
          const radius = barW / 2;

          ctx.fillStyle = barGrad;
          ctx.globalAlpha = playing ? 0.32 + bands[i] * 0.62 : 0.16;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, radius);
          ctx.fill();
        }

        // 3. Glowing Center Siri Wave Ribbon on top of bars
        ctx.beginPath();
        for (let x = 0; x <= w; x += 3) {
          const norm = x / w;
          const env = Math.sin(norm * Math.PI);
          const amp = (4 + smoothPeak * 12) * env;
          const y =
            midY +
            Math.sin(x * 0.025 + phase * 1.7) * amp +
            Math.cos(x * 0.048 - phase * 2.1) * (amp * 0.38);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = playing ? 0.52 + smoothPeak * 0.35 : 0.15;
        ctx.lineWidth = 1.6;
        ctx.shadowColor = c1;
        ctx.shadowBlur = playing ? 10 : 0;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }

      ctx.restore();
      if (!playing && smoothPeak <= 0.046) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(draw);
    };

    wakeCanvasRef.current = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      wakeCanvasRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [variant]);

  useEffect(() => {
    if (isPlaying || peak > 0.01) {
      wakeCanvasRef.current?.();
    }
  }, [isPlaying, peak]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        pointerEvents: 'none',
      }}
    />
  );
};
