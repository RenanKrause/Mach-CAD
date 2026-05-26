import { state } from './cad-setup.js';
import { getShapeSegments, getNearestPointOnSegment, getSegmentIntersection } from './cad-geometry.js';

// Aumenta a área de clique de uma shape para facilitar seleção precisa
export function enablePrecisePicking(shape) {
  if (!shape) return;
  if (shape.hitStrokeWidth) {
    shape.hitStrokeWidth(Math.max(14 / state.scale, (shape.strokeWidth?.() || 1) * 6));
  }
}

export function normalizeAngleDeg(angle) {
  let value = angle % 360;
  if (value < 0) value += 360;
  return value;
}

export function getLineParamOnSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.000001) return 0;
  return ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
}

export function getClosestLineSegmentInfo(points, pos) {
  if (!Array.isArray(points) || points.length < 4 || !pos) return null;

  let best = null;
  let bestDist = Infinity;

  for (let i = 0; i < points.length - 2; i += 2) {
    const a = { x: points[i], y: points[i + 1] };
    const b = { x: points[i + 2], y: points[i + 3] };
    const nearest = getNearestPointOnSegment(pos, a, b);
    const dist = Math.hypot(nearest.x - pos.x, nearest.y - pos.y);
    const tClick = Math.max(0, Math.min(1, getLineParamOnSegment(nearest, a, b)));

    if (dist < bestDist) {
      bestDist = dist;
      best = {
        a,
        b,
        tClick,
        startPointIndex: i,
        segmentIndex: i / 2
      };
    }
  }

  return best;
}

export function getLineCircleIntersections(a, b, cx, cy, radius) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - cx;
  const fy = a.y - cy;
  const A = dx * dx + dy * dy;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const discriminant = B * B - 4 * A * C;
  if (A < 0.0000001 || discriminant < -0.000001) return [];

  const hits = [];
  const epsilon = 0.0001;
  if (Math.abs(discriminant) <= 0.000001) {
    const t = -B / (2 * A);
    if (t >= -epsilon && t <= 1 + epsilon) {
      hits.push({ x: a.x + dx * t, y: a.y + dy * t });
    }
    return hits;
  }

  const sqrtDiscriminant = Math.sqrt(Math.max(0, discriminant));
  const t1 = (-B + sqrtDiscriminant) / (2 * A);
  const t2 = (-B - sqrtDiscriminant) / (2 * A);
  [t1, t2].forEach(t => {
    if (t >= -epsilon && t <= 1 + epsilon) {
      hits.push({ x: a.x + dx * t, y: a.y + dy * t });
    }
  });
  return hits;
}

export function getArcAngles(shape) {
  const start = normalizeAngleDeg(shape.rotation ? shape.rotation() : 0);
  const sweep = Math.max(0.0001, shape.angle ? Math.abs(shape.angle()) : 0);
  const end = normalizeAngleDeg(start + sweep);
  return { start, sweep, end };
}

export function getPointAngleDeg(point, cx, cy) {
  return normalizeAngleDeg(Math.atan2(point.y - cy, point.x - cx) * 180 / Math.PI);
}

export function getCircularSweep(start, end) {
  return normalizeAngleDeg(end - start);
}

export function getCircularDistance(a, b) {
  const delta = Math.abs(normalizeAngleDeg(a - b));
  return Math.min(delta, 360 - delta);
}

export function isAngleBetweenCircular(angle, start, end, tolerance = 0.0005) {
  const sweep = getCircularSweep(start, end);
  const rel = getCircularSweep(start, angle);
  return rel >= -tolerance && rel <= sweep + tolerance;
}

function isAngleOnArcSpan(angle, start, sweep, tolerance = 0.5) {
  const rel = getCircularSweep(start, angle);
  return rel >= -tolerance && rel <= sweep + tolerance;
}

export function isPointOnArcShape(point, arcShape, radialTolerance = 1.2, angleTolerance = 0.8) {
  const cx = arcShape.x();
  const cy = arcShape.y();
  const radius = arcShape.outerRadius ? arcShape.outerRadius() : arcShape.radius();
  if (!Number.isFinite(radius) || radius <= 0.0001) return false;

  const dist = Math.hypot(point.x - cx, point.y - cy);
  if (Math.abs(dist - radius) > radialTolerance) return false;

  const { start, sweep } = getArcAngles(arcShape);
  const angle = getPointAngleDeg(point, cx, cy);
  return isAngleOnArcSpan(angle, start, sweep, angleTolerance);
}

function getLineArcIntersections(a, b, arcShape) {
  const radius = arcShape.outerRadius ? arcShape.outerRadius() : arcShape.radius();
  const cx = arcShape.x();
  const cy = arcShape.y();
  const { start, sweep } = getArcAngles(arcShape);
  return getLineCircleIntersections(a, b, cx, cy, radius).filter(hit => {
    const angle = getPointAngleDeg(hit, cx, cy);
    return isAngleOnArcSpan(angle, start, sweep, 0.8);
  });
}

export function getCircleCircleIntersections(c1x, c1y, r1, c2x, c2y, r2) {
  const dx = c2x - c1x;
  const dy = c2y - c1y;
  const d = Math.hypot(dx, dy);
  const epsilon = 0.0001;
  if (d < epsilon) return [];
  if (d > r1 + r2 + epsilon) return [];
  if (d < Math.abs(r1 - r2) - epsilon) return [];

  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const hSq = r1 * r1 - a * a;
  if (hSq < -epsilon) return [];

  const xm = c1x + (a * dx) / d;
  const ym = c1y + (a * dy) / d;
  if (Math.abs(hSq) <= epsilon) {
    return [{ x: xm, y: ym }];
  }

  const h = Math.sqrt(Math.max(0, hSq));
  const rx = -dy * (h / d);
  const ry = dx * (h / d);
  return [
    { x: xm + rx, y: ym + ry },
    { x: xm - rx, y: ym - ry }
  ];
}

export function getIntersectionsOnSegmentFromShape(a, b, shape) {
  const cls = shape.getClassName();
  if (cls === 'Circle') {
    return getLineCircleIntersections(a, b, shape.x(), shape.y(), shape.radius());
  }
  if (cls === 'Arc') {
    return getLineArcIntersections(a, b, shape);
  }

  const points = [];
  getShapeSegments(shape).forEach(seg => {
    const hit = getSegmentIntersection({ a, b }, seg);
    if (hit) points.push(hit);
  });
  return points;
}

export function getCircleIntersectionsWithShape(cx, cy, radius, shape) {
  const cls = shape.getClassName();
  if (cls === 'Circle') {
    return getCircleCircleIntersections(cx, cy, radius, shape.x(), shape.y(), shape.radius());
  }
  if (cls === 'Arc') {
    const arcRadius = shape.outerRadius ? shape.outerRadius() : shape.radius();
    return getCircleCircleIntersections(cx, cy, radius, shape.x(), shape.y(), arcRadius)
      .filter(point => isPointOnArcShape(point, shape));
  }

  const points = [];
  getShapeSegments(shape).forEach(seg => {
    getLineCircleIntersections(seg.a, seg.b, cx, cy, radius).forEach(point => points.push(point));
  });
  return points;
}
