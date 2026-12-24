import type {
    BrowserRemoteProjectFormat,
    BrowserWorkspaceFile,
} from "../model/BrowserWorkspace";
import {
    computeSha256Hex as computeWebCryptoSha256Hex,
    isWebCryptoSha256Available,
} from "./BrowserCryptoUtils";
import {
    createProjectImportResult,
    PROJECT_IMPORT_MAX_ARCHIVE_BYTES,
    PROJECT_IMPORT_MAX_ENTRY_BYTES,
    PROJECT_IMPORT_MAX_ENTRY_COUNT,
    PROJECT_IMPORT_MAX_TOTAL_BYTES,
    readZipProjectBytes,
    type BrowserProjectImportResult,
} from "./BrowserProjectImport";
import {
    RemoteProjectImportError,
    assertSafeRemoteUrl,
    deriveRemoteWorkspaceDisplayName,
    stripUtf8Bom,
    type RemoteProjectImportErrorCode,
    type RemoteProjectImportOptions,
    type RemoteProjectImportProgress,
    type RemoteProjectManifest,
    type RemoteProjectManifestFileEntry,
    type RemoteProjectManifestFileRole,
    type ResolvedRemoteAssetUrl,
    type ValidatedManifestEntry,
} from "./RemoteProjectImportTypes";
import { validateRemoteProjectManifest } from "./RemoteProjectManifestSupport";
import {
    buildSinglePackageProjectResult,
    scanPackageExternalDependencyIdsFromFiles,
    unwrapSingleFairyPackageArchive,
} from "./RemoteSinglePackageSupport";

export {
    RemoteProjectImportError,
    deriveRemoteWorkspaceDisplayName,
    scanPackageExternalDependencyIdsFromFiles,
    type RemoteProjectImportErrorCode,
    type RemoteProjectImportOptions,
    type RemoteProjectImportProgress,
    type RemoteProjectManifest,
    type RemoteProjectManifestFileEntry,
    type RemoteProjectManifestFileRole,
    type ResolvedRemoteAssetUrl,
};

const DECODER = new TextDecoder("utf-8", { fatal: false });
const MANIFEST_MAX_JSON_BYTES = 8 * 1024 * 1024;
const MANIFEST_FETCH_CONCURRENCY = 6;
const DEFAULT_REMOTE_FETCH_TIMEOUT_MS = 60_000;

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

function normalizeTrustedOriginSet(values: Iterable<string>): Set<string> {
    const set = new Set<string>();
    for (const raw of values) {
        for (const origin of parseTrustedAssetOrigins(raw)) {
            set.add(origin);
        }
    }
    return set;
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

function isAbortError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    return (error as { name?: unknown }).name === "AbortError";
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
    if (!isWebCryptoSha256Available()) {
        throw new RemoteProjectImportError("integrity_mismatch", "当前运行环境不支持 Web Crypto SHA-256 校验。");
    }
    return computeWebCryptoSha256Hex(bytes);
}
