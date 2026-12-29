import { findComponent } from "../commands/AuthoringTransactionSupport";
import {
    createTransitionItemModel,
    getControllerModel,
    getTransitionItemModel,
    getTransitionModel,
    inspectComponent,
    prepareAddController,
    prepareCreateController,
    prepareAddTransition,
    prepareAddTransitionItemModel,
    prepareCreateTransition,
    prepareUpdateTransitionItemModel,
    prepareDuplicateTransitionItem,
    prepareRemoveTransition,
    prepareRemoveTransitionItem,
    prepareRenameController,
    prepareRenameTransition,
    prepareUpdateController,
    prepareUpdateTransitionItemTiming,
    type HighRiskTransactionPreparation,
    type TransitionItemModel,
} from "../commands/HighRiskAuthoringTransactions";
import type { EditorComponentSelector } from "../model/EditorCommand";
import type { ProjectSnapshotComponent } from "../model/ProjectSnapshot";
import {
    evaluateComponentGearsForPreview,
    resolveComponentPreviewControllerPages,
} from "../runtime/AuthoringGearPreview";
import {
    evaluateTransitionAtFrame,
    type TransitionPreviewModelLike,
} from "../runtime/AuthoringTransitionPreview";
import type { RuntimePreviewController } from "../runtime/RuntimePreviewController";
import type {
    BrowserLiveSessionBridge,
    BrowserLiveSessionIdentity,
} from "../services/BrowserLiveSessionBridge";
import type { AuthoringDialogController } from "./AuthoringDialogController";
import {
    disposePopupMenu,
    fitSingleRowButtons,
    setActionEnabled,
    sizeButtonToTitle,
} from "./EditorFormControls";
import {
    TimelinePanelController,
    type TimelineModel,
    type TimelineTimingChange,
    type TimelineTransitionData,
} from "./TimelinePanelController";

type ControllerPanelItemData =
    | { kind: "controller"; name: string; selectedIndex: number; pageCount: number }
    | { kind: "page"; controllerName: string; pageIndex: number; pageId: string; pageLabel: string; pageCount: number }
    | { kind: "edit"; sourceName: string }
    | { kind: "create" }
    | { kind: "addMenu"; sourceName: string };

interface ControllerTimelineAuthoringOptions {
    documentView: fgui.GComponent;
    transitionListView: fgui.GComponent;
    timelineView: fgui.GComponent;
    liveSessionBridge: BrowserLiveSessionBridge;
    runtimePreview: RuntimePreviewController;
    dialogs: AuthoringDialogController;
    isLiveSession: () => boolean;
    getSelectedComponentSelector: () => EditorComponentSelector | null;
    getSelectedComponent: () => ProjectSnapshotComponent | null;
    getSelectedDisplayNodeId: () => string;
    applyPreparation: (
        preparation: HighRiskTransactionPreparation,
        identity?: BrowserLiveSessionIdentity | null,
    ) => Promise<boolean>;
    getTimelineVisible: () => boolean;
    setTimelineVisible: (visible: boolean) => void;
    setConsoleVisible: (visible: boolean) => void;
    getLeftDockVisible: () => boolean;
    setLeftDockVisible: (visible: boolean) => void;
    showTransitionPanel: () => void;
    playTestTransition?: (transitionName: string) => boolean;
    showEditorWorkspace: () => void;
    layout: () => void;
    saveLayout: () => void;
    setStatus: (message: string) => void;
    setDebugAttribute: (name: string, value: string) => void;
    onPreviewGearOverridesApplied?: (hiddenNodeIds: ReadonlySet<string>) => void;
}

export class ControllerTimelineAuthoringController {
    selectedControllerName = "";
    selectedTransitionName = "";

    private readonly panels: { document: fgui.GComponent };
    private readonly transitionListView: fgui.GComponent;
    private readonly liveSessionBridge: BrowserLiveSessionBridge;
    private readonly runtimePreview: RuntimePreviewController;
    private readonly authoringDialogs: AuthoringDialogController;
    private readonly timelinePanel: TimelinePanelController;
    private readonly previewControllerPages = new Map<string, number>();
    private controllerPageMenu: fgui.PopupMenu | null = null;
    private controllerAddMenu: fgui.PopupMenu | null = null;
    private copiedTimelineItem: TransitionItemModel | null = null;
    private testModeActive = false;

    constructor(private readonly options: ControllerTimelineAuthoringOptions) {
        this.panels = { document: options.documentView };
        this.transitionListView = options.transitionListView;
        this.liveSessionBridge = options.liveSessionBridge;
        this.runtimePreview = options.runtimePreview;
        this.authoringDialogs = options.dialogs;
        this.timelinePanel = new TimelinePanelController(options.timelineView, {
            onAdd: () => this.showAddTimelineItemEditor(),
            onEdit: () => this.showSelectedTimelineItemEditor(),
            onRemove: () => void this.removeSelectedTimelineItem(),
            onDuplicate: () => void this.duplicateSelectedTimelineItem(),
            onCopyItem: () => this.copySelectedTimelineItem(),
            onPasteItem: (atFrame) => void this.pasteTimelineItem(atFrame),
            canPasteItem: () => Boolean(this.copiedTimelineItem),
            onEditTransitionProperties: () => this.showSelectedTransitionPropertiesEditor(),
            onSelection: () => this.populateTimeline(),
            onTimingChange: (change) => void this.applyTimelineItemTiming(change),
            onScrubFrame: (frame) => this.applyTimelineScrubPreview(frame),
            setDebugAttribute: options.setDebugAttribute,
            setStatus: options.setStatus,
        });
        options.documentView.getChild("editingTransBar").onClick(this, this.onEditingTransitionBarClick);
        this.transitionListView.getChild("list").on(
            fgui.Events.CLICK_ITEM,
            this,
            this.onTransitionListItemClick,
        );
        this.transitionListView.getChild("add").onClick(this, this.createTransitionFromList);
        this.transitionListView.getChild("rename").onClick(this, this.renameTransitionFromList);
        this.transitionListView.getChild("duplicate").onClick(this, this.duplicateTransitionFromList);
        this.transitionListView.getChild("delete").onClick(this, this.removeTransitionFromList);
    }

    dispose(): void {
        disposePopupMenu(this.controllerPageMenu);
        this.controllerPageMenu = null;
        disposePopupMenu(this.controllerAddMenu);
        this.controllerAddMenu = null;
        this.previewControllerPages.clear();
        this.timelinePanel.dispose();
        this.options.documentView.getChild("editingTransBar").offClick(this, this.onEditingTransitionBarClick);
        const transitionList = this.transitionListView.getChild("list").asList;
        transitionList.off(
            fgui.Events.CLICK_ITEM,
            this,
            this.onTransitionListItemClick,
        );
        this.transitionListView.getChild("add").offClick(this, this.createTransitionFromList);
        this.transitionListView.getChild("rename").offClick(this, this.renameTransitionFromList);
        this.transitionListView.getChild("duplicate").offClick(this, this.duplicateTransitionFromList);
        this.transitionListView.getChild("delete").offClick(this, this.removeTransitionFromList);
        transitionList.removeChildrenToPool();
        transitionList.itemPool.clear();
        const controllerList = this.options.documentView.getChild("controllerPanel").asCom.getChild("list").asList;
        controllerList.removeChildrenToPool();
        controllerList.itemPool.clear();
    }
    getSelectedTimelineItemIndex(): number { return this.timelinePanel.getSelectedItemIndex(); }
    setSelectedTimelineItemIndex(index: number): void { this.timelinePanel.setSelectedItemIndex(index); }
    setKeyboardActive(active: boolean): void { this.timelinePanel.setKeyboardActive(active); }
    getPreviewControllerIndex(controllerName: string): number | undefined {
        const selector = this.getSelectedComponentSelector();
        const previewKey = selector
            ? `${selector.packageId}/${selector.componentResourceId}:${controllerName}`
            : controllerName;
        return this.previewControllerPages.get(previewKey);
    }
    toggleTimelinePlayback(): boolean {
        return this.timelinePanel.togglePlay();
    }
    pasteTimelineItemAtPlayhead(): Promise<void> {
        return this.pasteTimelineItem(this.timelinePanel.getCurrentFrame());
    }
    renameSelectedTransition(): Promise<void> {
        return this.renameTransitionFromList();
    }
    removeSelectedTransition(): void {
        this.removeTransitionFromList();
    }
    isTimelineRecording(): boolean {
        return this.timelineVisible && this.timelinePanel.isRecording();
    }
    async recordCanvasKeyframe(
        kind: "position" | "size" | "rotation",
        nodeId: string,
        values: string[],
    ): Promise<boolean> {
        if (!this.isTimelineRecording() || !nodeId) return false;
        const selector = this.getSelectedComponentSelector();
        if (!selector || !this.selectedTransitionName) return false;
        const project = this.liveSessionBridge.getWorkingProject();
        const transition = getTransitionModel(project, selector, this.selectedTransitionName) as {
            items?: TransitionItemModel[];
        } | null;
        if (!transition?.items) return false;
        const actionType = kind === "position" ? 0 : kind === "size" ? 1 : 5;
        const frame = this.timelinePanel.getCurrentFrame();
        const existingIndex = transition.items.findIndex((item) => (
            item.targetNodeId === nodeId && item.actionType === actionType && item.time === frame
        ));
        if (existingIndex >= 0) {
            const updated: TransitionItemModel = {
                ...transition.items[existingIndex],
                startValue: values,
            };
            const ok = await this.applyAuthoringPreparation(
                prepareUpdateTransitionItemModel(project, selector, this.selectedTransitionName, existingIndex, updated),
            );
            if (ok) {
                this.timelinePanel.setSelectedItemIndex(existingIndex);
                this.populateTimeline();
                this.setStatus(`已更新录制关键帧（帧 ${frame}）。`);
            }
            return ok;
        }
        const created = createTransitionItemModel(actionType, nodeId, frame);
        created.startValue = values;
        const ok = await this.applyAuthoringPreparation(
            prepareAddTransitionItemModel(project, selector, this.selectedTransitionName, created),
        );
        if (ok) {
            this.timelinePanel.setSelectedItemIndex(transition.items.length);
            this.populateTimeline();
            this.setStatus(`已在帧 ${frame} 录制关键帧。`);
        }
        return ok;
    }
    isPlaying(): boolean {
        return this.timelinePanel.isPlaying();
    }
    stopPlaybackAndClearOverrides(): void {
        this.timelinePanel.setRecording(false);
        this.timelinePanel.stopPlayback(true);
        this.timelinePanel.setKeyboardActive(false);
        const selector = this.getSelectedComponentSelector();
        this.runtimePreview.setPreviewTransitionOverrides(selector?.componentResourceId || "", null);
    }
    setTestMode(active: boolean): void {
        this.testModeActive = active;
        this.transitionListView.getController("testMode").selectedIndex = active ? 1 : 0;
        this.populateTransitionList();
    }
    fitLayout(): void {
        fitSingleRowButtons(this.options.documentView.getChild("controllerPanel").asCom.getChild("list").asList);
    }

    private get selectedDisplayNodeId(): string { return this.options.getSelectedDisplayNodeId(); }
    private get timelineVisible(): boolean { return this.options.getTimelineVisible(); }
    private set timelineVisible(visible: boolean) { this.options.setTimelineVisible(visible); }
    private set consoleVisible(visible: boolean) { this.options.setConsoleVisible(visible); }
    private get leftDockVisible(): boolean { return this.options.getLeftDockVisible(); }
    private set leftDockVisible(visible: boolean) { this.options.setLeftDockVisible(visible); }
    private getSelectedComponentSelector(): EditorComponentSelector | null {
        return this.options.getSelectedComponentSelector();
    }
    private getSelectedComponent(): ProjectSnapshotComponent | null { return this.options.getSelectedComponent(); }
    private applyAuthoringPreparation(
        preparation: HighRiskTransactionPreparation,
        identity?: BrowserLiveSessionIdentity | null,
    ): Promise<boolean> {
        return this.options.applyPreparation(preparation, identity);
    }
    private showEditorWorkspace(): void { this.options.showEditorWorkspace(); }
    private layout(): void { this.options.layout(); }
    private saveDesktopLayoutState(): void { this.options.saveLayout(); }
    private setStatus(message: string): void { this.options.setStatus(message); }
    private setDebugAttribute(name: string, value: string): void { this.options.setDebugAttribute(name, value); }
    private setActionEnabled(item: fgui.GButton, enabled: boolean): void { setActionEnabled(item, enabled); }
    populateControllerPanel(): void {
        const list = this.panels.document.getChild("controllerPanel").asCom.getChild("list").asList;
        list.removeChildrenToPool();
        const selector = this.getSelectedComponentSelector();
        const workingProject = this.liveSessionBridge.getWorkingProject();
        const inspection = selector
            ? inspectComponent(workingProject, selector)
            : null;
        const controllers = inspection?.controllers || [];
        const liveSession = this.options.isLiveSession();
        if (!controllers.some((controller) => controller.name === this.selectedControllerName)) {
            this.selectedControllerName = controllers[0]?.name || "";
        }

        const nameItemUrl = fgui.UIPackage.getItemURL("Builder", "ControllerNameItem") || undefined;
        const pageItemUrl = fgui.UIPackage.getItemURL("Builder", "ControllerItem") || undefined;
        const previewIndexMap = new Map<string, number>();
        const nonDefaultPreviewIndexMap = new Map<string, number>();
        const panelDebugEntries: string[] = [];
        const previewDebugEntries: string[] = [];

        for (const controller of controllers) {
            const model = selector
                ? getControllerModel(workingProject, selector, controller.name) as {
                    pages?: Array<{ id?: string; name?: string }>;
                    selectedIndex?: number;
                } | null
                : null;
            const pages = model?.pages || Array.from({ length: controller.pageCount }, (_, idx) => ({
                id: String(idx),
                name: "",
            }));
            const previewKey = selector
                ? `${selector.packageId}/${selector.componentResourceId}:${controller.name}`
                : controller.name;
            const storedIndex = this.previewControllerPages.get(previewKey);
            const activeIndex = Math.max(
                0,
                Math.min(Math.max(0, pages.length - 1), storedIndex ?? controller.selectedIndex),
            );
            previewIndexMap.set(controller.name, activeIndex);
            if (activeIndex !== controller.selectedIndex) {
                nonDefaultPreviewIndexMap.set(controller.name, activeIndex);
            }
            panelDebugEntries.push(`${controller.name}:${activeIndex}/${controller.pageCount}`);
            previewDebugEntries.push(`${controller.name}=${activeIndex}`);

            const nameButton = list.addItemFromPool(nameItemUrl).asButton;
            sizeButtonToTitle(nameButton, controller.name, 54);
            nameButton.setSize(Math.max(54, nameButton.width + 18), 23);
            nameButton.enabled = liveSession;
            nameButton.selected = controller.name === this.selectedControllerName;
            nameButton.tooltips = `控制器 ${controller.name}\n左键：编辑控制器页面与动作\n右键：重命名或编辑控制器`;
            nameButton.data = { kind: "edit", sourceName: controller.name } satisfies ControllerPanelItemData;
            nameButton.offClick(this, this.onControllerPanelItemClick);
            nameButton.onClick(this, this.onControllerPanelItemClick, [nameButton]);
            nameButton.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onControllerPageRightClick);
            nameButton.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onControllerPageRightClick, [nameButton]);

            pages.forEach((page, pageIndex) => {
                const pageLabel = page.name ? `${pageIndex}:${page.name}` : String(pageIndex);
                const item = list.addItemFromPool(pageItemUrl).asButton;
                sizeButtonToTitle(item, pageLabel, 34);
                item.setSize(item.width, 23);
                item.enabled = liveSession;
                item.selected = pageIndex === activeIndex;
                item.tooltips = `${controller.name} · 页面 ${pageLabel}${pageIndex === controller.selectedIndex ? "（默认页）" : ""}\n左键：实时预览该页齿轮效果（不修改工程）\n右键：设为默认初始页`;
                item.data = {
                    kind: "page",
                    controllerName: controller.name,
                    pageIndex,
                    pageId: String(page.id || pageIndex),
                    pageLabel,
                    pageCount: pages.length,
                } satisfies ControllerPanelItemData;
                item.offClick(this, this.onControllerPanelItemClick);
                item.onClick(this, this.onControllerPanelItemClick, [item]);
                item.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onControllerPageRightClick);
                item.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onControllerPageRightClick, [item]);
            });
        }

        const sourceName = this.selectedControllerName || controllers[0]?.name || "";
        const add = list.addItemFromPool().asButton;
        sizeButtonToTitle(add, "+ 控制器", 72);
        add.setSize(add.width, 23);
        add.enabled = liveSession && Boolean(selector);
        add.tooltips = controllers.length > 0
            ? "新建空白控制器，或复制当前控制器。"
            : "创建包含两个页面的新控制器。";
        add.data = sourceName
            ? { kind: "addMenu", sourceName } satisfies ControllerPanelItemData
            : { kind: "create" } satisfies ControllerPanelItemData;
        add.offClick(this, this.onControllerPanelItemClick);
        add.onClick(this, this.onControllerPanelItemClick, [add]);
        fitSingleRowButtons(list);
        this.setDebugAttribute(
            "data-fairy-editor-controller-panel",
            panelDebugEntries.join("|") || "none",
        );
        this.setDebugAttribute(
            "data-fairy-editor-controller-preview",
            previewDebugEntries.join("|") || "none",
        );
        const componentModel = selector ? findComponent(workingProject, selector) : null;
        const activePageIds = resolveComponentPreviewControllerPages(componentModel, previewIndexMap);
        const gearOverrides = evaluateComponentGearsForPreview(componentModel, activePageIds);
        let lockedGearOverrides: ReadonlyMap<string, ReturnType<typeof gearOverrides.get> extends infer T ? Exclude<T, undefined> : never> | null = null;
        if (nonDefaultPreviewIndexMap.size > 0 && componentModel) {
            const nonDefaultPageIds = new Map<string, string>();
            for (const controllerName of nonDefaultPreviewIndexMap.keys()) {
                const pageId = activePageIds.get(controllerName);
                if (pageId !== undefined) nonDefaultPageIds.set(controllerName, pageId);
            }
            if (nonDefaultPageIds.size > 0) {
                lockedGearOverrides = evaluateComponentGearsForPreview(componentModel, nonDefaultPageIds);
            }
        }
        this.runtimePreview.setPreviewGearOverrides(
            selector?.componentResourceId || "",
            gearOverrides,
            lockedGearOverrides,
        );
        if (this.options.onPreviewGearOverridesApplied && gearOverrides.size > 0) {
            const hiddenNodeIds = new Set<string>();
            for (const [nodeId, override] of gearOverrides) {
                if (override.visible === false) hiddenNodeIds.add(nodeId);
            }
            if (hiddenNodeIds.size > 0) {
                this.options.onPreviewGearOverridesApplied(hiddenNodeIds);
            }
        }

        const selectedModel = selector && sourceName
            ? getControllerModel(
                workingProject,
                selector,
                sourceName,
            ) as {
                pages?: Array<{ id?: string }>;
                actions?: Array<{ actionType?: number }>;
            } | null
            : null;
        this.setDebugAttribute(
            "data-fairy-editor-controller-pages",
            selectedModel?.pages
                ? `${sourceName}:${selectedModel.pages.map((page) => page.id).join(",")}`
                : "none",
        );
        this.setDebugAttribute(
            "data-fairy-editor-controller-actions",
            selectedModel?.actions
                ? `${sourceName}:${selectedModel.actions.map((action) => action.actionType).join(",") || "none"}`
                : "none",
        );
    }

    populateTransitionList(): void {
        const selector = this.getSelectedComponentSelector();
        const transitions = selector
            ? inspectComponent(
                this.liveSessionBridge.getWorkingProject(),
                selector,
            )?.transitions || []
            : [];
        if (!transitions.some((transition) => transition.name === this.selectedTransitionName)) {
            this.selectedTransitionName = transitions[0]?.name || "";
        }
        const list = this.transitionListView.getChild("list").asList;
        list.removeChildrenToPool();
        for (const transition of transitions) {
            const item = list.addItemFromPool().asButton;
            const title = item.getChild("title").asCom;
            title.getChild("title").asTextField.text = transition.name;
            title.getChild("input").asTextInput.text = transition.name;
            title.touchable = false;
            item.data = { name: transition.name };
            item.selected = transition.name === this.selectedTransitionName;
            item.tooltips = this.testModeActive
                ? "双击在运行测试中播放此动效。"
                : "双击打开此动效的时间轴编辑器。";
            item.off(Laya.Event.DOUBLE_CLICK, this, this.openTransitionFromList);
            item.on(Laya.Event.DOUBLE_CLICK, this, this.openTransitionFromList, [transition.name]);
        }
        list.selectedIndex = transitions.findIndex(
            (transition) => transition.name === this.selectedTransitionName,
        );
        const liveSession = this.options.isLiveSession();
        this.setActionEnabled(this.transitionListView.getChild("add").asButton, liveSession && Boolean(selector));
        this.setActionEnabled(
            this.transitionListView.getChild("duplicate").asButton,
            liveSession && Boolean(this.selectedTransitionName),
        );
        this.setActionEnabled(
            this.transitionListView.getChild("delete").asButton,
            liveSession && Boolean(this.selectedTransitionName),
        );
        const rename = this.transitionListView.getChild("rename").asButton;
        this.setActionEnabled(rename, liveSession && Boolean(this.selectedTransitionName));
        rename.tooltips = "重命名动效并自动更新引用。";
        this.setDebugAttribute("data-fairy-editor-transition-list-count", String(transitions.length));
        this.setDebugAttribute(
            "data-fairy-editor-transition-list-selection",
            this.selectedTransitionName || "",
        );
    }

    populateTimeline(): void {
        const selector = this.getSelectedComponentSelector();
        const project = this.liveSessionBridge.getWorkingProject();
        const inspection = selector ? inspectComponent(project, selector) : null;
        const transitionModels = new Map<string, TimelineModel>();
        const transitions = (inspection?.transitions || []).map((transition) => {
            const model = selector
                ? getTransitionModel(project, selector, transition.name) as TimelineModel | null
                : null;
            if (model) transitionModels.set(transition.name, model);
            return {
                ...transition,
                itemCount: model?.items?.length || 0,
            } satisfies TimelineTransitionData;
        });
        if (!transitions.some((transition) => transition.name === this.selectedTransitionName)) {
            this.selectedTransitionName = transitions[0]?.name || "";
        }
        const component = this.getSelectedComponent();
        const nodeNames = new Map((component?.children || []).map((child) => [child.id, child.name || child.id]));
        const nodeTypes = new Map((component?.children || []).map((child) => [child.id, child.type]));
        this.timelinePanel.render(
            transitions,
            this.selectedTransitionName,
            transitionModels.get(this.selectedTransitionName),
            this.options.isLiveSession(),
            this.timelineVisible,
            this.panels.document.getChild("editingTransBar").asLabel,
            nodeNames,
            nodeTypes,
        );
        if (!this.timelineVisible) {
            this.timelinePanel.stopPlayback(false);
            this.runtimePreview.setPreviewTransitionOverrides(selector?.componentResourceId || "", null);
        }
    }

    playRuntimePreviewTransition(): void {
        const result = this.selectedTransitionName
            ? this.runtimePreview.playTransition(this.selectedTransitionName)
            : this.runtimePreview.playFirstTransition();
        if (result.ok) {
            this.setDebugAttribute("data-fairy-editor-preview-transition", "played");
            this.setStatus(`已播放运行时动效：${result.transitionName}。`);
            return;
        }
        if (this.selectedTransitionName && this.timelinePanel.togglePlay()) {
            this.setDebugAttribute("data-fairy-editor-preview-transition", "authoring-played");
            this.setStatus(`正在画布实时预览未发布动效：${this.selectedTransitionName}。`);
            return;
        }
        this.setDebugAttribute("data-fairy-editor-preview-transition", "unavailable");
        this.setStatus("当前组件没有可播放的动效。");
    }

    private applyTimelineScrubPreview(frame: number | null): void {
        const selector = this.getSelectedComponentSelector();
        const component = this.getSelectedComponent();
        if (!selector || !component || !this.selectedTransitionName || frame === null) {
            this.runtimePreview.setPreviewTransitionOverrides(selector?.componentResourceId || "", null);
            this.setDebugAttribute("data-fairy-editor-timeline-playhead", "idle");
            return;
        }
        const transition = getTransitionModel(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
        ) as TransitionPreviewModelLike | null;
        const baseNodes = new Map(component.children.map((child) => [child.id, child]));
        const overrides = evaluateTransitionAtFrame(transition, frame, baseNodes, {
            componentSize: { width: component.width, height: component.height },
        });
        this.runtimePreview.setPreviewTransitionOverrides(selector.componentResourceId, overrides);
        this.setDebugAttribute(
            "data-fairy-editor-timeline-playhead",
            `${this.selectedTransitionName}@${frame}`,
        );
    }

    copySelectedTimelineItem(): void {
        const selector = this.getSelectedComponentSelector();
        const itemIndex = this.timelinePanel.getSelectedItemIndex();
        if (!selector || !this.selectedTransitionName || itemIndex < 0) return;
        const model = getTransitionItemModel(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
            itemIndex,
        ) as TransitionItemModel | null;
        if (!model) return;
        this.copiedTimelineItem = structuredClone(model);
        this.setStatus(`已复制时间轴动作 #${itemIndex}。`);
    }

    async pasteTimelineItem(atFrame: number): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        if (!selector || !this.selectedTransitionName || !this.copiedTimelineItem) return;
        const pasted: TransitionItemModel = {
            ...structuredClone(this.copiedTimelineItem),
            time: Math.max(0, Math.round(atFrame)),
        };
        const applied = await this.applyAuthoringPreparation(prepareAddTransitionItemModel(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
            pasted,
        ));
        if (!applied) return;
        this.populateTimeline();
        this.setStatus(`已在帧 ${pasted.time} 粘贴时间轴动作。`);
    }

    showTransitionList(): void {
        this.showEditorWorkspace();
        if (!this.leftDockVisible) {
            this.leftDockVisible = true;
            this.saveDesktopLayoutState();
        }
        this.options.showTransitionPanel();
        this.populateTransitionList();
        this.layout();
    }

    private onTransitionListItemClick(itemObject: fgui.GObject): void {
        const item = itemObject.data as { name: string } | null;
        if (!item) return;
        this.selectedTransitionName = item.name;
        this.timelinePanel.setSelectedItemIndex(0);
        this.setDebugAttribute("data-fairy-editor-transition-list-selection", item.name);
        this.populateTimeline();
    }

    private openTransitionFromList(transitionName: string): void {
        if (this.testModeActive) {
            this.selectedTransitionName = transitionName;
            this.options.playTestTransition?.(transitionName);
            return;
        }
        const selector = this.getSelectedComponentSelector();
        const exists = selector && inspectComponent(
            this.liveSessionBridge.getWorkingProject(),
            selector,
        )?.transitions.some((transition) => transition.name === transitionName);
        if (!exists) return;
        this.selectedTransitionName = transitionName;
        this.timelinePanel.setSelectedItemIndex(0);
        this.timelineVisible = true;
        this.consoleVisible = false;
        this.populateTransitionList();
        this.populateTimeline();
        this.layout();
        this.saveDesktopLayoutState();
    }

    private async createTransitionFromList(): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        if (!selector) {
            this.setStatus("新建动效需要先打开一个组件。");
            return;
        }
        const preparation = prepareCreateTransition(
            this.liveSessionBridge.getWorkingProject(),
            selector,
        );
        const operation = preparation.ok ? preparation.transaction.operation : null;
        const transitionName = operation?.kind === "addTransition"
            ? operation.selector.transitionName
            : "";
        if (await this.applyAuthoringPreparation(preparation) && transitionName) {
            this.openTransitionFromList(transitionName);
        }
    }

    private async duplicateTransitionFromList(): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        if (!selector || !this.selectedTransitionName) return;
        const preparation = prepareAddTransition(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
        );
        const operation = preparation.ok ? preparation.transaction.operation : null;
        const transitionName = operation?.kind === "addTransition"
            ? operation.selector.transitionName
            : "";
        if (await this.applyAuthoringPreparation(preparation) && transitionName) {
            this.openTransitionFromList(transitionName);
        }
    }

    private async renameTransitionFromList(): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        const transitionName = this.selectedTransitionName;
        if (!selector || !transitionName) return;
        this.setDebugAttribute("data-fairy-editor-transition-list-rename", "open");
        this.setStatus(`正在重命名动效 ${transitionName}。`);
        const renamedValue = await this.authoringDialogs.requestTextInput(
            "desktopRenameTransitionDialog",
            "重命名动效",
            `重命名 ${transitionName}`,
            transitionName,
            "重命名",
            (value) => {
                const candidate = prepareRenameTransition(
                    this.liveSessionBridge.getWorkingProject(),
                    selector,
                    transitionName,
                    value,
                );
                if (candidate.ok === false) {
                    this.setStatus(`无法重命名动效：${candidate.message}`);
                    return candidate.message;
                }
                return null;
            },
        );
        if (renamedValue === null) {
            this.setDebugAttribute("data-fairy-editor-transition-list-rename", "cancelled");
            this.setStatus("已取消重命名动效。");
            return;
        }
        const preparation = prepareRenameTransition(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            transitionName,
            renamedValue,
        );
        this.setDebugAttribute("data-fairy-editor-transition-list-rename", "confirmed");
        if (!(await this.applyAuthoringPreparation(preparation))) return;
        this.selectedTransitionName = renamedValue.trim();
        this.timelinePanel.setSelectedItemIndex(0);
        this.populateTransitionList();
        this.populateTimeline();
        this.layout();
    }

    private removeTransitionFromList(): void {
        const selector = this.getSelectedComponentSelector();
        if (!selector || !this.selectedTransitionName) return;
        const preparation = prepareRemoveTransition(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
        );
        const preparationIdentity = this.liveSessionBridge.captureSessionIdentity();
        if (preparation.ok === false) {
            this.setStatus(`操作不可用：${preparation.message}`);
            return;
        }
        this.authoringDialogs.showConfirmation(
            "desktopRemoveTransitionConfirmDialog",
            "删除动效",
            `确定删除动效“${this.selectedTransitionName}”？保存前可撤销。`,
            "删除",
            "data-fairy-editor-transition-list-remove-confirmation",
            "请确认删除动效。",
            "已取消删除动效。",
            () => void this.applyAuthoringPreparation(preparation, preparationIdentity),
        );
    }

    private onControllerPanelItemClick(itemObject: fgui.GObject): void {
        const data = itemObject.data as ControllerPanelItemData | null;
        const selector = this.getSelectedComponentSelector();
        if (!data || !selector) return;
        if (data.kind === "edit") {
            this.selectedControllerName = data.sourceName;
            this.authoringDialogs.showControllerEditor(data.sourceName);
            return;
        }
        if (data.kind === "addMenu") {
            disposePopupMenu(this.controllerAddMenu);
            const menu = new fgui.PopupMenu();
            this.controllerAddMenu = menu;
            menu.addItem("新建空白控制器", () => {
                const preparation = prepareCreateController(
                    this.liveSessionBridge.getWorkingProject(),
                    selector,
                );
                const operation = preparation.ok ? preparation.transaction.operation : null;
                if (operation?.kind === "addController") this.selectedControllerName = operation.selector.controllerName;
                void this.applyAuthoringPreparation(preparation);
            });
            menu.addItem(`复制当前控制器 (${data.sourceName})`, () => {
                void this.applyAuthoringPreparation(prepareAddController(
                    this.liveSessionBridge.getWorkingProject(),
                    selector,
                    data.sourceName,
                ));
            });
            menu.show(itemObject);
            return;
        }
        if (data.kind === "create") {
            const preparation = prepareCreateController(
                this.liveSessionBridge.getWorkingProject(),
                selector,
            );
            const operation = preparation.ok ? preparation.transaction.operation : null;
            if (operation?.kind === "addController") this.selectedControllerName = operation.selector.controllerName;
            void this.applyAuthoringPreparation(preparation);
            return;
        }

        if (data.kind === "page") {
            this.selectedControllerName = data.controllerName;
            const previewKey = `${selector.packageId}/${selector.componentResourceId}:${data.controllerName}`;
            this.previewControllerPages.set(previewKey, data.pageIndex);
            this.setDebugAttribute(
                "data-fairy-editor-controller-action",
                `preview:${data.controllerName}->${data.pageIndex}`,
            );
            this.populateControllerPanel();
            this.setStatus(`正在预览控制器 ${data.controllerName} 页面 ${data.pageLabel}（画布实时联动，不产生工程修改）。`);
            return;
        }

        this.selectedControllerName = data.name;
        this.populateControllerPanel();
        if (data.pageCount < 2) {
            this.setStatus(`Controller ${data.name} has only one page.`);
            return;
        }
        const nextIndex = (data.selectedIndex + 1) % data.pageCount;
        this.setDebugAttribute(
            "data-fairy-editor-controller-action",
            `${data.name}:${data.selectedIndex}->${nextIndex}`,
        );
        void this.applyAuthoringPreparation(prepareUpdateController(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            data.name,
            nextIndex,
        ));
    }

    private async renameControllerFromPanel(controllerName: string): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        if (!selector || !controllerName) return;
        this.setDebugAttribute("data-fairy-editor-controller-rename", "open");
        this.setStatus(`正在重命名控制器 ${controllerName}。`);
        const renamedValue = await this.authoringDialogs.requestTextInput(
            "desktopRenameControllerDialog",
            "重命名控制器",
            `重命名 ${controllerName}`,
            controllerName,
            "重命名",
            (value) => {
                const candidate = prepareRenameController(
                    this.liveSessionBridge.getWorkingProject(),
                    selector,
                    controllerName,
                    value,
                );
                if (candidate.ok === false) {
                    this.setStatus(`无法重命名控制器：${candidate.message}`);
                    return candidate.message;
                }
                return null;
            },
        );
        if (renamedValue === null) {
            this.setDebugAttribute("data-fairy-editor-controller-rename", "cancelled");
            this.setStatus("已取消重命名控制器。");
            return;
        }
        const preparation = prepareRenameController(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            controllerName,
            renamedValue,
        );
        this.setDebugAttribute("data-fairy-editor-controller-rename", "confirmed");
        if (!(await this.applyAuthoringPreparation(preparation))) return;
        const trimmed = renamedValue.trim();
        const oldPreviewKey = `${selector.packageId}/${selector.componentResourceId}:${controllerName}`;
        const newPreviewKey = `${selector.packageId}/${selector.componentResourceId}:${trimmed}`;
        if (this.previewControllerPages.has(oldPreviewKey)) {
            const pageIndex = this.previewControllerPages.get(oldPreviewKey)!;
            this.previewControllerPages.delete(oldPreviewKey);
            this.previewControllerPages.set(newPreviewKey, pageIndex);
        }
        if (this.selectedControllerName === controllerName) {
            this.selectedControllerName = trimmed;
        }
        this.populateControllerPanel();
    }

    private onControllerPageRightClick(itemObject: fgui.GObject, event: Laya.Event): void {
        const data = itemObject.data as ControllerPanelItemData | null;
        const selector = this.getSelectedComponentSelector();
        if (!data || !selector) return;
        const targetControllerName = data.kind === "page"
            ? data.controllerName
            : data.kind === "edit"
                ? data.sourceName
                : "";
        if (!targetControllerName) return;
        event.preventDefault();
        event.stopPropagation();
        disposePopupMenu(this.controllerPageMenu);
        const menu = new fgui.PopupMenu();
        this.controllerPageMenu = menu;
        if (data.kind === "page") {
            const setDefaultItem = menu.addItem(`设为默认初始页 (${data.pageLabel})`, () => {
                const previewKey = `${selector.packageId}/${selector.componentResourceId}:${data.controllerName}`;
                this.previewControllerPages.set(previewKey, data.pageIndex);
                this.setDebugAttribute(
                    "data-fairy-editor-controller-action",
                    `default:${data.controllerName}->${data.pageIndex}`,
                );
                void this.applyAuthoringPreparation(prepareUpdateController(
                    this.liveSessionBridge.getWorkingProject(),
                    selector,
                    data.controllerName,
                    data.pageIndex,
                ));
            });
            setDefaultItem.name = "desktopControllerSetDefaultPage";
        }
        const renameItem = menu.addItem(`重命名控制器 ${targetControllerName}…`, () => {
            this.selectedControllerName = targetControllerName;
            void this.renameControllerFromPanel(targetControllerName);
        });
        renameItem.name = "desktopControllerRename";
        const editItem = menu.addItem(`编辑控制器 ${targetControllerName}…`, () => {
            this.selectedControllerName = targetControllerName;
            this.authoringDialogs.showControllerEditor(targetControllerName);
        });
        editItem.name = "desktopControllerEditFromPage";
        menu.show(itemObject);
    }

    isTimelineFocused(): boolean {
        return this.timelinePanel.isFocused(
            this.timelineVisible,
            this.runtimePreview.hasCanvasFocus(),
        );
    }

    showAddTimelineItemEditor(): void {
        const selector = this.getSelectedComponentSelector();
        const component = this.getSelectedComponent();
        if (!selector || !component || !this.selectedTransitionName) return;
        const transition = getTransitionModel(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
        ) as { items?: Array<{ time?: number; duration?: number; tween?: boolean }> } | null;
        if (!transition?.items) return;
        const last = transition.items.reduce(
            (frame, item) => Math.max(
                frame,
                Math.max(0, Math.round(Number(item.time || 0)))
                    + (item.tween ? Math.max(0, Math.round(Number(item.duration || 0))) : 0),
            ),
            0,
        );
        const targetNodeId = this.selectedDisplayNodeId || component.children[0]?.id || "";
        this.authoringDialogs.showTimelineItemEditor(
            "add",
            createTransitionItemModel(0, targetNodeId, last),
            transition.items.length,
        );
    }

    showSelectedTimelineItemEditor(): void {
        const selector = this.getSelectedComponentSelector();
        const itemIndex = this.timelinePanel.getSelectedItemIndex();
        if (!selector || !this.selectedTransitionName || itemIndex < 0) return;
        const model = getTransitionItemModel(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
            itemIndex,
        ) as TransitionItemModel | null;
        if (model) this.authoringDialogs.showTimelineItemEditor("edit", model, itemIndex);
    }

    showSelectedTransitionPropertiesEditor(): void {
        const selector = this.getSelectedComponentSelector();
        if (!selector || !this.selectedTransitionName) return;
        this.authoringDialogs.showTransitionPropertiesEditor();
    }

    async duplicateSelectedTimelineItem(): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        const itemIndex = this.timelinePanel.getSelectedItemIndex();
        if (!selector || !this.selectedTransitionName || itemIndex < 0) return;
        const applied = await this.applyAuthoringPreparation(prepareDuplicateTransitionItem(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
            itemIndex,
        ));
        if (!applied) return;
        this.timelinePanel.setSelectedItemIndex(itemIndex + 1);
        this.populateTimeline();
        this.setDebugAttribute(
            "data-fairy-editor-timeline-item",
            `${this.selectedTransitionName}:${itemIndex}:duplicate`,
        );
    }

    async removeSelectedTimelineItem(): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        const itemIndex = this.timelinePanel.getSelectedItemIndex();
        if (!selector || !this.selectedTransitionName || itemIndex < 0) return;
        const applied = await this.applyAuthoringPreparation(prepareRemoveTransitionItem(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            this.selectedTransitionName,
            itemIndex,
        ));
        if (!applied) return;
        this.timelinePanel.setSelectedItemIndex(Math.max(0, itemIndex - 1));
        this.populateTimeline();
        this.setDebugAttribute(
            "data-fairy-editor-timeline-item",
            `${this.selectedTransitionName}:${itemIndex}:remove`,
        );
    }

    private onEditingTransitionBarClick(): void {
        if (!this.timelineVisible) return;
        this.timelinePanel.stopPlayback(true);
        this.timelineVisible = false;
        this.timelinePanel.setKeyboardActive(false);
        this.layout();
        this.saveDesktopLayoutState();
    }

    cancelTimelineDrag(restore: boolean): boolean {
        return this.timelinePanel.cancelDrag(restore);
    }

    private async applyTimelineItemTiming(change: TimelineTimingChange): Promise<void> {
        const selector = this.getSelectedComponentSelector();
        if (!selector) {
            this.populateTimeline();
            return;
        }
        const preparation = prepareUpdateTransitionItemTiming(
            this.liveSessionBridge.getWorkingProject(),
            selector,
            change.item.transitionName,
            change.item.itemIndex,
            {
                time: change.targetTime,
                duration: change.targetDuration,
                tween: change.item.tween,
            },
        );
        this.setDebugAttribute(
            "data-fairy-editor-timeline-action",
            `${change.item.transitionName}:${change.item.itemIndex}:`
            + `${change.item.time}->${change.targetTime}:`
            + `${change.item.duration}->${change.targetDuration}`,
        );
        if (!(await this.applyAuthoringPreparation(preparation))) this.populateTimeline();
    }
}
