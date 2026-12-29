export interface DesktopGroupIsolationNode {
    id: string;
    type: string;
    group: string;
}

export function reconcileDesktopGroupPath(
    nodes: DesktopGroupIsolationNode[],
    requestedPath: string[],
): string[] {
    const path: string[] = [];
    let parentId = "";
    for (const groupId of requestedPath) {
        const group = nodes.find((node) => node.id === groupId);
        if (!group || group.type !== "GGroup" || group.group !== parentId) break;
        path.push(groupId);
        parentId = groupId;
    }
    return path;
}

export function getDesktopGroupPath(
    nodes: DesktopGroupIsolationNode[],
    groupId: string,
): string[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const path: string[] = [];
    const seen = new Set<string>();
    let currentId = groupId;
    while (currentId) {
        if (seen.has(currentId)) return [];
        seen.add(currentId);
        const group = byId.get(currentId);
        if (!group || group.type !== "GGroup") return [];
        path.unshift(group.id);
        currentId = group.group;
    }
    return reconcileDesktopGroupPath(nodes, path);
}

export function getDesktopGroupScopeNodeIds(
    nodes: DesktopGroupIsolationNode[],
    groupPath: string[],
): string[] {
    const reconciled = reconcileDesktopGroupPath(nodes, groupPath);
    const activeGroupId = reconciled[reconciled.length - 1];
    return activeGroupId
        ? nodes.filter((node) => node.group === activeGroupId).map((node) => node.id)
        : nodes.map((node) => node.id);
}

export function getDesktopGroupDirectMemberIds(
    nodes: readonly DesktopGroupIsolationNode[],
    groupPath: readonly string[],
): string[] {
    const reconciled = reconcileDesktopGroupPath([...nodes], [...groupPath]);
    const activeGroupId = reconciled[reconciled.length - 1] || "";
    return nodes
        .filter((node) => (node.group || "") === activeGroupId)
        .map((node) => node.id);
}

export interface DesktopGroupRenderDepthResult {
    maxDepth: number;
    depths: Map<string, number>;
}

/**
 * Matches native FairyGUI Editor `FComponent.renderOpenedChildren` / `updateGroupChildrenDepth`:
 * - When no group is opened (`maxDepth === 0`), every node has depth `0`.
 * - When an open group chain `[g1, g2, ...]` is active (`maxDepth = path.length`),
 *   nodes inside `g_k` (including descendants of closed subgroups inside `g_k`) receive
 *   depth `k` (`1`-indexed); nodes outside `g1` receive depth `0`.
 * - Objects with `depth < maxDepth` are dimmed (`alpha * 0.3`), and display order is
 *   stably elevated by ascending `depth`.
 */
export function computeDesktopGroupRenderDepths(
    nodes: readonly DesktopGroupIsolationNode[],
    groupPath: readonly string[],
): DesktopGroupRenderDepthResult {
    const reconciled = reconcileDesktopGroupPath([...nodes], [...groupPath]);
    const maxDepth = reconciled.length;
    const depths = new Map<string, number>();
    if (maxDepth === 0) {
        for (const node of nodes) depths.set(node.id, 0);
        return { maxDepth: 0, depths };
    }
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const depthByGroupId = new Map<string, number>();
    reconciled.forEach((groupId, index) => depthByGroupId.set(groupId, index + 1));

    for (const node of nodes) {
        let depth = 0;
        const visited = new Set<string>([node.id]);
        let cursor = node.group || "";
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            const matchedDepth = depthByGroupId.get(cursor);
            if (matchedDepth !== undefined) {
                depth = matchedDepth;
                break;
            }
            const ancestor = byId.get(cursor);
            if (!ancestor || ancestor.type !== "GGroup") break;
            cursor = ancestor.group || "";
        }
        depths.set(node.id, depth);
    }
    return { maxDepth, depths };
}

export function getDesktopGroupOrderedNodeIds(
    nodes: readonly DesktopGroupIsolationNode[],
    groupPath: readonly string[],
): string[] {
    const { maxDepth, depths } = computeDesktopGroupRenderDepths(nodes, groupPath);
    if (maxDepth === 0) return nodes.map((node) => node.id);
    const buckets: string[][] = Array.from({ length: maxDepth + 1 }, () => []);
    for (const node of nodes) {
        const depth = depths.get(node.id) ?? 0;
        buckets[Math.max(0, Math.min(maxDepth, depth))].push(node.id);
    }
    return buckets.flat();
}
