import Konva from 'konva';
import { state } from './cad-setup.js';
import { getActiveLayerColor, getLayerForShape, applyLayerStyle, updateLayersUI } from './cad-layers.js';
import { selectShape, clearSelection } from './cad-ui.js';
import { commitHistory } from './cad-history.js';
import { updateGrips } from './cad-grips.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { pushCommandLog } from './cad-command.js';
import { enablePrecisePicking } from './tool-geometry.js';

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

// ── Public API ────────────────────────────────────────────────────────────────

export function combineFlatPointChains(firstPoints, secondPoints) {
  const a = [...firstPoints];
  const b = [...secondPoints];
  if (a.length < 4 || b.length < 4) return null;

  const aStart = { x: a[0], y: a[1] };
  const aEnd   = { x: a[a.length - 2], y: a[a.length - 1] };
  const bStart = { x: b[0], y: b[1] };
  const bEnd   = { x: b[b.length - 2], y: b[b.length - 1] };
  const tolerance = 0.01;

  if (pointsAreClose(aEnd, bStart, tolerance))   return [...a, ...b.slice(2)];
  if (pointsAreClose(aStart, bEnd, tolerance))   return [...b, ...a.slice(2)];
  if (pointsAreClose(aStart, bStart, tolerance)) return [...reverseFlatPoints(a), ...b.slice(2)];
  if (pointsAreClose(aEnd, bEnd, tolerance))     return [...a, ...reverseFlatPoints(b).slice(2)];
  return null;
}

export function normalizeLineClosure(shape) {
  if (!shape || shape.getClassName() !== 'Line') return;
  const points = shape.points ? [...shape.points()] : [];
  if (points.length < 6) {
    if (shape.closed) shape.closed(false);
    return;
  }

  const first = { x: points[0], y: points[1] };
  const last  = { x: points[points.length - 2], y: points[points.length - 1] };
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

export function convertShapeToJoinableLine(shape) {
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

export function tryJoinSelectedShapes() {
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
