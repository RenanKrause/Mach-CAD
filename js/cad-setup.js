// Elementos da UI
const coordsDisplay = document.getElementById('coords-display');
const toolStatus = document.getElementById('tool-status');
const measureTooltip = document.getElementById('measure-tooltip');
const layersList = document.getElementById('layers-list');
const btnOrtho = document.getElementById('btn-ortho');
const btnOsnap = document.getElementById('btn-osnap');
const btnOsnapMenu = document.getElementById('btn-osnap-menu');
const osnapMenu = document.getElementById('osnap-menu');
const btnGrid = document.getElementById('btn-grid');
const btnTheme = document.getElementById('btn-theme');
const themeLabel = document.getElementById('theme-label');
const dynamicInputContainer = document.getElementById('dynamic-input-container');
const dynamicInput = document.getElementById('dynamic-input');
const dynamicInput2 = document.getElementById('dynamic-input-2');
const editModal = document.getElementById('edit-modal');
const editModalTitle = document.getElementById('edit-modal-title');
const editModalBody = document.getElementById('edit-modal-body');
const editModalOk = document.getElementById('edit-modal-ok');
const editModalCancel = document.getElementById('edit-modal-cancel');
const industrialHeader = document.querySelector('.industrial-header');

// Estado Global
const state = {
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
  tempShape: null, // Forma sendo desenhada
  tempLine: null,  // Linha de guia (para arcos/etc)
  clickCount: 0,   // Quantos cliques na ferramenta atual
  points: [],      // Pontos para ferramentas multi-clique
  snappingTolerance: 22,
  defaultStrokeWidth: 1.2,
  gridSnap: false,
  gridSize: 24,
  activeLayerId: null,
  layers: [],
  scale: 1,
  theme: document.documentElement.dataset.theme || 'dark',
  offsetDistance: null,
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
  }
};

// 1. Setup do Konva
const container = document.getElementById('cad-container');
const stage = new Konva.Stage({
  container: 'cad-container',
  width: container.clientWidth || window.innerWidth,
  height: container.clientHeight || window.innerHeight,
  draggable: false // O Pan serÃ¡ tratado no clique do meio
});

// Camada de Grid (Fundo)
const gridLayer = new Konva.Layer({ listening: false });
stage.add(gridLayer);

// Camada de UI (Snaps)
const uiLayer = new Konva.Layer({ listening: true });
stage.add(uiLayer);

const snapMarker = new Konva.Shape({
  stroke: getThemeColor('accent'),
  strokeWidth: 2,
  visible: false,
  listening: false,
  sceneFunc: function (context, shape) {
    const type = shape.getAttr('snapType');
    if (!type) return;
    const s = 7 / state.scale; // Tamanho visual fixo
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

const snapLabel = new Konva.Text({
  text: '',
  fill: getThemeColor('text'),
  fontFamily: 'IBM Plex Mono',
  fontSize: 10,
  fontStyle: '600',
  visible: false,
  listening: false
});
uiLayer.add(snapLabel);

function isEditableTarget(target) {
  if (!target) return false;
  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable;
}

function getThemeColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

function getThemeMode() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

