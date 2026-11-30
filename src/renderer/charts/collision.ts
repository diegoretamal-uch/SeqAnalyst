/**
 * Deterministic label collision-avoidance & repulsion engine (adjustText / ggrepel style)
 * and deterministic quasirandom beeswarm jitter (MIT-licensed original implementation).
 */

export interface LabelInput {
  id: string;
  text: string;
  anchorX: number;
  anchorY: number;
  fontSizePt?: number;
  italic?: boolean;
  priority?: number;
  preferredAngle?: number;
}

export interface LabelBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface LabelBox {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  leaderX: number;
  leaderY: number;
  leaderNeeded: boolean;
  italic: boolean;
  fontSizePt: number;
}

export interface CollisionObstacleCircle {
  x: number;
  y: number;
  r: number;
}

export interface CollisionObstacleRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RepulsionOptions {
  paddingPt?: number;
  pointRadiusPt?: number;
  maxIterations?: number;
  leaderThresholdPt?: number;
  obstacles?: CollisionObstacleCircle[];
  obstacleRects?: CollisionObstacleRect[];
  obstaclePaddingPt?: number;
}

export function estimateTextBox(
  text: string,
  fontSizePt = 6.8,
  italic = false
): { width: number; height: number } {
  const charFactor = italic ? 0.59 : 0.56;
  const width = Math.max(8, text.length * fontSizePt * charFactor + 3.2);
  const height = Math.max(6, fontSizePt * 1.2 + 2.0);
  return { width, height };
}

export function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding = 0.5
): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

function clampBoxToBounds(
  box: { x: number; y: number; width: number; height: number },
  bounds: LabelBounds
): void {
  const maxX = Math.max(bounds.xMin, bounds.xMax - box.width);
  const maxY = Math.max(bounds.yMin, bounds.yMax - box.height);
  box.x = Math.max(bounds.xMin, Math.min(maxX, box.x));
  box.y = Math.max(bounds.yMin, Math.min(maxY, box.y));
}

function closestPointOnBox(
  box: { x: number; y: number; width: number; height: number },
  px: number,
  py: number
): { x: number; y: number } {
  return {
    x: Math.max(box.x, Math.min(box.x + box.width, px)),
    y: Math.max(box.y, Math.min(box.y + box.height, py)),
  };
}

function boxCollidesCircle(
  box: { x: number; y: number; width: number; height: number },
  circle: CollisionObstacleCircle,
  pad = 0.8
): boolean {
  const nearest = closestPointOnBox(box, circle.x, circle.y);
  const dx = nearest.x - circle.x;
  const dy = nearest.y - circle.y;
  const minD = circle.r + pad;
  return dx * dx + dy * dy < minD * minD;
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: { x: number; y: number; width: number; height: number },
  pad = 1.0
): boolean {
  const rxMin = rect.x - pad;
  const rxMax = rect.x + rect.width + pad;
  const ryMin = rect.y - pad;
  const ryMax = rect.y + rect.height + pad;

  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-dx, x1 - rxMin],
    [dx, rxMax - x1],
    [-dy, y1 - ryMin],
    [dy, ryMax - y1],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

/**
 * Resolves overlapping text labels deterministically inside `bounds`,
 * computing non-overlapping coordinates and edge-snapped leader line endpoints.
 * Optionally avoids scatter/curve `obstacles`, `obstacleRects`, and leader lines.
 */
export function resolveLabelCollisions(
  items: LabelInput[],
  bounds: LabelBounds,
  options: RepulsionOptions = {}
): LabelBox[] {
  if (items.length === 0) return [];

  const padding = options.paddingPt ?? 1.2;
  const pointRadius = options.pointRadiusPt ?? 2.2;
  const maxIterations = options.maxIterations ?? 220;
  const leaderThreshold = options.leaderThresholdPt ?? 4.5;
  const obstaclePad = options.obstaclePaddingPt ?? 0.9;
  const rawObstacles = options.obstacles ?? [];
  const obstacleRects = options.obstacleRects ?? [];

  const sorted = [...items].sort((a, b) => {
    const pDiff = (b.priority ?? 0) - (a.priority ?? 0);
    if (Math.abs(pDiff) > 1e-9) return pDiff;
    return a.id.localeCompare(b.id);
  });

  // Pre-filter obstacles to those within plausible reach of any label anchor for speed
  const relevantObstacles =
    rawObstacles.length > 400
      ? rawObstacles.filter((obs) =>
          sorted.some(
            (it) =>
              Math.abs(obs.x - it.anchorX) < 120 && Math.abs(obs.y - it.anchorY) < 120
          )
        )
      : rawObstacles;

  const hasObstacles = relevantObstacles.length > 0 || obstacleRects.length > 0;
  const centerX = (bounds.xMin + bounds.xMax) / 2;
  const centerY = (bounds.yMin + bounds.yMax) / 2;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const boxes = sorted.map((item, idx) => {
    const fontSizePt = item.fontSizePt ?? 6.8;
    const italic = item.italic ?? false;
    const { width, height } = estimateTextBox(item.text, fontSizePt, italic);

    // Deterministic initial offset biased radially away from dense obstacles or plot center
    let baseAngle: number;
    if (item.preferredAngle !== undefined) {
      baseAngle = item.preferredAngle;
    } else {
      let repX = 0;
      let repY = 0;
      if (relevantObstacles.length > 0) {
        for (let k = 0; k < relevantObstacles.length; k++) {
          const obs = relevantObstacles[k];
          const dx = item.anchorX - obs.x;
          const dy = item.anchorY - obs.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1e-4 && dSq < 1100) {
            const inv = 1 / (dSq + 9);
            repX += dx * inv;
            repY += dy * inv;
          }
        }
      }
      if (Math.hypot(repX, repY) > 1e-4) {
        baseAngle = Math.atan2(repY, repX);
      } else {
        const dxCenter = item.anchorX - centerX;
        const dyCenter = item.anchorY - centerY;
        baseAngle =
          Math.hypot(dxCenter, dyCenter) > 1e-3
            ? Math.atan2(dyCenter, dxCenter)
            : idx * goldenAngle;
      }
    }

    const spread = item.preferredAngle !== undefined ? ((idx % 3) - 1) * 0.25 : ((idx % 5) - 2) * 0.22;
    const angle = baseAngle + spread;
    const dist = pointRadius + (hasObstacles ? 6.0 : 4.5) + (idx % 3) * 1.5;

    const box = {
      id: item.id,
      text: item.text,
      x: item.anchorX + Math.cos(angle) * dist - width / 2,
      y: item.anchorY + Math.sin(angle) * dist - height / 2,
      width,
      height,
      anchorX: item.anchorX,
      anchorY: item.anchorY,
      fontSizePt,
      italic,
      preferredAngle: baseAngle,
    };
    clampBoxToBounds(box, bounds);
    return box;
  });

  // Force-directed repulsion + anchor attraction
  for (let iter = 0; iter < maxIterations; iter++) {
    const cooling = 1 - iter / (maxIterations * 1.15);
    let moved = false;

    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      let fx = 0;
      let fy = 0;

      // 1. Box-to-box repulsion
      for (let j = 0; j < boxes.length; j++) {
        if (i === j) continue;
        const b = boxes[j];
        const aCx = a.x + a.width / 2;
        const aCy = a.y + a.height / 2;
        const bCx = b.x + b.width / 2;
        const bCy = b.y + b.height / 2;

        const overlapX = (a.width + b.width) / 2 + padding - Math.abs(aCx - bCx);
        const overlapY = (a.height + b.height) / 2 + padding - Math.abs(aCy - bCy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapX < overlapY * 0.85) {
            const sign = aCx >= bCx ? 1 : -1;
            fx += sign * (overlapX * 0.55 + 0.6);
          } else {
            const sign = aCy >= bCy ? 1 : -1;
            fy += sign * (overlapY * 0.65 + 0.6);
          }
        }
      }

      // 2. Repel from all anchor markers
      for (let j = 0; j < boxes.length; j++) {
        const pt = boxes[j];
        const nearest = closestPointOnBox(a, pt.anchorX, pt.anchorY);
        const dx = nearest.x - pt.anchorX;
        const dy = nearest.y - pt.anchorY;
        const dist = Math.hypot(dx, dy);
        const minClear = pointRadius + 1.4;
        if (dist < minClear) {
          const push = minClear - dist + 0.5;
          const ang = dist > 1e-4 ? Math.atan2(dy, dx) : (i * goldenAngle) % (2 * Math.PI);
          fx += Math.cos(ang) * push * 0.7;
          fy += Math.sin(ang) * push * 0.7;
          moved = true;
        }
      }

      // 2b. Repel from external scatter / curve obstacle circles
      for (let k = 0; k < relevantObstacles.length; k++) {
        const obs = relevantObstacles[k];
        const nearest = closestPointOnBox(a, obs.x, obs.y);
        const dx = nearest.x - obs.x;
        const dy = nearest.y - obs.y;
        const minClear = obs.r + obstaclePad;
        const distSq = dx * dx + dy * dy;
        if (distSq < minClear * minClear) {
          const dist = Math.sqrt(distSq);
          const push = minClear - dist + 0.65;
          const ang = dist > 1e-4 ? Math.atan2(dy, dx) : a.preferredAngle;
          fx += Math.cos(ang) * push * 0.85;
          fy += Math.sin(ang) * push * 0.85;
          moved = true;
        }
      }

      // 2c. Repel from external obstacle rects (e.g., stats box, badges)
      for (let k = 0; k < obstacleRects.length; k++) {
        const r = obstacleRects[k];
        if (boxesOverlap(a, r, obstaclePad)) {
          const aCx = a.x + a.width / 2;
          const aCy = a.y + a.height / 2;
          const rCx = r.x + r.width / 2;
          const rCy = r.y + r.height / 2;
          const ox = (a.width + r.width) / 2 + obstaclePad - Math.abs(aCx - rCx);
          const oy = (a.height + r.height) / 2 + obstaclePad - Math.abs(aCy - rCy);
          if (ox < oy) {
            fx += (aCx >= rCx ? 1 : -1) * (ox * 0.7 + 0.8);
          } else {
            fy += (aCy >= rCy ? 1 : -1) * (oy * 0.7 + 0.8);
          }
          moved = true;
        }
      }

      // 3. Gentle spring attraction toward own anchor (weaker when avoiding obstacles)
      const aCx = a.x + a.width / 2;
      const aCy = a.y + a.height / 2;
      const toAnchorX = a.anchorX - aCx;
      const toAnchorY = a.anchorY - aCy;
      const anchorDist = Math.hypot(toAnchorX, toAnchorY);
      const targetRest = pointRadius + Math.max(a.width, a.height) * 0.35 + 4;
      if (anchorDist > targetRest) {
        const springGain = hasObstacles ? 0.025 : 0.08;
        const maxSpring = hasObstacles ? 0.9 : 2.0;
        fx += (toAnchorX / anchorDist) * Math.min(maxSpring, (anchorDist - targetRest) * springGain);
        fy += (toAnchorY / anchorDist) * Math.min(maxSpring, (anchorDist - targetRest) * springGain);
      }

      a.x += fx * cooling;
      a.y += fy * cooling;
      clampBoxToBounds(a, bounds);
    }

    if (!moved && iter > 20) break;
  }

  // Deterministic greedy spiral fallback pass for any residual overlaps with boxes, obstacles, or leader lines
  const placed: Array<
    (typeof boxes)[number] & { edgeX: number; edgeY: number; hasLeader: boolean }
  > = [];

  const countObstacleHits = (cand: (typeof boxes)[number]): number => {
    let hits = 0;
    for (let k = 0; k < relevantObstacles.length; k++) {
      if (boxCollidesCircle(cand, relevantObstacles[k], obstaclePad * 0.85)) {
        hits++;
      }
    }
    for (let k = 0; k < obstacleRects.length; k++) {
      if (boxesOverlap(cand, obstacleRects[k], obstaclePad * 0.85)) {
        hits += 3;
      }
    }
    return hits;
  };

  const collidesPlacedLeader = (cand: (typeof boxes)[number]): boolean => {
    for (const p of placed) {
      if (!p.hasLeader) continue;
      if (segmentIntersectsRect(p.anchorX, p.anchorY, p.edgeX, p.edgeY, cand, 1.0)) {
        return true;
      }
    }
    return false;
  };

  const collidesAnyAnchor = (cand: (typeof boxes)[number]): boolean => {
    for (let j = 0; j < boxes.length; j++) {
      if (
        boxCollidesCircle(
          cand,
          { x: boxes[j].anchorX, y: boxes[j].anchorY, r: pointRadius },
          0.9
        )
      ) {
        return true;
      }
    }
    return false;
  };

  const countOwnLeaderCrossings = (cand: (typeof boxes)[number]): number => {
    const edge = closestPointOnBox(cand, cand.anchorX, cand.anchorY);
    const dist = Math.hypot(edge.x - cand.anchorX, edge.y - cand.anchorY);
    if (dist < leaderThreshold) return 0;
    // Start at t=0.22 away from own anchor so own point isn't counted
    const sx = cand.anchorX + 0.22 * (edge.x - cand.anchorX);
    const sy = cand.anchorY + 0.22 * (edge.y - cand.anchorY);
    let crossings = 0;
    for (let k = 0; k < relevantObstacles.length; k++) {
      const obs = relevantObstacles[k];
      const minR = obs.r + 0.6;
      if (pointToSegmentDistSq(obs.x, obs.y, sx, sy, edge.x, edge.y) < minR * minR) {
        crossings++;
      }
    }
    for (const p of placed) {
      if (p.id === cand.id) continue;
      if (segmentIntersectsRect(cand.anchorX, cand.anchorY, edge.x, edge.y, p, 0.5)) {
        crossings += 4;
      }
    }
    return crossings;
  };

  for (const box of boxes) {
    const boxOverlap = placed.some((p) => boxesOverlap(box, p, padding * 0.6));
    const obsHits = hasObstacles ? countObstacleHits(box) : 0;
    const leaderOverlap = hasObstacles ? collidesPlacedLeader(box) : false;
    const anchorOverlap = hasObstacles ? collidesAnyAnchor(box) : false;

    if (boxOverlap || obsHits > 0 || leaderOverlap || anchorOverlap) {
      const origX = box.x;
      const origY = box.y;
      let bestTier1: { x: number; y: number; score: number } | null = null;
      let bestTier2: { x: number; y: number; hits: number; dist: number } | null = null;

      const maxRings = hasObstacles ? 30 : 24;
      const numAngles = hasObstacles ? 24 : 16;

      for (let ring = 1; ring <= maxRings; ring++) {
        const radius = ring * 3.5;
        for (let k = 0; k < numAngles; k++) {
          const ang = box.preferredAngle + (k / numAngles) * Math.PI * 2;
          box.x = box.anchorX + Math.cos(ang) * radius - box.width / 2;
          box.y = box.anchorY + Math.sin(ang) * radius - box.height / 2;
          clampBoxToBounds(box, bounds);

          if (placed.some((p) => boxesOverlap(box, p, padding * 0.55))) continue;

          if (!hasObstacles) {
            bestTier1 = { x: box.x, y: box.y, score: radius };
            break;
          }

          const hits = countObstacleHits(box);
          const hitsLeader = collidesPlacedLeader(box);
          const hitsAnchor = collidesAnyAnchor(box);

          if (hits === 0 && !hitsLeader && !hitsAnchor) {
            const leaderCross = countOwnLeaderCrossings(box);
            const score = radius + leaderCross * 6.0;
            if (!bestTier1 || score < bestTier1.score) {
              bestTier1 = { x: box.x, y: box.y, score };
            }
          } else {
            const totalPenalty = hits + (hitsLeader ? 3 : 0) + (hitsAnchor ? 3 : 0);
            if (
              !bestTier2 ||
              totalPenalty < bestTier2.hits ||
              (totalPenalty === bestTier2.hits && radius < bestTier2.dist)
            ) {
              bestTier2 = { x: box.x, y: box.y, hits: totalPenalty, dist: radius };
            }
          }
        }
        // Stop early once we have a clean obstacle-free placement with zero leader crossings
        if (bestTier1 && (!hasObstacles || bestTier1.score <= radius + 0.5)) {
          break;
        }
      }

      if (bestTier1) {
        box.x = bestTier1.x;
        box.y = bestTier1.y;
      } else if (bestTier2) {
        box.x = bestTier2.x;
        box.y = bestTier2.y;
      } else {
        box.x = origX;
        box.y = origY;
        clampBoxToBounds(box, bounds);
      }
    }

    const edge = closestPointOnBox(box, box.anchorX, box.anchorY);
    const dist = Math.hypot(edge.x - box.anchorX, edge.y - box.anchorY);
    placed.push({
      ...box,
      edgeX: edge.x,
      edgeY: edge.y,
      hasLeader: dist >= leaderThreshold,
    });
  }

  return placed.map((b) => ({
    id: b.id,
    text: b.text,
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    anchorX: b.anchorX,
    anchorY: b.anchorY,
    leaderX: b.edgeX,
    leaderY: b.edgeY,
    leaderNeeded: b.hasLeader,
    italic: b.italic,
    fontSizePt: b.fontSizePt,
  }));
}

function vanDerCorput(n: number, base = 2): number {
  let result = 0;
  let f = 1 / base;
  let i = n;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * Deterministic quasirandom beeswarm horizontal offsets (ggbeeswarm concept, original MIT code).
 * Returns X offsets in [-spreadWidth / 2, +spreadWidth / 2] matching input order.
 */
export function computeBeeswarmOffsets(
  values: number[],
  spreadWidth: number,
  pointDiameterPt = 3.2
): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) return [0];

  const finite = values.filter((v) => Number.isFinite(v));
  const mean = finite.reduce((s, v) => s + v, 0) / Math.max(1, finite.length);
  const variance =
    finite.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, finite.length - 1);
  const std = Math.sqrt(Math.max(1e-12, variance));
  const bandwidth = Math.max(1e-6, 1.06 * std * Math.pow(n, -0.2));

  // Gaussian KDE at each sample
  const densities = values.map((v) => {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const u = (v - values[j]) / bandwidth;
      sum += Math.exp(-0.5 * u * u);
    }
    return sum;
  });
  const maxDensity = Math.max(1e-9, ...densities);

  // Sort indices by y value for deterministic alternating placement
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v || a.i - b.i);
  const halfSpread = Math.max(0.5, spreadWidth / 2);
  const offsets = new Array<number>(n).fill(0);

  order.forEach(({ i }, rank) => {
    const densityRatio = densities[i] / maxDensity;
    const seq = vanDerCorput(rank + 1, 2); // in (0, 1)
    const signed = (rank % 2 === 0 ? 1 : -1) * seq;
    const rawOffset = signed * densityRatio * halfSpread;
    offsets[i] = Math.max(-halfSpread, Math.min(halfSpread, rawOffset));
  });

  // Local deterministic separation for tight y clusters
  const yScale = Math.max(1e-9, (Math.max(...finite) - Math.min(...finite)) || 1);
  for (let pass = 0; pass < 4; pass++) {
    for (let aIdx = 0; aIdx < order.length; aIdx++) {
      const i = order[aIdx].i;
      for (let bIdx = aIdx + 1; bIdx < order.length; bIdx++) {
        const j = order[bIdx].i;
        const dyNorm = Math.abs(values[i] - values[j]) / yScale;
        if (dyNorm > 0.06) break;
        const dx = offsets[j] - offsets[i];
        const minGap = pointDiameterPt * 0.85;
        if (Math.abs(dx) < minGap) {
          const sign = dx >= 0 ? 1 : -1;
          const push = (minGap - Math.abs(dx)) * 0.5;
          offsets[i] = Math.max(-halfSpread, Math.min(halfSpread, offsets[i] - sign * push));
          offsets[j] = Math.max(-halfSpread, Math.min(halfSpread, offsets[j] + sign * push));
        }
      }
    }
  }

  return offsets;
}
