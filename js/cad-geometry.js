import { state, stage, coordsDisplay } from './cad-setup.js';
import { getLineCircleIntersections, getCircleCircleIntersections, isPointOnArcShape } from './tool-geometry.js';
﻿// 4. Utilidades
export function getRelativePointerPosition() {
  const transform = stage.getAbsoluteTransform().copy();
  transform.invert();
  const pos = stage.getPointerPosition();
  return transform.point(pos);
}

export function updateCoords(pos) {
  coordsDisplay.textContent = `X: ${pos.x.toFixed(2)} mm, Y: ${pos.y.toFixed(2)} mm`;
}

export function getCadShapes({ includeLocked = true } = {}) {
  const shapes = [];
  state.layers.forEach(layer => {
    if (!layer.visible) return;
    if (!includeLocked && layer.locked) return;
    layer.konvaLayer.getChildren().forEach(shape => {
      if (shape === state.tempShape || shape === state.tempLine || shape === state.selectionWindow.rect) return;
      if (shape.getAttr('isDimension')) return;
      shapes.push(shape);
    });
  });
  return shapes;
}

export function getShapeSegments(shape) {
  const cls = shape.getClassName();
  if (cls === 'Line') {
    const pts = shape.points();
    const segments = [];
    for (let i = 0; i < pts.length - 2; i += 2) {
      segments.push({ a: { x: pts[i], y: pts[i + 1] }, b: { x: pts[i + 2], y: pts[i + 3] }, shape });
    }
    return segments;
  }
  if (cls === 'Rect') {
    const x1 = shape.x();
    const y1 = shape.y();
    const x2 = shape.x() + shape.width();
    const y2 = shape.y() + shape.height();
    const p1 = { x: Math.min(x1, x2), y: Math.min(y1, y2) };
    const p2 = { x: Math.max(x1, x2), y: Math.min(y1, y2) };
    const p3 = { x: Math.max(x1, x2), y: Math.max(y1, y2) };
    const p4 = { x: Math.min(x1, x2), y: Math.max(y1, y2) };
    return [
      { a: p1, b: p2, shape },
      { a: p2, b: p3, shape },
      { a: p3, b: p4, shape },
      { a: p4, b: p1, shape }
    ];
  }
  return [];
}

export function getNearestPointOnSegment(pos, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return a;
  const t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / lenSq));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function getSegmentIntersection(s1, s2) {
  const x1 = s1.a.x, y1 = s1.a.y, x2 = s1.b.x, y2 = s1.b.y;
  const x3 = s2.a.x, y3 = s2.a.y, x4 = s2.b.x, y4 = s2.b.y;
  // Denominador: se ~0 os segmentos são paralelos ou colineares
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-10) return null;
  // Parâmetros paramétricos t (em s1) e u (em s2) — fórmula de interseção linha-linha
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / den;
  const eps = 1e-6;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1)
  };
}

export function getShapeBounds(shape) {
  const rect = shape.getClientRect({ relativeTo: stage });
  return { x1: rect.x, y1: rect.y, x2: rect.x + rect.width, y2: rect.y + rect.height };
}

export function boundsInside(bounds, box) {
  return bounds.x1 >= box.x1 && bounds.y1 >= box.y1 && bounds.x2 <= box.x2 && bounds.y2 <= box.y2;
}

export function boundsIntersects(bounds, box) {
  return bounds.x1 <= box.x2 && bounds.x2 >= box.x1 && bounds.y1 <= box.y2 && bounds.y2 >= box.y1;
}

export function getDistancePointToRectEdge(pos, x1, y1, x2, y2) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const corners = [
    [{ x: minX, y: minY }, { x: maxX, y: minY }],
    [{ x: maxX, y: minY }, { x: maxX, y: maxY }],
    [{ x: maxX, y: maxY }, { x: minX, y: maxY }],
    [{ x: minX, y: maxY }, { x: minX, y: minY }]
  ];
  let minDist = Infinity;
  corners.forEach(([a, b]) => {
    const p = getNearestPointOnSegment(pos, a, b);
    const d = Math.hypot(p.x - pos.x, p.y - pos.y);
    if (d < minDist) minDist = d;
  });
  return minDist;
}

export function getShapePickDistance(shape, pos) {
  const cls = shape.getClassName();
  if (cls === 'Line') {
    const pts = shape.points();
    let minDist = Infinity;
    for (let i = 0; i < pts.length - 2; i += 2) {
      const a = { x: pts[i], y: pts[i + 1] };
      const b = { x: pts[i + 2], y: pts[i + 3] };
      const p = getNearestPointOnSegment(pos, a, b);
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < minDist) minDist = d;
    }
    return minDist;
  }
  if (cls === 'Rect') {
    return getDistancePointToRectEdge(pos, shape.x(), shape.y(), shape.x() + shape.width(), shape.y() + shape.height());
  }
  if (cls === 'Circle') {
    const centerDist = Math.hypot(pos.x - shape.x(), pos.y - shape.y());
    return Math.abs(centerDist - shape.radius());
  }
  if (cls === 'Arc') {
    const cx = shape.x();
    const cy = shape.y();
    const radius = shape.outerRadius ? shape.outerRadius() : shape.radius();
    const centerDist = Math.hypot(pos.x - cx, pos.y - cy);
    const radialDist = Math.abs(centerDist - radius);
    const start = ((shape.rotation ? shape.rotation() : 0) % 360 + 360) % 360;
    const sweep = Math.max(0, Math.abs(shape.angle ? shape.angle() : 0));
    const angle = ((Math.atan2(pos.y - cy, pos.x - cx) * 180 / Math.PI) % 360 + 360) % 360;
    const rel = ((angle - start) % 360 + 360) % 360;
    const onArc = rel <= sweep + 0.8;
    return onArc ? radialDist : radialDist + (Math.min(Math.abs(rel), Math.abs(rel - sweep)) * 0.2) + (8 / state.scale);
  }
  return Infinity;
}

export function getPickPriority(shape) {
  if (!shape || !shape.getClassName) return 0;
  const cls = shape.getClassName();
  if (cls === 'Line') return 40;
  if (cls === 'Arc') return 30;
  if (cls === 'Rect') return 20;
  if (cls === 'Circle') return 10;
  return 0;
}

export function findClosestSelectableShape(pos, tolerancePx = 12) {
  const tolerance = tolerancePx / state.scale;
  const tieTolerance = Math.max(0.15 / state.scale, tolerance * 0.08);
  let bestShape = null;
  let bestDist = Infinity;
  let bestPriority = -1;

  getCadShapes({ includeLocked: false }).forEach(shape => {
    const d = getShapePickDistance(shape, pos);
    if (d > tolerance) return;
    const priority = getPickPriority(shape);
    if (
      d < bestDist - tieTolerance ||
      (Math.abs(d - bestDist) <= tieTolerance && priority > bestPriority)
    ) {
      bestDist = d;
      bestPriority = priority;
      bestShape = shape;
    }
  });
  return bestShape;
}

export function isOsnapModeEnabled(mode) {
  return !!(state.osnap && state.osnapModes && state.osnapModes[mode]);
}

export function projectPointToLine(pos, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.000001) return null;
  const t = ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / lenSq;
  return {
    t,
    point: { x: a.x + dx * t, y: a.y + dy * t }
  };
}

export function getExtensionSnapCandidate(pos, a, b) {
  const projected = projectPointToLine(pos, a, b);
  if (!projected) return null;
  if (projected.t >= 0 && projected.t <= 1) return null;

  const lineDist = Math.hypot(projected.point.x - pos.x, projected.point.y - pos.y);
  const endDist = Math.min(
    Math.hypot(pos.x - a.x, pos.y - a.y),
    Math.hypot(pos.x - b.x, pos.y - b.y)
  );
  const maxLineDist = (state.snappingTolerance * 0.65) / state.scale;
  const maxEndDist = (state.snappingTolerance * 3) / state.scale;

  if (lineDist > maxLineDist || endDist > maxEndDist) return null;
  return projected.point;
}

// 5. Snapping (Object Snap)
export function getSmartSnapPoint(pos) {
  if (!pos) return { point: {x:0,y:0}, type: null };

  let closestDist = state.snappingTolerance / state.scale;
  let snapPoint = null;
  let snapType = null;
  const consider = (point, type, maxDist = closestDist) => {
    const dist = Math.hypot(point.x - pos.x, point.y - pos.y);
    if (dist < maxDist && dist < closestDist) {
      closestDist = dist;
      snapPoint = point;
      snapType = type;
    }
  };

  if (state.gridSnap) {
    consider({
      x: Math.round(pos.x / state.gridSize) * state.gridSize,
      y: Math.round(pos.y / state.gridSize) * state.gridSize
    }, 'grid');
  }

  if (state.osnap) {
    const shapes = getCadShapes({ includeLocked: true });
    const segments = [];

    shapes.forEach(shape => {
      getShapeSegments(shape).forEach(segment => segments.push(segment));

      if (shape.getClassName() === 'Line') {
        const pts = shape.points();
        for (let i = 0; i < pts.length - 2; i += 2) {
          if (isOsnapModeEnabled('endpoint')) {
            consider({ x: pts[i], y: pts[i + 1] }, 'endpoint');
            consider({ x: pts[i + 2], y: pts[i + 3] }, 'endpoint');
          }
          if (isOsnapModeEnabled('midpoint')) {
            consider({ x: (pts[i] + pts[i + 2]) / 2, y: (pts[i + 1] + pts[i + 3]) / 2 }, 'midpoint');
          }
        }
      } else if (shape.getClassName() === 'Rect') {
        const x1 = shape.x(), y1 = shape.y(), x2 = shape.x() + shape.width(), y2 = shape.y() + shape.height();
        if (isOsnapModeEnabled('endpoint')) {
          [
            {x: x1, y: y1}, {x: x2, y: y1},
            {x: x1, y: y2}, {x: x2, y: y2}
          ].forEach(corner => consider(corner, 'corner'));
        }
        if (isOsnapModeEnabled('midpoint')) {
          [
            {x: (x1 + x2) / 2, y: y1},
            {x: x2, y: (y1 + y2) / 2},
            {x: (x1 + x2) / 2, y: y2},
            {x: x1, y: (y1 + y2) / 2}
          ].forEach(midpoint => consider(midpoint, 'midpoint'));
        }
        if (isOsnapModeEnabled('geometricCenter')) {
          consider({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, 'center');
        }
      } else if (shape.getClassName() === 'Circle') {
        const cx = shape.x(), cy = shape.y();
        if (isOsnapModeEnabled('center')) {
          consider({x: cx, y: cy}, 'center');
        }
        if (isOsnapModeEnabled('quadrant')) {
          [
            { x: cx + shape.radius(), y: cy },
            { x: cx - shape.radius(), y: cy },
            { x: cx, y: cy + shape.radius() },
            { x: cx, y: cy - shape.radius() }
          ].forEach(point => consider(point, 'quadrant'));
        }
        if (isOsnapModeEnabled('nearest')) {
          const angle = Math.atan2(pos.y - cy, pos.x - cx);
          consider({
            x: cx + Math.cos(angle) * shape.radius(),
            y: cy + Math.sin(angle) * shape.radius()
          }, 'nearest', (state.snappingTolerance * 0.75) / state.scale);
        }
      } else if (shape.getClassName() === 'Arc') {
        // ── Snaps de Arco — completamente ausentes antes desta implementação ──
        const cx = shape.x(), cy = shape.y();
        const radius = shape.outerRadius ? shape.outerRadius() : (shape.radius ? shape.radius() : 0);
        if (radius <= 0 || !Number.isFinite(radius)) return;
        const startDeg = ((shape.rotation ? shape.rotation() : 0) % 360 + 360) % 360;
        const sweepDeg = Math.max(0, Math.abs(shape.angle ? shape.angle() : 0));
        if (sweepDeg <= 0) return;

        if (isOsnapModeEnabled('center')) {
          consider({ x: cx, y: cy }, 'center');
        }
        if (isOsnapModeEnabled('endpoint')) {
          const startRad = startDeg * Math.PI / 180;
          const endRad   = (startDeg + sweepDeg) * Math.PI / 180;
          consider({ x: cx + Math.cos(startRad) * radius, y: cy + Math.sin(startRad) * radius }, 'endpoint');
          consider({ x: cx + Math.cos(endRad)   * radius, y: cy + Math.sin(endRad)   * radius }, 'endpoint');
        }
        if (isOsnapModeEnabled('midpoint')) {
          const midRad = (startDeg + sweepDeg / 2) * Math.PI / 180;
          consider({ x: cx + Math.cos(midRad) * radius, y: cy + Math.sin(midRad) * radius }, 'midpoint');
        }
        if (isOsnapModeEnabled('quadrant')) {
          [0, 90, 180, 270].forEach(angleDeg => {
            const rel = ((angleDeg - startDeg) % 360 + 360) % 360;
            if (rel <= sweepDeg + 0.001) {
              const rad = angleDeg * Math.PI / 180;
              consider({ x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius }, 'quadrant');
            }
          });
        }
        if (isOsnapModeEnabled('nearest')) {
          const angle = Math.atan2(pos.y - cy, pos.x - cx);
          const angleDeg = ((angle * 180 / Math.PI) % 360 + 360) % 360;
          const rel = ((angleDeg - startDeg) % 360 + 360) % 360;
          if (rel <= sweepDeg) {
            consider(
              { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius },
              'nearest',
              (state.snappingTolerance * 0.75) / state.scale
            );
          }
        }
      }
    });

    for (let i = 0; i < segments.length; i++) {
      if (isOsnapModeEnabled('nearest')) {
        consider(getNearestPointOnSegment(pos, segments[i].a, segments[i].b), 'nearest', (state.snappingTolerance * 0.75) / state.scale);
      }

      if (isOsnapModeEnabled('extension')) {
        const extensionPoint = getExtensionSnapCandidate(pos, segments[i].a, segments[i].b);
        if (extensionPoint) {
          consider(extensionPoint, 'extension', (state.snappingTolerance * 0.8) / state.scale);
        }
      }

      if (isOsnapModeEnabled('perpendicular') && state.drawing && state.startPoint &&
          (state.tool === 'line' || state.tool === 'polyline' || state.tool === 'spline' || state.tool === 'dim_linear')) {
        consider(getNearestPointOnSegment(state.startPoint, segments[i].a, segments[i].b), 'perpendicular');
      }

      if (isOsnapModeEnabled('intersection')) {
        for (let j = i + 1; j < segments.length; j++) {
          if (segments[i].shape === segments[j].shape) continue;
          const intersection = getSegmentIntersection(segments[i], segments[j]);
          if (intersection) consider(intersection, 'intersection');
        }
      }
    }

    // ── Interseção: segmento × círculo/arco e círculo × círculo ──────────────
    if (isOsnapModeEnabled('intersection')) {
      const curvedShapes = shapes.filter(s => s.getClassName() === 'Circle' || s.getClassName() === 'Arc');
      curvedShapes.forEach((curvedShape, ci) => {
        const cls = curvedShape.getClassName();
        const cx = curvedShape.x(), cy = curvedShape.y();
        const radius = cls === 'Circle'
          ? curvedShape.radius()
          : (curvedShape.outerRadius ? curvedShape.outerRadius() : 0);
        if (radius <= 0 || !Number.isFinite(radius)) return;

        // Segmento de reta × círculo/arco
        segments.forEach(seg => {
          if (seg.shape === curvedShape) return;
          getLineCircleIntersections(seg.a, seg.b, cx, cy, radius).forEach(hit => {
            if (cls === 'Arc' && !isPointOnArcShape(hit, curvedShape, 1.5, 0.8)) return;
            consider(hit, 'intersection');
          });
        });

        // Círculo/arco × círculo/arco (cada par verificado apenas uma vez)
        curvedShapes.forEach((other, oi) => {
          if (oi <= ci) return;
          const otherCls = other.getClassName();
          const cx2 = other.x(), cy2 = other.y();
          const r2 = otherCls === 'Circle'
            ? other.radius()
            : (other.outerRadius ? other.outerRadius() : 0);
          if (r2 <= 0) return;
          getCircleCircleIntersections(cx, cy, radius, cx2, cy2, r2).forEach(hit => {
            if (cls      === 'Arc' && !isPointOnArcShape(hit, curvedShape, 1.5, 0.8)) return;
            if (otherCls === 'Arc' && !isPointOnArcShape(hit, other,       1.5, 0.8)) return;
            consider(hit, 'intersection');
          });
        });
      });
    }

    // ── Snap Tangente: ao desenhar, snapa ao ponto de tangência em círculos/arcos ──
    if (isOsnapModeEnabled('tangent') && state.drawing && state.startPoint) {
      shapes.forEach(shape => {
        const cls = shape.getClassName();
        if (cls !== 'Circle' && cls !== 'Arc') return;
        const cx = shape.x(), cy = shape.y();
        const radius = cls === 'Circle'
          ? shape.radius()
          : (shape.outerRadius ? shape.outerRadius() : 0);
        if (radius <= 0 || !Number.isFinite(radius)) return;

        const dx = cx - state.startPoint.x;
        const dy = cy - state.startPoint.y;
        const d = Math.hypot(dx, dy);
        if (d <= radius + 1e-6) return; // ponto de partida dentro do círculo

        // Fórmula geométrica: ∠CPT = asin(r/d), |PT| = sqrt(d²−r²)
        const theta = Math.atan2(dy, dx);
        const alpha = Math.asin(Math.min(1, radius / d));
        const pt = Math.sqrt(Math.max(0, d * d - radius * radius));

        [-1, 1].forEach(sign => {
          const dir = theta + sign * alpha;
          const tx = state.startPoint.x + Math.cos(dir) * pt;
          const ty = state.startPoint.y + Math.sin(dir) * pt;
          if (cls === 'Arc' && !isPointOnArcShape({ x: tx, y: ty }, shape, 1.5, 1.0)) return;
          consider({ x: tx, y: ty }, 'tangent');
        });
      });
    }

    // ── Snap Perpendicular em círculos/arcos ────────────────────────────────
    if (isOsnapModeEnabled('perpendicular') && state.drawing && state.startPoint) {
      shapes.forEach(shape => {
        const cls = shape.getClassName();
        if (cls !== 'Circle' && cls !== 'Arc') return;
        const cx = shape.x(), cy = shape.y();
        const radius = cls === 'Circle'
          ? shape.radius()
          : (shape.outerRadius ? shape.outerRadius() : 0);
        if (radius <= 0) return;

        // Pé da perpendicular: ponto onde a reta startPoint→centro corta a circunferência (lado próximo)
        const angle = Math.atan2(cy - state.startPoint.y, cx - state.startPoint.x);
        const perpPt = {
          x: cx - Math.cos(angle) * radius,
          y: cy - Math.sin(angle) * radius
        };
        if (cls === 'Arc' && !isPointOnArcShape(perpPt, shape, 1.5, 1.0)) return;
        consider(perpPt, 'perpendicular');
      });
    }
  }

  return snapPoint ? { point: snapPoint, type: snapType } : { point: pos, type: null };
}

export function getSnapLabel(type) {
  const labels = {
    endpoint:      'PONTO FINAL',
    corner:        'CANTO',
    midpoint:      'MEIO',
    center:        'CENTRO',
    intersection:  'INTERSECAO',
    nearest:       'PROXIMO',
    perpendicular: 'PERPENDICULAR',
    tangent:       'TANGENTE',
    extension:     'EXTENSION',
    grid:          'GRADE',
    quadrant:      'QUADRANTE'
  };
  return labels[type] || '';
}

// LÃ³gica do Ortho
export function applyOrtho(startPos, endPos) {
  if (!state.ortho) return endPos;
  const dx = Math.abs(endPos.x - startPos.x);
  const dy = Math.abs(endPos.y - startPos.y);
  if (dx > dy) {
    return { x: endPos.x, y: startPos.y }; // Travar Y
  } else {
    return { x: startPos.x, y: endPos.y }; // Travar X
  }
}
