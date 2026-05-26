import Konva from 'konva';
import { state, uiLayer } from './cad-setup.js';
import { getCadShapes, getShapeBounds, boundsInside, boundsIntersects } from './cad-geometry.js';
import { clearSelection, selectShape } from './cad-ui.js';
﻿// 6. Eventos Principais do Stage

export function startSelectionWindow(pos) {
  state.selectionWindow.active = false;
  state.selectionWindow.start = pos;
  state.selectionWindow.mode = 'cross';
  state.selectionWindow.rect = new Konva.Rect({
    x: pos.x,
    y: pos.y,
    width: 0,
    height: 0,
    stroke: '#37B5A0',
    strokeWidth: 1 / state.scale,
    dash: [6 / state.scale, 4 / state.scale],
    fill: 'rgba(55, 181, 160, 0.06)',
    listening: false,
    visible: false
  });
  uiLayer.add(state.selectionWindow.rect);
  uiLayer.batchDraw();
}

export function updateSelectionWindow(pos) {
  if (!state.selectionWindow.start || !state.selectionWindow.rect) return;
  const start = state.selectionWindow.start;
  const dx = pos.x - start.x;
  const dy = pos.y - start.y;
  if (!state.selectionWindow.active && Math.hypot(dx, dy) < 4 / state.scale) return;

  state.selectionWindow.active = true;
  state.selectionWindow.mode = dx >= 0 ? 'inside' : 'cross';
  state.selectionWindow.rect.visible(true);
  state.selectionWindow.rect.position({ x: Math.min(start.x, pos.x), y: Math.min(start.y, pos.y) });
  state.selectionWindow.rect.size({ width: Math.abs(dx), height: Math.abs(dy) });
  state.selectionWindow.rect.dash(state.selectionWindow.mode === 'inside' ? [] : [6 / state.scale, 4 / state.scale]);
  uiLayer.batchDraw();
}

export function finishSelectionWindow(multi = false) {
  const rect = state.selectionWindow.rect;
  const start = state.selectionWindow.start;
  if (!rect || !start) return false;

  const wasActive = state.selectionWindow.active;
  if (wasActive) {
    const box = {
      x1: rect.x(),
      y1: rect.y(),
      x2: rect.x() + rect.width(),
      y2: rect.y() + rect.height()
    };
    if (!multi) clearSelection();
    getCadShapes({ includeLocked: false }).forEach(shape => {
      const bounds = getShapeBounds(shape);
      const hit = state.selectionWindow.mode === 'inside' ? boundsInside(bounds, box) : boundsIntersects(bounds, box);
      if (hit) selectShape(shape, true);
    });
  }

  rect.destroy();
  state.selectionWindow.active = false;
  state.selectionWindow.start = null;
  state.selectionWindow.rect = null;
  uiLayer.batchDraw();
  return wasActive;
}
