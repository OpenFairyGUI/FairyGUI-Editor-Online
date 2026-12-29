import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const root = process.cwd();

function readSource(relativePath) {
    return readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/g, "\n");
}

const editorShellSource = readSource("src/editor/EditorShell.ts");
const editorShellConfig = readSource("src/editor/EditorShellConfig.ts");
const desktopLayoutControllerSource = readSource("src/editor/ui/DesktopLayoutController.ts");
const editorUiExtensions = readSource("src/editor/ui/EditorUiExtensions.ts");
const browserPluginDialogSource = readSource("src/editor/dialogs/BrowserPluginDialog.ts");
const browserPluginsModuleSource = readSource("src/editor/modules/BrowserPluginsModule.ts");
const browserWorkspaceDialogSource = readSource("src/editor/dialogs/BrowserWorkspaceDialog.ts");
const projectImportDialogSource = readSource("src/editor/dialogs/ProjectImportDialog.ts");
const projectSettingsEditorSource = readSource("src/editor/dialogs/ProjectSettingsEditor.ts");
const resourceHealthDialogSource = readSource("src/editor/dialogs/ResourceHealthDialog.ts");
const resourceHealthModuleSource = readSource("src/editor/modules/ResourceHealthModule.ts");
const projectSessionModuleSource = readSource("src/editor/modules/ProjectSessionModule.ts");
const shellChromeModuleSource = readSource("src/editor/modules/ShellChromeModule.ts");
const authoringPreviewModuleSource = readSource("src/editor/modules/AuthoringPreviewModule.ts");
const documentAuthoringModuleSource = readSource("src/editor/modules/DocumentAuthoringModule.ts");
const workspaceLifecycleModuleSource = readSource("src/editor/modules/WorkspaceLifecycleModule.ts");
const inspectorModuleSource = readSource("src/editor/modules/InspectorModule.ts");
const projectExplorerModuleSource = readSource("src/editor/modules/ProjectExplorerModule.ts");
const authoringDialogsModuleSource = readSource("src/editor/modules/AuthoringDialogsModule.ts");
const displayListAuthoringModuleSource = readSource("src/editor/modules/DisplayListAuthoringModule.ts");
const timelineModuleSource = readSource("src/editor/modules/TimelineModule.ts");
const resourceAuthoringModuleSource = readSource("src/editor/modules/ResourceAuthoringModule.ts");
const projectTransferModuleSource = readSource("src/editor/modules/ProjectTransferModules.ts");
const editorMenuControllerSource = readSource("src/editor/ui/EditorMenuController.ts");
const editorFormControlsSource = readSource("src/editor/ui/EditorFormControls.ts");
const controllerEditorsSource = readSource("src/editor/dialogs/ControllerEditors.ts");
const controllerTimelineSource = readSource("src/editor/ui/ControllerTimelineAuthoringController.ts");
const resourceAuthoringControllerSource = readSource("src/editor/ui/ResourceAuthoringController.ts");
const publishedTestControllerSource = readSource("src/editor/runtime/PublishedTestController.ts");
const publishedTestRootSource = readSource("src/editor/runtime/PublishedTestRoot.ts");
const projectTreeInteractionSource = readSource("src/editor/ui/ProjectTreeInteractionController.ts");
const resourcePreviewSource = readSource("src/editor/ui/ResourcePreviewController.ts");
const resourceEditorsSource = [
    "ResourceEditors",
    "ResourceEditorShared",
    "ImageResourceEditor",
    "FontAndSkeletonResourceEditors",
    "MovieClipResourceEditor",
].map((name) => readSource(`src/editor/dialogs/${name}.ts`)).join("\n");
const publishSettingsEditorSource = readSource("src/editor/dialogs/PublishSettingsEditor.ts");
const componentInstanceEditorSource = readSource("src/editor/dialogs/ComponentInstancePropertyEditors.ts");
const componentPropertyEditorSource = readSource("src/editor/dialogs/ComponentPropertyEditors.ts");
const listPropertyEditorSource = readSource("src/editor/dialogs/ListPropertyEditors.ts");
const textGraphPropertyEditorSource = readSource("src/editor/dialogs/TextGraphPropertyEditors.ts");
const editorCommandSource = readSource("src/editor/model/EditorCommand.ts");
const editorShell = [
    editorShellSource,
    editorShellConfig,
    readSource("src/editor/dialogs/ComponentInstancePropertyEditors.ts"),
    readSource("src/editor/dialogs/ComponentPropertyEditors.ts"),
    readSource("src/editor/dialogs/CommonDisplayPropertyEditors.ts"),
    readSource("src/editor/dialogs/ComponentTemplateEditors.ts"),
    browserWorkspaceDialogSource,
    browserPluginDialogSource,
    browserPluginsModuleSource,
    readSource("src/editor/dialogs/ControllerEditors.ts"),
    readSource("src/editor/dialogs/ListPropertyEditors.ts"),
    readSource("src/editor/dialogs/LoaderPropertyEditors.ts"),
    readSource("src/editor/dialogs/EditorDialogs.ts"),
    readSource("src/editor/dialogs/PreferencesDialog.ts"),
    readSource("src/editor/dialogs/ProjectSettingsEditor.ts"),
    projectImportDialogSource,
    readSource("src/editor/dialogs/RelationGearEditors.ts"),
    readSource("src/editor/dialogs/ReplaceObjectDialog.ts"),
    resourceEditorsSource,
    resourceHealthDialogSource,
    resourceHealthModuleSource,
    projectSessionModuleSource,
    shellChromeModuleSource,
    authoringPreviewModuleSource,
    documentAuthoringModuleSource,
    workspaceLifecycleModuleSource,
    inspectorModuleSource,
    projectExplorerModuleSource,
    authoringDialogsModuleSource,
    displayListAuthoringModuleSource,
    timelineModuleSource,
    resourceAuthoringModuleSource,
    projectTransferModuleSource,
    readSource("src/editor/dialogs/TextGraphPropertyEditors.ts"),
    readSource("src/editor/dialogs/TimelineItemEditor.ts"),
    readSource("src/editor/ui/EditorFormControls.ts"),
    readSource("src/editor/ui/ActiveDocumentController.ts"),
    readSource("src/editor/ui/AuthoringDialogController.ts"),
    readSource("src/editor/ui/ControllerTimelineAuthoringController.ts"),
    desktopLayoutControllerSource,
    readSource("src/editor/ui/DocumentWorkspaceController.ts"),
    readSource("src/editor/ui/InspectorCommandPanel.ts"),
    readSource("src/editor/ui/InspectorController.ts"),
    readSource("src/editor/ui/InspectorPresentation.ts"),
    readSource("src/editor/ui/LibraryController.ts"),
    editorMenuControllerSource,
    editorUiExtensions,
    readSource("src/editor/ui/ProjectTreeInteractionController.ts"),
    resourcePreviewSource,
    resourceAuthoringControllerSource,
    readSource("src/editor/ui/TimelinePanelController.ts"),
    publishedTestControllerSource,
    publishedTestRootSource,
    readSource("src/editor/runtime/WorkspaceLifecycleController.ts"),
].join("\n");
const mainSource = readSource("src/Main.ts");
const inspectorCommandPanel = readSource("src/editor/ui/InspectorCommandPanel.ts");
const timelinePanelSource = readSource("src/editor/ui/TimelinePanelController.ts");
const activeDocumentControllerSource = readSource("src/editor/ui/ActiveDocumentController.ts");
const libraryControllerSource = readSource("src/editor/ui/LibraryController.ts");
const timelinePathEditor = readSource("src/editor/dialogs/TimelinePathEditor.ts");
const timelinePathData = readSource("src/editor/model/TimelinePathData.ts");
const runtimePreview = readSource("src/editor/runtime/RuntimePreviewController.ts");
const desktopCanvasInteraction = readSource("src/editor/runtime/DesktopCanvasInteraction.ts");
const desktopHierarchyInteraction = readSource("src/editor/runtime/DesktopHierarchyInteraction.ts");
const desktopDocumentTabs = readSource("src/editor/runtime/DesktopDocumentTabs.ts");
const authoringTransactions = [
    "AuthoringTransactionTypes",
    "AuthoringTransactionSupport",
    "PackageComponentTransactions",
    "ResourceTransactions",
    "MovieClipTransactions",
    "MovieClipJtaCodec",
    "DisplayListReaders",
    "DisplayListTransactions",
    "ControllerTransactions",
    "TransitionTransactions",
    "GearTransactions",
].map((name) => readSource(`src/editor/commands/${name}.ts`)).join("\n");
const browserProjectImport = readSource("src/editor/services/BrowserProjectImport.ts");
const browserProjectStorage = readSource("src/editor/services/BrowserProjectStorage.ts");
const browserSaveCoordinator = readSource("src/editor/services/BrowserSaveCoordinator.ts");
const browserWorkspaceRegistrySource = readSource("src/editor/runtime/BrowserWorkspaceRegistry.ts");
const workspaceLifecycleControllerSource = readSource("src/editor/runtime/WorkspaceLifecycleController.ts");
const directoryWritebackPolicy = readSource("src/editor/services/DirectoryWritebackPolicy.ts");
const browserPluginHostSource = readSource("src/editor/runtime/BrowserPluginHost.ts");
const phase6Adapter = readSource("src/editor/commands/EditorCommandAdapter.ts");
const phase7Bridge = [
    readSource("src/editor/services/BrowserLiveSessionBridge.ts"),
    readSource("src/editor/services/BrowserSaveTargetVerifier.ts"),
].join("\n");
const phase7Prepare = readSource("scripts/prepare-browser-runtime.mjs");
const previewProjection = readSource("src/editor/runtime/AuthoringPreviewProjection.ts");
assert(editorUiExtensions.includes("export class EditorTooltipsWin extends fgui.GLabel"));
assert(editorUiExtensions.includes('setExtension("ui://Basic/TooltipsWin", EditorTooltipsWin)'));
for (const phrase of [
    "graph-backed",
    "public addComponent transaction",
    "Transaction unavailable:",
    "create one transaction",
    "OpenFairyGUI no longer stores",
    "not part of the OpenFairyGUI",
    "OpenFairyGUI does not expose",
    "no persistent OpenFairyGUI",
    "synchronized UAM snapshot",
]) {
    assert(!`${editorShell}\n${timelinePathEditor}\n${previewProjection}`.includes(phrase), `Product UI contains research wording: ${phrase}`);
}
assert(
    editorShell.includes("https://github.com/OpenFairyGUI/FairyGUI-Editor-Online")
        && editorShell.includes("https://fairygui.com/")
        && editorShell.includes("Laya.Event.LINK, this, this.onAboutDialogLink")
        && editorShell.includes('window.open(url, "_blank")'),
    "About dialog must expose the editor repository and FairyGUI website as external links.",
);
const publishedTestViewport = await importTypeScriptModule("src/editor/runtime/PublishedTestViewport.ts");
const inspectorPresentation = await importTypeScriptModule("src/editor/ui/InspectorPresentation.ts");
const projectSettingsEditor = await importTypeScriptModule("src/editor/dialogs/ProjectSettingsEditor.ts");
const browserLanguageFiles = await importTypeScriptModule("src/editor/services/BrowserLanguageFiles.ts");
const resourceHealthAudit = await importTypeScriptModule("src/editor/runtime/ResourceHealthAudit.ts");
const editorPreferences = await importTypeScriptModule("src/editor/runtime/EditorPreferences.ts");
const browserWorkspaceRegistry = await importTypeScriptModule("src/editor/runtime/BrowserWorkspaceRegistry.ts");
const browserWorkspaceDiagnostics = await importTypeScriptModule("src/editor/services/BrowserWorkspaceDiagnostics.ts");
const browserPluginHost = await importTypeScriptModule("src/editor/runtime/BrowserPluginHost.ts");
const projectImportDialog = await importTypeScriptModule("src/editor/dialogs/ProjectImportDialog.ts");
const resourcePreview = await importTypeScriptModule("src/editor/ui/ResourcePreviewController.ts");
const resourceEditors = await importTypeScriptModule("src/editor/dialogs/ResourceEditors.ts");
const fairyGuiColor = await importTypeScriptModule("src/editor/runtime/FairyGuiColor.ts");

assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#ff9f9f9f"), "#9f9f9f");
assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#ff006699"), "#006699");
assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#ff333333"), "#333333");
assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#00ff6600"), "#ff660000");
assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#49959595"), "#95959549");
assert.equal(fairyGuiColor.fairyGuiColorToRuntimeColor("#112233"), "#112233");
assert.equal(fairyGuiColor.fairyGuiColorToRgbHex("#ff9f9f9f"), "#9f9f9f");
assert.equal(fairyGuiColor.fairyGuiColorToRgbHex("#00ff6600"), "#ff6600");
assert.equal(fairyGuiColor.replaceFairyGuiColorRgb("#80112233", "#aabbcc"), "#80aabbcc");
assert.equal(fairyGuiColor.replaceFairyGuiColorRgb("#112233", "#aabbcc"), "#aabbcc");
assert.equal(fairyGuiColor.replaceFairyGuiColorRgb("#80112233", "#ff445566"), "#ff445566");

assert.equal(projectImportDialog.formatFileSize(1000), "1000 B");
assert.equal(projectImportDialog.formatFileSize(1536), "1.5 KB");
assert.equal(projectImportDialog.formatFileSize(1572864), "1.5 MB");
assert.equal(resourcePreview.detectImageMimeType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47), ""), "image/png");
assert.equal(resourcePreview.detectImageMimeType(Uint8Array.of(), "font.svg"), "image/svg+xml");
assert.equal(resourcePreview.detectSoundMimeType(Uint8Array.of(0x4f, 0x67, 0x67, 0x53), ""), "audio/ogg");
assert.equal(resourcePreview.detectSoundMimeType(Uint8Array.of(), "voice.mp3"), "audio/mpeg");
assert(resourcePreviewSource.includes("showComponent("));
assert(resourcePreviewSource.includes("this.componentPreview?.dispose()"));
assert(resourcePreviewSource.includes('menu.addItem("组件缩略图"'));
assert(runtimePreview.includes("async createLibraryComponentPreview("));
assert(
    (resourceEditorsSource.match(/(?:addDialogBackground\(content\)|prepareFixedConfirmDialog\()/g) || []).length >= 5,
    "Resource editor dialogs must configure fixed dialog framing and backgrounds.",
);
assert(resourceAuthoringControllerSource.includes('"CreateFontDialog"'));
assert(resourceAuthoringControllerSource.includes('"CreateMovieClipDialog"'));
assert(resourceAuthoringControllerSource.includes('textureSetMode: content.getChild("cb3")'));
assert(publishSettingsEditorSource.includes("pendingResourceAtlasModes"));
assert(publishSettingsEditorSource.includes("prepareSetImageResourceProps"));
assert(publishSettingsEditorSource.includes("prepareSetMovieClipResourceProps"));
assert(resourceEditorsSource.includes("prepareSetFontResourceProps"));
assert(resourceEditorsSource.includes("prepareSetSkeletonResourceProps"));
for (const snippet of [
    '"properties:image"',
    '"properties:movieClip"',
    '"ImagePropsPanel"',
    '"MovieClipPropsPanel"',
    "outlineSoftness",
]) assert(`${editorShell}\n${textGraphPropertyEditorSource}`.includes(snippet), `Missing OpenFairyGUI 0.10.0 display property wiring: ${snippet}`);
for (const snippet of [
    'scrollBarDisplay.selectedIndex = current.scrollBarDisplay',
    '["不展开", "单击展开", "双击展开"]',
]) assert(listPropertyEditorSource.includes(snippet), `Missing OpenFairyGUI 0.10.0 list/tree property wiring: ${snippet}`);
for (const snippet of [
    'setLabel("sound", initial.sound)',
    'direction.selectedIndex = initial.popupDirection',
    'titleColor: panel.getChild("titleColorSet")',
]) assert(componentInstanceEditorSource.includes(snippet), `Missing OpenFairyGUI 0.10.0 component instance wiring: ${snippet}`);
for (const snippet of [
    'designPanel.getChild("src")',
    'designImageForTest:',
    'pageController:',
    'showSound:',
    'hideSound:',
]) assert(componentPropertyEditorSource.includes(snippet), `Missing OpenFairyGUI 0.10.0 component property wiring: ${snippet}`);
for (const snippet of [
    "setResourceFolderAtlas",
    '"FolderPropertyDialog"',
    '"resourceFolder:atlas"',
]) assert(`${editorCommandSource}\n${resourceAuthoringControllerSource}\n${editorShell}`.includes(snippet), `Missing OpenFairyGUI 0.10.0 resource-folder Atlas wiring: ${snippet}`);
assert(runtimePreview.includes("setGraphPointEditing(enabled: boolean"));
assert(runtimePreview.includes("resolveDesktopCanvasRegularPolygonDistance"));
assert.deepEqual(
    resourceEditors.parseBitmapFont([
        'info face="Test" size=32 resizable=true colored=false',
        "common lineHeight=32",
        "char id=65 xoffset=1 yoffset=2 xadvance=20",
    ].join("\n")),
    {
        lines: [
            'info face="Test" size=32 resizable=true colored=false',
            "common lineHeight=32",
            "char id=65 xoffset=1 yoffset=2 xadvance=20",
        ],
        ttf: true,
        size: 32,
        xadvance: 0,
        resizable: true,
        colored: false,
        chars: [{ id: 65, imageId: "", xoffset: 1, yoffset: 2, xadvance: 20 }],
    },
);

assert(editorShellSource.includes('from "./EditorShellConfig"'));
assert(activeDocumentControllerSource.includes("private selection: ActiveDocumentSelection"));
assert(activeDocumentControllerSource.includes("setActiveSelection("));
assert(!editorShellSource.includes("this.activeDocument.packageId ="));
assert(!editorShellSource.includes("this.activeDocument.componentId ="));
assert(!editorShellSource.includes("private selectedResourceId ="));
assert(!editorShellSource.includes("private selectedResourceFolder:"));
assert(libraryControllerSource.includes("private inspectorSelection: LibraryInspectorSelection"));
assert(libraryControllerSource.includes("reconcileInspectorSelection(snapshot: EditorProjectSnapshot)"));
assert(!editorShellSource.includes("const TOOLBAR_ACTIONS"));
assert(editorShellConfig.includes("export const TOOLBAR_ACTIONS"));
assert(!editorShellSource.includes("private layoutPanelContents"));
assert(desktopLayoutControllerSource.includes("private layoutPanelContents"));
assert(projectSessionModuleSource.includes("private operationQueue: Promise<void>"));
assert(projectSessionModuleSource.includes("this.operationQueue.then(() => this.liveSessionBridge.reset())"));
assert(projectSessionModuleSource.includes("let pendingProjectSessionDisposal: Promise<void> = Promise.resolve();"));
assert(projectSessionModuleSource.includes("this.operationQueue = pendingProjectSessionDisposal;"));
assert(projectSessionModuleSource.includes("pendingProjectSessionDisposal = close.then("));
assert(editorShellSource.includes("this.projectSession.runExclusive(() => ("));
assert(editorShellSource.includes("this.disposed ? Promise.resolve(false) : task()"));
assert(editorShellSource.includes("void this.workspaceLifecycle.initialize(readWindowUrlLaunchAssetRequest());"));
assert(!editorShellSource.includes("initializeProjectSnapshotNow"));
assert(editorShellSource.includes("runWorkspaceTextFileTask: async (task)"));
assert(!editorShellSource.includes("readWorkspaceTextFile:"));
assert(editorShell.includes("await options.runWorkspaceTextFileTask(async (files) =>"));
assert(workspaceLifecycleModuleSource.includes("private async initializeNow("));
assert(workspaceLifecycleModuleSource.includes("private async connectNow("));
assert(workspaceLifecycleModuleSource.includes("Browser live session connected without a synchronized project snapshot."));
assert(phase6Adapter.includes("markSaved(stateId = this.currentStateId)"));
assert(phase6Adapter.includes('"live_session_revision_mismatch"'));

assert.equal(
    inspectorPresentation.describeSaveTarget({ kind: "transaction", description: "Rename resource" }),
    "Rename resource",
);
assert.equal(inspectorPresentation.buildWorkspaceLifecycleLines, undefined);
assert.equal(inspectorPresentation.getBrowserSaveFailure({
    results: { save: { errorCode: "save_failed" }, reload: {} },
}), "save_failed");
assert.equal(inspectorPresentation.getWorkspaceLifecycleFailure({
    results: { reload: { message: "reload failed" } },
    diagnostics: [],
}), "reload failed");
assert.equal(
    inspectorPresentation.describeAuthoringPreviewProjection(null),
    "已刷新当前组件画布。",
);
assert.equal(
    inspectorPresentation.describeAuthoringPreviewProjection({
        status: "unaffected",
        runtimeStatus: "publish-required",
    }),
    "请发布以同步运行时预览。",
);
assert.equal(inspectorPresentation.buildCommandHistoryLines, undefined);
assert(!editorShellSource.includes("private describePreviewProjection"));
assert(!editorShellSource.includes("private formatCommandHistory"));

const pluginManifest = browserPluginHost.parseBrowserPluginManifest({
    schemaVersion: 1,
    id: "example.selection-tools",
    name: "Selection tools",
    version: "1.0.0",
    entry: "index.mjs",
    permissions: ["project.read", "project.write", "ui.menu", "ui.panel"],
    contributes: {
        commands: [{ id: "example.selection-tools.nudge", title: "Nudge" }],
        panels: [{ id: "example.selection-tools.summary", title: "Summary" }],
    },
});
assert.equal(pluginManifest.contributes.commands[0].id, "example.selection-tools.nudge");
assert.throws(() => browserPluginHost.parseBrowserPluginManifest({
    ...pluginManifest,
    permissions: ["filesystem.raw"],
}), /Unsupported plugin permission/);
assert.deepEqual(browserPluginHost.validateBrowserPluginInvokeResult({
    panel: { title: "Summary", lines: ["one"] },
    commands: [{ kind: "setDisplayNodeProps" }],
}), {
    panel: { title: "Summary", lines: ["one"] },
    commands: [{ kind: "setDisplayNodeProps" }],
});
const pluginSelection = {
    packageId: "package",
    componentResourceId: "component",
    displayNodeId: "node",
};
assert.deepEqual(browserPluginHost.validateBrowserPluginWriteCommands({
    commands: [{
        kind: "setDisplayNodeProps",
        selector: pluginSelection,
        props: { position: { x: 3, y: 4 } },
    }],
}, pluginSelection), [{
    kind: "setDisplayNodeProps",
    selector: pluginSelection,
    props: { position: { x: 3, y: 4 } },
}]);
assert.throws(() => browserPluginHost.validateBrowserPluginWriteCommands({
    commands: [{
        kind: "setDisplayNodeProps",
        selector: { ...pluginSelection, displayNodeId: "other" },
        props: { position: { x: 3, y: 4 } },
    }],
}, pluginSelection), /current selection/);
assert.throws(() => browserPluginHost.validateBrowserPluginWriteCommands({
    commands: [{
        kind: "setDisplayNodeProps",
        selector: pluginSelection,
        props: { position: { x: Number.NaN, y: 4 } },
    }],
}, pluginSelection), /finite position/);

const persistedPlugin = (id) => ({
    manifestUrl: `http://localhost/plugins/${id}/plugin.json`,
    manifest: {
        schemaVersion: 1,
        id,
        name: id,
        version: "1.0.0",
        entry: "index.mjs",
        permissions: [],
        contributes: { commands: [], panels: [] },
    },
    source: "export async function activate() {}",
    enabled: false,
});
let persistedPlugins = JSON.stringify([
    persistedPlugin("fairygui.selection-summary"),
    persistedPlugin("example.user-plugin"),
]);
globalThis.window = { location: { href: "http://localhost/" } };
globalThis.localStorage = {
    getItem: () => persistedPlugins,
    setItem: (_key, value) => { persistedPlugins = value; },
};
const pluginHost = new browserPluginHost.BrowserPluginHost();
await pluginHost.initialize();
assert.deepEqual(pluginHost.list().map((plugin) => plugin.id), ["example.user-plugin"]);
assert.equal(persistedPlugins.includes("fairygui.selection-summary"), false);
pluginHost.dispose();
await assert.rejects(
    pluginHost.install("http://localhost/plugins/late/plugin.json"),
    /host is disposed/,
);
delete globalThis.localStorage;
delete globalThis.window;

const initialWorkspaceRegistry = browserWorkspaceRegistry.createDefaultBrowserWorkspaceRegistry("2026-08-01T00:00:00.000Z");
const addedWorkspace = browserWorkspaceRegistry.addBrowserWorkspace(
    initialWorkspaceRegistry,
    "Second Project",
    "2026-08-01T00:00:01.000Z",
);
assert.equal(addedWorkspace.registry.entries.length, 2);
assert.equal(addedWorkspace.entry.id, "fairygui-editor-online-workspace-second-project");
assert.equal(
    browserWorkspaceRegistry.activateBrowserWorkspace(
        addedWorkspace.registry,
        initialWorkspaceRegistry.activeId,
        "Original.fairy",
        "2026-08-01T00:00:02.000Z",
    ).entries.find((entry) => entry.id === initialWorkspaceRegistry.activeId)?.fairyPath,
    "Original.fairy",
);
const quarantinedRegistry = browserWorkspaceRegistry.parseBrowserWorkspaceRegistry(JSON.stringify({
    ...initialWorkspaceRegistry,
    entries: initialWorkspaceRegistry.entries.map((entry) => ({
        ...entry,
        quarantined: true,
        quarantineReason: "rollback failed",
    })),
}));
assert.equal(quarantinedRegistry.entries[0].quarantined, undefined);
assert.equal(quarantinedRegistry.entries[0].quarantineReason, undefined);
const quarantineStorage = new Map();
globalThis.localStorage = {
    getItem: (key) => quarantineStorage.get(key) ?? null,
    setItem: (key, value) => { quarantineStorage.set(key, value); },
    removeItem: (key) => { quarantineStorage.delete(key); },
};
await browserWorkspaceRegistry.writeBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId, "rollback failed");
assert.equal(
    await browserWorkspaceRegistry.readBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId),
    "rollback failed",
);
await browserWorkspaceRegistry.clearBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId);
assert.equal(await browserWorkspaceRegistry.readBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId), null);
globalThis.localStorage.setItem = () => { throw new Error("quota"); };
await assert.rejects(
    browserWorkspaceRegistry.writeBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId, "unsafe"),
    /quota/,
);
const quarantineIndexedStorage = new Map();
globalThis.indexedDB = {
    open: () => {
        const request = {};
        queueMicrotask(() => {
            const database = {
                objectStoreNames: { contains: () => true },
                transaction: () => {
                    const transaction = {};
                    const store = {
                        get: (key) => {
                            const getRequest = {};
                            queueMicrotask(() => {
                                getRequest.result = quarantineIndexedStorage.get(key);
                                getRequest.onsuccess?.();
                            });
                            return getRequest;
                        },
                        put: (value) => {
                            quarantineIndexedStorage.set(value.workspaceId, value);
                            queueMicrotask(() => transaction.oncomplete?.());
                        },
                        delete: (key) => {
                            quarantineIndexedStorage.delete(key);
                            queueMicrotask(() => transaction.oncomplete?.());
                        },
                    };
                    transaction.objectStore = () => store;
                    return transaction;
                },
                close: () => {},
            };
            request.result = database;
            request.onsuccess?.();
        });
        return request;
    },
};
await browserWorkspaceRegistry.writeBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId, "indexed fallback");
assert.equal(
    await browserWorkspaceRegistry.readBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId),
    "indexed fallback",
);
globalThis.localStorage.setItem = (key, value) => { quarantineStorage.set(key, value); };
await browserWorkspaceRegistry.clearBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId);
delete globalThis.indexedDB;
await browserWorkspaceRegistry.writeBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId, "rollback failed");
globalThis.localStorage.removeItem = () => { throw new Error("blocked"); };
await assert.rejects(
    browserWorkspaceRegistry.clearBrowserWorkspaceQuarantine(initialWorkspaceRegistry.activeId),
    /blocked/,
);
delete globalThis.localStorage;

const defaultPreferences = editorPreferences.createDefaultEditorPreferences();
assert.equal(
    editorPreferences.resolveEditorShortcut({ key: "f", ctrlKey: true }, defaultPreferences),
    "projectSearch",
);
const conflictingPreferences = {
    ...defaultPreferences,
    shortcuts: { ...defaultPreferences.shortcuts, save: "Ctrl+F" },
};
assert.equal(editorPreferences.findEditorShortcutConflicts(conflictingPreferences).length, 1);
assert.equal(
    editorPreferences.resolveEditorShortcut({ key: "f", ctrlKey: true }, conflictingPreferences),
    null,
);
assert.equal(
    editorPreferences.parseEditorPreferences(JSON.stringify({ componentPreviewEnabled: false })).componentPreviewEnabled,
    false,
);
const productPreferences = editorPreferences.parseEditorPreferences(JSON.stringify({
    language: "en",
    uiFont: "Inter",
    saveBeforePublish: false,
    publishAction: "all",
}));
assert.equal(productPreferences.language, "en");
assert.equal(productPreferences.uiFont, "Inter");
assert.equal(productPreferences.saveBeforePublish, false);
assert.equal(productPreferences.publishAction, "all");
assert(editorPreferences.EDITOR_SHORTCUTS.length >= 27, "Preferences must expose the expanded editor action set.");
assert.equal(editorPreferences.normalizeEditorShortcut("cmd + shift + tab"), "Ctrl+Shift+Tab");
for (const snippet of [
    '"使用指南"',
    '"快捷键说明"',
    "preferences.publishAction",
    "preferences.saveBeforePublish",
    "Laya.Config.defaultFont = font",
]) {
    assert(editorShell.includes(snippet), `Preferences or Help product wiring is missing: ${snippet}`);
}
for (const snippet of [
    "fairygui-editor-online.resource-imports.v1:",
    '"导入历史与失败重试…"',
    "private readonly retryImports",
    "this.retryImports.clear()",
]) {
    assert(resourceAuthoringControllerSource.includes(snippet), `Resource import history wiring is missing: ${snippet}`);
}
for (const snippet of ["expandedKeys", "collectExpandedKeys()", "restoredExpandedKeys"]) {
    assert(libraryControllerSource.includes(snippet), `Workspace Library view persistence is missing: ${snippet}`);
}
assert(editorShellSource.includes("twoColumn: this.panels.library") && editorShellSource.includes("state.twoColumn === true"));

const testSettings = publishedTestViewport.readPublishedTestAdaptationSettings({
    settings: {
        adaptation: {
            designResolutionX: 640,
            designResolutionY: 360,
            scaleMode: "ScaleWithScreenSize",
            screenMathMode: "MatchWidthOrHeight",
            devices: [{ name: "Fixture", resolutionX: 1280, resolutionY: 720 }],
        },
    },
});
assert.deepEqual(projectSettingsEditor.parseProjectAdaptationDevices([
    { name: "Desktop", x: "1920", y: "1080" },
]), {
    ok: true,
    devices: [{ name: "Desktop", resolutionX: 1920, resolutionY: 1080 }],
});
assert.equal(projectSettingsEditor.parseProjectAdaptationDevices([
    { name: "Desktop", x: "1920", y: "1080" },
    { name: "desktop", x: "1280", y: "720" },
]).ok, false);
assert.equal(projectSettingsEditor.parseProjectAdaptationDevices([
    { name: "Broken", x: "0", y: "720.5" },
]).ok, false);
assert.equal(projectSettingsEditor.nextProjectBranchName([]), "branch-1");
assert.equal(projectSettingsEditor.nextProjectBranchName(["branch-1", "BRANCH-2"]), "branch-3");
const languageProject = {
    packages: [{
        id: "pkg00001",
        resources: [{
            kind: "component",
            id: "cmp1",
            name: "Fixture",
            component: {
                displayList: [
                    {
                        kind: "text", id: "n1", name: "title", text: "Hello & <world>", tooltips: "Tip", autoClearText: false,
                        gears: [{ kind: "text", states: [{ value: { text: "State" } }], defaultValue: { text: "Default" } }],
                    },
                    { kind: "textInput", id: "n2", name: "input", text: "Draft", promptText: "Name", autoClearText: true },
                    { kind: "list", id: "n3", name: "list", listItems: [{ title: "One", selectedTitle: "Chosen" }] },
                    {
                        kind: "component",
                        id: "n4",
                        name: "label",
                        instanceProperties: {
                            extensionType: "Label",
                            title: "Caption",
                            inputSettings: {
                                promptText: "Prompt",
                                restrict: null,
                                maxLength: 0,
                                keyboardType: 0,
                                password: false,
                            },
                        },
                    },
                    { kind: "button", id: "n5", name: "button", title: "Accept", selectedTitle: "Accepted" },
                    { kind: "comboBox", id: "n6", name: "combo", title: "Mode", items: ["Easy", "Hard"] },
                ],
            },
        }],
    }],
};
const languageEntries = browserLanguageFiles.collectBrowserLanguageEntries(languageProject);
assert.equal(languageEntries.length, 14);
assert(!languageEntries.some((entry) => entry.name === "pkg00001cmp1-n2"), "autoClearText source must be skipped.");
assert(languageEntries.some((entry) => entry.name === "pkg00001cmp1-n2-prompt" && entry.text === "Name"));
const languageXml = browserLanguageFiles.createBrowserLanguageXml(languageProject, new Map([
    ["pkg00001cmp1-n1", "Translated & <safe>"],
]));
assert.match(languageXml, /name="pkg00001cmp1-n1" mz="title">Translated &amp; &lt;safe&gt;<\/string>/);
assert.equal(browserLanguageFiles.normalizeBrowserLanguagePath("i18n/en.xml"), "i18n/en.xml");
assert.throws(() => browserLanguageFiles.normalizeBrowserLanguagePath("../outside.xml"), /unsafe/);
assert.equal(testSettings.devices[0].name, "Fixture");
assert(testSettings.devices.some((device) => device.name === "Phone 720p"), "Generic default devices must remain available.");
assert.deepEqual(
    publishedTestViewport.resolvePublishedTestViewport(testSettings, {
        adaptation: true,
        deviceName: "Fixture",
        orientation: "landscape",
        screenMatch: "FitSize",
    }, 320, 180),
    {
        device: { name: "Fixture", resolutionX: 1280, resolutionY: 720 },
        scaleFactor: 2,
        viewportWidth: 640,
        viewportHeight: 360,
        contentX: 0,
        contentY: 0,
        contentWidth: 640,
        contentHeight: 360,
    },
);
const healthReport = await resourceHealthAudit.auditProjectResources({
    packages: [{
        id: "pkg",
        name: "Fixture",
        resources: [
            { kind: "image", id: "a", name: "unused", path: "/", sourceBytes: new Uint8Array([1, 2]) },
            { kind: "image", id: "b", name: "used", path: "/", sourceBytes: new Uint8Array([1, 2]) },
            { kind: "sound", id: "c", name: "Same", path: "/audio/", sourceBytes: new Uint8Array([3]) },
            { kind: "sound", id: "d", name: "same", path: "/audio/", sourceBytes: new Uint8Array([4]) },
            { kind: "image", id: "e", name: "entry", path: "/", exported: true, sourceBytes: new Uint8Array([5]) },
        ],
    }],
}, (selector) => selector.resourceId === "a" ? 0 : 1);
assert.equal(healthReport.scannedResources, 5);
assert.equal(healthReport.duplicateGroups, 1);
assert.equal(healthReport.unusedResources, 1);
assert.equal(healthReport.conflictGroups, 1);
assert.equal(healthReport.issues.find((issue) => issue.kind === "duplicate")?.repair, "merge");
assert.equal(healthReport.issues.find((issue) => issue.kind === "unused")?.repair, "remove");
assert.equal(healthReport.issues.find((issue) => issue.kind === "conflict")?.repair, "rename");
const crossBranchReport = await resourceHealthAudit.auditProjectResources({
    packages: [{
        id: "pkg",
        name: "Fixture",
        resources: [
            { kind: "image", id: "b1", name: "same", path: "/", branch: "", sourceBytes: new Uint8Array([9, 8]) },
            { kind: "image", id: "b2", name: "same", path: "/", branch: "en", sourceBytes: new Uint8Array([9, 8]) },
        ],
    }],
}, () => 1);
assert.equal(crossBranchReport.issues.find((issue) => issue.kind === "duplicate")?.repair, null);
assert.deepEqual(
    publishedTestViewport.resolvePublishedTestViewport(testSettings, {
        adaptation: true,
        deviceName: "Fixture",
        orientation: "portrait",
        screenMatch: "",
    }, 320, 180),
    {
        device: { name: "Fixture", resolutionX: 1280, resolutionY: 720 },
        scaleFactor: 2,
        viewportWidth: 360,
        viewportHeight: 640,
        contentX: 20,
        contentY: 230,
        contentWidth: 320,
        contentHeight: 180,
    },
);
assert.deepEqual(
    publishedTestViewport.readPublishedTestCommonSettings({
        settings: { common: { tipsRes: " ui://9leh0eyftips1 " } },
    }),
    { tipsRes: "ui://9leh0eyftips1" },
);
assert.deepEqual(
    publishedTestViewport.readPublishedTestCommonSettings({}),
    { tipsRes: "" },
);
assert.equal(
    publishedTestViewport.resolveFairyResourceUrlPackageName(
        { packages: [{ id: "9leh0eyf", name: "Basics" }] },
        "ui://9leh0eyftips1",
    ),
    "Basics",
);
assert.equal(
    publishedTestViewport.resolveFairyResourceUrlPackageName(
        { packages: [{ id: "9leh0eyf", name: "Basics" }] },
        "ui://Basics/TooltipsWin",
    ),
    "Basics",
);
assert.equal(
    publishedTestViewport.resolveFairyResourceUrlPackageName(
        { packages: [{ id: "9leh0eyf", name: "Basics" }] },
        "",
    ),
    null,
);

{
    const publishedTestRootModule = await importTypeScriptModule("src/editor/runtime/PublishedTestRoot.ts");
    const prevFgui = globalThis.fgui;
    const prevLaya = globalThis.Laya;
    try {
        const stageListeners = new Map();
        const createdTipsUrls = [];
        let createdTipsWin = null;
        let displayOffAllCalled = false;

        class MockGObject {
            constructor() {
                this.name = "";
                this.text = "";
                this.x = 0;
                this.y = 0;
                this.width = 0;
                this.height = 0;
                this.sortingOrder = 0;
                this.touchable = true;
                this.opaque = false;
                this.parent = null;
                this.disposed = false;
                this.children = [];
                this.displayObject = {
                    stage: null,
                    $owner: this,
                    parent: null,
                    offAll: (eventName) => {
                        if (eventName === "display") displayOffAllCalled = true;
                    },
                };
            }
            setXY(x, y) { this.x = x; this.y = y; }
            setSize(w, h) { this.width = w; this.height = h; }
            ensureSizeCorrect() {}
            addChild(child) {
                if (child.parent && child.parent !== this) child.parent.removeChild(child);
                if (!this.children.includes(child)) this.children.push(child);
                child.parent = this;
                child.displayObject.parent = this.displayObject;
                return child;
            }
            removeChild(child) {
                const idx = this.children.indexOf(child);
                if (idx !== -1) this.children.splice(idx, 1);
                if (child.parent === this) child.parent = null;
                if (child.displayObject.parent === this.displayObject) child.displayObject.parent = null;
                return child;
            }
            localToGlobalRect(ax, ay, aw, ah) {
                return { x: this.x + ax, y: this.y + ay, width: aw, height: ah };
            }
            globalToLocal(ax, ay) {
                return { x: ax, y: ay };
            }
            globalToLocalRect(ax, ay, aw, ah) {
                return { x: ax, y: ay, width: aw, height: ah };
            }
            dispose() { this.disposed = true; }
        }
        class MockGRoot extends MockGObject {}
        class MockGGraph extends MockGObject {
            drawRect() {}
        }
        class MockWindow extends MockGObject {
            hide() { this.parent?.removeChild(this); }
        }

        const mockStage = {
            mouseX: 120,
            mouseY: 80,
            on(eventName, owner, fn) {
                const list = stageListeners.get(eventName) || [];
                list.push({ owner, fn });
                stageListeners.set(eventName, list);
            },
            off(eventName, owner, fn) {
                const list = stageListeners.get(eventName) || [];
                stageListeners.set(eventName, list.filter((entry) => entry.owner !== owner || entry.fn !== fn));
            },
            emit(eventName, payload) {
                for (const entry of [...(stageListeners.get(eventName) || [])]) {
                    entry.fn.call(entry.owner, payload);
                }
            },
        };

        globalThis.Laya = {
            Event: { DISPLAY: "display", MOUSE_DOWN: "mousedown", MOUSE_UP: "mouseup" },
            stage: mockStage,
        };
        globalThis.fgui = {
            GRoot: MockGRoot,
            GGraph: MockGGraph,
            Window: MockWindow,
            UIConfig: { modalLayerColor: "rgba(0,0,0,0.2)", tooltipsWin: "ui://Basic/TooltipsWin" },
            PopupDirection: { Auto: 0, Up: 1, Down: 2 },
            UIPackage: {
                createObjectFromURL(url) {
                    createdTipsUrls.push(url);
                    if (url !== "ui://9leh0eyftips1") return null;
                    const tip = new MockGObject();
                    tip.setSize(100, 24);
                    createdTipsWin = tip;
                    return tip;
                },
            },
        };

        const popupStates = [];
        const tooltipStates = [];
        const unresolvedUrls = [];
        const testRoot = publishedTestRootModule.createPublishedTestRoot({
            getOverlayBounds: () => ({ minX: 0, minY: 0, maxX: 400, maxY: 300 }),
            isAdaptationEnabled: () => true,
            getPreviewRoot: () => null,
            onPopupStateChanged: (open) => popupStates.push(open),
            onTooltipsStateChanged: (visible, text) => tooltipStates.push({ visible, text }),
            onUnresolvedTipsRes: (url) => unresolvedUrls.push(url),
        });
        assert.equal(displayOffAllCalled, true, "PublishedTestRoot must detach base GRoot DISPLAY auto-resize listener.");
        testRoot.bindStage();
        assert.equal((stageListeners.get("mousedown") || []).length, 1);

        // 1. Empty tipsRes must NOT fall back to Basic/TooltipsWin
        testRoot.setTipsRes("");
        testRoot.showTooltips("ignored without tipsRes");
        assert.deepEqual(createdTipsUrls, []);
        assert.deepEqual(tooltipStates, []);

        // 2. Unresolved tipsRes reports once without throwing
        testRoot.setTipsRes("ui://Missing/Tip");
        testRoot.showTooltips("missing tip");
        testRoot.showTooltips("missing tip again");
        assert.deepEqual(unresolvedUrls, ["ui://Missing/Tip"]);

        // 3. Valid project tipsRes creates, reuses, positions, and hides cleanly
        testRoot.setTipsRes("ui://9leh0eyftips1");
        testRoot.showTooltips("真实提示");
        assert.ok(createdTipsWin, "Expected tipsRes component to be instantiated.");
        assert.equal(createdTipsWin.touchable, false);
        assert.equal(createdTipsWin.text, "真实提示");
        assert.equal(createdTipsWin.parent, testRoot);
        assert.deepEqual(tooltipStates.at(-1), { visible: true, text: "真实提示" });

        // Reuse cached tipsWin on subsequent hover and clamp near right/bottom edge
        mockStage.mouseX = 380;
        mockStage.mouseY = 285;
        testRoot.showTooltips("边缘翻转提示");
        assert.equal(createdTipsUrls.filter((u) => u === "ui://9leh0eyftips1").length, 1);
        assert.equal(createdTipsWin.text, "边缘翻转提示");
        assert.ok(createdTipsWin.x + createdTipsWin.width <= 400, "Tooltip must flip left within viewport bounds.");
        assert.ok(createdTipsWin.y + createdTipsWin.height <= 300, "Tooltip must flip up within viewport bounds.");

        testRoot.hideTooltips();
        assert.equal(createdTipsWin.parent, null);
        assert.equal(createdTipsWin.disposed, false);
        assert.deepEqual(tooltipStates.at(-1), { visible: false, text: "" });

        // 4. Isolated popup open, outside click closes popup, dispose cleans listeners & cached tip
        const anchor = new MockGObject();
        anchor.setXY(50, 260);
        anchor.setSize(80, 24);
        const popup = new MockGObject();
        popup.setSize(90, 60);
        testRoot.togglePopup(popup, anchor);
        assert.equal(testRoot.hasAnyPopup, true);
        assert.equal(popup.parent, testRoot);
        assert.equal(popup.y, 199, "Popup overflowing bottom should flip above anchor.");
        assert.equal(popupStates.at(-1), true);

        const outsideTarget = new MockGObject().displayObject;
        mockStage.emit("mousedown", { target: outsideTarget });
        assert.equal(testRoot.hasAnyPopup, false);
        assert.equal(popup.parent, null);
        assert.equal(popupStates.at(-1), false);
        // Immediate re-toggle within same mousedown cycle is suppressed via justClosed
        testRoot.togglePopup(popup, anchor);
        assert.equal(testRoot.hasAnyPopup, false);
        mockStage.emit("mouseup", {});

        testRoot.dispose();
        assert.equal((stageListeners.get("mousedown") || []).length, 0);
        assert.equal((stageListeners.get("mouseup") || []).length, 0);
        assert.equal(createdTipsWin.disposed, true);
    } finally {
        if (prevFgui === undefined) delete globalThis.fgui;
        else globalThis.fgui = prevFgui;
        if (prevLaya === undefined) delete globalThis.Laya;
        else globalThis.Laya = prevLaya;
    }
}

for (const relativePath of [
    "src/editor/commands/EditorCommandAdapter.ts",
    "src/editor/commands/DisplayNodePropsLogic.ts",
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
    "src/editor/model/BrowserLiveSession.ts",
    "src/editor/model/BrowserWorkspace.ts",
    "src/editor/services/BrowserLiveSessionBridge.ts",
    "src/editor/services/BrowserSaveTargetVerifier.ts",
]) {
    assert(existsSync(path.join(root, relativePath)), `Renamed product module is missing: ${relativePath}`);
}

for (const relativePath of [
    "src/editor/commands/CommandAdapter.ts",
    "src/editor/commands/AuthoringHighRiskTransactions.ts",
    "src/editor/model/LiveSessionrowserLiveSession.ts",
    "src/editor/model/WorkspaceBrowserSave.ts",
    "src/editor/services/LiveSessionrowserLiveSessionBridge.ts",
    "src/editor/model/Phase3Transaction.ts",
    "src/editor/model/Phase5Publish.ts",
    "src/editor/model/CommandLiveSession.ts",
    "src/editor/model/LiveSessionSaveBridge.ts",
    "src/editor/services/Phase3TransactionReportLoader.ts",
    "src/editor/services/Phase5PublishReportLoader.ts",
    "src/editor/services/CommandLiveSessionReportLoader.ts",
    "src/editor/services/LiveSessionSaveBridgeReportLoader.ts",
]) {
    assert(!existsSync(path.join(root, relativePath)), `Legacy static report runtime file still exists: ${relativePath}`);
}
assert(!editorShell.includes("Phase 3 report replay"), "Legacy Phase 3 report replay must stay removed.");
assert(!editorShell.includes("Preview remains stale"), "Supported authoring operations must not report a stale editing canvas.");

const shellChecks = [
    "private configureToolbarCapabilities(): void",
    "新建空白资源包",
    "showEditMenu(anchor: fgui.GObject): void",
    "showResourceMenu(anchor: fgui.GObject | null = null): void",
    "private showToolsMenu(anchor: fgui.GObject): void",
    "showViewMenu(anchor: fgui.GObject): void",
    "private showHelpMenu(anchor: fgui.GObject): void",
    "async applyAuthoringAddPackage(): Promise<void>",
    "async applyAuthoringAddComponent(): Promise<void>",
    "private createComponentTemplateEditorContext(): ComponentTemplateEditorContext",
    'chrome.registerActions(["toolbar:createComboBox"]',
    'comboBox: showComboBoxTemplateEditor',
    'chrome.registerActions(["toolbar:createProgressBar"]',
    'progressBar: showProgressBarTemplateEditor',
    'chrome.registerActions(["toolbar:createSlider"]',
    'slider: showSliderTemplateEditor',
    '"desktopMenuCreateScrollBar"',
    '"desktopMenuCreateWindowFrame"',
    '"desktopMenuCreatePopupMenu"',
    'dialogResource: "CreateComboBoxDialog"',
    'dialogResource: "CreatePopupMenuDialog"',
    "async applyAuthoringPackageRename(): Promise<void>",
    "requestAuthoringRemovePackage(): void",
    "async requestAuthoringMoveComponent(): Promise<void>",
    "showComponentProperties(): void",
    "appendComponentEditor(selectedComponent",
    '"component:properties"',
    "desktopComponentPropertiesDialog",
    "ComPropsPanel",
    'pivotPreset.tooltips = "选择轴心预设"',
    "data-fairy-editor-component-properties",
    '"componentMaskTarget"',
    '"componentHitTestTarget"',
    '.filter((node) => node.kind === "image" || node.kind === "graph")',
    'input.type = "color"',
    "data-fairy-editor-component-background-color",
    '"componentBackgroundColorClear"',
    "bgColor: backgroundEnabled ?",
    "showComponentExtensionProperties(): void",
    '`${current.extensionType}PropsPanel2`',
    '"baseSound"',
    '"downEffectValue"',
    '"dropdown"',
    '"titleType"',
    '"wholeNumbers"',
    '"fixedGripSize"',
    "data-fairy-editor-component-extension-properties",
    "showCommonDisplayProperties(): void",
    "showGroupProperties(): void",
    '"properties:common"',
    '"properties:group"',
    "showCommonDisplayPropertiesEditor(options",
    'createObject("Builder", "FilterPropsPanel")',
    "showGroupPropertiesEditor(options",
    'panel.name = "commandTextPanel"',
    '"gear", "relation"',
    'this.appendSection("Basic", "基本属性", basicPanel, lineWidth)',
    'createObject("Builder", "EffectPropsPanel")',
    '"Builder", "TextPropsPanel"',
    "props.textProperties = textProperties",
    "textEditor.color",
    "showGraphProperties(): void",
    'this.appendSection("Graph", "图形", builtGraph.panel, lineWidth)',
    '"Builder", "GraphPropsPanel"',
    "props: { graphProperties: updated }",
    "showLoaderProperties(): void",
    'this.appendSection("Loader", "装载器", builtLoader.panel, lineWidth)',
    '"Builder", "LoaderPropsPanel"',
    "props: { loaderProperties: updated }",
    "showLoader3DProperties(): void",
    'this.appendSection("Loader3D", "3D 装载器", builtLoader3D.panel, lineWidth)',
    'buildInlineMovieClipPanel({',
    'buildInlineLoader3DPanel({',
    'buildInlineTextInputPanel({',
    'buildInlineComponentInstancePanel({',
    '"Builder", "Loader3DPropsPanel"',
    "props: { loader3DProperties: updated }",
    "data-fairy-editor-loader3d-properties",
    "showListProperties(): void",
    "function showListItemsEditor(",
    "showComponentInstanceProperties(): void",
    "function showComponentInstanceComboItemsEditor(",
    'this.appendSection("List", selectedNode.type === "GTree" ? "树" : "列表", builtList.panel, lineWidth)',
    'buildInlineImagePanel({',
    'buildInlineGroupPanel({',
    'buildInlineComponentPanels({',
    'buildInlineRelationPanel({',
    'buildInlineGearPanel({',
    '"Builder", "ListPropsPanel"',
    '`${initial.extensionType}PropsPanel`',
    '"Builder", "ListLayoutPropsPanel"',
    '"Builder", "MarginPropsPanel"',
    '"Builder", "TreeSettingsPanel"',
    '"Builder", "ScrollPropsPanel"',
    '"Builder", "ListItemsEditDialog"',
    "props: { listProperties: updated }",
    "props: { componentInstanceProperties: updated }",
    "data-fairy-editor-list-properties",
    "private requestAuthoringRemoveComponent(): void",
    "async applyAuthoringResourceMove(): Promise<void>",
    "async applyAuthoringResourceRename(): Promise<void>",
    "async importImageResource(retryFile?: File): Promise<void>",
    "showImageEditor(): void",
    "desktopImageEditDialog",
    "data-fairy-editor-image-edit",
    "data-fairy-editor-image-import",
    "image-resource-import",
    "async importMovieClipResource(retryFiles?: File[]): Promise<void>",
    "async importMovieClipSpriteSheetResource(retryFiles?: File[]): Promise<void>",
    "showMovieClipEditor(): void",
    "desktopMenuImportMovieClip",
    "desktopMenuImportMovieClipSpriteSheet",
    "movieclip-resource-import",
    "movieclip-sprite-sheet-import",
    "data-fairy-editor-movieclip-import",
    "data-fairy-editor-movieclip-sprite-sheet-import",
    "data-fairy-editor-movieclip-edit",
    "async importSoundResource(retryFile?: File): Promise<void>",
    "data-fairy-editor-sound-import",
    "sound-resource-import",
    "async importBitmapFontResource(retryFiles?: File[]): Promise<void>",
    "desktopMenuImportBitmapFont",
    "pickBrowserFiles(",
    "bitmap-font-import",
    "data-fairy-editor-bitmap-font-import",
    "timelineActionSound",
    "timelineActionSoundVolume",
    "`ui://${selector.packageId}${resource.id}`",
    "timelineActionPathEdit",
    "timelineActionCustomEaseEdit",
    "data-fairy-editor-timeline-curve-draft",
    '"Builder", "EtcPropsPanel"',
    'otherPanel.getChild("customData")',
    "const customData = this.fields.customData?.text ?? selectedNode.customData",
    "data-fairy-editor-font-resource",
    "resource.type !== \"FontResource\"",
    "`ui://${selectedPackage.id}${resource.id}`",
    "系统 / 自定义（手动输入）",
    "data-fairy-editor-text-color",
    "async applyAuthoringDuplicateAssetResource(): Promise<void>",
    "async applyAuthoringReplaceAssetBytes(): Promise<void>",
    "requestAuthoringRemoveAssetResource(): void",
    "async applyAuthoringAddBinaryResource(): Promise<void>",
    "async applyAuthoringReplaceBinaryResource(): Promise<void>",
    "async pickAuthoringBinaryFile(action: \"add\" | \"replace\")",
    "pickBrowserFile(",
    "sourceBytes: new Uint8Array(await file.arrayBuffer())",
    "requestAuthoringRemoveBinaryResource(): void",
    "showRelationEditor(): void",
    '"display:relations"',
    "RelationPropsPanel",
    "RelationTypePopup",
    "data-fairy-editor-relations",
    "showGearEditor(): void",
    '"display:gears"',
    "GearPropsPanel",
    "fgui.GRoot.inst.hasModalWindow",
    'addItemFromPool("ui://Builder/GearPropsItem")',
    "desktopGearPageOverride",
    "desktopGearPositionsInPercent",
    "desktopGearTween",
    "data-fairy-editor-gears",
    "private async redoCommand(): Promise<void>",
    "showConfirmation(",
    "showEditorConfirmation(",
    "desktopMenuReplaceBinaryResource",
    "desktopMenuRemoveBinaryResource",
    "desktopMenuDuplicateAssetResource",
    "desktopMenuReplaceAssetResource",
    "desktopMenuRemoveAssetResource",
    "desktopMenuEditImageResource",
    "desktopControllerEditDialog",
    "data-fairy-editor-controller-editor",
    "data-fairy-editor-controller-pages",
    "data-fairy-editor-controller-actions",
    "data-fairy-editor-controller-action-editor",
    "controllerActionEditorDialog",
    "function showControllerActionEditor(",
    'nameHost.getChild("input").asTextInput.text = page.name',
    "desktopMenuRenamePackage",
    "desktopMenuRemovePackage",
    "desktopMenuMoveComponent",
    "snapshotRewrite",
    "desktopMenuRemoveComponent",
    "data-fairy-editor-transaction-remove-binary-confirmation",
    "data-fairy-editor-transaction-remove-package-confirmation",
    "data-fairy-editor-transaction-remove-component-confirmation",
    "data-fairy-editor-transaction-move-component-confirmation",
    "data-fairy-editor-preview-projection",
    "toggleHierarchyExpansion(): void",
    "configureHierarchyTree(tree: fgui.GTree): void",
    "private onHierarchyDragStart(",
    "private onHierarchyDragMove(",
    "private onHierarchyDragEnd(",
    "async applyHierarchyDrop(",
    "fgui.Events.DRAG_START",
    "prepareMoveDisplayNode(",
    "data-fairy-editor-hierarchy-drag",
    "data-fairy-editor-hierarchy-drop",
    "copySelectedDisplayNodes(): boolean",
    "cutSelectedDisplayNodes(): void",
    "async pasteDisplayNodes(",
    "createDisplayNodeClipboard(",
    "preparePasteDisplayNodes(",
    "showReplaceObjectDialog(): void",
    "prepareReplaceDisplayNodes(",
    'UIPackage.createObject("Builder", "ReplaceObjectDialog")',
    'UIPackage.createObject("Builder", "PasteOptionDialog")',
    "showCanvasContextMenu(): void",
    "private showSelectedDisplayNodeInLibrary(): void",
    "data-fairy-editor-display-node-clipboard",
    "data-fairy-editor-display-node-paste",
    "configureLibraryTree(tree: fgui.GTree): void",
    "private onLibraryFilterChanged(): void",
    'getChild("group").asComboBox',
    "private onLibraryDragStart(",
    "private onLibraryDragMove(",
    "private onLibraryDragEnd(",
    "async applyLibraryDrop(",
    "preparePlaceResourceDisplayNode(",
    "data-fairy-editor-library-drop",
    "OBJECT_TOOLBAR_ACTIONS",
    '{ childName: "richtext", kind: "richText" }',
    '{ childName: "inputtext", kind: "textInput" }',
    '{ childName: "list", kind: "list" }',
    '{ childName: "loader", kind: "loader" }',
    '{ childName: "loader3D", kind: "loader3D" }',
    "private setDesktopObjectTool(",
    "async groupSelectedDisplayNodes(): Promise<void>",
    "prepareGroupDisplayNodes(",
    "async ungroupSelectedDisplayNodes(): Promise<void>",
    "prepareUngroupDisplayNodes(",
    "data-fairy-editor-object-group",
    "async placeDesktopPrimitive(",
    "prepareAddPrimitiveDisplayNode(",
    "data-fairy-editor-object-create",
    "desktopMenuCopy",
    "desktopMenuPaste",
    "export class DesktopLayoutController",
    "private createSplitter(",
    "private onSplitterMouseDown(",
    "private onSplitterMouseMove(",
    "private onSplitterMouseUp(",
    "private toggleDesktopDock(",
    "DESKTOP_LAYOUT_STORAGE_KEY",
    "leftWidth: this.preferredLeftWidth ?? libraryDock.width",
    "rightWidth: this.preferredRightWidth ?? inspectorDock.width",
    "desktopMenuLeftDock",
    "desktopMenuInspectorDock",
    "desktopMenuTimeline",
    "data-fairy-editor-splitter",
    "data-fairy-editor-docks",
    "populateControllerPanel(): void",
    "item.enabled = liveSession",
    "private onControllerPanelItemClick(",
    "data-fairy-editor-controller-panel",
    "populateTimeline(): void",
    "private onStageMouseDown(event: Laya.Event): void",
    "data-fairy-editor-timeline-keyboard",
    "private onTimelineNameItemClick(",
    "private onTimelineRowItemClick(",
    "showAddTimelineItemEditor(): void",
    "showSelectedTimelineItemEditor(): void",
    "function showTimelineItemEditor(",
    "timelineAddAction",
    "timelineActionType",
    "data-fairy-editor-timeline-editor",
    "async duplicateSelectedTimelineItem(): Promise<void>",
    "async removeSelectedTimelineItem(): Promise<void>",
    "desktopMenuTimelineItemDuplicate",
    "desktopMenuTimelineItemAdd",
    "desktopMenuTimelineItemEdit",
    "desktopMenuTimelineItemRemove",
    "data-fairy-editor-timeline-item",
    "private onEditingTransitionBarClick(): void",
    "private onTimelineRowMouseDown(",
    "private onTimelineDragMouseMove(",
    "private onTimelineDragMouseUp(): void",
    "cancelTimelineDrag(",
    "async applyTimelineItemTiming(",
    "private toggleTimeline(): void",
    "data-fairy-editor-timeline-model",
    "data-fairy-editor-timeline-action",
    "playRuntimePreviewTransition(): void",
    "export class PublishedTestController",
    "export function createPublishedTestRoot(",
    "class RuntimePublishedTestRoot extends fgui.GRoot",
    "start(preserveControllerIndices = false): void",
    "reload(): void",
    "stop(updateStatus = true, preserveControllerIndices = false): void",
    "private onViewportControlChanged(): void",
    "override showPopup(",
    "override showTooltips(msg: string): void",
    "resolvePublishedTestViewport(",
    "showResourceHealthDialog(dialogContext)",
    "repairResourceHealthIssue(",
    "prepareMergeDuplicateResources(",
    "prepareRemoveResources(project, entries)",
    "private prepareResourceHealthConflictRename(",
    'data-fairy-editor-resource-health',
    'openPreferencesDialog({',
    "private resetDesktopLayout(): void",
    "resolveEditorShortcut(event, this.editorPreferences)",
    "private readonly actions = new Map<EditorActionId, () => void>()",
    "private registerEditorActions(): void",
    "this.runEditorAction(id)",
    "export class ActiveDocumentController",
    "this.activeDocument.restore(snapshot, selection)",
    "createPersistedSelection(",
    'data-fairy-editor-component-preview',
    'data-fairy-editor-layout-reset',
    'openBrowserWorkspaceDialog({',
    'data-fairy-editor-workspace-switch',
    'data-fairy-editor-workspace-external',
    'setDebugAttribute("data-fairy-editor-test-runtime", "published")',
    '"data-fairy-editor-test-viewport"',
    "运行测试已阻止：请先保存并发布当前编辑更改。",
    "运行测试已阻止：请先发布已保存的工作区。",
    "resetTree(tree: fgui.GTree): void",
    "tree.treeNodeRender = (node, cell) =>",
    "data-fairy-editor-dirty",
    'child.name.startsWith("inspectorSectionTitle")',
];

for (const snippet of shellChecks) {
    assert(editorShell.includes(snippet), `Missing UI interaction wiring: ${snippet}`);
}
for (const snippet of [
    "controllerList.columnGap = 2;",
    "controllerList.lineGap = 2;",
    "controllerList.layout = fgui.ListLayoutType.FlowHorizontal;",
    'fgui.UIPackage.getItemURL("Builder", "ControllerNameItem")',
    'fgui.UIPackage.getItemURL("Builder", "ControllerItem")',
    "controller.on(fgui.Events.STATE_CHANGED, this, this.onPreviewControllerChanged);",
    "controller.off(fgui.Events.STATE_CHANGED, this, this.onPreviewControllerChanged);",
    "list.resizeToFit(100000, list.initHeight || 25);",
    "this.testRoot.setTipsRes(commonSettings.tipsRes);",
    "device.tooltips = device.text;",
    "screenMatch.tooltips = screenMatch.text;",
]) {
    assert(publishedTestControllerSource.includes(snippet), `Missing TestView AIR parity behavior: ${snippet}`);
}
for (const forbidden of [
    '"弹出菜单"',
    '"提示框"',
    '"隐藏提示框"',
    "播放 ${transition.name}",
]) {
    assert(
        !publishedTestControllerSource.includes(forbidden),
        `TestView controllerList must not inject synthetic debug/non-controller item: ${forbidden}`,
    );
}
for (const snippet of [
    "this.displayObject.offAll(Laya.Event.DISPLAY);",
    "override showPopup(",
    "override togglePopup(",
    "override hidePopup(",
    "override showTooltips(msg: string): void",
    "override showTooltipsWin(",
    "override hideTooltips(): void",
    "fgui.UIPackage.createObjectFromURL(url)",
]) {
    assert(publishedTestRootSource.includes(snippet), `Missing PublishedTestRoot isolated overlay behavior: ${snippet}`);
}
for (const snippet of [
    "setLibraryNodeIconResolver(",
    "this.treeInteraction?.setLibraryNodeIconResolver?.(",
    "private resolveTreeNodeIcon(",
    "private updateVisibleTreeThumbnails(",
    "private clearBlobIconsInTree(",
    "private visitTreeCells(",
    "if (!node.isFolder) return;",
    '"data-fairy-editor-library-tree-thumbnails"',
]) {
    assert(
        libraryControllerSource.includes(snippet) || projectTreeInteractionSource.includes(snippet),
        `Missing single-column treeView thumbnail wiring: ${snippet}`,
    );
}

for (const snippet of [
    "textField.displayObject.overflow = Laya.Text.ELLIPSIS;",
    "export function setOverflowButtonTitle(",
    "export function fitSingleRowButtons(",
    "list.layout = fgui.ListLayoutType.SingleRow;",
]) {
    assert(editorFormControlsSource.includes(snippet), `Missing shared text-overflow behavior: ${snippet}`);
}
for (const snippet of [
    "private fitEditingBar(",
    '"当前过渡没有时间轴动作。"',
    'name: "timelineAddAction"',
    'component: "FlatIconButton"',
    'component: "ToggleIconButton"',
    'component: "FlatIconButton_Check"',
    'TIMELINE_ACTION_ICONS',
    'timelineActionDivider',
]) {
    assert(timelinePanelSource.includes(snippet), `Missing Timeline native icon action bar wiring: ${snippet}`);
}
assert(
    !timelinePanelSource.includes("createInspectorButton("),
    "Timeline action bar must use native FlatIconButton/ToggleIconButton/FlatIconButton_Check instead of TextButton.",
);
assert(
    !timelinePanelSource.includes("this.view.height - 19"),
    "Timeline record button must stay in the top-left header bar instead of overlapping the bottom horizontal scrollbar.",
);
const timelineItemEditorSource = readSource("src/editor/dialogs/TimelineItemEditor.ts");
const timelinePathEditorSource = readSource("src/editor/dialogs/TimelinePathEditor.ts");
const relationGearEditorSource = readSource("src/editor/dialogs/RelationGearEditors.ts");
assert(
    editorFormControlsSource.includes("export function disposeGObject("),
    "EditorFormControls must export idempotent disposeGObject helper.",
);
assert(
    !timelineItemEditorSource.includes("activeCurveDialog?.dispose()"),
    "TimelineItemEditor must not double-dispose activeCurveDialog directly.",
);
assert(
    timelineItemEditorSource.includes("disposeGObject(activeCurveDialog)")
        && timelineItemEditorSource.includes("if (activeCurveDialog === opened) activeCurveDialog = null;"),
    "TimelineItemEditor must clear and safely dispose activeCurveDialog.",
);
assert(
    !timelinePathEditorSource.includes("dialog.dispose();")
        && timelinePathEditorSource.includes("options.onDispose?.();"),
    "TimelinePathEditor must close through pathLifecycle and notify onDispose.",
);
assert(
    !relationGearEditorSource.includes("curveDialog?.dispose()")
        && relationGearEditorSource.includes("disposeGObject(curveDialog)"),
    "RelationGearEditors must safely dispose curveDialog via disposeGObject.",
);
for (const snippet of ["fitSingleRowButtons(list);", "fitLayout(): void", "this.controllerTimeline.fitLayout();"]) {
    assert(editorShell.includes(snippet), `Controller panel must remain on one fitted row: ${snippet}`);
}
for (const snippet of [
    "populateLibrary(scrollSelectionIntoView = false)",
    "this.populateLibrary(true);",
    "setOverflowButtonTitle(item, result.label);",
    '"输入关键词搜索项目"',
]) {
    assert(projectExplorerModuleSource.includes(snippet), `Missing Explorer overflow behavior: ${snippet}`);
}
for (const snippet of [
    "private readonly favoritesEmptyState",
    "tree.selectNode(node, scrollSelectionIntoView)",
    "list.addSelection(index, scrollSelectionIntoView)",
    "this.favoritesEmptyState.visible = favoriteCount === 0;",
]) {
    assert(libraryControllerSource.includes(snippet), `Missing Library detail behavior: ${snippet}`);
}
assert(
    /private onLibraryTreeItemClick[\s\S]*?_expandedStatusInEvt[\s\S]*?node\.expanded = true;[\s\S]*?this\.library\.captureExpansionState\(\);[\s\S]*?this\.handleLibraryItemClick/.test(projectExplorerModuleSource),
    "Library package labels must expand before package selection refreshes the tree without hijacking arrow clicks.",
);
assert(!libraryControllerSource.includes(".asTree.clickToExpand = 1;"), "Library resource rows must remain stable across double-clicks.");
assert(projectTreeInteractionSource.includes("private setCellLabel("), "Tree cells must expose fitted labels and tooltips.");
assert(projectImportDialogSource.includes("setOverflowText(child.asTextField, text);"), "Import preview must ellipsize long paths with tooltips.");
assert(projectSettingsEditorSource.includes("setOverflowText(projectName.getTextField(), projectId);"), "Project ID must ellipsize with its complete value available as a tooltip.");
assert(controllerEditorsSource.includes("setRowLabel(row.getChild"), "Controller action rows must expose complete values.");
assert(inspectorCommandPanel.includes("setOverflowButtonTitle(title,"), "Inspector resource identity must preserve its complete title.");
for (const snippet of [
    'browserWorkspaceReauthorizeFolderMenu',
    'void this.workspaceLifecycle.reauthorizeFolder();',
    'browserWorkspaceCheckExternalMenu',
    'void this.workspaceLifecycle.checkExternalChanges();',
]) {
    assert(editorShellSource.includes(snippet), `Missing reachable workspace lifecycle action: ${snippet}`);
}
assert.equal(
    workspaceLifecycleModuleSource.match(/this\.recordSaveResult\(result\);/g)?.length,
    1,
    "Workspace save should record its result once.",
);
for (const [source, action] of [
    [authoringDialogsModuleSource, "toolbar:createButton"],
    [resourceAuthoringModuleSource, "toolbar:createPackage"],
]) {
    assert(source.includes(`chrome.registerActions(["${action}"]`), `${action} must be owned by its feature module.`);
    assert(!editorShellSource.includes(`register(["${action}"]`), `${action} must not remain owned by EditorShell.`);
}
assert(
    !authoringDialogsModuleSource.slice(
        authoringDialogsModuleSource.indexOf("export type AuthoringDialogsEvents"),
        authoringDialogsModuleSource.indexOf("export class EditorAuthoringDialogs"),
    ).includes("getSelectedPackage()"),
    "Authoring dialogs must read document selection from concrete services instead of proxying through EditorShell.",
);
assert(
    !resourceAuthoringModuleSource.slice(
        resourceAuthoringModuleSource.indexOf("export type ResourceAuthoringEvents"),
        resourceAuthoringModuleSource.indexOf("export class EditorResourceAuthoring"),
    ).includes("getSelectedPackage()"),
    "Resource authoring must read selection from concrete services instead of proxying through EditorShell.",
);
for (const snippet of [
    "populateHierarchy(): void",
    "refreshProjectSearch(): void",
    "refreshProjectReferences(): void",
    "toggleHierarchyExpansion(): void",
    "private bindViewActions(): void",
]) {
    assert(projectExplorerModuleSource.includes(snippet), `Project Explorer must own presentation wiring: ${snippet}`);
}
for (const snippet of [
    "private populateHierarchyFromSnapshot(): void",
    "private refreshProjectSearch(): void",
    "private refreshProjectReferences(): void",
    "private toggleHierarchyExpansion(): void",
]) {
    assert(!editorShellSource.includes(snippet), `EditorShell still owns Project Explorer presentation: ${snippet}`);
}
for (const snippet of [
    "bindDisplayListActions({",
    "async applyLibraryDrop(",
    "async applyHierarchyDrop(",
    "showHierarchyRenameDialog(): void",
    "toggleAllHierarchyLocks(): void",
    "copySelectedDisplayNodes(): boolean",
    "async pasteDisplayNodes(",
    "showReplaceObjectDialog(): void",
    "async deleteSelectedDisplayNodes(",
    "onAlignToolbarAction(",
    "showCustomArrangePanel(",
    "this.unbindSnapshotReset = this.session.onDidResetSnapshot",
    "this.viewUnbinders.splice(0).reverse()",
    "await Promise.allSettled([...this.inFlight])",
    'chrome.registerActions(["cut"]',
    'chrome.registerActions(["copy"]',
    'chrome.registerActions(["paste"]',
]) {
    assert(displayListAuthoringModuleSource.includes(snippet), `DisplayListAuthoring must own ${snippet}`);
}
for (const snippet of [
    "private displayNodeClipboard",
    "private customArrangePanel",
    "private async applyLibraryDrop(",
    "private async applyHierarchyDrop(",
    "private showHierarchyRenameDialog(",
    "private copySelectedDisplayNodes(",
    "private async pasteDisplayNodes(",
    "private async deleteSelectedDisplayNodes(",
    "private onAlignToolbarAction(",
]) {
    assert(!editorShellSource.includes(snippet), `EditorShell still owns display-list behavior: ${snippet}`);
}
assert(projectExplorerModuleSource.includes("bindDisplayListActions(actions: ProjectExplorerDisplayListActions)"));
assert(displayListAuthoringModuleSource.includes("context.onDeactivate(() => displayList.dispose())"));
assert(displayListAuthoringModuleSource.indexOf("context.onDeactivate(() => displayList.dispose())")
    < displayListAuthoringModuleSource.indexOf("displayList.activate();"));
assert(editorShellSource.includes("this.displayListAuthoring.duplicateSelectedDisplayNodes()"));
assert(editorShellSource.includes("this.displayListAuthoring.deleteSelectedDisplayNodes()"));
for (const removedProductDiagnostic of [
    "showCapabilitySummary",
    "showCommandHistory",
    "Command session diagnostics",
    "Browser editor capability",
    "Typed common properties; Save/Reload verified.",
]) {
    assert(!editorShell.includes(removedProductDiagnostic), `Product UI still exposes diagnostic copy: ${removedProductDiagnostic}`);
}
for (const desktopInspectorComponent of [
    "TitleBar",
    "InfoPropsPanel",
    "BasicPropsPanel",
    "TextPropsPanel",
    "EffectPropsPanel",
    "EtcPropsPanel",
    "MultiSelectionPanel",
]) {
    assert(
        inspectorCommandPanel.includes(`createObject("Builder", "${desktopInspectorComponent}")`),
        `Inspector must reuse Builder/${desktopInspectorComponent}.`,
    );
}
assert(inspectorCommandPanel.includes("titleBar.changeStateOnClick = false"));
assert(inspectorCommandPanel.includes("this.list.removeChild(panel)"));
assert(inspectorCommandPanel.includes("this.list.addChildAt(panel, this.list.getChildIndex(titleBar) + 1)"));
assert(inspectorCommandPanel.includes('input.on(Laya.Event.BLUR, this, this.emit, ["command:apply"])'));
assert(inspectorCommandPanel.includes('input.nativeInput.focus = false'));
assert(!inspectorCommandPanel.includes('"commandApply"'));
assert(!inspectorCommandPanel.includes('"commandUndo"'));
assert(browserPluginDialogSource.includes('createObject("Builder", "PlugInView")'));
assert(browserPluginDialogSource.includes('createObject("Builder", "ConsoleView")'));
assert(!browserPluginDialogSource.includes('createObject("Builder", "ChoosePackageDialog")'));
for (const label of ["安装插件…", "重新载入", "卸载", "权限：", "来源：", "复制所选", "复制全部"]) {
    assert(browserPluginDialogSource.includes(label), `Browser plugin manager/panel is missing visible label: ${label}`);
}
assert(
    browserPluginDialogSource.includes("titleField.ubbEnabled = false"),
    "Browser plugin panel must disable UBB parsing on untrusted plugin text.",
);
for (const snippet of [
    "browserPluginUninstallConfirmDialog",
    "browserPluginPermissionConfirmDialog",
    "pluginHost.uninstall(",
    "data-fairy-editor-plugin-reload-diff",
]) {
    assert(browserPluginsModuleSource.includes(snippet), `BrowserPluginsModule is missing wiring: ${snippet}`);
}
assert.equal(browserWorkspaceDiagnostics.evaluateBrowserStorageQuota(null, "opfs").level, "unavailable");
const okQuota = browserWorkspaceDiagnostics.evaluateBrowserStorageQuota({ usage: 20 * 1024 * 1024, quota: 1024 * 1024 * 1024 }, "opfs");
assert.equal(okQuota.level, "ok");
assert(okQuota.summary.includes("OPFS") && okQuota.summary.includes("20.0 MB"));
const warnQuota = browserWorkspaceDiagnostics.evaluateBrowserStorageQuota({ usage: 850 * 1024 * 1024, quota: 1000 * 1024 * 1024 }, "indexeddb");
assert.equal(warnQuota.level, "warning");
assert(warnQuota.summary.includes("IndexedDB"));
const criticalQuota = browserWorkspaceDiagnostics.evaluateBrowserStorageQuota({ usage: 995 * 1024 * 1024, quota: 1000 * 1024 * 1024 }, "opfs");
assert.equal(criticalQuota.level, "critical");

const quarantineGuidance = browserWorkspaceDiagnostics.classifyWorkspaceIssue({
    quarantineReason: "rollback failed",
    workspaceName: "Demo",
});
assert.equal(quarantineGuidance?.kind, "quarantine");
assert.equal(quarantineGuidance?.actions.canReimport, true);
assert.equal(quarantineGuidance?.actions.canSwitchWorkspace, true);
const lockGuidance = browserWorkspaceDiagnostics.classifyWorkspaceIssue({
    errorMessage: "EEXIST: Browser session lock is already held: @openfairygui/backend:opfs://demo/project.lock",
    workspaceName: "Demo",
});
assert.equal(lockGuidance?.kind, "lock_conflict");
assert.equal(lockGuidance?.actions.canRetryConnect, true);
assert.equal(lockGuidance?.actions.canSwitchWorkspace, true);
const quotaGuidance = browserWorkspaceDiagnostics.classifyWorkspaceIssue({
    errorMessage: "QuotaExceededError: The quota has been exceeded.",
});
assert.equal(quotaGuidance?.kind, "quota_exceeded");
const fidelityGuidance = browserWorkspaceDiagnostics.classifyWorkspaceIssue({
    errorMessage: "uam_fidelity_unsupported: source cannot be saved safely",
});
assert.equal(fidelityGuidance?.kind, "fidelity_unsupported");
assert.equal(browserWorkspaceDiagnostics.classifyWorkspaceIssue({ errorMessage: "random unrelated message" }), null);

const quickLanguageAudit = browserLanguageFiles.inspectBrowserLanguageCoverage({
    packages: [{
        id: "p1",
        name: "Main",
        resources: [{
            id: "c1",
            kind: "component",
            name: "Panel",
            component: {
                displayList: [
                    { id: "n1", kind: "text", name: "title", text: "Hello" },
                    { id: "n2", kind: "text", name: "sub", text: "World" },
                ],
            },
        }],
    }],
}, new Map([["p1c1-n1", "你好"]]));
assert.equal(quickLanguageAudit.translated, 1);
assert.equal(quickLanguageAudit.missing, 1);
assert(browserLanguageFiles.formatBrowserLanguageAuditSummary(quickLanguageAudit).includes("50%"));

assert(
    browserWorkspaceDialogSource.includes('createObject("Builder", "ConfirmDialog")')
    || browserWorkspaceDialogSource.includes("prepareFixedConfirmDialog("),
);
assert(browserWorkspaceDialogSource.includes('getItemURL("Builder", "RecentItem")'));
assert(!browserWorkspaceDialogSource.includes('createObject("Builder", "ChoosePackageDialog")'));
for (const label of ["浏览器工作区", "默认工作区", "[当前]", "[已隔离]", "Folder 绑定跟随当前工作区", "新建工作区…", "重新导入恢复…", "打开"]) {
    assert(browserWorkspaceDialogSource.includes(label), `Workspace dialog is missing product copy: ${label}`);
}
for (const snippet of [
    "showWorkspaceIssueGuidanceDialog",
    "data-fairy-editor-workspace-quota",
    "data-fairy-editor-workspace-guidance",
]) {
    assert(browserWorkspaceDialogSource.includes(snippet), `Workspace dialog is missing guidance wiring: ${snippet}`);
}
for (const snippet of [
    "检查译文…",
    "预览条目…",
    "预览差异…",
    "复制当前列表",
    "inspectBrowserLanguageCoverage",
    "titleField.ubbEnabled = false",
]) {
    assert(projectSettingsEditorSource.includes(snippet), `ProjectSettingsEditor is missing language audit wiring: ${snippet}`);
}
for (const snippet of [
    "classifyWorkspaceIssue",
    "data-fairy-editor-workspace-lock",
    "data-fairy-editor-workspace-guidance",
    "showWorkspaceIssueGuidance",
]) {
    assert(workspaceLifecycleModuleSource.includes(snippet), `WorkspaceLifecycleModule is missing diagnostics wiring: ${snippet}`);
}
for (const label of ["资源健康", "重复资源", "未使用资源", "名称冲突", "在资源库中定位", "全选", "反选", "清除"]) {
    assert(resourceHealthDialogSource.includes(label), `Resource health dialog is missing visible label: ${label}`);
}
assert(resourceHealthDialogSource.includes("dialog.centerOn(fgui.GRoot.inst, true)"));
for (const label of ["剪切", "复制", "粘贴", "搜索项目…", "显示资源库", "隐藏属性面板"]) {
    assert(editorMenuControllerSource.includes(label), `Desktop menu is missing localized label: ${label}`);
}
for (const copy of ["OPFS / IndexedDB", "Boundary:", "original dialog-confirm flow", "Runtime:"]) {
    assert(!projectImportDialogSource.includes(copy), `Project import still exposes implementation copy: ${copy}`);
}
for (const label of ["当前浏览器工作区", "工程文件：", "运行预览：", "保存时可写回所选文件夹"]) {
    assert(projectImportDialogSource.includes(label), `Project import is missing product copy: ${label}`);
}

for (const snippet of [
    "timelineCurvePlot",
    "timelineCurveAddPoint",
    "timelineCurveRemovePoint",
    "应用曲线",
    "isValidCustomEasePath(points)",
]) {
    assert(timelinePathEditor.includes(snippet), `Timeline visual curve editor wiring is missing: ${snippet}`);
}
for (const snippet of [
    "parseTimelinePathData",
    "stringifyTimelinePathData",
    "createDefaultCustomEasePath",
]) {
    assert(timelinePathData.includes(snippet), `Timeline path-data contract is missing: ${snippet}`);
}
assert(timelinePathEditor.includes("new fgui.GPath()"), "Timeline curve drawing must reuse the FairyGUI runtime path sampler.");

for (const removedInspectorHarness of [
    "appendResourceEditor",
    "appendResourceFolderEditor",
    "appendPackageActions",
    "appendComponentActions",
]) {
    assert(!inspectorCommandPanel.includes(removedInspectorHarness), `Inspector still exposes authoring harness: ${removedInspectorHarness}`);
}
for (const rawJsonUi of [
    "showModelJsonEditor",
    "showAuthoringControllerJsonEditor",
    "showAuthoringTransitionJsonEditor",
    "showSelectedTimelineItemJsonEditor",
    "Advanced item JSON",
    "Polygon points JSON",
    "Regular polygon distances JSON",
]) {
    assert(!editorShell.includes(rawJsonUi), `Product UI still exposes raw JSON editing: ${rawJsonUi}`);
}
assert(resourceAuthoringControllerSource.includes('"desktopMenuMoveComponent"'), "Component operations must live in the Resource menu.");
assert(editorShellSource.includes("private setTransientStatus(message: string): void"), "Transient UI status must not append Console entries.");
assert(editorShellSource.includes("list.removeChildrenToPool();"), "Start scene must replace upstream placeholder rows with live workspaces.");
assert(
    editorShellSource.includes("[url=create]创建浏览器工作区[/url]")
        && editorShellSource.includes("[url=open]导入项目...[/url]")
        && editorShellSource.includes("[url=open_folder]从文件夹导入...[/url]"),
    "Start scene links must be configured for browser workspace import.",
);
assert(
    editorShellSource.includes('this.mainView.getChild("userInfo").visible = false;')
        && editorShellSource.includes('this.toolbar.getChild("tbImport").tooltips = "导入项目";'),
    "MainView browser-only visibility and toolbar labels must be configured at runtime.",
);
assert(!editorShellConfig.includes('"workspace:bootstrapWorkspace"'), "Product actions must not expose sample-workspace bootstrap.");

assert(resourceAuthoringControllerSource.includes('selectedResource.type === "MiscResource"'), "Binary replace/remove must stay limited to misc resources.");
assert(resourceAuthoringControllerSource.includes('selectedResource?.type === "Component"'), "Component actions must follow the selected snapshot resource type.");
assert(mainSource.includes('fgui.UIConfig.tooltipsWin = "ui://Basic/TooltipsWin";'), "Desktop hover tooltips must use the published Basic tooltip window.");
assert(
    editorUiExtensions.includes("export class EditorIconLoader extends fgui.GLoader")
        && editorUiExtensions.includes('if (this.name !== "icon") return;')
        && editorUiExtensions.includes("this.fill = fgui.LoaderFillType.Scale;")
        && editorUiExtensions.includes("this.shrinkOnly = true;")
        && editorUiExtensions.includes("fgui.UIObjectFactory.setLoaderExtension(EditorIconLoader);"),
    "Editor icon loaders must scale safely through the runtime factory extension.",
);
assert(
    editorUiExtensions.includes("title.ensureSizeCorrect();")
        && editorUiExtensions.includes("Math.ceil(title.textWidth) + 10"),
    "Tooltip text must drive its runtime window size.",
);
assert(
    editorUiExtensions.includes("fgui.Window.prototype.show = function(this: fgui.Window): void")
        && editorUiExtensions.includes("this.centerOn(fgui.GRoot.inst, true);"),
    "Editor windows must center automatically when shown.",
);
for (const snippet of [
    'this.createPanel("ViewGrid", "desktopLibraryDock")',
    '["资源", "library", "panel_lib"]',
    '["收藏", "favorites", "panel_favorite"]',
    '["搜索", "search", "panel_search"]',
    'this.chrome.libraryDock.getChild("tab2")',
    "library.width * this.preferredLibraryTreeRatio",
    "slider.y - list.y",
]) {
    assert(editorShell.includes(snippet), `Desktop LibraryView alignment is missing: ${snippet}`);
}
for (const snippet of [
    'btnTwoColumn").asButton.selected = false',
    'list.visible = separator.visible = slider.visible = twoColumn',
    'this.listenClick(this.chrome.panels.library.getChild("btnCollapseAll"), this.collapseLibrary)',
    'data-fairy-editor-library-columns',
]) {
    assert(editorShell.includes(snippet), `Desktop single-column LibraryView behavior is missing: ${snippet}`);
}
for (const icon of ["icon_component", "icon_font", "icon_image", "icon_misc", "icon_movieclip", "icon_sound"]) {
    assert(libraryControllerSource.includes(`${icon}"`), `Library resource icon mapping is missing: ${icon}`);
}
assert(
    projectTreeInteractionSource.includes('cell.icon = icon ? fgui.UIPackage.getItemURL("Builder"'),
    "Library tree rows must assign and clear their desktop resource icons.",
);
assert(
    mainSource.indexOf("registerEditorUiExtensions();")
        < mainSource.indexOf('fgui.UIPackage.createObject("Builder", "MainView")'),
    "Editor UI extensions must be registered before MainView constructs package children.",
);
for (const url of [
    "ui://Basic/TextInput",
    "ui://Basic/TextArea",
    "ui://Basic/ResourceInput",
    "ui://Basic/NumericInput",
    "ui://Basic/XYInput",
    "ui://Builder/CustomArrangePanel",
    "ui://Builder/ConsoleView_item",
]) {
    assert(editorUiExtensions.includes(`setExtension("${url}"`), `Missing editor UI extension registration for ${url}.`);
}
assert(
    editorUiExtensions.includes("export class EditorCustomArrangePanel extends fgui.GComponent")
        && editorUiExtensions.includes("protected override onConstruct(): void"),
    "Plain GComponent extensions must initialize through the Laya FairyGUI onConstruct lifecycle.",
);
assert(
    !editorShellSource.includes('getChild("columnCount").asLabel.title')
        && !editorShellSource.includes('getController("type").selectedIndex = levelIndex'),
    "Custom arrange and console item internals must remain encapsulated by editor UI extensions.",
);
assert(
    inspectorCommandPanel.includes("createInspectorNumericInput")
        && !editorShellSource.includes("Number(input.text.trim())"),
    "Inspector numeric parsing must use the registered NumericInput extension.",
);

assert(
    runtimePreview.includes("playFirstTransition(): { ok: boolean; transitionName?: string }"),
    "Missing runtime transition preview action.",
);
assert(runtimePreview.includes("this.previewRoot?.getTransitionAt(0)"), "Transition preview must target the published runtime root.");
assert(
    runtimePreview.includes("playTransition(name: string): { ok: boolean; transitionName?: string }"),
    "Missing selected runtime transition preview action.",
);
assert(
    runtimePreview.includes("this.previewRoot?.getTransition(name)"),
    "Selected transition preview must resolve against the published runtime root.",
);
assert(
    runtimePreview.includes("requiresRuntimePublish(): boolean"),
    "Published test mode must honor the runtime publish-required boundary.",
);
const runtimeListProjectionStart = runtimePreview.indexOf("} else if (object instanceof fgui.GList && snapshotState.listProperties) {");
const runtimeListProjectionEnd = runtimePreview.indexOf("} else if (object instanceof fgui.GTextField) {", runtimeListProjectionStart);
assert(runtimeListProjectionStart >= 0 && runtimeListProjectionEnd > runtimeListProjectionStart);
assert(
    !runtimePreview.slice(runtimeListProjectionStart, runtimeListProjectionEnd).includes("this.runtimePublishRequired = true"),
    "Loading an unchanged published list must not require another Publish.",
);

for (const snippet of [
    "export function prepareImageRename(",
    "export function prepareAddPackage(",
    "export function prepareRenamePackage(",
    "export function prepareRemovePackage(",
    "export function prepareAddComponent(",
    "export function prepareSetComponentSize(",
    "export function prepareMoveComponent(",
    "export function prepareRemoveComponent(",
    "export function prepareResourceRename(",
    "export function prepareDuplicateAssetResource(",
    "export function prepareImportImageResource(",
    "export function prepareSetImageResourceProps(",
    "export function readImageResourceProps(",
    "export function prepareImportMovieClipResource(",
    "export function prepareUpdateMovieClipResource(",
    "export function parseMovieClipJta(",
    "export function findOpaqueBounds(",
    "export function prepareImportBitmapFontResources(",
    "export function prepareImportSoundResource(",
    "export function prepareReplaceAssetBytes(",
    "export function prepareRemoveAssetResource(",
    "export function prepareAddBinaryResource(",
    "export function prepareReplaceBinaryResource(",
    "export function prepareRemoveBinaryResource(",
    "export function inspectComponent(",
    "export function inspectDisplayNode(",
    "export function getDisplayNodeRelationModel(",
    "export function prepareUpdateDisplayNodeRelations(",
    "export function getDisplayNodeGearEditorModel(",
    "export function createTypedGearModel(",
    "export function prepareUpdateDisplayNodeGears(",
    "export function displayNodeSupportsGearKind(",
    "export function prepareMoveDisplayNode(",
    "export function createDisplayNodeClipboard(",
    "export function preparePasteDisplayNodes(",
    "export function prepareReplaceDisplayNodes(",
    "export function preparePlaceResourceDisplayNode(",
    "export function prepareAddPrimitiveDisplayNode(",
    "export function getControllerModel(",
    "export function prepareUpdateControllerModel(",
    "export function insertControllerPageDraft(",
    "export function removeControllerPageDraft(",
    "export function moveControllerPageDraft(",
    "export function createControllerActionDraft(",
    "export function removeControllerActionDraft(",
    "export function moveControllerActionDraft(",
    "export function getTransitionModel(",
    "export function prepareUpdateTransitionModel(",
    "export function getGearModel(",
    "export function prepareAddGenericGear(",
    "export function prepareUpdateGenericGearModel(",
    "export function prepareRemoveGenericGear(",
    "export function prepareUpdateController(",
    "export function prepareAddController(",
    "export function prepareRemoveController(",
    "export function prepareUpdateTransition(",
    "export function prepareDuplicateTransitionItem(",
    "export function prepareAddTransitionItemModel(",
    "export function createTransitionItemModel(",
    "export function prepareRemoveTransitionItem(",
    "export function prepareUpdateTransitionItemModel(",
    "export function prepareUpdateTransitionItemTiming(",
    "export function prepareAddTransition(",
    "export function prepareRemoveTransition(",
    "export function prepareUpdateLookGear(",
    "export function prepareAddLookGear(",
    "export function prepareRemoveLookGear(",
    "export interface BinaryFileInput",
    "fileInput: BinaryFileInput",
    "new Uint8Array(normalizedFile.sourceBytes)",
    "path: \"/imported/images/\"",
    "path: \"/imported/sounds/\"",
    "image: {",
    "export function prepareAddNonLookGear(",
    "export function prepareUpdateNonLookGear(",
    "export function prepareRemoveNonLookGear(",
    "kind: \"addResource\"",
    "kind: \"setImageResourceProps\"",
    "kind: \"replaceResourceBytes\"",
    "kind: \"removeResource\"",
    "kind: \"addPackage\"",
    "kind: \"renamePackage\"",
    "kind: \"removePackage\"",
    "kind: \"addComponent\"",
    "kind: \"moveComponent\"",
    "kind: \"removeComponent\"",
    "kind: \"addGear\"",
    "kind: \"updateGear\"",
    "kind: \"removeGear\"",
]) {
    assert(authoringTransactions.includes(snippet), `Missing Phase 9 transaction preparation: ${snippet}`);
}
assert(!authoringTransactions.includes("controllers?.[0]"), "Phase 9 controller actions must require an exact selected name.");
assert(!authoringTransactions.includes("transitions?.[0]"), "Phase 9 transition actions must require an exact selected name.");
assert(!authoringTransactions.includes("new Uint8Array([1, 9, 2, 9])"), "Binary add must not use placeholder bytes.");
assert(!authoringTransactions.includes("new Uint8Array([9, 2, 9, 1])"), "Binary replace must not use placeholder bytes.");
assert(!authoringTransactions.includes("cross_package_resource_placement_unsupported"), "Hydrated cross-package image and MovieClip placement must copy the resource instead of rejecting it.");
assert(authoringTransactions.includes("transition_dangling_target"), "Dangling transition targets must be explicitly guarded.");
assert(authoringTransactions.includes("operations:"), "Reorder/reparent and controller cascade must use an atomic transaction batch.");
assert(authoringTransactions.includes("prepareDetachDisplayNodes"), "Multi-node delete must use one atomic detach/attach batch.");
assert(authoringTransactions.includes("resourceId: selector.componentResourceId"), "Component lifecycle must resolve its resource selector before preparing a transaction.");
assert(authoringTransactions.includes("findComponentMoveReferenceRewrites"), "Component moves must prepare explicit inbound-reference rewrites.");
assert(authoringTransactions.includes("component_reference_rewrite_unsupported"), "Unsupported derived component references must stay closed.");
assert(
    authoringTransactions.includes('const encodedReference = `ui://${selector.packageId}`')
        && authoringTransactions.includes("detach-package-reference")
        && authoringTransactions.includes("attach-package-reference-undo"),
    "Package removal must reject encoded dependencies and atomically detach/restore direct display references.",
);
assert(
    authoringTransactions.includes("const incomingReferences = findComponentMoveReferenceRewrites(")
        && authoringTransactions.includes("detach-component-reference")
        && authoringTransactions.includes("attach-component-reference-undo"),
    "Component removal must atomically detach and restore incoming references.",
);
assert(authoringTransactions.includes("prepareSetComponentProperties"), "Component root properties must use one reversible transaction.");
assert(authoringTransactions.includes("readComponentProperties"), "Component root properties must preserve fields outside the current panel.");
assert(phase6Adapter.includes("transaction.operations?.length"), "The command adapter must submit Phase 9 transaction batches atomically.");
assert(phase6Adapter.includes("entry.inverseOperations"), "The command adapter must undo transaction batches atomically.");
assert(phase6Adapter.includes("entry.forwardOperations"), "The command adapter must redo transaction batches atomically.");
assert(phase6Adapter.includes("applySetDisplayNodePropsGroupWithRuntime"), "Multi-select display edits must share one command group.");
assert(phase6Adapter.includes("currentStateId !== this.savedStateId"), "Dirty state must follow the save checkpoint identity.");
assert(phase6Adapter.includes("this.savedStateId = stateId"), "Saving must move the captured checkpoint without clearing Undo.");
assert(phase7Bridge.includes("resource: summarizeNodeResourceReference(node, operation.selector.packageId)"), "Save/reload must verify rewritten component resource references.");
assert(phase7Bridge.includes("relations: summarizeNodeRelations(node)"), "Save/reload must verify attached display-node relations.");
assert(phase7Bridge.includes("actual.customData === expected.customData"), "Save/reload must verify custom display-node data.");
assert(phase7Bridge.includes("packageId === ownerPackageId ? undefined"), "Save/reload must normalize local resource references while keeping cross-package references strict.");
assert(phase7Bridge.includes('kind: "transactionBatch"'), "Save/reload must retain every operation in an atomic transaction batch.");
assert(phase7Bridge.includes("verifyTransactionBatchTarget"), "Save/reload must verify all transaction batch targets after reload.");
assert(phase7Bridge.includes('entity: "package"'), "Save/reload must verify package lifecycle targets.");
assert(phase7Bridge.includes('entity: "component"'), "Save/reload must verify component lifecycle targets.");
assert(phase7Bridge.includes("normalizeControllerForComparison"), "Controller action save targets must use source-fidelity normalization.");
assert(phase7Bridge.includes("delete action.name"), "Controller action save targets must ignore non-persisted action names.");
assert(
    phase7Bridge.includes("normalizeLatestTransactionOperations(this.workingProject, operations)"),
    "Browser transaction apply must normalize the exact alpha29 operation batch before backend apply.",
);
assert(phase7Prepare.includes("export { publishBrowser } from '@openfairygui/functions/web';"), "Phase 7 bundle must expose browser publish.");
for (const snippet of [
    "const bootstrap = await this.bootstrapWorkspace()",
    "publishRuntimeBundleInternal(",
    "sourceFileSystem: this.fileSystem",
    "outputFileSystem: memoryOutput ? memoryOutput.adapter : adapter",
    'const output = isLayaPreviewTarget ? ".fairygui-runtime" : targetProjectType;',
    "await adapter.writeFile(manifestPath",
]) {
    assert(phase7Bridge.includes(snippet), `Missing browser runtime publish wiring: ${snippet}`);
}
assert(editorShell.includes("Browser publish blocked: save changes first."), "Dirty browser publish must require a saved checkpoint.");
assert(authoringPreviewModuleSource.includes("this.controller.resetRuntimePackages()"), "Successful browser publish must unload stale runtime packages.");

for (const snippet of [
    "export async function pickBrowserFile(",
    'input.type = "file"',
    "input.dataset.fairyEditorFilePicker = debugName",
    "if (isDirectoryPickerCancelled(error)) throw error;",
    "Intercepted by Page.setInterceptFileChooserDialog",
]) {
    assert(browserProjectImport.includes(snippet), `Missing native file picker wiring: ${snippet}`);
}

for (const snippet of [
    "onPreviewObjectMouseDown",
    "Laya.Event.MOUSE_MOVE",
    "Laya.Event.MOUSE_UP",
    "resolveDesktopCanvasDragPosition",
    "getDesktopCanvasMarqueeSelection",
    "commitMarqueeSelection",
    "event.altKey",
    "selectedNodeIds",
    "state.items.map",
    "onResizeHandleMouseDown",
    "commitNodeResize",
    "resolveDesktopCanvasDirectionalResize",
    "resolveDesktopCanvasGroupBoundsResize",
    "RESIZE_HANDLE_SPECS",
    "onStageMouseWheel",
    "EditingVerticesBar",
    "startInlineTextEdit",
    "onRotateHandleMouseDown",
    "commitNodeRotation",
    "resolveDesktopCanvasRotation",
    "resolveDesktopCanvasGroupRotation",
    "onPivotHandleMouseDown",
    "commitNodePivot",
    "resolveDesktopCanvasPivot",
    "onGraphPointHandleMouseDown",
    "commitGraphPoints",
    "RuntimePreviewGraphPointState",
    "runtimePreviewGraphPointHandle",
    "snapDesktopCanvasValue",
    "snapVerticalGuide",
    "adjustZoom(",
    "RuntimePreviewPanState",
    "setPanShortcutActive",
    "cancelActiveInteraction",
    "hasCanvasFocus",
    "onStageMouseDown",
    "resolveAuthoringDropPoint(",
    "setCreationMode(",
    "RuntimePreviewOpenNodeHandler",
    "RuntimePreviewContextMenuHandler",
    "Laya.Event.RIGHT_MOUSE_DOWN",
    "this.onContextMenu()",
    "DOUBLE_CLICK_INTERVAL_MS",
    "this.onOpenNode(node.id)",
]) {
    assert(runtimePreview.includes(snippet), `Missing desktop canvas preview interaction: ${snippet}`);
}
assert(runtimePreview.includes("projectAuthoringSnapshot("), "Runtime preview must use the explicit authoring projection planner.");
assert(
    runtimePreview.includes("for (let index = 0; index < root.numChildren; index += 1)")
        && runtimePreview.includes("this.previewObjects.set(object.id, object)")
        && runtimePreview.includes("this.runtimePublishRequired = true;"),
    "Authoring projection must track and hide published runtime children removed from the UAM snapshot.",
);
assert(
    editorShell.includes('selectionChanged ? "refresh-runtime-preview" : invalidation'),
    "Selection-changing structural commands must refresh runtime and then project the synchronized UAM snapshot.",
);
for (const snippet of [
    "AUTHORING_PREVIEW_PROJECTION_MATRIX",
    "export type ProjectionInvalidation",
    'attachDisplayNode: "live-structure"',
    'updateController: "live-model"',
    'replaceResourceBytes: "publish-required"',
    'setImageResourceProps: "publish-required"',
    'runtimeStatus: "current" | "publish-required"',
]) {
    assert(previewProjection.includes(snippet), `Missing authoring preview projection boundary: ${snippet}`);
}
for (const snippet of [
    "synchronizeAuthoringObjects",
    "createAuthoringProxy",
    "authoringProxyIds",
    "publishedRuntimeNodeOrder",
    "runtimePublishRequired",
    "projectedComponent",
    "new fgui.GComponent()",
    "this.previewRoot?.setSize(Math.max(1, component.width), Math.max(1, component.height))",
    "this.projectedComponent?.bgColorEnabled",
    'this.componentCanvasBackground.drawRect(0, "#000000", componentColor)',
    "keep authoring usable with the default font until Publish refreshes stale bitmap-font assets",
]) {
    assert(runtimePreview.includes(snippet), `Missing Authoring Canvas v2 projection: ${snippet}`);
}
assert(!previewProjection.includes('status: "stale"'), "Authoring canvas must not become stale for supported UAM operations.");
for (const snippet of [
    "commitPositions",
    "nudgeSelectedNodes",
    "applyPositions",
    "commitTransforms",
    "applyTransforms",
    "group scale",
    "data-fairy-editor-canvas-size",
    "ALIGN_TOOLBAR_ACTIONS",
    "CUSTOM_ARRANGE_ACTIONS",
    "onAlignToolbarAction(",
    "showCustomArrangePanel(",
    "applyCustomArrange(): void",
    "CustomArrangePanel",
    "data-fairy-editor-canvas-arrange",
    "resolveDesktopCanvasAlignment(",
    "resolveDesktopCanvasCustomArrange(",
    "data-fairy-editor-canvas-align",
    "commitRotations",
    "applyRotations",
    "commitPivot",
    "applyPivot",
    "commitGraphPoints",
    "applyGraphPoints",
    "data-fairy-editor-canvas-graph-point",
    "canvas group rotate",
    "data-fairy-editor-canvas-rotation",
    "data-fairy-editor-canvas-pivot",
    "data-fairy-editor-canvas-snap",
    "runtimePreview.adjustZoom",
    "data-fairy-editor-canvas-zoom",
    "data-fairy-editor-canvas-pan",
    "data-fairy-editor-canvas-tool",
    "Laya.Event.KEY_UP",
    "setPanShortcutActive(true)",
    "setDesktopPanTool",
    "selectedDisplayNodeIds",
    "resolveCommandTargetSelection",
    "applyDisplayNodePropsCommands",
    "applySetDisplayNodePropsGroupWithRuntime",
    "appendMultiSelectionEditor",
    "applyMultiSelectionCommand",
    'appendSection("MultiSelection", "多选属性", panel, lineWidth)',
    "data-fairy-editor-multi-inspector",
    "data-fairy-editor-canvas-selection-count",
    "data-fairy-editor-canvas-interaction",
    "getDesktopCanvasNudge",
]) {
    assert(editorShell.includes(snippet), `Missing desktop canvas command wiring: ${snippet}`);
}
for (const snippet of [
    "DESKTOP_CANVAS_DRAG_THRESHOLD",
    "hasDesktopCanvasDragMoved",
    "resolveDesktopCanvasDragPosition",
    "getDesktopCanvasNudge",
    "getDesktopCanvasBounds",
    "resolveDesktopCanvasGroupResize",
    "snapDesktopCanvasValue",
    "resolveDesktopCanvasRotation",
    "resolveDesktopCanvasPivot",
    "resolveDesktopCanvasGraphPoint",
    "resolveDesktopCanvasSharedValue",
    "resolveDesktopCanvasAlignment",
    "inferDesktopCanvasSpacing",
    "inferDesktopCanvasColumnCount",
    "resolveDesktopCanvasCustomArrange",
]) {
    assert(desktopCanvasInteraction.includes(snippet), `Missing desktop canvas interaction contract: ${snippet}`);
}
for (const snippet of [
    "resolveDesktopHierarchyDropIndex",
    "sourceIndex < targetIndex",
    "index === sourceIndex ? null",
]) {
    assert(desktopHierarchyInteraction.includes(snippet), `Missing desktop hierarchy interaction contract: ${snippet}`);
}
for (const snippet of [
    "private readonly hierarchyDock",
    "private createHierarchyDock(): fgui.GComponent",
    '["显示列表", "hierarchy", "panel_hierarchy"]',
    '["动效", "transition", "panel_transitions"]',
    "private appendHierarchyNodes(",
    "child.group !== parentGroupId",
    "toggleAllHierarchyLocks(): void",
    "private handleHierarchyKey(event: Laya.Event): boolean",
    "private getHierarchySearchVisibleIds(",
    "showHierarchyRenameDialog(): void",
    "private toggleAllHierarchyVisibility(): void",
    "prepareRenameDisplayNode(",
]) {
    assert(editorShell.includes(snippet), `Missing desktop display-list alignment wiring: ${snippet}`);
}
assert(
    !editorShellSource.includes('const rootNode = this.createTreeNode(true, selectedComponent.name);'),
    "Desktop display list must not render the active component as a synthetic root row",
);
for (const snippet of [
    "MIN_HIERARCHY_DOCK_HEIGHT = 122",
    'hierarchyDock.getChild("content").asCom',
    'this.formatBounds(hierarchyDock)',
]) {
    assert(desktopLayoutControllerSource.includes(snippet), `Missing hierarchy dock layout contract: ${snippet}`);
}
for (const snippet of [
    "cell.icon = icon ?",
    'cell.getChild("lock")?.asButton',
    'cell.getChild("status")?.asButton',
    "lock.selected = data?.locked === true",
    "status.selected = data?.hidden === true",
    "toggleHierarchyNodeLock(data: HierarchyItemData): void",
    "toggleHierarchyNodeHidden(data: HierarchyItemData): void",
]) {
    assert(projectTreeInteractionSource.includes(snippet), `Missing hierarchy row rendering contract: ${snippet}`);
}
for (const snippet of [
    "export function prepareRenameDisplayNode(",
    'kind: "detachDisplayNode"',
    'kind: "attachDisplayNode"',
]) {
    assert(authoringTransactions.includes(snippet), `Missing atomic display-node rename contract: ${snippet}`);
}
for (const snippet of [
    "setEditorHiddenNodeIds(nodeIds: Iterable<string>): void",
    "setShowAllInvisibleNodes(enabled: boolean): void",
]) {
    assert(runtimePreview.includes(snippet), `Missing editor-only display visibility contract: ${snippet}`);
}
for (const snippet of [
    "openDesktopDocumentTab",
    "closeDesktopDocumentTab",
    "cycleDesktopDocumentTab",
    "reconcileDesktopDocumentTabs",
    "resolveDesktopReferencedComponentTab",
]) {
    assert(desktopDocumentTabs.includes(snippet), `Missing desktop document tab contract: ${snippet}`);
}
for (const snippet of [
    "private onTabClick(",
    "private onDocumentTabClose(",
    "private activateDocumentTab(",
    "data-fairy-editor-document-tab-count",
    "openDocuments:",
    "private openReferencedComponent(",
    "data-fairy-editor-open-reference",
    "async duplicateSelectedDisplayNodes(",
    "async deleteSelectedDisplayNodes(",
    "data-fairy-editor-display-node-duplicate",
    "data-fairy-editor-display-node-delete",
]) {
    assert(editorShell.includes(snippet), `Missing desktop document tab wiring: ${snippet}`);
}
assert(
    editorShell.includes("const selectedTargets = shareComponent ? targets : [lastTarget]"),
    "Cross-component Undo/Redo must select the surviving attach target.",
);
const canvasPointerMove = runtimePreview.slice(
    runtimePreview.indexOf("private onPreviewObjectMouseMove"),
    runtimePreview.indexOf("private onPreviewObjectMouseUp"),
);
assert(
    !canvasPointerMove.includes("onMoveNode"),
    "Pointer move must update only the temporary preview, not submit transactions.",
);
const canvasPointerUp = runtimePreview.slice(
    runtimePreview.indexOf("private onPreviewObjectMouseUp"),
    runtimePreview.indexOf("private async commitNodeDrag"),
);
assert(
    canvasPointerUp.includes("commitNodeDrag"),
    "Pointer up must commit the final canvas drag position.",
);
const timelinePointerMove = timelinePanelSource.slice(
    timelinePanelSource.indexOf("private onTimelineDragMouseMove"),
    timelinePanelSource.indexOf("private onTimelineDragMouseUp"),
);
assert(
    !timelinePointerMove.includes("applyAuthoringPreparation"),
    "Timeline pointer move must update only the temporary range.",
);
const timelinePointerUp = timelinePanelSource.slice(
    timelinePanelSource.indexOf("private onTimelineDragMouseUp"),
    timelinePanelSource.indexOf("}", timelinePanelSource.indexOf("private onTimelineDragMouseUp")) + 1,
);
assert(
    timelinePointerUp.includes("callbacks.onTimingChange"),
    "Timeline pointer up must commit exactly one transition update.",
);
const stageKeyDown = editorShell.slice(
    editorShell.indexOf("private onStageKeyDown"),
    editorShell.indexOf("private onMenuItemClick"),
);
assert(
    stageKeyDown.includes("runtimePreview.hasCanvasFocus()"),
    "Arrow-key nudge must be scoped to canvas focus.",
);
const displayPropsApply = projectSessionModuleSource.slice(
    projectSessionModuleSource.indexOf("async applyDisplayNodePropsNow"),
    projectSessionModuleSource.indexOf("async undoNow"),
);
assert(
    displayPropsApply.includes("this.syncCommandResult(result, notify)"),
    "Low-risk apply must synchronize the project session snapshot.",
);
const displayPropsUndo = projectSessionModuleSource.slice(
    projectSessionModuleSource.indexOf("async undoNow"),
    projectSessionModuleSource.indexOf("async saveWorkspaceNow"),
);
assert(
    displayPropsUndo.includes("this.syncCommandResult(")
        && projectSessionModuleSource.includes("this.liveSessionBridge.getProjectSnapshot()"),
    "Low-risk undo/redo must synchronize the project session snapshot from the live bridge.",
);
const authoringPreparation = editorShellSource.slice(
    editorShellSource.indexOf("private async applyAuthoringPreparation"),
    editorShellSource.indexOf("private refreshPreviewForSelectedNode"),
);
assert(authoringPreparation.includes("this.liveSessionBridge.captureSessionIdentity()"));
assert(projectSessionModuleSource.includes("this.liveSessionBridge.isSessionIdentityCurrent(identity)"));
assert(editorShell.includes("Operation cancelled because the project changed while it was queued."));
assert((editorShell.match(/applyAuthoringPreparation\(preparation, preparationIdentity\)/g) || []).length >= 9);
assert(displayListAuthoringModuleSource.includes("const preparation = prepareDetachDisplayNodes("));
assert(!editorShell.includes("let preparation: HighRiskTransactionPreparation | null = null;"));
for (const passThrough of [
    "populateInspectorForCurrentSelection",
    "clearInspectorActionButtons",
    "private readAuthoringText",
    "private get inspectorDockVisible",
    "private get selectedControllerName",
    "private set selectedControllerName",
    "private get selectedTransitionName",
    "private set selectedTransitionName",
]) assert(!editorShellSource.includes(passThrough), `Pure pass-through must stay removed: ${passThrough}`);
const projectRefreshStart = editorShellSource.indexOf("private async refreshProjectSnapshot");
const projectRefreshEnd = editorShellSource.indexOf("private showBrowserWorkspaceSelector", projectRefreshStart);
assert(projectRefreshStart >= 0 && projectRefreshEnd > projectRefreshStart, "Project refresh verifier markers are stale.");
const projectRefresh = editorShellSource.slice(projectRefreshStart, projectRefreshEnd);
assert(projectRefresh.includes("enqueueAuthoringOperation"));
assert(projectRefresh.includes("applyLiveProjectSnapshot(snapshot)"));
assert(!projectRefresh.includes("commandAdapter.reset"));
const projectReset = projectSessionModuleSource.slice(
    projectSessionModuleSource.indexOf("resetSnapshot("),
    projectSessionModuleSource.indexOf("syncSnapshot("),
);
assert(projectReset.includes("commandAdapter.reset(snapshot, revision)"));
const browserPublish = projectTransferModuleSource.slice(
    projectTransferModuleSource.indexOf("createRuntimePublishModule"),
);
assert(browserPublish.includes("if (!session.commandAdapter.isLiveSessionAligned())"));
assert(browserPublish.includes("workspace.invalidateRuntime(true)"));
assert(browserPublish.includes("const inFlight = new Set<Promise<unknown>>()"));
assert(browserPublish.includes("await Promise.allSettled([...inFlight])"));
assert(browserPublish.includes("const identity = session.liveSessionBridge.captureSessionIdentity()"));
assert(browserPublish.includes("session.liveSessionBridge.isSessionIdentityCurrent(identity)"));
assert(browserPublish.includes("const requestedPackageId = document.activeDocument.getPackage(session.snapshot)?.id"));
assert(
    browserPublish.indexOf("captureSessionIdentity()") < browserPublish.indexOf("session.runExclusive(async () =>"),
    "Runtime publish must bind the request to its click-time session before entering the queue.",
);
const browserSaveStart = workspaceLifecycleModuleSource.indexOf("private async saveNow");
const browserSaveEnd = workspaceLifecycleModuleSource.indexOf("private async switchNow", browserSaveStart);
assert(browserSaveStart >= 0 && browserSaveEnd > browserSaveStart, "Workspace save verifier markers are stale.");
const browserSave = workspaceLifecycleModuleSource.slice(browserSaveStart, browserSaveEnd);
assert(browserSave.includes("this.session.saveWorkspaceNow(this.createSaveTarget())"));
const sessionSave = projectSessionModuleSource.slice(
    projectSessionModuleSource.indexOf("saveWorkspaceNow("),
    projectSessionModuleSource.indexOf("runExclusive<T>"),
);
assert(sessionSave.includes("getCurrentStateId()"));
assert(sessionSave.includes("markSaved(checkpointStateId)"));
assert(sessionSave.includes("result.results.save.revision === checkpointRevision"));
for (const queued of [
    "this.session.runExclusive(() => this.initializeNow(",
    "this.session.runExclusive(() => this.saveNow(",
    "this.session.runExclusive(() => this.createNow(name)",
    "this.session.runExclusive(() => this.switchNow(entry)",
    "this.session.runExclusive(() => this.closeNow(",
    "this.session.runExclusive(() => this.importWorkspaceNow(",
]) assert(workspaceLifecycleModuleSource.includes(queued), `Workspace operation must use the session queue: ${queued}`);
assert(workspaceLifecycleModuleSource.includes("this.session.workspaceLifecycle.createWorkspace(name)"));
const createWorkspaceStart = workspaceLifecycleControllerSource.indexOf("async createWorkspace(name:");
const createWorkspaceEnd = workspaceLifecycleControllerSource.indexOf("async switchWorkspace", createWorkspaceStart);
assert(createWorkspaceStart >= 0 && createWorkspaceEnd > createWorkspaceStart);
const createWorkspace = workspaceLifecycleControllerSource.slice(createWorkspaceStart, createWorkspaceEnd);
assert(
    createWorkspace.indexOf("await this.coordinator.switchWorkspace") < createWorkspace.indexOf("this.currentRegistry ="),
    "A new recent workspace must only be committed after its storage switch succeeds.",
);
assert(!workspaceLifecycleControllerSource.includes("addWorkspace(name:"));
const reauthorizeStart = workspaceLifecycleModuleSource.indexOf("reauthorizeFolder(): Promise<void>");
const reauthorizeEnd = workspaceLifecycleModuleSource.indexOf("checkExternalChanges(): Promise<void>", reauthorizeStart);
assert(reauthorizeStart >= 0 && reauthorizeEnd > reauthorizeStart);
const reauthorize = workspaceLifecycleModuleSource.slice(reauthorizeStart, reauthorizeEnd);
assert(reauthorize.includes("this.reauthorizeFolderNow()") && !reauthorize.includes("runExclusive"));
for (const transition of ["switch", "close", "import"]) {
    assert(
        workspaceLifecycleModuleSource.includes(`guardTransition("${transition}"`),
        `${transition} must share the dirty workspace-transition guard.`,
    );
}
const closeStart = workspaceLifecycleModuleSource.indexOf("private async closeNow");
const closeEnd = workspaceLifecycleModuleSource.indexOf("private async reauthorizeFolderNow", closeStart);
const closeWorkspace = workspaceLifecycleModuleSource.slice(closeStart, closeEnd);
assert(closeWorkspace.includes("this.session.clearSnapshot()"));
assert(closeWorkspace.includes("this.document.reset()"));
assert(closeWorkspace.includes("this.recordSessionState(this.session.liveSessionBridge.getState())"));
assert(projectSessionModuleSource.includes("this.commandAdapter.clear()"));
assert(phase6Adapter.includes("clear(): void"));
const importStart = workspaceLifecycleModuleSource.indexOf("private async importWorkspaceNow");
const importEnd = workspaceLifecycleModuleSource.indexOf("private async connectNow", importStart);
const importWorkspace = workspaceLifecycleModuleSource.slice(importStart, importEnd);
assert(importWorkspace.includes("this.registry.activeId !== workspaceId"));
assert(importWorkspace.includes("captureSessionIdentity()"));
assert(importWorkspace.includes("isSessionIdentityCurrent(identity)"));
assert(importWorkspace.includes("if (!result.ok)"));
assert(importWorkspace.includes('diagnostic.code === "BROWSER_WORKSPACE_ROLLBACK_FAILED"'));
assert(importWorkspace.includes("this.recordSessionState(this.session.liveSessionBridge.getState())"));
assert(importWorkspace.includes("this.host?.showStartScene()"));
assert(importWorkspace.includes("this.session.clearSnapshot()"));
assert(importWorkspace.includes("this.document.reset()"));
assert.equal(importWorkspace.match(/await this\.reconcileImportNow\(\);/g)?.length, 2, "Returned and thrown import failures must both reconcile a changed session.");
assert(importWorkspace.includes("await this.initializeNow(false"));
assert(importWorkspace.includes("else {\n                this.document.refreshPreview();"));
const workspaceImportStart = projectTransferModuleSource.indexOf("export function createWorkspaceImportModule");
const workspaceImportEnd = projectTransferModuleSource.indexOf("export function createRuntimePublishModule", workspaceImportStart);
const workspaceImport = projectTransferModuleSource.slice(workspaceImportStart, workspaceImportEnd);
for (const delegated of [
    "workspace.importWorkspace(picked, label,",
    "workspace.pickDirectoryProject()",
    "workspace.pickZipProject()",
    "workspace.importProjectFromUrl(",
]) assert(workspaceImport.includes(delegated), `Workspace import must delegate: ${delegated}`);
for (const duplicateOwner of [
    "session.runExclusive",
    "connectNow(",
    "resetRuntimePackages",
    "recordSessionState",
    "recordWorkspaceLifecycleDebug",
]) assert(!workspaceImport.includes(duplicateOwner), `Workspace import still owns lifecycle work: ${duplicateOwner}`);
assert(
    libraryControllerSource.includes("this.treeInteraction.configureLibraryTree(tree);"),
    "Snapshot refresh must restore Library drag handlers after resetting the tree.",
);
assert(
    /if \(child\.isFolder\) \{\r?\n\s+const nested = find\(child\);/.test(projectExplorerModuleSource),
    "Hierarchy selection restore must not read leaf-node children.",
);
assert(
    editorShellSource.includes('this.setDebugAttribute("data-fairy-editor-graph-point-editing", "inactive")'),
    "Escape must leave Polygon point-edit state inactive.",
);
assert(
    libraryControllerSource.includes('packageSelector.items = ["所有包", "我的工作区(本地)", ...groups.map((group) => group.name), "编辑分组…"]')
        && !libraryControllerSource.includes('createTreeNode(true, "Components")')
        && !libraryControllerSource.includes('createTreeNode(true, `Resources')
        && !libraryControllerSource.includes('createTreeNode(true, `Folders'),
    "Library filter and resource tree must match the desktop editor contract.",
);
assert(
    projectTreeInteractionSource.includes('fgui.UIPackage.getItemURL("Builder", "bullet_red")')
        && projectTreeInteractionSource.includes("this.context.isComponentExported"),
    "Exported components must render the desktop red-dot marker.",
);
assert(
    projectTreeInteractionSource.includes("Laya.Event.RIGHT_MOUSE_DOWN")
        && editorShellSource.includes("this.resourceAuthoring.showResourceMenu();")
        && editorShellSource.includes("data-fairy-editor-library-context"),
    "Library rows must open the existing Resource command menu on right click.",
);
assert(
    projectTreeInteractionSource.includes("Laya.Event.DOUBLE_CLICK")
        && projectTreeInteractionSource.includes("this.context.openLibraryItem(data)")
        && projectTreeInteractionSource.includes('data?.kind === "component" || data?.kind === "resource"')
        && editorShellSource.includes("private openLibraryItem(data")
        && editorShellSource.includes("this.authoringDialogs.showImageEditor()")
        && editorShellSource.includes("this.authoringDialogs.showMovieClipEditor()")
        && editorShellSource.includes("this.authoringDialogs.showFontEditor()")
        && editorShellSource.includes("this.resourcePreview.openWithBrowser(data.packageId, resource)"),
    "Library double click must open the desktop-equivalent editor for components and each resource type.",
);
assert(
    editorShellSource.includes("if (resource) this.resourcePreview.show(data.packageId, resource)")
        && editorShellSource.includes("this.activateDocumentTab({ packageId: data.packageId, componentId: data.componentId })"),
    "Library single click must update PreviewView while component documents open only from the double-click path.",
);
for (const snippet of [
    'resource.type === "MovieClipResource"',
    'resource.type === "FontResource"',
    'resource.type === "SoundResource"',
    "parseMovieClipJta(bytes)",
    "fgui.LoaderFillType.Scale",
    "this.loader.shrinkOnly = true",
    "Laya.loader.clearRes(url)",
    "URL.revokeObjectURL(url)",
    "window.clearTimeout(this.timer)",
    "window.open(url, \"_blank\")",
    "this.externalUrls.clear()",
]) {
    assert(resourcePreviewSource.includes(snippet), `Resource preview lifecycle is missing: ${snippet}`);
}
assert(
    resourceEditorsSource.includes('fgui.UIPackage.createObject("Builder", "FontEditDialog")')
        && resourceEditorsSource.includes("prepareReplaceAssetBytes(")
        && resourceEditorsSource.includes("releaseLayaObjectUrl(previewUrl)"),
    "Bitmap-font double click must use the desktop FontEditDialog with reversible bytes and preview cleanup.",
);
assert(
    editorShellSource.includes("if (!this.resourcePreview.play())")
        && projectExplorerModuleSource.includes("this.resourcePreview.dispose()"),
    "Resource preview playback and module-owned disposal must be wired.",
);
assert(
    libraryControllerSource.includes("pkg.id === this.currentPackageId")
        && libraryControllerSource.includes("getSelectedPackageId: () => string")
        && !libraryControllerSource.slice(
            libraryControllerSource.indexOf("handlePackageChanged(): void"),
            libraryControllerSource.indexOf("setResourceSelection("),
        ).includes("applySelection"),
    "Library browsing package must stay independent from the active document package.",
);
const packageSelectionSlice = editorShellSource.slice(
    editorShellSource.indexOf('if (data.kind === "package")'),
    editorShellSource.indexOf('if (data.kind === "component")', editorShellSource.indexOf('if (data.kind === "package")')),
);
assert(
    packageSelectionSlice.includes("this.projectExplorer.populateLibrary();")
        && !packageSelectionSlice.includes("setActiveSelection(")
        && !packageSelectionSlice.includes("refreshProjectViews()"),
    "Selecting a Library package must refresh its resources without opening or switching documents.",
);

for (const snippet of [
    "restoreWorkspaceBinding",
    "queryDirectoryWritePermission",
    "requestPermission",
    "DIRECTORY_WRITEBACK_CONFLICT",
    "compareDirectoryWritebackVersions",
    "createDirectoryWritebackBaseline",
    "writeDirectoryFilesWithRollback",
    "deletePersistedDirectoryBinding",
]) {
    assert(browserSaveCoordinator.includes(snippet), `Missing Folder write-back safety wiring: ${snippet}`);
}
const restoreDirectoryBinding = browserSaveCoordinator.slice(
    browserSaveCoordinator.indexOf("private async restoreDirectoryBinding"),
    browserSaveCoordinator.indexOf("private async clearDirectoryBinding"),
);
assert(
    restoreDirectoryBinding.includes("queryDirectoryWritePermission"),
    "Folder binding restore must query permission state.",
);
assert(
    !restoreDirectoryBinding.includes("requestPermission"),
    "Folder binding restore must not prompt for permission.",
);
const reauthorizeDirectoryBindingStart = browserSaveCoordinator.indexOf("async reauthorizeDirectoryBinding");
const reauthorizeDirectoryBindingEnd = browserSaveCoordinator.indexOf("async checkExternalChanges", reauthorizeDirectoryBindingStart);
assert(reauthorizeDirectoryBindingStart >= 0 && reauthorizeDirectoryBindingEnd > reauthorizeDirectoryBindingStart);
const reauthorizeDirectoryBinding = browserSaveCoordinator.slice(
    reauthorizeDirectoryBindingStart,
    reauthorizeDirectoryBindingEnd,
);
const permissionPromptPath = reauthorizeDirectoryBinding.slice(reauthorizeDirectoryBinding.indexOf("const workspaceName"));
assert(permissionPromptPath.indexOf("await ") >= 0);
assert.equal(permissionPromptPath.indexOf("await permissionHandle.requestPermission"), permissionPromptPath.indexOf("await "));
assert(reauthorizeDirectoryBinding.includes("requestPermission({ mode: \"readwrite\" })"));
assert(reauthorizeDirectoryBinding.includes("this.directoryBinding === binding"));
assert(reauthorizeDirectoryBinding.includes("this.storage.getWorkspaceName() === workspaceName"));
assert(
    editorShell.includes("data-fairy-editor-workspace-folder-binding"),
    "Workspace UI must expose restored Folder binding state.",
);
assert(
    editorShell.includes("data-fairy-editor-workspace-writeback-conflicts"),
    "Folder conflict counts must remain observable without rendering diagnostics in the Inspector.",
);
assert(
    directoryWritebackPolicy.includes("SHA-256"),
    "Folder write-back policy must fingerprint the imported baseline.",
);
assert(browserProjectStorage.includes("async switchWorkspace(workspaceName: string, fairyPath: string)"));
assert(browserSaveCoordinator.includes("async switchWorkspace(workspaceName: string, fairyPath: string)"));
assert(browserSaveCoordinator.includes("async checkExternalChanges(): Promise<BrowserWorkspaceWriteback>"));
const storageReplaceStart = browserProjectStorage.indexOf("async replaceWorkspaceFiles");
const storageReplaceEnd = browserProjectStorage.indexOf("async exportWorkspaceManifest", storageReplaceStart);
const storageReplace = browserProjectStorage.slice(storageReplaceStart, storageReplaceEnd);
assert(storageReplace.includes('const previousFiles = await this.collectFiles(this.adapter, ".")'));
assert(storageReplace.includes("await replace(previousFiles)"));
assert(storageReplace.includes("if (!replaced.projectFileExists)"));
assert(storageReplace.includes("throw new BrowserWorkspaceRollbackError("));
const workspaceSwitchStart = browserSaveCoordinator.indexOf("async switchWorkspace(workspaceName:");
const workspaceSwitchEnd = browserSaveCoordinator.indexOf("async reauthorizeDirectoryBinding", workspaceSwitchStart);
const workspaceSwitch = browserSaveCoordinator.slice(workspaceSwitchStart, workspaceSwitchEnd);
assert(workspaceSwitch.includes("previousWorkspaceName"));
assert(workspaceSwitch.includes("previousBindingState"));
assert(workspaceSwitch.includes("this.restorePreviousDirectoryBinding("));
assert.equal(workspaceSwitch.match(/this\.storage\.switchWorkspace\(/g)?.length, 2, "Workspace switch must include one rollback switch.");
for (const transitionMethod of ["private async createNow", "private async switchNow"]) {
    const start = workspaceLifecycleModuleSource.indexOf(transitionMethod);
    const end = workspaceLifecycleModuleSource.indexOf("\n    private ", start + transitionMethod.length);
    const transitionSource = workspaceLifecycleModuleSource.slice(start, end);
    assert(transitionSource.includes("captureSessionIdentity()"));
    assert(transitionSource.includes("await this.reconcileSwitchFailureNow(identity)"));
}
assert(workspaceLifecycleModuleSource.includes("getActiveWorkspaceQuarantine()"));
assert(workspaceLifecycleModuleSource.includes('data-fairy-editor-workspace-quarantined'));
assert(workspaceLifecycleModuleSource.includes("this.host?.showStartScene()"));
assert(editorShellSource.includes("showStartScene: () => this.showStartScene()"));
assert(workspaceLifecycleModuleSource.includes("return this.quarantineImportedWorkspaceNow("));
assert(workspaceLifecycleControllerSource.includes("await writeBrowserWorkspaceQuarantine(workspaceId, reason)"));
assert(workspaceLifecycleControllerSource.includes("await clearBrowserWorkspaceQuarantine(workspaceId)"));
assert(workspaceLifecycleModuleSource.includes("await this.session.workspaceLifecycle.clearActiveWorkspaceQuarantine()"));
assert(browserWorkspaceRegistrySource.includes("writeIndexedWorkspaceQuarantine(workspaceId, reason)"));
assert(browserWorkspaceRegistrySource.includes("readIndexedWorkspaceQuarantine(workspaceId)"));
assert(browserWorkspaceRegistrySource.includes("clearIndexedWorkspaceQuarantine(workspaceId)"));
assert(
    workspaceLifecycleModuleSource.indexOf("connected = await this.connectNow()")
        < workspaceLifecycleModuleSource.indexOf("clearActiveWorkspaceQuarantine()"),
    "A workspace quarantine marker must only be cleared after live-session validation succeeds.",
);
for (const snippet of [
    "BrowserPluginHost",
    "desktopMenuBrowserPlugins",
    "runBrowserPluginContribution",
    "Plugin v1 write supports only finite position.x/y",
    "data-fairy-editor-plugin-sandbox",
]) {
    assert(`${editorShell}\n${browserPluginHostSource}`.includes(snippet), `Missing browser plugin host wiring: ${snippet}`);
}
assert.equal(existsSync(path.join(root, "assets/resources/editor/plugins/selection-summary/plugin.json")), false);
assert.equal(existsSync(path.join(root, "assets/resources/editor/plugins/selection-summary/index.mjs")), false);
for (const snippet of [
    "parseProjectAdaptationDevices",
    'getChild("moveUp").asButton.onClick',
    'getChild("newLangFile").asButton.onClick',
    'getChild("syncLangFiles").asButton.onClick',
    "prepareSafeSvgImage",
    "prepareGifMovieClipFrames",
]) {
    assert(editorShell.includes(snippet), `Missing Project Settings or browser asset-format wiring: ${snippet}`);
}

assert(!editorShell.includes("window.prompt("), "Editor UI must not leak browser window.prompt dialogs.");
assert(!editorShell.includes("window.confirm("), "Editor UI must not leak browser window.confirm dialogs.");
assert(editorShellSource.includes('getChild("tbPublishDesc")'), "Unused tbPublishDesc toolbar button must be explicitly hidden.");
assert(projectTransferModuleSource.includes('toolbarButton.tooltips = "导出工作区 ZIP"'), "tbSaveAll tooltip must reflect workspace ZIP export.");
assert(editorUiExtensions.includes('setExtension("ui://Basic/ListItemInput", EditorListItemInput)'), "ListItemInput extension must be registered.");
assert(editorUiExtensions.includes('setExtension("ui://Basic/ListItemInputCenter", EditorListItemInput)'), "ListItemInputCenter extension must be registered.");
assert(
    componentInstanceEditorSource.includes("openBrowserColorPicker(")
    || componentInstanceEditorSource.includes("bindColorInputWithPreset("),
    "Component instance titleColor must wire browser color picker.",
);
assert(textGraphPropertyEditorSource.includes('getController("verticesEditing")'), "GraphPropsPanel must activate verticesEditing for polygon shapes.");
assert(readSource("src/editor/dialogs/RelationGearEditors.ts").includes("showTimelinePathEditor("), "Gear custom ease must wire visual curve editor.");
assert(controllerEditorsSource.includes("prepareRemoveController("), "ControllerEditDialog must wire deleteController action.");
assert(readSource("src/editor/dialogs/TimelineItemEditor.ts").includes('"TransitionPropsPanel"'), "Transition properties dialog must reuse TransitionPropsPanel.");
assert(
    resourceEditors.parseBitmapFont(
        'info creator=UIBuilder size=16 resizable=false colored=false\ncommon lineHeight=16 base=12 scaleW=1 scaleH=1 pages=1 packed=0\npage id=0 file="NewFont.png"\nchars count=1\nchar id=32 x=0 y=0 width=1 height=1 xoffset=0 yoffset=0 xadvance=8 page=0 chnl=15\n',
    ).ttf === false,
    "Newly created bitmap font descriptors must not set face= (must remain editable non-TTF bitmap fonts).",
);
const groupTestTransactions = await importTypeScriptModule("src/editor/commands/DisplayListTransactions.ts");
const groupFixture = {
    packages: [{
        id: "pkg",
        name: "Pkg",
        resources: [{
            id: "com1",
            kind: "component",
            name: "Main",
            component: {
                size: { width: 400, height: 300 },
                displayList: [{ id: "g0", kind: "group", name: "Group0", position: { x: 0, y: 0 }, size: { width: 100, height: 100 } }],
            },
        }, {
            id: "img1",
            kind: "image",
            name: "icon.png",
            dimensions: { width: 32, height: 32 },
        }],
    }],
};
const addedInGroup = groupTestTransactions.prepareAddPrimitiveDisplayNode(
    groupFixture,
    { packageId: "pkg", componentResourceId: "com1" },
    "graph",
    { x: 10, y: 20 },
    "g0",
);
assert.equal(addedInGroup.ok, true);
assert.equal(addedInGroup.transaction.operation.node.group, "g0");
const loaderInGroupRejected = groupTestTransactions.prepareAddPrimitiveDisplayNode(
    groupFixture,
    { packageId: "pkg", componentResourceId: "com1" },
    "loader",
    { x: 10, y: 20 },
    "g0",
);
assert.equal(loaderInGroupRejected.ok, false);
assert.equal(loaderInGroupRejected.code, "group_member_unsupported");
const placedInGroup = groupTestTransactions.preparePlaceResourceDisplayNode(
    groupFixture,
    { packageId: "pkg", componentResourceId: "com1" },
    { packageId: "pkg", resourceId: "img1" },
    { x: 15, y: 25 },
    "g0",
);
assert.equal(placedInGroup.ok, true);
assert.equal(placedInGroup.transaction.operation.node.group, "g0");
const pastedInGroup = groupTestTransactions.preparePasteDisplayNodes(
    groupFixture,
    { packageId: "pkg", componentResourceId: "com1" },
    {
        packageId: "pkg",
        componentResourceId: "com1",
        nodes: [{ id: "n1", kind: "graph", name: "Rect", position: { x: 0, y: 0 }, size: { width: 20, height: 20 }, group: "" }],
    },
    "g0",
);
assert.equal(pastedInGroup.ok, true);
assert.equal(pastedInGroup.transaction.operations[0].node.group, "g0");

// Usability remediation regression guards: crash safety, canvas hit/geometry, inline native inspectors, and ViewGrid docks.
const editorUiExtensionsSource = readSource("src/editor/ui/EditorUiExtensions.ts");
const editorDialogsSource = readSource("src/editor/dialogs/EditorDialogs.ts");
const runtimePreviewSource = readSource("src/editor/runtime/RuntimePreviewController.ts");
const inspectorInlinePanelsSource = [
    "InspectorInlinePanels",
    "InspectorInlineControls",
    "InspectorInlinePopups",
    "InspectorInlineBasicPanels",
    "InspectorInlineListAndComponentPanels",
    "InspectorInlineComponentInstancePanel",
    "InspectorInlineRelationGearPanels",
].map((name) => readSource(`src/editor/ui/${name}.ts`)).join("\n");
const shellChromeSource = readSource("src/editor/modules/ShellChromeModule.ts");
assert(editorUiExtensionsSource.includes("EditorPopupMenuItem"), "PopupMenuItem extension must clear native shortcut placeholders.");
assert(editorUiExtensionsSource.includes('shortcut.text = ""'), "PopupMenu.addItem patch must clear default shortcut placeholder text.");
assert(editorUiExtensionsSource.includes("TextInputDialog"), "TextArea textEdit buttons must open Builder/TextInputDialog.");
assert(!editorDialogsSource.includes('item.getChild("path").asTextField.text ='), "ChoosePackageDialog must guard optional item children.");
assert(runtimePreviewSource.includes("this.canvasBackground.touchable = true;"), "Empty canvas background must accept clicks for creation, marquee, and context menus.");
assert(runtimePreviewSource.includes("root.opaque = true;"), "Authoring preview root must be opaque to receive hits on transparent areas.");
assert(runtimePreviewSource.includes("private getObjectVisualLocalRect("), "Canvas hit/frame geometry must honor pivotAsAnchor offsets.");
assert(runtimePreviewSource.includes("setScopedNodeIds("), "Canvas interaction must respect active group isolation scope.");
for (const builderName of [
    "buildInlineImagePanel",
    "buildInlineGraphPanel",
    "buildInlineGroupPanel",
    "buildInlineLoaderPanel",
    "buildInlineListPanel",
    "buildInlineComponentPanels",
    "buildInlineRelationPanel",
    "buildInlineGearPanel",
]) {
    assert(inspectorInlinePanelsSource.includes(`export function ${builderName}(`), `Missing native inline inspector panel builder: ${builderName}`);
}
for (const dockName of ["desktopLibraryDock", "desktopHierarchyDock", "desktopPreviewDock", "desktopInspectorDock", "desktopBottomDock"]) {
    assert(shellChromeSource.includes(dockName), `Missing native ViewGrid dock: ${dockName}`);
}
for (const dialogFile of readdirSync(path.join(root, "src/editor/dialogs")).filter((name) => name.endsWith(".ts"))) {
    const dialogSource = readSource(`src/editor/dialogs/${dialogFile}`);
    if (dialogSource.includes("new fgui.Window()")) {
        assert(
            dialogSource.includes("bindModalDialogLifecycle"),
            `Dialog module ${dialogFile} creates modal fgui.Window without bindModalDialogLifecycle.`,
        );
    }
}
assert(editorShellSource.includes("toolbarCompacted"), "Toolbar must compact hidden tbPublishDesc gap.");
assert(editorShellSource.includes("syncMenuBarStartSceneState"), "StartScene must sync workspace-only MenuBar visual state.");
assert(shellChromeSource.includes("isSaving(): boolean"), "ShellChrome must expose saving state for status bar prefix.");
assert(timelinePanelSource.includes("timelineRecordAction"), "Timeline panel must expose optional keyframe record toggle.");
assert(editorShell.includes("recordCanvasKeyframe("), "ControllerTimeline must support recording canvas transform keyframes.");
const documentWorkspaceSource = readSource("src/editor/ui/DocumentWorkspaceController.ts");
assert(runtimePreviewSource.includes("fairyGuiColorToRuntimeColor(graph.fillColor"), "Graph fillColor must convert FairyGUI #AARRGGBB to Laya runtime color.");
assert(runtimePreviewSource.includes("fairyGuiColorToRuntimeColor(this.projectedComponent.bgColor"), "Component bgColor must convert FairyGUI #AARRGGBB to Laya runtime color.");
assert(runtimePreviewSource.includes("configureOwnerScrollPane()"), "RuntimePreviewController must neutralize docContainer scrollPane touch-drag/bounce/scrollbars.");
assert(runtimePreviewSource.includes("disableAuthoringRuntimeBehaviors(root)"), "RuntimePreviewController must clear live runtime relations on authoring preview root and direct children.");
assert(documentWorkspaceSource.includes("measureButtonTextWidth(titleField, tabLabel)"), "Document tabs must measure full label width before sizing.");
assert(documentWorkspaceSource.includes("titleField.setSize(Math.max(24, tabWidth - titleX - rightPadding + 4)"), "Document tab title field must expand with tab width instead of staying 10px.");
assert(documentWorkspaceSource.includes("const isModified = dirtyDocuments.has(tabId);"), "Document tab modified state must be resolved per component tab instead of global dirty && isActive.");
assert(documentWorkspaceSource.includes("closeButton?.asCom?.getController(\"modified\")"), "Document tab render must explicitly sync closeButton modified controller to avoid XML modified=1 dot leak.");
assert(documentWorkspaceSource.includes("data-fairy-editor-dirty-document-tabs"), "DocumentWorkspaceController must expose open dirty tab ids for diagnostics.");
assert(editorFormControlsSource.includes("title.displayObject.overflow = Laya.Text.VISIBLE"), "measureButtonTextWidth must temporarily clear ELLIPSIS overflow when measuring.");
assert(!editorFormControlsSource.includes("frameBackground.visible = false"), "addDialogBackground must preserve native WindowFrame titlebar background n0.");
assert(editorFormControlsSource.includes("export function createDialogButton("), "EditorFormControls must provide native 25px centered createDialogButton.");
const componentTemplateEditorSource = readSource("src/editor/dialogs/ComponentTemplateEditors.ts");
assert(!componentTemplateEditorSource.includes("slotHost.visible = true;"), "Template wizard slots must not force-override gearDisplay visibility across steps.");
assert(componentTemplateEditorSource.includes("syncWizardPageVisibility"), "Component template wizards must isolate nested non-advanced group visibility per step.");
assert(projectSettingsEditorSource.includes("const settingsLifecycle = bindModalDialogLifecycle(dialog,"), "ProjectSettingsDialog must bind modal Esc/cleanup lifecycle.");
assert(projectSettingsEditorSource.includes("const stringsLifecycle = bindModalDialogLifecycle(dialog,"), "StringsFunctionDialog must bind modal Esc/cleanup lifecycle.");
assert(browserPluginDialogSource.includes("browserPluginStatusBox"), "BrowserPluginDialog must place status/empty description above footer action buttons.");
assert(resourceHealthDialogSource.includes("syncEntryCheckboxes"), "ResourceHealthDialog must clip long row titles before right checkbox and sync checkbox selection.");
assert(inspectorInlinePanelsSource.includes("openNativeRelationTypePopup("), "Inline RelationPropsPanel must open native RelationTypePopup directly without wrapping in a modal ConfirmDialog.");
assert(inspectorInlinePanelsSource.includes("openNativeListLayoutPropsPopup("), "Inline ListPropsPanel layoutEdit must open native ListLayoutPropsPanel popup.");
assert(inspectorInlinePanelsSource.includes("openNativeTreeSettingsPopup("), "Inline ListPropsPanel treeOption must open native TreeSettingsPanel popup.");
assert(inspectorInlinePanelsSource.includes("openNativeInputPropsPopup("), "Inline LabelPropsPanel inputEdit must open native InputPropsPanel popup.");
assert(inspectorInlinePanelsSource.includes("openNativeFilterPropsPopup("), "Inline EffectPropsPanel filterEdit must open native FilterPropsPanel popup.");
assert(inspectorInlinePanelsSource.includes("openNativeGearSettingsPopup("), "Inline GearPropsPanel gearSettings must open native GearSettingsPanel popup.");
assert(inspectorInlinePanelsSource.includes("openNativeMarginPropsPopup("), "Inline ComPropsPanel and ListPropsPanel must open native MarginPropsPanel popup with margin and clipSoftness.");
assert(inspectorInlinePanelsSource.includes("openNativeScrollPropsPopup("), "Inline ComPropsPanel and ListPropsPanel must open native ScrollPropsPanel popup when overflow is scroll.");
assert(inspectorInlinePanelsSource.includes("buildSelectObjectPanel("), "Inline inspector must provide native Builder/SelectObjectPanel for object picking.");
assert(inspectorInlinePanelsSource.includes("configureChildObjectInput("), "Inline mask, hitTestSource, and sibling relation target controls must use native Builder/ChildObjectInput.");
assert(!inspectorInlinePanelsSource.includes("inlineComponentMask"), "ComPropsPanel must not replace native mask ChildObjectInput with a fake ComboBox.");
assert(!inspectorInlinePanelsSource.includes("inlineComponentHitTest"), "ComPropsPanel must not replace native hitTestSource ChildObjectInput with a fake ComboBox.");
assert(!inspectorInlinePanelsSource.includes("activeTargetMenu"), "RelationPropsPanel must use native object picking instead of a target PopupMenu.");
assert(inspectorInlinePanelsSource.includes("CONTAINER_SIZE_RELATION_TYPES"), "Inline RelationPropsPanel sizeRelation quick button must use canonical UAM [14, 15] types.");
assert(inspectorInlinePanelsSource.includes("CONTAINER_CENTER_RELATION_TYPES"), "Inline RelationPropsPanel centerRelation quick button must use canonical UAM [3, 10] types.");
assert(inspectorInlinePanelsSource.includes("buildInlineComponentRelationPanel"), "Inspector must expose editable component-level relations matching native ComRelation panel.");
assert(inspectorInlinePanelsSource.includes("componentRoot: true"), "Editable ComRelation panel must open native RelationTypePopup2.");
assert(inspectorModuleSource.includes("prepareSetComponentRelations("), "EditorInspector must route component root relation edits through OpenFairyGUI 0.12.0 prepareSetComponentRelations.");
assert(runtimePreviewSource.includes("setObjectPickMode("), "RuntimePreviewController must support object pick mode for native SelectObjectPanel canvas picking.");
assert(editorShellSource.includes("data-fairy-editor-object-picker"), "EditorShell must coordinate objectPickSession and expose data-fairy-editor-object-picker diagnostics.");

// Unified cursor arbiter behavioral & wiring checks
const editorCursorModule = await importTypeScriptModule("src/editor/runtime/EditorCursorManager.ts");
{
    const {
        EditorCursorArbiter,
        EDITOR_CURSORS,
        resolveResizeHandleCursor,
        setEditorCursor,
        clearEditorCursorOwner,
        getActiveEditorCursor,
    } = editorCursorModule;
    const applied = [];
    const arbiter = new EditorCursorArbiter({
        setCursor(css, name) {
            applied.push({ css, name });
        },
    });
    assert.equal(arbiter.resolve(), null, "Empty cursor arbiter must resolve to null.");
    // Tool < Hover < Shortcut < Drag precedence
    arbiter.set("tool", "canvas-tool", EDITOR_CURSORS.crosshair);
    assert.equal(arbiter.resolve()?.name, "crosshair");
    arbiter.set("hover", "splitter", EDITOR_CURSORS.splitHorizontal);
    assert.equal(arbiter.resolve()?.name, "col-resize", "Hover must beat persistent viewport tool.");
    arbiter.set("shortcut", "space-pan", EDITOR_CURSORS.panReady);
    assert.equal(arbiter.resolve()?.name, "grab", "Momentary Space shortcut must beat hover.");
    arbiter.set("drag", "splitter", EDITOR_CURSORS.splitHorizontal);
    assert.equal(arbiter.resolve()?.name, "col-resize", "Active drag must beat momentary shortcut.");
    arbiter.clear("drag", "splitter");
    assert.equal(arbiter.resolve()?.name, "grab", "Clearing drag must restore active Space shortcut.");
    arbiter.clear("shortcut", "space-pan");
    assert.equal(arbiter.resolve()?.name, "col-resize", "Clearing shortcut must restore hover.");
    // Same-tier recency: moving from hover A to hover B then firing stale A mouseout preserves B
    arbiter.set("hover", "numeric-2", EDITOR_CURSORS.scrubHorizontal);
    assert.equal(arbiter.resolve()?.name, "ew-resize");
    arbiter.clear("hover", "splitter");
    assert.equal(arbiter.resolve()?.name, "ew-resize", "Clearing stale hover owner must preserve newer hover owner.");
    arbiter.clearOwner("numeric-2");
    assert.equal(arbiter.resolve()?.name, "crosshair", "Clearing all hover owners must fall back to tool.");
    arbiter.reset();
    assert.equal(arbiter.resolve(), null, "Reset must clear all tiers.");
    assert.equal(applied[applied.length - 1]?.css, "", "Reset must clear applied CSS cursor.");
    assert.equal(applied[applied.length - 1]?.name, "default", "Reset must mark applied cursor name as default.");
    // Custom SVG rotate cursor + resize resolver
    assert(EDITOR_CURSORS.rotateReady.css.includes("data:image/svg+xml,") && EDITOR_CURSORS.rotateReady.css.endsWith(", grab"));
    assert(EDITOR_CURSORS.rotateActive.css.includes("data:image/svg+xml,") && EDITOR_CURSORS.rotateActive.css.endsWith(", grabbing"));
    assert.equal(resolveResizeHandleCursor("nwse-resize")?.name, "nwse-resize");
    assert.equal(resolveResizeHandleCursor("nesw-resize")?.name, "nesw-resize");
    // Node-safe default singleton smoke
    setEditorCursor("shortcut", "verify-smoke", EDITOR_CURSORS.panReady);
    assert.equal(getActiveEditorCursor()?.name, "grab");
    clearEditorCursorOwner("verify-smoke");
    assert.equal(getActiveEditorCursor(), null);
}
const timelinePanelControllerSource = readSource("src/editor/ui/TimelinePanelController.ts");
assert(desktopLayoutControllerSource.includes("EDITOR_CURSORS.splitHorizontal") && desktopLayoutControllerSource.includes("EDITOR_CURSORS.splitVertical"), "DesktopLayoutController must wire col-resize and row-resize cursors for dock and library splitters.");
assert(runtimePreviewSource.includes("EDITOR_CURSORS.rotateReady") && runtimePreviewSource.includes("EDITOR_CURSORS.panActive") && runtimePreviewSource.includes("setPanToolActive("), "RuntimePreviewController must route pan, resize, rotate, pivot, vertex, drag, marquee, and tool cursors through EditorCursorManager.");
assert(publishedTestControllerSource.includes("EDITOR_CURSORS.panActive") && !publishedTestControllerSource.includes("document.body.style.cursor"), "PublishedTestController must route pan cursors through EditorCursorManager.");
assert(!editorUiExtensions.includes("document.body.style.cursor"), "EditorNumericInput must route scrub cursors through EditorCursorManager instead of directly overwriting document.body.style.cursor.");
assert(timelinePanelControllerSource.includes("TIMELINE_DRAG_CURSOR_OWNER") && timelinePanelControllerSource.includes("EDITOR_CURSORS.scrubHorizontal"), "TimelinePanelController must wire ruler scrub and keyframe/duration drag cursors.");
assert(documentWorkspaceSource.includes("DOCUMENT_TAB_DRAG_CURSOR_OWNER"), "DocumentWorkspaceController must wire grabbing cursor during tab reorder drags.");

console.log(JSON.stringify({
    ok: true,
    verified: [
        "action menus",
        "unified priority cursor manager and workbench cursor feedback",
        "package/component lifecycle and component-size controls",
        "Phase 9 lifecycle, component props, resource, display-list, group membership, relation, controller/transition, and gear actions",
        "validated component mask, hit-test, background color, and authoring canvas projection wiring",
        "persistent component definition extension property editor wiring",
        "persistent Text, RichText, and InputText property editor wiring",
        "persistent Graph shape and geometry property editor wiring",
        "persistent Loader and Loader3D content, layout, playback, and fill property editor wiring",
        "persistent List and Tree layout, scroll, item, and tree-option editor wiring",
        "persistent component instance extension property editor wiring",
        "OpenFairyGUI 0.10.0 image, MovieClip, text, list/tree, component instance, component definition, and editable folder Atlas property wiring",
        "native browser image import and persistent image publish-property editor wiring",
        "validated self-contained SVG image import and persistent image publish-property editor wiring",
        "alpha-trimmed PNG/JPEG sequence, native GIF decode, and JSON/EAS/XML/plist Sprite Sheet import with persistent MovieClip JTA timing editor wiring",
        "native browser sound import and typed Timeline Sound wiring",
        "native bitmap font import and same-package selector wiring",
        "desktop-aligned hierarchy search, rename, visibility, lock, warning, and expand/collapse controls",
        "dirty-state status",
        "published runtime transition playback",
        "published runtime TestView with device adaptation, popup/tooltips, and Save/Publish boundary",
        "Project Settings device CRUD and browser-workspace AIR-compatible language XML generation",
        "read-only resource health audit with explicit atomic unused/conflict repair",
        "complete local Preferences, expanded conflict-safe shortcuts, Help guides, and layout reset",
        "workspace-isolated Library grouping, filtering, icon size, two-column, and expansion persistence",
        "resource import history with independent current-session failure retry and explicit GC cleanup",
        "isolated recent browser workspaces with dirty switch guard, explicit close, reauthorization, and external-change checks",
        "sandboxed versioned ESM browser plugins with explicit permissions and selection-only UAM command routing",
        "desktop canvas selection, grouped movement/scaling, resize, rotation, pivot, polygon points, snap, zoom, and pan wiring",
        "multi-selection Inspector common properties, alignment, equal sizing, distribution, and custom table arrangement wiring",
        "hierarchy reorder and cross-component reparent drag wiring",
        "UAM-backed copy/paste and fixed dock persistence wiring",
        "same-package and copied cross-package asset plus cross-package component Library placement wiring",
        "one-shot ObjectToolbar node creation and atomic Group/Ungroup wiring",
    "persistent multi-document component tabs",
        "component-reference document navigation",
        "Controller page, Timeline item lifecycle/value/timing, and AutoPlay transaction wiring",
        "Timeline motion-path and custom-ease visual editor wiring",
        "typed Controller page and action dialog wiring",
        "unified Undo/Redo, save checkpoint, and command grouping",
        "Authoring Canvas v2 snapshot projection and explicit runtime publish boundary",
        "workspace browser publish and runtime package refresh",
        "Folder handle restoration and conflict UI wiring",
    ],
}, null, 2));
