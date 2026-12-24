import type { BrowserWorkspaceFile } from "../model/BrowserWorkspace";
import {
    createProjectImportResult,
    isIgnoredImportRelativePath,
    type BrowserProjectImportResult,
} from "./BrowserProjectImport";
import {
    findTypedPackageExternalDependencyIds,
    readFairyPackageFiles,
} from "./FairyPackageTransfer";
import {
    RemoteProjectImportError,
    deriveRemoteWorkspaceDisplayName,
    type RemoteProjectImportOptions,
    type ResolvedRemoteAssetUrl,
} from "./RemoteProjectImportTypes";

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: false });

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

export async function buildSinglePackageProjectResult(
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

export function unwrapSingleFairyPackageArchive(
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
