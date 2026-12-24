import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const { EditorWorkbench } = await importTypeScriptModule("src/editor/workbench/EditorWorkbench.ts");
const events = [];
let consumerActivation = 0;
const workbench = new EditorWorkbench({ product: "test" });

workbench.install([
    {
        id: "test.provider",
        hotReloadable: false,
        activate(context) {
            context.provideService("test.value", { value: 42 });
            context.onDeactivate(() => events.push("provider:owned-cleanup"));
            return () => events.push("provider:deactivate");
        },
    },
    {
        id: "test.consumer",
        activate(context) {
            consumerActivation += 1;
            const service = context.requireService("test.value");
            assert.equal(service.value, 42);
            context.onDeactivate(() => events.push(`consumer:${consumerActivation}:owned-cleanup`));
            return () => events.push(`consumer:${consumerActivation}:deactivate`);
        },
    },
]);

await workbench.start();
assert.deepEqual(
    workbench.list().map((module) => ({ id: module.id, state: module.state, dependencies: module.dependencies })),
    [
        { id: "test.provider", state: "active", dependencies: [] },
        { id: "test.consumer", state: "active", dependencies: ["test.provider"] },
    ],
);
await assert.rejects(
    workbench.deactivate("test.provider"),
    /bound to the workbench lifecycle/,
);
await workbench.reload("test.consumer");
assert.equal(consumerActivation, 2);
assert.deepEqual(events.slice(0, 2), ["consumer:1:deactivate", "consumer:1:owned-cleanup"]);
await workbench.deactivate("test.consumer");
assert.equal(workbench.list()[1].state, "installed");
await workbench.activate("test.consumer");
assert.equal(consumerActivation, 3);
let dynamicCleanup = 0;
await workbench.attach({
    id: "test.dynamic",
    activate(context) {
        assert.equal(context.requireService("test.value").value, 42);
        return () => { dynamicCleanup += 1; };
    },
});
assert.equal(workbench.list().find((module) => module.id === "test.dynamic")?.state, "active");
await workbench.detach("test.dynamic");
assert.equal(dynamicCleanup, 1);
assert.equal(workbench.list().some((module) => module.id === "test.dynamic"), false);
await assert.rejects(
    workbench.attach({ id: "test.failure-dynamic", activate: () => { throw new Error("dynamic failed"); } }),
    /dynamic failed/,
);
assert.equal(workbench.list().some((module) => module.id === "test.failure-dynamic"), false);
await workbench.dispose();
assert.deepEqual(events.slice(-4), [
    "consumer:3:deactivate",
    "consumer:3:owned-cleanup",
    "provider:deactivate",
    "provider:owned-cleanup",
]);
assert(workbench.list().every((module) => module.state === "installed"));

const rollbackEvents = [];
const failingWorkbench = new EditorWorkbench({ product: "rollback" });
failingWorkbench.install([
    {
        id: "test.first",
        activate: () => () => rollbackEvents.push("first:deactivate"),
    },
    {
        id: "test.failure",
        activate: () => { throw new Error("activation failed"); },
    },
]);
await assert.rejects(failingWorkbench.start(), /activation failed/);
assert.deepEqual(rollbackEvents, ["first:deactivate"]);
assert.equal(failingWorkbench.list()[0].state, "installed");
assert.equal(failingWorkbench.list()[1].state, "error");
await failingWorkbench.dispose();

const cleanupWorkbench = new EditorWorkbench({ product: "cleanup-error" });
cleanupWorkbench.install([{
    id: "test.cleanup-error",
    activate: () => () => { throw new Error("cleanup failed"); },
}]);
await cleanupWorkbench.start();
await assert.rejects(cleanupWorkbench.dispose(), /cleanup failed/);
assert.equal(cleanupWorkbench.list()[0].state, "error");

const readSource = (filePath) => readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
const mainSource = readSource("src/Main.ts");
const coreProductSource = readSource("src/editor/product/FairyGuiEditorCoreProduct.ts");
const productSource = readSource("src/editor/product/FairyGuiEditorProduct.ts");
const shellSource = readSource("src/editor/EditorShell.ts");
const shellModuleHostSource = readSource("src/editor/workbench/EditorShellModuleHost.ts");
const shellChromeModuleSource = readSource("src/editor/modules/ShellChromeModule.ts");
const projectSessionModuleSource = readSource("src/editor/modules/ProjectSessionModule.ts");
const authoringPreviewModuleSource = readSource("src/editor/modules/AuthoringPreviewModule.ts");
const documentAuthoringModuleSource = readSource("src/editor/modules/DocumentAuthoringModule.ts");
const workspaceLifecycleModuleSource = readSource("src/editor/modules/WorkspaceLifecycleModule.ts");
const inspectorModuleSource = readSource("src/editor/modules/InspectorModule.ts");
const projectExplorerModuleSource = readSource("src/editor/modules/ProjectExplorerModule.ts");
const authoringDialogsModuleSource = readSource("src/editor/modules/AuthoringDialogsModule.ts");
const displayListAuthoringModuleSource = readSource("src/editor/modules/DisplayListAuthoringModule.ts");
const timelineModuleSource = readSource("src/editor/modules/TimelineModule.ts");
const resourceAuthoringModuleSource = readSource("src/editor/modules/ResourceAuthoringModule.ts");
const resourceAuthoringControllerSource = readSource("src/editor/ui/ResourceAuthoringController.ts");
const projectTransferModuleSource = readSource("src/editor/modules/ProjectTransferModules.ts");
const browserDownloadSource = readSource("src/editor/services/BrowserDownload.ts");
const browserPluginsModuleSource = readSource("src/editor/modules/BrowserPluginsModule.ts");
const resourceHealthModuleSource = readSource("src/editor/modules/ResourceHealthModule.ts");
const editorDialogsSource = readSource("src/editor/dialogs/EditorDialogs.ts");
assert(mainSource.includes("createFairyGuiEditorWorkbench(mainView)"));
assert(mainSource.includes("workbench.start()"));
assert(coreProductSource.includes("export function createEditorShellModule()"));
assert(coreProductSource.includes("export function createFairyGuiEditorCoreModules()"));
assert(!coreProductSource.includes("ProjectTransferModules"));
assert(!coreProductSource.includes("BrowserPluginsModule"));
assert(!coreProductSource.includes("ResourceHealthModule"));
assert(!coreProductSource.includes("createFairyPackageExportModule"));
assert(!coreProductSource.includes("createWorkspaceExportModule"));
assert(!coreProductSource.includes("createRuntimePublishModule"));
assert(productSource.includes("createFairyPackageImportModule()"));
assert(productSource.includes("createFairyPackageExportModule()"));
assert(productSource.includes("createWorkspaceExportModule()"));
assert(productSource.includes("createWorkspaceImportModule()"));
assert(productSource.includes("createRuntimePublishModule()"));
assert(productSource.includes("createBrowserPluginsModule()"));
assert(productSource.includes("createResourceHealthModule()"));
assert(coreProductSource.includes([
    "return [",
    "        createShellChromeModule(),",
    "        createProjectSessionModule(),",
    "        createAuthoringPreviewModule(),",
    "        createDocumentAuthoringModule(),",
    "        createWorkspaceLifecycleModule(),",
    "        createProjectExplorerModule(),",
    "        createInspectorModule(),",
    "        createAuthoringDialogsModule(),",
    "        createDisplayListAuthoringModule(),",
    "        createTimelineModule(),",
    "        createResourceAuthoringModule(),",
    "        createEditorShellModule(),",
].join("\n")));
assert(productSource.includes([
    "return [",
    "        ...createFairyGuiEditorCoreModules(),",
    "        createFairyPackageImportModule(),",
    "        createFairyPackageExportModule(),",
    "        createWorkspaceImportModule(),",
    "        createWorkspaceExportModule(),",
    "        createRuntimePublishModule(),",
    "        createBrowserPluginsModule(),",
    "        createResourceHealthModule(),",
].join("\n")));
assert(shellChromeModuleSource.includes("getToolMenuContributions()"));
assert(shellChromeModuleSource.includes("getToolMenuProviders()"));
assert(shellChromeModuleSource.includes("registerActions(ids: EditorActionId[]"));
assert(!shellSource.includes("showResourceHealthDialog as openResourceHealthDialog"));
assert(!shellSource.includes("new BrowserPluginHost()"));
assert(!shellSource.includes("createModuleHost()"));
assert(!shellSource.includes("createBrowserPluginModuleContext"));
assert(!shellSource.includes("createResourceHealthDialogContext"));
assert(!productSource.includes("EDITOR_SHELL_MODULE_HOST_SERVICE"));
assert(!shellModuleHostSource.includes("EditorShellModuleHost"));
assert(!shellSource.includes("new BrowserProjectStorage("));
assert(!shellSource.includes("new BrowserLiveSessionBridge("));
assert(!shellSource.includes("new EditorCommandAdapter("));
assert(shellChromeModuleSource.includes("new EditorShellChrome(context.host.mainView)"));
assert(projectSessionModuleSource.includes("new EditorProjectSession()"));
assert(projectSessionModuleSource.includes("runExclusive<T>"));
assert(projectSessionModuleSource.includes("hotReloadable: false"));
assert(authoringPreviewModuleSource.includes("new AuthoringRuntimePackageLoader("));
assert(authoringPreviewModuleSource.includes("new RuntimePreviewController("));
assert(authoringPreviewModuleSource.includes("runtimeBundleRevision"));
assert(authoringPreviewModuleSource.includes("context.provideService(AUTHORING_PREVIEW_SERVICE, preview)"));
assert(authoringPreviewModuleSource.includes("return () => preview.dispose()"));
assert(authoringPreviewModuleSource.includes("hotReloadable: false"));
assert(!shellSource.includes("new DocumentWorkspaceController("));
assert(!shellSource.includes("new ActiveDocumentController("));
assert(!shellSource.includes("createAuthoringPreview("));
assert(!documentAuthoringModuleSource.includes("new AuthoringRuntimePackageLoader("));
assert(!documentAuthoringModuleSource.includes("new RuntimePreviewController("));
assert(!documentAuthoringModuleSource.includes("this.preview.dispose()"));
assert(documentAuthoringModuleSource.includes("new DocumentWorkspaceController("));
assert(documentAuthoringModuleSource.includes("new ActiveDocumentController("));
assert(documentAuthoringModuleSource.includes("authoringPreview.bind({"));
assert(documentAuthoringModuleSource.includes("AUTHORING_PREVIEW_SERVICE"));
assert(documentAuthoringModuleSource.includes("const document = new EditorDocumentAuthoring("));
assert(documentAuthoringModuleSource.includes("hotReloadable: false"));
assert(workspaceLifecycleModuleSource.includes("context.provideService(WORKSPACE_LIFECYCLE_SERVICE, lifecycle)"));
assert(workspaceLifecycleModuleSource.includes("hotReloadable: false"));
assert(workspaceLifecycleModuleSource.includes('chrome.registerActions(["toolbar:save", "save"]'));
assert(coreProductSource.includes("context.requireService<EditorWorkspaceLifecycle>(WORKSPACE_LIFECYCLE_SERVICE)"));
assert(!shellSource.includes('register(["toolbar:save", "save"]'));
for (const method of [
    "initializeProjectSnapshotNow",
    "saveBrowserWorkspace",
    "switchBrowserWorkspace",
    "closeBrowserWorkspace",
    "applyProjectImportNow",
]) assert(!shellSource.includes(method), `EditorShell still owns workspace lifecycle: ${method}`);
assert(!shellSource.includes("new InspectorController("));
assert(inspectorModuleSource.includes("new EditorInspector("));
assert(inspectorModuleSource.includes("hotReloadable: false"));
assert(!shellSource.includes("new ResourcePreviewController("));
assert(!shellSource.includes("new ProjectTreeInteractionController("));
assert(!shellSource.includes("new LibraryController("));
assert(projectExplorerModuleSource.includes("new ResourcePreviewController("));
assert(projectExplorerModuleSource.includes("new ProjectTreeInteractionController("));
assert(projectExplorerModuleSource.includes("new LibraryController("));
assert(projectExplorerModuleSource.includes("hotReloadable: false"));
assert(projectExplorerModuleSource.includes("this.viewUnbinders.splice(0).reverse()"));
assert(projectExplorerModuleSource.includes("} catch (error) {"));
assert(projectExplorerModuleSource.includes("this.dispose();"));
assert(shellSource.includes("this.unbindProjectExplorer();"));
assert(projectExplorerModuleSource.includes("bindDisplayListActions(actions: ProjectExplorerDisplayListActions)"));
assert(displayListAuthoringModuleSource.includes("context.provideService(DISPLAY_LIST_AUTHORING_SERVICE, displayList)"));
assert(displayListAuthoringModuleSource.includes("context.onDeactivate(() => displayList.dispose())"));
assert(displayListAuthoringModuleSource.indexOf("context.onDeactivate(() => displayList.dispose())")
    < displayListAuthoringModuleSource.indexOf("displayList.activate();"));
assert(displayListAuthoringModuleSource.includes("hotReloadable: false"));
assert(displayListAuthoringModuleSource.includes("this.viewUnbinders.splice(0).reverse()"));
assert(displayListAuthoringModuleSource.includes("await Promise.allSettled([...this.inFlight])"));
assert(displayListAuthoringModuleSource.includes("this.unbindSnapshotReset = this.session.onDidResetSnapshot"));
assert(displayListAuthoringModuleSource.includes('chrome.registerActions(["cut"]'));
assert(displayListAuthoringModuleSource.includes('chrome.registerActions(["copy"]'));
assert(displayListAuthoringModuleSource.includes('chrome.registerActions(["paste"]'));
assert(!shellSource.includes("private displayNodeClipboard"));
assert(!shellSource.includes("private customArrangePanel"));
assert(!shellSource.includes("private async applyHierarchyDrop("));
assert(!shellSource.includes("private async applyLibraryDrop("));
assert(!shellSource.includes("private showHierarchyRenameDialog("));
assert(shellSource.includes("this.displayListAuthoring.duplicateSelectedDisplayNodes()"));
assert(shellSource.includes("this.displayListAuthoring.deleteSelectedDisplayNodes()"));
assert(!shellSource.includes("new AuthoringDialogController("));
assert(authoringDialogsModuleSource.includes("new AuthoringDialogController("));
assert(!shellSource.includes("new ControllerTimelineAuthoringController("));
assert(timelineModuleSource.includes("new ControllerTimelineAuthoringController("));
assert(!shellSource.includes("new ResourceAuthoringController("));
assert(resourceAuthoringModuleSource.includes("new ResourceAuthoringController("));
assert(resourceAuthoringModuleSource.includes("hotReloadable: false"));
assert(!resourceAuthoringControllerSource.includes('from "../services/FairyPackageTransfer"'));
assert(!shellSource.includes('from "./modules/ProjectTransferModules"'));
assert(!authoringDialogsModuleSource.includes('from "./ProjectTransferModules"'));
assert(browserDownloadSource.includes("URL.createObjectURL(blob)"));
assert(!shellSource.includes("exportBrowserWorkspaceZip"));
assert(!shellSource.includes("new ProjectImportDialog("));
assert(!shellSource.includes("applyProjectImportNow"));
assert(!shellSource.includes("publishBrowserRuntimeBundle"));
assert(projectTransferModuleSource.includes("createWorkspaceExportModule"));
assert(projectTransferModuleSource.includes("createWorkspaceImportModule"));
assert(projectTransferModuleSource.includes("createRuntimePublishModule"));
assert(projectTransferModuleSource.includes("createFairyPackageImportModule"));
assert(projectTransferModuleSource.includes("createFairyPackageExportModule"));
assert(projectTransferModuleSource.includes('id: "fairygui.fairy-package-import"'));
assert(projectTransferModuleSource.includes('id: "fairygui.fairy-package-export"'));
assert(projectTransferModuleSource.includes("hotReloadable: false"));
assert(projectTransferModuleSource.includes('["resource:importFairyPackage"]'));
assert(projectTransferModuleSource.includes('["resource:exportFairyPackageResources"]'));
assert(projectTransferModuleSource.includes("context.onDeactivate(() => transfer.dispose())"));
assert(projectTransferModuleSource.includes("publishRuntimeBundle(snapshot"));
assert(projectTransferModuleSource.includes("new ProjectImportDialog("));
assert(projectTransferModuleSource.includes("workspace.importWorkspace(picked, label,"));
assert(projectTransferModuleSource.includes("pickDirectory: () => workspace.pickDirectoryProject()"));
assert(projectTransferModuleSource.includes("pickZip: () => workspace.pickZipProject()"));
assert(projectTransferModuleSource.includes("workspace.importProjectFromUrl(rawUrl"));
assert(projectTransferModuleSource.includes("workspace.invalidateRuntime(true)"));
assert(projectTransferModuleSource.includes('["toolbar:exportWorkspace"]'));
assert(projectTransferModuleSource.includes("await inFlight"));
assert(browserPluginsModuleSource.includes("new BrowserPluginHost()"));
assert(browserPluginsModuleSource.includes("chrome.registerToolMenuProvider"));
assert(browserPluginsModuleSource.includes("session.runExclusive"));
assert(browserPluginsModuleSource.includes("Promise.allSettled([...inFlight])"));
assert(browserPluginsModuleSource.includes("pluginHost.dispose()"));
assert(browserPluginsModuleSource.includes('ui.setDebugAttribute("data-fairy-editor-plugin-host", "detached")'));
assert(resourceHealthModuleSource.includes("chrome.registerToolMenuContribution"));
assert(resourceHealthModuleSource.includes("resourceAuthoring.selectLibraryResource"));
assert(resourceHealthModuleSource.includes("resourceAuthoring.repairResourceHealthIssue"));
assert(resourceHealthModuleSource.includes('["desktopResourceHealthDialog", "resourceHealthRepairDialog"]'));
assert(resourceHealthModuleSource.includes("dialog.dispose()"));
assert(editorDialogsSource.includes("options.setActiveDialog(dialog)"));
assert(
    shellSource.includes('this.startScene.getChild("n4").visible = this.chrome.hasAction("workspace:importProject")')
        && shellSource.includes('this.startScene.getChild("n5").visible = this.chrome.hasAction("workspace:importProjectDirectory")'),
    "StartScene import links must reflect workspace-import module availability in trimmed products.",
);

// Real trimmed product composition & runtime hot-attach/reload/detach verification
const [
    productModule,
    transferModules,
    browserPluginsModule,
    resourceHealthModule,
    shellChromeModule,
    projectSessionModule,
    documentAuthoringModule,
    workspaceLifecycleModule,
    projectExplorerModule,
    authoringDialogsModule,
    resourceAuthoringModule,
] = await Promise.all([
    importTypeScriptModule("src/editor/product/FairyGuiEditorProduct.ts"),
    importTypeScriptModule("src/editor/modules/ProjectTransferModules.ts"),
    importTypeScriptModule("src/editor/modules/BrowserPluginsModule.ts"),
    importTypeScriptModule("src/editor/modules/ResourceHealthModule.ts"),
    importTypeScriptModule("src/editor/modules/ShellChromeModule.ts"),
    importTypeScriptModule("src/editor/modules/ProjectSessionModule.ts"),
    importTypeScriptModule("src/editor/modules/DocumentAuthoringModule.ts"),
    importTypeScriptModule("src/editor/modules/WorkspaceLifecycleModule.ts"),
    importTypeScriptModule("src/editor/modules/ProjectExplorerModule.ts"),
    importTypeScriptModule("src/editor/modules/AuthoringDialogsModule.ts"),
    importTypeScriptModule("src/editor/modules/ResourceAuthoringModule.ts"),
]);

const coreModulesList = productModule.createFairyGuiEditorCoreModules();
const trimmedModulesList = productModule.createFairyGuiEditorTrimmedModules();
const fullModulesList = productModule.createFairyGuiEditorProductModules();
const customModulesList = productModule.createFairyGuiEditorProductModulesForFeatures({
    browserPlugins: true,
    resourceHealth: true,
});
assert.equal(coreModulesList.length, 12, "Core product must contain exactly 12 modules.");
assert(coreModulesList.every((module) => module.hotReloadable === false), "Core modules must be workbench-bound.");
assert.equal(fullModulesList.length, 19, "Full product must contain 12 core + 7 optional modules.");
assert.equal(new Set(fullModulesList.map((module) => module.id)).size, 19, "Product module ids must be unique.");
assert.deepEqual(
    trimmedModulesList.slice(coreModulesList.length).map((module) => module.id),
    ["fairygui.workspace-import", "fairygui.runtime-publish"],
    "Trimmed product preset must include only workspace-import and runtime-publish optional capabilities.",
);
assert.deepEqual(
    customModulesList.slice(coreModulesList.length).map((module) => module.id),
    ["fairygui.browser-plugins", "fairygui.resource-health"],
    "Feature-based product composer must include only requested optional modules.",
);

// Boot a real trimmed workbench against minimal mock core services and exercise live attach/reload/detach/dispose.
const originalLocalStorage = globalThis.localStorage;
try {
    const storageMap = new Map();
    globalThis.localStorage = {
        getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, value) => storageMap.set(key, String(value)),
        removeItem: (key) => storageMap.delete(key),
    };
    const toolbarButtons = new Map(
        ["tbImport", "tbSaveAll", "tbPublish", "tbPublishSettings"].map((name) => [name, { name, visible: false }]),
    );
    const registeredActions = new Map();
    const toolMenuContributions = new Map();
    const toolMenuProviders = new Set();
    const layoutParticipants = new Set();
    const debugAttributes = new Map();
    const mockChrome = {
        mainView: { getController: () => ({ selectedIndex: 0 }) },
        startScene: { visible: false },
        toolbar: {
            getChild: (name) => toolbarButtons.get(name) || { name, visible: true, asComboBox: { value: "" } },
        },
        registerActions(ids, handler) {
            for (const id of ids) {
                if (registeredActions.has(id)) throw new Error(`Duplicate action ${id}`);
                registeredActions.set(id, handler);
            }
            return () => {
                for (const id of ids) {
                    if (registeredActions.get(id) === handler) registeredActions.delete(id);
                }
            };
        },
        hasAction: (id) => registeredActions.has(id),
        registerLayoutParticipant(participant) {
            layoutParticipants.add(participant);
            return () => layoutParticipants.delete(participant);
        },
        registerToolMenuContribution(contribution) {
            if (toolMenuContributions.has(contribution.id)) throw new Error(`Duplicate contribution ${contribution.id}`);
            toolMenuContributions.set(contribution.id, contribution);
            return () => {
                if (toolMenuContributions.get(contribution.id) === contribution) {
                    toolMenuContributions.delete(contribution.id);
                }
            };
        },
        registerToolMenuProvider(provider) {
            toolMenuProviders.add(provider);
            return () => toolMenuProviders.delete(provider);
        },
        requestLayout() {},
        setStatus() {},
        setDebugAttribute(name, value) { debugAttributes.set(name, value); },
    };
    const mockSession = {
        snapshot: null,
        projectStorage: { getWorkspaceName: () => "trimmed-test-workspace" },
        liveSessionBridge: {
            captureSessionIdentity: () => null,
            isSessionIdentityCurrent: () => true,
            getWorkingProject: () => null,
        },
        commandAdapter: { isLiveSessionAligned: () => true, getSessionState: () => ({ dirty: false }) },
        workspaceLifecycle: { registry: { entries: [] } },
        runExclusive: (task) => Promise.resolve().then(task),
        getModifiedPackageIds: () => [],
        markPackagesPublished() {},
    };
    const mockDocument = {
        activeDocument: { getPackage: () => null },
        preview: { requiresRuntimePublish: () => false },
        getSelectedNodeSelector: () => null,
        getSelectedNode: () => null,
        refreshPreview() {},
    };
    const mockWorkspace = {
        importWorkspace: async () => true,
        pickDirectoryProject: async () => { throw new Error("unused"); },
        pickZipProject: async () => { throw new Error("unused"); },
        invalidateRuntime() {},
    };
    const mockProjectExplorer = {
        libraryPackageId: "",
        selectedLibraryResourceSelectors: [],
    };
    const mockDialogs = {
        controller: {
            getActiveDialog: () => null,
            setActiveDialog() {},
            requestTextInput: async () => null,
            showConfirmation() {},
        },
    };
    const mockResourceAuthoring = {
        controller: {
            getSelectedResourceSelectors: () => [],
            getLibraryPackageId: () => "",
            selectLibraryResource() {},
            repairResourceHealthIssue() {},
        },
    };

    const trimmedWorkbench = new EditorWorkbench({ product: "trimmed-runtime-verification" });
    trimmedWorkbench.install([
        {
            id: "test.mock-core-services",
            hotReloadable: false,
            activate(context) {
                context.provideService(shellChromeModule.SHELL_CHROME_SERVICE, mockChrome);
                context.provideService(projectSessionModule.PROJECT_SESSION_SERVICE, mockSession);
                context.provideService(documentAuthoringModule.DOCUMENT_AUTHORING_SERVICE, mockDocument);
                context.provideService(workspaceLifecycleModule.WORKSPACE_LIFECYCLE_SERVICE, mockWorkspace);
                context.provideService(projectExplorerModule.PROJECT_EXPLORER_SERVICE, mockProjectExplorer);
                context.provideService(authoringDialogsModule.AUTHORING_DIALOGS_SERVICE, mockDialogs);
                context.provideService(resourceAuthoringModule.RESOURCE_AUTHORING_SERVICE, mockResourceAuthoring);
            },
        },
        transferModules.createWorkspaceImportModule(),
        transferModules.createRuntimePublishModule(),
    ]);
    await trimmedWorkbench.start();
    assert.equal(toolbarButtons.get("tbImport").visible, true);
    assert.equal(toolbarButtons.get("tbPublish").visible, true);
    assert.equal(toolbarButtons.get("tbPublishSettings").visible, true);
    assert.equal(toolbarButtons.get("tbSaveAll").visible, false, "Omitted workspace-export must keep tbSaveAll hidden.");
    assert.equal(mockChrome.hasAction("workspace:importProject"), true);
    assert.equal(mockChrome.hasAction("toolbar:publish"), true);
    assert.equal(mockChrome.hasAction("toolbar:exportWorkspace"), false);
    assert.equal(toolMenuContributions.size, 0, "Trimmed preset must not register omitted tool menu entries.");

    // Hot-attach, hot-reload, and hot-detach optional leaf modules cleanly.
    await trimmedWorkbench.attach(transferModules.createWorkspaceExportModule());
    assert.equal(toolbarButtons.get("tbSaveAll").visible, true);
    assert.equal(mockChrome.hasAction("toolbar:exportWorkspace"), true);
    await trimmedWorkbench.reload("fairygui.workspace-export");
    assert.equal(toolbarButtons.get("tbSaveAll").visible, true);
    assert.equal(mockChrome.hasAction("toolbar:exportWorkspace"), true);
    await trimmedWorkbench.detach("fairygui.workspace-export");
    assert.equal(toolbarButtons.get("tbSaveAll").visible, false);
    assert.equal(mockChrome.hasAction("toolbar:exportWorkspace"), false);

    await trimmedWorkbench.attach(resourceHealthModule.createResourceHealthModule());
    await trimmedWorkbench.attach(browserPluginsModule.createBrowserPluginsModule());
    await trimmedWorkbench.attach(transferModules.createFairyPackageExportModule());
    assert.equal(toolMenuContributions.size, 3);
    assert.equal(toolMenuContributions.has("fairygui.craft-lint"), true);
    assert.equal(toolMenuProviders.size, 1);
    assert.equal(mockChrome.hasAction("resource:exportFairyPackage"), true);
    assert.equal(debugAttributes.get("data-fairy-editor-plugin-host"), "ready");

    await trimmedWorkbench.detach("fairygui.browser-plugins");
    assert.equal(debugAttributes.get("data-fairy-editor-plugin-host"), "detached");
    assert.equal(toolMenuProviders.size, 0);
    await trimmedWorkbench.detach("fairygui.resource-health");
    assert.equal(toolMenuContributions.size, 0);
    await trimmedWorkbench.detach("fairygui.fairy-package-export");
    assert.equal(mockChrome.hasAction("resource:exportFairyPackage"), false);

    // Core provider cannot be unplugged while consumers remain active.
    await assert.rejects(
        trimmedWorkbench.deactivate("test.mock-core-services"),
        /bound to the workbench lifecycle/,
    );

    await trimmedWorkbench.dispose();
    assert.equal(toolbarButtons.get("tbImport").visible, false);
    assert.equal(toolbarButtons.get("tbPublish").visible, false);
    assert.equal(toolbarButtons.get("tbPublishSettings").visible, false);
    assert.equal(registeredActions.size, 0, "Workbench disposal must unregister every optional action.");
    assert.equal(layoutParticipants.size, 0, "Workbench disposal must release layout participants.");
} finally {
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
}

console.log(JSON.stringify({
    ok: true,
    modules: workbench.list().length,
    consumerActivations: consumerActivation,
    dynamicCleanup,
    rollbackVerified: true,
    cleanupFailureReported: true,
    productWiringVerified: true,
    trimmedProductVerified: true,
}));
