import type {
    DisplayNodeEditableProps,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";
import type { ProjectSnapshotDisplayNode } from "../model/ProjectSnapshot";

export {
    CANVAS_DRAG_THRESHOLD as DESKTOP_CANVAS_DRAG_THRESHOLD,
    CANVAS_SNAP_GRID as DESKTOP_CANVAS_SNAP_GRID,
    getCanvasBounds as getDesktopCanvasBounds,
    getCanvasMarqueeSelection as getDesktopCanvasMarqueeSelection,
    getCanvasNudge as getDesktopCanvasNudge,
    hasCanvasDragMoved as hasDesktopCanvasDragMoved,
    inferCanvasColumnCount as inferDesktopCanvasColumnCount,
    inferCanvasSpacing as inferDesktopCanvasSpacing,
    insertCanvasPolygonPoint as insertDesktopCanvasPolygonPoint,
    removeCanvasPolygonPoint as removeDesktopCanvasPolygonPoint,
    resolveCanvasAlignment as resolveDesktopCanvasAlignment,
    resolveCanvasCustomArrange as resolveDesktopCanvasCustomArrange,
    resolveCanvasDirectionalResize as resolveDesktopCanvasDirectionalResize,
    resolveCanvasDragPosition as resolveDesktopCanvasDragPosition,
    resolveCanvasGraphPoint as resolveDesktopCanvasGraphPoint,
    resolveCanvasGroupBoundsResize as resolveDesktopCanvasGroupBoundsResize,
    resolveCanvasGroupResize as resolveDesktopCanvasGroupResize,
    resolveCanvasGroupRotation as resolveDesktopCanvasGroupRotation,
    resolveCanvasPivot as resolveDesktopCanvasPivot,
    resolveCanvasRect as resolveDesktopCanvasRect,
    resolveCanvasRegularPolygonDistance as resolveDesktopCanvasRegularPolygonDistance,
    resolveCanvasResize as resolveDesktopCanvasResize,
    resolveCanvasRotation as resolveDesktopCanvasRotation,
    resolveCanvasSharedValue as resolveDesktopCanvasSharedValue,
    snapCanvasValue as snapDesktopCanvasValue,
    type CanvasAlignmentMode as DesktopCanvasAlignmentMode,
    type CanvasCustomArrangeMode as DesktopCanvasCustomArrangeMode,
    type CanvasCustomArrangeOptions as DesktopCanvasCustomArrangeOptions,
    type CanvasDirectionalResizeOptions as DesktopCanvasDirectionalResizeOptions,
    type CanvasPivotTransform as DesktopCanvasPivotTransform,
    type CanvasPoint as DesktopCanvasPoint,
    type CanvasRect as DesktopCanvasRect,
    type CanvasResizeHandle as DesktopCanvasResizeHandle,
    type CanvasRotationTransform as DesktopCanvasRotationTransform,
    type CanvasSelectableRect as DesktopCanvasSelectableRect,
    type CanvasTransformRect as DesktopCanvasTransformRect,
} from "@openfairygui/preview-kit";

export interface DesktopCanvasCommandContext {
    packageId: string;
    componentResourceId: string;
    nodes: ProjectSnapshotDisplayNode[];
}

function createDesktopCanvasCommand(
    context: DesktopCanvasCommandContext,
    displayNodeId: string,
    props: DisplayNodeEditableProps,
): SetDisplayNodePropsCommand {
    return {
        kind: "setDisplayNodeProps",
        selector: {
            packageId: context.packageId,
            componentResourceId: context.componentResourceId,
            displayNodeId,
        },
        props,
    };
}

export function createDesktopCanvasPositionCommands(
    context: DesktopCanvasCommandContext,
    positions: Array<{ nodeId: string; x: number; y: number }>,
): SetDisplayNodePropsCommand[] | null {
    const targets = new Map(positions.map((position) => [position.nodeId, {
        x: Math.round(position.x),
        y: Math.round(position.y),
    }]));
    if (context.nodes.some((node) => !targets.has(node.id))) return null;
    return context.nodes.flatMap((node) => {
        const position = targets.get(node.id)!;
        return node.x === position.x && node.y === position.y
            ? []
            : [createDesktopCanvasCommand(context, node.id, { position })];
    });
}

export function createDesktopCanvasTransformCommands(
    context: DesktopCanvasCommandContext,
    transforms: Array<{ nodeId: string; x: number; y: number; width: number; height: number }>,
): SetDisplayNodePropsCommand[] | null {
    const targets = new Map(transforms.map((transform) => [transform.nodeId, {
        x: Math.round(transform.x),
        y: Math.round(transform.y),
        width: Math.max(1, Math.round(transform.width)),
        height: Math.max(1, Math.round(transform.height)),
    }]));
    if (context.nodes.some((node) => !targets.has(node.id))) return null;
    return context.nodes.flatMap((node) => {
        const target = targets.get(node.id)!;
        const positionChanged = node.x !== target.x || node.y !== target.y;
        const sizeChanged = node.width !== target.width || node.height !== target.height;
        if (!positionChanged && !sizeChanged) return [];
        return [createDesktopCanvasCommand(context, node.id, {
            ...(positionChanged ? { position: { x: target.x, y: target.y } } : {}),
            ...(sizeChanged ? { size: { width: target.width, height: target.height } } : {}),
        })];
    });
}

export function createDesktopCanvasRotationCommands(
    context: DesktopCanvasCommandContext,
    transforms: Array<{ nodeId: string; x: number; y: number; rotation: number }>,
): SetDisplayNodePropsCommand[] | null {
    const targets = new Map(transforms.map((transform) => [transform.nodeId, {
        x: Math.round(transform.x),
        y: Math.round(transform.y),
        rotation: Math.round(transform.rotation),
    }]));
    if (context.nodes.some((node) => !targets.has(node.id))) return null;
    return context.nodes.flatMap((node) => {
        const target = targets.get(node.id)!;
        const positionChanged = node.x !== target.x || node.y !== target.y;
        const rotationChanged = node.rotation !== target.rotation;
        if (!positionChanged && !rotationChanged) return [];
        return [createDesktopCanvasCommand(context, node.id, {
            ...(positionChanged ? { position: { x: target.x, y: target.y } } : {}),
            ...(rotationChanged ? { rotation: target.rotation } : {}),
        })];
    });
}
