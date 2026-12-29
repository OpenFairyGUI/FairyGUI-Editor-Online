import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MemoryBrowserStorage } from "../browser-storage-fixture.mjs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import { resolveAuthoringProjectPath, resolveOpenFairyGuiModuleRoot } from "../project-boundary.mjs";

const moduleRoot = resolveOpenFairyGuiModuleRoot(process.argv[2]);
const projectPath = resolveAuthoringProjectPath(process.argv[3]);
const packageVersion = JSON.parse(readFileSync(path.join(moduleRoot, "core/package.json"), "utf8")).version;
assert.equal(packageVersion, "0.17.0", "Resource batch verification requires OpenFairyGUI 0.17.0.");
const editorUiSource = [
    readFileSync("src/editor/EditorShell.ts", "utf8"),
    readFileSync("src/editor/modules/ProjectExplorerModule.ts", "utf8"),
    readFileSync("src/editor/ui/ProjectTreeInteractionController.ts", "utf8"),
    readFileSync("src/editor/ui/ResourceAuthoringController.ts", "utf8"),
].join("\n");
for (const sourceContract of [
    "prepareDuplicateResources(",
    "prepareRemoveResources(",
    "const tree = itemObject.parent as fgui.GTree;",
    "this.handleLibraryItemClick(data, tree)",
    "list.selectionMode = fgui.ListSelectionMode.Multiple",
    "_lastSelectedIndex = -1",
    "this.selectedLibraryResourceSelectors = [];",
]) {
    assert(editorUiSource.includes(sourceContract), `Editor UI must wire ${sourceContract}`);
}

const importFile = (filePath) => import(pathToFileURL(filePath).href);
const [core, uam, projectIo, backend, transactions, saveTargets] = await Promise.all([
    importFile(path.join(moduleRoot, "core/dist/index.js")),
    importFile(path.join(moduleRoot, "core/dist/uam/index.js")),
    importFile(path.join(moduleRoot, "core/dist/project-io.js")),
    importFile(path.join(moduleRoot, "backend/dist/index.mjs")),
    importTypeScriptModule("src/editor/commands/ResourceTransactions.ts"),
    importTypeScriptModule("src/editor/services/BrowserSaveTargetVerifier.ts"),
]);

const storage = new MemoryBrowserStorage();
storage.importDirectory(path.dirname(projectPath));
const fileSystem = backend.createBackendStorageFileSystem(storage);
const readProject = async () => {
    const document = await new projectIo.ProjectReader(fileSystem).read(path.basename(projectPath), {
        includeBinaryData: true,
        hydrateResourceBytes: true,
    });
    return core.liftDocumentToUamProject(document);
};
const baseline = await readProject();
const packageTemplate = baseline.packages.find((pkg) => {
    const kinds = new Set(pkg.resources.map((resource) => resource.kind));
    return ["component", "image", "sound", "font", "movieClip"].every((kind) => kinds.has(kind));
});
assert(packageTemplate, "The authoring project must contain one package with the five native resource kinds.");

const cloneResource = (resource, { id, name, path: resourcePath = "/imported/resource-batch/" }) => {
    const clone = structuredClone(resource);
    delete clone.sourcePath;
    clone.id = id;
    clone.name = name;
    clone.path = resourcePath;
    clone.branch = resource.branch || "";
    clone.branchItemIds = [];
    const fileName = String(resource.fileName || resource.file || "");
    const extensionIndex = fileName.lastIndexOf(".");
    const extension = extensionIndex > 0 ? fileName.slice(extensionIndex) : "";
    if (resource.fileName !== undefined) clone.fileName = `${name}${extension}`;
    if (resource.file !== undefined) clone.file = `${name}${extension}`;
    return clone;
};

const requireResource = (pkg, kind) => {
    const resource = pkg.resources.find((candidate) => candidate.kind === kind);
    assert(resource, `Missing ${kind} fixture resource.`);
    return resource;
};

const findComponentReferenceFixture = (pkg) => {
    for (const resource of pkg.resources) {
        const node = resource.kind === "component"
            ? resource.component?.displayList?.find((candidate) => candidate.kind === "component")
            : null;
        if (!node?.resource?.resourceId) continue;
        const target = pkg.resources.find((candidate) => (
            candidate.kind === "component" && candidate.id === node.resource.resourceId
        ));
        if (target) return { owner: resource, node, target };
    }
    assert.fail("Missing component-owner fixture resource.");
};

const createMiscResource = () => ({
    kind: "misc",
    id: "batch_misc",
    name: "BatchMisc",
    path: "/imported/resource-batch/",
    exported: false,
    favorite: false,
    branch: "",
    branchItemIds: [],
    file: "BatchMisc.bin",
    metadata: null,
    sourceBytes: new Uint8Array([0x46, 0x47, 0x55, 0x49]),
});

const createMixedFixture = () => {
    const project = structuredClone(baseline);
    const pkg = project.packages.find((candidate) => candidate.id === packageTemplate.id);
    assert(pkg);
    const relationFixture = findComponentReferenceFixture(pkg);
    const image = cloneResource(requireResource(pkg, "image"), { id: "batch_image", name: "BatchImage" });
    const sound = cloneResource(requireResource(pkg, "sound"), { id: "batch_sound", name: "BatchSound" });
    const font = cloneResource(requireResource(pkg, "font"), { id: "batch_font", name: "BatchFont" });
    font.font = { ...(font.font || {}), textureId: image.id };
    const movieClip = cloneResource(requireResource(pkg, "movieClip"), {
        id: "batch_movie_clip",
        name: "BatchMovieClip",
    });
    const misc = createMiscResource();
    const target = cloneResource(relationFixture.target, {
        id: "batch_target_component",
        name: "BatchTargetComponent",
    });
    const owner = cloneResource(relationFixture.owner, {
        id: "batch_owner_component",
        name: "BatchOwnerComponent",
    });
    const ownerNode = structuredClone(relationFixture.node);
    ownerNode.id = "batch_owner_node";
    ownerNode.name = "batch_owner_node";
    ownerNode.resource = { packageId: "", resourceId: target.id };
    owner.component.controllers = [];
    owner.component.transitions = [];
    owner.component.displayList = [ownerNode];
    const selectedResources = [image, sound, font, movieClip, misc, target, owner];
    pkg.resources.push(...selectedResources);
    return {
        project,
        packageId: pkg.id,
        selectedResources,
        selectors: selectedResources.map((resource) => ({ packageId: pkg.id, resourceId: resource.id })),
    };
};

const transactionOperations = (transaction) => transaction.operations || [transaction.operation];
const transactionInverseOperations = (transaction) => transaction.inverseOperations || [transaction.inverseOperation];
const findPackage = (project, packageId) => project.packages.find((pkg) => pkg.id === packageId);
const findResource = (project, packageId, resourceId) => (
    findPackage(project, packageId)?.resources.find((resource) => resource.id === resourceId)
);
const canonicalResource = (resource) => {
    const value = structuredClone(resource);
    delete value.sourcePath;
    return value;
};
const canonicalResources = (project, packageId, resourceIds) => resourceIds
    .map((resourceId) => canonicalResource(findResource(project, packageId, resourceId)))
    .sort((left, right) => left.id.localeCompare(right.id));

const mixed = createMixedFixture();
const mixedBefore = structuredClone(mixed.project);
const duplicatePreparation = transactions.prepareDuplicateResources(mixed.project, mixed.selectors);
assert.equal(duplicatePreparation.ok, true, JSON.stringify(duplicatePreparation));
assert.deepEqual(mixed.project, mixedBefore, "Duplicate planning must not mutate the source project.");
const duplicateOperations = transactionOperations(duplicatePreparation.transaction);
assert.equal(duplicateOperations.length, mixed.selectors.length);
assert.equal(duplicateOperations.filter((operation) => operation.kind === "addComponent").length, 2);
assert.equal(duplicateOperations.filter((operation) => operation.kind === "addResource").length, 5);
assert.deepEqual(
    [...new Set(duplicateOperations.map((operation) => (
        operation.kind === "addComponent" ? operation.component.kind : operation.resource.kind
    )))].sort(),
    ["component", "font", "image", "misc", "movieClip", "sound"],
);
for (const [index, operation] of duplicateOperations.entries()) {
    const copy = operation.kind === "addComponent" ? operation.component : operation.resource;
    const source = mixed.selectedResources[index];
    assert.equal(copy.path, source.path, `${source.kind} duplicate must preserve its Library path.`);
    assert.equal(copy.branch || "", source.branch || "", `${source.kind} duplicate must preserve its branch.`);
}
const duplicated = uam.applyUamTransaction(mixed.project, duplicateOperations);
assert.deepEqual(mixed.project, mixedBefore, "OpenFairyGUI transaction apply must keep the source project immutable.");
const duplicateIds = duplicateOperations.map((operation) => (
    operation.kind === "addComponent" ? operation.component.id : operation.resource.id
));
for (const resourceId of duplicateIds) assert(findResource(duplicated, mixed.packageId, resourceId));
const duplicateRestored = uam.applyUamTransaction(
    duplicated,
    transactionInverseOperations(duplicatePreparation.transaction),
);
for (const resourceId of duplicateIds) assert.equal(findResource(duplicateRestored, mixed.packageId, resourceId), undefined);
assert.equal(findPackage(duplicateRestored, mixed.packageId).resources.length, findPackage(mixed.project, mixed.packageId).resources.length);

const removeBefore = structuredClone(mixed.project);
const removePreparation = transactions.prepareRemoveResources(mixed.project, mixed.selectors);
assert.equal(removePreparation.ok, true, JSON.stringify(removePreparation));
assert.deepEqual(mixed.project, removeBefore, "Delete planning must not mutate the source project.");
const removeOperations = transactionOperations(removePreparation.transaction);
assert.equal(removeOperations.length, mixed.selectors.length);
assert.deepEqual(removeOperations.slice(0, 2).map((operation) => operation.kind), ["removeComponent", "removeComponent"]);
assert(
    removeOperations.findIndex((operation) => operation.selector.resourceId === "batch_font")
        < removeOperations.findIndex((operation) => operation.selector.resourceId === "batch_image"),
    "Font deletion must precede its selected texture deletion.",
);
const removed = uam.applyUamTransaction(mixed.project, removeOperations);
for (const selector of mixed.selectors) assert.equal(findResource(removed, selector.packageId, selector.resourceId), undefined);
const restored = uam.applyUamTransaction(removed, transactionInverseOperations(removePreparation.transaction));
const normalizedMixed = uam.applyUamTransaction(mixed.project, []);
const inverseOperations = transactionInverseOperations(removePreparation.transaction);
const inverseSaveTarget = saveTargets.createTransactionSaveTarget(restored, inverseOperations);
assert(inverseSaveTarget, "Mixed inverse must create a SaveTarget.");
assert.equal(saveTargets.verifySaveTarget(restored, inverseSaveTarget).ok, true);
const wrongOrder = structuredClone(restored);
const wrongOrderPackage = findPackage(wrongOrder, mixed.packageId);
const movedIndex = wrongOrderPackage.resources.findIndex((resource) => resource.id === mixed.selectors[0].resourceId);
const [movedResource] = wrongOrderPackage.resources.splice(movedIndex, 1);
wrongOrderPackage.resources.unshift(movedResource);
assert.equal(
    saveTargets.verifySaveTarget(wrongOrder, inverseSaveTarget).ok,
    false,
    "SaveTarget must reject a reloaded package with the wrong resource order.",
);
const corruptComponent = structuredClone(restored);
findResource(corruptComponent, mixed.packageId, "batch_owner_component").component.displayList[0].name = "corrupt";
assert.equal(
    saveTargets.verifySaveTarget(corruptComponent, inverseSaveTarget).ok,
    false,
    "SaveTarget must reject a reloaded component whose body was corrupted.",
);
assert.deepEqual(
    findPackage(restored, mixed.packageId).resources.map((resource) => resource.id),
    findPackage(normalizedMixed, mixed.packageId).resources.map((resource) => resource.id),
    "Inverse must restore the exact package resource order.",
);
assert.deepEqual(
    canonicalResources(restored, mixed.packageId, mixed.selectors.map((selector) => selector.resourceId)),
    canonicalResources(normalizedMixed, mixed.packageId, mixed.selectors.map((selector) => selector.resourceId)),
    "Inverse must restore every selected component and asset snapshot.",
);

const runtime = new backend.BackendRuntime();
const opened = runtime.openProjectSession({
    project: structuredClone(mixed.project),
    storage: {
        fileSystem,
        fairyPath: path.basename(projectPath),
        canonicalProjectPath: "opfs://resource-batch",
        canonicalPathKey: "opfs://resource-batch",
    },
});
assert.equal(opened.ok, true, JSON.stringify(opened));
const applied = await runtime.applyTransaction({
    sessionId: opened.data.sessionId,
    expectedRevision: opened.data.revision,
    operations: removeOperations,
});
assert.equal(applied.ok, true, JSON.stringify(applied));
assert.equal(applied.data.revision, opened.data.revision + 1, "A mixed batch must create one session revision.");
const saved = await runtime.saveSession({
    sessionId: opened.data.sessionId,
    expectedRevision: applied.data.revision,
});
assert.equal(saved.ok, true, JSON.stringify(saved));
const removalReloaded = await readProject();
for (const selector of mixed.selectors) {
    assert.equal(findResource(removalReloaded, selector.packageId, selector.resourceId), undefined);
}
const undone = await runtime.applyTransaction({
    sessionId: opened.data.sessionId,
    expectedRevision: saved.data.revision,
    operations: transactionInverseOperations(removePreparation.transaction),
});
assert.equal(undone.ok, true, JSON.stringify(undone));
assert.equal(undone.data.revision, saved.data.revision + 1, "A mixed inverse must create one session revision.");
const undoSaved = await runtime.saveSession({
    sessionId: opened.data.sessionId,
    expectedRevision: undone.data.revision,
});
assert.equal(undoSaved.ok, true, JSON.stringify(undoSaved));
const undoReloaded = await readProject();
assert.equal(
    saveTargets.verifySaveTarget(undoReloaded, inverseSaveTarget).ok,
    true,
    "SaveTarget must accept the exact batch inverse after Save/ProjectReader reload.",
);
assert.deepEqual(
    findPackage(undoReloaded, mixed.packageId).resources.map((resource) => resource.id),
    findPackage(normalizedMixed, mixed.packageId).resources.map((resource) => resource.id),
    "Save/reload must preserve the exact restored package resource order.",
);
for (const source of mixed.selectedResources) {
    const reloaded = findResource(undoReloaded, mixed.packageId, source.id);
    assert(reloaded, `Save/reload must restore ${source.kind} ${source.id}.`);
    assert.equal(reloaded.kind, source.kind);
    assert.equal(reloaded.path, source.path);
    assert.equal(reloaded.branch || "", source.branch || "");
    if (source.kind !== "component") assert.deepEqual(reloaded.sourceBytes, source.sourceBytes);
}
assert.equal(
    findResource(undoReloaded, mixed.packageId, "batch_owner_component")
        .component.displayList[0].resource.resourceId,
    "batch_target_component",
    "Save/reload must preserve the selected component owner-to-target dependency.",
);

const createFontTextureFixture = () => {
    const project = structuredClone(baseline);
    const pkg = project.packages.find((candidate) => candidate.id === packageTemplate.id);
    assert(pkg);
    const texture = cloneResource(requireResource(pkg, "image"), { id: "batch_shared_texture", name: "BatchSharedTexture" });
    const fontA = cloneResource(requireResource(pkg, "font"), { id: "batch_font_a", name: "BatchFontA" });
    const fontB = cloneResource(requireResource(pkg, "font"), { id: "batch_font_b", name: "BatchFontB" });
    fontA.font = { ...(fontA.font || {}), textureId: texture.id };
    fontB.font = { ...(fontB.font || {}), textureId: texture.id };
    pkg.resources.push(texture, fontA, fontB);
    return { project, packageId: pkg.id, texture, fonts: [fontA, fontB] };
};

const fontTexture = createFontTextureFixture();
const fontTextureBefore = structuredClone(fontTexture.project);
const fontTexturePreparation = transactions.prepareRemoveResources(
    fontTexture.project,
    fontTexture.fonts.map((font) => ({ packageId: fontTexture.packageId, resourceId: font.id })),
);
assert.equal(fontTexturePreparation.ok, true, JSON.stringify(fontTexturePreparation));
assert.deepEqual(fontTexture.project, fontTextureBefore);
const fontTextureOperations = transactionOperations(fontTexturePreparation.transaction);
assert.equal(
    fontTextureOperations.filter((operation) => operation.selector.resourceId === fontTexture.texture.id).length,
    1,
    "Two selected fonts sharing one texture must schedule that texture exactly once.",
);
const fontsRemoved = uam.applyUamTransaction(fontTexture.project, fontTextureOperations);
for (const resource of [fontTexture.texture, ...fontTexture.fonts]) {
    assert.equal(findResource(fontsRemoved, fontTexture.packageId, resource.id), undefined);
}
const fontsRestored = uam.applyUamTransaction(
    fontsRemoved,
    transactionInverseOperations(fontTexturePreparation.transaction),
);
const normalizedFontTexture = uam.applyUamTransaction(fontTexture.project, []);
assert.deepEqual(
    canonicalResources(fontsRestored, fontTexture.packageId, [fontTexture.texture.id, ...fontTexture.fonts.map((font) => font.id)]),
    canonicalResources(normalizedFontTexture, fontTexture.packageId, [fontTexture.texture.id, ...fontTexture.fonts.map((font) => font.id)]),
);

const blocked = createMixedFixture();
const blockedPackage = findPackage(blocked.project, blocked.packageId);
const relationFixture = findComponentReferenceFixture(blockedPackage);
const externalOwner = cloneResource(relationFixture.owner, {
    id: "batch_external_owner",
    name: "BatchExternalOwner",
});
const externalNode = structuredClone(relationFixture.node);
externalNode.id = "batch_external_node";
externalNode.name = "batch_external_node";
externalNode.resource = { packageId: "", resourceId: "batch_target_component" };
externalOwner.component.controllers = [];
externalOwner.component.transitions = [];
externalOwner.component.displayList = [externalNode];
blockedPackage.resources.push(externalOwner);
const blockedBefore = structuredClone(blocked.project);
const blockedPreparation = transactions.prepareRemoveResources(blocked.project, blocked.selectors);
assert.equal(blockedPreparation.ok, false);
assert.equal(blockedPreparation.code, "resource_in_use");
assert.equal("transaction" in blockedPreparation, false, "A blocked batch must not expose a partial transaction.");
assert.deepEqual(blocked.project, blockedBefore, "A blocked batch must not mutate the source project.");

const unavailable = createMixedFixture();
delete findResource(unavailable.project, unavailable.packageId, "batch_sound").sourceBytes;
const unavailableBefore = structuredClone(unavailable.project);
const unavailablePreparation = transactions.prepareRemoveResources(unavailable.project, unavailable.selectors);
assert.equal(unavailablePreparation.ok, false);
assert.equal(unavailablePreparation.code, "unavailable_resource_source_bytes");
assert.equal("transaction" in unavailablePreparation, false);
assert.deepEqual(unavailable.project, unavailableBefore);

// #80: queryResourceReferences, duplicate merge with exact positional Undo + excludedResourceIds collision, and fail-closed guards
const mergeStorage = new MemoryBrowserStorage();
mergeStorage.importDirectory(path.dirname(projectPath));
const mergeFs = backend.createBackendStorageFileSystem(mergeStorage);
const readMergeProject = async () => core.liftDocumentToUamProject(
    await new projectIo.ProjectReader(mergeFs).read(path.basename(projectPath), {
        includeBinaryData: true,
        hydrateResourceBytes: true,
    }),
);
const mergeProject = await readMergeProject();
const mergePkg = mergeProject.packages.find((pkg) => pkg.id === packageTemplate.id);
assert(mergePkg, "Expected package template in merge fixture.");
const sampleImage = mergePkg.resources.find((resource) => (
    resource.kind === "image"
    && resource.sourceBytes instanceof Uint8Array
    && !resource.branch
));
const sampleComponent = mergePkg.resources.find((resource) => resource.kind === "component" && resource.component);
assert(sampleImage && sampleComponent, "Expected hydrated image and component for #80 verification.");
const keeperImg = cloneResource(sampleImage, {
    id: "p3_keeper_img",
    name: "p3_keeper_img",
    fileName: "p3_keeper_img.png",
    path: "/p3-merge/",
});
delete keeperImg.sourcePath;
const dupImg = cloneResource(sampleImage, {
    id: "p3_dup_img",
    name: "p3_dup_img",
    fileName: "p3_dup_img.png",
    path: "/p3-merge/",
});
delete dupImg.sourcePath;
const holderComp = cloneResource(sampleComponent, {
    id: "p3_holder_comp",
    name: "P3HolderComp",
    fileName: "P3HolderComp.xml",
    path: "/p3-merge/",
});
delete holderComp.sourcePath;
holderComp.component.controllers = [];
holderComp.component.transitions = [];
holderComp.component.displayList = [
    {
        kind: "image",
        id: "n_keep_pre",
        name: "n_keep_pre",
        resource: { packageId: "", resourceId: keeperImg.id },
        position: { x: 0, y: 0 },
        size: { width: 16, height: 16 },
        visible: true,
        touchable: true,
        grayed: false,
        alpha: 1,
        rotation: 0,
        relations: [],
        gears: [],
    },
    {
        kind: "image",
        id: "n_dup_ref",
        name: "n_dup_ref",
        resource: { packageId: "", resourceId: dupImg.id },
        position: { x: 24, y: 0 },
        size: { width: 16, height: 16 },
        visible: true,
        touchable: true,
        grayed: false,
        alpha: 1,
        rotation: 0,
        relations: [],
        gears: [],
    },
    {
        kind: "loader",
        id: "n_dup_loader",
        name: "n_dup_loader",
        url: `ui://${mergePkg.id}${dupImg.id}`,
        position: { x: 48, y: 0 },
        size: { width: 16, height: 16 },
        visible: true,
        touchable: true,
        grayed: false,
        alpha: 1,
        rotation: 0,
        relations: [],
        gears: [],
    },
];
mergePkg.resources.push(keeperImg, dupImg, holderComp);
mergePkg.publish = {
    ...(mergePkg.publish || {}),
    excludedResourceIds: [
        ...(Array.isArray(mergePkg.publish?.excludedResourceIds) ? mergePkg.publish.excludedResourceIds : []),
        keeperImg.id,
        dupImg.id,
    ],
};
const mergeRuntime = new backend.BackendRuntime();
const mergeOpened = mergeRuntime.openProjectSession({
    project: structuredClone(mergeProject),
    storage: {
        fileSystem: mergeFs,
        fairyPath: path.basename(projectPath),
        canonicalProjectPath: "opfs://p3-merge-verify",
        canonicalPathKey: "opfs://p3-merge-verify",
    },
});
assert.equal(mergeOpened.ok, true, JSON.stringify(mergeOpened));
const queriedDupRefs = mergeRuntime.queryResourceReferences({
    sessionId: mergeOpened.data.sessionId,
    selector: { packageId: mergePkg.id, resourceId: dupImg.id },
    limit: 500,
});
assert.equal(queriedDupRefs.ok, true, JSON.stringify(queriedDupRefs));
assert.equal(queriedDupRefs.data.totalMatched, 3, "Expected image node + loader url + excludedResourceIds refs.");

// Subset retarget via prepareRetargetResourceReferences (only the loader url path)
const loaderRef = queriedDupRefs.data.references.find((ref) => ref.ownerNodeId === "n_dup_loader");
assert(loaderRef, "Expected canonical path for n_dup_loader.");
const subsetPrep = transactions.prepareRetargetResourceReferences(
    mergeProject,
    { packageId: mergePkg.id, resourceId: dupImg.id },
    { packageId: mergePkg.id, resourceId: keeperImg.id },
    queriedDupRefs.data,
    { paths: [loaderRef.path] },
);
assert.equal(subsetPrep.ok, true, JSON.stringify(subsetPrep));
const subsetApplied = uam.applyUamTransaction(mergeProject, transactionOperations(subsetPrep.transaction));
const subsetComp = findResource(subsetApplied, mergePkg.id, holderComp.id).component;
assert.equal(subsetComp.displayList.find((n) => n.id === "n_dup_loader").url, `ui://${mergePkg.id}${keeperImg.id}`);
assert.equal(subsetComp.displayList.find((n) => n.id === "n_dup_ref").resource.resourceId, dupImg.id);
const subsetUndone = uam.applyUamTransaction(subsetApplied, transactionInverseOperations(subsetPrep.transaction));
assert.equal(
    findResource(subsetUndone, mergePkg.id, holderComp.id).component.displayList.find((n) => n.id === "n_dup_loader").url,
    `ui://${mergePkg.id}${dupImg.id}`,
);

// Full atomic duplicate merge + Save/Reload + BrowserSaveTargetVerifier + exact positional Undo
const mergePrep = transactions.prepareMergeDuplicateResources(
    mergeProject,
    { packageId: mergePkg.id, resourceId: keeperImg.id },
    [{ packageId: mergePkg.id, resourceId: dupImg.id }],
    (proj, sel) => uam.collectInboundResourceReferences(proj, sel),
);
assert.equal(mergePrep.ok, true, JSON.stringify(mergePrep));
const mergeOps = transactionOperations(mergePrep.transaction);
const mergeInvOps = transactionInverseOperations(mergePrep.transaction);
const mergeProjected = uam.applyUamTransaction(mergeProject, mergeOps);
const mergeSaveTarget = saveTargets.createTransactionSaveTarget(mergeProjected, mergeOps);
assert(mergeSaveTarget, "Expected save target for duplicate merge batch.");
const mergeApplied = await mergeRuntime.applyTransaction({
    sessionId: mergeOpened.data.sessionId,
    expectedRevision: mergeOpened.data.revision,
    operations: mergeOps,
});
assert.equal(mergeApplied.ok, true, JSON.stringify(mergeApplied));
const mergeSaved = await mergeRuntime.saveSession({
    sessionId: mergeOpened.data.sessionId,
    expectedRevision: mergeApplied.data.revision,
});
assert.equal(mergeSaved.ok, true, JSON.stringify(mergeSaved));
const reloadedMerged = await readMergeProject();
const mergeTargetCheck = saveTargets.verifySaveTarget(reloadedMerged, mergeSaveTarget);
assert.equal(mergeTargetCheck.ok, true, mergeTargetCheck.message);
assert.equal(findResource(reloadedMerged, mergePkg.id, dupImg.id), undefined);
const mergedComp = findResource(reloadedMerged, mergePkg.id, holderComp.id).component;
assert.equal(mergedComp.displayList.find((n) => n.id === "n_keep_pre").resource.resourceId, keeperImg.id);
assert.equal(mergedComp.displayList.find((n) => n.id === "n_dup_ref").resource.resourceId, keeperImg.id);
assert.equal(mergedComp.displayList.find((n) => n.id === "n_dup_loader").url, `ui://${mergePkg.id}${keeperImg.id}`);
const mergedExcluded = findPackage(reloadedMerged, mergePkg.id).publish.excludedResourceIds;
assert(mergedExcluded.includes(keeperImg.id) && !mergedExcluded.includes(dupImg.id));

const mergeUndone = await mergeRuntime.applyTransaction({
    sessionId: mergeOpened.data.sessionId,
    expectedRevision: mergeSaved.data.revision,
    operations: mergeInvOps,
});
assert.equal(mergeUndone.ok, true, JSON.stringify(mergeUndone));
const mergeUndoSaved = await mergeRuntime.saveSession({
    sessionId: mergeOpened.data.sessionId,
    expectedRevision: mergeUndone.data.revision,
});
assert.equal(mergeUndoSaved.ok, true, JSON.stringify(mergeUndoSaved));
const reloadedUndone = await readMergeProject();
assert(findResource(reloadedUndone, mergePkg.id, dupImg.id), "Undo must restore merged duplicate resource.");
const undoneComp = findResource(reloadedUndone, mergePkg.id, holderComp.id).component;
assert.equal(undoneComp.displayList.find((n) => n.id === "n_keep_pre").resource.resourceId, keeperImg.id, "Pre-existing keeper ref must remain intact after Undo.");
assert.equal(undoneComp.displayList.find((n) => n.id === "n_dup_ref").resource.resourceId, dupImg.id, "Original duplicate ref must be restored.");
assert.equal(undoneComp.displayList.find((n) => n.id === "n_dup_loader").url, `ui://${mergePkg.id}${dupImg.id}`);
const undoneExcluded = findPackage(reloadedUndone, mergePkg.id).publish.excludedResourceIds;
assert(undoneExcluded.includes(keeperImg.id) && undoneExcluded.includes(dupImg.id), "Both keeper and duplicate must be preserved in excludedResourceIds after Undo.");

// 0.16.0 (#222): same-package text .fnt bitmap font glyph img= reference is now retargetable,
// while unhydrated bitmap fonts still fail closed.
const fntTextProject = structuredClone(mergeProject);
const fntTextPkg = findPackage(fntTextProject, mergePkg.id);
fntTextPkg.resources.push({
    kind: "font",
    id: "p3_glyph_font",
    name: "p3_glyph_font.fnt",
    fileName: "p3_glyph_font.fnt",
    path: "/p3-merge/",
    exported: false,
    favorite: false,
    branch: "",
    branchItemIds: [],
    metadata: {},
    sourceBytes: new TextEncoder().encode(`info creator=UIBuilder size=16\ncommon xadvance=16\nchar id=48 img=${dupImg.id} xoffset=0 yoffset=0 xadvance=16\n`),
});
const fntTextPrep = transactions.prepareMergeDuplicateResources(
    fntTextProject,
    { packageId: mergePkg.id, resourceId: keeperImg.id },
    [{ packageId: mergePkg.id, resourceId: dupImg.id }],
    (proj, sel) => uam.collectInboundResourceReferences(proj, sel),
);
assert.equal(fntTextPrep.ok, true, "0.16.0 must allow merging duplicates referenced by same-package text .fnt glyphs.");

const fntUnhydratedProject = structuredClone(fntTextProject);
const fntUnhydratedPkg = findPackage(fntUnhydratedProject, mergePkg.id);
delete fntUnhydratedPkg.resources.find((r) => r.id === "p3_glyph_font").sourceBytes;
const fntBlockedPrep = transactions.prepareMergeDuplicateResources(
    fntUnhydratedProject,
    { packageId: mergePkg.id, resourceId: keeperImg.id },
    [{ packageId: mergePkg.id, resourceId: dupImg.id }],
    (proj, sel) => uam.collectInboundResourceReferences(proj, sel),
);
assert.equal(fntBlockedPrep.ok, false);
assert.equal(fntBlockedPrep.code, "uninspected_bitmap_fonts");

console.log(JSON.stringify({
    ok: true,
    packageVersion,
    packageId: mixed.packageId,
    duplicate: {
        resources: mixed.selectors.length,
        operations: duplicateOperations.length,
        inverseOperations: transactionInverseOperations(duplicatePreparation.transaction).length,
    },
    remove: {
        resources: mixed.selectors.length,
        operations: removeOperations.length,
        inverseOperations: transactionInverseOperations(removePreparation.transaction).length,
        applyRevisionDelta: applied.data.revision - opened.data.revision,
        undoRevisionDelta: undone.data.revision - saved.data.revision,
        saveReload: "verified",
    },
    fontTexture: {
        selectedFonts: fontTexture.fonts.length,
        textureRemovals: 1,
    },
    externalReferenceGuard: blockedPreparation.code,
    unavailableBytesGuard: unavailablePreparation.code,
    duplicateMergeAndRetarget: {
        queriedReferences: queriedDupRefs.data.totalMatched,
        subsetRetargetUndo: true,
        duplicateMergeSaveReloadUndo: true,
        excludedCollisionPreserved: true,
        textBitmapGlyphSupported: fntTextPrep.ok,
        unhydratedBitmapFontBlocked: fntBlockedPrep.code,
    },
    sourceUnchanged: true,
}, null, 2));
