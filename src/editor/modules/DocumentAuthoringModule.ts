import type { AuthoringRuntimePackageLoadResult } from "../runtime/AuthoringRuntimePackageLoader";
import { PROJECT_SELECTION_STORAGE_KEY } from "../EditorShellConfig";
import { DEFAULT_BROWSER_WORKSPACE_ID } from "../runtime/BrowserWorkspaceRegistry";
import type {
    RuntimePreviewController,
    RuntimePreviewGraphPoints,
    RuntimePreviewNodePivot,
    RuntimePreviewNodePosition,
    RuntimePreviewNodeRotation,
    RuntimePreviewNodeTransform,
} from "../runtime/RuntimePreviewController";
import {
    ActiveDocumentController,
    type ActiveDocumentSelection,
    type PersistedEditorSelection,
} from "../ui/ActiveDocumentController";
import { DocumentWorkspaceController } from "../ui/DocumentWorkspaceController";
import {
    getDesktopDocumentTabId,
    resolveDesktopReferencedComponentTab,
    type DesktopDocumentTab,
} from "../runtime/DesktopDocumentTabs";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
    ProjectSnapshotPackage,
} from "../model/ProjectSnapshot";
import type { EditorDisplayNodeSelector, SetDisplayNodePropsCommand } from "../model/EditorCommand";
import {
    createDesktopCanvasPositionCommands,
    createDesktopCanvasRotationCommands,
    createDesktopCanvasTransformCommands,
    getDesktopCanvasBounds,
} from "../runtime/DesktopCanvasInteraction";
import {
    getTopLevelSelectedNodeIds,
    isGroupSolverNode,
    solveGroupRotation,
} from "../runtime/GroupLayoutSolver";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";
import {
    AUTHORING_PREVIEW_SERVICE,
    EditorAuthoringPreview,
} from "./AuthoringPreviewModule";
import { EditorProjectSession, PROJECT_SESSION_SERVICE } from "./ProjectSessionModule";
import { EditorShellChrome, SHELL_CHROME_SERVICE } from "./ShellChromeModule";

export const DOCUMENT_AUTHORING_SERVICE = "fairygui.document-authoring";

export type DocumentAuthoringEvents = {
    activateDocument(tab: DesktopDocumentTab): void;
    requestCloseDocument?(tab: DesktopDocumentTab, event?: Laya.Event): boolean;
    closeDocument(tab: DesktopDocumentTab, event?: Laya.Event): void;
    changeGroupPathDepth(depth: number, closedGroupId?: string): void;
    selectPreviewNodes(nodeIds: string[], primaryNodeId: string): void;
    runtimePackageLoaded(result: AuthoringRuntimePackageLoadResult): void;
    previewViewChanged(zoom: number, panX: number, panY: number): void;
    createNode(point: { x: number; y: number }): Promise<boolean>;
    openNode(nodeId: string): void;
    showCanvasContextMenu(): void;
    emptyDoubleClick(): void;
    showGraphPointContextMenu(nodeId: string, pointIndex: number, anchor: fgui.GObject): void;
    canvasTransformCommitted?(event: { kind: "position" | "size" | "rotation"; nodeId: string; values: string[] }): void;
    refreshPreview(): void;
};

export class EditorDocumentAuthoring {
    readonly workspace: DocumentWorkspaceController;
    readonly activeDocument: ActiveDocumentController;
    readonly preview: RuntimePreviewController;

    private events: DocumentAuthoringEvents | null = null;
    private readonly authoringPreview: EditorAuthoringPreview;
    private readonly unbindPreview: () => void;
    private readonly session: EditorProjectSession;
    private readonly chrome: EditorShellChrome;
    private perDocumentViewEnabled = false;
    private readonly viewByDocument = new Map<string, { zoom: number; panX: number; panY: number }>();

    constructor(
        chrome: EditorShellChrome,
        session: EditorProjectSession,
        authoringPreview: EditorAuthoringPreview,
    ) {
        this.chrome = chrome;
        this.session = session;
        this.authoringPreview = authoringPreview;
        this.workspace = new DocumentWorkspaceController(chrome.panels.document, {
            activateDocument: (tab) => {
                if (this.activate(tab)) this.events?.activateDocument(tab);
            },
            closeDocument: (tab, event) => {
                event?.stopPropagation();
                if (this.events?.requestCloseDocument?.(tab, event)) return;
                this.close(tab);
                this.events?.closeDocument(tab, event);
            },
            closeOtherDocuments: (tab) => {
                this.activate(tab);
                this.closeOthers();
                this.events?.activateDocument(tab);
            },
            closeAllDocuments: () => {
                this.closeAll();
                const fallback = this.getActiveTab();
                if (fallback) this.events?.activateDocument(fallback);
                else this.events?.closeDocument({ packageId: this.packageId, componentId: "" });
            },
            changeGroupPathDepth: (depth) => {
                const closedGroupId = this.changeGroupPathDepth(depth);
                if (closedGroupId !== null) this.events?.changeGroupPathDepth(depth, closedGroupId);
            },
            setDebugAttribute: (name, value) => chrome.setDebugAttribute(name, value),
        });
        this.activeDocument = new ActiveDocumentController(
            this.workspace,
            (name, value) => chrome.setDebugAttribute(name, value),
        );

        this.preview = authoringPreview.controller;
        this.unbindPreview = authoringPreview.bind({
            selectNodes: (nodeIds, primaryNodeId) => this.events?.selectPreviewNodes(nodeIds, primaryNodeId),
            runtimePackageLoaded: (result) => this.events?.runtimePackageLoaded(result),
            commitPositions: (positions) => this.commitPositions(positions),
            commitTransforms: (transforms) => this.commitTransforms(transforms),
            commitRotations: (rotations) => this.commitRotations(rotations),
            commitPivot: (pivot) => this.commitPivot(pivot),
            commitGraphPoints: (points) => this.commitGraphPoints(points),
            viewChanged: (zoom, panX, panY) => {
                chrome.setDebugAttribute("data-fairy-editor-canvas-zoom", zoom.toFixed(2));
                chrome.setDebugAttribute("data-fairy-editor-canvas-pan", `${panX},${panY}`);
                this.rememberView(zoom, panX, panY);
                this.events?.previewViewChanged(zoom, panX, panY);
            },
            createNode: (point) => this.events?.createNode(point) ?? Promise.resolve(false),
            openNode: (nodeId) => this.events?.openNode(nodeId),
            showContextMenu: () => this.events?.showCanvasContextMenu(),
            emptyDoubleClick: () => this.events?.emptyDoubleClick(),
            showGraphPointContextMenu: (nodeId, pointIndex, anchor) => (
                this.events?.showGraphPointContextMenu(nodeId, pointIndex, anchor)
            ),
            commitInlineText: (nodeId, text) => this.commitInlineText(nodeId, text),
        });
    }

    bind(events: DocumentAuthoringEvents): () => void {
        if (this.events) throw new Error("Document authoring events are already bound.");
        this.events = events;
        return () => {
            if (this.events === events) this.events = null;
        };
    }

    get packageId(): string { return this.activeDocument.packageId; }
    get componentId(): string { return this.activeDocument.componentId; }
    get primaryNodeId(): string { return this.activeDocument.primaryNodeId; }
    get nodeIds(): string[] { return this.activeDocument.nodeIds; }
    get count(): number { return this.workspace.count; }
    get usePerDocumentView(): boolean { return this.perDocumentViewEnabled; }
    set usePerDocumentView(value: boolean) { this.perDocumentViewEnabled = value; }

    getSelectedPackage(snapshot: EditorProjectSnapshot | null = this.session.snapshot): ProjectSnapshotPackage | null {
        return this.activeDocument.getPackage(snapshot);
    }

    getSelectedComponent(snapshot: EditorProjectSnapshot | null = this.session.snapshot): ProjectSnapshotComponent | null {
        return this.activeDocument.getComponent(snapshot);
    }

    getSelectedNode(snapshot: EditorProjectSnapshot | null = this.session.snapshot): ProjectSnapshotDisplayNode | null {
        return this.getSelectedComponent(snapshot)?.children.find((node) => node.id === this.primaryNodeId) || null;
    }

    getSelectedNodeSelector(snapshot: EditorProjectSnapshot | null = this.session.snapshot): EditorDisplayNodeSelector | null {
        const tab = this.getActiveTab(snapshot);
        return tab && this.primaryNodeId
            ? {
                packageId: tab.packageId,
                componentResourceId: tab.componentId,
                displayNodeId: this.primaryNodeId,
            }
            : null;
    }

    getSelectedNodes(snapshot: EditorProjectSnapshot | null = this.session.snapshot): ProjectSnapshotDisplayNode[] {
        const selectedIds = new Set(this.nodeIds);
        return this.getSelectedComponent(snapshot)?.children.filter((node) => selectedIds.has(node.id)) || [];
    }

    getActiveTab(snapshot: EditorProjectSnapshot | null = this.session.snapshot): DesktopDocumentTab | null {
        return this.activeDocument.getActiveTab(snapshot);
    }

    getActiveGroupPath(component: ProjectSnapshotComponent | null = this.getSelectedComponent()): string[] {
        return this.workspace.getGroupPath(this.getActiveTab(), component);
    }

    getScopedNodeIds(component: ProjectSnapshotComponent): string[] {
        return this.workspace.getScopedNodeIds(this.getActiveTab(), component);
    }

    setSelection(
        nodeIds: string[],
        primaryNodeId = "",
        snapshot: EditorProjectSnapshot | null = this.session.snapshot,
    ): void {
        this.activeDocument.setNodeSelection(snapshot, nodeIds, primaryNodeId);
        this.activeDocument.rememberSelection(snapshot);
        this.persist(snapshot);
    }

    setActiveSelection(
        packageId: string,
        componentId: string,
        nodeIds: string[] = [],
        primaryNodeId = "",
        snapshot: EditorProjectSnapshot | null = this.session.snapshot,
    ): void {
        this.activeDocument.setActiveSelection(snapshot, packageId, componentId, nodeIds, primaryNodeId);
        this.persist(snapshot);
    }

    clearSelection(snapshot: EditorProjectSnapshot | null = this.session.snapshot): void {
        this.activeDocument.clearNodeSelection();
        this.activeDocument.rememberSelection(snapshot);
        this.persist(snapshot);
    }

    activate(tab: DesktopDocumentTab, snapshot: EditorProjectSnapshot | null = this.session.snapshot): boolean {
        if (!this.activeDocument.activate(snapshot, tab)) return false;
        if (this.perDocumentViewEnabled) {
            const view = this.viewByDocument.get(getDesktopDocumentTabId(tab)) || { zoom: 1, panX: 0, panY: 0 };
            this.preview.setViewState(view.zoom, view.panX, view.panY);
        }
        this.syncPreviewScope(snapshot);
        this.persist(snapshot);
        return true;
    }

    openDocumentTarget(
        packageId: string,
        componentId: string,
        nodeId?: string,
        snapshot: EditorProjectSnapshot | null = this.session.snapshot,
    ): boolean {
        const tab: DesktopDocumentTab = { packageId, componentId };
        const changed = this.activate(tab, snapshot);
        const active = this.getActiveTab(snapshot);
        if (!changed && (!active || active.packageId !== packageId || active.componentId !== componentId)) {
            return false;
        }
        this.events?.activateDocument(tab);
        if (nodeId) {
            const component = this.getSelectedComponent(snapshot);
            if (component?.children.some((node) => node.id === nodeId)) {
                this.events?.selectPreviewNodes([nodeId], nodeId);
            }
        }
        return true;
    }

    rememberView(zoom: number, panX: number, panY: number): void {
        const tab = this.getActiveTab();
        if (tab && this.perDocumentViewEnabled) {
            this.viewByDocument.set(getDesktopDocumentTabId(tab), { zoom, panX, panY });
        }
    }

    nudgeSelectedNodes(dx: number, dy: number): void {
        const selectedIds = this.nodeIds;
        if (selectedIds.length === 0) return;
        void this.session.runExclusive(async () => {
            if (!this.sameSelection(selectedIds)) return false;
            const selectedComponent = this.getSelectedComponent();
            const selectedNodes = this.getSelectedNodes();
            if (!selectedComponent || selectedNodes.length !== selectedIds.length) return false;
            if (selectedNodes.some((node) => node.locked)) {
                this.chrome.setStatus("Cannot nudge locked display nodes.");
                return false;
            }
            const topLevelSet = new Set(getTopLevelSelectedNodeIds(selectedComponent.children, selectedIds));
            return this.applyPositions(
                selectedNodes.map((node) => ({
                    nodeId: node.id,
                    x: topLevelSet.has(node.id) ? node.x + dx : node.x,
                    y: topLevelSet.has(node.id) ? node.y + dy : node.y,
                })),
                "keyboard nudge",
            );
        });
    }

    async applyPositions(
        positions: RuntimePreviewNodePosition[],
        source: "canvas drag" | "keyboard nudge",
    ): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNodes = this.getSelectedNodes();
        if (!selectedPackage || !selectedComponent || selectedNodes.length !== this.nodeIds.length) return false;
        const commands = createDesktopCanvasPositionCommands({
            packageId: selectedPackage.id,
            componentResourceId: selectedComponent.id,
            nodes: selectedNodes,
        }, positions);
        if (!commands) return false;
        if (commands.length === 0) return true;
        const summary = commands.length === 1
            ? `${source} ${selectedNodes[0].name || selectedNodes[0].id} to ${commands[0].props.position!.x},${commands[0].props.position!.y}`
            : `${source} ${commands.length} selected nodes`;
        if (!await this.applyCommands(commands, summary)) return false;
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", source);
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-selection-count", String(commands.length));
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-position",
            commands.map((command) => (
                `${command.selector.displayNodeId}:${command.props.position!.x},${command.props.position!.y}`
            )).join("|"),
        );
        return true;
    }

    async applyTransforms(
        transforms: RuntimePreviewNodeTransform[],
        source?: string,
    ): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNodes = this.getSelectedNodes();
        if (!selectedPackage || !selectedComponent || selectedNodes.length !== this.nodeIds.length) return false;
        const commands = createDesktopCanvasTransformCommands({
            packageId: selectedPackage.id,
            componentResourceId: selectedComponent.id,
            nodes: selectedNodes,
        }, transforms);
        if (!commands) return false;
        if (commands.length === 0) return true;
        const nodeById = new Map(selectedNodes.map((node) => [node.id, node]));
        const interaction = source || (commands.length === 1 ? "resize" : "group scale");
        const summary = commands.length === 1
            ? `canvas ${interaction} ${selectedNodes[0].name || selectedNodes[0].id}`
            : `canvas ${interaction} ${commands.length} selected nodes`;
        if (!await this.applyCommands(commands, summary)) return false;
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", interaction);
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-selection-count", String(commands.length));
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-size",
            commands.map((command) => {
                const node = nodeById.get(command.selector.displayNodeId)!;
                const size = command.props.size || node;
                return `${command.selector.displayNodeId}:${size.width},${size.height}`;
            }).join("|"),
        );
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-position",
            commands.map((command) => {
                const node = nodeById.get(command.selector.displayNodeId)!;
                const position = command.props.position || node;
                return `${command.selector.displayNodeId}:${position.x},${position.y}`;
            }).join("|"),
        );
        return true;
    }

    async applyRotations(transforms: RuntimePreviewNodeRotation[]): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNodes = this.getSelectedNodes();
        if (!selectedPackage || !selectedComponent || selectedNodes.length !== this.nodeIds.length) return false;

        let commands: SetDisplayNodePropsCommand[] | null = null;
        if (selectedNodes.length > 1 && selectedNodes.some((node) => isGroupSolverNode(node))) {
            const topLevelIds = getTopLevelSelectedNodeIds(
                selectedComponent.children,
                selectedNodes.map((node) => node.id),
            );
            const targetById = new Map(transforms.map((transform) => [transform.nodeId, transform]));
            if (selectedNodes.some((node) => !targetById.has(node.id))) return false;
            const primaryNode = selectedNodes.find((node) => node.id === this.primaryNodeId) || selectedNodes[0];
            const primaryTarget = targetById.get(primaryNode.id)!;
            const deltaDegrees = Math.round(primaryTarget.rotation - primaryNode.rotation);
            if (deltaDegrees === 0) return true;
            const nodeById = new Map(selectedComponent.children.map((node) => [node.id, node]));
            const topLevelBounds = getDesktopCanvasBounds(
                topLevelIds.flatMap((nodeId) => {
                    const node = nodeById.get(nodeId);
                    return node
                        ? [{
                            id: node.id,
                            x: node.x,
                            y: node.y,
                            width: node.width,
                            height: node.height,
                            pivotX: node.pivotX,
                            pivotY: node.pivotY,
                            pivotAsAnchor: node.pivotAsAnchor,
                        }]
                        : [];
                }),
            );
            if (!topLevelBounds) return false;
            const center = {
                x: topLevelBounds.x + topLevelBounds.width / 2,
                y: topLevelBounds.y + topLevelBounds.height / 2,
            };
            const patches = solveGroupRotation(selectedComponent.children, topLevelIds, center, deltaDegrees);
            commands = patches.flatMap<SetDisplayNodePropsCommand>((patch) => {
                const props: SetDisplayNodePropsCommand["props"] = {};
                if (patch.x !== undefined && patch.y !== undefined) {
                    props.position = { x: patch.x, y: patch.y };
                }
                if (patch.width !== undefined && patch.height !== undefined) {
                    props.size = { width: patch.width, height: patch.height };
                }
                if (patch.rotation !== undefined) {
                    props.rotation = patch.rotation;
                }
                return Object.keys(props).length > 0
                    ? [{
                        kind: "setDisplayNodeProps",
                        selector: {
                            packageId: selectedPackage.id,
                            componentResourceId: selectedComponent.id,
                            displayNodeId: patch.nodeId,
                        },
                        props,
                    }]
                    : [];
            });
        } else {
            commands = createDesktopCanvasRotationCommands({
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                nodes: selectedNodes,
            }, transforms);
        }
        if (!commands) return false;
        if (commands.length === 0) return true;
        const nodeById = new Map(selectedComponent.children.map((node) => [node.id, node]));
        const interaction = commands.length === 1 ? "rotate" : "group rotate";
        const summary = commands.length === 1
            ? `canvas rotate ${selectedNodes[0].name || selectedNodes[0].id} to ${commands[0].props.rotation ?? selectedNodes[0].rotation}°`
            : `canvas group rotate ${commands.length} selected nodes`;
        if (!await this.applyCommands(commands, summary)) return false;
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", interaction);
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-selection-count", String(commands.length));
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-rotation",
            commands.map((command) => {
                const node = nodeById.get(command.selector.displayNodeId)!;
                return `${command.selector.displayNodeId}:${command.props.rotation ?? node.rotation}`;
            }).join("|"),
        );
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-position",
            commands.map((command) => {
                const node = nodeById.get(command.selector.displayNodeId)!;
                const position = command.props.position || node;
                return `${command.selector.displayNodeId}:${position.x},${position.y}`;
            }).join("|"),
        );
        return true;
    }

    async applyPivot(transform: RuntimePreviewNodePivot): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNode = this.getSelectedNode();
        if (
            !selectedPackage
            || !selectedComponent
            || !selectedNode
            || selectedNode.id !== transform.nodeId
            || selectedNode.type === "GGroup"
            || selectedNode.type === "GLoader3D"
        ) return false;
        const position = { x: Math.round(transform.x), y: Math.round(transform.y) };
        const pivot = { x: transform.pivotX, y: transform.pivotY };
        const positionChanged = selectedNode.x !== position.x || selectedNode.y !== position.y;
        const pivotChanged = selectedNode.pivotX !== pivot.x || selectedNode.pivotY !== pivot.y;
        if (!positionChanged && !pivotChanged) return true;
        const command: SetDisplayNodePropsCommand = {
            kind: "setDisplayNodeProps",
            selector: {
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                displayNodeId: selectedNode.id,
            },
            props: {
                ...(positionChanged ? { position } : {}),
                ...(pivotChanged ? { pivot } : {}),
            },
        };
        if (!await this.applyCommands(
            [command],
            `canvas pivot ${selectedNode.name || selectedNode.id} to ${pivot.x},${pivot.y}`,
        )) return false;
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", "pivot");
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-pivot",
            `${selectedNode.id}:${pivot.x},${pivot.y}@${position.x},${position.y}`,
        );
        return true;
    }

    async applyGraphPoints(transform: RuntimePreviewGraphPoints): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNode = this.getSelectedNode();
        const graph = selectedNode?.graphProperties;
        if (
            !selectedPackage
            || !selectedComponent
            || !selectedNode
            || selectedNode.id !== transform.nodeId
            || selectedNode.type !== "GGraph"
            || (graph?.graphType !== 3 && graph?.graphType !== 4)
        ) return false;
        const polygonPoints = transform.points;
        const regularDistances = transform.distances;
        if (graph.graphType === 3 && (
            !graph.points
            || !polygonPoints
            || polygonPoints.length < 6
            || polygonPoints.length % 2 !== 0
            || polygonPoints.some((value) => !Number.isFinite(value))
        )) return false;
        if (graph.graphType === 4 && (
            !regularDistances
            || regularDistances.length !== graph.sides
            || regularDistances.some((value) => !Number.isFinite(value) || value < 0 || value > 1)
        )) return false;
        const before = graph.graphType === 3
            ? graph.points!
            : Array.from({ length: graph.sides }, (_, index) => graph.distances?.[index] ?? 1);
        const after = graph.graphType === 3 ? polygonPoints! : regularDistances!;
        if (before.length === after.length && after.every((value, index) => value === before[index])) return true;
        const command: SetDisplayNodePropsCommand = {
            kind: "setDisplayNodeProps",
            selector: {
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                displayNodeId: selectedNode.id,
            },
            props: {
                graphProperties: {
                    ...structuredClone(graph),
                    ...(graph.graphType === 3 ? { points: [...polygonPoints!] } : { distances: [...regularDistances!] }),
                },
            },
        };
        if (!await this.applyCommands(
            [command],
            `canvas ${graph.graphType === 3 ? "polygon point" : "regular polygon radius"} ${selectedNode.name || selectedNode.id}`,
        )) return false;
        const changedIndex = after.findIndex((value, index) => value !== before[index]);
        const rawPointIndex = graph.graphType === 3
            ? Math.max(0, Math.floor((changedIndex >= 0 ? changedIndex : after.length - 2) / 2))
            : Math.max(0, changedIndex);
        const pointIndex = graph.graphType === 3
            ? Math.min(polygonPoints!.length / 2 - 1, rawPointIndex)
            : Math.min(regularDistances!.length - 1, rawPointIndex);
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", "graph-point");
        this.chrome.setDebugAttribute(
            "data-fairy-editor-canvas-graph-point",
            graph.graphType === 3
                ? `${selectedNode.id}:${pointIndex}:${polygonPoints![pointIndex * 2]},${polygonPoints![pointIndex * 2 + 1]}`
                : `${selectedNode.id}:${pointIndex}:distance=${regularDistances![pointIndex]}`,
        );
        return true;
    }

    async applyInlineText(nodeId: string, text: string): Promise<boolean> {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNode = selectedComponent?.children.find((node) => node.id === nodeId) || null;
        if (
            !selectedPackage
            || !selectedComponent
            || !selectedNode
            || selectedNode.locked
            || (selectedNode.type !== "GTextField"
                && selectedNode.type !== "GRichTextField"
                && selectedNode.type !== "GTextInput")
        ) return false;
        if (selectedNode.text === text) return true;
        const command: SetDisplayNodePropsCommand = {
            kind: "setDisplayNodeProps",
            selector: {
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                displayNodeId: selectedNode.id,
            },
            props: { text },
        };
        if (!await this.applyCommands(
            [command],
            `canvas inline text ${selectedNode.name || selectedNode.id}`,
        )) return false;
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-interaction", "inline-text");
        this.chrome.setDebugAttribute("data-fairy-editor-canvas-inline-text", `${selectedNode.id}:${text}`);
        return true;
    }

    private commitInlineText(nodeId: string, text: string): Promise<boolean> {
        return this.commitSingle(nodeId, () => this.applyInlineText(nodeId, text));
    }

    private async commitPositions(positions: RuntimePreviewNodePosition[]): Promise<boolean> {
        const applied = await this.commitSelection(positions, (value) => value.nodeId, () => this.applyPositions(positions, "canvas drag"));
        if (applied && positions.length === 1) {
            this.events?.canvasTransformCommitted?.({
                kind: "position",
                nodeId: positions[0].nodeId,
                values: [String(Math.round(positions[0].x)), String(Math.round(positions[0].y))],
            });
        }
        return applied;
    }

    private async commitTransforms(transforms: RuntimePreviewNodeTransform[]): Promise<boolean> {
        const applied = await this.commitSelection(transforms, (value) => value.nodeId, () => this.applyTransforms(transforms));
        if (applied && transforms.length === 1) {
            this.events?.canvasTransformCommitted?.({
                kind: "size",
                nodeId: transforms[0].nodeId,
                values: [String(Math.round(transforms[0].width)), String(Math.round(transforms[0].height))],
            });
        }
        return applied;
    }

    private async commitRotations(rotations: RuntimePreviewNodeRotation[]): Promise<boolean> {
        const applied = await this.commitSelection(rotations, (value) => value.nodeId, () => this.applyRotations(rotations));
        if (applied && rotations.length === 1) {
            this.events?.canvasTransformCommitted?.({
                kind: "rotation",
                nodeId: rotations[0].nodeId,
                values: [String(Math.round(rotations[0].rotation * 100) / 100)],
            });
        }
        return applied;
    }

    private commitPivot(pivot: RuntimePreviewNodePivot): Promise<boolean> {
        return this.commitSingle(pivot.nodeId, () => this.applyPivot(pivot));
    }

    private commitGraphPoints(points: RuntimePreviewGraphPoints): Promise<boolean> {
        return this.commitSingle(points.nodeId, () => this.applyGraphPoints(points));
    }

    private commitSelection<T>(values: T[], getNodeId: (value: T) => string, apply: () => Promise<boolean>): Promise<boolean> {
        const selectedIds = new Set(this.nodeIds);
        if (selectedIds.size === 0 || values.length !== selectedIds.size || values.some((value) => !selectedIds.has(getNodeId(value)))) {
            return Promise.resolve(false);
        }
        return this.session.runExclusive(apply);
    }

    private commitSingle(nodeId: string, apply: () => Promise<boolean>): Promise<boolean> {
        return this.nodeIds.length === 1 && this.nodeIds[0] === nodeId
            ? this.session.runExclusive(apply)
            : Promise.resolve(false);
    }

    private sameSelection(expected: string[]): boolean {
        const current = this.nodeIds;
        return expected.length === current.length && expected.every((nodeId) => current.includes(nodeId));
    }

    private async applyCommands(commands: SetDisplayNodePropsCommand[], summary: string): Promise<boolean> {
        try {
            const { result } = await this.session.applyDisplayNodePropsNow(commands, summary);
            if (result.ok) {
                if (result.noop) this.refreshPreview();
                this.chrome.setTransientStatus(result.noop ? `${summary}（未变化，已忽略）。` : `${summary}.`);
                return true;
            }
            this.refreshPreview();
            this.chrome.setStatus(`Command failed: ${result.error?.code || "unknown_error"}.`);
            return false;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.refreshPreview();
            this.chrome.setStatus(`Command failed: ${message}`, "error");
            console.error("[Editor Session] canvas command apply failed", error);
            return false;
        }
    }

    close(tab: DesktopDocumentTab, snapshot: EditorProjectSnapshot | null = this.session.snapshot): DesktopDocumentTab | null {
        const active = this.activeDocument.close(snapshot, tab);
        this.persist(snapshot);
        return active;
    }

    closeOthers(snapshot: EditorProjectSnapshot | null = this.session.snapshot): boolean {
        const active = this.getActiveTab(snapshot);
        if (!active) return false;
        for (const tab of this.workspace.getOpenTabs()) {
            if (getDesktopDocumentTabId(tab) !== getDesktopDocumentTabId(active)) this.workspace.close(tab, active);
        }
        this.persist(snapshot);
        return true;
    }

    closeAll(snapshot: EditorProjectSnapshot | null = this.session.snapshot): void {
        this.workspace.clear();
        this.activeDocument.setActiveSelection(snapshot, this.packageId, "");
        this.persist(snapshot);
    }

    cycle(delta: number, snapshot: EditorProjectSnapshot | null = this.session.snapshot): DesktopDocumentTab | null {
        const target = this.activeDocument.cycle(snapshot, delta);
        if (target) this.persist(snapshot);
        return target;
    }

    changeGroupPathDepth(
        targetDepth: number,
        options: { selectClosedGroup?: boolean } = {},
    ): string | null {
        const component = this.getSelectedComponent();
        const path = this.getActiveGroupPath(component);
        if (!Number.isInteger(targetDepth) || targetDepth < 0 || targetDepth >= path.length) return null;
        const closedGroupId = path[targetDepth] || "";
        this.workspace.setGroupPath(this.getActiveTab(), path.slice(0, targetDepth));
        this.syncPreviewScope();
        const closedGroup = component?.children.find((node) => node.id === closedGroupId) || null;
        if (
            options.selectClosedGroup !== false
            && closedGroup
            && !closedGroup.locked
            && closedGroup.visible !== false
        ) {
            this.setSelection([closedGroup.id], closedGroup.id);
        } else {
            this.clearSelection();
        }
        return closedGroupId;
    }

    openGroup(nodeId: string = this.primaryNodeId): string[] | null {
        const component = this.getSelectedComponent();
        const group = component?.children.find((node) => node.id === nodeId);
        if (!component || group?.type !== "GGroup") return null;
        const path = this.workspace.getPathForGroup(component, group.id);
        if (path.length === 0) return null;
        this.workspace.setGroupPath(this.getActiveTab(), path);
        this.syncPreviewScope();
        this.clearSelection();
        return path;
    }

    closeGroup(): string | null {
        const path = this.getActiveGroupPath();
        if (path.length === 0) return null;
        return this.changeGroupPathDepth(path.length - 1);
    }

    syncGroupPathForNode(nodeId: string): boolean {
        const component = this.getSelectedComponent();
        const tab = this.getActiveTab();
        if (!component || !tab) return false;
        const node = component.children.find((candidate) => candidate.id === nodeId);
        if (!node) return false;
        const currentPath = this.getActiveGroupPath(component);
        const targetPath = node.group
            ? this.workspace.getPathForGroup(component, node.group)
            : [];
        const same = currentPath.length === targetPath.length
            && currentPath.every((id, index) => id === targetPath[index]);
        if (same) return false;
        this.workspace.setGroupPath(tab, targetPath);
        this.workspace.syncGroupPathBar(tab, component);
        this.syncPreviewScope();
        return true;
    }

    reconcileGroupPathVisibility(
        hiddenNodeIds: ReadonlySet<string>,
    ): { changed: boolean; closedGroupId: string; remainingPath: string[] } {
        const component = this.getSelectedComponent();
        const tab = this.getActiveTab();
        if (!component || !tab || hiddenNodeIds.size === 0) {
            return { changed: false, closedGroupId: "", remainingPath: this.getActiveGroupPath(component) };
        }
        const path = this.getActiveGroupPath(component);
        const hiddenIndex = path.findIndex((groupId) => hiddenNodeIds.has(groupId));
        if (hiddenIndex < 0) {
            return { changed: false, closedGroupId: "", remainingPath: path };
        }
        const closedGroupId = this.changeGroupPathDepth(hiddenIndex, { selectClosedGroup: false })
            || path[hiddenIndex]
            || "";
        const remainingPath = path.slice(0, hiddenIndex);
        this.workspace.syncGroupPathBar(tab, component);
        return { changed: true, closedGroupId, remainingPath };
    }

    getReferencedComponentTab(nodeId: string = this.primaryNodeId): DesktopDocumentTab | null {
        const owner = this.getActiveTab();
        if (!owner || !nodeId) return null;
        return resolveDesktopReferencedComponentTab(
            this.session.liveSessionBridge.getWorkingProject(),
            owner,
            nodeId,
        );
    }

    resolveCommandTargetSelection(
        snapshot: EditorProjectSnapshot,
        targets: Parameters<ActiveDocumentController["resolveCommandTargetSelection"]>[1],
    ): ActiveDocumentSelection | null {
        return this.activeDocument.resolveCommandTargetSelection(snapshot, targets);
    }

    render(snapshot: EditorProjectSnapshot): void {
        const dirtyDocuments = this.session.getAuthoritativeDirtyDocumentIds();
        this.workspace.render(snapshot, this.getActiveTab(snapshot), dirtyDocuments);
        this.syncPreviewScope(snapshot);
        this.persist(snapshot);
    }

    syncPreviewScope(snapshot: EditorProjectSnapshot | null = this.session.snapshot): void {
        const component = this.getSelectedComponent(snapshot);
        if (!component) {
            this.preview.setScopedNodeIds(null, "", []);
            return;
        }
        const path = this.getActiveGroupPath(component);
        const activeGroupId = path[path.length - 1] || "";
        this.preview.setScopedNodeIds(
            path.length > 0 ? this.getScopedNodeIds(component) : null,
            activeGroupId,
            path,
        );
    }

    reset(): void {
        this.workspace.clear();
        this.activeDocument.reset();
        this.preview.setScopedNodeIds(null, "", []);
        this.viewByDocument.clear();
    }

    restore(snapshot: EditorProjectSnapshot): boolean {
        const selection = this.readPersistedSelection();
        return Boolean(selection?.projectId === snapshot.project.id && this.activeDocument.restore(snapshot, selection));
    }

    persist(snapshot: EditorProjectSnapshot | null = this.session.snapshot): void {
        if (typeof window === "undefined") return;
        const selection = this.activeDocument.createPersistedSelection(snapshot);
        if (!selection) return;
        try {
            window.localStorage.setItem(this.storageKey, JSON.stringify(selection));
        } catch {
            // Local storage is optional UI state; project persistence remains in browser workspace storage.
        }
    }

    private get storageKey(): string {
        return `${PROJECT_SELECTION_STORAGE_KEY}:${this.session.projectStorage.getWorkspaceName()}`;
    }

    private readPersistedSelection(): PersistedEditorSelection | null {
        if (typeof window === "undefined") return null;
        try {
            const scoped = window.localStorage.getItem(this.storageKey);
            const raw = scoped ?? (
                this.session.projectStorage.getWorkspaceName() === DEFAULT_BROWSER_WORKSPACE_ID
                    ? window.localStorage.getItem(PROJECT_SELECTION_STORAGE_KEY)
                    : null
            );
            if (!raw) return null;
            const value = JSON.parse(raw) as Partial<PersistedEditorSelection>;
            if (
                typeof value.projectId !== "string"
                || typeof value.packageId !== "string"
                || typeof value.componentId !== "string"
                || typeof value.displayNodeId !== "string"
            ) return null;
            const openDocuments = Array.isArray(value.openDocuments)
                ? value.openDocuments.filter((tab): tab is DesktopDocumentTab => (
                    !!tab && typeof tab.packageId === "string" && typeof tab.componentId === "string"
                ))
                : undefined;
            const groupPaths = Array.isArray(value.groupPaths)
                ? value.groupPaths.filter((entry): entry is DesktopDocumentTab & { groupIds: string[] } => (
                    !!entry
                    && typeof entry.packageId === "string"
                    && typeof entry.componentId === "string"
                    && Array.isArray(entry.groupIds)
                    && entry.groupIds.every((groupId) => typeof groupId === "string")
                ))
                : undefined;
            return { ...value, openDocuments, groupPaths } as PersistedEditorSelection;
        } catch {
            return null;
        }
    }

    resetRuntimePackages(): void {
        this.authoringPreview.resetRuntimePackages();
    }

    refreshPreview(): void {
        this.events?.refreshPreview();
    }

    waitForPreviewReady(timeoutMs = 15_000): Promise<void> {
        return this.preview.waitForPreviewReady(timeoutMs);
    }

    async compileActiveComponentPreview(): Promise<boolean> {
        const snapshot = this.session.snapshot;
        const pkg = this.activeDocument.getPackage(snapshot);
        const component = this.activeDocument.getComponent(snapshot);
        if (!snapshot || !pkg || !component) {
            this.chrome.setStatus("请先打开一个组件后再即时编译预览。");
            return false;
        }
        this.chrome.setStatus(`正在即时编译预览 ${pkg.name}/${component.name}…`);
        await this.preview.compileLivePreview(
            snapshot.project.id,
            pkg.id,
            pkg.name,
            component,
            this.nodeIds,
        );
        return true;
    }

    dispose(): void {
        this.events = null;
        this.unbindPreview();
        this.workspace.dispose();
    }
}

export function createDocumentAuthoringModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: "fairygui.document-authoring",
        hotReloadable: false,
        activate(context) {
            const chrome = context.requireService<EditorShellChrome>(SHELL_CHROME_SERVICE);
            const session = context.requireService<EditorProjectSession>(PROJECT_SESSION_SERVICE);
            const preview = context.requireService<EditorAuthoringPreview>(
                AUTHORING_PREVIEW_SERVICE,
            );
            const document = new EditorDocumentAuthoring(chrome, session, preview);
            context.provideService(DOCUMENT_AUTHORING_SERVICE, document);
            context.onDeactivate(chrome.registerToolMenuContribution({
                id: "fairygui.live-component-preview",
                itemName: "desktopMenuCompileLivePreview",
                title: "即时编译预览当前组件",
                isEnabled: () => (
                    session.commandAdapter.getSessionState().liveSession
                    && Boolean(document.activeDocument.getComponent(session.snapshot))
                ),
                run: () => { void document.compileActiveComponentPreview(); },
            }));
            return () => document.dispose();
        },
    };
}
