import type {
    DisplayNodeEditableProps,
    EditorCommandOperation,
    EditorComponentSelector,
    GroupEditableProperties,
    SetDisplayNodePropsCommand,
    SetDisplayNodePropsOperation,
} from "../model/EditorCommand";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotDisplayNode,
} from "../model/ProjectSnapshot";
import {
    cloneJson,
    findComponent,
    findDisplayNode,
    findNamedController,
    findResource,
    type UamDisplayNodeLike,
    type UamGearLike,
} from "../commands/AuthoringTransactionSupport";

export const GROUP_LAYOUT_NONE = 0;
export const GROUP_LAYOUT_HORIZONTAL = 1;
export const GROUP_LAYOUT_VERTICAL = 2;
export const GROUP_MAIN_GRID_MIN_SIZE = 50;

export interface GroupSolverProperties {
    layout: number;
    lineGap: number;
    columnGap: number;
    advanced: boolean;
    excludeInvisibles: boolean;
    autoSizeDisabled: boolean;
    mainGridIndex: number;
}

export interface GroupSolverNode {
    id: string;
    type: string;
    group: string;
    x: number;
    y: number;
    width: number;
    height: number;
    pivotX?: number;
    pivotY?: number;
    pivotAsAnchor?: boolean;
    rotation?: number;
    visible?: boolean;
    minSize?: { width: number; height: number };
    maxSize?: { width: number; height: number };
    groupProperties?: GroupSolverProperties;
}

export interface GroupSolverNodePatch {
    nodeId: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    rotation?: number;
}

export interface GroupSolverTranslationTarget {
    nodeId: string;
    x: number;
    y: number;
}

export interface GroupSolverResizeTarget {
    nodeId: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

interface MutableSolverNode {
    id: string;
    type: string;
    group: string;
    x: number;
    y: number;
    width: number;
    height: number;
    pivotX: number;
    pivotY: number;
    pivotAsAnchor: boolean;
    rotation: number;
    visible: boolean;
    minSize: { width: number; height: number };
    maxSize: { width: number; height: number };
    groupProperties?: GroupSolverProperties;
}

interface SolverGraph {
    state: MutableSolverNode[];
    byId: Map<string, MutableSolverNode>;
    childrenByGroup: Map<string, MutableSolverNode[]>;
}

export function isGroupSolverNode(node: Pick<GroupSolverNode, "type"> | null | undefined): boolean {
    return node?.type === "GGroup";
}

export function getEffectiveGroupLayout(node: GroupSolverNode | MutableSolverNode | null | undefined): number {
    if (!node || !isGroupSolverNode(node)) return GROUP_LAYOUT_NONE;
    const props = node.groupProperties;
    if (!props || !props.advanced) return GROUP_LAYOUT_NONE;
    return props.layout === GROUP_LAYOUT_HORIZONTAL || props.layout === GROUP_LAYOUT_VERTICAL
        ? props.layout
        : GROUP_LAYOUT_NONE;
}

export function getSolverNodeXMin(node: Pick<GroupSolverNode, "x" | "width" | "pivotX" | "pivotAsAnchor">): number {
    return node.pivotAsAnchor ? node.x - (node.pivotX ?? 0) * node.width : node.x;
}

export function getSolverNodeYMin(node: Pick<GroupSolverNode, "y" | "height" | "pivotY" | "pivotAsAnchor">): number {
    return node.pivotAsAnchor ? node.y - (node.pivotY ?? 0) * node.height : node.y;
}

function setMutableNodeXMin(node: MutableSolverNode, xMin: number): void {
    node.x = Math.round(node.pivotAsAnchor ? xMin + node.pivotX * node.width : xMin);
}

function setMutableNodeYMin(node: MutableSolverNode, yMin: number): void {
    node.y = Math.round(node.pivotAsAnchor ? yMin + node.pivotY * node.height : yMin);
}

function clampChildDimension(value: number, minVal: number, maxVal: number): number {
    const safeMin = Math.max(1, Number.isFinite(minVal) && minVal > 0 ? Math.round(minVal) : 1);
    const safeMax = Number.isFinite(maxVal) && maxVal > 0 ? Math.max(safeMin, Math.round(maxVal)) : Number.POSITIVE_INFINITY;
    const rounded = Number.isFinite(value) ? Math.round(value) : safeMin;
    return Math.min(safeMax, Math.max(safeMin, rounded));
}

function cloneToMutableNodes(nodes: readonly GroupSolverNode[]): MutableSolverNode[] {
    return nodes.map((node) => ({
        id: node.id,
        type: node.type,
        group: node.group || "",
        x: Math.round(Number(node.x) || 0),
        y: Math.round(Number(node.y) || 0),
        width: Math.max(0, Math.round(Number(node.width) || 0)),
        height: Math.max(0, Math.round(Number(node.height) || 0)),
        pivotX: Number.isFinite(node.pivotX) ? Number(node.pivotX) : 0,
        pivotY: Number.isFinite(node.pivotY) ? Number(node.pivotY) : 0,
        pivotAsAnchor: Boolean(node.pivotAsAnchor),
        rotation: Math.round(Number(node.rotation) || 0),
        visible: node.visible !== false,
        minSize: {
            width: Math.max(0, Number(node.minSize?.width) || 0),
            height: Math.max(0, Number(node.minSize?.height) || 0),
        },
        maxSize: {
            width: Math.max(0, Number(node.maxSize?.width) || 0),
            height: Math.max(0, Number(node.maxSize?.height) || 0),
        },
        ...(node.groupProperties ? { groupProperties: { ...node.groupProperties } } : {}),
    }));
}

function buildSolverGraph(state: MutableSolverNode[]): SolverGraph {
    const byId = new Map<string, MutableSolverNode>();
    const childrenByGroup = new Map<string, MutableSolverNode[]>();
    for (const node of state) {
        byId.set(node.id, node);
    }
    for (const node of state) {
        if (!node.group) continue;
        const parent = byId.get(node.group);
        if (!parent || !isGroupSolverNode(parent)) continue;
        let list = childrenByGroup.get(node.group);
        if (!list) {
            list = [];
            childrenByGroup.set(node.group, list);
        }
        list.push(node);
    }
    return { state, byId, childrenByGroup };
}

function rebuildChildrenIndex(graph: SolverGraph): void {
    graph.childrenByGroup.clear();
    for (const node of graph.state) {
        if (!node.group) continue;
        const parent = graph.byId.get(node.group);
        if (!parent || !isGroupSolverNode(parent)) continue;
        let list = graph.childrenByGroup.get(node.group);
        if (!list) {
            list = [];
            graph.childrenByGroup.set(node.group, list);
        }
        list.push(node);
    }
}

export function collectGroupDescendantIds(
    nodes: readonly Pick<GroupSolverNode, "id" | "type" | "group">[],
    rootIds: Iterable<string>,
): string[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const childrenByGroup = new Map<string, string[]>();
    for (const node of nodes) {
        if (!node.group) continue;
        const parent = byId.get(node.group);
        if (!parent || !isGroupSolverNode(parent)) continue;
        let list = childrenByGroup.get(node.group);
        if (!list) {
            list = [];
            childrenByGroup.set(node.group, list);
        }
        list.push(node.id);
    }

    const descendants: string[] = [];
    const visited = new Set<string>();
    const queue: string[] = [];
    for (const rootId of rootIds) {
        if (!rootId || visited.has(rootId)) continue;
        visited.add(rootId);
        queue.push(rootId);
    }
    while (queue.length > 0) {
        const currentId = queue.shift()!;
        const children = childrenByGroup.get(currentId);
        if (!children) continue;
        for (const childId of children) {
            if (visited.has(childId)) continue;
            visited.add(childId);
            descendants.push(childId);
            queue.push(childId);
        }
    }
    return descendants;
}

export function getTopLevelSelectedNodeIds(
    nodes: readonly Pick<GroupSolverNode, "id" | "type" | "group">[],
    selectedIds: readonly string[],
): string[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const selectedSet = new Set(selectedIds);
    const result: string[] = [];
    const seen = new Set<string>();
    for (const id of selectedIds) {
        if (seen.has(id) || !byId.has(id)) continue;
        let ancestorSelected = false;
        const visited = new Set<string>([id]);
        let cursor = byId.get(id)?.group || "";
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            if (selectedSet.has(cursor)) {
                ancestorSelected = true;
                break;
            }
            const parent = byId.get(cursor);
            if (!parent || !isGroupSolverNode(parent)) break;
            cursor = parent.group || "";
        }
        if (!ancestorSelected) {
            seen.add(id);
            result.push(id);
        }
    }
    return result;
}

export function getAncestorGroupIds(
    nodes: readonly Pick<GroupSolverNode, "id" | "type" | "group">[],
    nodeIds: Iterable<string>,
): Set<string> {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const ancestors = new Set<string>();
    for (const nodeId of nodeIds) {
        const visited = new Set<string>([nodeId]);
        let cursor = byId.get(nodeId)?.group || "";
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            const parent = byId.get(cursor);
            if (!parent || !isGroupSolverNode(parent)) break;
            ancestors.add(parent.id);
            cursor = parent.group || "";
        }
    }
    return ancestors;
}

export function resolveGroupNodeHitTarget(
    nodes: readonly Pick<GroupSolverNode, "id" | "type" | "group">[],
    hitNodeId: string,
    activeGroupId = "",
): string | null {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    if (!byId.has(hitNodeId)) return null;

    const chain: string[] = [hitNodeId];
    const visited = new Set<string>([hitNodeId]);
    let cursor = byId.get(hitNodeId)?.group || "";
    while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        const parent = byId.get(cursor);
        if (!parent || !isGroupSolverNode(parent)) break;
        chain.push(parent.id);
        cursor = parent.group || "";
    }

    if (!activeGroupId) {
        return chain[chain.length - 1] ?? null;
    }

    const activeIndex = chain.indexOf(activeGroupId);
    if (activeIndex <= 0) return null;
    return chain[activeIndex - 1] ?? null;
}

function getGroupDepth(byId: Map<string, MutableSolverNode>, groupId: string): number {
    let depth = 0;
    const visited = new Set<string>([groupId]);
    let cursor = byId.get(groupId)?.group || "";
    while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        const parent = byId.get(cursor);
        if (!parent || !isGroupSolverNode(parent)) break;
        depth += 1;
        cursor = parent.group || "";
    }
    return depth;
}

function translateSubtree(
    graph: SolverGraph,
    rootId: string,
    dx: number,
    dy: number,
    visited = new Set<string>(),
): void {
    const roundDx = Math.round(dx);
    const roundDy = Math.round(dy);
    if (roundDx === 0 && roundDy === 0) return;
    const node = graph.byId.get(rootId);
    if (!node || visited.has(rootId)) return;
    visited.add(rootId);
    node.x = Math.round(node.x + roundDx);
    node.y = Math.round(node.y + roundDy);
    if (!isGroupSolverNode(node)) return;
    const children = graph.childrenByGroup.get(rootId);
    if (!children) return;
    for (const child of children) {
        translateSubtree(graph, child.id, roundDx, roundDy, visited);
    }
}

function updateGroupBounds(graph: SolverGraph, groupId: string): void {
    const group = graph.byId.get(groupId);
    if (!group || !isGroupSolverNode(group)) return;
    const children = graph.childrenByGroup.get(groupId);
    if (!children || children.length === 0) return;

    const layout = getEffectiveGroupLayout(group);
    const excludeInvisibles = Boolean(group.groupProperties?.excludeInvisibles);
    let ax = Number.POSITIVE_INFINITY;
    let ay = Number.POSITIVE_INFINITY;
    let ar = Number.NEGATIVE_INFINITY;
    let ab = Number.NEGATIVE_INFINITY;
    let included = 0;

    for (const child of children) {
        if (layout !== GROUP_LAYOUT_NONE && excludeInvisibles && !child.visible) continue;
        const xMin = getSolverNodeXMin(child);
        const yMin = getSolverNodeYMin(child);
        ax = Math.min(ax, xMin);
        ay = Math.min(ay, yMin);
        ar = Math.max(ar, xMin + child.width);
        ab = Math.max(ab, yMin + child.height);
        included += 1;
    }

    if (included === 0) return;
    group.x = Math.round(ax);
    group.y = Math.round(ay);
    group.width = Math.max(1, Math.round(ar - ax));
    group.height = Math.max(1, Math.round(ab - ay));
}

function handleGroupLayout(graph: SolverGraph, groupId: string): void {
    const group = graph.byId.get(groupId);
    const layout = getEffectiveGroupLayout(group);
    if (!group || layout === GROUP_LAYOUT_NONE) return;

    const props = group.groupProperties!;
    const children = graph.childrenByGroup.get(groupId);
    if (!children || children.length === 0) return;

    if (layout === GROUP_LAYOUT_HORIZONTAL) {
        let curX = group.x;
        for (const child of children) {
            if (props.excludeInvisibles && !child.visible) continue;
            const dx = Math.round(curX - getSolverNodeXMin(child));
            if (dx !== 0) translateSubtree(graph, child.id, dx, 0);
            if (child.width !== 0) curX += child.width + props.columnGap;
        }
    } else if (layout === GROUP_LAYOUT_VERTICAL) {
        let curY = group.y;
        for (const child of children) {
            if (props.excludeInvisibles && !child.visible) continue;
            const dy = Math.round(curY - getSolverNodeYMin(child));
            if (dy !== 0) translateSubtree(graph, child.id, 0, dy);
            if (child.height !== 0) curY += child.height + props.lineGap;
        }
    }
}

function resizeSingleChildKeepingTopLeft(
    graph: SolverGraph,
    child: MutableSolverNode,
    nextWidth: number,
    nextHeight: number,
    visited: Set<string>,
): void {
    const xMin = getSolverNodeXMin(child);
    const yMin = getSolverNodeYMin(child);
    const clampedW = clampChildDimension(nextWidth, child.minSize.width, child.maxSize.width);
    const clampedH = clampChildDimension(nextHeight, child.minSize.height, child.maxSize.height);
    if (isGroupSolverNode(child)) {
        resizeGroupSubtree(
            graph,
            child.id,
            { x: xMin, y: yMin, width: clampedW, height: clampedH },
            visited,
        );
        return;
    }
    child.width = clampedW;
    child.height = clampedH;
    setMutableNodeXMin(child, xMin);
    setMutableNodeYMin(child, yMin);
}

function resizeGroupSubtree(
    graph: SolverGraph,
    groupId: string,
    targetRect: { x: number; y: number; width: number; height: number },
    visited = new Set<string>(),
): void {
    const group = graph.byId.get(groupId);
    if (!group || !isGroupSolverNode(group) || visited.has(groupId)) return;
    visited.add(groupId);

    const oldX = group.x;
    const oldY = group.y;
    const oldW = Math.max(1, group.width);
    const oldH = Math.max(1, group.height);
    const newX = Math.round(targetRect.x);
    const newY = Math.round(targetRect.y);
    const newW = Math.max(1, Math.round(targetRect.width));
    const newH = Math.max(1, Math.round(targetRect.height));

    const originDx = newX - oldX;
    const originDy = newY - oldY;
    if (originDx !== 0 || originDy !== 0) {
        translateSubtree(graph, groupId, originDx, originDy);
    }

    const dw = newW - oldW;
    const dh = newH - oldH;
    group.width = newW;
    group.height = newH;

    const children = graph.childrenByGroup.get(groupId);
    if (!children || children.length === 0) return;

    const layout = getEffectiveGroupLayout(group);
    if (layout === GROUP_LAYOUT_HORIZONTAL || layout === GROUP_LAYOUT_VERTICAL) {
        const props = group.groupProperties!;
        const excludeInvisibles = Boolean(props.excludeInvisibles);
        const mainGridIndex = props.mainGridIndex;
        const columnGap = props.columnGap;
        const lineGap = props.lineGap;

        let numChildren = 0;
        let totalSize = 0;
        let mainChildIndex = -1;
        for (let index = 0; index < children.length; index += 1) {
            const child = children[index];
            if (!excludeInvisibles || child.visible) {
                if (index === mainGridIndex) mainChildIndex = index;
                numChildren += 1;
                totalSize += layout === GROUP_LAYOUT_HORIZONTAL ? child.width : child.height;
            }
        }
        if (numChildren === 0) return;

        const percents = new Array<number>(children.length).fill(0);
        if (mainChildIndex !== -1) {
            const mainChild = children[mainChildIndex];
            const mainOrigSize = layout === GROUP_LAYOUT_HORIZONTAL ? mainChild.width : mainChild.height;
            totalSize += GROUP_MAIN_GRID_MIN_SIZE - mainOrigSize;
            const safeTotal = Math.max(1, totalSize);
            totalSize = safeTotal;
            percents[mainChildIndex] = GROUP_MAIN_GRID_MIN_SIZE / safeTotal;
        }
        for (let index = 0; index < children.length; index += 1) {
            if (index === mainChildIndex) continue;
            const child = children[index];
            if (excludeInvisibles && !child.visible) {
                percents[index] = 0;
                continue;
            }
            const axisSize = layout === GROUP_LAYOUT_HORIZONTAL ? child.width : child.height;
            percents[index] = totalSize > 0 ? axisSize / totalSize : 1 / numChildren;
        }

        let remainPercent = 1;
        let priorHandled = false;
        if (layout === GROUP_LAYOUT_HORIZONTAL) {
            let remainSize = newW - (numChildren - 1) * columnGap;
            if (mainChildIndex !== -1 && remainSize >= totalSize) {
                const mainChild = children[mainChildIndex];
                const mainW = remainSize - (totalSize - GROUP_MAIN_GRID_MIN_SIZE);
                resizeSingleChildKeepingTopLeft(graph, mainChild, mainW, mainChild.height + dh, visited);
                remainSize -= mainChild.width;
                remainPercent -= percents[mainChildIndex];
                priorHandled = true;
            }
            let curX = group.x;
            for (let index = 0; index < children.length; index += 1) {
                const child = children[index];
                if (excludeInvisibles && !child.visible) {
                    if (dh !== 0) {
                        resizeSingleChildKeepingTopLeft(graph, child, child.width, child.height + dh, visited);
                    }
                    continue;
                }
                if (!priorHandled || index !== mainChildIndex) {
                    const targetW = remainPercent > 1e-6
                        ? Math.round((percents[index] / remainPercent) * remainSize)
                        : Math.round(remainSize);
                    resizeSingleChildKeepingTopLeft(graph, child, targetW, child.height + dh, visited);
                    remainPercent -= percents[index];
                    remainSize -= child.width;
                }
                const dx = Math.round(curX - getSolverNodeXMin(child));
                if (dx !== 0) translateSubtree(graph, child.id, dx, 0);
                if (child.width !== 0) curX += child.width + columnGap;
            }
        } else {
            let remainSize = newH - (numChildren - 1) * lineGap;
            if (mainChildIndex !== -1 && remainSize >= totalSize) {
                const mainChild = children[mainChildIndex];
                const mainH = remainSize - (totalSize - GROUP_MAIN_GRID_MIN_SIZE);
                resizeSingleChildKeepingTopLeft(graph, mainChild, mainChild.width + dw, mainH, visited);
                remainSize -= mainChild.height;
                remainPercent -= percents[mainChildIndex];
                priorHandled = true;
            }
            let curY = group.y;
            for (let index = 0; index < children.length; index += 1) {
                const child = children[index];
                if (excludeInvisibles && !child.visible) {
                    if (dw !== 0) {
                        resizeSingleChildKeepingTopLeft(graph, child, child.width + dw, child.height, visited);
                    }
                    continue;
                }
                if (!priorHandled || index !== mainChildIndex) {
                    const targetH = remainPercent > 1e-6
                        ? Math.round((percents[index] / remainPercent) * remainSize)
                        : Math.round(remainSize);
                    resizeSingleChildKeepingTopLeft(graph, child, child.width + dw, targetH, visited);
                    remainPercent -= percents[index];
                    remainSize -= child.height;
                }
                const dy = Math.round(curY - getSolverNodeYMin(child));
                if (dy !== 0) translateSubtree(graph, child.id, 0, dy);
                if (child.height !== 0) curY += child.height + lineGap;
            }
        }

        if (!props.autoSizeDisabled) {
            updateGroupBounds(graph, groupId);
        }
        return;
    }

    // Non-layout group (layout === 0): proportional bounds scaling across members
    const scaleX = newW / oldW;
    const scaleY = newH / oldH;
    for (const child of children) {
        const oldChildXMin = getSolverNodeXMin(child);
        const oldChildYMin = getSolverNodeYMin(child);
        const nextChildXMin = Math.round(group.x + (oldChildXMin - group.x) * scaleX);
        const nextChildYMin = Math.round(group.y + (oldChildYMin - group.y) * scaleY);
        const nextChildW = clampChildDimension(child.width * scaleX, child.minSize.width, child.maxSize.width);
        const nextChildH = clampChildDimension(child.height * scaleY, child.minSize.height, child.maxSize.height);
        if (isGroupSolverNode(child)) {
            resizeGroupSubtree(
                graph,
                child.id,
                { x: nextChildXMin, y: nextChildYMin, width: nextChildW, height: nextChildH },
                visited,
            );
        } else {
            child.width = nextChildW;
            child.height = nextChildH;
            setMutableNodeXMin(child, nextChildXMin);
            setMutableNodeYMin(child, nextChildYMin);
        }
    }
    updateGroupBounds(graph, groupId);
}

function refreshGroupsBottomUp(graph: SolverGraph, dirtyGroupIds: Iterable<string>): void {
    const affected = new Set<string>();
    for (const groupId of dirtyGroupIds) {
        if (!groupId) continue;
        const visited = new Set<string>();
        let cursor = groupId;
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            const node = graph.byId.get(cursor);
            if (!node || !isGroupSolverNode(node)) break;
            affected.add(node.id);
            cursor = node.group || "";
        }
    }
    if (affected.size === 0) return;

    const ordered = [...affected].sort((left, right) => (
        getGroupDepth(graph.byId, right) - getGroupDepth(graph.byId, left)
    ));
    for (const groupId of ordered) {
        const group = graph.byId.get(groupId);
        if (!group || !isGroupSolverNode(group)) continue;
        const layout = getEffectiveGroupLayout(group);
        if (layout !== GROUP_LAYOUT_NONE) {
            if (group.groupProperties?.autoSizeDisabled) {
                resizeGroupSubtree(graph, groupId, {
                    x: group.x,
                    y: group.y,
                    width: Math.max(1, group.width),
                    height: Math.max(1, group.height),
                });
            } else {
                handleGroupLayout(graph, groupId);
                updateGroupBounds(graph, groupId);
            }
        } else {
            updateGroupBounds(graph, groupId);
        }
    }
}

function diffSolverNodes(
    originalNodes: readonly GroupSolverNode[],
    mutatedNodes: readonly MutableSolverNode[],
): GroupSolverNodePatch[] {
    const patches: GroupSolverNodePatch[] = [];
    for (let index = 0; index < originalNodes.length; index += 1) {
        const orig = originalNodes[index];
        const next = mutatedNodes[index];
        if (!next || orig.id !== next.id) continue;
        const origX = Math.round(Number(orig.x) || 0);
        const origY = Math.round(Number(orig.y) || 0);
        const origW = Math.max(0, Math.round(Number(orig.width) || 0));
        const origH = Math.max(0, Math.round(Number(orig.height) || 0));
        const origRot = Math.round(Number(orig.rotation) || 0);

        const posChanged = next.x !== origX || next.y !== origY;
        const sizeChanged = next.width !== origW || next.height !== origH;
        const rotChanged = !isGroupSolverNode(orig) && next.rotation !== origRot;
        if (!posChanged && !sizeChanged && !rotChanged) continue;

        const patch: GroupSolverNodePatch = { nodeId: orig.id };
        if (posChanged) {
            patch.x = next.x;
            patch.y = next.y;
        }
        if (sizeChanged) {
            patch.width = next.width;
            patch.height = next.height;
        }
        if (rotChanged) {
            patch.rotation = next.rotation;
        }
        patches.push(patch);
    }
    return patches;
}

export function solveGroupTranslation(
    nodes: readonly GroupSolverNode[],
    movedTargets: readonly GroupSolverTranslationTarget[],
): GroupSolverNodePatch[] {
    if (movedTargets.length === 0) return [];
    const graph = buildSolverGraph(cloneToMutableNodes(nodes));
    const targetById = new Map(movedTargets.map((target) => [target.nodeId, target]));
    const topLevelIds = getTopLevelSelectedNodeIds(nodes, movedTargets.map((target) => target.nodeId));
    if (topLevelIds.length === 0) return [];

    for (const nodeId of topLevelIds) {
        const node = graph.byId.get(nodeId);
        const target = targetById.get(nodeId);
        if (!node || !target) continue;
        const dx = Math.round(target.x) - node.x;
        const dy = Math.round(target.y) - node.y;
        translateSubtree(graph, nodeId, dx, dy);
    }

    const dirtyAncestors = getAncestorGroupIds(nodes, topLevelIds);
    if (dirtyAncestors.size > 0) {
        refreshGroupsBottomUp(graph, dirtyAncestors);
    }
    return diffSolverNodes(nodes, graph.state);
}

export function solveGroupResize(
    nodes: readonly GroupSolverNode[],
    resizedTargets: readonly GroupSolverResizeTarget[],
): GroupSolverNodePatch[] {
    if (resizedTargets.length === 0) return [];
    const graph = buildSolverGraph(cloneToMutableNodes(nodes));
    const targetById = new Map(resizedTargets.map((target) => [target.nodeId, target]));
    const topLevelIds = getTopLevelSelectedNodeIds(nodes, resizedTargets.map((target) => target.nodeId));
    if (topLevelIds.length === 0) return [];

    for (const nodeId of topLevelIds) {
        const node = graph.byId.get(nodeId);
        const target = targetById.get(nodeId);
        if (!node || !target) continue;
        const nextX = Math.round(target.x);
        const nextY = Math.round(target.y);
        const nextW = Math.max(1, Math.round(target.width));
        const nextH = Math.max(1, Math.round(target.height));
        if (isGroupSolverNode(node)) {
            if (nextW === node.width && nextH === node.height) {
                translateSubtree(graph, nodeId, nextX - node.x, nextY - node.y);
            } else {
                resizeGroupSubtree(graph, nodeId, { x: nextX, y: nextY, width: nextW, height: nextH });
            }
        } else {
            node.x = nextX;
            node.y = nextY;
            node.width = nextW;
            node.height = nextH;
        }
    }

    const dirtyAncestors = getAncestorGroupIds(nodes, topLevelIds);
    if (dirtyAncestors.size > 0) {
        refreshGroupsBottomUp(graph, dirtyAncestors);
    }
    return diffSolverNodes(nodes, graph.state);
}

export function solveGroupRotation(
    nodes: readonly GroupSolverNode[],
    selectedIds: readonly string[],
    center: { x: number; y: number },
    deltaDegrees: number,
): GroupSolverNodePatch[] {
    const delta = Math.round(deltaDegrees);
    if (delta === 0 || selectedIds.length === 0) return [];
    const graph = buildSolverGraph(cloneToMutableNodes(nodes));

    const leafIds = new Set<string>();
    const dirtyGroups = new Set<string>();
    let hasGroupInSelection = false;

    for (const selectedId of selectedIds) {
        const node = graph.byId.get(selectedId);
        if (!node) continue;
        if (isGroupSolverNode(node)) {
            hasGroupInSelection = true;
            dirtyGroups.add(node.id);
            for (const descendantId of collectGroupDescendantIds(nodes, [node.id])) {
                const descendant = graph.byId.get(descendantId);
                if (!descendant) continue;
                if (isGroupSolverNode(descendant)) dirtyGroups.add(descendant.id);
                else leafIds.add(descendant.id);
            }
        } else {
            leafIds.add(node.id);
        }
    }
    if (leafIds.size === 0) return [];

    const singleLeafWithoutGroup = !hasGroupInSelection && selectedIds.length === 1 && leafIds.size === 1;
    const radians = (delta * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);

    for (const leafId of leafIds) {
        const leaf = graph.byId.get(leafId);
        if (!leaf) continue;
        if (singleLeafWithoutGroup) {
            leaf.rotation = Math.round(leaf.rotation + delta);
        } else {
            const dx = leaf.x - center.x;
            const dy = leaf.y - center.y;
            leaf.x = Math.round(center.x + dx * cos - dy * sin);
            leaf.y = Math.round(center.y + dx * sin + dy * cos);
            leaf.rotation = Math.round(leaf.rotation + delta);
        }
    }

    for (const ancestorId of getAncestorGroupIds(nodes, [...leafIds, ...selectedIds])) {
        dirtyGroups.add(ancestorId);
    }
    if (dirtyGroups.size > 0) {
        refreshGroupsBottomUp(graph, dirtyGroups);
    }
    return diffSolverNodes(nodes, graph.state);
}

export function solveGroupLayoutAndBounds(
    nodes: readonly GroupSolverNode[],
    dirtyGroupIds: Iterable<string>,
): GroupSolverNodePatch[] {
    const graph = buildSolverGraph(cloneToMutableNodes(nodes));
    refreshGroupsBottomUp(graph, dirtyGroupIds);
    return diffSolverNodes(nodes, graph.state);
}

export function resolveUamNodeEffectiveSize(
    projectValue: unknown,
    ownerPackageId: string,
    node: UamDisplayNodeLike,
): { width: number; height: number } {
    const rawW = Math.max(0, Number(node.size?.width ?? 0) || 0);
    const rawH = Math.max(0, Number(node.size?.height ?? 0) || 0);
    if ((rawW > 0 && rawH > 0) || !projectValue || !ownerPackageId) {
        return { width: rawW, height: rawH };
    }
    const resourceId = String(node.resource?.resourceId || "");
    if (!resourceId) return { width: rawW, height: rawH };
    const targetPackageId = String(node.resource?.packageId || ownerPackageId);
    const resource = findResource(projectValue, { packageId: targetPackageId, resourceId });
    const sourceSize = resource?.kind === "component" ? resource.component?.size : resource?.dimensions;
    const srcW = Math.max(0, Number(sourceSize?.width ?? 0) || 0);
    const srcH = Math.max(0, Number(sourceSize?.height ?? 0) || 0);
    return {
        width: rawW > 0 ? rawW : srcW,
        height: rawH > 0 ? rawH : srcH,
    };
}

export function resolveSnapshotNodeEffectiveSize(
    snapshot: EditorProjectSnapshot,
    ownerPackageId: string,
    node: ProjectSnapshotDisplayNode,
): { width: number; height: number } {
    const rawW = Math.max(0, Number(node.width) || 0);
    const rawH = Math.max(0, Number(node.height) || 0);
    if ((rawW > 0 && rawH > 0) || !node.src) {
        return { width: rawW, height: rawH };
    }
    const targetPkgId = node.srcPackageId || ownerPackageId;
    const targetPkg = snapshot.packages.find((pkg) => pkg.id === targetPkgId);
    if (!targetPkg) return { width: rawW, height: rawH };
    const resource = targetPkg.resources?.find((res) => res.id === node.src);
    const comp = targetPkg.components?.find((candidate) => candidate.id === node.src);
    const srcW = Math.max(0, Number(resource?.width || comp?.width || 0) || 0);
    const srcH = Math.max(0, Number(resource?.height || comp?.height || 0) || 0);
    return {
        width: rawW > 0 ? rawW : srcW,
        height: rawH > 0 ? rawH : srcH,
    };
}

export function uamDisplayNodesToSolverNodes(
    displayList: readonly UamDisplayNodeLike[],
    projectValue?: unknown,
    ownerPackageId = "",
): GroupSolverNode[] {
    return displayList.map((node) => {
        const isGroup = node.kind === "group";
        const effectiveSize = projectValue && ownerPackageId
            ? resolveUamNodeEffectiveSize(projectValue, ownerPackageId, node)
            : {
                width: Number(node.size?.width ?? 0),
                height: Number(node.size?.height ?? 0),
            };
        const groupProperties: GroupSolverProperties | undefined = isGroup
            ? {
                layout: Number(node.layout ?? 0),
                lineGap: Number(node.lineGap ?? 0),
                columnGap: Number(node.columnGap ?? 0),
                advanced: Boolean(node.advanced),
                excludeInvisibles: Boolean(node.excludeInvisibles),
                autoSizeDisabled: Boolean(node.autoSizeDisabled),
                mainGridIndex: Number(node.mainGridIndex ?? -1),
            }
            : undefined;
        return {
            id: String(node.id || ""),
            type: isGroup ? "GGroup" : String(node.kind || ""),
            group: String(node.group || ""),
            x: Number(node.position?.x ?? 0),
            y: Number(node.position?.y ?? 0),
            width: effectiveSize.width,
            height: effectiveSize.height,
            pivotX: Number(node.pivot?.x ?? 0),
            pivotY: Number(node.pivot?.y ?? 0),
            pivotAsAnchor: Boolean(node.pivotAsAnchor),
            rotation: Number(node.rotation ?? 0),
            visible: node.visible !== false,
            minSize: {
                width: Number(node.minSize?.width ?? 0),
                height: Number(node.minSize?.height ?? 0),
            },
            maxSize: {
                width: Number(node.maxSize?.width ?? 0),
                height: Number(node.maxSize?.height ?? 0),
            },
            ...(groupProperties ? { groupProperties } : {}),
        };
    });
}

export function createGroupSyncUamOperations(
    componentSelector: EditorComponentSelector,
    projectedDisplayList: readonly UamDisplayNodeLike[],
    dirtyGroupIds: Iterable<string>,
    createOpId: (prefix: string) => string,
    projectValue?: unknown,
): {
    forwardOperations: SetDisplayNodePropsOperation[];
    inverseOperations: SetDisplayNodePropsOperation[];
} {
    const solverNodes = uamDisplayNodesToSolverNodes(
        projectedDisplayList,
        projectValue,
        componentSelector.packageId,
    );
    const patches = solveGroupLayoutAndBounds(solverNodes, dirtyGroupIds);
    if (patches.length === 0) {
        return { forwardOperations: [], inverseOperations: [] };
    }
    const beforeById = new Map(solverNodes.map((node) => [node.id, node]));
    const rawBeforeById = new Map(projectedDisplayList.map((node) => [String(node.id || ""), node]));
    const forwardOperations: SetDisplayNodePropsOperation[] = [];
    const inverseOperations: SetDisplayNodePropsOperation[] = [];

    for (const patch of patches) {
        const before = beforeById.get(patch.nodeId);
        if (!before) continue;
        const rawBefore = rawBeforeById.get(patch.nodeId);
        const forwardProps: DisplayNodeEditableProps = {};
        const inverseProps: DisplayNodeEditableProps = {};
        if (patch.x !== undefined && patch.y !== undefined) {
            forwardProps.position = { x: patch.x, y: patch.y };
            inverseProps.position = { x: Math.round(before.x), y: Math.round(before.y) };
        }
        if (patch.width !== undefined && patch.height !== undefined) {
            forwardProps.size = { width: patch.width, height: patch.height };
            inverseProps.size = {
                width: Math.max(0, Math.round(Number(rawBefore?.size?.width ?? before.width))),
                height: Math.max(0, Math.round(Number(rawBefore?.size?.height ?? before.height))),
            };
        }
        if (patch.rotation !== undefined) {
            forwardProps.rotation = patch.rotation;
            inverseProps.rotation = Math.round(before.rotation ?? 0);
        }
        if (Object.keys(forwardProps).length === 0) continue;
        const selector = { ...componentSelector, displayNodeId: patch.nodeId };
        forwardOperations.push({
            opId: createOpId("sync-group-layout"),
            kind: "setDisplayNodeProps",
            selector,
            props: forwardProps,
        });
        inverseOperations.push({
            opId: createOpId("restore-group-layout"),
            kind: "setDisplayNodeProps",
            selector,
            props: inverseProps,
        });
    }
    return { forwardOperations, inverseOperations };
}

function mergeDisplayNodeEditableProps(
    base: DisplayNodeEditableProps,
    addition: DisplayNodeEditableProps,
): DisplayNodeEditableProps {
    return { ...base, ...addition };
}

function propsEqualForGroupNode(
    before: ProjectSnapshotDisplayNode,
    props: DisplayNodeEditableProps,
): boolean {
    const keys = Object.keys(props) as Array<keyof DisplayNodeEditableProps>;
    if (keys.length === 0) return true;
    for (const key of keys) {
        if (key === "position") {
            const pos = props.position;
            if (pos && (Math.round(pos.x) !== Math.round(before.x) || Math.round(pos.y) !== Math.round(before.y))) {
                return false;
            }
        } else if (key === "size") {
            const size = props.size;
            if (size && (Math.round(size.width) !== Math.round(before.width) || Math.round(size.height) !== Math.round(before.height))) {
                return false;
            }
        } else if (key === "rotation") {
            if (props.rotation !== undefined && Math.round(props.rotation) !== Math.round(before.rotation)) {
                return false;
            }
        } else {
            return false;
        }
    }
    return true;
}

export function expandDisplayNodePropsCommandsWithGroups(
    snapshot: EditorProjectSnapshot | null,
    commands: readonly SetDisplayNodePropsCommand[],
): SetDisplayNodePropsCommand[] {
    if (!snapshot || commands.length === 0) return [...commands];

    const groupedByComponent = new Map<string, SetDisplayNodePropsCommand[]>();
    const componentOrder: string[] = [];
    for (const command of commands) {
        const key = `${command.selector.packageId}\0${command.selector.componentResourceId}`;
        let list = groupedByComponent.get(key);
        if (!list) {
            list = [];
            groupedByComponent.set(key, list);
            componentOrder.push(key);
        }
        list.push(command);
    }

    const result: SetDisplayNodePropsCommand[] = [];
    for (const key of componentOrder) {
        const batch = groupedByComponent.get(key)!;
        const { packageId, componentResourceId } = batch[0].selector;
        const pkg = snapshot.packages.find((candidate) => candidate.id === packageId);
        const component = pkg?.components.find((candidate) => candidate.id === componentResourceId);
        if (!component) {
            result.push(...batch);
            continue;
        }

        const hasInvalidGeometry = batch.some((command) => {
            const { position, size, rotation } = command.props;
            if (position && (!Number.isFinite(position.x) || !Number.isFinite(position.y))) return true;
            if (size && (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width < 0 || size.height < 0)) {
                return true;
            }
            if (rotation !== undefined && !Number.isFinite(rotation)) return true;
            return false;
        });
        if (hasInvalidGeometry) {
            result.push(...batch);
            continue;
        }

        const nodeById = new Map(component.children.map((child) => [child.id, child]));
        const hasGroupInteraction = batch.some((command) => {
            const node = nodeById.get(command.selector.displayNodeId);
            if (!node) return false;
            return isGroupSolverNode(node)
                || Boolean(node.group)
                || command.props.group !== undefined
                || command.props.groupProperties !== undefined;
        });
        if (!hasGroupInteraction) {
            result.push(...batch);
            continue;
        }

        // Merge duplicate selectors in order
        const mergedByNodeId = new Map<string, DisplayNodeEditableProps>();
        const mergedOrder: string[] = [];
        const unknownCommands: SetDisplayNodePropsCommand[] = [];
        for (const command of batch) {
            const nodeId = command.selector.displayNodeId;
            if (!nodeById.has(nodeId)) {
                unknownCommands.push(command);
                continue;
            }
            const existing = mergedByNodeId.get(nodeId);
            if (existing) {
                mergedByNodeId.set(nodeId, mergeDisplayNodeEditableProps(existing, command.props));
            } else {
                mergedByNodeId.set(nodeId, { ...command.props });
                mergedOrder.push(nodeId);
            }
        }

        const baselineSolverNodes: GroupSolverNode[] = component.children.map((child) => {
            const effectiveSize = resolveSnapshotNodeEffectiveSize(snapshot, packageId, child);
            return {
                ...child,
                width: effectiveSize.width,
                height: effectiveSize.height,
            };
        });
        const graph = buildSolverGraph(cloneToMutableNodes(baselineSolverNodes));
        const dirtyGroups = new Set<string>();
        const nonGeometricProps = new Map<string, DisplayNodeEditableProps>();
        const geometricNodeIds: string[] = [];
        let groupMembershipChanged = false;

        // 1. Apply non-geometric / structural prop updates first
        for (const nodeId of mergedOrder) {
            const origNode = nodeById.get(nodeId)!;
            const mutable = graph.byId.get(nodeId)!;
            const props = mergedByNodeId.get(nodeId)!;
            const extraProps: DisplayNodeEditableProps = {};

            for (const [field, value] of Object.entries(props) as Array<[keyof DisplayNodeEditableProps, unknown]>) {
                if (field === "position" || field === "size" || field === "rotation") continue;
                (extraProps as Record<string, unknown>)[field] = value;
            }

            if (props.groupProperties !== undefined && isGroupSolverNode(mutable)) {
                mutable.groupProperties = { ...props.groupProperties } satisfies GroupEditableProperties;
                dirtyGroups.add(nodeId);
            }
            if (props.visible !== undefined && props.visible !== mutable.visible) {
                mutable.visible = props.visible;
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
            if (props.pivot !== undefined) {
                mutable.pivotX = props.pivot.x;
                mutable.pivotY = props.pivot.y;
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
            if (props.pivotAsAnchor !== undefined) {
                mutable.pivotAsAnchor = props.pivotAsAnchor;
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
            if (props.minSize !== undefined) {
                mutable.minSize = { ...props.minSize };
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
            if (props.maxSize !== undefined) {
                mutable.maxSize = { ...props.maxSize };
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
            if (props.group !== undefined && props.group !== mutable.group) {
                if (mutable.group) dirtyGroups.add(mutable.group);
                mutable.group = props.group;
                if (mutable.group) dirtyGroups.add(mutable.group);
                groupMembershipChanged = true;
            }

            if (props.position !== undefined || props.size !== undefined) {
                geometricNodeIds.push(nodeId);
            }

            // Keep explicit non-geometric props (and non-group explicit rotation handled below)
            if (Object.keys(extraProps).length > 0) {
                nonGeometricProps.set(nodeId, extraProps);
            } else if (props.rotation !== undefined && !isGroupSolverNode(origNode)) {
                // Handled in step 2
            }
        }

        if (groupMembershipChanged) {
            rebuildChildrenIndex(graph);
        }

        // 2. Apply rotation updates (Option 2A: rotating a GGroup orbits its leaf descendants and keeps group rotation = 0)
        for (const nodeId of mergedOrder) {
            const props = mergedByNodeId.get(nodeId)!;
            if (props.rotation === undefined) continue;
            const mutable = graph.byId.get(nodeId)!;
            if (isGroupSolverNode(mutable)) {
                const delta = Math.round(props.rotation - mutable.rotation);
                if (delta !== 0) {
                    const center = {
                        x: mutable.x + mutable.width / 2,
                        y: mutable.y + mutable.height / 2,
                    };
                    const rotationPatches = solveGroupRotation(graph.state, [nodeId], center, delta);
                    for (const patch of rotationPatches) {
                        const target = graph.byId.get(patch.nodeId);
                        if (!target) continue;
                        if (patch.x !== undefined && patch.y !== undefined) {
                            target.x = patch.x;
                            target.y = patch.y;
                        }
                        if (patch.width !== undefined && patch.height !== undefined) {
                            target.width = patch.width;
                            target.height = patch.height;
                        }
                        if (patch.rotation !== undefined) {
                            target.rotation = patch.rotation;
                        }
                    }
                    dirtyGroups.add(nodeId);
                    for (const ancestorId of getAncestorGroupIds(graph.state, [nodeId])) {
                        dirtyGroups.add(ancestorId);
                    }
                }
            } else {
                mutable.rotation = Math.round(props.rotation);
                if (mutable.group) dirtyGroups.add(mutable.group);
            }
        }

        // 3. Apply position / size updates on deduplicated top-level targets
        if (geometricNodeIds.length > 0) {
            const topLevelGeoIds = getTopLevelSelectedNodeIds(graph.state, geometricNodeIds);
            for (const nodeId of topLevelGeoIds) {
                const mutable = graph.byId.get(nodeId)!;
                const props = mergedByNodeId.get(nodeId)!;
                const nextX = props.position ? Math.round(props.position.x) : mutable.x;
                const nextY = props.position ? Math.round(props.position.y) : mutable.y;
                const nextW = props.size ? Math.max(1, Math.round(props.size.width)) : mutable.width;
                const nextH = props.size ? Math.max(1, Math.round(props.size.height)) : mutable.height;
                const sizeChanged = props.size !== undefined && (nextW !== mutable.width || nextH !== mutable.height);

                if (isGroupSolverNode(mutable)) {
                    if (sizeChanged) {
                        resizeGroupSubtree(graph, nodeId, {
                            x: nextX,
                            y: nextY,
                            width: nextW,
                            height: nextH,
                        });
                    } else if (nextX !== mutable.x || nextY !== mutable.y) {
                        translateSubtree(graph, nodeId, nextX - mutable.x, nextY - mutable.y);
                    }
                } else {
                    mutable.x = nextX;
                    mutable.y = nextY;
                    if (props.size !== undefined) {
                        mutable.width = nextW;
                        mutable.height = nextH;
                    }
                }
            }
            for (const ancestorId of getAncestorGroupIds(graph.state, topLevelGeoIds)) {
                dirtyGroups.add(ancestorId);
            }
        }

        // 4. Refresh all dirty groups bottom-up
        if (dirtyGroups.size > 0) {
            refreshGroupsBottomUp(graph, dirtyGroups);
        }

        // 5. Diff geometry + merge non-geometric props into clean atomic commands
        const patches = diffSolverNodes(baselineSolverNodes, graph.state);
        const patchById = new Map(patches.map((patch) => [patch.nodeId, patch]));
        const emittedIds = new Set<string>();
        const emitOrder = [
            ...mergedOrder,
            ...patches.map((patch) => patch.nodeId).filter((nodeId) => !mergedByNodeId.has(nodeId)),
        ];

        for (const nodeId of emitOrder) {
            if (emittedIds.has(nodeId)) continue;
            emittedIds.add(nodeId);
            const origNode = nodeById.get(nodeId)!;
            const finalProps: DisplayNodeEditableProps = { ...(nonGeometricProps.get(nodeId) || {}) };
            const patch = patchById.get(nodeId);
            if (patch) {
                if (patch.x !== undefined && patch.y !== undefined) {
                    finalProps.position = { x: patch.x, y: patch.y };
                }
                if (patch.width !== undefined && patch.height !== undefined) {
                    finalProps.size = { width: patch.width, height: patch.height };
                }
                if (patch.rotation !== undefined) {
                    finalProps.rotation = patch.rotation;
                }
            }
            if (Object.keys(finalProps).length === 0) continue;
            if (propsEqualForGroupNode(origNode, finalProps)) continue;
            result.push({
                kind: "setDisplayNodeProps",
                selector: { packageId, componentResourceId, displayNodeId: nodeId },
                props: finalProps,
            });
        }
        result.push(...unknownCommands);
    }

    return result;
}

type DefaultPageGearSyncOperation = Extract<
    EditorCommandOperation,
    { kind: "updateGear" | "updateLookGear" }
>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function patchGearDefaultPageValue(
    gear: UamGearLike,
    defaultPageId: string,
    patchValue: (existing: Record<string, unknown>) => Record<string, unknown> | null,
): UamGearLike | null {
    const updated = cloneJson(gear) as UamGearLike;
    const states = Array.isArray(updated.states) ? updated.states : [];
    const matchingIndex = states.findIndex((entry) => (
        isPlainRecord(entry) && String(entry.pageId ?? "") === defaultPageId
    ));
    let changed = false;
    if (matchingIndex >= 0) {
        const entry = states[matchingIndex] as Record<string, unknown>;
        if (isPlainRecord(entry.value)) {
            const nextValue = patchValue(entry.value);
            if (nextValue) {
                states[matchingIndex] = { ...entry, value: nextValue };
                updated.states = states;
                changed = true;
            }
        }
    } else if (isPlainRecord(updated.defaultValue)) {
        const nextValue = patchValue(updated.defaultValue);
        if (nextValue) {
            updated.defaultValue = nextValue;
            changed = true;
        }
    }
    if (!changed) return null;
    return JSON.stringify(updated) === JSON.stringify(gear) ? null : updated;
}

export function createDefaultPageGearSyncOperations(
    projectValue: unknown,
    commands: readonly SetDisplayNodePropsCommand[],
    createOpId: (prefix: string) => string,
): {
    forwardOperations: DefaultPageGearSyncOperation[];
    inverseOperations: DefaultPageGearSyncOperation[];
} {
    if (!projectValue || commands.length === 0) {
        return { forwardOperations: [], inverseOperations: [] };
    }
    const forwardOperations: DefaultPageGearSyncOperation[] = [];
    const inverseOperations: DefaultPageGearSyncOperation[] = [];
    const seenGearKeys = new Set<string>();

    for (const command of commands) {
        const { position, size, scale, alpha, rotation, grayed, touchable } = command.props;
        const hasPosition = Boolean(position);
        const hasSizeOrScale = Boolean(size || scale);
        const hasLook = alpha !== undefined
            || rotation !== undefined
            || grayed !== undefined
            || touchable !== undefined;
        if (!hasPosition && !hasSizeOrScale && !hasLook) continue;

        const component = findComponent(projectValue, command.selector);
        const node = findDisplayNode(projectValue, command.selector);
        if (!component || !node || !Array.isArray(node.gears) || node.gears.length === 0) continue;

        const compW = Number(component.size?.width ?? 0);
        const compH = Number(component.size?.height ?? 0);

        for (const gear of node.gears) {
            const kind = String(gear.kind ?? "");
            const controllerName = String(gear.controllerName ?? "");
            if (!kind || !controllerName) continue;
            if (kind === "xy" && !hasPosition) continue;
            if (kind === "size" && !hasSizeOrScale) continue;
            if (kind === "look" && !hasLook) continue;
            if (kind !== "xy" && kind !== "size" && kind !== "look") continue;

            const dedupeKey = `${command.selector.packageId}\0${command.selector.componentResourceId}\0${command.selector.displayNodeId}\0${kind}\0${controllerName}`;
            if (seenGearKeys.has(dedupeKey)) continue;

            const controller = findNamedController(component, controllerName);
            const pages = controller?.pages || [];
            if (!controller || pages.length === 0) continue;
            const selectedIndex = Math.max(
                0,
                Math.min(pages.length - 1, Math.trunc(Number(controller.selectedIndex ?? 0) || 0)),
            );
            const defaultPageId = String(pages[selectedIndex]?.id ?? "");
            if (!defaultPageId) continue;

            let updatedGear: UamGearLike | null = null;
            if (kind === "xy" && position) {
                const nextX = Math.round(position.x);
                const nextY = Math.round(position.y);
                const usePercent = Boolean((gear as Record<string, unknown>).positionsInPercent);
                updatedGear = patchGearDefaultPageValue(gear, defaultPageId, (existing) => {
                    const next: Record<string, unknown> = { ...existing };
                    let touched = false;
                    if (typeof existing.x === "number") {
                        next.x = nextX;
                        touched = true;
                    }
                    if (typeof existing.y === "number") {
                        next.y = nextY;
                        touched = true;
                    }
                    if (usePercent) {
                        if (compW > 0 && ("px" in existing || !touched)) {
                            next.px = nextX / compW;
                            touched = true;
                        }
                        if (compH > 0 && ("py" in existing || !touched)) {
                            next.py = nextY / compH;
                            touched = true;
                        }
                    } else if (!touched) {
                        next.x = nextX;
                        next.y = nextY;
                        touched = true;
                    }
                    return touched ? next : null;
                });
            } else if (kind === "size" && (size || scale)) {
                updatedGear = patchGearDefaultPageValue(gear, defaultPageId, (existing) => {
                    const next: Record<string, unknown> = { ...existing };
                    if (size) {
                        next.width = Math.round(size.width);
                        next.height = Math.round(size.height);
                    }
                    if (scale) {
                        next.scaleX = scale.x;
                        next.scaleY = scale.y;
                    }
                    return next;
                });
            } else if (kind === "look" && hasLook) {
                updatedGear = patchGearDefaultPageValue(gear, defaultPageId, (existing) => {
                    const next: Record<string, unknown> = { ...existing };
                    if (alpha !== undefined) next.alpha = alpha;
                    if (rotation !== undefined) next.rotation = rotation;
                    if (grayed !== undefined) next.grayed = grayed;
                    if (touchable !== undefined) next.touchable = touchable;
                    return next;
                });
            }

            if (!updatedGear) continue;
            seenGearKeys.add(dedupeKey);
            if (kind === "look") {
                const selector = { ...command.selector, kind: "look" as const, controllerName };
                forwardOperations.push({
                    opId: createOpId("sync-default-look-gear"),
                    kind: "updateLookGear",
                    selector,
                    gear: updatedGear,
                });
                inverseOperations.push({
                    opId: createOpId("restore-default-look-gear"),
                    kind: "updateLookGear",
                    selector,
                    gear: cloneJson(gear),
                });
            } else {
                const selector = { ...command.selector, kind, controllerName };
                forwardOperations.push({
                    opId: createOpId(`sync-default-${kind}-gear`),
                    kind: "updateGear",
                    selector,
                    gear: updatedGear,
                });
                inverseOperations.push({
                    opId: createOpId(`restore-default-${kind}-gear`),
                    kind: "updateGear",
                    selector,
                    gear: cloneJson(gear),
                });
            }
        }
    }

    return { forwardOperations, inverseOperations };
}
