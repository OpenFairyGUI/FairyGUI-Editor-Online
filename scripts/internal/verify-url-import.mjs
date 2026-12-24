import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync } from "fflate";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const encoder = new TextEncoder();

const {
    parseUrlLaunchAssetRequest,
    resolveDeepLinkTarget,
    stripOneShotUrlLaunchParams,
} = await importTypeScriptModule("src/editor/runtime/UrlLaunchParams.ts");
const {
    addBrowserWorkspace,
    createDefaultBrowserWorkspaceRegistry,
    findBrowserWorkspaceByRemoteSource,
    parseBrowserWorkspaceRegistry,
    updateBrowserWorkspaceRemoteSource,
} = await importTypeScriptModule("src/editor/runtime/BrowserWorkspaceRegistry.ts");
const {
    importProjectFromUrl,
    parseTrustedAssetOrigins,
    RemoteProjectImportError,
    resolveRemoteAssetUrl,
} = await importTypeScriptModule("src/editor/services/BrowserRemoteProjectImport.ts");
const {
    isProjectImportCancelledError,
} = await importTypeScriptModule("src/editor/services/BrowserProjectImport.ts");
const {
    formatImportContentSummary,
    formatImportSourceDetail,
    formatRuntimeBundlePreview,
    ProjectImportDialog,
} = await importTypeScriptModule("src/editor/dialogs/ProjectImportDialog.ts");
const {
    parseProjectManifest,
} = await import("../../assets/resources/editor/runtime/openfairygui-backend-browser.js");

// 1. URL launch parameter parsing, presigned URL preservation, and one-shot refresh stripping.
{
    const presigned = "https://cdn.example.com/assets/demo?X-Amz-Signature=abc%2B123&Expires=999999";
    const search = `?asset=${encodeURIComponent(presigned)}&pkg=Basics&com=components/Main&name=DemoUI&projectKey=proj-42&refresh=1`;
    const parsed = parseUrlLaunchAssetRequest(search);
    assert.ok(parsed);
    assert.equal(parsed.rawAsset, presigned, "Presigned URL query params must not be double-decoded.");
    assert.equal(parsed.pkg, "Basics");
    assert.equal(parsed.com, "components/Main");
    assert.equal(parsed.name, "DemoUI");
    assert.equal(parsed.projectKey, "proj-42");
    assert.equal(parsed.refresh, true);

    const invalidFormat = parseUrlLaunchAssetRequest("?asset=https://cdn.example.com/a.zip&format=rar");
    assert.equal(invalidFormat?.invalidFormat, "rar");
    assert.equal(invalidFormat?.format, undefined);

    let replacedUrl = "";
    const stripped = stripOneShotUrlLaunchParams(
        { href: `https://editor.example.com/${search}`, search },
        { replaceState(_d, _u, next) { replacedUrl = String(next); } },
    );
    assert.equal(stripped, true);
    assert.ok(!replacedUrl.includes("refresh="), "stripOneShotUrlLaunchParams must remove refresh param.");
    assert.ok(replacedUrl.includes("pkg=Basics"), "stripOneShotUrlLaunchParams must keep asset/pkg/com params.");
}

// 2. Deep-link package & component target resolution.
{
    const snapshot = {
        schemaVersion: 1,
        source: { uamLift: { ok: true } },
        project: { id: "demo1234", type: "Layabox", version: "3.0" },
        totals: { packages: 2, images: 0, sounds: 0, fonts: 0, movieClips: 0, components: 2, displayObjects: 0, gears: 0, controllers: 0, transitions: 0 },
        diagnostics: [],
        packages: [
            {
                id: "pkg00001",
                name: "Basics",
                publishName: "Basics",
                folders: [],
                resources: [],
                components: [
                    { id: "c001", name: "Main", path: "/pages/", exported: true, favorite: false, width: 100, height: 100, childCount: 0, controllerCount: 0, transitionCount: 0, customProperties: [], children: [] },
                ],
            },
            {
                id: "pkg00002",
                name: "Shop",
                publishName: "Shop",
                folders: [],
                resources: [],
                components: [
                    { id: "c002", name: "ShopView", path: "/", exported: true, favorite: false, width: 200, height: 200, childCount: 0, controllerCount: 0, transitionCount: 0, customProperties: [], children: [] },
                ],
            },
        ],
    };

    const byPath = resolveDeepLinkTarget(snapshot, { pkg: "Basics", com: "pages/Main.xml" });
    assert.equal(byPath.packageId, "pkg00001");
    assert.equal(byPath.componentId, "c001");

    const byUiUri = resolveDeepLinkTarget(snapshot, { com: "ui://pkg00002/c002" });
    assert.equal(byUiUri.packageId, "pkg00002");
    assert.equal(byUiUri.componentId, "c002");

    const singlePkgSnapshot = { ...snapshot, packages: [snapshot.packages[0]] };
    const singlePkgOmitPkg = resolveDeepLinkTarget(singlePkgSnapshot, { com: "Main" });
    assert.equal(singlePkgOmitPkg.packageId, "pkg00001");
    assert.equal(singlePkgOmitPkg.componentId, "c001");

    const missingCom = resolveDeepLinkTarget(snapshot, { pkg: "Basics", com: "DoesNotExist" });
    assert.equal(missingCom.packageId, "pkg00001");
    assert.equal(missingCom.componentId, undefined);
    assert.match(missingCom.warning || "", /未找到组件/);
}

// 3. Trusted origin allowlist, wildcard rejection, and URL protocol security.
{
    const trusted = parseTrustedAssetOrigins("https://cdn.mycorp.com/sub, *, https://*.evil.com, http://127.0.0.1:8080, https://user:pass@bad.com");
    assert.deepEqual([...trusted].sort(), ["http://127.0.0.1:8080", "https://cdn.mycorp.com"]);

    const sameOrigin = resolveRemoteAssetUrl("./samples/demo.zip", {
        baseHref: "https://editor.example.com/app/",
        trustedOrigins: trusted,
    });
    assert.equal(sameOrigin.href, "https://editor.example.com/app/samples/demo.zip");
    assert.equal(sameOrigin.sameOrigin, true);
    assert.equal(sameOrigin.requiresConfirmation, false);

    const trustedCrossOrigin = resolveRemoteAssetUrl("https://cdn.mycorp.com/projects/ui.zip#frag", {
        baseHref: "https://editor.example.com/",
        trustedOrigins: trusted,
        projectKey: "corp-ui-1",
    });
    assert.equal(trustedCrossOrigin.sameOrigin, false);
    assert.equal(trustedCrossOrigin.trusted, true);
    assert.equal(trustedCrossOrigin.requiresConfirmation, false);
    assert.equal(trustedCrossOrigin.remoteKey, "key:corp-ui-1");
    assert.equal(trustedCrossOrigin.normalizedUrl, "https://cdn.mycorp.com/projects/ui.zip");

    const untrustedCrossOrigin = resolveRemoteAssetUrl("https://thirdparty.example.org/demo.zip", {
        baseHref: "https://editor.example.com/",
        trustedOrigins: trusted,
    });
    assert.equal(untrustedCrossOrigin.requiresConfirmation, true);

    for (const badUrl of [
        "javascript:alert(1)",
        "data:application/zip;base64,UEs=",
        "file:///etc/passwd",
        "https://user:secret@cdn.example.com/a.zip",
        "http://insecure.example.com/a.zip",
    ]) {
        assert.throws(
            () => resolveRemoteAssetUrl(badUrl, { baseHref: "https://editor.example.com/" }),
            RemoteProjectImportError,
            `URL must be rejected: ${badUrl}`,
        );
    }

    const localhostDev = resolveRemoteAssetUrl("http://127.0.0.1:4173/demo.zip", {
        baseHref: "https://editor.example.com/",
    });
    assert.equal(localhostDev.origin, "http://127.0.0.1:4173");
}

// 4. Remote ZIP (without .zip suffix), HTML detection, streaming size limit, cancellation, and CORS diagnostics.
{
    const sampleFairy = '<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="zipdemo1" type="Layabox" version="3.0"/>\n';
    const samplePkgXml = '<?xml version="1.0" encoding="utf-8"?>\n<packageDescription id="12345678"><resources/></packageDescription>\n';
    const zipBytes = zipSync({
        "DemoRoot/Demo.fairy": encoder.encode(sampleFairy),
        "DemoRoot/assets/Main/package.xml": encoder.encode(samplePkgXml),
    });

    const progressEvents = [];
    const zipResult = await importProjectFromUrl("https://cdn.example.com/download?token=xyz", {
        baseHref: "https://editor.example.com/",
        projectKey: "demo-zip",
        onProgress: (p) => progressEvents.push(p.stage),
        fetchImpl: async (url) => new Response(zipBytes, {
            status: 200,
            headers: {
                "content-type": "application/octet-stream",
                "content-length": String(zipBytes.byteLength),
            },
        }),
    });
    assert.equal(zipResult.imported.source, "url");
    assert.equal(zipResult.imported.remoteFormat, "zip");
    assert.equal(zipResult.imported.fairyPath, "Demo.fairy");
    assert.equal(zipResult.imported.projectKey, "demo-zip");
    assert.ok(progressEvents.includes("parsing"));
    assert.equal(formatImportSourceDetail(zipResult.imported), "URL (ZIP)");

    // HTML response rejection
    await assert.rejects(
        () => importProjectFromUrl("https://cdn.example.com/not-a-zip", {
            baseHref: "https://editor.example.com/",
            fetchImpl: async () => new Response("<!DOCTYPE html><html><body>Login</body></html>", {
                status: 200,
                headers: { "content-type": "text/html; charset=utf-8" },
            }),
        }),
        (err) => err instanceof RemoteProjectImportError && err.code === "html_response",
    );

    // Streaming size limit enforcement (ignores missing Content-Length)
    let cancelledStream = false;
    let producedChunks = 0;
    const largeStream = new ReadableStream({
        pull(controller) {
            producedChunks += 1;
            controller.enqueue(new Uint8Array(600));
        },
        cancel() {
            cancelledStream = true;
        },
    });
    await assert.rejects(
        () => importProjectFromUrl("https://cdn.example.com/huge.zip", {
            baseHref: "https://editor.example.com/",
            maxArchiveBytes: 1000,
            fetchImpl: async () => new Response(largeStream, { status: 200 }),
        }),
        (err) => err instanceof RemoteProjectImportError && err.code === "size_limit",
    );
    assert.equal(cancelledStream, true, "Oversized streaming response must cancel reader immediately.");
    assert.ok(producedChunks <= 3, `Oversized stream must stop pulling early (got ${producedChunks} chunks).`);

    // AbortSignal cancellation
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(
        () => importProjectFromUrl("https://cdn.example.com/cancel.zip", {
            baseHref: "https://editor.example.com/",
            signal: abort.signal,
            fetchImpl: async () => new Response(zipBytes, { status: 200 }),
        }),
        (err) => err instanceof RemoteProjectImportError
            && err.code === "cancelled"
            && isProjectImportCancelledError(err),
    );

    // Network/CORS TypeError mapping
    await assert.rejects(
        () => importProjectFromUrl("https://nocors.example.com/demo.zip", {
            baseHref: "https://editor.example.com/",
            fetchImpl: async () => { throw new TypeError("Failed to fetch"); },
        }),
        (err) => err instanceof RemoteProjectImportError
            && err.code === "network_or_cors"
            && /CORS/.test(err.message),
    );
}

// 5. Upstream `ofgui manifest` CLI + delegated generate-project-manifest.mjs + ProjectManifestV1 import.
{
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "fgui-manifest-test-"));
    try {
        mkdirSync(path.join(tempDir, "assets", "Common"), { recursive: true });
        writeFileSync(
            path.join(tempDir, "Sample.fairy"),
            '<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="man00001" type="Layabox" version="3.0"/>\n',
        );
        writeFileSync(
            path.join(tempDir, "assets", "Common", "package.xml"),
            '<?xml version="1.0" encoding="utf-8"?>\n<packageDescription id="abcd1234"><resources/></packageDescription>\n',
        );
        writeFileSync(path.join(tempDir, ".DS_Store"), "ignored");

        // 5a. Direct upstream CLI `ofgui manifest --omit-generator --json`
        const cliManifestPath = path.join(tempDir, "cli-manifest.json");
        const cliRun = spawnSync(
            process.execPath,
            ["node_modules/@openfairygui/cli/bin/cli.cjs", "manifest", tempDir, "--output", cliManifestPath, "--omit-generator", "--json"],
            { cwd: process.cwd(), encoding: "utf8" },
        );
        assert.equal(cliRun.status, 0, `ofgui manifest CLI failed: ${cliRun.stderr}`);
        const cliEnvelope = JSON.parse(cliRun.stdout);
        assert.equal(cliEnvelope.command, "manifest");
        assert.equal(cliEnvelope.success, true);
        const cliManifest = parseProjectManifest(readFileSync(cliManifestPath, "utf8"));
        assert.equal(cliManifest.schemaVersion, 1);
        assert.equal(cliManifest.generator, undefined, "--omit-generator must omit generator metadata.");
        assert.equal(cliManifest.packages?.length, 1);
        assert.equal(cliManifest.packages?.[0].name, "Common");
        rmSync(cliManifestPath, { force: true });

        // 5b. Repo wrapper script delegates to @openfairygui/functions generateProjectManifestNode
        const gen = spawnSync(process.execPath, ["scripts/generate-project-manifest.mjs", tempDir], {
            cwd: process.cwd(),
            encoding: "utf8",
        });
        assert.equal(gen.status, 0, `Manifest generator failed: ${gen.stderr}`);
        const manifestBytes = readFileSync(path.join(tempDir, "manifest.json"));
        const manifestJson = parseProjectManifest(manifestBytes.toString("utf8"));
        assert.equal(manifestJson.schemaVersion, 1);
        assert.equal(manifestJson.fairyPath, "Sample.fairy");
        assert.equal(manifestJson.generator?.name, "@openfairygui/cli");
        assert.equal(manifestJson.totals?.fileCount, 2);
        assert.equal(manifestJson.packages?.length, 1);
        assert.equal(manifestJson.files.length, 2, "Upstream generator must exclude manifest.json itself and .DS_Store.");

        let pkgAttempts = 0;
        const manifestFetch = async (inputUrl) => {
            const url = new URL(String(inputUrl));
            if (url.pathname === "/proj/manifest.json") {
                return new Response(manifestBytes, { status: 200, headers: { "content-type": "application/json" } });
            }
            const rel = decodeURIComponent(url.pathname.replace(/^\/proj\//, ""));
            if (rel === "assets/Common/package.xml" && pkgAttempts === 0) {
                pkgAttempts += 1;
                return new Response("busy", { status: 503, statusText: "Service Unavailable" });
            }
            const data = readFileSync(path.join(tempDir, rel));
            return new Response(data, { status: 200 });
        };

        const manifestResult = await importProjectFromUrl("https://cdn.example.com/proj/manifest.json", {
            baseHref: "https://editor.example.com/",
            fetchImpl: manifestFetch,
            parseManifest: parseProjectManifest,
        });
        assert.equal(manifestResult.imported.remoteFormat, "manifest");
        assert.equal(manifestResult.imported.fairyPath, "Sample.fairy");
        assert.equal(manifestResult.imported.fileCount, 2);
        assert.equal(manifestResult.imported.manifestPackages?.length, 1);
        assert.equal(manifestResult.imported.manifestPackages?.[0].name, "Common");
        assert.match(formatImportContentSummary(manifestResult.imported), /1 个包（Common）/);
        assert.equal(pkgAttempts, 1, "Transient 503 during manifest file download must retry once.");

        // Totals mismatch must fail closed (both via upstream parseManifest and fallback validator)
        const badTotalsManifest = {
            ...manifestJson,
            totals: { fileCount: 99, totalBytes: 0 },
        };
        for (const parser of [parseProjectManifest, undefined]) {
            await assert.rejects(
                () => importProjectFromUrl("https://cdn.example.com/proj/manifest.json", {
                    baseHref: "https://editor.example.com/",
                    parseManifest: parser,
                    fetchImpl: async () => new Response(JSON.stringify(badTotalsManifest), { status: 200 }),
                }),
                (err) => err instanceof RemoteProjectImportError && err.code === "invalid_manifest",
            );
        }

        // Case-insensitive path collision must fail closed
        const collisionManifest = {
            schemaVersion: 1,
            fairyPath: "Sample.fairy",
            files: ["Sample.fairy", "assets/Common/Icon.png", "assets/Common/icon.png"],
        };
        for (const parser of [parseProjectManifest, undefined]) {
            await assert.rejects(
                () => importProjectFromUrl("https://cdn.example.com/proj/manifest.json", {
                    baseHref: "https://editor.example.com/",
                    parseManifest: parser,
                    fetchImpl: async () => new Response(JSON.stringify(collisionManifest), { status: 200 }),
                }),
                (err) => err instanceof RemoteProjectImportError && err.code === "invalid_manifest",
            );
        }

        // Tampered SHA-256 must fail closed
        const tamperedManifest = {
            ...manifestJson,
            files: manifestJson.files.map((entry) => (
                entry.path === "Sample.fairy" ? { ...entry, sha256: "0".repeat(64) } : entry
            )),
        };
        await assert.rejects(
            () => importProjectFromUrl("https://cdn.example.com/proj/manifest.json", {
                baseHref: "https://editor.example.com/",
                parseManifest: parseProjectManifest,
                fetchImpl: async (inputUrl) => {
                    if (String(inputUrl).endsWith("/manifest.json")) {
                        return new Response(JSON.stringify(tamperedManifest), { status: 200 });
                    }
                    return manifestFetch(inputUrl);
                },
            }),
            (err) => err instanceof RemoteProjectImportError && err.code === "integrity_mismatch",
        );

        // Cross-origin subresource inside manifest must be rejected
        const crossOriginManifest = {
            schemaVersion: 1,
            fairyPath: "Sample.fairy",
            files: [
                { path: "Sample.fairy", url: "https://evil.example.net/Sample.fairy" },
            ],
        };
        await assert.rejects(
            () => importProjectFromUrl("https://cdn.example.com/proj/manifest.json", {
                baseHref: "https://editor.example.com/",
                parseManifest: parseProjectManifest,
                fetchImpl: async () => new Response(JSON.stringify(crossOriginManifest), { status: 200 }),
            }),
            (err) => err instanceof RemoteProjectImportError && err.code === "invalid_manifest",
        );
    } finally {
        rmSync(tempDir, { recursive: true, force: true });
    }
}

// 6. Single .fairypackage import: branch mapping + external package dependency warning (allowed, not blocked).
{
    const packageXml = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<packageDescription id="aaaaaaaa">',
        '  <resources>',
        '    <component id="cmp1" name="Panel.xml" path="/" exported="true"/>',
        '  </resources>',
        '</packageDescription>',
    ].join("\n");
    const branchXml = '<?xml version="1.0" encoding="utf-8"?>\n<packageDescription id="aaaaaaaa"><resources/></packageDescription>\n';
    const panelXml = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<component size="300,200">',
        '  <displayList>',
        '    <component id="n0" name="extBtn" src="btn1" pkg="bbbbbbbb" xy="0,0"/>',
        '    <loader id="n1" name="extIcon" url="ui://ccccccccimg1" xy="10,10" size="32,32"/>',
        '  </displayList>',
        '</component>',
    ].join("\n");

    const pkgBytes = zipSync({
        "package.xml": encoder.encode(packageXml),
        "Panel.xml": encoder.encode(panelXml),
        "package_en.xml": encoder.encode(branchXml),
        "assets_en/banner.png": new Uint8Array([137, 80, 78, 71]),
    });

    const pkgResult = await importProjectFromUrl("https://cdn.example.com/packages/HeroUI.fairypackage", {
        baseHref: "https://editor.example.com/",
        fetchImpl: async () => new Response(pkgBytes, { status: 200 }),
    });
    assert.equal(pkgResult.imported.source, "url");
    assert.equal(pkgResult.imported.remoteFormat, "fairypackage");
    assert.equal(pkgResult.imported.fairyPath, "HeroUI.fairy");
    assert.deepEqual(pkgResult.imported.missingExternalPackageIds, ["bbbbbbbb", "cccccccc"]);
    const paths = pkgResult.files.map((file) => file.path).sort();
    assert.deepEqual(paths, [
        "HeroUI.fairy",
        "assets/HeroUI/Panel.xml",
        "assets/HeroUI/package.xml",
        "assets_en/HeroUI/banner.png",
        "assets_en/HeroUI/package_branch.xml",
    ]);
    assert.match(formatRuntimeBundlePreview(pkgResult), /bbbbbbbb, cccccccc/);
}

// 7. Workspace registry remoteSource persistence & lookup compatibility.
{
    let registry = createDefaultBrowserWorkspaceRegistry("2026-01-01T00:00:00.000Z");
    const added = addBrowserWorkspace(registry, "HeroUI", "2026-01-02T00:00:00.000Z", {
        fairyPath: "HeroUI.fairy",
        remoteSource: {
            key: "key:hero-v1",
            url: "https://cdn.example.com/packages/HeroUI.fairypackage",
            format: "fairypackage",
            importedAt: "2026-01-02T00:00:00.000Z",
        },
    });
    registry = parseBrowserWorkspaceRegistry(JSON.stringify(added.registry));
    const foundByKey = findBrowserWorkspaceByRemoteSource(registry, "key:hero-v1", "https://cdn.example.com/different-sig");
    assert.equal(foundByKey?.id, added.entry.id);
    const differentKeySameUrl = findBrowserWorkspaceByRemoteSource(registry, "key:hero-v2", "https://cdn.example.com/packages/HeroUI.fairypackage");
    assert.equal(differentKeySameUrl, null, "Explicit distinct projectKey must not reuse a different workspace by URL.");
    const foundByUrl = findBrowserWorkspaceByRemoteSource(registry, "url:other", "https://cdn.example.com/packages/HeroUI.fairypackage");
    assert.equal(foundByUrl?.id, added.entry.id);
    const cleared = updateBrowserWorkspaceRemoteSource(registry, added.entry.id, undefined);
    assert.equal(findBrowserWorkspaceByRemoteSource(cleared, "key:hero-v1"), null);
}

// 8. ProjectImportDialog URL fetch progress bar, window.showModalWait, & toggleable createNewWorkspace checkbox.
{
    const originalLaya = globalThis.Laya;
    const originalFgui = globalThis.fgui;
    let modalWaitShowCount = 0;
    let modalWaitCloseCount = 0;
    class MockWindow {
        constructor() { this.listeners = new Map(); this.shown = false; this.modal = false; }
        on(type, owner, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push({ owner, fn });
        }
        off() {}
        show() { this.shown = true; }
        showModalWait() { modalWaitShowCount += 1; }
        closeModalWait() { modalWaitCloseCount += 1; }
        centerOn() {}
        dispose() { this.shown = false; }
    }
    const createMockNode = () => {
        const children = [];
        const controllers = new Map();
        return {
            name: "", title: "", text: "", visible: true, selected: false,
            touchable: true, grayed: false, editable: false, color: "", tooltips: "",
            width: 0, height: 0, autoSize: 0, max: 100, value: 0, rotation: 0,
            isDisposed: false, displayObject: {},
            get asCom() { return this; },
            get asButton() { return this; },
            get asLabel() { return this; },
            get asTextField() { return this; },
            get asTextInput() { return this; },
            get asProgress() { return this; },
            setXY() {},
            setPivot() {},
            setSize(w, h) { this.width = w; this.height = h; },
            addChild(c) { if (c) children.push(c); },
            onClick(owner, fn) { this._click = { owner, fn }; },
            getController(name) {
                if (!controllers.has(name)) controllers.set(name, { selectedIndex: 0 });
                return controllers.get(name);
            },
            getChild(k) {
                let found = children.find((child) => child.name === k);
                if (!found) {
                    found = createMockNode();
                    found.name = k;
                    children.push(found);
                }
                return found;
            },
        };
    };
    const activeTimers = new Set();
    globalThis.Laya = {
        Event: { UNDISPLAY: "undisplay" },
        Text: { ELLIPSIS: "ellipsis" },
        timer: {
            frameLoop(_delay, caller, method) { activeTimers.add(`${Boolean(caller)}:${method.name}`); },
            clear(_caller, method) {
                for (const entry of [...activeTimers]) {
                    if (entry.endsWith(`:${method.name}`)) activeTimers.delete(entry);
                }
            },
        },
    };
    globalThis.fgui = {
        AutoSizeType: { None: 0, Both: 1, Height: 2, Shrink: 3, Ellipsis: 4 },
        Window: MockWindow,
        GRoot: { inst: {} },
        GComponent: class { constructor() {} },
        GLabel: class { constructor() {} },
        GButton: class { constructor() {} },
        GLoader: class { constructor() {} },
        GGraph: class {
            constructor() { this.name = ""; this.visible = true; this.touchable = true; this.rotation = 0; this.isDisposed = false; this.displayObject = { graphics: { clear() {}, drawCircle() {} } }; }
            setXY() {}
            setSize() {}
            setPivot() {}
            drawRect() {}
        },
        GTextField: class {
            constructor() { this.name = ""; this.width = 0; this.height = 0; this.autoSize = 1; this.singleLine = false; this.tooltips = ""; this.text = ""; this.color = ""; this.displayObject = {}; }
            setXY() {}
            setSize(w, h) { this.width = w; this.height = h; }
            get asTextField() { return this; }
        },
        UIPackage: { createObject: createMockNode },
    };

    try {
        const appliedCalls = [];
        const debugAttrs = new Map();
        const dialog = new ProjectImportDialog({}, {
            applyImport: async (picked, label, options) => {
                appliedCalls.push({ picked, label, options });
                return true;
            },
            onError() {},
            pickDirectory: async () => { throw new Error("unused"); },
            pickZip: async () => { throw new Error("unused"); },
            pickUrl: async (rawUrl, options) => {
                options.onProgress("正在下载远程工程：64%…", 64);
                return {
                    files: [{ path: "Demo.fairy", data: encoder.encode("<projectDescription/>") }],
                    imported: {
                        source: "url",
                        sourceName: "Demo",
                        sourceUrl: rawUrl,
                        remoteFormat: "fairypackage",
                        missingExternalPackageIds: ["ext00001"],
                        projectRoot: ".",
                        fairyPath: "Demo.fairy",
                        fileCount: 1,
                        totalBytes: 21,
                    },
                };
            },
            setDebugAttribute: (k, v) => debugAttrs.set(k, v),
            setStatus() {},
            showWorkspace() {},
        });
        dialog.show();
        assert.equal(dialog.getCreateNewWorkspace(), false, "Default import mode is replace current workspace.");
        dialog.setCreateNewWorkspace(true);
        assert.equal(dialog.getCreateNewWorkspace(), true);
        assert.equal(debugAttrs.get("data-fairy-editor-workspace-import-mode"), "new");

        dialog.setUrlInput("https://cdn.example.com/Hero.fairypackage");
        dialog.pickUrl();
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(debugAttrs.get("data-fairy-editor-workspace-pending-import"), "true");
        assert.equal(debugAttrs.get("data-fairy-editor-workspace-pending-import-source"), "url");
        assert.equal(dialog.dialogContent.getChild("projectImportUrlProgress").visible, false, "Progress bar must hide after URL fetch settles.");

        const confirmBtn = dialog.dialogContent.getChild("projectImportConfirm");
        await confirmBtn._click.fn.call(confirmBtn._click.owner);
        assert.equal(appliedCalls.length, 1);
        assert.equal(appliedCalls[0].label, "URL (FairyPackage)");
        assert.deepEqual(appliedCalls[0].options, { createNewWorkspace: true });
        assert.equal(modalWaitShowCount, 1, "ProjectImportDialog.confirm must call window.showModalWait().");
        assert.ok(modalWaitCloseCount >= 1, "ProjectImportDialog.confirm must call window.closeModalWait().");

        // 9. Remote loading progress dialog (Builder/DownloadDialog) & FairyGUI modal wait configuration.
        const { showRemoteAssetProgressDialog } = await importTypeScriptModule("src/editor/dialogs/BrowserWorkspaceDialog.ts");
        const { computeRemoteImportProgressPercent } = await importTypeScriptModule("src/editor/modules/WorkspaceLifecycleModule.ts");
        assert.equal(computeRemoteImportProgressPercent({ stage: "fetching", loadedBytes: 50, totalBytes: 200 }), 25);
        assert.equal(computeRemoteImportProgressPercent({ stage: "fetching_manifest_files", loadedBytes: 100, loadedFiles: 3, totalFiles: 6 }), 50);
        assert.equal(computeRemoteImportProgressPercent({ stage: "parsing", loadedBytes: 100 }), undefined);

        let cancelTriggered = false;
        let lastCreatedDialog = null;
        const origCreate = globalThis.fgui.UIPackage.createObject;
        globalThis.fgui.UIPackage.createObject = (pkg, res) => {
            const node = origCreate(pkg, res);
            if (pkg === "Builder" && res === "DownloadDialog") lastCreatedDialog = node;
            return node;
        };
        const progressHandle = showRemoteAssetProgressDialog({
            title: "加载远程工程",
            detail: "正在连接…",
            onCancel: () => { cancelTriggered = true; },
            setDebugAttribute: (k, v) => debugAttrs.set(k, v),
        });
        assert.ok(lastCreatedDialog, "Remote loading dialog must instantiate Builder/DownloadDialog.");
        assert.equal(debugAttrs.get("data-fairy-editor-remote-loading-dialog"), "open");
        assert.equal(lastCreatedDialog.getController("c1").selectedIndex, 0);

        progressHandle.update({ detail: "正在下载远程工程：48%…", percent: 48, stage: "downloading", cancellable: true });
        assert.equal(lastCreatedDialog.getChild("n8").value, 48);
        assert.equal(lastCreatedDialog.getController("c1").selectedIndex, 0);

        progressHandle.update({ detail: "正在导入工程到浏览器工作区…", stage: "importing", cancellable: false });
        assert.equal(lastCreatedDialog.getController("c1").selectedIndex, 2, "Importing stage must switch DownloadDialog c1 controller to page 2.");

        const cancelBtn = lastCreatedDialog.getChild("btnCancel");
        cancelBtn._click.fn.call(cancelBtn._click.owner);
        assert.equal(cancelTriggered, true);

        progressHandle.close();
        assert.equal(debugAttrs.get("data-fairy-editor-remote-loading-dialog"), "closed");
        assert.equal(activeTimers.size, 0, "Closing remote loading dialog must clear all animation timers.");

        const mainSource = readFileSync("src/Main.ts", "utf8");
        assert.ok(mainSource.includes('fgui.UIConfig.globalModalWaiting = "ui://Builder/WaitingDialog";'));
        assert.ok(mainSource.includes('fgui.UIConfig.windowModalWaiting = "ui://Builder/WaitingDialog";'));
        const uiExtSource = readFileSync("src/editor/ui/EditorUiExtensions.ts", "utf8");
        assert.ok(uiExtSource.includes('fgui.UIObjectFactory.setExtension("ui://Builder/WaitingDialog", EditorWaitingDialog);'));
    } finally {
        globalThis.Laya = originalLaya;
        globalThis.fgui = originalFgui;
    }
}

console.log(JSON.stringify({
    ok: true,
    verified: [
        "URL launch query params (?asset=&pkg=&com=&name=&projectKey=&format=&refresh=) and presigned URL preservation",
        "Deep-link package/component resolution and graceful missing-target warning",
        "VITE_TRUSTED_ASSET_ORIGINS normalization, wildcard rejection, and URL protocol/Mixed-Content enforcement",
        "Remote ZIP auto-detection, HTML error detection, streaming size-limit abort, cancellation, and CORS diagnostics",
        "Manifest generator script + manifest.json concurrent fetch, transient 503 retry, SHA-256 verification, and same-origin subresource lock",
        "Single .fairypackage packaging into Layabox project with branch preservation and missing external package ID warning",
        "Workspace registry remoteSource persistence/reuse and ProjectImportDialog URL input + create-new-workspace toggle",
        "FairyGUI native modal wait (UIConfig.globalModalWaiting/windowModalWaiting) and Builder/DownloadDialog remote progress lifecycle",
    ],
}));
