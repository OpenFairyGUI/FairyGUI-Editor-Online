import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import { resolveAuthoringProjectPath } from "../project-boundary.mjs";
import { applyUamTransaction } from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const {
    prepareImportBitmapFontResources,
    prepareRemoveAssetResource,
    prepareRemoveBinaryResource,
    prepareSetFontResourceProps,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);
const { createTransactionSaveTarget } = await importTypeScriptModule(
    "src/editor/services/BrowserLiveSessionBridge.ts",
);
const resourceHelpers = await importTypeScriptModule(
    "src/editor/runtime/ResourceEditorHelpers.ts",
);
const authoringProjectDirectory = path.dirname(resolveAuthoringProjectPath());
const fontBytes = new Uint8Array(readFileSync(path.join(authoringProjectDirectory, "assets/Basics/font/BMFontTest.fnt")));
const textureBytes = new Uint8Array(readFileSync(path.join(authoringProjectDirectory, "assets/Basics/font/BMFontTest_atlas.png")));
const uamBaseline = JSON.parse(
    readFileSync("assets/resources/editor/runtime/uam-baseline.json", "utf8"),
).uamProject;
const project = {
    packages: [{
        id: "pkg",
        resources: [{ id: "existing", kind: "image", name: "BMFontTest_atlas" }],
    }],
};

const prepared = prepareImportBitmapFontResources(
    project,
    { packageId: "pkg" },
    { fileName: "BMFontTest.fnt", sourceBytes: fontBytes },
    { fileName: "BMFontTest_atlas.png", sourceBytes: textureBytes },
    { width: 256, height: 256 },
);
assert.equal(prepared.ok, true);
if (!prepared.ok) throw new Error(prepared.message);

const added = prepared.transaction.operations?.map((operation) =>
    operation.kind === "addResource" ? operation.resource : null,
) ?? [];
const image = added.find((resource) => resource?.kind === "image");
const font = added.find((resource) => resource?.kind === "font");
assert.equal(added.length, 2);
assert.ok(image?.id);
assert.ok(font?.id);
assert.equal(font.font.textureId, image.id);
assert.equal(font.fileName, "BMFontTest.fnt");
assert.deepEqual(
    prepared.transaction.inverseOperations?.map((operation) =>
        operation.kind === "removeResource" ? operation.selector.resourceId : ""),
    [font.id, image.id],
);
const saveTarget = createTransactionSaveTarget(
    { packages: [{ id: "pkg", resources: [image, font] }] },
    prepared.transaction.operations,
);
assert.equal(saveTarget.kind, "transactionBatch");
assert.equal(saveTarget.expected[0].value.resource.sourceBytes.byteLength, textureBytes.byteLength);
assert.equal(saveTarget.expected[1].value.resource.sourceBytes.byteLength, fontBytes.byteLength);
assert.equal(saveTarget.expected[1].value.resource.font.textureId, image.id);

const importedProject = {
    packages: [{
        id: "pkg",
        resources: [
            { ...image, sourcePath: `/imported/images/${image.fileName}` },
            { ...font, sourcePath: `/imported/fonts/${font.fileName}` },
        ],
    }],
};
const removeFont = prepareRemoveAssetResource(importedProject, {
    packageId: "pkg",
    resourceId: font.id,
});
assert.equal(removeFont.ok, true);
if (!removeFont.ok) throw new Error(removeFont.message);
assert.deepEqual(
    removeFont.transaction.operations?.map((operation) => operation.selector.resourceId),
    [font.id, image.id],
);
assert.deepEqual(
    removeFont.transaction.inverseOperations?.map((operation) =>
        operation.kind === "addResource" ? operation.resource.id : ""),
    [image.id, font.id],
);
assert.equal(
    removeFont.transaction.inverseOperations?.some((operation) =>
        operation.kind === "addResource" && "sourcePath" in operation.resource),
    false,
);
const projectionProject = {
    ...uamBaseline,
    packages: [{
        ...uamBaseline.packages[0],
        id: "pkg",
        name: "Pkg",
        resources: [],
    }],
};
const projectedImport = applyUamTransaction(projectionProject, prepared.transaction.operations);
const projectedRemoval = applyUamTransaction(projectedImport, removeFont.transaction.operations);
const projectedRestore = applyUamTransaction(projectedRemoval, removeFont.transaction.inverseOperations);
assert.deepEqual(
    projectedRestore.packages[0].resources
        .filter((resource) => resource.id === image.id || resource.id === font.id)
        .map((resource) => resource.id),
    [image.id, font.id],
);

const removeReferencedTexture = prepareRemoveAssetResource(importedProject, {
    packageId: "pkg",
    resourceId: image.id,
});
assert.equal(removeReferencedTexture.ok, false);
assert.equal(removeReferencedTexture.code, "resource_in_use");

const sharedProject = structuredClone(importedProject);
sharedProject.packages[0].resources.push({
    ...structuredClone(font),
    id: "shared_font",
    font: { ...structuredClone(font.font), textureId: image.id },
});
const removeSharedFont = prepareRemoveAssetResource(sharedProject, {
    packageId: "pkg",
    resourceId: font.id,
});
assert.equal(removeSharedFont.ok, true);
assert.equal(removeSharedFont.transaction.operations?.length, 1);

const referencedProject = structuredClone(importedProject);
referencedProject.packages[0].resources.push({
    kind: "component",
    id: "component",
    component: {
        displayList: [{
            kind: "image",
            id: "node",
            resource: { resourceId: image.id },
        }],
    },
});
const removeDisplayedTexture = prepareRemoveAssetResource(referencedProject, {
    packageId: "pkg",
    resourceId: image.id,
});
assert.equal(removeDisplayedTexture.ok, false);
assert.equal(removeDisplayedTexture.code, "resource_in_use");
const removeFontWithDisplayedTexture = prepareRemoveAssetResource(referencedProject, {
    packageId: "pkg",
    resourceId: font.id,
});
assert.equal(removeFontWithDisplayedTexture.ok, true);
assert.equal(removeFontWithDisplayedTexture.transaction.operations?.length, 1);

referencedProject.packages[0].resources[2].component.displayList.push({
    kind: "text",
    id: "font-node",
    font: `ui://pkg${font.id}`,
});
const removeDisplayedFont = prepareRemoveAssetResource(referencedProject, {
    packageId: "pkg",
    resourceId: font.id,
});
assert.equal(removeDisplayedFont.ok, false);
assert.equal(removeDisplayedFont.code, "resource_in_use");

const removeSavedBinary = prepareRemoveBinaryResource({
    packages: [{
        id: "pkg",
        resources: [{
            kind: "misc",
            id: "binary",
            name: "binary",
            path: "/phase9-user/misc/",
            sourceBytes: new Uint8Array([1]),
            sourcePath: "/phase9-user/misc/binary.bin",
        }],
    }],
}, { packageId: "pkg", resourceId: "binary" });
assert.equal(removeSavedBinary.ok, true);
assert.equal(
    removeSavedBinary.transaction.inverseOperation.kind === "addResource"
        && "sourcePath" in removeSavedBinary.transaction.inverseOperation.resource,
    false,
);

const invalidPages = prepareImportBitmapFontResources(
    project,
    { packageId: "pkg" },
    {
        fileName: "multi.fnt",
        sourceBytes: new TextEncoder().encode(
            'info face="test" size=16\ncommon lineHeight=16 pages=2\n'
            + 'page id=0 file="a.png"\npage id=1 file="b.png"\n'
            + "chars count=1\nchar id=65 x=0 y=0 width=1 height=1\n",
        ),
    },
    { fileName: "a.png", sourceBytes: textureBytes },
    { width: 1, height: 1 },
);
assert.equal(invalidPages.ok, false);
assert.equal(invalidPages.code, "unsupported_bitmap_font_pages");

const createdChar = resourceHelpers.createBitmapFontCharRecord("9", "img_9", 24, 1, -2);
assert.equal(createdChar.ok, true);
assert.deepEqual(createdChar.record, { id: 57, imageId: "img_9", xoffset: 1, yoffset: -2, xadvance: 24 });
assert.equal(resourceHelpers.createBitmapFontCharRecord("ab", "img_9", 24).ok, false);
const formattedFnt = resourceHelpers.formatBitmapFontDocument({
    size: 32,
    defaultAdvance: 24,
    resizable: true,
    colored: false,
    chars: [createdChar.record],
});
assert(formattedFnt.includes("info creator=UIBuilder size=32 resizable=true"));
assert(formattedFnt.includes("common xadvance=24"));
assert(formattedFnt.includes("char id=57 img=img_9 xoffset=1 yoffset=-2 xadvance=24"));

// #183: setFontResourceProps for bitmap fonts (textureId) and external fonts (renderMode / samplePointSize)
const clearTexturePrep = prepareSetFontResourceProps(
    projectedImport,
    { packageId: "pkg", resourceId: font.id },
    { textureId: "" },
);
assert.equal(clearTexturePrep.ok, true, JSON.stringify(clearTexturePrep));
if (!clearTexturePrep.ok) throw new Error(clearTexturePrep.message);
const fontCleared = applyUamTransaction(projectedImport, [clearTexturePrep.transaction.operation]);
const clearedFontResource = fontCleared.packages[0].resources.find((candidate) => candidate.id === font.id);
assert.equal(String(clearedFontResource?.font?.textureId || ""), "");
const clearSaveTarget = createTransactionSaveTarget(fontCleared, [clearTexturePrep.transaction.operation]);
assert.equal(clearSaveTarget.kind, "transaction");
assert.equal(clearSaveTarget.expected.entity, "fontResource");
assert.equal(clearSaveTarget.expected.value.textureId, "");
const fontRebound = applyUamTransaction(fontCleared, [clearTexturePrep.transaction.inverseOperation]);
const reboundFontResource = fontRebound.packages[0].resources.find((candidate) => candidate.id === font.id);
assert.equal(reboundFontResource?.font?.textureId, image.id);

const rejectRenderModeOnBitmap = prepareSetFontResourceProps(
    projectedImport,
    { packageId: "pkg", resourceId: font.id },
    { renderMode: "sdfaa" },
);
assert.equal(rejectRenderModeOnBitmap.ok, false);
assert.equal(rejectRenderModeOnBitmap.code, "invalid_font_properties");

const rejectMissingTexture = prepareSetFontResourceProps(
    projectedImport,
    { packageId: "pkg", resourceId: font.id },
    { textureId: "missing_img" },
);
assert.equal(rejectMissingTexture.ok, false);
assert.equal(rejectMissingTexture.code, "font_texture_not_found");

const withExternalFont = structuredClone(projectionProject);
withExternalFont.packages[0].resources.push({
    kind: "font",
    id: "ext_ttf",
    name: "Roboto.ttf",
    path: "/fonts/",
    fileName: "Roboto.ttf",
    exported: true,
    favorite: false,
    branch: "",
    branchItemIds: [],
    font: {
        textureId: "",
        renderMode: "",
        samplePointSize: 0,
        ttf: true,
        tint: false,
        autoScale: false,
        hasChannel: false,
        fontSize: 0,
        xAdvance: 0,
        lineHeight: 0,
    },
    sourceBytes: new Uint8Array([0, 1, 0, 0]),
});
const externalFontPrep = prepareSetFontResourceProps(
    withExternalFont,
    { packageId: "pkg", resourceId: "ext_ttf" },
    { renderMode: "sdfaa", samplePointSize: 48 },
);
assert.equal(externalFontPrep.ok, true, JSON.stringify(externalFontPrep));
if (!externalFontPrep.ok) throw new Error(externalFontPrep.message);
const externalFontUpdated = applyUamTransaction(withExternalFont, [externalFontPrep.transaction.operation]);
const updatedExt = externalFontUpdated.packages[0].resources.find((candidate) => candidate.id === "ext_ttf");
assert.equal(updatedExt?.font?.renderMode, "sdfaa");
assert.equal(updatedExt?.font?.samplePointSize, 48);
const externalFontRestored = applyUamTransaction(externalFontUpdated, [externalFontPrep.transaction.inverseOperation]);
const restoredExt = externalFontRestored.packages[0].resources.find((candidate) => candidate.id === "ext_ttf");
assert.equal(String(restoredExt?.font?.renderMode || ""), "");
assert.equal(Number(restoredExt?.font?.samplePointSize || 0), 0);
const rejectTextureOnExternal = prepareSetFontResourceProps(
    withExternalFont,
    { packageId: "pkg", resourceId: "ext_ttf" },
    { textureId: "any" },
);
assert.equal(rejectTextureOnExternal.ok, false);
assert.equal(rejectTextureOnExternal.code, "invalid_font_properties");

console.log(JSON.stringify({
    ok: true,
    verified: [
        "text BMFont validation",
        "atomic image and font add",
        "font textureId binding",
        "reverse-order inverse remove",
        "batch save target bytes and dependency metadata",
        "atomic font and unused texture removal",
        "browser UAM projection remove and restore",
        "saved sourcePath stripping for addResource inverse",
        "misc binary inverse sourcePath stripping",
        "shared texture preservation",
        "display-node and ui URL dependency rejection",
        "multi-page rejection",
    ],
}, null, 2));
