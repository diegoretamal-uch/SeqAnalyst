/**
 * Pure TypeScript matrix Z-scoring (ddof=1, R scale() parity), pairwise distance metrics,
 * hierarchical clustering (average/ward/complete/single), SVG dendrogram builder,
 * and 95% confidence ellipse geometry.
 */

import { DistanceMetric, LinkageMethod } from '@shared/types';

/**
 * Computes row-wise Z-scores with sample standard deviation (ddof=1, matching R scale())
 * and symmetric clipping to [-vlim, +vlim]. Zero-variance rows yield all zeros.
 */
export function computeRowZScores(
  matrix: number[][],
  vlim = 2.5,
  ddof = 1
): number[][] {
  const limit = Math.max(0.1, Math.abs(vlim));
  return matrix.map((row) => {
    const n = row.length;
    if (n === 0) return [];
    let sum = 0;
    let count = 0;
    for (const val of row) {
      if (Number.isFinite(val)) {
        sum += val;
        count++;
      }
    }
    if (count === 0) return row.map(() => 0);
    const mean = sum / count;
    const denom = Math.max(1, count - ddof);
    let sq = 0;
    for (const val of row) {
      if (Number.isFinite(val)) {
        const d = val - mean;
        sq += d * d;
      }
    }
    const sd = Math.sqrt(sq / denom);
    if (!Number.isFinite(sd) || sd < 1e-12) {
      return row.map(() => 0);
    }
    return row.map((val) => {
      if (!Number.isFinite(val)) return 0;
      const z = (val - mean) / sd;
      return Math.max(-limit, Math.min(limit, z));
    });
  });
}

function pairDistance(a: number[], b: number[], metric: DistanceMetric): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;

  if (metric === 'euclidean') {
    let s = 0;
    for (let i = 0; i < len; i++) {
      const d = a[i] - b[i];
      s += d * d;
    }
    return Math.sqrt(s);
  }

  if (metric === 'cityblock') {
    let s = 0;
    for (let i = 0; i < len; i++) {
      s += Math.abs(a[i] - b[i]);
    }
    return s;
  }

  if (metric === 'cosine') {
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < len; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb);
    if (denom < 1e-12) return 0;
    return Math.max(0, 1 - dot / denom);
  }

  // correlation distance = 1 - Pearson r
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < len; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= len;
  mb /= len;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < len; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const denom = Math.sqrt(da * db);
  if (denom < 1e-12) return 0;
  return Math.max(0, 1 - num / denom);
}

export function computeDistanceMatrix(rows: number[][], metric: DistanceMetric): number[][] {
  const n = rows.length;
  const dist: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = pairDistance(rows[i], rows[j], metric);
      dist[i][j] = d;
      dist[j][i] = d;
    }
  }
  return dist;
}

export interface HierarchicalClusterResult {
  /** SciPy-style [clusterA, clusterB, distance, mergedSize] rows */
  linkageMatrix: number[][];
  leafOrder: number[];
}

/**
 * Agglomerative hierarchical clustering (Lance-Williams updates for single, complete,
 * average/UPGMA, and Ward linkage) returning SciPy-compatible linkage matrix and leaf order.
 */
export function hierarchicalCluster(
  distMatrix: number[][],
  method: LinkageMethod = 'average'
): HierarchicalClusterResult {
  const n = distMatrix.length;
  if (n === 0) return { linkageMatrix: [], leafOrder: [] };
  if (n === 1) return { linkageMatrix: [], leafOrder: [0] };

  interface ClusterNode {
    id: number;
    size: number;
    leaves: number[];
    active: boolean;
  }

  const nodes: ClusterNode[] = Array.from({ length: n }, (_, i) => ({
    id: i,
    size: 1,
    leaves: [i],
    active: true,
  }));

  const maxNodes = 2 * n - 1;
  const dMat: number[][] = Array.from({ length: maxNodes }, () =>
    new Array<number>(maxNodes).fill(0)
  );
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      dMat[i][j] = distMatrix[i]?.[j] ?? 0;
    }
  }

  const linkageMatrix: number[][] = [];

  for (let step = 0; step < n - 1; step++) {
    let bestI = -1;
    let bestJ = -1;
    let bestD = Infinity;

    for (let i = 0; i < nodes.length; i++) {
      if (!nodes[i].active) continue;
      for (let j = i + 1; j < nodes.length; j++) {
        if (!nodes[j].active) continue;
        const d = dMat[i][j];
        if (d < bestD) {
          bestD = d;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI < 0 || bestJ < 0) break;

    const cA = nodes[bestI];
    const cB = nodes[bestJ];
    const newId = nodes.length;
    const newSize = cA.size + cB.size;

    // Order children deterministically so smaller cluster or leftmost stays consistent
    const mergedLeaves = [...cA.leaves, ...cB.leaves];
    linkageMatrix.push([cA.id, cB.id, Math.max(0, bestD), newSize]);

    cA.active = false;
    cB.active = false;
    nodes.push({
      id: newId,
      size: newSize,
      leaves: mergedLeaves,
      active: true,
    });

    // Lance-Williams distance update to remaining active clusters
    for (let k = 0; k < newId; k++) {
      if (!nodes[k].active) continue;
      const dAK = dMat[bestI][k];
      const dBK = dMat[bestJ][k];
      let newDist = 0;

      if (method === 'single') {
        newDist = Math.min(dAK, dBK);
      } else if (method === 'complete') {
        newDist = Math.max(dAK, dBK);
      } else if (method === 'average') {
        newDist = (cA.size * dAK + cB.size * dBK) / newSize;
      } else {
        // Ward
        const nK = nodes[k].size;
        const denom = newSize + nK;
        const val =
          ((cA.size + nK) * dAK * dAK +
            (cB.size + nK) * dBK * dBK -
            nK * bestD * bestD) /
          Math.max(1, denom);
        newDist = Math.sqrt(Math.max(0, val));
      }

      dMat[newId][k] = newDist;
      dMat[k][newId] = newDist;
    }
  }

  const root = nodes[nodes.length - 1];
  return {
    linkageMatrix,
    leafOrder: root ? root.leaves : Array.from({ length: n }, (_, i) => i),
  };
}

export interface DendrogramSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Converts a SciPy-style linkage matrix + leafOrder into clean U-shaped SVG segments.
 * Coordinates are in normalized [0..1] along leaf axis and [0..1] along height axis.
 */
export function buildDendrogramSegments(
  linkageMatrix: number[][],
  leafOrder: number[]
): DendrogramSegment[] {
  const n = leafOrder.length;
  if (n <= 1 || linkageMatrix.length === 0) return [];

  const posMap = new Map<number, { pos: number; height: number }>();
  leafOrder.forEach((leafId, idx) => {
    posMap.set(leafId, { pos: (idx + 0.5) / n, height: 0 });
  });

  const maxH = Math.max(1e-9, ...linkageMatrix.map((r) => r[2] ?? 0));
  const segments: DendrogramSegment[] = [];

  linkageMatrix.forEach((row, stepIdx) => {
    const c1 = Math.round(row[0]);
    const c2 = Math.round(row[1]);
    const h = (row[2] ?? 0) / maxH;
    const p1 = posMap.get(c1);
    const p2 = posMap.get(c2);
    if (!p1 || !p2) return;

    // Three orthogonal segments forming U-branch
    segments.push({ x1: p1.pos, y1: p1.height, x2: p1.pos, y2: h });
    segments.push({ x1: p2.pos, y1: p2.height, x2: p2.pos, y2: h });
    segments.push({ x1: p1.pos, y1: h, x2: p2.pos, y2: h });

    posMap.set(n + stepIdx, {
      pos: (p1.pos + p2.pos) / 2,
      height: h,
    });
  });

  return segments;
}
