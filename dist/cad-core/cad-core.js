"use strict";
var CadCore;
(function (CadCore) {
    CadCore.version = '0.1.0';
    CadCore.commandDefinitions = [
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
    const typeLabels = {
        line: 'LINHA',
        polyline: 'POLILINHA',
        spline: 'SPLINE',
        rect: 'RETANGULO',
        circle: 'CIRCULO',
        arc: 'ARCO',
        dimension: 'COTA'
    };
    function normalizeCommand(value) {
        return value
            .trim()
            .toUpperCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, '');
    }
    CadCore.normalizeCommand = normalizeCommand;
    function resolveToolCommand(value) {
        const command = normalizeCommand(value);
        return CadCore.commandDefinitions.find(definition => definition.aliases.includes(command));
    }
    CadCore.resolveToolCommand = resolveToolCommand;
    function getEntityTypeLabel(type) {
        return typeLabels[type] || type.toUpperCase();
    }
    CadCore.getEntityTypeLabel = getEntityTypeLabel;
    function distance(a, b) {
        return Math.hypot(b.x - a.x, b.y - a.y);
    }
    CadCore.distance = distance;
    function midpoint(a, b) {
        return {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2
        };
    }
    CadCore.midpoint = midpoint;
    function polylineLength(points, closed = false) {
        if (points.length < 2)
            return 0;
        let total = 0;
        for (let index = 0; index < points.length - 1; index += 1) {
            total += distance(points[index], points[index + 1]);
        }
        if (closed)
            total += distance(points[points.length - 1], points[0]);
        return total;
    }
    CadCore.polylineLength = polylineLength;
    function rectBounds(x, y, width, height) {
        return {
            minX: Math.min(x, x + width),
            minY: Math.min(y, y + height),
            maxX: Math.max(x, x + width),
            maxY: Math.max(y, y + height)
        };
    }
    CadCore.rectBounds = rectBounds;
    function pointsBounds(points) {
        if (points.length === 0)
            return undefined;
        return points.reduce((bounds, point) => ({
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
    CadCore.pointsBounds = pointsBounds;
    function circleBounds(center, radius) {
        return {
            minX: center.x - radius,
            minY: center.y - radius,
            maxX: center.x + radius,
            maxY: center.y + radius
        };
    }
    CadCore.circleBounds = circleBounds;
    function rectArea(width, height) {
        return Math.abs(width * height);
    }
    CadCore.rectArea = rectArea;
    function summarizeEntity(entity) {
        const base = {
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
    CadCore.summarizeEntity = summarizeEntity;
    function createEmptyDocument() {
        return {
            layers: [],
            entities: [],
            activeLayerId: null
        };
    }
    CadCore.createEmptyDocument = createEmptyDocument;
    function addLayerModel(documentModel, layer) {
        return {
            ...documentModel,
            layers: [...documentModel.layers, layer],
            activeLayerId: documentModel.activeLayerId || layer.id
        };
    }
    CadCore.addLayerModel = addLayerModel;
    function upsertEntity(documentModel, entity) {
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
    CadCore.upsertEntity = upsertEntity;
})(CadCore || (CadCore = {}));
globalThis.CadCore = CadCore;
//# sourceMappingURL=cad-core.js.map