import { CadCore } from '../dist/cad-core/cad-core.js';
import { getLayerForShape } from './cad-layers.js';
export function ensureShapeId(shape) {
  if (!shape) return '';
  let id = shape.getAttr('entityId');
  if (!id) {
    id = `ent_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    shape.setAttr('entityId', id);
  }
  return id;
}

export function getShapeEntityType(shape) {
  if (shape.getAttr('isDimension')) return 'dimension';

  const type = shape.getClassName();
  if (type === 'Line') {
    if (shape.tension && shape.tension() > 0) return 'spline';
    return shape.points().length > 4 ? 'polyline' : 'line';
  }
  if (type === 'Rect') return 'rect';
  if (type === 'Circle') return 'circle';
  if (type === 'Arc') return 'arc';
  return 'line';
}

export function shapePointsToCore(points) {
  const result = [];
  for (let index = 0; index < points.length; index += 2) {
    result.push({ x: points[index], y: points[index + 1] });
  }
  return result;
}

export function shapeToCoreEntity(shape) {
  if (!shape || typeof CadCore === 'undefined') return null;

  const layer = getLayerForShape(shape);
  const layerId = layer ? layer.id : shape.getAttr('layerId') || '';
  const common = {
    id: ensureShapeId(shape),
    type: getShapeEntityType(shape),
    layerId,
    colorMode: shape.getAttr('colorMode') || 'layer',
    stroke: shape.getAttr('manualStroke') || shape.originalStroke || (shape.stroke ? shape.stroke() : undefined)
  };

  if (shape.getAttr('isDimension')) {
    const data = shape.getAttr('dimensionData');
    if (!data) return null;
    return {
      ...common,
      type: 'dimension',
      p1: data.p1,
      p2: data.p2,
      offsetPoint: data.offsetPoint
    };
  }

  const type = shape.getClassName();
  if (type === 'Line') {
    return {
      ...common,
      type: common.type,
      points: shapePointsToCore(shape.points()),
      closed: !!(shape.closed && shape.closed()),
      tension: shape.tension ? shape.tension() : 0
    };
  }
  if (type === 'Rect') {
    return {
      ...common,
      type: 'rect',
      x: shape.x(),
      y: shape.y(),
      width: shape.width(),
      height: shape.height()
    };
  }
  if (type === 'Circle') {
    return {
      ...common,
      type: 'circle',
      center: { x: shape.x(), y: shape.y() },
      radius: shape.radius()
    };
  }
  if (type === 'Arc') {
    return {
      ...common,
      type: 'arc',
      center: { x: shape.x(), y: shape.y() },
      radius: shape.outerRadius(),
      startAngle: shape.rotation(),
      angle: shape.angle()
    };
  }

  return null;
}

export function summarizeShapeWithCore(shape) {
  const entity = shapeToCoreEntity(shape);
  if (!entity || typeof CadCore === 'undefined') return null;
  return CadCore.summarizeEntity(entity);
}
