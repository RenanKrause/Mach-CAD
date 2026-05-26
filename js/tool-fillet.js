import Konva from 'konva';
import { state } from './cad-setup.js';
import { getLayerForShape, applyLayerStyle, isLayerEditable, updateLayersUI } from './cad-layers.js';
import { getCadShapes, getShapeSegments, getNearestPointOnSegment } from './cad-geometry.js';
import { enablePrecisePicking, getLineParamOnSegment } from './tool-geometry.js';
import { commitHistory } from './cad-history.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { updateGrips } from './cad-grips.js';
import { pushCommandLog } from './cad-command.js';
import { showEditModal } from './cad-ui.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function normalize(v) {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-10) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

// Intersection of two infinite lines:
//   Line1: a1 + t * d1
//   Line2: a2 + u * d2
// Returns { t, u, point } or null if parallel
function lineLineIntersection(a1, d1, a2, d2) {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-10) return null;
  const dx = a2.x - a1.x;
  const dy = a2.y - a1.y;
  const t = (dx * d2.y - dy * d2.x) / den;
  const u = (dx * d1.y - dy * d1.x) / den;
  return {
    t,
    u,
    point: { x: a1.x + t * d1.x, y: a1.y + t * d1.y }
  };
}

// Find the closest segment on a shape to a click position.
// Returns { seg: {a,b}, segIdx, t_click } or null
function findClickedSegment(shape, clickPos) {
  const segs = getShapeSegments(shape);
  if (!segs.length) return null;

  let best = null;
  let bestDist = Infinity;

  segs.forEach((seg, idx) => {
    const nearest = getNearestPointOnSegment(clickPos, seg.a, seg.b);
    const dist = Math.hypot(nearest.x - clickPos.x, nearest.y - clickPos.y);
    if (dist < bestDist) {
      bestDist = dist;
      const t_click = getLineParamOnSegment(clickPos, seg.a, seg.b);
      best = { seg, segIdx: idx, t_click };
    }
  });

  return best;
}

// Compute fillet geometry for two segments + two click positions + radius.
// Returns result object or null on failure.
function computeFilletGeometry(segInfo1, click1, segInfo2, click2, radius) {
  const a1 = segInfo1.seg.a;
  const b1 = segInfo1.seg.b;
  const a2 = segInfo2.seg.a;
  const b2 = segInfo2.seg.b;

  const raw1 = sub(b1, a1);
  const raw2 = sub(b2, a2);
  const len1 = Math.hypot(raw1.x, raw1.y);
  const len2 = Math.hypot(raw2.x, raw2.y);
  if (len1 < 1e-10 || len2 < 1e-10) return null;

  const d1 = { x: raw1.x / len1, y: raw1.y / len1 };
  const d2 = { x: raw2.x / len2, y: raw2.y / len2 };

  // Perpendicular normals
  const n1 = { x: -d1.y, y: d1.x };
  const n2 = { x: -d2.y, y: d2.x };

  // The fillet center is offset from each line by ±R.
  // We want the center on the "inside" of the corner.
  // The inside for L1 is the side facing click2, and vice versa.
  const dot1 = dot(sub(click2, a1), n1);
  const dot2 = dot(sub(click1, a2), n2);
  const sign1 = dot1 >= 0 ? 1 : -1;
  const sign2 = dot2 >= 0 ? 1 : -1;

  // Offset base points for each line
  const base1 = { x: a1.x + sign1 * radius * n1.x, y: a1.y + sign1 * radius * n1.y };
  const base2 = { x: a2.x + sign2 * radius * n2.x, y: a2.y + sign2 * radius * n2.y };

  // Fillet center = intersection of the two offset lines
  const inter = lineLineIntersection(base1, d1, base2, d2);
  if (!inter) return null; // Parallel lines

  const center = inter.point;

  // Verify center is at distance R from both lines (sanity check)
  // (foot of perpendicular from center to each line)
  const t1_raw = dot(sub(center, a1), d1);
  const T1 = { x: a1.x + t1_raw * d1.x, y: a1.y + t1_raw * d1.y };
  const checkDist1 = Math.hypot(center.x - T1.x, center.y - T1.y);
  if (Math.abs(checkDist1 - radius) > radius * 0.01 + 0.1) return null;

  const t2_raw = dot(sub(center, a2), d2);
  const T2 = { x: a2.x + t2_raw * d2.x, y: a2.y + t2_raw * d2.y };

  // T1 and T2 are the tangent points (arc endpoints).
  // Compute their parameters on [0,1] for trimming the segments.
  const t1_norm = t1_raw / len1;
  const t2_norm = t2_raw / len2;

  // The tangent points must lie within or reasonably near the segments.
  // Allow a small extension (20% of segment length) for corners where the
  // lines don't exactly meet but are close.
  const margin = 0.2;
  if (t1_norm < -margin || t1_norm > 1 + margin) return null;
  if (t2_norm < -margin || t2_norm > 1 + margin) return null;

  // Arc angles (canvas convention: degrees, CW from right with Y-down)
  const alpha1 = Math.atan2(T1.y - center.y, T1.x - center.x) * 180 / Math.PI;
  const alpha2 = Math.atan2(T2.y - center.y, T2.x - center.x) * 180 / Math.PI;

  // Corner intersection of the two original lines (for arc direction choice)
  const cornerInter = lineLineIntersection(a1, d1, a2, d2);
  const cornerP = cornerInter ? cornerInter.point : null;

  return {
    center,
    T1, T2,
    t1_norm, t2_norm,
    alpha1, alpha2,
    cornerP,
    d1, d2, len1, len2
  };
}

// Choose the correct arc rotation and sweep so the fillet curves away from
// the corner (i.e. the arc bulges outward, not through the intersection).
function pickArcParams(alpha1, alpha2, center, cornerP) {
  // Normalise alpha1 and alpha2 to [0, 360)
  const a1 = ((alpha1 % 360) + 360) % 360;
  const a2 = ((alpha2 % 360) + 360) % 360;

  // Two possible arcs:
  //   Arc A: rotation=a1, angle = (a2−a1+360)%360
  //   Arc B: rotation=a2, angle = (a1−a2+360)%360
  const swA = ((a2 - a1) + 360) % 360;
  const swB = ((a1 - a2) + 360) % 360;

  // For each candidate, find its mid-angle.
  const midA = ((a1 + swA / 2) % 360 + 360) % 360;
  const midB = ((a2 + swB / 2) % 360 + 360) % 360;

  // The correct fillet arc should NOT point toward the corner.
  if (cornerP) {
    const thetaCP = ((Math.atan2(cornerP.y - center.y, cornerP.x - center.x) * 180 / Math.PI) % 360 + 360) % 360;
    const distA = Math.min(Math.abs(midA - thetaCP), 360 - Math.abs(midA - thetaCP));
    const distB = Math.min(Math.abs(midB - thetaCP), 360 - Math.abs(midB - thetaCP));
    // The fillet arc midpoint points from C toward the corner P (the arc curves INTO the corner).
    // So we pick the arc whose mid-angle is CLOSER to the corner direction (thetaCP).
    if (distA <= distB) {
      return { rotation: a1, angle: swA };
    } else {
      return { rotation: a2, angle: swB };
    }
  }

  // Fallback: pick the shorter arc (typical fillet)
  return swA <= swB
    ? { rotation: a1, angle: swA }
    : { rotation: a2, angle: swB };
}

// Trim the line shape at the tangent point, keeping the side that contains the click.
// segIdx: which segment in shape.points() the tangent point lies on.
// t_norm: normalised parameter [0,1] of the tangent point on that segment.
// T: the tangent point {x, y}.
// t_click: normalised click parameter on the same segment.
function trimLineShapeAtPoint(shape, segIdx, t_norm, T, t_click) {
  const pts = [...shape.points()];
  const ptBase = segIdx * 2; // index of segment start in pts[]

  if (t_click <= t_norm) {
    // Keep from start → T
    const newPts = [...pts.slice(0, ptBase + 2), T.x, T.y];
    if (newPts.length < 4) return false;
    shape.points(newPts);
  } else {
    // Keep T → end
    const newPts = [T.x, T.y, ...pts.slice(ptBase + 2)];
    if (newPts.length < 4) return false;
    shape.points(newPts);
  }
  return true;
}

// ── Public API ────────────────────────────────────────────────────────────────

export function askFilletRadius(force = false) {
  if (!force && Number.isFinite(state.filletRadius) && state.filletRadius > 0) return;
  showEditModal('CHANFRAR (FILLET) — RAIO', `
    <div class="edit-modal-row">
      <label>Raio (mm)</label>
      <input type="number" id="fillet-radius" value="${(state.filletRadius || 10).toFixed(2)}" min="0.01" step="0.01" autofocus>
    </div>
  `, () => {
    const input = document.getElementById('fillet-radius');
    const val = parseFloat(String(input ? input.value : '').replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) {
      if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR raio invalido');
      askFilletRadius(true);
      return;
    }
    state.filletRadius = val;
    if (typeof pushCommandLog === 'function') pushCommandLog(`CHANFRAR raio ${val.toFixed(2)} mm — clique primeira linha`);
  });
}

// Called by handleToolClick when state.tool === 'fillet'.
// Returns true if the fillet was applied, false otherwise.
export function handleFilletClick(clickPos, targetShape) {
  const radius = state.filletRadius;
  if (!Number.isFinite(radius) || radius <= 0) {
    askFilletRadius(true);
    return false;
  }

  // ── Resolve clicked shape ─────────────────────────────────────────────────
  let shape = targetShape;
  if (!shape || !shape.getClassName ||
      !['Line', 'Rect'].includes(shape.getClassName())) {
    // Try to find the nearest line/rect
    const candidates = getCadShapes({ includeLocked: false }).filter(s =>
      ['Line', 'Rect'].includes(s.getClassName())
    );
    let bestDist = Infinity;
    candidates.forEach(s => {
      const segs = getShapeSegments(s);
      segs.forEach(seg => {
        const nearest = getNearestPointOnSegment(clickPos, seg.a, seg.b);
        const d = Math.hypot(nearest.x - clickPos.x, nearest.y - clickPos.y);
        if (d < bestDist) { bestDist = d; shape = s; }
      });
    });
    const pickTol = 20 / state.scale;
    if (bestDist > pickTol) shape = null;
  }

  if (!shape) {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — clique em uma linha ou retangulo');
    return false;
  }

  const segInfo = findClickedSegment(shape, clickPos);
  if (!segInfo) return false;

  // ── First click: store first line ─────────────────────────────────────────
  if (!state.filletLine1) {
    state.filletLine1 = { shape, segInfo, clickPos };
    // Highlight the selected line
    const origStroke = shape.originalStroke || shape.stroke();
    shape.setAttr('_filletHighlight', origStroke);
    shape.stroke('#ffaa00');
    shape.getLayer()?.batchDraw();
    if (typeof pushCommandLog === 'function') {
      pushCommandLog('CHANFRAR — primeira linha selecionada, clique segunda linha');
    }
    return false; // Not applied yet, but not an error either
  }

  // ── Second click: apply fillet ────────────────────────────────────────────
  const line1 = state.filletLine1;
  state.filletLine1 = null; // Clear state first

  // Restore highlight on line1
  const orig1 = line1.shape.getAttr('_filletHighlight');
  if (orig1) {
    line1.shape.stroke(orig1);
    line1.shape.setAttr('_filletHighlight', null);
  }

  // Same shape clicked twice → cancel
  if (shape === line1.shape) {
    shape.getLayer()?.batchDraw();
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR cancelado — mesma linha');
    return false;
  }

  // Check editability
  const layer1 = getLayerForShape(line1.shape);
  const layer2 = getLayerForShape(shape);
  if (!layer1 || !isLayerEditable(layer1) || !layer2 || !isLayerEditable(layer2)) {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — camada bloqueada');
    return false;
  }

  // ── Compute fillet ────────────────────────────────────────────────────────
  const geom = computeFilletGeometry(
    line1.segInfo, line1.clickPos,
    segInfo, clickPos,
    radius
  );

  if (!geom) {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — linhas paralelas ou raio muito grande');
    // Redraw to remove highlight artifact
    state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
    return false;
  }

  // ── Trim line 1 ───────────────────────────────────────────────────────────
  // For a Rect, we convert it to a 4-segment closed polyline Line first,
  // then trim normally. However for simplicity we handle Line shapes only here.
  // Rect support can be extended later.
  if (line1.shape.getClassName() === 'Rect' || shape.getClassName() === 'Rect') {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — retangulos: use linhas individuais');
    state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
    return false;
  }

  const ok1 = trimLineShapeAtPoint(
    line1.shape,
    line1.segInfo.segIdx,
    geom.t1_norm,
    geom.T1,
    line1.segInfo.t_click
  );

  if (!ok1) {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — falha ao aparar primeira linha');
    state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
    return false;
  }

  // ── Trim line 2 ───────────────────────────────────────────────────────────
  const ok2 = trimLineShapeAtPoint(
    shape,
    segInfo.segIdx,
    geom.t2_norm,
    geom.T2,
    segInfo.t_click
  );

  if (!ok2) {
    if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR — falha ao aparar segunda linha');
    state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
    return false;
  }

  // ── Create fillet arc ─────────────────────────────────────────────────────
  const arcParams = pickArcParams(geom.alpha1, geom.alpha2, geom.center, geom.cornerP);
  const layerObj = layer1; // Place arc on same layer as line1
  const strokeColor = line1.shape.getAttr('manualStroke')
    || line1.shape.originalStroke
    || line1.shape.stroke()
    || layerObj.color;

  const arcShape = new Konva.Arc({
    x: geom.center.x,
    y: geom.center.y,
    innerRadius: 0,
    outerRadius: radius,
    rotation: arcParams.rotation,
    angle: arcParams.angle,
    stroke: strokeColor,
    strokeWidth: line1.shape.strokeWidth?.() || 1.2,
    lineCap: 'butt',
    listening: true
  });

  arcShape.setAttr('layerId', layerObj.id);
  arcShape.setAttr('colorMode', line1.shape.getAttr('colorMode') || 'layer');
  if (line1.shape.getAttr('manualStroke')) {
    arcShape.setAttr('manualStroke', line1.shape.getAttr('manualStroke'));
  }
  layerObj.konvaLayer.add(arcShape);
  applyLayerStyle(arcShape, layerObj);
  enablePrecisePicking(arcShape);

  // ── Redraw all ────────────────────────────────────────────────────────────
  state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
  updateLayersUI();
  updatePropertiesPanel();
  updateGrips();
  commitHistory();

  if (typeof pushCommandLog === 'function') {
    pushCommandLog(`CHANFRAR aplicado — raio ${radius.toFixed(2)} mm`);
  }
  return true;
}
