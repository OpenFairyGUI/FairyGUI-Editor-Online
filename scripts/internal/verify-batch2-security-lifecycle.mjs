import assert from "node:assert/strict";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const [
    pluginHostModule,
    projectImportModule,
    downloadModule,
    formControlsModule,
    importDialogModule,
] = await Promise.all([
    importTypeScriptModule("src/editor/runtime/BrowserPluginHost.ts"),
    importTypeScriptModule("src/editor/services/BrowserProjectImport.ts"),
    importTypeScriptModule("src/editor/services/BrowserDownload.ts"),
    importTypeScriptModule("src/editor/ui/EditorFormControls.ts"),
    importTypeScriptModule("src/editor/dialogs/ProjectImportDialog.ts"),
]);

// =============================================================================
// 1. BrowserPluginHost security & lifecycle hardening
// =============================================================================
{
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    const originalFetch = globalThis.fetch;
    const originalLocalStorage = globalThis.localStorage;

    const storageMap = new Map();
    const messageListeners = new Set();
    const appendedFrames = [];
    globalThis.localStorage = {
        getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, value) => storageMap.set(key, String(value)),
        removeItem: (key) => storageMap.delete(key),
    };
    globalThis.window = {
        location: { href: "https://editor.fairygui.dev/", origin: "https://editor.fairygui.dev" },
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener(type, fn) { if (type === "message") messageListeners.add(fn); },
        removeEventListener(type, fn) { if (type === "message") messageListeners.delete(fn); },
    };
    globalThis.document = {
        createElement(tag) {
            if (tag === "iframe") {
                const frame = {
                    sandbox: { items: [], add(v) { this.items.push(v); } },
                    style: {},
                    attrs: {},
                    setAttribute(k, v) { this.attrs[k] = v; },
                    srcdoc: "",
                    contentWindow: {
                        postMessage(msg) { frame.lastPosted = msg; },
                    },
                    removed: false,
                    remove() { this.removed = true; },
                };
                return frame;
            }
            return { style: {}, remove() {} };
        },
        body: {
            appendChild(el) { appendedFrames.push(el); },
        },
    };

    const validManifest = (overrides = {}) => ({
        schemaVersion: 1,
        id: "example.secure-plugin",
        name: "Secure Plugin",
        version: "1.0.0",
        description: "Test",
        entry: "./index.mjs",
        permissions: ["ui.menu"],
        contributes: {
            commands: [{ id: "example.secure-plugin.run", title: "Run" }],
            panels: [],
        },
        ...overrides,
    });

    try {
        const host = new pluginHostModule.BrowserPluginHost();

        // 1A: Remote cleartext HTTP must be rejected; localhost HTTP and remote HTTPS allowed.
        await assert.rejects(
            host.install("http://untrusted.example/plugin.json"),
            /must use HTTPS/,
            "Cleartext remote HTTP plugin manifests must be rejected.",
        );

        // 1B: Cross-origin entry URL must be rejected.
        globalThis.fetch = async (url) => ({
            ok: true,
            status: 200,
            url: String(url),
            headers: new Headers(),
            text: async () => JSON.stringify(validManifest({ entry: "https://evil.example/payload.js" })),
        });
        await assert.rejects(
            host.install("https://trusted.example/plugin.json"),
            /same origin/,
            "Cross-origin plugin entry URL must be rejected.",
        );

        // 1C: Streaming size limit must abort oversized responses before buffering all chunks.
        let readerCancelled = false;
        let chunksEmitted = 0;
        globalThis.fetch = async (url) => {
            if (String(url).endsWith("plugin.json")) {
                return {
                    ok: true,
                    status: 200,
                    url: String(url),
                    headers: new Headers(),
                    text: async () => JSON.stringify(validManifest()),
                };
            }
            return {
                ok: true,
                status: 200,
                url: String(url),
                headers: new Headers(),
                body: {
                    getReader() {
                        return {
                            async read() {
                                chunksEmitted += 1;
                                return { done: false, value: new Uint8Array(64 * 1024).fill(65) };
                            },
                            async cancel() { readerCancelled = true; },
                            releaseLock() {},
                        };
                    },
                },
            };
        };
        await assert.rejects(
            host.install("https://trusted.example/plugin.json"),
            /too large/,
            "Oversized streaming plugin entry must be rejected.",
        );
        assert.equal(readerCancelled, true, "Oversized streaming response must cancel its reader early.");
        assert.ok(chunksEmitted <= 6, `Expected early stream abort, got ${chunksEmitted} chunks.`);

        // 1D: reload() must force plugin back to enabled=false / state="disabled" (no silent permission escalation).
        let versionCounter = 1;
        globalThis.fetch = async (url) => {
            if (String(url).endsWith("plugin.json")) {
                const manifest = versionCounter === 1
                    ? validManifest({ version: "1.0.0", permissions: ["ui.menu"] })
                    : validManifest({ version: "2.0.0", permissions: ["ui.menu", "project.read", "project.write"] });
                return {
                    ok: true,
                    status: 200,
                    url: String(url),
                    headers: new Headers(),
                    text: async () => JSON.stringify(manifest),
                };
            }
            return {
                ok: true,
                status: 200,
                url: String(url),
                headers: new Headers(),
                text: async () => `export async function activate() { /* v${versionCounter} */ }`,
            };
        };
        const installed = await host.install("https://trusted.example/plugin.json", false);
        assert.equal(installed.enabled, false);

        // Simulate enabling the plugin by responding to the sandbox ready handshake.
        const enablePromise = host.setEnabled(installed.id, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const frame = appendedFrames.at(-1);
        const tokenMatch = frame.srcdoc.match(/const token = ("[^"]+");/);
        assert(tokenMatch, "Sandbox srcdoc must embed token.");
        const token = JSON.parse(tokenMatch[1]);

        // Send a malformed null payload first — host listener must NOT throw an uncaught exception.
        for (const fn of [...messageListeners]) {
            fn({ source: frame.contentWindow, data: { token, payload: null } });
        }
        // Now test a clean enable handshake on a fresh attempt.
        await assert.rejects(enablePromise, /invalid message/);

        const enablePromise2 = host.setEnabled(installed.id, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const frame2 = appendedFrames.at(-1);
        const token2 = JSON.parse(frame2.srcdoc.match(/const token = ("[^"]+");/)[1]);
        for (const fn of [...messageListeners]) {
            fn({
                source: frame2.contentWindow,
                data: {
                    token: token2,
                    payload: {
                        type: "ready",
                        commands: ["example.secure-plugin.run"],
                        panels: [],
                        environment: { dom: false, opfs: false },
                    },
                },
            });
        }
        const enabledSummary = await enablePromise2;
        assert.equal(enabledSummary.enabled, true);
        assert.equal(enabledSummary.state, "ready");

        // 1E: ui.panel permission enforcement on invoke().
        const invokePromise = host.invoke(installed.id, "example.secure-plugin.run", {});
        await new Promise((resolve) => setTimeout(resolve, 0));
        const requestId = frame2.lastPosted.payload.requestId;
        for (const fn of [...messageListeners]) {
            fn({
                source: frame2.contentWindow,
                data: {
                    token: token2,
                    payload: {
                        type: "result",
                        requestId,
                        ok: true,
                        result: { panel: { title: "Unauthorized Panel", lines: ["oops"] } },
                    },
                },
            });
        }
        await assert.rejects(
            invokePromise,
            /without ui\.panel permission/,
            "Plugin without ui.panel permission must not be allowed to return a panel.",
        );
        const failedAfterPanel = host.list().find((item) => item.id === installed.id);
        assert.equal(failedAfterPanel.state, "error");
        assert.match(failedAfterPanel.error, /ui\.panel/);

        // Re-enable before reload to prove reload disables even an enabled plugin.
        const reEnable = host.setEnabled(installed.id, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const frame3 = appendedFrames.at(-1);
        const token3 = JSON.parse(frame3.srcdoc.match(/const token = ("[^"]+");/)[1]);
        for (const fn of [...messageListeners]) {
            fn({
                source: frame3.contentWindow,
                data: {
                    token: token3,
                    payload: {
                        type: "ready",
                        commands: ["example.secure-plugin.run"],
                        panels: [],
                        environment: { dom: false, opfs: false },
                    },
                },
            });
        }
        await reEnable;

        versionCounter = 2;
        const framesBeforeReload = appendedFrames.length;
        const reloaded = await host.reload(installed.id);
        assert.equal(reloaded.version, "2.0.0");
        assert.equal(reloaded.enabled, false, "reload() must disable plugin so escalated permissions require re-approval.");
        assert.equal(reloaded.state, "disabled");
        assert.equal(appendedFrames.length, framesBeforeReload, "reload() must not activate a sandbox automatically.");
        assert(reloaded.lastReloadDiff, "reload() must report manifest/permission diff.");
        assert.equal(reloaded.lastReloadDiff.versionChanged, true);
        assert.equal(reloaded.lastReloadDiff.previousVersion, "1.0.0");
        assert.equal(reloaded.lastReloadDiff.nextVersion, "2.0.0");
        assert.deepEqual(reloaded.lastReloadDiff.addedPermissions, ["project.read", "project.write"]);
        assert.deepEqual(reloaded.lastReloadDiff.removedPermissions, []);
        assert.equal(reloaded.lastReloadDiff.permissionsChanged, true);
        assert.equal(reloaded.lastReloadDiff.permissionsEscalated, true);
        const reloadDiffText = pluginHostModule.formatBrowserPluginReloadDiff(reloaded.lastReloadDiff);
        assert(reloadDiffText.includes("新增权限：project.read、project.write"));
        assert(reloadDiffText.includes("1.0.0 → 2.0.0"));

        // Re-enabling after reviewing reload diff clears lastReloadDiff once ready.
        const approveEnable = host.setEnabled(installed.id, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const approvedFrame = appendedFrames.at(-1);
        const approvedToken = JSON.parse(approvedFrame.srcdoc.match(/const token = ("[^"]+");/)[1]);
        for (const fn of [...messageListeners]) {
            fn({
                source: approvedFrame.contentWindow,
                data: {
                    token: approvedToken,
                    payload: {
                        type: "ready",
                        commands: ["example.secure-plugin.run"],
                        panels: [],
                        environment: { dom: false, opfs: false },
                    },
                },
            });
        }
        const approvedSummary = await approveEnable;
        assert.equal(approvedSummary.enabled, true);
        assert.equal(approvedSummary.lastReloadDiff, null, "Enabling after reload must clear lastReloadDiff.");
        assert.equal(host.menuContributions().length, 1);

        // 1E-1b (#81): Declarative componentExtensions validation, reload diff, activeComponentExtensions, and cross-plugin collision guard.
        const extManifest = pluginHostModule.parseBrowserPluginManifest(validManifest({
            id: "example.ext-plugin",
            contributes: {
                commands: [],
                panels: [],
                componentExtensions: [
                    { id: "game.GlowButton", displayName: "Glow Button", baseExtensionType: "Button" },
                    { id: "game.CardPanel", displayName: "Card Panel", baseExtensionType: "" },
                ],
            },
            permissions: [],
        }));
        assert.equal(extManifest.contributes.componentExtensions.length, 2);
        assert.throws(
            () => pluginHostModule.parseBrowserPluginManifest(validManifest({
                id: "example.bad-ext",
                permissions: [],
                contributes: {
                    commands: [],
                    panels: [],
                    componentExtensions: [{ id: "Button", displayName: "Collision", baseExtensionType: "Button" }],
                },
            })),
            /collides with a built-in extension type/,
        );
        assert.throws(
            () => pluginHostModule.parseBrowserPluginManifest(validManifest({
                id: "example.bad-ext2",
                permissions: [],
                contributes: {
                    commands: [],
                    panels: [],
                    componentExtensions: [{ id: "1invalid", displayName: "Bad", baseExtensionType: "" }],
                },
            })),
            /dot-separated ASCII identifier/,
        );
        const extDiff = pluginHostModule.diffBrowserPluginManifests(
            { version: "1.0.0", permissions: [], contributes: { commands: [], panels: [] } },
            extManifest,
        );
        assert.deepEqual(extDiff.addedContributions, [
            "ext:game.CardPanel:",
            "ext:game.GlowButton:Button",
        ]);
        const previousFetchForExt = globalThis.fetch;
        try {
            globalThis.fetch = async (url) => {
                const href = String(url);
                if (href.endsWith("ext-a.json")) {
                    return { ok: true, status: 200, url: href, headers: new Headers(), text: async () => JSON.stringify(extManifest) };
                }
                if (href.endsWith("ext-b.json")) {
                    return {
                        ok: true,
                        status: 200,
                        url: href,
                        headers: new Headers(),
                        text: async () => JSON.stringify({
                            ...extManifest,
                            id: "example.ext-plugin-dup",
                        }),
                    };
                }
                return { ok: true, status: 200, url: href, headers: new Headers(), text: async () => "export default {};" };
            };
            const extInstalledA = await host.install("https://trusted.example/ext-a.json", false);
            assert.equal(extInstalledA.componentExtensions.length, 2);
            assert.equal(host.activeComponentExtensions().length, 0, "Disabled plugin extensions must not be active.");
            const enableExtA = host.setEnabled(extInstalledA.id, true);
            await new Promise((resolve) => setTimeout(resolve, 0));
            const extFrame = appendedFrames.at(-1);
            const extToken = JSON.parse(extFrame.srcdoc.match(/const token = ("[^"]+");/)[1]);
            for (const fn of [...messageListeners]) {
                fn({
                    source: extFrame.contentWindow,
                    data: { token: extToken, payload: { type: "ready", commands: [], panels: [], environment: { dom: false, opfs: false } } },
                });
            }
            await enableExtA;
            assert.deepEqual(
                host.activeComponentExtensions().map((item) => `${item.id}:${item.baseExtensionType}`),
                ["game.GlowButton:Button", "game.CardPanel:"],
            );
            const extInstalledB = await host.install("https://trusted.example/ext-b.json", false);
            await assert.rejects(
                host.setEnabled(extInstalledB.id, true),
                /already registered by plugin/,
                "Cross-plugin duplicate component extension IDs must be rejected before activation.",
            );
            host.uninstall(extInstalledB.id);
            host.uninstall(extInstalledA.id);
            assert.equal(host.activeComponentExtensions().length, 0);
        } finally {
            globalThis.fetch = previousFetchForExt;
        }

        // 1E-2: Structured panel validation, row building, copy-all/copy-selected, and row limits.
        const structuredPanel = pluginHostModule.validateBrowserPluginInvokeResult({
            panel: {
                title: "Selection Audit",
                summary: "2 issues found",
                sections: [
                    {
                        heading: "Node",
                        items: [
                            { label: "ID", value: "n12" },
                            { label: "Pos", value: "10, 20" },
                        ],
                        lines: ["[color=#ff0000]raw literal[/color]"],
                    },
                ],
            },
        }).panel;
        assert(structuredPanel);
        assert.deepEqual(structuredPanel.lines, []);
        assert.equal(structuredPanel.summary, "2 issues found");
        const panelRows = pluginHostModule.buildBrowserPluginPanelRows(structuredPanel);
        assert.deepEqual(
            panelRows.map((row) => ({ kind: row.kind, text: row.text })),
            [
                { kind: "heading", text: "Node" },
                { kind: "item", text: "ID: n12" },
                { kind: "item", text: "Pos: 10, 20" },
                { kind: "line", text: "[color=#ff0000]raw literal[/color]" },
            ],
        );
        assert.equal(
            pluginHostModule.formatBrowserPluginPanelCopyText(structuredPanel, [2, 1, 1, 99]),
            "ID: n12\nPos: 10, 20",
        );
        const fullCopyText = pluginHostModule.formatBrowserPluginPanelCopyText(structuredPanel);
        assert(fullCopyText.includes("Selection Audit"));
        assert(fullCopyText.includes("2 issues found"));
        assert(fullCopyText.includes("## Node\nID: n12\nPos: 10, 20\n[color=#ff0000]raw literal[/color]"));
        assert.throws(
            () => pluginHostModule.validateBrowserPluginInvokeResult({ panel: { title: "Empty" } }),
            /requires lines or sections/,
        );
        assert.throws(
            () => pluginHostModule.validateBrowserPluginInvokeResult({
                panel: {
                    title: "Too Big",
                    sections: Array.from({ length: 10 }, (_, index) => ({
                        heading: `S${index}`,
                        lines: Array.from({ length: 50 }, (__, lineIndex) => `L${lineIndex}`),
                    })),
                },
            }),
            /400-row limit/,
        );

        // 1E-3: uninstall() disposes active sandbox, removes localStorage record, and blocks stale concurrent reload.
        let releaseStaleReload;
        const staleReloadFetch = new Promise((resolve) => { releaseStaleReload = resolve; });
        const previousFetch = globalThis.fetch;
        globalThis.fetch = async (url) => {
            await staleReloadFetch;
            return previousFetch(url);
        };
        const concurrentReload = host.reload(installed.id);
        const removedSummary = host.uninstall(installed.id);
        assert.equal(removedSummary.id, installed.id);
        assert.equal(removedSummary.enabled, false);
        assert.equal(approvedFrame.removed, true, "uninstall() must dispose and remove active sandbox iframe.");
        assert.deepEqual(host.list(), []);
        assert.deepEqual(host.menuContributions(), []);
        assert.equal(storageMap.get("fairygui-editor-browser-plugins-v1"), "[]");
        releaseStaleReload();
        await assert.rejects(
            concurrentReload,
            /changed or was uninstalled while reloading/,
            "Concurrent reload must not resurrect an uninstalled plugin.",
        );
        assert.deepEqual(host.list(), []);
        assert.throws(() => host.uninstall(installed.id), /not installed/);

        // Re-install before 1G so dispose-during-activation test runs on a live record.
        globalThis.fetch = previousFetch;
        await host.install("https://trusted.example/plugin.json", false);

        // 1F: Sandbox HTML locks down Worker globals, uses private workerChannel, explicit hostOrigin, and revokes Blob URL.
        const doc = pluginHostModule.createPluginSandboxDocument("tok-1", "export async function activate() {}");
        assert(doc.includes("URL.revokeObjectURL(workerUrl)"), "Sandbox must revoke worker script Blob URL.");
        assert(doc.includes('const hostOrigin = "https://editor.fairygui.dev"'), "Sandbox must bind explicit hostOrigin.");
        assert(doc.includes("event.data.channel === workerChannel"), "Iframe bridge must validate private workerChannel.");
        const workerB64Match = doc.match(/atob\(("[^"]+")\)/);
        assert(workerB64Match);
        const decodedWorker = Buffer.from(JSON.parse(workerB64Match[1]), "base64").toString("utf8");
        assert(
            decodedWorker.includes('["postMessage", "Worker", "SharedWorker", "importScripts"]'),
            "Worker bootstrap must lock down postMessage and nested Worker constructors.",
        );
        assert(
            decodedWorker.indexOf("Object.defineProperty(self, key") < decodedWorker.indexOf("await import(moduleUrl)"),
            "Worker global lockdown must occur BEFORE importing untrusted plugin code.",
        );

        // 1G: Disposing host while activation is in flight must NOT overwrite localStorage with "[]".
        const pendingEnable = host.setEnabled(installed.id, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const pendingFrame = appendedFrames.at(-1);
        const pendingToken = JSON.parse(pendingFrame.srcdoc.match(/const token = ("[^"]+");/)[1]);
        const persistedBeforeDispose = storageMap.get("fairygui-editor-browser-plugins-v1");
        assert(persistedBeforeDispose && persistedBeforeDispose.includes("example.secure-plugin"));
        host.dispose();
        for (const fn of [...messageListeners]) {
            fn({
                source: pendingFrame.contentWindow,
                data: {
                    token: pendingToken,
                    payload: {
                        type: "ready",
                        commands: ["example.secure-plugin.run"],
                        panels: [],
                        environment: { dom: false, opfs: false },
                    },
                },
            });
        }
        await assert.rejects(pendingEnable, /disposed during activation/);
        assert.equal(
            storageMap.get("fairygui-editor-browser-plugins-v1"),
            persistedBeforeDispose,
            "Disposing during activation must not wipe persisted plugins from localStorage.",
        );
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
        globalThis.fetch = originalFetch;
        globalThis.localStorage = originalLocalStorage;
    }
}

// =============================================================================
// 2. Folder import limits, error propagation (no spurious fallback), and picker cancel cleanup
// =============================================================================
{
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    let fallbackInputCreated = false;
    const appendedElements = [];
    const windowFocusListeners = new Set();

    globalThis.window = {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener(type, fn) { if (type === "focus") windowFocusListeners.add(fn); },
        removeEventListener(type, fn) { if (type === "focus") windowFocusListeners.delete(fn); },
        showDirectoryPicker: async () => ({
            name: "missing-fairy-folder",
            keys() {
                let done = false;
                return {
                    async next() {
                        if (done) return { done: true, value: undefined };
                        done = true;
                        return { done: false, value: "readme.txt" };
                    },
                };
            },
            async getFileHandle() {
                return {
                    async getFile() {
                        return { size: 5, arrayBuffer: async () => new TextEncoder().encode("hello").buffer };
                    },
                };
            },
        }),
    };
    globalThis.document = {
        createElement(tag) {
            if (tag === "input") {
                fallbackInputCreated = true;
                const listeners = new Map();
                const el = {
                    type: "",
                    accept: "",
                    multiple: false,
                    dataset: {},
                    style: {},
                    removed: false,
                    addEventListener(type, fn) {
                        if (!listeners.has(type)) listeners.set(type, new Set());
                        listeners.get(type).add(fn);
                    },
                    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
                    dispatch(type) { for (const fn of [...(listeners.get(type) || [])]) fn(); },
                    remove() { this.removed = true; },
                    click() { queueMicrotask(() => this.dispatch("cancel")); },
                };
                return el;
            }
            return { style: {}, remove() {} };
        },
        body: { appendChild(el) { appendedElements.push(el); } },
    };

    try {
        const importer = new projectImportModule.BrowserProjectImport();
        // 2A: Error after showDirectoryPicker succeeds must NOT fall back to <input webkitdirectory>.
        await assert.rejects(
            importer.pickDirectoryProject(),
            /do not contain a \.fairy project file/,
        );
        assert.equal(fallbackInputCreated, false, "Real validation errors after showDirectoryPicker must not trigger fallback input.");

        // 2B: Oversized file in folder import must be rejected BEFORE reading arrayBuffer().
        let readArrayBufferCalled = false;
        globalThis.window.showDirectoryPicker = async () => ({
            name: "huge-folder",
            keys() {
                let done = false;
                return {
                    async next() {
                        if (done) return { done: true, value: undefined };
                        done = true;
                        return { done: false, value: "huge.bin" };
                    },
                };
            },
            async getFileHandle() {
                return {
                    async getFile() {
                        return {
                            size: 64 * 1024 * 1024 + 1,
                            arrayBuffer: async () => {
                                readArrayBufferCalled = true;
                                return new ArrayBuffer(0);
                            },
                        };
                    },
                };
            },
        });
        await assert.rejects(importer.pickDirectoryProject(), /exceeds the 64 MB limit/);
        assert.equal(readArrayBufferCalled, false, "Oversized folder files must fail before allocating arrayBuffer().");

        // 2C: Deeply nested/cyclic directory must reject at max depth.
        const cyclicDir = {
            name: "loop",
            keys() {
                let done = false;
                return {
                    async next() {
                        if (done) return { done: true, value: undefined };
                        done = true;
                        return { done: false, value: "sub" };
                    },
                };
            },
            async getFileHandle() { throw new Error("not a file"); },
            async getDirectoryHandle() { return cyclicDir; },
        };
        globalThis.window.showDirectoryPicker = async () => cyclicDir;
        await assert.rejects(importer.pickDirectoryProject(), /maximum nesting depth/);

        // 2D: pickBrowserFiles handles native "cancel" event immediately and cleans up DOM + window listener.
        await assert.rejects(
            projectImportModule.pickBrowserFiles(".png", "Image pick cancelled.", "test-picker"),
            /Image pick cancelled/,
        );
        assert.equal(appendedElements.at(-1).removed, true, "Cancelled file input must be removed from DOM.");
        assert.equal(windowFocusListeners.size, 0, "Cancelled file input must remove window focus listener.");

        // 2E: readDirectoryFiles skips .git/.objs/.DS_Store and broken symlink entries without aborting import.
        const projectBytes = new TextEncoder().encode("<projectDescription id=\"p1\" type=\"Layabox\" />");
        globalThis.window.showDirectoryPicker = async () => ({
            name: "my-614-project",
            keys() {
                const entries = [".git", ".objs", ".DS_Store", "broken-link", "Demo.fairy"];
                let idx = 0;
                return {
                    async next() {
                        if (idx >= entries.length) return { done: true, value: undefined };
                        return { done: false, value: entries[idx++] };
                    },
                };
            },
            async getFileHandle(name) {
                if (name === "Demo.fairy") {
                    return {
                        async getFile() {
                            return { size: projectBytes.byteLength, arrayBuffer: async () => projectBytes.buffer };
                        },
                    };
                }
                const err = new Error(`not a file: ${name}`);
                err.name = "TypeMismatchError";
                throw err;
            },
            async getDirectoryHandle(name) {
                const err = new Error(`not a directory: ${name}`);
                err.name = "TypeMismatchError";
                throw err;
            },
        });
        const cleanedFolder = await importer.pickDirectoryProject();
        assert.equal(cleanedFolder.imported.fairyPath, "Demo.fairy");
        assert.deepEqual(cleanedFolder.files.map((file) => file.path), ["Demo.fairy"]);

        // 2F: Modern inputs supporting native "cancel" ("oncancel" in input) must NOT attach window.focus timers,
        // avoiding false "ZIP import was cancelled." when window focus returns before onchange fires.
        let latestModernInput = null;
        const originalCreateElement = globalThis.document.createElement;
        globalThis.document.createElement = (tag) => {
            if (tag === "input") {
                const listeners = new Map();
                const el = {
                    type: "",
                    accept: "",
                    multiple: false,
                    webkitdirectory: false,
                    directory: false,
                    oncancel: null,
                    files: [],
                    dataset: {},
                    style: {},
                    removed: false,
                    addEventListener(type, fn) {
                        if (!listeners.has(type)) listeners.set(type, new Set());
                        listeners.get(type).add(fn);
                    },
                    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
                    dispatch(type) { for (const fn of [...(listeners.get(type) || [])]) fn(); },
                    remove() { this.removed = true; },
                    click() {},
                };
                latestModernInput = el;
                return el;
            }
            return originalCreateElement(tag);
        };
        const fakeZip = { name: "project.zip", size: 4 };
        const delayedPick = projectImportModule.pickBrowserFiles(".zip", "ZIP import was cancelled.", "zip-project", false);
        assert.equal(windowFocusListeners.size, 0, "Modern inputs with oncancel must not attach window.focus race timers.");
        latestModernInput.files = [fakeZip];
        latestModernInput.onchange();
        const pickedFiles = await delayedPick;
        assert.equal(pickedFiles.length, 1);
        assert.equal(pickedFiles[0].name, "project.zip");
        assert.equal(latestModernInput.removed, true);

        // 2G: pickDirectoryProjectCompat bypasses showDirectoryPicker and filters ignored noise files.
        let pickerCalledForCompat = false;
        globalThis.window.showDirectoryPicker = async () => {
            pickerCalledForCompat = true;
            throw new Error("should not call showDirectoryPicker in compat mode");
        };
        const compatPromise = importer.pickDirectoryProjectCompat();
        assert.equal(pickerCalledForCompat, false, "Compat directory import must bypass showDirectoryPicker.");
        assert.equal(latestModernInput.webkitdirectory, true);
        latestModernInput.files = [
            { name: "HEAD", webkitRelativePath: "Demo/.git/HEAD", size: 12, arrayBuffer: async () => new ArrayBuffer(12) },
            { name: "thumb.png", webkitRelativePath: "Demo/.objs/thumb.png", size: 12, arrayBuffer: async () => new ArrayBuffer(12) },
            { name: ".DS_Store", webkitRelativePath: "Demo/.DS_Store", size: 8, arrayBuffer: async () => new ArrayBuffer(8) },
            { name: "Demo.fairy", webkitRelativePath: "Demo/Demo.fairy", size: projectBytes.byteLength, arrayBuffer: async () => projectBytes.buffer },
        ];
        latestModernInput.onchange();
        const compatResult = await compatPromise;
        assert.equal(compatResult.directoryHandle, undefined);
        assert.equal(compatResult.imported.fairyPath, "Demo.fairy");
        assert.deepEqual(compatResult.files.map((file) => file.path), ["Demo.fairy"]);

        // 2H: Starting a new file pick supersedes and removes any unsettled previous hidden <input>.
        const firstPendingPick = projectImportModule.pickBrowserFiles(".zip", "ZIP import was cancelled.", "zip-1", false);
        const firstInput = latestModernInput;
        const secondPendingPick = projectImportModule.pickBrowserFiles(".zip", "ZIP import was cancelled.", "zip-2", false);
        const secondInput = latestModernInput;
        await assert.rejects(firstPendingPick, /ZIP import was cancelled/);
        assert.equal(firstInput.removed, true, "Superseded file input must be removed from DOM.");
        secondInput.dispatch("cancel");
        await assert.rejects(secondPendingPick, /ZIP import was cancelled/);
        assert.equal(secondInput.removed, true);
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
    }
}

// =============================================================================
// 3. BrowserDownload delayed Blob URL revocation
// =============================================================================
{
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const scheduled = [];
    const revoked = [];
    URL.createObjectURL = () => "blob:download-test";
    URL.revokeObjectURL = (url) => revoked.push(url);
    globalThis.window = {
        setTimeout(fn, delay) {
            scheduled.push({ fn, delay });
            return scheduled.length;
        },
    };
    globalThis.document = {
        createElement: () => ({ style: {}, click() {}, remove() {} }),
        body: { appendChild() {} },
    };
    try {
        downloadModule.downloadBrowserFile(new Blob(["abc"]), "export.zip");
        assert.equal(scheduled.length, 1);
        assert.ok(scheduled[0].delay >= 10_000, `Expected delayed Blob URL revocation, got ${scheduled[0].delay}ms.`);
        assert.equal(revoked.length, 0);
        scheduled[0].fn();
        assert.deepEqual(revoked, ["blob:download-test"]);
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
    }
}

// =============================================================================
// 4. Shared UI lifecycle helpers: bindModalDialogLifecycle, disposePopupMenu, openBrowserColorPicker, ProjectImportDialog
// =============================================================================
{
    const originalLaya = globalThis.Laya;
    const originalFgui = globalThis.fgui;
    const originalDocument = globalThis.document;

    const hiddenPopups = [];
    const events = [];

    class LifecycleWindow {
        constructor(name = "") {
            this.name = name;
            this.modal = false;
            this.contentPane = null;
            this.listeners = new Map();
            this._disposed = false;
            this.disposeCount = 0;
            this.shown = false;
        }
        get isDisposed() { return this._disposed; }
        on(type, owner, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push({ owner, fn });
        }
        emit(type) {
            for (const entry of [...(this.listeners.get(type) || [])]) entry.fn.call(entry.owner);
        }
        show() { this.shown = true; }
        centerOn() {}
        hide() {
            // Matches fairygui.js closeButton behavior: hides and emits UNDISPLAY without calling dispose().
            this.shown = false;
            this.emit("undisplay");
        }
        dispose() {
            this.disposeCount += 1;
            // Matches fairygui.js GObject.dispose(): removeFromParent() fires UNDISPLAY BEFORE _displayObject = null.
            this.emit("undisplay");
            this._disposed = true;
        }
    }

    globalThis.Laya = {
        Event: { UNDISPLAY: "undisplay" },
        Text: { ELLIPSIS: "ellipsis" },
    };
    globalThis.fgui = {
        AutoSizeType: { None: 0, Both: 1, Height: 2, Shrink: 3, Ellipsis: 4 },
        Window: LifecycleWindow,
        GRoot: {
            inst: {
                hidePopup(pane) {
                    hiddenPopups.push(pane);
                    events.push("hidePopup");
                },
            },
        },
        GTextField: class {
            constructor() {
                this.name = "";
                this.width = 0;
                this.height = 0;
                this.autoSize = 1; // AutoSizeType.Both (matches fairygui.js default)
                this.singleLine = false;
                this.tooltips = "";
                this._text = "";
                this.displayObject = {};
            }
            setXY() {}
            setSize(w, h) {
                this.width = w;
                this.height = h;
            }
            get asTextField() { return this; }
            get text() { return this._text; }
            set text(value) {
                this._text = value;
                if (this.autoSize === 1) {
                    this.width = String(value).length * 8;
                }
            }
        },
        UIPackage: {
            createObject() {
                const map = new Map();
                const node = {
                    name: "",
                    title: "",
                    text: "",
                    visible: true,
                    selected: false,
                    touchable: true,
                    grayed: false,
                    editable: false,
                    color: "",
                    tooltips: "",
                    width: 0,
                    height: 0,
                    autoSize: 0,
                    displayObject: {},
                    get asCom() { return this; },
                    get asButton() { return this; },
                    get asLabel() { return this; },
                    get asTextField() { return this; },
                    get asTextInput() { return this; },
                    setXY() {},
                    setSize(w, h) { this.width = w; this.height = h; },
                    addChild(c) { if (c?.name) map.set(c.name, c); },
                    onClick(owner, fn) { this._click = { owner, fn }; },
                    getChild(k) {
                        if (!map.has(k)) map.set(k, globalThis.fgui.UIPackage.createObject());
                        return map.get(k);
                    },
                };
                return node;
            },
        },
    };

    try {
        // 4A: bindModalDialogLifecycle titlebar X (hide -> UNDISPLAY) disposes window and runs cleanup once.
        let activeDialog = null;
        let cleanupCount = 0;
        const win1 = new LifecycleWindow("dlg1");
        activeDialog = win1;
        const lc1 = formControlsModule.bindModalDialogLifecycle(win1, {
            eventOwner: {},
            getActiveDialog: () => activeDialog,
            setActiveDialog: (d) => { activeDialog = d; },
            onDispose: () => { cleanupCount += 1; },
        });
        win1.hide(); // simulates titlebar X
        assert.equal(activeDialog, null);
        assert.equal(cleanupCount, 1);
        assert.equal(lc1.isDisposed(), true);
        await Promise.resolve(); // flush microtask
        assert.equal(win1.isDisposed, true, "Titlebar X hide() must dispose the Window via microtask.");
        assert.equal(win1.disposeCount, 1);

        // 4B: External win.dispose() triggers UNDISPLAY mid-dispose; must NOT re-entrantly double-dispose!
        let cleanupCount2 = 0;
        const win2 = new LifecycleWindow("dlg2");
        activeDialog = win2;
        formControlsModule.bindModalDialogLifecycle(win2, {
            eventOwner: {},
            getActiveDialog: () => activeDialog,
            setActiveDialog: (d) => { activeDialog = d; },
            onDispose: () => { cleanupCount2 += 1; },
        });
        win2.dispose();
        await Promise.resolve();
        assert.equal(activeDialog, null);
        assert.equal(cleanupCount2, 1);
        assert.equal(win2.disposeCount, 1, "External dispose() must not trigger a re-entrant second dispose().");

        // 4C: disposePopupMenu hides popup BEFORE calling dispose().
        const pane = { id: "menuPane" };
        const fakeMenu = {
            contentPane: pane,
            dispose() { events.push("disposeMenu"); },
        };
        formControlsModule.disposePopupMenu(fakeMenu);
        assert.deepEqual(hiddenPopups, [pane]);
        assert.deepEqual(events, ["hidePopup", "disposeMenu"]);

        // 4D: openBrowserColorPicker cleans up DOM + listeners on cancel (zero leak).
        const createdPickers = [];
        globalThis.document = {
            createElement() {
                const listeners = new Map();
                const el = {
                    type: "",
                    value: "",
                    style: {},
                    attrs: {},
                    removed: false,
                    setAttribute(k, v) { this.attrs[k] = v; },
                    addEventListener(type, fn) {
                        if (!listeners.has(type)) listeners.set(type, new Set());
                        listeners.get(type).add(fn);
                    },
                    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
                    listenerCount(type) { return listeners.get(type)?.size ?? 0; },
                    dispatch(type) { for (const fn of [...(listeners.get(type) || [])]) fn(); },
                    remove() { this.removed = true; },
                    click() {},
                };
                createdPickers.push(el);
                return el;
            },
            body: { appendChild() {} },
        };
        let pickedColor = "";
        let closeCalls = 0;
        formControlsModule.openBrowserColorPicker({
            initialColor: "#112233",
            ariaLabel: "Test color",
            onInput: (color) => { pickedColor = color; },
            onClose: () => { closeCalls += 1; },
        });
        const pickerEl = createdPickers[0];
        pickerEl.value = "#445566";
        pickerEl.dispatch("input");
        assert.equal(pickedColor, "#445566");
        pickerEl.dispatch("cancel");
        assert.equal(pickerEl.removed, true, "Cancelled color picker must remove its <input> from document.body.");
        assert.equal(pickerEl.listenerCount("input"), 0);
        assert.equal(pickerEl.listenerCount("change"), 0);
        assert.equal(pickerEl.listenerCount("cancel"), 0);
        assert.equal(closeCalls, 1);

        // 4D-2: openBrowserColorPicker anchors <input type="color"> at the clicked control's viewport rect (never offscreen top-left).
        globalThis.Laya = {
            ...globalThis.Laya,
            stage: {
                ...(globalThis.Laya?.stage || {}),
                width: 1440,
                height: 900,
                mouseX: 700,
                mouseY: 450,
            },
        };
        globalThis.document.querySelector = (selector) => (
            selector === "canvas"
                ? { getBoundingClientRect: () => ({ left: 20, top: 40, width: 1440, height: 900 }) }
                : null
        );
        const cleanupAnchoredPicker = formControlsModule.openBrowserColorPicker({
            initialColor: "#abcdef",
            ariaLabel: "Anchored color",
            anchor: {
                isDisposed: false,
                width: 34,
                height: 20,
                localToGlobal: (x, y) => ({ x: 400 + x, y: 200 + y }),
            },
            onInput: () => {},
        });
        const anchoredEl = createdPickers[1];
        assert.equal(anchoredEl.style.left, "420px", "Color picker must align horizontally with anchor control.");
        assert.equal(anchoredEl.style.top, "240px", "Color picker must align vertically with anchor control.");
        assert.equal(anchoredEl.style.width, "34px");
        assert.equal(anchoredEl.style.height, "20px");
        assert.equal(anchoredEl.style.opacity, "0");
        assert.equal(anchoredEl.style.pointerEvents, "none");
        cleanupAnchoredPicker();
        assert.equal(anchoredEl.removed, true);

        // 4E: ProjectImportDialog opens a true modal fgui.Window and ignores late pick() errors after close().
        let rejectPick;
        const pickPromise = new Promise((_resolve, reject) => { rejectPick = reject; });
        const importErrors = [];
        const mainViewChildren = [];
        const mainView = {
            addChild(c) { mainViewChildren.push(c); },
        };
        const importDialog = new importDialogModule.ProjectImportDialog(mainView, {
            applyImport: async () => true,
            onError: (label, err) => importErrors.push({ label, err }),
            pickDirectory: () => pickPromise,
            pickZip: () => pickPromise,
            setDebugAttribute() {},
            setStatus() {},
            showWorkspace() {},
        });
        importDialog.show();
        assert.equal(mainViewChildren.length, 0, "ProjectImportDialog must mount via modal fgui.Window, not raw mainView child.");
        assert.equal(importDialog.window.modal, true);
        assert.equal(importDialog.window.shown, true);
        importDialog.pickDirectory();
        importDialog.close();
        rejectPick(new Error("late cancel after dialog close"));
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(importErrors.length, 0, "Stale pick() rejection after close() must not fire callbacks.onError.");

        // 4F: setOverflowText locks AutoSizeType.Both -> None BEFORE writing .text so fixed width never expands.
        const fixedField = new globalThis.fgui.GTextField();
        fixedField.setSize(396, 18);
        const longError = "选择失败：Failed to execute 'showDirectoryPicker' on 'Window': The user aborted a request.";
        formControlsModule.setOverflowText(fixedField, longError);
        assert.equal(fixedField.autoSize, globalThis.fgui.AutoSizeType.None);
        assert.equal(fixedField.width, 396, "setOverflowText must keep fixed width instead of letting AutoSizeType.Both overflow the dialog.");
        assert.equal(fixedField.displayObject.overflow, "ellipsis");
        assert.equal(fixedField.tooltips, longError);

        // 4G: ProjectImportDialog handles AbortError & ZIP cancel gracefully with Chinese guidance + compat directory button,
        // while still routing genuine validation errors to callbacks.onError.
        const dialogStatuses = [];
        const dialogErrors = [];
        let compatPickCalls = 0;
        const abortError = new Error("Failed to execute 'showDirectoryPicker' on 'Window': The user aborted a request.");
        abortError.name = "AbortError";
        const dialog2 = new importDialogModule.ProjectImportDialog(mainView, {
            applyImport: async () => true,
            onError: (label, err) => dialogErrors.push({ label, err }),
            pickDirectory: async () => { throw abortError; },
            pickDirectoryCompat: async () => {
                compatPickCalls += 1;
                throw new Error("Imported files do not contain a .fairy project file.");
            },
            pickZip: async () => { throw new Error("ZIP import was cancelled."); },
            setDebugAttribute() {},
            setStatus: (msg) => dialogStatuses.push(msg),
            showWorkspace() {},
        });
        dialog2.show();
        const preview0 = dialog2.dialogContent.getChild("projectImportPreview0");
        const preview2 = dialog2.dialogContent.getChild("projectImportPreview2");
        const compatBtn = dialog2.dialogContent.getChild("projectImportCompatDir");
        assert.equal(compatBtn.title, "兼容目录", "ProjectImportDialog must expose compat directory fallback button.");
        assert.equal(preview0.autoSize, globalThis.fgui.AutoSizeType.None);
        assert.equal(preview0.width, 396);

        dialog2.pickDirectory();
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(dialogErrors.length, 0, "Directory picker AbortError must not report a fatal console error.");
        assert.match(preview0.text, /已取消文件夹选择/);
        assert.match(preview2.text, /兼容目录/);
        assert.equal(preview0.width, 396, "Long guidance text must stay clamped within 396px.");

        dialog2.pickZip();
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(dialogErrors.length, 0, "ZIP picker cancel must not report a fatal console error.");
        assert.match(preview0.text, /已取消 ZIP 选择/);

        dialog2.pickDirectoryCompat();
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(compatPickCalls, 1);
        assert.equal(dialogErrors.length, 1, "Genuine import failures must still report through callbacks.onError.");
        assert.match(preview0.text, /选择失败：Imported files do not contain a \.fairy project file\./);
        assert.equal(preview0.width, 396, "Long failure text must stay clamped within 396px.");
        dialog2.close();
    } finally {
        globalThis.Laya = originalLaya;
        globalThis.fgui = originalFgui;
        globalThis.document = originalDocument;
    }
}

console.log(JSON.stringify({
    ok: true,
    verified: [
        "plugin host enforces HTTPS (localhost exception), same-origin entry, streaming byte limits, and disables plugin on reload",
        "plugin host enforces ui.panel permission, hardens worker sandbox, and never wipes localStorage on dispose-during-activation",
        "folder import propagates validation errors without fallback, skips .git/.objs/broken entries, enforces limits, avoids focus-timer false cancels on modern inputs, and supports compat directory fallback",
        "browser download delays Blob URL revocation",
        "bindModalDialogLifecycle disposes windows on titlebar hide without re-entrant double dispose",
        "disposePopupMenu hides popup before dispose",
        "openBrowserColorPicker removes DOM element and listeners on cancel",
        "setOverflowText locks fixed width before assigning text so long messages ellipsize cleanly",
        "ProjectImportDialog uses modal fgui.Window, exposes compat directory fallback, handles picker cancel cleanly, and suppresses stale pick rejections after close",
    ],
}));
