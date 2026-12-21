import type {
    EditorCommandOperation,
    EditorHighRiskTransaction,
    EditorResourceSelector,
} from "../model/EditorCommand";
import type { HighRiskTransactionPreparation } from "./AuthoringTransactionTypes";
import {
    cloneJson,
    createAddResourceSnapshot,
    createOpId,
    findPackage,
    findResource,
    missingResource,
    type UamPackageLike,
    type UamProjectLike,
    type UamResourceLike,
} from "./AuthoringTransactionSupport";

export interface InboundResourceReferenceLocation {
    path: string;
    kind: string;
    ownerPackageId: string;
    ownerResourceId?: string;
    ownerNodeId?: string;
    target: EditorResourceSelector;
    samePackageOnly: boolean;
    allowedKinds: readonly string[];
    rawValue: string;
    retargetable: boolean;
    unsupportedReason?: string;
}

export interface InboundResourceReferencesSnapshot {
    target: EditorResourceSelector;
    references: InboundResourceReferenceLocation[];
    uninspectedBitmapFonts: EditorResourceSelector[];
    totalMatched?: number;
    truncated?: boolean;
}

export type CollectInboundReferencesFn = (
    projectValue: unknown,
    selector: EditorResourceSelector,
) => InboundResourceReferencesSnapshot | null;

function readPackageSettingsSnapshot(pkg: UamPackageLike): Record<string, unknown> {
    return cloneJson({
        compressPNG: pkg.compressPNG ?? null,
        jpegQuality: pkg.jpegQuality ?? null,
        publish: pkg.publish ?? null,
    });
}

function readExcludedResourceIds(pkg: UamPackageLike | null | undefined): string[] {
    const publish = pkg?.publish as { excludedResourceIds?: unknown } | null | undefined;
    return Array.isArray(publish?.excludedResourceIds)
        ? publish.excludedResourceIds.map(String)
        : [];
}

function validateReferencesForRetarget(
    from: EditorResourceSelector,
    to: EditorResourceSelector,
    fromResource: UamResourceLike,
    toResource: UamResourceLike,
    inbound: InboundResourceReferencesSnapshot,
    paths?: readonly string[],
): { ok: true; matched: InboundResourceReferenceLocation[] } | Extract<HighRiskTransactionPreparation, { ok: false }> {
    if (inbound.truncated) {
        return {
            ok: false,
            code: "resource_references_truncated",
            message: "Inbound resource reference scan exceeded the query limit; retargeting is blocked to prevent partial rewrites.",
        };
    }
    if (fromResource.kind === "image" && inbound.uninspectedBitmapFonts.length > 0) {
        return {
            ok: false,
            code: "uninspected_bitmap_fonts",
            message: `Cannot retarget image references while ${inbound.uninspectedBitmapFonts.length} same-package bitmap font(s) are not hydrated.`,
        };
    }
    let matched = inbound.references;
    if (paths !== undefined) {
        if (paths.length === 0) {
            return { ok: false, code: "invalid_reference_paths", message: "Reference paths cannot be empty when specified." };
        }
        const byPath = new Map(inbound.references.map((ref) => [ref.path, ref]));
        const selected: InboundResourceReferenceLocation[] = [];
        const seen = new Set<string>();
        for (const path of paths) {
            if (seen.has(path)) continue;
            seen.add(path);
            const found = byPath.get(path);
            if (!found) {
                return {
                    ok: false,
                    code: "missing_reference_paths",
                    message: `Reference path "${path}" is no longer present in the live project.`,
                };
            }
            selected.push(found);
        }
        matched = selected;
    }
    for (const ref of matched) {
        if (!ref.retargetable) {
            return {
                ok: false,
                code: "unsupported_reference_retarget",
                message: ref.unsupportedReason
                    || `Reference "${ref.path}" (${ref.kind}) cannot be retargeted automatically.`,
            };
        }
        if (ref.samePackageOnly && from.packageId !== to.packageId) {
            return {
                ok: false,
                code: "same_package_reference_only",
                message: `Reference "${ref.path}" (${ref.kind}) requires a target resource in package "${from.packageId}".`,
            };
        }
        if (ref.allowedKinds.length > 0 && !ref.allowedKinds.includes(String(toResource.kind || ""))) {
            return {
                ok: false,
                code: "retarget_kind_not_allowed",
                message: `Reference "${ref.path}" does not allow resource kind "${toResource.kind}".`,
            };
        }
    }
    return { ok: true, matched };
}

export function prepareRetargetResourceReferences(
    projectValue: unknown,
    from: EditorResourceSelector,
    to: EditorResourceSelector,
    inboundSnapshot: InboundResourceReferencesSnapshot | null,
    options: { paths?: string[] } = {},
): HighRiskTransactionPreparation {
    const fromResource = findResource(projectValue, from);
    if (!fromResource) return missingResource(from);
    const toResource = findResource(projectValue, to);
    if (!toResource) return missingResource(to);
    if (from.packageId === to.packageId && from.resourceId === to.resourceId) {
        return { ok: false, code: "retarget_same_resource", message: "Choose a different target resource." };
    }
    if (fromResource.kind !== toResource.kind) {
        return {
            ok: false,
            code: "retarget_kind_mismatch",
            message: `Cannot replace "${fromResource.kind}" references with "${toResource.kind}".`,
        };
    }
    if (String(fromResource.branch || "") !== String(toResource.branch || "")) {
        return {
            ok: false,
            code: "retarget_branch_mismatch",
            message: "Cross-branch resource reference retargeting is not supported.",
        };
    }
    if (!inboundSnapshot) {
        return {
            ok: false,
            code: "reference_scanner_unavailable",
            message: "OpenFairyGUI reference scanner is unavailable in the current session.",
        };
    }
    const validation = validateReferencesForRetarget(
        from,
        to,
        fromResource,
        toResource,
        inboundSnapshot,
        options.paths,
    );
    if (validation.ok === false) return validation;
    const matched = validation.matched;
    if (matched.length === 0) {
        return {
            ok: false,
            code: "no_references_to_retarget",
            message: `No inbound references were found for ${fromResource.name || from.resourceId}.`,
        };
    }

    const forwardOp: EditorCommandOperation = {
        opId: createOpId("retarget-resource-references"),
        kind: "retargetResourceReferences",
        from,
        to,
        ...(options.paths ? { paths: matched.map((ref) => ref.path) } : {}),
        expectedReferenceCount: matched.length,
    };

    const inverseOperations: EditorCommandOperation[] = [];
    const excludedOwnerPackagesToRestore = new Set<string>();
    for (const ref of matched) {
        if (ref.kind !== "packageExcludedResource") continue;
        const ownerPkg = findPackage(projectValue, ref.ownerPackageId);
        if (ownerPkg && to.packageId === ref.ownerPackageId && readExcludedResourceIds(ownerPkg).includes(to.resourceId)) {
            excludedOwnerPackagesToRestore.add(ref.ownerPackageId);
        }
    }
    const inversePaths = matched
        .filter((ref) => !(ref.kind === "packageExcludedResource" && excludedOwnerPackagesToRestore.has(ref.ownerPackageId)))
        .map((ref) => ref.path);
    if (inversePaths.length > 0) {
        inverseOperations.push({
            opId: createOpId("retarget-resource-references-undo"),
            kind: "retargetResourceReferences",
            from: to,
            to: from,
            paths: inversePaths,
            expectedReferenceCount: inversePaths.length,
        });
    }
    for (const packageId of excludedOwnerPackagesToRestore) {
        const ownerPkg = findPackage(projectValue, packageId);
        if (!ownerPkg) continue;
        inverseOperations.push({
            opId: createOpId("restore-excluded-resources-undo"),
            kind: "updatePackageSettings",
            selector: { packageId },
            settings: readPackageSettingsSnapshot(ownerPkg),
        });
    }

    const summary = `Replace ${matched.length} reference${matched.length === 1 ? "" : "s"} from ${fromResource.name || from.resourceId} to ${toResource.name || to.resourceId}`;
    if (inverseOperations.length === 1) {
        return {
            ok: true,
            transaction: {
                summary,
                operation: forwardOp,
                inverseOperation: inverseOperations[0],
            },
        };
    }
    return {
        ok: true,
        transaction: {
            summary,
            operation: forwardOp,
            inverseOperation: inverseOperations[0],
            operations: [forwardOp],
            inverseOperations,
        },
    };
}

export function prepareMergeDuplicateResources(
    projectValue: unknown,
    keeper: EditorResourceSelector,
    duplicates: EditorResourceSelector[],
    collectReferences: CollectInboundReferencesFn,
): HighRiskTransactionPreparation {
    const keeperResource = findResource(projectValue, keeper);
    if (!keeperResource) return missingResource(keeper);
    const keeperKey = `${keeper.packageId}\0${keeper.resourceId}`;
    const seen = new Set<string>([keeperKey]);
    const uniqueDuplicates: Array<{ selector: EditorResourceSelector; resource: UamResourceLike }> = [];
    for (const duplicate of duplicates) {
        const key = `${duplicate.packageId}\0${duplicate.resourceId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const resource = findResource(projectValue, duplicate);
        if (!resource) return missingResource(duplicate);
        if (resource.kind !== keeperResource.kind) {
            return {
                ok: false,
                code: "duplicate_merge_kind_mismatch",
                message: `Cannot merge "${resource.kind}" into "${keeperResource.kind}".`,
            };
        }
        if (String(resource.branch || "") !== String(keeperResource.branch || "")) {
            return {
                ok: false,
                code: "duplicate_merge_branch_mismatch",
                message: "Cannot merge duplicate resources across different branches.",
            };
        }
        uniqueDuplicates.push({ selector: duplicate, resource });
    }
    if (uniqueDuplicates.length === 0) {
        return {
            ok: false,
            code: "duplicate_merge_empty",
            message: "Select at least one duplicate resource other than the kept resource.",
        };
    }

    const project = (projectValue || {}) as UamProjectLike;
    const packageResourceIds = new Map<string, string[]>();
    const virtualExcludedIds = new Map<string, Set<string>>();
    const originalPackageSettings = new Map<string, Record<string, unknown>>();
    for (const pkg of project.packages || []) {
        if (!pkg.id) continue;
        packageResourceIds.set(pkg.id, (pkg.resources || []).map((item) => String(item.id || "")));
        virtualExcludedIds.set(pkg.id, new Set(readExcludedResourceIds(pkg)));
        originalPackageSettings.set(pkg.id, readPackageSettingsSnapshot(pkg));
    }

    const forwardOperations: EditorCommandOperation[] = [];
    const inverseChunks: EditorCommandOperation[][] = [];
    const packagesNeedingExcludedRestore = new Set<string>();
    let totalRetargeted = 0;

    for (const { selector, resource } of uniqueDuplicates) {
        const inbound = collectReferences(projectValue, selector);
        if (!inbound) {
            return {
                ok: false,
                code: "reference_scanner_unavailable",
                message: "OpenFairyGUI reference scanner is unavailable in the current session.",
            };
        }
        const validation = validateReferencesForRetarget(
            selector,
            keeper,
            resource,
            keeperResource,
            inbound,
        );
        if (validation.ok === false) return validation;
        const matched = validation.matched;
        const chunkInverse: EditorCommandOperation[] = [];

        if (matched.length > 0) {
            totalRetargeted += matched.length;
            forwardOperations.push({
                opId: createOpId("merge-duplicate-retarget"),
                kind: "retargetResourceReferences",
                from: selector,
                to: keeper,
                expectedReferenceCount: matched.length,
            });
        }

        const ids = packageResourceIds.get(selector.packageId) || [];
        const atIndex = ids.indexOf(selector.resourceId);
        if (atIndex < 0) return missingResource(selector);
        ids.splice(atIndex, 1);

        const snapshot = createAddResourceSnapshot(resource);
        if (resource.kind === "component") {
            forwardOperations.push({
                opId: createOpId("merge-duplicate-remove-component"),
                kind: "removeComponent",
                selector: { packageId: selector.packageId, componentResourceId: selector.resourceId },
            });
            chunkInverse.push({
                opId: createOpId("merge-duplicate-restore-component"),
                kind: "addComponent",
                selector: { packageId: selector.packageId },
                component: snapshot,
                atIndex,
            });
        } else {
            forwardOperations.push({
                opId: createOpId("merge-duplicate-remove-resource"),
                kind: "removeResource",
                selector,
            });
            chunkInverse.push({
                opId: createOpId("merge-duplicate-restore-resource"),
                kind: "addResource",
                selector: { packageId: selector.packageId },
                resource: snapshot,
                atIndex,
            });
        }

        if (matched.length > 0) {
            const excludedCollisionPackages = new Set<string>();
            for (const ref of matched) {
                if (ref.kind !== "packageExcludedResource") continue;
                const excludedSet = virtualExcludedIds.get(ref.ownerPackageId);
                if (excludedSet) {
                    if (keeper.packageId === ref.ownerPackageId && excludedSet.has(keeper.resourceId)) {
                        excludedCollisionPackages.add(ref.ownerPackageId);
                        packagesNeedingExcludedRestore.add(ref.ownerPackageId);
                    }
                    excludedSet.delete(selector.resourceId);
                    if (keeper.packageId === ref.ownerPackageId) excludedSet.add(keeper.resourceId);
                }
            }
            const inversePaths = matched
                .filter((ref) => !(ref.kind === "packageExcludedResource" && excludedCollisionPackages.has(ref.ownerPackageId)))
                .map((ref) => ref.path);
            if (inversePaths.length > 0) {
                chunkInverse.push({
                    opId: createOpId("merge-duplicate-retarget-undo"),
                    kind: "retargetResourceReferences",
                    from: keeper,
                    to: selector,
                    paths: inversePaths,
                    expectedReferenceCount: inversePaths.length,
                });
            }
        }

        inverseChunks.push(chunkInverse);
    }

    const inverseOperations = inverseChunks.reverse().flat();
    for (const packageId of packagesNeedingExcludedRestore) {
        const settings = originalPackageSettings.get(packageId);
        if (!settings) continue;
        inverseOperations.push({
            opId: createOpId("merge-duplicate-restore-excluded-undo"),
            kind: "updatePackageSettings",
            selector: { packageId },
            settings: cloneJson(settings),
        });
    }

    return {
        ok: true,
        transaction: {
            summary: `Merge ${uniqueDuplicates.length} duplicate resource${uniqueDuplicates.length === 1 ? "" : "s"} into ${keeperResource.name || keeper.resourceId} (${totalRetargeted} reference${totalRetargeted === 1 ? "" : "s"} retargeted)`,
            operation: forwardOperations[0] as EditorHighRiskTransaction["operation"],
            inverseOperation: inverseOperations[0],
            operations: forwardOperations,
            inverseOperations,
        },
    };
}
