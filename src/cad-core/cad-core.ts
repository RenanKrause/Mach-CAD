namespace CadCore {
  export const version = '0.1.0';

  export type EntityType = 'line' | 'polyline' | 'spline' | 'rect' | 'circle' | 'arc' | 'dimension';
  export type ColorMode = 'layer' | 'manual';

  export interface Point {
    x: number;
    y: number;
  }

  export interface Bounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }

  export interface EntityBase {
    id: string;
    type: EntityType;
    layerId: string;
    colorMode: ColorMode;
    stroke?: string;
  }

  export interface LineEntity extends EntityBase {
    type: 'line' | 'polyline' | 'spline';
    points: Point[];
    closed?: boolean;
    tension?: number;
  }

  export interface RectEntity extends EntityBase {
    type: 'rect';
    x: number;
    y: number;
    width: number;
    height: number;
  }

  export interface CircleEntity extends EntityBase {
    type: 'circle';
    center: Point;
    radius: number;
  }

  export interface ArcEntity extends EntityBase {
    type: 'arc';
    center: Point;
    radius: number;
    startAngle: number;
    angle: number;
  }

  export interface DimensionEntity extends EntityBase {
    type: 'dimension';
    p1: Point;
    p2: Point;
    offsetPoint: Point;
  }

  export type CadEntity = LineEntity | RectEntity | CircleEntity | ArcEntity | DimensionEntity;

  export interface LayerModel {
    id: string;
    name: string;
    color: string;
    visible: boolean;
    locked: boolean;
  }

  export interface CadDocument {
    layers: LayerModel[];
    entities: CadEntity[];
    activeLayerId: string | null;
  }

  export interface EntitySummary {
    typeLabel: string;
    length?: number;
    area?: number;
    diameter?: number;
    bounds?: Bounds;
    vertices?: number;
  }

  export type CommandTool =
    | 'select'
    | 'line'
    | 'polyline'
    | 'spline'
    | 'rect'
    | 'circle'
    | 'arc'
    | 'move'
    | 'copy'
    | 'rotate'
    | 'scale'
    | 'mirror'
    | 'trim'
    | 'join'
    | 'offset'
    | 'dim_linear'
    | 'measure_dist'
    | 'measure_angle';

  export interface CommandDefinition {
    tool: CommandTool;
    label: string;
    aliases: string[];
  }

  export const commandDefinitions: CommandDefinition[] = [
    { tool: 'select', label: 'SELECIONAR', aliases: ['SEL', 'SELECIONAR'] },
    { tool: 'line', label: 'LINHA', aliases: ['L', 'LIN', 'LINHA'] },
    { tool: 'polyline', label: 'POLILINHA', aliases: ['PL', 'PLI', 'POLILINHA'] },
    { tool: 'spline', label: 'SPLINE', aliases: ['SPL', 'SPLINE'] },
    { tool: 'rect', label: 'RETANGULO', aliases: ['RET', 'RETANGULO'] },
    { tool: 'circle', label: 'CIRCULO', aliases: ['CIR', 'CIRCULO'] },
    { tool: 'arc', label: 'ARCO', aliases: ['ARC', 'ARCO'] },
    { tool: 'move', label: 'MOVER', aliases: ['MVR', 'MOVER'] },
    { tool: 'copy', label: 'COPIAR', aliases: ['COP', 'COPIAR'] },
    { tool: 'rotate', label: 'ROTACIONAR', aliases: ['ROT', 'ROTACIONAR'] },
    { tool: 'scale', label: 'ESCALA', aliases: ['ESC', 'ESCALA'] },
    { tool: 'mirror', label: 'ESPELHAR', aliases: ['ESP', 'ESPELHAR'] },
    { tool: 'trim', label: 'APARAR', aliases: ['APR', 'APARAR'] },
    { tool: 'join', label: 'UNIR', aliases: ['UNI', 'UNIR'] },
    { tool: 'offset', label: 'AFASTAR', aliases: ['OFF', 'OFFSET', 'AFASTAR'] },
    { tool: 'dim_linear', label: 'COTA', aliases: ['COT', 'COTA'] },
    { tool: 'measure_dist', label: 'DISTANCIA', aliases: ['DST', 'DIST', 'DISTANCIA'] },
    { tool: 'measure_angle', label: 'ANGULO', aliases: ['ANG', 'ANGULO'] }
  ];

  const typeLabels: Record<EntityType, string> = {
    line: 'LINHA',
    polyline: 'POLILINHA',
    spline: 'SPLINE',
    rect: 'RETANGULO',
    circle: 'CIRCULO',
    arc: 'ARCO',
    dimension: 'COTA'
  };

  export function normalizeCommand(value: string): string {
    return value
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '');
  }

  export function resolveToolCommand(value: string): CommandDefinition | undefined {
    const command = normalizeCommand(value);
    return commandDefinitions.find(definition => definition.aliases.includes(command));
  }

  export function getEntityTypeLabel(type: EntityType): string {
    return typeLabels[type] || type.toUpperCase();
  }

  export function distance(a: Point, b: Point): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  export function midpoint(a: Point, b: Point): Point {
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2
    };
  }

  export function polylineLength(points: Point[], closed = false): number {
    if (points.length < 2) return 0;

    let total = 0;
    for (let index = 0; index < points.length - 1; index += 1) {
      total += distance(points[index], points[index + 1]);
    }

    if (closed) total += distance(points[points.length - 1], points[0]);
    return total;
  }

  export function rectBounds(x: number, y: number, width: number, height: number): Bounds {
    return {
      minX: Math.min(x, x + width),
      minY: Math.min(y, y + height),
      maxX: Math.max(x, x + width),
      maxY: Math.max(y, y + height)
    };
  }

  export function pointsBounds(points: Point[]): Bounds | undefined {
    if (points.length === 0) return undefined;

    return points.reduce<Bounds>((bounds, point) => ({
      minX: Math.min(bounds.minX, point.x),
      minY: Math.min(bounds.minY, point.y),
      maxX: Math.max(bounds.maxX, point.x),
      maxY: Math.max(bounds.maxY, point.y)
    }), {
      minX: points[0].x,
      minY: points[0].y,
      maxX: points[0].x,
      maxY: points[0].y
    });
  }

  export function circleBounds(center: Point, radius: number): Bounds {
    return {
      minX: center.x - radius,
      minY: center.y - radius,
      maxX: center.x + radius,
      maxY: center.y + radius
    };
  }

  export function rectArea(width: number, height: number): number {
    return Math.abs(width * height);
  }

  export function summarizeEntity(entity: CadEntity): EntitySummary {
    const base: EntitySummary = {
      typeLabel: getEntityTypeLabel(entity.type)
    };

    if (entity.type === 'line' || entity.type === 'polyline' || entity.type === 'spline') {
      return {
        ...base,
        vertices: entity.points.length,
        length: polylineLength(entity.points, entity.closed),
        bounds: pointsBounds(entity.points)
      };
    }

    if (entity.type === 'rect') {
      return {
        ...base,
        area: rectArea(entity.width, entity.height),
        bounds: rectBounds(entity.x, entity.y, entity.width, entity.height),
        vertices: 4
      };
    }

    if (entity.type === 'circle') {
      return {
        ...base,
        diameter: entity.radius * 2,
        bounds: circleBounds(entity.center, entity.radius)
      };
    }

    if (entity.type === 'arc') {
      return {
        ...base,
        length: Math.abs(entity.angle * Math.PI / 180) * entity.radius,
        bounds: circleBounds(entity.center, entity.radius)
      };
    }

    if (entity.type === 'dimension') {
      return {
        ...base,
        length: distance(entity.p1, entity.p2),
        bounds: pointsBounds([entity.p1, entity.p2, entity.offsetPoint])
      };
    }

    return base;
  }

  export function createEmptyDocument(): CadDocument {
    return {
      layers: [],
      entities: [],
      activeLayerId: null
    };
  }

  export function addLayerModel(documentModel: CadDocument, layer: LayerModel): CadDocument {
    return {
      ...documentModel,
      layers: [...documentModel.layers, layer],
      activeLayerId: documentModel.activeLayerId || layer.id
    };
  }

  export function upsertEntity(documentModel: CadDocument, entity: CadEntity): CadDocument {
    const index = documentModel.entities.findIndex(item => item.id === entity.id);
    if (index === -1) {
      return {
        ...documentModel,
        entities: [...documentModel.entities, entity]
      };
    }

    const entities = [...documentModel.entities];
    entities[index] = entity;
    return {
      ...documentModel,
      entities
    };
  }
}

(globalThis as unknown as { CadCore: typeof CadCore }).CadCore = CadCore;
