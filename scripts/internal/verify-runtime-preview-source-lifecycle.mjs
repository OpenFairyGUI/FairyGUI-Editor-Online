import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const packages = [];
let added = 0;
let removed = 0;
let unloaded = 0;
globalThis.fgui = {
    UIPackage: {
        addPackage() {
            added += 1;
            const pkg = {
                name: "Bag",
                customId: "",
                items: [],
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
const {
    AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH,
    AuthoringRuntimePackageLoader,
} = await importTypeScriptModule("src/editor/runtime/AuthoringRuntimePackageLoader.ts");
const {
    getRuntimeAssetVersion,
    installRuntimeAssetUrlFormatter,
    withRuntimeAssetVersion,
} = await importTypeScriptModule("src/editor/services/RuntimeAssetUrls.ts");

const manifest = JSON.stringify({
    schemaVersion: 1,
    source: { projectId: "project" },
    packages: [{
        packageId: "package",
        packageName: "Bag",
        publishName: "Bag",
        resourceKey: ".fairygui-runtime/Bag",
        files: ["Bag.fui"],
    }],
});
let revision = "a";
let descriptorReads = 0;
let advanceRevisionDuringRead = false;
const adapter = {
    async exists(path) {
        return path === AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH;
    },
    async readFile(path) {
        assert.equal(path, AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH);
        return manifest;
    },
    async readFileRaw(path) {
        assert.equal(path, ".fairygui-runtime/Bag.fui");
        descriptorReads += 1;
        if (advanceRevisionDuringRead) {
            advanceRevisionDuringRead = false;
            revision = "race-b";
        }
        return new Uint8Array([revision.charCodeAt(0)]);
    },
    join(...parts) {
        return parts.join("/");
    },
};
const loader = new AuthoringRuntimePackageLoader(() => ({ adapter, revision }));

assert.equal(loader.getSourceRevision(), "workspace:a");
const first = await loader.ensureLoaded("project", "Bag");
assert.equal(first.sourceRevision, "workspace:a");
assert.equal(added, 1);
assert.equal(descriptorReads, 1);

await loader.ensureLoaded("project", "Bag");
assert.equal(added, 1, "An unchanged source revision must reuse its package lease.");

revision = "b";
assert.equal(loader.getSourceRevision(), "workspace:b");
const second = await loader.ensureLoaded("project", "Bag");
assert.equal(second.sourceRevision, "workspace:b");
assert.equal(added, 2);
assert.equal(removed, 1);
assert.equal(unloaded, 1);

revision = "a";
await loader.ensureLoaded("project", "Bag");
assert.equal(added, 3, "Released revisions must not reuse completed load promises.");
assert.equal(packages.length, 1);

loader.reset();
assert.equal(packages.length, 0);
assert.equal(removed, 3);
assert.equal(unloaded, 3);

revision = "race-a";
advanceRevisionDuringRead = true;
const raced = await loader.ensureLoaded("project", "Bag");
assert.equal(raced.sourceRevision, "workspace:race-b");
assert.equal(packages.length, 1, "A source change during load must retry with the latest revision.");
loader.reset();

// Regression 1: Partial failure in attachWorkspaceAssets must revoke already-created Blob URLs.
{
    const createdBlobUrls = [];
    const revokedBlobUrls = [];
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    let blobSeq = 0;
    URL.createObjectURL = () => {
        const url = `blob:test-${++blobSeq}`;
        createdBlobUrls.push(url);
        return url;
    };
    URL.revokeObjectURL = (url) => {
        revokedBlobUrls.push(url);
    };
    globalThis.fgui.PackageItemType = { Atlas: 1, Sound: 2 };
    globalThis.fgui.AssetProxy = { inst: { load: async () => undefined } };
    globalThis.Laya = { Loader: { IMAGE: "image", SOUND: "sound" } };

    const originalAddPackage = globalThis.fgui.UIPackage.addPackage;
    try {
        globalThis.fgui.UIPackage.addPackage = () => {
            added += 1;
            const pkg = {
                name: "Bag",
                customId: "",
                items: [
                    { file: "Bag_atlas0.png", type: 1 },
                    { file: "Bag_atlas_missing.png", type: 1 },
                ],
                unloadAssets() { unloaded += 1; },
            };
            packages.push(pkg);
            return pkg;
        };
        const partialAdapter = {
            async exists(filePath) {
                return filePath === AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH
                    || filePath === ".fairygui-runtime/Bag_atlas0.png";
            },
            async readFile() { return manifest; },
            async readFileRaw(filePath) {
                if (filePath.endsWith(".fui") || filePath.endsWith("Bag_atlas0.png")) {
                    return new Uint8Array([1, 2, 3]);
                }
                throw new Error(`Missing ${filePath}`);
            },
            join: (...parts) => parts.join("/"),
        };
        const partialLoader = new AuthoringRuntimePackageLoader(() => ({ adapter: partialAdapter, revision: "partial-1" }));
        const partialResult = await partialLoader.ensureLoaded("project", "Bag");
        assert.equal(partialResult.ok, false);
        assert.equal(createdBlobUrls.length, 1);
        assert.deepEqual(
            revokedBlobUrls,
            createdBlobUrls,
            "All Blob URLs created before a mid-load asset failure must be revoked.",
        );
        assert.equal(packages.length, 0);

        // Regression 2: reset() during in-flight attachWorkspaceAssets must remove the globally registered package
        // so a subsequent ensureLoaded() does not hit an external package conflict.
        let markAssetReadStarted;
        const assetReadStarted = new Promise((resolve) => { markAssetReadStarted = resolve; });
        let releaseAssetRead;
        const assetReadGate = new Promise((resolve) => { releaseAssetRead = resolve; });
        let blockNextAssetRead = true;
        globalThis.fgui.UIPackage.addPackage = () => {
            added += 1;
            const pkg = {
                name: "Bag",
                customId: "",
                items: [{ file: "Bag_atlas0.png", type: 1 }],
                unloadAssets() { unloaded += 1; },
            };
            packages.push(pkg);
            return pkg;
        };
        const raceAdapter = {
            async exists(filePath) {
                return filePath === AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH
                    || filePath === ".fairygui-runtime/Bag_atlas0.png";
            },
            async readFile() { return manifest; },
            async readFileRaw(filePath) {
                if (filePath.endsWith("Bag_atlas0.png") && blockNextAssetRead) {
                    blockNextAssetRead = false;
                    markAssetReadStarted();
                    await assetReadGate;
                }
                return new Uint8Array([9, 8, 7]);
            },
            join: (...parts) => parts.join("/"),
        };
        const raceLoader = new AuthoringRuntimePackageLoader(() => ({ adapter: raceAdapter, revision: "inflight-1" }));
        const inFlightLoad = raceLoader.ensureLoaded("project", "Bag");
        await assetReadStarted;
        assert.equal(packages.length, 1, "Package is globally registered while attachWorkspaceAssets is in flight.");
        raceLoader.reset();
        assert.equal(packages.length, 0, "reset() must remove in-flight globally registered packages immediately.");
        const afterReset = await raceLoader.ensureLoaded("project", "Bag");
        assert.equal(afterReset.ok, true, `Next load after reset must succeed, got: ${afterReset.message}`);
        releaseAssetRead();
        const staleResult = await inFlightLoad;
        assert.equal(staleResult.ok, false);
        raceLoader.reset();

        // Regression 3: A transient failure fetching the static manifest must not permanently poison staticManifestPromise.
        const originalFetch = globalThis.fetch;
        let fetchAttempts = 0;
        globalThis.fetch = async (url) => {
            fetchAttempts += 1;
            if (fetchAttempts <= 2) {
                return { ok: false, status: 503, statusText: "Service Unavailable" };
            }
            if (String(url).endsWith("manifest.json")) {
                return {
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    json: async () => JSON.parse(manifest),
                };
            }
            return { ok: true, status: 200, statusText: "OK" };
        };
        globalThis.fgui.UIPackage.loadPackage = (_key, callback) => {
            globalThis.fgui.UIPackage.addPackage();
            callback();
        };
        try {
            const staticLoader = new AuthoringRuntimePackageLoader(() => null);
            const firstStatic = await staticLoader.ensureLoaded("project", "Bag");
            assert.equal(firstStatic.ok, false);
            const secondStatic = await staticLoader.ensureLoaded("project", "Bag");
            assert.equal(secondStatic.ok, true, `Static manifest must retry after prior failure, got: ${secondStatic.message}`);
            staticLoader.reset();
        } finally {
            globalThis.fetch = originalFetch;
        }

        // Regression 4: Static runtime assets and Laya.URL.customFormat must apply content hashes atomically
        // and avoid asymmetrical cache: "no-cache" revalidation on versioned .fui descriptors.
        const previousVersions = globalThis.__FAIRYGUI_RUNTIME_ASSET_VERSIONS__;
        const previousLayaUrl = globalThis.Laya.URL;
        const versionedFetches = [];
        globalThis.__FAIRYGUI_RUNTIME_ASSET_VERSIONS__ = {
            "resources/ui/Builder.fui": "111111111111",
            "resources/ui/Builder_atlas0.png": "222222222222",
            "resources/editor/authoring-runtime/manifest.json": "333333333333",
            "resources/editor/authoring-runtime/Bag.fui": "444444444444",
            "resources/editor/authoring-runtime/Bag_atlas0.png": "555555555555",
        };
        const previousFormatterCalls = [];
        globalThis.Laya.URL = {
            customFormat(url) {
                previousFormatterCalls.push(url);
                return url;
            },
        };
        globalThis.fetch = async (url, init) => {
            versionedFetches.push({ url: String(url), cache: init?.cache });
            if (String(url).includes("manifest.json")) {
                return {
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    json: async () => JSON.parse(JSON.stringify({
                        schemaVersion: 1,
                        source: { projectId: "project" },
                        packages: [{
                            packageId: "package",
                            packageName: "Bag",
                            publishName: "Bag",
                            resourceKey: "resources/editor/authoring-runtime/Bag",
                            files: ["Bag.fui", "Bag_atlas0.png"],
                        }],
                    })),
                };
            }
            return { ok: true, status: 200, statusText: "OK" };
        };
        try {
            assert.equal(getRuntimeAssetVersion("./resources/ui/Builder.fui"), "111111111111");
            assert.equal(
                withRuntimeAssetVersion("assets/resources/ui/Builder_atlas0.png"),
                "assets/resources/ui/Builder_atlas0.png?v=222222222222",
            );
            assert.equal(
                withRuntimeAssetVersion("resources/ui/Builder.fui?v=existing"),
                "resources/ui/Builder.fui?v=existing",
            );
            assert.equal(
                withRuntimeAssetVersion("blob:https://example.github.io/abc"),
                "blob:https://example.github.io/abc",
            );

            assert.equal(installRuntimeAssetUrlFormatter(), true);
            assert.equal(installRuntimeAssetUrlFormatter(), true, "Formatter installation must be idempotent.");
            assert.equal(
                globalThis.Laya.URL.customFormat("resources/ui/Builder_atlas0.png"),
                "resources/ui/Builder_atlas0.png?v=222222222222",
            );
            assert.equal(
                globalThis.Laya.URL.customFormat("resources/editor/authoring-runtime/Bag_atlas0.png"),
                "resources/editor/authoring-runtime/Bag_atlas0.png?v=555555555555",
            );
            assert.equal(
                globalThis.Laya.URL.customFormat("resources/editor/authoring-runtime/Bag_atlas0.png?v=555555555555"),
                "resources/editor/authoring-runtime/Bag_atlas0.png?v=555555555555",
            );
            assert.equal(
                globalThis.Laya.URL.customFormat("blob:https://example.github.io/atlas"),
                "blob:https://example.github.io/atlas",
            );
            assert.equal(previousFormatterCalls.length, 4, "Previous Laya.URL.customFormat must stay chained once.");

            const versionedStaticLoader = new AuthoringRuntimePackageLoader(() => null);
            const loadedVersioned = await versionedStaticLoader.ensureLoaded("project", "Bag");
            assert.equal(loadedVersioned.ok, true, `Versioned static package load must succeed, got: ${loadedVersioned.message}`);
            assert.deepEqual(versionedFetches, [
                {
                    url: "resources/editor/authoring-runtime/manifest.json?v=333333333333",
                    cache: "default",
                },
                {
                    url: "resources/editor/authoring-runtime/Bag.fui?v=444444444444",
                    cache: "default",
                },
            ]);
            versionedStaticLoader.reset();
        } finally {
            if (previousVersions === undefined) delete globalThis.__FAIRYGUI_RUNTIME_ASSET_VERSIONS__;
            else globalThis.__FAIRYGUI_RUNTIME_ASSET_VERSIONS__ = previousVersions;
            globalThis.Laya.URL = previousLayaUrl;
            globalThis.fetch = originalFetch;
        }
    } finally {
        globalThis.fgui.UIPackage.addPackage = originalAddPackage;
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
    }
}

const controllerSource = readFileSync("src/editor/runtime/RuntimePreviewController.ts", "utf8");
assert(!controllerSource.includes("BrowserProjectStorage"));
assert(controllerSource.includes("this.previewSourceRevision === sourceRevision"));
assert(controllerSource.includes("runtimePackageLoader: AuthoringRuntimePackageLoader"));
assert(controllerSource.includes("scrollPane.touchEffect = false;"), "Canvas docContainer scrollPane must disable touchEffect so node dragging never fights scroll bouncing.");
assert(controllerSource.includes("scrollPane.bouncebackEffect = false;"), "Canvas docContainer scrollPane must disable bouncebackEffect.");
assert(controllerSource.includes("this.disableAuthoringRuntimeBehaviors(root);"), "Authoring preview must clear live runtime relations on previewRoot and direct children.");
assert(controllerSource.includes("root.relations?.clearAll?.();"), "Authoring preview must clear container-level relations on previewRoot.");
assert(controllerSource.includes("object.relations?.clearAll?.();"), "Authoring preview must clear direct-child relations on previewRoot children.");
assert(controllerSource.includes("x: activeObject.x,"), "Pivot handle must track live dragged/resized/rotated object coordinates rather than stale snapshot coordinates.");
assert(
    controllerSource.includes("private onHandleMouseOver(")
        && controllerSource.includes("if (!this.hasActivePointerInteraction()) {\n            this.syncCanvasCursor();\n        }"),
    "Resize handle hover must not hijack cursor during active drag interactions.",
);

console.log(JSON.stringify({
    ok: true,
    revisions: ["workspace:a", "workspace:b", "workspace:a"],
    packageLoads: added,
    packageReleases: removed,
}));
