import Konva from 'konva';
import { state, stage, uiLayer, layersList } from './cad-setup.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { updateGrips } from './cad-grips.js';
import { commitHistory } from './cad-history.js';

// 2. Gerenciamento de Camadas (Layers)
export function addLayer(name, color) {
  const kLayer = new Konva.Layer();
  stage.add(kLayer);
  uiLayer.moveToTop();
  
  const layerId = 'layer_' + Date.now();
  const layerObj = { id: layerId, name, color: color || getDefaultLayerColor(), visible: true, locked: false, konvaLayer: kLayer };
  state.layers.push(layerObj);
  
  if (!state.activeLayerId) {
    state.activeLayerId = layerId;
  }
  
  updateLayersUI();
  return layerObj;
}

export function getActiveLayer() {
  const layer = state.layers.find(l => l.id === state.activeLayerId);
  return layer ? layer.konvaLayer : null;
}

export function getActiveLayerColor() {
  const layer = state.layers.find(l => l.id === state.activeLayerId);
  return layer ? layer.color : '#ffffff';
}

export function getActiveLayerObj() {
  return getLayerById(state.activeLayerId);
}

export function getLayerById(layerId) {
  return state.layers.find(l => l.id === layerId);
}

export function isLayerEditable(layer) {
  return !!layer && layer.visible && !layer.locked;
}

export function getLayerForShape(shape) {
  return getLayerById(shape.getAttr('layerId')) || state.layers.find(layer => layer.konvaLayer === shape.getLayer());
}

export function getDefaultLayerColor() {
  const acadPalette = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff'];
  const index = Math.max(0, state.layers.length) % acadPalette.length;
  return acadPalette[index];
}

export function isShapeLayerEditable(shape) {
  return isLayerEditable(getLayerForShape(shape));
}

export function getShapeLayerStroke(shape, layer) {
  if (shape.getAttr('colorMode') === 'manual' && shape.getAttr('manualStroke')) {
    return shape.getAttr('manualStroke');
  }
  return layer.color;
}

export function setShapeStroke(shape, color) {
  if (!shape) return;
  if (shape.getAttr('isDimension') && shape.getChildren) {
    shape.getChildren().forEach(child => {
      if (child.stroke) child.stroke(color);
      if (child.fill && child.getClassName() === 'Text') child.fill(color);
    });
    const data = shape.getAttr('dimensionData');
    if (data) shape.setAttr('dimensionData', { ...data, color });
    return;
  }
  if (shape.stroke) shape.stroke(color);
}

export function applyLayerStyle(shape, layer) {
  if (!shape || !layer) return;
  shape.setAttr('layerId', layer.id);
  const strokeColor = getShapeLayerStroke(shape, layer);

  if (shape.hasSelection) {
    shape.originalStroke = strokeColor;
    setShapeStroke(shape, '#00aaff');
  } else {
    setShapeStroke(shape, strokeColor);
  }
}

export function setShapeLayer(shape, layerId) {
  const targetLayer = getLayerById(layerId);
  if (!shape || !isLayerEditable(targetLayer) || shape === state.tempShape || shape === state.tempLine) return;

  const currentLayer = shape.getLayer();
  shape.moveTo(targetLayer.konvaLayer);
  applyLayerStyle(shape, targetLayer);

  if (currentLayer) currentLayer.batchDraw();
  targetLayer.konvaLayer.batchDraw();
}

export function moveSelectedToLayer(layerId) {
  if (state.selectedShapes.length === 0) return;
  state.selectedShapes.forEach(shape => setShapeLayer(shape, layerId));
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof updateGrips === 'function') updateGrips();
  if (typeof commitHistory === 'function') commitHistory();
}

export function setActiveLayer(layerId) {
  const layer = getLayerById(layerId);
  if (!isLayerEditable(layer)) return;
  state.activeLayerId = layerId;
  updateLayersUI();
}

export function syncLayerState(layer) {
  layer.konvaLayer.visible(layer.visible);
  layer.konvaLayer.listening(layer.visible && !layer.locked);
  if (!isLayerEditable(layer) && layer.id === state.activeLayerId) {
    const next = state.layers.find(isLayerEditable);
    state.activeLayerId = next ? next.id : null;
  }
  state.selectedShapes = state.selectedShapes.filter(shape => {
    if (getLayerForShape(shape) !== layer) return true;
    if (!shape.hasSelection) return true;
    shape.stroke(shape.originalStroke);
    shape.hasSelection = false;
    return false;
  });
  layer.konvaLayer.batchDraw();
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof updateGrips === 'function') updateGrips();
}

export function renameLayer(layer) {
  state.renamingLayerId = layer.id;
  updateLayersUI();
}

export function commitLayerRename(layer, nextName) {
  const cleaned = (nextName || '').trim();
  if (cleaned) {
    layer.name = cleaned.slice(0, 24);
  }
  state.renamingLayerId = null;
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof commitHistory === 'function') commitHistory();
}

export function cancelLayerRename() {
  state.renamingLayerId = null;
  updateLayersUI();
}

export function deleteLayer(layer) {
  if (state.layers.length <= 1) return;
  if (layer.konvaLayer.getChildren().length > 0 && !window.confirm('Excluir camada e todas as entidades?')) return;

  state.selectedShapes = state.selectedShapes.filter(shape => getLayerForShape(shape) !== layer);
  layer.konvaLayer.destroy();
  state.layers = state.layers.filter(l => l.id !== layer.id);

  if (state.activeLayerId === layer.id) {
    const next = state.layers.find(isLayerEditable) || state.layers[0];
    state.activeLayerId = next ? next.id : null;
  }
  if (state.renamingLayerId === layer.id) {
    state.renamingLayerId = null;
  }
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof updateGrips === 'function') updateGrips();
  if (typeof commitHistory === 'function') commitHistory();
}

export function updateLayersUI() {
  layersList.innerHTML = '';
  state.layers.forEach(layer => {
    const li = document.createElement('li');
    li.className = `layer-item ${layer.id === state.activeLayerId ? 'active' : ''} ${layer.locked ? 'locked' : ''} ${!layer.visible ? 'hidden-layer' : ''}`;
    
    const colorPicker = document.createElement('input');
    colorPicker.type = 'color';
    colorPicker.className = 'layer-color';
    colorPicker.value = layer.color;
    colorPicker.disabled = layer.locked;
    colorPicker.addEventListener('change', (e) => {
      layer.color = e.target.value;
      layer.konvaLayer.getChildren().forEach(shape => applyLayerStyle(shape, layer));
      layer.konvaLayer.batchDraw();
      if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
      if (typeof commitHistory === 'function') commitHistory();
    });
    
    const activeMark = document.createElement('span');
    activeMark.className = 'layer-active-mark';
    activeMark.textContent = layer.id === state.activeLayerId ? '*' : '-';

    const isRenaming = state.renamingLayerId === layer.id;
    let nameControl;
    if (isRenaming) {
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'layer-name-input';
      nameInput.value = layer.name;
      nameInput.maxLength = 24;
      nameInput.title = 'Digite o nome da camada';
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitLayerRename(layer, nameInput.value);
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelLayerRename();
        }
      });
      nameInput.addEventListener('blur', () => {
        if (state.renamingLayerId === layer.id) {
          commitLayerRename(layer, nameInput.value);
        }
      });
      nameControl = nameInput;
    } else {
      const nameSpan = document.createElement('span');
      nameSpan.className = 'layer-name';
      nameSpan.textContent = layer.name;
      nameSpan.title = layer.name;
      nameSpan.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        renameLayer(layer);
      });
      nameControl = nameSpan;
    }

    const visibilityBtn = document.createElement('button');
    visibilityBtn.type = 'button';
    visibilityBtn.className = 'layer-mini-btn';
    visibilityBtn.textContent = layer.visible ? 'LIG' : 'DES';
    visibilityBtn.title = 'Mostrar/Ocultar camada';
    visibilityBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      layer.visible = !layer.visible;
      syncLayerState(layer);
      if (typeof commitHistory === 'function') commitHistory();
    });

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'layer-mini-btn';
    lockBtn.textContent = layer.locked ? 'BLOQ' : 'LIVR';
    lockBtn.title = 'Bloquear/Desbloquear camada';
    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      layer.locked = !layer.locked;
      syncLayerState(layer);
      if (typeof commitHistory === 'function') commitHistory();
    });

    const assignBtn = document.createElement('button');
    assignBtn.type = 'button';
    assignBtn.className = 'layer-assign-btn';
    assignBtn.textContent = 'DEF';
    assignBtn.title = 'Mover seleção para esta camada';
    assignBtn.disabled = state.selectedShapes.length === 0 || !isLayerEditable(layer);
    assignBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      moveSelectedToLayer(layer.id);
    });

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'layer-mini-btn';
    renameBtn.textContent = 'REN';
    renameBtn.title = 'Renomear camada';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      renameLayer(layer);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'layer-mini-btn';
    deleteBtn.textContent = 'EXC';
    deleteBtn.title = 'Excluir camada';
    deleteBtn.disabled = state.layers.length <= 1;
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteLayer(layer);
    });
    
    li.appendChild(colorPicker);
    li.appendChild(activeMark);
    li.appendChild(nameControl);
    li.appendChild(visibilityBtn);
    li.appendChild(lockBtn);
    li.appendChild(assignBtn);
    li.appendChild(renameBtn);
    li.appendChild(deleteBtn);
    
    li.addEventListener('click', (e) => {
      if(e.target === li || e.target === nameControl || e.target === activeMark) {
        setActiveLayer(layer.id);
      }
    });
    li.addEventListener('dblclick', (e) => {
      if (e.target === li || e.target === nameControl || e.target === activeMark) {
        renameLayer(layer);
      }
    });
    
    layersList.appendChild(li);

    if (isRenaming) {
      setTimeout(() => {
        nameControl.focus();
        nameControl.select();
      }, 0);
    }
  });
}

document.getElementById('add-layer-btn').addEventListener('click', () => {
  const layer = addLayer(`Camada ${state.layers.length + 1}`, getDefaultLayerColor());
  setActiveLayer(layer.id);
  if (typeof commitHistory === 'function') commitHistory();
});

