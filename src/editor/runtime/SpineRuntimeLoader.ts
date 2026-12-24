import {
    findPackage,
    findResource,
    type UamResourceLike,
} from "../commands/AuthoringTransactionSupport";
import { withRuntimeAssetVersion } from "../services/RuntimeAssetUrls";

export const SUPPORTED_SPINE_VERSIONS = ["3.8", "4.0", "4.1", "4.2"] as const;
export type SupportedSpineVersion = (typeof SUPPORTED_SPINE_VERSIONS)[number];

export interface SpineVersionDetection {
    rawVersion: string;
    major: number;
    minor: number;
    runtimeVersion: SupportedSpineVersion;
    format: "json" | "binary";
}

export interface SpineAtlasPageSpec {
    rawPath: string;
    fileName: string;
    pma: boolean;
}

export interface ResolvedSpinePage {
    rawPath: string;
    fileName: string;
    bytes: Uint8Array;
    pma: boolean;
    mimeType: string;
}

export interface ResolvedSpineBundle {
    skeletonBytes: Uint8Array;
    skeletonFileName: string;
    isBinary: boolean;
    version: SpineVersionDetection;
    atlasText: string;
    pages: ResolvedSpinePage[];
}

export interface SpineTempletLike {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    offsetX?: number;
    offsetY?: number;
    optimize?: {
        getAllSkinNames?: () => string[];
    };
    getAnimationCount?: () => number;
    getAniNameByIndex?: (index: number) => string | null;
    getSkinIndexByName?: (skinName: string) => number;
    destroy?: () => void;
    _addReference?: () => void;
    _removeReference?: () => void;
}

export interface LoadedSpineTempletHandle {
    templet: SpineTempletLike;
    version: SpineVersionDetection;
    animations: string[];
    skins: string[];
    width: number;
    height: number;
    dispose(): void;
}

const SPINE_SPLIT_REGEX = /\r?\n/;
const SPINE_PMA_REGEX = /^pma:\s*(true|false)$/i;
const IMAGE_LINE_REGEX = /\.(png|jpe?g|webp)$/i;
const SUPPORTED_VERSION_SET = new Set<string>(SUPPORTED_SPINE_VERSIONS);
const textDecoder = new TextDecoder("utf-8");

const loadedSpineCores = new Map<SupportedSpineVersion, object>();
const adaptedSpineCores = new WeakSet<object>();
let layaSpineLoaded = false;
let activeSpineVersion: SupportedSpineVersion | null = null;
let runtimeLoadQueue: Promise<void> = Promise.resolve();
let virtualSpineSequence = 0;

class MissingLayaAniTempletPlaceholder {}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
}

function baseNameOf(pathValue: string): string {
    const normalized = pathValue.replace(/\\/g, "/");
    const idx = normalized.lastIndexOf("/");
    return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function stripSkeletonExtension(fileName: string): string {
    return baseNameOf(fileName)
        .replace(/\.skel\.bytes$/i, "")
        .replace(/\.(skel|json|bin)$/i, "");
}

function mimeTypeForSpineImage(fileName: string, bytes: Uint8Array): string {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) return "image/webp";
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    return "image/png";
}

function isLikelyJsonSkeleton(bytes: Uint8Array, fileName: string): boolean {
    if (fileName.toLowerCase().endsWith(".json")) return true;
    for (let index = 0; index < Math.min(bytes.length, 64); index += 1) {
        const byte = bytes[index];
        // Skip UTF-8 BOM and whitespace
        if (index === 0 && byte === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
            index += 2;
            continue;
        }
        if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) continue;
        return byte === 0x7b; // '{'
    }
    return false;
}

function readSpineVarintString(
    bytes: Uint8Array,
    offset: number,
): { value: string | null; nextOffset: number } | null {
    let pos = offset;
    let charCount = 0;
    let shift = 0;
    while (pos < bytes.length && shift <= 28) {
        const b = bytes[pos++];
        charCount |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
    }
    if (charCount === 0) return { value: null, nextOffset: pos };
    if (charCount === 1) return { value: "", nextOffset: pos };
    const byteLen = charCount - 1;
    if (byteLen < 0 || byteLen > 128 || pos + byteLen > bytes.length) return null;
    const value = textDecoder.decode(bytes.subarray(pos, pos + byteLen));
    return { value, nextOffset: pos + byteLen };
}

function parseVersionString(rawVersion: string, format: "json" | "binary"): SpineVersionDetection {
    const trimmed = rawVersion.trim();
    const match = /^(\d+)\.(\d+)(?:\.[\w.-]+)?$/.exec(trimmed);
    if (!match) {
        throw new Error(`无法解析 Spine 版本号：“${trimmed}”。`);
    }
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const key = `${major}.${minor}`;
    if (!SUPPORTED_VERSION_SET.has(key)) {
        throw new Error(
            `暂不支持 Spine ${trimmed}（当前内置支持 ${SUPPORTED_SPINE_VERSIONS.join(" / ")}）。`,
        );
    }
    return {
        rawVersion: trimmed,
        major,
        minor,
        runtimeVersion: key as SupportedSpineVersion,
        format,
    };
}

export function detectSpineVersion(bytes: Uint8Array, fileName = ""): SpineVersionDetection {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8) {
        throw new Error("Spine 骨骼数据为空或长度不足，无法识别版本。");
    }

    if (isLikelyJsonSkeleton(bytes, fileName)) {
        const text = textDecoder.decode(bytes);
        const fastMatch = /"spine"\s*:\s*"([^"]+)"/.exec(text.slice(0, 4096));
        if (fastMatch?.[1]) {
            return parseVersionString(fastMatch[1], "json");
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            throw new Error("Spine JSON 骨骼文件格式无效。");
        }
        const rawVersion = typeof (parsed as { skeleton?: { spine?: unknown } })?.skeleton?.spine === "string"
            ? (parsed as { skeleton: { spine: string } }).skeleton.spine
            : "";
        if (!rawVersion) {
            throw new Error("Spine JSON 缺少 skeleton.spine 版本号字段。");
        }
        return parseVersionString(rawVersion, "json");
    }

    // Binary .skel format:
    // Spine 4.0+: int32 lowHash + int32 highHash (8 bytes), followed by varint string version.
    if (bytes.byteLength > 10) {
        const v4 = readSpineVarintString(bytes, 8);
        if (v4?.value && /^4\.\d+(?:\.[\w.-]+)?$/.test(v4.value.trim())) {
            return parseVersionString(v4.value, "binary");
        }
    }

    // Spine 3.x: varint string hash, followed by varint string version.
    const hash3 = readSpineVarintString(bytes, 0);
    if (hash3 && hash3.nextOffset < bytes.byteLength) {
        const v3 = readSpineVarintString(bytes, hash3.nextOffset);
        if (v3?.value && /^3\.\d+(?:\.[\w.-]+)?$/.test(v3.value.trim())) {
            return parseVersionString(v3.value, "binary");
        }
    }

    // Fallback scan of header ASCII bytes for version patterns like 3.8.99 or 4.2.36.
    const headerAscii = textDecoder.decode(bytes.subarray(0, Math.min(bytes.byteLength, 128)));
    const fallbackMatch = /(?:^|[^\d.])([34]\.\d+\.\d+)(?:[^\d.]|$)/.exec(headerAscii);
    if (fallbackMatch?.[1]) {
        return parseVersionString(fallbackMatch[1], "binary");
    }

    throw new Error("无法从二进制骨骼文件头识别 Spine 版本（仅支持 Spine 3.8 / 4.0 / 4.1 / 4.2）。");
}

export function parseSpineAtlasPages(atlasText: string): SpineAtlasPageSpec[] {
    const lines = atlasText.split(SPINE_SPLIT_REGEX);
    const pages: SpineAtlasPageSpec[] = [];
    let pendingPma: boolean | null = null;
    let currentPage: SpineAtlasPageSpec | null = null;

    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            currentPage = null;
            continue;
        }
        const pmaMatch = SPINE_PMA_REGEX.exec(trimmed);
        if (pmaMatch) {
            const pmaValue = pmaMatch[1].toLowerCase() === "true";
            if (currentPage) {
                currentPage.pma = pmaValue;
            } else {
                pendingPma = pmaValue;
            }
            continue;
        }
        if (trimmed.includes(":")) continue;
        if (IMAGE_LINE_REGEX.test(trimmed)) {
            const page: SpineAtlasPageSpec = {
                rawPath: trimmed,
                fileName: baseNameOf(trimmed),
                pma: pendingPma ?? true,
            };
            pages.push(page);
            currentPage = page;
            pendingPma = null;
        }
    }
    return pages;
}

function buildAtlasCandidateNames(skeletonFileName: string, preferredAtlasNames: readonly string[] = []): string[] {
    const candidates: string[] = [];
    const push = (name: string): void => {
        const cleaned = baseNameOf(name.trim());
        if (cleaned && !candidates.some((entry) => entry.toLowerCase() === cleaned.toLowerCase())) {
            candidates.push(cleaned);
        }
    };
    for (const rawName of preferredAtlasNames) {
        const trimmed = rawName.trim();
        if (!trimmed) continue;
        push(trimmed);
        if (!/\.atlas(?:\.txt)?$/i.test(trimmed)) {
            push(`${trimmed}.atlas`);
            push(`${trimmed}.atlas.txt`);
        }
    }
    const stem = stripSkeletonExtension(skeletonFileName);
    if (stem) {
        push(`${stem}.atlas`);
        push(`${stem}.atlas.txt`);
    }
    return candidates;
}

function matchesResourceCandidateName(resource: UamResourceLike, candidateNames: readonly string[]): boolean {
    const fileBase = baseNameOf(String(resource.fileName || resource.file || "")).toLowerCase();
    const displayBase = baseNameOf(String(resource.name || "")).toLowerCase();
    return candidateNames.some((candidate) => {
        const lower = candidate.toLowerCase();
        return (fileBase !== "" && fileBase === lower) || (displayBase !== "" && displayBase === lower);
    });
}

function findCompanionResourceInPackage(
    resources: readonly UamResourceLike[],
    owner: UamResourceLike,
    requireIds: readonly string[],
    candidateNames: readonly string[],
    acceptKind?: (kind: string | undefined) => boolean,
): UamResourceLike | null {
    const allowed = (res: UamResourceLike): boolean => (
        res.id !== owner.id
        && res.sourceBytes instanceof Uint8Array
        && res.sourceBytes.byteLength > 0
        && (!acceptKind || acceptKind(res.kind))
    );

    const byId = new Map<string, UamResourceLike>();
    for (const res of resources) {
        if (res.id) byId.set(res.id, res);
    }

    // 1. Explicit requireIds match by candidate name
    for (const reqId of requireIds) {
        const req = byId.get(reqId);
        if (req && allowed(req) && matchesResourceCandidateName(req, candidateNames)) {
            return req;
        }
    }
    // 2. If looking for an atlas and requireIds has a single .atlas/.atlas.txt misc resource
    if (candidateNames.some((name) => /\.atlas(?:\.txt)?$/i.test(name))) {
        for (const reqId of requireIds) {
            const req = byId.get(reqId);
            if (!req || !allowed(req)) continue;
            const file = String(req.fileName || req.file || req.name || "");
            if (/\.atlas(?:\.txt)?$/i.test(file)) return req;
        }
    }

    const ownerBranch = String(owner.branch || "");
    const ownerPath = String(owner.path || "/");
    const buckets: Array<(res: UamResourceLike) => boolean> = [
        (res) => String(res.branch || "") === ownerBranch && String(res.path || "/") === ownerPath,
        (res) => String(res.branch || "") === ownerBranch,
        (res) => String(res.branch || "") === "" && String(res.path || "/") === ownerPath,
        () => true,
    ];
    for (const bucket of buckets) {
        const hit = resources.find((res) => (
            allowed(res) && bucket(res) && matchesResourceCandidateName(res, candidateNames)
        ));
        if (hit) return hit;
    }
    return null;
}

export function resolveUamSpineBundle(
    workingProject: unknown,
    packageId: string,
    resourceId: string,
): { ok: true; bundle: ResolvedSpineBundle } | { ok: false; reason: string } {
    const pkg = findPackage(workingProject, packageId);
    const resource = findResource(workingProject, { packageId, resourceId });
    if (!pkg || !resource || resource.kind !== "spine") {
        return { ok: false, reason: "选中的资源不是 Spine 骨骼资源。" };
    }
    if (!(resource.sourceBytes instanceof Uint8Array) || resource.sourceBytes.byteLength === 0) {
        return { ok: false, reason: "Spine 骨骼资源缺少二进制或 JSON 源数据。" };
    }

    const skeletonFileName = String(resource.fileName || resource.file || resource.name || `${resourceId}.skel`);
    let version: SpineVersionDetection;
    try {
        version = detectSpineVersion(resource.sourceBytes, skeletonFileName);
    } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }

    const skeletonProps = (
        resource.skeleton && typeof resource.skeleton === "object"
            ? resource.skeleton
            : resource.metadata && typeof resource.metadata === "object"
                ? resource.metadata
                : {}
    ) as { requireIds?: unknown; atlasNames?: unknown };
    const requireIds = Array.isArray(skeletonProps.requireIds)
        ? skeletonProps.requireIds.map((id) => String(id || "").trim()).filter(Boolean)
        : [];
    const atlasNames = Array.isArray(skeletonProps.atlasNames)
        ? skeletonProps.atlasNames.map((name) => String(name || "").trim()).filter(Boolean)
        : [];

    const resources = pkg.resources || [];
    const atlasCandidates = buildAtlasCandidateNames(skeletonFileName, atlasNames);
    const atlasResource = findCompanionResourceInPackage(
        resources,
        resource,
        requireIds,
        atlasCandidates,
        (kind) => kind === "misc" || kind === undefined,
    );
    if (!atlasResource || !(atlasResource.sourceBytes instanceof Uint8Array)) {
        return {
            ok: false,
            reason: `缺少配套图集描述文件（如 ${atlasCandidates[0] || ".atlas"}）。`,
        };
    }

    const atlasText = textDecoder.decode(atlasResource.sourceBytes);
    const pageSpecs = parseSpineAtlasPages(atlasText);
    if (pageSpecs.length === 0) {
        return { ok: false, reason: "Spine .atlas 文件中未找到任何贴图页。" };
    }

    const pages: ResolvedSpinePage[] = [];
    for (const spec of pageSpecs) {
        const pageCandidates = spec.rawPath !== spec.fileName
            ? [spec.fileName, spec.rawPath]
            : [spec.fileName];
        const imageResource = findCompanionResourceInPackage(
            resources,
            resource,
            requireIds,
            pageCandidates,
            (kind) => kind === "image" || kind === "misc" || kind === undefined,
        );
        if (!imageResource || !(imageResource.sourceBytes instanceof Uint8Array)) {
            return { ok: false, reason: `缺少 Spine 配套贴图：${spec.fileName}。` };
        }
        pages.push({
            rawPath: spec.rawPath,
            fileName: spec.fileName,
            bytes: imageResource.sourceBytes,
            pma: spec.pma,
            mimeType: mimeTypeForSpineImage(spec.fileName, imageResource.sourceBytes),
        });
    }

    return {
        ok: true,
        bundle: {
            skeletonBytes: resource.sourceBytes,
            skeletonFileName,
            isBinary: version.format === "binary",
            version,
            atlasText,
            pages,
        },
    };
}

export async function resolveRawSpineBundle(
    skeletonFileName: string,
    skeletonBytes: Uint8Array,
    findCompanion: (candidateFileNames: readonly string[]) => Promise<Uint8Array | null> | Uint8Array | null,
    preferredAtlasNames: readonly string[] = [],
): Promise<{ ok: true; bundle: ResolvedSpineBundle } | { ok: false; reason: string }> {
    let version: SpineVersionDetection;
    try {
        version = detectSpineVersion(skeletonBytes, skeletonFileName);
    } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }

    const atlasCandidates = buildAtlasCandidateNames(skeletonFileName, preferredAtlasNames);
    const atlasBytes = await findCompanion(atlasCandidates);
    if (!(atlasBytes instanceof Uint8Array) || atlasBytes.byteLength === 0) {
        return {
            ok: false,
            reason: `缺少配套图集描述文件（如 ${atlasCandidates[0] || ".atlas"}）。`,
        };
    }

    const atlasText = textDecoder.decode(atlasBytes);
    const pageSpecs = parseSpineAtlasPages(atlasText);
    if (pageSpecs.length === 0) {
        return { ok: false, reason: "Spine .atlas 文件中未找到任何贴图页。" };
    }

    const pages: ResolvedSpinePage[] = [];
    for (const spec of pageSpecs) {
        const pageCandidates = spec.rawPath !== spec.fileName
            ? [spec.fileName, spec.rawPath]
            : [spec.fileName];
        const imageBytes = await findCompanion(pageCandidates);
        if (!(imageBytes instanceof Uint8Array) || imageBytes.byteLength === 0) {
            return { ok: false, reason: `缺少 Spine 配套贴图：${spec.fileName}。` };
        }
        pages.push({
            rawPath: spec.rawPath,
            fileName: spec.fileName,
            bytes: imageBytes,
            pma: spec.pma,
            mimeType: mimeTypeForSpineImage(spec.fileName, imageBytes),
        });
    }

    return {
        ok: true,
        bundle: {
            skeletonBytes,
            skeletonFileName,
            isBinary: version.format === "binary",
            version,
            atlasText,
            pages,
        },
    };
}

function loadClassicScript(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
        if (typeof document === "undefined") {
            reject(new Error("Spine 运行时动态加载仅支持浏览器环境。"));
            return;
        }
        const script = document.createElement("script");
        script.src = url;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`加载 Spine 运行时脚本失败：${url}`));
        document.head.appendChild(script);
    });
}

function getLayaSpineRuntime(): {
    SpineConst: {
        VERSION: string;
        VersionFirst: number;
        VersionSecond: number;
        NEED_SLOT: boolean;
        factory: {
            createSpineTempletParser: () => {
                collectTextures: (atlasText: string, task: { url: string }) => unknown[];
                create: (desc: unknown, textures: unknown[]) => SpineTempletLike;
            };
        } | null;
    };
    SpineNormalRenderUpdater: { __init__: () => void };
    SpineAdapter: { adaptJS: () => void };
    SpineSkeleton: new () => Laya.Sprite & {
        templet: SpineTempletLike | null;
        play: (
            nameOrIndex: string | number,
            loop?: boolean,
            force?: boolean,
            start?: number,
            end?: number,
            freshSkin?: boolean,
            playAudio?: boolean,
        ) => void;
        stop: () => void;
        paused: () => void;
        resume: () => void;
        showSkinByName: (name: string) => void;
        showSkinByIndex: (index: number) => void;
        getAnimNum: () => number;
        getAniNameByIndex: (index: number) => string | null;
        destroy: (destroyChild?: boolean) => void;
    };
    _afterInitCallbacks?: Array<() => unknown>;
    addAfterInitCallback?: (cb: () => unknown) => void;
    Laya?: {
        addAfterInitCallback?: (cb: () => unknown) => void;
        _afterInitCallbacks?: Array<() => unknown>;
    };
    Templet?: unknown;
} {
    return Laya as unknown as ReturnType<typeof getLayaSpineRuntime>;
}

function recordSpineRuntimeDebugState(
    version: SupportedSpineVersion,
    spineConst: { VersionFirst: number; VersionSecond: number; NEED_SLOT: boolean; factory: unknown },
): void {
    if (typeof document === "undefined" || !document.body) return;
    document.body.setAttribute(
        "data-fairy-editor-spine-runtime",
        `${version}:${spineConst.VersionFirst}.${spineConst.VersionSecond}:${spineConst.NEED_SLOT ? "slot" : "noslot"}:${spineConst.factory ? "ready" : "missing"}`,
    );
}

export function getLoadedSpineRuntimeVersion(): SupportedSpineVersion | null {
    return activeSpineVersion;
}

export function ensureSpineRuntimeLoaded(version: SupportedSpineVersion): Promise<void> {
    const task = runtimeLoadQueue.then(async () => {
        if (typeof window === "undefined" || typeof Laya === "undefined") {
            throw new Error("LayaAir 浏览器运行时不可用，无法加载 Spine 引擎。");
        }
        const win = window as unknown as { spine?: object };
        const laya = getLayaSpineRuntime();

        if (layaSpineLoaded && activeSpineVersion === version && loadedSpineCores.has(version)) {
            win.spine = loadedSpineCores.get(version);
            return;
        }

        let coreNamespace = loadedSpineCores.get(version);
        if (!coreNamespace) {
            const previousSpine = win.spine;
            try {
                // Reset global `spine` so `var spine; (function(spine){...})(spine || (spine = {}))`
                // creates a clean isolated namespace for this Spine major.minor version.
                win.spine = undefined;
                await loadClassicScript(withRuntimeAssetVersion(`laya/spine-core-${version}.js`));
                if (!win.spine || typeof win.spine !== "object") {
                    throw new Error(`spine-core-${version}.js 未导出全局 spine 命名空间。`);
                }
                coreNamespace = win.spine;
                loadedSpineCores.set(version, coreNamespace);
            } catch (error) {
                win.spine = previousSpine;
                throw error;
            }
        } else {
            win.spine = coreNamespace;
        }

        const [majorStr, minorStr] = version.split(".");
        const major = Number(majorStr);
        const minor = Number(minorStr);

        if (!layaSpineLoaded) {
            const capturedCallbacks: Array<() => unknown> = [];
            const layaClass = laya.Laya;
            const origClassAdd = typeof layaClass?.addAfterInitCallback === "function"
                ? layaClass.addAfterInitCallback
                : null;
            const origNsAdd = typeof laya.addAfterInitCallback === "function"
                ? laya.addAfterInitCallback
                : null;
            const capture = (callback: () => unknown): void => {
                if (typeof callback === "function") capturedCallbacks.push(callback);
            };
            if (layaClass && origClassAdd) layaClass.addAfterInitCallback = capture;
            if (origNsAdd) laya.addAfterInitCallback = capture;
            try {
                await loadClassicScript(withRuntimeAssetVersion("laya/laya.spine.js"));
            } finally {
                if (layaClass && origClassAdd) layaClass.addAfterInitCallback = origClassAdd;
                if (origNsAdd) laya.addAfterInitCallback = origNsAdd;
            }
            if (!laya.SpineConst || !laya.SpineSkeleton) {
                throw new Error("laya.spine.js 未导出 Laya.SpineConst / Laya.SpineSkeleton。");
            }
            laya.SpineConst.VERSION = version;
            for (const callback of capturedCallbacks) {
                await callback();
            }
            if (!laya.SpineConst.factory) {
                throw new Error("laya.spine.js 初始化回调未创建 SpineConst.factory。");
            }
            if (typeof laya.Templet !== "function") {
                // FairyGUI GLoader3D.onLoaded evaluates `templet instanceof Laya.Templet`.
                // Provide a benign placeholder constructor when laya.ani.js is not loaded.
                laya.Templet = MissingLayaAniTempletPlaceholder;
            }
            adaptedSpineCores.add(coreNamespace);
            layaSpineLoaded = true;
            activeSpineVersion = version;
            recordSpineRuntimeDebugState(version, laya.SpineConst);
            return;
        }

        // Switching Spine major.minor version after laya.spine.js is already initialized.
        laya.SpineConst.VERSION = version;
        laya.SpineConst.VersionFirst = major;
        laya.SpineConst.VersionSecond = minor;
        laya.SpineConst.NEED_SLOT = major > 4 || (major === 4 && minor >= 1);
        laya.SpineNormalRenderUpdater.__init__();
        if (!adaptedSpineCores.has(coreNamespace)) {
            laya.SpineAdapter.adaptJS();
            adaptedSpineCores.add(coreNamespace);
        }
        activeSpineVersion = version;
        recordSpineRuntimeDebugState(version, laya.SpineConst);
    });

    runtimeLoadQueue = task.then(
        () => undefined,
        () => undefined,
    );
    return task;
}

export async function createSpineTempletFromBundle(
    bundle: ResolvedSpineBundle,
): Promise<LoadedSpineTempletHandle> {
    await ensureSpineRuntimeLoaded(bundle.version.runtimeVersion);

    const laya = getLayaSpineRuntime();
    if (!laya.SpineConst?.factory) {
        throw new Error("Laya Spine 工厂未初始化。");
    }

    const blobUrls: string[] = [];
    const tempCacheKeys: string[] = [];
    const virtualBase = `fairygui-spine-mem/${++virtualSpineSequence}/`;
    const loader = Laya.loader as unknown as {
        load: (items: unknown[]) => Promise<unknown[]>;
        cacheRes: (url: string, data: unknown, type?: string) => void;
        clearRes: (url: string) => void;
    };

    try {
        const loadItems = bundle.pages.map((page) => {
            const blobUrl = URL.createObjectURL(
                new Blob([copyToArrayBuffer(page.bytes)], { type: page.mimeType }),
            );
            blobUrls.push(blobUrl);
            return {
                url: blobUrl,
                type: Laya.Loader.TEXTURE2D,
                propertyParams: {
                    premultiplyAlpha: page.pma,
                },
                constructParams: [0, 0, Laya.TextureFormat.R8G8B8A8, false, false, true, page.pma],
            };
        });

        const loadedTextures = await loader.load(loadItems);
        const textures = Array.isArray(loadedTextures) ? loadedTextures : [loadedTextures];
        if (textures.length !== bundle.pages.length || textures.some((tex) => !tex)) {
            throw new Error("Spine 骨骼贴图解码为 WebGL Texture2D 失败。");
        }

        const parser = laya.SpineConst.factory.createSpineTempletParser();
        parser.collectTextures(bundle.atlasText, { url: `${virtualBase}${bundle.skeletonFileName}` });

        // Spine 3.8 TextureAtlas resolves textures synchronously via Laya.loader.getRes(basePath + path, TEXTURE2D).
        for (let index = 0; index < bundle.pages.length; index += 1) {
            const page = bundle.pages[index];
            const tex = textures[index];
            const keys = new Set([`${virtualBase}${page.fileName}`, `${virtualBase}${page.rawPath}`]);
            for (const key of keys) {
                loader.cacheRes(key, tex, Laya.Loader.TEXTURE2D);
                tempCacheKeys.push(key);
            }
        }

        let templet: SpineTempletLike;
        try {
            const desc: unknown = bundle.isBinary
                ? copyToArrayBuffer(bundle.skeletonBytes)
                : JSON.parse(textDecoder.decode(bundle.skeletonBytes));
            templet = parser.create(desc, textures);
        } finally {
            const resMap = (Laya.Loader as unknown as { loadedMap?: Record<string, unknown> }).loadedMap;
            const formatUrl = (Laya.URL as unknown as { formatURL?: (url: string) => string })?.formatURL;
            for (const key of tempCacheKeys) {
                // Remove temporary virtual alias without destroying the Texture2D owned by templet.
                if (resMap) {
                    const formatted = typeof formatUrl === "function" ? formatUrl(key) : key;
                    delete resMap[formatted];
                    delete resMap[key];
                }
            }
        }

        const animCount = typeof templet.getAnimationCount === "function" ? templet.getAnimationCount() : 0;
        const animations: string[] = [];
        for (let index = 0; index < animCount; index += 1) {
            const name = templet.getAniNameByIndex?.(index);
            if (name) animations.push(name);
        }
        const skins = templet.optimize?.getAllSkinNames?.()?.slice() || [];

        let disposed = false;
        return {
            templet,
            version: bundle.version,
            animations,
            skins,
            width: Number.isFinite(templet.width) ? Math.max(0, Number(templet.width)) : 0,
            height: Number.isFinite(templet.height) ? Math.max(0, Number(templet.height)) : 0,
            dispose(): void {
                if (disposed) return;
                disposed = true;
                try {
                    templet.destroy?.();
                } catch {
                    // Best-effort cleanup when switching workspaces or panels.
                }
                for (const url of blobUrls) {
                    try {
                        loader.clearRes(url);
                    } catch {
                        // Ignore already-cleared cache entries.
                    }
                    URL.revokeObjectURL(url);
                }
            },
        };
    } catch (error) {
        for (const url of blobUrls) {
            try {
                loader.clearRes(url);
            } catch {
                // Ignore cleanup error.
            }
            URL.revokeObjectURL(url);
        }
        throw error;
    }
}

export function createLayaSpineSkeletonInstance(templet: SpineTempletLike): Laya.Sprite & {
    templet: SpineTempletLike | null;
    play: (nameOrIndex: string | number, loop?: boolean, force?: boolean) => void;
    stop: () => void;
    paused: () => void;
    resume: () => void;
    showSkinByName: (name: string) => void;
    showSkinByIndex: (index: number) => void;
    destroy: (destroyChild?: boolean) => void;
} {
    const laya = getLayaSpineRuntime();
    if (!laya.SpineSkeleton) {
        throw new Error("Laya.SpineSkeleton 未就绪。");
    }
    const skeleton = new laya.SpineSkeleton();
    skeleton.templet = templet;
    return skeleton;
}
