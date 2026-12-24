import type { BrowserRemoteProjectFormat } from "../model/BrowserWorkspace";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotComponent,
    ProjectSnapshotPackage,
} from "../model/ProjectSnapshot";

export interface UrlLaunchAssetRequest {
    rawAsset: string;
    format?: BrowserRemoteProjectFormat;
    invalidFormat?: string;
    pkg?: string;
    com?: string;
    name?: string;
    projectKey?: string;
    refresh: boolean;
}

export interface DeepLinkTargetResolution {
    packageId?: string;
    packageName?: string;
    componentId?: string;
    componentName?: string;
    warning?: string;
}

const VALID_REMOTE_FORMATS = new Set<BrowserRemoteProjectFormat>([
    "zip",
    "manifest",
    "fairypackage",
]);

export function parseUrlLaunchAssetRequest(search: string): UrlLaunchAssetRequest | null {
    const trimmed = String(search || "").trim();
    if (!trimmed) return null;
    const params = new URLSearchParams(trimmed.startsWith("?") ? trimmed : `?${trimmed}`);
    const rawAsset = (params.get("asset") || "").trim();
    if (!rawAsset) return null;

    const rawFormat = (params.get("format") || "").trim().toLowerCase();
    let format: BrowserRemoteProjectFormat | undefined;
    let invalidFormat: string | undefined;
    if (rawFormat) {
        if (VALID_REMOTE_FORMATS.has(rawFormat as BrowserRemoteProjectFormat)) {
            format = rawFormat as BrowserRemoteProjectFormat;
        } else {
            invalidFormat = rawFormat;
        }
    }

    const pkg = (params.get("pkg") || "").trim() || undefined;
    const com = (params.get("com") || "").trim() || undefined;
    const name = (params.get("name") || "").trim() || undefined;
    const projectKey = (params.get("projectKey") || "").trim() || undefined;
    const rawRefresh = (params.get("refresh") || "").trim().toLowerCase();
    const refresh = rawRefresh === "1" || rawRefresh === "true" || rawRefresh === "yes";

    return {
        rawAsset,
        ...(format ? { format } : {}),
        ...(invalidFormat ? { invalidFormat } : {}),
        ...(pkg ? { pkg } : {}),
        ...(com ? { com } : {}),
        ...(name ? { name } : {}),
        ...(projectKey ? { projectKey } : {}),
        refresh,
    };
}

export function readWindowUrlLaunchAssetRequest(): UrlLaunchAssetRequest | null {
    if (typeof window === "undefined" || typeof window.location?.search !== "string") {
        return null;
    }
    return parseUrlLaunchAssetRequest(window.location.search);
}

export function stripOneShotUrlLaunchParams(
    locationLike: { href: string; search: string } | undefined = typeof window !== "undefined" ? window.location : undefined,
    historyLike: { replaceState?: (data: unknown, unused: string, url?: string | URL | null) => void } | undefined = typeof window !== "undefined" ? window.history : undefined,
): boolean {
    if (!locationLike || !historyLike || typeof historyLike.replaceState !== "function") {
        return false;
    }
    const url = new URL(locationLike.href);
    if (!url.searchParams.has("refresh")) return false;
    url.searchParams.delete("refresh");
    try {
        historyLike.replaceState(null, "", url.toString());
        return true;
    } catch {
        return false;
    }
}

export function resolveDeepLinkTarget(
    snapshot: EditorProjectSnapshot | null,
    target: { pkg?: string; com?: string },
): DeepLinkTargetResolution {
    const rawPkg = target.pkg?.trim() || "";
    const rawCom = target.com?.trim() || "";
    if (!snapshot || (!rawPkg && !rawCom)) return {};

    let pkgQuery = rawPkg;
    let comQuery = rawCom;

    // Support ui://<pkgId><resId> or ui://<pkgId>/<resId> or <pkgName>/<comPath> when pkg is omitted.
    if (!pkgQuery && comQuery) {
        const uiUri = /^ui:\/\/([A-Za-z0-9]{8})(?:\/)?(.+)$/i.exec(comQuery);
        if (uiUri) {
            pkgQuery = uiUri[1];
            comQuery = uiUri[2];
        } else if (comQuery.includes("/")) {
            const slashIndex = comQuery.indexOf("/");
            const prefix = comQuery.slice(0, slashIndex).trim();
            const rest = comQuery.slice(slashIndex + 1).trim();
            if (prefix && rest && findPackage(snapshot.packages, prefix)) {
                pkgQuery = prefix;
                comQuery = rest;
            }
        }
    }

    let matchedPackage: ProjectSnapshotPackage | undefined;
    if (pkgQuery) {
        matchedPackage = findPackage(snapshot.packages, pkgQuery);
        if (!matchedPackage) {
            return {
                warning: `工程已打开，但未找到指定包 "${pkgQuery}"，已打开默认视图。`,
            };
        }
    } else if (comQuery && snapshot.packages.length === 1) {
        matchedPackage = snapshot.packages[0];
    }

    if (!comQuery) {
        return matchedPackage
            ? { packageId: matchedPackage.id, packageName: matchedPackage.name }
            : {};
    }

    if (matchedPackage) {
        const matchedComponent = findComponent(matchedPackage.components, comQuery);
        if (matchedComponent) {
            return {
                packageId: matchedPackage.id,
                packageName: matchedPackage.name,
                componentId: matchedComponent.id,
                componentName: matchedComponent.name,
            };
        }
        return {
            packageId: matchedPackage.id,
            packageName: matchedPackage.name,
            warning: `工程已打开并定位到包 "${matchedPackage.name}"，但未找到组件 "${comQuery}"。`,
        };
    }

    // No pkg provided and multiple packages exist: search across packages if unambiguous or first exact hit.
    const hits: Array<{ pkg: ProjectSnapshotPackage; com: ProjectSnapshotComponent }> = [];
    for (const pkg of snapshot.packages) {
        const found = findComponent(pkg.components, comQuery);
        if (found) hits.push({ pkg, com: found });
    }
    if (hits.length > 0) {
        return {
            packageId: hits[0].pkg.id,
            packageName: hits[0].pkg.name,
            componentId: hits[0].com.id,
            componentName: hits[0].com.name,
        };
    }
    return {
        warning: `工程已打开，但未找到指定组件 "${comQuery}"，已打开默认视图。`,
    };
}

function findPackage(
    packages: ProjectSnapshotPackage[],
    query: string,
): ProjectSnapshotPackage | undefined {
    const exactId = packages.find((pkg) => pkg.id === query);
    if (exactId) return exactId;
    const exactName = packages.find((pkg) => pkg.name === query);
    if (exactName) return exactName;
    const lower = query.toLowerCase();
    return packages.find((pkg) => pkg.name.toLowerCase() === lower || pkg.publishName?.toLowerCase() === lower);
}

function findComponent(
    components: ProjectSnapshotComponent[],
    query: string,
): ProjectSnapshotComponent | undefined {
    const exactId = components.find((com) => com.id === query);
    if (exactId) return exactId;

    const normalizedQuery = normalizeComponentLookupPath(query);
    const exactPath = components.find((com) => normalizeComponentFullPath(com) === normalizedQuery);
    if (exactPath) return exactPath;

    const exactName = components.find((com) => com.name === query || stripXmlSuffix(com.name) === normalizedQuery);
    if (exactName) return exactName;

    const lowerPath = normalizedQuery.toLowerCase();
    const ciPath = components.find((com) => normalizeComponentFullPath(com).toLowerCase() === lowerPath);
    if (ciPath) return ciPath;

    const lowerQuery = stripXmlSuffix(query).toLowerCase();
    return components.find((com) => stripXmlSuffix(com.name).toLowerCase() === lowerQuery);
}

function normalizeComponentFullPath(component: ProjectSnapshotComponent): string {
    const folder = String(component.path || "/")
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "");
    const name = stripXmlSuffix(component.name);
    return folder ? `${folder}/${name}` : name;
}

function normalizeComponentLookupPath(value: string): string {
    return stripXmlSuffix(
        String(value || "")
            .replace(/\\/g, "/")
            .replace(/^\/+|\/+$/g, "")
            .replace(/\/+/g, "/"),
    );
}

function stripXmlSuffix(value: string): string {
    return value.replace(/\.xml$/i, "");
}
