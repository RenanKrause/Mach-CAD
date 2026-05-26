// 7. LÃ³gica das Ferramentas
function enablePrecisePicking(shape) {
  if (!shape) return;
  if (shape.hitStrokeWidth) {
    shape.hitStrokeWidth(Math.max(14 / state.scale, (shape.strokeWidth?.() || 1) * 6));
  }
}

function getLineParamOnSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.000001) return 0;
  return ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
}

function getClosestLineSegmentInfo(points, pos) {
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

function getTrimCandidateShapes(targetShape, referenceShapes = null) {
  const references = Array.isArray(referenceShapes) && referenceShapes.length > 0
    ? referenceShapes
    : getCadShapes({ includeLocked: true });
  const unique = [];
  references.forEach(shape => {
    if (!shape || shape === targetShape) return;
    if (!shape.getClassName) return;
    if (typeof shape.getLayer === 'function' && !shape.getLayer()) return;
    if (!unique.includes(shape)) unique.push(shape);
  });
  return unique;
}

function getTrimIntersections(targetShape, segmentInfo, referenceShapes = null) {
  const intersections = [];
  const epsilon = 1e-6; // epsilon mínimo: não filtra interseções válidas próximas dos endpoints

  getTrimCandidateShapes(targetShape, referenceShapes).forEach(shape => {
    getIntersectionsOnSegmentFromShape(segmentInfo.a, segmentInfo.b, shape).forEach(hit => {
      const t = getLineParamOnSegment(hit, segmentInfo.a, segmentInfo.b);
      if (t <= epsilon || t >= 1 - epsilon) return;

      const duplicated = intersections.some(item => Math.hypot(item.point.x - hit.x, item.point.y - hit.y) < 0.001);
      if (duplicated) return;

      intersections.push({ point: hit, t });
    });
  });

  intersections.sort((left, right) => Math.abs(left.t - segmentInfo.tClick) - Math.abs(right.t - segmentInfo.tClick));
  return intersections;
}

function normalizeAngleDeg(angle) {
  let value = angle % 360;
  if (value < 0) value += 360;
  return value;
}

function getLineCircleIntersections(a, b, cx, cy, radius) {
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

function getArcAngles(shape) {
  const start = normalizeAngleDeg(shape.rotation ? shape.rotation() : 0);
  const sweep = Math.max(0.0001, shape.angle ? Math.abs(shape.angle()) : 0);
  const end = normalizeAngleDeg(start + sweep);
  return { start, sweep, end };
}

function getPointAngleDeg(point, cx, cy) {
  return normalizeAngleDeg(Math.atan2(point.y - cy, point.x - cx) * 180 / Math.PI);
}

function isAngleOnArcSpan(angle, start, sweep, tolerance = 0.5) {
  const rel = getCircularSweep(start, angle);
  return rel >= -tolerance && rel <= sweep + tolerance;
}

function isPointOnArcShape(point, arcShape, radialTolerance = 1.2, angleTolerance = 0.8) {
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

function getCircleCircleIntersections(c1x, c1y, r1, c2x, c2y, r2) {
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

function getIntersectionsOnSegmentFromShape(a, b, shape) {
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

function getCircleIntersectionsWithShape(cx, cy, radius, shape) {
  const cls = shape.getClassName();
  if (cls === 'Circle') {
    return getCircleCircleIntersections(cx, cy, radius, shape.x(), shape.y(), shape.radius());
  }
  if (cls === 'Arc') {
    const arcRadius = shape.outerRadius ? shape.outerRadius() : shape.radius();
    return getCircleCircleIntersections(cx, cy, radius, shape.x(), shape.y(), arcRadius).filter(point => isPointOnArcShape(point, shape));
  }

  const points = [];
  getShapeSegments(shape).forEach(seg => {
    getLineCircleIntersections(seg.a, seg.b, cx, cy, radius).forEach(point => points.push(point));
  });
  return points;
}

function getCircularSweep(start, end) {
  return normalizeAngleDeg(end - start);
}

function getCircularDistance(a, b) {
  const delta = Math.abs(normalizeAngleDeg(a - b));
  return Math.min(delta, 360 - delta);
}

function isAngleBetweenCircular(angle, start, end, tolerance = 0.0005) {
  const sweep = getCircularSweep(start, end);
  const rel = getCircularSweep(start, angle);
  return rel >= -tolerance && rel <= sweep + tolerance;
}

function createArcFromCircleTrim(circleShape, startAngle, sweepAngle) {
  const layer = circleShape.getLayer();
  if (!layer) return null;

  const arcShape = new Konva.Arc({
    x: circleShape.x(),
    y: circleShape.y(),
    innerRadius: circleShape.radius(),
    outerRadius: circleShape.radius(),
    angle: sweepAngle,
    rotation: startAngle,
    stroke: circleShape.stroke(),
    strokeWidth: circleShape.strokeWidth(),
    lineCap: 'butt',
    lineJoin: 'round',
    listening: true,
    layerId: circleShape.getAttr('layerId'),
    colorMode: circleShape.getAttr('colorMode') || 'layer'
  });
  if (circleShape.getAttr('manualStroke')) {
    arcShape.setAttr('manualStroke', circleShape.getAttr('manualStroke'));
  }
  arcShape.hasSelection = false;
  arcShape.originalStroke = null;
  arcShape.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
  layer.add(arcShape);

  const layerObj = getLayerForShape(circleShape);
  if (layerObj) applyLayerStyle(arcShape, layerObj);
  enablePrecisePicking(arcShape);
  return arcShape;
}

function trimCircleShapeAtClick(circleShape, clickPos, referenceShapes = null) {
  if (!circleShape || circleShape.getClassName() !== 'Circle' || !clickPos) return false;
  const cx = circleShape.x();
  const cy = circleShape.y();
  const radius = circleShape.radius();
  if (radius <= 0.0001) return false;

  const hits = [];
  const addUniqueHit = (point) => {
    // Deduplicar por ângulo no círculo (0.05°) — evita merge de pontos próximos em casos de linha quase-tangente
    const angle = normalizeAngleDeg(Math.atan2(point.y - cy, point.x - cx) * 180 / Math.PI);
    const exists = hits.some(item => {
      const itemAngle = normalizeAngleDeg(Math.atan2(item.y - cy, item.x - cx) * 180 / Math.PI);
      return getCircularDistance(angle, itemAngle) < 0.05;
    });
    if (!exists) hits.push(point);
  };

  getTrimCandidateShapes(circleShape, referenceShapes).forEach(shape => {
    getCircleIntersectionsWithShape(cx, cy, radius, shape).forEach(addUniqueHit);
  });

  if (hits.length < 2) return false;

  const angles = hits.map(point => ({
    value: normalizeAngleDeg(Math.atan2(point.y - cy, point.x - cx) * 180 / Math.PI),
    point
  })).sort((a, b) => a.value - b.value);

  const clickVectorLength = Math.hypot(clickPos.x - cx, clickPos.y - cy);
  const clickAngle = clickVectorLength < 0.0001
    ? angles[0].value
    : normalizeAngleDeg(Math.atan2(clickPos.y - cy, clickPos.x - cx) * 180 / Math.PI);

  let bestInterval = null;
  for (let index = 0; index < angles.length; index += 1) {
    const start = angles[index].value;
    const end = angles[(index + 1) % angles.length].value;
    const sweep = getCircularSweep(start, end);
    if (sweep <= 0.0005) continue;

    const midpoint = normalizeAngleDeg(start + sweep / 2);
    const score = getCircularDistance(clickAngle, midpoint);
    const containsClick = isAngleBetweenCircular(clickAngle, start, end);

    if (containsClick) {
      if (!bestInterval || !bestInterval.containsClick || score < bestInterval.score) {
        bestInterval = { start, end, score, containsClick: true };
      }
      continue;
    }

    if (!bestInterval) {
      bestInterval = { start, end, score, containsClick: false };
    } else if (!bestInterval.containsClick && score < bestInterval.score) {
      bestInterval = { start, end, score, containsClick: false };
    }
  }

  if (!bestInterval) return false;

  const keepStart = bestInterval.end;
  const keepSweep = normalizeAngleDeg(bestInterval.start - bestInterval.end);
  if (keepSweep <= 0.2 || keepSweep >= 359.8) return false;

  const arcShape = createArcFromCircleTrim(circleShape, keepStart, keepSweep);
  if (!arcShape) return false;

  clearSelection();
  circleShape.destroy();
  return true;
}

function createArcCloneFromSource(sourceArc, startAngle, sweepAngle) {
  const clone = sourceArc.clone({
    rotation: startAngle,
    angle: sweepAngle,
    listening: true
  });
  clone.hasSelection = false;
  clone.originalStroke = null;
  clone.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
  return clone;
}

function trimArcShapeAtClick(arcShape, clickPos, referenceShapes = null) {
  if (!arcShape || arcShape.getClassName() !== 'Arc' || !clickPos) return false;

  const cx = arcShape.x();
  const cy = arcShape.y();
  const radius = arcShape.outerRadius ? arcShape.outerRadius() : arcShape.radius();
  if (!Number.isFinite(radius) || radius <= 0.0001) return false;

  const { start: arcStart, sweep: arcSweep } = getArcAngles(arcShape);
  if (arcSweep <= 0.2) return false;

  const hits = [];
  const addUniqueHit = (point) => {
    if (!isPointOnArcShape(point, arcShape, 1.5, 1.2)) return;
    // Deduplicar por ângulo (0.05°) para não perder interseções próximas em arcos com linha quase-tangente
    const angle = getPointAngleDeg(point, cx, cy);
    const exists = hits.some(item => getCircularDistance(angle, item.angle) < 0.05);
    if (exists) return;
    const t = getCircularSweep(arcStart, angle) / arcSweep;
    if (t <= 0.0001 || t >= 0.9999) return;
    hits.push({ point, angle, t });
  };

  getTrimCandidateShapes(arcShape, referenceShapes).forEach(shape => {
    getCircleIntersectionsWithShape(cx, cy, radius, shape).forEach(addUniqueHit);
  });

  if (hits.length === 0) return false;
  hits.sort((a, b) => a.t - b.t);

  const clickAngle = getPointAngleDeg(clickPos, cx, cy);
  const clickT = getCircularSweep(arcStart, clickAngle) / arcSweep;
  const clampedClickT = Math.max(0, Math.min(1, clickT));

  const before = hits.filter(hit => hit.t < clampedClickT - 0.0001);
  const after = hits.filter(hit => hit.t > clampedClickT + 0.0001);

  const layer = arcShape.getLayer();
  if (!layer) return false;

  if (before.length > 0 && after.length > 0) {
    const left = before[before.length - 1];
    const right = after[0];
    const removeSweep = getCircularSweep(left.angle, right.angle);
    if (removeSweep <= 0.2) return false;

    const firstSweep = getCircularSweep(arcStart, left.angle);
    const secondSweep = getCircularSweep(right.angle, normalizeAngleDeg(arcStart + arcSweep));
    if (firstSweep <= 0.2 || secondSweep <= 0.2) return false;

    arcShape.rotation(arcStart);
    arcShape.angle(firstSweep);

    const secondArc = createArcCloneFromSource(arcShape, right.angle, secondSweep);
    layer.add(secondArc);
    const layerObj = getLayerForShape(arcShape);
    if (layerObj) applyLayerStyle(secondArc, layerObj);
    enablePrecisePicking(arcShape);
    enablePrecisePicking(secondArc);
    return true;
  }

  if (before.length === 0 && after.length > 0) {
    const nextHit = after[0];
    const newStart = nextHit.angle;
    const newSweep = getCircularSweep(newStart, normalizeAngleDeg(arcStart + arcSweep));
    if (newSweep <= 0.2) return false;
    arcShape.rotation(newStart);
    arcShape.angle(newSweep);
    enablePrecisePicking(arcShape);
    return true;
  }

  if (before.length > 0 && after.length === 0) {
    const prevHit = before[before.length - 1];
    const newSweep = getCircularSweep(arcStart, prevHit.angle);
    if (newSweep <= 0.2) return false;
    arcShape.rotation(arcStart);
    arcShape.angle(newSweep);
    enablePrecisePicking(arcShape);
    return true;
  }

  return false;
}

function flatPointsToPointList(points) {
  const result = [];
  for (let i = 0; i < points.length; i += 2) {
    result.push({ x: points[i], y: points[i + 1] });
  }
  return result;
}

function pointListToFlatPoints(points) {
  const flat = [];
  points.forEach(point => {
    flat.push(point.x, point.y);
  });
  return flat;
}

function pointsAreClose(a, b, tolerance = 0.001) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
}

function appendPointIfDifferent(points, point) {
  if (points.length === 0 || !pointsAreClose(points[points.length - 1], point)) {
    points.push({ x: point.x, y: point.y });
  }
}

function flatPointsToUniquePointList(points) {
  const result = [];
  for (let i = 0; i < points.length; i += 2) {
    const point = { x: points[i], y: points[i + 1] };
    if (result.length === 0 || !pointsAreClose(result[result.length - 1], point, 0.01)) {
      result.push(point);
    }
  }
  return result;
}

function reverseFlatPoints(points) {
  const reversed = [];
  for (let i = points.length - 2; i >= 0; i -= 2) {
    reversed.push(points[i], points[i + 1]);
  }
  return reversed;
}

function combineFlatPointChains(firstPoints, secondPoints) {
  const a = [...firstPoints];
  const b = [...secondPoints];
  if (a.length < 4 || b.length < 4) return null;

  const aStart = { x: a[0], y: a[1] };
  const aEnd = { x: a[a.length - 2], y: a[a.length - 1] };
  const bStart = { x: b[0], y: b[1] };
  const bEnd = { x: b[b.length - 2], y: b[b.length - 1] };
  const tolerance = 0.01;

  if (pointsAreClose(aEnd, bStart, tolerance)) return [...a, ...b.slice(2)];
  if (pointsAreClose(aStart, bEnd, tolerance)) return [...b, ...a.slice(2)];
  if (pointsAreClose(aStart, bStart, tolerance)) {
    const ar = reverseFlatPoints(a);
    return [...ar, ...b.slice(2)];
  }
  if (pointsAreClose(aEnd, bEnd, tolerance)) {
    const br = reverseFlatPoints(b);
    return [...a, ...br.slice(2)];
  }
  return null;
}

function normalizeLineClosure(shape) {
  if (!shape || shape.getClassName() !== 'Line') return;
  const points = shape.points ? [...shape.points()] : [];
  if (points.length < 6) {
    if (shape.closed) shape.closed(false);
    return;
  }

  const first = { x: points[0], y: points[1] };
  const last = { x: points[points.length - 2], y: points[points.length - 1] };
  if (!pointsAreClose(first, last, 0.01)) {
    if (shape.closed) shape.closed(false);
    return;
  }

  const simplified = flatPointsToUniquePointList(points);
  if (simplified.length >= 2 && pointsAreClose(simplified[0], simplified[simplified.length - 1], 0.01)) {
    simplified.pop();
  }
  if (simplified.length >= 3) {
    shape.points(pointListToFlatPoints(simplified));
    if (shape.closed) shape.closed(true);
  } else if (shape.closed) {
    shape.closed(false);
  }
}

function buildArcSamplePoints(shape, minSegments = 18) {
  if (!shape) return [];
  const cls = shape.getClassName();
  const cx = shape.x();
  const cy = shape.y();
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return [];

  if (cls === 'Circle') {
    const radius = shape.radius();
    if (!Number.isFinite(radius) || radius <= 0.0001) return [];
    const segments = Math.max(minSegments, 48);
    const points = [];
    for (let i = 0; i < segments; i += 1) {
      const angle = (Math.PI * 2 * i) / segments;
      points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    return points;
  }

  if (cls === 'Arc') {
    const radius = shape.outerRadius ? shape.outerRadius() : shape.radius();
    if (!Number.isFinite(radius) || radius <= 0.0001) return [];
    const startDeg = ((shape.rotation ? shape.rotation() : 0) % 360 + 360) % 360;
    const sweepDeg = Math.max(0.01, Math.abs(shape.angle ? shape.angle() : 0));
    const segments = Math.max(minSegments, Math.ceil(sweepDeg / 10));
    const points = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const angle = (startDeg + sweepDeg * t) * Math.PI / 180;
      points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    return points;
  }

  return [];
}

function convertShapeToJoinableLine(shape) {
  if (!shape) return null;
  if (shape.getClassName() === 'Line') return shape;
  if (shape.getClassName() !== 'Arc' && shape.getClassName() !== 'Circle') return null;

  const sampled = buildArcSamplePoints(shape);
  if (sampled.length < 2) return null;
  const sampledFlat = pointListToFlatPoints(sampled);
  const sourceLayer = shape.getLayer();
  if (!sourceLayer) return null;

  const line = new Konva.Line({
    points: sampledFlat,
    stroke: shape.stroke ? shape.stroke() : getActiveLayerColor(),
    strokeWidth: shape.strokeWidth ? shape.strokeWidth() : 2,
    lineCap: 'butt',
    lineJoin: 'round',
    tension: 0,
    layerId: shape.getAttr('layerId'),
    colorMode: shape.getAttr('colorMode') || 'layer',
    listening: true,
    closed: shape.getClassName() === 'Circle'
  });
  if (shape.getAttr('manualStroke')) {
    line.setAttr('manualStroke', shape.getAttr('manualStroke'));
  }
  line.hasSelection = false;
  line.originalStroke = null;
  line.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
  sourceLayer.add(line);

  const layerObj = getLayerForShape(shape);
  if (layerObj) applyLayerStyle(line, layerObj);
  enablePrecisePicking(line);
  shape.destroy();
  return line;
}

function convertRectToTrimLine(shape) {
  if (!shape || shape.getClassName() !== 'Rect') return null;
  const sourceLayer = shape.getLayer();
  if (!sourceLayer) return null;

  const x1 = shape.x();
  const y1 = shape.y();
  const x2 = x1 + shape.width();
  const y2 = y1 + shape.height();
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;

  const line = new Konva.Line({
    points: [x1, y1, x2, y1, x2, y2, x1, y2, x1, y1],
    stroke: shape.stroke ? shape.stroke() : getActiveLayerColor(),
    strokeWidth: shape.strokeWidth ? shape.strokeWidth() : (state.defaultStrokeWidth || 1.2),
    lineCap: 'butt',
    lineJoin: 'round',
    tension: 0,
    layerId: shape.getAttr('layerId'),
    colorMode: shape.getAttr('colorMode') || 'layer',
    listening: true,
    closed: false
  });
  if (shape.getAttr('manualStroke')) {
    line.setAttr('manualStroke', shape.getAttr('manualStroke'));
  }
  line.hasSelection = false;
  line.originalStroke = null;
  line.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
  sourceLayer.add(line);

  const layerObj = getLayerForShape(shape);
  if (layerObj) applyLayerStyle(line, layerObj);
  enablePrecisePicking(line);
  shape.destroy();
  return line;
}

function tryJoinSelectedShapes() {
  const selected = (state.selectedShapes || []).filter(shape =>
    shape && ['Line', 'Arc', 'Circle'].includes(shape.getClassName())
  );
  if (selected.length < 2) return false;

  const joinables = selected.map(shape => convertShapeToJoinableLine(shape)).filter(Boolean);
  if (joinables.length < 2) return false;

  const baseShape = joinables[0];
  let mergedPoints = [...(baseShape.points ? baseShape.points() : [])];
  const used = new Set([0]);
  let progressed = true;

  while (progressed) {
    progressed = false;
    for (let i = 1; i < joinables.length; i += 1) {
      if (used.has(i)) continue;
      const candidate = joinables[i];
      const candidatePoints = candidate.points ? candidate.points() : [];
      const combined = combineFlatPointChains(mergedPoints, candidatePoints);
      if (!combined) continue;
      mergedPoints = combined;
      used.add(i);
      progressed = true;
    }
  }

  if (used.size < 2) return false;

  baseShape.points(mergedPoints);
  normalizeLineClosure(baseShape);

  joinables.forEach((shape, index) => {
    if (index === 0) return;
    if (used.has(index)) shape.destroy();
  });

  const targetLayer = baseShape.getLayer();
  if (targetLayer) targetLayer.batchDraw();
  clearSelection();
  selectShape(baseShape);
  updateLayersUI();
  updatePropertiesPanel();
  updateGrips();
  commitHistory();
  if (typeof pushCommandLog === 'function') {
    const closed = !!(baseShape.closed && baseShape.closed());
    pushCommandLog(`UNIR aplicado (${used.size} objetos${closed ? ', fechado' : ''})`);
  }
  return true;
}

function getPolylineTrimIntersections(targetShape, points, referenceShapes = null) {
  const intersections = [];
  const epsilon = 0.0001;
  const vertices = flatPointsToPointList(points);
  if (vertices.length < 2) return intersections;

  const targetSegments = [];
  for (let i = 0; i < vertices.length - 1; i += 1) {
    targetSegments.push({ a: vertices[i], b: vertices[i + 1], segmentIndex: i });
  }

  getTrimCandidateShapes(targetShape, referenceShapes).forEach(shape => {
    targetSegments.forEach(target => {
      getIntersectionsOnSegmentFromShape(target.a, target.b, shape).forEach(hit => {
        const t = getLineParamOnSegment(hit, target.a, target.b);
        if (t <= epsilon || t >= 1 - epsilon) return;

        const s = target.segmentIndex + t;
        const duplicated = intersections.some(item => Math.abs(item.s - s) < 0.0005 || Math.hypot(item.point.x - hit.x, item.point.y - hit.y) < 0.001);
        if (duplicated) return;

        intersections.push({
          point: hit,
          t,
          s,
          segmentIndex: target.segmentIndex
        });
      });
    });
  });

  intersections.sort((a, b) => a.s - b.s);
  return intersections;
}

function buildSplitPolylinePoints(vertices, beforeHit, afterHit) {
  const epsilon = 0.0001;
  const left = vertices.slice(0, beforeHit.segmentIndex + 1).map(point => ({ x: point.x, y: point.y }));
  const right = [];

  if (beforeHit.t > epsilon) {
    appendPointIfDifferent(left, beforeHit.point);
  } else {
    appendPointIfDifferent(left, vertices[beforeHit.segmentIndex]);
  }

  if (afterHit.t < 1 - epsilon) {
    appendPointIfDifferent(right, afterHit.point);
  } else {
    appendPointIfDifferent(right, vertices[afterHit.segmentIndex + 1]);
  }

  for (let i = afterHit.segmentIndex + 1; i < vertices.length; i += 1) {
    appendPointIfDifferent(right, vertices[i]);
  }

  return { left, right };
}

function applySplitPolylineShapes(shape, left, right) {
  if (left.length < 2 || right.length < 2) return false;

  const leftFlat = pointListToFlatPoints(left);
  const rightFlat = pointListToFlatPoints(right);
  if (leftFlat.length < 4 || rightFlat.length < 4) return false;

  shape.points(leftFlat);

  const rightShape = shape.clone({
    points: rightFlat,
    listening: true
  });
  rightShape.hasSelection = false;
  rightShape.originalStroke = null;
  rightShape.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);

  const layer = shape.getLayer();
  if (!layer) return false;
  layer.add(rightShape);

  const layerObj = getLayerForShape(shape);
  if (layerObj) applyLayerStyle(rightShape, layerObj);
  enablePrecisePicking(shape);
  enablePrecisePicking(rightShape);
  return true;
}

function trimPolylineWithSplit(shape, points, segmentInfo, intersections, referenceShapes = null) {
  const vertices = flatPointsToPointList(points);
  const localBeforeHits = intersections.filter(hit => hit.t < segmentInfo.tClick).sort((a, b) => b.t - a.t);
  const localAfterHits = intersections.filter(hit => hit.t > segmentInfo.tClick).sort((a, b) => a.t - b.t);

  if (localBeforeHits.length > 0 && localAfterHits.length > 0) {
    const localBefore = {
      ...localBeforeHits[0],
      segmentIndex: segmentInfo.segmentIndex,
      s: segmentInfo.segmentIndex + localBeforeHits[0].t
    };
    const localAfter = {
      ...localAfterHits[0],
      segmentIndex: segmentInfo.segmentIndex,
      s: segmentInfo.segmentIndex + localAfterHits[0].t
    };

    if (localAfter.s - localBefore.s > 0.0002) {
      const localSplit = buildSplitPolylinePoints(vertices, localBefore, localAfter);
      if (applySplitPolylineShapes(shape, localSplit.left, localSplit.right)) return true;
    }
  }

  const clickS = segmentInfo.segmentIndex + segmentInfo.tClick;
  const globalIntersections = getPolylineTrimIntersections(shape, points, referenceShapes);
  const beforeHits = globalIntersections.filter(hit => hit.s < clickS - 0.0001).sort((a, b) => b.s - a.s);
  const afterHits = globalIntersections.filter(hit => hit.s > clickS + 0.0001).sort((a, b) => a.s - b.s);
  if (beforeHits.length === 0 || afterHits.length === 0) return false;

  const beforeHit = beforeHits[0];
  const afterHit = afterHits[0];
  if (afterHit.s - beforeHit.s < 0.0002) return false;

  const split = buildSplitPolylinePoints(vertices, beforeHit, afterHit);
  return applySplitPolylineShapes(shape, split.left, split.right);
}

function trimLineShapeAtClick(shape, clickPos, referenceShapes = null) {
  if (!shape || shape.getClassName() !== 'Line' || !clickPos) return false;

  const points = [...shape.points()];
  const segmentInfo = getClosestLineSegmentInfo(points, clickPos);
  if (!segmentInfo) return false;
  const segmentCount = points.length / 2 - 1;
  const intersections = getTrimIntersections(shape, segmentInfo, referenceShapes);

  // Linha simples: comportamento AutoCAD — divide se o clique fica entre dois cortes,
  // ou encurta se o clique está além de apenas um corte.
  if (segmentCount === 1) {
    if (intersections.length === 0) return false;

    const clickT = segmentInfo.tClick;
    const before = intersections.filter(hit => hit.t < clickT - 1e-6).sort((a, b) => b.t - a.t);
    const after  = intersections.filter(hit => hit.t > clickT + 1e-6).sort((a, b) => a.t - b.t);

    if (before.length > 0 && after.length > 0) {
      // Clique entre dois cortes: remove o trecho do meio e gera dois segmentos
      const leftHit  = before[0];
      const rightHit = after[0];

      const leftPts  = [points[0], points[1], leftHit.point.x,  leftHit.point.y];
      const rightPts = [rightHit.point.x, rightHit.point.y, points[2], points[3]];

      if (Math.hypot(leftPts[2]  - leftPts[0],  leftPts[3]  - leftPts[1])  < 0.001) return false;
      if (Math.hypot(rightPts[2] - rightPts[0], rightPts[3] - rightPts[1]) < 0.001) return false;

      shape.points(leftPts);

      const layer = shape.getLayer();
      if (!layer) return false;

      const rightShape = shape.clone({ points: rightPts, listening: true });
      rightShape.hasSelection = false;
      rightShape.originalStroke = null;
      rightShape.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
      layer.add(rightShape);

      const layerObj = getLayerForShape(shape);
      if (layerObj) applyLayerStyle(rightShape, layerObj);
      enablePrecisePicking(shape);
      enablePrecisePicking(rightShape);
      return true;
    }

    // Clique além de apenas um corte: encurta para esse corte
    const hit = before.length > 0 ? before[0] : after[0];
    const trimStart = clickT <= hit.t;
    if (trimStart) {
      points[0] = hit.point.x;
      points[1] = hit.point.y;
    } else {
      points[2] = hit.point.x;
      points[3] = hit.point.y;
    }

    if (Math.hypot(points[2] - points[0], points[3] - points[1]) < 0.001) return false;
    shape.points(points);
    return true;
  }

  if (trimPolylineWithSplit(shape, points, segmentInfo, intersections, referenceShapes)) {
    return true;
  }

  if (intersections.length === 0) return false;

  const nearestHit = intersections[0];
  const trimStartSide = segmentInfo.tClick <= nearestHit.t;
  const startIdx = segmentInfo.startPointIndex;
  const endIdx = startIdx + 2;

  // Polilinha aberta: aparar apenas nas pontas para manter topologia consistente.
  if (trimStartSide && startIdx === 0) {
    points[0] = nearestHit.point.x;
    points[1] = nearestHit.point.y;
    shape.points(points);
    return true;
  }

  if (!trimStartSide && endIdx === points.length - 2) {
    points[endIdx] = nearestHit.point.x;
    points[endIdx + 1] = nearestHit.point.y;
    shape.points(points);
    return true;
  }

  return false;
}

function parseDistanceValue(rawValue) {
  if (rawValue === null || rawValue === undefined) return null;
  const parsed = parseFloat(String(rawValue).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseRectangleDimensions(rawValue) {
  if (rawValue === null || rawValue === undefined) return null;
  const text = String(rawValue).trim();
  if (!text) return null;

  const parsePositive = value => {
    const parsed = parseFloat(value.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };

  const separatorMatch = text.match(/^([+-]?\d+(?:[.,]\d+)?)\s*[xX;]\s*([+-]?\d+(?:[.,]\d+)?)$/);
  if (separatorMatch) {
    const width = parsePositive(separatorMatch[1]);
    const height = parsePositive(separatorMatch[2]);
    if (width && height) return { width, height };
    return null;
  }

  const spaced = text.split(/\s+/).filter(Boolean);
  if (spaced.length === 2) {
    const width = parsePositive(spaced[0]);
    const height = parsePositive(spaced[1]);
    if (width && height) return { width, height };
  }

  const singleMatch = text.match(/^[+-]?\d+(?:[.,]\d+)?$/);
  if (singleMatch) {
    const single = parsePositive(singleMatch[0]);
    if (single) return { width: single, height: single };
  }

  return null;
}

function askOffsetDistance(force = false) {
  if (!force && Number.isFinite(state.offsetDistance) && state.offsetDistance > 0) return;
  showEditModal('AFASTAR - DISTANCIA', `
    <div class="edit-modal-row">
      <label>Distancia (mm)</label>
      <input type="number" id="offset-distance" value="${(state.offsetDistance || 10).toFixed(2)}" min="0.01" step="0.01">
    </div>
  `, () => {
    const input = document.getElementById('offset-distance');
    const distance = parseDistanceValue(input ? input.value : null);
    if (!distance) {
      if (typeof pushCommandLog === 'function') pushCommandLog('AFASTAR distancia invalida');
      askOffsetDistance(true);
      return;
    }
    state.offsetDistance = distance;
    if (typeof pushCommandLog === 'function') pushCommandLog(`AFASTAR distancia ${distance.toFixed(2)} mm`);
  });
}

function openDynamicInput() {
  dynamicInputContainer.classList.remove('hidden');
  dynamicInputContainer.style.left = (lastPointerPos.x + 15) + 'px';
  dynamicInputContainer.style.top = (lastPointerPos.y + 15) + 'px';

  if (state.tool === 'rect' && state.drawing) {
    dynamicInput.placeholder = 'L';
    dynamicInput2.classList.remove('hidden');
    dynamicInput2.placeholder = 'A';
    if (!dynamicInput.value) dynamicInput.value = '';
    if (!dynamicInput2.value) dynamicInput2.value = '';
  } else {
    dynamicInput.placeholder = '0.00';
    dynamicInput2.classList.add('hidden');
    dynamicInput2.value = '';
  }
}

function closeDynamicInput() {
  dynamicInputContainer.classList.add('hidden');
  dynamicInput.value = '';
  dynamicInput2.value = '';
  dynamicInput2.classList.add('hidden');
  dynamicInput.blur();
  dynamicInput2.blur();
}

function commitDynamicInputValue() {
  if (state.tool === 'rect' && state.drawing && state.tempShape) {
    const rawPos = getRelativePointerPosition();
    const textRect = dynamicInput2.classList.contains('hidden')
      ? dynamicInput.value
      : `${dynamicInput.value}x${dynamicInput2.value}`;
    const rectSize = parseRectangleDimensions(textRect);
    if (!rectSize) {
      if (typeof pushCommandLog === 'function') pushCommandLog('RETANGULO formato invalido. Use 100x50');
      dynamicInput.focus();
      dynamicInput.select();
      return false;
    }
    const pointer = rawPos || { x: state.startPoint.x + rectSize.width, y: state.startPoint.y + rectSize.height };
    const signX = (pointer.x - state.startPoint.x) >= 0 ? 1 : -1;
    const signY = (pointer.y - state.startPoint.y) >= 0 ? 1 : -1;
    const endPos = {
      x: state.startPoint.x + rectSize.width * signX,
      y: state.startPoint.y + rectSize.height * signY
    };
    handleToolClick(endPos);
    if (typeof pushCommandLog === 'function') pushCommandLog(`RETANGULO ${rectSize.width.toFixed(2)} x ${rectSize.height.toFixed(2)} mm`);
    return true;
  }

  const valStr = dynamicInput.value.replace(',', '.');
  const val = parseFloat(valStr);
  if (isNaN(val)) return true;

  if (state.tool === 'offset') {
    state.offsetDistance = val;
    if (typeof pushCommandLog === 'function') pushCommandLog(`AFASTAR distancia ${val.toFixed(2)} mm`);
    return true;
  }

  if (!(state.drawing && state.tempShape)) return true;
  const rawPos = getRelativePointerPosition();
  let endPos;

  if (state.tool === 'line') {
    const p = applyOrtho(state.startPoint, rawPos);
    const angle = Math.atan2(p.y - state.startPoint.y, p.x - state.startPoint.x);
    endPos = {
      x: state.startPoint.x + Math.cos(angle) * val,
      y: state.startPoint.y + Math.sin(angle) * val
    };
    handleToolClick(endPos);
  } else if (state.tool === 'circle') {
    endPos = {
      x: state.startPoint.x + val,
      y: state.startPoint.y
    };
    handleToolClick(endPos);
  }
  return true;
}

function buildOffsetLinePoints(shape, clickPos, distance) {
  if (!shape || shape.getClassName() !== 'Line') return null;
  const pts = shape.points();
  if (!Array.isArray(pts) || pts.length !== 4) return null;

  const a = { x: pts[0], y: pts[1] };
  const b = { x: pts[2], y: pts[3] };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.000001) return null;

  const nx = -dy / length;
  const ny = dx / length;
  const near = getNearestPointOnSegment(clickPos, a, b);
  const side = ((clickPos.x - near.x) * nx + (clickPos.y - near.y) * ny) >= 0 ? 1 : -1;
  const offsetX = nx * distance * side;
  const offsetY = ny * distance * side;

  return [
    a.x + offsetX, a.y + offsetY,
    b.x + offsetX, b.y + offsetY
  ];
}

function getOffsetTargetShape(targetShape, clickPos) {
  if (targetShape && targetShape.getClassName() === 'Line' && isShapeLayerEditable(targetShape)) return targetShape;
  const nearbyShape = findClosestSelectableShape(clickPos, 20);
  if (nearbyShape && nearbyShape.getClassName() === 'Line') return nearbyShape;
  return null;
}

function applyOffsetFromClick(clickPos, targetShape) {
  const distance = parseDistanceValue(state.offsetDistance);
  if (!distance) {
    askOffsetDistance(true);
    return false;
  }

  const source = getOffsetTargetShape(targetShape, clickPos);
  if (!source) return false;

  const offsetPoints = buildOffsetLinePoints(source, clickPos, distance);
  if (!offsetPoints) {
    if (typeof pushCommandLog === 'function') pushCommandLog('AFASTAR so suporta linha simples');
    return false;
  }

  const layerObj = getLayerForShape(source);
  if (!layerObj || !isLayerEditable(layerObj)) return false;

  const clone = source.clone({
    points: offsetPoints,
    listening: true
  });
  clone.hasSelection = false;
  clone.originalStroke = null;
  clone.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);

  layerObj.konvaLayer.add(clone);
  applyLayerStyle(clone, layerObj);
  enablePrecisePicking(clone);

  layerObj.konvaLayer.batchDraw();
  updateLayersUI();
  updatePropertiesPanel();
  commitHistory();
  if (typeof pushCommandLog === 'function') pushCommandLog(`AFASTAR aplicado ${distance.toFixed(2)} mm`);
  return true;
}

function handleToolClick(pos, targetShape) {
  const activeLayerObj = getActiveLayerObj();
  if (!isLayerEditable(activeLayerObj)) {
    toolStatus.textContent = 'BLOQ';
    return;
  }
  const layer = getActiveLayer();
  if (!layer) return;

  const color = getActiveLayerColor();
  const drawStrokeWidth = state.defaultStrokeWidth || 1.2;

  if (state.tool === 'line') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: color,
        strokeWidth: drawStrokeWidth,
        lineCap: 'butt',
        lineJoin: 'round',
        layerId: activeLayerObj.id,
        colorMode: 'layer',
        listening: false
      });
      layer.add(state.tempShape);
    } else {
      // Finalizar linha
      let endPos = applyOrtho(state.startPoint, pos);
      const finishedLine = state.tempShape;
      finishedLine.points([state.startPoint.x, state.startPoint.y, endPos.x, endPos.y]);
      finishedLine.listening(true);
      enablePrecisePicking(finishedLine);
      state.tempShape = null;
      commitHistory();
      // Iniciar próxima linha conectada
      state.startPoint = endPos;
      state.tempShape = new Konva.Line({
        points: [endPos.x, endPos.y, endPos.x, endPos.y],
        stroke: color,
        strokeWidth: drawStrokeWidth,
        lineCap: 'butt',
        lineJoin: 'round',
        layerId: activeLayerObj.id,
        colorMode: 'layer',
        listening: false
      });
      layer.add(state.tempShape);
    }
  } 
  
  else if (state.tool === 'rect') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Rect({
        x: pos.x, y: pos.y,
        width: 0, height: 0,
        stroke: color, strokeWidth: drawStrokeWidth,
        layerId: activeLayerObj.id,
        colorMode: 'layer',
        listening: false
      });
      layer.add(state.tempShape);
    } else {
      state.tempShape.width(pos.x - state.startPoint.x);
      state.tempShape.height(pos.y - state.startPoint.y);
      state.drawing = false;
      const finishedRect = state.tempShape;
      finishedRect.listening(true);
      enablePrecisePicking(finishedRect);
      state.tempShape = null;
      commitHistory();
    }
  }

  else if (state.tool === 'circle') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Circle({
        x: pos.x, y: pos.y, radius: 0,
        stroke: color, strokeWidth: drawStrokeWidth,
        layerId: activeLayerObj.id,
        colorMode: 'layer',
        listening: false
      });
      layer.add(state.tempShape);
    } else {
      let radius = Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y);
      state.tempShape.radius(radius);
      state.drawing = false;
      const finishedCircle = state.tempShape;
      finishedCircle.listening(true);
      enablePrecisePicking(finishedCircle);
      state.tempShape = null;
      commitHistory();
    }
  }

  else if (state.tool === 'polyline' || state.tool === 'spline') {
    const isTensioned = state.tool === 'spline';
    if (!state.drawing) {
      // Primeiro clique: iniciar
      state.drawing = true;
      state.points = [pos.x, pos.y];
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: color,
        strokeWidth: drawStrokeWidth,
        lineCap: 'butt',
        lineJoin: 'round',
        tension: isTensioned ? 0.5 : 0,
        layerId: activeLayerObj.id,
        colorMode: 'layer',
        listening: false
      });
      layer.add(state.tempShape);
    } else {
      // Cliques seguintes: adicionar vÃ©rtice
      state.points.push(pos.x, pos.y);
      // Atualizar a shape principal com todos os pontos + cursor
      state.tempShape.points([...state.points, pos.x, pos.y]);
    }
  }

  else if (state.tool === 'arc') {
    // Arco simplificado: 1Âº clique (Centro), 2Âº clique (Raio/Start), 3Âº clique (End Angle)
    if (state.clickCount === 0) {
      state.drawing = true;
      state.startPoint = pos;
      state.clickCount = 1;
      
      // Linha guia pro raio
      state.tempLine = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#888', strokeWidth: 1 / state.scale, dash: [5,5], listening: false
      });
      layer.add(state.tempLine);
    } 
    else if (state.clickCount === 1) {
      state.clickCount = 2;
      const dx = pos.x - state.startPoint.x;
      const dy = pos.y - state.startPoint.y;
      state.radius = Math.hypot(dx, dy);
      state.startAngle = Math.atan2(dy, dx) * 180 / Math.PI;

      state.tempShape = new Konva.Arc({
        x: state.startPoint.x, y: state.startPoint.y,
        innerRadius: state.radius, outerRadius: state.radius,
        angle: 0, rotation: state.startAngle,
        stroke: color, strokeWidth: drawStrokeWidth,
        lineCap: 'butt',
        layerId: activeLayerObj.id,
        colorMode: 'layer'
      });
      layer.add(state.tempShape);
    }
    else if (state.clickCount === 2) {
      state.drawing = false;
      state.clickCount = 0;
      state.tempShape = null;
      if(state.tempLine) { state.tempLine.destroy(); state.tempLine = null; }
      commitHistory();
    }
  }

  else if (state.tool === 'measure_dist') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4,4], listening: false
      });
      layer.add(state.tempShape);
      measureTooltip.classList.remove('hidden');
    } else {
      state.drawing = false;
      state.tempShape.destroy();
      state.tempShape = null;
      measureTooltip.classList.add('hidden');
    }
  }

  else if (state.tool === 'measure_angle') {
    if (state.clickCount === 0) {
      state.drawing = true;
      state.startPoint = pos; // VÃ©rtice
      state.clickCount = 1;
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4,4], listening: false
      });
      layer.add(state.tempShape);
      measureTooltip.classList.remove('hidden');
      measureTooltip.textContent = 'Clique para o 1º vetor';
    } else if (state.clickCount === 1) {
      state.clickCount = 2;
      state.tempLine = new Konva.Line({
        points: [state.startPoint.x, state.startPoint.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4,4], listening: false
      });
      layer.add(state.tempLine);
      state.points = [pos]; // Guardar 1Âº vetor
    } else if (state.clickCount === 2) {
      state.drawing = false;
      state.clickCount = 0;
      state.tempShape.destroy();
      state.tempLine.destroy();
      state.tempShape = null;
      state.tempLine = null;
      measureTooltip.classList.add('hidden');
    }
  }

  else if (state.tool === 'dim_linear') {
    if (state.clickCount === 0) {
      state.drawing = true;
      state.startPoint = pos;
      state.points = [pos];
      state.clickCount = 1;
      measureTooltip.classList.remove('hidden');
      measureTooltip.textContent = 'COTA P2';
    } else if (state.clickCount === 1) {
      state.points[1] = pos;
      state.clickCount = 2;
      state.tempShape = createLinearDimension(state.points[0], state.points[1], pos, layer, color);
      measureTooltip.textContent = 'COTA DESLOCAMENTO';
    } else if (state.clickCount === 2) {
      createLinearDimension(state.points[0], state.points[1], pos, layer, color, state.tempShape);
      state.tempShape = null;
      state.drawing = false;
      state.clickCount = 0;
      state.points = [];
      measureTooltip.classList.add('hidden');
      layer.batchDraw();
      commitHistory();
    }
  }

  else if (state.tool === 'trim') {
    const rawCutters = Array.isArray(state.trimCuttingShapes)
      ? state.trimCuttingShapes.filter(shape => shape && typeof shape.getLayer === 'function' && shape.getLayer())
      : [];
    // Comportamento AutoCAD: sem pré-seleção usa TODAS as formas visíveis como aresta de corte
    const trimCutters = rawCutters.length > 0 ? rawCutters : getCadShapes({ includeLocked: false });

    const clickPos = getRelativePointerPosition() || pos;
    let trimTarget = targetShape;

    if (!trimTarget || trimTarget === stage || trimTarget === gridLayer || trimTarget === uiLayer || (trimTarget.getClassName() !== 'Line' && trimTarget.getClassName() !== 'Circle' && trimTarget.getClassName() !== 'Arc' && trimTarget.getClassName() !== 'Rect')) {
      const nearbyShape = findClosestSelectableShape(clickPos, 20);
      if (nearbyShape && (nearbyShape.getClassName() === 'Line' || nearbyShape.getClassName() === 'Circle' || nearbyShape.getClassName() === 'Arc' || nearbyShape.getClassName() === 'Rect')) trimTarget = nearbyShape;
    }

    if (trimTarget && trimTarget.getClassName && trimTarget.getClassName() === 'Rect') {
      const converted = convertRectToTrimLine(trimTarget);
      if (converted) trimTarget = converted;
    }

    const appliedTrim = trimTarget && (
      (trimTarget.getClassName() === 'Line' && trimLineShapeAtClick(trimTarget, clickPos, trimCutters)) ||
      (trimTarget.getClassName() === 'Circle' && trimCircleShapeAtClick(trimTarget, clickPos, trimCutters)) ||
      (trimTarget.getClassName() === 'Arc' && trimArcShapeAtClick(trimTarget, clickPos, trimCutters))
    );

    if (appliedTrim) {
      // Garantir lineCap butt em todas as formas afetadas (evita cap arredondado sobrepondo junção)
      if (trimTarget && trimTarget.getLayer && trimTarget.getLayer()) {
        if (trimTarget.lineCap) trimTarget.lineCap('butt');
      }
      const targetLayer = trimTarget.getLayer();
      if (targetLayer) targetLayer.batchDraw();
      updateLayersUI();
      updatePropertiesPanel();
      updateGrips();
      commitHistory();
      if (typeof pushCommandLog === 'function') pushCommandLog('APARAR aplicado');
    } else {
      if (typeof pushCommandLog === 'function') pushCommandLog('APARAR sem intersecao valida');
    }
  }

  else if (state.tool === 'join') {
    // Join de linhas/polilinhas/arcos com detecção de fechamento.
    if (targetShape && ['Line', 'Arc', 'Circle'].includes(targetShape.getClassName())) {
      if (state.clickCount === 0) {
        const firstShape = convertShapeToJoinableLine(targetShape);
        if (!firstShape) return;
        state.tempShape = firstShape; // guarda primeira entidade
        firstShape.stroke('#ff0000'); // highlight
        state.clickCount = 1;
      } else {
        const baseShape = state.tempShape;
        const secondShape = convertShapeToJoinableLine(targetShape);
        if (!baseShape || !secondShape || baseShape === secondShape) {
          if (baseShape) baseShape.stroke(baseShape.originalStroke || color);
          state.clickCount = 0;
          state.tempShape = null;
          return;
        }

        const pts1 = baseShape.points();
        const pts2 = secondShape.points();
        const merged = combineFlatPointChains(pts1, pts2);
        if (!merged) {
          if (typeof pushCommandLog === 'function') pushCommandLog('UNIR sem endpoint comum');
          baseShape.stroke(baseShape.originalStroke || color);
          secondShape.destroy();
          state.clickCount = 0;
          state.tempShape = null;
          return;
        }

        baseShape.points(merged);
        normalizeLineClosure(baseShape);
        baseShape.stroke(baseShape.originalStroke || color);
        secondShape.destroy();
        state.clickCount = 0;
        state.tempShape = null;
        const targetLayer = baseShape.getLayer();
        if (targetLayer) targetLayer.batchDraw();
        commitHistory();
      }
    }
  }

  else if (state.tool === 'offset') {
    const clickPos = getRelativePointerPosition() || pos;
    if (!clickPos) return;
    if (!applyOffsetFromClick(clickPos, targetShape) && typeof pushCommandLog === 'function') {
      pushCommandLog('AFASTAR selecione uma linha');
    }
  }
}

function handleToolMove(pos) {
  if (!state.drawing || (!state.tempShape && !(state.tool === 'dim_linear' && state.clickCount === 1))) return;
  
  if (state.tool === 'line') {
    let endPos = applyOrtho(state.startPoint, pos);
    state.tempShape.points([state.startPoint.x, state.startPoint.y, endPos.x, endPos.y]);
  }

  else if (state.tool === 'polyline' || state.tool === 'spline') {
    // Mostrar todos os vÃ©rtices jÃ¡ clicados + posiÃ§Ã£o atual do cursor
    state.tempShape.points([...state.points, pos.x, pos.y]);
  }
  
  else if (state.tool === 'rect') {
    state.tempShape.width(pos.x - state.startPoint.x);
    state.tempShape.height(pos.y - state.startPoint.y);
  }

  else if (state.tool === 'circle') {
    let radius = Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y);
    state.tempShape.radius(radius);
  }

  else if (state.tool === 'arc') {
    if (state.clickCount === 1 && state.tempLine) {
      state.tempLine.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
      state.tempLine.draw();
    } else if (state.clickCount === 2) {
      const dx = pos.x - state.startPoint.x;
      const dy = pos.y - state.startPoint.y;
      let currentAngle = Math.atan2(dy, dx) * 180 / Math.PI;
      let diff = currentAngle - state.startAngle;
      if (diff < 0) diff += 360;
      state.tempShape.angle(diff);
    }
  }

  else if (state.tool === 'measure_dist') {
    state.tempShape.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
    const dist = Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y);
    measureTooltip.textContent = `Distancia: ${dist.toFixed(2)} mm`;
    
    // Posicionar tooltip
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top = pointer.y + 'px';
  }

  else if (state.tool === 'measure_angle') {
    if (state.clickCount === 1) {
      state.tempShape.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
    } else if (state.clickCount === 2) {
      state.tempLine.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
      state.tempLine.draw();
      const dx1 = state.points[0].x - state.startPoint.x;
      const dy1 = state.points[0].y - state.startPoint.y;
      const dx2 = pos.x - state.startPoint.x;
      const dy2 = pos.y - state.startPoint.y;
      
      const angle1 = Math.atan2(dy1, dx1);
      const angle2 = Math.atan2(dy2, dx2);
      let angle = (angle2 - angle1) * 180 / Math.PI;
      if (angle < 0) angle += 360;
      
      measureTooltip.textContent = `Angulo: ${Math.abs(angle).toFixed(2)}°`;
    }
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top = pointer.y + 'px';
  }

  // ForÃ§ar o redesenho da camada principal para garantir a exibiÃ§Ã£o em tempo real
  else if (state.tool === 'dim_linear') {
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top = pointer.y + 'px';
    if (state.clickCount === 1) {
      const dist = Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y);
      measureTooltip.textContent = `COTA ${dist.toFixed(2)} mm`;
    } else if (state.clickCount === 2 && state.tempShape) {
      createLinearDimension(state.points[0], state.points[1], pos, getActiveLayer(), getActiveLayerColor(), state.tempShape);
    }
  }

  if (state.tempShape) state.tempShape.draw();
  const activeLayer = getActiveLayer();
  if (activeLayer) activeLayer.batchDraw();
}

// Cancelar desenho com ESC ou Right Click
window.addEventListener('keydown', (e) => {
  if (isEditableTarget(e.target)) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoHistory();
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redoHistory();
    return;
  }

  if (e.key === 'Delete') {
    deleteSelectedShapes();
  }

  // LÃ³gica do Dynamic Input
  const allowDynamicInput = state.drawing || state.tool === 'offset';
  if (allowDynamicInput && (e.key.match(/^[0-9.,-]$/) || e.key === 'Backspace' || e.key === 'Tab')) {
    if (dynamicInputContainer.classList.contains('hidden')) {
      dynamicInput.value = '';
      dynamicInput2.value = '';
      openDynamicInput();
      dynamicInput.focus();
    }
  }

  if (e.key === 'Enter' && !state.drawing) return;
  if (e.key === 'Enter' && (state.tool === 'polyline' || state.tool === 'spline')) {
    finishPolyline();
    return;
  }

  if (e.key === 'Escape') {
    if (state.drawing) {
      if (state.tool === 'polyline' || state.tool === 'spline') {
        finishPolyline(); // ESC finaliza com os pontos acumulados
      } else {
        state.drawing = false;
        if (state.tempShape) state.tempShape.destroy();
        if (state.tempLine) state.tempLine.destroy();
        state.tempShape = null;
        state.tempLine = null;
        state.clickCount = 0;
        measureTooltip.classList.add('hidden');
      }
    } else {
      // Remove highlight do Join se tiver
      if (state.tool === 'join' && state.tempShape) {
        state.tempShape.stroke(getActiveLayerColor());
        state.tempShape = null;
        state.clickCount = 0;
      }
    }
    clearSelection();
    
    // Voltar para ferramenta Selecionar quando apertar ESC
    const selectBtn = document.querySelector('.tool-btn[data-tool="select"]');
    if (selectBtn) selectBtn.click();
  }
  
  if (e.key === 'F8') {
    e.preventDefault();
    toggleOrtho();
  }
  
  if (e.key === 'F3') {
    e.preventDefault();
    toggleOsnap();
  }

  if (e.key === 'F9') {
    e.preventDefault();
    toggleGridSnap();
  }
});

dynamicInput.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    if (!dynamicInput2.classList.contains('hidden')) {
      e.preventDefault();
      dynamicInput2.focus();
      dynamicInput2.select();
    }
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!commitDynamicInputValue()) return;
    closeDynamicInput();
  }
  else if (e.key === 'Escape') {
    closeDynamicInput();
  }
});

if (dynamicInput2) {
  dynamicInput2.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      dynamicInput.focus();
      dynamicInput.select();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!commitDynamicInputValue()) return;
      closeDynamicInput();
      return;
    }
    if (e.key === 'Escape') {
      closeDynamicInput();
    }
  });
}

stage.on('contextmenu', function (e) {
  e.evt.preventDefault();
  // BotÃ£o direito: finaliza polyline/spline com os pontos acumulados
  if (state.drawing && (state.tool === 'polyline' || state.tool === 'spline')) {
    finishPolyline();
    return;
  }
  // Para linha simples: cancela o segmento em curso
  if (state.drawing && state.tool === 'line') {
    state.drawing = false;
    if (state.tempShape) state.tempShape.destroy();
    state.tempShape = null;
  }
});

// FunÃ§Ã£o auxiliar para finalizar Polyline/Spline
function finishPolyline() {
  if (!state.tempShape || state.points.length < 4) {
    // Menos de 2 pontos: cancela
    if (state.tempShape) state.tempShape.destroy();
    state.tempShape = null;
    state.drawing = false;
    state.points = [];
    return;
  }
  // Fixar pontos finais (sem o preview do cursor)
  const finishedPolyline = state.tempShape;
  finishedPolyline.points([...state.points]);
  finishedPolyline.listening(true);
  enablePrecisePicking(finishedPolyline);
  state.tempShape = null;
  state.drawing = false;
  state.points = [];
  commitHistory();
}
