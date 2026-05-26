import './js/cad-errors.js';
import './js/cad-setup.js';
import './js/cad-core-adapter.js';
import './js/cad-layers.js';
import './js/cad-viewport.js';
import './js/cad-geometry.js';
import './js/cad-ui.js';
import './js/cad-edit.js';
import './js/cad-history.js';
import './js/cad-properties.js';
import './js/cad-grips.js';
import './js/cad-command.js';
import './js/cad-selection-window.js';
import './js/cad-tools.js';
import './js/cad-stage-events.js';
import './js/cad-bindings.js';

import { addLayer, getDefaultLayerColor } from './js/cad-layers.js';
import { resizeStageToContainer } from './js/cad-viewport.js';
import { toolStatus } from './js/cad-setup.js';
import { updatePropertiesPanel } from './js/cad-properties.js';
import { setHistoryBaseline } from './js/cad-history.js';

addLayer('Camada 1', getDefaultLayerColor());
resizeStageToContainer();
toolStatus.textContent = 'SEL';
updatePropertiesPanel();
setHistoryBaseline();
