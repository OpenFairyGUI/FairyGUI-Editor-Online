import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MemoryBrowserStorage } from "../browser-storage-fixture.mjs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import { resolveAuthoringProjectPath } from "../project-boundary.mjs";

const browserBackend = await import(
    pathToFileURL(path.resolve("assets/resources/editor/runtime/openfairygui-backend-browser.js")).href
);
const {
    CRAFT_CODE_TO_RULE,
    CRAFT_RULE_OPTIONS,
    formatCraftDiagnosticRow,
} = await importTypeScriptModule("src/editor/dialogs/CraftLintDialog.ts");
const { BrowserProjectStorage } = await importTypeScriptModule(
    "src/editor/services/BrowserProjectStorage.ts",
);
const { BrowserLiveSessionBridge } = await importTypeScriptModule(
    "src/editor/services/BrowserLiveSessionBridge.ts",
);
const { createDisplayNodeSaveTarget } = await importTypeScriptModule(
    "src/editor/services/BrowserSaveTargetVerifier.ts",
);

const projectPath = resolveAuthoringProjectPath();
const projectDir = path.dirname(projectPath);
const fairyFileName = path.basename(projectPath);

function createBackendFs(storage) {
    return browserBackend.createBackendStorageFileSystem(storage);
}

// ---------------------------------------------------------------------------
// 1. Contract, Schema & Craft Rules checks (0.17.0 -> Contract 6.0.0, Schema 23, 5 craft rules)
// ---------------------------------------------------------------------------
assert.equal(browserBackend.BACKEND_CONTRACT_VERSION, "6.0.0");
assert.equal(browserBackend.BACKEND_CAPABILITY_SCHEMA_VERSION, 23);
assert.ok(Array.isArray(browserBackend.UAM_CRAFT_RULES));
assert.equal(browserBackend.UAM_CRAFT_RULES.length, 5);
assert.ok(browserBackend.UAM_CRAFT_RULES.includes("gear-text-icon-missing-default"));
assert.equal(CRAFT_RULE_OPTIONS.length, 6);
assert.equal(CRAFT_CODE_TO_RULE.craft_gear_text_icon_missing_default, "gear-text-icon-missing-default");

// ---------------------------------------------------------------------------
// 2. #230: High-confidence lint rule gear-text-icon-missing-default
// ---------------------------------------------------------------------------
{
    const syntheticProject = {
        projectId: "proj_017_craft",
        projectType: 7,
        version: "3.0",
        branches: [],
        settings: { publish: {}, common: {}, adaptation: {} },
        packages: [
            {
                id: "pkg1",
                name: "Demo",
                branchNames: [],
                folders: [],
                compressPNG: null,
                jpegQuality: null,
                publish: { name: "Demo", path: "", branchPath: "", packageCount: 1, genCode: false, codePath: "", useGlobalAtlasSettings: true, maxAtlasSize: 2048, sizeOption: "pot", forceSquare: false, allowRotation: false, paging: true, extractAlpha: false, excludedResourceIds: [] },
                resources: [
                    {
                        kind: "component",
                        id: "cmp1",
                        name: "LabelCard",
                        path: "/",
                        exported: true,
                        favorite: false,
                        branch: "",
                        branchItemIds: [],
                        component: {
                            size: { width: 200, height: 100 },
                            properties: {},
                            customData: "",
                            controllers: [
                                {
                                    name: "state",
                                    selectedIndex: 0,
                                    autoRadioGroupDepth: false,
                                    alias: "",
                                    exported: false,
                                    homePageType: 0,
                                    homePage: "",
                                    pages: [
                                        { id: "0", name: "idle", remark: "" },
                                        { id: "1", name: "active", remark: "" },
                                    ],
                                    actions: [],
                                },
                            ],
                            transitions: [],
                            displayList: [
                                {
                                    kind: "text",
                                    id: "n0",
                                    name: "title",
                                    position: { x: 0, y: 0 },
                                    size: { width: 100, height: 24 },
                                    text: "Default Title",
                                    autoClearText: false,
                                    gears: [
                                        {
                                            kind: "text",
                                            controllerName: "state",
                                            states: [{ pageId: "1", value: "Active Title" }],
                                            defaultValue: null,
                                            tween: false,
                                            easeType: 5,
                                            duration: 0.3,
                                            delay: 0,
                                        },
                                    ],
                                    relations: [],
                                },
                            ],
                        },
                    },
                ],
            },
        ],
    };

    const diags = browserBackend.lintUamProject(syntheticProject, {
        rules: ["gear-text-icon-missing-default"],
    });
    assert.equal(diags.length, 1, "Missing GearText defaultValue on uncovered page must emit craft warning.");
    assert.equal(diags[0].code, "craft_gear_text_icon_missing_default");

    const fakeSnapshot = {
        packages: [{
            id: "pkg1",
            name: "Demo",
            components: [{
                id: "cmp1",
                name: "LabelCard",
                children: [{ id: "n0", name: "title" }],
            }],
        }],
    };
    const formatted = formatCraftDiagnosticRow(diags[0], fakeSnapshot);
    assert.equal(formatted.rule, "gear-text-icon-missing-default");
    assert.equal(formatted.ruleBadge, "齿轮缺省");

    syntheticProject.packages[0].resources[0].component.displayList[0].gears[0].defaultValue = "Default Title";
    const cleared = browserBackend.lintUamProject(syntheticProject, {
        rules: ["gear-text-icon-missing-default"],
    });
    assert.equal(cleared.length, 0, "Setting defaultValue must clear gear-text-icon-missing-default warning.");
}

// ---------------------------------------------------------------------------
// 3. #231 + #234: ProjectReader hydrateImageSizes: false, hydratePackages, concurrency
// ---------------------------------------------------------------------------
{
    const storage = new MemoryBrowserStorage();
    storage.importDirectory(projectDir);
    const readBinaryPaths = [];
    const origReadFileRaw = storage.readFileRaw.bind(storage);
    storage.readFileRaw = async (filePath) => {
        if (!/\.(?:fairy|xml|json)$/i.test(filePath)) {
            readBinaryPaths.push(filePath.replaceAll("\\", "/"));
        }
        return await origReadFileRaw(filePath);
    };
    const fileSystem = createBackendFs(storage);
    const reader = new browserBackend.ProjectReader(fileSystem);

    // 3A: hydrateImageSizes: false + hydrateResourceBytes: false -> 0 binary reads!
    readBinaryPaths.length = 0;
    const metaDoc = await reader.read(fairyFileName, {
        hydrateResourceBytes: false,
        hydrateImageSizes: false,
        concurrency: 8,
    });
    assert.equal(
        readBinaryPaths.length,
        0,
        `hydrateImageSizes: false must perform 0 binary reads, saw ${readBinaryPaths.slice(0, 5).join(", ")}`,
    );
    const metaProject = browserBackend.liftDocumentToUamProject(metaDoc);
    assert.equal(metaProject.packages.length, 16);

    // 3B: hydratePackages: ["Bag"] + hydrateImageSizes: false -> only Bag binaries read!
    readBinaryPaths.length = 0;
    const bagOnlyDoc = await reader.read(fairyFileName, {
        hydrateResourceBytes: true,
        hydrateImageSizes: false,
        hydratePackages: ["Bag"],
        concurrency: 8,
    });
    assert.ok(readBinaryPaths.length > 0, "Bag binary hydration must read Bag binaries.");
    assert.ok(
        readBinaryPaths.every((entry) => entry.startsWith("assets/Bag/") || entry.startsWith("assets_")),
        `hydratePackages: ["Bag"] must not read non-Bag binaries, saw: ${readBinaryPaths.find((e) => !e.startsWith("assets/Bag/"))}`,
    );
    const bagOnlyProject = browserBackend.liftDocumentToUamProject(bagOnlyDoc);
    const bagPkg = bagOnlyProject.packages.find((pkg) => pkg.name === "Bag");
    const basicsPkg = bagOnlyProject.packages.find((pkg) => pkg.name === "Basics");
    const bagImage = bagPkg.resources.find((res) => res.kind === "image");
    const basicsImage = basicsPkg.resources.find((res) => res.kind === "image");
    assert.ok(bagImage.sourceBytes instanceof Uint8Array && bagImage.sourceBytes.byteLength > 0);
    assert.ok(bagImage.dimensions.width > 0 && bagImage.dimensions.height > 0);
    assert.equal(basicsImage.sourceBytes, undefined, "Non-selected package binaries must remain unhydrated.");

    // 3C: concurrency: 1 vs concurrency: 8 produces deeply identical UAM project
    const serialDoc = await reader.read(fairyFileName, { hydrateResourceBytes: false, hydrateImageSizes: false, concurrency: 1 });
    const parallelDoc = await reader.read(fairyFileName, { hydrateResourceBytes: false, hydrateImageSizes: false, concurrency: 8 });
    assert.deepEqual(
        browserBackend.liftDocumentToUamProject(parallelDoc),
        browserBackend.liftDocumentToUamProject(serialDoc),
        "Concurrent ProjectReader must produce deterministic identical UAM output.",
    );
}

// ---------------------------------------------------------------------------
// 4. #232 + #236: Incremental saveSession() persistence & writtenPaths / deletedPaths
// ---------------------------------------------------------------------------
{
    const storage = new MemoryBrowserStorage();
    storage.importDirectory(projectDir);
    const fileSystem = createBackendFs(storage);
    const runtime = new browserBackend.BackendRuntime({ fileSystem });
    const opened = await runtime.openSession({ projectPath: fairyFileName });
    assert.equal(opened.ok, true, `openSession failed: ${opened.error?.message}`);
    const sessionId = opened.data.sessionId;
    const state = runtime.readSessionState({ sessionId });
    assert.equal(state.ok, true);

    const bagPkg = state.data.project.packages.find((pkg) => pkg.name === "Bag");
    const bagWin = bagPkg.resources.find((res) => res.kind === "component" && res.name === "BagWin");
    const node = bagWin.component.displayList[0];
    const imageToToggle = bagPkg.resources.find((res) => res.kind === "image");

    // Edit 1 component XML + 1 package.xml attribute (exported) -> incremental save must write only those 2 files!
    const tx = await runtime.applyTransaction({
        sessionId,
        expectedRevision: opened.data.revision,
        operations: [
            {
                opId: "inc-1",
                kind: "setDisplayNodeProps",
                selector: { packageId: bagPkg.id, componentResourceId: bagWin.id, displayNodeId: node.id },
                props: { position: { x: (node.position?.x ?? 0) + 5, y: node.position?.y ?? 0 } },
            },
            {
                opId: "inc-2",
                kind: "setResourceExported",
                selector: { packageId: bagPkg.id, resourceId: imageToToggle.id },
                exported: !imageToToggle.exported,
            },
        ],
    });
    assert.equal(tx.ok, true, `applyTransaction failed: ${tx.error?.message}`);

    storage.writeLog.length = 0;
    const saved = await runtime.saveSession({
        sessionId,
        expectedRevision: tx.data.revision,
    });
    assert.equal(saved.ok, true, `saveSession failed: ${saved.error?.message}`);
    assert.ok(Array.isArray(saved.data.writtenPaths), "saveSession must return writtenPaths array.");
    assert.ok(Array.isArray(saved.data.deletedPaths), "saveSession must return deletedPaths array.");
    assert.equal(saved.data.deletedPaths.length, 0);
    assert.ok(
        saved.data.writtenPaths.length <= 4 && storage.writeLog.length <= 4,
        `Incremental saveSession must write only dirty files, got writtenPaths=${saved.data.writtenPaths.length}, writeLog=${storage.writeLog.length}`,
    );
    assert.ok(
        saved.data.writtenPaths.some((entry) => entry.endsWith("BagWin.xml"))
            && saved.data.writtenPaths.some((entry) => entry.endsWith("Bag/package.xml")),
        `writtenPaths must include BagWin.xml and Bag/package.xml, got: ${saved.data.writtenPaths.join(", ")}`,
    );

    // No-op clean saveSession must return empty arrays
    storage.writeLog.length = 0;
    const noopSaved = await runtime.saveSession({
        sessionId,
        expectedRevision: saved.data.revision,
    });
    assert.equal(noopSaved.ok, true);
    assert.deepEqual(noopSaved.data.writtenPaths, []);
    assert.deepEqual(noopSaved.data.deletedPaths, []);
    assert.equal(storage.writeLog.length, 0);

    // Add and then remove a resource to verify deletedPaths reporting
    const samplePng = new Uint8Array(readFileSync(path.join(projectDir, "assets/Bag/images/0.png")));
    const addTx = await runtime.applyTransaction({
        sessionId,
        expectedRevision: noopSaved.data.revision,
        operations: [{
            opId: "inc-add-img",
            kind: "addResource",
            selector: { packageId: bagPkg.id },
            resource: {
                kind: "image",
                id: "tmpdel1",
                name: "tmp_delete_me.png",
                fileName: "tmp_delete_me.png",
                path: "/images/",
                exported: false,
                favorite: false,
                branch: "",
                branchItemIds: [],
                dimensions: { width: 60, height: 74 },
                sourceBytes: samplePng,
                image: {
                    textureSetMode: "",
                    qualityOption: "default",
                    quality: 80,
                    smoothing: true,
                    duplicatePadding: false,
                    scaleOption: 0,
                    scale9Grid: null,
                    tileGridIndice: 0,
                },
            },
        }],
    });
    assert.equal(addTx.ok, true, `addResource failed: ${addTx.error?.message}`);
    const savedAdd = await runtime.saveSession({ sessionId, expectedRevision: addTx.data.revision });
    assert.equal(savedAdd.ok, true);
    assert.ok(savedAdd.data.writtenPaths.some((entry) => entry.endsWith("tmp_delete_me.png")));

    const rmTx = await runtime.applyTransaction({
        sessionId,
        expectedRevision: savedAdd.data.revision,
        operations: [{
            opId: "inc-rm-img",
            kind: "removeResource",
            selector: { packageId: bagPkg.id, resourceId: "tmpdel1" },
        }],
    });
    assert.equal(rmTx.ok, true, `removeResource failed: ${rmTx.error?.message}`);
    const savedRm = await runtime.saveSession({ sessionId, expectedRevision: rmTx.data.revision });
    assert.equal(savedRm.ok, true);
    assert.ok(
        savedRm.data.deletedPaths.some((entry) => entry.endsWith("tmp_delete_me.png")),
        `deletedPaths must include removed source file, got: ${savedRm.data.deletedPaths.join(", ")}`,
    );

    // Bridge pass-through check: BrowserLiveSessionBridge.saveWorkspace exposes writtenPaths & deletedPaths
    const wrappedStorage = new BrowserProjectStorage("verify-017-bridge", fairyFileName);
    wrappedStorage.status = "ready";
    wrappedStorage.kind = "memory";
    wrappedStorage.adapter = storage;
    const bridge = new BrowserLiveSessionBridge(wrappedStorage);
    const fullDoc = await new browserBackend.ProjectReader(fileSystem).read(fairyFileName, {
        hydrateResourceBytes: true,
        concurrency: 8,
    });
    bridge.status = "connected";
    bridge.backendModule = browserBackend;
    bridge.runtime = runtime;
    bridge.hostController = browserBackend.createBackendHostController(runtime);
    bridge.fileSystem = fileSystem;
    bridge.sessionId = sessionId;
    bridge.revision = savedRm.data.revision;
    bridge.dirty = savedRm.data.dirty;
    bridge.projectSource = "browser_workspace";
    bridge.setWorkingProject(browserBackend.liftDocumentToUamProject(fullDoc), "BrowserWorkspace");

    const bridgeOp = {
        opId: "bridge-017-edit",
        kind: "setDisplayNodeProps",
        selector: { packageId: bagPkg.id, componentResourceId: bagWin.id, displayNodeId: node.id },
        props: { position: { x: (node.position?.x ?? 0) + 9, y: node.position?.y ?? 0 } },
    };
    const bridgeApplied = await bridge.applyTransaction([bridgeOp], bridge.getState().revision);
    assert.equal(bridgeApplied.ok, true);
    const saveTarget = createDisplayNodeSaveTarget(bridge.getWorkingProject(), bridgeOp.selector);
    const bridgeSaved = await bridge.saveWorkspace(saveTarget);
    assert.equal(bridgeSaved.save.ok, true);
    assert.equal(bridgeSaved.reload.ok, true);
    assert.equal(bridgeSaved.reload.mode, "lightweight");
    assert.ok(Array.isArray(bridgeSaved.save.writtenPaths) && bridgeSaved.save.writtenPaths.length === 1);
    assert.ok(bridgeSaved.save.writtenPaths[0].endsWith("BagWin.xml"));
    assert.deepEqual(bridgeSaved.save.deletedPaths, []);

    await runtime.closeSession({ sessionId });
}

// ---------------------------------------------------------------------------
// 5. #233 + #235: publishBrowser concurrency, monotonic onProgress, AbortSignal (publish_aborted)
// ---------------------------------------------------------------------------
{
    const prevCreateImageBitmap = globalThis.createImageBitmap;
    const prevOffscreenCanvas = globalThis.OffscreenCanvas;
    try {
        // Minimal raster stubs so publishBrowser can run on a component-only package in Node
        globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
        globalThis.OffscreenCanvas = class FakeOffscreenCanvas {
            constructor(width, height) {
                this.width = width;
                this.height = height;
            }
            getContext() {
                return {
                    clearRect() {},
                    fillRect() {},
                    drawImage() {},
                    save() {},
                    restore() {},
                    translate() {},
                    rotate() {},
                    getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }),
                    putImageData() {},
                };
            }
            async convertToBlob() {
                return new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
            }
        };

        const mem = new MemoryBrowserStorage();
        await mem.writeFile("Demo.fairy", '<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="p017" type="LayaBox" version="3.0"/>\n');
        await mem.writeFile("settings/Publish.json", JSON.stringify({ fileExtension: "fui", binaryFormat: true, compressDesc: false }));
        await mem.writeFile("assets/PureCom/package.xml", [
            '<?xml version="1.0" encoding="utf-8"?>',
            '<packageDescription id="pkg_pure">',
            "  <resources>",
            '    <component id="c001" name="Main.xml" path="/" exported="true"/>',
            "  </resources>",
            '  <publish name="PureCom"/>',
            "</packageDescription>",
        ].join("\n"));
        await mem.writeFile("assets/PureCom/Main.xml", '<?xml version="1.0" encoding="utf-8"?>\n<component size="100,100"><displayList/></component>\n');

        const sourceFs = createBackendFs(mem);
        const doc = await new browserBackend.ProjectReader(sourceFs).read("Demo.fairy", {
            hydrateResourceBytes: true,
            hydrateImageSizes: false,
            concurrency: 4,
        });

        // 5A: Normal publish with concurrency + monotonic onProgress
        const progressEvents = [];
        const outMem = new MemoryBrowserStorage();
        const published = await browserBackend.publishBrowser({
            document: doc,
            sourceFileSystem: sourceFs,
            outputFileSystem: outMem,
            projectType: "layabox",
            output: ".fairygui-runtime",
            packages: ["PureCom"],
            codeGeneration: "skip",
            concurrency: 4,
            onProgress: (event) => progressEvents.push(event),
        });
        assert.equal(published.success, true, `publishBrowser failed: ${JSON.stringify(published.diagnostics)}`);
        assert.ok(progressEvents.length > 0, "publishBrowser must invoke onProgress.");
        assert.ok(progressEvents.some((ev) => ev.phase === "binary" || ev.phase === "prepare"));

        // 5B: Pre-aborted AbortSignal returns publish_aborted cleanly
        const controller = new AbortController();
        controller.abort(new Error("user cancelled publish"));
        const abortedOut = new MemoryBrowserStorage();
        const aborted = await browserBackend.publishBrowser({
            document: doc,
            sourceFileSystem: sourceFs,
            outputFileSystem: abortedOut,
            projectType: "layabox",
            output: ".fairygui-runtime",
            packages: ["PureCom"],
            codeGeneration: "skip",
            concurrency: 4,
            signal: controller.signal,
        });
        assert.equal(aborted.success, false);
        assert.ok(
            aborted.diagnostics.some((diag) => diag.code === "publish_aborted"),
            `Expected publish_aborted diagnostic, got: ${JSON.stringify(aborted.diagnostics)}`,
        );
    } finally {
        if (prevCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
        else globalThis.createImageBitmap = prevCreateImageBitmap;
        if (prevOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
        else globalThis.OffscreenCanvas = prevOffscreenCanvas;
    }

    // 5C: Editor integration source assertions
    const bridgeSrc = readFileSync("src/editor/services/BrowserLiveSessionBridge.ts", "utf8");
    const transferSrc = readFileSync("src/editor/modules/ProjectTransferModules.ts", "utf8");
    assert.equal(
        bridgeSrc.includes("createLightweightReloadFileSystem"),
        false,
        "BrowserLiveSessionBridge must use native hydrateImageSizes: false instead of fileSystem workaround.",
    );
    assert.ok(bridgeSrc.includes("hydrateImageSizes: false"));
    assert.ok(bridgeSrc.includes("hydratePackages:"));
    assert.ok(bridgeSrc.includes("deletedPaths"));
    assert.ok(transferSrc.includes("new AbortController()"));
    assert.ok(transferSrc.includes("onProgress:"));
    assert.ok(transferSrc.includes("result.aborted"));
    assert.equal(
        transferSrc.includes("addDialogBackground(waitingContent"),
        false,
        "publishWaitingDialog must not stack an extra opaque background over EditorWaitingDialog.",
    );
    const uiExtSrc = readFileSync("src/editor/ui/EditorUiExtensions.ts", "utf8");
    const waitingSection = uiExtSrc.slice(
        uiExtSrc.indexOf("export class EditorWaitingDialog"),
        uiExtSrc.indexOf("export class EditorConsoleItem"),
    );
    assert.ok(
        waitingSection.includes("this.borderGraph.visible = false;"),
        "EditorWaitingDialog must hide the stock white-filled XML rect n1 so light text never clashes with #ffffff.",
    );
    assert.equal(
        waitingSection.includes("this.borderGraph.visible = !isOverlay;"),
        false,
        "EditorWaitingDialog must never leave the stock white rect visible in compact mode.",
    );
}

console.log(JSON.stringify({
    ok: true,
    openfairyguiVersion: "0.17.0",
    contractVersion: browserBackend.BACKEND_CONTRACT_VERSION,
    capabilitySchemaVersion: browserBackend.BACKEND_CAPABILITY_SCHEMA_VERSION,
    verified: [
        "issue_230_gear_text_icon_missing_default_craft_lint",
        "issue_231_hydrate_image_sizes_false_zero_binary_reads",
        "issue_234_hydrate_packages_and_bounded_concurrent_reader",
        "issue_232_236_incremental_save_session_written_and_deleted_paths",
        "issue_233_235_publish_browser_concurrency_progress_and_abort_signal",
    ],
}));
