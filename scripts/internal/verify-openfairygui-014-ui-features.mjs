import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import * as browserBackend from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const baselineRaw = JSON.parse(readFileSync("assets/resources/editor/runtime/uam-baseline.json", "utf8"));
const baselineProject = baselineRaw.uamProject;
const baselineSnapshot = JSON.parse(readFileSync("assets/resources/editor/project-snapshot.json", "utf8"));

const {
    readSkeletonResourceProps,
    prepareSetSkeletonResourceProps,
} = await importTypeScriptModule("src/editor/commands/ResourceTransactions.ts");
const {
    createTransactionSaveTarget,
    verifySaveTarget,
} = await importTypeScriptModule("src/editor/services/BrowserSaveTargetVerifier.ts");
const {
    CRAFT_CODE_TO_RULE,
    CRAFT_RULE_OPTIONS,
    resolveCraftDiagnosticTarget,
    formatCraftDiagnosticRow,
} = await importTypeScriptModule("src/editor/dialogs/CraftLintDialog.ts");
const { EditorCommandAdapter } = await importTypeScriptModule("src/editor/commands/EditorCommandAdapter.ts");
const { AUTHORING_PREVIEW_PROJECTION_MATRIX } = await importTypeScriptModule("src/editor/runtime/AuthoringPreviewProjection.ts");

// ---------------------------------------------------------------------------
// 1. Live single-component preview compiler (dirty session + loader lifecycle)
// ---------------------------------------------------------------------------
{
    assert.equal(typeof browserBackend.compileBackendSessionComponentPreview, "function");
    assert.equal(typeof browserBackend.createBackendHostController, "function");
    assert.equal(typeof browserBackend.lintUamProject, "function");
    assert.ok(Array.isArray(browserBackend.UAM_CRAFT_RULES) && browserBackend.UAM_CRAFT_RULES.length >= 4);

    const runtime = new browserBackend.BackendRuntime();
    const opened = runtime.openProjectSession({ project: structuredClone(baselineProject) });
    assert.equal(opened.ok, true, "openProjectSession must succeed on baseline project.");
    const sessionId = opened.data.sessionId;

    const targetPkg = baselineProject.packages.find((pkg) => pkg.resources.some((res) => res.kind === "component" && res.component?.displayList?.length > 0));
    assert.ok(targetPkg, "Baseline must contain a package with a non-empty component.");
    const targetComp = targetPkg.resources.find((res) => res.kind === "component" && res.component?.displayList?.length > 0);
    const targetNode = targetComp.component.displayList[0];

    // Make an UNSAVED dirty edit before compiling live preview.
    const dirtyApply = await runtime.applyTransaction({
        sessionId,
        expectedRevision: 0,
        operations: [{
            opId: "dirty-preview-edit",
            kind: "setDisplayNodeProps",
            selector: {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                displayNodeId: targetNode.id,
            },
            props: {
                position: {
                    x: targetNode.position.x + 17,
                    y: targetNode.position.y + 9,
                },
            },
        }],
    });
    assert.equal(dirtyApply.ok, true, "Dirty edit must succeed.");
    assert.equal(dirtyApply.data.dirty, true);
    assert.equal(dirtyApply.data.revision, 1);

    const compiled = await browserBackend.compileBackendSessionComponentPreview(runtime, {
        sessionId,
        expectedRevision: 1,
        allowDirty: true,
        selector: {
            packageId: targetPkg.id,
            componentResourceId: targetComp.id,
        },
        compressed: false,
        forceExportTarget: true,
        includeGlobalCommonResources: true,
    });
    assert.equal(compiled.ok, true, `compileBackendSessionComponentPreview failed: ${JSON.stringify(compiled.error)}`);
    assert.ok(compiled.data.packages.length >= 1, "Compiled preview must emit at least one package.");
    const compiledTargetPkg = compiled.data.packages.find((pkg) => pkg.packageId === targetPkg.id);
    assert.ok(compiledTargetPkg, "Compiled preview must contain the target package.");
    assert.ok(compiledTargetPkg.fuiBytes instanceof Uint8Array && compiledTargetPkg.fuiBytes.byteLength > 0);
    assert.ok(compiledTargetPkg.resources instanceof Map, "Compiled preview package resources must be a Map<string, Uint8Array>.");

    // Test AuthoringRuntimePackageLoader live_preview mount, cache reuse, shell collision guard,
    // publishName-prefixed atlas/sound lookup, missing-atlas fail-closed, and Blob/BitmapFont cleanup.
    const packages = [];
    const createdBlobUrls = [];
    const revokedBlobUrls = [];
    const loadedAssets = new Map();
    const unregisteredBitmapFonts = [];
    let blobSeq = 0;
    let added = 0;
    let removed = 0;
    let unloaded = 0;
    let missingAtlasMode = false;

    const prevFgui = globalThis.fgui;
    const prevLaya = globalThis.Laya;
    const prevCreateObjectURL = URL.createObjectURL;
    const prevRevokeObjectURL = URL.revokeObjectURL;

    URL.createObjectURL = () => {
        const url = `blob:live-preview-${++blobSeq}`;
        createdBlobUrls.push(url);
        return url;
    };
    URL.revokeObjectURL = (url) => {
        revokedBlobUrls.push(url);
    };
    globalThis.Laya = {
        Loader: { IMAGE: "image", SOUND: "sound" },
        Text: {
            unregisterBitmapFont(name, destroy) {
                unregisteredBitmapFonts.push({ name, destroy });
            },
        },
    };
    globalThis.fgui = {
        PackageItemType: { Atlas: 4, Sound: 2, Font: 5 },
        AssetProxy: {
            inst: {
                async load(urls) {
                    const list = Array.isArray(urls) ? urls : [urls];
                    for (const entry of list) {
                        const url = typeof entry === "string" ? entry : entry.url;
                        loadedAssets.set(url, { url, width: 64, height: 64 });
                    }
                },
                getItemRes(item) {
                    return loadedAssets.get(item.file) || null;
                },
            },
        },
        UIPackage: {
            addPackage(resKey) {
                added += 1;
                const pkg = {
                    id: targetPkg.id,
                    name: targetPkg.name,
                    resKey,
                    customId: "",
                    items: [
                        // Mirror real FairyGUI UIPackage.loadPackage: Atlas/Sound/Misc get `${resKey}_` prefix.
                        { id: "atlas_img01", file: `${resKey}_atlas_img01.png`, type: 4 },
                        { id: "snd01", file: `${resKey}_snd01.wav`, type: 2 },
                        { id: "font01", file: null, type: 5, bitmapFont: { fontSize: 32 } },
                    ],
                    unloadAssets() { unloaded += 1; },
                };
                packages.push(pkg);
                return pkg;
            },
            getByName(name) {
                return packages.find((pkg) => pkg.name === name) || null;
            },
            getById(id) {
                return packages.find((pkg) => pkg.customId === id || pkg.name === id) || null;
            },
            removePackage(id) {
                const index = packages.findIndex((pkg) => pkg.customId === id || pkg.name === id);
                if (index >= 0) {
                    packages.splice(index, 1);
                    removed += 1;
                }
            },
        },
    };

    try {
        const { AuthoringRuntimePackageLoader } = await importTypeScriptModule("src/editor/runtime/AuthoringRuntimePackageLoader.ts");
        let compileCalls = 0;
        let currentRevision = 1;
        let emitShellCollision = false;

        const loader = new AuthoringRuntimePackageLoader(
            () => ({
                adapter: {
                    async exists() { return false; },
                    async readFile() { throw new Error("missing"); },
                    async readFileRaw() { throw new Error("missing"); },
                    join(...parts) { return parts.join("/"); },
                },
                revision: "unpublished",
            }),
            async (selector) => {
                compileCalls += 1;
                if (emitShellCollision) {
                    return {
                        ok: true,
                        data: {
                            revision: currentRevision,
                            durationMs: 2,
                            target: {
                                packageId: selector.packageId,
                                packageName: "Basic",
                                componentResourceId: selector.componentResourceId,
                                componentName: "CollisionComp",
                            },
                            dependencyPackageIds: [selector.packageId],
                            warnings: [],
                            packages: [{
                                packageId: selector.packageId,
                                packageName: "Basic",
                                publishName: "Basic",
                                fileName: "Basic.fui",
                                fuiBytes: new Uint8Array([1, 2, 3]),
                                resources: new Map(),
                                includedResourceIds: [],
                                dependencyPackageIds: [],
                            }],
                        },
                    };
                }
                const resources = missingAtlasMode
                    ? new Map([[`${targetPkg.name}_snd01.wav`, new Uint8Array([82, 73, 70, 70])]])
                    : new Map([
                        [`${targetPkg.name}_atlas_img01.png`, new Uint8Array([137, 80, 78, 71])],
                        [`${targetPkg.name}_snd01.wav`, new Uint8Array([82, 73, 70, 70])],
                    ]);
                return {
                    ok: true,
                    data: {
                        revision: currentRevision,
                        durationMs: 4,
                        target: {
                            packageId: targetPkg.id,
                            packageName: targetPkg.name,
                            componentResourceId: targetComp.id,
                            componentName: targetComp.name,
                        },
                        dependencyPackageIds: [targetPkg.id],
                        warnings: [],
                        packages: [{
                            packageId: targetPkg.id,
                            packageName: targetPkg.name,
                            publishName: targetPkg.name,
                            fileName: `${targetPkg.name}.fui`,
                            fuiBytes: compiledTargetPkg.fuiBytes,
                            resources,
                            includedResourceIds: [targetComp.id],
                            dependencyPackageIds: [],
                        }],
                    },
                };
            },
            () => `${currentRevision}:`,
        );

        // Concurrent same-target ensureLoaded calls must coalesce without colliding on pending packages.
        const [loaded1, loaded1Concurrent] = await Promise.all([
            loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
            }),
            loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
            }),
        ]);
        assert.equal(loaded1.ok, true, `Auto live_preview fallback failed: ${loaded1.message}`);
        assert.equal(loaded1Concurrent.ok, true, `Concurrent live_preview load must coalesce: ${loaded1Concurrent.message}`);
        assert.equal(loaded1.source, "live_preview");
        assert.equal(compileCalls, 1);
        assert.equal(createdBlobUrls.length, 2, "Live preview must resolve both publishName-prefixed atlas and sound items.");
        const mountedPkg = packages.find((pkg) => pkg.name === targetPkg.name);
        assert.ok(mountedPkg, "Mounted live preview package must be registered.");
        const mountedAtlas = mountedPkg.items.find((item) => item.id === "atlas_img01");
        assert.ok(mountedAtlas && mountedAtlas.file.startsWith("blob:live-preview-"), "Atlas item.file must be replaced with its loaded Blob URL.");
        assert.ok(loadedAssets.has(mountedAtlas.file), "Atlas Blob URL must be loaded through AssetProxy.");

        // Same revision + same component without forceCompile must reuse mounted live_preview lease!
        const cached = await loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
            packageId: targetPkg.id,
            componentResourceId: targetComp.id,
        });
        assert.equal(cached.ok, true);
        assert.equal(cached.source, "live_preview");
        assert.equal(compileCalls, 1, "Unchanged revision and component must reuse cached live preview without recompiling.");

        // Concurrent overlapping force-compile mounts must serialize cleanly without false shell-package collision.
        const [supersededForce, latestForce] = await Promise.all([
            loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                forceCompile: true,
            }),
            loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
                packageId: targetPkg.id,
                componentResourceId: targetComp.id,
                forceCompile: true,
            }),
        ]);
        assert.equal(supersededForce.ok, false, "Superseded overlapping forceCompile must exit cleanly.");
        assert.equal(supersededForce.status, "unavailable");
        assert.equal(latestForce.ok, true, `Latest overlapping forceCompile must mount cleanly: ${latestForce.message}`);
        assert.equal(latestForce.source, "live_preview");
        assert.equal(compileCalls, 3);
        assert.equal(revokedBlobUrls.length, 2, "Recompiling live preview must revoke all prior Blob URLs.");
        assert.ok(
            unregisteredBitmapFonts.some((entry) => entry.name === `ui://${targetPkg.id}font01` && entry.destroy === true),
            "Releasing a live preview package must unregister its registered BitmapFont.",
        );

        // Missing atlas in compiledPkg.resources must fail closed instead of leaving a null texture.
        missingAtlasMode = true;
        const missingAtlas = await loader.ensureLoaded(baselineProject.id, targetPkg.name, true, {
            packageId: targetPkg.id,
            componentResourceId: targetComp.id,
            forceCompile: true,
        });
        assert.equal(missingAtlas.ok, false, "Missing atlas in compiled live preview must fail closed.");
        assert.match(missingAtlas.message, /atlas is missing/i);
        missingAtlasMode = false;

        // Shell package collision guard: simulate external shell package "Basic".
        packages.push({ name: "Basic", customId: "shell-basic", items: [], unloadAssets() {} });
        emitShellCollision = true;
        const collided = await loader.ensureLoaded(baselineProject.id, "Basic", true, {
            packageId: targetPkg.id,
            componentResourceId: targetComp.id,
            forceCompile: true,
        });
        assert.equal(collided.ok, false, "Live preview package colliding with shell UI package Basic must be rejected.");
        assert.match(collided.message, /冲突/);
        assert.ok(packages.some((pkg) => pkg.customId === "shell-basic"), "Shell UI package Basic must never be removed.");

        loader.reset();
        assert.equal(revokedBlobUrls.length, createdBlobUrls.length, "Reset must revoke every created live-preview Blob URL.");
        assert.ok(removed >= 2 && unloaded >= 2);
    } finally {
        globalThis.fgui = prevFgui;
        globalThis.Laya = prevLaya;
        URL.createObjectURL = prevCreateObjectURL;
        URL.revokeObjectURL = prevRevokeObjectURL;
    }
}

// ---------------------------------------------------------------------------
// 2. Skeleton resource properties editor (setSkeletonResourceProps)
// ---------------------------------------------------------------------------
{
    assert.equal(AUTHORING_PREVIEW_PROJECTION_MATRIX.setSkeletonResourceProps, "publish-required");
    const skeletonProject = structuredClone(baselineProject);
    const pkg = skeletonProject.packages[0];
    const siblingImage = pkg.resources.find((res) => res.kind === "image");
    assert.ok(siblingImage, "Baseline package 0 must have an image resource for skeleton requireIds test.");

    const skeletonResource = {
        id: "skel01",
        kind: "spine",
        name: "hero.skel",
        path: "/",
        branch: "",
        fileName: "hero.skel",
        exported: true,
        favorite: false,
        sourcePath: null,
        sourceBytes: new Uint8Array([1, 2, 3, 4]),
        dimensions: { width: 256, height: 256 },
        skeleton: {
            anchorX: 0.5,
            anchorY: 1,
            requireIds: [],
            atlasNames: [],
        },
        rawAttributes: {},
    };
    pkg.resources.push(skeletonResource);

    const initialProps = readSkeletonResourceProps(skeletonResource);
    assert.deepEqual(initialProps, {
        kind: "spine",
        width: 256,
        height: 256,
        anchorX: 0.5,
        anchorY: 1,
        requireIds: [],
        atlasNames: [],
    });

    const unchangedPrep = prepareSetSkeletonResourceProps(
        skeletonProject,
        { packageId: pkg.id, resourceId: "skel01" },
        {
            dimensions: { width: 256, height: 256 },
            anchorX: 0.5,
            anchorY: 1,
            requireIds: [],
            atlasNames: [],
        },
    );
    assert.equal(unchangedPrep.ok, false);
    assert.equal(unchangedPrep.code, "skeleton_properties_unchanged");

    const selfRefPrep = prepareSetSkeletonResourceProps(
        skeletonProject,
        { packageId: pkg.id, resourceId: "skel01" },
        { requireIds: ["skel01"] },
    );
    assert.equal(selfRefPrep.ok, false);
    assert.equal(selfRefPrep.code, "invalid_skeleton_properties");

    const missingRefPrep = prepareSetSkeletonResourceProps(
        skeletonProject,
        { packageId: pkg.id, resourceId: "skel01" },
        { requireIds: ["does_not_exist"] },
    );
    assert.equal(missingRefPrep.ok, false);
    assert.equal(missingRefPrep.code, "skeleton_dependency_not_found");

    const negDimPrep = prepareSetSkeletonResourceProps(
        skeletonProject,
        { packageId: pkg.id, resourceId: "skel01" },
        { dimensions: { width: -10, height: 100 } },
    );
    assert.equal(negDimPrep.ok, false);
    assert.equal(negDimPrep.code, "invalid_skeleton_properties");

    const validPrep = prepareSetSkeletonResourceProps(
        skeletonProject,
        { packageId: pkg.id, resourceId: "skel01" },
        {
            dimensions: { width: 512, height: 384 },
            anchorX: 0.25,
            anchorY: 0.75,
            requireIds: [siblingImage.id],
            atlasNames: ["hero.atlas"],
        },
    );
    assert.equal(validPrep.ok, true, `Valid skeleton preparation failed: ${JSON.stringify(validPrep)}`);
    assert.equal(validPrep.transaction.operation.kind, "setSkeletonResourceProps");
    assert.equal(validPrep.transaction.inverseOperation.kind, "setSkeletonResourceProps");

    const rt = new browserBackend.BackendRuntime();
    const opened = rt.openProjectSession({ project: structuredClone(skeletonProject) });
    assert.equal(opened.ok, true, `openProjectSession with spine resource failed: ${JSON.stringify(opened.error)}`);

    const applied = await rt.applyTransaction({
        sessionId: opened.data.sessionId,
        expectedRevision: 0,
        operations: [validPrep.transaction.operation],
    });
    assert.equal(applied.ok, true, `setSkeletonResourceProps failed: ${JSON.stringify(applied.error)}`);
    assert.equal(applied.data.revision, 1);

    const updatedUam = browserBackend.applyUamTransaction(structuredClone(skeletonProject), [validPrep.transaction.operation]);
    const updatedRes = updatedUam.packages[0].resources.find((r) => r.id === "skel01");
    assert.deepEqual(readSkeletonResourceProps(updatedRes), {
        kind: "spine",
        width: 512,
        height: 384,
        anchorX: 0.25,
        anchorY: 0.75,
        requireIds: [siblingImage.id],
        atlasNames: ["hero.atlas"],
    });

    // Save-target verifier must pass against updated project and fail against stale project.
    const saveTarget = createTransactionSaveTarget(updatedUam, [validPrep.transaction.operation]);
    assert.equal(verifySaveTarget(updatedUam, saveTarget).ok, true);
    assert.equal(verifySaveTarget(skeletonProject, saveTarget).ok, false);

    // Inverse undo through BackendRuntime must restore original skeleton properties.
    const undone = await rt.applyTransaction({
        sessionId: opened.data.sessionId,
        expectedRevision: 1,
        operations: [validPrep.transaction.inverseOperation],
    });
    assert.equal(undone.ok, true, `Inverse setSkeletonResourceProps failed: ${JSON.stringify(undone.error)}`);
    const restoredUam = browserBackend.applyUamTransaction(updatedUam, [validPrep.transaction.inverseOperation]);
    assert.deepEqual(
        readSkeletonResourceProps(restoredUam.packages[0].resources.find((r) => r.id === "skel01")),
        initialProps,
    );
}

// ---------------------------------------------------------------------------
// 3. Opt-in UI Craft Lint (lintUamProject + CraftLintDialog pure helpers)
// ---------------------------------------------------------------------------
{
    assert.equal(CRAFT_RULE_OPTIONS.length, 5);
    assert.equal(CRAFT_CODE_TO_RULE.craft_relation_cycle, "relation-cycle");

    const allDiagnostics = browserBackend.lintUamProject(baselineProject);
    assert.equal(allDiagnostics.length, 3, `Expected 3 baseline craft diagnostics, got ${allDiagnostics.length}`);

    const cycleOnly = browserBackend.lintUamProject(baselineProject, { rules: ["relation-cycle"] });
    assert.equal(cycleOnly.length, 2);
    assert.ok(cycleOnly.every((diag) => diag.code === "craft_relation_cycle"));

    const buttonOnly = browserBackend.lintUamProject(baselineProject, { rules: ["button-scale-pivot-zero"] });
    assert.equal(buttonOnly.length, 1);
    assert.equal(buttonOnly[0].packageId, "9leh0eyf");
    assert.equal(buttonOnly[0].resourceId, "rpmb13");

    const btnTarget = resolveCraftDiagnosticTarget(buttonOnly[0], baselineSnapshot);
    assert.ok(btnTarget, "Button scale pivot warning must resolve to a snapshot component.");
    assert.equal(btnTarget.packageId, "9leh0eyf");
    assert.equal(btnTarget.componentId, "rpmb13");

    const cycleTarget = resolveCraftDiagnosticTarget(cycleOnly[0], baselineSnapshot);
    assert.ok(cycleTarget, "Relation cycle warning must resolve to a snapshot component.");
    assert.equal(cycleTarget.packageId, "y768eypa");
    assert.equal(cycleTarget.componentId, "kfcb1j");
    assert.equal(cycleTarget.nodeId, "n9", "Cycle diagnostic message should resolve the first participating child node.");

    const formatted = formatCraftDiagnosticRow(cycleOnly[0], baselineSnapshot);
    assert.equal(formatted.rule, "relation-cycle");
    assert.equal(formatted.ruleBadge, "关联环路");
    assert.match(formatted.summary, /关联环路/);

    // Verify includeHeuristics toggle with a synthetic Scale-animated node at pivot (0, 0).
    const heuristicProject = structuredClone(baselineProject);
    const sampleComp = heuristicProject.packages[0].resources.find((r) => r.kind === "component" && r.component.displayList.length > 0);
    const sampleNode = sampleComp.component.displayList[0];
    sampleNode.pivot = { x: 0, y: 0 };
    sampleComp.component.transitions.push({
        name: "t_scale_heuristic",
        options: 0,
        autoPlay: false,
        autoPlayTimes: 1,
        autoPlayDelay: 0,
        fps: 24,
        items: [{
            time: 0,
            actionType: 2,
            targetNodeId: sampleNode.id,
            tween: true,
            duration: 6,
            startValue: ["1", "1"],
            endValue: ["1.2", "1.2"],
            easeType: 5,
            repeat: 0,
            yoyo: false,
            label: "",
            label2: "",
        }],
    });
    const withHeuristics = browserBackend.lintUamProject(heuristicProject, {
        includeHeuristics: true,
    });
    const withoutHeuristics = browserBackend.lintUamProject(heuristicProject, {
        includeHeuristics: false,
    });
    assert.ok(withHeuristics.some((diag) => diag.code === "craft_scaled_node_pivot_zero"));
    assert.equal(withoutHeuristics.some((diag) => diag.code === "craft_scaled_node_pivot_zero"), false);
}

// ---------------------------------------------------------------------------
// 4. noopPolicy: "ignore" in EditorCommandAdapter + real BackendRuntime
// ---------------------------------------------------------------------------
{
    const runtime = new browserBackend.BackendRuntime();
    let workingProject = structuredClone(baselineProject);
    const opened = runtime.openProjectSession({ project: structuredClone(workingProject) });
    assert.equal(opened.ok, true);
    const sessionId = opened.data.sessionId;
    let runtimeRevision = opened.data.revision;
    let runtimeDirty = opened.data.dirty;

    const adapter = new EditorCommandAdapter();
    adapter.reset(structuredClone(baselineSnapshot), 0);
    adapter.setLiveSessionRuntime({
        getState() {
            return {
                status: "connected",
                revision: runtimeRevision,
                dirty: runtimeDirty,
                projectSource: "browser_workspace",
                workspaceRestoreStatus: "restored",
                boundary: "test",
            };
        },
        async applyTransaction(operations, expectedRevision, _inverse, options) {
            const noopPolicy = options?.noopPolicy;
            const res = await runtime.applyTransaction({
                sessionId,
                expectedRevision,
                operations,
                ...(noopPolicy ? { noopPolicy } : {}),
            });
            if (!res.ok) {
                return {
                    ok: false,
                    revision: runtimeRevision,
                    dirty: runtimeDirty,
                    error: {
                        code: res.error?.code || "transaction_failed",
                        message: res.error?.message || "Transaction failed",
                        opKind: res.error?.opKind,
                    },
                    diagnostics: [],
                    raw: res,
                };
            }
            const isNoop = noopPolicy === "ignore" && res.data.revision === expectedRevision;
            runtimeRevision = res.data.revision;
            runtimeDirty = res.data.dirty;
            if (!isNoop) {
                workingProject = browserBackend.applyUamTransaction(
                    structuredClone(workingProject),
                    operations,
                    noopPolicy ? { noopPolicy } : undefined,
                );
            }
            return {
                ok: true,
                ...(isNoop ? { noop: true } : {}),
                revision: runtimeRevision,
                dirty: runtimeDirty,
                diagnostics: [],
                raw: res,
            };
        },
        getProjectSnapshot() {
            // Keep snapshot synchronized for test nodes by returning current adapter snapshot with updated coords.
            const snap = structuredClone(baselineSnapshot);
            for (const pkg of snap.packages) {
                const uamPkg = workingProject.packages.find((p) => p.id === pkg.id);
                if (!uamPkg) continue;
                for (const comp of pkg.components) {
                    const uamComp = uamPkg.resources.find((r) => r.id === comp.id);
                    if (!uamComp?.component) continue;
                    for (const child of comp.children) {
                        const uamNode = uamComp.component.displayList.find((n) => n.id === child.id);
                        if (uamNode) {
                            child.x = uamNode.position.x;
                            child.y = uamNode.position.y;
                        }
                    }
                }
            }
            return snap;
        },
    });

    const pkg = baselineSnapshot.packages.find((p) => p.components.some((c) => c.children.length > 0));
    const comp = pkg.components.find((c) => c.children.length > 0);
    const node = comp.children[0];
    const selector = {
        packageId: pkg.id,
        componentResourceId: comp.id,
        displayNodeId: node.id,
    };

    // Unchanged edit on clean session with default noopPolicy: "ignore"
    const cleanNoop = await adapter.applySetDisplayNodePropsWithRuntime({
        kind: "setDisplayNodeProps",
        selector,
        props: { position: { x: node.x, y: node.y } },
    });
    assert.equal(cleanNoop.ok, true);
    assert.equal(cleanNoop.noop, true);
    assert.equal(cleanNoop.revision, 0, "No-op must not advance revision.");
    assert.equal(cleanNoop.dirty, false, "No-op must keep clean session clean.");
    assert.equal(adapter.getSessionState().undoDepth, 0, "No-op must not push Undo entry.");
    assert.equal(adapter.getSessionState().redoDepth, 0);

    // Explicit noopPolicy: "error" must still fail as expected.
    const strictNoop = await adapter.applySetDisplayNodePropsWithRuntime(
        {
            kind: "setDisplayNodeProps",
            selector,
            props: { position: { x: node.x, y: node.y } },
        },
        { noopPolicy: "error" },
    );
    assert.equal(strictNoop.ok, false);
    assert.equal(strictNoop.error?.code, "transaction_unsupported");

    // Real edits + undo to build both Undo and Redo stacks, then submit a no-op!
    const edit1 = await adapter.applySetDisplayNodePropsWithRuntime({
        kind: "setDisplayNodeProps",
        selector,
        props: { position: { x: node.x + 10, y: node.y } },
    });
    assert.equal(edit1.ok, true);
    assert.equal(edit1.noop, undefined);
    assert.equal(edit1.revision, 1);

    const edit2 = await adapter.applySetDisplayNodePropsWithRuntime({
        kind: "setDisplayNodeProps",
        selector,
        props: { position: { x: node.x + 25, y: node.y } },
    });
    assert.equal(edit2.ok, true);
    assert.equal(edit2.revision, 2);

    const undone = await adapter.undoLastWithRuntime();
    assert.equal(undone.ok, true);
    assert.equal(adapter.getSessionState().undoDepth, 1);
    assert.equal(adapter.getSessionState().redoDepth, 1);
    const revBeforeNoop = adapter.getRevision();

    // Unchanged single edit must preserve BOTH Undo and Redo stacks!
    const midNoop = await adapter.applySetDisplayNodePropsWithRuntime({
        kind: "setDisplayNodeProps",
        selector,
        props: { position: { x: node.x + 10, y: node.y } },
    });
    assert.equal(midNoop.ok, true);
    assert.equal(midNoop.noop, true);
    assert.equal(adapter.getRevision(), revBeforeNoop);
    assert.equal(adapter.getSessionState().undoDepth, 1);
    assert.equal(adapter.getSessionState().redoDepth, 1, "No-op must not clear Redo stack.");

    // Unchanged group edit must also be ignored cleanly.
    const groupNoop = await adapter.applySetDisplayNodePropsGroupWithRuntime(
        [{
            kind: "setDisplayNodeProps",
            selector,
            props: { position: { x: node.x + 10, y: node.y } },
        }],
        "noop group",
    );
    assert.equal(groupNoop.ok, true);
    assert.equal(groupNoop.noop, true);
    assert.equal(adapter.getRevision(), revBeforeNoop);
    assert.equal(adapter.getSessionState().redoDepth, 1);

    // Unchanged high-risk transaction must also be ignored cleanly.
    const uamComp = workingProject.packages.find((p) => p.id === pkg.id).resources.find((r) => r.id === comp.id);
    const hrNoop = await adapter.applyHighRiskTransactionWithRuntime({
        summary: "noop component customData",
        operation: {
            opId: "noop-comp-props",
            kind: "setComponentProps",
            selector: { packageId: pkg.id, componentResourceId: comp.id },
            props: { customData: uamComp.component.properties.customData ?? "" },
        },
        inverseOperation: {
            opId: "noop-comp-props-inv",
            kind: "setComponentProps",
            selector: { packageId: pkg.id, componentResourceId: comp.id },
            props: { customData: uamComp.component.properties.customData ?? "" },
        },
    });
    assert.equal(hrNoop.ok, true);
    assert.equal(hrNoop.noop, true);
    assert.equal(adapter.getRevision(), revBeforeNoop);
    assert.equal(adapter.getSessionState().redoDepth, 1);
}

console.log(JSON.stringify({
    ok: true,
    features: [
        "live_component_preview_compiler",
        "skeleton_resource_props_editor",
        "ui_craft_lint_diagnostics",
        "transaction_noop_policy_ignore",
    ],
}));
