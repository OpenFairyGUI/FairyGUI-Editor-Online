import {
    getFguiVisualLocalRect,
    readFguiObjectGlobalBounds,
    type FguiObjectLike,
} from "@openfairygui/preview-kit";
import type { ProjectSnapshotComponent, ProjectSnapshotDisplayNode } from "../model/ProjectSnapshot";
import {
    AuthoringRuntimePackageLoader,
    type AuthoringRuntimePackageLoadResult,
} from "./AuthoringRuntimePackageLoader";
import {
    getDesktopCanvasBounds,
    getDesktopCanvasMarqueeSelection,
    hasDesktopCanvasDragMoved,
    resolveDesktopCanvasDirectionalResize,
    resolveDesktopCanvasDragPosition,
    resolveDesktopCanvasGraphPoint,
    resolveDesktopCanvasGroupBoundsResize,
    resolveDesktopCanvasRegularPolygonDistance,
    resolveDesktopCanvasGroupRotation,
    resolveDesktopCanvasPivot,
    resolveDesktopCanvasRect,
    resolveDesktopCanvasRotation,
    snapDesktopCanvasValue,
    type DesktopCanvasPoint,
    type DesktopCanvasResizeHandle,
} from "./DesktopCanvasInteraction";
import type { EditorCommandOperation, GraphEditableProperties } from "../model/EditorCommand";
import {
    planAuthoringPreviewProjection,
    type AuthoringPreviewProjectionPlan,
} from "./AuthoringPreviewProjection";
import type { AuthoringNodeVisualOverride } from "./AuthoringGearPreview";
import {
    fairyGuiColorToRgbHex,
    fairyGuiColorToRuntimeColor,
} from "./FairyGuiColor";
import { setDisplayObjectPixelSnap } from "./DisplayQuality";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    resolveResizeHandleCursor,
    setEditorCursor,
    type EditorCursorSpec,
} from "./EditorCursorManager";
import {
    collectGroupDescendantIds,
    getTopLevelSelectedNodeIds,
    isGroupSolverNode,
    resolveGroupNodeHitTarget,
    solveGroupResize,
    solveGroupRotation,
    solveGroupTranslation,
    type GroupSolverNode,
    type GroupSolverNodePatch,
} from "./GroupLayoutSolver";
import {
    computeDesktopGroupRenderDepths,
    getDesktopGroupOrderedNodeIds,
} from "./DesktopGroupIsolation";

export type RuntimePreviewSelectionHandler = (
    nodeIds: string[],
    primaryNodeId: string,
) => void;
export type RuntimePreviewPackageLoadHandler = (result: AuthoringRuntimePackageLoadResult) => void;
export interface RuntimePreviewNodePosition {
    nodeId: string;
    x: number;
    y: number;
}
export interface RuntimePreviewNodeTransform extends RuntimePreviewNodePosition {
    width: number;
    height: number;
}
export interface RuntimePreviewNodeRotation extends RuntimePreviewNodePosition {
    rotation: number;
}
export interface RuntimePreviewNodePivot extends RuntimePreviewNodePosition {
    pivotX: number;
    pivotY: number;
}
export interface RuntimePreviewGraphPoints {
    nodeId: string;
    points: number[] | null;
    distances: number[] | null;
}
export type RuntimePreviewNodeMoveHandler = (
    positions: RuntimePreviewNodePosition[],
) => Promise<boolean>;
export type RuntimePreviewNodeResizeHandler = (
    transforms: RuntimePreviewNodeTransform[],
) => Promise<boolean>;
export type RuntimePreviewNodeRotateHandler = (
    transforms: RuntimePreviewNodeRotation[],
) => Promise<boolean>;
export type RuntimePreviewNodePivotHandler = (
    transform: RuntimePreviewNodePivot,
) => Promise<boolean>;
export type RuntimePreviewGraphPointsHandler = (
    transform: RuntimePreviewGraphPoints,
) => Promise<boolean>;
export type RuntimePreviewViewChangeHandler = (
    zoom: number,
    panX: number,
    panY: number,
) => void;
export type RuntimePreviewCreateNodeHandler = (point: DesktopCanvasPoint) => Promise<boolean>;
export type RuntimePreviewOpenNodeHandler = (nodeId: string) => void;
export type RuntimePreviewContextMenuHandler = () => void;
export interface RuntimePreviewExtraHandlers {
    onEmptyDoubleClick?: () => void;
    onGraphPointContextMenu?: (nodeId: string, pointIndex: number, anchor: fgui.GObject) => void;
    onCommitInlineText?: (nodeId: string, text: string) => Promise<boolean>;
}

interface RuntimePreviewBinding {
    object: fgui.GObject;
}

interface RuntimePreviewObjectSnapshot {
    object: fgui.GObject;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
}

interface RuntimePreviewDragItem {
    nodeId: string;
    object: fgui.GObject;
    startObjectPosition: DesktopCanvasPoint;
    startProjectPosition: DesktopCanvasPoint;
    targetPosition: DesktopCanvasPoint;
}

interface RuntimePreviewDragState {
    touchId: number;
    startedAt: number;
    startStagePointer: DesktopCanvasPoint;
    startLocalPointer: DesktopCanvasPoint;
    items: RuntimePreviewDragItem[];
    topLevelNodeIds: string[];
    topLevelItems: RuntimePreviewDragItem[];
    primaryTopLevelItem: RuntimePreviewDragItem;
    solverNodes: GroupSolverNode[];
    startStates: Map<string, RuntimePreviewObjectSnapshot>;
    appliedNodeIds: Set<string>;
    lastDx: number | null;
    lastDy: number | null;
    moved: boolean;
}

interface RuntimePreviewMarqueeState {
    touchId: number;
    startStagePointer: DesktopCanvasPoint;
    currentStagePointer: DesktopCanvasPoint;
    additive: boolean;
    lastRectKey: string;
    moved: boolean;
}

interface RuntimePreviewResizeItem extends RuntimePreviewNodeTransform {
    object: fgui.GObject;
    startObjectPosition: DesktopCanvasPoint;
    startObjectSize: { width: number; height: number };
    pivotX: number;
    pivotY: number;
    pivotAsAnchor: boolean;
}

interface RuntimePreviewResizeState {
    touchId: number;
    handle: DesktopCanvasResizeHandle;
    aspectLocked: boolean;
    startStagePointer: DesktopCanvasPoint;
    startLocalPointer: DesktopCanvasPoint;
    startBounds: { x: number; y: number; width: number; height: number };
    items: RuntimePreviewResizeItem[];
    topLevelItems: RuntimePreviewResizeItem[];
    topLevelResizeInput: Array<{
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
        pivotX: number;
        pivotY: number;
        pivotAsAnchor: boolean;
    }>;
    targets: RuntimePreviewNodeTransform[];
    solverNodes: GroupSolverNode[];
    startStates: Map<string, RuntimePreviewObjectSnapshot>;
    appliedNodeIds: Set<string>;
    lastBoundsKey: string;
    moved: boolean;
}

interface RuntimePreviewInlineTextSession {
    nodeId: string;
    initialText: string;
    container: fgui.GComponent;
    background: fgui.GGraph;
    input: fgui.GTextInput;
    closing: boolean;
}

interface RuntimePreviewRotateItem {
    nodeId: string;
    object: fgui.GObject;
    startObjectPosition: DesktopCanvasPoint;
    startObjectRotation: number;
}

interface RuntimePreviewRotateState {
    touchId: number;
    centerStage: DesktopCanvasPoint;
    centerProject: DesktopCanvasPoint;
    startStagePointer: DesktopCanvasPoint;
    items: RuntimePreviewRotateItem[];
    primaryItem: RuntimePreviewRotateItem;
    topLevelNodeIds: string[];
    usesGroupSolver: boolean;
    targets: RuntimePreviewNodeRotation[];
    solverNodes: GroupSolverNode[];
    solverById: Map<string, GroupSolverNode>;
    startStates: Map<string, RuntimePreviewObjectSnapshot>;
    appliedNodeIds: Set<string>;
    lastDeltaDegrees: number | null;
    moved: boolean;
}

interface RuntimePreviewPivotState {
    touchId: number;
    startStagePointer: DesktopCanvasPoint;
    nodeId: string;
    object: fgui.GObject;
    startPosition: DesktopCanvasPoint;
    startPivot: DesktopCanvasPoint;
    size: { width: number; height: number };
    scale: DesktopCanvasPoint;
    rotation: number;
    pivotAsAnchor: boolean;
    target: RuntimePreviewNodePivot;
    lastTargetKey: string;
    moved: boolean;
}

interface RuntimePreviewPanState {
    touchId: number;
    startStagePointer: DesktopCanvasPoint;
    startPan: DesktopCanvasPoint;
}

interface RuntimePreviewGraphPointState {
    touchId: number;
    startStagePointer: DesktopCanvasPoint;
    nodeId: string;
    object: fgui.GGraph;
    pointIndex: number;
    properties: GraphEditableProperties;
    startPoints: number[];
    targetPoints: number[];
    startDistances: number[] | null;
    targetDistances: number[] | null;
    moved: boolean;
}

const PREVIEW_ROOT_NAME = "runtimePreviewRoot";
const CANVAS_BACKGROUND_NAME = "runtimePreviewBackground";
const COMPONENT_CANVAS_BACKGROUND_NAME = "runtimePreviewComponentCanvas";
const SELECTION_FRAME_NAME = "runtimePreviewSelection";
const MARQUEE_FRAME_NAME = "runtimePreviewMarquee";
const RESIZE_HANDLE_NAME = "runtimePreviewResizeHandle";
const ROTATE_HANDLE_NAME = "runtimePreviewRotateHandle";
const PIVOT_HANDLE_NAME = "runtimePreviewPivotHandle";
const GRAPH_POINT_HANDLE_NAME = "runtimePreviewGraphPointHandle";
const EDITING_VERTICES_BAR_NAME = "runtimePreviewEditingVerticesBar";
const INLINE_TEXT_EDITOR_NAME = "runtimePreviewInlineTextEditor";
const DOUBLE_CLICK_INTERVAL_MS = 600;
const DOUBLE_CLICK_MAX_DISTANCE_PX = 12;
const DRAG_START_GRACE_MS = 100;
const DRAG_START_FAST_DISTANCE_PX = 10;
const GROUP_ISOLATION_DIMMED_ALPHA = 0.3;
const GROUP_SELECTION_FRAME_COLOR = "#1cbb74";
const DEFAULT_SELECTION_FRAME_COLOR = "#6db8ff";
const DEFAULT_RESIZE_HANDLE_FILL_COLOR = "#3f9ee8";
const MIN_CANVAS_ZOOM = 0.25;
const MAX_CANVAS_ZOOM = 16;
const RESIZE_HANDLE_SPECS: Array<{
    handle: DesktopCanvasResizeHandle;
    cursor: string;
    xFactor: number;
    yFactor: number;
}> = [
    { handle: "nw", cursor: "nwse-resize", xFactor: 0, yFactor: 0 },
    { handle: "n", cursor: "ns-resize", xFactor: 0.5, yFactor: 0 },
    { handle: "ne", cursor: "nesw-resize", xFactor: 1, yFactor: 0 },
    { handle: "e", cursor: "ew-resize", xFactor: 1, yFactor: 0.5 },
    { handle: "se", cursor: "nwse-resize", xFactor: 1, yFactor: 1 },
    { handle: "s", cursor: "ns-resize", xFactor: 0.5, yFactor: 1 },
    { handle: "sw", cursor: "nesw-resize", xFactor: 0, yFactor: 1 },
    { handle: "w", cursor: "ew-resize", xFactor: 0, yFactor: 0.5 },
];
const PREVIEW_PADDING = 24;
const WORKSPACE_BACKGROUND_COLOR: string = "#666666";
const WORKSPACE_CANVAS_COLOR: string = "#999999";
const CANVAS_DRAG_CURSOR_OWNER = "canvas-drag";
const CANVAS_PAN_SHORTCUT_CURSOR_OWNER = "canvas-pan-shortcut";
const CANVAS_HANDLE_CURSOR_OWNER = "canvas-handle";
const CANVAS_TOOL_CURSOR_OWNER = "canvas-tool";

export interface RuntimePreviewCanvasSettings {
    backgroundColor: string;
    canvasColor: string;
    componentEdge: boolean;
    alignmentGuides: boolean;
    showGrid: boolean;
    gridSize: number;
    gridBrightness: number;
}

export class RuntimePreviewController {
    private readonly owner: fgui.GComponent;
    private readonly viewport: fgui.GObject;
    private readonly placeholder: fgui.GObject | null;
    private readonly canvasBackground: fgui.GGraph;
    private readonly componentCanvasBackground: fgui.GGraph;
    private readonly selectionFrame: fgui.GGraph;
    private readonly marqueeFrame: fgui.GGraph;
    private readonly resizeHandle: fgui.GGraph;
    private readonly resizeHandles = new Map<DesktopCanvasResizeHandle, fgui.GGraph>();
    private readonly rotateHandle: fgui.GGraph;
    private readonly pivotHandle: fgui.GGraph;
    private readonly snapVerticalGuide: fgui.GGraph;
    private readonly snapHorizontalGuide: fgui.GGraph;
    private readonly editingVerticesBar: fgui.GObject | null;
    private readonly onSelectNode: RuntimePreviewSelectionHandler;
    private readonly onRuntimePackageLoad?: RuntimePreviewPackageLoadHandler;
    private readonly onMoveNode?: RuntimePreviewNodeMoveHandler;
    private readonly onResizeNode?: RuntimePreviewNodeResizeHandler;
    private readonly onRotateNode?: RuntimePreviewNodeRotateHandler;
    private readonly onPivotNode?: RuntimePreviewNodePivotHandler;
    private readonly onGraphPoints?: RuntimePreviewGraphPointsHandler;
    private readonly onViewChange?: RuntimePreviewViewChangeHandler;
    private readonly onCreateNode?: RuntimePreviewCreateNodeHandler;
    private readonly onOpenNode?: RuntimePreviewOpenNodeHandler;
    private readonly onContextMenu?: RuntimePreviewContextMenuHandler;
    private readonly extraHandlers?: RuntimePreviewExtraHandlers;
    private readonly runtimePackageLoader: AuthoringRuntimePackageLoader;
    private readonly graphPointHandles: fgui.GGraph[] = [];
    private inlineTextSession: RuntimePreviewInlineTextSession | null = null;
    private activeResizeCursor = "";
    private hoveredHandleKey = "";
    private hoveredHandleCursor: EditorCursorSpec | null = null;
    private lastEmptyClickAt = 0;
    private lastEmptyClickStagePointer: DesktopCanvasPoint | null = null;
    private previewRoot: fgui.GComponent | null = null;
    private previewPackageName = "";
    private previewComponentId = "";
    private previewSourceRevision = "";
    private projectedComponent: ProjectSnapshotComponent | null = null;
    private selectedNodeId = "";
    private selectedNodeIds = new Set<string>();
    private bindings: RuntimePreviewBinding[] = [];
    private readonly previewObjects = new Map<string, fgui.GObject>();
    private readonly previewObjectSignatures = new Map<string, string>();
    private readonly authoringProxyIds = new Set<string>();
    private editorHiddenNodeIds = new Set<string>();
    private scopedNodeIds: Set<string> | null = null;
    private activeGroupId = "";
    private activeGroupPath: string[] = [];
    private showAllInvisibleNodes = false;
    private previewGearOverridesComponentId = "";
    private previewGearOverrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null = null;
    private previewLockedGearOverrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null = null;
    private previewTransitionOverridesComponentId = "";
    private previewTransitionOverrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null = null;
    private publishedRuntimeNodeOrder: string[] = [];
    private runtimePublishRequired = false;
    private dragState: RuntimePreviewDragState | null = null;
    private marqueeState: RuntimePreviewMarqueeState | null = null;
    private resizeState: RuntimePreviewResizeState | null = null;
    private rotateState: RuntimePreviewRotateState | null = null;
    private pivotState: RuntimePreviewPivotState | null = null;
    private graphPointState: RuntimePreviewGraphPointState | null = null;
    private graphPointEditing = false;
    private graphShapeLocked = false;
    private panState: RuntimePreviewPanState | null = null;
    private snapEnabled = false;
    private snapStep = 8;
    private canvasSettings: RuntimePreviewCanvasSettings = {
        backgroundColor: WORKSPACE_BACKGROUND_COLOR,
        canvasColor: WORKSPACE_CANVAS_COLOR,
        componentEdge: true,
        alignmentGuides: true,
        showGrid: false,
        gridSize: 8,
        gridBrightness: 30,
    };
    private panShortcutActive = false;
    private panToolActive = false;
    private pointerInsideViewport = false;
    private zoom = 1;
    private panX = 0;
    private panY = 0;
    private panRafId: number | null = null;
    private pendingPanCommit = false;
    private interactionRafId: number | null = null;
    private pendingInteractionMove: {
        touchId: number;
        stageX: number;
        stageY: number;
        shiftKey: boolean;
    } | null = null;
    private alignmentGuideCache: { candidateX: number[]; candidateY: number[] } | null = null;
    private lastRootLayoutX = 0;
    private lastRootLayoutY = 0;
    private hasRootLayoutPosition = false;
    private canvasBackgroundSignature = "";
    private componentCanvasGraphicsSignature = "";
    private selectionFrameStyleSignature = "";
    private resizeHandleFillColor = DEFAULT_RESIZE_HANDLE_FILL_COLOR;
    private projectedNodeById = new Map<string, ProjectSnapshotDisplayNode>();
    private projectedNodeMapSource: ProjectSnapshotComponent | null = null;
    private restoreOwnerScrollPaneContentSize: (() => void) | null = null;
    private canvasFocused = false;
    private creationMode = false;
    private objectPickMode = false;
    private lastClickNodeId = "";
    private lastClickAt = 0;
    private lastClickStagePointer: DesktopCanvasPoint | null = null;
    private refreshRevision = 0;
    private currentLoadPromise: Promise<void> | null = null;
    private disposed = false;

    constructor(
        owner: fgui.GComponent,
        viewport: fgui.GObject,
        onSelectNode: RuntimePreviewSelectionHandler,
        placeholder: fgui.GObject | null = null,
        onRuntimePackageLoad?: RuntimePreviewPackageLoadHandler,
        runtimePackageLoader: AuthoringRuntimePackageLoader = new AuthoringRuntimePackageLoader(),
        onMoveNode?: RuntimePreviewNodeMoveHandler,
        onResizeNode?: RuntimePreviewNodeResizeHandler,
        onRotateNode?: RuntimePreviewNodeRotateHandler,
        onPivotNode?: RuntimePreviewNodePivotHandler,
        onGraphPoints?: RuntimePreviewGraphPointsHandler,
        onViewChange?: RuntimePreviewViewChangeHandler,
        onCreateNode?: RuntimePreviewCreateNodeHandler,
        onOpenNode?: RuntimePreviewOpenNodeHandler,
        onContextMenu?: RuntimePreviewContextMenuHandler,
        extraHandlers?: RuntimePreviewExtraHandlers,
    ) {
        this.owner = owner;
        this.viewport = viewport;
        this.configureOwnerScrollPane();
        this.placeholder = placeholder;
        this.onSelectNode = onSelectNode;
        this.onRuntimePackageLoad = onRuntimePackageLoad;
        this.onMoveNode = onMoveNode;
        this.onResizeNode = onResizeNode;
        this.onRotateNode = onRotateNode;
        this.onPivotNode = onPivotNode;
        this.onGraphPoints = onGraphPoints;
        this.onViewChange = onViewChange;
        this.onCreateNode = onCreateNode;
        this.onOpenNode = onOpenNode;
        this.onContextMenu = onContextMenu;
        this.extraHandlers = extraHandlers;
        this.runtimePackageLoader = runtimePackageLoader;

        this.canvasBackground = new fgui.GGraph();
        this.canvasBackground.name = CANVAS_BACKGROUND_NAME;
        this.canvasBackground.touchable = true;
        this.canvasBackground.on(Laya.Event.MOUSE_DOWN, this, this.onPreviewObjectMouseDown);
        this.canvasBackground.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onPreviewObjectRightMouseDown);
        this.owner.addChild(this.canvasBackground);

        this.componentCanvasBackground = new fgui.GGraph();
        this.componentCanvasBackground.name = COMPONENT_CANVAS_BACKGROUND_NAME;
        this.componentCanvasBackground.touchable = false;
        this.componentCanvasBackground.visible = false;
        this.owner.addChild(this.componentCanvasBackground);

        this.selectionFrame = new fgui.GGraph();
        this.selectionFrame.name = SELECTION_FRAME_NAME;
        this.selectionFrame.touchable = false;
        this.selectionFrame.visible = false;
        this.selectionFrame.drawRect(1, "#6db8ff", "rgba(0,0,0,0)");
        this.owner.addChild(this.selectionFrame);

        this.marqueeFrame = new fgui.GGraph();
        this.marqueeFrame.name = MARQUEE_FRAME_NAME;
        this.marqueeFrame.touchable = false;
        this.marqueeFrame.visible = false;
        this.marqueeFrame.drawRect(1, "#8ac6ff", "rgba(109,184,255,0.12)");
        this.owner.addChild(this.marqueeFrame);

        for (const spec of RESIZE_HANDLE_SPECS) {
            const handle = new fgui.GGraph();
            handle.name = spec.handle === "se"
                ? RESIZE_HANDLE_NAME
                : `${RESIZE_HANDLE_NAME}_${spec.handle}`;
            handle.touchable = true;
            handle.visible = false;
            handle.setSize(8, 8);
            handle.drawRect(1, "#d8efff", "#3f9ee8");
            handle.on(Laya.Event.MOUSE_DOWN, this, this.onResizeHandleMouseDown, [spec.handle]);
            handle.on(Laya.Event.MOUSE_OVER, this, this.onResizeHandleMouseOver, [spec.handle, spec.cursor]);
            handle.on(Laya.Event.MOUSE_OUT, this, this.onResizeHandleMouseOut, [spec.handle]);
            this.owner.addChild(handle);
            this.resizeHandles.set(spec.handle, handle);
        }
        this.resizeHandle = this.resizeHandles.get("se")!;

        this.rotateHandle = new fgui.GGraph();
        this.rotateHandle.name = ROTATE_HANDLE_NAME;
        this.rotateHandle.touchable = true;
        this.rotateHandle.visible = false;
        this.rotateHandle.setSize(10, 10);
        this.rotateHandle.drawRect(1, "#d8efff", "#ef9f3f");
        this.rotateHandle.on(Laya.Event.MOUSE_DOWN, this, this.onRotateHandleMouseDown);
        this.rotateHandle.on(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver, ["rotate", EDITOR_CURSORS.rotateReady]);
        this.rotateHandle.on(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut, ["rotate"]);
        this.owner.addChild(this.rotateHandle);

        this.pivotHandle = new fgui.GGraph();
        this.pivotHandle.name = PIVOT_HANDLE_NAME;
        this.pivotHandle.touchable = true;
        this.pivotHandle.visible = false;
        this.pivotHandle.setSize(10, 10);
        this.pivotHandle.drawRect(1, "#ffffff", "#d45cff");
        this.pivotHandle.on(Laya.Event.MOUSE_DOWN, this, this.onPivotHandleMouseDown);
        this.pivotHandle.on(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver, ["pivot", EDITOR_CURSORS.move]);
        this.pivotHandle.on(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut, ["pivot"]);
        this.owner.addChild(this.pivotHandle);

        this.snapVerticalGuide = new fgui.GGraph();
        this.snapVerticalGuide.name = "runtimePreviewSnapVertical";
        this.snapVerticalGuide.touchable = false;
        this.snapVerticalGuide.visible = false;
        this.snapVerticalGuide.setSize(1, 1);
        this.snapVerticalGuide.drawRect(0, "#57d6ff", "#57d6ff");
        this.owner.addChild(this.snapVerticalGuide);

        this.snapHorizontalGuide = new fgui.GGraph();
        this.snapHorizontalGuide.name = "runtimePreviewSnapHorizontal";
        this.snapHorizontalGuide.touchable = false;
        this.snapHorizontalGuide.visible = false;
        this.snapHorizontalGuide.setSize(1, 1);
        this.snapHorizontalGuide.drawRect(0, "#57d6ff", "#57d6ff");
        this.owner.addChild(this.snapHorizontalGuide);

        this.editingVerticesBar = this.createEditingVerticesBar();
        if (this.editingVerticesBar) {
            this.editingVerticesBar.name = EDITING_VERTICES_BAR_NAME;
            this.editingVerticesBar.visible = false;
            this.editingVerticesBar.onClick(this, this.onEditingVerticesBarClick);
            this.editingVerticesBar.on(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver, ["verticesBar", EDITOR_CURSORS.pointer]);
            this.editingVerticesBar.on(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut, ["verticesBar"]);
            this.owner.addChild(this.editingVerticesBar);
        }

        this.owner.on(Laya.Event.ROLL_OVER, this, this.onViewportRollOver);
        this.owner.on(Laya.Event.ROLL_OUT, this, this.onViewportRollOut);
        Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
        Laya.stage.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onStageRightMouseDown);
        Laya.stage.on(Laya.Event.MOUSE_WHEEL, this, this.onStageMouseWheel);
    }

    dispose(): void {
        this.disposed = true;
        this.cancelPendingPanFrame();
        this.cancelPendingInteractionFrame();
        this.alignmentGuideCache = null;
        this.refreshRevision += 1;
        this.panShortcutActive = false;
        this.panToolActive = false;
        this.pointerInsideViewport = false;
        this.hoveredHandleKey = "";
        this.hoveredHandleCursor = null;
        this.setResizeCursor("");
        this.cancelInlineTextEdit();
        this.clearPreview();
        this.clearAllCanvasCursors();
        this.restoreOwnerScrollPaneContentSize?.();
        this.restoreOwnerScrollPaneContentSize = null;
        this.previewGearOverrides = null;
        this.previewLockedGearOverrides = null;
        this.previewGearOverridesComponentId = "";
        this.previewTransitionOverrides = null;
        this.previewTransitionOverridesComponentId = "";
        this.runtimePackageLoader.reset();
        this.owner.off(Laya.Event.ROLL_OVER, this, this.onViewportRollOver);
        this.owner.off(Laya.Event.ROLL_OUT, this, this.onViewportRollOut);
        Laya.stage.off(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
        Laya.stage.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onStageRightMouseDown);
        Laya.stage.off(Laya.Event.MOUSE_WHEEL, this, this.onStageMouseWheel);
        if (this.selectionFrame.parent) {
            this.owner.removeChild(this.selectionFrame, true);
        }
        if (this.marqueeFrame.parent) {
            this.owner.removeChild(this.marqueeFrame, true);
        }
        for (const handle of this.resizeHandles.values()) {
            handle.off(Laya.Event.MOUSE_DOWN, this, this.onResizeHandleMouseDown);
            handle.off(Laya.Event.MOUSE_OVER, this, this.onResizeHandleMouseOver);
            handle.off(Laya.Event.MOUSE_OUT, this, this.onResizeHandleMouseOut);
            if (handle.parent) {
                this.owner.removeChild(handle, true);
            }
        }
        this.resizeHandles.clear();
        this.rotateHandle.off(Laya.Event.MOUSE_DOWN, this, this.onRotateHandleMouseDown);
        this.rotateHandle.off(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver);
        this.rotateHandle.off(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut);
        if (this.rotateHandle.parent) {
            this.owner.removeChild(this.rotateHandle, true);
        }
        this.pivotHandle.off(Laya.Event.MOUSE_DOWN, this, this.onPivotHandleMouseDown);
        this.pivotHandle.off(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver);
        this.pivotHandle.off(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut);
        if (this.pivotHandle.parent) {
            this.owner.removeChild(this.pivotHandle, true);
        }
        for (const handle of this.graphPointHandles) {
            handle.off(Laya.Event.MOUSE_DOWN, this, this.onGraphPointHandleMouseDown);
            handle.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onGraphPointHandleRightMouseDown);
            handle.off(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver);
            handle.off(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut);
            if (handle.parent) this.owner.removeChild(handle, true);
        }
        this.graphPointHandles.length = 0;
        if (this.editingVerticesBar) {
            this.editingVerticesBar.offClick(this, this.onEditingVerticesBarClick);
            this.editingVerticesBar.off(Laya.Event.ROLL_OVER, this, this.onHandleMouseOver);
            this.editingVerticesBar.off(Laya.Event.ROLL_OUT, this, this.onHandleMouseOut);
            if (this.editingVerticesBar.parent) {
                this.owner.removeChild(this.editingVerticesBar, true);
            }
        }
        if (this.snapVerticalGuide.parent) {
            this.owner.removeChild(this.snapVerticalGuide, true);
        }
        if (this.snapHorizontalGuide.parent) {
            this.owner.removeChild(this.snapHorizontalGuide, true);
        }
        this.canvasBackground.off(Laya.Event.MOUSE_DOWN, this, this.onPreviewObjectMouseDown);
        this.canvasBackground.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onPreviewObjectRightMouseDown);
        if (this.canvasBackground.parent) {
            this.owner.removeChild(this.canvasBackground, true);
        }
        if (this.componentCanvasBackground.parent) {
            this.owner.removeChild(this.componentCanvasBackground, true);
        }
    }

    setObjectPickMode(enabled: boolean): void {
        if (this.objectPickMode === enabled) return;
        this.objectPickMode = enabled;
        if (enabled) {
            this.cancelCanvasInteraction(true);
            this.cancelInlineTextEdit();
            this.setGraphPointEditing(false);
        }
        this.pointerInsideViewport = this.isPointerInsideViewport();
        this.updateSelectionFrame();
        this.syncCanvasCursor();
    }

    isObjectPickMode(): boolean {
        return this.objectPickMode;
    }

    refresh(
        projectId: string,
        packageName: string,
        component: ProjectSnapshotComponent | null,
        selectedNodeIds: string[],
        packageId = "",
    ): void {
        if (this.disposed) return;
        const refreshRevision = ++this.refreshRevision;
        this.selectNodes(selectedNodeIds);
        const sourceRevision = this.runtimePackageLoader.getSourceRevision();

        if (!packageName || !component) {
            this.clearPreview();
            return;
        }

        const isSameComponent = this.previewRoot
            && this.previewPackageName === packageName
            && this.previewComponentId === component.id
            && (
                this.previewSourceRevision === sourceRevision
                || this.previewSourceRevision.startsWith("live_preview:")
            );
        if (isSameComponent) {
            this.projectedComponent = component;
            this.synchronizeAuthoringObjects(component);
            this.layout();
            this.updateSelectionFrame();
            return;
        }

        this.clearPreview();
        const loadPromise = this.loadRuntimePackage(refreshRevision, projectId, packageName, component, packageId, false);
        this.trackPreviewLoad(loadPromise);
    }

    compileLivePreview(
        projectId: string,
        packageId: string,
        packageName: string,
        component: ProjectSnapshotComponent | null,
        selectedNodeIds: string[],
    ): Promise<void> {
        if (this.disposed || !packageId || !packageName || !component) {
            return Promise.resolve();
        }
        const refreshRevision = ++this.refreshRevision;
        this.selectNodes(selectedNodeIds);
        this.clearPreview();
        const loadPromise = this.loadRuntimePackage(refreshRevision, projectId, packageName, component, packageId, true);
        this.trackPreviewLoad(loadPromise);
        return loadPromise;
    }

    async waitForPreviewReady(timeoutMs = 15_000): Promise<void> {
        const deadline = Date.now() + Math.max(0, timeoutMs);
        while (!this.disposed && this.currentLoadPromise) {
            const pending = this.currentLoadPromise;
            const remaining = deadline - Date.now();
            if (remaining <= 0) return;
            let timerId: ReturnType<typeof setTimeout> | null = null;
            try {
                await Promise.race([
                    pending,
                    new Promise<void>((resolve) => {
                        timerId = setTimeout(resolve, remaining);
                    }),
                ]);
            } finally {
                if (timerId !== null) clearTimeout(timerId);
            }
            if (this.currentLoadPromise === pending) return;
        }
    }

    private trackPreviewLoad(loadPromise: Promise<void>): void {
        const tracked = loadPromise.catch(() => undefined);
        this.currentLoadPromise = tracked;
        void tracked.finally(() => {
            if (this.currentLoadPromise === tracked) {
                this.currentLoadPromise = null;
            }
        });
    }

    resetRuntimePackages(): void {
        if (this.disposed) return;
        this.refreshRevision += 1;
        this.clearPreview();
        this.previewGearOverrides = null;
        this.previewLockedGearOverrides = null;
        this.previewGearOverridesComponentId = "";
        this.previewTransitionOverrides = null;
        this.previewTransitionOverridesComponentId = "";
        this.runtimePackageLoader.reset();
    }

    async ensurePublishedPackageLoaded(projectId: string, packageName: string): Promise<boolean> {
        if (this.disposed || !projectId || !packageName) return false;
        const result = await this.runtimePackageLoader.ensureLoaded(projectId, packageName);
        return result.ok && !this.disposed;
    }

    async createLibraryComponentPreview(
        projectId: string,
        packageName: string,
        componentName: string,
    ): Promise<fgui.GObject | null> {
        if (this.disposed) return null;
        const result = await this.runtimePackageLoader.ensureLoaded(projectId, packageName);
        if (!result.ok || this.disposed) return null;
        try {
            return fgui.UIPackage.createObject(packageName, componentName);
        } catch {
            return null;
        }
    }

    private async loadRuntimePackage(
        refreshRevision: number,
        projectId: string,
        packageName: string,
        component: ProjectSnapshotComponent,
        packageId = "",
        forceCompile = false,
    ): Promise<void> {
        const liveTarget = packageId && component.id
            ? { packageId, componentResourceId: component.id, forceCompile }
            : undefined;
        const result = await this.runtimePackageLoader.ensureLoaded(projectId, packageName, true, liveTarget);
        if (this.disposed || refreshRevision !== this.refreshRevision) return;

        this.onRuntimePackageLoad?.(result);
        if (!result.ok) {
            this.createPreview(packageName, component, result.sourceRevision, true);
            return;
        }

        this.createPreview(packageName, component, result.sourceRevision);
    }

    private createPreview(
        packageName: string,
        component: ProjectSnapshotComponent,
        sourceRevision: string,
        authoringOnly = false,
    ): void {
        let created: fgui.GObject | null = null;
        if (!authoringOnly) {
            const uiPackageCtor = fgui.UIPackage as unknown as { _constructing?: number };
            const prevConstructing = typeof uiPackageCtor._constructing === "number" ? uiPackageCtor._constructing : null;
            try {
                created = fgui.UIPackage.createObject(packageName, component.name);
            } catch (error) {
                if (prevConstructing !== null && uiPackageCtor._constructing !== prevConstructing) {
                    uiPackageCtor._constructing = prevConstructing;
                }
                console.warn(
                    `[RuntimePreviewController] Failed to instantiate ${packageName}/${component.name}; falling back to authoring projection:`,
                    error,
                );
                created = null;
            }
        }
        const root = created?.asCom || new fgui.GComponent();
        if (!created) root.setSize(Math.max(1, component.width), Math.max(1, component.height));
        root.setPivot(0, 0, false);
        this.publishedRuntimeNodeOrder = created
            ? Array.from({ length: root.numChildren }, (_, index) => root.getChildAt(index).id).filter(Boolean)
            : [];
        this.runtimePublishRequired = !created;
        root.name = PREVIEW_ROOT_NAME;
        root.touchable = true;
        root.opaque = true;
        setDisplayObjectPixelSnap(root, false);
        this.previewRoot = root;
        this.previewPackageName = packageName;
        this.previewComponentId = component.id;
        this.previewSourceRevision = sourceRevision;
        this.projectedComponent = component;
        this.setPlaceholderVisible(false);
        this.owner.addChild(root);

        this.disableAuthoringRuntimeBehaviors(root);
        this.bindSelectableObjects(root);
        this.synchronizeAuthoringObjects(component);
        if (this.zoom === 1 && this.panX === 0 && this.panY === 0) {
            const fitScale = this.computeFitScale(root);
            if (fitScale < 0.999) {
                this.zoom = fitScale;
                this.emitViewChange();
            }
        }
        this.layout();
        this.updateSelectionFrame();
    }

    layout(): void {
        this.cancelPendingPanFrame();
        this.alignmentGuideCache = null;
        const scrollPane = this.owner.scrollPane;
        if (scrollPane) {
            if (scrollPane.posX !== 0) scrollPane.setPosX(0, false);
            if (scrollPane.posY !== 0) scrollPane.setPosY(0, false);
        }
        this.layoutBackground();

        const root = this.previewRoot;
        if (!root) {
            this.hasRootLayoutPosition = false;
            return;
        }

        const viewportWidth = Math.max(1, this.viewport.width);
        const viewportHeight = Math.max(1, this.viewport.height);
        const contentWidth = Math.max(1, root.width);
        const contentHeight = Math.max(1, root.height);
        const scale = this.zoom;
        const width = contentWidth * scale;
        const height = contentHeight * scale;
        const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
        const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;
        const x = viewportX + Math.floor((viewportWidth - width) / 2) + this.panX;
        const y = viewportY + Math.floor((viewportHeight - height) / 2) + this.panY;

        if (root.pivotX !== 0 || root.pivotY !== 0 || root.pivotAsAnchor) {
            root.setPivot(0, 0, false);
        }
        this.layoutComponentCanvas(x, y, width, height, scale);
        if (root.scaleX !== scale || root.scaleY !== scale) {
            root.setScale(scale, scale);
        }
        root.setXY(x, y);
        this.lastRootLayoutX = x;
        this.lastRootLayoutY = y;
        this.hasRootLayoutPosition = true;
        this.ensureBaseLayerOrder(root);
        this.updateSelectionFrame();
        this.layoutInlineTextEditor();
    }

    selectNode(nodeId: string): void {
        this.selectNodes(nodeId ? [nodeId] : [], nodeId);
    }

    selectNodes(nodeIds: string[], primaryNodeId: string = ""): void {
        this.alignmentGuideCache = null;
        const previousPrimary = this.selectedNodeId;
        this.selectedNodeIds = new Set(nodeIds.filter(Boolean));
        this.selectedNodeId = primaryNodeId && this.selectedNodeIds.has(primaryNodeId)
            ? primaryNodeId
            : nodeIds.find((nodeId) => this.selectedNodeIds.has(nodeId)) || "";
        if (this.graphPointEditing && (this.selectedNodeIds.size !== 1 || this.selectedNodeId !== previousPrimary)) {
            this.graphPointEditing = false;
            this.graphShapeLocked = false;
        }
        this.updateSelectionFrame();
    }

    setGraphPointEditing(enabled: boolean, shapeLocked = false): void {
        this.cancelCanvasInteraction(true);
        this.graphPointEditing = enabled;
        this.graphShapeLocked = enabled && shapeLocked;
        this.updateSelectionFrame();
    }

    isGraphPointEditing(): boolean {
        return this.graphPointEditing;
    }

    isGraphShapeLocked(): boolean {
        return this.graphShapeLocked;
    }

    cancelGraphPointEditing(): boolean {
        if (!this.graphPointEditing) return false;
        this.setGraphPointEditing(false);
        return true;
    }

    setEditorHiddenNodeIds(nodeIds: Iterable<string>): void {
        this.editorHiddenNodeIds = new Set(nodeIds);
        if (this.projectedComponent) this.synchronizeAuthoringObjects(this.projectedComponent);
    }

    setShowAllInvisibleNodes(enabled: boolean): void {
        this.showAllInvisibleNodes = enabled;
        if (this.projectedComponent) this.synchronizeAuthoringObjects(this.projectedComponent);
    }

    setPreviewGearOverrides(
        componentId: string,
        overrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null,
        lockedOverrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null = overrides,
    ): void {
        this.previewGearOverridesComponentId = componentId;
        this.previewGearOverrides = overrides && overrides.size > 0 ? new Map(overrides) : null;
        this.previewLockedGearOverrides = lockedOverrides && lockedOverrides.size > 0 ? new Map(lockedOverrides) : null;
        if (this.projectedComponent && this.previewComponentId === componentId) {
            this.synchronizeAuthoringObjects(this.projectedComponent);
        }
    }

    setPreviewTransitionOverrides(
        componentId: string,
        overrides: ReadonlyMap<string, AuthoringNodeVisualOverride> | null,
    ): void {
        this.previewTransitionOverridesComponentId = componentId;
        this.previewTransitionOverrides = overrides && overrides.size > 0 ? new Map(overrides) : null;
        if (this.projectedComponent && this.previewComponentId === componentId) {
            this.synchronizeAuthoringObjects(this.projectedComponent);
        }
    }

    setScopedNodeIds(
        nodeIds: Iterable<string> | null,
        activeGroupId = "",
        activeGroupPath: readonly string[] = activeGroupId ? [activeGroupId] : [],
    ): void {
        const nextPath = activeGroupPath.length > 0
            ? [...activeGroupPath]
            : (activeGroupId ? [activeGroupId] : []);
        const pathChanged = nextPath.length !== this.activeGroupPath.length
            || nextPath.some((id, index) => id !== this.activeGroupPath[index])
            || activeGroupId !== this.activeGroupId;
        this.scopedNodeIds = nodeIds ? new Set(nodeIds) : null;
        this.activeGroupId = activeGroupId;
        this.activeGroupPath = nextPath;
        if (pathChanged && this.projectedComponent && this.previewRoot) {
            this.synchronizeAuthoringObjects(this.projectedComponent);
        }
    }

    hasCanvasFocus(): boolean {
        return Boolean(
            this.previewRoot
            && this.canvasFocused
            && this.isViewportVisible(),
        );
    }

    isViewportVisible(): boolean {
        if (!this.previewRoot || !this.viewport.displayObject?.displayedInStage) return false;
        let current: fgui.GObject | null = this.viewport;
        while (current) {
            if (!current.visible) return false;
            current = current.parent;
        }
        let sprite: Laya.Node | null = this.viewport.displayObject;
        while (sprite) {
            if ("visible" in sprite && (sprite as Laya.Sprite).visible === false) return false;
            sprite = sprite.parent;
        }
        return true;
    }

    isPointerInsideViewport(stageX?: number, stageY?: number): boolean {
        if (!this.isViewportVisible()) return false;
        const x = stageX ?? (typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseX : -1);
        const y = stageY ?? (typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseY : -1);
        const point = this.viewport.globalToLocal(x, y);
        return point.x >= 0
            && point.y >= 0
            && point.x <= this.viewport.width
            && point.y <= this.viewport.height;
    }

    requiresRuntimePublish(): boolean {
        return this.runtimePublishRequired;
    }

    resolveAuthoringDropPoint(stageX: number, stageY: number): DesktopCanvasPoint | null {
        const root = this.previewRoot;
        if (!root) return null;
        const point = root.globalToLocal(stageX, stageY);
        if (point.x < 0 || point.y < 0 || point.x > root.width || point.y > root.height) return null;
        return {
            x: this.snapEnabled ? snapDesktopCanvasValue(point.x, this.snapStep) : Math.round(point.x),
            y: this.snapEnabled ? snapDesktopCanvasValue(point.y, this.snapStep) : Math.round(point.y),
        };
    }

    setSnapEnabled(enabled: boolean, step = this.snapStep): void {
        this.snapEnabled = enabled;
        this.snapStep = Math.max(1, Math.trunc(step));
        if (!enabled) this.hideSnapGuides();
    }

    setCanvasSettings(settings: RuntimePreviewCanvasSettings): void {
        this.canvasSettings = {
            ...settings,
            gridSize: Math.max(1, Math.trunc(settings.gridSize)),
            gridBrightness: Math.max(0, Math.min(100, Math.trunc(settings.gridBrightness))),
        };
        this.snapStep = this.canvasSettings.gridSize;
        this.layout();
    }

    setPanShortcutActive(active: boolean): void {
        this.panShortcutActive = active;
        this.syncCanvasCursor();
    }

    setPanToolActive(active: boolean): void {
        this.panToolActive = active;
        this.pointerInsideViewport = this.isPointerInsideViewport();
        this.syncCanvasCursor();
    }

    setCreationMode(active: boolean): void {
        this.creationMode = active;
        this.pointerInsideViewport = this.isPointerInsideViewport();
        this.syncCanvasCursor();
    }

    adjustZoom(factor: number): number {
        this.zoom = Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, Math.round(this.zoom * factor * 100) / 100));
        this.layout();
        this.emitViewChange();
        return this.zoom;
    }

    resetView(): void {
        this.zoom = 1;
        this.panX = 0;
        this.panY = 0;
        this.layout();
        this.emitViewChange();
    }

    fitToViewport(): void {
        const root = this.previewRoot;
        this.zoom = root ? this.computeFitScale(root) : 1;
        this.panX = 0;
        this.panY = 0;
        this.layout();
        this.emitViewChange();
    }

    private computeFitScale(root: fgui.GComponent): number {
        const viewportWidth = Math.max(1, this.viewport.width);
        const viewportHeight = Math.max(1, this.viewport.height);
        const holderWidth = Math.max(1, viewportWidth - PREVIEW_PADDING * 2);
        const holderHeight = Math.max(1, viewportHeight - PREVIEW_PADDING * 2);
        const contentWidth = Math.max(1, root.width);
        const contentHeight = Math.max(1, root.height);
        const raw = Math.min(1, holderWidth / contentWidth, holderHeight / contentHeight);
        return Math.min(1, Math.max(MIN_CANVAS_ZOOM, Math.round(raw * 100) / 100));
    }

    setViewState(zoom: number, panX: number, panY: number): void {
        this.zoom = Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, Number.isFinite(zoom) ? zoom : 1));
        this.panX = Number.isFinite(panX) ? Math.round(panX) : 0;
        this.panY = Number.isFinite(panY) ? Math.round(panY) : 0;
        this.layout();
        this.emitViewChange();
    }

    getViewState(): { zoom: number; panX: number; panY: number } {
        return { zoom: this.zoom, panX: this.panX, panY: this.panY };
    }

    startInlineTextEdit(nodeId: string): boolean {
        if (this.disposed || !this.previewRoot || !this.projectedComponent) return false;
        const node = this.projectedComponent.children.find((child) => child.id === nodeId);
        const object = this.findPreviewObjectById(nodeId);
        if (
            !node
            || node.locked
            || !object
            || (node.type !== "GTextField" && node.type !== "GRichTextField" && node.type !== "GTextInput")
        ) {
            return false;
        }
        this.cancelCanvasInteraction(true);
        this.cancelInlineTextEdit();

        const container = new fgui.GComponent();
        container.name = INLINE_TEXT_EDITOR_NAME;
        const background = new fgui.GGraph();
        background.touchable = false;
        container.addChild(background);

        const input = new fgui.GTextInput();
        input.name = "runtimePreviewInlineTextInput";
        input.singleLine = Boolean(node.textProperties?.singleLine);
        input.fontSize = Math.max(12, Math.round((node.textProperties?.fontSize || 14) * this.previewRoot.scaleX));
        input.color = "#f2f5fa";
        input.text = node.text || "";
        container.addChild(input);
        this.owner.addChild(container);

        const session: RuntimePreviewInlineTextSession = {
            nodeId,
            initialText: node.text || "",
            container,
            background,
            input,
            closing: false,
        };
        this.inlineTextSession = session;
        this.layoutInlineTextEditor();

        input.on(Laya.Event.KEY_DOWN, this, this.onInlineTextKeyDown);
        input.on(Laya.Event.BLUR, this, this.onInlineTextBlur);
        input.requestFocus();
        return true;
    }

    isInlineTextEditing(): boolean {
        return Boolean(this.inlineTextSession);
    }

    cancelInlineTextEdit(): boolean {
        const session = this.inlineTextSession;
        if (!session) return false;
        session.closing = true;
        this.disposeInlineTextSession(session);
        return true;
    }

    cancelActiveInteraction(): boolean {
        if (this.cancelInlineTextEdit()) return true;
        if (
            !this.dragState
            && !this.marqueeState
            && !this.resizeState
            && !this.rotateState
            && !this.pivotState
            && !this.graphPointState
            && !this.panState
        ) return false;
        this.cancelCanvasInteraction(true);
        this.updateSelectionFrame();
        return true;
    }

    hasActiveAnimation(): boolean {
        if (this.hasActivePointerInteraction()) return true;
        const root = this.previewRoot;
        if (!root) return false;
        const transitions = (root as unknown as {
            _transitions?: Array<{ playing?: boolean }>;
        })._transitions;
        if (Array.isArray(transitions)) {
            for (let index = 0; index < transitions.length; index += 1) {
                if (transitions[index]?.playing) return true;
            }
        }
        for (const object of this.previewObjects.values()) {
            if (!object.visible || object.isDisposed) continue;
            if (object instanceof fgui.GMovieClip && object.playing) return true;
            if (typeof fgui.GLoader3D === "function" && object instanceof fgui.GLoader3D && object.playing && Boolean(object.url)) {
                return true;
            }
            if (object instanceof fgui.GLoader && object.playing) {
                const content = (object as unknown as {
                    content?: { frameCount?: number } | null;
                }).content;
                if ((content?.frameCount ?? 0) > 0) return true;
            }
        }
        return false;
    }

    playFirstTransition(): { ok: boolean; transitionName?: string } {
        const transition = this.previewRoot?.getTransitionAt(0);
        if (!transition) return { ok: false };

        transition.play();
        return { ok: true, transitionName: transition.name || "first transition" };
    }

    playTransition(name: string): { ok: boolean; transitionName?: string } {
        const transition = name ? this.previewRoot?.getTransition(name) : null;
        if (!transition) return { ok: false };

        transition.play();
        return { ok: true, transitionName: transition.name || name };
    }

    applyDisplayNodeState(state: ProjectSnapshotDisplayNode): void {
        const object = this.findPreviewObjectById(state.id);
        if (!object) return;

        this.applyObjectState(object, state);
        if (this.projectedComponent && this.activeGroupPath.length > 0 && !isGroupSolverNode(state)) {
            const { maxDepth, depths } = computeDesktopGroupRenderDepths(
                this.projectedComponent.children,
                this.activeGroupPath,
            );
            if (maxDepth > 0 && (depths.get(state.id) ?? 0) < maxDepth) {
                object.alpha *= GROUP_ISOLATION_DIMMED_ALPHA;
            }
        }
        this.updateSelectionFrame();
    }

    projectAuthoringSnapshot(
        packageId: string,
        component: ProjectSnapshotComponent,
        operations: EditorCommandOperation[],
    ): AuthoringPreviewProjectionPlan {
        const plan = planAuthoringPreviewProjection(
            operations,
            packageId,
            component,
        );
        if (plan.runtimeStatus === "publish-required") this.runtimePublishRequired = true;
        if (plan.status !== "applied") {
            return this.runtimePublishRequired && plan.runtimeStatus !== "publish-required"
                ? { ...plan, runtimeStatus: "publish-required" }
                : plan;
        }

        this.projectedComponent = component;
        this.previewRoot?.setSize(Math.max(1, component.width), Math.max(1, component.height));
        this.synchronizeAuthoringObjects(component);
        this.layout();
        const currentNodeOrder = component.children.map((node) => node.id);
        const structureRequiresPublish = currentNodeOrder.length !== this.publishedRuntimeNodeOrder.length
            || currentNodeOrder.some((nodeId, index) => nodeId !== this.publishedRuntimeNodeOrder[index]);
        const runtimeStatus = this.runtimePublishRequired || structureRequiresPublish
            ? "publish-required"
            : "current";
        return runtimeStatus === plan.runtimeStatus ? plan : { ...plan, runtimeStatus };
    }

    private synchronizeAuthoringObjects(component: ProjectSnapshotComponent): void {
        this.alignmentGuideCache = null;
        const root = this.previewRoot;
        if (!root) return;
        const presentNodeIds = new Set(component.children.map((node) => node.id));
        for (const [nodeId, object] of this.previewObjects) {
            if (presentNodeIds.has(nodeId)) continue;
            this.runtimePublishRequired = true;
            if (this.authoringProxyIds.has(nodeId)) {
                if (object.parent === root) root.removeChild(object, true);
                this.previewObjects.delete(nodeId);
                this.previewObjectSignatures.delete(nodeId);
                this.authoringProxyIds.delete(nodeId);
            } else {
                object.visible = false;
            }
        }
        const nodeById = new Map(component.children.map((child) => [child.id, child]));
        const groupVisualOffsets = new Map<string, { dx: number; dy: number; visible: boolean; alpha?: number }>();
        for (const child of component.children) {
            const nextSignature = this.getNodeVisualSignature(child);
            let object = this.findPreviewObjectById(child.id);
            if (object && !this.previewObjectSignatures.has(child.id)) {
                this.previewObjectSignatures.set(child.id, nextSignature);
            }
            if (object && !this.isPreviewObjectCompatible(object, child)) {
                this.runtimePublishRequired = true;
                if (this.authoringProxyIds.has(child.id)) {
                    if (object.parent === root) root.removeChild(object, true);
                    this.authoringProxyIds.delete(child.id);
                } else {
                    object.visible = false;
                }
                this.previewObjects.delete(child.id);
                this.previewObjectSignatures.delete(child.id);
                object = null;
            }
            if (!object) {
                object = this.createAuthoringProxy(child);
                root.addChild(object);
                this.disableAuthoringChildRuntimeBehaviors(object);
                this.previewObjects.set(child.id, object);
                this.previewObjectSignatures.set(child.id, nextSignature);
                this.authoringProxyIds.add(child.id);
                this.runtimePublishRequired = true;
            }
            this.applyObjectState(object, child, nodeById);
            const gearOverride = this.previewGearOverridesComponentId === component.id
                ? this.previewGearOverrides?.get(child.id)
                : undefined;
            if (gearOverride) this.applyVisualOverride(object, child, gearOverride);
            const transitionOverride = this.previewTransitionOverridesComponentId === component.id
                ? this.previewTransitionOverrides?.get(child.id)
                : undefined;
            if (transitionOverride) this.applyVisualOverride(object, child, transitionOverride);
            if (isGroupSolverNode(child)) {
                const dx = object.x - child.x;
                const dy = object.y - child.y;
                const alphaOverridden = transitionOverride?.alpha !== undefined
                    ? transitionOverride.alpha
                    : gearOverride?.alpha;
                groupVisualOffsets.set(child.id, {
                    dx,
                    dy,
                    visible: object.visible,
                    ...(alphaOverridden !== undefined ? { alpha: alphaOverridden } : {}),
                });
            }
        }
        // Propagate ancestor GGroup visibility and gear/transition offsets to descendants
        // because runtime child._group is detached on the authoring canvas to prevent layout snap-backs.
        for (const child of component.children) {
            const object = this.findPreviewObjectById(child.id);
            if (!object) continue;
            if (child.group) {
                let totalDx = 0;
                let totalDy = 0;
                let ancestorVisible = true;
                let ancestorAlpha: number | undefined;
                const visited = new Set<string>([child.id]);
                let cursor = child.group;
                while (cursor && !visited.has(cursor)) {
                    visited.add(cursor);
                    const ancestorNode = nodeById.get(cursor);
                    if (!ancestorNode || !isGroupSolverNode(ancestorNode)) break;
                    const effect = groupVisualOffsets.get(cursor);
                    if (effect) {
                        totalDx += effect.dx;
                        totalDy += effect.dy;
                        if (!effect.visible) ancestorVisible = false;
                        if (ancestorAlpha === undefined && effect.alpha !== undefined) {
                            ancestorAlpha = effect.alpha;
                        }
                    }
                    cursor = ancestorNode.group || "";
                }
                if (totalDx !== 0 || totalDy !== 0) {
                    object.setXY(object.x + totalDx, object.y + totalDy);
                }
                if (!ancestorVisible) object.visible = false;
                if (ancestorAlpha !== undefined) object.alpha = ancestorAlpha;
            }
            if (this.showAllInvisibleNodes) object.visible = true;
            if (this.isNodeOrAncestorEditorHidden(child, nodeById)) object.visible = false;
        }
        const { maxDepth, depths } = computeDesktopGroupRenderDepths(
            component.children,
            this.activeGroupPath,
        );
        if (maxDepth > 0) {
            for (const child of component.children) {
                if (isGroupSolverNode(child)) continue;
                const object = this.findPreviewObjectById(child.id);
                if (!object) continue;
                if ((depths.get(child.id) ?? 0) < maxDepth) {
                    object.alpha *= GROUP_ISOLATION_DIMMED_ALPHA;
                }
            }
        }
        this.applyProjectedDisplayListOrder(component);
        this.applyComponentContainerVisuals(root, component);
        this.selectedNodeIds = new Set(
            [...this.selectedNodeIds].filter((nodeId) => presentNodeIds.has(nodeId)),
        );
        if (this.selectedNodeId && !this.selectedNodeIds.has(this.selectedNodeId)) {
            this.selectedNodeId = [...this.selectedNodeIds][0] || "";
        }
        this.updateSelectionFrame();
    }

    private getNodeVisualSignature(state: ProjectSnapshotDisplayNode): string {
        return `${state.type}|${state.srcPackageId || ""}|${state.src || ""}`;
    }

    private applyComponentContainerVisuals(root: fgui.GComponent, component: ProjectSnapshotComponent): void {
        if (typeof Laya === "undefined") return;
        try {
            if (component.overflow === 1 || component.overflow === 2) {
                root.displayObject.scrollRect = new Laya.Rectangle(
                    0,
                    0,
                    Math.max(1, component.width || root.width),
                    Math.max(1, component.height || root.height),
                );
            } else if (root.displayObject.scrollRect) {
                (root.displayObject as { scrollRect: Laya.Rectangle | null }).scrollRect = null;
            }
            if (component.mask) {
                const maskObj = this.findPreviewObjectById(component.mask);
                if (maskObj?.displayObject) {
                    root.mask = maskObj.displayObject;
                    if ("reversedMask" in root) root.reversedMask = Boolean(component.reversedMask);
                }
            } else if (root.mask) {
                (root as { mask: Laya.Sprite | null }).mask = null;
            }
        } catch {
            // Keep preview usable if runtime clipping/masking API differs in minimal harnesses.
        }
    }

    private isPreviewObjectCompatible(object: fgui.GObject, state: ProjectSnapshotDisplayNode): boolean {
        const storedSignature = this.previewObjectSignatures.get(state.id);
        if (storedSignature && storedSignature !== this.getNodeVisualSignature(state)) {
            return false;
        }
        if (state.type === "GTextInput") return object instanceof fgui.GTextInput;
        if (state.type === "GRichTextField") return object instanceof fgui.GRichTextField;
        if (state.type === "GTextField") {
            return object instanceof fgui.GTextField
                && !(object instanceof fgui.GRichTextField)
                && !(object instanceof fgui.GTextInput);
        }
        if (state.type === "GGraph") return object instanceof fgui.GGraph;
        if (state.type === "GLoader") return object instanceof fgui.GLoader;
        if (state.type === "GList" || state.type === "GTree") return object instanceof fgui.GList;
        if (this.authoringProxyIds.has(state.id)) {
            if (object instanceof fgui.GTextField) return false;
            return true;
        }
        if (state.type === "GImage") return object instanceof fgui.GImage;
        if (state.type === "GMovieClip") return object instanceof fgui.GMovieClip;
        if (state.type === "GGroup") return object instanceof fgui.GGroup;
        if (state.type === "GComponent") return object instanceof fgui.GComponent;
        return true;
    }

    private tryCreateRuntimeResourceObject(state: ProjectSnapshotDisplayNode): fgui.GObject | null {
        if (!state.src || typeof fgui.UIPackage?.getItemByURL !== "function") return null;
        if (state.type !== "GImage" && state.type !== "GMovieClip" && state.type !== "GComponent") {
            return null;
        }
        const ownerPkgId = this.previewPackageName
            ? fgui.UIPackage.getByName(this.previewPackageName)?.id || ""
            : "";
        const targetPkgId = state.srcPackageId || ownerPkgId;
        if (!targetPkgId) return null;
        const url = `ui://${targetPkgId}${state.src}`;
        try {
            if (!fgui.UIPackage.getItemByURL(url)) return null;
            const created = fgui.UIPackage.createObjectFromURL(url);
            if (!created) return null;
            (created as unknown as { _id?: string })._id = state.id;
            return created;
        } catch {
            return null;
        }
    }

    private createAuthoringProxy(state: ProjectSnapshotDisplayNode): fgui.GObject {
        const realObject = this.tryCreateRuntimeResourceObject(state);
        if (realObject) {
            realObject.name = state.name || state.id;
            return realObject;
        }
        let object: fgui.GObject;
        if (state.type === "GTextInput" && typeof fgui.GTextInput === "function") {
            object = new fgui.GTextInput();
        } else if (state.type === "GRichTextField" && typeof fgui.GRichTextField === "function") {
            object = new fgui.GRichTextField();
        } else if (state.type === "GTextField" || Boolean(state.text) || state.type.toLowerCase().includes("text")) {
            object = new fgui.GTextField();
        } else if (state.type === "GLoader" && typeof fgui.GLoader === "function") {
            object = new fgui.GLoader();
        } else if (state.type === "GLoader3D" && typeof fgui.GLoader3D === "function") {
            object = new fgui.GLoader3D();
        } else if (state.type === "GTree" && typeof fgui.GTree === "function") {
            object = new fgui.GTree();
        } else if (state.type === "GList" && typeof fgui.GList === "function") {
            object = new fgui.GList();
        } else {
            object = new fgui.GGraph();
        }
        (object as unknown as { _id?: string })._id = state.id;
        object.name = `authoring:${state.name || state.id}`;
        if (object instanceof fgui.GTextField) {
            object.align = "center";
            object.valign = "middle";
            object.color = fairyGuiColorToRgbHex(state.color, "#d8efff");
        }
        return object;
    }

    private applyProjectedDisplayListOrder(component: ProjectSnapshotComponent): void {
        const root = this.previewRoot;
        if (!root) return;
        const orderedIds = this.activeGroupPath.length > 0
            ? getDesktopGroupOrderedNodeIds(component.children, this.activeGroupPath)
            : component.children.map((child) => child.id);
        let index = 0;
        for (const nodeId of orderedIds) {
            const object = this.findPreviewObjectById(nodeId);
            if (!object || object.parent !== root) continue;
            root.setChildIndex(object, Math.min(index, root.numChildren - 1));
            index += 1;
        }
    }

    private isNodeOrAncestorEditorHidden(
        state: ProjectSnapshotDisplayNode,
        nodeById?: Map<string, ProjectSnapshotDisplayNode>,
    ): boolean {
        if (this.editorHiddenNodeIds.has(state.id)) return true;
        if (!state.group) return false;
        const map = nodeById || (this.projectedComponent
            ? new Map(this.projectedComponent.children.map((child) => [child.id, child]))
            : null);
        if (!map) return false;
        const visited = new Set<string>([state.id]);
        let cursor = state.group;
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            if (this.editorHiddenNodeIds.has(cursor)) return true;
            const ancestor = map.get(cursor);
            if (!ancestor || !isGroupSolverNode(ancestor)) break;
            cursor = ancestor.group || "";
        }
        return false;
    }

    private resolveObjectVisible(
        state: ProjectSnapshotDisplayNode,
        nodeById?: Map<string, ProjectSnapshotDisplayNode>,
    ): boolean {
        if (this.isNodeOrAncestorEditorHidden(state, nodeById)) return false;
        if (this.showAllInvisibleNodes) return true;
        if (state.visible === false) return false;
        if (!state.group) return true;
        const map = nodeById || (this.projectedComponent
            ? new Map(this.projectedComponent.children.map((child) => [child.id, child]))
            : null);
        if (!map) return true;
        const visited = new Set<string>([state.id]);
        let cursor = state.group;
        while (cursor && !visited.has(cursor)) {
            visited.add(cursor);
            const ancestor = map.get(cursor);
            if (!ancestor || !isGroupSolverNode(ancestor)) break;
            if (ancestor.visible === false) return false;
            cursor = ancestor.group || "";
        }
        return true;
    }

    private hasLockedSelection(): boolean {
        const component = this.projectedComponent;
        if (!component) return false;
        return [...this.selectedNodeIds].some((nodeId) => (
            component.children.find((child) => child.id === nodeId)?.locked === true
        ));
    }

    private applyVisualOverride(
        object: fgui.GObject,
        state: ProjectSnapshotDisplayNode,
        override: AuthoringNodeVisualOverride,
    ): void {
        if (override.pivotX !== undefined || override.pivotY !== undefined) {
            object.setPivot(
                override.pivotX ?? object.pivotX,
                override.pivotY ?? object.pivotY,
                state.pivotAsAnchor,
            );
        }
        if (override.x !== undefined || override.y !== undefined) {
            object.setXY(override.x ?? object.x, override.y ?? object.y);
        }
        if (override.width !== undefined || override.height !== undefined) {
            const nextWidth = override.width ?? object.width;
            const nextHeight = override.height ?? object.height;
            if (nextWidth > 0 && nextHeight > 0) object.setSize(nextWidth, nextHeight, true);
        }
        if (override.scaleX !== undefined || override.scaleY !== undefined) {
            object.setScale(override.scaleX ?? object.scaleX, override.scaleY ?? object.scaleY);
        }
        if (override.skewX !== undefined || override.skewY !== undefined) {
            object.setSkew(override.skewX ?? object.skewX, override.skewY ?? object.skewY);
        }
        if (override.alpha !== undefined) object.alpha = override.alpha;
        if (override.rotation !== undefined) object.rotation = override.rotation;
        if (override.grayed !== undefined) object.grayed = override.grayed;
        if (override.visible !== undefined) {
            object.visible = (override.visible || this.showAllInvisibleNodes)
                && !this.editorHiddenNodeIds.has(state.id);
        }
        if (override.text !== undefined) object.text = override.text;
        if (override.icon !== undefined) object.icon = override.icon;
        if (override.color !== undefined) {
            const rgbHex = fairyGuiColorToRgbHex(override.color, "#ffffff");
            if (object instanceof fgui.GTextField || object instanceof fgui.GImage || object instanceof fgui.GMovieClip || object instanceof fgui.GLoader) {
                object.color = rgbHex;
            } else if (object instanceof fgui.GButton || object instanceof fgui.GLabel) {
                object.titleColor = rgbHex;
            } else if (object instanceof fgui.GGraph && state.graphProperties) {
                this.drawGraphObject(object, { ...state.graphProperties, fillColor: override.color });
            }
        }
        if (override.fontSize !== undefined && object instanceof fgui.GTextField) {
            object.fontSize = override.fontSize;
        }
        if (object instanceof fgui.GMovieClip || object instanceof fgui.GLoader) {
            if (override.frame !== undefined) object.frame = override.frame;
            if (override.playing !== undefined) object.playing = override.playing;
        }
        if (override.filterData !== undefined && typeof Laya !== "undefined" && typeof Laya.ColorFilter === "function") {
            const values = override.filterData.split(",").map((value) => Number(value.trim()));
            if (values.length === 4 && values.every(Number.isFinite)) {
                object.filters = [new Laya.ColorFilter().adjustColor(values[0], values[1], values[2], values[3])];
            }
        }
    }

    private applyObjectState(
        object: fgui.GObject,
        state: ProjectSnapshotDisplayNode,
        nodeById?: Map<string, ProjectSnapshotDisplayNode>,
    ): void {
        const snapshotState = state as Partial<ProjectSnapshotDisplayNode>;
        object.setPivot(state.pivotX, state.pivotY, state.pivotAsAnchor);
        object.setXY(state.x, state.y);
        object.setScale(state.scale.x, state.scale.y);
        object.setSkew(state.skew.x, state.skew.y);
        object.minWidth = state.minSize.width;
        object.minHeight = state.minSize.height;
        object.maxWidth = state.maxSize.width;
        object.maxHeight = state.maxSize.height;
        if (state.width > 0 && state.height > 0) {
            object.setSize(state.width, state.height, true);
        } else if (this.authoringProxyIds.has(state.id) && object.width <= 0 && object.height <= 0) {
            object.setSize(Math.max(24, state.width || 64), Math.max(24, state.height || 32), true);
        }
        if (state.text !== undefined) {
            object.text = object instanceof fgui.GTextField && this.authoringProxyIds.has(state.id)
                ? state.text || state.name
                : state.text;
        }
        if (snapshotState.alpha !== undefined) object.alpha = snapshotState.alpha;
        if (snapshotState.rotation !== undefined) object.rotation = snapshotState.rotation;
        object.visible = this.resolveObjectVisible(state, nodeById);
        if (snapshotState.grayed !== undefined) object.grayed = snapshotState.grayed;
        // Authoring canvas mirrors native FairyGUI Editor (IN_TEST == 0): keep runtime
        // child widgets non-interactive and suppress runtime tooltip popups on hover.
        object.touchable = false;
        if (object.tooltips) object.tooltips = "";
        object.blendMode = state.blendMode;
        if (state.filter === "color") {
            const values = state.filterData.split(",").map((value) => Number(value.trim()));
            if (values.length === 4 && values.every(Number.isFinite)) {
                object.filters = [new Laya.ColorFilter().adjustColor(values[0], values[1], values[2], values[3])];
            } else {
                object.filters = [];
                this.runtimePublishRequired = true;
            }
        } else {
            object.filters = [];
        }
        const instance = snapshotState.componentInstanceProperties;
        if (instance?.extensionType === "Button" && object instanceof fgui.GButton) {
            object.title = instance.title;
            object.selectedTitle = instance.selectedTitle;
            object.icon = instance.icon;
            object.selectedIcon = instance.selectedIcon;
            if (instance.titleColor) object.titleColor = fairyGuiColorToRgbHex(instance.titleColor, "#000000");
            if (instance.titleFontSize > 0) object.titleFontSize = instance.titleFontSize;
            object.selected = instance.checked;
            object.sound = instance.sound;
            object.soundVolumeScale = instance.soundVolumeScale;
        } else if (instance?.extensionType === "Label" && object instanceof fgui.GLabel) {
            object.title = instance.title;
            object.icon = instance.icon;
            if (instance.titleColor) object.titleColor = fairyGuiColorToRgbHex(instance.titleColor, "#000000");
            if (instance.titleFontSize > 0) object.titleFontSize = instance.titleFontSize;
        } else if (instance?.extensionType === "ComboBox" && object instanceof fgui.GComboBox) {
            object.text = instance.title;
            object.icon = instance.icon;
            if (instance.titleColor) object.titleColor = fairyGuiColorToRgbHex(instance.titleColor, "#000000");
            object.popupDirection = instance.popupDirection;
            object.visibleItemCount = instance.visibleItemCount;
            object.items = instance.items.map((item) => item.title || "");
            object.values = instance.items.map((item) => item.value || "");
            object.icons = instance.items.map((item) => item.icon || "");
        } else if (
            (instance?.extensionType === "ProgressBar" && object instanceof fgui.GProgressBar)
            || (instance?.extensionType === "Slider" && object instanceof fgui.GSlider)
        ) {
            object.min = instance.min;
            object.max = instance.max;
            object.value = instance.value;
        }
        if (object instanceof fgui.GImage && snapshotState.imageProperties) {
            const image = snapshotState.imageProperties;
            object.color = fairyGuiColorToRgbHex(image.color, "#ffffff");
            object.flip = image.flip;
            object.fillMethod = image.fillMethod;
            object.fillOrigin = image.fillOrigin;
            object.fillClockwise = image.fillClockwise;
            object.fillAmount = image.fillAmount;
        } else if (object instanceof fgui.GMovieClip && snapshotState.movieClipProperties) {
            const movieClip = snapshotState.movieClipProperties;
            object.playing = movieClip.playing;
            object.frame = movieClip.frame;
            object.color = fairyGuiColorToRgbHex(movieClip.color, "#ffffff");
        } else if (object instanceof fgui.GLoader && snapshotState.loaderProperties) {
            const loader = snapshotState.loaderProperties;
            object.fill = loader.fill;
            object.shrinkOnly = loader.shrinkOnly;
            object.useResize = loader.useResize;
            object.autoSize = loader.autoSize;
            object.align = ["left", "center", "right"][loader.align] || "left";
            object.verticalAlign = ["top", "middle", "bottom"][loader.vAlign] || "top";
            object.playing = loader.playing;
            object.frame = loader.frame;
            object.color = fairyGuiColorToRgbHex(loader.color, "#ffffff");
            object.fillMethod = loader.fillMethod;
            object.fillOrigin = loader.fillOrigin;
            object.fillClockwise = loader.fillClockwise;
            object.fillAmount = loader.fillAmount;
            try {
                object.url = loader.url;
                const loadedContent = (object as unknown as { _content2?: fgui.GObject | null })._content2;
                if (loadedContent) this.disableAuthoringSubtreeInteraction(loadedContent);
            } catch {
                this.runtimePublishRequired = true;
            }
        } else if (object instanceof fgui.GLoader3D && snapshotState.loader3DProperties) {
            const loader = snapshotState.loader3DProperties;
            object.fill = loader.fill;
            object.shrinkOnly = loader.shrinkOnly;
            object.autoSize = loader.autoSize;
            object.align = [fgui.AlignType.Left, fgui.AlignType.Center, fgui.AlignType.Right][loader.align]
                ?? fgui.AlignType.Left;
            object.verticalAlign = [fgui.VertAlignType.Top, fgui.VertAlignType.Middle, fgui.VertAlignType.Bottom][loader.vAlign]
                ?? fgui.VertAlignType.Top;
            object.animationName = loader.animationName;
            object.skinName = loader.skinName;
            object.playing = loader.playing;
            object.frame = loader.frame;
            object.loop = loader.loop;
            object.color = fairyGuiColorToRgbHex(loader.color, "#ffffff");
            try {
                object.url = loader.url;
            } catch {
                this.runtimePublishRequired = true;
            }
        } else if (object instanceof fgui.GList && snapshotState.listProperties) {
            const list = snapshotState.listProperties;
            object.layout = list.layout;
            object.align = ["left", "center", "right"][list.align] || "left";
            object.verticalAlign = ["top", "middle", "bottom"][list.vAlign] || "top";
            object.lineGap = list.lineGap;
            object.columnGap = list.columnGap;
            object.lineCount = list.lineCount;
            object.columnCount = list.columnCount;
            object.selectionMode = list.selectionMode;
            object.defaultItem = list.defaultItem;
            object.autoResizeItem = list.autoResizeItem;
            object.childrenRenderOrder = list.childrenRenderOrder;
            object.apexIndex = list.apexIndex;
            object.scrollItemToViewOnClick = list.scrollItemToViewOnClick;
            object.foldInvisibleItems = list.foldInvisibleItems;
            if (object instanceof fgui.GTree && "indent" in list) {
                object.indent = list.indent;
                object.clickToExpand = list.clickToExpand;
            }
            if (
                this.authoringProxyIds.has(state.id)
                && list.listItems.length > 0
                && typeof fgui.UIPackage?.getItemByURL === "function"
            ) {
                try {
                    object.removeChildrenToPool();
                    for (const item of list.listItems) {
                        const itemUrl = item.url || list.defaultItem || "";
                        if (!itemUrl || !fgui.UIPackage.getItemByURL(itemUrl)) continue;
                        const childObj = object.addItemFromPool(itemUrl);
                        if (!childObj) continue;
                        if (item.title !== undefined && item.title !== null) childObj.text = item.title;
                        if (item.icon !== undefined && item.icon !== null) childObj.icon = item.icon;
                        this.disableAuthoringSubtreeInteraction(childObj);
                    }
                } catch {
                    // Authoring proxy creation already marks publish-required; keep preview resilient.
                }
            }
        } else if (object instanceof fgui.GTextField) {
            if (snapshotState.font !== undefined) {
                try {
                    object.font = snapshotState.font;
                } catch {
                    this.runtimePublishRequired = true;
                    // ponytail: keep authoring usable with the default font until Publish refreshes stale bitmap-font assets.
                    try {
                        object.font = "";
                    } catch {
                        // The UAM snapshot remains authoritative even if the frozen runtime rejects its fallback.
                    }
                }
            }
            if (snapshotState.fontSize !== undefined && snapshotState.fontSize > 0) {
                object.fontSize = snapshotState.fontSize;
            }
            if (state.color) object.color = fairyGuiColorToRgbHex(state.color, "#000000");
            const properties = snapshotState.textProperties;
            if (properties) {
                object.align = ["left", "center", "right"][properties.align] || "left";
                object.valign = ["top", "middle", "bottom"][properties.vAlign] || "top";
                object.leading = properties.leading;
                object.letterSpacing = properties.letterSpacing;
                object.autoSize = properties.autoSize;
                object.singleLine = properties.singleLine;
                object.ubbEnabled = properties.ubbEnabled;
                object.underline = properties.underline;
                object.italic = properties.italic;
                object.bold = properties.bold;
                object.stroke = properties.strokeColor ? properties.strokeSize : 0;
                if (properties.strokeColor) object.strokeColor = fairyGuiColorToRgbHex(properties.strokeColor, "#000000");
            }
            if (object instanceof fgui.GTextInput && snapshotState.textInputProperties) {
                object.promptText = snapshotState.textInputProperties.promptText;
                object.maxLength = snapshotState.textInputProperties.maxLength;
                object.restrict = snapshotState.textInputProperties.restrict;
                object.password = snapshotState.textInputProperties.password;
            }
        } else if (object instanceof fgui.GGraph) {
            const graph = snapshotState.graphProperties;
            if (!graph) {
                if (this.authoringProxyIds.has(state.id)) {
                    if (state.type === "GGroup") {
                        object.drawRect(1, "rgba(109,184,255,0.55)", "rgba(109,184,255,0.04)");
                    } else {
                        object.drawRect(1, "#6db8ff", "rgba(109,184,255,0.18)");
                    }
                }
            } else {
                this.drawGraphObject(object, graph);
            }
        }
        object.visible = this.resolveObjectVisible(state, nodeById);
    }

    private drawGraphObject(object: fgui.GGraph, graph: GraphEditableProperties): void {
        const lineColor = fairyGuiColorToRuntimeColor(graph.lineColor, "#000000");
        const fillColor = fairyGuiColorToRuntimeColor(graph.fillColor, "#ffffff");
        if (graph.graphType === 1) {
            object.drawRect(
                graph.lineSize,
                lineColor,
                fillColor,
                graph.cornerRadius || undefined,
            );
        } else if (graph.graphType === 2) {
            const graphics = object.displayObject.graphics;
            graphics.clear();
            graphics.drawEllipse(
                object.width / 2,
                object.height / 2,
                object.width / 2,
                object.height / 2,
                fillColor,
                graph.lineSize > 0 ? lineColor : null,
                graph.lineSize,
            );
        } else if (graph.graphType === 3 && graph.points && graph.points.length >= 6) {
            object.drawPolygon(graph.lineSize, lineColor, fillColor, [...graph.points]);
        } else if (graph.graphType === 4 && graph.sides >= 3) {
            object.drawRegularPolygon(
                graph.lineSize,
                lineColor,
                fillColor,
                graph.sides,
                graph.startAngle,
                graph.distances ? [...graph.distances] : undefined,
            );
        } else {
            object.displayObject.graphics.clear();
        }
    }

    private clearPreview(): void {
        this.hoveredHandleKey = "";
        this.hoveredHandleCursor = null;
        this.setResizeCursor("");
        this.cancelInlineTextEdit();
        this.cancelCanvasInteraction(false);
        for (const binding of this.bindings) {
            binding.object.off(Laya.Event.MOUSE_DOWN, this, this.onPreviewObjectMouseDown);
            binding.object.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onPreviewObjectRightMouseDown);
        }
        this.bindings = [];
        this.previewObjects.clear();
        this.previewObjectSignatures.clear();
        this.authoringProxyIds.clear();
        this.publishedRuntimeNodeOrder = [];
        this.runtimePublishRequired = false;

        if (this.previewRoot && this.previewRoot.parent) {
            this.owner.removeChild(this.previewRoot, true);
        }

        this.previewRoot = null;
        this.previewPackageName = "";
        this.previewComponentId = "";
        this.previewSourceRevision = "";
        this.projectedComponent = null;
        this.projectedNodeMapSource = null;
        this.projectedNodeById.clear();
        this.alignmentGuideCache = null;
        this.hasRootLayoutPosition = false;
        this.componentCanvasGraphicsSignature = "";
        this.lastClickNodeId = "";
        this.lastClickAt = 0;
        this.lastClickStagePointer = null;
        this.lastEmptyClickAt = 0;
        this.lastEmptyClickStagePointer = null;
        this.componentCanvasBackground.visible = false;
        this.selectionFrame.visible = false;
        this.marqueeFrame.visible = false;
        this.hideResizeHandles();
        this.rotateHandle.visible = false;
        this.pivotHandle.visible = false;
        this.hideGraphPointHandles();
        this.hideSnapGuides();
        this.setPlaceholderVisible(true);
    }

    private bindSelectableObjects(root: fgui.GComponent): void {
        for (let index = 0; index < root.numChildren; index += 1) {
            const object = root.getChildAt(index);
            if (object.id) this.previewObjects.set(object.id, object);
        }

        root.on(Laya.Event.MOUSE_DOWN, this, this.onPreviewObjectMouseDown);
        root.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onPreviewObjectRightMouseDown);
        this.bindings.push({ object: root });
    }

    private onPreviewObjectRightMouseDown(event: Laya.Event): void {
        if (event.button === 1) return;
        if (this.objectPickMode) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const root = this.previewRoot;
        const component = this.projectedComponent;
        if (!root || !component || !this.onContextMenu) return;
        event.preventDefault();
        event.stopPropagation();
        root.requestFocus();
        const node = this.findPreviewNodeAt(component, event.stageX, event.stageY);
        if (node && !this.selectedNodeIds.has(node.id)) {
            this.selectNodes([node.id], node.id);
            this.onSelectNode([node.id], node.id);
        } else if (!node && this.selectedNodeIds.size > 0) {
            this.selectNodes([], "");
            this.onSelectNode([], "");
        }
        this.onContextMenu();
    }

    private onPreviewObjectMouseDown(event: Laya.Event): void {
        const root = this.previewRoot;
        const component = this.projectedComponent;
        if (!root || !component || event.button !== 0 || this.isPanModeActive()) return;

        const node = this.findPreviewNodeAt(component, event.stageX, event.stageY);
        root.requestFocus();
        if (this.objectPickMode) {
            event.stopPropagation();
            if (!node) return;
            this.cancelCanvasInteraction(true);
            this.selectNodes([node.id], node.id);
            this.onSelectNode([node.id], node.id);
            return;
        }
        if (this.creationMode && this.onCreateNode) {
            event.stopPropagation();
            const point = this.resolveAuthoringDropPoint(event.stageX, event.stageY);
            if (point) void this.onCreateNode(point);
            return;
        }
        const additive = event.ctrlKey || event.metaKey || event.shiftKey;
        if (!node || event.altKey) {
            if (!node && !event.altKey) {
                const now = Date.now();
                const sameEmptySpot = !this.lastEmptyClickStagePointer || (
                    Math.hypot(
                        event.stageX - this.lastEmptyClickStagePointer.x,
                        event.stageY - this.lastEmptyClickStagePointer.y,
                    ) <= DOUBLE_CLICK_MAX_DISTANCE_PX
                );
                if (now - this.lastEmptyClickAt <= DOUBLE_CLICK_INTERVAL_MS && sameEmptySpot) {
                    this.lastEmptyClickAt = 0;
                    this.lastEmptyClickStagePointer = null;
                    event.stopPropagation();
                    this.cancelCanvasInteraction(true);
                    this.handleEmptyCanvasDoubleClick();
                    return;
                }
                this.lastEmptyClickAt = now;
                this.lastEmptyClickStagePointer = { x: event.stageX, y: event.stageY };
            }
            this.lastClickNodeId = "";
            this.lastClickAt = 0;
            this.lastClickStagePointer = null;
            this.cancelCanvasInteraction(true);
            this.marqueeState = {
                touchId: event.touchId,
                startStagePointer: { x: event.stageX, y: event.stageY },
                currentStagePointer: { x: event.stageX, y: event.stageY },
                additive,
                lastRectKey: "",
                moved: false,
            };
            this.bindCanvasInteractionEvents();
            return;
        }
        this.lastEmptyClickAt = 0;
        this.lastEmptyClickStagePointer = null;

        const object = this.findPreviewObjectById(node.id);
        if (!object) return;

        const now = Date.now();
        const sameSpot = !this.lastClickStagePointer || (
            Math.hypot(
                event.stageX - this.lastClickStagePointer.x,
                event.stageY - this.lastClickStagePointer.y,
            ) <= DOUBLE_CLICK_MAX_DISTANCE_PX
        );
        const doubleClick = node.id === this.lastClickNodeId
            && now - this.lastClickAt <= DOUBLE_CLICK_INTERVAL_MS
            && sameSpot;
        this.lastClickNodeId = node.id;
        this.lastClickAt = now;
        this.lastClickStagePointer = { x: event.stageX, y: event.stageY };
        if (doubleClick && this.onOpenNode) {
            event.stopPropagation();
            this.lastClickNodeId = "";
            this.lastClickAt = 0;
            this.lastClickStagePointer = null;
            this.cancelCanvasInteraction(true);
            this.selectNodes([node.id], node.id);
            this.onSelectNode([node.id], node.id);
            this.onOpenNode(node.id);
            return;
        }

        this.cancelCanvasInteraction(true);
        if (additive) {
            const next = new Set(this.selectedNodeIds);
            if (next.has(node.id)) {
                next.delete(node.id);
            } else {
                next.add(node.id);
            }
            const nodeIds = [...next];
            const primaryNodeId = next.has(node.id) ? node.id : nodeIds[0] || "";
            this.selectNodes(nodeIds, primaryNodeId);
            this.onSelectNode(nodeIds, primaryNodeId);
            return;
        }

        const nodeIds = this.selectedNodeIds.has(node.id)
            ? [...this.selectedNodeIds]
            : [node.id];
        this.selectNodes(nodeIds, node.id);
        this.onSelectNode(nodeIds, node.id);
        const effectiveNodeIds = [...this.selectedNodeIds];
        if (!this.onMoveNode || effectiveNodeIds.length === 0) return;
        const topLevelNodeIds = getTopLevelSelectedNodeIds(component.children, effectiveNodeIds);
        if (topLevelNodeIds.length === 0) return;
        const guardedNodeIds = [
            ...effectiveNodeIds,
            ...collectGroupDescendantIds(component.children, topLevelNodeIds),
        ];
        if (this.hasActivePreviewOverride(component.id, guardedNodeIds, "position")) {
            return;
        }

        const localPointer = root.globalToLocal(event.stageX, event.stageY);
        const items = effectiveNodeIds.flatMap((nodeId): RuntimePreviewDragItem[] => {
            const selectedObject = this.findPreviewObjectById(nodeId);
            const selectedNode = component.children.find((child) => child.id === nodeId);
            return selectedObject && selectedNode && !selectedNode.locked
                ? [{
                    nodeId,
                    object: selectedObject,
                    startObjectPosition: { x: selectedObject.x, y: selectedObject.y },
                    startProjectPosition: { x: selectedNode.x, y: selectedNode.y },
                    targetPosition: { x: selectedNode.x, y: selectedNode.y },
                }]
                : [];
        });
        if (items.length === 0 || items.length !== effectiveNodeIds.length) return;

        const topLevelNodeIdSet = new Set(topLevelNodeIds);
        const topLevelItems = items.filter((item) => topLevelNodeIdSet.has(item.nodeId));
        const primaryTopLevelItem = topLevelItems[0] || items[0];
        this.alignmentGuideCache = null;
        this.dragState = {
            touchId: event.touchId,
            startedAt: Date.now(),
            startStagePointer: { x: event.stageX, y: event.stageY },
            startLocalPointer: { x: localPointer.x, y: localPointer.y },
            items,
            topLevelNodeIds,
            topLevelItems,
            primaryTopLevelItem,
            solverNodes: this.snapshotComponentSolverNodes(component),
            startStates: this.capturePreviewObjectSnapshots(component),
            appliedNodeIds: new Set<string>(),
            lastDx: null,
            lastDy: null,
            moved: false,
        };
        this.bindCanvasInteractionEvents();
    }

    private onStageMouseDown(event: Laya.Event): void {
        if (!this.isViewportVisible()) {
            this.canvasFocused = false;
            return;
        }
        const point = this.viewport.globalToLocal(event.stageX, event.stageY);
        this.canvasFocused = point.x >= 0
            && point.y >= 0
            && point.x <= this.viewport.width
            && point.y <= this.viewport.height;
        const panTrigger = (event.button === 0 && this.isPanModeActive()) || event.button === 1;
        if (panTrigger && this.canvasFocused && this.previewRoot) {
            this.beginCanvasPan(event);
            return;
        }
    }

    private onStageRightMouseDown(event: Laya.Event): void {
        if (event.button !== 1 || !this.isViewportVisible()) return;
        if (!this.isPointerInsideViewport(event.stageX, event.stageY)) return;
        this.canvasFocused = true;
        this.beginCanvasPan(event);
    }

    private beginCanvasPan(event: Laya.Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.cancelCanvasInteraction(true);
        this.panState = {
            touchId: event.touchId,
            startStagePointer: { x: event.stageX, y: event.stageY },
            startPan: { x: this.panX, y: this.panY },
        };
        this.bindCanvasInteractionEvents();
        this.syncCanvasCursor();
    }

    private onStageMouseWheel(event: Laya.Event): void {
        const root = this.previewRoot;
        if (
            !root
            || this.inlineTextSession
            || fgui.GRoot.inst.hasModalWindow
            || !this.isViewportVisible()
        ) return;
        const viewportPoint = this.viewport.globalToLocal(event.stageX, event.stageY);
        const insideViewport = viewportPoint.x >= 0
            && viewportPoint.y >= 0
            && viewportPoint.x <= this.viewport.width
            && viewportPoint.y <= this.viewport.height;
        if (!insideViewport) return;
        const delta = Number(event.delta || 0);
        if (!delta) return;

        const hasKeyDown = typeof Laya !== "undefined"
            ? (Laya as unknown as { InputManager?: { hasKeyDown?: (key: number | string) => boolean } }).InputManager?.hasKeyDown
            : undefined;
        const zoomModifier = Boolean(
            event.ctrlKey
            || event.metaKey
            || hasKeyDown?.(17)
            || hasKeyDown?.("Control")
            || hasKeyDown?.("Meta"),
        );
        if (zoomModifier) {
            event.preventDefault();
            event.stopPropagation();
            const nativeEvent = (event as unknown as { nativeEvent?: Event }).nativeEvent;
            nativeEvent?.preventDefault?.();
            const oldZoom = this.zoom;
            const factor = delta < 0 ? 1.25 : 1 / 1.25;
            const nextZoom = Math.min(
                MAX_CANVAS_ZOOM,
                Math.max(MIN_CANVAS_ZOOM, Math.round(oldZoom * factor * 100) / 100),
            );
            if (nextZoom === oldZoom) return;

            const viewportWidth = Math.max(1, this.viewport.width);
            const viewportHeight = Math.max(1, this.viewport.height);
            const contentWidth = Math.max(1, root.width);
            const contentHeight = Math.max(1, root.height);
            const oldScale = oldZoom;
            const newScale = nextZoom;
            const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
            const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;
            const cursorOwner = this.ownerGlobalToLocal(event.stageX, event.stageY);
            const oldRootX = viewportX + Math.floor((viewportWidth - contentWidth * oldScale) / 2) + this.panX;
            const oldRootY = viewportY + Math.floor((viewportHeight - contentHeight * oldScale) / 2) + this.panY;
            const localX = (cursorOwner.x - oldRootX) / oldScale;
            const localY = (cursorOwner.y - oldRootY) / oldScale;
            const newBaseX = viewportX + Math.floor((viewportWidth - contentWidth * newScale) / 2);
            const newBaseY = viewportY + Math.floor((viewportHeight - contentHeight * newScale) / 2);

            this.zoom = nextZoom;
            this.panX = Math.round(cursorOwner.x - newBaseX - localX * newScale);
            this.panY = Math.round(cursorOwner.y - newBaseY - localY * newScale);
            this.layout();
            this.emitViewChange();
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        const step = Math.sign(delta) * 48;
        if (event.shiftKey) this.panX -= step;
        else this.panY -= step;
        this.applyPanOffset();
        this.emitViewChange();
    }

    private onResizeHandleMouseDown(handle: DesktopCanvasResizeHandle, event: Laya.Event): void {
        if (this.isPanModeActive()) return;
        const root = this.previewRoot;
        const component = this.projectedComponent;
        const selectedIds = [...this.selectedNodeIds];
        const topLevelNodeIds = component
            ? getTopLevelSelectedNodeIds(component.children, selectedIds)
            : selectedIds;
        const guardedNodeIds = component
            ? [...selectedIds, ...collectGroupDescendantIds(component.children, topLevelNodeIds)]
            : selectedIds;
        if (
            !root
            || !this.onResizeNode
            || event.button !== 0
            || selectedIds.length === 0
            || topLevelNodeIds.length === 0
            || this.hasLockedSelection()
            || (component && this.hasActivePreviewOverride(component.id, guardedNodeIds, "size"))
        ) {
            return;
        }
        const nodeById = new Map((component?.children || []).map((child) => [child.id, child]));
        const items = selectedIds.flatMap((nodeId) => {
            const object = this.findPreviewObjectById(nodeId);
            if (!object || object.parent !== root) return [];
            const snapshotNode = nodeById.get(nodeId);
            return [{
                nodeId,
                object,
                x: object.x,
                y: object.y,
                width: object.width,
                height: object.height,
                startObjectPosition: { x: object.x, y: object.y },
                startObjectSize: { width: object.width, height: object.height },
                pivotX: snapshotNode?.pivotX ?? object.pivotX ?? 0,
                pivotY: snapshotNode?.pivotY ?? object.pivotY ?? 0,
                pivotAsAnchor: snapshotNode?.pivotAsAnchor ?? object.pivotAsAnchor ?? false,
            } satisfies RuntimePreviewResizeItem];
        });
        const topLevelSet = new Set(topLevelNodeIds);
        const topLevelItems = items.filter((item) => topLevelSet.has(item.nodeId));
        const startBounds = getDesktopCanvasBounds(
            topLevelItems.map((item) => ({
                id: item.nodeId,
                x: item.x - (item.pivotAsAnchor ? item.pivotX * item.width : 0),
                y: item.y - (item.pivotAsAnchor ? item.pivotY * item.height : 0),
                width: item.width,
                height: item.height,
            })),
        );
        if (!startBounds || items.length !== selectedIds.length || topLevelItems.length === 0) return;

        const singleNode = topLevelItems.length === 1 ? nodeById.get(topLevelItems[0].nodeId) : null;
        event.stopPropagation();
        this.cancelCanvasInteraction(true);
        root.requestFocus();
        const localPointer = root.globalToLocal(event.stageX, event.stageY);
        const spec = RESIZE_HANDLE_SPECS.find((entry) => entry.handle === handle);
        if (spec) this.setResizeCursor(spec.cursor);
        this.alignmentGuideCache = null;
        this.resizeState = {
            touchId: event.touchId,
            handle,
            aspectLocked: Boolean(singleNode?.aspect),
            startStagePointer: { x: event.stageX, y: event.stageY },
            startLocalPointer: { x: localPointer.x, y: localPointer.y },
            startBounds,
            items,
            topLevelItems,
            topLevelResizeInput: topLevelItems.map((item) => ({
                id: item.nodeId,
                x: item.x,
                y: item.y,
                width: item.width,
                height: item.height,
                pivotX: item.pivotX,
                pivotY: item.pivotY,
                pivotAsAnchor: item.pivotAsAnchor,
            })),
            targets: items.map((item) => ({
                nodeId: item.nodeId,
                x: item.x,
                y: item.y,
                width: item.width,
                height: item.height,
            })),
            solverNodes: component ? this.snapshotComponentSolverNodes(component) : [],
            startStates: component ? this.capturePreviewObjectSnapshots(component) : new Map(),
            appliedNodeIds: new Set<string>(),
            lastBoundsKey: "",
            moved: false,
        };
        this.bindCanvasInteractionEvents();
        this.syncCanvasCursor();
    }

    private onRotateHandleMouseDown(event: Laya.Event): void {
        if (this.isPanModeActive()) return;
        const root = this.previewRoot;
        const component = this.projectedComponent;
        const selectedIds = [...this.selectedNodeIds];
        const topLevelNodeIds = component
            ? getTopLevelSelectedNodeIds(component.children, selectedIds)
            : selectedIds;
        const guardedNodeIds = component
            ? [...selectedIds, ...collectGroupDescendantIds(component.children, topLevelNodeIds)]
            : selectedIds;
        if (
            !root
            || !this.onRotateNode
            || event.button !== 0
            || selectedIds.length === 0
            || topLevelNodeIds.length === 0
            || this.hasLockedSelection()
            || (component && this.hasActivePreviewOverride(component.id, guardedNodeIds, "rotation"))
        ) {
            return;
        }
        const nodeById = new Map((component?.children || []).map((child) => [child.id, child]));
        const items = selectedIds.flatMap((nodeId) => {
            const object = this.findPreviewObjectById(nodeId);
            if (!object || object.parent !== root) return [];
            return [{
                nodeId,
                object,
                startObjectPosition: { x: object.x, y: object.y },
                startObjectRotation: object.rotation,
            } satisfies RuntimePreviewRotateItem];
        });
        const topLevelSet = new Set(topLevelNodeIds);
        const topLevelItems = items.filter((item) => topLevelSet.has(item.nodeId));
        const bounds = getDesktopCanvasBounds(topLevelItems.map((item) => ({
            id: item.nodeId,
            x: item.object.x - (item.object.pivotAsAnchor ? item.object.pivotX * item.object.width : 0),
            y: item.object.y - (item.object.pivotAsAnchor ? item.object.pivotY * item.object.height : 0),
            width: item.object.width,
            height: item.object.height,
        })));
        if (!bounds || items.length !== selectedIds.length || topLevelItems.length === 0) return;
        const singleTopItem = topLevelItems.length === 1 ? topLevelItems[0] : null;
        const singleTopNode = singleTopItem ? nodeById.get(singleTopItem.nodeId) : null;
        const singleObject = singleTopItem && !isGroupSolverNode(singleTopNode) ? singleTopItem.object : null;
        const centerProject = singleObject
            ? {
                x: singleObject.pivotAsAnchor
                    ? singleObject.x
                    : singleObject.x + singleObject.pivotX * singleObject.width,
                y: singleObject.pivotAsAnchor
                    ? singleObject.y
                    : singleObject.y + singleObject.pivotY * singleObject.height,
            }
            : {
                x: bounds.x + bounds.width / 2,
                y: bounds.y + bounds.height / 2,
            };
        const usesGroupSolver = Boolean(
            component
            && selectedIds.some((nodeId) => {
                const node = nodeById.get(nodeId);
                return Boolean(node && (isGroupSolverNode(node) || node.group));
            }),
        );

        event.stopPropagation();
        this.cancelCanvasInteraction(true);
        root.requestFocus();
        const centerStage = root.localToGlobal(centerProject.x, centerProject.y);
        const solverNodes = component ? this.snapshotComponentSolverNodes(component) : [];
        const primaryItem = items.find((item) => item.nodeId === this.selectedNodeId) || items[0];
        this.rotateState = {
            touchId: event.touchId,
            centerStage: { x: centerStage.x, y: centerStage.y },
            centerProject,
            startStagePointer: { x: event.stageX, y: event.stageY },
            items,
            primaryItem,
            topLevelNodeIds,
            usesGroupSolver,
            targets: items.map((item) => ({
                nodeId: item.nodeId,
                x: item.startObjectPosition.x,
                y: item.startObjectPosition.y,
                rotation: item.startObjectRotation,
            })),
            solverNodes,
            solverById: new Map(solverNodes.map((node) => [node.id, node])),
            startStates: component ? this.capturePreviewObjectSnapshots(component) : new Map(),
            appliedNodeIds: new Set<string>(),
            lastDeltaDegrees: null,
            moved: false,
        };
        this.bindCanvasInteractionEvents();
        this.syncCanvasCursor();
    }

    private onPivotHandleMouseDown(event: Laya.Event): void {
        if (this.isPanModeActive()) return;
        const root = this.previewRoot;
        const component = this.projectedComponent;
        const nodeId = this.selectedNodeId;
        const node = component?.children.find((child) => child.id === nodeId);
        const object = this.findPreviewObjectById(nodeId);
        if (
            !root
            || !node
            || node.locked
            || !object
            || !this.onPivotNode
            || event.button !== 0
            || this.selectedNodeIds.size !== 1
            || !this.supportsPivot(node)
            || object.width <= 0
            || object.height <= 0
            || object.scaleX === 0
            || object.scaleY === 0
        ) {
            return;
        }

        event.stopPropagation();
        this.cancelCanvasInteraction(true);
        root.requestFocus();
        this.pivotState = {
            touchId: event.touchId,
            startStagePointer: { x: event.stageX, y: event.stageY },
            nodeId,
            object,
            startPosition: { x: node.x, y: node.y },
            startPivot: { x: node.pivotX, y: node.pivotY },
            size: { width: object.width, height: object.height },
            scale: { x: object.scaleX, y: object.scaleY },
            rotation: node.rotation,
            pivotAsAnchor: node.pivotAsAnchor,
            target: {
                nodeId,
                x: node.x,
                y: node.y,
                pivotX: node.pivotX,
                pivotY: node.pivotY,
            },
            lastTargetKey: "",
            moved: false,
        };
        this.bindCanvasInteractionEvents();
        this.syncCanvasCursor();
    }

    private onGraphPointHandleMouseDown(pointIndex: number, event: Laya.Event): void {
        if (this.isPanModeActive()) return;
        const root = this.previewRoot;
        const nodeId = this.selectedNodeId;
        const node = this.projectedComponent?.children.find((child) => child.id === nodeId);
        const object = this.findPreviewObjectById(nodeId);
        const graph = node?.graphProperties;
        if (
            !root
            || !node
            || node.locked
            || !(object instanceof fgui.GGraph)
            || !this.onGraphPoints
            || event.button !== 0
            || this.selectedNodeIds.size !== 1
            || node.type !== "GGraph"
            || (graph?.graphType !== 3 && graph?.graphType !== 4)
            || pointIndex < 0
        ) {
            return;
        }
        const regular = graph.graphType === 4;
        const startDistances = regular
            ? Array.from({ length: graph.sides }, (_, index) => graph.distances?.[index] ?? 1)
            : null;
        const startPoints = regular
            ? this.createRegularPolygonPoints(object, graph, startDistances!)
            : [...(graph.points || [])];
        if (startPoints.length < 6 || pointIndex * 2 + 1 >= startPoints.length) return;

        event.stopPropagation();
        this.cancelCanvasInteraction(true);
        root.requestFocus();
        this.graphPointState = {
            touchId: event.touchId,
            startStagePointer: { x: event.stageX, y: event.stageY },
            nodeId,
            object,
            pointIndex,
            properties: structuredClone(graph),
            startPoints,
            targetPoints: [...startPoints],
            startDistances,
            targetDistances: startDistances ? [...startDistances] : null,
            moved: false,
        };
        this.bindCanvasInteractionEvents();
        this.syncCanvasCursor();
    }

    private onPreviewObjectMouseMove(event: Laya.Event): void {
        const pan = this.panState;
        if (pan && event.touchId === pan.touchId) {
            const nextPanX = Math.round(pan.startPan.x + event.stageX - pan.startStagePointer.x);
            const nextPanY = Math.round(pan.startPan.y + event.stageY - pan.startStagePointer.y);
            if (nextPanX === this.panX && nextPanY === this.panY) return;
            this.panX = nextPanX;
            this.panY = nextPanY;
            this.schedulePanUpdate();
            return;
        }

        if (
            !this.graphPointState
            && !this.pivotState
            && !this.rotateState
            && !this.resizeState
            && !this.dragState
            && !this.marqueeState
        ) {
            return;
        }

        this.pendingInteractionMove = {
            touchId: event.touchId,
            stageX: event.stageX,
            stageY: event.stageY,
            shiftKey: Boolean(event.shiftKey),
        };
        this.scheduleInteractionMove();
    }

    private scheduleInteractionMove(): void {
        if (typeof requestAnimationFrame === "function") {
            if (this.interactionRafId === null) {
                this.interactionRafId = requestAnimationFrame(() => {
                    this.interactionRafId = null;
                    if (!this.disposed) this.flushPendingInteractionMove();
                });
            }
            return;
        }
        this.flushPendingInteractionMove();
    }

    private flushPendingInteractionMove(): void {
        const move = this.pendingInteractionMove;
        if (this.interactionRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.interactionRafId);
        }
        this.interactionRafId = null;
        this.pendingInteractionMove = null;
        if (move && !this.disposed) {
            this.applyInteractionMouseMove(move);
        }
    }

    private cancelPendingInteractionFrame(): void {
        this.pendingInteractionMove = null;
        if (this.interactionRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.interactionRafId);
        }
        this.interactionRafId = null;
    }

    private applyInteractionMouseMove(event: {
        touchId: number;
        stageX: number;
        stageY: number;
        shiftKey: boolean;
    }): void {
        const graphPoint = this.graphPointState;
        if (graphPoint && event.touchId === graphPoint.touchId) {
            if (!graphPoint.moved) {
                graphPoint.moved = hasDesktopCanvasDragMoved(
                    graphPoint.startStagePointer,
                    { x: event.stageX, y: event.stageY },
                );
                if (!graphPoint.moved) return;
            }
            const rawPointer = graphPoint.object.globalToLocal(event.stageX, event.stageY);
            const visualOffset = this.getObjectVisualLocalRect(graphPoint.object);
            const pointer = {
                x: rawPointer.x - visualOffset.x,
                y: rawPointer.y - visualOffset.y,
            };
            if (graphPoint.properties.graphType === 4 && graphPoint.targetDistances) {
                const nextDistance = resolveDesktopCanvasRegularPolygonDistance(
                    pointer,
                    graphPoint.object.width,
                    graphPoint.object.height,
                );
                if (graphPoint.targetDistances[graphPoint.pointIndex] === nextDistance) return;
                graphPoint.targetDistances[graphPoint.pointIndex] = nextDistance;
                graphPoint.targetPoints = this.createRegularPolygonPoints(
                    graphPoint.object,
                    graphPoint.properties,
                    graphPoint.targetDistances,
                );
            } else {
                const nextPoints = resolveDesktopCanvasGraphPoint(
                    graphPoint.startPoints,
                    graphPoint.pointIndex,
                    { x: pointer.x, y: pointer.y },
                    this.snapEnabled ? this.snapStep : 0,
                    this.graphShapeLocked,
                );
                const idx = graphPoint.pointIndex * 2;
                if (
                    graphPoint.targetPoints[idx] === nextPoints[idx]
                    && graphPoint.targetPoints[idx + 1] === nextPoints[idx + 1]
                ) {
                    return;
                }
                graphPoint.targetPoints = nextPoints;
            }
            this.drawGraphObject(graphPoint.object, {
                ...graphPoint.properties,
                ...(graphPoint.properties.graphType === 4
                    ? { distances: graphPoint.targetDistances }
                    : { points: graphPoint.targetPoints }),
            });
            this.updateSelectionFrame();
            return;
        }

        const pivot = this.pivotState;
        const root = this.previewRoot;
        if (pivot && root && event.touchId === pivot.touchId) {
            if (!pivot.moved) {
                pivot.moved = hasDesktopCanvasDragMoved(
                    pivot.startStagePointer,
                    { x: event.stageX, y: event.stageY },
                );
                if (!pivot.moved) return;
            }
            const pointer = root.globalToLocal(event.stageX, event.stageY);
            const target = resolveDesktopCanvasPivot(
                pivot.startPosition,
                pivot.startPivot,
                pivot.size,
                pivot.scale,
                pivot.rotation,
                pivot.pivotAsAnchor,
                { x: pointer.x, y: pointer.y },
            );
            const targetKey = `${target.x}|${target.y}|${target.pivotX}|${target.pivotY}`;
            if (targetKey === pivot.lastTargetKey) return;
            pivot.lastTargetKey = targetKey;
            pivot.target = { nodeId: pivot.nodeId, ...target };
            pivot.object.setPivot(target.pivotX, target.pivotY, pivot.pivotAsAnchor);
            pivot.object.setXY(target.x, target.y);
            this.updateSelectionFrame();
            return;
        }

        const rotate = this.rotateState;
        if (rotate && event.touchId === rotate.touchId) {
            if (!rotate.moved) {
                rotate.moved = hasDesktopCanvasDragMoved(
                    rotate.startStagePointer,
                    { x: event.stageX, y: event.stageY },
                );
                if (!rotate.moved) return;
            }
            const primary = rotate.primaryItem;
            const primaryRotation = resolveDesktopCanvasRotation(
                primary.startObjectRotation,
                rotate.centerStage,
                rotate.startStagePointer,
                { x: event.stageX, y: event.stageY },
                event.shiftKey ? 15 : 1,
            );
            const deltaDegrees = Math.round(primaryRotation - primary.startObjectRotation);
            if (deltaDegrees === rotate.lastDeltaDegrees) return;
            rotate.lastDeltaDegrees = deltaDegrees;
            if (rotate.usesGroupSolver && rotate.solverNodes.length > 0) {
                const patches = solveGroupRotation(
                    rotate.solverNodes,
                    rotate.topLevelNodeIds,
                    rotate.centerProject,
                    deltaDegrees,
                );
                this.applySolverPatchesToPreview(rotate.startStates, rotate.appliedNodeIds, patches);
                const patchById = new Map(patches.map((patch) => [patch.nodeId, patch]));
                rotate.targets = rotate.items.map((item) => {
                    const patch = patchById.get(item.nodeId);
                    const solverNode = rotate.solverById.get(item.nodeId);
                    if (isGroupSolverNode(solverNode)) {
                        return {
                            nodeId: item.nodeId,
                            x: item.startObjectPosition.x,
                            y: item.startObjectPosition.y,
                            rotation: item.startObjectRotation + deltaDegrees,
                        };
                    }
                    return {
                        nodeId: item.nodeId,
                        x: patch?.x ?? item.startObjectPosition.x,
                        y: patch?.y ?? item.startObjectPosition.y,
                        rotation: patch?.rotation ?? (item.startObjectRotation + deltaDegrees),
                    };
                });
            } else {
                rotate.targets = resolveDesktopCanvasGroupRotation(
                    rotate.items.map((item) => ({
                        id: item.nodeId,
                        x: item.startObjectPosition.x,
                        y: item.startObjectPosition.y,
                        rotation: item.startObjectRotation,
                    })),
                    rotate.centerProject,
                    deltaDegrees,
                ).map((target) => ({
                    nodeId: target.id,
                    x: target.x,
                    y: target.y,
                    rotation: target.rotation,
                }));
                for (let index = 0; index < rotate.items.length; index += 1) {
                    const item = rotate.items[index];
                    const target = rotate.targets[index];
                    item.object.setXY(target.x, target.y);
                    item.object.rotation = target.rotation;
                    rotate.appliedNodeIds.add(item.nodeId);
                }
            }
            this.updateSelectionFrame();
            return;
        }

        const resize = this.resizeState;
        if (resize && root && event.touchId === resize.touchId) {
            if (!resize.moved) {
                resize.moved = hasDesktopCanvasDragMoved(
                    resize.startStagePointer,
                    { x: event.stageX, y: event.stageY },
                );
                if (!resize.moved) return;
            }
            const localPointer = root.globalToLocal(event.stageX, event.stageY);
            const targetBounds = resolveDesktopCanvasDirectionalResize(
                resize.startBounds,
                resize.handle,
                resize.startLocalPointer,
                { x: localPointer.x, y: localPointer.y },
                {
                    keepAspect: resize.aspectLocked || event.shiftKey,
                    snapStep: this.snapEnabled ? this.snapStep : 0,
                },
            );
            const boundsKey = `${targetBounds.x}|${targetBounds.y}|${targetBounds.width}|${targetBounds.height}`;
            if (boundsKey === resize.lastBoundsKey) return;
            resize.lastBoundsKey = boundsKey;
            const topLevelTargets = resolveDesktopCanvasGroupBoundsResize(
                resize.topLevelResizeInput,
                resize.startBounds,
                targetBounds,
            ).map((target) => ({
                nodeId: target.id,
                x: target.x,
                y: target.y,
                width: target.width,
                height: target.height,
            }));
            if (resize.solverNodes.length > 0) {
                const patches = solveGroupResize(resize.solverNodes, topLevelTargets);
                this.applySolverPatchesToPreview(resize.startStates, resize.appliedNodeIds, patches);
                const patchById = new Map(patches.map((patch) => [patch.nodeId, patch]));
                const topLevelById = new Map(topLevelTargets.map((target) => [target.nodeId, target]));
                resize.targets = resize.items.map((item) => {
                    const topLevelTarget = topLevelById.get(item.nodeId);
                    const patch = patchById.get(item.nodeId);
                    return {
                        nodeId: item.nodeId,
                        x: topLevelTarget?.x ?? patch?.x ?? item.x,
                        y: topLevelTarget?.y ?? patch?.y ?? item.y,
                        width: topLevelTarget?.width ?? patch?.width ?? item.width,
                        height: topLevelTarget?.height ?? patch?.height ?? item.height,
                    };
                });
            } else {
                const topLevelById = new Map(topLevelTargets.map((target) => [target.nodeId, target]));
                resize.targets = resize.items.map((item) => topLevelById.get(item.nodeId) || {
                    nodeId: item.nodeId,
                    x: item.x,
                    y: item.y,
                    width: item.width,
                    height: item.height,
                });
                for (let index = 0; index < resize.items.length; index += 1) {
                    const item = resize.items[index];
                    const target = resize.targets[index];
                    item.object.setXY(target.x, target.y);
                    item.object.setSize(target.width, target.height, true);
                    resize.appliedNodeIds.add(item.nodeId);
                }
            }
            this.updateSelectionFrame();
            return;
        }

        const state = this.dragState;
        if (state && root && event.touchId === state.touchId) {
            if (!state.moved) {
                const movedEnough = hasDesktopCanvasDragMoved(
                    state.startStagePointer,
                    { x: event.stageX, y: event.stageY },
                );
                if (!movedEnough) return;
                const elapsed = Date.now() - state.startedAt;
                const dist = Math.hypot(
                    event.stageX - state.startStagePointer.x,
                    event.stageY - state.startStagePointer.y,
                );
                if (elapsed < DRAG_START_GRACE_MS && dist < DRAG_START_FAST_DISTANCE_PX) return;
                state.moved = true;
                this.lastClickNodeId = "";
                this.lastClickAt = 0;
                this.lastClickStagePointer = null;
                this.syncCanvasCursor();
            }

            const localPointer = root.globalToLocal(event.stageX, event.stageY);
            const currentPointer = { x: localPointer.x, y: localPointer.y };
            const first = state.primaryTopLevelItem;
            const rawTarget = resolveDesktopCanvasDragPosition(
                first.startProjectPosition,
                state.startLocalPointer,
                currentPointer,
                event.shiftKey,
            );
            const target = this.snapEnabled
                ? {
                    x: snapDesktopCanvasValue(rawTarget.x, this.snapStep),
                    y: snapDesktopCanvasValue(rawTarget.y, this.snapStep),
                }
                : rawTarget;
            const dx = target.x - first.startProjectPosition.x;
            const dy = target.y - first.startProjectPosition.y;
            if (dx === state.lastDx && dy === state.lastDy) return;
            state.lastDx = dx;
            state.lastDy = dy;
            if (state.solverNodes.length > 0) {
                const movedTargets = state.topLevelItems.map((item) => ({
                    nodeId: item.nodeId,
                    x: item.startProjectPosition.x + dx,
                    y: item.startProjectPosition.y + dy,
                }));
                const patches = solveGroupTranslation(state.solverNodes, movedTargets);
                this.applySolverPatchesToPreview(state.startStates, state.appliedNodeIds, patches);
                const patchById = new Map(patches.map((patch) => [patch.nodeId, patch]));
                for (const item of state.items) {
                    const patch = patchById.get(item.nodeId);
                    item.targetPosition = {
                        x: patch?.x ?? item.startProjectPosition.x,
                        y: patch?.y ?? item.startProjectPosition.y,
                    };
                }
            } else {
                for (const item of state.items) {
                    item.targetPosition = {
                        x: item.startProjectPosition.x + dx,
                        y: item.startProjectPosition.y + dy,
                    };
                    item.object.setXY(
                        item.startObjectPosition.x + dx,
                        item.startObjectPosition.y + dy,
                    );
                    state.appliedNodeIds.add(item.nodeId);
                }
            }
            this.updateSelectionFrame();
            return;
        }

        const marquee = this.marqueeState;
        if (!marquee || event.touchId !== marquee.touchId) return;
        marquee.currentStagePointer = { x: event.stageX, y: event.stageY };
        if (!marquee.moved) {
            marquee.moved = hasDesktopCanvasDragMoved(
                marquee.startStagePointer,
                marquee.currentStagePointer,
            );
            if (!marquee.moved) return;
            this.syncCanvasCursor();
        }
        this.updateMarqueeFrame(marquee);
    }

    private onPreviewObjectMouseUp(event: Laya.Event): void {
        const pan = this.panState;
        if (pan && event.touchId === pan.touchId) {
            this.flushPendingPanUpdate();
            this.panState = null;
            this.unbindCanvasInteractionEvents();
            this.syncCanvasCursor();
            this.emitViewChange();
            return;
        }

        this.flushPendingInteractionMove();

        const graphPoint = this.graphPointState;
        if (graphPoint && event.touchId === graphPoint.touchId) {
            this.graphPointState = null;
            this.unbindCanvasInteractionEvents();
            this.syncCanvasCursor();
            if (!graphPoint.moved) return;

            void this.commitGraphPoints(graphPoint);
            return;
        }

        const pivot = this.pivotState;
        if (pivot && event.touchId === pivot.touchId) {
            this.pivotState = null;
            this.unbindCanvasInteractionEvents();
            this.syncCanvasCursor();
            if (!pivot.moved) return;

            void this.commitNodePivot(pivot);
            return;
        }

        const rotate = this.rotateState;
        if (rotate && event.touchId === rotate.touchId) {
            this.rotateState = null;
            this.unbindCanvasInteractionEvents();
            this.syncCanvasCursor();
            if (!rotate.moved) return;

            void this.commitNodeRotation(rotate);
            return;
        }

        const resize = this.resizeState;
        if (resize && event.touchId === resize.touchId) {
            this.resizeState = null;
            this.alignmentGuideCache = null;
            this.setResizeCursor("");
            this.unbindCanvasInteractionEvents();
            this.hideSnapGuides();
            this.syncCanvasCursor();
            if (!resize.moved) return;

            void this.commitNodeResize(resize);
            return;
        }

        const state = this.dragState;
        if (state && event.touchId === state.touchId) {
            this.dragState = null;
            this.alignmentGuideCache = null;
            this.unbindCanvasInteractionEvents();
            this.hideSnapGuides();
            this.syncCanvasCursor();
            if (!state.moved) return;

            void this.commitNodeDrag(state);
            return;
        }

        const marquee = this.marqueeState;
        if (!marquee || event.touchId !== marquee.touchId) return;
        this.marqueeState = null;
        this.unbindCanvasInteractionEvents();
        this.marqueeFrame.visible = false;
        this.hideSnapGuides();
        this.syncCanvasCursor();
        this.commitMarqueeSelection(marquee);
    }

    private async commitNodeDrag(state: RuntimePreviewDragState): Promise<void> {
        let committed = false;
        try {
            committed = await this.onMoveNode!(
                state.items.map((item) => ({
                    nodeId: item.nodeId,
                    x: item.targetPosition.x,
                    y: item.targetPosition.y,
                })),
            );
        } catch (error) {
            console.error("[DesktopCanvas] node move failed", error);
        }

        if (!committed && !this.disposed) {
            this.restorePreviewObjectSnapshots(state.startStates, state.appliedNodeIds);
            for (const item of state.items) {
                if (this.previewObjects.get(item.nodeId) === item.object) {
                    item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                }
            }
        }
        if (!this.disposed) this.updateSelectionFrame();
    }

    private async commitNodeResize(state: RuntimePreviewResizeState): Promise<void> {
        let committed = false;
        try {
            committed = await this.onResizeNode!(state.targets);
        } catch (error) {
            console.error("[DesktopCanvas] node resize failed", error);
        }

        if (!committed && !this.disposed) {
            this.restorePreviewObjectSnapshots(state.startStates, state.appliedNodeIds);
            for (const item of state.items) {
                if (this.previewObjects.get(item.nodeId) !== item.object) continue;
                item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                item.object.setSize(item.startObjectSize.width, item.startObjectSize.height, true);
            }
        }
        if (!this.disposed) this.updateSelectionFrame();
    }

    private async commitNodeRotation(state: RuntimePreviewRotateState): Promise<void> {
        let committed = false;
        try {
            committed = await this.onRotateNode!(state.targets);
        } catch (error) {
            console.error("[DesktopCanvas] node rotation failed", error);
        }
        if (!committed && !this.disposed) {
            this.restorePreviewObjectSnapshots(state.startStates, state.appliedNodeIds);
            for (const item of state.items) {
                if (this.previewObjects.get(item.nodeId) !== item.object) continue;
                item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                item.object.rotation = item.startObjectRotation;
            }
        }
        if (!this.disposed) this.updateSelectionFrame();
    }

    private async commitNodePivot(state: RuntimePreviewPivotState): Promise<void> {
        let committed = false;
        try {
            committed = await this.onPivotNode!(state.target);
        } catch (error) {
            console.error("[DesktopCanvas] node pivot failed", error);
        }
        if (!committed && !this.disposed && this.previewObjects.get(state.nodeId) === state.object) {
            state.object.setPivot(
                state.startPivot.x,
                state.startPivot.y,
                state.pivotAsAnchor,
            );
            state.object.setXY(state.startPosition.x, state.startPosition.y);
        }
        if (!this.disposed) this.updateSelectionFrame();
    }

    private async commitGraphPoints(state: RuntimePreviewGraphPointState): Promise<void> {
        let committed = false;
        try {
            committed = await this.onGraphPoints!({
                nodeId: state.nodeId,
                points: state.properties.graphType === 3 ? state.targetPoints : null,
                distances: state.properties.graphType === 4 ? state.targetDistances : null,
            });
        } catch (error) {
            console.error("[DesktopCanvas] graph point move failed", error);
        }
        if (!committed && !this.disposed && this.previewObjects.get(state.nodeId) === state.object) {
            this.drawGraphObject(state.object, {
                ...state.properties,
                ...(state.properties.graphType === 4
                    ? { distances: state.startDistances }
                    : { points: state.startPoints }),
            });
        }
        if (!this.disposed) this.updateSelectionFrame();
    }

    private cancelCanvasInteraction(restoreObjects: boolean): void {
        const state = this.dragState;
        const resize = this.resizeState;
        const rotate = this.rotateState;
        const pivot = this.pivotState;
        const graphPoint = this.graphPointState;
        const pan = this.panState;
        this.dragState = null;
        this.marqueeState = null;
        this.resizeState = null;
        this.rotateState = null;
        this.pivotState = null;
        this.graphPointState = null;
        this.panState = null;
        this.cancelPendingPanFrame();
        this.cancelPendingInteractionFrame();
        this.alignmentGuideCache = null;
        this.setResizeCursor("");
        this.syncCanvasCursor();
        this.marqueeFrame.visible = false;
        this.hideSnapGuides();
        this.unbindCanvasInteractionEvents();
        if (restoreObjects && state) {
            this.restorePreviewObjectSnapshots(state.startStates, state.appliedNodeIds);
            for (const item of state.items) {
                if (this.previewObjects.get(item.nodeId) === item.object) {
                    item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                }
            }
        }
        if (restoreObjects && resize) {
            this.restorePreviewObjectSnapshots(resize.startStates, resize.appliedNodeIds);
            for (const item of resize.items) {
                if (this.previewObjects.get(item.nodeId) !== item.object) continue;
                item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                item.object.setSize(item.startObjectSize.width, item.startObjectSize.height, true);
            }
        }
        if (restoreObjects && rotate) {
            this.restorePreviewObjectSnapshots(rotate.startStates, rotate.appliedNodeIds);
            for (const item of rotate.items) {
                if (this.previewObjects.get(item.nodeId) !== item.object) continue;
                item.object.setXY(item.startObjectPosition.x, item.startObjectPosition.y);
                item.object.rotation = item.startObjectRotation;
            }
        }
        if (
            restoreObjects
            && pivot
            && this.previewObjects.get(pivot.nodeId) === pivot.object
        ) {
            pivot.object.setPivot(
                pivot.startPivot.x,
                pivot.startPivot.y,
                pivot.pivotAsAnchor,
            );
            pivot.object.setXY(pivot.startPosition.x, pivot.startPosition.y);
        }
        if (
            restoreObjects
            && graphPoint
            && this.previewObjects.get(graphPoint.nodeId) === graphPoint.object
        ) {
            this.drawGraphObject(graphPoint.object, {
                ...graphPoint.properties,
                ...(graphPoint.properties.graphType === 4
                    ? { distances: graphPoint.startDistances }
                    : { points: graphPoint.startPoints }),
            });
        }
        if (restoreObjects && pan) {
            this.panX = pan.startPan.x;
            this.panY = pan.startPan.y;
            this.applyPanOffset();
            this.emitViewChange();
        }
    }

    private schedulePanUpdate(): void {
        if (typeof requestAnimationFrame === "function") {
            this.pendingPanCommit = true;
            if (this.panRafId === null) {
                this.panRafId = requestAnimationFrame(() => {
                    this.panRafId = null;
                    if (!this.disposed && this.pendingPanCommit) {
                        this.applyPanOffset();
                    }
                });
            }
            return;
        }
        this.applyPanOffset();
    }

    private flushPendingPanUpdate(): void {
        if (!this.pendingPanCommit && this.panRafId === null) return;
        this.cancelPendingPanFrame();
        if (!this.disposed) this.applyPanOffset();
    }

    private cancelPendingPanFrame(): void {
        this.pendingPanCommit = false;
        if (this.panRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.panRafId);
        }
        this.panRafId = null;
    }

    private applyPanOffset(): void {
        this.pendingPanCommit = false;
        const root = this.previewRoot;
        if (!root || !this.hasRootLayoutPosition) {
            this.layout();
            return;
        }
        const viewportWidth = Math.max(1, this.viewport.width);
        const viewportHeight = Math.max(1, this.viewport.height);
        const width = Math.max(1, root.width) * this.zoom;
        const height = Math.max(1, root.height) * this.zoom;
        const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
        const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;
        const nextX = viewportX + Math.floor((viewportWidth - width) / 2) + this.panX;
        const nextY = viewportY + Math.floor((viewportHeight - height) / 2) + this.panY;
        const dx = nextX - this.lastRootLayoutX;
        const dy = nextY - this.lastRootLayoutY;
        if (dx === 0 && dy === 0) return;

        this.lastRootLayoutX = nextX;
        this.lastRootLayoutY = nextY;
        this.alignmentGuideCache = null;
        if (this.componentCanvasBackground.visible) {
            this.componentCanvasBackground.setXY(Math.round(nextX), Math.round(nextY));
        }
        root.setXY(nextX, nextY);

        if (this.selectionFrame.visible) {
            this.selectionFrame.setXY(this.selectionFrame.x + dx, this.selectionFrame.y + dy);
            for (const handle of this.resizeHandles.values()) {
                if (handle.visible) handle.setXY(handle.x + dx, handle.y + dy);
            }
            if (this.rotateHandle.visible) {
                this.rotateHandle.setXY(this.rotateHandle.x + dx, this.rotateHandle.y + dy);
            }
            if (this.pivotHandle.visible) {
                this.pivotHandle.setXY(this.pivotHandle.x + dx, this.pivotHandle.y + dy);
            }
            for (const handle of this.graphPointHandles) {
                if (handle.visible) handle.setXY(handle.x + dx, handle.y + dy);
            }
        }
        if (this.inlineTextSession) {
            const container = this.inlineTextSession.container;
            container.setXY(container.x + dx, container.y + dy);
        }
    }

    private bindCanvasInteractionEvents(): void {
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onPreviewObjectMouseMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onPreviewObjectMouseUp);
        Laya.stage.on(Laya.Event.RIGHT_MOUSE_UP, this, this.onPreviewObjectMouseUp);
    }

    private unbindCanvasInteractionEvents(): void {
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onPreviewObjectMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onPreviewObjectMouseUp);
        Laya.stage.off(Laya.Event.RIGHT_MOUSE_UP, this, this.onPreviewObjectMouseUp);
    }

    private emitViewChange(): void {
        this.onViewChange?.(this.zoom, this.panX, this.panY);
    }

    private updateMarqueeFrame(state: RuntimePreviewMarqueeState): void {
        const rect = resolveDesktopCanvasRect(state.startStagePointer, state.currentStagePointer);
        const topLeft = this.ownerGlobalToLocal(rect.x, rect.y);
        const rx = Math.round(topLeft.x);
        const ry = Math.round(topLeft.y);
        const rw = Math.max(1, Math.round(rect.width));
        const rh = Math.max(1, Math.round(rect.height));
        const rectKey = `${rx}|${ry}|${rw}|${rh}`;
        if (this.marqueeFrame.visible && rectKey === state.lastRectKey) return;
        state.lastRectKey = rectKey;
        this.marqueeFrame.visible = true;
        this.marqueeFrame.setXY(rx, ry);
        if (this.marqueeFrame.width !== rw || this.marqueeFrame.height !== rh) {
            this.marqueeFrame.setSize(rw, rh);
        }
    }

    private commitMarqueeSelection(state: RuntimePreviewMarqueeState): void {
        if (!state.moved) {
            if (!state.additive) {
                this.selectNodes([]);
                this.onSelectNode([], "");
            }
            return;
        }
        this.lastEmptyClickAt = 0;

        const marquee = resolveDesktopCanvasRect(
            state.startStagePointer,
            state.currentStagePointer,
        );
        const componentNodes = this.projectedComponent?.children || [];
        const nodeById = new Map(componentNodes.map((child) => [child.id, child]));
        const nonEmptyGroupIds = this.getNonEmptyGroupIds(componentNodes);
        const rawSelected = getDesktopCanvasMarqueeSelection(
            [...this.previewObjects].flatMap(([id, object]) => {
                const node = nodeById.get(id);
                if (!node || !this.isObjectVisibleOnCanvas(object)) return [];
                if (isGroupSolverNode(node) && nonEmptyGroupIds.has(id)) return [];
                const bounds = this.getObjectGlobalBounds(object, node);
                return [{
                    id,
                    x: bounds.x,
                    y: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                }];
            }),
            marquee,
        );
        const selected: string[] = [];
        const seenSelected = new Set<string>();
        for (const hitId of rawSelected) {
            const targetId = resolveGroupNodeHitTarget(componentNodes, hitId, this.activeGroupId);
            if (!targetId || seenSelected.has(targetId)) continue;
            const targetNode = nodeById.get(targetId);
            if (!targetNode || targetNode.locked || !this.isNodeInInteractionScope(targetId)) continue;
            seenSelected.add(targetId);
            selected.push(targetId);
        }
        const nodeIds = state.additive
            ? [...new Set([...this.selectedNodeIds, ...selected])]
            : selected;
        const primaryNodeId = selected[selected.length - 1]
            || (state.additive ? this.selectedNodeId : "");
        this.selectNodes(nodeIds, primaryNodeId);
        this.onSelectNode(nodeIds, primaryNodeId);
    }

    private updateSelectionFrame(): void {
        if (!this.previewRoot || this.selectedNodeIds.size === 0) {
            this.selectionFrame.visible = false;
            this.hideResizeHandles();
            this.rotateHandle.visible = false;
            this.pivotHandle.visible = false;
            this.hideGraphPointHandles();
            return;
        }

        const visibleEntries = [...this.selectedNodeIds]
            .map((nodeId) => ({ id: nodeId, object: this.findPreviewObjectById(nodeId) }))
            .filter((entry): entry is { id: string; object: fgui.GObject } => (
                this.isObjectVisibleOnCanvas(entry.object)
            ));
        if (visibleEntries.length === 0) {
            this.selectionFrame.visible = false;
            this.hideResizeHandles();
            this.rotateHandle.visible = false;
            this.pivotHandle.visible = false;
            this.hideGraphPointHandles();
            return;
        }
        const objects = visibleEntries.map((entry) => entry.object);

        const nodeById = this.getProjectedNodeById();
        const globalRect = visibleEntries.length > 1
            ? (() => {
                let minX = Number.POSITIVE_INFINITY;
                let minY = Number.POSITIVE_INFINITY;
                let maxX = Number.NEGATIVE_INFINITY;
                let maxY = Number.NEGATIVE_INFINITY;
                for (const entry of visibleEntries) {
                    const rect = this.getObjectGlobalBounds(entry.object, nodeById.get(entry.id));
                    if (
                        !Number.isFinite(rect.x)
                        || !Number.isFinite(rect.y)
                        || !Number.isFinite(rect.width)
                        || !Number.isFinite(rect.height)
                    ) continue;
                    minX = Math.min(minX, rect.x);
                    minY = Math.min(minY, rect.y);
                    maxX = Math.max(maxX, rect.x + rect.width);
                    maxY = Math.max(maxY, rect.y + rect.height);
                }
                return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
            })()
            : this.getObjectGlobalBounds(visibleEntries[0].object, nodeById.get(visibleEntries[0].id));
        if (
            !Number.isFinite(globalRect.x)
            || !Number.isFinite(globalRect.y)
            || !Number.isFinite(globalRect.width)
            || !Number.isFinite(globalRect.height)
        ) {
            this.selectionFrame.visible = false;
            this.hideResizeHandles();
            this.rotateHandle.visible = false;
            this.pivotHandle.visible = false;
            this.hideGraphPointHandles();
            return;
        }
        const localRect = this.ownerGlobalToLocalRect(
            globalRect.x,
            globalRect.y,
            globalRect.width,
            globalRect.height,
        );
        const lockedSelection = this.hasLockedSelection();
        const isGroupSelection = visibleEntries.length > 0 && visibleEntries.every(
            (entry) => nodeById.get(entry.id)?.type === "GGroup",
        );
        const frameColor = this.objectPickMode
            ? "#ffae33"
            : lockedSelection
                ? "#9aa5b1"
                : isGroupSelection
                    ? GROUP_SELECTION_FRAME_COLOR
                    : DEFAULT_SELECTION_FRAME_COLOR;
        const handleFillColor = isGroupSelection
            ? GROUP_SELECTION_FRAME_COLOR
            : DEFAULT_RESIZE_HANDLE_FILL_COLOR;
        const frameLineSize = this.objectPickMode ? 2 : 1;
        const frameStyleKey = `${frameLineSize}|${frameColor}`;
        this.selectionFrame.visible = true;
        this.selectionFrame.setXY(Math.round(localRect.x), Math.round(localRect.y));
        this.selectionFrame.setSize(Math.max(1, Math.round(localRect.width)), Math.max(1, Math.round(localRect.height)));
        if (frameStyleKey !== this.selectionFrameStyleSignature) {
            this.selectionFrameStyleSignature = frameStyleKey;
            this.selectionFrame.drawRect(
                frameLineSize,
                frameColor,
                "rgba(0,0,0,0)",
            );
        }
        if (this.objectPickMode) {
            this.hideResizeHandles();
            this.rotateHandle.visible = false;
            this.pivotHandle.visible = false;
            this.clearHoveredHandleIfMatches("rotate", "pivot");
            this.hideGraphPointHandles();
            this.hideSnapGuides();
            return;
        }
        const showResizeHandles = !!this.onResizeNode && !lockedSelection;
        const needRedrawHandles = showResizeHandles && handleFillColor !== this.resizeHandleFillColor;
        for (const spec of RESIZE_HANDLE_SPECS) {
            const handle = this.resizeHandles.get(spec.handle);
            if (!handle) continue;
            handle.visible = showResizeHandles;
            if (!showResizeHandles) continue;
            if (needRedrawHandles) handle.drawRect(1, "#d8efff", handleFillColor);
            handle.setXY(
                Math.round(localRect.x + localRect.width * spec.xFactor - handle.width / 2),
                Math.round(localRect.y + localRect.height * spec.yFactor - handle.height / 2),
            );
        }
        if (needRedrawHandles) this.resizeHandleFillColor = handleFillColor;
        this.rotateHandle.visible = !!this.onRotateNode && !lockedSelection;
        if (this.rotateHandle.visible) {
            this.rotateHandle.setXY(
                Math.round(localRect.x + localRect.width / 2 - this.rotateHandle.width / 2),
                Math.round(localRect.y - 24),
            );
        } else {
            this.clearHoveredHandleIfMatches("rotate");
        }
        const pivotNode = objects.length === 1
            ? this.projectedComponent?.children.find((node) => node.id === this.selectedNodeId)
            : null;
        this.pivotHandle.visible = !!this.onPivotNode
            && !lockedSelection
            && !!pivotNode
            && this.supportsPivot(pivotNode);
        if (!this.pivotHandle.visible) {
            this.clearHoveredHandleIfMatches("pivot");
        }
        if (this.pivotHandle.visible && pivotNode) {
            const activeObject = objects[0];
            const target = this.pivotState?.nodeId === pivotNode.id
                ? this.pivotState.target
                : {
                    x: activeObject.x,
                    y: activeObject.y,
                    pivotX: activeObject.pivotX ?? pivotNode.pivotX,
                    pivotY: activeObject.pivotY ?? pivotNode.pivotY,
                };
            const pivotAsAnchor = activeObject.pivotAsAnchor ?? pivotNode.pivotAsAnchor;
            const pivotProject = pivotAsAnchor
                ? { x: target.x, y: target.y }
                : {
                    x: target.x + target.pivotX * activeObject.width,
                    y: target.y + target.pivotY * activeObject.height,
                };
            const pivotStage = this.previewRoot.localToGlobal(pivotProject.x, pivotProject.y);
            const pivotLocal = this.ownerGlobalToLocal(pivotStage.x, pivotStage.y);
            this.pivotHandle.setXY(
                Math.round(pivotLocal.x - this.pivotHandle.width / 2),
                Math.round(pivotLocal.y - this.pivotHandle.height / 2),
            );
        }
        if (lockedSelection) this.hideGraphPointHandles();
        else this.updateGraphPointHandles();
        if (
            this.canvasSettings.alignmentGuides
            && ((this.dragState && this.dragState.moved) || (this.resizeState && this.resizeState.moved))
        ) {
            const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
            const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;
            const guides = this.resolveAlignmentGuides(localRect, nodeById);
            if (guides.verticalX !== null) {
                const guideHeight = Math.max(1, Math.round(this.viewport.height));
                this.snapVerticalGuide.visible = true;
                this.snapVerticalGuide.setXY(Math.round(guides.verticalX), viewportY);
                if (this.snapVerticalGuide.width !== 1 || this.snapVerticalGuide.height !== guideHeight) {
                    this.snapVerticalGuide.setSize(1, guideHeight);
                }
            } else {
                this.snapVerticalGuide.visible = false;
            }
            if (guides.horizontalY !== null) {
                const guideWidth = Math.max(1, Math.round(this.viewport.width));
                this.snapHorizontalGuide.visible = true;
                this.snapHorizontalGuide.setXY(viewportX, Math.round(guides.horizontalY));
                if (this.snapHorizontalGuide.width !== guideWidth || this.snapHorizontalGuide.height !== 1) {
                    this.snapHorizontalGuide.setSize(guideWidth, 1);
                }
            } else {
                this.snapHorizontalGuide.visible = false;
            }
        } else {
            this.hideSnapGuides();
        }
    }

    private updateGraphPointHandles(): void {
        const node = this.selectedNodeIds.size === 1
            ? this.projectedComponent?.children.find((child) => child.id === this.selectedNodeId)
            : null;
        const object = node ? this.findPreviewObjectById(node.id) : null;
        const properties = node?.graphProperties;
        const activeState = this.graphPointState;
        const points = activeState && activeState.nodeId === node?.id
            ? activeState.targetPoints
            : properties?.graphType === 4 && object instanceof fgui.GGraph
                ? this.createRegularPolygonPoints(
                    object,
                    properties,
                    Array.from({ length: properties.sides }, (_, index) => properties.distances?.[index] ?? 1),
                )
                : properties?.points;
        if (
            !this.onGraphPoints
            || !this.graphPointEditing
            || node?.type !== "GGraph"
            || !(object instanceof fgui.GGraph)
            || (properties?.graphType !== 3 && properties?.graphType !== 4)
            || !points
            || points.length < 6
            || points.length % 2 !== 0
        ) {
            this.hideGraphPointHandles();
            return;
        }

        const pointCount = points.length / 2;
        while (this.graphPointHandles.length < pointCount) {
            const pointIndex = this.graphPointHandles.length;
            const handle = new fgui.GGraph();
            handle.name = `${GRAPH_POINT_HANDLE_NAME}${pointIndex}`;
            handle.touchable = true;
            handle.setSize(9, 9);
            handle.drawRect(1, "#ffffff", "#28b779");
            handle.on(
                Laya.Event.MOUSE_DOWN,
                this,
                this.onGraphPointHandleMouseDown,
                [pointIndex],
            );
            handle.on(
                Laya.Event.RIGHT_MOUSE_DOWN,
                this,
                this.onGraphPointHandleRightMouseDown,
                [pointIndex],
            );
            handle.on(
                Laya.Event.ROLL_OVER,
                this,
                this.onHandleMouseOver,
                [`graphPoint:${pointIndex}`, EDITOR_CURSORS.move],
            );
            handle.on(
                Laya.Event.ROLL_OUT,
                this,
                this.onHandleMouseOut,
                [`graphPoint:${pointIndex}`],
            );
            this.owner.addChild(handle);
            this.graphPointHandles.push(handle);
        }
        const visualOrigin = this.getObjectVisualLocalRect(object, node);
        for (let index = 0; index < this.graphPointHandles.length; index += 1) {
            const handle = this.graphPointHandles[index];
            handle.visible = index < pointCount;
            if (!handle.visible) continue;
            const point = object.localToGlobal(
                visualOrigin.x + points[index * 2],
                visualOrigin.y + points[index * 2 + 1],
            );
            const local = this.ownerGlobalToLocal(point.x, point.y);
            handle.setXY(
                Math.round(local.x - handle.width / 2),
                Math.round(local.y - handle.height / 2),
            );
        }
        if (this.editingVerticesBar) {
            const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
            const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;
            this.editingVerticesBar.visible = true;
            this.editingVerticesBar.setXY(
                Math.round(viewportX + (Math.max(1, this.viewport.width) - this.editingVerticesBar.width) / 2),
                Math.round(viewportY + 10),
            );
        }
    }

    private hideGraphPointHandles(): void {
        for (const handle of this.graphPointHandles) handle.visible = false;
        if (this.editingVerticesBar) this.editingVerticesBar.visible = false;
        if (this.hoveredHandleKey.startsWith("graphPoint:") || this.hoveredHandleKey === "verticesBar") {
            this.hoveredHandleKey = "";
            this.hoveredHandleCursor = null;
            this.syncCanvasCursor();
        }
    }

    private hideResizeHandles(): void {
        for (const handle of this.resizeHandles.values()) handle.visible = false;
        if (this.hoveredHandleKey.startsWith("resize:")) {
            this.hoveredHandleKey = "";
            this.hoveredHandleCursor = null;
            this.syncCanvasCursor();
        }
    }

    private isPanModeActive(): boolean {
        return this.panShortcutActive || this.panToolActive;
    }

    private hasActivePointerInteraction(): boolean {
        return Boolean(
            this.dragState
            || this.marqueeState
            || this.resizeState
            || this.rotateState
            || this.pivotState
            || this.graphPointState
            || this.panState,
        );
    }

    private onViewportRollOver(): void {
        this.pointerInsideViewport = true;
        this.syncCanvasCursor();
    }

    private onViewportRollOut(): void {
        this.pointerInsideViewport = false;
        this.syncCanvasCursor();
    }

    private onResizeHandleMouseOver(handle: DesktopCanvasResizeHandle, cursor: string): void {
        const spec = resolveResizeHandleCursor(cursor);
        if (!spec) return;
        this.onHandleMouseOver(`resize:${handle}`, spec);
    }

    private onResizeHandleMouseOut(handle: DesktopCanvasResizeHandle): void {
        this.onHandleMouseOut(`resize:${handle}`);
    }

    private onHandleMouseOver(key: string, spec: EditorCursorSpec): void {
        this.hoveredHandleKey = key;
        this.hoveredHandleCursor = spec;
        if (!this.hasActivePointerInteraction()) {
            this.syncCanvasCursor();
        }
    }

    private onHandleMouseOut(key: string): void {
        if (this.hoveredHandleKey !== key) return;
        this.hoveredHandleKey = "";
        this.hoveredHandleCursor = null;
        if (!this.hasActivePointerInteraction()) {
            this.syncCanvasCursor();
        }
    }

    private clearHoveredHandleIfMatches(...keys: string[]): void {
        if (!this.hoveredHandleKey || !keys.includes(this.hoveredHandleKey)) return;
        this.hoveredHandleKey = "";
        this.hoveredHandleCursor = null;
        this.syncCanvasCursor();
    }

    private setResizeCursor(cursor: string): void {
        this.activeResizeCursor = cursor;
        this.syncCanvasCursor();
    }

    private clearAllCanvasCursors(): void {
        clearEditorCursorOwner(CANVAS_DRAG_CURSOR_OWNER);
        clearEditorCursorOwner(CANVAS_PAN_SHORTCUT_CURSOR_OWNER);
        clearEditorCursorOwner(CANVAS_HANDLE_CURSOR_OWNER);
        clearEditorCursorOwner(CANVAS_TOOL_CURSOR_OWNER);
    }

    private syncCanvasCursor(): void {
        if (this.disposed) {
            this.clearAllCanvasCursors();
            return;
        }
        const dragCursor = this.panState
            ? EDITOR_CURSORS.panActive
            : this.resizeState
                ? resolveResizeHandleCursor(this.activeResizeCursor)
                : this.rotateState
                    ? EDITOR_CURSORS.rotateActive
                    : this.pivotState
                        ? EDITOR_CURSORS.move
                        : this.graphPointState
                            ? EDITOR_CURSORS.grabbing
                            : this.dragState?.moved
                                ? EDITOR_CURSORS.move
                                : this.marqueeState?.moved
                                    ? EDITOR_CURSORS.crosshair
                                    : null;
        if (dragCursor) {
            setEditorCursor("drag", CANVAS_DRAG_CURSOR_OWNER, dragCursor);
        } else {
            clearEditorCursor("drag", CANVAS_DRAG_CURSOR_OWNER);
        }

        const viewportVisible = this.isViewportVisible();
        if (this.panShortcutActive && viewportVisible) {
            setEditorCursor("shortcut", CANVAS_PAN_SHORTCUT_CURSOR_OWNER, EDITOR_CURSORS.panReady);
        } else {
            clearEditorCursor("shortcut", CANVAS_PAN_SHORTCUT_CURSOR_OWNER);
        }

        if (
            this.hoveredHandleCursor
            && viewportVisible
            && !this.isPanModeActive()
            && !this.creationMode
            && !this.objectPickMode
        ) {
            setEditorCursor("hover", CANVAS_HANDLE_CURSOR_OWNER, this.hoveredHandleCursor);
        } else {
            clearEditorCursor("hover", CANVAS_HANDLE_CURSOR_OWNER);
        }

        const toolCursor = viewportVisible && this.pointerInsideViewport
            ? (this.panToolActive
                ? EDITOR_CURSORS.panReady
                : (this.objectPickMode || this.creationMode)
                    ? EDITOR_CURSORS.crosshair
                    : null)
            : null;
        if (toolCursor) {
            setEditorCursor("tool", CANVAS_TOOL_CURSOR_OWNER, toolCursor);
        } else {
            clearEditorCursor("tool", CANVAS_TOOL_CURSOR_OWNER);
        }
    }

    private createEditingVerticesBar(): fgui.GObject | null {
        try {
            return fgui.UIPackage.createObject("Builder", "EditingVerticesBar");
        } catch {
            return null;
        }
    }

    private onEditingVerticesBarClick(): void {
        if (!this.graphPointEditing) return;
        this.handleEmptyCanvasDoubleClick();
    }

    private handleEmptyCanvasDoubleClick(): void {
        if (this.extraHandlers?.onEmptyDoubleClick) {
            this.extraHandlers.onEmptyDoubleClick();
            return;
        }
        if (this.graphPointEditing) {
            this.setGraphPointEditing(false);
        }
    }

    private onGraphPointHandleRightMouseDown(pointIndex: number, event: Laya.Event): void {
        const nodeId = this.selectedNodeId;
        const handle = this.graphPointHandles[pointIndex];
        if (!nodeId || !handle || !this.graphPointEditing) return;
        event.preventDefault();
        event.stopPropagation();
        this.extraHandlers?.onGraphPointContextMenu?.(nodeId, pointIndex, handle);
    }

    private layoutInlineTextEditor(): void {
        const session = this.inlineTextSession;
        if (!session || !this.previewRoot) return;
        const object = this.findPreviewObjectById(session.nodeId);
        if (!object) return;
        const node = this.projectedComponent?.children.find((child) => child.id === session.nodeId);
        const globalRect = this.getObjectGlobalBounds(object, node);
        const localRect = this.ownerGlobalToLocalRect(
            globalRect.x,
            globalRect.y,
            globalRect.width,
            globalRect.height,
        );
        const width = Math.max(88, Math.round(localRect.width) + 8);
        const height = Math.max(26, Math.round(localRect.height) + 6);
        session.container.setXY(Math.round(localRect.x) - 4, Math.round(localRect.y) - 3);
        session.container.setSize(width, height);
        session.background.setXY(0, 0);
        session.background.setSize(width, height);
        session.background.drawRect(1, "#6db8ff", "rgba(24,28,34,0.94)");
        session.input.setXY(4, 3);
        session.input.setSize(Math.max(1, width - 8), Math.max(1, height - 6));
        this.owner.setChildIndex(session.container, this.owner.numChildren - 1);
    }

    private onInlineTextKeyDown(event: Laya.Event): void {
        const session = this.inlineTextSession;
        if (!session || session.closing) return;
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.cancelInlineTextEdit();
        } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            this.commitInlineTextEdit();
        }
    }

    private onInlineTextBlur(): void {
        const session = this.inlineTextSession;
        if (!session || session.closing) return;
        this.commitInlineTextEdit();
    }

    private commitInlineTextEdit(): void {
        const session = this.inlineTextSession;
        if (!session || session.closing) return;
        session.closing = true;
        const nextText = session.input.text;
        const nodeId = session.nodeId;
        const initialText = session.initialText;
        this.disposeInlineTextSession(session);
        if (nextText !== initialText) {
            void this.extraHandlers?.onCommitInlineText?.(nodeId, nextText);
        }
    }

    private disposeInlineTextSession(session: RuntimePreviewInlineTextSession): void {
        if (this.inlineTextSession === session) this.inlineTextSession = null;
        session.input.off(Laya.Event.KEY_DOWN, this, this.onInlineTextKeyDown);
        session.input.off(Laya.Event.BLUR, this, this.onInlineTextBlur);
        if (session.container.parent) {
            this.owner.removeChild(session.container, true);
        } else {
            session.container.dispose();
        }
    }

    private createRegularPolygonPoints(
        object: fgui.GGraph,
        properties: GraphEditableProperties,
        distances: number[],
    ): number[] {
        const radius = Math.min(object.width, object.height) / 2;
        return Array.from({ length: Math.max(3, properties.sides) }, (_, index) => {
            const radians = (properties.startAngle + index * 360 / properties.sides) * Math.PI / 180;
            const distance = distances[index] ?? 1;
            return [
                radius + radius * distance * Math.cos(radians),
                radius + radius * distance * Math.sin(radians),
            ];
        }).flat();
    }

    private hideSnapGuides(): void {
        this.snapVerticalGuide.visible = false;
        this.snapHorizontalGuide.visible = false;
    }

    private findPreviewObjectById(nodeId: string): fgui.GObject | null {
        return this.previewObjects.get(nodeId) || null;
    }

    private supportsPivot(node: ProjectSnapshotDisplayNode): boolean {
        return node.type !== "GGroup" && node.type !== "GLoader3D";
    }

    private isNodeInInteractionScope(nodeId: string): boolean {
        return !this.scopedNodeIds || this.scopedNodeIds.has(nodeId);
    }

    private hasActivePreviewOverride(
        componentId: string,
        nodeIds: string[],
        channel: "position" | "size" | "rotation",
    ): boolean {
        if (
            this.previewTransitionOverridesComponentId === componentId
            && this.previewTransitionOverrides
            && nodeIds.some((id) => this.previewTransitionOverrides?.has(id))
        ) {
            return true;
        }
        if (this.previewGearOverridesComponentId === componentId && this.previewLockedGearOverrides) {
            return nodeIds.some((id) => {
                const ov = this.previewLockedGearOverrides?.get(id);
                if (!ov) return false;
                if (channel === "position") return ov.x !== undefined || ov.y !== undefined;
                if (channel === "size") return ov.width !== undefined || ov.height !== undefined || ov.scaleX !== undefined || ov.scaleY !== undefined;
                return ov.rotation !== undefined;
            });
        }
        return false;
    }

    private snapshotComponentSolverNodes(component: ProjectSnapshotComponent): GroupSolverNode[] {
        return component.children.map((node) => {
            const previewObj = this.findPreviewObjectById(node.id);
            const effectiveWidth = node.width > 0
                ? node.width
                : Math.max(0, Math.round(Number(previewObj?.width || 0)));
            const effectiveHeight = node.height > 0
                ? node.height
                : Math.max(0, Math.round(Number(previewObj?.height || 0)));
            return {
                id: node.id,
                type: node.type,
                group: node.group || "",
                x: node.x,
                y: node.y,
                width: effectiveWidth,
                height: effectiveHeight,
                pivotX: node.pivotX,
                pivotY: node.pivotY,
                pivotAsAnchor: node.pivotAsAnchor,
                rotation: node.rotation,
                visible: node.visible,
                minSize: { width: node.minSize.width, height: node.minSize.height },
                maxSize: { width: node.maxSize.width, height: node.maxSize.height },
                ...(node.groupProperties ? { groupProperties: { ...node.groupProperties } } : {}),
            };
        });
    }

    private capturePreviewObjectSnapshots(
        component: ProjectSnapshotComponent,
    ): Map<string, RuntimePreviewObjectSnapshot> {
        const snapshots = new Map<string, RuntimePreviewObjectSnapshot>();
        for (const child of component.children) {
            const object = this.findPreviewObjectById(child.id);
            if (!object) continue;
            snapshots.set(child.id, {
                object,
                x: object.x,
                y: object.y,
                width: object.width,
                height: object.height,
                rotation: object.rotation,
            });
        }
        return snapshots;
    }

    private applySolverPatchesToPreview(
        startStates: ReadonlyMap<string, RuntimePreviewObjectSnapshot>,
        appliedNodeIds: Set<string>,
        patches: readonly GroupSolverNodePatch[],
    ): void {
        const nextIds = new Set(patches.map((patch) => patch.nodeId));
        for (const prevId of appliedNodeIds) {
            if (nextIds.has(prevId)) continue;
            const snapshot = startStates.get(prevId);
            if (snapshot && this.previewObjects.get(prevId) === snapshot.object) {
                snapshot.object.setXY(snapshot.x, snapshot.y);
                if (snapshot.width > 0 && snapshot.height > 0) {
                    snapshot.object.setSize(snapshot.width, snapshot.height, true);
                }
                snapshot.object.rotation = snapshot.rotation;
            }
        }
        appliedNodeIds.clear();
        for (const patch of patches) {
            const snapshot = startStates.get(patch.nodeId);
            if (!snapshot || this.previewObjects.get(patch.nodeId) !== snapshot.object) continue;
            const nextX = patch.x !== undefined ? patch.x : snapshot.x;
            const nextY = patch.y !== undefined ? patch.y : snapshot.y;
            const nextW = patch.width !== undefined ? patch.width : snapshot.width;
            const nextH = patch.height !== undefined ? patch.height : snapshot.height;
            const nextRot = patch.rotation !== undefined ? patch.rotation : snapshot.rotation;
            snapshot.object.setXY(nextX, nextY);
            if (nextW > 0 && nextH > 0 && (nextW !== snapshot.object.width || nextH !== snapshot.object.height)) {
                snapshot.object.setSize(nextW, nextH, true);
            }
            if (snapshot.object.rotation !== nextRot) {
                snapshot.object.rotation = nextRot;
            }
            appliedNodeIds.add(patch.nodeId);
        }
    }

    private restorePreviewObjectSnapshots(
        startStates: ReadonlyMap<string, RuntimePreviewObjectSnapshot>,
        appliedNodeIds: Iterable<string>,
    ): void {
        for (const nodeId of appliedNodeIds) {
            const snapshot = startStates.get(nodeId);
            if (!snapshot || this.previewObjects.get(nodeId) !== snapshot.object) continue;
            snapshot.object.setXY(snapshot.x, snapshot.y);
            if (snapshot.width > 0 && snapshot.height > 0) {
                snapshot.object.setSize(snapshot.width, snapshot.height, true);
            }
            snapshot.object.rotation = snapshot.rotation;
        }
    }

    private getNonEmptyGroupIds(nodes: readonly ProjectSnapshotDisplayNode[]): Set<string> {
        const nonEmpty = new Set<string>();
        for (const node of nodes) {
            if (node.group) nonEmpty.add(node.group);
        }
        return nonEmpty;
    }

    private getObjectVisualLocalRect(
        object: fgui.GObject,
        node?: ProjectSnapshotDisplayNode | null,
    ): { x: number; y: number; width: number; height: number } {
        return getFguiVisualLocalRect(object as unknown as FguiObjectLike, {
            nodeHint: node,
            enforceTextMinimum: true,
        }) ?? { x: 0, y: 0, width: 1, height: 1 };
    }

    private isObjectVisibleOnCanvas(object: fgui.GObject | null | undefined): object is fgui.GObject {
        if (!object || !object.visible) return false;
        const candidate = object as fgui.GObject & {
            internalVisible?: boolean;
            internalVisible2?: boolean;
        };
        if (candidate.internalVisible === false || candidate.internalVisible2 === false) return false;
        return true;
    }

    private getObjectGlobalBounds(
        object: fgui.GObject,
        node?: ProjectSnapshotDisplayNode | null,
    ): { x: number; y: number; width: number; height: number } {
        return readFguiObjectGlobalBounds(object as unknown as FguiObjectLike, {
            nodeHint: node,
            enforceTextMinimum: true,
            detachedRoot: this.previewRoot as unknown as FguiObjectLike | null,
            allowDetachedFallback: true,
            ignoreVisibility: true,
        }) ?? { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY, width: 1, height: 1 };
    }

    private buildAlignmentGuideCache(
        nodeById: Map<string, ProjectSnapshotDisplayNode>,
    ): { candidateX: number[]; candidateY: number[] } {
        const candidateX: number[] = [];
        const candidateY: number[] = [];
        if (this.previewRoot) {
            const rootGlobal = this.previewRoot.localToGlobalRect(0, 0, this.previewRoot.width, this.previewRoot.height);
            const rootLocal = this.ownerGlobalToLocalRect(rootGlobal.x, rootGlobal.y, rootGlobal.width, rootGlobal.height);
            candidateX.push(rootLocal.x, rootLocal.x + rootLocal.width / 2, rootLocal.x + rootLocal.width);
            candidateY.push(rootLocal.y, rootLocal.y + rootLocal.height / 2, rootLocal.y + rootLocal.height);
        }
        const excludedGuideIds = new Set(this.selectedNodeIds);
        if (this.projectedComponent) {
            for (const descendantId of collectGroupDescendantIds(
                this.projectedComponent.children,
                this.selectedNodeIds,
            )) {
                excludedGuideIds.add(descendantId);
            }
        }
        for (const [id, object] of this.previewObjects) {
            if (!this.isObjectVisibleOnCanvas(object) || excludedGuideIds.has(id) || !this.isNodeInInteractionScope(id)) continue;
            const global = this.getObjectGlobalBounds(object, nodeById.get(id));
            const local = this.ownerGlobalToLocalRect(global.x, global.y, global.width, global.height);
            candidateX.push(local.x, local.x + local.width / 2, local.x + local.width);
            candidateY.push(local.y, local.y + local.height / 2, local.y + local.height);
        }
        return { candidateX, candidateY };
    }

    private resolveAlignmentGuides(
        localRect: { x: number; y: number; width: number; height: number },
        nodeById: Map<string, ProjectSnapshotDisplayNode>,
    ): { verticalX: number | null; horizontalY: number | null } {
        const threshold = 4;
        const activeX = [localRect.x, localRect.x + localRect.width / 2, localRect.x + localRect.width];
        const activeY = [localRect.y, localRect.y + localRect.height / 2, localRect.y + localRect.height];
        const { candidateX, candidateY } = this.alignmentGuideCache ?? (
            this.alignmentGuideCache = this.buildAlignmentGuideCache(nodeById)
        );
        let verticalX: number | null = null;
        let bestDx = threshold + 0.01;
        for (const ax of activeX) {
            for (const cx of candidateX) {
                const dist = Math.abs(ax - cx);
                if (dist < bestDx) {
                    bestDx = dist;
                    verticalX = cx;
                }
            }
        }
        let horizontalY: number | null = null;
        let bestDy = threshold + 0.01;
        for (const ay of activeY) {
            for (const cy of candidateY) {
                const dist = Math.abs(ay - cy);
                if (dist < bestDy) {
                    bestDy = dist;
                    horizontalY = cy;
                }
            }
        }
        if (this.snapEnabled) {
            const resizeHandle = this.resizeState?.handle || "";
            if (verticalX === null) {
                verticalX = this.resizeState
                    ? (resizeHandle.includes("w") ? localRect.x : localRect.x + localRect.width)
                    : localRect.x;
            }
            if (horizontalY === null) {
                horizontalY = this.resizeState
                    ? (resizeHandle.includes("n") ? localRect.y : localRect.y + localRect.height)
                    : localRect.y;
            }
        }
        return { verticalX, horizontalY };
    }

    private findPreviewNodeAt(
        component: ProjectSnapshotComponent,
        stageX: number,
        stageY: number,
    ): ProjectSnapshotDisplayNode | null {
        const root = this.previewRoot;
        if (!root) return null;
        const nodeById = new Map(component.children.map((child) => [child.id, child]));
        const nonEmptyGroupIds = this.getNonEmptyGroupIds(component.children);
        const orderedIds = this.activeGroupPath.length > 0
            ? getDesktopGroupOrderedNodeIds(component.children, this.activeGroupPath)
            : component.children.map((child) => child.id);
        const rootPoint = root.globalToLocal(stageX, stageY);
        for (let index = orderedIds.length - 1; index >= 0; index -= 1) {
            const node = nodeById.get(orderedIds[index]);
            if (!node) continue;
            const object = this.previewObjects.get(node.id);
            if (!this.isObjectVisibleOnCanvas(object)) continue;
            if (isGroupSolverNode(node)) {
                const isEmptyGroup = !nonEmptyGroupIds.has(node.id);
                const isSelectedCurrentScopeGroup = !this.objectPickMode
                    && this.selectedNodeIds.has(node.id)
                    && (node.group || "") === this.activeGroupId;
                if (!isEmptyGroup && !isSelectedCurrentScopeGroup) continue;
                const width = Math.max(1, object.width || node.width || 0);
                const height = Math.max(1, object.height || node.height || 0);
                if (
                    rootPoint.x >= object.x
                    && rootPoint.y >= object.y
                    && rootPoint.x <= object.x + width
                    && rootPoint.y <= object.y + height
                ) {
                    const resolvedId = this.objectPickMode
                        ? node.id
                        : resolveGroupNodeHitTarget(component.children, node.id, this.activeGroupId);
                    if (!resolvedId) continue;
                    const resolvedNode = nodeById.get(resolvedId);
                    if (!resolvedNode || resolvedNode.locked || !this.isNodeInInteractionScope(resolvedNode.id)) {
                        continue;
                    }
                    return resolvedNode;
                }
                continue;
            }
            if (!object.displayObject?.parent) continue;

            const point = object.globalToLocal(stageX, stageY);
            const visual = this.getObjectVisualLocalRect(object, node);
            if (
                point.x >= visual.x
                && point.y >= visual.y
                && point.x <= visual.x + visual.width
                && point.y <= visual.y + visual.height
            ) {
                const resolvedId = this.objectPickMode
                    ? node.id
                    : resolveGroupNodeHitTarget(component.children, node.id, this.activeGroupId);
                if (!resolvedId) continue;
                const resolvedNode = nodeById.get(resolvedId);
                if (!resolvedNode || resolvedNode.locked || !this.isNodeInInteractionScope(resolvedNode.id)) {
                    continue;
                }
                return resolvedNode;
            }
        }

        return null;
    }

    private setPlaceholderVisible(visible: boolean): void {
        if (this.placeholder) {
            this.placeholder.visible = visible;
        }
    }

    private configureOwnerScrollPane(): void {
        const scrollPane = this.owner.scrollPane;
        if (!scrollPane) return;
        scrollPane.mouseWheelEnabled = false;
        scrollPane.touchEffect = false;
        scrollPane.bouncebackEffect = false;
        scrollPane.cancelDragging?.();
        const internals = scrollPane as unknown as {
            _inertiaDisabled?: boolean;
            _hzScrollBar?: fgui.GObject | null;
            _vtScrollBar?: fgui.GObject | null;
        };
        internals._inertiaDisabled = true;
        if (internals._hzScrollBar) {
            internals._hzScrollBar.displayObject?.removeSelf?.();
            internals._hzScrollBar.dispose?.();
            internals._hzScrollBar = null;
        }
        if (internals._vtScrollBar) {
            internals._vtScrollBar.displayObject?.removeSelf?.();
            internals._vtScrollBar.dispose?.();
            internals._vtScrollBar = null;
        }
        scrollPane.onOwnerSizeChanged?.();
        scrollPane.setPosX?.(0, false);
        scrollPane.setPosY?.(0, false);
        const mutablePane = scrollPane as unknown as {
            setContentSize?: (width: number, height: number) => void;
        };
        if (typeof mutablePane.setContentSize === "function" && !this.restoreOwnerScrollPaneContentSize) {
            const hadOwn = Object.prototype.hasOwnProperty.call(mutablePane, "setContentSize");
            const origSetContentSize = mutablePane.setContentSize;
            mutablePane.setContentSize = () => {};
            this.restoreOwnerScrollPaneContentSize = () => {
                if (hadOwn) mutablePane.setContentSize = origSetContentSize;
                else delete mutablePane.setContentSize;
            };
        }
    }

    private disableAuthoringRuntimeBehaviors(root: fgui.GComponent): void {
        root.relations?.clearAll?.();
        if (root.tooltips) root.tooltips = "";
        this.stripRuntimeInteractionListeners(root);
        this.disableAuthoringScrollPane(root.scrollPane);
        const rootContainer = (root as unknown as { _container?: Laya.Sprite | null })._container;
        if (rootContainer && rootContainer !== root.displayObject) {
            rootContainer.mouseEnabled = false;
            rootContainer.mouseThrough = true;
        }
        const children: fgui.GObject[] = [];
        for (let index = 0; index < root.numChildren; index += 1) {
            children.push(root.getChildAt(index));
        }
        // Pass 1: detach display gears and clear runtime GGroup links/timers across all children.
        for (const child of children) {
            this.disableAuthoringChildRuntimeBehaviors(child);
        }
        // Pass 2: ensure children previously unmounted or hidden by a GGroup's gearDisplay/visible
        // during UIPackage.createObject are mounted on root._container with synchronized displayObject.visible.
        const rootInternals = root as unknown as {
            childStateChanged?: (child: fgui.GObject) => void;
        };
        for (const child of children) {
            if (typeof fgui.GGroup === "function" && child instanceof fgui.GGroup) continue;
            const childInternals = child as unknown as {
                _internalVisible?: boolean;
                handleVisibleChanged?: () => void;
            };
            childInternals._internalVisible = true;
            rootInternals.childStateChanged?.(child);
            childInternals.handleVisibleChanged?.();
        }
        // Pass 3: guarantee no child sprite inside root.displayObject (including ScrollPane masks/scrollbars)
        // can intercept hover/click/wheel events on the authoring canvas.
        const rootDisplay = root.displayObject;
        if (rootDisplay) {
            for (let index = 0; index < rootDisplay.numChildren; index += 1) {
                this.disableAuthoringSpriteSubtree(rootDisplay.getChildAt(index));
            }
        }
    }

    private disableAuthoringChildRuntimeBehaviors(object: fgui.GObject): void {
        object.relations?.clearAll?.();
        const gears = (object as unknown as {
            _gears?: Array<{ controller: fgui.Controller | null } | null>;
            checkGearDisplay?: () => void;
        })._gears;
        if (Array.isArray(gears)) {
            let detachedDisplayGear = false;
            for (const index of [0, 8]) {
                const gear = gears[index];
                if (gear && gear.controller) {
                    gear.controller = null;
                    detachedDisplayGear = true;
                }
            }
            if (detachedDisplayGear) {
                (object as unknown as { checkGearDisplay?: () => void }).checkGearDisplay?.();
            }
        }
        // Detach FairyGUI runtime GGroup links & pending layout timers on the authoring canvas:
        // GroupLayoutSolver + UAM snapshot is the single source of truth for group geometry/layout.
        (object as unknown as { _group?: fgui.GGroup | null })._group = null;
        if (typeof fgui.GGroup === "function" && object instanceof fgui.GGroup) {
            const groupInternals = object as unknown as {
                _boundsChanged?: boolean;
                _layout?: number;
                ensureBoundsCorrect?: () => void;
            };
            if (typeof Laya !== "undefined" && typeof groupInternals.ensureBoundsCorrect === "function") {
                Laya.timer?.clear?.(object, groupInternals.ensureBoundsCorrect);
            }
            groupInternals._boundsChanged = false;
            groupInternals._layout = 0;
        }
        this.disableAuthoringSubtreeInteraction(object);
    }

    private disableAuthoringScrollPane(scrollPane: fgui.ScrollPane | null | undefined): void {
        if (!scrollPane) return;
        scrollPane.touchEffect = false;
        scrollPane.bouncebackEffect = false;
        scrollPane.mouseWheelEnabled = false;
        const paneInternals = scrollPane as unknown as {
            _maskContainer?: Laya.Sprite | null;
            _hzScrollBar?: fgui.GObject | null;
            _vtScrollBar?: fgui.GObject | null;
        };
        if (paneInternals._maskContainer) {
            paneInternals._maskContainer.mouseEnabled = false;
            paneInternals._maskContainer.mouseThrough = true;
        }
        if (paneInternals._hzScrollBar) this.disableAuthoringSubtreeInteraction(paneInternals._hzScrollBar);
        if (paneInternals._vtScrollBar) this.disableAuthoringSubtreeInteraction(paneInternals._vtScrollBar);
    }

    private stripRuntimeInteractionListeners(object: fgui.GObject): void {
        const display = object.displayObject;
        if (!display || typeof Laya === "undefined" || !Laya.Event) return;
        const events = [
            Laya.Event.ROLL_OVER,
            Laya.Event.ROLL_OUT,
            Laya.Event.MOUSE_OVER,
            Laya.Event.MOUSE_OUT,
            Laya.Event.MOUSE_DOWN,
            Laya.Event.MOUSE_UP,
            Laya.Event.CLICK,
            Laya.Event.DOUBLE_CLICK,
            Laya.Event.RIGHT_MOUSE_DOWN,
            Laya.Event.RIGHT_MOUSE_UP,
            Laya.Event.RIGHT_CLICK,
            Laya.Event.MOUSE_WHEEL,
        ];
        for (const eventName of events) {
            if (eventName) display.offAll?.(eventName);
        }
    }

    private disableAuthoringSpriteSubtree(node: Laya.Node | null | undefined): void {
        if (!node) return;
        const sprite = node as Laya.Sprite & {
            editable?: boolean;
            offAll?: (type?: string) => void;
        };
        if ("mouseEnabled" in sprite) sprite.mouseEnabled = false;
        if ("mouseThrough" in sprite) sprite.mouseThrough = true;
        if (typeof Laya !== "undefined" && typeof Laya.Input === "function" && sprite instanceof Laya.Input) {
            sprite.editable = false;
        }
        if (typeof Laya !== "undefined" && Laya.Event && typeof sprite.offAll === "function") {
            const events = [
                Laya.Event.ROLL_OVER,
                Laya.Event.ROLL_OUT,
                Laya.Event.MOUSE_OVER,
                Laya.Event.MOUSE_OUT,
                Laya.Event.MOUSE_DOWN,
                Laya.Event.MOUSE_UP,
                Laya.Event.CLICK,
                Laya.Event.DOUBLE_CLICK,
                Laya.Event.RIGHT_MOUSE_DOWN,
                Laya.Event.RIGHT_MOUSE_UP,
                Laya.Event.RIGHT_CLICK,
                Laya.Event.MOUSE_WHEEL,
            ];
            for (const eventName of events) {
                if (eventName) sprite.offAll(eventName);
            }
        }
        for (let index = 0; index < node.numChildren; index += 1) {
            this.disableAuthoringSpriteSubtree(node.getChildAt(index));
        }
    }

    private disableAuthoringSubtreeInteraction(object: fgui.GObject): void {
        object.touchable = false;
        if (object.tooltips) object.tooltips = "";
        this.stripRuntimeInteractionListeners(object);
        if (typeof fgui.GButton === "function" && object instanceof fgui.GButton) {
            const buttonInternals = object as unknown as {
                _over?: boolean;
                _down?: boolean;
            };
            buttonInternals._over = false;
            buttonInternals._down = false;
        }
        const com = object.asCom;
        if (com) {
            this.disableAuthoringScrollPane(com.scrollPane);
            const container = (com as unknown as { _container?: Laya.Sprite | null })._container;
            if (container) {
                container.mouseEnabled = false;
                container.mouseThrough = true;
            }
            for (let index = 0; index < com.numChildren; index += 1) {
                this.disableAuthoringSubtreeInteraction(com.getChildAt(index));
            }
        }
        if (typeof fgui.GLoader === "function" && object instanceof fgui.GLoader) {
            const loadedContent = (object as unknown as { _content2?: fgui.GObject | null })._content2;
            if (loadedContent) this.disableAuthoringSubtreeInteraction(loadedContent);
        }
        this.disableAuthoringSpriteSubtree(object.displayObject);
    }

    private ensureBaseLayerOrder(root: fgui.GComponent): void {
        if (this.owner.getChildIndex(this.canvasBackground) !== 0) {
            this.owner.setChildIndex(this.canvasBackground, 0);
        }
        if (this.owner.getChildIndex(this.componentCanvasBackground) !== 1) {
            this.owner.setChildIndex(this.componentCanvasBackground, 1);
        }
        if (root.parent === this.owner && this.owner.getChildIndex(root) !== 2) {
            this.owner.setChildIndex(root, 2);
        }
    }

    private ownerGlobalToLocal(stageX: number, stageY: number): { x: number; y: number } {
        const local = this.owner.globalToLocal(stageX, stageY);
        const scrollPane = this.owner.scrollPane;
        return {
            x: local.x + (scrollPane ? scrollPane.posX : 0),
            y: local.y + (scrollPane ? scrollPane.posY : 0),
        };
    }

    private ownerGlobalToLocalRect(
        stageX: number,
        stageY: number,
        width: number,
        height: number,
    ): { x: number; y: number; width: number; height: number } {
        const local = this.owner.globalToLocalRect(stageX, stageY, width, height);
        const scrollPane = this.owner.scrollPane;
        return {
            x: local.x + (scrollPane ? scrollPane.posX : 0),
            y: local.y + (scrollPane ? scrollPane.posY : 0),
            width: local.width,
            height: local.height,
        };
    }

    private getProjectedNodeById(): Map<string, ProjectSnapshotDisplayNode> {
        const component = this.projectedComponent;
        if (this.projectedNodeMapSource !== component) {
            this.projectedNodeMapSource = component;
            this.projectedNodeById.clear();
            if (component) {
                for (const child of component.children) {
                    this.projectedNodeById.set(child.id, child);
                }
            }
        }
        return this.projectedNodeById;
    }

    private layoutBackground(): void {
        const viewportWidth = Math.max(1, this.viewport.width);
        const viewportHeight = Math.max(1, this.viewport.height);
        const viewportX = this.viewport === this.owner ? 0 : this.viewport.x;
        const viewportY = this.viewport === this.owner ? 0 : this.viewport.y;

        this.canvasBackground.setXY(viewportX, viewportY);
        const signature = `${viewportWidth}|${viewportHeight}|${this.canvasSettings.backgroundColor}`;
        if (signature !== this.canvasBackgroundSignature) {
            this.canvasBackgroundSignature = signature;
            this.canvasBackground.setSize(viewportWidth, viewportHeight);
            this.canvasBackground.drawRect(0, "#000000", this.canvasSettings.backgroundColor);
        }
        if (this.owner.getChildIndex(this.canvasBackground) !== 0) {
            this.owner.setChildIndex(this.canvasBackground, 0);
        }
    }

    private layoutComponentCanvas(x: number, y: number, width: number, height: number, scale: number): void {
        const componentColor = this.projectedComponent?.bgColorEnabled
            && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(this.projectedComponent.bgColor || "")
            ? fairyGuiColorToRuntimeColor(this.projectedComponent.bgColor, this.canvasSettings.canvasColor)
            : this.canvasSettings.canvasColor;
        const sameColor = componentColor === this.canvasSettings.backgroundColor;
        if (sameColor && !this.canvasSettings.showGrid && !this.canvasSettings.componentEdge) {
            this.componentCanvasBackground.visible = false;
            this.componentCanvasGraphicsSignature = "hidden";
            return;
        }

        const roundedX = Math.round(x);
        const roundedY = Math.round(y);
        const roundedWidth = Math.max(1, Math.round(width));
        const roundedHeight = Math.max(1, Math.round(height));
        this.componentCanvasBackground.visible = true;
        this.componentCanvasBackground.setXY(roundedX, roundedY);

        const signature = `${roundedWidth}|${roundedHeight}|${scale}|${componentColor}|${this.canvasSettings.showGrid ? 1 : 0}|${this.canvasSettings.gridSize}|${this.canvasSettings.gridBrightness}|${this.canvasSettings.componentEdge ? 1 : 0}`;
        if (signature === this.componentCanvasGraphicsSignature) return;
        this.componentCanvasGraphicsSignature = signature;

        this.componentCanvasBackground.setSize(roundedWidth, roundedHeight);
        this.componentCanvasBackground.drawRect(0, "#000000", componentColor);
        const graphics = (this.componentCanvasBackground.displayObject as Laya.Sprite).graphics;
        if (this.canvasSettings.showGrid) {
            const step = Math.max(2, this.canvasSettings.gridSize * scale);
            const shade = Math.round(255 * this.canvasSettings.gridBrightness / 100)
                .toString(16).padStart(2, "0");
            const color = `#${shade}${shade}${shade}`;
            const segments: number[] = [];
            for (let gridX = step; gridX < roundedWidth; gridX += step) {
                const gx = Math.round(gridX);
                segments.push(gx, 0, gx + 1, roundedHeight);
            }
            for (let gridY = step; gridY < roundedHeight; gridY += step) {
                const gy = Math.round(gridY);
                segments.push(0, gy, roundedWidth, gy + 1);
            }
            this.appendBatchedLineQuads(graphics, segments, color);
        }
        if (this.canvasSettings.componentEdge) {
            const segment = 5;
            const segments: number[] = [];
            for (let offset = 0; offset < roundedWidth; offset += segment * 2) {
                const end = Math.min(roundedWidth, offset + segment);
                segments.push(offset, 0, end, 1);
                segments.push(offset, roundedHeight - 1, end, roundedHeight);
            }
            for (let offset = 0; offset < roundedHeight; offset += segment * 2) {
                const end = Math.min(roundedHeight, offset + segment);
                segments.push(0, offset, 1, end);
                segments.push(roundedWidth - 1, offset, roundedWidth, end);
            }
            this.appendBatchedLineQuads(graphics, segments, "#d8d8d8");
        }
    }

    private appendBatchedLineQuads(graphics: Laya.Graphics, rects: number[], color: string): void {
        const quadCount = rects.length >> 2;
        if (quadCount <= 0) return;
        const drawTriangles = (graphics as unknown as {
            drawTriangles?: (
                texture: Laya.Texture | null,
                x: number,
                y: number,
                vertices: Float32Array,
                uvs: Float32Array,
                indices: Uint16Array,
                matrix?: Laya.Matrix | null,
                alpha?: number,
                color?: string | null,
                blendMode?: string | null,
            ) => void;
        }).drawTriangles;
        if (typeof drawTriangles !== "function") {
            for (let i = 0; i < rects.length; i += 4) {
                const x0 = rects[i];
                const y0 = rects[i + 1];
                const x1 = rects[i + 2];
                const y1 = rects[i + 3];
                if (x1 - x0 <= 1) graphics.drawLine(x0, y0, x0, y1, color, 1);
                else graphics.drawLine(x0, y0, x1, y0, color, 1);
            }
            return;
        }
        const MAX_QUADS_PER_BATCH = 16000;
        for (let startQuad = 0; startQuad < quadCount; startQuad += MAX_QUADS_PER_BATCH) {
            const batchQuads = Math.min(MAX_QUADS_PER_BATCH, quadCount - startQuad);
            const vertices = new Float32Array(batchQuads * 8);
            const uvs = new Float32Array(batchQuads * 8);
            const indices = new Uint16Array(batchQuads * 6);
            for (let q = 0; q < batchQuads; q += 1) {
                const src = (startQuad + q) * 4;
                const x0 = rects[src];
                const y0 = rects[src + 1];
                const x1 = rects[src + 2];
                const y1 = rects[src + 3];
                const vOff = q * 8;
                vertices[vOff] = x0;
                vertices[vOff + 1] = y0;
                vertices[vOff + 2] = x1;
                vertices[vOff + 3] = y0;
                vertices[vOff + 4] = x1;
                vertices[vOff + 5] = y1;
                vertices[vOff + 6] = x0;
                vertices[vOff + 7] = y1;
                const baseVert = q * 4;
                const iOff = q * 6;
                indices[iOff] = baseVert;
                indices[iOff + 1] = baseVert + 1;
                indices[iOff + 2] = baseVert + 2;
                indices[iOff + 3] = baseVert;
                indices[iOff + 4] = baseVert + 2;
                indices[iOff + 5] = baseVert + 3;
            }
            drawTriangles.call(graphics, null, 0, 0, vertices, uvs, indices, null, 1, color, null);
        }
    }
}
