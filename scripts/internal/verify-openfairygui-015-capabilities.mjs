import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import * as browserBackend from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const baselineRaw = JSON.parse(readFileSync("assets/resources/editor/runtime/uam-baseline.json", "utf8"));
const baselineProject = baselineRaw.uamProject;

function hydrateBytes(value) {
    if (Array.isArray(value)) return value.map(hydrateBytes);
    if (value && typeof value === "object") {
        if (value.encoding === "base64" && typeof value.data === "string") {
            return new Uint8Array(Buffer.from(value.data, "base64"));
        }
        const out = {};
        for (const [k, v] of Object.entries(value)) out[k] = hydrateBytes(v);
        return out;
    }
    return value;
}

const hydratedBaseline = hydrateBytes(baselineProject);

const {
    registerOpenFairyGuiCoreUtilities,
    clearOpenFairyGuiCoreUtilitiesForTest,
} = await importTypeScriptModule("src/editor/services/OpenFairyGuiCoreBridge.ts");
const { encodeMovieClipJta, parseMovieClipJta } = await importTypeScriptModule("src/editor/commands/MovieClipJtaCodec.ts");
const {
    readBrowserLanguageValues,
    createBrowserLanguageXml,
} = await importTypeScriptModule("src/editor/services/BrowserLanguageFiles.ts");
const { auditProjectResources } = await importTypeScriptModule("src/editor/runtime/ResourceHealthAudit.ts");
const { EditorCommandAdapter } = await importTypeScriptModule("src/editor/commands/EditorCommandAdapter.ts");

function createMemoryStorageAdapter() {
    const files = new Map();
    const dirs = new Set([""]);
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const norm = (p) => {
        const cleaned = String(p || "").replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+/, "").replace(/\/+$/, "");
        return cleaned === "." ? "" : cleaned;
    };
    const adapter = {
        join: (...parts) => norm(parts.filter(Boolean).join("/")),
        dirname: (p) => {
            const n = norm(p);
            const i = n.lastIndexOf("/");
            return i > 0 ? n.slice(0, i) : "";
        },
        resolve: (...parts) => norm(parts.filter(Boolean).join("/")),
        async mkdir(dirPath) {
            const n = norm(dirPath);
            if (!n) return;
            let cur = "";
            for (const seg of n.split("/")) {
                cur = cur ? `${cur}/${seg}` : seg;
                dirs.add(cur);
            }
        },
        async readFile(filePath) {
            const data = files.get(norm(filePath));
            if (!data) throw new Error(`Missing file: ${filePath}`);
            return dec.decode(data);
        },
        async readFileRaw(filePath) {
            const data = files.get(norm(filePath));
            if (!data) throw new Error(`Missing file: ${filePath}`);
            return data.slice();
        },
        async writeFile(filePath, content) {
            await adapter.writeFileRaw(filePath, enc.encode(content));
        },
        async writeFileRaw(filePath, data) {
            const n = norm(filePath);
            const i = n.lastIndexOf("/");
            if (i > 0) await adapter.mkdir(n.slice(0, i));
            files.set(n, data.slice());
        },
        async unlink(filePath) {
            files.delete(norm(filePath));
        },
        async rmdir(dirPath) {
            const n = norm(dirPath);
            dirs.delete(n);
            for (const key of [...files.keys()]) {
                if (key === n || key.startsWith(`${n}/`)) files.delete(key);
            }
        },
        async readdir(dirPath) {
            const n = norm(dirPath);
            const prefix = n ? `${n}/` : "";
            const out = new Set();
            for (const k of files.keys()) {
                if (k.startsWith(prefix)) {
                    const rest = k.slice(prefix.length);
                    if (rest) out.add(rest.split("/")[0]);
                }
            }
            for (const d of dirs) {
                if (d && d.startsWith(prefix)) {
                    const rest = d.slice(prefix.length);
                    if (rest) out.add(rest.split("/")[0]);
                }
            }
            return [...out];
        },
        async exists(p) {
            const n = norm(p);
            return files.has(n) || dirs.has(n);
        },
        async stat(p) {
            const n = norm(p);
            if (files.has(n)) return { kind: "file" };
            if (dirs.has(n)) return { kind: "directory" };
            throw new Error(`Missing path: ${p}`);
        },
        listPaths: () => [...files.keys()].sort(),
    };
    return adapter;
}

// ---------------------------------------------------------------------------
// 1. Verify OpenFairyGUI 0.15.0 bundle exports and core utility bridges
// ---------------------------------------------------------------------------
{
    for (const name of [
        "createBackendHostController",
        "encodeJta",
        "parseJta",
        "extractTranslationStrings",
        "parseStringsXml",
        "serializeStringsXml",
        "publishBrowser",
    ]) {
        assert.equal(typeof browserBackend[name], "function", `Bundle must export ${name}.`);
    }
    assert.ok(Array.isArray(browserBackend.BROWSER_PUBLISH_PROJECT_TYPES));
    for (const target of ["layabox", "cocoscreator", "unity", "threejs", "egret"]) {
        assert.ok(browserBackend.BROWSER_PUBLISH_PROJECT_TYPES.includes(target), `Missing publish target ${target}.`);
    }

    registerOpenFairyGuiCoreUtilities({
        encodeJta: browserBackend.encodeJta,
        parseJta: browserBackend.parseJta,
        extractTranslationStrings: browserBackend.extractTranslationStrings,
        parseStringsXml: browserBackend.parseStringsXml,
        serializeStringsXml: browserBackend.serializeStringsXml,
        browserPublishProjectTypes: browserBackend.BROWSER_PUBLISH_PROJECT_TYPES,
    });

    // Upstream encodeJta delegation with texture deduplication
    const texA = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const texA2 = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const texB = new Uint8Array([137, 80, 78, 71, 9, 8, 7, 6]);
    const dedupedJta = encodeMovieClipJta({
        fps: 24,
        speed: 1,
        repeatDelay: 0,
        swing: false,
        boundsX: 0,
        boundsY: 0,
        boundsWidth: 32,
        boundsHeight: 32,
        frames: [
            { delay: 0, rectX: 0, rectY: 0, rectWidth: 32, rectHeight: 32, textureIndex: 0 },
            { delay: 0, rectX: 0, rectY: 0, rectWidth: 32, rectHeight: 32, textureIndex: 1 },
            { delay: 1, rectX: 0, rectY: 0, rectWidth: 32, rectHeight: 32, textureIndex: 2 },
        ],
        textures: [texA, texA2, texB],
    }, { deduplicateTextures: true });
    const reparsed = parseMovieClipJta(dedupedJta);
    assert.equal(reparsed.textures.length, 2, "Upstream encodeJta must deduplicate identical frame textures.");
    assert.equal(reparsed.frames[0].textureIndex, reparsed.frames[1].textureIndex);

    // Non-zero boundsX/boundsY falls back cleanly preserving exact offsets
    const offsetJta = encodeMovieClipJta({
        fps: 24,
        speed: 1,
        repeatDelay: 0,
        swing: false,
        boundsX: 4,
        boundsY: 6,
        boundsWidth: 32,
        boundsHeight: 32,
        frames: [{ delay: 0, rectX: 0, rectY: 0, rectWidth: 32, rectHeight: 32, textureIndex: 0 }],
        textures: [texA],
    });
    const parsedOffset = parseMovieClipJta(offsetJta);
    assert.equal(parsedOffset.boundsX, 4);
    assert.equal(parsedOffset.boundsY, 6);

    // Upstream parseStringsXml & serializeStringsXml work in Node without DOMParser
    const sampleProject = {
        packages: [{
            id: "pkg12345",
            name: "MainPkg",
            resources: [{
                id: "comp1",
                kind: "component",
                name: "MainView",
                component: {
                    displayList: [{
                        id: "n1",
                        kind: "text",
                        name: "title",
                        text: "Hello & <World>",
                    }],
                },
            }],
        }],
    };
    const serialized = createBrowserLanguageXml(sampleProject, new Map([["pkg12345comp1-n1", "你好 & <世界>"]]));
    assert.match(serialized, /<!-- MainPkg\/MainView -->/);
    assert.match(serialized, /<string name="pkg12345comp1-n1" mz="title">你好 &amp; &lt;世界&gt;<\/string>/);
    const parsedValues = readBrowserLanguageValues(serialized);
    assert.equal(parsedValues.get("pkg12345comp1-n1"), "你好 & <世界>");

    clearOpenFairyGuiCoreUtilitiesForTest();
}

// ---------------------------------------------------------------------------
// 2. BackendHostController: dirty summary, checkpoints, revert, digests, batch bytes
// ---------------------------------------------------------------------------
{
    const storageAdapter = createMemoryStorageAdapter();
    const backendFs = browserBackend.createBackendStorageFileSystem(storageAdapter);

    // Bootstrap file-backed workspace from baseline project
    const bootstrapRuntime = new browserBackend.BackendRuntime({ fileSystem: backendFs });
    const openedBootstrap = bootstrapRuntime.openProjectSession({
        project: structuredClone(hydratedBaseline),
        storage: {
            fileSystem: backendFs,
            fairyPath: "FairyGUI-layabox-demo.fairy",
            canonicalProjectPath: ".",
            canonicalPathKey: "verify-015-workspace",
        },
    });
    assert.equal(openedBootstrap.ok, true);
    const materialized = await bootstrapRuntime.materializeSession({
        sessionId: openedBootstrap.data.sessionId,
        expectedRevision: openedBootstrap.data.revision,
        mode: "fullProject",
        reason: "workspace_bootstrap",
    });
    assert.equal(materialized.ok, true, `Bootstrap materialize failed: ${JSON.stringify(materialized.error)}`);
    await bootstrapRuntime.closeSession({ sessionId: openedBootstrap.data.sessionId });

    // Reopen file-backed session via openSession
    const runtime = new browserBackend.BackendRuntime({ fileSystem: backendFs });
    const hostController = browserBackend.createBackendHostController(runtime);
    const opened = await runtime.openSession({ projectPath: "." });
    assert.equal(opened.ok, true, `openSession failed: ${JSON.stringify(opened.error)}`);
    const sessionId = opened.data.sessionId;

    const targetPkg = hydratedBaseline.packages.find((pkg) => pkg.resources.some((res) => res.kind === "component" && res.component?.displayList?.length > 0));
    const targetComp = targetPkg.resources.find((res) => res.kind === "component" && res.component?.displayList?.length > 0);
    const targetNode = targetComp.component.displayList[0];

    // Initial dirty summary must be clean
    const cleanDirty = hostController.getSessionDirtySummary({ sessionId });
    assert.equal(cleanDirty.ok, true);
    assert.equal(cleanDirty.data.dirty, false);
    assert.equal(cleanDirty.data.changedResources.length, 0);

    // Create clean checkpoint before edit
    const cpClean = await hostController.createCheckpoint({
        sessionId,
        expectedRevision: opened.data.revision,
        label: "before-edit",
    });
    assert.equal(cpClean.ok, true);

    // Apply dirty edit #1
    const edit1 = await runtime.applyTransaction({
        sessionId,
        expectedRevision: opened.data.revision,
        operations: [{
            opId: "edit-1",
            kind: "setDisplayNodeProps",
            selector: {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                displayNodeId: targetNode.id,
            },
            props: {
                position: { x: targetNode.position.x + 25, y: targetNode.position.y + 15 },
            },
        }],
    });
    assert.equal(edit1.ok, true);
    assert.equal(edit1.data.dirty, true);

    // Dirty summary reports dirty=true and strictly reports ONLY the modified component (#224 fixed in 0.16.0)
    const afterEditDirty = hostController.getSessionDirtySummary({ sessionId });
    assert.equal(afterEditDirty.ok, true);
    assert.equal(afterEditDirty.data.dirty, true);
    assert.equal(
        afterEditDirty.data.changedResources.length,
        1,
        "getSessionDirtySummary must report zero false-positive untouched resources on openSession().",
    );
    assert.ok(
        afterEditDirty.data.changedResources.some((entry) => (
            entry.packageId === targetPkg.id && entry.resourceId === targetComp.id && entry.change === "updated"
        )),
        "getSessionDirtySummary must include the modified component.",
    );

    // Create dirty checkpoint
    const cpDirty = await hostController.createCheckpoint({
        sessionId,
        expectedRevision: edit1.data.revision,
        label: "after-edit-1",
    });
    assert.equal(cpDirty.ok, true);
    assert.equal(cpDirty.data.dirty, true);

    const listed = hostController.listCheckpoints({ sessionId });
    assert.equal(listed.ok, true);
    assert.equal(listed.data.length, 2);

    // Apply edit #2
    const edit2 = await runtime.applyTransaction({
        sessionId,
        expectedRevision: edit1.data.revision,
        operations: [{
            opId: "edit-2",
            kind: "setDisplayNodeProps",
            selector: {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                displayNodeId: targetNode.id,
            },
            props: {
                position: { x: targetNode.position.x + 99, y: targetNode.position.y + 88 },
            },
        }],
    });
    assert.equal(edit2.ok, true);

    // Restore dirty checkpoint (#1) and verify EditorCommandAdapter dirty-reset semantics
    const restoredDirty = await hostController.restoreCheckpoint({
        sessionId,
        checkpointId: cpDirty.data.checkpointId,
        expectedRevision: edit2.data.revision,
    });
    assert.equal(restoredDirty.ok, true);
    assert.equal(restoredDirty.data.dirty, true);
    const readAfterRestore = runtime.readSessionState({
        sessionId,
        expectedRevision: restoredDirty.data.revision,
    });
    assert.equal(readAfterRestore.ok, true);
    const restoredNode = readAfterRestore.data.project.packages
        .find((p) => p.id === targetPkg.id).resources
        .find((r) => r.id === targetComp.id).component.displayList
        .find((n) => n.id === targetNode.id);
    assert.equal(restoredNode.position.x, targetNode.position.x + 25);

    const adapter = new EditorCommandAdapter();
    adapter.reset({ project: { id: "p", name: "p", type: 4, version: "3.0" }, packages: [] }, restoredDirty.data.revision, { dirty: true });
    assert.equal(adapter.getSessionState().dirty, true, "Adapter reset with dirty=true must report dirty.");

    // Discard checkpoint
    const discarded = await hostController.discardCheckpoint({
        sessionId,
        checkpointId: cpClean.data.checkpointId,
    });
    assert.equal(discarded.ok, true);
    assert.equal(hostController.listCheckpoints({ sessionId }).data.length, 1);

    // Revert entire session to last saved workspace state
    const reverted = await hostController.revertSession({
        sessionId,
        expectedRevision: restoredDirty.data.revision,
    });
    assert.equal(reverted.ok, true, `revertSession failed: ${JSON.stringify(reverted.error)}`);
    assert.equal(reverted.data.dirty, false);
    const readAfterRevert = runtime.readSessionState({
        sessionId,
        expectedRevision: reverted.data.revision,
    });
    const revertedNode = readAfterRevert.data.project.packages
        .find((p) => p.id === targetPkg.id).resources
        .find((r) => r.id === targetComp.id).component.displayList
        .find((n) => n.id === targetNode.id);
    assert.equal(revertedNode.position.x, targetNode.position.x, "revertSession must restore saved display node position.");
    assert.equal(hostController.getSessionDirtySummary({ sessionId }).data.dirty, false);

    // listResourceDigests + readResourceBytesBatch + ResourceHealthAudit cached digest reuse
    const digests = await hostController.listResourceDigests({
        sessionId,
        expectedRevision: reverted.data.revision,
        includeSha256: true,
    });
    assert.equal(digests.ok, true);
    const imageDigests = digests.data.resources.filter((r) => r.kind === "image" && r.sha256);
    assert.ok(imageDigests.length >= 2, "listResourceDigests must return cached SHA-256 digests for images.");

    const batch = await hostController.readResourceBytesBatch({
        sessionId,
        expectedRevision: reverted.data.revision,
        selectors: imageDigests.slice(0, 2).map((r) => ({ packageId: r.packageId, resourceId: r.resourceId })),
    });
    assert.equal(batch.ok, true);
    assert.equal(batch.data.items.length, 2);
    assert.ok(batch.data.items.every((item) => (
        item.selector?.packageId
        && item.selector?.resourceId
        && item.sourceBytes instanceof Uint8Array
        && item.sourceBytes.byteLength > 0
    )));

    // Verify auditProjectResources detects exact duplicates purely from cached digests (even without sourceBytes)
    const digestMap = new Map([
        ["p1\0imgA", { byteLength: 42, sha256: "deadbeef01" }],
        ["p1\0imgB", { byteLength: 42, sha256: "deadbeef01" }],
    ]);
    const healthReport = await auditProjectResources(
        {
            packages: [{
                id: "p1",
                name: "PkgOne",
                resources: [
                    { id: "imgA", kind: "image", name: "a.png", path: "/", branch: "", exported: true },
                    { id: "imgB", kind: "image", name: "b.png", path: "/", branch: "", exported: true },
                ],
            }],
        },
        () => 1,
        digestMap,
    );
    assert.equal(healthReport.duplicateGroups, 1, "ResourceHealthAudit must reuse cached SHA-256 digests.");

    await hostController.dispose();

    // Normalized in-memory openProjectSession reports exact 1-resource dirty summary
    const memRuntime = new browserBackend.BackendRuntime();
    const memHost = browserBackend.createBackendHostController(memRuntime);
    const memOpened = memRuntime.openProjectSession({ project: structuredClone(hydratedBaseline) });
    assert.equal(memOpened.ok, true);
    const memEdit = await memRuntime.applyTransaction({
        sessionId: memOpened.data.sessionId,
        expectedRevision: memOpened.data.revision,
        operations: [{
            opId: "mem-edit-1",
            kind: "setDisplayNodeProps",
            selector: {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                displayNodeId: targetNode.id,
            },
            props: {
                position: { x: targetNode.position.x + 7, y: targetNode.position.y + 3 },
            },
        }],
    });
    assert.equal(memEdit.ok, true);
    const memDirty = memHost.getSessionDirtySummary({ sessionId: memOpened.data.sessionId });
    assert.equal(memDirty.ok, true);
    assert.equal(memDirty.data.changedResources.length, 1);
    assert.equal(memDirty.data.changedResources[0].resourceId, targetComp.id);
    await memHost.dispose();
}

// ---------------------------------------------------------------------------
// 3. Static wiring checks for UI & multi-engine publish isolation
// ---------------------------------------------------------------------------
{
    const shellSource = readFileSync("src/editor/EditorShell.ts", "utf8");
    const bridgeSource = readFileSync("src/editor/services/BrowserLiveSessionBridge.ts", "utf8");
    const publishDialogSource = readFileSync("src/editor/dialogs/PublishSettingsEditor.ts", "utf8");
    const checkpointsDialogSource = readFileSync("src/editor/dialogs/SessionCheckpointsDialog.ts", "utf8");
    const resourceHealthModuleSource = readFileSync("src/editor/modules/ResourceHealthModule.ts", "utf8");

    assert.ok(shellSource.includes("workspaceMenuRevert"), "File menu must expose revert workspace action.");
    assert.ok(shellSource.includes("workspaceMenuCheckpoints"), "File menu must expose session checkpoints action.");
    assert.ok(shellSource.includes("requestSaveConfirmDialog"), "EditorShell must wire SaveConfirmDialog for sole dirty tab close.");
    assert.ok(checkpointsDialogSource.includes('UIPackage.createObject("Builder", "SaveConfirmDialog")'));
    assert.ok(!checkpointsDialogSource.includes('createObject("Builder", "WindowFrame")'), "SessionCheckpointsDialog must use exported Builder/ConfirmDialog shell instead of unexported WindowFrame.");
    assert.ok(publishDialogSource.includes("publishTargetEngine"), "PublishSettingsEditor must expose multi-engine publish target selector.");
    assert.ok(bridgeSource.includes("createInMemoryPublishOutputAdapter"), "Non-Laya publish targets must use isolated memory output without polluting .fairygui-runtime.");
    assert.ok(resourceHealthModuleSource.includes("listResourceDigests"), "ResourceHealthModule must pass backend cached digests.");
}

console.log(JSON.stringify({
    ok: true,
    verified: [
        "bundle_exports_015",
        "encodeJta_deduplication_and_bounds_fallback",
        "strings_xml_upstream_bridge",
        "host_controller_dirty_summary",
        "host_controller_checkpoints_and_adapter_dirty_reset",
        "host_controller_revert_session",
        "host_controller_resource_digests_and_batch_bytes",
        "resource_health_audit_cached_digests",
        "ui_and_multi_target_publish_wiring",
    ],
}));
