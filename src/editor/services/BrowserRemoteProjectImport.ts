import type {
    BrowserRemoteProjectFormat,
    BrowserWorkspaceFile,
    BrowserWorkspaceManifestPackageSummary,
} from "../model/BrowserWorkspace";
import {
    createProjectImportResult,
    isIgnoredImportRelativePath,
    PROJECT_IMPORT_MAX_ARCHIVE_BYTES,
    PROJECT_IMPORT_MAX_ENTRY_BYTES,
    PROJECT_IMPORT_MAX_ENTRY_COUNT,
    PROJECT_IMPORT_MAX_TOTAL_BYTES,
    readZipProjectBytes,
    type BrowserProjectImportResult,
} from "./BrowserProjectImport";
import {
    findTypedPackageExternalDependencyIds,
    readFairyPackageFiles,
    type FairyPackageBackendModule,
} from "./FairyPackageTransfer";

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: false });
const MANIFEST_MAX_JSON_BYTES = 8 * 1024 * 1024;
const MANIFEST_FETCH_CONCURRENCY = 6;
const DEFAULT_REMOTE_FETCH_TIMEOUT_MS = 60_000;

export type RemoteProjectImportErrorCode =
    | "invalid_url"
    | "unsupported_protocol"
    | "cancelled"
    | "timeout"
    | "network_or_cors"
    | "http_error"
    | "size_limit"
    | "html_response"
    | "unsupported_format"
    | "invalid_manifest"
    | "invalid_project"
    | "integrity_mismatch";

export class RemoteProjectImportError extends Error {
    constructor(
        public readonly code: RemoteProjectImportErrorCode,
        message: string,
    ) {
        super(message);
        this.name = "RemoteProjectImportError";
    }
}

export interface ResolvedRemoteAssetUrl {
    href: string;
    normalizedUrl: string;
    remoteKey: string;
    origin: string;
    pathname: string;
    sameOrigin: boolean;
    trusted: boolean;
    requiresConfirmation: boolean;
}

export interface RemoteProjectImportProgress {
    stage: "fetching" | "parsing" | "fetching_manifest_files";
    loadedBytes: number;
    totalBytes?: number;
    loadedFiles?: number;
    totalFiles?: number;
    currentPath?: string;
}

export type RemoteProjectManifestFileRole = "project" | "settings" | "package" | "asset" | "branch";

export interface RemoteProjectManifestFileEntry {
    path: string;
    url?: string;
    bytes?: number;
    sha256?: string;
    role?: RemoteProjectManifestFileRole;
}

export interface RemoteProjectManifest {
    schemaVersion: 1;
    generator?: {
        name: string;
        version: string;
    };
    name?: string;
    fairyPath: string;
    baseUrl?: string;
    project?: {
        id: string;
        type: string;
        version: string;
        branches?: string[];
    };
    packages?: BrowserWorkspaceManifestPackageSummary[];
    totals?: {
        fileCount: number;
        totalBytes: number;
    };
    files: Array<string | RemoteProjectManifestFileEntry>;
}

export interface RemoteProjectImportOptions {
    format?: BrowserRemoteProjectFormat;
    workspaceName?: string;
    projectKey?: string;
    baseHref?: string;
    trustedOrigins?: Iterable<string>;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxArchiveBytes?: number;
    maxEntryBytes?: number;
    maxTotalBytes?: number;
    maxEntryCount?: number;
    concurrency?: number;
    backend?: FairyPackageBackendModule | null;
    parseManifest?: ((input: string | unknown) => unknown) | null;
    onProgress?: (progress: RemoteProjectImportProgress) => void;
}

export function readConfiguredTrustedAssetOrigins(): Set<string> {
    const meta = import.meta as unknown as { env?: Record<string, unknown> };
    const raw = typeof meta?.env?.VITE_TRUSTED_ASSET_ORIGINS === "string"
        ? meta.env.VITE_TRUSTED_ASSET_ORIGINS
        : "";
    return parseTrustedAssetOrigins(raw);
}

export function parseTrustedAssetOrigins(raw?: string): Set<string> {
    const origins = new Set<string>();
    if (!raw || typeof raw !== "string") return origins;
    for (const token of raw.split(/[\s,;]+/)) {
        const value = token.trim();
        if (!value || value.includes("*")) continue;
        try {
            const parsed = new URL(value);
            if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
            if (parsed.username || parsed.password) continue;
            if (parsed.origin && parsed.origin !== "null") {
                origins.add(parsed.origin);
            }
        } catch {
            // Ignore malformed entries rather than breaking startup.
        }
    }
    return origins;
}

export function resolveRemoteAssetUrl(
    rawUrl: string,
    options?: {
        baseHref?: string;
        projectKey?: string;
        trustedOrigins?: Iterable<string>;
    },
): ResolvedRemoteAssetUrl {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) {
        throw new RemoteProjectImportError("invalid_url", "请输入有效的工程 URL。");
    }
    const baseHref = options?.baseHref
        || (typeof window !== "undefined" && window.location?.href ? window.location.href : "https://localhost/");
    let base: URL;
    try {
        base = new URL(baseHref);
    } catch {
        base = new URL("https://localhost/");
    }

    let resolved: URL;
    try {
        resolved = new URL(trimmed, base);
    } catch {
        throw new RemoteProjectImportError("invalid_url", `无法解析远程工程 URL：${trimmed}`);
    }

    assertSafeRemoteUrl(resolved, base);

    const normalized = new URL(resolved.href);
    normalized.hash = "";
    const normalizedUrl = normalized.href;
    const projectKey = options?.projectKey?.trim() || "";
    const remoteKey = projectKey ? `key:${projectKey}` : `url:${normalizedUrl}`;

    const trustedSet = options?.trustedOrigins
        ? normalizeTrustedOriginSet(options.trustedOrigins)
        : readConfiguredTrustedAssetOrigins();
    const sameOrigin = resolved.origin === base.origin && resolved.origin !== "null";
    const trusted = sameOrigin || trustedSet.has(resolved.origin);

    return {
        href: resolved.href,
        normalizedUrl,
        remoteKey,
        origin: resolved.origin,
        pathname: resolved.pathname || "/",
        sameOrigin,
        trusted,
        requiresConfirmation: !trusted,
    };
}

export async function importProjectFromUrl(
    rawUrl: string,
    options: RemoteProjectImportOptions = {},
): Promise<BrowserProjectImportResult> {
    const resolved = resolveRemoteAssetUrl(rawUrl, {
        baseHref: options.baseHref,
        projectKey: options.projectKey,
        trustedOrigins: options.trustedOrigins,
    });
    const base = new URL(
        options.baseHref
        || (typeof window !== "undefined" && window.location?.href ? window.location.href : "https://localhost/"),
    );
    const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);
    if (!fetchImpl) {
        throw new RemoteProjectImportError("network_or_cors", "当前运行环境不支持 fetch 网络请求。");
    }

    const maxArchiveBytes = options.maxArchiveBytes ?? PROJECT_IMPORT_MAX_ARCHIVE_BYTES;
    const maxEntryBytes = options.maxEntryBytes ?? PROJECT_IMPORT_MAX_ENTRY_BYTES;
    const maxTotalBytes = options.maxTotalBytes ?? PROJECT_IMPORT_MAX_TOTAL_BYTES;
    const maxEntryCount = options.maxEntryCount ?? PROJECT_IMPORT_MAX_ENTRY_COUNT;
    const timeoutMs = options.timeoutMs ?? DEFAULT_REMOTE_FETCH_TIMEOUT_MS;

    const primary = await fetchBytesWithBudget(resolved.href, {
        fetchImpl,
        base,
        maxBytes: maxArchiveBytes,
        signal: options.signal,
        timeoutMs,
        onProgress: (loadedBytes, totalBytes) => {
            options.onProgress?.({
                stage: "fetching",
                loadedBytes,
                totalBytes,
            });
        },
    });

    options.onProgress?.({
        stage: "parsing",
        loadedBytes: primary.bytes.byteLength,
        totalBytes: primary.bytes.byteLength,
    });

    if (looksLikeHtmlDocument(primary.bytes, primary.contentType)) {
        throw new RemoteProjectImportError(
            "html_response",
            "目标 URL 返回的是 HTML 网页而非 FairyGUI 工程资产（请确认使用直链而非网页预览或登录跳转页）。",
        );
    }

    const isZip = hasZipMagic(primary.bytes);
    const isJson = !isZip && looksLikeJsonObject(primary.bytes);

    if (options.format === "manifest") {
        if (!isJson) {
            throw new RemoteProjectImportError("invalid_manifest", "已指定 manifest 格式，但响应内容不是有效的 JSON 对象。");
        }
        return importManifestProject(primary.bytes, primary.finalUrl, resolved, {
            ...options,
            fetchImpl,
            base,
            maxEntryBytes,
            maxTotalBytes,
            maxEntryCount,
            timeoutMs,
        });
    }

    if (options.format === "zip" || options.format === "fairypackage") {
        if (!isZip) {
            throw new RemoteProjectImportError(
                "unsupported_format",
                `已指定 ${options.format} 格式，但响应内容不是有效的 ZIP/FairyPackage 归档文件。`,
            );
        }
        return importZipOrPackageBytes(primary.bytes, primary.finalUrl, resolved, options, options.format);
    }

    if (isZip) {
        return importZipOrPackageBytes(primary.bytes, primary.finalUrl, resolved, options);
    }

    if (isJson) {
        return importManifestProject(primary.bytes, primary.finalUrl, resolved, {
            ...options,
            fetchImpl,
            base,
            maxEntryBytes,
            maxTotalBytes,
            maxEntryCount,
            timeoutMs,
        });
    }

    throw new RemoteProjectImportError(
        "unsupported_format",
        "无法识别的远程资产格式：仅支持 FairyGUI 工程 .zip、单包 .fairypackage 或 manifest.json。",
    );
}

export function deriveRemoteWorkspaceDisplayName(
    rawUrl: string,
    preferredName?: string,
    fairyPath?: string,
): string {
    const custom = preferredName?.trim();
    if (custom) return custom;
    if (fairyPath) {
        const baseName = fairyPath.split("/").pop()?.replace(/\.fairy$/i, "").trim();
        if (baseName) return baseName;
    }
    try {
        const parsed = new URL(rawUrl, "https://localhost/");
        const segments = parsed.pathname.split("/").filter(Boolean);
        const last = segments.pop() || "";
        const decoded = safeDecodeUriComponent(last);
        if (decoded && !/^manifest\.json$/i.test(decoded)) {
            const stripped = decoded.replace(/\.(?:zip|fairypackage|json)$/i, "").trim();
            if (stripped) return stripped;
        }
        const parent = segments.pop();
        if (parent) {
            const decodedParent = safeDecodeUriComponent(parent).trim();
            if (decodedParent) return decodedParent;
        }
        return parsed.hostname || "Remote Project";
    } catch {
        return "Remote Project";
    }
}

export function scanPackageExternalDependencyIdsFromFiles(
    archiveFiles: BrowserWorkspaceFile[],
): string[] {
    const packageXml = archiveFiles.find((file) => file.path === "package.xml");
    if (!packageXml) return [];
    const packageText = DECODER.decode(packageXml.data);
    const ownerMatch = /<packageDescription\b[^>]*\bid=["']([A-Za-z0-9]{8})["']/i.exec(packageText);
    const ownerPackageId = ownerMatch?.[1] || "";
    if (!ownerPackageId) return [];

    const external = new Set<string>();
    const collectFromXml = (xml: string): void => {
        for (const match of xml.matchAll(/\bpkg=["']([A-Za-z0-9]{8})["']/g)) {
            if (match[1] !== ownerPackageId) external.add(match[1]);
        }
        for (const match of xml.matchAll(/ui:\/\/([A-Za-z0-9]{8})[A-Za-z0-9/]/g)) {
            if (match[1] !== ownerPackageId) external.add(match[1]);
        }
    };
    for (const file of archiveFiles) {
        if (!file.path.toLowerCase().endsWith(".xml")) continue;
        collectFromXml(DECODER.decode(file.data));
    }
    return [...external].sort();
}

async function importZipOrPackageBytes(
    bytes: Uint8Array,
    finalUrl: URL,
    resolved: ResolvedRemoteAssetUrl,
    options: RemoteProjectImportOptions,
    forcedFormat?: "zip" | "fairypackage",
): Promise<BrowserProjectImportResult> {
    let archiveFiles: BrowserWorkspaceFile[];
    try {
        archiveFiles = readZipProjectBytes(bytes);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new RemoteProjectImportError("invalid_project", `归档文件解析失败：${message}`);
    }

    const hasFairyProject = archiveFiles.some((file) => file.path.toLowerCase().endsWith(".fairy"));
    if (forcedFormat === "zip") {
        if (!hasFairyProject) {
            throw new RemoteProjectImportError("invalid_project", "ZIP 压缩包中未找到 .fairy 工程文件。");
        }
        return buildZipProjectResult(archiveFiles, finalUrl, resolved, options);
    }

    if (hasFairyProject && forcedFormat !== "fairypackage") {
        return buildZipProjectResult(archiveFiles, finalUrl, resolved, options);
    }

    const unwrappedPackage = unwrapSingleFairyPackageArchive(archiveFiles);
    if (unwrappedPackage) {
        return buildSinglePackageProjectResult(
            unwrappedPackage.files,
            unwrappedPackage.rootName,
            finalUrl,
            resolved,
            options,
        );
    }

    throw new RemoteProjectImportError(
        "invalid_project",
        forcedFormat === "fairypackage"
            ? "压缩包中未找到根目录 package.xml，不是有效的 .fairypackage 单包。"
            : "压缩包中既未找到 .fairy 工程文件，也未找到有效的 package.xml 单包。",
    );
}

function buildZipProjectResult(
    archiveFiles: BrowserWorkspaceFile[],
    finalUrl: URL,
    resolved: ResolvedRemoteAssetUrl,
    options: RemoteProjectImportOptions,
): BrowserProjectImportResult {
    const fallbackName = deriveRemoteWorkspaceDisplayName(finalUrl.href, options.workspaceName);
    try {
        return createProjectImportResult({
            source: "url",
            sourceName: fallbackName,
            sourceUrl: resolved.normalizedUrl,
            remoteFormat: "zip",
            projectKey: options.projectKey,
            files: archiveFiles,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new RemoteProjectImportError("invalid_project", message);
    }
}

async function buildSinglePackageProjectResult(
    packageFiles: BrowserWorkspaceFile[],
    archiveRootName: string,
    finalUrl: URL,
    resolved: ResolvedRemoteAssetUrl,
    options: RemoteProjectImportOptions,
): Promise<BrowserProjectImportResult> {
    const rawPackageName = options.workspaceName
        || archiveRootName
        || deriveRemoteWorkspaceDisplayName(finalUrl.href)
        || "Imported";
    const packageName = sanitizePackageDirectoryName(rawPackageName);
    const packageXml = packageFiles.find((file) => file.path === "package.xml");
    const packageXmlText = packageXml ? DECODER.decode(packageXml.data) : "";
    const ownerPackageId = /<packageDescription\b[^>]*\bid=["']([A-Za-z0-9]{8})["']/i.exec(packageXmlText)?.[1] || "";

    let missingExternalPackageIds: string[] = [];
    if (options.backend) {
        try {
            const liftedPackage = await readFairyPackageFiles(options.backend, packageFiles) as { id?: string };
            const effectiveOwnerId = String(liftedPackage?.id || ownerPackageId || "");
            if (effectiveOwnerId) {
                missingExternalPackageIds = findTypedPackageExternalDependencyIds(liftedPackage, effectiveOwnerId);
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new RemoteProjectImportError("invalid_project", `单包 .fairypackage 结构校验失败：${message}`);
        }
    } else {
        missingExternalPackageIds = scanPackageExternalDependencyIdsFromFiles(packageFiles);
    }

    const projectId = createStableEightCharId(ownerPackageId || packageName);
    const fairyPath = `${packageName}.fairy`;
    const projectFiles: BrowserWorkspaceFile[] = [
        {
            path: fairyPath,
            data: ENCODER.encode(
                '<?xml version="1.0" encoding="utf-8"?>\n'
                + `<projectDescription id="${projectId}" type="Layabox" version="3.0"/>\n`,
            ),
        },
    ];
    const seenPaths = new Set<string>([fairyPath]);
    for (const file of packageFiles) {
        if (isIgnoredImportRelativePath(file.path)) continue;
        const mappedPath = mapSinglePackageFileToProjectPath(packageName, file.path);
        if (seenPaths.has(mappedPath)) {
            throw new RemoteProjectImportError("invalid_project", `单包文件路径冲突：${mappedPath}`);
        }
        seenPaths.add(mappedPath);
        projectFiles.push({ path: mappedPath, data: file.data });
    }

    return createProjectImportResult({
        source: "url",
        sourceName: options.workspaceName?.trim() || packageName,
        sourceUrl: resolved.normalizedUrl,
        remoteFormat: "fairypackage",
        projectKey: options.projectKey,
        missingExternalPackageIds,
        files: projectFiles,
    });
}

async function importManifestProject(
    manifestBytes: Uint8Array,
    manifestFinalUrl: URL,
    resolved: ResolvedRemoteAssetUrl,
    options: RemoteProjectImportOptions & {
        fetchImpl: typeof fetch;
        base: URL;
        maxEntryBytes: number;
        maxTotalBytes: number;
        maxEntryCount: number;
        timeoutMs: number;
    },
): Promise<BrowserProjectImportResult> {
    if (manifestBytes.byteLength > MANIFEST_MAX_JSON_BYTES) {
        throw new RemoteProjectImportError(
            "size_limit",
            `manifest.json 超过 ${MANIFEST_MAX_JSON_BYTES / 1024 / 1024} MB 上限。`,
        );
    }

    let parsed: unknown;
    try {
        const text = DECODER.decode(stripUtf8Bom(manifestBytes));
        parsed = options.parseManifest
            ? options.parseManifest(text)
            : JSON.parse(text);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new RemoteProjectImportError("invalid_manifest", `manifest.json 解析失败：${message}`);
    }

    const manifest = validateRemoteProjectManifest(parsed, manifestFinalUrl, options);
    const totalFiles = manifest.entries.length;
    const declaredTotalBytes = manifest.entries.every((entry) => typeof entry.bytes === "number")
        ? manifest.entries.reduce((sum, entry) => sum + (entry.bytes || 0), 0)
        : undefined;

    const concurrency = Math.max(1, Math.min(12, options.concurrency ?? MANIFEST_FETCH_CONCURRENCY));
    const files: Array<BrowserWorkspaceFile | null> = new Array(totalFiles).fill(null);
    const internalAbort = new AbortController();
    const onExternalAbort = (): void => internalAbort.abort(options.signal?.reason);
    if (options.signal) {
        if (options.signal.aborted) {
            throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
        }
        options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    let nextIndex = 0;
    let loadedFiles = 0;
    let loadedBytes = 0;
    let firstError: unknown = null;

    const runWorker = async (): Promise<void> => {
        while (!internalAbort.signal.aborted) {
            const index = nextIndex;
            nextIndex += 1;
            if (index >= totalFiles) return;
            const entry = manifest.entries[index];
            try {
                const fetched = await fetchManifestFileWithRetry(entry, manifestFinalUrl, {
                    fetchImpl: options.fetchImpl,
                    base: options.base,
                    maxEntryBytes: options.maxEntryBytes,
                    signal: internalAbort.signal,
                    timeoutMs: options.timeoutMs,
                });
                loadedBytes += fetched.byteLength;
                if (loadedBytes > options.maxTotalBytes) {
                    throw new RemoteProjectImportError(
                        "size_limit",
                        `Manifest 工程总大小超过 ${options.maxTotalBytes / 1024 / 1024} MB 上限。`,
                    );
                }
                if (entry.sha256) {
                    const actualHash = await computeSha256Hex(fetched);
                    if (actualHash !== entry.sha256) {
                        throw new RemoteProjectImportError(
                            "integrity_mismatch",
                            `文件 ${entry.path} 的 SHA-256 校验失败（期望 ${entry.sha256.slice(0, 12)}…，实际 ${actualHash.slice(0, 12)}…）。`,
                        );
                    }
                }
                files[index] = { path: entry.path, data: fetched };
                loadedFiles += 1;
                options.onProgress?.({
                    stage: "fetching_manifest_files",
                    loadedBytes,
                    totalBytes: declaredTotalBytes,
                    loadedFiles,
                    totalFiles,
                    currentPath: entry.path,
                });
            } catch (error) {
                if (!firstError) {
                    firstError = error;
                    internalAbort.abort(error);
                }
                return;
            }
        }
    };

    try {
        await Promise.all(Array.from({ length: Math.min(concurrency, totalFiles) }, () => runWorker()));
    } finally {
        options.signal?.removeEventListener("abort", onExternalAbort);
    }

    if (firstError) {
        if (options.signal?.aborted) {
            throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
        }
        throw firstError;
    }

    const completedFiles = files.filter((file): file is BrowserWorkspaceFile => file !== null);
    const sourceName = options.workspaceName?.trim()
        || manifest.name
        || deriveRemoteWorkspaceDisplayName(manifestFinalUrl.href, undefined, manifest.fairyPath);

    try {
        return createProjectImportResult({
            source: "url",
            sourceName,
            sourceUrl: resolved.normalizedUrl,
            remoteFormat: "manifest",
            projectKey: options.projectKey,
            ...(manifest.packages?.length ? { manifestPackages: manifest.packages } : {}),
            files: completedFiles,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new RemoteProjectImportError("invalid_project", message);
    }
}

interface ValidatedManifestEntry {
    path: string;
    url: URL;
    bytes?: number;
    sha256?: string;
}

function validateRemoteProjectManifest(
    parsed: unknown,
    manifestFinalUrl: URL,
    options: {
        base: URL;
        maxEntryBytes: number;
        maxTotalBytes: number;
        maxEntryCount: number;
    },
): {
    name?: string;
    fairyPath?: string;
    packages?: BrowserWorkspaceManifestPackageSummary[];
    entries: ValidatedManifestEntry[];
} {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new RemoteProjectImportError("invalid_manifest", "manifest.json 必须是 JSON 对象。");
    }
    const record = parsed as Partial<RemoteProjectManifest>;
    if (record.schemaVersion !== 1) {
        throw new RemoteProjectImportError(
            "invalid_manifest",
            `不支持的 manifest schemaVersion：${String(record.schemaVersion ?? "(missing)")}（需要 schemaVersion: 1）。`,
        );
    }
    if (!Array.isArray(record.files) || record.files.length === 0) {
        throw new RemoteProjectImportError("invalid_manifest", "manifest.json 必须包含非空的 files 数组。");
    }
    if (record.files.length > options.maxEntryCount) {
        throw new RemoteProjectImportError(
            "size_limit",
            `manifest.json 文件数量超过 ${options.maxEntryCount} 上限。`,
        );
    }

    let baseUrl: URL;
    if (record.baseUrl !== undefined) {
        if (typeof record.baseUrl !== "string" || !record.baseUrl.trim()) {
            throw new RemoteProjectImportError("invalid_manifest", "manifest.json 中的 baseUrl 必须是非空字符串。");
        }
        try {
            baseUrl = new URL(record.baseUrl, manifestFinalUrl);
        } catch {
            throw new RemoteProjectImportError("invalid_manifest", `manifest.json 中的 baseUrl 无效：${record.baseUrl}`);
        }
    } else {
        baseUrl = new URL("./", manifestFinalUrl);
    }
    assertSameOriginManifestSubresource(baseUrl, manifestFinalUrl, options.base, "baseUrl");
    if (!baseUrl.pathname.endsWith("/")) {
        baseUrl.pathname = `${baseUrl.pathname}/`;
    }

    const entries: ValidatedManifestEntry[] = [];
    const seenPaths = new Set<string>();
    const seenLowerPaths = new Set<string>();
    let declaredTotalBytes = 0;
    let allDeclaredBytes = true;

    for (const rawEntry of record.files) {
        const entryObj: RemoteProjectManifestFileEntry = typeof rawEntry === "string"
            ? { path: rawEntry }
            : (rawEntry && typeof rawEntry === "object" ? rawEntry as RemoteProjectManifestFileEntry : { path: "" });
        const safePath = normalizeSafeRelativeManifestPath(entryObj.path);
        if (isIgnoredImportRelativePath(safePath)) continue;
        const lowerPath = safePath.toLowerCase();
        if (seenPaths.has(safePath) || seenLowerPaths.has(lowerPath)) {
            throw new RemoteProjectImportError("invalid_manifest", `manifest.json 包含重复或大小写冲突路径：${safePath}`);
        }
        seenPaths.add(safePath);
        seenLowerPaths.add(lowerPath);

        let bytes: number | undefined;
        if (entryObj.bytes !== undefined) {
            if (typeof entryObj.bytes !== "number" || !Number.isFinite(entryObj.bytes) || entryObj.bytes < 0) {
                throw new RemoteProjectImportError("invalid_manifest", `manifest.json 中 ${safePath} 的 bytes 字段无效。`);
            }
            if (entryObj.bytes > options.maxEntryBytes) {
                throw new RemoteProjectImportError(
                    "size_limit",
                    `文件 ${safePath} 声明大小超过 ${options.maxEntryBytes / 1024 / 1024} MB 上限。`,
                );
            }
            declaredTotalBytes += entryObj.bytes;
            if (declaredTotalBytes > options.maxTotalBytes) {
                throw new RemoteProjectImportError(
                    "size_limit",
                    `manifest.json 声明总大小超过 ${options.maxTotalBytes / 1024 / 1024} MB 上限。`,
                );
            }
            bytes = entryObj.bytes;
        } else {
            allDeclaredBytes = false;
        }

        let sha256: string | undefined;
        if (entryObj.sha256 !== undefined) {
            const normalizedHash = String(entryObj.sha256).trim().toLowerCase();
            if (!/^[0-9a-f]{64}$/.test(normalizedHash)) {
                throw new RemoteProjectImportError("invalid_manifest", `manifest.json 中 ${safePath} 的 sha256 字段格式无效。`);
            }
            sha256 = normalizedHash;
        }

        let fileUrl: URL;
        if (entryObj.url !== undefined) {
            if (typeof entryObj.url !== "string" || !entryObj.url.trim()) {
                throw new RemoteProjectImportError("invalid_manifest", `manifest.json 中 ${safePath} 的 url 字段无效。`);
            }
            try {
                fileUrl = new URL(entryObj.url, manifestFinalUrl);
            } catch {
                throw new RemoteProjectImportError("invalid_manifest", `manifest.json 中 ${safePath} 的 url 无法解析。`);
            }
        } else {
            const encodedRelative = safePath.split("/").map((segment) => encodeURIComponent(segment)).join("/");
            fileUrl = new URL(encodedRelative, baseUrl);
        }
        assertSameOriginManifestSubresource(fileUrl, manifestFinalUrl, options.base, safePath);

        entries.push({
            path: safePath,
            url: fileUrl,
            ...(bytes !== undefined ? { bytes } : {}),
            ...(sha256 ? { sha256 } : {}),
        });
    }

    if (entries.length === 0) {
        throw new RemoteProjectImportError("invalid_manifest", "manifest.json 中没有可导入的工程文件。");
    }

    if (record.totals !== undefined) {
        if (
            !record.totals
            || typeof record.totals !== "object"
            || !Number.isInteger(record.totals.fileCount)
            || !Number.isInteger(record.totals.totalBytes)
            || record.totals.fileCount !== entries.length
            || (allDeclaredBytes && record.totals.totalBytes !== declaredTotalBytes)
        ) {
            throw new RemoteProjectImportError("invalid_manifest", "manifest.json 的 totals 统计字段与 files 列表不一致。");
        }
    }

    const declaredFairyPath = typeof record.fairyPath === "string" && record.fairyPath.trim()
        ? normalizeSafeRelativeManifestPath(record.fairyPath)
        : undefined;
    if (declaredFairyPath && !seenPaths.has(declaredFairyPath)) {
        throw new RemoteProjectImportError(
            "invalid_manifest",
            `manifest.json 声明的 fairyPath (${declaredFairyPath}) 未出现在 files 列表中。`,
        );
    }
    if (!entries.some((entry) => entry.path.toLowerCase().endsWith(".fairy"))) {
        throw new RemoteProjectImportError("invalid_project", "manifest.json 的 files 列表中未包含 .fairy 工程文件。");
    }

    const packages = Array.isArray(record.packages)
        ? record.packages
            .filter((pkg): pkg is BrowserWorkspaceManifestPackageSummary => (
                Boolean(pkg)
                && typeof pkg === "object"
                && typeof pkg.id === "string"
                && Boolean(pkg.id.trim())
                && typeof pkg.name === "string"
                && Boolean(pkg.name.trim())
                && typeof pkg.componentCount === "number"
                && typeof pkg.resourceCount === "number"
            ))
            .map((pkg) => ({
                id: pkg.id,
                name: pkg.name,
                ...(typeof pkg.publishName === "string" ? { publishName: pkg.publishName } : {}),
                componentCount: pkg.componentCount,
                resourceCount: pkg.resourceCount,
            }))
        : undefined;

    return {
        name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : undefined,
        fairyPath: declaredFairyPath,
        ...(packages?.length ? { packages } : {}),
        entries,
    };
}

async function fetchManifestFileWithRetry(
    entry: ValidatedManifestEntry,
    manifestFinalUrl: URL,
    options: {
        fetchImpl: typeof fetch;
        base: URL;
        maxEntryBytes: number;
        signal: AbortSignal;
        timeoutMs: number;
    },
): Promise<Uint8Array> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const result = await fetchBytesWithBudget(entry.url.href, {
                fetchImpl: options.fetchImpl,
                base: options.base,
                enforceOrigin: manifestFinalUrl.origin,
                maxBytes: options.maxEntryBytes,
                signal: options.signal,
                timeoutMs: options.timeoutMs,
            });
            return result.bytes;
        } catch (error) {
            lastError = error;
            const retryable = attempt === 0
                && !options.signal.aborted
                && error instanceof RemoteProjectImportError
                && (error.code === "network_or_cors" || isRetryableHttpError(error));
            if (!retryable) throw error;
        }
    }
    throw lastError;
}

function isRetryableHttpError(error: RemoteProjectImportError): boolean {
    if (error.code !== "http_error") return false;
    return /\b(?:429|500|502|503|504)\b/.test(error.message);
}

async function fetchBytesWithBudget(
    url: string,
    options: {
        fetchImpl: typeof fetch;
        base: URL;
        enforceOrigin?: string;
        maxBytes: number;
        signal?: AbortSignal;
        timeoutMs: number;
        onProgress?: (loadedBytes: number, totalBytes?: number) => void;
    },
): Promise<{
    bytes: Uint8Array;
    finalUrl: URL;
    contentType: string;
}> {
    const controller = new AbortController();
    let timedOut = false;
    let externallyAborted = false;

    const onExternalAbort = (): void => {
        externallyAborted = true;
        controller.abort(options.signal?.reason);
    };
    if (options.signal) {
        if (options.signal.aborted) {
            throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
        }
        options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort(new Error("Request timed out."));
        }, options.timeoutMs)
        : null;

    try {
        let response: Response;
        try {
            response = await options.fetchImpl(url, {
                method: "GET",
                mode: "cors",
                credentials: "omit",
                redirect: "follow",
                signal: controller.signal,
            });
        } catch (error) {
            if (externallyAborted) {
                throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
            }
            if (timedOut) {
                throw new RemoteProjectImportError(
                    "timeout",
                    `拉取远程资产超时（>${Math.round(options.timeoutMs / 1000)}s）：${url}`,
                );
            }
            if (isAbortError(error)) {
                throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
            }
            throw new RemoteProjectImportError(
                "network_or_cors",
                "无法拉取远程资产：请检查网络连接、确认目标服务器已开启 CORS（Access-Control-Allow-Origin），且 HTTPS 页面未请求 HTTP 地址。",
            );
        }

        const finalUrl = response.url ? new URL(response.url, options.base) : new URL(url, options.base);
        assertSafeRemoteUrl(finalUrl, options.base);
        if (options.enforceOrigin && finalUrl.origin !== options.enforceOrigin) {
            throw new RemoteProjectImportError(
                "unsupported_protocol",
                `manifest 子资源发生跨源重定向（${finalUrl.origin}），已被安全策略拦截。`,
            );
        }

        if (!response.ok) {
            throw new RemoteProjectImportError(
                "http_error",
                `远程服务器返回 HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}：${finalUrl.pathname}`,
            );
        }

        const contentType = response.headers?.get("content-type") || "";
        const rawContentLength = response.headers?.get("content-length");
        const parsedContentLength = rawContentLength ? Number(rawContentLength) : NaN;
        const totalBytes = Number.isFinite(parsedContentLength) && parsedContentLength > 0
            ? parsedContentLength
            : undefined;
        if (totalBytes !== undefined && totalBytes > options.maxBytes) {
            controller.abort();
            throw new RemoteProjectImportError(
                "size_limit",
                `远程文件大小（${(totalBytes / 1024 / 1024).toFixed(1)} MB）超过 ${options.maxBytes / 1024 / 1024} MB 上限。`,
            );
        }

        const bytes = await readResponseBytesWithLimit(
            response,
            options.maxBytes,
            totalBytes,
            options.onProgress,
        );
        return { bytes, finalUrl, contentType };
    } catch (error) {
        if (error instanceof RemoteProjectImportError) throw error;
        if (externallyAborted || isAbortError(error)) {
            throw new RemoteProjectImportError("cancelled", "URL import was cancelled.");
        }
        if (timedOut) {
            throw new RemoteProjectImportError(
                "timeout",
                `拉取远程资产超时（>${Math.round(options.timeoutMs / 1000)}s）：${url}`,
            );
        }
        throw new RemoteProjectImportError(
            "network_or_cors",
            error instanceof Error ? error.message : String(error),
        );
    } finally {
        if (timer !== null) clearTimeout(timer);
        options.signal?.removeEventListener("abort", onExternalAbort);
    }
}

async function readResponseBytesWithLimit(
    response: Response,
    maxBytes: number,
    totalBytes: number | undefined,
    onProgress?: (loadedBytes: number, totalBytes?: number) => void,
): Promise<Uint8Array> {
    if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let loadedBytes = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;
                loadedBytes += value.byteLength;
                if (loadedBytes > maxBytes) {
                    await reader.cancel().catch(() => undefined);
                    throw new RemoteProjectImportError(
                        "size_limit",
                        `远程文件大小超过 ${maxBytes / 1024 / 1024} MB 上限。`,
                    );
                }
                chunks.push(value);
                onProgress?.(loadedBytes, totalBytes);
            }
        } finally {
            reader.releaseLock();
        }
        const merged = new Uint8Array(loadedBytes);
        let offset = 0;
        for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return merged;
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
        throw new RemoteProjectImportError(
            "size_limit",
            `远程文件大小超过 ${maxBytes / 1024 / 1024} MB 上限。`,
        );
    }
    const bytes = new Uint8Array(buffer);
    onProgress?.(bytes.byteLength, totalBytes ?? bytes.byteLength);
    return bytes;
}

function unwrapSingleFairyPackageArchive(
    files: BrowserWorkspaceFile[],
): { files: BrowserWorkspaceFile[]; rootName: string } | null {
    if (files.some((file) => file.path === "package.xml")) {
        return { files, rootName: "" };
    }
    const topSegments = new Set<string>();
    for (const file of files) {
        const first = file.path.split("/")[0];
        if (!first) return null;
        topSegments.add(first);
    }
    if (topSegments.size !== 1) return null;
    const [rootName] = [...topSegments];
    const prefix = `${rootName}/`;
    const stripped = files
        .filter((file) => file.path.startsWith(prefix))
        .map((file) => ({ path: file.path.slice(prefix.length), data: file.data }))
        .filter((file) => Boolean(file.path));
    if (!stripped.some((file) => file.path === "package.xml")) return null;
    return { files: stripped, rootName };
}

function mapSinglePackageFileToProjectPath(packageName: string, path: string): string {
    const descriptor = /^package_([^/]+)\.xml$/i.exec(path);
    if (descriptor) {
        assertSafeBranchSegment(descriptor[1]);
        return `assets_${descriptor[1]}/${packageName}/package_branch.xml`;
    }
    const branchAsset = /^assets_([^/]+)\/(.+)$/i.exec(path);
    if (branchAsset) {
        assertSafeBranchSegment(branchAsset[1]);
        return `assets_${branchAsset[1]}/${packageName}/${branchAsset[2]}`;
    }
    return `assets/${packageName}/${path}`;
}

function assertSafeBranchSegment(branch: string): void {
    if (!branch || branch === "." || branch === ".." || /[\\/:]/.test(branch)) {
        throw new RemoteProjectImportError("invalid_project", `单包包含非法分支名称：${branch || "(empty)"}`);
    }
}

function sanitizePackageDirectoryName(value: string): string {
    const cleaned = String(value || "")
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
        .replace(/^\.+|\.+$/g, "")
        .trim();
    return cleaned || "Imported";
}

function createStableEightCharId(seed: string): string {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let index = 0; index < seed.length; index += 1) {
        const code = seed.charCodeAt(index);
        h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ (code + index), 0x85ebca6b) >>> 0;
    }
    const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
    let result = "";
    let state = (BigInt(h1) << 32n) | BigInt(h2);
    for (let i = 0; i < 8; i += 1) {
        result += alphabet[Number(state % 36n)];
        state = state / 36n + BigInt(i + 7);
    }
    return result;
}

function assertSafeRemoteUrl(target: URL, base: URL): void {
    if (target.username || target.password) {
        throw new RemoteProjectImportError("invalid_url", "安全策略禁止在 URL 中内嵌账号或密码凭据。");
    }
    if (target.protocol === "https:") return;
    if (target.protocol === "http:") {
        if (isLoopbackHost(target.hostname)) return;
        if (base.protocol === "http:" && target.origin === base.origin) return;
        throw new RemoteProjectImportError(
            "unsupported_protocol",
            base.protocol === "https:"
                ? "HTTPS 页面不允许加载外部 HTTP 工程资源（Mixed Content 限制），请改用 HTTPS 地址。"
                : "远程工程仅支持 HTTPS 地址（本地开发允许 http://localhost / 127.0.0.1）。",
        );
    }
    throw new RemoteProjectImportError(
        "unsupported_protocol",
        `不支持的协议 "${target.protocol}"：远程工程仅允许 HTTPS 或同源路径。`,
    );
}

function assertSameOriginManifestSubresource(
    target: URL,
    manifestFinalUrl: URL,
    base: URL,
    label: string,
): void {
    assertSafeRemoteUrl(target, base);
    if (target.origin !== manifestFinalUrl.origin) {
        throw new RemoteProjectImportError(
            "invalid_manifest",
            `manifest.json 中的 ${label} 指向了不同来源 (${target.origin})，出于安全策略仅允许同源子资源。`,
        );
    }
}

function normalizeSafeRelativeManifestPath(rawPath: string): string {
    const value = String(rawPath || "").trim();
    if (!value || value.includes("\0") || /^[\\/]/.test(value) || /^[A-Za-z]:/.test(value)) {
        throw new RemoteProjectImportError("invalid_manifest", `manifest.json 包含非法路径：${value || "(empty)"}`);
    }
    const segments = value.replace(/\\/g, "/").split("/");
    if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
        throw new RemoteProjectImportError("invalid_manifest", `manifest.json 包含不安全的相对路径：${value}`);
    }
    return segments.join("/");
}

function normalizeTrustedOriginSet(values: Iterable<string>): Set<string> {
    const set = new Set<string>();
    for (const raw of values) {
        for (const origin of parseTrustedAssetOrigins(raw)) {
            set.add(origin);
        }
    }
    return set;
}

function isLoopbackHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

function hasZipMagic(bytes: Uint8Array): boolean {
    if (bytes.byteLength < 4) return false;
    return bytes[0] === 0x50
        && bytes[1] === 0x4b
        && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
}

function looksLikeJsonObject(bytes: Uint8Array): boolean {
    const stripped = stripUtf8Bom(bytes);
    for (let i = 0; i < Math.min(stripped.byteLength, 256); i += 1) {
        const ch = stripped[i];
        if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) continue;
        return ch === 0x7b; // '{'
    }
    return false;
}

function looksLikeHtmlDocument(bytes: Uint8Array, contentType: string): boolean {
    const sample = DECODER.decode(stripUtf8Bom(bytes.subarray(0, 512))).trimStart().toLowerCase();
    if (sample.startsWith("<!doctype html") || sample.startsWith("<html") || sample.startsWith("<head") || sample.startsWith("<body")) {
        return true;
    }
    return contentType.toLowerCase().includes("text/html") && sample.startsWith("<");
}

function stripUtf8Bom(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return bytes.subarray(3);
    }
    return bytes;
}

function isAbortError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    return (error as { name?: unknown }).name === "AbortError";
}

function safeDecodeUriComponent(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
    if (typeof crypto === "undefined" || !crypto.subtle) {
        throw new RemoteProjectImportError("integrity_mismatch", "当前运行环境不支持 Web Crypto SHA-256 校验。");
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest("SHA-256", copy);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
