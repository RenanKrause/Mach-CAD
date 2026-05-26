import { state } from './cad-setup.js';
import { getLayerForShape, applyLayerStyle, isLayerEditable, updateLayersUI, isShapeLayerEditable } from './cad-layers.js';
import { getNearestPointOnSegment, findClosestSelectableShape } from './cad-geometry.js';
import { showEditModal } from './cad-ui.js';
import { commitHistory } from './cad-history.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { pushCommandLog } from './cad-command.js';
import { enablePrecisePicking } from './tool-geometry.js';

function parseDistanceValue(rawValue) {
  if (rawValue === null || rawValue === undefined) return null;
  const parsed = parseFloat(String(rawValue).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export function askOffsetDistance(force = false) {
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

export function buildOffsetLinePoints(shape, clickPos, distance) {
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
  const ny =  dx / length;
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
  if (targetShape && targetShape.getClassName() === 'Line' && isShapeLayerEditable(targetShape)) {
    return targetShape;
  }
  const nearbyShape = findClosestSelectableShape(clickPos, 20);
  if (nearbyShape && nearbyShape.getClassName() === 'Line') return nearbyShape;
  return null;
}

export function applyOffsetFromClick(clickPos, targetShape) {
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

  const clone = source.clone({ points: offsetPoints, listening: true });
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
