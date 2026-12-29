import { getControllerModel } from "../commands/ControllerTransactions";
import type { EditorComponentSelector } from "../model/EditorCommand";
import type { ProjectSnapshotComponent, ProjectSnapshotPackage } from "../model/ProjectSnapshot";
import { sizeButtonToTitle } from "../ui/EditorFormControls";
import {
    createPublishedTestRoot,
    type PublishedTestOverlayBounds,
    type PublishedTestRoot,
} from "./PublishedTestRoot";
import {
    readPublishedTestAdaptationSettings,
    readPublishedTestCommonSettings,
    resolveFairyResourceUrlPackageName,
    resolvePublishedTestViewport,
    type PublishedTestAdaptationSettings,
    type PublishedTestViewportState,
} from "./PublishedTestViewport";
import { setDisplayObjectPixelSnap } from "./DisplayQuality";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
} from "./EditorCursorManager";

const PUBLISHED_TEST_VIEW_STORAGE_KEY = "fairygui-editor-online.test-view.v1";
const PUBLISHED_TEST_DRAG_CURSOR_OWNER = "published-test-drag";
const PUBLISHED_TEST_PAN_CURSOR_OWNER = "published-test-pan-shortcut";

type PublishedTestItemData = {
    kind: "controllerPage";
    controllerName: string;
    pageIndex: number;
};

type PublishedTestControllerModel = {
    alias?: string;
    homePageType?: string;
    pages?: Array<{
        id?: string;
        name?: string;
        remark?: string;
    }>;
};

export type PublishedTestControllerContext = {
    getSelectedPackage(): ProjectSnapshotPackage | null;
    getSelectedComponent(): ProjectSnapshotComponent | null;
    getSelectedComponentSelector(): EditorComponentSelector | null;
    getWorkingProject(): unknown;
    getPreviewControllerIndex?(controllerName: string): number | undefined;
    ensureRuntimePackageLoaded?(packageName: string): Promise<boolean>;
    isDirty(): boolean;
    requiresRuntimePublish(): boolean;
    setToolbarActive(active: boolean): void;
    onZoomChanged?(zoom: number): void;
    requestLayout(): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
};

const TEST_MIN_ZOOM = 0.25;
const TEST_MAX_ZOOM = 16;
const TEST_WHEEL_ZOOM_FACTOR = 1.25;

export class PublishedTestController {
    private readonly container: fgui.GComponent;
    private readonly viewportHost = new fgui.GComponent();
    private readonly viewportFrame = new fgui.GGraph();
    private readonly testRoot: PublishedTestRoot;
    private previewRoot: fgui.GComponent | null = null;
    private boundControllers: fgui.Controller[] = [];
    private readonly controllerPageButtons = new Map<string, fgui.GButton[]>();
    private readonly savedControllerIndices = new Map<string, number>();
    private runToken = 0;
    private runtimeAdaptationSettings: PublishedTestAdaptationSettings | null = null;
    private viewportState: PublishedTestViewportState = {
        adaptation: true,
        deviceName: "",
        orientation: "landscape",
        screenMatch: "",
    };
    private previewOriginalSize = { width: 1, height: 1 };
    private zoomMultiplier = 1;
    private panX = 0;
    private panY = 0;
    private panRafId: number | null = null;
    private pendingPanCommit = false;
    private lastViewportWidth = 1;
    private lastViewportHeight = 1;
    private lastScrollRectWidth = -1;
    private lastScrollRectHeight = -1;
    private restoreContainerScrollPaneContentSize: (() => void) | null = null;
    private panShortcutActive = false;
    private panState: {
        touchId: number;
        startStageX: number;
        startStageY: number;
        startPanX: number;
        startPanY: number;
    } | null = null;
    private active = false;

    constructor(
        private readonly view: fgui.GComponent,
        private readonly context: PublishedTestControllerContext,
    ) {
        this.container = view.getChild("docContainer").asCom;
        this.testRoot = createPublishedTestRoot({
            getOverlayBounds: (allowOutsideViewport) => this.resolveOverlayBounds(allowOutsideViewport),
            isAdaptationEnabled: () => this.viewportState.adaptation,
            getPreviewRoot: () => this.previewRoot,
            onPopupStateChanged: (open) => {
                this.context.setDebugAttribute("data-fairy-editor-test-popup", open ? "open" : "closed");
            },
            onTooltipsStateChanged: (visible) => {
                this.context.setDebugAttribute("data-fairy-editor-test-tooltips", visible ? "visible" : "hidden");
            },
            onUnresolvedTipsRes: (url) => {
                this.context.setStatus(`运行测试提示框资源未能实例化：${url}（请确认该组件所属资源包已发布）。`);
            },
        });
        this.configure();
        this.bind();
    }

    isActive(): boolean {
        return this.active;
    }

    hasAnyPopup(): boolean {
        return this.active && this.testRoot.hasAnyPopup;
    }

    hidePopup(): void {
        this.testRoot.hidePopup();
    }

    getZoom(): number {
        return this.zoomMultiplier;
    }

    setZoom(zoom: number, notify = true): void {
        const next = Math.max(
            TEST_MIN_ZOOM,
            Math.min(TEST_MAX_ZOOM, Math.round((Number.isFinite(zoom) && zoom > 0 ? zoom : 1) * 100) / 100),
        );
        this.zoomMultiplier = next;
        if (next === 1) {
            this.panX = 0;
            this.panY = 0;
        }
        if (this.active) this.layoutPreview();
        this.context.setDebugAttribute("data-fairy-editor-test-zoom", String(this.zoomMultiplier));
        if (notify) this.context.onZoomChanged?.(this.zoomMultiplier);
    }

    adjustZoom(factor: number): void {
        if (!Number.isFinite(factor) || factor <= 0) return;
        this.setZoom(this.zoomMultiplier * factor, true);
    }

    resetView(): void {
        this.panX = 0;
        this.panY = 0;
        this.setZoom(1, true);
    }

    setPanShortcutActive(active: boolean): void {
        this.panShortcutActive = active;
        if (!active && this.panState) {
            this.endPan();
        }
        this.syncCursor();
    }

    playTransition(transitionName: string): boolean {
        const transition = this.previewRoot?.getTransition(transitionName);
        if (!transition) return false;
        transition.play();
        this.context.setDebugAttribute("data-fairy-editor-test-transition", transitionName);
        this.context.setStatus(`已在运行测试中播放动效：${transitionName}。`);
        return true;
    }

    start(preserveControllerIndices = false): void {
        const pkg = this.context.getSelectedPackage();
        const component = this.context.getSelectedComponent();
        if (!pkg || !component) {
            this.context.setStatus("无法启动运行测试：请先打开一个组件。");
            return;
        }
        if (this.context.isDirty()) {
            this.context.setStatus("运行测试已阻止：请先保存并发布当前编辑更改。");
            return;
        }
        if (this.context.requiresRuntimePublish()) {
            this.context.setStatus("运行测试已阻止：请先发布已保存的工作区。");
            return;
        }
        if (!fgui.UIPackage.getByName(pkg.name)) {
            this.context.setStatus(`无法启动运行测试：已发布资源包 ${pkg.name} 尚未加载。`);
            return;
        }

        const created = fgui.UIPackage.createObject(pkg.name, component.name);
        if (!created?.asCom) {
            created?.dispose();
            this.context.setStatus(`无法启动运行测试：${pkg.name}/${component.name} 不是已发布的组件。`);
            return;
        }

        this.clear(preserveControllerIndices);
        const token = ++this.runToken;
        this.previewRoot = created.asCom;
        this.previewRoot.name = "desktopPublishedTestRoot";
        setDisplayObjectPixelSnap(this.previewRoot, false);
        this.previewOriginalSize = {
            width: Math.max(1, this.previewRoot.width),
            height: Math.max(1, this.previewRoot.height),
        };
        this.panX = 0;
        this.panY = 0;
        const workingProject = this.context.getWorkingProject();
        this.runtimeAdaptationSettings = readPublishedTestAdaptationSettings(workingProject);
        const commonSettings = readPublishedTestCommonSettings(workingProject);
        this.testRoot.setTipsRes(commonSettings.tipsRes);
        this.testRoot.bindStage();
        this.syncViewportControls();
        this.testRoot.addChild(this.previewRoot);
        this.viewportHost.visible = true;
        this.active = true;
        this.context.setToolbarActive(true);
        this.populateControllers(preserveControllerIndices);
        this.preloadTipsPackageIfNeeded(workingProject, commonSettings.tipsRes, token);
        this.context.requestLayout();
        this.context.setDebugAttribute("data-fairy-editor-test-mode", "running");
        this.context.setDebugAttribute("data-fairy-editor-test-component", `${pkg.id}/${component.id}`);
        this.context.setDebugAttribute("data-fairy-editor-test-runtime", "published");
        this.context.setDebugAttribute("data-fairy-editor-test-tips-res", commonSettings.tipsRes || "none");
        this.context.setDebugAttribute("data-fairy-editor-test-popup", "closed");
        this.context.setDebugAttribute("data-fairy-editor-test-tooltips", "hidden");
        this.context.setDebugAttribute("data-fairy-editor-test-zoom", String(this.zoomMultiplier));
        this.context.setStatus(`运行测试已启动：${pkg.name}/${component.name}（F5 重载，Ctrl+滚轮缩放，Esc 退出）。`);
    }

    reload(): void {
        this.stop(false, true);
        this.start(true);
    }

    stop(updateStatus = true, preserveControllerIndices = false): void {
        if (!this.active && !this.previewRoot) return;
        this.endPan();
        this.panShortcutActive = false;
        this.syncCursor();
        this.clear(preserveControllerIndices);
        this.active = false;
        this.context.setToolbarActive(false);
        this.context.requestLayout();
        this.context.setDebugAttribute("data-fairy-editor-test-mode", "stopped");
        this.context.setDebugAttribute("data-fairy-editor-test-component", "");
        this.context.setDebugAttribute("data-fairy-editor-test-runtime", "");
        this.context.setDebugAttribute("data-fairy-editor-test-viewport", "");
        this.context.setDebugAttribute("data-fairy-editor-test-controllers", "");
        this.context.setDebugAttribute("data-fairy-editor-test-controller", "");
        this.context.setDebugAttribute("data-fairy-editor-test-tips-res", "");
        this.context.setDebugAttribute("data-fairy-editor-test-popup", "closed");
        this.context.setDebugAttribute("data-fairy-editor-test-tooltips", "hidden");
        this.context.setDebugAttribute("data-fairy-editor-test-zoom", "");
        if (updateStatus) this.context.setStatus("已退出运行测试。");
    }

    layout(): void {
        this.layoutControls();
        this.layoutPreview();
    }

    dispose(): void {
        this.stop(false);
        this.unbind();
        clearEditorCursorOwner(PUBLISHED_TEST_DRAG_CURSOR_OWNER);
        clearEditorCursorOwner(PUBLISHED_TEST_PAN_CURSOR_OWNER);
        this.testRoot.dispose();
        this.restoreContainerScrollPaneContentSize?.();
        this.restoreContainerScrollPaneContentSize = null;
    }

    private configure(): void {
        for (const childName of [
            "adaptation", "device", "screenMatch", "contentScaler", "landscape", "portrait",
        ]) {
            this.view.getChild(childName).visible = true;
        }
        this.view.getChild("n38").visible = false;
        this.view.getChild("n39").visible = false;
        this.viewportHost.name = "desktopPublishedTestViewport";
        this.viewportHost.touchable = true;
        this.viewportFrame.name = "desktopPublishedTestViewportFrame";
        this.viewportFrame.touchable = false;
        this.viewportFrame.drawRect(1, "#606060", "#202020");
        this.viewportHost.addChild(this.viewportFrame);
        setDisplayObjectPixelSnap(this.testRoot, false);
        this.viewportHost.addChild(this.testRoot);
        this.container.addChild(this.viewportHost);
        this.viewportHost.visible = false;
        const containerScrollPane = this.container.scrollPane as unknown as {
            mouseWheelEnabled?: boolean;
            touchEffect?: boolean;
            bouncebackEffect?: boolean;
            setPosX?: (v: number, ani?: boolean) => void;
            setPosY?: (v: number, ani?: boolean) => void;
            setContentSize?: (width: number, height: number) => void;
        } | null;
        if (containerScrollPane) {
            containerScrollPane.mouseWheelEnabled = false;
            containerScrollPane.touchEffect = false;
            containerScrollPane.bouncebackEffect = false;
            containerScrollPane.setPosX?.(0, false);
            containerScrollPane.setPosY?.(0, false);
            if (typeof containerScrollPane.setContentSize === "function" && !this.restoreContainerScrollPaneContentSize) {
                const hadOwn = Object.prototype.hasOwnProperty.call(containerScrollPane, "setContentSize");
                const origSetContentSize = containerScrollPane.setContentSize;
                containerScrollPane.setContentSize = () => {};
                this.restoreContainerScrollPaneContentSize = () => {
                    if (hadOwn) containerScrollPane.setContentSize = origSetContentSize;
                    else delete containerScrollPane.setContentSize;
                };
            }
        }
        const controllerList = this.view.getChild("controllerList").asList;
        controllerList.selectionMode = fgui.ListSelectionMode.None;
        controllerList.layout = fgui.ListLayoutType.FlowHorizontal;
        controllerList.columnGap = 2;
        controllerList.lineGap = 2;
        this.view.getChild("contentScaler").tooltips = "打开项目设置以配置屏幕适配与设计分辨率";
        this.view.getChild("adaptation").tooltips = "启用/关闭屏幕适配缩放";
        this.view.getChild("landscape").tooltips = "横屏方向";
        this.view.getChild("portrait").tooltips = "竖屏方向";
        this.loadViewportState();
    }

    private bind(): void {
        this.view.getChild("controllerList").asList.on(fgui.Events.CLICK_ITEM, this, this.onControllerClick);
        for (const childName of ["adaptation", "device", "screenMatch"]) {
            this.view.getChild(childName).on(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
        }
        this.view.getController("orientation").on(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
        if (typeof Laya !== "undefined" && Laya.stage) {
            Laya.stage.on(Laya.Event.MOUSE_WHEEL, this, this.onStageMouseWheel);
            Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
            Laya.stage.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onStageRightMouseDown);
        }
    }

    private unbind(): void {
        this.endPan();
        this.view.getChild("controllerList").asList.off(fgui.Events.CLICK_ITEM, this, this.onControllerClick);
        for (const childName of ["adaptation", "device", "screenMatch"]) {
            this.view.getChild(childName).off(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
        }
        this.view.getController("orientation").off(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
        if (typeof Laya !== "undefined" && Laya.stage) {
            Laya.stage.off(Laya.Event.MOUSE_WHEEL, this, this.onStageMouseWheel);
            Laya.stage.off(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
            Laya.stage.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onStageRightMouseDown);
        }
    }

    private isPointInsideContainer(stageX: number, stageY: number): boolean {
        if (!this.active || !this.container.displayObject?.displayedInStage) return false;
        let current: fgui.GObject | null = this.container;
        while (current) {
            if (!current.visible) return false;
            current = current.parent;
        }
        const point = this.container.globalToLocal(stageX, stageY);
        return point.x >= 0
            && point.y >= 0
            && point.x <= this.container.width
            && point.y <= this.container.height;
    }

    private onStageMouseWheel(event: Laya.Event): void {
        if (!this.active || !this.previewRoot || fgui.GRoot.inst.hasModalWindow) return;
        if (!this.isPointInsideContainer(event.stageX, event.stageY)) return;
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
        if (!zoomModifier) return;

        event.preventDefault();
        event.stopPropagation();
        const nativeEvent = (event as unknown as { nativeEvent?: Event }).nativeEvent;
        nativeEvent?.preventDefault?.();

        const oldZoom = this.zoomMultiplier;
        const factor = delta < 0 ? TEST_WHEEL_ZOOM_FACTOR : 1 / TEST_WHEEL_ZOOM_FACTOR;
        const nextZoom = Math.max(
            TEST_MIN_ZOOM,
            Math.min(TEST_MAX_ZOOM, Math.round(oldZoom * factor * 100) / 100),
        );
        if (nextZoom === oldZoom) return;

        const cursorLocal = this.container.globalToLocal(event.stageX, event.stageY);
        const centerX = this.container.width / 2;
        const centerY = this.container.height / 2;
        const ratio = nextZoom / oldZoom;
        this.panX = Math.round((cursorLocal.x - centerX) - ((cursorLocal.x - centerX - this.panX) * ratio));
        this.panY = Math.round((cursorLocal.y - centerY) - ((cursorLocal.y - centerY - this.panY) * ratio));
        this.zoomMultiplier = nextZoom;
        this.layoutPreview();
        this.context.setDebugAttribute("data-fairy-editor-test-zoom", String(this.zoomMultiplier));
        this.context.onZoomChanged?.(this.zoomMultiplier);
    }

    private onStageMouseDown(event: Laya.Event): void {
        if (!this.active || !this.previewRoot || fgui.GRoot.inst.hasModalWindow) return;
        if (event.button === 0 && this.panShortcutActive && this.isPointInsideContainer(event.stageX, event.stageY)) {
            this.beginPan(event);
        }
    }

    private onStageRightMouseDown(event: Laya.Event): void {
        if (!this.active || !this.previewRoot || fgui.GRoot.inst.hasModalWindow) return;
        if (event.button === 1 && this.isPointInsideContainer(event.stageX, event.stageY)) {
            this.beginPan(event);
        }
    }

    private beginPan(event: Laya.Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.panState = {
            touchId: event.touchId,
            startStageX: event.stageX,
            startStageY: event.stageY,
            startPanX: this.panX,
            startPanY: this.panY,
        };
        if (typeof Laya !== "undefined" && Laya.stage) {
            Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onStagePanMove);
            Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onStagePanUp);
            Laya.stage.on(Laya.Event.RIGHT_MOUSE_UP, this, this.onStagePanUp);
        }
        this.syncCursor();
    }

    private onStagePanMove(event: Laya.Event): void {
        const pan = this.panState;
        if (!pan || event.touchId !== pan.touchId) return;
        const nextPanX = Math.round(pan.startPanX + (event.stageX - pan.startStageX));
        const nextPanY = Math.round(pan.startPanY + (event.stageY - pan.startStageY));
        if (nextPanX === this.panX && nextPanY === this.panY) return;
        this.panX = nextPanX;
        this.panY = nextPanY;
        this.schedulePanPositionUpdate();
    }

    private onStagePanUp(event: Laya.Event): void {
        if (!this.panState || event.touchId !== this.panState.touchId) return;
        this.flushPendingPanPositionUpdate();
        this.endPan();
    }

    private endPan(): void {
        this.cancelPendingPanFrame();
        if (!this.panState) return;
        this.panState = null;
        if (typeof Laya !== "undefined" && Laya.stage) {
            Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onStagePanMove);
            Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onStagePanUp);
            Laya.stage.off(Laya.Event.RIGHT_MOUSE_UP, this, this.onStagePanUp);
        }
        this.syncCursor();
    }

    private schedulePanPositionUpdate(): void {
        if (typeof requestAnimationFrame === "function") {
            this.pendingPanCommit = true;
            if (this.panRafId === null) {
                this.panRafId = requestAnimationFrame(() => {
                    this.panRafId = null;
                    if (this.active && this.pendingPanCommit) {
                        this.applyPanPosition();
                    }
                });
            }
            return;
        }
        this.applyPanPosition();
    }

    private flushPendingPanPositionUpdate(): void {
        if (!this.pendingPanCommit && this.panRafId === null) return;
        this.cancelPendingPanFrame();
        if (this.active) this.applyPanPosition();
    }

    private cancelPendingPanFrame(): void {
        this.pendingPanCommit = false;
        if (this.panRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.panRafId);
        }
        this.panRafId = null;
    }

    private applyPanPosition(): void {
        this.pendingPanCommit = false;
        if (!this.previewRoot || !this.runtimeAdaptationSettings) return;
        this.viewportHost.setXY(
            Math.floor((this.container.width - this.lastViewportWidth) / 2) + this.panX,
            Math.floor((this.container.height - this.lastViewportHeight) / 2) + this.panY,
        );
    }

    private syncCursor(): void {
        if (this.panState) {
            setEditorCursor("drag", PUBLISHED_TEST_DRAG_CURSOR_OWNER, EDITOR_CURSORS.panActive);
        } else {
            clearEditorCursor("drag", PUBLISHED_TEST_DRAG_CURSOR_OWNER);
        }
        if (this.active && this.panShortcutActive) {
            setEditorCursor("shortcut", PUBLISHED_TEST_PAN_CURSOR_OWNER, EDITOR_CURSORS.panReady);
        } else {
            clearEditorCursor("shortcut", PUBLISHED_TEST_PAN_CURSOR_OWNER);
        }
    }

    private layoutControls(): void {
        const width = this.view.width;
        const landscape = this.view.getChild("landscape");
        const portrait = this.view.getChild("portrait");
        const screenMatch = this.view.getChild("screenMatch");
        const device = this.view.getChild("device");
        this.view.getChild("adaptation").setXY(10, 6);
        this.view.getChild("contentScaler").setXY(64, 6);
        screenMatch.setXY(92, 6);
        screenMatch.setSize(Math.min(142, Math.max(88, Math.floor((width - 176) * 0.45))), 20);
        landscape.setXY(Math.max(294, width - 58), 3);
        portrait.setXY(Math.max(320, width - 32), 3);
        device.setXY(screenMatch.x + screenMatch.width + 8, 6);
        device.setSize(Math.min(197, Math.max(90, landscape.x - device.x - 8)), 20);
        const controllerList = this.view.getChild("controllerList").asList;
        controllerList.setSize(Math.max(1, width - 6), controllerList.height);
        this.layoutControllerList();
    }

    private clear(preserveControllerIndices = false): void {
        this.runToken += 1;
        this.cancelPendingPanFrame();
        this.lastScrollRectWidth = -1;
        this.lastScrollRectHeight = -1;
        this.viewportHost.displayObject.scrollRect = null as unknown as Laya.Rectangle;
        this.unbindPreviewControllers();
        this.controllerPageButtons.clear();
        if (!preserveControllerIndices) {
            this.savedControllerIndices.clear();
        }
        this.testRoot.unbindStage();
        this.testRoot.clearOverlays(true);
        if (this.previewRoot?.parent === this.testRoot) {
            this.testRoot.removeChild(this.previewRoot, true);
        } else {
            this.previewRoot?.dispose();
        }
        this.previewRoot = null;
        this.viewportHost.visible = false;
        this.runtimeAdaptationSettings = null;
        this.view.getChild("controllerList").asList.removeChildrenToPool();
    }

    private unbindPreviewControllers(): void {
        for (const controller of this.boundControllers) {
            controller.off(fgui.Events.STATE_CHANGED, this, this.onPreviewControllerChanged);
        }
        this.boundControllers = [];
    }

    private populateControllers(preserveControllerIndices: boolean): void {
        this.unbindPreviewControllers();
        this.controllerPageButtons.clear();
        const list = this.view.getChild("controllerList").asList;
        list.removeChildrenToPool();
        const root = this.previewRoot;
        if (!root) {
            this.layoutControllerList();
            this.context.setDebugAttribute("data-fairy-editor-test-controllers", "none");
            return;
        }

        const selector = this.context.getSelectedComponentSelector();
        const workingProject = this.context.getWorkingProject();
        const nameItemUrl = fgui.UIPackage.getItemURL("Builder", "ControllerNameItem") || undefined;
        const pageItemUrl = fgui.UIPackage.getItemURL("Builder", "ControllerItem") || undefined;

        for (const controller of root.controllers || []) {
            if (!controller?.name) continue;
            const model = selector
                ? getControllerModel(workingProject, selector, controller.name) as PublishedTestControllerModel | null
                : null;
            const homePageType = model?.homePageType || "default";
            if (homePageType === "default") {
                const preferredIndex = preserveControllerIndices
                    ? this.savedControllerIndices.get(controller.name)
                    : this.context.getPreviewControllerIndex?.(controller.name);
                if (
                    typeof preferredIndex === "number"
                    && Number.isInteger(preferredIndex)
                    && preferredIndex >= 0
                    && preferredIndex < controller.pageCount
                    && preferredIndex !== controller.selectedIndex
                ) {
                    controller.selectedIndex = preferredIndex;
                }
            }
            this.savedControllerIndices.set(controller.name, controller.selectedIndex);

            const alias = typeof model?.alias === "string" ? model.alias.trim() : "";
            const headerTitle = alias ? `${controller.name} - ${alias}` : controller.name;
            const nameItem = list.addItemFromPool(nameItemUrl).asButton;
            sizeButtonToTitle(nameItem, headerTitle);
            nameItem.setSize(nameItem.width, 23);
            nameItem.selected = false;
            nameItem.changeStateOnClick = false;
            nameItem.data = null;
            nameItem.tooltips = headerTitle;

            const modelPages = Array.isArray(model?.pages) ? model.pages : [];
            const pageButtons: fgui.GButton[] = [];
            for (let pageIndex = 0; pageIndex < controller.pageCount; pageIndex += 1) {
                const pageName = controller.getPageName(pageIndex) || modelPages[pageIndex]?.name || "";
                const pageRemark = modelPages[pageIndex]?.remark || "";
                const pageLabel = pageName
                    ? `${pageIndex}:${pageName}`
                    : pageRemark
                        ? `${pageIndex}:${pageRemark}`
                        : String(pageIndex);
                const pageItem = list.addItemFromPool(pageItemUrl).asButton;
                sizeButtonToTitle(pageItem, pageLabel, 34);
                pageItem.setSize(pageItem.width, 23);
                pageItem.changeStateOnClick = false;
                pageItem.selected = pageIndex === controller.selectedIndex;
                pageItem.tooltips = `${headerTitle} · ${pageLabel}`;
                pageItem.data = {
                    kind: "controllerPage",
                    controllerName: controller.name,
                    pageIndex,
                } satisfies PublishedTestItemData;
                pageButtons.push(pageItem);
            }
            this.controllerPageButtons.set(controller.name, pageButtons);
            controller.on(fgui.Events.STATE_CHANGED, this, this.onPreviewControllerChanged);
            this.boundControllers.push(controller);
        }

        this.layoutControllerList();
        list.visible = true;
        this.syncControllersDebugAttribute();
    }

    private layoutControllerList(): void {
        const list = this.view.getChild("controllerList").asList;
        const maxItemWidth = Math.max(48, list.width - 6);
        for (let index = 0; index < list.numChildren; index += 1) {
            const button = list.getChildAt(index).asButton;
            if (button.width > maxItemWidth) {
                button.setSize(maxItemWidth, button.height);
                const title = button.getChild("title")?.asTextField;
                if (title) {
                    title.autoSize = fgui.AutoSizeType.None;
                    title.singleLine = true;
                    title.setSize(Math.max(1, maxItemWidth - title.x - 4), title.height);
                    title.displayObject.overflow = Laya.Text.ELLIPSIS;
                    title.ensureSizeCorrect?.();
                }
            }
        }
        list.resizeToFit(100000, list.initHeight || 25);
        this.view.ensureBoundsCorrect?.();
    }

    private syncControllerPageButtons(controller: fgui.Controller): void {
        const pageButtons = this.controllerPageButtons.get(controller.name);
        if (!pageButtons) return;
        for (let index = 0; index < pageButtons.length; index += 1) {
            pageButtons[index].selected = index === controller.selectedIndex;
        }
    }

    private syncControllersDebugAttribute(): void {
        const summary = this.boundControllers
            .map((controller) => `${controller.name}:${controller.selectedIndex}/${controller.pageCount}`)
            .join("|");
        this.context.setDebugAttribute("data-fairy-editor-test-controllers", summary || "none");
    }

    private onPreviewControllerChanged(controller: fgui.Controller): void {
        if (!this.active || !controller?.name) return;
        this.savedControllerIndices.set(controller.name, controller.selectedIndex);
        this.syncControllerPageButtons(controller);
        this.context.setDebugAttribute("data-fairy-editor-test-controller", `${controller.name}:${controller.selectedIndex}`);
        this.syncControllersDebugAttribute();
    }

    private onControllerClick(itemObject: fgui.GObject): void {
        const data = itemObject.data as PublishedTestItemData | null;
        if (data?.kind !== "controllerPage") return;
        const controller = this.previewRoot?.getController(data.controllerName);
        if (!controller || data.pageIndex < 0 || data.pageIndex >= controller.pageCount) return;
        if (controller.selectedIndex !== data.pageIndex) {
            controller.selectedIndex = data.pageIndex;
        }
        this.savedControllerIndices.set(controller.name, controller.selectedIndex);
        this.syncControllerPageButtons(controller);
        this.context.setDebugAttribute("data-fairy-editor-test-controller", `${controller.name}:${controller.selectedIndex}`);
        this.syncControllersDebugAttribute();
    }

    private preloadTipsPackageIfNeeded(workingProject: unknown, tipsRes: string, token: number): void {
        if (!tipsRes || fgui.UIPackage.getItemByURL(tipsRes)) return;
        const targetPackageName = resolveFairyResourceUrlPackageName(workingProject, tipsRes);
        if (!targetPackageName || fgui.UIPackage.getByName(targetPackageName)) return;
        const ensureLoaded = this.context.ensureRuntimePackageLoaded;
        if (!ensureLoaded) return;
        void ensureLoaded(targetPackageName).catch(() => false).then(() => {
            if (token !== this.runToken || !this.active) return;
        });
    }

    private resolveOverlayBounds(allowOutsideViewport: boolean): PublishedTestOverlayBounds {
        if (!allowOutsideViewport) {
            return {
                minX: 0,
                minY: 0,
                maxX: Math.max(1, this.testRoot.width),
                maxY: Math.max(1, this.testRoot.height),
            };
        }
        const globalRect = this.container.localToGlobalRect(0, 0, this.container.width, this.container.height);
        const localRect = this.testRoot.globalToLocalRect(
            globalRect.x,
            globalRect.y,
            globalRect.width,
            globalRect.height,
        );
        return {
            minX: localRect.x,
            minY: localRect.y,
            maxX: localRect.x + Math.max(1, localRect.width),
            maxY: localRect.y + Math.max(1, localRect.height),
        };
    }

    private layoutPreview(): void {
        this.cancelPendingPanFrame();
        const root = this.previewRoot;
        const settings = this.runtimeAdaptationSettings;
        if (!root || !settings) return;
        const viewport = resolvePublishedTestViewport(
            settings,
            this.viewportState,
            this.previewOriginalSize.width,
            this.previewOriginalSize.height,
        );
        if (root.scaleX !== 1 || root.scaleY !== 1) root.setScale(1, 1);
        if (root.width !== viewport.contentWidth || root.height !== viewport.contentHeight) {
            root.setSize(viewport.contentWidth, viewport.contentHeight);
        }
        root.setXY(viewport.contentX, viewport.contentY);

        const fitScale = Math.min(
            1,
            Math.max(1, this.container.width - 24) / viewport.viewportWidth,
            Math.max(1, this.container.height - 24) / viewport.viewportHeight,
        );
        const renderScale = Math.max(0.1, fitScale * this.zoomMultiplier);
        const viewportWidth = Math.max(1, Math.floor(viewport.viewportWidth * renderScale));
        const viewportHeight = Math.max(1, Math.floor(viewport.viewportHeight * renderScale));
        this.lastViewportWidth = viewportWidth;
        this.lastViewportHeight = viewportHeight;
        this.viewportHost.setSize(viewportWidth, viewportHeight);
        this.viewportHost.setXY(
            Math.floor((this.container.width - viewportWidth) / 2) + this.panX,
            Math.floor((this.container.height - viewportHeight) / 2) + this.panY,
        );
        if (this.viewportState.adaptation) {
            if (viewportWidth !== this.lastScrollRectWidth || viewportHeight !== this.lastScrollRectHeight) {
                this.lastScrollRectWidth = viewportWidth;
                this.lastScrollRectHeight = viewportHeight;
                this.viewportHost.displayObject.scrollRect = new Laya.Rectangle(0, 0, viewportWidth, viewportHeight);
            }
        } else if (this.lastScrollRectWidth !== -1 || this.lastScrollRectHeight !== -1) {
            this.lastScrollRectWidth = -1;
            this.lastScrollRectHeight = -1;
            this.viewportHost.displayObject.scrollRect = null as unknown as Laya.Rectangle;
        }
        this.viewportFrame.setSize(viewportWidth, viewportHeight);
        if (this.testRoot.width !== viewport.viewportWidth || this.testRoot.height !== viewport.viewportHeight) {
            this.testRoot.setSize(viewport.viewportWidth, viewport.viewportHeight);
        }
        if (this.testRoot.scaleX !== renderScale || this.testRoot.scaleY !== renderScale) {
            this.testRoot.setScale(renderScale, renderScale);
        }
        this.testRoot.setXY(0, 0);
        this.context.setDebugAttribute("data-fairy-editor-test-device", viewport.device.name);
        this.context.setDebugAttribute("data-fairy-editor-test-orientation", this.viewportState.orientation);
        this.context.setDebugAttribute("data-fairy-editor-test-screen-match", this.viewportState.screenMatch || "none");
        this.context.setDebugAttribute("data-fairy-editor-test-adaptation", this.viewportState.adaptation ? "on" : "off");
        this.context.setDebugAttribute(
            "data-fairy-editor-test-viewport",
            `${viewport.viewportWidth}x${viewport.viewportHeight}@${viewport.scaleFactor.toFixed(4)}`,
        );
    }

    private onViewportControlChanged(): void {
        if (!this.active) return;
        const screenMatch = this.view.getChild("screenMatch").asComboBox.value;
        this.viewportState = {
            adaptation: this.view.getChild("adaptation").asButton.selected,
            deviceName: this.view.getChild("device").asComboBox.value,
            orientation: this.view.getController("orientation").selectedIndex === 1 ? "portrait" : "landscape",
            screenMatch: screenMatch === "FitSize"
                || screenMatch === "FitHeightAndSetCenter"
                || screenMatch === "FitWidthAndSetMiddle"
                ? screenMatch
                : "",
        };
        this.view.getChild("device").tooltips = this.view.getChild("device").asComboBox.text;
        this.view.getChild("screenMatch").tooltips = this.view.getChild("screenMatch").asComboBox.text;
        this.saveViewportState();
        this.layoutPreview();
        this.context.setStatus(`测试视口：${this.viewportState.deviceName}，${this.viewportState.orientation === "portrait" ? "竖屏" : "横屏"}。`);
    }

    private syncViewportControls(): void {
        const settings = this.runtimeAdaptationSettings;
        if (!settings) return;
        const device = this.view.getChild("device").asComboBox;
        device.items = settings.devices.map((item) => `${item.name} (${item.resolutionX}x${item.resolutionY})`);
        device.values = settings.devices.map((item) => item.name);
        if (!device.values.includes(this.viewportState.deviceName)) this.viewportState.deviceName = device.values[0] || "";
        device.value = this.viewportState.deviceName;
        device.getTextField().displayObject.overflow = Laya.Text.ELLIPSIS;
        device.tooltips = device.text;
        this.view.getChild("adaptation").asButton.selected = this.viewportState.adaptation;
        const screenMatch = this.view.getChild("screenMatch").asComboBox;
        screenMatch.value = this.viewportState.screenMatch;
        screenMatch.getTextField().displayObject.overflow = Laya.Text.ELLIPSIS;
        screenMatch.tooltips = screenMatch.text;
        this.view.getController("orientation").setSelectedIndex(this.viewportState.orientation === "portrait" ? 1 : 0);
        this.view.getChild("contentScaler").tooltips = settings.designResolutionX > 0 && settings.designResolutionY > 0
            ? `设计分辨率：${settings.designResolutionX}×${settings.designResolutionY}（点击打开项目设置）`
            : "尚未设置设计分辨率（点击打开项目设置）";
    }

    private loadViewportState(): void {
        try {
            const saved = JSON.parse(localStorage.getItem(PUBLISHED_TEST_VIEW_STORAGE_KEY) || "null") as Partial<PublishedTestViewportState> | null;
            if (!saved) return;
            this.viewportState = {
                adaptation: saved.adaptation !== false,
                deviceName: typeof saved.deviceName === "string" ? saved.deviceName : "",
                orientation: saved.orientation === "portrait" ? "portrait" : "landscape",
                screenMatch: saved.screenMatch === "FitSize"
                    || saved.screenMatch === "FitHeightAndSetCenter"
                    || saved.screenMatch === "FitWidthAndSetMiddle"
                    ? saved.screenMatch
                    : "",
            };
        } catch {
            localStorage.removeItem(PUBLISHED_TEST_VIEW_STORAGE_KEY);
        }
    }

    private saveViewportState(): void {
        localStorage.setItem(PUBLISHED_TEST_VIEW_STORAGE_KEY, JSON.stringify(this.viewportState));
    }
}
