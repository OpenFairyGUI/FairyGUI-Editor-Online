import type {
    EditorCommandDiagnostic,
    EditorCommandOperation,
    EditorComponentSelector,
    EditorResourceSelector,
    EditorTransactionNoopPolicy,
} from "../model/EditorCommand";
import type { InboundResourceReferencesSnapshot } from "../commands/ResourceRetargetTransactions";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import { cloneJson } from "../commands/AuthoringTransactionSupport";
import type {
    BrowserSaveTarget,
    BrowserEventsStepResult,
    BrowserReloadStepResult,
    BrowserSaveStepResult,
    BrowserWorkspaceExport,
} from "../model/BrowserWorkspace";
import type {
    BrowserLiveComponentPreviewData,
    BrowserLiveComponentPreviewResult,
    BrowserLiveSessionBaseline,
    BrowserLiveProjectSource,
    BrowserLiveSessionRuntime,
    BrowserLiveSessionState,
    BrowserLiveTransactionResult,
    BrowserPublishProgressEvent,
    BrowserPublishProjectType,
    BrowserResourceBytesBatchSnapshot,
    BrowserResourceDigestsSnapshot,
    BrowserSessionCheckpointActionResult,
    BrowserSessionCheckpointSnapshot,
    BrowserSessionComponentRevertResult,
    BrowserSessionDirtySummary,
    BrowserSessionRevertResult,
    BrowserSessionScopedSaveResult,
    BrowserWorkspaceRestoreStatus,
    UamCraftDiagnostic,
    UamCraftRule,
    UamFidelityReport,
} from "../model/BrowserLiveSession";
import { BROWSER_PUBLISH_PROJECT_TYPE_LIST } from "../model/BrowserLiveSession";
import { registerOpenFairyGuiCoreUtilities, type OpenFairyGuiCoreUtilities } from "./OpenFairyGuiCoreBridge";
import type { EditorProjectSnapshot } from "../model/ProjectSnapshot";
import { BrowserProjectStorage, type BrowserProjectStorageAdapter } from "./BrowserProjectStorage";
import {
    createDisplayNodeSaveTarget,
    createTransactionSaveTarget,
    saveTargetRequiresBinaryReload,
    verifySaveTarget,
} from "./BrowserSaveTargetVerifier";
import { normalizeLatestTransactionOperations } from "./LatestTransactionNormalizer";
import { createProjectSnapshotFromUamProject } from "./UamProjectSnapshotAdapter";
import type { FairyPackageBackendModule } from "./FairyPackageTransfer";
import { withRuntimeAssetVersion } from "./RuntimeAssetUrls";

export { createTransactionSaveTarget } from "./BrowserSaveTargetVerifier";
export { normalizeLatestTransactionOperations } from "./LatestTransactionNormalizer";

export const BROWSER_UAM_BASELINE_URL = "resources/editor/runtime/uam-baseline.json";
export const BROWSER_BACKEND_BUNDLE_URL = "resources/editor/runtime/openfairygui-backend-browser.js";
const RUNTIME_UAM_BASELINE_FALLBACK_URL = "assets/resources/editor/runtime/uam-baseline.json";
const RUNTIME_BACKEND_BUNDLE_FALLBACK_URL = "assets/resources/editor/runtime/openfairygui-backend-browser.js";

interface BrowserBackendModule {
    BackendRuntime: new (options?: {
        fileSystem?: unknown;
        componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
    }) => BrowserBackendRuntime;
    createBackendStorageFileSystem?: (storage: BrowserProjectStorageAdapter) => unknown;
    ProjectReader?: new (fileSystem: unknown) => {
        read(
            projectPath: string,
            options?: {
                hydrateResourceBytes?: boolean;
                hydrateImageSizes?: boolean;
                hydratePackages?: readonly string[];
                concurrency?: number;
                signal?: AbortSignal;
            },
        ): Promise<unknown>;
    };
    liftDocumentToUamProject?: (doc: unknown) => unknown;
    applyUamTransaction?: (
        project: unknown,
        operations: EditorCommandOperation[],
        options?: {
            componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
            noopPolicy?: EditorTransactionNoopPolicy;
        },
    ) => unknown;
    applyUamTransactionAsync?: (
        project: unknown,
        operations: EditorCommandOperation[],
        options?: {
            componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
            noopPolicy?: EditorTransactionNoopPolicy;
        },
    ) => Promise<unknown>;
    createBackendHostController?: (runtime: BrowserBackendRuntime) => BrowserBackendHostController;
    compileBackendSessionComponentPreview?: (
        runtime: BrowserBackendRuntime,
        input: {
            sessionId: string;
            expectedRevision?: number;
            allowDirty?: boolean;
            selector: { packageId: string; componentResourceId: string };
            branch?: string;
            compressed?: boolean;
            forceExportTarget?: boolean;
            includeGlobalCommonResources?: boolean;
        },
    ) => Promise<{
        ok: boolean;
        data?: BrowserLiveComponentPreviewData;
        error?: { code?: string; message?: string };
    }>;
    lintUamProject?: (
        project: unknown,
        options?: {
            rules?: readonly UamCraftRule[];
            includeHeuristics?: boolean;
        },
    ) => UamCraftDiagnostic[];
    UAM_CRAFT_RULES?: readonly UamCraftRule[];
    createComponentExtensionRegistry?: (
        definitions: readonly BrowserPluginComponentExtensionDefinition[],
    ) => unknown;
    validateUamComponentExtensions?: (
        project: unknown,
        registry: unknown,
    ) => Array<{
        code: string;
        path: string;
        message: string;
        extensionId?: string;
        packageId?: string;
        resourceId?: string;
        nodeId?: string;
    }>;
    collectInboundResourceReferences?: (
        project: unknown,
        selector: EditorResourceSelector,
    ) => InboundResourceReferencesSnapshot;
    planResourceReferenceRetarget?: (
        project: unknown,
        input: {
            from: EditorResourceSelector;
            to: EditorResourceSelector;
            paths?: readonly string[];
        },
    ) => {
        from: EditorResourceSelector;
        to: EditorResourceSelector;
        references: InboundResourceReferencesSnapshot["references"];
        missingPaths: string[];
        uninspectedBitmapFonts: EditorResourceSelector[];
    };
    publishBrowser?: (options: {
        document: unknown;
        sourceFileSystem: unknown;
        outputFileSystem: BrowserProjectStorageAdapter;
        projectType: BrowserPublishProjectType;
        output: string;
        packages?: string[];
        branch?: string;
        componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
        codeGeneration?:
            | "reject"
            | "skip"
            | false
            | {
                enabled: boolean;
                output?: string;
                outputFileSystem?: unknown;
                overrides?: Record<string, unknown>;
            };
        concurrency?: number;
        signal?: AbortSignal;
        onProgress?: (event: BrowserPublishProgressEvent) => void;
    }) => Promise<{
        success: boolean;
        files: Array<{ path: string; size: number }>;
        codeGeneration?: {
            packageCount?: number;
            fileCount?: number;
            files?: Array<{ path: string; bytes?: number }>;
        };
        diagnostics: Array<{ level: string; code?: string; message: string }>;
    }>;
    BROWSER_PUBLISH_PROJECT_TYPES?: readonly BrowserPublishProjectType[];
    encodeJta?: OpenFairyGuiCoreUtilities["encodeJta"];
    parseJta?: OpenFairyGuiCoreUtilities["parseJta"];
    extractTranslationStrings?: OpenFairyGuiCoreUtilities["extractTranslationStrings"];
    parseStringsXml?: OpenFairyGuiCoreUtilities["parseStringsXml"];
    serializeStringsXml?: OpenFairyGuiCoreUtilities["serializeStringsXml"];
    parseProjectManifest?: (input: string | unknown) => unknown;
    validateProjectManifest?: (input: unknown) => Array<{ path: string; code: string; message: string }>;
    BACKEND_CONTRACT_VERSION: string;
    BACKEND_CAPABILITY_SCHEMA_VERSION: number;
}

interface BrowserBackendRuntime {
    openSession(input: { projectPath: string }): Promise<BrowserBackendOpenProjectResult>;
    openProjectSession(input: {
        project: unknown;
        canonicalProjectPath?: string;
        storage?: {
            fileSystem: unknown;
            fairyPath: string;
            canonicalProjectPath?: string;
            canonicalPathKey?: string;
        };
    }): BrowserBackendOpenProjectResult;
    applyTransaction(input: {
        sessionId: string;
        expectedRevision: number;
        operations: EditorCommandOperation[];
        noopPolicy?: EditorTransactionNoopPolicy;
    }): Promise<BrowserBackendApplyTransactionResult>;
    saveSession(input: {
        sessionId: string;
        expectedRevision?: number;
        force?: boolean;
        mode?: "materializeCleanSession";
    }): Promise<BrowserBackendSaveSessionResult>;
    materializeSession?(input: {
        sessionId: string;
        expectedRevision?: number;
        storage?: {
            fileSystem: unknown;
            fairyPath: string;
            canonicalProjectPath?: string;
            canonicalPathKey?: string;
        };
        targetPath?: string;
        fileSystem?: unknown;
        mode?: "fullProject";
        reason?: string;
    }): Promise<BrowserBackendSaveSessionResult>;
    closeSession(input: {
        sessionId: string;
    }): Promise<{
        ok: boolean;
        error?: BrowserBackendError;
    }>;
    readSessionState?(input: {
        sessionId: string;
        expectedRevision?: number;
        packageId?: string;
    }): {
        ok: boolean;
        data?: {
            sessionId: string;
            revision: number;
            lastSavedRevision: number;
            dirty: boolean;
            project: unknown;
            uamFidelity?: "full" | "unsupported";
            uamFidelityReport?: UamFidelityReport;
        };
        error?: BrowserBackendError;
    };
    queryResourceReferences?(input: {
        sessionId: string;
        selector: EditorResourceSelector;
        expectedRevision?: number;
        cursor?: string;
        limit?: number;
    }): {
        ok: boolean;
        data?: {
            sessionId: string;
            revision: number;
            target: EditorResourceSelector;
            totalMatched: number;
            truncated: boolean;
            nextCursor?: string;
            references: InboundResourceReferencesSnapshot["references"];
            uninspectedBitmapFonts: EditorResourceSelector[];
        };
        error?: BrowserBackendError;
    };
}

interface BrowserBackendHostController {
    dispose(): Promise<void>;
    revertSession(input: {
        sessionId: string;
        expectedRevision?: number;
    }): Promise<BrowserBackendOpenProjectResult>;
    revertComponent?(input: {
        sessionId: string;
        expectedRevision?: number;
        selector: EditorComponentSelector;
        allowRemoveAdded?: boolean;
    }): Promise<BrowserBackendOpenProjectResult>;
    saveComponents?(input: {
        sessionId: string;
        expectedRevision?: number;
        selectors: readonly EditorComponentSelector[];
        targetPath?: string;
        fileSystem?: unknown;
    }): Promise<{
        ok: boolean;
        data?: {
            sessionId: string;
            revision: number;
            dirty: boolean;
            savedSelectors: EditorComponentSelector[];
            writtenPaths: string[];
        };
        error?: BrowserBackendError;
    }>;
    createCheckpoint(input: {
        sessionId: string;
        expectedRevision?: number;
        label?: string;
    }): Promise<{
        ok: boolean;
        data?: BrowserSessionCheckpointSnapshot;
        error?: BrowserBackendError;
    }>;
    listCheckpoints(input: {
        sessionId: string;
    }): {
        ok: boolean;
        data?: BrowserSessionCheckpointSnapshot[];
        error?: BrowserBackendError;
    };
    restoreCheckpoint(input: {
        sessionId: string;
        checkpointId: string;
        expectedRevision?: number;
    }): Promise<BrowserBackendOpenProjectResult>;
    discardCheckpoint(input: {
        sessionId: string;
        checkpointId: string;
    }): Promise<{
        ok: boolean;
        data?: { sessionId: string; checkpointId: string; discarded: true };
        error?: BrowserBackendError;
    }>;
    getSessionDirtySummary(input: {
        sessionId: string;
    }): {
        ok: boolean;
        data?: BrowserSessionDirtySummary;
        error?: BrowserBackendError;
    };
    listResourceDigests(input: {
        sessionId: string;
        expectedRevision?: number;
        packageId?: string;
        includeSha256?: boolean;
    }): Promise<{
        ok: boolean;
        data?: BrowserResourceDigestsSnapshot;
        error?: BrowserBackendError;
    }>;
    readResourceBytesBatch(input: {
        sessionId: string;
        expectedRevision: number;
        selectors: readonly EditorResourceSelector[];
        maxTotalBytes?: number;
    }): Promise<{
        ok: boolean;
        data?: BrowserResourceBytesBatchSnapshot;
        error?: BrowserBackendError;
    }>;
}

interface BrowserBackendOpenProjectResult {
    ok: boolean;
    data?: {
        sessionId: string;
        revision: number;
        dirty: boolean;
        uamFidelity?: "full" | "unsupported";
        uamFidelityReport?: UamFidelityReport;
        lockHeld?: boolean;
    };
    error?: BrowserBackendError;
    meta?: {
        diagnostics?: EditorCommandDiagnostic[];
    };
    diagnostics?: EditorCommandDiagnostic[];
}

interface BrowserBackendApplyTransactionResult {
    ok: boolean;
    data?: {
        revision: number;
        dirty: boolean;
    };
    error?: BrowserBackendError;
    meta?: {
        diagnostics?: EditorCommandDiagnostic[];
    };
    diagnostics?: EditorCommandDiagnostic[];
    session?: {
        revision?: number;
        dirty?: boolean;
    };
    snapshot?: {
        revision?: number;
        dirty?: boolean;
    };
}

interface BrowserBackendSaveSessionResult {
    ok: boolean;
    data?: {
        revision: number;
        dirty: boolean;
        lastSavedRevision?: number;
        materializeRevision?: number;
        saveRevision?: number;
        writtenPaths?: string[];
        deletedPaths?: string[];
        skippedPaths?: string[];
    };
    error?: BrowserBackendError & {
        capability?: string;
        requiredAdapter?: string;
        lastSavedRevision?: number;
        fidelityReport?: UamFidelityReport;
    };
    meta?: {
        diagnostics?: EditorCommandDiagnostic[];
    };
    diagnostics?: EditorCommandDiagnostic[];
    session?: {
        revision?: number;
        dirty?: boolean;
        lastSavedRevision?: number;
        uamFidelity?: "full" | "unsupported";
        uamFidelityReport?: UamFidelityReport;
    };
    snapshot?: {
        revision?: number;
        dirty?: boolean;
        lastSavedRevision?: number;
        uamFidelity?: "full" | "unsupported";
        uamFidelityReport?: UamFidelityReport;
    };
}

interface BrowserBackendError {
    code?: string;
    reason?: string;
    message?: string;
    expectedRevision?: number;
    actualRevision?: number;
    opIndex?: number;
    opKind?: string;
}

interface BrowserLiveSessionLifecycleToken {
    generation: number;
    runtime: BrowserBackendRuntime | null;
    sessionId: string;
    revision: number;
}

export interface BrowserLiveSessionIdentity {
    generation: number;
    sessionId: string;
    revision: number;
}

export interface BrowserLiveSessionResetResult {
    ok: boolean;
    errorCode?: string;
    message?: string;
}

class BrowserLiveSessionLifecycleInterruptedError extends Error {
    readonly code: "live_session_reset" | "live_session_stale";

    constructor(readonly reason: "lifecycle" | "revision" = "lifecycle") {
        super(reason === "revision"
            ? "Browser live session revision changed while the operation was running."
            : "Browser live session lifecycle changed while the operation was running.");
        this.name = "BrowserLiveSessionLifecycleInterruptedError";
        this.code = reason === "revision" ? "live_session_stale" : "live_session_reset";
    }
}

export class BrowserLiveSessionBridge implements BrowserLiveSessionRuntime {
    private status: BrowserLiveSessionState["status"] = "idle";
    private runtime: BrowserBackendRuntime | null = null;
    private hostController: BrowserBackendHostController | null = null;
    private backendModule: BrowserBackendModule | null = null;
    private readonly checkpointProjects = new Map<string, unknown>();
    private fileSystem: unknown = null;
    private readonly projectStorage: BrowserProjectStorage | null;
    private sessionId = "";
    private revision = 0;
    private dirty = false;
    private uamFidelity: "full" | "unsupported" | undefined;
    private uamFidelityReport: UamFidelityReport | undefined;
    private lockHeld: boolean | undefined;
    private backendPackageVersion = "";
    private backendBuildSource: "npm_package" | "workspace_source" = "npm_package";
    private backendContractVersion = "";
    private capabilitySchemaVersion = 0;
    private error = "";
    private projectSource: BrowserLiveProjectSource = "uam_baseline";
    private workspaceRestoreStatus: BrowserWorkspaceRestoreStatus = "unavailable";
    private workspaceRestoreMessage = "";
    private workingProject: unknown | null = null;
    private resourceBytesIndexProject: unknown = null;
    private readonly resourceBytesIndex = new Map<string, Map<string, Uint8Array>>();
    private currentProjectSnapshot: EditorProjectSnapshot | null = null;
    private lastSaveTarget: BrowserSaveTarget | null = null;
    private componentExtensions: BrowserPluginComponentExtensionDefinition[] = [];
    private lifecycleGeneration = 0;
    private acceptingOperations = true;
    private readonly inFlightOperations = new Set<Promise<void>>();
    private resetOperation: Promise<BrowserLiveSessionResetResult> | null = null;
    private connectOperation: Promise<BrowserLiveSessionState> | null = null;

    constructor(projectStorage: BrowserProjectStorage | null = null) {
        this.projectStorage = projectStorage;
    }

    getState(): BrowserLiveSessionState {
        return {
            status: this.status,
            liveSession: this.status === "connected",
            revision: this.revision,
            dirty: this.dirty,
            uamFidelity: this.uamFidelity,
            uamFidelityReport: this.uamFidelityReport ? cloneJson(this.uamFidelityReport) : undefined,
            lockHeld: this.lockHeld,
            projectSource: this.projectSource,
            workspaceRestoreStatus: this.workspaceRestoreStatus,
            workspaceRestoreMessage: this.workspaceRestoreMessage || undefined,
            sessionId: this.sessionId || undefined,
            backendPackageVersion: this.backendPackageVersion || undefined,
            backendBuildSource: this.backendBuildSource,
            backendContractVersion: this.backendContractVersion || undefined,
            capabilitySchemaVersion: this.capabilitySchemaVersion || undefined,
            backendBundleUrl: BROWSER_BACKEND_BUNDLE_URL,
            uamBaselineUrl: BROWSER_UAM_BASELINE_URL,
            boundary: this.getBoundary(),
            error: this.error || undefined,
        };
    }

    getProjectSnapshot(): EditorProjectSnapshot | null {
        return this.currentProjectSnapshot;
    }

    getLastSaveTarget(): BrowserSaveTarget | null {
        return this.lastSaveTarget;
    }

    getWorkingProject(): unknown | null {
        return this.workingProject ? cloneProjectSharingBytes(this.workingProject) : null;
    }

    getPackageGroupsProjectSettings(): unknown | null {
        if (!this.workingProject || typeof this.workingProject !== "object") return null;
        const packageGroups = (this.workingProject as { settings?: { packageGroups?: unknown } }).settings?.packageGroups;
        return {
            settings: {
                packageGroups: packageGroups === undefined ? undefined : cloneJson(packageGroups),
            },
        };
    }

    getResourceSourceBytes(selector: EditorResourceSelector): Uint8Array | null {
        const project = this.workingProject;
        if (!project || typeof project !== "object") {
            if (this.resourceBytesIndexProject !== null) {
                this.resourceBytesIndexProject = null;
                this.resourceBytesIndex.clear();
            }
            return null;
        }
        if (this.resourceBytesIndexProject !== project) {
            this.resourceBytesIndexProject = project;
            this.resourceBytesIndex.clear();
            const packages = (project as {
                packages?: Array<{ id?: string; resources?: Array<{ id?: string; sourceBytes?: unknown }> }>;
            }).packages;
            if (Array.isArray(packages)) {
                for (const pkg of packages) {
                    if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
                    const byId = new Map<string, Uint8Array>();
                    for (const resource of pkg.resources) {
                        if (resource?.id && resource.sourceBytes instanceof Uint8Array && resource.sourceBytes.byteLength > 0) {
                            byId.set(resource.id, resource.sourceBytes);
                        }
                    }
                    this.resourceBytesIndex.set(pkg.id, byId);
                }
            }
        }
        return this.resourceBytesIndex.get(selector.packageId)?.get(selector.resourceId) || null;
    }

    getComponentExtensions(): BrowserPluginComponentExtensionDefinition[] {
        return this.componentExtensions.map((ext) => ({ ...ext }));
    }

    setComponentExtensions(extensions: readonly BrowserPluginComponentExtensionDefinition[]): boolean {
        const normalized = extensions.map((ext) => ({
            id: ext.id,
            displayName: ext.displayName,
            baseExtensionType: ext.baseExtensionType,
        }));
        const changed = JSON.stringify(this.componentExtensions) !== JSON.stringify(normalized);
        this.componentExtensions = normalized;
        return changed;
    }

    private getComponentExtensionsOption(): {
        componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
    } {
        return this.componentExtensions.length > 0
            ? { componentExtensions: this.getComponentExtensions() }
            : {};
    }

    getSupportedPublishProjectTypes(): readonly BrowserPublishProjectType[] {
        const types = this.backendModule?.BROWSER_PUBLISH_PROJECT_TYPES;
        return Array.isArray(types) && types.length > 0 ? [...types] : [...BROWSER_PUBLISH_PROJECT_TYPE_LIST];
    }

    canRevertWorkspace(): boolean {
        return Boolean(
            this.status === "connected"
            && this.hostController
            && this.sessionId
            && this.projectSource === "browser_workspace"
            && this.fileSystem,
        );
    }

    canRevertComponent(): boolean {
        return Boolean(
            this.status === "connected"
            && typeof this.hostController?.revertComponent === "function"
            && this.sessionId,
        );
    }

    canSaveComponents(): boolean {
        return Boolean(
            this.status === "connected"
            && typeof this.hostController?.saveComponents === "function"
            && this.sessionId
            && this.projectSource === "browser_workspace"
            && this.fileSystem,
        );
    }

    getSessionDirtySummary(): BrowserSessionDirtySummary | null {
        if (!this.hostController || !this.sessionId || this.status !== "connected") return null;
        try {
            const result = this.hostController.getSessionDirtySummary({ sessionId: this.sessionId });
            if (result.ok && result.data) return cloneJson(result.data);
        } catch (error) {
            console.warn("[Editor Session] getSessionDirtySummary failed", error);
        }
        return null;
    }

    async listResourceDigests(options?: {
        packageId?: string;
        includeSha256?: boolean;
    }): Promise<BrowserResourceDigestsSnapshot | null> {
        if (!this.hostController || !this.sessionId || this.status !== "connected") return null;
        try {
            const result = await this.hostController.listResourceDigests({
                sessionId: this.sessionId,
                expectedRevision: this.revision,
                ...(options?.packageId ? { packageId: options.packageId } : {}),
                includeSha256: options?.includeSha256 ?? true,
            });
            if (result.ok && result.data) return cloneJson(result.data);
        } catch (error) {
            console.warn("[Editor Session] listResourceDigests failed", error);
        }
        return null;
    }

    async readResourceBytesBatch(
        selectors: readonly EditorResourceSelector[],
        maxTotalBytes?: number,
    ): Promise<BrowserResourceBytesBatchSnapshot | null> {
        if (!this.hostController || !this.sessionId || this.status !== "connected" || selectors.length === 0) {
            return null;
        }
        try {
            const result = await this.hostController.readResourceBytesBatch({
                sessionId: this.sessionId,
                expectedRevision: this.revision,
                selectors,
                ...(maxTotalBytes !== undefined ? { maxTotalBytes } : {}),
            });
            if (result.ok && result.data) return result.data;
        } catch (error) {
            console.warn("[Editor Session] readResourceBytesBatch failed", error);
        }
        return null;
    }

    async revertWorkspace(): Promise<BrowserSessionRevertResult> {
        try {
            return await this.runLifecycleOperation((token) => this.revertWorkspaceInternal(token));
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "session_revert_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async revertWorkspaceInternal(
        token: BrowserLiveSessionLifecycleToken,
    ): Promise<BrowserSessionRevertResult> {
        if (!this.runtime || !this.hostController || !this.sessionId || this.status !== "connected") {
            return { ok: false, code: "live_session_not_connected", message: "还原工作区需要已连接的浏览器编辑会话。" };
        }
        if (this.projectSource !== "browser_workspace" || !this.fileSystem || !this.projectStorage) {
            return {
                ok: false,
                code: "revert_unavailable_for_memory_session",
                message: "当前会话尚未落盘至浏览器工作区，无法从磁盘基线还原。",
            };
        }
        const reverted = await this.hostController.revertSession({
            sessionId: this.sessionId,
            expectedRevision: this.revision,
        });
        this.assertLifecycleCurrent(token, true);
        if (!reverted.ok || !reverted.data) {
            return {
                ok: false,
                code: reverted.error?.code || "session_revert_failed",
                message: reverted.error?.message || "还原工作区失败。",
            };
        }

        let reloadedProject: unknown | null = null;
        const backendModule = this.backendModule;
        if (backendModule?.ProjectReader && backendModule.liftDocumentToUamProject) {
            const reader = new backendModule.ProjectReader(this.fileSystem);
            const document = await reader.read(this.projectStorage.getFairyPath(), {
                hydrateResourceBytes: true,
                concurrency: 8,
            });
            this.assertLifecycleCurrent(token, true);
            reloadedProject = backendModule.liftDocumentToUamProject(document);
        } else {
            reloadedProject = await this.readHydratedSessionProject(reverted.data.revision, null, token);
        }
        if (!reloadedProject) {
            return {
                ok: false,
                code: "revert_project_reload_failed",
                message: "后端会话已还原，但未能同步重建本地工程快照。",
            };
        }

        this.revision = reverted.data.revision;
        this.dirty = reverted.data.dirty;
        this.uamFidelity = reverted.data.uamFidelity;
        this.uamFidelityReport = reverted.data.uamFidelityReport
            ? cloneJson(reverted.data.uamFidelityReport)
            : undefined;
        this.lastSaveTarget = null;
        this.setWorkingProject(reloadedProject, "BrowserWorkspace");
        return {
            ok: true,
            revision: this.revision,
            dirty: this.dirty,
            uamFidelity: this.uamFidelity,
            uamFidelityReport: this.uamFidelityReport ? cloneJson(this.uamFidelityReport) : undefined,
        };
    }

    async revertComponent(
        selector: EditorComponentSelector,
        options?: { allowRemoveAdded?: boolean },
    ): Promise<BrowserSessionComponentRevertResult> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.revertComponentInternal(token, selector, options),
            );
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "component_revert_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async revertComponentInternal(
        token: BrowserLiveSessionLifecycleToken,
        selector: EditorComponentSelector,
        options?: { allowRemoveAdded?: boolean },
    ): Promise<BrowserSessionComponentRevertResult> {
        if (!this.runtime || !this.hostController?.revertComponent || !this.sessionId || this.status !== "connected") {
            return {
                ok: false,
                code: "live_session_not_connected",
                message: "还原单个组件需要支持 OpenFairyGUI 0.16.0+ 的已连接会话。",
            };
        }
        const reverted = await this.hostController.revertComponent({
            sessionId: this.sessionId,
            expectedRevision: this.revision,
            selector: {
                packageId: selector.packageId,
                componentResourceId: selector.componentResourceId,
            },
            ...(options?.allowRemoveAdded !== undefined ? { allowRemoveAdded: options.allowRemoveAdded } : {}),
        });
        this.assertLifecycleCurrent(token, true);
        if (!reverted.ok || !reverted.data) {
            return {
                ok: false,
                code: reverted.error?.code || "component_revert_failed",
                reason: reverted.error?.reason,
                message: reverted.error?.message || "还原组件失败。",
            };
        }

        const syncedProject = await this.readHydratedSessionProject(
            reverted.data.revision,
            this.workingProject,
            token,
        );
        if (!syncedProject) {
            return {
                ok: false,
                code: "component_revert_sync_failed",
                message: "后端已还原该组件，但未能同步重建本地工程快照。",
            };
        }

        this.revision = reverted.data.revision;
        this.dirty = reverted.data.dirty;
        if (reverted.data.uamFidelity !== undefined) {
            this.uamFidelity = reverted.data.uamFidelity;
        }
        if (reverted.data.uamFidelityReport !== undefined) {
            this.uamFidelityReport = cloneJson(reverted.data.uamFidelityReport);
        }
        this.lastSaveTarget = null;
        this.setWorkingProject(
            syncedProject,
            this.projectSource === "browser_workspace" ? "BrowserWorkspace" : "UamBaseline",
        );
        return {
            ok: true,
            revision: this.revision,
            dirty: this.dirty,
            selector: {
                packageId: selector.packageId,
                componentResourceId: selector.componentResourceId,
            },
        };
    }

    async saveComponents(
        selectors: readonly EditorComponentSelector[],
    ): Promise<BrowserSessionScopedSaveResult> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.saveComponentsInternal(token, selectors),
            );
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "scoped_save_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async saveComponentsInternal(
        token: BrowserLiveSessionLifecycleToken,
        selectors: readonly EditorComponentSelector[],
    ): Promise<BrowserSessionScopedSaveResult> {
        if (!this.runtime || !this.hostController?.saveComponents || !this.sessionId || this.status !== "connected") {
            return {
                ok: false,
                code: "live_session_not_connected",
                message: "保存单个组件需要支持 OpenFairyGUI 0.16.0+ 的已连接会话。",
            };
        }
        if (this.projectSource !== "browser_workspace" || !this.fileSystem || !this.projectStorage) {
            return {
                ok: false,
                code: "scoped_save_unavailable_for_memory_session",
                message: "当前会话尚未落盘至浏览器工作区，请先执行完整保存。",
            };
        }
        const saved = await this.hostController.saveComponents({
            sessionId: this.sessionId,
            expectedRevision: this.revision,
            selectors: selectors.map((item) => ({
                packageId: item.packageId,
                componentResourceId: item.componentResourceId,
            })),
        });
        this.assertLifecycleCurrent(token, true);
        if (!saved.ok || !saved.data) {
            return {
                ok: false,
                code: saved.error?.code || "scoped_save_failed",
                reason: saved.error?.reason,
                message: saved.error?.message || "单组件保存失败。",
            };
        }

        this.revision = saved.data.revision;
        this.dirty = saved.data.dirty;
        return {
            ok: true,
            revision: this.revision,
            dirty: this.dirty,
            savedSelectors: cloneJson(saved.data.savedSelectors || []),
            writtenPaths: [...(saved.data.writtenPaths || [])],
        };
    }

    async createSessionCheckpoint(
        label?: string,
    ): Promise<BrowserSessionCheckpointActionResult<BrowserSessionCheckpointSnapshot>> {
        try {
            return await this.runLifecycleOperation((token) => this.createSessionCheckpointInternal(token, label));
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "checkpoint_create_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async createSessionCheckpointInternal(
        token: BrowserLiveSessionLifecycleToken,
        label?: string,
    ): Promise<BrowserSessionCheckpointActionResult<BrowserSessionCheckpointSnapshot>> {
        if (!this.hostController || !this.sessionId || this.status !== "connected") {
            return { ok: false, code: "live_session_not_connected", message: "创建检查点需要已连接的编辑会话。" };
        }
        const trimmedLabel = typeof label === "string" && label.trim().length > 0 ? label.trim().slice(0, 128) : undefined;
        const created = await this.hostController.createCheckpoint({
            sessionId: this.sessionId,
            expectedRevision: this.revision,
            ...(trimmedLabel ? { label: trimmedLabel } : {}),
        });
        this.assertLifecycleCurrent(token, true);
        if (!created.ok || !created.data) {
            return {
                ok: false,
                code: created.error?.code || "checkpoint_create_failed",
                message: created.error?.message || "创建检查点失败。",
            };
        }
        if (this.workingProject) {
            this.checkpointProjects.set(created.data.checkpointId, cloneProjectSharingBytes(this.workingProject));
            this.pruneStaleCheckpointProjects();
        }
        return { ok: true, data: cloneJson(created.data) };
    }

    listSessionCheckpoints(): BrowserSessionCheckpointSnapshot[] {
        if (!this.hostController || !this.sessionId || this.status !== "connected") return [];
        try {
            const listed = this.hostController.listCheckpoints({ sessionId: this.sessionId });
            if (listed.ok && Array.isArray(listed.data)) {
                this.pruneStaleCheckpointProjects(listed.data);
                return cloneJson(listed.data);
            }
        } catch (error) {
            console.warn("[Editor Session] listCheckpoints failed", error);
        }
        return [];
    }

    async restoreSessionCheckpoint(
        checkpointId: string,
    ): Promise<BrowserSessionCheckpointActionResult<{ revision: number; dirty: boolean }>> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.restoreSessionCheckpointInternal(token, checkpointId),
            );
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "checkpoint_restore_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async restoreSessionCheckpointInternal(
        token: BrowserLiveSessionLifecycleToken,
        checkpointId: string,
    ): Promise<BrowserSessionCheckpointActionResult<{ revision: number; dirty: boolean }>> {
        if (!this.runtime || !this.hostController || !this.sessionId || this.status !== "connected") {
            return { ok: false, code: "live_session_not_connected", message: "恢复检查点需要已连接的编辑会话。" };
        }
        const restored = await this.hostController.restoreCheckpoint({
            sessionId: this.sessionId,
            checkpointId,
            expectedRevision: this.revision,
        });
        this.assertLifecycleCurrent(token, true);
        if (!restored.ok || !restored.data) {
            return {
                ok: false,
                code: restored.error?.code || "checkpoint_restore_failed",
                message: restored.error?.message || "恢复检查点失败。",
            };
        }

        const cachedProject = this.checkpointProjects.get(checkpointId) ?? null;
        const syncedProject = await this.readHydratedSessionProject(
            restored.data.revision,
            cachedProject,
            token,
        );
        if (!syncedProject) {
            return {
                ok: false,
                code: "checkpoint_sync_failed",
                message: "检查点已恢复，但未能同步本地工程状态。",
            };
        }

        this.revision = restored.data.revision;
        this.dirty = restored.data.dirty;
        this.uamFidelity = restored.data.uamFidelity;
        this.uamFidelityReport = restored.data.uamFidelityReport
            ? cloneJson(restored.data.uamFidelityReport)
            : undefined;
        this.lastSaveTarget = null;
        this.setWorkingProject(
            syncedProject,
            this.projectSource === "browser_workspace" ? "BrowserWorkspace" : "UamBaseline",
        );
        return {
            ok: true,
            data: {
                revision: this.revision,
                dirty: this.dirty,
            },
        };
    }

    async discardSessionCheckpoint(
        checkpointId: string,
    ): Promise<BrowserSessionCheckpointActionResult<{ checkpointId: string; discarded: true }>> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.discardSessionCheckpointInternal(token, checkpointId),
            );
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return { ok: false, code: error.code, message: error.message };
            }
            return {
                ok: false,
                code: "checkpoint_discard_failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private async discardSessionCheckpointInternal(
        token: BrowserLiveSessionLifecycleToken,
        checkpointId: string,
    ): Promise<BrowserSessionCheckpointActionResult<{ checkpointId: string; discarded: true }>> {
        if (!this.hostController || !this.sessionId || this.status !== "connected") {
            return { ok: false, code: "live_session_not_connected", message: "删除检查点需要已连接的编辑会话。" };
        }
        const discarded = await this.hostController.discardCheckpoint({
            sessionId: this.sessionId,
            checkpointId,
        });
        this.assertLifecycleCurrent(token, true);
        if (!discarded.ok || !discarded.data) {
            return {
                ok: false,
                code: discarded.error?.code || "checkpoint_discard_failed",
                message: discarded.error?.message || "删除检查点失败。",
            };
        }
        this.checkpointProjects.delete(checkpointId);
        return {
            ok: true,
            data: { checkpointId: discarded.data.checkpointId, discarded: true },
        };
    }

    private pruneStaleCheckpointProjects(activeList?: readonly BrowserSessionCheckpointSnapshot[]): void {
        const checkpoints = activeList ?? (() => {
            if (!this.hostController || !this.sessionId) return [];
            const listed = this.hostController.listCheckpoints({ sessionId: this.sessionId });
            return listed.ok && Array.isArray(listed.data) ? listed.data : [];
        })();
        const activeIds = new Set(checkpoints.map((item) => item.checkpointId));
        for (const id of [...this.checkpointProjects.keys()]) {
            if (!activeIds.has(id)) this.checkpointProjects.delete(id);
        }
    }

    private async readHydratedSessionProject(
        expectedRevision: number,
        fallbackProject: unknown | null,
        token: BrowserLiveSessionLifecycleToken,
    ): Promise<unknown | null> {
        if (!this.runtime || !this.sessionId) return fallbackProject ? cloneProjectSharingBytes(fallbackProject) : null;
        if (typeof this.runtime.readSessionState !== "function") {
            return fallbackProject ? cloneProjectSharingBytes(fallbackProject) : null;
        }
        const read = this.runtime.readSessionState({
            sessionId: this.sessionId,
            expectedRevision,
        });
        if (!read.ok || !read.data?.project) {
            return fallbackProject ? cloneProjectSharingBytes(fallbackProject) : null;
        }
        const project = cloneProjectSharingBytes(read.data.project) as {
            packages?: Array<{
                id?: string;
                resources?: Array<{
                    id?: string;
                    kind?: string;
                    sourceBytes?: Uint8Array;
                }>;
            }>;
        };
        const fallbackBytes = indexProjectResourceBytes(fallbackProject);
        const missingSelectors: EditorResourceSelector[] = [];
        const targetByKey = new Map<string, { sourceBytes?: Uint8Array }>();

        for (const pkg of project.packages || []) {
            if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
            for (const resource of pkg.resources) {
                if (!resource?.id || resource.kind === "component") continue;
                const key = `${pkg.id}\0${resource.id}`;
                targetByKey.set(key, resource);
                const cached = fallbackBytes.get(key) ?? this.getResourceSourceBytes({
                    packageId: pkg.id,
                    resourceId: resource.id,
                });
                if (cached) {
                    resource.sourceBytes = cached;
                } else {
                    missingSelectors.push({ packageId: pkg.id, resourceId: resource.id });
                }
            }
        }

        if (missingSelectors.length > 0 && this.hostController) {
            const batchSize = 64;
            for (let offset = 0; offset < missingSelectors.length; offset += batchSize) {
                const slice = missingSelectors.slice(offset, offset + batchSize);
                const batch = await this.hostController.readResourceBytesBatch({
                    sessionId: this.sessionId,
                    expectedRevision,
                    selectors: slice,
                });
                this.assertLifecycleCurrent(token, true);
                if (!batch.ok || !batch.data) continue;
                for (const item of batch.data.items) {
                    if (item.sourceBytes instanceof Uint8Array && item.sourceBytes.byteLength > 0) {
                        const target = targetByKey.get(`${item.selector.packageId}\0${item.selector.resourceId}`);
                        if (target) target.sourceBytes = item.sourceBytes;
                    }
                }
            }
        }
        return project;
    }

    queryResourceReferencesPage(
        selector: EditorResourceSelector,
        options?: { limit?: number; cursor?: string; expectedRevision?: number },
    ): (InboundResourceReferencesSnapshot & { revision: number; nextCursor?: string }) | null {
        if (!this.runtime?.queryResourceReferences || !this.sessionId) return null;
        const revision = options?.expectedRevision ?? this.revision;
        const result = this.runtime.queryResourceReferences({
            sessionId: this.sessionId,
            selector,
            expectedRevision: revision,
            ...(options?.cursor !== undefined ? { cursor: options.cursor } : {}),
            ...(options?.limit !== undefined ? { limit: options.limit } : {}),
        });
        if (!result.ok || !result.data) return null;
        return {
            revision: result.data.revision,
            target: cloneJson(result.data.target),
            references: cloneJson(result.data.references),
            uninspectedBitmapFonts: cloneJson(result.data.uninspectedBitmapFonts),
            totalMatched: result.data.totalMatched,
            truncated: result.data.truncated,
            ...(result.data.nextCursor !== undefined ? { nextCursor: result.data.nextCursor } : {}),
        };
    }

    queryResourceReferences(
        selector: EditorResourceSelector,
        limit = 2000,
    ): InboundResourceReferencesSnapshot | null {
        if (this.runtime?.queryResourceReferences && this.sessionId) {
            const firstPage = this.queryResourceReferencesPage(selector, { limit });
            if (firstPage) {
                if (!firstPage.truncated || !firstPage.nextCursor || limit < 2000) {
                    return {
                        target: firstPage.target,
                        references: firstPage.references,
                        uninspectedBitmapFonts: firstPage.uninspectedBitmapFonts,
                        totalMatched: firstPage.totalMatched,
                        truncated: firstPage.truncated,
                    };
                }
                const references = [...firstPage.references];
                let cursor: string | undefined = firstPage.nextCursor;
                let truncated: boolean = firstPage.truncated;
                const maxExtraPages = 50;
                for (let page = 0; page < maxExtraPages && cursor; page += 1) {
                    const nextPage = this.queryResourceReferencesPage(selector, {
                        limit,
                        cursor,
                        expectedRevision: firstPage.revision,
                    });
                    if (!nextPage) break;
                    references.push(...nextPage.references);
                    truncated = Boolean(nextPage.truncated);
                    cursor = nextPage.nextCursor;
                }
                return {
                    target: firstPage.target,
                    references,
                    uninspectedBitmapFonts: firstPage.uninspectedBitmapFonts,
                    totalMatched: firstPage.totalMatched,
                    truncated,
                };
            }
        }
        if (this.workingProject && this.backendModule?.collectInboundResourceReferences) {
            const collected = this.backendModule.collectInboundResourceReferences(this.workingProject, selector);
            return {
                target: cloneJson(collected.target),
                references: cloneJson(collected.references),
                uninspectedBitmapFonts: cloneJson(collected.uninspectedBitmapFonts),
                totalMatched: collected.references.length,
                truncated: false,
            };
        }
        return null;
    }

    collectInboundResourceReferences(
        projectValue: unknown,
        selector: EditorResourceSelector,
    ): InboundResourceReferencesSnapshot | null {
        if (!projectValue || !this.backendModule?.collectInboundResourceReferences) return null;
        const collected = this.backendModule.collectInboundResourceReferences(projectValue, selector);
        return {
            target: cloneJson(collected.target),
            references: cloneJson(collected.references),
            uninspectedBitmapFonts: cloneJson(collected.uninspectedBitmapFonts),
            totalMatched: collected.references.length,
            truncated: false,
        };
    }

    captureSessionIdentity(): BrowserLiveSessionIdentity | null {
        if (!this.acceptingOperations || this.status !== "connected" || !this.sessionId) return null;
        return {
            generation: this.lifecycleGeneration,
            sessionId: this.sessionId,
            revision: this.revision,
        };
    }

    isSessionIdentityCurrent(identity: BrowserLiveSessionIdentity): boolean {
        return this.acceptingOperations
            && this.status === "connected"
            && identity.generation === this.lifecycleGeneration
            && identity.sessionId === this.sessionId
            && identity.revision === this.revision;
    }

    getFairyPackageBackend(): FairyPackageBackendModule | null {
        const backend = this.backendModule;
        if (!backend?.createBackendStorageFileSystem || !backend.ProjectReader || !backend.liftDocumentToUamProject) {
            return null;
        }
        return {
            BackendRuntime: backend.BackendRuntime,
            createBackendStorageFileSystem: backend.createBackendStorageFileSystem,
            ProjectReader: backend.ProjectReader,
            liftDocumentToUamProject: backend.liftDocumentToUamProject,
        };
    }

    getProjectManifestParser(): ((input: string | unknown) => unknown) | null {
        const parse = this.backendModule?.parseProjectManifest;
        return typeof parse === "function" ? parse : null;
    }

    lintWorkingProject(options?: {
        rules?: readonly UamCraftRule[];
        includeHeuristics?: boolean;
    }): UamCraftDiagnostic[] | null {
        const lint = this.backendModule?.lintUamProject;
        if (typeof lint !== "function" || !this.workingProject) return null;
        try {
            return cloneJson(lint(this.workingProject, options));
        } catch (error) {
            console.warn("[Editor Session] lintUamProject failed", error);
            return null;
        }
    }

    async compileComponentPreview(
        selector: { packageId: string; componentResourceId: string },
        options?: { branch?: string; allowDirty?: boolean },
    ): Promise<BrowserLiveComponentPreviewResult> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.compileComponentPreviewInternal(token, selector, options),
            );
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return {
                    ok: false,
                    code: "live_session_reset",
                    message: error.message,
                };
            }
            const message = error instanceof Error ? error.message : String(error);
            return {
                ok: false,
                code: "preview_compile_failed",
                message,
            };
        }
    }

    private async compileComponentPreviewInternal(
        token: BrowserLiveSessionLifecycleToken,
        selector: { packageId: string; componentResourceId: string },
        options?: { branch?: string; allowDirty?: boolean },
    ): Promise<BrowserLiveComponentPreviewResult> {
        if (!this.runtime || !this.sessionId || this.status !== "connected") {
            return {
                ok: false,
                code: "live_session_not_connected",
                message: "实时预览编译需要已连接的浏览器编辑会话。",
            };
        }
        const compiler = this.backendModule?.compileBackendSessionComponentPreview;
        if (typeof compiler !== "function") {
            return {
                ok: false,
                code: "preview_compile_unavailable",
                message: "当前运行时包不支持单组件即时预览编译。",
            };
        }
        const compiled = await compiler(this.runtime, {
            sessionId: this.sessionId,
            expectedRevision: this.revision,
            allowDirty: options?.allowDirty ?? true,
            selector,
            ...(options?.branch ? { branch: options.branch } : {}),
            compressed: false,
            forceExportTarget: true,
            includeGlobalCommonResources: true,
        });
        this.assertLifecycleCurrent(token, true);
        if (!compiled.ok || !compiled.data) {
            return {
                ok: false,
                code: compiled.error?.code || "preview_compile_failed",
                message: compiled.error?.message || "单组件即时预览编译失败。",
            };
        }
        return { ok: true, data: compiled.data };
    }

    async publishRuntimeBundle(
        snapshot: EditorProjectSnapshot,
        options: {
            packageIds?: string[];
            branch?: string;
            projectType?: BrowserPublishProjectType;
            codeGeneration?: "reject" | "skip" | false | { enabled: boolean; output?: string };
            concurrency?: number;
            signal?: AbortSignal;
            onProgress?: (event: BrowserPublishProgressEvent) => void;
        } = {},
    ): Promise<{
        success: boolean;
        aborted?: boolean;
        fileCount: number;
        codeFileCount: number;
        packageCount: number;
        projectType: BrowserPublishProjectType;
        updatedRuntimePreview: boolean;
        diagnostics: Array<{ level: string; code?: string; message: string }>;
        archive?: BrowserWorkspaceExport;
    }> {
        const projectStorage = this.projectStorage;
        const adapter = projectStorage?.getAdapter();
        if (projectStorage && adapter && !await adapter.exists(projectStorage.getFairyPath())) {
            const bootstrap = await this.bootstrapWorkspace();
            if (!bootstrap.connect.ok || !bootstrap.save.ok || !bootstrap.reload.ok) {
                throw new Error("Browser publish could not initialize the empty browser workspace.");
            }
        }
        return this.runLifecycleOperation((token) => this.publishRuntimeBundleInternal(token, snapshot, options));
    }

    private async publishRuntimeBundleInternal(
        token: BrowserLiveSessionLifecycleToken,
        snapshot: EditorProjectSnapshot,
        options: {
            packageIds?: string[];
            branch?: string;
            projectType?: BrowserPublishProjectType;
            codeGeneration?: "reject" | "skip" | false | { enabled: boolean; output?: string };
            concurrency?: number;
            signal?: AbortSignal;
            onProgress?: (event: BrowserPublishProgressEvent) => void;
        },
    ): Promise<{
        success: boolean;
        aborted?: boolean;
        fileCount: number;
        codeFileCount: number;
        packageCount: number;
        projectType: BrowserPublishProjectType;
        updatedRuntimePreview: boolean;
        diagnostics: Array<{ level: string; code?: string; message: string }>;
        archive?: BrowserWorkspaceExport;
    }> {
        this.assertLifecycleCurrent(token, true);
        const backendModule = this.backendModule;
        const adapter = this.projectStorage?.getAdapter();
        if (!backendModule?.ProjectReader || !backendModule.publishBrowser || !this.fileSystem || !adapter || !this.projectStorage) {
            throw new Error("Browser publish requires a connected workspace-backed OpenFairyGUI session.");
        }

        const supportedTargets = this.getSupportedPublishProjectTypes();
        const targetProjectType: BrowserPublishProjectType = options.projectType
            && supportedTargets.includes(options.projectType)
            ? options.projectType
            : "layabox";
        const isLayaPreviewTarget = targetProjectType === "layabox";
        const selectedPackageNames = options.packageIds?.flatMap((id) => {
            const name = snapshot.packages.find((pkg) => pkg.id === id)?.name;
            return name ? [name] : [];
        });

        const reader = new backendModule.ProjectReader(this.fileSystem);
        let document: unknown;
        try {
            document = await reader.read(this.projectStorage.getFairyPath(), {
                hydrateResourceBytes: true,
                hydrateImageSizes: false,
                ...(selectedPackageNames && selectedPackageNames.length > 0
                    ? { hydratePackages: selectedPackageNames }
                    : {}),
                concurrency: 8,
                signal: options.signal,
            });
        } catch (error) {
            if (options.signal?.aborted) {
                return {
                    success: false,
                    aborted: true,
                    fileCount: 0,
                    codeFileCount: 0,
                    packageCount: 0,
                    projectType: targetProjectType,
                    updatedRuntimePreview: false,
                    diagnostics: [{
                        level: "info",
                        code: "publish_aborted",
                        message: "浏览器发布已取消。",
                    }],
                };
            }
            throw error;
        }
        this.assertLifecycleCurrent(token, true);
        const output = isLayaPreviewTarget ? ".fairygui-runtime" : targetProjectType;
        const memoryOutput = isLayaPreviewTarget ? null : createInMemoryPublishOutputAdapter();
        const projectAllowGenCode = Boolean(
            (this.workingProject as {
                settings?: { publish?: { codeGeneration?: { allowGenCode?: boolean } } };
            } | null)?.settings?.publish?.codeGeneration?.allowGenCode === true,
        );
        const explicitCodeGen = options.codeGeneration;
        const codeMemoryOutput = (
            (typeof explicitCodeGen === "object" && explicitCodeGen !== null && explicitCodeGen.enabled)
            || (explicitCodeGen === undefined && projectAllowGenCode)
        )
            ? createInMemoryPublishOutputAdapter()
            : null;
        const resolvedCodeGenOutput = (
            typeof explicitCodeGen === "object" && explicitCodeGen !== null && explicitCodeGen.output
        )
            ? explicitCodeGen.output
            : "code";
        const codeGenerationOption = explicitCodeGen === "reject" || explicitCodeGen === "skip" || explicitCodeGen === false
            ? explicitCodeGen
            : codeMemoryOutput
                ? {
                    enabled: true,
                    output: resolvedCodeGenOutput,
                    outputFileSystem: {
                        ...codeMemoryOutput.adapter,
                        deleteFile: (filePath: string) => codeMemoryOutput.adapter.unlink(filePath),
                    },
                }
                : "skip";
        const result = await backendModule.publishBrowser({
            document,
            sourceFileSystem: this.fileSystem,
            outputFileSystem: memoryOutput ? memoryOutput.adapter : adapter,
            projectType: targetProjectType,
            output,
            packages: selectedPackageNames,
            branch: options.branch || undefined,
            codeGeneration: codeGenerationOption,
            concurrency: options.concurrency ?? 4,
            signal: options.signal,
            onProgress: options.onProgress,
            ...this.getComponentExtensionsOption(),
        });
        this.assertLifecycleCurrent(token, true);
        if (!result.success) {
            const aborted = Boolean(
                options.signal?.aborted
                || result.diagnostics.some((diagnostic) => diagnostic.code === "publish_aborted"),
            );
            return {
                success: false,
                ...(aborted ? { aborted: true } : {}),
                fileCount: result.files.length,
                codeFileCount: 0,
                packageCount: 0,
                projectType: targetProjectType,
                updatedRuntimePreview: false,
                diagnostics: result.diagnostics,
            };
        }

        const codeFiles = codeMemoryOutput ? codeMemoryOutput.getFiles() : [];
        const publishedIds = options.packageIds ? new Set(options.packageIds) : null;
        if (!isLayaPreviewTarget && memoryOutput) {
            const exportedFiles = [...memoryOutput.getFiles(), ...codeFiles];
            const publishedPackageCount = snapshot.packages.filter((pkg) => !publishedIds || publishedIds.has(pkg.id)).length;
            const archive = await this.projectStorage.exportFilesAsZip(exportedFiles, targetProjectType);
            return {
                success: true,
                fileCount: result.files.length,
                codeFileCount: codeFiles.length,
                packageCount: publishedPackageCount,
                projectType: targetProjectType,
                updatedRuntimePreview: false,
                diagnostics: result.diagnostics,
                archive,
            };
        }

        const publishedFiles = result.files.map((file) => file.path.replaceAll("\\", "/").split("/").pop() || "");
        const packages = snapshot.packages.flatMap((pkg) => {
            if (publishedIds && !publishedIds.has(pkg.id)) return [];
            const files = publishedFiles.filter((file) =>
                file === `${pkg.publishName}.fui` || file.startsWith(`${pkg.publishName}_`),
            );
            return files.includes(`${pkg.publishName}.fui`)
                ? [{
                    packageId: pkg.id,
                    packageName: pkg.name,
                    publishName: pkg.publishName,
                    resourceKey: `${output}/${pkg.publishName}`,
                    files,
                }]
                : [];
        });
        let previousPackages: typeof packages = [];
        const manifestPath = `${output}/manifest.json`;
        if (publishedIds && await adapter.exists(manifestPath)) {
            try {
                const previous = JSON.parse(await adapter.readFile(manifestPath)) as { packages?: typeof packages };
                previousPackages = (previous.packages || []).filter((pkg) => !publishedIds.has(pkg.packageId));
            } catch {
                previousPackages = [];
            }
        }
        await adapter.writeFile(manifestPath, `${JSON.stringify({
            schemaVersion: 1,
            generatedAt: new Date().toISOString(),
            source: { projectId: snapshot.project.id },
            packages: [...previousPackages, ...packages],
        }, null, 2)}\n`);
        this.assertLifecycleCurrent(token, true);
        const archive = await this.projectStorage.exportRuntimeBundleZip(codeFiles).catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`Browser runtime ZIP export failed: ${message}`);
        });
        this.assertLifecycleCurrent(token, true);

        return {
            success: true,
            fileCount: result.files.length,
            codeFileCount: codeFiles.length,
            packageCount: packages.length,
            projectType: targetProjectType,
            updatedRuntimePreview: true,
            diagnostics: result.diagnostics,
            archive,
        };
    }

    async reset(): Promise<BrowserLiveSessionResetResult> {
        if (this.resetOperation) return this.resetOperation;
        this.acceptingOperations = false;
        this.lifecycleGeneration += 1;
        const pending = [...this.inFlightOperations];
        const operation = (async (): Promise<BrowserLiveSessionResetResult> => {
            try {
                await Promise.all(pending);
                const runtime = this.runtime;
                const sessionId = this.sessionId;
                if (runtime && sessionId) {
                    let closed: Awaited<ReturnType<BrowserBackendRuntime["closeSession"]>>;
                    try {
                        closed = await runtime.closeSession({ sessionId });
                    } catch (error) {
                        const message = error instanceof Error ? error.message : String(error);
                        this.status = "failed";
                        this.error = `Failed to close the previous browser live session: ${message}`;
                        return { ok: false, errorCode: "live_session_close_failed", message: this.error };
                    }
                    if (!closed.ok && closed.error?.code !== "session_not_found") {
                        this.status = "failed";
                        this.error = closed.error?.message || "Failed to close the previous browser live session.";
                        return {
                            ok: false,
                            errorCode: closed.error?.code || "live_session_close_failed",
                            message: this.error,
                        };
                    }
                }

                this.clearSessionState();
                return { ok: true };
            } finally {
                this.acceptingOperations = true;
            }
        })();
        this.resetOperation = operation;
        try {
            return await operation;
        } finally {
            if (this.resetOperation === operation) this.resetOperation = null;
        }
    }

    private clearSessionState(): void {
        this.status = "idle";
        this.runtime = null;
        this.hostController = null;
        this.backendModule = null;
        this.fileSystem = null;
        this.sessionId = "";
        this.revision = 0;
        this.dirty = false;
        this.uamFidelity = undefined;
        this.uamFidelityReport = undefined;
        this.lockHeld = undefined;
        this.backendPackageVersion = "";
        this.backendBuildSource = "npm_package";
        this.backendContractVersion = "";
        this.capabilitySchemaVersion = 0;
        this.error = "";
        this.projectSource = "uam_baseline";
        this.workspaceRestoreStatus = "unavailable";
        this.workspaceRestoreMessage = "";
        this.workingProject = null;
        this.checkpointProjects.clear();
        this.resourceBytesIndexProject = null;
        this.resourceBytesIndex.clear();
        this.currentProjectSnapshot = null;
        this.lastSaveTarget = null;
    }

    private runLifecycleOperation<T>(
        operation: (token: BrowserLiveSessionLifecycleToken) => Promise<T>,
    ): Promise<T> {
        if (!this.acceptingOperations) {
            return Promise.reject(new BrowserLiveSessionLifecycleInterruptedError());
        }
        const token: BrowserLiveSessionLifecycleToken = {
            generation: this.lifecycleGeneration,
            runtime: this.runtime,
            sessionId: this.sessionId,
            revision: this.revision,
        };
        const result = operation(token);
        const settled = result.then(() => undefined, () => undefined);
        this.inFlightOperations.add(settled);
        void settled.finally(() => this.inFlightOperations.delete(settled));
        return result;
    }

    private isLifecycleCurrent(
        token: BrowserLiveSessionLifecycleToken,
        requireIdentity = false,
    ): boolean {
        return (
            this.acceptingOperations
            && token.generation === this.lifecycleGeneration
            && (!requireIdentity || (token.runtime === this.runtime && token.sessionId === this.sessionId))
        );
    }

    private assertLifecycleCurrent(
        token: BrowserLiveSessionLifecycleToken,
        requireIdentity = false,
    ): void {
        if (!this.isLifecycleCurrent(token, requireIdentity)) {
            throw new BrowserLiveSessionLifecycleInterruptedError();
        }
        if (requireIdentity && token.revision !== this.revision) {
            throw new BrowserLiveSessionLifecycleInterruptedError("revision");
        }
    }

    private createInterruptedState(): BrowserLiveSessionState {
        return {
            ...this.getState(),
            status: "idle",
            liveSession: false,
            error: "Browser live session lifecycle changed while connecting.",
        };
    }

    private createInterruptedTransactionResult(
        error: BrowserLiveSessionLifecycleInterruptedError,
    ): BrowserLiveTransactionResult {
        const stale = error.reason === "revision";
        return {
            ok: false,
            error: {
                code: error.code,
                message: stale
                    ? "The browser live session revision changed before the transaction completed."
                    : "The browser live session changed before the transaction completed.",
            },
            diagnostics: this.createDiagnostics("error", stale
                ? "LIVE_SESSION_STALE"
                : "LIVE_SESSION_RESET"),
            raw: null,
        };
    }

    private createInterruptedSaveResult(error: BrowserLiveSessionLifecycleInterruptedError): {
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    } {
        const stale = error.reason === "revision";
        return {
            save: {
                ok: false,
                errorCode: error.code,
                message: stale
                    ? "The browser live session revision changed before save verification completed."
                    : "The browser live session changed before save verification completed.",
            },
            reload: {
                ok: false,
                status: "skipped",
                message: stale ? "A newer revision invalidated save verification." : "Session reset interrupted save verification.",
            },
            events: {
                ok: false,
                kinds: [],
                message: stale ? "A newer revision invalidated event collection." : "Session reset interrupted event collection.",
            },
            diagnostics: this.createDiagnostics("error", stale
                ? "LIVE_SESSION_STALE"
                : "LIVE_SESSION_RESET"),
        };
    }

    private createInterruptedBootstrapResult(): {
        connect: BrowserSaveStepResult;
        materialize: BrowserSaveStepResult;
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    } {
        return {
            connect: { ok: false, message: "Browser live session reset interrupted workspace bootstrap." },
            materialize: { ok: false, message: "Workspace bootstrap was interrupted." },
            save: { ok: false, errorCode: "live_session_reset", message: "Workspace bootstrap was interrupted." },
            reload: { ok: false, status: "skipped", message: "Workspace bootstrap was interrupted." },
            events: { ok: false, kinds: [], message: "Workspace bootstrap was interrupted." },
            diagnostics: this.createDiagnostics("error", "LIVE_SESSION_RESET"),
        };
    }

    async connect(): Promise<BrowserLiveSessionState> {
        if (this.status === "connected") return this.getState();
        if (this.connectOperation) return this.connectOperation;
        if (!this.acceptingOperations) return this.createInterruptedState();
        const operation = this.runLifecycleOperation((token) => this.connectInternal(token));
        this.connectOperation = operation;
        try {
            return await operation;
        } finally {
            if (this.connectOperation === operation) this.connectOperation = null;
        }
    }

    private async connectInternal(token: BrowserLiveSessionLifecycleToken): Promise<BrowserLiveSessionState> {
        this.status = "loading";
        this.error = "";
        this.projectSource = "uam_baseline";
        this.workspaceRestoreStatus = "unavailable";
        this.workspaceRestoreMessage = "";
        this.workingProject = null;
        this.resourceBytesIndexProject = null;
        this.resourceBytesIndex.clear();
        this.currentProjectSnapshot = null;
        this.lastSaveTarget = null;

        try {
            if (this.runtime && this.sessionId) {
                const previousRuntime = this.runtime;
                const previousSessionId = this.sessionId;
                const closed = await previousRuntime.closeSession({ sessionId: previousSessionId });
                this.assertLifecycleCurrent(token);
                if (!closed.ok && closed.error?.code !== "session_not_found") {
                    throw new Error(closed.error?.message || "Failed to close the previous browser live session.");
                }
                this.runtime = null;
                this.hostController = null;
                this.sessionId = "";
                this.lockHeld = false;
                this.checkpointProjects.clear();
            }
            const [baseline, backendModule] = await Promise.all([
                loadBrowserLiveSessionBaseline(),
                importBrowserBackendBundle(),
            ]);
            this.assertLifecycleCurrent(token);

            const storageInput = await this.createStorageOpenInput(backendModule, token);
            this.assertLifecycleCurrent(token);
            const sessionProject = await this.resolveSessionProject(baseline, backendModule, storageInput, token);
            this.assertLifecycleCurrent(token);
            const restoringWorkspace = Boolean(storageInput && this.getState().projectSource === "browser_workspace");
            const runtimeOptions = {
                ...(restoringWorkspace ? { fileSystem: storageInput?.fileSystem } : {}),
                ...this.getComponentExtensionsOption(),
            };
            const runtime = new backendModule.BackendRuntime(
                Object.keys(runtimeOptions).length > 0 ? runtimeOptions : undefined,
            );
            const opened = restoringWorkspace
                ? await runtime.openSession({ projectPath: "." })
                : runtime.openProjectSession({
                    project: sessionProject,
                    canonicalProjectPath: storageInput
                        ? undefined
                        : "memory://browser-live-session",
                    storage: storageInput || undefined,
                });

            if (!opened.ok || !opened.data) {
                this.assertLifecycleCurrent(token);
                throw new Error(formatBackendOpenError(opened));
            }
            if (!this.isLifecycleCurrent(token)) {
                try {
                    await runtime.closeSession({ sessionId: opened.data.sessionId });
                } catch {
                    // Best-effort cleanup so an interrupted openSession does not leak its session lock.
                }
                throw new BrowserLiveSessionLifecycleInterruptedError();
            }

            this.runtime = runtime;
            this.hostController = typeof backendModule.createBackendHostController === "function"
                ? backendModule.createBackendHostController(runtime)
                : null;
            this.backendModule = backendModule;
            this.checkpointProjects.clear();
            registerOpenFairyGuiCoreUtilities({
                encodeJta: backendModule.encodeJta,
                parseJta: backendModule.parseJta,
                extractTranslationStrings: backendModule.extractTranslationStrings,
                parseStringsXml: backendModule.parseStringsXml,
                serializeStringsXml: backendModule.serializeStringsXml,
                browserPublishProjectTypes: backendModule.BROWSER_PUBLISH_PROJECT_TYPES,
            });
            this.sessionId = opened.data.sessionId;
            this.revision = opened.data.revision;
            this.dirty = opened.data.dirty;
            this.uamFidelity = opened.data.uamFidelity;
            this.uamFidelityReport = opened.data.uamFidelityReport
                ? cloneJson(opened.data.uamFidelityReport)
                : undefined;
            this.lockHeld = opened.data.lockHeld;
            this.backendPackageVersion = baseline.source.packageVersion;
            this.backendBuildSource = baseline.source.sourceKind ?? "npm_package";
            this.backendContractVersion = backendModule.BACKEND_CONTRACT_VERSION;
            this.capabilitySchemaVersion = backendModule.BACKEND_CAPABILITY_SCHEMA_VERSION;
            const sessionSource = this.getState().projectSource;
            this.setWorkingProject(sessionProject, sessionSource === "browser_workspace" ? "BrowserWorkspace" : "UamBaseline");
            this.status = "connected";
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return this.createInterruptedState();
            }
            this.status = "failed";
            this.runtime = null;
            this.hostController = null;
            this.backendModule = null;
            this.checkpointProjects.clear();
            this.fileSystem = null;
            this.sessionId = "";
            this.uamFidelity = undefined;
            this.uamFidelityReport = undefined;
            this.lockHeld = undefined;
            this.projectSource = "uam_baseline";
            this.workspaceRestoreStatus = "failed";
            this.error = error instanceof Error ? error.message : String(error);
            this.workspaceRestoreMessage = this.error;
            this.workingProject = null;
            this.currentProjectSnapshot = null;
            this.lastSaveTarget = null;
        }

        return this.getState();
    }

    async bootstrapWorkspace(): Promise<{
        target?: BrowserSaveTarget;
        connect: BrowserSaveStepResult;
        materialize?: BrowserSaveStepResult;
        apply?: BrowserSaveStepResult;
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    }> {
        try {
            return await this.runLifecycleOperation((token) => this.bootstrapWorkspaceInternal(token));
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return this.createInterruptedBootstrapResult();
            }
            throw error;
        }
    }

    private async bootstrapWorkspaceInternal(token: BrowserLiveSessionLifecycleToken): Promise<{
        target?: BrowserSaveTarget;
        connect: BrowserSaveStepResult;
        materialize?: BrowserSaveStepResult;
        apply?: BrowserSaveStepResult;
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    }> {
        const connected = await this.connect();
        this.assertLifecycleCurrent(token);
        const connect: BrowserSaveStepResult = {
            ok: connected.status === "connected",
            revision: connected.revision,
            dirty: connected.dirty,
            message: connected.status === "connected" ? undefined : connected.error || connected.boundary,
        };
        if (connected.status !== "connected") {
            return {
                connect,
                materialize: { ok: false, message: "Bootstrap skipped because the browser live session is not connected." },
                save: { ok: false, message: "Bootstrap save did not run." },
                reload: { ok: false, status: "skipped", message: "Bootstrap save did not run." },
                events: { ok: false, kinds: [], message: "Bootstrap save did not run." },
                diagnostics: this.createDiagnostics("error", "WORKSPACE_BOOTSTRAP_SESSION_UNAVAILABLE"),
            };
        }

        const runtime = this.runtime;
        if (!runtime || !this.fileSystem || !this.projectStorage) {
            return {
                connect,
                materialize: { ok: false, revision: this.revision, dirty: this.dirty, message: "Browser workspace storage is not attached." },
                save: { ok: false, revision: this.revision, dirty: this.dirty, message: "Bootstrap save did not run." },
                reload: { ok: false, status: "skipped", message: "Bootstrap save did not run." },
                events: { ok: false, kinds: [], message: "Bootstrap save did not run." },
                diagnostics: this.createDiagnostics("error", "WORKSPACE_BOOTSTRAP_STORAGE_UNAVAILABLE"),
            };
        }

        const adapter = this.projectStorage.getAdapter();
        const projectExists = adapter && await adapter.exists(this.projectStorage.getFairyPath());
        this.assertLifecycleCurrent(token);
        if (projectExists) {
            return {
                connect,
                materialize: {
                    ok: true,
                    revision: this.revision,
                    dirty: this.dirty,
                    message: "Workspace project file already exists; bootstrap did not change the session.",
                },
                save: {
                    ok: true,
                    revision: this.revision,
                    dirty: this.dirty,
                    message: "Workspace is already bootstrapped.",
                },
                reload: {
                    ok: true,
                    status: "skipped",
                    message: "Workspace is already bootstrapped.",
                },
                events: this.getSaveEvents(),
                diagnostics: this.createDiagnostics("info", "BROWSER_WORKSPACE_ALREADY_BOOTSTRAPPED"),
            };
        }

        const baseline = await loadBrowserLiveSessionBaseline();
        this.assertLifecycleCurrent(token);
        const target = createBootstrapTarget(baseline);

        if (typeof runtime.materializeSession === "function") {
            const materialized = await runtime.materializeSession({
                sessionId: this.sessionId,
                expectedRevision: this.revision,
                mode: "fullProject",
                reason: "workspace_bootstrap",
            });
            this.assertLifecycleCurrent(token);
            const diagnostics = this.collectDiagnostics(materialized);
            if (materialized.ok && materialized.data) {
                this.revision = materialized.data.revision;
                this.dirty = materialized.data.dirty;
            } else {
                const report = materialized.error?.fidelityReport
                    ?? materialized.session?.uamFidelityReport
                    ?? materialized.snapshot?.uamFidelityReport;
                if (report) this.uamFidelityReport = cloneJson(report);
            }

            const save = summarizeSaveResult(materialized);
            const reload = save.ok
                ? await this.reloadSavedTarget(target ?? undefined, token, false, { forceFullBinaryReload: true })
                : {
                    ok: false,
                    status: "skipped" as const,
                    message: "Materialize failed.",
                };
            this.assertLifecycleCurrent(token);
            const events = this.getSaveEvents();

            return {
                target: target ?? undefined,
                connect,
                materialize: {
                    ok: true,
                    revision: this.revision,
                    dirty: this.dirty,
                    message:
                        "No synthetic transaction was needed; OpenFairyGUI materializeSession wrote the clean project into browser workspace storage.",
                },
                save,
                reload,
                events,
                diagnostics: [
                    {
                        severity: save.ok ? "info" : "error",
                        code: save.ok
                            ? "BROWSER_WORKSPACE_MATERIALIZED"
                            : "BROWSER_WORKSPACE_MATERIALIZE_FAILED",
                        message: save.ok
                            ? "OpenFairyGUI materializeSession seeded the browser workspace from a clean UAM session."
                            : save.message || "OpenFairyGUI materializeSession failed.",
                    },
                    ...diagnostics,
                ],
            };
        }

        if (!target) {
            return {
                connect,
                materialize: {
                    ok: false,
                    revision: this.revision,
                    dirty: this.dirty,
                    message: "The runtime baseline does not contain a bootstrap display node target.",
                },
                save: { ok: false, revision: this.revision, dirty: this.dirty, message: "Bootstrap save did not run." },
                reload: { ok: false, status: "skipped", message: "Bootstrap save did not run." },
                events: { ok: false, kinds: [], message: "Bootstrap save did not run." },
                diagnostics: this.createDiagnostics("error", "WORKSPACE_BOOTSTRAP_TARGET_MISSING"),
            };
        }

        const operation = createBootstrapOperation(target, this.revision + 1);
        const applied = await this.applyTransaction([operation], this.revision);
        this.assertLifecycleCurrent(token);
        if (!applied.ok) {
            const error = "error" in applied ? applied.error : {
                code: "workspace_bootstrap_apply_failed",
                message: "Workspace bootstrap transaction failed.",
            };
            return {
                target,
                connect,
                materialize: {
                    ok: false,
                    revision: applied.revision,
                    dirty: applied.dirty,
                    errorCode: error.code,
                    message: error.message,
                },
                save: { ok: false, revision: this.revision, dirty: this.dirty, message: "Bootstrap save did not run." },
                reload: { ok: false, status: "skipped", message: "Bootstrap save did not run." },
                events: { ok: false, kinds: [], message: "Bootstrap save did not run." },
                diagnostics: applied.diagnostics,
            };
        }

        const saved = await this.saveWorkspace(target);
        this.assertLifecycleCurrent(token);
            return {
                target,
                connect,
                apply: {
                ok: true,
                revision: applied.revision,
                dirty: applied.dirty,
                message: "A semantic no-op setDisplayNodeProps transaction forced OpenFairyGUI materialization into the browser workspace.",
            },
            save: saved.save,
            reload: saved.reload,
            events: saved.events,
            diagnostics: [
                {
                    severity: "warning",
                    code: "WORKSPACE_BOOTSTRAP_USES_NOOP_TRANSACTION",
                    message:
                        "This backend bundle does not expose materializeSession, so explicit workspace bootstrap uses an unchanged setDisplayNodeProps transaction before saveSession.",
                },
                ...applied.diagnostics,
                ...saved.diagnostics,
            ],
        };
    }

    async applyTransaction(
        operations: EditorCommandOperation[],
        expectedRevision: number,
        inverseOperations?: EditorCommandOperation[],
        options?: { noopPolicy?: EditorTransactionNoopPolicy },
    ): Promise<BrowserLiveTransactionResult> {
        try {
            return await this.runLifecycleOperation((token) =>
                this.applyTransactionInternal(token, operations, expectedRevision, inverseOperations, options));
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return this.createInterruptedTransactionResult(error);
            }
            throw error;
        }
    }

    private async applyTransactionInternal(
        token: BrowserLiveSessionLifecycleToken,
        operations: EditorCommandOperation[],
        expectedRevision: number,
        inverseOperations?: EditorCommandOperation[],
        options?: { noopPolicy?: EditorTransactionNoopPolicy },
    ): Promise<BrowserLiveTransactionResult> {
        const runtime = token.runtime;
        const sessionId = token.sessionId;
        if (this.status !== "connected" || !runtime || !sessionId) {
            return {
                ok: false,
                error: {
                    code: "live_session_unavailable",
                    message: this.error || "The browser live session is not connected.",
                },
                diagnostics: this.createDiagnostics("error", "LIVE_SESSION_UNAVAILABLE"),
                raw: null,
            };
        }

        const runtimeOperations = normalizeLatestTransactionOperations(this.workingProject, operations);
        const needsUamSnapshot = runtimeOperations.some((operation) => operation.kind !== "setDisplayNodeProps");
        const needsAsyncProjection = runtimeOperations.some((operation) => operation.kind === "replaceResourceBytes");
        const canProject = needsAsyncProjection
            ? Boolean(this.backendModule?.applyUamTransactionAsync)
            : Boolean(this.backendModule?.applyUamTransaction);
        if (needsUamSnapshot && (!canProject || !this.workingProject)) {
            return {
                ok: false,
                error: {
                    code: "uam_snapshot_unavailable",
                    message: needsAsyncProjection
                        ? "Resource byte replacement requires the browser bundle to expose applyUamTransactionAsync and an active UAM working project."
                        : "High-risk editing requires the browser bundle to expose applyUamTransaction and an active UAM working project.",
                },
                diagnostics: this.createDiagnostics("error", "UAM_SNAPSHOT_UNAVAILABLE"),
                raw: null,
            };
        }

        let projectedProject: unknown | null = null;
        if (canProject && this.workingProject) {
            try {
                const workingProject = cloneProjectSharingBytes(this.workingProject);
                const projectedOperations = cloneJson(runtimeOperations);
                const baseTxOptions = this.getComponentExtensionsOption();
                const txOptions: {
                    componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
                    noopPolicy?: EditorTransactionNoopPolicy;
                } = {
                    ...(baseTxOptions.componentExtensions?.length
                        ? { componentExtensions: baseTxOptions.componentExtensions }
                        : {}),
                    ...(options?.noopPolicy ? { noopPolicy: options.noopPolicy } : {}),
                };
                const hasTxOptions = Boolean(txOptions.componentExtensions?.length || txOptions.noopPolicy);
                projectedProject = needsAsyncProjection
                    ? await this.backendModule?.applyUamTransactionAsync?.(
                        workingProject,
                        projectedOperations,
                        hasTxOptions ? txOptions : undefined,
                    ) ?? null
                    : this.backendModule?.applyUamTransaction?.(
                        workingProject,
                        projectedOperations,
                        hasTxOptions ? txOptions : undefined,
                    ) ?? null;
                this.assertLifecycleCurrent(token, true);

                if (inverseOperations?.length && projectedProject) {
                    const projectedInverseOperations = normalizeLatestTransactionOperations(
                        projectedProject,
                        cloneJson(inverseOperations),
                    );
                    const inverseNeedsAsyncProjection = projectedInverseOperations.some(
                        (operation) => operation.kind === "replaceResourceBytes",
                    );
                    const applyInverseAsync = this.backendModule?.applyUamTransactionAsync;
                    const applyInverse = this.backendModule?.applyUamTransaction;
                    if (inverseNeedsAsyncProjection && !applyInverseAsync) {
                        throw new Error("Resource byte replacement inverse requires applyUamTransactionAsync.");
                    }
                    if (!inverseNeedsAsyncProjection && !applyInverse) {
                        throw new Error("Transaction inverse requires applyUamTransaction.");
                    }
                    if (inverseNeedsAsyncProjection) {
                        await applyInverseAsync?.(
                            cloneProjectSharingBytes(projectedProject),
                            projectedInverseOperations,
                            hasTxOptions ? txOptions : undefined,
                        );
                    } else {
                        applyInverse?.(
                            cloneProjectSharingBytes(projectedProject),
                            projectedInverseOperations,
                            hasTxOptions ? txOptions : undefined,
                        );
                    }
                    this.assertLifecycleCurrent(token, true);
                }
            } catch (error) {
                if (error instanceof BrowserLiveSessionLifecycleInterruptedError) throw error;
                const message = error instanceof Error ? error.message : String(error);
                return {
                    ok: false,
                    error: {
                        code: "uam_snapshot_apply_failed",
                        message: `UAM snapshot transaction rejected before backend apply: ${message}`,
                    },
                    diagnostics: this.createDiagnostics("error", "UAM_SNAPSHOT_APPLY_FAILED"),
                    raw: error,
                };
            }
        }

        const result = await runtime.applyTransaction({
            sessionId,
            expectedRevision,
            operations: runtimeOperations,
            ...(options?.noopPolicy ? { noopPolicy: options.noopPolicy } : {}),
        });
        this.assertLifecycleCurrent(token, true);

        if (result.ok && result.data) {
            const isNoop = options?.noopPolicy === "ignore" && result.data.revision === expectedRevision;
            this.revision = result.data.revision;
            this.dirty = result.data.dirty;
            if (!isNoop && projectedProject) {
                this.setWorkingProject(projectedProject, this.projectSource === "browser_workspace" ? "BrowserWorkspace" : "UamBaseline");
                this.lastSaveTarget = createTransactionSaveTarget(projectedProject, runtimeOperations);
            }
            return {
                ok: true,
                ...(isNoop ? { noop: true } : {}),
                revision: result.data.revision,
                dirty: result.data.dirty,
                diagnostics: [
                    ...this.createDiagnostics("info", isNoop
                        ? "LIVE_TRANSACTION_NOOP"
                        : needsUamSnapshot
                            ? "AUTHORING_TRANSACTION_APPLIED"
                            : "LIVE_TRANSACTION_APPLIED"),
                ],
                raw: result,
            };
        }

        return {
            ok: false,
            revision: result.session?.revision ?? result.snapshot?.revision,
            dirty: result.session?.dirty ?? result.snapshot?.dirty,
            error: {
                code: result.error?.code || "live_transaction_failed",
                message: result.error?.message || "The browser live transaction failed.",
                expectedRevision: result.error?.expectedRevision,
                actualRevision: result.error?.actualRevision,
                opIndex: result.error?.opIndex,
                opKind: result.error?.opKind,
            },
            diagnostics: [
                ...this.createDiagnostics("error", "LIVE_TRANSACTION_FAILED"),
                ...this.collectDiagnostics(result),
            ],
            raw: result,
        };
    }

    async saveWorkspace(target?: BrowserSaveTarget): Promise<{
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    }> {
        try {
            return await this.runLifecycleOperation((token) => this.saveWorkspaceInternal(token, target));
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) {
                return this.createInterruptedSaveResult(error);
            }
            throw error;
        }
    }

    private async saveWorkspaceInternal(
        token: BrowserLiveSessionLifecycleToken,
        target?: BrowserSaveTarget,
    ): Promise<{
        save: BrowserSaveStepResult;
        reload: BrowserReloadStepResult;
        events: BrowserEventsStepResult;
        diagnostics: EditorCommandDiagnostic[];
    }> {
        const runtime = token.runtime;
        const sessionId = token.sessionId;
        if (this.status !== "connected" || !runtime || !sessionId) {
            return {
                save: {
                    ok: false,
                    errorCode: "live_session_unavailable",
                    message: this.error || "OpenFairyGUI browser live session is not connected.",
                },
                reload: {
                    ok: false,
                    status: "skipped",
                    message: "Save did not run.",
                },
                events: {
                    ok: false,
                    kinds: [],
                    message: "Save did not run.",
                },
                diagnostics: this.createDiagnostics("error", "LIVE_SESSION_UNAVAILABLE"),
            };
        }

        if (!this.fileSystem) {
            return {
                save: {
                    ok: false,
                    revision: this.revision,
                    dirty: this.dirty,
                    errorCode: "storage_adapter_unavailable",
                    message: "Browser workspace storage is not attached to the editor session.",
                },
                reload: {
                    ok: false,
                    status: "skipped",
                    message: "Save did not run.",
                },
                events: {
                    ok: false,
                    kinds: [],
                    message: "Save did not run.",
                },
                diagnostics: this.createDiagnostics("error", "STORAGE_ADAPTER_UNAVAILABLE"),
            };
        }

        const saved = await runtime.saveSession({
            sessionId,
            expectedRevision: this.revision,
        });
        this.assertLifecycleCurrent(token, true);
        const diagnostics = this.collectDiagnostics(saved);
        if (saved.ok && saved.data) {
            this.revision = saved.data.revision;
            this.dirty = saved.data.dirty;
        } else {
            const report = saved.error?.fidelityReport
                ?? saved.session?.uamFidelityReport
                ?? saved.snapshot?.uamFidelityReport;
            if (report) this.uamFidelityReport = cloneJson(report);
        }

        const save = summarizeSaveResult(saved);
        const reload = save.ok
            ? await this.reloadSavedTarget(target, token)
            : {
                ok: false,
                status: "skipped" as const,
                message: "Save failed.",
            };
        this.assertLifecycleCurrent(token, true);
        const events = this.getSaveEvents();

        return {
            save,
            reload,
            events,
            diagnostics: [
                ...diagnostics,
                ...this.createDiagnostics(save.ok ? "info" : "error", save.ok
                    ? "BROWSER_WORKSPACE_SAVED"
                    : "BROWSER_WORKSPACE_SAVE_FAILED"),
            ],
        };
    }

    private setWorkingProject(
        project: unknown,
        reader: "BrowserWorkspace" | "UamBaseline",
    ): void {
        this.workingProject = cloneProjectSharingBytes(project);
        this.currentProjectSnapshot = createProjectSnapshotFromUamProject(this.workingProject, {
            projectPath: this.projectStorage?.getFairyPath() || "memory://browser-live-session",
            openfairyguiVersion: this.backendPackageVersion || "unknown",
            reader,
        });
    }

    private getBoundary(): string {
        if (this.status === "connected") {
            return this.fileSystem
                ? `The browser backend is connected to workspace storage. Project source: ${this.projectSource}; restore: ${this.workspaceRestoreStatus}.`
                : "The browser backend is connected to an in-memory project session. Persistent save needs browser workspace storage.";
        }
        if (this.status === "loading") {
            return "OpenFairyGUI backend browser bundle is loading.";
        }
        if (this.status === "failed") {
            return "OpenFairyGUI backend browser bundle failed to connect; command adapter can fall back to the browser working copy.";
        }
        return "OpenFairyGUI backend browser bundle has not been requested yet.";
    }

    private createDiagnostics(
        severity: EditorCommandDiagnostic["severity"],
        code: string,
    ): EditorCommandDiagnostic[] {
        return [
            {
                severity,
                code,
                message: this.getBoundary(),
            },
        ];
    }

    private collectDiagnostics(result: {
        meta?: { diagnostics?: EditorCommandDiagnostic[] };
        diagnostics?: EditorCommandDiagnostic[];
    }): EditorCommandDiagnostic[] {
        const diagnostics = result.meta?.diagnostics ?? result.diagnostics ?? [];
        return diagnostics.slice();
    }

    private async createStorageOpenInput(
        backendModule: BrowserBackendModule,
        token: BrowserLiveSessionLifecycleToken,
    ): Promise<{
        fileSystem: unknown;
        fairyPath: string;
        canonicalProjectPath: string;
        canonicalPathKey: string;
    } | null> {
        if (!this.projectStorage || typeof backendModule.createBackendStorageFileSystem !== "function") {
            this.fileSystem = null;
            return null;
        }

        const storageState = await this.projectStorage.initialize();
        this.assertLifecycleCurrent(token);
        const adapter = this.projectStorage.getAdapter();
        if (!storageState.available || !adapter) {
            this.fileSystem = null;
            return null;
        }

        const fileSystem = backendModule.createBackendStorageFileSystem(adapter);
        this.fileSystem = fileSystem;
        return {
            fileSystem,
            fairyPath: this.projectStorage.getFairyPath(),
            canonicalProjectPath: `${storageState.kind}://${storageState.workspaceName}`,
            canonicalPathKey: `${storageState.kind}://${storageState.workspaceName}`,
        };
    }

    private async resolveSessionProject(
        baseline: BrowserLiveSessionBaseline,
        backendModule: BrowserBackendModule,
        storageInput: {
            fileSystem: unknown;
            fairyPath: string;
        } | null,
        token: BrowserLiveSessionLifecycleToken,
    ): Promise<unknown> {
        const baselineProject = cloneProjectSharingBytes(baseline.uamProject);
        this.projectSource = "uam_baseline";
        this.workspaceRestoreStatus = storageInput ? "missing" : "unavailable";
        this.workspaceRestoreMessage = storageInput
            ? "Browser workspace does not contain a project file yet; the session starts from generated UAM baseline."
            : "Browser workspace storage is unavailable; the session starts from generated UAM baseline.";

        if (!storageInput || !this.projectStorage) {
            return baselineProject;
        }

        const adapter = this.projectStorage.getAdapter();
        if (!adapter) {
            this.workspaceRestoreStatus = "unavailable";
            this.workspaceRestoreMessage = "Browser workspace adapter is unavailable.";
            return baselineProject;
        }

        if (!backendModule.ProjectReader || !backendModule.liftDocumentToUamProject) {
            this.workspaceRestoreStatus = "unsupported";
            this.workspaceRestoreMessage =
                "Backend bundle does not expose ProjectReader/liftDocumentToUamProject for workspace restore.";
            throw new Error(this.workspaceRestoreMessage);
        }

        const fairyPath = this.projectStorage.getFairyPath();
        if (!(await adapter.exists(fairyPath))) {
            this.assertLifecycleCurrent(token);
            this.workspaceRestoreStatus = "missing";
            this.workspaceRestoreMessage =
                "Browser workspace project file is missing; the next dirty save can seed the workspace.";
            return baselineProject;
        }

        try {
            const reader = new backendModule.ProjectReader(storageInput.fileSystem);
            const doc = await reader.read(fairyPath, { hydrateResourceBytes: true, concurrency: 8 });
            this.assertLifecycleCurrent(token);
            const restoredProject = backendModule.liftDocumentToUamProject(doc);
            this.projectSource = "browser_workspace";
            this.workspaceRestoreStatus = "restored";
            this.workspaceRestoreMessage =
                "Browser workspace project file was restored and is the OpenFairyGUI session source.";
            return restoredProject;
        } catch (error) {
            if (error instanceof BrowserLiveSessionLifecycleInterruptedError) throw error;
            this.projectSource = "uam_baseline";
            this.workspaceRestoreStatus = "failed";
            this.workspaceRestoreMessage = error instanceof Error ? error.message : String(error);
            throw error;
        }
    }

    private async reloadSavedTarget(
        target?: BrowserSaveTarget,
        token?: BrowserLiveSessionLifecycleToken,
        requireIdentity = true,
        options?: { forceFullBinaryReload?: boolean },
    ): Promise<BrowserReloadStepResult> {
        if (!target) {
            return {
                ok: true,
                status: "skipped",
                message: "No target was selected for reload verification.",
            };
        }

        if (!this.backendModule?.ProjectReader || !this.backendModule.liftDocumentToUamProject || !this.fileSystem || !this.projectStorage) {
            return {
                ok: true,
                status: "skipped",
                message: "Backend bundle does not expose ProjectReader/liftDocumentToUamProject for reload verification.",
            };
        }

        try {
            const previousWorkingProject = this.workingProject;
            const useLightweightReload = !options?.forceFullBinaryReload
                && Boolean(previousWorkingProject)
                && !saveTargetRequiresBinaryReload(target);

            let mode: "lightweight" | "full" = useLightweightReload ? "lightweight" : "full";
            const reader = new this.backendModule.ProjectReader(this.fileSystem);
            const doc = await reader.read(this.projectStorage.getFairyPath(), useLightweightReload
                ? { hydrateResourceBytes: false, hydrateImageSizes: false, concurrency: 8 }
                : { hydrateResourceBytes: true, concurrency: 8 });
            if (token) this.assertLifecycleCurrent(token, requireIdentity);
            let project = this.backendModule.liftDocumentToUamProject(doc);
            let verification = verifySaveTarget(project, target);

            if (useLightweightReload) {
                const merged = mergePreservedResourceBinaries(project, previousWorkingProject);
                if (!merged.complete) {
                    const fullDoc = await reader.read(this.projectStorage.getFairyPath(), {
                        hydrateResourceBytes: true,
                        concurrency: 8,
                    });
                    if (token) this.assertLifecycleCurrent(token, requireIdentity);
                    project = this.backendModule.liftDocumentToUamProject(fullDoc);
                    verification = verifySaveTarget(project, target);
                    mode = "full";
                }
            }

            this.projectSource = "browser_workspace";
            this.workspaceRestoreStatus = "restored";
            this.workspaceRestoreMessage = mode === "lightweight"
                ? "Browser workspace save completed and lightweight ProjectReader reload is now the active UAM snapshot source."
                : "Browser workspace save completed and ProjectReader reload is now the active UAM snapshot source.";
            this.setWorkingProject(project, "BrowserWorkspace");
            return {
                ok: verification.ok,
                status: verification.ok ? "verified" : "failed",
                mode,
                reloaded: verification.reloaded,
                message: verification.message,
            };
        } catch (error) {
            return {
                ok: false,
                status: "failed",
                message: error instanceof Error ? error.message : String(error),
            };
        }
    }

    private getSaveEvents(): BrowserEventsStepResult {
        if (!this.runtime || !this.sessionId) {
            return {
                ok: false,
                kinds: [],
                message: "OpenFairyGUI session is unavailable.",
            };
        }

        return {
            ok: true,
            kinds: [],
            message: "OpenFairyGUI Backend contract 4.0.0 retired EventService.",
        };
    }
}

export async function loadBrowserLiveSessionBaseline(
    url: string = BROWSER_UAM_BASELINE_URL,
): Promise<BrowserLiveSessionBaseline> {
    const response = await fetchFirstAvailable(
        url === BROWSER_UAM_BASELINE_URL
            ? [url, RUNTIME_UAM_BASELINE_FALLBACK_URL]
            : [url],
        "runtime project baseline",
    );

    const baseline = (await response.json()) as BrowserLiveSessionBaseline;
    assertBrowserLiveSessionBaseline(baseline);
    baseline.uamProject = hydrateBaselineBinaryData(baseline.uamProject);
    return baseline;
}

async function importBrowserBackendBundle(): Promise<BrowserBackendModule> {
    const bundleUrl = await probeFirstAvailableUrl(
        [BROWSER_BACKEND_BUNDLE_URL, RUNTIME_BACKEND_BUNDLE_FALLBACK_URL],
        "editor backend browser bundle",
    );
    const backendModule = await (import(/* @vite-ignore */ bundleUrl) as Promise<BrowserBackendModule>);

    if (!backendModule.BackendRuntime) {
        throw new Error("Editor backend browser bundle does not export BackendRuntime.");
    }

    registerOpenFairyGuiCoreUtilities({
        encodeJta: backendModule.encodeJta,
        parseJta: backendModule.parseJta,
        extractTranslationStrings: backendModule.extractTranslationStrings,
        parseStringsXml: backendModule.parseStringsXml,
        serializeStringsXml: backendModule.serializeStringsXml,
        browserPublishProjectTypes: backendModule.BROWSER_PUBLISH_PROJECT_TYPES,
    });

    return backendModule;
}

function cloneProjectSharingBytes<T>(value: T): T {
    if (value instanceof Uint8Array) return value;
    if (Array.isArray(value)) return value.map((item) => cloneProjectSharingBytes(item)) as T;
    if (value && typeof value === "object") {
        const cloned: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            cloned[key] = cloneProjectSharingBytes(entry);
        }
        return cloned as T;
    }
    return value;
}

function indexProjectResourceBytes(project: unknown): Map<string, Uint8Array> {
    const index = new Map<string, Uint8Array>();
    if (!project || typeof project !== "object") return index;
    const packages = (project as {
        packages?: Array<{ id?: string; resources?: Array<{ id?: string; sourceBytes?: unknown }> }>;
    }).packages;
    if (!Array.isArray(packages)) return index;
    for (const pkg of packages) {
        if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
        for (const resource of pkg.resources) {
            if (resource?.id && resource.sourceBytes instanceof Uint8Array && resource.sourceBytes.byteLength > 0) {
                index.set(`${pkg.id}\0${resource.id}`, resource.sourceBytes);
            }
        }
    }
    return index;
}

function mergePreservedResourceBinaries(
    reloadedProject: unknown,
    previousProject: unknown,
): { complete: boolean } {
    if (!reloadedProject || typeof reloadedProject !== "object" || !previousProject || typeof previousProject !== "object") {
        return { complete: false };
    }
    const prevPackages = (previousProject as {
        packages?: Array<{ id?: string; resources?: Array<Record<string, unknown>> }>;
    }).packages;
    const nextPackages = (reloadedProject as {
        packages?: Array<{ id?: string; resources?: Array<Record<string, unknown>> }>;
    }).packages;
    if (!Array.isArray(prevPackages) || !Array.isArray(nextPackages)) {
        return { complete: false };
    }

    const prevResourceIndex = new Map<string, Record<string, unknown>>();
    for (const pkg of prevPackages) {
        if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
        for (const resource of pkg.resources) {
            if (!resource?.id || resource.kind === "component") continue;
            prevResourceIndex.set(`${pkg.id}\0${String(resource.id)}`, resource);
        }
    }

    let complete = true;
    for (const pkg of nextPackages) {
        if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
        for (const resource of pkg.resources) {
            if (!resource?.id || resource.kind === "component") continue;
            const prev = prevResourceIndex.get(`${pkg.id}\0${String(resource.id)}`);
            if (!prev) {
                complete = false;
                continue;
            }
            if (prev.sourceBytes instanceof Uint8Array) {
                resource.sourceBytes = prev.sourceBytes;
            }
            if (resource.kind === "image" && prev.kind === "image") {
                const nextDim = resource.dimensions as { width?: number; height?: number } | null | undefined;
                const prevDim = prev.dimensions as { width?: number; height?: number } | null | undefined;
                if (
                    prevDim
                    && (!nextDim || Number(nextDim.width || 0) <= 0 || Number(nextDim.height || 0) <= 0)
                ) {
                    resource.dimensions = { ...prevDim };
                }
            } else if (resource.kind === "movieClip" && prev.kind === "movieClip") {
                const nextDim = resource.dimensions as { width?: number; height?: number } | null | undefined;
                const prevDim = prev.dimensions as { width?: number; height?: number } | null | undefined;
                if (
                    prevDim
                    && (!nextDim || Number(nextDim.width || 0) <= 0 || Number(nextDim.height || 0) <= 0)
                ) {
                    resource.dimensions = { ...prevDim };
                }
                const nextMc = resource.movieClip as Record<string, unknown> | undefined;
                const prevMc = prev.movieClip as Record<string, unknown> | undefined;
                if (nextMc && prevMc && (!Array.isArray(nextMc.frames) || nextMc.frames.length === 0)) {
                    if (Array.isArray(prevMc.frames) && prevMc.frames.length > 0) {
                        nextMc.frames = cloneJson(prevMc.frames);
                    }
                    if (prevMc.interval !== undefined) nextMc.interval = prevMc.interval;
                    if (prevMc.repeatDelay !== undefined) nextMc.repeatDelay = prevMc.repeatDelay;
                    if (prevMc.swing !== undefined) nextMc.swing = prevMc.swing;
                }
            } else if (resource.kind === "font" && prev.kind === "font") {
                const fileName = String(resource.fileName || "");
                if (!/\.(?:ttf|ttc|otf)$/i.test(fileName)) {
                    const nextFont = resource.font as Record<string, unknown> | undefined;
                    const prevFont = prev.font as Record<string, unknown> | undefined;
                    if (nextFont && prevFont) {
                        for (const key of ["ttf", "tint", "autoScale", "hasChannel", "fontSize", "xAdvance", "lineHeight"] as const) {
                            if (prevFont[key] !== undefined) nextFont[key] = prevFont[key];
                        }
                    }
                }
            }
        }
    }
    return { complete };
}

function createInMemoryPublishOutputAdapter(): {
    adapter: BrowserProjectStorageAdapter;
    getFiles: () => Array<{ path: string; data: Uint8Array }>;
} {
    const files = new Map<string, Uint8Array>();
    const dirs = new Set<string>([""]);
    const normalize = (raw: string): string => {
        const cleaned = raw.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+/, "").replace(/\/+$/, "");
        return cleaned === "." ? "" : cleaned;
    };
    const textEncoder = new TextEncoder();
    const textDecoder = new TextDecoder();
    const adapter: BrowserProjectStorageAdapter = {
        join: (...parts: string[]) => normalize(parts.filter(Boolean).join("/")),
        dirname(filePath: string): string {
            const normalized = normalize(filePath);
            const slash = normalized.lastIndexOf("/");
            return slash > 0 ? normalized.slice(0, slash) : "";
        },
        resolve: (...parts: string[]) => normalize(parts.filter(Boolean).join("/")),
        async mkdir(dirPath: string): Promise<void> {
            const normalized = normalize(dirPath);
            if (!normalized) return;
            const segments = normalized.split("/");
            let current = "";
            for (const segment of segments) {
                current = current ? `${current}/${segment}` : segment;
                dirs.add(current);
            }
        },
        async readFile(filePath: string): Promise<string> {
            const data = files.get(normalize(filePath));
            if (!data) throw new Error(`File not found: ${filePath}`);
            return textDecoder.decode(data);
        },
        async readFileRaw(filePath: string): Promise<Uint8Array> {
            const data = files.get(normalize(filePath));
            if (!data) throw new Error(`File not found: ${filePath}`);
            return data.slice();
        },
        async writeFile(filePath: string, content: string): Promise<void> {
            await adapter.writeFileRaw(filePath, textEncoder.encode(content));
        },
        async writeFileRaw(filePath: string, data: Uint8Array): Promise<void> {
            const normalized = normalize(filePath);
            const slash = normalized.lastIndexOf("/");
            if (slash > 0) await adapter.mkdir(normalized.slice(0, slash));
            files.set(normalized, data.slice());
        },
        async unlink(filePath: string): Promise<void> {
            files.delete(normalize(filePath));
        },
        async rmdir(dirPath: string): Promise<void> {
            const normalized = normalize(dirPath);
            dirs.delete(normalized);
            for (const key of [...files.keys()]) {
                if (key === normalized || key.startsWith(`${normalized}/`)) files.delete(key);
            }
        },
        async readdir(dirPath: string): Promise<string[]> {
            const normalized = normalize(dirPath);
            const prefix = normalized ? `${normalized}/` : "";
            const entries = new Set<string>();
            for (const key of files.keys()) {
                if (!key.startsWith(prefix)) continue;
                const rest = key.slice(prefix.length);
                if (rest) entries.add(rest.split("/")[0]);
            }
            for (const dir of dirs) {
                if (!dir || !dir.startsWith(prefix)) continue;
                const rest = dir.slice(prefix.length);
                if (rest) entries.add(rest.split("/")[0]);
            }
            return [...entries];
        },
        async exists(targetPath: string): Promise<boolean> {
            const normalized = normalize(targetPath);
            return files.has(normalized) || dirs.has(normalized);
        },
        async stat(targetPath: string): Promise<{ kind: "file" | "directory" }> {
            const normalized = normalize(targetPath);
            if (files.has(normalized)) return { kind: "file" };
            if (dirs.has(normalized)) return { kind: "directory" };
            throw new Error(`Path not found: ${targetPath}`);
        },
        async clear(): Promise<void> {
            files.clear();
            dirs.clear();
            dirs.add("");
        },
    };
    return {
        adapter,
        getFiles: () => [...files.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([path, data]) => ({ path, data })),
    };
}

async function probeFirstAvailableUrl(urls: string[], label: string): Promise<string> {
    const failures: string[] = [];

    for (const rawUrl of urls) {
        const url = withRuntimeAssetVersion(rawUrl);
        let response = await fetch(url, { method: "HEAD", cache: "no-cache" });
        if (response.status === 405 || response.status === 501) {
            response = await fetch(url, { method: "GET", cache: "no-cache" });
            void response.body?.cancel?.().catch(() => {});
        }
        if (response.ok) {
            return new URL(response.url || url, window.location.href).href;
        }
        failures.push(`${url}: ${response.status} ${response.statusText}`);
    }

    throw new Error(`Failed to load ${label}. Tried ${failures.join("; ")}.`);
}

async function fetchFirstAvailable(urls: string[], label: string): Promise<Response> {
    const failures: string[] = [];

    for (const rawUrl of urls) {
        const url = withRuntimeAssetVersion(rawUrl);
        const response = await fetch(url, { cache: "no-cache" });
        if (response.ok) return response;
        failures.push(`${url}: ${response.status} ${response.statusText}`);
    }

    throw new Error(`Failed to load ${label}. Tried ${failures.join("; ")}.`);
}

function assertBrowserLiveSessionBaseline(baseline: BrowserLiveSessionBaseline): void {
    if (!baseline || (baseline.schemaVersion !== 1 && baseline.schemaVersion !== 2)) {
        throw new Error("Unsupported runtime project baseline schema.");
    }

    if (!baseline.source || !baseline.project || !baseline.target || !baseline.uamProject) {
        throw new Error("Runtime project baseline is missing required data.");
    }
}

function hydrateBaselineBinaryData(value: unknown): unknown {
    const project = cloneJson(value) as {
        packages?: Array<{
            resources?: Array<{ binaryData?: unknown; sourceBytes?: unknown }>;
        }>;
    };
    for (const pkg of project.packages ?? []) {
        for (const resource of pkg.resources ?? []) {
            const encoded = (resource.sourceBytes ?? resource.binaryData) as { encoding?: unknown; data?: unknown } | undefined;
            if (encoded?.encoding !== "base64" || typeof encoded.data !== "string") continue;
            delete resource.binaryData;
            resource.sourceBytes = decodeBase64(encoded.data);
        }
    }
    return project;
}

function decodeBase64(value: string): Uint8Array {
    const raw = atob(value);
    const bytes = new Uint8Array(raw.length);
    for (let index = 0; index < raw.length; index += 1) {
        bytes[index] = raw.charCodeAt(index);
    }
    return bytes;
}

function formatBackendOpenError(result: BrowserBackendOpenProjectResult): string {
    if (result.error?.code || result.error?.message) {
        return `${result.error.code || "backend_open_failed"}: ${result.error.message || "Open project session failed."}`;
    }

    return "Backend openProjectSession failed without a structured error.";
}

function summarizeSaveResult(result: BrowserBackendSaveSessionResult): BrowserSaveStepResult {
    if (result.ok && result.data) {
        return {
            ok: true,
            revision: result.data.revision,
            dirty: result.data.dirty,
            lastSavedRevision: result.data.lastSavedRevision,
            ...(Array.isArray(result.data.writtenPaths) ? { writtenPaths: [...result.data.writtenPaths] } : {}),
            ...(Array.isArray(result.data.deletedPaths) ? { deletedPaths: [...result.data.deletedPaths] } : {}),
        };
    }

    const fidelityReport = result.error?.fidelityReport
        ?? result.session?.uamFidelityReport
        ?? result.snapshot?.uamFidelityReport;
    return {
        ok: false,
        revision: result.session?.revision ?? result.snapshot?.revision,
        dirty: result.session?.dirty ?? result.snapshot?.dirty,
        lastSavedRevision: result.session?.lastSavedRevision ?? result.snapshot?.lastSavedRevision ?? result.error?.lastSavedRevision,
        errorCode: result.error?.code || "workspace_save_failed",
        message: result.error?.message || "OpenFairyGUI saveSession failed.",
        ...(fidelityReport ? { fidelityReport: cloneJson(fidelityReport) } : {}),
    };
}

function createBootstrapTarget(baseline: BrowserLiveSessionBaseline): BrowserSaveTarget | null {
    const selector = {
        packageId: baseline.target.packageId,
        componentResourceId: baseline.target.componentResourceId,
        displayNodeId: baseline.target.displayNodeId,
    };
    return createDisplayNodeSaveTarget(baseline.uamProject, selector);
}

function createBootstrapOperation(target: BrowserSaveTarget, revision: number): EditorCommandOperation {
    if (target.kind !== "displayNode") {
        throw new Error("Bootstrap target must be a display node.");
    }
    const props: {
        position?: { x: number; y: number };
        size?: { width: number; height: number };
        pivot?: { x: number; y: number };
        pivotAsAnchor?: boolean;
        visible?: boolean;
        text?: string;
        font?: string;
        fontSize?: number;
        color?: string;
    } = {
        position: {
            x: target.expected.x,
            y: target.expected.y,
        },
        visible: target.expected.visible,
        pivot: {
            x: target.expected.pivotX,
            y: target.expected.pivotY,
        },
        pivotAsAnchor: target.expected.pivotAsAnchor,
    };
    if (target.expected.width > 0 && target.expected.height > 0) {
        props.size = {
            width: target.expected.width,
            height: target.expected.height,
        };
    }
    if (target.expected.text.length > 0) {
        props.text = target.expected.text;
    }
    if (target.expected.font) {
        props.font = target.expected.font;
    }
    if (target.expected.fontSize > 0) {
        props.fontSize = target.expected.fontSize;
    }
    if (target.expected.color) {
        props.color = target.expected.color;
    }

    return {
        opId: `bootstrap-workspace-${revision}`,
        kind: "setDisplayNodeProps",
        selector: target.selector,
        props,
    };
}
