/**
 * Publication color palettes, continuous/diverging colormaps, and
 * live Colorblindness & Grayscale simulation helpers (SPEC.md §3.1).
 */

import {
  ColorblindMode,
  ColormapId,
  JOURNAL_PRESETS,
  PALETTES,
  PaletteId,
} from '@shared/types';

export { JOURNAL_PRESETS, PALETTES };

export interface RGB {
  r: number;
  g: number;
  b: number;
}

const COLORMAP_STOPS: Record<ColormapId, RGB[]> = {
  RdYlBu_r: [
    { r: 49, g: 54, b: 149 },
    { r: 69, g: 117, b: 180 },
    { r: 116, g: 173, b: 209 },
    { r: 171, g: 217, b: 233 },
    { r: 224, g: 243, b: 248 },
    { r: 255, g: 255, b: 191 },
    { r: 254, g: 224, b: 144 },
    { r: 253, g: 174, b: 97 },
    { r: 244, g: 109, b: 67 },
    { r: 215, g: 48, b: 39 },
    { r: 165, g: 0, b: 38 },
  ],
  RdBu_r: [
    { r: 5, g: 48, b: 97 },
    { r: 33, g: 102, b: 172 },
    { r: 67, g: 147, b: 195 },
    { r: 146, g: 197, b: 222 },
    { r: 209, g: 229, b: 240 },
    { r: 247, g: 247, b: 247 },
    { r: 253, g: 219, b: 199 },
    { r: 244, g: 165, b: 130 },
    { r: 214, g: 96, b: 77 },
    { r: 178, g: 24, b: 43 },
    { r: 103, g: 0, b: 31 },
  ],
  Viridis: [
    { r: 68, g: 1, b: 84 },
    { r: 72, g: 40, b: 120 },
    { r: 62, g: 73, b: 137 },
    { r: 49, g: 104, b: 142 },
    { r: 38, g: 130, b: 142 },
    { r: 31, g: 158, b: 137 },
    { r: 53, g: 183, b: 121 },
    { r: 110, g: 206, b: 88 },
    { r: 181, g: 222, b: 43 },
    { r: 253, g: 231, b: 37 },
  ],
  Magma: [
    { r: 0, g: 0, b: 4 },
    { r: 28, g: 16, b: 68 },
    { r: 79, g: 18, b: 123 },
    { r: 129, g: 37, b: 129 },
    { r: 181, g: 54, b: 122 },
    { r: 229, g: 80, b: 100 },
    { r: 251, g: 135, b: 97 },
    { r: 254, g: 194, b: 135 },
    { r: 252, g: 253, b: 191 },
  ],
  Plasma: [
    { r: 13, g: 8, b: 135 },
    { r: 75, g: 3, b: 161 },
    { r: 125, g: 3, b: 168 },
    { r: 168, g: 34, b: 150 },
    { r: 203, g: 70, b: 121 },
    { r: 229, g: 107, b: 93 },
    { r: 248, g: 148, b: 65 },
    { r: 253, g: 195, b: 40 },
    { r: 240, g: 249, b: 33 },
  ],
  Cividis: [
    { r: 0, g: 34, b: 78 },
    { r: 18, g: 53, b: 112 },
    { r: 59, g: 73, b: 108 },
    { r: 87, g: 93, b: 109 },
    { r: 112, g: 113, b: 115 },
    { r: 138, g: 135, b: 121 },
    { r: 166, g: 157, b: 117 },
    { r: 196, g: 181, b: 108 },
    { r: 227, g: 206, b: 91 },
    { r: 254, g: 232, b: 56 },
  ],
};

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0.5;
  return Math.max(0, Math.min(1, t));
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number): string =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  const full = clean.slice(0, 6).padEnd(6, '0');
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function sampleColormapRgb(colormap: ColormapId, t: number): RGB {
  const stops = COLORMAP_STOPS[colormap] ?? COLORMAP_STOPS.Viridis;
  const clamped = clamp01(t);
  const scaled = clamped * (stops.length - 1);
  const lo = Math.floor(scaled);
  const hi = Math.min(stops.length - 1, lo + 1);
  const frac = scaled - lo;
  return {
    r: stops[lo].r + (stops[hi].r - stops[lo].r) * frac,
    g: stops[lo].g + (stops[hi].g - stops[lo].g) * frac,
    b: stops[lo].b + (stops[hi].b - stops[lo].b) * frac,
  };
}

export function sampleColormap(colormap: ColormapId, t: number): string {
  return rgbToHex(sampleColormapRgb(colormap, t));
}

export function getColormapGradientStops(colormap: ColormapId, steps = 11): Array<{ offset: string; color: string }> {
  const count = Math.max(2, steps);
  const out: Array<{ offset: string; color: string }> = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    out.push({
      offset: `${Math.round(t * 100)}%`,
      color: sampleColormap(colormap, t),
    });
  }
  return out;
}

export function getCategoricalColor(paletteId: PaletteId, index: number): string {
  const pal = PALETTES[paletteId] ?? PALETTES.npg;
  const arr = pal.categorical;
  return arr[((index % arr.length) + arr.length) % arr.length];
}

/**
 * 4x5 SVG feColorMatrix values for live Colorblindness & Print Grayscale simulation.
 * Uses Viénot-Brettel 1999 sRGB approximations for Deuteranopia / Protanopia
 * and ITU-R BT.709 luminance coefficients for Grayscale.
 */
export const COLORBLIND_MATRIX_VALUES: Record<Exclude<ColorblindMode, 'normal'>, string> = {
  deuteranopia:
    '0.625 0.375 0.000 0 0 ' +
    '0.700 0.300 0.000 0 0 ' +
    '0.000 0.300 0.700 0 0 ' +
    '0.000 0.000 0.000 1 0',
  protanopia:
    '0.567 0.433 0.000 0 0 ' +
    '0.558 0.442 0.000 0 0 ' +
    '0.000 0.242 0.758 0 0 ' +
    '0.000 0.000 0.000 1 0',
  grayscale:
    '0.2126 0.7152 0.0722 0 0 ' +
    '0.2126 0.7152 0.0722 0 0 ' +
    '0.2126 0.7152 0.0722 0 0 ' +
    '0.0000 0.0000 0.0000 1 0',
};

const MATRIX_3X3: Record<Exclude<ColorblindMode, 'normal'>, number[][]> = {
  deuteranopia: [
    [0.625, 0.375, 0.0],
    [0.7, 0.3, 0.0],
    [0.0, 0.3, 0.7],
  ],
  protanopia: [
    [0.567, 0.433, 0.0],
    [0.558, 0.442, 0.0],
    [0.0, 0.242, 0.758],
  ],
  grayscale: [
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722],
  ],
};

export function simulateColorblindRgb(rgb: RGB, mode: ColorblindMode): RGB {
  if (mode === 'normal') return rgb;
  const m = MATRIX_3X3[mode];
  return {
    r: m[0][0] * rgb.r + m[0][1] * rgb.g + m[0][2] * rgb.b,
    g: m[1][0] * rgb.r + m[1][1] * rgb.g + m[1][2] * rgb.b,
    b: m[2][0] * rgb.r + m[2][1] * rgb.g + m[2][2] * rgb.b,
  };
}

export function simulateColorblindHex(hex: string, mode: ColorblindMode): string {
  if (mode === 'normal') return hex;
  return rgbToHex(simulateColorblindRgb(hexToRgb(hex), mode));
}

export function getColorblindFilterId(mode: ColorblindMode, instanceSuffix = 'global'): string | undefined {
  if (mode === 'normal') return undefined;
  return `seqanalyst-cvd-${mode}-${instanceSuffix}`;
}
