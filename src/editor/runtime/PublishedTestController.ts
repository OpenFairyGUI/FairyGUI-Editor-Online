import { inspectComponent } from "../commands/HighRiskAuthoringTransactions";
import type { EditorComponentSelector } from "../model/EditorCommand";
import type { ProjectSnapshotComponent, ProjectSnapshotPackage } from "../model/ProjectSnapshot";
import {
    disposePopupMenu,
    fitSingleRowButtons,
    sizeButtonToTitle,
} from "../ui/EditorFormControls";
import {
    readPublishedTestAdaptationSettings,
    resolvePublishedTestViewport,
    type PublishedTestAdaptationSettings,
    type PublishedTestViewportState,
} from "./PublishedTestViewport";
import { setDisplayObjectPixelSnap } from "./DisplayQuality";

const PUBLISHED_TEST_VIEW_STORAGE_KEY = "fairygui-editor-online.test-view.v1";

type PublishedTestItemData =
    | { kind: "controller"; name: string; pageCount: number }
    | { kind: "transition"; name: string }
    | { kind: "popup" }
    | { kind: "tooltips" };

export type PublishedTestControllerContext = {
    getSelectedPackage(): ProjectSnapshotPackage | null;
    getSelectedComponent(): ProjectSnapshotComponent | null;
    getSelectedComponentSelector(): EditorComponentSelector | null;
    getWorkingProject(): unknown;
    isDirty(): boolean;
    requiresRuntimePublish(): boolean;
    setToolbarActive(active: boolean): void;
    requestLayout(): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
};

export class PublishedTestController {
    private readonly container: fgui.GComponent;
    private readonly viewportHost = new fgui.GComponent();
    private readonly viewportFrame = new fgui.GGraph();
    private previewRoot: fgui.GComponent | null = null;
    private runtimeAdaptationSettings: PublishedTestAdaptationSettings | null = null;
    private viewportState: PublishedTestViewportState = {
        adaptation: true,
        deviceName: "",
        orientation: "landscape",
        screenMatch: "",
    };
    private previewOriginalSize = { width: 1, height: 1 };
    private zoomMultiplier = 1;
    private debugMenu: fgui.PopupMenu | null = null;
    private tooltipsVisible = false;
    private active = false;

    constructor(
        private readonly view: fgui.GComponent,
        private readonly context: PublishedTestControllerContext,
    ) {
        this.container = view.getChild("docContainer").asCom;
        this.configure();
        this.bind();
    }

    isActive(): boolean {
        return this.active;
    }

    getZoom(): number {
        return this.zoomMultiplier;
    }

    setZoom(zoom: number): void {
        const next = Math.max(0.25, Math.min(8, Number.isFinite(zoom) && zoom > 0 ? zoom : 1));
        this.zoomMultiplier = next;
        if (this.active) this.layoutPreview();
    }

    playTransition(transitionName: string): boolean {
        const transition = this.previewRoot?.getTransition(transitionName);
        if (!transition) return false;
        transition.play();
        this.context.setDebugAttribute("data-fairy-editor-test-transition", transitionName);
        this.context.setStatus(`已在运行测试中播放动效：${transitionName}。`);
        return true;
    }

    start(): void {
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

        this.clear();
        this.previewRoot = created.asCom;
        this.previewRoot.name = "desktopPublishedTestRoot";
        setDisplayObjectPixelSnap(this.previewRoot, false);
        this.previewOriginalSize = {
            width: Math.max(1, this.previewRoot.width),
            height: Math.max(1, this.previewRoot.height),
        };
        this.runtimeAdaptationSettings = readPublishedTestAdaptationSettings(this.context.getWorkingProject());
        this.syncViewportControls();
        this.viewportHost.addChild(this.previewRoot);
        this.viewportHost.visible = true;
        this.active = true;
        this.context.setToolbarActive(true);
        this.populateControllers();
        this.context.requestLayout();
        this.context.setDebugAttribute("data-fairy-editor-test-mode", "running");
        this.context.setDebugAttribute("data-fairy-editor-test-component", `${pkg.id}/${component.id}`);
        this.context.setDebugAttribute("data-fairy-editor-test-runtime", "published");
        this.context.setStatus(`运行测试已启动：${pkg.name}/${component.name}（F5 重载，Esc 退出）。`);
    }

    reload(): void {
        this.stop(false);
        this.start();
    }

    stop(updateStatus = true): void {
        if (!this.active && !this.previewRoot) return;
        this.clear();
        this.active = false;
        this.context.setToolbarActive(false);
        this.context.requestLayout();
        this.context.setDebugAttribute("data-fairy-editor-test-mode", "stopped");
        this.context.setDebugAttribute("data-fairy-editor-test-component", "");
        this.context.setDebugAttribute("data-fairy-editor-test-runtime", "");
        this.context.setDebugAttribute("data-fairy-editor-test-viewport", "");
        if (updateStatus) this.context.setStatus("已退出运行测试。");
    }

    layout(): void {
        this.layoutControls();
        this.layoutPreview();
    }

    dispose(): void {
        this.stop(false);
        this.unbind();
        this.hideOverlays();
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
        this.container.addChild(this.viewportHost);
        this.viewportHost.visible = false;
        const controllerList = this.view.getChild("controllerList").asList;
        controllerList.selectionMode = fgui.ListSelectionMode.None;
        controllerList.layout = fgui.ListLayoutType.SingleRow;
        controllerList.columnGap = 2;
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
    }

    private unbind(): void {
        this.view.getChild("controllerList").asList.off(fgui.Events.CLICK_ITEM, this, this.onControllerClick);
        for (const childName of ["adaptation", "device", "screenMatch"]) {
            this.view.getChild(childName).off(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
        }
        this.view.getController("orientation").off(fgui.Events.STATE_CHANGED, this, this.onViewportControlChanged);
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
        fitSingleRowButtons(controllerList);
    }

    private clear(): void {
        this.hideOverlays();
        if (this.previewRoot?.parent === this.viewportHost) {
            this.viewportHost.removeChild(this.previewRoot, true);
        } else {
            this.previewRoot?.dispose();
        }
        this.previewRoot = null;
        this.viewportHost.visible = false;
        this.runtimeAdaptationSettings = null;
        this.view.getChild("controllerList").asList.removeChildrenToPool();
    }

    private populateControllers(): void {
        const list = this.view.getChild("controllerList").asList;
        list.removeChildrenToPool();
        const selector = this.context.getSelectedComponentSelector();
        const inspection = selector ? inspectComponent(this.context.getWorkingProject(), selector) : null;
        for (const controller of inspection?.controllers || []) {
            const item = list.addItemFromPool().asButton;
            this.setControllerItemTitle(item, controller.name);
            item.data = {
                kind: "controller",
                name: controller.name,
                pageCount: controller.pageCount,
            } satisfies PublishedTestItemData;
        }
        for (const transition of inspection?.transitions || []) {
            const item = list.addItemFromPool().asButton;
            this.setControllerItemTitle(item, `播放 ${transition.name}`);
            item.data = { kind: "transition", name: transition.name } satisfies PublishedTestItemData;
        }
        const popup = list.addItemFromPool().asButton;
        this.setControllerItemTitle(popup, "弹出菜单");
        popup.data = { kind: "popup" } satisfies PublishedTestItemData;
        const tooltips = list.addItemFromPool().asButton;
        this.setControllerItemTitle(tooltips, "提示框");
        tooltips.data = { kind: "tooltips" } satisfies PublishedTestItemData;
        fitSingleRowButtons(list);
        list.visible = true;
    }

    private setControllerItemTitle(item: fgui.GButton, value: string): void {
        sizeButtonToTitle(item, value);
    }

    private onControllerClick(itemObject: fgui.GObject): void {
        const data = itemObject.data as PublishedTestItemData | null;
        if (data?.kind === "controller") {
            const controller = this.previewRoot?.getController(data.name);
            if (!controller || data.pageCount === 0) return;
            controller.selectedIndex = (controller.selectedIndex + 1) % data.pageCount;
            this.setControllerItemTitle(itemObject.asButton, `${data.name}: 第 ${controller.selectedIndex + 1} 页`);
            fitSingleRowButtons(itemObject.parent.asList);
            this.context.setDebugAttribute("data-fairy-editor-test-controller", `${data.name}:${controller.selectedIndex}`);
            return;
        }
        if (data?.kind === "transition") {
            this.playTransition(data.name);
            return;
        }
        if (data?.kind === "popup") {
            this.showPopup(itemObject);
            return;
        }
        if (data?.kind === "tooltips") this.toggleTooltips(itemObject);
    }

    private layoutPreview(): void {
        const root = this.previewRoot;
        const settings = this.runtimeAdaptationSettings;
        if (!root || !settings) return;
        const viewport = resolvePublishedTestViewport(
            settings,
            this.viewportState,
            this.previewOriginalSize.width,
            this.previewOriginalSize.height,
        );
        root.setScale(1, 1);
        root.setSize(viewport.contentWidth, viewport.contentHeight);
        const fitScale = Math.min(
            1,
            Math.max(1, this.container.width - 24) / viewport.viewportWidth,
            Math.max(1, this.container.height - 24) / viewport.viewportHeight,
        );
        const renderScale = Math.max(0.1, fitScale * this.zoomMultiplier);
        const viewportWidth = Math.max(1, Math.floor(viewport.viewportWidth * renderScale));
        const viewportHeight = Math.max(1, Math.floor(viewport.viewportHeight * renderScale));
        this.viewportHost.setSize(viewportWidth, viewportHeight);
        this.viewportHost.setXY(
            Math.max(0, Math.floor((this.container.width - viewportWidth) / 2)),
            Math.max(0, Math.floor((this.container.height - viewportHeight) / 2)),
        );
        this.viewportHost.displayObject.scrollRect = new Laya.Rectangle(0, 0, viewportWidth, viewportHeight);
        this.viewportFrame.setSize(viewportWidth, viewportHeight);
        root.setScale(renderScale, renderScale);
        root.setXY(
            Math.floor(viewport.contentX * renderScale),
            Math.floor(viewport.contentY * renderScale),
        );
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

    private showPopup(anchor: fgui.GObject): void {
        disposePopupMenu(this.debugMenu);
        const menu = new fgui.PopupMenu();
        menu.addItem(`设备：${this.viewportState.deviceName}`);
        menu.addItem(`方向：${this.viewportState.orientation === "portrait" ? "竖屏" : "横屏"}`);
        menu.addItem(`适配模式：${this.viewportState.screenMatch || "无"}`);
        this.debugMenu = menu;
        menu.show(anchor);
        this.context.setDebugAttribute("data-fairy-editor-test-popup", "open");
        this.context.setStatus("已打开测试弹出菜单，点击空白处关闭。");
    }

    private toggleTooltips(anchor: fgui.GObject): void {
        this.tooltipsVisible = !this.tooltipsVisible;
        if (this.tooltipsVisible) {
            fgui.GRoot.inst.showTooltips(`运行测试提示：${this.viewportState.deviceName}`);
        } else {
            fgui.GRoot.inst.hideTooltips();
        }
        this.setControllerItemTitle(anchor.asButton, this.tooltipsVisible ? "隐藏提示框" : "提示框");
        fitSingleRowButtons(anchor.parent.asList);
        this.context.setDebugAttribute("data-fairy-editor-test-tooltips", this.tooltipsVisible ? "visible" : "hidden");
        this.context.setStatus(this.tooltipsVisible ? "已显示运行测试提示框。" : "已隐藏运行测试提示框。");
    }

    private hideOverlays(): void {
        if (this.debugMenu) {
            fgui.GRoot.inst.hidePopup(this.debugMenu.contentPane);
            this.debugMenu.dispose();
            this.debugMenu = null;
        }
        fgui.GRoot.inst.hideTooltips();
        this.tooltipsVisible = false;
        this.context.setDebugAttribute("data-fairy-editor-test-popup", "closed");
        this.context.setDebugAttribute("data-fairy-editor-test-tooltips", "hidden");
    }
}
