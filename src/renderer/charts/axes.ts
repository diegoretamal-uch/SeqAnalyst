/**
 * Deterministic axis scales, Wilkinson/Heckbert nice tick generation,
 * scientific p-value formatting, and pathway name line wrapping.
 */

export interface AxisTickResult {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/**
 * Computes nice rounded axis limits and ticks (Heckbert 1990).
 */
export function computeNiceTicks(
  dataMin: number,
  dataMax: number,
  targetTicks = 5,
  includeZero = false
): AxisTickResult {
  let lo = Number.isFinite(dataMin) ? dataMin : 0;
  let hi = Number.isFinite(dataMax) ? dataMax : 1;

  if (includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }

  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }

  if (Math.abs(hi - lo) < 1e-12) {
    const pad = Math.abs(lo) > 1e-6 ? Math.abs(lo) * 0.2 : 1;
    lo -= pad;
    hi += pad;
  }

  const niceNum = (range: number, round: boolean): number => {
    const exponent = Math.floor(Math.log10(range));
    const fraction = range / Math.pow(10, exponent);
    let niceFraction: number;
    if (round) {
      if (fraction < 1.5) niceFraction = 1;
      else if (fraction < 3) niceFraction = 2;
      else if (fraction < 7) niceFraction = 5;
      else niceFraction = 10;
    } else {
      if (fraction <= 1) niceFraction = 1;
      else if (fraction <= 2) niceFraction = 2;
      else if (fraction <= 5) niceFraction = 5;
      else niceFraction = 10;
    }
    return niceFraction * Math.pow(10, exponent);
  };

  const count = Math.max(2, Math.round(targetTicks));
  const range = niceNum(hi - lo, false);
  const step = niceNum(range / (count - 1), true);
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;

  const ticks: number[] = [];
  const eps = step * 1e-6;
  for (let v = niceMin; v <= niceMax + eps; v += step) {
    const rounded = Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(10));
    ticks.push(rounded);
    if (ticks.length > 50) break;
  }

  return {
    min: Number(niceMin.toPrecision(10)),
    max: Number(niceMax.toPrecision(10)),
    step: Number(step.toPrecision(10)),
    ticks,
  };
}

export function linearMap(
  value: number,
  domainMin: number,
  domainMax: number,
  rangeMin: number,
  rangeMax: number
): number {
  const span = domainMax - domainMin;
  if (Math.abs(span) < 1e-12) {
    return (rangeMin + rangeMax) / 2;
  }
  return rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}

export function formatTickValue(v: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  const abs = Math.abs(v);
  if (abs >= 10000 || (abs > 0 && abs < 0.001)) {
    return v.toExponential(1).replace(/e\+?/, 'e');
  }
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toFixed(3)));
}

export function formatPValueScientific(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return 'NA';
  if (p <= 0) return '< 1e-300';
  if (p < 0.001) {
    return p.toExponential(2).replace(/e\+?(-?\d+)/, '×10^$1');
  }
  if (p < 0.01) return p.toFixed(4);
  return p.toFixed(3);
}

export function formatPValueCompact(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return 'NA';
  if (p === 0) return 'p < 1e-300';
  if (p < 0.001) return `p = ${p.toExponential(1)}`;
  return `p = ${p.toFixed(3)}`;
}

/**
 * Safe -log10(padj) transformation handling padj === 0 or NaN without Infinity.
 */
export function safeNegLog10Padj(padj: number, zeroFloor = 1e-300): number {
  if (!Number.isFinite(padj)) return 0;
  const clamped = Math.max(zeroFloor, Math.min(1, padj));
  return -Math.log10(clamped);
}

/**
 * Computes a data-adaptive zero-floor for datasets containing exact padj === 0,
 * placing padj === 0 cleanly one decade below the smallest positive padj.
 */
export function computeSafePadjFloor(padjValues: number[]): number {
  let minPositive = Infinity;
  for (const p of padjValues) {
    if (Number.isFinite(p) && p > 0 && p < minPositive) {
      minPositive = p;
    }
  }
  if (!Number.isFinite(minPositive)) return 1e-10;
  return Math.max(1e-300, minPositive * 0.1);
}

/**
 * Wraps long humanized pathway names cleanly on spaces/hyphens into balanced lines.
 */
export function wrapTextLines(text: string, maxChars = 28, maxLines = 3): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  const consumedWords = lines.join(' ').split(' ').filter(Boolean).length;
  const remaining = words.slice(consumedWords).join(' ');
  if (remaining) {
    if (remaining.length > maxChars + 4 && lines.length >= maxLines - 1) {
      lines.push(`${remaining.slice(0, Math.max(6, maxChars - 1))}…`);
    } else {
      lines.push(remaining);
    }
  } else if (current) {
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}
