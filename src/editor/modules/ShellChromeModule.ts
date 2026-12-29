import { EditorTextInput } from "../ui/EditorUiExtensions";
import type { EditorActionId } from "../EditorShellConfig";
import type { DesktopConsoleLevel } from "../runtime/DesktopConsoleLog";
import {
    setButtonChromeDecorativeUntouchable,
    setDisplayObjectDrawCallOptimize,
    setDisplayObjectHitTestPrior,
} from "../runtime/DisplayQuality";
import type { DesktopLayoutPanels } from "../ui/DesktopLayoutController";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type {
    EditorToolMenuContribution,
    EditorToolMenuProvider,
    FairyGuiEditorWorkbenchHost,
} from "../workbench/EditorShellModuleHost";

export const SHELL_CHROME_SERVICE = "fairygui.shell-chrome";

export class EditorShellChrome {
    readonly holder: fgui.GObject;
    readonly menuBar: fgui.GComponent;
    readonly toolbar: fgui.GComponent;
    readonly startScene: fgui.GComponent;
    readonly statusLine: fgui.GButton;
    readonly panels: DesktopLayoutPanels;
    readonly favoritesView: fgui.GComponent;
    readonly searchView: fgui.GComponent;
    readonly searchInput: fgui.GTextInput;
    readonly libraryDock: fgui.GComponent;
    readonly hierarchyDock: fgui.GComponent;
    readonly previewDock: fgui.GComponent;
    readonly inspectorDock: fgui.GComponent;
    readonly bottomDock: fgui.GComponent;
    readonly bottomDockCloseButton: fgui.GButton;
    readonly referenceView: fgui.GComponent;
    readonly referenceInput: fgui.GTextInput;
    readonly referenceReplaceInput: fgui.GTextInput;
    readonly transitionListView: fgui.GComponent;
    readonly testView: fgui.GComponent;
    readonly timelineView: fgui.GComponent;
    readonly consoleView: fgui.GComponent;

    private readonly roots: fgui.GComponent[];
    private readonly actions = new Map<EditorActionId, () => void>();
    private readonly toolMenuContributions = new Map<string, EditorToolMenuContribution>();
    private readonly toolMenuProviders = new Set<EditorToolMenuProvider>();
    private statusReporter: ((message: string, level: DesktopConsoleLevel) => void) | null = null;
    private transientStatusReporter: ((message: string) => void) | null = null;
    private layoutRequester: (() => void) | null = null;
    private readonly layoutParticipants = new Set<() => void>();
    private readonly debugAttributeValues = new Map<string, string>();
    private savingState = false;
    private disposed = false;

    constructor(readonly mainView: fgui.GComponent) {
        this.holder = this.requireChild(mainView, "holder");
        this.menuBar = this.requireChild(mainView, "menuBar").asCom;
        this.toolbar = this.requireChild(mainView, "toolbar").asCom;
        this.startScene = this.requireChild(mainView, "startScene").asCom;
        this.statusLine = this.requireChild(mainView, "logItem").asButton;
        this.statusLine.changeStateOnClick = false;
        this.panels = this.createPanels();

        this.favoritesView = this.createPanel("FavoritesView", "desktopFavoritesView");
        this.favoritesView.visible = false;
        this.searchView = this.createPanel("SearchView", "desktopSearchView");
        this.searchView.visible = false;
        this.searchInput = (this.searchView.getChild("keyword") as EditorTextInput).input;

        this.referenceView = this.createPanel("ReferenceView", "desktopReferenceView");
        this.referenceView.visible = false;
        this.referenceView.getController("c1").selectedIndex = 0;
        this.referenceView.getChild("showReplace").visible = true;
        this.referenceInput = (this.referenceView.getChild("source") as EditorTextInput).input;
        this.referenceReplaceInput = (this.referenceView.getChild("replaceTarget") as EditorTextInput).input;

        this.transitionListView = this.createPanel("TransitionListView", "desktopTransitionListView");
        this.transitionListView.visible = false;
        this.transitionListView.getChild("list").asList.selectionMode = fgui.ListSelectionMode.Single;

        this.timelineView = this.createPanel("TimelineView", "desktopTimelineView");
        this.timelineView.visible = false;
        this.consoleView = this.createPanel("ConsoleView", "desktopConsoleView");
        this.consoleView.visible = false;
        const consoleBg = new fgui.GGraph();
        consoleBg.name = "consoleOpaqueBackground";
        consoleBg.touchable = false;
        consoleBg.drawRect(0, "#292828", "#383838");
        this.consoleView.addChildAt(consoleBg, 0);

        this.libraryDock = this.createLibraryDock();
        this.hierarchyDock = this.createHierarchyDock();
        this.previewDock = this.createPreviewDock();
        this.inspectorDock = this.createInspectorDock();
        const bottomDock = this.createBottomDock();
        this.bottomDock = bottomDock.dock;
        this.bottomDockCloseButton = bottomDock.closeButton;

        for (const chromePanel of [
            this.menuBar,
            this.toolbar,
            this.libraryDock,
            this.hierarchyDock,
            this.inspectorDock,
            this.bottomDock,
        ]) {
            setDisplayObjectDrawCallOptimize(chromePanel, true);
        }

        this.testView = this.createPanel("TestView", "desktopTestView");
        this.testView.visible = false;
        mainView.addChild(this.testView);

        this.configureShellHitTestPruning();

        this.roots = [
            this.libraryDock,
            this.hierarchyDock,
            this.previewDock,
            this.panels.document,
            this.testView,
            this.inspectorDock,
            this.bottomDock,
        ];
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.actions.clear();
        this.toolMenuContributions.clear();
        this.toolMenuProviders.clear();
        this.statusReporter = null;
        this.layoutRequester = null;
        this.layoutParticipants.clear();
        this.debugAttributeValues.clear();
        for (const panel of this.roots) {
            panel.removeFromParent();
            panel.dispose();
        }
    }

    bindStatusReporter(reporter: (message: string, level: DesktopConsoleLevel) => void): () => void {
        if (this.statusReporter) throw new Error("Shell status reporter is already bound.");
        this.statusReporter = reporter;
        return () => {
            if (this.statusReporter === reporter) this.statusReporter = null;
        };
    }

    bindTransientStatusReporter(reporter: (message: string) => void): () => void {
        if (this.transientStatusReporter) throw new Error("Shell transient status reporter is already bound.");
        this.transientStatusReporter = reporter;
        return () => {
            if (this.transientStatusReporter === reporter) this.transientStatusReporter = null;
        };
    }

    bindLayoutRequester(requester: () => void): () => void {
        if (this.layoutRequester) throw new Error("Shell layout requester is already bound.");
        this.layoutRequester = requester;
        return () => {
            if (this.layoutRequester === requester) this.layoutRequester = null;
        };
    }

    requestLayout(): void {
        this.layoutRequester?.();
    }

    registerLayoutParticipant(participant: () => void): () => void {
        this.layoutParticipants.add(participant);
        return () => this.layoutParticipants.delete(participant);
    }

    notifyLayout(): void {
        for (const participant of this.layoutParticipants) participant();
    }

    setStatus(message: string, level: DesktopConsoleLevel = "info"): void {
        if (this.statusReporter) {
            this.statusReporter(message, level);
            return;
        }
        this.statusLine.title = message;
        this.setDebugAttribute("data-fairy-editor-status", message);
    }

    setTransientStatus(message: string): void {
        if (this.transientStatusReporter) {
            this.transientStatusReporter(message);
            return;
        }
        this.statusLine.title = message;
        this.setDebugAttribute("data-fairy-editor-status", message);
    }

    setDebugAttribute(name: string, value: string): void {
        if (this.disposed) return;
        if (this.debugAttributeValues.get(name) === value) return;
        this.debugAttributeValues.set(name, value);
        if (typeof document !== "undefined" && document.body) document.body.setAttribute(name, value);
    }

    isSaving(): boolean {
        return this.savingState;
    }

    setSaving(saving: boolean): void {
        if (this.disposed) return;
        this.savingState = saving;
        this.setDebugAttribute("data-fairy-editor-saving", String(saving));
    }

    registerActions(ids: EditorActionId[], handler: () => void): () => void {
        if (this.disposed) throw new Error("Shell chrome is disposed.");
        for (const id of ids) {
            if (this.actions.has(id)) throw new Error(`Editor action ${id} is already registered.`);
            this.actions.set(id, handler);
        }
        return () => {
            for (const id of ids) {
                if (this.actions.get(id) === handler) this.actions.delete(id);
            }
        };
    }

    runAction(id: EditorActionId): boolean {
        const handler = this.actions.get(id);
        if (!handler) return false;
        handler();
        return true;
    }

    hasAction(id: EditorActionId): boolean {
        return this.actions.has(id);
    }

    registerToolMenuContribution(contribution: EditorToolMenuContribution): () => void {
        if (this.disposed) throw new Error("Shell chrome is disposed.");
        if (this.toolMenuContributions.has(contribution.id)) {
            throw new Error(`Editor tool contribution ${contribution.id} is already registered.`);
        }
        this.toolMenuContributions.set(contribution.id, contribution);
        return () => {
            if (this.toolMenuContributions.get(contribution.id) === contribution) {
                this.toolMenuContributions.delete(contribution.id);
            }
        };
    }

    registerToolMenuProvider(provider: EditorToolMenuProvider): () => void {
        if (this.disposed) throw new Error("Shell chrome is disposed.");
        this.toolMenuProviders.add(provider);
        return () => this.toolMenuProviders.delete(provider);
    }

    getToolMenuContributions(): EditorToolMenuContribution[] {
        return [...this.toolMenuContributions.values()];
    }

    getToolMenuProviders(): EditorToolMenuProvider[] {
        return [...this.toolMenuProviders];
    }

    private createPanels(): DesktopLayoutPanels {
        const panels: DesktopLayoutPanels = {
            library: this.createPanel("LibraryView", "projectLibraryView"),
            document: this.createPanel("DocumentView", "projectDocumentView"),
            preview: this.createPanel("PreviewView", "projectPreviewView"),
            hierarchy: this.createPanel("HierarchyView", "projectHierarchyView"),
            inspector: this.createPanel("InspectorView", "projectInspectorView"),
        };
        for (const panel of Object.values(panels)) this.mainView.addChild(panel);
        return panels;
    }

    private createPanel(componentName: string, objectName: string): fgui.GComponent {
        const panel = fgui.UIPackage.createObject("Builder", componentName).asCom;
        panel.name = objectName;
        return panel;
    }

    private hideDockTabScrollBars(dock: fgui.GComponent): void {
        for (const tabName of ["tab", "tab2"]) {
            const scrollPane = dock.getChild(tabName)?.asCom?.scrollPane as unknown as {
                _hzScrollBar?: fgui.GObject | null;
                _vtScrollBar?: fgui.GObject | null;
            } | null;
            if (!scrollPane) continue;
            if (scrollPane._hzScrollBar) {
                scrollPane._hzScrollBar.displayObject?.removeSelf?.();
                scrollPane._hzScrollBar.dispose?.();
                scrollPane._hzScrollBar = null;
            }
            if (scrollPane._vtScrollBar) {
                scrollPane._vtScrollBar.displayObject?.removeSelf?.();
                scrollPane._vtScrollBar.dispose?.();
                scrollPane._vtScrollBar = null;
            }
        }
    }

    private createLibraryDock(): fgui.GComponent {
        const dock = this.createPanel("ViewGrid", "desktopLibraryDock");
        this.panels.library.getChild("btnTwoColumn").asButton.selected = false;
        dock.getController("tabLayout").selectedIndex = 1;
        const content = dock.getChild("content").asCom;
        for (const panel of [this.panels.library, this.favoritesView, this.searchView]) content.addChild(panel);
        const tabs = dock.getChild("tab2").asList;
        tabs.removeChildrenToPool();
        tabs.selectionMode = fgui.ListSelectionMode.Single;
        for (const [title, mode, icon] of [
            ["资源", "library", "panel_lib"],
            ["收藏", "favorites", "panel_favorite"],
            ["搜索", "search", "panel_search"],
        ] as const) {
            const item = tabs.addItemFromPool().asButton;
            item.title = title;
            item.icon = fgui.UIPackage.getItemURL("Builder", icon);
            item.data = mode;
        }
        tabs.selectedIndex = 0;
        this.hideDockTabScrollBars(dock);
        this.mainView.addChild(dock);
        return dock;
    }

    private createHierarchyDock(): fgui.GComponent {
        const dock = this.createPanel("ViewGrid", "desktopHierarchyDock");
        dock.getController("tabLayout").selectedIndex = 1;
        const content = dock.getChild("content").asCom;
        content.addChild(this.panels.hierarchy);
        content.addChild(this.transitionListView);
        const tabs = dock.getChild("tab2").asList;
        tabs.removeChildrenToPool();
        tabs.selectionMode = fgui.ListSelectionMode.Single;
        for (const [title, mode, icon] of [
            ["显示列表", "hierarchy", "panel_hierarchy"],
            ["动效", "transition", "panel_transitions"],
        ] as const) {
            const tab = tabs.addItemFromPool().asButton;
            tab.title = title;
            tab.icon = fgui.UIPackage.getItemURL("Builder", icon);
            tab.data = mode;
        }
        tabs.selectedIndex = 0;

        for (const name of ["status", "rename", "btnRelationDisabled", "btnShowAllInvisibles"]) {
            this.panels.hierarchy.getChild(name).visible = true;
        }
        this.panels.hierarchy.getChild("warnings").visible = false;
        const searchBar = this.panels.hierarchy.getChild("searchBar").asButton;
        searchBar.title = "";
        searchBar.visible = false;
        this.panels.hierarchy.getChild("list").tooltips = "选中显示列表后直接键入可搜索，Backspace 删除，Esc 清空";
        this.panels.hierarchy.getChild("status").tooltips = "隐藏/显示全部元件（仅设计期有效）";
        this.panels.hierarchy.getChild("lock").tooltips = "锁定/解锁全部元件";
        this.mainView.addChild(dock);
        return dock;
    }

    private createPreviewDock(): fgui.GComponent {
        const dock = this.createPanel("ViewGrid", "desktopPreviewDock");
        dock.getController("tabLayout").selectedIndex = 1;
        dock.getChild("content").asCom.addChild(this.panels.preview);
        const tabs = dock.getChild("tab2").asList;
        tabs.removeChildrenToPool();
        tabs.selectionMode = fgui.ListSelectionMode.Single;
        const tab = tabs.addItemFromPool().asButton;
        tab.title = "预览";
        tab.icon = fgui.UIPackage.getItemURL("Builder", "panel_preview");
        tab.data = "preview";
        tabs.selectedIndex = 0;
        this.hideDockTabScrollBars(dock);
        this.mainView.addChild(dock);
        return dock;
    }

    private createInspectorDock(): fgui.GComponent {
        const dock = this.createPanel("ViewGrid", "desktopInspectorDock");
        dock.getController("tabLayout").selectedIndex = 1;
        const content = dock.getChild("content").asCom;
        content.addChild(this.panels.inspector);
        content.addChild(this.referenceView);
        const tabs = dock.getChild("tab2").asList;
        tabs.removeChildrenToPool();
        tabs.selectionMode = fgui.ListSelectionMode.Single;
        for (const [title, mode, icon] of [
            ["检查器", "inspector", "panel_inspector"],
            ["引用", "reference", "panel_reference"],
        ] as const) {
            const tab = tabs.addItemFromPool().asButton;
            tab.title = title;
            tab.icon = fgui.UIPackage.getItemURL("Builder", icon);
            tab.data = mode;
        }
        tabs.selectedIndex = 0;
        this.hideDockTabScrollBars(dock);
        this.mainView.addChild(dock);
        return dock;
    }

    private createBottomDock(): { dock: fgui.GComponent; closeButton: fgui.GButton } {
        const dock = this.createPanel("ViewGrid", "desktopBottomDock");
        dock.getController("tabLayout").selectedIndex = 1;
        const bg = new fgui.GGraph();
        bg.name = "bottomDockOpaqueBackground";
        bg.touchable = false;
        bg.drawRect(0, "#292828", "#383838");
        dock.addChildAt(bg, 0);
        const content = dock.getChild("content").asCom;
        content.addChild(this.timelineView);
        content.addChild(this.consoleView);
        const tabs = dock.getChild("tab2").asList;
        tabs.removeChildrenToPool();
        tabs.selectionMode = fgui.ListSelectionMode.Single;
        for (const [title, mode, icon] of [
            ["时间轴", "timeline", "panel_timeline"],
            ["控制台", "console", "panel_console"],
        ] as const) {
            const tab = tabs.addItemFromPool().asButton;
            tab.title = title;
            tab.icon = fgui.UIPackage.getItemURL("Builder", icon);
            tab.data = mode;
        }
        tabs.selectedIndex = 0;
        const closeButton = fgui.UIPackage.createObject("Basic", "Button").asButton;
        closeButton.name = "bottomDockClose";
        closeButton.title = "×";
        closeButton.setSize(22, 20);
        closeButton.tooltips = "关闭底部面板";
        dock.addChild(closeButton);
        this.hideDockTabScrollBars(dock);
        dock.visible = false;
        this.mainView.addChild(dock);
        return { dock, closeButton };
    }

    private configureShellHitTestPruning(): void {
        const boundedContainers: Array<fgui.GObject | null | undefined> = [
            this.menuBar,
            this.toolbar,
            this.libraryDock,
            this.hierarchyDock,
            this.previewDock,
            this.inspectorDock,
            this.bottomDock,
            this.panels.document,
            this.testView,
            this.panels.document.getChild("objToolbar"),
            this.panels.document.getChild("alignToolbar"),
            this.panels.document.getChild("tabs"),
            this.panels.document.getChild("controllerPanel"),
        ];
        for (const dock of [
            this.libraryDock,
            this.hierarchyDock,
            this.previewDock,
            this.inspectorDock,
            this.bottomDock,
        ]) {
            const tabList = dock.getChild("tab2")?.asList;
            if (!tabList) continue;
            boundedContainers.push(tabList);
            for (let index = 0; index < tabList.numChildren; index += 1) {
                setButtonChromeDecorativeUntouchable(tabList.getChildAt(index));
            }
        }
        for (const container of boundedContainers) {
            setDisplayObjectHitTestPrior(container, true);
        }
        for (const bar of [
            this.toolbar,
            this.panels.document.getChild("objToolbar")?.asCom,
            this.panels.document.getChild("alignToolbar")?.asCom,
        ]) {
            if (!bar) continue;
            for (let index = 0; index < bar.numChildren; index += 1) {
                const child = bar.getChildAt(index);
                if (typeof fgui.GButton === "function" && child instanceof fgui.GButton) {
                    setButtonChromeDecorativeUntouchable(child);
                }
            }
        }
        for (const docButtonName of ["arrow", "hand"] as const) {
            setButtonChromeDecorativeUntouchable(this.panels.document.getChild(docButtonName));
        }
        for (const decorativeName of ["tabBar", "n89", "n90", "n3"] as const) {
            const child = this.panels.document.getChild(decorativeName);
            if (child && child.touchable) child.touchable = false;
        }
        for (const decorativeName of ["n26", "n28", "n30", "n33"] as const) {
            const child = this.panels.hierarchy.getChild(decorativeName);
            if (child && child.touchable) child.touchable = false;
        }
    }

    private requireChild(parent: fgui.GComponent, name: string): fgui.GObject {
        const child = parent.getChild(name);
        if (!child) throw new Error(`Missing required UI child "${name}" in ${parent.name || parent.resourceURL}.`);
        return child;
    }
}

export function createShellChromeModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: "fairygui.shell-chrome",
        hotReloadable: false,
        activate(context) {
            const chrome = new EditorShellChrome(context.host.mainView);
            context.provideService(SHELL_CHROME_SERVICE, chrome);
            return () => chrome.dispose();
        },
    };
}
