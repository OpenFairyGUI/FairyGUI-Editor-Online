import assert from "node:assert/strict";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    getProjectResourceUrl,
    isProjectResourceInUse,
    parseProjectResourceUrl,
    queryProjectResourceReferences,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);

const project = {
    settings: { defaultIcon: "ui://pkgAimage" },
    packages: [{
        id: "pkgA",
        name: "Package A",
        resources: [
            { id: "image", kind: "image", name: "Image" },
            { id: "image_copy", kind: "image", name: "Image Copy" },
            { id: "image2", kind: "image", name: "Image 2" },
            {
                id: "screen",
                kind: "component",
                name: "Screen",
                path: "/screens",
                component: {
                    children: [
                        { resource: { packageId: "", resourceId: "image" } },
                        { icon: "ui://pkgAimage ui://pkgAimage" },
                        { rich: "[img]ui://pkgAimage[/img] <img src='ui://pkgAimage'/>" },
                        { copyOnly: "ui://pkgAimage_copy ui://pkgAimage2 custom_ui://pkgAimage" },
                        { resource: { packageId: "pkgB", src: "shared" } },
                    ],
                },
            },
            {
                id: "font",
                kind: "font",
                name: "Font",
                metadata: { textureId: "image" },
            },
        ],
    }, {
        id: "pkgB",
        name: "Package B",
        resources: [
            { id: "shared", kind: "image", name: "Shared" },
        ],
    }],
};

const image = { packageId: "pkgA", resourceId: "image" };
assert.equal(getProjectResourceUrl(image), "ui://pkgAimage");
assert.deepEqual(parseProjectResourceUrl(project, " ui://pkgAimage "), image);
assert.equal(parseProjectResourceUrl(project, "ui://missing"), null);
assert.deepEqual(
    queryProjectResourceReferences(project, image, "incoming")
        .map(({ kind, resourceId, count }) => [kind, resourceId, count]),
    [
        ["resource", "font", 1],
        ["resource", "screen", 5],
        ["projectSettings", "", 1],
    ],
);
assert.deepEqual(
    queryProjectResourceReferences(project, { packageId: "pkgA", resourceId: "image_copy" }, "incoming")
        .map(({ kind, resourceId, count }) => [kind, resourceId, count]),
    [
        ["resource", "screen", 1],
    ],
);
assert.deepEqual(
    queryProjectResourceReferences(
        project,
        { packageId: "pkgA", resourceId: "screen" },
        "outgoing",
    ).map(({ packageId, resourceId, count }) => [packageId, resourceId, count]),
    [
        ["pkgA", "image", 5],
        ["pkgA", "image2", 1],
        ["pkgA", "image_copy", 1],
        ["pkgB", "shared", 1],
    ],
);
assert.deepEqual(
    queryProjectResourceReferences(
        project,
        { packageId: "pkgA", resourceId: "font" },
        "outgoing",
    ).map(({ resourceId, count }) => [resourceId, count]),
    [["image", 1]],
);
assert.equal(isProjectResourceInUse(project, image), true);
assert.equal(isProjectResourceInUse(project, image, "screen"), true);
assert.equal(isProjectResourceInUse({
    packages: [{
        id: "pkgA",
        resources: [
            { id: "image", kind: "image" },
            { id: "image_copy", kind: "image" },
            { id: "screen", kind: "component", component: { icon: "ui://pkgAimage_copy ui://pkgAimage2 custom_ui://pkgAimage" } },
        ],
    }],
}, image), false, "Longer copy/suffix IDs must not falsely mark the base resource as in use.");
assert.equal(isProjectResourceInUse({
    packages: [{
        id: "pkgA",
        resources: [
            { id: "image", kind: "image" },
            { id: "screen", kind: "component", component: { icon: "ui://pkgAimage" } },
        ],
    }],
}, image, "screen"), false);

console.log("Resource reference query verification passed.");
