import { state, stage, gridLayer, uiLayer, snapMarker, snapLabel } from './cad-setup.js';
import { getActiveLayer, isShapeLayerEditable } from './cad-layers.js';
import { getRelativePointerPosition, updateCoords, getSmartSnapPoint, getSnapLabel, findClosestSelectableShape } from './cad-geometry.js';
import { selectShape, clearSelection, showEditModal } from './cad-ui.js';
import { moveState, cloneShapeData, rotateShape, scaleShape, mirrorShape, copyShape } from './cad-edit.js';
import { commitHistory } from './cad-history.js';
import { updateGrips } from './cad-grips.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { startSelectionWindow, updateSelectionWindow, finishSelectionWindow } from './cad-selection-window.js';
import { handleToolClick, handleToolMove, finishPolyline } from './cad-tools.js';
import { drawGrid } from './cad-viewport.js';
﻿stage.on('mousedown', (e) => {
  if (e.evt.button === 1) { // Middle click -> Pan
    state.isPanning = true;
    stage.container().style.cursor = 'grab';
    return;
  }
  
  if (e.evt.button === 0) { // Left click
    const isShape = e.target !== stage && e.target.parent !== gridLayer && e.target.parent !== uiLayer;

    if (state.tool === 'select') {
      const rawPos = getRelativePointerPosition();
      const nearbyShape = rawPos ? findClosestSelectableShape(rawPos, 18) : null;
      if (nearbyShape) {
        selectShape(nearbyShape, e.evt.shiftKey);
      } else if (isShape) {
        if (isShapeLayerEditable(e.target)) selectShape(e.target, e.evt.shiftKey);
      } else if (rawPos) {
        startSelectionWindow(rawPos);
      }
      return;
    }

    // MOVE: inicia drag
    if (state.tool === 'move') {
      if (state.selectedShapes.length === 0 && isShape) selectShape(e.target);
      if (state.selectedShapes.length > 0) {
        const rawPos = getRelativePointerPosition();
        moveState.dragging = true;
        moveState.startPos = rawPos;
        moveState.originalPositions = state.selectedShapes.map(s => cloneShapeData(s));
        document.body.classList.add('cursor-move');
      }
      return;
    }

    // COPY: clona com offset e seleciona
    if (state.tool === 'copy') {
      if (state.selectedShapes.length === 0 && isShape) selectShape(e.target);
      if (state.selectedShapes.length > 0) {
        const copies = state.selectedShapes.map(s => copyShape(s));
        clearSelection();
        copies.forEach(c => { if (c) selectShape(c, true); });
        const layer = getActiveLayer();
        if (layer) layer.batchDraw();
        commitHistory();
      }
      return;
    }

    // ROTATE: abre modal
    if (state.tool === 'rotate') {
      if (state.selectedShapes.length === 0 && isShape) selectShape(e.target);
      if (state.selectedShapes.length > 0) {
        showEditModal('ROTACIONAR - ANGULO', `
          <div class="edit-modal-row">
            <label>Angulo (Â°)</label>
            <input type="number" id="rot-angle" value="45" step="1">
          </div>
          <div class="edit-modal-row">
            <label>Direcao</label>
            <select id="rot-dir">
              <option value="1">Anti-Horario (+)</option>
              <option value="-1">Horario (-)</option>
            </select>
          </div>
        `, () => {
          const angle = parseFloat(document.getElementById('rot-angle').value) || 0;
          const dir = parseFloat(document.getElementById('rot-dir').value);
          state.selectedShapes.forEach(s => rotateShape(s, angle * dir));
          const touchedLayers = new Set(state.selectedShapes.map(shape => shape.getLayer()).filter(Boolean));
          touchedLayers.forEach(layer => layer.batchDraw());
          updateGrips();
          updatePropertiesPanel();
          commitHistory();
        });
      }
      return;
    }

    // SCALE: abre modal
    if (state.tool === 'scale') {
      if (state.selectedShapes.length === 0 && isShape) selectShape(e.target);
      if (state.selectedShapes.length > 0) {
        showEditModal('ESCALA - FATOR', `
          <div class="edit-modal-row">
            <label>Fator</label>
            <input type="number" id="sca-factor" value="2" step="0.1" min="0.01">
          </div>
        `, () => {
          const factor = parseFloat(document.getElementById('sca-factor').value) || 1;
          state.selectedShapes.forEach(s => scaleShape(s, factor));
          const touchedLayers = new Set(state.selectedShapes.map(shape => shape.getLayer()).filter(Boolean));
          touchedLayers.forEach(layer => layer.batchDraw());
          updateGrips();
          updatePropertiesPanel();
          commitHistory();
        });
      }
      return;
    }

    // MIRROR: abre modal
    if (state.tool === 'mirror') {
      if (state.selectedShapes.length === 0 && isShape) selectShape(e.target);
      if (state.selectedShapes.length > 0) {
        showEditModal('ESPELHAR - EIXO', `
          <div class="edit-modal-row">
            <label>Eixo</label>
            <select id="mir-axis">
              <option value="H">Horizontal (inverter vertical)</option>
              <option value="V">Vertical (inverter horizontal)</option>
            </select>
          </div>
        `, () => {
          const axis = document.getElementById('mir-axis').value;
          state.selectedShapes.forEach(s => mirrorShape(s, axis));
          const touchedLayers = new Set(state.selectedShapes.map(shape => shape.getLayer()).filter(Boolean));
          touchedLayers.forEach(layer => layer.batchDraw());
          updateGrips();
          updatePropertiesPanel();
          commitHistory();
        });
      }
      return;
    }

    const rawPos = getRelativePointerPosition();
    if (!rawPos) return;
    const snapData = getSmartSnapPoint(rawPos);
    
    handleToolClick(snapData.point, e.target);
  }
});

stage.on('mousemove', (e) => {
  state.lastPointerPos = stage.getPointerPosition();
  const rawPos = getRelativePointerPosition();
  if (!rawPos) return;
  const snapData = getSmartSnapPoint(rawPos);
  const pos = snapData.point;
  
  updateCoords(pos);

  // OSNAP Visual
  if (snapData.type) {
    snapMarker.position(pos);
    snapMarker.setAttr('snapType', snapData.type);
    snapLabel.text(getSnapLabel(snapData.type));
    snapLabel.position({ x: pos.x + 10 / state.scale, y: pos.y + 10 / state.scale });
    snapLabel.fontSize(10 / state.scale);
    if (!snapMarker.visible()) snapMarker.show();
    if (!snapLabel.visible()) snapLabel.show();
    uiLayer.batchDraw();
  } else {
    if (snapMarker.visible() || snapLabel.visible()) {
      snapMarker.hide();
      snapLabel.hide();
      uiLayer.batchDraw();
    }
  }

  if (state.isPanning) {
    const dx = e.evt.movementX;
    const dy = e.evt.movementY;
    stage.position({ x: stage.x() + dx, y: stage.y() + dy });
    drawGrid();
    return;
  }

  if (state.tool === 'select' && state.selectionWindow.start) {
    updateSelectionWindow(rawPos);
    return;
  }

  // MOVE drag em tempo real
  if (state.tool === 'move' && moveState.dragging && moveState.startPos) {
    const rawPos = getRelativePointerPosition();
    if (!rawPos) return;
    const dx = rawPos.x - moveState.startPos.x;
    const dy = rawPos.y - moveState.startPos.y;
    // Restaurar posiÃ§Ã£o original e aplicar novo delta
    state.selectedShapes.forEach((shape, i) => {
      const orig = moveState.originalPositions[i];
      if (!orig) return;
      if (orig.type === 'Line') {
        const newPts = orig.points.map((v, j) => j % 2 === 0 ? v + dx : v + dy);
        shape.points(newPts);
      } else {
        shape.x(orig.x + dx);
        shape.y(orig.y + dy);
      }
    });
    const touchedLayers = new Set(state.selectedShapes.map(shape => shape.getLayer()).filter(Boolean));
    touchedLayers.forEach(layer => layer.batchDraw());
    return;
  }

  handleToolMove(pos);
});

stage.on('mouseup', (e) => {
  if (e.evt.button === 1) {
    state.isPanning = false;
    stage.container().style.cursor = 'crosshair';
  }
  if (e.evt.button === 0 && state.tool === 'move' && moveState.dragging) {
    moveState.dragging = false;
    moveState.startPos = null;
    moveState.originalPositions = [];
    document.body.classList.remove('cursor-move');
    updateGrips();
    updatePropertiesPanel();
    commitHistory();
  }
  if (e.evt.button === 0 && state.tool === 'select' && state.selectionWindow.start) {
    const selectedByWindow = finishSelectionWindow(e.evt.shiftKey);
    if (!selectedByWindow && e.target === stage) clearSelection();
  }
});

// Double-click finaliza Polyline e Spline
stage.on('dblclick', () => {
  if (state.drawing && (state.tool === 'polyline' || state.tool === 'spline')) {
    // Remover o Ãºltimo ponto duplicado causado pelo clique duplo
    if (state.points.length >= 4) {
      state.points.splice(-2);
    }
    finishPolyline();
  }
});
