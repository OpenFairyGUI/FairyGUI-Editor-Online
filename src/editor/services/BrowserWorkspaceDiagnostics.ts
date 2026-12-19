import type { UamFidelityDiffEntry, UamFidelityFailureReason, UamFidelityReport } from "../model/BrowserLiveSession";

export type BrowserStorageQuotaLevel = "ok" | "warning" | "critical" | "unavailable";

export interface BrowserStorageQuotaSummary {
    supported: boolean;
    storageKind: string;
    usageBytes: number | null;
    quotaBytes: number | null;
    remainingBytes: number | null;
    usageRatio: number | null;
    level: BrowserStorageQuotaLevel;
    summary: string;
}

export type WorkspaceIssueKind =
    | "quarantine"
    | "lock_conflict"
    | "quota_exceeded"
    | "fidelity_unsupported";

export interface WorkspaceIssueGuidance {
    kind: WorkspaceIssueKind;
    debugCode: string;
    title: string;
    summary: string;
    detail: string;
    steps: string[];
    actions: {
        canReimport: boolean;
        canSwitchWorkspace: boolean;
        canRetryConnect: boolean;
    };
}

const WARNING_USAGE_RATIO = 0.8;
const CRITICAL_USAGE_RATIO = 0.95;
const WARNING_REMAINING_BYTES = 50 * 1024 * 1024;
const CRITICAL_REMAINING_BYTES = 10 * 1024 * 1024;

export function formatWorkspaceBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatStorageKindLabel(storageKind: string): string {
    if (storageKind === "opfs") return "OPFS";
    if (storageKind === "indexeddb") return "IndexedDB";
    if (storageKind === "memory") return "内存";
    return storageKind ? storageKind.toUpperCase() : "未知";
}

export function evaluateBrowserStorageQuota(
    estimate: { usage?: number; quota?: number } | null | undefined,
    storageKind = "",
): BrowserStorageQuotaSummary {
    const kindLabel = formatStorageKindLabel(storageKind);
    const usage = typeof estimate?.usage === "number" && Number.isFinite(estimate.usage) && estimate.usage >= 0
        ? estimate.usage
        : null;
    const quota = typeof estimate?.quota === "number" && Number.isFinite(estimate.quota) && estimate.quota > 0
        ? estimate.quota
        : null;
    if (usage === null || quota === null) {
        return {
            supported: false,
            storageKind,
            usageBytes: usage,
            quotaBytes: quota,
            remainingBytes: null,
            usageRatio: null,
            level: "unavailable",
            summary: storageKind
                ? `当前存储：${kindLabel} · 浏览器未提供空间配额估算`
                : "浏览器未提供空间配额估算",
        };
    }
    const remainingBytes = Math.max(0, quota - usage);
    const usageRatio = Math.min(1, usage / quota);
    const percent = `${(usageRatio * 100).toFixed(usageRatio >= 0.1 ? 1 : 2)}%`;
    let level: BrowserStorageQuotaLevel = "ok";
    if (usageRatio >= CRITICAL_USAGE_RATIO || remainingBytes < CRITICAL_REMAINING_BYTES) {
        level = "critical";
    } else if (usageRatio >= WARNING_USAGE_RATIO || remainingBytes < WARNING_REMAINING_BYTES) {
        level = "warning";
    }
    const prefix = level === "critical"
        ? "⚠ 存储空间严重不足"
        : level === "warning"
            ? "⚠ 存储空间偏紧"
            : "浏览器存储";
    const backendPart = storageKind ? `（${kindLabel}）` : "";
    return {
        supported: true,
        storageKind,
        usageBytes: usage,
        quotaBytes: quota,
        remainingBytes,
        usageRatio,
        level,
        summary: `${prefix}${backendPart}：已用 ${formatWorkspaceBytes(usage)} / ${formatWorkspaceBytes(quota)}（${percent}，剩余 ${formatWorkspaceBytes(remainingBytes)}）`,
    };
}

export async function inspectBrowserStorageQuota(storageKind = ""): Promise<BrowserStorageQuotaSummary> {
    try {
        const storageManager = typeof navigator !== "undefined" ? navigator.storage : undefined;
        if (!storageManager || typeof storageManager.estimate !== "function") {
            return evaluateBrowserStorageQuota(null, storageKind);
        }
        const estimate = await storageManager.estimate();
        return evaluateBrowserStorageQuota(estimate, storageKind);
    } catch {
        return evaluateBrowserStorageQuota(null, storageKind);
    }
}

const FIDELITY_REASON_LABELS: Record<UamFidelityFailureReason, string> = {
    incomplete_read: "工程读取不完整",
    materialize_failed: "UAM 回写序列化失败",
    round_trip_mismatch: "UAM 往返保真校验存在差异",
};

const FIDELITY_CHANGE_LABELS: Record<UamFidelityDiffEntry["change"], string> = {
    missing: "缺失",
    extra: "多余",
    modified: "变更",
    type_mismatch: "类型不一致",
};

export function formatUamFidelityReport(report: UamFidelityReport, maxDiffs = 3): string {
    const lines: string[] = [
        `原因：${FIDELITY_REASON_LABELS[report.reason] || report.reason}（${report.reason}）`,
    ];
    if (report.errorMessage) {
        lines.push(`错误：${report.errorMessage}`);
    }
    if (report.totalDiffCount > 0 || report.diffs.length > 0) {
        const shown = report.diffs.slice(0, maxDiffs);
        const total = Math.max(report.totalDiffCount, report.diffs.length);
        lines.push(`差异文件（共 ${total} 处）：`);
        for (const diff of shown) {
            const change = FIDELITY_CHANGE_LABELS[diff.change] || diff.change;
            const location = diff.line ? `${diff.path}:${diff.line}` : diff.path;
            const excerpt = diff.sourceExcerpt || diff.materializedExcerpt
                ? ` — ${diff.sourceExcerpt || "(empty)"} -> ${diff.materializedExcerpt || "(empty)"}`
                : "";
            lines.push(`• [${change}] ${location}${excerpt}`);
        }
        if (report.truncated || total > shown.length) {
            lines.push(`… 其余 ${Math.max(1, total - shown.length)} 处差异已省略。`);
        }
    }
    return lines.join("\n");
}

export function classifyWorkspaceIssue(options: {
    quarantineReason?: string | null;
    errorMessage?: string | null;
    workspaceName?: string;
    fidelityReport?: UamFidelityReport | null;
}): WorkspaceIssueGuidance | null {
    const label = options.workspaceName?.trim() ? `工作区“${options.workspaceName.trim()}”` : "当前工作区";
    const quarantineReason = options.quarantineReason?.trim() || "";
    if (quarantineReason) {
        return {
            kind: "quarantine",
            debugCode: "quarantined",
            title: "工作区已安全隔离",
            summary: `${label} 因导入或回滚异常进入只读保护隔离状态，已阻止自动加载与写入，避免损坏工程数据。`,
            detail: quarantineReason,
            steps: [
                "1. 点击“重新导入项目…”重新选择本地文件夹或 ZIP，校验通过后将自动解除隔离。",
                "2. 如需先处理其他工程，点击“切换工作区…”新建或切换到正常的工作区。",
                "3. 若浏览器同时提示持久隔离写入失败，请勿刷新页面直接继续编辑该工作区。",
            ],
            actions: {
                canReimport: true,
                canSwitchWorkspace: true,
                canRetryConnect: false,
            },
        };
    }

    const message = options.errorMessage?.trim() || "";
    const fidelityReport = options.fidelityReport ?? null;
    if (!message && !fidelityReport) return null;

    if (/(?:browser session lock is already held|\bEEXIST\b|session lock|exclusive lock|lock.*already held)/i.test(message)) {
        return {
            kind: "lock_conflict",
            debugCode: "lock_conflict",
            title: "工作区正被其他标签页占用",
            summary: `${label} 已被同一浏览器的另一个标签页以独占锁打开，当前标签页已阻止并发写入。`,
            detail: message,
            steps: [
                "1. 切回已打开该工作区的浏览器标签页继续编辑，避免双写冲突。",
                "2. 若已关闭其他标签页，点击“重试连接”重新获取工作区会话锁。",
                "3. 如需并行打开另一份工程，点击“切换工作区…”新建或切换到独立工作区。",
            ],
            actions: {
                canReimport: false,
                canSwitchWorkspace: true,
                canRetryConnect: true,
            },
        };
    }

    if (/(?:QuotaExceededError|quota exceeded|storage.*full|disk.*full|exceeded the quota)/i.test(message)) {
        return {
            kind: "quota_exceeded",
            debugCode: "quota_exceeded",
            title: "浏览器存储空间不足",
            summary: `${label} 写入时触发浏览器存储配额上限，本次保存或导入未能完成。`,
            detail: message,
            steps: [
                "1. 如有未备份修改，先尝试导出当前工作区 ZIP 作为本地备份。",
                "2. 清理不再使用的浏览器工作区、站点缓存或释放本机磁盘可用空间。",
                "3. 释放空间后重新保存，或重新导入工程。",
            ],
            actions: {
                canReimport: true,
                canSwitchWorkspace: true,
                canRetryConnect: true,
            },
        };
    }

    if (fidelityReport || /(?:uam_fidelity_unsupported|uamFidelity\s*===?\s*["']?unsupported)/i.test(message)) {
        const formattedReport = fidelityReport ? formatUamFidelityReport(fidelityReport) : "";
        const detail = formattedReport && message
            ? `${formattedReport}\n${message}`
            : formattedReport || message;
        const firstPaths = fidelityReport?.diffs.slice(0, 2).map((diff) => (
            diff.line ? `${diff.path}:${diff.line}` : diff.path
        )) ?? [];
        const steps = [
            "1. 当前工程仍可安全只读浏览，不会静默覆盖或改写源文件。",
            ...(firstPaths.length > 0
                ? [`2. 可重点核对差异位置：${firstPaths.join("、")}。`]
                : []),
            `${firstPaths.length > 0 ? "3" : "2"}. 请保留原工程备份，或切换到受支持的工程工作区继续编辑。`,
        ];
        return {
            kind: "fidelity_unsupported",
            debugCode: "fidelity_unsupported",
            title: "工程保真度保护已阻断写入",
            summary: `${label} 包含当前 OpenFairyGUI UAM 尚未保真覆盖的数据，已保持零写入以保护原工程。`,
            detail,
            steps,
            actions: {
                canReimport: true,
                canSwitchWorkspace: true,
                canRetryConnect: false,
            },
        };
    }

    return null;
}
