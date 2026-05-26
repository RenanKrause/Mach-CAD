import { state, editModal, editModalTitle, editModalBody, editModalOk, editModalCancel } from './cad-setup.js';
import { isShapeLayerEditable, setShapeStroke, getShapeLayerStroke, getLayerForShape, updateLayersUI } from './cad-layers.js';
import { updatePropertiesPanel } from './cad-properties.js';
import { updateGrips } from './cad-grips.js';
﻿// LÃ³gica de SeleÃ§Ã£o
export function selectShape(shape, multi = false) {
  if (!shape || !isShapeLayerEditable(shape)) return;
  if (!multi) clearSelection();
  if (!shape.hasSelection) {
    shape.originalStroke = shape.stroke ? shape.stroke() : getShapeLayerStroke(shape, getLayerForShape(shape));
    setShapeStroke(shape, '#00aaff'); // Highlight azul
    shape.hasSelection = true;
    state.selectedShapes.push(shape);
  }
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof updateGrips === 'function') updateGrips();
}

export function clearSelection() {
  state.selectedShapes.forEach(shape => {
    if (shape && shape.hasSelection) {
      setShapeStroke(shape, shape.originalStroke);
      shape.hasSelection = false;
    }
  });
  state.selectedShapes = [];
  updateLayersUI();
  if (typeof updatePropertiesPanel === 'function') updatePropertiesPanel();
  if (typeof updateGrips === 'function') updateGrips();
}

// ---- EDIT MODAL UTILS ----
export function showEditModal(title, bodyHTML, onApply) {
  editModalTitle.textContent = title;
  editModalBody.innerHTML = bodyHTML;
  editModal.classList.remove('hidden');
  // Focar no primeiro input
  const first = editModalBody.querySelector('input, select');
  if (first) setTimeout(() => first.focus(), 50);

  editModalOk.onclick = () => {
    editModal.classList.add('hidden');
    onApply();
  };
  editModalCancel.onclick = () => {
    editModal.classList.add('hidden');
  };
}
