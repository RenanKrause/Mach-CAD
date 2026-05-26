import { state, stage, gridLayer, uiLayer, snapMarker, snapLabel, container, getThemeColor } from './cad-setup.js';
import { updateGrips } from './cad-grips.js';
﻿// 3. Grid e Camera (Zoom e Pan)
export function drawGrid() {
  gridLayer.destroyChildren();
  const gridSize = 24; // Malha tÃ©cnica do Blueprint
  const scale = stage.scaleX();
  const unscaledGridSize = gridSize * scale;
  const gridStroke = getThemeColor('border');
  
  const width = stage.width();
  const height = stage.height();
  const x = stage.x();
  const y = stage.y();
  
  const startX = Math.floor((-x) / unscaledGridSize) * unscaledGridSize;
  const startY = Math.floor((-y) / unscaledGridSize) * unscaledGridSize;
  
  for (let i = startX; i < width - x; i += unscaledGridSize) {
    gridLayer.add(new Konva.Line({
      points: [i / scale, -y / scale, i / scale, (height - y) / scale],
      stroke: gridStroke,
      strokeWidth: 1 / scale
    }));
  }
  for (let j = startY; j < height - y; j += unscaledGridSize) {
    gridLayer.add(new Konva.Line({
      points: [-x / scale, j / scale, (width - x) / scale, j / scale],
      stroke: gridStroke,
      strokeWidth: 1 / scale
    }));
  }
}

stage.on('wheel', (e) => {
  e.evt.preventDefault();
  const scaleBy = 1.1;
  const oldScale = stage.scaleX();
  const pointer = stage.getPointerPosition();

  const mousePointTo = {
    x: (pointer.x - stage.x()) / oldScale,
    y: (pointer.y - stage.y()) / oldScale,
  };

  const newScale = e.evt.deltaY > 0 ? oldScale / scaleBy : oldScale * scaleBy;
  stage.scale({ x: newScale, y: newScale });

  const newPos = {
    x: pointer.x - mousePointTo.x * newScale,
    y: pointer.y - mousePointTo.y * newScale,
  };
  stage.position(newPos);
  state.scale = newScale;
  snapMarker.strokeWidth(2 / newScale);
  snapLabel.fontSize(10 / newScale);
  if (typeof updateGrips === 'function') updateGrips();
  uiLayer.batchDraw();
  drawGrid();
});

// Resize window
export function resizeStageToContainer() {
  const rect = container.getBoundingClientRect();
  stage.width(rect.width);
  stage.height(rect.height);
  drawGrid();
}

window.addEventListener('resize', () => {
  resizeStageToContainer();
});
