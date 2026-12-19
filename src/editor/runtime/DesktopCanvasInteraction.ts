import type {
    DisplayNodeEditableProps,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";
import type { ProjectSnapshotDisplayNode } from "../model/ProjectSnapshot";

export interface DesktopCanvasPoint {
    x: number;
    y: number;
}

export interface DesktopCanvasRect extends DesktopCanvasPoint {
    width: number;
    height: number;
}

export type DesktopCanvasAlignmentMode =
    | "left"
    | "centerX"
    | "right"
    | "top"
    | "centerY"
    | "bottom"
    | "sameWidth"
    | "sameHeight"
    | "distributeX"
    | "distributeY";

export type DesktopCanvasCustomArrangeMode = "rows" | "columns" | "table";

export interface DesktopCanvasCustomArrangeOptions {
    columnCount: number;
    columnSpacing: number;
    lineSpacing: number;
}

export interface DesktopCanvasSelectableRect extends DesktopCanvasRect {
    id: string;
}

export interface DesktopCanvasTransformRect extends DesktopCanvasSelectableRect {
    pivotX?: number;
    pivotY?: number;
    pivotAsAnchor?: boolean;
}

export type DesktopCanvasResizeHandle =
    | "nw"
    | "n"
    | "ne"
    | "e"
    | "se"
    | "s"
    | "sw"
    | "w";

export interface DesktopCanvasDirectionalResizeOptions {
    keepAspect?: boolean;
    snapStep?: number;
}

export interface DesktopCanvasRotationTransform extends DesktopCanvasPoint {
    id: string;
    rotation: number;
}

export interface DesktopCanvasPivotTransform extends DesktopCanvasPoint {
    pivotX: number;
    pivotY: number;
}

export const DESKTOP_CANVAS_DRAG_THRESHOLD = 3;
export const DESKTOP_CANVAS_SNAP_GRID = 8;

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

export function hasDesktopCanvasDragMoved(
    start: DesktopCanvasPoint,
    current: DesktopCanvasPoint,
): boolean {
    const dx = current.x - start.x;
    const dy = current.y - start.y;
    return dx * dx + dy * dy >= DESKTOP_CANVAS_DRAG_THRESHOLD * DESKTOP_CANVAS_DRAG_THRESHOLD;
}

export function resolveDesktopCanvasDragPosition(
    startPosition: DesktopCanvasPoint,
    startPointer: DesktopCanvasPoint,
    currentPointer: DesktopCanvasPoint,
    lockAxis = false,
): DesktopCanvasPoint {
    let dx = currentPointer.x - startPointer.x;
    let dy = currentPointer.y - startPointer.y;
    if (lockAxis) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
    }
    return {
        x: Math.round(startPosition.x + dx),
        y: Math.round(startPosition.y + dy),
    };
}

export function resolveDesktopCanvasRect(
    start: DesktopCanvasPoint,
    current: DesktopCanvasPoint,
): DesktopCanvasRect {
    const x = Math.min(start.x, current.x);
    const y = Math.min(start.y, current.y);
    return {
        x,
        y,
        width: Math.abs(current.x - start.x),
        height: Math.abs(current.y - start.y),
    };
}

export function resolveDesktopCanvasResize(
    startSize: { width: number; height: number },
    startPointer: DesktopCanvasPoint,
    currentPointer: DesktopCanvasPoint,
): { width: number; height: number } {
    return {
        width: Math.max(1, Math.round(startSize.width + currentPointer.x - startPointer.x)),
        height: Math.max(1, Math.round(startSize.height + currentPointer.y - startPointer.y)),
    };
}

export function getDesktopCanvasBounds(
    items: DesktopCanvasTransformRect[],
): DesktopCanvasRect | null {
    if (items.length === 0) return null;
    const x = Math.min(...items.map((item) => item.x));
    const y = Math.min(...items.map((item) => item.y));
    const right = Math.max(...items.map((item) => item.x + item.width));
    const bottom = Math.max(...items.map((item) => item.y + item.height));
    return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

export function resolveDesktopCanvasGroupResize(
    items: DesktopCanvasTransformRect[],
    targetSize: { width: number; height: number },
): DesktopCanvasTransformRect[] {
    const bounds = getDesktopCanvasBounds(items);
    if (!bounds) return [];
    const width = Math.max(1, targetSize.width);
    const height = Math.max(1, targetSize.height);
    const scaleX = width / bounds.width;
    const scaleY = height / bounds.height;
    return items.map((item) => ({
        id: item.id,
        x: Math.round(bounds.x + (item.x - bounds.x) * scaleX),
        y: Math.round(bounds.y + (item.y - bounds.y) * scaleY),
        width: Math.max(1, Math.round(item.width * scaleX)),
        height: Math.max(1, Math.round(item.height * scaleY)),
    }));
}

export function snapDesktopCanvasValue(
    value: number,
    step: number = DESKTOP_CANVAS_SNAP_GRID,
): number {
    return step > 0 ? Math.round(value / step) * step : value;
}

function toVisualTransformRect(item: DesktopCanvasTransformRect): DesktopCanvasTransformRect {
    const offsetX = item.pivotAsAnchor ? (item.pivotX ?? 0) * item.width : 0;
    const offsetY = item.pivotAsAnchor ? (item.pivotY ?? 0) * item.height : 0;
    return {
        ...item,
        x: item.x - offsetX,
        y: item.y - offsetY,
    };
}

function fromVisualTransformRect(
    visual: DesktopCanvasRect,
    item: DesktopCanvasTransformRect,
): DesktopCanvasTransformRect {
    const width = Math.max(1, Math.round(visual.width));
    const height = Math.max(1, Math.round(visual.height));
    const offsetX = item.pivotAsAnchor ? (item.pivotX ?? 0) * width : 0;
    const offsetY = item.pivotAsAnchor ? (item.pivotY ?? 0) * height : 0;
    return {
        ...item,
        x: Math.round(visual.x + offsetX),
        y: Math.round(visual.y + offsetY),
        width,
        height,
    };
}

export function resolveDesktopCanvasDirectionalResize(
    startBounds: DesktopCanvasRect,
    handle: DesktopCanvasResizeHandle,
    startPointer: DesktopCanvasPoint,
    currentPointer: DesktopCanvasPoint,
    options: DesktopCanvasDirectionalResizeOptions = {},
): DesktopCanvasRect {
    const dx = currentPointer.x - startPointer.x;
    const dy = currentPointer.y - startPointer.y;
    const snapStep = options.snapStep && options.snapStep > 0 ? options.snapStep : 0;
    const snap = (value: number): number => (snapStep > 0 ? snapDesktopCanvasValue(value, snapStep) : value);

    const west = handle.includes("w");
    const east = handle.includes("e");
    const north = handle.includes("n");
    const south = handle.includes("s");

    const startRight = startBounds.x + startBounds.width;
    const startBottom = startBounds.y + startBounds.height;

    const left = west ? Math.min(startRight - 1, snap(startBounds.x + dx)) : startBounds.x;
    const right = east ? Math.max(startBounds.x + 1, snap(startRight + dx)) : startRight;
    const top = north ? Math.min(startBottom - 1, snap(startBounds.y + dy)) : startBounds.y;
    const bottom = south ? Math.max(startBounds.y + 1, snap(startBottom + dy)) : startBottom;

    let width = Math.max(1, Math.round(right - left));
    let height = Math.max(1, Math.round(bottom - top));
    let x = Math.round(left);
    let y = Math.round(top);

    if (options.keepAspect && startBounds.width > 0 && startBounds.height > 0) {
        const aspect = startBounds.width / startBounds.height;
        if ((west || east) && !(north || south)) {
            height = Math.max(1, Math.round(width / aspect));
        } else if ((north || south) && !(west || east)) {
            width = Math.max(1, Math.round(height * aspect));
        } else {
            const widthDelta = Math.abs(width / startBounds.width - 1);
            const heightDelta = Math.abs(height / startBounds.height - 1);
            if (widthDelta >= heightDelta) {
                height = Math.max(1, Math.round(width / aspect));
            } else {
                width = Math.max(1, Math.round(height * aspect));
            }
        }
        if (west) x = Math.round(startRight - width);
        if (north) y = Math.round(startBottom - height);
    }

    return { x, y, width, height };
}

export function resolveDesktopCanvasGroupBoundsResize(
    items: DesktopCanvasTransformRect[],
    startBounds: DesktopCanvasRect,
    targetBounds: DesktopCanvasRect,
): DesktopCanvasTransformRect[] {
    if (items.length === 0) return [];
    const safeStartWidth = Math.max(1, startBounds.width);
    const safeStartHeight = Math.max(1, startBounds.height);
    const targetWidth = Math.max(1, Math.round(targetBounds.width));
    const targetHeight = Math.max(1, Math.round(targetBounds.height));
    if (items.length === 1) {
        return [fromVisualTransformRect({
            x: targetBounds.x,
            y: targetBounds.y,
            width: targetWidth,
            height: targetHeight,
        }, items[0])];
    }
    const scaleX = targetWidth / safeStartWidth;
    const scaleY = targetHeight / safeStartHeight;
    return items.map((item) => {
        const visual = toVisualTransformRect(item);
        return fromVisualTransformRect({
            x: targetBounds.x + (visual.x - startBounds.x) * scaleX,
            y: targetBounds.y + (visual.y - startBounds.y) * scaleY,
            width: Math.max(1, visual.width * scaleX),
            height: Math.max(1, visual.height * scaleY),
        }, item);
    });
}

export function resolveDesktopCanvasAlignment(
    items: DesktopCanvasTransformRect[],
    mode: DesktopCanvasAlignmentMode,
    primaryId: string,
    canvasBounds?: { width: number; height: number },
): DesktopCanvasTransformRect[] {
    if (items.length === 0) return [];
    if (items.length === 1) {
        const item = items[0];
        if (!canvasBounds || mode === "distributeX" || mode === "distributeY") {
            return [{ ...item }];
        }
        const canvasWidth = Math.max(1, Math.round(canvasBounds.width));
        const canvasHeight = Math.max(1, Math.round(canvasBounds.height));
        const visual = toVisualTransformRect(item);
        let vx = visual.x;
        let vy = visual.y;
        let width = visual.width;
        let height = visual.height;
        if (mode === "left") vx = 0;
        if (mode === "centerX") vx = Math.round((canvasWidth - width) / 2);
        if (mode === "right") vx = canvasWidth - width;
        if (mode === "top") vy = 0;
        if (mode === "centerY") vy = Math.round((canvasHeight - height) / 2);
        if (mode === "bottom") vy = canvasHeight - height;
        if (mode === "sameWidth") width = canvasWidth;
        if (mode === "sameHeight") height = canvasHeight;
        return [fromVisualTransformRect({ x: vx, y: vy, width, height }, item)];
    }

    const visualItems = items.map((item) => toVisualTransformRect(item));
    const bounds = getDesktopCanvasBounds(visualItems)!;
    const primary = visualItems.find((item) => item.id === primaryId) || visualItems[0];
    const visualResult = new Map(visualItems.map((item) => [item.id, { ...item }]));
    if (mode === "distributeX" || mode === "distributeY") {
        if (visualItems.length < 3) return items.map((item) => ({ ...item }));
        const horizontal = mode === "distributeX";
        const sorted = [...visualItems].sort((left, right) => (
            (horizontal ? left.x - right.x : left.y - right.y) || left.id.localeCompare(right.id)
        ));
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const totalSize = sorted.reduce(
            (sum, item) => sum + (horizontal ? item.width : item.height),
            0,
        );
        const span = horizontal
            ? last.x + last.width - first.x
            : last.y + last.height - first.y;
        const gap = (span - totalSize) / (sorted.length - 1);
        let cursor = horizontal ? first.x + first.width : first.y + first.height;
        for (const item of sorted.slice(1, -1)) {
            const target = visualResult.get(item.id)!;
            if (horizontal) target.x = Math.round(cursor + gap);
            else target.y = Math.round(cursor + gap);
            cursor = (horizontal ? target.x + item.width : target.y + item.height);
        }
        return items.map((item) => fromVisualTransformRect(visualResult.get(item.id)!, item));
    }

    for (const item of visualItems) {
        const target = visualResult.get(item.id)!;
        if (mode === "left") target.x = bounds.x;
        if (mode === "centerX") target.x = Math.round(bounds.x + (bounds.width - item.width) / 2);
        if (mode === "right") target.x = bounds.x + bounds.width - item.width;
        if (mode === "top") target.y = bounds.y;
        if (mode === "centerY") target.y = Math.round(bounds.y + (bounds.height - item.height) / 2);
        if (mode === "bottom") target.y = bounds.y + bounds.height - item.height;
        if (mode === "sameWidth") target.width = primary.width;
        if (mode === "sameHeight") target.height = primary.height;
    }
    return items.map((item) => fromVisualTransformRect(visualResult.get(item.id)!, item));
}

export function inferDesktopCanvasSpacing(
    items: DesktopCanvasTransformRect[],
    axis: "x" | "y",
): number {
    if (items.length < 2) return 0;
    const horizontal = axis === "x";
    const sorted = [...items].sort((left, right) => (
        (horizontal ? left.x - right.x : left.y - right.y) || left.id.localeCompare(right.id)
    ));
    for (let index = 1; index < sorted.length; index += 1) {
        const previous = sorted[index - 1];
        const current = sorted[index];
        const gap = horizontal
            ? current.x - previous.x - previous.width
            : current.y - previous.y - previous.height;
        if (gap > 0) return Math.round(gap);
    }
    return 0;
}

export function inferDesktopCanvasColumnCount(items: DesktopCanvasTransformRect[]): number {
    if (items.length < 2) return 1;
    const sorted = [...items].sort((left, right) => (
        left.y - right.y || left.x - right.x || left.id.localeCompare(right.id)
    ));
    for (let index = 1; index < sorted.length; index += 1) {
        if (sorted[index].y - sorted[index - 1].y - sorted[index - 1].height > 0) {
            return index;
        }
    }
    return sorted.length;
}

export function resolveDesktopCanvasCustomArrange(
    items: DesktopCanvasTransformRect[],
    mode: DesktopCanvasCustomArrangeMode,
    options: DesktopCanvasCustomArrangeOptions,
): DesktopCanvasTransformRect[] {
    if (items.length < 2) return items.map((item) => ({ ...item }));
    const result = new Map(items.map((item) => [item.id, { ...item }]));
    if (mode === "rows" || mode === "columns") {
        const horizontal = mode === "columns";
        const sorted = [...items].sort((left, right) => (
            (horizontal ? left.x - right.x : left.y - right.y) || left.id.localeCompare(right.id)
        ));
        for (let index = 1; index < sorted.length; index += 1) {
            const previous = result.get(sorted[index - 1].id)!;
            const current = result.get(sorted[index].id)!;
            if (horizontal) current.x = previous.x + previous.width + Math.round(options.columnSpacing);
            else current.y = previous.y + previous.height + Math.round(options.lineSpacing);
        }
        return items.map((item) => result.get(item.id)!);
    }

    const columnCount = Math.max(1, Math.min(items.length, Math.round(options.columnCount) || 1));
    const baseX = Math.min(...items.map((item) => item.x));
    let rowY = Math.min(...items.map((item) => item.y));
    const pending = [...items].sort((left, right) => (
        left.y - right.y || left.x - right.x || left.id.localeCompare(right.id)
    ));
    while (pending.length > 0) {
        const row = pending.splice(0, columnCount).sort((left, right) => (
            left.x - right.x || left.id.localeCompare(right.id)
        ));
        let columnX = baseX;
        let rowHeight = 0;
        for (const item of row) {
            const target = result.get(item.id)!;
            target.x = columnX;
            target.y = rowY;
            columnX += item.width + Math.round(options.columnSpacing);
            rowHeight = Math.max(rowHeight, item.height);
        }
        rowY += rowHeight + Math.round(options.lineSpacing);
    }
    return items.map((item) => result.get(item.id)!);
}

export function resolveDesktopCanvasRotation(
    startRotation: number,
    center: DesktopCanvasPoint,
    startPointer: DesktopCanvasPoint,
    currentPointer: DesktopCanvasPoint,
    snapStep: number = 1,
): number {
    const startAngle = Math.atan2(startPointer.y - center.y, startPointer.x - center.x);
    const currentAngle = Math.atan2(currentPointer.y - center.y, currentPointer.x - center.x);
    let delta = (currentAngle - startAngle) * 180 / Math.PI;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    return snapDesktopCanvasValue(startRotation + delta, snapStep);
}

export function resolveDesktopCanvasPivot(
    startPosition: DesktopCanvasPoint,
    startPivot: DesktopCanvasPoint,
    size: { width: number; height: number },
    scale: DesktopCanvasPoint,
    rotation: number,
    asAnchor: boolean,
    pointer: DesktopCanvasPoint,
): DesktopCanvasPivotTransform {
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height);
    let pivotX: number;
    let pivotY: number;
    if (asAnchor) {
        const radians = rotation * Math.PI / 180;
        const cos = Math.cos(radians);
        const sin = Math.sin(radians);
        const dx = pointer.x - startPosition.x;
        const dy = pointer.y - startPosition.y;
        pivotX = startPivot.x + (dx * cos + dy * sin) / (width * scale.x);
        pivotY = startPivot.y + (-dx * sin + dy * cos) / (height * scale.y);
    } else {
        pivotX = (pointer.x - startPosition.x) / width;
        pivotY = (pointer.y - startPosition.y) / height;
    }
    pivotX = Math.round(Math.min(1, Math.max(0, pivotX)) * 10_000) / 10_000;
    pivotY = Math.round(Math.min(1, Math.max(0, pivotY)) * 10_000) / 10_000;
    if (!asAnchor) {
        return { x: startPosition.x, y: startPosition.y, pivotX, pivotY };
    }

    const radians = rotation * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const localX = (pivotX - startPivot.x) * width * scale.x;
    const localY = (pivotY - startPivot.y) * height * scale.y;
    return {
        x: Math.round(startPosition.x + localX * cos - localY * sin),
        y: Math.round(startPosition.y + localX * sin + localY * cos),
        pivotX,
        pivotY,
    };
}

export function resolveDesktopCanvasGraphPoint(
    points: number[],
    pointIndex: number,
    pointer: DesktopCanvasPoint,
    snapStep: number = 0,
    shapeLocked = false,
): number[] {
    const result = [...points];
    const offset = pointIndex * 2;
    if (
        !Number.isInteger(pointIndex)
        || pointIndex < 0
        || offset + 1 >= result.length
    ) {
        return result;
    }
    const x = snapStep > 0
        ? snapDesktopCanvasValue(pointer.x, snapStep)
        : Math.round(pointer.x);
    const y = snapStep > 0
        ? snapDesktopCanvasValue(pointer.y, snapStep)
        : Math.round(pointer.y);
    if (shapeLocked) {
        const deltaX = x - result[offset];
        const deltaY = y - result[offset + 1];
        for (let index = 0; index < result.length; index += 2) {
            result[index] += deltaX;
            result[index + 1] += deltaY;
        }
    } else {
        result[offset] = x;
        result[offset + 1] = y;
    }
    return result;
}

export function insertDesktopCanvasPolygonPoint(
    points: number[],
    afterIndex: number,
    point?: DesktopCanvasPoint,
): number[] {
    if (points.length < 6 || points.length % 2 !== 0) return [...points];
    const count = points.length / 2;
    if (!Number.isInteger(afterIndex) || afterIndex < 0 || afterIndex >= count) {
        return [...points];
    }
    const nextIndex = (afterIndex + 1) % count;
    const inserted = point
        ? { x: Math.round(point.x), y: Math.round(point.y) }
        : {
            x: Math.round((points[afterIndex * 2] + points[nextIndex * 2]) / 2),
            y: Math.round((points[afterIndex * 2 + 1] + points[nextIndex * 2 + 1]) / 2),
        };
    const result = [...points];
    result.splice((afterIndex + 1) * 2, 0, inserted.x, inserted.y);
    return result;
}

export function removeDesktopCanvasPolygonPoint(
    points: number[],
    pointIndex: number,
): number[] | null {
    if (points.length < 8 || points.length % 2 !== 0) return null;
    const count = points.length / 2;
    if (!Number.isInteger(pointIndex) || pointIndex < 0 || pointIndex >= count) return null;
    const result = [...points];
    result.splice(pointIndex * 2, 2);
    return result;
}

export function resolveDesktopCanvasRegularPolygonDistance(
    pointer: DesktopCanvasPoint,
    width: number,
    height: number,
): number {
    const radius = Math.max(1, Math.min(width, height) / 2);
    const distance = Math.hypot(pointer.x - radius, pointer.y - radius) / radius;
    return Math.round(Math.min(1, Math.max(0, distance)) * 10_000) / 10_000;
}

export function resolveDesktopCanvasSharedValue<T>(values: T[]): T | undefined {
    if (values.length === 0) return undefined;
    const first = values[0];
    return values.every((value) => value === first) ? first : undefined;
}

export function resolveDesktopCanvasGroupRotation(
    items: DesktopCanvasRotationTransform[],
    center: DesktopCanvasPoint,
    deltaDegrees: number,
): DesktopCanvasRotationTransform[] {
    if (items.length === 1) {
        return [{ ...items[0], rotation: items[0].rotation + deltaDegrees }];
    }
    const radians = deltaDegrees * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return items.map((item) => {
        const dx = item.x - center.x;
        const dy = item.y - center.y;
        return {
            id: item.id,
            x: Math.round(center.x + dx * cos - dy * sin),
            y: Math.round(center.y + dx * sin + dy * cos),
            rotation: item.rotation + deltaDegrees,
        };
    });
}

export function getDesktopCanvasMarqueeSelection(
    bounds: DesktopCanvasSelectableRect[],
    marquee: DesktopCanvasRect,
): string[] {
    const right = marquee.x + marquee.width;
    const bottom = marquee.y + marquee.height;
    return bounds
        .filter((item) => (
            item.x < right
            && item.x + item.width > marquee.x
            && item.y < bottom
            && item.y + item.height > marquee.y
        ))
        .map((item) => item.id);
}

export function getDesktopCanvasNudge(
    key: string,
    coarse: boolean,
): DesktopCanvasPoint | null {
    const step = coarse ? 10 : 1;
    if (key === "ArrowLeft") return { x: -step, y: 0 };
    if (key === "ArrowRight") return { x: step, y: 0 };
    if (key === "ArrowUp") return { x: 0, y: -step };
    if (key === "ArrowDown") return { x: 0, y: step };
    return null;
}
