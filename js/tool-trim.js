import Konva from 'konva';
import { state } from './cad-setup.js';
import { getLayerForShape, applyLayerStyle, getActiveLayerColor } from './cad-layers.js';
import { getCadShapes } from './cad-geometry.js';
import { clearSelection } from './cad-ui.js';
import {
  enablePrecisePicking, normalizeAngleDeg,
  getLineParamOnSegment, getClosestLineSegmentInfo,
  getIntersectionsOnSegmentFromShape, getCircleIntersectionsWithShape,
  getArcAngles, getPointAngleDeg,
  getCircularSweep, getCircularDistance, isAngleBetweenCircular,
  isPointOnArcShape
} from './tool-geometry.js';

// ── Private helpers ──────────────────────────────────────────────────────────

function flatPointsToPointList(points) {
  const result = [];
  for (let i = 0; i < points.length; i += 2) {
    result.push({ x: points[i], y: points[i + 1] });
  }
  return result;
}

function pointListToFlatPoints(points) {
  const flat = [];
  points.forEach(point => { flat.push(point.x, point.y); });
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

// ── Public API ────────────────────────────────────────────────────────────────

export function getTrimCandidateShapes(targetShape, referenceShapes = null) {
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

export function getTrimIntersections(targetShape, segmentInfo, referenceShapes = null) {
  const intersections = [];
  const epsilon = 1e-6;

  getTrimCandidateShapes(targetShape, referenceShapes).forEach(shape => {
    getIntersectionsOnSegmentFromShape(segmentInfo.a, segmentInfo.b, shape).forEach(hit => {
      const t = getLineParamOnSegment(hit, segmentInfo.a, segmentInfo.b);
      if (t <= epsilon || t >= 1 - epsilon) return;

      const duplicated = intersections.some(
        item => Math.hypot(item.point.x - hit.x, item.point.y - hit.y) < 0.001
      );
      if (duplicated) return;
      intersections.push({ point: hit, t });
    });
  });

  intersections.sort(
    (left, right) => Math.abs(left.t - segmentInfo.tClick) - Math.abs(right.t - segmentInfo.tClick)
  );
  return intersections;
}

function createArcFromCircleTrim(circleShape, startAngle, sweepAngle) {
  const layer = circleShape.getLayer();
  if (!layer) return null;

  const arcShape = new Konva.Arc({
    x: circleShape.x(),
    y: circleShape.y(),
    innerRadius: 0,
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

export function trimCircleShapeAtClick(circleShape, clickPos, referenceShapes = null) {
  if (!circleShape || circleShape.getClassName() !== 'Circle' || !clickPos) return false;
  const cx = circleShape.x();
  const cy = circleShape.y();
  const radius = circleShape.radius();
  if (radius <= 0.0001) return false;

  const hits = [];
  const addUniqueHit = (point) => {
    // Deduplicar por ângulo no círculo (0.05°)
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
  const clone = sourceArc.clone({ rotation: startAngle, angle: sweepAngle, listening: true });
  clone.innerRadius(0);
  clone.hasSelection = false;
  clone.originalStroke = null;
  clone.setAttr('entityId', `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`);
  return clone;
}

export function trimArcShapeAtClick(arcShape, clickPos, referenceShapes = null) {
  if (!arcShape || arcShape.getClassName() !== 'Arc' || !clickPos) return false;

  arcShape.innerRadius(0); // Normaliza arcos antigos — innerRadius != 0 fecha o path e quebra lineCap
  const cx = arcShape.x();
  const cy = arcShape.y();
  const radius = arcShape.outerRadius ? arcShape.outerRadius() : arcShape.radius();
  if (!Number.isFinite(radius) || radius <= 0.0001) return false;

  const { start: arcStart, sweep: arcSweep } = getArcAngles(arcShape);
  if (arcSweep <= 0.2) return false;

  const hits = [];
  const addUniqueHit = (point) => {
    if (!isPointOnArcShape(point, arcShape, 1.5, 1.2)) return;
    // Deduplicar por ângulo (0.05°)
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
  const after  = hits.filter(hit => hit.t > clampedClickT + 0.0001);

  const layer = arcShape.getLayer();
  if (!layer) return false;

  if (before.length > 0 && after.length > 0) {
    const left  = before[before.length - 1];
    const right = after[0];
    const removeSweep  = getCircularSweep(left.angle, right.angle);
    if (removeSweep <= 0.2) return false;

    const firstSweep  = getCircularSweep(arcStart, left.angle);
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

export function convertRectToTrimLine(shape) {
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
        const duplicated = intersections.some(
          item => Math.abs(item.s - s) < 0.0005 || Math.hypot(item.point.x - hit.x, item.point.y - hit.y) < 0.001
        );
        if (duplicated) return;
        intersections.push({ point: hit, t, s, segmentIndex: target.segmentIndex });
      });
    });
  });

  intersections.sort((a, b) => a.s - b.s);
  return intersections;
}

// Para polilinha fechada: retorna a peça mantida de afterHit → … → beforeHit (sentido positivo).
// O trecho REMOVIDO vai de beforeHit → wraparound → afterHit.
// Pré-condição: afterHit.s < beforeHit.s (os dois hits são os vizinhos circulares do clique).
function buildClosedPolylineKeptPiece(vertices, beforeHit, afterHit) {
  const epsilon = 0.0001;
  const result = [];

  if (afterHit.t < 1 - epsilon) {
    result.push({ x: afterHit.point.x, y: afterHit.point.y });
  } else {
    const v = vertices[afterHit.segmentIndex + 1];
    result.push({ x: v.x, y: v.y });
  }

  for (let i = afterHit.segmentIndex + 1; i <= beforeHit.segmentIndex; i++) {
    appendPointIfDifferent(result, vertices[i]);
  }

  if (beforeHit.t > epsilon) {
    appendPointIfDifferent(result, { x: beforeHit.point.x, y: beforeHit.point.y });
  } else {
    appendPointIfDifferent(result, vertices[beforeHit.segmentIndex]);
  }

  return result;
}

function buildSplitPolylinePoints(vertices, beforeHit, afterHit) {
  const epsilon = 0.0001;
  const left = vertices.slice(0, beforeHit.segmentIndex + 1).map(p => ({ x: p.x, y: p.y }));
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

  const leftFlat  = pointListToFlatPoints(left);
  const rightFlat = pointListToFlatPoints(right);
  if (leftFlat.length < 4 || rightFlat.length < 4) return false;

  shape.points(leftFlat);

  const rightShape = shape.clone({ points: rightFlat, listening: true });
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
  const localAfterHits  = intersections.filter(hit => hit.t > segmentInfo.tClick).sort((a, b) => a.t - b.t);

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
  const afterHits  = globalIntersections.filter(hit => hit.s > clickS + 0.0001).sort((a, b) => a.s - b.s);

  if (beforeHits.length === 0 || afterHits.length === 0) {
    // Para polilinhas fechadas (primeiro ponto ≈ último ponto), o clique pode estar na "costura"
    // do parâmetro (antes da 1ª interseção ou depois da última). Nesse caso fazemos um trim
    // circular: mantemos apenas a peça que vai de afterHit até beforeHit pelo caminho longo.
    if (globalIntersections.length >= 2) {
      const vFirst = vertices[0];
      const vLast  = vertices[vertices.length - 1];
      const isClosed =
        Math.abs(vFirst.x - vLast.x) < 0.01 &&
        Math.abs(vFirst.y - vLast.y) < 0.01;

      if (isClosed) {
        let wrapBefore, wrapAfter;
        if (beforeHits.length === 0) {
          // Clique antes da 1ª interseção → vizinho circular "antes" é o último hit
          wrapBefore = afterHits[afterHits.length - 1]; // maior s
          wrapAfter  = afterHits[0];                    // menor s
        } else {
          // Clique depois da última interseção → vizinho circular "depois" é o 1º hit
          wrapBefore = beforeHits[0];                   // maior s (mais próximo do clique)
          wrapAfter  = globalIntersections[0];          // menor s
        }

        if (wrapBefore && wrapAfter && wrapAfter.s < wrapBefore.s) {
          const kept = buildClosedPolylineKeptPiece(vertices, wrapBefore, wrapAfter);
          if (kept.length >= 2) {
            const flat = pointListToFlatPoints(kept);
            if (flat.length >= 4) {
              shape.points(flat);
              enablePrecisePicking(shape);
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  const beforeHit = beforeHits[0];
  const afterHit  = afterHits[0];
  if (afterHit.s - beforeHit.s < 0.0002) return false;

  const split = buildSplitPolylinePoints(vertices, beforeHit, afterHit);
  return applySplitPolylineShapes(shape, split.left, split.right);
}

export function trimLineShapeAtClick(shape, clickPos, referenceShapes = null) {
  if (!shape || shape.getClassName() !== 'Line' || !clickPos) return false;

  const points = [...shape.points()];
  const segmentInfo = getClosestLineSegmentInfo(points, clickPos);
  if (!segmentInfo) return false;
  const segmentCount = points.length / 2 - 1;
  const intersections = getTrimIntersections(shape, segmentInfo, referenceShapes);

  // Linha simples: comportamento AutoCAD
  if (segmentCount === 1) {
    if (intersections.length === 0) return false;

    const clickT = segmentInfo.tClick;
    const before = intersections.filter(hit => hit.t < clickT - 1e-6).sort((a, b) => b.t - a.t);
    const after  = intersections.filter(hit => hit.t > clickT + 1e-6).sort((a, b) => a.t - b.t);

    if (before.length > 0 && after.length > 0) {
      // Clique entre dois cortes: remove o trecho do meio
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

    // Clique além de apenas um corte: encurta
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

  // Polilinha aberta: aparar apenas nas pontas
  if (trimStartSide && startIdx === 0) {
    points[0] = nearestHit.point.x;
    points[1] = nearestHit.point.y;
    shape.points(points);
    return true;
  }

  if (!trimStartSide && endIdx === points.length - 2) {
    points[endIdx]     = nearestHit.point.x;
    points[endIdx + 1] = nearestHit.point.y;
    shape.points(points);
    return true;
  }

  return false;
}
