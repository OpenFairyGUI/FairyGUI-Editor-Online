import type { BrowserWorkspaceManifestPackageSummary } from "../model/BrowserWorkspace";
import { isIgnoredImportRelativePath } from "./BrowserProjectImport";
import {
    RemoteProjectImportError,
    assertSameOriginManifestSubresource,
    normalizeSafeRelativeManifestPath,
    type RemoteProjectManifest,
    type RemoteProjectManifestFileEntry,
    type ValidatedManifestEntry,
} from "./RemoteProjectImportTypes";

export function validateRemoteProjectManifest(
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
