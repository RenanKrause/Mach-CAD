import { state, uiLayer, getThemeColor } from './cad-setup.js';
import { isShapeLayerEditable } from './cad-layers.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { commitHistory } from './cad-history.js';
export function clearGrips() {
  state.grips.forEach(grip => grip.destroy());
  state.grips = [];
  uiLayer.batchDraw();
}

function getGripSize() {
  return 8 / state.scale;
}

export function makeGrip(x, y, onDragMove, onDragEnd) {
  const size = getGripSize();
  const grip = new Konva.Rect({
    x,
    y,
    width: size,
    height: size,
    offsetX: size / 2,
    offsetY: size / 2,
    fill: getThemeColor('bg'),
    stroke: getThemeColor('accent'),
    strokeWidth: 1 / state.scale,
    draggable: true,
    listening: true
  });

  grip.on('mousedown touchstart', (e) => {
    e.cancelBubble = true;
  });
  grip.on('dragstart', (e) => {
    e.cancelBubble = true;
    document.body.classList.add('cursor-move');
  });
  grip.on('dragmove', (e) => {
    e.cancelBubble = true;
    const pos = grip.position();
    onDragMove(pos);
    updatePropertiesPanel();
  });
  grip.on('dragend', (e) => {
    e.cancelBubble = true;
    document.body.classList.remove('cursor-move');
    onDragEnd?.();
    updateGrips();
    updatePropertiesPanel();
    commitHistory();
  });

  uiLayer.add(grip);
  state.grips.push(grip);
  return grip;
}

function addLineGrips(shape) {
  const pts = shape.points();
  for (let i = 0; i < pts.length; i += 2) {
    makeGrip(pts[i], pts[i + 1], (pos) => {
      const next = [...shape.points()];
      next[i] = pos.x;
      next[i + 1] = pos.y;
      shape.points(next);
      shape.getLayer().batchDraw();
    });
  }
}

function getRectNormalizedBounds(shape) {
  const x1 = shape.x();
  const y1 = shape.y();
  const x2 = shape.x() + shape.width();
  const y2 = shape.y() + shape.height();
  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2)
  };
}

function setRectFromOpposite(shape, opposite, pos) {
  const minX = Math.min(opposite.x, pos.x);
  const minY = Math.min(opposite.y, pos.y);
  const maxX = Math.max(opposite.x, pos.x);
  const maxY = Math.max(opposite.y, pos.y);
  shape.x(minX);
  shape.y(minY);
  shape.width(Math.max(0.1, maxX - minX));
  shape.height(Math.max(0.1, maxY - minY));
}

function addRectGrips(shape) {
  const b = getRectNormalizedBounds(shape);
  const corners = [
    { x: b.minX, y: b.minY, opposite: { x: b.maxX, y: b.maxY } },
    { x: b.maxX, y: b.minY, opposite: { x: b.minX, y: b.maxY } },
    { x: b.maxX, y: b.maxY, opposite: { x: b.minX, y: b.minY } },
    { x: b.minX, y: b.maxY, opposite: { x: b.maxX, y: b.minY } }
  ];

  corners.forEach(corner => {
    makeGrip(corner.x, corner.y, (pos) => {
      setRectFromOpposite(shape, corner.opposite, pos);
      shape.getLayer().batchDraw();
    });
  });
}

function addCircleGrips(shape) {
  const center = { x: shape.x(), y: shape.y() };
  const radius = shape.radius();
  const points = [
    { x: center.x, y: center.y, kind: 'center' },
    { x: center.x + radius, y: center.y, kind: 'radius' },
    { x: center.x - radius, y: center.y, kind: 'radius' },
    { x: center.x, y: center.y - radius, kind: 'radius' },
    { x: center.x, y: center.y + radius, kind: 'radius' }
  ];

  points.forEach(point => {
    makeGrip(point.x, point.y, (pos) => {
      if (point.kind === 'center') {
        shape.x(pos.x);
        shape.y(pos.y);
      } else {
        shape.radius(Math.max(0.1, Math.hypot(pos.x - shape.x(), pos.y - shape.y())));
      }
      shape.getLayer().batchDraw();
    });
  });
}

function addArcGrips(shape) {
  makeGrip(shape.x(), shape.y(), (pos) => {
    shape.x(pos.x);
    shape.y(pos.y);
    shape.getLayer().batchDraw();
  });
  makeGrip(shape.x() + shape.outerRadius(), shape.y(), (pos) => {
    const radius = Math.max(0.1, Math.hypot(pos.x - shape.x(), pos.y - shape.y()));
    shape.innerRadius(radius);
    shape.outerRadius(radius);
    shape.getLayer().batchDraw();
  });
}

export function updateGrips() {
  clearGrips();
  if (state.tool !== 'select' || state.selectedShapes.length !== 1) return;

  const shape = state.selectedShapes[0];
  if (!shape || !isShapeLayerEditable(shape)) return;

  const type = shape.getClassName();
  if (type === 'Line') addLineGrips(shape);
  if (type === 'Rect') addRectGrips(shape);
  if (type === 'Circle') addCircleGrips(shape);
  if (type === 'Arc') addArcGrips(shape);

  uiLayer.moveToTop();
  uiLayer.batchDraw();
}
