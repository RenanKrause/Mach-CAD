import Konva from 'konva';
import { state } from './cad-setup.js';
import { getActiveLayer, applyLayerStyle, getActiveLayerObj } from './cad-layers.js';
﻿// MOVE: clone posÃ§Ãµes originais para usar no drag
export let moveState = {
  dragging: false,
  startPos: null,
  originalPositions: []
};

export function getShapeBoundingCenter(shape) {
  const className = shape.getClassName();
  if (className === 'Circle') return { x: shape.x(), y: shape.y() };
  if (className === 'Rect') return { x: shape.x() + shape.width() / 2, y: shape.y() + shape.height() / 2 };
  if (className === 'Line') {
    const pts = shape.points();
    return { x: (pts[0] + pts[pts.length - 2]) / 2, y: (pts[1] + pts[pts.length - 1]) / 2 };
  }
  return { x: shape.x(), y: shape.y() };
}

export function cloneShapeData(shape) {
  const cls = shape.getClassName();
  if (cls === 'Line') return { type: 'Line', points: [...shape.points()] };
  if (cls === 'Rect') return { type: 'Rect', x: shape.x(), y: shape.y(), width: shape.width(), height: shape.height() };
  if (cls === 'Circle') return { type: 'Circle', x: shape.x(), y: shape.y(), radius: shape.radius() };
  if (cls === 'Arc') return { type: 'Arc', x: shape.x(), y: shape.y() };
  return {};
}

export function applyDelta(shape, dx, dy) {
  const cls = shape.getClassName();
  if (cls === 'Line') {
    const pts = shape.points();
    const newPts = pts.map((v, i) => i % 2 === 0 ? v + dx : v + dy);
    shape.points(newPts);
  } else {
    shape.x(shape.x() + dx);
    shape.y(shape.y() + dy);
  }
}

// ROTATE uma shape em torno do seu centro
export function rotateShape(shape, angleDeg) {
  const rad = angleDeg * Math.PI / 180;
  const cls = shape.getClassName();
  if (cls === 'Line') {
    const pts = shape.points();
    // Calcular centro
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i+1]; }
    cx /= (pts.length / 2); cy /= (pts.length / 2);
    const newPts = [];
    for (let i = 0; i < pts.length; i += 2) {
      const rx = pts[i] - cx, ry = pts[i+1] - cy;
      newPts.push(cx + rx * Math.cos(rad) - ry * Math.sin(rad));
      newPts.push(cy + rx * Math.sin(rad) + ry * Math.cos(rad));
    }
    shape.points(newPts);
  } else {
    shape.rotation((shape.rotation() + angleDeg) % 360);
  }
}

// SCALE uma shape em torno do seu centro
export function scaleShape(shape, factor) {
  if (factor <= 0) return;
  const cls = shape.getClassName();
  if (cls === 'Circle') {
    shape.radius(shape.radius() * factor);
  } else if (cls === 'Line') {
    const pts = shape.points();
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i+1]; }
    cx /= (pts.length / 2); cy /= (pts.length / 2);
    const newPts = pts.map((v, i) => {
      if (i % 2 === 0) return cx + (v - cx) * factor;
      return cy + (v - cy) * factor;
    });
    shape.points(newPts);
  } else {
    const cx = shape.x() + shape.width() / 2;
    const cy = shape.y() + shape.height() / 2;
    const nw = shape.width() * factor;
    const nh = shape.height() * factor;
    shape.x(cx - nw / 2);
    shape.y(cy - nh / 2);
    shape.width(nw);
    shape.height(nh);
  }
}

// MIRROR uma shape
export function mirrorShape(shape, axis) {
  const cls = shape.getClassName();
  if (cls === 'Line') {
    const pts = shape.points();
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i+1]; }
    cx /= (pts.length / 2); cy /= (pts.length / 2);
    const newPts = pts.map((v, i) => {
      if (axis === 'H') return i % 2 === 1 ? cy - (v - cy) : v;
      return i % 2 === 0 ? cx - (v - cx) : v;
    });
    shape.points(newPts);
  } else if (cls === 'Circle') {
    // CÃ­rculo Ã© simÃ©trico, reflete posiÃ§Ã£o
    // Sem relaÃ§Ã£o pois center mirror Ã© no mesmo lugar
  } else {
    if (axis === 'H') {
      shape.scaleY(-shape.scaleY());
    } else {
      shape.scaleX(-shape.scaleX());
    }
  }
}

// COPY: clonar a shape
export function copyShape(shape) {
  const layer = getActiveLayer();
  if (!layer) return null;
  const clone = shape.clone();
  clone.hasSelection = false;
  clone.listening(true);
  if (clone.getClassName() === 'Line') {
    clone.hitStrokeWidth(Math.max(10 / state.scale, clone.strokeWidth() * 5));
  }
  // Offset para ficar visÃ­vel
  applyDelta(clone, 20 / state.scale, 20 / state.scale);
  layer.add(clone);
  applyLayerStyle(clone, getActiveLayerObj());
  return clone;
}

export function createLinearDimension(p1, p2, offsetPoint, layer, color, previewGroup) {
  const group = previewGroup || new Konva.Group({ listening: false });
  group.destroyChildren();
  group.setAttr('isDimension', true);
  group.setAttr('layerId', state.activeLayerId);
  group.setAttr('colorMode', 'layer');

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.001) return group;

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const offset = ((offsetPoint.x - mid.x) * nx + (offsetPoint.y - mid.y) * ny) || 28 / state.scale;
  group.setAttr('dimensionData', {
    p1: { ...p1 },
    p2: { ...p2 },
    offsetPoint: { ...offsetPoint },
    color
  });
  const a = { x: p1.x + nx * offset, y: p1.y + ny * offset };
  const b = { x: p2.x + nx * offset, y: p2.y + ny * offset };
  const text = `${length.toFixed(2)} mm`;
  const common = { stroke: color, strokeWidth: 1 / state.scale, listening: false };

  group.add(new Konva.Line({ points: [p1.x, p1.y, a.x, a.y], ...common }));
  group.add(new Konva.Line({ points: [p2.x, p2.y, b.x, b.y], ...common }));
  group.add(new Konva.Line({ points: [a.x, a.y, b.x, b.y], ...common }));
  group.add(new Konva.Line({ points: [a.x + ux * 7 / state.scale, a.y + uy * 7 / state.scale, a.x, a.y, a.x + ux * 7 / state.scale + nx * 3 / state.scale, a.y + uy * 7 / state.scale + ny * 3 / state.scale], ...common }));
  group.add(new Konva.Line({ points: [b.x - ux * 7 / state.scale, b.y - uy * 7 / state.scale, b.x, b.y, b.x - ux * 7 / state.scale + nx * 3 / state.scale, b.y - uy * 7 / state.scale + ny * 3 / state.scale], ...common }));
  group.add(new Konva.Text({
    x: mid.x + nx * (offset + 9 / state.scale),
    y: mid.y + ny * (offset + 9 / state.scale),
    text,
    fill: color,
    fontFamily: 'IBM Plex Mono',
    fontSize: 12 / state.scale,
    listening: false,
    offsetX: text.length * 3,
    offsetY: 6 / state.scale
  }));

  if (!previewGroup) layer.add(group);
  return group;
}
