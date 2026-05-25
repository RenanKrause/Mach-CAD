// 4. Utilidades
function getRelativePointerPosition() {
  const transform = stage.getAbsoluteTransform().copy();
  transform.invert();
  const pos = stage.getPointerPosition();
  return transform.point(pos);
}

function updateCoords(pos) {
  coordsDisplay.textContent = `X: ${pos.x.toFixed(2)} mm, Y: ${pos.y.toFixed(2)} mm`;
}

function getCadShapes({ includeLocked = true } = {}) {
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

function getShapeSegments(shape) {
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

function getNearestPointOnSegment(pos, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return a;
  const t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / lenSq));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

function getSegmentIntersection(s1, s2) {
  const x1 = s1.a.x, y1 = s1.a.y, x2 = s1.b.x, y2 = s1.b.y;
  const x3 = s2.a.x, y3 = s2.a.y, x4 = s2.b.x, y4 = s2.b.y;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 0.000001) return null;
  const px = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / den;
  const py = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / den;
  const within = (v, a, b) => v >= Math.min(a, b) - 0.001 && v <= Math.max(a, b) + 0.001;
  if (!within(px, x1, x2) || !within(py, y1, y2) || !within(px, x3, x4) || !within(py, y3, y4)) return null;
  return { x: px, y: py };
}

function getShapeBounds(shape) {
  const rect = shape.getClientRect({ relativeTo: stage });
  return { x1: rect.x, y1: rect.y, x2: rect.x + rect.width, y2: rect.y + rect.height };
}

function boundsInside(bounds, box) {
  return bounds.x1 >= box.x1 && bounds.y1 >= box.y1 && bounds.x2 <= box.x2 && bounds.y2 <= box.y2;
}

function boundsIntersects(bounds, box) {
  return bounds.x1 <= box.x2 && bounds.x2 >= box.x1 && bounds.y1 <= box.y2 && bounds.y2 >= box.y1;
}

function getDistancePointToRectEdge(pos, x1, y1, x2, y2) {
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

function getShapePickDistance(shape, pos) {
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

function getPickPriority(shape) {
  if (!shape || !shape.getClassName) return 0;
  const cls = shape.getClassName();
  if (cls === 'Line') return 40;
  if (cls === 'Arc') return 30;
  if (cls === 'Rect') return 20;
  if (cls === 'Circle') return 10;
  return 0;
}

function findClosestSelectableShape(pos, tolerancePx = 12) {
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

function isOsnapModeEnabled(mode) {
  return !!(state.osnap && state.osnapModes && state.osnapModes[mode]);
}

function projectPointToLine(pos, a, b) {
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

function getExtensionSnapCandidate(pos, a, b) {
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
function getSnapPoint(pos) {
  if (!pos) return { point: {x:0,y:0}, type: null };
  if (!state.osnap) return { point: pos, type: null };

  let closestDist = state.snappingTolerance / state.scale;
  let snapPoint = null;
  let snapType = null;

  state.layers.forEach(layerObj => {
    layerObj.konvaLayer.getChildren().forEach(shape => {
    // Ignorar a forma que estÃ¡ sendo desenhada
    if (shape === state.tempShape || shape === state.tempLine) return;

    if (shape.getClassName() === 'Line') {
      const pts = shape.points();
      // Testar start point
      let d1 = Math.hypot(pts[0] - pos.x, pts[1] - pos.y);
      if (d1 < closestDist) { closestDist = d1; snapPoint = { x: pts[0], y: pts[1] }; snapType = 'endpoint'; }
      
      // Testar end point
      let d2 = Math.hypot(pts[pts.length-2] - pos.x, pts[pts.length-1] - pos.y);
      if (d2 < closestDist) { closestDist = d2; snapPoint = { x: pts[pts.length-2], y: pts[pts.length-1] }; snapType = 'endpoint'; }
      
      // Testar mid point (linha simples 2 pontos)
      if (pts.length === 4) {
        let mx = (pts[0] + pts[2]) / 2;
        let my = (pts[1] + pts[3]) / 2;
        let d3 = Math.hypot(mx - pos.x, my - pos.y);
        if (d3 < closestDist) { closestDist = d3; snapPoint = { x: mx, y: my }; snapType = 'midpoint'; }
      }
    } else if (shape.getClassName() === 'Rect') {
      const rx = shape.x(), ry = shape.y(), rw = shape.width(), rh = shape.height();
      const corners = [
        {x: rx, y: ry}, {x: rx + rw, y: ry},
        {x: rx, y: ry + rh}, {x: rx + rw, y: ry + rh}
      ];
      corners.forEach(c => {
        let d = Math.hypot(c.x - pos.x, c.y - pos.y);
        if(d < closestDist) { closestDist = d; snapPoint = c; snapType = 'corner'; }
      });
    } else if (shape.getClassName() === 'Circle') {
      const cx = shape.x(), cy = shape.y();
      let d = Math.hypot(cx - pos.x, cy - pos.y);
      if (d < closestDist) { closestDist = d; snapPoint = {x: cx, y: cy}; snapType = 'center'; }
    }
    });
  });

  if (snapPoint) {
    return { point: snapPoint, type: snapType };
  }
  return { point: pos, type: null };
}

function getSmartSnapPoint(pos) {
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

      if (isOsnapModeEnabled('perpendicular') && state.drawing && state.startPoint && (state.tool === 'line' || state.tool === 'dim_linear')) {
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
  }

  return snapPoint ? { point: snapPoint, type: snapType } : { point: pos, type: null };
}

function getSnapLabel(type) {
  const labels = {
    endpoint: 'PONTO FINAL',
    corner: 'CANTO',
    midpoint: 'MEIO',
    center: 'CENTRO',
    intersection: 'INTERSECAO',
    nearest: 'PROXIMO',
    perpendicular: 'PERPENDICULAR',
    extension: 'EXTENSION',
    grid: 'GRADE',
    quadrant: 'QUADRANTE'
  };
  return labels[type] || '';
}

// LÃ³gica do Ortho
function applyOrtho(startPos, endPos) {
  if (!state.ortho) return endPos;
  const dx = Math.abs(endPos.x - startPos.x);
  const dy = Math.abs(endPos.y - startPos.y);
  if (dx > dy) {
    return { x: endPos.x, y: startPos.y }; // Travar Y
  } else {
    return { x: startPos.x, y: endPos.y }; // Travar X
  }
}
