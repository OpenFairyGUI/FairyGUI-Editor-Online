import assert from "node:assert/strict";
import zlib from "node:zlib";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import * as browserBackend from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const {
    SUPPORTED_SPINE_VERSIONS,
    detectSpineVersion,
    parseSpineAtlasPages,
    resolveUamSpineBundle,
    resolveRawSpineBundle,
} = await importTypeScriptModule("src/editor/runtime/SpineRuntimeLoader.ts");

function encodeVarintString(value) {
    const strBytes = Buffer.from(value, "utf8");
    const len = strBytes.length + 1;
    const header = [];
    let remaining = len;
    while (true) {
        let byte = remaining & 0x7f;
        remaining >>>= 7;
        if (remaining !== 0) byte |= 0x80;
        header.push(byte);
        if (remaining === 0) break;
    }
    return Buffer.concat([Buffer.from(header), strBytes]);
}

function makeBinarySkel38(version) {
    return new Uint8Array(Buffer.concat([
        encodeVarintString("abc123hash"),
        encodeVarintString(version),
        Buffer.alloc(32),
    ]));
}

function makeBinarySkel4x(version) {
    const hash8 = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    return new Uint8Array(Buffer.concat([
        hash8,
        encodeVarintString(version),
        Buffer.alloc(32),
    ]));
}

function makeMinimalPng(width = 16, height = 16) {
    const raw = Buffer.alloc(height * (1 + width * 4));
    for (let y = 0; y < height; y += 1) {
        const rowStart = y * (1 + width * 4);
        raw[rowStart] = 0;
        for (let x = 0; x < width; x += 1) {
            const p = rowStart + 1 + x * 4;
            raw[p] = 80;
            raw[p + 1] = 190;
            raw[p + 2] = 255;
            raw[p + 3] = 255;
        }
    }
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crcTable[n] = c >>> 0;
    }
    const crc32 = (buf) => {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type, data) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length, 0);
        const typeBuf = Buffer.from(type, "ascii");
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
        return Buffer.concat([len, typeBuf, data, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    const idat = zlib.deflateSync(raw);
    return new Uint8Array(Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdr),
        chunk("IDAT", idat),
        chunk("IEND", Buffer.alloc(0)),
    ]));
}

// ---------------------------------------------------------------------------
// 1. Version detection (JSON & Binary .skel across 3.8 / 4.0 / 4.1 / 4.2)
// ---------------------------------------------------------------------------
assert.deepEqual([...SUPPORTED_SPINE_VERSIONS], ["3.8", "4.0", "4.1", "4.2"]);

const enc = new TextEncoder();
for (const [raw, expected] of [
    ["3.8.99", "3.8"],
    ["4.0.64", "4.0"],
    ["4.1.24", "4.1"],
    ["4.2.36", "4.2"],
]) {
    const jsonBytes = enc.encode(JSON.stringify({ skeleton: { spine: raw, width: 64, height: 64 } }));
    const detectedJson = detectSpineVersion(jsonBytes, "hero.json");
    assert.equal(detectedJson.runtimeVersion, expected);
    assert.equal(detectedJson.rawVersion, raw);
    assert.equal(detectedJson.format, "json");

    const binBytes = expected === "3.8" ? makeBinarySkel38(raw) : makeBinarySkel4x(raw);
    const detectedBin = detectSpineVersion(binBytes, "hero.skel");
    assert.equal(detectedBin.runtimeVersion, expected);
    assert.equal(detectedBin.rawVersion, raw);
    assert.equal(detectedBin.format, "binary");
}

assert.throws(
    () => detectSpineVersion(enc.encode(JSON.stringify({ skeleton: { spine: "3.7.94" } })), "old.json"),
    /暂不支持 Spine 3\.7\.94/,
);
assert.throws(
    () => detectSpineVersion(enc.encode(JSON.stringify({ skeleton: { spine: "4.3.0" } })), "future.json"),
    /暂不支持 Spine 4\.3\.0/,
);
assert.throws(
    () => detectSpineVersion(new Uint8Array([0x53, 0x50, 0x49, 0x4e, 0x45, 0, 1, 2]), "dummy.skel"),
    /无法从二进制骨骼文件头识别 Spine 版本/,
);

// ---------------------------------------------------------------------------
// 2. Atlas page parser (3.8 & 4.2 multi-page + pma flags)
// ---------------------------------------------------------------------------
const atlasMulti = [
    "",
    "textures/hero.png",
    "size: 64,64",
    "format: RGBA8888",
    "filter: Linear,Linear",
    "repeat: none",
    "body",
    "  bounds: 0, 0, 64, 64",
    "",
    "hero_fx.webp",
    "size: 32,32",
    "pma: false",
    "glow",
    "  bounds: 0, 0, 32, 32",
].join("\n");
const pages = parseSpineAtlasPages(atlasMulti);
assert.deepEqual(pages, [
    { rawPath: "textures/hero.png", fileName: "hero.png", pma: true },
    { rawPath: "hero_fx.webp", fileName: "hero_fx.webp", pma: false },
]);

const atlas42PmaBefore = [
    "pma: false",
    "hero42.png",
    "size:64,64",
    "body",
    "  bounds:0,0,64,64",
].join("\n");
assert.deepEqual(parseSpineAtlasPages(atlas42PmaBefore), [
    { rawPath: "hero42.png", fileName: "hero42.png", pma: false },
]);

// ---------------------------------------------------------------------------
// 3. Real OpenFairyGUI project read -> lift -> UAM resolve -> live preview compile
// ---------------------------------------------------------------------------
const pngBytes = makeMinimalPng(64, 64);
const spine38Json = JSON.stringify({
    skeleton: { hash: "test38", spine: "3.8.99", x: -32, y: -32, width: 64, height: 64 },
    bones: [{ name: "root" }, { name: "body", parent: "root" }],
    slots: [{ name: "body", bone: "body", attachment: "body" }],
    skins: [
        { name: "default", attachments: { body: { body: { width: 64, height: 64 } } } },
        { name: "alt", attachments: { body: { body: { name: "body", width: 64, height: 64, scaleX: 1.1 } } } },
    ],
    animations: {
        idle: { bones: { body: { rotate: [{ time: 0, angle: 0 }, { time: 0.5, angle: 15 }, { time: 1, angle: 0 }] } } },
        jump: { bones: { body: { translate: [{ time: 0, y: 0 }, { time: 0.4, y: 24 }, { time: 0.8, y: 0 }] } } },
    },
});
const spine38Atlas = [
    "hero.png",
    "size: 64,64",
    "format: RGBA8888",
    "filter: Linear,Linear",
    "repeat: none",
    "body",
    "  rotate: false",
    "  xy: 0, 0",
    "  size: 64, 64",
    "  orig: 64, 64",
    "  offset: 0, 0",
    "  index: -1",
].join("\n");

const files = new Map([
    ["SpineDemo.fairy", enc.encode('<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="spinedemo1" type="Layabox" version="3.0"/>')],
    ["settings/Publish.json", enc.encode('{"path":"build","packageCount":2,"binaryFormat":true,"fileExtension":"fui","compressDesc":false}')],
    ["settings/Common.json", enc.encode("{}")],
    ["settings/Adaptation.json", enc.encode("{}")],
    ["assets/SpinePkg/package.xml", enc.encode([
        '<?xml version="1.0" encoding="utf-8"?>',
        '<packageDescription id="sk123456">',
        '  <resources>',
        '    <component id="main01" name="Stage.xml" path="/" exported="true"/>',
        '    <misc id="atl001" name="hero.atlas" path="/" exported="false"/>',
        '    <image id="img001" name="hero.png" path="/" exported="false"/>',
        '    <spine id="skel01" name="hero.json" path="/" exported="true" width="128" height="128" anchor="64,64" require="atl001,img001" atlasNames="hero.atlas"/>',
        '  </resources>',
        '</packageDescription>',
    ].join("\n"))],
    ["assets/SpinePkg/Stage.xml", enc.encode([
        '<?xml version="1.0" encoding="utf-8"?>',
        '<component size="400,300">',
        '  <displayList>',
        '    <loader3D id="n0" name="heroSpine" xy="120,60" size="160,160" url="ui://sk123456skel01" animation="idle" skin="default" playing="true" loop="true" align="center" vAlign="middle" fill="scale"/>',
        '  </displayList>',
        '</component>',
    ].join("\n"))],
    ["assets/SpinePkg/hero.json", enc.encode(spine38Json)],
    ["assets/SpinePkg/hero.atlas", enc.encode(spine38Atlas)],
    ["assets/SpinePkg/hero.png", pngBytes],
]);

const storage = {
    async readFile(filePath) {
        const key = filePath.replace(/^\/+/, "");
        const bytes = files.get(key);
        if (!bytes) throw Object.assign(new Error(`ENOENT: ${key}`), { code: "ENOENT" });
        return new TextDecoder().decode(bytes);
    },
    async readFileRaw(filePath) {
        const key = filePath.replace(/^\/+/, "");
        const bytes = files.get(key);
        if (!bytes) throw Object.assign(new Error(`ENOENT: ${key}`), { code: "ENOENT" });
        return new Uint8Array(bytes);
    },
    async writeFile(filePath, content) {
        const key = filePath.replace(/^\/+/, "");
        files.set(key, typeof content === "string" ? enc.encode(content) : new Uint8Array(content));
    },
    async writeFileRaw(filePath, data) {
        files.set(filePath.replace(/^\/+/, ""), new Uint8Array(data));
    },
    async exists(filePath) {
        const key = filePath.replace(/^\/+/, "").replace(/\/+$/, "");
        if (!key) return true;
        if (files.has(key)) return true;
        for (const candidate of files.keys()) {
            if (candidate.startsWith(`${key}/`)) return true;
        }
        return false;
    },
    async readdir(dirPath) {
        const prefix = dirPath.replace(/^\/+/, "").replace(/\/+$/, "");
        const names = new Set();
        for (const key of files.keys()) {
            const rest = prefix ? (key.startsWith(`${prefix}/`) ? key.slice(prefix.length + 1) : null) : key;
            if (!rest) continue;
            names.add(rest.split("/")[0]);
        }
        return [...names];
    },
    async stat(filePath) {
        const key = filePath.replace(/^\/+/, "").replace(/\/+$/, "");
        if (files.has(key)) {
            return { isDirectory: () => false, isFile: () => true, size: files.get(key).byteLength };
        }
        if (!key || [...files.keys()].some((candidate) => candidate.startsWith(`${key}/`))) {
            return { isDirectory: () => true, isFile: () => false, size: 0 };
        }
        throw Object.assign(new Error(`ENOENT: ${key}`), { code: "ENOENT" });
    },
    async mkdir() {},
    async rmdir() {},
    async rename() {},
    async unlink(filePath) { files.delete(filePath.replace(/^\/+/, "")); },
    async deleteFile(filePath) { files.delete(filePath.replace(/^\/+/, "")); },
    join(...parts) { return parts.filter(Boolean).join("/").replace(/\/+/g, "/"); },
    dirname(filePath) {
        const idx = filePath.lastIndexOf("/");
        return idx >= 0 ? filePath.slice(0, idx) : "";
    },
};

const fsAdapter = browserBackend.createBackendStorageFileSystem(storage);
const reader = new browserBackend.ProjectReader(fsAdapter);
const doc = await reader.read("SpineDemo.fairy", { includeBinaryData: true, hydrateResourceBytes: true });
const uam = browserBackend.liftDocumentToUamProject(doc);

const resolvedUam = resolveUamSpineBundle(uam, "sk123456", "skel01");
assert.equal(resolvedUam.ok, true, `resolveUamSpineBundle failed: ${JSON.stringify(resolvedUam)}`);
assert.equal(resolvedUam.bundle.version.runtimeVersion, "3.8");
assert.equal(resolvedUam.bundle.isBinary, false);
assert.equal(resolvedUam.bundle.pages.length, 1);
assert.equal(resolvedUam.bundle.pages[0].fileName, "hero.png");
assert.equal(resolvedUam.bundle.pages[0].mimeType, "image/png");

// Open real BackendRuntime session and compile single-component live preview with GLoader3D -> Spine!
const runtime = new browserBackend.BackendRuntime({ fileSystem: fsAdapter });
const opened = await runtime.openSession({ projectPath: "SpineDemo.fairy" });
assert.equal(opened.ok, true, `openSession failed: ${JSON.stringify(opened.error)}`);
assert.equal(opened.data.uamFidelity, "full", `Unexpected fidelity: ${JSON.stringify(opened.data.uamFidelityReport)}`);

const preview = await browserBackend.compileBackendSessionComponentPreview(runtime, {
    sessionId: opened.data.sessionId,
    expectedRevision: opened.data.revision,
    allowDirty: true,
    selector: { packageId: "sk123456", componentResourceId: "main01" },
    compressed: false,
    forceExportTarget: true,
    includeGlobalCommonResources: true,
});
assert.equal(preview.ok, true, `compileBackendSessionComponentPreview failed: ${JSON.stringify(preview.error)}`);
assert.equal(preview.data.packages.length, 1);
const pkgPreview = preview.data.packages[0];
const emittedKeys = [...pkgPreview.resources.keys()];
assert.ok(emittedKeys.some((k) => k.endsWith("hero.json")), `Missing hero.json in compiled preview: ${emittedKeys.join(", ")}`);
assert.ok(emittedKeys.some((k) => k.endsWith("hero.atlas")), `Missing hero.atlas in compiled preview: ${emittedKeys.join(", ")}`);
assert.ok(emittedKeys.some((k) => k.endsWith("hero.png")), `Missing hero.png in compiled preview: ${emittedKeys.join(", ")}`);

const rawResolved = await resolveRawSpineBundle(
    "hero.json",
    pkgPreview.resources.get(emittedKeys.find((k) => k.endsWith("hero.json"))),
    (candidates) => {
        for (const c of candidates) {
            const hit = emittedKeys.find((k) => k === c || k.endsWith(`/${c}`) || k.endsWith(`_${c}`));
            if (hit) return pkgPreview.resources.get(hit);
        }
        return null;
    },
);
assert.equal(rawResolved.ok, true, `resolveRawSpineBundle failed: ${JSON.stringify(rawResolved)}`);
assert.equal(rawResolved.bundle.version.rawVersion, "3.8.99");
assert.equal(rawResolved.bundle.pages[0].fileName, "hero.png");

// Missing companion must fail cleanly with descriptive Chinese reason.
const missingAtlas = await resolveRawSpineBundle("hero.json", enc.encode(spine38Json), () => null);
assert.equal(missingAtlas.ok, false);
assert.match(missingAtlas.reason, /缺少配套图集描述文件/);

console.log(JSON.stringify({
    ok: true,
    supportedVersions: SUPPORTED_SPINE_VERSIONS,
    compiledPreviewResources: emittedKeys,
}));
