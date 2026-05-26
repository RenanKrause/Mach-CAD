import Konva from 'konva';
import { state, stage, gridLayer, uiLayer, toolStatus, measureTooltip, dynamicInputContainer, dynamicInput, dynamicInput2, isEditableTarget } from './cad-setup.js';
import { getActiveLayer, getActiveLayerObj, getActiveLayerColor, isLayerEditable, applyLayerStyle, getLayerForShape, getDefaultLayerColor, updateLayersUI } from './cad-layers.js';
import { getCadShapes, getRelativePointerPosition, applyOrtho, findClosestSelectableShape } from './cad-geometry.js';
import { selectShape, clearSelection, showEditModal } from './cad-ui.js';
import { applyDelta, createLinearDimension } from './cad-edit.js';
import { commitHistory, undoHistory, redoHistory } from './cad-history.js';
import { updateGrips } from './cad-grips.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { pushCommandLog, deleteSelectedShapes } from './cad-command.js';
import { toggleOrtho, toggleOsnap, toggleGridSnap } from './cad-bindings.js';
import { enablePrecisePicking } from './tool-geometry.js';
import { trimCircleShapeAtClick, trimArcShapeAtClick, trimLineShapeAtClick, convertRectToTrimLine } from './tool-trim.js';
import { tryJoinSelectedShapes, convertShapeToJoinableLine, combineFlatPointChains, normalizeLineClosure } from './tool-join.js';
import { askOffsetDistance, applyOffsetFromClick } from './tool-offset.js';
import { askFilletRadius, handleFilletClick } from './tool-fillet.js';

// ── Desenho: lógica principal das ferramentas ─────────────────────────────────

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
    const width  = parsePositive(separatorMatch[1]);
    const height = parsePositive(separatorMatch[2]);
    if (width && height) return { width, height };
    return null;
  }

  const spaced = text.split(/\s+/).filter(Boolean);
  if (spaced.length === 2) {
    const width  = parsePositive(spaced[0]);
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

function openDynamicInput() {
  dynamicInputContainer.classList.remove('hidden');
  dynamicInputContainer.style.left = (state.lastPointerPos.x + 15) + 'px';
  dynamicInputContainer.style.top  = (state.lastPointerPos.y + 15) + 'px';

  if (state.tool === 'rect' && state.drawing) {
    dynamicInput.placeholder = 'L';
    dynamicInput2.classList.remove('hidden');
    dynamicInput2.placeholder = 'A';
    if (!dynamicInput.value)  dynamicInput.value  = '';
    if (!dynamicInput2.value) dynamicInput2.value = '';
  } else {
    dynamicInput.placeholder = '0.00';
    dynamicInput2.classList.add('hidden');
    dynamicInput2.value = '';
  }
}

function closeDynamicInput() {
  dynamicInputContainer.classList.add('hidden');
  dynamicInput.value  = '';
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
      x: state.startPoint.x + rectSize.width  * signX,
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
    endPos = { x: state.startPoint.x + val, y: state.startPoint.y };
    handleToolClick(endPos);
  }
  return true;
}

export function handleToolClick(pos, targetShape) {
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
        stroke: color, strokeWidth: drawStrokeWidth,
        lineCap: 'butt', lineJoin: 'round',
        layerId: activeLayerObj.id, colorMode: 'layer', listening: false
      });
      layer.add(state.tempShape);
    } else {
      // Finalizar e iniciar próxima linha conectada
      let endPos = applyOrtho(state.startPoint, pos);
      const finishedLine = state.tempShape;
      finishedLine.points([state.startPoint.x, state.startPoint.y, endPos.x, endPos.y]);
      finishedLine.listening(true);
      enablePrecisePicking(finishedLine);
      state.tempShape = null;
      commitHistory();
      state.startPoint = endPos;
      state.tempShape = new Konva.Line({
        points: [endPos.x, endPos.y, endPos.x, endPos.y],
        stroke: color, strokeWidth: drawStrokeWidth,
        lineCap: 'butt', lineJoin: 'round',
        layerId: activeLayerObj.id, colorMode: 'layer', listening: false
      });
      layer.add(state.tempShape);
    }
  }

  else if (state.tool === 'rect') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Rect({
        x: pos.x, y: pos.y, width: 0, height: 0,
        stroke: color, strokeWidth: drawStrokeWidth,
        layerId: activeLayerObj.id, colorMode: 'layer', listening: false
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
        layerId: activeLayerObj.id, colorMode: 'layer', listening: false
      });
      layer.add(state.tempShape);
    } else {
      const radius = Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y);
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
      state.drawing = true;
      state.points = [pos.x, pos.y];
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: color, strokeWidth: drawStrokeWidth,
        lineCap: 'butt', lineJoin: 'round',
        tension: isTensioned ? 0.5 : 0,
        layerId: activeLayerObj.id, colorMode: 'layer', listening: false
      });
      layer.add(state.tempShape);
    } else {
      state.points.push(pos.x, pos.y);
      state.tempShape.points([...state.points, pos.x, pos.y]);
    }
  }

  else if (state.tool === 'arc') {
    // 1º clique: Centro, 2º: Raio/Start, 3º: End Angle
    if (state.clickCount === 0) {
      state.drawing = true;
      state.startPoint = pos;
      state.clickCount = 1;
      state.tempLine = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#888', strokeWidth: 1 / state.scale, dash: [5, 5], listening: false
      });
      layer.add(state.tempLine);
    } else if (state.clickCount === 1) {
      state.clickCount = 2;
      const dx = pos.x - state.startPoint.x;
      const dy = pos.y - state.startPoint.y;
      state.radius = Math.hypot(dx, dy);
      state.startAngle = Math.atan2(dy, dx) * 180 / Math.PI;
      state.tempShape = new Konva.Arc({
        x: state.startPoint.x, y: state.startPoint.y,
        innerRadius: 0, outerRadius: state.radius,
        angle: 0, rotation: state.startAngle,
        stroke: color, strokeWidth: drawStrokeWidth,
        lineCap: 'butt',
        layerId: activeLayerObj.id, colorMode: 'layer'
      });
      layer.add(state.tempShape);
    } else if (state.clickCount === 2) {
      state.drawing = false;
      state.clickCount = 0;
      state.tempShape = null;
      if (state.tempLine) { state.tempLine.destroy(); state.tempLine = null; }
      commitHistory();
    }
  }

  else if (state.tool === 'measure_dist') {
    if (!state.drawing) {
      state.drawing = true;
      state.startPoint = pos;
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4, 4], listening: false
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
      state.startPoint = pos;
      state.clickCount = 1;
      state.tempShape = new Konva.Line({
        points: [pos.x, pos.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4, 4], listening: false
      });
      layer.add(state.tempShape);
      measureTooltip.classList.remove('hidden');
      measureTooltip.textContent = 'Clique para o 1º vetor';
    } else if (state.clickCount === 1) {
      state.clickCount = 2;
      state.tempLine = new Konva.Line({
        points: [state.startPoint.x, state.startPoint.y, pos.x, pos.y],
        stroke: '#ffd700', strokeWidth: 1 / state.scale, dash: [4, 4], listening: false
      });
      layer.add(state.tempLine);
      state.points = [pos];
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

    if (!trimTarget || trimTarget === stage || trimTarget === gridLayer || trimTarget === uiLayer ||
        (trimTarget.getClassName() !== 'Line' && trimTarget.getClassName() !== 'Circle' &&
         trimTarget.getClassName() !== 'Arc'  && trimTarget.getClassName() !== 'Rect')) {
      const nearby = findClosestSelectableShape(clickPos, 20);
      if (nearby && ['Line', 'Circle', 'Arc', 'Rect'].includes(nearby.getClassName())) {
        trimTarget = nearby;
      }
    }

    if (trimTarget && trimTarget.getClassName && trimTarget.getClassName() === 'Rect') {
      const converted = convertRectToTrimLine(trimTarget);
      if (converted) trimTarget = converted;
    }

    const appliedTrim = trimTarget && (
      (trimTarget.getClassName() === 'Line'   && trimLineShapeAtClick(trimTarget, clickPos, trimCutters)) ||
      (trimTarget.getClassName() === 'Circle' && trimCircleShapeAtClick(trimTarget, clickPos, trimCutters)) ||
      (trimTarget.getClassName() === 'Arc'    && trimArcShapeAtClick(trimTarget, clickPos, trimCutters))
    );

    if (appliedTrim) {
      if (trimTarget && trimTarget.getLayer && trimTarget.getLayer()) {
        if (trimTarget.lineCap) trimTarget.lineCap('butt');
      }
      // Redesenha TODAS as camadas visíveis: o trim pode destruir a shape alvo
      // (ex: círculo → arco), tornando trimTarget.getLayer() null. O auto-trim
      // também pode modificar shapes em camadas diferentes.
      state.layers.forEach(l => { if (l.visible && l.konvaLayer) l.konvaLayer.batchDraw(); });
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
    if (targetShape && ['Line', 'Arc', 'Circle'].includes(targetShape.getClassName())) {
      if (state.clickCount === 0) {
        const firstShape = convertShapeToJoinableLine(targetShape);
        if (!firstShape) return;
        state.tempShape = firstShape;
        firstShape.stroke('#ff0000');
        state.clickCount = 1;
      } else {
        const baseShape   = state.tempShape;
        const secondShape = convertShapeToJoinableLine(targetShape);
        if (!baseShape || !secondShape || baseShape === secondShape) {
          if (baseShape) baseShape.stroke(baseShape.originalStroke || color);
          state.clickCount = 0;
          state.tempShape = null;
          return;
        }

        const merged = combineFlatPointChains(baseShape.points(), secondShape.points());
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

  else if (state.tool === 'fillet') {
    const clickPos = getRelativePointerPosition() || pos;
    if (!clickPos) return;
    handleFilletClick(clickPos, targetShape);
  }
}

export function handleToolMove(pos) {
  if (!state.drawing || (!state.tempShape && !(state.tool === 'dim_linear' && state.clickCount === 1))) return;

  if (state.tool === 'line') {
    const endPos = applyOrtho(state.startPoint, pos);
    state.tempShape.points([state.startPoint.x, state.startPoint.y, endPos.x, endPos.y]);
  }

  else if (state.tool === 'polyline' || state.tool === 'spline') {
    state.tempShape.points([...state.points, pos.x, pos.y]);
  }

  else if (state.tool === 'rect') {
    state.tempShape.width(pos.x - state.startPoint.x);
    state.tempShape.height(pos.y - state.startPoint.y);
  }

  else if (state.tool === 'circle') {
    state.tempShape.radius(Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y));
  }

  else if (state.tool === 'arc') {
    if (state.clickCount === 1 && state.tempLine) {
      state.tempLine.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
      state.tempLine.draw();
    } else if (state.clickCount === 2) {
      const dx = pos.x - state.startPoint.x;
      const dy = pos.y - state.startPoint.y;
      let diff = Math.atan2(dy, dx) * 180 / Math.PI - state.startAngle;
      if (diff < 0) diff += 360;
      state.tempShape.angle(diff);
    }
  }

  else if (state.tool === 'measure_dist') {
    state.tempShape.points([state.startPoint.x, state.startPoint.y, pos.x, pos.y]);
    measureTooltip.textContent = `Distancia: ${Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y).toFixed(2)} mm`;
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top  = pointer.y + 'px';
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
      let angle = (Math.atan2(dy2, dx2) - Math.atan2(dy1, dx1)) * 180 / Math.PI;
      if (angle < 0) angle += 360;
      measureTooltip.textContent = `Angulo: ${Math.abs(angle).toFixed(2)}°`;
    }
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top  = pointer.y + 'px';
  }

  else if (state.tool === 'dim_linear') {
    const pointer = stage.getPointerPosition();
    measureTooltip.style.left = pointer.x + 'px';
    measureTooltip.style.top  = pointer.y + 'px';
    if (state.clickCount === 1) {
      measureTooltip.textContent = `COTA ${Math.hypot(pos.x - state.startPoint.x, pos.y - state.startPoint.y).toFixed(2)} mm`;
    } else if (state.clickCount === 2 && state.tempShape) {
      createLinearDimension(state.points[0], state.points[1], pos, getActiveLayer(), getActiveLayerColor(), state.tempShape);
    }
  }

  if (state.tempShape) state.tempShape.draw();
  const activeLayer = getActiveLayer();
  if (activeLayer) activeLayer.batchDraw();
}

// Cancelar desenho com ESC / atalhos de teclado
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

  // Dynamic Input: abre ao digitar número
  const allowDynamicInput = state.drawing || state.tool === 'offset';
  if (allowDynamicInput && (e.key.match(/^[0-9.,-]$/) || e.key === 'Backspace' || e.key === 'Tab')) {
    if (dynamicInputContainer.classList.contains('hidden')) {
      dynamicInput.value  = '';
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
        finishPolyline();
      } else {
        state.drawing = false;
        if (state.tempShape) state.tempShape.destroy();
        if (state.tempLine)  state.tempLine.destroy();
        state.tempShape = null;
        state.tempLine  = null;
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
      // Cancel pending fillet first-line selection
      if (state.tool === 'fillet' && state.filletLine1) {
        const orig = state.filletLine1.shape.getAttr('_filletHighlight');
        if (orig) {
          state.filletLine1.shape.stroke(orig);
          state.filletLine1.shape.setAttr('_filletHighlight', null);
          state.filletLine1.shape.getLayer()?.batchDraw();
        }
        state.filletLine1 = null;
        if (typeof pushCommandLog === 'function') pushCommandLog('CHANFRAR cancelado');
      }
    }
    clearSelection();
    const selectBtn = document.querySelector('.tool-btn[data-tool="select"]');
    if (selectBtn) selectBtn.click();
  }

  if (e.key === 'F8') { e.preventDefault(); toggleOrtho();    }
  if (e.key === 'F3') { e.preventDefault(); toggleOsnap();    }
  if (e.key === 'F9') { e.preventDefault(); toggleGridSnap(); }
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
  } else if (e.key === 'Escape') {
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
  if (state.drawing && (state.tool === 'polyline' || state.tool === 'spline')) {
    finishPolyline();
    return;
  }
  if (state.drawing && state.tool === 'line') {
    state.drawing = false;
    if (state.tempShape) state.tempShape.destroy();
    state.tempShape = null;
  }
});

export function finishPolyline() {
  if (!state.tempShape || state.points.length < 4) {
    if (state.tempShape) state.tempShape.destroy();
    state.tempShape = null;
    state.drawing = false;
    state.points = [];
    return;
  }
  const finishedPolyline = state.tempShape;
  finishedPolyline.points([...state.points]);
  finishedPolyline.listening(true);
  enablePrecisePicking(finishedPolyline);
  state.tempShape = null;
  state.drawing = false;
  state.points = [];
  commitHistory();
}
