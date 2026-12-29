import { DESKTOP_TIMELINE_HEIGHT } from "../EditorShellConfig";
import { DEFAULT_BROWSER_WORKSPACE_ID } from "../runtime/BrowserWorkspaceRegistry";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
    type EditorCursorSpec,
} from "../runtime/EditorCursorManager";

const DOCK_SPLITTER_CURSOR_OWNER = "desktop-dock-splitter";

export const DESKTOP_PANEL_GAP = 4;

export type DesktopLeftTopPanelMode =
    | "library"
    | "favorites"
    | "search";

export type DesktopHierarchyPanelMode =
    | "hierarchy"
    | "transition";

export type DesktopInspectorPanelMode =
    | "inspector"
    | "reference";

export interface DesktopLayoutPanels {
    library: fgui.GComponent;
    document: fgui.GComponent;
    preview: fgui.GComponent;
    hierarchy: fgui.GComponent;
    inspector: fgui.GComponent;
}

interface DesktopLayoutOptions {
    mainView: fgui.GComponent;
    holder: fgui.GObject;
    startScene: fgui.GComponent;
    statusLine: fgui.GButton;
    panels: DesktopLayoutPanels;
    libraryDock: fgui.GComponent;
    hierarchyDock: fgui.GComponent;
    previewDock: fgui.GComponent;
    inspectorDock: fgui.GComponent;
    bottomDock: fgui.GComponent;
    bottomDockCloseButton: fgui.GButton;
    favoritesView: fgui.GComponent;
    searchView: fgui.GComponent;
    referenceView: fgui.GComponent;
    transitionListView: fgui.GComponent;
    timelineView: fgui.GComponent;
    consoleView: fgui.GComponent;
    testView: fgui.GComponent;
    getComponentPreviewEnabled: () => boolean;
    getSelectedTransitionName: () => string;
    getWorkspaceName: () => string;
    isTestActive: () => boolean;
    afterLayout: () => void;
    onLibraryColumnsResized?: () => void;
    setDebugAttribute: (name: string, value: string) => void;
    setStatus: (message: string) => void;
}

type DockSplitterKind = "left" | "right" | "library" | "preview" | "bottom" | "libraryColumn";

interface DockSplitterDragState {
    kind: DockSplitterKind;
    startStageX: number;
    startStageY: number;
    startValue: number;
}

const DESKTOP_LAYOUT_STORAGE_KEY = "fairygui-editor-online.desktop-layout.v1";
const LEFT_PANEL_MIN_WIDTH = 283;
const LEFT_PANEL_MAX_WIDTH = 480;
const LEFT_PANEL_RATIO = 0.16;
const RIGHT_PANEL_MIN_WIDTH = 286;
const RIGHT_PANEL_MAX_WIDTH = 520;
const RIGHT_PANEL_RATIO = 0.21;
const MIN_DOCUMENT_WIDTH = 360;
const MIN_LEFT_STACK_PANEL_HEIGHT = 96;
const MIN_HIERARCHY_DOCK_HEIGHT = 122;

export class DesktopLayoutController {
    leftDockVisible = true;
    leftTopPanelMode: DesktopLeftTopPanelMode = "library";
    hierarchyPanelMode: DesktopHierarchyPanelMode = "hierarchy";
    inspectorPanelMode: DesktopInspectorPanelMode = "inspector";
    inspectorDockVisible = true;
    timelineVisible = false;
    consoleVisible = false;

    private readonly splitters: Record<"left" | "right" | "library" | "preview" | "bottom", fgui.GGraph>;
    private splitterDragState: DockSplitterDragState | null = null;
    private hoveredSplitter: DockSplitterKind | null = null;
    private splitterRafId: number | null = null;
    private pendingSplitterPointer: { stageX: number; stageY: number } | null = null;
    private preferredLeftWidth: number | null = null;
    private preferredRightWidth: number | null = null;
    private preferredLibraryHeight: number | null = null;
    private preferredPreviewHeight: number | null = null;
    private preferredBottomHeight: number | null = null;
    private preferredLibraryTreeRatio = 137 / 283;

    constructor(private readonly options: DesktopLayoutOptions) {
        this.splitters = {
            left: this.createSplitter("desktopLeftDockSplitter", "left"),
            right: this.createSplitter("desktopRightDockSplitter", "right"),
            library: this.createSplitter("desktopLibraryDockSplitter", "library"),
            preview: this.createSplitter("desktopPreviewDockSplitter", "preview"),
            bottom: this.createSplitter("desktopBottomDockSplitter", "bottom"),
        };
        const sep = options.panels.library.getChild("sep");
        if (sep) {
            sep.touchable = true;
            sep.on(Laya.Event.MOUSE_DOWN, this, this.onSplitterMouseDown, ["libraryColumn"]);
            sep.on(Laya.Event.ROLL_OVER, this, this.onSplitterMouseOver, ["libraryColumn"]);
            sep.on(Laya.Event.ROLL_OUT, this, this.onSplitterMouseOut, ["libraryColumn"]);
        }
    }

    dispose(): void {
        this.cancelSplitterDrag(false);
        this.hoveredSplitter = null;
        clearEditorCursorOwner(DOCK_SPLITTER_CURSOR_OWNER);
        const sep = this.options.panels.library.getChild("sep");
        if (sep) {
            sep.off(Laya.Event.MOUSE_DOWN, this, this.onSplitterMouseDown);
            sep.off(Laya.Event.ROLL_OVER, this, this.onSplitterMouseOver);
            sep.off(Laya.Event.ROLL_OUT, this, this.onSplitterMouseOut);
        }
        for (const splitter of Object.values(this.splitters)) {
            splitter.off(Laya.Event.MOUSE_DOWN, this, this.onSplitterMouseDown);
            splitter.off(Laya.Event.ROLL_OVER, this, this.onSplitterMouseOver);
            splitter.off(Laya.Event.ROLL_OUT, this, this.onSplitterMouseOut);
            splitter.removeFromParent();
            splitter.dispose();
        }
    }

    layout(): void {
        const {
            mainView,
            holder,
            startScene,
            statusLine,
            panels,
            libraryDock,
            hierarchyDock,
            previewDock,
            inspectorDock,
            bottomDock,
            bottomDockCloseButton,
            favoritesView,
            searchView,
            referenceView,
            transitionListView,
            timelineView,
            consoleView,
            testView,
        } = this.options;
        mainView.makeFullScreen();

        const availableWidth = Math.max(720, holder.width);
        const availableHeight = Math.max(420, holder.height);
        const leftGap = this.leftDockVisible ? DESKTOP_PANEL_GAP : 0;
        const rightGap = this.inspectorDockVisible ? DESKTOP_PANEL_GAP : 0;
        let leftWidth = this.leftDockVisible
            ? this.clamp(
                this.preferredLeftWidth ?? Math.floor(availableWidth * LEFT_PANEL_RATIO),
                LEFT_PANEL_MIN_WIDTH,
                LEFT_PANEL_MAX_WIDTH,
            )
            : 0;
        let rightWidth = this.inspectorDockVisible
            ? this.clamp(
                this.preferredRightWidth ?? Math.floor(availableWidth * RIGHT_PANEL_RATIO),
                RIGHT_PANEL_MIN_WIDTH,
                RIGHT_PANEL_MAX_WIDTH,
            )
            : 0;
        const documentSpaceDeficit = MIN_DOCUMENT_WIDTH
            - (availableWidth - leftWidth - rightWidth - leftGap - rightGap);
        if (documentSpaceDeficit > 0) {
            const rightReduction = Math.min(
                documentSpaceDeficit,
                Math.max(0, rightWidth - RIGHT_PANEL_MIN_WIDTH),
            );
            rightWidth -= rightReduction;
            const remainingDeficit = documentSpaceDeficit - rightReduction;
            if (remainingDeficit > 0 && this.leftDockVisible) {
                leftWidth = Math.max(LEFT_PANEL_MIN_WIDTH, leftWidth - remainingDeficit);
            }
        }
        const documentWidth = Math.max(
            MIN_DOCUMENT_WIDTH,
            availableWidth - leftWidth - rightWidth - leftGap - rightGap,
        );
        const documentX = holder.x + leftWidth + leftGap;
        const rightX = documentX + documentWidth + rightGap;
        const componentPreviewEnabled = true;
        const libraryHeight = this.clamp(
            this.preferredLibraryHeight ?? Math.floor(availableHeight * 0.38),
            MIN_LEFT_STACK_PANEL_HEIGHT,
            availableHeight
                - MIN_HIERARCHY_DOCK_HEIGHT
                - MIN_LEFT_STACK_PANEL_HEIGHT * (componentPreviewEnabled ? 1 : 0)
                - DESKTOP_PANEL_GAP * (componentPreviewEnabled ? 2 : 1),
        );
        const previewHeight = componentPreviewEnabled
            ? this.clamp(
                this.preferredPreviewHeight ?? Math.floor(availableHeight * 0.18),
                MIN_LEFT_STACK_PANEL_HEIGHT,
                availableHeight - libraryHeight - MIN_HIERARCHY_DOCK_HEIGHT - DESKTOP_PANEL_GAP * 2,
            )
            : 0;
        const hierarchyHeight = Math.max(
            MIN_HIERARCHY_DOCK_HEIGHT,
            availableHeight - libraryHeight - DESKTOP_PANEL_GAP
                - (componentPreviewEnabled ? previewHeight + DESKTOP_PANEL_GAP : 0),
        );
        const previewY = holder.y + libraryHeight + DESKTOP_PANEL_GAP + hierarchyHeight
            + (componentPreviewEnabled ? DESKTOP_PANEL_GAP : 0);

        const workspaceVisible = !startScene.visible;
        const testActive = this.options.isTestActive();
        const libraryDockVisible = workspaceVisible && this.leftDockVisible;
        libraryDock.visible = libraryDockVisible;
        panels.library.visible = libraryDockVisible && this.leftTopPanelMode === "library";
        favoritesView.visible = libraryDockVisible && this.leftTopPanelMode === "favorites";
        searchView.visible = libraryDockVisible && this.leftTopPanelMode === "search";

        hierarchyDock.visible = workspaceVisible && this.leftDockVisible;
        panels.hierarchy.visible = hierarchyDock.visible && this.hierarchyPanelMode === "hierarchy";
        transitionListView.visible = hierarchyDock.visible && this.hierarchyPanelMode === "transition";

        previewDock.visible = workspaceVisible && this.leftDockVisible && componentPreviewEnabled;
        panels.preview.visible = previewDock.visible;

        inspectorDock.visible = workspaceVisible && this.inspectorDockVisible;
        panels.inspector.visible = inspectorDock.visible && this.inspectorPanelMode === "inspector";
        referenceView.visible = inspectorDock.visible && this.inspectorPanelMode === "reference";

        const activeBottomTab: "timeline" | "console" | null = !workspaceVisible
            ? null
            : this.consoleVisible
                ? "console"
                : this.timelineVisible && !testActive
                    ? "timeline"
                    : null;
        const bottomDockVisible = activeBottomTab !== null;
        const bottomDockHeight = bottomDockVisible
            ? this.clamp(
                this.preferredBottomHeight ?? DESKTOP_TIMELINE_HEIGHT,
                120,
                Math.max(120, availableHeight - 200),
            )
            : 0;
        const centerHeight = bottomDockVisible
            ? Math.max(180, availableHeight - bottomDockHeight - DESKTOP_PANEL_GAP)
            : availableHeight;

        panels.document.visible = workspaceVisible && !testActive;
        testView.visible = workspaceVisible && testActive;
        bottomDock.visible = bottomDockVisible;
        timelineView.visible = bottomDockVisible && activeBottomTab === "timeline";
        consoleView.visible = bottomDockVisible && activeBottomTab === "console";

        this.setBounds(libraryDock, holder.x, holder.y, leftWidth, libraryHeight);
        const libraryContent = libraryDock.getChild("content").asCom;
        libraryContent.setSize(Math.max(1, leftWidth - 2), Math.max(1, libraryHeight - 29));
        for (const panel of [panels.library, favoritesView, searchView]) {
            panel.setXY(0, 0);
            panel.setSize(libraryContent.width, libraryContent.height);
        }
        libraryDock.getChild("tab2").asList.selectedIndex = Math.max(
            0,
            ["library", "favorites", "search"].indexOf(this.leftTopPanelMode),
        );

        this.setBounds(
            hierarchyDock,
            holder.x,
            holder.y + libraryHeight + DESKTOP_PANEL_GAP,
            leftWidth,
            hierarchyHeight,
        );
        const hierarchyContent = hierarchyDock.getChild("content").asCom;
        hierarchyContent.setSize(Math.max(1, leftWidth - 2), Math.max(1, hierarchyHeight - 29));
        for (const panel of [panels.hierarchy, transitionListView]) {
            panel.setXY(0, 0);
            panel.setSize(hierarchyContent.width, hierarchyContent.height);
        }
        hierarchyDock.getChild("tab2").asList.selectedIndex = this.hierarchyPanelMode === "transition" ? 1 : 0;

        const actualPreviewHeight = availableHeight - (previewY - holder.y);
        this.setBounds(previewDock, holder.x, previewY, leftWidth, actualPreviewHeight);
        const previewContent = previewDock.getChild("content").asCom;
        previewContent.setSize(Math.max(1, leftWidth - 2), Math.max(1, actualPreviewHeight - 29));
        panels.preview.setXY(0, 0);
        panels.preview.setSize(previewContent.width, previewContent.height);

        this.setBounds(panels.document, documentX, holder.y, documentWidth, centerHeight);
        this.setBounds(testView, documentX, holder.y, documentWidth, centerHeight);

        if (bottomDockVisible) {
            const bottomY = holder.y + centerHeight + DESKTOP_PANEL_GAP;
            this.setBounds(bottomDock, documentX, bottomY, documentWidth, bottomDockHeight);
            const bottomBg = bottomDock.getChild("bottomDockOpaqueBackground");
            bottomBg?.setXY(0, 0);
            bottomBg?.setSize(documentWidth, bottomDockHeight);
            bottomDock.getChild("tab2").setSize(Math.max(80, documentWidth - 34), 28);
            bottomDock.getChild("tab2").asList.selectedIndex = activeBottomTab === "console" ? 1 : 0;
            bottomDockCloseButton.setXY(Math.max(4, documentWidth - 26), 4);
            const bottomContent = bottomDock.getChild("content").asCom;
            bottomContent.setSize(Math.max(1, documentWidth - 2), Math.max(1, bottomDockHeight - 29));
            for (const panel of [timelineView, consoleView]) {
                panel.setXY(0, 0);
                panel.setSize(bottomContent.width, bottomContent.height);
            }
        }

        this.setBounds(inspectorDock, rightX, holder.y, rightWidth, availableHeight);
        const inspectorContent = inspectorDock.getChild("content").asCom;
        inspectorContent.setSize(Math.max(1, rightWidth - 2), Math.max(1, availableHeight - 29));
        for (const panel of [panels.inspector, referenceView]) {
            panel.setXY(0, 0);
            panel.setSize(inspectorContent.width, inspectorContent.height);
        }
        inspectorDock.getChild("tab2").asList.selectedIndex = this.inspectorPanelMode === "reference" ? 1 : 0;

        this.layoutSplitters({
            workspaceVisible,
            componentPreviewEnabled,
            leftWidth,
            documentX,
            documentWidth,
            rightX,
            libraryHeight,
            previewY,
            centerHeight,
            bottomDockVisible,
            availableHeight,
        });
        this.layoutPanelContents();
        this.options.afterLayout();
        this.setLayoutDebugAttributes();

        statusLine.setXY(holder.x, holder.y + availableHeight + 1);
        statusLine.setSize(availableWidth, 22);
    }

    cancelSplitterDrag(restore: boolean): boolean {
        const state = this.splitterDragState;
        this.cancelPendingSplitterFrame();
        if (!state) return false;
        if (restore) {
            if (state.kind === "left") this.preferredLeftWidth = state.startValue;
            else if (state.kind === "right") this.preferredRightWidth = state.startValue;
            else if (state.kind === "library") this.preferredLibraryHeight = state.startValue;
            else if (state.kind === "preview") this.preferredPreviewHeight = state.startValue;
            else if (state.kind === "bottom") this.preferredBottomHeight = state.startValue;
            else this.preferredLibraryTreeRatio = state.startValue;
        }
        this.splitterDragState = null;
        clearEditorCursor("drag", DOCK_SPLITTER_CURSOR_OWNER);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onSplitterMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onSplitterMouseUp);
        if (restore) this.layout();
        return true;
    }

    toggleDock(dock: "left" | "inspector"): void {
        const { libraryDock, inspectorDock } = this.options;
        if (dock === "left") {
            if (this.leftDockVisible) this.preferredLeftWidth = libraryDock.width;
            this.leftDockVisible = !this.leftDockVisible;
        } else {
            if (this.inspectorDockVisible) this.preferredRightWidth = inspectorDock.width;
            this.inspectorDockVisible = !this.inspectorDockVisible;
        }
        this.layout();
        this.save();
        const visible = dock === "left" ? this.leftDockVisible : this.inspectorDockVisible;
        this.options.setStatus(
            `${dock === "left" ? "左侧面板" : "属性面板"}已${visible ? "显示" : "隐藏"}。`,
        );
    }

    restore(): void {
        try {
            const value = JSON.parse(this.readWorkspaceLocalStorage() || "null") as {
                leftWidth?: unknown;
                rightWidth?: unknown;
                libraryHeight?: unknown;
                previewHeight?: unknown;
                bottomHeight?: unknown;
                libraryTreeRatio?: unknown;
                leftDockVisible?: unknown;
                inspectorDockVisible?: unknown;
                timelineVisible?: unknown;
                consoleVisible?: unknown;
            } | null;
            if (!value) return;
            if (Number.isFinite(value.leftWidth)) this.preferredLeftWidth = Number(value.leftWidth);
            if (Number.isFinite(value.rightWidth)) this.preferredRightWidth = Number(value.rightWidth);
            if (Number.isFinite(value.libraryHeight)) this.preferredLibraryHeight = Number(value.libraryHeight);
            if (Number.isFinite(value.previewHeight)) this.preferredPreviewHeight = Number(value.previewHeight);
            if (Number.isFinite(value.bottomHeight)) this.preferredBottomHeight = Number(value.bottomHeight);
            if (Number.isFinite(value.libraryTreeRatio)) {
                this.preferredLibraryTreeRatio = this.clamp(Number(value.libraryTreeRatio), 0.25, 0.75);
            }
            if (typeof value.leftDockVisible === "boolean") this.leftDockVisible = value.leftDockVisible;
            if (typeof value.inspectorDockVisible === "boolean") {
                this.inspectorDockVisible = value.inspectorDockVisible;
            }
            if (typeof value.timelineVisible === "boolean") this.timelineVisible = value.timelineVisible;
            if (typeof value.consoleVisible === "boolean") this.consoleVisible = value.consoleVisible;
            if (this.timelineVisible) this.consoleVisible = false;
        } catch {
            localStorage.removeItem(this.getWorkspaceLocalStorageKey());
        }
    }

    save(): void {
        try {
            const { libraryDock, previewDock, inspectorDock, bottomDock } = this.options;
            localStorage.setItem(this.getWorkspaceLocalStorageKey(), JSON.stringify({
                leftWidth: this.preferredLeftWidth ?? libraryDock.width,
                rightWidth: this.preferredRightWidth ?? inspectorDock.width,
                libraryHeight: this.preferredLibraryHeight ?? libraryDock.height,
                previewHeight: this.preferredPreviewHeight ?? previewDock.height,
                bottomHeight: this.preferredBottomHeight ?? (bottomDock.visible ? bottomDock.height : DESKTOP_TIMELINE_HEIGHT),
                libraryTreeRatio: this.preferredLibraryTreeRatio,
                leftDockVisible: this.leftDockVisible,
                inspectorDockVisible: this.inspectorDockVisible,
                timelineVisible: this.timelineVisible,
                consoleVisible: this.consoleVisible,
            }));
        } catch {
            // Layout persistence is optional and must not block authoring.
        }
    }

    applyDefaults(): void {
        this.preferredLeftWidth = null;
        this.preferredRightWidth = null;
        this.preferredLibraryHeight = null;
        this.preferredPreviewHeight = null;
        this.preferredBottomHeight = null;
        this.preferredLibraryTreeRatio = 137 / 283;
        this.leftDockVisible = true;
        this.inspectorDockVisible = true;
        this.hierarchyPanelMode = "hierarchy";
        this.inspectorPanelMode = "inspector";
        this.timelineVisible = false;
        this.consoleVisible = false;
    }

    reset(): void {
        this.applyDefaults();
        try {
            localStorage.removeItem(this.getWorkspaceLocalStorageKey());
            if (this.options.getWorkspaceName() === DEFAULT_BROWSER_WORKSPACE_ID) {
                localStorage.removeItem(DESKTOP_LAYOUT_STORAGE_KEY);
            }
        } catch {
            // Layout persistence is optional and must not block reset.
        }
        this.layout();
        this.options.setStatus("桌面布局已恢复默认设置。");
    }

    private createSplitter(name: string, kind: DockSplitterKind): fgui.GGraph {
        const splitter = new fgui.GGraph();
        splitter.name = name;
        splitter.touchable = true;
        splitter.drawRect(0, "#000000", "#505050");
        splitter.on(Laya.Event.MOUSE_DOWN, this, this.onSplitterMouseDown, [kind]);
        splitter.on(Laya.Event.ROLL_OVER, this, this.onSplitterMouseOver, [kind]);
        splitter.on(Laya.Event.ROLL_OUT, this, this.onSplitterMouseOut, [kind]);
        this.options.mainView.addChild(splitter);
        return splitter;
    }

    private getSplitterCursor(kind: DockSplitterKind): EditorCursorSpec {
        return kind === "left" || kind === "right" || kind === "libraryColumn"
            ? EDITOR_CURSORS.splitHorizontal
            : EDITOR_CURSORS.splitVertical;
    }

    private onSplitterMouseOver(kind: DockSplitterKind): void {
        this.hoveredSplitter = kind;
        setEditorCursor("hover", DOCK_SPLITTER_CURSOR_OWNER, this.getSplitterCursor(kind));
    }

    private onSplitterMouseOut(kind: DockSplitterKind): void {
        if (this.hoveredSplitter !== kind) return;
        this.hoveredSplitter = null;
        clearEditorCursor("hover", DOCK_SPLITTER_CURSOR_OWNER);
    }

    private layoutPanelContents(): void {
        const {
            panels,
            searchView,
            referenceView,
            transitionListView,
            timelineView,
            consoleView,
        } = this.options;
        const library = panels.library;
        const tree = library.getChild("treeView");
        const list = library.getChild("listView");
        const separator = library.getChild("sep");
        const slider = library.getChild("iconSize");
        const twoColumn = library.getChild("btnTwoColumn").asButton.selected;
        list.visible = separator.visible = slider.visible = twoColumn;
        if (!twoColumn && this.hoveredSplitter === "libraryColumn") {
            this.hoveredSplitter = null;
            clearEditorCursor("hover", DOCK_SPLITTER_CURSOR_OWNER);
        }
        const maxTreeWidth = Math.max(96, library.width - 104);
        const treeWidth = twoColumn
            ? this.clamp(Math.round(library.width * this.preferredLibraryTreeRatio), 96, maxTreeWidth)
            : library.width;
        tree.setSize(treeWidth, Math.max(1, library.height - tree.y));
        if (twoColumn) {
            const listX = tree.width + separator.width;
            const sliderX = Math.max(0, listX - 3);
            list.setXY(listX, list.y);
            slider.setXY(sliderX, Math.max(27, library.height - slider.height));
            slider.setSize(Math.max(1, library.width - sliderX), slider.height);
            list.setSize(Math.max(96, library.width - listX), Math.max(1, slider.y - list.y));
            separator.setXY(tree.width, separator.y);
            separator.setSize(Math.max(4, separator.width), Math.max(1, library.height - separator.y));
            this.options.onLibraryColumnsResized?.();
        }
        this.options.setDebugAttribute("data-fairy-editor-library-columns", twoColumn ? "two" : "one");

        const searchList = searchView.getChild("list");
        const searchSeparator = searchView.getChild("n12");
        const keyword = searchView.getChild("keyword");
        const find = searchView.getChild("find");
        const result = searchView.getChild("result");
        searchList.setSize(searchView.width, Math.max(1, searchView.height - 59));
        searchSeparator.setSize(searchView.width, searchSeparator.height);
        keyword.setSize(Math.max(80, searchView.width - 91), keyword.height);
        find.setXY(searchView.width - 61, find.y);
        result.setSize(Math.max(80, searchView.width - 52), result.height);

        const referenceList = referenceView.getChild("list");
        const referenceSeparator = referenceView.getChild("n12");
        const referenceSource = referenceView.getChild("source");
        const referenceFind = referenceView.getChild("find");
        const referenceReplaceTarget = referenceView.getChild("replaceTarget");
        const referenceReplace = referenceView.getChild("replace");
        const referenceResult = referenceView.getChild("result");
        referenceSeparator.setSize(referenceView.width, referenceSeparator.height);
        referenceSource.setSize(Math.max(80, referenceView.width - 119), referenceSource.height);
        referenceFind.setXY(referenceView.width - 78, referenceFind.y);
        if (referenceReplaceTarget) {
            referenceReplaceTarget.setSize(Math.max(80, referenceView.width - 119), referenceReplaceTarget.height);
        }
        if (referenceReplace) {
            referenceReplace.setXY(referenceView.width - 78, referenceReplace.y);
        }
        referenceResult.setSize(Math.max(80, referenceView.width - 30), referenceResult.height);
        const listTop = Math.max(111, Math.round(referenceSeparator.y + 1));
        referenceList.setXY(0, listTop);
        referenceList.setSize(referenceView.width, Math.max(1, referenceView.height - listTop));

        transitionListView.getChild("list").setSize(
            transitionListView.width,
            Math.max(1, transitionListView.height - 27),
        );
        transitionListView.getChild("n30").setSize(transitionListView.width, 1);
        transitionListView.getChild("rename").setXY(transitionListView.width - 87, 4);
        transitionListView.getChild("duplicate").setXY(transitionListView.width - 62, 4);
        transitionListView.getChild("delete").setXY(transitionListView.width - 35, 4);

        const hierarchy = panels.hierarchy;
        hierarchy.getChild("list").setSize(hierarchy.width, Math.max(1, hierarchy.height - 25));

        const documentPanel = panels.document;
        const documentContainer = documentPanel.getChild("docContainer");
        const documentBackground = documentPanel.getChild("docBg");
        const canvasWidth = Math.max(1, documentPanel.width - documentContainer.x - 1);
        const canvasHeight = Math.max(1, documentPanel.height - documentContainer.y - 1);
        documentContainer.setSize(canvasWidth, canvasHeight);
        documentBackground.setSize(canvasWidth, canvasHeight);
        documentPanel.getController("timelineMode").selectedIndex = this.timelineVisible ? 1 : 0;

        // Keep left toolbars inside DocumentView bounds on compact/short viewports so they never overlap statusLine.
        const objToolbar = documentPanel.getChild("objToolbar");
        const alignToolbar = documentPanel.getChild("alignToolbar");
        if (objToolbar && alignToolbar) {
            const availToolbarHeight = Math.max(160, documentPanel.height - 110);
            if (this.timelineVisible) {
                objToolbar.setScale(1, 1);
                const alignScale = Math.min(1, availToolbarHeight / 316);
                alignToolbar.setScale(alignScale, alignScale);
                alignToolbar.setXY(3, 107);
            } else {
                const stripScale = Math.min(1, availToolbarHeight / 566);
                objToolbar.setScale(stripScale, stripScale);
                objToolbar.setXY(3, 107);
                alignToolbar.setScale(stripScale, stripScale);
                alignToolbar.setXY(3, 107 + Math.round(249 * stripScale));
            }
        }

        const consoleBg = consoleView.getChild("consoleOpaqueBackground");
        consoleBg?.setXY(0, 0);
        consoleBg?.setSize(consoleView.width, consoleView.height);
        const consoleWidth = Math.max(1, consoleView.width);
        const consoleList = consoleView.getChild("list").asList;
        consoleList.setSize(consoleWidth, Math.max(1, consoleView.height - 27));
        for (let index = 0; index < consoleList.numChildren; index += 1) {
            const item = consoleList.getChildAt(index);
            item.setSize(consoleWidth, item.height);
        }
        consoleView.getChild("n12").setSize(consoleWidth, 1);
        consoleView.getChild("btnCopy").setXY(Math.max(4, consoleWidth - 56), 2);
        consoleView.getChild("btnClear").setXY(Math.max(30, consoleWidth - 29), 2);
        this.options.setDebugAttribute(
            "data-fairy-editor-timeline",
            `${this.timelineVisible ? "open" : "closed"}:${this.options.getSelectedTransitionName() || "none"}`,
        );
        this.options.setDebugAttribute(
            "data-fairy-editor-console",
            this.consoleVisible ? "open" : "closed",
        );
    }

    private layoutSplitters(layout: {
        workspaceVisible: boolean;
        componentPreviewEnabled: boolean;
        leftWidth: number;
        documentX: number;
        documentWidth: number;
        rightX: number;
        libraryHeight: number;
        previewY: number;
        centerHeight: number;
        bottomDockVisible: boolean;
        availableHeight: number;
    }): void {
        const { holder, mainView } = this.options;
        const left = this.splitters.left;
        left.visible = layout.workspaceVisible && this.leftDockVisible;
        left.setXY(holder.x + layout.leftWidth, holder.y);
        left.setSize(DESKTOP_PANEL_GAP, layout.availableHeight);

        const right = this.splitters.right;
        right.visible = layout.workspaceVisible && this.inspectorDockVisible;
        right.setXY(layout.rightX - DESKTOP_PANEL_GAP, holder.y);
        right.setSize(DESKTOP_PANEL_GAP, layout.availableHeight);

        const library = this.splitters.library;
        library.visible = layout.workspaceVisible && this.leftDockVisible;
        library.setXY(holder.x, holder.y + layout.libraryHeight);
        library.setSize(layout.leftWidth, DESKTOP_PANEL_GAP);

        const preview = this.splitters.preview;
        preview.visible = layout.workspaceVisible && this.leftDockVisible && layout.componentPreviewEnabled;
        preview.setXY(holder.x, layout.previewY - DESKTOP_PANEL_GAP);
        preview.setSize(layout.leftWidth, DESKTOP_PANEL_GAP);

        const bottom = this.splitters.bottom;
        bottom.visible = layout.workspaceVisible && layout.bottomDockVisible;
        bottom.setXY(layout.documentX, holder.y + layout.centerHeight);
        bottom.setSize(layout.documentWidth, DESKTOP_PANEL_GAP);

        for (const splitter of Object.values(this.splitters)) {
            mainView.setChildIndex(splitter, mainView.numChildren - 1);
        }
        if (
            this.hoveredSplitter
            && this.hoveredSplitter !== "libraryColumn"
            && !this.splitters[this.hoveredSplitter].visible
        ) {
            this.hoveredSplitter = null;
            clearEditorCursor("hover", DOCK_SPLITTER_CURSOR_OWNER);
        }
    }

    private onSplitterMouseDown(kind: DockSplitterKind, event: Laya.Event): void {
        if (event.button !== 0) return;
        event.stopPropagation();
        this.cancelSplitterDrag(false);
        const { libraryDock, previewDock, inspectorDock, bottomDock } = this.options;
        this.splitterDragState = {
            kind,
            startStageX: event.stageX,
            startStageY: event.stageY,
            startValue: kind === "left"
                ? libraryDock.width
                : kind === "right"
                    ? inspectorDock.width
                    : kind === "library"
                        ? libraryDock.height
                        : kind === "preview"
                            ? previewDock.height
                            : kind === "bottom"
                                ? bottomDock.height
                                : this.preferredLibraryTreeRatio,
        };
        setEditorCursor("drag", DOCK_SPLITTER_CURSOR_OWNER, this.getSplitterCursor(kind));
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onSplitterMouseMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onSplitterMouseUp);
        this.options.setDebugAttribute("data-fairy-editor-splitter", `${kind}:active`);
    }

    private onSplitterMouseMove(event: Laya.Event): void {
        if (!this.splitterDragState) return;
        this.pendingSplitterPointer = { stageX: event.stageX, stageY: event.stageY };
        this.scheduleSplitterUpdate();
    }

    private scheduleSplitterUpdate(): void {
        if (typeof requestAnimationFrame === "function") {
            if (this.splitterRafId === null) {
                this.splitterRafId = requestAnimationFrame(() => {
                    this.splitterRafId = null;
                    this.flushPendingSplitterUpdate();
                });
            }
            return;
        }
        this.flushPendingSplitterUpdate();
    }

    private flushPendingSplitterUpdate(): void {
        const pointer = this.pendingSplitterPointer;
        this.cancelPendingSplitterFrame();
        if (pointer && this.splitterDragState) {
            this.applySplitterPointer(pointer.stageX, pointer.stageY);
        }
    }

    private cancelPendingSplitterFrame(): void {
        this.pendingSplitterPointer = null;
        if (this.splitterRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.splitterRafId);
        }
        this.splitterRafId = null;
    }

    private applySplitterPointer(stageX: number, stageY: number): void {
        const state = this.splitterDragState;
        if (!state) return;
        const { holder, panels, libraryDock, previewDock, inspectorDock } = this.options;
        const dx = stageX - state.startStageX;
        const dy = stageY - state.startStageY;
        const availableWidth = Math.max(720, holder.width);
        const availableHeight = Math.max(420, holder.height);
        let changed = false;
        if (state.kind === "left") {
            const occupiedRight = this.inspectorDockVisible ? inspectorDock.width + DESKTOP_PANEL_GAP : 0;
            const max = Math.min(
                LEFT_PANEL_MAX_WIDTH,
                availableWidth - occupiedRight - MIN_DOCUMENT_WIDTH - DESKTOP_PANEL_GAP,
            );
            const next = Math.round(this.clamp(
                state.startValue + dx,
                LEFT_PANEL_MIN_WIDTH,
                Math.max(LEFT_PANEL_MIN_WIDTH, max),
            ));
            changed = this.preferredLeftWidth !== next;
            this.preferredLeftWidth = next;
        } else if (state.kind === "right") {
            const occupiedLeft = this.leftDockVisible ? libraryDock.width + DESKTOP_PANEL_GAP : 0;
            const max = Math.min(
                RIGHT_PANEL_MAX_WIDTH,
                availableWidth - occupiedLeft - MIN_DOCUMENT_WIDTH - DESKTOP_PANEL_GAP,
            );
            const next = Math.round(this.clamp(
                state.startValue - dx,
                RIGHT_PANEL_MIN_WIDTH,
                Math.max(RIGHT_PANEL_MIN_WIDTH, max),
            ));
            changed = this.preferredRightWidth !== next;
            this.preferredRightWidth = next;
        } else if (state.kind === "library") {
            const componentPreviewEnabled = true;
            const max = availableHeight
                - (componentPreviewEnabled ? previewDock.height : 0)
                - MIN_HIERARCHY_DOCK_HEIGHT
                - DESKTOP_PANEL_GAP * (componentPreviewEnabled ? 2 : 1);
            const next = Math.round(this.clamp(
                state.startValue + dy,
                MIN_LEFT_STACK_PANEL_HEIGHT,
                Math.max(MIN_LEFT_STACK_PANEL_HEIGHT, max),
            ));
            changed = this.preferredLibraryHeight !== next;
            this.preferredLibraryHeight = next;
        } else if (state.kind === "preview") {
            const max = availableHeight
                - libraryDock.height
                - MIN_HIERARCHY_DOCK_HEIGHT
                - DESKTOP_PANEL_GAP * 2;
            const next = Math.round(this.clamp(
                state.startValue - dy,
                MIN_LEFT_STACK_PANEL_HEIGHT,
                Math.max(MIN_LEFT_STACK_PANEL_HEIGHT, max),
            ));
            changed = this.preferredPreviewHeight !== next;
            this.preferredPreviewHeight = next;
        } else if (state.kind === "bottom") {
            const max = Math.max(120, availableHeight - 200);
            const next = Math.round(this.clamp(state.startValue - dy, 120, max));
            changed = this.preferredBottomHeight !== next;
            this.preferredBottomHeight = next;
        } else {
            const libWidth = Math.max(200, panels.library.width);
            const next = this.clamp(
                state.startValue + dx / libWidth,
                96 / libWidth,
                Math.max(96 / libWidth, (libWidth - 104) / libWidth),
            );
            changed = Math.abs(next - this.preferredLibraryTreeRatio) >= 1e-5;
            this.preferredLibraryTreeRatio = next;
        }
        if (changed) this.layout();
    }

    private onSplitterMouseUp(): void {
        const state = this.splitterDragState;
        if (!state) return;
        this.flushPendingSplitterUpdate();
        this.splitterDragState = null;
        clearEditorCursor("drag", DOCK_SPLITTER_CURSOR_OWNER);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onSplitterMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onSplitterMouseUp);
        this.save();
        const { libraryDock, previewDock, inspectorDock, bottomDock } = this.options;
        this.options.setDebugAttribute(
            "data-fairy-editor-splitter",
            `${state.kind}:${Math.round(
                state.kind === "left"
                    ? libraryDock.width
                    : state.kind === "right"
                        ? inspectorDock.width
                        : state.kind === "library"
                            ? libraryDock.height
                            : state.kind === "preview"
                                ? previewDock.height
                                : state.kind === "bottom"
                                    ? bottomDock.height
                                    : this.preferredLibraryTreeRatio * 100,
            )}`,
        );
    }

    private setLayoutDebugAttributes(): void {
        const { panels, hierarchyDock, libraryDock, previewDock, inspectorDock } = this.options;
        this.options.setDebugAttribute("data-fairy-editor-layout", "desktop_three_column");
        this.options.setDebugAttribute("data-fairy-editor-layout-library", this.formatBounds(libraryDock));
        this.options.setDebugAttribute("data-fairy-editor-layout-hierarchy", this.formatBounds(hierarchyDock));
        this.options.setDebugAttribute("data-fairy-editor-layout-preview", this.formatBounds(previewDock));
        this.options.setDebugAttribute("data-fairy-editor-layout-document", this.formatBounds(panels.document));
        this.options.setDebugAttribute("data-fairy-editor-layout-inspector", this.formatBounds(inspectorDock));
        this.options.setDebugAttribute("data-fairy-editor-left-top-panel", this.leftTopPanelMode);
        this.options.setDebugAttribute("data-fairy-editor-hierarchy-panel", this.hierarchyPanelMode);
        this.options.setDebugAttribute("data-fairy-editor-inspector-panel", this.inspectorPanelMode);
        this.options.setDebugAttribute(
            "data-fairy-editor-component-preview",
            this.options.getComponentPreviewEnabled() ? "enabled" : "disabled",
        );
        this.options.setDebugAttribute(
            "data-fairy-editor-docks",
            `left=${this.leftDockVisible ? "open" : "closed"},inspector=${this.inspectorDockVisible ? "open" : "closed"}`,
        );
    }

    private getWorkspaceLocalStorageKey(): string {
        return `${DESKTOP_LAYOUT_STORAGE_KEY}:${this.options.getWorkspaceName()}`;
    }

    private readWorkspaceLocalStorage(): string | null {
        const scoped = localStorage.getItem(this.getWorkspaceLocalStorageKey());
        if (scoped !== null) return scoped;
        return this.options.getWorkspaceName() === DEFAULT_BROWSER_WORKSPACE_ID
            ? localStorage.getItem(DESKTOP_LAYOUT_STORAGE_KEY)
            : null;
    }

    private setBounds(object: fgui.GObject, x: number, y: number, width: number, height: number): void {
        object.setXY(x, y);
        object.setSize(width, height);
    }

    private formatBounds(object: fgui.GObject): string {
        return [
            Math.round(object.x),
            Math.round(object.y),
            Math.round(object.width),
            Math.round(object.height),
        ].join(",");
    }

    private clamp(value: number, min: number, max: number): number {
        return Math.max(min, Math.min(max, value));
    }
}
