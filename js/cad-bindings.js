import { state, btnOrtho, btnOsnap, btnOsnapMenu, osnapMenu, btnGrid, btnTheme, themeLabel, toolStatus, snapMarker, snapLabel, uiLayer, industrialHeader, getThemeColor, getThemeMode } from './cad-setup.js';
import { updateGrips } from './cad-grips.js';
import { drawGrid } from './cad-viewport.js';
import { pushCommandLog } from './cad-command.js';
import { clearSelection } from './cad-ui.js';
import { tryJoinSelectedShapes } from './tool-join.js';
import { askOffsetDistance } from './tool-offset.js';
import { askFilletRadius } from './tool-fillet.js';
﻿// UI Event Listeners
document.querySelectorAll('.tool-btn:not(.toggle-btn)').forEach(btn => {
  btn.addEventListener('click', (e) => {
    // Reset estado atual
    if (state.drawing) {
      state.drawing = false;
      if(state.tempShape) state.tempShape.destroy();
      state.tempShape = null;
    }
    state.clickCount = 0;
    
    if (btn.dataset.tool !== 'select' && btn.dataset.tool !== 'join' && btn.dataset.tool !== 'trim') {
      clearSelection();
    }

    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.tool = btn.dataset.tool;
    toolStatus.textContent = btn.textContent; // Texto industrial
    if (state.tool !== 'trim') {
      state.trimCuttingShapes = [];
    }
    // Cancel pending fillet first-line selection when switching tools
    if (state.tool !== 'fillet' && state.filletLine1) {
      const orig = state.filletLine1.shape.getAttr('_filletHighlight');
      if (orig) {
        state.filletLine1.shape.stroke(orig);
        state.filletLine1.shape.setAttr('_filletHighlight', null);
        state.filletLine1.shape.getLayer()?.batchDraw();
      }
      state.filletLine1 = null;
    }
    if (state.tool === 'trim') {
      const cutters = (state.selectedShapes || []).filter(shape => shape && shape.getLayer);
      state.trimCuttingShapes = cutters;
      if (typeof pushCommandLog === 'function') {
        if (cutters.length > 0) {
          pushCommandLog(`APARAR arestas de corte: ${cutters.length}`);
        } else {
          pushCommandLog('APARAR selecione arestas de corte primeiro');
        }
      }
    }
    if (state.tool === 'join' && state.selectedShapes.length >= 2 && typeof tryJoinSelectedShapes === 'function') {
      const applied = tryJoinSelectedShapes();
      if (applied) {
        const selectBtn = document.querySelector('.tool-btn[data-tool="select"]');
        if (selectBtn) selectBtn.click();
        return;
      }
    }
    if (state.tool === 'offset' && typeof askOffsetDistance === 'function') {
      askOffsetDistance();
    }
    if (state.tool === 'fillet' && typeof askFilletRadius === 'function') {
      askFilletRadius(true); // sempre pergunta para fácil troca de raio
    }
  });
});

const osnapModeDefinitions = [
  { key: 'endpoint', label: 'Endpoint' },
  { key: 'midpoint', label: 'Midpoint' },
  { key: 'center', label: 'Center' },
  { key: 'geometricCenter', label: 'Geometric Center' },
  { key: 'node', label: 'Node' },
  { key: 'quadrant', label: 'Quadrant' },
  { key: 'intersection', label: 'Intersection' },
  { key: 'extension', label: 'Extension' },
  { key: 'insertion', label: 'Insertion' },
  { key: 'perpendicular', label: 'Perpendicular' },
  { key: 'tangent', label: 'Tangent' },
  { key: 'nearest', label: 'Nearest' },
  { key: 'apparentIntersection', label: 'Apparent Intersection' },
  { key: 'parallel', label: 'Parallel' }
];

function countEnabledOsnapModes() {
  return osnapModeDefinitions.reduce((count, mode) => count + (state.osnapModes[mode.key] ? 1 : 0), 0);
}

function ensureAtLeastOneOsnapMode() {
  if (countEnabledOsnapModes() > 0) return;
  state.osnapModes.endpoint = true;
  state.osnapModes.midpoint = true;
  state.osnapModes.intersection = true;
}

function updateOsnapUIState() {
  const hasModes = countEnabledOsnapModes() > 0;
  const active = state.osnap && hasModes;
  btnOsnap.classList.toggle('on', active);
  if (btnOsnapMenu && osnapMenu) btnOsnapMenu.classList.toggle('on', !osnapMenu.classList.contains('hidden'));
  if (!active) {
    snapMarker.hide();
    snapLabel.hide();
    uiLayer.batchDraw();
  }
}

function positionOsnapMenu() {
  if (!btnOsnapMenu || !osnapMenu) return;
  const buttonRect = btnOsnapMenu.getBoundingClientRect();
  const menuWidth = osnapMenu.offsetWidth || 240;
  const left = Math.max(8, Math.min(buttonRect.left, window.innerWidth - menuWidth - 8));
  const top = Math.min(buttonRect.bottom + 4, window.innerHeight - osnapMenu.offsetHeight - 8);
  osnapMenu.style.left = `${left}px`;
  osnapMenu.style.top = `${Math.max(8, top)}px`;
}

function renderOsnapMenu() {
  if (!osnapMenu) return;
  osnapMenu.innerHTML = '';

  osnapModeDefinitions.forEach(mode => {
    const row = document.createElement('label');
    row.className = 'osnap-menu-item';
    row.setAttribute('for', `osnap-${mode.key}`);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `osnap-${mode.key}`;
    checkbox.checked = !!state.osnapModes[mode.key];
    checkbox.addEventListener('change', () => {
      state.osnapModes[mode.key] = checkbox.checked;
      if (countEnabledOsnapModes() === 0) state.osnap = false;
      if (countEnabledOsnapModes() > 0) state.osnap = true;
      updateOsnapUIState();
      if (typeof pushCommandLog === 'function') {
        pushCommandLog(`OSNAP ${mode.label.toUpperCase()} ${checkbox.checked ? 'ON' : 'OFF'}`);
      }
    });

    const text = document.createElement('span');
    text.textContent = mode.label;

    row.appendChild(checkbox);
    row.appendChild(text);
    osnapMenu.appendChild(row);
  });
}

function closeOsnapMenu() {
  if (!osnapMenu || osnapMenu.classList.contains('hidden')) return;
  osnapMenu.classList.add('hidden');
  updateOsnapUIState();
}

function toggleOsnapMenu() {
  if (!osnapMenu) return;
  renderOsnapMenu();
  osnapMenu.classList.toggle('hidden');
  if (!osnapMenu.classList.contains('hidden')) {
    positionOsnapMenu();
  }
  updateOsnapUIState();
}

export function toggleOrtho() {
  state.ortho = !state.ortho;
  if(state.ortho) {
    btnOrtho.classList.add('on');
  } else {
    btnOrtho.classList.remove('on');
  }
}

export function toggleOsnap() {
  state.osnap = !state.osnap;
  if (state.osnap) {
    ensureAtLeastOneOsnapMode();
  }
  updateOsnapUIState();
}

export function toggleGridSnap() {
  state.gridSnap = !state.gridSnap;
  if (state.gridSnap) {
    btnGrid.classList.add('on');
  } else {
    btnGrid.classList.remove('on');
  }
}

export function applyTheme(theme) {
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  state.theme = nextTheme;
  document.documentElement.dataset.theme = nextTheme;
  try {
    localStorage.setItem('cad-theme', nextTheme);
  } catch (error) {
    // LocalStorage pode estar indisponivel em alguns contextos embutidos.
  }

  if (themeLabel) themeLabel.textContent = nextTheme === 'light' ? 'CLAR' : 'DARK';
  if (btnTheme) {
    btnTheme.classList.toggle('on', nextTheme === 'light');
    btnTheme.title = nextTheme === 'light' ? 'Tema claro ativo' : 'Tema escuro ativo';
  }

  snapMarker.stroke(getThemeColor('accent'));
  snapLabel.fill(getThemeColor('text'));
  if (typeof updateGrips === 'function') updateGrips();
  drawGrid();
  uiLayer.batchDraw();
}

export function toggleTheme() {
  applyTheme(getThemeMode() === 'light' ? 'dark' : 'light');
}

function updateHeaderLayoutMetrics() {
  if (!industrialHeader) return;
  const height = industrialHeader.getBoundingClientRect().height;
  document.documentElement.style.setProperty('--header-panel-top', `${height + 20}px`);
}

btnOrtho.addEventListener('click', toggleOrtho);
btnOsnap.addEventListener('click', toggleOsnap);
if (btnOsnapMenu) btnOsnapMenu.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleOsnapMenu();
});
btnGrid.addEventListener('click', toggleGridSnap);
if (btnTheme) btnTheme.addEventListener('click', toggleTheme);
applyTheme(state.theme);
updateOsnapUIState();
updateHeaderLayoutMetrics();
requestAnimationFrame(updateHeaderLayoutMetrics);
window.addEventListener('resize', updateHeaderLayoutMetrics);
window.addEventListener('resize', positionOsnapMenu);
document.addEventListener('click', (event) => {
  if (!osnapMenu || osnapMenu.classList.contains('hidden')) return;
  const target = event.target;
  if (osnapMenu.contains(target) || (btnOsnapMenu && btnOsnapMenu.contains(target))) return;
  closeOsnapMenu();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeOsnapMenu();
});
