import { state, getThemeMode } from './cad-setup.js';
import { CadCore } from '../dist/cad-core/cad-core.js';
import { addLayer, setActiveLayer, getDefaultLayerColor, updateLayersUI } from './cad-layers.js';
import { undoHistory, redoHistory, serializeDrawing, commitHistory } from './cad-history.js';
import { clearSelection } from './cad-ui.js';
import { clearGrips, updateGrips } from './cad-grips.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { toggleOrtho, toggleOsnap, toggleGridSnap, applyTheme, toggleTheme } from './cad-bindings.js';
import { askOffsetDistance } from './tool-offset.js';
const commandInput = document.getElementById('command-input');
const commandLog = document.getElementById('command-log');
const undoBtn = document.getElementById('undo-btn');
const redoBtn = document.getElementById('redo-btn');
const exportDxfBtn = document.getElementById('export-dxf-btn');
const exportDxfNavBtn = document.getElementById('export-dxf-nav-btn');

export function normalizeCommand(value) {
  if (typeof CadCore !== 'undefined') {
    return CadCore.normalizeCommand(value);
  }
  return value
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '');
}

export function pushCommandLog(message) {
  if (!commandLog) return;
  const line = document.createElement('div');
  line.textContent = message;
  commandLog.appendChild(line);
  while (commandLog.children.length > 4) {
    commandLog.removeChild(commandLog.firstChild);
  }
}

export function activateToolByCommand(tool, label) {
  const button = document.querySelector(`.tool-btn[data-tool="${tool}"]`);
  if (!button) return false;
  button.click();
  pushCommandLog(`COMANDO ${label}`);
  return true;
}

export function updateHistoryButtons() {
  if (undoBtn) undoBtn.disabled = state.history.undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = state.history.redoStack.length === 0;
}

export function deleteSelectedShapes() {
  if (state.selectedShapes.length === 0) return false;
  const touchedLayers = new Set(state.selectedShapes.map(shape => shape.getLayer()).filter(Boolean));
  clearGrips();
  state.selectedShapes.forEach(shape => shape.destroy());
  state.selectedShapes = [];
  touchedLayers.forEach(layer => layer.batchDraw());
  updateLayersUI();
  updatePropertiesPanel();
  commitHistory();
  return true;
}

export function addCommandLayer() {
  const layer = addLayer(`Camada ${state.layers.length + 1}`, getDefaultLayerColor());
  setActiveLayer(layer.id);
  commitHistory();
  pushCommandLog('CAMADA criada');
}

function dxfEscapeText(value) {
  return String(value || '').replace(/\r?\n/g, ' ').trim();
}

function dxfSafeLayerName(value, fallback = '0') {
  const text = dxfEscapeText(value);
  const cleaned = text
    .replace(/[<>\/\\":;?*|=]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[^\w\-$]/g, '_')
    .slice(0, 31);
  return cleaned || fallback;
}

function dxfNumber(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(fallback);
  return Number(n.toFixed(6)).toString();
}

function toDxfColorNumber(hex) {
  if (!hex || typeof hex !== 'string') return 7;
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return 7;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  if ([r, g, b].some(v => Number.isNaN(v))) return 7;
  const aciPalette = [
    { code: 1, rgb: [255, 0, 0] },      // vermelho
    { code: 2, rgb: [255, 255, 0] },    // amarelo
    { code: 3, rgb: [0, 255, 0] },      // verde
    { code: 4, rgb: [0, 255, 255] },    // ciano
    { code: 5, rgb: [0, 0, 255] },      // azul
    { code: 6, rgb: [255, 0, 255] },    // magenta
    { code: 7, rgb: [255, 255, 255] }   // branco/preto (depende do tema)
  ];
  let best = 7;
  let bestDist = Infinity;
  aciPalette.forEach(item => {
    const dr = r - item.rgb[0];
    const dg = g - item.rgb[1];
    const db = b - item.rgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = item.code;
    }
  });
  return best;
}

function dxfAddLine(out, layerName, color, x1, y1, x2, y2) {
  out.push(
    '0', 'LINE',
    '8', dxfSafeLayerName(layerName),
    '62', String(color),
    '10', dxfNumber(x1), '20', dxfNumber(y1), '30', '0',
    '11', dxfNumber(x2), '21', dxfNumber(y2), '31', '0'
  );
}

function dxfAddCircle(out, layerName, color, cx, cy, radius) {
  out.push(
    '0', 'CIRCLE',
    '8', dxfSafeLayerName(layerName),
    '62', String(color),
    '10', dxfNumber(cx), '20', dxfNumber(cy), '30', '0',
    '40', dxfNumber(radius, 1)
  );
}

function dxfAddArc(out, layerName, color, cx, cy, radius, startAngle, endAngle) {
  out.push(
    '0', 'ARC',
    '8', dxfSafeLayerName(layerName),
    '62', String(color),
    '10', dxfNumber(cx), '20', dxfNumber(cy), '30', '0',
    '40', dxfNumber(radius, 1),
    '50', dxfNumber(startAngle),
    '51', dxfNumber(endAngle)
  );
}

// POLYLINE/VERTEX/SEQEND — compatível com AC1009 (R12) e todas as versões posteriores.
// LWPOLYLINE só existe a partir do AC1015 (R2000) e causa erros no R12.
function dxfAddPolylineR12(out, layerName, color, vertices, closed = false) {
  if (!Array.isArray(vertices) || vertices.length < 2) return;
  const lName = dxfSafeLayerName(layerName);
  out.push(
    '0', 'POLYLINE',
    '8', lName,
    '62', String(color),
    '66', '1',              // flag: vertices seguem
    '70', closed ? '1' : '0',
    '10', '0.0', '20', '0.0', '30', '0.0'
  );
  vertices.forEach(pt => {
    out.push(
      '0', 'VERTEX',
      '8', lName,
      '10', dxfNumber(pt.x), '20', dxfNumber(pt.y), '30', '0.0'
    );
  });
  out.push('0', 'SEQEND', '8', lName);
}

function areDxfPointsClose(a, b, tolerance = 0.01) {
  if (!a || !b) return false;
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
}

async function saveDxfBlob(blob, filename) {
  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'Arquivo DXF',
            accept: {
              'application/dxf': ['.dxf'],
              'application/octet-stream': ['.dxf'],
              'text/plain': ['.dxf']
            }
          }
        ]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { saved: true, method: 'picker' };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return { saved: false, cancelled: true };
      }
      console.warn('Falha ao salvar via picker, usando download comum.', error);
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return { saved: true, method: 'download' };
}

export async function exportDrawingAsDxf() {
  try {
    return await _exportDrawingAsDxfImpl();
  } catch (err) {
    console.error('[cad-command] Falha inesperada ao exportar DXF:', err);
    pushCommandLog('Erro inesperado ao exportar DXF');
    return false;
  }
}

async function _exportDrawingAsDxfImpl() {
  if (!Array.isArray(state.layers) || state.layers.length === 0) {
    pushCommandLog('DXF sem camadas para exportar');
    return false;
  }

  // ── 1. Coletar entidades e calcular extents ──────────────────────────────
  const entities = [];
  let entityCount = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  function expandBounds(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  // Konva Y cresce para baixo; DXF Y cresce para cima. Invertemos.
  function dy(y) { return -y; }

  state.layers.forEach(layer => {
    if (!layer.visible) return;
    const layerName = dxfSafeLayerName(layer.name || layer.id || '0');
    const layerColor = toDxfColorNumber(layer.color);

    layer.konvaLayer.getChildren().forEach(shape => {
      if (!shape || shape === state.tempShape || shape === state.tempLine || shape === state.selectionWindow.rect) return;
      if (shape.getAttr && shape.getAttr('isDimension')) return;
      try {
      const manual = shape.getAttr && shape.getAttr('manualStroke');
      const color = manual ? toDxfColorNumber(manual) : layerColor;
      const cls = shape.getClassName ? shape.getClassName() : '';

      if (cls === 'Line') {
        const pts = shape.points ? shape.points() : [];
        if (pts.length < 4) return;

        const verts = [];
        for (let i = 0; i < pts.length; i += 2) {
          if (![pts[i], pts[i + 1]].every(Number.isFinite)) return;
          const vx = pts[i], vy = dy(pts[i + 1]);
          verts.push({ x: vx, y: vy });
          expandBounds(vx, vy);
        }

        let closed = !!(shape.closed && shape.closed());
        if (!closed && verts.length >= 3 && areDxfPointsClose(verts[0], verts[verts.length - 1])) {
          closed = true;
          verts.pop();
        }

        if (verts.length === 2) {
          dxfAddLine(entities, layerName, color, verts[0].x, verts[0].y, verts[1].x, verts[1].y);
          entityCount += 1;
        } else if (verts.length >= 3) {
          dxfAddPolylineR12(entities, layerName, color, verts, closed);
          entityCount += 1;
        }

      } else if (cls === 'Rect') {
        const rx1 = shape.x(),          ry1 = dy(shape.y());
        const rx2 = rx1 + shape.width(), ry2 = dy(shape.y() + shape.height());
        if (![rx1, ry1, rx2, ry2].every(Number.isFinite)) return;
        expandBounds(rx1, ry1); expandBounds(rx2, ry2);
        dxfAddPolylineR12(entities, layerName, color,
          [{ x: rx1, y: ry1 }, { x: rx2, y: ry1 }, { x: rx2, y: ry2 }, { x: rx1, y: ry2 }], true);
        entityCount += 1;

      } else if (cls === 'Circle') {
        const cx = shape.x(), cy = dy(shape.y()), r = shape.radius();
        if (![cx, cy, r].every(Number.isFinite) || r <= 0) return;
        expandBounds(cx - r, cy - r); expandBounds(cx + r, cy + r);
        dxfAddCircle(entities, layerName, color, cx, cy, r);
        entityCount += 1;

      } else if (cls === 'Arc') {
        // Konva: rotation = início em graus CW (0 = direita), angle = varredura CW.
        // DXF: start/end em graus CCW, Y crescendo para cima.
        // Com inversão de Y: graus CW viram CCW e os extremos trocam de posição.
        const kStart = ((shape.rotation ? shape.rotation() : 0) % 360 + 360) % 360;
        const sweep  = Math.max(0, Math.abs(shape.angle ? shape.angle() : 0));
        if (sweep <= 0.01) return;
        const kEnd   = (kStart + sweep) % 360;
        const radius = shape.outerRadius ? shape.outerRadius() : shape.radius();
        const cx = shape.x(), cy = dy(shape.y());
        if (![cx, cy, radius].every(Number.isFinite) || radius <= 0) return;

        const dxfStart = (360 - kEnd   + 360) % 360;
        const dxfEnd   = (360 - kStart + 360) % 360;

        expandBounds(cx - radius, cy - radius); expandBounds(cx + radius, cy + radius);
        dxfAddArc(entities, layerName, color, cx, cy, radius, dxfStart, dxfEnd);
        entityCount += 1;
      }
      } catch (shapeErr) {
        console.warn('[cad-command] DXF: forma ignorada por erro:', shapeErr);
      }
    });
  });

  if (entityCount === 0) {
    pushCommandLog('DXF sem entidades para exportar');
    return false;
  }

  // ── 2. Extents com margem de 5% ─────────────────────────────────────────
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 100; }
  const mx = Math.max(5, (maxX - minX) * 0.05);
  const my = Math.max(5, (maxY - minY) * 0.05);
  minX -= mx; minY -= my; maxX += mx; maxY += my;

  // ── 3. DXF AC1009 (AutoCAD R12) ─────────────────────────────────────────
  // Formato mínimo e universal: HEADER + TABLES + ENTITIES.
  // AC1009 não exige BLOCKS, CLASSES ou OBJECTS → sem erros de parsing.
  // POLYLINE/VERTEX/SEQEND substitui LWPOLYLINE (que só existe desde R2000).
  const out = [];

  // HEADER — apenas o essencial para AutoCAD abrir no zoom correto
  out.push('0', 'SECTION', '2', 'HEADER');
  out.push('9', '$ACADVER', '1', 'AC1009');
  out.push('9', '$INSBASE', '10', '0.0', '20', '0.0', '30', '0.0');
  out.push('9', '$EXTMIN',  '10', dxfNumber(minX), '20', dxfNumber(minY), '30', '0.0');
  out.push('9', '$EXTMAX',  '10', dxfNumber(maxX), '20', dxfNumber(maxY), '30', '0.0');
  out.push('0', 'ENDSEC');

  // TABLES
  out.push('0', 'SECTION', '2', 'TABLES');

  // LTYPE
  out.push('0', 'TABLE', '2', 'LTYPE', '70', '1');
  out.push('0', 'LTYPE', '2', 'CONTINUOUS', '70', '0',
           '3', 'Solid line', '72', '65', '73', '0', '40', '0.0');
  out.push('0', 'ENDTAB');

  // LAYER — uma entrada por camada visível
  const visLayers = state.layers.filter(l => l.visible);
  const layerDefs = visLayers.length > 0 ? visLayers : [{ name: '0', id: '0', color: '#ffffff' }];
  out.push('0', 'TABLE', '2', 'LAYER', '70', String(layerDefs.length));
  layerDefs.forEach(l => {
    out.push('0', 'LAYER',
      '2', dxfSafeLayerName(l.name || l.id || '0'),
      '70', '0',
      '62', String(toDxfColorNumber(l.color)),
      '6', 'CONTINUOUS');
  });
  out.push('0', 'ENDTAB');

  // VPORT — define a vista inicial (*ACTIVE) para AutoCAD abrir com Zoom Extents
  {
    const vcx = (minX + maxX) / 2;
    const vcy = (minY + maxY) / 2;
    const vw  = Math.max(maxX - minX, 1);
    const vh  = Math.max(maxY - minY, 1);
    // AutoCAD usa view height + aspect ratio para reconstruir a janela.
    // Usamos as dimensões reais do desenho; AutoCAD ajustará ao monitor.
    const vAspect = vw / vh;
    out.push('0', 'TABLE', '2', 'VPORT', '70', '1');
    out.push(
      '0',  'VPORT',
      '2',  '*ACTIVE',
      '70', '0',
      '10', '0.0',            '20', '0.0',            // canto inf-esq da viewport (normalizado)
      '11', '1.0',            '21', '1.0',            // canto sup-dir da viewport (normalizado)
      '12', dxfNumber(vcx),   '22', dxfNumber(vcy),   // centro da vista em coords do desenho
      '13', '0.0',            '23', '0.0',            // snap base
      '14', '1.0',            '24', '1.0',            // snap spacing
      '15', '1.0',            '25', '1.0',            // grid spacing
      '16', '0.0', '26', '0.0', '36', '1.0',         // direção da vista (planta = Z+)
      '17', '0.0', '27', '0.0', '37', '0.0',         // ponto alvo da vista
      '40', dxfNumber(vh),                            // altura da vista em unidades do desenho
      '41', dxfNumber(vAspect),                       // razão de aspecto (largura/altura)
      '42', '50.0',                                   // comprimento da lente
      '43', '0.0',                                    // front clip
      '44', '0.0',                                    // back clip
      '50', '0.0',                                    // ângulo do snap
      '51', '0.0',                                    // twist da vista
      '71', '0',
      '72', '1000',
      '73', '1',
      '74', '1',
      '75', '0',
      '76', '0',
      '77', '0',
      '78', '0'
    );
    out.push('0', 'ENDTAB');
  }

  out.push('0', 'ENDSEC');

  // ENTITIES
  out.push('0', 'SECTION', '2', 'ENTITIES');
  out.push(...entities);
  out.push('0', 'ENDSEC');

  out.push('0', 'EOF');

  // ── 4. Salvar ────────────────────────────────────────────────────────────
  const content = out.join('\r\n') + '\r\n';
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `cut-flow-cad-${timestamp}.dxf`;
  const result = await saveDxfBlob(blob, filename);
  if (!result.saved) {
    if (result.cancelled) { pushCommandLog('DXF cancelado'); return false; }
    pushCommandLog('Falha ao exportar DXF');
    return false;
  }
  pushCommandLog(`DXF exportado (${entityCount} entidades)`);
  return true;
}

export function runCadCommand(rawCommand) {
  const rawText = (rawCommand || '').trim();
  if (!rawText) return;

  const commandParts = rawText.split(/\s+/);
  const primaryCommand = normalizeCommand(commandParts[0] || '');
  if ((primaryCommand === 'OFFSET' || primaryCommand === 'OFF' || primaryCommand === 'AFASTAR') && commandParts.length >= 2) {
    const distance = parseFloat(commandParts.slice(1).join('').replace(',', '.'));
    if (Number.isFinite(distance) && distance > 0) {
      state.offsetDistance = distance;
      activateToolByCommand('offset', 'AFASTAR');
      pushCommandLog(`AFASTAR distancia ${distance.toFixed(2)} mm`);
      return;
    }
    pushCommandLog('AFASTAR distancia invalida');
    return;
  }

  const command = normalizeCommand(rawText);
  if (!command) return;

  if (typeof CadCore !== 'undefined') {
    const definition = CadCore.resolveToolCommand(command);
    if (definition) {
      activateToolByCommand(definition.tool, definition.label);
      return;
    }
  }

  const toolCommands = {
    SEL: ['select', 'SELECIONAR'],
    SELECIONAR: ['select', 'SELECIONAR'],
    LIN: ['line', 'LINHA'],
    L: ['line', 'LINHA'],
    LINHA: ['line', 'LINHA']
  };

  if (toolCommands[command]) {
    const [tool, label] = toolCommands[command];
    activateToolByCommand(tool, label);
    return;
  }

  if (command === 'ORTO' || command === 'F8') {
    toggleOrtho();
    pushCommandLog(`ORTO ${state.ortho ? 'LIGADO' : 'DESLIGADO'}`);
    return;
  }
  if (command === 'SNAP' || command === 'OSNAP' || command === 'F3') {
    toggleOsnap();
    pushCommandLog(`SNAP ${state.osnap ? 'LIGADO' : 'DESLIGADO'}`);
    return;
  }
  if (command === 'GRADE' || command === 'GRID' || command === 'F9') {
    toggleGridSnap();
    pushCommandLog(`GRADE ${state.gridSnap ? 'LIGADA' : 'DESLIGADA'}`);
    return;
  }
  if (command === 'TEMA') {
    toggleTheme();
    pushCommandLog(`TEMA ${getThemeMode() === 'light' ? 'CLARO' : 'ESCURO'}`);
    return;
  }
  if (command === 'CLARO' || command === 'LIGHT') {
    applyTheme('light');
    pushCommandLog('TEMA CLARO');
    return;
  }
  if (command === 'ESCURO' || command === 'DARK') {
    applyTheme('dark');
    pushCommandLog('TEMA ESCURO');
    return;
  }
  if (command === 'DESFAZER' || command === 'U') {
    undoHistory();
    return;
  }
  if (command === 'REFAZER') {
    redoHistory();
    return;
  }
  if (command === 'APAGAR' || command === 'EXCLUIR' || command === 'DELETE') {
    pushCommandLog(deleteSelectedShapes() ? 'APAGAR aplicado' : 'APAGAR sem selecao');
    return;
  }
  if (command === 'LIMPAR') {
    clearSelection();
    pushCommandLog('SELECAO limpa');
    return;
  }
  if (command === 'CAMADA' || command === 'NOVACAMADA') {
    addCommandLayer();
    return;
  }
  if (command === 'DXF' || command === 'EXPORTARDXF' || command === 'EXPORTDXF') {
    exportDrawingAsDxf();
    return;
  }

  if (command === 'OFFSET' || command === 'OFF' || command === 'AFASTAR') {
    activateToolByCommand('offset', 'AFASTAR');
    if (typeof askOffsetDistance === 'function') askOffsetDistance();
    return;
  }

  pushCommandLog(`COMANDO desconhecido: ${rawCommand}`);
}

if (commandInput) {
  commandInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    runCadCommand(commandInput.value);
    commandInput.value = '';
  });
}

if (undoBtn) undoBtn.addEventListener('click', undoHistory);
if (redoBtn) redoBtn.addEventListener('click', redoHistory);
if (exportDxfBtn) exportDxfBtn.addEventListener('click', exportDrawingAsDxf);
if (exportDxfNavBtn) exportDxfNavBtn.addEventListener('click', exportDrawingAsDxf);
