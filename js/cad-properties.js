import { state } from './cad-setup.js';
import { getLayerForShape, applyLayerStyle, isLayerEditable, setShapeLayer, setShapeStroke, getShapeLayerStroke } from './cad-layers.js';
import { summarizeShapeWithCore, shapePointsToCore } from './cad-core-adapter.js';
import { commitHistory } from './cad-history.js';
import { updateGrips } from './cad-grips.js';
const propertiesCount = document.getElementById('properties-count');
const propertiesBody = document.getElementById('properties-body');

function formatNumber(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

function getLineTotalLength(points) {
  if (typeof CadCore !== 'undefined') {
    return CadCore.polylineLength(shapePointsToCore(points));
  }
  let total = 0;
  for (let i = 0; i < points.length - 2; i += 2) {
    total += Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
  }
  return total;
}

function getShapeTypeLabel(shape) {
  const summary = summarizeShapeWithCore(shape);
  if (summary) return summary.typeLabel;

  if (!shape) return '-';
  if (shape.getAttr('isDimension')) return 'COTA';
  const type = shape.getClassName();
  if (type === 'Line') {
    if (shape.tension && shape.tension() > 0) return 'SPLINE';
    return shape.points().length > 4 ? 'POLILINHA' : 'LINHA';
  }
  if (type === 'Rect') return 'RETANGULO';
  if (type === 'Circle') return 'CIRCULO';
  if (type === 'Arc') return 'ARCO';
  return type.toUpperCase();
}

function createPropRow(label, control) {
  const row = document.createElement('div');
  row.className = 'prop-row';

  const labelEl = document.createElement('div');
  labelEl.className = 'prop-label';
  labelEl.textContent = label;

  row.appendChild(labelEl);
  row.appendChild(control);
  propertiesBody.appendChild(row);
  return row;
}

function addPropValue(label, value) {
  const valueEl = document.createElement('div');
  valueEl.className = 'prop-value';
  valueEl.textContent = value;
  createPropRow(label, valueEl);
}

function addPropNumber(label, value, onChange, step = '0.1') {
  const input = document.createElement('input');
  input.type = 'number';
  input.step = step;
  input.value = formatNumber(value);
  input.addEventListener('change', () => {
    const next = parseFloat(input.value);
    if (!Number.isFinite(next)) return;
    onChange(next);
  });
  createPropRow(label, input);
}

function addLayerSelect(label, selectedLayerId, onChange) {
  const select = document.createElement('select');
  state.layers.forEach(layer => {
    const option = document.createElement('option');
    option.value = layer.id;
    option.textContent = layer.name;
    option.disabled = !isLayerEditable(layer);
    select.appendChild(option);
  });
  select.value = selectedLayerId || '';
  select.addEventListener('change', () => onChange(select.value));
  createPropRow(label, select);
}

function addColorControls(shape) {
  const mode = shape.getAttr('colorMode') || 'layer';
  const modeSelect = document.createElement('select');
  [
    ['layer', 'POR CAMADA'],
    ['manual', 'MANUAL']
  ].forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    modeSelect.appendChild(option);
  });
  modeSelect.value = mode;
  modeSelect.addEventListener('change', () => {
    const layer = getLayerForShape(shape);
    if (!layer) return;
    shape.setAttr('colorMode', modeSelect.value);
    if (modeSelect.value === 'manual' && !shape.getAttr('manualStroke')) {
      shape.setAttr('manualStroke', shape.originalStroke || layer.color);
    }
    if (modeSelect.value === 'layer') {
      shape.setAttr('manualStroke', null);
    }
    applyLayerStyle(shape, layer);
    shape.getLayer().batchDraw();
    commitHistory();
    updatePropertiesPanel();
  });
  createPropRow('COR', modeSelect);

  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.value = shape.getAttr('manualStroke') || shape.originalStroke || getLayerForShape(shape)?.color || '#ffffff';
  colorInput.addEventListener('change', () => {
    shape.setAttr('colorMode', 'manual');
    shape.setAttr('manualStroke', colorInput.value);
    shape.originalStroke = colorInput.value;
    setShapeStroke(shape, '#00aaff');
    shape.getLayer().batchDraw();
    commitHistory();
    updatePropertiesPanel();
  });
  createPropRow('VALOR', colorInput);
}

function applyShapeEdit(shape, editFn) {
  editFn();
  const layer = shape.getLayer();
  if (layer) layer.batchDraw();
  if (typeof updateGrips === 'function') updateGrips();
  updatePropertiesPanel();
  commitHistory();
}

function addSingleShapeProperties(shape) {
  const layer = getLayerForShape(shape);
  const summary = summarizeShapeWithCore(shape);
  addPropValue('TIPO', getShapeTypeLabel(shape));
  addLayerSelect('CAMADA', layer?.id, (layerId) => {
    setShapeLayer(shape, layerId);
    commitHistory();
    updatePropertiesPanel();
    if (typeof updateGrips === 'function') updateGrips();
  });
  addColorControls(shape);

  const type = shape.getClassName();
  if (type === 'Line') {
    const pts = shape.points();
    const last = pts.length - 2;
    addPropValue('VERTICES', String(summary?.vertices || pts.length / 2));
    addPropValue('COMPR.', `${formatNumber(summary?.length || getLineTotalLength(pts))} mm`);
    addPropNumber('X1', pts[0], value => applyShapeEdit(shape, () => {
      const next = [...shape.points()];
      next[0] = value;
      shape.points(next);
    }));
    addPropNumber('Y1', pts[1], value => applyShapeEdit(shape, () => {
      const next = [...shape.points()];
      next[1] = value;
      shape.points(next);
    }));
    addPropNumber('X2', pts[last], value => applyShapeEdit(shape, () => {
      const next = [...shape.points()];
      next[last] = value;
      shape.points(next);
    }));
    addPropNumber('Y2', pts[last + 1], value => applyShapeEdit(shape, () => {
      const next = [...shape.points()];
      next[last + 1] = value;
      shape.points(next);
    }));
  } else if (type === 'Rect') {
    addPropValue('AREA', `${formatNumber(summary?.area || Math.abs(shape.width() * shape.height()))} mm2`);
    addPropNumber('X', shape.x(), value => applyShapeEdit(shape, () => shape.x(value)));
    addPropNumber('Y', shape.y(), value => applyShapeEdit(shape, () => shape.y(value)));
    addPropNumber('LARG.', shape.width(), value => applyShapeEdit(shape, () => shape.width(value)));
    addPropNumber('ALT.', shape.height(), value => applyShapeEdit(shape, () => shape.height(value)));
  } else if (type === 'Circle') {
    addPropValue('DIAM.', `${formatNumber(summary?.diameter || shape.radius() * 2)} mm`);
    addPropNumber('CX', shape.x(), value => applyShapeEdit(shape, () => shape.x(value)));
    addPropNumber('CY', shape.y(), value => applyShapeEdit(shape, () => shape.y(value)));
    addPropNumber('RAIO', shape.radius(), value => applyShapeEdit(shape, () => shape.radius(Math.max(0.1, value))));
  } else if (type === 'Arc') {
    addPropNumber('CX', shape.x(), value => applyShapeEdit(shape, () => shape.x(value)));
    addPropNumber('CY', shape.y(), value => applyShapeEdit(shape, () => shape.y(value)));
    addPropNumber('RAIO', shape.outerRadius(), value => applyShapeEdit(shape, () => {
      shape.innerRadius(Math.max(0.1, value));
      shape.outerRadius(Math.max(0.1, value));
    }));
    addPropNumber('ANG.', shape.angle(), value => applyShapeEdit(shape, () => shape.angle(value)));
  }
}

function addMultiShapeProperties() {
  addPropValue('SELECAO', `${state.selectedShapes.length} OBJETOS`);
  addLayerSelect('MOVER', state.activeLayerId, (layerId) => {
    state.selectedShapes.forEach(shape => setShapeLayer(shape, layerId));
    commitHistory();
    updatePropertiesPanel();
    if (typeof updateGrips === 'function') updateGrips();
  });

  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.value = '#ffffff';
  colorInput.addEventListener('change', () => {
    state.selectedShapes.forEach(shape => {
      shape.setAttr('colorMode', 'manual');
      shape.setAttr('manualStroke', colorInput.value);
      shape.originalStroke = colorInput.value;
      setShapeStroke(shape, '#00aaff');
      shape.getLayer()?.batchDraw();
    });
    commitHistory();
    updatePropertiesPanel();
  });
  createPropRow('COR MAN.', colorInput);
}

export function updatePropertiesPanel() {
  if (!propertiesBody || !propertiesCount) return;
  propertiesBody.innerHTML = '';
  propertiesCount.textContent = `${state.selectedShapes.length} SEL`;

  if (state.selectedShapes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'properties-empty';
    empty.textContent = 'Nenhuma entidade selecionada';
    propertiesBody.appendChild(empty);
    return;
  }

  if (state.selectedShapes.length === 1) {
    addSingleShapeProperties(state.selectedShapes[0]);
  } else {
    addMultiShapeProperties();
  }
}
