import { findComponent, findDisplayNode, findResource } from "./commands/AuthoringTransactionSupport";
import {
    MENU_ITEMS,
    OBJECT_TOOLBAR_ACTIONS,
    TOOLBAR_ACTIONS,
    type EditorActionId,
    type ShellAction,
    type ShellEventListener,
    type ShellEventTarget,
} from "./EditorShellConfig";
import {
    getProjectResourceUrl,
    prepareRemoveComponent,
    prepareSetListTreeView,
    readComponentProperties,
    type HighRiskTransactionPreparation,
    type PrimitiveDisplayNodeKind
} from "./commands/HighRiskAuthoringTransactions";
import {
    showBrowserWorkspaceDialog as openBrowserWorkspaceDialog,
    showRemoteAssetConfirmDialog,
    showRemoteAssetProgressDialog,
    showWorkspaceIssueGuidanceDialog,
} from "./dialogs/BrowserWorkspaceDialog";
import { readBrowserWorkspaceQuarantine } from "./runtime/BrowserWorkspaceRegistry";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
} from "./runtime/EditorCursorManager";
import {
    readWindowUrlLaunchAssetRequest,
    resolveDeepLinkTarget,
} from "./runtime/UrlLaunchParams";
import { inspectBrowserStorageQuota } from "./services/BrowserWorkspaceDiagnostics";
import type { ExportedControllerDefinition } from "./dialogs/ComponentInstancePropertyEditors";
import {
    showHotKeyDefineDialog,
    showPreferencesDialog as openPreferencesDialog,
} from "./dialogs/PreferencesDialog";
import type { ProjectSettingsTabId } from "./runtime/ProjectSettingsQuickPresets";
import {
    snapshotNodeTypeToKind,
    validateObjectPickCandidate,
    type ObjectPickCandidate,
    type ObjectPickRequest,
} from "./runtime/RelationTypeMapping";
import {
    showProjectSettingsEditor as openProjectSettingsEditor,
    showStringsFunctionDialog as openStringsFunctionDialog,
} from "./dialogs/ProjectSettingsEditor";
import {
    showEditorConfirmation,
    type EditorDialogContext,
} from "./dialogs/EditorDialogs";
import {
    requestSaveConfirmDialog,
    showSessionCheckpointsDialog,
} from "./dialogs/SessionCheckpointsDialog";
import { showPackageGroupsEditor as openPackageGroupsEditor } from "./dialogs/PackageGroupsEditor";
import type {
    ComponentCustomPropertyDefinition,
    EditorCommandOperation,
    EditorCommandResult,
    EditorDisplayNodeSelector,
    EditorResourceSelector,
    SetDisplayNodePropsCommand
} from "./model/EditorCommand";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
    ProjectSnapshotResourceFolder,
} from "./model/ProjectSnapshot";
import type {
    AuthoringPreviewProjectionPlan,
    ProjectionInvalidation,
} from "./runtime/AuthoringPreviewProjection";
import {
    type AuthoringRuntimePackageLoadResult,
} from "./runtime/AuthoringRuntimePackageLoader";
import {
    DEFAULT_BROWSER_WORKSPACE_ID,
    type BrowserWorkspaceRegistryEntry,
} from "./runtime/BrowserWorkspaceRegistry";
import {
    getDesktopCanvasNudge,
    insertDesktopCanvasPolygonPoint,
    removeDesktopCanvasPolygonPoint,
} from "./runtime/DesktopCanvasInteraction";
import {
    appendDesktopConsoleEntry,
    getDesktopConsoleCopyText,
    type DesktopConsoleEntry,
    type DesktopConsoleLevel,
} from "./runtime/DesktopConsoleLog";
import {
    getDesktopDocumentTabId,
    type DesktopDocumentTab,
} from "./runtime/DesktopDocumentTabs";
import {
    EDITOR_SHORTCUTS,
    EDITOR_PREFERENCES_STORAGE_KEY,
    createDefaultEditorPreferences,
    parseEditorPreferences,
    resolveEditorShortcut,
    type EditorPreferences,
    type EditorShortcutId,
} from "./runtime/EditorPreferences";
import { PublishedTestController } from "./runtime/PublishedTestController";
import {
    createEditorPwaManager,
    type EditorPwaManager,
} from "./runtime/PwaManager";
import {
    installAdaptiveIdleRenderThrottle,
    installLayaTranslationRepaintGuard,
    observeDevicePixelRatioChanges,
    repaintStageDisplayTree,
    syncLayaBrowserPixelRatio,
} from "./runtime/DisplayQuality";
import type {
    RuntimePreviewController,
    RuntimePreviewCanvasSettings,
} from "./runtime/RuntimePreviewController";
import {
    type BrowserLiveSessionIdentity,
} from "./services/BrowserLiveSessionBridge";
import type { ActiveDocumentSelection } from "./ui/ActiveDocumentController";
import {
    DesktopLayoutController,
    type DesktopHierarchyPanelMode,
    type DesktopInspectorPanelMode,
    type DesktopLeftTopPanelMode,
    type DesktopLayoutPanels as ShellPanels,
} from "./ui/DesktopLayoutController";
import {
    bindModalDialogLifecycle,
    disposePopupMenu,
    openBrowserColorPicker,
    setActionEnabled as setEditorFormActionEnabled,
} from "./ui/EditorFormControls";
import { clampContextMenuToRoot } from "./ui/EditorCascadingPopupMenu";
import { EDITOR_NUMERIC_COMMIT_EVENT } from "./runtime/DesktopNumericStep";
import type {
    EditorConsoleItem,
} from "./ui/EditorUiExtensions";
import {
    findEditorResourceDropTarget,
    setEditorResourceUrlResolver,
} from "./runtime/EditorResourceInputBridge";
import {
    EditorMenuController,
    type EditorMenuCommand,
} from "./ui/EditorMenuController";
import type { InspectorPanelAction } from "./ui/InspectorController";
import {
    describeAuthoringPreviewProjection,
} from "./ui/InspectorPresentation";
import type { LibraryResourceFolderSelector } from "./ui/LibraryController";
import {
    type HierarchyItemData,
    type LibraryItemData,
} from "./ui/ProjectTreeInteractionController";
import { EditorShellChrome } from "./modules/ShellChromeModule";
import { EditorProjectSession } from "./modules/ProjectSessionModule";
import { EditorDocumentAuthoring } from "./modules/DocumentAuthoringModule";
import { EditorInspector } from "./modules/InspectorModule";
import { EditorProjectExplorer } from "./modules/ProjectExplorerModule";
import { EditorAuthoringDialogs } from "./modules/AuthoringDialogsModule";
import { EditorTimeline } from "./modules/TimelineModule";
import { EditorResourceAuthoring } from "./modules/ResourceAuthoringModule";
import { EditorDisplayListAuthoring } from "./modules/DisplayListAuthoringModule";
import { EditorWorkspaceLifecycle } from "./modules/WorkspaceLifecycleModule";
import { downloadBrowserFile } from "./services/BrowserDownload";

const EDITOR_REPOSITORY_URL = "https://github.com/OpenFairyGUI/FairyGUI-Editor-Online";
const FAIRYGUI_WEBSITE_URL = "https://fairygui.com/";

export class EditorShell {
    private readonly mainView: fgui.GComponent;
    private readonly chrome: EditorShellChrome;
    private readonly holder: fgui.GObject;
    private readonly menuBar: fgui.GComponent;
    private readonly toolbar: fgui.GComponent;
    private readonly startScene: fgui.GComponent;
    private readonly statusLine: fgui.GButton;
    private readonly panels: ShellPanels;
    private readonly inspectorCommandPanel: EditorInspector;
    private readonly unbindInspectorActions: () => void;
    private readonly unbindInspectorObjectPick: () => void;
    private objectPickSession: {
        request: ObjectPickRequest;
        packageId: string;
        componentId: string;
        savedNodeIds: string[];
        savedPrimaryNodeId: string;
        pickedNodeId: string;
    } | null = null;
    private pointerInsideHierarchy = false;
    private readonly libraryDock: fgui.GComponent;
    private readonly hierarchyDock: fgui.GComponent;
    private readonly favoritesView: fgui.GComponent;
    private readonly searchView: fgui.GComponent;
    private readonly referenceView: fgui.GComponent;
    private readonly transitionListView: fgui.GComponent;
    private readonly testView: fgui.GComponent;
    private readonly publishedTest: PublishedTestController;
    private readonly pwaManager: EditorPwaManager;
    private readonly timelineView: fgui.GComponent;
    private readonly controllerTimeline: EditorTimeline["controller"];
    private readonly unbindTimeline: () => void;
    private readonly consoleView: fgui.GComponent;
    private readonly resourcePreview: EditorProjectExplorer["resourcePreview"];
    private readonly projectSession: EditorProjectSession;
    private readonly unbindProjectSnapshot: () => void;
    private readonly unbindLiveProjectSnapshot: () => void;
    private readonly documentAuthoring: EditorDocumentAuthoring;
    private readonly unbindDocumentAuthoring: () => void;
    private readonly workspaceLifecycle: EditorWorkspaceLifecycle;
    private readonly unbindWorkspaceLifecycle: () => void;
    private actionMenu: fgui.PopupMenu | null = null;
    private activeMenuAnchor: fgui.GObject | null = null;
    private readonly actionUnbinders: Array<() => void> = [];
    private editorPreferences: EditorPreferences = createDefaultEditorPreferences();
    private readonly desktopLayout: DesktopLayoutController;
    private readonly libraryController: EditorProjectExplorer["library"];
    private readonly projectExplorer: EditorProjectExplorer;
    private readonly unbindProjectExplorer: () => void;
    private readonly authoringDialogs: EditorAuthoringDialogs["controller"];
    private readonly unbindAuthoringDialogs: () => void;
    private readonly resourceAuthoring: EditorResourceAuthoring["controller"];
    private readonly unbindResourceAuthoring: () => void;
    private readonly displayListAuthoring: EditorDisplayListAuthoring;
    private readonly unbindDisplayListAuthoring: () => void;
    private readonly editorMenus: EditorMenuController;
    private hierarchyKeyboardActive = false;
    private libraryKeyboardActive = false;
    private transitionListKeyboardActive = false;
    private readonly treeInteraction: EditorProjectExplorer["treeInteraction"];
    private desktopSnapEnabled = false;
    private canvasSettings: RuntimePreviewCanvasSettings = {
        backgroundColor: "#666666",
        canvasColor: "#999999",
        componentEdge: true,
        alignmentGuides: true,
        showGrid: false,
        gridSize: 8,
        gridBrightness: 30,
    };
    private desktopPanToolEnabled = false;
    private spacePanShortcutHeld = false;
    private desktopObjectTool: PrimitiveDisplayNodeKind | null = null;
    private activeBranch = "";
    private activeLanguagePath = "";
    private toolbarCompacted = false;
    private consoleEntries: DesktopConsoleEntry[] = [];
    private disposed = false;

    private get commandAdapter() { return this.projectSession.commandAdapter; }
    private get projectStorage() { return this.projectSession.projectStorage; }
    private get liveSessionBridge() { return this.projectSession.liveSessionBridge; }
    private get projectSnapshot(): EditorProjectSnapshot | null { return this.projectSession.snapshot; }
    private get runtimePreview(): RuntimePreviewController { return this.documentAuthoring.preview; }
    private get authoringJsonDialog(): fgui.Window | null { return this.authoringDialogs.getActiveDialog(); }
    private set authoringJsonDialog(dialog: fgui.Window | null) { this.authoringDialogs.setActiveDialog(dialog); }

    private get leftDockVisible(): boolean { return this.desktopLayout.leftDockVisible; }
    private set leftDockVisible(value: boolean) { this.desktopLayout.leftDockVisible = value; }
    private get leftTopPanelMode(): DesktopLeftTopPanelMode { return this.desktopLayout.leftTopPanelMode; }
    private set leftTopPanelMode(value: DesktopLeftTopPanelMode) { this.desktopLayout.leftTopPanelMode = value; }
    private get hierarchyPanelMode(): DesktopHierarchyPanelMode { return this.desktopLayout.hierarchyPanelMode; }
    private set hierarchyPanelMode(value: DesktopHierarchyPanelMode) { this.desktopLayout.hierarchyPanelMode = value; }
    private get inspectorPanelMode(): DesktopInspectorPanelMode { return this.desktopLayout.inspectorPanelMode; }
    private set inspectorPanelMode(value: DesktopInspectorPanelMode) { this.desktopLayout.inspectorPanelMode = value; }
    private get timelineVisible(): boolean { return this.desktopLayout.timelineVisible; }
    private set timelineVisible(value: boolean) { this.desktopLayout.timelineVisible = value; }
    private get consoleVisible(): boolean { return this.desktopLayout.consoleVisible; }
    private set consoleVisible(value: boolean) { this.desktopLayout.consoleVisible = value; }
    private get libraryPackageId(): string { return this.libraryController.packageId; }
    private set libraryPackageId(value: string) { this.libraryController.setPackageId(value); }
    private get selectedLibraryResourceSelectors(): EditorResourceSelector[] {
        return this.libraryController.resourceSelectors;
    }
    private set selectedLibraryResourceSelectors(value: EditorResourceSelector[]) {
        this.libraryController.setResourceSelection(value);
    }
    private get selectedPackageId(): string { return this.documentAuthoring.packageId; }
    private get selectedComponentId(): string { return this.documentAuthoring.componentId; }
    private get selectedDisplayNodeId(): string { return this.documentAuthoring.primaryNodeId; }
    private get selectedDisplayNodeIds(): string[] { return this.documentAuthoring.nodeIds; }
    private get selectedResourceFolder(): LibraryResourceFolderSelector | null {
        const selection = this.libraryController.getInspectorSelection();
        return selection?.kind === "folder" ? selection : null;
    }

    constructor(
        chrome: EditorShellChrome,
        projectSession: EditorProjectSession,
        documentAuthoring: EditorDocumentAuthoring,
        workspaceLifecycle: EditorWorkspaceLifecycle,
        inspector: EditorInspector,
        projectExplorer: EditorProjectExplorer,
        authoringDialogs: EditorAuthoringDialogs,
        displayListAuthoring: EditorDisplayListAuthoring,
        timeline: EditorTimeline,
        resourceAuthoring: EditorResourceAuthoring,
    ) {
        this.chrome = chrome;
        this.mainView = chrome.mainView;
        this.actionUnbinders.push(chrome.bindStatusReporter((message, level) => this.setStatus(message, level)));
        this.actionUnbinders.push(chrome.bindTransientStatusReporter((message) => this.setTransientStatus(message)));
        this.actionUnbinders.push(chrome.bindLayoutRequester(() => this.layout()));
        this.projectSession = projectSession;
        this.unbindProjectSnapshot = projectSession.onDidResetSnapshot((snapshot, previous) => {
            this.renderProjectSnapshot(snapshot, previous);
        });
        this.unbindLiveProjectSnapshot = projectSession.onDidSyncSnapshot((snapshot, operations) => {
            this.renderLiveProjectSnapshot(snapshot, operations);
        });
        this.documentAuthoring = documentAuthoring;
        this.workspaceLifecycle = workspaceLifecycle;
        this.unbindDocumentAuthoring = documentAuthoring.bind({
            activateDocument: (tab) => this.onDocumentActivated(tab),
            requestCloseDocument: (tab, event) => this.requestDocumentTabClose(tab, event),
            closeDocument: (tab) => this.onDocumentClosed(tab),
            changeGroupPathDepth: (depth, closedGroupId) => this.onGroupPathDepthChanged(depth, closedGroupId),
            selectPreviewNodes: (nodeIds, primaryNodeId) => this.onPreviewNodesSelected(nodeIds, primaryNodeId),
            runtimePackageLoaded: (result) => this.onRuntimePreviewPackageLoad(result),
            previewViewChanged: (zoom, panX, panY) => this.onPreviewViewChanged(zoom, panX, panY),
            createNode: (point) => this.placeDesktopPrimitive(point),
            openNode: (nodeId) => this.openCanvasNode(nodeId),
            showCanvasContextMenu: () => {
                if (!this.objectPickSession) this.editorMenus.showCanvasContextMenu();
            },
            emptyDoubleClick: () => {
                if (!this.objectPickSession) this.onCanvasEmptyDoubleClick();
            },
            showGraphPointContextMenu: (nodeId, pointIndex, anchor) => (
                this.showGraphPointContextMenu(nodeId, pointIndex, anchor)
            ),
            canvasTransformCommitted: (event) => {
                if (this.controllerTimeline.isTimelineRecording()) {
                    void this.controllerTimeline.recordCanvasKeyframe(event.kind, event.nodeId, event.values);
                }
            },
            refreshPreview: () => this.populatePreviewFromSnapshot(),
        });
        this.holder = chrome.holder;
        this.menuBar = chrome.menuBar;
        this.toolbar = chrome.toolbar;
        this.startScene = chrome.startScene;
        this.statusLine = chrome.statusLine;
        this.panels = chrome.panels;
        this.resourcePreview = projectExplorer.resourcePreview;
        this.treeInteraction = projectExplorer.treeInteraction;
        this.libraryController = projectExplorer.library;
        this.projectExplorer = projectExplorer;
        this.unbindProjectExplorer = projectExplorer.bind({
            editPackageGroups: () => this.showPackageGroupsEditor(),
            applyLibrarySelection: (data, preserve) => this.applyLibrarySelection(data, preserve),
            clearLibrarySelection: () => {
                this.clearResourceSelection();
                this.populateInspectorFromSnapshot();
                this.layoutInspectorLines();
            },
            resourceViewStateChanged: () => this.saveResourceViewState(),
            showLibraryContextMenu: (cell, data) => this.showLibraryContextMenu(cell, data),
            showHierarchyContextMenu: (cell, data) => this.showHierarchyContextMenu(cell, data),
            openLibraryItem: (data) => this.openLibraryItem(data),
            openHierarchyNode: (data) => {
                if (this.objectPickSession) return;
                this.openSelectedGroup(data.nodeId) || this.openReferencedComponent(data.nodeId);
            },
            applyLibraryFolderMove: async (selectors, toPath) => {
                await this.resourceAuthoring.moveResourcesToPath(selectors, toPath);
            },
            resolveExternalLibraryDropTarget: (stageX, stageY, data) => {
                const hit = findEditorResourceDropTarget(stageX, stageY);
                if (!hit) return null;
                const resourceId = data.kind === "component" ? data.componentId : data.resourceId;
                const url = getProjectResourceUrl({ packageId: data.packageId, resourceId });
                return {
                    bounds: hit.bounds,
                    apply: () => {
                        hit.target.applyDroppedResourceUrl(url);
                        this.setStatus(`已将资源 URL 填入输入框：${url}`);
                    },
                };
            },
            getComponentPreviewEnabled: () => this.editorPreferences.componentPreviewEnabled,
            setComponentPreviewEnabled: (enabled) => this.updateEditorPreferences({
                ...this.editorPreferences,
                componentPreviewEnabled: enabled,
            }),
            activateDocument: (packageId, componentId) => this.activateDocumentTab({ packageId, componentId }),
            documentSelectionChanged: () => {
                this.clearResourceSelection();
                this.populateInspectorFromSnapshot();
                this.runtimePreview.selectNodes(this.selectedDisplayNodeIds, this.selectedDisplayNodeId);
                this.layoutInspectorLines();
            },
            deactivateTimelineKeyboard: () => this.controllerTimeline.setKeyboardActive(false),
            showLeftPanel: (mode, ensureVisible) => {
                if (ensureVisible) {
                    this.showEditorWorkspace();
                    if (!this.leftDockVisible) {
                        this.leftDockVisible = true;
                        this.saveDesktopLayoutState();
                    }
                }
                this.leftTopPanelMode = mode;
            },
            showReferencePanel: () => {
                this.showEditorWorkspace();
                if (!this.desktopLayout.inspectorDockVisible) {
                    this.desktopLayout.inspectorDockVisible = true;
                    this.saveDesktopLayoutState();
                }
                this.inspectorPanelMode = "reference";
            },
            replaceResourceReferences: (from, to, options) => {
                this.resourceAuthoring.replaceResourceReferences(from, to, options);
            },
            setTransientStatus: (message) => this.setTransientStatus(message),
        });
        this.inspectorCommandPanel = inspector;
        this.unbindInspectorActions = inspector.bindActions((action) => this.onInspectorPanelAction(action));
        this.unbindInspectorObjectPick = inspector.bindObjectPick((request) => this.startObjectPick(request));
        this.favoritesView = chrome.favoritesView;
        this.searchView = chrome.searchView;
        this.libraryDock = chrome.libraryDock;
        this.hierarchyDock = chrome.hierarchyDock;
        this.referenceView = chrome.referenceView;
        this.transitionListView = chrome.transitionListView;
        this.testView = chrome.testView;
        this.publishedTest = new PublishedTestController(this.testView, {
            getSelectedPackage: () => this.getSelectedPackage(),
            getSelectedComponent: () => this.getSelectedComponent(),
            getSelectedComponentSelector: () => this.getSelectedComponentSelector(),
            getWorkingProject: () => this.liveSessionBridge.getWorkingProject(),
            getPreviewControllerIndex: (controllerName) => this.controllerTimeline.getPreviewControllerIndex(controllerName),
            ensureRuntimePackageLoaded: (packageName) => {
                const projectId = this.projectSnapshot?.project.id || "";
                return this.runtimePreview.ensurePublishedPackageLoaded(projectId, packageName);
            },
            isDirty: () => this.commandAdapter.getSessionState().dirty,
            requiresRuntimePublish: () => this.runtimePreview.requiresRuntimePublish(),
            setToolbarActive: (active) => {
                this.toolbar.getController("test").selectedIndex = active ? 1 : 0;
                this.controllerTimeline.setTestMode(active);
                if (active) {
                    this.controllerTimeline.stopPlaybackAndClearOverrides();
                    this.syncToolbarViewScale(this.publishedTest.getZoom());
                } else {
                    const view = this.runtimePreview.getViewState();
                    this.onPreviewViewChanged(view.zoom, view.panX, view.panY);
                }
            },
            onZoomChanged: (zoom) => {
                this.syncToolbarViewScale(zoom);
                this.setTransientStatus(`测试视口缩放：${Math.round(zoom * 100)}%。`);
            },
            requestLayout: () => this.layout(),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            setStatus: (message) => this.setStatus(message),
        });
        this.timelineView = chrome.timelineView;
        this.controllerTimeline = timeline.controller;
        this.unbindTimeline = timeline.bind({
            applyPreparation: (preparation, identity) => this.applyAuthoringPreparation(preparation, identity),
            getTimelineVisible: () => this.timelineVisible,
            setTimelineVisible: (visible) => { this.timelineVisible = visible; },
            setConsoleVisible: (visible) => { this.consoleVisible = visible; },
            getLeftDockVisible: () => this.leftDockVisible,
            setLeftDockVisible: (visible) => { this.leftDockVisible = visible; },
            showTransitionPanel: () => { this.hierarchyPanelMode = "transition"; },
            playTestTransition: (name) => this.publishedTest.playTransition(name),
            showEditorWorkspace: () => this.showEditorWorkspace(),
            layout: () => this.layout(),
            saveLayout: () => this.saveDesktopLayoutState(),
            onGroupPathAutoExited: () => this.syncDisplayNodeSelectionViews(),
        });
        this.authoringDialogs = authoringDialogs.controller;
        this.unbindAuthoringDialogs = authoringDialogs.bind({
            getSelectedControllerName: () => this.controllerTimeline.selectedControllerName,
            setSelectedControllerName: (name) => { this.controllerTimeline.selectedControllerName = name; },
            getSelectedTransitionName: () => this.controllerTimeline.selectedTransitionName,
            getCustomPropertyDefinitions: () => this.getSelectedComponentCustomPropertyDefinitions(),
            getExportedControllers: () => this.getSelectedComponentExportedControllers(),
            applyDisplayNodeCommand: (command, summary) => this.applyDisplayNodePropsCommand(command, summary),
            applyPreparation: (preparation, identity) => this.applyAuthoringPreparation(preparation, identity),
            activateDocument: (packageId, componentId) => this.activateDocumentTab({ packageId, componentId }),
            onTimelineItemApplied: (itemIndex) => {
                this.controllerTimeline.setSelectedTimelineItemIndex(itemIndex);
                this.controllerTimeline.populateTimeline();
            },
            createActionMenu: () => this.createActionMenu(),
            addMenuItem: (menu, name, title, handler) => this.addMenuItem(menu, name, title, handler),
        });
        this.displayListAuthoring = displayListAuthoring;
        this.unbindDisplayListAuthoring = displayListAuthoring.bind({
            refreshSelectionViews: () => this.syncDisplayNodeSelectionViews(),
            refreshProjectViews: () => this.refreshProjectViews(),
        });
        this.resourceAuthoring = resourceAuthoring.controller;
        this.unbindResourceAuthoring = resourceAuthoring.bind({
            getSelectedLibraryResourceSelectors: () => this.libraryController.getSelectedResourceSelectors(this.leftTopPanelMode),
            applyPreparation: (preparation, identity) => this.applyAuthoringPreparation(preparation, identity),
            applyLibrarySelection: (data, preserve) => this.applyLibrarySelection(data, preserve),
            refreshProjectViews: () => this.refreshProjectViews(),
            createActionMenu: () => this.createActionMenu(),
            addMenuItem: (menu, name, title, handler) => this.addMenuItem(menu, name, title, handler),
            showActionMenu: (menu, anchor, source, status) => this.showActionMenu(menu, anchor, source, status),
            showSelectedResourceInspector: () => this.showSelectedResourceInspector(),
            removeSelectedComponent: () => this.requestAuthoringRemoveComponent(),
        });
        this.editorMenus = new EditorMenuController({
            getState: () => ({
                canUndo: this.commandAdapter.canUndo(),
                canRedo: this.commandAdapter.canRedo(),
                shortcuts: this.editorPreferences.shortcuts,
                selectedNodeCount: this.selectedDisplayNodeIds.length,
                canPaste: this.displayListAuthoring.canPaste,
                hasSelectedComponent: Boolean(this.getSelectedComponent()),
                selectedNodeIsGroup: this.getSelectedDisplayNode()?.type === "GGroup",
                groupDepth: this.getActiveGroupPath().length,
                canShowInLibrary: Boolean(this.getSelectedDisplayNodeResourceSelector()),
                timelineVisible: this.timelineVisible,
                selectedTransition: Boolean(this.controllerTimeline.selectedTransitionName),
                selectedTimelineItem: this.controllerTimeline.getSelectedTimelineItemIndex() >= 0,
                hierarchyExpanded: this.projectExplorer.hierarchyExpanded,
                leftTopPanelMode: this.leftTopPanelMode,
                leftDockVisible: this.leftDockVisible,
                inspectorDockVisible: this.desktopLayout.inspectorDockVisible,
                consoleVisible: this.consoleVisible,
                hasLoadedProject: Boolean(this.projectSnapshot),
                documentCount: this.documentAuthoring.count,
                hasActiveDocument: Boolean(this.getActiveDocumentTab()),
                hasReferencedComponent: Boolean(this.getReferencedComponentTab()),
            }),
            run: (command) => this.runEditorMenuCommand(command),
            createMenu: () => this.createActionMenu(),
            addItem: (menu, name, title, handler, shortcut) => this.addMenuItem(
                menu,
                name,
                title,
                handler,
                shortcut,
            ),
            setEnabled: setEditorFormActionEnabled,
            showMenu: (menu, anchor, source, status) => this.showActionMenu(menu, anchor, source, status),
            setStatus: (message) => this.setTransientStatus(message),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
        });
        this.consoleView = chrome.consoleView;
        this.populateDesktopConsole();
        this.desktopLayout = new DesktopLayoutController({
            mainView: this.mainView,
            holder: this.holder,
            startScene: this.startScene,
            statusLine: this.statusLine,
            panels: this.panels,
            libraryDock: this.libraryDock,
            hierarchyDock: this.hierarchyDock,
            previewDock: chrome.previewDock,
            inspectorDock: chrome.inspectorDock,
            bottomDock: chrome.bottomDock,
            bottomDockCloseButton: chrome.bottomDockCloseButton,
            favoritesView: this.favoritesView,
            searchView: this.searchView,
            referenceView: this.referenceView,
            transitionListView: this.transitionListView,
            timelineView: this.timelineView,
            consoleView: this.consoleView,
            testView: this.testView,
            getComponentPreviewEnabled: () => this.editorPreferences.componentPreviewEnabled,
            getSelectedTransitionName: () => this.controllerTimeline.selectedTransitionName,
            getWorkspaceName: () => this.projectStorage.getWorkspaceName(),
            isTestActive: () => this.publishedTest.isActive(),
            afterLayout: () => {
                this.controllerTimeline.fitLayout();
                this.publishedTest.layout();
                this.runtimePreview.layout();
                this.layoutInspectorLines();
            },
            onLibraryColumnsResized: () => this.libraryController.relayoutTwoColumnList(),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            setStatus: (message) => this.setStatus(message),
        });
        this.unbindWorkspaceLifecycle = workspaceLifecycle.bind({
            persistWorkspaceViewState: () => this.saveDesktopLayoutState(),
            resetAndRestoreWorkspaceViewState: () => {
                this.libraryPackageId = "";
                this.clearResourceSelection();
                this.selectedLibraryResourceSelectors = [];
                this.applyDefaultDesktopLayoutState();
                this.restoreDesktopLayoutState();
                this.restoreResourceViewState();
            },
            showStartScene: () => this.showStartScene(),
            stopPublishedTestQuietly: () => this.publishedTest.stop(false),
            showWorkspaceIssueGuidance: (guidance) => showWorkspaceIssueGuidanceDialog({
                getActiveDialog: () => this.authoringJsonDialog,
                setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
                setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
                setStatus: (message) => this.setStatus(message),
                importProject: this.chrome.hasAction("workspace:importProject")
                    ? () => this.runEditorAction("workspace:importProject")
                    : undefined,
                openWorkspaces: () => this.showBrowserWorkspaceSelector(),
                retryConnect: () => void this.workspaceLifecycle.initialize(),
                eventOwner: this,
            }, guidance),
            applyDeepLinkTarget: (target) => {
                const resolved = resolveDeepLinkTarget(this.projectSession.snapshot, target);
                if (resolved.packageId) {
                    this.libraryPackageId = resolved.packageId;
                    this.applyLibrarySelection({ kind: "package", packageId: resolved.packageId });
                }
                if (resolved.packageId && resolved.componentId) {
                    this.activateDocumentTab({
                        packageId: resolved.packageId,
                        componentId: resolved.componentId,
                    });
                    this.setDebugAttribute(
                        "data-fairy-editor-deeplink-target",
                        `${resolved.packageId}/${resolved.componentId}`,
                    );
                    return {
                        matched: true,
                        summary: `已定位到组件：${resolved.packageName || resolved.packageId}/${resolved.componentName || resolved.componentId}。`,
                    };
                }
                if (resolved.packageId) {
                    this.setDebugAttribute("data-fairy-editor-deeplink-target", resolved.packageId);
                    return {
                        matched: !resolved.warning,
                        warning: resolved.warning,
                        summary: `已定位到包：${resolved.packageName || resolved.packageId}。`,
                    };
                }
                this.setDebugAttribute("data-fairy-editor-deeplink-target", "unmatched");
                return {
                    matched: false,
                    warning: resolved.warning,
                };
            },
            confirmRemoteAssetImport: (request) => showRemoteAssetConfirmDialog({
                getActiveDialog: () => this.authoringJsonDialog,
                setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
                setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
                setStatus: (message) => this.setStatus(message),
                eventOwner: this,
            }, request),
            showRemoteImportProgress: (request) => showRemoteAssetProgressDialog({
                ...request,
                setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
                eventOwner: this,
            }),
            showModalWait: (message) => {
                if (typeof fgui !== "undefined" && typeof fgui.GRoot?.inst?.showModalWait === "function") {
                    fgui.GRoot.inst.showModalWait(message);
                }
                this.setDebugAttribute("data-fairy-editor-modal-wait", "open");
            },
            closeModalWait: () => {
                if (typeof fgui !== "undefined" && typeof fgui.GRoot?.inst?.closeModalWait === "function") {
                    fgui.GRoot.inst.closeModalWait();
                }
                this.setDebugAttribute("data-fairy-editor-modal-wait", "closed");
            },
        });
        this.restoreEditorPreferences();
        this.restoreDesktopLayoutState();
        this.restoreResourceViewState();
        this.configureMainViewControllers();
        this.populateStaticData();
        this.registerEditorActions();
        this.bindActions();
        this.configureToolbarCapabilities();
        setEditorResourceUrlResolver((url) => this.describeResourceUrl(url));
        this.layout();
        void this.workspaceLifecycle.initialize(readWindowUrlLaunchAssetRequest());

        Laya.stage.on(Laya.Event.RESIZE, this, this.onStageResize);
        Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
        Laya.stage.on(Laya.Event.KEY_DOWN, this, this.onStageKeyDown);
        Laya.stage.on(Laya.Event.KEY_UP, this, this.onStageKeyUp);
        if (typeof window !== "undefined") {
            window.addEventListener("resize", this.onBrowserWindowResize);
            window.addEventListener("blur", this.onBrowserWindowBlur);
            this.actionUnbinders.push(observeDevicePixelRatioChanges(this.onBrowserWindowResize));
        }
        this.actionUnbinders.push(installLayaTranslationRepaintGuard());
        this.actionUnbinders.push(installAdaptiveIdleRenderThrottle({
            isAnimationActive: () => {
                if (this.publishedTest.isActive()) return true;
                if (this.controllerTimeline.isPlaying()) return true;
                if (this.resourcePreview.hasActiveAnimation()) return true;
                if (this.runtimePreview.hasActiveAnimation()) return true;
                const modalWaitPane = typeof fgui !== "undefined"
                    ? (fgui.GRoot?.inst as unknown as { _modalWaitPane?: { parent?: unknown } } | undefined)?._modalWaitPane
                    : undefined;
                return Boolean(modalWaitPane?.parent);
            },
        }));
        this.pwaManager = createEditorPwaManager({
            onUpdateAvailable: () => {
                this.setStatus("检测到新版编辑器已就绪，保存当前工作后可在“帮助 → 应用新版本并重新加载”中更新。");
            },
            onInstalled: () => {
                this.setStatus("已将 FairyGUI Editor Online 安装为独立桌面应用。");
            },
            onNetworkChange: (offline) => {
                this.setTransientStatus(
                    offline
                        ? "当前处于离线模式，浏览器本地工作区仍可正常编辑与保存。"
                        : "网络已恢复在线。",
                );
            },
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
        });
        this.setStatus("正在加载项目快照…");
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (typeof fgui !== "undefined" && typeof fgui.GRoot?.inst?.closeModalWait === "function") {
            fgui.GRoot.inst.closeModalWait();
        }

        Laya.stage.off(Laya.Event.RESIZE, this, this.onStageResize);
        Laya.stage.off(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
        Laya.stage.off(Laya.Event.KEY_DOWN, this, this.onStageKeyDown);
        Laya.stage.off(Laya.Event.KEY_UP, this, this.onStageKeyUp);
        if (typeof window !== "undefined") {
            window.removeEventListener("resize", this.onBrowserWindowResize);
            window.removeEventListener("blur", this.onBrowserWindowBlur);
        }
        this.unbindProjectSnapshot();
        this.unbindLiveProjectSnapshot();
        this.unbindDocumentAuthoring();
        this.cancelObjectPick(false);
        this.unbindInspectorActions();
        this.unbindInspectorObjectPick();
        this.unbindProjectExplorer();
        this.unbindResourceAuthoring();
        this.unbindDisplayListAuthoring();
        this.unbindWorkspaceLifecycle();
        this.unbindTimeline();
        this.unbindAuthoringDialogs();
        this.unbindActions();
        clearEditorCursorOwner("object-pick-hierarchy");
        setEditorResourceUrlResolver(null);
        disposePopupMenu(this.actionMenu);
        this.actionMenu = null;
        this.pwaManager.dispose();
        this.publishedTest.dispose();
        this.desktopLayout.dispose();
    }

    layout(): void {
        if (this.disposed) return;
        this.desktopLayout.layout();
        this.chrome.notifyLayout();
    }

    private cancelDockSplitterDrag(restore: boolean): boolean {
        return this.desktopLayout.cancelSplitterDrag(restore);
    }

    private toggleDesktopDock(dock: "left" | "inspector"): void {
        this.desktopLayout.toggleDock(dock);
    }

    private getWorkspaceLocalStorageKey(key: string): string {
        return `${key}:${this.projectStorage.getWorkspaceName()}`;
    }

    private readWorkspaceLocalStorage(key: string): string | null {
        const scoped = localStorage.getItem(this.getWorkspaceLocalStorageKey(key));
        if (scoped !== null) return scoped;
        return this.projectStorage.getWorkspaceName() === DEFAULT_BROWSER_WORKSPACE_ID
            ? localStorage.getItem(key)
            : null;
    }

    private saveResourceViewState(): void {
        try {
            const workspace = this.projectStorage.getWorkspaceName();
            localStorage.setItem(this.getWorkspaceLocalStorageKey("fairygui-editor-online.resource-view.v1"), JSON.stringify({
                ...this.libraryController.getViewState(),
                linked: this.projectExplorer.linked,
                branch: this.activeBranch,
                language: this.activeLanguagePath,
                canvas: this.canvasSettings,
                canvasPerDocumentZoom: this.documentAuthoring.usePerDocumentView,
                snapToGrid: this.desktopSnapEnabled,
                twoColumn: this.panels.library.getChild("btnTwoColumn").asButton.selected,
            }));
            this.setDebugAttribute(
                "data-fairy-editor-resource-view-save",
                `${workspace}:${this.panels.library.getChild("btnTwoColumn").asButton.selected ? "two" : "one"}`,
            );
        } catch (error) {
            this.setDebugAttribute(
                "data-fairy-editor-resource-view-save",
                `error:${error instanceof Error ? error.message : String(error)}`,
            );
            // View preferences are optional and never block authoring.
        }
    }

    private restoreResourceViewState(): void {
        try {
            const raw = this.readWorkspaceLocalStorage("fairygui-editor-online.resource-view.v1");
            const state = raw ? JSON.parse(raw) as Record<string, unknown> : {};
            this.libraryController.restoreViewState(state);
            this.projectExplorer.linked = state.linked === true;
            this.activeBranch = typeof state.branch === "string" ? state.branch : "";
            this.activeLanguagePath = typeof state.language === "string" ? state.language : "";
            if (state.canvas && typeof state.canvas === "object") this.canvasSettings = {
                ...this.canvasSettings,
                ...state.canvas as Partial<RuntimePreviewCanvasSettings>,
            };
            this.documentAuthoring.usePerDocumentView = state.canvasPerDocumentZoom === true;
            this.desktopSnapEnabled = state.snapToGrid === true;
            this.panels.library.getChild("btnTwoColumn").asButton.selected = state.twoColumn === true;
            this.setDebugAttribute(
                "data-fairy-editor-resource-view-restore",
                `${this.projectStorage.getWorkspaceName()}:${state.twoColumn === true ? "two" : "one"}`,
            );
            const slider = this.panels.library.getChild("iconSize").asCom.getChild("slider").asSlider;
            slider.value = this.libraryController.getViewState().iconSizeStep;
            this.runtimePreview?.setCanvasSettings(this.canvasSettings);
            this.runtimePreview?.setSnapEnabled(this.desktopSnapEnabled, this.canvasSettings.gridSize);
        } catch {
            this.libraryController.restoreViewState({});
        }
    }

    private restoreDesktopLayoutState(): void {
        this.desktopLayout.restore();
    }

    private saveDesktopLayoutState(): void {
        this.desktopLayout.save();
    }

    private applyDefaultDesktopLayoutState(): void {
        this.desktopLayout.applyDefaults();
    }

    private resetDesktopLayout(): void {
        this.desktopLayout.reset();
    }

    private restoreEditorPreferences(): void {
        try {
            this.editorPreferences = parseEditorPreferences(
                localStorage.getItem(EDITOR_PREFERENCES_STORAGE_KEY),
            );
        } catch {
            this.editorPreferences = createDefaultEditorPreferences();
        }
        this.applyEditorPreferences();
    }

    private updateEditorPreferences(preferences: EditorPreferences): void {
        const previewChanged = this.editorPreferences.componentPreviewEnabled !== preferences.componentPreviewEnabled;
        this.editorPreferences = preferences;
        try {
            localStorage.setItem(EDITOR_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
        } catch {
            // Preferences persistence is optional and must not block authoring.
        }
        this.applyEditorPreferences();
        if (previewChanged) this.projectExplorer.resourcePreview.refreshComponentPreview();
        this.layout();
        this.setStatus("偏好设置已保存到当前浏览器。");
    }

    private applyEditorPreferences(): void {
        const language = this.editorPreferences.language === "system"
            ? (navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en")
            : this.editorPreferences.language;
        document.documentElement.lang = language;
        const font = this.editorPreferences.uiFont.trim() || "Arial";
        Laya.Config.defaultFont = font;
        const applyFont = (object: fgui.GObject): void => {
            if (object.name === "docContainer" || object === this.testView) return;
            if (object instanceof fgui.GTextField) object.font = font;
            if (!(object instanceof fgui.GComponent)) return;
            for (let index = 0; index < object.numChildren; index += 1) applyFont(object.getChildAt(index));
        };
        for (const root of [
            this.menuBar,
            this.toolbar,
            this.startScene,
            this.statusLine,
            this.libraryDock,
            this.hierarchyDock,
            this.chrome.previewDock,
            this.chrome.inspectorDock,
            this.chrome.bottomDock,
            ...Object.values(this.panels),
        ]) {
            applyFont(root);
        }
        this.setDebugAttribute("data-fairy-editor-language", language);
        this.setDebugAttribute("data-fairy-editor-ui-font", font);
    }

    private configureMainViewControllers(): void {
        this.mainView.getController("start").selectedIndex = 0;
        this.mainView.getController("menu").selectedIndex = 0;
        this.startScene.visible = false;
        this.statusLine.visible = true;
        this.mainView.getChild("userInfo").visible = false;
        this.toolbar.getChild("tbImport").tooltips = "导入项目";
        this.startScene.getChild("n3").asRichTextField.text = "[url=create]创建浏览器工作区[/url]";
        this.startScene.getChild("n4").asRichTextField.text = "[url=open]导入项目...[/url]";
        this.startScene.getChild("n5").asRichTextField.text = "[url=open_folder]从文件夹导入...[/url]";

        const viewScale = this.toolbar.getChild("viewScale").asComboBox;
        viewScale.items = ["25%", "33%", "50%", "75%", "100%", "125%", "150%", "200%", "300%", "400%", "800%"];
        viewScale.values = ["0.25", "0.33", "0.5", "0.75", "1", "1.25", "1.5", "2", "3", "4", "8"];
        viewScale.selectedIndex = 4;
        viewScale.tooltips = "画布缩放 (Ctrl+滚轮 / Ctrl+= / Ctrl+- / Ctrl+1)";

        this.refreshToolbarSettingsSelectors();
        this.toolbar.getController("test").selectedIndex = 0;
    }

    private refreshToolbarSettingsSelectors(): void {
        const project = this.liveSessionBridge.getWorkingProject() as {
            branches?: string[];
            settings?: { i18n?: { langFiles?: Array<{ name?: string; path?: string }> } };
        } | null;
        const branches = this.toolbar.getChild("branches").asComboBox;
        branches.items = ["main", ...(project?.branches || [])];
        branches.values = ["", ...(project?.branches || [])];
        if (!branches.values.includes(this.activeBranch)) this.activeBranch = "";
        branches.selectedIndex = Math.max(0, branches.values.indexOf(this.activeBranch));
        this.libraryController?.setActiveBranch(this.activeBranch);
        const languageFiles = project?.settings?.i18n?.langFiles || [];
        const lang = this.toolbar.getChild("lang").asComboBox;
        lang.items = ["default", ...languageFiles.map((item) => item.name || item.path || "language")];
        lang.values = ["", ...languageFiles.map((item) => item.path || item.name || "")];
        if (!lang.values.includes(this.activeLanguagePath)) this.activeLanguagePath = "";
        lang.selectedIndex = Math.max(0, lang.values.indexOf(this.activeLanguagePath));
        this.setDebugAttribute("data-fairy-editor-branches", branches.values.join(","));
        this.setDebugAttribute("data-fairy-editor-languages", lang.values.join(","));
    }

    private openProjectSettingsDialog(initialTab: ProjectSettingsTabId = "basic"): void {
        openProjectSettingsEditor({
            getWorkingProject: () => this.liveSessionBridge.getWorkingProject(),
            getActiveDialog: () => this.authoringJsonDialog,
            setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
            applyPreparation: (preparation) => this.applyAuthoringPreparation(preparation),
            applyDisplayNodeCommands: (commands, summary) => this.applyDisplayNodePropsCommands(commands, summary),
            download: downloadBrowserFile,
            runWorkspaceTextFileTask: async (task) => {
                await this.enqueueAuthoringOperation(async () => {
                    const state = await this.projectStorage.initialize();
                    const adapter = this.projectStorage.getAdapter();
                    if (!state.available || !adapter) {
                        throw new Error(state.error || "Browser workspace storage is unavailable.");
                    }
                    await task({
                        read: async (path) => await adapter.exists(path) ? await adapter.readFile(path) : null,
                        write: (path, content) => adapter.writeFile(path, content),
                    });
                });
            },
            setStatus: (message) => this.setStatus(message),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            initialTab,
            eventOwner: this,
        });
    }

    private showPackageGroupsEditor(): void {
        openPackageGroupsEditor({
            getWorkingProject: () => this.liveSessionBridge.getWorkingProject(),
            getPackages: () => this.projectSnapshot?.packages || [],
            getLocalPackageIds: () => this.libraryController.getLocalPackageIds(),
            setLocalPackageIds: (ids) => {
                this.libraryController.setLocalPackageIds(ids);
                this.projectExplorer.populateLibrary();
            },
            getActiveDialog: () => this.authoringJsonDialog,
            setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
            applyPreparation: (preparation) => this.applyAuthoringPreparation(preparation),
            setStatus: (message) => this.setStatus(message),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            eventOwner: this,
        });
    }

    private populateStaticData(): void {
        this.populateMenuBar();
        this.projectExplorer.populateFallbackLibrary();
        this.populateFallbackDocument();
        this.populateFallbackPreview();
        this.projectExplorer.populateFallbackHierarchy();
        this.renderInspectorLines(["正在打开项目…"]);
    }

    private populateMenuBar(): void {
        const menuList = this.menuBar.getChild("list").asList;
        menuList.removeChildrenToPool();

        for (const itemDef of MENU_ITEMS) {
            const item = menuList.addItemFromPool().asButton;
            item.title = itemDef.title;
            item.data = itemDef.action;
            this.listenClick(item, this.onMenuItemClick, [item]);
            this.listenEvent(item, Laya.Event.ROLL_OVER, this.onMenuItemHover, [item]);
        }
    }

    private configureToolbarCapabilities(): void {
        const packageButton = this.toolbar.getChild("tbCreatePkg");
        packageButton.grayed = false;
        packageButton.touchable = true;
        packageButton.tooltips = "新建空白资源包";
        const componentButton = this.toolbar.getChild("tbCreateCom");
        componentButton.grayed = false;
        componentButton.touchable = true;
        componentButton.tooltips = "在当前资源包中新建空白组件";
        const buttonButton = this.toolbar.getChild("tbCreateButton");
        buttonButton.grayed = false;
        buttonButton.touchable = true;
        buttonButton.tooltips = "在当前资源包中新建按钮组件";
        const labelButton = this.toolbar.getChild("tbCreateLabel");
        labelButton.grayed = false;
        labelButton.touchable = true;
        labelButton.tooltips = "在当前资源包中新建标签组件";
        for (const [childName, templateName] of [
            ["tbCreateComboBox", "下拉框"],
            ["tbCreateProgressBar", "进度条"],
            ["tbCreateSlider", "滑动条"],
        ] as const) {
            const button = this.toolbar.getChild(childName);
            button.grayed = false;
            button.touchable = true;
            button.tooltips = `在当前资源包中新建${templateName}组件`;
        }
        for (const [childName, tooltip] of [
            ["tbCreateFont", "使用 FNT 和纹理新建位图字体"],
            ["tbCreateMc", "使用图片序列、GIF 或 Sprite Sheet 新建动画"],
        ] as const) {
            const button = this.toolbar.getChild(childName);
            button.grayed = false;
            button.touchable = true;
            button.tooltips = tooltip;
        }
        for (const [childName, tooltip] of [
            ["tbCanvas", "画布显示设置"],
            ["tbBranch", "项目分支设置"],
            ["tbLang", "项目语言设置"],
        ] as const) {
            const button = this.toolbar.getChild(childName);
            button.grayed = false;
            button.touchable = true;
            button.tooltips = tooltip;
        }
        this.toolbar.getChild("tbImport").visible = false;
        this.toolbar.getChild("tbSaveAll").visible = false;
        this.toolbar.getChild("tbPublish").visible = false;
        const publishDesc = this.toolbar.getChild("tbPublishDesc");
        if (publishDesc) publishDesc.visible = false;
        this.toolbar.getChild("tbPublishSettings").visible = false;
        this.toolbar.getChild("tbTest").visible = true;
        if (!this.toolbarCompacted && publishDesc) {
            this.toolbarCompacted = true;
            for (const childName of [
                "tbPublishSettings", "n81", "tbTest", "tbStopTest", "tbReload",
                "n125", "tbCanvas", "viewScale", "n101", "tbBranch", "branches", "tbLang", "lang",
            ]) {
                const child = this.toolbar.getChild(childName);
                if (child) child.x = Math.max(0, child.x - 30);
            }
        }
    }

    private populateFallbackDocument(): void {
        const tabs = this.panels.document.getChild("tabs").asList;
        tabs.removeChildrenToPool();
        const tab = tabs.addItemFromPool().asButton;
        tab.title = "Builder/MainView";
        tab.selected = true;
        this.controllerTimeline.populateControllerPanel();
        this.controllerTimeline.populateTimeline();
    }

    private populateFallbackPreview(): void {
        this.panels.preview.getChild("desc").text = "Builder/MainView";
    }

    private refreshProjectViews(
        invalidation: ProjectionInvalidation = "refresh-runtime-preview",
    ): void {
        if (this.disposed) return;
        this.refreshToolbarSettingsSelectors();
        this.projectExplorer.populateLibrary();
        this.projectExplorer.populateFavorites();
        this.populateDocumentFromSnapshot();
        if (invalidation === "refresh-runtime-preview") {
            this.populatePreviewFromSnapshot();
        } else {
            this.panels.preview.getChild("desc").text = "模型已更改，发布或导入匹配的运行时包后即可刷新预览。";
        }
        this.projectExplorer.populateHierarchy();
        this.populateInspectorFromSnapshot();
        this.layoutInspectorLines();
        this.projectExplorer.refreshProjectSearch();
        if (this.inspectorPanelMode === "reference") this.projectExplorer.refreshProjectReferences();
    }

    private populateDocumentFromSnapshot(): void {
        const snapshot = this.projectSnapshot;
        if (!snapshot) return;
        this.documentAuthoring.render(snapshot);
        const objToolbar = this.panels.document.getChild("objToolbar")?.asCom;
        const canCreate = Boolean(this.getSelectedComponent()) && this.commandAdapter.getSessionState().liveSession;
        const grayedCtrl = objToolbar?.getController("grayed");
        if (grayedCtrl) grayedCtrl.selectedIndex = canCreate ? 0 : 1;
        this.controllerTimeline.populateControllerPanel();
        this.controllerTimeline.populateTransitionList();
        this.controllerTimeline.populateTimeline();
    }

    private getActiveGroupPath(component: ProjectSnapshotComponent | null = this.getSelectedComponent()): string[] {
        return this.documentAuthoring.getActiveGroupPath(component);
    }

    private getScopedDisplayNodeIds(component: ProjectSnapshotComponent): string[] {
        return this.documentAuthoring.getScopedNodeIds(component);
    }

    private onGroupPathDepthChanged(targetDepth: number, closedGroupId = ""): void {
        this.clearResourceSelection();
        const remainingPath = this.getActiveGroupPath();
        this.setDebugAttribute(
            "data-fairy-editor-group-isolation",
            remainingPath.length > 0
                ? `open:${remainingPath.join("/")}`
                : `close:${closedGroupId || "root"}`,
        );
        this.refreshProjectViews();
        this.setTransientStatus(targetDepth === 0 ? "已退出组隔离。" : `组隔离层级已切换至第 ${targetDepth} 层。`);
    }

    private openSelectedGroup(nodeId: string = this.selectedDisplayNodeId): boolean {
        const path = this.documentAuthoring.openGroup(nodeId);
        if (!path) return false;
        this.clearResourceSelection();
        this.refreshProjectViews();
        this.setDebugAttribute("data-fairy-editor-group-isolation", `open:${path.join("/")}`);
        const group = this.getSelectedComponent()?.children.find((node) => node.id === nodeId);
        this.setTransientStatus(`已进入组 ${group?.name || nodeId}，可在画布或显示列表选择子元件。`);
        return true;
    }

    private closeSelectedGroup(): void {
        const closedGroupId = this.documentAuthoring.closeGroup();
        if (!closedGroupId) return;
        this.clearResourceSelection();
        this.refreshProjectViews();
        this.setDebugAttribute("data-fairy-editor-group-isolation", `close:${closedGroupId}`);
        this.setTransientStatus("已退出当前组隔离层级。");
    }

    private getActiveDocumentTab(): DesktopDocumentTab | null {
        return this.documentAuthoring.getActiveTab();
    }

    private activateDocumentTab(documentTab: DesktopDocumentTab): boolean {
        if (!this.documentAuthoring.activate(documentTab)) return false;
        this.finishDocumentActivation(documentTab);
        return true;
    }

    private finishDocumentActivation(documentTab: DesktopDocumentTab): void {
        this.cancelObjectPick(false);
        this.clearResourceSelection();
        this.refreshProjectViews();
        if (this.projectExplorer.linked) this.projectExplorer.locateActiveDocumentInLibrary(false);
        this.setDebugAttribute("data-fairy-editor-active-document", getDesktopDocumentTabId(documentTab));
    }

    private onDocumentActivated(documentTab: DesktopDocumentTab): void {
        this.finishDocumentActivation(documentTab);
        const component = this.getSelectedComponent();
        this.setTransientStatus(`已切换文档：${component?.name || documentTab.componentId}。`);
    }

    private createEditorDialogContext(): EditorDialogContext {
        return {
            getActiveDialog: () => this.authoringJsonDialog,
            setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
            setStatus: (message) => this.setStatus(message),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            eventOwner: this,
        };
    }

    private onDocumentTabClose(documentTab: DesktopDocumentTab, event?: Laya.Event): void {
        event?.stopPropagation();
        if (this.requestDocumentTabClose(documentTab, event)) return;
        this.documentAuthoring.close(documentTab);
        this.onDocumentClosed(documentTab);
    }

    private canFallbackSoleComponentTabToFullSave(documentTab: DesktopDocumentTab): boolean {
        return this.projectSession.isSoleChangedResourceComponent(documentTab.packageId, documentTab.componentId);
    }

    private formatDocumentTabLabel(documentTab: DesktopDocumentTab): string {
        const pkg = this.projectSnapshot?.packages.find((candidate) => candidate.id === documentTab.packageId);
        const comp = pkg?.components.find((candidate) => candidate.id === documentTab.componentId);
        return pkg && comp ? `${pkg.name}/${comp.name}` : `${documentTab.packageId}/${documentTab.componentId}`;
    }

    private requestDocumentTabClose(documentTab: DesktopDocumentTab, event?: Laya.Event): boolean {
        event?.stopPropagation();
        const tabId = getDesktopDocumentTabId(documentTab);
        const dirtyDocuments = this.projectSession.getAuthoritativeDirtyDocumentIds();
        if (!dirtyDocuments.has(tabId)) return false;

        if (!this.projectSession.canRevertComponent()) {
            this.documentAuthoring.close(documentTab);
            this.onDocumentClosed(
                documentTab,
                "已关闭标签页（当前会话未支持单组件还原；未保存改动仍保留在会话中）。",
            );
            return true;
        }

        const label = this.formatDocumentTabLabel(documentTab);
        const selector = {
            packageId: documentTab.packageId,
            componentResourceId: documentTab.componentId,
        };
        void requestSaveConfirmDialog(this.createEditorDialogContext(), [label], "保存修改").then(async (choice) => {
            if (this.disposed || choice === "cancel") return;
            if (choice === "yes") {
                const requireFullSave = this.projectSession.workspaceLifecycle.hasDirectoryBinding()
                    || !this.projectSession.canSaveComponents();
                if (requireFullSave) {
                    await this.workspaceLifecycle.save();
                    if (this.disposed || this.projectSession.getAuthoritativeDirtyDocumentIds().has(tabId)) return;
                } else {
                    const allowFullSaveFallback = this.canFallbackSoleComponentTabToFullSave(documentTab);
                    const outcome = await this.saveComponentChanges(selector, label, {
                        allowFullSaveFallback,
                    });
                    if (this.disposed) return;
                    if (outcome === "fallback_full_save") {
                        await this.workspaceLifecycle.save();
                        if (this.disposed || this.projectSession.getAuthoritativeDirtyDocumentIds().has(tabId)) return;
                    } else if (outcome !== "saved") {
                        return;
                    }
                }
                this.documentAuthoring.close(documentTab);
                this.onDocumentClosed(documentTab, `已保存并关闭组件：${label}。`);
                return;
            }
            const reverted = await this.revertComponentChanges(selector, label);
            if (this.disposed || !reverted) return;
            this.documentAuthoring.close(documentTab);
            this.onDocumentClosed(documentTab, `已放弃修改并关闭组件：${label}。`);
        });
        return true;
    }

    private onDocumentClosed(documentTab: DesktopDocumentTab, customStatus?: string): void {
        this.cancelObjectPick(false);
        const activeDocument = this.getActiveDocumentTab();
        this.clearResourceSelection();
        this.refreshProjectViews();
        this.setDebugAttribute("data-fairy-editor-document-tab-close", getDesktopDocumentTabId(documentTab));
        this.setStatus(
            customStatus || (
                activeDocument
                    ? `Document closed; active ${this.getSelectedComponent()?.name || activeDocument.componentId}.`
                    : "All documents closed."
            ),
        );
    }

    private closeOtherDocuments(): void {
        if (!this.documentAuthoring.closeOthers()) return;
        this.refreshProjectViews();
        this.setDebugAttribute("data-fairy-editor-document-tab-close", "others");
        this.setStatus("已关闭其他文档。");
    }

    private closeAllDocuments(): void {
        this.documentAuthoring.closeAll();
        this.clearResourceSelection();
        this.refreshProjectViews();
        this.setDebugAttribute("data-fairy-editor-document-tab-close", "all");
        this.setStatus("已关闭所有文档。");
    }

    private cycleDocumentTab(delta: number): void {
        const target = this.documentAuthoring.cycle(delta);
        if (!target) return;
        this.finishDocumentActivation(target);
        this.setStatus(`Document activated: ${this.getSelectedComponent()?.name || target.componentId}.`);
    }

    private getReferencedComponentTab(nodeId: string = this.selectedDisplayNodeId): DesktopDocumentTab | null {
        return this.documentAuthoring.getReferencedComponentTab(nodeId);
    }

    private openReferencedComponent(nodeId: string = this.selectedDisplayNodeId): boolean {
        const target = this.getReferencedComponentTab(nodeId);
        if (!target || !this.activateDocumentTab(target)) return false;
        this.setDebugAttribute(
            "data-fairy-editor-open-reference",
            `${nodeId}->${getDesktopDocumentTabId(target)}`,
        );
        this.setStatus(`Referenced component opened: ${this.getSelectedComponent()?.name || target.componentId}.`);
        return true;
    }

    private populatePreviewFromSnapshot(): void {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedResource = this.getSelectedResource();
        const inspectorSelection = this.libraryController.getInspectorSelection();
        if (
            selectedResource
            && inspectorSelection?.kind === "resource"
            && this.resourcePreview.matches(inspectorSelection.packageId, selectedResource.id)
        ) {
            if (selectedResource.type === "Component") {
                const pkg = this.projectSnapshot?.packages.find((candidate) => candidate.id === inspectorSelection.packageId);
                const component = pkg?.components.find((candidate) => candidate.id === selectedResource.id);
                if (pkg && component) {
                    this.resourcePreview.showComponent(this.projectSnapshot?.project.id || "", pkg, component);
                }
            } else {
                this.resourcePreview.show(inspectorSelection.packageId, selectedResource);
            }
        } else {
            this.resourcePreview.clear();
            this.updatePreviewDescriptionFromSnapshot();
        }
        this.projectExplorer.syncRuntimePreviewPresentation();
        this.runtimePreview.refresh(
            this.projectSnapshot ? this.projectSnapshot.project.id : "",
            selectedPackage ? selectedPackage.name : "",
            selectedComponent,
            this.selectedDisplayNodeIds,
            selectedPackage ? selectedPackage.id : "",
        );
    }

    private updatePreviewDescriptionFromSnapshot(suffix: string = ""): void {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const label = selectedPackage && selectedComponent
            ? `${selectedPackage.name}/${selectedComponent.name} ${selectedComponent.width}x${selectedComponent.height}`
            : "No component";
        this.panels.preview.getChild("desc").text = suffix ? `${label} · ${suffix}` : label;
    }

    private populateInspectorFromSnapshot(): void {
        if (this.objectPickSession) {
            this.renderActiveObjectPicker();
            return;
        }
        this.inspectorCommandPanel.renderCurrent(
            this.getSelectedComponentCustomPropertyDefinitions().length > 0
            || this.getSelectedComponentExportedControllers().length > 0,
        );
    }

    private resolveObjectPickCandidate(nodeId: string): ObjectPickCandidate | null {
        if (!nodeId) return null;
        const node = this.getSelectedComponent()?.children.find((candidate) => candidate.id === nodeId);
        if (!node) return null;
        return {
            id: node.id,
            name: node.name || node.id,
            kind: snapshotNodeTypeToKind(node.type),
        };
    }

    private startObjectPick(request: ObjectPickRequest): void {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        if (!selectedPackage || !selectedComponent) return;
        if (this.objectPickSession) this.cancelObjectPick(false);
        if (this.desktopObjectTool) this.setDesktopObjectTool(null);
        if (this.runtimePreview.cancelGraphPointEditing()) {
            this.setDebugAttribute("data-fairy-editor-graph-point-editing", "inactive");
        }
        const initialCandidate = request.initialNodeId
            ? this.resolveObjectPickCandidate(request.initialNodeId)
            : null;
        const pickedNodeId = initialCandidate?.id || "";
        this.objectPickSession = {
            request,
            packageId: selectedPackage.id,
            componentId: selectedComponent.id,
            savedNodeIds: [...this.selectedDisplayNodeIds],
            savedPrimaryNodeId: this.selectedDisplayNodeId,
            pickedNodeId,
        };
        this.runtimePreview.setObjectPickMode(true);
        this.projectExplorer.setObjectPickActive(true);
        this.syncObjectPickHierarchyCursor();
        this.runtimePreview.selectNodes(pickedNodeId ? [pickedNodeId] : [], pickedNodeId);
        if (!this.desktopLayout.inspectorDockVisible) {
            this.desktopLayout.inspectorDockVisible = true;
            this.saveDesktopLayoutState();
        }
        this.inspectorPanelMode = "inspector";
        this.renderActiveObjectPicker();
        this.setDebugAttribute(
            "data-fairy-editor-object-picker",
            `active:${request.label}:${pickedNodeId || "none"}`,
        );
        this.setStatus(`对象选择模式（${request.label}）：请在画布或显示列表点选元件，然后点击“完成”（Esc 取消）。`);
    }

    private renderActiveObjectPicker(): void {
        const session = this.objectPickSession;
        if (!session) return;
        const candidate = this.resolveObjectPickCandidate(session.pickedNodeId);
        this.inspectorCommandPanel.renderObjectPicker({
            label: session.request.label,
            candidate,
            onConfirm: () => this.confirmObjectPick(),
            onCancel: () => {
                this.cancelObjectPick(true);
            },
        });
        this.layoutInspectorLines();
    }

    private updatePickedObjectCandidate(nodeId: string): void {
        const session = this.objectPickSession;
        if (!session) return;
        const candidate = this.resolveObjectPickCandidate(nodeId);
        if (!candidate) return;
        session.pickedNodeId = candidate.id;
        this.runtimePreview.selectNodes([candidate.id], candidate.id);
        this.inspectorCommandPanel.updateObjectPickerCandidate(candidate);
        this.setDebugAttribute(
            "data-fairy-editor-object-picker",
            `active:${session.request.label}:${candidate.id}`,
        );
        const validation = validateObjectPickCandidate(candidate, session.request);
        this.setTransientStatus(
            validation.ok
                ? `已点选对象：${candidate.name} (${candidate.id})，点击右侧“完成”确认。`
                : `已点选 ${candidate.name}：${validation.message}`,
        );
    }

    private confirmObjectPick(): void {
        const session = this.objectPickSession;
        if (!session) return;
        const candidate = this.resolveObjectPickCandidate(session.pickedNodeId);
        const validation = validateObjectPickCandidate(candidate, session.request);
        if (validation.ok === false) {
            this.setStatus(validation.message, "warning");
            return;
        }
        const pickedNodeId = session.pickedNodeId;
        this.objectPickSession = null;
        this.runtimePreview.setObjectPickMode(false);
        this.projectExplorer.setObjectPickActive(false);
        this.syncObjectPickHierarchyCursor();
        this.setDebugAttribute("data-fairy-editor-object-picker", `confirmed:${pickedNodeId}`);
        if (!this.disposed && this.selectedPackageId === session.packageId && this.selectedComponentId === session.componentId) {
            this.setDisplayNodeSelection(session.savedNodeIds, session.savedPrimaryNodeId);
            this.syncDisplayNodeSelectionViews();
        }
        session.request.onConfirm(pickedNodeId);
    }

    private cancelObjectPick(restoreViews = true): boolean {
        const session = this.objectPickSession;
        if (!session) return false;
        this.objectPickSession = null;
        this.runtimePreview.setObjectPickMode(false);
        this.projectExplorer.setObjectPickActive(false);
        this.syncObjectPickHierarchyCursor();
        this.setDebugAttribute("data-fairy-editor-object-picker", "idle");
        if (
            restoreViews
            && !this.disposed
            && this.selectedPackageId === session.packageId
            && this.selectedComponentId === session.componentId
        ) {
            this.setDisplayNodeSelection(session.savedNodeIds, session.savedPrimaryNodeId);
            this.syncDisplayNodeSelectionViews();
        }
        session.request.onCancel?.();
        if (restoreViews) this.setStatus("已取消对象选择。");
        return true;
    }

    private renderResourceInspector(resource: ProjectSnapshotResource | null): void {
        this.inspectorCommandPanel.renderResource(resource, this.commandAdapter.getSessionState().liveSession);
    }

    private renderResourceFolderInspector(folder: ProjectSnapshotResourceFolder | null): void {
        this.inspectorCommandPanel.renderResourceFolder(folder, this.commandAdapter.getSessionState().liveSession);
    }

    private renderInspectorLines(details: string[]): void {
        if (!this.disposed) this.inspectorCommandPanel.renderLines(details);
    }

    private layoutInspectorLines(): void {
        if (!this.disposed) this.inspectorCommandPanel.layout();
    }

    private onInspectorPanelAction(action: InspectorPanelAction): void {
        if (this.objectPickSession) return;
        switch (action) {
            case "command:sourceSize": void this.displayListAuthoring.applySelectedNodeSourceSize(); return;
            case "info:locateSource": this.showSelectedDisplayNodeInLibrary(); return;
            case "graph:editVertices": {
                const node = this.documentAuthoring.getSelectedNode();
                if (node?.type === "GGraph" && (node.graphProperties?.graphType === 3 || node.graphProperties?.graphType === 4)) {
                    this.runtimePreview.setGraphPointEditing(true);
                    this.setDebugAttribute("data-fairy-editor-graph-point-editing", `active:${node.id}`);
                    this.setStatus("已进入多边形路径编辑：拖拽顶点、右键增删顶点，双击空白处退出。");
                }
                return;
            }
            case "resource:edit": {
                const selection = this.libraryController.getInspectorSelection();
                if (selection?.kind === "resource") {
                    const resource = this.findResource(selection.packageId, selection.resourceId);
                    if (resource?.type === "ImageResource") this.authoringDialogs.showImageEditor();
                    else if (resource?.type === "MovieClipResource") this.authoringDialogs.showMovieClipEditor();
                    else if (resource?.type === "FontResource") this.authoringDialogs.showFontEditor();
                    else if (resource?.type === "SpineResource" || resource?.type === "DragonBonesResource") {
                        this.authoringDialogs.showSkeletonEditor();
                    }
                }
                return;
            }
            case "properties:common": this.authoringDialogs.showCommonDisplayProperties(); return;
            case "properties:image": this.authoringDialogs.showImageProperties(); return;
            case "properties:movieClip": this.authoringDialogs.showMovieClipProperties(); return;
            case "properties:text": this.authoringDialogs.showTextProperties(); return;
            case "properties:graph": this.authoringDialogs.showGraphProperties(); return;
            case "properties:group": this.authoringDialogs.showGroupProperties(); return;
            case "properties:loader": this.authoringDialogs.showLoaderProperties(); return;
            case "properties:loader3d": this.authoringDialogs.showLoader3DProperties(); return;
            case "properties:list": this.authoringDialogs.showListProperties(); return;
            case "properties:toggleListTreeView": void this.toggleSelectedListTreeView(); return;
            case "properties:listItems": this.authoringDialogs.showListItems(); return;
            case "properties:componentInstance": this.authoringDialogs.showComponentInstanceProperties(); return;
            case "properties:componentComboItems": this.authoringDialogs.showComponentInstanceComboItems(); return;
            case "properties:componentCustomValues": this.authoringDialogs.showComponentCustomPropertyValues(); return;
            case "component:properties": this.authoringDialogs.showComponentProperties(); return;
            case "component:extension": this.authoringDialogs.showComponentExtensionProperties(); return;
            case "component:customProperties": this.authoringDialogs.showComponentCustomPropertyDefinitions(); return;
            case "project:scrollSettings": this.openProjectSettingsDialog("common"); return;
            case "resourceFolder:atlas": this.resourceAuthoring.showResourceFolderPropertiesEditor(); return;
            case "display:relations": this.authoringDialogs.showRelationEditor(); return;
            case "display:gears": this.authoringDialogs.showGearEditor(); return;
        }
    }

    private async toggleSelectedListTreeView(): Promise<void> {
        const componentSelector = this.getSelectedComponentSelector();
        const selectedNode = this.getSelectedDisplayNode();
        if (!componentSelector || !selectedNode || (selectedNode.type !== "GList" && selectedNode.type !== "GTree")) {
            return;
        }
        const nextTreeView = selectedNode.type !== "GTree";
        const preparation = prepareSetListTreeView(
            this.liveSessionBridge.getWorkingProject(),
            { ...componentSelector, displayNodeId: selectedNode.id },
            nextTreeView,
        );
        const applied = await this.applyAuthoringPreparation(preparation);
        if (applied) {
            this.setDebugAttribute(
                "data-fairy-editor-list-tree-view",
                `${selectedNode.id}:${nextTreeView ? "tree" : "list"}`,
            );
        }
    }

    private async applyDisplayNodePropsCommand(
        command: SetDisplayNodePropsCommand,
        summary: string,
    ): Promise<boolean> {
        return this.applyDisplayNodePropsCommands([command], summary);
    }

    private async applyDisplayNodePropsCommands(
        commands: SetDisplayNodePropsCommand[],
        summary: string,
    ): Promise<boolean> {
        return this.enqueueAuthoringOperation(() => (
            this.applyDisplayNodePropsCommandsNow(commands, summary)
        ));
    }

    private async applyDisplayNodePropsCommandsNow(
        commands: SetDisplayNodePropsCommand[],
        summary: string,
    ): Promise<boolean> {
        let commandResult: Awaited<ReturnType<EditorProjectSession["applyDisplayNodePropsNow"]>>;
        let projection: AuthoringPreviewProjectionPlan | null = null;
        try {
            commandResult = await this.projectSession.applyDisplayNodePropsNow(commands, summary, false);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.refreshPreviewForSelectedNode();
            this.populateInspectorFromSnapshot();
            this.setStatus(`Command failed: ${message}`, "error");
            console.error("[Editor Session] command apply failed", error);
            return false;
        }

        if (this.disposed) return false;
        if (commandResult.result.ok && commandResult.result.noop) {
            this.populateInspectorFromSnapshot();
            this.setStatus(`${summary}（属性未变化，已忽略）。`);
            return true;
        }
        if (commandResult.result.ok && commandResult.snapshot) {
            projection = this.renderLiveProjectSnapshot(commandResult.snapshot, commandResult.operations);
        }
        if (commandResult.result.ok) {
            this.setStatus(`${summary}. ${describeAuthoringPreviewProjection(projection)}`);
        } else {
            this.refreshPreviewForSelectedNode();
            this.populateInspectorFromSnapshot();
            this.setStatus(`Command failed: ${commandResult.result.error?.code || "unknown_error"}.`);
        }
        return commandResult.result.ok;
    }

    private async undoCommand(): Promise<void> {
        await this.enqueueAuthoringOperation(() => this.undoCommandNow());
    }

    private async undoCommandNow(): Promise<void> {
        let commandResult: Awaited<ReturnType<EditorProjectSession["undoNow"]>>;
        try {
            commandResult = await this.projectSession.undoNow(false);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.setStatus(`Undo failed: ${message}`, "error");
            console.error("[Editor Session] command undo failed", error);
            return;
        }
        if (this.disposed) return;
        this.applyCommandHistoryResult(commandResult.result, "Undo", commandResult.snapshot);
    }

    private async redoCommand(): Promise<void> {
        await this.enqueueAuthoringOperation(() => this.redoCommandNow());
    }

    private async redoCommandNow(): Promise<void> {
        let commandResult: Awaited<ReturnType<EditorProjectSession["redoNow"]>>;
        try {
            commandResult = await this.projectSession.redoNow(false);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.setStatus(`Redo failed: ${message}`, "error");
            console.error("[Editor Session] command redo failed", error);
            return;
        }
        if (this.disposed) return;
        this.applyCommandHistoryResult(commandResult.result, "Redo", commandResult.snapshot);
    }

    private applyCommandHistoryResult(
        result: EditorCommandResult,
        action: "Undo" | "Redo",
        snapshot: EditorProjectSnapshot | null,
    ): void {
        const targets = (result.operations || (result.operation ? [result.operation] : []))
            .map((operation) => this.getDisplayNodeSelectorFromOperation(operation))
            .filter((target): target is EditorDisplayNodeSelector => !!target);
        if (!result.ok) {
            this.populateInspectorFromSnapshot();
            this.setStatus(
                `${action} failed: ${result.error?.code || "unknown_error"}. ${result.error?.message || ""}`.trim(),
            );
            return;
        }

        const operations = result.operations || (result.operation ? [result.operation] : []);
        if (snapshot) {
            const selection = this.documentAuthoring.resolveCommandTargetSelection(snapshot, targets);
            const projection = this.applyLiveProjectSnapshot(
                snapshot,
                operations,
                "preserve-runtime-preview",
                selection,
            );
            this.setStatus(
                `${action}${result.summary ? `: ${result.summary}` : ""}. ${describeAuthoringPreviewProjection(projection)}`,
            );
            return;
        }
        this.refreshProjectViews();
        this.refreshPreviewForSelectedNode();
        this.setStatus(`${action} completed.`);
    }

    private requestAuthoringRemoveComponent(): void {
        const selector = this.getLibraryActionComponentSelector();
        const component = this.getLibraryActionComponent();
        const selectedPackage = this.getLibraryActionPackage();
        if (!selector || !component || !selectedPackage) {
            this.setStatus("Component removal skipped: no component selected.");
            return;
        }
        const preparation = prepareRemoveComponent(
            this.liveSessionBridge.getWorkingProject(),
            selector,
        );
        const preparationIdentity = this.liveSessionBridge.captureSessionIdentity();
        if (preparation.ok === false) {
            this.setStatus(`Operation unavailable: ${preparation.code}. ${preparation.message}`);
            return;
        }
        const referenceCount = preparation.transaction.operations?.filter(
            (operation) => operation.kind === "detachDisplayNode",
        ).length || 0;
        this.authoringDialogs.showConfirmation(
            "authoringRemoveComponentConfirmDialog",
            "删除组件",
            `确定删除组件 ${selectedPackage.name}/${component.name}（${component.childCount} 个元件、${component.controllerCount} 个控制器、${component.transitionCount} 个动效）？`
                + `将断开 ${referenceCount} 处引用，共享资源保持不变，保存后仍可撤销。`,
            "删除",
            "data-fairy-editor-transaction-remove-component-confirmation",
            "Confirm component removal.",
            "Component removal cancelled.",
            () => void this.applyAuthoringPreparation(preparation, preparationIdentity),
        );
    }

    private async applyAuthoringPreparation(
        preparation: HighRiskTransactionPreparation,
        preparationIdentity: BrowserLiveSessionIdentity | null = this.liveSessionBridge.captureSessionIdentity(),
    ): Promise<boolean> {
        return this.enqueueAuthoringOperation(() => (
            this.applyAuthoringPreparationNow(preparation, preparationIdentity)
        ));
    }

    private async applyAuthoringPreparationNow(
        preparation: HighRiskTransactionPreparation,
        preparationIdentity: BrowserLiveSessionIdentity | null,
    ): Promise<boolean> {
        let outcome: Awaited<ReturnType<EditorProjectSession["applyPreparationNow"]>>;
        try {
            outcome = await this.projectSession.applyPreparationNow(preparation, preparationIdentity, false);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.setStatus(`Operation failed: ${message}`, "error");
            console.error("[Editor Transaction] apply failed", error);
            return false;
        }

        if (this.disposed) return false;
        if (outcome.kind === "unavailable") {
            this.setStatus(`Operation unavailable: ${outcome.preparation.code}. ${outcome.preparation.message}`);
            return false;
        }
        if (outcome.kind === "stale") {
            this.setStatus(
                "Operation cancelled because the project changed while it was queued. Retry the action.",
                "warning",
            );
            return false;
        }
        const { result, snapshot, operations, summary } = outcome;
        if (!result.ok) {
            this.setStatus(`Operation failed: ${result.error?.code || "unknown_error"}.`, "error");
            this.populateInspectorFromSnapshot();
            return false;
        }
        if (result.noop) {
            this.populateInspectorFromSnapshot();
            this.setStatus(`${summary}（内容未变化，已忽略）。`);
            return true;
        }

        if (snapshot) {
            const projection = this.renderLiveProjectSnapshot(snapshot, operations);
            this.setStatus(
                `${summary}. ${describeAuthoringPreviewProjection(projection)}`,
            );
            return true;
        }
        this.setStatus(`${summary}. Canvas could not be refreshed.`);
        return true;
    }

    private refreshPreviewForSelectedNode(): void {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNode = this.getSelectedDisplayNode();
        if (!selectedPackage || !selectedComponent || !selectedNode) return;

        const visibility = selectedNode.visible ? "" : " hidden";
        this.panels.preview.getChild("desc").text =
            `${selectedPackage.name}/${selectedComponent.name}/${selectedNode.name || selectedNode.id} ${selectedNode.width}x${selectedNode.height} @ ${selectedNode.x},${selectedNode.y}${visibility}`;
        this.setDebugAttribute(
            "data-fairy-editor-selected-node-position",
            `${selectedNode.x},${selectedNode.y}`,
        );
        this.setDebugAttribute(
            "data-fairy-editor-selected-node-pivot",
            `${selectedNode.pivotX},${selectedNode.pivotY},${selectedNode.pivotAsAnchor}`,
        );
        this.runtimePreview.applyDisplayNodeState(selectedNode);
    }

    private openCanvasNode(nodeId: string): void {
        if (this.objectPickSession) return;
        if (this.openSelectedGroup(nodeId) || this.openReferencedComponent(nodeId)) return;
        const node = this.getSelectedComponent()?.children.find((candidate) => candidate.id === nodeId);
        if (!node || node.locked) return;
        if (node.type === "GTextField" || node.type === "GRichTextField" || node.type === "GTextInput") {
            if (this.runtimePreview.startInlineTextEdit(node.id)) {
                this.setDebugAttribute("data-fairy-editor-canvas-inline-text-active", node.id);
                this.setStatus(`正在内联编辑文本 ${node.name || node.id}（Enter 提交 / Escape 取消）。`);
            }
            return;
        }
        if (
            node.type === "GGraph"
            && (node.graphProperties?.graphType === 3 || node.graphProperties?.graphType === 4)
        ) {
            this.runtimePreview.setGraphPointEditing(true);
            this.setDebugAttribute("data-fairy-editor-graph-point-editing", `active:${node.id}`);
            this.setStatus("已进入多边形路径编辑：拖拽顶点、右键增删顶点，双击空白处退出。");
        }
    }

    private onCanvasEmptyDoubleClick(): void {
        if (this.runtimePreview.cancelGraphPointEditing()) {
            this.setDebugAttribute("data-fairy-editor-graph-point-editing", "inactive");
            this.setStatus("Polygon point editing exited.");
            return;
        }
        if (this.getActiveGroupPath().length > 0) {
            this.closeSelectedGroup();
        }
    }

    private showGraphPointContextMenu(nodeId: string, pointIndex: number, anchor: fgui.GObject): void {
        const node = this.getSelectedComponent()?.children.find((candidate) => candidate.id === nodeId);
        const graph = node?.graphProperties;
        if (!node || !graph || (graph.graphType !== 3 && graph.graphType !== 4)) return;
        const menu = this.createActionMenu();
        if (graph.graphType === 3 && graph.points && graph.points.length >= 6) {
            this.addMenuItem(menu, "desktopMenuInsertPolygonPoint", "在此顶点后插入顶点", () => {
                const nextPoints = insertDesktopCanvasPolygonPoint(graph.points!, pointIndex);
                void this.enqueueAuthoringOperation(() => this.documentAuthoring.applyGraphPoints({
                    nodeId,
                    points: nextPoints,
                    distances: null,
                }));
            });
            const removeItem = this.addMenuItem(menu, "desktopMenuRemovePolygonPoint", "删除此顶点", () => {
                const nextPoints = removeDesktopCanvasPolygonPoint(graph.points!, pointIndex);
                if (!nextPoints) return;
                void this.enqueueAuthoringOperation(() => this.documentAuthoring.applyGraphPoints({
                    nodeId,
                    points: nextPoints,
                    distances: null,
                }));
            });
            setEditorFormActionEnabled(removeItem, graph.points.length >= 8);
            menu.addSeperator();
        } else if (graph.graphType === 4) {
            this.addMenuItem(menu, "desktopMenuResetPolygonDistances", "重置全部顶点距离为 1", () => {
                const nextDistances = Array.from({ length: Math.max(3, graph.sides) }, () => 1);
                void this.enqueueAuthoringOperation(() => this.documentAuthoring.applyGraphPoints({
                    nodeId,
                    points: null,
                    distances: nextDistances,
                }));
            });
            menu.addSeperator();
        }
        this.addMenuItem(menu, "desktopMenuExitVertexEdit", "退出路径编辑", () => {
            this.onCanvasEmptyDoubleClick();
        });
        this.showActionMenu(menu, anchor, "graph-point", `顶点 #${pointIndex + 1} 菜单已打开。`);
    }

    private syncToolbarViewScale(zoom: number): void {
        const combo = this.toolbar.getChild("viewScale").asComboBox;
        const index = combo.values.indexOf(String(zoom));
        const targetIndex = index >= 0 ? index : -1;
        const targetText = index >= 0
            ? (combo.items[index] || `${Math.round(zoom * 100)}%`)
            : `${Math.round(zoom * 100)}%`;
        if (combo.selectedIndex !== targetIndex) {
            combo.selectedIndex = targetIndex;
        }
        if (combo.text !== targetText) {
            combo.text = targetText;
        }
    }

    private onPreviewViewChanged(zoom: number, _panX: number, _panY: number): void {
        if (this.publishedTest.isActive()) return;
        this.syncToolbarViewScale(zoom);
    }

    private enqueueAuthoringOperation(task: () => Promise<boolean>): Promise<boolean>;
    private enqueueAuthoringOperation(task: () => Promise<void>): Promise<void>;
    private enqueueAuthoringOperation(
        task: () => Promise<boolean | void>,
    ): Promise<boolean | void> {
        return this.projectSession.runExclusive(() => (
            this.disposed ? Promise.resolve(false) : task()
        ));
    }

    private sameDisplayNodeSelection(left: string[], right: string[]): boolean {
        return left.length === right.length
            && left.every((nodeId) => right.indexOf(nodeId) >= 0);
    }

    private setDisplayNodeSelection(nodeIds: string[], primaryNodeId: string = ""): void {
        this.documentAuthoring.setSelection(nodeIds, primaryNodeId);
    }

    private clearDisplayNodeSelection(): void {
        this.documentAuthoring.clearSelection();
    }

    private clearResourceSelection(): void {
        this.libraryController.clearInspectorSelection();
    }

    private syncDisplayNodeSelectionViews(): void {
        this.projectExplorer.populateHierarchy();
        this.populateInspectorFromSnapshot();
        this.runtimePreview.selectNodes(this.selectedDisplayNodeIds, this.selectedDisplayNodeId);
        this.layoutInspectorLines();
    }

    private getDisplayNodeSelectorFromOperation(
        operation: NonNullable<EditorCommandResult["operation"]>,
    ): EditorDisplayNodeSelector | null {
        if (operation.kind === "setDisplayNodeProps" || operation.kind === "detachDisplayNode") {
            return operation.selector;
        }
        if (operation.kind === "attachDisplayNode") {
            const displayNodeId = String((operation.node as { id?: unknown } | null)?.id || "");
            return displayNodeId ? { ...operation.selector, displayNodeId } : null;
        }
        return null;
    }

    private getSelectedDisplayNodeSelector(): EditorDisplayNodeSelector | null {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        const selectedNode = this.getSelectedDisplayNode();
        if (!selectedPackage || !selectedComponent || !selectedNode) return null;
        return {
            packageId: selectedPackage.id,
            componentResourceId: selectedComponent.id,
            displayNodeId: selectedNode.id,
        };
    }

    private getSelectedComponentCustomPropertyDefinitions(): ComponentCustomPropertyDefinition[] {
        const selector = this.getSelectedDisplayNodeSelector();
        if (!selector) return [];
        const project = this.liveSessionBridge.getWorkingProject();
        const owner = findComponent(project, selector);
        const node = owner?.displayList?.find((candidate) => candidate.id === selector.displayNodeId);
        if (node?.kind !== "component" || !node.resource?.resourceId) return [];
        const resource = findResource(project, {
            packageId: node.resource.packageId || selector.packageId,
            resourceId: node.resource.resourceId,
        });
        return resource?.kind === "component" && resource.component
            ? readComponentProperties(resource.component).customProperties
            : [];
    }

    private getSelectedComponentExportedControllers(): ExportedControllerDefinition[] {
        const selector = this.getSelectedDisplayNodeSelector();
        if (!selector) return [];
        const project = this.liveSessionBridge.getWorkingProject();
        const owner = findComponent(project, selector);
        const node = owner?.displayList?.find((candidate) => candidate.id === selector.displayNodeId);
        if (node?.kind !== "component" || !node.resource?.resourceId) return [];
        const resource = findResource(project, {
            packageId: node.resource.packageId || selector.packageId,
            resourceId: node.resource.resourceId,
        });
        return resource?.kind === "component"
            ? (resource.component?.controllers || []).flatMap((controller) => (
                controller.exported && controller.name
                    ? [{
                        name: controller.name,
                        label: controller.alias || controller.name,
                        pages: (controller.pages || []).flatMap((page) => (
                            page.id ? [{ id: page.id, name: page.name || page.id }] : []
                        )),
                    }]
                    : []
            ))
            : [];
    }

    private getSelectedComponentSelector(): { packageId: string; componentResourceId: string } | null {
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        if (!selectedPackage || !selectedComponent) return null;
        return { packageId: selectedPackage.id, componentResourceId: selectedComponent.id };
    }

    private registerEditorActions(): void {
        const register = (ids: EditorActionId[], run: () => void): void => {
            this.actionUnbinders.push(this.chrome.registerActions(ids, run));
        };
        register(["library:refresh"], () => { void this.refreshProjectSnapshot(); });
        register(["menu:file", "workspace:showPanel"], () => this.showBrowserWorkspaceSelector());
        register(["workspace:revert"], () => this.confirmRevertWorkspaceChanges());
        register(["workspace:revertComponent"], () => this.confirmRevertActiveComponentChanges());
        register(["workspace:saveComponent"], () => { void this.saveActiveComponentChanges(); });
        register(["workspace:checkpoints"], () => this.showSessionCheckpoints());
        register(["menu:resource"], () => this.showSelectedResourceInspector());
        register(["menu:tools"], () => this.openProjectSettingsDialog("basic"));
        register(["menu:view", "hierarchy:expand"], () => this.projectExplorer.toggleHierarchyExpansion());
        register(["toolbar:canvasSettings"], () => this.showCanvasSettings());
        register(["toolbar:branchSettings"], () => this.openProjectSettingsDialog("branch"));
        register(["toolbar:languageSettings"], () => this.openProjectSettingsDialog("i18n"));
        register(["toolbar:test"], () => this.publishedTest.start());
        register(["toolbar:stopTest"], () => this.publishedTest.stop());
        register(["toolbar:reloadTest"], () => this.publishedTest.reload());
        register(["preview:play"], () => {
            if (!this.resourcePreview.play()) this.controllerTimeline.playRuntimePreviewTransition();
        });
        register(["projectSearch"], () => this.projectExplorer.showProjectSearch());
        register(["undo"], () => { if (this.commandAdapter.canUndo()) void this.undoCommand(); });
        register(["redo"], () => { if (this.commandAdapter.canRedo()) void this.redoCommand(); });
        register(["nextDocument"], () => { if (this.documentAuthoring.count > 1) this.cycleDocumentTab(1); });
        register(["previousDocument"], () => { if (this.documentAuthoring.count > 1) this.cycleDocumentTab(-1); });
        register(["closeDocument"], () => {
            const activeDocument = this.getActiveDocumentTab();
            if (activeDocument) this.onDocumentTabClose(activeDocument);
        });
        register(["test"], () => {
            this.publishedTest.isActive() ? this.publishedTest.reload() : this.publishedTest.start();
        });
        register(["preferences"], () => this.showPreferencesDialog());
        register(["duplicate"], () => {
            if (!this.controllerTimeline.isTimelineFocused() && this.selectedDisplayNodeIds.length > 0) {
                void this.displayListAuthoring.duplicateSelectedDisplayNodes();
            }
        });
        register(["delete"], () => {
            if (this.controllerTimeline.isTimelineFocused()) void this.controllerTimeline.removeSelectedTimelineItem();
            else if (this.selectedDisplayNodeIds.length > 0) void this.displayListAuthoring.deleteSelectedDisplayNodes();
        });
        register(["openReferenced"], () => {
            if (this.controllerTimeline.isTimelineFocused()) this.controllerTimeline.showSelectedTimelineItemEditor();
            else this.openSelectedGroup() || this.openReferencedComponent();
        });
        register(["toggleGrid"], () => this.toggleDesktopGridSnap());
        register(["showLibrary"], () => this.projectExplorer.showLibraryPanel());
        register(["showFavorites"], () => this.projectExplorer.showFavoritesPanel());
        register(["toggleTimeline"], () => this.toggleTimeline());
        register(["toggleConsole"], () => this.toggleDesktopConsole());
    }

    private runEditorAction(action: EditorActionId): boolean {
        return this.chrome.runAction(action);
    }

    private bindActions(): void {
        for (const item of TOOLBAR_ACTIONS) {
            this.listenClick(this.toolbar.getChild(item.childName), this.onAction, [item.action]);
        }
        this.listenEvent(this.toolbar.getChild("branches"), fgui.Events.STATE_CHANGED, this.onToolbarBranchChanged);
        this.listenEvent(this.toolbar.getChild("lang"), fgui.Events.STATE_CHANGED, this.onToolbarLanguageChanged);
        this.listenEvent(this.toolbar.getChild("viewScale"), fgui.Events.STATE_CHANGED, this.onToolbarViewScaleChanged);

        this.listenClick(this.statusLine, this.toggleDesktopConsole);
        this.listenEvent(this.hierarchyDock.getChild("tab2"), fgui.Events.CLICK_ITEM, this.onHierarchyDockTabClick);
        this.listenEvent(this.chrome.inspectorDock.getChild("tab2"), fgui.Events.CLICK_ITEM, this.onInspectorDockTabClick);
        this.listenEvent(this.chrome.bottomDock.getChild("tab2"), fgui.Events.CLICK_ITEM, this.onBottomDockTabClick);
        this.listenClick(this.chrome.bottomDockCloseButton, this.closeBottomDock);
        this.listenClick(this.consoleView.getChild("btnClear"), this.clearDesktopConsole);
        this.listenClick(this.consoleView.getChild("btnCopy"), this.copyDesktopConsole);
        this.listenClick(this.panels.library.getChild("btnRefresh"), this.onAction, ["library:refresh"]);
        this.listenClick(this.panels.preview.getChild("play"), this.onAction, ["preview:play"]);
        this.listenClick(this.panels.document.getChild("hand"), this.setDesktopPanTool, [true]);
        this.listenClick(this.panels.document.getChild("arrow"), this.setDesktopPanTool, [false]);
        const objectToolbar = this.panels.document.getChild("objToolbar").asCom;
        for (const action of OBJECT_TOOLBAR_ACTIONS) {
            this.listenClick(objectToolbar.getChild(action.childName), this.setDesktopObjectTool, [action.kind]);
        }
        this.listenEvent(this.panels.library.getChild("listView"), Laya.Event.RIGHT_MOUSE_DOWN, this.onLibraryBackgroundRightClick);
        this.listenEvent(this.panels.library.getChild("treeView"), Laya.Event.RIGHT_MOUSE_DOWN, this.onLibraryBackgroundRightClick);
        this.listenClick(this.testView.getChild("contentScaler"), this.openProjectSettingsDialog, ["adaptation"]);
        this.listenEvent(this.panels.hierarchy.getChild("list"), fgui.Events.CLICK_ITEM, this.onHierarchyItemClick);
        this.listenEvent(this.panels.hierarchy, Laya.Event.ROLL_OVER, this.onHierarchyRollOver);
        this.listenEvent(this.panels.hierarchy, Laya.Event.ROLL_OUT, this.onHierarchyRollOut);
        this.bindStartSceneLinks();
    }

    private unbindActions(): void {
        for (const unbind of this.actionUnbinders.splice(0).reverse()) unbind();
    }

    private bindStartSceneLinks(): void {
        for (const childName of ["n3", "n4", "n5"]) {
            const link = this.startScene.getChild(childName);
            if (link) this.listenEvent(link, Laya.Event.LINK, this.onStartSceneLink);
        }
        this.listenEvent(
            this.startScene.getChild("recentList"),
            fgui.Events.CLICK_ITEM,
            this.onStartSceneRecentWorkspaceClick,
        );
    }

    private listenClick(target: fgui.GObject, listener: ShellEventListener, args?: any[]): void {
        target.onClick(this, listener, args);
        this.actionUnbinders.push(() => target.offClick(this, listener));
    }

    private listenEvent(
        target: ShellEventTarget,
        type: string,
        listener: ShellEventListener,
        args?: any[],
    ): void {
        target.on(type, this, listener, args);
        this.actionUnbinders.push(() => { target.off(type, this, listener); });
    }

    private readonly onBrowserWindowResize = (): void => {
        if (this.disposed || typeof window === "undefined") return;
        const width = Math.max(1, Math.round(window.innerWidth));
        const height = Math.max(1, Math.round(window.innerHeight));
        const { ratio, changed } = syncLayaBrowserPixelRatio();
        if (typeof Laya.stage?.setScreenSize === "function") {
            Laya.stage.setScreenSize(Math.round(width * ratio), Math.round(height * ratio));
        }
        if (changed) {
            repaintStageDisplayTree();
        }
        if (typeof fgui.GRoot?.inst?.setSize === "function" && Laya.stage.width > 0 && Laya.stage.height > 0) {
            fgui.GRoot.inst.setSize(Laya.stage.width, Laya.stage.height);
        }
        this.layout();
    };

    private readonly onBrowserWindowBlur = (): void => {
        if (this.disposed) return;
        this.spacePanShortcutHeld = false;
        this.runtimePreview.setPanShortcutActive(false);
        this.runtimePreview.setPanToolActive(this.desktopPanToolEnabled);
        this.publishedTest.setPanShortcutActive(false);
        this.panels.document.getController("editType").selectedIndex = this.desktopPanToolEnabled ? 1 : 0;
    };

    private onHierarchyRollOver(): void {
        this.pointerInsideHierarchy = true;
        this.syncObjectPickHierarchyCursor();
    }

    private onHierarchyRollOut(): void {
        this.pointerInsideHierarchy = false;
        this.syncObjectPickHierarchyCursor();
    }

    private syncObjectPickHierarchyCursor(): void {
        if (this.objectPickSession && this.pointerInsideHierarchy) {
            setEditorCursor("tool", "object-pick-hierarchy", EDITOR_CURSORS.crosshair);
        } else {
            clearEditorCursor("tool", "object-pick-hierarchy");
        }
    }

    private onStageResize(): void {
        if (typeof fgui.GRoot?.inst?.setSize === "function" && Laya.stage.width > 0 && Laya.stage.height > 0) {
            fgui.GRoot.inst.setSize(Laya.stage.width, Laya.stage.height);
        }
        this.layout();
    }

    private onStageMouseDown(event: Laya.Event): void {
        const object = fgui.GObject.cast(event.target as Laya.Sprite);
        this.hierarchyKeyboardActive = Boolean(
            object && (object === this.panels.hierarchy || this.panels.hierarchy.isAncestorOf(object)),
        );
        this.libraryKeyboardActive = Boolean(
            object && (
                object === this.panels.library
                || this.panels.library.isAncestorOf(object)
                || object === this.favoritesView
                || this.favoritesView.isAncestorOf(object)
            ),
        );
        const timelineKeyboardActive = Boolean(
            object && (object === this.timelineView || this.timelineView.isAncestorOf(object)),
        );
        this.transitionListKeyboardActive = Boolean(
            object && (object === this.transitionListView || this.transitionListView.isAncestorOf(object)),
        );
        this.controllerTimeline.setKeyboardActive(timelineKeyboardActive);
        this.setDebugAttribute(
            "data-fairy-editor-timeline-keyboard",
            timelineKeyboardActive ? "active" : "inactive",
        );
    }

    private onStageKeyDown(event: Laya.Event): void {
        if ((event.key === " " || event.key === "Space") && this.spacePanShortcutHeld) {
            const nativeRepeat = Boolean((event as unknown as { nativeEvent?: { repeat?: boolean } }).nativeEvent?.repeat);
            if (nativeRepeat) {
                event.preventDefault();
                return;
            }
        }
        this.setDebugAttribute("data-fairy-editor-last-key", event.key);
        this.setDebugAttribute(
            "data-fairy-editor-canvas-focus",
            this.runtimePreview.hasCanvasFocus() ? "true" : "false",
        );
        this.setDebugAttribute("data-fairy-editor-focus", fgui.GRoot.inst.focus?.name || "");
        if (event.key === "Escape" && fgui.GRoot.inst.hasAnyPopup) {
            fgui.GRoot.inst.hidePopup();
            this.onActionMenuClosed();
            event.preventDefault();
            return;
        }
        if (this.isTextInputFocused()) return;
        if (fgui.GRoot.inst.hasModalWindow) return;
        if (this.objectPickSession) {
            if (this.handleEscapeKey(event) || this.handleCanvasPanKey(event)) return;
            if (event.ctrlKey || event.metaKey) {
                const key = event.key.toLowerCase();
                if (key === "=" || key === "+" || key === "-" || key === "0" || key === "1") {
                    this.handleModifiedEditorKey(event);
                }
            }
            return;
        }
        if (event.key === "F9" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            event.preventDefault();
            this.runEditorAction("publish");
            return;
        }
        if (
            event.key === "F8"
            && !event.ctrlKey
            && !event.metaKey
            && !event.altKey
            && !event.shiftKey
            && !this.publishedTest.isActive()
            && this.selectedDisplayNodeIds.length > 0
        ) {
            event.preventDefault();
            this.displayListAuthoring.toggleSelectedDisplayNodesLock();
            return;
        }
        if (this.handleTransitionListKey(event)) return;
        if (this.handleLibraryKey(event)) return;
        if (this.handleHierarchyKey(event)) return;

        const preferenceShortcut = resolveEditorShortcut(event, this.editorPreferences);
        if (preferenceShortcut) {
            this.handleEditorShortcut(preferenceShortcut, event);
            return;
        }
        if (this.handleEscapeKey(event) || this.handleCanvasPanKey(event)) return;
        if (event.ctrlKey || event.metaKey) {
            this.handleModifiedEditorKey(event);
            return;
        }
        if (this.handleTimelineKey(event)) return;
        this.handleCanvasKey(event);
    }

    private isTextInputFocused(): boolean {
        if (fgui.GRoot.inst.focus instanceof fgui.GTextInput) return true;
        if (
            typeof Laya !== "undefined"
            && Boolean((Laya.Input as unknown as { isInputting?: boolean } | undefined)?.isInputting)
        ) {
            return true;
        }
        if (typeof document !== "undefined") {
            const active = document.activeElement as HTMLElement | null;
            if (active) {
                const tag = active.tagName?.toUpperCase();
                if (tag === "INPUT" || tag === "TEXTAREA" || active.isContentEditable) return true;
            }
        }
        return false;
    }

    private handleLibraryKey(event: Laya.Event): boolean {
        if (!this.libraryKeyboardActive || event.ctrlKey || event.metaKey || event.altKey) return false;
        const selection = this.libraryController.getInspectorSelection();
        const selectedResources = this.libraryController.getSelectedResourceSelectors(this.leftTopPanelMode);
        if (event.key === "F2") {
            event.preventDefault();
            if (selection?.kind === "folder") {
                void this.resourceAuthoring.renameSelectedResourceFolder();
            } else if (selection?.kind === "resource" || selectedResources.length === 1) {
                void this.resourceAuthoring.applyAuthoringResourceRename();
            } else if (this.libraryController.packageId) {
                void this.resourceAuthoring.applyAuthoringPackageRename();
            }
            return true;
        }
        if (event.key === "Delete") {
            event.preventDefault();
            if (selectedResources.length > 1) {
                this.resourceAuthoring.removeSelectedResources(selectedResources);
            } else if (selection?.kind === "folder") {
                this.resourceAuthoring.removeSelectedResourceFolder();
            } else {
                const resource = this.getSelectedResource();
                if (!resource) return false;
                if (resource.type === "Component") this.requestAuthoringRemoveComponent();
                else if (resource.type === "MiscResource") this.resourceAuthoring.requestAuthoringRemoveBinaryResource();
                else this.resourceAuthoring.requestAuthoringRemoveAssetResource();
            }
            return true;
        }
        if (event.key === "Enter") {
            event.preventDefault();
            if (selection?.kind === "folder") {
                this.libraryController.setFolderPath(selection.packageId, selection.path);
                this.projectExplorer.populateLibrary();
                return true;
            }
            const resource = this.getSelectedResource();
            const pkg = this.getSelectedPackage();
            if (!resource || !pkg) return false;
            this.openLibraryItem(resource.type === "Component"
                ? { kind: "component", packageId: pkg.id, componentId: resource.id }
                : { kind: "resource", packageId: pkg.id, resourceId: resource.id });
            return true;
        }
        return false;
    }

    private handleTransitionListKey(event: Laya.Event): boolean {
        if (!this.transitionListKeyboardActive || event.ctrlKey || event.metaKey || event.altKey) return false;
        if (event.key === "F2") {
            event.preventDefault();
            void this.controllerTimeline.renameSelectedTransition();
            return true;
        }
        if (event.key === "Delete") {
            event.preventDefault();
            this.controllerTimeline.removeSelectedTransition();
            return true;
        }
        return false;
    }

    private handleHierarchyKey(event: Laya.Event): boolean {
        if (!this.hierarchyKeyboardActive || event.ctrlKey || event.metaKey || event.altKey) return false;
        if (event.key === "F2") {
            event.preventDefault();
            this.displayListAuthoring.showHierarchyRenameDialog();
            return true;
        }
        if (event.key === "Escape" && this.projectExplorer.hierarchyQuery) {
            event.preventDefault();
            this.projectExplorer.clearHierarchySearch();
            return true;
        }
        if (event.key === "Backspace" && this.projectExplorer.hierarchyQuery) {
            event.preventDefault();
            this.projectExplorer.setHierarchySearchQuery(this.projectExplorer.hierarchyQuery.slice(0, -1));
            return true;
        }
        if (event.key.length !== 1 || event.key === " ") return false;
        event.preventDefault();
        this.projectExplorer.setHierarchySearchQuery(this.projectExplorer.hierarchyQuery + event.key.toLocaleLowerCase());
        return true;
    }

    private handleEscapeKey(event: Laya.Event): boolean {
        if (event.key !== "Escape") return false;
        if (this.publishedTest.isActive()) {
            if (this.publishedTest.hasAnyPopup()) this.publishedTest.hidePopup();
            else this.publishedTest.stop();
        }
        else if (this.cancelObjectPick(true)) {
            event.preventDefault();
            return true;
        } else if (this.desktopObjectTool) {
            this.setDesktopObjectTool(null);
            this.setStatus("已取消创建对象。");
        } else if (this.cancelDockSplitterDrag(true)) {
            this.setStatus("已取消面板拖拽缩放。");
        } else if (this.controllerTimeline.cancelTimelineDrag(true)) {
            this.setStatus("已取消时间轴拖拽。");
        } else if (this.runtimePreview.cancelActiveInteraction()) {
            this.setTransientStatus("已取消画布拖拽。");
        } else if (this.runtimePreview.cancelGraphPointEditing()) {
            this.setDebugAttribute("data-fairy-editor-graph-point-editing", "inactive");
            this.setTransientStatus("已退出多边形路径编辑。");
        } else if (this.selectedDisplayNodeIds.length > 0 && this.runtimePreview.hasCanvasFocus()) {
            this.clearDisplayNodeSelection();
            this.syncDisplayNodeSelectionViews();
            this.setTransientStatus("已清空画布选区。");
        } else if (this.getActiveGroupPath().length > 0) {
            this.closeSelectedGroup();
        } else {
            return false;
        }
        event.preventDefault();
        return true;
    }

    private handleCanvasPanKey(event: Laya.Event): boolean {
        if (event.key !== " " && event.key !== "Space") return false;
        if (this.controllerTimeline.isTimelineFocused()) return false;
        if (this.publishedTest.isActive()) {
            event.preventDefault();
            const nativeRepeat = Boolean((event as unknown as { nativeEvent?: { repeat?: boolean } }).nativeEvent?.repeat);
            if (this.spacePanShortcutHeld || nativeRepeat) return true;
            this.spacePanShortcutHeld = true;
            this.publishedTest.setPanShortcutActive(true);
            this.setTransientStatus("按住空格拖拽可平移测试视口。");
            return true;
        }
        if (!this.runtimePreview.hasCanvasFocus() && !this.runtimePreview.isPointerInsideViewport()) return false;
        event.preventDefault();
        const nativeRepeat = Boolean((event as unknown as { nativeEvent?: { repeat?: boolean } }).nativeEvent?.repeat);
        if (this.spacePanShortcutHeld || nativeRepeat) return true;
        this.spacePanShortcutHeld = true;
        this.runtimePreview.setPanShortcutActive(true);
        this.panels.document.getController("editType").selectedIndex = 1;
        this.setTransientStatus("按住空格拖拽可平移画布。");
        return true;
    }

    private handleModifiedEditorKey(event: Laya.Event): void {
        const key = event.key.toLowerCase();
        const nativeEvent = (event as unknown as { nativeEvent?: Event }).nativeEvent;
        if (this.publishedTest.isActive() && (key === "=" || key === "+" || key === "-" || key === "0" || key === "1")) {
            event.preventDefault();
            nativeEvent?.preventDefault?.();
            if (key === "0" || key === "1") this.publishedTest.resetView();
            else this.publishedTest.adjustZoom(key === "-" ? 1 / 1.25 : 1.25);
            return;
        }
        if (this.controllerTimeline.isTimelineFocused() && !event.altKey && !event.shiftKey) {
            if (key === "c") {
                event.preventDefault();
                this.controllerTimeline.copySelectedTimelineItem();
                return;
            }
            if (key === "v") {
                event.preventDefault();
                void this.controllerTimeline.pasteTimelineItemAtPlayhead();
                return;
            }
        }
        if (
            !event.altKey
            && !event.shiftKey
            && !this.publishedTest.isActive()
            && !this.controllerTimeline.isTimelineFocused()
            && this.selectedDisplayNodeIds.length > 0
            && (this.runtimePreview.hasCanvasFocus() || this.hierarchyKeyboardActive)
        ) {
            const depthDirection = event.key === "ArrowUp"
                ? "forward"
                : event.key === "ArrowDown"
                    ? "backward"
                    : event.key === "ArrowRight"
                        ? "top"
                        : event.key === "ArrowLeft"
                            ? "bottom"
                            : null;
            if (depthDirection) {
                event.preventDefault();
                nativeEvent?.preventDefault?.();
                void this.displayListAuthoring.adjustSelectedDisplayNodeDepth(depthDirection);
                return;
            }
        }
        if (this.runtimePreview.isViewportVisible() && (key === "=" || key === "+" || key === "-" || key === "0" || key === "1")) {
            event.preventDefault();
            nativeEvent?.preventDefault?.();
            if (key === "0") this.runtimePreview.fitToViewport();
            else if (key === "1") this.runtimePreview.resetView();
            else this.runtimePreview.adjustZoom(key === "-" ? 1 / 1.25 : 1.25);
            const view = this.runtimePreview.getViewState();
            this.setTransientStatus(`画布缩放 ${Math.round(view.zoom * 100)}%（平移 ${view.panX},${view.panY}）。`);
        } else if (key === "z" && event.shiftKey && this.commandAdapter.canRedo()) {
            event.preventDefault();
            void this.redoCommand();
        }
    }

    private handleTimelineKey(event: Laya.Event): boolean {
        if (!this.controllerTimeline.isTimelineFocused()) return false;
        if (event.key === "Insert") void this.controllerTimeline.duplicateSelectedTimelineItem();
        else if (event.key === " " || event.key === "Space") this.controllerTimeline.toggleTimelinePlayback();
        else if (event.key === "Enter") this.controllerTimeline.showSelectedTimelineItemEditor();
        else if (event.key === "Delete") void this.controllerTimeline.removeSelectedTimelineItem();
        else return false;
        event.preventDefault();
        return true;
    }

    private handleCanvasKey(event: Laya.Event): void {
        if (event.altKey || (!this.runtimePreview.hasCanvasFocus() && !this.hierarchyKeyboardActive)) return;
        const nudge = getDesktopCanvasNudge(event.key, event.shiftKey);
        if (!nudge) return;

        event.preventDefault();
        this.documentAuthoring.nudgeSelectedNodes(nudge.x, nudge.y);
    }

    private toggleDesktopGridSnap(): void {
        if (!this.runtimePreview.hasCanvasFocus()) return;
        this.desktopSnapEnabled = !this.desktopSnapEnabled;
        this.runtimePreview.setSnapEnabled(this.desktopSnapEnabled, this.canvasSettings.gridSize);
        this.saveResourceViewState();
        this.setDebugAttribute(
            "data-fairy-editor-canvas-snap",
            this.desktopSnapEnabled ? `${this.canvasSettings.gridSize}px` : "off",
        );
        this.setTransientStatus(`网格吸附已${this.desktopSnapEnabled ? `开启（${this.canvasSettings.gridSize}px）` : "关闭"}。`);
    }

    private handleEditorShortcut(id: EditorShortcutId, event: Laya.Event): void {
        event.preventDefault();
        this.runEditorAction(id);
        this.setDebugAttribute("data-fairy-editor-shortcut", id);
    }

    private onStageKeyUp(event: Laya.Event): void {
        if (event.key === " " || event.key === "Space") {
            this.spacePanShortcutHeld = false;
            this.runtimePreview.setPanShortcutActive(false);
            this.runtimePreview.setPanToolActive(this.desktopPanToolEnabled);
            this.publishedTest.setPanShortcutActive(false);
            this.panels.document.getController("editType").selectedIndex = this.desktopPanToolEnabled ? 1 : 0;
        }
    }

    private setDesktopPanTool(enabled: boolean): void {
        this.controllerTimeline.setKeyboardActive(false);
        this.desktopObjectTool = null;
        this.runtimePreview.setCreationMode(false);
        this.desktopPanToolEnabled = enabled;
        this.spacePanShortcutHeld = false;
        this.runtimePreview.setPanShortcutActive(false);
        this.runtimePreview.setPanToolActive(enabled);
        this.setDebugAttribute("data-fairy-editor-canvas-tool", enabled ? "pan" : "select");
        this.setTransientStatus(enabled ? "已切换到画布平移工具。" : "已切换到画布选择工具。");
    }

    private setDesktopObjectTool(kind: PrimitiveDisplayNodeKind | null): void {
        this.controllerTimeline.setKeyboardActive(false);
        this.desktopObjectTool = kind;
        this.desktopPanToolEnabled = false;
        this.spacePanShortcutHeld = false;
        this.runtimePreview.setPanShortcutActive(false);
        this.runtimePreview.setPanToolActive(false);
        this.runtimePreview.setCreationMode(!!kind);
        this.panels.document.getController("editType").selectedIndex = 0;
        this.setDebugAttribute("data-fairy-editor-canvas-tool", kind ? `create-${kind}` : "select");
        if (kind) this.setTransientStatus(`已选择创建工具，请在画布中点击放置对象。`);
    }

    private async placeDesktopPrimitive(point: { x: number; y: number }): Promise<boolean> {
        const kind = this.desktopObjectTool;
        if (!kind) return false;
        this.desktopObjectTool = null;
        this.runtimePreview.setCreationMode(false);
        const applied = await this.displayListAuthoring.placeDesktopPrimitive(kind, point);
        if (!applied) return false;
        this.setDesktopObjectTool(null);
        return true;
    }

    private onMenuItemHover(item: fgui.GButton): void {
        if (!this.actionMenu || !this.activeMenuAnchor || this.activeMenuAnchor === item) return;
        if (!this.actionMenu.contentPane?.displayObject?.displayedInStage) return;
        const action = item.data as ShellAction;
        if (this.startScene.visible && (action === "menu:edit" || action === "menu:resource" || action === "menu:tools")) {
            return;
        }
        this.onMenuItemClick(item);
    }

    private onMenuItemClick(item: fgui.GButton): void {
        const action = item.data as ShellAction;
        if (this.startScene.visible && (action === "menu:edit" || action === "menu:resource" || action === "menu:tools")) {
            this.menuBar.getChild("list").asList.selectedIndex = -1;
            this.setTransientStatus("请先在开始页打开或导入一个工作区。");
            return;
        }
        if (action === "menu:file") {
            this.showFileMenu(item);
            return;
        }

        if (action === "menu:edit") {
            this.editorMenus.showEditMenu(item);
            return;
        }

        if (action === "menu:resource") {
            this.resourceAuthoring.showResourceMenu(item);
            return;
        }

        if (action === "menu:tools") {
            this.showToolsMenu(item);
            return;
        }

        if (action === "menu:view") {
            this.editorMenus.showViewMenu(item);
            return;
        }

        if (action === "menu:help") {
            this.showHelpMenu(item);
            return;
        }

        this.onAction(action);
    }

    private runEditorMenuCommand(command: EditorMenuCommand): void {
        switch (command) {
            case "undo": this.runEditorAction("undo"); return;
            case "redo": this.runEditorAction("redo"); return;
            case "cut": this.displayListAuthoring.cutSelectedDisplayNodes(); return;
            case "copy": this.displayListAuthoring.copySelectedDisplayNodes(); return;
            case "paste": void this.displayListAuthoring.pasteDisplayNodes(); return;
            case "duplicate": void this.displayListAuthoring.duplicateSelectedDisplayNodes(); return;
            case "delete": void this.displayListAuthoring.deleteSelectedDisplayNodes(); return;
            case "replace": this.displayListAuthoring.showReplaceObjectDialog(); return;
            case "selectAll": this.displayListAuthoring.selectAllDisplayNodes(); return;
            case "selectNone": this.displayListAuthoring.selectNoDisplayNodes(); return;
            case "moveForward": void this.displayListAuthoring.adjustSelectedDisplayNodeDepth("forward"); return;
            case "moveBackward": void this.displayListAuthoring.adjustSelectedDisplayNodeDepth("backward"); return;
            case "moveTop": void this.displayListAuthoring.adjustSelectedDisplayNodeDepth("top"); return;
            case "moveBottom": void this.displayListAuthoring.adjustSelectedDisplayNodeDepth("bottom"); return;
            case "openGroup": this.openSelectedGroup(); return;
            case "closeGroup": this.closeSelectedGroup(); return;
            case "showInLibrary": this.showSelectedDisplayNodeInLibrary(); return;
            case "timelineAdd": this.controllerTimeline.showAddTimelineItemEditor(); return;
            case "timelineDuplicate": void this.controllerTimeline.duplicateSelectedTimelineItem(); return;
            case "timelineEdit": this.controllerTimeline.showSelectedTimelineItemEditor(); return;
            case "timelineRemove": void this.controllerTimeline.removeSelectedTimelineItem(); return;
            case "workspace":
                if (!this.projectSnapshot) {
                    this.setTransientStatus("当前尚未加载项目，请先在开始页创建或导入工作区。");
                    return;
                }
                this.showEditorWorkspace();
                this.setTransientStatus("已打开编辑工作区。");
                return;
            case "startScene": this.showStartScene(); return;
            case "toggleHierarchy": this.projectExplorer.toggleHierarchyExpansion(); return;
            case "search": this.projectExplorer.showProjectSearch(); return;
            case "showLibrary": this.projectExplorer.showLibraryPanel(); return;
            case "showFavorites": this.projectExplorer.showFavoritesPanel(); return;
            case "showTransitions": this.controllerTimeline.showTransitionList(); return;
            case "showReferences": this.projectExplorer.showProjectReferencesForCurrentSelection(); return;
            case "resetLayout": this.resetDesktopLayout(); return;
            case "toggleLeftDock": this.toggleDesktopDock("left"); return;
            case "toggleInspectorDock": this.toggleDesktopDock("inspector"); return;
            case "toggleTimeline": this.toggleTimeline(); return;
            case "toggleConsole": this.toggleDesktopConsole(); return;
            case "previousDocument": this.cycleDocumentTab(-1); return;
            case "nextDocument": this.cycleDocumentTab(1); return;
            case "closeDocument": {
                const document = this.getActiveDocumentTab();
                if (document) this.onDocumentTabClose(document);
                return;
            }
            case "closeOtherDocuments": this.closeOtherDocuments(); return;
            case "closeAllDocuments": this.closeAllDocuments(); return;
            case "openReferencedComponent": this.openReferencedComponent(); return;
            case "playRuntimeTransition": this.controllerTimeline.playRuntimePreviewTransition(); return;
        }
    }

    private onStartSceneLink(link: string): void {
        if (link === "create") {
            void this.createBrowserWorkspace();
            return;
        }

        if (link === "open" || link === "import_project") {
            if (!this.runEditorAction("workspace:importProject")) {
                this.setStatus("当前产品组合未启用项目导入能力。");
            }
            return;
        }

        if (link === "open_folder") {
            if (!this.runEditorAction("workspace:importProjectDirectory")) {
                this.setStatus("当前产品组合未启用文件夹导入能力。");
            }
            return;
        }

        this.setTransientStatus(`已忽略未识别的开始页链接：${link}。`);
    }

    private onStartSceneRecentWorkspaceClick(itemObject: fgui.GObject): void {
        const entry = itemObject.data as BrowserWorkspaceRegistryEntry | null;
        if (!entry) return;
        this.showEditorWorkspace();
        void this.workspaceLifecycle.switch(entry);
    }

    private showFileMenu(anchor: fgui.GObject): void {
        const menu = this.createActionMenu();

        if (this.chrome.hasAction("workspace:importProject")) {
            this.addMenuItem(menu, "workspaceMenuImportProject", "导入项目...", () => {
                this.runEditorAction("workspace:importProject");
            });
            this.addMenuItem(menu, "workspaceMenuImportFolder", "从文件夹导入...", () => {
                this.runEditorAction("workspace:importProjectDirectory");
            });
            this.addMenuItem(menu, "workspaceMenuImportZip", "从 ZIP 导入...", () => {
                this.runEditorAction("workspace:importProjectZip");
            });
            menu.addSeperator();
        }
        this.addMenuItem(menu, "browserWorkspaceNewMenu", "新建浏览器工作区…", () => {
            void this.createBrowserWorkspace();
        });
        this.addMenuItem(menu, "workspaceMenuWorkspace", "浏览器工作区...", () => {
            this.showBrowserWorkspaceSelector();
        });
        this.addMenuItem(menu, "browserWorkspaceReauthorizeFolderMenu", "重新授权绑定文件夹...", () => {
            void this.workspaceLifecycle.reauthorizeFolder();
        });
        this.addMenuItem(menu, "browserWorkspaceCheckExternalMenu", "检查文件夹外部变化", () => {
            void this.workspaceLifecycle.checkExternalChanges();
        });
        this.addMenuItem(menu, "browserWorkspaceCloseMenu", "关闭当前工作区", () => {
            void this.workspaceLifecycle.close().then((closed) => {
                if (closed && !this.disposed) this.showStartScene();
            });
        });
        this.addMenuItem(menu, "workspaceMenuStartScene", "开始页...", () => {
            this.showStartScene();
        });
        this.addMenuItem(menu, "workspaceMenuSave", "保存", () => {
            this.runEditorAction("save");
        }, this.editorPreferences.shortcuts.save);
        const activeTab = this.getActiveDocumentTab();
        const activeTabDirty = Boolean(
            activeTab
            && this.projectSession.getAuthoritativeDirtyDocumentIds().has(getDesktopDocumentTabId(activeTab)),
        );
        const saveComponentItem = this.addMenuItem(menu, "workspaceMenuSaveComponent", "保存当前组件", () => {
            this.runEditorAction("workspace:saveComponent");
        });
        setEditorFormActionEnabled(
            saveComponentItem,
            activeTabDirty
                && this.projectSession.canSaveComponents()
                && !this.projectSession.workspaceLifecycle.hasDirectoryBinding(),
        );
        const revertComponentItem = this.addMenuItem(menu, "workspaceMenuRevertComponent", "还原当前组件…", () => {
            this.runEditorAction("workspace:revertComponent");
        });
        setEditorFormActionEnabled(revertComponentItem, activeTabDirty && this.projectSession.canRevertComponent());
        const revertItem = this.addMenuItem(menu, "workspaceMenuRevert", "还原到上次保存…", () => {
            this.runEditorAction("workspace:revert");
        });
        setEditorFormActionEnabled(revertItem, this.projectSession.canRevertWorkspace());
        const checkpointsItem = this.addMenuItem(menu, "workspaceMenuCheckpoints", "会话检查点…", () => {
            this.runEditorAction("workspace:checkpoints");
        });
        setEditorFormActionEnabled(checkpointsItem, this.commandAdapter.getSessionState().liveSession);
        if (this.chrome.hasAction("toolbar:exportWorkspace")) {
            this.addMenuItem(menu, "workspaceMenuExport", "导出工作区 ZIP", () => {
                this.runEditorAction("toolbar:exportWorkspace");
            });
        }
        this.showActionMenu(menu, anchor, "file", "已打开文件菜单。");
    }

    private confirmRevertWorkspaceChanges(): void {
        if (!this.projectSession.canRevertWorkspace()) {
            this.setStatus("当前没有可从工作区还原的未保存修改。");
            return;
        }
        showEditorConfirmation(
            this.createEditorDialogContext(),
            "revertWorkspaceConfirmDialog",
            "还原到上次保存",
            "确定放弃当前工作区的全部未保存修改并还原到上次保存的状态吗？\n此操作将重置撤销历史且不可恢复。",
            "放弃更改并还原",
            "data-fairy-editor-workspace-revert-confirm",
            "正在还原工作区到上次保存状态…",
            "已取消工作区还原。",
            () => {
                void this.revertWorkspaceChanges();
            },
        );
    }

    private revertWorkspaceChanges(): Promise<boolean> {
        return this.enqueueAuthoringOperation(async () => {
            const result = await this.projectSession.revertWorkspaceNow();
            if (!result.ok) {
                this.setDebugAttribute("data-fairy-editor-workspace-revert", `failed:${result.code}`);
                this.setStatus(`还原失败：${result.message}`, "error");
                return false;
            }
            this.workspaceLifecycle.invalidateRuntime(true);
            this.setDebugAttribute("data-fairy-editor-workspace-revert", `ok:r${result.revision}`);
            this.setStatus(`已还原到上次保存的状态（修订 r${result.revision}）。`);
            return true;
        });
    }

    private confirmRevertActiveComponentChanges(): void {
        const activeTab = this.getActiveDocumentTab();
        if (!activeTab || !this.projectSession.canRevertComponent()) {
            this.setStatus("当前没有可还原的未保存组件。");
            return;
        }
        const tabId = getDesktopDocumentTabId(activeTab);
        if (!this.projectSession.getAuthoritativeDirtyDocumentIds().has(tabId)) {
            this.setStatus("当前组件没有未保存修改。");
            return;
        }
        const label = this.formatDocumentTabLabel(activeTab);
        const selector = { packageId: activeTab.packageId, componentResourceId: activeTab.componentId };
        showEditorConfirmation(
            this.createEditorDialogContext(),
            "revertComponentConfirmDialog",
            "还原当前组件",
            `确定放弃组件“${label}”的未保存修改并还原到上次保存的状态吗？\n其他已修改的组件将保持不变；此操作会重置撤销历史。`,
            "放弃修改并还原",
            "data-fairy-editor-component-revert-confirm",
            `正在还原组件 ${label}…`,
            "已取消组件还原。",
            () => {
                void this.revertComponentChanges(selector, label);
            },
        );
    }

    private async saveActiveComponentChanges(): Promise<boolean> {
        const activeTab = this.getActiveDocumentTab();
        if (!activeTab) {
            this.setStatus("当前没有活动的组件标签页。");
            return false;
        }
        const label = this.formatDocumentTabLabel(activeTab);
        if (this.projectSession.workspaceLifecycle.hasDirectoryBinding()) {
            this.setStatus("当前工作区已绑定本地目录，请使用完整保存（Ctrl+S）以保持目录写回一致性。");
            return false;
        }
        const outcome = await this.saveComponentChanges(
            { packageId: activeTab.packageId, componentResourceId: activeTab.componentId },
            label,
        );
        return outcome === "saved";
    }

    private revertComponentChanges(
        selector: { packageId: string; componentResourceId: string },
        label: string,
    ): Promise<boolean> {
        return this.enqueueAuthoringOperation(async () => {
            const result = await this.projectSession.revertComponentNow(selector, {
                allowRemoveAdded: true,
            });
            if (!result.ok) {
                const detail = result.reason ? `${result.code}/${result.reason}` : result.code;
                this.setDebugAttribute("data-fairy-editor-component-revert", `failed:${detail}`);
                this.setStatus(`还原组件“${label}”失败：${result.message}`, "error");
                return false;
            }
            this.workspaceLifecycle.invalidateRuntime(true);
            this.setDebugAttribute("data-fairy-editor-component-revert", `ok:r${result.revision}`);
            this.setStatus(
                `已还原组件“${label}”（修订 r${result.revision}${result.dirty ? "，仍有其他未保存修改" : "，已恢复干净状态"}）。`,
            );
            return true;
        });
    }

    private async saveComponentChanges(
        selector: { packageId: string; componentResourceId: string },
        label: string,
        options?: { allowFullSaveFallback?: boolean },
    ): Promise<"saved" | "fallback_full_save" | "failed"> {
        let outcome: "saved" | "fallback_full_save" | "failed" = "failed";
        await this.enqueueAuthoringOperation(async () => {
            const result = await this.projectSession.saveComponentsNow([selector]);
            if (!result.ok) {
                const requiresFullSave = result.code === "scoped_save_unavailable_for_memory_session"
                    || result.reason === "component_manifest_changed"
                    || result.reason === "unsaved_dependency"
                    || result.reason === "component_not_in_baseline"
                    || result.reason === "package_manifest_changed"
                    || result.reason === "no_baseline_on_storage"
                    || result.reason === "storage_out_of_sync";
                if (options?.allowFullSaveFallback && requiresFullSave) {
                    outcome = "fallback_full_save";
                    return;
                }
                const detail = result.reason ? `${result.code}/${result.reason}` : result.code;
                this.setDebugAttribute("data-fairy-editor-component-save", `failed:${detail}`);
                const hint = requiresFullSave ? "请使用完整保存（Ctrl+S）。" : "";
                this.setStatus(`保存组件“${label}”失败：${result.message}${hint ? ` ${hint}` : ""}`, "error");
                outcome = "failed";
                return;
            }
            this.setDebugAttribute("data-fairy-editor-component-save", `ok:r${result.revision}`);
            this.setStatus(
                `已保存组件“${label}”（写入 ${result.writtenPaths.length} 个文件${result.dirty ? "，仍有其他未保存修改" : "，工作区已全部保存"}）。`,
            );
            outcome = "saved";
        });
        return outcome;
    }

    private showSessionCheckpoints(): void {
        if (!this.commandAdapter.getSessionState().liveSession) {
            this.setStatus("请先打开一个浏览器工作区后再管理会话检查点。");
            return;
        }
        showSessionCheckpointsDialog({
            ...this.createEditorDialogContext(),
            listCheckpoints: () => this.projectSession.listCheckpoints(),
            canRevertWorkspace: () => this.projectSession.canRevertWorkspace(),
            isDirty: () => this.commandAdapter.getSessionState().dirty,
            getRevision: () => this.commandAdapter.getRevision(),
            createCheckpoint: (label) => this.enqueueAuthoringOperation(async () => {
                const created = await this.projectSession.createCheckpointNow(label);
                if (!created.ok) {
                    this.setStatus(`创建检查点失败：${created.message}`, "error");
                    return false;
                }
                this.setStatus(`已创建检查点：${created.data.label || created.data.checkpointId}（r${created.data.revision}）。`);
                return true;
            }),
            restoreCheckpoint: (checkpointId) => this.enqueueAuthoringOperation(async () => {
                const restored = await this.projectSession.restoreCheckpointNow(checkpointId);
                if (!restored.ok) {
                    this.setStatus(`恢复检查点失败：${restored.message}`, "error");
                    return false;
                }
                this.workspaceLifecycle.invalidateRuntime(true);
                this.setDebugAttribute("data-fairy-editor-checkpoint-restore", `ok:r${restored.revision}`);
                this.setStatus(`已恢复会话检查点（当前修订 r${restored.revision}，${restored.dirty ? "未保存" : "已保存"}）。`);
                return true;
            }),
            discardCheckpoint: (checkpointId) => this.enqueueAuthoringOperation(async () => {
                const discarded = await this.projectSession.discardCheckpointNow(checkpointId);
                if (!discarded.ok) {
                    this.setStatus(`删除检查点失败：${discarded.message}`, "error");
                    return false;
                }
                this.setStatus("已删除所选检查点。");
                return true;
            }),
            revertWorkspace: () => this.revertWorkspaceChanges(),
        });
    }

    private addMenuItem(
        menu: fgui.PopupMenu,
        name: string,
        title: string,
        handler: () => void,
        shortcut = "",
    ): fgui.GButton {
        const item = menu.addItem(title, handler);
        item.name = name;
        const shortcutField = item.getChild("shortcut");
        if (shortcutField) {
            shortcutField.text = shortcut;
        }
        return item;
    }

    private createActionMenu(): fgui.PopupMenu {
        disposePopupMenu(this.actionMenu);
        const menu = new fgui.PopupMenu();
        this.actionMenu = menu;
        return menu;
    }

    private showActionMenu(menu: fgui.PopupMenu, anchor: fgui.GObject | null, name: string, status: string): void {
        this.activeMenuAnchor = anchor;
        const targetWidth = Math.max(248, Math.ceil(menu.contentPane.width));
        menu.contentPane.setSize(targetWidth, menu.contentPane.height);
        menu.contentPane.off(Laya.Event.UNDISPLAY, this, this.onActionMenuClosed);
        menu.contentPane.on(Laya.Event.UNDISPLAY, this, this.onActionMenuClosed);
        this.setDebugAttribute("data-fairy-editor-menu", name);
        this.setDebugAttribute("data-fairy-editor-file-menu", name === "file" ? "open" : "closed");
        this.setTransientStatus(status);
        menu.show(anchor || undefined);
        if (!anchor) {
            clampContextMenuToRoot(menu);
        }
    }

    private onActionMenuClosed(): void {
        this.activeMenuAnchor = null;
        this.menuBar.getChild("list").asList.selectedIndex = -1;
    }

    private showToolsMenu(anchor: fgui.GObject): void {
        const menu = this.createActionMenu();
        this.addMenuItem(menu, "desktopMenuPreferences", "偏好设置…", () => {
            this.showPreferencesDialog();
        });
        menu.addSeperator();
        this.addMenuItem(menu, "desktopMenuProjectSettings", "项目设置...", () => {
            this.onAction("menu:tools");
        });
        this.addMenuItem(menu, "desktopMenuStrings", "字符串导入和导出…", () => {
            openStringsFunctionDialog({
                getWorkingProject: () => this.liveSessionBridge.getWorkingProject(),
                getActiveDialog: () => this.authoringJsonDialog,
                setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
                applyPreparation: (preparation) => this.applyAuthoringPreparation(preparation),
                applyDisplayNodeCommands: (commands, summary) => this.applyDisplayNodePropsCommands(commands, summary),
                download: downloadBrowserFile,
                runWorkspaceTextFileTask: async () => undefined,
                setStatus: (message) => this.setStatus(message),
                eventOwner: this,
            });
        });
        this.addMenuItem(menu, "desktopMenuWorkspace", "浏览器工作区...", () => {
            this.showBrowserWorkspaceSelector();
        });
        const moduleContributions = [
            ...this.chrome.getToolMenuContributions(),
            ...this.chrome.getToolMenuProviders().flatMap((provider) => provider()),
        ];
        for (const contribution of moduleContributions) {
            const item = this.addMenuItem(menu, contribution.itemName, contribution.title, () => {
                void Promise.resolve(contribution.run()).catch((error) => {
                    this.setStatus(
                        `工具模块 ${contribution.id} 执行失败：${error instanceof Error ? error.message : String(error)}`,
                    );
                });
            });
            setEditorFormActionEnabled(item, contribution.isEnabled?.() ?? true);
        }
        this.showActionMenu(menu, anchor, "tools", "已打开工具菜单。");
    }

    private showCanvasSettings(): void {
        const panel = fgui.UIPackage.createObject("Builder", "CanvasSettingsPanel").asCom;
        panel.name = "desktopCanvasSettingsPanel";
        panel.setSize(316, 198);
        const bgLabel = panel.getChild("n1")?.asTextField;
        const canvasLabel = panel.getChild("n0")?.asTextField;
        const bgColorBtn = panel.getChild("backgroundColor");
        const canvasColorBtn = panel.getChild("canvasColor");
        const gridSizeLabel = panel.getChild("n11")?.asTextField;
        const gridBrightLabel = panel.getChild("n14")?.asTextField;
        const rightEdge = 294;
        if (bgLabel) {
            bgLabel.align = "left";
            bgLabel.setXY(18, 18);
            bgLabel.setSize(58, 18);
        }
        if (bgColorBtn) bgColorBtn.setXY(80, 17);
        const canvasColorWidth = canvasColorBtn ? Math.max(30, canvasColorBtn.width) : 34;
        if (canvasColorBtn) canvasColorBtn.setXY(rightEdge - canvasColorWidth, 17);
        if (canvasLabel) {
            canvasLabel.align = "right";
            canvasLabel.setXY(rightEdge - canvasColorWidth - 66, 18);
            canvasLabel.setSize(60, 18);
        }
        panel.getChild("auxline1")?.setXY(18, 48);
        panel.getChild("auxline2")?.setXY(18, 76);
        panel.getChild("showGrid")?.setXY(18, 104);
        if (gridSizeLabel) {
            gridSizeLabel.align = "right";
            gridSizeLabel.setXY(106, 104);
            gridSizeLabel.setSize(34, 19);
        }
        panel.getChild("gridSize")?.setXY(144, 103);
        panel.getChild("gridSize")?.setSize(44, 20);
        if (gridBrightLabel) {
            gridBrightLabel.align = "right";
            gridBrightLabel.setXY(208, 104);
            gridBrightLabel.setSize(38, 19);
        }
        panel.getChild("gridColor")?.setXY(rightEdge - 44, 103);
        panel.getChild("gridColor")?.setSize(44, 20);
        panel.getChild("snapToGrid")?.setXY(18, 132);
        panel.getChild("docScaleOption")?.setXY(18, 160);
        const check = (name: string): fgui.GButton => panel.getChild(name).asButton;
        const numeric = (name: string): fgui.GLabel => panel.getChild(name).asLabel;
        check("auxline1").selected = this.canvasSettings.componentEdge;
        check("auxline2").selected = this.canvasSettings.alignmentGuides;
        check("docScaleOption").selected = this.documentAuthoring.usePerDocumentView;
        check("showGrid").selected = this.canvasSettings.showGrid;
        check("snapToGrid").selected = this.desktopSnapEnabled;
        numeric("gridSize").title = String(this.canvasSettings.gridSize);
        numeric("gridColor").title = String(this.canvasSettings.gridBrightness);

        let backgroundColor = this.canvasSettings.backgroundColor;
        let canvasColor = this.canvasSettings.canvasColor;
        const pickerDisposers = new Map<string, () => void>();
        const disposePickers = (): void => {
            for (const dispose of pickerDisposers.values()) dispose();
            pickerDisposers.clear();
        };
        const bindColor = (name: "backgroundColor" | "canvasColor", get: () => string, set: (value: string) => void): void => {
            const button = panel.getChild(name).asButton;
            const swatch = button.getChild("n1").asGraph;
            swatch.fillColor = get();
            button.tooltips = get();
            button.onClick(this, () => {
                pickerDisposers.get(name)?.();
                const dispose = openBrowserColorPicker({
                    initialColor: get(),
                    ariaLabel: name === "backgroundColor" ? "Canvas background color" : "Component canvas color",
                    anchor: button,
                    onInput: (nextColor) => {
                        set(nextColor);
                        swatch.fillColor = nextColor;
                        button.tooltips = nextColor;
                        apply();
                    },
                    onClose: () => {
                        if (pickerDisposers.get(name) === dispose) pickerDisposers.delete(name);
                    },
                });
                pickerDisposers.set(name, dispose);
            });
        };
        const apply = (): void => {
            const gridSize = Number(numeric("gridSize").title.trim());
            const brightness = Number(numeric("gridColor").title.trim());
            if (!Number.isFinite(gridSize) || gridSize < 1 || !Number.isFinite(brightness)) {
                this.setStatus("网格大小必须大于 0，亮度必须是数字。", "error");
                return;
            }
            this.canvasSettings = {
                backgroundColor,
                canvasColor,
                componentEdge: check("auxline1").selected,
                alignmentGuides: check("auxline2").selected,
                showGrid: check("showGrid").selected,
                gridSize: Math.trunc(gridSize),
                gridBrightness: Math.max(0, Math.min(100, Math.trunc(brightness))),
            };
            this.documentAuthoring.usePerDocumentView = check("docScaleOption").selected;
            this.desktopSnapEnabled = check("snapToGrid").selected;
            this.runtimePreview.setCanvasSettings(this.canvasSettings);
            this.runtimePreview.setSnapEnabled(this.desktopSnapEnabled, this.canvasSettings.gridSize);
            this.saveResourceViewState();
            this.setDebugAttribute(
                "data-fairy-editor-canvas-settings",
                `${this.canvasSettings.backgroundColor}:${this.canvasSettings.canvasColor}:${this.canvasSettings.showGrid}:${this.canvasSettings.gridSize}:${this.desktopSnapEnabled}`,
            );
        };
        bindColor("backgroundColor", () => backgroundColor, (value) => { backgroundColor = value; });
        bindColor("canvasColor", () => canvasColor, (value) => { canvasColor = value; });
        for (const name of ["auxline1", "auxline2", "docScaleOption", "showGrid", "snapToGrid"]) {
            panel.getChild(name).on(fgui.Events.STATE_CHANGED, this, apply);
        }
        for (const name of ["gridSize", "gridColor"]) {
            const label = numeric(name);
            const field = label.getTextField();
            if (field instanceof fgui.GTextInput) {
                field.on(Laya.Event.BLUR, this, apply);
                field.on(Laya.Event.KEY_DOWN, this, (event: Laya.Event) => {
                    if (event.key === "Enter") {
                        apply();
                        field.nativeInput.focus = false;
                    }
                });
            }
            label.displayObject.on(EDITOR_NUMERIC_COMMIT_EVENT, this, apply);
        }
        panel.on(Laya.Event.UNDISPLAY, this, () => {
            apply();
            disposePickers();
            queueMicrotask(() => {
                if (!panel.isDisposed) panel.dispose();
            });
        });
        apply();
        fgui.GRoot.inst.showPopup(panel, this.toolbar.getChild("tbCanvas"));
        this.setDebugAttribute("data-fairy-editor-canvas-settings-popup", "open");
        this.setStatus("已打开画布显示设置。");
    }

    private showPreferencesDialog(): void {
        openPreferencesDialog({
            getPreferences: () => this.editorPreferences,
            updatePreferences: (preferences) => this.updateEditorPreferences(preferences),
            requestShortcut: (id, current) => this.requestEditorShortcut(id, current),
            resetLayout: () => this.resetDesktopLayout(),
            getActiveDialog: () => this.authoringJsonDialog,
            setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            setStatus: (message) => this.setStatus(message),
            eventOwner: this,
        });
    }

    private requestEditorShortcut(id: EditorShortcutId, current: string): Promise<string | null> {
        const entry = EDITOR_SHORTCUTS.find((candidate) => candidate.id === id);
        return showHotKeyDefineDialog({
            id,
            label: entry?.label || id,
            current,
            defaultShortcut: entry?.defaultShortcut || "",
            preferences: this.editorPreferences,
            setStatus: (message) => this.setStatus(message),
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            eventOwner: this,
        });
    }

    private showHelpMenu(anchor: fgui.GObject): void {
        const menu = this.createActionMenu();
        this.addMenuItem(menu, "desktopMenuUserGuide", "使用指南", () => {
            this.showHelpTextDialog("userGuideDialog", "使用指南", [
                "1. 从开始页导入 Folder 或 ZIP；编辑内容先保存在浏览器工作区。",
                "2. 单击资源会选中并显示属性；双击组件或资源会打开对应编辑器/预览器。",
                "3. 资源库空白或资源上右击可创建、导入、重命名、移动、删除、导出及查看导入历史。",
                "4. 保存会写入浏览器工作区；绑定可写 Folder 时会先检查外部冲突再写回。",
                "5. 发布从已保存的工作区生成运行时 ZIP；可在偏好设置中启用发布前自动保存。",
                "6. Undo/Redo、画布编辑、时间轴和属性编辑共用同一事务历史。",
                "7. 支持安装为桌面 PWA 并在断网环境下继续打开、编辑与保存本地浏览器工作区。",
            ]);
        });
        this.addMenuItem(menu, "desktopMenuShortcutGuide", "快捷键说明", () => {
            this.showHelpTextDialog(
                "shortcutGuideDialog",
                "快捷键说明",
                EDITOR_SHORTCUTS.map((entry) => `${entry.label}：${this.editorPreferences.shortcuts[entry.id] || "未分配"}`),
            );
        });
        const pwaState = this.pwaManager.getState();
        if (pwaState.canInstall || pwaState.updateAvailable || pwaState.registrationStatus === "registered") {
            menu.addSeperator();
            if (pwaState.canInstall) {
                this.addMenuItem(menu, "desktopMenuInstallPwa", "安装为桌面应用…", () => {
                    void this.installPwaApp();
                });
            }
            if (pwaState.updateAvailable) {
                this.addMenuItem(menu, "desktopMenuApplyPwaUpdate", "应用新版本并重新加载", () => {
                    this.applyPwaUpdate();
                });
            } else if (pwaState.registrationStatus === "registered") {
                this.addMenuItem(menu, "desktopMenuCheckPwaUpdate", "检查离线应用更新", () => {
                    void this.checkPwaUpdate();
                });
            }
        }
        menu.addSeperator();
        this.addMenuItem(menu, "desktopMenuAbout", "关于 FairyGUI 编辑器", () => {
            this.showAboutDialog();
        });
        this.showActionMenu(menu, anchor, "help", "已打开帮助菜单。");
    }

    private async installPwaApp(): Promise<void> {
        const outcome = await this.pwaManager.promptInstall();
        if (this.disposed) return;
        if (outcome === "accepted") {
            this.setStatus("正在安装 FairyGUI Editor Online 桌面应用…");
        } else if (outcome === "dismissed") {
            this.setTransientStatus("已取消桌面应用安装。");
        } else {
            this.setTransientStatus("当前浏览器已安装或请使用地址栏的“安装应用”按钮。");
        }
    }

    private async checkPwaUpdate(): Promise<void> {
        this.setTransientStatus("正在检查编辑器离线缓存更新…");
        const hasUpdate = await this.pwaManager.checkForUpdate();
        if (this.disposed) return;
        if (hasUpdate) {
            this.setStatus("检测到新版编辑器已就绪，保存当前工作后可在“帮助 → 应用新版本并重新加载”中更新。");
        } else {
            this.setTransientStatus("当前已是最新离线缓存版本。");
        }
    }

    private applyPwaUpdate(): void {
        if (this.commandAdapter.getSessionState().dirty) {
            this.setStatus("当前工作区存在未保存修改，请先保存后再应用新版本更新。", "warning");
            return;
        }
        if (this.pwaManager.applyUpdate()) {
            this.setStatus("正在切换到新版编辑器并重新加载…");
        } else {
            this.setTransientStatus("暂无待应用的离线缓存更新。");
        }
    }

    private showHelpTextDialog(name: string, title: string, lines: string[]): void {
        this.authoringJsonDialog?.dispose();
        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = name;
        const content = fgui.UIPackage.createObject("Builder", "AboutDialog").asCom;
        dialog.contentPane = content;
        content.getChild("frame").asLabel.title = title;
        content.getChild("n4").visible = false;
        content.getChild("n17").visible = false;
        content.getChild("n15").visible = false;
        content.getChild("license").visible = false;
        const message = content.getChild("msg").asRichTextField;
        message.setXY(20, 38);
        message.align = "left";
        if (lines.length > 14) {
            const columnLength = Math.ceil(lines.length / 2);
            message.setSize(220, 256);
            message.fontSize = 11;
            message.leading = 5;
            message.text = lines.slice(0, columnLength).join("\n");
            const rightColumn = new fgui.GRichTextField();
            rightColumn.name = "helpDialogRightColumn";
            rightColumn.setXY(254, 38);
            rightColumn.setSize(220, 256);
            rightColumn.fontSize = 11;
            rightColumn.leading = 5;
            rightColumn.color = "#bdbdbd";
            rightColumn.align = "left";
            rightColumn.autoSize = fgui.AutoSizeType.None;
            rightColumn.text = lines.slice(columnLength).join("\n");
            content.addChild(rightColumn);
        } else {
            message.setSize(454, 252);
            message.fontSize = 12;
            message.leading = 6;
            message.text = lines.join("\n");
        }
        const close = content.getChild("n14").asButton;
        close.title = "关闭";
        close.visible = true;
        close.touchable = true;
        close.setXY(content.width - close.width - 12, content.height - close.height - 12);
        content.setChildIndex(close, content.numChildren - 1);
        close.onClick(this, () => dialog.dispose());
        bindModalDialogLifecycle(dialog, {
            eventOwner: this,
            onDispose: () => {
                if (this.authoringJsonDialog === dialog) this.authoringJsonDialog = null;
            },
        });
        this.authoringJsonDialog = dialog;
        dialog.show();
        dialog.centerOn(fgui.GRoot.inst, true);
        this.setDebugAttribute("data-fairy-editor-help-dialog", name);
    }

    private showAboutDialog(): void {
        this.authoringJsonDialog?.dispose();
        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = "aboutDialog";
        const content = fgui.UIPackage.createObject("Builder", "AboutDialog").asCom;
        dialog.contentPane = content;
        content.getChild("msg").asRichTextField.text = "基于 OpenFairyGUI 的浏览器版 FairyGUI 编辑器";
        const links = content.getChild("license").asRichTextField;
        links.text = [
            "“FairyGUI”名称、官方 Logo 及相关品牌标识的权利归其权利人所有。本项目并非 FairyGUI 官方产品。",
            "",
            `[url=${EDITOR_REPOSITORY_URL}]GitHub 仓库[/url]`,
            `[url=${FAIRYGUI_WEBSITE_URL}]FairyGUI 官网[/url]`,
        ].join("\n");
        links.on(Laya.Event.LINK, this, this.onAboutDialogLink);
        content.getChild("n14").asButton.onClick(this, () => dialog.dispose());
        bindModalDialogLifecycle(dialog, {
            eventOwner: this,
            onDispose: () => {
                if (this.authoringJsonDialog === dialog) this.authoringJsonDialog = null;
            },
        });
        this.authoringJsonDialog = dialog;
        dialog.show();
        dialog.centerOn(fgui.GRoot.inst, true);
    }

    private onAboutDialogLink(url: string): void {
        if (url !== EDITOR_REPOSITORY_URL && url !== FAIRYGUI_WEBSITE_URL) return;
        const opened = window.open(url, "_blank");
        if (!opened) {
            this.setTransientStatus("浏览器阻止了打开外部链接。");
            return;
        }
        opened.opener = null;
        this.setTransientStatus("已在浏览器打开外部链接。");
    }

    private showSelectedResourceInspector(): void {
        const resource = this.getSelectedResource();
        if (!resource) {
            this.renderInspectorLines(["未选择资源"]);
            this.layoutInspectorLines();
            this.setTransientStatus("显示资源属性需要先在资源库中选择一个资源。");
            return;
        }

        this.renderResourceInspector(resource);
        this.setTransientStatus(`已显示资源属性：${resource.name || resource.id}。`);
    }

    private syncMenuBarStartSceneState(): void {
        const menuList = this.menuBar.getChild("list").asList;
        const onStartScene = this.startScene.visible;
        for (let index = 0; index < menuList.numChildren; index += 1) {
            const item = menuList.getChildAt(index).asButton;
            const action = item.data as ShellAction | undefined;
            const workspaceOnly = action === "menu:edit" || action === "menu:resource" || action === "menu:tools";
            item.grayed = onStartScene && workspaceOnly;
        }
    }

    private showStartScene(): void {
        this.populateStartSceneRecentWorkspaces();
        this.startScene.getChild("n4").visible = this.chrome.hasAction("workspace:importProject");
        this.startScene.getChild("n5").visible = this.chrome.hasAction("workspace:importProjectDirectory");
        this.mainView.getController("start").selectedIndex = 1;
        this.startScene.visible = true;
        this.syncMenuBarStartSceneState();
        this.layout();
        this.setTransientStatus("已打开开始页。");
    }

    private populateStartSceneRecentWorkspaces(): void {
        const list = this.startScene.getChild("recentList").asList;
        list.removeChildrenToPool();
        const entries = [...this.workspaceLifecycle.registry.entries]
            .sort((left, right) => right.lastOpenedAt.localeCompare(left.lastOpenedAt));
        for (const entry of entries) {
            const item = list.addItemFromPool().asButton;
            item.data = entry;
            item.getChild("title").asRichTextField.text = entry.name;
            item.getChild("path").asTextField.text = `${entry.fairyPath} · ${new Date(entry.lastOpenedAt).toLocaleString("zh-CN")}`;
            item.getChild("delete").visible = false;
            item.tooltips = `打开 ${entry.name}`;
        }
    }

    private showEditorWorkspace(): void {
        this.mainView.getController("start").selectedIndex = 0;
        this.startScene.visible = false;
        this.syncMenuBarStartSceneState();
        this.layout();
    }

    private onHierarchyDockTabClick(itemObject: fgui.GObject): void {
        const mode = itemObject.data as DesktopHierarchyPanelMode | null;
        if (mode !== "hierarchy" && mode !== "transition") return;
        this.hierarchyPanelMode = mode;
        if (mode === "transition") this.controllerTimeline.populateTransitionList();
        else this.projectExplorer.populateHierarchy();
        this.layout();
        this.setTransientStatus(mode === "transition" ? "已切换到动效面板。" : "已切换到显示列表面板。");
    }

    private onInspectorDockTabClick(itemObject: fgui.GObject): void {
        const mode = itemObject.data as DesktopInspectorPanelMode | null;
        if (mode !== "inspector" && mode !== "reference") return;
        this.inspectorPanelMode = mode;
        if (mode === "reference") this.projectExplorer.refreshProjectReferences();
        else this.populateInspectorFromSnapshot();
        this.layout();
        this.setTransientStatus(mode === "reference" ? "已切换到引用面板。" : "已切换到属性检查器。");
    }

    private onBottomDockTabClick(itemObject: fgui.GObject): void {
        const mode = itemObject.data as "timeline" | "console" | null;
        if (mode === "timeline") {
            if (this.publishedTest.isActive()) {
                this.chrome.bottomDock.getChild("tab2").asList.selectedIndex = 1;
                this.setTransientStatus("运行测试期间不可编辑时间轴，请先退出测试模式。");
                return;
            }
            this.timelineVisible = true;
            this.consoleVisible = false;
            this.controllerTimeline.populateTimeline();
            this.layout();
            this.saveDesktopLayoutState();
            this.setTransientStatus("已切换到时间轴面板。");
        } else if (mode === "console") {
            this.showDesktopConsole();
        }
    }

    private closeBottomDock(): void {
        if (!this.timelineVisible && !this.consoleVisible) return;
        this.timelineVisible = false;
        this.consoleVisible = false;
        this.controllerTimeline.stopPlaybackAndClearOverrides();
        this.layout();
        this.saveDesktopLayoutState();
        this.setTransientStatus("已关闭底部面板。");
    }

    private toggleTimeline(): void {
        if (this.publishedTest.isActive()) {
            this.setTransientStatus("运行测试期间不可打开时间轴，请先退出测试模式。");
            return;
        }
        this.timelineVisible = !this.timelineVisible;
        if (this.timelineVisible) {
            this.consoleVisible = false;
            this.controllerTimeline.populateTimeline();
        } else {
            this.controllerTimeline.stopPlaybackAndClearOverrides();
        }
        this.layout();
        this.saveDesktopLayoutState();
        this.setTransientStatus(this.timelineVisible ? "已显示时间轴。" : "已隐藏时间轴。");
    }

    private showDesktopConsole(): void {
        if (this.consoleVisible) return;
        this.consoleVisible = true;
        this.timelineVisible = false;
        this.controllerTimeline.stopPlaybackAndClearOverrides();
        this.layout();
        this.saveDesktopLayoutState();
        this.setTransientStatus("已显示控制台。");
    }

    private toggleDesktopConsole(): void {
        if (!this.consoleVisible) {
            this.showDesktopConsole();
            return;
        }
        this.consoleVisible = false;
        this.layout();
        this.saveDesktopLayoutState();
        this.setTransientStatus("已隐藏控制台。");
    }

    private clearDesktopConsole(): void {
        this.consoleEntries = [];
        this.populateDesktopConsole();
    }

    private async copyDesktopConsole(): Promise<void> {
        const list = this.consoleView.getChild("list").asList;
        const text = getDesktopConsoleCopyText(this.consoleEntries, list.getSelection());
        if (!text) {
            this.setStatus("请先选择要复制的控制台条目。");
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            this.setStatus("已复制选中的控制台条目。");
        } catch (error) {
            this.setStatus(`控制台复制失败：${error instanceof Error ? error.message : String(error)}`, "error");
        }
    }

    private populateDesktopConsole(): void {
        const list = this.consoleView.getChild("list").asList;
        list.removeChildrenToPool();
        for (const [index, entry] of this.consoleEntries.entries()) {
            const item = list.addItemFromPool() as EditorConsoleItem;
            item.render(entry, index, list.width);
        }
        list.scrollPane?.scrollBottom();
        this.setDebugAttribute("data-fairy-editor-console-count", String(this.consoleEntries.length));
    }

    private onAction(action: ShellAction): void {
        this.runEditorAction(action);
    }

    private onToolbarBranchChanged(): void {
        const branch = this.toolbar.getChild("branches").asComboBox.value;
        if (branch === this.activeBranch) return;
        this.activeBranch = branch;
        fgui.UIPackage.branch = branch;
        this.libraryController.setActiveBranch(branch);
        const testActive = this.publishedTest.isActive();
        this.resetRuntimePreviewPackages();
        this.refreshProjectViews();
        if (testActive) this.publishedTest.reload();
        this.setDebugAttribute("data-fairy-editor-active-branch", branch || "main");
        this.saveResourceViewState();
        this.setStatus(`当前分支：${branch || "main"}。`);
    }

    private onToolbarLanguageChanged(): void {
        const path = this.toolbar.getChild("lang").asComboBox.value;
        if (path === this.activeLanguagePath) return;
        void this.enqueueAuthoringOperation(async () => {
            const state = await this.projectStorage.initialize();
            const adapter = this.projectStorage.getAdapter();
            if (!state.available || !adapter) {
                this.setStatus(state.error || "浏览器工作区不可用。", "error");
                return false;
            }
            if (path && !await adapter.exists(path)) {
                this.setStatus(`语言文件不存在：${path}。`, "error");
                this.refreshToolbarSettingsSelectors();
                return false;
            }
            const source = path ? await adapter.readFile(path) : "";
            fgui.UIPackage.setStringsSource(source);
            this.activeLanguagePath = path;
            const testActive = this.publishedTest.isActive();
            this.resetRuntimePreviewPackages();
            this.refreshProjectViews();
            if (testActive) this.publishedTest.reload();
            this.setDebugAttribute("data-fairy-editor-active-language", path || "default");
            this.saveResourceViewState();
            this.setStatus(`当前语言：${path || "default"}。`);
            return true;
        });
    }

    private onToolbarViewScaleChanged(): void {
        const zoom = Number(this.toolbar.getChild("viewScale").asComboBox.value);
        if (!Number.isFinite(zoom) || zoom <= 0) return;
        if (this.publishedTest.isActive()) {
            this.publishedTest.setZoom(zoom, false);
            this.syncToolbarViewScale(this.publishedTest.getZoom());
            this.setTransientStatus(`测试视口缩放：${Math.round(this.publishedTest.getZoom() * 100)}%。`);
            return;
        }
        const view = this.runtimePreview.getViewState();
        this.runtimePreview.setViewState(zoom, view.panX, view.panY);
    }

    private openLibraryItem(data: Extract<LibraryItemData, { kind: "component" | "resource" }>): void {
        this.controllerTimeline.setKeyboardActive(false);
        if (data.kind === "component") {
            if (!this.activateDocumentTab({ packageId: data.packageId, componentId: data.componentId })) return;
            this.setDebugAttribute("data-fairy-editor-library-open", `Component:${data.packageId}/${data.componentId}`);
            this.setStatus(`已打开组件：${this.getSelectedComponent()?.name || data.componentId}。`);
            return;
        }

        this.applyLibrarySelection(data);
        const resource = this.findResource(data.packageId, data.resourceId);
        if (!resource) return;
        this.setDebugAttribute("data-fairy-editor-library-open", `${resource.type}:${data.packageId}/${data.resourceId}`);
        if (resource.type === "ImageResource") {
            this.authoringDialogs.showImageEditor();
        } else if (resource.type === "MovieClipResource") {
            this.authoringDialogs.showMovieClipEditor();
        } else if (resource.type === "FontResource") {
            this.authoringDialogs.showFontEditor();
        } else if (resource.type === "SpineResource" || resource.type === "DragonBonesResource") {
            this.authoringDialogs.showSkeletonEditor();
        } else {
            this.resourcePreview.openWithBrowser(data.packageId, resource);
        }
    }

    private showLibraryContextMenu(cell: fgui.GComponent, data: LibraryItemData): void {
        this.controllerTimeline.setKeyboardActive(false);
        const list = cell.parent as fgui.GList;
        const index = list.getChildIndex(cell);
        if (index >= 0 && !list.getSelection().includes(index)) {
            this.treeInteraction.resetLibrarySelection(list);
            list.addSelection(index);
        }
        this.projectExplorer.handleLibraryItemClick(data, list);
        if (data.kind === "component") {
            this.libraryController.setInspectorSelection({
                kind: "resource",
                packageId: data.packageId,
                resourceId: data.componentId,
            });
        }
        this.setDebugAttribute(
            "data-fairy-editor-library-context",
            data.kind === "component"
                ? `${data.kind}:${data.packageId}/${data.componentId}`
                : data.kind === "resource"
                    ? `${data.kind}:${data.packageId}/${data.resourceId}`
                    : data.kind === "folder"
                        ? `${data.kind}:${data.packageId}${data.path}`
                        : `${data.kind}:${data.packageId}`,
        );
        this.resourceAuthoring.showResourceMenu();
    }

    private showHierarchyContextMenu(cell: fgui.GComponent, data: HierarchyItemData): void {
        if (this.objectPickSession) return;
        this.setDebugAttribute(
            "data-fairy-editor-hierarchy-context",
            `${data.componentId}/${data.nodeId}`,
        );
        this.editorMenus.showEditMenu(cell);
        this.setStatus(`已打开 ${this.getSelectedDisplayNode()?.name || data.nodeId} 的快捷菜单。`);
    }

    private onLibraryBackgroundRightClick(event: Laya.Event): void {
        event.stopPropagation();
        this.resourceAuthoring.showResourceMenu();
    }

    private applyLibrarySelection(data: LibraryItemData | null, preserveResourceSelection = false): void {
        if (!data) return;
        if (this.objectPickSession) this.cancelObjectPick(false);
        this.libraryController.prepareSelection(data, preserveResourceSelection);

        if (data.kind === "package") {
            this.libraryPackageId = data.packageId;
            this.libraryController.setFolderPath(data.packageId, null);
            this.clearResourceSelection();
            const selectedPackage = this.projectSnapshot?.packages.find((pkg) => pkg.id === data.packageId) || null;
            this.projectExplorer.populateLibrary();
            this.populateInspectorFromSnapshot();
            this.setTransientStatus(`已选择资源包：${selectedPackage ? selectedPackage.name : data.packageId}。`);
            return;
        }

        if (data.kind === "component") {
            this.libraryPackageId = data.packageId;
            this.libraryController.setInspectorSelection({
                kind: "resource",
                packageId: data.packageId,
                resourceId: data.componentId,
            });
            const pkg = this.projectSnapshot?.packages.find((candidate) => candidate.id === data.packageId);
            const component = pkg?.components.find((candidate) => candidate.id === data.componentId);
            this.renderResourceInspector(this.findResource(data.packageId, data.componentId));
            if (pkg && component) {
                this.resourcePreview.showComponent(this.projectSnapshot?.project.id || "", pkg, component);
            } else {
                this.resourcePreview.clear();
            }
            this.setTransientStatus(`已选择组件：${component ? component.name : data.componentId}。`);
            return;
        }

        if (data.kind === "folder") {
            this.libraryPackageId = data.packageId;
            this.libraryController.setFolderPath(data.packageId, data.path);
            this.libraryController.setInspectorSelection({
                kind: "folder",
                packageId: data.packageId,
                branch: data.branch,
                path: data.path,
            });
            this.projectExplorer.populateLibrary();
            this.renderResourceFolderInspector(this.getSelectedResourceFolder());
            this.setTransientStatus(`已选择文件夹：${data.path}。`);
            return;
        }

        const resource = this.findResource(data.packageId, data.resourceId);
        this.libraryPackageId = data.packageId;
        this.libraryController.setInspectorSelection({
            kind: "resource",
            packageId: data.packageId,
            resourceId: data.resourceId,
        });
        this.renderResourceInspector(resource);
        if (resource) this.resourcePreview.show(data.packageId, resource);
        this.setTransientStatus(`Resource selected: ${resource ? resource.name : data.resourceId}.`);
    }

    private onHierarchyItemClick(itemObject: fgui.GObject): void {
        this.controllerTimeline.setKeyboardActive(false);
        const data = itemObject.treeNode ? (itemObject.treeNode.data as HierarchyItemData | null) : null;
        if (!data) return;
        if (this.objectPickSession) {
            if (data.componentId === this.objectPickSession.componentId) {
                this.updatePickedObjectCandidate(data.nodeId);
            }
            return;
        }

        const tree = this.panels.hierarchy.getChild("list").asTree;
        const component = this.getSelectedComponent();
        const nodeById = new Map((component?.children || []).map((node) => [node.id, node]));
        const selectedTreeItems = tree.getSelection().flatMap((index) => {
            const item = tree.getChildAt(index);
            const itemData = item?.treeNode?.data as HierarchyItemData | null;
            return item && item.treeNode && itemData && itemData.componentId === data.componentId
                ? [{ treeNode: item.treeNode, nodeId: itemData.nodeId }]
                : [];
        });
        let selectedNodeIds: string[];
        let primaryNodeId: string;
        if (selectedTreeItems.length <= 1) {
            const groupChanged = this.documentAuthoring.syncGroupPathForNode(data.nodeId);
            if (groupChanged) {
                const nextPath = this.getActiveGroupPath(component);
                this.projectExplorer.expandHierarchyGroupPathInPlace(nextPath);
                this.setDebugAttribute(
                    "data-fairy-editor-group-isolation",
                    nextPath.length > 0 ? `open:${nextPath.join("/")}` : "close:root",
                );
            }
            selectedNodeIds = [data.nodeId];
            primaryNodeId = data.nodeId;
        } else {
            const activeGroupId = this.getActiveGroupPath(component).slice(-1)[0] || "";
            const inScopeIds: string[] = [];
            for (const entry of selectedTreeItems) {
                const node = nodeById.get(entry.nodeId);
                if (node && (node.group || "") === activeGroupId) {
                    inScopeIds.push(entry.nodeId);
                } else {
                    tree.unselectNode(entry.treeNode);
                }
            }
            if (inScopeIds.length > 0) {
                selectedNodeIds = [...new Set(inScopeIds)];
                primaryNodeId = selectedNodeIds.includes(data.nodeId)
                    ? data.nodeId
                    : selectedNodeIds[selectedNodeIds.length - 1] || "";
            } else {
                const groupChanged = this.documentAuthoring.syncGroupPathForNode(data.nodeId);
                if (groupChanged) {
                    const nextPath = this.getActiveGroupPath(component);
                    this.projectExplorer.expandHierarchyGroupPathInPlace(nextPath);
                    this.setDebugAttribute(
                        "data-fairy-editor-group-isolation",
                        nextPath.length > 0 ? `open:${nextPath.join("/")}` : "close:root",
                    );
                }
                selectedNodeIds = [data.nodeId];
                primaryNodeId = data.nodeId;
            }
        }
        this.documentAuthoring.setActiveSelection(
            this.selectedPackageId,
            data.componentId,
            selectedNodeIds,
            primaryNodeId,
        );
        this.clearResourceSelection();
        this.projectExplorer.syncHierarchyToolbarState();
        this.populateInspectorFromSnapshot();
        this.runtimePreview.selectNodes(this.selectedDisplayNodeIds, this.selectedDisplayNodeId);
        this.layoutInspectorLines();
        const selectedNode = this.getSelectedDisplayNode();
        const selectedComponent = this.getSelectedComponent();
        this.setTransientStatus(
            this.selectedDisplayNodeIds.length > 1
                ? `已选择 ${this.selectedDisplayNodeIds.length} 个元件（主选：${selectedNode?.name || selectedNode?.id || "-"}）。`
                : selectedNode
                    ? `已选择元件：${selectedNode.name || selectedNode.id}。`
                    : `已选择组件：${selectedComponent ? selectedComponent.name : data.componentId}。`,
        );
    }

    private onPreviewNodesSelected(nodeIds: string[], primaryNodeId: string): void {
        if (this.objectPickSession) {
            if (primaryNodeId) this.updatePickedObjectCandidate(primaryNodeId);
            return;
        }
        const selectedComponent = this.getSelectedComponent();
        if (!selectedComponent) return;

        this.setDisplayNodeSelection(nodeIds, primaryNodeId);
        this.clearResourceSelection();
        this.syncDisplayNodeSelectionViews();
        const selectedNode = this.getSelectedDisplayNode();
        this.setTransientStatus(
            this.selectedDisplayNodeIds.length > 1
                ? `画布已选择 ${this.selectedDisplayNodeIds.length} 个元件（主选：${selectedNode?.name || selectedNode?.id || "-"}）。`
                : selectedNode
                    ? `画布已选择元件：${selectedNode.name || selectedNode.id}。`
                    : "已清空画布选区。",
        );
    }

    private onRuntimePreviewPackageLoad(result: AuthoringRuntimePackageLoadResult): void {
        if (this.disposed) return;

        this.setDebugAttribute("data-fairy-editor-runtime-package", result.packageName);
        this.setDebugAttribute("data-fairy-editor-runtime-package-status", result.status);
        this.setDebugAttribute("data-fairy-editor-runtime-package-source", result.source || "");
        this.setDebugAttribute("data-fairy-editor-runtime-package-message", result.message);
        if (result.source === "live_preview") {
            this.setDebugAttribute(
                "data-fairy-editor-live-preview",
                result.ok ? `ok:${result.packageCount ?? 1}:${result.durationMs ?? 0}` : `failed:${result.message}`,
            );
            this.setDebugAttribute(
                "data-fairy-editor-preview-runtime-status",
                result.ok ? "live-preview" : "publish-required",
            );
        }
        if (!result.ok) {
            const selectedPackage = this.getSelectedPackage();
            const selectedComponent = this.getSelectedComponent();
            if (selectedPackage?.name === result.packageName && selectedComponent) {
                this.panels.preview.getChild("desc").text =
                    `${selectedPackage.name}/${selectedComponent.name} 运行时预览异常：${result.message}`;
            }
        }
        const missingExternalPkgs = typeof document !== "undefined"
            ? (document.body?.getAttribute("data-fairy-editor-workspace-missing-external-pkgs") || "").trim()
            : "";
        const baseStatus = result.ok
            ? (result.source === "live_preview" ? result.message : `已加载运行时预览包：${result.packageName}。`)
            : `运行时预览包加载未就绪（${result.packageName}）：${result.message}`;
        if (missingExternalPkgs) {
            this.setStatus(
                `${baseStatus} 提示：当前单包引用了未包含的外部包 ID：${missingExternalPkgs}。`,
                "warning",
            );
            return;
        }
        this.setStatus(baseStatus);
    }

    private setStatus(message: string, consoleLevel: DesktopConsoleLevel = "info"): void {
        if (this.disposed) return;
        this.consoleEntries = appendDesktopConsoleEntry(this.consoleEntries, message, consoleLevel);
        this.populateDesktopConsole();
        (this.statusLine as EditorConsoleItem).setLevel?.(consoleLevel);
        this.setTransientStatus(message);
    }

    private setTransientStatus(message: string): void {
        if (this.disposed) return;
        const session = this.commandAdapter.getSessionState();
        const saving = this.chrome.isSaving();
        const saveState = saving ? "保存中…" : session.dirty ? "未保存" : "已保存";
        const badgeColor = saving ? "#57d6ff" : session.dirty ? "#e4b85f" : "#8ccf7e";
        this.statusLine.title = `[color=${badgeColor}]${saveState}[/color] ${message}`;
        this.statusLine.tooltips = saving
            ? "正在保存浏览器工作区…"
            : session.dirty
                ? "当前工作区有未保存的更改。"
                : "当前工作区已保存。";
        this.setDebugAttribute("data-fairy-editor-session-mode", session.adapterMode);
        this.setDebugAttribute("data-fairy-editor-dirty", String(session.dirty));
        this.setDebugAttribute("data-fairy-editor-status", message);
    }

    private setDebugAttribute(name: string, value: string): void {
        this.chrome.setDebugAttribute(name, value);
    }

    private getSelectedDisplayNodeResourceSelector(): EditorResourceSelector | null {
        const owner = this.getSelectedComponentSelector();
        if (!owner || !this.selectedDisplayNodeId) return null;
        const node = findDisplayNode(this.liveSessionBridge.getWorkingProject(), {
            ...owner,
            displayNodeId: this.selectedDisplayNodeId,
        });
        const resourceId = String(node?.resource?.resourceId || "");
        return resourceId ? {
            packageId: String(node?.resource?.packageId || owner.packageId),
            resourceId,
        } : null;
    }

    private showSelectedDisplayNodeInLibrary(): void {
        const selector = this.getSelectedDisplayNodeResourceSelector();
        if (!selector) {
            this.setStatus("在资源库中定位需要选中带有源资源的元件。");
            return;
        }
        this.showEditorWorkspace();
        if (!this.leftDockVisible) {
            this.leftDockVisible = true;
            this.saveDesktopLayoutState();
        }
        this.leftTopPanelMode = "library";
        this.libraryPackageId = selector.packageId;
        this.selectedLibraryResourceSelectors = [selector];
        this.projectExplorer.populateLibrary();
        this.layout();
        this.setDebugAttribute(
            "data-fairy-editor-library-resource-selection",
            `${selector.packageId}/${selector.resourceId}`,
        );
        this.setDebugAttribute("data-fairy-editor-show-in-library", getProjectResourceUrl(selector));
        this.setStatus(`已在资源库中定位：${getProjectResourceUrl(selector)}。`);
    }

    private async refreshProjectSnapshot(): Promise<void> {
        await this.enqueueAuthoringOperation(async () => {
            const state = this.liveSessionBridge.getState();
            const snapshot = this.liveSessionBridge.getProjectSnapshot();
            if (
                state.status !== "connected"
                || !snapshot
                || state.revision !== this.commandAdapter.getRevision()
            ) {
                this.setStatus(
                    "项目刷新已阻断：请先重新连接浏览器实时会话后再刷新。",
                    "error",
                );
                return;
            }
            this.applyLiveProjectSnapshot(snapshot);
            this.setStatus(
                "项目快照已刷新。",
            );
        });
    }

    private showBrowserWorkspaceSelector(): void {
        openBrowserWorkspaceDialog({
            entries: this.workspaceLifecycle.registry.entries,
            activeId: this.workspaceLifecycle.registry.activeId,
            select: (entry) => void this.workspaceLifecycle.switch(entry),
            create: () => void this.createBrowserWorkspace(),
            importProject: this.chrome.hasAction("workspace:importProject")
                ? () => this.runEditorAction("workspace:importProject")
                : undefined,
            getStorageQuota: async () => {
                const storageState = await this.projectStorage.getState().catch(() => null);
                return inspectBrowserStorageQuota(storageState?.kind || "");
            },
            getQuarantineReasons: async (entries) => {
                const reasons = new Map<string, string>();
                await Promise.all(entries.map(async (entry) => {
                    try {
                        const reason = await readBrowserWorkspaceQuarantine(entry.id);
                        if (reason) reasons.set(entry.id, reason);
                    } catch (error) {
                        reasons.set(entry.id, error instanceof Error ? error.message : String(error));
                    }
                }));
                return reasons;
            },
            getActiveDialog: () => this.authoringJsonDialog,
            setActiveDialog: (dialog) => { this.authoringJsonDialog = dialog; },
            setDebugAttribute: (name, value) => this.setDebugAttribute(name, value),
            setStatus: (message) => this.setStatus(message),
            eventOwner: this,
        });
    }

    private async createBrowserWorkspace(): Promise<void> {
        if (this.commandAdapter.getSessionState().dirty) {
            this.setStatus("无法新建工作区：请先保存或撤销当前工作区的修改。");
            return;
        }
        const name = await this.authoringDialogs.requestTextInput(
            "browserWorkspaceNameDialog",
            "新建浏览器工作区",
            "请输入工作区名称。项目文件、Folder 绑定、标签页和布局将使用独立的浏览器命名空间。",
            "工作区",
            "创建",
        );
        if (name === null) return;
        this.showEditorWorkspace();
        await this.workspaceLifecycle.create(name);
    }

    private resetRuntimePreviewPackages(): void {
        this.documentAuthoring.resetRuntimePackages();
    }

    private renderProjectSnapshot(
        snapshot: EditorProjectSnapshot,
        previous: EditorProjectSnapshot | null,
    ): void {
        if (this.disposed) return;
        this.cancelObjectPick(false);
        if (previous?.project.id !== snapshot.project.id) {
            this.inspectorCommandPanel.clearPendingRelationTargets();
            this.documentAuthoring.reset();
        }
        this.clearResourceSelection();
        const preferredPackage = snapshot.packages.find((pkg) => pkg.name === "Builder") || snapshot.packages[0] || null;
        const preferredComponent = preferredPackage
            ? preferredPackage.components.find((component) => component.name === "MainView")
                || preferredPackage.components[0]
                || null
            : null;

        if (!this.documentAuthoring.restore(snapshot)) {
            this.documentAuthoring.setActiveSelection(
                preferredPackage?.id || "",
                preferredComponent?.id || "",
                [],
                "",
                snapshot,
            );
        }
        this.refreshProjectViews();
    }

    private applyLiveProjectSnapshot(
        snapshot: EditorProjectSnapshot,
        operations: EditorCommandOperation[] = [],
        invalidation: ProjectionInvalidation = "preserve-runtime-preview",
        preferredSelection: ActiveDocumentSelection | null = null,
    ): AuthoringPreviewProjectionPlan | null {
        this.projectSession.syncSnapshot(snapshot, operations, false);
        return this.renderLiveProjectSnapshot(snapshot, operations, invalidation, preferredSelection);
    }

    private renderLiveProjectSnapshot(
        snapshot: EditorProjectSnapshot,
        operations: EditorCommandOperation[] = [],
        invalidation: ProjectionInvalidation = "preserve-runtime-preview",
        preferredSelection: ActiveDocumentSelection | null = null,
    ): AuthoringPreviewProjectionPlan | null {
        if (this.disposed) return null;
        const previousPackageId = this.selectedPackageId;
        const previousComponentId = this.selectedComponentId;
        if (preferredSelection) {
            this.documentAuthoring.setActiveSelection(
                preferredSelection.packageId,
                preferredSelection.componentId,
                preferredSelection.nodeIds,
                preferredSelection.primaryNodeId,
                snapshot,
            );
            this.clearResourceSelection();
        } else {
            const selectedPackage = snapshot.packages.find((pkg) => pkg.id === this.selectedPackageId)
                || snapshot.packages[0]
                || null;
            const selectedComponent = selectedPackage?.components.find(
                (component) => component.id === this.selectedComponentId,
            ) || selectedPackage?.components[0] || null;
            this.documentAuthoring.setActiveSelection(
                selectedPackage?.id || "",
                selectedComponent?.id || "",
                this.selectedDisplayNodeIds,
                this.selectedDisplayNodeId,
                snapshot,
            );
        }
        this.libraryController.reconcileInspectorSelection(snapshot);
        const selectionChanged = previousPackageId !== this.selectedPackageId
            || previousComponentId !== this.selectedComponentId;
        const selectedPackage = this.getSelectedPackage();
        const selectedComponent = this.getSelectedComponent();
        if (operations.length === 0 || !selectedPackage || !selectedComponent) {
            this.refreshProjectViews();
            this.setDebugAttribute("data-fairy-editor-preview-projection", "refreshed");
            this.setDebugAttribute("data-fairy-editor-preview-runtime-status", "current");
            this.setDebugAttribute("data-fairy-editor-preview-projection-reason", "full_refresh");
            return null;
        }

        this.refreshProjectViews(
            selectionChanged ? "refresh-runtime-preview" : invalidation,
        );
        const projection = this.runtimePreview.projectAuthoringSnapshot(
            selectedPackage.id,
            selectedComponent,
            operations,
        );
        this.setDebugAttribute("data-fairy-editor-preview-projection", projection.status);
        this.setDebugAttribute("data-fairy-editor-preview-projection-mode", projection.mode);
        this.setDebugAttribute("data-fairy-editor-preview-runtime-status", projection.runtimeStatus);
        this.setDebugAttribute("data-fairy-editor-preview-projection-reason", projection.reason);
        this.updatePreviewDescriptionFromSnapshot(
            projection.status === "applied"
                ? projection.runtimeStatus === "publish-required"
                    ? "编辑画布已同步 · 需发布以更新运行时预览"
                    : "编辑画布已同步"
                : "编辑画布未受影响",
        );
        return projection;
    }

    private getSelectedPackage(): ProjectSnapshotPackage | null {
        return this.documentAuthoring.getSelectedPackage();
    }

    private getSelectedComponent(): ProjectSnapshotComponent | null {
        return this.documentAuthoring.getSelectedComponent();
    }

    private getSelectedResource(): ProjectSnapshotResource | null {
        const selection = this.libraryController.getInspectorSelection();
        if (selection?.kind !== "resource") return null;
        return this.findResource(selection.packageId, selection.resourceId);
    }

    private getLibraryActionPackage(): ProjectSnapshotPackage | null {
        const selection = this.libraryController.getInspectorSelection();
        return selection
            ? this.projectSnapshot?.packages.find((pkg) => pkg.id === selection.packageId) || null
            : this.getSelectedPackage();
    }

    private getLibraryActionComponent(): ProjectSnapshotComponent | null {
        const selection = this.libraryController.getInspectorSelection();
        const resource = this.getSelectedResource();
        const pkg = this.getLibraryActionPackage();
        if (selection?.kind !== "resource") return this.getSelectedComponent();
        return resource?.type === "Component"
            ? pkg?.components.find((component) => component.id === resource.id) || null
            : null;
    }

    private getLibraryActionComponentSelector(): { packageId: string; componentResourceId: string } | null {
        const pkg = this.getLibraryActionPackage();
        const component = this.getLibraryActionComponent();
        return pkg && component ? { packageId: pkg.id, componentResourceId: component.id } : null;
    }

    private getSelectedResourceFolder(): ProjectSnapshotResourceFolder | null {
        const selected = this.selectedResourceFolder;
        if (!selected) return null;
        const pkg = this.projectSnapshot?.packages.find((candidate) => candidate.id === selected.packageId);
        return (pkg?.folders || []).find((folder) => (
            folder.branch === selected.branch && folder.path === selected.path
        )) || null;
    }

    private getSelectedDisplayNode(): ProjectSnapshotDisplayNode | null {
        const component = this.getSelectedComponent();
        if (!component || !this.selectedDisplayNodeId) return null;
        return component.children.find((child) => child.id === this.selectedDisplayNodeId) || null;
    }

    private findResource(packageId: string, resourceId: string): ProjectSnapshotResource | null {
        const pkg = this.projectSnapshot?.packages.find((candidate) => candidate.id === packageId);
        return pkg?.resources.find((resource) => resource.id === resourceId) || null;
    }

    private describeResourceUrl(url: string): { label: string; tooltip: string } | null {
        const match = /^ui:\/\/([a-z0-9]{8})(.+)$/i.exec(url.trim());
        if (!match || !this.projectSnapshot) return null;
        const pkg = this.projectSnapshot.packages.find((candidate) => candidate.id === match[1]);
        const resource = pkg?.resources.find((candidate) => candidate.id === match[2]);
        if (!pkg || !resource) return null;
        const label = `${pkg.name}/${resource.name || resource.id}`;
        return {
            label,
            tooltip: `${label} (${resource.type}) · ${url}`,
        };
    }

}
