import type {
    BrowserRemoteProjectFormat,
    BrowserWorkspaceManifestPackageSummary,
} from "../model/BrowserWorkspace";
import type { FairyPackageBackendModule } from "./FairyPackageTransfer";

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

export interface ValidatedManifestEntry {
    path: string;
    url: URL;
    bytes?: number;
    sha256?: string;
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

export function assertSafeRemoteUrl(target: URL, base: URL): void {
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

export function assertSameOriginManifestSubresource(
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

export function normalizeSafeRelativeManifestPath(rawPath: string): string {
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

export function isLoopbackHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

export function stripUtf8Bom(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return bytes.subarray(3);
    }
    return bytes;
}

export function safeDecodeUriComponent(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}
