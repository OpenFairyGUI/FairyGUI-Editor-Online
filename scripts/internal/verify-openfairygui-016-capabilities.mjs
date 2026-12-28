import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import { resolveAuthoringProjectPath } from "../project-boundary.mjs";
import { MemoryBrowserStorage } from "../browser-storage-fixture.mjs";
import { readFguiObjectGlobalBounds } from "@openfairygui/preview-kit";
import * as browserBackend from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const projectPath = resolveAuthoringProjectPath(process.argv[2]);
const projectDir = path.dirname(projectPath);
const fairyFileName = path.basename(projectPath);

const [
    controllerTx,
    transitionTx,
    displayListTx,
    resourceTx,
    retargetTx,
    projectSettingsTx,
    saveVerifier,
] = await Promise.all([
    importTypeScriptModule("src/editor/commands/ControllerTransactions.ts"),
    importTypeScriptModule("src/editor/commands/TransitionTransactions.ts"),
    importTypeScriptModule("src/editor/commands/DisplayListTransactions.ts"),
    importTypeScriptModule("src/editor/commands/ResourceTransactions.ts"),
    importTypeScriptModule("src/editor/commands/ResourceRetargetTransactions.ts"),
    importTypeScriptModule("src/editor/commands/ProjectSettingsTransactions.ts"),
    importTypeScriptModule("src/editor/services/BrowserSaveTargetVerifier.ts"),
]);

function createBackendFs(storage) {
    return browserBackend.createBackendStorageFileSystem(storage);
}

function createInMemoryPublishFs() {
    const files = new Map();
    const dirs = new Set([""]);
    const normalize = (raw) => raw.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+/, "").replace(/\/+$/, "");
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const fs = {
        join: (...parts) => normalize(parts.filter(Boolean).join("/")),
        dirname: (p) => {
            const n = normalize(p);
            const idx = n.lastIndexOf("/");
            return idx > 0 ? n.slice(0, idx) : "";
        },
        async mkdir(dirPath) {
            const n = normalize(dirPath);
            if (!n) return;
            let current = "";
            for (const segment of n.split("/")) {
                current = current ? `${current}/${segment}` : segment;
                dirs.add(current);
            }
        },
        async writeFileRaw(filePath, data) {
            const n = normalize(filePath);
            const idx = n.lastIndexOf("/");
            if (idx > 0) await fs.mkdir(n.slice(0, idx));
            files.set(n, data.slice());
        },
        async writeFile(filePath, content) {
            await fs.writeFileRaw(filePath, encoder.encode(content));
        },
        async readFileRaw(filePath) {
            const data = files.get(normalize(filePath));
            if (!data) throw new Error(`File not found: ${filePath}`);
            return data.slice();
        },
        async readFile(filePath) {
            return decoder.decode(await fs.readFileRaw(filePath));
        },
        async deleteFile(filePath) {
            files.delete(normalize(filePath));
        },
        async exists(targetPath) {
            const n = normalize(targetPath);
            return files.has(n) || dirs.has(n);
        },
        async readdir(dirPath) {
            const n = normalize(dirPath);
            const prefix = n ? `${n}/` : "";
            const entries = new Set();
            for (const key of files.keys()) {
                if (key.startsWith(prefix)) entries.add(key.slice(prefix.length).split("/")[0]);
            }
            for (const dir of dirs) {
                if (dir && dir.startsWith(prefix)) entries.add(dir.slice(prefix.length).split("/")[0]);
            }
            return [...entries];
        },
    };
    return { fs, files };
}

// 1x1 valid PNG
const TINY_PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
    0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
    0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal JPEG header bytes for extension mismatch rejection check
const TINY_JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

// ---------------------------------------------------------------------------
// 1. Contract & Schema version checks (0.16.0 -> Schema 23, Contract 6.0.0)
// ---------------------------------------------------------------------------
assert.equal(browserBackend.BACKEND_CONTRACT_VERSION, "6.0.0");
assert.equal(browserBackend.BACKEND_CAPABILITY_SCHEMA_VERSION, 23);

// ---------------------------------------------------------------------------
// 2. #224 + #220 on REAL FairyGUI-layabox-demo.fairy via openSession()
// ---------------------------------------------------------------------------
{
    const storage = new MemoryBrowserStorage();
    storage.importDirectory(projectDir);
    const fileSystem = createBackendFs(storage);
    const runtime = new browserBackend.BackendRuntime({ fileSystem });
    const hostController = browserBackend.createBackendHostController(runtime);
    assert.equal(typeof hostController.revertComponent, "function");
    assert.equal(typeof hostController.saveComponents, "function");

    const opened = await runtime.openSession({ projectPath: fairyFileName });
    assert.equal(opened.ok, true, `openSession failed: ${opened.error?.message}`);
    assert.equal(opened.data.uamFidelity, "full");
    const sessionId = opened.data.sessionId;
    const state0 = runtime.readSessionState({ sessionId });
    assert.equal(state0.ok, true);

    const editableComps = [];
    for (const pkg of state0.data.project.packages) {
        for (const res of pkg.resources) {
            if (res.kind === "component" && res.component?.displayList?.length > 0) {
                editableComps.push({ pkg, res, node: res.component.displayList[0] });
            }
            if (editableComps.length >= 3) break;
        }
        if (editableComps.length >= 3) break;
    }
    assert.equal(editableComps.length, 3, "Need at least 3 editable components in demo project.");
    const [compA, compB, compC] = editableComps;
    const origAx = compA.node.position.x;
    const origBx = compB.node.position.x;

    // Edit CompA and CompB in the same openSession()
    const txA = await runtime.applyTransaction({
        sessionId,
        expectedRevision: opened.data.revision,
        operations: [{
            opId: "edit-a",
            kind: "setDisplayNodeProps",
            selector: { packageId: compA.pkg.id, componentResourceId: compA.res.id, displayNodeId: compA.node.id },
            props: { position: { x: origAx + 17, y: compA.node.position.y } },
        }],
    });
    assert.equal(txA.ok, true);

    const txB = await runtime.applyTransaction({
        sessionId,
        expectedRevision: txA.data.revision,
        operations: [{
            opId: "edit-b",
            kind: "setDisplayNodeProps",
            selector: { packageId: compB.pkg.id, componentResourceId: compB.res.id, displayNodeId: compB.node.id },
            props: { position: { x: origBx + 23, y: compB.node.position.y } },
        }],
    });
    assert.equal(txB.ok, true);

    // #224: dirty summary must list EXACTLY 2 components (zero false-positive untouched drift)
    const dirtyBoth = hostController.getSessionDirtySummary({ sessionId });
    assert.equal(dirtyBoth.ok, true);
    assert.equal(dirtyBoth.data.dirty, true);
    assert.equal(dirtyBoth.data.changedResources.length, 2, "openSession dirty summary must have zero drift.");

    // Untouched CompC must be a true no-op on saveComponents and revertComponent
    const noopSaveC = await hostController.saveComponents({
        sessionId,
        expectedRevision: txB.data.revision,
        selectors: [{ packageId: compC.pkg.id, componentResourceId: compC.res.id }],
    });
    assert.equal(noopSaveC.ok, true);
    assert.equal(noopSaveC.data.savedSelectors.length, 0);
    assert.equal(noopSaveC.data.writtenPaths.length, 0);

    const noopRevertC = await hostController.revertComponent({
        sessionId,
        expectedRevision: txB.data.revision,
        selector: { packageId: compC.pkg.id, componentResourceId: compC.res.id },
    });
    assert.equal(noopRevertC.ok, true);
    assert.equal(noopRevertC.data.revision, txB.data.revision, "Reverting untouched component must be no-op.");

    // #220: Scoped save ONLY CompA -> CompB remains dirty
    const savedA = await hostController.saveComponents({
        sessionId,
        expectedRevision: txB.data.revision,
        selectors: [{ packageId: compA.pkg.id, componentResourceId: compA.res.id }],
    });
    assert.equal(savedA.ok, true, `saveComponents(CompA) failed: ${savedA.error?.message}`);
    assert.equal(savedA.data.dirty, true);
    assert.equal(savedA.data.savedSelectors.length, 1);
    assert.equal(savedA.data.writtenPaths.length, 1);

    const dirtyAfterSaveA = hostController.getSessionDirtySummary({ sessionId });
    assert.equal(dirtyAfterSaveA.ok, true);
    assert.equal(dirtyAfterSaveA.data.changedResources.length, 1);
    assert.equal(dirtyAfterSaveA.data.changedResources[0].resourceId, compB.res.id);

    // #220: Component-scoped revert ONLY CompB -> dirty clears to false!
    const revertedB = await hostController.revertComponent({
        sessionId,
        expectedRevision: savedA.data.revision,
        selector: { packageId: compB.pkg.id, componentResourceId: compB.res.id },
    });
    assert.equal(revertedB.ok, true, `revertComponent(CompB) failed: ${revertedB.error?.message}`);
    assert.equal(revertedB.data.dirty, false, "Reverting the last dirty component must clear session.dirty.");

    const dirtyAfterRevertB = hostController.getSessionDirtySummary({ sessionId });
    assert.equal(dirtyAfterRevertB.ok, true);
    assert.equal(dirtyAfterRevertB.data.dirty, false);
    assert.equal(dirtyAfterRevertB.data.changedResources.length, 0);

    // Reload from storage: CompA has saved edit, CompB has original value
    const reader = new browserBackend.ProjectReader(fileSystem);
    const reloadedDoc = await reader.read(fairyFileName, { includeBinaryData: true, hydrateResourceBytes: true });
    const reloadedProject = browserBackend.liftDocumentToUamProject(reloadedDoc);
    const reloadedCompA = reloadedProject.packages.find((p) => p.id === compA.pkg.id)
        .resources.find((r) => r.id === compA.res.id);
    const reloadedCompB = reloadedProject.packages.find((p) => p.id === compB.pkg.id)
        .resources.find((r) => r.id === compB.res.id);
    assert.equal(reloadedCompA.component.displayList[0].position.x, origAx + 17);
    assert.equal(reloadedCompB.component.displayList[0].position.x, origBx);

    await hostController.dispose();
}

// ---------------------------------------------------------------------------
// 3. #221 & #222 & #223 on a live in-memory multi-package workspace
// ---------------------------------------------------------------------------
{
    const baseProject = {
        id: "proj_016",
        projectType: 7, // LayaBox
        version: "3.0",
        branches: ["en"],
        settings: {
            publish: {
                path: "",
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
                    codePath: "D:/should-be-ignored-host-path",
                    codeType: "",
                    classNamePrefix: "UI_",
                    memberNamePrefix: "m_",
                    ignoreNoname: false,
                    getMemberByName: false,
                    packageName: "",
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
            common: {},
            adaptation: {},
            customProperties: {},
            i18n: {},
        },
        packages: [
            {
                id: "pkg1",
                name: "MainPkg",
                description: "",
                branchNames: ["en"],
                folders: [
                    { branch: "", path: "/dirA/", favorite: false, atlas: "" },
                    { branch: "", path: "/dirA/sub/", favorite: false, atlas: "" },
                    { branch: "", path: "/targetDir/", favorite: false, atlas: "" },
                ],
                compressPNG: null,
                jpegQuality: null,
                publish: {
                    name: "MainPkg",
                    path: "",
                    branchPath: "",
                    packageCount: 1,
                    genCode: true,
                    codePath: "",
                    useGlobalAtlasSettings: true,
                    maxAtlasSize: 2048,
                    sizeOption: "pot",
                    forceSquare: false,
                    allowRotation: false,
                    paging: true,
                    extractAlpha: false,
                    excludedResourceIds: [],
                },
                resources: [
                    {
                        kind: "image",
                        id: "img1",
                        name: "icon",
                        fileName: "icon.png",
                        path: "/dirA/sub/",
                        exported: false,
                        favorite: false,
                        branch: "",
                        branchItemIds: [""],
                        dimensions: { width: 1, height: 1 },
                        sourceBytes: TINY_PNG.slice(),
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
                    {
                        kind: "image",
                        id: "img2",
                        name: "icon2",
                        fileName: "icon2.png",
                        path: "/",
                        exported: false,
                        favorite: false,
                        branch: "",
                        branchItemIds: [""],
                        dimensions: { width: 1, height: 1 },
                        sourceBytes: TINY_PNG.slice(),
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
                    {
                        kind: "image",
                        id: "img_en_png",
                        name: "icon_en_alt",
                        fileName: "icon_en_alt.png",
                        path: "/",
                        exported: false,
                        favorite: false,
                        branch: "en",
                        branchItemIds: [],
                        dimensions: { width: 1, height: 1 },
                        sourceBytes: TINY_PNG.slice(),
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
                    {
                        kind: "image",
                        id: "img_en_jpg",
                        name: "icon_en_jpg",
                        fileName: "icon_en_jpg.jpg",
                        path: "/",
                        exported: false,
                        favorite: false,
                        branch: "en",
                        branchItemIds: [],
                        dimensions: { width: 1, height: 1 },
                        sourceBytes: TINY_JPG.slice(),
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
                    {
                        kind: "font",
                        id: "fnt1",
                        name: "numfont",
                        fileName: "numfont.fnt",
                        path: "/",
                        exported: false,
                        favorite: false,
                        branch: "",
                        branchItemIds: [""],
                        sourceBytes: new TextEncoder().encode(
                            "info creator=UIBuilder size=12 resizable=true colored=false\n"
                            + "common lineHeight=12\n"
                            + "char id=48 img=img2 xoffset=0 yoffset=0 xadvance=10\n",
                        ),
                        font: {
                            textureId: "",
                            renderMode: "",
                            samplePointSize: 0,
                            ttf: false,
                            tint: false,
                            autoScale: true,
                            hasChannel: false,
                            fontSize: 12,
                            xAdvance: 10,
                            lineHeight: 12,
                        },
                    },
                    {
                        kind: "component",
                        id: "comp1",
                        name: "MainView",
                        path: "/",
                        exported: true,
                        favorite: false,
                        branch: "",
                        branchItemIds: [""],
                        component: {
                            size: { width: 400, height: 300 },
                            properties: {
                                minSize: { width: 0, height: 0 },
                                maxSize: { width: 0, height: 0 },
                                pivot: { x: 0, y: 0 },
                                pivotAsAnchor: false,
                                overflow: 0,
                                margin: { top: 0, bottom: 0, left: 0, right: 0 },
                                clipSoftness: { x: 0, y: 0 },
                                hitTest: "",
                                mask: "",
                                reversedMask: false,
                                scrollType: 1,
                                scrollBarDisplay: 0,
                                scrollBarFlags: 0,
                                scrollBarMargin: { top: 0, bottom: 0, left: 0, right: 0 },
                                vtScrollBarRes: "",
                                hzScrollBarRes: "",
                                headerRes: "",
                                footerRes: "",
                                bgColor: "",
                                bgColorEnabled: false,
                                designImageAlpha: 50,
                                designImageLayer: 0,
                                designImageOffset: { x: 0, y: 0 },
                                designImage: "",
                                designImageForTest: false,
                                pageController: "c1",
                                showSound: "",
                                hideSound: "",
                                idNum: 0,
                                initName: "",
                                remark: "",
                                customExtensionId: "",
                                extensionType: "",
                                opaque: true,
                                buttonMode: 0,
                                sound: "",
                                soundVolumeScale: 1,
                                downEffect: 0,
                                downEffectValue: 0.8,
                                dropdown: "",
                                promptText: "",
                                selectionController: "",
                                titleType: 0,
                                reverse: false,
                                wholeNumbers: false,
                                changeOnClick: true,
                                fixedGripSize: false,
                                autoClearItems: false,
                                customProperties: [],
                            },
                            controllers: [
                                {
                                    name: "c1",
                                    selectedIndex: 0,
                                    autoRadioGroupDepth: false,
                                    alias: "",
                                    exported: false,
                                    homePageType: "default",
                                    homePage: "",
                                    pages: [
                                        { id: "0", name: "p0", remark: "" },
                                        { id: "1", name: "p1", remark: "" },
                                    ],
                                    actions: [
                                        {
                                            actionType: 0,
                                            fromPage: ["0"],
                                            toPage: ["1"],
                                            transitionName: "t0",
                                            playTimes: 1,
                                            delay: 0,
                                            stopOnExit: false,
                                        },
                                    ],
                                },
                            ],
                            transitions: [
                                {
                                    name: "t0",
                                    autoPlay: false,
                                    autoPlayTimes: 1,
                                    autoPlayDelay: 0,
                                    options: 0,
                                    fps: 24,
                                    items: [],
                                },
                            ],
                            displayList: [
                                {
                                    kind: "list",
                                    id: "n_list",
                                    name: "myList",
                                    position: { x: 0, y: 0 },
                                    size: { width: 200, height: 150 },
                                    pivot: { x: 0, y: 0 },
                                    pivotAsAnchor: false,
                                    locked: false,
                                    aspect: false,
                                    minSize: { width: 0, height: 0 },
                                    maxSize: { width: 0, height: 0 },
                                    scale: { x: 1, y: 1 },
                                    skew: { x: 0, y: 0 },
                                    visible: true,
                                    touchable: true,
                                    grayed: false,
                                    alpha: 1,
                                    rotation: 0,
                                    tooltips: "",
                                    blendMode: "normal",
                                    filter: "",
                                    filterData: "",
                                    customData: "",
                                    relations: [],
                                    gears: [
                                        {
                                            kind: "display",
                                            controllerName: "c1",
                                            pages: ["0"],
                                            condition: 0,
                                        },
                                    ],
                                    layout: 0,
                                    overflow: 2,
                                    margin: { top: 0, bottom: 0, left: 0, right: 0 },
                                    clipSoftness: { x: 0, y: 0 },
                                    lineGap: 0,
                                    columnGap: 0,
                                    lineCount: 0,
                                    columnCount: 0,
                                    align: 0,
                                    verticalAlign: 0,
                                    selectionMode: 0,
                                    defaultItem: "",
                                    autoClearItems: true,
                                    listItems: [
                                        { title: "Root", icon: "", url: "", name: "", selectedTitle: "", selectedIcon: "", level: 0, isFolder: null, controllers: null },
                                        { title: "Child", icon: "", url: "", name: "", selectedTitle: "", selectedIcon: "", level: 0, isFolder: null, controllers: null },
                                    ],
                                    scroll: null,
                                },
                                {
                                    kind: "image",
                                    id: "n_img_a",
                                    name: "imgA",
                                    position: { x: 10, y: 10 },
                                    size: { width: 16, height: 16 },
                                    pivot: { x: 0, y: 0 },
                                    pivotAsAnchor: false,
                                    locked: false,
                                    aspect: false,
                                    minSize: { width: 0, height: 0 },
                                    maxSize: { width: 0, height: 0 },
                                    scale: { x: 1, y: 1 },
                                    skew: { x: 0, y: 0 },
                                    visible: true,
                                    touchable: true,
                                    grayed: false,
                                    alpha: 1,
                                    rotation: 0,
                                    tooltips: "",
                                    blendMode: "normal",
                                    filter: "",
                                    filterData: "",
                                    customData: "",
                                    relations: [],
                                    gears: [],
                                    resource: { resourceId: "img2" },
                                    flip: 0,
                                    color: "#FFFFFF",
                                    fillMethod: 0,
                                    fillOrigin: 0,
                                    fillClockwise: true,
                                    fillAmount: 1,
                                },
                                {
                                    kind: "image",
                                    id: "n_img_b",
                                    name: "imgB",
                                    position: { x: 30, y: 10 },
                                    size: { width: 16, height: 16 },
                                    pivot: { x: 0, y: 0 },
                                    pivotAsAnchor: false,
                                    locked: false,
                                    aspect: false,
                                    minSize: { width: 0, height: 0 },
                                    maxSize: { width: 0, height: 0 },
                                    scale: { x: 1, y: 1 },
                                    skew: { x: 0, y: 0 },
                                    visible: true,
                                    touchable: true,
                                    grayed: false,
                                    alpha: 1,
                                    rotation: 0,
                                    tooltips: "",
                                    blendMode: "normal",
                                    filter: "",
                                    filterData: "",
                                    customData: "",
                                    relations: [],
                                    gears: [],
                                    resource: { resourceId: "img2" },
                                    flip: 0,
                                    color: "#FFFFFF",
                                    fillMethod: 0,
                                    fillOrigin: 0,
                                    fillClockwise: true,
                                    fillAmount: 1,
                                },
                            ],
                        },
                    },
                ],
            },
            {
                id: "pkg2",
                name: "SharedPkg",
                description: "",
                branchNames: [],
                folders: [],
                compressPNG: null,
                jpegQuality: null,
                publish: {
                    name: "SharedPkg",
                    path: "",
                    branchPath: "",
                    packageCount: 1,
                    genCode: true,
                    codePath: "",
                    useGlobalAtlasSettings: true,
                    maxAtlasSize: 2048,
                    sizeOption: "pot",
                    forceSquare: false,
                    allowRotation: false,
                    paging: true,
                    extractAlpha: false,
                    excludedResourceIds: [],
                },
                resources: [
                    {
                        kind: "image",
                        id: "shared_img",
                        name: "shared",
                        fileName: "shared.png",
                        path: "/",
                        exported: true,
                        favorite: false,
                        branch: "",
                        branchItemIds: [],
                        dimensions: { width: 1, height: 1 },
                        sourceBytes: TINY_PNG.slice(),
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
                ],
            },
        ],
    };

    const runtime = new browserBackend.BackendRuntime();
    const memHost = browserBackend.createBackendHostController(runtime);
    const opened = runtime.openProjectSession({ project: baseProject });
    assert.equal(opened.ok, true, `openProjectSession failed: ${opened.error?.message}`);
    const sessionId = opened.data.sessionId;
    let rev = opened.data.revision;

    const getProject = () => {
        const project = runtime.readSessionState({ sessionId }).data.project;
        const selectors = [];
        for (const pkg of project.packages) {
            for (const res of pkg.resources) {
                if (res.kind !== "component") selectors.push({ packageId: pkg.id, resourceId: res.id });
            }
        }
        if (selectors.length > 0) {
            const batch = memHost.readResourceBytesBatch({
                sessionId,
                expectedRevision: rev,
                selectors,
            });
            if (batch.ok && batch.data) {
                const byKey = new Map(
                    batch.data.items.map((item) => [`${item.selector.packageId}\0${item.selector.resourceId}`, item.sourceBytes]),
                );
                for (const pkg of project.packages) {
                    for (const res of pkg.resources) {
                        const bytes = byKey.get(`${pkg.id}\0${res.id}`);
                        if (bytes instanceof Uint8Array) res.sourceBytes = bytes;
                    }
                }
            }
        }
        return project;
    };
    const applyPrep = async (prep) => {
        assert.equal(prep.ok, true, `Preparation failed: ${prep.code} ${prep.message}`);
        const ops = prep.transaction.operations || [prep.transaction.operation];
        const res = await runtime.applyTransaction({ sessionId, expectedRevision: rev, operations: ops });
        assert.equal(res.ok, true, `Transaction failed: ${res.error?.code} ${res.error?.message}`);
        rev = res.data.revision;
        return res;
    };
    const undoPrep = async (prep) => {
        const ops = prep.transaction.inverseOperations || [prep.transaction.inverseOperation];
        const res = await runtime.applyTransaction({ sessionId, expectedRevision: rev, operations: ops });
        assert.equal(res.ok, true, `Undo transaction failed: ${res.error?.code} ${res.error?.message}`);
        rev = res.data.revision;
        return res;
    };

    // 3a. #221 renameController + cascade + undo
    const renameCtrlPrep = controllerTx.prepareRenameController(
        getProject(),
        { packageId: "pkg1", componentResourceId: "comp1" },
        "c1",
        "stateCtrl",
    );
    await applyPrep(renameCtrlPrep);
    let comp1 = getProject().packages[0].resources.find((r) => r.id === "comp1");
    assert.equal(comp1.component.controllers[0].name, "stateCtrl");
    assert.equal(comp1.component.properties.pageController, "stateCtrl");
    assert.equal(comp1.component.displayList[0].gears[0].controllerName, "stateCtrl");
    assert.ok(saveVerifier.createTransactionSaveTarget(getProject(), [renameCtrlPrep.transaction.operation]));
    await undoPrep(renameCtrlPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "comp1").component.controllers[0].name, "c1");

    // 3b. #221 renameTransition (native atomic op) + cascade + undo
    const renameTransPrep = transitionTx.prepareRenameTransition(
        getProject(),
        { packageId: "pkg1", componentResourceId: "comp1" },
        "t0",
        "introAnim",
    );
    assert.equal(renameTransPrep.ok, true);
    assert.equal(renameTransPrep.transaction.operation.kind, "renameTransition");
    await applyPrep(renameTransPrep);
    comp1 = getProject().packages[0].resources.find((r) => r.id === "comp1");
    assert.equal(comp1.component.transitions[0].name, "introAnim");
    assert.equal(comp1.component.controllers[0].actions[0].transitionName, "introAnim");
    await undoPrep(renameTransPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "comp1").component.transitions[0].name, "t0");

    // 3c. #221 setListTreeView (List -> Tree -> List + undo restoring listItems)
    const toTreePrep = displayListTx.prepareSetListTreeView(
        getProject(),
        { packageId: "pkg1", componentResourceId: "comp1", displayNodeId: "n_list" },
        true,
        { indent: 20, clickToExpand: 1 },
    );
    await applyPrep(toTreePrep);
    let listNode = getProject().packages[0].resources.find((r) => r.id === "comp1").component.displayList[0];
    assert.equal(listNode.kind, "tree");
    assert.equal(listNode.indent, 20);
    assert.equal(listNode.clickToExpand, 1);
    const toListPrep = displayListTx.prepareSetListTreeView(
        getProject(),
        { packageId: "pkg1", componentResourceId: "comp1", displayNodeId: "n_list" },
        false,
    );
    await applyPrep(toListPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "comp1").component.displayList[0].kind, "list");
    await undoPrep(toListPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "comp1").component.displayList[0].kind, "tree");
    await undoPrep(toTreePrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "comp1").component.displayList[0].kind, "list");

    // 3d. #221 Non-empty folder rename, move, and recursive delete + undo
    const renameDirPrep = resourceTx.prepareRenameResourceFolder(
        getProject(),
        { packageId: "pkg1", path: "/dirA/" },
        "dirB",
    );
    await applyPrep(renameDirPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "img1").path, "/dirB/sub/");
    const moveDirPrep = resourceTx.prepareMoveResourceFolder(
        getProject(),
        { packageId: "pkg1", path: "/dirB/" },
        "/targetDir/",
    );
    await applyPrep(moveDirPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "img1").path, "/targetDir/dirB/sub/");
    const subtree = resourceTx.inspectResourceFolderSubtree(
        getProject(),
        { packageId: "pkg1", path: "/targetDir/dirB/" },
    );
    assert.equal(subtree.isEmpty, false);
    assert.equal(subtree.folderCount, 1);
    assert.equal(subtree.resourceCount, 1);
    const removeDirPrep = resourceTx.prepareRemoveResourceFolder(
        getProject(),
        { packageId: "pkg1", path: "/targetDir/dirB/" },
        { recursive: true },
    );
    await applyPrep(removeDirPrep);
    assert.equal(getProject().packages[0].resources.some((r) => r.id === "img1"), false);
    await undoPrep(removeDirPrep);
    assert.equal(getProject().packages[0].resources.some((r) => r.id === "img1"), true);
    await undoPrep(moveDirPrep);
    await undoPrep(renameDirPrep);
    assert.equal(getProject().packages[0].resources.find((r) => r.id === "img1").path, "/dirA/sub/");

    // 3e. #221 Cross-package <image> display node attachment
    const attachCrossImg = await runtime.applyTransaction({
        sessionId,
        expectedRevision: rev,
        operations: [{
            opId: "attach-cross-pkg-img",
            kind: "attachDisplayNode",
            selector: { packageId: "pkg1", componentResourceId: "comp1" },
            atIndex: 3,
            node: {
                kind: "image",
                id: "n_cross",
                name: "crossImg",
                position: { x: 0, y: 0 },
                size: { width: 16, height: 16 },
                pivot: { x: 0, y: 0 },
                pivotAsAnchor: false,
                locked: false,
                aspect: false,
                minSize: { width: 0, height: 0 },
                maxSize: { width: 0, height: 0 },
                scale: { x: 1, y: 1 },
                skew: { x: 0, y: 0 },
                visible: true,
                touchable: true,
                grayed: false,
                alpha: 1,
                rotation: 0,
                tooltips: "",
                blendMode: "normal",
                filter: "",
                filterData: "",
                customData: "",
                relations: [],
                gears: [],
                group: "",
                resource: { packageId: "pkg2", resourceId: "shared_img" },
                flip: 0,
                color: "#FFFFFF",
                fillMethod: 0,
                fillOrigin: 0,
                fillClockwise: true,
                fillAmount: 1,
            },
        }],
    });
    assert.equal(attachCrossImg.ok, true, `Cross-package image attach failed: ${attachCrossImg.error?.message}`);
    rev = attachCrossImg.data.revision;

    // 3f. #222 Paginated queryResourceReferences (expectedRevision + cursor + stale_read)
    const page1 = runtime.queryResourceReferences({
        sessionId,
        selector: { packageId: "pkg1", resourceId: "img2" },
        expectedRevision: rev,
        limit: 1,
    });
    assert.equal(page1.ok, true);
    assert.equal(page1.data.totalMatched, 3, "img2 must have 2 image nodes + 1 .fnt glyph ref.");
    assert.equal(page1.data.references.length, 1);
    assert.equal(page1.data.truncated, true);
    assert.ok(page1.data.nextCursor);

    const drained = [...page1.data.references];
    let cursor = page1.data.nextCursor;
    while (cursor) {
        const next = runtime.queryResourceReferences({
            sessionId,
            selector: { packageId: "pkg1", resourceId: "img2" },
            expectedRevision: rev,
            cursor,
            limit: 1,
        });
        assert.equal(next.ok, true);
        drained.push(...next.data.references);
        cursor = next.data.nextCursor;
    }
    assert.equal(drained.length, 3);
    const glyphRef = drained.find((ref) => ref.kind === "bitmapFontGlyph");
    assert.ok(glyphRef, "Must find bitmapFontGlyph reference.");
    assert.equal(glyphRef.retargetable, true, "0.16.0 text .fnt glyph img= ref must be retargetable.");

    const staleQuery = runtime.queryResourceReferences({
        sessionId,
        selector: { packageId: "pkg1", resourceId: "img2" },
        expectedRevision: rev - 1,
        cursor: page1.data.nextCursor,
        limit: 1,
    });
    assert.equal(staleQuery.ok, false);
    assert.equal(staleQuery.error.code, "stale_read");

    // 3g. #222 Text .fnt glyph img= retargetResourceReferences + undo
    const retargetGlyphPrep = retargetTx.prepareRetargetResourceReferences(
        getProject(),
        { packageId: "pkg1", resourceId: "img2" },
        { packageId: "pkg1", resourceId: "img1" },
        {
            target: { packageId: "pkg1", resourceId: "img2" },
            references: drained,
            uninspectedBitmapFonts: [],
            totalMatched: drained.length,
            truncated: false,
        },
        { paths: [glyphRef.path] },
    );
    await applyPrep(retargetGlyphPrep);
    const fntAfter = new TextDecoder().decode(
        getProject().packages[0].resources.find((r) => r.id === "fnt1").sourceBytes,
    );
    assert.ok(fntAfter.includes("img=img1"), ".fnt glyph img= must be rewritten to img1.");
    await undoPrep(retargetGlyphPrep);
    const fntRestored = new TextDecoder().decode(
        getProject().packages[0].resources.find((r) => r.id === "fnt1").sourceBytes,
    );
    assert.ok(fntRestored.includes("img=img2"), ".fnt glyph img= undo must restore img2.");

    // 3h. #222 moveResourceToPackage (img1 unreferenced by .fnt now) + undo
    // First move img1 to pkg2/moved/
    const movePkgPrep = resourceTx.prepareMoveResourceToPackage(
        getProject(),
        { packageId: "pkg1", resourceId: "img1" },
        "pkg2",
        { toPath: "/moved/" },
    );
    await applyPrep(movePkgPrep);
    const movedImg = getProject().packages[1].resources.find((r) => r.id === "img1");
    assert.ok(movedImg, "img1 must exist in pkg2 after moveResourceToPackage.");
    assert.equal(movedImg.path, "/moved/");
    await undoPrep(movePkgPrep);
    assert.ok(getProject().packages[0].resources.find((r) => r.id === "img1"));
    assert.equal(getProject().packages[1].folders.some((f) => f.path === "/moved/"), false);

    // 3i. #222 setResourceBranchOverride (matching .png succeeds; mismatched .jpg rejected!)
    const badOverrideRes = await runtime.applyTransaction({
        sessionId,
        expectedRevision: rev,
        operations: [{
            opId: "bad-ext-override",
            kind: "setResourceBranchOverride",
            selector: { packageId: "pkg1", resourceId: "img1" },
            branch: "en",
            overrideResourceId: "img_en_jpg",
        }],
    });
    assert.equal(badOverrideRes.ok, false, "Mismatched extension (.jpg -> .png) branch override must fail closed.");

    const goodOverridePrep = resourceTx.prepareSetResourceBranchOverride(
        getProject(),
        { packageId: "pkg1", resourceId: "img1" },
        "en",
        "img_en_png",
    );
    await applyPrep(goodOverridePrep);
    assert.deepEqual(getProject().packages[0].resources.find((r) => r.id === "img1").branchItemIds, ["img_en_png"]);
    await undoPrep(goodOverridePrep);
    assert.deepEqual(getProject().packages[0].resources.find((r) => r.id === "img1").branchItemIds, [""]);

    // 3j. setProjectType + undo
    const setTypePrep = projectSettingsTx.prepareSetProjectType(getProject(), 0); // Unity
    await applyPrep(setTypePrep);
    assert.equal(getProject().projectType, 0);
    await undoPrep(setTypePrep);
    assert.equal(getProject().projectType, 7);

    await memHost.dispose();

    // 3k. #223 Controlled browser code generation in publishBrowser()
    const storage = new MemoryBrowserStorage();
    const backendFs = createBackendFs(storage);
    const codeRuntime = new browserBackend.BackendRuntime({ fileSystem: backendFs });
    const memOpened = codeRuntime.openProjectSession({
        project: baseProject,
        storage: { fileSystem: backendFs, fairyPath: "codegen-project.fairy" },
    });
    assert.equal(memOpened.ok, true);
    const mat = await codeRuntime.materializeSession({
        sessionId: memOpened.data.sessionId,
        expectedRevision: memOpened.data.revision,
        mode: "fullProject",
        reason: "workspace_bootstrap",
    });
    assert.equal(mat.ok, true, `materializeSession failed: ${mat.error?.message}`);
    await codeRuntime.closeSession({ sessionId: memOpened.data.sessionId });

    const reader = new browserBackend.ProjectReader(backendFs);
    const doc = await reader.read("codegen-project.fairy", { includeBinaryData: true, hydrateResourceBytes: true });

    // Default ('reject') must fail closed before writing output
    const rejectOut = createInMemoryPublishFs();
    const rejectRes = await browserBackend.publishBrowser({
        document: doc,
        sourceFileSystem: backendFs,
        outputFileSystem: rejectOut.fs,
        projectType: "layabox",
        output: "out",
    });
    assert.equal(rejectRes.success, false, "publishBrowser default must reject allowGenCode: true.");
    assert.equal(rejectOut.files.size, 0, "Rejected publish must write zero files.");

    // Path traversal in codeGeneration.output must fail closed
    const badCodeOut = createInMemoryPublishFs();
    const traversalRes = await browserBackend.publishBrowser({
        document: doc,
        sourceFileSystem: backendFs,
        outputFileSystem: createInMemoryPublishFs().fs,
        projectType: "layabox",
        output: "out",
        codeGeneration: { enabled: true, output: "../escape", outputFileSystem: badCodeOut.fs },
    });
    assert.equal(traversalRes.success, false, "Traversal codeGeneration.output must fail closed.");
    assert.equal(badCodeOut.files.size, 0);

    // Controlled enabled mode with isolated codeOutputFs
    // Note: Node environment lacks browser OffscreenCanvas for PNG atlas composition,
    // so run on a component-only package (no raster atlas needed) to verify real TS emitter output!
    const noAtlasProject = structuredClone(baseProject);
    noAtlasProject.packages = [noAtlasProject.packages[0]];
    noAtlasProject.packages[0].resources = [
        noAtlasProject.packages[0].resources.find((r) => r.id === "comp1"),
    ];
    noAtlasProject.packages[0].resources[0].component.displayList = [
        noAtlasProject.packages[0].resources[0].component.displayList[0],
    ];
    const noAtlasStorage = new MemoryBrowserStorage();
    const noAtlasFs = createBackendFs(noAtlasStorage);
    const noAtlasRt = new browserBackend.BackendRuntime({ fileSystem: noAtlasFs });
    const noAtlasOpen = noAtlasRt.openProjectSession({
        project: noAtlasProject,
        storage: { fileSystem: noAtlasFs, fairyPath: "codegen-only.fairy" },
    });
    assert.equal(noAtlasOpen.ok, true);
    const noAtlasMat = await noAtlasRt.materializeSession({
        sessionId: noAtlasOpen.data.sessionId,
        expectedRevision: noAtlasOpen.data.revision,
        mode: "fullProject",
        reason: "workspace_bootstrap",
    });
    assert.equal(noAtlasMat.ok, true);
    await noAtlasRt.closeSession({ sessionId: noAtlasOpen.data.sessionId });

    const noAtlasDoc = await new browserBackend.ProjectReader(noAtlasFs).read("codegen-only.fairy", {
        includeBinaryData: true,
        hydrateResourceBytes: true,
    });

    const prevCreateImageBitmap = globalThis.createImageBitmap;
    const prevOffscreenCanvas = globalThis.OffscreenCanvas;
    globalThis.createImageBitmap = async () => {
        throw new Error("Unexpected raster decode in component-only codegen test.");
    };
    globalThis.OffscreenCanvas = class {
        getContext() { return {}; }
    };
    try {
        const skipOut = createInMemoryPublishFs();
        const skipRes = await browserBackend.publishBrowser({
            document: noAtlasDoc,
            sourceFileSystem: noAtlasFs,
            outputFileSystem: skipOut.fs,
            projectType: "layabox",
            output: "out",
            codeGeneration: "skip",
        });
        assert.equal(skipRes.success, true, `publishBrowser(skip) failed: ${JSON.stringify(skipRes.diagnostics)}`);
        assert.ok(skipOut.files.has("out/MainPkg.fui"));

        const runtimeOut = createInMemoryPublishFs();
        const codeOut = createInMemoryPublishFs();
        const codegenRes = await browserBackend.publishBrowser({
            document: noAtlasDoc,
            sourceFileSystem: noAtlasFs,
            outputFileSystem: runtimeOut.fs,
            projectType: "layabox",
            output: "out",
            codeGeneration: {
                enabled: true,
                output: "code",
                outputFileSystem: codeOut.fs,
            },
        });
        assert.equal(codegenRes.success, true, `publishBrowser(codegen) failed: ${JSON.stringify(codegenRes.diagnostics)}`);
        assert.ok(runtimeOut.files.has("out/MainPkg.fui"));
        assert.equal(
            [...runtimeOut.files.keys()].some((p) => p.startsWith("code/")),
            false,
            "Generated code must stay isolated in codeOut and not pollute runtimeOut.",
        );
        const generatedCodePaths = [...codeOut.files.keys()].sort();
        assert.ok(generatedCodePaths.length >= 2, `Expected generated TS binding + binder files, got ${generatedCodePaths.join(", ")}`);
        assert.ok(generatedCodePaths.every((p) => p.startsWith("code/")));
        assert.ok(generatedCodePaths.some((p) => p.endsWith("UI_MainView.ts")));
    } finally {
        if (prevCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
        else globalThis.createImageBitmap = prevCreateImageBitmap;
        if (prevOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
        else globalThis.OffscreenCanvas = prevOffscreenCanvas;
    }
}

// ---------------------------------------------------------------------------
// 4. #219 / #226 @openfairygui/preview-kit clipToAncestors mask clipping
// ---------------------------------------------------------------------------
{
    const maskDisplay = {
        width: 50,
        height: 40,
        localToGlobal(pt) { return { x: pt.x + 10, y: pt.y + 10 }; },
    };
    const childDisplay = {};
    const parentObj = {
        visible: true,
        onStage: true,
        width: 200,
        height: 200,
        displayObject: { mask: maskDisplay },
        localToGlobal: (x, y) => ({ x, y }),
        localToGlobalRect: (x, y, w, h) => ({ x, y, width: w, height: h }),
    };
    const childObj = {
        visible: true,
        onStage: true,
        width: 100,
        height: 100,
        parent: parentObj,
        displayObject: childDisplay,
        localToGlobal: (x, y) => ({ x, y }),
        localToGlobalRect: (x, y, w, h) => ({ x, y, width: w, height: h }),
    };
    const unclipped = readFguiObjectGlobalBounds(childObj, { ignoreVisibility: true });
    const clipped = readFguiObjectGlobalBounds(childObj, { ignoreVisibility: true, clipToAncestors: true });
    assert.deepEqual(unclipped, { x: 0, y: 0, width: 100, height: 100 });
    assert.deepEqual(clipped, { x: 10, y: 10, width: 50, height: 40 });
}

// ---------------------------------------------------------------------------
// 5. Editor UI integration source assertions
// ---------------------------------------------------------------------------
{
    const shellSrc = readFileSync("src/editor/EditorShell.ts", "utf8");
    const publishSrc = readFileSync("src/editor/dialogs/PublishSettingsEditor.ts", "utf8");
    const ctrlSrc = readFileSync("src/editor/ui/ControllerTimelineAuthoringController.ts", "utf8");
    const resSrc = readFileSync("src/editor/ui/ResourceAuthoringController.ts", "utf8");
    const listSrc = readFileSync("src/editor/ui/InspectorInlineListAndComponentPanels.ts", "utf8");

    for (const token of [
        "workspace:revertComponent",
        "workspace:saveComponent",
        "revertComponentChanges",
        "saveComponentChanges",
        "properties:toggleListTreeView",
    ]) {
        assert.ok(shellSrc.includes(token), `EditorShell must wire ${token}`);
    }
    assert.ok(publishSrc.includes("syncGlobalCodeGenFields"), "PublishSettingsEditor must unlock browser codegen fields.");
    assert.ok(ctrlSrc.includes("prepareRenameController"), "ControllerTimelineAuthoringController must wire renameController.");
    assert.ok(resSrc.includes("prepareMoveResourceToPackage"), "ResourceAuthoringController must wire moveResourceToPackage.");
    assert.ok(resSrc.includes("inspectResourceFolderSubtree"), "ResourceAuthoringController must support non-empty folder removal.");
    assert.ok(listSrc.includes("onToggleTreeView"), "InspectorInlineListAndComponentPanels must unlock List<->Tree toggle.");
}

console.log(JSON.stringify({
    ok: true,
    openfairyguiVersion: "0.16.0",
    contractVersion: browserBackend.BACKEND_CONTRACT_VERSION,
    capabilitySchemaVersion: browserBackend.BACKEND_CAPABILITY_SCHEMA_VERSION,
    verified: [
        "issue_224_exact_openSession_dirty_summary",
        "issue_220_scoped_save_and_component_revert",
        "issue_221_rename_controller_transition_folders_cross_pkg_img_list_tree",
        "issue_222_move_resource_pkg_branch_override_fnt_retarget_paginated_refs",
        "issue_223_controlled_browser_codegen",
        "issue_219_226_preview_kit_clip_to_ancestors",
    ],
}));
