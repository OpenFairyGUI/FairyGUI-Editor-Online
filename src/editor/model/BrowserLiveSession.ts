import type {
    EditorCommandDiagnostic,
    EditorCommandOperation,
    EditorTransactionNoopPolicy,
} from "./EditorCommand";
import type { EditorProjectSnapshot } from "./ProjectSnapshot";

export type BrowserLiveSessionStatus = "idle" | "loading" | "connected" | "failed";
export type BrowserLiveProjectSource = "uam_baseline" | "browser_workspace";
export type BrowserWorkspaceRestoreStatus = "unavailable" | "unsupported" | "missing" | "restored" | "failed";
export type UamFidelityFailureReason = "incomplete_read" | "materialize_failed" | "round_trip_mismatch";

export interface UamFidelityDiffEntry {
    path: string;
    kind: "file" | "directory";
    change: "missing" | "extra" | "modified" | "type_mismatch";
    line?: number;
    sourceExcerpt?: string;
    materializedExcerpt?: string;
}

export interface UamFidelityReport {
    reason: UamFidelityFailureReason;
    errorMessage?: string;
    totalDiffCount: number;
    diffs: UamFidelityDiffEntry[];
    truncated: boolean;
}

export interface BrowserLiveSessionBaseline {
    schemaVersion: 1 | 2;
    source: BrowserLiveSessionBaselineSource;
    project: BrowserLiveSessionProject;
    target: BrowserLiveSessionTarget;
    uamProject: unknown;
}

export interface BrowserLiveSessionBaselineSource {
    packageName: string;
    packageVersion: string;
    packageVersions?: BrowserPackageVersions;
    sourceKind?: "npm_package" | "workspace_source";
}

export interface BrowserPackageVersions {
    core?: string;
    functions?: string;
    backend?: string;
    cli?: string;
}

export interface BrowserLiveSessionProject {
    id: string;
    type: number | string;
    version: string;
}

export interface BrowserLiveSessionTarget {
    packageId: string;
    packageName: string;
    componentResourceId: string;
    componentName: string;
    displayNodeId: string;
    displayNodeName: string;
}

export interface BrowserLiveSessionState {
    status: BrowserLiveSessionStatus;
    liveSession: boolean;
    revision: number;
    dirty: boolean;
    uamFidelity?: "full" | "unsupported";
    uamFidelityReport?: UamFidelityReport;
    lockHeld?: boolean;
    projectSource: BrowserLiveProjectSource;
    workspaceRestoreStatus: BrowserWorkspaceRestoreStatus;
    workspaceRestoreMessage?: string;
    sessionId?: string;
    backendPackageVersion?: string;
    backendBuildSource?: "npm_package" | "workspace_source";
    backendContractVersion?: string;
    capabilitySchemaVersion?: number;
    backendBundleUrl?: string;
    uamBaselineUrl?: string;
    boundary: string;
    error?: string;
}

export type UamCraftRule =
    | "css-stretch-trap"
    | "relation-cycle"
    | "button-scale-pivot-zero"
    | "scaled-node-pivot-zero";

export interface UamCraftDiagnostic {
    severity: "info" | "warning" | "error";
    code: string;
    path: string;
    message: string;
    packageId?: string;
    resourceId?: string;
    nodeId?: string;
}

export interface CompiledPreviewPackageSnapshot {
    packageId: string;
    packageName: string;
    publishName: string;
    fileName: string;
    fuiBytes: Uint8Array;
    resources: Map<string, Uint8Array>;
    includedResourceIds: string[];
    dependencyPackageIds: string[];
}

export interface BrowserLiveComponentPreviewData {
    sessionId: string;
    revision: number;
    dirty: boolean;
    target: {
        packageId: string;
        packageName: string;
        componentResourceId: string;
        componentName: string;
        uiUrl: string;
    };
    packages: CompiledPreviewPackageSnapshot[];
    nodeMap: Array<{
        packageId: string;
        componentResourceId: string;
        displayNodeId: string;
        displayNodeName: string;
        kind: string;
        childIndex: number;
    }>;
    warnings: string[];
    durationMs: number;
}

export type BrowserLiveComponentPreviewResult =
    | { ok: true; data: BrowserLiveComponentPreviewData }
    | { ok: false; code: string; message: string };

export interface BrowserLiveSessionRuntime {
    getState(): BrowserLiveSessionState;
    getProjectSnapshot(): EditorProjectSnapshot | null;
    connect(): Promise<BrowserLiveSessionState>;
    applyTransaction(
        operations: EditorCommandOperation[],
        expectedRevision: number,
        inverseOperations?: EditorCommandOperation[],
        options?: { noopPolicy?: EditorTransactionNoopPolicy },
    ): Promise<BrowserLiveTransactionResult>;
}

export type BrowserLiveTransactionResult =
    | BrowserLiveTransactionOk
    | BrowserLiveTransactionFailed;

export interface BrowserLiveTransactionOk {
    ok: true;
    noop?: boolean;
    revision: number;
    dirty: boolean;
    diagnostics: EditorCommandDiagnostic[];
    raw: unknown;
}

export interface BrowserLiveTransactionFailed {
    ok: false;
    revision?: number;
    dirty?: boolean;
    error: {
        code: string;
        message: string;
        expectedRevision?: number;
        actualRevision?: number;
        opIndex?: number;
        opKind?: string;
    };
    diagnostics: EditorCommandDiagnostic[];
    raw: unknown;
}
