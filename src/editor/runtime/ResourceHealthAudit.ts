import type { EditorResourceSelector } from "../model/EditorCommand";
import { computeSha256Hex } from "../services/BrowserCryptoUtils";

export type ResourceHealthIssueKind = "duplicate" | "unused" | "conflict";

export interface ResourceHealthEntry extends EditorResourceSelector {
    packageName: string;
    resourceKind: string;
    name: string;
    path: string;
    branch: string;
    incomingReferences: number;
}

export interface ResourceHealthIssue {
    id: string;
    kind: ResourceHealthIssueKind;
    label: string;
    detail: string;
    entries: ResourceHealthEntry[];
    repair: "remove" | "rename" | "merge" | null;
}

export interface ResourceHealthReport {
    issues: ResourceHealthIssue[];
    duplicateGroups: number;
    unusedResources: number;
    conflictGroups: number;
    scannedResources: number;
}

interface ResourceRecord extends ResourceHealthEntry {
    sourceBytes: Uint8Array | null;
    exported: boolean;
}

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function sourceBytes(value: unknown): Uint8Array | null {
    if (value instanceof Uint8Array) return value;
    const encoded = record(value);
    if (encoded.encoding !== "base64" || typeof encoded.data !== "string") return null;
    try {
        return Uint8Array.from(atob(encoded.data), (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
}

async function digest(bytes: Uint8Array): Promise<string> {
    return computeSha256Hex(bytes);
}

function issueLabel(kind: ResourceHealthIssueKind, entries: ResourceHealthEntry[]): string {
    if (kind === "unused") return `${entries[0]?.packageName || "Project"}: ${entries.length} unused`;
    const first = entries[0];
    return kind === "duplicate"
        ? `${entries.length} duplicate ${first?.resourceKind || "resource"} files`
        : `${first?.packageName || "Package"}${first?.path || "/"}${first?.name || "resource"}: ${entries.length} conflicts`;
}

export interface ResourceHealthDigestEntry {
    byteLength: number | null;
    sha256?: string | null;
}

export async function auditProjectResources(
    projectValue: unknown,
    countIncomingReferences: (selector: EditorResourceSelector) => number,
    resourceDigests?: ReadonlyMap<string, ResourceHealthDigestEntry>,
): Promise<ResourceHealthReport> {
    const project = record(projectValue);
    const resources: ResourceRecord[] = [];
    for (const packageValue of Array.isArray(project.packages) ? project.packages : []) {
        const pkg = record(packageValue);
        const packageId = String(pkg.id || "");
        const packageName = String(pkg.name || packageId);
        for (const resourceValue of Array.isArray(pkg.resources) ? pkg.resources : []) {
            const resource = record(resourceValue);
            const resourceId = String(resource.id || "");
            if (!packageId || !resourceId) continue;
            const selector = { packageId, resourceId };
            resources.push({
                ...selector,
                packageName,
                resourceKind: String(resource.kind || "resource"),
                name: String(resource.name || resourceId),
                path: String(resource.path || "/"),
                branch: String(resource.branch || ""),
                exported: resource.exported === true,
                incomingReferences: countIncomingReferences(selector),
                sourceBytes: sourceBytes(resource.sourceBytes),
            });
        }
    }

    const issues: ResourceHealthIssue[] = [];
    const conflicts = new Map<string, ResourceRecord[]>();
    for (const resource of resources) {
        const key = [resource.packageId, resource.branch, resource.path, resource.name.toLocaleLowerCase()].join("\0");
        const group = conflicts.get(key) || [];
        group.push(resource);
        conflicts.set(key, group);
    }
    for (const [key, entries] of conflicts) {
        if (entries.length < 2) continue;
        issues.push({
            id: `conflict:${key}`,
            kind: "conflict",
            label: issueLabel("conflict", entries),
            detail: "Rename selected conflicting resources; the first resource keeps its name.",
            entries,
            repair: "rename",
        });
    }

    const unusedByPackage = new Map<string, ResourceRecord[]>();
    for (const resource of resources) {
        if (resource.resourceKind === "component" || resource.exported || resource.incomingReferences > 0) continue;
        const entries = unusedByPackage.get(resource.packageId) || [];
        entries.push(resource);
        unusedByPackage.set(resource.packageId, entries);
    }
    for (const [packageId, entries] of unusedByPackage) {
        issues.push({
            id: `unused:${packageId}`,
            kind: "unused",
            label: issueLabel("unused", entries),
            detail: "Unexported non-component resources with zero incoming references. Removal remains opt-in.",
            entries,
            repair: "remove",
        });
    }

    const duplicateCandidates = new Map<string, ResourceRecord[]>();
    await Promise.all(resources.map(async (resource) => {
        const digestKey = `${resource.packageId}\0${resource.resourceId}`;
        const cached = resourceDigests?.get(digestKey);
        let byteLength = cached?.byteLength ?? null;
        let sha256 = typeof cached?.sha256 === "string" && cached.sha256.length > 0 ? cached.sha256 : null;
        if (!sha256 || !byteLength) {
            const bytes = resource.sourceBytes;
            if (!bytes?.byteLength) return;
            byteLength = bytes.byteLength;
            sha256 = await digest(bytes);
        }
        const key = `${resource.resourceKind}:${byteLength}:${sha256}`;
        const entries = duplicateCandidates.get(key) || [];
        entries.push(resource);
        duplicateCandidates.set(key, entries);
    }));
    for (const [key, entries] of duplicateCandidates) {
        if (entries.length < 2) continue;
        entries.sort((left, right) => (
            right.incomingReferences - left.incomingReferences
            || left.packageName.localeCompare(right.packageName)
            || left.path.localeCompare(right.path)
            || left.name.localeCompare(right.name)
        ));
        const branchCounts = new Map<string, number>();
        for (const entry of entries) {
            branchCounts.set(entry.branch, (branchCounts.get(entry.branch) || 0) + 1);
        }
        const canMergeSameBranch = [...branchCounts.values()].some((count) => count >= 2);
        issues.push({
            id: `duplicate:${key}`,
            kind: "duplicate",
            label: issueLabel("duplicate", entries),
            detail: canMergeSameBranch
                ? "Exact SHA-256 byte duplicates. Select duplicate entries to merge into a kept resource via atomic reference retargeting."
                : "Exact SHA-256 byte duplicates across different branches; cross-branch merge is not supported.",
            entries,
            repair: canMergeSameBranch ? "merge" : null,
        });
    }

    issues.sort((left, right) => left.kind.localeCompare(right.kind) || left.label.localeCompare(right.label));
    return {
        issues,
        duplicateGroups: issues.filter((issue) => issue.kind === "duplicate").length,
        unusedResources: issues.filter((issue) => issue.kind === "unused")
            .reduce((count, issue) => count + issue.entries.length, 0),
        conflictGroups: issues.filter((issue) => issue.kind === "conflict").length,
        scannedResources: resources.length,
    };
}
