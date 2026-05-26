export declare namespace CadCore {
    const version = "0.1.0";
    type EntityType = 'line' | 'polyline' | 'spline' | 'rect' | 'circle' | 'arc' | 'dimension';
    type ColorMode = 'layer' | 'manual';
    interface Point {
        x: number;
        y: number;
    }
    interface Bounds {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    }
    interface EntityBase {
        id: string;
        type: EntityType;
        layerId: string;
        colorMode: ColorMode;
        stroke?: string;
    }
    interface LineEntity extends EntityBase {
        type: 'line' | 'polyline' | 'spline';
        points: Point[];
        closed?: boolean;
        tension?: number;
    }
    interface RectEntity extends EntityBase {
        type: 'rect';
        x: number;
        y: number;
        width: number;
        height: number;
    }
    interface CircleEntity extends EntityBase {
        type: 'circle';
        center: Point;
        radius: number;
    }
    interface ArcEntity extends EntityBase {
        type: 'arc';
        center: Point;
        radius: number;
        startAngle: number;
        angle: number;
    }
    interface DimensionEntity extends EntityBase {
        type: 'dimension';
        p1: Point;
        p2: Point;
        offsetPoint: Point;
    }
    type CadEntity = LineEntity | RectEntity | CircleEntity | ArcEntity | DimensionEntity;
    interface LayerModel {
        id: string;
        name: string;
        color: string;
        visible: boolean;
        locked: boolean;
    }
    interface CadDocument {
        layers: LayerModel[];
        entities: CadEntity[];
        activeLayerId: string | null;
    }
    interface EntitySummary {
        typeLabel: string;
        length?: number;
        area?: number;
        diameter?: number;
        bounds?: Bounds;
        vertices?: number;
    }
    type CommandTool = 'select' | 'line' | 'polyline' | 'spline' | 'rect' | 'circle' | 'arc' | 'move' | 'copy' | 'rotate' | 'scale' | 'mirror' | 'trim' | 'join' | 'offset' | 'dim_linear' | 'measure_dist' | 'measure_angle';
    interface CommandDefinition {
        tool: CommandTool;
        label: string;
        aliases: string[];
    }
    const commandDefinitions: CommandDefinition[];
    function normalizeCommand(value: string): string;
    function resolveToolCommand(value: string): CommandDefinition | undefined;
    function getEntityTypeLabel(type: EntityType): string;
    function distance(a: Point, b: Point): number;
    function midpoint(a: Point, b: Point): Point;
    function polylineLength(points: Point[], closed?: boolean): number;
    function rectBounds(x: number, y: number, width: number, height: number): Bounds;
    function pointsBounds(points: Point[]): Bounds | undefined;
    function circleBounds(center: Point, radius: number): Bounds;
    function rectArea(width: number, height: number): number;
    function summarizeEntity(entity: CadEntity): EntitySummary;
    function createEmptyDocument(): CadDocument;
    function addLayerModel(documentModel: CadDocument, layer: LayerModel): CadDocument;
    function upsertEntity(documentModel: CadDocument, entity: CadEntity): CadDocument;
}
