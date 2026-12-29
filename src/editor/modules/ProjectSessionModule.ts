import { EditorCommandAdapter } from "../commands/EditorCommandAdapter";
import { createOpId } from "../commands/AuthoringTransactionSupport";
import {
    createInverseSetDisplayNodePropsOperation,
    createSetDisplayNodePropsOperation,
    findSnapshotDisplayNode,
    snapshotDisplayNode,
    validateSetDisplayNodeProps,
} from "../commands/DisplayNodePropsLogic";
import type { HighRiskTransactionPreparation } from "../commands/HighRiskAuthoringTransactions";
import {
    createDefaultPageGearSyncOperations,
    expandDisplayNodePropsCommandsWithGroups,
} from "../runtime/GroupLayoutSolver";
import {
    DEFAULT_BROWSER_WORKSPACE_ID,
} from "../runtime/BrowserWorkspaceRegistry";
import {
    WorkspaceLifecycleController,
    loadBrowserWorkspaceRegistry,
} from "../runtime/WorkspaceLifecycleController";
import { BrowserLiveSessionBridge } from "../services/BrowserLiveSessionBridge";
import { BrowserProjectStorage } from "../services/BrowserProjectStorage";
import type {
    EditorCommandOperation,
    EditorCommandResult,
    EditorComponentSelector,
    EditorHighRiskTransaction,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";
import type { EditorProjectSnapshot } from "../model/ProjectSnapshot";
import type { BrowserSaveTarget } from "../model/BrowserWorkspace";
import type {
    BrowserSessionCheckpointActionResult,
    BrowserSessionCheckpointSnapshot,
    BrowserSessionComponentRevertResult,
    BrowserSessionDirtySummary,
    BrowserSessionRevertResult,
    BrowserSessionScopedSaveResult,
} from "../model/BrowserLiveSession";
import { getDesktopDocumentTabId } from "../runtime/DesktopDocumentTabs";
import type { BrowserLiveSessionIdentity } from "../services/BrowserLiveSessionBridge";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";

export const PROJECT_SESSION_SERVICE = "fairygui.project-session";

let pendingProjectSessionDisposal: Promise<void> = Promise.resolve();

export class EditorProjectSession {
    readonly commandAdapter = new EditorCommandAdapter();
    readonly projectStorage: BrowserProjectStorage;
    readonly liveSessionBridge: BrowserLiveSessionBridge;
    readonly workspaceLifecycle: WorkspaceLifecycleController;
    private currentSnapshot: EditorProjectSnapshot | null = null;
    private currentLastResult: EditorCommandResult | null = null;
    private readonly modifiedPackageIds = new Set<string>();
    private readonly snapshotResetListeners = new Set<(
        snapshot: EditorProjectSnapshot,
        previous: EditorProjectSnapshot | null,
    ) => void>();
    private readonly snapshotSyncListeners = new Set<(
        snapshot: EditorProjectSnapshot,
        operations: EditorCommandOperation[],
    ) => void>();

    private operationQueue: Promise<void>;
    private disposed = false;

    constructor() {
        const registry = loadBrowserWorkspaceRegistry();
        this.projectStorage = new BrowserProjectStorage(
            registry.activeId || DEFAULT_BROWSER_WORKSPACE_ID,
            registry.entries.find((entry) => entry.id === registry.activeId)?.fairyPath,
        );
        this.liveSessionBridge = new BrowserLiveSessionBridge(this.projectStorage);
        this.workspaceLifecycle = new WorkspaceLifecycleController(
            this.liveSessionBridge,
            this.projectStorage,
            registry,
        );
        this.commandAdapter.setLiveSessionRuntime(this.liveSessionBridge);
        this.operationQueue = pendingProjectSessionDisposal;
    }

    get snapshot(): EditorProjectSnapshot | null { return this.currentSnapshot; }
    get lastResult(): EditorCommandResult | null { return this.currentLastResult; }

    getModifiedPackageIds(): string[] {
        return [...this.modifiedPackageIds];
    }

    getAuthoritativeDirtySummary(): BrowserSessionDirtySummary | null {
        return this.liveSessionBridge.getSessionDirtySummary();
    }

    getAuthoritativeDirtyDocumentIds(): Set<string> {
        const summary = this.liveSessionBridge.getSessionDirtySummary();
        if (summary) {
            if (!summary.dirty) return new Set();
            const dirty = new Set<string>();
            for (const changed of summary.changedResources) {
                if (changed.kind === "component" && changed.change !== "removed") {
                    dirty.add(getDesktopDocumentTabId({
                        packageId: changed.packageId,
                        componentId: changed.resourceId,
                    }));
                }
            }
            return dirty;
        }
        return this.commandAdapter.getDirtyDocumentIds();
    }

    isSoleDirtyComponent(packageId: string, componentId: string): boolean {
        if (!this.commandAdapter.getSessionState().dirty) return false;
        const summary = this.liveSessionBridge.getSessionDirtySummary();
        if (summary) {
            if (!summary.dirty || summary.projectSettingsChanged || summary.branchesChanged) return false;
            if (summary.changedResources.length !== 1) return false;
            const only = summary.changedResources[0];
            return (
                only.kind === "component"
                && only.change === "updated"
                && only.packageId === packageId
                && only.resourceId === componentId
            );
        }
        const targetId = getDesktopDocumentTabId({ packageId, componentId });
        if (this.commandAdapter.hasNonComponentDirtyChanges()) return false;
        const dirtyDocs = this.commandAdapter.getDirtyDocumentIds();
        return dirtyDocs.size === 1 && dirtyDocs.has(targetId);
    }

    isSoleChangedResourceComponent(packageId: string, componentId: string): boolean {
        if (!this.commandAdapter.getSessionState().dirty) return false;
        const summary = this.liveSessionBridge.getSessionDirtySummary();
        if (summary) {
            if (!summary.dirty || summary.projectSettingsChanged || summary.branchesChanged) return false;
            if (summary.changedResources.length !== 1) return false;
            const only = summary.changedResources[0];
            return (
                only.kind === "component"
                && only.change !== "removed"
                && only.packageId === packageId
                && only.resourceId === componentId
            );
        }
        return this.isSoleDirtyComponent(packageId, componentId);
    }

    canRevertWorkspace(): boolean {
        return this.commandAdapter.getSessionState().dirty
            && this.liveSessionBridge.canRevertWorkspace();
    }

    canRevertComponent(): boolean {
        return this.commandAdapter.getSessionState().dirty
            && this.liveSessionBridge.canRevertComponent();
    }

    canSaveComponents(): boolean {
        return this.commandAdapter.getSessionState().dirty
            && this.liveSessionBridge.canSaveComponents();
    }

    markPackagesPublished(packageIds: string[]): void {
        for (const packageId of packageIds) this.modifiedPackageIds.delete(packageId);
    }

    onDidResetSnapshot(
        listener: (snapshot: EditorProjectSnapshot, previous: EditorProjectSnapshot | null) => void,
    ): () => void {
        this.snapshotResetListeners.add(listener);
        return () => this.snapshotResetListeners.delete(listener);
    }

    onDidSyncSnapshot(
        listener: (snapshot: EditorProjectSnapshot, operations: EditorCommandOperation[]) => void,
    ): () => void {
        this.snapshotSyncListeners.add(listener);
        return () => this.snapshotSyncListeners.delete(listener);
    }

    resetSnapshot(
        snapshot: EditorProjectSnapshot,
        revision = 0,
        options?: { dirty?: boolean; preserveModifiedPackages?: boolean },
    ): void {
        const previous = this.currentSnapshot;
        this.currentSnapshot = snapshot;
        if (options?.dirty) this.commandAdapter.reset(snapshot, revision, { dirty: true });
        else this.commandAdapter.reset(snapshot, revision);
        this.currentLastResult = null;
        if (!options?.preserveModifiedPackages) this.modifiedPackageIds.clear();
        for (const listener of this.snapshotResetListeners) listener(snapshot, previous);
    }

    syncSnapshot(
        snapshot: EditorProjectSnapshot,
        operations: EditorCommandOperation[] = [],
        notify = true,
    ): void {
        this.currentSnapshot = snapshot;
        this.commandAdapter.updateSnapshot(snapshot);
        if (operations.length) this.markModifiedPackages(snapshot, operations);
        if (notify) {
            for (const listener of this.snapshotSyncListeners) listener(snapshot, operations);
        }
    }

    clearSnapshot(): void {
        this.currentSnapshot = null;
        this.currentLastResult = null;
        this.modifiedPackageIds.clear();
        this.commandAdapter.clear();
    }

    updateLastResult(result: EditorCommandResult | null): void {
        this.currentLastResult = result;
    }

    async connectNow() {
        const state = await this.liveSessionBridge.connect();
        if (state.status !== "connected") return { state, snapshot: null, synchronized: false };
        const snapshot = this.liveSessionBridge.getProjectSnapshot();
        if (!snapshot) {
            await this.liveSessionBridge.reset();
            return {
                state: this.liveSessionBridge.getState(),
                snapshot: null,
                synchronized: false,
            };
        }
        this.resetSnapshot(snapshot, state.revision);
        return { state, snapshot, synchronized: true };
    }

    async applyPreparationNow(
        preparation: HighRiskTransactionPreparation,
        identity: BrowserLiveSessionIdentity | null,
        notify = true,
    ) {
        if (preparation.ok === false) {
            return { ok: false as const, kind: "unavailable" as const, preparation };
        }
        if (!identity || !this.liveSessionBridge.isSessionIdentityCurrent(identity)) {
            return { ok: false as const, kind: "stale" as const };
        }
        const result = await this.commandAdapter.applyHighRiskTransactionWithRuntime(
            preparation.transaction as EditorHighRiskTransaction,
        );
        this.currentLastResult = result;
        const operations = result.noop ? [] : (result.operations || (result.operation ? [result.operation] : []));
        const snapshot = result.ok && !result.noop ? this.liveSessionBridge.getProjectSnapshot() : null;
        if (snapshot) this.syncSnapshot(snapshot, operations, notify);
        return {
            ok: result.ok,
            kind: "result" as const,
            result,
            snapshot,
            operations,
            summary: preparation.transaction.summary,
        };
    }

    async applyDisplayNodePropsNow(
        commands: SetDisplayNodePropsCommand[],
        summary: string,
        notify = true,
    ) {
        const expanded = expandDisplayNodePropsCommandsWithGroups(this.currentSnapshot, commands);
        if (commands.length > 0 && expanded.length === 0) {
            const noopResult: EditorCommandResult = {
                ok: true,
                noop: true,
                stage: "apply",
                revision: this.commandAdapter.getRevision(),
                dirty: this.commandAdapter.getSessionState().dirty,
                summary,
                diagnostics: [{
                    severity: "info",
                    code: "GROUP_LAYOUT_NOOP",
                    message: "Group layout constraints preserved existing display-node geometry.",
                }],
            };
            return this.syncCommandResult(noopResult, notify);
        }

        const effectiveCommands = expanded.length > 0 ? expanded : commands;
        const workingProject = this.commandAdapter.isLiveSessionAligned()
            ? this.liveSessionBridge.getWorkingProject()
            : null;
        const gearSync = workingProject
            ? createDefaultPageGearSyncOperations(workingProject, effectiveCommands, createOpId)
            : { forwardOperations: [], inverseOperations: [] };

        if (gearSync.forwardOperations.length > 0 && this.currentSnapshot) {
            const revision = this.commandAdapter.getRevision();
            const forwardOps: EditorCommandOperation[] = [];
            const inverseDisplayOps: EditorCommandOperation[] = [];
            for (let index = 0; index < effectiveCommands.length; index += 1) {
                const command = effectiveCommands[index];
                const validation = validateSetDisplayNodeProps(this.currentSnapshot, command);
                if (validation) {
                    const failedResult: EditorCommandResult = {
                        ok: false,
                        stage: "validate",
                        revision,
                        dirty: this.commandAdapter.getSessionState().dirty,
                        command,
                        error: validation,
                        diagnostics: [{
                            severity: "error",
                            code: validation.code,
                            message: validation.message,
                        }],
                    };
                    return this.syncCommandResult(failedResult, notify);
                }
                const node = findSnapshotDisplayNode(this.currentSnapshot, command.selector);
                if (!node) {
                    const missingResult: EditorCommandResult = {
                        ok: false,
                        stage: "validate",
                        revision,
                        dirty: this.commandAdapter.getSessionState().dirty,
                        command,
                        error: {
                            code: "selector_not_found",
                            message: "Display node selector does not exist in the working copy.",
                        },
                        diagnostics: [],
                    };
                    return this.syncCommandResult(missingResult, notify);
                }
                const op = createSetDisplayNodePropsOperation(
                    command,
                    `live-set-display-node-group-${revision + 1}-${index}`,
                );
                forwardOps.push(op);
                inverseDisplayOps.push(
                    createInverseSetDisplayNodePropsOperation(op, snapshotDisplayNode(node), revision),
                );
            }
            const operations: EditorCommandOperation[] = [
                ...forwardOps,
                ...gearSync.forwardOperations,
            ];
            const inverseOperations: EditorCommandOperation[] = [
                ...gearSync.inverseOperations.slice().reverse(),
                ...inverseDisplayOps.reverse(),
            ];
            const result = await this.commandAdapter.applyHighRiskTransactionWithRuntime({
                summary,
                operation: gearSync.forwardOperations[0],
                inverseOperation: inverseOperations[0],
                operations,
                inverseOperations,
            });
            return this.syncCommandResult(result, notify);
        }

        const result = effectiveCommands.length === 1
            ? await this.commandAdapter.applySetDisplayNodePropsWithRuntime(effectiveCommands[0])
            : await this.commandAdapter.applySetDisplayNodePropsGroupWithRuntime(effectiveCommands, summary);
        return this.syncCommandResult(result, notify);
    }

    async undoNow(notify = true) {
        return this.syncCommandResult(
            await this.commandAdapter.undoLastWithRuntime(),
            notify,
        );
    }

    async redoNow(notify = true) {
        return this.syncCommandResult(
            await this.commandAdapter.redoLastWithRuntime(),
            notify,
        );
    }

    async revertWorkspaceNow(): Promise<
        | { ok: true; revision: number; snapshot: EditorProjectSnapshot }
        | { ok: false; code: string; message: string }
    > {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return {
                ok: false,
                code: "live_session_unaligned",
                message: "当前会话与后端版本不一致，请先重新连接工作区。",
            };
        }
        const reverted: BrowserSessionRevertResult = await this.liveSessionBridge.revertWorkspace();
        if (!reverted.ok) return reverted;
        const snapshot = this.liveSessionBridge.getProjectSnapshot();
        if (!snapshot) {
            return {
                ok: false,
                code: "revert_snapshot_missing",
                message: "工作区已还原，但未能生成工程快照。",
            };
        }
        this.resetSnapshot(snapshot, reverted.revision, { dirty: false });
        return { ok: true, revision: reverted.revision, snapshot };
    }

    async revertComponentNow(
        selector: EditorComponentSelector,
        options?: { allowRemoveAdded?: boolean },
    ): Promise<
        | { ok: true; revision: number; dirty: boolean; snapshot: EditorProjectSnapshot }
        | { ok: false; code: string; reason?: string; message: string }
    > {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return {
                ok: false,
                code: "live_session_unaligned",
                message: "当前会话与后端版本不一致，请先重新连接工作区。",
            };
        }
        const reverted: BrowserSessionComponentRevertResult = await this.liveSessionBridge.revertComponent(
            selector,
            options,
        );
        if (!reverted.ok) return reverted;
        const snapshot = this.liveSessionBridge.getProjectSnapshot();
        if (!snapshot) {
            return {
                ok: false,
                code: "component_revert_snapshot_missing",
                message: "组件已还原，但未能生成工程快照。",
            };
        }
        this.resetSnapshot(snapshot, reverted.revision, {
            dirty: reverted.dirty,
            preserveModifiedPackages: reverted.dirty,
        });
        return {
            ok: true,
            revision: reverted.revision,
            dirty: reverted.dirty,
            snapshot,
        };
    }

    async saveComponentsNow(
        selectors: readonly EditorComponentSelector[],
        notify = true,
    ): Promise<
        | {
            ok: true;
            revision: number;
            dirty: boolean;
            savedSelectors: EditorComponentSelector[];
            writtenPaths: string[];
            snapshot: EditorProjectSnapshot | null;
        }
        | { ok: false; code: string; reason?: string; message: string }
    > {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return {
                ok: false,
                code: "live_session_unaligned",
                message: "当前会话与后端版本不一致，请先重新连接工作区。",
            };
        }
        const checkpointStateId = this.commandAdapter.getCurrentStateId();
        const saved: BrowserSessionScopedSaveResult = await this.liveSessionBridge.saveComponents(selectors);
        if (!saved.ok) return saved;
        if (!saved.dirty) {
            this.commandAdapter.markSaved(checkpointStateId);
        }
        const snapshot = this.liveSessionBridge.getProjectSnapshot();
        if (snapshot) this.syncSnapshot(snapshot, [], notify);
        return {
            ok: true,
            revision: saved.revision,
            dirty: saved.dirty,
            savedSelectors: saved.savedSelectors,
            writtenPaths: saved.writtenPaths,
            snapshot,
        };
    }

    async createCheckpointNow(
        label?: string,
    ): Promise<BrowserSessionCheckpointActionResult<BrowserSessionCheckpointSnapshot>> {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return { ok: false, code: "live_session_unaligned", message: "当前会话未对齐，无法创建检查点。" };
        }
        return this.liveSessionBridge.createSessionCheckpoint(label);
    }

    listCheckpoints(): BrowserSessionCheckpointSnapshot[] {
        return this.liveSessionBridge.listSessionCheckpoints();
    }

    async restoreCheckpointNow(
        checkpointId: string,
    ): Promise<
        | { ok: true; revision: number; dirty: boolean; snapshot: EditorProjectSnapshot }
        | { ok: false; code: string; message: string }
    > {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return { ok: false, code: "live_session_unaligned", message: "当前会话未对齐，无法恢复检查点。" };
        }
        const restored = await this.liveSessionBridge.restoreSessionCheckpoint(checkpointId);
        if (!restored.ok) return restored;
        const snapshot = this.liveSessionBridge.getProjectSnapshot();
        if (!snapshot) {
            return { ok: false, code: "checkpoint_snapshot_missing", message: "检查点已恢复，但未能重建工程快照。" };
        }
        this.resetSnapshot(snapshot, restored.data.revision, {
            dirty: restored.data.dirty,
            preserveModifiedPackages: true,
        });
        return {
            ok: true,
            revision: restored.data.revision,
            dirty: restored.data.dirty,
            snapshot,
        };
    }

    async discardCheckpointNow(
        checkpointId: string,
    ): Promise<BrowserSessionCheckpointActionResult<{ checkpointId: string; discarded: true }>> {
        return this.liveSessionBridge.discardSessionCheckpoint(checkpointId);
    }

    async saveWorkspaceNow(target?: BrowserSaveTarget, notify = true) {
        if (!this.commandAdapter.isLiveSessionAligned()) {
            return { kind: "unaligned" as const };
        }
        const checkpointStateId = this.commandAdapter.getCurrentStateId();
        const checkpointRevision = this.commandAdapter.getRevision();
        const result = await this.workspaceLifecycle.save(target);
        const browserWorkspaceSaved = result.results.save.ok && result.results.reload.ok;
        const checkpointSaved = browserWorkspaceSaved
            && result.results.save.revision === checkpointRevision;
        let snapshot: EditorProjectSnapshot | null = null;
        const operations = this.currentLastResult?.operations
            || (this.currentLastResult?.operation ? [this.currentLastResult.operation] : []);
        if (checkpointSaved) {
            this.commandAdapter.markSaved(checkpointStateId);
            snapshot = this.liveSessionBridge.getProjectSnapshot();
            if (snapshot) this.syncSnapshot(snapshot, operations, notify);
        }
        return {
            kind: "result" as const,
            result,
            browserWorkspaceSaved,
            checkpointSaved,
            newerEdits: browserWorkspaceSaved && !checkpointSaved,
            snapshot,
            operations,
        };
    }

    runExclusive<T>(task: () => Promise<T>): Promise<T> {
        if (this.disposed) return Promise.reject(new Error("Project session is disposed."));
        const result = this.operationQueue.then(task);
        this.operationQueue = result.then(
            (): void => {},
            (): void => {},
        );
        return result;
    }

    async dispose(): Promise<void> {
        if (this.disposed) return this.operationQueue;
        this.disposed = true;
        this.snapshotResetListeners.clear();
        this.snapshotSyncListeners.clear();
        const close = this.operationQueue.then(() => this.liveSessionBridge.reset());
        pendingProjectSessionDisposal = close.then(
            (): void => {},
            (): void => {},
        );
        this.operationQueue = pendingProjectSessionDisposal;
        try {
            const result = await close;
            if (!result.ok) console.warn("[Editor Session] dispose could not close the live session", result);
        } catch (error) {
            console.warn("[Editor Session] dispose failed to close the live session", error);
        }
    }

    private syncCommandResult(result: EditorCommandResult, notify: boolean) {
        this.currentLastResult = result;
        const operations = result.noop ? [] : (result.operations || (result.operation ? [result.operation] : []));
        const snapshot = result.ok && !result.noop ? this.liveSessionBridge.getProjectSnapshot() : null;
        if (snapshot) this.syncSnapshot(snapshot, operations, notify);
        return {
            kind: "result" as const,
            result,
            snapshot,
            operations,
        };
    }

    private markModifiedPackages(snapshot: EditorProjectSnapshot, operations: EditorCommandOperation[]): void {
        const validIds = new Set(snapshot.packages.map((pkg) => pkg.id));
        const found = new Set<string>();
        let projectWide = false;
        const visit = (value: unknown): void => {
            if (!value || typeof value !== "object") return;
            const record = value as Record<string, unknown>;
            if (record.kind === "updateProjectSettings" || record.kind === "setProjectType") projectWide = true;
            if (typeof record.packageId === "string" && validIds.has(record.packageId)) found.add(record.packageId);
            if (typeof record.toPackageId === "string" && validIds.has(record.toPackageId)) found.add(record.toPackageId);
            if (record.kind === "addPackage" && record.package && typeof record.package === "object") {
                const id = String((record.package as Record<string, unknown>).id || "");
                if (validIds.has(id)) found.add(id);
            }
            Object.values(record).forEach(visit);
        };
        operations.forEach(visit);
        if (projectWide || found.size === 0) snapshot.packages.forEach((pkg) => this.modifiedPackageIds.add(pkg.id));
        else found.forEach((id) => this.modifiedPackageIds.add(id));
    }
}

export function createProjectSessionModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: "fairygui.project-session",
        hotReloadable: false,
        activate(context) {
            const session = new EditorProjectSession();
            context.provideService(PROJECT_SESSION_SERVICE, session);
            return () => session.dispose();
        },
    };
}
