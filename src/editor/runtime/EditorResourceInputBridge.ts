export interface EditorResourceDescriptor {
    label: string;
    tooltip: string;
}

export type EditorResourceUrlResolver = (url: string) => EditorResourceDescriptor | null;

export interface EditorResourceDropTargetHandle {
    getDropBounds(): { x: number; y: number; width: number; height: number } | null;
    applyDroppedResourceUrl(url: string): void;
    refreshResourceTooltip(): void;
}

const activeTargets = new Set<EditorResourceDropTargetHandle>();
let activeResolver: EditorResourceUrlResolver | null = null;

export function setEditorResourceUrlResolver(resolver: EditorResourceUrlResolver | null): void {
    activeResolver = resolver;
    for (const target of activeTargets) {
        target.refreshResourceTooltip();
    }
}

export function resolveEditorResourceUrl(url: string): EditorResourceDescriptor | null {
    return activeResolver?.(url) || null;
}

export function registerEditorResourceDropTarget(target: EditorResourceDropTargetHandle): () => void {
    activeTargets.add(target);
    return () => {
        activeTargets.delete(target);
    };
}

export function findEditorResourceDropTarget(
    stageX: number,
    stageY: number,
): { target: EditorResourceDropTargetHandle; bounds: { x: number; y: number; width: number; height: number } } | null {
    for (const target of activeTargets) {
        const bounds = target.getDropBounds();
        if (!bounds) continue;
        if (
            stageX >= bounds.x
            && stageY >= bounds.y
            && stageX <= bounds.x + bounds.width
            && stageY <= bounds.y + bounds.height
        ) {
            return { target, bounds };
        }
    }
    return null;
}
