import Konva from 'konva';

// Elementos da UI
export const coordsDisplay = document.getElementById('coords-display');
export const toolStatus = document.getElementById('tool-status');
export const measureTooltip = document.getElementById('measure-tooltip');
export const layersList = document.getElementById('layers-list');
export const btnOrtho = document.getElementById('btn-ortho');
export const btnOsnap = document.getElementById('btn-osnap');
export const btnOsnapMenu = document.getElementById('btn-osnap-menu');
export const osnapMenu = document.getElementById('osnap-menu');
export const btnGrid = document.getElementById('btn-grid');
export const btnTheme = document.getElementById('btn-theme');
export const themeLabel = document.getElementById('theme-label');
export const dynamicInputContainer = document.getElementById('dynamic-input-container');
export const dynamicInput = document.getElementById('dynamic-input');
export const dynamicInput2 = document.getElementById('dynamic-input-2');
export const editModal = document.getElementById('edit-modal');
export const editModalTitle = document.getElementById('edit-modal-title');
export const editModalBody = document.getElementById('edit-modal-body');
export const editModalOk = document.getElementById('edit-modal-ok');
export const editModalCancel = document.getElementById('edit-modal-cancel');
export const industrialHeader = document.querySelector('.industrial-header');

// Estado Global
export const state = {
  tool: 'select',
  ortho: false,
  osnap: true,
  osnapModes: {
    endpoint: true,
    midpoint: true,
    center: true,
    geometricCenter: true,
    node: false,
    quadrant: true,
    intersection: true,
    extension: true,
    insertion: false,
    perpendicular: true,
    tangent: false,
    nearest: true,
    apparentIntersection: false,
    parallel: false
  },
  drawing: false,
  startPoint: null,
  tempShape: null,
  tempLine: null,
  clickCount: 0,
  points: [],
  snappingTolerance: 22,
  defaultStrokeWidth: 1.2,
  gridSnap: false,
  gridSize: 24,
  activeLayerId: null,
  layers: [],
  scale: 1,
  theme: document.documentElement.dataset.theme || 'dark',
  offsetDistance: null,
  filletRadius: null,
  filletLine1: null,
  selectedShapes: [],
  trimCuttingShapes: [],
  renamingLayerId: null,
  grips: [],
  history: {
    undoStack: [],
    redoStack: [],
    snapshot: null,
    isRestoring: false,
    maxDepth: 60
  },
  selectionWindow: {
    active: false,
    start: null,
    rect: null,
    mode: 'cross'
  },
  isPanning: false,
  lastPointerPos: { x: 0, y: 0 }
};

// 1. Setup do Konva
export const container = document.getElementById('cad-container');
export const stage = new Konva.Stage({
  container: 'cad-container',
  width: container.clientWidth || window.innerWidth,
  height: container.clientHeight || window.innerHeight,
  draggable: false
});

// Camada de Grid (Fundo)
export const gridLayer = new Konva.Layer({ listening: false });
stage.add(gridLayer);

// Camada de UI (Snaps)
export const uiLayer = new Konva.Layer({ listening: true });
stage.add(uiLayer);

export const snapMarker = new Konva.Shape({
  stroke: getThemeColor('accent'),
  strokeWidth: 2,
  visible: false,
  listening: false,
  sceneFunc: function (context, shape) {
    const type = shape.getAttr('snapType');
    if (!type) return;
    const s = 7 / state.scale;
    context.beginPath();
    if (type === 'endpoint' || type === 'corner' || type === 'grid') {
      context.rect(-s, -s, s * 2, s * 2);
    } else if (type === 'midpoint') {
      context.moveTo(0, -s);
      context.lineTo(s, s);
      context.lineTo(-s, s);
      context.closePath();
    } else if (type === 'center' || type === 'quadrant') {
      context.arc(0, 0, s, 0, Math.PI * 2, false);
    } else if (type === 'intersection') {
      context.moveTo(-s, -s);
      context.lineTo(s, s);
      context.moveTo(s, -s);
      context.lineTo(-s, s);
    } else if (type === 'nearest') {
      context.moveTo(-s, 0);
      context.lineTo(s, 0);
    } else if (type === 'perpendicular') {
      context.rect(-s, -s, s, s);
    } else if (type === 'extension') {
      context.moveTo(-s, 0);
      context.lineTo(s, 0);
      context.moveTo(s * 0.25, -s * 0.65);
      context.lineTo(s, 0);
      context.lineTo(s * 0.25, s * 0.65);
    }
    context.strokeShape(shape);
  }
});
uiLayer.add(snapMarker);

export const snapLabel = new Konva.Text({
  text: '',
  fill: getThemeColor('text'),
  fontFamily: 'IBM Plex Mono',
  fontSize: 10,
  fontStyle: '600',
  visible: false,
  listening: false
});
uiLayer.add(snapLabel);

export function isEditableTarget(target) {
  if (!target) return false;
  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable;
}

export function getThemeColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

export function getThemeMode() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}
