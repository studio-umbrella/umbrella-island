export interface AccentPalette {
  primary: string;
  secondary: string;
  rgb: [number, number, number];
}

const DEFAULT_PALETTE: AccentPalette = {
  primary: '#8b5cf6',
  secondary: '#38bdf8',
  rgb: [139, 92, 246],
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  let r: number, g: number, b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export async function extractPaletteFromArtwork(dataUrl: string | null): Promise<AccentPalette> {
  if (!dataUrl) return DEFAULT_PALETTE;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_PALETTE);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let bestScore = -1;
        let bestRgb: [number, number, number] = [139, 92, 246];
        let sumR = 0, sumG = 0, sumB = 0, count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          sumR += r;
          sumG += g;
          sumB += b;
          count++;

          const [, s, l] = rgbToHsl(r, g, b);
          // Favor saturated mid-bright colors like Apple Music
          if (l > 0.16 && l < 0.84) {
            const score = s * 2.2 + (1 - Math.abs(l - 0.52));
            if (score > bestScore) {
              bestScore = score;
              bestRgb = [r, g, b];
            }
          }
        }

        if (bestScore < 0.25 && count > 0) {
          bestRgb = [Math.round(sumR / count), Math.round(sumG / count), Math.round(sumB / count)];
        }

        const [h, s, l] = rgbToHsl(bestRgb[0], bestRgb[1], bestRgb[2]);
        const boostedS = Math.max(0.55, Math.min(0.95, s * 1.25));
        const boostedL = Math.max(0.56, Math.min(0.70, l));
        const [pr, pg, pb] = hslToRgb(h, boostedS, boostedL);
        const [sr, sg, sb] = hslToRgb((h + 0.09) % 1, boostedS * 0.9, Math.min(0.74, boostedL + 0.06));

        resolve({
          primary: `rgb(${pr}, ${pg}, ${pb})`,
          secondary: `rgb(${sr}, ${sg}, ${sb})`,
          rgb: [pr, pg, pb],
        });
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = dataUrl;
  });
}
