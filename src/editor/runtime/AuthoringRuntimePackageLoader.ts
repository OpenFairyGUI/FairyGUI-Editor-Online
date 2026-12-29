import type {
    BrowserLiveComponentPreviewData,
    BrowserLiveComponentPreviewResult,
    CompiledPreviewPackageSnapshot,
} from "../model/BrowserLiveSession";
import {
    getRuntimeAssetVersion,
    withRuntimeAssetVersion,
} from "../services/RuntimeAssetUrls";
import {
    createSpineTempletFromBundle,
    resolveRawSpineBundle,
    type LoadedSpineTempletHandle,
} from "./SpineRuntimeLoader";

export type AuthoringRuntimePackageLoadStatus = "loaded" | "unavailable" | "failed";
export type AuthoringRuntimePackageSource = "workspace" | "static" | "live_preview";

export interface AuthoringRuntimePackageLoadResult {
    ok: boolean;
    packageName: string;
    status: AuthoringRuntimePackageLoadStatus;
    source?: AuthoringRuntimePackageSource;
    sourceRevision: string;
    message: string;
    durationMs?: number;
    packageCount?: number;
    warnings?: string[];
}

export interface AuthoringLivePreviewTarget {
    packageId: string;
    componentResourceId: string;
    forceCompile?: boolean;
}

export type AuthoringLivePreviewCompiler = (
    selector: { packageId: string; componentResourceId: string },
) => Promise<BrowserLiveComponentPreviewResult>;

export interface AuthoringRuntimeWorkspaceStorage {
    readFile(filePath: string): Promise<string>;
    readFileRaw(filePath: string): Promise<Uint8Array>;
    exists(filePath: string): Promise<boolean>;
    join(...paths: string[]): string;
}

export interface AuthoringRuntimeWorkspaceSource {
    adapter: AuthoringRuntimeWorkspaceStorage;
    revision: string;
}

export type AuthoringRuntimeWorkspaceSourceResolver = () => AuthoringRuntimeWorkspaceSource | null;

interface AuthoringRuntimePackageManifest {
    schemaVersion: 1;
    source: {
        projectId: string;
    };
    packages: AuthoringRuntimePackageManifestEntry[];
}

interface AuthoringRuntimePackageManifestEntry {
    packageId: string;
    packageName: string;
    publishName: string;
    resourceKey: string;
    files?: string[];
}

interface RuntimePackageCandidate {
    source: AuthoringRuntimePackageSource;
    sourceRevision: string;
    manifest: AuthoringRuntimePackageManifest;
    entry: AuthoringRuntimePackageManifestEntry;
    workspace?: {
        adapter: AuthoringRuntimeWorkspaceStorage;
        rootPath: string;
    };
}

interface RuntimePackageLease {
    token: string;
    projectId: string;
    sourceKey: string;
    blobUrls: string[];
    spineHandles: LoadedSpineTempletHandle[];
}

const MANIFEST_URLS = [
    "resources/editor/authoring-runtime/manifest.json",
    "assets/resources/editor/authoring-runtime/manifest.json",
];
const RUNTIME_PACKAGE_REQUEST_SUPERSEDED = "Runtime package request was superseded.";
const STATIC_PACKAGE_LOAD_TIMEOUT_MS = 15_000;

export const AUTHORING_RUNTIME_WORKSPACE_ROOT = ".fairygui-runtime";
export const AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH = `${AUTHORING_RUNTIME_WORKSPACE_ROOT}/manifest.json`;

/**
 * Loads prepared FairyGUI packages for the active authoring project. A workspace
 * bundle may come from import or the current OpenFairyGUI browser publisher.
 */
export class AuthoringRuntimePackageLoader {
    private staticManifestPromise: Promise<AuthoringRuntimePackageManifest> | null = null;
    private workspaceManifestPromise: {
        revision: string;
        promise: Promise<AuthoringRuntimePackageManifest | null>;
    } | null = null;
    private packageLoads = new Map<string, Promise<AuthoringRuntimePackageLoadResult>>();
    private leases = new Map<string, RuntimePackageLease>();
    private pendingPackages = new Set<{
        pkg: fgui.UIPackage;
        blobUrls: string[];
        spineHandles: LoadedSpineTempletHandle[];
    }>();
    private lifecycleRevision = 0;
    private livePreviewSequence = 0;
    private livePreviewRequestId = 0;
    private activeLivePreviewKey = "";
    private inFlightLivePreview: {
        key: string;
        requestRevision: number;
        promise: Promise<AuthoringRuntimePackageLoadResult>;
    } | null = null;
    private livePreviewMountChain: Promise<void> = Promise.resolve();
    private observedWorkspaceRevision: string | null = null;
    private resolvedSourceRevision = "static";

    constructor(
        private readonly resolveWorkspaceSource: AuthoringRuntimeWorkspaceSourceResolver = () => null,
        private readonly compileLivePreview?: AuthoringLivePreviewCompiler,
        private readonly getLivePreviewRevision?: () => string | number,
    ) {}

    getSourceRevision(): string {
        const revision = this.resolveWorkspaceSource()?.revision ?? null;
        return revision === this.observedWorkspaceRevision
            ? this.resolvedSourceRevision
            : revision === null
                ? "static"
                : `workspace:${revision}`;
    }

    reset(): void {
        this.lifecycleRevision += 1;
        this.livePreviewRequestId += 1;
        this.activeLivePreviewKey = "";
        this.inFlightLivePreview = null;
        this.staticManifestPromise = null;
        this.workspaceManifestPromise = null;
        this.observedWorkspaceRevision = null;
        this.resolvedSourceRevision = "static";
        this.packageLoads.clear();
        for (const pending of [...this.pendingPackages]) {
            this.discardPackage(pending.pkg, pending.blobUrls, pending.spineHandles);
        }
        this.pendingPackages.clear();
        for (const [packageName, lease] of this.leases) {
            this.releaseLease(packageName, lease);
        }
    }

    async ensureLoaded(
        projectId: string,
        packageName: string,
        retrySourceChange = true,
        livePreviewTarget?: AuthoringLivePreviewTarget,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        const requestRevision = this.lifecycleRevision;
        this.releasePackagesForOtherProjects(projectId);

        if (livePreviewTarget?.forceCompile && this.compileLivePreview) {
            return await this.loadLiveCompiledPreview(projectId, packageName, livePreviewTarget, requestRevision);
        }

        if (livePreviewTarget && !livePreviewTarget.forceCompile && this.compileLivePreview) {
            const currentLiveRev = this.getLivePreviewRevision?.();
            if (currentLiveRev !== undefined) {
                const expectedKey = `${projectId}:${String(currentLiveRev)}:${livePreviewTarget.packageId}:${livePreviewTarget.componentResourceId}`;
                const existingLease = this.leases.get(packageName);
                if (this.activeLivePreviewKey === expectedKey && existingLease?.sourceKey.startsWith("live_preview:")) {
                    return this.loaded(
                        packageName,
                        "Matching live-compiled preview package is already available.",
                        "live_preview",
                        existingLease.sourceKey,
                    );
                }
                if (
                    this.inFlightLivePreview
                    && this.inFlightLivePreview.key === expectedKey
                    && this.inFlightLivePreview.requestRevision === requestRevision
                ) {
                    return await this.inFlightLivePreview.promise;
                }
            }
        }

        let candidate: RuntimePackageCandidate | null;
        try {
            candidate = await this.resolveCandidate(projectId, packageName, requestRevision);
        } catch (error) {
            if (livePreviewTarget && this.compileLivePreview) {
                return await this.loadLiveCompiledPreview(projectId, packageName, livePreviewTarget, requestRevision);
            }
            return this.failed(packageName, this.formatError(error), undefined, this.getSourceRevision());
        }

        if (!candidate) {
            if (livePreviewTarget && this.compileLivePreview) {
                return await this.loadLiveCompiledPreview(projectId, packageName, livePreviewTarget, requestRevision);
            }
            return this.unavailable(
                packageName,
                "No prepared runtime package matches the current authoring project. Import a .fairygui-runtime bundle for this project.",
                undefined,
                this.getSourceRevision(),
            );
        }

        if (requestRevision !== this.lifecycleRevision) {
            return this.unavailable(
                packageName,
                RUNTIME_PACKAGE_REQUEST_SUPERSEDED,
                candidate.source,
                candidate.sourceRevision,
            );
        }

        const sourceKey = this.createSourceKey(projectId, candidate);
        const currentLease = this.leases.get(packageName);
        if (currentLease?.sourceKey === sourceKey) {
            return this.loaded(
                packageName,
                "Matching runtime package is already available.",
                candidate.source,
                candidate.sourceRevision,
            );
        }
        if (currentLease) {
            if (currentLease.sourceKey.startsWith("live_preview:")) {
                this.activeLivePreviewKey = "";
            }
            this.releaseLease(packageName, currentLease);
        }

        const existing = fgui.UIPackage.getByName(packageName);
        if (existing) {
            return this.failed(
                packageName,
                `Runtime package name ${packageName} conflicts with a package outside the authoring preview lifecycle.`,
                candidate.source,
                candidate.sourceRevision,
            );
        }

        let task = this.packageLoads.get(sourceKey);
        if (!task) {
            task = candidate.source === "workspace"
                ? this.loadWorkspacePackage(projectId, candidate, sourceKey, requestRevision)
                : this.loadStaticPackage(projectId, candidate, sourceKey, requestRevision);
            this.packageLoads.set(sourceKey, task);
        }

        const result = await task;
        if (!result.ok) {
            this.packageLoads.delete(sourceKey);
            if (
                retrySourceChange
                && result.message === RUNTIME_PACKAGE_REQUEST_SUPERSEDED
                && requestRevision === this.lifecycleRevision
                && candidate.sourceRevision !== this.getSourceRevision()
            ) {
                return await this.ensureLoaded(projectId, packageName, false, livePreviewTarget);
            }
            if (
                candidate.source === "static"
                && livePreviewTarget
                && this.compileLivePreview
                && requestRevision === this.lifecycleRevision
                && result.message !== RUNTIME_PACKAGE_REQUEST_SUPERSEDED
            ) {
                return await this.loadLiveCompiledPreview(projectId, packageName, livePreviewTarget, requestRevision);
            }
        }
        return result;
    }

    private async loadLiveCompiledPreview(
        projectId: string,
        packageName: string,
        target: AuthoringLivePreviewTarget,
        requestRevision: number,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        if (!this.compileLivePreview) {
            return this.unavailable(packageName, "Live component preview compiler is unavailable.");
        }
        const currentLiveRev = this.getLivePreviewRevision?.();
        const expectedKey = currentLiveRev !== undefined
            ? `${projectId}:${String(currentLiveRev)}:${target.packageId}:${target.componentResourceId}`
            : "";
        if (!target.forceCompile && expectedKey) {
            const existingLease = this.leases.get(packageName);
            if (this.activeLivePreviewKey === expectedKey && existingLease?.sourceKey.startsWith("live_preview:")) {
                return this.loaded(
                    packageName,
                    "Matching live-compiled preview package is already available.",
                    "live_preview",
                    existingLease.sourceKey,
                );
            }
            if (
                this.inFlightLivePreview
                && this.inFlightLivePreview.key === expectedKey
                && this.inFlightLivePreview.requestRevision === requestRevision
            ) {
                return await this.inFlightLivePreview.promise;
            }
        }

        const liveRequestId = ++this.livePreviewRequestId;
        const compiler = this.compileLivePreview;
        const run = (async (): Promise<AuthoringRuntimePackageLoadResult> => {
            const compiled = await compiler({
                packageId: target.packageId,
                componentResourceId: target.componentResourceId,
            });
            if (requestRevision !== this.lifecycleRevision || liveRequestId !== this.livePreviewRequestId) {
                return this.unavailable(packageName, RUNTIME_PACKAGE_REQUEST_SUPERSEDED, "live_preview");
            }
            if (!compiled.ok) {
                return this.failed(packageName, compiled.message, "live_preview");
            }
            return await this.enqueueLivePreviewMount(
                projectId,
                packageName,
                compiled.data,
                requestRevision,
                liveRequestId,
            );
        })();
        if (!target.forceCompile && expectedKey) {
            const entry = { key: expectedKey, requestRevision, promise: run };
            this.inFlightLivePreview = entry;
            void run.finally(() => {
                if (this.inFlightLivePreview === entry) {
                    this.inFlightLivePreview = null;
                }
            });
        }
        return await run;
    }

    private enqueueLivePreviewMount(
        projectId: string,
        packageName: string,
        preview: BrowserLiveComponentPreviewData,
        requestRevision: number,
        liveRequestId: number,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        const task = this.livePreviewMountChain.then(() => {
            if (requestRevision !== this.lifecycleRevision || liveRequestId !== this.livePreviewRequestId) {
                return this.unavailable(packageName, RUNTIME_PACKAGE_REQUEST_SUPERSEDED, "live_preview");
            }
            return this.mountCompiledPreviewPackages(
                projectId,
                packageName,
                preview,
                requestRevision,
                liveRequestId,
            );
        });
        this.livePreviewMountChain = task.then(() => undefined, () => undefined);
        return task;
    }

    private async mountCompiledPreviewPackages(
        projectId: string,
        packageName: string,
        preview: BrowserLiveComponentPreviewData,
        requestRevision: number,
        liveRequestId: number,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        const sequence = ++this.livePreviewSequence;
        const sourceRevision = `live_preview:${preview.revision}:${preview.target.packageId}:${preview.target.componentResourceId}:${sequence}`;
        const liveRevision = this.getLivePreviewRevision
            ? String(this.getLivePreviewRevision())
            : String(preview.revision);
        const targetKey = `${projectId}:${liveRevision}:${preview.target.packageId}:${preview.target.componentResourceId}`;

        // Release previously mounted live-preview leases and any loader-owned leases matching incoming package names.
        const incomingNames = new Set(preview.packages.map((pkg) => pkg.packageName));
        for (const [leasedName, lease] of [...this.leases.entries()]) {
            if (lease.sourceKey.startsWith("live_preview:") || incomingNames.has(leasedName)) {
                this.releaseLease(leasedName, lease);
            }
        }

        // Guard against colliding with shell-owned packages (e.g., Basic/Builder) outside loader leases.
        for (const compiledPkg of preview.packages) {
            const external = fgui.UIPackage.getByName(compiledPkg.packageName);
            if (external) {
                return this.failed(
                    packageName,
                    `即时编译预览的包名 ${compiledPkg.packageName} 与编辑器壳 UI 包冲突，无法挂载。`,
                    "live_preview",
                    sourceRevision,
                );
            }
        }

        const mounted: Array<{
            compiledPkg: CompiledPreviewPackageSnapshot;
            pkg: fgui.UIPackage;
            blobUrls: string[];
            spineHandles: LoadedSpineTempletHandle[];
            sourceKey: string;
        }> = [];
        try {
            for (const compiledPkg of preview.packages) {
                const sourceKey = `live_preview:${sourceRevision}:${projectId}:${compiledPkg.packageId}`;
                const resourceKey = `live-preview-runtime/${projectId}/${compiledPkg.packageId}/${sequence}`;
                const pkg = fgui.UIPackage.addPackage(resourceKey, copyArrayBuffer(compiledPkg.fuiBytes));
                const blobUrls: string[] = [];
                const spineHandles: LoadedSpineTempletHandle[] = [];
                const pendingEntry = { pkg, blobUrls, spineHandles };
                this.pendingPackages.add(pendingEntry);
                try {
                    await this.attachCompiledPreviewAssets(pkg, compiledPkg, resourceKey, blobUrls, spineHandles);
                    if (requestRevision !== this.lifecycleRevision || liveRequestId !== this.livePreviewRequestId) {
                        throw new Error(RUNTIME_PACKAGE_REQUEST_SUPERSEDED);
                    }
                    this.pendingPackages.delete(pendingEntry);
                    mounted.push({ compiledPkg, pkg, blobUrls, spineHandles, sourceKey });
                } catch (error) {
                    this.pendingPackages.delete(pendingEntry);
                    this.discardPackage(pkg, blobUrls, spineHandles);
                    throw error;
                }
            }

            for (const entry of mounted) {
                const token = `fairygui-editor-runtime:${entry.sourceKey}`;
                entry.pkg.customId = token;
                this.leases.set(entry.compiledPkg.packageName, {
                    token,
                    projectId,
                    sourceKey: entry.sourceKey,
                    blobUrls: entry.blobUrls,
                    spineHandles: entry.spineHandles,
                });
            }
            this.activeLivePreviewKey = targetKey;
            const warningNote = preview.warnings.length > 0 ? `，${preview.warnings.length} 条提示` : "";
            return {
                ok: true,
                packageName,
                status: "loaded",
                source: "live_preview",
                sourceRevision,
                durationMs: preview.durationMs,
                packageCount: preview.packages.length,
                warnings: [...preview.warnings],
                message: `已即时编译预览 ${preview.target.packageName}/${preview.target.componentName}（${preview.packages.length} 个包，${preview.durationMs} ms${warningNote}）。`,
            };
        } catch (error) {
            for (const entry of mounted.reverse()) {
                this.discardPackage(entry.pkg, entry.blobUrls, entry.spineHandles);
            }
            const message = this.formatError(error);
            if (message === RUNTIME_PACKAGE_REQUEST_SUPERSEDED) {
                return this.unavailable(packageName, message, "live_preview", sourceRevision);
            }
            return this.failed(packageName, message, "live_preview", sourceRevision);
        }
    }

    private async attachCompiledPreviewAssets(
        pkg: fgui.UIPackage,
        compiledPkg: CompiledPreviewPackageSnapshot,
        resourceKey: string,
        blobUrls: string[],
        spineHandles: LoadedSpineTempletHandle[],
    ): Promise<void> {
        const urls: Laya.ILoadURL[] = [];
        const atlasItems: fgui.PackageItem[] = [];
        const spineType = fgui.PackageItemType?.Spine;
        for (const item of pkg.items) {
            if (!item.file) continue;
            const bytes = findCompiledPreviewResourceBytes(
                compiledPkg.resources,
                item.file,
                resourceKey,
                compiledPkg.publishName,
            );
            if (!bytes) {
                if (item.type === fgui.PackageItemType.Atlas) {
                    throw new Error(`Compiled live preview atlas is missing for ${compiledPkg.packageName}: ${item.file}.`);
                }
                continue;
            }
            if (typeof spineType === "number" && item.type === spineType) {
                const resolved = await resolveRawSpineBundle(
                    basename(item.file),
                    bytes,
                    (candidates) => findCompiledPreviewCompanionBytes(compiledPkg.resources, compiledPkg.publishName, candidates),
                );
                if (resolved.ok) {
                    try {
                        const handle = await createSpineTempletFromBundle(resolved.bundle);
                        const spineItem = item as unknown as { templet?: unknown; decoded?: boolean };
                        spineItem.templet = handle.templet;
                        spineItem.decoded = true;
                        spineHandles.push(handle);
                    } catch (error) {
                        console.warn(`[AuthoringRuntimePackageLoader] Spine live preview decode skipped for ${item.file}:`, error);
                    }
                }
                continue;
            }
            const blobUrl = URL.createObjectURL(new Blob([copyArrayBuffer(bytes)], { type: mimeTypeForPath(item.file) }));
            item.file = blobUrl;
            blobUrls.push(blobUrl);

            if (item.type === fgui.PackageItemType.Atlas) {
                urls.push({ url: blobUrl, type: Laya.Loader.IMAGE });
                atlasItems.push(item);
            } else if (item.type === fgui.PackageItemType.Sound) {
                urls.push({ url: blobUrl, type: Laya.Loader.SOUND });
            }
        }
        if (urls.length > 0) {
            await fgui.AssetProxy.inst.load(urls);
        }
        this.assertAtlasItemsLoaded(compiledPkg.packageName, atlasItems, "compiled live preview");
    }

    private async resolveCandidate(
        projectId: string,
        packageName: string,
        requestRevision: number,
    ): Promise<RuntimePackageCandidate | null> {
        const workspaceSource = this.resolveWorkspaceSource();
        const workspaceRevision = workspaceSource?.revision ?? null;
        const workspaceSourceRevision = workspaceRevision !== null
            ? `workspace:${workspaceRevision}`
            : "static";
        const recordObserved = (resolvedRevision: string): void => {
            if (
                requestRevision === this.lifecycleRevision
                && (this.resolveWorkspaceSource()?.revision ?? null) === workspaceRevision
            ) {
                this.observedWorkspaceRevision = workspaceRevision;
                this.resolvedSourceRevision = resolvedRevision;
            }
        };
        const workspaceManifest = await this.loadWorkspaceManifest(workspaceSource);
        if (workspaceManifest) {
            recordObserved(workspaceSourceRevision);
            if (workspaceManifest.manifest.source.projectId !== projectId) return null;
            const entry = workspaceManifest.manifest.packages.find((candidate) => candidate.packageName === packageName);
            if (!entry) return null;
            return {
                source: "workspace",
                sourceRevision: workspaceSourceRevision,
                manifest: workspaceManifest.manifest,
                entry,
                workspace: workspaceManifest.workspace,
            };
        }

        recordObserved("static");
        const manifest = await this.loadStaticManifest();
        if (manifest.source.projectId !== projectId) return null;
        const entry = manifest.packages.find((candidate) => candidate.packageName === packageName);
        if (!entry) return null;
        return { source: "static", sourceRevision: "static", manifest, entry };
    }

    private async loadWorkspacePackage(
        projectId: string,
        candidate: RuntimePackageCandidate,
        sourceKey: string,
        requestRevision: number,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        const workspace = candidate.workspace;
        if (!workspace) {
            return this.failed(candidate.entry.packageName, "Workspace runtime storage is unavailable.", candidate.source);
        }

        const descriptorPath = workspace.adapter.join(workspace.rootPath, `${candidate.entry.publishName}.fui`);
        let pkg: fgui.UIPackage | null = null;
        const blobUrls: string[] = [];
        const spineHandles: LoadedSpineTempletHandle[] = [];
        let pendingEntry: {
            pkg: fgui.UIPackage;
            blobUrls: string[];
            spineHandles: LoadedSpineTempletHandle[];
        } | null = null;
        try {
            const descriptor = await workspace.adapter.readFileRaw(descriptorPath);
            this.assertCurrentRequest(requestRevision, candidate.sourceRevision);

            const resourceKey = `workspace-runtime/${projectId}/${candidate.entry.packageId}`;
            pkg = fgui.UIPackage.addPackage(resourceKey, copyArrayBuffer(descriptor));
            pendingEntry = { pkg, blobUrls, spineHandles };
            this.pendingPackages.add(pendingEntry);
            await this.attachWorkspaceAssets(pkg, candidate.entry, workspace, resourceKey, blobUrls, spineHandles);
            this.assertCurrentRequest(requestRevision, candidate.sourceRevision);

            this.pendingPackages.delete(pendingEntry);
            pendingEntry = null;
            const leasedBlobUrls = blobUrls.splice(0);
            const leasedSpineHandles = spineHandles.splice(0);
            const result = this.registerLease(projectId, candidate, sourceKey, pkg, leasedBlobUrls, leasedSpineHandles);
            pkg = null;
            return result;
        } catch (error) {
            if (pendingEntry) {
                this.pendingPackages.delete(pendingEntry);
                pendingEntry = null;
            }
            this.discardPackage(pkg, blobUrls, spineHandles);
            return this.failed(
                candidate.entry.packageName,
                this.formatError(error),
                candidate.source,
                candidate.sourceRevision,
            );
        }
    }

    private async attachWorkspaceAssets(
        pkg: fgui.UIPackage,
        entry: AuthoringRuntimePackageManifestEntry,
        workspace: NonNullable<RuntimePackageCandidate["workspace"]>,
        resourceKey: string,
        blobUrls: string[],
        spineHandles: LoadedSpineTempletHandle[],
    ): Promise<string[]> {
        const urls: Laya.ILoadURL[] = [];
        const atlasItems: fgui.PackageItem[] = [];
        const spineType = fgui.PackageItemType?.Spine;

        for (const item of pkg.items) {
            if (!item.file) continue;
            const assetPath = await this.findWorkspaceAssetPath(workspace, entry, resourceKey, item.file);
            if (!assetPath) {
                throw new Error(`Runtime asset is missing for ${entry.packageName}: ${item.file}.`);
            }

            const bytes = await workspace.adapter.readFileRaw(assetPath);
            if (typeof spineType === "number" && item.type === spineType) {
                const resolved = await resolveRawSpineBundle(
                    basename(assetPath),
                    bytes,
                    async (candidates) => {
                        for (const candidateName of candidates) {
                            const companionPath = await this.findWorkspaceAssetPath(
                                workspace,
                                entry,
                                resourceKey,
                                candidateName,
                            );
                            if (companionPath) {
                                return await workspace.adapter.readFileRaw(companionPath);
                            }
                        }
                        return null;
                    },
                );
                if (resolved.ok) {
                    try {
                        const handle = await createSpineTempletFromBundle(resolved.bundle);
                        const spineItem = item as unknown as { templet?: unknown; decoded?: boolean };
                        spineItem.templet = handle.templet;
                        spineItem.decoded = true;
                        spineHandles.push(handle);
                    } catch (error) {
                        console.warn(`[AuthoringRuntimePackageLoader] Spine workspace decode skipped for ${item.file}:`, error);
                    }
                }
                continue;
            }
            const blobUrl = URL.createObjectURL(new Blob([copyArrayBuffer(bytes)], { type: mimeTypeForPath(assetPath) }));
            item.file = blobUrl;
            blobUrls.push(blobUrl);

            if (item.type === fgui.PackageItemType.Atlas) {
                urls.push({ url: blobUrl, type: Laya.Loader.IMAGE });
                atlasItems.push(item);
            } else if (item.type === fgui.PackageItemType.Sound) {
                urls.push({ url: blobUrl, type: Laya.Loader.SOUND });
            }
        }

        if (urls.length > 0) {
            await fgui.AssetProxy.inst.load(urls);
        }
        this.assertAtlasItemsLoaded(entry.packageName, atlasItems, "workspace runtime");
        return blobUrls;
    }

    private async findWorkspaceAssetPath(
        workspace: NonNullable<RuntimePackageCandidate["workspace"]>,
        entry: AuthoringRuntimePackageManifestEntry,
        resourceKey: string,
        itemFile: string,
    ): Promise<string | null> {
        const generatedPrefix = `${resourceKey}_`;
        const rawFileName = itemFile.startsWith(generatedPrefix)
            ? itemFile.slice(generatedPrefix.length)
            : basename(itemFile);
        const preferredName = `${entry.publishName}_${rawFileName}`;
        const listedFiles = entry.files || [];
        const candidates = Array.from(new Set([
            ...listedFiles.filter((fileName) => fileName === preferredName || fileName === rawFileName),
            preferredName,
            rawFileName,
        ]));

        for (const fileName of candidates) {
            const assetPath = workspace.adapter.join(workspace.rootPath, fileName);
            if (await workspace.adapter.exists(assetPath)) return assetPath;
        }
        return null;
    }

    private async loadStaticPackage(
        projectId: string,
        candidate: RuntimePackageCandidate,
        sourceKey: string,
        requestRevision: number,
    ): Promise<AuthoringRuntimePackageLoadResult> {
        let pkg: fgui.UIPackage | null = null;
        try {
            const resourceKey = await this.resolveResourceKey(candidate.entry.resourceKey);
            this.assertCurrentRequest(requestRevision, candidate.sourceRevision);
            await new Promise<void>((resolve, reject) => {
                let settled = false;
                const timeoutId = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    reject(new Error(`Timed out loading static runtime package ${candidate.entry.packageName}.`));
                }, STATIC_PACKAGE_LOAD_TIMEOUT_MS);
                const finish = (error?: unknown): void => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timeoutId);
                    if (error) reject(error);
                    else resolve();
                };
                try {
                    fgui.UIPackage.loadPackage(resourceKey, () => {
                        const loaded = fgui.UIPackage.getByName(candidate.entry.packageName);
                        if (settled) {
                            if (loaded) this.discardPackage(loaded, []);
                            return;
                        }
                        if (!loaded) {
                            finish(new Error(`FairyGUI did not register package ${candidate.entry.packageName}.`));
                            return;
                        }
                        pkg = loaded;
                        finish();
                    });
                } catch (error) {
                    finish(error);
                }
            });
            this.assertCurrentRequest(requestRevision, candidate.sourceRevision);
            if (!pkg) throw new Error(`FairyGUI did not register package ${candidate.entry.packageName}.`);

            const result = this.registerLease(projectId, candidate, sourceKey, pkg, []);
            pkg = null;
            return result;
        } catch (error) {
            this.discardPackage(pkg, []);
            return this.failed(
                candidate.entry.packageName,
                this.formatError(error),
                candidate.source,
                candidate.sourceRevision,
            );
        }
    }

    private registerLease(
        projectId: string,
        candidate: RuntimePackageCandidate,
        sourceKey: string,
        pkg: fgui.UIPackage,
        blobUrls: string[],
        spineHandles: LoadedSpineTempletHandle[] = [],
    ): AuthoringRuntimePackageLoadResult {
        const token = `fairygui-editor-runtime:${sourceKey}`;
        pkg.customId = token;
        this.leases.set(candidate.entry.packageName, {
            token,
            projectId,
            sourceKey,
            blobUrls,
            spineHandles,
        });
        return this.loaded(
            candidate.entry.packageName,
            candidate.source === "workspace"
                ? `Loaded imported ${candidate.entry.publishName}.fui and its runtime assets.`
                : `Loaded ${candidate.entry.publishName}.fui and its runtime assets.`,
            candidate.source,
            candidate.sourceRevision,
        );
    }

    private releasePackagesForOtherProjects(projectId: string): void {
        for (const [packageName, lease] of this.leases) {
            if (lease.projectId !== projectId) {
                this.releaseLease(packageName, lease);
            }
        }
    }

    private releaseLease(packageName: string, lease: RuntimePackageLease): void {
        const pkg = fgui.UIPackage.getById(lease.token);
        if (pkg) {
            this.detachPackageRuntimeResources(pkg);
            try {
                pkg.unloadAssets();
            } catch {
                // The package is being replaced; dispose below still removes its registration.
            }
            fgui.UIPackage.removePackage(lease.token);
        }
        for (const handle of lease.spineHandles) {
            handle.dispose();
        }
        for (const blobUrl of lease.blobUrls) {
            this.clearLoaderResource(blobUrl);
            URL.revokeObjectURL(blobUrl);
        }
        this.packageLoads.delete(lease.sourceKey);
        this.leases.delete(packageName);
    }

    private discardPackage(
        pkg: fgui.UIPackage | null,
        blobUrls: string[],
        spineHandles: LoadedSpineTempletHandle[] = [],
    ): void {
        if (pkg && fgui.UIPackage.getByName(pkg.name) === pkg) {
            this.detachPackageRuntimeResources(pkg);
            try {
                pkg.unloadAssets();
            } catch {
                // The package did not complete loading, so there may be no loaded atlas to release.
            }
            fgui.UIPackage.removePackage(pkg.name);
        }
        for (const handle of spineHandles.splice(0)) {
            handle.dispose();
        }
        for (const blobUrl of blobUrls.splice(0)) {
            this.clearLoaderResource(blobUrl);
            URL.revokeObjectURL(blobUrl);
        }
    }

    private assertAtlasItemsLoaded(
        packageName: string,
        atlasItems: readonly fgui.PackageItem[],
        contextLabel: string,
    ): void {
        if (atlasItems.length === 0 || typeof fgui.AssetProxy?.inst?.getItemRes !== "function") return;
        for (const atlasItem of atlasItems) {
            if (!fgui.AssetProxy.inst.getItemRes(atlasItem)) {
                throw new Error(`Failed to decode ${contextLabel} atlas for ${packageName}: ${atlasItem.id || atlasItem.file}.`);
            }
        }
    }

    private detachPackageRuntimeResources(pkg: fgui.UIPackage): void {
        if (!Array.isArray(pkg.items)) return;
        const spineType = fgui.PackageItemType?.Spine;
        const fontType = fgui.PackageItemType?.Font;
        const unregisterBitmapFont = typeof Laya !== "undefined"
            ? (Laya.Text as unknown as { unregisterBitmapFont?: (name: string, destroy?: boolean) => void })?.unregisterBitmapFont
            : undefined;
        for (const item of pkg.items) {
            if (typeof spineType === "number" && item.type === spineType) {
                const spineItem = item as unknown as { templet?: unknown; decoded?: boolean };
                spineItem.templet = null;
                spineItem.decoded = false;
            }
            if (typeof fontType === "number" && item.type === fontType) {
                const fontItem = item as unknown as { bitmapFont?: unknown; id?: string };
                if (fontItem.bitmapFont && pkg.id && fontItem.id && typeof unregisterBitmapFont === "function") {
                    try {
                        unregisterBitmapFont.call(Laya.Text, `ui://${pkg.id}${fontItem.id}`, true);
                    } catch {
                        // Ignore bitmap font teardown errors during package disposal.
                    }
                }
                fontItem.bitmapFont = null;
            }
        }
    }

    private async loadWorkspaceManifest(source: AuthoringRuntimeWorkspaceSource | null): Promise<{
        manifest: AuthoringRuntimePackageManifest;
        workspace: NonNullable<RuntimePackageCandidate["workspace"]>;
    } | null> {
        if (!source) return null;
        const { adapter, revision } = source;

        if (this.workspaceManifestPromise?.revision !== revision) {
            this.workspaceManifestPromise = {
                revision,
                promise: (async () => {
                    if (!await adapter.exists(AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH)) return null;
                    const manifest = JSON.parse(await adapter.readFile(AUTHORING_RUNTIME_WORKSPACE_MANIFEST_PATH)) as AuthoringRuntimePackageManifest;
                    this.assertManifest(manifest);
                    return manifest;
                })(),
            };
        }

        const manifest = await this.workspaceManifestPromise.promise;
        if (!manifest) return null;
        return {
            manifest,
            workspace: {
                adapter,
                rootPath: AUTHORING_RUNTIME_WORKSPACE_ROOT,
            },
        };
    }

    private async loadStaticManifest(): Promise<AuthoringRuntimePackageManifest> {
        if (!this.staticManifestPromise) {
            const request = this.fetchStaticManifest().catch((error) => {
                if (this.staticManifestPromise === request) this.staticManifestPromise = null;
                throw error;
            });
            this.staticManifestPromise = request;
        }
        return await this.staticManifestPromise;
    }

    private async fetchStaticManifest(): Promise<AuthoringRuntimePackageManifest> {
        const failures: string[] = [];
        for (const rawUrl of MANIFEST_URLS) {
            const url = withRuntimeAssetVersion(rawUrl);
            const response = await fetch(url, {
                cache: getRuntimeAssetVersion(rawUrl) ? "default" : "no-cache",
            });
            if (!response.ok) {
                failures.push(`${url}: ${response.status} ${response.statusText}`);
                continue;
            }
            const manifest = (await response.json()) as AuthoringRuntimePackageManifest;
            this.assertManifest(manifest);
            return manifest;
        }
        throw new Error(`Authoring runtime manifest is unavailable. Tried ${failures.join("; ")}.`);
    }

    private async resolveResourceKey(resourceKey: string): Promise<string> {
        const candidates = [resourceKey, `assets/${resourceKey}`];
        const failures: string[] = [];
        for (const candidate of candidates) {
            const rawDescriptorUrl = `${candidate}.fui`;
            const descriptorUrl = withRuntimeAssetVersion(rawDescriptorUrl);
            const response = await fetch(descriptorUrl, {
                cache: getRuntimeAssetVersion(rawDescriptorUrl) ? "default" : "no-cache",
            });
            if (response.ok) return candidate;
            failures.push(`${descriptorUrl}: ${response.status} ${response.statusText}`);
        }
        throw new Error(`Runtime package descriptor is unavailable. Tried ${failures.join("; ")}.`);
    }

    private clearLoaderResource(url: string): void {
        if (typeof Laya === "undefined" || typeof Laya.loader?.clearRes !== "function") return;
        try {
            Laya.loader.clearRes(url);
        } catch {
            // Ignore loader cache cleanup failures during package teardown.
        }
    }

    private assertManifest(manifest: AuthoringRuntimePackageManifest): void {
        if (manifest?.schemaVersion !== 1 || !manifest.source?.projectId || !Array.isArray(manifest.packages)) {
            throw new Error("Unsupported authoring runtime manifest.");
        }
        for (const entry of manifest.packages) {
            if (!entry.packageId || !entry.packageName || !entry.publishName || !entry.resourceKey) {
                throw new Error("Authoring runtime manifest contains an invalid package entry.");
            }
            if (entry.files && (!Array.isArray(entry.files) || entry.files.some((fileName) => !isSafeFileName(fileName)))) {
                throw new Error("Authoring runtime manifest contains an unsafe package file name.");
            }
        }
    }

    private createSourceKey(projectId: string, candidate: RuntimePackageCandidate): string {
        return `${candidate.source}:${candidate.sourceRevision}:${projectId}:${candidate.entry.packageId}`;
    }

    private assertCurrentRequest(requestRevision: number, sourceRevision: string): void {
        if (requestRevision !== this.lifecycleRevision || sourceRevision !== this.getSourceRevision()) {
            throw new Error(RUNTIME_PACKAGE_REQUEST_SUPERSEDED);
        }
    }

    private loaded(
        packageName: string,
        message: string,
        source: AuthoringRuntimePackageSource,
        sourceRevision: string,
    ): AuthoringRuntimePackageLoadResult {
        return { ok: true, packageName, status: "loaded", source, sourceRevision, message };
    }

    private unavailable(
        packageName: string,
        message: string,
        source?: AuthoringRuntimePackageSource,
        sourceRevision = this.getSourceRevision(),
    ): AuthoringRuntimePackageLoadResult {
        return { ok: false, packageName, status: "unavailable", source, sourceRevision, message };
    }

    private failed(
        packageName: string,
        message: string,
        source?: AuthoringRuntimePackageSource,
        sourceRevision = this.getSourceRevision(),
    ): AuthoringRuntimePackageLoadResult {
        return { ok: false, packageName, status: "failed", source, sourceRevision, message };
    }

    private formatError(error: unknown): string {
        return error instanceof Error ? error.message : String(error);
    }
}

function findCompiledPreviewResourceBytes(
    resources: Map<string, Uint8Array>,
    itemFile: string,
    resourceKey = "",
    publishName = "",
): Uint8Array | undefined {
    const exact = resources.get(itemFile);
    if (exact) return exact;

    const generatedPrefix = resourceKey ? `${resourceKey}_` : "";
    const rawFileName = generatedPrefix && itemFile.startsWith(generatedPrefix)
        ? itemFile.slice(generatedPrefix.length)
        : basename(itemFile);
    const base = basename(itemFile);
    const candidates = Array.from(new Set([
        ...(publishName && rawFileName ? [`${publishName}_${rawFileName}`] : []),
        rawFileName,
        base,
    ].filter(Boolean)));

    for (const candidate of candidates) {
        const direct = resources.get(candidate);
        if (direct) return direct;
    }

    const lowerCandidates = new Set(candidates.map((candidate) => candidate.toLowerCase()));
    for (const [key, bytes] of resources.entries()) {
        const lowerKey = key.toLowerCase();
        if (lowerCandidates.has(lowerKey) || lowerCandidates.has(basename(key).toLowerCase())) {
            return bytes;
        }
    }
    return undefined;
}

function findCompiledPreviewCompanionBytes(
    resources: Map<string, Uint8Array>,
    publishName: string,
    candidates: readonly string[],
): Uint8Array | null {
    for (const candidate of candidates) {
        const direct = findCompiledPreviewResourceBytes(resources, candidate);
        if (direct) return direct;
        if (publishName) {
            const prefixed = findCompiledPreviewResourceBytes(resources, `${publishName}_${candidate}`);
            if (prefixed) return prefixed;
        }
    }
    return null;
}

function basename(value: string): string {
    const parts = value.replace(/\\/g, "/").split("/");
    return parts[parts.length - 1] || "";
}

function isSafeFileName(value: string): boolean {
    return Boolean(value) && basename(value) === value && !value.includes("..") && !value.includes("/") && !value.includes("\\");
}

function copyArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy.buffer;
}

function mimeTypeForPath(filePath: string): string {
    const extension = basename(filePath).split(".").pop()?.toLowerCase();
    if (extension === "png") return "image/png";
    if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
    if (extension === "webp") return "image/webp";
    if (extension === "wav") return "audio/wav";
    if (extension === "mp3") return "audio/mpeg";
    if (extension === "ogg") return "audio/ogg";
    return "application/octet-stream";
}
