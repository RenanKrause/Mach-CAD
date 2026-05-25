const commandInput = document.getElementById('command-input');
const commandLog = document.getElementById('command-log');
const undoBtn = document.getElementById('undo-btn');
const redoBtn = document.getElementById('redo-btn');
const exportDxfBtn = document.getElementById('export-dxf-btn');
const exportDxfNavBtn = document.getElementById('export-dxf-nav-btn');

function normalizeCommand(value) {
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

function pushCommandLog(message) {
  if (!commandLog) return;
  const line = document.createElement('div');
  line.textContent = message;
  commandLog.appendChild(line);
  while (commandLog.children.length > 4) {
    commandLog.removeChild(commandLog.firstChild);
  }
}

function activateToolByCommand(tool, label) {
  const button = document.querySelector(`.tool-btn[data-tool="${tool}"]`);
  if (!button) return false;
  button.click();
  pushCommandLog(`COMANDO ${label}`);
  return true;
}

function updateHistoryButtons() {
  if (undoBtn) undoBtn.disabled = state.history.undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = state.history.redoStack.length === 0;
}

function deleteSelectedShapes() {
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

function addCommandLayer() {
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

function dxfAddLwPolyline(out, layerName, color, points, closed = false) {
  if (!Array.isArray(points) || points.length < 2) return;
  out.push(
    '0', 'LWPOLYLINE',
    '8', dxfSafeLayerName(layerName),
    '62', String(color),
    '90', String(points.length),
    '70', closed ? '1' : '0'
  );
  points.forEach(point => {
    out.push('10', dxfNumber(point.x), '20', dxfNumber(point.y));
  });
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

async function exportDrawingAsDxf() {
  if (!Array.isArray(state.layers) || state.layers.length === 0) {
    pushCommandLog('DXF sem camadas para exportar');
    return false;
  }

  // Modo ultra-compatível para AutoCAD:
  // DXF ASCII com apenas seção ENTITIES.
  // Evita problemas de TABLES/HEADER em versões e validadores mais rígidos.
  const entities = [];
  let entityCount = 0;

  state.layers.forEach(layer => {
    const layerName = dxfSafeLayerName(layer.name || layer.id || '0');
    const layerColor = toDxfColorNumber(layer.color);
    layer.konvaLayer.getChildren().forEach(shape => {
      if (!shape || shape === state.tempShape || shape === state.tempLine || shape === state.selectionWindow.rect) return;
      if (shape.getAttr && shape.getAttr('isDimension')) return;

      const manual = shape.getAttr && shape.getAttr('manualStroke');
      const color = manual ? toDxfColorNumber(manual) : layerColor;
      const cls = shape.getClassName ? shape.getClassName() : '';

      if (cls === 'Line') {
        const pts = shape.points ? shape.points() : [];
        if (pts.length >= 6) {
          const vertices = [];
          for (let i = 0; i < pts.length; i += 2) {
            if (![pts[i], pts[i + 1]].every(Number.isFinite)) return;
            vertices.push({ x: pts[i], y: pts[i + 1] });
          }
          let isClosed = !!(shape.closed && shape.closed());
          if (!isClosed && vertices.length >= 3 && areDxfPointsClose(vertices[0], vertices[vertices.length - 1])) {
            isClosed = true;
            vertices.pop();
          }
          if (vertices.length >= 3) {
            dxfAddLwPolyline(entities, layerName, color, vertices, isClosed);
            entityCount += 1;
          } else {
            for (let i = 0; i < vertices.length - 1; i += 1) {
              dxfAddLine(entities, layerName, color, vertices[i].x, vertices[i].y, vertices[i + 1].x, vertices[i + 1].y);
              entityCount += 1;
            }
          }
        } else {
          for (let i = 0; i < pts.length - 2; i += 2) {
            if (![pts[i], pts[i + 1], pts[i + 2], pts[i + 3]].every(Number.isFinite)) continue;
            dxfAddLine(entities, layerName, color, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
            entityCount += 1;
          }
        }
      } else if (cls === 'Rect') {
        const x1 = shape.x();
        const y1 = shape.y();
        const x2 = x1 + shape.width();
        const y2 = y1 + shape.height();
        if (![x1, y1, x2, y2].every(Number.isFinite)) return;
        dxfAddLwPolyline(entities, layerName, color, [
          { x: x1, y: y1 },
          { x: x2, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 }
        ], true);
        entityCount += 1;
      } else if (cls === 'Circle') {
        if (![shape.x(), shape.y(), shape.radius()].every(Number.isFinite) || shape.radius() <= 0) return;
        dxfAddCircle(entities, layerName, color, shape.x(), shape.y(), shape.radius());
        entityCount += 1;
      } else if (cls === 'Arc') {
        const start = ((shape.rotation ? shape.rotation() : 0) % 360 + 360) % 360;
        const sweep = Math.max(0, Math.abs(shape.angle ? shape.angle() : 0));
        const end = (start + sweep) % 360;
        const radius = shape.outerRadius ? shape.outerRadius() : shape.radius();
        if (![shape.x(), shape.y(), radius, start, end].every(Number.isFinite) || radius <= 0 || sweep <= 0.01) return;
        dxfAddArc(entities, layerName, color, shape.x(), shape.y(), radius, start, end);
        entityCount += 1;
      }
    });
  });

  if (entityCount === 0) {
    pushCommandLog('DXF sem entidades para exportar');
    return false;
  }

  const lines = [];
  lines.push('0', 'SECTION', '2', 'ENTITIES');
  lines.push(...entities);
  lines.push('0', 'ENDSEC');
  lines.push('0', 'EOF');

  const content = lines.join('\r\n') + '\r\n';
  const blob = new Blob([content], { type: 'application/dxf;charset=utf-8' });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `cut-flow-cad-${timestamp}.dxf`;
  const result = await saveDxfBlob(blob, filename);
  if (!result.saved) {
    if (result.cancelled) {
      pushCommandLog('DXF cancelado');
      return false;
    }
    pushCommandLog('Falha ao exportar DXF');
    return false;
  }
  pushCommandLog(`DXF exportado (${entityCount} entidades)`);
  return true;
}

function runCadCommand(rawCommand) {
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
