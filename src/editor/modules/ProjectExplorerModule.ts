import {
    getProjectResourceUrl,
    parseProjectResourceUrl,
    queryProjectResourceReferences,
    type ProjectResourceReference,
} from "../commands/HighRiskAuthoringTransactions";
import type { ShellEventListener, ShellEventTarget } from "../EditorShellConfig";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotComponent,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
} from "../model/ProjectSnapshot";
import {
    getDesktopDocumentTabId,
} from "../runtime/DesktopDocumentTabs";
import {
    searchDesktopProject,
    type DesktopProjectSearchResult,
} from "../runtime/DesktopProjectSearch";
import type { EditorResourceSelector } from "../model/EditorCommand";
import {
    LibraryController,
} from "../ui/LibraryController";
import {
    ProjectTreeInteractionController,
    type ExternalLibraryDropTarget,
    type HierarchyDropTarget,
    type HierarchyItemData,
    type LibraryDragState,
    type LibraryFolderDropTarget,
    type LibraryItemData,
    type HierarchyDragState,
} from "../ui/ProjectTreeInteractionController";
import { ResourcePreviewController } from "../ui/ResourcePreviewController";
import { setOverflowButtonTitle } from "../ui/EditorFormControls";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";
import { DOCUMENT_AUTHORING_SERVICE, EditorDocumentAuthoring } from "./DocumentAuthoringModule";
import { EditorProjectSession, PROJECT_SESSION_SERVICE } from "./ProjectSessionModule";
import { EditorShellChrome, SHELL_CHROME_SERVICE } from "./ShellChromeModule";

export const PROJECT_EXPLORER_SERVICE = "fairygui.project-explorer";

const DISPLAY_NODE_ICONS: Record<string, string> = {
    GButton: "icon_button",
    GComboBox: "icon_combobox",
    GComponent: "icon_component",
    GGraph: "icon_graph",
    GGroup: "icon_group",
    GImage: "icon_image",
    GLabel: "icon_label",
    GList: "icon_list",
    GLoader: "icon_loader",
    GLoader3D: "icon_loader3D",
    GMovieClip: "icon_movieclip",
    GProgressBar: "icon_progressbar",
    GRichTextField: "icon_richtext",
    GScrollBar: "icon_scrollbar",
    GSlider: "icon_slider",
    GTextField: "icon_text",
    GTextInput: "icon_inputtext",
    GTree: "icon_list",
};

export type ProjectExplorerPanelMode = "library" | "favorites" | "search";

export type ProjectExplorerEvents = {
    editPackageGroups(): void;
    applyLibrarySelection(data: LibraryItemData, preserveResourceSelection: boolean): void;
    clearLibrarySelection(): void;
    resourceViewStateChanged(): void;
    showLibraryContextMenu(cell: fgui.GComponent, data: LibraryItemData): void;
    showHierarchyContextMenu(cell: fgui.GComponent, data: HierarchyItemData): void;
    openLibraryItem(data: Extract<LibraryItemData, { kind: "component" | "resource" }>): void;
    openHierarchyNode(data: HierarchyItemData): void;
    applyLibraryFolderMove(selectors: EditorResourceSelector[], toPath: string): Promise<void>;
    resolveExternalLibraryDropTarget?: (
        stageX: number,
        stageY: number,
        data: Extract<LibraryItemData, { kind: "component" | "resource" }>,
    ) => ExternalLibraryDropTarget | null;
    getComponentPreviewEnabled(): boolean;
    setComponentPreviewEnabled(enabled: boolean): void;
    activateDocument(packageId: string, componentId: string): boolean;
    documentSelectionChanged(): void;
    deactivateTimelineKeyboard(): void;
    showLeftPanel(mode: ProjectExplorerPanelMode, ensureVisible: boolean): void;
    showReferencePanel(): void;
    replaceResourceReferences?: (
        from: EditorResourceSelector,
        to: EditorResourceSelector | null,
        options?: { paths?: string[]; onSuccess?: () => void },
    ) => void;
    setTransientStatus(message: string): void;
};

export type ProjectExplorerDisplayListActions = {
    toggleHierarchyNodeLock(data: HierarchyItemData): void;
    applyLibraryDrop(state: LibraryDragState, point: { x: number; y: number }): Promise<void>;
    applyHierarchyDrop(state: HierarchyDragState, target: HierarchyDropTarget): Promise<void>;
};

export class EditorProjectExplorer {
    readonly library: LibraryController;
    readonly treeInteraction: ProjectTreeInteractionController;
    readonly resourcePreview: ResourcePreviewController;

    private events: ProjectExplorerEvents | null = null;
    private displayListActions: ProjectExplorerDisplayListActions | null = null;
    private readonly viewUnbinders: Array<() => void> = [];
    private unbindSnapshotReset: (() => void) | null = null;
    private hierarchyExpandedState = true;
    private hierarchySearchQuery = "";
    private lastHierarchyDocumentKey = "";
    private readonly hierarchyHiddenNodes = new Map<string, Set<string>>();
    private readonly hierarchyShowAllInvisibles = new Set<string>();
    private libraryLinked = false;
    private objectPickActive = false;
    private searchResults: DesktopProjectSearchResult[] = [];
    private indexedSnapshot: EditorProjectSnapshot | null = null;
    private readonly snapshotPackageIndex = new Map<string, {
        pkg: ProjectSnapshotPackage;
        resourcesById: Map<string, ProjectSnapshotResource>;
        componentsById: Map<string, ProjectSnapshotComponent>;
    }>();

    constructor(
        private readonly chrome: EditorShellChrome,
        private readonly session: EditorProjectSession,
        private readonly document: EditorDocumentAuthoring,
    ) {
        this.resourcePreview = new ResourcePreviewController(
            chrome.panels.preview,
            () => session.liveSessionBridge.getWorkingProject(),
            (projectId, packageName, componentName) => document.preview.createLibraryComponentPreview(
                projectId,
                packageName,
                componentName,
            ),
            () => this.events?.getComponentPreviewEnabled() ?? true,
            (enabled) => this.events?.setComponentPreviewEnabled(enabled),
            (name, value) => chrome.setDebugAttribute(name, value),
            (message) => chrome.setStatus(message),
        );
        this.treeInteraction = new ProjectTreeInteractionController(
            chrome.mainView,
            chrome.panels.library.getChild("listView").asList,
            chrome.panels.hierarchy.getChild("list").asTree,
            {
                getSelectedPackageId: () => document.packageId,
                getSelectedComponentId: () => document.componentId,
                getSelectedPackage: () => document.getSelectedPackage(),
                getSelectedComponent: () => document.getSelectedComponent(),
                getLibraryTree: () => chrome.panels.library.getChild("treeView").asTree,
                findResourceType: (packageId, resourceId) => this.findResource(packageId, resourceId)?.type || "",
                isComponentExported: (packageId, componentId) => {
                    const entry = this.getSnapshotPackageIndex(packageId);
                    return entry?.resourcesById.get(componentId)?.exported
                        ?? entry?.componentsById.get(componentId)?.exported
                        ?? false;
                },
                showLibraryContextMenu: (cell, data) => this.events?.showLibraryContextMenu(cell, data),
                showHierarchyContextMenu: (cell, data) => this.events?.showHierarchyContextMenu(cell, data),
                openLibraryItem: (data) => this.events?.openLibraryItem(data),
                openLibraryFolder: (data) => {
                    this.library.setFolderPath(data.packageId, data.path === "/" ? null : data.path);
                    this.populateLibrary();
                },
                openHierarchyNode: (data) => this.events?.openHierarchyNode(data),
                resolveAuthoringDropPoint: (stageX, stageY) => document.preview.resolveAuthoringDropPoint(stageX, stageY),
                resolveExternalLibraryDropTarget: (stageX, stageY, data) => (
                    this.events?.resolveExternalLibraryDropTarget?.(stageX, stageY, data) || null
                ),
                selectHierarchyNode: (data) => this.selectHierarchyDragNode(data),
                toggleHierarchyNodeLock: (data) => this.displayListActions?.toggleHierarchyNodeLock(data),
                toggleHierarchyNodeHidden: (data) => this.toggleHierarchyNodeHidden(data),
                applyLibraryDrop: (state, point) => this.displayListActions?.applyLibraryDrop(state, point) ?? Promise.resolve(),
                applyLibraryFolderMove: (state, target) => this.handleLibraryFolderDrop(state, target),
                applyHierarchyDrop: (state, target) => this.displayListActions?.applyHierarchyDrop(state, target) ?? Promise.resolve(),
                isObjectPickActive: () => this.objectPickActive,
                setDebugAttribute: (name, value) => chrome.setDebugAttribute(name, value),
                setStatus: (message) => chrome.setStatus(message),
            },
        );
        this.library = new LibraryController(
            chrome.panels.library,
            chrome.favoritesView,
            this.treeInteraction,
            {
                getSnapshot: () => session.snapshot,
                getSelectedPackageId: () => document.packageId,
                getWorkingProject: () => session.liveSessionBridge.getWorkingProject(),
                getPackageGroupsSource: () => session.liveSessionBridge.getPackageGroupsProjectSettings(),
                getResourceSourceBytes: (packageId, resourceId) => session.liveSessionBridge.getResourceSourceBytes({
                    packageId,
                    resourceId,
                }),
                editPackageGroups: () => this.events?.editPackageGroups(),
                applySelection: (data, preserve) => this.events?.applyLibrarySelection(data, preserve),
                clearSelection: () => {
                    this.library.clearInspectorSelection();
                    this.events?.clearLibrarySelection();
                },
                setDebugAttribute: (name, value) => chrome.setDebugAttribute(name, value),
                setStatus: (message) => chrome.setStatus(message),
                onViewStateChanged: () => this.events?.resourceViewStateChanged(),
            },
        );
        try {
            this.unbindSnapshotReset = session.onDidResetSnapshot(() => {
                this.library.clearThumbnailCache();
            });
            this.bindViewActions();
        } catch (error) {
            this.dispose();
            throw error;
        }
    }

    bind(events: ProjectExplorerEvents): () => void {
        if (this.events) throw new Error("Project explorer events are already bound.");
        this.events = events;
        return () => {
            if (this.events === events) this.events = null;
        };
    }

    bindDisplayListActions(actions: ProjectExplorerDisplayListActions): () => void {
        if (this.displayListActions) throw new Error("Project explorer display-list actions are already bound.");
        this.displayListActions = actions;
        return () => {
            if (this.displayListActions === actions) this.displayListActions = null;
        };
    }

    get linked(): boolean { return this.libraryLinked; }
    set linked(value: boolean) {
        this.libraryLinked = value;
        this.chrome.panels.library.getChild("btnSync").asButton.selected = value;
    }

    get hierarchyExpanded(): boolean { return this.hierarchyExpandedState; }
    get hierarchyQuery(): string { return this.hierarchySearchQuery; }

    populateFallbackLibrary(): void {
        this.library.populateFallback();
    }

    populateFallbackHierarchy(): void {
        const tree = this.chrome.panels.hierarchy.getChild("list").asTree;
        this.treeInteraction.resetTree(tree);
        this.treeInteraction.configureHierarchyTree(tree);
        for (const childName of ["menuBar", "toolbar", "LibraryView", "DocumentView", "PreviewView", "HierarchyView", "InspectorView"]) {
            tree.rootNode.addChild(this.createTreeLeaf(childName, "icon_component"));
        }
    }

    populateLibrary(scrollSelectionIntoView = false): void {
        this.library.populate(scrollSelectionIntoView);
    }

    populateFavorites(): void {
        this.library.populateFavorites();
    }

    populateHierarchy(): void {
        const currentKey = this.getHierarchyDocumentKey();
        if (currentKey !== this.lastHierarchyDocumentKey) {
            this.lastHierarchyDocumentKey = currentKey;
            if (this.hierarchySearchQuery) {
                this.hierarchySearchQuery = "";
                const searchBar = this.chrome.panels.hierarchy.getChild("searchBar");
                if (searchBar) searchBar.visible = false;
                this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-search", "");
            }
        }
        const tree = this.chrome.panels.hierarchy.getChild("list").asTree;
        this.treeInteraction.resetTree(tree);
        this.treeInteraction.configureHierarchyTree(tree);
        tree.clearSelection();

        const selectedComponent = this.document.getSelectedComponent();
        this.updateHierarchyToolbarState(selectedComponent);
        if (!selectedComponent) return;

        const allIds = new Set(selectedComponent.children.map((node) => node.id));
        const visibleIds = this.getHierarchySearchVisibleIds(selectedComponent, allIds);
        const groupPath = this.document.getActiveGroupPath(selectedComponent);
        const openedGroupIds = new Set(groupPath);
        this.appendHierarchyNodes(
            tree.rootNode,
            selectedComponent,
            "",
            visibleIds,
            openedGroupIds,
        );
        this.selectCurrentHierarchyNode(tree);
        if (this.document.nodeIds.length === 0 && groupPath.length > 0) {
            this.scrollHierarchyNodeIntoView(tree, groupPath[groupPath.length - 1]);
        }
    }

    expandHierarchyGroupPathInPlace(groupIds: readonly string[], scrollToNodeId = ""): void {
        if (groupIds.length === 0 && !scrollToNodeId) return;
        const tree = this.chrome.panels.hierarchy.getChild("list").asTree;
        const targetGroupIds = new Set(groupIds);
        const expandMatches = (parent: fgui.GTreeNode): void => {
            for (let index = 0; index < parent.numChildren; index += 1) {
                const child = parent.getChildAt(index);
                const data = child.data as HierarchyItemData | null;
                if (data && targetGroupIds.has(data.nodeId) && child.isFolder && !child.expanded) {
                    child.expanded = true;
                }
                if (child.isFolder) expandMatches(child);
            }
        };
        if (targetGroupIds.size > 0) expandMatches(tree.rootNode);
        if (scrollToNodeId) this.scrollHierarchyNodeIntoView(tree, scrollToNodeId);
    }

    syncRuntimePreviewPresentation(): void {
        this.document.preview.setEditorHiddenNodeIds(this.getHierarchyHiddenNodeIds());
        this.document.preview.setShowAllInvisibleNodes(
            this.hierarchyShowAllInvisibles.has(this.getHierarchyDocumentKey()),
        );
    }

    handleLibraryItemClick(data: LibraryItemData | null, list: fgui.GList): void {
        this.library.handleItemClick(data, list);
    }

    locateActiveDocumentInLibrary(reportStatus = true): void {
        const tab = this.document.getActiveTab();
        if (!tab) {
            if (reportStatus) this.chrome.setStatus("定位当前文档需要先打开一个组件。");
            return;
        }
        this.events?.showLeftPanel("library", true);
        this.library.setPackageId(tab.packageId);
        this.library.setResourceSelection([{
            packageId: tab.packageId,
            resourceId: tab.componentId,
        }]);
        this.library.setInspectorSelection({
            kind: "resource",
            packageId: tab.packageId,
            resourceId: tab.componentId,
        });
        this.populateLibrary(true);
        this.chrome.requestLayout();
        this.chrome.setDebugAttribute(
            "data-fairy-editor-library-locate-document",
            getDesktopDocumentTabId(tab),
        );
        if (reportStatus) {
            this.chrome.setStatus(`已在资源库中定位 ${this.document.getSelectedComponent()?.name || tab.componentId}。`);
        }
    }

    showProjectSearch(): void {
        this.events?.showLeftPanel("search", true);
        this.refreshProjectSearch();
        this.chrome.requestLayout();
        this.chrome.searchInput.requestFocus();
        this.setTransientStatus("项目搜索已打开。");
    }

    showLibraryPanel(): void {
        this.events?.showLeftPanel("library", false);
        this.library.setResourceSelection([]);
        this.chrome.setDebugAttribute("data-fairy-editor-library-resource-selection", "");
        this.populateLibrary();
        this.chrome.requestLayout();
        this.setTransientStatus("已打开资源库。");
    }

    showFavoritesPanel(): void {
        this.events?.showLeftPanel("favorites", true);
        this.library.setResourceSelection([]);
        this.chrome.setDebugAttribute("data-fairy-editor-library-resource-selection", "");
        this.populateFavorites();
        this.chrome.requestLayout();
        this.setTransientStatus("已打开收藏。");
    }

    showProjectReferencesForCurrentSelection(): void {
        const selection = this.library.getInspectorSelection();
        const selectedResource = selection?.kind === "resource"
            ? this.findResource(selection.packageId, selection.resourceId)
            : null;
        const selectedComponent = this.document.getSelectedComponent();
        const targetPackageId = selectedResource
            ? selection!.packageId
            : (this.document.getSelectedPackage()?.id || "");
        const resourceId = selectedResource?.id || selectedComponent?.id || "";
        if (!targetPackageId || !resourceId) {
            this.chrome.setStatus("查找引用需要先选中一个资源或组件。");
            return;
        }
        this.events?.showReferencePanel();
        this.chrome.referenceInput.text = getProjectResourceUrl({ packageId: targetPackageId, resourceId });
        this.refreshProjectReferences();
        this.chrome.requestLayout();
        this.chrome.referenceInput.requestFocus();
        this.chrome.setStatus(`已查找引用：${selectedResource?.name || selectedComponent?.name || resourceId}。`);
    }

    toggleHierarchyExpansion(): void {
        this.hierarchyExpandedState = !this.hierarchyExpandedState;
        const tree = this.chrome.panels.hierarchy.getChild("list").asTree;
        if (this.hierarchyExpandedState) {
            tree.expandAll();
        } else {
            tree.collapseAll();
            this.expandHierarchyGroupPathInPlace(this.document.getActiveGroupPath());
        }
        this.chrome.panels.hierarchy.getChild("expand").asButton.selected = !this.hierarchyExpandedState;
        this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-expanded", String(this.hierarchyExpandedState));
        this.setTransientStatus(this.hierarchyExpandedState ? "显示列表已全部展开。" : "显示列表已全部折叠。");
    }

    setHierarchySearchQuery(value: string): void {
        this.hierarchySearchQuery = value.toLocaleLowerCase();
        const searchBar = this.chrome.panels.hierarchy.getChild("searchBar").asButton;
        searchBar.title = this.hierarchySearchQuery;
        searchBar.visible = this.hierarchySearchQuery.length > 0;
        if (searchBar.visible) {
            const width = Math.min(150, Math.max(48, this.hierarchySearchQuery.length * 7 + 32));
            searchBar.setSize(width, 27);
            const title = searchBar.getChild("title").asTextField;
            title.autoSize = fgui.AutoSizeType.None;
            title.setSize(Math.max(11, width - 30), 18);
            title.displayObject.overflow = Laya.Text.ELLIPSIS;
        }
        this.populateHierarchy();
        this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-search", this.hierarchySearchQuery);
    }

    clearHierarchySearch(): void {
        if (!this.hierarchySearchQuery) return;
        this.setHierarchySearchQuery("");
        this.setTransientStatus("已清除显示列表搜索。");
    }

    private bindViewActions(): void {
        this.listenEvent(this.chrome.libraryDock.getChild("tab2"), fgui.Events.CLICK_ITEM, this.onLibraryDockTabClick);
        this.listenClick(this.chrome.panels.library.getChild("btnLocate"), this.locateActiveDocumentInLibrary, [true]);
        this.listenEvent(this.chrome.panels.library.getChild("btnSync"), fgui.Events.STATE_CHANGED, this.onLibrarySyncChanged);
        this.listenClick(this.chrome.panels.hierarchy.getChild("expand"), this.toggleHierarchyExpansion);
        this.listenClick(this.chrome.panels.hierarchy.getChild("status"), this.toggleAllHierarchyVisibility);
        this.listenClick(this.chrome.panels.hierarchy.getChild("warnings"), this.selectDuplicateHierarchyNames);
        this.listenClick(
            this.chrome.panels.hierarchy.getChild("searchBar").asCom.getChild("cancel"),
            this.clearHierarchySearch,
        );
        const relationDisabledButton = this.chrome.panels.hierarchy.getChild("btnRelationDisabled").asButton;
        relationDisabledButton.selected = false;
        relationDisabledButton.enabled = false;
        relationDisabledButton.grayed = true;
        relationDisabledButton.tooltips = "当前在线编辑画布不自动执行编辑期关联跟随；关联请在属性面板编辑并发布后验证。";
        this.listenEvent(
            this.chrome.panels.hierarchy.getChild("btnShowAllInvisibles"),
            fgui.Events.STATE_CHANGED,
            this.onHierarchyShowAllInvisiblesChanged,
        );
        this.listenEvent(this.chrome.panels.library.getChild("group"), fgui.Events.STATE_CHANGED, this.onLibraryFilterChanged);
        this.listenEvent(this.chrome.panels.library.getChild("listView"), fgui.Events.CLICK_ITEM, this.onLibraryItemClick);
        this.listenEvent(this.chrome.panels.library.getChild("treeView"), fgui.Events.CLICK_ITEM, this.onLibraryTreeItemClick);
        this.listenClick(this.chrome.panels.library.getChild("btnCollapseAll"), this.collapseLibrary);
        this.listenEvent(
            this.chrome.panels.library.getChild("btnTwoColumn"),
            fgui.Events.STATE_CHANGED,
            this.onLibraryTwoColumnChanged,
        );
        this.listenEvent(
            this.chrome.panels.library.getChild("iconSize").asCom.getChild("slider"),
            fgui.Events.STATE_CHANGED,
            this.onLibraryIconSizeChanged,
        );
        this.listenEvent(this.chrome.favoritesView.getChild("treeView"), fgui.Events.CLICK_ITEM, this.onLibraryTreeItemClick);
        this.listenClick(this.chrome.favoritesView.getChild("btnCollapseAll"), this.collapseFavorites);
        this.listenClick(this.chrome.favoritesView.getChild("btnExpandAll"), this.expandFavorites);
        this.listenClick(this.chrome.searchView.getChild("find"), this.refreshProjectSearch);
        this.listenEvent(this.chrome.searchInput, Laya.Event.KEY_DOWN, this.onSearchKeywordKeyDown);
        this.listenEvent(this.chrome.searchView.getChild("list"), fgui.Events.CLICK_ITEM, this.onSearchResultClick);
        this.listenClick(this.chrome.referenceView.getChild("find"), this.refreshProjectReferences);
        this.listenClick(this.chrome.referenceView.getChild("replace"), this.onReferenceReplaceClick);
        this.listenEvent(this.chrome.referenceInput, Laya.Event.KEY_DOWN, this.onReferenceInputKeyDown);
        this.listenEvent(this.chrome.referenceReplaceInput, Laya.Event.KEY_DOWN, this.onReferenceReplaceKeyDown);
        this.listenEvent(
            this.chrome.referenceView.getController("queryType"),
            fgui.Events.STATE_CHANGED,
            this.refreshProjectReferences,
        );
        this.listenEvent(
            this.chrome.referenceView.getController("c1"),
            fgui.Events.STATE_CHANGED,
            this.onReferenceReplaceToggleChanged,
        );
        this.listenEvent(this.chrome.referenceView.getChild("list"), fgui.Events.CLICK_ITEM, this.onReferenceResultClick);
    }

    private listenClick(target: fgui.GObject, listener: ShellEventListener, args?: any[]): void {
        target.onClick(this, listener, args);
        this.viewUnbinders.push(() => target.offClick(this, listener));
    }

    private listenEvent(
        target: ShellEventTarget,
        type: string,
        listener: ShellEventListener,
        args?: any[],
    ): void {
        target.on(type, this, listener, args);
        this.viewUnbinders.push(() => target.off(type, this, listener));
    }

    private setTransientStatus(message: string): void {
        if (this.events) this.events.setTransientStatus(message);
        else this.chrome.setStatus(message);
    }

    private onLibraryDockTabClick(itemObject: fgui.GObject): void {
        const mode = itemObject.data as "library" | "favorites" | "search" | null;
        if (mode === "library") this.showLibraryPanel();
        else if (mode === "favorites") this.showFavoritesPanel();
        else if (mode === "search") this.showProjectSearch();
    }

    private onLibraryTreeItemClick(itemObject: fgui.GObject): void {
        this.events?.deactivateTimelineKeyboard();
        const node = itemObject.treeNode;
        const data = node ? (node.data as LibraryItemData | null) : null;
        const tree = itemObject.parent as fgui.GTree;
        const expandedStatusInEvent = (tree as unknown as { _expandedStatusInEvt: boolean })._expandedStatusInEvt;
        // ponytail: frozen FairyGUI does not implement clickToExpand=2; expand package labels without hijacking arrow clicks.
        if (data?.kind === "package" && node && node.expanded === expandedStatusInEvent) node.expanded = true;
        this.library.captureExpansionState();
        this.handleLibraryItemClick(data, tree);
    }

    private onLibraryItemClick(itemObject: fgui.GObject): void {
        this.events?.deactivateTimelineKeyboard();
        this.handleLibraryItemClick(itemObject.data as LibraryItemData | null, itemObject.parent as fgui.GList);
    }

    private onLibraryFilterChanged(): void {
        this.library.handleFilterChanged();
    }

    private onLibrarySyncChanged(): void {
        this.libraryLinked = this.chrome.panels.library.getChild("btnSync").asButton.selected;
        this.events?.resourceViewStateChanged();
        this.chrome.setDebugAttribute("data-fairy-editor-library-linked", String(this.libraryLinked));
        if (this.libraryLinked) this.locateActiveDocumentInLibrary(false);
        else this.chrome.setStatus("资源库已取消与当前文档联动。");
    }

    private onLibraryIconSizeChanged(): void {
        const rawValue = this.chrome.panels.library.getChild("iconSize").asCom.getChild("slider").asSlider.value;
        const step = Math.max(0, Math.min(5, Math.round(rawValue)));
        this.library.setIconSizeStep(step);
        this.populateLibrary();
        this.chrome.setDebugAttribute("data-fairy-editor-library-icon-size", String(step));
        this.chrome.setStatus(`资源缩略图尺寸：${step + 1}/6。`);
    }

    private onLibraryTwoColumnChanged(): void {
        this.events?.resourceViewStateChanged();
        this.chrome.requestLayout();
        this.populateLibrary();
        this.chrome.setStatus(`资源库${this.chrome.panels.library.getChild("btnTwoColumn").asButton.selected ? "双列" : "单列"}视图已保存。`);
    }

    private collapseFavorites(): void { this.library.collapseFavorites(); }
    private collapseLibrary(): void { this.library.collapseLibrary(); }
    private expandFavorites(): void { this.library.expandFavorites(); }

    private onSearchKeywordKeyDown(event: Laya.Event): void {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        this.refreshProjectSearch();
    }

    refreshProjectSearch(): void {
        const keyword = this.chrome.searchInput.text.trim();
        this.searchResults = this.session.snapshot && keyword
            ? searchDesktopProject(this.session.snapshot, keyword)
            : [];
        const list = this.chrome.searchView.getChild("list").asList;
        list.removeChildrenToPool();
        for (const result of this.searchResults) {
            const item = list.addItemFromPool().asButton;
            const iconName = result.kind === "package"
                ? "icon_package"
                : result.kind === "component"
                    ? "icon_component"
                    : result.kind === "resource"
                        ? this.getResourceIconName(result.packageId, result.resourceId)
                        : "icon_component";
            item.icon = fgui.UIPackage.getItemURL("Builder", iconName) || "";
            setOverflowButtonTitle(item, result.label);
            item.data = result;
        }
        this.chrome.searchView.getChild("result").text = keyword
            ? `${this.searchResults.length} 个结果`
            : "输入关键词搜索项目";
        this.chrome.setDebugAttribute("data-fairy-editor-search-query", keyword);
        this.chrome.setDebugAttribute("data-fairy-editor-search-count", String(this.searchResults.length));
    }

    private onReferenceInputKeyDown(event: Laya.Event): void {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        this.refreshProjectReferences();
    }

    private onReferenceReplaceKeyDown(event: Laya.Event): void {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        this.onReferenceReplaceClick();
    }

    private onReferenceReplaceToggleChanged(): void {
        this.chrome.requestLayout();
    }

    private onReferenceReplaceClick(): void {
        const project = this.session.liveSessionBridge.getWorkingProject();
        const from = parseProjectResourceUrl(project, this.chrome.referenceInput.text);
        if (!from) {
            this.setTransientStatus("引用替换不可用：请先在上方输入有效的源资源 URL。");
            return;
        }
        const rawTarget = this.chrome.referenceReplaceInput.text.trim();
        const to = rawTarget ? parseProjectResourceUrl(project, rawTarget) : null;
        if (rawTarget && !to) {
            this.setTransientStatus("引用替换不可用：未找到目标资源 URL。");
            return;
        }
        const list = this.chrome.referenceView.getChild("list").asList;
        const selectedPaths: string[] = [];
        for (const index of list.getSelection([])) {
            const data = list.getChildAt(index)?.data as (ProjectResourceReference & { paths?: string[] }) | null;
            if (Array.isArray(data?.paths)) selectedPaths.push(...data.paths);
        }
        this.events?.replaceResourceReferences?.(from, to, {
            ...(selectedPaths.length > 0 ? { paths: selectedPaths } : {}),
            onSuccess: () => {
                this.refreshProjectReferences();
            },
        });
    }

    refreshProjectReferences(): void {
        const project = this.session.liveSessionBridge.getWorkingProject();
        const source = parseProjectResourceUrl(project, this.chrome.referenceInput.text);
        const direction = this.chrome.referenceView.getController("queryType").selectedIndex === 0
            ? "incoming"
            : "outgoing";
        const list = this.chrome.referenceView.getChild("list").asList;
        list.removeChildrenToPool();
        if (source && direction === "incoming") {
            const inbound = this.session.liveSessionBridge.queryResourceReferences(source);
            if (inbound) {
                const uam = project as {
                    packages?: Array<{
                        id?: string;
                        name?: string;
                        resources?: Array<{ id?: string; name?: string; kind?: string; path?: string }>;
                    }>;
                } | null;
                const grouped = new Map<string, ProjectResourceReference & {
                    paths: string[];
                    blockedCount: number;
                }>();
                for (const ref of inbound.references) {
                    const ownerPkg = uam?.packages?.find((pkg) => pkg.id === ref.ownerPackageId);
                    const ownerRes = ref.ownerResourceId
                        ? ownerPkg?.resources?.find((res) => res.id === ref.ownerResourceId)
                        : undefined;
                    const key = `${ref.ownerPackageId}\0${ref.ownerResourceId || ref.kind}`;
                    let entry = grouped.get(key);
                    if (!entry) {
                        const pkgName = ownerPkg?.name || ref.ownerPackageId || "Project";
                        const label = ownerRes
                            ? `${pkgName}${ownerRes.path || "/"}${ownerRes.name || ownerRes.id}`
                            : ref.kind === "projectCommonSetting"
                                ? "项目设置 / 公共配置"
                                : `${pkgName}（包设置）`;
                        const created: ProjectResourceReference & {
                            paths: string[];
                            blockedCount: number;
                        } = {
                            kind: ref.kind === "projectCommonSetting"
                                ? "projectSettings"
                                : "resource",
                            packageId: ref.ownerPackageId,
                            resourceId: ref.ownerResourceId || "",
                            resourceKind: ownerRes?.kind || (ref.kind === "projectCommonSetting" ? "projectSettings" : "package"),
                            label,
                            count: 0,
                            paths: [],
                            blockedCount: 0,
                        };
                        grouped.set(key, created);
                        entry = created;
                    }
                    entry.count += 1;
                    entry.paths.push(ref.path);
                    if (!ref.retargetable) entry.blockedCount += 1;
                }
                const rows = [...grouped.values()];
                for (const reference of rows) {
                    const item = list.addItemFromPool().asButton;
                    const iconName = reference.kind === "projectSettings" || reference.resourceKind === "package"
                        ? "icon_package"
                        : reference.resourceKind === "component"
                            ? "icon_component"
                            : reference.resourceKind === "image"
                                ? "icon_image"
                                : reference.resourceKind === "movieClip"
                                    ? "icon_movieclip"
                                    : reference.resourceKind === "font"
                                        ? "icon_font"
                                        : reference.resourceKind === "sound"
                                            ? "icon_sound"
                                            : "icon_misc";
                    item.icon = fgui.UIPackage.getItemURL("Builder", iconName) || "";
                    const blockedTag = reference.blockedCount > 0 ? " [只读]" : "";
                    setOverflowButtonTitle(item, `${reference.label} · ${reference.count}${blockedTag}`);
                    item.data = reference;
                    item.tooltips = `${reference.label}（${reference.count} 个引用${reference.blockedCount > 0 ? `，含 ${reference.blockedCount} 处不可自动改写` : ""}）`;
                }
                const totalCount = inbound.totalMatched ?? inbound.references.length;
                const blockedTotal = inbound.references.filter((ref) => !ref.retargetable).length;
                const warnParts: string[] = [];
                if (blockedTotal > 0) warnParts.push(`${blockedTotal} 处不可自动改写`);
                if (inbound.uninspectedBitmapFonts.length > 0) {
                    warnParts.push(`${inbound.uninspectedBitmapFonts.length} 个未水合位图字体`);
                }
                if (inbound.truncated) warnParts.push("结果已截断");
                this.chrome.referenceView.getChild("result").text = warnParts.length > 0
                    ? `${totalCount} 个引用，${rows.length} 个位置（${warnParts.join("；")}）`
                    : `${totalCount} 个引用，分布在 ${rows.length} 个文件中`;
                this.chrome.setDebugAttribute("data-fairy-editor-reference-direction", direction);
                this.chrome.setDebugAttribute("data-fairy-editor-reference-source", this.chrome.referenceInput.text.trim());
                this.chrome.setDebugAttribute("data-fairy-editor-reference-count", String(rows.length));
                return;
            }
        }
        const references = source
            ? queryProjectResourceReferences(project, source, direction)
            : [];
        for (const reference of references) {
            const item = list.addItemFromPool().asButton;
            const iconName = reference.kind === "projectSettings"
                ? "icon_package"
                : reference.resourceKind === "component"
                    ? "icon_component"
                    : reference.resourceKind === "image"
                        ? "icon_image"
                        : reference.resourceKind === "movieClip"
                            ? "icon_movieclip"
                            : reference.resourceKind === "font"
                                ? "icon_font"
                                : reference.resourceKind === "sound"
                                    ? "icon_sound"
                                    : "icon_misc";
            item.icon = fgui.UIPackage.getItemURL("Builder", iconName) || "";
            setOverflowButtonTitle(item, `${reference.label} · ${reference.count}`);
            item.data = reference;
            item.tooltips = `${reference.label}（${reference.count} 个引用）`;
        }
        const totalCount = references.reduce((count, reference) => count + reference.count, 0);
        this.chrome.referenceView.getChild("result").text = source
            ? `${totalCount} 个引用，分布在 ${references.length} 个文件中`
            : "未找到资源 URL";
        this.chrome.setDebugAttribute("data-fairy-editor-reference-direction", direction);
        this.chrome.setDebugAttribute("data-fairy-editor-reference-source", this.chrome.referenceInput.text.trim());
        this.chrome.setDebugAttribute("data-fairy-editor-reference-count", String(references.length));
    }

    private onSearchResultClick(itemObject: fgui.GObject): void {
        const result = itemObject.data as DesktopProjectSearchResult | null;
        if (!result || !this.navigateProjectResult(result)) return;
        if (result.kind === "component") {
            this.chrome.setStatus(`已从搜索打开组件：${result.label}。`);
        } else if (result.kind === "displayNode") {
            this.chrome.setStatus(`已从搜索定位元件：${result.label}。`);
        }
        this.chrome.setDebugAttribute(
            "data-fairy-editor-search-selection",
            result.kind === "package"
                ? `${result.kind}:${result.packageId}`
                : result.kind === "component"
                    ? `${result.kind}:${result.packageId}/${result.componentId}`
                    : result.kind === "resource"
                        ? `${result.kind}:${result.packageId}/${result.resourceId}`
                        : `${result.kind}:${result.packageId}/${result.componentId}/${result.nodeId}`,
        );
    }

    private onReferenceResultClick(itemObject: fgui.GObject): void {
        const reference = itemObject.data as ProjectResourceReference | null;
        if (!reference) return;
        const result: DesktopProjectSearchResult = reference.kind === "projectSettings"
            ? { kind: "package", packageId: reference.packageId, label: reference.label }
            : reference.resourceKind === "component"
                ? {
                    kind: "component",
                    packageId: reference.packageId,
                    componentId: reference.resourceId,
                    label: reference.label,
                }
                : {
                    kind: "resource",
                    packageId: reference.packageId,
                    resourceId: reference.resourceId,
                    label: reference.label,
                };
        if (!this.navigateProjectResult(result)) return;
        this.chrome.setDebugAttribute(
            "data-fairy-editor-reference-selection",
            `${reference.kind}:${reference.packageId}/${reference.resourceId}`,
        );
        this.chrome.setStatus(`已从引用打开：${reference.label}。`);
    }

    private getResourceIconName(packageId: string, resourceId: string): string {
        const resource = this.findResource(packageId, resourceId);
        if (!resource) return "icon_misc";
        switch (resource.type) {
            case "Component": return "icon_component";
            case "ImageResource": return "icon_image";
            case "MovieClipResource": return "icon_movieclip";
            case "FontResource": return "icon_font";
            case "SoundResource": return "icon_sound";
            default: return "icon_misc";
        }
    }

    private navigateProjectResult(result: DesktopProjectSearchResult): boolean {
        this.library.setPackageId(result.packageId);
        if (result.kind === "package") {
            this.events?.applyLibrarySelection({ kind: "package", packageId: result.packageId }, false);
        } else if (result.kind === "component") {
            if (!this.events?.activateDocument(result.packageId, result.componentId)) return false;
        } else if (result.kind === "resource") {
            this.events?.applyLibrarySelection({
                kind: "resource",
                packageId: result.packageId,
                resourceId: result.resourceId,
            }, false);
            this.populateLibrary();
        } else {
            if (!this.events?.activateDocument(result.packageId, result.componentId)) return false;
            this.document.syncGroupPathForNode(result.nodeId);
            this.document.setSelection([result.nodeId], result.nodeId);
            this.events.documentSelectionChanged();
            this.populateHierarchy();
        }
        return true;
    }

    private selectHierarchyDragNode(data: HierarchyItemData): void {
        if (this.objectPickActive) return;
        this.document.syncGroupPathForNode(data.nodeId);
        this.document.setActiveSelection(
            this.document.packageId,
            data.componentId,
            [data.nodeId],
            data.nodeId,
        );
        this.events?.documentSelectionChanged();
    }

    setObjectPickActive(active: boolean): void {
        this.objectPickActive = active;
    }

    private getHierarchyDocumentKey(): string {
        return this.document.packageId && this.document.componentId
            ? `${this.document.packageId}/${this.document.componentId}`
            : "";
    }

    private getHierarchyHiddenNodeIds(): Set<string> {
        return this.hierarchyHiddenNodes.get(this.getHierarchyDocumentKey()) || new Set<string>();
    }

    private toggleHierarchyNodeHidden(data: HierarchyItemData): void {
        const key = this.getHierarchyDocumentKey();
        if (!key || data.componentId !== this.document.componentId) return;
        const hidden = new Set(this.getHierarchyHiddenNodeIds());
        hidden.has(data.nodeId) ? hidden.delete(data.nodeId) : hidden.add(data.nodeId);
        if (hidden.size > 0) this.hierarchyHiddenNodes.set(key, hidden);
        else this.hierarchyHiddenNodes.delete(key);
        this.document.preview.setEditorHiddenNodeIds(hidden);
        this.populateHierarchy();
        this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-hidden", [...hidden].join(","));
        this.setTransientStatus(`${hidden.has(data.nodeId) ? "已在画布隐藏" : "已在画布显示"}元件 ${data.nodeId}。`);
    }

    private toggleAllHierarchyVisibility(): void {
        const component = this.document.getSelectedComponent();
        const key = this.getHierarchyDocumentKey();
        if (!component || !key || component.children.length === 0) return;
        const hidden = this.getHierarchyHiddenNodeIds();
        if (hidden.size > 0) this.hierarchyHiddenNodes.delete(key);
        else this.hierarchyHiddenNodes.set(key, new Set(component.children.map((node) => node.id)));
        const next = this.getHierarchyHiddenNodeIds();
        this.document.preview.setEditorHiddenNodeIds(next);
        this.populateHierarchy();
        this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-hidden", [...next].join(","));
        this.setTransientStatus(next.size > 0 ? "已在编辑器中隐藏全部显示对象。" : "已在编辑器中显示全部显示对象。");
    }

    private onHierarchyShowAllInvisiblesChanged(): void {
        const key = this.getHierarchyDocumentKey();
        if (!key) return;
        const selected = this.chrome.panels.hierarchy.getChild("btnShowAllInvisibles").asButton.selected;
        selected ? this.hierarchyShowAllInvisibles.add(key) : this.hierarchyShowAllInvisibles.delete(key);
        this.document.preview.setShowAllInvisibleNodes(selected);
        this.chrome.setDebugAttribute("data-fairy-editor-hierarchy-show-invisibles", String(selected));
        this.setTransientStatus(selected ? "已开启显示所有不可见元件。" : "已恢复按元件可见性显示。");
    }

    private getHierarchySearchVisibleIds(
        component: ProjectSnapshotComponent,
        scopedIds: Set<string>,
    ): Set<string> {
        if (!this.hierarchySearchQuery) return scopedIds;
        const byId = new Map(component.children.map((node) => [node.id, node]));
        const visible = new Set<string>();
        for (const node of component.children) {
            if (!scopedIds.has(node.id)) continue;
            const label = `${node.name || ""} ${node.id}`.toLocaleLowerCase();
            if (!label.includes(this.hierarchySearchQuery)) continue;
            visible.add(node.id);
            let groupId = node.group;
            while (groupId && scopedIds.has(groupId) && !visible.has(groupId)) {
                visible.add(groupId);
                groupId = byId.get(groupId)?.group || "";
            }
        }
        return visible;
    }

    syncHierarchyToolbarState(): void {
        this.updateHierarchyToolbarState(this.document.getSelectedComponent());
    }

    private handleLibraryFolderDrop(
        state: LibraryDragState,
        target: LibraryFolderDropTarget,
    ): Promise<void> {
        const draggedSelector: EditorResourceSelector = {
            packageId: state.data.packageId,
            resourceId: state.data.kind === "component" ? state.data.componentId : state.data.resourceId,
        };
        const selected = this.library.resourceSelectors;
        const includesDragged = selected.some((selector) => (
            selector.packageId === draggedSelector.packageId
            && selector.resourceId === draggedSelector.resourceId
        ));
        const selectors = includesDragged
            ? selected.filter((selector) => selector.packageId === target.packageId)
            : [draggedSelector];
        return this.events?.applyLibraryFolderMove(selectors, target.toPath) ?? Promise.resolve();
    }

    private updateHierarchyToolbarState(component: ProjectSnapshotComponent | null): void {
        const key = this.getHierarchyDocumentKey();
        const hasNodes = Boolean(component?.children.length);
        const hierarchy = this.chrome.panels.hierarchy;
        hierarchy.getChild("status").grayed = !hasNodes;
        hierarchy.getChild("lock").grayed = !hasNodes;
        hierarchy.getChild("rename").grayed = this.document.nodeIds.length !== 1;
        const relationDisabledButton = hierarchy.getChild("btnRelationDisabled").asButton;
        relationDisabledButton.selected = false;
        relationDisabledButton.enabled = false;
        relationDisabledButton.grayed = true;
        hierarchy.getChild("btnShowAllInvisibles").asButton.selected = this.hierarchyShowAllInvisibles.has(key);
        const expandButton = hierarchy.getChild("expand")?.asButton;
        if (expandButton) expandButton.selected = this.hierarchyExpandedState;

        const duplicateNames = new Set<string>();
        const seenNames = new Set<string>();
        for (const node of component?.children || []) {
            if (!node.name) continue;
            seenNames.has(node.name) ? duplicateNames.add(node.name) : seenNames.add(node.name);
        }
        const warnings = hierarchy.getChild("warnings");
        warnings.visible = duplicateNames.size > 0;
        warnings.tooltips = duplicateNames.size > 0
            ? `重复名称：${[...duplicateNames].join("、")}`
            : "";
    }

    private selectDuplicateHierarchyNames(): void {
        const component = this.document.getSelectedComponent();
        if (!component) return;
        const groups = new Map<string, string[]>();
        for (const node of component.children) {
            if (!node.name) continue;
            const ids = groups.get(node.name) || [];
            ids.push(node.id);
            groups.set(node.name, ids);
        }
        const duplicate = [...groups.entries()].find(([, ids]) => ids.length > 1);
        if (!duplicate) return;
        const firstId = duplicate[1][0];
        this.document.syncGroupPathForNode(firstId);
        const activeGroupId = this.document.getActiveGroupPath(component).slice(-1)[0] || "";
        const sameScopeIds = duplicate[1].filter((id) => (
            (component.children.find((node) => node.id === id)?.group || "") === activeGroupId
        ));
        const targetIds = sameScopeIds.length > 0 ? sameScopeIds : [firstId];
        this.document.setSelection(targetIds, targetIds[0]);
        this.events?.documentSelectionChanged();
        this.populateHierarchy();
        this.setTransientStatus(`已选中重名元件：${duplicate[0]}。`);
    }

    private appendHierarchyNodes(
        parent: fgui.GTreeNode,
        component: ProjectSnapshotComponent,
        parentGroupId: string,
        scopedIds: Set<string>,
        openedGroupIds: ReadonlySet<string> = new Set(),
    ): void {
        for (const child of component.children) {
            if (!scopedIds.has(child.id) || child.group !== parentGroupId) continue;
            const hasChildren = child.type === "GGroup" && component.children.some(
                (candidate) => scopedIds.has(candidate.id) && candidate.group === child.id,
            );
            const node = this.createTreeNode(
                hasChildren,
                `${child.name || child.id} [${child.type}]`,
                DISPLAY_NODE_ICONS[child.type] || "icon_component",
            );
            node.expanded = hasChildren && (this.hierarchyExpandedState || openedGroupIds.has(child.id));
            node.data = {
                kind: "displayNode",
                componentId: component.id,
                nodeId: child.id,
                locked: child.locked,
                hidden: this.getHierarchyHiddenNodeIds().has(child.id),
            } as HierarchyItemData;
            parent.addChild(node);
            if (hasChildren) this.appendHierarchyNodes(node, component, child.id, scopedIds, openedGroupIds);
        }
    }

    private createTreeNode(hasChildren: boolean, text: string, icon = ""): fgui.GTreeNode {
        const node = new fgui.GTreeNode(hasChildren);
        this.treeInteraction.setNodeLabel(node, text);
        if (icon) this.treeInteraction.setNodeIcon(node, icon);
        return node;
    }

    private createTreeLeaf(text: string, icon = ""): fgui.GTreeNode {
        return this.createTreeNode(false, text, icon);
    }

    private selectCurrentHierarchyNode(tree: fgui.GTree): void {
        const selectedIds = new Set(this.document.nodeIds);
        if (selectedIds.size === 0) return;
        const find = (parent: fgui.GTreeNode): Array<{ id: string; node: fgui.GTreeNode }> => {
            const matched: Array<{ id: string; node: fgui.GTreeNode }> = [];
            for (let index = 0; index < parent.numChildren; index += 1) {
                const child = parent.getChildAt(index);
                const data = child.data as HierarchyItemData | null;
                if (data && selectedIds.has(data.nodeId)) {
                    matched.push({ id: data.nodeId, node: child });
                }
                if (child.isFolder) {
                    const nested = find(child);
                    if (nested.length > 0) {
                        if (!child.expanded) child.expanded = true;
                        matched.push(...nested);
                    }
                }
            }
            return matched;
        };
        for (const entry of find(tree.rootNode)) {
            tree.selectNode(entry.node, entry.id === this.document.primaryNodeId);
        }
    }

    private scrollHierarchyNodeIntoView(tree: fgui.GTree, nodeId: string): void {
        if (!nodeId) return;
        const findNode = (parent: fgui.GTreeNode): fgui.GTreeNode | null => {
            for (let index = 0; index < parent.numChildren; index += 1) {
                const child = parent.getChildAt(index);
                const data = child.data as HierarchyItemData | null;
                if (data?.nodeId === nodeId) return child;
                if (child.isFolder) {
                    const nested = findNode(child);
                    if (nested) return nested;
                }
            }
            return null;
        };
        const target = findNode(tree.rootNode);
        const cell = target?.cell;
        if (!cell) return;
        const childIndex = tree.getChildIndex(cell);
        if (childIndex >= 0) tree.scrollToView(childIndex, false);
    }

    findResource(packageId: string, resourceId: string): ProjectSnapshotResource | null {
        return this.getSnapshotPackageIndex(packageId)?.resourcesById.get(resourceId) || null;
    }

    private getSnapshotPackageIndex(packageId: string): {
        pkg: ProjectSnapshotPackage;
        resourcesById: Map<string, ProjectSnapshotResource>;
        componentsById: Map<string, ProjectSnapshotComponent>;
    } | null {
        const snapshot = this.session.snapshot;
        if (!snapshot) {
            if (this.indexedSnapshot !== null) {
                this.indexedSnapshot = null;
                this.snapshotPackageIndex.clear();
            }
            return null;
        }
        if (this.indexedSnapshot !== snapshot) {
            this.indexedSnapshot = snapshot;
            this.snapshotPackageIndex.clear();
            for (const pkg of snapshot.packages) {
                const resourcesById = new Map<string, ProjectSnapshotResource>();
                for (const resource of pkg.resources) resourcesById.set(resource.id, resource);
                const componentsById = new Map<string, ProjectSnapshotComponent>();
                for (const component of pkg.components) componentsById.set(component.id, component);
                this.snapshotPackageIndex.set(pkg.id, { pkg, resourcesById, componentsById });
            }
        }
        return this.snapshotPackageIndex.get(packageId) || null;
    }

    dispose(): void {
        this.indexedSnapshot = null;
        this.snapshotPackageIndex.clear();
        this.events = null;
        this.displayListActions = null;
        this.unbindSnapshotReset?.();
        this.unbindSnapshotReset = null;
        for (const unbind of this.viewUnbinders.splice(0).reverse()) unbind();
        this.library.dispose();
        this.resourcePreview.dispose();
        this.treeInteraction.dispose();
        const trees = [
            this.chrome.panels.library.getChild("treeView").asTree,
            this.chrome.favoritesView.getChild("treeView").asTree,
            this.chrome.panels.hierarchy.getChild("list").asTree,
        ];
        for (const tree of trees) {
            tree.rootNode.removeChildren();
            tree.removeChildrenToPool();
            tree.itemPool.clear();
            tree.treeNodeRender = (_node, cell) => { cell.text = ""; };
        }
        const list = this.chrome.panels.library.getChild("listView").asList;
        list.removeChildrenToPool();
        list.itemPool.clear();
    }
}

export function createProjectExplorerModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: "fairygui.project-explorer",
        hotReloadable: false,
        activate(context) {
            const explorer = new EditorProjectExplorer(
                context.requireService<EditorShellChrome>(SHELL_CHROME_SERVICE),
                context.requireService<EditorProjectSession>(PROJECT_SESSION_SERVICE),
                context.requireService<EditorDocumentAuthoring>(DOCUMENT_AUTHORING_SERVICE),
            );
            context.provideService(PROJECT_EXPLORER_SERVICE, explorer);
            return () => explorer.dispose();
        },
    };
}
