// LÃ³gica de SeleÃ§Ã£o
function selectShape(shape, multi = false) {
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

function clearSelection() {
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
function showEditModal(title, bodyHTML, onApply) {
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
