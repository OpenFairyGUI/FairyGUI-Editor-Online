import type {
    BrowserSaveResult,
    BrowserSaveTarget,
    BrowserWorkspaceLifecycleResult,
    BrowserWorkspaceRemoteSource,
} from "../model/BrowserWorkspace";
import {
    isProjectImportCancelledError,
    type BrowserProjectImportResult,
} from "../services/BrowserProjectImport";
import {
    deriveRemoteWorkspaceDisplayName,
    RemoteProjectImportError,
    resolveRemoteAssetUrl,
    type RemoteProjectImportOptions,
    type RemoteProjectImportProgress,
    type ResolvedRemoteAssetUrl,
} from "../services/BrowserRemoteProjectImport";
import type { BrowserLiveSessionIdentity } from "../services/BrowserLiveSessionBridge";
import { createDisplayNodeSaveTarget } from "../services/BrowserSaveTargetVerifier";
import {
    classifyWorkspaceIssue,
    type WorkspaceIssueGuidance,
} from "../services/BrowserWorkspaceDiagnostics";
import { findTypedPackageExternalDependencyIds } from "../services/FairyPackageTransfer";
import { loadProjectSnapshot } from "../services/ProjectSnapshotLoader";
import type {
    BrowserWorkspaceRegistry,
    BrowserWorkspaceRegistryEntry,
} from "../runtime/BrowserWorkspaceRegistry";
import {
    stripOneShotUrlLaunchParams,
    type UrlLaunchAssetRequest,
} from "../runtime/UrlLaunchParams";
import {
    getBrowserSaveFailure,
    getWorkspaceLifecycleFailure,
} from "../ui/InspectorPresentation";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";
import { DOCUMENT_AUTHORING_SERVICE, EditorDocumentAuthoring } from "./DocumentAuthoringModule";
import { EditorProjectSession, PROJECT_SESSION_SERVICE } from "./ProjectSessionModule";
import { EditorShellChrome, SHELL_CHROME_SERVICE } from "./ShellChromeModule";

export const WORKSPACE_LIFECYCLE_SERVICE = "fairygui.workspace-lifecycle";

export interface WorkspaceRemoteImportConfirmRequest {
    resolved: ResolvedRemoteAssetUrl;
    launch: UrlLaunchAssetRequest;
    existingWorkspace?: BrowserWorkspaceRegistryEntry | null;
}

export interface WorkspaceRemoteImportProgressUpdate {
    detail: string;
    percent?: number;
    stage?: "connecting" | "downloading" | "parsing" | "importing" | "opening";
    cancellable?: boolean;
}

export interface WorkspaceRemoteImportProgressHandle {
    update(update: string | WorkspaceRemoteImportProgressUpdate): void;
    close(): void;
}

export interface WorkspaceImportOptions {
    createNewWorkspace?: boolean;
    workspaceName?: string;
    remoteSource?: BrowserWorkspaceRemoteSource;
}

export type WorkspaceLifecycleHost = {
    persistWorkspaceViewState(): void;
    resetAndRestoreWorkspaceViewState(): void;
    showStartScene(): void;
    stopPublishedTestQuietly(): void;
    showWorkspaceIssueGuidance?: (guidance: WorkspaceIssueGuidance) => void;
    applyDeepLinkTarget?: (target: { pkg?: string; com?: string }) => {
        matched: boolean;
        warning?: string;
        summary?: string;
    };
    confirmRemoteAssetImport?: (request: WorkspaceRemoteImportConfirmRequest) => Promise<boolean>;
    showRemoteImportProgress?: (request: {
        title: string;
        detail: string;
        onCancel: () => void;
    }) => WorkspaceRemoteImportProgressHandle;
    showModalWait?: (message: string) => void;
    closeModalWait?: () => void;
};

export function recordWorkspaceLifecycleDebug(
    chrome: EditorShellChrome,
    result: BrowserWorkspaceLifecycleResult,
): void {
    const materialize = result.results.materialize;
    const apply = result.results.apply;
    chrome.setDebugAttribute("data-fairy-editor-workspace-action", result.mode);
    chrome.setDebugAttribute("data-fairy-editor-workspace-ok", result.ok ? "true" : "false");
    chrome.setDebugAttribute("data-fairy-editor-workspace-project-file", result.storage.projectFileExists ? "true" : "false");
    chrome.setDebugAttribute("data-fairy-editor-workspace-files", String(result.storage.fileCount));
    chrome.setDebugAttribute("data-fairy-editor-workspace-materialize-ok", materialize ? String(materialize.ok) : "");
    chrome.setDebugAttribute("data-fairy-editor-workspace-materialize-revision", materialize?.revision === undefined ? "" : String(materialize.revision));
    chrome.setDebugAttribute("data-fairy-editor-workspace-apply-ok", apply ? String(apply.ok) : "");
    chrome.setDebugAttribute("data-fairy-editor-workspace-import-source", result.imported?.source || "");
    chrome.setDebugAttribute("data-fairy-editor-workspace-import-fairy", result.imported?.fairyPath || "");
    chrome.setDebugAttribute("data-fairy-editor-workspace-export-format", result.export?.format || "");
    chrome.setDebugAttribute("data-fairy-editor-workspace-folder-binding", result.storage.directoryWriteback?.status || "");
}

export class EditorWorkspaceLifecycle {
    private host: WorkspaceLifecycleHost | null = null;
    private readonly inFlight = new Set<Promise<unknown>>();
    private readonly activeRemoteAbortControllers = new Set<AbortController>();
    private active = true;

    constructor(
        private readonly chrome: EditorShellChrome,
        private readonly session: EditorProjectSession,
        private readonly document: EditorDocumentAuthoring,
    ) {}

    get registry(): BrowserWorkspaceRegistry {
        return this.session.workspaceLifecycle.registry;
    }

    bind(host: WorkspaceLifecycleHost): () => void {
        if (this.host) throw new Error("Workspace lifecycle host is already bound.");
        this.host = host;
        return () => {
            if (this.host === host) this.host = null;
        };
    }

    initialize(launchRequest?: UrlLaunchAssetRequest | null): Promise<boolean> {
        if (!this.active) return Promise.resolve(false);
        if (launchRequest) {
            return this.track(this.initializeWithUrlLaunch(launchRequest));
        }
        return this.track(this.session.runExclusive(() => this.initializeNow()));
    }

    save(): Promise<void> {
        if (!this.active) return Promise.resolve();
        return this.track(this.session.runExclusive(() => this.saveNow()));
    }

    create(name: string): Promise<boolean> {
        if (!this.active) return Promise.resolve(false);
        return this.track(this.session.runExclusive(() => this.createNow(name)));
    }

    switch(entry: BrowserWorkspaceRegistryEntry): Promise<boolean> {
        if (!this.active) return Promise.resolve(false);
        return this.track(this.session.runExclusive(() => this.switchNow(entry)));
    }

    close(): Promise<boolean> {
        if (!this.active) return Promise.resolve(false);
        return this.track(this.session.runExclusive(() => this.closeNow()));
    }

    reauthorizeFolder(): Promise<void> {
        if (!this.active) return Promise.resolve();
        // Browser permission prompts must stay on the user-activation path instead of waiting in the session queue.
        return this.track(this.reauthorizeFolderNow());
    }

    checkExternalChanges(): Promise<void> {
        if (!this.active) return Promise.resolve();
        return this.track(this.session.runExclusive(() => this.checkExternalChangesNow()));
    }

    importWorkspace(
        picked: BrowserProjectImportResult,
        label: string,
        options?: WorkspaceImportOptions,
    ): Promise<boolean> {
        if (!this.active) return Promise.resolve(false);
        if (options?.createNewWorkspace) {
            const name = options.workspaceName?.trim()
                || deriveRemoteWorkspaceDisplayName(
                    picked.imported.sourceUrl || picked.imported.sourceName,
                    picked.imported.sourceName,
                    picked.imported.fairyPath,
                );
            return this.track(this.session.runExclusive(() => (
                this.importWorkspaceIntoNewNow(name, picked, label, options.remoteSource)
            )));
        }
        const workspaceId = this.registry.activeId;
        return this.track(this.session.runExclusive(() => this.importWorkspaceNow(picked, label, workspaceId, options?.remoteSource)));
    }

    pickDirectoryProject(): Promise<BrowserProjectImportResult> {
        return this.session.workspaceLifecycle.pickDirectoryProject();
    }

    pickDirectoryProjectCompat(): Promise<BrowserProjectImportResult> {
        return this.session.workspaceLifecycle.pickDirectoryProjectCompat();
    }

    pickZipProject(): Promise<BrowserProjectImportResult> {
        return this.session.workspaceLifecycle.pickZipProject();
    }

    importProjectFromUrl(
        rawUrl: string,
        options?: RemoteProjectImportOptions,
    ): Promise<BrowserProjectImportResult> {
        return this.session.workspaceLifecycle.importProjectFromUrl(rawUrl, options);
    }

    invalidateRuntime(refreshPreview = false): void {
        this.host?.stopPublishedTestQuietly();
        this.document.resetRuntimePackages();
        if (refreshPreview) this.document.refreshPreview();
    }

    async dispose(): Promise<void> {
        if (!this.active) return;
        this.active = false;
        for (const controller of this.activeRemoteAbortControllers) {
            controller.abort();
        }
        this.activeRemoteAbortControllers.clear();
        await Promise.allSettled([...this.inFlight]);
        this.host = null;
    }

    private async initializeNow(restoreBinding = true, runtimeInvalidated = false): Promise<boolean> {
        const workspaceId = this.registry.activeId;
        let quarantineReason: string | null;
        try {
            quarantineReason = await this.session.workspaceLifecycle.getActiveWorkspaceQuarantine();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return this.failClosedWorkspaceNow(
                workspaceId,
                `Workspace quarantine state could not be verified: ${message}`,
                runtimeInvalidated,
            );
        }
        if (quarantineReason) {
            return this.failClosedWorkspaceNow(workspaceId, quarantineReason, runtimeInvalidated);
        }
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-quarantined", "");
        try {
            if (restoreBinding) await this.session.workspaceLifecycle.restoreWorkspaceBinding();
            if (!runtimeInvalidated) this.invalidateRuntime();
            if (await this.connectNow()) {
                this.chrome.setStatus("项目已加载。");
                return true;
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`实时项目加载失败：${message}`, "error");
            console.error("[Editor Project] live project load failed", error);
        }
        try {
            this.session.resetSnapshot(await loadProjectSnapshot());
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`快照回退加载失败：${message}`, "error");
            console.error("[Editor Project] snapshot fallback failed", error);
        }
        return false;
    }

    private async createNow(name: string): Promise<boolean> {
        if (!this.guardTransition("switch", "data-fairy-editor-workspace-switch")) return false;
        this.document.persist();
        this.host?.persistWorkspaceViewState();
        this.chrome.setStatus(`正在创建浏览器工作区 ${name}…`);
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        try {
            const entry = await this.session.workspaceLifecycle.createWorkspace(name);
            return await this.finishSwitchNow(entry);
        } catch (error) {
            await this.reconcileSwitchFailureNow(identity);
            return this.failSwitch(error);
        }
    }

    private async saveNow(): Promise<void> {
        this.chrome.setSaving(true);
        this.chrome.setStatus("正在保存浏览器工作区…");
        try {
            const outcome = await this.session.saveWorkspaceNow(this.createSaveTarget());
            if (outcome.kind === "unaligned") {
                this.chrome.setSaving(false);
                this.chrome.setStatus(
                    "保存已阻止：请先重新连接浏览器编辑会话后再保存。",
                    "error",
                );
                return;
            }
            const { result } = outcome;
            this.recordSaveResult(result);
            this.chrome.setSaving(false);
            if (outcome.newerEdits) {
                this.chrome.setStatus("保存已完成，但检测到更新的编辑更改，请再次保存。", "error");
                return;
            }
            if (result.ok) {
                this.chrome.setStatus(
                    result.writeback?.status === "saved"
                        ? `工作区已保存并写回目录 ${result.writeback.directoryName}。`
                        : "浏览器工作区已保存。",
                );
                return;
            }
            if (
                result.results.save.ok
                && result.results.reload.ok
                && result.writeback?.status === "conflict"
            ) {
                this.chrome.setStatus(
                    "浏览器工作区已保存；目标文件夹存在外部改动已阻止写回，请重新导入文件夹或导出 ZIP。",
                    "warning",
                );
                return;
            }
            const failure = getBrowserSaveFailure(result);
            this.chrome.setStatus(`浏览器工作区保存失败：${failure}。`, "error");
            const guidance = classifyWorkspaceIssue({
                errorMessage: failure,
                workspaceName: this.activeWorkspaceName(),
                fidelityReport: result.results.save.fidelityReport
                    ?? this.session.liveSessionBridge.getState().uamFidelityReport,
            });
            if (guidance) {
                this.chrome.setDebugAttribute("data-fairy-editor-workspace-guidance", guidance.debugCode);
                this.host?.showWorkspaceIssueGuidance?.(guidance);
            }
        } catch (error) {
            this.chrome.setSaving(false);
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`浏览器工作区保存失败：${message}`, "error");
            const guidance = classifyWorkspaceIssue({
                errorMessage: message,
                workspaceName: this.activeWorkspaceName(),
                fidelityReport: this.session.liveSessionBridge.getState().uamFidelityReport,
            });
            if (guidance) {
                this.chrome.setDebugAttribute("data-fairy-editor-workspace-guidance", guidance.debugCode);
                this.host?.showWorkspaceIssueGuidance?.(guidance);
            }
            console.error("[Workspace] save failed", error);
        } finally {
            this.chrome.setSaving(false);
        }
    }

    private async switchNow(entry: BrowserWorkspaceRegistryEntry): Promise<boolean> {
        if (!this.guardTransition("switch", "data-fairy-editor-workspace-switch")) return false;
        this.document.persist();
        this.host?.persistWorkspaceViewState();
        this.chrome.setStatus(`正在切换到浏览器工作区 ${entry.name}…`);
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        try {
            await this.session.workspaceLifecycle.switchWorkspace(entry);
            return await this.finishSwitchNow(entry);
        } catch (error) {
            await this.reconcileSwitchFailureNow(identity);
            return this.failSwitch(error);
        }
    }

    private async reconcileSwitchFailureNow(identity: BrowserLiveSessionIdentity | null): Promise<void> {
        if (identity && this.session.liveSessionBridge.isSessionIdentityCurrent(identity)) return;
        this.invalidateRuntime();
        this.session.clearSnapshot();
        this.document.reset();
        await this.initializeNow(false, true);
    }

    private async finishSwitchNow(entry: BrowserWorkspaceRegistryEntry): Promise<boolean> {
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-missing-external-pkgs", "");
        this.invalidateRuntime();
        this.session.clearSnapshot();
        this.document.reset();
        this.host?.resetAndRestoreWorkspaceViewState();
        if (!await this.initializeNow(false, true)) {
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-switch", "failed");
            return false;
        }
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-switch", entry.id);
        this.chrome.setStatus(`已打开浏览器工作区：${entry.name}。`);
        return true;
    }

    private failSwitch(error: unknown): false {
        const message = error instanceof Error ? error.message : String(error);
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-switch", "failed");
        this.chrome.setStatus(`浏览器工作区切换失败：${message}`, "error");
        console.error("[Workspace] switch failed", error);
        return false;
    }

    private async closeNow(): Promise<boolean> {
        if (!this.guardTransition("close", "data-fairy-editor-workspace-close")) return false;
        this.document.persist();
        this.host?.persistWorkspaceViewState();
        try {
            const reset = await this.session.workspaceLifecycle.closeWorkspace();
            if (!reset.ok) {
                this.chrome.setStatus(`工作区关闭失败：${reset.message || "会话重置失败"}。`, "error");
                return false;
            }
            this.invalidateRuntime();
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-missing-external-pkgs", "");
            this.session.clearSnapshot();
            this.document.reset();
            this.recordSessionState(this.session.liveSessionBridge.getState());
            this.chrome.setDebugAttribute(
                "data-fairy-editor-workspace-close",
                this.session.workspaceLifecycle.registry.activeId,
            );
            this.chrome.setStatus("浏览器工作区已关闭；其中的文件和最近记录均已保留。");
            return true;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`工作区关闭失败：${message}`, "error");
            return false;
        }
    }

    private async reauthorizeFolderNow(): Promise<void> {
        try {
            const state = await this.session.workspaceLifecycle.reauthorizeDirectoryBinding();
            this.chrome.setDebugAttribute(
                "data-fairy-editor-workspace-reauthorize",
                state.directoryWriteback?.status || "none",
            );
            this.chrome.setStatus(state.directoryWriteback?.message || "当前工作区未绑定本地文件夹。");
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`文件夹重新授权失败：${message}`, "error");
        }
    }

    private async checkExternalChangesNow(): Promise<void> {
        try {
            const result = await this.session.workspaceLifecycle.checkExternalChanges();
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-external", result.status);
            this.chrome.setDebugAttribute(
                "data-fairy-editor-workspace-external-conflicts",
                String(result.conflictCount || 0),
            );
            this.chrome.setStatus(
                result.message || (result.ok ? "未检测到外部改动。" : "检测到本地文件夹存在外部改动。"),
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`外部变化检查失败：${message}`, "error");
        }
    }

    private async importWorkspaceNow(
        picked: BrowserProjectImportResult,
        label: string,
        workspaceId: string,
        remoteSource?: BrowserWorkspaceRemoteSource,
    ): Promise<boolean> {
        if (this.registry.activeId !== workspaceId) {
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-import", "cancelled-workspace-changed");
            this.chrome.setStatus("当前活动工作区已切换，已取消项目导入。", "warning");
            return false;
        }
        if (!this.guardTransition("import", "data-fairy-editor-workspace-import")) return false;
        this.chrome.setStatus(`已开始${label}导入项目…`);
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        this.invalidateRuntime();
        try {
            const effectiveRemoteSource = remoteSource ?? buildRemoteSourceFromImport(picked);
            const result = await this.session.workspaceLifecycle.importWorkspace(
                picked,
                picked.imported.source === "url" ? { remoteSource: effectiveRemoteSource } : undefined,
            );
            recordWorkspaceLifecycleDebug(this.chrome, result);
            const sessionChanged = !identity
                || !this.session.liveSessionBridge.isSessionIdentityCurrent(identity);
            if (!result.ok) {
                const rollbackFailed = result.diagnostics.some((diagnostic) => (
                    diagnostic.code === "BROWSER_WORKSPACE_ROLLBACK_FAILED"
                ));
                if (rollbackFailed) {
                    return this.quarantineImportedWorkspaceNow(
                        workspaceId,
                        `Project ${label} import failed: ${getWorkspaceLifecycleFailure(result)}.`,
                    );
                }
                if (sessionChanged) {
                    await this.reconcileImportNow();
                } else {
                    this.document.refreshPreview();
                }
                this.chrome.setStatus(`项目${label}导入失败：${getWorkspaceLifecycleFailure(result)}。`, "error");
                return false;
            }
            this.session.clearSnapshot();
            this.document.reset();
            let connected = false;
            try {
                connected = await this.connectNow();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return this.quarantineImportedWorkspaceNow(
                    workspaceId,
                    `Project ${label} imported, but live session validation failed: ${message}`,
                );
            }
            if (!connected) {
                return this.quarantineImportedWorkspaceNow(
                    workspaceId,
                    `Project ${label} imported, but the browser live session did not reconnect.`,
                );
            }
            try {
                await this.session.workspaceLifecycle.clearActiveWorkspaceQuarantine();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return this.quarantineImportedWorkspaceNow(
                    workspaceId,
                    `Project ${label} was validated, but its quarantine marker could not be cleared: ${message}`,
                );
            }
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-quarantined", "");
            this.reportPostImportStatus(label, result.storage.fileCount, picked);
            return true;
        } catch (error) {
            if (!identity || !this.session.liveSessionBridge.isSessionIdentityCurrent(identity)) {
                await this.reconcileImportNow();
            } else {
                this.document.refreshPreview();
            }
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`项目${label}导入失败：${message}`, "error");
            console.error(`[Workspace] project ${label} import failed`, error);
            return false;
        }
    }

    private async importWorkspaceIntoNewNow(
        workspaceName: string,
        picked: BrowserProjectImportResult,
        label: string,
        remoteSource?: BrowserWorkspaceRemoteSource,
    ): Promise<boolean> {
        if (!this.guardTransition("import", "data-fairy-editor-workspace-import")) return false;
        this.document.persist();
        this.host?.persistWorkspaceViewState();
        this.chrome.setStatus(`正在创建工作区 ${workspaceName} 并导入${label}项目…`);
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        this.invalidateRuntime();
        try {
            const effectiveRemoteSource = remoteSource ?? buildRemoteSourceFromImport(picked);
            const { entry, result } = await this.session.workspaceLifecycle.createAndImportWorkspace(
                workspaceName,
                picked,
                effectiveRemoteSource,
            );
            recordWorkspaceLifecycleDebug(this.chrome, result);
            if (!result.ok || !entry) {
                await this.reconcileSwitchFailureNow(identity);
                this.chrome.setStatus(`项目${label}导入失败：${getWorkspaceLifecycleFailure(result)}。`, "error");
                return false;
            }
            this.session.clearSnapshot();
            this.document.reset();
            this.host?.resetAndRestoreWorkspaceViewState();
            let connected = false;
            try {
                connected = await this.connectNow();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return this.quarantineImportedWorkspaceNow(
                    entry.id,
                    `Project ${label} imported into workspace ${entry.name}, but live session validation failed: ${message}`,
                );
            }
            if (!connected) {
                return this.quarantineImportedWorkspaceNow(
                    entry.id,
                    `Project ${label} imported into workspace ${entry.name}, but the browser live session did not reconnect.`,
                );
            }
            try {
                await this.session.workspaceLifecycle.clearActiveWorkspaceQuarantine();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return this.quarantineImportedWorkspaceNow(
                    entry.id,
                    `Project ${label} was validated, but its quarantine marker could not be cleared: ${message}`,
                );
            }
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-quarantined", "");
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-switch", entry.id);
            this.reportPostImportStatus(label, result.storage.fileCount, picked, entry.name);
            return true;
        } catch (error) {
            await this.reconcileSwitchFailureNow(identity);
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setStatus(`项目${label}导入失败：${message}`, "error");
            console.error(`[Workspace] project ${label} import into new workspace failed`, error);
            return false;
        }
    }

    private async initializeWithUrlLaunch(launchRequest: UrlLaunchAssetRequest): Promise<boolean> {
        this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "started");
        if (launchRequest.invalidFormat) {
            const initialized = await this.session.runExclusive(() => this.initializeNow());
            this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "error:invalid_format");
            this.chrome.setStatus(
                `URL 参数 format="${launchRequest.invalidFormat}" 不受支持，仅支持 zip / manifest / fairypackage。`,
                "error",
            );
            return initialized;
        }

        let resolved: ResolvedRemoteAssetUrl;
        try {
            resolved = resolveRemoteAssetUrl(launchRequest.rawAsset, {
                projectKey: launchRequest.projectKey,
            });
        } catch (error) {
            const initialized = await this.session.runExclusive(() => this.initializeNow());
            const message = error instanceof Error ? error.message : String(error);
            this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "error:invalid_url");
            this.chrome.setStatus(`URL 工程导入已拒绝：${message}`, "error");
            return initialized;
        }

        const existing = this.session.workspaceLifecycle.findWorkspaceByRemoteSource(
            resolved.remoteKey,
            resolved.normalizedUrl,
        );

        // Reuse existing persisted workspace directly on normal loads / F5 refresh.
        if (existing && !launchRequest.refresh) {
            this.host?.showModalWait?.(`正在加载远程工程工作区：${existing.name}…`);
            try {
                const opened = await this.session.runExclusive(async () => {
                    if (existing.id !== this.registry.activeId) {
                        await this.session.workspaceLifecycle.switchWorkspace(existing);
                        this.invalidateRuntime();
                        this.session.clearSnapshot();
                        this.document.reset();
                        this.host?.resetAndRestoreWorkspaceViewState();
                        const ok = await this.initializeNow(false, true);
                        if (ok) {
                            this.chrome.setDebugAttribute("data-fairy-editor-workspace-switch", existing.id);
                        }
                        return ok;
                    }
                    return this.initializeNow();
                });
                if (opened) {
                    this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "reused");
                    this.applyDeepLinkTargetNow(launchRequest, `已打开远程工程工作区：${existing.name}。`);
                    this.host?.showModalWait?.("正在编译并渲染组件预览…");
                    await this.document.waitForPreviewReady();
                } else {
                    this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "reuse-failed");
                }
                return opened;
            } finally {
                this.host?.closeModalWait?.();
            }
        }

        // Cross-origin untrusted URLs must load the current workspace safely and ask confirmation before fetching.
        let fallbackLoaded = false;
        if (resolved.requiresConfirmation) {
            this.host?.showModalWait?.("正在初始化编辑器工作区…");
            try {
                fallbackLoaded = await this.session.runExclusive(() => this.initializeNow());
            } finally {
                this.host?.closeModalWait?.();
            }
            if (!this.active) return fallbackLoaded;
            const confirmHandler = this.host?.confirmRemoteAssetImport;
            if (!confirmHandler) {
                this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "blocked-untrusted-origin");
                this.chrome.setStatus(`跨源 URL 导入已阻止（缺少用户确认回调）：${resolved.origin}`, "warning");
                return fallbackLoaded;
            }
            const confirmed = await confirmHandler({
                resolved,
                launch: launchRequest,
                existingWorkspace: existing,
            });
            if (!this.active) return fallbackLoaded;
            if (!confirmed) {
                this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "cancelled-confirm");
                this.chrome.setStatus(`已取消从外部 URL 导入工程（${resolved.origin}）。`);
                return fallbackLoaded;
            }
        }

        const abortController = new AbortController();
        this.activeRemoteAbortControllers.add(abortController);
        const progressDialog = this.host?.showRemoteImportProgress?.({
            title: "加载远程工程",
            detail: `正在连接 ${resolved.origin}${resolved.pathname}…`,
            onCancel: () => abortController.abort(),
        }) || null;

        try {
            let picked: BrowserProjectImportResult;
            try {
                this.chrome.setStatus(`正在从 URL 拉取工程：${resolved.origin}${resolved.pathname}…`);
                picked = await this.session.workspaceLifecycle.importProjectFromUrl(resolved.href, {
                    format: launchRequest.format,
                    workspaceName: launchRequest.name,
                    projectKey: launchRequest.projectKey,
                    signal: abortController.signal,
                    onProgress: (progress) => {
                        const summary = formatRemoteImportProgress(progress);
                        progressDialog?.update({
                            detail: summary,
                            percent: computeRemoteImportProgressPercent(progress),
                            stage: progress.stage === "parsing" ? "parsing" : "downloading",
                            cancellable: true,
                        });
                        this.chrome.setStatus(summary);
                    },
                });
            } catch (error) {
                this.activeRemoteAbortControllers.delete(abortController);
                progressDialog?.close();
                if (!this.active) return false;
                const ok = fallbackLoaded ? true : await this.session.runExclusive(() => this.initializeNow());
                if (isProjectImportCancelledError(error)) {
                    this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "cancelled-fetch");
                    this.chrome.setStatus("已取消从 URL 导入工程。");
                } else {
                    const code = error instanceof RemoteProjectImportError ? error.code : "fetch_failed";
                    const message = error instanceof Error ? error.message : String(error);
                    this.chrome.setDebugAttribute("data-fairy-editor-url-launch", `error:${code}`);
                    this.chrome.setStatus(`从 URL 导入工程失败：${message}`, "error");
                    console.error("[Workspace] URL launch import failed", error);
                }
                return ok;
            } finally {
                this.activeRemoteAbortControllers.delete(abortController);
            }

            if (!this.active) return false;

            const remoteSource: BrowserWorkspaceRemoteSource = {
                key: resolved.remoteKey,
                url: resolved.normalizedUrl,
                ...(picked.imported.remoteFormat ? { format: picked.imported.remoteFormat } : {}),
                importedAt: new Date().toISOString(),
            };
            const label = formatUrlImportLabel(picked.imported.remoteFormat);
            const workspaceName = deriveRemoteWorkspaceDisplayName(
                resolved.normalizedUrl,
                launchRequest.name || picked.imported.sourceName,
                picked.imported.fairyPath,
            );

            progressDialog?.update({
                detail: `正在导入工程到浏览器工作区（${picked.imported.fileCount} 个文件）…`,
                stage: "importing",
                cancellable: false,
            });

            const imported = await this.session.runExclusive(async () => {
                if (existing) {
                    if (existing.id !== this.registry.activeId) {
                        if (!this.guardTransition("import", "data-fairy-editor-workspace-import")) return false;
                        await this.session.workspaceLifecycle.switchWorkspace(existing);
                    }
                    return this.importWorkspaceNow(picked, label, existing.id, remoteSource);
                }
                return this.importWorkspaceIntoNewNow(workspaceName, picked, label, remoteSource);
            });

            if (imported) {
                stripOneShotUrlLaunchParams();
                this.chrome.setDebugAttribute("data-fairy-editor-url-launch", existing ? "refreshed" : "imported");
                progressDialog?.update({
                    detail: "正在定位并编译渲染组件预览…",
                    stage: "opening",
                    cancellable: false,
                });
                this.applyDeepLinkTargetNow(launchRequest, undefined, this.collectMissingExternalPackageIds(picked));
                await this.document.waitForPreviewReady();
                return true;
            }

            this.chrome.setDebugAttribute("data-fairy-editor-url-launch", "import-failed");
            if (!fallbackLoaded && !this.session.snapshot) {
                await this.session.runExclusive(() => this.initializeNow());
            }
            return false;
        } finally {
            progressDialog?.close();
        }
    }

    private applyDeepLinkTargetNow(
        target: { pkg?: string; com?: string },
        defaultStatus?: string,
        missingExternalIds: string[] = [],
    ): void {
        const missingSuffix = missingExternalIds.length > 0
            ? ` 提示：该单包引用了未包含的外部包 ID：${missingExternalIds.join(", ")}。`
            : "";
        if (!target.pkg && !target.com) {
            if (defaultStatus) {
                this.chrome.setStatus(
                    `${defaultStatus}${missingSuffix}`,
                    missingExternalIds.length > 0 ? "warning" : undefined,
                );
            }
            return;
        }
        const outcome = this.host?.applyDeepLinkTarget?.(target);
        if (!outcome) {
            if (defaultStatus) {
                this.chrome.setStatus(
                    `${defaultStatus}${missingSuffix}`,
                    missingExternalIds.length > 0 ? "warning" : undefined,
                );
            }
            return;
        }
        if (outcome.warning) {
            this.chrome.setStatus(`${outcome.warning}${missingSuffix}`, "warning");
        } else if (outcome.summary) {
            this.chrome.setStatus(
                `${outcome.summary}${missingSuffix}`,
                missingExternalIds.length > 0 ? "warning" : undefined,
            );
        } else if (defaultStatus) {
            this.chrome.setStatus(
                `${defaultStatus}${missingSuffix}`,
                missingExternalIds.length > 0 ? "warning" : undefined,
            );
        }
    }

    private reportPostImportStatus(
        label: string,
        fileCount: number,
        picked: BrowserProjectImportResult,
        newWorkspaceName?: string,
    ): void {
        const missingExternalIds = this.collectMissingExternalPackageIds(picked);
        this.chrome.setDebugAttribute(
            "data-fairy-editor-workspace-missing-external-pkgs",
            missingExternalIds.join(","),
        );
        const baseMessage = newWorkspaceName
            ? `已新建工作区“${newWorkspaceName}”并完成${label}导入（共 ${fileCount} 个文件）。`
            : `项目${label}导入完成：共 ${fileCount} 个文件。`;
        if (missingExternalIds.length > 0) {
            this.chrome.setStatus(
                `${baseMessage} 提示：该单包引用了未包含的外部包 ID：${missingExternalIds.join(", ")}。`,
                "warning",
            );
            return;
        }
        this.chrome.setStatus(baseMessage);
    }

    private collectMissingExternalPackageIds(picked: BrowserProjectImportResult): string[] {
        const external = new Set<string>(picked.imported.missingExternalPackageIds || []);
        if (picked.imported.remoteFormat === "fairypackage") {
            const workingProject = this.session.liveSessionBridge.getWorkingProject() as {
                packages?: Array<{ id?: string }>;
            } | null;
            const packages = Array.isArray(workingProject?.packages) ? workingProject.packages : [];
            const presentIds = new Set(packages.map((pkg) => String(pkg.id || "")).filter(Boolean));
            for (const pkg of packages) {
                const ownerId = String(pkg.id || "");
                if (!ownerId) continue;
                for (const depId of findTypedPackageExternalDependencyIds(pkg, ownerId)) {
                    if (!presentIds.has(depId)) external.add(depId);
                }
            }
        }
        return [...external].sort();
    }

    private async reconcileImportNow(): Promise<void> {
        this.session.clearSnapshot();
        this.document.reset();
        await this.initializeNow(false, true);
    }

    private async quarantineImportedWorkspaceNow(workspaceId: string, reason: string): Promise<false> {
        let reportedReason = reason;
        try {
            await this.session.workspaceLifecycle.quarantineActiveWorkspace(reason);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            reportedReason += ` Quarantine persistence failed: ${message} Do not reload this page.`;
        }
        return this.failClosedWorkspaceNow(workspaceId, reportedReason, true);
    }

    private async failClosedWorkspaceNow(
        workspaceId: string,
        reason: string,
        runtimeInvalidated: boolean,
    ): Promise<false> {
        if (!runtimeInvalidated) this.invalidateRuntime();
        try {
            await this.session.workspaceLifecycle.closeWorkspace();
        } catch (error) {
            console.error("[Workspace] quarantined live session reset failed", error);
        }
        this.session.clearSnapshot();
        this.document.reset();
        this.recordSessionState(this.session.liveSessionBridge.getState());
        this.host?.showStartScene();
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-quarantined", workspaceId);
        const guidance = classifyWorkspaceIssue({
            quarantineReason: reason,
            workspaceName: this.activeWorkspaceName(workspaceId),
        });
        if (guidance) {
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-guidance", guidance.debugCode);
            this.host?.showWorkspaceIssueGuidance?.(guidance);
        }
        this.chrome.setStatus(reason, "error");
        return false;
    }

    private async connectNow(): Promise<boolean> {
        const { state, synchronized } = await this.session.connectNow();
        this.recordSessionState(state);
        if (state.status === "connected") {
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-lock", "acquired");
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-guidance", "");
            if (!synchronized) {
                const message = "Browser live session connected without a synchronized project snapshot.";
                this.chrome.setDebugAttribute("data-fairy-editor-session-error", "snapshot_sync_missing");
                this.chrome.setStatus(message, "error");
                console.warn(`[Editor Session] ${message}`);
                return false;
            }
            this.chrome.setStatus("编辑会话已连接。");
            return true;
        }
        const guidance = classifyWorkspaceIssue({
            errorMessage: state.error,
            workspaceName: this.activeWorkspaceName(),
            fidelityReport: state.uamFidelityReport,
        });
        if (guidance) {
            if (guidance.kind === "lock_conflict") {
                this.chrome.setDebugAttribute("data-fairy-editor-workspace-lock", "conflict");
            }
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-guidance", guidance.debugCode);
            this.chrome.setStatus(`${guidance.title}：${guidance.summary}`, "error");
            this.host?.showWorkspaceIssueGuidance?.(guidance);
        } else {
            this.chrome.setDebugAttribute("data-fairy-editor-workspace-lock", "");
            this.chrome.setStatus(
                `Editor session ${state.status}: ${state.error || "unavailable"}`,
                state.status === "failed" ? "error" : "warning",
            );
        }
        if (state.status === "failed") console.warn("[Editor Session] browser live session bridge failed", state);
        return false;
    }

    private activeWorkspaceName(workspaceId = this.registry.activeId): string {
        return this.registry.entries.find((entry) => entry.id === workspaceId)?.name || workspaceId;
    }

    private createSaveTarget(): BrowserSaveTarget | undefined {
        const lastOperation = this.session.lastResult?.operation;
        if (lastOperation && lastOperation.kind !== "setDisplayNodeProps") {
            return this.session.liveSessionBridge.getLastSaveTarget() || undefined;
        }
        const selector = this.document.getSelectedNodeSelector();
        if (!selector) return undefined;
        return createDisplayNodeSaveTarget(
            this.session.liveSessionBridge.getWorkingProject(),
            selector,
        ) || undefined;
    }

    private guardTransition(action: string, debugAttribute: string): boolean {
        if (!this.session.commandAdapter.getSessionState().dirty) return true;
        this.chrome.setDebugAttribute(debugAttribute, "blocked-dirty");
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-transition", `${action}:blocked-dirty`);
        this.chrome.setStatus(`工作区操作（${action}）已阻止：请先保存或撤销当前工作区的未保存更改。`);
        return false;
    }

    private recordSessionState(state: Awaited<ReturnType<EditorProjectSession["connectNow"]>>["state"]): void {
        this.chrome.setDebugAttribute("data-fairy-editor-session-status", state.status);
        this.chrome.setDebugAttribute("data-fairy-editor-session-source", state.projectSource);
        this.chrome.setDebugAttribute("data-fairy-editor-session-backend", state.backendPackageVersion || "");
        this.chrome.setDebugAttribute("data-fairy-editor-session-model-fidelity", state.uamFidelity || "");
        this.chrome.setDebugAttribute(
            "data-fairy-editor-session-fidelity-reason",
            state.uamFidelityReport?.reason || "",
        );
        this.chrome.setDebugAttribute(
            "data-fairy-editor-session-fidelity-diffs",
            state.uamFidelityReport ? String(state.uamFidelityReport.totalDiffCount) : "",
        );
        this.chrome.setDebugAttribute("data-fairy-editor-session-lock-held", String(state.lockHeld ?? false));
        this.chrome.setDebugAttribute("data-fairy-editor-session-error", state.error || "");
    }

    private recordSaveResult(result: BrowserSaveResult): void {
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-save-ok", result.ok ? "true" : "false");
        this.chrome.setDebugAttribute(
            "data-fairy-editor-workspace-save-written",
            result.results.save.writtenPaths === undefined ? "" : String(result.results.save.writtenPaths.length),
        );
        this.chrome.setDebugAttribute(
            "data-fairy-editor-workspace-save-deleted",
            result.results.save.deletedPaths === undefined ? "" : String(result.results.save.deletedPaths.length),
        );
        this.chrome.setDebugAttribute("data-fairy-editor-workspace-writeback", result.writeback?.status || "");
        this.chrome.setDebugAttribute(
            "data-fairy-editor-workspace-writeback-conflicts",
            result.writeback?.conflictCount === undefined ? "" : String(result.writeback.conflictCount),
        );
    }

    private track<T>(promise: Promise<T>): Promise<T> {
        this.inFlight.add(promise);
        void promise.then(
            () => this.inFlight.delete(promise),
            () => this.inFlight.delete(promise),
        );
        return promise;
    }
}

function buildRemoteSourceFromImport(
    picked: BrowserProjectImportResult,
): BrowserWorkspaceRemoteSource | undefined {
    if (picked.imported.source !== "url" || !picked.imported.sourceUrl) return undefined;
    const key = picked.imported.projectKey
        ? `key:${picked.imported.projectKey}`
        : `url:${picked.imported.sourceUrl}`;
    return {
        key,
        url: picked.imported.sourceUrl,
        ...(picked.imported.remoteFormat ? { format: picked.imported.remoteFormat } : {}),
        importedAt: new Date().toISOString(),
    };
}

function formatUrlImportLabel(format?: BrowserWorkspaceRemoteSource["format"]): string {
    if (format === "manifest") return "URL (Manifest)";
    if (format === "fairypackage") return "URL (FairyPackage)";
    return "URL (ZIP)";
}

export function computeRemoteImportProgressPercent(
    progress: RemoteProjectImportProgress,
): number | undefined {
    if (progress.stage === "fetching_manifest_files") {
        if (progress.totalFiles && progress.totalFiles > 0) {
            return Math.min(100, Math.max(0, Math.round(((progress.loadedFiles || 0) / progress.totalFiles) * 100)));
        }
        return undefined;
    }
    if (progress.stage === "parsing") {
        return undefined;
    }
    if (progress.totalBytes && progress.totalBytes > 0) {
        return Math.min(100, Math.max(0, Math.round((progress.loadedBytes / progress.totalBytes) * 100)));
    }
    return undefined;
}

export function formatRemoteImportProgress(progress: RemoteProjectImportProgress): string {
    if (progress.stage === "fetching_manifest_files") {
        const count = progress.totalFiles
            ? `${progress.loadedFiles || 0} / ${progress.totalFiles} 个文件`
            : `${progress.loadedFiles || 0} 个文件`;
        return `正在拉取 Manifest 文件：${count}（${formatCompactBytes(progress.loadedBytes)}）…`;
    }
    if (progress.stage === "parsing") {
        return `正在解析工程内容（${formatCompactBytes(progress.loadedBytes)}）…`;
    }
    if (progress.totalBytes && progress.totalBytes > 0) {
        const pct = Math.min(100, Math.round((progress.loadedBytes / progress.totalBytes) * 100));
        return `正在下载远程工程：${pct}%（${formatCompactBytes(progress.loadedBytes)} / ${formatCompactBytes(progress.totalBytes)}）…`;
    }
    return `正在下载远程工程：已接收 ${formatCompactBytes(progress.loadedBytes)}…`;
}

function formatCompactBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function createWorkspaceLifecycleModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: WORKSPACE_LIFECYCLE_SERVICE,
        hotReloadable: false,
        activate(context) {
            const chrome = context.requireService<EditorShellChrome>(SHELL_CHROME_SERVICE);
            const lifecycle = new EditorWorkspaceLifecycle(
                chrome,
                context.requireService<EditorProjectSession>(PROJECT_SESSION_SERVICE),
                context.requireService<EditorDocumentAuthoring>(DOCUMENT_AUTHORING_SERVICE),
            );
            context.onDeactivate(() => lifecycle.dispose());
            context.provideService(WORKSPACE_LIFECYCLE_SERVICE, lifecycle);
            context.onDeactivate(chrome.registerActions(["toolbar:save", "save"], () => {
                void lifecycle.save();
            }));
        },
    };
}
