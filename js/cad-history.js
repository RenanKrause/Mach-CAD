import Konva from 'konva';
import { state, stage, uiLayer } from './cad-setup.js';
import { applyLayerStyle, syncLayerState, updateLayersUI, getLayerById, isLayerEditable, addLayer, getDefaultLayerColor } from './cad-layers.js';
import { clearSelection } from './cad-ui.js';
import { clearGrips, updateGrips } from './cad-grips.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { updateHistoryButtons, pushCommandLog } from './cad-command.js';
import { enablePrecisePicking } from './tool-geometry.js';
import { createLinearDimension } from './cad-edit.js';

export function getShapeStrokeForStorage(shape) {
  return shape.originalStroke || shape.stroke?.() || shape.getAttr('manualStroke') || '#ffffff';
}

export function serializeShape(shape) {
  const type = shape.getClassName();
  const base = {
    type,
    layerId: shape.getAttr('layerId'),
    stroke: getShapeStrokeForStorage(shape),
    strokeWidth: shape.strokeWidth?.() || 1,
    colorMode: shape.getAttr('colorMode') || 'layer',
    manualStroke: shape.getAttr('manualStroke') || null,
    rotation: shape.rotation?.() || 0
  };

  if (shape.getAttr('isDimension')) {
    return {
      ...base,
      type: 'Dimension',
      dimensionData: shape.getAttr('dimensionData')
    };
  }

  if (type === 'Line') {
    return {
      ...base,
      points: [...shape.points()],
      tension: shape.tension() || 0,
      closed: !!shape.closed?.(),
      lineCap: shape.lineCap?.() || 'butt',
      lineJoin: shape.lineJoin?.() || 'round'
    };
  }

  if (type === 'Rect') {
    return { ...base, x: shape.x(), y: shape.y(), width: shape.width(), height: shape.height() };
  }

  if (type === 'Circle') {
    return { ...base, x: shape.x(), y: shape.y(), radius: shape.radius() };
  }

  if (type === 'Arc') {
    return {
      ...base,
      x: shape.x(),
      y: shape.y(),
      innerRadius: shape.innerRadius(),
      outerRadius: shape.outerRadius(),
      angle: shape.angle(),
      rotation: shape.rotation(),
      lineCap: shape.lineCap?.() || 'butt'
    };
  }

  return null;
}

export function serializeDrawing() {
  return {
    activeLayerId: state.activeLayerId,
    layers: state.layers.map(layer => ({
      id: layer.id,
      name: layer.name,
      color: layer.color,
      visible: layer.visible,
      locked: layer.locked,
      shapes: layer.konvaLayer.getChildren()
        .filter(shape =>
          shape !== state.tempShape &&
          shape !== state.tempLine &&
          shape !== state.selectionWindow.rect
        )
        .map(serializeShape)
        .filter(Boolean)
    }))
  };
}

export function createShapeFromData(data, layerObj) {
  try {
    const common = {
      stroke: data.colorMode === 'manual' && data.manualStroke ? data.manualStroke : data.stroke,
      strokeWidth: data.strokeWidth,
      rotation: data.rotation || 0,
      listening: true
    };
    let shape = null;

    if (data.type === 'Line') {
      shape = new Konva.Line({
        ...common,
        points: data.points,
        tension: data.tension || 0,
        closed: !!data.closed,
        lineCap: data.lineCap || 'butt',
        lineJoin: data.lineJoin || 'round'
      });
      enablePrecisePicking(shape);
    } else if (data.type === 'Rect') {
      shape = new Konva.Rect({ ...common, x: data.x, y: data.y, width: data.width, height: data.height });
    } else if (data.type === 'Circle') {
      shape = new Konva.Circle({ ...common, x: data.x, y: data.y, radius: data.radius });
    } else if (data.type === 'Arc') {
      shape = new Konva.Arc({
        ...common,
        x: data.x,
        y: data.y,
        innerRadius: data.innerRadius,
        outerRadius: data.outerRadius,
        angle: data.angle,
        lineCap: data.lineCap || 'butt'
      });
    } else if (data.type === 'Dimension' && data.dimensionData) {
      const dimension = data.dimensionData;
      const color = dimension.color || data.stroke || layerObj.color;
      shape = createLinearDimension(dimension.p1, dimension.p2, dimension.offsetPoint, layerObj.konvaLayer, color);
    }

    if (!shape) return null;
    shape.setAttr('layerId', layerObj.id);
    shape.setAttr('colorMode', data.colorMode || 'layer');
    if (data.manualStroke) shape.setAttr('manualStroke', data.manualStroke);
    layerObj.konvaLayer.add(shape);
    applyLayerStyle(shape, layerObj);
    return shape;
  } catch (err) {
    console.error('[cad-history] Falha ao criar forma — dado ignorado:', err, data);
    return null;
  }
}

export function restoreDrawing(snapshot) {
  state.history.isRestoring = true;
  try {
    clearSelection();
    if (typeof clearGrips === 'function') clearGrips();

    state.layers.forEach(layer => layer.konvaLayer.destroy());
    state.layers = [];
    state.activeLayerId = snapshot.activeLayerId || null;

    snapshot.layers.forEach(layerData => {
      const kLayer = new Konva.Layer();
      stage.add(kLayer);
      const layerObj = {
        id: layerData.id,
        name: layerData.name,
        color: layerData.color,
        visible: layerData.visible,
        locked: layerData.locked,
        konvaLayer: kLayer
      };
      state.layers.push(layerObj);
      layerData.shapes.forEach(shapeData => createShapeFromData(shapeData, layerObj));
      syncLayerState(layerObj);
    });

    if (!getLayerById(state.activeLayerId)) {
      const next = state.layers.find(isLayerEditable) || state.layers[0];
      state.activeLayerId = next ? next.id : null;
    }

    uiLayer.moveToTop();
    updateLayersUI();
    if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
    if (typeof updateGrips === 'function') updateGrips();
    state.layers.forEach(layer => layer.konvaLayer.batchDraw());
    uiLayer.batchDraw();
  } catch (err) {
    console.error('[cad-history] Falha ao restaurar desenho:', err);
    if (typeof pushCommandLog === 'function') pushCommandLog('Erro ao restaurar estado — desenho pode estar incompleto');
    // Garante ao menos uma camada para não travar a UI
    if (state.layers.length === 0) {
      try {
        addLayer('Camada 1', getDefaultLayerColor());
      } catch (_) { /* ignorar erro secundário */ }
    }
  } finally {
    // sempre libera o flag, mesmo que tenha dado erro
    state.history.isRestoring = false;
  }
}

export function setHistoryBaseline() {
  state.history.undoStack = [];
  state.history.redoStack = [];
  try {
    state.history.snapshot = JSON.stringify(serializeDrawing());
  } catch (err) {
    console.error('[cad-history] Falha ao serializar estado inicial:', err);
    state.history.snapshot = null;
  }
  if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
}

export function commitHistory() {
  if (state.history.isRestoring) return;

  let nextSnapshot;
  try {
    nextSnapshot = JSON.stringify(serializeDrawing());
  } catch (err) {
    console.error('[cad-history] Falha ao serializar estado para histórico:', err);
    return; // não corrompe o stack com dados inválidos
  }

  if (!state.history.snapshot) {
    state.history.snapshot = nextSnapshot;
    if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
    return;
  }
  if (nextSnapshot === state.history.snapshot) return;

  state.history.undoStack.push(state.history.snapshot);
  if (state.history.undoStack.length > state.history.maxDepth) {
    state.history.undoStack.shift();
  }
  state.history.snapshot = nextSnapshot;
  state.history.redoStack = [];
  if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
}

export function undoHistory() {
  if (state.history.undoStack.length === 0) return;

  let current;
  try {
    current = state.history.snapshot || JSON.stringify(serializeDrawing());
  } catch (err) {
    console.error('[cad-history] Falha ao ler snapshot atual para desfazer:', err);
    return;
  }

  const previous = state.history.undoStack.pop();
  state.history.redoStack.push(current);
  state.history.snapshot = previous;

  try {
    restoreDrawing(JSON.parse(previous));
  } catch (err) {
    // JSON.parse falhou (dado corrompido) — reverte o stack
    console.error('[cad-history] Snapshot corrompido, desfazer cancelado:', err);
    state.history.redoStack.pop();
    state.history.undoStack.push(previous);
    state.history.snapshot = current;
    if (typeof pushCommandLog === 'function') pushCommandLog('Erro: histórico corrompido, desfazer cancelado');
    if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
    return;
  }

  if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
  if (typeof pushCommandLog === 'function') pushCommandLog('DESFAZER aplicado');
}

export function redoHistory() {
  if (state.history.redoStack.length === 0) return;

  let current;
  try {
    current = state.history.snapshot || JSON.stringify(serializeDrawing());
  } catch (err) {
    console.error('[cad-history] Falha ao ler snapshot atual para refazer:', err);
    return;
  }

  const next = state.history.redoStack.pop();
  state.history.undoStack.push(current);
  state.history.snapshot = next;

  try {
    restoreDrawing(JSON.parse(next));
  } catch (err) {
    // JSON.parse falhou — reverte o stack
    console.error('[cad-history] Snapshot corrompido, refazer cancelado:', err);
    state.history.undoStack.pop();
    state.history.redoStack.push(next);
    state.history.snapshot = current;
    if (typeof pushCommandLog === 'function') pushCommandLog('Erro: histórico corrompido, refazer cancelado');
    if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
    return;
  }

  if (typeof updateHistoryButtons === 'function') updateHistoryButtons();
  if (typeof pushCommandLog === 'function') pushCommandLog('REFAZER aplicado');
}
