import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

class MockGObject {
    constructor(name = "") {
        this.name = name;
        this.title = "";
        this.text = "";
        this.value = undefined;
        this.selected = false;
        this._selectedIndex = -1;
        this.enabled = true;
        this.visible = true;
        this.touchable = true;
        this.grayed = false;
        this.alpha = 1;
        this.width = 100;
        this.height = 24;
        this.x = 0;
        this.y = 0;
        this.data = null;
        this.tooltips = "";
        this.items = [];
        this.values = [];
        this.children = [];
        this.childrenByName = new Map();
        this.controllers = new Map();
        this.pool = [];
        this.clickListeners = [];
        this.eventListeners = new Map();
        this.disposed = false;
        this.hidden = false;
        this.parent = null;
        this.contentPane = null;
        this.modal = false;
    }

    get asCom() { return this; }
    get asButton() { return this; }
    get asLabel() { return this; }
    get asTextField() { return this; }
    get asTextInput() { return this; }
    get asComboBox() { return this; }
    get asList() { return this; }
    get asLoader() { return this; }
    get asGraph() { return this; }
    get input() { return this.getChild("title"); }
    get numChildren() { return this.children.length; }
    get selectedIndex() { return this._selectedIndex; }
    set selectedIndex(index) {
        this._selectedIndex = index;
        if (Array.isArray(this.values) && index >= 0 && index < this.values.length) {
            this.value = this.values[index];
        }
    }

    configure() {}
    setXY(x, y) { this.x = x; this.y = y; }
    setSize(w, h) { this.width = w; this.height = h; }
    resizeToFit() {}
    drawRect() {}
    addRelation() {}
    centerOn() {}
    requestFocus() {}

    addChild(child) {
        child.parent = this;
        this.children.push(child);
        if (child.name) this.childrenByName.set(child.name, child);
        return child;
    }

    addChildAt(child, index) {
        child.parent = this;
        this.children.splice(index, 0, child);
        if (child.name) this.childrenByName.set(child.name, child);
        return child;
    }

    getChild(name) {
        let child = this.childrenByName.get(name);
        if (!child) {
            child = new MockGObject(name);
            this.addChild(child);
        }
        return child;
    }

    getChildAt(index) {
        return this.children[index] ?? null;
    }

    getController(name) {
        let controller = this.controllers.get(name);
        if (!controller) {
            controller = { selectedIndex: 0, selectedPage: "" };
            this.controllers.set(name, controller);
        }
        return controller;
    }

    removeChildren(begin = 0, end = -1) {
        const stop = end < 0 ? this.children.length : end + 1;
        this.children.splice(begin, Math.max(0, stop - begin));
        this.childrenByName.clear();
        for (const child of this.children) {
            if (child.name) this.childrenByName.set(child.name, child);
        }
    }

    removeChildrenToPool() {
        // Matches fairygui.js GObjectPool: pooled objects retain their existing event listeners.
        for (const child of this.children) {
            child.parent = null;
            this.pool.push(child);
        }
        this.children = [];
        this.childrenByName.clear();
    }

    addItemFromPool(url = "") {
        const item = this.pool.length > 0 ? this.pool.pop() : new MockGObject(url);
        this.addChild(item);
        return item;
    }

    onClick(thisObj, listener) {
        this.clickListeners.push({ thisObj, listener });
    }

    offClick(thisObj, listener) {
        this.clickListeners = this.clickListeners.filter(
            (entry) => !(entry.thisObj === thisObj && entry.listener === listener),
        );
    }

    click(event = { stopPropagation() {} }) {
        for (const entry of [...this.clickListeners]) {
            entry.listener.call(entry.thisObj, event);
        }
    }

    on(type, thisObj, listener) {
        if (!this.eventListeners.has(type)) this.eventListeners.set(type, []);
        this.eventListeners.get(type).push({ thisObj, listener });
    }

    off(type, thisObj, listener) {
        const list = this.eventListeners.get(type);
        if (!list) return;
        this.eventListeners.set(
            type,
            list.filter((entry) => !(entry.thisObj === thisObj && entry.listener === listener)),
        );
    }

    emit(type, payload) {
        for (const entry of [...(this.eventListeners.get(type) || [])]) {
            entry.listener.call(entry.thisObj, payload);
        }
    }

    show() {
        this.hidden = false;
        this.visible = true;
    }

    hide() {
        if (this.hidden) return;
        this.hidden = true;
        this.visible = false;
        this.emit("undisplay");
    }

    dispose() {
        if (!this.hidden) this.hide();
        this.disposed = true;
    }
}

class MockWindow extends MockGObject {}

class MockPopupMenu {
    constructor() {
        this.contentPane = new MockGObject("popupMenuContent");
        this.items = [];
        this.disposed = false;
    }
    addItem(title, handler) {
        const item = new MockGObject(title);
        item.title = title;
        item.onClick(this, handler);
        this.items.push(item);
        return item;
    }
    show() {}
    dispose() { this.disposed = true; }
}

function installMockFairyGui() {
    globalThis.Laya = {
        Event: {
            CLICK: "click",
            UNDISPLAY: "undisplay",
            KEY_DOWN: "keydown",
        },
    };
    globalThis.fgui = {
        GObject: MockGObject,
        GComponent: MockGObject,
        GGraph: MockGObject,
        GTextField: MockGObject,
        GTextInput: MockGObject,
        Window: MockWindow,
        PopupMenu: MockPopupMenu,
        RelationType: { Width: 1, Height: 2 },
        LoaderFillType: { Scale: 1 },
        Events: {
            CLICK_ITEM: "fui_click_item",
            STATE_CHANGED: "fui_state_changed",
        },
        GRoot: {
            inst: {
                hidePopup() {},
            },
        },
        UIPackage: {
            createObject(_pkg, name) {
                return new MockGObject(name);
            },
        },
    };
    const storageMap = new Map();
    globalThis.localStorage = {
        getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, value) => storageMap.set(key, String(value)),
        removeItem: (key) => storageMap.delete(key),
    };
    globalThis.document = {
        createElement: () => ({
            href: "",
            download: "",
            style: {},
            click() {},
            remove() {},
        }),
        body: {
            appendChild() {},
        },
    };
    globalThis.window = {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        prompt: () => null,
    };
}

installMockFairyGui();

const [
    { EditorWorkbench },
    { createRuntimePublishModule, createFairyPackageImportModule },
    { showPublishSettingsEditor },
    { showDesktopGearEditor },
    { BrowserProjectStorage, createStoredZipBlob, createWorkspaceSessionLockName },
    { SHELL_CHROME_SERVICE },
    { PROJECT_SESSION_SERVICE },
    { DOCUMENT_AUTHORING_SERVICE },
    { WORKSPACE_LIFECYCLE_SERVICE },
    { PROJECT_EXPLORER_SERVICE },
    { AUTHORING_DIALOGS_SERVICE },
    { RESOURCE_AUTHORING_SERVICE },
    backend,
] = await Promise.all([
    importTypeScriptModule("src/editor/workbench/EditorWorkbench.ts"),
    importTypeScriptModule("src/editor/modules/ProjectTransferModules.ts"),
    importTypeScriptModule("src/editor/dialogs/PublishSettingsEditor.ts"),
    importTypeScriptModule("src/editor/dialogs/RelationGearEditors.ts"),
    importTypeScriptModule("src/editor/services/BrowserProjectStorage.ts"),
    importTypeScriptModule("src/editor/modules/ShellChromeModule.ts"),
    importTypeScriptModule("src/editor/modules/ProjectSessionModule.ts"),
    importTypeScriptModule("src/editor/modules/DocumentAuthoringModule.ts"),
    importTypeScriptModule("src/editor/modules/WorkspaceLifecycleModule.ts"),
    importTypeScriptModule("src/editor/modules/ProjectExplorerModule.ts"),
    importTypeScriptModule("src/editor/modules/AuthoringDialogsModule.ts"),
    importTypeScriptModule("src/editor/modules/ResourceAuthoringModule.ts"),
    import(pathToFileURL(path.resolve("assets/resources/editor/runtime/openfairygui-backend-browser.js")).href),
]);

// 1. Regression: Runtime publish must read toolbar "branches" comboBox instead of "tbBranch" button.
{
    const toolbar = new MockGObject("toolbar");
    const tbBranchButton = toolbar.getChild("tbBranch");
    tbBranchButton.value = undefined; // GButton has no comboBox value; frozen fairygui asComboBox returns this.
    const branchesCombo = toolbar.getChild("branches");
    branchesCombo.value = "zh-Hant";

    const actions = new Map();
    const publishedCalls = [];
    const chrome = {
        toolbar,
        registerActions(ids, handler) {
            for (const id of ids) actions.set(id, handler);
            return () => {
                for (const id of ids) actions.delete(id);
            };
        },
        setStatus() {},
        setDebugAttribute() {},
    };
    const identity = { sessionId: "s-pub", revision: 3 };
    const session = {
        snapshot: { project: { id: "proj-1" }, packages: [{ id: "pkg1", name: "Pkg1" }] },
        liveSessionBridge: {
            captureSessionIdentity: () => identity,
            isSessionIdentityCurrent: (candidate) => candidate === identity,
            publishRuntimeBundle: async (snapshot, options) => {
                publishedCalls.push({ snapshot, options });
                return {
                    success: true,
                    packageCount: 1,
                    fileCount: 2,
                    archive: { blob: new Blob(["zip"]), fileName: "runtime.zip" },
                };
            },
        },
        commandAdapter: {
            isLiveSessionAligned: () => true,
            getSessionState: () => ({ dirty: false }),
        },
        getModifiedPackageIds: () => ["pkg1"],
        markPackagesPublished() {},
        runExclusive: (task) => task(),
    };
    const document = {
        activeDocument: { getPackage: () => ({ id: "pkg1" }) },
        preview: { requiresRuntimePublish: () => false },
    };
    const workspace = { invalidateRuntime() {} };

    const workbench = new EditorWorkbench({ product: "test-publish-branch" });
    workbench.install([
        {
            id: "test.services",
            hotReloadable: false,
            activate(ctx) {
                ctx.provideService(SHELL_CHROME_SERVICE, chrome);
                ctx.provideService(PROJECT_SESSION_SERVICE, session);
                ctx.provideService(DOCUMENT_AUTHORING_SERVICE, document);
                ctx.provideService(WORKSPACE_LIFECYCLE_SERVICE, workspace);
            },
        },
        createRuntimePublishModule(),
    ]);
    await workbench.start();
    const publishAction = actions.get("toolbar:publish");
    assert(publishAction, "toolbar:publish action must be registered.");
    await publishAction();
    // Wait for the async publish promise queued inside runExclusive to settle.
    await workbench.dispose();
    assert.equal(publishedCalls.length, 1);
    assert.equal(
        publishedCalls[0].options.branch,
        "zh-Hant",
        "Runtime publish must forward the active toolbar branches comboBox value.",
    );
}

// 2. Regression: PublishSettingsEditor must persist allowGenCode back into projectSettings.publish.codeGeneration.
{
    const baseProject = {
        settings: {
            publish: {
                path: "out",
                branchPath: "",
                fileExtension: "fui",
                binaryFormat: true,
                compressDesc: false,
                packageCount: 1,
                branchProcessing: 0,
                seperatedAtlasForBranch: false,
                includeHighResolution: 0,
                jpegQuality: 80,
                compressPNG: false,
                codeGeneration: {
                    allowGenCode: true,
                    codePath: "gen/ui",
                },
                atlasSetting: {
                    maxSize: 2048,
                    paging: true,
                    sizeOption: "pot",
                    forceSquare: false,
                    allowRotation: false,
                    trimImage: false,
                },
            },
        },
        packages: [{ id: "pkg1", name: "Pkg1", resources: [] }],
    };
    let activeDialog = null;
    const appliedPreparations = [];
    let publishedMode = null;
    showPublishSettingsEditor({
        getWorkingProject: () => baseProject,
        getActiveDialog: () => activeDialog,
        setActiveDialog: (dialog) => { activeDialog = dialog; },
        applyPreparation: async (prep) => {
            appliedPreparations.push(prep);
            return true;
        },
        publish: async (mode) => { publishedMode = mode; },
        setStatus() {},
        eventOwner: {},
    });
    assert(activeDialog, "PublishSettingsEditor must open a dialog.");
    const globalPanel = activeDialog.contentPane.getChild("globalSettings");
    const allowGenCode = globalPanel.getChild("allowGenCode");
    assert.equal(allowGenCode.selected, true);
    allowGenCode.selected = false;
    activeDialog.contentPane.getChild("publishAll").click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(publishedMode, "all");
    assert.equal(appliedPreparations.length, 1);
    const updateProjectOp = (appliedPreparations[0].transaction.operations || [appliedPreparations[0].transaction.operation])
        .find((op) => op.kind === "updateProjectSettings");
    assert(updateProjectOp, "Expected updateProjectSettings operation when allowGenCode changed.");
    assert.deepEqual(updateProjectOp.settings.publish.codeGeneration, {
        allowGenCode: false,
        codePath: "gen/ui",
    });

    // When publish.codeGeneration was absent and allowGenCode remains unchecked, projectSettings must stay unchanged.
    const noCodeGenProject = structuredClone(baseProject);
    delete noCodeGenProject.settings.publish.codeGeneration;
    activeDialog = null;
    const noChangePreparations = [];
    showPublishSettingsEditor({
        getWorkingProject: () => noCodeGenProject,
        getActiveDialog: () => activeDialog,
        setActiveDialog: (dialog) => { activeDialog = dialog; },
        applyPreparation: async (prep) => {
            noChangePreparations.push(prep);
            return true;
        },
        publish: async () => undefined,
        setStatus() {},
        eventOwner: {},
    });
    activeDialog.contentPane.getChild("publishAll").click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const noChangeOps = noChangePreparations.flatMap(
        (prep) => prep.transaction.operations || [prep.transaction.operation],
    );
    assert.equal(
        noChangeOps.some((op) => op.kind === "updateProjectSettings"),
        false,
        "Unchanged absent codeGeneration must not trigger a spurious updateProjectSettings diff.",
    );
}

// 3. Regression: Gear Editor pooled rows must unbind old click listeners before rebinding.
{
    const gearProject = {
        packages: [{
            id: "pkg1",
            name: "Pkg1",
            resources: [{
                id: "comp1",
                kind: "component",
                name: "Comp1",
                component: {
                    controllers: [{
                        name: "c1",
                        pages: [{ id: "0", name: "p0" }, { id: "1", name: "p1" }],
                        selectedIndex: 0,
                    }],
                    displayList: [{
                        id: "n1",
                        kind: "text",
                        name: "label",
                        position: { x: 10, y: 20 },
                        size: { width: 100, height: 30 },
                        gears: [
                            { kind: "display", name: "gearDisplay", controllerName: "c1", condition: "0", visibleOnPageIds: ["0"] },
                            {
                                kind: "xy",
                                name: "gearXY",
                                controllerName: "c1",
                                condition: "",
                                states: [{ pageId: "0", value: { x: 10, y: 20 } }],
                                defaultValue: { x: 30, y: 40 },
                                tween: false,
                                tweenDuration: 0.3,
                                tweenDelay: 0,
                                easeType: 5,
                                customEasePath: "",
                                positionsInPercent: false,
                            },
                            {
                                kind: "size",
                                name: "gearSize",
                                controllerName: "c1",
                                condition: "",
                                states: [{ pageId: "0", value: { width: 100, height: 30, scaleX: 1, scaleY: 1 } }],
                                defaultValue: { width: 120, height: 40, scaleX: 1, scaleY: 1 },
                                tween: false,
                                tweenDuration: 0.3,
                                tweenDelay: 0,
                                easeType: 5,
                                customEasePath: "",
                                positionsInPercent: false,
                            },
                        ],
                    }],
                },
            }],
        }],
    };
    let activeDialog = null;
    const submitted = [];
    const statuses = [];
    showDesktopGearEditor({
        selector: { packageId: "pkg1", componentResourceId: "comp1", displayNodeId: "n1" },
        selectedNode: { id: "n1", name: "label" },
        getWorkingProject: () => gearProject,
        getActiveDialog: () => activeDialog,
        setActiveDialog: (dialog) => { activeDialog = dialog; },
        applyPreparation: async (prep) => {
            submitted.push(prep);
            return true;
        },
        setStatus(message) { statuses.push(message); },
        setDebugAttribute() {},
        eventOwner: {},
    });
    assert(activeDialog, "Gear editor dialog must open.");
    const gearList = activeDialog.contentPane.getChild("desktopGearPropsPanel").getChild("list");
    assert.equal(gearList.numChildren, 3);
    // Repeatedly click rows to exercise pool reuse across 5 renders (would previously stack 2^5 = 32 listeners).
    gearList.getChildAt(1).click();
    gearList.getChildAt(2).click();
    gearList.getChildAt(0).click();
    gearList.getChildAt(1).click();
    gearList.getChildAt(2).click();
    assert.equal(gearList.numChildren, 3);
    for (let i = 0; i < gearList.numChildren; i += 1) {
        const row = gearList.getChildAt(i);
        assert.equal(row.clickListeners.length, 1, `Row ${i} must have exactly 1 click listener after pool reuse.`);
        assert.equal(row.getChild("delete").clickListeners.length, 1, `Row ${i} delete button must have exactly 1 click listener.`);
        for (const childName of ["controller", "tween", "gearSettings", "positionsInPercent"]) {
            assert.equal(
                row.getChild(childName).clickListeners.length,
                1,
                `Row ${i} child ${childName} must have exactly 1 click listener.`,
            );
        }
    }
    // Delete row 1 ("xy") ONCE: must remove only 1 gear, leaving 2 gears ("display" and "size").
    gearList.getChildAt(1).getChild("delete").click();
    assert.equal(gearList.numChildren, 2, "Single delete click must remove exactly 1 gear, not multiple.");
    activeDialog.contentPane.getChild("n1").click(); // Save
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(submitted.length, 1, `Expected gear save submission; statuses=${JSON.stringify(statuses)}`);
    const ops = submitted[0].transaction.operations || [submitted[0].transaction.operation];
    assert.equal(ops.length, 1);
    assert.equal(ops[0].kind, "removeGear");
    assert.equal(ops[0].selector.kind, "xy");
}

// 4. Regression: FairyPackageImport.dispose() must close its open modal dialog instead of deadlocking workbench.dispose().
{
    let activeDialog = null;
    let resolveDialogOpened = null;
    const dialogOpened = new Promise((resolve) => { resolveDialogOpened = resolve; });
    const actions = new Map();
    const chrome = {
        toolbar: new MockGObject("toolbar"),
        registerActions(ids, handler) {
            for (const id of ids) actions.set(id, handler);
            return () => {
                for (const id of ids) actions.delete(id);
            };
        },
        setStatus() {},
        setDebugAttribute() {},
    };
    const identity = { sessionId: "s-import", revision: 1 };
    const session = {
        liveSessionBridge: {
            captureSessionIdentity: () => identity,
            isSessionIdentityCurrent: () => true,
            getFairyPackageBackend: () => ({
                createBackendStorageFileSystem: (adapter) => adapter,
                ProjectReader: class {
                    async read() { return {}; }
                },
                liftDocumentToUamProject: () => ({
                    packages: [{ id: "srcPkg", name: "ImportedPkg", resources: [] }],
                }),
            }),
            getWorkingProject: () => ({ packages: [] }),
        },
        runExclusive: (task) => task(),
    };
    const dialogs = {
        controller: {
            getActiveDialog: () => activeDialog,
            setActiveDialog: (dialog) => { activeDialog = dialog; },
            requestTextInput(dialogName) {
                return new Promise((resolve) => {
                    const dialog = new MockWindow(dialogName);
                    dialog.modal = true;
                    let settled = false;
                    const close = (value) => {
                        if (settled) return;
                        settled = true;
                        if (activeDialog === dialog) activeDialog = null;
                        resolve(value);
                    };
                    dialog.on("undisplay", {}, () => close(null));
                    activeDialog = dialog;
                    dialog.show();
                    resolveDialogOpened(dialog);
                });
            },
            requestPasteConflictStrategy: async () => null,
        },
    };
    const resourceAuthoring = {
        controller: {
            clearImportRetries() {},
            recordImport() {},
        },
        selectLibraryPackage() {},
    };
    const workbench = new EditorWorkbench({ product: "test-import-dispose" });
    workbench.install([
        {
            id: "test.import.services",
            hotReloadable: false,
            activate(ctx) {
                ctx.provideService(SHELL_CHROME_SERVICE, chrome);
                ctx.provideService(PROJECT_SESSION_SERVICE, session);
                ctx.provideService(DOCUMENT_AUTHORING_SERVICE, { packageId: "" });
                ctx.provideService(PROJECT_EXPLORER_SERVICE, { library: { packageId: "", getInspectorSelection: () => null } });
                ctx.provideService(AUTHORING_DIALOGS_SERVICE, dialogs);
                ctx.provideService(RESOURCE_AUTHORING_SERVICE, resourceAuthoring);
            },
        },
        createFairyPackageImportModule(),
    ]);
    await workbench.start();
    const pkgZipBlob = await createStoredZipBlob([
        { path: "package.xml", data: new TextEncoder().encode("<packageDescription id=\"srcPkg\"><resources/></packageDescription>") },
    ]);
    const pkgZipFile = new File([pkgZipBlob], "ImportedPkg.fairypackage", { type: "application/zip" });

    // Trigger "menu:importFairyPackage" by having document.createElement("input") immediately deliver pkgZipFile.
    const originalCreateElement = globalThis.document.createElement;
    globalThis.window.addEventListener = () => {};
    globalThis.window.removeEventListener = () => {};
    globalThis.document.createElement = (tag) => {
        if (tag === "input") {
            const input = {
                type: "",
                accept: "",
                multiple: false,
                dataset: {},
                style: {},
                files: [pkgZipFile],
                onchange: null,
                remove() {},
                click() {
                    queueMicrotask(() => input.onchange?.());
                },
            };
            return input;
        }
        return originalCreateElement(tag);
    };
    try {
        actions.get("resource:importFairyPackage")();
        const openedDialog = await dialogOpened;
        assert.equal(openedDialog.name, "desktopImportFairyPackageDialog");
        assert.equal(activeDialog, openedDialog);

        const disposedResult = await Promise.race([
            workbench.dispose().then(() => "disposed"),
            new Promise((resolve) => setTimeout(() => resolve("deadlocked"), 1500)),
        ]);
        assert.equal(disposedResult, "disposed", "workbench.dispose() must not deadlock while an import modal dialog is open.");
        assert.equal(activeDialog, null);
        assert.equal(openedDialog.disposed, true);
    } finally {
        globalThis.document.createElement = originalCreateElement;
    }
}

// 5. Regression: BrowserProjectStorage workspace-scoped Web Locks, IDB tx.oncomplete/onabort, open() failure cleanup,
//    file/dir collision rejection, and OPFS writable.abort().
{
    const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalIndexedDb = globalThis.indexedDB;

    function createFakeIndexedDb(options = {}) {
        const databases = new Map();
        const closedDatabases = [];
        const pendingTransactions = [];

        function getDbState(name) {
            if (!databases.has(name)) {
                databases.set(name, {
                    stores: new Map([
                        ["files", new Map()],
                        ["directories", new Map()],
                    ]),
                });
            }
            return databases.get(name);
        }

        const fakeIndexedDb = {
            open(name) {
                const request = {
                    result: null,
                    error: null,
                    onupgradeneeded: null,
                    onsuccess: null,
                    onerror: null,
                };
                queueMicrotask(() => {
                    const state = getDbState(name);
                    const db = {
                        name,
                        closed: false,
                        objectStoreNames: {
                            contains: (storeName) => state.stores.has(storeName),
                        },
                        createObjectStore: (storeName) => {
                            if (!state.stores.has(storeName)) state.stores.set(storeName, new Map());
                        },
                        close() {
                            this.closed = true;
                            closedDatabases.push(name);
                        },
                        transaction(storeName, mode) {
                            const tx = {
                                error: null,
                                oncomplete: null,
                                onabort: null,
                                onerror: null,
                                objectStore(targetName) {
                                    const map = state.stores.get(targetName);
                                    const scheduleWrite = (applyFn) => {
                                        const req = { error: null, onsuccess: null, onerror: null };
                                        const finish = (outcome) => {
                                            if (outcome === "abort") {
                                                tx.error = new Error("Simulated transaction abort");
                                                tx.onabort?.();
                                                return;
                                            }
                                            applyFn();
                                            tx.oncomplete?.();
                                        };
                                        queueMicrotask(() => {
                                            if (options.failNextWriteOnOpen && targetName === "directories") {
                                                options.failNextWriteOnOpen = false;
                                                req.onsuccess?.();
                                                tx.error = new Error("Simulated open mkdir abort");
                                                tx.onabort?.();
                                                return;
                                            }
                                            if (options.manualWriteCommit) {
                                                // Fire request.onsuccess BEFORE transaction completes to verify caller waits on tx.oncomplete!
                                                req.onsuccess?.();
                                                pendingTransactions.push({ finish });
                                                return;
                                            }
                                            applyFn();
                                            req.onsuccess?.();
                                            queueMicrotask(() => tx.oncomplete?.());
                                        });
                                        return req;
                                    };
                                    return {
                                        get(key) {
                                            const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                                            queueMicrotask(() => {
                                                req.result = map.get(key);
                                                req.onsuccess?.();
                                            });
                                            return req;
                                        },
                                        getAll() {
                                            const req = { result: [], error: null, onsuccess: null, onerror: null };
                                            queueMicrotask(() => {
                                                req.result = [...map.values()];
                                                req.onsuccess?.();
                                            });
                                            return req;
                                        },
                                        put(value) {
                                            assert.equal(mode, "readwrite");
                                            return scheduleWrite(() => map.set(value.path, value));
                                        },
                                        delete(key) {
                                            assert.equal(mode, "readwrite");
                                            return scheduleWrite(() => map.delete(key));
                                        },
                                        clear() {
                                            assert.equal(mode, "readwrite");
                                            return scheduleWrite(() => map.clear());
                                        },
                                    };
                                },
                            };
                            return tx;
                        },
                    };
                    request.result = db;
                    request.onupgradeneeded?.();
                    request.onsuccess?.();
                });
                return request;
            },
        };
        return { fakeIndexedDb, closedDatabases, pendingTransactions };
    }

    const heldLocks = new Set();
    const lockHistory = [];
    const fakeLocks = {
        async request(name, opts, callback) {
            lockHistory.push(name);
            if (opts?.ifAvailable && heldLocks.has(name)) {
                return await callback(null);
            }
            heldLocks.add(name);
            try {
                return await callback({ name, mode: opts?.mode || "exclusive" });
            } finally {
                heldLocks.delete(name);
            }
        },
    };

    try {
        // 5A + 5D: Workspace-scoped Web Locks + file/directory collision guard on IndexedDB
        const idbEnv = createFakeIndexedDb();
        globalThis.indexedDB = idbEnv.fakeIndexedDb;
        Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { locks: fakeLocks, storage: {} },
        });

        const wsA = new BrowserProjectStorage("workspace-alpha", "Demo.fairy");
        const wsB = new BrowserProjectStorage("workspace-beta", "Demo.fairy");
        await wsA.initialize();
        await wsB.initialize();
        const fsA = backend.createBackendStorageFileSystem(wsA.getAdapter());
        const fsB = backend.createBackendStorageFileSystem(wsB.getAdapter());

        const lockA = await fsA.acquireSessionLock(".openfairygui.backend.lock");
        const lockB = await fsB.acquireSessionLock(".openfairygui.backend.lock");
        assert.equal(
            heldLocks.has(createWorkspaceSessionLockName("indexeddb", "workspace-alpha", ".openfairygui.backend.lock")),
            true,
        );
        assert.equal(
            heldLocks.has(createWorkspaceSessionLockName("indexeddb", "workspace-beta", ".openfairygui.backend.lock")),
            true,
        );
        await assert.rejects(
            fsA.acquireSessionLock(".openfairygui.backend.lock"),
            (error) => error?.code === "EEXIST",
            "Same workspace must reject concurrent lock acquisition with EEXIST.",
        );
        await lockA.release();
        await lockB.release();
        const lockA2 = await fsA.acquireSessionLock(".openfairygui.backend.lock");
        await lockA2.release();

        // File/directory collision guards in IndexedDB
        await wsA.getAdapter().writeFile("dir/file.txt", "content");
        await assert.rejects(
            wsA.getAdapter().mkdir("dir/file.txt", { recursive: true }),
            (error) => error?.code === "ENOTDIR",
            "mkdir over an existing file must fail with ENOTDIR.",
        );
        await assert.rejects(
            wsA.getAdapter().writeFile("dir", "overwrite-dir"),
            (error) => error?.code === "EISDIR",
            "writeFile over an existing directory must fail with EISDIR.",
        );

        // 5B: IndexedDB write waits for tx.oncomplete and rejects on tx.onabort after request.onsuccess
        const manualOptions = { manualWriteCommit: false };
        const manualIdb = createFakeIndexedDb(manualOptions);
        globalThis.indexedDB = manualIdb.fakeIndexedDb;
        const wsDurability = new BrowserProjectStorage("workspace-durability", "Demo.fairy");
        await wsDurability.initialize();
        const durabilityAdapter = wsDurability.getAdapter();
        manualOptions.manualWriteCommit = true;

        let resolvedEarly = false;
        const writeOk = durabilityAdapter.writeFile("committed.txt", "ok").then(() => { resolvedEarly = true; });
        await new Promise((resolve) => setTimeout(resolve, 10));
        // mkdir(".") ran first in writeFileRaw; flush it, then wait for files.put.
        assert.equal(manualIdb.pendingTransactions.length, 1);
        manualIdb.pendingTransactions.shift().finish("commit");
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(manualIdb.pendingTransactions.length, 1);
        assert.equal(resolvedEarly, false, "putRecord must NOT resolve on request.onsuccess before tx.oncomplete.");
        manualIdb.pendingTransactions.shift().finish("commit");
        await writeOk;
        assert.equal(resolvedEarly, true);

        const writeAborted = durabilityAdapter.writeFile("aborted.txt", "boom");
        await new Promise((resolve) => setTimeout(resolve, 10));
        manualIdb.pendingTransactions.shift().finish("commit"); // mkdir(".")
        await new Promise((resolve) => setTimeout(resolve, 10));
        manualIdb.pendingTransactions.shift().finish("abort"); // files.put aborted after request.onsuccess
        await assert.rejects(writeAborted, /Simulated transaction abort/);

        // 5C: IndexedDB open() cleans up DB handle and rejects cleanly if initial mkdir(".") aborts
        const failOpenOptions = { failNextWriteOnOpen: true };
        const failOpenIdb = createFakeIndexedDb(failOpenOptions);
        globalThis.indexedDB = failOpenIdb.fakeIndexedDb;
        const wsFailOpen = new BrowserProjectStorage("workspace-open-fail", "Demo.fairy");
        const failState = await Promise.race([
            wsFailOpen.initialize(),
            new Promise((_, reject) => setTimeout(() => reject(new Error("initialize() hung forever")), 1000)),
        ]);
        assert.equal(failState.status, "failed");
        assert.equal(failState.available, false);
        assert.deepEqual(failOpenIdb.closedDatabases, ["workspace-open-fail-db"]);

        // 5E: OPFS workspace-scoped locks + writable.abort() on write failure
        let abortCount = 0;
        const createFakeOpfsDir = () => ({
            async getDirectoryHandle() { return createFakeOpfsDir(); },
            async getFileHandle() {
                return {
                    async createWritable() {
                        return {
                            async write() { throw new Error("Simulated OPFS QuotaExceededError"); },
                            async close() {},
                            async abort() { abortCount += 1; },
                        };
                    },
                };
            },
        });
        Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: {
                locks: fakeLocks,
                storage: {
                    getDirectory: async () => createFakeOpfsDir(),
                },
            },
        });
        const opfsA = new BrowserProjectStorage("workspace-alpha", "Demo.fairy");
        const opfsB = new BrowserProjectStorage("workspace-beta", "Demo.fairy");
        const opfsStateA = await opfsA.initialize();
        await opfsB.initialize();
        assert.equal(opfsStateA.kind, "opfs");
        const opfsFsA = backend.createBackendStorageFileSystem(opfsA.getAdapter());
        const opfsFsB = backend.createBackendStorageFileSystem(opfsB.getAdapter());
        const opfsLockA = await opfsFsA.acquireSessionLock(".openfairygui.backend.lock");
        const opfsLockB = await opfsFsB.acquireSessionLock(".openfairygui.backend.lock");
        assert.equal(
            heldLocks.has(createWorkspaceSessionLockName("opfs", "workspace-alpha", ".openfairygui.backend.lock")),
            true,
        );
        assert.equal(
            heldLocks.has(createWorkspaceSessionLockName("opfs", "workspace-beta", ".openfairygui.backend.lock")),
            true,
        );
        await opfsLockA.release();
        await opfsLockB.release();

        await assert.rejects(
            opfsA.getAdapter().writeFile("fail.txt", "payload"),
            /Simulated OPFS QuotaExceededError/,
        );
        assert.equal(abortCount, 1, "OPFS writeFileRaw must call writable.abort() when write() throws.");
    } finally {
        globalThis.indexedDB = originalIndexedDb;
        if (originalNavigatorDescriptor) {
            Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
        } else {
            delete globalThis.navigator;
        }
    }
}

console.log(JSON.stringify({
    ok: true,
    verified: [
        "runtime publish reads toolbar branches comboBox",
        "publish settings persists allowGenCode into codeGeneration",
        "gear editor unbinds pooled row click listeners on re-render",
        "fairy package import closes owned modal dialogs during workbench dispose",
        "browser project storage scopes Web Locks by storage kind and workspace name",
        "indexeddb waits for transaction.oncomplete, rejects onabort, cleans up open() failures, and guards file/dir collisions",
        "opfs aborts writable stream on write failure",
    ],
}));
